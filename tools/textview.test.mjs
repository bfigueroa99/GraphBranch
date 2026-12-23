#!/usr/bin/env node
/* Pruebas de js/textview.js: el árbol de ramas y commits de la vista de texto, con datos fijos.

     node --test                      todas las pruebas (archivos *.test.mjs)
     node tools/textview.test.mjs     solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ctx = vm.createContext({ window: { GB: {} } });
vm.runInContext(readFileSync(join(root, 'js', 'textview.js'), 'utf8'), ctx, { filename: 'textview.js' });
const raw = ctx.window.GB.textview.build;
const build = (...a) => JSON.parse(JSON.stringify(raw(...a))); // fuera del contexto de vm, para comparar con deepEqual

function repo() {
  const c = (sha, parents, message, date) => [sha, { sha, parents, message, date, author: { name: 'Ana' } }];
  return {
    repo: { defaultBranch: 'main' },
    commits: new Map([
      c('a1', [], 'raíz\ncuerpo', 1),
      c('a2', ['a1'], 'segundo', 2),
      c('m3', ['a2', 'f2'], 'Merge feature', 4),
      c('f2', ['a2'], 'trabajo en feature', 3),
    ]),
    branches: new Map([
      ['feature', { name: 'feature', sha: 'f2', movedAt: 3 }],
      ['main', { name: 'main', sha: 'm3', isDefault: true, movedAt: 4 }],
      ['vacia', { name: 'vacia', sha: null }],
    ]),
    tags: new Map([['a2', ['v1.0']]]),
  };
}

test('la rama por defecto va primero y las sin historia no entran', () => {
  const t = build(repo());
  assert.deepEqual(t.branches.map((b) => b.name), ['main', 'feature']);
  assert.equal(t.total, 2);
  assert.equal(t.branches[0].isDefault, true);
});

test('cada rama sigue el primer padre, del más nuevo al más viejo, con su primera línea, merge y tags', () => {
  const [main] = build(repo()).branches;
  assert.deepEqual(main.commits.map((c) => c.sha), ['m3', 'a2', 'a1']);
  assert.equal(main.commits[0].merge, true);
  assert.equal(main.commits[2].message, 'raíz');
  assert.deepEqual(main.commits[1].tags, ['v1.0']);
});

test('los límites por rama y de ramas se respetan, y un ciclo no cuelga', () => {
  const d = repo();
  assert.equal(build(d, { perBranch: 2 }).branches[0].commits.length, 2);
  assert.equal(build(d, { maxBranches: 1 }).branches.length, 1);
  assert.equal(build(d, { maxBranches: 1 }).total, 2);
  d.commits.get('a1').parents = ['m3'];
  assert.equal(build(d).branches[0].commits.length, 3);
});

test('news solo cuenta ramas y commits que no se habían leído', () => {
  const d = repo();
  const tree = build(d);
  const seen = { branches: new Set(), shas: new Set() };
  const first = JSON.parse(JSON.stringify(ctx.window.GB.textview.news(tree, seen)));
  assert.deepEqual(first.branches.sort(), ['feature', 'main']);
  assert.equal(first.commits.length, 4); // m3, a2, a1 y f2, cada uno una vez aunque salga en dos ramas
  for (const b of first.branches) seen.branches.add(b);
  for (const c of first.commits) seen.shas.add(c);
  const again = JSON.parse(JSON.stringify(ctx.window.GB.textview.news(tree, seen)));
  assert.deepEqual(again, { branches: [], commits: [] });
  d.commits.set('n5', { sha: 'n5', parents: ['m3'], message: 'nuevo', date: 5, author: { name: 'Ana' } });
  d.branches.get('main').sha = 'n5';
  d.branches.set('hotfix', { name: 'hotfix', sha: 'n5', movedAt: 5 });
  const next = JSON.parse(JSON.stringify(ctx.window.GB.textview.news(build(d), seen)));
  assert.deepEqual(next.branches, ['hotfix']);
  assert.deepEqual(next.commits, ['n5']);
});

test('filter deja las ramas cuyo nombre contiene el texto, sin importar mayúsculas', () => {
  const tree = build(repo());
  const names = (q) => ctx.window.GB.textview.filter(tree, q).map((b) => b.name);
  assert.deepEqual(names('FEAT'), ['feature']);
  assert.deepEqual(names('  '), ['main', 'feature']);
  assert.deepEqual(names('zzz'), []);
});

test('con el filtro por ruta solo quedan los commits que la tocaron, y las ramas sin ninguno se van', () => {
  const t = build(repo(), { paths: new Set(['a1', 'f2']) });
  assert.deepEqual(t.branches.map((b) => b.name), ['main', 'feature']);
  assert.deepEqual(t.branches[0].commits.map((c) => c.sha), ['a1']);
  assert.deepEqual(t.branches[1].commits.map((c) => c.sha), ['f2', 'a1']);
  assert.equal(t.total, 2);
  assert.deepEqual(build(repo(), { paths: new Set(['f2']) }).branches.map((b) => b.name), ['feature']);
  assert.deepEqual(build(repo(), { paths: new Set(['zzz']) }).branches, []);
});

test('el filtro por ruta no consume el cupo con ramas que no tocaron la ruta', () => {
  const d = repo();
  d.branches.set('otra', { name: 'otra', sha: 'f2', movedAt: 2 });
  const paths = new Set(['f2']); // main no lo alcanza por su primer padre
  const t = build(d, { paths, maxBranches: 1 });
  assert.deepEqual(t.branches.map((b) => b.name), ['feature']);
  assert.deepEqual(t.branches[0].commits.map((c) => c.sha), ['f2']);
  assert.equal(t.total, 3); // mantiene el total de ramas cargadas, antes del filtro
  assert.deepEqual(build(d, { paths, maxBranches: 0 }).branches, []);
});

test('scopeText dice el filtro por autor y el de ruta, y nada sin filtros', () => {
  const text = (k, p) => `${k}:${JSON.stringify(p)}`;
  const st = ctx.window.GB.textview.scopeText;
  assert.equal(st(null, text), '');
  assert.equal(st({ author: 'Ana', shown: 2, total: 5 }, text), 'textview.scopeAuthor:{"author":"Ana","shown":2,"total":5}');
  assert.equal(st({ path: 'src/', count: 3 }, text), 'textview.scopePath:{"path":"src/","n":3}');
  assert.match(st({ author: 'Ana', shown: 1, total: 1, path: 'src/', count: 3 }, text), /scopeAuthor.*\. textview\.scopePath/);
});

test('openParam: ?vista=texto y ?view=text piden abrir la vista de texto; cualquier otra cosa, no', () => {
  const op = ctx.window.GB.textview.openParam;
  const q = (s) => new URLSearchParams(s);
  assert.equal(op(q('vista=texto')), true);
  assert.equal(op(q('vista=%20Texto%20')), true);
  assert.equal(op(q('view=text')), true);
  assert.equal(op(q('view=%20Text%20')), true);
  assert.equal(op(q('view=graph')), false);
  assert.equal(op(q('view=texto')), false);
  assert.equal(op(q('vista=grafo')), false);
  assert.equal(op(q('')), false);
  assert.equal(op(null), false);
});

test('taggedCount cuenta los commits con tag una vez, aunque salgan en dos ramas', () => {
  const d = repo();
  d.tags.set('f2', ['rc1', 'rc1-b']);
  d.branches.set('otra', { name: 'otra', sha: 'f2', movedAt: 1 });
  const tree = raw(d);
  assert.equal(ctx.window.GB.textview.taggedCount(tree), 2); // a2 y f2
  assert.equal(ctx.window.GB.textview.taggedCount({ branches: [] }), 0);
});

test('los releases del feed marcan el commit de su tag (o su sha) y se cuentan una vez', () => {
  const { releaseMarks, releasedCount } = ctx.window.GB.textview;
  const marks = releaseMarks([
    { kind: 'release', title: { key: 'act.release', params: { tag: 'v1.0' } } },
    { kind: 'release', title: { key: 'act.release', params: { tag: 'v2' } }, sha: 'f2' },
    { kind: 'push', title: { params: { tag: 'v9' } } },
  ]);
  assert.deepEqual([...marks.tags], ['v1.0', 'v2']);
  const tree = build(repo(), { releases: marks });
  const main = tree.branches.find((b) => b.name === 'main');
  const a2 = main.commits.find((c) => c.sha === 'a2');
  assert.deepEqual(a2.releases, ['v1.0']);
  assert.deepEqual(a2.tags, []); // ya no sale también como tag suelto
  assert.deepEqual(tree.branches.find((b) => b.name === 'feature').commits[0].releases, ['v2']);
  assert.equal(releasedCount(tree), 2);
  assert.equal(releasedCount(build(repo())), 0); // sin releases, nada cambia
  assert.deepEqual(build(repo()).branches[0].commits[1].tags, ['v1.0']);
});

test('los forks activos ya cargados salen del más reciente al más viejo, solo con https y push, y solo si se piden', () => {
  const { forks } = ctx.window.GB.textview;
  const d = repo();
  d.forks = [
    { fullName: 'a/viejo', url: 'https://github.com/a/viejo', pushedAt: '2026-01-01T00:00:00Z' },
    { fullName: 'b/nuevo', url: 'https://github.com/b/nuevo', pushedAt: '2026-03-01T00:00:00Z' },
    { fullName: 'c/js', url: 'javascript:alert(1)', pushedAt: '2026-04-01T00:00:00Z' },
    { fullName: 'd/sin-push', url: 'https://github.com/d/sin-push' },
  ];
  const f = forks(d);
  assert.deepEqual(f.rows.map((r) => r.name), ['b/nuevo', 'a/viejo']);
  assert.equal(f.total, 2);
  assert.equal(forks(d, 1).rows.length, 1);
  assert.equal(forks({}).total, 0);
  assert.equal(build(d).forks.total, 0); // sin pedirlos, la vista no los trae (?forks=0)
  assert.deepEqual(build(d, { withForks: true }).forks.rows.map((r) => r.name), ['b/nuevo', 'a/viejo']);
});

test('cada rama cuenta los PRs abiertos ya cargados que salen de ella, sin los de forks', () => {
  const d = repo();
  d.pulls = new Map([
    [1, { number: 1, head: 'feature', sameRepo: true }],
    [2, { number: 2, head: 'feature', sameRepo: true }],
    [3, { number: 3, head: 'main', sameRepo: false }], // de un fork: su rama no es de este repo
  ]);
  const by = Object.fromEntries(build(d).branches.map((b) => [b.name, b.prs]));
  assert.deepEqual(by, { main: 0, feature: 2 });
  assert.equal(build(repo()).branches[0].prs, 0); // sin PRs cargados, ninguno
});

test('cada rama dice cuántos de sus PRs abiertos están en borrador, y la lista del CI en rojo marca el borrador', () => {
  const d = repo();
  d.pulls = new Map([
    [1, { number: 1, head: 'feature', sameRepo: true, draft: true }],
    [2, { number: 2, head: 'feature', sameRepo: true, draft: false }], // listo para revisar
    [3, { number: 3, head: 'feature', sameRepo: true, draft: true, ci: 'failure', title: 'WIP' }],
    [4, { number: 4, head: 'main', sameRepo: false, draft: true }], // de un fork: su rama no es de este repo
    [5, { number: 5, head: 'main', sameRepo: true }], // sin el campo: no es borrador
  ]);
  const t = build(d);
  const by = Object.fromEntries(t.branches.map((b) => [b.name, [b.prs, b.drafts]]));
  assert.deepEqual(by, { main: [1, 0], feature: [3, 2] });
  assert.deepEqual(t.ciPulls.rows.map((r) => [r.number, r.draft]), [[3, true]]);
  assert.equal(build(repo()).branches[1].drafts, 0); // sin PRs cargados, ninguno
});

test('cada rama dice cuántos de sus PRs abiertos están aprobados, con lo ya cargado: un borrador o uno de un fork no cuenta', () => {
  const d = repo();
  d.pulls = new Map([
    [1, { number: 1, head: 'feature', sameRepo: true, review: 'approved' }],
    [2, { number: 2, head: 'feature', sameRepo: true, review: 'approved', ci: 'failure' }], // aprobado aunque el CI falle: lo dice su rama aparte
    [3, { number: 3, head: 'feature', sameRepo: true }], // sin revisar
    [4, { number: 4, head: 'feature', sameRepo: true, review: 'changes' }], // con cambios pedidos
    [5, { number: 5, head: 'feature', sameRepo: true, draft: true, review: 'approved', conflict: true }], // borrador: cuenta como borrador, y choca con su base (ítem 268)
    [6, { number: 6, head: 'main', sameRepo: false, review: 'approved' }], // de un fork: su rama no es de este repo
    [7, { number: 7, head: 'main', sameRepo: true, review: 'APPROVED' }], // solo la forma que dejan las fuentes
  ]);
  const by = Object.fromEntries(build(d).branches.map((b) => [b.name, [b.prs, b.drafts, b.approved]]));
  assert.deepEqual(by, { main: [1, 0, 0], feature: [5, 1, 2] });
  assert.deepEqual(Object.fromEntries(build(d).branches.map((b) => [b.name, b.conflict])), { main: false, feature: true });
  assert.equal(build(repo()).branches[1].approved, 0); // sin PRs cargados, ninguno
});

test('con la lista de PRs completa, una rama sin PR abierto propio lo dice; la por defecto y las fusionadas no', () => {
  const d = repo(); // feature ya está en la historia de main: fusionada, no «sin PR»
  const c = (sha, date) => d.commits.set(sha, { sha, parents: ['m3'], message: sha, date, author: { name: 'Ana' } });
  c('s5', 5);
  c('p6', 6);
  c('k7', 7);
  d.branches.set('sola', { name: 'sola', sha: 's5', movedAt: 5 });
  d.branches.set('conpr', { name: 'conpr', sha: 'p6', movedAt: 6 });
  d.branches.set('defork', { name: 'defork', sha: 'k7', movedAt: 7 });
  d.pulls = new Map([
    [1, { number: 1, head: 'conpr', sameRepo: true }],
    [2, { number: 2, head: 'defork', sameRepo: false }], // de un fork con el mismo nombre de rama: no es un PR de esta
  ]);
  const by = (t) => Object.fromEntries(t.branches.map((b) => [b.name, b.noPr]));
  assert.deepEqual(by(build(d, { pullsKnown: true })), { main: false, defork: true, conpr: false, sola: true, feature: false });
  // sin saber si la lista está completa, ninguna lo dice
  assert.deepEqual(Object.values(by(build(d))).filter(Boolean), []);
});

test('la lista de PRs está completa solo si la fuente los trae, ya cargó y no se recortó', () => {
  const ok = ctx.window.GB.textview.pullsComplete;
  const pulls = (n) => new Map(Array.from({ length: n }, (_, i) => [i + 1, { number: i + 1 }]));
  const d = (over = {}) => ({ repo: { defaultBranch: 'main' }, loaded: true, pulls: pulls(3), totalPulls: 3, ...over });
  assert.equal(ok(d()), true);
  assert.equal(ok(d({ pulls: new Map(), totalPulls: 0 })), true); // sin PRs abiertos: todas sin PR
  assert.equal(ok(d({ loaded: false })), false); // aún cargando
  assert.equal(ok(d({ totalPulls: 80 })), false); // la fuente dice que hay más que los cargados
  assert.equal(ok(d({ pulls: pulls(50), totalPulls: 50 })), false); // una página llena: puede faltar alguno
  assert.equal(ok(d({ repo: { defaultBranch: 'main', local: true } })), false); // repo local: sin PRs
  assert.equal(ok(d({ repo: { defaultBranch: 'main', practice: true } })), false); // práctica de git: sin PRs
  assert.equal(ok(d({ pullsUnknown: true, pulls: new Map(), totalPulls: 0 })), false); // token de GitHub sin permiso de PRs
  assert.equal(ok(d({ pulls: undefined })), false);
  assert.equal(ok(null), false);
});

test('una rama sin actividad en más de 30 días se dice quieta, también la por defecto; sin fecha no se sabe', () => {
  const DAY = 864e5;
  const now = Date.UTC(2026, 9, 28);
  const d = repo();
  d.commits.get('m3').date = new Date(now - 31 * DAY).toISOString(); // la fecha puede venir como texto
  d.commits.get('f2').date = now - 29 * DAY;
  const quiet = (data, opts) => Object.fromEntries(build(data, { now, ...opts }).branches.map((b) => [b.name, b.quiet]));
  assert.deepEqual(quiet(d), { main: true, feature: false });
  assert.equal(raw(repo()).branches.length, 2); // sin `now`, la de hoy: las fechas de 1970 de repo() ya están quietas
  assert.ok(raw(repo()).branches.every((b) => b.quiet));
  // una rama que se movió hace poco (creada hoy desde un commit viejo) no está quieta, aunque su punta sea vieja
  d.branches.get('main').movedAt = now - 2 * DAY;
  assert.deepEqual(quiet(d), { main: false, feature: false });
  // sin fecha de la punta ni del movimiento no se sabe su edad: no se dice quieta
  d.commits.get('m3').date = undefined;
  d.branches.get('main').movedAt = 0;
  assert.equal(quiet(d).main, false);
  // con el filtro por ruta cuenta la punta, no el último commit que tocó la ruta
  d.commits.get('f2').date = now - DAY;
  d.commits.get('a1').date = now - 90 * DAY;
  assert.deepEqual(quiet(d, { paths: new Set(['a1']) }), { main: false, feature: false });
  assert.equal(ctx.window.GB.textview.QUIET_DAYS, 30); // los textos de 'textview.quiet' dicen 30 en los 40 idiomas
});

test('una rama cuya punta ya está en la por defecto se dice fusionada; la por defecto, la recién creada y la que lleva commits propios no', () => {
  const d = repo();
  const merged = () => Object.fromEntries(build(d).branches.map((b) => [b.name, b.merged]));
  assert.deepEqual(merged(), { main: false, feature: true }); // f2 es segundo padre de m3
  // una rama creada ahora sobre la punta de la por defecto no tiene nada que fusionar
  d.branches.set('nueva', { name: 'nueva', sha: 'm3', movedAt: 5 });
  assert.equal(merged().nueva, false);
  // con un commit propio ya no está dentro de la por defecto
  d.commits.set('n4', { sha: 'n4', parents: ['m3'], message: 'propio', date: 6, author: { name: 'Ana' } });
  d.branches.get('nueva').sha = 'n4';
  assert.equal(merged().nueva, false);
  // una rama vieja, de antes del último merge, sí
  d.branches.set('vieja', { name: 'vieja', sha: 'a2', movedAt: 2 });
  assert.equal(merged().vieja, true);
  // sin rama por defecto cargada no se sabe qué está fusionado
  d.branches.delete('main');
  assert.ok(Object.values(merged()).every((m) => !m));
});

test('viewAction: H oculta, S deja sola, A vuelve a ver todas; con Ctrl, Alt o Meta o con otra tecla, nada', () => {
  const act = ctx.window.GB.textview.viewAction;
  assert.equal(act({ key: 'h' }), 'hide');
  assert.equal(act({ key: 'H' }), 'hide');
  assert.equal(act({ key: 's' }), 'solo');
  assert.equal(act({ key: 'a' }), 'all');
  assert.equal(act({ key: 'A' }), 'all');
  assert.equal(act({ key: 'a', ctrlKey: true }), null);
  assert.equal(act({ key: 's', ctrlKey: true }), null);
  assert.equal(act({ key: 'h', metaKey: true }), null);
  assert.equal(act({ key: 'Enter' }), null);
  assert.equal(act(null), null);
});

test('viewNote: lo que dice la vista tras ocultar o dejar sola una rama', () => {
  const note = ctx.window.GB.textview.viewNote;
  const text = (k, p) => `${k}:${p?.name ?? ''}`;
  assert.equal(note('hide', 'x', '', text), 'textview.hidden:x');
  assert.equal(note('solo', 'x', 'x', text), 'textview.soloed:x');
  assert.equal(note('solo', 'x', '', text), 'branchview.reset:');
  assert.equal(note('all', '', '', text), 'branchview.reset:');
});

test('una rama creada en los últimos 7 días se dice nueva, con lo ya cargado del feed; la por defecto, las viejas y las del futuro no', () => {
  const DAY = 864e5;
  const now = Date.UTC(2026, 10, 4);
  const acts = [
    { kind: 'branch-create', branch: 'feature', time: now - 2 * DAY },
    { kind: 'branch-create', branch: 'main', time: now - 1 * DAY },
    { kind: 'branch-create', branch: 'viejo', time: now - 9 * DAY },
    { kind: 'branch-create', branch: 'futuro', time: now + 3 * DAY },
    { kind: 'branch-create', branch: 'sin-hora' },
    { kind: 'push', branch: 'otra', time: now - DAY },
  ];
  const fresh = ctx.window.GB.textview.freshBranches(acts, now);
  assert.deepEqual([...fresh].sort(), ['feature', 'main']);
  const by = (opts) => Object.fromEntries(build(repo(), { now, ...opts }).branches.map((b) => [b.name, b.fresh]));
  assert.deepEqual(by({ fresh }), { main: false, feature: true }, 'la por defecto nunca es nueva');
  assert.deepEqual(by({}), { main: false, feature: false }, 'sin feed, ninguna se sabe nueva');
});

test('cada rama dice si su último CI cargado falló (data.ci)', () => {
  const d = repo();
  const failing = () => Object.fromEntries(build(d).branches.map((b) => [b.name, b.ciFailing]));
  assert.deepEqual(failing(), { main: false, feature: false }); // sin data.ci
  d.ci = new Map([['feature', 'failure'], ['main', 'success']]);
  assert.deepEqual(failing(), { main: false, feature: true });
  d.ci = new Map([['feature', 'pending']]);
  assert.equal(failing().feature, false); // en curso no es fallo
});

test('lista los PRs abiertos con el último CI en rojo (el del PR o, si no lo trae, el de su rama), sin consultas', () => {
  const d = repo();
  const pulls = () => build(d).ciPulls;
  assert.deepEqual(pulls(), { total: 0, rows: [] }, 'sin PRs no hay lista');
  d.pulls = new Map([
    [7, { number: 7, title: 'Arregla el login\ncuerpo', head: 'feature', sameRepo: true, url: 'https://github.com/o/r/pull/7' }],
    [9, { number: 9, title: 'Rojo propio', head: 'otra', sameRepo: true, ci: 'failure', url: 'javascript:alert(1)' }],
    [8, { number: 8, title: 'Verde propio', head: 'feature', sameRepo: true, ci: 'success', url: 'https://github.com/o/r/pull/8' }],
    [5, { number: 5, title: 'De un fork', head: 'feature', sameRepo: false, url: 'https://github.com/o/r/pull/5' }],
    [4, { number: 4, title: 'Fork en rojo', head: 'feature', sameRepo: false, ci: 'failure', url: 'http://inseguro.example/4' }],
    [3, { number: 3, title: 'En curso', head: 'main', sameRepo: true, ci: 'pending' }],
    ['x', { title: 'sin número', head: 'feature', sameRepo: true, ci: 'failure' }],
    [2, null],
  ]);
  assert.deepEqual(pulls().rows.map((r) => r.number), [9, 4], 'sin data.ci solo cuentan los que traen su propio rojo');
  d.ci = new Map([['feature', 'failure'], ['main', 'success']]);
  assert.deepEqual(pulls(), {
    total: 3,
    rows: [
      { number: 9, title: 'Rojo propio', head: 'otra', url: '', draft: false },
      { number: 7, title: 'Arregla el login', head: 'feature', url: 'https://github.com/o/r/pull/7', draft: false },
      { number: 4, title: 'Fork en rojo', head: 'feature', url: '', draft: false },
    ],
  }, 'el más nuevo primero; el verde propio manda sobre su rama, el de un fork no hereda el CI de una rama de este repo, y solo queda una url https');
  d.ci = new Map([['feature', 'pending']]);
  assert.deepEqual(pulls().rows.map((r) => r.number), [9, 4], 'en curso no es fallo');
  const many = { pulls: new Map(Array.from({ length: 25 }, (_, i) => [i + 1, { number: i + 1, title: 't', head: 'h', ci: 'failure' }])) };
  const f = ctx.window.GB.textview.failingPulls(many);
  assert.equal(f.total, 25);
  assert.equal(f.rows.length, ctx.window.GB.textview.MAX_CI_PULLS);
  assert.equal(f.rows[0].number, 25);
  assert.equal(ctx.window.GB.textview.failingPulls({}).total, 0);
});

test('cada rama dice quién hizo el commit de su punta (nombre, o el login si no hay), aunque el filtro por ruta lo deje fuera', () => {
  const d = repo();
  d.commits.get('f2').author = { login: 'beto' };
  const tips = (opts) => Object.fromEntries(build(d, opts).branches.map((b) => [b.name, b.tipAuthor]));
  assert.deepEqual(tips(), { main: 'Ana', feature: 'beto' });
  assert.deepEqual(tips({ paths: new Set(['a2']) }), { main: 'Ana', feature: 'beto' }, 'la punta, no el último commit que tocó la ruta');
  d.commits.get('m3').author = null;
  assert.equal(tips().main, '', 'sin autor no se inventa');
});

test('cada rama dice si su PR está en la cola de fusión, con su lugar y su estado, de lo ya cargado (ítem 249)', () => {
  const d = repo();
  d.pulls = new Map([
    [1, { number: 1, head: 'feature', sameRepo: true, queue: { position: 3, state: 'QUEUED', eta: 1 } }],
    [2, { number: 2, head: 'feature', sameRepo: true, queue: { position: 2, state: 'AWAITING_CHECKS' } }], // dos en la cola: el de más adelante
    [3, { number: 3, head: 'main', sameRepo: false, queue: { position: 1, state: 'MERGEABLE' } }], // de un fork: su rama no es de este repo
    [4, { number: 4, head: 'main', sameRepo: true, queue: { position: -1, state: 'QUEUED' } }], // sin lugar válido
    [5, { number: 5, head: 'main', sameRepo: true, queue: { position: 1.5, state: 'QUEUED' } }], // tampoco
  ]);
  const by = Object.fromEntries(build(d).branches.map((b) => [b.name, b.queue]));
  assert.deepEqual(by, { main: null, feature: { position: 2, state: 'AWAITING_CHECKS' } });
  // un estado desconocido no se inventa: solo el lugar
  d.pulls = new Map([[1, { number: 1, head: 'feature', sameRepo: true, queue: { position: 1, state: '<b>RARO</b>' } }]]);
  assert.deepEqual(build(d).branches.find((b) => b.name === 'feature').queue, { position: 1, state: '' });
  assert.equal(build(repo()).branches[1].queue, null, 'sin PRs cargados, nada');
  // el lugar 0 vale, como en la fuente y en la ficha
  d.pulls = new Map([[1, { number: 1, head: 'feature', sameRepo: true, queue: { position: 0, state: 'QUEUED' } }]]);
  assert.deepEqual(build(d).branches.find((b) => b.name === 'feature').queue, { position: 0, state: 'QUEUED' });
  // el texto, con los de la ficha (pr.queue y pr.queueState.*) y el número formateado
  const text = (k, p) => (k === 'pr.queue' ? `En la cola de fusión: puesto ${p.pos}` : { 'pr.queueState.AWAITING_CHECKS': 'esperando los checks' }[k] || k);
  const { queueText } = ctx.window.GB.textview;
  assert.equal(queueText({ position: 1200, state: 'AWAITING_CHECKS' }, text, (n) => '1.200'), 'En la cola de fusión: puesto 1.200 · esperando los checks');
  assert.equal(queueText({ position: 2, state: '' }, text), 'En la cola de fusión: puesto 2');
  assert.equal(queueText(null, text), '');
});
