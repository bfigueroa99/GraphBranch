#!/usr/bin/env node
/* Pruebas de la extensión de navegador con informes de errores (ítem 227): que tools/sentry-extension.mjs arma la copia sin
   tocar la del repo, qué manda su fondo y cuánto, con un chrome y un transporte falsos, y la copia cargada en Chromium con
   un fallo de verdad del botón. Ningún evento sale de la prueba.

     node --test                              todas las pruebas (archivos *.test.mjs)
     node tools/sentry-extension.test.mjs     solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';
import { build, filesFor, withReport, withWorker } from './sentry-extension.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = join(root, 'browser-extension');
const EXTRA = join(root, 'tools', 'extension-reports');
const KEY = '0123456789abcdef0123456789abcdef';
const DSN = `https://${KEY}@o12345.ingest.us.sentry.io/4507654321`;
const HOUR = 3600e3;
const carpeta = (t) => {
  const d = mkdtempSync(join(tmpdir(), 'gb-ext-'));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
};
/** Cada archivo de una carpeta con su sha256. */
const huella = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => `${join(e.parentPath, e.name).slice(dir.length)} ${createHash('sha256').update(readFileSync(join(e.parentPath, e.name))).digest('hex')}`).sort();

test('la copia: solo el permiso storage, su fondo, sus opciones y el DSN; la del repo queda igual byte por byte', (t) => {
  const antes = huella(BASE);
  const out = build(join(carpeta(t), 'ext'), { dsn: DSN });
  assert.deepEqual(huella(BASE), antes);
  const m = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
  const base = JSON.parse(readFileSync(join(BASE, 'manifest.json'), 'utf8'));
  assert.deepEqual(m.permissions, ['storage']);
  assert.equal(m.host_permissions, undefined);
  assert.deepEqual(m.content_scripts, base.content_scripts, 'los mismos sitios y archivos');
  // los dos fondos juntos: Chrome anterior a la 121 rechaza el paquete y Firefox anterior no lo arranca
  assert.equal(m.minimum_chrome_version, '121');
  assert.equal(m.browser_specific_settings.gecko.strict_min_version, '121.0');
  assert.equal(m.browser_specific_settings.gecko.id, base.browser_specific_settings.gecko.id);
  assert.deepEqual(m.browser_specific_settings.gecko.data_collection_permissions, { required: ['none'], optional: ['technicalAndInteraction'] });
  for (const f of [m.background.service_worker, ...m.background.scripts, m.options_ui.page, 'options.js', 'options.css']) assert.ok(existsSync(join(out, f)), f);
  const worker = readFileSync(join(out, 'worker.js'), 'utf8');
  assert.deepEqual([.../importScripts\(([^)]*)\)/.exec(worker)[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).concat('worker.js'), m.background.scripts, 'Chrome y Firefox cargan lo mismo');
  // el mismo código en las mismas líneas: así la línea de un informe es la del repo
  const [a, b] = [join(BASE, 'content.js'), join(out, 'content.js')].map((f) => readFileSync(f, 'utf8').split('\n'));
  assert.equal(a.length, b.length);
  assert.equal(a.filter((l, i) => l !== b[i]).length, 1);
  for (const code of ['en', 'es']) assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(out, '_locales', code, 'messages.json'), 'utf8'))), ['description', 'lang', 'reports', 'reportsHelp']);
});

test('no arma nada con un DSN malo, dentro de browser-extension/, en una carpeta con cosas o si content.js cambió de forma', (t) => {
  const d = carpeta(t);
  assert.throws(() => build(join(d, 'a'), { dsn: 'http://nada' }), /DSN/);
  assert.equal(existsSync(join(d, 'a')), false, 'ni la carpeta');
  assert.throws(() => build(BASE, { dsn: DSN }), /browser-extension/);
  assert.throws(() => build(join(BASE, 'x'), { dsn: DSN }), /browser-extension/);
  mkdirSync(join(d, 'b'));
  writeFileSync(join(d, 'b', 'mío.txt'), 'x');
  assert.throws(() => build(join(d, 'b'), { dsn: DSN }), /vacía/);
  assert.throws(() => withReport('function otra() {}'), /una sola vez/);
  assert.throws(() => withReport('function sync() {} function sync() {}'), /una sola vez/);
  const r = spawnSync(process.execPath, [join(root, 'tools', 'sentry-extension.mjs'), `--salida=${join(d, 'c')}`], { encoding: 'utf8', env: { ...process.env, SENTRY_DSN: DSN } });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!(r.stdout + r.stderr).includes(KEY), 'el DSN no se imprime');
  assert.equal(withWorker(JSON.parse(readFileSync(join(BASE, 'manifest.json'), 'utf8'))).options_ui.page, 'options.html');
});

/** El fondo de la copia, con un chrome falso. `disk` es chrome.storage: sobrevive a apagarlo (otro `fondo` con el mismo). */
function fondo({ disk = { reports: true }, status = 200, data = undefined, reloj = { now: 1e12 } } = {}) {
  const calls = [];
  const on = {};
  const files = filesFor({ dsn: DSN });
  class FakeDate extends Date {
    static now() {
      return reloj.now;
    }
  }
  const ctx = vm.createContext({
    URL, TextEncoder, crypto: globalThis.crypto, AbortSignal, Date: FakeDate,
    navigator: { platform: 'Linux x86_64', userAgent: 'Mozilla/5.0 (X11; Linux x86_64) NavegadorSecreto/9' },
    fetch: async (url, init) => (calls.push({ url, init, body: init.body }), { status, ok: status === 200 }),
    addEventListener: (type, fn) => (on[type] = fn),
    chrome: {
      runtime: { id: 'idpropio', onMessage: { addListener: (fn) => (on.message = fn) } },
      storage: { local: { get: async (k) => (k in disk ? { [k]: structuredClone(disk[k]) } : {}), set: async (o) => void Object.assign(disk, structuredClone(o)) } },
      permissions: { getAll: async () => ({ permissions: ['storage'], ...(data && { data_collection: data }) }) },
    },
  });
  ctx.self = ctx;
  for (const [f, src] of [['sentry.js', files['sentry.js']], ['repo.js', readFileSync(join(BASE, 'repo.js'), 'utf8')], ['config.js', files['config.js']], ['worker.js', readFileSync(join(EXTRA, 'worker.js'), 'utf8')]]) vm.runInContext(src, ctx, { filename: f });
  const quieto = () => new Promise((r) => setTimeout(r, 15));
  return {
    calls, disk, on, reloj,
    evento: (i = 0) => JSON.parse(calls[i].body.split('\n')[2]),
    async falla(over = {}, sender = {}) {
      on.message({ kind: 'error', type: 'TypeError', message: 'x is null', stack: 'TypeError: x is null\n    at draw (chrome-extension://idpropio/content.js:25:14)\n    at sync (chrome-extension://idpropio/content.js:16:40)', ...over }, { id: 'idpropio', url: 'https://github.com/ana-secreta/proyecto-x/pull/3?token=1', ...sender });
      await quieto();
    },
    quieto,
  };
}

test('apagado no manda nada; prendido, el error con su archivo y su línea, sin la página, el repo, el id ni el navegador', async () => {
  for (const disk of [{}, { reports: false }, { reports: 'sí' }]) {
    const f = fondo({ disk });
    await f.falla();
    assert.equal(f.calls.length, 0);
  }
  const f = fondo();
  await f.falla({ message: 'no se pudo leer proyecto-x de ana-secreta en https://github.com/ana-secreta/proyecto-x' });
  assert.equal(f.calls.length, 1);
  const { url, init, body } = f.calls[0];
  assert.match(url, /^https:\/\/o12345\.ingest\.us\.sentry\.io\/api\/4507654321\/envelope\/\?/);
  assert.equal(init.headers, undefined, 'sin cabeceras propias: Sentry lo acepta por CORS, sin permiso del host');
  assert.equal(init.credentials, 'omit');
  const ev = f.evento();
  assert.deepEqual(ev.exception.values[0].stacktrace.frames.map((x) => [x.filename, x.function, x.lineno]), [['app:///browser-extension/content.js', 'sync', 16], ['app:///browser-extension/content.js', 'draw', 25]]);
  assert.equal(ev.tags.process, 'extension');
  assert.equal(ev.contexts.runtime, undefined);
  assert.equal(ev.contexts.os.name, 'Linux');
  assert.match(ev.release, /^graphbranch-extension@\d/);
  for (const s of ['ana-secreta', 'proyecto-x', 'github.com', 'idpropio', 'NavegadorSecreto', 'pull/3']) assert.ok(!body.includes(s), `sale ${s}`);
});

test('la pila de Firefox, sin el identificador de la instalación', async () => {
  const f = fondo({ data: ['technicalAndInteraction'] });
  await f.falla({ stack: 'draw@moz-extension://11111111-2222-3333-4444-555555555555/content.js:25:14\nsync@moz-extension://11111111-2222-3333-4444-555555555555/content.js:16:40\n' });
  assert.equal(f.evento().exception.values[0].stacktrace.frames.at(-1).filename, 'app:///browser-extension/content.js');
  assert.ok(!f.calls[0].body.includes('11111111'));
});

test('en Firefox, sin el permiso de datos del navegador no manda aunque esté prendido', async () => {
  const f = fondo({ data: [] });
  await f.falla();
  assert.equal(f.calls.length, 0);
});

test('5 por hora y cada error una vez, también si el navegador apaga el fondo entre uno y otro', async () => {
  const disk = { reports: true };
  const reloj = { now: 1e12 };
  let total = 0;
  for (let i = 0; i < 8; i++) {
    const f = fondo({ disk, reloj }); // otro proceso: solo queda lo del disco
    await f.falla({ message: `fallo ${'abcdefgh'[i]}` });
    total += f.calls.length;
  }
  assert.equal(total, 5);
  reloj.now += HOUR;
  const f = fondo({ disk, reloj });
  await f.falla({ message: 'fallo a' });
  assert.equal(f.calls.length, 0, 'ese ya salió');
  await f.falla({ message: 'fallo nuevo' });
  assert.equal(f.calls.length, 1);
  // dos a la vez no se pisan la cuenta
  const g = fondo();
  await Promise.all([...'abcdefgh'].map((x) => g.falla({ message: `a la vez ${x}` })));
  await g.quieto();
  assert.equal(g.calls.length, 5);
});

test('un 429 para una hora y una clave rechazada, un día, también con otro proceso', async () => {
  for (const [status, espera] of [[429, HOUR], [403, 24 * HOUR]]) {
    const disk = { reports: true };
    const reloj = { now: 1e12 };
    await fondo({ disk, reloj, status }).falla();
    reloj.now += espera - 1;
    const f = fondo({ disk, reloj });
    await f.falla({ message: 'otro' });
    assert.equal(f.calls.length, 0, String(status));
    reloj.now += 1;
    await f.falla({ message: 'otro' });
    assert.equal(f.calls.length, 1, String(status));
  }
});

test('un error que no llegó a Sentry (un 503) se vuelve a intentar si se repite', async () => {
  const disk = { reports: true };
  await fondo({ disk, status: 503 }).falla();
  const f = fondo({ disk });
  await f.falla();
  await f.falla();
  assert.equal(f.calls.length, 1, 'y una vez llegado, no sale otra');
});

test('solo escucha a la propia extensión, y manda también los errores de su fondo', async () => {
  const f = fondo();
  await f.falla({}, { id: 'otra' });
  await f.falla({ kind: 'main' });
  assert.equal(f.calls.length, 0);
  f.on.unhandledrejection({ reason: new TypeError('sin red') });
  await f.quieto();
  assert.equal(f.evento().exception.values[0].type, 'TypeError');
});

test('si el aviso al fondo falla (la extensión se actualizó con la página abierta), el botón se comporta como siempre', () => {
  const src = withReport("(function () { function sync() { if (falla) throw new RangeError('uno'); ok++; } sync(); })();");
  for (const sendMessage of [() => { throw new Error('Extension context invalidated.'); }, () => Promise.reject(new Error('no hay nadie')), () => undefined]) {
    const ctx = vm.createContext({ falla: true, ok: 0, chrome: { runtime: { sendMessage } } });
    assert.throws(() => vm.runInContext(src, ctx), /uno/, 'el error sigue su camino');
    ctx.falla = false;
    vm.runInContext(src, ctx);
    assert.equal(ctx.ok, 1);
  }
});

test('la copia cargada en Chromium: apagada no manda; prendida en sus opciones, un fallo del botón sale con su línea', async (t) => {
  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch {
    try {
      ({ chromium } = await import('@playwright/test'));
    } catch {
      return t.skip('sin Playwright');
    }
  }
  const d = carpeta(t);
  const out = build(join(d, 'ext'), { dsn: DSN });
  const ctx = await chromium.launchPersistentContext(join(d, 'perfil'), { channel: 'chromium', args: [`--disable-extensions-except=${out}`, `--load-extension=${out}`] }).catch((e) => e);
  if (ctx instanceof Error) return t.skip(`sin Chromium con extensiones: ${ctx.message.split('\n')[0]}`);
  try {
    // un <a> de SVG con el id del botón: su href es de solo lectura, y sync() falla de verdad al cambiarlo
    await ctx.route('https://github.com/**', (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><title>x</title>${r.request().url().includes('roto') ? '<svg><a id="graphbranch-open"></a></svg>' : ''}` }));
    const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker', { timeout: 15000 }));
    await sw.evaluate(() => {
      self.enviados = [];
      self.fetch = async (url, init) => (self.enviados.push(init.body), new Response('{}'));
    });
    const page = await ctx.newPage();
    await page.goto('https://github.com/ana/sano');
    await page.waitForSelector('#graphbranch-open');
    await page.goto('https://github.com/ana/roto');
    await page.waitForTimeout(400);
    assert.equal(await sw.evaluate(() => self.enviados.length), 0, 'apagado');
    const id = new URL(sw.url()).host;
    const opts = await ctx.newPage();
    await opts.goto(`chrome-extension://${id}/options.html`);
    assert.equal(await opts.isChecked('#reports'), false);
    assert.ok((await opts.textContent('#help')).length > 80, 'la ayuda tiene su texto');
    await opts.getByRole('checkbox').check();
    await opts.waitForFunction(() => chrome.storage.local.get('reports').then((x) => x.reports === true));
    await page.goto('https://github.com/ana/roto');
    let bodies = [];
    for (let i = 0; i < 50 && !bodies.length; i++) {
      await page.waitForTimeout(100);
      bodies = await sw.evaluate(() => self.enviados);
    }
    assert.equal(bodies.length, 1);
    const ex = JSON.parse(bodies[0].split('\n')[2]).exception.values[0];
    const last = ex.stacktrace.frames.at(-1);
    assert.equal(ex.type, 'TypeError');
    assert.equal(last.filename, 'app:///browser-extension/content.js');
    assert.match(readFileSync(join(BASE, 'content.js'), 'utf8').split('\n')[last.lineno - 1], /old\.href = url/, 'la línea es la del archivo del repo');
    assert.ok(!bodies[0].includes('roto') && !bodies[0].includes(id));
  } finally {
    await ctx.close();
  }
});
