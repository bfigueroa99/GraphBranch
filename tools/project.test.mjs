#!/usr/bin/env node
/* Pruebas de js/project.js: el tablero de un GitHub Project (ítem 239) con un project fabricado.

     node --test                      todas las pruebas (archivos *.test.mjs)
     node tools/project.test.mjs      solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ctx = vm.createContext({ window: { GB: {} }, URL });
vm.runInContext(readFileSync(join(root, 'js', 'project.js'), 'utf8'), ctx, { filename: 'project.js' });
const { param, board, QUERY, PAGE } = ctx.window.GB.project;
const plain = (x) => JSON.parse(JSON.stringify(x));
const q = (v) => new URLSearchParams(v === undefined ? '' : { project: v });

test('?project=dueño/N: el dueño como un nombre de GitHub y N entero; también la URL del project', () => {
  assert.deepEqual(plain(param(q('acme/3'))), { owner: 'acme', number: 3 });
  assert.deepEqual(plain(param(q('  mi-org/12 '))), { owner: 'mi-org', number: 12 });
  assert.deepEqual(plain(param(q('https://github.com/orgs/acme/projects/7'))), { owner: 'acme', number: 7 });
  assert.deepEqual(plain(param(q('https://github.com/users/ana/projects/2'))), { owner: 'ana', number: 2 });
  for (const bad of [undefined, '', 'acme', 'acme/0', 'acme/x', '/3', '-acme/3', 'ac me/3', 'acme/3/4', 'a'.repeat(40) + '/1', 'acme/1234567890', 'http://github.com/orgs/acme/projects/7', 'https://evil.com/orgs/acme/projects/7'])
    assert.equal(param(q(bad)), null, String(bad));
  assert.equal(param(null), null);
});

test('la consulta: el dueño por repositoryOwner (persona u organización), Status, hasta 100 ítems y lo justo de cada uno', () => {
  assert.equal(PAGE, 100);
  assert.match(QUERY, /query\(\$login: String!, \$number: Int!\)/);
  assert.match(QUERY, /repositoryOwner\(login: \$login\)/);
  assert.match(QUERY, /\.\.\. on User \{ projectV2\(number: \$number\)/);
  assert.match(QUERY, /\.\.\. on Organization \{ projectV2\(number: \$number\)/);
  assert.match(QUERY, /items\(first: 100\)/);
  assert.match(QUERY, /fieldValueByName\(name: "Status"\)/);
  assert.match(QUERY, /headRefName/);
  assert.doesNotMatch(QUERY, /\bbody\b|assignees|author/, 'ni el texto ni las personas');
});

/** Un ítem como lo da GraphQL. */
const issue = (number, title, status, extra = {}) => ({ type: 'ISSUE', fieldValueByName: status == null ? null : { name: status, optionId: 'x' }, content: { __typename: 'Issue', number, title, url: `https://github.com/acme/orbita/issues/${number}`, state: 'OPEN', repository: { nameWithOwner: 'acme/orbita' }, body: 'el texto entero', ...extra } });
const pr = (number, head, status, extra = {}) => ({ type: 'PULL_REQUEST', fieldValueByName: status == null ? null : { name: status }, content: { __typename: 'PullRequest', number, title: `PR ${number}`, url: `https://github.com/acme/orbita/pull/${number}`, state: 'OPEN', isDraft: false, headRefName: head, repository: { nameWithOwner: 'acme/orbita' }, ...extra } });

function project(nodes, extra = {}) {
  return {
    title: 'Hoja de ruta',
    url: 'https://github.com/orgs/acme/projects/3',
    closed: false,
    field: { options: [{ id: 'a', name: 'Todo' }, { id: 'b', name: 'In progress' }, { id: 'c', name: 'Done' }, { id: 'd', name: 'Todo' }] },
    items: { totalCount: nodes.length, pageInfo: { hasNextPage: false }, nodes },
    ...extra,
  };
}

test('el tablero: columnas por Status en su orden, borradores, ítems sin permiso que solo se cuentan y los sin Status al final', () => {
  const b = plain(
    board(
      project([
        issue(1, 'Exportar a SVG', 'Todo'),
        { type: 'DRAFT_ISSUE', fieldValueByName: { name: 'Todo' }, content: { __typename: 'DraftIssue', title: '  Idea:\n  atajos ' } },
        pr(5, 'feat/zoom', 'In progress'),
        pr(6, 'feat/otro', 'In progress', { repository: { nameWithOwner: 'acme/otro' } }), // de otro repo: sin rama en este grafo
        pr(7, 'feat/fusionada', 'Done', { state: 'MERGED' }), // fusionado: su rama ya no se ofrece
        { type: 'REDACTED', fieldValueByName: null, content: null }, // el token no lo ve
        { type: 'ISSUE', fieldValueByName: { name: 'Done' }, content: null }, // sin contenido: igual que sin permiso
        issue(9, 'Sin estado', null),
        issue(10, 'Con un estado que ya no existe', 'Archivado'),
        null,
      ]),
      { repo: 'ACME/orbita' },
    ),
  );
  assert.equal(b.state, 'ok');
  assert.equal(b.title, 'Hoja de ruta');
  assert.equal(b.url, 'https://github.com/orgs/acme/projects/3');
  assert.deepEqual(b.columns.map((c) => [c.name, c.none, c.items.length]), [['Todo', false, 2], ['In progress', false, 2], ['Done', false, 1], ['', true, 2]], 'las opciones sin repetir, en su orden, y la columna sin estado al final');
  assert.equal(b.redacted, 2, 'los ítems sin permiso se cuentan, sin título');
  assert.equal(b.total, 10);
  assert.equal(b.more, false);
  assert.deepEqual(b.columns[0].items[1], { kind: 'draft', number: null, title: 'Idea: atajos', url: null, repo: '', branch: '', state: '', draft: false });
  assert.deepEqual(b.columns[1].items.map((i) => [i.number, i.branch, i.repo]), [[5, 'feat/zoom', 'acme/orbita'], [6, '', 'acme/otro']], 'la rama solo de un PR abierto de este repo');
  assert.equal(b.columns[2].items[0].branch, '');
  assert.equal(b.columns[2].items[0].state, 'merged');
  assert.ok(!JSON.stringify(b).includes('el texto entero'), 'nada del texto de un issue');
});

test('el tablero: un project sin campo Status deja todo sin estado; los títulos con HTML quedan como texto; URLs de afuera no; más de 100', () => {
  const b = plain(board(project([issue(1, '<img src=x onerror=alert(1)>', 'Todo', { url: 'javascript:alert(1)' }), pr(2, '../../etc', 'Todo', { url: 'https://evil.example/pull/2' }), issue(3, 'x'.repeat(400), 'Todo')], { field: null, items: { totalCount: 250, pageInfo: { hasNextPage: true }, nodes: [issue(1, '<img src=x onerror=alert(1)>', 'Todo', { url: 'javascript:alert(1)' }), pr(2, 'a..b', 'Todo', { url: 'https://evil.example/pull/2' }), issue(3, 'x'.repeat(400), 'Todo')] } }), { repo: 'acme/orbita' }));
  assert.deepEqual(b.columns.map((c) => [c.none, c.items.length]), [[true, 3]]);
  const [a, p, long] = b.columns[0].items;
  assert.equal(a.title, '<img src=x onerror=alert(1)>', 'como texto: la página lo escapa');
  assert.equal(a.url, null, 'javascript: no');
  assert.equal(p.url, null, 'otro servidor no');
  assert.equal(p.branch, '', 'un nombre de rama inválido no');
  assert.equal(long.title.length, 160);
  assert.deepEqual([b.total, b.more], [250, true]);
  // GitHub Enterprise: sus enlaces sí
  const e = plain(board(project([issue(4, 'e', 'Todo', { url: 'https://ghe.example.com/o/r/issues/4' })]), { repo: 'o/r', web: 'https://ghe.example.com' }));
  assert.equal(e.columns[0].items[0].url, 'https://ghe.example.com/o/r/issues/4');
  // sin ítems: las columnas vacías igual, como en GitHub
  const empty = plain(board(project([]), { repo: 'acme/orbita' }));
  assert.deepEqual(empty.columns.map((c) => c.items.length), [0, 0, 0]);
  assert.equal(board(null), null);
});
