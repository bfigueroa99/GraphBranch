#!/usr/bin/env node
/* Pruebas de los commits, los PRs y los issues abiertos en CSV (js/csv.js, ítems 274, 299 y 330): las celdas que una hoja de cálculo leería como fórmula, las
   comillas y los saltos, de qué rama es cada commit y el filtro por ruta.

     node --test               todas las pruebas (archivos *.test.mjs)
     node tools/csv.test.mjs   solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const { cell, commits, pulls, people, issues, repos } = createRequire(import.meta.url)('../js/csv.js');
// js/health.js es de la página: aquí corre con una ventana vacía
const pagina = vm.createContext({ window: { GB: {} } });
vm.runInContext(readFileSync(new URL('../js/health.js', import.meta.url), 'utf8'), pagina);
const { prState, prChecks } = pagina.window.GB.health;
const D = Date.UTC(2026, 11, 1);
const c = (n, parents, message, name = 'Ana') => [n, { sha: n, parents, message, date: D + parseInt(n, 16) * 1000, author: { name } }];
const repo = () => ({
  repo: { defaultBranch: 'main' },
  commits: new Map([c('a1', [], 'raíz'), c('a2', ['a1'], 'dos, "con" comas\n\ncuerpo'), c('b1', ['a1'], '=HYPERLINK("http://x")', '@bot'), c('a3', ['a2', 'c1'], 'merge'), c('c1', ['a1'], 'de una rama borrada')]),
  branches: new Map([['feature', { name: 'feature', sha: 'b1' }], ['main', { name: 'main', sha: 'a3' }], ['vieja', { name: 'vieja', sha: 'zz' }]]),
});

test('una celda que sería una fórmula queda como texto', () => {
  for (const x of ['=1+1', '+1', '-1', '@SUM(A1)', ' =1', '\t=1', '＝1', '＠a', '\n=x', '"=1']) assert.match(cell(x), /^"?'/, JSON.stringify(x));
  for (const x of ['a=1', 'fix: -1', '1', '', 'ñandú']) assert.equal(cell(x), x);
  assert.equal(cell('=A1,"b"'), '"\'=A1,""b"""', 'el apóstrofo va dentro de las comillas');
  // donde la hoja separa las celdas con punto y coma o con un tabulador, lo que los sigue también abre una celda
  assert.equal(cell('arreglo;=1+1; -2'), "arreglo;'=1+1; '-2");
  assert.equal(cell('a\t@x'), "a\t'@x");
  // con «;» de separador las comillas quedan a mitad de campo: ni un salto abre otra fila ni una comilla esconde la fórmula
  assert.equal(cell('fix\r=1+1;y'), 'fix =1+1;y');
  assert.equal(cell('fix;\r\n"=1+1;y'), '"fix; ""\'=1+1;y"');
  assert.equal(cell('uno\ndos'), 'uno dos');
  // un título con miles de tabuladores no cuelga la descarga, y la fórmula del final queda como texto
  const t0 = performance.now();
  assert.equal(cell(`a${'\t'.repeat(100000)}=1`), `a${'\t'.repeat(100000)}'=1`);
  assert.ok(performance.now() - t0 < 2000, 'lineal en el largo de la celda');
  assert.equal(cell(null), '');
});

test('una fila por commit, del más nuevo al más viejo, con su rama y sus padres', () => {
  const { text, count } = commits(repo());
  assert.equal(count, 5);
  assert.deepEqual(text.split('\r\n'), [
    '\ufeffsha,date,author,branch,parents,title',
    'c1,2026-12-01T00:03:13.000Z,Ana,,a1,de una rama borrada',
    "b1,2026-12-01T00:02:57.000Z,'@bot,feature,a1,\"'=HYPERLINK(\"\"http://x\"\")\"",
    'a3,2026-12-01T00:02:43.000Z,Ana,main,a2 c1,merge',
    'a2,2026-12-01T00:02:42.000Z,Ana,main,a1,"dos, ""con"" comas"',
    'a1,2026-12-01T00:02:41.000Z,Ana,main,,raíz',
    '',
  ]);
});

test('con ramas quitadas (los filtros por rama y por autor), solo lo que se alcanza desde las que quedan', () => {
  const d = repo();
  d.branches.delete('feature');
  assert.deepEqual(commits(d).text.split('\r\n').slice(1, -1).map((l) => l.slice(0, 2)), ['c1', 'a3', 'a2', 'a1']);
});

test('con el filtro por ruta, solo sus commits; sin nada cargado, solo la cabecera', () => {
  const r = commits(repo(), { paths: new Set(['a2', 'no-esta']) });
  assert.deepEqual([r.count, r.text.split('\r\n').length], [1, 3]);
  assert.deepEqual(commits({ repo: {}, commits: new Map(), branches: new Map() }), { text: '\ufeffsha,date,author,branch,parents,title\r\n', count: 0 });
  const raro = { repo: {}, commits: new Map([['x', { message: null, date: 'no', author: null }]]), branches: new Map([['x', { name: 'x', sha: 'x' }]]) };
  assert.equal(commits(raro).text.split('\r\n')[1], 'x,,,x,,');
});

test('los repos de la constelación (ítem 306): una fila por repo en el orden que se ve, y lo que no se sabe queda vacío', () => {
  const items = [
    { name: 'o/a', url: 'https://github.com/o/a', commits: 120, last: D, branches: 4, prs: 2, prsPartial: true, issues: 0, stars: 7, forks: null, fresh: 1, release: { tag: { name: '=v1' }, commits: 12, partial: true } },
    { name: 'o/b', commits: 0, branches: 0, prs: 0, issues: null, stars: null, forks: null, fresh: 0, release: null, state: 'loading' },
    { name: 'o/vacio', loaded: true, commits: 0, branches: 0, prs: null, issues: 0, stars: 2, forks: 0, fresh: 0, release: null },
    { name: 'curso/tarea-ana', ghost: true, commits: 0, branches: 0, last: D + 1000, sub: true, pushed: D + 1000 },
    { name: 'o/lejos', commits: 100, last: D, branches: 1, prs: 0, issues: 3, stars: 0, forks: 0, fresh: 0, release: { tag: null, commits: 100, partial: true }, sub: true, pushed: null },
  ];
  const late = (it) => (it.pushed ? it.pushed >= D : null);
  const { text, count } = repos(items, { late });
  assert.equal(count, 5);
  assert.deepEqual(text.split('\r\n'), [
    '\ufeffrepository,url,open_in_tab,last_commit,last_push,commits_loaded,branches,open_prs,open_prs_partial,open_issues,stars,forks,new_branches_7d,release_tag,unreleased_commits,unreleased_partial,after_deadline',
    "o/a,https://github.com/o/a,yes,2026-12-01T00:00:00.000Z,,120,4,2,yes,0,7,,1,'=v1,12,yes,",
    'o/b,,yes,,,,,,,,,,,,,,',
    'o/vacio,,yes,,,0,0,,,0,2,0,0,,,,',
    'curso/tarea-ana,,no,,2026-12-01T00:00:01.000Z,,,,,,,,,,,,yes',
    'o/lejos,,yes,2026-12-01T00:00:00.000Z,,100,1,0,no,3,0,0,0,,100,yes,',
    '',
  ]);
  assert.match(repos(items).text, /curso\/tarea-ana,.*,\r\n/, 'sin plazo no dice ni sí ni no');
});

test('los issues abiertos (ítem 330): una fila por issue, y lo que falta queda vacío', () => {
  const { text, count } = issues([
    { number: 9, title: '=1+1', author: 'ana', labels: ['bug', 'área: ui'], assignees: ['beto', 'cata'], milestone: 'v2', comments: 0, up: 12, created: D, updated: D + 1000, url: 'https://github.com/o/r/issues/9' },
    { number: 8, title: 'a medias', created: NaN },
  ]);
  assert.equal(count, 2);
  assert.deepEqual(text.split('\r\n'), [
    '\ufeffnumber,title,author,labels,assignees,milestone,comments,thumbs_up,created,updated,url',
    `9,'=1+1,ana,"bug, área: ui",beto cata,v2,0,12,2026-12-01T00:00:00.000Z,2026-12-01T00:00:01.000Z,https://github.com/o/r/issues/9`,
    '8,a medias,,,,,,,,,',
    '',
  ]);
});

test('los PRs abiertos: una fila por PR, del más viejo al más nuevo, con su estado, y lo que falta queda vacío', () => {
  const data = {
    ci: new Map([['fix', 'failure']]),
    pulls: new Map([
      [9, { number: 9, title: '=HYPERLINK("http://x")', head: 'fix', base: 'main', sameRepo: true, user: { login: 'ana' }, requested: ['beto', 'cata'], assignees: ['ana'], createdAt: D + 5000, size: { add: 12, del: 0, files: 2 }, url: 'https://github.com/o/r/pull/9' }],
      [7, { number: 7, title: 'uno, dos', head: '-x', base: 'main', sameRepo: false, user: { login: '@equipo' }, review: 'approved', ci: 'success', createdAt: D, url: null }],
      [8, { number: 8, title: 'a medias', head: 'wip', base: 'main', sameRepo: true, draft: true, user: null, createdAt: D + 1000 }],
    ]),
  };
  const { text, count } = pulls(data, { state: prState, checks: prChecks });
  assert.equal(count, 3);
  assert.deepEqual(text.split('\r\n'), [
    '\ufeffnumber,title,author,state,review,checks,created,branch,base,reviewers,assignees,additions,deletions,files,url',
    `7,"uno, dos",'@equipo,approved,approved,success,2026-12-01T00:00:00.000Z,'-x,main,,,,,,`,
    '8,a medias,,draft,,,2026-12-01T00:00:01.000Z,wip,main,,,,,,',
    `9,"'=HYPERLINK(""http://x"")",ana,failing,,failure,2026-12-01T00:00:05.000Z,fix,main,beto cata,ana,12,0,2,https://github.com/o/r/pull/9`,
    '',
  ]);
});

test('quienes contribuyeron en toda la historia, en CSV (ítem 359): el de más commits primero, por semanas, sin fórmulas', () => {
  const at = (d) => Date.parse(`${d}T00:00:00Z`);
  const list = [
    { login: '=mala()', total: 1, weeks: [[at('2020-01-05'), 1]] },
    { login: 'ana', total: 9, weeks: [[at('2019-12-29'), 4], [at('2024-03-03'), 5]] },
    { login: 'nadie', total: 0, weeks: [] },
  ];
  const { text, count } = people(list);
  assert.equal(count, 2);
  assert.equal(text, "\ufeffperson,commits,first_week,last_week,active_weeks\r\nana,9,2019-12-29,2024-03-03,2\r\n'=mala(),1,2020-01-05,2020-01-05,1\r\n");
  assert.equal(list[0].login, '=mala()', 'no reordena lo que recibe');
  assert.equal(people(null).count, 0);
});
