#!/usr/bin/env node
/* Pruebas de js/allspace.js (la vista conjunta en 3D: cada repo, un árbol del mismo bosque), con datos fijos: el tamaño
   de cada árbol según el del repo, dónde va cada uno, cómo se arma un árbol con el layout de un repo (sus gajos y lo
   que se dibuja de él), el relieve del suelo, el paso de quien camina por el bosque y el parámetro ?all=3d. La escena (Three.js) la prueba el smoke, y las capturas para mirarla, tools/mundos.mjs.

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
const { viewParam, measure, near, sizeParts, place, placeGroups, lane, tree, relief, skeleton, collide, look, MAX_NODES, MAX_LIMBS, H_MIN, H_MAX, CROWN_MIN, CROWN_MAX, GAP, TAPER } = ctx.window.GB.allspace;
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

test('near: el nombre de un árbol sale solo de cerca, el de uno alto desde más lejos, y no parpadea en el borde', () => {
  assert.equal(near(60, 10), true);
  assert.equal(near(200, 10), false);
  assert.ok(near(140, 79) && !near(140, 10), 'la secuoya se nombra desde donde un brote todavía no');
  let edge = 0;
  while (near(edge, 10)) edge += 0.5;
  assert.equal(near(edge, 10, true), true, 'el que ya se veía aguanta un poco más');
  assert.equal(near(edge * 1.2, 10, true), false);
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

test('placeGroups: los repos de un proyecto quedan juntos, en una arboleda separada de las demás', () => {
  const radii = [12, 4, 20, 9, 4, 7, 15, 4, 11];
  const groups = ['a', 'b', '', 'a', 'b', 'a', 'b', '', 'a'];
  const p = plain(placeGroups(radii, groups));
  assert.ok(p.every(([x, z]) => Number.isFinite(x) && Number.isFinite(z)));
  assert.ok(air(p, radii) >= GAP - 0.5, `ninguna copa toca a otra: ${air(p, radii)}`);
  // entre dos arboledas hay más aire que entre los árboles de una
  for (let i = 0; i < p.length; i++)
    for (let j = 0; j < i; j++)
      if (groups[i] !== groups[j]) assert.ok(Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]) - radii[i] - radii[j] >= GAP * 2, `${i} y ${j} son de proyectos distintos`);
  // con uno solo (o ninguno), el bosque de siempre
  assert.deepEqual(plain(placeGroups([9, 4, 15], ['', '', ''])), plain(place([9, 4, 15])));
  assert.deepEqual(plain(placeGroups([], [])), []);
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

test('tree: cada rama es un gajo, de donde nació hasta su commit más nuevo, con su color y sus commits', () => {
  const m = measure({ commits: 12, branches: 3, sizeKB: 5000 });
  const t = tree(layout(3, 4), m);
  const at = new Map(t.nodes.map((n) => [n.sha, n]));
  assert.deepEqual(plain(t.limbs.map((b) => b.row)), [1, 2], 'un gajo por rama, salvo la por defecto (el tronco)');
  for (const b of t.limbs) {
    const tip = at.get(`r${b.row}c3`);
    const from = at.get('r0c0');
    assert.deepEqual(plain(b.tip), [tip.x, tip.y, tip.z], 'la punta, en su commit más nuevo');
    assert.deepEqual(plain(b.from), [from.x, from.y, from.z], 'sale del commit del tronco del que nació');
    assert.equal(b.parent, 0);
    assert.equal(b.n, 4);
    assert.equal(b.color, tip.color);
  }
  // una rama que nace de otra (no del tronco): su gajo sale de esa
  const L = layout(3, 4);
  L.edges = L.edges.filter((e) => e.to !== 'r2c0');
  L.edges.push({ id: 'r1c1>r2c0', kind: 'fork', from: 'r1c1', to: 'r2c0', color: 'c3' });
  // y una fusión de vuelta al tronco no la confunde con donde nació
  L.edges.push({ id: 'r2c3>r0c3', kind: 'merge', from: 'r2c3', to: 'r0c3', color: 'c3' });
  const t2 = tree(L, m);
  const b2 = t2.limbs.find((b) => b.row === 2);
  const r1c1 = t2.nodes.find((n) => n.sha === 'r1c1');
  assert.equal(b2.parent, 1);
  assert.deepEqual(plain(b2.from), [r1c1.x, r1c1.y, r1c1.z]);
  // sin la arista de donde nació a la vista, sale del tronco, a la altura de su primer commit
  const L3 = layout(2, 4);
  L3.edges = L3.edges.filter((e) => e.to !== 'r1c0');
  const b3 = tree(L3, m).limbs[0];
  assert.equal(b3.parent, 0);
  assert.equal(b3.from[0], 0);
  assert.equal(b3.from[2], 0);
  assert.ok(b3.from[1] > 0 && b3.from[1] <= tree(L3, m).nodes.find((n) => n.sha === 'r1c0').y);
  assert.deepEqual(plain(tree({ nodes: [], edges: [], heads: [], rows: [] }, m).limbs), []);
});

/** Lo que dibuja el esqueleto, sin el objeto de otro reino. */
const sk = (t, seed, o) => plain(skeleton(t, seed, o));
const finite = (v) => v.every(Number.isFinite);

test('skeleton: la madera y las hojas de un árbol, sin puntos: un gajo por rama hasta su punta, con hojas en ella', () => {
  const m = measure({ commits: 40, branches: 8, sizeKB: 40_000 });
  const t = tree(layout(8, 5), m);
  const s = sk(t, 42);
  assert.ok(s.segs.length > t.limbs.length * 2, 'cada gajo, en varios tramos (y con ramitas)');
  assert.ok(s.segs.every((x) => finite(x.a) && finite(x.b) && x.w > 0), 'tramos con grosor y sin NaN');
  assert.ok(s.tufts.every((f) => finite(f.p) && f.s > 0), 'manojos de hojas con tamaño');
  for (const b of t.limbs) {
    const mine = s.segs.filter((x) => x.color === b.color && x.k > 0);
    assert.ok(mine.length >= 2, `la rama ${b.row} tiene su madera, teñida de su color`);
    // el gajo sale del tronco (del eje, a la altura en que nació) y se afina tramo a tramo
    assert.equal(Math.hypot(mine[0].a[0], mine[0].a[2]), 0);
    assert.ok(Math.abs(mine[0].a[1] - b.from[1]) < 1e-9);
    assert.ok(Math.abs(mine[1].w - mine[0].w * TAPER) < 1e-9, 'cada tramo, TAPER veces el anterior');
    // y llega a su punta, la de su commit más nuevo, con hojas ahí
    assert.ok(mine.some((x) => Math.hypot(x.b[0] - b.tip[0], x.b[1] - b.tip[1], x.b[2] - b.tip[2]) < 0.5), `la rama ${b.row} llega a su punta`);
    assert.ok(s.tufts.some((f) => Math.hypot(f.p[0] - b.tip[0], f.p[1] - b.tip[1], f.p[2] - b.tip[2]) < f.s * 1.5), `hojas en la punta de la rama ${b.row}`);
  }
  assert.ok(s.segs.filter((x) => x.color == null).every((x) => x.k === 0), 'las ramas de la copa no llevan color: no son ramas del repo');
  // la misma semilla, el mismo árbol; otra semilla, otro
  assert.deepEqual(sk(t, 42), s);
  assert.notDeepEqual(sk(t, 43), s);
  assert.equal(sk(null).segs.length, 0);
});

test('skeleton: un gajo que nace de otro sale de la madera de ese, y un repo de una sola rama también es un árbol', () => {
  const m = measure({ commits: 12, branches: 3, sizeKB: 5000 });
  const L = layout(3, 4);
  L.edges = L.edges.filter((e) => e.to !== 'r2c0');
  L.edges.push({ id: 'r1c1>r2c0', kind: 'fork', from: 'r1c1', to: 'r2c0', color: 'c3' });
  const t = tree(L, m);
  const s = sk(t, 7);
  const child = s.segs.find((x) => x.color === 'c3' && x.k > 0);
  const parent = s.segs.filter((x) => x.color === 'c2' && x.k > 0);
  assert.ok(Math.hypot(child.a[0], child.a[2]) > 0.05, 'no sale del tronco: sale del gajo de su rama madre');
  const near = Math.min(...parent.map((x) => Math.min(Math.hypot(child.a[0] - x.a[0], child.a[1] - x.a[1], child.a[2] - x.a[2]), Math.hypot(child.a[0] - x.b[0], child.a[1] - x.b[1], child.a[2] - x.b[2]))));
  assert.ok(near < 4, `cerca de la madera de su madre (a ${near.toFixed(2)})`);
  // una sola rama: sin gajos del repo, pero con ramas de la copa y una copa entera de hojas
  const lone = sk(tree(layout(1, 6), measure({ commits: 6, branches: 1, sizeKB: 40 })), 3);
  assert.ok(lone.segs.length >= 5 && lone.segs.every((x) => x.color == null));
  assert.ok(lone.tufts.length >= 10, `una copa (${lone.tufts.length} manojos)`);
});

test('skeleton: con miles de ramas, se dibuja una de cada tantas (MAX_LIMBS gajos)', () => {
  const big = tree(layout(2000, 3), measure({ commits: 6000, branches: 2000, sizeKB: 9e6 }));
  const s = sk(big, 1);
  const starts = s.segs.filter((x) => x.k > 0 && x.a[0] === 0 && x.a[2] === 0).length;
  assert.ok(starts <= MAX_LIMBS, `${starts} gajos salen del tronco`);
  assert.ok(s.segs.length < MAX_LIMBS * 16 + 100, `${s.segs.length} tramos`);
  assert.ok(s.segs.every((x) => finite(x.a) && finite(x.b)));
  assert.ok(sk(big, 1, { maxLimbs: 10 }).segs.length < s.segs.length);
});

test('collide: quien camina no atraviesa un tronco ni se va más allá del borde', () => {
  const trunk = { x: 0, z: 0, r: 2 };
  assert.deepEqual(plain(collide(1, 0, [trunk])), [2, 0], 'adentro del tronco: queda en su borde');
  assert.deepEqual(plain(collide(3, 4, [trunk])), [3, 4], 'afuera: no se mueve');
  const [x, z] = collide(0, 0, [trunk]);
  assert.ok(Math.hypot(x, z) >= 2 - 1e-9, 'justo en el centro: sale igual');
  assert.deepEqual(plain(collide(10, 0, [], 5)), [5, 0], 'más allá del borde: vuelve a él');
  // entre dos troncos juntos no queda adentro de ninguno
  const two = [
    { x: 0, z: 0, r: 2 },
    { x: 3, z: 0, r: 2 },
  ];
  const [a, b] = collide(1.5, 0.2, two);
  assert.ok(two.every((o) => Math.hypot(a - o.x, b - o.z) >= o.r - 0.05), `queda en (${a.toFixed(2)}, ${b.toFixed(2)})`);
});

test('look: a pie se mira como en un juego en primera persona: a la derecha mira a la derecha y arriba mira arriba', () => {
  // adelante, con la cabeza en `yaw`, es (-sen, -cos); arriba, una cabeza más alta (`pitch` positivo)
  const ahead = (yaw) => [-Math.sin(yaw), -Math.cos(yaw)];
  const [right] = plain(look(0, 0, 40, 0, 0.01));
  assert.ok(ahead(right)[0] > 0.3, `mover a la derecha gira a la derecha (+x): ${ahead(right)[0].toFixed(2)}`);
  const [left] = plain(look(0, 0, -40, 0, 0.01));
  assert.ok(ahead(left)[0] < -0.3, 'y a la izquierda, a la izquierda');
  const [, up] = plain(look(0, 0, 0, -30, 0.01));
  assert.ok(up > 0.2, `mover hacia arriba levanta la cabeza: ${up.toFixed(2)}`);
  const [, down] = plain(look(0, 0, 0, 30, 0.01));
  assert.ok(down < -0.2, 'y hacia abajo la baja');
  assert.deepEqual(plain(look(0.5, 0.1, 0, 0, 0.01)), [0.5, 0.1], 'sin moverse, nada cambia');
  let top = 0;
  for (let i = 0; i < 50; i++) [, top] = plain(look(0, top, 0, -100, 0.01));
  assert.ok(top <= 1.2 && top > 1, `no se da vuelta mirando hacia arriba: ${top}`);
  assert.deepEqual(plain(look(0.5, 0.1, 900, 0, 0.01)), [0.5, 0.1], 'un salto absurdo del mouse capturado no se cuenta');
  assert.deepEqual(plain(look(0.5, 0.1, NaN, 0, 0.01)), [0.5, 0.1], 'ni un movimiento que no es número');
});
