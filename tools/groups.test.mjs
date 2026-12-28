#!/usr/bin/env node
/* Pruebas de los proyectos (js/groups.js): cómo se agrupan los repos seguidos y qué se hace con algo guardado roto. El
   selector, el diálogo y las arboledas del 3D los prueba el smoke.

     node --test                    todas las pruebas (archivos *.test.mjs)
     node tools/groups.test.mjs     solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = vm.createContext({ GB: {} });
ctx.window = ctx;
vm.runInContext(readFileSync(new URL('../js/groups.js', import.meta.url), 'utf8'), ctx, { filename: 'groups.js' });
const G = ctx.GB.groups;
const plain = (x) => JSON.parse(JSON.stringify(x ?? null));
const base = [
  { id: 'a', name: 'Tienda', repos: ['o/web', 'o/api'] },
  { id: 'b', name: 'Notas', repos: ['o/notas'] },
];

test('crear un proyecto se lleva los repos marcados del que tenían, y un nombre que ya existe los suma a ese', () => {
  const two = G.create(base, { id: 'c', name: '  App   móvil ', keys: ['o/api', 'o/app'] });
  assert.deepEqual(plain(two.map((g) => [g.name, g.repos])), [['Tienda', ['o/web']], ['Notas', ['o/notas']], ['App móvil', ['o/api', 'o/app']]]);
  assert.deepEqual(plain(base[0].repos), ['o/web', 'o/api'], 'no muta la lista');
  const same = G.create(base, { id: 'c', name: 'TIENDA', keys: ['o/notas'] });
  assert.deepEqual(plain(same.map((g) => g.repos)), [['o/web', 'o/api', 'o/notas'], []]);
  assert.equal(G.create(base, { id: 'c', name: '  ' }), base, 'sin nombre no crea nada');
  assert.equal(G.create(base, { id: G.NONE, name: 'x' }), base, 'el id de «sin proyecto» no se puede usar');
  const full = Array.from({ length: G.MAX }, (_, i) => ({ id: `p${i}`, name: `P${i}`, repos: [] }));
  assert.equal(G.create(full, { id: 'z', name: 'otro' }), full, 'con el tope no entra otro');
});

test('un repo va en un proyecto o en ninguno; renombrar no deja dos iguales y quitar no toca a los demás', () => {
  assert.deepEqual(plain(G.assign(base, ['o/web'], 'b').map((g) => g.repos)), [['o/api'], ['o/notas', 'o/web']]);
  assert.deepEqual(plain(G.assign(base, ['o/web'], '').map((g) => g.repos)), [['o/api'], ['o/notas']]);
  assert.equal(G.of(base, 'o/api').id, 'a');
  assert.equal(G.of(base, 'o/otro'), null);
  assert.equal(G.rename(base, 'b', 'tienda')[1].name, 'tienda 2');
  assert.equal(G.rename(base, 'a', 'Tienda')[0].name, 'Tienda', 'su propio nombre no choca con él');
  assert.equal(G.rename(base, 'b', ' '), base);
  assert.deepEqual(plain(G.remove(base, 'a').map((g) => g.id)), ['b']);
});

test('split reparte los repos seguidos por proyecto, los sin proyecto al final y sin partes vacías', () => {
  assert.deepEqual(plain(G.split(base, ['x/y', 'o/api', 'o/web'])), [
    { id: 'a', name: 'Tienda', keys: ['o/api', 'o/web'] },
    { id: '-', name: '', keys: ['x/y'] },
  ]);
  assert.deepEqual(plain(G.split([], ['x/y'])), [{ id: '-', name: '', keys: ['x/y'] }]);
});

test('lo guardado roto se descarta sin romper nada, y un repo repetido queda en el primero', () => {
  for (const raw of [null, 'x', {}, 7]) assert.deepEqual(plain(G.clean(raw)), []);
  const got = G.clean([null, { id: 'a', name: 'A\u0000B', repos: ['r', 'r', 3] }, { id: 'a', name: 'otra' }, { id: '-', name: 'n' }, { id: 'b', name: '' }, { id: 'c', name: 'C', repos: ['r', 's'] }]);
  assert.deepEqual(plain(got), [{ id: 'a', name: 'A B', repos: ['r'] }, { id: 'c', name: 'C', repos: ['s'] }]);
});
