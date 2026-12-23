/* La paleta de las ramas con más contraste (js/palette.js, ítem 278): cada color generado llega a 4:1 sobre el fondo del grafo. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = { window: { GB: {} } };
vm.createContext(ctx);
vm.runInContext(readFileSync(new URL('../js/palette.js', import.meta.url), 'utf8'), ctx);
const { palette } = ctx.window.GB;
const css = readFileSync(new URL('../css/styles.css', import.meta.url), 'utf8');
const surface = (from) => /--surface: (#[0-9a-f]{6});/.exec(css.slice(css.indexOf(from)))[1];

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

test('con más contraste, los colores generados de las ramas llegan a 4:1 sobre el grafo, en claro y en oscuro', () => {
  const [light, dark] = [surface(':root {'), surface(':root[data-theme="dark"]')];
  assert.notEqual(light, dark);
  const low = [];
  for (let n = palette.base + 1; n <= 400; n++) {
    if (ratio(palette.hex(n, false, true), light) < 4) low.push(`claro ${n}`);
    if (ratio(palette.hex(n, true, true), dark) < 4) low.push(`oscuro ${n}`);
  }
  assert.deepEqual(low, []);
  assert.ok(Array.from({ length: 392 }, (_, i) => ratio(palette.hex(i + 9), light)).some((r) => r < 3), 'sin pedirlo, los de siempre');
  assert.equal(new Set(Array.from({ length: 392 }, (_, i) => palette.hex(i + 9, false, true))).size, 392, 'siguen siendo distintos');
});

test('las iniciales de un avatar sin foto se leen sobre sus cinco colores, y con más contraste su borde se ve', () => {
  const tints = [...css.matchAll(/\.avatar-i\.t[1-5] \{ background: (#[0-9a-f]{6}); \}/g)].map((m) => m[1]);
  assert.equal(tints.length, 5);
  assert.match(css, /\.avatar-i:is\(\.t1, \.t2, \.t3, \.t4, \.t5\) \{ color: #fff; \}/);
  for (const t of tints) assert.ok(ratio('#ffffff', t) >= 4.5, `${t}: ${ratio('#ffffff', t).toFixed(2)}`);
  const more = css.slice(css.indexOf('@media (prefers-contrast: more)'));
  const [light, dark] = [...more.matchAll(/--line-strong: (#[0-9a-f]{6});/g)].map((m) => m[1]);
  assert.match(css, /@media \(prefers-contrast: more\) and \(forced-colors: none\) \{\n {2}\.avatar \{\n {4}box-shadow: 0 0 0 1px var\(--line-strong\);/);
  assert.ok(ratio(light, surface(':root {')) >= 3 && ratio(dark, surface(':root[data-theme="dark"]')) >= 3);
});

/* Colores para daltonismo (ítem 291). Cómo se ve un color con cada tipo: las matrices de Machado, Oliveira y Fernandes (2009)
   con severidad 1, sobre sRGB lineal; la distancia, en OKLab por cien. */
const VISION = {
  normal: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  protanopia: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deuteranopia: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritanopia: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};
const seen = (hex, m) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const [r, g, b] = [0, 3, 6].map((i) => Math.min(1, Math.max(0, m[i] * c[0] + m[i + 1] * c[1] + m[i + 2] * c[2])));
  const [l, n, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b].map(Math.cbrt);
  return [0.2104542553 * l + 0.793617785 * n - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * n + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * n - 0.808675766 * s];
};
/** La menor distancia entre dos colores de la lista, mirados con cada tipo de visión. */
const closest = (list) =>
  Math.min(
    ...Object.values(VISION).flatMap((m) => {
      const labs = list.map((h) => seen(h, m));
      return labs.flatMap((a, i) => labs.slice(i + 1).map((b) => 100 * Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])));
    })
  );
/** Las variables de la primera regla con ese selector desde `from`. */
const vars = (selector, from = 0) => {
  const at = css.indexOf(selector, from);
  assert.ok(at >= 0, selector);
  return Object.fromEntries([...css.slice(at, css.indexOf('}', at)).matchAll(/--([a-z0-9]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));
};
const branches = (v) => Array.from({ length: 8 }, (_, i) => v[`s${i + 1}`]);
const states = (v) => [v.good, v.warn, v.bad];

test('los colores para daltonismo se distinguen con los tres tipos, en claro y en oscuro, y se leen sobre el grafo', () => {
  const [light, dark] = [surface(':root {'), surface(':root[data-theme="dark"]')];
  const [L, D] = [vars(':root.cvd {'), vars(':root.cvd[data-theme="dark"]')];
  for (const [name, v, bg] of [['claro', L, light], ['oscuro', D, dark]]) {
    assert.ok(closest(branches(v)) >= 10, `${name}, ramas: ${closest(branches(v)).toFixed(1)}`);
    assert.ok(closest(states(v)) >= 18, `${name}, estados: ${closest(states(v)).toFixed(1)}`);
    for (const c of branches(v)) assert.ok(ratio(c, bg) >= 4, `${name} ${c}: ${ratio(c, bg).toFixed(2)}`);
    for (const c of [v.good, v.bad]) assert.ok(ratio(c, bg) >= 4.5, `${name} ${c}`);
    assert.ok(ratio(v.warn, bg) >= 3, `${name} ${v.warn}`);
  }
  // el oscuro del sistema y el elegido a mano son el mismo
  assert.deepEqual(vars(':root.cvd:not([data-theme="light"])'), D);
  // los de siempre se confunden: por eso hay que poder elegir
  for (const v of [vars(':root {'), vars(':root[data-theme="dark"]')]) assert.ok(closest(branches(v)) < 5 && closest(states(v)) < 5);
  // con más contraste, los estados llegan a 7:1 y siguen distintos
  const more = css.indexOf('@media (prefers-contrast: more)', css.indexOf(':root.cvd {'));
  const [ML, MD] = [vars(':root.cvd {', more), vars(':root.cvd[data-theme="dark"]', more)];
  assert.deepEqual(vars(':root.cvd:not([data-theme="light"])', more), MD);
  for (const [v, bg] of [[ML, light], [MD, dark]]) {
    assert.ok(closest(states(v)) >= 12);
    for (const c of states(v)) assert.ok(ratio(c, bg) >= 7, `${c}: ${ratio(c, bg).toFixed(2)}`);
  }
});
