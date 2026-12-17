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
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const json = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'));

/* 45.3.2 (2026-11-12) trae Chromium 156.0.8078.100, el Extended Stable del 2026-11-11 con 72 arreglos de seguridad
   (4 críticos); la 45.2.3 iba con Chromium 156.0.8078.80. Iteración 299. */
const PISO = '45.3.2';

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
   package-lock.json resuelto hacia el lado viejo las haría bajar sin que nadie lo vea. Cada entrada: la ruta en
   package-lock.json y la primera versión sin el aviso. */
const PISOS_DESARROLLO = {
  'node_modules/electron-builder': '26.18.0',
  'node_modules/cross-spawn': '7.1.1',     // crítico: 7.0.0 - 7.1.0
  'node_modules/undici': '7.30.1',         // alto: 7.0.0 - 7.30.0 (la de @electron/get)
  'node_modules/node-gyp/node_modules/undici': '6.29.1', // alto: 4.0.0 - 6.29.0
  'node_modules/fast-uri': '3.1.9',        // moderado: 3.0.0 - 3.1.8
  'node_modules/tar': '7.5.24',            // la última 7; el aviso alto sigue hasta la 8.0.2
};

test('las dependencias del instalador no bajan de lo que dejó la auditoría de Seguridad (iteración 331)', () => {
  const lock = json('package-lock.json');
  assert.match(json('package.json').devDependencies['electron-builder'], /^\d+\.\d+\.\d+$/, 'electron-builder fijado exacto');
  for (const [ruta, piso] of Object.entries(PISOS_DESARROLLO)) {
    const v = lock.packages[ruta]?.version;
    if (!v) continue; // una que ya no se instala no tiene aviso que volver a traer
    assert.ok(!menor(v, piso), `package-lock.json trae ${ruta.replace(/^.*node_modules\//, '')} ${v}, por debajo de ${piso}`);
  }
});
