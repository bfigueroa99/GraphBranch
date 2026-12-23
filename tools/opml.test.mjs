#!/usr/bin/env node
/* Pruebas de los releases en un lector de noticias (js/opml.js, ítem 316): la fuente de cada servicio, los repos que quedan afuera
   y un nombre hostil dentro del XML.

     node --test                todas las pruebas (archivos *.test.mjs)
     node tools/opml.test.mjs   solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { releases, feedOf } = createRequire(import.meta.url)('../js/opml.js');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const repo = (name, url, host, closed = false) => ({ name, url, host, private: closed });

test('la fuente de releases de cada servicio, y ninguna para un repo privado, sin cargar o de otro servicio', () => {
  assert.equal(feedOf(repo('o/r', 'https://github.com/o/r')), 'https://github.com/o/r/releases.atom');
  assert.equal(feedOf(repo('o/r', 'https://ghe.example.com/o/r', 'github')), 'https://ghe.example.com/o/r/releases.atom');
  assert.equal(feedOf(repo('g/s/r', 'https://gitlab.com/g/s/r', 'gitlab')), 'https://gitlab.com/g/s/r/-/releases.atom');
  assert.equal(feedOf(repo('o/r', 'https://codeberg.org/o/r', 'codeberg')), 'https://codeberg.org/o/r/releases.atom');
  assert.equal(feedOf(repo('o/r', 'https://git.example.com/o/r', 'forgejo')), 'https://git.example.com/o/r/releases.atom');
  for (const r of [repo('o/r', 'https://github.com/o/r', 'github', true), { name: 'o/r', url: 'https://github.com/o/r' }, repo('o/r', null), repo('o/r', 'https://bitbucket.org/o/r', 'bitbucket'), repo('x', 'https://x', '__proto__'), repo('o/r', 'javascript:alert(1)'), repo('o/r', 'https://ghp_x@github.com/o/r'), undefined]) assert.equal(feedOf(r), '');
});

test('el archivo: una fuente por repo sin repetir, cuántos quedaron afuera, y un nombre no puede salirse de su atributo', () => {
  const { text, count, left } = releases([repo('o/r', 'https://github.com/o/r'), repo('O/R', 'https://github.com/o/r'), repo('"/><outline text="\u0000&\ud800', 'https://gitlab.com/g/r', 'gitlab'), repo('p', 'https://github.com/o/p', 'github', true)], 'Mis <releases>');
  assert.deepEqual([count, left], [2, 1]);
  assert.equal(text.match(/<outline /g).length, 2);
  assert.ok(text.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n'));
  assert.ok(text.includes('<title>Mis &#60;releases&#62;</title>'));
  assert.ok(text.includes('xmlUrl="https://gitlab.com/g/r/-/releases.atom" htmlUrl="https://gitlab.com/g/r/-/releases"'));
  assert.ok(text.includes('text="&#34;/&#62;&#60;outline text=&#34; &#38;\ufffd"'), text);
  assert.deepEqual(releases([]).count, 0);
});

test('la página y el service worker cargan js/opml.js', () => {
  assert.match(readFileSync(join(root, 'index.html'), 'utf8'), /<script src="js\/opml\.js">/);
  assert.match(readFileSync(join(root, 'sw.js'), 'utf8'), /'js\/opml\.js'/);
});
