#!/usr/bin/env node
/* Pruebas de js/allspace.js (la vista conjunta en 3D: cada repo, un árbol del mismo bosque), con datos fijos: el tamaño
   de cada árbol según el del repo, dónde va cada uno, cómo se arma un árbol con el layout de un repo, el relieve del
   suelo y el parámetro ?all=3d. La escena (Three.js) la prueba el smoke, y las capturas para mirarla, tools/mundos.mjs.

     node --test                      todas las pruebas (archivos *.test.mjs)
     node tools/allspace.test.mjs     solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ctx = vm.createContext({ window: { GB: {} } });
vm.runInContext(readFileSync(join(root, 'js', 'allspace.js'), 'utf8'), ctx, { filename: 'allspace.js' });
const { viewParam, measure, sizeParts, place, lane, tree, relief, MAX_NODES, H_MIN, H_MAX, CROWN_MIN, CROWN_MAX, GAP } = ctx.window.GB.allspace;
const q = (s) => new URLSearchParams(s);
const plain = (x) => JSON.parse(JSON.stringify(x)); // los arreglos del contexto de la prueba son de otro reino

test('viewParam: ?all=3d abre la vista conjunta en 3D; 2d, cards o tarjetas, con las tarjetas', () => {
  assert.equal(viewParam(q('all=3d')), '3d');
  assert.equal(viewParam(q('all=3D')), '3d');
  assert.equal(viewParam(q('all=2d')), '2d');
  assert.equal(viewParam(q('all=cards')), '2d');
  assert.equal(viewParam(q('all=tarjetas')), '2d');
  assert.equal(viewParam(q('all=1')), null, '?all=1 no dice cuál: manda lo recordado');
  assert.equal(viewParam(q('repo=a/b')), null);
  assert.equal(viewParam(null), null);
});

test('measure: un repo más grande da un árbol más alto, con más ramas una copa más ancha y con más historia un tronco más grueso', () => {
  const seed = measure({ commits: 6, branches: 1, sizeKB: 40 });
  const oak = measure({ commits: 107, branches: 11, sizeKB: 30_000 });
  const sequoia = measure({ commits: 550, branches: 14, allBranches: 61, sizeKB: 2_100_000 });
  assert.ok(seed.height < oak.height && oak.height < sequoia.height, `altos ${seed.height} < ${oak.height} < ${sequoia.height}`);
  assert.ok(sequoia.height / seed.height > 3, 'de 40 kB a 2 GB, el árbol es varias veces más alto: se nota a la vista');
  assert.ok(seed.crown < oak.crown && oak.crown < sequoia.crown, 'la copa crece con las ramas');
  assert.equal(sequoia.crown, measure({ commits: 550, branches: 61, sizeKB: 2_100_000 }).crown, 'con todas sus ramas, aunque no estén cargadas');
  assert.ok(seed.trunk < oak.trunk && oak.trunk < sequoia.trunk, 'el tronco engorda');
  assert.equal(seed.by, 'size');
  // sin tamaño en disco (GitLab, un repo local), los commits deciden el alto
  const a = measure({ commits: 10, branches: 2 });
  const b = measure({ commits: 900, branches: 2 });
  assert.equal(a.by, 'commits');
  assert.ok(a.height < b.height);
  // todo con tope, y un repo sin cifras todavía (cargando) es un brote
  for (const s of [null, {}, { commits: 1e9, branches: 1e6, sizeKB: 1e12 }, { sizeKB: -3, commits: -1 }, { sizeKB: 'x' }]) {
    const m = measure(s);
    assert.ok(m.height >= H_MIN && m.height <= H_MAX, JSON.stringify(m));
    assert.ok(m.crown >= CROWN_MIN && m.crown <= CROWN_MAX, JSON.stringify(m));
    assert.ok(m.trunk > 0 && m.trunk < m.crown, JSON.stringify(m));
  }
  assert.equal(measure(null).height, H_MIN);
});

test('measure: cada diez veces más grande, el árbol es 1,7 veces más alto, también entre los grandes (no se aprietan arriba)', () => {
  // una escala logarítmica pura daba 2 GB apenas 1,2 veces más alto que 200 MB: no se veía cuál era el grande
  for (const kb of [100, 1_000, 10_000, 100_000]) { // hasta 1 GB: desde unos 3 GB, el tope
    const ratio = measure({ sizeKB: kb * 10 }).height / measure({ sizeKB: kb }).height;
    assert.ok(ratio > 1.55 && ratio < 1.75, `de ${kb} KB a ${kb * 10} KB: ${ratio.toFixed(2)} veces más alto`);
  }
  assert.ok(measure({ sizeKB: 2_100_000 }).height > 1.6 * measure({ sizeKB: 210_000 }).height, 'la secuoya se impone sobre el sauce');
});

test('sizeParts: el tamaño en disco con la unidad que lo deja corto', () => {
  assert.deepEqual(plain(sizeParts(40)), [40, 'kilobyte']);
  assert.deepEqual(plain(sizeParts(0.2)), [1, 'kilobyte']);
  assert.deepEqual(plain(sizeParts(30_000)), [29.3, 'megabyte']);
  assert.deepEqual(plain(sizeParts(2_100_000)), [2, 'gigabyte']);
  assert.equal(sizeParts(0), null);
  assert.equal(sizeParts(null), null);
  assert.equal(sizeParts('x'), null);
});

/** La distancia más corta entre dos copas (de borde a borde), con los radios de `radii` y los lugares de `p`. */
const air = (p, radii) => {
  let m = Infinity;
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) m = Math.min(m, Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]) - radii[i] - radii[j]);
  return m;
};

test('place: el árbol más grande al centro y los demás alrededor, nunca con las copas tocándose', () => {
  assert.deepEqual(plain(place([])), []);
  assert.deepEqual(plain(place([7])), [[0, 0]]);
  assert.equal(place(3).length, 3, 'un número: árboles de copa mínima');
  for (const radii of [[4, 4], [20, 4, 9], [4, 26, 4, 12, 7, 4, 19, 4], Array.from({ length: 20 }, (_, i) => 4 + ((i * 7) % 23))]) {
    const p = plain(place(radii));
    assert.equal(p.length, radii.length);
    assert.ok(p.every(([x, z]) => Number.isFinite(x) && Number.isFinite(z)));
    assert.ok(air(p, radii) >= GAP - 0.01, `${radii.length} árboles: el aire más corto entre copas es ${air(p, radii)}`);
    const big = radii.indexOf(Math.max(...radii));
    assert.deepEqual(p[big], [0, 0], 'el más grande, al centro');
  }
  // lo mismo da lo mismo: el bosque no cambia de una carga a otra
  assert.deepEqual(plain(place([9, 4, 15])), plain(place([9, 4, 15])));
});

test('lane: la rama por defecto en el tronco y las demás alrededor, cada vez más afuera', () => {
  assert.deepEqual([...lane(0)], [0, 0]);
  const r = [1, 4, 16, 64].map((row) => Math.hypot(...lane(row)));
  assert.ok(r.every((x, i) => !i || x > r[i - 1]));
});

/** Un layout como el de GB.Layout: `rows` carriles; en cada uno, `per` commits seguidos (x de 0 en adelante). La rama 0
    es la por defecto; cada otra sale del primer commit de la 0. */
function layout(rows, per) {
  const nodes = [];
  const edges = [];
  const heads = [];
  let x = 0;
  for (let row = 0; row < rows; row++) {
    let prev = row ? 'r0c0' : null;
    for (let i = 0; i < per; i++) {
      const sha = `r${row}c${i}`;
      nodes.push({ sha, x: x++, row, color: 'c' + ((row % 8) + 1) });
      if (prev) edges.push({ id: `${prev}>${sha}`, kind: 'line', from: prev, to: sha, color: 'c' + ((row % 8) + 1) });
      prev = sha;
    }
    heads.push({ name: `b${row}`, sha: prev });
  }
  edges.push({ id: 'r0c0<', kind: 'stub', from: null, to: 'r0c0', color: 'c1' });
  return { nodes, edges, heads, rows: Array.from({ length: rows }, (_, row) => ({ row })) };
}

test('tree: el tronco en el centro, lo más nuevo de cada rama más arriba, las puntas marcadas y los gajos entre ramas', () => {
  const m = measure({ commits: 12, branches: 3, sizeKB: 5000 });
  const t = tree(layout(3, 4), m);
  assert.equal(t.nodes.length, 12);
  const trunk = t.nodes.filter((n) => n.sha.startsWith('r0'));
  assert.ok(trunk.every((n) => n.x === 0 && n.z === 0 && n.row === 0), 'la rama por defecto sube por el centro');
  assert.ok(t.nodes.filter((n) => n.row).every((n) => Math.hypot(n.x, n.z) > 0), 'las demás, alrededor');
  for (const row of [0, 1, 2]) {
    const ys = t.nodes.filter((n) => n.row === row).map((n) => n.y);
    assert.ok(ys.every((y, i) => !i || y > ys[i - 1]), `rama ${row}: cada commit más arriba que el anterior`);
  }
  assert.equal(t.nodes.find((n) => n.y === t.top).sha, 'r2c3', 'el commit más nuevo, arriba');
  assert.ok(t.top <= m.height + 1e-6 && t.top > m.height * 0.8, `el árbol llega a su alto (${t.top} de ${m.height})`);
  assert.ok(Math.min(...t.nodes.map((n) => n.y)) >= m.height * 0.2, 'abajo, el tronco pelado');
  assert.equal(t.trunkTop, Math.max(...trunk.map((n) => n.y)));
  assert.deepEqual(t.nodes.filter((n) => n.head).map((n) => n.sha).sort(), ['r0c3', 'r1c3', 'r2c3']);
  assert.equal(t.edges.length, 11, 'las aristas entre commits (no la de un padre que no está)');
  assert.deepEqual(t.edges.filter((e) => e.limb).length, 2, 'un gajo donde sale cada rama');
  assert.ok(t.edges.filter((e) => e.limb).every((e) => e.b[1] > e.a[1]), 'los gajos suben al salir del tronco');
  assert.equal(t.edges.filter((e) => e.trunk).length, 3);
  assert.ok(t.radius > 0 && t.radius <= m.crown, `la copa no se sale de su radio (${t.radius} de ${m.crown})`);
  // sin commits, un árbol sin ramas (el de un repo que todavía carga)
  const none = tree({ nodes: [], edges: [], heads: [], rows: [] }, m);
  assert.equal(none.nodes.length + none.edges.length, 0);
  assert.ok(none.trunkTop > 0);
  assert.equal(tree(null).nodes.length, 0);
});

test('tree: dos repos con el mismo grafo y distinto tamaño dan dos árboles de distinto alto', () => {
  const L = layout(4, 5);
  const small = tree(L, measure({ commits: 20, branches: 4, sizeKB: 100 }));
  const big = tree(L, measure({ commits: 20, branches: 4, sizeKB: 900_000 }));
  assert.ok(big.top > small.top * 1.8, `${small.top} y ${big.top}`);
});

test('tree: un repo enorme muestra solo sus commits más nuevos, sin salirse de su alto ni de su copa', () => {
  const big = layout(2000, 3); // 6000 commits en 2000 ramas
  const m = measure({ commits: 6000, branches: 2000, sizeKB: 9e6 });
  const t = tree(big, m);
  assert.equal(t.nodes.length, MAX_NODES);
  const minX = Math.min(...t.nodes.map((n) => Number(/c(\d+)$/.exec(n.sha)[1]) + 3 * Number(/^r(\d+)/.exec(n.sha)[1])));
  assert.equal(minX, 6000 - MAX_NODES, 'los más nuevos');
  assert.ok(t.top <= m.height + 1e-6, `alto ${t.top}`);
  assert.ok(t.radius <= m.crown + 1e-6, `ancho ${t.radius}`);
  assert.ok(t.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y) && Number.isFinite(n.z)));
  const kept = new Set(t.nodes.map((n) => n.sha));
  assert.equal(t.edges.length, big.edges.filter((e) => kept.has(e.from) && kept.has(e.to)).length);
  // con un tope propio
  assert.equal(tree(big, m, { max: 10 }).nodes.length, 10);
});

test('relief: plano en el claro de cada árbol, lomas en el prado y cerros más allá del bosque, siempre igual', () => {
  const trees = [
    { x: 0, z: 0, crown: 20 },
    { x: 45, z: 10, crown: 6 },
  ];
  const span = 60;
  for (const [x, z] of [
    [0, 0],
    [10, -12],
    [45, 10],
    [48, 13],
  ])
    assert.equal(relief(x, z, trees, span), 0, `en el claro (${x}, ${z}) el suelo es plano: el tronco no flota ni se hunde`);
  const far = [];
  for (let a = 0; a < 24; a++) far.push(relief(Math.cos(a) * 400, Math.sin(a) * 400, trees, span));
  assert.ok(Math.max(...far) > 15, 'a lo lejos, cerros');
  assert.ok(far.every(Number.isFinite));
  assert.equal(relief(123.4, -56.7, trees, span), relief(123.4, -56.7, trees, span), 'la misma semilla, el mismo suelo');
});
