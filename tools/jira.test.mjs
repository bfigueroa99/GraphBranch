#!/usr/bin/env node
/* Pruebas de js/jira.js: las claves de Jira en los mensajes, los títulos y las ramas (ítem 244).

     node --test                      todas las pruebas (archivos *.test.mjs)
     node tools/jira.test.mjs         solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = (store) => {
  const ctx = vm.createContext({ window: { GB: store ? { U: { store } } : {} }, URL });
  vm.runInContext(readFileSync(join(root, 'js', 'jira.js'), 'utf8'), ctx, { filename: 'jira.js' });
  return ctx.window.GB.jira;
};
const jira = load();
const plain = (x) => JSON.parse(JSON.stringify(x));

test('encuentra las claves al principio, entre corchetes, varias y en el nombre de una rama', () => {
  assert.deepEqual(plain(jira.keys('ABC-123 arregla el login')), ['ABC-123']);
  assert.deepEqual(plain(jira.keys('[WEB-7] arregla el login')), ['WEB-7']);
  assert.deepEqual(plain(jira.keys('fix(api): PAY-12, PAY-13 y OPS_2-4 (ver PAY-12)')), ['PAY-12', 'PAY-13', 'OPS_2-4']);
  assert.deepEqual(plain(jira.keys('feature/ABC-42-login')), ['ABC-42']);
  assert.deepEqual(plain(jira.keys('bugfix-ABC-3-x')), ['ABC-3']);
  assert.deepEqual(plain(jira.keys('Merge pull request #3 from o/ABC-9')), ['ABC-9']);
  // varias fuentes a la vez, cada clave una vez
  assert.deepEqual(plain(jira.keys('ABC-1 uno', 'feature/ABC-1', 'título con XY-2')), ['ABC-1', 'XY-2']);
});

test('lo que no es una clave no se enlaza', () => {
  for (const s of ['UTF-8', 'ISO-8859-1', 'SHA-256', 'CVE-2024-1234', 'RFC-7231', 'UTC-3', 'abc-123', 'Abc-12', 'A-1', 'ABC-0', 'ABC-012', 'ABC-1.2', 'ABC-12x', 'xABC-12', '_ABC-3', 'ABCDEFGHIJK-1', 'a.ABC-1', 'ABC-1-2', 'ABC-12345678']) {
    assert.deepEqual(plain(jira.keys(s)), [], s);
  }
  assert.deepEqual(plain(jira.keys('UTF-8 en ABC-5')), ['ABC-5'], 'la que sí lo es, aunque haya otras que no');
});

test('el sitio se normaliza: https, sin usuario, sin consulta ni barra final; lo demás es null', () => {
  assert.equal(jira.site('https://equipo.atlassian.net/'), 'https://equipo.atlassian.net');
  assert.equal(jira.site('equipo.atlassian.net'), 'https://equipo.atlassian.net');
  assert.equal(jira.site(' https://jira.equipo.com/jira/ '), 'https://jira.equipo.com/jira');
  assert.equal(jira.site('https://equipo.atlassian.net/browse/ABC-1'.replace('/ABC-1', '')), 'https://equipo.atlassian.net');
  assert.equal(jira.site('https://equipo.atlassian.net/?x=1#y'), 'https://equipo.atlassian.net');
  for (const bad of ['', '   ', 'http://equipo.atlassian.net', 'javascript:alert(1)', 'https://user:pw@equipo.atlassian.net', 'https://localhost', 'ftp://x.io', 'https://', null, undefined]) {
    assert.equal(jira.site(bad), null, String(bad));
  }
});

test('otro rastreador (ítem 131): la dirección de una issue suya queda hasta su clave, y esa es la que cambia', () => {
  const linear = jira.site('https://linear.app/equipo/issue/ENG-12/arreglar-el-login?x=1#comment');
  assert.equal(linear, 'https://linear.app/equipo/issue/ENG-12');
  assert.equal(jira.site(linear), linear, 'lo guardado vuelve igual');
  assert.equal(jira.url(linear, 'WEB-7'), 'https://linear.app/equipo/issue/WEB-7');
  assert.equal(jira.tracker(linear), 'linear.app');
  assert.equal(jira.url(jira.site('equipo.youtrack.cloud/issue/ABC-1/titulo'), 'ABC-2'), 'https://equipo.youtrack.cloud/issue/ABC-2');
  // la de una issue de Jira es su sitio de siempre
  assert.equal(jira.site('https://equipo.atlassian.net/browse/ABC-1'), 'https://equipo.atlassian.net');
  assert.equal(jira.site('https://jira.equipo.com/jira/browse/ABC-1?focusedId=3'), 'https://jira.equipo.com/jira');
  assert.equal(jira.tracker('https://equipo.atlassian.net'), null);
  // una carpeta que no es una clave no se toma por una
  assert.equal(jira.site('https://x.io/abc-12/y'), 'https://x.io/abc-12/y');
  for (const bad of ['http://linear.app/e/issue/ENG-1', 'https://u:p@linear.app/e/issue/ENG-1']) assert.equal(jira.site(bad), null, bad);
});

test('html: las claves como enlaces al sitio y el resto escapado; sin sitio, nada cambia', () => {
  const where = 'https://equipo.atlassian.net';
  const out = jira.html('ABC-1 <b>y</b> "UTF-8" & [XY-22]', where, (k) => `Issue ${k}`);
  assert.equal(
    out,
    '<a class="jira-key" href="https://equipo.atlassian.net/browse/ABC-1" target="_blank" rel="noopener noreferrer" title="Issue ABC-1">ABC-1</a> &lt;b&gt;y&lt;/b&gt; &quot;UTF-8&quot; &amp; [<a class="jira-key" href="https://equipo.atlassian.net/browse/XY-22" target="_blank" rel="noopener noreferrer" title="Issue XY-22">XY-22</a>]',
  );
  assert.equal(jira.html('ABC-1 <b>', null), 'ABC-1 &lt;b&gt;');
  assert.equal(jira.html('sin claves', where), 'sin claves');
  assert.equal(jira.links(['ABC-1', 'ABC-2'], where), '<a class="jira-key" href="https://equipo.atlassian.net/browse/ABC-1" target="_blank" rel="noopener noreferrer" title="ABC-1">ABC-1</a> <a class="jira-key" href="https://equipo.atlassian.net/browse/ABC-2" target="_blank" rel="noopener noreferrer" title="ABC-2">ABC-2</a>');
  assert.equal(jira.links([], where), '');
  assert.equal(jira.links(['ABC-1'], null), '');
});

test('el sitio de cada repo se guarda aparte, y una dirección inválida lo borra', () => {
  const mem = new Map();
  const store = { get: (k, d) => (mem.has(k) ? mem.get(k) : d), set: (k, v) => (v == null ? mem.delete(k) : mem.set(k, v)) };
  const j = load(store);
  assert.equal(j.siteFor('o/r'), null);
  assert.equal(j.setSite('o/r', 'equipo.atlassian.net/'), 'https://equipo.atlassian.net');
  assert.equal(j.siteFor('o/r'), 'https://equipo.atlassian.net');
  assert.equal(j.siteFor('o/otro'), null, 'otro repo no lo ve');
  assert.equal(j.setSite('o/r', 'http://inseguro.io'), null);
  assert.equal(j.siteFor('o/r'), null);
  assert.equal(mem.size, 0, 'no queda nada guardado');
  // un valor guardado a mano que no es una dirección válida no se usa
  mem.set('jira:o/r', 'javascript:alert(1)');
  assert.equal(j.siteFor('o/r'), null);
});
