#!/usr/bin/env node
/* Pruebas de tools/i18n-add.mjs: textos nuevos en todos los idiomas de una vez, todo o nada, sobre una copia temporal.

     node --test                      todas las pruebas (archivos *.test.mjs)
     node tools/i18n-add.test.mjs     solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { aplicar } from './i18n-add.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const locales = join(root, 'js', 'locales');
const codigos = readdirSync(locales).map((f) => f.slice(0, -3));
const dict = (src) => {
  let d = null;
  vm.runInNewContext(src, { GB: { i18n: { define: (c, x) => (d = x) } } });
  return d;
};
const plano = (d) => JSON.parse(JSON.stringify(d)); // vienen de otro contexto de vm
const dos = { es: "GB.i18n.define('es', {\n  'a.uno': 'Uno',\n  'b.dos': { one: 'x', other: 'y' },\n});\n", en: "GB.i18n.define('en', {\n  /* nota */\n  'a.uno': 'One',\n  'b.dos': { one: 'x', other: 'y' },\n});\n" };

test('claves nuevas detrás del ancla y en su orden, y las que ya están cambian de texto en su lugar', () => {
  const r = aplicar(dos, { 'c.x': { es: "l'any \\ {n}\nfin", en: 'N' }, 'a.uno': { es: 'Un', en: 'A' }, 'c.y': { es: { other: '{n}', one: '1' }, en: { one: '1', other: '{n}' } } }, 'a.uno');
  assert.deepEqual(r.errores, []);
  assert.deepEqual([r.nuevas, r.cambiadas], [['c.x', 'c.y'], ['a.uno']]);
  assert.deepEqual(Object.keys(dict(r.archivos.es)), ['a.uno', 'c.x', 'c.y', 'b.dos']);
  assert.equal(dict(r.archivos.es)['c.x'], "l'any \\ {n}\nfin", 'comillas, barras y saltos quedan iguales');
  assert.match(r.archivos.es, /'c\.y': \{ one: '1', other: '\{n\}' \},\n/, 'las formas, en el orden de siempre');
  assert.equal(dict(r.archivos.en)['a.uno'], 'A');
  assert.match(r.archivos.en, /\/\* nota \*\//);
});

test('todo o nada: un idioma que falta o sobra, un valor roto, un ancla que no está o una clave a medias no escriben nada', () => {
  const malo = (textos, despues, re) => {
    const r = aplicar(dos, textos, despues);
    assert.equal(r.archivos, null);
    assert.match(r.errores.join('\n'), re);
  };
  malo({ 'c.x': { es: 'x' } }, 'a.uno', /faltan en/);
  malo({ 'c.x': { es: 'x', en: 'x', sr: 'x' } }, 'a.uno', /no son idiomas de la app: sr/);
  malo({ 'c.x': { es: ' ', en: 'x' } }, 'a.uno', /ni un texto .* en es/);
  malo({ 'c.x': { es: { one: 'x' }, en: 'x' } }, 'a.uno', /con "other" en es/);
  malo({ 'c.x': { es: { other: 'x', muchos: 'x' }, en: 'x' } }, 'a.uno', /formas plurales/);
  malo({ 'c.x': { es: 'x', en: 'x' } }, '', /--despues=/);
  malo({ 'c.x': { es: 'x', en: 'x' } }, 'z.z', /el ancla "z\.z" no está en es, en/);
  malo({ "c'x": { es: 'x', en: 'x' } }, 'a.uno', /no es una clave/);
  malo({}, 'a.uno', /ninguna clave/);
  malo({ 'c.x': 'texto' }, 'a.uno', /"c\.x": tiene que ser \{ "es"/);
  malo({ 'c.x': 5 }, 'a.uno', /"c\.x": tiene que ser/);
  const r = aplicar({ ...dos, en: dos.en.replace("  'a.uno': 'One',\n", '') }, { 'a.uno': { es: 'x', en: 'x' } }, 'b.dos');
  assert.match(r.errores.join(), /ya está en 1 de 2 idiomas/);
});

test('sobre los 40 idiomas de verdad: --verificar no toca nada, y sin él la clave queda en todos con lo demás igual', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gb-i18n-'));
  try {
    cpSync(locales, dir, { recursive: true });
    const json = join(dir, 'textos.json');
    writeFileSync(json, JSON.stringify({ 'prueba.x': Object.fromEntries(codigos.map((c) => [c, `x ${c} 'y'`])) }));
    const correr = (...mas) => spawnSync(process.execPath, [join(root, 'tools', 'i18n-add.mjs'), json, '--despues=pr.size', `--dir=${dir}`, ...mas], { encoding: 'utf8' });
    const igual = () => codigos.every((c) => readFileSync(join(dir, `${c}.js`), 'utf8') === readFileSync(join(locales, `${c}.js`), 'utf8'));
    assert.equal(correr('--verificar').status, 0);
    assert.ok(igual(), '--verificar escribió');
    const r = correr();
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /1 clave\(s\) nueva\(s\) y 0 cambiada\(s\) en 40 idiomas/);
    for (const c of codigos) {
      const antes = dict(readFileSync(join(locales, `${c}.js`), 'utf8'));
      const { 'prueba.x': x, ...resto } = dict(readFileSync(join(dir, `${c}.js`), 'utf8'));
      assert.equal(x, `x ${c} 'y'`);
      assert.equal(JSON.stringify(resto), JSON.stringify(antes), c);
    }
    assert.equal(correr('--otra').status, 1);
    // una entrada de varias líneas (los plurales largos de ar, he, ru…) es ancla y se cambia entera
    const largas = codigos.filter((c) => /\n {2}'mission\.merge': \{\n/.test(readFileSync(join(locales, `${c}.js`), 'utf8')));
    assert.ok(largas.length, 'ningún idioma escribe mission.merge en varias líneas: buscar otra clave');
    writeFileSync(json, JSON.stringify({ 'prueba.y': Object.fromEntries(codigos.map((c) => [c, 'y'])), 'mission.merge': Object.fromEntries(codigos.map((c) => [c, dict(readFileSync(join(locales, `${c}.js`), 'utf8'))['mission.merge']])) }));
    const m = spawnSync(process.execPath, [join(root, 'tools', 'i18n-add.mjs'), json, '--despues=mission.merge', `--dir=${dir}`], { encoding: 'utf8' });
    assert.equal(m.status, 0, m.stderr);
    for (const c of codigos) {
      const { 'prueba.x': x, 'prueba.y': y, ...resto } = dict(readFileSync(join(dir, `${c}.js`), 'utf8'));
      assert.equal(y, 'y', c);
      assert.deepEqual(plano(resto), plano(dict(readFileSync(join(locales, `${c}.js`), 'utf8'))), c);
    }
    // un parámetro que falta en un idioma lo dice el control de siempre, antes de escribir y también con --verificar
    const antes = codigos.map((c) => readFileSync(join(dir, `${c}.js`), 'utf8'));
    writeFileSync(json, JSON.stringify({ 'prueba.z': Object.fromEntries(codigos.map((c) => [c, c === 'fr' ? 'z' : 'z {x}'])) }));
    for (const mas of [['--verificar'], []]) {
      const z = correr(...mas);
      assert.equal(z.status, 1);
      assert.match(z.stderr, /fr: "prueba\.z": falta el parámetro \{x\}[\s\S]*No se escribió nada/);
    }
    assert.deepEqual(codigos.map((c) => readFileSync(join(dir, `${c}.js`), 'utf8')), antes);
    assert.match(spawnSync(process.execPath, [join(root, 'tools', 'i18n-add.mjs'), json, '--dir=/no/esta'], { encoding: 'utf8' }).stderr, /^no se pudo leer \/no\/esta/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
