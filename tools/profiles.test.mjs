#!/usr/bin/env node
/* Pruebas de los perfiles (js/profiles.js, ítem 215): cómo se guardan, se cambian y se quitan, y que nada se pierde si el
   almacenamiento está lleno o lo guardado está roto. Los botones y las dos ventanas los prueba el smoke.

     node --test                      todas las pruebas (archivos *.test.mjs)
     node tools/profiles.test.mjs     solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ctx = vm.createContext({ URL, URLSearchParams, GB: {} });
ctx.window = ctx;
vm.runInContext(readFileSync(new URL('../js/profiles.js', import.meta.url), 'utf8'), ctx, { filename: 'profiles.js' });
const P = ctx.GB.profiles;
const plain = (x) => JSON.parse(JSON.stringify(x ?? null));

/** Como U.store: calla si no puede guardar. `fits(clave, texto)` dice si cabe. */
function fakeStore(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  const store = {
    fits: () => true,
    get: (k, d) => (m.has(k) ? JSON.parse(m.get(k)) : d),
    set(k, v) {
      if (v == null) m.delete(k);
      else if (store.fits(k, JSON.stringify(v))) m.set(k, JSON.stringify(v));
    },
    all: () => Object.fromEntries([...m].map(([k, v]) => [k, JSON.parse(v)])),
  };
  return store;
}
const go = (store, next) => next && P.commit(store, next.state, next.live);
const LIVE = { repos: ['acme/web', 'gitlab:a/b'], repo: 'gitlab:a/b', owners: { acme: ['web', 'api'] } };

test('el primer perfil deja lo de ahora en el principal y abre uno vacío; ida y vuelta no pierde repos, orden, repo a la vista ni organizaciones', () => {
  const store = fakeStore({ ...LIVE, token: 'ghp_x', mine: { owners: ['acme'] } });
  assert.equal(go(store, P.create(P.read(store), P.now(store), { id: 'p1', name: ' Trabajo\n', first: 'Principal' })), true);
  let all = store.all();
  assert.deepEqual([all.repos, all.repo, all.owners], [undefined, undefined, undefined], 'el nuevo empieza vacío');
  assert.deepEqual(all.profiles.list.map((p) => [p.name, !!p.main]), [['Principal', true], ['Trabajo', false]]);
  assert.equal(all.profiles.active, 'p1');
  store.set('repos', ['otra/cosa']);
  store.set('repo', 'otra/cosa');
  assert.equal(go(store, P.change(P.read(store), P.now(store), 'main')), true);
  all = store.all();
  assert.deepEqual({ repos: all.repos, repo: all.repo, owners: all.owners }, LIVE);
  assert.equal(go(store, P.change(P.read(store), P.now(store), 'p1')), true);
  assert.deepEqual(store.all().repos, ['otra/cosa']);
  assert.ok(!JSON.stringify(store.all().profiles).includes('ghp_x'), 'ningún token entra en los perfiles');
  assert.equal(store.all().token, 'ghp_x');
});

test('si el almacenamiento se llena, en la lista o en las claves de siempre, no cambia nada', () => {
  for (const clave of ['profiles', 'repos', 'owners']) {
    const store = fakeStore({ ...LIVE });
    go(store, P.create(null, P.now(store), { id: 'p1', name: 'B', first: 'A' }));
    store.set('repos', ['otra/cosa']);
    const antes = store.all();
    const next = P.change(P.read(store), P.now(store), 'main');
    let lleno = true; // solo falla la primera vez: devolver lo que había sí cabe
    store.fits = (k) => !(k === clave && lleno && !(lleno = false));
    assert.equal(P.commit(store, next.state, next.live), false, clave);
    assert.deepEqual(store.all(), antes, clave);
  }
});

test('lo guardado que no se entiende no cuenta: sin versión, sin el perfil en uso, repetidos o con otros tipos', () => {
  assert.equal(P.clean(null), null);
  assert.equal(P.clean({ v: 2, active: 'a', list: [{ id: 'a', name: 'A' }] }), null);
  assert.equal(P.clean({ v: 1, active: 'z', list: [{ id: 'a', name: 'A' }] }), null);
  assert.equal(P.clean({ v: 1, active: 'a', list: 'no' }), null);
  const c = plain(P.clean({ v: 1, active: 'a', list: [{ id: 'a', name: 'A\u0000  b', repos: ['x/y', 3], repo: 7, owners: { acme: ['web', null], mal: 'no' }, token: 'ghp_x' }, { id: 'a', name: 'otro' }, null, { id: 'b', name: ' ' }] }));
  assert.deepEqual(c, { v: 1, active: 'a', list: [{ id: 'a', name: 'A b', repos: ['x/y'], repo: null, owners: { acme: ['web'] } }] });
});

test('crear pide un nombre y para en el máximo; cambiar el nombre no toca nada más', () => {
  const uno = P.create(null, LIVE, { id: 'p1', name: 'B', first: 'A' }).state;
  assert.equal(P.create(uno, LIVE, { id: 'p2', name: '  ' }), null);
  assert.equal(P.create(uno, LIVE, { id: 'p1', name: 'C' }), null, 'un id repetido');
  assert.equal(P.change(uno, LIVE, 'no-está'), null);
  assert.equal(P.change(null, LIVE, 'main'), null);
  let s = uno;
  for (let i = 2; i < P.MAX; i++) s = P.create(s, LIVE, { id: 'p' + i, name: 'n' + i }).state;
  assert.equal(s.list.length, P.MAX);
  assert.equal(P.create(s, LIVE, { id: 'más', name: 'más' }), null);
  assert.equal(P.current(P.rename(uno, 'p1', 'Casa')).name, 'Casa');
  assert.equal(P.rename(uno, 'p1', ' '), uno);
  assert.equal(P.create(uno, LIVE, { id: 'p9', name: 'x'.repeat(99) }).state.list.at(-1).name.length, P.NAME_MAX);
});

test('ni el perfil en uso ni el principal se quitan; al quedar uno solo sigue siendo el mismo, con sus repos', () => {
  const store = fakeStore({ ...LIVE });
  go(store, P.create(null, P.now(store), { id: 'p1', name: 'B', first: 'A' }));
  const s = P.read(store);
  assert.equal(P.remove(s, 'p1'), s);
  assert.equal(P.remove(s, 'main'), s);
  go(store, P.change(s, P.now(store), 'main'));
  assert.equal(P.commit(store, P.remove(P.read(store), 'p1')), true);
  assert.deepEqual(plain(P.read(store).list.map((p) => p.id)), ['main']);
  assert.equal(P.read(store).active, 'main', 'una ventana abierta en él sigue guardando');
  assert.deepEqual(plain(P.now(store)), LIVE);
});

test('unos perfiles que no se entienden dejan copia antes de crear encima', () => {
  const raro = { v: 9, active: 'x', list: [{ id: 'x', name: 'De otra versión' }] };
  const store = fakeStore({ ...LIVE, profiles: raro });
  go(store, P.create(P.read(store), P.now(store), { id: 'p1', name: 'B', first: 'A' }));
  assert.deepEqual(plain(store.all()['profiles.bak']), raro);
  assert.equal(P.read(store).active, 'p1');
});

test('la dirección del otro perfil deja los servidores y el idioma, y nada de lo que se miraba', () => {
  const url = P.urlFor('https://x.example/app/index.html?repo=a/b&repo=c/d&commit=abc&pr=3&project=a/1&all=1&lang=es&gitlab=https%3A%2F%2Fgit.example&api=https%3A%2F%2Fghe.example%2Fapi%2Fv3#x');
  assert.equal(url, 'https://x.example/app/index.html?api=https%3A%2F%2Fghe.example%2Fapi%2Fv3&gitlab=https%3A%2F%2Fgit.example&lang=es');
});

test('dos perfiles no se llaman igual: el segundo lleva un número, al crearlo y al cambiarle el nombre', () => {
  const store = fakeStore({});
  const make = (id, name) => go(store, P.create(P.read(store), P.now(store), { id, name, first: 'Principal' }));
  make('a', 'Trabajo');
  make('b', 'trabajo');
  make('c', 'x'.repeat(60));
  make('d', 'x'.repeat(60));
  const names = () => plain(P.read(store).list.map((p) => p.name));
  assert.deepEqual(names(), ['Principal', 'Trabajo', 'trabajo 2', 'x'.repeat(40), `${'x'.repeat(38)} 2`]);
  P.commit(store, P.rename(P.read(store), 'b', 'principal'));
  assert.equal(names()[2], 'principal 2');
  P.commit(store, P.rename(P.read(store), 'b', 'principal 2'));
  assert.equal(names()[2], 'principal 2', 'el suyo no choca consigo');
});
