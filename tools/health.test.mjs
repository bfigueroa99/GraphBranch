#!/usr/bin/env node
/* Pruebas de js/health.js: los cálculos de la salud del repo con datos fijos.

     node --test                      todas las pruebas (archivos *.test.mjs)
     node tools/health.test.mjs       solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ctx = vm.createContext({ window: { GB: {} } });
vm.runInContext(readFileSync(join(root, 'js', 'health.js'), 'utf8'), ctx, { filename: 'health.js' });
const { compute, clashes, clashCandidates, compare, conflictsParam, healthParam, forksParam, splitFiles, earlyMerges } = ctx.window.GB.health;

const DAY = 864e5;
const NOW = Date.UTC(2026, 9, 13, 12);
const ago = (d) => NOW - d * DAY;

function repo() {
  const commits = new Map([
    ['m', { date: ago(0.1) }],
    ['a', { date: ago(90) }],
    ['b', { date: ago(45) }],
    ['c', { date: ago(31) }],
    ['d', { date: ago(29) }],
    ['e', { date: ago(60) }],
  ]);
  const br = (name, sha, extra = {}) => [name, { name, sha, ...extra }];
  return {
    repo: { defaultBranch: 'main' },
    commits,
    branches: new Map([
      br('main', 'm', { isDefault: true }),
      br('old', 'a'),
      br('mid', 'b'),
      br('edge', 'c'),
      br('fresh', 'd'),
      br('hasPr', 'e'), // vieja, pero con un PR abierto: no está olvidada
      br('nohist', 'zz'), // su historia aún no llegó: no se sabe su edad
    ]),
    pulls: new Map([
      [7, { number: 7, title: 'viejo', head: 'hasPr', sameRepo: true, createdAt: ago(10) }],
      [9, { number: 9, title: 'nuevo', head: 'x', sameRepo: true, createdAt: ago(1), draft: true }],
      [8, { number: 8, title: 'de fork', head: 'f', sameRepo: false, createdAt: ago(3) }],
    ]),
  };
}

test('ramas sin actividad hace más de 30 días y sin PR, la más vieja primero', () => {
  const h = compute(repo(), [], NOW);
  assert.deepEqual(Array.from(h.stale.rows, (r) => r.name), ['old', 'mid', 'edge']);
  assert.equal(h.stale.total, 3);
});

test('PRs abiertos por edad: el más viejo primero; el de un fork no apunta a una rama', () => {
  const h = compute(repo(), [], NOW);
  assert.deepEqual(Array.from(h.prs.rows, (r) => r.number), [7, 8, 9]);
  assert.equal(h.prs.rows[1].head, null);
  assert.equal(h.prs.rows[2].draft, true);
});

test('tiempo de abierto a fusionado: mediana y el más lento, sin contar los que no traen su apertura', () => {
  const acts = [
    { id: '1', kind: 'pr-merge', time: ago(1), openedAt: ago(1) - 2 * 36e5 },
    { id: '2', kind: 'pr-merge', time: ago(2), openedAt: ago(2) - 4 * 36e5 },
    { id: '3', kind: 'pr-merge', time: ago(3), openedAt: ago(3) - 30 * 36e5 },
    { id: '4', kind: 'pr-merge', time: ago(4) },
  ];
  const h = compute(repo(), acts, NOW);
  assert.equal(h.merged.n, 3);
  assert.equal(h.merged.median, 4 * 36e5);
  assert.equal(h.merged.max, 30 * 36e5);
  assert.equal(compute(repo(), [], NOW).merged, null);
});

test('ritmo: merges en 7 y 30 días y releases en 30, sin repetir una actividad', () => {
  const acts = [
    { id: '1', kind: 'pr-merge', time: ago(1) },
    { id: '1', kind: 'pr-merge', time: ago(1) },
    { id: '2', kind: 'pr-merge', time: ago(20) },
    { id: '3', kind: 'pr-merge', time: ago(40) },
    { id: '4', kind: 'release', time: ago(5) },
    { id: '5', kind: 'release', time: ago(50) },
    { id: '6', kind: 'push', time: ago(1) },
  ];
  const pace = compute(repo(), acts, NOW).pace;
  assert.deepEqual({ ...pace, mergeWeeks: [...pace.mergeWeeks], openedWeeks: [...pace.openedWeeks], closedWeeks: [...pace.closedWeeks], branchWeeks: [...pace.branchWeeks], commitWeeks: [...pace.commitWeeks], commitWeekdays: [...pace.commitWeekdays], authorWeeks: [...pace.authorWeeks], newAuthorWeeks: [...pace.newAuthorWeeks], tagWeeks: [...pace.tagWeeks], issueWeeks: [...pace.issueWeeks], prCloseWeeks: [...pace.prCloseWeeks], forkWeeks: [...pace.forkWeeks], starWeeks: [...pace.starWeeks], addedWeeks: [...pace.addedWeeks], deletedWeeks: [...pace.deletedWeeks] }, { merges7: 1, merges30: 2, releases30: 1, hotspots: null, commitTypes: null, commitHours: pace.commitHours, mergeWeeks: [0, 0, 1, 0, 0, 1, 0, 1], openedWeeks: [0, 0, 0, 0, 0, 0, 0, 0], closedWeeks: [0, 0, 0, 0, 0, 0, 0, 0], branchWeeks: [0, 0, 0, 0, 0, 0, 0, 0], commitWeeks: [0, 1, 0, 2, 0, 0, 0, 1], commitWeekdays: [1, 1, 0, 0, 0, 2, 0], authorWeeks: [0, 0, 0, 0, 0, 0, 0, 0], newAuthorWeeks: [0, 0, 0, 0, 0, 0, 0, 0], tagWeeks: [0, 0, 0, 0, 0, 0, 0, 0], issueWeeks: [0, 0, 0, 0, 0, 0, 0, 0], prCloseWeeks: [0, 0, 0, 0, 0, 0, 0, 0], forkWeeks: [0, 0, 0, 0, 0, 0, 0, 0], starWeeks: [0, 0, 0, 0, 0, 0, 0, 0], addedWeeks: [0, 0, 0, 0, 0, 0, 0, 0], deletedWeeks: [0, 0, 0, 0, 0, 0, 0, 0] });
});

test('DORA: despliegues en 30 días, mediana entre releases y tiempo de entrega', () => {
  const acts = [
    { id: 'r1', kind: 'release', time: ago(2) },
    { id: 'r1', kind: 'release', time: ago(2) },
    { id: 'r2', kind: 'release', time: ago(6) },
    { id: 'r3', kind: 'release', time: ago(16) },
    { id: 'r4', kind: 'release', time: ago(50) },
    { id: 'm1', kind: 'pr-merge', time: ago(1), openedAt: ago(1) - 6 * 36e5 },
    { id: 'm2', kind: 'pr-merge', time: ago(2), openedAt: ago(2) - 2 * 36e5 },
  ];
  const d = compute(repo(), acts, NOW).dora;
  assert.equal(d.deploys30, 3);
  assert.equal(d.gap, 10 * DAY); // huecos 4, 10 y 34 días: mediana 10
  assert.equal(d.lead, 4 * 36e5);
  assert.deepEqual({ ...compute(repo(), [], NOW).dora, weeks: [...compute(repo(), [], NOW).dora.weeks] }, { deploys30: 0, gap: null, lead: null, weeks: [0, 0, 0, 0, 0, 0, 0, 0] });
});

test('las listas se cortan a 8 filas y dicen cuántas hay en total', () => {
  const d = repo();
  for (let i = 0; i < 12; i++) {
    d.commits.set('s' + i, { date: ago(100 + i) });
    d.branches.set('s' + i, { name: 's' + i, sha: 's' + i });
  }
  const h = compute(d, [], NOW);
  assert.equal(h.stale.rows.length, 8);
  assert.equal(h.stale.total, 15);
});

test('choques: archivos que tocan varias ramas, los más disputados primero; uno solo no choca', () => {
  const c = clashes([
    { name: 'feature/b', files: ['src/pagos.js', 'a.md', 'src/pagos.js'] },
    { name: 'feature/a', files: ['src/pagos.js', 'b.md', 'a.md'] },
    { name: 'fix/c', files: ['src/pagos.js'] },
  ]);
  assert.equal(c.total, 2);
  assert.deepEqual(Array.from(c.rows, (r) => r.path), ['src/pagos.js', 'a.md']);
  assert.deepEqual(Array.from(c.rows[0].branches), ['feature/a', 'feature/b', 'fix/c']); // sin repetir una rama
  assert.equal(clashes([{ name: 'x', files: ['f'] }]).total, 0);
});

test('choques: se comparan las ramas con PR abierto del mismo repo, sin la de por defecto ni las de forks', () => {
  const r = repo();
  r.pulls.set(10, { number: 10, title: 'a main', head: 'main', sameRepo: true });
  assert.deepEqual(Array.from(clashCandidates(r)), ['hasPr']); // 'x' no está cargada; 'f' es de un fork; 'main' es la de por defecto
  assert.equal(clashCandidates(r, 0).length, 0);
});

function fork() {
  // base <- m1 <- m2 (main); base <- f1 <- f2 (feat); f2 también fusiona m1
  const c = (sha, parents, d) => [sha, { sha, parents, date: ago(d), message: `msg ${sha}\ncuerpo` }];
  return {
    commits: new Map([c('base', [], 9), c('m1', ['base'], 8), c('m2', ['m1'], 7), c('f1', ['base'], 6), c('f2', ['f1'], 5)]),
    branches: new Map([
      ['main', { name: 'main', sha: 'm2' }],
      ['feat', { name: 'feat', sha: 'f2' }],
    ]),
  };
}

test('comparar dos ramas: commits por delante de cada una y punto de separación', () => {
  const r = compare(fork(), 'main', 'feat');
  assert.equal(r.a.ahead, 2);
  assert.equal(r.b.ahead, 2);
  assert.equal(r.base.sha, 'base');
  assert.equal(r.base.message, 'msg base');
  assert.equal(r.partial, false);
  // los commits de cada tramo, para marcarlos en el grafo
  assert.deepEqual(Array.from(r.a.shas).sort(), ['m1', 'm2']);
  assert.deepEqual(Array.from(r.b.shas).sort(), ['f1', 'f2']);
});

test('comparar con un merge: el punto de separación es el ancestro común más nuevo', () => {
  const d = fork();
  d.commits.set('f2', { sha: 'f2', parents: ['f1', 'm1'], date: ago(5), message: 'merge' });
  const r = compare(d, 'main', 'feat');
  assert.equal(r.a.ahead, 1); // m2
  assert.equal(r.b.ahead, 2); // f1 y f2
  assert.equal(r.base.sha, 'm1');
});

test('comparar: una rama contenida en la otra, sin ancestro cargado y con historia incompleta', () => {
  const d = fork();
  d.branches.set('old', { name: 'old', sha: 'm1' });
  const r = compare(d, 'old', 'main');
  assert.deepEqual([r.a.ahead, r.b.ahead, r.base.sha], [0, 1, 'm1']);
  d.commits.delete('base');
  const p = compare(d, 'main', 'feat');
  assert.equal(p.partial, true);
  assert.equal(p.base, null);
  assert.equal(compare(d, 'main', 'nada'), null);
});

test('archivos: solo en A, solo en B y en las dos', () => {
  const r = splitFiles(['a', 'b', 'c', 'c'], ['c', 'd', 'b']);
  assert.deepEqual(Array.from(r.onlyA), ['a']);
  assert.deepEqual(Array.from(r.onlyB), ['d']);
  assert.deepEqual(Array.from(r.both), ['b', 'c']);
});

test('compute: los forks activos con su tiempo desde el último push', () => {
  const d = repo();
  d.forks = [
    { fullName: 'x/y', url: 'https://github.com/x/y', pushedAt: ago(2) },
    { fullName: 'sin/fecha', url: 'https://github.com/s/f' },
  ];
  const h = compute(d, [], NOW);
  assert.equal(h.forks.total, 1);
  assert.equal(h.forks.rows[0].fullName, 'x/y');
  assert.equal(h.forks.rows[0].idle, 2 * DAY);
  assert.equal(compute({ ...d, forks: undefined }, [], NOW).forks.total, 0);
});

test('compute: los forks salen por actividad reciente aunque la lista venga desordenada', () => {
  const d = repo();
  d.forks = [
    { fullName: 'a/viejo', url: 'https://github.com/a/viejo', pushedAt: ago(40) },
    { fullName: 'b/nuevo', url: 'https://github.com/b/nuevo', pushedAt: ago(1) },
    { fullName: 'c/medio', url: 'https://github.com/c/medio', pushedAt: ago(9) },
  ];
  assert.deepEqual(compute(d, [], NOW).forks.rows.map((f) => f.fullName), ['b/nuevo', 'c/medio', 'a/viejo']);
});

test('compute: los forks se pueden ordenar por estrellas, con el push más nuevo como desempate', () => {
  const d = repo();
  d.forks = [
    { fullName: 'a/uno', url: 'https://github.com/a/uno', pushedAt: ago(1), stars: 2 },
    { fullName: 'b/dos', url: 'https://github.com/b/dos', pushedAt: ago(9), stars: 30 },
    { fullName: 'c/tres', url: 'https://github.com/c/tres', pushedAt: ago(3), stars: 2 },
    { fullName: 'd/sin', url: 'https://github.com/d/sin', pushedAt: ago(2) },
  ];
  const rows = compute(d, [], NOW, 'stars').forks.rows;
  assert.deepEqual(rows.map((f) => f.fullName), ['b/dos', 'a/uno', 'c/tres', 'd/sin']);
  assert.deepEqual(rows.map((f) => f.stars), [30, 2, 2, 0]);
  assert.deepEqual(compute(d, [], NOW).forks.rows.map((f) => f.fullName), ['a/uno', 'd/sin', 'c/tres', 'b/dos']);
});

test('PRs por estado: borrador, checks en rojo, aprobado y esperando revisión, cada uno con su salto', () => {
  const r = repo();
  r.pulls.clear();
  r.ci = new Map([['red', 'failure']]);
  const add = (n, head, extra = {}) => r.pulls.set(n, { number: n, title: 't' + n, head, sameRepo: true, createdAt: ago(n), ...extra });
  add(1, 'a', { draft: true, ci: 'failure' }); // el borrador manda sobre el rojo
  add(2, 'red'); // el rojo viene del estado de su rama
  add(3, 'b', { review: 'approved', ci: 'failure' }); // rojo gana a aprobado
  add(4, 'c', { review: 'approved' });
  add(5, 'd');
  add(6, 'e', { ci: 'success' });
  add(7, 'f', { conflict: true, ci: 'failure', review: 'approved' }); // el que choca con su base (ítem 268) gana al rojo
  add(8, 'g', { conflict: true, draft: true });
  const s = compute(r, [], NOW).prStates;
  const nums = (k) => Array.from(s[k].rows, (x) => x.number);
  assert.deepEqual(nums('draft'), [8, 1]);
  assert.deepEqual(nums('conflict'), [7]);
  assert.deepEqual(nums('failing'), [3, 2]);
  assert.deepEqual(nums('approved'), [4]);
  assert.deepEqual(nums('waiting'), [6, 5]);
  assert.equal(s.waiting.total, 2);
});

test('PRs por tamaño (ítem 265): los tramos por líneas sumadas y quitadas, los más grandes primero sin los chicos, y nada si ninguno trae el suyo', () => {
  const r = repo();
  r.pulls.clear();
  const add = (n, size, extra = {}) => r.pulls.set(n, { number: n, title: 't' + n, head: 'h' + n, sameRepo: true, createdAt: ago(n), size, ...extra });
  assert.equal(compute(r, [], NOW).prSizes, null); // sin PRs
  add(1, null);
  assert.equal(compute(r, [], NOW).prSizes, null); // ninguno trae su tamaño: otra forja o sin token
  add(2, { add: 199, del: 0, files: 1 });
  add(3, { add: 150, del: 50, files: 2 }); // 200: ya no es chico
  add(4, { add: 0, del: 499, files: 3 });
  add(5, { add: 250, del: 250, files: 4 }, { draft: true }); // 500: grande, y un borrador cuenta
  add(6, { add: 9000, del: 1, files: 80 }, { sameRepo: false }); // de un fork: sin rama a la que saltar
  add(7, { add: 100, del: 100, files: 5 }); // empata con el #3: primero el más viejo
  const s = compute(r, [], NOW).prSizes;
  assert.deepEqual([s.total, s.small, s.medium, s.large, s.unknown], [6, 1, 3, 2, 1]);
  assert.deepEqual(Array.from(s.rows, (x) => [x.number, x.lines, x.head]), [[6, 9001, null], [5, 500, 'h5'], [4, 499, 'h4'], [7, 200, 'h7'], [3, 200, 'h3']]);
  r.totalPulls = 60; // la consulta trae hasta 50: el resto cuenta como sin tamaño
  assert.equal(compute(r, [], NOW).prSizes.unknown, 54);
  for (let n = 10; n < 20; n++) add(n, { add: 600, del: n, files: 1 });
  assert.equal(compute(r, [], NOW).prSizes.rows.length, 8);
});

test('quién revisa los PRs (ítem 267): PRs distintos por persona en 4 semanas, sin bots ni el autor, y a quiénes les esperan revisiones', () => {
  const r = repo();
  r.pulls.clear();
  const who = (login) => ({ login, name: login });
  assert.equal(compute(r, [], NOW).reviewers, null); // nada que decir
  const pr = (n, user, requested = [], extra = {}) => r.pulls.set(n, { number: n, title: 't' + n, head: 'h' + n, sameRepo: true, createdAt: ago(5), user: who(user), requested, ...extra });
  const rev = (kind, number, login, days, extra = {}) => ({ kind, number, actor: who(login), time: ago(days), ...extra });
  pr(1, 'ana', ['leo', 'eva', 'dependabot[bot]']);
  pr(2, 'leo', ['eva', 'eva']);
  pr(3, 'leo', ['eva'], { draft: true }); // en borrador todavía no se espera a nadie
  pr(4, 'ana', ['ana2', 'mia']);
  const acts = [
    rev('review', 1, 'eva', 2),
    rev('review-changes', 1, 'eva', 1), // el mismo PR: cuenta una vez
    rev('review-ok', 9, 'eva', 20), // uno ya fusionado
    rev('review', 9, 'max', 19), // responde en su propio PR: lo abrió él
    { kind: 'pr-open', number: 9, actor: who('ana'), time: ago(10) }, // lo reabrió otra persona
    { kind: 'pr-open', number: 9, actor: who('max'), time: ago(25) },
    rev('review', 1, 'ana', 1), // también en el suyo
    rev('review-ok', 8, 'leo', 40), // hace más de 4 semanas
    rev('review', 2, 'copilot-pull-request-reviewer[bot]', 1),
    rev('review', 2, 'ana', 1, { request: true }), // pedir una revisión no es revisar
    rev('review-ok', 4, 'ana2', 3),
    rev('review-ok', 4, 'mia', 6),
    rev('review', 2, 'coderabbitai', 2, { actor: { login: 'coderabbitai', bot: true } }), // el feed quita el «[bot]» del nombre visible
    rev('review', 7, 'zoe', 2), // en el suyo: lo dice su merge
    { kind: 'pr-merge', number: 7, actor: who('ana'), author: who('zoe'), time: ago(1) },
    { kind: 'pr-open', number: 7, actor: who('ana'), time: ago(3) }, // lo reabrió otra persona
  ];
  const v = compute(r, acts, NOW).reviewers;
  assert.deepEqual([v.weeks, v.prs, v.people], [4, 3, 4]);
  assert.deepEqual(Array.from(v.rows, (x) => [x.name, x.done, x.waiting]), [['eva', 2, 2], ['ana2', 1, 1], ['mia', 1, 1], ['leo', 0, 1]], 'en GitHub, quien ya revisó y sigue en la lista es que se le volvió a pedir');
  const gitlab = compute(r, acts, NOW, 'recent', { requestedStays: true }).reviewers;
  assert.deepEqual(Array.from(gitlab.rows, (x) => [x.name, x.done, x.waiting]), [['eva', 2, 1], ['ana2', 1, 0], ['mia', 1, 0], ['leo', 0, 1]], 'GitLab los deja en la lista después de revisar');
  assert.equal(compute(r, acts, NOW, 'recent', { reviews: false }).reviewers, null, 'una fuente que no da revisiones no dice que nadie revisa');
  for (let n = 20; n < 32; n++) pr(n, 'ana', ['p' + n]);
  const many = compute(r, acts, NOW).reviewers;
  assert.deepEqual([many.people, many.rows.length], [16, 8]);
});

test('PRs sin revisión hace días: más de 7 días abiertos, sin borradores ni revisiones, ni decisión ni en la actividad', () => {
  const r = repo();
  r.pulls.clear();
  const add = (n, days, extra = {}) => r.pulls.set(n, { number: n, title: 't' + n, head: 'h' + n, sameRepo: true, createdAt: ago(days), ...extra });
  add(1, 20); // el más viejo, sin nada: cuenta
  add(2, 10, { draft: true }); // borrador: no
  add(3, 12, { review: 'approved' }); // aprobado: no
  add(4, 9, { review: 'changes' }); // con cambios pedidos: ya tuvo revisión
  add(5, 8); // con una revisión en la actividad: no
  add(6, 15); // solo le pidieron revisión: cuenta
  add(7, 3); // de 3 días: todavía no
  add(8, 7.5, { ci: 'failure' }); // en rojo pero sin revisión: cuenta
  add(9, 11, { reviewers: [{ name: 'Ana', vote: 'yes' }] }); // Azure: un revisor ya votó
  add(10, 13, { reviewers: [{ name: 'Leo', vote: '' }] }); // Azure: asignado, sin votar: cuenta
  const acts = [
    { kind: 'review', number: 5, time: ago(1) },
    { kind: 'review', number: 6, request: true, time: ago(2) },
    { kind: 'review-ok', number: 99, time: ago(1) }, // de otro PR
  ];
  const u = compute(r, acts, NOW).unreviewed;
  assert.deepEqual(Array.from(u.rows, (x) => x.number), [1, 6, 10, 8]);
  assert.equal(u.total, 4);
  assert.equal(u.rows[0].head, 'h1', 'cada fila lleva a su rama');
  // los de un fork (ítem 312), los más nuevos primero; sin saber de dónde viene uno, no se da por hecho
  add(20, 9, { sameRepo: false, user: { login: 'zoe', name: 'Zoe' } });
  add(21, 2, { sameRepo: false });
  add(22, 1, { sameRepo: undefined });
  const f = compute(r, acts, NOW).forkPrs;
  assert.deepEqual([f.total, ...Array.from(f.rows, (x) => `${x.number} ${x.author}`)], [2, '21 ', '20 Zoe']);
  for (const n of [20, 21, 22]) r.pulls.delete(n);
  assert.equal(u.rows[0].age, 20 * DAY);
  // una fuente que no dice si se revisó (Codeberg, Bitbucket) no da la lista: cada PR viejo saldría como sin revisar
  assert.equal(compute(r, acts, NOW, 'recent', { reviews: false }).unreviewed, null);
  // Azure DevOps tampoco trae revisiones en la actividad, pero sus PRs dicen quién votó: esa lista sí
  assert.deepEqual(Array.from(compute(r, [], NOW, 'recent', { reviews: false, votes: true }).unreviewed.rows, (x) => x.number).includes(1), true);
  // otra actividad: una revisión con cambios saca al 1, y el 5, sin la suya, vuelve a contar
  const other = compute(r, [{ kind: 'review-changes', number: 1, time: ago(1) }], NOW).unreviewed;
  assert.deepEqual(Array.from(other.rows, (x) => x.number), [6, 10, 5, 8]);
});

test('tasa de fallos de CI: PRs abiertos en rojo entre los que tienen checks, y las veces que la rama por defecto se puso roja en 30 días', () => {
  const data = repo();
  data.ci = new Map([['hasPr', 'failure']]);
  data.pulls.get(9).ci = 'success';
  data.pulls.get(8).ci = 'pending'; // sin resultado todavía: no cuenta
  const acts = [
    { kind: 'ci-fail', time: ago(2) },
    { kind: 'ci-fail', time: ago(20) },
    { kind: 'ci-fail', time: ago(40) }, // fuera de los 30 días
    { kind: 'commit', time: ago(1) },
  ];
  const h = compute(data, acts, NOW);
  assert.deepEqual({ ...h.ci.prs }, { failing: 1, total: 2, rate: 0.5 });
  assert.equal(h.ci.fails30, 2);
  const none = compute(repo(), [], NOW);
  assert.equal(none.ci.prs, null);
  assert.equal(none.ci.fails30, 0);
});

test('tiempo de entrega: desde el primer commit del PR cuando se conoce, y desde su apertura cuando no', () => {
  const data = repo();
  const merge = (id, number, hours) => ({ kind: 'pr-merge', id, number, time: ago(1), openedAt: ago(1) - hours * 36e5 });
  const acts = [merge('a', 1, 10), merge('b', 2, 20)];
  const base = compute(data, acts, NOW);
  assert.equal(base.leadSource.fromCommit, 0);
  assert.equal(base.dora.lead, 15 * 36e5, 'sin primeros commits: de abierto a fusionado');

  data.firstCommits = new Map([[1, ago(1) - 30 * 36e5], [2, null]]);
  const h = compute(data, acts, NOW);
  assert.equal(h.leadSource.fromCommit, 1);
  assert.equal(h.leadSource.total, 2);
  assert.equal(h.dora.lead, 25 * 36e5, 'el 1 cuenta 30 h desde su primer commit y el 2 sigue con 20 h desde su apertura');
  assert.equal(h.merged.median, 15 * 36e5, 'el tiempo de abierto a fusionado no cambia');

  data.firstCommits = new Map([[1, ago(0.5)]]); // un primer commit posterior al merge no vale
  assert.equal(compute(data, acts, NOW).leadSource.fromCommit, 0);
});

test('frecuencia de despliegue: releases por semana, de la semana más vieja a la actual', () => {
  const rel = (id, days) => ({ kind: 'release', id, time: ago(days) });
  const acts = [rel('a', 0.5), rel('b', 3), rel('c', 8), rel('d', 20), rel('e', 20.5), rel('f', 70), rel('g', -1)];
  const h = compute(repo(), acts, NOW);
  assert.deepEqual([...h.dora.weeks], [0, 0, 0, 0, 0, 2, 1, 2], 'a y b esta semana, c la pasada, d y e hace tres, f fuera de las 8 y g (futuro) no cuenta');
  assert.deepEqual([...compute(repo(), [], NOW).dora.weeks], [0, 0, 0, 0, 0, 0, 0, 0]);
});

test('tendencia de merges: PRs fusionados por semana, de la semana más vieja a la actual', () => {
  const mg = (id, days) => ({ kind: 'pr-merge', id, number: id, time: ago(days) });
  const acts = [mg(1, 0.5), mg(2, 3), mg(2, 3), mg(3, 8), mg(4, 20), mg(5, 70), mg(6, -1)];
  const h = compute(repo(), acts, NOW);
  assert.deepEqual([...h.pace.mergeWeeks], [0, 0, 0, 0, 0, 1, 1, 2], 'el 1 y el 2 (repetido, cuenta una vez) esta semana, el 3 la pasada, el 4 hace tres; el 5 fuera de las 8 y el 6 (futuro) no cuentan');
  assert.deepEqual([...compute(repo(), [], NOW).pace.mergeWeeks], [0, 0, 0, 0, 0, 0, 0, 0]);
});

test('tendencia de PRs abiertos: cada PR cuenta una vez por semana, con pr-open o con el openedAt de su merge', () => {
  const op = (id, number, days) => ({ kind: 'pr-open', id, number, time: ago(days) });
  const mg = (id, number, days, openedDays) => ({ kind: 'pr-merge', id, number, time: ago(days), openedAt: ago(openedDays) });
  const acts = [op('a', 1, 0.5), op('b', 1, 0.2), mg('c', 2, 1, 9), mg('d', 3, 2, 3), op('e', 3, 3), op('f', 4, 70), op('g', 5, -1), { kind: 'push', id: 'h', time: ago(1) }];
  const h = compute(repo(), acts, NOW);
  assert.deepEqual([...h.pace.openedWeeks], [0, 0, 0, 0, 0, 0, 1, 2], 'el 1 (reabierto) cuenta una vez, el 3 con su primera apertura; el 2 por su openedAt de hace 9 días; el 4 fuera de las 8 y el 5 (futuro) no cuentan');
  assert.deepEqual([...compute(repo(), [], NOW).pace.openedWeeks], [0, 0, 0, 0, 0, 0, 0, 0]);
});

test('conflictsParam lee ?conflicts= de la URL: 1 o vacío lo pide; 0, false, no y off no', () => {
  const q = (s) => new URLSearchParams(s);
  assert.equal(conflictsParam(q('')), false);
  assert.equal(conflictsParam(q('repo=a/b')), false);
  assert.equal(conflictsParam(q('conflicts=1')), true);
  assert.equal(conflictsParam(q('conflicts')), true);
  assert.equal(conflictsParam(q('conflicts=yes')), true);
  for (const off of ['0', 'false', 'NO', 'off', ' 0 ']) assert.equal(conflictsParam(q('conflicts=' + encodeURIComponent(off))), false, off);
  assert.equal(conflictsParam(null), false);
  assert.equal(conflictsParam({}), false);
});

test('?health=1 abre el panel al cargar; sin el parámetro o con 0, false, no u off, no', () => {
  const q = (s) => new URLSearchParams(s);
  for (const s of ['health=1', 'health', 'health=', 'repo=a/b&health=true', 'health=sí']) assert.equal(healthParam(q(s)), true, s);
  for (const s of ['', 'repo=a/b', 'health=0', 'health=false', 'health=NO', 'health=off', 'health= off ', 'healthy=1']) assert.equal(healthParam(q(s)), false, s);
  assert.equal(healthParam(null), false);
});

test('?forks=0 (o false, no, off) oculta los forks del panel; sin el parámetro o con otro valor se muestran', () => {
  const q = (s) => new URLSearchParams(s);
  for (const s of ['forks=0', 'forks=false', 'forks=NO', 'forks=off', 'repo=a/b&forks= off ']) assert.equal(forksParam(q(s)), false, s);
  for (const s of ['', 'repo=a/b', 'forks=1', 'forks', 'forks=true', 'forks=sí', 'forky=0']) assert.equal(forksParam(q(s)), true, s);
  assert.equal(forksParam(null), true);
});

test('tendencia de issues cerrados: cada issue cuenta una vez, por semana, de la más vieja a la actual', () => {
  const cl = (id, days, number) => ({ kind: 'issue-close', id, number, time: ago(days) });
  const acts = [cl('a', 0.5, 1), cl('b', 3, 2), cl('c', 3.5, 2), cl('d', 8, 3), cl('e', 20, 4), cl('f', 70, 5), cl('g', -1, 6), { kind: 'issue-open', id: 'h', number: 7, time: ago(1) }];
  const h = compute(repo(), acts, NOW);
  assert.deepEqual([...h.pace.closedWeeks], [0, 0, 0, 0, 0, 1, 1, 2], 'el 1 y el 2 (cerrado dos veces, cuenta una) esta semana, el 3 la pasada, el 4 hace tres; el 5 fuera de las 8, el 6 (futuro) y el issue abierto no cuentan');
  assert.deepEqual([...compute(repo(), [], NOW).pace.closedWeeks], [0, 0, 0, 0, 0, 0, 0, 0]);
});

test('tendencia de ramas nuevas: cada rama cuenta una vez, por semana, de la más vieja a la actual', () => {
  const cr = (id, days, branch) => ({ kind: 'branch-create', id, branch, time: ago(days) });
  const acts = [
    cr('a', 0.5, 'feature/a'),
    cr('b', 2, 'fix/b'),
    cr('c', 2.1, 'fix/b'), // la misma rama vista dos veces (feed de eventos y comparación en vivo)
    cr('d', 9, 'feature/d'),
    cr('e', 1, 'feature/d'), // borrada y creada otra vez: cuenta con su primera creación
    cr('f', 27, 'old/f'),
    cr('g', 60, 'way/g'), // fuera de las 8 semanas
    cr('h', -1, 'future/h'), // en el futuro: no cuenta
    { kind: 'branch-create', id: 'i', branch: 'no-time' }, // sin hora: no cuenta
    { kind: 'branch-delete', id: 'j', branch: 'feature/a', time: ago(0.2) },
    { kind: 'push', id: 'k', branch: 'feature/a', time: ago(0.3) },
    { kind: 'branch-create', id: 'l', time: ago(3) }, // sin nombre: cuenta por su id
  ];
  const h = compute(repo(), acts, NOW);
  assert.deepEqual([...h.pace.branchWeeks], [0, 0, 0, 0, 1, 0, 1, 3], 'esta semana feature/a, fix/b (una vez) y la sin nombre; la pasada feature/d (con su primera creación, hace 9 días); hace tres, old/f; way/g, future/h, la sin hora, el borrado y el push no cuentan');
  assert.deepEqual([...compute(repo(), [], NOW).pace.branchWeeks], [0, 0, 0, 0, 0, 0, 0, 0]);
});

test('tendencia de commits: los cargados por semana, de la más vieja a la actual', () => {
  const data = repo();
  data.commits = new Map([
    ['a', { date: ago(0.1) }],
    ['b', { date: ago(2) }],
    ['c', { date: ago(9) }],
    ['d', { date: ago(27) }],
    ['e', { date: ago(60) }], // fuera de las 8 semanas
    ['f', { date: ago(-1) }], // en el futuro: no cuenta
    ['g', {}], // sin fecha: no cuenta
    ['h', { date: 'no es fecha' }],
  ]);
  const h = compute(data, [], NOW);
  assert.deepEqual([...h.pace.commitWeeks], [0, 0, 0, 0, 1, 0, 1, 2], 'esta semana a y b, la pasada c, hace tres d; e (60 días), f (futuro), g y h (sin fecha válida) no cuentan');
  data.commits = new Map();
  assert.deepEqual([...compute(data, [], NOW).pace.commitWeeks], [0, 0, 0, 0, 0, 0, 0, 0]);
});

test('autores por semana: cuántas personas distintas hicieron commits cada semana, de la más vieja a la actual', () => {
  const data = repo();
  data.commits = new Map([
    ['a', { date: ago(0.1), author: { login: 'ana', name: 'Ana' } }],
    ['b', { date: ago(1), author: { login: 'ana', name: 'Ana P.' } }], // la misma usuaria con otro nombre: una vez
    ['c', { date: ago(2), author: { name: 'Bruno' } }], // sin usuario: cuenta por su nombre
    ['d', { date: ago(3), author: { name: 'bruno' } }], // el mismo nombre en otra caja: una vez
    ['e', { date: ago(4), author: { login: 'carla' } }],
    ['f', { date: ago(9), author: { login: 'ana' } }], // la pasada: vuelve a contar en su semana
    ['g', { date: ago(27), author: { login: 'dani' } }],
    ['h', { date: ago(27.5), author: { login: 'eva' } }],
    ['i', { date: ago(60), author: { login: 'fede' } }], // fuera de las 8 semanas
    ['j', { date: ago(-1), author: { login: 'gabi' } }], // en el futuro: no cuenta
    ['k', { date: ago(1) }], // sin autor: no suma
    ['l', { date: ago(1), author: { name: '  ' } }], // nombre vacío: no suma
    ['m', { author: { login: 'hugo' } }], // sin fecha: no cuenta
  ]);
  const h = compute(data, [], NOW);
  assert.deepEqual([...h.pace.authorWeeks], [0, 0, 0, 0, 2, 0, 1, 3], 'esta semana ana, bruno y carla; la pasada ana; hace tres dani y eva; fede, gabi, los sin autor y hugo no cuentan');
  assert.deepEqual([...h.pace.commitWeeks], [0, 0, 0, 0, 2, 0, 1, 7], 'los commits siguen contando todos, con o sin autor');
  data.commits = new Map();
  assert.deepEqual([...compute(data, [], NOW).pace.authorWeeks], [0, 0, 0, 0, 0, 0, 0, 0]);
});

test('autores nuevos por semana: cada persona cuenta una vez, en la semana de su primer commit cargado', () => {
  const data = repo();
  data.commits = new Map([
    ['a', { date: ago(0.1), author: { login: 'ana' } }], // ana ya firmó hace 9 días: no es nueva esta semana
    ['b', { date: ago(9), author: { login: 'ANA', name: 'Ana P.' } }], // su primer commit cargado: nueva la semana pasada
    ['c', { date: ago(2), author: { name: 'Bruno' } }], // sin usuario: por su nombre; nuevo esta semana
    ['d', { date: ago(3), author: { name: 'bruno ' } }], // el mismo nombre: una vez
    ['e', { date: ago(4), author: { login: 'carla' } }], // nueva esta semana
    ['f', { date: ago(27), author: { login: 'dani' } }], // nueva hace tres semanas
    ['g', { date: ago(1), author: { login: 'dani' } }], // ya no es nueva
    ['h', { date: ago(60), author: { login: 'eva' } }], // su primer commit cargado es de antes de las 8 semanas: no suma
    ['i', { date: ago(2), author: { login: 'eva' } }],
    ['j', { date: ago(-1), author: { login: 'fede' } }], // en el futuro: no cuenta
    ['k', { date: ago(1) }], // sin autor: no suma
    ['l', { author: { login: 'gabi' } }], // sin fecha: no cuenta
    ['m', { date: ago(50), author: { login: 'hugo' } }], // nuevo hace 8 semanas (la más vieja)
  ]);
  const h = compute(data, [], NOW);
  assert.deepEqual([...h.pace.newAuthorWeeks], [1, 0, 0, 0, 1, 0, 1, 2], 'esta semana bruno y carla; la pasada ana; hace tres dani; hace siete hugo; eva, fede, gabi y los sin autor no');
  assert.deepEqual([...h.pace.authorWeeks], [1, 0, 0, 0, 1, 0, 1, 5], 'los distintos siguen contando a todos los de la semana');
  for (let i = 0; i < 8; i++) assert.ok(h.pace.newAuthorWeeks[i] <= h.pace.authorWeeks[i], `semana ${i}: nunca más nuevos que distintos`);
  data.commits = new Map();
  assert.deepEqual([...compute(data, [], NOW).pace.newAuthorWeeks], [0, 0, 0, 0, 0, 0, 0, 0]);
});

test('tendencia de tags: los cargados por semana, de la más vieja a la actual', () => {
  const data = repo();
  data.commits = new Map([
    ['a', { date: ago(0.1) }],
    ['b', { date: ago(9) }],
    ['c', { date: ago(60) }], // fuera de las 8 semanas
    ['d', {}], // sin fecha: no cuenta
  ]);
  data.tags = new Map([
    ['a', ['v3', 'latest']],
    ['b', ['v2']],
    ['c', ['v0']],
    ['d', ['v-1']],
    ['zzz', ['v-fantasma']], // su commit no está cargado
  ]);
  assert.deepEqual([...compute(data, [], NOW).pace.tagWeeks], [0, 0, 0, 0, 0, 0, 1, 2], 'esta semana v3 y latest, la pasada v2; v0, v-1 y v-fantasma no cuentan');
  data.tags = undefined;
  assert.deepEqual([...compute(data, [], NOW).pace.tagWeeks], [0, 0, 0, 0, 0, 0, 0, 0]);
});

test('la salud cuenta los issues abiertos por semana, una vez cada número', () => {
  const acts = [
    { id: 'a', kind: 'issue-open', number: 1, time: ago(1) },
    { id: 'b', kind: 'issue-open', number: 1, time: ago(2) }, // el mismo issue visto dos veces: cuenta la primera apertura
    { id: 'c', kind: 'issue-open', number: 2, time: ago(1) },
    { id: 'd', kind: 'issue-open', number: 3, time: ago(10) },
    { id: 'e', kind: 'issue-open', number: 4, time: ago(80) }, // fuera de las 8 semanas
    { id: 'f', kind: 'issue-close', number: 5, time: ago(1) }, // un cierre no es una apertura
    { id: 'g', kind: 'issue-open', number: 6 }, // sin hora
  ];
  assert.deepEqual([...compute(repo(), acts, NOW).pace.issueWeeks], [0, 0, 0, 0, 0, 0, 1, 2]);
  assert.deepEqual([...compute(repo(), [], NOW).pace.issueWeeks], [0, 0, 0, 0, 0, 0, 0, 0]);
});

test('PRs cerrados sin fusionar por semana: cada número una vez, sin los fusionados, de la más vieja a la actual', () => {
  const cl = (id, days, number) => ({ kind: 'pr-close', id, number, time: ago(days) });
  const acts = [cl('a', 0.5, 1), cl('b', 3, 2), cl('c', 3.5, 2), cl('d', 8, 3), cl('e', 20, 4), cl('f', 70, 5), cl('g', -1, 6), cl('h', 1, 7), { kind: 'pr-merge', id: 'm', number: 7, time: ago(1) }, { kind: 'issue-close', id: 'i', number: 8, time: ago(1) }];
  const h = compute(repo(), acts, NOW);
  assert.deepEqual([...h.pace.prCloseWeeks], [0, 0, 0, 0, 0, 1, 1, 2], 'el 1 y el 2 (dos cierres, una vez) esta semana, el 3 la pasada, el 4 hace tres; el 5 fuera de las 8, el 6 (futuro), el 7 (fusionado) y el issue no cuentan');
  assert.deepEqual([...compute(repo(), [], NOW).pace.prCloseWeeks], [0, 0, 0, 0, 0, 0, 0, 0]);
});

test('el panel de salud tiene una columna que puede encogerse (a 320 px no se desborda, pendiente 11)', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../css/styles.css', import.meta.url), 'utf8');
  const m = css.match(/#health \.tr-wrap,\s*\.hl-body,\s*\.hl-list \{([^}]*)\}/);
  assert.ok(m, 'falta la regla de columna del panel de salud');
  assert.match(m[1], /grid-template-columns:\s*minmax\(0,\s*1fr\)/);
});

test('despliegues por entorno: al día con su rama, commits nuevos detrás o sin su rama, el más reciente primero', () => {
  const commits = new Map([
    ['r0', { date: ago(5), parents: [] }],
    ['r1', { date: ago(4), parents: ['r0'] }],
    ['s1', { date: ago(3), parents: ['r1'] }], // una rama que se fusiona en main
    ['r2', { date: ago(2), parents: ['r1', 's1'] }],
    ['r3', { date: ago(1), parents: ['r2'] }],
    ['d1', { date: ago(0.5), parents: ['r1'] }],
    ['x1', { date: ago(6), parents: [] }], // fuera de toda rama cargada
  ]);
  const br = (name, sha, extra = {}) => [name, { name, sha, ...extra }];
  const data = {
    repo: { defaultBranch: 'main' },
    commits,
    branches: new Map([br('main', 'r3', { isDefault: true }), br('develop', 'd1')]),
    pulls: new Map(),
    deploys: new Map([
      ['production', { sha: 'r1', ref: 'main', at: new Date(ago(0.2)).toISOString() }], // main lleva r3, r2 y s1 que no tiene
      ['staging', { sha: 'd1', ref: 'develop' }], // la punta de develop; sin `at`, cuenta la fecha del commit
      ['preview', { sha: 'x1', ref: 'v1.0.0' }], // ref que no es una rama cargada: se compara con main, que no lo contiene
      ['vacío', { sha: '' }], // sin commit: no entra
    ]),
  };
  const h = compute(data, [], NOW);
  assert.equal(h.deploys.total, 3);
  const rows = JSON.parse(JSON.stringify(h.deploys.rows));
  assert.deepEqual(rows.map((r) => r.env), ['production', 'staging', 'preview']);
  assert.deepEqual(rows.map((r) => [r.state, r.head, r.behind]), [['behind', 'main', 3], ['current', 'develop', 0], ['unknown', null, 0]]);
  assert.equal(rows[0].age, NOW - ago(0.2));
  assert.equal(rows[1].age, NOW - ago(0.5));
  // un commit de otra rama (develop) que main no contiene, aunque compartan ancestros: no se sabe, y no lleva a ninguna rama
  data.deploys = new Map([['preview', { sha: 'd1', ref: 'pr-12' }]]);
  assert.deepEqual(JSON.parse(JSON.stringify(compute(data, [], NOW).deploys.rows.map((r) => [r.state, r.head]))), [['unknown', null]]);
  // un sha que no es texto no rompe el panel
  data.deploys = new Map([['raro', { sha: 1 }]]);
  assert.equal(compute(data, [], NOW).deploys.total, 0);
  // el despliegue de la punta de la rama por defecto, sin `ref`, está al día
  data.deploys = new Map([['production', { sha: 'r3' }]]);
  assert.equal(compute(data, [], NOW).deploys.rows[0].state, 'current');
  // un commit desplegado que no está cargado: no se sabe
  data.deploys = new Map([['production', { sha: 'zz', ref: 'main' }]]);
  assert.equal(compute(data, [], NOW).deploys.rows[0].state, 'unknown');
  // si salió bien, falló o sigue en curso: el estado de GitHub por id (`deployStatus`) o el que trae la demo (`status`)
  data.deploys = new Map([
    ['production', { id: 3, sha: 'r3', ref: 'main' }],
    ['staging', { id: 2, sha: 'd1', ref: 'develop' }],
    ['preview', { id: 1, sha: 'r1', ref: 'main', status: 'success' }],
    ['qa', { sha: 'r2', ref: 'main', status: 'queued' }],
    ['viejo', { id: 7, sha: 'r1', ref: 'main' }],
    ['raro', { id: 8, sha: 'r1', ref: 'main' }],
    ['sin-preguntar', { id: 9, sha: 'r1', ref: 'main' }],
  ]);
  data.deployStatus = new Map([
    [3, { state: 'error' }],
    [2, { state: 'in_progress' }],
    [1, { state: 'failure' }], // lo consultado manda sobre lo que traiga el despliegue
    [7, { state: 'inactive' }],
    [8, { state: 'toString' }],
    [9, { state: null }],
  ]);
  const out = Object.fromEntries(compute(data, [], NOW).deploys.rows.map((r) => [r.env, r.status]));
  assert.deepEqual(out, { production: 'failed', staging: 'running', preview: 'failed', qa: 'running', viejo: null, raro: null, 'sin-preguntar': null });
  delete data.deployStatus;
  assert.equal(compute(data, [], NOW).deploys.rows.find((r) => r.env === 'preview').status, 'ok');
  // sin carga de despliegues (otras fuentes), nada
  delete data.deploys;
  assert.equal(compute(data, [], NOW).deploys.total, 0);
});

test('estrellas nuevas: la semana actual frente a la anterior, cada usuario una vez y sin consultas', () => {
  const star = (id, d, login) => ({ id, kind: 'star', time: ago(d), ...(login ? { actor: { login } } : {}) });
  const acts = [
    star('s1', 1, 'ana'),
    star('s2', 2, 'Beto'),
    star('s3', 6.9, null), // sin usuario: cuenta sola
    star('s4', 3, 'beto'), // el mismo usuario (sin distinguir mayúsculas) que volvió a ponerla: no suma
    star('s5', 8, 'carla'),
    star('s6', 13, 'dani'),
    star('s7', 15, 'eva'), // hace más de dos semanas: no entra en ninguna
    star('s8', -1, 'futuro'), // con la hora en el futuro: no cuenta
    { id: 'f1', kind: 'fork', time: ago(1) }, // un fork no es una estrella
    { id: 's9', kind: 'star' }, // sin hora: no cuenta
  ];
  const h = compute(repo(), acts, NOW);
  assert.equal(h.stars.week, 3);
  assert.equal(h.stars.prev, 2);
  // la primera vez que se vio una estrella decide su semana: ana la puso hace 10 días y otra vez ayer
  const old = { id: 'p0', kind: 'push', time: ago(20) }; // algo de hace 20 días: la semana anterior está cargada entera
  const again = compute(repo(), [old, star('a', 10, 'ana'), star('b', 1, 'ana')], NOW);
  assert.deepEqual({ ...again.stars }, { week: 0, prev: 1 });
  assert.deepEqual({ ...compute(repo(), [old], NOW).stars }, { week: 0, prev: 0 });
});

test('estrellas y forks nuevos: sin actividad cargada de hace dos semanas, la semana anterior no se mide (null), no es 0', () => {
  const star = (id, d, login) => ({ id, kind: 'star', time: ago(d), actor: { login } });
  const fork = (id, d, detail) => ({ id, kind: 'fork', time: ago(d), detail });
  // el feed de GitHub trajo solo los últimos 5 días: 3 estrellas y 2 forks
  const recent = [star('s1', 1, 'ana'), star('s2', 2, 'beto'), star('s3', 4.5, 'carla'), fork('f1', 1, 'ana/x'), fork('f2', 3, 'beto/x'), { id: 'p1', kind: 'push', time: ago(5) }];
  let h = compute(repo(), recent, NOW);
  assert.deepEqual({ ...h.stars }, { week: 3, prev: null });
  assert.deepEqual({ ...h.forkTrend }, { week: 2, prev: null });
  assert.equal(h.activityWeekComplete, false);
  // con una estrella de hace 10 días la semana anterior sigue a medias (le faltan 4 días): tampoco se mide
  h = compute(repo(), [...recent, star('s4', 10, 'dani')], NOW);
  assert.deepEqual({ ...h.stars }, { week: 3, prev: null });
  // basta una actividad de cualquier tipo de hace 14 días o más para que la anterior cuente, aunque sea 0
  h = compute(repo(), [...recent, { id: 'c1', kind: 'comment', time: ago(14) }], NOW);
  assert.deepEqual({ ...h.stars }, { week: 3, prev: 0 });
  assert.deepEqual({ ...h.forkTrend }, { week: 2, prev: 0 });
  assert.equal(h.activityWeekComplete, true);
  // una actividad sin hora o con la hora en el futuro no prueba nada
  h = compute(repo(), [...recent, { id: 'x1', kind: 'push' }, { id: 'x2', kind: 'push', time: ago(-30) }], NOW);
  assert.equal(h.stars.prev, null);
});

test('forks nuevos: la semana actual frente a la anterior, cada fork una vez y sin consultas', () => {
  const fork = (id, d, detail) => ({ id, kind: 'fork', time: ago(d), ...(detail != null ? { detail } : {}) });
  const acts = [
    fork('f1', 1, 'ana/orbita'),
    fork('f2', 2, 'beto/orbita'),
    fork('f3', 6.9, ''), // sin nombre: cuenta sola
    fork('f4', 3, 'Beto/Orbita'), // el mismo fork (sin distinguir mayúsculas) visto otra vez: no suma
    fork('f5', 8, 'carla/orbita'),
    fork('f6', 13, 'dani/orbita'),
    fork('f7', 15, 'eva/orbita'), // hace más de dos semanas: no entra en ninguna
    fork('f8', -1, 'futuro/orbita'), // con la hora en el futuro: no cuenta
    { id: 's1', kind: 'star', time: ago(1), actor: { login: 'ana' } }, // una estrella no es un fork
    { id: 'f9', kind: 'fork', detail: 'sin/hora' }, // sin hora: no cuenta
  ];
  const h = compute(repo(), acts, NOW);
  assert.deepEqual({ ...h.forkTrend }, { week: 3, prev: 2 });
  // la primera vez que se vio un fork decide su semana, y la lista de forks activos (data.forks) no cuenta
  const old = { id: 'p0', kind: 'push', time: ago(20) }; // algo de hace 20 días: la semana anterior está cargada entera
  const again = compute({ ...repo(), forks: [{ fullName: 'x/y', url: 'https://github.com/x/y', pushedAt: ago(1), stars: 0 }] }, [old, fork('a', 10, 'ana/orbita'), fork('b', 1, 'ana/orbita')], NOW);
  assert.deepEqual({ ...again.forkTrend }, { week: 0, prev: 1 });
  assert.deepEqual({ ...compute(repo(), [old], NOW).forkTrend }, { week: 0, prev: 0 });
});

test('forks nuevos por semana: las últimas 8, cada fork una vez en la semana en que se vio primero', () => {
  const fork = (id, d, detail) => ({ id, kind: 'fork', time: ago(d), ...(detail != null ? { detail } : {}) });
  const acts = [
    fork('f1', 1, 'ana/orbita'),
    fork('f2', 2, 'beto/orbita'),
    fork('f3', 4, 'Beto/Orbita'), // el mismo fork (sin distinguir mayúsculas), visto antes: cuenta en esta semana igual, una vez
    fork('f4', 9, 'carla/orbita'),
    fork('f5', 23, ''), // sin nombre: cuenta sola
    fork('f6', 23, ''),
    fork('f7', 52, 'dani/orbita'), // la semana más vieja de las 8
    fork('f8', 57, 'eva/orbita'), // fuera de las 8 semanas
    fork('f9', -1, 'futuro/orbita'), // con la hora en el futuro: no cuenta
    fork('f10', 30, 'ana/orbita'), // ana/orbita se vio primero hace 30 días: cuenta ahí y no esta semana
    { id: 's1', kind: 'star', time: ago(1), actor: { login: 'ana' } }, // una estrella no es un fork
    { id: 'f11', kind: 'fork', detail: 'sin/hora' }, // sin hora: no cuenta
  ];
  const h = compute(repo(), acts, NOW);
  assert.deepEqual([...h.pace.forkWeeks], [1, 0, 0, 1, 2, 0, 1, 1], 'beto esta semana; carla la pasada; los dos sin nombre hace tres; ana hace cuatro; dani hace siete');
  assert.equal(h.pace.forkWeeks[7], h.forkTrend.week, 'la semana actual de la serie es la de la tendencia');
  assert.deepEqual([...compute(repo(), [], NOW).pace.forkWeeks], [0, 0, 0, 0, 0, 0, 0, 0]);
});

test('factor de ausencia: cuántas personas suman la mitad de los commits cargados (CHAOSS), sin nombres', () => {
  const data = repo();
  const set = (authors) => (data.commits = new Map(authors.map((a, i) => [`c${i}`, { date: ago(i % 40), author: a }])));
  // una persona con más de la mitad: 1
  set([{ login: 'ana' }, { login: 'ana' }, { login: 'ANA', name: 'Ana P.' }, { login: 'bruno' }, { name: 'Carla' }]);
  assert.deepEqual({ ...compute(data, [], NOW).absence }, { n: 1, authors: 3, commits: 5 }, 'ana firma 3 de 5 (con la misma clave que los autores por semana)');
  // cuatro iguales: 2 (la mitad justa alcanza)
  set([{ login: 'a' }, { login: 'b' }, { login: 'c' }, { login: 'd' }, { login: 'a' }, { login: 'b' }, { login: 'c' }, { login: 'd' }]);
  assert.deepEqual({ ...compute(data, [], NOW).absence }, { n: 2, authors: 4, commits: 8 });
  // los commits sin autor no cuentan, ni para la mitad ni para el total
  set([{ login: 'a' }, { login: 'b' }, { login: 'c' }, undefined, { name: '  ' }, null]);
  assert.deepEqual({ ...compute(data, [], NOW).absence }, { n: 2, authors: 3, commits: 3 }, '1 de 3 no llega a la mitad: hacen falta 2');
  // sin commits con autor: null, no 0
  set([undefined]);
  assert.equal(compute(data, [], NOW).absence, null);
  data.commits = new Map();
  assert.equal(compute(data, [], NOW).absence, null);
});

test('líneas añadidas y borradas por semana: las de /stats/code_frequency en las mismas 8 semanas, y «calculando» con el 202', () => {
  const data = repo();
  const none = compute(data, [], NOW);
  assert.deepEqual(Array.from(none.pace.addedWeeks), [0, 0, 0, 0, 0, 0, 0, 0], 'sin la consulta, todo en cero (la línea no sale)');
  assert.deepEqual(Array.from(none.pace.deletedWeeks), [0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(none.code, null);
  data.codeFreq = {
    state: 'ok',
    weeks: [
      { time: ago(200), added: 999, deleted: 999 }, // de antes de las 8 semanas: no entra
      { time: ago(50), added: 120, deleted: 30 }, // la más vieja de las 8
      { time: ago(20), added: 15, deleted: 4 },
      { time: ago(3), added: 7, deleted: 1 }, // la actual
      { time: ago(-2), added: 5, deleted: 5 }, // del futuro (reloj adelantado): no entra
      { time: ago(2), added: Number.NaN, deleted: -3 }, // cifras raras: no suman
    ],
  };
  const h = compute(data, [], NOW);
  assert.deepEqual(Array.from(h.pace.addedWeeks), [120, 0, 0, 0, 0, 15, 0, 7]);
  assert.deepEqual(Array.from(h.pace.deletedWeeks), [30, 0, 0, 0, 0, 4, 0, 1]);
  assert.deepEqual({ ...h.code }, { pending: false });
  data.codeFreq = { state: 'pending', weeks: [] };
  const p = compute(data, [], NOW);
  assert.deepEqual({ ...p.code }, { pending: true }, 'GitHub dijo 202: la línea pide volver a abrir el panel');
  assert.deepEqual(Array.from(p.pace.addedWeeks), [0, 0, 0, 0, 0, 0, 0, 0]);
});

test('calendario de commits del último año (ítem 310): total, semanas con commits, el mejor día, por mes y el nivel de cada día', () => {
  const data = repo();
  const sunday = Math.floor((NOW / DAY + 4) / 7) * 7 * DAY - 4 * DAY;
  const week = (ago, days) => ({ time: sunday - ago * 7 * DAY, days });
  assert.equal(compute(data, [], NOW).year, null, 'sin la consulta');
  data.commitYear = { state: 'pending', weeks: [] };
  assert.deepEqual({ ...compute(data, [], NOW).year }, { pending: true });
  data.commitYear = { state: 'ok', weeks: [week(1, [0, 0, 0, 0, 0, 0, 0])] };
  assert.equal(compute(data, [], NOW).year, null, 'un año sin commits');
  data.commitYear = { state: 'ok', weeks: [week(9, [16, 0, 0, 0, 0, 0, 1]), week(1, [0, 4, 0, 0, 0, 0, 0]), week(0, [1, 5, 5, 5, 5, 5, 5])] };
  const y = compute(data, [], NOW).year;
  const past = Math.floor((NOW - sunday) / DAY); // los días de esta semana que ya empezaron, sin el domingo
  assert.equal(y.total, 16 + 1 + 4 + 1 + 5 * past, 'lo que todavía no llega no cuenta');
  assert.equal(y.active, 3);
  assert.deepEqual({ ...y.best }, { time: sunday - 63 * DAY, n: 16 });
  assert.deepEqual([...y.weeks[0]].map((d) => d.level), [4, 0, 0, 0, 0, 0, 1]);
  assert.equal(y.weeks[1][1].level, 2);
  assert.equal([...y.weeks[2]].filter((d) => d === null).length, 6 - past);
  assert.equal([...y.months].reduce((n, m) => n + m.n, 0), y.total);
});

test('tiempo de ciclo por etapas: la mediana de cada etapa de los PRs fusionados de las últimas 4 semanas, y aparte los que no tuvieron revisión o aprobación', () => {
  const mg = (id, number, mergedDays, openedDays) => ({ kind: 'pr-merge', id, number, time: ago(mergedDays), openedAt: openedDays == null ? null : ago(openedDays) });
  const rv = (kind, number, days, extra = {}) => ({ kind, id: `${kind}:${number}:${days}`, number, time: ago(days), ...extra });
  const acts = [
    // el 1: revisión de comentario, aprobación y fusión, un día cada etapa salvo la última (medio día); su merge repetido cuenta una vez
    mg('1', 1, 7.5, 10), mg('1b', 1, 7.4, 10), rv('review', 1, 9), rv('review-ok', 1, 8),
    // el 2: cambios pedidos, dos aprobaciones (manda la última) y una aprobación y un comentario después de fusionar, que no cuentan
    mg('2', 2, 2, 6), rv('review-changes', 2, 5.5), rv('review-ok', 2, 4), rv('review-ok', 2, 3), rv('review-ok', 2, 1.5), rv('review', 2, 1),
    // el 3: la aprobación es la primera revisión (la etapa del medio dura 0); una revisión anterior a su apertura no vale
    mg('3', 3, 4.5, 5), rv('review-ok', 3, 4.75), rv('review', 3, 5.2),
    // el 4: solo le pidieron revisión: fusionado sin revisión
    mg('4', 4, 3.5, 4), rv('review', 4, 3.9, { request: true }),
    // el 5: con cambios pedidos y fusionado sin aprobación: solo cuenta su primera etapa
    mg('5', 5, 5, 8), rv('review-changes', 5, 6),
    // el 6: fusionado hace más de 4 semanas: no entra
    mg('6', 6, 30, 33), rv('review-ok', 6, 31),
    // el 7: abierto antes de la actividad más vieja cargada (la del 6): sus revisiones de entonces pueden faltar
    mg('7', 7, 2.5, 35), rv('review-ok', 7, 3),
    // sin número, sin apertura o del futuro: no entran; una revisión de otro PR no se mezcla
    { kind: 'pr-merge', id: 'x', time: ago(1), openedAt: ago(2) }, mg('8', 8, 1, null), mg('9', 9, -1, 1), rv('review-ok', 99, 9.5),
  ];
  const c = JSON.parse(JSON.stringify(compute(repo(), acts, NOW).cycle));
  assert.deepEqual(c, {
    reviews: true,
    merged: 6, // del 1 al 5 y el 7
    open: { median: 0.75 * DAY, n: 4 }, // 1, 0,5, 0,25 y 2 días
    review: { median: DAY, n: 3 }, // 1, 2,5 y 0 días
    merge: { median: 0.5 * DAY, n: 3 }, // 0,5, 1 y 0,25 días
    noReview: 1,
    noApproval: 1,
    early: 1,
    fetched: 0,
  });
  assert.equal(compute(repo(), [], NOW).cycle, null, 'sin PRs fusionados en las 4 semanas no hay nada que partir');
  const none = JSON.parse(JSON.stringify(compute(repo(), [mg('4', 4, 3.5, 4), { kind: 'push', id: 'p', time: ago(10) }], NOW).cycle));
  assert.deepEqual(none, { reviews: true, merged: 1, open: { median: null, n: 0 }, review: { median: null, n: 0 }, merge: { median: null, n: 0 }, noReview: 1, noApproval: 0, early: 0, fetched: 0 }, 'sin revisiones, las etapas no tienen mediana');
  const alone = JSON.parse(JSON.stringify(compute(repo(), [mg('4', 4, 3.5, 4)], NOW).cycle));
  assert.equal(alone.early, 1, 'con solo su merge cargado, la actividad no llega a su apertura: no se sabe si tuvo revisión');
  assert.equal(alone.noReview, 0);
});

test('tiempo de ciclo: los PRs que el feed no trajo entero (earlyMerges) son los fusionados de las 4 semanas abiertos antes de la actividad cargada, el de fusión más reciente primero y cada uno una vez', () => {
  const mg = (id, number, mergedDays, openedDays) => ({ kind: 'pr-merge', id, number, time: ago(mergedDays), openedAt: openedDays == null ? null : ago(openedDays) });
  const acts = [
    { kind: 'push', id: 'p', time: ago(35) }, // la actividad más vieja cargada: hace 35 días
    mg('1', 1, 2, 36), // abierto antes: sus revisiones de entonces pueden faltar
    mg('2', 2, 1, 50), mg('2b', 2, 1.5, 50), // otro, fusionado después: va primero, y su merge repetido cuenta una vez
    mg('3', 3, 3, 5), // abierto después de la actividad más vieja: la actividad ya trae su historia
    mg('4', 4, 30, 40), // fusionado hace más de 4 semanas: no entra en el tiempo de ciclo
    mg('5', 5, 1, null), // sin apertura
    mg('6', 6, -1, 40), // del futuro
    { kind: 'pr-merge', id: 'x', time: ago(1), openedAt: ago(40) }, // sin número
  ];
  assert.deepEqual([...earlyMerges(acts, NOW)], [2, 1]);
  assert.deepEqual([...earlyMerges([], NOW)], []);
  assert.deepEqual([...earlyMerges([mg('3', 3, 3, 5), { kind: 'push', id: 'q', time: ago(10) }], NOW)], [], 'con la historia del PR ya cargada no hay nada que consultar');
});

test('tiempo de ciclo: un PR abierto antes de la actividad cargada entra en las etapas con sus revisiones consultadas (data.prReviews), y se cuenta aparte', () => {
  const mg = (id, number, mergedDays, openedDays) => ({ kind: 'pr-merge', id, number, time: ago(mergedDays), openedAt: ago(openedDays) });
  const rv = (kind, number, days) => ({ kind, id: `${kind}:${number}:${days}`, number, time: ago(days) });
  const acts = [
    { kind: 'push', id: 'p', time: ago(6) }, // la actividad más vieja cargada: hace 6 días
    // el 1: sus revisiones consultadas (cambios pedidos y una aprobación) más una aprobación que sí trajo el feed: manda la última
    mg('1', 1, 2, 10), rv('review-ok', 1, 2.5),
    mg('2', 2, 1, 12), // el 2: solo un comentario consultado: revisado y fusionado sin aprobación
    mg('3', 3, 1.5, 9), // el 3: consultado y sin ninguna revisión: fusionado sin revisión
    mg('4', 4, 3, 20), // el 4: la consulta falló: sigue fuera de las etapas
    mg('5', 5, 2.5, 30), // el 5: todavía sin consultar
    mg('6', 6, 1, 5), rv('review-ok', 6, 2), // el 6: con su historia en la actividad, como siempre
  ];
  const data = repo();
  data.prReviews = new Map([
    // del 1, una revisión de antes de abrirlo y una aprobación de después de fusionarlo, que no cuentan
    [1, [{ kind: 'review', time: ago(11) }, { kind: 'review-changes', time: ago(9) }, { kind: 'review-ok', time: ago(4) }, { kind: 'review-ok', time: ago(1) }]],
    [2, [{ kind: 'review', time: ago(11) }]],
    [3, []],
    [4, null],
    [6, [{ kind: 'review-ok', time: ago(4.5) }]], // el 6 no estaba fuera: lo consultado no cambia lo que dice la actividad
  ]);
  const c = JSON.parse(JSON.stringify(compute(data, acts, NOW).cycle));
  assert.deepEqual(c, {
    reviews: true,
    merged: 6,
    open: { median: DAY, n: 3 }, // 1 (el 1), 1 (el 2) y 3 días (el 6)
    review: { median: 3.25 * DAY, n: 2 }, // 6,5 (el 1, de los cambios pedidos a la aprobación del feed) y 0 días (el 6)
    merge: { median: 0.75 * DAY, n: 2 }, // 0,5 (el 1) y 1 día (el 6)
    noReview: 1, // el 3
    noApproval: 1, // el 2
    early: 2, // el 4 y el 5
    fetched: 3, // el 1, el 2 y el 3
  });
  assert.deepEqual([...earlyMerges(acts, NOW)], [2, 3, 1, 5, 4],'earlyMerges no mira lo consultado: decide qué pedir la fuente, que no repite');
  const off = JSON.parse(JSON.stringify(compute(data, acts, NOW, 'recent', { reviews: false }).cycle));
  assert.deepEqual(off, { reviews: false, merged: 6 }, 'una fuente que no da revisiones no usa lo consultado');
});

test('tiempo de ciclo: una fuente que no da revisiones lo dice, y no cuenta sus PRs como fusionados sin revisión', () => {
  const acts = [{ kind: 'pr-merge', id: 'a', number: 1, time: ago(2), openedAt: ago(3) }, { kind: 'pr-merge', id: 'b', number: 2, time: ago(40), openedAt: ago(41) }];
  assert.deepEqual(JSON.parse(JSON.stringify(compute(repo(), acts, NOW, 'recent', { reviews: false }).cycle)), { reviews: false, merged: 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(compute(repo(), [], NOW, 'recent', { reviews: false }).cycle)), { reviews: false, merged: 0 }, 'aunque no haya nada fusionado, la fuente dice que no da revisiones');
});

test('OpenSSF Scorecard: el puntaje, la fecha del análisis y las tres comprobaciones más bajas, sin las no concluyentes', () => {
  const data = repo();
  assert.equal(compute(data, [], NOW).scorecard, null, 'sin consulta (otra fuente, un repo privado), la sección no sale');
  const ck = (name, score, reason = `motivo de ${name}`) => ({ name, score, reason });
  data.scorecard = {
    state: 'ok',
    score: 6.4,
    date: ago(3),
    checks: [ck('Maintained', 10), ck('Signed-Releases', -1, 'no releases found'), ck('Fuzzing', 0), ck('Pinned-Dependencies', 6), ck('CII-Best-Practices', 0), ck('Code-Review', 2), ck('License', 10)],
  };
  const h = compute(data, [], NOW);
  assert.equal(h.scorecard.state, 'ok');
  assert.equal(h.scorecard.score, 6.4);
  assert.equal(h.scorecard.date, ago(3));
  assert.deepEqual(Array.from(h.scorecard.lowest, (c) => `${c.name} ${c.score}`), ['CII-Best-Practices 0', 'Fuzzing 0', 'Code-Review 2'], 'de la más baja a la más alta, a igual puntaje por nombre; la de -1 (no concluyente) no cuenta como baja');
  assert.equal(h.scorecard.lowest[0].reason, 'motivo de CII-Best-Practices');
  assert.equal(h.scorecard.checks, 6, 'las comprobaciones con puntaje, sin la no concluyente');
  data.scorecard = { state: 'ok', score: 9, date: null, checks: [ck('License', 10), ck('Signed-Releases', -1)] };
  assert.deepEqual(Array.from(compute(data, [], NOW).scorecard.lowest, (c) => c.name), ['License'], 'con menos de tres, las que haya');
  for (const state of ['none', 'error']) {
    data.scorecard = { state, at: NOW };
    assert.deepEqual({ ...compute(data, [], NOW).scorecard }, { state }, `${state}: la sección lo dice`);
  }
  data.scorecard = { state: 'raro' };
  assert.deepEqual({ ...compute(data, [], NOW).scorecard }, { state: 'error' }, 'un estado que no se conoce se dice como un fallo');
});

test('OpenSSF Scorecard: un proyecto de un subgrupo de GitLab, que la API de Scorecard no da, se dice como tal y no como un fallo', () => {
  const data = repo();
  data.scorecard = { state: 'subgroup' };
  assert.deepEqual({ ...compute(data, [], NOW).scorecard }, { state: 'subgroup' });
});

test('firma de los commits (ítem 230): los de la rama por defecto de las últimas 4 semanas sin firma verificada, por todos sus padres', () => {
  const OK = { ok: true };
  const NONE = { ok: false, state: 'UNSIGNED' };
  const BAD = { ok: false, state: 'EXPIRED_KEY' };
  const c = (sha, d, parents, sig) => [sha, { sha, date: ago(d), parents, message: `${sha}\ncuerpo`, ...(sig ? { sig } : {}) }];
  const data = {
    repo: { defaultBranch: 'main' },
    commits: new Map([
      c('m4', 1, ['m3', 'f2'], OK), // merge de feat: sus commits también son de main
      c('f2', 2, ['f1'], NONE),
      c('f1', 3, ['m2'], BAD),
      c('m3', 2.5, ['m2'], NONE),
      c('m2', 10, ['m1'], undefined), // la fuente no dio su firma: no cuenta ni como verificada ni como sin firma
      c('m1', 35, [], NONE), // de hace más de 4 semanas
      c('x1', 1, ['m4'], NONE), // solo de otra rama
      c('z1', -1, ['m4'], NONE), // del futuro (un reloj adelantado): no entra
    ]),
    branches: new Map([['main', { name: 'main', sha: 'm4', isDefault: true }], ['otra', { name: 'otra', sha: 'x1' }]]),
    pulls: new Map(),
  };
  const s = JSON.parse(JSON.stringify(compute(data, [], NOW).signed)); // de otro contexto (vm)
  assert.deepEqual(
    { branch: s.branch, total: s.total, unverified: s.unverified, unsigned: s.unsigned, invalid: s.invalid, rows: s.rows.map((r) => [r.sha, r.message, r.state]) },
    { branch: 'main', total: 4, unverified: 3, unsigned: 2, invalid: 1, rows: [['f2', 'f2', 'UNSIGNED'], ['m3', 'm3', 'UNSIGNED'], ['f1', 'f1', 'EXPIRED_KEY']] },
  );
  // sin la rama por defecto por nombre, la marcada como tal; todas verificadas: 0 de n, sin filas
  const signed = { ...data, repo: {}, commits: new Map([c('m4', 1, ['m3'], OK), c('m3', 2, [], OK)]) };
  assert.deepEqual(JSON.parse(JSON.stringify(compute(signed, [], NOW).signed)), { branch: 'main', total: 2, unverified: 0, unsigned: 0, invalid: 0, rows: [] });
  // ningún commit con firma conocida (otra fuente), o sin rama por defecto: null, la sección no sale
  assert.equal(compute({ ...data, commits: new Map([c('m4', 1, [], undefined)]) }, [], NOW).signed, null);
  assert.equal(compute({ ...data, branches: new Map() }, [], NOW).signed, null);
  // muchas: hasta 8 filas, con la cuenta entera
  const many = new Map();
  for (let i = 0; i < 12; i++) many.set('k' + i, { sha: 'k' + i, date: ago(i + 0.5), parents: i < 11 ? ['k' + (i + 1)] : [], message: 'k', sig: NONE });
  const m = JSON.parse(JSON.stringify(compute({ ...data, commits: many, branches: new Map([['main', { name: 'main', sha: 'k0', isDefault: true }]]) }, [], NOW).signed));
  assert.deepEqual([m.total, m.unverified, m.rows.length, m.rows[0].sha], [12, 12, 8, 'k0']);
});

test('alertas de Dependabot (ítem 232): las abiertas por gravedad con su total y el enlace a la pestaña de seguridad; sin consulta, nada', () => {
  const data = repo();
  assert.equal(compute(data, [], NOW).dependabot, null, 'sin consulta (otra fuente, la demo sin cifras), la sección no sale');
  data.repo.url = 'https://github.com/o/r';
  data.dependabot = { state: 'ok', critical: 1, high: 0, medium: 4, low: 2, more: false };
  assert.deepEqual({ ...compute(data, [], NOW).dependabot }, { state: 'ok', total: 7, critical: 1, high: 0, medium: 4, low: 2, more: false, url: 'https://github.com/o/r/security/dependabot' });
  data.dependabot = { state: 'ok', critical: -3, high: 2.7, medium: 'x', low: 1e400, more: 1 };
  assert.deepEqual({ ...compute(data, [], NOW).dependabot }, { state: 'ok', total: 2, critical: 0, high: 2, medium: 0, low: 0, more: true, url: 'https://github.com/o/r/security/dependabot' }, 'una cifra rara cuenta 0');
  data.repo.url = null; // la demo: sin repo de verdad no hay a dónde llevar
  assert.equal(compute(data, [], NOW).dependabot.url, null);
  for (const state of ['denied', 'notoken', 'error']) {
    data.dependabot = { state, at: NOW };
    assert.deepEqual({ ...compute(data, [], NOW).dependabot }, { state }, `${state}: la sección lo dice`);
  }
  data.dependabot = { state: 'raro' };
  assert.deepEqual({ ...compute(data, [], NOW).dependabot }, { state: 'error' }, 'un estado que no se conoce se dice como un fallo');
});

test('estrellas nuevas por semana: las últimas 8, cada usuario una vez en la semana de su primera estrella vista (ítem 200)', () => {
  const star = (id, d, login) => ({ id, kind: 'star', time: ago(d), ...(login != null ? { actor: { login } } : {}) });
  const acts = [
    star('s1', 1, 'beto'),
    star('s2', 3, 'Carla'),
    star('s3', 5, 'carla'), // la misma persona (sin distinguir mayúsculas), vista antes: cuenta una vez, en esta semana
    star('s4', 9, 'dani'),
    star('s5', 23, ''), // sin usuario: cada actividad cuenta sola
    star('s6', 23, null),
    star('s7', 52, 'eva'), // la semana más vieja de las 8
    star('s8', 57, 'fede'), // fuera de las 8 semanas
    star('s9', -1, 'futuro'), // con la hora en el futuro: no cuenta
    star('s10', 30, 'beto'), // beto dio su primera estrella hace 30 días (quitarla y volver a ponerla no suma dos)
    { id: 'f1', kind: 'fork', time: ago(1), detail: 'ana/orbita' }, // un fork no es una estrella
    { id: 's11', kind: 'star', actor: { login: 'sinhora' } }, // sin hora: no cuenta
  ];
  const h = compute(repo(), acts, NOW);
  assert.deepEqual([...h.pace.starWeeks], [1, 0, 0, 1, 2, 0, 1, 1], 'carla esta semana; dani la pasada; las dos sin usuario hace tres; beto hace cuatro; eva hace siete');
  assert.equal(h.pace.starWeeks[7], h.stars.week, 'la semana actual de la serie es la de la tendencia de estrellas');
  assert.deepEqual([...compute(repo(), [], NOW).pace.starWeeks], [0, 0, 0, 0, 0, 0, 0, 0]);
});

test('commits por día de la semana: los cargados de las últimas 8 semanas, de lunes a domingo, en la hora local (ítem 207)', () => {
  // NOW es el martes 13 de octubre de 2026 a las 12 UTC; a mediodía, el día es el mismo en casi todas las zonas
  const data = repo();
  data.commits = new Map([
    ['a', { sha: 'a', date: ago(0) }], // martes
    ['b', { sha: 'b', date: ago(1) }], // lunes
    ['c', { sha: 'c', date: ago(8) }], // lunes de la semana anterior
    ['d', { sha: 'd', date: new Date(ago(2)).toISOString() }], // domingo, con la fecha en texto
    ['e', { sha: 'e', date: ago(6) }], // miércoles
    ['f', { sha: 'f', date: ago(55) }], // dentro de las 8 semanas (56 días): miércoles
    ['g', { sha: 'g', date: ago(56) }], // justo afuera
    ['h', { sha: 'h', date: ago(-1) }], // en el futuro
    ['i', { sha: 'i' }], // sin fecha
    ['j', { sha: 'j', date: 'no es fecha' }],
  ]);
  const days = [...compute(data, [], NOW).pace.commitWeekdays];
  assert.deepEqual(days, [2, 1, 2, 0, 0, 0, 1], 'lunes b y c, martes a, miércoles e y f, domingo d');
  data.commits = new Map();
  assert.deepEqual([...compute(data, [], NOW).pace.commitWeekdays], [0, 0, 0, 0, 0, 0, 0]);
});

test('commits por día y hora (ítem 258): una casilla por hora local de cada día, con la de más commits; sin ninguno, null', () => {
  const { commitHours } = ctx.window.GB.health;
  const now = new Date(2026, 11, 22, 12).getTime(); // martes, en la hora local de quien corre la prueba
  const c = (y, m, d, h, min = 0) => ({ date: new Date(y, m, d, h, min).getTime() });
  const r = JSON.parse(JSON.stringify(commitHours([
    c(2026, 11, 21, 0), // lunes, la primera hora
    c(2026, 11, 20, 23, 59), // domingo, la última
    c(2026, 11, 15, 9), c(2026, 11, 8, 9, 30), // martes a las 9, en dos semanas
    c(2026, 11, 22, 9, 59),
    c(2026, 11, 22, 13), // en el futuro
    c(2026, 9, 20, 9), // hace 9 semanas
    { date: 'no es fecha' }, {}, null,
  ], now)));
  assert.equal(r.hours.length, 7);
  assert.ok(r.hours.every((row) => row.length === 24));
  assert.equal(r.hours.flat().reduce((a, b) => a + b), 5);
  assert.deepEqual([r.hours[0][0], r.hours[6][23], r.hours[1][9]], [1, 1, 3]);
  assert.deepEqual(r.peak, { day: 1, hour: 9, n: 3 });
  assert.deepEqual(JSON.parse(JSON.stringify(commitHours([c(2026, 11, 21, 5), c(2026, 11, 20, 5)], now).peak)), { day: 0, hour: 5, n: 1 }, 'a igual cifra, la primera de la semana');
  assert.equal(commitHours([], now), null);
});

test('tipos de commit (ítem 256): cuenta los títulos de Conventional Commits de las últimas 8 semanas, los que rompen y los que no la siguen', () => {
  const { commitTypes } = ctx.window.GB.health;
  const NOW = Date.UTC(2026, 11, 22, 12);
  const day = 864e5;
  const c = (message, daysAgo = 1, parents = ['p']) => ({ date: NOW - daysAgo * day, parents, message });
  const plain = (x) => JSON.parse(JSON.stringify(x));
  assert.deepEqual(plain(commitTypes([
    c('feat: algo'),
    c('feat(login): con alcance'),
    c('feat(api)!: rompe con alcance'),
    c('FIX: en mayúsculas'),
    c('fix!: rompe sin alcance'),
    c('refactor: cambia la API\n\nBREAKING CHANGE: se fue el campo x'),
    c('docs: nombra el pie\n\nEl texto dice breaking change: en minúsculas, y no rompe'),
    c('Arregla el login'), // sin tipo
    c('WIP: a medias'), // una palabra con dos puntos no es un tipo
    c('fix:sin espacio'), // la convención pide un espacio
    c('feat(): alcance vacío'),
    c('Quita algo\n\nBREAKING CHANGE: sin tipo no se cuenta como que rompe'),
    c('deps!: un tipo que no está en la lista también rompe'),
    { ...c('perf: por GraphQL, sin el cuerpo'), breaking: true },
    { date: NOW - day, parents: ['p'] }, // sin mensaje
    c('feat: fusión', 1, ['p', 'q']), // un merge no cuenta
    c('feat: vieja', 56), // justo fuera de las 8 semanas
    c('feat: futura', -1),
  ], NOW)), {
    types: [{ type: 'feat', n: 3 }, { type: 'fix', n: 2 }, { type: 'perf', n: 1 }, { type: 'refactor', n: 1 }, { type: 'docs', n: 1 }],
    other: 7,
    breaking: 5,
  });
  assert.equal(commitTypes([c('Arregla el login'), c('Suma algo')], NOW), null, 'sin ninguno con tipo no hay nada que decir');
  assert.equal(commitTypes([], NOW), null);
});

test('los archivos que más cambian (ítem 253): los que más commits tocaron en las últimas 8 semanas, sin merges, de más a menos', () => {
  const { hotspots } = ctx.window.GB.health;
  const NOW = Date.UTC(2026, 11, 22, 12);
  const day = 864e5;
  const c = (daysAgo, paths, parents = ['p']) => ({ date: NOW - daysAgo * day, parents, paths });
  const list = hotspots([
    c(1, ['js/app.js', 'README.md']),
    c(2, ['js/app.js', 'js/app.js']), // un archivo repetido cuenta una vez por commit
    c(3, ['css/styles.css', 'js/app.js']),
    c(4, ['css/styles.css']),
    c(5, ['b.txt']),
    c(5, ['a.txt']), // a igual cifra, por nombre
    c(6, ['js/app.js', 'js/graph.js'], ['p', 'q']), // un merge no cuenta: repetiría lo de sus ramas
    c(60, ['viejo.js']), // fuera de las 8 semanas
    { date: NOW - day, parents: ['p'] }, // sin archivos (la fuente no los trae): no cuenta
  ], NOW);
  assert.deepEqual(JSON.parse(JSON.stringify(list)), [
    { path: 'js/app.js', n: 3 },
    { path: 'css/styles.css', n: 2 },
    { path: 'a.txt', n: 1 },
    { path: 'b.txt', n: 1 },
    { path: 'README.md', n: 1 },
  ].sort((x, y) => y.n - x.n || (x.path < y.path ? -1 : x.path > y.path ? 1 : 0)));
  // hasta 10, y sin ningún commit con archivos, nada (null: el panel no lo nombra)
  assert.equal(hotspots(Array.from({ length: 30 }, (_, i) => c(1, [`f${i}`])), NOW).length, 10);
  assert.equal(hotspots([{ date: NOW - day, parents: [] }], NOW), null);
  assert.deepEqual(JSON.parse(JSON.stringify(hotspots([c(70, ['x'])], NOW))), [], 'con archivos pero ninguno reciente: vacía');
});

test('ramas ya fusionadas (ítem 302): las que entraron por un merge, con un comando que borra cada una solo si no cambió', () => {
  const { mergedBranches } = ctx.window.GB.health;
  const id = (c) => c.repeat(40);
  const c = (d, ...parents) => ({ date: ago(d), parents: parents.map(id) });
  // main: 1 ← 2 (fusiona a) ← 3 (fusiona b); a y b salen de 1; e sale de 3 y no está fusionada
  const commits = new Map([[id('1'), c(50)], [id('a'), c(40, '1')], [id('2'), c(30, '1', 'a')], [id('b'), c(20, '1')], [id('3'), c(10, '2', 'b')], [id('e'), c(5, '3')]]);
  const con = (branches, pulls = [], more = {}) => ({
    repo: { defaultBranch: 'main' },
    commits,
    branches: new Map([['main', id('3')], ...branches].map(([name, sha, extra]) => [name, { name, sha, isDefault: name === 'main', ...extra }])),
    pulls: new Map(pulls.map((p, i) => [i, p])),
    ...more,
  });
  const plain = (x) => JSON.parse(JSON.stringify(x));
  const got = plain(mergedBranches(con([['feat/b', id('b')], ['fix-a', id('a')], ['en-curso', id('e')], ['recien-creada', id('3')], ['vieja-en-la-linea', id('2')], ['sin-cargar', id('9')]]), [], NOW));
  assert.deepEqual(got.rows.map((r) => [r.name, Math.round(r.idle / DAY)]), [['fix-a', 40], ['feat/b', 20]], 'la más quieta primero; ni la que sigue, ni la recién creada, ni la que no se sabe');
  assert.equal(got.command, `git push origin --force-with-lease=refs/heads/fix-a:${id('a')} --force-with-lease=refs/heads/feat/b:${id('b')} :refs/heads/fix-a :refs/heads/feat/b`);
  assert.deepEqual([got.branch, got.total, got.left], ['main', 2, 0]);
  // lo que nadie quiere borrar, aunque esté fusionado
  const fuera = [['develop', id('a')], ['release/2.0', id('a')], ['v1.x', id('a')], ['gh-pages', id('a')], ['protegida', id('a'), { protected: true }], ['con-pr', id('a')], ['base-de-pr', id('a')], ['integracion', id('a')]];
  const pulls = [{ sameRepo: true, head: 'con-pr', base: 'main' }, { sameRepo: false, head: 'fix-a', base: 'base-de-pr' }];
  assert.equal(mergedBranches(con(fuera, pulls), [{ kind: 'pr-merge', branch: 'integracion' }], NOW).total, 0);
  // un nombre raro no va al comando: nada que una terminal pueda ejecutar
  const raras = ['ñandú', 'a\u3164b', "x';rm -rf ~;'", 'a"b', 'a$(id)', 'a`id`', 'a;b', 'a&b', 'a|b', 'a%PATH%', 'a,b', 'a!b', 'a(b', 'a<b', 'a b', 'a\nb', '\u202eabc'];
  const r = plain(mergedBranches(con([...raras.map((n) => [n, id('a')]), ['-empieza-con-guion', id('a')], ['a@b#1=+c', id('b')]]), [], NOW));
  assert.deepEqual([r.total, r.left], [raras.length + 2, raras.length]);
  assert.equal(r.command, `git push origin --force-with-lease=refs/heads/-empieza-con-guion:${id('a')} --force-with-lease=refs/heads/a@b#1=+c:${id('b')} :refs/heads/-empieza-con-guion :refs/heads/a@b#1=+c`);
  const solo = mergedBranches(con([['a b', id('a')]]), [], NOW);
  assert.deepEqual([solo.command, solo.left], ['', 1]);
  // muchas: el comando cabe en cmd.exe y no borra ninguna que no esté en la lista; lo demás se cuenta
  const muchas = mergedBranches(con(Array.from({ length: 90 }, (_, i) => [`feature/${'n'.repeat(60)}-${i}`, id('a')])), [], NOW);
  assert.ok(muchas.command.length < 8191 && muchas.left > 0 && muchas.left === 90 - muchas.command.split(' :refs/heads/').length + 1, `${muchas.command.length} ${muchas.left}`);
  const enComando = [...muchas.command.matchAll(/ :refs\/heads\/(\S+)/g)].map((m) => m[1]);
  assert.ok(enComando.every((n) => muchas.rows.some((x) => x.name === n)));
  for (const n of ['branch-3.5', 'REL_15_STABLE', '6-1-stable', '5.x-dev', 'v1.2.3-lts', 'release_2', 'main-v2', 'integration', 'dev/ana', 'preview', 'gh-readonly-queue/main/pr-1']) assert.equal(mergedBranches(con([[n, id('a')]]), [], NOW).total, 0, n);
  for (const n of ['docs/leeme', 'test/login', '1234-arregla', 'edge-case', 'feature/main-menu']) assert.equal(mergedBranches(con([[n, id('a')]]), [], NOW).total, 1, n);
  // una de vida larga con cualquier nombre: su línea ya había entrado con un merge anterior (la d, la de antes de la c)
  const dos = new Map([...commits, [id('4'), c(9, '3', 'd')], [id('d'), c(12, '1')], [id('5'), c(3, '4', 'c')], [id('c'), c(4, 'd')]]);
  const larga = { ...con([['equipo', id('c')], ['fix-a', id('a')]]), commits: dos };
  larga.branches.get('main').sha = id('5');
  assert.deepEqual(plain(mergedBranches(larga, [], NOW)).rows.map((x) => x.name), ['fix-a']);
  // con un hueco en la línea de main, un commit viejo suyo al que solo se llega por otra rama no es una rama fusionada
  const hueco = { ...con([['recien-creada', id('2')]]), commits: new Map([[id('7'), c(1, '8', '5')], [id('5'), c(3, '2')], [id('2'), c(9)]]) };
  hueco.branches.get('main').sha = id('7');
  assert.equal(mergedBranches(hueco, [], NOW).total, 0);
  // sin un remoto de verdad no hay qué borrar: el ensayo lleva los nombres y los commits de un repo real, con merges que nadie hizo
  for (const extra of [{ local: true }, { demo: true }, { practice: true }, { rehearsal: true }, { host: 'gerrit' }]) assert.equal(mergedBranches({ ...con([['fix-a', id('a')]]), repo: { defaultBranch: 'main', ...extra } }), null);
  assert.equal(mergedBranches({ repo: { defaultBranch: 'main' }, commits, branches: new Map(), pulls: new Map() }), null, 'sin la rama por defecto cargada, nada');
});

test('reversiones (ítem 360): los commits que deshacen otro en las últimas 8 semanas, sin merges ni los que solo lo nombran', () => {
  const now = Date.UTC(2026, 11, 22, 12);
  const c = (message, daysAgo = 1, parents = ['p']) => ({ date: now - daysAgo * 864e5, parents, message });
  const of = (list) => {
    const data = { repo: { defaultBranch: 'main' }, branches: new Map(), pulls: new Map(), commits: new Map(list.map((x, i) => [`s${i}`, { sha: `s${i}`, ...x }])), tags: new Map() };
    const r = ctx.window.GB.health.compute(data, [], now).reverts;
    return r && [r.n, r.total];
  };
  const no = [c('Explica cómo usar git revert'), c('Reverted colors in the chart'), c('revert:sin espacio'), c('Merge\n\nThis reverts commit abc.', 1, ['p', 'q']), c('Revert "vieja"', 56), c('Revert "futura"', -1), { date: now - 1, parents: [] }];
  assert.equal(of(no), null, 'sin ninguna no hay línea');
  assert.deepEqual(of([...no, c('Revert "feat: algo"'), c('revert(api): vuelve al anterior'), c('Quita el filtro\n\nThis reverts commit 0123abc.'), c('Otro\n\nThis reverts merge request !12')]), [4, 8]);
});

test('cuántos PRs abiertos tiene cada persona (ítem 376): quien más tiene primero, sin bots, y nada si nadie tiene dos', () => {
  const r = repo();
  r.pulls.clear();
  const pr = (n, login, days, extra = {}) => r.pulls.set(n, { number: n, title: 't', head: 'h' + n, createdAt: ago(days), user: login && { login }, ...extra });
  pr(1, 'ana', 3);
  pr(2, 'leo', 9);
  pr(3, 'dependabot[bot]', 50);
  pr(4, 'dependabot[bot]', 50);
  pr(5, null, 1);
  assert.equal(compute(r, [], NOW).wip, null, 'uno cada uno: nada que repartir');
  pr(6, 'ana', 8, { draft: true });
  const plain = (x) => JSON.parse(JSON.stringify(x));
  assert.deepEqual(plain(compute(r, [], NOW).wip), { counted: 3, total: null, more: false, rows: [{ name: 'ana', n: 2, drafts: 1, age: NOW - ago(8) }, { name: 'leo', n: 1, drafts: 0, age: NOW - ago(9) }] });
  r.totalPulls = 60;
  assert.equal(compute(r, [], NOW).wip.total, 60, 'con más de los que llegaron, lo dice');
  r.totalPulls = r.pulls.size; // sin token GitHub no da el total: queda el de la página
  r.loaded = true;
  assert.equal(compute(r, [], NOW).wip.more, false);
  for (let n = 100; r.pulls.size < 50; n++) pr(n, 'ana', 1);
  r.totalPulls = 50;
  vm.runInContext(readFileSync(join(root, 'js', 'textview.js'), 'utf8'), ctx, { filename: 'textview.js' }); // pullsComplete
  assert.equal(compute(r, [], NOW).wip.more, true, 'una página llena: puede haber más');
});
