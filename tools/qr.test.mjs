#!/usr/bin/env node
/* Pruebas del código QR de un enlace (ítem 311): js/qr.js contra matrices que dibujó otro programa (el paquete «qrcode» de Python).

     node --test                  todas las pruebas (archivos *.test.mjs)
     node tools/qr.test.mjs       solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'js', 'qr.js');
const ctx = { window: { GB: {} }, TextEncoder, URL };
vm.runInNewContext(readFileSync(file, 'utf8'), ctx);
const { badge, bare, matrix, onlyHere, pageFor, path } = ctx.window.GB.qr;
const rows = (m) => Array.from(m, (r) => Array.from(r, Number).join(''));

test('un código corto, módulo por módulo: con una «ñ», que ocupa dos bytes', () => {
  assert.deepEqual(rows(matrix('GraphBranch ñ', 2)), [
    '111111100111101111111',
    '100000100001101000001',
    '101110101111101011101',
    '101110101101001011101',
    '101110101000101011101',
    '100000101000101000001',
    '111111101010101111111',
    '000000001101100000000',
    '101111100110101111100',
    '001100011001000110111',
    '011010110100010000010',
    '011010000101010111111',
    '111001110000101100010',
    '000000001000111010100',
    '111111100011001001110',
    '100000101000110111101',
    '101110101010101101011',
    '101110101010000100100',
    '101110101010111000100',
    '100000100110110101100',
    '111111101000001110010',
  ]);
});

test('de la versión 1 a la 40, las ocho máscaras: la misma matriz que el otro programa', () => {
  const text = 'https://bfigueroa99.github.io/GraphBranch/?repo=' + 'abcdefghij'.repeat(240);
  // [letras, máscara, versión, sha256 de las filas]
  for (const [n, mask, version, sha] of [
    [14, 0, 1, '2ad6ae2fc7ec531e'],
    [15, 1, 2, '56eafbed4864a180'],
    [60, 2, 4, '031788c29097b418'],
    [122, 3, 7, 'fa29b704a4037e0e'],
    [140, 4, 8, 'c4f20cecf92aec55'],
    [213, 5, 10, '06f22f9208bbd003'],
    [300, 6, 13, 'ee914a3beacda3b9'],
    [412, 7, 15, '6e08ac36ed0da31d'],
    [560, 0, 18, 'e13d4ef8b50ac3f1'],
    [1000, 1, 26, '794f845b24f1d3df'],
    [1700, 2, 34, 'ce8bdf73cdae77e9'],
    [2331, 3, 40, 'a1a00ac2080b0c14'],
  ]) {
    const m = rows(matrix(text.slice(0, n), mask));
    assert.equal(m.length, version * 4 + 17, `la versión de ${n} letras`);
    assert.equal(createHash('sha256').update(m.join('\n')).digest('hex').slice(0, 16), sha, `${n} letras, máscara ${mask}`);
  }
});

test('sin máscara elige una de las ocho, siempre la misma, y lo que no cabe en ninguna versión da null', () => {
  const url = 'https://bfigueroa99.github.io/GraphBranch/?repo=facebook/react';
  assert.deepEqual(rows(matrix(url)), rows(matrix(url, 3)), 'la 3 es la que eligen los otros programas');
  assert.equal(matrix('a'.repeat(2332)), null);
  assert.equal(matrix('ñ'.repeat(1166)), null, 'cuenta bytes, no letras');
});

test('el trazo pinta justo los módulos oscuros, con el margen', () => {
  const m = matrix('https://x.io/?repo=o%2Fr');
  const back = Array.from({ length: m.length + 8 }, () => Array(m.length + 8).fill(0));
  for (const [, x, y, w] of path(m).matchAll(/M(\d+) (\d+)h(\d+)v1H\1z/g)) for (let i = 0; i < +w; i++) back[+y][+x + i]++;
  assert.deepEqual(back.slice(4, -4).map((r) => r.slice(4, -4).join('')), rows(m));
  assert.equal(back.flat().reduce((a, b) => a + b), Array.from(m, (r) => Array.from(r)).flat().filter(Boolean).length, 'nada en el margen ni dos veces');
});

test('una dirección que solo existe en este equipo no le sirve a un teléfono', () => {
  for (const u of ['http://localhost:4173/', 'http://app.localhost/', 'http://127.0.0.1:8080/', 'http://[::1]/', 'http://[::]/', 'http://[::ffff:127.0.0.1]/', 'http://localhost./', 'http://0.0.0.0/', 'file:///C:/gb/index.html', 'vscode-webview://abc/index.html']) assert.equal(onlyHere(u), true, u);
  for (const u of ['https://bfigueroa99.github.io/GraphBranch/', 'http://192.168.1.20:4173/', 'https://localhost.example.com/', 'http://[::ffff:10.0.0.1]/']) assert.equal(onlyHere(u), false, u);
});

test('la página que lleva el código: esta, la publicada si esta no sale del equipo, y ninguna si tampoco llegaría', () => {
  const web = 'https://bfigueroa99.github.io/GraphBranch/';
  const own = 'https://gb.acme.com/';
  const aqui = 'http://localhost:4173/';
  for (const [name, x, want] of [
    ['publicada en otra parte', { page: own }, own],
    ['con su servidor propio', { page: own, host: 'gitlab', server: 'https://git.acme.com' }, own],
    ['un Gerrit, desde una web', { page: own, host: 'gerrit' }, own],
    ['en localhost', { page: aqui }, web],
    ['en la app o en VS Code', { page: 'https://app.vscode-cdn.net/?t=clave', app: true }, web],
    ['la app con un servidor propio', { page: own, app: true, server: 'https://git.acme.com' }, null],
    ['localhost con un servidor propio', { page: aqui, server: 'https://git.acme.com' }, null],
    ['la app con un Gerrit', { page: own, app: true, host: 'gerrit' }, null],
    ['un servidor propio que solo está en este equipo', { page: own, host: 'forgejo', server: 'http://localhost:3000' }, null],
  ]) assert.equal(pageFor({ web, ...x }), want, name);
});

test('del servidor propio va solo la dirección: ni usuario, ni consulta, ni ancla', () => {
  assert.equal(bare('https://ana:clave@git.acme.com/git/?private_token=x#y'), 'https://git.acme.com/git');
  assert.equal(bare('https://git.acme.com'), 'https://git.acme.com');
});

test('la insignia para el README (ítem 364): Markdown con la imagen y el enlace, y una dirección rara no lo rompe', () => {
  assert.equal(badge('https://ana.github.io/graphbranch/?repo=o/r'), '[![GraphBranch](https://img.shields.io/badge/GraphBranch-6b5cff)](https://ana.github.io/graphbranch/?repo=o/r)');
  assert.ok(badge('https://x.org/a(b) c?repo=o/r').endsWith('](https://x.org/a%28b%29%20c?repo=o/r)'));
});
