#!/usr/bin/env node
/* Pruebas de tools/empaquetar.mjs (la copia empaquetada que se publica, GraphBranch#438): las piezas con datos fijos y
   la copia de verdad, servida y abierta en Chromium (la demo dibuja su grafo, sin errores de consola, sin pedir los
   archivos sueltos y con el service worker guardando el paquete).

     node --test                          todas las pruebas (archivos *.test.mjs)
     node tools/empaquetar.test.mjs       solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, existsSync, rmSync, mkdirSync, writeFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { bundleScripts, joinScripts, minifyCss, swWithBundle, build, BUNDLE } from './empaquetar.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('bundleScripts: los scripts del <body>, en orden, quedan en uno; los del <head> y los que no son archivos, no', () => {
  const html = `<head>\n<script src="js/i18n.js"></script>\n</head>\n<body>\n<script type="application/ld+json">{}</script>\n<script src="vendor/d3.min.js"></script>\n<!-- un comentario -->\n<script src="js/util.js"></script>\n  <script src="js/app.js"></script>\n<script src="https://cdn.example/x.js"></script>\n</body>\n`;
  const { html: out, files } = bundleScripts(html);
  assert.deepEqual(files, ['vendor/d3.min.js', 'js/util.js', 'js/app.js']);
  assert.equal(out, `<head>\n<script src="js/i18n.js"></script>\n</head>\n<body>\n<script type="application/ld+json">{}</script>\n<script src="${BUNDLE}"></script>\n<!-- un comentario -->\n<script src="https://cdn.example/x.js"></script>\n</body>\n`);
  assert.throws(() => bundleScripts('<head></head><body></body>'), /ningún script/);
});

test('joinScripts: cada archivo entero y en orden; un comentario final o un use strict no pasan al siguiente', () => {
  const src = { 'a.js': "'use strict';\nvar a = 1 // sin punto y coma ni salto", 'b.js': 'var b = a + 1\n', 'c.js': 'this.c = b; c2 = 1;' };
  const js = joinScripts(Object.keys(src), (f) => src[f]);
  const ctx = vm.createContext({});
  vm.runInContext(js, ctx);
  assert.equal(ctx.c, 2);
  assert.equal(ctx.c2, 1, 'c.js sigue sin modo estricto: una asignación suelta crea la global, como antes');
  assert.ok(js.indexOf('a.js') < js.indexOf('b.js') && js.indexOf('b.js') < js.indexOf('c.js'));
});

test('minifyCss: sin comentarios ni espacios de sobra, con las cadenas, url() y los espacios que importan intactos', () => {
  const css = `/* arriba */\n.a  :hover ,\n.b > .c {\n  color : red ;\n  content: "  /* no */  ";\n  background: url( "x y.png" ) , url(data:image/svg+xml;utf8,<svg  a='1'/>);\n  width: calc(1px + 2px);\n}\n\n@media (min-width: 600px) {\n  .d{margin:0 auto}\n}\n.e/**/.f{}\n`;
  const out = minifyCss(css);
  assert.equal(out, `.a :hover,.b > .c{color : red;content: "  /* no */  ";background: url( "x y.png" ),url(data:image/svg+xml;utf8,<svg  a='1'/>);width: calc(1px + 2px)}@media (min-width: 600px){.d{margin:0 auto}}.e .f{}\n`);
  // un ; seguido de } adentro de una cadena no se toca, y url() con un paréntesis en su cadena queda entera
  assert.equal(minifyCss(`.x { content: ";}" ; }\n.y{background:url( "a)b.png" ) , "x  y"}`), `.x{content: ";}"}.y{background:url( "a)b.png" ),"x  y"}\n`);
  // la hoja de verdad: las mismas llaves, menos bytes, y lo que se lee igual
  const real = readFileSync(join(root, 'css', 'styles.css'), 'utf8');
  const small = minifyCss(real);
  const count = (s, ch) => s.split(ch).length - 1;
  assert.ok(small.length < real.length * 0.8, `${small.length} de ${real.length}`);
  for (const ch of ['{', '}', '"', "'"]) assert.equal(count(small, ch), count(real.replace(/\/\*[\s\S]*?\*\//g, ''), ch), ch);
});

test('swWithBundle: el service worker guarda el paquete en lugar de los archivos que juntó, y se niega si no coinciden', () => {
  const sw = `'use strict';\nconst FILES = [\n  'index.html', 'js/a.js', 'js/b.js',\n  'js/locales/es.js',\n];\nconst X = 1;\n`;
  const out = swWithBundle(sw, ['js/a.js', 'js/b.js']);
  assert.equal(out, `'use strict';\nconst FILES = [\n  '${BUNDLE}',\n  'index.html',\n  'js/locales/es.js',\n];\nconst X = 1;\n`);
  assert.throws(() => swWithBundle(sw, ['js/c.js']), /no guarda js\/c\.js/);
});

test('build: la copia de verdad abre la demo en Chromium con dos scripts, sin errores y sin los archivos sueltos', async () => {
  const base = mkdtempSync(join(tmpdir(), 'gb-empaquetar-'));
  const out = join(base, 'web');
  try {
    const r = build(out);
    assert.ok(r.files.length > 40, `${r.files.length} scripts`);
    assert.ok(!r.files.includes('js/i18n.js'), 'i18n.js queda en el <head>');
    for (const f of r.files) assert.equal(existsSync(join(out, f)), false, `${f} quedó suelto en la copia`);
    for (const f of ['js/i18n.js', 'js/sentry.js', 'js/locales/es.js', 'vendor/fonts.css', BUNDLE]) assert.ok(existsSync(join(out, f)), f);
    assert.equal(existsSync(join(out, 'README.md')), false, 'lo que no se publica no va');
    // cada archivo que el service worker guarda está en la copia
    const files = [...readFileSync(join(out, 'sw.js'), 'utf8').match(/const FILES = \[([\s\S]*?)\n\];/)[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
    for (const f of files) assert.ok(existsSync(join(out, f)), `sw.js guarda ${f}, que no está`);
    assert.throws(() => build(out), /no se pisa/);
    assert.throws(() => build(root), /no puede ser el repo/);
    assert.throws(() => build(join(root, 'js', 'x')), /no puede ser el repo/);
    // un enlace simbólico que lleva adentro de js/ tampoco
    const link = join(base, 'enlace');
    symlinkSync(join(root, 'js'), link);
    assert.throws(() => build(join(link, 'x')), /no puede ser el repo/);
    assert.equal(existsSync(join(root, 'js', 'x')), false);
    // un fallo a mitad no deja la carpeta a medias
    const broken = mkdtempSync(join(tmpdir(), 'gb-roto-'));
    mkdirSync(join(broken, 'js'), { recursive: true });
    writeFileSync(join(broken, 'index.html'), '<head></head><body></body>');
    for (const f of ['sw.js', 'manifest.webmanifest', 'LICENSE']) writeFileSync(join(broken, f), '');
    for (const d of ['icons', 'css', 'vendor']) mkdirSync(join(broken, d));
    writeFileSync(join(broken, 'css', 'styles.css'), '');
    writeFileSync(join(broken, 'js', 'a.js'), '');
    assert.throws(() => build(join(base, 'rota'), broken), /ningún script/);
    assert.equal(existsSync(join(base, 'rota')), false, 'sin carpeta a medias');
    rmSync(broken, { recursive: true, force: true });

    let chromium;
    try {
      ({ chromium } = await import('playwright'));
    } catch {
      ({ chromium } = await import('@playwright/test'));
    }
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain' };
    const asked = [];
    const server = createServer((req, res) => {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'index.html';
      asked.push(path);
      const file = join(out, path);
      if (!file.startsWith(out) || !existsSync(file)) return res.writeHead(404).end();
      res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(readFileSync(file));
    });
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.abort()); // nada sale de la máquina
      await page.goto(`http://127.0.0.1:${server.address().port}/index.html?lang=es`);
      await page.click('#demo-btn');
      await page.waitForSelector('#graph svg .node', { timeout: 20000, state: 'attached' });
      // el service worker se instala con la lista de la copia (un archivo que faltara lo haría fallar)
      const sw = await page.evaluate(async () => {
        const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error('el service worker no quedó listo en 15 s')), 15000))]);
        const keys = await (await caches.open('graphbranch')).keys();
        return { active: !!reg.active, cached: keys.map((k) => new URL(k.url).pathname.slice(1)) };
      });
      assert.ok(sw.active, 'el service worker quedó activo');
      assert.ok(sw.cached.includes(BUNDLE), 'guarda el paquete');
      assert.deepEqual(errors, []);
      const scripts = asked.filter((p) => p.endsWith('.js') && p !== 'sw.js' && !p.startsWith('js/locales/'));
      assert.deepEqual([...new Set(scripts)].sort(), [BUNDLE, 'js/i18n.js'].sort(), 'la página pide el paquete y i18n.js, no los sueltos');
      assert.equal(await page.evaluate(() => getComputedStyle(document.body).fontFamily.length > 0 && !!document.querySelector('.app')), true);
    } finally {
      await browser.close();
      server.close();
    }
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
