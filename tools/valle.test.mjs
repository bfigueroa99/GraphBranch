#!/usr/bin/env node
/* Pruebas del valle de la vista 3D de un repo (js/graph3d.js y js/world.js), lo que se puede probar sin GPU: dónde cae
   el horizonte con el encuadre de entrada, cuánto se ve el anillo del presente y que los sombreadores hagan lo que la
   revisión visual pidió (tools/mundos.mjs --solo-valle saca las capturas para mirarlo).

     node --test                  todas las pruebas (archivos *.test.mjs)
     node tools/valle.test.mjs    solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = (f) => readFileSync(join(root, 'js', f), 'utf8');
// graph3d.js solo usa THREE dentro de sus clases: para sus funciones puras basta con un GB mínimo
const ctx = vm.createContext({ window: { GB: { U: {}, i18n: { t: (k) => k } } } });
vm.runInContext(src('graph3d.js'), ctx, { filename: 'graph3d.js' });
const G = ctx.window.GB.Graph3D;
const FOV = 46; // el campo vertical de la cámara del 3D

test('encuadre de entrada: el horizonte (con su sol o su luna) queda en el tercio de arriba, no fuera de cuadro', () => {
  const y = G.horizonY([...G.VIEW], FOV);
  // de 1 (el borde de arriba) a 1/3: el tercio de arriba de la pantalla
  assert.ok(y > 0.3 && y < 0.72, `el horizonte en ${y.toFixed(2)} (de -1 abajo a 1 arriba)`);
  // la de antes, más alta, lo dejaba pegado al borde: la vista era casi todo suelo
  assert.ok(G.horizonY([-0.68, 0.34, 0.64], FOV) > 0.8);
  // y sigue siendo de tres cuartos y desde la izquierda: el pasado a la izquierda, el presente a la derecha
  assert.ok(G.VIEW[0] < 0 && G.VIEW[2] > 0 && G.VIEW[1] > 0);
});

test('anillo del presente: tenue cuando cruza la vista, entero cuando se ve chico, apagado al atravesarlo o de canto', () => {
  const big = G.portalFade(2.2, 1, FOV); // el encuadre de entrada: el anillo ocupa casi toda la pantalla
  const small = G.portalFade(9, 1, FOV); // de lejos: un aro alrededor de las puntas
  assert.ok(big <= 0.25, `grande en la pantalla se ve a ${big.toFixed(2)}`);
  assert.equal(small, 1);
  assert.equal(G.portalFade(1, 1, FOV), 0, 'atravesándolo no se ve');
  assert.ok(G.portalFade(9, 0, FOV) <= 0.25, 'de canto, casi nada');
  // nunca crece al acercarse
  let prev = Infinity;
  for (let near = 12; near >= 1; near -= 0.25) {
    const f = G.portalFade(near, 1, FOV);
    assert.ok(f <= prev + 1e-9, `a ${near} radios: ${f} después de ${prev}`);
    prev = f;
  }
});

test('el tronco (la rama por defecto) es más grueso que las demás ramas', () => {
  assert.ok(G.TRUNK_K >= 2);
  const s = src('graph3d.js');
  assert.match(s, /const r = ghost \? GHOST_R : trunk \? EDGE_R \* TRUNK_K : EDGE_R;/);
});

test('terreno: luz sobre la pendiente suave (no en facetas), curvas maestras, cuadrícula de mapa y perspectiva aérea', () => {
  const s = src('world.js');
  const vs = s.slice(s.indexOf('const TERRAIN_VS'), s.indexOf('const TERRAIN_FS'));
  const fs = s.slice(s.indexOf('const TERRAIN_FS'), s.indexOf('const SKY_VS'));
  assert.match(vs, /vN = normalize\( vec3\( -hx, 2\.0 \* e, -hz \) \)/, 'la normal sale de la función de altura');
  assert.doesNotMatch(fs, /cross\( dFdx\( vW \), dFdy\( vW \) \)/, 'no la de la faceta: las lomas se veían en escalones');
  assert.match(fs, /gbLine\( h \/ 15\.0/, 'las curvas maestras siguen por las laderas aunque las finas no quepan');
  assert.match(fs, /vec2 g = q \/ 40\.0;/, 'la cuadrícula del llano: desde arriba también se lee el suelo');
  assert.match(fs, /uniform vec3 uMid;/);
  // de noche, la bruma del horizonte es más clara que el suelo (lo lejano se aclara); de día, el suelo, más oscuro que ella
  assert.match(s, /const haze = dark \? bg\.clone\(\)\.lerp\(C\(0x2c3d45\), 0\.55\) : bg\.clone\(\)\.lerp\(C\(0xd2dee6\), 0\.5\);/);
  // la luz del relieve es la de los mapas (rasante, desde la izquierda y el fondo), no la del sol: esa quedaba detrás de
  // las laderas que se ven y las dejaba planas
  assert.match(fs, /const vec3 HILL = vec3\( -0\.62, 0\.48, -0\.62 \);/);
  assert.doesNotMatch(fs, /dot\( n, uSun \)/);
  // la bruma no se come el sombreado de las montañas a media distancia
  assert.match(fs, /float f = pow\( smoothstep\( uFogW\.x, uFogW\.y, d \), 1\.8 \);/);
  assert.match(s, /if \(!this\.space\) g\.scene\.fog\.color\.copy\(haze\)/, 'las ramas lejanas se pierden en el color de la bruma');
});

test('cielo: una cordillera lejana pintada al fondo (el valle no termina en el borde de una mesa), y de día sin estrellas', () => {
  const w = src('world.js');
  const sky = w.slice(w.indexOf('const SKY_FS'), w.indexOf('const CLOUD_VS'));
  assert.match(sky, /float far1 = /);
  assert.match(sky, /float far2 = /);
  assert.match(sky, /\* foot \* \( 0\.5 \+ 0\.4 \* e \/ far2 \) \);/, 'la sierra cercana, más marcada que la lejana y más oscura hacia la cresta');
  assert.match(sky, /float foot = smoothstep\( -0\.002, 0\.04, e \)/, 'el pie se pierde en la bruma, sin línea');
  assert.match(w, /s\.uRange\.value = 0; \/\/ en el espacio no hay cordillera/);
  const g = src('graph3d.js');
  assert.match(g, /su\.uOpacity\.value = this\.galaxy \? 0\.95 : dark \? 0\.8 : 0;/, 'de día, sin estrellas');
});

test('el anillo de un día que pasa junto a la cámara o se ve de canto se apaga', () => {
  const g = src('graph3d.js');
  const days = g.slice(g.indexOf('updateDays(L) {'), g.indexOf('updateDays(L) {') + 2200);
  assert.match(days, /smoothstep\( uNear \* 1\.2, uNear \* 3\.5, vD \)/);
  assert.match(days, /smoothstep\( 0\.12, 0\.4, abs\( normalize\( vWp - cameraPosition \)\.z \) \)/);
});

test('cielo: las estrellas detrás de los cerros y el degradado oscuro sin bandas', () => {
  const g = src('graph3d.js');
  const star = g.slice(g.indexOf('const STAR_VS'), g.indexOf('const DUST_VS'));
  assert.match(star, /\)\.xyww;/, 'las estrellas en el plano lejano: el terreno las tapa');
  const w = src('world.js');
  const sky = w.slice(w.indexOf('const SKY_FS'), w.indexOf('const CLOUD_VS'));
  assert.match(sky, /fract\( sin\( dot\( gl_FragCoord\.xy/, 'un tramado de un nivel en el degradado');
  // el halo del sol tiñe el cielo, no le suma luz: sumada, de día quemaba a blanco y el disco quedaba más oscuro
  assert.match(sky, /col = mix\( col, uHaloCol, clamp\( uSunGlow/);
  assert.doesNotMatch(sky, /col \+= uSunCol \* uSunGlow/);
});

test('brújula: la marca con el foco del teclado no se quita al girar, y las demás que salen de vista sí', () => {
  const document = { activeElement: null };
  const w = vm.createContext({ document, window: { GB: { U: {}, i18n: { t: (k) => k } } }, GB: { U: {}, i18n: { t: (k) => k } }, THREE: {} });
  vm.runInContext(src('world.js'), w, { filename: 'world.js' });
  const World = w.window.GB.World || w.GB.World;
  const mark = (name) => ({ el: { style: {}, dataset: { name } } });
  const a = mark('a');
  const b = mark('b');
  const at = { a: { x: 0, y: 0, z: 10 }, b: { x: 1, y: 0, z: 10 } }; // las dos, a la espalda
  const yo = { g: { heads: new Map([['a', 'a'], ['b', 'b']]) }, waypoint: null, marks: new Map([['a', a], ['b', b]]), pool: [], headAt: (h) => at[h], paintMark() {} };
  document.activeElement = a.el;
  World.prototype.pickMarks.call(yo, { x: 0, y: 0, z: 0 }, 0, 1);
  assert.deepEqual([...yo.marks.keys()], ['a']);
  assert.equal(b.el.style.display, 'none');
  yo.g.heads.delete('a'); // la rama se borró: ahí sí se va
  World.prototype.pickMarks.call(yo, { x: 0, y: 0, z: 0 }, 0, 1);
  assert.equal(yo.marks.size, 0);
});
