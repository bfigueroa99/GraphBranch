#!/usr/bin/env node
/* La versión de Electron de la app de escritorio: fijada exacta, la misma en package.json y en package-lock.json, y
   nunca por debajo del piso de seguridad. El piso es la última estable contrastada en una auditoría de Seguridad
   (`npm view electron version` y sus notas en releases.electronjs.org): subir Electron es subir también el piso, y
   bajarlo (un conflicto de package-lock.json resuelto hacia el lado viejo, un `npm install` con otra versión) deja la
   app con fallos de Chromium que ya están arreglados.

     node --test                      todas las pruebas (archivos *.test.mjs)
     node tools/electron.test.mjs     solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const json = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'));

/* 45.8.2 (2026-12-17) trae Chromium 156.0.8078.159 (sus notas en releases.electronjs.org: «Updated Chromium to
   156.0.8078.159»); la 45.3.2 (2026-11-12, iteración 299) iba con Chromium 156.0.8078.100. Iteración 351. */
const PISO = '45.8.2';

const partes = (v) => v.split('.').map(Number);
const menor = (a, b) => {
  const [x, y] = [partes(a), partes(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i];
  return false;
};

test('Electron va fijado exacto y es el mismo en package.json y en package-lock.json', () => {
  const fijada = json('package.json').devDependencies.electron;
  assert.match(fijada, /^\d+\.\d+\.\d+$/, 'sin ^ ni ~: cada instalación tiene que traer el mismo Electron');
  const lock = json('package-lock.json');
  assert.equal(lock.packages[''].devDependencies.electron, fijada, 'la raíz de package-lock.json');
  assert.equal(lock.packages['node_modules/electron'].version, fijada, 'lo que instala npm ci');
  // el final y no la URL entera: con un registro espejo, npm escribe el suyo
  assert.ok(lock.packages['node_modules/electron'].resolved.endsWith(`/electron-${fijada}.tgz`), 'el paquete que baja npm ci');
});

test(`Electron no baja del piso de seguridad (${PISO})`, () => {
  const fijada = json('package.json').devDependencies.electron;
  assert.ok(!menor(fijada, PISO), `package.json fija Electron ${fijada}, por debajo del piso ${PISO}`);
});

test('la comparación de versiones mira mayor, menor y parche como números', () => {
  assert.equal(menor('45.2.3', '45.3.2'), true);
  assert.equal(menor('45.10.0', '45.9.9'), false);
  assert.equal(menor('46.0.0', '45.99.99'), false);
  assert.equal(menor('45.3.2', '45.3.2'), false);
  assert.equal(menor('44.11.3', '45.0.0'), true);
});

/* Las dependencias de desarrollo que arma el instalador (`npm run dist`) no vuelven por debajo de lo que dejó la
   auditoría de Seguridad de la iteración 331: `npm audit` daba 16 avisos (1 crítico, 2 altos) y con estas versiones da
   13 (ningún crítico; el alto que queda es `tar` 7, que electron-builder fija en ^7). Un `npm install` o un conflicto de
   package-lock.json resuelto hacia el lado viejo las haría bajar sin que nadie lo vea. Por paquete y por mayor, el piso:
   la primera versión sin el aviso o, si su arreglo pide otra mayor, la última de la suya. Se mira cada copia del
   paquete en package-lock.json, esté donde esté anidada. */
const PISOS_DESARROLLO = {
  'electron-builder': { 26: '26.18.0' },
  'cross-spawn': { 7: '7.1.1' },           // crítico <7.1.0; alto <7.1.1
  undici: { 6: '6.29.1', 7: '7.30.1' },     // altos: 4.0.0 - 6.29.0 (la de node-gyp) y 7.0.0 - 7.30.0 (la de @electron/get)
  'fast-uri': { 3: '3.1.9' },              // moderado: 3.0.0 - 3.1.8
  tar: { 7: '7.5.24' },                    // la última 7; el aviso alto sigue hasta la 8.0.2
};

test('las dependencias del instalador no bajan de lo que dejó la auditoría de Seguridad (iteración 331)', () => {
  const lock = json('package-lock.json');
  const fijada = json('package.json').devDependencies['electron-builder'];
  assert.match(fijada, /^\d+\.\d+\.\d+$/, 'electron-builder fijado exacto');
  assert.equal(lock.packages['node_modules/electron-builder']?.version, fijada, 'electron-builder: el mismo en package.json y en package-lock.json');
  const vistos = new Set();
  for (const [ruta, datos] of Object.entries(lock.packages)) {
    const nombre = ruta.slice(ruta.lastIndexOf('node_modules/') + 'node_modules/'.length);
    const pisos = PISOS_DESARROLLO[nombre];
    if (!ruta || !pisos || !datos.version) continue;
    vistos.add(nombre);
    const piso = pisos[partes(datos.version)[0]];
    assert.ok(piso, `package-lock.json trae ${nombre} ${datos.version} (${ruta}), una mayor sin piso: auditarla y sumarla aquí`);
    assert.ok(!menor(datos.version, piso), `package-lock.json trae ${nombre} ${datos.version} (${ruta}), por debajo de ${piso}`);
  }
  assert.ok(vistos.has('electron-builder'), 'package-lock.json no trae electron-builder');
});

test('todo lo que la página guarda como archivo se puede guardar en la app: su extensión está en la lista de electron/main.js', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const allowed = /\\\.\(([a-z\d|]+)\)\$\/\.test\(name\)/.exec(readFileSync(join(root, 'electron', 'main.js'), 'utf8'))?.[1].split('|') || [];
  assert.ok(allowed.includes('png'), 'no se encontró la lista de saveDownload');
  const used = new Set();
  for (const f of readdirSync(join(root, 'js')).filter((x) => x.endsWith('.js'))) {
    for (const m of readFileSync(join(root, 'js', f), 'utf8').matchAll(/fileName\([^\n]*?\bext: '([a-z\d]+)'|bitFile\('([a-z\d]+)'\)/g)) used.add(m[1] || m[2]);
  }
  for (const ext of ['png', ...[...readFileSync(join(root, 'js', 'snapshot.js'), 'utf8').matchAll(/\['video\/[^']+', '([a-z\d]+)'\]/g)].map((m) => m[1])]) used.add(ext); // el de por omisión y los del video
  assert.ok(used.has('webm') && used.size >= 9, [...used].join());
  assert.deepEqual([...used].filter((x) => !allowed.includes(x)), [], 'la app cancelaría esa descarga y la página diría que se guardó');
});
