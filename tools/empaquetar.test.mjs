#!/usr/bin/env node
/* Pruebas de tools/empaquetar.mjs (la copia empaquetada que se publica, GraphBranch#438): las piezas con datos fijos y
   la copia de verdad, servida y abierta en Chromium (la demo dibuja su grafo, sin errores de consola, sin pedir los
   archivos sueltos y con el service worker guardando el paquete).

     node --test                          todas las pruebas (archivos *.test.mjs)
     node tools/empaquetar.test.mjs       solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, existsSync, rmSync, mkdirSync, writeFileSync, symlinkSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { bundleScripts, joinScripts, minifyCss, minifyJs, packScripts, swWithBundle, build, BUNDLE } from './empaquetar.mjs';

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

test('minifyJs: sin comentarios ni sangría, con cadenas, plantillas y expresiones regulares intactas y la misma inserción de ;', () => {
  const src = `/* arriba */
'use strict';
// una línea
const a = 1 // sin ;
const b = a
++c
const s = "  // no  " + '/* tampoco */'
const t = \`  \${ { x: '}' }.x }  \${a + \`\${b}\`} \`
const r = /['"]\\/\\/[/]x/g.test(s) ? 1.5 / a / 2 : (a) / 2
const n = a + +b - -a
function f() { return /a b/.source }
/*! licencia */
x = a;
/re/.test('re')
`;
  const out = minifyJs(src);
  assert.equal(out, `'use strict';
const a=1
const b=a
++c
const s="  // no  "+'/* tampoco */'
const t=\`  \${{x:'}'}.x}  \${a+\`\${b}\`} \`
const r=/['"]\\/\\/[/]x/g.test(s)?1.5/a/2:(a)/2
const n=a+ +b- -a
function f(){return/a b/.source}
/*! licencia */
x=a;
/re/.test('re')
`);
  // corre igual que el original
  const run = (code) => {
    const ctx = vm.createContext({ c: 0 });
    vm.runInContext(code.replace("'use strict';", ''), ctx);
    return JSON.stringify([ctx.a, ctx.b, ctx.c, ctx.s, ctx.t, ctx.r, ctx.n, ctx.f(), ctx.x]);
  };
  assert.equal(run(out.replaceAll('const ', 'var ')), run(src.replaceAll('const ', 'var ')));
  // las líneas del original de cada línea de la salida, para el mapa de fuentes
  const lines = [];
  minifyJs(src, { lines });
  assert.deepEqual(lines, [2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
  assert.throws(() => minifyJs('const s = "sin cerrar\n'), /cadena sin cerrar/);
});

test('minifyJs sobre la app: cada archivo de js/ compila, y la lógica de la práctica de git da lo mismo minificada', () => {
  const walk = (d) => readdirSync(join(root, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith('.js') ? [join(d, e.name)] : []));
  for (const f of walk('js')) new vm.Script(minifyJs(readFileSync(join(root, f), 'utf8')), { filename: f });
  // el intérprete de git de la práctica (2400 líneas de lógica pura): los mismos comandos, la misma salida y el mismo repo
  const load = (code) => {
    const ctx = vm.createContext({ window: { GB: {} }, TextEncoder, TextDecoder, btoa, atob, Uint8Array });
    vm.runInContext(code, ctx);
    return ctx.window.GB.gitsim;
  };
  const code = readFileSync(join(root, 'js', 'gitsim.js'), 'utf8');
  const [A, B] = [load(code), load(minifyJs(code))];
  const NOW = Date.UTC(2026, 9, 13, 12);
  const lines = ['status', 'checkout -b feature', 'touch a.txt', 'add .', 'commit -m "uno"', 'checkout main', 'merge feature', 'log --oneline', 'rebase feature', 'reset --hard HEAD~1', 'reflog', 'stash', 'tag v1', 'help', 'undo', 'branch -m feature f2', 'cherry-pick f2', 'push', 'fetch', 'pull', 'bisect start HEAD HEAD~2', 'npm test', 'bisect bad', 'bisect log', 'bisect reset'];
  for (let i = 0; i < A.EXERCISES.length; i++) {
    const [ra, rb] = [A.start(i, NOW), B.start(i, NOW)];
    for (const l of lines) assert.equal(JSON.stringify(rb.run(l)), JSON.stringify(ra.run(l)), `ejercicio ${i + 1}: ${l}`);
    assert.equal(B.Repo.print(rb), A.Repo.print(ra));
    assert.equal(B.EXERCISES[i].done(rb), A.EXERCISES[i].done(ra));
  }
});

test('el mapa de fuentes lleva cada línea del paquete a su archivo y su línea', () => {
  const src = { 'js/a.js': '// uno\nvar a = 1\n\n/* dos */\nvar b = 2\n', 'vendor/v.js': 'var v=1;\nvar w=2;' };
  const { code, map } = packScripts(Object.keys(src), (f) => {
    if (!f.startsWith('js/')) return { code: src[f] };
    const lines = [];
    return { code: minifyJs(src[f], { lines }), lines, original: src[f] };
  });
  const m = JSON.parse(map);
  assert.deepEqual(m.sources, ['a.js', '../vendor/v.js']);
  assert.deepEqual(m.sourcesContent, [src['js/a.js'], src['vendor/v.js']]);
  // decodifica los segmentos (un número VLQ por campo, relativos al anterior)
  const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const dec = (seg) => {
    const out = [];
    let v = 0;
    let shift = 0;
    for (const ch of seg) {
      const d = B64.indexOf(ch);
      v += (d & 31) << shift;
      if (d & 32) shift += 5;
      else {
        out.push(v & 1 ? -(v >> 1) : v >> 1);
        v = 0;
        shift = 0;
      }
    }
    return out;
  };
  let srcIdx = 0;
  let line = 0;
  const where = m.mappings.split(';').map((seg) => {
    if (!seg) return null;
    const [, ds, dl] = dec(seg);
    srcIdx += ds;
    line += dl;
    return `${m.sources[srcIdx]}:${line + 1}`;
  });
  const out = code.split('\n');
  assert.equal(out[where.indexOf('a.js:2')], 'var a=1');
  assert.equal(out[where.indexOf('a.js:5')], 'var b=2');
  assert.equal(out[where.indexOf('../vendor/v.js:2')], 'var w=2;');
});

test('minifyJs: los bordes que encontró la revisión corren igual que el original', () => {
  const cases = [
    "var y='a b'; var r1; if (y) / b/.test(y) ? r1 = 1 : r1 = 2", // una regex tras la ) de un if
    'var r2 = /a/ instanceof RegExp', // una palabra tras una regex no se pega a sus banderas
    "var o={a:1}; var r3 = 'a' in o && /a/ in {'/a/':1}",
    'var b=5; var r4 = 3 < !--b', // a<!--b sería un comentario
    'var i=4; var r5 = i++ / 2\nvar r6 = r5 / 2', // una división tras un ++ de después
    'var añ=6, bb=2; var r7 = añ / bb', // un nombre que termina en una letra no ASCII
    "var r8 = 'a\\\r\n b'", // una \ al final de una línea CRLF, adentro de una cadena
    "var r9; for (var k=0;k<1;k++) /x/.test('x') && (r9 = 1)",
  ];
  const run = (code) => {
    const ctx = vm.createContext({});
    vm.runInContext(code, ctx);
    return JSON.stringify(Object.fromEntries(Object.entries(ctx).filter(([k]) => /^r\d/.test(k))));
  };
  for (const c of cases) assert.equal(run(minifyJs(c)), run(c), c);
});
