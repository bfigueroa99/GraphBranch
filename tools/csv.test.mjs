#!/usr/bin/env node
/* Pruebas de los commits en CSV (js/csv.js, ítem 274): las celdas que una hoja de cálculo leería como fórmula, las
   comillas y los saltos, de qué rama es cada commit y el filtro por ruta.

     node --test               todas las pruebas (archivos *.test.mjs)
     node tools/csv.test.mjs   solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { cell, commits } = createRequire(import.meta.url)('../js/csv.js');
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
