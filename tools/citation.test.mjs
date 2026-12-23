#!/usr/bin/env node
/* Pruebas de cómo citar un repo (js/citation.js, ítem 326): el YAML que usan los CITATION.cff, la cita en BibTeX y lo hostil.

     node --test                    todas las pruebas (archivos *.test.mjs)
     node tools/citation.test.mjs   solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { parse, cite } = createRequire(import.meta.url)('../js/citation.js');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = { owner: 'octo', name: 'mi_repo', url: 'https://github.com/octo/mi_repo' };
const plain = (x) => JSON.parse(JSON.stringify(x));

const CFF = `# comentario
cff-version: 1.2.0
message: "If you use this software, please cite it as below."
authors:
  - family-names: Lisa
    given-names: Mona
    orcid: https://orcid.org/0000-0000-0000-0000 # el suyo
  - name: "R&D {Team}"
title: 'Bob''s 100% Tool'
abstract: >-
  Varias líneas
  con dos puntos: no son un campo
keywords:
- uno
- dos
version: 2.0.4
doi: 10.5281/zenodo.1234
date-released: 2017-12-18
url: "https://github.com/octo/mi_repo"
`;

test('un .cff como objetos: comillas, comentarios, bloques y listas a la altura de su clave', () => {
  const c = plain(parse(CFF));
  assert.deepEqual(c.authors, [{ 'family-names': 'Lisa', 'given-names': 'Mona', orcid: 'https://orcid.org/0000-0000-0000-0000' }, { name: 'R&D {Team}' }]);
  assert.equal(c.title, "Bob's 100% Tool");
  assert.equal(c.abstract, 'Varias líneas con dos puntos: no son un campo');
  assert.deepEqual(c.keywords, ['uno', 'dos']);
  assert.equal(plain(parse('title: una que\n  sigue abajo\nx: "a\n  b"\r\ny: "\\u00f1"\n')).title, 'una que sigue abajo');
  assert.equal(plain(parse('y: "\\u00f1 #1" # nota')).y, 'ñ #1');
});

test('la cita que sale del archivo, con lo que BibTeX interpreta escapado', () => {
  const { bib, own } = cite(CFF, repo, '2026-12-23');
  assert.equal(own, true);
  assert.equal(bib, `@software{Lisa_Bobs_100_Tool_2017,
  author = {Lisa, Mona and {R\\&D \\{Team\\}}},
  title = {{Bob's 100\\% Tool}},
  month = {12},
  year = {2017},
  version = {2.0.4},
  doi = {10.5281/zenodo.1234},
  url = {https://github.com/octo/mi_repo}
}
`);
});

test('con preferred-citation, la que el autor prefiere', () => {
  const { bib } = cite(`${CFF}preferred-citation:
  type: article
  authors:
  - family-names: Beethoven
    name-particle: van
    given-names: Ludwig
  title: "My awesome research"
  journal: "Journal Title"
  volume: 1
  issue: 2
  start: 1 # primera
  end: 10
  month: 9
  year: 2021
  doi: "10.0000/00000"
`, repo, '2026-12-23');
  assert.equal(bib, `@article{Beethoven_My_awesome_research_2021,
  author = {van Beethoven, Ludwig},
  title = {{My awesome research}},
  journal = {Journal Title},
  volume = {1},
  number = {2},
  pages = {1--10},
  month = {9},
  year = {2021},
  doi = {10.0000/00000}
}
`);
  assert.match(cite(`${CFF}preferred-citation:\n  type: article\n  title: sin autores\n`, repo, '').bib, /^@software\{Lisa_/, 'incompleta: la del programa');
});

test('sin archivo, o con uno que no se entiende, la cita sale del repo', () => {
  const de = `@software{octo_mirepo,\n  author = {{octo}},\n  title = {{mi\\_repo}},\n  url = {https://github.com/octo/mi_repo},\n  urldate = {2026-12-23}\n}\n`;
  for (const texto of [null, undefined, '', '# nada', 'title: sin autores', 'authors: [a, b]\ntitle: x', 'esto no es yaml', '- a\n- b', 'title: x\n   mal: y\n authors: z', 'a:\n'.repeat(9000), `${' '.repeat(3)}`]) assert.deepEqual(cite(texto, repo, '2026-12-23'), { bib: de, own: false }, String(texto).slice(0, 30));
});

test('lo hostil no rompe la cita ni cuelga la lectura', () => {
  const malo = 'authors:\n  - family-names: "}, note = {x"\n    given-names: "\\\\input{/etc/passwd}"\n__proto__: x\ntitle: "a} @article{b"\nurl: "javascript:alert(1)"\nrepository-code: "https://e.com/a}{b"\ndoi: "10.1/x},y={"\n';
  const { bib } = cite(malo, repo, '');
  assert.equal(bib.includes('javascript'), false);
  assert.equal(bib.includes('doi ='), false);
  assert.match(bib, /url = \{https:\/\/e\.com\/a%7D%7Bb\}/);
  let hondo = 0;
  for (const c of bib.replace(/\\[{}\\]/g, '')) {
    hondo += c === '{' ? 1 : c === '}' ? -1 : 0;
    assert.ok(hondo >= 0);
  }
  assert.equal(hondo, 0, 'las llaves cierran');
  const t = Date.now();
  let anidado = '';
  for (let n = 0; n < 2000; n++) anidado += `${' '.repeat(n)}a:\n`;
  for (const s of [anidado, `title: "${'\\'.repeat(200000)}`, `title: "${'a\n '.repeat(3000)}`, `title: "a\n${` ${'a'.repeat(60)}\n`.repeat(7800)}`, `title: '${"a''\n ".repeat(7000)}`, `a: [\n${']x\n'.repeat(7000)}`, `title: ${' '.repeat(200000)}x`, `${'- '.repeat(100000)}a: b`, `title:${' '.repeat(200000)}`]) cite(s, repo, '');
  assert.ok(Date.now() - t < 2000, `tardó ${Date.now() - t} ms`);
});

test('el YAML que otros programas escriben: `...` final, `--- # nota`, listas entre corchetes, escapes y notas en una lista', () => {
  const y = parse('--- # hecho a mano\ntitle: "Caf\\xe9 \\u00f1 \\U0001f600"\nkeywords: [\n  uno,\n  dos\n]\nversion:\t2.0\t# la última\nauthors:\n  - # la autora\n    name: Eva\nnota: "va\n  en dos"\n...\nsobra');
  assert.deepEqual(JSON.parse(JSON.stringify(y)), { title: 'Café ñ 😀', keywords: null, version: '2.0', authors: [{ name: 'Eva' }], nota: 'va en dos' });
});

test('los nombres con coma o con «and» no se parten, y un tipo o un mes raros no salen', () => {
  const { bib } = cite('title: T\nauthors:\n  - family-names: Doe and Roe\n    given-names: J\n  - family-names: "Doe, Jr"\npreferred-citation:\n  type: constructor\n  title: T\n  month: 99\n  authors:\n    - family-names: Doe and Roe\n      given-names: J\n    - family-names: "Doe, Jr"\n', repo, '');
  assert.match(bib, /^@misc\{/);
  assert.match(bib, /author = \{\{Doe and Roe\}, J and \{Doe, Jr\}\}/);
  assert.equal(bib.includes('month'), false);
});

test('la página y el service worker cargan js/citation.js', () => {
  assert.match(readFileSync(join(root, 'index.html'), 'utf8'), /<script src="js\/citation\.js">/);
  assert.match(readFileSync(join(root, 'sw.js'), 'utf8'), /'js\/citation\.js'/);
});
