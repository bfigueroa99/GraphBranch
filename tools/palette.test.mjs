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
