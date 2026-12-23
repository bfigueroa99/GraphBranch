#!/usr/bin/env node
/* Pruebas de cómo se dibuja el grafo en la vista 3D (js/graph3d.js), lo que se puede probar sin GPU: dónde va la
   etiqueta de una rama para no tapar su esfera ni la de otra, el grosor mínimo de las aristas en pantalla, la luz
   propia de los commits de noche y la fecha de un día al pie de su anillo (tools/mundos.mjs --solo-valle saca las
   capturas para mirarlo).

     node --test                     todas las pruebas (archivos *.test.mjs)
     node tools/grafo3d.test.mjs     solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = (f) => readFileSync(join(root, 'js', f), 'utf8');
const ctx = vm.createContext({ window: { GB: { U: {}, i18n: { t: (k) => k } } } });
vm.runInContext(src('graph3d.js'), ctx, { filename: 'graph3d.js' });
const G = ctx.window.GB.Graph3D;

/** La caja de una etiqueta como la ubica placeLabels: anclada por el borde del lado hacia el que va (si va de costado)
    y centrada en alto, a `off` píxeles de su punta (px, py). */
function box(px, py, dx, dy, off, w, h) {
  return { x: px + dx * off - (dx < -0.2 ? w : 0), y: py + dy * off - h / 2, w, h };
}
/** ¿Toca la caja el cuadrado inscrito de una esfera de radio `rr` en (px, py), con el mismo margen que la grilla? */
function touches(b, px, py, rr) {
  const h = rr * 0.7;
  return b.x < px + h + 4 && px - h < b.x + b.w + 4 && b.y < py + h + 2 && py - h < b.y + b.h + 2;
}

test('labelFade: lejos se atenúa, pero el nombre de una rama y la fecha de un día siguen en 4,5:1 o más, de día y de noche', () => {
  const range = 100;
  assert.equal(G.labelFade(10, range), 1);
  assert.ok(G.labelFade(60, range) < 1 && G.labelFade(60, range) > G.labelFade(400, range), 'con la distancia se atenúa');
  const css = readFileSync(join(root, 'css', 'styles.css'), 'utf8');
  const theme = (sel) => {
    const block = css.slice(css.indexOf(sel), css.indexOf('}', css.indexOf(sel)));
    return (name) => [1, 3, 5].map((i) => parseInt(new RegExp(`--${name}: (#[0-9a-f]{6})`).exec(block)[1].slice(i, i + 2), 16));
  };
  const lum = (c) => c.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
  const dim = G.labelFade(1e6, range);
  for (const sel of [':root {', ':root[data-theme="dark"]']) {
    const of = theme(sel);
    const bg = of('surface');
    for (const ink of ['ink', 'ink-2']) {
      const [a, b] = [lum(of(ink).map((v, i) => v * dim + bg[i] * (1 - dim))), lum(bg)].sort((x, y) => y - x);
      assert.ok((a + 0.05) / (b + 0.05) >= 4.5, `${sel} --${ink} al ${dim}: ${((a + 0.05) / (b + 0.05)).toFixed(2)}:1`);
    }
  }
  assert.doesNotMatch(css, /\.h3-pr[^{]*\{[^}]*--ink-3/, 'el número de un PR, también el de un borrador');
  assert.match(css, /\.g3-day \{[^}]*color: var\(--ink-2\)/, 'la fecha, con una tinta que aguanta atenuarse');
});

test('headWidth: el ancho de una etiqueta cuenta todo lo que muestra, también el estado del CI', () => {
  ctx.window.GB.graphShared = { measure: (s) => s.length * 7, LABEL_FONT: '', SMALL_FONT: '', CI_MARK: { success: '✓' } };
  assert.equal(G.headWidth({ name: 'main' }), 61);
  assert.equal(G.headWidth({ name: 'main', pr: '#36', ci: 'success', pinned: true }), 61 + 27 + 13 + 13);
  const alto = /\.g3-head \{[^}]*?height: (\d+)px/.exec(readFileSync(join(root, 'css', 'styles.css'), 'utf8'))[1];
  assert.match(src('graph3d.js'), new RegExp(`const HEAD_H = ${alto};`), 'el alto, el del CSS');
});

test('labelOffset: la etiqueta queda fuera de su propia esfera en cualquier dirección, por grande que se vea', () => {
  const w = 84;
  const h = 24;
  for (const rr of [2, 10, 39, 80]) {
    for (let a = 0; a < 360; a += 7.5) {
      const dx = Math.cos((a * Math.PI) / 180);
      const dy = Math.sin((a * Math.PI) / 180);
      const off = G.labelOffset(dx, dy, rr, h, 12);
      assert.ok(off >= 12, 'nunca más cerca que la base');
      assert.ok(Number.isFinite(off));
      assert.ok(!touches(box(0, 0, dx, dy, off, w, h), 0, 0, rr), `radio ${rr}, ángulo ${a}°: la caja pisa su esfera (a ${off.toFixed(1)} px)`);
    }
  }
  // la etiqueta de la punta más cercana (40 px de radio en pantalla), en diagonal: antes quedaba encima y se atenuaba
  const dx = -0.528;
  const dy = 0.849;
  assert.ok(!touches(box(718, 494, dx, dy, G.labelOffset(dx, dy, 39, h, 12), w, h), 718, 494, 39));
  // y no se aleja de más: lo justo
  assert.ok(G.labelOffset(1, 0, 10, h, 12) <= 16);
});

test('etiquetas: esquivan todas las esferas cercanas (commits y puntos donde nace una rama), no solo las puntas', () => {
  const s = src('graph3d.js');
  const labels = s.slice(s.indexOf('    placeLabels() {'), s.indexOf('    placeNotes(hl) {'));
  const obstacles = labels.indexOf('for (const it of this.nodes.values())');
  assert.ok(obstacles > 0, 'cada commit cercano va a la grilla');
  assert.ok(obstacles < labels.indexOf('for (const s of cand)'), 'antes de ubicar las etiquetas');
  // prueba los cuatro lados, a tres distancias, antes de atenuarse (atenuada parecía deshabilitada)
  assert.equal(G.LABEL_TRIES, 12);
  assert.match(labels, /const o = k < 4 \? off : k < 8 \? off \* 1\.7 \+ 10 : off \* 2\.5 \+ 22;/);
});

test('una etiqueta sin lugar libre que taparía una esfera, o cuya punta se perdió en la bruma, se oculta', () => {
  assert.equal(G.labelLost(true, 50, 40, 150), true, 'atenuada encima de main parecía su nombre');
  assert.equal(G.labelLost(false, 50, 40, 150), false);
  assert.equal(G.labelLost(false, 145, 40, 150), true, 'la punta casi no se ve: nombraría algo invisible');
  assert.equal(G.labelLost(false, 110, 40, 150), false, 'en la bruma, pero todavía se ve');
  assert.equal(G.labelLost(false, 130, 40, 150), true, 'su punta ya es un fantasma: no se sabría a qué nombra');
  const s = src('graph3d.js');
  assert.match(s, /const lost = !space && labelLost\(hit && this\.gridHits\(s, true\), s\.dist, fog\.near, fog\.far\);/);
  assert.match(s, /if \(lost && it\.data\.chain !== hl\)/, 'la resaltada, nunca');
  assert.match(s, /if \(balls && !r\.ball\) continue;/, 'la grilla distingue esferas de etiquetas');
});

test('la etiqueta de la rama por defecto va más allá de su punta, siguiendo el tronco (no encima de su último tramo)', () => {
  const s = src('graph3d.js');
  const labels = s.slice(s.indexOf('    placeLabels() {'), s.indexOf('    placeNotes(hl) {'));
  assert.match(labels, /const back = this\.project\(axis\.set\(0, 0, it\.curV\.z - 6\)\);/);
  assert.match(labels, /\(dx = \(s\.px - back\.x\) \/ bl\), \(dy = \(s\.py - back\.y\) \/ bl\)/);
});

test('la fecha de un día solo aparece donde se ve su anillo (como lo apaga su sombreador)', () => {
  const R = 20;
  assert.ok(G.ringSeen(R * 6, 1, R) > 0.99, 'lejos y de frente, entero');
  assert.equal(G.ringSeen(R, 1, R), 0, 'junto a la cámara, apagado');
  assert.equal(G.ringSeen(R * 6, 0.05, R), 0, 'de canto, apagado');
  assert.ok(G.ringSeen(R * 2.35, 1, R) > 0.4 && G.ringSeen(R * 2.35, 1, R) < 0.6, 'a mitad del desvanecido, a medias');
  const s = src('graph3d.js');
  // el sombreador del anillo usa los mismos tramos
  assert.match(s, /smoothstep\( uNear \* 1\.2, uNear \* 3\.5, vD \) \* smoothstep\( 0\.12, 0\.4, abs\( normalize\( vWp - cameraPosition \)\.z \) \)/);
  assert.match(s, /return smooth01\(R \* 1\.2, R \* 3\.5, dist\) \* smooth01\(0\.12, 0\.4, facing\);/);
});

test('aristas: nunca más finas que MIN_PX en pantalla (más finas se cortaban en guiones)', () => {
  assert.ok(G.MIN_PX >= 1.2 && G.MIN_PX <= 2.5);
  // lo que mide un píxel a una unidad: con 46° y 600 px de alto, 2·tan(23°)/600
  assert.ok(Math.abs(G.pxAt(46, 600) - (2 * Math.tan((23 * Math.PI) / 180)) / 600) < 1e-12);
  assert.ok(G.pxAt(46, 1200) < G.pxAt(46, 600), 'con más píxeles, cada uno mide menos');
  const s = src('graph3d.js');
  const thin = s.slice(s.indexOf('const THIN_GLSL'), s.indexOf('const NEAR_FS'));
  assert.match(thin, /float gbWide = max\( 1\.0, gbPx \* gbDepth \* \$\{\(MIN_PX \/ 2\)\.toFixed\(2\)\} \/ max\( gbR, 1e-5 \) \)/, 'el radio sube hasta medio MIN_PX');
  assert.match(s, /this\.u\.px\.value = pxAt\(this\.camera\.fov, H\);/, 'se recalcula al cambiar de tamaño');
  assert.match(s, /gbP \/= vGbWide \* vGbWide;/, 'en un tubo ensanchado los pulsos se apagan: se leían como guiones');
  // los tres materiales de tubos lo usan
  assert.equal((s.match(/flowHook\(this\.u\.(flow|noFlow), this\.u\.time, this\.u\.fog, this\.u\.thin, this\.u\.near, this\.u\.px, this\.u\.farGlow, this\.u\.fogLift\)/g) || []).length, 2);
  assert.match(s, /thinHook\(this\.u\.thin, this\.u\.near, this\.u\.px[,)]/);
});

test('de noche los commits conservan su color: menos luz propia y menos borde que antes (los claros se quemaban a blanco)', () => {
  assert.ok(G.NODE_GLOW_DARK < 0.5);
  const s = src('graph3d.js');
  assert.match(s, /this\.nodeMat\.emissiveIntensity = dark \? NODE_GLOW_DARK : 0\.2;/);
  assert.match(s, /this\.u\.rim\.value = dark \? 0\.55 : 0\.28;/);
  // y los tubos: menos luz propia de noche y pulsos de su color (más blancos, quemaban un tubo menta)
  assert.ok(G.LINE_GLOW_DARK < 0.42);
  assert.match(s, /this\.lineMat\.emissiveIntensity = dark \? LINE_GLOW_DARK : 0\.14;/);
  assert.match(s, /mix\( diffuseColor\.rgb, vec3\( 1\.0 \), 0\.15 \) \* gbP \* gbFlow/);
  assert.match(s, /this\.nodeMat = new THREE\.MeshStandardMaterial\(\{ color: 0xffffff, emissive: 0xffffff, roughness: 0\.42/, 'un brillo más ancho y menos caliente');
});

test('la fecha de un día va al pie de su anillo (junto al llano) y solo si su anillo se ve', () => {
  const s = src('graph3d.js');
  const labels = s.slice(s.indexOf('    placeLabels() {'), s.indexOf('    placeNotes(hl) {'));
  assert.match(labels, /top\.set\(0, -ringR - 0\.7, d\.mesh\.position\.z\);/, 'abajo del anillo, no arriba (quedaba sola en el cielo)');
  assert.match(labels, /ringSeen\(dist, Math\.abs\(top\.z - camPos\.z\) \/ Math\.max\(1e-3, dist\), ringR\) > 0\.5/, 'solo donde se ve su anillo');
  assert.match(labels, /translate\(-50%,0\)/, 'colgando bajo el punto');
});

test('de noche, lo que se mete en la niebla gana luz de su color: no queda como silueta negra contra la bruma', () => {
  assert.ok(G.FAR_GLOW_DARK > 0);
  const s = src('graph3d.js');
  assert.match(s, /totalEmissiveRadiance \+= diffuseColor\.rgb \* gbFarGlow \* smoothstep\( 0\.0, 0\.6, \( fogDepth - fogNear \) \/ max\( fogFar - fogNear, 1e-3 \) \);/);
  assert.match(s, /this\.u\.farGlow\.value = dark \? FAR_GLOW_DARK : 0;/, 'solo de noche');
  // en los commits y en los dos materiales de tubos
  assert.match(s, /totalEmissiveRadiance \+= diffuseColor\.rgb \* gbF \* gbF \* gbF \* gbRim;\$\{FAR_GLOW_GLSL\}/);
  assert.match(s, /\* gbP \* gbFlow;\$\{FAR_GLOW_GLSL\}/);
  assert.equal((s.match(/this\.u\.px, this\.u\.farGlow, this\.u\.fogLift\)/g) || []).length, 2);
});

test('de noche, lo que está a media niebla no queda más oscuro que la bruma (era una silueta negra recortada contra ella)', () => {
  const s = src('graph3d.js');
  assert.match(s, /gl_FragColor\.rgb = max\( gl_FragColor\.rgb, fogColor \* gbFogLift \* mix\( 0\.85, 1\.0, smoothstep\( 0\.0, 0\.4, fogFactor \) \) \);/);
  // la niebla de noche, algo más clara, hacia el halo de la luna (lo que hay detrás en el horizonte)
  assert.match(src('world.js'), /g\.scene\.fog\.color\.copy\(haze\)\.lerp\(C\(0x7d8fa3\), dark \? NIGHT_FOG_LIFT : 0\);/);
  // commits y cubos de agente, cada uno con su programa
  assert.match(s, /this\.nodeMat\.customProgramCacheKey = \(\) => 'gb-node-edge';/);
  assert.match(s, /this\.agMat\.customProgramCacheKey = \(\) => 'gb-node';/);
  assert.match(s, /this\.u\.fogLift\.value = dark \? 1 : 0;/, 'solo de noche');
  assert.match(s, /fs = fs\.replace\('#include <fog_fragment>', FOG_LIFT_GLSL\);/, 'en los commits');
  assert.match(s, /\)\.replace\('#include <fog_fragment>', FOG_LIFT_GLSL\);/, 'y en los tubos');
  assert.match(s, /thinHook\(this\.u\.thin, this\.u\.near, this\.u\.px, this\.u\.fogLift\)/, 'y en los muñones de las ramas');
  // los colores claros brillan menos: llegaban a blanco
  assert.match(s, /totalEmissiveRadiance \*= vColor \* \( 1\.0 - 0\.6 \* smoothstep\( 0\.5, 0\.9, dot\( vColor, vec3\( 0\.299, 0\.587, 0\.114 \) \) \) \);/);
});

test('cada esfera lleva un contorno apenas más oscuro (dos commits que se tapan en la pantalla no se funden); los cubos de agente no', () => {
  assert.ok(G.EDGE_DARK > 0.1 && G.EDGE_DARK < 0.6);
  const s = src('graph3d.js');
  assert.match(s, /this\.nodeMat\.onBeforeCompile = nodeHook\(this\.u, \{ edge: true \}\);/);
  assert.match(s, /this\.agMat\.onBeforeCompile = nodeHook\(this\.u\);/);
  assert.match(s, /float gbW = max\( 0\.18, 2\.5 \* fwidth\( gbF \) \);/, 'al menos ~1,5 px: en una esfera lejana desaparecía');
  assert.match(s, /gl_FragColor\.rgb \*= 1\.0 - \$\{EDGE_DARK\.toFixed\(2\)\} \* smoothstep\( 1\.0 - gbW, 1\.0 - gbW \* 0\.25, gbF \);/);
});

test('de noche, el halo de cada commit es chico: los de una rama que corre hacia la cámara no se funden en un bulto', () => {
  assert.ok(G.COMMIT_HALO < 1.7);
  const s = src('graph3d.js');
  assert.match(s, /this\.halos\.push\(v\.x, v\.y, v\.z, col, \(0\.2 \+ 0\.4 \* it\.hov\) \* a, COMMIT_HALO \* k, 0\);/);
});

test('de lejos, también un commit de 1,5 px es un obstáculo para las etiquetas (con 3 px las rozaban)', () => {
  assert.equal(G.OBSTACLE_PX, 1.5);
  const s = src('graph3d.js');
  const labels = s.slice(s.indexOf('    placeLabels() {'), s.indexOf('    placeNotes(hl) {'));
  assert.match(labels, /if \(rr <= OBSTACLE_PX\) continue;/);
  // pero solo una que se ve (más de HIDE_PX) oculta la etiqueta: con 320 px de ancho, sin esto ninguna quedaba
  // atenuada, todas se ocultaban (el smoke «una etiqueta 3D tapada por otra no recibe el toque» lo pide)
  assert.ok(G.HIDE_PX > G.OBSTACLE_PX);
  assert.match(labels, /r\.ball = rr > HIDE_PX;/);
  assert.match(labels, /const lim = \(0\.61 \* HEAD_SCALE\) \/ \(OBSTACLE_PX \* px\);/);
});
