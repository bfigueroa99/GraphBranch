#!/usr/bin/env node
/* Pruebas de js/search.js: búsqueda de commits por mensaje, SHA o autor y filtro por autor, con datos fijos.

     node --test                    todas las pruebas (archivos *.test.mjs)
     node tools/search.test.mjs     solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ctx = vm.createContext({ window: { GB: {} }, URL });
vm.runInContext(readFileSync(join(root, 'js', 'search.js'), 'utf8'), ctx, { filename: 'search.js' });
const S = ctx.window.GB.search;
const plain = (x) => JSON.parse(JSON.stringify(x)); // fuera del contexto de vm, para comparar con deepEqual

const DAYMS = 86400000;

function repo() {
  const c = (sha, message, who, date, parents = []) => [sha, { sha, parents, message, date, author: who }];
  const ana = { name: 'Ana Pérez', login: 'ana' };
  const luis = { name: 'Luis', login: null };
  return {
    commits: new Map([
      c('a1b2c3d', 'Agrega login\ncuerpo largo', ana, 1),
      c('e4f5a6b', 'Arregla el Login con OAuth', luis, 3),
      c('99aa88b', 'Merge feature', ana, 4, ['a1b2c3d', 'e4f5a6b']),
      c('7c7c7c7', 'sin autor', null, 2),
    ]),
  };
}

test('busca por mensaje sin distinguir mayúsculas, del más nuevo al más viejo, con la primera línea', () => {
  const r = plain(S.find(repo(), 'login'));
  assert.equal(r.total, 2);
  assert.deepEqual(r.results.map((x) => x.sha), ['e4f5a6b', 'a1b2c3d']);
  assert.equal(r.results[1].message, 'Agrega login');
});

test('busca por SHA (prefijo o parte) y todas las palabras tienen que aparecer', () => {
  assert.deepEqual(plain(S.find(repo(), 'e4f5')).results.map((x) => x.sha), ['e4f5a6b']);
  assert.equal(S.find(repo(), 'login oauth').total, 1);
  assert.equal(S.find(repo(), 'login zzz').total, 0);
});

test('busca por autor, con @ o sin él, por nombre o por login', () => {
  assert.deepEqual(plain(S.find(repo(), '@ana')).results.map((x) => x.sha), ['99aa88b', 'a1b2c3d']);
  assert.equal(S.find(repo(), '@pérez').total, 2);
  assert.equal(S.find(repo(), '@ana login').total, 1);
  assert.equal(S.find(repo(), 'luis').total, 1);
});

test('desde: y hasta: acotan por día UTC, incluidos ambos, junto al texto; una fecha falsa es una palabra más', () => {
  const day = (d) => Date.UTC(2026, 8, d);
  const r = repo();
  r.commits.get('a1b2c3d').date = day(1) + 5000;
  r.commits.get('e4f5a6b').date = day(14) + DAYMS - 1; // último milisegundo del 14
  r.commits.get('99aa88b').date = day(20);
  r.commits.get('7c7c7c7').date = 0; // sin fecha
  const shas = (q) => plain(S.find(r, q)).results.map((x) => x.sha).sort();
  assert.deepEqual(shas('desde:2026-09-01 hasta:2026-09-14'), ['a1b2c3d', 'e4f5a6b']);
  assert.deepEqual(shas('desde:2026-09-02'), ['99aa88b', 'e4f5a6b']);
  assert.deepEqual(shas('hasta:2026-09-01'), ['a1b2c3d']);
  assert.deepEqual(shas('desde:2026-09-01 hasta:2026-09-14 login'), ['a1b2c3d', 'e4f5a6b']);
  assert.deepEqual(shas('desde:2026-09-02 login'), ['e4f5a6b']);
  assert.deepEqual(shas('HASTA:2026-09-14 @ana'), ['a1b2c3d']);
  assert.deepEqual(shas('desde:2026-02-31'), [], 'una fecha que no existe se busca como texto');
  assert.deepEqual(shas('desde:hoy'), []);
});

test('el filtro por autor usa la clave (login o nombre) y se combina con el texto', () => {
  assert.equal(S.find(repo(), '', { author: 'ana' }).total, 2);
  assert.equal(S.find(repo(), '', { author: 'Luis' }).total, 1);
  assert.equal(S.find(repo(), 'merge', { author: 'Luis' }).total, 0);
});

test('el límite recorta la lista pero el total sigue entero; el merge se marca', () => {
  const r = plain(S.find(repo(), '', { limit: 2 }));
  assert.equal(r.results.length, 2);
  assert.equal(r.total, 4);
  assert.equal(r.results[0].merge, true);
});

test('los autores salen con su cuenta, del que más commits tiene, y un commit sin autor no entra', () => {
  assert.deepEqual(plain(S.authors(repo())), [
    { key: 'ana', name: 'Ana Pérez', count: 2 },
    { key: 'Luis', name: 'Luis', count: 1 },
  ]);
});

function repoWithBranches() {
  const ana = { name: 'Ana Pérez', login: 'ana' };
  const luis = { name: 'Luis', login: null };
  const c = (sha, who, parents = [], date = 1) => [sha, { sha, parents, message: sha, date, author: who }];
  return {
    repo: { defaultBranch: 'main' },
    commits: new Map([c('m1', luis), c('m2', luis, ['m1']), c('a1', ana, ['m1']), c('a2', luis, ['a1']), c('l1', luis, ['m2']), c('x1', ana, ['m2'])]),
    branches: new Map([
      ['main', { name: 'main', sha: 'm2', isDefault: true }],
      ['feat-ana', { name: 'feat-ana', sha: 'a2' }], // un commit de Ana y uno de Luis
      ['fix-luis', { name: 'fix-luis', sha: 'l1' }],
      ['viejo', { name: 'viejo', sha: 'm1' }], // apunta a un commit que ya está en main
      ['sin-historia', { name: 'sin-historia', sha: 'zzz' }],
    ]),
    pulls: new Map([[1, { number: 1, head: 'fix-luis', sameRepo: true }], [2, { number: 2, head: 'feat-ana', sameRepo: true }], [3, { number: 3, head: 'fork:x', sameRepo: false }]]),
  };
}

test('byAuthor deja la rama por defecto y las ramas con commits de esa persona, y quita los PR de las demás', () => {
  const d = repoWithBranches();
  const r = S.byAuthor(d, 'ana');
  assert.deepEqual([...r.data.branches.keys()], ['main', 'feat-ana', 'sin-historia']);
  assert.deepEqual([...r.data.pulls.keys()], [2, 3]);
  assert.equal(r.shown, 2);
  assert.equal(r.total, 4);
  assert.equal(d.branches.size, 5, 'no muta los datos');
});

test('byAuthor cuenta solo lo que la rama suma sobre la por defecto y no hace nada sin autor', () => {
  const d = repoWithBranches();
  // x1 (de Ana) cuelga de m2 pero ninguna rama lo alcanza: fix-luis no es de Ana aunque comparta historia con main
  assert.ok(!S.byAuthor(d, 'ana').data.branches.has('fix-luis'));
  assert.deepEqual([...S.byAuthor(d, 'Luis').data.branches.keys()], ['main', 'feat-ana', 'fix-luis', 'sin-historia']);
  assert.equal(S.byAuthor(d, '').data, d);
});

test('pathParam lee ?path= de la URL: recorta, quita la barra inicial y los caracteres de control, y limita el largo', () => {
  const q = (s) => new URLSearchParams(s);
  assert.equal(S.pathParam(q('')), '');
  assert.equal(S.pathParam(q('repo=a/b')), '');
  assert.equal(S.pathParam(q('path=src/')), 'src/');
  assert.equal(S.pathParam(q('path=%20%20/src/app.js%20')), 'src/app.js');
  assert.equal(S.pathParam(q('path=a%00b%0Ac')), 'abc');
  assert.equal(S.pathParam(q('path=' + 'x'.repeat(500))).length, 200);
  assert.equal(S.pathParam(null), '');
});

test('authorParam lee ?author= de la URL: recorta, quita caracteres de control y limita el largo', () => {
  const q = (s) => new URLSearchParams(s);
  assert.equal(S.authorParam(q('')), '');
  assert.equal(S.authorParam(q('path=src/')), '');
  assert.equal(S.authorParam(q('author=ana')), 'ana');
  assert.equal(S.authorParam(q('author=%20Ana%20Ruiz%20')), 'Ana Ruiz');
  assert.equal(S.authorParam(q('author=a%00b%0Ac')), 'abc');
  assert.equal(S.authorParam(q('author=' + 'x'.repeat(300))).length, 100);
  assert.equal(S.authorParam(null), '');
});

test('queryParam lee ?q= de la URL: recorta, quita caracteres de control y limita el largo', () => {
  const q = (s) => new URLSearchParams(s);
  assert.equal(S.queryParam(q('')), '');
  assert.equal(S.queryParam(q('path=src/')), '');
  assert.equal(S.queryParam(q('q=fix')), 'fix');
  assert.equal(S.queryParam(q('q=%20arregla%20bug%20')), 'arregla bug');
  assert.equal(S.queryParam(q('q=a%00b%0Ac')), 'abc');
  assert.equal(S.queryParam(q('q=' + 'x'.repeat(300))).length, 100);
  assert.equal(S.queryParam(null), '');
});

test('limitBranches: deja la rama por defecto y las de commit más reciente, sin mutar', () => {
  const commits = new Map();
  const branches = new Map();
  [['main', 1], ['a', 5], ['b', 9], ['c', 7], ['d', 3]].forEach(([name, date], i) => {
    commits.set('s' + i, { sha: 's' + i, parents: [], message: name, date });
    branches.set(name, { name, sha: 's' + i });
  });
  branches.set('esperando', { name: 'esperando', sha: 'sinhistoria' });
  const data = { repo: { defaultBranch: 'main' }, commits, branches, pulls: new Map([[1, { sameRepo: true, head: 'd' }], [2, { sameRepo: true, head: 'b' }]]) };
  const v = S.limitBranches(data, 3);
  assert.deepEqual([...v.branches.keys()], ['main', 'b', 'c', 'esperando']);
  assert.deepEqual([...v.pulls.keys()], [2]);
  assert.equal(data.branches.size, 6);
  assert.equal(S.limitBranches(data, 0), data);
  assert.equal(S.limitBranches(data, 5), data);
  assert.deepEqual([...S.limitBranches(data, 1).branches.keys()], ['main', 'esperando']);
});

test('withOpenPr deja las ramas con un PR abierto de la misma repo, la por defecto y las sin historia, sin mutar', () => {
  const br = (name, sha) => [name, { name, sha }];
  const pr = (n, head, sameRepo = true) => [n, { number: n, head, sameRepo }];
  const data = {
    repo: { defaultBranch: 'main' },
    commits: new Map([['a', {}], ['b', {}], ['c', {}], ['d', {}]]),
    branches: new Map([br('main', 'a'), br('con-pr', 'b'), br('sin-pr', 'c'), br('fork-homonima', 'd'), br('esperando', 'zz')]),
    // un PR desde un fork con el mismo nombre de rama no cuenta: su rama no es la de este repo
    pulls: new Map([pr(1, 'con-pr'), pr(2, 'fork-homonima', false)]),
  };
  const v = S.withOpenPr(data);
  assert.deepEqual([...v.branches.keys()], ['main', 'con-pr', 'esperando']);
  assert.deepEqual([...v.pulls.keys()], [1, 2]);
  assert.equal(data.branches.size, 5);
  // sin ningún PR abierto queda solo la rama por defecto (y la que espera su historia)
  assert.deepEqual([...S.withOpenPr({ ...data, pulls: new Map() }).branches.keys()], ['main', 'esperando']);
  // si todas tienen PR, no hay nada que quitar
  const all = { ...data, branches: new Map([br('main', 'a'), br('con-pr', 'b')]) };
  assert.equal(S.withOpenPr(all), all);
});

test('byBranches oculta ramas o deja una sola, siempre con la rama por defecto y sin mutar', () => {
  const br = (name, sha) => [name, { name, sha }];
  const data = {
    repo: { defaultBranch: 'main' },
    commits: new Map([['a', {}], ['b', {}], ['c', {}]]),
    branches: new Map([br('main', 'a'), br('f1', 'b'), br('f2', 'c'), br('lejana', 'zz')]),
    pulls: new Map([[1, { head: 'f1', sameRepo: true }], [2, { head: 'f2', sameRepo: true }]]),
  };
  const none = S.byBranches(data, { hidden: [], solo: '' });
  assert.equal(none.data, data);
  assert.equal(none.total, 3);
  const hid = S.byBranches(data, { hidden: ['f1', 'main'], solo: '' });
  assert.deepEqual([...hid.data.branches.keys()], ['main', 'f2', 'lejana']);
  assert.deepEqual([...hid.data.pulls.keys()], [2]);
  assert.equal(hid.shown, 2);
  const solo = S.byBranches(data, { hidden: [], solo: 'f2' });
  assert.deepEqual([...solo.data.branches.keys()], ['main', 'f2', 'lejana']);
  assert.equal(data.branches.size, 4);
});

test('byBranches pliega las ramas de un prefijo en la más reciente, con su cuenta (ítem 290)', () => {
  const br = (name, sha) => [name, { name, sha }];
  const data = {
    repo: { defaultBranch: 'bot/main' },
    commits: new Map([['a', { date: 9 }], ['b', { date: 1 }], ['c', { date: 5 }], ['d', { date: 3 }], ['e', { date: 2 }]]),
    branches: new Map([br('bot/main', 'a'), br('bot/x', 'b'), br('bot/y/z', 'c'), br('bot/w', 'd'), br('fix/uno', 'e'), br('bot/lejana', 'zz')]),
    pulls: new Map([[1, { head: 'bot/x', sameRepo: true }], [2, { head: 'bot/y/z', sameRepo: true }], [3, { head: 'bot/x', sameRepo: false }]]),
  };
  const view = { hidden: [], solo: '', folded: ['bot/', 'fix/', 'nada/'] };
  const r = S.byBranches(data, view);
  assert.deepEqual([...r.data.branches.keys()], ['bot/main', 'bot/y/z', 'fix/uno', 'bot/lejana'], 'queda la más reciente; la por defecto, la que está sola en su prefijo y la que no cargó, también');
  assert.deepEqual(plain([...r.folds]), [['bot/y/z', { prefix: 'bot/', n: 4, top: 'bot/y/z' }]], 'la cuenta es la de todas las ramas del prefijo, también la que no cargó');
  assert.deepEqual([...r.data.pulls.keys()], [2, 3]);
  assert.deepEqual([r.shown, r.total], [3, 5]);
  assert.equal(data.branches.size, 6);
  // una oculta no cuenta ni representa, y una fijada se queda fuera del pliegue
  const hid = S.byBranches(data, { ...view, hidden: ['bot/y/z'] });
  assert.deepEqual(plain([...hid.folds.values()]), [{ prefix: 'bot/', n: 3, top: 'bot/w' }]);
  assert.ok(!hid.data.branches.has('bot/y/z'));
  const pin = S.byBranches({ ...data, branches: new Map([...data.branches, br('bot/v', 'e')]) }, { ...view, pins: new Set(['bot/x']) });
  assert.ok(pin.data.branches.has('bot/x') && !pin.data.branches.has('bot/v'));
  // «Solo esta» manda, y sin dos ramas que juntar no hay pliegue
  assert.equal(S.byBranches(data, { ...view, solo: 'bot/x' }).folds.size, 0);
  assert.equal(S.byBranches(data, { hidden: [], solo: '', folded: ['fix/'] }).data, data);
  assert.equal(S.foldOf(data, view, S.prefixOf('suelta')), null);
});

test('firstParent deja la cadena del primer padre de cada rama, sin mutar', () => {
  const c = (sha, parents = []) => [sha, { sha, parents, message: sha, date: 1 }];
  const data = {
    commits: new Map([c('r'), c('m1', ['r']), c('f1', ['r']), c('f2', ['f1']), c('mm', ['m1', 'f2']), c('x1', ['mm']), c('lonely', ['ausente'])]),
    branches: new Map([
      ['main', { name: 'main', sha: 'x1' }],
      ['viva', { name: 'viva', sha: 'f2' }],
      ['sin-historia', { name: 'sin-historia', sha: 'nada' }],
      ['huerfana', { name: 'huerfana', sha: 'lonely' }],
    ]),
    pulls: new Map(),
  };
  const r = S.firstParent(data);
  assert.deepEqual(plain([...r.commits.keys()].sort()), ['f1', 'f2', 'lonely', 'm1', 'mm', 'r', 'x1']);
  assert.deepEqual(plain(r.commits.get('mm').parents), ['m1']);
  assert.deepEqual(plain(r.commits.get('lonely').parents), ['ausente']);
  assert.equal(r.branches, data.branches);
  assert.deepEqual(plain(data.commits.get('mm').parents), ['m1', 'f2']); // no muta
  // sin la rama viva, lo que solo trajo el merge desaparece
  const solo = S.firstParent({ ...data, branches: new Map([['main', data.branches.get('main')]]) });
  assert.deepEqual(plain([...solo.commits.keys()].sort()), ['m1', 'mm', 'r', 'x1']);
});

test('firstParentParam lee ?firstparent= de la URL: presente enciende, 0/false/no/off apagan', () => {
  const q = (s) => new URLSearchParams(s);
  assert.equal(S.firstParentParam(q('firstparent=1')), true);
  assert.equal(S.firstParentParam(q('firstparent')), true);
  assert.equal(S.firstParentParam(q('firstparent=0')), false);
  assert.equal(S.firstParentParam(q('firstparent=OFF')), false);
  assert.equal(S.firstParentParam(q('x=1')), false);
  assert.equal(S.firstParentParam(null), false);
});

test('branchViewParam lee ?solo= y ?ocultar= de la URL: solo manda, ocultar se repite, sin caracteres de control', () => {
  const q = (s) => new URLSearchParams(s);
  assert.equal(S.branchViewParam(q('')), null);
  assert.equal(S.branchViewParam(null), null);
  assert.equal(JSON.stringify(S.branchViewParam(q('solo=feature%2Fa'))), JSON.stringify({ hidden: [], solo: 'feature/a' }));
  assert.equal(JSON.stringify(S.branchViewParam(q('ocultar=a&ocultar=b,c&ocultar=a'))), JSON.stringify({ hidden: ['a', 'b,c'], solo: '' }));
  assert.equal(JSON.stringify(S.branchViewParam(q('solo=x&ocultar=y'))), JSON.stringify({ hidden: [], solo: 'x' }));
  assert.equal(JSON.stringify(S.branchViewParam(q('plegar=dependabot/&plegar=fix/uno&plegar=sin-barra&ocultar=a'))), JSON.stringify({ hidden: ['a'], solo: '', folded: ['dependabot/', 'fix/'] }));
  assert.equal(S.branchViewParam(q('solo=%20&ocultar=&plegar=x')), null);
  assert.equal(S.branchViewParam(q('solo=a%00b')).solo, 'ab');
  assert.equal(S.branchViewParam(q('solo=' + 'x'.repeat(500))).solo.length, 200);
});

test('prParam lee ?pr= de la URL: un entero positivo, con o sin #; todo lo demás es 0', () => {
  const q = (s) => new URLSearchParams(s);
  assert.equal(S.prParam(q('')), 0);
  assert.equal(S.prParam(q('pr=12')), 12);
  assert.equal(S.prParam(q('pr=%2312')), 12);
  assert.equal(S.prParam(q('pr=%20 7 ')), 7);
  for (const bad of ['pr=', 'pr=0x1', 'pr=-3', 'pr=1.5', 'pr=abc', 'pr=1234567890', 'pr=<b>1</b>']) assert.equal(S.prParam(q(bad)), 0, bad);
  assert.equal(S.prParam(null), 0);
});

test('el enlace a un commit (ítem 269): ?commit= lee un sha, bySha lo encuentra si es uno solo, y commitUrl solo lleva el servidor propio del repo', () => {
  const q = (s) => new URLSearchParams(s);
  assert.equal(S.commitParam(q('commit=ABC1234')), 'abc1234');
  assert.equal(S.commitParam(q('commit=%20' + 'a'.repeat(40) + '%20')), 'a'.repeat(40));
  for (const bad of ['', 'commit=', 'commit=abc123', 'commit=main', 'commit=<b>1234567', 'commit=' + 'a'.repeat(65)]) assert.equal(S.commitParam(q(bad)), '', bad);
  assert.equal(S.commitParam(null), '');
  const shas = ['abc1234f', 'abc1234e', 'def56789', 'def5678'];
  assert.equal(S.bySha(shas, 'abc1234f'), 'abc1234f');
  assert.equal(S.bySha(shas, 'abc1234'), '', 'dos empiezan así: no adivina');
  assert.equal(S.bySha(shas, 'def5678'), 'def5678', 'el entero gana a uno más largo');
  assert.equal(S.bySha(shas, 'def5'), '');
  assert.equal(S.bySha(shas, '0000000'), '');
  assert.equal(S.commitUrl('https://x.io/app/index.html?repo=c/d&author=ana&tv=1#z', 'o/r', 'abc1234f'), 'https://x.io/app/index.html?repo=o%2Fr&commit=abc1234f');
  assert.equal(S.commitUrl('https://x.io/?repo=c/d&author=ana', 'o/r', null), 'https://x.io/?repo=o%2Fr', 'sin commit, solo el repo (el del código QR, ítem 311)');
  assert.equal(S.commitUrl('https://x.io/?gitlab=https://git.acme.com&api=https://otro&lang=ar', 'gitlab:g/p', 'abc1234f', ['gitlab', 'https://git.acme.com']), 'https://x.io/?gitlab=https%3A%2F%2Fgit.acme.com&repo=gitlab%3Ag%2Fp&commit=abc1234f');
});

test('columnText arma «Autor · fecha» para las columnas del grafo 2D, con lo que falte', () => {
  const fmt = (ms) => `d${ms}`;
  assert.equal(S.columnText({ author: { name: 'Ana Pérez', login: 'ana' }, date: 5 }, fmt), 'Ana Pérez · d5');
  assert.equal(S.columnText({ author: { name: '', login: 'ana' }, date: 5 }, fmt), 'ana · d5');
  assert.equal(S.columnText({ author: {}, date: 5 }, fmt, 'Desconocido'), 'Desconocido · d5');
  assert.equal(S.columnText({ author: { name: 'Luis' } }, fmt), 'Luis');
});

test('columnParts da [SHA corto, autor, fecha] con cada parte en su lugar, vacía si falta', () => {
  const fmt = (ms) => 'd' + ms;
  assert.deepEqual([...S.columnParts({ sha: 'a1b2c3d4e5f6', author: { name: 'Ana · Luz' }, date: 5 }, fmt)], ['a1b2c3d', 'Ana · Luz', 'd5']);
  assert.deepEqual([...S.columnParts({ author: {}, date: 5 }, fmt, 'Desconocido')], ['', 'Desconocido', 'd5']);
  assert.deepEqual([...S.columnParts({ sha: 'a1b2c3d4e5' }, fmt)], ['a1b2c3d', '', '']);
  assert.deepEqual([...S.columnParts(null, fmt)], ['', '', '']);
});

test('columnText antepone el SHA corto (7 caracteres) a «Autor · fecha»', () => {
  const fmt = (ms) => `d${ms}`;
  assert.equal(S.columnText({ sha: 'a1b2c3d4e5f6a7b8c9d0', author: { name: 'Ana' }, date: 5 }, fmt), 'a1b2c3d · Ana · d5');
  assert.equal(S.columnText({ sha: 'abc', author: { name: 'Ana' } }, fmt), 'abc · Ana');
  assert.equal(S.columnText({ sha: 'a1b2c3d4e5' }, fmt), 'a1b2c3d');
  assert.equal(S.columnText({ sha: 42, author: { name: 'Ana' } }, fmt), 'Ana', 'un SHA que no es texto no se escribe');
});

test('@ana encuentra también los commits que Ana firma como coautora (ítem 307)', () => {
  ctx.window.GB.agents = { withOf: (c) => c.co || [] };
  const commits = new Map([
    ['a1', { sha: 'a1', message: 'Uno', date: 2, author: { name: 'Beto' }, co: [{ name: 'Ana Soto', login: 'anas' }] }],
    ['b2', { sha: 'b2', message: 'Dos', date: 1, author: { name: 'Beto' } }],
  ]);
  const ids = (q) => [...S.find({ commits }, q).results].map((r) => r.sha);
  assert.deepEqual(ids('@ana'), ['a1']);
  assert.deepEqual(ids('@anas'), ['a1']);
  assert.deepEqual(ids('@beto'), ['a1', 'b2']);
  delete ctx.window.GB.agents;
  assert.deepEqual(ids('@ana'), []);
});
