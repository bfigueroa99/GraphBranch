#!/usr/bin/env node
/* Pruebas de los hitos en el calendario (js/ics.js, ítem 293): un evento de todo el día por hito con fecha, los signos
   escapados, las líneas de 75 bytes y un título que intenta agregar otro evento.

     node --test               todas las pruebas (archivos *.test.mjs)
     node tools/ics.test.mjs   solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const { milestones } = createRequire(import.meta.url)('../js/ics.js');
const NOW = Date.UTC(2026, 11, 23, 9, 30, 15, 123);
const row = (number, title, due, url = null) => ({ number, title, due, url });
const unfold = (s) => s.replace(/\r\n /g, '').split('\r\n');

test('cada hito con fecha es un evento de todo el día, con su enlace; los sin fecha no van', () => {
  const { text, count } = milestones([row(2, 'v2.0', Date.UTC(2026, 11, 31, 8), 'https://github.com/o/r/milestone/2'), row(3, 'Algún día', null)], { repo: 'O/r', now: NOW, note: () => '3 de 4 cerrados (75 %)' });
  assert.equal(count, 1);
  assert.equal(
    text,
    ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//GraphBranch//GraphBranch//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT', 'UID:milestone-2-o%2Fr@graphbranch', 'DTSTAMP:20261223T093015Z', 'DTSTART;VALUE=DATE:20261231', 'DTEND;VALUE=DATE:20270101', 'SUMMARY:O/r: v2.0', 'DESCRIPTION:3 de 4 cerrados (75 %)', 'URL:https://github.com/o/r/milestone/2', 'TRANSP:TRANSPARENT', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n')
  );
  const later = milestones([row(2, 'v2.0 final', Date.UTC(2027, 0, 5))], { repo: 'o/r', now: NOW + 1e9 });
  assert.match(later.text, /UID:milestone-2-o%2Fr@graphbranch\r\n/, 'el mismo hito es el mismo evento');
});

test('un título no agrega eventos ni propiedades, y sus signos van escapados', () => {
  const { text } = milestones([row(1, 'a;b,c\\d\r\nEND:VEVENT\nBEGIN:VEVENT\u2028X:1', NOW, 'https://x.example/\r\nATTACH:mal')], { repo: 'o/r', now: NOW });
  const lines = unfold(text);
  assert.equal(lines.filter((l) => l === 'BEGIN:VEVENT').length, 1);
  assert.ok(lines.includes('SUMMARY:o/r: a\\;b\\,c\\\\d END:VEVENT BEGIN:VEVENT X:1'), lines.join('\n'));
  assert.ok(!/ATTACH|^X:/m.test(text), 'un enlace raro no va');
});

test('ninguna línea pasa de 75 bytes ni corta un carácter, y al unirlas vuelve el título entero', () => {
  const title = 'Lanzamiento de otoño 🚀 リリース'.repeat(8);
  const { text } = milestones([row(1, title, NOW)], { repo: 'o/r', now: NOW });
  for (const l of text.split('\r\n')) {
    assert.ok(Buffer.byteLength(l) <= 75, `${Buffer.byteLength(l)}: ${l}`);
    assert.ok(!/^ ?[\udc00-\udfff]|[\ud800-\udbff]$/.test(l), 'partió un emoji');
  }
  assert.ok(unfold(text).includes(`SUMMARY:o/r: ${title}`));
});

test('sin ningún hito con fecha el calendario va vacío, y una fecha imposible no lo rompe', () => {
  assert.equal(milestones([], { repo: 'o/r' }).count, 0);
  assert.equal(milestones([row(1, 'a', 8.64e15), row(2, 'b', NaN)], { repo: 'o/r' }).count, 0);
});

test('la app de escritorio guarda cada tipo de archivo que baja la página', () => {
  const allowed = /\.\(([a-z0-9|]+)\)\$\/\.test\(name\)/.exec(readFileSync(join(root, 'electron/main.js'), 'utf8'))[1].split('|');
  const app = ['js/app.js', 'js/snapshot.js'].map((f) => readFileSync(join(root, f), 'utf8')).join('\n');
  const used = new Set([...app.matchAll(/\bext(?:: | = )'([a-z0-9]+)'|bitFile\('([a-z0-9]+)'\)/g)].map((m) => m[1] || m[2]));
  assert.ok(['png', 'svg', 'csv', 'ics', 'md', 'json'].every((e) => used.has(e)), `la búsqueda encontró ${[...used]}`);
  for (const e of used) assert.ok(allowed.includes(e), `saveDownload (electron/main.js) cancela los .${e}`);
});
