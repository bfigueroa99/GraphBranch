#!/usr/bin/env node
/* Prueba de humo: abre la app en un Chromium sin ventana, en modo demo, recorre lo principal
   y falla si algo lanza un error.

     node tools/smoke.mjs            escenarios básicos (unos 30 s)
     node tools/smoke.mjs --langs    además abre la app en los 40 idiomas, en pantalla de celular
     node tools/smoke.mjs --solo GitLab --solo Celular   solo las secciones cuyo título contiene ese texto
     node tools/smoke.mjs --seccion Bitbucket            solo la sección con ese título exacto (la puerta)
     node tools/smoke.mjs --secciones                    los títulos de las secciones (o, con --solo o --seccion, los
                                                         de las que correrían), sin abrir el navegador

   Errores (salida distinta de 0): un error de JavaScript o de consola, una consulta a
   api.github.com durante la demo (no debería hacer ninguna), un paso que no llega a su
   estado esperado o una página más ancha que la pantalla del celular.

   Necesita Playwright con Chromium: `npm i -g playwright && npx playwright install chromium`
   (o el del proyecto, tras `npm ci`). PLAYWRIGHT_CHROMIUM_PATH elige otro Chromium, como en las e2e.
   Los scripts de CDN vienen de internet; detrás de un proxy, Chromium toma el del entorno
   (HTTPS_PROXY y NO_PROXY), así el servidor local no pasa por él. */
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { apply as withSentryDsn } from './sentry-web.mjs';
import { conTarjeta } from './tarjeta.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const allLangs = process.argv.includes('--langs');
const listar = process.argv.includes('--secciones');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', // el anfitrión de prueba (e2e/anfitrion.js) importa el GitHub simulado
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

/** Servidor estático mínimo: la app no necesita nada más. */
function serve() {
  const server = http.createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
    const file = join(root, path || 'index.html');
    if (!file.startsWith(root + sep) && file !== root) return res.writeHead(403).end();
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

async function loadPlaywright() {
  try {
    return await import('playwright');
  } catch {
    /* no está en el proyecto: se busca la instalación global */
  }
  try {
    const globalRoot = execSync('npm root -g', { encoding: 'utf8' }).trim();
    return createRequire(join(globalRoot, 'noop.js'))('playwright');
  } catch {
    console.error('Falta Playwright: npm i -g playwright && npx playwright install chromium');
    process.exit(2);
  }
}

// Topes de espera: las esperas a un estado vuelven en cuanto se cumple, así que un tope holgado no
// cuesta nada con el equipo libre y evita las fallas intermitentes con el equipo cargado.
const T = (ms) => ms * 3;

const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const server = await serve();
const base = `http://127.0.0.1:${server.address().port}`;
const { chromium } = listar ? {} : await loadPlaywright();
const browser = listar ? null : await chromium.launch({
  // como en las pruebas e2e: otro Chromium que el de esta versión de Playwright
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
  // WebGL por software, para que la vista 3D también se pruebe sin GPU
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

/* La demo siembra su azar con la hora: un fallo que dependía de lo que la demo publicó no se podía repetir. Aquí
   todas las cargas de una corrida comparten su semilla, que cambia en cada una y sale al empezar:
   `GB_SMOKE_SEED=<número>` la repite. */
const semilla = /^\d+$/.test(process.env.GB_SMOKE_SEED || '') ? Number(process.env.GB_SMOKE_SEED) : Date.now() % 100000;
if (!listar) console.log(`Demo con la semilla ${semilla} (GB_SMOKE_SEED=${semilla} la repite)`);

let failures = 0;
const fail = (msg, paso = msg) => {
  failures++;
  if (!conFallos.has(actual)) conFallos.set(actual, []);
  conFallos.get(actual).push(paso);
  console.log(`  ✗ ${msg}`);
};

/* Secciones: cada bloque de primer nivel («if (seccion('Título'))») abre su propio contexto y no depende de
   los demás, así que se puede correr suelto. `--solo <texto>` (se puede repetir) corre solo las secciones cuyo
   título contiene ese texto, y `--seccion <título>`, la de ese título exacto («Bitbucket» y no también
   «Bitbucket propio con token»): la puerta (tools/check.mjs) repite así la sección de un paso que falló una vez,
   en lugar del smoke entero (10 minutos), y quien arregla un paso intermitente lo prueba en segundos. Al
   terminar con fallos, cada sección que tuvo alguno sale en una línea «§ Título», y debajo, cada paso que
   falló en ella, en una línea «· nombre del paso» (sin su error, que ya salió en su «✗»). */
const valores = (flag) => process.argv.flatMap((a, i, v) => (a === flag && v[i + 1] ? [v[i + 1]] : []));
const solo = valores('--solo');
const exactas = valores('--seccion');
const pedidas = solo.length + exactas.length;
const corridas = [];
const conFallos = new Map();
let actual = '';
function seccion(titulo) {
  if (pedidas && !solo.some((t) => titulo.includes(t)) && !exactas.includes(titulo)) return false;
  sinContextos();
  corridas.push(titulo);
  console.log(titulo);
  if (listar) return false; // --secciones solo dice cuáles correrían
  actual = titulo;
  return true;
}

/* Cada sección cierra los contextos que abrió. Uno que queda vivo, aunque sea sin páginas, mantiene el service
   worker de la app en un proceso más de Chromium hasta el final del smoke (en la iteración 275, el del paso de
   group:g de GitLab: 7 de los 11 minutos, ~200 MB), y con el equipo cargado una sección posterior se quedaba sin
   recursos para pedir sus archivos (`net::ERR_INSUFFICIENT_RESOURCES`, iteración 236). Al entrar
   en la sección siguiente, y al terminar, lo que siga abierto es un fallo de la sección que lo dejó, y se cierra. */
function sinContextos() {
  if (!browser || !actual) return;
  const vivos = browser.contexts();
  if (!vivos.length) return;
  fail(`la sección «${actual}» dejó ${vivos.length} contexto(s) del navegador sin cerrar (${vivos.reduce((n, c) => n + c.pages().length, 0)} página(s))`, 'cierra sus contextos del navegador');
  for (const c of vivos) c.close().catch(() => {});
}

/** Abre una pestaña que anota todo error y aísla la app de lo que no es suyo. */
async function openPage({ software = false, ...contextOptions } = {}) {
  const context = await browser.newContext({ reducedMotion: 'no-preference', ...contextOptions });
  await context.addInitScript((n) => { window.__gbDemoSeed = n; }, semilla);
  // el Chromium de las pruebas dibuja WebGL con el procesador, y así la app baja el 3D a `low` (js/quality.js): aquí dice
  // que tiene una tarjeta (tools/tarjeta.mjs), para probar el 3D entero; `software: true` lo deja como es
  if (!software) await context.addInitScript(conTarjeta);
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(`excepción: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && page.errors.push(`consola: ${m.text()}${m.location().url ? ` (${m.location().url})` : ''}`));
  // la demo no debe consultar GitHub; las fuentes y avatares se sirven vacíos para no depender de la red
  await page.route('https://api.github.com/**', (r) => {
    page.errors.push(`la demo consultó ${r.request().url()}`);
    return r.abort();
  });
  await page.route('https://fonts.googleapis.com/**', (r) => r.fulfill({ contentType: 'text/css', body: '' }));
  await page.route('https://avatars.githubusercontent.com/**', (r) => r.fulfill({ contentType: 'image/png', body: PNG_1PX }));
  // OpenSSF Scorecard (ítem 218): abrir la salud de un repo público de GitHub simulado lo consulta; se responde un
  // análisis sin comprobaciones para no salir a la red, y cada consulta queda anotada (la demo no debe hacer ninguna)
  page.scorecard = [];
  await page.route('https://api.scorecard.dev/**', (r) => {
    page.scorecard.push({ url: r.request().url(), auth: r.request().headers().authorization || '', referer: r.request().headers().referer || '' });
    return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ date: new Date().toISOString(), score: 7, checks: [] }) });
  });
  return page;
}

/** Abre con teclado la ficha de una rama vigente y a la vista, y devuelve el selector que se pidió dentro de ella.
    Elegir `heads[3]` a ciegas fallaba con la demo viva: una etiqueta puede estar fuera de la vista (`display: none`)
    o saliendo (`.exit`), y entonces el foco no llega y Enter no abre su ficha. Se lleva el grafo al último commit
    (End) para que haya etiquetas, y se prueban las primeras 6 a la vista, salvo la rama por defecto. */
/** Las puntas de rama del 2D, buscadas de nuevo justo antes de usar cada una: el 2D repinta sus etiquetas (un cambio de
    idioma, un dato nuevo de la demo) y un `ElementHandle` tomado antes queda suelto, y `focus` falla con «Element is not
    attached to the DOM» (pendiente 1 de Deuda: «vista de un PR…», iteraciones 325 y 339). `sel` elige las puntas;
    `fn(h)` recibe cada una recién buscada por su rama y devuelve algo para cortar, o nada para seguir. */
async function cadaPunta(page, sel, fn) {
  const names = await page.$$eval(sel, (hs) => hs.map((h) => h.__name));
  const buscar = (n) => page.evaluateHandle(([s, name]) => [...document.querySelectorAll(s)].find((h) => h.__name === name) || null, [sel, n]);
  for (const name of names) {
    for (let intento = 0; intento < 2; intento++) {
      const h = (await buscar(name)).asElement();
      if (!h) break; // la rama ya no tiene punta (se fusionó)
      try {
        const r = await fn(h, name);
        if (r) return r;
        break;
      } catch (e) {
        if (intento || !/not attached to the DOM/.test(e.message)) throw e; // se repintó entre buscarla y usarla: otra vez
      }
    }
  }
  return null;
}

async function openBranchTip(page, inner) {
  await page.focus('#graph');
  await page.keyboard.press('End');
  await page.waitForFunction(() => [...document.querySelectorAll('#graph svg .head[role=button]:not(.exit)')].some((h) => getComputedStyle(h).display !== 'none'), null, { timeout: T(3000) });
  let probadas = 0;
  const found = await cadaPunta(page, '#graph svg .head[role=button]:not(.exit)', async (h) => {
    if (probadas >= 6 || !(await h.isVisible())) return null;
    if (await h.evaluate((n) => n.classList.contains('default'))) return null; // la rama por defecto no se oculta
    probadas++;
    await h.focus();
    await page.keyboard.press('Enter');
    const tip = await page.waitForSelector(`#graph .tip:not([hidden]) ${inner}`, { timeout: T(1000) }).catch(() => null);
    if (!tip) await page.keyboard.press('Escape');
    return tip;
  });
  if (found) return found;
  throw new Error(`ninguna de las primeras 6 ramas a la vista abrió su ficha con ${inner}`);
}

/** Corre `fn` con la demo en pausa y la deja como estaba, también si falla: un paso que compara lo que
    ve antes y después (ramas, etiquetas, la región viva) no puede depender de que la demo no publique a
    mitad, y bajo carga en la nube la demo publica a mitad (pendiente 1 de Mantenimiento). */
async function quieta(page, fn) {
  const pressed = () => page.evaluate(() => document.querySelector('#pause-btn').getAttribute('aria-pressed') === 'true');
  const toggle = () => page.evaluate(() => document.querySelector('#pause-btn').click());
  const was = await pressed();
  if (!was) await toggle();
  try {
    await fn();
  } finally {
    // si la página ya no responde, el error que cuenta es el del paso
    try { if (!page.isClosed() && (await pressed()) !== was) await toggle(); } catch {}
  }
}

/** Como `quieta`, pero con algún PR abierto en la demo (la cifra de PRs de la barra de cifras): pasados unos minutos la
    demo viva fusiona los que tenía y pasa ratos sin ninguno hasta que abre otro, y un paso que mira un PR (su ficha, su
    chip en la vista de texto) fallaba entonces con «ninguna ficha de rama con PR…» o `{"named":0,…}` (pendiente 1). Medido
    en la iteración 317 con la demo viva 8 min: 17 de 95 muestras sin ninguno, la primera a los 255 s y tramos de hasta
    50 s; dejada sin ninguno, volvió a abrir uno a los 10, 41 y 56 s (actúa cada unos 5 s, y una de cada diez veces abre
    un PR), y una vez pasó 120 s sin abrirlo: el tope, T(120000), son 6 min. Espera a que haya uno, la pausa y lo vuelve
    a mirar ya en pausa (pudo fusionarse justo antes). */
async function quietaConPr(page, fn) {
  const open = () => page.evaluate(() => Number(document.querySelector('#st-prs')?.textContent) > 0);
  const deadline = Date.now() + T(120000);
  while (Date.now() < deadline) {
    const ok = await page.waitForFunction(() => Number(document.querySelector('#st-prs')?.textContent) > 0, null, { timeout: Math.max(1000, deadline - Date.now()), polling: 250 }).then(() => true, () => false);
    if (!ok) break;
    let ran = false;
    await quieta(page, async () => {
      if (!(await open())) return;
      ran = true;
      await fn();
    });
    if (ran) return;
  }
  throw new Error(`la demo no tuvo ningún PR abierto en ${Math.round(T(120000) / 1000)} s`);
}

/** Las acciones secundarias de la barra viven en el menú «Más» (pedido GraphBranch#435): se abre, como lo haría una
    persona, si la acción está dentro y no se ve. `clickMas` abre el menú y hace clic en la acción. */
async function abrirMas(page) {
  if (await page.evaluate(() => !document.querySelector('#more-menu').open)) await page.click('#more-btn');
}
async function clickMas(page, sel) {
  if (await page.evaluate((s) => !!document.querySelector(s)?.closest('#more-menu'), sel)) await abrirMas(page);
  await page.click(sel);
}

/** `allow`: errores de consola que el paso provoca a propósito (por ejemplo, un 404 de la API simulada). */
async function step(page, name, fn, { allow = null } = {}) {
  const before = page.errors.length;
  const errs = [];
  try {
    await fn();
  } catch (e) {
    errs.push(e.message.split('\n')[0] + blocker(e.message));
  }
  // la excepción de la app explica mejor que el timeout
  errs.unshift(...page.errors.slice(before).filter((e) => !allow?.test(e)));
  if (errs.length) {
    fail(`${name}: ${errs.join(' | ')}`, name);
    await reset(page);
  } else console.log(`  ✓ ${name}`);
}

/** De un `click` vencido, Playwright cuenta en las líneas de su registro qué tapaba el objetivo: la
    última va al fallo, que si no dice solo «Timeout 30000ms exceeded». */
function blocker(msg) {
  const tapa = msg.split('\n').filter((l) => /intercepts pointer events/.test(l)).pop();
  return tapa ? ` (${tapa.trim().replace(/^- /, '')})` : '';
}

/** Un paso que falla a medias deja abierto lo que abrió (un diálogo modal, la búsqueda, una ficha) y
    tapa los botones del siguiente: cada `click` de ahí en más vence a los 30 s y el fallo se encadena.
    Se cierra todo para que el siguiente paso falle, si falla, por lo suyo. */
async function reset(page) {
  if (page.isClosed()) return;
  try {
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close()));
  } catch {}
}

const loaded = (page) => page.waitForSelector('#overlay', { state: 'hidden', timeout: T(20000) });

/** Guarda la vista con el botón de la cámara y revisa el archivo: un PNG con las proporciones de la
    vista (más la franja de abajo) y con dibujo, no un lienzo vacío. Con `dots`, además, en el centro
    de cada uno de esos elementos (los commits de la 2D) la imagen tiene su color. Devuelve cuántos
    colores distintos tiene. */
async function snapshot(page, sel, { minColors = 100, dots = null } = {}) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: T(15000) }), page.click('#snap-btn')]);
  const name = dl.suggestedFilename();
  if (!/^graphbranch-demo-\d{4}-\d\d-\d\d-\d{4}\.png$/.test(name)) throw new Error(`nombre inesperado: ${name}`);
  const note = await page.textContent('#snap-note');
  if (!note.includes(name)) throw new Error(`el aviso dice "${note}"`);
  const png = readFileSync(await dl.path());
  if (png.toString('latin1', 1, 4) !== 'PNG') throw new Error('no es un PNG');
  const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  const res = await page.evaluate(
    async ({ b64, sel, dots }) => {
      const wrap = document.querySelector(sel);
      const r = wrap.getBoundingClientRect();
      const img = new Image();
      img.src = 'data:image/png;base64,' + b64;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(img, 0, 0);
      // colores distintos (con 5 bits por canal) sin contar la franja de abajo
      const d = x.getImageData(0, 0, c.width, Math.round(c.height * 0.9)).data;
      const seen = new Set();
      for (let i = 0; i < d.length; i += 4) seen.add(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3));
      const k = img.width / Math.round(r.width);
      const off = [];
      let checked = 0;
      for (const dot of dots ? wrap.querySelectorAll(dots) : []) {
        const b = dot.getBoundingClientRect();
        const [cx, cy] = [b.left + b.width / 2, b.top + b.height / 2];
        // solo los que se ven enteros y lejos de los bordes (la leyenda y el minimapa los tapan)
        if (b.width < 6 || cx < r.left + r.width * 0.3 || cx > r.right - 10 || cy < r.top + 30 || cy > r.bottom - 90) continue;
        if (document.elementFromPoint(cx, cy)?.closest('.node') !== dot.closest('.node')) continue;
        const want = getComputedStyle(dot).fill.match(/\d+/g).slice(0, 3).map(Number);
        const got = x.getImageData(Math.round((cx - r.left) * k), Math.round((cy - r.top) * k), 1, 1).data;
        checked++;
        if (want.some((v, i) => Math.abs(v - got[i]) > 24)) off.push(`${want} en lugar de ${[...got].slice(0, 3)}`);
      }
      return { box: { w: Math.round(r.width), h: Math.round(r.height) + GB.snapshot.CAPTION }, colors: seen.size, checked, off };
    },
    { b64: png.toString('base64'), sel, dots },
  );
  const { box, colors } = res;
  if (w < box.w || Math.abs(w / h - box.w / box.h) > 0.01) throw new Error(`mide ${w}×${h} y la vista ${box.w}×${box.h}`);
  if (colors < minColors) throw new Error(`la imagen casi no tiene dibujo: ${colors} colores`);
  if (dots && res.checked < 3) throw new Error(`solo ${res.checked} commits a la vista para comparar`);
  if (res.off.length) throw new Error(`commits de otro color en la imagen: ${res.off.slice(0, 3).join('; ')}`);
  return colors;
}

/** Revisa un video que guardó la página: un WebM (o MP4) que se reproduce, de la medida de la vista
    más la franja de abajo, con dibujo, que dice cuánto dura y que dura lo que debe. La app no lo
    puede abrir (su CSP no deja reproducir nada): se abre en una pestaña en blanco del mismo navegador. */
async function videoFile(page, dl, sel, { minSeconds, maxSeconds }) {
  const name = dl.suggestedFilename();
  if (!/^graphbranch-demo-replay-\d{4}-\d\d-\d\d-\d{4}\.(webm|mp4)$/.test(name)) throw new Error(`nombre inesperado: ${name}`);
  const note = await page.textContent('#snap-note');
  if (!note.includes(name)) throw new Error(`el aviso dice "${note}"`);
  const file = readFileSync(await dl.path());
  const webm = name.endsWith('.webm');
  // la firma de EBML (el contenedor de WebM) o la caja ftyp de MP4
  if (webm ? file.readUInt32BE(0) !== 0x1a45dfa3 : file.toString('latin1', 4, 8) !== 'ftyp') throw new Error('el archivo no es un video');
  const box = await page.evaluate((sel) => {
    const r = document.querySelector(sel).getBoundingClientRect();
    return { w: Math.round(r.width) & ~1, h: Math.round(r.height + GB.snapshot.CAPTION) & ~1 };
  }, sel);
  const probe = await page.context().newPage();
  let v;
  try {
    v = await probe.evaluate(
      async ({ b64, type }) => {
        const video = document.createElement('video');
        video.muted = true;
        video.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type }));
        const once = (ev) =>
          new Promise((ok, ko) => {
            video.addEventListener(ev, ok, { once: true });
            video.addEventListener('error', () => ko(new Error('el navegador no lo pudo abrir')), { once: true });
            setTimeout(() => ko(new Error(`no llegó ${ev}`)), 10000);
          });
        await once('loadedmetadata');
        // MediaRecorder no la anota: la agrega snapshot.js, y sin ella no se sabría hasta el final
        const seconds = video.duration;
        if (!isFinite(seconds)) throw new Error('el video no dice cuánto dura');
        const c = document.createElement('canvas');
        c.width = video.videoWidth;
        c.height = video.videoHeight;
        const x = c.getContext('2d', { willReadFrequently: true });
        // colores distintos (con 5 bits por canal, sin la franja de abajo) en varios puntos del video;
        // cada cuadro se lee cuando ya está decodificado, no apenas termina de buscarlo
        const samples = [];
        for (const at of [0.25, 0.5, 0.75]) {
          video.currentTime = seconds * at;
          await once('seeked');
          for (let i = 0; i < 40 && video.readyState < 2; i++) await new Promise((ok) => setTimeout(ok, 50));
          x.drawImage(video, 0, 0);
          const d = x.getImageData(0, 0, c.width, Math.round(c.height * 0.9)).data;
          const seen = new Set();
          for (let i = 0; i < d.length; i += 4) seen.add(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3));
          samples.push(seen.size);
        }
        return { seconds, w: c.width, h: c.height, samples };
      },
      { b64: file.toString('base64'), type: webm ? 'video/webm' : 'video/mp4' },
    );
  } finally {
    await probe.close();
  }
  if (v.w !== box.w || v.h !== box.h) throw new Error(`mide ${v.w}×${v.h} y la vista ${box.w}×${box.h}`);
  // en la mitad de los puntos, al menos: si falla, los tres dicen si es un tramo vacío o un cuadro suelto
  if (v.samples.filter((n) => n >= 100).length < 2) throw new Error(`el video casi no tiene dibujo: ${v.samples.join(', ')} colores al 25, 50 y 75 %`);
  if (!(v.seconds >= minSeconds && v.seconds <= maxSeconds)) throw new Error(`dura ${v.seconds.toFixed(1)} s y no entre ${minSeconds} y ${maxSeconds}`);
  return v;
}
// contra clientWidth y no innerWidth: en el celular emulado (isMobile) la vista crece hasta el contenido,
// así que innerWidth se estiraba con el desborde y la resta daba siempre 0 (con 520 px de barra en una
// pantalla de 390: scrollWidth 532, innerWidth 532, clientWidth 390)
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/* ---------- escritorio ---------- */

if (seccion('Escritorio (1280×800)'))
{
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  let has3d = false;

  await step(page, 'carga la demo', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    has3d = (await page.locator('#graph3d canvas').count()) > 0 && (await page.locator('#graph3d').isVisible());
    if (!has3d) console.log('    (sin WebGL: la app abrió la vista 2D)');
  });

  if (has3d) {
    await step(page, 'el 3D arranca con un solo contexto WebGL y sin rehacer su búfer por el mismo tamaño', async () => {
      // crear un contexto y reasignar el búfer (canvas.width) cuestan en el arranque: la prueba de
      // Graph3D.supported le pasa el suyo al renderer, y resize() solo toca el búfer si cambió el tamaño
      const p = await openPage({ viewport: { width: 1280, height: 800 } });
      try {
        await p.addInitScript(() => {
          const w = (window.__gl = { contexts: 0, same: 0 });
          const get = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function (type, ...a) {
            const c = get.call(this, type, ...a);
            if (c && /webgl/.test(type) && !this.__gl) w.contexts += this.__gl = 1;
            return c;
          };
          // three asigna width y después height; asignar el mismo tamaño también rehace y borra el búfer
          const wd = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'width');
          const hd = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'height');
          Object.defineProperty(HTMLCanvasElement.prototype, 'width', { ...wd, set(v) { if (this.__gl) this.__was = [wd.get.call(this), hd.get.call(this)]; wd.set.call(this, v); } });
          Object.defineProperty(HTMLCanvasElement.prototype, 'height', {
            ...hd,
            set(v) {
              if (this.__was && this.__was[0] === wd.get.call(this) && this.__was[1] === v) w.same++;
              this.__was = null;
              hd.set.call(this, v);
            },
          });
        });
        await p.goto(`${base}/index.html?lang=es`);
        await loaded(p);
        await p.waitForTimeout(500); // el primer aviso del ResizeObserver llega después de la carga
        const gl = await p.evaluate(() => window.__gl);
        if (gl.contexts !== 1) throw new Error(`${gl.contexts} contextos WebGL al arrancar (se espera 1)`);
        if (gl.same) throw new Error(`el búfer del 3D se rehízo ${gl.same} vez/veces con el mismo tamaño al arrancar`);
      } finally {
        await p.context().close();
      }
    });
  }

  await step(page, 'llega actividad al panel', async () => {
    await page.waitForSelector('#feed > li', { timeout: T(30000) });
  });

  await step(page, 'el estado no se anuncia cada segundo', async () => {
    // lo que cambie dentro de una región viva lo lee el lector de pantalla
    const changes = await page.evaluate(
      () =>
        new Promise((ok) => {
          let n = 0;
          const mo = new MutationObserver((list) => (n += list.length));
          for (const r of document.querySelectorAll('#status[aria-live], #status [aria-live]'))
            mo.observe(r, { subtree: true, childList: true, characterData: true });
          setTimeout(() => (mo.disconnect(), ok(n)), 3500);
        }),
    );
    if (changes > 1) throw new Error(`la región viva del estado cambió ${changes} veces en 3,5 s`);
  });

  await step(page, 'los avisos se retienen con el foco y se anuncian una sola vez', async () => {
    // el foco va a un aviso recién llegado, en la misma vuelta de la página en que entra. Antes se tomaba el primero del
    // DOM, que es el más viejo, y se le daba el foco una ida y vuelta de Playwright después: si ya había vivido sus 6 s,
    // se cerraba igual (iteración 306: con 6,3, 6,7 y 6,8 s de edad al recibir el foco, en la rama y en `dev`)
    const t = (
      await page.evaluateHandle(
        (ms) =>
          new Promise((ok) => {
            const box = document.querySelector('#toasts');
            const done = (el) => (mo.disconnect(), clearTimeout(late), el?.querySelector('.toast-main').focus(), ok(el || null));
            const mo = new MutationObserver((list) => {
              for (const m of list) for (const n of m.addedNodes) if (n.classList?.contains('toast')) return done(n);
            });
            mo.observe(box, { childList: true });
            const late = setTimeout(() => done(null), ms);
          }),
        T(30000),
      )
    ).asElement();
    if (!t) throw new Error('no llegó ningún aviso en 30 s');
    // regiones vivas anidadas: algunos lectores anuncian dos veces cada aviso
    const nested = await page.evaluate(() =>
      document.querySelector('#toasts')?.hasAttribute('aria-live')
        ? document.querySelectorAll('#toasts [role=status], #toasts [role=alert], #toasts [aria-live]').length
        : 0,
    );
    const held = await t.evaluate((el) => el.contains(document.activeElement) && el.classList.contains('paused'));
    await page.waitForTimeout(7000); // un aviso común dura 6 s: con el foco, tiene que seguir ahí después
    const kept = await t.evaluate((el) => el.isConnected && !el.classList.contains('leaving'));
    await page.evaluate(() => document.activeElement?.blur());
    if (nested) throw new Error(`${nested} avisos son regiones vivas dentro de otra`);
    if (!held) throw new Error('el aviso con el foco no se detuvo');
    if (!kept) throw new Error('el aviso con el foco se cerró solo');
  });

  await step(page, 'vista 2D', async () => {
    await page.click('#view-2d');
    // los nodos existen antes de ser «visibles» (entran con animación y, bajo carga, tardan): se espera el estado
    await page.waitForSelector('#graph svg .node', { timeout: T(10000), state: 'attached' });
    await page.waitForFunction(() => !document.querySelector('#graph').hidden && document.querySelector('#view-2d').getAttribute('aria-pressed') === 'true', null, { timeout: T(10000) });
    if (await page.locator('#graph3d').isVisible()) throw new Error('la vista 3D sigue visible');
  });

  await step(page, 'tags y despliegues: banderín en el commit con tag y placa en el de cada entorno', async () => {
    await page.waitForSelector('#graph svg .node .tag-flag', { timeout: T(10000), state: 'attached' });
    await page.waitForSelector('#graph svg .node .env-plate', { timeout: T(10000), state: 'attached' });
    const texts = await page.$$eval('#graph svg .tag-text, #graph svg .env-plate text', (els) => els.map((e) => e.textContent));
    if (!texts.some((x) => /^v1\.\d/.test(x))) throw new Error(`ningún banderín con el nombre del tag: ${texts}`);
    if (!texts.some((x) => /production|staging/.test(x))) throw new Error(`ninguna placa con el nombre del entorno: ${texts}`);
  });

  await step(page, 'guarda la vista 2D como imagen, con cada commit en su lugar y de su color', async () => {
    // en pausa nada se mueve entre la imagen y la comparación
    await page.click('#pause-btn');
    await page.waitForTimeout(1200);
    try {
      await snapshot(page, '#graph', { dots: '.node:not(.merge) .dot' });
    } finally {
      await page.click('#pause-btn');
    }
  });

  await step(page, 'guarda el grafo 2D en SVG: abierto solo, fuera de la app, tiene cada commit en su lugar y de su color, sin nada de afuera', async () => {
    await page.click('#pause-btn');
    await page.waitForTimeout(1200);
    const fuera = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    try {
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: T(15000) }), page.click('#svg-btn')]);
      const name = dl.suggestedFilename();
      if (!/^graphbranch-demo-\d{4}-\d\d-\d\d-\d{4}\.svg$/.test(name)) throw new Error(`nombre inesperado: ${name}`);
      if (!(await page.textContent('#snap-note')).includes(name)) throw new Error('no avisa que lo guardó');
      const text = readFileSync(await dl.path(), 'utf8');
      const raro = text.match(/<(?:script|image|use|style|a|foreignObject)\b|\s(?:href|class|style|on\w+)="|url\(|var\(/);
      if (raro) throw new Error(`el archivo trae «${raro[0]}»`);
      const color = [...text.matchAll(/\s(?:fill|stroke)="([^"]*)"/g)].find((m) => !/^(none|#[0-9a-f]{6})$/.test(m[1]));
      if (color) throw new Error(`el archivo trae un color sin resolver: ${color[1]}`);
      const dots = await page.evaluate(() => {
        const r = document.querySelector('#graph svg.graph-svg').getBoundingClientRect();
        return [...document.querySelectorAll('#graph .node:not(.merge) .dot')]
          .map((d) => ({ b: d.getBoundingClientRect(), fill: getComputedStyle(d).fill }))
          .map(({ b, fill }) => ({ x: b.left + b.width / 2 - r.left, y: b.top + b.height / 2 - r.top, fill }))
          .filter((d) => d.x > r.width * 0.3 && d.x < r.width - 10 && d.y > 30 && d.y < r.height - 10);
      });
      if (dots.length < 5) throw new Error(`solo ${dots.length} commits a la vista para comparar`);
      const p = await fuera.newPage();
      const pedidos = [];
      p.on('request', (r) => r.url().startsWith('data:') || pedidos.push(r.url()));
      await p.goto('data:image/svg+xml;base64,' + Buffer.from(text).toString('base64'));
      const mal = await p.evaluate((list) => list.filter((d) => !document.elementsFromPoint(d.x, d.y).some((e) => e.localName === 'circle' && getComputedStyle(e).fill === d.fill)), dots);
      if (mal.length) throw new Error(`${mal.length} de ${dots.length} commits no están en su lugar o con su color: ${JSON.stringify(mal[0])}`);
      if (pedidos.length) throw new Error(`el archivo pide ${pedidos[0]}`);
      // un mensaje con HTML y caracteres de control sale como texto, y el archivo sigue siendo XML
      const sucio = await page.evaluate(() => {
        const svg = document.querySelector('#graph svg.graph-svg');
        const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        t.setAttribute('y', '20');
        t.textContent = '<script>x</script>&\u0001"';
        svg.append(t);
        const doc = new DOMParser().parseFromString(GB.snapshot.toSvg(svg, { caption: '<b>\u0002' }), 'image/svg+xml');
        t.remove();
        // a media animación el navegador da los colores en oklab(), y una línea que se dibuja lleva un guion sobre su largo
        const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        p.setAttribute('d', 'M0 0H50');
        p.setAttribute('pathLength', '1');
        p.setAttribute('style', 'stroke:oklab(0.945072 -0.00591829 -0.014662);stroke-dasharray:1;stroke-dashoffset:0.4;stroke-width:3px;opacity:1');
        svg.append(p);
        const medio = GB.snapshot.toSvg(svg).match(/<path[^>]*d="M0 0H50"[^>]*>/)?.[0] ?? '';
        p.remove();
        return { medio, error: !!doc.querySelector('parsererror'), script: !!doc.querySelector('script, b'), texto: [...doc.querySelectorAll('text')].some((e) => e.textContent === '<script>x</script>&"') };
      });
      if (sucio.error || sucio.script || !sucio.texto) throw new Error(`un texto con HTML: ${JSON.stringify(sucio)}`);
      if (!/stroke="#e5eef7"/.test(sucio.medio) || /dash/.test(sucio.medio)) throw new Error(`una línea a media animación: ${sucio.medio}`);
    } finally {
      await fuera.close();
      await page.click('#pause-btn');
    }
    await page.click('#view-3d');
    if (await page.isVisible('#svg-btn')) throw new Error('el botón del SVG sale también en 3D');
    await page.click('#view-2d');
  });

  if (has3d) {
    await step(page, 'vuelve a 3D', async () => {
      await page.click('#view-3d');
      await page.waitForSelector('#graph3d', { state: 'visible', timeout: T(5000) });
      await page.waitForTimeout(1500); // unos cuantos cuadros de animación
    });

    // la escena se copia en la misma tarea en que se dibuja: leída después, WebGL la habría borrado
    // y quedarían solo el fondo y las etiquetas (unos 125 colores; con la escena, más de 1.000)
    await step(page, 'guarda la vista 3D como imagen, con la escena', async () => {
      await snapshot(page, '#graph3d', { minColors: 500 });
    });

    await step(page, 'modo vuelo', async () => {
      await page.click('#fly-btn');
      await page.waitForTimeout(800);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
    });

    // un botón con aria-pressed que entra y sale de un modo, con unos segundos de animación entre medio
    const toggles = async (sel, ms) => {
      const pressed = () => page.getAttribute(sel, 'aria-pressed');
      await page.click(sel);
      await page.waitForFunction((s) => document.querySelector(s)?.getAttribute('aria-pressed') === 'true', sel, { timeout: T(5000) });
      await page.waitForTimeout(ms);
      await page.click(sel);
      if ((await pressed()) !== 'false') throw new Error(`${sel} no se apagó`);
    };

    await step(page, 'modo galaxias', () => toggles('#galaxy-btn', 3000));
    await step(page, 'director de cámara', () => toggles('#director-btn', 3000));

    await step(page, 'modo TV (entra y sale)', async () => {
      await page.click('#tv-btn');
      await page.waitForFunction(() => document.documentElement.classList.contains('tv'), null, { timeout: T(5000) });
      await page.waitForTimeout(3000); // el director elige planos
      await page.click('#tv-exit');
      await page.waitForFunction(() => !document.documentElement.classList.contains('tv'), null, { timeout: T(5000) });
      if (new URL(page.url()).searchParams.has('tv')) throw new Error('la URL sigue con ?tv');
    });

    await step(page, 'modo TV con teclado: el foco no se pierde y Esc sale', async () => {
      const active = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
      const tvOn = (v) => page.waitForFunction((on) => document.documentElement.classList.contains('tv') === on, v, { timeout: T(5000) });
      await page.focus('#tv-btn');
      await page.keyboard.press('Enter');
      await tvOn(true);
      await page.waitForTimeout(200);
      const onEnter = await active();
      await page.keyboard.press('Escape');
      const escOk = await tvOn(false).then(() => true, () => false);
      if (!escOk) {
        await page.click('#tv-exit');
        await tvOn(false);
      }
      // salir con el botón de la barra del modo TV, que se esconde: el foco vuelve al botón TV
      await page.focus('#tv-btn');
      await page.keyboard.press('Enter');
      await tvOn(true);
      await page.focus('#tv-exit');
      await page.keyboard.press('Enter');
      await tvOn(false);
      await page.waitForTimeout(200);
      const onExit = await active();
      if (onEnter !== 'graph3d') throw new Error(`al entrar, el foco quedó en ${onEnter} (no en el grafo)`);
      if (!escOk) throw new Error('Esc no sale del modo TV');
      if (onExit !== 'tv-btn') throw new Error(`al salir, el foco quedó en ${onExit} (no en el botón TV)`);
    });

    await step(page, 'en modo TV, mover el ratón no vuelve a leer el tema', async () => {
      await page.click('#tv-btn');
      await page.waitForFunction(() => document.documentElement.classList.contains('tv'), null, { timeout: T(5000) });
      // readTheme (3D, 2D y mundo abierto) es lo único que pide el estilo calculado de los contenedores
      await page.evaluate(() => {
        const orig = window.getComputedStyle;
        window.__themeReads = 0;
        window.getComputedStyle = function (node, ...rest) {
          if (node?.id === 'graph3d' || node?.id === 'graph') window.__themeReads++;
          return orig.call(this, node, ...rest);
        };
      });
      for (let i = 0; i < 30; i++) await page.mouse.move(300 + i * 15, 400 + (i % 5) * 10);
      await page.waitForTimeout(300);
      const reads = await page.evaluate(() => window.__themeReads);
      // un cambio de tema de verdad sí se relee
      const themed = await page.evaluate(async () => {
        const before = window.__themeReads;
        document.documentElement.dataset.theme = 'dark';
        await new Promise((r) => setTimeout(r, 100));
        delete document.documentElement.dataset.theme;
        await new Promise((r) => setTimeout(r, 100));
        return window.__themeReads - before;
      });
      await page.click('#tv-exit');
      await page.waitForFunction(() => !document.documentElement.classList.contains('tv'), null, { timeout: T(5000) });
      if (reads > 4) throw new Error(`30 movimientos del ratón leyeron el tema ${reads} veces`);
      if (themed < 2) throw new Error('cambiar data-theme ya no relee el tema');
    });

    const flying = (on) =>
      page.waitForFunction((v) => document.querySelector('#fly-btn')?.getAttribute('aria-pressed') === v, String(on), { timeout: T(5000) });

    await step(page, 'volando, el director espera al piloto', async () => {
      await page.click('#fly-btn');
      await flying(true);
      await page.click('#director-btn');
      await page.waitForTimeout(500);
      const waiting = await page.locator('#director-btn.waiting').count();
      await page.click('#director-btn');
      await page.click('#fly-btn');
      await flying(false);
      if (!waiting) throw new Error('el director tomó la cámara en pleno vuelo');
    });

    await step(page, 'volando, entrar al modo TV deja la cámara al director', async () => {
      await page.click('#fly-btn');
      await flying(true);
      await page.click('#tv-btn');
      await page.waitForFunction(() => document.documentElement.classList.contains('tv'), null, { timeout: T(5000) });
      const left = await flying(false).then(() => true, () => false);
      await page.click('#tv-exit');
      await page.waitForFunction(() => !document.documentElement.classList.contains('tv'), null, { timeout: T(5000) });
      if (!left) {
        await page.click('#fly-btn');
        throw new Error('el modo TV quedó congelado en el vuelo');
      }
    });
  }

  await step(page, 'replay', async () => {
    await page.click('#replay-btn');
    await page.waitForSelector('#replay', { state: 'visible', timeout: T(5000) });
    await page.waitForTimeout(2500);
    await page.click('#replay .rp-exit');
    await page.waitForSelector('#replay', { state: 'hidden', timeout: T(5000) });
  });

  await step(page, 'replay: tramo de fechas y rótulos propios', async () => {
    await page.click('#replay-btn');
    await page.waitForSelector('#replay', { state: 'visible', timeout: T(5000) });
    await page.click('#replay .rp-opts');
    await page.fill('#rp-form [name=title]', 'Sprint 12');
    await page.fill('#rp-form [name=footer]', 'Lanzamiento 2.0');
    await page.click('#rp-form button[type=submit]');
    await page.waitForSelector('#replay .rp-head:not([hidden])', { timeout: T(3000) });
    if ((await page.textContent('#replay .rp-head')) !== 'Sprint 12') throw new Error('el título no se ve en el Replay');
    if ((await page.textContent('#replay .rp-foot')) !== 'Lanzamiento 2.0') throw new Error('el pie de foto no se ve en el Replay');
    // un tramo sin commits avisa y deja el Replay como estaba
    await page.click('#replay .rp-opts');
    await page.fill('#rp-form [name=from]', '1990-01-01');
    await page.fill('#rp-form [name=to]', '1990-01-02');
    await page.click('#rp-form button[type=submit]');
    await page.waitForFunction(() => document.querySelector('#rp-form .rp-form-msg')?.textContent, null, { timeout: T(3000) });
    if (!(await page.locator('#replay').isVisible())) throw new Error('un tramo vacío cerró el Replay');
    if (!(await page.locator('#replay .rp-head').isVisible())) throw new Error('un tramo vacío borró los rótulos');
    // un tramo que sí abarca la historia (desde 2000) la reproduce
    await page.fill('#rp-form [name=from]', '2000-01-01');
    await page.fill('#rp-form [name=to]', '');
    await page.click('#rp-form button[type=submit]');
    await page.waitForSelector('#rp-form', { state: 'hidden', timeout: T(3000) });
    await page.click('#replay .rp-opts');
    await page.click('#rp-form button[type=reset]');
    await page.waitForSelector('#replay .rp-head', { state: 'hidden', timeout: T(3000) });
    await page.keyboard.press('Escape');
    await page.click('#replay .rp-exit');
    await page.waitForSelector('#replay', { state: 'hidden', timeout: T(5000) });
  });

  await step(page, 'replay: el enlace con tramo y rótulos arranca solo', async () => {
    await page.goto(`${base}/index.html?lang=es&replay=2000-01-01..&title=Sprint%2012&footer=Lanzamiento%202.0`);
    await loaded(page);
    await page.waitForSelector('#replay', { state: 'visible', timeout: T(8000) });
    if ((await page.textContent('#replay .rp-head')) !== 'Sprint 12') throw new Error('el título del enlace no se ve en el Replay');
    if ((await page.textContent('#replay .rp-foot')) !== 'Lanzamiento 2.0') throw new Error('el pie de foto del enlace no se ve');
    await page.click('#replay .rp-opts');
    if ((await page.inputValue('#rp-form [name=from]')) !== '2000-01-01') throw new Error('el formulario no muestra el tramo del enlace');
    await page.keyboard.press('Escape');
    await page.click('#replay .rp-exit');
    await page.waitForSelector('#replay', { state: 'hidden', timeout: T(5000) });
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
  });

  await step(page, 'replay: solo se actualiza la vista a la vista', async () => {
    await page.click('#view-2d');
    await page.evaluate(() => {
      const G3 = window.GB.Graph3D.prototype;
      window.__g3u = 0;
      window.__g3orig = G3.update;
      G3.update = function (...a) {
        window.__g3u++;
        return window.__g3orig.apply(this, a);
      };
    });
    await page.click('#replay-btn');
    await page.waitForSelector('#replay', { state: 'visible', timeout: T(5000) });
    await page.waitForTimeout(2000);
    const hidden = await page.evaluate(() => window.__g3u);
    // la vista que estaba oculta se pone al día al mostrarse
    await page.click('#view-3d');
    const after = await page.evaluate(() => window.__g3u);
    await page.click('#replay .rp-exit');
    await page.waitForSelector('#replay', { state: 'hidden', timeout: T(5000) });
    await page.evaluate(() => { window.GB.Graph3D.prototype.update = window.__g3orig; });
    if (hidden > 2) throw new Error(`el Replay actualizó la vista 3D oculta ${hidden} veces`);
    if (after <= hidden) throw new Error('la vista 3D no se puso al día al mostrarse durante el Replay');
  });

  // grabar empieza la historia desde el principio, y al llegar al final el video se guarda solo
  await step(page, 'graba el Replay en video, de principio a fin', async () => {
    const sel = has3d && (await page.locator('#graph3d').isVisible()) ? '#graph3d' : '#graph';
    await page.click('#replay-btn');
    await page.waitForSelector('#replay', { state: 'visible', timeout: T(5000) });
    const rec = page.locator('#replay .rp-rec');
    if (!(await rec.isVisible())) throw new Error('no se ofrece grabar');
    while ((await page.textContent('#replay .rp-speed')) !== '4×') await page.click('#replay .rp-speed');
    await page.waitForTimeout(1500);
    const saved = page.waitForEvent('download', { timeout: T(30000) });
    const t0 = Date.now();
    // el canvas del que graba MediaRecorder ya tiene que tener dibujo cuando el grabador arranca
    await page.evaluate(() => {
      const canvases = [];
      const cs = HTMLCanvasElement.prototype.captureStream;
      HTMLCanvasElement.prototype.captureStream = function (...a) {
        canvases.push(this);
        return cs.apply(this, a);
      };
      window.__recStart = null;
      const st = MediaRecorder.prototype.start;
      MediaRecorder.prototype.start = function (...a) {
        const c = canvases[canvases.length - 1];
        const d = c.getContext('2d').getImageData(0, 0, c.width, Math.round(c.height * 0.9)).data;
        const seen = new Set();
        for (let i = 0; i < d.length; i += 4) seen.add(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3));
        window.__recStart = seen.size;
        return st.apply(this, a);
      };
    });
    await rec.click();
    if ((await rec.getAttribute('aria-pressed')) !== 'true') throw new Error('el botón no queda encendido');
    if (Number(await page.inputValue('#replay .rp-range')) > 100) throw new Error('no volvió al principio de la historia');
    await page.waitForTimeout(2000);
    // sin GPU, la historia entera tardaría demasiado: se salta casi al final
    await page.$eval('#replay .rp-range', (r) => {
      r.value = 960;
      r.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const dl = await saved;
    const took = (Date.now() - t0) / 1000;
    await videoFile(page, dl, sel, { minSeconds: 1.5, maxSeconds: took + 1 });
    const atStart = await page.evaluate(() => window.__recStart);
    if (!(atStart >= 100)) throw new Error(`el grabador arrancó con el canvas vacío: ${atStart} colores al empezar`);
    if ((await rec.getAttribute('aria-pressed')) !== 'false') throw new Error('el botón sigue encendido');
  });

  await step(page, 'parar la grabación a mano también guarda el video', async () => {
    const sel = has3d && (await page.locator('#graph3d').isVisible()) ? '#graph3d' : '#graph';
    const rec = page.locator('#replay .rp-rec');
    const saved = page.waitForEvent('download', { timeout: T(15000) });
    saved.catch(() => {}); // si el paso falla antes de esperarla, que su vencimiento no tumbe el smoke entero
    // El video tiene que durar lo que se grabó: desde que arranca el grabador hasta el clic que lo para, medidos en la
    // página. El tope fijo de 5 s (2,5 s de espera y algo de holgura) contaba también lo que tarda Playwright en dar el
    // clic, y con la máquina cargada el segundo tardaba de 2,4 a 7,3 s: 8 de 8 videos de 5,1 a 9,9 s, cada uno igual
    // (±0,01 s) a lo que se grabó (pendiente 1: `dura 5.6 s y no entre 1.5 y 5`; carga 7 a 9 en 2 CPU, iteración 307)
    await page.evaluate(() => {
      window.__recManual = { clicks: [], start: null };
      document.addEventListener('click', (e) => e.target.closest?.('#replay .rp-rec') && window.__recManual.clicks.push(performance.now()), true);
      const st = MediaRecorder.prototype.start;
      MediaRecorder.prototype.start = function (...a) {
        window.__recManual.start = performance.now();
        return st.apply(this, a);
      };
    });
    let fallo = null;
    try {
      await rec.click();
      await page.waitForTimeout(2500);
      await rec.click();
      if ((await rec.getAttribute('aria-pressed')) !== 'false') throw new Error('el segundo clic no apaga el botón de grabar');
      const dl = await saved;
      const m = await page.evaluate(() => window.__recManual);
      if (m.clicks.length !== 2 || m.start == null || m.start > m.clicks[1]) throw new Error(`el grabador no arrancó entre los dos clics: ${JSON.stringify(m)}`);
      const grabado = (m.clicks[1] - m.start) / 1000;
      const s2 = (x) => Math.round(x * 100) / 100; // centésimas: el fallo dice «entre 5.17 y 6.17», no 5.1695
      await videoFile(page, dl, sel, { minSeconds: Math.max(1.5, s2(grabado - 0.5)), maxSeconds: s2(grabado + 0.5) });
    } catch (e) {
      fallo = e;
    }
    // es el último paso del Replay: se sale aunque el video haya fallado. Con la máquina cargada el video dura de más
    // (`dura 5.6 s y no entre 1.5 y 5`) y, sin salir, los pasos que siguen trabajaban dentro del Replay y caían en
    // cascada: la salud, los filtros por autor y por ruta, ocultar una rama, cargar más y la vista de un PR
    // (pendiente 1; las tres puertas de la iteración 305, con carga de 3 a 13 en 2 CPU)
    if (await page.locator('#replay').isVisible()) {
      while ((await page.textContent('#replay .rp-speed')) !== '1×') await page.click('#replay .rp-speed');
      await page.click('#replay .rp-exit');
      await page.waitForSelector('#replay', { state: 'hidden', timeout: T(5000) });
    }
    if (fallo) throw fallo;
  });

  await step(page, 'ajustes', async () => {
    await page.click('#settings-btn');
    await page.waitForSelector('#settings[open]', { timeout: T(3000) });
    await page.keyboard.press('Escape');
    await page.waitForSelector('#settings:not([open])', { state: 'attached', timeout: T(3000) });
  });

  await step(page, 'vitrina de logros', async () => {
    await clickMas(page, '#trophy-btn');
    await page.waitForSelector('#trophies[open]', { timeout: T(3000) });
    await page.click('#trophies-close');
    await page.waitForSelector('#trophies:not([open])', { state: 'attached', timeout: T(3000) });
  });

  await step(page, 'salud del repo: listas y ritmo de lo ya cargado, y cada fila lleva a su rama', async () => {
    const open = async () => {
      await clickMas(page, '#health-btn');
      await page.waitForSelector('#health[open]', { timeout: T(3000) });
    };
    await open();
    // la sección de CI cuenta los PRs con checks terminados, y en la demo cada commit nuevo deja los de su
    // rama «en curso» de 3,5 a 6 s: si justo lo están todos, sale vacía. El panel no se rehace abierto, así
    // que se reabre hasta que alguno termine (con el equipo cargado los temporizadores de la demo se atrasan)
    for (let i = 0; i < 15 && !(await page.$('#hl-ci .hl-line')); i++) {
      await page.click('#health-close');
      await page.waitForSelector('#health:not([open])', { state: 'attached', timeout: T(3000) });
      await page.waitForTimeout(1000);
      await open();
    }
    const info = await page.evaluate(() => {
      const d = document.querySelector('#health');
      const w = d.querySelector('.tr-wrap');
      return {
        stats: d.querySelectorAll('.hl-stat').length,
        rows: d.querySelectorAll('.hl-list [data-go]').length,
        text: d.textContent,
        overflow: w.scrollWidth - w.clientWidth,
      };
    });
    const dora = await page.$$eval('#hl-dora .hl-line', (ps) => ps.map((p) => p.textContent));
    if (dora.length !== 3) throw new Error(`${dora.length} líneas de entrega (DORA), se esperaban 3: ${dora.join(' | ')}`);
    const weeks = await page.$eval('#hl-weeks', (p) => [...p.childNodes].filter((n) => !n.classList?.contains('sr-only')).map((n) => n.textContent).join(''));
    if (!/(\d+ · ){7}\d+$/.test(weeks) || /^(0 · ){7}0$/.test(weeks.split(': ').pop())) throw new Error(`la frecuencia de despliegue por semana no trae 8 cifras con algún release: ${weeks}`);
    const mweeks = await page.$eval('#hl-mergeweeks', (p) => [...p.childNodes].filter((n) => !n.classList?.contains('sr-only')).map((n) => n.textContent).join('')).catch(() => '');
    if (!/(\d+ · ){7}\d+$/.test(mweeks) || /^(0 · ){7}0$/.test(mweeks.split(': ').pop())) throw new Error(`la tendencia de merges por semana no trae 8 cifras con algún PR fusionado: ${mweeks}`);
    const oweeks = await page.$eval('#hl-openedweeks', (p) => [...p.childNodes].filter((n) => !n.classList?.contains('sr-only')).map((n) => n.textContent).join('')).catch(() => '');
    if (!/(\d+ · ){7}\d+$/.test(oweeks) || /^(0 · ){7}0$/.test(oweeks.split(': ').pop())) throw new Error(`la tendencia de PRs abiertos por semana no trae 8 cifras con algún PR abierto: ${oweeks}`);
    const cweeks = await page.$eval('#hl-closedweeks', (p) => [...p.childNodes].filter((n) => !n.classList?.contains('sr-only')).map((n) => n.textContent).join('')).catch(() => '');
    if (!/(\d+ · ){7}\d+$/.test(cweeks) || /^(0 · ){7}0$/.test(cweeks.split(': ').pop())) throw new Error(`la tendencia de issues cerrados por semana no trae 8 cifras con algún issue cerrado: ${cweeks}`);
    const bweeks = await page.$eval('#hl-branchweeks', (p) => [...p.childNodes].filter((n) => !n.classList?.contains('sr-only')).map((n) => n.textContent).join('')).catch(() => '');
    if (!/(\d+ · ){7}\d+$/.test(bweeks) || /^(0 · ){7}0$/.test(bweeks.split(': ').pop())) throw new Error(`la tendencia de ramas nuevas por semana no trae 8 cifras con alguna rama creada: ${bweeks}`);
    const kweeks = await page.$eval('#hl-commitweeks', (p) => [...p.childNodes].filter((n) => !n.classList?.contains('sr-only')).map((n) => n.textContent).join('')).catch(() => '');
    if (!/(\d+ · ){7}\d+$/.test(kweeks) || /^(0 · ){7}0$/.test(kweeks.split(': ').pop())) throw new Error(`la tendencia de commits por semana no trae 8 cifras con algún commit: ${kweeks}`);
    const aweeks = await page.$eval('#hl-authorweeks', (p) => [...p.childNodes].filter((n) => !n.classList?.contains('sr-only')).map((n) => n.textContent).join('')).catch(() => '');
    if (!/(\d+ · ){7}\d+$/.test(aweeks) || /^(0 · ){7}0$/.test(aweeks.split(': ').pop())) throw new Error(`los autores por semana no traen 8 cifras con algún autor: ${aweeks}`);
    if (aweeks.split(': ').pop().split(' · ').some((n, i) => Number(n) > Number(kweeks.split(': ').pop().split(' · ')[i]))) throw new Error(`alguna semana tiene más autores que commits: ${aweeks} frente a ${kweeks}`);
    const nweeks = await page.$eval('#hl-newauthorweeks', (p) => [...p.childNodes].filter((n) => !n.classList?.contains('sr-only')).map((n) => n.textContent).join('')).catch(() => '');
    if (!/(\d+ · ){7}\d+$/.test(nweeks) || /^(0 · ){7}0$/.test(nweeks.split(': ').pop())) throw new Error(`los autores nuevos por semana no traen 8 cifras con algún autor nuevo: ${nweeks}`);
    if (nweeks.split(': ').pop().split(' · ').some((n, i) => Number(n) > Number(aweeks.split(': ').pop().split(' · ')[i]))) throw new Error(`alguna semana tiene más autores nuevos que autores distintos: ${nweeks} frente a ${aweeks}`);
    // el factor de ausencia (ítem 202): una sola cifra, al menos 1 y no más que los autores, sin nombres de la demo
    const absence = await page.$eval('#hl-absence', (p) => p.textContent).catch(() => '');
    const absN = absence.match(/:\s*(\d(?:[\d.,\u00a0\u202f ]*\d)?)\D+(\d(?:[\d.,\u00a0\u202f ]*\d)?)\D+(\d(?:[\d.,\u00a0\u202f ]*\d)?)/)
      ?.slice(1).map((n) => Number(n.replace(/\D/g, '')));
    if (!absN || absN[0] < 1 || absN[0] > absN[1] || absN[1] > absN[2]) throw new Error(`el factor de ausencia no sale o no cuadra (personas ≤ autores ≤ commits): ${absence}`);
    // las líneas añadidas y borradas por semana (ítem 206): 8 cifras con el separador del idioma, alguna distinta de cero, y sin «calculando» en la demo
    const lines = {};
    for (const k of ['added', 'deleted']) {
      const txt = await page.$eval(`#hl-${k}weeks`, (p) => [...p.childNodes].filter((n) => !n.classList?.contains('sr-only')).map((n) => n.textContent).join('')).catch(() => '');
      const nums = txt.split(': ').pop().split(' · ').map((x) => Number(x.replace(/\D/g, '')));
      if (nums.length !== 8 || nums.some((n) => !Number.isFinite(n)) || !nums.some(Boolean) || /undefined|NaN|health\./.test(txt)) throw new Error(`las líneas ${k === 'added' ? 'añadidas' : 'borradas'} por semana no traen 8 cifras con alguna distinta de cero: ${txt}`);
      lines[k] = nums;
    }
    if (lines.added.reduce((a, b) => a + b) <= lines.deleted.reduce((a, b) => a + b)) throw new Error(`la demo borra más líneas de las que añade: ${JSON.stringify(lines)}`);
    if (await page.$('#hl-codepending')) throw new Error('la demo dice que GitHub todavía calcula las líneas por semana');
    const tweeks = await page.$eval('#hl-tagweeks', (p) => [...p.childNodes].filter((n) => !n.classList?.contains('sr-only')).map((n) => n.textContent).join('')).catch(() => '');
    if (tweeks && (!/(\d+ · ){7}\d+$/.test(tweeks) || /^(0 · ){7}0$/.test(tweeks.split(': ').pop()))) throw new Error(`la tendencia de tags por semana no trae 8 cifras con algún tag: ${tweeks}`);
    const iweeks = await page.$eval('#hl-issueweeks', (p) => [...p.childNodes].filter((n) => !n.classList?.contains('sr-only')).map((n) => n.textContent).join('')).catch(() => '');
    if (iweeks && (!/(\d+ · ){7}\d+$/.test(iweeks) || /^(0 · ){7}0$/.test(iweeks.split(': ').pop()))) throw new Error(`la tendencia de issues abiertos por semana no trae 8 cifras con algún issue: ${iweeks}`);
    const pcweeks = await page.$eval('#hl-prcloseweeks', (p) => [...p.childNodes].filter((n) => !n.classList?.contains('sr-only')).map((n) => n.textContent).join('')).catch(() => '');
    if (pcweeks && (!/(\d+ · ){7}\d+$/.test(pcweeks) || /^(0 · ){7}0$/.test(pcweeks.split(': ').pop()))) throw new Error(`la tendencia de PRs cerrados sin fusionar por semana no trae 8 cifras con algún PR: ${pcweeks}`);
    // los commits por día y hora (ítem 258): 7 filas de 24 horas, la suma de los días igual a la línea de los días, y lo mismo para un lector de pantalla
    const punch = await page.evaluate(() => {
      const num = (x) => Number(x.replace(/\D/g, ''));
      const cells = [...document.querySelectorAll('#hl-hours .hl-pgrid i')];
      const dias = document.querySelector('#hl-weekdays .hl-vals')?.textContent.split(' · ').map(num);
      const leido = [...document.querySelectorAll('#hl-hours .sr-only li')].map((li) => li.textContent);
      return {
        cells: cells.length,
        porDia: [0, 1, 2, 3, 4, 5, 6].map((d) => cells.slice(d * 24, d * 24 + 24).reduce((a, i) => a + (i.title ? num(i.title.split(': ').pop()) : 0), 0)),
        dias,
        leido: leido.length,
        peak: document.querySelector('#hl-peak')?.textContent || '',
        con: document.querySelectorAll('#hl-hours i[class]').length,
        texto: document.querySelector('#hl-hours')?.textContent || '',
      };
    });
    if (punch.cells !== 168 || String(punch.porDia) !== String(punch.dias) || punch.leido !== punch.dias.filter(Boolean).length || !punch.con || !/^(Hora con más commits: .+ \d+:00 \(\d+\))?$/.test(punch.peak) || /undefined|NaN|health\./.test(punch.texto)) throw new Error(`los commits por día y hora: ${JSON.stringify(punch)}`);
    // los tipos de commit (ítem 256): los títulos de la demo siguen Conventional Commits, así que salen con su cifra
    const types = await page.$eval('#hl-types', (p) => [p.querySelector('.hl-vals').textContent, p.querySelector('.sr-only').textContent]).catch(() => null);
    if (!types || !/\bfeat [\d.]+( · |$)/.test(types[0]) || !/\bfix [\d.]+( · |$)/.test(types[0]) || !/\bfeat: [\d.]+/.test(types[1])) throw new Error(`los tipos de commit de la demo no salen en la salud: ${JSON.stringify(types)}`);
    // los forks nuevos por semana (ítem 195): la demo trae un fork de hace unos días, así que la serie sale con 8 cifras y alguna distinta de cero
    const fkweeks = await page.$eval('#hl-forkweeks', (p) => [...p.childNodes].filter((n) => !n.classList?.contains('sr-only')).map((n) => n.textContent).join('')).catch(() => '');
    if (!/^Forks nuevos por semana: (\d+ · ){7}\d+$/.test(fkweeks) || /^(0 · ){7}0$/.test(fkweeks.split(': ').pop())) throw new Error(`los forks nuevos por semana no traen 8 cifras con algún fork: «${fkweeks}»`);
    // El periodo de las series por semana se dice una vez, como encabezado del grupo, y no en cada línea (pendiente 12).
    const weekly = await page.evaluate(() => {
      const g = document.querySelector('#hl-weekly[role="group"]');
      const head = g && document.getElementById(g.getAttribute('aria-labelledby'));
      return g && head && { head: head.textContent, lines: [...g.querySelectorAll('.hl-line:not(.hl-weekly-head)')].map((p) => p.textContent) };
    });
    if (!weekly) throw new Error('las series por semana no van en un grupo con su encabezado');
    if (!/\b8\b/.test(weekly.head)) throw new Error(`el encabezado de las series por semana no dice el periodo: ${weekly.head}`);
    const largas = weekly.lines.filter((l) => /\d/.test(l.split(': ')[0]));
    if (weekly.lines.length < 6 || largas.length) throw new Error(`las series por semana repiten el periodo en cada línea: ${largas.join(' | ') || weekly.lines.length + ' líneas'}`);
    const ciLines = await page.$$eval('#hl-ci .hl-line', (ps) => ps.map((p) => p.textContent));
    if (!ciLines.length || ciLines.some((l) => !/\d/.test(l))) throw new Error(`la tasa de fallos de CI no sale en la salud: ${ciLines.join(' | ')}`);
    // el último despliegue de cada entorno de la demo (producción en main y staging, que sigue a develop), con su estado
    const deploys = await page.$$eval('#hl-deploys .hl-list .hl-row', (rs) => rs.map((r) => [r.querySelector('.hl-main').textContent, r.querySelector('.hl-aside').textContent.replace(/[\u2068\u2069]/g, ''), r.matches('[data-go]')]));
    const envs = deploys.map(([e]) => e).sort().join(',');
    if (envs !== 'production,staging') throw new Error(`los despliegues por entorno no son los de la demo: ${JSON.stringify(deploys)}`);
    const stg = deploys.find(([e]) => e === 'staging');
    if (!/^\S{7} · al día con develop( · |$)/.test(stg[1]) || !stg[2]) throw new Error(`staging no sale al día con develop ni lleva a su rama: ${stg[1]}`);
    const prod = deploys.find(([e]) => e === 'production');
    if (!/ · salió bien( · |$)/.test(prod[1]) || !/ · (falló|en curso)( · |$)/.test(stg[1])) throw new Error(`los despliegues de la demo no dicen si salieron bien, fallaron o siguen en curso: ${JSON.stringify(deploys)}`);
    if (deploys.some(([, a]) => /health\.|\{/.test(a))) throw new Error(`un despliegue sale con una clave cruda: ${JSON.stringify(deploys)}`);
    if (info.stats !== 3) throw new Error(`${info.stats} cifras de ritmo, se esperaban 3`);
    if (!info.rows) throw new Error('la demo tiene PRs abiertos y no salen en la lista');
    const forks = await page.$$eval('#hl-forks a.hl-row[href^="https://"][rel~="noopener"]', (as) => as.map((a) => a.textContent));
    if (forks.length !== 2) throw new Error(`${forks.length} forks activos en el panel, la demo tiene 2: ${forks.join(' | ')}`);
    await page.click('#hl-forks-stars');
    const byStars = await page.$$eval('#hl-forks a.hl-row .hl-aside', (as) => as.map((a) => a.textContent));
    if (!/^★ 4 · /.test(byStars[0] || '') || /★ 0/.test(byStars.join('|'))) throw new Error(`los forks por estrellas no salen del que más tiene: ${byStars.join(' | ')}`);
    if (!(await page.evaluate(() => document.activeElement?.id === 'hl-forks-stars'))) throw new Error('el foco se pierde al ordenar los forks por estrellas');
    await page.click('#hl-forks-stars');
    // la demo trae un fork de hace unos días (y suma otros en vivo): los forks nuevos de la semana frente a la anterior
    const forkTrend = await page.$eval('#hl-forks-trend', (p) => p.textContent).catch(() => '');
    // la semana anterior se compara solo si la actividad cargada llega entera a ella; si no, el panel lo dice
    // la demo trae tres días de actividad: ni la semana actual está entera, así que su cifra es un mínimo («≥»)
    const fm = /^Forks nuevos: ≥ (\d+) esta semana \(la anterior no está cargada entera\)$/.exec(forkTrend);
    if (!fm || Number(fm[1]) < 1) throw new Error(`los forks nuevos de la demo no salen en la salud: «${forkTrend}»`);
    await page.click('#hl-forks-toggle');
    const hidden = await page.$$eval('#hl-forks a.hl-row', (as) => as.length);
    if (await page.$('#hl-forks-trend')) throw new Error('el interruptor «Mostrar forks» apagado deja la tendencia de forks');
    if (await page.$('#hl-forkweeks')) throw new Error('el interruptor «Mostrar forks» apagado deja los forks nuevos por semana');
    if (hidden || !(await page.evaluate(() => new URL(location.href).searchParams.get('forks') === '0'))) throw new Error('el interruptor «Mostrar forks» apagado no oculta los forks ni deja forks=0 en la URL');
    if (!(await page.evaluate(() => document.activeElement?.id === 'hl-forks-toggle'))) throw new Error('el foco se pierde al apagar el interruptor de forks');
    await page.click('#hl-forks-toggle');
    if ((await page.$$eval('#hl-forks a.hl-row', (as) => as.length)) !== 2 || (await page.evaluate(() => new URL(location.href).searchParams.has('forks')))) throw new Error('el interruptor «Mostrar forks» encendido no devuelve los 2 forks ni quita forks de la URL');
    if (!(await page.$('#hl-forkweeks'))) throw new Error('el interruptor «Mostrar forks» encendido otra vez no devuelve los forks nuevos por semana');
    if (/undefined|NaN|health\./.test(info.text)) throw new Error('texto sin resolver en el panel: ' + info.text.slice(0, 120));
    // la demo trae una estrella de hace unos días (y suma otras en vivo): la semana actual frente a la anterior
    const stars = await page.$eval('#hl-stars', (s) => s.querySelector('.hl-line')?.textContent || '');
    const sm = /^≥ (\d+) esta semana \(la anterior no está cargada entera\)$/.exec(stars);
    if (!sm || Number(sm[1]) < 1) throw new Error(`las estrellas nuevas de la demo no salen en la salud: «${stars}»`);
    if (info.overflow > 1) throw new Error(`el panel se desborda ${info.overflow}px`);
    await page.click('#hl-clash-go');
    await page.waitForFunction(() => document.querySelector('#hl-clash-out')?.textContent.trim() && !document.querySelector('#hl-clash-go').disabled, null, { timeout: T(8000) });
    const clash = await page.evaluate(() => document.querySelector('#hl-clash-out').textContent);
    if (/undefined|NaN|health\./.test(clash)) throw new Error('texto sin resolver en los choques: ' + clash.slice(0, 120));
    const cmp = await page.evaluate(async () => {
      const a = document.querySelector('#cmp-a');
      const b = document.querySelector('#cmp-b');
      document.querySelector('#cmp-go').click();
      await new Promise((r) => setTimeout(r, 1500));
      return { opts: a.options.length, same: a.value === b.value, text: document.querySelector('#cmp-out').textContent, rows: document.querySelectorAll('#cmp-out .hl-row').length };
    });
    if (cmp.opts < 2 || cmp.same) throw new Error(`comparar ramas: ${cmp.opts} opciones, mismas ramas elegidas: ${cmp.same}`);
    if (cmp.rows < 4) throw new Error(`comparar ramas: ${cmp.rows} filas de resultado, se esperaban al menos 4: ${cmp.text.slice(0, 120)}`);
    if (/undefined|NaN|cmp\./.test(cmp.text)) throw new Error('texto sin resolver al comparar ramas: ' + cmp.text.slice(0, 120));
    // rehacer el panel (llegó otro dato, o esta casilla) no borra lo que ya se pidió en él ni las ramas elegidas
    const antesDeRehacer = await page.evaluate(() => {
      const [a, b] = ['#cmp-a', '#cmp-b'].map((id) => document.querySelector(id));
      a.value = 'develop';
      b.value = 'main';
      const lee = () => [...['#cmp-out', '#hl-clash-out'].map((id) => document.querySelector(id).textContent), document.querySelector('#cmp-a').value, document.querySelector('#cmp-b').value];
      const antes = lee();
      for (let i = 0; i < 2; i++) document.querySelector('#hl-forks-toggle').click();
      return { antes, despues: lee(), listos: !document.querySelector('#cmp-go').disabled && !document.querySelector('#hl-clash-go').disabled };
    });
    if (!antesDeRehacer.antes[0] || JSON.stringify(antesDeRehacer.antes) !== JSON.stringify(antesDeRehacer.despues) || !antesDeRehacer.listos) throw new Error(`rehacer la salud borró lo pedido: ${JSON.stringify(antesDeRehacer).slice(0, 400)}`);
    // ni pierde la respuesta de una comparación que sigue en camino
    await page.evaluate(() => {
      document.querySelector('#cmp-go').click();
      for (let i = 0; i < 2; i++) document.querySelector('#hl-forks-toggle').click();
    });
    await page.waitForFunction(() => !document.querySelector('#cmp-go').disabled && document.querySelectorAll('#cmp-out .hl-list').length > 0, null, { timeout: T(8000) });
    await page.evaluate(async () => {
      document.querySelector('#cmp-a').value = 'main';
      document.querySelector('#cmp-b').value = 'develop';
      document.querySelector('#cmp-go').click();
    });
    // las marcas se pintan en el cuadro siguiente: se esperan (antes, 800 ms fijos), y solo las de los commits dibujados
    const drawnMarks = () =>
      page
        .waitForFunction(() => document.querySelector('#graph .node.cmp-base') && document.querySelector('#graph .node.pfx') && document.querySelector('#graph .node.cmp-a, #graph .node.cmp-b'), null, { timeout: T(5000), polling: 100 })
        .then(() => true, () => false);
    let viaRow = false;
    if (!(await drawnMarks())) {
      // el 2D crea cada commit al entrar en pantalla, y el punto de separación de main y develop es un commit viejo que,
      // con la demo corriendo unos minutos, puede no haber entrado nunca (pendiente 1: `"baseDibujado":false` en 11
      // mediciones, con a y b marcados). Su fila lo lleva a la vista, como haría la persona: ahí tiene que salir marcado.
      viaRow = await page.evaluate(() => {
        const row = [...document.querySelectorAll('#cmp-out .hl-row')].find((b) => /separ/i.test(b.textContent));
        row?.click();
        return !!row;
      });
      if (viaRow) await drawnMarks();
    }
    const marked = await page.evaluate(() => {
      // el commit del punto de separación, por su SHA corto en la fila «Punto de separación»: si falta su marca, el fallo
      // dice si estaba dibujado (el 2D crea cada commit al entrar en pantalla; pendiente 1, `"base":0` con a y b marcados)
      const row = [...document.querySelectorAll('#cmp-out .hl-row')].map((b) => b.textContent).find((t) => /separ/i.test(t)) || '';
      const short = (row.match(/\b[0-9a-f]{7}\b/) || [''])[0];
      const nodes = [...document.querySelectorAll('#graph .node')];
      return {
        a: document.querySelectorAll('#graph .node.cmp-a').length,
        b: document.querySelectorAll('#graph .node.cmp-b').length,
        base: document.querySelectorAll('#graph .node.cmp-base').length,
        dim: document.querySelectorAll('#graph .node.pfx').length,
        baseSha: short,
        baseDibujado: !!short && nodes.some((n) => String(n.__sha || '').startsWith(short)),
        dibujados: nodes.length,
      };
    });
    marked.viaFila = viaRow;
    if (marked.a + marked.b < 1 || marked.base !== 1 || marked.dim < 1) throw new Error('comparar ramas: el grafo no marca los tramos ni el punto de separación: ' + JSON.stringify(marked));
    // «Quitar el resaltado» sigue en el panel aunque la fila del punto de separación lo haya cerrado
    await page.evaluate(() => [...document.querySelectorAll('#cmp-out .hl-row')].find((b) => b.textContent.includes(document.documentElement.lang === 'es' ? 'Quitar el resaltado' : 'Clear the highlight'))?.click());
    const left = await page.evaluate(() => document.querySelectorAll('#graph .node.cmp-a, #graph .node.cmp-b, #graph .node.cmp-base').length);
    if (left) throw new Error(`comparar ramas: «Quitar el resaltado» deja ${left} commits marcados`);
    if (viaRow && !(await page.$('#health[open]'))) await open();
    const md = await page.evaluate(() => document.querySelector('#digest-md')?.textContent || '');
    if (!/^# /.test(md) || !/## .*\(\d+\)/.test(md)) throw new Error('resumen de la semana sin formato Markdown: ' + md.slice(0, 120));
    if (!/\d( · \d+){6}\n/.test(md)) throw new Error('resumen de la semana sin los commits de cada día: ' + md.slice(0, 160));
    if (/undefined|NaN|digest\./.test(md)) throw new Error('texto sin resolver en el resumen de la semana: ' + md.slice(0, 120));
    // la demo abre un PR con autor en la semana (el del agente): el resumen dice quién abrió más
    const openers = await page.evaluate(() => GB.i18n.t('digest.openers'));
    if (!new RegExp(`\\n${openers.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: \\S.* \\(\\d+\\)\\n`).test(md)) throw new Error('resumen de la semana sin «quién abrió más»: ' + md.slice(0, 400));
    // y cierra el issue #84 con autor en la semana: dice quién cerró más, debajo de los issues cerrados
    const closers = await page.evaluate(() => GB.i18n.t('digest.closers'));
    const closersAt = md.search(new RegExp(`\\n${closers.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: \\S.* \\(\\d+\\)\\n`));
    if (closersAt < 0 || md.indexOf('#84') < 0 || closersAt < md.indexOf('#84')) throw new Error('resumen de la semana sin «quién cerró más» debajo de los issues cerrados: ' + md.slice(0, 600));
    // y pgarrido le pone una estrella hace unos 3 días: el resumen cuenta las estrellas nuevas de la semana (ítem 198)
    const newStars = await page.evaluate(() => GB.i18n.t('digest.newstars'));
    const starsRe = new RegExp(`\\n- ${newStars.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('\\{n\\}', '[1-9]\\d*')}\\n`);
    if (!starsRe.test(md)) throw new Error('resumen de la semana sin las estrellas nuevas de la demo: ' + md.slice(0, 400));
    // y icortes hizo un fork hace uno o dos días: el resumen cuenta los forks nuevos de la semana (ítem 199)
    const newForks = await page.evaluate(() => GB.i18n.t('digest.newforks'));
    const forksRe = new RegExp(`\\n- ${newForks.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('\\{n\\}', '[1-9]\\d*')}\\n`);
    if (!forksRe.test(md)) throw new Error('resumen de la semana sin los forks nuevos de la demo: ' + md.slice(0, 400));
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: T(5000) }), page.click('#digest-save')]);
    if (!/^graphbranch-.*-semana-.*\.md$/.test(dl.suggestedFilename())) throw new Error('nombre del resumen: ' + dl.suggestedFilename());
    const [png] = await Promise.all([page.waitForEvent('download', { timeout: T(5000) }), page.click('#digest-png')]);
    if (!/^graphbranch-.*-semana-.*\.png$/.test(png.suggestedFilename())) throw new Error('nombre de la imagen del resumen: ' + png.suggestedFilename());
    const pngPath = await png.path();
    const head = pngPath ? readFileSync(pngPath).subarray(0, 8).toString('hex') : '';
    if (head !== '89504e470d0a1a0a') throw new Error('la imagen del resumen no es un PNG: ' + head);
    // el resumen de 14 o 30 días (ítem 294): se elige en el panel, cambia el título, los días y el nombre del archivo, y se recuerda
    const resumen = () => page.evaluate(() => ({ h3: document.querySelector('#hl-digest h3').textContent, md: document.querySelector('#digest-md').textContent, foco: document.activeElement?.id, guardado: localStorage.getItem('graphbranch:digest-days') }));
    const [semana, titulos] = [await resumen(), await page.evaluate(() => ['digest.title', 'digest.titleAny'].map((k) => GB.i18n.t(k)))];
    await page.selectOption('#digest-days', '30');
    const mes = await resumen();
    if (semana.h3 !== titulos[0] || mes.h3 !== titulos[1] || !mes.md.startsWith(`# ${titulos[1]} · `) || !/\d( · \d+){29}\n/.test(mes.md) || mes.foco !== 'digest-days' || mes.guardado !== '30') throw new Error(`el resumen de 30 días (ítem 294): ${JSON.stringify({ ...mes, md: mes.md.slice(0, 200) })}`);
    const [dl30] = await Promise.all([page.waitForEvent('download', { timeout: T(5000) }), page.click('#digest-save')]);
    if (!/^graphbranch-.*-30-dias-.*\.md$/.test(dl30.suggestedFilename())) throw new Error('nombre del resumen de 30 días: ' + dl30.suggestedFilename());
    await page.selectOption('#digest-days', '7');
    if ((await resumen()).h3 !== titulos[0]) throw new Error('el resumen no vuelve a la semana');
    // el borrador de notas de la versión (ítem 220): la demo fusiona en main el #33 después del tag v1.4.0; los #31 y #34 son de antes
    const notes = await page.evaluate(() => ({ md: document.querySelector('#notes-md')?.textContent || '', hidden: document.querySelector('#hl-notes')?.hidden, h3: document.querySelector('#hl-notes h3')?.textContent || '' }));
    if (notes.hidden !== false || !notes.h3 || /notes\./.test(notes.h3)) throw new Error('notas de la versión: la sección no sale en la demo: ' + JSON.stringify(notes).slice(0, 200));
    if (!/^# /.test(notes.md) || !/ v1\.4\.0 /.test(notes.md) || !/\n- #33 .+ \(@\w+\)\n/.test(notes.md) || /#3[14]\b/.test(notes.md) || !/\n- @\w+ \(\d+\)\n/.test(notes.md)) throw new Error('notas de la versión de la demo: ' + notes.md.slice(0, 400));
    if (/undefined|NaN|notes\.|\{(tag|date|branch|repo)\}/.test(notes.md)) throw new Error('texto sin resolver en las notas de la versión: ' + notes.md.slice(0, 300));
    const [nd] = await Promise.all([page.waitForEvent('download', { timeout: T(5000) }), page.click('#notes-save')]);
    if (!/^graphbranch-.*-notas-.*\.md$/.test(nd.suggestedFilename())) throw new Error('nombre de las notas de la versión: ' + nd.suggestedFilename());
    const ndPath = await nd.path();
    if (ndPath && readFileSync(ndPath, 'utf8') !== notes.md) throw new Error('el .md de las notas de la versión no es el borrador que se ve');
    const states = await page.evaluate(() => ({
      groups: [...document.querySelectorAll('#hl-prstates .hl-sub')].map((d) => d.querySelector('h4').textContent.trim()),
      inGroups: document.querySelectorAll('#hl-prstates .hl-sub li').length,
      open: document.querySelectorAll('#health .hl-list[data-list="prs"] li').length,
    }));
    if (!states.groups.length || states.inGroups !== states.open || states.groups.some((x) => /undefined|NaN|health\./.test(x))) throw new Error('PRs por estado en la demo: ' + JSON.stringify(states));
    // por tamaño (ítem 265): la demo trae el de cada PR, así que los tramos suman los abiertos; la lista, sin los chicos y de más a menos
    const sizes = await page.evaluate(() => {
      const box = document.querySelector('#hl-prsizes');
      const prs = document.querySelector('#health .hl-list[data-list="prs"]').closest('section').querySelector('.hl-n').textContent;
      return box && { line: box.querySelector('.hl-line').textContent, n: Number(box.querySelector('.hl-n').textContent), prs: Number(prs), none: !!box.querySelector('.hl-none'), rows: [...box.querySelectorAll('li .hl-aside')].map((e) => e.textContent.replace(/[\u2066\u2069]/g, '')) };
    });
    const tiers = /^Chicos \(menos de 200 líneas\): (\d+) · medianos \(menos de 500\): (\d+) · grandes: (\d+)$/.exec(sizes?.line || '')?.slice(1).map(Number);
    const cambios = (sizes?.rows || []).map((x) => /^\+(\d+) −(\d+) · \d+ archivos?$/.exec(x)).map((m) => (m ? Number(m[1]) + Number(m[2]) : NaN));
    if (!tiers || tiers[0] + tiers[1] + tiers[2] !== sizes.prs || sizes.n !== sizes.prs || sizes.none || cambios.length !== Math.min(8, tiers[1] + tiers[2]) || (tiers[2] > 0 && !(cambios[0] >= 500)) || cambios.some((x, i) => !(x >= 200) || x > (cambios[i - 1] ?? Infinity))) throw new Error('PRs por tamaño en la demo: ' + JSON.stringify(sizes));
    // quién revisa (ítem 267): en la historia de la demo revisan dos personas, y los bots no salen en la lista
    const revs = await page.evaluate(() => {
      const box = document.querySelector('#hl-reviewers');
      return box && { line: box.querySelector('.hl-line').textContent, rows: [...box.querySelectorAll('li')].map((e) => [e.querySelector('.hl-main').textContent, e.querySelector('.hl-aside').textContent]) };
    });
    if (!/^Pull requests revisados en las últimas 4 semanas, según la actividad cargada: [1-9]\d*$/.test(revs?.line || '') || revs.rows.length < 2 || revs.rows.some(([who, n]) => !who || /\[bot\]/.test(who) || !/^revisados: \d+ · pendientes: \d+$/.test(n))) throw new Error('quién revisa los PRs en la demo: ' + JSON.stringify(revs));
    // PRs sin revisión hace más de 7 días: los de la demo son de hace 3, así que la lista sale vacía y con su total en 0
    const unrev = await page.evaluate(() => {
      const box = document.querySelector('#hl-unreviewed');
      return box && { head: box.querySelector('h3')?.textContent.trim() || '', n: box.querySelector('.hl-n')?.textContent.trim(), rows: box.querySelectorAll('li').length, none: !!box.querySelector('.hl-none') };
    });
    if (!unrev || !unrev.head || /undefined|NaN|health\./.test(unrev.head) || unrev.n !== '0' || unrev.rows || !unrev.none) throw new Error('PRs sin revisión en la demo: ' + JSON.stringify(unrev));
    // el tiempo de ciclo por etapas (ítem 217): la historia de la demo trae dos PRs fusionados con revisión y aprobación y el de
    // Dependabot sin revisión, todos abiertos después de la actividad más vieja cargada
    const cycle = await page.evaluate(() => ({
      head: document.querySelector('#hl-cycle h3')?.textContent || '',
      stages: ['open', 'review', 'merge'].map((k) => document.querySelector(`#hl-cycle-${k}`)?.textContent || ''),
      skipped: document.querySelector('#hl-cycle-skipped')?.textContent || '',
      early: !!document.querySelector('#hl-cycle-early'),
      noReviews: !!document.querySelector('#hl-cycle-noreviews'),
    }));
    if (!/últimas 4 semanas/.test(cycle.head)) throw new Error(`el tiempo de ciclo no dice su periodo: «${cycle.head}»`);
    const stageRe = [/^De abierto a la primera revisión: mediana \d+\s\S+ · PRs medidos: (\d+)$/, /^De la primera revisión a la aprobación: mediana \d+\s\S+ · PRs medidos: (\d+)$/, /^De la aprobación a la fusión: mediana \d+\s\S+ · PRs medidos: (\d+)$/];
    const bad = cycle.stages.filter((l, i) => !(stageRe[i].exec(l)?.[1] >= 2));
    if (bad.length) throw new Error(`las etapas del tiempo de ciclo de la demo no salen con su mediana y al menos 2 PRs: ${cycle.stages.join(' | ')}`);
    if (!(/^Fusionados sin revisión: (\d+) · revisados y fusionados sin aprobación: \d+$/.exec(cycle.skipped)?.[1] >= 1)) throw new Error(`el PR de Dependabot, fusionado sin revisión, no se cuenta aparte: «${cycle.skipped}»`);
    if (cycle.early || cycle.noReviews) throw new Error(`la demo dice que le faltan revisiones: ${JSON.stringify(cycle)}`);
    // una fila de cada lista salta a su rama y cierra el panel; la de tamaños, con su propia lista
    await page.click('#health .hl-list[data-list="prSizes"] [data-go]');
    await page.waitForSelector('#health:not([open])', { state: 'attached', timeout: T(3000) });
    await page.evaluate(() => document.querySelector('#health-btn').click());
    await page.waitForSelector('#health[open] .hl-list[data-list="prs"] [data-go]', { timeout: T(3000) });
    await page.click('#health .hl-list[data-list="prs"] [data-go]');
    await page.waitForSelector('#health:not([open])', { state: 'attached', timeout: T(3000) });
  });

  await step(page, 'bitácora en vivo: la tarjeta del resumen abre el panel, se cierra, se deshace y se descarga', async () => {
    const card = await page.evaluate(() => ({ score: document.querySelector('#st-bitacora-score').textContent, label: document.querySelector('#st-bitacora-label').textContent, aria: document.querySelector('#st-bitacora').getAttribute('aria-label') || '' }));
    if (!/^\d+$/.test(card.score) || !/\d/.test(card.label) || /undefined|NaN|bitacora\./.test(card.aria + card.label)) throw new Error('tarjeta de la bitácora: ' + JSON.stringify(card));
    await page.click('#st-bitacora');
    await page.waitForSelector('#bitacora[open]', { timeout: T(3000) });
    const info = await page.evaluate(() => {
      const d = document.querySelector('#bitacora');
      const w = d.querySelector('.bt-wrap');
      return {
        secs: [...d.querySelectorAll('.bt-sec')].map((x) => x.dataset.sec),
        bars: d.querySelectorAll('.bt-col').length,
        hist: d.querySelectorAll('[data-sec="history"] tbody tr').length,
        eyebrow: d.querySelector('#bt-eyebrow').textContent,
        title: d.querySelector('#bt-title').textContent,
        text: d.textContent,
        overflow: w.scrollWidth - w.clientWidth,
      };
    });
    for (const k of ['big', 'period', 'verdict', 'findings', 'follow', 'timeline', 'next', 'history']) if (!info.secs.includes(k)) throw new Error(`falta la sección ${k}: ${info.secs.join(', ')}`);
    if (!info.bars || info.hist !== 4 || !info.title.trim() || !/5/.test(info.eyebrow)) throw new Error('panel de la bitácora: ' + JSON.stringify({ ...info, text: undefined }));
    if (/undefined|NaN|bitacora\.|status\./.test(info.text)) throw new Error('texto sin resolver en la bitácora: ' + info.text.slice(0, 160));
    if (info.overflow > 1) throw new Error(`el panel se desborda ${info.overflow}px`);
    // cerrarla guarda la n.º 5 y empieza la 6; deshacer la devuelve
    await page.click('#bt-close-btn');
    await page.waitForFunction(() => document.querySelectorAll('#bitacora [data-sec="history"] tbody tr').length === 5 && /6/.test(document.querySelector('#bt-eyebrow').textContent), null, { timeout: T(3000) });
    if (await page.isHidden('#bt-undo')) throw new Error('cerrar la bitácora no ofrece deshacer');
    await page.click('#bt-undo');
    await page.waitForFunction(() => document.querySelectorAll('#bitacora [data-sec="history"] tbody tr').length === 4 && /5/.test(document.querySelector('#bt-eyebrow').textContent), null, { timeout: T(3000) });
    const [md] = await Promise.all([page.waitForEvent('download', { timeout: T(5000) }), page.click('#bt-save')]);
    if (!/^graphbranch-demo-bitacora-.*\.md$/.test(md.suggestedFilename())) throw new Error('nombre de la bitácora en Markdown: ' + md.suggestedFilename());
    const mdText = readFileSync(await md.path(), 'utf8');
    if (!/^# .+\n/.test(mdText) || !/\n## 08 · /.test(mdText) || /undefined|NaN|bitacora\./.test(mdText)) throw new Error('Markdown de la bitácora: ' + mdText.slice(0, 160));
    const [js] = await Promise.all([page.waitForEvent('download', { timeout: T(5000) }), page.click('#bt-json')]);
    if (!/^graphbranch-demo-bitacora-.*\.json$/.test(js.suggestedFilename())) throw new Error('nombre del estado.json: ' + js.suggestedFilename());
    const st = JSON.parse(readFileSync(await js.path(), 'utf8'));
    if (st.esquema !== 1 || st.bitacora !== 5 || st.historial?.length !== 5 || st.anteriores?.length !== 4 || !st.nota?.total) throw new Error('estado.json de la bitácora: ' + JSON.stringify(st).slice(0, 200));
    await page.keyboard.press('Escape');
    await page.waitForSelector('#bitacora:not([open])', { state: 'attached', timeout: T(3000) });
    if (!(await page.evaluate(() => document.activeElement?.id === 'st-bitacora'))) throw new Error('al cerrar el panel, el foco no vuelve a la tarjeta');
  });

  await step(page, 'selector de idioma: el idioma elegido se ve junto al globo y cambia con él', async () => {
    const ver = () => page.evaluate(() => ({ code: document.querySelector('#lang-code')?.textContent, visible: !!document.querySelector('#lang-code')?.checkVisibility(), locale: GB.i18n.locale }));
    let v = await ver();
    if (!v.visible || v.code !== v.locale.toUpperCase()) throw new Error(`junto al globo se ve «${v.code}» (${v.visible ? 'a la vista' : 'escondido'}) con el idioma ${v.locale}`);
    const antes = v.locale;
    const otro = antes === 'de' ? 'fr' : 'de';
    await page.selectOption('#lang-select', otro);
    await page.waitForFunction((o) => GB.i18n.locale === o, otro, { timeout: T(5000) });
    v = await ver();
    if (v.code !== otro.toUpperCase()) throw new Error(`tras elegir ${otro}, junto al globo dice «${v.code}»`);
    await page.selectOption('#lang-select', antes);
    await page.waitForFunction((o) => GB.i18n.locale === o, antes, { timeout: T(5000) });
  });

  await step(page, 'nivel y misión del día: apagados sobre el grafo de entrada, se encienden desde Trofeos y se recuerdan', async () => {
    const franja = () => page.evaluate(() => !!document.querySelector('#game-strip')?.checkVisibility());
    if (await franja()) throw new Error('de entrada, el nivel y la misión se ven sobre el grafo');
    await clickMas(page, '#trophy-btn');
    await page.waitForSelector('#trophies[open]', { timeout: T(3000) });
    if (!(await page.isChecked('#game-enable'))) throw new Error('la capa de juego (logros y avisos) quedó apagada');
    if (await page.isChecked('#game-strip-show')) throw new Error('la casilla de la franja viene marcada');
    await page.check('#game-strip-show');
    if (!(await franja())) throw new Error('marcar la casilla no muestra el nivel y la misión');
    await page.reload();
    await loaded(page);
    if (!(await franja())) throw new Error('la franja no se recuerda al recargar');
    await clickMas(page, '#trophy-btn');
    await page.waitForSelector('#trophies[open]', { timeout: T(3000) });
    await page.uncheck('#game-strip-show');
    await page.keyboard.press('Escape');
    if (await franja()) throw new Error('desmarcar la casilla no esconde la franja');
  });

  await step(page, 'la demo no se clona: «Clonar o abrir» no se ofrece', async () => {
    if (!(await page.$eval('#clone-btn', (b) => b.hidden)) || (await page.$('.tip-switch, .tip-worktree, .tip-codespace, .tip-webeditor'))) throw new Error('la demo ofrece clonar un repo que no existe');
    if (!(await page.$eval('#qr-btn', (b) => b.hidden))) throw new Error('la demo ofrece un QR de un repo que no existe');
  });

  await step(page, 'menú «Más»: lo secundario de la barra va con su nombre a la vista y se cierra con Esc, al elegir o con un clic afuera', async () => {
    const ids = ['health-btn', 'agents-btn', 'constellation-btn', 'trophy-btn', 'loop-btn'];
    const fuera = await page.evaluate((ids) => ids.filter((id) => !document.getElementById(id)?.closest('#more-menu')), ids);
    if (fuera.length) throw new Error('siguen sueltos en la barra: ' + fuera.join(', '));
    if (await page.isVisible('#health-btn')) throw new Error('con el menú cerrado se ve «Salud del repo»');
    const rotulo = (await page.innerText('#more-btn')).trim();
    if (!rotulo || /ctl\./.test(rotulo)) throw new Error(`el botón «Más» no tiene texto a la vista: «${rotulo}»`);
    await page.click('#more-btn');
    await page.waitForSelector('#more-panel', { state: 'visible', timeout: T(3000) });
    const items = await page.evaluate(() => [...document.querySelectorAll('#more-panel button:not([hidden])')].map((b) => ({ id: b.id, texto: b.innerText.trim(), nombre: b.getAttribute('aria-label') || '' })));
    if (items.length < ids.length) throw new Error('el menú muestra ' + items.length + ' acciones');
    for (const it of items) {
      if (!it.texto || /\.\w+$/.test(it.texto)) throw new Error(`${it.id} sin nombre a la vista: «${it.texto}»`);
      if (!it.nombre.toLowerCase().includes(it.texto.split('\n')[0].toLowerCase())) throw new Error(`${it.id}: su nombre «${it.nombre}» no contiene lo que se ve «${it.texto}» (WCAG 2.5.3)`);
    }
    await page.focus('#health-btn');
    await page.keyboard.press('Escape');
    if (await page.evaluate(() => document.querySelector('#more-menu').open)) throw new Error('Esc no cierra el menú');
    if (!(await page.evaluate(() => document.activeElement?.id === 'more-btn'))) throw new Error('al cerrar con Esc, el foco no vuelve a «Más»');
    await page.click('#more-btn');
    await page.click('#st-branches');
    if (await page.evaluate(() => document.querySelector('#more-menu').open)) throw new Error('un clic afuera no cierra el menú');
    await clickMas(page, '#agents-btn');
    if (await page.evaluate(() => document.querySelector('#more-menu').open)) throw new Error('al elegir una acción, el menú sigue abierto');
    if (!(await page.evaluate(() => document.activeElement?.id === 'more-btn' || !!document.activeElement?.closest('#agents')))) throw new Error('al elegir una acción sin diálogo, el foco se pierde');
    await clickMas(page, '#agents-btn');
  });

  await step(page, 'prompt del loop autónomo: se arma con el repo, el objetivo y la rama de release, y se guarda', async () => {
    await clickMas(page, '#loop-btn');
    await page.waitForSelector('#loop-prompt[open]', { timeout: T(3000) });
    await page.fill('#lp-repo', 'acme/orbita');
    await page.fill('#lp-integration', 'dev');
    await page.fill('#lp-release', 'main');
    await page.fill('#lp-goal', 'Un panel de envíos para bodegas.');
    const info = await page.evaluate(() => ({
      text: document.querySelector('#lp-text').value,
      size: document.querySelector('#lp-size').textContent,
      overflow: (() => { const f = document.querySelector('#lp-form'); return f.scrollWidth - f.clientWidth; })(),
      saved: Object.keys(localStorage).filter((k) => k.includes('loopPrompt')).length,
    }));
    for (const want of ['`acme/orbita`', 'origin/dev', '`main`', 'Un panel de envíos para bodegas.', '@acme', 'LOOP.md']) if (!info.text.includes(want)) throw new Error(`el prompt no lleva ${want}`);
    if (/\$\{|undefined|NaN/.test(info.text) || /undefined|NaN|loopPrompt\./.test(info.size)) throw new Error('prompt a medio armar: ' + info.size + ' ' + info.text.slice(0, 80));
    if (info.overflow > 1) throw new Error(`el panel se desborda ${info.overflow}px`);
    if (info.saved) throw new Error('lo escrito en la demo no debería guardarse');
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: T(5000) }), page.click('#lp-save')]);
    if (!/^graphbranch-acme-orbita-loop-.*\.md$/.test(dl.suggestedFilename())) throw new Error('nombre del prompt guardado: ' + dl.suggestedFilename());
    if (readFileSync(await dl.path(), 'utf8') !== info.text) throw new Error('el .md guardado no es el prompt que se ve');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#loop-prompt:not([open])', { state: 'attached', timeout: T(3000) });
    if (!(await page.evaluate(() => document.activeElement?.id === 'more-btn'))) throw new Error('al cerrar, el foco no vuelve al botón «Más» de donde salió');
    // también se llega desde la bitácora
    await page.click('#st-bitacora');
    await page.waitForSelector('#bitacora[open]', { timeout: T(3000) });
    await page.click('#bt-loop');
    await page.waitForSelector('#loop-prompt[open]', { timeout: T(3000) });
    if (await page.evaluate(() => document.querySelector('#bitacora').open)) throw new Error('la bitácora sigue abierta debajo del prompt');
    await page.click('#lp-close');
    await page.waitForSelector('#loop-prompt:not([open])', { state: 'attached', timeout: T(3000) });
  });

  // la región viva dice al abrir los tags, releases y forks; si la demo publica antes de leerla ya dice «Novedades»
  await step(page, 'vista de texto: árbol con teclado, nombres accesibles y Enter lleva al grafo', () => quietaConPr(page, async () => {
    await page.click('#textview-btn');
    await page.waitForSelector('#textview[open]', { timeout: T(3000) });
    const info = await page.evaluate(() => {
      const d = document.querySelector('#textview');
      const tree = d.querySelector('[role="tree"]');
      const items = [...d.querySelectorAll('[role="treeitem"]')];
      return {
        tree: !!tree,
        treeHelp: tree && document.getElementById(tree.getAttribute('aria-describedby') || '-')?.textContent.trim(),
        bodyDescribed: document.querySelector('#textview-body').hasAttribute('aria-describedby'),
        branches: d.querySelectorAll('.tv-branch').length,
        unnamed: items.filter((n) => !n.getAttribute('aria-label')).length,
        focusInTree: tree && tree.contains(document.activeElement),
        text: d.textContent,
        overflow: d.querySelector('.tr-wrap').scrollWidth - d.querySelector('.tr-wrap').clientWidth,
      };
    });
    if (!info.tree || info.branches < 2) throw new Error(`árbol incompleto: ${info.branches} ramas`);
    if (info.unnamed) throw new Error(`${info.unnamed} nodos sin nombre accesible`);
    if (!info.treeHelp || info.bodyDescribed) throw new Error(`las teclas del árbol no se describen en el árbol: ${JSON.stringify({ help: info.treeHelp, body: info.bodyDescribed })}`);
    if (!info.focusInTree) throw new Error('al abrir, el foco no está en el árbol');
    if (/undefined|NaN|textview\./.test(info.text)) throw new Error('texto sin resolver: ' + info.text.slice(0, 120));
    if (info.overflow > 1) throw new Error(`el panel se desborda ${info.overflow}px`);
    // la marca «CI fallando» de una rama (si la demo tiene alguna con el CI en rojo) también está en su nombre accesible
    const ciMarks = await page.evaluate(() => [...document.querySelectorAll('#textview .tv-ci-fail')].map((n) => ({ tag: n.textContent.replace(/^✗\s*/, ''), label: n.closest('[role="treeitem"]').getAttribute('aria-label') })));
    for (const m of ciMarks) if (!m.tag || !m.label.includes(m.tag)) throw new Error('«CI fallando» no está en el nombre accesible: ' + JSON.stringify(m));
    // las marcas de una rama y la nota de un commit ya van en el nombre accesible de su nodo: no se leen dos veces
    const loud = await page.evaluate(() => [...document.querySelectorAll('#textview [role="treeitem"][aria-label] :is(.tv-tag, .tv-aside)')].filter((n) => !n.closest('[aria-hidden="true"]')).map((n) => n.className + ': ' + n.textContent));
    if (loud.length) throw new Error('marcas que el lector leería dos veces (sin aria-hidden): ' + loud.slice(0, 3).join(' | '));
    // los commits con tag lo dicen en su nombre accesible («tag v1.0.0») y la región viva cuenta cuántos hay al abrir
    const marks = await page.evaluate(() => {
      const commits = [...document.querySelectorAll('#textview .tv-commit')];
      return {
        marked: commits.filter((n) => /\bv\d/.test(n.querySelector('.tv-aside').textContent)).length,
        named: commits.filter((n) => /\b(tag|release) v\d/.test(n.getAttribute('aria-label'))).length,
        released: commits.filter((n) => /\brelease v\d/.test(n.getAttribute('aria-label'))).length,
        live: document.querySelector('#textview-live').textContent,
      };
    });
    if (marks.marked !== marks.named) throw new Error(`commits con tag sin decirlo en su nombre accesible: ${marks.marked} vs ${marks.named}`);
    // la demo publica v1.4.0 como release sobre un commit con ese tag: se dice «release» en su nombre y la región viva lo cuenta
    if (!marks.released || !/Commits con release: \d+(\. PRs abiertos con CI fallando: \d+)?(\. Forks activos: \d+)?$/.test(marks.live)) throw new Error(`el release de la demo no se dice (${marks.released}): ${marks.live}`);
    if (marks.marked && !/^Commits con tag: \d+/.test(marks.live)) throw new Error('la región viva no cuenta los commits con tag: ' + marks.live);
    // los 2 forks activos de la demo salen como lista de enlaces aparte del árbol, el más reciente primero, y la región viva los cuenta
    const forks = await page.evaluate(() => ({
      rows: [...document.querySelectorAll('#textview .tv-forks a.tv-fork[href^="https://"][rel~="noopener"]')].map((a) => a.getAttribute('aria-label')),
      inTree: !!document.querySelector('#textview [role="tree"] .tv-forks'),
      live: document.querySelector('#textview-live').textContent,
    }));
    if (forks.rows.length !== 2 || !/^maya-dev\/orbita, /.test(forks.rows[0]) || !/^lucas-r\/orbita, /.test(forks.rows[1]) || forks.inTree) throw new Error('la vista de texto no lista los 2 forks de la demo: ' + JSON.stringify(forks));
    if (!/Forks activos: 2$/.test(forks.live)) throw new Error('la región viva no cuenta los forks: ' + forks.live);
    // los PRs abiertos ya cargados se dicen en el nombre accesible de su rama («PRs abiertos: n») y coinciden con el chip visible
    const prs = await page.evaluate(() => {
      const bs = [...document.querySelectorAll('#textview .tv-branch')];
      const named = bs.filter((n) => /PRs abiertos: \d+/.test(n.getAttribute('aria-label')));
      return { named: named.length, chips: bs.filter((n) => /PRs abiertos: \d+/.test(n.querySelector('.tv-head').textContent)).length, total: bs.reduce((a, n) => a + (Number((n.getAttribute('aria-label').match(/PRs abiertos: (\d+)/) || [])[1]) || 0), 0) };
    });
    if (!prs.named || prs.named !== prs.chips || !prs.total) throw new Error('la vista de texto no dice los PRs abiertos de cada rama: ' + JSON.stringify(prs));
    // la demo trae todos sus PRs abiertos: cada rama que no es la por defecto, sin PR abierto y sin fusionar lo dice
    // («sin PR abierto») en su nombre accesible, y ninguna con PRs abiertos, fusionada o la por defecto lo dice. Que haya
    // alguna así depende de la demo: a esta altura a veces ya abrió PR para todas (con la demo quieta y ninguna mal
    // marcada, falló 3 veces así); la regla, con datos fijos, está en tools/textview.test.mjs
    const noPr = await page.$$eval('#textview .tv-branch', (bs) => bs.map((n) => n.getAttribute('aria-label')).map((l) => ({ l, says: /, sin PR abierto,/.test(l), should: !/, rama por defecto|, PRs abiertos: \d+|, fusionada/.test(l) })));
    const badNoPr = noPr.filter((r) => r.says !== r.should);
    if (badNoPr.length) throw new Error('la vista de texto no dice qué ramas no tienen PR abierto: ' + JSON.stringify(badNoPr.slice(0, 3).map((r) => r.l)));
    // cada rama dice en su nombre accesible quién hizo el commit de su punta, el mismo autor que dice su primer commit
    const tips = await page.$$eval('#textview .tv-branch', (bs) => bs.map((n) => ({ branch: n.dataset.branch, label: n.getAttribute('aria-label'), first: n.querySelector('.tv-commit')?.getAttribute('aria-label') || '' })));
    // el autor del primer commit (la punta) sale de su nombre «mensaje, de Autor, hace…» y la rama lo dice entero, seguido de una coma
    const badTips = tips.filter((r) => !r.first || !r.first.split(', ').some((p) => p.startsWith('de ') && r.label.includes(`, último commit ${p}, `)));
    if (!tips.length || badTips.length) throw new Error('la vista de texto no dice el autor de la punta de cada rama: ' + JSON.stringify(badTips.slice(0, 3)));
    // la historia de la demo es de los últimos días: ninguna rama está quieta (la que sí, en «Vista de texto: ramas quietas»)
    const quiet = await page.$$eval('#textview .tv-branch', (bs) => bs.filter((n) => /sin actividad/.test(n.getAttribute('aria-label') + n.querySelector('.tv-head').textContent)).map((n) => n.dataset.branch));
    if (quiet.length) throw new Error('la vista de texto dice sin actividad ramas de la demo con commits de esta semana: ' + quiet.join(', '));
    // una rama ya fusionada en la por defecto lo dice en su nombre y con una marca (la demo no deja ninguna sin borrar:
    // el árbol se monta aparte con una historia fija, sin tocar la de la página)
    const mergedBr = await page.evaluate(() => {
      const c = (sha, parents, date) => [sha, { sha, parents, message: sha, date, author: { name: 'Ana' } }];
      const data = { repo: { defaultBranch: 'main' }, commits: new Map([c('a', [], 1), c('b', ['a'], 2), c('m', ['b', 'f'], 4), c('f', ['b'], 3), c('g', ['m'], 5)]), branches: new Map([['main', { name: 'main', sha: 'm', isDefault: true }], ['hecha', { name: 'hecha', sha: 'f' }], ['viva', { name: 'viva', sha: 'g' }]]) };
      const box = document.createElement('div');
      const view = GB.textview.mount(box, { text: (k, p) => GB.i18n.t(k, p), ago: () => "", onGo() {} });
      view.render(GB.textview.build(data, { now: 6 }));
      return [...box.querySelectorAll('.tv-branch')].map((n) => ({ b: n.dataset.branch, label: /fusionada en la rama por defecto/.test(n.getAttribute('aria-label')), chip: /fusionada en la rama por defecto/.test(n.querySelector('.tv-head').textContent) }));
    });
    const gotMerged = mergedBr.filter((m) => m.label || m.chip);
    if (gotMerged.length !== 1 || gotMerged[0].b !== 'hecha' || !gotMerged[0].label || !gotMerged[0].chip) throw new Error('la vista de texto no dice la rama fusionada: ' + JSON.stringify(mergedBr));
    // los PRs en borrador: su rama lo dice en su nombre accesible y con una marca («PRs en borrador: n»), y la lista del CI
    // en rojo lo dice tras el PR (árbol montado aparte, con PRs fijos: en la demo un borrador puede pasar a listo)
    const drafts = await page.evaluate(() => {
      const c = (sha, parents, date) => [sha, { sha, parents, message: sha, date, author: { name: 'Ana' } }];
      const data = { repo: { defaultBranch: 'main' }, commits: new Map([c('a', [], 1), c('f', ['a'], 2), c('g', ['a'], 3)]), branches: new Map([['main', { name: 'main', sha: 'a', isDefault: true }], ['wip', { name: 'wip', sha: 'f' }], ['lista', { name: 'lista', sha: 'g' }]]),
        pulls: new Map([[21, { number: 21, title: 'a medias', head: 'wip', sameRepo: true, draft: true, ci: 'failure' }], [22, { number: 22, title: 'lista', head: 'lista', sameRepo: true, draft: false, ci: 'failure' }]]) };
      const box = document.createElement('div');
      const view = GB.textview.mount(box, { text: (k, p) => GB.i18n.t(k, p), ago: () => "", onGo() {} });
      view.render(GB.textview.build(data, { now: 6 }));
      return {
        branches: [...box.querySelectorAll('.tv-branch')].map((n) => ({ b: n.dataset.branch, label: /, PRs en borrador: 1,/.test(n.getAttribute('aria-label')), chip: /PRs en borrador: 1/.test(n.querySelector('.tv-head').textContent) })),
        ci: [...box.querySelectorAll('.tv-cipulls .tv-name')].map((n) => n.textContent),
      };
    });
    const gotDrafts = drafts.branches.filter((m) => m.label || m.chip);
    if (gotDrafts.length !== 1 || gotDrafts[0].b !== 'wip' || !gotDrafts[0].label || !gotDrafts[0].chip) throw new Error('la vista de texto no dice la rama con un PR en borrador: ' + JSON.stringify(drafts));
    if (drafts.ci.length !== 2 || !/^#22 lista, rama lista$/.test(drafts.ci[0]) || !/^#21 a medias, rama wip, en borrador$/.test(drafts.ci[1])) throw new Error('la lista del CI en rojo no marca el PR en borrador: ' + JSON.stringify(drafts.ci));
    // los PRs aprobados: su rama lo dice en su nombre accesible y con una marca («PRs aprobados: n»); un borrador
    // aprobado cuenta como borrador (árbol montado aparte, con PRs fijos: en la demo una revisión cambia el estado)
    const approvedBr = await page.evaluate(() => {
      const c = (sha, parents, date) => [sha, { sha, parents, message: sha, date, author: { name: 'Ana' } }];
      const data = { repo: { defaultBranch: 'main' }, commits: new Map([c('a', [], 1), c('f', ['a'], 2), c('g', ['a'], 3)]), branches: new Map([['main', { name: 'main', sha: 'a', isDefault: true }], ['lista', { name: 'lista', sha: 'f' }], ['espera', { name: 'espera', sha: 'g' }]]),
        pulls: new Map([[31, { number: 31, title: 'uno', head: 'lista', sameRepo: true, review: 'approved' }], [32, { number: 32, title: 'dos', head: 'lista', sameRepo: true, review: 'approved' }], [33, { number: 33, title: 'tres', head: 'espera', sameRepo: true, review: 'changes' }], [34, { number: 34, title: 'cuatro', head: 'espera', sameRepo: true, draft: true, review: 'approved' }]]) };
      const box = document.createElement('div');
      const view = GB.textview.mount(box, { text: (k, p) => GB.i18n.t(k, p), ago: () => "", onGo() {} });
      view.render(GB.textview.build(data, { now: 6 }));
      return [...box.querySelectorAll('.tv-branch')].map((n) => ({ b: n.dataset.branch, label: (n.getAttribute('aria-label').match(/, PRs aprobados: (\d+),/) || [])[1] || '', chip: (n.querySelector('.tv-head').textContent.match(/PRs aprobados: (\d+)/) || [])[1] || '' }));
    });
    if (JSON.stringify(approvedBr.filter((m) => m.label || m.chip)) !== JSON.stringify([{ b: 'lista', label: '2', chip: '2' }])) throw new Error('la vista de texto no dice los PRs aprobados de cada rama: ' + JSON.stringify(approvedBr));
    // los PRs abiertos con el CI en rojo salen en una lista aparte del árbol (árbol montado aparte, con PRs fijos): el de
    // url https es un enlace, el otro solo texto, el título entra como texto y la región viva los cuenta
    const ciPulls = await page.evaluate(() => {
      const c = (sha, parents, date) => [sha, { sha, parents, message: sha, date, author: { name: 'Ana' } }];
      const data = { repo: { defaultBranch: 'main' }, commits: new Map([c('a', [], 1), c('f', ['a'], 2)]), branches: new Map([['main', { name: 'main', sha: 'a', isDefault: true }], ['roja', { name: 'roja', sha: 'f' }]]), ci: new Map([['roja', 'failure']]),
        pulls: new Map([[12, { number: 12, title: '<img src=x onerror=alert(1)> arregla', head: 'roja', sameRepo: true, url: 'https://github.com/o/r/pull/12' }], [13, { number: 13, title: 'sin enlace', head: 'roja', sameRepo: true, url: null }], [14, { number: 14, title: 'verde', head: 'main', sameRepo: true, ci: 'success' }]]) };
      const box = document.createElement('div');
      const live = document.createElement('div');
      const view = GB.textview.mount(box, { text: (k, p) => GB.i18n.t(k, p), ago: () => "", onGo() {}, live });
      view.render(GB.textview.build(data, { now: 6 }));
      const sec = box.querySelector('.tv-cipulls');
      return { h: sec?.querySelector('h3')?.textContent, labelled: sec?.getAttribute('aria-labelledby') === sec?.querySelector('h3')?.id, rows: [...(sec?.querySelectorAll('li > .tv-cipull') || [])].map((n) => ({ tag: n.tagName, href: n.getAttribute('href'), rel: n.getAttribute('rel'), txt: n.querySelector('.tv-name').textContent })), img: box.querySelectorAll('img').length, inTree: !!box.querySelector('[role="tree"] .tv-cipulls'), live: live.textContent };
    });
    if (ciPulls.h !== 'PRs abiertos con CI fallando: 2' || !ciPulls.labelled || ciPulls.inTree || ciPulls.img || ciPulls.rows.length !== 2) throw new Error('la vista de texto no lista los PRs con CI fallido: ' + JSON.stringify(ciPulls));
    if (ciPulls.rows[0].tag !== 'SPAN' || ciPulls.rows[0].txt !== '#13 sin enlace, rama roja' || ciPulls.rows[1].tag !== 'A' || ciPulls.rows[1].href !== 'https://github.com/o/r/pull/12' || !/noopener/.test(ciPulls.rows[1].rel) || ciPulls.rows[1].txt !== '#12 <img src=x onerror=alert(1)> arregla, rama roja') throw new Error('los PRs con CI fallido no salen como deben: ' + JSON.stringify(ciPulls.rows));
    if (!/PRs abiertos con CI fallando: 2$/.test(ciPulls.live)) throw new Error('la región viva no cuenta los PRs con CI fallido: ' + ciPulls.live);
    // y en la demo: si hay algún PR abierto con el CI en rojo, su lista dice cuántos son y trae esas filas, fuera del árbol
    const demoCi = await page.evaluate(() => ({ rows: document.querySelectorAll('#textview .tv-cipulls .tv-cipull').length, h: document.querySelector('#textview .tv-cipulls h3')?.textContent || '', inTree: !!document.querySelector('#textview [role="tree"] .tv-cipulls') }));
    if (demoCi.h && (demoCi.inTree || !/^PRs abiertos con CI fallando: \d+$/.test(demoCi.h) || Math.min(Number(demoCi.h.match(/\d+$/)[0]), 20) !== demoCi.rows)) throw new Error('la lista de PRs con CI fallido de la demo no coincide con su título: ' + JSON.stringify(demoCi));
    // la rama por defecto viene abierta: ↓ baja a su primer commit; ← sube a la rama y otra ← la cierra
    await page.keyboard.press('ArrowDown');
    const onCommit = await page.evaluate(() => document.activeElement.classList.contains('tv-commit'));
    if (!onCommit) throw new Error('↓ no baja al primer commit de la rama abierta');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    const closed = await page.evaluate(() => document.activeElement.classList.contains('tv-branch') && document.activeElement.getAttribute('aria-expanded'));
    if (closed !== 'false') throw new Error('← no cierra la rama');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#textview:not([open])', { state: 'attached', timeout: T(3000) });
  }));

  // cuenta las ramas antes y después de cada tecla: una rama nueva de la demo a mitad lo descuadra
  await step(page, 'vista de texto: H oculta una rama, S la deja sola y el foco y el aviso siguen en el árbol', () => quieta(page, async () => {
    await page.click('#textview-btn');
    await page.waitForSelector('#textview[open]', { timeout: T(3000) });
    const names = () => page.$$eval('#textview .tv-branch', (bs) => bs.map((n) => n.dataset.branch));
    const before = await names();
    if (before.length < 3) throw new Error('la demo trae menos de 3 ramas: ' + before.join(', '));
    const target = before[1];
    const btns = await page.$$eval(`#textview .tv-branch[data-branch="${target}"] .tv-act`, (bs) => bs.map((b) => b.getAttribute('aria-label')));
    const defBtns = await page.$$eval('#textview .tv-branch:first-child .tv-act', (bs) => bs.length);
    if (btns.length !== 2 || btns.some((l) => !l || !l.includes(target)) || defBtns) throw new Error('botones de ocultar mal: ' + JSON.stringify({ btns, defBtns }));
    await page.evaluate((n) => document.querySelector(`#textview .tv-branch[data-branch="${n}"]`).focus(), target);
    await page.keyboard.press('h');
    const after = await names();
    const st = await page.evaluate(() => ({ live: document.querySelector('#textview-live').textContent, scope: document.querySelector('#textview-scope').textContent, hiddenScope: document.querySelector('#textview-scope').hidden, inTree: !!document.activeElement.closest('#textview [role="tree"]'), url: location.search }));
    if (after.includes(target) || after.length !== before.length - 1) throw new Error('H no oculta la rama: ' + JSON.stringify({ before, after }));
    if (!st.live.includes(target) || st.hiddenScope || !st.scope || !st.inTree || !st.url.includes('ocultar=')) throw new Error('H no avisa, no deja el foco en el árbol o no actualiza la nota: ' + JSON.stringify(st));
    // «solo esta» sobre la siguiente, y repetirlo las vuelve a mostrar todas (menos la oculta antes, que sigue oculta)
    const other = after[1];
    await page.evaluate((n) => document.querySelector(`#textview .tv-branch[data-branch="${n}"]`).focus(), other);
    await page.keyboard.press('s');
    const solo = await names();
    if (solo.length !== 2 || !solo.includes(other)) throw new Error('S no deja la rama sola: ' + solo.join(', '));
    await page.keyboard.press('s');
    if ((await names()).length !== before.length) throw new Error('repetir S no vuelve a mostrar las ramas');
    // «Ver todas las ramas»: oculta sin botón visible; con una rama oculta aparece, y la tecla A y el botón las devuelven
    const showAll = () => page.evaluate(() => ({ hidden: document.querySelector('#textview-showall').hidden, inTree: !!document.activeElement.closest('#textview [role="tree"]'), live: document.querySelector('#textview-live').textContent }));
    if (!(await showAll()).hidden) throw new Error('«Ver todas las ramas» se ve sin ramas ocultas');
    await page.evaluate((n) => document.querySelector(`#textview .tv-branch[data-branch="${n}"]`).focus(), target);
    await page.keyboard.press('h');
    const hid = await showAll();
    if (hid.hidden || (await names()).length !== before.length - 1) throw new Error('con una rama oculta no aparece «Ver todas las ramas»: ' + JSON.stringify(hid));
    await page.keyboard.press('a');
    const viaKey = await showAll();
    if ((await names()).length !== before.length || !viaKey.hidden || !viaKey.inTree || !viaKey.live) throw new Error('A no vuelve a mostrar todas las ramas o pierde el foco: ' + JSON.stringify(viaKey));
    await page.keyboard.press('h');
    await page.click('#textview-showall');
    const viaBtn = await showAll();
    if ((await names()).length !== before.length || !viaBtn.hidden || !viaBtn.inTree || new URL(page.url()).search.includes('ocultar=')) throw new Error('el botón no vuelve a mostrar todas las ramas: ' + JSON.stringify(viaBtn));
    await page.keyboard.press('Escape');
    await page.waitForSelector('#textview:not([open])', { state: 'attached', timeout: T(3000) });
    await page.evaluate(() => document.querySelector('#branch-view-reset').click()); // la demo vuelve a verse entera para lo que sigue
  }));

  await step(page, 'vista de texto: filtra por rama y avisa en la región viva de lo nuevo sin repetir', async () => {
    // se abre con la demo en pausa: con la máquina cargada abrir tarda de 4 a 7 s, y un commit que llega en ese tiempo
    // es una novedad de verdad y no algo viejo anunciado al abrir (pendiente 1: `al abrir, la región viva ya anuncia
    // algo más…: Novedades: 0 ramas, 2 commits`; 5 de 30 aperturas con carga 10 en 2 CPU, y 0 de 30 en pausa, iteración 307)
    let live = null;
    await quieta(page, async () => {
      await page.click('#textview-btn');
      await page.waitForSelector('#textview[open]', { timeout: T(3000) });
      live = await page.evaluate(() => {
        const l = document.querySelector('#textview-live');
        return { role: l.getAttribute('role'), polite: l.getAttribute('aria-live'), text: l.textContent };
      });
    });
    if (live.role !== 'status' || live.polite !== 'polite') throw new Error('la región viva no es role=status polite');
    if (live.text && !/^Commits con tag: \d+(\. Commits con release: \d+)?(\. PRs abiertos con CI fallando: \d+)?(\. Forks activos: \d+)?$/.test(live.text)) throw new Error('al abrir, la región viva ya anuncia algo más que los tags y releases: ' + live.text);
    // filtro: un nombre que no existe vacía el árbol; el de la primera rama lo deja con esa rama
    const first = await page.evaluate(() => document.querySelector('#textview .tv-branch').dataset.branch);
    await page.fill('#textview-filter', 'zzz-no-existe');
    if (await page.locator('#textview .tv-branch').count()) throw new Error('el filtro no oculta las ramas que no coinciden');
    await page.fill('#textview-filter', first.slice(0, 3).toUpperCase());
    const kept = await page.evaluate(() => [...document.querySelectorAll('#textview .tv-branch')].map((n) => n.dataset.branch));
    if (!kept.includes(first)) throw new Error(`el filtro quitó la rama ${first}: ${kept.join(', ')}`);
    await page.fill('#textview-filter', '');
    // la demo trae commits cada 3 a 7 s: la región viva avisa de los nuevos, una sola vez cada uno
    await page.waitForFunction(() => /^Novedades: \d+ ramas, \d+ commits$/.test(document.querySelector('#textview-live').textContent), null, { timeout: T(20000) });
    const said = await page.evaluate(() => document.querySelector('#textview-live').textContent);
    if (/undefined|NaN|textview\./.test(said)) throw new Error('texto sin resolver en la región viva: ' + said);
    const unnamed = await page.evaluate(() => [...document.querySelectorAll('#textview [role="treeitem"]')].filter((n) => !n.getAttribute('aria-label')).length);
    if (unnamed) throw new Error(`${unnamed} nodos sin nombre accesible tras la actualización en vivo`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('#textview:not([open])', { state: 'attached', timeout: T(3000) });
  });

  await step(page, 'paleta de comandos: Ctrl+K abre la lista, filtra con teclado, Enter acciona y Esc cierra', async () => {
    await page.keyboard.press('Control+k');
    await page.waitForSelector('#cmdk[open]', { timeout: T(3000) });
    const first = await page.evaluate(() => ({
      focus: document.activeElement?.id === 'cmdk-input',
      opts: document.querySelectorAll('#cmdk .ck-opt').length,
      name: !!document.querySelector('#cmdk-input').getAttribute('aria-label') && !/cmdk\./.test(document.querySelector('#cmdk-input').getAttribute('aria-label')),
      text: document.querySelector('#cmdk').textContent,
    }));
    if (!first.focus) throw new Error('al abrir, el foco no está en el campo de la paleta');
    if (first.opts < 5) throw new Error(`la paleta lista ${first.opts} acciones`);
    if (!first.name || /cmdk\./.test(first.text)) throw new Error('texto sin resolver en la paleta');
    await page.fill('#cmdk-input', 'zzzz-no-existe');
    if (await page.evaluate(() => document.querySelectorAll('#cmdk .ck-opt').length)) throw new Error('sin coincidencias no debería listar nada');
    await page.fill('#cmdk-input', '');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#cmdk:not([open])', { state: 'attached', timeout: T(3000) });
    await page.keyboard.press('Control+k');
    await page.waitForSelector('#cmdk[open]', { timeout: T(3000) });
    await page.fill('#cmdk-input', await page.evaluate(() => document.querySelector('#search-btn').getAttribute('aria-label')));
    await page.keyboard.press('Enter');
    await page.waitForSelector('#search[open]', { timeout: T(3000) });
    if (await page.evaluate(() => document.querySelector('#cmdk').open)) throw new Error('la paleta sigue abierta tras accionar');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#search:not([open])', { state: 'attached', timeout: T(3000) });
  });

  await step(page, 'barra superior: tres grupos y un botón que abre la paleta de comandos, con su atajo a la vista', async () => {
    const bar = await page.evaluate(() => ({
      seps: document.querySelectorAll('.controls > .ctl-sep').length,
      kbd: document.querySelector('#cmdk-kbd')?.textContent || '',
      kbdShown: !!document.querySelector('#cmdk-kbd')?.checkVisibility?.(),
      name: document.querySelector('#cmdk-btn')?.getAttribute('aria-label') || '',
    }));
    if (bar.seps !== 2) throw new Error(`la barra tiene ${bar.seps} separadores (se esperan 2: en vivo · explorar · preferencias)`);
    if (!bar.kbdShown || !/K$/.test(bar.kbd)) throw new Error(`el atajo no se ve junto al botón: «${bar.kbd}»`);
    if (!bar.name || /cmdk\./.test(bar.name)) throw new Error(`el botón de la paleta sin nombre traducido: «${bar.name}»`);
    await page.click('#cmdk-btn');
    await page.waitForSelector('#cmdk[open]', { timeout: T(3000) });
    if (!(await page.evaluate(() => document.activeElement?.id === 'cmdk-input'))) throw new Error('al abrir con el botón, el foco no está en el campo');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#cmdk:not([open])', { state: 'attached', timeout: T(3000) });
    if (!(await page.evaluate(() => document.activeElement?.id === 'cmdk-btn'))) throw new Error('al cerrar, el foco no vuelve al botón de la paleta');
  });

  await step(page, 'panel de actividad: su borde se mueve con el teclado y el ratón, se pliega a una franja que cuenta lo nuevo y se recuerda', async () => {
    const width = () => page.evaluate(() => Math.round(document.querySelector('#feed-panel').getBoundingClientRect().width));
    const stored = (k) => page.evaluate((key) => localStorage.getItem('graphbranch:' + key), k);
    const w0 = await width();
    await page.focus('#feed-resize');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    const w1 = await width();
    if (Math.abs(w1 - (w0 + 48)) > 2) throw new Error(`dos flechas a la izquierda: ${w0} → ${w1} px (se esperaban ${w0 + 48})`);
    const now = await page.evaluate(() => Number(document.querySelector('#feed-resize').getAttribute('aria-valuenow')));
    if (Math.abs(now - w1) > 2) throw new Error(`aria-valuenow dice ${now} y el panel mide ${w1}`);
    await page.keyboard.press('Home');
    if (Math.abs((await width()) - 280) > 2 || (await stored('feedWidth')) !== '280') throw new Error(`Inicio no lo deja en 280 px ni lo recuerda: ${await width()} px, guardado ${await stored('feedWidth')}`);
    await page.dblclick('#feed-resize');
    if (Math.abs((await width()) - 370) > 2 || (await stored('feedWidth')) !== null) throw new Error(`doble clic no vuelve al ancho de siempre: ${await width()} px`);
    // con el ratón: el borde se arrastra 100 px hacia el grafo
    const r = await page.$eval('#feed-resize', (e) => e.getBoundingClientRect().toJSON());
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width / 2 - 100, r.y + r.height / 2, { steps: 6 });
    await page.mouse.up();
    await page.waitForFunction(() => Math.abs(document.querySelector('#feed-panel').getBoundingClientRect().width - 470) <= 4, null, { timeout: T(3000) });
    await page.dblclick('#feed-resize');
    // plegado: una franja angosta, el grafo más ancho y lo que llega en vivo contado en la franja
    const g0 = await page.evaluate(() => document.querySelector('#graph-panel').getBoundingClientRect().width);
    await page.click('#feed-fold');
    const folded = await page.evaluate(() => ({
      on: document.querySelector('.main').classList.contains('feed-folded'),
      w: document.querySelector('#feed-panel').getBoundingClientRect().width,
      list: document.querySelector('#feed').checkVisibility(),
      expanded: document.querySelector('#feed-fold').getAttribute('aria-expanded'),
      graph: document.querySelector('#graph-panel').getBoundingClientRect().width,
    }));
    if (!folded.on || folded.w > 60 || folded.list || folded.expanded !== 'false') throw new Error(`el panel no se pliega: ${JSON.stringify(folded)}`);
    if (folded.graph < g0 + 250) throw new Error(`el grafo no gana el ancho del panel: ${Math.round(g0)} → ${Math.round(folded.graph)} px`);
    if ((await stored('feedFolded')) !== 'true') throw new Error('el panel plegado no se recuerda');
    await page.waitForFunction(() => /^\+\d+$/.test(document.querySelector('#feed-unseen').textContent) && !document.querySelector('#feed-unseen').hidden, null, { timeout: T(20000) });
    await page.click('#feed-fold');
    const back = await page.evaluate(() => ({ list: document.querySelector('#feed').checkVisibility(), unseen: document.querySelector('#feed-unseen').hidden, expanded: document.querySelector('#feed-fold').getAttribute('aria-expanded') }));
    if (!back.list || !back.unseen || back.expanded !== 'true') throw new Error(`el panel no vuelve entero: ${JSON.stringify(back)}`);
    if ((await stored('feedFolded')) !== null) throw new Error('desplegado, el panel sigue guardado como plegado');
  });

  await step(page, 'salud del repo: en pantalla ancha, sus secciones en dos columnas', async () => {
    await clickMas(page, '#health-btn');
    await page.waitForSelector('#health[open] #health-body .hl-sec', { timeout: T(5000) });
    const cols = await page.evaluate(() => new Set([...document.querySelectorAll('#health-body > .hl-sec')].map((s) => Math.round(s.getBoundingClientRect().left))).size);
    await page.keyboard.press('Escape');
    await page.waitForSelector('#health:not([open])', { state: 'attached', timeout: T(3000) });
    if (cols < 2) throw new Error(`las secciones de la salud están en ${cols} columna`);
  });

  await step(page, 'avisos en mazo: el más nuevo entero y los anteriores asomando detrás, desplegados con el puntero', async () => {
    await page.mouse.move(5, 5);
    await page.evaluate(() => document.activeElement?.blur());
    // la demo trae actividad cada 3 a 7 s y un aviso común dura 6: se espera a ver, en un mismo cuadro, dos o más avisos con uno
    // solo entero al frente y los demás plegados. Mirarlo en dos momentos falla sin que nada esté mal: entre uno y otro llega un
    // aviso nuevo y el que estaba al frente todavía se está plegando (0,25 s)
    await page.waitForFunction(() => {
      const ts = [...document.querySelectorAll('#toasts .toast:not(.leaving)')].map((t) => ({ depth: t.dataset.depth, h: Math.round(t.getBoundingClientRect().height) }));
      if (ts.length >= 2) window.__mazo = ts;
      const [front, back] = [ts.filter((t) => t.depth === '0'), ts.filter((t) => t.depth !== '0')];
      return front.length === 1 && front[0].h >= 40 && back.length > 0 && back.every((t) => t.h <= 20);
    }, null, { timeout: T(45000) }).catch(async () => {
      throw new Error(`el mazo no se pliega: ${JSON.stringify(await page.evaluate(() => window.__mazo || 'no hubo dos avisos a la vez'))}`);
    });
    await page.hover('#toasts .toast[data-depth="0"]');
    // desplegado: los de atrás vuelven a su alto (o ya se fueron, que también vale)
    await page.waitForFunction(() => [...document.querySelectorAll('#toasts .toast:not(.leaving):not([data-depth="0"])')].every((t) => t.getBoundingClientRect().height > 30), null, { timeout: T(3000) });
    await page.mouse.move(5, 5);
  });

  await step(page, 'paleta de comandos: escribir el nombre de una rama o el SHA de un commit ofrece saltar a él, sin consultas', async () => {
    const reqs = [];
    const onReq = (r) => reqs.push(r.url());
    page.on('request', onReq);
    await page.keyboard.press('Control+k');
    await page.waitForSelector('#cmdk[open]', { timeout: T(3000) });
    await page.fill('#cmdk-input', 'develop');
    const branch = await page.evaluate(() => [...document.querySelectorAll('#cmdk .ck-opt')].map((n) => n.textContent));
    if (!branch.some((x) => x.includes('develop') && !/cmdk\./.test(x))) throw new Error(`sin salto a la rama develop: ${JSON.stringify(branch)}`);
    await page.keyboard.press('Enter');
    await page.waitForSelector('#cmdk:not([open])', { state: 'attached', timeout: T(3000) });
    page.off('request', onReq);
    if (reqs.some((u) => /api\.github\.com|\/repos\//.test(u))) throw new Error(`el salto hizo consultas: ${reqs.join(' ')}`);
    await page.keyboard.press('Control+k');
    await page.waitForSelector('#cmdk[open]', { timeout: T(3000) });
    await page.fill('#cmdk-input', 'zzzz-no-existe');
    if (await page.evaluate(() => document.querySelectorAll('#cmdk .ck-opt').length)) throw new Error('una consulta sin rama ni SHA no debería ofrecer saltos');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#cmdk:not([open])', { state: 'attached', timeout: T(3000) });
  });

  await step(page, 'búsqueda de commits: por mensaje y por autor, con teclado, y Enter vuela al commit', async () => {
    await page.click('#search-btn');
    await page.waitForSelector('#search[open]', { timeout: T(3000) });
    const first = await page.evaluate(() => {
      const d = document.querySelector('#search');
      return {
        focusInput: document.activeElement?.id === 'search-input',
        authors: d.querySelectorAll('#search-author option').length,
        hits: d.querySelectorAll('.sr-hit').length,
        unnamed: [...d.querySelectorAll('.sr-hit')].filter((b) => !b.getAttribute('aria-label')).length,
        status: d.querySelector('#search-status').textContent,
        overflow: d.querySelector('.tr-wrap').scrollWidth - d.querySelector('.tr-wrap').clientWidth,
      };
    });
    if (!first.focusInput) throw new Error('al abrir, el foco no está en el campo');
    if (first.authors < 2 || !first.hits) throw new Error(`sin autores o sin resultados: ${first.authors} autores, ${first.hits} commits`);
    if (first.unnamed) throw new Error(`${first.unnamed} resultados sin nombre accesible`);
    if (/undefined|NaN|search\./.test(first.status)) throw new Error('texto sin resolver: ' + first.status);
    if (first.overflow > 1) throw new Error(`el panel se desborda ${first.overflow}px`);
    await page.fill('#search-input', 'zzzz-no-existe');
    const none = await page.evaluate(() => ({ hits: document.querySelectorAll('#search .sr-hit').length, status: document.querySelector('#search-status').textContent }));
    if (none.hits || !none.status) throw new Error('sin coincidencias debería decirlo y no listar nada');
    await page.fill('#search-input', '');
    const author = await page.evaluate(() => document.querySelectorAll('#search-author option')[1].value);
    await page.selectOption('#search-author', author);
    const byAuthor = await page.evaluate((a) => ({ hits: document.querySelectorAll('#search .sr-hit').length, text: document.querySelector('#search-list').textContent, a }), author);
    if (!byAuthor.hits || byAuthor.hits >= first.hits) throw new Error(`el filtro por autor no acota: ${byAuthor.hits} de ${first.hits}`);
    await page.focus('#search-input');
    await page.keyboard.press('ArrowDown');
    const onHit = await page.evaluate(() => document.activeElement.classList.contains('sr-hit'));
    if (!onHit) throw new Error('↓ no baja al primer resultado');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#search:not([open])', { state: 'attached', timeout: T(3000) });
  });

  // compara las etiquetas con el filtro y sin él: con la demo quieta, ninguna rama nueva se mezcla en la cuenta
  await step(page, 'filtro por autor: el grafo y el árbol de texto muestran solo sus ramas, lo dice y se quita', () => quieta(page, async () => {
    await page.click('#view-2d');
    const count = () => page.evaluate(() => document.querySelectorAll('#graph svg .head').length);
    // bajo carga el grafo aún reparte ramas: se espera a que el conteo quede quieto antes de tomarlo como base
    let all = await count();
    for (let quiet = 0, i = 0; quiet < 3 && i < 40; i++) {
      await page.waitForTimeout(250);
      const n = await count();
      quiet = n === all && n > 0 ? quiet + 1 : 0;
      all = n;
    }
    await page.click('#search-btn');
    await page.waitForSelector('#search[open]', { timeout: T(3000) });
    const options = await page.evaluate(() => [...document.querySelectorAll('#graph-author option')].map((o) => o.value));
    // el autor que deja menos ramas a la vista (tiene que dejar alguna menos que todas)
    let best = null;
    for (const who of options.filter(Boolean)) {
      await page.selectOption('#graph-author', who);
      await page.waitForFunction((n) => document.querySelectorAll('#graph svg .head').length < n, all, { timeout: T(4000) }).catch(() => {}); // las ramas salen con su transición, más lenta bajo carga
      const n = await count();
      if (n < all && (!best || n < best.n)) best = { who, n };
    }
    if (!best) throw new Error(`ningún autor acota el grafo (${all} ramas, ${options.length - 1} autores)`);
    await page.selectOption('#graph-author', best.who);
    const on = await page.evaluate(() => ({
      status: document.querySelector('#graph-author-status').textContent,
      mark: document.querySelector('#search-btn').classList.contains('filtered'),
      named: !!document.querySelector('label[for="graph-author"]')?.textContent.trim(),
    }));
    if (!on.status || /undefined|NaN|search\./.test(on.status) || !on.mark || !on.named) throw new Error('sin aviso del filtro por autor: ' + JSON.stringify(on));
    await page.keyboard.press('Escape');
    await page.waitForSelector('#search:not([open])', { state: 'attached', timeout: T(3000) });
    const saved = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('graphbranch:author:')).length);
    if (!saved) throw new Error('el filtro por autor no se guardó por repo');
    await page.click('#textview-btn');
    await page.waitForSelector('#textview[open]', { timeout: T(3000) });
    const tree = await page.evaluate(() => document.querySelectorAll('#textview-body [role="treeitem"][data-branch], #textview-body > [role="tree"] > [role="treeitem"]').length);
    const scope = await page.evaluate(() => ({ note: document.querySelector('#textview-scope').textContent, hidden: document.querySelector('#textview-scope').hidden, live: document.querySelector('#textview-live').textContent }));
    if (scope.hidden || !scope.note || !scope.live.startsWith(scope.note) || /undefined|NaN|textview\./.test(scope.note)) throw new Error('la vista de texto no dice el filtro por autor: ' + JSON.stringify(scope));
    await page.keyboard.press('Escape');
    await page.waitForSelector('#textview:not([open])', { state: 'attached', timeout: T(3000) });
    if (!tree) throw new Error('el árbol de texto quedó vacío con el filtro por autor');
    await page.click('#search-btn');
    await page.waitForSelector('#search[open]', { timeout: T(3000) });
    await page.selectOption('#graph-author', '');
    // las ramas vuelven con su transición, más lenta bajo carga; se compara con el filtrado, que tiene que quedar por debajo
    await page.waitForFunction((n) => document.querySelectorAll('#graph svg .head').length > n, best.n, { timeout: T(10000) }).catch(() => {});
    await page.waitForFunction(() => !document.querySelector('#search-btn').classList.contains('filtered') && !document.querySelector('#graph-author-status').textContent, null, { timeout: T(3000) }).catch(() => {});
    const off = await page.evaluate(() => ({ mark: document.querySelector('#search-btn').classList.contains('filtered'), status: document.querySelector('#graph-author-status').textContent }));
    const back = await count();
    if (off.mark || off.status || back <= best.n) throw new Error(`quitar el filtro no deja el grafo como estaba (${back} etiquetas, con el filtro ${best.n}, antes ${all})`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('#search:not([open])', { state: 'attached', timeout: T(3000) });
    await page.click('#textview-btn');
    await page.waitForSelector('#textview[open]', { timeout: T(3000) });
    if (!(await page.evaluate(() => document.querySelector('#textview-scope').hidden && !/^Filtrado/.test(document.querySelector('#textview-live').textContent)))) throw new Error('sin filtro, la vista de texto sigue diciendo uno');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#textview:not([open])', { state: 'attached', timeout: T(3000) });
  }));

  await step(page, 'filtro por ruta: atenúa los commits que no la tocaron, lo dice y se quita', () => quieta(page, async () => {
    // si «salud del repo…» falló a mitad, su comparación de ramas sigue marcada y atenúa lo que no es de ella: con el filtro
    // encima quedaba todo atenuado, y sin él también. Era la mitad del pendiente 1: las dos fallaban siempre juntas
    await page.evaluate(() => [...document.querySelectorAll('#cmp-out .hl-row')].find((b) => /Quitar el resaltado|Clear the highlight/.test(b.textContent))?.click());
    await page.click('#view-2d');
    await page.click('#search-btn');
    await page.waitForSelector('#search[open]', { timeout: T(3000) });
    const word = await page.evaluate(() => {
      const msg = document.querySelector('#search .sr-hit .tv-msg')?.textContent || '';
      return msg.split(/[^\p{L}\p{N}]+/u).sort((a, b) => b.length - a.length)[0] || '';
    });
    if (!word) throw new Error('no hay un mensaje del que sacar una ruta');
    await page.fill('#search-path', word);
    await page.press('#search-path', 'Enter');
    await page.waitForSelector('#search-path-clear:not([hidden])', { timeout: T(3000) });
    const on = await page.evaluate(() => {
      // la palabra sale del primer resultado: si todo queda atenuado, el fallo dice si ese commit estaba dibujado
      const hit = document.querySelector('#search .sr-hit')?.dataset.sha || '';
      return {
        dim: document.querySelectorAll('#graph svg .node.pfx').length,
        all: document.querySelectorAll('#graph svg .node').length,
        status: document.querySelector('#search-path-status').textContent,
        mark: document.querySelector('#search-btn').classList.contains('filtered'),
        hit: hit.slice(0, 7),
        hitDibujado: [...document.querySelectorAll('#graph svg .node')].some((n) => n.__sha === hit),
      };
    });
    if (!on.dim || on.dim >= on.all) throw new Error(`el filtro no acota: ${on.dim} atenuados de ${on.all} («${word}», ${on.status}; el commit ${on.hit} ${on.hitDibujado ? 'está' : 'no está'} dibujado)`);
    if (!on.status || /undefined|NaN|search\./.test(on.status) || !on.mark) throw new Error('sin aviso del filtro: ' + on.status);
    await page.click('#search-path-clear');
    await page.waitForFunction(() => !document.querySelectorAll('#graph svg .node.pfx').length, null, { timeout: T(3000) }).catch(() => {});
    const off = await page.evaluate(() => ({ dim: document.querySelectorAll('#graph svg .node.pfx').length, mark: document.querySelector('#search-btn').classList.contains('filtered') }));
    if (off.dim || off.mark) throw new Error('quitar el filtro no deja el grafo como estaba');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#search:not([open])', { state: 'attached', timeout: T(3000) });
  }));

  await step(page, 'filtro por ruta: el grafo 3D también recibe la ruta y la suelta al quitarla', async () => {
    await page.click('#view-2d');
    const has = await page.evaluate(() => !!window.GB?.Graph3D);
    if (!has) return; // sin WebGL no hay grafo 3D que atenuar
    await page.evaluate(() => {
      const G3 = window.GB.Graph3D.prototype;
      window.__g3path = [];
      const orig = G3.setPathFilter;
      if (typeof orig !== 'function') return;
      G3.setPathFilter = function (shas) {
        window.__g3path.push(shas ? shas.size : null);
        return orig.call(this, shas);
      };
    });
    await page.click('#search-btn');
    await page.waitForSelector('#search[open]', { timeout: T(3000) });
    const word = await page.evaluate(() => {
      const msg = document.querySelector('#search .sr-hit .tv-msg')?.textContent || '';
      return msg.split(/[^\p{L}\p{N}]+/u).sort((a, b) => b.length - a.length)[0] || '';
    });
    await page.fill('#search-path', word);
    await page.press('#search-path', 'Enter');
    await page.waitForSelector('#search-path-clear:not([hidden])', { timeout: T(3000) });
    await page.click('#search-path-clear');
    const calls = await page.evaluate(() => window.__g3path);
    if (calls.length !== 2 || !(calls[0] > 0) || calls[1] !== null) throw new Error('el grafo 3D no recibió el filtro por ruta: ' + JSON.stringify(calls));
    await page.keyboard.press('Escape');
    await page.waitForSelector('#search:not([open])', { state: 'attached', timeout: T(3000) });
  });

  await step(page, 'ocultar una rama o dejarla sola: desde su ficha, lo dice, se guarda por repo y un botón las vuelve a mostrar', async () => {
    await page.keyboard.press('Escape'); // ninguna ficha abierta de antes
    await page.click('#view-2d');
    // por nombre y sin las etiquetas que se están yendo (`.exit`): la demo sigue publicando y borrando ramas
    const names = () => page.evaluate(() => [...document.querySelectorAll('#graph svg .head:not(.exit)')].map((h) => h.__name));
    // se espera la desaparición de las ramas concretas, no un conteo: la demo puede sumar una rama mientras otra se oculta
    const gone = async (what, going) => {
      try {
        await page.waitForFunction((g) => ![...document.querySelectorAll('#graph svg .head:not(.exit)')].some((h) => g.includes(h.__name)), going, { timeout: T(5000) });
      } catch {
        throw new Error(`${what}: las etiquetas ${going.join(', ')} no se fueron (ahora ${(await names()).join(', ')})`);
      }
    };
    const all = await names();
    const hideBtn = await openBranchTip(page, '.tip-hide');
    const hidden = await hideBtn.getAttribute('data-branch');
    await hideBtn.click();
    await gone('ocultar «' + hidden + '»', [hidden]);
    const hid = await names();
    const saved = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('graphbranch:bview:')).length);
    if (!saved) throw new Error('las ramas ocultas no se guardaron por repo');
    const soloBtn = await openBranchTip(page, '.tip-solo');
    const solo = await soloBtn.getAttribute('data-branch');
    await soloBtn.click();
    // la rama por defecto se queda siempre (no se oculta)
    const def = await page.evaluate(() => [...document.querySelectorAll('#graph svg .head.default')].map((h) => h.__name));
    await gone('dejar sola «' + solo + '»', hid.filter((n) => n !== solo && !def.includes(n)));
    await page.click('#search-btn');
    await page.waitForSelector('#search[open]', { timeout: T(3000) });
    const on = await page.evaluate(() => ({ status: document.querySelector('#branch-view-status').textContent, mark: document.querySelector('#search-btn').classList.contains('filtered'), reset: !document.querySelector('#branch-view-reset').hidden }));
    if (!on.status || /undefined|NaN|branchview\./.test(on.status) || !on.mark || !on.reset) throw new Error('sin aviso de las ramas ocultas: ' + JSON.stringify(on));
    await page.click('#branch-view-reset');
    await page.waitForFunction((b) => [...document.querySelectorAll('#graph svg .head:not(.exit)')].some((h) => h.__name === b), hidden, { timeout: T(5000) });
    const off = await page.evaluate(() => ({ status: document.querySelector('#branch-view-status').textContent, mark: document.querySelector('#search-btn').classList.contains('filtered'), keys: Object.keys(localStorage).filter((k) => k.startsWith('graphbranch:bview:')).length, focus: document.activeElement?.id }));
    if (off.status || off.mark || off.keys || off.focus !== 'graph-author') throw new Error('«Ver todas» no deja el grafo como estaba: ' + JSON.stringify(off));
    await page.keyboard.press('Escape');
    await page.waitForSelector('#search:not([open])', { state: 'attached', timeout: T(3000) });
  });

  await step(page, 'cargar más: la ficha de main trae su historia de a 6 commits, el grafo los dibuja y al llegar a la raíz el botón se va', async () => {
    await page.keyboard.press('Escape');
    await page.click('#view-2d');
    // en pausa: lo que cuenta el paso (los commits dibujados) no puede cambiar porque la demo publique a mitad
    await quieta(page, async () => {
      const count = () => page.evaluate(() => Number(document.querySelector('#st-commits').textContent.replace(/\D/g, '')));
      const openMain = async () => {
        await page.keyboard.press('Escape');
        // Enter sobre la etiqueta de main, despachado en ella: con el foco en el SVG, el teclado de Playwright puede
        // caer en otro lado si la etiqueta está fuera de la vista (la ficha sería la de otra rama)
        const ok = await page.evaluate(() => {
          const h = [...document.querySelectorAll('#graph svg .head[role=button]:not(.exit)')].find((n) => n.__name === 'main');
          if (!h) return false;
          h.focus();
          h.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
          return true;
        });
        if (!ok) throw new Error('la etiqueta de main no está en el grafo');
        await page.waitForSelector('#graph .tip:not([hidden]) .tip-actions', { timeout: T(3000) });
        return page.$('#graph .tip:not([hidden]) .tip-more');
      };
      for (let round = 1; round <= 2; round++) {
        const before = await count();
        const btn = await openMain();
        if (!btn) throw new Error(`vuelta ${round}: la ficha de main no ofrece «Cargar más» con su historia cortada`);
        const of = await btn.getAttribute('data-branch');
        if (of !== 'main') throw new Error(`vuelta ${round}: «Cargar más» es de ${of}, no de main (foco en ${await page.evaluate(() => document.activeElement?.__name || document.activeElement?.className?.baseVal || document.activeElement?.className)}; etiquetas ${await page.evaluate(() => [...document.querySelectorAll('#graph svg .head')].map((h) => h.__name + (h.classList.contains('exit') ? '(exit)' : '')).join(','))})`);
        await btn.focus();
        await page.keyboard.press('Enter');
        await page.waitForFunction((b) => Number(document.querySelector('#st-commits').textContent.replace(/\D/g, '')) >= b + 6, before, { timeout: T(5000) }).catch(async () => {
          throw new Error(`vuelta ${round}: el grafo no dibujó los 6 commits nuevos (antes ${before}, ahora ${await count()})`);
        });
        const after = await count();
        if (after !== before + 6) throw new Error(`vuelta ${round}: se dibujaron ${after - before} commits más, no 6`);
        const r = await page.evaluate(() => ({
          note: [...document.querySelectorAll('#graph .tip .tip-more-note')].at(-1)?.textContent || '',
          role: [...document.querySelectorAll('#graph .tip .tip-more-note')].at(-1)?.getAttribute('role'), // la última: «Traducir» y los de copiar tienen la suya
          btn: !!document.querySelector('#graph .tip .tip-more'),
          focus: document.activeElement?.className || '',
        }));
        if (!r.note || /undefined|NaN|tip\./.test(r.note) || r.role !== 'status') throw new Error(`vuelta ${round}: la nota no dice qué pasó: ` + JSON.stringify(r));
        // los 12 commits de antes de la semilla: tras la segunda tanda main llega a su raíz y el botón se va, con el foco en la nota
        if (round === 1 && !r.btn) throw new Error('el botón se fue con historia por traer');
        if (round === 2 && (r.btn || !/tip-more-note/.test(r.focus))) throw new Error('al llegar a la raíz, el botón sigue o el foco se perdió: ' + JSON.stringify(r));
      }
      if (await openMain()) throw new Error('con toda la historia cargada, la ficha de main sigue ofreciendo «Cargar más»');
      await page.keyboard.press('Escape');
    });
  });

  await step(page, 'vista de un PR: la ficha de una rama con PR dice su tamaño y muestra su descripción y comentarios al pulsar, sin consultar api.github.com', () => quietaConPr(page, async () => {
    await page.keyboard.press('Escape');
    await page.click('#view-2d');
    const seen = []; // de cada punta, su rama y qué botones trae su ficha: si falla, el error dice dónde (pendiente 1)
    const btn = await cadaPunta(page, '#graph svg .head[role=button]', async (h, name) => {
      await h.focus();
      await page.keyboard.press('Enter');
      const b = await page.$('#graph .tip .tip-prview');
      if (b) return b;
      seen.push(await page.evaluate((n) => `${n}: ${[...document.querySelectorAll('#graph .tip .tip-actions button')].map((x) => x.className).join(' ') || (document.querySelector('#graph .tip') ? 'sin botones' : 'sin ficha')}`, name));
      await page.keyboard.press('Escape');
      return null;
    });
    if (!btn) {
      const st = await page.evaluate(() => ({ prs: document.querySelector('#st-prs')?.textContent, url: location.search, vista2d: document.querySelector('#view-2d')?.getAttribute('aria-pressed') })); // un filtro o una rama oculta quedan en la URL
      throw new Error(`ninguna ficha de rama con PR trae «Ver descripción y comentarios» (${JSON.stringify({ ...st, puntas: seen })})`);
    }
    await btn.focus();
    await page.keyboard.press('Enter');
    await page.waitForSelector('#graph .tip .tip-prbody .pv-list li', { timeout: T(5000) });
    const r = await page.evaluate(() => ({
      expanded: document.querySelector('.tip-prview').getAttribute('aria-expanded'),
      body: document.querySelector('.tip-prbody .pv-body').textContent,
      n: document.querySelectorAll('.tip-prbody .pv-list li').length,
      focus: document.activeElement?.className,
      size: document.querySelector('#graph .tip .tip-prsize')?.textContent || '', // ítem 254: el tamaño del PR, en la ficha
      num: Number(document.querySelector('#graph .tip').textContent.match(/PR #(\d+)(?: \([^)]*\))? → /)?.[1] || 0),
      closes: document.querySelector('#graph .tip .tip-closes')?.textContent || '', // ítem 283: qué issues cierra
      viewSize: document.querySelector('.tip-prbody .pv-size')?.textContent || '', // su vista no lo repite
      fuera: Math.round(document.querySelector('#graph .tip').getBoundingClientRect().bottom - document.querySelector('#graph').getBoundingClientRect().bottom), // creció: se vuelve a ubicar dentro del grafo
    }));
    if (r.fuera > 1) throw new Error(`con la vista del PR la ficha se sale ${r.fuera} px del grafo`);
    if (r.expanded !== 'true' || !r.body.trim() || !r.n || r.focus !== 'tip-prview') throw new Error('vista del PR rota: ' + JSON.stringify(r));
    const sized = /^(Size|Tamaño): \u2066\+\d+ −\d+\u2069 · \d+ (file|files|archivo|archivos)$/; // «+N −M» aislado de izquierda a derecha
    if (!sized.test(r.size) || r.viewSize) throw new Error(`el tamaño del PR (ítem 254): ficha «${r.size}», y la vista no lo repite: «${r.viewSize}»`);
    // en la demo, uno de cada tres PRs no cierra ninguno (demoCloses)
    if (r.num % 3 ? !/^(Closes|Cierra): #\d+ \S.*/.test(r.closes) : r.closes) throw new Error(`los issues que cierra el PR (ítem 283): «${r.closes}» en el #${r.num}`);
    if (/undefined|NaN|prview\./.test(r.body)) throw new Error('texto sin resolver: ' + r.body);
    await page.keyboard.press('Enter');
    const hidden = await page.$eval('.tip-prbody', (b) => b.hidden);
    if (!hidden) throw new Error('pulsarlo otra vez no esconde la vista del PR');
    await page.keyboard.press('Escape');
  }));

  await step(page, 'mapa del cambio: la ficha de una rama abre el mapa con sus secciones y su grafo, y Esc devuelve el foco', async () => {
    await page.keyboard.press('Escape');
    await page.click('#view-2d');
    // una rama de función trae las cinco secciones; una de arreglo, solo dos: se busca una de función
    const btn = await cadaPunta(page, '#graph svg .head[role=button]', async (h) => {
      await h.focus();
      await page.keyboard.press('Enter');
      const b = await page.$('#graph .tip .tip-map');
      if (b && !/^(hot)?fix\//.test(await b.getAttribute('data-branch'))) return b;
      await page.keyboard.press('Escape');
      return null;
    });
    if (!btn) throw new Error('ninguna ficha de rama trae «Mapa del cambio»');
    await btn.focus();
    await page.keyboard.press('Enter');
    await page.waitForSelector('#changemap[open] .cm-area', { timeout: T(5000) });
    const r = await page.evaluate(() => {
      const box = document.querySelector('#changemap');
      return {
        areas: [...box.querySelectorAll('.cm-area')].map((s) => s.dataset.area).join(' '),
        graphs: [...box.querySelectorAll('.cm-graph svg')].map((s) => s.querySelectorAll('.cm-node').length > 1 && s.querySelectorAll('.cm-edge.added').length > 0),
        breaks: box.querySelectorAll('.cm-break').length,
        text: box.textContent,
        over: box.scrollWidth - box.clientWidth,
      };
    });
    if (r.areas !== 'modules api db ci deps' || r.graphs.length !== 2 || r.graphs.includes(false) || !r.breaks || r.over > 1 || /undefined|NaN|map\.\w/.test(r.text)) throw new Error('mapa del cambio roto: ' + JSON.stringify(r));
    await page.keyboard.press('Escape');
    await page.waitForSelector('#changemap:not([open])', { state: 'attached', timeout: T(3000) });
    const focus = await page.evaluate(() => document.activeElement?.className);
    if (focus !== 'tip-map') throw new Error('al cerrar el mapa, el foco quedó en ' + focus);
    await page.keyboard.press('Escape');
  });

  await step(page, 'por delante y por detrás (ítem 260): la ficha abierta de una rama lo dice frente a main', async () => {
    await page.keyboard.press('Escape');
    await page.click('#view-2d');
    const row = await openBranchTip(page, '.tip-ahead');
    await page.waitForFunction(() => /\d/.test(document.querySelector('#graph .tip .tip-ahead')?.textContent || ''), null, { timeout: T(3000) });
    const said = (await row.textContent()).trim();
    if (!/^Frente a main: [\d.]+ por delante · [\d.]+ por detrás$/.test(said)) throw new Error(`la ficha de una rama dice «${said}»`);
    await page.keyboard.press('Escape');
  });

  await step(page, 'qué protege la rama por defecto (ítem 261): su ficha 2D lo dice en la demo', async () => {
    await page.keyboard.press('Escape');
    await page.click('#view-2d');
    // en pausa, para que la demo no redibuje la etiqueta a mitad; y Enter despachado en ella, como en «Cargar más»: si main
    // no se movió hace rato queda fuera de la vista (`display: none`), y una etiqueta así no recibe el foco
    await quieta(page, async () => {
      await page.evaluate(() => document.querySelector('#graph svg .head.default[role=button]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
      await page.waitForFunction(() => document.querySelector('#graph .tip .tip-rules')?.textContent.trim(), null, { timeout: T(3000) }).catch(async (err) => {
        // ha fallado bajo carga y no se ha podido repetir: que el error diga dónde estaba el foco y qué ficha había
        const st = await page.evaluate(() => ({
          foco: document.activeElement?.outerHTML.slice(0, 160),
          ficha: document.querySelector('#graph .tip')?.hidden ? 'cerrada' : document.querySelector('#graph .tip')?.textContent.slice(0, 200),
          main: (({ display, visibility, opacity }) => [display, visibility, opacity].join(' '))(getComputedStyle(document.querySelector('#graph svg .head.default') || document.body)),
        }));
        throw new Error(`la ficha de main no dijo sus reglas: ${JSON.stringify(st)}`, { cause: err });
      });
      const said = (await page.$eval('#graph .tip .tip-rules', (r) => r.textContent)).trim();
      if (said !== 'Protegida: pide un PR con aprobaciones: 1 · checks obligatorios: test, lint · sin force-push · no se puede borrar') throw new Error(`la ficha de main dice «${said}»`);
    });
    await page.keyboard.press('Escape');
  });

  await step(page, 'por qué falló el CI (ítem 367): la ficha de una rama en rojo lo lee al pedirlo, con archivo y línea', async () => {
    await page.keyboard.press('Escape');
    await page.click('#view-2d');
    // la demo pone en rojo los checks de una rama al azar: aquí cualquiera lo ofrece, y se deja como estaba
    await page.evaluate(() => {
      const P = window.GB.DemoSource.prototype;
      window.__ciWhy = P.givesCiWhy;
      P.givesCiWhy = function (name) {
        return this.data.branches.has(name);
      };
    });
    await page.setViewportSize({ width: 1280, height: 600 }); // la ficha con todos sus botones no cabe: se recorre por dentro
    try {
      await quieta(page, async () => {
        const b = await openBranchTip(page, '.tip-ciwhy');
        if ((await b.getAttribute('aria-expanded')) !== 'false') throw new Error('el botón empieza abierto');
        await b.focus();
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => document.querySelector('#graph .tip .tip-cibox li'), null, { timeout: T(3000) });
        // en una pantalla baja la ficha fijada se recorre por dentro: lo leído, que va al final, tiene que quedar a la vista
        // (iteración 515: quedaba debajo del borde y el botón parecía no hacer nada)
        const vista = await page.evaluate(() => {
          const tip = document.querySelector('#graph .tip');
          const t = tip.getBoundingClientRect();
          const b = document.querySelector('#graph .tip .tip-cibox').getBoundingClientRect();
          return { recorre: tip.scrollHeight > tip.clientHeight, tip: [Math.round(t.top), Math.round(t.bottom)], caja: [Math.round(b.top), Math.round(b.bottom)] };
        });
        if (!vista.recorre) throw new Error('a 1280×600 la ficha ya no se recorre por dentro: el paso no prueba nada, hay que achicar más la ventana');
        if (vista.caja[0] < vista.tip[0] || vista.caja[1] > vista.tip[1] + 1) throw new Error(`lo leído no queda a la vista dentro de la ficha: ${JSON.stringify(vista)}`);
        const r = await page.evaluate(() => ({
          runs: document.querySelector('#graph .tip .tip-cibox .cw-runs')?.textContent.trim(),
          notes: [...document.querySelectorAll('#graph .tip .tip-cibox li')].map((li) => li.textContent.trim()),
          open: document.querySelector('#graph .tip .tip-ciwhy')?.getAttribute('aria-expanded'),
        }));
        if (r.runs !== 'En rojo: test') throw new Error(`los checks en rojo: «${r.runs}»`);
        if (r.notes[0] !== 'src/graph.test.js:42 AssertionError: expected 3 to equal 4' || !/^\.github Process completed/.test(r.notes.at(-1))) throw new Error(`las anotaciones: ${JSON.stringify(r.notes)}`);
        if (r.open !== 'true') throw new Error('el botón no dice que está abierto');
        await page.keyboard.press('Enter');
        await page.waitForSelector('#graph .tip .tip-cibox[hidden]', { state: 'attached', timeout: T(2000) });
      });
    } finally {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.evaluate(() => (window.GB.DemoSource.prototype.givesCiWhy = window.__ciWhy));
      await page.keyboard.press('Escape');
    }
  });

  await step(page, 'a quién pedirle la revisión (ítem 369): la ficha de una rama con PR nombra al pedirlo a quienes más tocaron sus archivos', async () => {
    await page.keyboard.press('Escape');
    await page.click('#view-2d');
    // la demo abre PRs en ramas al azar: aquí cualquiera lo ofrece (con un nombre que trae HTML), y se deja como estaba
    await page.evaluate(() => {
      const P = window.GB.DemoSource.prototype;
      window.__who = [P.givesReviewers, P.reviewers];
      window.__whoAsked = 0;
      P.givesReviewers = function (name) {
        return this.data.branches.has(name);
      };
      P.reviewers = async function (name) {
        window.__whoAsked++;
        const d = await window.__who[1].call(this, name);
        d.people[2] = { login: '', name: '<img src=x onerror=alert(1)>', commits: 1, files: 1 };
        d.web = 'https://github.com';
        return d;
      };
    });
    try {
      await quieta(page, async () => {
        const b = await openBranchTip(page, '.tip-who');
        if ((await b.getAttribute('aria-expanded')) !== 'false') throw new Error('el botón empieza abierto');
        if (await page.evaluate(() => window.__whoAsked)) throw new Error('preguntó antes de pulsar el botón');
        await b.focus();
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => document.querySelector('#graph .tip .tip-whobox li'), null, { timeout: T(3000) });
        const r = await page.evaluate(() => ({
          of: document.querySelector('#graph .tip .tip-whobox .cw-runs')?.textContent.trim(),
          rows: [...document.querySelectorAll('#graph .tip .tip-whobox li')].map((li) => li.textContent.trim()),
          links: [...document.querySelectorAll('#graph .tip .tip-whobox li a')].map((a) => [a.getAttribute('href'), a.rel]),
          img: !!document.querySelector('#graph .tip .tip-whobox img'),
          label: document.querySelector('#graph .tip .tip-whobox')?.getAttribute('aria-label'),
          open: document.querySelector('#graph .tip .tip-who')?.getAttribute('aria-expanded'),
        }));
        if (r.of !== 'Según la historia de 3 de los 4 archivos que cambia, sin contar a quien abrió el PR:') throw new Error(`la línea de arriba: «${r.of}»`);
        // quién abrió el PR de la demo no se nombra: la primera es cfuentes o, si lo abrió ella, dmunoz
        const first = r.rows[0]?.match(/^@(cfuentes|dmunoz) · (3|2) archivos · (14|9) commits$/);
        if (!first || r.rows.length !== 3) throw new Error(`las personas: ${JSON.stringify(r.rows)}`);
        if (r.img || !r.rows[2].includes('<img')) throw new Error('un nombre con HTML se dibujó como HTML');
        if (JSON.stringify(r.links[0]) !== JSON.stringify([`https://github.com/${first[1]}`, 'noopener noreferrer']) || r.links.length !== 2) throw new Error(`los enlaces (sin el de quien no tiene usuario): ${JSON.stringify(r.links)}`);
        if (r.label !== 'A quién pedirle la revisión' || r.open !== 'true') throw new Error(`la región o el botón: ${JSON.stringify(r)}`);
        await page.keyboard.press('Enter');
        await page.waitForSelector('#graph .tip .tip-whobox[hidden]', { state: 'attached', timeout: T(2000) });
        await page.keyboard.press('Enter');
        await page.waitForSelector('#graph .tip .tip-whobox:not([hidden]) li', { timeout: T(2000) });
        if ((await page.evaluate(() => window.__whoAsked)) !== 1) throw new Error('abrirlo otra vez volvió a preguntar');
      });
    } finally {
      await page.evaluate(() => {
        const P = window.GB.DemoSource.prototype;
        [P.givesReviewers, P.reviewers] = window.__who;
      });
      await page.keyboard.press('Escape');
    }
  });

  await step(page, 'firma de los commits: la ficha de un commit dice su firma, y la salud cuenta los de main sin firma verificada y lleva a cada uno', async () => {
    // la demo firma cada commit como lo diría GitHub (ítem 230): verificada, sin firma o firmado sin verificar con su motivo
    await page.keyboard.press('Escape');
    await page.click('#view-2d');
    const sig = await openBranchTip(page, '.tip-sig');
    const said = (await sig.textContent()).trim();
    if (!/^(✓ Firma verificada|Sin firma|✗ Firma sin verificar \([A-Z_]+\))$/.test(said)) throw new Error(`la ficha de un commit dice su firma así: «${said}»`);
    await page.keyboard.press('Escape');
    await clickMas(page, '#health-btn');
    await page.waitForSelector('#health[open] #hl-signed-count', { timeout: T(3000) });
    const signed = await page.evaluate(() => ({
      head: document.querySelector('#hl-signed h3')?.textContent || '',
      count: (document.querySelector('#hl-signed-count')?.textContent || '').replace(/[\u2068\u2069]/g, ''),
      rows: [...document.querySelectorAll('#hl-signed .hl-list[data-list="signed"] .hl-row')].map((r) => [r.querySelector('.hl-main').textContent, r.querySelector('.hl-aside').textContent, r.matches('button[data-go]')]),
    }));
    const m = /^Commits de main de las últimas 4 semanas sin firma verificada: (\d+) de (\d+)$/.exec(signed.count);
    if (signed.head !== 'Firma de los commits' || !m || Number(m[1]) < 2 || Number(m[1]) >= Number(m[2])) throw new Error('la salud no cuenta los commits de main sin firma verificada: ' + JSON.stringify(signed).slice(0, 400));
    // las más recientes, hasta 8; cuáles son depende de lo que la demo hizo hasta aquí (cada autor firma siempre igual)
    if (signed.rows.length !== Math.min(8, Number(m[1])) || signed.rows.some(([main, , go]) => !/^[0-9a-f]{7} \S/.test(main) || !go)) throw new Error('las filas sin firma verificada no llevan su SHA corto, su titular y a su commit: ' + JSON.stringify(signed.rows).slice(0, 400));
    const asides = signed.rows.map(([, a]) => a);
    if (asides.some((a) => !/^(Sin firma|Firma sin verificar \([A-Z_]+\))$/.test(a))) throw new Error('las filas no dicen si el commit no tiene firma o la tiene sin verificar: ' + asides.join(' | '));
    await page.click('#hl-signed .hl-list[data-list="signed"] [data-go]');
    await page.waitForSelector('#health:not([open])', { state: 'attached', timeout: T(3000) });
  });

  await step(page, 'cambios de un commit: desde su ficha, con teclado se pasa al anterior y se vuelve, y Esc cierra', async () => {
    await page.keyboard.press('Escape'); // ninguna ficha abierta de antes
    await page.click('#view-2d');
    const btn = await openBranchTip(page, '.tip-diff');
    await btn.focus();
    await page.keyboard.press('Enter');
    await page.waitForSelector('#diff-panel:not([hidden]) .df-file', { timeout: T(5000) });
    const read = () =>
      page.evaluate(() => {
        const p = document.querySelector('#diff-panel');
        return {
          focus: document.activeElement?.id,
          msg: p.querySelector('.df-msg').textContent,
          sha: p.querySelector('.df-meta code')?.textContent,
          sum: p.querySelector('.df-sum').textContent,
          files: p.querySelectorAll('.df-jump').length,
          lines: p.querySelectorAll('.df-code .dl-add, .df-code .dl-del').length,
          loading: p.classList.contains('loading'),
          feed: getComputedStyle(document.querySelector('.feed-panel')).display,
          sel: document.querySelectorAll('#graph .node.sel').length,
          unnamed: [...p.querySelectorAll('button')].filter((b) => !b.getAttribute('aria-label') && !b.textContent.trim()).length,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
    const first = await read();
    if (first.focus !== 'diff-title') throw new Error(`al abrir, el foco quedó en ${first.focus}`);
    if (!/^[0-9a-f]{7}$/.test(first.sha || '')) throw new Error(`la ficha no muestra el sha corto: ${first.sha}`);
    if (!first.files || !first.lines) throw new Error(`sin archivos o sin líneas: ${first.files} archivos, ${first.lines} líneas`);
    if (/undefined|NaN|diff\./.test(first.sum)) throw new Error('texto sin resolver: ' + first.sum);
    if (first.feed !== 'none') throw new Error('el panel de actividad sigue a la vista junto a los cambios');
    if (first.sel !== 1) throw new Error(`el grafo marca ${first.sel} commits como el que se ve`);
    if (first.unnamed) throw new Error(`${first.unnamed} botones sin nombre`);
    if (first.overflow > 0) throw new Error(`la página se desborda ${first.overflow}px`);
    // por el sha y no por el mensaje: la demo saca los mensajes de una lista corta y un commit puede llevar
    // el mismo que su padre, y entonces esperar a que el mensaje cambie vence aunque el panel ya avanzó
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction((sha) => document.querySelector('#diff-panel .df-meta code')?.textContent !== sha && !document.querySelector('#diff-panel').classList.contains('loading'), first.sha, { timeout: T(5000) });
    const older = await read();
    if (!older.files) throw new Error('el commit anterior llegó sin archivos');
    // el anterior ya está guardado: volver es inmediato, sin esperar a la red
    await page.keyboard.press('k');
    const back = await read();
    if (back.sha !== first.sha) throw new Error(`K no volvió al commit de donde se vino: ${back.sha} ${back.msg}`);
    if (back.loading) throw new Error('volver a un commit ya visto no debería esperar');
    // con el botón «anterior» hasta el primer commit cargado: al deshabilitarse, el foco no sale del panel
    await page.focus('#diff-panel .df-older');
    for (let i = 0; i < 40 && !(await page.$eval('#diff-panel .df-older', (b) => b.disabled)); i++) {
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => !document.querySelector('#diff-panel').classList.contains('loading'), null, { timeout: T(5000) });
    }
    const end = await page.evaluate(() => ({ disabled: document.querySelector('#diff-panel .df-older').disabled, inPanel: !!document.activeElement?.closest('#diff-panel') }));
    if (!end.disabled) throw new Error('el botón «anterior» nunca llegó al primer commit cargado');
    if (!end.inPanel) throw new Error('al llegar al primer commit, el foco salió del panel');
    await page.keyboard.press('Escape');
    const closed = await page.evaluate(() => ({
      hidden: document.querySelector('#diff-panel').hidden,
      feed: getComputedStyle(document.querySelector('.feed-panel')).display,
      inGraph: !!document.activeElement?.closest('#graph'),
      sel: document.querySelectorAll('#graph .node.sel').length,
    }));
    if (!closed.hidden || closed.feed === 'none') throw new Error('Esc no cerró el panel ni devolvió el de actividad');
    if (!closed.inGraph) throw new Error('al cerrar, el foco no volvió al grafo');
    if (closed.sel) throw new Error('al cerrar, el grafo sigue marcando el commit');
  });

  await step(page, 'el grafo 2D, que recibe el foco del teclado, tiene rol y nombre, también al cambiar de idioma', async () => {
    const name = () => page.evaluate(() => {
      const w = document.querySelector('#graph');
      return [w.tabIndex, w.getAttribute('role'), w.getAttribute('aria-label'), w.querySelector('.graph-svg').getAttribute('aria-label')].join('|');
    });
    if ((await name()) !== '0|group|Grafo de ramas y commits|') throw new Error(`el contenedor del grafo dice ${await name()}`);
    await page.evaluate(() => GB.i18n.setLocale('en'));
    await page.waitForFunction(() => document.querySelector('#graph').getAttribute('aria-label') !== 'Grafo de ramas y commits', null, { timeout: T(5000) });
    await page.evaluate(() => GB.i18n.setLocale('es'));
    await page.waitForFunction(() => document.querySelector('#graph').getAttribute('aria-label') === 'Grafo de ramas y commits', null, { timeout: T(5000) });
  });

  await step(page, 'historial de un archivo: un botón del diff aplica el filtro por ruta a ese archivo y lo deja en la URL', async () => {
    const wait = (what, p) => p.catch((err) => {
      throw new Error(`${what}: ${err.message.split('\n')[0]}`);
    });
    await page.click('#view-2d');
    // el paso anterior dejó el grafo en el primer commit cargado: con unos minutos de demo, las etiquetas de rama
    // quedan fuera de la vista (display: none), el foco no llega a ninguna y Enter no abre su ficha
    await page.focus('#graph');
    await page.keyboard.press('End');
    await wait('las etiquetas de rama a la vista', page.waitForFunction(() => [...document.querySelectorAll('#graph svg .head[role=button]:not(.exit)')].some((h) => getComputedStyle(h).display !== 'none'), null, { timeout: T(3000) }));
    // la ficha de una rama vigente y a la vista (la demo borra ramas fusionadas: una etiqueta puede estar saliendo)
    let btn = null;
    const shownHeads = [];
    for (const h of await page.$$('#graph svg .head[role=button]:not(.exit)')) if (await h.isVisible()) shownHeads.push(h);
    for (const h of shownHeads.slice(0, 6)) {
      await h.focus();
      await page.keyboard.press('Enter');
      btn = await page.waitForSelector('#graph .tip:not([hidden]) .tip-diff', { timeout: T(1000) }).catch(() => null);
      if (btn) break;
      await page.keyboard.press('Escape');
    }
    if (!btn) throw new Error('la ficha de la rama: ninguna de las primeras 6 ramas a la vista abrió su ficha con Ver cambios');
    await btn.focus();
    await page.keyboard.press('Enter');
    await wait('el panel de cambios', page.waitForSelector('#diff-panel:not([hidden]) .df-file', { timeout: T(5000) }));
    // con localizadores y no con el elemento: si la demo vuelve a dibujar el panel, se busca otra vez
    const file = page.locator('#diff-panel .df-file').first();
    await file.evaluate((d) => (d.open = true)); // el primero ya suele venir abierto: un clic lo cerraría
    const hist = file.locator('.df-history');
    await wait('el botón Historial', hist.waitFor({ timeout: T(5000) }));
    if (!/\S/.test((await hist.getAttribute('aria-label')) || '') || /diff\.|undefined/.test(await hist.textContent())) throw new Error('el botón Historial no tiene nombre');
    // la ruta y el clic en un solo paso: si la demo vuelve a dibujar el panel entre los dos, «el primer archivo» sería otro
    await wait('el clic en Historial', hist.waitFor({ state: 'visible', timeout: T(5000) }));
    const path = await hist.evaluate((b) => {
      const p = b.closest('.df-file').querySelector('.df-path').textContent.split(' → ').pop();
      b.click();
      return p;
    });
    await wait('el filtro por ruta', page.waitForSelector('#search-path-clear:not([hidden])', { state: 'attached', timeout: T(5000) }));
    const on = await page.evaluate(() => ({ value: document.querySelector('#search-path').value, url: location.search }));
    if (on.value !== path) throw new Error(`el filtro quedó en «${on.value}», no en «${path}»`);
    if (!on.url.includes('path=')) throw new Error('el historial no dejó la ruta en la URL: ' + on.url);
    await page.click('#search-btn');
    await page.waitForSelector('#search[open]', { timeout: T(3000) });
    await page.click('#search-path-clear');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#search:not([open])', { state: 'attached', timeout: T(3000) });
    await page.keyboard.press('Escape');
  });


  await step(page, 'quién tocó un archivo: el botón del diff lista los últimos commits con su autor, y otro clic lo cierra', async () => {
    // el panel puede seguir cargando el commit que abrió el paso anterior: al llegar, rehace sus archivos (pendiente 1 de
    // la iteración 259: con un localizador, el segundo clic caía en el botón nuevo, abría su lista y el paso fallaba)
    await page.waitForFunction(() => !document.querySelector('#diff-panel').classList.contains('loading'), null, { timeout: T(5000) });
    const file = page.locator('#diff-panel .df-file').first();
    await file.evaluate((d) => (d.open = true));
    await file.locator('.df-blame').waitFor({ timeout: T(5000) });
    // los dos clics, al mismo botón y a su misma lista: si la demo vuelve a dibujar el panel en el medio, el
    // segundo sigue siendo sobre la lista que abrió el primero
    const btn = await file.locator('.df-blame').elementHandle();
    const log = await btn.evaluateHandle((b) => b.closest('.df-file').querySelector('.df-blamelog'));
    if (!/\S/.test((await btn.getAttribute('aria-label')) || '') || /diff\.|undefined/.test(await btn.textContent())) throw new Error('el botón no tiene nombre');
    await btn.click({ timeout: T(5000) });
    await page.waitForFunction((l) => l.querySelector('.df-blamelist li'), log, { timeout: T(5000) }).catch(() => {
      throw new Error('no apareció ningún commit: sin lista');
    });
    if ((await btn.getAttribute('aria-expanded')) !== 'true') throw new Error('aria-expanded no pasó a true');
    const row = await log.evaluate((l) => l.querySelector('.df-blamelist li').textContent);
    if (/undefined|diff\./.test(row) || row.trim().length < 5) throw new Error('fila vacía o con claves: ' + row);
    if (!/\d+\D+\d+/.test(await log.evaluate((l) => l.querySelector('.df-blamelist li .df-blame-lines')?.textContent || ''))) throw new Error('la demo no mostró tramos de líneas');
    const after = await btn.evaluate((b, l) => {
      b.click();
      return { hidden: l.hidden, expanded: b.getAttribute('aria-expanded') };
    }, log);
    if (!after.hidden) throw new Error('el segundo clic no cerró la lista');
    if (after.expanded !== 'false') throw new Error('aria-expanded no volvió a false');
  });
  await step(page, 'dueños del código: cada archivo del diff de la demo dice sus dueños según su CODEOWNERS, sin claves crudas', async () => {
    await page.waitForFunction(() => !document.querySelector('#diff-panel').classList.contains('loading'), null, { timeout: T(5000) });
    // los dueños llegan después que los archivos (la fuente pide el CODEOWNERS una vez): se espera a que estén en todos
    await page
      .waitForFunction(() => {
        const files = [...document.querySelectorAll('#diff-panel:not([hidden]) .df-file')];
        return files.length && files.every((f) => f.querySelector(':scope > .df-fhead > .df-owners'));
      }, null, { timeout: T(5000) })
      .catch(() => {
        throw new Error('algún archivo del diff de la demo quedó sin dueños');
      });
    const seen = await page.evaluate(() =>
      [...document.querySelectorAll('#diff-panel .df-file > .df-fhead > .df-owners')].map((o) => ({ text: o.textContent, title: o.title })),
    );
    for (const o of seen) {
      if (/diff\.|undefined|\{/.test(o.text + o.title) || !/@/.test(o.text)) throw new Error('dueños mal escritos: ' + JSON.stringify(o));
      if (!o.title.includes('.github/CODEOWNERS')) throw new Error('el título no dice de dónde salen: ' + o.title);
    }
  });
  await step(page, 'cambios de un commit: un clic en el grafo cambia de commit, lado a lado con palabras marcadas, filtro y panel ancho', async () => {
    // cada espera dice cuál fue si vence (la corrida larga trae mucha historia de la demo y lo recorta)
    const wait = (what, p) => p.catch((err) => {
      throw new Error(`${what}: ${err.message.split('\n')[0]}`);
    });
    await page.keyboard.press('Escape');
    // el paso anterior dejó el grafo en el primer commit: vuelve a lo último, donde están las etiquetas de rama
    await page.focus('#graph');
    await page.keyboard.press('End');
    // (se desplaza con una transición: las etiquetas aparecen al llegar)
    await wait('las etiquetas de rama a la vista', page.waitForFunction(() => [...document.querySelectorAll('#graph svg .head[role=button]:not(.exit)')].some((h) => getComputedStyle(h).display !== 'none'), null, { timeout: T(3000) }));
    // la ficha de una rama vigente y a la vista (la demo borra ramas fusionadas: una etiqueta puede estar saliendo)
    let tipDiff = null;
    const shownHeads = [];
    for (const h of await page.$$('#graph svg .head[role=button]:not(.exit)')) if (await h.isVisible()) shownHeads.push(h);
    for (const h of shownHeads.slice(0, 6)) {
      await h.focus();
      await page.keyboard.press('Enter');
      tipDiff = await page.waitForSelector('#graph .tip:not([hidden]) .tip-diff', { timeout: T(1000) }).catch(() => null);
      if (tipDiff) break;
      await page.keyboard.press('Escape');
    }
    if (!tipDiff) throw new Error('la ficha de la rama: ninguna de las primeras 6 ramas abrió su ficha con Ver cambios');
    await tipDiff.focus();
    await page.keyboard.press('Enter');
    await wait('el panel al abrir', page.waitForSelector('#diff-panel:not([hidden]) .df-file', { timeout: T(5000) }));
    const idle = () => wait('el panel cargando', page.waitForFunction(() => !document.querySelector('#diff-panel').classList.contains('loading'), null, { timeout: T(5000) }));
    await idle();
    // con el panel abierto, un clic en un merge (4 archivos en la demo) muestra sus cambios, no su ficha: uno que
    // esté en la historia cargada ahora (la demo recorta la vieja) y que no esté saliendo
    const clickMerge = () =>
      page.evaluate(() => {
        const data = [...document.querySelectorAll('#graph svg .node.merge:not(.exit)')].filter((m) => m.__sha);
        const m = data[data.length - 1];
        m?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        return m ? m.__sha.slice(0, 7) : null;
      });
    const atSha = (sha, what) => wait(what, page.waitForFunction((s) => document.querySelector('#diff-panel .df-meta code')?.textContent === s, sha, { timeout: T(5000) }));
    const merge = await clickMerge();
    if (!merge) throw new Error('el grafo no dibuja ningún merge de la demo');
    await atSha(merge, `el clic en el merge ${merge}`);
    await idle();
    if (await page.locator('#graph .tip.pinned:not([hidden])').count()) throw new Error('el clic abrió la ficha en vez de cambiar los cambios');
    const files = await page.locator('#diff-panel .df-jump').count();
    if (files < 4) throw new Error(`el merge trae ${files} archivos`);
    // lado a lado: dos columnas por fila, se recuerda
    await page.click('#diff-panel .df-splitb');
    const split = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('#diff-panel .df-code.df-split .dl-row')];
      return { rows: rows.length, two: rows.every((r) => r.querySelectorAll('.dl-side').length === 2), saved: localStorage.getItem('graphbranch:diffMode'), unified: document.querySelectorAll('#diff-panel .df-code:not(.df-split)').length };
    });
    if (!split.rows || !split.two || split.unified) throw new Error('lado a lado no dibujó dos columnas por fila: ' + JSON.stringify(split));
    if (split.saved !== '"split"') throw new Error(`el modo no se recuerda: ${split.saved}`);
    // las palabras cambiadas se marcan (la demo retoca las líneas que quita): se busca en los commits vecinos
    let marks = await page.locator('#diff-panel .dw').count();
    for (let i = 0; i < 12 && !marks && !(await page.$eval('#diff-panel .df-older', (b) => b.disabled)); i++) {
      await page.click('#diff-panel .df-older');
      await idle();
      await page.locator('#diff-panel .df-file').first().evaluate((d) => d.parentElement.querySelectorAll('.df-file').forEach((x) => (x.open = true)));
      marks = await page.locator('#diff-panel .dw').count();
    }
    if (!marks) throw new Error('ninguna palabra cambiada marcada en 12 commits de la demo');
    // filtro por ruta (desde 4 archivos): se vuelve a un merge con el clic
    const back = await clickMerge();
    if (!back) throw new Error('el merge ya no está en el grafo');
    await atSha(back, `el clic de vuelta en el merge ${back}`);
    await idle();
    await wait('el filtro (4 archivos)', page.waitForSelector('#diff-panel .df-ffield:not([hidden])', { timeout: T(5000) }));
    const first = await page.$eval('#diff-panel .df-jump .df-jpath', (n) => n.textContent);
    const q = first.split('/').pop();
    await page.fill('#diff-panel .df-filter', q);
    const filtered = await page.evaluate(() => ({
      list: [...document.querySelectorAll('#diff-panel .df-files li')].filter((li) => !li.hidden).length,
      secs: [...document.querySelectorAll('#diff-panel .df-file')].filter((s) => !s.hidden).length,
      count: document.querySelector('#diff-panel .df-fcount').textContent,
    }));
    if (filtered.list < 1 || filtered.list >= files || filtered.secs !== filtered.list) throw new Error('el filtro no deja solo lo que coincide: ' + JSON.stringify(filtered));
    if (!/\d/.test(filtered.count) || /\{|undefined/.test(filtered.count)) throw new Error(`la cuenta del filtro dice «${filtered.count}»`);
    await page.press('#diff-panel .df-filter', 'Escape'); // Esc con texto lo borra, sin cerrar el panel
    if (await page.$eval('#diff-panel', (p) => p.hidden)) throw new Error('Esc en el filtro cerró el panel');
    if (await page.$eval('#diff-panel .df-filter', (i) => i.value)) throw new Error('Esc no borró el filtro');
    // plegar y desplegar todo
    await page.click('#diff-panel .df-all');
    const allOpen = await page.$$eval('#diff-panel .df-file', (s) => s.map((x) => x.open));
    await page.click('#diff-panel .df-all');
    const allShut = await page.$$eval('#diff-panel .df-file', (s) => s.map((x) => x.open));
    if (allOpen.some((o) => o !== allOpen[0]) || allShut.some((o) => o === allOpen[0])) throw new Error(`plegar todo: ${allOpen} → ${allShut}`);
    // panel ancho: el código gana lugar y el grafo queda como guía
    const w = () => page.evaluate(() => [document.querySelector('.graph-panel').offsetWidth, document.querySelector('#diff-panel').offsetWidth]);
    const [g0, d0] = await w();
    await page.click('#diff-panel .df-wide');
    await page.waitForFunction(() => document.querySelector('.main').classList.contains('diff-wide'), null, { timeout: T(3000) });
    const [g1, d1] = await w();
    if (!(d1 > d0 && g1 < g0)) throw new Error(`el panel ancho no ensanchó: ${d0}→${d1}, grafo ${g0}→${g1}`);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (over > 0) throw new Error(`la página se desborda ${over}px`);
    // lo elegido se deja como estaba para los pasos que siguen
    await page.click('#diff-panel .df-wide');
    await page.click('#diff-panel .df-unified');
    await page.keyboard.press('Escape');
    if (!(await page.$eval('#diff-panel', (p) => p.hidden))) await page.click('#diff-panel .df-close');
    if (await page.evaluate(() => document.querySelector('.main').classList.contains('diff-wide'))) throw new Error('al cerrar, la vista queda con el ancho del panel');
  });

  await step(page, 'editar el código: desde los cambios de un commit se abre su archivo en la rama, se cambia y el commit llega al grafo con sus cambios', async () => {
    await page.keyboard.press('Escape');
    await page.click('#view-2d');
    // a lo último, donde están las etiquetas de rama, y la ficha de una vigente y a la vista
    await page.focus('#graph');
    await page.keyboard.press('End');
    await page.waitForFunction(() => [...document.querySelectorAll('#graph svg .head[role=button]:not(.exit)')].some((h) => getComputedStyle(h).display !== 'none'), null, { timeout: T(3000) });
    let tipDiff = null;
    const shownHeads = [];
    for (const h of await page.$$('#graph svg .head[role=button]:not(.exit)')) if (await h.isVisible()) shownHeads.push(h);
    for (const h of shownHeads.slice(0, 6)) {
      await h.focus();
      await page.keyboard.press('Enter');
      tipDiff = await page.waitForSelector('#graph .tip:not([hidden]) .tip-diff', { timeout: T(1000) }).catch(() => null);
      if (tipDiff) break;
      await page.keyboard.press('Escape');
    }
    if (!tipDiff) throw new Error('ninguna rama a la vista abrió su ficha con Ver cambios');
    // sin guardar handles: la demo vuelve a dibujar la ficha y el panel, y un handle viejo ya no está en el DOM
    await page.focus('#graph .tip:not([hidden]) .tip-diff');
    await page.keyboard.press('Enter');
    const editSel = '#diff-panel .df-file[open] .df-edit';
    await page.waitForSelector(editSel, { timeout: T(5000) });
    const label = await page.getAttribute(editSel, 'aria-label');
    const branchOf = await page.$eval('#diff-panel .df-branch', (n) => n.textContent).catch(() => '');
    await page.click(editSel, { timeout: T(5000) });
    await page.waitForSelector('#editor[open]', { timeout: T(3000) });
    await page.waitForFunction(() => {
      const a = document.querySelector('#editor-text');
      return a && !a.readOnly && a.value.length > 0;
    }, null, { timeout: T(5000) });
    const opened = await page.evaluate(() => ({
      path: document.querySelector('#editor-path').value,
      branch: document.querySelector('#editor-branch').value,
      msg: document.querySelector('#editor-message').value,
      save: document.querySelector('#editor .ed-save').disabled,
      sum: document.querySelector('#editor .ed-sum').textContent,
      settings: !document.querySelector('#editor .ed-settings').hidden,
    }));
    if (!label || !label.includes(opened.path)) throw new Error(`el botón Editar no nombra su archivo: ${label}`);
    if (branchOf && !branchOf.includes(opened.branch)) throw new Error(`abrió la rama ${opened.branch} y el commit es ${branchOf}`);
    if (!opened.save || opened.settings) throw new Error('sin cambios no se puede hacer commit, y la demo no pide token: ' + JSON.stringify(opened));
    if (!opened.msg.includes(opened.path) || /\{|undefined/.test(opened.msg + opened.sum)) throw new Error('el mensaje propuesto: ' + JSON.stringify(opened));
    const before = await page.$eval('#editor-text', (a) => a.value);
    await page.fill('#editor-text', before + '// editado desde GraphBranch\n');
    const sum = await page.textContent('#editor .ed-sum');
    if (!/\+1\b/.test(sum)) throw new Error(`el resumen no cuenta la línea agregada: ${sum}`);
    // cerrar con cambios sin guardar pregunta; se puede seguir editando
    page.once('dialog', (d) => d.dismiss());
    await page.click('#editor .ed-cancel');
    if (!(await page.$eval('#editor', (d) => d.open))) throw new Error('cerró sin preguntar por los cambios sin guardar');
    await page.click('#editor .ed-save');
    await page.waitForSelector('#editor .ed-note[data-kind="ok"]', { timeout: T(5000) });
    const note = await page.textContent('#editor .ed-note');
    if (/\{|undefined/.test(note)) throw new Error(`aviso sin resolver: ${note}`);
    await page.click('#editor .ed-close'); // ya guardado: cierra sin preguntar
    await page.waitForSelector('#editor:not([open])', { state: 'attached', timeout: T(3000) });
    // el commit nuevo está entre los siguientes del que se veía (la demo pudo sumar otro a la rama mientras tanto):
    // se avanza hasta él, y sus cambios son los de verdad
    for (let i = 0; i < 6 && (await page.textContent('#diff-panel .df-msg')) !== opened.msg; i++) {
      await page.waitForFunction(() => !document.querySelector('#diff-panel .df-newer').disabled, null, { timeout: T(5000) });
      const was = await page.textContent('#diff-panel .df-msg');
      await page.focus('#diff-panel .df-newer');
      await page.keyboard.press('Enter');
      // una señal y no 200 ms: bajo carga el commit siguiente tarda en cargar, y un segundo Enter sobre el panel a
      // medio cambiar se pasaba del commit buscado (el panel queda en uno más nuevo y el mensaje nunca coincide)
      await page.waitForFunction((w) => {
        const m = document.querySelector('#diff-panel .df-msg')?.textContent;
        return m && m !== w && !document.querySelector('#diff-panel.loading');
      }, was, { timeout: T(5000) });
    }
    await page.waitForFunction((m) => document.querySelector('#diff-panel .df-msg')?.textContent === m, opened.msg, { timeout: T(5000) });
    await page.waitForSelector('#diff-panel:not(.loading) .df-file .dl-add', { timeout: T(5000) });
    const diff = await page.evaluate(() => ({ files: [...document.querySelectorAll('#diff-panel .df-jump .df-jpath')].map((n) => n.textContent), added: [...document.querySelectorAll('#diff-panel .dl-add .lc')].map((n) => n.textContent) }));
    if (diff.files.length !== 1 || diff.files[0] !== opened.path) throw new Error('el commit del editor cambió otros archivos: ' + diff.files.join(', '));
    if (!diff.added.includes('// editado desde GraphBranch')) throw new Error('sus cambios no son los escritos: ' + diff.added.join(' | '));
    const feed = await page.textContent('#feed');
    if (!feed.includes(opened.msg)) throw new Error('el commit no llegó al panel de actividad');
    await page.keyboard.press('Escape');
  });

  await step(page, 'cambia a árabe en vivo (derecha a izquierda)', async () => {
    await page.selectOption('#lang-select', 'ar');
    await page.waitForFunction(() => document.documentElement.dir === 'rtl', null, { timeout: T(5000) });
    await loaded(page);
    await page.selectOption('#lang-select', 'es');
    await page.waitForFunction(() => document.documentElement.dir !== 'rtl', null, { timeout: T(5000) });
    await loaded(page);
  });

  await step(
    page,
    'cambiar a un repo que no existe no deja datos de la demo',
    async () => {
      await page.unroute('https://api.github.com/**');
      await page.route('https://api.github.com/**', (r) => r.fulfill({ status: 404, json: { message: 'Not Found' } }));
      await page.fill('#repo-input', 'nadie/no-existe');
      await page.press('#repo-input', 'Enter');
      await page.waitForSelector('#overlay:not([hidden])', { timeout: T(5000) });
      await page.waitForFunction(() => document.querySelector('#status')?.dataset.state === 'error', null, { timeout: T(10000) });
      const stats = await page.$$eval('.stat-value', (els) => els.map((e) => e.textContent.trim()));
      if (stats.slice(0, 3).some((v) => v !== '–')) throw new Error(`quedan cifras del repo anterior: ${stats.join(', ')}`);
      // sin datos propios, el Replay no tiene nada que reproducir (antes reproducía la demo)
      await page.click('#replay-btn');
      await page.waitForTimeout(500);
      if (await page.locator('#replay').isVisible()) throw new Error('el Replay reproduce el repo anterior');
    },
    { allow: /status of 404/ },
  );

  await step(
    page,
    'un repo vacío (409 «Git Repository is empty») se rotula «Repo vacío» y no reintenta cada pocos segundos',
    async () => {
      await page.unroute('https://api.github.com/**');
      await page.route('https://api.github.com/**', (r) => {
        const path = new URL(r.request().url()).pathname;
        if (/^\/repos\/acme\/vacio\/(commits|branches)/.test(path)) return r.fulfill({ status: 409, json: { message: 'Git Repository is empty.' } });
        if (path === '/repos/acme/vacio') return r.fulfill({ json: { name: 'vacio', owner: { login: 'acme' }, default_branch: 'main', html_url: 'https://github.com/acme/vacio' } });
        if (path.endsWith('/events')) return r.fulfill({ json: [] });
        return r.fulfill({ status: 404, json: { message: 'Not Found' } });
      });
      await page.fill('#repo-input', 'acme/vacio');
      await page.press('#repo-input', 'Enter');
      await page.waitForFunction(() => document.querySelector('#status-text')?.textContent === 'Repo vacío', null, { timeout: T(10000) });
      const { sub, title } = await page.$eval('#status', (el) => ({ sub: el.querySelector('#status-sub').textContent, title: el.title }));
      if (!/vacío/.test(title)) throw new Error(`el detalle no dice que está vacío: «${title}»`);
      // sin token, el reintento es de 5 minutos (unos 300 s), no los 5 s del primer fallo de red
      const secs = Number((sub.match(/(\d+)\s*s/) || [])[1]);
      if (!/min/.test(sub) && !(secs > 120)) throw new Error(`reintenta demasiado pronto: «${sub}»`);
      // el aviso de repo vacío, no la tarjeta de error con «Reintentar»
      const ov = await page.$eval('#overlay', (o) => ({ kind: o.dataset.kind, text: o.textContent }));
      if (ov.kind !== 'empty' || !/todavía no tiene commits/.test(ov.text)) throw new Error(`el overlay no dice que el repo está vacío: ${ov.kind} «${ov.text.trim()}»`);
    },
    { allow: /status of (404|409)/ },
  );

  await page.context().close();
}

/** Espera a que terminen las transiciones y animaciones finitas de la página (no un tiempo fijo: con el
    equipo cargado 500 ms no alcanzan para las de 0,6 s). */
const transitionsDone = (page) =>
  page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); // deja arrancar las transiciones
    const fin = () => document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity && a.playState === 'running');
    for (let i = 0, a = fin(); a.length && i < 20; i++, a = fin()) await Promise.all(a.map((x) => x.finished.catch(() => {})));
  });

/** Textos visibles con poco contraste contra su fondo efectivo: 4,5:1, o 3:1 si es grande (los grafos y
    lo escondido quedan fuera: sus colores son los de cada rama, sobre un lienzo). */
const lowContrast = (page) =>
  page.evaluate(() => {
    const parse = (c) => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return { r, g, b, a };
    };
    const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const lum = ({ r, g, b }) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const over = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 });
    const backdrop = (el) => {
      const layers = [];
      for (let n = el; n; n = n.parentElement) {
        const cs = getComputedStyle(n);
        if (cs.backgroundImage !== 'none') return null; // degradados o imágenes: no se puede calcular
        const c = parse(cs.backgroundColor);
        if (c && c.a > 0) {
          layers.push(c);
          if (c.a >= 1) break;
        }
      }
      return layers.reverse().reduce((bg, c) => over(c, bg), { r: 255, g: 255, b: 255, a: 1 });
    };
    const out = [];
    const seen = new Set();
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const el = walk.currentNode.parentElement;
      if (!el || seen.has(el) || !walk.currentNode.textContent.trim()) continue;
      seen.add(el);
      const cs = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
      if (el.closest('[hidden], .sr-only, [aria-hidden=true], #graph3d, .graph-wrap')) continue; // .graph-wrap: el grafo 2D y los de la vista conjunta
      const fg = parse(cs.color);
      const bg = backdrop(el);
      if (!fg || !bg) continue;
      const [hi, lo] = [lum(over(fg, bg)), lum(bg)].sort((x, y) => y - x);
      const ratio = (hi + 0.05) / (lo + 0.05);
      const size = parseFloat(cs.fontSize);
      const large = size >= 24 || (+cs.fontWeight >= 700 && size >= 18.66);
      if (ratio < (large ? 3 : 4.5)) out.push(`${ratio.toFixed(2)}:1 «${walk.currentNode.textContent.trim().slice(0, 24)}» (${el.className || el.tagName.toLowerCase()})`);
    }
    return out;
  });

/* ---------- varios repos a la vez ---------- */

/**
 * GitHub simulado para la web: los repos que se le pidan, cada uno con su rama main, sin token
 * (modo lista). `push` suma un commit a una rama, como si alguien lo subiera ahora.
 */
function fakeGitHub() {
  const repos = new Map();
  const orgs = new Set(); // los dueños que son organizaciones (los demás, usuarios)
  let orgPage = 100; // cuántos repos trae cada página de la lista de un dueño (`orgPage(n)` la achica, para que haya dos)
  let viewer = null; // el usuario del token (/user), para «Mis repos»: sin él, /user responde 401
  const t0 = Date.now(); // la fecha de los pushes en las listas: la misma en cada consulta, así dos listas se comparan («Mis repos»)
  let quedan = 4900;
  let renueva = Math.floor(Date.now() / 1000) + 3600; // la hora de cuota es fija, como en GitHub
  const calls = [];
  // las escrituras aparte: `calls` anota también los GET del sondeo en vivo, y una lectura en la ventana de un
  // paso parecía una escritura (falló así «editar sin token» en la 172 y el 2026-11-01, a carga 7 a 12 en 4 CPU)
  const writes = [];
  let n = 0;
  const sha = (s) => createHash('sha1').update(s).digest('hex');
  /** `at` (ms) fecha el commit a mano, para una rama sin actividad hace semanas; sin él, ahora. */
  const commit = (r, branch, message, at = null) => {
    const parent = r.branches.get(branch) || null;
    const id = sha(`${r.full}:${++n}`);
    const date = new Date(at ?? Date.now() - (parent ? 0 : 3600e3) + n).toISOString();
    r.commits.set(id, {
      sha: id,
      parents: parent ? [{ sha: parent }] : [],
      commit: { message, author: { name: 'Ana', date }, committer: { date } },
      html_url: `https://github.com/${r.full}/commit/${id}`,
      author: null,
    });
    r.branches.set(branch, id);
    r.pushed = n;
  };
  /** Un repo; `more` puede marcarlo como fork o archivado (para la lista de su organización). */
  const repo = (full, more = {}) => {
    if (!repos.has(full)) {
      const r = { full, branches: new Map(), commits: new Map(), ...more };
      for (let i = 0; i < 4; i++) commit(r, 'main', `inicio ${i} de ${full}`);
      repos.set(full, r);
    }
    return repos.get(full);
  };
  /** /orgs/{org}/repos y /users/{u}/repos: sus repos, el de push más reciente primero. `pushedAt` (en `more` de `repo`)
      fecha a mano su último push, para una entrega antes o después del plazo de una tarea. */
  const listed = (owner, withPrivate = false) =>
    [...repos.values()]
      .filter((r) => r.full.split('/')[0] === owner && (withPrivate || !r.private))
      .sort((a, b) => b.pushed - a.pushed)
      .map((r) => ({ name: r.full.split('/')[1], owner: { login: owner, type: orgs.has(owner) ? 'Organization' : 'User' }, fork: !!r.fork, archived: !!r.archived, private: !!r.private, pushed_at: r.pushedAt || new Date(t0 - 1e6 + r.pushed).toISOString() }));
  const orgEvents = []; // /orgs/{org}/events de cada organización: el más reciente primero
  const repoEvents = new Map(); // /repos/{full}/events: el más reciente primero
  const route = (path, q) => {
    const own = path.match(/^\/(orgs|users)\/([^/]+)\/repos$/);
    if (own) {
      // como GitHub: la de un usuario trae solo sus públicos, aunque haya token; la de una organización, también los privados
      const [, kind, who] = own;
      const found = kind === 'orgs' ? orgs.has(who) : !orgs.has(who) && listed(who, true).length > 0;
      const all = found ? listed(who, kind === 'orgs') : [];
      const at = Number(q.get('page') || 1);
      const next = all.length > at * orgPage ? { headers: { Link: `<https://api.github.com/organizations/1/repos?page=${at + 1}>; rel="next"` } } : {};
      return found ? { body: all.slice((at - 1) * orgPage, at * orgPage), ...next } : { status: 404, body: { message: 'Not Found' } };
    }
    // «Mis repos»: quién es el token, sus organizaciones y los repos a los que llega (affiliation=owner o organization_member)
    if (/^\/user(\/orgs|\/repos)?$/.test(path) && !viewer) return { status: 401, body: { message: 'Requires authentication' } };
    if (path === '/user') return { body: { login: viewer, type: 'User' } };
    if (path === '/user/orgs') return { body: [...orgs].map((login) => ({ login })) };
    if (path === '/user/repos') {
      const aff = q.get('affiliation') || 'owner,collaborator,organization_member';
      const owners = [...(aff.includes('owner') ? [viewer] : []), ...(aff.includes('organization_member') ? orgs : [])];
      return { body: owners.flatMap((o) => listed(o, true)).sort((a, b) => Date.parse(b.pushed_at) - Date.parse(a.pushed_at)) };
    }
    const evs = path.match(/^\/orgs\/([^/]+)\/events$/);
    if (evs && orgs.has(evs[1])) return { body: orgEvents };
    if (path === '/search/issues') {
      // al abrir la salud: los issues con más 👍 (ítem 315); los enlaces y el título los escribe cualquiera
      return { body: { total_count: 1, items: (q.get('q') || '').includes('repo:o/m ') ? [{ number: 50, title: '<img src=x onerror="document.body.dataset.pwned=1">', html_url: 'https://evil.example/x', created_at: '2026-01-01T00:00:00Z', reactions: { '+1': 1500 } }] : [] } };
    }
    const m = path.match(/^\/repos\/([^/]+\/[^/]+)(\/.*)?$/);
    if (!m || !repos.has(m[1])) return { status: 404, body: { message: 'Not Found' } };
    const r = repos.get(m[1]);
    const [owner, name] = m[1].split('/');
    const rest = m[2] || '';
    if (!rest) return { body: { name, owner: { login: owner }, default_branch: 'main', html_url: `https://github.com/${m[1]}`, private: !!r.private, description: '', open_issues_count: r.openItems ?? 0, stargazers_count: r.stars ?? 0, forks_count: r.forks ?? 0, has_pages: m[1] === 'o/m' || !!r.pagesWorkflow, ...(r.size != null && { size: r.size }), ...(r.parent && { fork: true, parent: r.parent }) } }; // GitHub cuenta issues y PRs juntos; o/m tiene sitio de Pages (ítem 329)
    if (rest === '/branches') return { body: [...r.branches].map(([b, s]) => ({ name: b, commit: { sha: s }, protected: false })) };
    if (rest === '/pulls' && m[1] === 'o/b') {
      const pr = (number, title, draft, extra = {}) => ({ number, title, html_url: `https://github.com/o/b/pull/${number}`, state: 'open', draft, head: { ref: 'main', repo: { full_name: 'o/b' } }, base: { ref: 'main' }, user: { login: 'bea', avatar_url: null }, created_at: new Date(Date.now() - number * 60000).toISOString(), ...extra });
      return { body: [pr(7, 'Cambio en revisión', false, { requested_reviewers: [{ login: 'ana' }] }), pr(8, 'Borrador a medias', true)] };
    }
    if (rest === '/events' && repoEvents.has(m[1])) return { body: repoEvents.get(m[1]) };
    if (rest === '/releases') return { body: [{ tag_name: '<img src=x>', published_at: '2026-01-02T00:00:00Z', html_url: 'https://evil.example/r', immutable: true, assets: [{ download_count: 7 }, { download_count: 5 }] }] }; // las descargas de los releases, inmutable (ítem 335)
    if (rest === '/languages') return { body: { JavaScript: 900, '<b>CSS</b>': 100 } }; // al abrir la salud: de qué está hecho el repo
    if (rest === '/issues' && q.get('labels') === 'good first issue') {
      // al abrir la salud: los issues para empezar; la API mezcla los PRs, y el título lo escribe cualquiera
      return { body: m[1] === 'o/m' ? [{ number: 31, title: 'Un PR que no va', created_at: '2026-01-02T00:00:00Z', pull_request: {} }, ...Array.from({ length: 9 }, (_, i) => ({ number: 30 - i, title: i ? `Arreglo ${i}` : '<img src=x onerror="document.body.dataset.pwned=1">', html_url: 'https://evil.example/x', created_at: '2026-01-01T00:00:00Z' }))] : [] };
    }
    if (rest === '/issues' && q.get('sort') === 'updated') {
      // al abrir la salud: los issues con sub-issues (ítem 314), mezclados con los PRs y con los que no tienen
      return { body: m[1] === 'o/m' ? [{ number: 41, title: 'Un PR', pull_request: {}, sub_issues_summary: { total: 2, completed: 1 } }, { number: 42, title: '<img src=x onerror="document.body.dataset.pwned=1">', html_url: 'https://evil.example/x', labels: [{ name: '<b>raro</b>' }, { name: 'área: ui' }], sub_issues_summary: { total: 2, completed: 1 } }, { number: 43, title: 'Sin partes', sub_issues_summary: { total: 0, completed: 0 } }] : [] };
    }
    if (rest === '/issues/42/sub_issues') return { body: [{ number: 44, title: 'Parte <b>lista</b>', state: 'closed', html_url: 'https://evil.example/x' }, { number: 7, title: 'Parte en otro repo', state: 'open', repository_url: 'https://api.github.com/repos/o/b' }] };
    if (rest === '/issues/comments') return { body: [] }; // al abrir la salud con token (ítem 322)
    if (rest === '/community/profile') return { body: { health_percentage: 28, files: { readme: { html_url: 'https://github.com/x' }, license: null } } }; // al abrir la salud: perfil de comunidad
    if (rest === '/actions/runs' && q.get('status') === 'waiting') return { body: { total_count: 1, workflow_runs: m[1] === 'o/m' ? [{ id: 77, status: 'waiting', name: 'Deploy', display_title: '<img src=x onerror="document.body.dataset.pwned=1">', head_branch: 'main', created_at: '2026-01-02T00:00:00Z', html_url: 'https://evil.example/x' }] : [] } }; // al abrir la salud (ítem 321)
    if (r.pagesWorkflow) { // un sitio que publica un workflow propio (ítem 376): su último despliegue lo hizo la corrida 900, y la 901 falló después
      if (rest === '/pages') return { body: { status: 'built', html_url: `https://${owner}.github.io/${name}/`, build_type: 'workflow' } };
      if (rest === '/deployments' && q.get('environment') === 'github-pages') return { body: [{ id: 5, environment: 'github-pages' }] };
      if (rest === '/deployments/5/statuses') return { body: [{ state: 'success', log_url: `https://github.com/${m[1]}/actions/runs/900/job/1` }] };
      if (rest === '/actions/runs/900') return { body: { id: 900, workflow_id: 12, head_branch: 'main', name: 'Deploy', status: 'completed', conclusion: 'success' } };
      if (rest === '/actions/workflows/12/runs') return { body: { workflow_runs: [{ id: 901, name: 'Deploy <img src=x onerror="document.body.dataset.pwned=1">', status: 'completed', conclusion: 'failure', html_url: 'https://evil.example/x', updated_at: new Date(Date.now() - 2 * 36e5).toISOString() }] } };
    }
    if (rest === '/pages' && m[1] === 'o/m') return { body: { status: 'errored', html_url: 'https://o.github.io/m/', build_type: 'legacy' } }; // al abrir la salud (ítem 329); los demás repos no tienen sitio (404)
    if (rest === '/pages/builds/latest' && m[1] === 'o/m') return { body: { status: 'errored', error: { message: 'Falta <img src=x onerror="document.body.dataset.pwned=1"> en _config.yml' }, created_at: new Date(Date.now() - 3 * 36e5).toISOString() } };
    if (rest === '/actions/cache/usage') return { body: m[1] === 'o/m' ? { active_caches_size_in_bytes: 3 * 1024 ** 2, active_caches_count: 2 } : { active_caches_size_in_bytes: 0, active_caches_count: 0 } }; // al abrir la salud (ítem 328)
    if (rest === '/actions/runs') return { body: { workflow_runs: [] } }; // al abrir la salud: cuánto tarda el CI
    if (rest.startsWith('/rules/branches/')) return { body: [] }; // al abrir la ficha de la rama por defecto
    if (rest.startsWith('/compare/original%3Amain...')) return { body: { ahead_by: 4, behind_by: 7 } }; // al abrir la salud de un fork (ítem 318)
    if (rest.startsWith('/compare/')) return { body: { status: 'ahead', ahead_by: 1, behind_by: 0, commits: [], files: [] } }; // y la de otra
    if (rest === '/tags') return { body: r.tags || [] };
    if (rest === '/events' || rest === '/pulls' || rest === '/deployments' || rest === '/forks' || rest === '/activity' || rest === '/stats/code_frequency' || rest === '/stats/commit_activity' || rest === '/stats/contributors' || rest === '/milestones' || rest === '/security-advisories') return { body: [] }; // /activity: solo con token
    if (rest === '/commits') {
      let s = r.branches.get(q.get('sha')) || q.get('sha');
      const out = [];
      while (s && r.commits.has(s) && out.length < Number(q.get('per_page') || 30)) {
        out.push(r.commits.get(s));
        s = r.commits.get(s).parents[0]?.sha;
      }
      return out.length ? { body: out } : { status: 404, body: { message: 'No commit found' } };
    }
    const reviews = rest.match(/^\/pulls\/(\d+)\/reviews$/); // las revisiones de un PR (`prReviews` en `more` de `repo`: número -> lista)
    if (reviews) return r.prReviews?.has(Number(reviews[1])) ? { body: r.prReviews.get(Number(reviews[1])) } : { status: 404, body: { message: 'Not Found' } };
    if (/^\/commits\/[^/]+\/check-runs$/.test(rest)) return { body: { total_count: 1, check_runs: [{ status: 'completed', conclusion: 'success' }] } };
    const file = rest.match(/^\/contents\/(.+)$/); // un archivo de una rama (el editor, js/editor.js)
    if (file) return { body: { type: 'file', encoding: 'base64', size: 20, content: Buffer.from(`// ${decodeURIComponent(file[1])} en ${q.get('ref')}\n`).toString('base64'), sha: 'blob-' + file[1].length } };
    const one = rest.match(/^\/commits\/([0-9a-f]{40})$/); // los cambios de un commit (el panel de js/diff.js)
    if (one && r.commits.has(one[1])) return { body: { ...r.commits.get(one[1]), files: [{ filename: 'src/app.js', status: 'modified', additions: 1, deletions: 1, patch: '@@ -1,2 +1,2 @@\n const a = 1;\n-const limit = 50;\n+const limit = 100;' }] } };
    return { status: 404, body: { message: 'Not Found' } };
  };
  return {
    calls,
    writes,
    repo,
    org: (name) => orgs.add(name),
    orgPage: (n) => (orgPage = n),
    repos: () => repos,
    me: (login) => (viewer = login),
    repoEvent: (full, ev) => {
      if (!repoEvents.has(full)) repoEvents.set(full, []);
      const list = repoEvents.get(full);
      list.unshift({ id: `${full}:${list.length + 1}`, actor: { login: 'ana' }, created_at: new Date().toISOString(), payload: {}, ...ev });
    },
    orgEvent: (ev) => orgEvents.unshift({ id: String(orgEvents.length + 1), actor: { login: 'ana' }, created_at: new Date().toISOString(), payload: {}, ...ev }),
    push: (full, branch, message, at) => commit(repo(full), branch, message, at),
    handle: (r) => {
      const u = new URL(r.request().url());
      calls.push(u.pathname);
      const method = r.request().method();
      if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) writes.push(`${method} ${u.pathname}`);
      const { status = 200, body, headers = {} } = route(u.pathname, u.searchParams);
      return r.fulfill({
        status,
        contentType: 'application/json',
        headers: {
          'access-control-allow-origin': '*',
          'access-control-expose-headers': 'ETag, Link, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, X-RateLimit-Resource',
          'x-ratelimit-limit': '5000',
          'x-ratelimit-remaining': String(quedan),
          'x-ratelimit-reset': String(renueva),
          'x-ratelimit-resource': 'core',
          ...headers,
        },
        body: JSON.stringify(body),
      });
    },
    /** Cuántas consultas dice la API que quedan, y en cuántos segundos se renuevan. */
    left: (n, seconds = 3600) => {
      quedan = n;
      renueva = Math.floor(Date.now() / 1000) + seconds;
    },
  };
}

/** Con la API simulada no hace falta esperar el minuto entre ciclos de un repo sin token. */
const quickCycles = () => {
  const hook = () => {
    const P = window.GB?.GitHubSource?.prototype;
    if (!P) return setTimeout(hook, 5);
    const next = P.nextDelay;
    P.nextDelay = function (...args) {
      return Math.min(1200, next.apply(this, args));
    };
  };
  hook();
};

/** Las pestañas: nombre, si es la que está a la vista, su estado y sus novedades sin ver. */
const repoTabs = (page) =>
  page.$$eval('#repo-tabs .rt', (els) =>
    els.map((e) => ({
      name: e.querySelector('.rt-name').textContent,
      on: e.querySelector('.rt-main').getAttribute('aria-current') === 'true',
      state: e.dataset.state,
      unread: e.querySelector('.rt-n').textContent,
    })),
  );

if (seccion('Varios repos a la vez'))
{
  const gh = fakeGitHub();
  for (const r of ['o/a', 'o/b', 'o/c']) gh.repo(r);
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await page.unroute('https://api.github.com/**');
  await page.route('https://api.github.com/**', gh.handle);
  await page.addInitScript(quickCycles);
  const shown = () => page.textContent('#repo-link');

  await step(page, 'sigue los repos de la URL, cada uno en su pestaña', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=o/a&repo=o/b`);
    await loaded(page);
    await page.waitForFunction(() => [...document.querySelectorAll('#repo-tabs .rt')].filter((t) => t.dataset.state === 'live').length === 2, null, { timeout: T(15000) });
    const tabs = await repoTabs(page);
    const names = tabs.map((t) => `${t.name}${t.on ? '*' : ''}`).join(' ');
    if (names !== 'o/a* o/b') throw new Error(`pestañas: ${names}`);
    if ((await shown()) !== 'o/a') throw new Error(`el grafo muestra ${await shown()}`);
    const saved = await page.evaluate(() => localStorage.getItem('graphbranch:repos'));
    if (saved !== '["o/a","o/b"]') throw new Error(`se guardó ${saved}`);
  });

  await step(page, 'con un repo real a la vista, el campo del repo deja espacio para escribir otro', async () => {
    // un repo real suma «Probar un comando» (y la app de escritorio, «Abrir carpeta…»): antes aplastaban el campo
    await page.waitForSelector('#rehearse-btn:not([hidden])', { timeout: T(10000) });
    const bad = [];
    try {
      for (const [width, folder] of [[1875, true], [1536, false], [1280, true], [1024, false]]) {
        await page.setViewportSize({ width, height: 800 });
        await page.evaluate((f) => (document.getElementById('folder-btn').hidden = !f), folder);
        const r = await page.evaluate(() => {
          const box = (sel) => document.querySelector(sel).getBoundingClientRect();
          return { field: box('.repo-field'), input: box('#repo-input').width, connect: box('#repo-form .btn-primary'), sw: document.documentElement.scrollWidth };
        });
        const tapa = r.connect.top < r.field.bottom && r.connect.left < r.field.right - 1;
        if (r.input < 120 || tapa || r.sw > width) bad.push(`${width} px${folder ? ' con «Abrir carpeta…»' : ''}: campo de ${Math.round(r.input)} px${tapa ? ', Conectar encima' : ''}${r.sw > width ? `, desborda a ${r.sw} px` : ''}`);
      }
    } finally {
      await page.evaluate(() => (document.getElementById('folder-btn').hidden = true));
      await page.setViewportSize({ width: 1280, height: 800 });
    }
    if (bad.length) throw new Error(bad.join(' · '));
  });

  await step(page, 'CI en el grafo: la rama por defecto lleva la marca de sus checks', async () => {
    const mark = await page.waitForSelector('.h-ci.ci-success, .h3-ci.ci-success', { timeout: T(10000) });
    const title = await mark.getAttribute('title');
    if (!title && !(await mark.$('title'))) throw new Error('la marca de CI no dice qué significa');
  });

  await step(page, 'lo nuevo del repo que no se ve llega con su nombre y a su pestaña', async () => {
    gh.push('o/b', 'main', 'arreglo que llega por detrás');
    const toast = await page.waitForSelector('#toasts .toast .toast-repo', { timeout: T(15000) });
    const from = await toast.textContent();
    await page.waitForFunction(() => document.querySelector('#repo-tabs .rt:nth-child(2) .rt-n')?.textContent === '1', null, { timeout: T(5000) });
    const label = await page.textContent('#feed .act-repo');
    if (from !== 'o/b') throw new Error(`el aviso dice ${from}`);
    if (label !== 'o/b') throw new Error(`el panel dice ${label}`);
    if ((await shown()) !== 'o/a') throw new Error('el grafo cambió de repo solo');
  });

  await step(page, 'las pestañas y el repo de cada aviso se leen (contraste, tema claro y oscuro)', async () => {
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme });
      await transitionsDone(page); // los colores cambian con transición: se mide cuando terminan
      const bad = await lowContrast(page);
      if (bad.length) throw new Error(`${colorScheme}: ${bad.length} textos con poco contraste, como ${bad.slice(0, 3).join(', ')}`);
    }
    await page.emulateMedia({ colorScheme: 'light' });
  });

  await step(page, 'cambiar de pestaña muestra el otro repo sin volver a cargarlo', async () => {
    const loads = () => gh.calls.filter((c) => c === '/repos/o/b').length;
    const before = loads();
    await page.click('#repo-tabs .rt:nth-child(2) .rt-main');
    await page.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'o/b', null, { timeout: T(5000) });
    await loaded(page);
    const tabs = await repoTabs(page);
    const commits = await page.textContent('#st-commits');
    const url = await page.evaluate(() => new URL(location.href).searchParams.getAll('repo').join(' '));
    if (!tabs[1].on || tabs[1].unread) throw new Error(`la pestaña de o/b: ${JSON.stringify(tabs[1])}`);
    if (commits !== '5') throw new Error(`el resumen dice ${commits} commits (o/b tiene 5)`);
    if (loads() !== before) throw new Error('volvió a pedir el repo a GitHub');
    if (url !== 'o/b o/a') throw new Error(`la URL lleva ${url}`);
  });

  await step(page, 'alias de una pestaña: F2 la renombra, se recuerda y el nombre real sigue accesible', async () => {
    await page.focus('#repo-tabs .rt:nth-child(2) .rt-main');
    await page.keyboard.press('F2');
    const input = page.locator('#repo-tabs .rt-alias');
    await input.waitFor({ timeout: T(3000) });
    if (!(await page.evaluate(() => document.activeElement?.classList.contains('rt-alias')))) throw new Error('F2 no dejó el foco en el campo del alias');
    await page.keyboard.type('  Mi   producto ');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#repo-tabs .rt-alias', { state: 'detached', timeout: T(3000) });
    const tab = (await repoTabs(page))[1];
    if (tab.name !== 'Mi producto') throw new Error(`la pestaña dice «${tab.name}»`);
    const real = await page.evaluate(() => ({
      sr: document.querySelector('#repo-tabs .rt:nth-child(2) .rt-sr').textContent,
      title: document.querySelector('#repo-tabs .rt:nth-child(2) .rt-main').title,
      close: document.querySelector('#repo-tabs .rt:nth-child(2) .rt-close').getAttribute('aria-label'),
      saved: localStorage.getItem('graphbranch:alias:github:o/b') ?? localStorage.getItem('graphbranch:alias:o/b'),
      link: document.querySelector('#repo-link')?.textContent,
      url: new URLSearchParams(location.search).getAll('repo').join(' '),
      focus: document.activeElement?.className,
    }));
    if (!real.sr.includes('o/b') || !real.title.includes('o/b') || !real.close.includes('o/b')) throw new Error(`el nombre real se perdió: ${JSON.stringify(real)}`);
    if (real.saved !== '"Mi producto"') throw new Error(`no se guardó el alias: ${real.saved}`);
    if (real.link !== 'o/b' || real.url !== 'o/b o/a') throw new Error(`el alias tocó el repo o la URL: ${JSON.stringify(real)}`);
    if (real.focus !== 'rt-main') throw new Error(`el foco quedó en ${real.focus}`);
    // Esc deja el alias como estaba y vacío lo quita
    await page.keyboard.press('F2');
    await page.keyboard.type('otro');
    await page.keyboard.press('Escape');
    if ((await repoTabs(page))[1].name !== 'Mi producto') throw new Error('Esc cambió el alias');
    await page.keyboard.press('F2');
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Enter');
    if ((await repoTabs(page))[1].name !== 'o/b') throw new Error('vaciar el alias no devolvió el nombre real');
  });

  await step(page, 'clic en una actividad de otro repo lleva a su pestaña', async () => {
    gh.push('o/a', 'main', 'cambio en a');
    const item = page.locator('#feed .act', { has: page.locator('.act-repo', { hasText: 'o/a' }) }).first();
    await item.waitFor({ timeout: T(15000) });
    await item.locator('.act-main').click();
    await page.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'o/a', null, { timeout: T(5000) });
  });

  await step(page, 'Conectar un repo que ya se sigue no lo repite', async () => {
    await page.fill('#repo-input', 'https://github.com/o/b');
    await page.press('#repo-input', 'Enter');
    await page.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'o/b', null, { timeout: T(5000) });
    const n = (await repoTabs(page)).length;
    if (n !== 2) throw new Error(`hay ${n} pestañas`);
  });

  await step(page, 'vista conjunta: «Todos» muestra cada repo en su tarjeta, en vivo, y sus cambios sin cambiar de pestaña', async () => {
    await page.focus('#all-tab'); // con el teclado
    await page.keyboard.press('Enter');
    await page.waitForSelector('#all-panel:not([hidden]) .rc-card .graph-svg .node', { timeout: T(5000) });
    const on = await page.evaluate(() => ({
      pressed: document.querySelector('#all-tab').getAttribute('aria-pressed'),
      graph: getComputedStyle(document.querySelector('.graph-panel')).display,
      stats: getComputedStyle(document.querySelector('.stats')).display,
      cards: [...document.querySelectorAll('.rc-card')].map((c) => ({ name: c.querySelector('.rc-name').textContent, nodes: c.querySelectorAll('.graph-svg .node').length, stats: c.querySelector('.rc-stats').textContent })),
      current: document.querySelectorAll('#repo-tabs [aria-current="true"]').length,
      url: new URL(location.href).searchParams.get('all'),
      saved: localStorage.getItem('graphbranch:all'),
      sum: document.querySelector('#all-sum').textContent,
      label: document.querySelector('#all-tab').getAttribute('aria-label'),
      named: [...document.querySelectorAll('.rc-card .rc-graph')].map((g) => `${g.getAttribute('role')}|${g.getAttribute('aria-label')}`),
    }));
    if (on.named.some((n, i) => !n.startsWith('group|') || !n.includes(on.cards[i].name))) throw new Error('el grafo de cada tarjeta no dice de qué repo es: ' + on.named.join(' · '));
    if (on.pressed !== 'true' || on.graph !== 'none' || on.stats !== 'none') throw new Error('«Todos» no tomó el lugar del grafo: ' + JSON.stringify(on));
    if (on.cards.map((c) => c.name).join(' ') !== 'o/a o/b' || on.cards.some((c) => !c.nodes)) throw new Error('tarjetas: ' + JSON.stringify(on.cards));
    if (on.cards.some((c) => !/\d/.test(c.stats) || /\{|undefined|NaN/.test(c.stats)) || /\{|undefined|NaN/.test(on.sum + on.label)) throw new Error('texto sin resolver: ' + JSON.stringify(on));
    if (on.current) throw new Error('con la vista conjunta una pestaña sigue marcada como la que se ve');
    if (on.url !== '1' || on.saved !== 'true') throw new Error(`no viaja en la URL ni se recuerda: all=${on.url}, guardado ${on.saved}`);
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme });
      await transitionsDone(page); // «Todos» cambia de color con transición: se mide cuando termina
      const bad = await lowContrast(page);
      if (bad.length) throw new Error(`${colorScheme}: ${bad.length} textos con poco contraste, como ${bad.slice(0, 3).join(', ')}`);
    }
    await page.emulateMedia({ colorScheme: 'light' });
    // el Launchpad: los PRs abiertos de todos los repos por estado; una fila lleva a su repo, en su pestaña
    const lp = await page.evaluate(() => ({
      title: document.querySelector('#all-prs .ap-title')?.textContent,
      groups: [...document.querySelectorAll('#all-prs .ap-group')].map((g) => ({ id: g.dataset.group, rows: [...g.querySelectorAll('.ap-row')].map((r) => r.querySelector('.ap-t').textContent + ' | ' + r.querySelector('.ap-m').textContent + ' | ' + r.getAttribute('aria-label')) })),
    }));
    const want = [['draft', '#8 Borrador a medias | o/b · main · bea'], ['waiting', '#7 Cambio en revisión | o/b · main · bea']];
    if (!/2/.test(lp.title || '') || lp.groups.length !== 2 || want.some(([id, row], i) => lp.groups[i].id !== id || lp.groups[i].rows.length !== 1 || !lp.groups[i].rows[0].startsWith(row)) || /\{|undefined|NaN/.test(lp.title + lp.groups.map((g) => g.rows.join()).join())) throw new Error('el Launchpad: ' + JSON.stringify(lp));
    // la persona incluye los PRs en que se le pidió revisión: «ana» no abrió ninguno, pero el #7 le pide revisión; viaja en ?by=
    await page.selectOption('#all-prs .ap-person', 'ana');
    const who = await page.evaluate(() => ({
      opts: [...document.querySelectorAll('#all-prs .ap-person option')].map((o) => o.textContent),
      rows: [...document.querySelectorAll('#all-prs .ap-row')].map((r) => ({ n: r.dataset.number, role: r.querySelector('.ap-role')?.textContent || '', label: r.getAttribute('aria-label') })),
      by: new URL(location.href).searchParams.get('by'),
      focus: document.activeElement?.matches('.ap-person'),
    }));
    if (who.opts.join('|') !== 'Todas las personas|ana (1)|bea (2)' || who.rows.length !== 1 || who.rows[0].n !== '7' || who.rows[0].role !== 'Revisión pedida a ana' || !who.rows[0].label.endsWith('Revisión pedida a ana') || who.by !== 'ana' || !who.focus) throw new Error('el Launchpad por persona, con la revisión pedida: ' + JSON.stringify(who));
    await page.selectOption('#all-prs .ap-person', 'bea');
    const bea = await page.evaluate(() => [...document.querySelectorAll('#all-prs .ap-row')].map((r) => r.dataset.number + (r.querySelector('.ap-role') ? '+' : '')).sort().join());
    if (bea !== '7,8') throw new Error('lo que abrió la persona no lleva marca: ' + bea);
    await page.selectOption('#all-prs .ap-person', '');
    if (await page.evaluate(() => new URL(location.href).searchParams.has('by') || document.querySelectorAll('#all-prs .ap-row').length !== 2)) throw new Error('«Todas las personas» no volvió a mostrar todo ni quitó ?by=');
    // fijar un PR arriba: se recuerda por repo y número (sin el título) y el mismo botón lo suelta
    const pinSel = '#all-prs .ap-row[data-number="7"] + .ap-pin';
    await page.click(pinSel);
    const pinned = await page.evaluate((sel) => ({ pressed: document.querySelector(sel)?.getAttribute('aria-pressed'), label: document.querySelector(sel)?.getAttribute('aria-label'), saved: localStorage.getItem('graphbranch:prpins'), focus: document.activeElement?.matches(sel) }), pinSel);
    if (pinned.pressed !== 'true' || pinned.saved !== '["o/b#7"]' || !pinned.focus || /\{|undefined/.test(pinned.label || '')) throw new Error('fijar un PR del Launchpad: ' + JSON.stringify(pinned));
    await page.click(pinSel);
    const unpinned = await page.evaluate((sel) => ({ pressed: document.querySelector(sel)?.getAttribute('aria-pressed'), saved: localStorage.getItem('graphbranch:prpins') }), pinSel);
    if (unpinned.pressed !== 'false' || unpinned.saved !== null) throw new Error('soltar un PR del Launchpad: ' + JSON.stringify(unpinned));
    // posponer un PR un día: baja (atenuado) al final de su grupo, se recuerda por repo y número con su vencimiento, y fijarlo lo deja de posponer
    const zzSel = '#all-prs .ap-row[data-number="7"] ~ .ap-snooze';
    await page.click(zzSel);
    const snoozed = await page.evaluate((sel) => {
      const b = document.querySelector(sel);
      const saved = JSON.parse(localStorage.getItem('graphbranch:prsnooze') || 'null');
      return { pressed: b?.getAttribute('aria-pressed'), label: b?.getAttribute('aria-label'), cls: b?.closest('li')?.classList.contains('snoozed'), ids: Object.keys(saved || {}), hours: saved && (saved['o/b#7'] - Date.now()) / 3.6e6, focus: document.activeElement?.matches(sel) };
    }, zzSel);
    if (snoozed.pressed !== 'true' || !snoozed.cls || snoozed.ids.join() !== 'o/b#7' || !(snoozed.hours > 23.9 && snoozed.hours <= 24) || !snoozed.focus || !/7/.test(snoozed.label || '') || /\{|undefined/.test(snoozed.label || '')) throw new Error('posponer un PR del Launchpad: ' + JSON.stringify(snoozed));
    await page.click(pinSel);
    const pinWins = await page.evaluate((sel) => ({ pressed: document.querySelector(sel)?.getAttribute('aria-pressed'), snooze: localStorage.getItem('graphbranch:prsnooze'), pins: localStorage.getItem('graphbranch:prpins') }), zzSel);
    if (pinWins.pressed !== 'false' || pinWins.snooze !== null || pinWins.pins !== '["o/b#7"]') throw new Error('fijar un PR pospuesto: ' + JSON.stringify(pinWins));
    await page.click(zzSel);
    const snoozeWins = await page.evaluate((sel) => ({ pressed: document.querySelector(sel)?.getAttribute('aria-pressed'), pins: localStorage.getItem('graphbranch:prpins') }), zzSel);
    if (snoozeWins.pressed !== 'true' || snoozeWins.pins !== null) throw new Error('posponer un PR fijado: ' + JSON.stringify(snoozeWins));
    await page.click(zzSel);
    const unsnoozed = await page.evaluate((sel) => ({ pressed: document.querySelector(sel)?.getAttribute('aria-pressed'), saved: localStorage.getItem('graphbranch:prsnooze') }), zzSel);
    if (unsnoozed.pressed !== 'false' || unsnoozed.saved !== null) throw new Error('dejar de posponer un PR del Launchpad: ' + JSON.stringify(unsnoozed));
    // plegar el Launchpad a su título: queda la cuenta, se recuerda y el título (o el mismo botón) lo despliega
    const foldState = () => page.evaluate(() => {
      const box = document.querySelector('#all-prs');
      const b = box.querySelector('.ap-fold');
      const body = box.querySelector('.ap-body');
      return { expanded: b?.getAttribute('aria-expanded'), controls: b?.getAttribute('aria-controls') === body?.id, label: b?.getAttribute('aria-label'), shown: !!body?.getClientRects().length, title: box.querySelector('.ap-title')?.getClientRects().length > 0, saved: localStorage.getItem('graphbranch:prsFolded'), focus: document.activeElement === b, h: Math.round(box.getBoundingClientRect().height) };
    });
    const unfoldedLp = await foldState();
    await page.click('#all-prs .ap-fold');
    const foldedLp = await foldState();
    if (unfoldedLp.expanded !== 'true' || !unfoldedLp.shown || !unfoldedLp.controls || foldedLp.expanded !== 'false' || foldedLp.shown || !foldedLp.title || foldedLp.saved !== 'true' || !foldedLp.focus || !(foldedLp.h < unfoldedLp.h / 2) || /\{|undefined/.test(foldedLp.label || '')) throw new Error('plegar el Launchpad: ' + JSON.stringify({ unfoldedLp, foldedLp }));
    await page.click('#all-prs .ap-title');
    const reopenedLp = await foldState();
    if (reopenedLp.expanded !== 'true' || !reopenedLp.shown || reopenedLp.saved !== null) throw new Error('desplegar el Launchpad con su título: ' + JSON.stringify(reopenedLp));
    // los issues abiertos que vio la actividad de cada repo, en su grupo: un enlace a su página, se fijan como un PR y un
    // cierre los saca. Sin token los eventos se leen cada 2 minutos: mientras tanto se leen en cada ciclo
    await page.evaluate(() => {
      const P = window.GB.GitHubSource.prototype;
      P.dueBefore = P.due;
      P.due = function (name) {
        return name === 'events' || this.dueBefore(name);
      };
    });
    const issueSel = '#all-prs .ap-group[data-group="issues"] .ap-row';
    try {
      gh.repoEvent('o/b', { type: 'IssuesEvent', actor: { login: 'carla' }, payload: { action: 'opened', issue: { number: 9, title: 'Falla el login', html_url: 'https://github.com/o/b/issues/9' } } });
      await page.waitForSelector(issueSel, { timeout: T(15000) });
      const iss = await page.evaluate((sel) => {
        const r = document.querySelector(sel);
        return {
          rows: document.querySelectorAll(sel).length,
          tag: r.tagName,
          href: r.getAttribute('href'),
          target: r.getAttribute('target'),
          rel: r.getAttribute('rel'),
          t: r.querySelector('.ap-t').textContent,
          m: r.querySelector('.ap-m').textContent,
          label: r.getAttribute('aria-label'),
          group: r.closest('.ap-group').querySelector('.ap-gname').textContent,
          last: document.querySelector('#all-prs .ap-group:last-child')?.dataset.group,
          title: document.querySelector('#all-prs .ap-title').textContent,
          who: [...document.querySelectorAll('#all-prs .ap-person option')].map((o) => o.textContent).join('|'),
        };
      }, issueSel);
      if (iss.rows !== 1 || iss.tag !== 'A' || iss.href !== 'https://github.com/o/b/issues/9' || iss.target !== '_blank' || iss.rel !== 'noopener' || iss.t !== '#9 Falla el login' || iss.m !== 'o/b · carla' || iss.group !== 'Issues abiertos · 1' || iss.last !== 'issues' || !/: 2$/.test(iss.title) || !iss.who.includes('carla (1)') || !/^Issue #9 de o\/b: Falla el login/.test(iss.label || '') || /\{|undefined|NaN/.test(Object.values(iss).join())) throw new Error('los issues en el Launchpad: ' + JSON.stringify(iss));
      const ipin = '#all-prs .ap-group[data-group="issues"] .ap-pin';
      await page.click(ipin);
      const ipinned = await page.evaluate((sel) => ({ pressed: document.querySelector(sel)?.getAttribute('aria-pressed'), label: document.querySelector(sel)?.getAttribute('aria-label'), saved: localStorage.getItem('graphbranch:prpins'), focus: document.activeElement?.matches(sel) }), ipin);
      if (ipinned.pressed !== 'true' || ipinned.saved !== '["o/b#issue-9"]' || !ipinned.focus || !/issue #9/i.test(ipinned.label || '')) throw new Error('fijar un issue del Launchpad: ' + JSON.stringify(ipinned));
      await page.click(ipin);
      if ((await page.evaluate(() => localStorage.getItem('graphbranch:prpins'))) !== null) throw new Error('soltar un issue del Launchpad no lo olvidó');
      gh.repoEvent('o/b', { type: 'IssuesEvent', actor: { login: 'ana' }, payload: { action: 'closed', issue: { number: 9, title: 'Falla el login', html_url: 'https://github.com/o/b/issues/9' } } });
      await page.waitForFunction(() => !document.querySelector('#all-prs .ap-group[data-group="issues"]'), null, { timeout: T(15000) });
    } finally {
      await page.evaluate(() => {
        const P = window.GB.GitHubSource.prototype;
        P.due = P.dueBefore;
        delete P.dueBefore;
      });
    }
    await page.click('#all-prs .ap-row[data-number="7"]');
    await page.waitForFunction(() => document.querySelector('#all-panel').hidden && document.querySelector('#repo-link')?.textContent === 'o/b', null, { timeout: T(5000) });
    await page.click('#all-tab');
    await page.waitForSelector('#all-panel:not([hidden]) .rc-card .graph-svg .node', { timeout: T(5000) });
    // lo nuevo de o/b llega a su tarjeta, sin quedar «sin ver» en su pestaña
    const commitsOf = (name) => page.$eval(`.rc-card[data-key="${name}"] .rc-stats`, (n) => Number(/(\d+)\D+(\d+)/.exec(n.textContent)?.[2]));
    const before = await commitsOf('o/b');
    gh.push('o/b', 'main', 'cambio que se ve en la tarjeta');
    await page.waitForFunction(() => document.querySelector('.rc-card[data-key="o/b"] .rc-lmsg')?.textContent === 'cambio que se ve en la tarjeta', null, { timeout: T(15000) });
    if ((await commitsOf('o/b')) !== before + 1) throw new Error(`la tarjeta no sumó el commit: ${before} → ${await commitsOf('o/b')}`);
    const unread = (await repoTabs(page)).map((t) => t.unread).join('');
    if (unread) throw new Error(`con todo a la vista quedaron novedades sin ver: ${unread}`);
    // sus cambios, sin cambiar de pestaña: el panel se abre al lado y la tarjeta marca el commit
    const shownBefore = await shown();
    await page.click('.rc-card[data-key="o/b"] .rc-last');
    await page.waitForSelector('#diff-panel:not([hidden]) .df-file .dl-add', { timeout: T(10000) });
    const diff = await page.evaluate(() => ({
      msg: document.querySelector('#diff-panel .df-msg').textContent,
      sel: document.querySelectorAll('.rc-card[data-key="o/b"] .node.sel').length,
      other: document.querySelectorAll('.rc-card[data-key="o/a"] .node.sel').length,
      all: !document.querySelector('#all-panel').hidden,
    }));
    if (diff.msg !== 'cambio que se ve en la tarjeta' || diff.sel !== 1 || diff.other || !diff.all) throw new Error('los cambios desde la tarjeta: ' + JSON.stringify(diff));
    if ((await shown()) !== shownBefore) throw new Error('ver los cambios cambió de pestaña');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#diff-panel', { state: 'hidden', timeout: T(3000) });
    // al volver a abrir la página, sigue en la vista conjunta
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    await page.waitForSelector('#all-panel:not([hidden]) .rc-card', { timeout: T(10000) });
    // el nombre de la tarjeta abre el repo en su pestaña y deja la vista conjunta
    await page.click('.rc-card[data-key="o/b"] .rc-open');
    await page.waitForFunction(() => document.querySelector('#all-panel').hidden && document.querySelector('#repo-link')?.textContent === 'o/b', null, { timeout: T(5000) });
    const off = await page.evaluate(() => ({ pressed: document.querySelector('#all-tab').getAttribute('aria-pressed'), url: new URL(location.href).searchParams.has('all'), saved: localStorage.getItem('graphbranch:all'), focus: document.activeElement?.closest('.rt')?.querySelector('.rt-name')?.textContent }));
    if (off.pressed !== 'false' || off.url || off.saved) throw new Error('al salir, la vista conjunta sigue puesta: ' + JSON.stringify(off));
    if (off.focus !== 'o/b') throw new Error(`el foco quedó en ${off.focus || 'otro lado'} y no en la pestaña de o/b`);
  });

  await step(page, 'editar sin token: el editor lo dice, no deja hacer commit y lleva a Ajustes', async () => {
    await page.click('#all-tab');
    await page.click('.rc-card[data-key="o/b"] .rc-last');
    await (await page.waitForSelector('#diff-panel .df-file[open] .df-edit', { timeout: T(10000) })).click();
    await page.waitForSelector('#editor[open]', { timeout: T(3000) });
    await page.waitForFunction(() => document.querySelector('#editor .ed-note')?.dataset.kind && document.querySelector('#editor .ed-note').dataset.kind !== 'busy', null, { timeout: T(5000) });
    const st = await page.evaluate(() => ({
      settings: !document.querySelector('#editor .ed-settings').hidden,
      save: document.querySelector('#editor .ed-save').disabled,
      branch: document.querySelector('#editor-branch').value,
      repo: document.querySelector('#editor .ed-repo').textContent,
    }));
    if (!st.settings || !st.save) throw new Error('sin token deja hacer commit o no ofrece Ajustes: ' + JSON.stringify(st));
    if (st.repo !== 'o/b' || st.branch !== 'main') throw new Error('el editor abrió otro repo o rama: ' + JSON.stringify(st));
    const puts = gh.writes.length;
    await page.click('#editor .ed-settings');
    await page.waitForSelector('#settings[open]', { timeout: T(3000) });
    const focus = await page.evaluate(() => document.activeElement?.id);
    if (focus !== 'token-input') throw new Error(`Ajustes abrió con el foco en ${focus}`);
    if (gh.writes.length !== puts) throw new Error(`intentó escribir sin token (${gh.writes.slice(puts).join(', ')})`);
    await page.click('#settings-cancel');
    await page.click('#all-tab'); // deja la vista conjunta como estaba para los pasos que siguen
    await page.waitForSelector('#all-panel', { state: 'hidden', timeout: T(3000) });
  });

  await step(page, 'modo TV en la vista conjunta: entra con todos los repos a la vista y sin desplazarse, R pasa al grafo y vuelve, y al salir queda como estaba sin guardar nada', async () => {
    await page.click('#all-tab');
    await page.waitForSelector('#all-panel:not([hidden]) .rc-card', { timeout: T(5000) });
    const saved = await page.evaluate(() => localStorage.getItem('graphbranch:all'));
    await page.click('#all-tv-btn'); // el botón de la cabecera: el de la barra del grafo no se ve con la vista conjunta
    await page.waitForFunction(() => document.documentElement.classList.contains('tv'), null, { timeout: T(3000) });
    const tvState = () =>
      page.evaluate(() => {
        const grid = document.querySelector('#all-grid');
        const bar = document.querySelector('#tv-bar');
        return {
          all: document.querySelector('.app').classList.contains('all-on') && !document.querySelector('#all-panel').hidden,
          graph: document.querySelector('#graph-panel').checkVisibility(),
          bar: bar.closest('#all-panel') ? 'todos' : bar.closest('#graph-panel') ? 'grafo' : 'otro',
          barShown: bar.checkVisibility(),
          pressed: document.querySelector('#tv-all').getAttribute('aria-pressed'),
          grid: `${grid.style.getPropertyValue('--tv-cols')}x${grid.style.getPropertyValue('--tv-rows')}`,
          scroll: grid.scrollHeight - grid.clientHeight,
          inside: [...grid.querySelectorAll('.rc-card')].every((c) => {
            const r = c.getBoundingClientRect();
            return r.height > 120 && r.top >= 0 && r.bottom <= innerHeight + 1;
          }),
          controls: ['#all-panel .hint', '.ap-pin', '.ap-snooze', '.ap-person'].filter((s) => document.querySelector(s)?.checkVisibility()),
          focus: document.activeElement?.id || '',
        };
      });
    const on = await tvState();
    if (!on.all || on.bar !== 'todos' || !on.barShown || on.pressed !== 'true') throw new Error(`al entrar desde la vista conjunta no se queda en ella con su barra: ${JSON.stringify(on)}`);
    if (on.grid !== '2x1' || on.scroll > 1 || !on.inside) throw new Error(`las tarjetas no entran en la pantalla: ${JSON.stringify(on)}`);
    if (on.controls.length) throw new Error(`en TV se ven controles: ${on.controls.join(', ')}`);
    if (on.focus !== 'all-panel') throw new Error(`el foco quedó en ${on.focus || 'el documento'} y no en la vista`);
    // lo que llega a un repo enciende su tarjeta (en la vista conjunta no se salta de un repo a otro)
    gh.push('o/b', 'main', 'llega en la TV');
    await page.waitForSelector('.rc-card[data-key="o/b"].rc-news', { timeout: T(15000) });
    if (!(await tvState()).all) throw new Error('una novedad sacó la pantalla de la vista conjunta');
    await page.keyboard.press('r');
    await page.waitForFunction(() => !document.querySelector('.app').classList.contains('all-on'), null, { timeout: T(3000) });
    const graph = await tvState();
    if (!graph.graph || graph.bar !== 'grafo' || graph.pressed !== 'false') throw new Error(`R no pasa al grafo con su barra: ${JSON.stringify(graph)}`);
    await page.click('#tv-all');
    await page.waitForFunction(() => document.querySelector('.app').classList.contains('all-on'), null, { timeout: T(3000) });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.documentElement.classList.contains('tv'), null, { timeout: T(3000) });
    const off = await page.evaluate(() => ({ all: document.querySelector('.app').classList.contains('all-on'), saved: localStorage.getItem('graphbranch:all'), url: new URL(location.href).searchParams.get('tv') }));
    if (!off.all || off.saved !== saved || off.url) throw new Error(`al salir del modo TV no queda como estaba: ${JSON.stringify(off)} (guardado antes: ${saved})`);
    // el foco no se pierde: sigue en la vista (como en el grafo al salir con Esc)
    if (!(await page.evaluate(() => document.activeElement && document.activeElement !== document.body && document.activeElement.getClientRects().length > 0))) throw new Error('al salir del modo TV, el foco se perdió');
    await page.click('#all-tab'); // deja la vista conjunta como estaba para los pasos que siguen
    await page.waitForSelector('#all-panel', { state: 'hidden', timeout: T(3000) });
  });

  await step(page, 'agentes de todos los repos: desde la vista conjunta el tablero junta a los de cada repo (arriba y en TV), y un commit de otro repo lleva a su pestaña', async () => {
    // tres sesiones de Claude: una en cada repo y otra que trabaja en los dos (es una sola, con lo de los dos)
    const ses = (id) => `\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>\nClaude-Session: https://claude.ai/code/session_${id}`;
    gh.push('o/a', 'claude/a', 'trabajo en a' + ses('soloEnAaaaa1'));
    gh.push('o/b', 'claude/b', 'trabajo en b' + ses('soloEnBbbbb2'));
    gh.push('o/a', 'claude/ab', 'mitad en a' + ses('enLosDos0003'));
    gh.push('o/b', 'claude/ab', 'mitad en b' + ses('enLosDos0003'));
    await page.click('#all-tab');
    await page.waitForSelector('#all-panel:not([hidden]) .rc-card', { timeout: T(5000) });
    await clickMas(page, '#agents-btn');
    await page.waitForSelector('#graph-panel.agents-all #agents:not([hidden]) #ag-list', { timeout: T(5000) });
    // las ramas nuevas llegan con el sondeo de cada repo: el tablero se rehace solo hasta tener las tres sesiones
    await page.waitForFunction(() => document.querySelectorAll('#ag-list .hl-main').length === 3, null, { timeout: T(20000) });
    const board = () =>
      page.evaluate(() => ({
        all: document.querySelector('.app').classList.contains('all-on'),
        scope: document.querySelector('#graph-all').checkVisibility() ? document.querySelector('#graph-all').textContent : null,
        repo: document.querySelector('#repo-link').checkVisibility(),
        stats: document.querySelector('.stats').checkVisibility(),
        box: document.querySelector('#agents-all').checked,
        current: document.querySelectorAll('#repo-tabs [aria-current="true"]').length,
        url: new URL(location.href).searchParams.get('agents'),
        agents: [...document.querySelectorAll('#ag-list .hl-main')].map((n) => n.textContent),
      }));
    const on = await board();
    if (on.all || on.scope !== 'Todos los repositorios (2)' || on.repo || on.stats || !on.box || on.current || on.url !== 'all') throw new Error('el tablero no es el de todos: ' + JSON.stringify(on));
    const sessions = on.agents.map((x) => /sesión (\S+)/.exec(x)?.[1]).sort().join(' ');
    if (sessions !== 'Aaaaa1 Bbbbb2 os0003') throw new Error(`agentes de los dos repos, la sesión compartida una vez: ${JSON.stringify(on.agents)}`);
    // el interruptor lo deja en el repo a la vista (o/a: su sesión y la compartida) y lo vuelve a juntar
    await page.click('#agents-all');
    await page.waitForFunction(() => !document.querySelector('#graph-panel').classList.contains('agents-all') && document.querySelectorAll('#ag-list .hl-main').length === 2, null, { timeout: T(5000) });
    if ((await board()).url !== '1') throw new Error('con un solo repo la URL sigue diciendo agents=all');
    await page.click('#agents-all');
    await page.waitForFunction(() => document.querySelectorAll('#ag-list .hl-main').length === 3, null, { timeout: T(5000) });
    // el botón de los agentes, otra vez: de vuelta a la vista conjunta
    await clickMas(page, '#agents-btn');
    await page.waitForSelector('#all-panel:not([hidden])', { timeout: T(3000) });
    // en el modo TV: A (o el robot de su barra) abre el de todos desde la vista conjunta y vuelve a ella
    await page.click('#all-tv-btn');
    await page.waitForFunction(() => document.documentElement.classList.contains('tv'), null, { timeout: T(3000) });
    await page.click('#tv-agents');
    await page.waitForSelector('#graph-panel.agents-all #agents:not([hidden]) .ab-head #tv-bar', { timeout: T(5000) });
    if ((await board()).agents.length !== 3) throw new Error('en TV el tablero no junta a los dos repos');
    await page.keyboard.press('a');
    await page.waitForSelector('#all-panel:not([hidden]) #tv-bar', { timeout: T(3000) });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.documentElement.classList.contains('tv'), null, { timeout: T(3000) });
    // un commit de o/b, desde el tablero de todos con o/a a la vista: lleva a la pestaña de o/b y a su commit
    if ((await shown()) !== 'o/a') await page.click('#repo-tabs .rt:nth-child(1) .rt-main');
    await page.click('#all-tab');
    await clickMas(page, '#agents-btn');
    await page.waitForSelector('#graph-panel.agents-all #ag-list', { timeout: T(5000) });
    const row = page.locator('#ag-list button.hl-row', { hasText: 'Bbbbb2' });
    await row.click();
    await page.waitForFunction(() => document.querySelector('#agents').hidden && document.querySelector('#repo-link')?.textContent === 'o/b', null, { timeout: T(5000) });
    const after = await board();
    if (after.current !== 1 || after.url || !after.stats) throw new Error('después del commit no queda el grafo de o/b: ' + JSON.stringify(after));
    if (page.errors.length) throw new Error(page.errors.join(' | '));
  });

  await step(page, 'vista conjunta en 3D: cada repo es un árbol del mismo bosque, con su rótulo, en vivo, y el rótulo abre el repo', async () => {
    await page.click('#all-tab');
    await page.waitForSelector('#all-panel:not([hidden]) .rc-card', { timeout: T(5000) });
    await page.click('#all-3d');
    await page.waitForSelector('#all-space:not([hidden]) canvas.as-canvas', { timeout: T(5000) });
    // un rótulo por repo, sobre su árbol (dentro de la escena) y con sus cifras
    await page.waitForFunction(
      () => {
        const box = document.querySelector('#all-space').getBoundingClientRect();
        const shown = [...document.querySelectorAll('#all-space .as-label')].filter((b) => {
          const r = b.getBoundingClientRect();
          return b.checkVisibility({ visibilityProperty: true }) && r.top >= box.top - 1 && r.bottom <= box.bottom + 1 && r.left >= box.left - 1 && r.right <= box.right + 1;
        });
        return shown.length === 2 && shown.every((b) => /\d/.test(b.querySelector('.as-stats').textContent));
      },
      null,
      { timeout: T(10000) },
    );
    const st = await page.evaluate(() => ({
      grid: document.querySelector('#all-grid').checkVisibility(),
      pressed: [document.querySelector('#all-3d').getAttribute('aria-pressed'), document.querySelector('#all-2d').getAttribute('aria-pressed')].join(' '),
      url: new URL(location.href).searchParams.get('all'),
      saved: localStorage.getItem('graphbranch:allView'),
      names: [...document.querySelectorAll('#all-space .as-label .as-name')].map((n) => n.textContent).join(' '),
      aria: document.querySelector('#all-space').getAttribute('aria-label'),
      label: document.querySelector('.as-label[data-key="o/b"]').getAttribute('aria-label'),
    }));
    if (st.grid || st.pressed !== 'true false' || st.url !== '3d' || st.saved !== '"3d"') throw new Error('el 3D no tomó el lugar de las tarjetas: ' + JSON.stringify(st));
    if (st.names !== 'o/a o/b' || !/\(2\)/.test(st.aria || '') || !/^o\/b, .*abrir en su pestaña$/.test(st.label || '')) throw new Error('rótulos: ' + JSON.stringify(st));
    // la escena dibuja algo: los árboles tienen el color de sus ramas
    const png = await page.locator('#all-space').screenshot();
    const colors = await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + b64;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(img, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height).data;
      const seen = new Set();
      for (let i = 0; i < d.length; i += 4) seen.add(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3));
      return seen.size;
    }, png.toString('base64'));
    if (colors < 40) throw new Error(`la escena casi no tiene dibujo: ${colors} colores`);
    // a pie: el botón baja la cámara a la altura de los ojos y dice cómo moverse, la W camina (los rótulos se corren: la
    // cámara se movió) y Esc vuelve a la vista de arriba, sin salir de la vista conjunta
    await page.click('#all-space .as-walk');
    await page.waitForFunction(
      () => {
        const w = document.querySelector('#all-space');
        const tip = w.querySelector('.as-walktip');
        return w.dataset.walk === 'on' && w.querySelector('.as-walk').getAttribute('aria-pressed') === 'true' && !tip.hidden && /W A S D/.test(tip.textContent);
      },
      null,
      { timeout: T(3000) },
    );
    const spots = () => page.evaluate(() => [...document.querySelectorAll('#all-space .as-label')].map((b) => b.style.transform + (b.classList.contains('is-off') ? ' fuera' : '')).join('|'));
    await page.waitForTimeout(400);
    const before = await spots();
    await page.keyboard.down('w');
    await page.waitForTimeout(800);
    await page.keyboard.up('w');
    await page.waitForTimeout(400);
    if ((await spots()) === before) throw new Error('a pie, la W no movió la cámara: los rótulos siguen donde estaban');
    // se mira como en primera persona: un clic captura el mouse (con una mira en el centro) y moverlo a la derecha gira a
    // la derecha, así que los rótulos se corren a la izquierda; el primer Esc suelta el mouse sin salir del bosque. Los
    // movimientos de Playwright con el mouse capturado llegan como un salto y su vuelta, así que se mandan como eventos
    // dónde queda en la pantalla el rótulo que estaba más al centro (uno solo: al girar, otros salen de cuadro)
    let watched = null;
    const labelsX = () =>
      page.evaluate((key) => {
        const at = (b) => { const r = b.getBoundingClientRect(); return r.left + r.width / 2; };
        const shown = [...document.querySelectorAll('#all-space .as-label:not(.is-off)')];
        const mid = document.querySelector('#all-space').getBoundingClientRect();
        const b = key ? document.querySelector(`#all-space .as-label[data-key="${key}"]`) : shown.sort((p, q) => Math.abs(at(p) - mid.left - mid.width / 2) - Math.abs(at(q) - mid.left - mid.width / 2))[0];
        return b ? { key: b.dataset.key, x: at(b) } : { key: null, x: NaN };
      }, watched).then((r) => ((watched = r.key), r.x));
    const lockState = () => page.evaluate(() => ({ locked: document.pointerLockElement === document.querySelector('#all-space .as-canvas'), cls: document.querySelector('#all-space').classList.contains('is-locked'), walk: document.querySelector('#all-space').dataset.walk }));
    // un punto del suelo donde el lienzo no tenga nada encima (un rótulo es un botón: abriría su repo)
    const mid = await page.evaluate(() => {
      const c = document.querySelector('#all-space .as-canvas');
      const r = c.getBoundingClientRect();
      for (const fy of [0.8, 0.7, 0.9, 0.6, 0.5])
        for (const fx of [0.5, 0.4, 0.6, 0.3, 0.7]) {
          const p = [r.left + r.width * fx, r.top + r.height * fy];
          if (document.elementFromPoint(...p) === c) return p;
        }
      return [r.left + r.width / 2, r.top + r.height * 0.8];
    });
    await page.mouse.click(...mid);
    await page.waitForFunction(() => document.pointerLockElement === document.querySelector('#all-space .as-canvas'), null, { timeout: T(3000), polling: 100 }); // por tiempo: con el mouse capturado, la espera por cuadros no avanza
    watched = null;
    const lx0 = await labelsX();
    await page.evaluate(() => {
      const c = document.querySelector('#all-space .as-canvas');
      for (let i = 0; i < 6; i++) c.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', movementX: 25, movementY: 0, bubbles: true }));
    });
    await page.waitForTimeout(300);
    const lx1 = await labelsX();
    const locked = await lockState();
    if (!locked.cls || !(lx1 < lx0 - 20)) throw new Error('a pie, mover el mouse capturado a la derecha no giró a la derecha: ' + JSON.stringify({ lx0, lx1, locked }));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    const freed = await lockState();
    if (freed.locked || freed.cls || freed.walk !== 'on') throw new Error('el primer Esc debía soltar el mouse y seguir a pie: ' + JSON.stringify(freed));
    // sin captura (un navegador o un marco que no la deja), arrastrar mira igual y hacia el mismo lado
    await page.evaluate(() => (document.querySelector('#all-space .as-canvas').requestPointerLock = undefined));
    watched = null;
    const dx0 = await labelsX();
    await page.mouse.move(...mid);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(mid[0] + i * 15, mid[1]);
    await page.mouse.up();
    await page.waitForTimeout(300);
    const dx1 = await labelsX();
    await page.evaluate(() => delete document.querySelector('#all-space .as-canvas').requestPointerLock);
    if (!(dx1 < dx0 - 20) || (await lockState()).locked) throw new Error('a pie, arrastrar a la derecha no giró a la derecha: ' + JSON.stringify({ dx0, dx1 }));
    await page.keyboard.press('Escape'); // con el mouse suelto, Esc vuelve a la vista de arriba
    await page.waitForFunction(() => document.querySelector('#all-space').dataset.walk === 'off' && document.querySelector('#all-space .as-walk').getAttribute('aria-pressed') === 'false' && document.querySelector('#all-space .as-walktip').hidden, null, { timeout: T(3000) });
    if (await page.evaluate(() => document.querySelector('#all-space').hidden)) throw new Error('Esc a pie también cerró el 3D');
    // lo que llega a un repo enciende su árbol
    gh.push('o/b', 'main', 'llega al árbol');
    await page.waitForSelector('.as-label[data-key="o/b"].as-news', { timeout: T(15000) });
    // en el modo TV, el 3 cambia a las tarjetas sin guardarlo: al salir vuelve el 3D
    await page.click('#all-tv-btn');
    await page.waitForFunction(() => document.documentElement.classList.contains('tv') && !document.querySelector('#tv-all3d').hidden, null, { timeout: T(3000) });
    await page.keyboard.press('3');
    await page.waitForFunction(() => document.querySelector('#all-space').hidden && !document.querySelector('#all-grid').hidden, null, { timeout: T(3000) });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.documentElement.classList.contains('tv') && !document.querySelector('#all-space').hidden, null, { timeout: T(3000) });
    if ((await page.evaluate(() => localStorage.getItem('graphbranch:allView'))) !== '"3d"') throw new Error('lo que se cambió en el modo TV quedó guardado');
    // de vuelta a las tarjetas: se dibujan sus grafos (en 3D no se dibujaban)
    await page.click('#all-2d');
    await page.waitForFunction(() => document.querySelector('#all-space').hidden && [...document.querySelectorAll('#all-grid .rc-card')].every((c) => c.querySelector('.graph-svg .node')) && document.querySelector('.rc-card[data-key="o/b"] .rc-lmsg')?.textContent === 'llega al árbol', null, { timeout: T(5000) });
    if ((await page.evaluate(() => new URL(location.href).searchParams.get('all'))) !== '1') throw new Error('con las tarjetas la URL sigue diciendo all=3d');
    // y el rótulo de un árbol abre su repo, con el foco en su pestaña
    await page.click('#all-3d');
    await page.locator('.as-label[data-key="o/b"]').press('Enter'); // con el teclado: la ciudad gira y el rótulo con ella
    await page.waitForFunction(() => document.querySelector('#all-panel').hidden && document.querySelector('#repo-link')?.textContent === 'o/b', null, { timeout: T(5000) });
    const focus = await page.evaluate(() => document.activeElement?.closest('.rt')?.querySelector('.rt-name')?.textContent);
    if (focus !== 'o/b') throw new Error(`el foco quedó en ${focus || 'otro lado'} y no en la pestaña de o/b`);
    // deja la vista conjunta con las tarjetas, como estaba, para los pasos que siguen
    await page.click('#all-tab');
    await page.click('#all-2d');
    await page.click('#all-tab');
    await page.waitForSelector('#all-panel', { state: 'hidden', timeout: T(3000) });
    if (page.errors.length) throw new Error(page.errors.join(' | '));
  });

  await step(page, '?all=1&tv=1 abre el modo TV con todos los repos a la vista; ?tv=1 solo, con el grafo', async () => {
    for (const [query, want] of [['all=1&tv=1', true], ['tv=1', false]]) {
      const p = await openPage({ viewport: { width: 1280, height: 800 } });
      try {
        await p.unroute('https://api.github.com/**');
        await p.route('https://api.github.com/**', gh.handle);
        await p.addInitScript(quickCycles);
        await p.goto(`${base}/index.html?lang=es&repo=o/a&repo=o/b&${query}`);
        await p.waitForFunction(() => document.documentElement.classList.contains('tv') && document.querySelectorAll('#repo-tabs .rt').length === 2, null, { timeout: T(15000) });
        if (want) await p.waitForSelector('#all-panel:not([hidden]) .rc-card', { timeout: T(10000) });
        else await p.waitForTimeout(1500);
        const got = await p.evaluate(() => ({ all: document.querySelector('.app').classList.contains('all-on'), btn: !document.querySelector('#tv-all').hidden }));
        if (got.all !== want || !got.btn) throw new Error(`?${query}: ${JSON.stringify(got)}`);
        if (p.errors.length) throw new Error(`?${query}: ${p.errors.join(' | ')}`);
      } finally {
        await p.context().close();
      }
    }
  });

  await step(page, 'cerrar la pestaña deja de seguir el repo', async () => {
    await page.focus('#repo-tabs .rt:nth-child(1) .rt-close'); // o/a, con el teclado
    await page.keyboard.press('Enter');
    await page.waitForSelector('#repo-tabs', { state: 'hidden', timeout: T(5000) });
    // sin pestañas a la vista, el foco pasa al campo del repositorio en vez de perderse
    const focused = await page.evaluate(() => document.activeElement?.id);
    if (focused !== 'repo-input') throw new Error(`el foco quedó en ${focused || 'el documento'}`);
    const before = gh.calls.filter((c) => c.startsWith('/repos/o/a')).length;
    await page.waitForTimeout(3000); // un par de ciclos
    const after = gh.calls.filter((c) => c.startsWith('/repos/o/a')).length;
    const saved = await page.evaluate(() => localStorage.getItem('graphbranch:repos'));
    const feed = await page.textContent('#feed');
    if ((await shown()) !== 'o/b') throw new Error(`quedó a la vista ${await shown()}`);
    if (saved !== '["o/b"]') throw new Error(`se guardó ${saved}`);
    if (after !== before) throw new Error(`siguió consultando o/a (${after - before} consultas)`);
    if (feed.includes('cambio en a')) throw new Error('el panel conserva la actividad de o/a');
    if (await page.locator('#feed .act-repo').count()) throw new Error('con un solo repo, el panel sigue diciendo de cuál es cada cosa');
  });

  await step(page, 'al volver a abrir la página sigue los mismos repos', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    if ((await shown()) !== 'o/b') throw new Error(`abrió ${await shown()}`);
    if (await page.locator('#repo-tabs').isVisible()) throw new Error('con un solo repo se ven las pestañas');
  });

  await step(page, 'la demo se mira sin dejar de seguir los repos', async () => {
    await page.click('#demo-btn');
    await page.waitForFunction(() => document.querySelector('#status')?.dataset.state === 'live' && document.querySelector('#repo-link')?.textContent === 'acme/orbita', null, { timeout: T(15000) });
    const names = (await repoTabs(page)).map((t) => t.name).join(' ');
    await page.click('#repo-tabs .rt:nth-child(1) .rt-main'); // o/b: la demo se cierra
    await page.waitForSelector('#repo-tabs', { state: 'hidden', timeout: T(5000) });
    const saved = await page.evaluate(() => localStorage.getItem('graphbranch:repos'));
    if (names !== 'o/b acme/orbita') throw new Error(`pestañas con la demo: ${names}`);
    if (saved !== '["o/b"]') throw new Error(`se guardó ${saved}`);
  });
  await page.context().close();

  /* aprender git: la terminal de práctica escribe en el grafo, sin red y sin interpretar HTML */
  const lab = await openPage({ viewport: { width: 1280, height: 800 } });
  await step(lab, 'la práctica de git va en una columna al lado del grafo, con su selector a la vista y «Crear un ejercicio» al final', async () => {
    await lab.goto(`${base}/index.html?lang=es`);
    await loaded(lab);
    await lab.click('#practice-btn');
    await lab.waitForFunction(() => !document.querySelector('#practice').hidden, null, { timeout: T(15000) });
    await lab.waitForTimeout(T(500));
    const m = await lab.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      const st = box('.graph-stage');
      const pr = box('#practice');
      const ex = box('.pr-ex');
      const kids = [...document.querySelector('#practice').children];
      return {
        lado: pr.left >= st.right - 1 && Math.abs(pr.top - st.top) < 2,
        alto: Math.round(st.height),
        selector: ex.top >= pr.top - 1 && ex.bottom <= pr.bottom + 1,
        ultimo: kids.filter((k) => !k.hidden).at(-1)?.className,
        logBox: getComputedStyle(document.querySelector('.pr-log')).backgroundColor,
        lineBox: getComputedStyle(document.querySelector('.pr-line')).borderTopStyle,
      };
    });
    if (!m.lado) throw new Error('a 1280×800 la práctica no va al lado del grafo');
    if (m.alto < 300) throw new Error(`con la práctica abierta el grafo mide ${m.alto} px de alto`);
    if (!m.selector) throw new Error('el selector de ejercicio queda cortado al abrir la práctica');
    if (m.ultimo !== 'pr-make') throw new Error(`«Crear un ejercicio» no va al final de la práctica (el último es ${m.ultimo})`);
    if (!/rgba\(0, 0, 0, 0\)|transparent/.test(m.logBox) || m.lineBox === 'none') throw new Error(`la salida de la terminal parece otro campo (${m.logBox}, borde de la línea ${m.lineBox})`);
  });
  await step(lab, 'la práctica de git responde a los comandos en el grafo', async () => {
    await lab.goto(`${base}/index.html?lang=es`);
    await loaded(lab);
    await lab.click('#view-2d');
    await lab.click('#practice-btn');
    await lab.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'practice/git' && !document.querySelector('#practice').hidden, null, { timeout: T(15000) });
    await lab.waitForSelector('#graph svg .node', { timeout: T(10000) });
    if ((await lab.evaluate(() => document.activeElement?.className)) !== 'pr-input') throw new Error('el foco no quedó en la línea de comandos');
    const nodes = () => lab.locator('#graph svg .node').count();
    const before = await nodes();
    for (const c of ['checkout -b feature', 'commit -m uno', 'git commit -m "dos <img src=x onerror=alert(1)>"', 'submodule status']) {
      await lab.fill('.pr-input', c);
      await lab.press('.pr-input', 'Enter');
    }
    // a 1280×800 la terminal, sus cartas y las tres columnas no caben junto al grafo: el grafo guarda su alto y la
    // práctica se desplaza por dentro, con la línea de comandos a la vista (en la 301 el grafo quedaba en 0 px)
    const fit = await lab.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      const p = box('#practice');
      const i = box('.pr-input');
      return { graph: Math.round(box('#graph').height), input: i.top >= p.top - 1 && i.bottom <= p.bottom + 1 };
    });
    if (fit.graph < 150) throw new Error(`con la práctica abierta el grafo quedó en ${fit.graph} px de alto`);
    if (!fit.input) throw new Error('la línea de comandos quedó fuera de la vista de la práctica');
    await lab.waitForFunction((n) => document.querySelectorAll('#graph svg .node').length >= n, before + 2, { timeout: T(10000) });
    const log = await lab.textContent('.pr-log');
    if (!log.includes('<img src=x onerror=alert(1)>')) throw new Error('el mensaje no se ve tal cual');
    if (await lab.locator('.pr-log img').count()) throw new Error('la terminal interpretó HTML');
    if (!/is not a git command/.test(log)) throw new Error('un comando que no existe no dio error');
    if ((await lab.textContent('.pr-status')).trim() === '') throw new Error('el primer ejercicio no se dio por resuelto');
    await lab.selectOption('.pr-ex', '3');
    await lab.waitForFunction(() => document.querySelector('.pr-goal')?.textContent.includes('reset'), null, { timeout: T(5000) });
  });
  await step(lab, 'claves de Jira: con el sitio del repo en Ajustes, las del commit, la rama y el panel son enlaces a su issue', async () => {
    // ítem 244: la práctica escribe los mensajes y las ramas, así que no depende de la demo viva
    await lab.goto(`${base}/index.html?lang=es&practice=1`);
    await lab.waitForSelector('#practice:not([hidden]) .pr-input', { timeout: T(15000) });
    await lab.click('#view-2d');
    const cmd = async (c) => {
      await lab.fill('.pr-input', c);
      await lab.press('.pr-input', 'Enter');
    };
    try {
      // sin sitio no cambia nada
      await cmd('checkout -b feature/WEB-7-login');
      await cmd('commit -m "PAY-12 arregla UTF-8 en el login"');
      await lab.waitForFunction(() => document.querySelectorAll('#feed .act').length >= 2, null, { timeout: T(10000) });
      if (await lab.locator('a.jira-key').count()) throw new Error('sin sitio de Jira ya hay enlaces a claves');
      await lab.click('#settings-btn');
      if (!(await lab.isVisible('#jira-field'))) throw new Error('Ajustes no muestra el sitio de Jira con un repo abierto');
      if ((await lab.textContent('#jira-repo')) !== 'practice/git') throw new Error(`el campo no dice de qué repo es: «${await lab.textContent('#jira-repo')}»`);
      await lab.fill('#jira-input', 'equipo.atlassian.net/');
      await lab.click('#settings-form button[type=submit]');
      await lab.waitForFunction(() => !document.querySelector('#settings').open, null, { timeout: T(5000) });
      // el panel de actividad: enlaces fuera del botón del commit, al sitio normalizado
      const feed = await lab.$$eval('#feed .act .act-jira a', (as) => as.map((a) => [a.textContent, a.getAttribute('href'), a.target, a.rel, !!a.closest('button')]));
      const hrefs = feed.map((x) => x[1]);
      if (!hrefs.includes('https://equipo.atlassian.net/browse/PAY-12') || !hrefs.includes('https://equipo.atlassian.net/browse/WEB-7')) throw new Error(`el panel no enlaza PAY-12 y WEB-7: ${JSON.stringify(feed)}`);
      if (feed.some((x) => x[4] || x[2] !== '_blank' || !x[3].includes('noopener'))) throw new Error(`un enlace del panel está dentro de un botón o sin noopener: ${JSON.stringify(feed)}`);
      if (feed.some((x) => /UTF/.test(x[0]))) throw new Error('UTF-8 se enlazó como una clave');
      // la ficha de la rama: la clave del mensaje, enlazada en su lugar, y la de la rama aparte
      await cadaPunta(lab, '#graph svg .head[role=button]:not(.exit)', async (h) => {
        if (!(await h.evaluate((n) => (n.getAttribute('aria-label') || '').includes('WEB-7')))) return null;
        await h.focus();
        await lab.keyboard.press('Enter');
        return true;
      });
      await lab.waitForSelector('#graph .tip:not([hidden]) .tip-msg a.jira-key', { timeout: T(5000) });
      const tip = await lab.$eval('#graph .tip', (t) => ({ msg: t.querySelector('.tip-msg').textContent, msgLinks: [...t.querySelectorAll('.tip-msg a')].map((a) => a.getAttribute('href')), branch: [...t.querySelectorAll('.tip-jira a')].map((a) => a.getAttribute('href')), title: t.querySelector('.tip-msg a')?.title }));
      if (tip.msg !== 'PAY-12 arregla UTF-8 en el login') throw new Error(`la ficha cambió el mensaje: «${tip.msg}»`);
      if (tip.msgLinks.join() !== 'https://equipo.atlassian.net/browse/PAY-12') throw new Error(`la ficha enlaza ${JSON.stringify(tip.msgLinks)} en el mensaje`);
      if (tip.branch.join() !== 'https://equipo.atlassian.net/browse/WEB-7') throw new Error(`la ficha no enlaza la clave de la rama: ${JSON.stringify(tip.branch)}`);
      if (tip.title !== 'Abrir PAY-12 en Jira') throw new Error(`el enlace no dice adónde lleva: «${tip.title}»`);
      await lab.keyboard.press('Escape');
      // lo guardado vuelve a Ajustes normalizado, y borrarlo quita los enlaces
      await lab.click('#settings-btn');
      if ((await lab.inputValue('#jira-input')) !== 'https://equipo.atlassian.net') throw new Error(`Ajustes muestra «${await lab.inputValue('#jira-input')}»`);
      // otro rastreador (ítem 131): la dirección de una de sus issues, y los enlaces van a él, con su nombre
      await lab.fill('#jira-input', 'https://linear.app/equipo/issue/ENG-1/un-titulo');
      await lab.click('#settings-form button[type=submit]');
      await lab.waitForFunction(() => [...document.querySelectorAll('#feed .act-jira a')].some((a) => a.href === 'https://linear.app/equipo/issue/PAY-12' && a.title === 'PAY-12 · linear.app'), null, { timeout: T(5000) });
      await lab.click('#settings-btn');
      await lab.fill('#jira-input', '');
      await lab.click('#settings-form button[type=submit]');
      await lab.waitForFunction(() => !document.querySelector('#settings').open && !document.querySelector('#feed a.jira-key'), null, { timeout: T(5000) });
    } finally {
      await lab.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('graphbranch:jira:')).forEach((k) => localStorage.removeItem(k))).catch(() => {});
    }
  });
  await step(lab, 'las cartas de comandos escriben su comando en la línea sin ejecutarlo, y se recorren con el teclado', async () => {
    const cards = lab.locator('.pr-cards[role="toolbar"] .pr-card');
    if ((await cards.count()) < 8) throw new Error(`solo ${await cards.count()} cartas`);
    if (!(await lab.getAttribute('.pr-cards', 'aria-label'))) throw new Error('la barra de cartas no tiene nombre');
    const desc = (await lab.textContent('.pr-card[data-cmd="commit"] .pr-card-desc')).trim();
    if (!desc || desc === 'practice.card.commit') throw new Error(`la carta de commit no tiene descripción: «${desc}»`);
    const rows = await lab.locator('.pr-log .pr-row').count();
    await lab.click('.pr-card[data-cmd="commit"]');
    const state = await lab.evaluate(() => {
      const i = document.querySelector('.pr-input');
      return { value: i.value, focus: document.activeElement === i, caret: i.selectionStart };
    });
    if (state.value !== 'commit -m ""' || !state.focus || state.caret !== 11) throw new Error(`la carta escribió ${JSON.stringify(state)}`);
    if ((await lab.locator('.pr-log .pr-row').count()) !== rows) throw new Error('la carta ejecutó el comando');
    await lab.keyboard.type('desde la carta');
    await lab.press('.pr-input', 'Enter');
    await lab.waitForFunction(() => document.querySelector('.pr-log')?.textContent.includes('$ git commit -m "desde la carta"'), null, { timeout: T(5000) });
    // un solo punto de tabulación: las flechas, Inicio y Fin se mueven entre las cartas, y Enter escribe la enfocada
    if ((await lab.locator('.pr-card[tabindex="0"]').count()) !== 1) throw new Error('la barra no tiene un único punto de tabulación');
    await lab.focus('.pr-card[tabindex="0"]');
    await lab.keyboard.press('Home');
    await lab.keyboard.press('ArrowRight');
    const second = await lab.evaluate(() => document.activeElement?.dataset.cmd);
    const first = await lab.getAttribute('.pr-card:nth-child(1)', 'data-cmd');
    const secondId = await lab.getAttribute('.pr-card:nth-child(2)', 'data-cmd');
    if (second !== secondId) throw new Error(`ArrowRight desde ${first} fue a ${second}`);
    await lab.keyboard.press('End');
    await lab.keyboard.press('ArrowRight'); // da la vuelta
    if ((await lab.evaluate(() => document.activeElement?.dataset.cmd)) !== first) throw new Error('ArrowRight desde la última no volvió a la primera');
    await lab.keyboard.press('Enter');
    const line = await lab.evaluate(() => [document.querySelector('.pr-input').value, document.activeElement?.className]);
    if (line[1] !== 'pr-input' || !line[0].startsWith(first)) throw new Error(`Enter en la carta dejó ${JSON.stringify(line)}`);
    await lab.fill('.pr-input', '');
    // de derecha a izquierda, ArrowLeft avanza a la carta siguiente
    await lab.goto(`${base}/index.html?lang=ar&practice=1`);
    await lab.waitForSelector('#practice:not([hidden]) .pr-card', { timeout: T(15000) });
    await lab.focus('.pr-card[tabindex="0"]');
    await lab.keyboard.press('Home');
    await lab.keyboard.press('ArrowLeft');
    if ((await lab.evaluate(() => document.activeElement?.dataset.cmd)) !== secondId) throw new Error('en árabe ArrowLeft no fue a la carta siguiente');
    await lab.goto(`${base}/index.html?lang=es`);
    await loaded(lab);
    await lab.click('#practice-btn');
    await lab.waitForFunction(() => !document.querySelector('#practice').hidden, null, { timeout: T(15000) });
  });
  await step(lab, 'el árbol de trabajo, el índice y HEAD se ven al momento con touch, add y commit', async () => {
    const col = (k) => lab.evaluate((key) => {
      const box = document.querySelector(`.pr-areas[role="group"] .pr-area[data-area="${key}"]`);
      return { head: box?.querySelector('.pr-area-h')?.textContent || '', label: box?.querySelector('ul')?.getAttribute('aria-labelledby') || '', items: [...(box?.querySelectorAll('li:not(.pr-area-empty)') || [])].map((li) => li.textContent.trim()) };
    }, k);
    if (!(await lab.getAttribute('.pr-areas', 'aria-label'))) throw new Error('las áreas no tienen nombre');
    const send = async (c) => {
      await lab.fill('.pr-input', c);
      await lab.press('.pr-input', 'Enter');
    };
    await send('touch --new areas.md');
    let work = await col('work');
    if (!work.items.some((t) => t.startsWith('areas.md') && t.includes('sin seguir'))) throw new Error(`touch no llevó el archivo al árbol de trabajo: ${JSON.stringify(work)}`);
    if (!/^Árbol de trabajo \(\d+\)$/.test(work.head) || !work.label) throw new Error(`la columna del árbol no tiene título: ${JSON.stringify(work)}`);
    await send('add areas.md');
    const index = await col('index');
    if (!index.items.some((t) => t.startsWith('areas.md') && t.includes('nuevo'))) throw new Error(`add no llevó el archivo al índice: ${JSON.stringify(index)}`);
    if ((await col('work')).items.some((t) => t.startsWith('areas.md'))) throw new Error('el archivo preparado sigue en el árbol de trabajo');
    if ((await col('head')).items.includes('areas.md')) throw new Error('el archivo preparado ya está en HEAD');
    await send('commit -m "areas"');
    if ((await col('index')).items.length) throw new Error('el índice no quedó vacío tras el commit');
    if (!(await col('head')).items.includes('areas.md')) throw new Error(`el commit no llevó el archivo a HEAD: ${JSON.stringify(await col('head'))}`);
    if ((await lab.locator('.pr-area ul[tabindex="0"]').count()) !== 3) throw new Error('las listas de las áreas, que se desplazan, no se alcanzan con el teclado');
  });
  await step(lab, 'un conflicto de merge se ve en el índice y se resuelve con add y commit', async () => {
    const send = async (c) => {
      await lab.fill('.pr-input', c);
      await lab.press('.pr-input', 'Enter');
    };
    const index = () => lab.evaluate(() => [...document.querySelectorAll('.pr-area[data-area="index"] li:not(.pr-area-empty)')].map((li) => li.textContent.trim()));
    await lab.selectOption('.pr-ex', '15');
    await send('merge feature');
    await lab.waitForFunction(() => /CONFLICT \(content\): Merge conflict in login\.js/.test(document.querySelector('.pr-log')?.textContent || ''), null, { timeout: T(5000) });
    if (!(await index()).some((t) => t.startsWith('login.js') && t.includes('en conflicto'))) throw new Error(`el índice no muestra el conflicto: ${JSON.stringify(await index())}`);
    await send('commit -m "antes de tiempo"');
    await lab.waitForFunction(() => /unmerged files/.test(document.querySelector('.pr-log')?.textContent || ''), null, { timeout: T(5000) });
    if (await lab.textContent('.pr-status')) throw new Error('el ejercicio se dio por resuelto sin resolver el conflicto');
    await send('add login.js');
    if ((await index()).some((t) => t.includes('en conflicto'))) throw new Error('add no marcó resuelto el conflicto');
    await send('commit');
    await lab.waitForFunction(() => /Resuelto/.test(document.querySelector('.pr-status')?.textContent || ''), null, { timeout: T(5000) });
  });
  await step(lab, 'la práctica entiende switch y restore', async () => {
    const send = async (c) => {
      await lab.fill('.pr-input', c);
      await lab.press('.pr-input', 'Enter');
    };
    await lab.selectOption('.pr-ex', '1');
    for (const c of ['switch -c arreglo', 'touch a.txt', 'status', 'restore a.txt', 'status', 'switch main', 'switch HEAD~1']) await send(c);
    await lab.waitForFunction(() => /a branch is expected/.test(document.querySelector('.pr-log')?.textContent || ''), null, { timeout: T(5000) });
    const log = await lab.textContent('.pr-log');
    if (!/modified:\s+a\.txt/.test(log)) throw new Error('touch no dejó el archivo cambiado');
    if (!/Switched to a new branch 'arreglo'/.test(log)) throw new Error('switch -c no creó la rama');
    if (/is not a git command/.test(log.split('restore a.txt').pop())) throw new Error('restore no se reconoce');
    if (!/working tree clean/.test(log.split('restore a.txt').pop())) throw new Error('restore no dejó el árbol limpio');
  });
  await step(lab, 'la práctica borra un tag y cancela un cherry-pick a medias', async () => {
    const send = async (c) => {
      await lab.fill('.pr-input', c);
      await lab.press('.pr-input', 'Enter');
    };
    await lab.selectOption('.pr-ex', '8');
    for (const c of ['tag -d v2', 'cherry-pick feature --no-commit', 'status', 'cherry-pick --abort']) await send(c);
    await lab.waitForFunction(() => /Deleted tag 'v2'/.test(document.querySelector('.pr-log')?.textContent || ''), null, { timeout: T(5000) });
    const log = await lab.textContent('.pr-log');
    if (!/currently cherry-picking/.test(log)) throw new Error('status no dijo que había un cherry-pick a medias');
  });
  await step(lab, 'la práctica cancela un revert y un rebase -i a medias', async () => {
    const send = async (c) => {
      await lab.fill('.pr-input', c);
      await lab.press('.pr-input', 'Enter');
    };
    await lab.selectOption('.pr-ex', '5');
    for (const c of ['revert -n HEAD~1', 'status', 'revert --abort', 'status']) await send(c);
    await lab.waitForFunction(() => (document.querySelector('.pr-log')?.textContent.match(/working tree clean/g) || []).length >= 1, null, { timeout: T(5000) });
    let log = await lab.textContent('.pr-log');
    if (!/currently reverting/.test(log)) throw new Error('status no dijo que había un revert a medias');
    await lab.selectOption('.pr-ex', '2');
    for (const c of ['checkout feature', 'rebase -i main', 'status', 'rebase --abort', 'status']) await send(c);
    await lab.waitForFunction(() => /interactive rebase in progress/.test(document.querySelector('.pr-log')?.textContent || '') && /On branch feature\s*nothing to commit/.test(document.querySelector('.pr-log')?.textContent || ''), null, { timeout: T(5000) });
  });
  await step(lab, 'la práctica muestra el reflog y recupera un commit tras reset --hard', async () => {
    const send = async (c) => {
      await lab.fill('.pr-input', c);
      await lab.press('.pr-input', 'Enter');
    };
    await lab.selectOption('.pr-ex', '3');
    for (const c of ['reset --hard HEAD~1', 'reflog', 'reset --hard HEAD@{1}', 'log --oneline']) await send(c);
    await lab.waitForFunction(() => /HEAD@\{0\}: reset: moving to HEAD~1/.test(document.querySelector('.pr-log')?.textContent || ''), null, { timeout: T(5000) });
    await lab.waitForFunction(() => /HEAD is now at [0-9a-f]{7} Oops: debug logging left in/.test(document.querySelector('.pr-log')?.textContent || ''), null, { timeout: T(5000) });
  });
  await step(lab, 'la práctica deshace el último comando con undo y con Ctrl+Z en la línea vacía, sin resolver el ejercicio', async () => {
    const send = async (c) => {
      await lab.fill('.pr-input', c);
      await lab.press('.pr-input', 'Enter');
    };
    await lab.selectOption('.pr-ex', '1'); // el de fusionar: merge feature lo resuelve
    await send('merge feature');
    await lab.waitForFunction(() => /Merge made by|Fast-forward/.test(document.querySelector('.pr-log')?.textContent || ''), null, { timeout: T(5000) });
    await send('undo');
    await lab.waitForFunction(() => /Undid: git merge feature/.test(document.querySelector('.pr-log')?.textContent || ''), null, { timeout: T(5000) });
    // Ctrl+Z con la línea vacía: no queda nada más que deshacer (la preparación del ejercicio no se deshace)
    await lab.fill('.pr-input', '');
    await lab.press('.pr-input', 'Control+z');
    await lab.waitForFunction(() => /nothing to undo/.test(document.querySelector('.pr-log')?.textContent || ''), null, { timeout: T(5000) });
    const hecho = await lab.evaluate(() => ({ estado: document.querySelector('.pr-status')?.textContent || '', linea: document.querySelector('.pr-input')?.value }));
    if (hecho.estado) throw new Error(`tras deshacer el merge, el ejercicio quedó como resuelto: «${hecho.estado}»`);
    if (hecho.linea !== '') throw new Error(`Ctrl+Z dejó «${hecho.linea}» en la línea`);
    // con texto en la línea, Ctrl+Z es el del campo: no corre undo
    await send('commit -m "uno"');
    await lab.fill('.pr-input', 'status');
    await lab.press('.pr-input', 'Control+z');
    const log = await lab.textContent('.pr-log');
    if (/Undid: git commit/.test(log)) throw new Error('Ctrl+Z con texto en la línea deshizo el commit');
  });
  await step(lab, 'la práctica corrige el último commit con commit --amend', async () => {
    const send = async (c) => {
      await lab.fill('.pr-input', c);
      await lab.press('.pr-input', 'Enter');
    };
    await lab.selectOption('.pr-ex', '1');
    for (const c of ['commit -m "Fix tpyo"', 'commit --amend -m "Fix typo"', 'log --oneline']) await send(c);
    await lab.waitForFunction(() => {
      const t = document.querySelector('.pr-log')?.textContent || '';
      const out = t.slice(t.lastIndexOf('log --oneline'));
      return /\) Fix typo/.test(out) && !out.includes('Fix tpyo');
    }, null, { timeout: T(5000) });
  });
  await step(lab, 'la práctica hace un commit de fusión con merge --no-ff aunque se pudiera avanzar', async () => {
    const send = async (c) => {
      await lab.fill('.pr-input', c);
      await lab.press('.pr-input', 'Enter');
    };
    await lab.selectOption('.pr-ex', '1');
    for (const c of ['checkout -b feature', 'commit -m uno', 'checkout main', 'merge --no-ff -m "Une feature" feature', 'log --oneline']) await send(c);
    await lab.waitForFunction(() => {
      const t = document.querySelector('.pr-log')?.textContent || '';
      const out = t.slice(t.lastIndexOf('log --oneline'));
      return /Une feature/.test(out) && /Merge made by the 'ort' strategy/.test(t) && !/Fast-forward/.test(t.slice(t.lastIndexOf('merge --no-ff')));
    }, null, { timeout: T(5000) });
  });
  await step(lab, 'la práctica renombra ramas con branch -m: el grafo, el reflog y el panel de actividad lo dicen', async () => {
    const send = async (c) => {
      await lab.fill('.pr-input', c);
      await lab.press('.pr-input', 'Enter');
    };
    await lab.selectOption('.pr-ex', '1');
    for (const c of ['branch -m feature feature/login', 'branch -m trunk', 'reflog']) await send(c);
    await lab.waitForFunction(() => {
      const heads = [...document.querySelectorAll('#graph svg .head .h-name')].map((n) => n.textContent.trim());
      const log = document.querySelector('.pr-log')?.textContent || '';
      const feed = document.querySelector('#feed')?.textContent || '';
      return (
        heads.includes('trunk') && heads.includes('feature/login') && !heads.includes('main') && !heads.includes('feature') &&
        log.includes('Branch: renamed refs/heads/main to refs/heads/trunk') &&
        feed.includes('Rama feature renombrada a feature/login') && feed.includes('Rama main renombrada a trunk')
      );
    }, null, { timeout: T(5000) });
    await send('branch -m nope x');
    await lab.waitForFunction(() => (document.querySelector('.pr-log')?.textContent || '').includes("fatal: no branch named 'nope'"), null, { timeout: T(5000) });
  });
  await step(lab, 'en árabe, los comandos y la salida de git de la práctica se leen de izquierda a derecha', async () => {
    await lab.goto(`${base}/index.html?lang=ar`);
    await loaded(lab);
    await lab.click('#practice-btn');
    await lab.waitForSelector('.pr-input', { state: 'visible', timeout: T(15000) });
    await lab.selectOption('.pr-ex', '1');
    // con el mensaje en árabe, que por sí solo daría vuelta la línea
    for (const c of ['commit -m "مرحبا"', 'log', 'log --oneline']) {
      await lab.fill('.pr-input', c);
      await lab.press('.pr-input', 'Enter');
    }
    await lab.waitForFunction(() => {
      const de = (e) => getComputedStyle(e).direction;
      const filas = [...document.querySelectorAll('.pr-log .pr-row:not(.pr-note)')];
      const nota = document.querySelector('.pr-log .pr-note');
      return document.documentElement.dir === 'rtl' && filas.some((e) => /^\s+مرحبا$/.test(e.textContent)) && filas.every((e) => de(e) === 'ltr') && nota && de(nota) === 'rtl' && ['.pr-line', '.pr-input', '.pr-m-setup'].every((q) => de(document.querySelector(q)) === 'ltr');
    }, null, { timeout: T(5000) });
    await lab.goto(`${base}/index.html?lang=es`);
    await loaded(lab);
    await lab.click('#practice-btn');
    await lab.waitForSelector('.pr-make', { state: 'visible', timeout: T(15000) });
  });
  await step(lab, 'un ejercicio propio se crea, se comparte por URL y la URL lo abre y se resuelve', async () => {
    await lab.click('.pr-make summary');
    await lab.fill('.pr-m-title', 'Fusiona <b>ya</b>');
    await lab.fill('.pr-m-goal', 'Trae feature a main.');
    await lab.fill('.pr-m-setup', 'checkout -b feature\ncommit -m uno\ncheckout main\ncommit -m dos');
    await lab.fill('.pr-m-checks', 'alert(1)');
    await lab.click('.pr-m-go');
    if (!(await lab.textContent('.pr-m-err')).includes('alert(1)')) throw new Error('una condición inventada no dio error');
    await lab.fill('.pr-m-checks', 'merge-commit:main\nmerged:feature>main');
    await lab.click('.pr-m-go');
    await lab.waitForFunction(() => document.querySelector('.pr-goal')?.textContent === 'Trae feature a main.', null, { timeout: T(5000) });
    if (await lab.locator('.pr-ex b').count()) throw new Error('el título se interpretó como HTML');
    if ((await lab.textContent('.pr-status')).trim() !== '') throw new Error('el ejercicio propio parte resuelto');
    await lab.click('.pr-share');
    const url = await lab.inputValue('.pr-link');
    if (!/[?&]practice=[\w-]+$/.test(url)) throw new Error(`enlace raro: ${url}`);
    if (!new URL(lab.url()).searchParams.get('practice')) throw new Error('la URL de la barra no lleva el ejercicio');
    await lab.goto(url.replace(/^https?:\/\/[^/]+/, base) + '&lang=es');
    await lab.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'practice/git' && document.querySelector('.pr-goal')?.textContent === 'Trae feature a main.', null, { timeout: T(15000) });
    await lab.fill('.pr-input', 'merge feature');
    await lab.press('.pr-input', 'Enter');
    await lab.waitForFunction(() => document.querySelector('.pr-status')?.textContent.trim() !== '', null, { timeout: T(5000) });
    // una URL con basura no rompe nada: abre la demo
    await lab.goto(`${base}/index.html?lang=es&practice=%3Cscript%3E`);
    await loaded(lab);
    if (await lab.isVisible('#practice')) throw new Error('un código inválido abrió la práctica');
  });
  await step(lab, 'el ejercicio de cherry-pick y tag se abre por su número, copia un commit y se marca resuelto', async () => {
    await lab.goto(`${base}/index.html?lang=es&practice=5`);
    await lab.waitForSelector('#practice:not([hidden]) .pr-make', { timeout: T(15000) });
    await lab.waitForFunction(() => document.querySelector('.pr-goal')?.textContent.includes('cherry-pick'), null, { timeout: T(5000) });
    if ((await lab.textContent('.pr-status')).trim() !== '') throw new Error('el ejercicio parte resuelto');
    await lab.fill('.pr-input', 'checkout main');
    await lab.press('.pr-input', 'Enter');
    await lab.fill('.pr-input', 'cherry-pick feature');
    await lab.press('.pr-input', 'Enter');
    await lab.waitForFunction(() => document.querySelector('.pr-log')?.textContent.includes('Hotfix: escape the login URL'), null, { timeout: T(5000) });
    if ((await lab.textContent('.pr-status')).trim() !== '') throw new Error('se resolvió sin la etiqueta');
    await lab.fill('.pr-input', 'tag v1.0.1');
    await lab.press('.pr-input', 'Enter');
    await lab.waitForFunction(() => document.querySelector('.pr-status')?.textContent.trim() !== '', null, { timeout: T(5000) });
  });
  await step(lab, 'el ejercicio de push y fetch: el remoto rechaza el push, fetch trae origin/main al grafo y se resuelve', async () => {
    await lab.goto(`${base}/index.html?lang=es&practice=14`);
    await lab.waitForSelector('#practice:not([hidden]) .pr-make', { timeout: T(15000) });
    await lab.waitForFunction(() => document.querySelector('.pr-goal')?.textContent.includes('fetch'), null, { timeout: T(5000) });
    await lab.waitForSelector('#graph svg .node', { state: 'attached', timeout: T(10000) });
    const heads = () => lab.evaluate(() => [...document.querySelectorAll('#graph svg .head .h-name')].map((n) => n.textContent.trim()));
    if (!(await heads()).includes('origin/main')) throw new Error('el grafo no muestra origin/main');
    if ((await lab.textContent('.pr-status')).trim() !== '') throw new Error('el ejercicio parte resuelto');
    const send = async (c) => {
      await lab.fill('.pr-input', c);
      await lab.press('.pr-input', 'Enter');
    };
    await send('push');
    await lab.waitForFunction(() => /\[rejected\][\s\S]*fetch first/.test(document.querySelector('.pr-log')?.textContent || ''), null, { timeout: T(5000) });
    const nodes = await lab.locator('#graph svg .node').count();
    await send('fetch');
    // el commit de Ana llega al grafo por origin/main, sin mover main
    await lab.waitForFunction((n) => document.querySelectorAll('#graph svg .node').length === n + 1, nodes, { timeout: T(5000) });
    await send('status');
    await lab.waitForFunction(() => /have diverged/.test(document.querySelector('.pr-log')?.textContent || ''), null, { timeout: T(5000) });
    if ((await lab.textContent('.pr-status')).trim() !== '') throw new Error('se resolvió sin subir');
    await send('merge origin/main');
    await send('push');
    await lab.waitForFunction(() => document.querySelector('.pr-status')?.textContent.trim() !== '', null, { timeout: T(5000) });
    await send('log --oneline');
    await lab.waitForFunction(() => /\(HEAD -> main, origin\/main\) Merge remote-tracking branch 'origin\/main'/.test(document.querySelector('.pr-log')?.textContent || ''), null, { timeout: T(5000) });
  });
  await step(lab, 'el ejercicio de pull y poda: pull trae la fusión de Ana, fetch --prune quita origin/feature del grafo y push --delete borra experiment', async () => {
    await lab.goto(`${base}/index.html?lang=es&practice=15`);
    await lab.waitForSelector('#practice:not([hidden]) .pr-make', { timeout: T(15000) });
    await lab.waitForFunction(() => document.querySelector('.pr-goal')?.textContent.includes('--prune'), null, { timeout: T(5000) });
    await lab.waitForSelector('#graph svg .node', { state: 'attached', timeout: T(10000) });
    const heads = () => lab.evaluate(() => [...document.querySelectorAll('#graph svg .head .h-name')].map((n) => n.textContent.trim()));
    const start = await heads();
    if (!start.includes('origin/feature') || !start.includes('origin/experiment')) throw new Error('el grafo no muestra las ramas subidas: ' + JSON.stringify(start));
    if ((await lab.textContent('.pr-status')).trim() !== '') throw new Error('el ejercicio parte resuelto');
    const send = async (c) => {
      await lab.fill('.pr-input', c);
      await lab.press('.pr-input', 'Enter');
    };
    const nodes = await lab.locator('#graph svg .node').count();
    await send('pull');
    // la fusión de Ana llega al grafo y main avanza rápido hasta ella
    await lab.waitForFunction((n) => document.querySelectorAll('#graph svg .node').length === n + 1, nodes, { timeout: T(5000) });
    await lab.waitForFunction(() => /Fast-forward/.test(document.querySelector('.pr-log')?.textContent || ''), null, { timeout: T(5000) });
    if (!(await heads()).includes('origin/feature')) throw new Error('pull sin --prune quitó origin/feature');
    await send('fetch --prune');
    await lab.waitForFunction(() => /\[deleted\]\s+\(none\)\s+-> origin\/feature/.test(document.querySelector('.pr-log')?.textContent || ''), null, { timeout: T(5000) });
    await lab.waitForFunction(() => ![...document.querySelectorAll('#graph svg .head .h-name')].some((n) => n.textContent.trim() === 'origin/feature'), null, { timeout: T(5000) });
    await send('branch -d feature');
    await send('push origin --delete experiment');
    await lab.waitForFunction(() => document.querySelector('.pr-status')?.textContent.trim() !== '', null, { timeout: T(5000) });
    // la etiqueta borrada se deshace en polvo: se espera a que se vaya, no un tiempo
    await lab.waitForFunction(() => ![...document.querySelectorAll('#graph svg .head .h-name')].some((n) => n.textContent.trim() === 'origin/experiment'), null, { timeout: T(5000) });
  });
  await step(lab, 'branch --merged y --no-merged en la práctica: antes del pull feature no está en main, después sí, y listar no toca el grafo', async () => {
    await lab.goto(`${base}/index.html?lang=es&practice=15`);
    await lab.waitForSelector('#practice:not([hidden]) .pr-make', { timeout: T(15000) });
    await lab.waitForSelector('#graph svg .node', { state: 'attached', timeout: T(10000) });
    const send = async (c) => {
      await lab.fill('.pr-input', c);
      await lab.press('.pr-input', 'Enter');
    };
    // la salida de cada comando: las líneas que siguen a su eco en la terminal, hasta el comando siguiente
    const out = (c) =>
      lab.evaluate((cmd) => {
        const lines = document.querySelector('.pr-log').innerText.split('\n');
        const at = lines.map((l) => l.trim()).lastIndexOf(`$ git ${cmd}`);
        if (at < 0) return null;
        const rest = lines.slice(at + 1);
        const end = rest.findIndex((l) => l.trim().startsWith('$ '));
        return rest.slice(0, end < 0 ? rest.length : end).map((l) => l.trim()).filter(Boolean);
      }, c);
    const said = async (c, want) => {
      await send(c);
      await lab.waitForFunction(([cmd, w]) => {
        const lines = document.querySelector('.pr-log')?.innerText.split('\n').map((l) => l.trim()) || [];
        const at = lines.lastIndexOf(`$ git ${cmd}`);
        return at >= 0 && w.every((x) => lines.slice(at + 1).includes(x));
      }, [c, want], { timeout: T(5000) }).catch(async () => {
        throw new Error(`${c} dijo ${JSON.stringify(await out(c))} y se esperaba ${JSON.stringify(want)}`);
      });
    };
    const nodes = await lab.locator('#graph svg .node').count();
    await said('branch --no-merged', ['experiment', 'feature']);
    await said('branch --merged', ['* main']);
    if ((await out('branch --merged')).includes('feature')) throw new Error('antes del pull feature sale como contenida en main');
    if ((await lab.locator('#graph svg .node').count()) !== nodes) throw new Error('listar las ramas cambió el grafo');
    if ((await lab.textContent('.pr-status')).trim() !== '') throw new Error('listar resolvió el ejercicio');
    await send('pull');
    await lab.waitForFunction(() => /Fast-forward/.test(document.querySelector('.pr-log')?.textContent || ''), null, { timeout: T(5000) });
    await said('branch --merged', ['feature', '* main']);
    await said('branch --no-merged', ['experiment']);
    if ((await out('branch --no-merged')).includes('feature')) throw new Error('después del pull feature sigue sin estar en main');
  });
  await step(lab, 'el ejercicio de revert se abre por su número, deshace un commit con otro nuevo y se marca resuelto', async () => {
    await lab.goto(`${base}/index.html?lang=es&practice=6`);
    await lab.waitForSelector('#practice:not([hidden]) .pr-make', { timeout: T(15000) });
    await lab.waitForFunction(() => document.querySelector('.pr-goal')?.textContent.includes('revert'), null, { timeout: T(5000) });
    if ((await lab.textContent('.pr-status')).trim() !== '') throw new Error('el ejercicio parte resuelto');
    await lab.fill('.pr-input', 'revert HEAD~1');
    await lab.press('.pr-input', 'Enter');
    await lab.waitForFunction(() => document.querySelector('.pr-log')?.textContent.includes('Revert "Break checkout totals"'), null, { timeout: T(5000) });
    await lab.waitForFunction(() => document.querySelector('.pr-status')?.textContent.trim() !== '', null, { timeout: T(5000) });
  });
  await step(lab, 'el ejercicio de rebase --onto: solo los dos commits de la rama pasan a main, y la terminal lo cuenta con un rango', async () => {
    await lab.goto(`${base}/index.html?lang=es&practice=19`);
    await lab.waitForSelector('#practice:not([hidden]) .pr-make', { timeout: T(15000) });
    await lab.waitForFunction(() => document.querySelector('.pr-goal')?.textContent.includes('rebase --onto'), null, { timeout: T(5000) });
    if ((await lab.textContent('.pr-status')).trim() !== '') throw new Error('el ejercicio parte resuelto');
    const run = async (cmd) => {
      const antes = await lab.evaluate(() => document.querySelector('.pr-log').textContent.length);
      await lab.fill('.pr-input', cmd);
      await lab.press('.pr-input', 'Enter');
      await lab.waitForFunction((n) => document.querySelector('.pr-log').textContent.length > n + 40, antes, { timeout: T(5000) });
      return lab.evaluate((n) => document.querySelector('.pr-log').textContent.slice(n), antes);
    };
    const lleva = (txt) => ['Add profile page', 'Add profile avatar', 'Escape the search box', 'Test the search box'].filter((m) => txt.includes(m)).length;
    if (lleva(await run('log --oneline main..fix')) !== 4) throw new Error('fix no parte con los cuatro commits');
    if (!(await run('rebase --onto main feature fix')).includes('Successfully rebased and updated refs/heads/fix.')) throw new Error('rebase --onto no lo dijo');
    if (lleva(await run('log --oneline main..fix')) !== 2) throw new Error('fix no quedó con lo suyo');
    await lab.waitForFunction(() => document.querySelector('.pr-status')?.textContent.trim() !== '', null, { timeout: T(5000) });
  });
  await step(lab, 'el ejercicio de rebase --autosquash: el arreglo entra en el segundo commit y quedan los tres de antes', async () => {
    await lab.goto(`${base}/index.html?lang=es&practice=20`);
    await lab.waitForSelector('#practice:not([hidden]) .pr-make', { timeout: T(15000) });
    await lab.waitForFunction(() => document.querySelector('.pr-goal')?.textContent.includes('--autosquash'), null, { timeout: T(5000) });
    if ((await lab.textContent('.pr-status')).trim() !== '') throw new Error('el ejercicio parte resuelto');
    const run = async (cmd, sale) => {
      await lab.fill('.pr-input', cmd);
      await lab.press('.pr-input', 'Enter');
      await lab.waitForFunction((s) => document.querySelector('.pr-log').textContent.includes(s), sale, { timeout: T(5000) }).catch(() => {
        throw new Error(`«${cmd}» no dijo «${sale}»`);
      });
    };
    await run('add .', 'add .');
    await run('commit --fixup HEAD~1', 'fixup! Add cart totals');
    if ((await lab.textContent('.pr-status')).trim() !== '') throw new Error('con el arreglo suelto ya sale resuelto');
    await run('rebase -i --autosquash main', 'Successfully rebased and updated refs/heads/feature.');
    await lab.waitForFunction(() => document.querySelector('.pr-status')?.textContent.trim() !== '', null, { timeout: T(5000) });
  });
  await step(lab, 'el ejercicio de git worktree: main sale en otra carpeta, la línea dice en cuál se está y lo que estaba a medias no se toca', async () => {
    await lab.goto(`${base}/index.html?lang=es&practice=21`);
    await lab.waitForSelector('#practice:not([hidden]) .pr-make', { timeout: T(15000) });
    await lab.waitForFunction(() => document.querySelector('.pr-goal')?.textContent.includes('worktree add'), null, { timeout: T(5000) });
    if ((await lab.textContent('.pr-status')).trim() !== '') throw new Error('el ejercicio parte resuelto');
    const run = async (cmd, sale) => {
      await lab.fill('.pr-input', cmd);
      await lab.press('.pr-input', 'Enter');
      await lab.waitForFunction((s) => document.querySelector('.pr-log').textContent.includes(s), sale, { timeout: T(5000) }).catch(() => {
        throw new Error(`«${cmd}» no dijo «${sale}»`);
      });
    };
    const linea = () => lab.textContent('.pr-prompt');
    const arbol = () => lab.textContent('.pr-area[data-area="work"] ul');
    const antes = await arbol();
    if (!antes.includes('profile.js') || !antes.includes('avatar.js')) throw new Error('no parte con lo que estaba a medias');
    await run('worktree add ../fix main', "Preparing worktree (checking out 'main')");
    await run('cd ../fix', '$ cd ../fix');
    if ((await linea()) !== 'fix $ git') throw new Error(`la línea no dice en qué carpeta se está: «${await linea()}»`);
    if ((await arbol()).includes('profile.js')) throw new Error('el árbol nuevo muestra los cambios del otro');
    await run('commit -m "Fix login redirect"', 'fix $ git commit');
    await run('cd ../app', 'fix $ cd ../app');
    if ((await linea()) !== '$ git') throw new Error('de vuelta, la línea sigue con la otra carpeta');
    if ((await arbol()) !== antes) throw new Error('lo que estaba a medias cambió');
    if ((await lab.textContent('.pr-status')).trim() !== '') throw new Error('sale resuelto antes de quitar la carpeta');
    await run('worktree remove ../fix', '$ git worktree remove ../fix');
    await lab.waitForFunction(() => document.querySelector('.pr-status')?.textContent.trim() !== '', null, { timeout: T(5000) });
    // el de rebase con conflicto (ítem 292): el archivo que choca se ve en la columna, y --continue lo da por resuelto
    await lab.goto(`${base}/index.html?lang=es&practice=22`);
    await lab.waitForSelector('#practice:not([hidden]) .pr-make', { timeout: T(15000) });
    await lab.waitForFunction(() => document.querySelector('.pr-goal')?.textContent.includes('rebase --continue'), null, { timeout: T(5000) });
    await run('rebase main', 'CONFLICT (content): Merge conflict in login.js');
    if (!/login\.js/.test(await lab.textContent('#practice [data-state="C"]'))) throw new Error('el archivo que choca no se ve en conflicto');
    await run('add login.js', '$ git add login.js');
    await run('rebase --continue', 'Successfully rebased and updated refs/heads/feature.');
    await lab.waitForFunction(() => document.querySelector('.pr-status')?.textContent.trim() !== '', null, { timeout: T(5000) });
    // el de describe (ítem 304): el nombre de versión de cada commit, y la rama en el que se busca
    await lab.goto(`${base}/index.html?lang=es&practice=23`);
    await lab.waitForSelector('#practice:not([hidden]) .pr-make', { timeout: T(15000) });
    await lab.waitForFunction(() => document.querySelector('.pr-goal')?.textContent.includes('describe HEAD~2'), null, { timeout: T(5000) });
    await run('describe', 'v1.0-4-g');
    await run('describe HEAD~2', 'v1.0-2-g');
    await run('branch fix HEAD~2', '$ git branch fix HEAD~2');
    await lab.waitForFunction(() => document.querySelector('.pr-status')?.textContent.trim() !== '', null, { timeout: T(5000) });
    // el de .gitignore (ítem 308): la línea deja fuera lo nuevo, y lo que ya se seguía hay que sacarlo
    await lab.goto(`${base}/index.html?lang=es&practice=24`);
    await lab.waitForSelector('#practice:not([hidden]) .pr-make', { timeout: T(15000) });
    await lab.waitForFunction(() => document.querySelector('.pr-goal')?.textContent.includes('git rm --cached .env'), null, { timeout: T(5000) });
    if (!/node_modules/.test(await lab.textContent('#practice [data-state="U"]'))) throw new Error('node_modules/ no se ve sin seguir al empezar');
    await run('echo ".env" >> .gitignore', '$ echo ".env" >> .gitignore');
    await run('echo "node_modules/" >> .gitignore', '$ echo "node_modules/"');
    await run('status --ignored', 'Ignored files:');
    const sueltos = await lab.$$eval('#practice [data-state="U"]', (els) => els.map((e) => e.textContent.trim()).join(' '));
    if (/node_modules/.test(sueltos) || !/\.gitignore/.test(sueltos)) throw new Error(`con node_modules/ ignorado, sin seguir se ve «${sueltos}»`);
    await run('git rm --cached .env', "rm '.env'");
    await run('add .gitignore', '$ git add .gitignore');
    await run('commit -m "Ignore the settings"', 'Ignore the settings');
    await lab.waitForFunction(() => document.querySelector('.pr-status')?.textContent.trim() !== '', null, { timeout: T(5000) });
  });
  await step(lab, 'el ejercicio de merge --squash: lo de la rama queda preparado sin mover el grafo, y un commit de un solo padre lo guarda', async () => {
    await lab.goto(`${base}/index.html?lang=es&practice=18`);
    await lab.waitForSelector('#practice:not([hidden]) .pr-make', { timeout: T(15000) });
    await lab.waitForFunction(() => document.querySelector('.pr-goal')?.textContent.includes('merge --squash'), null, { timeout: T(5000) });
    if ((await lab.textContent('.pr-status')).trim() !== '') throw new Error('el ejercicio parte resuelto');
    const run = async (cmd, sale) => {
      await lab.fill('.pr-input', cmd);
      await lab.press('.pr-input', 'Enter');
      await lab.waitForFunction((s) => document.querySelector('.pr-log')?.textContent.includes(s), sale, { timeout: T(5000) });
    };
    const head = async () => {
      const antes = await lab.evaluate(() => document.querySelector('.pr-log').textContent.length);
      await lab.fill('.pr-input', 'log --oneline');
      await lab.press('.pr-input', 'Enter');
      await lab.waitForFunction((n) => document.querySelector('.pr-log').textContent.slice(n).includes('HEAD -> main'), antes, { timeout: T(5000) });
      return lab.evaluate((n) => /([0-9a-f]{7}) \(HEAD -> main/.exec(document.querySelector('.pr-log').textContent.slice(n))[1], antes);
    };
    const antes = await head();
    await run('merge --squash feature', 'Squash commit -- not updating HEAD');
    await run('status', 'new file:   profile.js');
    if ((await head()) !== antes) throw new Error('merge --squash movió HEAD');
    if ((await lab.textContent('.pr-status')).trim() !== '') throw new Error('se resolvió sin el commit');
    await run('commit -m "Add profile page"', '] Add profile page');
    await lab.waitForFunction(() => document.querySelector('.pr-status')?.textContent.trim() !== '', null, { timeout: T(5000) });
    await run('branch -d feature', 'not fully merged');
  });
  await step(lab, 'el ejercicio de bisect: npm test dice si fallan, git salta a la mitad en el grafo y nombra al commit que rompió las pruebas', async () => {
    await lab.goto(`${base}/index.html?lang=es&practice=17`);
    await lab.waitForSelector('#practice:not([hidden]) .pr-make', { timeout: T(15000) });
    await lab.waitForFunction(() => document.querySelector('.pr-goal')?.textContent.includes('bisect'), null, { timeout: T(5000) });
    const run = async (cmd, sale) => {
      await lab.fill('.pr-input', cmd);
      await lab.press('.pr-input', 'Enter');
      await lab.waitForFunction((s) => document.querySelector('.pr-log')?.textContent.includes(s), sale, { timeout: T(5000) });
    };
    await run('npm test', '1 failed');
    await run('bisect start', 'waiting for both good and bad commits');
    await run('bisect bad', 'waiting for good commit(s)');
    await run('bisect good HEAD~10', 'Bisecting:');
    // el grafo sigue a HEAD: ya no está en la punta de main
    await run('status', 'You are currently bisecting');
    for (let i = 0; i < 6; i++) {
      const antes = await lab.evaluate(() => document.querySelector('.pr-log').textContent.length);
      await lab.fill('.pr-input', 'npm test');
      await lab.press('.pr-input', 'Enter');
      await lab.waitForFunction((n) => /(FAIL|PASS)/.test(document.querySelector('.pr-log').textContent.slice(n)), antes, { timeout: T(5000) });
      const falla = await lab.evaluate((n) => document.querySelector('.pr-log').textContent.slice(n).includes('FAIL'), antes);
      await run(`bisect ${falla ? 'bad' : 'good'}`, 'Bisecting:');
      if (await lab.evaluate(() => document.querySelector('.pr-log').textContent.includes('is the first bad commit'))) break;
    }
    const log = await lab.textContent('.pr-log');
    if (!/is the first bad commit[\s\S]*Cache the session/.test(log)) throw new Error(`bisect no nombró al commit: «${log.slice(-300)}»`);
    if ((await lab.textContent('.pr-status')).trim() !== '') throw new Error('se resolvió sin volver a main');
    await lab.fill('.pr-input', 'bisect reset');
    await lab.press('.pr-input', 'Enter');
    await lab.waitForFunction(() => document.querySelector('.pr-status')?.textContent.trim() !== '', null, { timeout: T(5000) });
  });
  await step(lab, 'log --graph dibuja las ramas en la terminal y status -s resume los archivos', async () => {
    await lab.goto(`${base}/index.html?lang=es&practice=1`);
    await lab.waitForSelector('#practice:not([hidden]) .pr-make', { timeout: T(15000) });
    const run = async (cmd) => {
      await lab.fill('.pr-input', cmd);
      await lab.press('.pr-input', 'Enter');
    };
    for (const c of ['checkout -b rama', 'commit -m "en la rama"', 'checkout main', 'commit -m "en main"', 'merge rama', 'touch --new nota.md']) await run(c);
    await run('log --graph --oneline');
    await run('status -s');
    await lab.waitForFunction(() => document.querySelector('.pr-log')?.textContent.includes('?? nota.md'), null, { timeout: T(5000) });
    const { text, white } = await lab.evaluate(() => {
      const log = document.querySelector('.pr-log');
      return { text: log.textContent, white: getComputedStyle(log.lastElementChild).whiteSpace };
    });
    // la fusión abre una columna a la derecha y las dos vuelven a la de main
    if (!/\*   [0-9a-f]{7} \(HEAD -> main\)[\s\S]*\|\\[\s\S]*\| \* [0-9a-f]{7} \(rama\) en la rama[\s\S]*\* \| [0-9a-f]{7} en main[\s\S]*\|\//.test(text)) throw new Error(`log --graph no dibujó la fusión: «${text.slice(-500)}»`);
    if (!/pre/.test(white)) throw new Error(`la terminal junta los espacios del dibujo (${white})`);
  });
  await step(lab, 'el ejercicio de stash: con cambios a medias checkout falla, stash los guarda y stash pop los devuelve', async () => {
    await lab.goto(`${base}/index.html?lang=es&practice=7`);
    await lab.waitForSelector('#practice:not([hidden]) .pr-make', { timeout: T(15000) });
    await lab.waitForFunction(() => document.querySelector('.pr-goal')?.textContent.includes('stash pop'), null, { timeout: T(5000) });
    if ((await lab.textContent('.pr-status')).trim() !== '') throw new Error('el ejercicio parte resuelto');
    const send = async (line) => {
      await lab.fill('.pr-input', line);
      await lab.press('.pr-input', 'Enter');
    };
    await send('checkout main');
    await lab.waitForFunction(() => document.querySelector('.pr-log')?.textContent.includes('Please commit your changes or stash them'), null, { timeout: T(5000) });
    for (const line of ['stash', 'checkout main', 'commit -m "Fix login redirect"', 'checkout feature']) await send(line);
    await lab.waitForFunction(() => document.querySelector('.pr-log')?.textContent.includes("Switched to branch 'feature'"), null, { timeout: T(5000) });
    if ((await lab.textContent('.pr-status')).trim() !== '') throw new Error('se resolvió sin stash pop');
    await send('stash pop');
    await lab.waitForFunction(() => document.querySelector('.pr-log')?.textContent.includes('modified:   profile.js'), null, { timeout: T(5000) });
    await lab.waitForFunction(() => document.querySelector('.pr-status')?.textContent.trim() !== '', null, { timeout: T(5000) });
  });
  await step(lab, 'el ejercicio de abort: merge --no-commit deja la fusión a medias y merge --abort la cancela y lo resuelve', async () => {
    await lab.goto(`${base}/index.html?lang=es&practice=8`);
    await lab.waitForSelector('#practice:not([hidden]) .pr-make', { timeout: T(15000) });
    await lab.waitForFunction(() => document.querySelector('.pr-goal')?.textContent.includes('merge --abort'), null, { timeout: T(5000) });
    if ((await lab.textContent('.pr-status')).trim() !== '') throw new Error('el ejercicio parte resuelto');
    const send = async (line) => {
      await lab.fill('.pr-input', line);
      await lab.press('.pr-input', 'Enter');
    };
    await send('merge feature --no-commit');
    await lab.waitForFunction(() => document.querySelector('.pr-log')?.textContent.includes('stopped before committing'), null, { timeout: T(5000) });
    if ((await lab.textContent('.pr-status')).trim() !== '') throw new Error('se resolvió sin cancelar la fusión');
    await send('merge --abort');
    await lab.waitForFunction(() => document.querySelector('.pr-status')?.textContent.trim() !== '', null, { timeout: T(5000) });
  });
  await step(lab, 'un ejercicio propio con pistas: el botón las muestra una a una y la condición de mensaje lo resuelve', async () => {
    await lab.goto(`${base}/index.html?lang=es&practice=1`);
    await lab.waitForSelector('#practice:not([hidden]) .pr-make', { timeout: T(15000) });
    if (await lab.isVisible('.pr-hint')) throw new Error('un ejercicio de la lista muestra el botón de pista');
    await lab.click('.pr-make summary');
    await lab.fill('.pr-m-title', 'Con pistas');
    await lab.fill('.pr-m-goal', 'Haz un commit en feature.');
    await lab.fill('.pr-m-setup', 'checkout -b feature');
    await lab.fill('.pr-m-hints', 'Primera <b>pista</b>\nSegunda pista');
    await lab.fill('.pr-m-checks', 'tip:feature~listo');
    await lab.click('.pr-m-go');
    await lab.waitForSelector('.pr-hint:not([hidden])', { timeout: T(5000) });
    if (await lab.isVisible('.pr-hint-text')) throw new Error('las pistas salen sin pedirlas');
    await lab.click('.pr-hint');
    let hints = await lab.textContent('.pr-hint-text');
    if (!hints.includes('Pista 1 de 2') || hints.includes('Segunda')) throw new Error(`primera pista: ${hints}`);
    if (await lab.locator('.pr-hint-text b').count()) throw new Error('la pista se interpretó como HTML');
    await lab.click('.pr-hint');
    hints = await lab.textContent('.pr-hint-text');
    if (!hints.includes('Segunda pista')) throw new Error(`segunda pista: ${hints}`);
    if (!(await lab.isDisabled('.pr-hint'))) throw new Error('el botón sigue activo sin más pistas');
    await lab.fill('.pr-input', 'commit -m "casi"');
    await lab.press('.pr-input', 'Enter');
    if ((await lab.textContent('.pr-status')).trim() !== '') throw new Error('se resolvió con otro mensaje');
    await lab.fill('.pr-input', 'commit -m "Todo LISTO"');
    await lab.press('.pr-input', 'Enter');
    await lab.waitForFunction(() => document.querySelector('.pr-status')?.textContent.trim() !== '', null, { timeout: T(5000) });
  });
  await step(lab, 'una solución compartida: solo el enlace con solution=1 la muestra, paso a paso y sin ejecutarla', async () => {
    await lab.goto(`${base}/index.html?lang=es&practice=1`);
    await lab.waitForSelector('#practice:not([hidden]) .pr-make', { timeout: T(15000) });
    await lab.click('.pr-make summary');
    await lab.fill('.pr-m-title', 'Con solución');
    await lab.fill('.pr-m-goal', 'Crea feature.');
    await lab.fill('.pr-m-setup', 'commit -m base');
    await lab.fill('.pr-m-solution', 'branch feature\ncheckout <b>feature</b>');
    await lab.fill('.pr-m-checks', 'exists:feature');
    await lab.click('.pr-m-go');
    await lab.waitForFunction(() => document.querySelector('.pr-m-err')?.textContent.trim() !== '', null, { timeout: T(5000) });
    await lab.fill('.pr-m-solution', 'branch feature\ncheckout feature');
    await lab.click('.pr-m-go');
    await lab.waitForSelector('.pr-share-solution:not([hidden])', { timeout: T(5000) });
    if (await lab.isVisible('.pr-solution')) throw new Error('la solución se ofrece sin que el enlace la pida');
    await lab.click('.pr-share-solution');
    const link = await lab.inputValue('.pr-link');
    if (!/[?&]solution=1/.test(link)) throw new Error(`el enlace no pide la solución: ${link}`);
    await lab.goto(`${link}&lang=es`);
    await lab.waitForSelector('.pr-solution:not([hidden])', { timeout: T(15000) });
    await lab.click('.pr-solution');
    let log = await lab.textContent('.pr-log');
    if (!log.includes('Paso 1 de 2: git branch feature') || log.includes('Paso 2')) throw new Error(`primer paso: ${log}`);
    if ((await lab.textContent('.pr-status')).trim() !== '') throw new Error('mostrar la solución resolvió el ejercicio');
    await lab.click('.pr-solution');
    log = await lab.textContent('.pr-log');
    if (!log.includes('Paso 2 de 2: git checkout feature')) throw new Error(`segundo paso: ${log}`);
    if (!(await lab.isDisabled('.pr-solution'))) throw new Error('el botón sigue activo sin más pasos');
    await lab.fill('.pr-input', 'branch feature');
    await lab.press('.pr-input', 'Enter');
    await lab.waitForFunction(() => document.querySelector('.pr-status')?.textContent.trim() !== '', null, { timeout: T(5000) });
    // el mismo código sin solution=1 no la ofrece
    await lab.goto(`${link.replace(/&?solution=1/, '')}&lang=es`);
    await lab.waitForSelector('#practice:not([hidden]) .pr-make', { timeout: T(15000) });
    if (await lab.isVisible('.pr-solution')) throw new Error('sin solution=1 se ofrece la solución');
  });
  await lab.context().close();

  const full = await openPage({ viewport: { width: 1280, height: 800 } });
  await full.unroute('https://api.github.com/**');
  await full.route('https://api.github.com/**', gh.handle);
  await step(full, 'ensayar un comando: la copia del repo real cambia sin tocar al original ni gastar cuota', async () => {
    await full.goto(`${base}/index.html?lang=es&repo=o/b`);
    await full.waitForFunction(() => document.querySelector('#status')?.dataset.state === 'live' && document.querySelector('#repo-link')?.textContent === 'o/b', null, { timeout: T(15000) });
    await full.waitForSelector('#rehearse-btn:not([hidden])', { timeout: T(5000) });
    await full.click('#view-2d');
    await full.waitForSelector('#graph svg .node', { timeout: T(10000) });
    const real = await full.locator('#graph svg .node').count();
    let calls = 0;
    const count = (req) => req.url().startsWith('https://api.github.com/') && calls++;
    full.on('request', count);
    await full.click('#rehearse-btn');
    await full.waitForFunction(() => !document.querySelector('#practice').hidden && document.querySelector('.pr-goal')?.textContent.includes('o/b'), null, { timeout: T(10000) });
    await full.waitForSelector('#graph svg .node', { timeout: T(10000) });
    await full.fill('.pr-input', 'commit -m "ensayo <b>x</b>"');
    await full.press('.pr-input', 'Enter');
    await full.waitForFunction((n) => document.querySelectorAll('#graph svg .node').length > n, real, { timeout: T(10000) });
    if (await full.locator('.pr-log b').count()) throw new Error('la terminal interpretó HTML');
    if (await full.locator('.pr-make').isVisible()) throw new Error('el ensayo ofrece crear ejercicios');
    await full.click('#repo-tabs .rt:nth-child(1) .rt-main'); // vuelve al repo real: el ensayo se cierra
    await full.waitForFunction(() => document.querySelector('#practice').hidden && document.querySelector('#repo-link')?.textContent === 'o/b', null, { timeout: T(5000) });
    full.off('request', count);
    await full.waitForFunction((n) => document.querySelectorAll('#graph svg .node').length === n, real, { timeout: T(5000) }).catch(() => {
      throw new Error('el repo real cambió con el ensayo');
    });
    if (calls) throw new Error(`el ensayo hizo ${calls} consultas a la API`);
  });
  await step(
    full,
    'con 20 repos a la vez, la constelación tiene una galaxia por repo',
    async () => {
      const ten = Array.from({ length: 20 }, (_, i) => `repo=o/r${i}`).join('&'); // no existen: dan 404, da igual
      await full.evaluate(() => ['repos', 'repo'].forEach((k) => localStorage.removeItem('graphbranch:' + k))); // solo los 20 del enlace, sin los de los pasos de arriba
      await full.goto(`${base}/index.html?lang=es&${ten}`);
      await full.waitForSelector('#repo-tabs:not([hidden])', { timeout: T(10000) });
      const n = await full.locator('#repo-tabs .rt').count();
      if (n !== 20) throw new Error(`hay ${n} pestañas`);
      // la constelación: una galaxia por repo seguido, con nombre, sin tocarse, y Intro lleva a su pestaña
      await clickMas(full, '#constellation-btn');
      await full.waitForSelector('#constellation[open]', { timeout: T(3000) });
      const gx = await full.$$eval('#constellation .cs-gx', (bs) => bs.map((b) => ({ label: b.getAttribute('aria-label'), r: b.getBoundingClientRect().toJSON() })));
      if (gx.length !== 20) throw new Error(`la constelación tiene ${gx.length} galaxias`);
      if (gx.some((g) => !g.label || /undefined|NaN|constellation\./.test(g.label))) throw new Error('galaxia sin nombre o con texto sin resolver: ' + JSON.stringify(gx.map((g) => g.label)));
      // repos que no cargaron ningún commit (dan 404): su galaxia no dice cuánto hace de un commit que no hay
      if (gx.some((g) => /\bhace\b|\bahora\b/.test(g.label))) throw new Error('una galaxia sin commits dice cuánto hace: ' + JSON.stringify(gx.map((g) => g.label)));
      for (let i = 0; i < gx.length; i++)
        for (let j = i + 1; j < gx.length; j++) {
          const a = gx[i].r, b = gx[j].r;
          if (Math.hypot(a.x + a.width / 2 - b.x - b.width / 2, a.y + a.height / 2 - b.y - b.height / 2) < (a.width + b.width) / 2 - 1) throw new Error(`las galaxias ${i} y ${j} se superponen`);
        }
      if (!(await full.evaluate(() => document.activeElement?.classList.contains('cs-gx')))) throw new Error('el foco no entra a la constelación');
      // el orden: por nombre (alfabético) y por actividad, y lo anuncia en la región viva
      await full.selectOption('#constellation-order', 'name');
      const byName = await full.$$eval('#constellation .cs-gx', (bs) => bs.map((b) => b.dataset.key));
      if (byName.join() !== [...byName].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true })).join()) throw new Error('la constelación no se ordena por nombre: ' + byName);
      const said = await full.$eval('#constellation-status', (e) => e.textContent.trim());
      if (!said || /undefined|constellation\./.test(said)) throw new Error('el orden no se anuncia: ' + said);
      await full.selectOption('#constellation-order', 'activity');
      if ((await full.$$('#constellation .cs-gx')).length !== 20) throw new Error('al ordenar por actividad cambia el número de galaxias');
      await full.selectOption('#constellation-order', 'tabs');
      await full.focus('#constellation .cs-gx');
      await full.press('#constellation .cs-gx:focus', 'Tab');
      await full.keyboard.press('Enter');
      await full.waitForSelector('#constellation:not([open])', { state: 'attached', timeout: T(3000) });
      if (!(await full.locator('#repo-tabs .rt-main[aria-current="true"]').count())) throw new Error('Intro en una galaxia no abre su pestaña');
      // ?order=activity: la constelación abre ya ordenada por actividad, con el selector de acuerdo
      await full.goto(`${base}/index.html?lang=es&order=activity&repo=o/a`);
      await full.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'o/a', null, { timeout: T(10000) });
      await clickMas(full, '#constellation-btn');
      await full.waitForSelector('#constellation[open]', { timeout: T(3000) });
      if ((await full.$eval('#constellation-order', (s) => s.value)) !== 'activity') throw new Error('?order=activity no deja el selector en actividad');
      await full.click('#constellation-close');
      // ?order=prs: abre ordenada por PRs abiertos, con el selector de acuerdo
      await full.goto(`${base}/index.html?lang=es&order=prs&repo=o/a`);
      await full.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'o/a', null, { timeout: T(10000) });
      await clickMas(full, '#constellation-btn');
      await full.waitForSelector('#constellation[open]', { timeout: T(3000) });
      if ((await full.$eval('#constellation-order', (s) => s.value)) !== 'prs') throw new Error('?order=prs no deja el selector en PRs abiertos');
      await full.selectOption('#constellation-order', 'prs');
      const prsSaid = await full.$eval('#constellation-status', (e) => e.textContent.trim());
      if (!/PR/.test(prsSaid) || /undefined|constellation\./.test(prsSaid)) throw new Error('el orden por PRs no se anuncia: ' + prsSaid);
      await full.click('#constellation-close');
      // ?order=issues: abre ordenada por issues abiertos (los de la consulta del repo, menos sus PRs), con el anuncio traducido
      gh.repo('o/a').openItems = 1; // 1 issue
      gh.repo('o/b').openItems = 5; // 3 issues y sus 2 PRs abiertos
      gh.repo('o/c').openItems = 4; // 4 issues
      gh.repo('o/a').stars = 50; // y estrellas, en otro orden: o/a, o/c, o/b
      gh.repo('o/c').stars = 7;
      gh.repo('o/b').forks = 30; // y forks, en otro: o/b, o/a, o/c
      gh.repo('o/a').forks = 3;
      // en una página aparte: sus tres repos no se suman a las 20 pestañas guardadas que siguen usando los pasos de abajo
      const iss = await openPage({ viewport: { width: 1280, height: 800 } });
      await iss.unroute('https://api.github.com/**');
      await iss.route('https://api.github.com/**', gh.handle);
      try {
        await iss.goto(`${base}/index.html?lang=es&order=issues&repo=o/a&repo=o/b&repo=o/c`);
        await iss.waitForFunction(() => [...document.querySelectorAll('#repo-tabs .rt')].filter((t) => t.dataset.state === 'live').length === 3, null, { timeout: T(15000) });
        await clickMas(iss, '#constellation-btn');
        await iss.waitForSelector('#constellation[open]', { timeout: T(3000) });
        if ((await iss.$eval('#constellation-order', (s) => s.value)) !== 'issues') throw new Error('?order=issues no deja el selector en issues abiertos');
        const byIssues = await iss.$$eval('#constellation .cs-gx', (bs) => bs.map((b) => b.dataset.key).join(' '));
        if (byIssues !== 'o/c o/b o/a') throw new Error('la constelación no se ordena por issues abiertos (sin contar los PRs): ' + byIssues);
        await iss.selectOption('#constellation-order', 'issues');
        const issuesSaid = await iss.$eval('#constellation-status', (e) => e.textContent.trim());
        if (!/Issues abiertos/.test(issuesSaid) || /undefined|constellation\./.test(issuesSaid)) throw new Error('el orden por issues no se anuncia: ' + issuesSaid);
        // por estrellas: el total de la misma consulta del repo, sin otra
        await iss.selectOption('#constellation-order', 'stars');
        const byStars = await iss.$$eval('#constellation .cs-gx', (bs) => bs.map((b) => b.dataset.key).join(' '));
        if (byStars !== 'o/a o/c o/b') throw new Error('la constelación no se ordena por estrellas: ' + byStars);
        const starsSaid = await iss.$eval('#constellation-status', (e) => e.textContent.trim());
        if (!/Estrellas/.test(starsSaid) || /undefined|constellation\./.test(starsSaid)) throw new Error('el orden por estrellas no se anuncia: ' + starsSaid);
        // por forks: también el total de la misma consulta del repo
        await iss.selectOption('#constellation-order', 'forks');
        const byForks = await iss.$$eval('#constellation .cs-gx', (bs) => bs.map((b) => b.dataset.key).join(' '));
        if (byForks !== 'o/b o/a o/c') throw new Error('la constelación no se ordena por forks: ' + byForks);
        const forksSaid = await iss.$eval('#constellation-status', (e) => e.textContent.trim());
        if (!/Forks/.test(forksSaid) || /undefined|constellation\./.test(forksSaid)) throw new Error('el orden por forks no se anuncia: ' + forksSaid);
        await iss.click('#constellation-close');
        // ?order=forks: abre ya ordenada por forks, con el selector de acuerdo
        await iss.goto(`${base}/index.html?lang=es&order=forks&repo=o/a&repo=o/b&repo=o/c`);
        await iss.waitForFunction(() => [...document.querySelectorAll('#repo-tabs .rt')].filter((t) => t.dataset.state === 'live').length === 3, null, { timeout: T(15000) });
        await clickMas(iss, '#constellation-btn');
        await iss.waitForSelector('#constellation[open]', { timeout: T(3000) });
        if ((await iss.$eval('#constellation-order', (s) => s.value)) !== 'forks') throw new Error('?order=forks no deja el selector en forks');
        const openForks = await iss.$$eval('#constellation .cs-gx', (bs) => bs.map((b) => b.dataset.key).join(' '));
        if (openForks !== 'o/b o/a o/c') throw new Error('?order=forks no abre la constelación ordenada por forks: ' + openForks);
        await iss.click('#constellation-close');
        // ?order=recent: el commit más reciente ya cargado primero, sin consultas nuevas (repos y página aparte, sin las pestañas de arriba)
        for (const r of ['rec/dos', 'rec/uno', 'rec/tres']) gh.repo(r); // en ese orden: sus commits, del más viejo al más nuevo
        gh.push('rec/uno', 'main', 'lo más nuevo');
        const rec = await openPage({ viewport: { width: 1280, height: 800 } });
        try {
          await rec.unroute('https://api.github.com/**');
          await rec.route('https://api.github.com/**', gh.handle);
          await rec.goto(`${base}/index.html?lang=es&order=recent&repo=rec/tres&repo=rec/dos&repo=rec/uno`);
          await rec.waitForFunction(() => { const t = [...document.querySelectorAll('#repo-tabs .rt')]; return t.length === 3 && t.every((x) => x.dataset.state === 'live'); }, null, { timeout: T(15000) });
          await clickMas(rec, '#constellation-btn');
          await rec.waitForSelector('#constellation[open]', { timeout: T(3000) });
          if ((await rec.$eval('#constellation-order', (s) => s.value)) !== 'recent') throw new Error('?order=recent no deja el selector en último commit');
          const byRecent = await rec.$$eval('#constellation .cs-gx', (bs) => bs.map((b) => b.dataset.key).join(' '));
          if (byRecent !== 'rec/uno rec/tres rec/dos') throw new Error('?order=recent no abre la constelación con el commit más reciente primero: ' + byRecent);
          // cada galaxia dice cuánto hace de su commit más reciente ya cargado, en su nombre accesible y en su globo
          const when = await rec.$$eval('#constellation .cs-gx', (bs) => bs.map((b) => [b.getAttribute('aria-label'), b.title]));
          for (const [label, title] of when)
            if (!/, (ahora|hace \d+ (s|min))(,|$)/.test(label) || !/ · (ahora|hace \d+ (s|min))$/.test(title)) throw new Error('la galaxia no dice cuánto hace de su último commit: ' + JSON.stringify(when));
          await rec.selectOption('#constellation-order', 'tabs');
          await rec.selectOption('#constellation-order', 'recent');
          const recentSaid = await rec.$eval('#constellation-status', (e) => e.textContent.trim());
          if (!/Último commit/.test(recentSaid) || /undefined|constellation\./.test(recentSaid)) throw new Error('el orden por último commit no se anuncia: ' + recentSaid);
          // ?order=release (ítem 303): dos lleva un commit desde su tag, tres está al día y uno no tiene tags
          await rec.route(/\/repos\/rec\/(dos|tres)\/tags/, (r) => {
            const R = gh.repo(r.request().url().match(/rec\/\w+/)[0]);
            const tip = R.branches.get('main');
            const sha = /dos/.test(r.request().url()) ? R.commits.get(tip).parents[0].sha : tip;
            return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify([{ name: 'v1.0.0', commit: { sha } }]) });
          });
          gh.repo('rec/uno').private = true; // para el .opml (ítem 316)
          await rec.goto(`${base}/index.html?lang=es&order=release&repo=rec/uno&repo=rec/tres&repo=rec/dos`);
          await rec.waitForFunction(() => { const t = [...document.querySelectorAll('#repo-tabs .rt')]; return t.length === 3 && t.every((x) => x.dataset.state === 'live'); }, null, { timeout: T(15000) });
          await clickMas(rec, '#constellation-btn');
          await rec.waitForSelector('#constellation[open]', { timeout: T(3000) });
          const porPublicar = await rec.$$eval('#constellation .cs-gx', (bs) => bs.map((b) => [b.dataset.key, b.title]));
          if (porPublicar.map(([k]) => k).join(' ') !== 'rec/dos rec/tres rec/uno' || !/ · 1 commit en main desde v1\.0\.0 \(/.test(porPublicar[0][1]) || porPublicar.slice(1).some(([, title]) => /desde/.test(title))) throw new Error('?order=release: ' + JSON.stringify(porPublicar));
          await rec.selectOption('#constellation-order', 'release');
          const releaseSaid = await rec.$eval('#constellation-status', (e) => e.textContent.trim());
          if (releaseSaid !== 'Ordenadas por Lo que falta publicar') throw new Error('el orden por lo que falta publicar no se anuncia: ' + releaseSaid);
          // los repos en un .csv (ítem 306), en el orden que se ve y sin otra consulta
          let consultas = 0;
          const contar = () => consultas++;
          rec.on('request', contar);
          const [bajada] = await Promise.all([rec.waitForEvent('download', { timeout: T(5000) }), rec.click('#constellation-csv')]);
          rec.off('request', contar);
          const filas = readFileSync(await bajada.path(), 'utf8').split('\r\n');
          if (!/^graphbranch-repos-.*\.csv$/.test(bajada.suggestedFilename()) || filas.length !== 5 || !filas[0].startsWith('\ufeffrepository,url,') || filas.slice(1, 4).map((f) => f.split(',')[0]).join(' ') !== 'rec/dos rec/tres rec/uno' || !/,v1\.0\.0,1,no,$/.test(filas[1]) || !/,v1\.0\.0,0,no,$/.test(filas[2]) || !/,,,,$/.test(filas[3])) throw new Error('el .csv de los repos: ' + JSON.stringify([bajada.suggestedFilename(), filas]));
          const guardados = await rec.$eval('#constellation-csv-out', (e) => e.textContent.replace(/[\u2068\u2069]/g, ''));
          if (!/^Repos guardados \(3\): graphbranch-repos-.*\.csv$/.test(guardados) || consultas) throw new Error(`al guardar los repos dice «${guardados}», con ${consultas} consulta(s)`);
          // sus releases para un lector de noticias (ítem 316): una fuente por repo público, y dice cuántos quedaron afuera
          const [opml] = await Promise.all([rec.waitForEvent('download', { timeout: T(5000) }), rec.click('#constellation-opml')]);
          const fuentes = readFileSync(await opml.path(), 'utf8').match(/xmlUrl="[^"]+"/g) || [];
          if (!/^graphbranch-releases-.*\.opml$/.test(opml.suggestedFilename()) || fuentes.sort().join(' ') !== ['dos', 'tres'].map((r) => `xmlUrl="https://github.com/rec/${r}/releases.atom"`).join(' ')) throw new Error(`el .opml «${opml.suggestedFilename()}» trae ${fuentes.join(' ')}`);
          const afuera = await rec.$eval('#constellation-csv-out', (e) => e.textContent.replace(/[\u2068\u2069]/g, ''));
          if (!/^Repos guardados \(2\): \S+\.opml Quedaron afuera 1: privados/.test(afuera)) throw new Error(`al guardar el .opml dice «${afuera}»`);
          gh.repo('rec/uno').private = false;
        } finally {
          await rec.context().close();
        }
        // una galaxia quieta (su commit más reciente cargado tiene más de 30 días) lo dice en su nombre y su globo; la reciente no
        const old = Date.now() - 45 * 864e5;
        for (const c of gh.repo('rec/viejo').commits.values()) c.commit.author.date = c.commit.committer.date = new Date(old).toISOString();
        const qui = await openPage({ viewport: { width: 1280, height: 800 } });
        try {
          await qui.unroute('https://api.github.com/**');
          await qui.route('https://api.github.com/**', gh.handle);
          await qui.goto(`${base}/index.html?lang=es&repo=rec/viejo&repo=rec/uno`);
          await qui.waitForFunction(() => { const t = [...document.querySelectorAll('#repo-tabs .rt')]; return t.length === 2 && t.every((x) => x.dataset.state === 'live'); }, null, { timeout: T(15000) });
          await clickMas(qui, '#constellation-btn');
          await qui.waitForSelector('#constellation[open]', { timeout: T(3000) });
          const quiet = await qui.$$eval('#constellation .cs-gx', (bs) => Object.fromEntries(bs.map((b) => [b.dataset.key, { label: b.getAttribute('aria-label'), title: b.title, quiet: b.dataset.quiet === 'true' }])));
          if (!/sin actividad hace más de 30 días/.test(quiet['rec/viejo'].label) || !/sin actividad hace más de 30 días/.test(quiet['rec/viejo'].title) || !quiet['rec/viejo'].quiet) throw new Error('la galaxia quieta no lo dice: ' + JSON.stringify(quiet['rec/viejo']));
          if (/sin actividad/.test(quiet['rec/uno'].label) || quiet['rec/uno'].quiet) throw new Error('la galaxia reciente dice que está quieta: ' + JSON.stringify(quiet['rec/uno']));
        } finally {
          await qui.context().close();
        }
      } finally {
        for (const r of ['o/a', 'o/b', 'o/c']) Object.assign(gh.repo(r), { openItems: 0, stars: 0, forks: 0 });
        await iss.context().close();
      }
      // ?order=new: abre ordenada por ramas nuevas de la semana, con el selector de acuerdo y el anuncio traducido
      await full.goto(`${base}/index.html?lang=es&order=new&repo=o/a`);
      await full.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'o/a', null, { timeout: T(10000) });
      await clickMas(full, '#constellation-btn');
      await full.waitForSelector('#constellation[open]', { timeout: T(3000) });
      if ((await full.$eval('#constellation-order', (s) => s.value)) !== 'new') throw new Error('?order=new no deja el selector en ramas nuevas');
      await full.selectOption('#constellation-order', 'new');
      const newSaid = await full.$eval('#constellation-status', (e) => e.textContent.trim());
      if (!/Ramas nuevas/.test(newSaid) || /undefined|constellation\./.test(newSaid)) throw new Error('el orden por ramas nuevas no se anuncia: ' + newSaid);
      await full.click('#constellation-close');
      // ?order=name: abre ordenada por nombre
      await full.goto(`${base}/index.html?lang=es&order=name&repo=o/a`);
      await full.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'o/a', null, { timeout: T(10000) });
      await clickMas(full, '#constellation-btn');
      await full.waitForSelector('#constellation[open]', { timeout: T(3000) });
      if ((await full.$eval('#constellation-order', (s) => s.value)) !== 'name') throw new Error('?order=name no deja el selector en nombre');
      await full.click('#constellation-close');
      // ?constellation=r1: solo las galaxias cuyo nombre contiene el texto, y lo anuncia
      await full.goto(`${base}/index.html?lang=es&constellation=R1&repo=o/a`);
      await full.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'o/a', null, { timeout: T(10000) });
      await clickMas(full, '#constellation-btn');
      await full.waitForSelector('#constellation[open]', { timeout: T(3000) });
      const filtered = await full.$$eval('#constellation .cs-gx', (b) => b.map((x) => x.dataset.key));
      if (!filtered.length || filtered.some((k) => !/r1/i.test(k)) || filtered.length >= 20) throw new Error('?constellation=R1 no filtra por nombre: ' + filtered);
      const filteredSaid = await full.$eval('#constellation-status', (e) => e.textContent.trim());
      if (!filteredSaid.includes('R1') || /undefined|constellation\./.test(filteredSaid)) throw new Error('el filtro no se anuncia: ' + filteredSaid);
      await full.click('#constellation-close');
      // ?recent=30: los commits del mock son de hace una hora o de ahora, así que siguen (mientras cargan, hasta los 21; con tantas pestañas escalonadas las que ya dieron 404 salen antes de que arranque la última, así que basta con que quede alguna); con ?recent=0.000001 (unos 86 ms) ya no queda ninguno
      for (const [days, want] of [['30', 21], ['0.000001', 0]]) {
        await full.goto(`${base}/index.html?lang=es&recent=${days}&repo=o/a`);
        await full.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'o/a', null, { timeout: T(10000) });
        await full.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt-main').length === 21, null, { timeout: T(10000) });
        // las pestañas que aún cargan no tienen commits y no se descartan: se reabre la constelación hasta que todas hayan cargado
        let n = -1;
        let said = '';
        const ok = () => (want ? n > 0 : n === 0);
        for (let tries = 0; tries < 60 && !ok(); tries++) {
          if (tries) await full.waitForTimeout(500);
          await clickMas(full, '#constellation-btn');
          await full.waitForSelector('#constellation[open]', { timeout: T(3000) });
          n = (await full.$$('#constellation .cs-gx')).length;
          said = await full.$eval('#constellation-status', (e) => e.textContent.trim());
          if (!ok()) await full.click('#constellation-close');
        }
        if (!ok()) throw new Error(`?recent=${days}: ${n} galaxias, se esperaban ${want ? 'alguna' : 'ninguna'}`);
        if (!want && (!said || /undefined|constellation\./.test(said))) throw new Error('?recent no se anuncia: ' + said);
        await full.click('#constellation-close');
      }
      // un enlace a otro repo, con 20 ya seguidos: entra el del enlace y no sale ninguno
      await full.goto(`${base}/index.html?lang=es&repo=o/a`);
      await full.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'o/a', null, { timeout: T(10000) });
      const names = await full.locator('#repo-tabs .rt-name').allTextContents();
      if (names.length !== 21 || names.at(-1) !== 'o/a' || !names.includes('o/r19')) throw new Error(`pestañas tras el enlace: ${names.join(' ')}`);
    },
    { allow: /status of 404/ },
  );
  await step(
    full,
    'se siguen hasta 100 repos a la vez: el 101 dice por qué no entra, y con un enlace entra y sale el último guardado',
    async () => {
      const cien = JSON.stringify(Array.from({ length: 100 }, (_, i) => `o/r${i}`)); // no existen: dan 404, da igual
      await full.evaluate((v) => localStorage.setItem('graphbranch:repos', v), cien);
      await full.goto(`${base}/index.html?lang=es`);
      await full.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length === 100, null, { timeout: T(10000) });
      await full.fill('#repo-input', 'o/a');
      await full.press('#repo-input', 'Enter');
      const why = await full.$eval('#repo-input', (i) => i.validationMessage);
      const n = await full.locator('#repo-tabs .rt').count();
      if (n !== 100) throw new Error(`hay ${n} pestañas`);
      if (!why) throw new Error('no dice por qué no se suma el repo 101');
      await full.goto(`${base}/index.html?lang=es&repo=o/a`);
      await full.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'o/a', null, { timeout: T(10000) });
      const names = await full.locator('#repo-tabs .rt-name').allTextContents();
      if (names.length !== 100 || names.at(-1) !== 'o/a' || names.includes('o/r99')) throw new Error(`pestañas tras el enlace: ${names.join(' ')}`);
    },
    { allow: /status of 404/ },
  );
  await full.context().close();

  const phonePage = await openPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await phonePage.unroute('https://api.github.com/**');
  await phonePage.route('https://api.github.com/**', gh.handle);
  await step(phonePage, 'en el celular, tres pestañas no desbordan la página', async () => {
    await phonePage.goto(`${base}/index.html?lang=de&repo=o/a&repo=o/b&repo=o/c`);
    await loaded(phonePage);
    await phonePage.waitForSelector('#repo-tabs:not([hidden])', { timeout: T(5000) });
    const over = await noOverflow(phonePage);
    if (over > 1) throw new Error(`la página es ${over}px más ancha que la pantalla`);
  });
  await phonePage.context().close();
  // la demo de quien llega por primera vez (sin las pestañas guardadas del paso de arriba): el caso del estudio de UX
  const firstPhone = await openPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await step(firstPhone, 'en el celular, el grafo empieza en la primera pantalla y ocupa la mitad: cifras en chips, nivel y misión en Trofeos', async () => {
    await firstPhone.goto(`${base}/index.html?lang=es`);
    await loaded(firstPhone);
    const m = await firstPhone.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      const sub = document.querySelector('.stat-sub:not(:empty)');
      return {
        stage: r('.graph-stage'),
        stats: r('.stats').height,
        strip: !!document.querySelector('#game-strip')?.checkVisibility(),
        sub: sub ? { texto: sub.textContent.trim(), ancho: sub.getBoundingClientRect().width } : null,
        alto: innerHeight,
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    if (m.stage.top > m.alto * 0.75) throw new Error(`el grafo empieza en y=${Math.round(m.stage.top)} de ${m.alto}`);
    if (m.stage.height < m.alto * 0.5) throw new Error(`el grafo mide ${Math.round(m.stage.height)} px de alto, menos de la mitad de ${m.alto}`);
    if (m.stats > 110) throw new Error(`las cifras del resumen ocupan ${Math.round(m.stats)} px de alto`);
    if (m.strip) throw new Error('el nivel y la misión del día siguen sobre el grafo');
    if (m.sub && m.sub.ancho > 1) throw new Error('el detalle de las cifras sigue a la vista');
    if (m.over > 1) throw new Error(`la página es ${m.over}px más ancha que la pantalla`);
  });
  await firstPhone.context().close();
}

if (seccion('Una organización o un usuario entero'))
{
  const gh = fakeGitHub();
  gh.org('acme');
  for (const r of ['acme/viejo', 'acme/api', 'acme/web']) gh.repo(r);
  gh.repo('acme/copia', { fork: true });
  gh.repo('acme/museo', { archived: true });
  gh.push('acme/api', 'main', 'lo último de acme'); // el de push más reciente: api, web, viejo
  gh.repo('ana/notas');
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await page.unroute('https://api.github.com/**');
  await page.route('https://api.github.com/**', gh.handle);
  await page.addInitScript(quickCycles);
  // la renovación de las organizaciones seguidas, que es de 30 minutos, aquí cada 1,5 s
  await page.addInitScript(() => {
    const real = window.setInterval;
    window.setInterval = (fn, ms, ...a) => real(fn, ms === 30 * 60 * 1000 || ms === 5 * 60 * 1000 ? 1500 : ms, ...a);
    const realTimeout = window.setTimeout; // y los eventos de la organización, que empiezan a los 15 s
    window.setTimeout = (fn, ms, ...a) => realTimeout(fn, ms === 15000 ? 500 : ms, ...a);
  });
  const names = async () => (await repoTabs(page)).map((t) => `${t.name}${t.on ? '*' : ''}`).join(' ');

  await step(page, 'org:acme sigue sus repos de push más reciente, sin forks ni archivados, y muestra el último', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    await page.fill('#repo-input', 'org:acme');
    await page.press('#repo-input', 'Enter');
    await page.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length === 3, null, { timeout: T(15000) });
    if ((await names()) !== 'acme/api* acme/web acme/viejo') throw new Error(`pestañas: ${await names()}`);
    const toast = await page.waitForSelector('#toasts .toast:has-text("Ahora sigues los repositorios más activos de acme")', { timeout: T(5000) });
    const detail = await toast.$eval('.toast-detail', (d) => d.textContent);
    if (detail !== 'api, web, viejo') throw new Error(`el aviso dice ${detail}`);
    const lists = gh.calls.filter((c) => /^\/(orgs|users)\/[^/]+\/repos$/.test(c));
    if (!lists.length || lists.some((c) => c !== '/orgs/acme/repos')) throw new Error(`consultas de la lista: ${lists.join(', ')}`); // las renovaciones piden la misma, una por organización
    const saved = await page.evaluate(() => localStorage.getItem('graphbranch:repos'));
    if (saved !== '["acme/api","acme/web","acme/viejo"]') throw new Error(`se guardó ${saved}`);
  });

  await step(page, 'la salud se rehace al llegar las líneas por semana y el foco sigue donde estaba', async () => {
    // GitHub tarda en responder /stats/code_frequency: se retiene hasta que el foco ya está dentro del panel
    let release;
    const held = new Promise((r) => (release = r));
    const pattern = 'https://api.github.com/repos/acme/api/stats/code_frequency';
    await page.route(pattern, async (r) => {
      await held;
      await gh.handle(r);
    });
    try {
      await clickMas(page, '#health-btn');
      await page.waitForSelector('#health[open] #digest-org-md', { timeout: T(5000) });
      await page.focus('#digest-org-md');
      await page.evaluate(() => document.querySelector('#health-body .hl-sec').setAttribute('data-viejo', '')); // desaparece al rehacerse
      release();
      await page.waitForFunction(() => !document.querySelector('#health-body [data-viejo]'), null, { timeout: T(8000) });
      const at = await page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
      if (at !== 'digest-org-md') throw new Error(`al rehacerse el panel el foco cayó en ${at}`);
    } finally {
      release();
      await page.unroute(pattern);
    }
    await page.keyboard.press('Escape');
    await page.waitForSelector('#health:not([open])', { state: 'attached', timeout: T(3000) });
  });

  await step(page, 'qué hizo cada quien desde el último día hábil, en el repo o en todos, para pegar en la reunión (ítem 309)', async () => {
    await clickMas(page, '#health-btn');
    await page.waitForSelector('#health[open] #standup-md', { timeout: T(5000) });
    const read = () => page.evaluate(() => ({ md: document.querySelector('#standup-md').textContent, foco: document.activeElement?.id, h3: document.querySelector('#hl-standup h3').textContent }));
    const uno = await read();
    if (!uno.md.startsWith(`# ${uno.h3} · `) || !/\n## [^\n]+\n\n- /.test(uno.md) || /undefined|NaN|standup\./.test(uno.md)) throw new Error('reunión diaria de un repo: ' + JSON.stringify(uno.md.slice(0, 400)));
    await page.selectOption('#standup-repos', 'all');
    const todos = await read();
    if (todos.foco !== 'standup-repos' || !/\n- acme\/(api|web|viejo): \[/.test(todos.md)) throw new Error('reunión diaria de todos los repos: ' + JSON.stringify([todos.foco, todos.md.slice(0, 400)]));
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: T(5000) }), page.click('#standup-save')]);
    if (!/^graphbranch-repos-dia-habil-.*\.md$/.test(dl.suggestedFilename()) || readFileSync(await dl.path(), 'utf8') !== todos.md) throw new Error('archivo de la reunión diaria: ' + dl.suggestedFilename());
    await page.selectOption('#standup-repos', 'one');
    if ((await read()).md !== uno.md) throw new Error('al volver a un solo repo el texto cambió');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#health:not([open])', { state: 'attached', timeout: T(3000) });
  });

  await step(page, 'el resumen de la semana de la organización junta sus repos abiertos', async () => {
    await clickMas(page, '#health-btn');
    await page.waitForSelector('#digest-org-md', { timeout: T(5000) });
    const md = await page.$eval('#digest-org-md', (e) => e.textContent);
    if (!/^# .*acme/.test(md) || !/## acme\/(api|web|viejo)/.test(md)) throw new Error('resumen de la organización sin sus repos: ' + JSON.stringify(md.slice(0, 400)));
    if (/undefined|NaN|digest\./.test(md)) throw new Error('texto sin resolver en el resumen de la organización: ' + md.slice(0, 120));
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: T(5000) }), page.click('#digest-org-save')]);
    if (!/^graphbranch-acme-semana-.*\.md$/.test(dl.suggestedFilename())) throw new Error('nombre del resumen de la organización: ' + dl.suggestedFilename());
    const [orgPng] = await Promise.all([page.waitForEvent('download', { timeout: T(5000) }), page.click('#digest-org-png')]);
    if (!/^graphbranch-acme-semana-.*\.png$/.test(orgPng.suggestedFilename())) throw new Error('nombre de la imagen de la organización: ' + orgPng.suggestedFilename());
    const orgPngPath = await orgPng.path();
    const orgHead = orgPngPath ? readFileSync(orgPngPath).subarray(0, 8).toString('hex') : '';
    if (orgHead !== '89504e470d0a1a0a') throw new Error('la imagen de la organización no es un PNG: ' + orgHead);
    await page.keyboard.press('Escape');
  });

  await step(page, 'los eventos de la organización llegan al panel, solo los de repos sin pestaña, con una consulta', async () => {
    gh.orgEvent({ type: 'WatchEvent', repo: { name: 'acme/lejano' } }); // sin pestaña: se muestra
    gh.orgEvent({ type: 'WatchEvent', repo: { name: 'acme/api' } }); // con pestaña: ya lo trae la suya
    await page.waitForFunction(() => [...document.querySelectorAll('#feed .act')].some((a) => a.textContent.includes('acme/lejano')), null, { timeout: T(15000) });
    const n = await page.$$eval('#feed .act', (els) => els.filter((a) => a.textContent.includes('acme/lejano')).length);
    if (n !== 1) throw new Error(`el evento sin pestaña salió ${n} veces`);
    const polls = gh.calls.filter((c) => c === '/orgs/acme/events').length;
    if (!polls) throw new Error('nunca se pidieron los eventos de la organización');
  });

  await step(page, 'la organización queda seguida: un repo nuevo suyo se suma solo y uno cerrado no vuelve', async () => {
    const owners = await page.evaluate(() => localStorage.getItem('graphbranch:owners'));
    if (owners !== '{"acme":["api","web","viejo"]}') throw new Error(`se guardó ${owners}`);
    // el usuario cierra uno; otro repo nace en la organización
    await page.locator('.rt', { hasText: 'acme/viejo' }).locator('.rt-close').click();
    gh.repo('acme/nuevo');
    gh.push('acme/nuevo', 'main', 'recién nacido');
    await page.waitForFunction(() => [...document.querySelectorAll('#repo-tabs .rt-name')].some((n) => n.textContent === 'acme/nuevo'), null, { timeout: T(15000) });
    const toast = await page.waitForSelector('#toasts .toast:has-text("acme"):has(.toast-detail:text-is("nuevo"))', { timeout: T(5000) });
    if (!toast) throw new Error('sin aviso del repo nuevo');
    await page.waitForTimeout(4000); // dos renovaciones más: el cerrado no regresa
    if ((await names()).includes('acme/viejo')) throw new Error(`volvió el cerrado: ${await names()}`);
  });

  await step(page, 'la constelación dibuja tenue el repo de la organización sin pestaña, con su último push y sin consultarlo, y elegirlo lo abre', async () => {
    const viejo = () => gh.calls.filter((c) => c.startsWith('/repos/acme/viejo')).length;
    const before = viejo();
    await clickMas(page, '#constellation-btn');
    await page.waitForSelector('#constellation[open] .cs-gx[data-state="ghost"]', { timeout: T(3000) });
    const gx = await page.$$eval('#constellation .cs-gx', (bs) => bs.map((b) => ({ key: b.dataset.key, ghost: b.dataset.state === 'ghost', label: b.getAttribute('aria-label') })));
    const ghosts = gx.filter((g) => g.ghost);
    // la lista de acme trae api, web, nuevo y viejo (sin el fork ni el archivado): solo viejo no tiene pestaña
    if (ghosts.map((g) => g.key).join() !== 'acme/viejo') throw new Error('galaxias tenues: ' + JSON.stringify(gx));
    if (gx.filter((g) => !g.ghost).map((g) => g.key).sort().join() !== 'acme/api,acme/nuevo,acme/web') throw new Error('galaxias de las pestañas: ' + JSON.stringify(gx));
    if (!/^acme\/viejo, último push hace .+, sin pestaña: elígela para abrirla$/.test(ghosts[0].label)) throw new Error('la galaxia tenue dice: ' + ghosts[0].label);
    await page.waitForTimeout(1600); // una renovación de la lista de por medio: dibujarla no consulta el repo
    if (viejo() !== before) throw new Error('la galaxia tenue consultó su repo: ' + gh.calls.filter((c) => c.startsWith('/repos/acme/viejo')).slice(before).join(', '));
    await page.focus('#constellation .cs-gx[data-state="ghost"]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#constellation:not([open])', { state: 'attached', timeout: T(3000) });
    await page.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'acme/viejo', null, { timeout: T(10000) });
    if (!(await names()).includes('acme/viejo*')) throw new Error(`elegir la galaxia tenue no abrió su pestaña: ${await names()}`);
    if (viejo() === before) throw new Error('la pestaña abierta no cargó su repo');
    // se cierra otra vez: los pasos que siguen cuentan las pestañas de acme sin ella
    await page.locator('.rt', { hasText: 'acme/viejo' }).locator('.rt-close').click();
    await page.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length === 3, null, { timeout: T(5000) });
  });

  await step(page, 'una organización con más páginas de repos: el botón de la constelación trae la siguiente con una consulta y sus repos no se abren solos (ítem 221)', async () => {
    const pages = () => gh.calls.filter((c) => c === '/orgs/acme/repos').length;
    const urls = [];
    const note = (r) => { if (r.url().includes('/orgs/acme/repos')) urls.push(new URL(r.url()).searchParams.get('page')); };
    page.on('request', note);
    gh.repo('acme/hondo');
    gh.repo('acme/hondo').pushed = -1; // el de push más viejo: nunca estuvo en la primera página
    gh.orgPage([...gh.repos().keys()].filter((k) => k.startsWith('acme/')).length - 1);
    const n = pages();
    for (let i = 0; pages() < n + 2 && i < 100; i++) await page.waitForTimeout(100); // la lista se renovó con las dos páginas
    await clickMas(page, '#constellation-btn');
    const more = page.locator('#constellation-more button');
    await more.waitFor({ timeout: T(3000) });
    if ((await more.innerText()).replace(/[\u2068\u2069]/g, '') !== 'Traer más repositorios de acme') throw new Error('el botón dice: ' + (await more.innerText()));
    if (await page.$('#constellation .cs-gx[data-key="acme/hondo"]')) throw new Error('hondo salió sin pedir su página');
    if (urls.some(Boolean)) throw new Error('se pidió otra página sola: ' + urls);
    await more.focus();
    await page.keyboard.press('Enter');
    await page.waitForSelector('#constellation .cs-gx[data-key="acme/hondo"][data-state="ghost"]', { timeout: T(5000) });
    if (urls.filter(Boolean).join() !== '2') throw new Error('páginas pedidas: ' + JSON.stringify(urls));
    const said = (await page.$eval('#constellation-more-out', (e) => e.textContent)).replace(/[\u2068\u2069]/g, '');
    if (said !== 'Repositorios sumados de acme: 1') throw new Error('el aviso dice: ' + said);
    const after = await page.evaluate(() => ({ hidden: document.querySelector('#constellation-more').hidden, foco: document.activeElement?.dataset.key }));
    if (!after.hidden || after.foco !== 'acme/hondo') throw new Error('sin más páginas: ' + JSON.stringify(after));
    if (gh.calls.some((c) => c.startsWith('/repos/acme/hondo'))) throw new Error('la galaxia tenue consultó su repo');
    await page.keyboard.press('Escape');
    gh.push('acme/hondo', 'main', 'vuelve a la primera página'); // la renovación lo ve arriba, y ya se había visto
    const m = pages();
    for (let i = 0; pages() < m + 2 && i < 100; i++) await page.waitForTimeout(100);
    await page.waitForTimeout(300);
    if ((await names()).includes('acme/hondo')) throw new Error(`la renovación abrió un repo de la segunda página: ${await names()}`);
    page.off('request', note);
    gh.repos().delete('acme/hondo'); // los pasos que siguen cuentan los repos de acme sin él
    gh.orgPage(100);
  });

  await step(page, 'al cerrar el último repo de la organización deja de seguirse', async () => {
    // con otro repo de por medio: con una sola pestaña la barra se esconde
    await page.fill('#repo-input', 'ana/notas');
    await page.press('#repo-input', 'Enter');
    await page.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length === 4, null, { timeout: T(15000) });
    // la lista de acme tarda más que el intervalo de renovación: al cerrar siempre hay una renovación en vuelo,
    // y al volver no puede guardar de nuevo la organización ni reabrir sus repos (fallaba a veces, por esa carrera)
    const slow = async (route) => { await new Promise((r) => setTimeout(r, 2000)); return gh.handle(route); };
    await page.route('https://api.github.com/orgs/acme/repos**', slow);
    try {
      await page.waitForTimeout(2000);
      for (const n of ['acme/api', 'acme/web', 'acme/nuevo']) await page.locator('.rt', { hasText: n }).locator('.rt-close').click();
      await page.waitForTimeout(3000); // la renovación en vuelo termina
    } finally {
      await page.unroute('https://api.github.com/orgs/acme/repos**', slow);
    }
    const owners = await page.evaluate(() => localStorage.getItem('graphbranch:owners'));
    if (owners !== null) throw new Error(`sigue guardada: ${owners}`);
    const left = await names();
    if (left !== 'ana/notas*') throw new Error(`volvieron repos de la organización dejada: ${left}`);
    await page.fill('#repo-input', 'org:acme');
    await page.press('#repo-input', 'Enter');
    await page.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length === 5, null, { timeout: T(15000) });
  });

  await step(page, 'una organización o un usuario que no existe lo dice en el campo', async () => {
    await page.fill('#repo-input', '@nadie');
    await page.press('#repo-input', 'Enter');
    await page.waitForFunction(() => document.querySelector('#repo-input').validationMessage.includes('nadie'), null, { timeout: T(10000) });
    const msg = await page.$eval('#repo-input', (i) => i.validationMessage);
    if (msg !== 'No se encontró en GitHub una organización o un usuario llamado nadie.') throw new Error(`el campo dice ${msg}`);
    if ((await repoTabs(page)).length !== 5) throw new Error('cambiaron las pestañas');
  }, { allow: /404/ });

  await step(page, 'con ?repo=@ana en la URL se siguen los repos de ese usuario', async () => {
    await page.evaluate(() => localStorage.clear());
    await page.goto(`${base}/index.html?lang=es&repo=@ana`);
    await page.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'ana/notas', null, { timeout: T(15000) });
    const saved = await page.evaluate(() => localStorage.getItem('graphbranch:repos'));
    if (saved !== '["ana/notas"]') throw new Error(`se guardó ${saved}`);
  }, { allow: /404/ });

  await step(page, 'compartir hacia la PWA: el enlace dentro del texto abre ese repo y sale de la dirección', async () => {
    await page.evaluate(() => localStorage.clear());
    const text = encodeURIComponent('Mira este PR: https://github.com/ana/notas/pull/1.');
    await page.goto(`${base}/index.html?lang=es&shared_title=Notas&shared_text=${text}`);
    await page.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'ana/notas', null, { timeout: T(15000) });
    await page.waitForFunction(() => new URLSearchParams(location.search).get('repo') === 'ana/notas', null, { timeout: T(5000) });
    const left = await page.evaluate(() => [...new URLSearchParams(location.search).keys()].filter((k) => k.startsWith('shared_')));
    if (left.length) throw new Error(`la dirección sigue con ${left}`);
  }, { allow: /404/ });
  await page.context().close();
}

/* «Mis repos»: con un token de GitHub se sigue todo lo que ve el token, los repos de su usuario (también los privados, con
   /user/repos) y los de cada organización a la que pertenece (de /user/orgs y de los repos en que es miembro), cada dueño
   seguido como con org:nombre. Va solo: al guardar un token nuevo, al abrir la app si este navegador no lo importó y, en
   cada renovación, con las organizaciones nuevas del token. El botón lo vuelve a pedir a mano. Sin token no está. */
if (seccion('Mis repos'))
{
  const gh = fakeGitHub();
  gh.org('acme');
  gh.org('quieta');
  gh.me('ana');
  // del push más viejo al más nuevo: quieta/unico, ana/viejo, acme/web, (el fork), ana/privado, acme/api, ana/notas
  for (const [full, more] of [['quieta/unico'], ['ana/viejo'], ['acme/web'], ['acme/copia', { fork: true }], ['ana/privado', { private: true }], ['acme/api'], ['ana/notas']]) gh.repo(full, more);
  /** Una página con la API simulada y la renovación de las organizaciones (30 minutos) cada 1,5 s. */
  const mineOpen = async (token = null) => {
    const p = await openPage({ viewport: { width: 1280, height: 800 } });
    await p.unroute('https://api.github.com/**');
    await p.route('https://api.github.com/**', gh.handle);
    await p.addInitScript(quickCycles);
    await p.addInitScript(() => {
      const real = window.setInterval;
      window.setInterval = (fn, ms, ...a) => real(fn, ms === 30 * 60 * 1000 ? 1500 : ms, ...a);
    });
    if (token) await p.addInitScript((t) => localStorage.getItem('graphbranch:token') || localStorage.setItem('graphbranch:token', JSON.stringify(t)), token);
    return p;
  };
  const page = await mineOpen();
  const names = async (p = page) => (await repoTabs(p)).map((t) => `${t.name}${t.on ? '*' : ''}`).join(' ');
  const userCalls = () => gh.calls.filter((c) => c === '/user' || c.startsWith('/user/') || c.startsWith('/users/'));

  await step(page, 'sin token no está «Mis repos»; al guardar uno en Ajustes se importan solos los repos del token, también el privado, y los de sus organizaciones, sin forks', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    if (await page.isVisible('#mine-btn')) throw new Error('«Mis repos» se ve sin token');
    if (userCalls().length) throw new Error(`sin token se preguntó por el usuario: ${userCalls()}`);
    await page.click('#settings-btn');
    await page.fill('#token-input', 'ghp_misrepos0123');
    await page.click('#settings-form button[type=submit]');
    await page.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length === 6, null, { timeout: T(15000) });
    if ((await names()) !== 'ana/notas* acme/api ana/privado acme/web ana/viejo quieta/unico') throw new Error(`pestañas: ${await names()}`);
    const toast = await page.waitForSelector('#toasts .toast:has-text("Ahora sigues tus repositorios y los de tus organizaciones")', { timeout: T(5000) });
    const detail = await toast.$eval('.toast-detail', (d) => d.textContent);
    if (detail !== 'ana (3), acme (2), quieta (1)') throw new Error(`el aviso dice ${detail}`);
    const asked = new Set(userCalls());
    for (const c of ['/user', '/user/orgs', '/user/repos']) if (!asked.has(c)) throw new Error(`no se pidió ${c}: ${[...asked]}`);
    if (asked.has('/users/ana/repos')) throw new Error('se pidieron los repos públicos de ana en vez de los del token');
    const [owners, mine] = await page.evaluate(() => [Object.keys(JSON.parse(localStorage.getItem('graphbranch:owners') || '{}')).sort().join(), localStorage.getItem('graphbranch:mine')]);
    if (owners !== 'acme,ana,quieta') throw new Error(`quedaron seguidos: ${owners}`);
    if (mine !== '{"owners":["ana","acme","quieta"]}') throw new Error(`quedó importado: ${mine}`); // así no se importa otra vez al abrir
    await page.waitForSelector('#mine-btn:visible', { timeout: T(3000) });
    const label = [await page.textContent('#mine-btn'), await page.getAttribute('#mine-btn', 'title')];
    if (label[0] !== 'Mis repos' || label[1] !== 'Sigue todos los repositorios que ve tu token de GitHub: los tuyos y los de tus organizaciones') throw new Error(`el botón dice ${JSON.stringify(label)}`);
    await page.click('#cmdk-btn');
    await page.fill('#cmdk-input', 'mis repos');
    const opts = await page.$$eval('#cmdk-list [role=option]', (os) => os.map((o) => o.textContent.trim()));
    if (!opts.some((o) => o.startsWith('Mis repos'))) throw new Error(`la paleta no lo ofrece: ${JSON.stringify(opts)}`);
    await page.keyboard.press('Escape');
  }, { allow: /40[14]/ });

  await step(page, 'pulsar «Mis repos» otra vez no repite pestañas, y el privado sin pestaña queda en la constelación', async () => {
    const before = gh.calls.filter((c) => c === '/user/orgs').length;
    await page.click('#mine-btn');
    await page.waitForFunction(() => !document.querySelector('#repo-form').hasAttribute('aria-busy'), null, { timeout: T(10000) });
    if (gh.calls.filter((c) => c === '/user/orgs').length <= before) throw new Error('no volvió a preguntar');
    if ((await repoTabs(page)).length !== 6) throw new Error(`pestañas: ${await names()}`);
    await page.locator('.rt', { hasText: 'ana/privado' }).locator('.rt-close').click();
    await clickMas(page, '#constellation-btn');
    await page.waitForSelector('#constellation[open] .cs-gx[data-key="ana/privado"][data-state="ghost"]', { timeout: T(3000) });
    await page.keyboard.press('Escape');
  }, { allow: /40[14]/ });

  await step(page, 'una organización nueva del token se suma sola en la renovación, y una que se dejó de seguir no vuelve', async () => {
    gh.org('nueva');
    gh.repo('nueva/app');
    await page.waitForFunction(() => [...document.querySelectorAll('#repo-tabs .rt-name')].some((n) => n.textContent === 'nueva/app'), null, { timeout: T(15000) });
    await page.waitForSelector('#toasts .toast:has(.toast-detail:text-is("nueva (1)"))', { timeout: T(5000) });
    if ((await names()).split(' ').find((n) => n.endsWith('*')) !== 'ana/notas*') throw new Error(`la renovación cambió el repo a la vista: ${await names()}`);
    await page.locator('.rt', { hasText: 'quieta/unico' }).locator('.rt-close').click();
    await page.waitForTimeout(4500); // tres renovaciones: ni la organización ni su repo vuelven
    if ((await names()).includes('quieta/unico')) throw new Error(`volvió la organización dejada: ${await names()}`);
    const owners = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('graphbranch:owners') || '{}')).sort().join());
    if (owners !== 'acme,ana,nueva') throw new Error(`quedaron seguidos: ${owners}`);
  }, { allow: /40[14]/ });
  await page.context().close();

  const page2 = await mineOpen('ghp_misrepos0123');
  await step(page2, 'al abrir la app con un token que este navegador no importó, sus repos se importan solos; al recargar no vuelve lo cerrado', async () => {
    await page2.goto(`${base}/index.html?lang=es`);
    await page2.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length === 7, null, { timeout: T(15000) });
    if ((await names(page2)) !== 'nueva/app* ana/notas acme/api ana/privado acme/web ana/viejo quieta/unico') throw new Error(`pestañas: ${await names(page2)}`);
    await page2.locator('.rt', { hasText: 'acme/web' }).locator('.rt-close').click();
    await page2.reload();
    await page2.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length === 6, null, { timeout: T(15000) });
    await page2.waitForTimeout(3500); // dos renovaciones de cada organización y de las cuentas del token
    if ((await names(page2)).includes('acme/web')) throw new Error(`al recargar volvió el cerrado: ${await names(page2)}`);
    if ((await repoTabs(page2)).length !== 6) throw new Error(`pestañas al recargar: ${await names(page2)}`);
  }, { allow: /40[14]/ });
  await page2.context().close();

  for (let i = 1; i <= 25; i++) gh.repo(`acme/servicio-${String(i).padStart(2, '0')}`);
  const page3 = await mineOpen('ghp_misrepos0123');
  await step(page3, 'lo importado con el tope anterior de 20, que quedó cortado, se completa solo al abrir, sin cambiar el repo a la vista, y una sola vez', async () => {
    await page3.addInitScript(() => {
      if (localStorage.getItem('graphbranch:repos')) return;
      const repos = Array.from({ length: 20 }, (_, i) => `acme/servicio-${String(i + 6).padStart(2, '0')}`);
      localStorage.setItem('graphbranch:repos', JSON.stringify(repos));
      localStorage.setItem('graphbranch:repo', JSON.stringify('acme/servicio-10'));
      localStorage.setItem('graphbranch:owners', JSON.stringify({ acme: repos.map((r) => r.slice(5)) }));
      localStorage.setItem('graphbranch:mine', JSON.stringify({ owners: ['ana', 'acme', 'nueva', 'quieta'] }));
    });
    await page3.goto(`${base}/index.html?lang=es`);
    await page3.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length === 32, null, { timeout: T(15000) });
    const now = (await names(page3)).split(' ');
    if (!now.includes('acme/servicio-10*')) throw new Error(`cambió el repo a la vista: ${now.find((n) => n.endsWith('*'))}`);
    for (const n of ['acme/servicio-01', 'ana/notas', 'ana/privado', 'quieta/unico']) if (!now.includes(n)) throw new Error(`falta ${n}: ${now.join(' ')}`);
    await page3.locator('.rt', { hasText: 'acme/servicio-01' }).locator('.rt-close').click();
    await page3.reload();
    await page3.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length >= 31, null, { timeout: T(15000) });
    await page3.waitForTimeout(3500);
    if ((await repoTabs(page3)).length !== 31) throw new Error(`al recargar se importó otra vez: ${await names(page3)}`);
  }, { allow: /40[14]/ });
  await page3.context().close();
}

/* Una tarea de GitHub Classroom (ítem 216): un repo por estudiante en la organización del curso, con el prefijo de la
   tarea. org:curso/tarea-1-* sigue solo los de ese prefijo, con la lista de la organización entera (la misma
   consulta); su renovación, sus eventos y sus galaxias sin pestaña son solo los de la tarea. */
if (seccion('Una tarea de GitHub Classroom'))
{
  const gh = fakeGitHub();
  gh.org('curso');
  // el de push más reciente al final: la lista dice tarea-1-ana, tarea-1-beto, proyecto, tarea-2-ana, tarea-1-caro
  for (const r of ['curso/tarea-1-caro', 'curso/tarea-2-ana', 'curso/proyecto', 'curso/tarea-1-beto', 'curso/tarea-1-ana']) gh.repo(r);
  gh.repo('curso/tarea-1-copia', { fork: true });
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await page.unroute('https://api.github.com/**');
  await page.route('https://api.github.com/**', gh.handle);
  await page.addInitScript(quickCycles);
  // la renovación de la lista y los eventos de la organización, que son de 30 y 5 minutos, aquí cada 1,5 s
  await page.addInitScript(() => {
    const real = window.setInterval;
    window.setInterval = (fn, ms, ...a) => real(fn, ms === 30 * 60 * 1000 || ms === 5 * 60 * 1000 ? 1500 : ms, ...a);
  });
  const names = async () => (await repoTabs(page)).map((t) => `${t.name}${t.on ? '*' : ''}`).join(' ');
  const asked = (full) => gh.calls.filter((c) => c.startsWith(`/repos/${full}`)).length;

  await step(page, 'org:curso/tarea-1-* sigue solo las entregas de la tarea, con la lista de la organización', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    await page.fill('#repo-input', 'org:curso/tarea-1-*');
    await page.press('#repo-input', 'Enter');
    await page.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length === 3, null, { timeout: T(15000) });
    if ((await names()) !== 'curso/tarea-1-ana* curso/tarea-1-beto curso/tarea-1-caro') throw new Error(`pestañas: ${await names()}`);
    // la tarea va aislada (FSI…PDI), para que en árabe no se le dé vuelta el «-*» del final
    const toast = await page.waitForSelector('#toasts .toast:has-text("Ahora sigues los repositorios más activos de \u2068curso/tarea-1-*\u2069")', { timeout: T(5000) });
    const detail = await toast.$eval('.toast-detail', (d) => d.textContent);
    if (detail !== 'tarea-1-ana, tarea-1-beto, tarea-1-caro') throw new Error(`el aviso dice ${detail}`);
    const lists = gh.calls.filter((c) => /^\/(orgs|users)\/[^/]+\/repos$/.test(c));
    if (!lists.length || lists.some((c) => c !== '/orgs/curso/repos')) throw new Error(`consultas de la lista: ${lists.join(', ')}`);
    for (const other of ['curso/tarea-2-ana', 'curso/proyecto']) if (asked(other)) throw new Error(`se consultó ${other}, que no es de la tarea`);
    const owners = await page.evaluate(() => localStorage.getItem('graphbranch:owners'));
    if (owners !== '{"curso/tarea-1-*":["tarea-1-ana","tarea-1-beto","tarea-1-caro"]}') throw new Error(`se guardó ${owners}`);
  });

  await step(page, 'la tarea queda seguida: una entrega nueva se suma sola y la de otra tarea no', async () => {
    gh.repo('curso/tarea-2-beto');
    gh.push('curso/tarea-2-beto', 'main', 'otra tarea');
    gh.repo('curso/tarea-1-dani');
    gh.push('curso/tarea-1-dani', 'main', 'primera entrega');
    await page.waitForFunction(() => [...document.querySelectorAll('#repo-tabs .rt-name')].some((n) => n.textContent === 'curso/tarea-1-dani'), null, { timeout: T(15000) });
    await page.waitForSelector('#toasts .toast:has-text("curso/tarea-1-*"):has(.toast-detail:text-is("tarea-1-dani"))', { timeout: T(5000) });
    await page.waitForTimeout(3500); // dos renovaciones más: la de la tarea 2 no entra
    if ((await names()).includes('tarea-2')) throw new Error(`se sumó otra tarea: ${await names()}`);
    if (asked('curso/tarea-2-beto')) throw new Error('se consultó la entrega de otra tarea');
  });

  await step(page, 'los eventos de la organización llegan al panel solo de las entregas de la tarea sin pestaña', async () => {
    gh.orgEvent({ type: 'WatchEvent', repo: { name: 'curso/tarea-2-ana' } }); // de otra tarea: no
    gh.orgEvent({ type: 'WatchEvent', repo: { name: 'curso/tarea-1-eva' } }); // de la tarea y sin pestaña: sí
    gh.orgEvent({ type: 'WatchEvent', repo: { name: 'curso/tarea-1-ana' } }); // con pestaña: ya lo trae la suya
    await page.waitForFunction(() => [...document.querySelectorAll('#feed .act')].some((a) => a.textContent.includes('curso/tarea-1-eva')), null, { timeout: T(15000) });
    const shown = await page.$$eval('#feed .act', (els) => els.map((a) => a.textContent));
    if (shown.some((x) => x.includes('curso/tarea-2-ana'))) throw new Error('llegó el evento de otra tarea');
    if (shown.filter((x) => x.includes('curso/tarea-1-eva')).length !== 1) throw new Error('el evento de la entrega sin pestaña no salió una vez');
  });

  await step(page, 'la constelación dibuja tenue la entrega sin pestaña, no las de otra tarea, y elegirla la abre', async () => {
    await page.locator('.rt', { hasText: 'curso/tarea-1-caro' }).locator('.rt-close').click();
    await page.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length === 3, null, { timeout: T(5000) });
    await page.waitForTimeout(1000); // lo que la pestaña cerrada ya había pedido termina de llegar
    const before = asked('curso/tarea-1-caro');
    await clickMas(page, '#constellation-btn');
    await page.waitForSelector('#constellation[open] .cs-gx[data-state="ghost"]', { timeout: T(3000) });
    const gx = await page.$$eval('#constellation .cs-gx', (bs) => bs.map((b) => ({ key: b.dataset.key, ghost: b.dataset.state === 'ghost', label: b.getAttribute('aria-label') })));
    const ghosts = gx.filter((g) => g.ghost);
    // la lista de la tarea trae dani, ana, beto y caro: solo caro no tiene pestaña; proyecto y la tarea 2 no son de ella
    if (ghosts.map((g) => g.key).join() !== 'curso/tarea-1-caro') throw new Error('galaxias tenues: ' + JSON.stringify(gx));
    if (gx.filter((g) => !g.ghost).map((g) => g.key).sort().join() !== 'curso/tarea-1-ana,curso/tarea-1-beto,curso/tarea-1-dani') throw new Error('galaxias de las pestañas: ' + JSON.stringify(gx));
    if (!/^curso\/tarea-1-caro, último push hace .+, sin pestaña: elígela para abrirla$/.test(ghosts[0].label)) throw new Error('la galaxia tenue dice: ' + ghosts[0].label);
    if (asked('curso/tarea-1-caro') !== before) throw new Error('la galaxia tenue consultó su repo');
    await page.focus('#constellation .cs-gx[data-state="ghost"]');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#constellation:not([open])', { state: 'attached', timeout: T(3000) });
    await page.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'curso/tarea-1-caro', null, { timeout: T(10000) });
    if (!(await names()).includes('curso/tarea-1-caro*')) throw new Error(`elegir la galaxia tenue no abrió su pestaña: ${await names()}`);
    if (asked('curso/tarea-1-caro') === before) throw new Error('la pestaña abierta no cargó su repo');
  });

  await step(page, 'al cerrar la última entrega deja de seguirse; un prefijo sin repos y uno sin estrella lo dicen en el campo', async () => {
    // con otro repo de por medio: con una sola pestaña la barra se esconde
    await page.fill('#repo-input', 'curso/proyecto');
    await page.press('#repo-input', 'Enter');
    await page.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length === 5, null, { timeout: T(15000) });
    for (const n of ['curso/tarea-1-ana', 'curso/tarea-1-beto', 'curso/tarea-1-caro', 'curso/tarea-1-dani']) await page.locator('.rt', { hasText: n }).locator('.rt-close').click();
    await page.waitForTimeout(2000); // una renovación de por medio: no vuelve a guardarla ni reabre nada
    const owners = await page.evaluate(() => localStorage.getItem('graphbranch:owners'));
    if (owners !== null) throw new Error(`sigue guardada: ${owners}`);
    if ((await names()) !== 'curso/proyecto*') throw new Error(`volvieron entregas de la tarea dejada: ${await names()}`);
    await page.fill('#repo-input', 'org:curso/examen-*');
    await page.press('#repo-input', 'Enter');
    await page.waitForFunction(() => document.querySelector('#repo-input').validationMessage.includes('examen-'), null, { timeout: T(10000) });
    const empty = await page.$eval('#repo-input', (i) => i.validationMessage);
    if (empty !== 'Ningún repositorio de curso empieza con “\u2068examen-\u2069” (entre los 100 de push más reciente, sin contar forks ni archivados). Revisa el prefijo de la tarea.') throw new Error(`el campo dice ${JSON.stringify(empty)}`);
    await page.fill('#repo-input', 'org:curso/tarea-1-');
    await page.press('#repo-input', 'Enter');
    await page.waitForFunction(() => document.querySelector('#repo-input').validationMessage.includes('prefijo*'), null, { timeout: T(5000) });
    if ((await repoTabs(page)).length !== 1) throw new Error('cambiaron las pestañas');
  });

  await step(page, 'con ?repo=org:curso/tarea-2-* en la URL se sigue esa tarea', async () => {
    await page.evaluate(() => localStorage.clear());
    await page.goto(`${base}/index.html?lang=es&repo=org:curso/tarea-2-*`);
    await page.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length === 2, null, { timeout: T(15000) });
    if ((await names()) !== 'curso/tarea-2-beto* curso/tarea-2-ana') throw new Error(`pestañas: ${await names()}`);
    const owners = await page.evaluate(() => localStorage.getItem('graphbranch:owners'));
    if (owners !== '{"curso/tarea-2-*":["tarea-2-beto","tarea-2-ana"]}') throw new Error(`se guardó ${owners}`);
  });

  await step(page, 'la organización entera se sigue aparte de su tarea, también con su repo más reciente ya a la vista', async () => {
    gh.push('curso/tarea-2-beto', 'main', 'otra entrega'); // el de push más reciente de curso es el que ya se ve
    await page.fill('#repo-input', 'org:curso');
    await page.press('#repo-input', 'Enter');
    // sin dibujarlas aquí, las pestañas nuevas no aparecían: mostrar el que ya estaba a la vista no hace nada
    await page.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length === 7, null, { timeout: T(15000) });
    if ((await names()) !== 'curso/tarea-2-beto* curso/tarea-2-ana curso/tarea-1-dani curso/tarea-1-ana curso/tarea-1-beto curso/proyecto curso/tarea-1-caro') throw new Error(`pestañas: ${await names()}`);
    const saved = JSON.parse(await page.evaluate(() => localStorage.getItem('graphbranch:repos')));
    if (saved.length !== 7) throw new Error(`se guardaron ${saved.length} repos`);
    const owners = Object.keys(JSON.parse(await page.evaluate(() => localStorage.getItem('graphbranch:owners')))).join();
    if (owners !== 'curso/tarea-2-*,curso') throw new Error(`se siguen ${owners}`);
  });

  // ítem 222: el plazo de una tarea. Cada paso en un contexto nuevo, sin lo guardado ni la renovación cada 1,5 s de esta
  // página (un `localStorage.clear()` seguido de `goto` perdía la carrera con esa renovación, que volvía a guardar las
  // tareas de los pasos de arriba). El plazo vence al terminar ese día (en la hora local); los pushes van a mediodía UTC
  await page.goto('about:blank'); // esta página sigue la organización curso entera: abriría las entregas nuevas
  gh.repo('curso/parcial-ana', { pushedAt: '2026-01-10T12:00:00Z' }); // a tiempo
  gh.repo('curso/parcial-beto', { pushedAt: '2026-01-16T12:00:00Z' }); // un día tarde
  gh.repo('curso/parcial-caro', { pushedAt: '2026-02-01T12:00:00Z' }); // tarde, y sin pestaña
  /** Una página nueva con este GitHub simulado; `fn(p, pedidos)` la usa (`pedidos`: las rutas que pidió ella) y sus errores
      de consola cuentan como los de la sección. */
  const aparte = async (opts, fn) => {
    const p = await openPage({ viewport: { width: 1280, height: 800 }, ...opts });
    const pedidos = [];
    try {
      await p.unroute('https://api.github.com/**');
      await p.route('https://api.github.com/**', (r) => {
        pedidos.push(new URL(r.request().url()).pathname);
        return gh.handle(r);
      });
      await fn(p, pedidos);
      if (p.errors.length) throw new Error(p.errors.join(' · '));
    } finally {
      await p.context().close();
    }
  };
  const tabsAre = (p, n) => p.waitForFunction((k) => document.querySelectorAll('#repo-tabs .rt').length === k, n, { timeout: T(15000) });

  await step(page, '?plazo= marca en la constelación las entregas con push después del plazo, y su campo lo cambia', () =>
    aparte({}, async (p, pedidos) => {
      const caro = () => pedidos.filter((x) => x.startsWith('/repos/curso/parcial-caro')).length;
      await p.goto(`${base}/index.html?lang=es&repo=org:curso/parcial-*&plazo=2026-01-15`);
      await tabsAre(p, 3);
      await p.locator('.rt', { hasText: 'curso/parcial-caro' }).locator('.rt-close').click();
      await tabsAre(p, 2);
      await p.waitForTimeout(1000); // lo que la pestaña cerrada ya había pedido termina de llegar
      const before = caro();
      await clickMas(p, '#constellation-btn');
      await p.waitForSelector('#constellation[open] .cs-gx[data-late="true"]', { timeout: T(3000) });
      const read = () =>
        p.evaluate(() => {
          const count = document.querySelector('#constellation-late');
          return {
            late: [...document.querySelectorAll('#constellation .cs-gx[data-late="true"]')].map((b) => b.dataset.key).sort().join(),
            clocks: document.querySelectorAll('#constellation .cs-gx[data-late="true"] > .cs-late').length,
            said: Object.fromEntries([...document.querySelectorAll('#constellation .cs-gx')].map((b) => [b.dataset.key, `${b.getAttribute('aria-label')} | ${b.title}`])),
            field: !document.querySelector('#constellation-due-field').hidden,
            value: document.querySelector('#constellation-due').value,
            count: count.hidden ? null : count.textContent,
          };
        });
      let r = await read();
      if (r.late !== 'curso/parcial-beto,curso/parcial-caro' || r.clocks !== 2) throw new Error('fuera de plazo: ' + JSON.stringify(r));
      if (!r.field || r.value !== '2026-01-15') throw new Error(`el campo del plazo: ${JSON.stringify(r)}`);
      if (r.count !== 'Con push después del plazo: 2 de 3') throw new Error(`la cuenta dice ${r.count}`);
      // con palabras, en el nombre accesible y en el globo (no solo con el color del borde)
      if (!/^curso\/parcial-beto, commits: .*, con push después del plazo \| curso\/parcial-beto · .* · con push después del plazo$/.test(r.said['curso/parcial-beto'])) throw new Error('la entrega tarde dice: ' + r.said['curso/parcial-beto']);
      if (!/^curso\/parcial-caro, último push .+, con push después del plazo, .*sin pestaña: elígela para abrirla \|/.test(r.said['curso/parcial-caro'])) throw new Error('la entrega tarde sin pestaña dice: ' + r.said['curso/parcial-caro']);
      if (/plazo/.test(r.said['curso/parcial-ana'])) throw new Error('la entrega a tiempo dice: ' + r.said['curso/parcial-ana']);
      // el campo: con el 16, la de ese día llega a tiempo (el plazo vence al terminar el día)
      await p.fill('#constellation-due', '2026-01-16');
      await p.waitForFunction(() => document.querySelector('#constellation-late').textContent === 'Con push después del plazo: 1 de 3', null, { timeout: T(3000) });
      r = await read();
      if (r.late !== 'curso/parcial-caro' || r.clocks !== 1) throw new Error('con el plazo del 16: ' + JSON.stringify(r));
      // sin plazo, nada marcado ni contado; el campo sigue ahí para ponerlo
      await p.fill('#constellation-due', '');
      await p.waitForFunction(() => document.querySelector('#constellation-late').hidden, null, { timeout: T(3000) });
      r = await read();
      if (r.late || r.clocks || !r.field || Object.values(r.said).some((x) => /plazo/.test(x))) throw new Error('sin plazo: ' + JSON.stringify(r));
      if (caro() !== before) throw new Error('marcar el plazo consultó la entrega sin pestaña');
    }),
  );

  // con el teclado, Chromium arma el año de a un dígito (0002, 0020, 0202, 2026): el campo no se vacía a medio escribir
  // (pasaba en la primera versión: el plazo inválido se devolvía al campo) ni marca todas las entregas por un instante
  await step(page, 'el plazo se escribe con el teclado en el campo, dígito a dígito', () =>
    aparte({ locale: 'en-US' }, async (p) => {
      // en-US: mm/dd/aaaa
      await p.goto(`${base}/index.html?lang=es&repo=org:curso/parcial-*`);
      await tabsAre(p, 3);
      await clickMas(p, '#constellation-btn');
      await p.waitForSelector('#constellation[open] .cs-gx', { timeout: T(3000) });
      await p.focus('#constellation-due');
      const seen = [];
      for (const ch of '01162026') {
        await p.keyboard.type(ch);
        seen.push(await p.evaluate(() => `${document.querySelector('#constellation-due').value}:${document.querySelectorAll('#constellation .cs-gx[data-late]').length}`));
      }
      if (seen.at(-1) !== '2026-01-16:1' || seen.slice(0, -1).some((x) => !x.endsWith(':0'))) throw new Error(`el campo, tecla a tecla: ${seen.join(' ')}`);
      const count = await p.$eval('#constellation-late', (el) => el.textContent);
      if (count !== 'Con push después del plazo: 1 de 3') throw new Error(`la cuenta dice ${count}`);
    }),
  );

  await step(page, 'sin una tarea seguida no aparece el campo del plazo, aunque la URL traiga ?plazo=', () =>
    aparte({}, async (p) => {
      await p.goto(`${base}/index.html?lang=es&repo=org:curso&plazo=2026-01-15`);
      await p.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length > 1, null, { timeout: T(15000) });
      await clickMas(p, '#constellation-btn');
      await p.waitForSelector('#constellation[open] .cs-gx', { timeout: T(3000) });
      const r = await p.evaluate(() => ({ field: !document.querySelector('#constellation-due-field').hidden, count: !document.querySelector('#constellation-late').hidden, late: document.querySelectorAll('#constellation .cs-gx[data-late]').length }));
      if (r.field || r.count || r.late) throw new Error('una organización entera no tiene entregas: ' + JSON.stringify(r));
    }),
  );
  await page.context().close();
}

/* Más pestañas de las que caben: la fila se desliza sola y la página no se estira. El texto para el lector de pantalla
   de cada pestaña (y de cada tarjeta de «Todos») es absoluto; mientras su bloque contenedor quedó fuera de la fila, la
   fila no lo recortaba y cada pestaña que no cabía ensanchaba la página: en árabe quedaba corrida o en blanco
   (pendiente 1, iteración 297: 2.422 px de ancho en 1280 con 20 pestañas). */
if (seccion('Pestañas que no caben en su fila'))
{
  const gh = fakeGitHub();
  gh.org('acme');
  for (let i = 1; i <= 24; i++) gh.repo(`acme/servicio-${String(i).padStart(2, '0')}`);
  /** El ancho y el alto de la página contra la pantalla, si está corrida, y cuánto se desliza la fila. */
  const medir = (page) =>
    page.evaluate(() => {
      const de = document.documentElement;
      const tabs = document.querySelector('#repo-tabs');
      const brand = document.querySelector('.brand').getBoundingClientRect();
      return {
        ancho: de.scrollWidth - de.clientWidth,
        alto: de.scrollHeight - de.clientHeight,
        corrida: document.scrollingElement.scrollLeft,
        fila: tabs.scrollWidth - tabs.clientWidth,
        marca: brand.left >= 0 && brand.right <= de.clientWidth,
      };
    });
  for (const [lang, opts] of [['ar', { viewport: { width: 1280, height: 800 } }], ['ar', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }], ['es', { viewport: { width: 1280, height: 800 } }]]) {
    const page = await openPage(opts);
    await page.unroute('https://api.github.com/**');
    await page.route('https://api.github.com/**', gh.handle);
    const w = opts.viewport.width;
    await step(page, `[${lang}, ${w} px] con 24 pestañas la fila se desliza y la página no se ensancha ni queda corrida`, async () => {
      await page.goto(`${base}/index.html?lang=${lang}&repo=org:acme`);
      await page.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length === 24 && document.querySelector('#repo-tabs .rt.on')?.dataset.state === 'live', null, { timeout: T(15000) });
      const m = await medir(page);
      if (m.fila < 200) throw new Error(`la fila no llega a deslizarse (${m.fila} px de más): la prueba no prueba nada`);
      if (m.ancho > 1 || m.corrida !== 0 || !m.marca) throw new Error(`la página es ${m.ancho} px más ancha que la pantalla, corrida ${m.corrida} px, la marca ${m.marca ? 'a la vista' : 'fuera de la vista'}`);
    });
    if (w < 860) {
      await page.context().close();
      continue; // en el celular «Todos» apila las tarjetas y la página crece hacia abajo a propósito
    }
    await step(page, `[${lang}, ${w} px] «Todos» con 24 tarjetas: se desliza la cuadrícula y la página no crece hacia abajo`, async () => {
      await page.click('#all-tab');
      await page.waitForFunction(() => document.querySelectorAll('#all-grid .rc-card').length === 24, null, { timeout: T(10000) });
      const m = await medir(page);
      const grid = await page.$eval('#all-grid', (g) => g.scrollHeight - g.clientHeight);
      if (grid < 200) throw new Error(`la cuadrícula no llega a deslizarse (${grid} px de más): la prueba no prueba nada`);
      if (m.alto > 1 || m.ancho > 1) throw new Error(`la página es ${m.alto} px más alta y ${m.ancho} px más ancha que la pantalla`);
    });
    await page.context().close();
  }
}

/* ---------- celular ---------- */

const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const langs = allLangs
  ? [...readFileSync(join(root, 'js', 'i18n.js'), 'utf8').matchAll(/\{ code: '([^']+)', name:/g)].map((m) => m[1])
  : ['es', 'de', 'ar'];

/* ---------- GitLab ---------- */

/**
 * gitlab.com simulado para la web: el proyecto g/sub/p (con subgrupo) con main, una rama con dos
 * commits y su MR abierta. Como gitlab.com sin token, el listado de commits responde con el desafío
 * de Cloudflare: la app nunca debe pedirlo. `push` y `merge` cambian el proyecto como si alguien
 * trabajara en él. g/privado es el mismo proyecto, pero privado: sin el token GITLAB_TOKEN responde
 * 404 (como gitlab.com, que no dice que existe) y con otro, 401. `auths` anota el encabezado
 * Authorization de cada consulta.
 */
const GITLAB_TOKEN = 'glpat-smoke0123456789';
function fakeGitLab() {
  const WEB = 'https://gitlab.com/g/sub/p';
  const commits = new Map();
  const branches = new Map();
  const mrs = [];
  const calls = [];
  const auths = [];
  let n = 0;
  const id = () => createHash('sha1').update(`gl:${++n}`).digest('hex');
  const commit = (branch, title, ...extra) => {
    const sha = id();
    const parent = branches.get(branch);
    commits.set(sha, {
      id: sha,
      parent_ids: [parent, ...extra].filter(Boolean),
      title,
      message: title,
      author_name: 'Bea',
      committed_date: new Date(Date.now() - 3600e3 + n * 1000).toISOString(),
      web_url: `${WEB}/-/commit/${sha}`,
    });
    branches.set(branch, sha);
    return sha;
  };
  for (let i = 0; i < 4; i++) commit('main', `inicio ${i}`);
  branches.set('feature/x', branches.get('main'));
  commit('feature/x', 'feat: primera parte');
  commit('feature/x', 'feat: segunda parte');
  const mr = (iid, source, state = 'opened') => ({
    iid,
    title: 'Agrega la función x',
    source_branch: source,
    target_branch: 'main',
    source_project_id: 1,
    target_project_id: 1,
    web_url: `${WEB}/-/merge_requests/${iid}`,
    draft: false,
    state,
    author: { username: 'bea', name: 'Bea', avatar_url: 'https://secure.gravatar.com/avatar/x' },
    created_at: new Date().toISOString(),
    updated_at: new Date(Date.now() + n).toISOString(),
  });
  mrs.push(mr(5, 'feature/x'));
  const reach = (sha) => {
    const out = new Set();
    for (const stack = [sha]; stack.length; ) {
      const s = stack.pop();
      if (!s || out.has(s) || !commits.has(s)) continue;
      out.add(s);
      stack.push(...commits.get(s).parent_ids);
    }
    return out;
  };
  const resolve = (ref) => {
    const m = /^(.+?)(?:~(\d+))?$/.exec(ref);
    let sha = branches.get(m[1]) || m[1];
    for (let i = 0; i < Number(m[2] || 0) && sha; i++) sha = commits.get(sha)?.parent_ids[0];
    return sha && commits.has(sha) ? sha : null;
  };
  const route = (path, q, auth) => {
    if (path === '/api/v4/groups/g/projects') {
      return { body: [
        { path_with_namespace: 'g/sub/p', last_activity_at: new Date().toISOString(), visibility: 'public' },
        { path_with_namespace: 'g/copia', forked_from_project: { id: 9 }, visibility: 'public' },
        { path_with_namespace: 'g/viejo', archived: true, visibility: 'public' },
      ] };
    }
    // g/abierto y g/nuevo: públicos y sin subgrupo, para OpenSSF Scorecard (ítem 225); los cuatro sirven las mismas ramas
    const m = /^\/api\/v4\/projects\/(g%2Fsub%2Fp|g%2Fprivado|g%2Fabierto|g%2Fnuevo)(\/.*)?$/.exec(path);
    if (!m) return { status: 404, body: { message: '404 Project Not Found' } };
    const priv = m[1] === 'g%2Fprivado';
    if (priv && auth !== `Bearer ${GITLAB_TOKEN}`) return auth ? { status: 401, body: { message: '401 Unauthorized' } } : { status: 404, body: { message: '404 Project Not Found' } };
    const rest = m[2] || '';
    if (!rest) {
      const name = decodeURIComponent(m[1]);
      return { body: { id: priv ? 2 : 1, path_with_namespace: name, default_branch: 'main', web_url: `https://gitlab.com/${name}`, visibility: priv ? 'private' : 'public', description: 'Un proyecto de GitLab' } };
    }
    if (rest === '/repository/branches') return { body: [...branches].map(([name, sha]) => ({ name, commit: commits.get(sha), protected: name === 'main' })), headers: { 'X-Total': branches.size } };
    if (rest === '/repository/commits') return { status: 403, text: '<!DOCTYPE html><title>Just a moment...</title>' };
    const seq = rest.match(/^\/repository\/commits\/(.+)\/sequence$/);
    if (seq) {
      let sha = resolve(decodeURIComponent(seq[1]));
      let count = 0;
      for (; sha; sha = commits.get(sha)?.parent_ids[0]) count++;
      return count ? { body: { count } } : { status: 404, body: { message: '404 Commit Not Found' } };
    }
    const one = rest.match(/^\/repository\/commits\/(.+)$/);
    if (one) {
      const sha = resolve(decodeURIComponent(one[1]));
      return sha ? { body: commits.get(sha) } : { status: 404, body: { message: '404 Commit Not Found' } };
    }
    if (rest === '/repository/compare') {
      const [from, to] = [resolve(q.get('from')), resolve(q.get('to'))];
      if (!from || !to) return { status: 404, body: { message: '404 Not Found' } };
      const old = reach(from);
      return { body: { commit: commits.get(to), commits: [...reach(to)].filter((s) => !old.has(s)).map((s) => commits.get(s)), diffs: [], compare_timeout: false } };
    }
    if (rest === '/repository/tags') return { body: [{ name: 'v1.0-gitlab', commit: { id: branches.get('main') } }] };
    if (rest === '/repository/merge_base') return { body: { id: resolve(q.getAll('refs[]')[0]) } };
    if (rest === '/issues') return { body: [{ iid: 9, title: 'Modo oscuro', upvotes: 12, created_at: '2026-01-01T00:00:00Z' }] }; // al abrir la salud: los issues con más 👍 (ítem 315)
    if (rest === '/languages') return { body: { TypeScript: 74.9, Vue: 15.09 } }; // porcentajes de los que más pesan: el resto no lo nombra
    if (rest === '/events') {
      const author = { username: 'ana', name: 'Ana', avatar_url: 'https://secure.gravatar.com/avatar/x' };
      return { body: [{ id: 1, action_name: 'opened', target_type: 'Issue', target_iid: 9, target_title: 'Falla al abrir', created_at: new Date().toISOString(), author }] };
    }
    if (rest === '/pipelines') {
      const ref = q.get('ref');
      const sha = branches.get(ref);
      return { body: sha ? [{ id: 1, ref, sha, status: ref === 'main' ? 'success' : 'running' }] : [] };
    }
    if (rest === '/merge_requests') return { body: mrs.filter((m) => q.get('state') === 'all' || m.state === q.get('state')) };
    if (rest === '/merge_requests/5/closes_issues') {
      const issue = (iid, title, repo = 'g/sub/p', state = 'opened') => ({ id: iid, iid, title, state, web_url: `https://gitlab.com/${repo}/-/work_items/${iid}` });
      return { body: [issue(9, 'Falla <img src=x onerror="document.body.dataset.pwned=1">'), issue(4, 'Ya cerrado', 'g/sub/p', 'closed'), issue(2, 'En otro', 'g/otro')] };
    }
    return { status: 404, body: { message: '404 Not Found' } };
  };
  return {
    calls,
    auths,
    push: (branch, title) => commit(branch, title),
    /** La MR !5 se fusiona: un commit de merge en main y la rama se borra. */
    merge: () => {
      const head = branches.get('feature/x');
      commit('main', "Merge branch 'feature/x' into 'main'", head);
      branches.delete('feature/x');
      Object.assign(mrs[0], { state: 'merged', merged_by: { username: 'ana', name: 'Ana', avatar_url: null }, updated_at: new Date(Date.now() + 5000).toISOString() });
    },
    handle: (r) => {
      const u = new URL(r.request().url());
      calls.push(u.pathname + u.search);
      const auth = r.request().headers().authorization;
      auths.push({ path: u.pathname, auth });
      const { status = 200, body, text, headers = {} } = route(u.pathname, u.searchParams, auth);
      return r.fulfill({
        status,
        contentType: text ? 'text/html' : 'application/json',
        headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'ETag, Link, X-Total, X-Next-Page', ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, String(v)])) },
        body: text ?? JSON.stringify(body),
      });
    },
  };
}

/** Ciclos rápidos también para GitLab (su ritmo es fijo, de 15 s) y sus MRs en cada ciclo. */
const quickGitLab = () => {
  const hook = () => {
    const P = window.GB?.GitLabSource?.prototype;
    if (!P) return setTimeout(hook, 5);
    P.nextDelay = () => 1200;
    P.due = () => true;
  };
  hook();
};

if (seccion('GitLab'))
{
  const gl = fakeGitLab();
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await page.route('https://gitlab.com/**', gl.handle);
  await page.addInitScript(quickGitLab);

  await step(page, 'conecta un proyecto con subgrupos (gitlab:g/sub/p) y se recuerda', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=gitlab:g/sub/p`);
    await loaded(page);
    const link = await page.evaluate(() => {
      const a = document.querySelector('#repo-link');
      const b = document.querySelector('#repo-badge');
      return { text: a.textContent, href: a.href, badge: b.hidden ? null : b.textContent, banner: !document.querySelector('#token-banner').hidden };
    });
    if (link.text !== 'g/sub/p' || link.href !== 'https://gitlab.com/g/sub/p') throw new Error(`el título dice ${link.text} (${link.href})`);
    if (link.badge !== 'GitLab') throw new Error(`la etiqueta dice ${link.badge}`);
    if (link.banner) throw new Error('muestra el aviso del token de GitHub');
    const saved = await page.evaluate(() => localStorage.getItem('graphbranch:repos'));
    if (saved !== '["gitlab:g/sub/p"]') throw new Error(`se guardó ${saved}`);
  });

  await step(page, 'group:g sigue los proyectos del grupo de GitLab, sin forks ni archivados, con una consulta', async () => {
    // su propio contexto, que se cierra entero (también si el paso falla): cerrar solo la página dejaba el
    // contexto vivo, con el service worker de la app en un proceso más, hasta el final del smoke
    const other = await openPage({ viewport: { width: 1280, height: 800 } });
    try {
      await other.route('https://gitlab.com/**', gl.handle);
      await other.addInitScript(quickGitLab);
      await other.goto(`${base}/index.html?lang=es`);
      await loaded(other);
      await other.fill('#repo-input', 'group:g');
      await other.press('#repo-input', 'Enter');
      await other.waitForSelector('#toasts .toast:has-text("Ahora sigues los repositorios más activos de g")', { timeout: T(15000) });
      const saved = await other.evaluate(() => localStorage.getItem('graphbranch:repos'));
      if (saved !== '["gitlab:g/sub/p"]') throw new Error(`se guardó ${saved}`);
      const lists = gl.calls.filter((c) => c.startsWith('/api/v4/groups/g/projects'));
      if (lists.length !== 1) throw new Error(`consultas de la lista: ${lists.length}`);
    } finally {
      await other.context().close();
    }
  });

  await step(page, 'en 2D, la rama de la MR lleva !5 y su ficha dice MR', async () => {
    await page.click('#view-2d');
    const label = await page.waitForSelector('#graph .head .h-pr', { timeout: T(15000) });
    if ((await label.textContent()) !== '!5') throw new Error(`la etiqueta dice ${await label.textContent()}`);
    const aria = await page.$$eval('#graph .head', (hs) => hs.map((h) => h.getAttribute('aria-label')).join(' | '));
    if (!aria.includes('MR !5')) throw new Error(`etiquetas: ${aria}`);
  });

  await step(page, 'la ficha de la rama de una MR dice qué issues cierra, con una consulta que solo sale al abrirla (ítem 301)', async () => {
    const pedidas = () => gl.calls.filter((c) => c.includes('/closes_issues')).length;
    if (pedidas()) throw new Error('los pidió sin abrir la ficha');
    for (let i = 0; i < 2; i++) {
      await page.keyboard.press('Escape');
      const head = await page.waitForFunction(() => [...document.querySelectorAll('#graph svg .head[role=button]:not(.exit)')].find((h) => h.querySelector('.h-pr')?.textContent === '!5'), null, { timeout: T(10000) });
      await head.asElement().focus();
      await page.keyboard.press('Enter');
      const dice = await page.waitForFunction(() => {
        const e = document.querySelector('#graph .tip:not([hidden]) .tip-closes');
        return e?.textContent && { texto: e.textContent, enlaces: [...e.querySelectorAll('a')].map((a) => a.href) };
      }, null, { timeout: T(5000) }).then((h) => h.jsonValue());
      if (!/^Cierra: #9 Falla <img src=x .* · g\/otro#2 En otro$/.test(dice.texto) || dice.enlaces.join() !== 'https://gitlab.com/g/sub/p/-/work_items/9,https://gitlab.com/g/otro/-/work_items/2') throw new Error(`la ficha dice ${JSON.stringify(dice)}`);
    }
    if (pedidas() !== 1) throw new Error(`${pedidas()} consultas al abrir la ficha dos veces`);
    await page.keyboard.press('Escape');
  });

  await step(page, 'CI de GitLab: la rama por defecto lleva la marca de su último pipeline', async () => {
    await page.waitForSelector('.h-ci.ci-success, .h3-ci.ci-success', { state: 'attached', timeout: T(15000) }); // la vista 2D de este paso puede estar fuera del cuadro
    if (!gl.calls.some((c) => c.startsWith('/api/v4/projects/g%2Fsub%2Fp/pipelines?ref=main'))) throw new Error('no preguntó por los pipelines de main');
  });

  await step(page, 'la salud dice los lenguajes del proyecto, con una consulta que solo sale al abrirla (ítem 295)', async () => {
    const pedidas = () => gl.calls.filter((c) => c === '/api/v4/projects/g%2Fsub%2Fp/languages').length;
    if (pedidas()) throw new Error('los pidió sin abrir la salud');
    await clickMas(page, '#health-btn');
    await page.waitForSelector('#hl-languages .hl-lang', { timeout: T(8000) });
    const langs = await page.$$eval('#hl-languages .hl-lang', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
    if (langs.join(' | ') !== 'TypeScript 74,9 % | Vue 15,1 % | Otros 10 %') throw new Error(`los lenguajes de un proyecto de GitLab: «${langs.join(' | ')}»`);
    if (pedidas() !== 1) throw new Error(`${pedidas()} consultas`);
    await page.waitForSelector('#hl-wanted a.hl-row', { timeout: T(8000) }); // ítem 315
    const pedido = await page.$eval('#hl-wanted a.hl-row', (e) => `${e.textContent} ${e.getAttribute('href')}`);
    if (!/^Modo oscuro👍 \+1: 12 · #9 · .*\/g\/sub\/p\/-\/issues\/9$/.test(pedido)) throw new Error(`lo que más pide la gente, en GitLab: «${pedido}»`);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('#health').open, null, { timeout: T(5000) });
  });

  await step(page, 'lo nuevo llega al panel: un push y la MR fusionada', async () => {
    await page.waitForFunction(() => [...document.querySelectorAll('#feed li')].some((li) => li.textContent.includes('Issue #9 abierto')), null, { timeout: T(15000) }); // del feed de eventos
    gl.push('main', 'fix: arreglo urgente');
    await page.waitForFunction(() => [...document.querySelectorAll('#feed li')].some((li) => li.textContent.includes('fix: arreglo urgente')), null, { timeout: T(15000) });
    gl.merge();
    await page.waitForFunction(() => [...document.querySelectorAll('#feed li')].some((li) => li.textContent.includes('MR !5 fusionado en main')), null, { timeout: T(15000) });
    if (gl.calls.some((c) => /\/repository\/commits\?/.test(c))) throw new Error('pidió el listado de commits, que gitlab.com bloquea sin token');
    // la caja del repo lo nombra con su servicio: pulsar «Conectar» sin tocarla abre este, y no el de GitHub de ese nombre
    const caja = await page.evaluate(() => [document.querySelector('#repo-input').value, document.querySelector('.repo-prefix').offsetParent === null]);
    if (!/^gitlab:/.test(caja[0]) || !caja[1]) throw new Error(`la caja dice ${JSON.stringify(caja)}`);
    const pestanas = await page.locator('.rt').count();
    await page.press('#repo-input', 'Enter');
    if ((await page.locator('.rt').count()) !== pestanas) throw new Error('conectar lo que ya está a la vista abrió otra pestaña');
  });

  await step(page, 'un proyecto que no existe lo dice, y ofrece Ajustes por si es privado', async () => {
    await page.fill('#repo-input', 'https://gitlab.com/g/nada/-/tree/main');
    await page.press('#repo-input', 'Enter');
    await page.waitForSelector('#overlay[data-kind=error]:not([hidden])', { timeout: T(15000) });
    const text = await page.textContent('#overlay');
    if (!text.includes('No se encontró g/nada en GitLab. Si el proyecto es privado')) throw new Error(`el aviso dice ${text}`);
    if (!(await page.locator('#overlay [data-ov=settings]').count())) throw new Error('no ofrece abrir Ajustes');
    // se deja de seguir: si no, al guardar un token se reconectaría y volvería a dar 404
    await page.locator('.rt', { hasText: 'g/nada' }).locator('.rt-close').click();
  }, { allow: /404/ });

  // un repo de GitHub junto a los de GitLab: cada token tiene que ir solo a su servicio
  const gh = fakeGitHub();
  gh.repo('o/r');
  const ghAuths = [];
  await page.unroute('https://api.github.com/**');
  await page.route('https://api.github.com/**', (r) => {
    ghAuths.push(r.request().headers().authorization);
    // con token se prueba primero GraphQL, que la API simulada no tiene: un error que lo dice y la
    // fuente pasa al modo lista
    if (new URL(r.request().url()).pathname === '/graphql') {
      const errors = [{ type: 'FORBIDDEN', message: 'GraphQL no está en la API simulada' }];
      return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ errors }) });
    }
    return gh.handle(r);
  });

  await step(page, 'un proyecto privado pide el token de GitLab en Ajustes, y con él se ve', async () => {
    await page.fill('#repo-input', 'gitlab:g/privado');
    await page.press('#repo-input', 'Enter');
    await page.waitForFunction(() => document.querySelector('#overlay[data-kind=error]:not([hidden])')?.textContent.includes('g/privado'), null, { timeout: T(15000) });
    await page.click('#overlay [data-ov=settings]');
    const focus = await page.evaluate(() => document.activeElement?.id);
    if (focus !== 'gitlab-token-input') throw new Error(`Ajustes abrió con el foco en ${focus}`);
    await page.fill('#gitlab-token-input', GITLAB_TOKEN);
    await page.fill('#token-input', 'ghp_smoke0123456789');
    const from = gl.auths.length;
    await page.click('#settings-form button[type=submit]');
    await page.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'g/privado' && document.querySelector('#overlay').hidden, null, { timeout: T(15000) });
    const badge = await page.textContent('#repo-badge');
    if (badge !== 'GitLab · privado') throw new Error(`la etiqueta dice ${badge}`);
    const saved = await page.evaluate(() => [localStorage.getItem('graphbranch:gitlabToken'), localStorage.getItem('graphbranch:token')]);
    if (saved[0] !== JSON.stringify(GITLAB_TOKEN)) throw new Error(`se guardó ${saved[0]}`);
    const sent = gl.auths.slice(from).filter((a) => a.path.includes('g%2Fprivado'));
    if (!sent.length || sent.some((a) => a.auth !== `Bearer ${GITLAB_TOKEN}`)) throw new Error(`a g/privado fue ${[...new Set(sent.map((a) => a.auth))]}`);
  }, { allow: /40[14]/ });

  await step(page, 'OpenSSF Scorecard de gitlab.com: un proyecto público lo consulta al abrir la salud, una vez y sin el token de GitLab; uno de un subgrupo lo dice sin consultar y uno privado no consulta', async () => {
    // ítem 225: con el token de GitLab ya guardado (el paso anterior), que no tiene que salir a Scorecard
    const asked = [];
    await page.unroute('https://api.scorecard.dev/**');
    await page.route('https://api.scorecard.dev/**', (r) => {
      const u = new URL(r.request().url());
      const h = r.request().headers();
      asked.push({ path: u.pathname, auth: h.authorization || '', referer: h.referer || '', cookie: h.cookie || '' });
      const headers = { 'access-control-allow-origin': '*' };
      if (u.pathname !== '/projects/gitlab.com/g/abierto') return r.fulfill({ status: 404, headers, body: '' }); // sin análisis: como la API, 404 sin cuerpo
      return r.fulfill({ contentType: 'application/json', headers, body: JSON.stringify({ date: new Date().toISOString(), score: 4.6, checks: [{ name: 'Code-Review', score: 2, reason: 'Found 4/20 approved changesets -- score normalized to 2' }, { name: 'Packaging', score: -1, reason: 'packaging workflow not detected' }] }) });
    });
    const open = async (repo) => {
      if (await page.evaluate(() => document.querySelector('#health')?.open)) await page.keyboard.press('Escape');
      await page.fill('#repo-input', `gitlab:${repo}`);
      await page.press('#repo-input', 'Enter');
      await page.waitForFunction((r) => document.querySelector('#repo-link')?.textContent === r && document.querySelector('#overlay').hidden && document.querySelector('#status')?.dataset.state !== 'loading', repo, { timeout: T(15000) });
      await clickMas(page, '#health-btn');
      await page.waitForSelector('#health[open] #hl-dora', { timeout: T(10000) });
    };
    await page.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'g/privado', null, { timeout: T(5000) });
    await clickMas(page, '#health-btn');
    await page.waitForSelector('#health[open] #hl-dora', { timeout: T(10000) });
    await page.waitForTimeout(1000);
    if (await page.$('#hl-scorecard')) throw new Error('un proyecto privado muestra la sección de Scorecard');
    if (asked.length) throw new Error(`el nombre de un proyecto privado salió a Scorecard: ${JSON.stringify(asked)}`);

    await open('g/abierto');
    const score = await page.waitForSelector('#health[open] #hl-scorecard-score', { timeout: T(8000) });
    if (!/^Puntaje: 4,6 de 10, analizado el /.test(await score.textContent())) throw new Error(`el puntaje dice ${await score.textContent()}`);
    const checks = await page.$$eval('#hl-scorecard .hl-checks li', (ls) => ls.map((l) => l.textContent.replace(/[⁨⁩]/g, '')));
    if (JSON.stringify(checks) !== JSON.stringify(['Code-Review: 2 de 10 — Found 4/20 approved changesets -- score normalized to 2'])) throw new Error(`las comprobaciones más bajas: ${JSON.stringify(checks)}`);
    if (asked.length !== 1 || asked[0].path !== '/projects/gitlab.com/g/abierto') throw new Error(`consultas a Scorecard: ${JSON.stringify(asked)}`);
    if (asked[0].auth || asked[0].cookie || asked[0].referer) throw new Error(`la consulta a Scorecard llevó credenciales o la URL de la página: ${JSON.stringify(asked[0])}`);
    if (!gl.auths.some((a) => a.path.includes('g%2Fabierto') && a.auth === `Bearer ${GITLAB_TOKEN}`)) throw new Error('GitLab no recibió el token de la prueba: la prueba no prueba nada');
    await page.keyboard.press('Escape');
    await clickMas(page, '#health-btn');
    await page.waitForSelector('#health[open] #hl-scorecard-score', { timeout: T(5000) });
    await page.waitForTimeout(500);
    if (asked.length !== 1) throw new Error(`al volver a abrir la salud se consultó otra vez: ${asked.length}`);

    await open('g/nuevo');
    const none = await page.waitForSelector('#health[open] #hl-scorecard-none', { timeout: T(8000) });
    const noneText = await none.textContent();
    if (!/todavía no analizó este proyecto\. En gitlab\.com/.test(noneText) || /GitHub/.test(noneText)) throw new Error(`sin análisis dice ${noneText}`);
    if (asked.length !== 2 || asked[1].path !== '/projects/gitlab.com/g/nuevo') throw new Error(`consultas a Scorecard: ${JSON.stringify(asked)}`);

    await page.keyboard.press('Escape');
    await page.locator('.rt', { hasText: 'g/sub/p' }).locator('.rt-main').click();
    await page.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'g/sub/p', null, { timeout: T(10000) });
    await clickMas(page, '#health-btn');
    const sub = await page.waitForSelector('#health[open] #hl-scorecard-subgroup', { timeout: T(8000) });
    if (!/subgrupo de GitLab/.test(await sub.textContent())) throw new Error(`de un subgrupo dice ${await sub.textContent()}`);
    await page.waitForTimeout(500);
    if (asked.length !== 2) throw new Error(`el proyecto de un subgrupo se consultó en Scorecard: ${JSON.stringify(asked.slice(2))}`);
    await page.keyboard.press('Escape');
  }, { allow: /40[14]/ });

  await step(page, 'cada token va solo a su servicio', async () => {
    await page.fill('#repo-input', 'o/r');
    await page.press('#repo-input', 'Enter');
    await page.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'o/r' && document.querySelector('#overlay').hidden, null, { timeout: T(15000) });
    if (!ghAuths.length) throw new Error('no consultó GitHub');
    const toGitHub = new Set(ghAuths);
    const toGitLab = new Set(gl.auths.map((a) => a.auth));
    if ([...toGitHub].some((a) => a !== 'Bearer ghp_smoke0123456789')) throw new Error(`a GitHub fue ${[...toGitHub]}`);
    if ([...toGitLab].some((a) => a && a !== `Bearer ${GITLAB_TOKEN}`)) throw new Error(`a GitLab fue ${[...toGitLab]}`);
  });
  await page.context().close();
}

/* ---------- Codeberg ---------- */

/** codeberg.org simulado para la web: ana/api con main, una rama con dos commits y un PR abierto. */
function fakeCodeberg() {
  const WEB = 'https://codeberg.org/ana/api';
  const commits = new Map();
  const branches = new Map();
  const calls = [];
  const auths = [];
  let n = 0;
  const commit = (branch, title) => {
    const sha = createHash('sha1').update(`cb:${++n}`).digest('hex');
    const parent = branches.get(branch);
    const date = new Date(Date.now() - 3600e3 + n * 1000).toISOString();
    commits.set(sha, { sha, html_url: `${WEB}/commit/${sha}`, parents: parent ? [{ sha: parent }] : [], commit: { message: title, author: { name: 'Bea', date }, committer: { date }, verification: { verified: branch === 'main', reason: branch === 'main' ? 'Bea / 3AA5C34371567BD2' : 'gpg.error.no_gpg_keys_found', signature: 'x', payload: 'x' } }, author: { login: 'bea', avatar_url: null } });
    branches.set(branch, sha);
  };
  for (let i = 0; i < 4; i++) commit('main', `inicio ${i}`);
  branches.set('feature/x', branches.get('main'));
  commit('feature/x', 'feat: primera parte');
  commit('feature/x', 'feat: segunda parte');
  const chain = (sha) => {
    const out = [];
    for (let s = sha; s && commits.has(s); s = commits.get(s).parents[0]?.sha) out.push(commits.get(s));
    return out;
  };
  const json = (body, headers = {}) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', ...headers }, body: JSON.stringify(body) });
  return {
    calls,
    auths,
    handle: (route) => {
      const u = new URL(route.request().url());
      auths.push(route.request().headers().authorization || null);
      const p = u.pathname.replace('/api/v1', '');
      calls.push(p + u.search);
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
      if (p === '/repos/ana/api') return route.fulfill(json({ name: 'api', owner: { login: 'ana' }, default_branch: 'main', html_url: WEB, private: false, description: 'Un repo de Codeberg' }));
      if (p === '/repos/ana/api/branches') return route.fulfill(json([...branches].map(([name, sha]) => ({ name, commit: { id: sha }, protected: name === 'main' }))));
      if (p === '/repos/ana/api/commits') return route.fulfill(json(chain(u.searchParams.get('sha')).slice(0, Number(u.searchParams.get('limit') || 30))));
      const st = /^\/repos\/ana\/api\/commits\/([0-9a-f]{40})\/status$/.exec(p);
      if (st) return route.fulfill(json({ sha: st[1], state: st[1] === branches.get('main') ? 'success' : 'failure', total_count: 1, statuses: [{}] }));
      if (p === '/repos/ana/api/pulls') {
        const pr = { number: 3, title: 'Agrega la función x', html_url: `${WEB}/pulls/3`, state: 'open', head: { ref: 'feature/x', repo: { full_name: 'ana/api' } }, base: { ref: 'main' }, user: { login: 'bea', avatar_url: null }, created_at: new Date().toISOString() };
        return route.fulfill(json(u.searchParams.get('state') === 'open' ? [pr] : []));
      }
      if (p.startsWith('/repos/ana/api/compare/')) return route.fulfill(json({ total_commits: 2, commits: [] }));
      if (p === '/repos/ana/api/tags') return route.fulfill(json([{ name: 'v1.0', commit: { sha: branches.get('main') } }]));
      if (p === '/repos/ana/api/languages') return route.fulfill(json({ Shell: 100, Go: 300 }));
      if (p === '/repos/ana/api/releases') return route.fulfill(json([{ tag_name: 'v1.0', draft: false, published_at: '2026-01-02T00:00:00Z', assets: [{ download_count: 21 }] }]));
      if (p === '/repos/ana/api/milestones') return route.fulfill(json(Array.from({ length: 12 }, (_, i) => ({ id: 70 + i, title: `Hito ${i}`, state: 'open', open_issues: 1, closed_issues: 3, due_on: null }))));
      if (p === '/repos/ana/api/issues') return route.fulfill(json(Array.from({ length: 10 }, (_, i) => ({ number: 20 + i, title: `<b>Issue</b> ${i}`, created_at: '2026-01-02T00:00:00Z', labels: [{ id: 5, name: 'good first issue' }] }))));
      return route.fulfill({ status: 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"not found"}' });
    },
  };
}

if (seccion('Codeberg'))
{
  const cb = fakeCodeberg();
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await page.route('https://codeberg.org/**', cb.handle);

  await step(page, 'conecta un repo de Codeberg (codeberg:ana/api), con su etiqueta y sin token', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=codeberg:ana/api`);
    await loaded(page);
    const link = await page.evaluate(() => {
      const a = document.querySelector('#repo-link');
      const b = document.querySelector('#repo-badge');
      return { text: a.textContent, href: a.href, badge: b.hidden ? null : b.textContent, banner: !document.querySelector('#token-banner').hidden };
    });
    if (link.text !== 'ana/api' || link.href !== 'https://codeberg.org/ana/api') throw new Error(`el título dice ${link.text} (${link.href})`);
    if (link.badge !== 'Codeberg') throw new Error(`la etiqueta dice ${link.badge}`);
    if (link.banner) throw new Error('muestra el aviso del token de GitHub');
    const saved = await page.evaluate(() => localStorage.getItem('graphbranch:repos'));
    if (saved !== '["codeberg:ana/api"]') throw new Error(`se guardó ${saved}`);
    if (cb.auths.some(Boolean)) throw new Error('una consulta a Codeberg llevó un encabezado Authorization');
  });

  await step(page, 'en 2D se ven sus dos ramas y el PR #3', async () => {
    await page.click('#view-2d');
    const label = await page.waitForSelector('#graph .head .h-pr', { timeout: T(15000) });
    if ((await label.textContent()) !== '#3') throw new Error(`la etiqueta dice ${await label.textContent()}`);
    const names = await page.$$eval('#graph .head', (hs) => hs.map((h) => h.getAttribute('aria-label')).join(' | '));
    if (!names.includes('feature/x') || !names.includes('main')) throw new Error(`ramas: ${names}`);
  });

  await step(page, 'un tag de Codeberg lleva su banderín en el grafo (ítem 349)', async () => {
    await page.waitForFunction(() => [...document.querySelectorAll('.tag-text')].some((e) => e.textContent === 'v1.0'), null, { timeout: T(5000) });
  });
  await step(page, 'CI de Codeberg: cada rama lleva la marca del estado de su último commit, con una consulta por rama (ítem 233)', async () => {
    await page.waitForSelector('#graph .h-ci.ci-success', { state: 'attached', timeout: T(15000) });
    await page.waitForSelector('#graph .h-ci.ci-failure', { state: 'attached', timeout: T(15000) });
    const n = cb.calls.filter((c) => c.endsWith('/status')).length;
    if (n !== 2) throw new Error(`${n} consultas de estado para dos ramas`);
  });

  await step(page, 'la ficha de una rama de Codeberg dice la firma de su último commit, con el motivo de GitHub (ítem 247)', async () => {
    const said = (await (await openBranchTip(page, '.tip-sig')).textContent()).trim();
    if (!['✓ Firma verificada', '✗ Firma sin verificar (UNKNOWN_KEY)'].includes(said)) throw new Error(`dice «${said}»`);
    if (cb.calls.some((c) => /verification=false/.test(c))) throw new Error('pidió los commits sin su firma');
    await page.keyboard.press('Escape');
  });

  // ítem 217: Codeberg no da las revisiones de sus PRs, así que la salud no parte el tiempo de ciclo en etapas y lo dice
  // (los 404 son los forks y las líneas por semana, que el GitHub simulado de Codeberg no sirve)
  await step(page, 'la salud dice que Codeberg no da revisiones para partir el tiempo de ciclo', async () => {
    await clickMas(page, '#health-btn');
    await page.waitForSelector('#health[open] #hl-cycle', { timeout: T(5000) });
    const cycle = await page.evaluate(() => ({ text: document.querySelector('#hl-cycle-noreviews')?.textContent || '', stages: document.querySelectorAll('#hl-cycle .hl-line').length }));
    if (!/^Esta fuente no da las revisiones de sus pull requests/.test(cycle.text) || cycle.stages) throw new Error(`el tiempo de ciclo de Codeberg: ${JSON.stringify(cycle)}`);
    await page.click('#health-close');
    await page.waitForSelector('#health:not([open])', { state: 'attached', timeout: T(3000) });
  }, { allow: /404/ });

  await step(page, 'la salud de un repo de Codeberg trae sus lenguajes y sus descargas (ítem 345)', async () => {
    await clickMas(page, '#health-btn');
    await page.waitForSelector('#health[open] #hl-downloads', { timeout: T(5000) });
    const got = await page.evaluate(() => [document.querySelector('#hl-languages')?.textContent || '', document.querySelector('#hl-downloads a')?.href, !!document.querySelector('#hl-downloads-immutable')]);
    if (!/Go.*75/.test(got[0]) || got[1] !== 'https://codeberg.org/ana/api/releases/tag/v1.0' || got[2]) throw new Error(JSON.stringify(got)); // Forgejo no dice si es inmutable (ítem 335)
  }, { allow: /404/ });
  await step(page, 'la salud de un repo de Codeberg trae sus hitos, cada uno a su página, sin nombrar a GitHub (ítem 346)', async () => {
    await page.waitForSelector('#hl-milestones a', { timeout: T(5000) });
    const got = await page.evaluate(() => [document.querySelector('#hl-milestones a').href, document.querySelector('#hl-milestones-more')?.textContent]);
    if (got[0] !== 'https://codeberg.org/ana/api/milestone/70' || got[1] !== '10 de 12 abiertos, primero los de fecha más cercana.') throw new Error(JSON.stringify(got));
  }, { allow: /404/ });
  await step(page, 'la salud de un repo de Codeberg lista sus issues para empezar, con el enlace a todos (ítem 347)', async () => {
    await page.waitForSelector('#hl-starters a', { timeout: T(5000) });
    const got = await page.evaluate(() => [document.querySelector('#hl-starters a').href, document.querySelector('#hl-starters bdi').textContent, document.querySelector('#hl-starters-all')?.href, document.querySelector('#hl-starters-all')?.textContent]);
    if (got[0] !== 'https://codeberg.org/ana/api/issues/29' && got[0] !== 'https://codeberg.org/ana/api/issues/20') throw new Error(JSON.stringify(got));
    if (!got[1].startsWith('<b>') || got[2] !== 'https://codeberg.org/ana/api/issues?state=open&labels=5' || got[3] !== 'Verlos todos') throw new Error(JSON.stringify(got));
    await page.click('#health-close');
    await page.waitForSelector('#health:not([open])', { state: 'attached', timeout: T(3000) });
  }, { allow: /404/ });

  await step(page, 'un repo que no existe lo dice con el texto de Codeberg', async () => {
    await page.fill('#repo-input', 'https://codeberg.org/ana/nada');
    await page.press('#repo-input', 'Enter');
    await page.waitForSelector('#overlay[data-kind=error]:not([hidden])', { timeout: T(15000) });
    const text = await page.textContent('#overlay');
    if (!text.includes('No se encontró ana/nada en Codeberg. Solo se leen repositorios públicos.')) throw new Error(`el aviso dice ${text}`);
    // se deja de seguir: si no, al guardar un token se reconectaría y el 404 caería en el paso siguiente
    await page.locator('.rt', { hasText: 'ana/nada' }).locator('.rt-close').click();
  }, { allow: /404/ });

  await step(page, 'el token de Codeberg de Ajustes va en cada consulta, solo a Codeberg', async () => {
    await page.fill('#repo-input', 'https://codeberg.org/ana/api');
    await page.press('#repo-input', 'Enter');
    await page.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'ana/api' && document.querySelector('#overlay').hidden, null, { timeout: T(15000) });
    await page.click('#settings-btn');
    await page.waitForSelector('#settings[open]', { timeout: T(3000) });
    await page.fill('#codeberg-token-input', 'cb-smoke0123');
    const from = cb.auths.length;
    await page.click('#settings-form button[type=submit]');
    await page.waitForFunction(() => document.querySelector('#overlay').hidden && document.querySelector('#repo-link')?.textContent === 'ana/api', null, { timeout: T(15000) });
    await page.waitForTimeout(500);
    const sent = cb.auths.slice(from);
    if (!sent.length) throw new Error('al guardar el token no se reconectó el repo');
    if (sent.some((a) => a !== 'token cb-smoke0123')) throw new Error(`a Codeberg fue ${[...new Set(sent)]}`);
    const saved = await page.evaluate(() => [localStorage.getItem('graphbranch:codebergToken'), localStorage.getItem('graphbranch:token')]);
    if (saved[0] !== JSON.stringify('cb-smoke0123') || saved[1] !== null) throw new Error(`se guardó ${saved}`);
  });
  await page.context().close();
}

/* ---------- Bitbucket ---------- */

/** api.bitbucket.org simulado para la web: ana/api con main, una rama con dos commits y un PR abierto. */
function fakeBitbucket() {
  const WEB = 'https://bitbucket.org/ana/api';
  const commits = new Map();
  const branches = new Map();
  const calls = [];
  const auths = [];
  let n = 0;
  const commit = (branch, title) => {
    const hash = createHash('sha1').update(`bb:${++n}`).digest('hex');
    const parent = branches.get(branch);
    const date = new Date(Date.now() - 3600e3 + n * 1000).toISOString();
    commits.set(hash, { type: 'commit', hash, date, message: title, parents: parent ? [{ hash: parent }] : [], author: { raw: 'Bea <bea@example.com>', user: { display_name: 'Bea', nickname: 'bea' } }, links: { html: { href: `${WEB}/commits/${hash}` } } });
    branches.set(branch, hash);
  };
  for (let i = 0; i < 4; i++) commit('main', `inicio ${i}`);
  branches.set('feature/x', branches.get('main'));
  commit('feature/x', 'feat: primera parte');
  commit('feature/x', 'feat: segunda parte');
  const chain = (hash) => {
    const out = [];
    for (let s = hash; s && commits.has(s); s = commits.get(s).parents[0]?.hash) out.push(commits.get(s));
    return out;
  };
  const json = (body) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  return {
    calls,
    auths,
    handle: (route) => {
      const u = new URL(route.request().url());
      auths.push(route.request().headers().authorization || null);
      const p = u.pathname.replace('/2.0', '');
      calls.push(p + u.search);
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
      if (p === '/repositories/ana/api') return route.fulfill(json({ slug: 'api', workspace: { slug: 'ana' }, mainbranch: { name: 'main' }, links: { html: { href: WEB } }, is_private: false, description: 'Un repo de Bitbucket' }));
      if (p === '/repositories/ana/api/refs/branches') return route.fulfill(json({ size: branches.size, values: [...branches].map(([name, hash]) => ({ name, target: { hash, date: commits.get(hash).date } })) }));
      if (p === '/repositories/ana/api/refs/tags') return route.fulfill(json({ values: [{ name: 'v1.0-bitbucket', target: { hash: branches.get('main') } }] }));
      const log = p.match(/^\/repositories\/ana\/api\/commits\/(\w+)$/);
      if (log) return route.fulfill(json({ values: chain(log[1]).slice(0, Number(u.searchParams.get('pagelen') || 10)) }));
      if (p === '/repositories/ana/api/pullrequests') {
        const pr = { id: 3, title: 'Agrega la función x', state: 'OPEN', draft: false, links: { html: { href: `${WEB}/pull-requests/3` } }, source: { branch: { name: 'feature/x' }, repository: { full_name: 'ana/api' } }, destination: { branch: { name: 'main' } }, author: { display_name: 'Bea', nickname: 'bea' }, created_on: new Date().toISOString() };
        return route.fulfill(json({ values: [pr] }));
      }
      return route.fulfill({ status: 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"type":"error","error":{"message":"not found"}}' });
    },
  };
}

if (seccion('Bitbucket'))
{
  const bb = fakeBitbucket();
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await page.route('https://api.bitbucket.org/**', bb.handle);

  await step(page, 'conecta un repo de Bitbucket (bitbucket:ana/api), con su etiqueta y sin token', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=bitbucket:ana/api`);
    await loaded(page);
    const link = await page.evaluate(() => {
      const a = document.querySelector('#repo-link');
      const b = document.querySelector('#repo-badge');
      return { text: a.textContent, href: a.href, badge: b.hidden ? null : b.textContent, banner: !document.querySelector('#token-banner').hidden };
    });
    if (link.text !== 'ana/api' || link.href !== 'https://bitbucket.org/ana/api') throw new Error(`el título dice ${link.text} (${link.href})`);
    if (link.badge !== 'Bitbucket') throw new Error(`la etiqueta dice ${link.badge}`);
    if (link.banner) throw new Error('muestra el aviso del token de GitHub');
    const saved = await page.evaluate(() => localStorage.getItem('graphbranch:repos'));
    if (saved !== '["bitbucket:ana/api"]') throw new Error(`se guardó ${saved}`);
    if (bb.auths.some(Boolean)) throw new Error('una consulta a Bitbucket llevó un encabezado Authorization');
  });

  await step(page, 'en 2D se ven sus dos ramas y el PR #3', async () => {
    await page.click('#view-2d');
    const label = await page.waitForSelector('#graph .head .h-pr', { timeout: T(15000) });
    if ((await label.textContent()) !== '#3') throw new Error(`la etiqueta dice ${await label.textContent()}`);
    const names = await page.$$eval('#graph .head', (hs) => hs.map((h) => h.getAttribute('aria-label')).join(' | '));
    if (!names.includes('feature/x') || !names.includes('main')) throw new Error(`ramas: ${names}`);
  });

  await step(page, 'un repo que no existe lo dice con el texto de Bitbucket', async () => {
    await page.fill('#repo-input', 'https://bitbucket.org/ana/nada');
    await page.press('#repo-input', 'Enter');
    await page.waitForSelector('#overlay[data-kind=error]:not([hidden])', { timeout: T(15000) });
    const text = await page.textContent('#overlay');
    if (!text.includes('No se encontró ana/nada en Bitbucket. Solo se leen repositorios públicos.')) throw new Error(`el aviso dice ${text}`);
    // se deja de seguir: si no, al guardar un token se reconectaría y el 404 caería en el paso siguiente
    await page.locator('.rt', { hasText: 'ana/nada' }).locator('.rt-close').click();
  }, { allow: /404/ });

  await step(page, 'el token de Bitbucket de Ajustes va en cada consulta, solo a Bitbucket', async () => {
    await page.fill('#repo-input', 'https://bitbucket.org/ana/api');
    await page.press('#repo-input', 'Enter');
    await page.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'ana/api' && document.querySelector('#overlay').hidden, null, { timeout: T(15000) });
    await page.click('#settings-btn');
    await page.waitForSelector('#settings[open]', { timeout: T(3000) });
    await page.fill('#bitbucket-token-input', 'bb-smoke0123');
    const from = bb.auths.length;
    await page.click('#settings-form button[type=submit]');
    await page.waitForFunction(() => document.querySelector('#overlay').hidden && document.querySelector('#repo-link')?.textContent === 'ana/api', null, { timeout: T(15000) });
    await page.waitForTimeout(500);
    const sent = bb.auths.slice(from);
    if (!sent.length) throw new Error('al guardar el token no se reconectó el repo');
    if (sent.some((a) => a !== 'Bearer bb-smoke0123')) throw new Error(`a Bitbucket fue ${[...new Set(sent)]}`);
    const saved = await page.evaluate(() => [localStorage.getItem('graphbranch:bitbucketToken'), localStorage.getItem('graphbranch:token')]);
    if (saved[0] !== JSON.stringify('bb-smoke0123') || saved[1] !== null) throw new Error(`se guardó ${saved}`);
  });
  await page.context().close();
}

/* ---------- Azure DevOps ---------- */

/** dev.azure.com simulado para la web: acme/web/api con main, una rama con dos commits y un PR activo. La lista de commits no trae los padres, como la real. */
function fakeAzure() {
  const WEB = 'https://dev.azure.com/acme/web/_git/api';
  const REPO = '/acme/web/_apis/git/repositories/api';
  const commits = new Map();
  const branches = new Map();
  const calls = [];
  const auths = [];
  let n = 0;
  const commit = (branch, title) => {
    const commitId = createHash('sha1').update(`az:${++n}`).digest('hex');
    const date = new Date(Date.now() - 3600e3 + n * 1000).toISOString();
    commits.set(commitId, { commitId, author: { name: 'Bea', date }, committer: { name: 'Bea', date }, comment: title, parents: branches.has(branch) ? [branches.get(branch)] : [] });
    branches.set(branch, commitId);
  };
  for (let i = 0; i < 4; i++) commit('main', `inicio ${i}`);
  branches.set('feature/x', branches.get('main'));
  commit('feature/x', 'feat: primera parte');
  commit('feature/x', 'feat: segunda parte');
  const chain = (id) => {
    const out = [];
    for (let s = id; s && commits.has(s); s = commits.get(s).parents[0]) out.push(commits.get(s));
    return out;
  };
  const json = (body) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  const az = {
    calls,
    auths,
    reject: false, // el servicio rechaza el token: 401 en cada consulta con Authorization
    handle: (route) => {
      const u = new URL(route.request().url());
      auths.push(route.request().headers().authorization || null);
      calls.push(u.pathname + u.search);
      const p = u.pathname;
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type' } });
      if (az.reject && route.request().headers().authorization) return route.fulfill({ status: 401, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"TF400813: The user is not authorized to access this resource."}' });
      if (p === REPO) return route.fulfill(json({ id: 'r1', name: 'api', webUrl: WEB, defaultBranch: 'refs/heads/main', project: { name: 'web', visibility: 'public', description: 'Un repo de Azure DevOps' } }));
      if (p === `${REPO}/refs` && u.searchParams.get('filter') === 'tags/') return route.fulfill(json({ count: 1, value: [{ name: 'refs/tags/v1.0-azure', objectId: 'a'.repeat(40), peeledObjectId: branches.get('main') }] })); // anotado: el commit es el pelado
      if (p === `${REPO}/refs`) return route.fulfill(json({ count: branches.size, value: [...branches].map(([name, objectId]) => ({ name: `refs/heads/${name}`, objectId })) }));
      if (p === `${REPO}/commits`) {
        const list = chain(u.searchParams.get('searchCriteria.itemVersion.version')).slice(0, Number(u.searchParams.get('searchCriteria.$top') || 100)).map(({ parents, ...c }) => c);
        return route.fulfill(json({ count: list.length, value: list }));
      }
      if (p === `${REPO}/stats/branches`) return route.fulfill(json({ name: u.searchParams.get('name'), aheadCount: 2, behindCount: 0, isBaseVersion: false, commit: { commitId: branches.get(u.searchParams.get('name')) } })); // ítem 344
      const chg = p.match(/\/repositories\/api\/commits\/(\w+)\/changes$/);
      if (chg && commits.has(chg[1])) return route.fulfill(json({ changes: [{ changeType: 'edit', item: { path: '/src/azure-cambio.js' } }, { changeType: 'add', item: { path: '/docs/nuevo.md' } }], allChangesIncluded: true }));
      const one = p.match(/\/repositories\/api\/commits\/(\w+)$/);
      if (one && commits.has(one[1])) return route.fulfill(json(commits.get(one[1])));
      if (p === `${REPO}/pullrequests`) {
        const pr = { pullRequestId: 3, title: 'Agrega la función x', status: 'active', isDraft: false, sourceRefName: 'refs/heads/feature/x', targetRefName: 'refs/heads/main', createdBy: { displayName: 'Bea', uniqueName: 'bea@example.com' }, creationDate: new Date().toISOString(), reviewers: [{ displayName: 'Cy', vote: 10 }, { displayName: 'Di', vote: -5 }, { displayName: 'Ed', vote: 0 }] };
        return route.fulfill(json({ count: 1, value: [pr] }));
      }
      return route.fulfill({ status: 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"TF401019: The Git repository does not exist or you do not have permissions."}' });
    },
  };
  return az;
}

if (seccion('Azure DevOps'))
{
  const az = fakeAzure();
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await page.route('https://dev.azure.com/**', az.handle);

  await step(page, 'conecta un repo de Azure DevOps (azure:acme/web/api), con su etiqueta y sin token', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=azure:acme/web/api`);
    await loaded(page);
    const link = await page.evaluate(() => {
      const a = document.querySelector('#repo-link');
      const b = document.querySelector('#repo-badge');
      return { text: a.textContent, href: a.href, badge: b.hidden ? null : b.textContent, banner: !document.querySelector('#token-banner').hidden };
    });
    if (link.text !== 'acme/web/api' || link.href !== 'https://dev.azure.com/acme/web/_git/api') throw new Error(`el título dice ${link.text} (${link.href})`);
    if (link.badge !== 'Azure DevOps') throw new Error(`la etiqueta dice ${link.badge}`);
    if (link.banner) throw new Error('muestra el aviso del token de GitHub');
    const saved = await page.evaluate(() => localStorage.getItem('graphbranch:repos'));
    if (saved !== '["azure:acme/web/api"]') throw new Error(`se guardó ${saved}`);
    if (az.auths.some(Boolean)) throw new Error('una consulta a Azure DevOps llevó un encabezado Authorization');
  });

  await step(page, 'en 2D se ven sus dos ramas y el PR #3', async () => {
    await page.click('#view-2d');
    const label = await page.waitForSelector('#graph .head .h-pr', { timeout: T(15000) });
    if ((await label.textContent()) !== '#3') throw new Error(`la etiqueta dice ${await label.textContent()}`);
    const names = await page.$$eval('#graph .head', (hs) => hs.map((h) => h.getAttribute('aria-label')).join(' | '));
    if (!names.includes('feature/x') || !names.includes('main')) throw new Error(`ramas: ${names}`);
  });

  await step(page, 'los tags de Azure DevOps (refs?filter=tags/, el anotado por su commit pelado) salen como bandera en el grafo', async () => {
    await page.waitForSelector('#graph .tag-flag .tag-text', { timeout: T(15000) });
    const text = await page.$eval('#graph .tag-flag .tag-text', (n) => n.textContent);
    if (text !== 'v1.0-azure') throw new Error(`la bandera dice ${text}`);
    if (!az.calls.some((c) => c.includes('filter=tags/'))) throw new Error('no pidió refs?filter=tags/');
  });

  await step(page, 'la ficha de la rama con PR de Azure DevOps lista sus revisores con el voto', async () => {
    const head = await page.$('#graph svg .head[role=button][aria-label*="feature/x"]');
    if (!head) throw new Error('no está la cabeza de feature/x');
    await head.focus();
    await page.keyboard.press('Enter');
    const row = await page.waitForSelector('#graph .tip .tip-reviewers', { timeout: T(5000) });
    const text = await row.textContent();
    if (text !== 'Revisores: Cy (aprobó), Di (espera al autor), Ed') throw new Error(`la ficha dice ${text}`);
    await page.keyboard.press('Escape');
  });

  await step(page, 'cambios de un commit de Azure DevOps: la ficha abre el panel con sus archivos (commits/{id}/changes)', async () => {
    const heads = await page.$$('#graph svg .head[role=button]');
    await heads[0].focus();
    await page.keyboard.press('Enter');
    const btn = await page.waitForSelector('#graph .tip .tip-diff', { timeout: T(5000) });
    await btn.focus();
    await page.keyboard.press('Enter');
    await page.waitForSelector('#diff-panel:not([hidden]) .df-file', { timeout: T(5000) });
    const names = await page.$$eval('#diff-panel .df-jump', (b) => b.map((x) => x.textContent).join(' | '));
    if (!names.includes('azure-cambio.js') || !names.includes('nuevo.md')) throw new Error(`archivos del panel: ${names}`);
    if (!az.calls.some((c) => /\/commits\/\w+\/changes\?/.test(c))) throw new Error('no pidió commits/{id}/changes');
    await page.keyboard.press('Escape');
  });

  await step(page, 'el token de Azure DevOps de Ajustes va en cada consulta como Basic, solo a dev.azure.com', async () => {
    await page.click('#settings-btn');
    await page.waitForSelector('#settings[open]', { timeout: T(3000) });
    await page.fill('#azure-token-input', 'az-smoke0123');
    const from = az.auths.length;
    await page.click('#settings-form button[type=submit]');
    await page.waitForFunction(() => document.querySelector('#overlay').hidden && document.querySelector('#repo-link')?.textContent === 'acme/web/api', null, { timeout: T(15000) });
    await page.waitForTimeout(500);
    const sent = az.auths.slice(from);
    const want = `Basic ${Buffer.from(':az-smoke0123').toString('base64')}`;
    if (!sent.length) throw new Error('al guardar el token no se reconectó el repo');
    if (sent.some((a) => a !== want)) throw new Error(`a Azure DevOps fue ${[...new Set(sent)]}`);
    const saved = await page.evaluate(() => [localStorage.getItem('graphbranch:azureToken'), localStorage.getItem('graphbranch:token')]);
    if (saved[0] !== JSON.stringify('az-smoke0123') || saved[1] !== null) throw new Error(`se guardó ${saved}`);
  });

  await step(page, 'si Azure DevOps rechaza el token, el aviso lo dice y lleva a Ajustes', async () => {
    az.reject = true;
    await page.click('#settings-btn');
    await page.waitForSelector('#settings[open]', { timeout: T(3000) });
    await page.fill('#azure-token-input', 'az-vencido');
    await page.click('#settings-form button[type=submit]');
    await page.waitForSelector('#overlay[data-kind=error]:not([hidden])', { timeout: T(15000) });
    const text = await page.textContent('#overlay');
    if (!text.includes('El token de Azure DevOps no es válido')) throw new Error(`el aviso dice ${text}`);
    az.reject = false;
    await page.click('#settings-btn');
    await page.waitForSelector('#settings[open]', { timeout: T(3000) });
    await page.click('#token-clear');
    await page.click('#settings-form button[type=submit]');
    await page.waitForFunction(() => document.querySelector('#overlay').hidden && document.querySelector('#repo-link')?.textContent === 'acme/web/api', null, { timeout: T(15000) });
  }, { allow: /401/ });

  await step(page, 'se acepta pegar la URL de dev.azure.com y un repo que no existe lo dice con el texto de Azure DevOps', async () => {
    await page.fill('#repo-input', 'https://dev.azure.com/acme/web/_git/nada');
    await page.press('#repo-input', 'Enter');
    await page.waitForSelector('#overlay[data-kind=error]:not([hidden])', { timeout: T(15000) });
    const text = await page.textContent('#overlay');
    if (!text.includes('No se encontró acme/web/nada en Azure DevOps. Solo se leen proyectos públicos.')) throw new Error(`el aviso dice ${text}`);
  }, { allow: /404/ });
  await page.context().close();
}

/* ---------- Hub de Hugging Face ---------- */

/** huggingface.co simulado para la web: el modelo ana/modelo con main (4 commits, un tag) y una rama de dos commits. Como el
    Hub real, la lista de commits no trae los padres y se pagina con la cabecera `Link` (aquí, de a 3: así se ve la segunda
    página), y un modelo que no existe responde 401. El dataset ana/modelo (homónimo del modelo) es el mismo repo bajo
    `/api/datasets/`, la ruta de su tipo. */
function fakeHub() {
  const API = /^\/api\/(?:models|datasets)\/ana\/modelo/;
  const commits = new Map();
  const branches = new Map();
  const calls = [];
  const auths = [];
  let n = 0;
  const commit = (branch, title) => {
    const id = createHash('sha1').update(`hf:${++n}`).digest('hex');
    const date = new Date(Date.now() - 3600e3 + n * 1000).toISOString();
    commits.set(id, { id, title, message: '', authors: [{ user: 'bea', avatar: 'https://cdn-avatars.huggingface.co/v1/production/uploads/bea.png' }], date, parent: branches.get(branch) || null });
    branches.set(branch, id);
  };
  for (let i = 0; i < 4; i++) commit('main', `inicio ${i}`);
  const tagged = [...commits.keys()][1];
  branches.set('feature/x', branches.get('main'));
  commit('feature/x', 'feat: primera parte');
  commit('feature/x', 'feat: segunda parte');
  const cors = { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'Link,X-Total-Count' };
  const json = (body, headers = {}) => ({ status: 200, contentType: 'application/json', headers: { ...cors, ...headers }, body: JSON.stringify(body) });
  return {
    calls,
    auths,
    handle: (route) => {
      const u = new URL(route.request().url());
      auths.push(route.request().headers().authorization || null);
      calls.push(u.pathname + u.search);
      const p = u.pathname;
      const rest = API.test(p) && !/vencido/.test(route.request().headers().authorization || '') ? p.replace(API, '') : null;
      if (rest === '') return route.fulfill(json({ _id: 'x', id: 'ana/modelo', private: false }));
      if (rest === '/refs') return route.fulfill(json({ tags: [{ name: 'v1.0-hf', ref: 'refs/tags/v1.0-hf', targetCommit: tagged }], branches: [...branches].map(([name, targetCommit]) => ({ name, ref: `refs/heads/${name}`, targetCommit })), converts: [] }));
      const m = rest?.match(/^\/commits\/([^/]+)$/);
      if (m && commits.has(decodeURIComponent(m[1]))) {
        const all = [];
        for (let s = decodeURIComponent(m[1]); s && commits.has(s); s = commits.get(s).parent) all.push(commits.get(s));
        const page = Number(u.searchParams.get('p') || 0);
        const list = all.slice(page * 3, page * 3 + 3).map(({ parent, ...c }) => c);
        const next = (page + 1) * 3 < all.length ? { link: `<https://huggingface.co${p}?p=${page + 1}&limit=${u.searchParams.get('limit')}>; rel="next"` } : {};
        return route.fulfill(json(list, { 'x-total-count': String(all.length), ...next }));
      }
      return route.fulfill({ status: 401, contentType: 'application/json', headers: cors, body: '{"error":"Invalid username or password."}' });
    },
  };
}

if (seccion('Hugging Face'))
{
  const hf = fakeHub();
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await page.route('https://huggingface.co/**', hf.handle);

  await step(page, 'conecta un modelo del Hub de Hugging Face (huggingface:ana/modelo), con su etiqueta y sin token', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=huggingface:ana/modelo`);
    await loaded(page);
    const link = await page.evaluate(() => {
      const a = document.querySelector('#repo-link');
      const b = document.querySelector('#repo-badge');
      return { text: a.textContent, href: a.href, badge: b.hidden ? null : b.textContent, banner: !document.querySelector('#token-banner').hidden };
    });
    if (link.text !== 'ana/modelo' || link.href !== 'https://huggingface.co/ana/modelo') throw new Error(`el título dice ${link.text} (${link.href})`);
    if (link.badge !== 'Hugging Face') throw new Error(`la etiqueta dice ${link.badge}`);
    if (link.banner) throw new Error('muestra el aviso del token de GitHub');
    const saved = await page.evaluate(() => localStorage.getItem('graphbranch:repos'));
    if (saved !== '["huggingface:ana/modelo"]') throw new Error(`se guardó ${saved}`);
    if (hf.auths.some(Boolean)) throw new Error('una consulta al Hub llevó un encabezado Authorization');
  });

  await step(page, 'en 2D se ven sus dos ramas, su historia de dos páginas (cabecera Link) y el tag de refs', async () => {
    await page.click('#view-2d');
    await page.waitForSelector('#graph .tag-flag .tag-text', { timeout: T(15000) });
    const text = await page.$eval('#graph .tag-flag .tag-text', (n) => n.textContent);
    if (text !== 'v1.0-hf') throw new Error(`la bandera dice ${text}`);
    const names = await page.$$eval('#graph .head', (hs) => hs.map((h) => h.getAttribute('aria-label')).join(' | '));
    if (!names.includes('feature/x') || !names.includes('main')) throw new Error(`ramas: ${names}`);
    if (!hf.calls.some((c) => /\/commits\/[0-9a-f]{40}\?p=1&limit=41$/.test(c))) throw new Error(`no siguió la página de Link: ${hf.calls.join(', ')}`);
    const nodes = await page.$$eval('#graph .node', (ns) => ns.length);
    if (nodes !== 6) throw new Error(`dibuja ${nodes} commits (son 6)`);
  });

  await step(page, 'la URL de un dataset del Hub abre el suyo en otra pestaña, con su tipo en el nombre, su enlace y su clave', async () => {
    await page.fill('#repo-input', 'https://huggingface.co/datasets/ana/modelo');
    await page.press('#repo-input', 'Enter');
    await page.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'datasets/ana/modelo', null, { timeout: T(15000) });
    const r = await page.evaluate(() => ({
      href: document.querySelector('#repo-link').href,
      badge: document.querySelector('#repo-badge').textContent,
      tabs: document.querySelectorAll('#repo-tabs .rt').length,
      saved: localStorage.getItem('graphbranch:repos'),
    }));
    if (r.href !== 'https://huggingface.co/datasets/ana/modelo') throw new Error(`el enlace va a ${r.href}`);
    if (r.badge !== 'Hugging Face') throw new Error(`la etiqueta dice ${r.badge}`);
    if (r.tabs !== 2) throw new Error(`hay ${r.tabs} pestañas: el dataset no es el modelo homónimo`);
    if (r.saved !== '["huggingface:ana/modelo","huggingface:datasets/ana/modelo"]') throw new Error(`se guardó ${r.saved}`);
    await page.waitForFunction(() => document.querySelectorAll('#graph .node').length === 6, null, { timeout: T(15000) });
    if (!hf.calls.some((c) => c.startsWith('/api/datasets/ana/modelo/refs'))) throw new Error(`no consultó la ruta de los datasets: ${hf.calls.join(', ')}`);
  });

  await step(page, 'se acepta pegar la URL de huggingface.co y un modelo que no existe lo dice con el texto de Hugging Face', async () => {
    await page.fill('#repo-input', 'https://huggingface.co/ana/nada');
    await page.press('#repo-input', 'Enter');
    await page.waitForSelector('#overlay[data-kind=error]:not([hidden])', { timeout: T(15000) });
    const text = await page.textContent('#overlay');
    if (!text.includes('No se encontró ana/nada en Hugging Face. Si es privado o de acceso restringido, pon en Ajustes un token que lo vea.')) throw new Error(`el aviso dice ${text}`);
    await page.click('#overlay [data-ov=settings]');
    await page.waitForSelector('#settings[open]', { timeout: T(3000) });
    const id = await page.evaluate(() => document.activeElement?.id);
    if (id !== 'hf-token-input') throw new Error(`Ajustes se abre en ${id}, no en el token de Hugging Face`);
    await page.keyboard.press('Escape');
  }, { allow: /401/ });

  await step(page, 'el token de Hugging Face de Ajustes va en cada consulta como Bearer, solo a huggingface.co, y si lo rechaza el aviso lo dice (ítem 235)', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=huggingface:ana/modelo`);
    await loaded(page);
    await page.click('#settings-btn');
    await page.waitForSelector('#settings[open]', { timeout: T(3000) });
    await page.fill('#hf-token-input', 'hf_smoke0123');
    const from = hf.auths.length;
    await page.click('#settings-form button[type=submit]');
    for (let i = 0; i < 100 && hf.auths.length === from; i++) await page.waitForTimeout(100);
    await page.waitForFunction(() => document.querySelector('#overlay').hidden && document.querySelector('#repo-link')?.textContent === 'ana/modelo', null, { timeout: T(15000) });
    const sent = hf.auths.slice(from);
    if (!sent.length) throw new Error('al guardar el token no se reconectó el repo');
    if (sent.some((a) => a !== 'Bearer hf_smoke0123')) throw new Error(`al Hub fue ${[...new Set(sent)]}`);
    const saved = await page.evaluate(() => [localStorage.getItem('graphbranch:hfToken'), localStorage.getItem('graphbranch:token')]);
    if (saved[0] !== JSON.stringify('hf_smoke0123') || saved[1] !== null) throw new Error(`se guardó ${saved}`);
    await page.click('#settings-btn');
    await page.waitForSelector('#settings[open]', { timeout: T(3000) });
    await page.fill('#hf-token-input', 'hf_vencido');
    await page.click('#settings-form button[type=submit]');
    await page.waitForSelector('#overlay[data-kind=error]:not([hidden])', { timeout: T(15000) });
    const text = await page.textContent('#overlay');
    if (!text.includes('El token de Hugging Face no es válido')) throw new Error(`el aviso dice ${text}`);
    await page.click('#settings-btn');
    await page.waitForSelector('#settings[open]', { timeout: T(3000) });
    await page.click('#token-clear');
    await page.click('#settings-form button[type=submit]');
    await page.waitForFunction(() => document.querySelector('#overlay').hidden && document.querySelector('#repo-link')?.textContent === 'ana/modelo', null, { timeout: T(15000) });
    if (await page.evaluate(() => localStorage.getItem('graphbranch:hfToken'))) throw new Error('quitar el token no lo borró');
  }, { allow: /401/ });
  await page.context().close();
}

if (seccion('Perfiles'))
{
  // con el Hub simulado, y con un token de GitHub: si un perfil nuevo importara la cuenta, la consulta a api.github.com
  // quedaría en los errores de la página
  const hf = fakeHub();
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await page.route('https://huggingface.co/**', hf.handle);
  const stored = (p) => p.evaluate(() => ({ repos: localStorage.getItem('graphbranch:repos'), profiles: JSON.parse(localStorage.getItem('graphbranch:profiles')) }));
  const settings = async (p) => {
    await p.click('#settings-btn');
    await p.waitForSelector('#settings[open]', { timeout: T(3000) });
  };

  await step(page, 'crear un perfil en Ajustes guarda los repos de ahora en «Principal» y abre el nuevo vacío, sin importar la cuenta (ítem 215)', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=huggingface:ana/modelo&repo=huggingface:datasets/ana/modelo`);
    await loaded(page);
    await page.evaluate(() => localStorage.setItem('graphbranch:token', JSON.stringify('ghp_smoke')));
    await settings(page);
    if (await page.locator('#profiles-list').isVisible()) throw new Error('hay una lista de perfiles sin haber creado ninguno');
    await page.fill('#profile-name', '  ');
    await page.click('#profile-add');
    const vacio = await page.$eval('#profile-name', (n) => [n.validationMessage, document.activeElement === n]);
    if (vacio.join() !== 'Escribe un nombre para el perfil.,true') throw new Error('sin nombre no dice qué falta: ' + vacio);
    await page.fill('#profile-name', 'Trabajo');
    if (await page.$eval('#profile-name', (n) => !n.checkValidity())) throw new Error('con el nombre puesto sigue el aviso');
    await Promise.all([page.waitForNavigation({ timeout: T(15000) }), page.press('#profile-name', 'Enter')]);
    await loaded(page);
    const url = new URL(page.url());
    if (url.searchParams.has('repo') || url.searchParams.get('lang') !== 'es') throw new Error(`la dirección quedó en ${url.search}`);
    const s = await stored(page);
    if (s.repos !== null) throw new Error(`el perfil nuevo no está vacío: ${s.repos}`);
    const [main, work] = s.profiles.list;
    if (main.name !== 'Principal' || main.repos.length !== 2 || work.name !== 'Trabajo' || s.profiles.active !== work.id) throw new Error(`se guardó ${JSON.stringify(s.profiles)}`);
    if (JSON.stringify(s.profiles).includes('ghp_')) throw new Error('un token entró en los perfiles');
    // desde aquí, la cuenta ya importada: el principal, que sí la importa, no consulta GitHub
    await page.evaluate(() => localStorage.setItem('graphbranch:mine', JSON.stringify({ owners: [] })));
  });

  await step(page, 'cada perfil abre sus propias pestañas, desde Ajustes y desde la paleta de comandos', async () => {
    await page.fill('#repo-input', 'huggingface:spaces/ana/otro');
    await page.press('#repo-input', 'Enter');
    await page.waitForFunction(() => /spaces/.test(localStorage.getItem('graphbranch:repos') || ''), null, { timeout: T(15000) });
    await settings(page);
    const rows = await page.$$eval('#profiles-list li', (ls) => ls.map((l) => `${l.querySelector('input').value}:${[...l.querySelectorAll('button')].map((b) => b.textContent + (b.disabled ? '*' : '')).join(',')}`).join(' '));
    if (rows !== 'Principal:Usar Trabajo:En uso*') throw new Error(`las filas dicen ${rows}`);
    await Promise.all([page.waitForNavigation({ timeout: T(15000) }), page.click('#profiles-list li:first-child .profile-use')]);
    await loaded(page);
    const got = (await stored(page)).repos;
    if (got !== '["huggingface:ana/modelo","huggingface:datasets/ana/modelo"]') throw new Error(`volvió con ${got}`);
    await page.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length === 2, null, { timeout: T(5000) });
    await page.keyboard.press('Control+k');
    await page.fill('#cmdk-input', 'perfil trab');
    if ((await page.textContent('#cmdk-list .ck-opt')) !== 'Perfil: Trabajo') throw new Error('la paleta no ofrece el otro perfil');
    await Promise.all([page.waitForNavigation({ timeout: T(15000) }), page.keyboard.press('Enter')]);
    await page.waitForSelector('#settings-btn', { timeout: T(15000) });
    await page.waitForFunction(() => localStorage.getItem('graphbranch:repos') === '["huggingface:spaces/ana/otro"]', null, { timeout: T(5000) });
  }, { allow: /401/ });

  await step(page, 'con dos ventanas, la que quedó en el perfil anterior no le escribe sus repos al nuevo, y lo dice', async () => {
    const other = await page.context().newPage();
    await other.route('https://huggingface.co/**', hf.handle);
    await other.route('https://api.github.com/**', (r) => (page.errors.push(`se consultó ${r.request().url()}`), r.abort()));
    await other.goto(`${base}/index.html?lang=es`);
    await other.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'spaces/ana/otro', null, { timeout: T(15000) });
    await settings(page);
    await Promise.all([page.waitForNavigation({ timeout: T(15000) }), page.click('#profiles-list li:first-child .profile-use')]);
    await loaded(page);
    await other.waitForFunction(() => /Se cambió de perfil en otra ventana/.test(document.body.textContent) && !new URL(location.href).searchParams.has('repo'), null, { timeout: T(5000) });
    await other.fill('#repo-input', 'huggingface:ana/modelo');
    await other.press('#repo-input', 'Enter');
    await other.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'ana/modelo', null, { timeout: T(15000) });
    const s = await stored(page);
    if (s.repos !== '["huggingface:ana/modelo","huggingface:datasets/ana/modelo"]') throw new Error(`la otra ventana escribió ${s.repos}`);
    if (s.profiles.list[1].repos.join() !== 'huggingface:spaces/ana/otro') throw new Error(`Trabajo quedó en ${s.profiles.list[1].repos}`);
    await other.reload();
    await other.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length === 2, null, { timeout: T(15000) });
    await other.close();
  }, { allow: /401/ });

  await step(page, 'el nombre se cambia en su fila, y al quitar el que sobra el principal sigue guardando lo que se sigue', async () => {
    await settings(page);
    await page.fill('#profiles-list li:last-child .profile-rename', 'Oficina');
    await page.press('#profiles-list li:last-child .profile-rename', 'Enter');
    if (!(await page.locator('#settings').evaluate((d) => d.open))) throw new Error('Intro en el nombre guardó Ajustes');
    if ((await stored(page)).profiles.list[1].name !== 'Oficina') throw new Error('el nombre no se guardó');
    let asked = '';
    page.once('dialog', (d) => ((asked = d.message()), d.accept()));
    await page.click('#profiles-list li:last-child .profile-remove');
    if (!asked.includes('Oficina')) throw new Error(`preguntó «${asked}»`);
    const s = await stored(page);
    if (s.profiles.list.length !== 1 || !/datasets/.test(s.repos)) throw new Error(`quedó ${JSON.stringify(s)}`);
    await page.click('#settings-cancel');
    await page.fill('#repo-input', 'huggingface:spaces/ana/otro');
    await page.press('#repo-input', 'Enter');
    await page.waitForFunction(() => /spaces/.test(localStorage.getItem('graphbranch:repos') || ''), null, { timeout: T(15000) });
    await page.reload();
    await page.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length === 3, null, { timeout: T(15000) });
  }, { allow: /401/ });
  await page.context().close();
}

if (seccion('Proyectos'))
{
  const gh = fakeGitHub();
  for (const r of ['o/web', 'o/api', 'o/notas', 'x/suelto']) gh.repo(r);
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await page.unroute('https://api.github.com/**');
  await page.route('https://api.github.com/**', gh.handle);
  await page.addInitScript(quickCycles);
  /** La fila de pestañas como se ve: los rótulos entre corchetes y los repos. */
  const row = () => page.$$eval('#repo-tabs > *', (els) => els.map((e) => (e.matches('.rt') ? e.querySelector('.rt-name').textContent : `[${e.textContent}]`)).join(' '));
  const cards = () => page.$$eval('#all-grid .rc-card', (els) => els.map((e) => e.dataset.key).join(' '));
  const live = (n) => page.waitForFunction((k) => [...document.querySelectorAll('#repo-tabs .rt')].filter((t) => t.dataset.state === 'live').length === k, n, { timeout: T(20000) });

  await step(page, 'proyectos: con los repos marcados y un nombre se crea uno, y las pestañas quedan agrupadas con su rótulo', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=o/web&repo=x/suelto&repo=o/notas&repo=o/api`);
    await loaded(page);
    await live(4);
    if (await page.locator('#group-pick').isVisible()) throw new Error('hay un selector de proyecto sin haber creado ninguno');
    if ((await row()) !== 'o/web x/suelto o/notas o/api') throw new Error(`sin proyectos cambia el orden: ${await row()}`);
    await page.click('#group-btn');
    await page.waitForSelector('#groups[open]', { timeout: T(3000) });
    await page.press('#group-name', 'Enter');
    if ((await page.$eval('#group-name', (n) => n.validationMessage)) !== 'Escribe un nombre para el proyecto.') throw new Error('sin nombre no dice qué falta');
    for (const k of ['o/web', 'o/api']) await page.check(`#groups-repos input[value="${k}"]`);
    await page.fill('#group-name', 'Tienda');
    await page.press('#group-name', 'Enter');
    await page.selectOption('#groups-repos li:nth-child(3) select', ''); // sin proyecto, sigue sin él
    await page.fill('#group-name', 'Apuntes');
    await page.press('#group-name', 'Enter');
    await page.selectOption('#groups-repos select[aria-label="Proyecto de o/notas"]', { label: 'Apuntes' });
    await page.click('#groups-close');
    if ((await row()) !== '[Tienda] o/web o/api [Apuntes] o/notas [Sin proyecto] x/suelto') throw new Error(`la fila quedó ${await row()}`);
    const opts = await page.$$eval('#group-pick option', (os) => os.map((o) => o.textContent).join(', '));
    if (opts !== 'Todos los proyectos, Tienda (2), Apuntes (1), Sin proyecto (1)') throw new Error(`el selector ofrece ${opts}`);
  });

  await step(page, 'proyectos: con uno elegido, las pestañas, la vista conjunta y la actividad son solo las suyas, y se recuerda', async () => {
    await page.click('#all-tab');
    await page.waitForSelector('#all-panel:not([hidden]) .rc-card', { timeout: T(5000) });
    if ((await cards()) !== 'o/web o/api o/notas x/suelto') throw new Error(`las tarjetas: ${await cards()}`);
    const chips = await page.$$eval('#all-grid .rc-group', (els) => els.map((e) => (e.hidden ? '-' : e.textContent)).join(' '));
    if (chips !== 'Tienda Tienda Apuntes -') throw new Error(`las tarjetas dicen ${chips}`);
    await page.selectOption('#group-pick', { label: 'Apuntes (1)' });
    if ((await row()) !== 'o/notas' || (await cards()) !== 'o/notas') throw new Error(`con «Apuntes»: ${await row()} | ${await cards()}`);
    const st = await page.evaluate(() => ({ title: document.querySelector('#all-title').textContent, sum: document.querySelector('#all-sum').textContent, repos: [...new Set([...document.querySelectorAll('.act-repo')].map((e) => e.textContent))].join(' '), url: new URL(location.href).searchParams.getAll('repo').length }));
    if (st.title !== 'Apuntes' || !st.sum.startsWith('repositorios: 1 ')) throw new Error(`la cabecera dice ${JSON.stringify(st)}`);
    if (st.repos && st.repos !== 'o/notas') throw new Error(`la actividad es de ${st.repos}`);
    if (st.url !== 4) throw new Error('dejó de seguir los demás repos');
    // lo que llega a un repo que no se ve no entra en la lista, y se cuenta al volver a su pestaña
    gh.push('o/web', 'main', 'llega sin verse');
    await page.waitForFunction(() => /llega sin verse/.test(document.querySelector('#toasts')?.textContent || ''), null, { timeout: T(15000) });
    if (await page.locator('.act', { hasText: 'llega sin verse' }).count()) throw new Error('la actividad de otro proyecto entra en la lista');
    await page.click('#all-tab');
    if ((await page.textContent('#repo-link')) !== 'o/notas') throw new Error('el repo a la vista no es del proyecto');
    await page.reload();
    await loaded(page);
    await page.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length === 1 && document.querySelector('#group-pick').selectedOptions[0].textContent === 'Apuntes (1)', null, { timeout: T(15000) });
  });

  await step(page, 'proyectos: el rótulo deja solo el suyo, la paleta vuelve a todos, y abrir un repo de otro también', async () => {
    await page.keyboard.press('Control+k');
    await page.fill('#cmdk-input', 'todos los proyectos');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length === 4, null, { timeout: T(5000) });
    await page.click('#repo-tabs .rt-group:first-child');
    if ((await row()) !== 'o/web o/api') throw new Error(`el rótulo deja ${await row()}`);
    if ((await page.evaluate(() => document.activeElement?.id)) !== 'group-pick') throw new Error('el foco se perdió al pulsar el rótulo');
    await page.fill('#repo-input', 'x/suelto');
    await page.press('#repo-input', 'Enter');
    await page.waitForFunction(() => document.querySelectorAll('#repo-tabs .rt').length === 4 && document.querySelector('#repo-link').textContent === 'x/suelto', null, { timeout: T(5000) });
  });

  await step(page, 'proyectos en 3D: cada uno es una arboleda con su letrero, que deja solo la suya', async () => {
    await page.click('#all-tab');
    await page.click('#all-3d');
    await page.waitForFunction(() => document.querySelectorAll('#all-space .as-sign').length === 2, null, { timeout: T(20000) });
    const signs = await page.$$eval('#all-space .as-sign', (els) => els.map((e) => `${e.textContent}:${e.getAttribute('aria-label')}`).join(' '));
    if (signs !== 'Tienda:Proyecto: Tienda Apuntes:Proyecto: Apuntes') throw new Error(`los letreros dicen ${signs}`);
    // los nombres de los repos, solo de cerca: al alejarse con la rueda quedan los letreros, y al acercarse vuelven
    const wheel = (dy) => page.locator('#all-space .as-canvas').evaluate((c, dy) => c.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, bubbles: true, cancelable: true })), dy);
    const names = async (dy, near) => {
      for (let i = 0; i < 40; i++) {
        const n = await page.evaluate(() => [document.querySelectorAll('#all-space .as-label[data-key]:not(.is-off)').length, document.querySelectorAll('#all-space .as-sign:not(.is-off)').length]);
        if (near ? n[0] > 0 : !n[0] && n[1] === 2) return;
        await wheel(dy);
        await page.waitForTimeout(150);
      }
      throw new Error(near ? 'de cerca no sale ningún nombre' : 'de lejos siguen los nombres de los repos o faltan los letreros');
    };
    await names(120, false);
    await names(-120, true);
    await page.locator('#all-space .as-sign', { hasText: 'Tienda' }).dispatchEvent('click');
    await page.waitForFunction(() => document.querySelectorAll('#all-space .as-label[data-key]').length === 2 && !document.querySelector('#all-space .as-sign'), null, { timeout: T(20000) });
    await page.click('#all-2d');
    await page.click('#all-tab');
  });

  await step(page, 'proyectos: el nombre se cambia en su fila, y al quitarlo sus repos se siguen igual', async () => {
    await page.click('#group-btn');
    await page.fill('#groups-list li:first-child input', 'Tienda nueva');
    await page.press('#groups-list li:first-child input', 'Enter');
    if ((await page.textContent('#group-pick option:checked')) !== 'Tienda nueva (2)') throw new Error('el selector no toma el nombre nuevo');
    let asked = '';
    page.once('dialog', (d) => ((asked = d.message()), d.accept()));
    await page.click('#groups-list li:first-child button');
    if (!asked.includes('Tienda nueva')) throw new Error(`preguntó «${asked}»`);
    await page.click('#groups-close');
    if ((await row()) !== '[Apuntes] o/notas [Sin proyecto] o/web x/suelto o/api') throw new Error(`quedó ${await row()}`);
  });
  await page.context().close();
}

if (seccion('Gerrit en la web'))
{
  // Gerrit se lee desde la app de escritorio (ítem 240): en la web, gerrit:host/proyecto lo dice sin consultar nada
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  const hits = [];
  await page.route(/^https:\/\/review\.example\.org\//, (route) => (hits.push(route.request().url()), route.abort()));
  await step(page, 'en la web, gerrit:host/proyecto dice que se abre en la app de escritorio, con su etiqueta, sin Ajustes y sin consultar el servidor', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=gerrit:review.example.org/demo/proyecto`);
    await page.waitForFunction(() => document.querySelector('#overlay[data-kind=error]:not([hidden])')?.textContent.includes('Gerrit se lee'), null, { timeout: T(15000) });
    const text = await page.textContent('#overlay');
    if (!text.includes('Abre review.example.org/demo/proyecto en la app de escritorio de GraphBranch.')) throw new Error(`el aviso dice ${text}`);
    if (await page.$('#overlay [data-ov=settings]')) throw new Error('ofrece abrir Ajustes, donde no hay nada de Gerrit que cambiar');
    const badge = await page.$eval('#repo-badge', (b) => (b.hidden ? null : b.textContent));
    if (badge !== 'Gerrit') throw new Error(`la etiqueta dice ${badge}`);
    const saved = await page.evaluate(() => localStorage.getItem('graphbranch:repos'));
    if (saved !== '["gerrit:review.example.org/demo/proyecto"]') throw new Error(`se guardó ${saved}`);
    if (hits.length) throw new Error(`consultó el servidor desde la web: ${hits.join(', ')}`);
  });
  await page.context().close();
}

if (seccion('Bitbucket propio con token'))
{
  // el CSP de la web no nombra hosts propios (eso lo hace la app de escritorio con --bitbucket-url=): aquí se salta para ver qué sale
  const page = await openPage({ viewport: { width: 1280, height: 800 }, bypassCSP: true });
  const auths = [];
  await page.route(/^https:\/\/(bb|otro)\.example\.com\//, (route) => {
    auths.push([new URL(route.request().url()).host, route.request().headers().authorization || '']);
    return route.fulfill({ status: 404, contentType: 'application/json', body: '{"errors":[{"message":"no existe"}]}' });
  });

  await step(page, 'sin ?bitbucket= no hay campo de token propio; con él, nombra su host y el token va solo ahí, atado a esa dirección', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    await page.click('#settings-btn');
    await page.waitForSelector('#settings[open]', { timeout: T(3000) });
    if (await page.isVisible('#bbdc-token-field')) throw new Error('el campo se ve sin un servidor elegido');
    await page.goto(`${base}/index.html?lang=es&bitbucket=https://bb.example.com&repo=bitbucketdc:ANA/api`);
    await page.waitForSelector('#overlay[data-kind=error]:not([hidden])', { timeout: T(15000) });
    if (auths.some(([, a]) => a)) throw new Error('sin token, una consulta llevó credenciales');
    if (!(await page.textContent('#overlay')).includes('Solo se leen repositorios públicos')) throw new Error('sin token, el aviso no es el de siempre');
    await page.click('#overlay [data-ov=settings]');
    await page.waitForSelector('#settings[open]', { timeout: T(3000) });
    if (!(await page.evaluate(() => document.activeElement?.id === 'bbdc-token-input'))) throw new Error('«Abrir Ajustes» no lleva al campo del token propio');
    const where = await page.textContent('#bbdc-token-where');
    if (!where.includes('bb.example.com')) throw new Error(`el aviso dice ${where}`);
    await page.fill('#bbdc-token-input', 'dc-smoke0123');
    const from = auths.length;
    await page.click('#settings-form button[type=submit]');
    await page.waitForFunction(() => document.querySelector('#overlay:not([hidden])')?.textContent.includes('el token no puede leerlo'), null, { timeout: T(15000) });
    await page.waitForTimeout(500);
    const sent = auths.slice(from);
    if (!sent.length) throw new Error('al guardar el token no se reconectó el repo');
    if (sent.some(([h, a]) => h !== 'bb.example.com' || a !== 'Bearer dc-smoke0123')) throw new Error(`salió ${JSON.stringify(sent)}`);
    const text = await page.textContent('#overlay');
    if (!text.includes('el token no puede leerlo')) throw new Error(`con token, el aviso dice ${text}`);
    const saved = await page.evaluate(() => [JSON.parse(JSON.parse(localStorage.getItem('graphbranch:bbdcToken'))), localStorage.getItem('graphbranch:bitbucketToken')]);
    if (saved[0].base !== 'https://bb.example.com' || saved[0].token !== 'dc-smoke0123' || saved[1] !== null) throw new Error(`se guardó ${JSON.stringify(saved)}`);
  }, { allow: /404/ });

  await step(page, 'con otro ?bitbucket= el token guardado no se usa ni se muestra', async () => {
    const from = auths.length;
    await page.evaluate(() => localStorage.removeItem('graphbranch:repos'));
    await page.goto(`${base}/index.html?lang=es&bitbucket=https://otro.example.com&repo=bitbucketdc:ANA/api`);
    await page.waitForSelector('#overlay[data-kind=error]:not([hidden])', { timeout: T(15000) });
    const sent = auths.slice(from);
    if (!sent.length || sent.some(([h, a]) => h !== 'otro.example.com' || a)) throw new Error(`salió ${JSON.stringify(sent)}`);
    await page.click('#settings-btn');
    await page.waitForSelector('#settings[open]', { timeout: T(3000) });
    if ((await page.inputValue('#bbdc-token-input')) !== '') throw new Error('el campo muestra el token de otro servidor');
    if (!(await page.textContent('#bbdc-token-where')).includes('otro.example.com')) throw new Error('el aviso no nombra el servidor elegido');
  }, { allow: /404/ });
  await page.context().close();
}

if (seccion('Forgejo propio con token'))
{
  // como el de arriba: el CSP de la web no nombra hosts propios, aquí se salta para ver qué sale
  const page = await openPage({ viewport: { width: 1280, height: 800 }, bypassCSP: true });
  const auths = [];
  await page.route(/^https:\/\/(fg|otro)\.example\.com\//, (route) => {
    auths.push([new URL(route.request().url()).host, route.request().headers().authorization || '']);
    return route.fulfill({ status: 404, contentType: 'application/json', body: '{"message":"no existe"}' });
  });

  await step(page, 'sin ?forge= no hay campo de token propio; con él, nombra su host y el token va solo ahí, atado a esa dirección', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    await page.click('#settings-btn');
    await page.waitForSelector('#settings[open]', { timeout: T(3000) });
    if (await page.isVisible('#forge-token-field')) throw new Error('el campo se ve sin un servidor elegido');
    await page.goto(`${base}/index.html?lang=es&forge=https://fg.example.com&repo=forgejo:ana/api`);
    await page.waitForSelector('#overlay[data-kind=error]:not([hidden])', { timeout: T(15000) });
    if (auths.some(([, a]) => a)) throw new Error('sin token, una consulta llevó credenciales');
    await page.click('#overlay [data-ov=settings]');
    await page.waitForSelector('#settings[open]', { timeout: T(3000) });
    if (!(await page.evaluate(() => document.activeElement?.id === 'forge-token-input'))) throw new Error('«Abrir Ajustes» no lleva al campo del token propio');
    const where = await page.textContent('#forge-token-where');
    if (!where.includes('fg.example.com')) throw new Error(`el aviso dice ${where}`);
    await page.fill('#forge-token-input', 'fg-smoke0123');
    const from = auths.length;
    await page.click('#settings-form button[type=submit]');
    await page.waitForFunction(() => document.querySelector('#overlay:not([hidden])')?.textContent.includes('el token no puede leerlo'), null, { timeout: T(15000) });
    await page.waitForTimeout(500);
    const sent = auths.slice(from);
    if (!sent.length) throw new Error('al guardar el token no se reconectó el repo');
    if (sent.some(([h, a]) => h !== 'fg.example.com' || a !== 'token fg-smoke0123')) throw new Error(`salió ${JSON.stringify(sent)}`);
    const saved = await page.evaluate(() => [JSON.parse(JSON.parse(localStorage.getItem('graphbranch:forgeToken'))), localStorage.getItem('graphbranch:codebergToken')]);
    if (saved[0].base !== 'https://fg.example.com' || saved[0].token !== 'fg-smoke0123' || saved[1] !== null) throw new Error(`se guardó ${JSON.stringify(saved)}`);
  }, { allow: /404/ });

  await step(page, 'con otro ?forge= el token guardado no se usa ni se muestra', async () => {
    const from = auths.length;
    await page.evaluate(() => localStorage.removeItem('graphbranch:repos'));
    await page.goto(`${base}/index.html?lang=es&forge=https://otro.example.com&repo=forgejo:ana/api`);
    await page.waitForSelector('#overlay[data-kind=error]:not([hidden])', { timeout: T(15000) });
    const sent = auths.slice(from);
    if (!sent.length || sent.some(([h, a]) => h !== 'otro.example.com' || a)) throw new Error(`salió ${JSON.stringify(sent)}`);
    await page.click('#settings-btn');
    await page.waitForSelector('#settings[open]', { timeout: T(3000) });
    if ((await page.inputValue('#forge-token-input')) !== '') throw new Error('el campo muestra el token de otro servidor');
    if (!(await page.textContent('#forge-token-where')).includes('otro.example.com')) throw new Error('el aviso no nombra el servidor elegido');
  }, { allow: /404/ });
  await page.context().close();
}

if (seccion('Otras cuentas de GitHub'))
{
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  const auths = [];
  await page.unroute('https://api.github.com/**');
  await page.route('https://api.github.com/**', (route) => {
    const u = new URL(route.request().url());
    auths.push([u.pathname, route.request().headers().authorization || '']);
    return route.fulfill({ status: 404, contentType: 'application/json', body: '{"message":"Not Found"}' });
  });
  await step(page, 'tres cuentas más: cada token va solo a los repos de su dueño y el principal a los demás', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    await page.click('#settings-btn');
    await page.waitForSelector('#settings[open]', { timeout: T(3000) });
    await page.fill('#token-input', 'tok-principal0123');
    const focused = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
    await page.fill('#account-owner-1', 'Acme');
    await page.fill('#account-token-1', 'tok-acme0123');
    // «Agregar una cuenta» suma una fila y deja el foco en su dueño
    for (const [n, owner] of [[2, 'beta'], [3, 'Gamma']]) {
      await page.click('#account-add');
      if ((await focused()) !== `account-owner-${n}`) throw new Error(`al agregar la cuenta ${n}, el foco quedó en ${await focused()}`);
      await page.keyboard.type(owner);
      await page.fill(`#account-token-${n}`, `tok-${owner.toLowerCase()}0123`);
    }
    // hasta cinco: con la quinta, el botón se va; «Quitar» la saca y deja el foco en una fila
    await page.click('#account-add');
    await page.click('#account-add');
    if (await page.isVisible('#account-add')) throw new Error('con cinco cuentas todavía se puede agregar otra');
    await page.getByRole('button', { name: 'Quitar Cuenta 5' }).click();
    if (!/^account-owner-[1-4]$/.test(await focused())) throw new Error(`al quitar, el foco quedó en ${await focused()}`);
    await page.click('#account-remove-4');
    if ((await page.locator('#accounts-list .account').count()) !== 3) throw new Error('no quedaron tres cuentas');
    if (!(await page.isVisible('#account-add'))) throw new Error('con tres cuentas no se puede agregar otra');
    if ((await page.inputValue('#account-owner-3')) !== 'Gamma') throw new Error('quitar una fila movió lo escrito en otra');
    await page.click('#settings-form button[type=submit]');
    await page.waitForFunction(() => !document.querySelector('#settings').open, null, { timeout: T(3000) });
    const saved = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('graphbranch:account2'))));
    const want = [['Acme', 'tok-acme0123'], ['beta', 'tok-beta0123'], ['Gamma', 'tok-gamma0123']];
    if (JSON.stringify(saved) !== JSON.stringify(want.map(([owner, token]) => ({ owner, token })))) throw new Error(`se guardó ${JSON.stringify(saved)}`);
    await page.goto(`${base}/index.html?lang=es&repo=acme/web&repo=beta/api&repo=gamma/app&repo=otro/api`);
    await page.waitForTimeout(3000);
    const of = (owner) => auths.filter(([path]) => path.startsWith(`/repos/${owner}/`));
    for (const [owner, tok] of [['acme', 'tok-acme0123'], ['beta', 'tok-beta0123'], ['gamma', 'tok-gamma0123'], ['otro', 'tok-principal0123']]) {
      if (!of(owner).length) throw new Error(`no se consultó ${owner}: ${JSON.stringify(auths)}`);
      if (of(owner).some(([, a]) => a !== `Bearer ${tok}`)) throw new Error(`${owner} salió con ${JSON.stringify(of(owner))}`);
    }
    // al volver a Ajustes, las tres están en su orden
    await page.click('#settings-btn');
    await page.waitForSelector('#settings[open]', { timeout: T(3000) });
    const owners = await page.$$eval('#accounts-list .account-owner', (els) => els.map((e) => e.value));
    if (owners.join() !== 'Acme,beta,Gamma') throw new Error(`Ajustes muestra ${owners.join()}`);
  }, { allow: /404/ });
  await page.context().close();
}

if (seccion('Informes de errores (escritorio simulado)'))
{
  /* El reporte de errores opcional con Sentry (ítem 224) es de la app de escritorio: aquí la página corre con un
     GBDesktop falso que anota lo que le piden (prender, apagar, cada informe), como el puente de electron/preload.js.
     Que el proceso principal limpie y mande el sobre lo prueban tools/sentry.test.mjs y la e2e de escritorio. */
  const fakeDesktop = (available) => {
    const log = (window.__errors = { sets: [], reports: [] });
    let enabled = false;
    const ok = (v) => Promise.resolve(v);
    const state = () => ({ available, enabled: available && enabled });
    window.GBDesktop = {
      getToken: () => ok({ token: '', where: 'keychain' }),
      setToken: () => ok('keychain'),
      setLabels: () => {},
      git: { pick: () => ok(null), branches: () => ok([]), log: () => ok([]), isAncestor: () => ok(false), files: () => ok([]), diff: () => ok({ text: '', truncated: false }), watch: () => ok(), unwatch: () => ok(), onChange: () => () => {} },
      webhook: () => ok({ ok: false, status: 0 }),
      spend: () => ok({ error: 'auth', status: 0 }),
      show: () => {},
      errors: {
        state: () => ok(state()),
        set: (on) => {
          log.sets.push(on);
          if (available) enabled = on === true;
          return ok(state());
        },
        report: (rec, names) => {
          log.reports.push({ rec, names });
          return ok({ sent: true });
        },
      },
    };
  };
  // un error que nace dentro del código de la app (U.esc, de js/util.js) y una promesa rechazada sin catch
  const boom = (page, text) => page.evaluate((m) => setTimeout(GB.U.esc, 0, { toString: () => { throw new TypeError(m); } }), text);
  const reports = (page) => page.evaluate(() => window.__errors.reports.filter((r) => /fallo de prueba/.test(r.rec.message)));
  const openSettings = async (page) => {
    await page.click('#settings-btn');
    await page.waitForSelector('#settings[open]', { timeout: T(3000) });
  };
  const save = async (page) => {
    await page.click('#settings-form button[type=submit]');
    await page.waitForFunction(() => !document.querySelector('#settings').open, null, { timeout: T(3000) });
  };

  {
    const page = await openPage({ viewport: { width: 1280, height: 800 } });
    const lazy = [];
    page.on('request', (r) => /\/js\/sentry\.js(?:\?|$)/.test(r.url()) && lazy.push(r.url()));
    await step(page, 'informes de errores: en la web sin DSN no hay interruptor ni nada que escuche', async () => {
      await page.goto(`${base}/index.html?lang=es`);
      await loaded(page);
      await openSettings(page);
      if (await page.isVisible('#errors-field')) throw new Error('la web ofrece mandar informes de errores');
      if (await page.evaluate(() => typeof window.GBDesktop !== 'undefined')) throw new Error('la web tiene un GBDesktop');
      await page.keyboard.press('Escape');
      await boom(page, 'fallo de prueba en la web sin DSN');
      await page.waitForTimeout(400);
      if (lazy.length) throw new Error('sin DSN la página pidió js/sentry.js');
    }, { allow: /fallo de prueba/ });
    await page.context().close();
  }

  {
    const page = await openPage({ viewport: { width: 1280, height: 800 } });
    await page.addInitScript(fakeDesktop, false);
    await step(page, 'informes de errores: una app sin DSN no los ofrece ni los manda', async () => {
      await page.goto(`${base}/index.html?lang=es`);
      await loaded(page);
      await openSettings(page);
      if (await page.isVisible('#errors-field')) throw new Error('sin DSN se ofrece el interruptor');
      await page.keyboard.press('Escape');
      await boom(page, 'fallo de prueba sin DSN');
      await page.waitForTimeout(400);
      if ((await reports(page)).length) throw new Error('sin DSN se mandó un informe');
    }, { allow: /fallo de prueba/ });
    await page.context().close();
  }

  {
    const page = await openPage({ viewport: { width: 1280, height: 800 } });
    await page.addInitScript(fakeDesktop, true);
    await step(page, 'informes de errores: apagados de fábrica; prendidos en Ajustes mandan el error con los nombres a quitar, y apagados dejan de mandar', async () => {
      await page.goto(`${base}/index.html?lang=es`);
      await loaded(page);
      await openSettings(page);
      if (!(await page.isVisible('#errors-field'))) throw new Error('con DSN no se ofrece el interruptor');
      if (await page.isChecked('#errors-report')) throw new Error('el interruptor viene prendido');
      const help = await page.textContent('#errors-help');
      if (!/Sentry/.test(help) || !/IP/.test(help)) throw new Error(`la ayuda dice ${help}`);
      if ((await page.getAttribute('#errors-report', 'aria-describedby')) !== 'errors-help') throw new Error('la casilla no apunta a su ayuda');
      await page.keyboard.press('Escape');
      await boom(page, 'fallo de prueba apagado');
      await page.waitForTimeout(400);
      if ((await reports(page)).length) throw new Error('apagado se mandó un informe');

      await openSettings(page);
      await page.check('#errors-report');
      await save(page);
      await page.waitForFunction(() => window.__errors.sets.join() === 'true', null, { timeout: T(3000) });
      await boom(page, 'fallo de prueba prendido');
      await page.waitForFunction(() => window.__errors.reports.some((r) => /fallo de prueba prendido/.test(r.rec.message)), null, { timeout: T(5000) });
      const [r] = await reports(page);
      if (r.rec.kind !== 'error' || r.rec.type !== 'TypeError' || !/js\/util\.js/.test(r.rec.stack)) throw new Error(`se mandó ${JSON.stringify(r.rec).slice(0, 300)}`);
      // los nombres de lo cargado van con el informe, para que el proceso principal los quite
      const want = ['acme/orbita', 'acme', 'orbita', 'main'];
      const missing = want.filter((n) => !r.names.includes(n));
      if (missing.length) throw new Error(`faltan nombres: ${missing.join(', ')} (llegaron ${r.names.length})`);
      if (!['vrojas', 'msoto', 'cfuentes', 'dmunoz', 'jperez'].some((n) => r.names.includes(n))) throw new Error('no va ningún autor de la demo');
      await page.evaluate(() => void Promise.reject(new Error('fallo de prueba en una promesa')));
      await page.waitForFunction(() => window.__errors.reports.some((x) => x.rec.kind === 'rejection' && /fallo de prueba en una promesa/.test(x.rec.message)), null, { timeout: T(5000) });

      // al volver a Ajustes sigue prendido; apagarlo corta
      await openSettings(page);
      if (!(await page.isChecked('#errors-report'))) throw new Error('al volver, el interruptor está apagado');
      await page.uncheck('#errors-report');
      await save(page);
      await page.waitForFunction(() => window.__errors.sets.join() === 'true,false', null, { timeout: T(3000) });
      const before = (await reports(page)).length;
      await boom(page, 'fallo de prueba apagado otra vez');
      await page.waitForTimeout(400);
      if ((await reports(page)).length !== before) throw new Error('apagado de nuevo, se mandó un informe');
      // guardar sin tocarlo no lo vuelve a pedir
      await openSettings(page);
      await save(page);
      await page.waitForTimeout(200);
      if ((await page.evaluate(() => window.__errors.sets.length)) !== 2) throw new Error('guardar sin cambios volvió a guardarlo');
    }, { allow: /fallo de prueba/ });
    await page.context().close();
  }
}

if (seccion('Diagrama Mermaid'))
{
  /* El grafo como diagrama Mermaid (ítem 228): el botón copia el gitGraph de lo que se ve, en un bloque de Markdown, y
     lo dice; sin permiso del portapapeles lo guarda como .md. El portapapeles se reemplaza por uno que anota (en
     Chromium sin pantalla, escribir en el de verdad pide permiso), y la paleta de comandos tiene la misma acción. */
  const page = await openPage({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  await page.addInitScript(() => {
    window.__copied = [];
    window.__clipOk = true;
    const clip = { writeText: async (t) => { if (!window.__clipOk) throw new DOMException('denied', 'NotAllowedError'); window.__copied.push(String(t)); } };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, get: () => clip });
  });
  await page.goto(`${base}/index.html?lang=es&view=2d`);
  await loaded(page);
  await step(page, 'diagrama Mermaid: el botón copia el gitGraph de la demo en un bloque de Markdown y lo dice', () => quieta(page, async () => {
    if ((await page.getAttribute('#mermaid-btn', 'aria-label')) !== 'Copiar como diagrama Mermaid') throw new Error('el botón no tiene su nombre en español');
    await page.click('#mermaid-btn');
    await page.waitForFunction(() => window.__copied.length === 1, null, { timeout: T(3000) });
    const text = await page.evaluate(() => window.__copied[0]);
    if (!/^```mermaid\ngitGraph\n[\s\S]*\n```\n$/.test(text)) throw new Error('no es un bloque de Mermaid: ' + text.slice(0, 120));
    const lines = text.split('\n').slice(2, -2);
    const bad = lines.filter((l) => !/^ {2}(?:%% |commit id: "[0-9a-f]{7,}"|branch "|checkout "|merge ")/.test(l));
    if (bad.length) throw new Error('órdenes que no son de gitGraph: ' + bad.slice(0, 3).join(' | '));
    if (!lines.some((l) => /^ {2}merge "/.test(l)) || !lines.some((l) => /^ {2}branch "feature\//.test(l))) throw new Error('sin merges o sin ramas de trabajo: ' + lines.slice(0, 8).join(' | '));
    // lo mismo que dice el grafo: tantas ramas como etiquetas de rama, y el aviso con las cifras
    const note = await page.textContent('#snap-note');
    const m = /^Diagrama Mermaid copiado \(commits: (\d+), ramas: (\d+)\)$/.exec(note || '');
    if (!m || Number(m[2]) !== lines.filter((l) => /^ {2}branch "/.test(l)).length + 1) throw new Error(`el aviso dice «${note}»`);
  }));
  await step(page, 'diagrama Mermaid: sin permiso del portapapeles se guarda como .md, y la paleta de comandos tiene la acción', async () => {
    await page.evaluate(() => (window.__clipOk = false));
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: T(5000) }), page.click('#mermaid-btn')]);
    const name = dl.suggestedFilename();
    if (!/^graphbranch-demo-mermaid-\d{4}-\d\d-\d\d-\d{4}\.md$/.test(name)) throw new Error(`nombre inesperado: ${name}`);
    const body = (await readFile(await dl.path(), 'utf8')).toString();
    if (!body.startsWith('```mermaid\ngitGraph\n')) throw new Error('el .md no trae el diagrama');
    await page.waitForFunction((n) => document.querySelector('#snap-note').textContent === `Diagrama Mermaid guardado: ${n}`, name, { timeout: T(3000) });
    await page.evaluate(() => (window.__clipOk = true));
    await page.keyboard.press('Control+k');
    await page.waitForSelector('#cmdk[open]', { timeout: T(3000) });
    await page.fill('#cmdk-input', 'mermaid');
    const first = await page.textContent('#cmdk .ck-opt');
    if (!/Copiar como diagrama Mermaid/.test(first || '')) throw new Error(`la paleta ofrece «${first}»`);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__copied.length === 2, null, { timeout: T(3000) });
  });
  await step(page, 'commits en CSV: la vista de texto guarda los que dejan los filtros, y la paleta de comandos tiene la acción', async () => {
    const filas = async (dl) => {
      const name = dl.suggestedFilename();
      if (!/^graphbranch-demo-commits-\d{4}-\d\d-\d\d-\d{4}\.csv$/.test(name)) throw new Error(`nombre inesperado: ${name}`);
      const body = (await readFile(await dl.path(), 'utf8')).toString();
      if (!body.startsWith('\ufeffsha,date,author,branch,parents,title\r\n') || !body.endsWith('\r\n')) throw new Error('el .csv no empieza con su cabecera: ' + JSON.stringify(body.slice(0, 80)));
      return { name, rows: body.split('\r\n').slice(1, -1) };
    };
    await page.click('#textview-btn');
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: T(5000) }), page.click('#textview-csv')]);
    const todo = await filas(dl);
    if (todo.rows.length < 20 || !todo.rows.every((r) => /^[0-9a-f]{40},\d{4}-\d\d-\d\dT[\d:.]+Z,/.test(r))) throw new Error(`faltan filas, o las hay sin sha o sin fecha (${todo.rows.length})`);
    const note = await page.textContent('#textview-csv-note');
    if (!note.startsWith('Commits guardados (') || !note.endsWith(todo.name)) throw new Error('no dice qué guardó: ' + note);
    const [gv] = await Promise.all([page.waitForEvent('download', { timeout: T(5000) }), page.click('#textview-dot')]);
    const dot = (await readFile(await gv.path(), 'utf8')).toString();
    if (!/^graphbranch-demo-graphviz-[\d-]+\.gv$/.test(gv.suggestedFilename()) || !dot.startsWith('digraph GraphBranch {') || !dot.includes('"branch:main" -> ')) throw new Error('el .gv no trae el grafo: ' + gv.suggestedFilename());
    // con una sola rama a la vista, solo los commits de su historia; desde la paleta, el aviso sale sobre el grafo
    await page.goto(`${base}/index.html?lang=es&view=2d&solo=main`);
    await loaded(page);
    await page.keyboard.press('Control+k');
    await page.waitForSelector('#cmdk[open]', { timeout: T(3000) });
    await page.fill('#cmdk-input', 'csv');
    const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: T(5000) }), page.keyboard.press('Enter')]);
    const otra = await filas(dl2);
    const ramas = new Set(otra.rows.map((r) => r.split(',')[3]));
    const padres = new Map(otra.rows.map((r) => [r.slice(0, 40), r.split(',')[4].split(' ').filter(Boolean)]));
    const alcanza = new Set();
    for (const cola = [otra.rows.find((r) => r.split(',')[3] === 'main')?.slice(0, 40)]; cola.length; ) {
      const sha = cola.pop();
      if (alcanza.has(sha) || !padres.has(sha)) continue;
      alcanza.add(sha);
      cola.push(...padres.get(sha));
    }
    if ([...ramas].some((b) => b && b !== 'main') || !alcanza.size || alcanza.size !== otra.rows.length) throw new Error(`con solo main salen ${otra.rows.length} commits y desde su punta se llega a ${alcanza.size}: ${[...ramas].join(', ')}`);
    await page.waitForFunction((n) => document.querySelector('#snap-note').textContent.endsWith(n), otra.name, { timeout: T(3000) });
  });
  await page.context().close();
}

if (seccion('Informes de errores (web con DSN)'))
{
  /* En la web (ítem 226), con el DSN que pone tools/sentry-web.mjs en index.html: aquí la página se sirve pasada por
     esa misma herramienta, con un DSN de un host que no existe (.invalid), y la consulta a Sentry se intercepta y se
     anota. Sin service worker en el contexto, así cada visita pasa por la ruta. Que el sobre vaya limpio de tokens y
     nombres lo prueba también tools/sentry-web.test.mjs, con un transporte falso. */
  const KEY = 'fedcba9876543210fedcba9876543210';
  const HOST = 'https://sentry.graphbranch.invalid';
  const DSN = `${HOST.replace('https://', `https://${KEY}@`)}/7`;
  const TOKEN = 'ghp_FAKE0123456789abcdefABCDEF0123456789';
  const source = readFileSync(join(root, 'index.html'), 'utf8');
  const withDsn = withSentryDsn(source, { dsn: DSN, release: 'graphbranch@0.1.0', environment: 'production' });
  // el error que haría quien publica a mano: el DSN sin su host en el CSP
  const dsnOnly = withDsn.replace(` ${HOST};`, ';');
  const boom = (page, text) => page.evaluate((m) => setTimeout(GB.U.esc, 0, { toString: () => { throw new TypeError(m); } }), text);
  const openSettings = async (page) => {
    await page.click('#settings-btn');
    await page.waitForSelector('#settings[open]', { timeout: T(3000) });
  };
  const save = async (page) => {
    await page.click('#settings-form button[type=submit]');
    await page.waitForFunction(() => !document.querySelector('#settings').open, null, { timeout: T(3000) });
  };
  async function webPage(html) {
    const page = await openPage({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
    page.sentry = [];
    page.lazy = [];
    await page.route(/\/index\.html(?:\?.*)?$/, (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
    await page.route(`${HOST}/**`, (r) => {
      const q = r.request();
      page.sentry.push({ url: q.url(), method: q.method(), headers: q.headers(), body: q.postData() || '' });
      return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: '{}' });
    });
    page.on('request', (r) => /\/js\/sentry\.js(?:\?|$)/.test(r.url()) && page.lazy.push(r.url()));
    return page;
  }
  const events = (page) => page.sentry.map((x) => JSON.parse(x.body.split('\n')[2] || '{}'));

  {
    const page = await webPage(dsnOnly);
    await step(page, 'informes de errores en la web: un DSN sin su host en el CSP no se ofrece ni carga nada', async () => {
      await page.goto(`${base}/index.html?lang=es`);
      await loaded(page);
      await openSettings(page);
      if (await page.isVisible('#errors-field')) throw new Error('se ofrece el interruptor con un DSN que el CSP no deja salir');
      await page.keyboard.press('Escape');
      await boom(page, 'fallo de prueba sin el host');
      await page.waitForTimeout(400);
      if (page.lazy.length || page.sentry.length) throw new Error(`se pidió ${[...page.lazy, ...page.sentry.map((x) => x.url)].join(', ')}`);
    }, { allow: /fallo de prueba/ });
    await page.context().close();
  }

  {
    const page = await webPage(withDsn);
    await step(page, 'informes de errores en la web: con el DSN de la página, apagados de fábrica y sin cargar nada; prendidos mandan el error limpio a su host, siguen al volver y apagados dejan de mandar', async () => {
      await page.goto(`${base}/index.html?lang=es`);
      await loaded(page);
      await openSettings(page);
      if (!(await page.isVisible('#errors-field'))) throw new Error('con el DSN en la página no se ofrece el interruptor');
      if (await page.isChecked('#errors-report')) throw new Error('el interruptor viene prendido');
      if ((await page.getAttribute('#errors-report', 'aria-describedby')) !== 'errors-help') throw new Error('la casilla no apunta a su ayuda');
      await page.keyboard.press('Escape');
      await boom(page, 'fallo de prueba apagado');
      await page.waitForTimeout(400);
      if (page.sentry.length) throw new Error('apagado se mandó un informe');
      if (page.lazy.length) throw new Error('apagado se pidió js/sentry.js');

      await openSettings(page);
      await page.check('#errors-report');
      await save(page);
      if ((await page.evaluate(() => localStorage.getItem('graphbranch:errorReports'))) !== 'true') throw new Error('prendido no quedó guardado');
      if (page.lazy.length) throw new Error('prenderlo pidió js/sentry.js antes de que hubiera un error');
      // un error con un token, la URL de la página, el repo de la demo, una de sus ramas y una URL de la API
      const message = await page.evaluate((tok) => `fallo de prueba prendido con ${tok} en ${location.href} de acme/orbita (rama main) por https://api.github.com/repos/acme/orbita`, TOKEN);
      await boom(page, message);
      for (let i = 0; i < T(50) && !page.sentry.length; i++) await page.waitForTimeout(100);
      if (page.sentry.length !== 1) throw new Error(`prendido llegaron ${page.sentry.length} informes`);
      if (page.lazy.length !== 1) throw new Error(`js/sentry.js se pidió ${page.lazy.length} veces`);
      const [sent] = page.sentry;
      const u = new URL(sent.url);
      if (u.origin + u.pathname !== `${HOST}/api/7/envelope/`) throw new Error(`fue a ${u.origin}${u.pathname}`);
      if (u.searchParams.get('sentry_key') !== KEY || u.searchParams.get('sentry_version') !== '7') throw new Error(`la URL lleva ${u.search}`);
      if (sent.method !== 'POST') throw new Error(`el método fue ${sent.method}`);
      const h = sent.headers;
      if (h['x-sentry-auth'] || h.cookie || h.referer || h.authorization) throw new Error(`cabeceras de más: ${Object.keys(h).join(', ')}`);
      if (!/^text\/plain/.test(h['content-type'] || '')) throw new Error(`content-type ${h['content-type']}: una consulta previa de CORS`);
      for (const bad of [TOKEN, 'acme/orbita', 'orbita', '127.0.0.1', 'lang=es', 'api.github.com']) if (sent.body.includes(bad)) throw new Error(`el sobre lleva ${bad}`);
      const [ev] = events(page);
      const ex = ev.exception?.values?.[0];
      if (ex?.type !== 'TypeError' || ex.mechanism?.type !== 'onerror' || !/^fallo de prueba prendido/.test(ex.value)) throw new Error(`el evento dice ${JSON.stringify(ex).slice(0, 300)}`);
      if (!ex.stacktrace?.frames?.some((f) => f.filename === 'app:///js/util.js')) throw new Error(`la pila no tiene app:///js/util.js: ${JSON.stringify(ex.stacktrace).slice(0, 300)}`);
      if (ev.tags?.process !== 'web' || ev.release !== 'graphbranch@0.1.0' || ev.sdk?.settings?.infer_ip !== 'never') throw new Error(`el evento lleva ${JSON.stringify({ tags: ev.tags, release: ev.release, sdk: ev.sdk })}`);
      if (Object.keys(ev.contexts || {}).join() !== 'os') throw new Error(`contextos de más: ${Object.keys(ev.contexts || {}).join(', ')}`);
      for (const k of ['user', 'request', 'breadcrumbs', 'server_name', 'extra']) if (k in ev) throw new Error(`el evento lleva ${k}`);
      // una promesa rechazada sin catch, también
      await page.evaluate(() => void Promise.reject(new Error('fallo de prueba en una promesa')));
      for (let i = 0; i < T(50) && page.sentry.length < 2; i++) await page.waitForTimeout(100);
      if (events(page)[1]?.exception?.values?.[0]?.mechanism?.type !== 'onunhandledrejection') throw new Error('la promesa rechazada no llegó como tal');

      // al volver a la página sigue prendido; apagarlo corta
      await page.reload();
      await loaded(page);
      await openSettings(page);
      if (!(await page.isChecked('#errors-report'))) throw new Error('al volver, el interruptor está apagado');
      await page.uncheck('#errors-report');
      await save(page);
      if ((await page.evaluate(() => localStorage.getItem('graphbranch:errorReports'))) !== null) throw new Error('apagado sigue guardado');
      const before = page.sentry.length;
      await boom(page, 'fallo de prueba apagado otra vez');
      await page.waitForTimeout(600);
      if (page.sentry.length !== before) throw new Error('apagado de nuevo, se mandó un informe');
    }, { allow: /fallo de prueba/ });
    await page.context().close();
  }
}

if (seccion('Fijar una rama con el teclado'))
{
  const gh = fakeGitHub();
  gh.repo('o/f', { size: 2_100_000 }); // 2 GB en disco, en KB como lo da GitHub: «Clonar» ofrece también el clon parcial (ítem 337)
  gh.push('o/f', 'feat', 'lo de antes');
  gh.push('o/f', 'feat', 'una rama para fijar');
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await page.unroute('https://api.github.com/**');
  await page.route('https://api.github.com/**', gh.handle);
  // las reglas de main (ítem 261), desde antes de la primera ficha: la fuente las recuerda 15 minutos
  const reglas = [];
  await page.route('**/repos/o/f/rules/branches/**', (route) => {
    reglas.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify([
      { type: 'pull_request', parameters: { required_approving_review_count: 2 } },
      { type: 'required_status_checks', parameters: { required_status_checks: ['<img src=x>', 'lint', 'e2e', 'docs'].map((context) => ({ context })) } },
      { type: 'non_fast_forward' },
      { type: 'commit_message_pattern', parameters: { operator: 'starts_with', pattern: 'x' } },
    ]) });
  });
  await step(page, 'el botón Fijar de la ficha conserva el foco', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=o/f`);
    await loaded(page);
    await page.click('#view-2d');
    // todo con el teclado: la etiqueta de una rama abre su ficha con Enter
    const head = await page.waitForSelector('#graph svg .head[role=button]', { timeout: T(10000) });
    await head.focus();
    await page.keyboard.press('Enter');
    const pin = await page.waitForSelector('#graph .tip .tip-pin', { timeout: T(5000) });
    const before = await pin.getAttribute('data-on');
    if ((await pin.getAttribute('aria-pressed')) !== null) throw new Error('Fijar cambia de texto y no debe llevar aria-pressed');
    await pin.focus();
    await page.keyboard.press('Enter');
    const after = await page.evaluate(() => {
      const el = document.activeElement;
      return { focus: el?.className || el?.tagName, pressed: el?.dataset.on };
    });
    if (after.focus !== 'tip-pin') throw new Error(`tras fijar, el foco quedó en ${after.focus}`);
    if (after.pressed === before) throw new Error('el botón no cambió de estado');
  });

  await step(page, 'la leyenda 2D se recorre con Tab y Enter lleva al commit de la rama', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=o/f`);
    await loaded(page);
    await page.click('#view-2d');
    const fila = await page.waitForSelector('#graph svg .legend-item[role=button]', { timeout: T(10000) });
    const r = await fila.evaluate((el) => ({ tab: el.getAttribute('tabindex'), nombre: el.getAttribute('aria-label'), titulo: el.querySelector('title')?.textContent }));
    if (r.tab !== '0' || !r.nombre?.includes(r.titulo)) throw new Error(`la fila de la leyenda no es enfocable con nombre: ${JSON.stringify(r)}`);
    await fila.focus();
    if (!(await page.evaluate(() => !!document.querySelector('#graph svg.dimmed')))) throw new Error('enfocar la fila no resalta su rama');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#graph svg .head.moved, #graph svg .node.moved', { timeout: T(4000) });
    const fantasma = await page.$$eval('#graph svg .legend-item.ghost-row[tabindex]', (xs) => xs.length);
    if (fantasma) throw new Error('las filas de ramas ya fusionadas no deben ser enfocables');
  });

  await step(page, 'pasar el puntero por el nombre de una rama de la leyenda 2D resalta solo sus commits, sin tocar filtro ni URL', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=o/f`);
    await loaded(page);
    await page.click('#view-2d');
    await page.waitForSelector('#graph svg .legend-item[role=button]', { timeout: T(10000) });
    const urlAntes = page.url();
    const filas = await page.$$('#graph svg .legend-item[role=button]');
    let visto = null;
    for (const fila of filas) {
      await fila.hover();
      visto = await page.evaluate(() => ({
        atenuado: !!document.querySelector('#graph svg.dimmed'),
        luz: document.querySelectorAll('#graph svg .node.hl').length,
        resto: document.querySelectorAll('#graph svg .node:not(.hl)').length,
      }));
      if (visto.luz && visto.resto) break;
    }
    if (!visto?.atenuado || !visto.luz || !visto.resto) throw new Error(`el puntero sobre la leyenda no deja una rama a la luz y el resto atenuado: ${JSON.stringify(visto)}`);
    await page.mouse.move(2, 2);
    const fuera = await page.evaluate(() => ({
      atenuado: !!document.querySelector('#graph svg.dimmed'),
      luz: document.querySelectorAll('#graph svg .hl').length,
      filtro: document.querySelector('#branch-filter').value,
    }));
    if (fuera.atenuado || fuera.luz) throw new Error(`al salir de la leyenda el resaltado se queda: ${JSON.stringify(fuera)}`);
    if (fuera.filtro) throw new Error('resaltar una rama cambió el filtro');
    if (page.url() !== urlAntes) throw new Error(`resaltar una rama cambió la URL: ${urlAntes} → ${page.url()}`);
  });

  // abierta con el teclado, la ficha recibe el foco (si no, para llegar a sus botones habría que
  // recorrer con Tab todas las etiquetas) y Esc la cierra y lo devuelve a la etiqueta
  const focusRoundTrip = async (view, label) => {
    await page.keyboard.press('Escape'); // ninguna ficha abierta de antes
    await page.click(`#view-${view}`);
    const head = await page.waitForSelector(label, { timeout: T(10000) });
    await head.focus();
    await page.keyboard.press('Enter');
    await page.waitForSelector(`#${view === '2d' ? 'graph' : 'graph3d'} .tip:not([hidden])`, { timeout: T(5000) });
    const where = () => page.evaluate(() => {
      const el = document.activeElement;
      return { inTip: !!el?.closest('.tip'), tag: el?.tagName, head: !!el?.matches('.head, .g3-head') };
    });
    const opened = await where();
    if (!opened.inTip) throw new Error(`${view}: al abrir la ficha, el foco quedó en ${opened.tag}`);
    await page.keyboard.press('Tab');
    const next = await where();
    if (!next.inTip || !['A', 'BUTTON'].includes(next.tag)) throw new Error(`${view}: Tab llevó a ${next.tag}, fuera de la ficha`);
    await page.keyboard.press('Escape');
    const back = await where();
    if (!back.head) throw new Error(`${view}: tras Esc, el foco quedó en ${back.tag}`);
  };
  await step(page, 'en una pantalla baja la ficha cabe en el grafo, sus botones se ven iguales y se llega al último', async () => {
    const vistas = [['2d', '#graph', '#graph svg .head[role=button]']];
    if (await page.locator('#graph3d canvas').count()) vistas.push(['3d', '#graph3d', '#graph3d .g3-head']);
    try {
      for (const [vista, raiz, etiqueta] of vistas) {
        await page.keyboard.press('Escape');
        await page.setViewportSize({ width: 1280, height: 800 });
        await page.click(`#view-${vista}`);
        const head = await page.waitForSelector(etiqueta, { timeout: T(10000) });
        await head.focus();
        await page.keyboard.press('Enter');
        await page.waitForSelector(`${raiz} .tip.pinned:not([hidden]) .tip-solo`, { timeout: T(5000) });
        // la ventana se achica con la ficha abierta: se vuelve a medir y a poner
        await page.setViewportSize({ width: 320, height: 640 });
        const mide = () => page.evaluate((donde) => {
          const tip = document.querySelector(`${donde} .tip.pinned:not([hidden])`);
          if (!tip) return { dentro: false, sin: 'ficha' };
          const caja = tip.offsetParent.getBoundingClientRect();
          const b = tip.getBoundingClientRect();
          return { dentro: b.top >= caja.top - 1 && b.bottom <= caja.bottom + 1, alto: Math.round(b.height), caja: Math.round(caja.height), recorre: tip.scrollHeight > tip.clientHeight };
        }, raiz);
        let r = await mide();
        for (let i = 0; i < 30 && !(r.dentro && r.recorre); i++) {
          await page.waitForTimeout(100);
          r = await mide();
        }
        if (!r.dentro || !r.recorre) throw new Error(`${vista}: la ficha no cabe en el grafo: ${JSON.stringify(r)}`);
        const ultimo = await page.evaluate((donde) => {
          const tip = document.querySelector(`${donde} .tip.pinned:not([hidden])`);
          const botones = [...tip.querySelectorAll('.tip-actions button')];
          const el = botones[botones.length - 1];
          el.scrollIntoView({ block: 'nearest' });
          const c = el.getBoundingClientRect();
          return { toca: el.contains(document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2)), iguales: getComputedStyle(tip.querySelector('.tip-diff')).borderRadius === getComputedStyle(tip.querySelector('.tip-copylink')).borderRadius };
        }, raiz);
        if (!ultimo.toca || !ultimo.iguales) throw new Error(`${vista}: ${JSON.stringify(ultimo)}`);
        // la ficha es siempre el mismo elemento: cerrada abajo, la que sigue se abre por arriba
        await page.keyboard.press('Escape');
        const arriba = await page.evaluate((s) => {
          const h = [...document.querySelectorAll(s)].find((x) => x.checkVisibility?.() ?? true);
          h.focus();
          if (h instanceof HTMLElement) h.click();
          else h.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
          const tip = document.querySelector(`${s.split(' ')[0]} .tip`);
          return tip.hidden ? 'cerrada' : tip.scrollTop;
        }, etiqueta);
        if (arriba !== 0) throw new Error(`${vista}: la ficha se abrió desplazada: ${arriba}`);
      }
    } finally {
      await page.keyboard.press('Escape');
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.click('#view-2d');
    }
  });

  await step(page, 'Enter en una etiqueta lleva el foco a su ficha (2D), y Esc lo devuelve', () => focusRoundTrip('2d', '#graph svg .head[role=button]'));
  if (await page.locator('#graph3d canvas').count()) {
    await step(page, 'Enter en una etiqueta lleva el foco a su ficha (3D), y Esc lo devuelve', () => focusRoundTrip('3d', '#graph3d .g3-head'));
    await step(page, 'por delante y por detrás (ítem 260) y qué protege la rama por defecto (ítem 261): en la ficha 3D, con lo que dice GitHub y sin preguntar dos veces', async () => {
      const asked = [];
      let falla = false;
      const responder = (route) => {
        asked.push(route.request().url());
        // sin las cuentas también es un fallo, y no deja un error de red en la consola
        if (falla) return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' });
        return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ahead_by: 312, behind_by: 45, commits: [] }) });
      };
      await page.route('**/repos/o/f/compare/**', responder);
      try {
        await page.waitForSelector('#graph3d .g3-head:not(.default)', { state: 'attached', timeout: T(5000) });
        await page.$eval('#graph3d .g3-head:not(.default)', (h) => h.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })));
        await page.waitForTimeout(300);
        if (asked.length || (await page.$('#graph3d .tip-ahead'))) throw new Error('al pasar el puntero, sin abrir la ficha, ya compara');
        await page.waitForSelector('#graph3d .g3-head.default', { state: 'attached', timeout: T(5000) });
        await page.$eval('#graph3d .g3-head.default', (h) => h.click());
        const deMain = await page.evaluate(() => ({ ficha: !!document.querySelector('#graph3d .tip:not([hidden]) .tip-actions'), linea: !!document.querySelector('#graph3d .tip-ahead') }));
        // qué protege la rama por defecto (ítem 261): en palabras, con los nombres de los checks escapados
        await page.waitForFunction(() => document.querySelector('#graph3d .tip:not([hidden]) .tip-rules')?.textContent === 'Protegida: pide un PR con aprobaciones: 2 · checks obligatorios: <img src=x>, lint, e2e +1 · sin force-push', null, { timeout: T(3000) }).catch(async () => {
          throw new Error(`las reglas de main: «${await page.evaluate(() => document.querySelector('#graph3d .tip-rules')?.textContent)}»`);
        });
        const antes = reglas.length;
        await page.keyboard.press('Escape');
        await page.$eval('#graph3d .g3-head.default', (h) => h.click());
        await page.waitForFunction(() => document.querySelector('#graph3d .tip:not([hidden]) .tip-rules')?.textContent, null, { timeout: T(3000) });
        if (reglas.length !== antes || reglas.some((r) => r !== '/repos/o/f/rules/branches/main')) throw new Error(`consultas de las reglas: ${reglas}`);
        if (!deMain.ficha || deMain.linea || asked.length) throw new Error(`la ficha de main: ${JSON.stringify(deMain)}, ${asked.length} consultas`);
        await page.keyboard.press('Escape');
        // un fallo se dice en la ficha y no queda guardado: la siguiente vez se pregunta de nuevo
        falla = true;
        await page.$eval('#graph3d .g3-head:not(.default)', (h) => h.click());
        await page.waitForFunction(() => document.querySelector('#graph3d .tip:not([hidden]) .tip-ahead')?.textContent === GB.i18n.t('tip.aheadFail'), null, { timeout: T(8000) });
        await page.keyboard.press('Escape');
        falla = false;
        asked.length = 0;
        for (let i = 0; i < 2; i++) {
          await page.$eval('#graph3d .g3-head:not(.default)', (h) => h.click());
          await page.waitForFunction(() => document.querySelector('#graph3d .tip:not([hidden]) .tip-ahead')?.textContent === 'Frente a main: 312 por delante · 45 por detrás', null, { timeout: T(3000) }).catch(async () => {
            throw new Error(`la ficha 3D dice «${await page.evaluate(() => document.querySelector('#graph3d .tip')?.textContent.replace(/\s+/g, ' ').trim())}»`);
          });
          await page.keyboard.press('Escape');
        }
      } finally {
        await page.unroute('**/repos/o/f/compare/**', responder);
      }
      if (asked.length !== 1) throw new Error(`abrir dos veces la misma ficha preguntó ${asked.length} veces: ${asked.join(' ')}`);
    });
  }
  await step(page, 'clonar o abrir en otro programa (ítem 266): la dirección, el comando (y el parcial de un repo enorme, ítem 337) y los enlaces, y el git switch de una rama', async () => {
    await page.evaluate(() => {
      window.__copiado = [];
      window.__niega = false;
      const clip = { writeText: async (x) => (window.__niega ? Promise.reject(new Error('no')) : void window.__copiado.push(x)) };
      Object.defineProperty(navigator, 'clipboard', { configurable: true, get: () => clip });
    });
    await clickMas(page, '#clone-btn');
    await page.waitForSelector('#clone[open]', { timeout: T(3000) });
    await page.click('#cl-url-copy');
    await page.click('#cl-cmd-copy');
    await page.click('#cl-partial-copy');
    await page.waitForFunction(() => window.__copiado.length === 3 && document.querySelector('#cl-out').textContent, null, { timeout: T(3000) });
    const d = await page.evaluate(() => ({ copiado: window.__copiado.splice(0), hrefs: [...document.querySelectorAll('#cl-links a')].map((x) => x.getAttribute('href')), sobra: document.querySelector('#clone').scrollWidth - document.querySelector('#clone').clientWidth, ayuda: document.querySelector('#cl-partial-help').textContent }));
    if (d.copiado.join(' | ') !== 'https://github.com/o/f.git | git clone https://github.com/o/f.git | git clone --filter=blob:none https://github.com/o/f.git') throw new Error('copió ' + d.copiado.join(' | '));
    if (!/^Este repo ocupa 2 GB: /.test(d.ayuda.replace(/\s/g, ' '))) throw new Error(`el clon parcial (ítem 337) dice «${d.ayuda}»`);
    if (d.hrefs.length !== 3 || d.hrefs.some((h) => !h.endsWith('https%3A%2F%2Fgithub.com%2Fo%2Ff.git'))) throw new Error('los enlaces: ' + d.hrefs.join(' '));
    if (d.sobra > 0) throw new Error(`el diálogo se desborda ${d.sobra} px`);
    await page.evaluate(() => (window.__niega = true)); // sin permiso del portapapeles, el campo queda seleccionado
    await page.click('#cl-cmd-copy');
    await page.waitForFunction(() => { const i = document.activeElement; return i?.id === 'cl-cmd' && i.selectionEnd - i.selectionStart === i.value.length && document.querySelector('#cl-out').textContent === GB.i18n.t('clone.copyFail'); }, null, { timeout: T(3000) });
    await page.keyboard.press('Escape');
    await page.waitForSelector('#clone:not([open])', { state: 'attached', timeout: T(3000) });
    await page.click('#view-2d');
    await openBranchTip(page, '.tip-switch');
    await page.click('#graph .tip .tip-switch'); // sin permiso, la nota da el comando
    await page.waitForFunction(() => /^git fetch origin && git switch \S+$/.test(document.querySelector('#graph .tip .tip-switch + [role=status] code')?.textContent || ''), null, { timeout: T(3000) });
    await page.evaluate(() => (window.__niega = false));
    await page.click('#graph .tip .tip-switch');
    await page.waitForFunction(() => window.__copiado.length === 1, null, { timeout: T(3000) });
    const [cmd, rama] = await page.evaluate(() => [window.__copiado[0], document.querySelector('#graph .tip .tip-switch').dataset.branch]);
    if (cmd !== `git fetch origin && git switch ${rama}`) throw new Error('copió ' + cmd);
    const cs = await page.$eval('#graph .tip .tip-codespace', (a) => [a.getAttribute('href'), a.target, a.title]); // ítem 317
    if (cs[0] !== `https://codespaces.new/o/f/tree/${rama}?quickstart=1` || cs[1] !== '_blank' || !/horas de Codespaces/.test(cs[2])) throw new Error('el enlace al Codespace: ' + JSON.stringify(cs));
    const web = await page.evaluate(() => { const a = document.querySelector('#graph .tip .tip-webeditor'); return [a?.getAttribute('href'), a?.target, a?.rel]; }); // ítem 327: su PR, o el repo si es la rama por defecto
    // ítem 331: la rama con un commit propio y sin PR enlaza a la página que lo abre; la por defecto, no
    const pr = await page.evaluate(async () => {
      const out = {};
      for (const h of document.querySelectorAll('#graph svg .head[role=button]')) {
        h.focus();
        h.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
        const a = document.querySelector('#graph .tip .tip-openpr');
        out[document.querySelector('#graph .tip .tip-switch')?.dataset.branch] = a && [a.getAttribute('href'), a.target, a.rel, a.title].join(' | ');
      }
      return out;
    });
    if (pr.main !== null || !/^https:\/\/github\.com\/o\/f\/compare\/main\.\.\.feat\?quick_pull=1 \| _blank \| noopener noreferrer \| \S/.test(pr.feat || '')) throw new Error('el enlace para abrir el pull request: ' + JSON.stringify(pr));
    // y si GitHub dice que no tiene nada por delante (se fusionó antes de lo cargado), el enlace se va
    const queda = await page.evaluate(async () => {
      const h = [...document.querySelectorAll('#graph svg .head[role=button]')].find((x) => !/main/.test(x.getAttribute('aria-label')));
      h.focus();
      h.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      const tip = document.querySelector('#graph .tip');
      const antes = !!tip.querySelector('.tip-openpr');
      await GB.graphShared.fillAhead({ tip, placeTip() {} }, async () => ({ base: 'main', ahead: 0, behind: 9 }));
      return [antes, !!tip.querySelector('.tip-openpr')].join();
    });
    if (queda !== 'true,false') throw new Error('sin nada por delante, el enlace al pull request: ' + queda);
    if (web.join(' ') !== (rama === 'main' ? 'https://github.dev/o/f _blank noopener noreferrer' : '  ')) throw new Error(`el enlace a github.dev de ${rama}: ` + JSON.stringify(web));
    await page.keyboard.press('Escape');
  });
  await step(page, 'llevar un commit a otra rama (ítem 333): la ficha de un commit copia su git cherry-pick -x, y la de una fusión no', async () => {
    await page.evaluate(() => (window.__niega = true)); // sin permiso del portapapeles, la nota da el comando
    try {
      await openBranchTip(page, '.tip-pick');
      await page.click('#graph .tip .tip-pick');
      await page.waitForFunction(() => /^git cherry-pick -x [0-9a-f]{40}$/.test(document.querySelector('#graph .tip .tip-pick + [role=status] code')?.textContent || ''), null, { timeout: T(3000) });
    } finally {
      await page.evaluate(() => (window.__niega = false));
    }
    {
      const antes = await page.evaluate(() => window.__copiado.length);
      await page.click('#graph .tip .tip-pick');
      await page.waitForFunction((n) => window.__copiado.length === n + 1, antes, { timeout: T(3000) });
      const [cmd, sha, nombre] = await page.evaluate(() => { const b = document.querySelector('#graph .tip .tip-pick'); return [window.__copiado.at(-1), b.dataset.pick, b.textContent.trim()]; });
      if (cmd !== `git cherry-pick -x ${sha}`) throw new Error('copió ' + cmd);
      if (nombre !== 'Copiar git cherry-pick -x') throw new Error('el botón dice ' + JSON.stringify(nombre));
    }
    // una fusión no lo ofrece (git solo la copia con -m, eligiendo un padre), y sin clon que hacer tampoco
    const fichas = await page.evaluate(() => {
      const ctx = { canPick: (s) => GB.clone.pickOf(s) };
      const nodo = (parents) => ({ commit: { sha: 'c'.repeat(40), parents, message: 'm', author: { name: 'a' }, date: Date.now() }, heads: [], chain: 'main', color: 'c0' });
      const tiene = (html) => html.includes('tip-pick');
      return [tiene(GB.graphShared.tipHTML(nodo(['p']), ctx, { pin: true })), tiene(GB.graphShared.tipHTML(nodo(['p', 'q']), ctx, { pin: true })), tiene(GB.graphShared.tipHTML(nodo(['p']), {}, { pin: true })), tiene(GB.graphShared.tipHTML(nodo(['p']), ctx, { pin: false }))].join();
    });
    if (fichas !== 'true,false,false,false') throw new Error('commit, fusión, sin clon y sin fijar: ' + fichas);
    await page.keyboard.press('Escape');
  });
  await step(page, 'abrir una rama en otra carpeta (ítem 334): la ficha de una rama copia su git worktree add, y la por defecto no', async () => {
    await page.evaluate(() => (window.__niega = true)); // sin permiso del portapapeles, la nota da el comando
    try {
      await openBranchTip(page, '.tip-worktree');
      await page.click('#graph .tip .tip-worktree');
      await page.waitForFunction(() => /^git fetch origin && git worktree add \.\.\/\S+ \S+$/.test(document.querySelector('#graph .tip .tip-worktree + [role=status] code')?.textContent || ''), null, { timeout: T(3000) });
    } finally {
      await page.evaluate(() => (window.__niega = false));
    }
    const antes = await page.evaluate(() => window.__copiado.length);
    await page.click('#graph .tip .tip-worktree');
    await page.waitForFunction((n) => window.__copiado.length === n + 1, antes, { timeout: T(3000) });
    const [cmd, rama, nombre] = await page.evaluate(() => { const b = document.querySelector('#graph .tip .tip-worktree'); return [window.__copiado.at(-1), b.dataset.worktree, b.textContent.trim()]; });
    if (cmd !== `git fetch origin && git worktree add ../${rama.replace(/\//g, '-')} ${rama}`) throw new Error('copió ' + cmd);
    if (nombre !== 'Copiar git worktree add') throw new Error('el botón dice ' + JSON.stringify(nombre));
    await page.keyboard.press('Escape');
    // la rama por defecto (la que el clon ya tiene abierta) no lo ofrece, y la demo tampoco (no hay clon)
    const por = await page.evaluate(() => {
      const h = [...document.querySelectorAll('#graph svg .head[role=button]')].find((x) => x.classList.contains('default'));
      if (!h) return 'sin rama por defecto';
      h.focus();
      h.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      const tip = document.querySelector('#graph .tip');
      return [!!tip.querySelector('.tip-switch'), !!tip.querySelector('.tip-worktree')].join();
    });
    if (por !== 'true,false') throw new Error('la ficha de la rama por defecto (switch, worktree): ' + por);
    await page.keyboard.press('Escape');
  });
  await step(page, 'un commit como parche (ítem 323): el botón de sus cambios baja lo que da GitHub, y un fallo se dice', async () => {
    let falla = false;
    const parche = `From ${'a'.repeat(40)} Mon Sep 17 00:00:00 2001\nSubject: [PATCH] ñ\n`;
    const ruta = /\/repos\/o\/f\/commits\/[^/?]+$/;
    const responde = (r) => {
      const h = { 'access-control-allow-origin': '*' };
      if (!/patch/.test(r.request().headers().accept || '')) return r.fulfill({ contentType: 'application/json', headers: h, body: '{"files":[]}' });
      return r.fulfill(falla ? { contentType: 'text/plain', headers: h, body: 'cortado' } : { contentType: 'text/plain', headers: h, body: parche });
    };
    await page.route(ruta, responde);
    try {
      const btn = await openBranchTip(page, '.tip-diff');
      await btn.click();
      const guardar = await page.waitForSelector('#diff-panel .df-patch', { timeout: T(5000) });
      const [baja] = await Promise.all([page.waitForEvent('download', { timeout: T(5000) }), guardar.click()]);
      if (!/^graphbranch-f-[0-9a-f]{7}-[\d-]+\.patch$/.test(baja.suggestedFilename())) throw new Error('se llama ' + baja.suggestedFilename());
      const texto = readFileSync(await baja.path(), 'utf8');
      if (texto !== parche) throw new Error('bajó ' + JSON.stringify(texto));
      await page.waitForFunction(() => document.querySelector('.df-patchout').textContent === GB.i18n.t('diff.patchDone'), null, { timeout: T(3000) });
      // J y K rehacen el encabezado: el foco sigue en el botón (o en el título), dentro del panel
      await guardar.focus();
      await page.keyboard.press('j');
      await page.waitForFunction((b) => !b.isConnected, guardar, { timeout: T(3000) });
      if (!(await page.evaluate(() => document.querySelector('#diff-panel').contains(document.activeElement)))) throw new Error('al pasar de commit con el foco en el botón, el foco se fue del panel');
      falla = true;
      await page.click('#diff-panel .df-patch');
      await page.waitForFunction(() => /api\.github\.com/.test(document.querySelector('.df-patchout').textContent), null, { timeout: T(3000) });
    } finally {
      await page.unroute(ruta, responde);
      await page.keyboard.press('Escape');
      await page.evaluate(() => document.querySelector('#diff-panel:not([hidden]) .df-close')?.click());
      await page.keyboard.press('Escape');
    }
  });
  await step(page, 'compartir el repo con otra app (ítem 325): sale solo donde hay hoja de compartir, le da la dirección, cancelar no es un error y un fallo se dice', async () => {
    const abre = async () => {
      await clickMas(page, '#qr-btn');
      await page.waitForSelector('#qr[open]', { timeout: T(3000) });
      return page.$eval('#qr-share', (b) => b.hidden);
    };
    const hoja = (share, canShare) => page.evaluate(([s, c]) => {
      window.__hoja = [];
      const poner = (k, value) => Object.defineProperty(navigator, k, { configurable: true, value });
      poner('share', s === null ? undefined : async (d) => {
        window.__hoja.push(d);
        if (s) throw new DOMException('no', s);
      });
      poner('canShare', c === null ? undefined : () => c);
    }, [share, canShare]);
    try {
      for (const [share, puede] of [[null, null], ['', false]]) {
        await hoja(share, puede);
        if (!(await abre())) throw new Error('ofrece compartir donde el navegador no puede');
        await page.keyboard.press('Escape');
      }
      for (const [share, dice] of [['', ''], ['AbortError', ''], ['NotAllowedError', 'qr.shareFail']]) {
        await hoja(share, true);
        if (await abre()) throw new Error('no ofrece compartir');
        await page.click('#qr-share');
        await page.waitForFunction((k) => window.__hoja.length === 1 && document.querySelector('#qr-out').textContent === (k ? GB.i18n.t(k) : ''), dice, { timeout: T(3000) });
        const d = await page.evaluate(() => window.__hoja[0]);
        if (d.url !== 'https://bfigueroa99.github.io/GraphBranch/?repo=o%2Ff' || d.title !== 'o/f · GraphBranch') throw new Error('compartió ' + JSON.stringify(d));
        await page.keyboard.press('Escape');
      }
    } finally {
      await page.keyboard.press('Escape');
      await page.evaluate(() => { delete navigator.share; delete navigator.canShare; });
    }
  });
  await step(page, 'el código QR del repo a la vista (ítem 311): lleva a la web aunque la página esté en localhost, se lee sobre blanco y cabe en un teléfono', async () => {
    const antes = page.viewportSize();
    await clickMas(page, '#qr-btn');
    await page.waitForSelector('#qr[open]', { timeout: T(3000) });
    try {
      // ítem 364: la insignia para el README lleva a la misma dirección, y su botón la copia
      const chapa = await page.evaluate(() => [document.querySelector('#qr-badge').value, GB.qr.badge(document.querySelector('#qr-url').value)]);
      if (chapa[0] !== chapa[1] || !chapa[0].startsWith('[![')) throw new Error('la insignia para el README: ' + chapa.join(' · '));
      await page.click('#qr-badge-copy');
      if ((await page.evaluate(() => window.__copiado.at(-1))) !== chapa[0]) throw new Error('el botón no copió la insignia');
      await page.click('#qr-url-copy');
      await page.waitForFunction(() => document.querySelector('#qr-out').textContent === GB.i18n.t('digest.copied'), null, { timeout: T(3000) });
      const ver = () => page.evaluate(() => {
        const svg = document.querySelector('#qr-code');
        const caja = svg.getBoundingClientRect();
        return { nombre: document.querySelector('#qr-name').textContent, copiado: window.__copiado.at(-1), url: document.querySelector('#qr-url').value, igual: svg.querySelector('path').getAttribute('d') === GB.qr.path(GB.qr.matrix(document.querySelector('#qr-url').value)), margen: svg.viewBox.baseVal.width - GB.qr.matrix(document.querySelector('#qr-url').value).length === 8, fondo: getComputedStyle(svg).backgroundColor, tinta: getComputedStyle(svg).fill, ancho: caja.width, alto: caja.height, sobra: document.querySelector('#qr').scrollWidth - document.querySelector('#qr').clientWidth };
      });
      const d = await ver();
      if (d.url !== 'https://bfigueroa99.github.io/GraphBranch/?repo=o%2Ff' || d.copiado !== d.url) throw new Error(`el QR lleva a ${d.url} y copió ${d.copiado}`);
      if (d.nombre !== 'o/f') throw new Error(`el diálogo dice que es de «${d.nombre}»`);
      if (!d.igual || !d.margen) throw new Error('el dibujo no es el de la dirección que se lee debajo');
      if (d.fondo !== 'rgb(255, 255, 255)' || d.tinta !== 'rgb(0, 0, 0)') throw new Error(`el QR se dibuja ${d.tinta} sobre ${d.fondo}`);
      await page.setViewportSize({ width: 320, height: 640 });
      const m = await ver();
      if (m.ancho < 200 || Math.abs(m.ancho - m.alto) > 1 || m.sobra > 0) throw new Error(`a 320 px mide ${m.ancho}×${m.alto} y sobran ${m.sobra} px`);
    } finally {
      await page.setViewportSize(antes);
      await page.keyboard.press('Escape');
    }
  });
  await step(page, '«Traducir» en la ficha de un commit (ítem 320): sale solo si el navegador trae traductor, dice la traducción como texto y sigue ahí al rehacer la ficha', async () => {
    await page.evaluate(() => {
      window.__antes = [window.Translator, window.LanguageDetector];
      window.Translator = window.LanguageDetector = undefined;
    });
    try {
      await openBranchTip(page, '.tip-copylink');
      if (await page.$('#graph .tip .tip-translate')) throw new Error('ofrece traducir sin traductor');
      await page.keyboard.press('Escape');
      await page.evaluate(() => {
        window.LanguageDetector = { create: async () => ({ detect: async () => [{ detectedLanguage: 'en', confidence: 0.99 }] }) };
        window.Translator = { availability: async () => 'available', create: async () => ({ translate: async (t) => `<b>traducido</b> ${t}` }) };
      });
      await openBranchTip(page, '.tip-translate');
      await page.click('#graph .tip .tip-translate');
      const lee = () =>
        page.waitForFunction(() => {
          const n = document.querySelector('#graph .tip .tip-translate + [role=status]');
          return /traducido/.test(n?.textContent) && { texto: n.textContent, html: n.children.length, original: n.closest('.tip').querySelector('.tip-msg').textContent };
        }, null, { timeout: T(3000) }).then((h) => h.jsonValue());
      const nota = await lee();
      if (nota.html || !nota.texto.includes('<b>traducido</b>') || /traducido/.test(nota.original)) throw new Error('la traducción: ' + JSON.stringify(nota));
      await page.keyboard.press('Escape');
      await openBranchTip(page, '.tip-translate');
      if ((await lee()).texto !== nota.texto) throw new Error('al volver a abrir la ficha se perdió la traducción');
      await page.keyboard.press('Escape');
      await page.click('#view-3d'); // la misma ficha, con sus botones conectados aparte
      await page.waitForSelector('#graph3d .g3-head', { timeout: T(15000) });
      await page.focus('#graph3d .g3-head');
      await page.keyboard.press('Enter');
      await page.waitForSelector('#graph3d .tip .tip-translate', { timeout: T(5000) });
      await page.evaluate(() => document.querySelector('#graph3d .tip .tip-translate').click());
      await page.waitForFunction(() => /traducido/.test(document.querySelector('#graph3d .tip .tip-translate + [role=status]')?.textContent), null, { timeout: T(5000) });
      await page.keyboard.press('Escape');
      await page.click('#view-2d');
    } finally {
      await page.evaluate(() => ([window.Translator, window.LanguageDetector] = window.__antes));
    }
  });
  await step(page, 'el enlace a un commit (ítem 269): la ficha lo copia, abrirlo deja ese commit a la vista con su ficha, en 2D y en 3D, y uno que no está lo dice', async () => {
    await page.evaluate(() => (window.__copiado = []));
    await openBranchTip(page, '.tip-copylink');
    await page.click('#graph .tip .tip-copylink');
    await page.waitForFunction(() => window.__copiado.length === 1 && document.querySelector('#graph .tip .tip-copylink + [role=status]').textContent, null, { timeout: T(3000) });
    const [enlace, sha] = await page.evaluate(() => [window.__copiado[0], document.querySelector('#graph .tip .tip-copylink').dataset.sha]);
    if (enlace !== `${base}/index.html?repo=o%2Ff&commit=${sha}`) throw new Error('copió ' + enlace);
    for (const [vista, boton] of [['#graph', '#view-2d'], ['#graph3d', '#view-3d']]) {
      await page.click(boton); // la vista se recuerda
      await page.goto(`${enlace.replace(sha, sha.slice(0, 7))}&lang=es`);
      await loaded(page);
      const v = await page.waitForFunction((s) => {
        const tip = document.querySelector(`${s} .tip.pinned:not([hidden])`);
        return tip && { sha: tip.querySelector('.tip-copylink')?.dataset.sha, foco: tip === document.activeElement };
      }, vista, { timeout: T(15000) }).then((h) => h.jsonValue()).catch(() => null);
      if (v?.sha !== sha || !v.foco) throw new Error(`${vista}: el enlace dejó ${JSON.stringify(v)} y era ${sha}`);
    }
    await page.click('#view-2d');
    await page.goto(`${base}/index.html?lang=es&repo=o/f&commit=0000000`);
    await loaded(page);
    await page.waitForFunction(() => /El commit 0000000 del enlace no está a la vista/.test(document.querySelector('#toasts')?.textContent || ''), null, { timeout: T(15000) }).catch(() => {
      throw new Error('no avisó que el commit del enlace no está');
    });
    if (await page.$('#graph .tip.pinned:not([hidden])')) throw new Error('abrió la ficha de otro commit');
    gh.repo('o/otro');
    // con la vista conjunta recordada, el enlace muestra el commit con todas las acciones de su ficha, y lo recordado queda
    await page.evaluate(() => localStorage.setItem('graphbranch:all', 'true'));
    await page.goto(`${base}/index.html?lang=es&repo=o/f&repo=o/otro&commit=${sha}`);
    await loaded(page);
    await page.waitForSelector('#graph .tip.pinned:not([hidden]) .tip-copylink', { timeout: T(15000) }).catch(() => {
      throw new Error('con «Todos» recordado, el enlace no abrió la ficha con sus acciones');
    });
    // en la extensión de VS Code la dirección de la página lleva la clave de su servidor local: se copia la de la web
    await page.evaluate(() => { window.__copiado = []; window.__niega = false; window.GBSessionSecrets = true; Object.defineProperty(navigator, 'clipboard', { configurable: true, get: () => ({ writeText: async (x) => void window.__copiado.push(x) }) }); });
    await page.click('#graph .tip .tip-copylink');
    await page.waitForFunction(() => window.__copiado.length === 1, null, { timeout: T(3000) });
    const web = await page.evaluate(() => { delete window.GBSessionSecrets; return window.__copiado[0]; });
    if (web !== `https://bfigueroa99.github.io/GraphBranch/?repo=o%2Ff&commit=${sha}`) throw new Error('en VS Code copió ' + web);
    // al pasar a otro repo, el commit sale de la dirección y no se busca ahí
    await page.click('#repo-tabs .rt:last-of-type .rt-main');
    await page.waitForFunction(() => !new URL(location.href).searchParams.has('commit'), null, { timeout: T(5000) });
    const st = await page.evaluate(() => ({ all: localStorage.getItem('graphbranch:all'), aviso: document.querySelector('#toasts').textContent }));
    if (st.all !== 'true' || /no está a la vista/.test(st.aviso)) throw new Error('después del enlace: ' + JSON.stringify(st));
    await page.evaluate(() => localStorage.removeItem('graphbranch:all'));
  });
  await step(page, 'en qué versión salió un commit (ítem 324): la ficha dice el tag que lo incluye, o que ninguno, en 2D y en 3D', async () => {
    await page.evaluate(() => localStorage.removeItem('graphbranch:all'));
    const repo = gh.repo('o/f');
    const id = repo.branches.get('main');
    const padre = repo.commits.get(id).parents[0].sha;
    try {
      for (const [tag, ver, boton, vista, want] of [[id, padre, '#view-2d', '#graph', 'Publicado en v9<b>.0'], [padre, id, '#view-3d', '#graph3d', 'Ningún tag cargado lo incluye']]) {
        repo.tags = [{ name: 'v9<b>.0', commit: { sha: tag } }];
        await page.goto(`${base}/index.html?lang=es&repo=o/f`);
        await loaded(page);
        await page.click(boton);
        await page.goto(`${base}/index.html?lang=es&repo=o/f&commit=${ver}`);
        await loaded(page);
        const dice = await page.waitForSelector(`${vista} .tip.pinned:not([hidden]) .tip-release`, { timeout: T(15000) }).then((x) => x.textContent(), () => null);
        if (dice?.replace(/[\u2068\u2069]/g, '') !== want) throw new Error(`${vista}: la ficha dice ${JSON.stringify(dice)}`);
      }
    } finally {
      delete repo.tags;
      await page.click('#view-2d');
    }
  });
  await step(page, 'los coautores de un commit (ítem 307): la ficha los nombra en 2D y en 3D, sin el agente ni el correo, y @nombre lo encuentra', async () => {
    await page.evaluate(() => localStorage.removeItem('graphbranch:all'));
    const [id, c] = [...gh.repo('o/f').commits].pop();
    const antes = c.commit.message;
    c.commit.message = `${antes}\n\nCo-authored-by: Pedro <b>Soto</b> <pedro@example.com>\nCo-authored-by: Claude <noreply@anthropic.com>\nCo-authored-by: Luz Díaz <7+luzd@users.noreply.github.com>`;
    try {
      for (const [vista, boton] of [['#graph', '#view-2d'], ['#graph3d', '#view-3d']]) {
        await page.goto(`${base}/index.html?lang=es&repo=o/f&commit=${id}`);
        await loaded(page);
        await page.click(boton);
        await page.goto(`${base}/index.html?lang=es&repo=o/f&commit=${id}`);
        await loaded(page);
        const dice = await page.waitForSelector(`${vista} .tip.pinned:not([hidden]) .tip-with`, { timeout: T(15000) }).then((x) => x.textContent(), () => null);
        if (dice?.replace(/[\u2068\u2069]/g, '') !== 'Coautores: Pedro, Luz Díaz') throw new Error(`${vista}: la ficha dice ${JSON.stringify(dice)}`);
      }
      await page.click('#view-2d');
      await page.click('#search-btn');
      await page.fill('#search-input', '@luzd');
      await page.waitForFunction((x) => [...document.querySelectorAll('#search-list button')].length === 1 && document.querySelector('#search-list button').getAttribute('aria-label').startsWith(x), antes.split('\n')[0], { timeout: T(3000) }).catch(() => {
        throw new Error('@luzd no encontró el commit que firma como coautora');
      });
      await page.click('#search-close');
    } finally {
      c.commit.message = antes;
    }
  });
  await page.context().close();
}

if (seccion('Celular angosto: etiquetas 3D pisadas'))
{
  const page = await openPage({ viewport: { width: 320, height: 640 }, isMobile: true, hasTouch: true });
  await step(page, 'a 320 px, una etiqueta 3D tapada por otra no recibe el toque (sigue accesible con Tab)', async () => {
    // el caso se arma, no se espera: la demo viva casi nunca deja una etiqueta tapada (de 0 a 8 muestras de 30 de un
    // segundo, y con la máquina cargada a veces ninguna en 30 s: fallaba «el caso no se probó», pendiente 1). Un repo
    // quieto con 30 ramas que salen de main, a 320 px, no les deja lugar libre a todas.
    const gh = fakeGitHub();
    const r = gh.repo('o/muchas');
    const tip = r.branches.get('main');
    for (let i = 0; i < 30; i++) {
      r.branches.set(`feature/rama-${String(i).padStart(2, '0')}`, tip);
      gh.push('o/muchas', `feature/rama-${String(i).padStart(2, '0')}`, `cambio ${i}`);
    }
    await page.unroute('https://api.github.com/**');
    await page.route('https://api.github.com/**', gh.handle);
    await page.goto(`${base}/index.html?lang=es&repo=o/muchas`);
    await loaded(page);
    await page.waitForFunction(() => document.querySelectorAll('#graph svg .head, #graph3d .g3-head').length > 0, null, { timeout: T(15000) });
    if ((await page.getAttribute('#view-3d', 'aria-pressed')) !== 'true') await page.click('#view-3d');
    await page.locator('#graph3d').scrollIntoViewIfNeeded(); // fuera de la pantalla el 3D no pone etiquetas
    await page.waitForSelector('#graph3d .g3-head', { timeout: T(15000) });
    await page
      .waitForFunction(() => [...document.querySelectorAll('#graph3d .g3-head.tapada')].some((e) => getComputedStyle(e).display !== 'none'), null, { timeout: T(15000) })
      .catch(() => {});
    const m = await page.evaluate(() => {
      const tapadas = [...document.querySelectorAll('#graph3d .g3-head.tapada')].filter((e) => getComputedStyle(e).display !== 'none');
      return { tapadas: tapadas.length, tactiles: tapadas.filter((e) => getComputedStyle(e).pointerEvents !== 'none').map((e) => e.textContent.trim()), tab: tapadas.every((e) => e.tabIndex >= 0), etiquetas: document.querySelectorAll('#graph3d .g3-head').length };
    });
    if (!m.tapadas) throw new Error(`ninguna etiqueta quedó tapada: el caso no se probó (${m.etiquetas} etiquetas)`);
    if (m.tactiles.length) throw new Error(`etiquetas atenuadas que reciben el toque: ${m.tactiles.join(', ')}`);
    if (!m.tab) throw new Error('una etiqueta tapada quedó fuera del orden de Tab');
  }).finally(async () => {
    // los pasos que siguen miran la demo: sin el repo recordado y con la guarda de siempre (la demo no consulta GitHub).
    // Un fallo aquí no corta el smoke entero: los pasos que siguen lo dirán
    try {
      await page.evaluate(() => localStorage.clear()).catch(() => {});
      await page.goto('about:blank'); // nada queda consultando el repo simulado
      await page.unroute('https://api.github.com/**');
      await page.route('https://api.github.com/**', (r) => {
        page.errors.push(`la demo consultó ${r.request().url()}`);
        return r.abort();
      });
    } catch (e) {
      console.log(`  (no se pudo dejar la página como estaba: ${e.message.split('\n')[0]})`);
    }
  });
  await step(page, 'a 320 px, las cifras ocupan tres columnas compactas y el grafo empieza antes', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    const r = await page.evaluate(() => {
      const stats = document.querySelector('.stats').getBoundingClientRect();
      const graph = document.querySelector('.graph-panel').getBoundingClientRect();
      return { alto: Math.round(stats.height), grafo: Math.round(graph.top + scrollY), ancho: document.documentElement.scrollWidth };
    });
    if (r.alto > 170) throw new Error(`las cifras ocupan ${r.alto} px de alto (compactas: hasta 170)`);
    if (r.grafo > 450) throw new Error(`el grafo empieza a ${r.grafo} px del inicio de la página`);
    if (r.ancho > 320) throw new Error(`la página se desborda a ${r.ancho} px`);
  });
  await step(page, 'a 320 px, un enlace «ir al grafo» salta al panel sin recorrer las cifras', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    const link = page.locator('#to-graph');
    if (!(await link.isVisible())) throw new Error('el enlace al grafo no se ve a 320 px');
    const nombre = (await link.textContent()).trim();
    if (!nombre || /^graph\./.test(nombre)) throw new Error(`el enlace no tiene texto traducido: «${nombre}»`);
    await link.click();
    const r = await page.evaluate(() => ({
      foco: document.activeElement && document.activeElement.id,
      arriba: Math.round(document.querySelector('.graph-panel').getBoundingClientRect().top),
    }));
    if (r.foco !== 'graph-panel') throw new Error(`el foco quedó en «${r.foco}», no en el panel del grafo`);
    if (r.arriba > 60) throw new Error(`el panel del grafo quedó a ${r.arriba} px del borde superior de la pantalla`);
  });
  await page.context().close();
}

if (seccion('Calidad del 3D'))
{
  /* El nivel de calidad del 3D (quality.js). En el modo anfitrión lo pide la URL del marco (&quality=, que el anfitrión de
     prueba de las e2e, e2e/anfitrion.html, pasa tal cual con el GitHub simulado), y el marco le avisa cuándo empieza a armar
     el 3D y cuándo dibujó su primer cuadro. Al perderse el contexto de WebGL se baja un nivel en vivo, y por debajo de `low`
     queda la 2D. Fuera de un marco, una carga que no terminó (la marca q3d-loading sigue puesta: la pestaña reventó) hace
     arrancar un nivel más abajo. */
  const OFF = 'El 3D está apagado en este equipo: la última vez no alcanzó la memoria.';
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  // el marco tiene origen opaco: sus fuentes se piden en modo CORS, y PantherIA sirve /gb/ con este permiso (como host.spec.mjs)
  await page.route(
    (url) => url.origin === base && !/^\/(e2e|tools)\//.test(url.pathname),
    async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, headers: { ...res.headers(), 'access-control-allow-origin': '*' } });
    },
  );
  // la instancia del 3D (no se expone): la del último cuadro que dibujó, en la página o en el marco
  await page.addInitScript(() => {
    const hook = () => {
      const G3 = window.GB?.Graph3D?.prototype;
      if (!G3) return setTimeout(hook, 5);
      const step = G3.stepCamera;
      G3.stepCamera = function (...args) {
        window.__g3 = this;
        return step.apply(this, args);
      };
    };
    hook();
  });
  const avisos = () => page.evaluate(() => window.anfitrion.recibidos.filter((m) => m.type === 'quality').map((m) => `${m.level}:${m.state}`).join(' '));
  const listo = (level) =>
    page.waitForFunction((l) => window.anfitrion?.recibidos.some((m) => m.type === 'quality' && m.level === l && m.state === 'ready'), level, { timeout: T(20000) }).catch(async () => {
      throw new Error(`el marco no avisó que el 3D en ${level} dibujó su primer cuadro (avisos: «${await avisos().catch(() => '')}»)`);
    });
  /** Abre el anfitrión de prueba con ese nivel y espera el primer cuadro del 3D; devuelve el marco. */
  const enMarco = async (quality) => {
    await page.goto(`${base}/e2e/anfitrion.html?repo=o/r&quality=${quality}`);
    await listo(quality);
    return page.frames().find((f) => f !== page.mainFrame());
  };
  /** El contexto del lienzo del 3D (no el del minimapa): el que ya tiene (pedir el otro tipo devuelve null). */
  const lienzo = (frame) =>
    frame.evaluate(() => {
      const c = document.querySelector('#graph3d canvas.g3-canvas');
      const gl = c && (c.getContext('webgl2') || c.getContext('webgl'));
      return gl ? { antialias: gl.getContextAttributes().antialias, lost: gl.isContextLost() } : null;
    });
  const perder = (frame) =>
    frame.evaluate(() => {
      const c = document.querySelector('#graph3d canvas.g3-canvas');
      window.__perdido = c;
      (c.getContext('webgl2') || c.getContext('webgl')).getExtension('WEBGL_lose_context').loseContext();
    });
  await step(page, '?quality=low: el lienzo del 3D va sin antialias y con lo del nivel bajo, y el marco avisa al anfitrión que empieza y que dibujó', async () => {
    const frame = await enMarco('low');
    const r = await lienzo(frame);
    if (r?.antialias !== false) throw new Error(`el contexto del 3D: ${JSON.stringify(r)}`);
    const q = await frame.evaluate(() => {
      const g = window.__g3;
      return g && { stars: g.stars.geometry.attributes.position.count, dust: g.dust.geometry.attributes.position.count, labels: g.maxLabels, segs: g.world?.segs, clouds: g.world?.clouds.geometry.instanceCount, dprMax: g.dprMax, dprMin: g.dprMin };
    });
    const want = { stars: 300, dust: 0, labels: 60, segs: 64, clouds: 12 * 4, dprMax: 1, dprMin: 0.75 };
    if (JSON.stringify(q) !== JSON.stringify(want)) throw new Error(`el 3D en low: ${JSON.stringify(q)} (se esperaba ${JSON.stringify(want)})`);
    const a = await avisos();
    if (a !== 'low:start low:ready') throw new Error(`avisos al anfitrión: «${a}»`);
  });
  await step(page, '?quality=high: el lienzo del 3D va con antialias', async () => {
    const r = await lienzo(await enMarco('high'));
    if (r?.antialias !== true) throw new Error(`el contexto del 3D: ${JSON.stringify(r)}`);
  });
  await step(page, 'con la página en el fondo, perder el contexto no baja el nivel: al volver a verse, el 3D se rearma en el mismo (high)', async () => {
    // el celular suelta la GPU de una página que pasa al fondo: eso no es falta de memoria
    const fondo = await enMarco('high');
    await fondo.waitForFunction(() => window.__g3?.nodes.size > 0, null, { timeout: T(20000) }).catch(() => {
      throw new Error('el 3D en high no llegó a dibujar los commits del repo');
    });
    const viejo = await fondo.evaluate(() => {
      // la página «se oculta»: visibilityState del documento, y su aviso
      window.__vis = 'hidden';
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.__vis });
      document.dispatchEvent(new Event('visibilitychange'));
      // este oyente va después del de la app: cuando corre, la app ya atendió la pérdida
      document.querySelector('#graph3d canvas.g3-canvas').addEventListener('webglcontextlost', () => (window.__perdio = true));
      return (window.__viejo = window.__g3).nodes.size;
    });
    await perder(fondo);
    await fondo.waitForFunction(() => window.__perdio, null, { timeout: T(5000) });
    await page.waitForTimeout(300);
    const oculta = await fondo.evaluate(() => ({
      mismo: document.querySelector('#graph3d canvas.g3-canvas') === window.__perdido,
      boton: !document.querySelector('#view-3d').disabled && document.querySelector('#view-3d').getAttribute('aria-pressed') === 'true',
    }));
    const a0 = await avisos();
    if (a0 !== 'high:start high:ready' || !oculta.mismo || !oculta.boton) throw new Error(`en el fondo no tenía que pasar nada: ${JSON.stringify(oculta)}, avisos «${a0}»`);
    await fondo.evaluate(() => {
      window.__vis = 'visible';
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(() => window.anfitrion.recibidos.filter((m) => m.type === 'quality' && m.state === 'ready').length >= 2, null, { timeout: T(20000) }).catch(async () => {
      throw new Error(`al volver a verse el 3D no se rearmó (avisos: «${await avisos()}»)`);
    });
    const a = await avisos();
    if (a !== 'high:start high:ready high:start high:ready') throw new Error(`avisos al anfitrión: «${a}»`);
    await fondo.waitForFunction(() => window.__g3 !== window.__viejo, null, { timeout: T(5000) });
    const r = await fondo.evaluate(() => ({
      nuevo: document.querySelector('#graph3d canvas.g3-canvas') !== window.__perdido,
      lienzos: document.querySelectorAll('#graph3d canvas.g3-canvas').length,
      commits: window.__g3.nodes.size,
      boton: !document.querySelector('#view-3d').disabled && document.querySelector('#view-3d').getAttribute('aria-pressed') === 'true',
    }));
    if (!r.nuevo || r.lienzos !== 1 || r.commits !== viejo || !r.boton) throw new Error(`después de volver: ${JSON.stringify(r)} (el caído tenía ${viejo} commits)`);
    const c = await lienzo(fondo);
    if (c?.antialias !== true || c.lost) throw new Error(`el contexto del 3D nuevo: ${JSON.stringify(c)}`);
    // un segundo aviso de «visible» no rearma otra vez: el oyente fue de una sola vez
    await fondo.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForTimeout(300);
    const a2 = await avisos();
    if (a2 !== a) throw new Error(`otro «visible» volvió a rearmar: «${a2}»`);
  });
  await step(page, 'un cuadro entre la pérdida del contexto y su aviso no dibuja: estrenar un material ahí no lanza, y después baja un nivel', async () => {
    // three se entera de la pérdida recién con webglcontextlost, que llega en otra tarea. En la puerta completa, con el equipo
    // cargado, el cuadro que dibujaba por primera vez los commits recién llegados caía en ese hueco, three compilaba su
    // material con el contexto perdido y lanzaba «Cannot read properties of null (reading 'trim')»
    const f = await enMarco('high');
    await f.waitForFunction(() => window.__g3?.nodes.size > 0 && window.__g3.drawn, null, { timeout: T(20000) }).catch(() => {
      throw new Error('el 3D en high no llegó a dibujar los commits del repo');
    });
    const error = await f.evaluate(() => {
      const g = (window.__viejo = window.__g3);
      g.renderer.getContext().getExtension('WEBGL_lose_context').loseContext();
      // en el mismo turno, antes del aviso: un cuadro con algo que three todavía no compiló
      g.scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial({ color: 0x2ea043 })));
      g.needsRender = true;
      try {
        g.frame(performance.now());
        return '';
      } catch (err) {
        return err.message;
      }
    });
    if (error) throw new Error(`el cuadro con el contexto perdido lanzó: ${error}`);
    await listo('medium');
    await f.waitForFunction(() => window.__g3 !== window.__viejo, null, { timeout: T(5000) }).catch(() => {
      throw new Error('el 3D nuevo no dibujó ningún cuadro');
    });
    const a = await avisos();
    if (a !== 'high:start high:ready medium:start medium:ready') throw new Error(`avisos al anfitrión: «${a}»`);
  });
  let frame = null;
  await step(page, 'en medium, al perderse el contexto de WebGL el 3D sigue, un nivel más abajo (low), y lo avisa', async () => {
    frame = await enMarco('medium');
    // con el repo del anfitrión ya dibujado en el 3D: el nuevo lo tiene que traer sin esperar a la próxima consulta
    await frame.waitForFunction(() => window.__g3?.nodes.size > 0, null, { timeout: T(20000) }).catch(() => {
      throw new Error('el 3D en medium no llegó a dibujar los commits del repo');
    });
    const viejo = await frame.evaluate(() => (window.__viejo = window.__g3).nodes.size);
    await perder(frame);
    await listo('low');
    await frame.waitForFunction(() => window.__g3 !== window.__viejo, null, { timeout: T(5000) }).catch(() => {
      throw new Error('el 3D nuevo no dibujó ningún cuadro');
    });
    const commits = await frame.evaluate(() => window.__g3.nodes.size);
    if (commits !== viejo) throw new Error(`el 3D nuevo tiene ${commits} commits y el caído tenía ${viejo}`);
    const r = await frame.evaluate(() => ({
      nuevo: !!document.querySelector('#graph3d canvas.g3-canvas') && document.querySelector('#graph3d canvas.g3-canvas') !== window.__perdido,
      lienzos: document.querySelectorAll('#graph3d canvas.g3-canvas').length,
      boton: !document.querySelector('#view-3d').disabled && document.querySelector('#view-3d').getAttribute('aria-pressed') === 'true',
      visible: !document.querySelector('#graph3d').hidden,
    }));
    if (!r.nuevo || r.lienzos !== 1 || !r.boton || !r.visible) throw new Error(`después de perder el contexto: ${JSON.stringify(r)}`);
    const c = await lienzo(frame);
    if (c?.antialias !== false || c.lost) throw new Error(`el contexto del 3D nuevo: ${JSON.stringify(c)}`);
    const a = await avisos();
    if (a !== 'medium:start medium:ready low:start low:ready') throw new Error(`avisos al anfitrión: «${a}»`);
  });
  await step(page, 'en low, al perderse otra vez el contexto queda la vista 2D y el botón 3D, deshabilitado y con su motivo', async () => {
    if (!frame) throw new Error('el paso anterior no llegó a low');
    await perder(frame);
    await frame.waitForFunction(() => document.querySelector('#view-3d').disabled, null, { timeout: T(5000) }).catch(() => {
      throw new Error('el botón 3D sigue habilitado');
    });
    const r = await frame.evaluate(() => ({
      title: document.querySelector('#view-3d').title,
      v2d: document.querySelector('#view-2d').getAttribute('aria-pressed'),
      g3: document.querySelector('#graph3d').hidden,
      g2: document.querySelector('#graph').hidden,
      restos: document.querySelector('#graph3d').childElementCount, // ni el lienzo ni las etiquetas del 3D caído
    }));
    if (r.title !== OFF) throw new Error(`el título del botón 3D: «${r.title}»`);
    if (r.v2d !== 'true' || !r.g3 || r.g2 || r.restos) throw new Error(`la vista: ${JSON.stringify(r)}`);
  });
  await step(page, 'fuera de un marco, si la carga anterior no terminó (q3d-loading = high), arranca un nivel más abajo (medium) y lo recuerda al dibujar', async () => {
    // la marca de una carga que no terminó, puesta antes que la app (cerrar o recargar la pestaña la borra: no es reventar)
    await page.addInitScript(() => {
      if (window.parent !== window || sessionStorage.getItem('prueba-q3d')) return;
      sessionStorage.setItem('prueba-q3d', '1');
      localStorage.setItem('graphbranch:q3d-loading', JSON.stringify('high'));
    });
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    await page.waitForFunction(() => localStorage.getItem('graphbranch:q3d') === '"medium"' && localStorage.getItem('graphbranch:q3d-loading') === null, null, { timeout: T(15000) }).catch(async () => {
      const s = await page.evaluate(() => ({ q3d: localStorage.getItem('graphbranch:q3d'), loading: localStorage.getItem('graphbranch:q3d-loading') }));
      throw new Error(`no arrancó en medium: ${JSON.stringify(s)}`);
    });
    const r = await lienzo(page.mainFrame());
    if (r?.antialias !== false) throw new Error(`el contexto del 3D en medium: ${JSON.stringify(r)}`);
  });
  await page.context().close();
  const sinTarjeta = await openPage({ software: true });
  /** Carga la demo y devuelve los niveles del 3D que se empezaron a armar, el guardado y si el botón 3D quedó apagado. */
  const armado = async () => {
    await sinTarjeta.goto(`${base}/index.html?lang=es`);
    await loaded(sinTarjeta);
    // su primer cuadro borra la marca de carga
    await sinTarjeta.waitForFunction(() => window.__niveles?.length && localStorage.getItem('graphbranch:q3d-loading') === null, null, { timeout: T(15000) });
    return sinTarjeta.evaluate(() => ({ niveles: window.__niveles.join(), q3d: localStorage.getItem('graphbranch:q3d'), boton: document.querySelector('#view-3d').disabled }));
  };
  await sinTarjeta.addInitScript(() => {
    // antes de armar el 3D, la app anota su nivel en la marca de carga
    window.__niveles = [];
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k === 'graphbranch:q3d-loading' && v !== 'null') window.__niveles.push(v);
      return real.call(this, k, v);
    };
  });
  await step(sinTarjeta, 'sin tarjeta gráfica (WebGL lo dibuja el procesador), el 3D arranca en low y no lo recuerda como nivel del equipo', async () => {
    const st = await armado();
    const ctx = await lienzo(sinTarjeta.mainFrame());
    if (st.niveles !== '"low"' || st.q3d !== null || st.boton || ctx?.antialias !== false) throw new Error(`el 3D sin tarjeta: ${JSON.stringify({ ...st, ctx })}`);
    // con un nivel ya guardado de cuando sí había tarjeta: arranca igual en low y lo guardado queda como estaba
    await sinTarjeta.evaluate(() => localStorage.setItem('graphbranch:q3d', '"high"'));
    const otra = await armado();
    if (otra.niveles !== '"low"' || otra.q3d !== '"high"') throw new Error(`con high guardado y sin tarjeta: ${JSON.stringify(otra)}`);
  });
  await sinTarjeta.context().close();
}

if (seccion('Galaxias: cortar un salto hiperespacial'))
{
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  // la vista 3D no se expone: se toma la instancia del primer cuadro que dibuja
  await page.addInitScript(() => {
    const hook = () => {
      const G3 = window.GB?.Graph3D?.prototype;
      if (!G3) return setTimeout(hook, 5);
      const step = G3.stepCamera;
      G3.stepCamera = function (...args) {
        window.__g3 = this;
        return step.apply(this, args);
      };
    };
    hook();
  });
  await step(page, 'pasar a 2D en pleno salto no deja mal el campo de visión', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    if (!(await page.locator('#graph3d canvas').count())) return console.log('    (sin WebGL: se salta)');
    await page.click('#galaxy-btn');
    await page.waitForTimeout(2500);
    const fov0 = await page.evaluate(() => {
      const g = window.__g3;
      const to = [...g.gx.gals.values()].find((G) => G !== g.gx.focus);
      g.gx.jumpTo(to);
      return g.camera.fov;
    });
    await page.waitForTimeout(1900); // carga (1,1 s) y un poco de túnel, donde el campo de visión se abre
    const mid = await page.evaluate(() => window.__g3.camera.fov);
    await page.click('#view-2d');
    await page.click('#view-3d');
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => window.__g3.camera.fov);
    await page.click('#galaxy-btn');
    if (Math.abs(mid - fov0) < 1) throw new Error(`el salto no llegó al túnel (campo de visión ${mid.toFixed(1)}°)`);
    if (Math.abs(after - fov0) > 0.01) throw new Error(`el campo de visión quedó en ${after.toFixed(1)}° (era ${fov0.toFixed(1)}°)`);
  });

  await step(page, 'las etiquetas del 3D reservan el ancho y el alto que ocupan (iteración 439)', async () => {
    if (!(await page.locator('#graph3d canvas').count())) return;
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    await page.waitForFunction(() => [...(window.__g3?.heads.values() || [])].filter((it) => it.el?.querySelector('.h3-ci') && it.el.offsetWidth).length > 2, null, { timeout: T(15000) });
    const cortas = await page.evaluate(async () => {
      await document.fonts.ready;
      window.__g3.onFonts();
      // de cada una se mide una copia a la vista: la cámara esconde etiquetas, y la de la rama por defecto solo se medía a veces
      const medir = (it) => {
        const c = it.el.cloneNode(true);
        c.hidden = false;
        c.style.display = '';
        it.el.after(c);
        const r = [it.data.name, it.w, Math.round(c.getBoundingClientRect().width * 10) / 10, c.offsetHeight];
        c.remove();
        return r;
      };
      const heads = [...window.__g3.heads.values()];
      for (const it of heads) if (!it.el) window.__g3.makeHead(it);
      if (!heads.some((it) => it.parts.isDefault)) return ['falta la rama por defecto'];
      const todas = heads.map(medir);
      return todas.filter(([, w, real, alto]) => Math.abs(real - w) > 2 || alto !== 24);
    });
    if (cortas.length) throw new Error(`reservado y real no coinciden: ${JSON.stringify(cortas)}`);
  });

  await step(page, 'al llegar a una galaxia, el lector de pantalla oye el nombre una vez y sin glifos', async () => {
    if (!(await page.locator('#graph3d canvas').count())) return;
    await page.click('#galaxy-btn');
    await page.waitForTimeout(2500);
    const said = await page.evaluate(async () => {
      const g = window.__g3;
      // lo que leería un lector del rótulo de llegada: sus regiones vivas que no estén escondidas
      const live = () =>
        [...g.wrap.querySelectorAll('[class^=gx-arrive]')]
          .filter((el) => el.matches('[role=status], [role=alert], [aria-live]') && !el.closest('[aria-hidden=true]'))
          .map((el) => el.textContent.trim())
          .join(' | ');
      const out = [];
      const mo = new MutationObserver(() => {
        const t = live();
        if (t && t !== out[out.length - 1]) out.push(t);
      });
      mo.observe(g.wrap, { subtree: true, childList: true, characterData: true });
      const name = [...g.gx.gals.keys()].find((n) => n !== g.gx.focus?.name);
      // con el reloj de la app corriendo un día por segundo, la edad del último commit cambia mientras el rótulo está a la vista
      const ago = GB.i18n.timeAgo;
      const t0 = Date.now();
      GB.i18n.timeAgo = (ms, now = Date.now()) => ago(ms, now + 86400 * (now - t0));
      const tick = setInterval(() => g.gx.renderArrival(), 200);
      try {
        g.focusBranch(name);
        await new Promise((r) => setTimeout(r, 4000));
      } finally {
        clearInterval(tick);
        GB.i18n.timeAgo = ago;
      }
      mo.disconnect();
      return { name, out: out.filter((t) => t.includes(name)), otras: out.filter((t) => !t.includes(name)), todo: out }; // la cámara puede pasar antes por otra galaxia
    });
    await page.click('#galaxy-btn');
    const glyphs = said.todo.filter((t) => /[▓▒░]/.test(t));
    if (glyphs.length) throw new Error(`se leyeron ${glyphs.length} versiones a medio descifrar, como «${glyphs[0]}»`);
    // una vez al llegar; puede sumar los planetas cuando llegan los archivos de la rama
    if (said.out.length > 3) throw new Error(`lo que se lee cambió ${said.out.length} veces: ${said.out.map((t) => `«${t}»`).join(', ')}`);
    if (!said.out.length) throw new Error(`no se lee el nombre de la galaxia (${said.name}); se oyó: ${said.otras.join(', ')}`);
  });

  await step(page, 'color por antigüedad: los planetas toman el color de su último cambio, con su leyenda, y se recuerda (ítem 241)', async () => {
    if (!(await page.locator('#graph3d canvas').count())) return;
    await page.click('#galaxy-btn');
    await page.waitForTimeout(2500); // la cámara termina de entrar al espacio
    await page.evaluate(() => window.__g3.focusBranch(window.__g3.gx.gals.has('main') ? 'main' : [...window.__g3.gx.gals.keys()][0]));
    await page.waitForFunction(() => window.__g3.gx.sys?.aged && window.__g3.gx.focus?.name === 'main', null, { timeout: T(10000) });
    await page.evaluate(() => window.__g3.gx.setSysOpen(true));
    const read = () => page.evaluate(() => {
      const gx = window.__g3.gx;
      const card = document.querySelector('.gx-card');
      return {
        hex: [...new Set(gx.sys.planets.map((p) => p.hex))].length,
        ok: gx.sys.planets.every((p) => p.hex === GB.Galaxy.ageOf(p)?.hex),
        kinds: [...card.querySelectorAll('.gx-w-kind')].map((e) => e.textContent),
        press: card.querySelector('.gx-age-btn').getAttribute('aria-pressed'),
        key: [...card.querySelectorAll('.gx-age-key:not([hidden]) li')].map((e) => e.textContent.replace(/\s/g, ' ')),
        saved: localStorage.getItem('graphbranch:galaxyAge'),
      };
    });
    const antes = await read();
    if (antes.press !== 'false' || antes.key.length || antes.ok) throw new Error('sin pulsar: ' + JSON.stringify(antes));
    await page.click('.gx-age-btn');
    const con = await read();
    if (con.press !== 'true' || !con.ok || con.hex < 4 || con.saved !== 'true') throw new Error('por antigüedad: ' + JSON.stringify(con));
    if (con.key.join() !== '≤ 7 d,≤ 30 d,≤ 90 d,≤ 365 d,> 365 d') throw new Error('la leyenda dice: ' + con.key.join());
    if (!con.kinds.length || !con.kinds.every((k) => /^hace |^ahora$|^\d+ [a-z]{3,4}\.?( \d{4})?$/.test(k))) throw new Error('la lista no dice cuándo cambió cada uno: ' + con.kinds.join());
    // las edades que llegan aparte (una carpeta) y lo que no se sabe: ni fecha ni un tramo inventado
    const poco = await page.evaluate(async () => {
      const gx = window.__g3.gx;
      const { sys, focus } = gx;
      const was = sys.data.files.map((f) => f.at);
      const opts = window.__g3.opts;
      const load = opts.loadAges;
      for (const x of [...sys.planets, ...sys.data.files]) delete x.at;
      opts.loadAges = () => ({ at: new Map([[sys.worlds[0].path, Date.now()]]), before: Date.now() - 40 * 864e5 });
      await gx.ensureAges(focus, sys.data);
      const w = [...document.querySelectorAll('.gx-w-kind')].map((e) => e.textContent);
      const out = { first: sys.worlds[0].hex, other: sys.worlds[1].hex, kinds: w.slice(0, 2), key: document.querySelector('.gx-age-key li:last-child').textContent };
      const old = GB.Galaxy.ageOf({ before: Date.now() - 400 * 864e5 })?.days === Infinity;
      opts.loadAges = () => ({ at: new Map(sys.data.files.map((f, i) => [f.path, was[i]])), before: null });
      await gx.ensureAges(focus, sys.data);
      opts.loadAges = load;
      return { ...out, old };
    });
    if (poco.first !== '#ffe08a' || poco.other !== '#8b9390' || poco.kinds[1] !== 'Fecha desconocida' || poco.key !== 'Fecha desconocida' || !poco.old) throw new Error('sin fecha: ' + JSON.stringify(poco));
    await page.click('.gx-age-btn');
    const sin = await read();
    if (sin.ok || sin.key.length || sin.saved !== null || sin.kinds.join() !== antes.kinds.join()) throw new Error('al soltarlo: ' + JSON.stringify(sin));
    await page.click('#galaxy-btn');
  });

  await step(page, 'cambiar de repo mientras cargan los archivos de una galaxia no los deja en el nuevo', async () => {
    if (!(await page.locator('#graph3d canvas').count())) return;
    await page.click('#galaxy-btn');
    await page.waitForTimeout(2500);
    const r = await page.evaluate(async () => {
      const gx = window.__g3.gx;
      const P = window.GB.DemoSource.prototype;
      const files = P.files;
      let release;
      const gate = new Promise((ok) => (release = ok));
      P.files = function (...args) {
        const out = files.apply(this, args);
        return gate.then(() => out); // la respuesta queda retenida hasta después del cambio de repo
      };
      try {
        gx.cache.clear();
        gx.lastData.clear();
        const G = [...gx.gals.values()][0];
        gx.ensureFiles(G, performance.now());
        gx.reset(); // lo que hace connect() al cambiar de repositorio
        release();
        await new Promise((ok) => setTimeout(ok, 1200)); // la demo tarda 350–800 ms, como si viniera de la red
        return { name: G.name, leaked: gx.lastData.has(G.name) };
      } finally {
        P.files = files;
      }
    });
    await page.click('#galaxy-btn');
    if (r.leaked) throw new Error(`los archivos de «${r.name}» del repo anterior quedaron para el nuevo`);
  });
  await page.context().close();
}

if (seccion('Efectos 3D con la vista 2D'))
{
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await page.addInitScript(() => {
    const hook = () => {
      const G3 = window.GB?.Graph3D?.prototype;
      if (!G3) return setTimeout(hook, 5);
      const step = G3.stepCamera;
      G3.stepCamera = function (...args) {
        window.__g3 = this;
        return step.apply(this, args);
      };
    };
    hook();
  });
  await step(page, 'lo que llega mientras se ve la 2D no se acumula para la 3D', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    if (!(await page.locator('#graph3d canvas').count())) return console.log('    (sin WebGL: se salta)');
    await page.waitForFunction(() => window.__g3, null, { timeout: T(5000) });
    await page.click('#view-2d');
    const before = await page.evaluate(() => window.__g3.nodes.size);
    // la demo trae commits cada 3 a 7 s: se espera a que llegue alguno con la 3D escondida
    await page.waitForFunction((n) => window.__g3.nodes.size > n, before, { timeout: T(30000) });
    await page.waitForTimeout(500);
    const q = await page.evaluate(() => ({ pending: window.__g3.pending.length, dying: window.__g3.dying.length }));
    await page.click('#view-3d');
    if (q.pending || q.dying) throw new Error(`la vista 3D escondida acumuló ${q.pending} efectos y ${q.dying} commits por desvanecer`);
  });
  await page.context().close();
}

if (seccion('El grafo en una ventana flotante'))
{
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  // lo que muestra la ventana flotante: su dibujo, la línea de abajo y el título
  const flotante = () =>
    page.evaluate(() => {
      const w = window.documentPictureInPicture.window;
      const img = w?.document.querySelector('img');
      return w && { title: w.document.title, lang: w.document.documentElement.lang, nota: w.document.querySelector('p')?.textContent, alt: img?.alt, ancho: img?.naturalWidth || 0, src: img?.src || '', scripts: w.document.querySelectorAll('script').length };
    });
  const dibujada = (antes = '') =>
    page.waitForFunction((src) => {
      const img = window.documentPictureInPicture.window?.document.querySelector('img');
      return img?.complete && img.naturalWidth && img.src !== src;
    }, antes, { timeout: T(40000) });
  await step(page, 'la ventana lleva el grafo 2D, el repo y lo último que pasó, y el botón queda apretado', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    await page.click('#view-3d');
    if (await page.isVisible('#pip-btn')) throw new Error('el botón sale en 3D');
    await page.click('#view-2d');
    await page.click('#pip-btn');
    await dibujada();
    const v = await flotante();
    if (!/ · GraphBranch$/.test(v.title) || v.lang !== 'es' || !/^Vista 2D de .+/.test(v.alt) || !v.nota || v.ancho < 300 || v.scripts) throw new Error(JSON.stringify({ ...v, src: '' }));
    const dibujo = decodeURIComponent(v.src.slice(v.src.indexOf(',') + 1));
    const puntos = (dibujo.match(/<circle/g) || []).length;
    if (puntos < 10) throw new Error(`el dibujo solo tiene ${puntos} puntos`);
    if ((await page.getAttribute('#pip-btn', 'aria-pressed')) !== 'true') throw new Error('el botón no quedó apretado');
  });
  await step(page, 'con la pestaña tapada (sin cuadros de dibujo) el grafo se sigue poniendo al día, y el tema llega a la ventana', async () => {
    // una pestaña tapada no recibe cuadros del navegador
    await page.evaluate(() => {
      window.__raf = window.requestAnimationFrame;
      window.requestAnimationFrame = () => 0;
    });
    try {
      const nodos = () => page.evaluate(() => document.querySelectorAll('#graph .node').length + ' ' + document.querySelector('#graph svg').innerHTML.length);
      const antes = [await nodos(), (await flotante()).src];
      await page.waitForFunction(([n]) => document.querySelectorAll('#graph .node').length + ' ' + document.querySelector('#graph svg').innerHTML.length !== n, antes, { timeout: T(30000) });
      await dibujada(antes[1]);
      const claro = await page.evaluate(() => window.documentPictureInPicture.window.document.body.style.background);
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'light' : 'dark'));
      await page.waitForFunction((c) => window.documentPictureInPicture.window.document.body.style.background !== c, claro, { timeout: T(10000) });
    } finally {
      await page.evaluate(() => {
        window.requestAnimationFrame = window.__raf;
        document.documentElement.removeAttribute('data-theme');
      });
    }
  });
  await step(page, 'se cierra con el mismo botón, al pasar a 3D o a los agentes y desde la propia ventana, y se puede volver a abrir', async () => {
    const cerrada = async (como) => {
      await page.waitForFunction(() => !window.documentPictureInPicture.window, null, { timeout: T(5000) }).catch(() => Promise.reject(new Error(`sigue abierta: ${como}`)));
      if ((await page.getAttribute('#pip-btn', 'aria-pressed')) !== 'false') throw new Error(`el botón sigue apretado: ${como}`);
    };
    const abrir = async () => {
      await page.click('#pip-btn');
      await dibujada();
    };
    await page.click('#pip-btn');
    await cerrada('con el botón');
    await abrir();
    await page.click('#view-3d');
    await cerrada('al pasar a 3D');
    await page.click('#view-2d');
    await abrir();
    await page.click('#view-agents');
    await cerrada('al pasar a los agentes');
    await page.click('#view-2d');
    await abrir();
    await page.evaluate(() => window.documentPictureInPicture.window.close());
    await cerrada('desde la ventana');
  });
  await step(page, 'al pasar a otro repo la ventana muestra el nuevo, y con todos a la vez se cierra', async () => {
    const gh = fakeGitHub();
    for (const r of ['o/a', 'o/b']) gh.repo(r);
    await page.unroute('https://api.github.com/**');
    await page.route('https://api.github.com/**', gh.handle);
    await page.goto(`${base}/index.html?lang=es&repo=o/a&repo=o/b`);
    await loaded(page);
    await page.waitForFunction(() => [...document.querySelectorAll('#repo-tabs .rt')].filter((t) => t.dataset.state === 'live').length === 2, null, { timeout: T(15000) });
    await page.click('#view-2d');
    const titulo = (de) => page.waitForFunction((r) => window.documentPictureInPicture.window?.document.title === `${r} · GraphBranch`, de, { timeout: T(15000) });
    await page.click('#repo-tabs .rt:nth-of-type(1) .rt-main');
    await page.click('#pip-btn');
    await dibujada();
    await titulo('o/a');
    await page.click('#repo-tabs .rt:nth-of-type(2) .rt-main');
    await titulo('o/b');
    await page.click('#all-tab');
    await page.waitForFunction(() => !window.documentPictureInPicture.window, null, { timeout: T(10000) });
    await page.click('#all-tab');
  });
  await step(page, 'si el navegador no la abre lo dice, y sin esa función el botón no sale', async () => {
    await page.evaluate(() => (window.documentPictureInPicture.requestWindow = () => Promise.reject(new DOMException('no', 'NotAllowedError'))));
    page.errors.length = 0;
    await page.click('#pip-btn');
    await page.waitForFunction(() => document.querySelector('#snap-note').textContent === 'El navegador no abrió la ventana flotante.', null, { timeout: T(5000) });
    page.errors.length = 0; // el rechazo se anota en la consola a propósito
    await page.addInitScript(() => delete window.documentPictureInPicture);
    await page.reload();
    await loaded(page);
    await page.click('#view-2d');
    if (!(await page.isVisible('#svg-btn')) || (await page.isVisible('#pip-btn'))) throw new Error('el botón sale sin la función del navegador');
  });
  await page.context().close();
}

if (seccion('Avisos en voz alta'))
{
  // ítem 300: la voz se reemplaza por una que anota lo que se le pide decir
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await page.addInitScript(() => {
    window.__dicho = [];
    window.__voces = [{ name: 'Local', lang: 'es-ES', localService: true, default: true }, { name: 'De la red', lang: 'en-US', localService: false, default: false }];
    const synth = Object.assign(new EventTarget(), {
      getVoices: () => window.__voces,
      speak(u) {
        window.__dicho.push([u.voice.name, u.lang, u.text]);
        setTimeout(() => u.onend?.(), 50);
      },
      cancel() {},
    });
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, get: () => synth });
    window.SpeechSynthesisUtterance = class {
      constructor(text) {
        this.text = text;
      }
    };
  });
  const dicho = () => page.evaluate(() => window.__dicho);
  await step(page, 'apagada no dice nada; encendida en Ajustes, dice cómo suena y cada aviso nuevo con la voz del equipo', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    await page.waitForSelector('#toasts .toast', { timeout: T(40000) }); // ya hubo un aviso
    if ((await dicho()).length) throw new Error(`habló apagada: ${JSON.stringify(await dicho())}`);
    await clickMas(page, '#settings-btn');
    if (await page.isChecked('#voice')) throw new Error('viene encendida');
    const ayuda = await page.textContent('#voice-help');
    if (!/^Dice cada aviso con una voz instalada en este equipo/.test(ayuda)) throw new Error(`la ayuda dice «${ayuda}»`);
    await page.check('#voice');
    await page.click('#settings-form [type=submit]');
    await page.waitForFunction(() => window.__dicho.length >= 1, null, { timeout: T(5000) });
    const [primera] = await dicho();
    if (JSON.stringify(primera) !== JSON.stringify(['Local', 'es-ES', 'Así se van a oír los avisos.'])) throw new Error(JSON.stringify(primera));
    await page.waitForFunction(() => window.__dicho.length >= 2, null, { timeout: T(40000) });
    const aviso = (await dicho())[1][2];
    // la voz no dice los signos (js/voice.js): «PR #36» se oye «PR 36»
    const panel = (await page.$$eval('#feed .act', (els) => els.map((e) => e.textContent).join(' '))).replace(/[\u2066-\u2069\u200e\u200f`*_#<>|]/g, ' ').replace(/\s+/g, ' ');
    if (!aviso || !panel.includes(aviso.split('. ')[0].slice(0, 12))) throw new Error(`dijo «${aviso}», que no está en el panel`);
  });
  await step(page, 'en modo TV calla, y habla si ahí se enciende el sonido', async () => {
    await page.click('#tv-btn');
    const antes = (await dicho()).length;
    const panel = await page.$eval('#feed .act', (e) => e.textContent);
    await page.waitForFunction((t) => document.querySelector('#feed .act').textContent !== t, panel, { timeout: T(40000) });
    await page.waitForTimeout(300);
    if ((await dicho()).length !== antes) throw new Error(`en modo TV habló: ${JSON.stringify((await dicho()).slice(antes))}`);
    await page.mouse.move(400, 300);
    await page.click('#tv-sound');
    await page.waitForFunction((n) => window.__dicho.length > n, antes, { timeout: T(40000) });
    await page.keyboard.press('Escape');
  });
  await step(page, 'en las horas sin avisos (ítem 305) no habla ni notifica, y lo que llega queda en el panel; vacías, vuelve', async () => {
    const hora = (min) => page.evaluate((m) => new Date(Date.now() + m * 60000).toTimeString().slice(0, 5), min);
    await clickMas(page, '#settings-btn');
    await page.fill('#quiet-from', await hora(-60));
    await page.click('#settings-form [type=submit]');
    if (!(await page.$('#settings[open]')) || !(await page.$('#quiet-to:invalid'))) throw new Error('con una sola hora, guarda igual');
    await page.fill('#quiet-to', await hora(60));
    await page.click('#settings-form [type=submit]');
    const guardado = await page.evaluate(() => JSON.parse(localStorage.getItem('graphbranch:quiet')));
    if (!/^\d\d:\d\d$/.test(guardado?.from) || !/^\d\d:\d\d$/.test(guardado?.to)) throw new Error(`guardó ${JSON.stringify(guardado)}`);
    await page.waitForTimeout(500); // lo que ya estaba dicho
    const antes = (await dicho()).length;
    const primero = () => page.$eval('#feed .act', (e) => e.textContent);
    const panel = await primero();
    await page.waitForFunction((t) => document.querySelector('#feed .act').textContent !== t, panel, { timeout: T(40000) });
    await page.waitForTimeout(300);
    if ((await dicho()).length !== antes) throw new Error(`habló en las horas sin avisos: ${JSON.stringify((await dicho()).slice(antes))}`);
    await clickMas(page, '#settings-btn');
    if ((await page.inputValue('#quiet-from')) !== guardado.from) throw new Error('Ajustes no recuerda la hora');
    await page.fill('#quiet-from', '');
    await page.fill('#quiet-to', '');
    await page.click('#settings-form [type=submit]');
    if (await page.evaluate(() => localStorage.getItem('graphbranch:quiet'))) throw new Error('vacías, no se olvidan');
    await page.waitForFunction((n) => window.__dicho.length > n, antes, { timeout: T(40000) });
  });
  await step(page, 'se recuerda al recargar, y sin una voz del equipo en el idioma de la app no habla y Ajustes lo dice', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    await page.waitForFunction(() => window.__dicho.length >= 1, null, { timeout: T(40000) });
    await page.goto(`${base}/index.html?lang=en`); // en inglés solo hay una voz que manda el texto por la red
    await loaded(page);
    await page.waitForSelector('#toasts .toast', { timeout: T(40000) });
    if ((await dicho()).length) throw new Error(`habló con una voz de la red: ${JSON.stringify(await dicho())}`);
    await clickMas(page, '#settings-btn');
    if (!/^This computer has no voice installed/.test(await page.textContent('#voice-help'))) throw new Error('no dice que falta la voz');
    await page.uncheck('#voice'); // encendida, se puede apagar
    await page.click('#settings-form [type=submit]');
    await clickMas(page, '#settings-btn');
    await page.click('#voice', { force: true });
    if (await page.isChecked('#voice')) throw new Error('sin voz, se puede encender');
    await page.focus('#voice');
    if (!(await page.evaluate(() => document.activeElement.id === 'voice' && document.activeElement.getAttribute('aria-disabled') === 'true'))) throw new Error('sin voz, no se llega a la casilla con el teclado');
    await page.evaluate(() => {
      window.__voces.push({ name: 'Nueva', lang: 'en-GB', localService: true, default: false });
      window.speechSynthesis.dispatchEvent(new Event('voiceschanged'));
    });
    await page.check('#voice'); // la voz recién llegada la habilita
    await page.click('#settings-cancel');
  });
  await page.context().close();
}

if (seccion('La cuenta en el ícono de la app'))
{
  // ítem 285: el ícono se reemplaza por uno que anota lo que se le pide, y la ventana se da por oculta sin ocultarla
  const page = await openPage({ viewport: { width: 1280, height: 800 }, permissions: ['notifications'] });
  await page.addInitScript(() => {
    window.__icono = [];
    navigator.setAppBadge = async (n) => void window.__icono.push(n);
    navigator.clearAppBadge = async () => void window.__icono.push(0);
    window.Notification = class {
      static permission = 'granted';
      close() {}
    };
    let oculta = false;
    Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => oculta });
    window.__ocultar = (v) => {
      oculta = v;
      document.dispatchEvent(new Event('visibilitychange'));
    };
  });
  await step(page, 'con las notificaciones encendidas y la ventana oculta, el ícono lleva la cuenta del título, y al volver se borra', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    const icono = () => page.evaluate(() => window.__icono);
    if (JSON.stringify(await icono()) !== '[0]') throw new Error(`al abrir no borra la cuenta de antes: ${JSON.stringify(await icono())}`);
    const titulo = () => page.waitForFunction(() => /^\(\d+\)/.test(document.title), null, { timeout: T(40000) });
    // apagadas: el título cuenta y el ícono no
    await page.evaluate(() => window.__ocultar(true));
    await titulo();
    if ((await icono()).length !== 1) throw new Error('con las notificaciones apagadas toca el ícono');
    await page.evaluate(() => window.__ocultar(false));
    await clickMas(page, '#notify-btn');
    await page.evaluate(() => window.__ocultar(true));
    await titulo();
    const [n, enTitulo] = await page.evaluate(() => [window.__icono.at(-1), Number(/^\((\d+)\)/.exec(document.title)[1])]);
    if (!n || n !== enTitulo) throw new Error(`el ícono dice ${n} y el título ${enTitulo}`);
    await page.evaluate(() => window.__ocultar(false));
    if ((await icono()).at(-1) !== 0) throw new Error('al volver no se borra');
    // otra ventana de la app pudo dejar su cuenta: volver la borra aunque esta no haya puesto ninguna
    const antes = (await icono()).length;
    await page.evaluate(() => (window.__ocultar(true), window.__ocultar(false)));
    const despues = await icono();
    if (despues.length <= antes || despues.at(-1) !== 0) throw new Error('al volver no borra la cuenta de otra ventana');
    await page.evaluate(() => window.__ocultar(true));
    await titulo();
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    if ((await icono()).at(-1) !== 0) throw new Error('al cerrar con la cuenta puesta no se borra');
  });
  await page.context().close();
}

if (seccion('Zumbido del espacio'))
{
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  // el último volumen que se le pidió al zumbido del espacio
  await page.addInitScript(() => {
    const hook = () => {
      const S = window.GB?.Synth?.prototype;
      if (!S) return setTimeout(hook, 5);
      const drone = S.drone;
      S.drone = function (level, ...rest) {
        window.__drone = level;
        return drone.call(this, level, ...rest);
      };
    };
    hook();
  });
  // osciladores vivos: iniciados menos detenidos (los sonidos de cada aviso se detienen solos)
  await page.addInitScript(() => {
    window.__osc = 0;
    const P = window.OscillatorNode?.prototype;
    if (!P) return;
    const start = P.start;
    const stop = P.stop;
    P.start = function (...args) {
      window.__osc++;
      return start.apply(this, args);
    };
    P.stop = function (...args) {
      window.__osc--;
      return stop.apply(this, args);
    };
  });
  const drone = () => page.evaluate(() => window.__drone ?? null);
  const humming = (on) =>
    page.waitForFunction((v) => (window.__drone > 0) === v, on, { timeout: T(4000) }).then(
      () => true,
      () => false,
    );
  await step(page, 'se calla con la pestaña oculta y al entrar al modo TV, y vuelve', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    if (!(await page.locator('#graph3d canvas').count())) return console.log('    (sin WebGL: se salta)');
    await page.click('#sound-btn');
    await page.click('#galaxy-btn');
    if (!(await humming(true))) throw new Error(`con sonido y galaxias no suena el zumbido (${await drone()})`);
    const setHidden = (h) =>
      page.evaluate((hidden) => {
        Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
        Object.defineProperty(document, 'visibilityState', { value: hidden ? 'hidden' : 'visible', configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      }, h);
    await setHidden(true);
    let hiddenOff = await humming(false);
    await page.waitForTimeout(800); // varios turnos de stepAmbience (cada 250 ms): oculta no vuelve a pedirlo
    if (hiddenOff && (await drone()) > 0) hiddenOff = false;
    await setHidden(false);
    const back = await humming(true);
    await page.click('#tv-btn');
    const tvOff = await humming(false);
    await page.click('#tv-exit');
    const tvBack = await humming(true);
    await page.click('#galaxy-btn');
    if (!hiddenOff) throw new Error('con la pestaña oculta el zumbido sigue sonando');
    if (!back) throw new Error('al volver a la pestaña el zumbido no vuelve');
    if (!tvOff) throw new Error('al entrar al modo TV (sin sonido) el zumbido sigue sonando');
    if (!tvBack) throw new Error('al salir del modo TV el zumbido no vuelve');
  });
  await step(page, 'apagado, el zumbido deja de generar audio', async () => {
    if (!(await page.locator('#graph3d canvas').count())) return;
    await page.click('#galaxy-btn');
    if (!(await humming(true))) throw new Error('el zumbido no arrancó');
    const live = await page.evaluate(() => window.__osc);
    await page.click('#galaxy-btn'); // fuera del espacio el zumbido se apaga
    await page.waitForTimeout(5000); // lo que tarda en desvanecerse
    const after = await page.evaluate(() => window.__osc);
    if (live <= 0) throw new Error(`con el zumbido sonando no se contaron osciladores (${live})`);
    if (after > 0) throw new Error(`apagado, quedan ${after} osciladores generando audio en silencio`);
  });
  await step(page, 'al aterrizar, el motor del vuelo deja de generar audio', async () => {
    if (!(await page.locator('#graph3d canvas').count())) return;
    const before = await page.evaluate(() => window.__osc);
    await page.click('#fly-btn');
    await page.keyboard.down('w'); // acelerar: el motor suena
    await page.waitForTimeout(1200);
    await page.keyboard.up('w');
    const flying = await page.evaluate(() => window.__osc);
    await page.click('#fly-btn');
    await page.waitForTimeout(3000);
    const after = await page.evaluate(() => window.__osc);
    if (flying <= before) throw new Error('el motor no sonó al acelerar');
    if (after > before) throw new Error(`tras aterrizar quedan ${after - before} osciladores del motor`);
  });
  await page.context().close();
}

if (seccion('Movimiento reducido'))
{
  // lo que solo se ve mientras dura su animación (el combo, la ayuda del vuelo y sus avisos) tiene que
  // verse igual, quieto y el mismo tiempo: si la animación se acorta, salta al final, que es invisible
  const page = await openPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  await step(page, 'el combo, la ayuda del vuelo y sus avisos se ven, quietos y el mismo tiempo', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    // en vuelo (con WebGL) la ayuda aparece sola, por su camino de siempre; fuera de él está oculta
    const fly = (await page.locator('#graph3d canvas').count()) > 0 && (await page.locator('#fly-btn').isVisible());
    if (fly) await page.click('#fly-btn');
    const shown = await page.evaluate(async (fly) => {
      const wanted = [['.combo', 'pop', 2200], ...(fly ? [['.fl-hint', 'show', 8000], ['.fl-msg', 'show', 2600]] : [])];
      // el combo y el aviso, como los enciende la app: se quita la clase, reflujo y se vuelve a poner
      for (const [sel, cls] of wanted.filter(([sel]) => sel !== '.fl-hint')) {
        const el = document.querySelector(sel);
        el.textContent ||= 'aviso';
        el.classList.remove(cls);
        void el.offsetWidth;
        el.classList.add(cls);
      }
      await new Promise((ok) => setTimeout(ok, 600));
      return wanted.map(([sel, , ms]) => {
        const el = document.querySelector(sel);
        const anim = el.getAnimations().find((a) => a.animationName); // no las transiciones
        return { sel, opacity: getComputedStyle(el).opacity, transform: getComputedStyle(el).transform, ms, dur: anim ? anim.effect.getComputedTiming().duration : 0 };
      });
    }, fly);
    if (fly) await page.keyboard.press('Escape');
    for (const x of shown) {
      if (x.opacity !== '1') throw new Error(`${x.sel} tiene opacidad ${x.opacity}`);
      if (x.transform !== 'none') throw new Error(`${x.sel} se mueve (${x.transform})`);
      if (Math.abs(x.dur - x.ms) > 1) throw new Error(`${x.sel} dura ${x.dur} ms y no ${x.ms}`);
    }
    if (!fly) console.log('    (sin WebGL: solo el combo)');
  });
  await page.context().close();
}

if (seccion('Contraste del texto (WCAG AA)'))
for (const colorScheme of ['light', 'dark']) {
  const page = await openPage({ viewport: { width: 1280, height: 900 }, colorScheme });
  await step(page, `tema ${colorScheme === 'light' ? 'claro' : 'oscuro'}: todo el texto visible se lee`, async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    await page.waitForSelector('#feed > li', { timeout: T(30000) });
    const bad = await lowContrast(page);
    if (bad.length) throw new Error(`${bad.length} textos con poco contraste, como ${bad.slice(0, 3).join(', ')}`);
  });
  await page.context().close();
}

if (seccion('Colores para daltonismo'))
{
  // ítem 291: se elige en Ajustes, cambia las ramas y los estados en el grafo y se recuerda
  const page = await openPage({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark' });
  await step(page, 'elegidos en Ajustes, las ramas y los estados cambian de color sin recargar, se recuerdan y se apagan', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    await clickMas(page, '#view-2d');
    // el color con que se pinta de verdad la rama main (el punto de su etiqueta) y el de «está bien»
    const colores = async () => {
      await page.waitForTimeout(600); // el color de una rama cambia con una transición
      return page.evaluate(() => {
        const h = [...document.querySelectorAll('#graph svg .head:not(.exit)')].find((x) => x.__name === 'main');
        return [getComputedStyle(h.querySelector('.h-dot')).fill, getComputedStyle(document.documentElement).getPropertyValue('--good').trim()].join(' ');
      });
    };
    const elegir = async (on) => {
      await page.click('#settings-btn');
      await page.waitForSelector('#settings[open]', { timeout: T(3000) });
      if ((await page.isChecked('#cvd')) === on) throw new Error('la casilla no dice cómo está');
      await page.setChecked('#cvd', on);
      await page.click('#settings-form button[type=submit]');
      await page.waitForSelector('#settings:not([open])', { state: 'attached', timeout: T(3000) });
    };
    const antes = await colores();
    await elegir(true);
    const con = await colores();
    if (con !== 'rgb(68, 170, 255) #4da3ff') throw new Error(`con los colores elegidos, main y lo que está bien se pintan «${con}» (antes «${antes}»)`);
    const bajos = await lowContrast(page);
    if (bajos.length) throw new Error(`${bajos.length} textos con poco contraste, como ${bajos.slice(0, 3).join(', ')}`);
    await page.reload();
    await loaded(page);
    if ((await colores()) !== con) throw new Error('al recargar no se recuerdan');
    await elegir(false);
    if ((await colores()) !== antes) throw new Error('al apagarlos no vuelven los de siempre');
  });
  await step(page, 'valen en cada tema, al imprimir la salud y desde otra ventana', async () => {
    const mira = () => page.evaluate(() => { // `.space` es la escena 3D: oscura también con el tema claro
      const de = (el) => ['--good', '--s1'].map((v) => getComputedStyle(el).getPropertyValue(v).trim()).join(' ');
      const d = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'space' }));
      const out = [de(document.documentElement), de(d)];
      d.remove();
      return out.join(' · ');
    });
    await page.evaluate(() => document.documentElement.classList.add('cvd'));
    const claro = '#0047c2 #0066cc', oscuro = '#4da3ff #44aaff';
    for (const [sistema, tema, espera] of [['light', '', claro], ['dark', '', oscuro], ['dark', 'light', claro], ['light', 'dark', oscuro]]) {
      await page.emulateMedia({ colorScheme: sistema });
      await page.evaluate((t) => (t ? (document.documentElement.dataset.theme = t) : delete document.documentElement.dataset.theme), tema);
      if ((await mira()) !== `${espera} · ${oscuro}`) throw new Error(`sistema ${sistema}, tema «${tema}»: ${await mira()}`);
    }
    await page.evaluate(() => delete document.documentElement.dataset.theme);
    await clickMas(page, '#health-btn');
    await page.waitForSelector('#health[open]', { timeout: T(5000) });
    await page.emulateMedia({ media: 'print' });
    const papel = await page.$eval('#health', (e) => getComputedStyle(e).getPropertyValue('--good').trim());
    await page.emulateMedia({ media: 'screen' });
    if (papel !== '#0040b0') throw new Error(`impresa, la salud sale con ${papel}`);
    await page.keyboard.press('Escape');
    await page.evaluate(() => dispatchEvent(new StorageEvent('storage', { key: null }))); // otra ventana borró todo
    if (await page.evaluate(() => document.documentElement.classList.contains('cvd'))) throw new Error('borrado desde otra ventana, siguen puestos');
  });
  await step(page, 'elegirlos no pide nada a GitHub ni borra la actividad, y sin almacenamiento valen para esta visita', async () => {
    const gh = fakeGitHub();
    gh.repo('o/c');
    await page.unroute('https://api.github.com/**');
    await page.route('https://api.github.com/**', gh.handle);
    await page.goto(`${base}/index.html?lang=es&repo=o/c`);
    await loaded(page);
    await page.waitForTimeout(1500);
    await page.evaluate(() => (Storage.prototype.setItem = () => { throw new Error('bloqueado'); }));
    const antes = gh.calls.length;
    await page.click('#settings-btn');
    await page.setChecked('#cvd', true);
    await page.click('#settings-form button[type=submit]');
    await page.waitForTimeout(1500);
    if (gh.calls.length !== antes) throw new Error(`guardar solo los colores pidió ${gh.calls.slice(antes).join(', ')}`);
    if (!(await page.evaluate(() => document.documentElement.classList.contains('cvd')))) throw new Error('sin poder guardarlos, no se ven');
    await page.click('#settings-btn');
    if (!(await page.isChecked('#cvd'))) throw new Error('la casilla reaparece apagada');
    await page.keyboard.press('Escape');
  });
  await page.context().close();
}

if (seccion('Foco de los campos de texto y colores forzados (Contraste alto)'))
{
  /** El fondo que de verdad se ve detrás de un elemento: el suyo o el del primer ancestro que tenga uno. */
  const fondos = (page, pares) =>
    page.evaluate((pares) => {
      const eff = (el) => {
        for (let n = el; n; n = n.parentElement) {
          const c = getComputedStyle(n).backgroundColor;
          const a = (c.match(/rgba?\(([^)]+)\)/)?.[1].split(/[ ,/]+/) || [])[3];
          if (a === undefined || Number(a) > 0) return c;
        }
        return 'lienzo';
      };
      return pares.map(([on, off]) => {
        const visible = (sel) => [...document.querySelectorAll(sel)].find((el) => el.offsetParent);
        const [a, b] = [visible(on), visible(off)];
        return { on, off, hay: !!a && !!b, fondoOn: a && eff(a), fondoOff: b && eff(b) };
      });
    }, pares);
  /** El contorno de la caja de un campo cuando su <input> tiene el foco. */
  const anillo = (page, input, caja) =>
    page.evaluate(([input, caja]) => {
      const el = document.querySelector(input);
      el.focus();
      const c = getComputedStyle(el.closest(caja));
      const r = { estilo: c.outlineStyle, ancho: parseFloat(c.outlineWidth) };
      el.blur();
      return r;
    }, [input, caja]);
  for (const forcedColors of ['none', 'active']) {
    const page = await openPage({ viewport: { width: 1280, height: 900 }, forcedColors });
    await step(page, `${forcedColors === 'active' ? 'con colores forzados' : 'sin colores forzados'}: el campo del repo y el filtro de ramas muestran el foco con un contorno`, async () => {
      await page.goto(`${base}/index.html?lang=es`);
      await loaded(page);
      for (const [input, caja] of [['#repo-input', '.repo-field'], ['#branch-filter', '.filter-field']]) {
        const r = await anillo(page, input, caja);
        if (r.estilo !== 'solid' || r.ancho < 2) throw new Error(`${input} con el foco: su caja queda con contorno «${r.estilo} ${r.ancho}px»`);
      }
    });
    if (forcedColors === 'none')
      await step(page, 'con más contraste en el sistema (prefers-contrast: more), el texto secundario, los bordes y las ramas del 2D contrastan más, en claro y en oscuro, sin recargar', async () => {
        await page.goto(`${base}/index.html?lang=es`);
        await loaded(page);
        await page.click('#view-2d');
        await page.waitForFunction(() => [...document.querySelectorAll('svg .edge')].some((e) => e.checkVisibility()), null, { timeout: T(20000) });
        const mide = async (media) => {
          await page.emulateMedia(media);
          await transitionsDone(page);
          return page.evaluate(() => {
            const cv = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
            const lum = (c) => {
              cv.fillStyle = c;
              cv.fillRect(0, 0, 1, 1);
              const [r, g, b] = [...cv.getImageData(0, 0, 1, 1).data].map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
              return 0.2126 * r + 0.7152 * g + 0.0722 * b;
            };
            const raiz = getComputedStyle(document.documentElement);
            const v = (n) => raiz.getPropertyValue(n).trim();
            const razon = (a, b) => ((x, y) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05))(lum(a), lum(b));
            const peor = (nombres) => Math.min(...nombres.flatMap((n) => ['--bg', '--surface', '--surface-2'].map((f) => razon(v(n), v(f)))));
            const trazos = new Set([...document.querySelectorAll('svg .edge')].map((e) => getComputedStyle(e).stroke));
            GB.palette.ensure(24);
            const p = document.body.appendChild(document.createElement('i'));
            const nuevos = Array.from({ length: 16 }, (_, i) => ((p.className = `c${i + 9}`), getComputedStyle(p).getPropertyValue('--c').trim()));
            p.remove();
            return {
              texto: peor(['--ink-2', '--ink-3']),
              borde: peor(['--line', '--line-strong', '--ghost']),
              ramas: peor([1, 2, 3, 4, 5, 6, 7, 8].map((n) => `--s${n}`)),
              trofeos: ((cs) => razon(cs.color, cs.backgroundColor))(getComputedStyle(document.querySelector('.trophy-count'))),
              grafo: Math.min(...[...trazos].map((c) => razon(c, v('--surface')))),
              nuevos: Math.min(...nuevos.map((c) => razon(c, v('--surface')))),
            };
          });
        };
        for (const colorScheme of ['light', 'dark']) {
          const [antes, mas] = [await mide({ colorScheme, contrast: 'no-preference' }), await mide({ colorScheme, contrast: 'more' })];
          if (!(antes.borde < 2 && mas.texto >= 7 && mas.borde >= 3 && mas.ramas >= 4 && mas.grafo >= 3 && mas.nuevos >= 4 && mas.trofeos >= 4.5)) throw new Error(`${colorScheme}: antes ${JSON.stringify(antes)}, con más contraste ${JSON.stringify(mas)}`);
        }
        await page.emulateMedia({ colorScheme: null, contrast: null });
      });
    if (forcedColors === 'active')
      await step(page, 'con colores forzados: la vista elegida y un botón pulsado se distinguen de los de al lado', async () => {
        await page.evaluate(() => document.querySelector('#pause-btn').getAttribute('aria-pressed') !== 'true' && document.querySelector('#pause-btn').click());
        await page.waitForFunction(() => document.querySelector('#pause-btn').getAttribute('aria-pressed') === 'true', null, { timeout: T(3000) });
        // el fondo del botón cambia con una transición de 0,15 s, y a mitad todavía es transparente: con el equipo cargado,
        // 600 ms de espera no alcanzaron (en la puerta, el 2026-11-12). Las transiciones se terminan antes de medir.
        await page.evaluate(() => {
          for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
        });
        const pares = await fondos(page, [
          ['.view-switch button[aria-pressed="true"]', '.view-switch button[aria-pressed="false"]'],
          ['#pause-btn[aria-pressed="true"]', '#settings-btn'],
        ]);
        for (const p of pares) {
          if (!p.hay) throw new Error(`no están a la vista ${p.on} y ${p.off}`);
          if (p.fondoOn === p.fondoOff) throw new Error(`${p.on} se ve igual que ${p.off}: los dos sobre ${p.fondoOn}`);
        }
      });
    if (forcedColors === 'active')
      await step(page, 'con colores forzados: las barras, los puntos de estado y las muestras de color se siguen viendo, y un logro tapa lo de atrás', async () => {
        /** De cada selector, los que quedan del color de su fondo (o no están). */
        const borradas = (sels) =>
          page.evaluate((sels) => {
            const fondo = (el) => {
              const c = getComputedStyle(el).backgroundColor;
              return !/^rgba.*, 0\)$/.test(c) || !el.parentElement ? c : fondo(el.parentElement);
            };
            return sels.filter((s) => {
              const el = [...document.querySelectorAll(s)].find((e) => e.checkVisibility());
              return !el || fondo(el) === fondo(el.parentElement);
            });
          }, sels);
        await page.goto(`${base}/index.html?lang=es&health=1`);
        await loaded(page);
        await page.waitForSelector('#health[open] #hl-languages .hl-lang-bar', { timeout: T(8000) });
        let mal = await borradas(['.status[data-state="live"] .status-dot', '#hl-languages .hl-lang-bar > span']);
        if (mal.length) throw new Error(`en la portada y la salud no se distinguen de su fondo: ${mal.join(' · ')}`);
        await page.goto(`${base}/index.html?lang=es&agents=1`);
        await loaded(page);
        await page.waitForSelector('.sw-bar-fill', { state: 'attached', timeout: T(15000) });
        mal = await borradas(['.agk-sw', '.sw-bar-fill', '.sw-ci-success', '.sp-sw', '.ag-key-agent']);
        if (mal.length) throw new Error(`en los agentes no se distinguen de su fondo: ${mal.join(' · ')}`);
        // lo que no está a la vista en la demo (las pestañas, la pared, la misión, la bitácora): una muestra de cada uno
        const sueltas = await page.evaluate(() => {
          const caja = document.body.appendChild(document.createElement('div'));
          caja.style.cssText = 'background: Canvas; --c: #c55; --agc: #c55; --spc: #c55';
          const lienzo = getComputedStyle(caja).backgroundColor;
          const mal = ['live-dot', 'rt-dot', 'rc-dot', 'as-dot', 'more-dot', 'h3-dot', 'gx-dot', 'gx-w-dot', 'tip-fdot', 'gs-fill', 'rp-mark', 'bt-bar-in', 'bt-key'].filter((c) => {
            caja.innerHTML = `<i class="${c}"></i>`;
            return getComputedStyle(caja.firstChild).backgroundColor === lienzo;
          });
          caja.innerHTML = '<i class="bt-bar-out"></i>';
          if (getComputedStyle(caja.firstChild).outlineStyle !== 'solid') mal.push('bt-bar-out');
          caja.innerHTML = '<i class="rt" data-state="loading"><i class="rt-dot"></i></i>';
          if (getComputedStyle(caja.querySelector('.rt-dot')).outlineStyle !== 'none') mal.push('rt-dot cargando');
          caja.remove();
          return mal;
        });
        if (sueltas.length) throw new Error(`se borran con los colores forzados: ${sueltas.join(' · ')}`);
        const logro = await page.evaluate(() => {
          const el = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'toast toast-ach' }));
          const c = getComputedStyle(el).backgroundColor;
          el.remove();
          return c;
        });
        if (/^rgba/.test(logro)) throw new Error(`el aviso de un logro deja ver lo de atrás: fondo ${logro}`);
      });
    await page.context().close();
  }
}

if (seccion('Widget embebido (?embed=1)'))
{
  const page = await openPage({ viewport: { width: 640, height: 400 } });
  await step(page, 'solo el grafo y los avisos, sin barras ni desborde', async () => {
    await page.goto(`${base}/index.html?lang=es&embed=1&bg=transparent`);
    await loaded(page);
    await page.waitForSelector('#graph3d canvas, #graph canvas', { timeout: T(30000) });
    for (const sel of ['.topbar', '.stats', '.feed-panel', '.toolbar', '.hint']) {
      if (await page.locator(sel).first().isVisible()) throw new Error(`${sel} se ve en modo embed`);
    }
    const r = await page.evaluate(() => {
      const b = document.querySelector('.graph-stage').getBoundingClientRect();
      const de = document.documentElement;
      return { w: b.width, h: b.height, sw: de.scrollWidth, sh: de.scrollHeight, bg: getComputedStyle(document.body).backgroundColor };
    });
    if (r.sw > 640 || r.sh > 400) throw new Error(`desborda: ${r.sw}×${r.sh} en 640×400`);
    if (r.w < 600 || r.h < 360) throw new Error(`el grafo no llena el marco: ${r.w}×${r.h}`);
    if (r.bg !== 'rgba(0, 0, 0, 0)') throw new Error(`&bg=transparent deja el fondo ${r.bg}`);
    if (await page.evaluate(() => document.documentElement.classList.contains('tv'))) throw new Error('embed entró en modo TV');
  });
  await page.context().close();
}

if (seccion('Capa para streaming: color de fondo y &hide= (?embed=1)'))
{
  const page = await openPage({ viewport: { width: 640, height: 400 } });
  await step(page, '&bg=00ff00 pinta el fondo de verde y &hide=notices,combo esconde los avisos', async () => {
    await page.goto(`${base}/index.html?lang=es&embed=1&bg=00ff00&hide=notices,combo`);
    await loaded(page);
    await page.waitForSelector('#graph3d canvas, #graph canvas', { timeout: T(30000) });
    const r = await page.evaluate(() => ({
      bg: getComputedStyle(document.body).backgroundColor,
      toasts: getComputedStyle(document.querySelector('.toasts')).display,
      combo: getComputedStyle(document.querySelector('.combo')).display,
    }));
    if (r.bg !== 'rgb(0, 255, 0)') throw new Error(`&bg=00ff00 deja el fondo ${r.bg}`);
    if (r.toasts !== 'none' || r.combo !== 'none') throw new Error(`&hide= no esconde: ${JSON.stringify(r)}`);
  });
  await step(page, '&hide=legend,title,clock esconde la leyenda, el rótulo y las fechas', async () => {
    await page.goto(`${base}/index.html?lang=es&embed=1&title=Hola&hide=legend,title,clock`);
    await loaded(page);
    await page.waitForSelector('.embed-title', { state: 'attached', timeout: T(30000) });
    const r = await page.evaluate(() => {
      const d = (s) => {
        const e = document.querySelector(s);
        return e ? getComputedStyle(e).display : 'ausente';
      };
      return { title: d('.embed-title'), legend: d('.legend'), cls: document.documentElement.className };
    });
    if (r.title !== 'none') throw new Error(`&hide=title deja el rótulo ${r.title}`);
    if (r.legend !== 'none' && r.legend !== 'ausente') throw new Error(`&hide=legend deja la leyenda ${r.legend}`);
    if (!/embed-hide-clock/.test(r.cls)) throw new Error('&hide=clock no marca la capa');
  });
  await step(page, 'sin &hide= los avisos siguen ahí (lo de siempre por defecto)', async () => {
    await page.goto(`${base}/index.html?lang=es&embed=1`);
    await loaded(page);
    const d = await page.evaluate(() => getComputedStyle(document.querySelector('.toasts')).display);
    if (d === 'none') throw new Error('los avisos se esconden sin &hide=');
  });
  await page.context().close();
}

if (seccion('Capa para streaming: &rotate= pasa de un repo a otro (?embed=1)'))
{
  const gh = fakeGitHub();
  for (const r of ['o/a', 'o/b']) gh.repo(r);
  const page = await openPage({ viewport: { width: 640, height: 400 } });
  await page.unroute('https://api.github.com/**');
  await page.route('https://api.github.com/**', gh.handle);
  await step(page, '&rotate=5 alterna entre o/a y o/b; sin &rotate= se queda en el primero', async () => {
    await page.goto(`${base}/index.html?lang=es&embed=1&repo=o/a&repo=o/b&rotate=5`);
    await loaded(page);
    const shown = () => page.textContent('#repo-link');
    if ((await shown()) !== 'o/a') throw new Error(`empieza en ${await shown()}`);
    await page.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'o/b', null, { timeout: T(15000) });
    await page.waitForFunction(() => document.querySelector('#repo-link')?.textContent === 'o/a', null, { timeout: T(15000) });
    await page.goto(`${base}/index.html?lang=es&embed=1&repo=o/a&repo=o/b`);
    await loaded(page);
    await page.waitForTimeout(7000);
    if ((await shown()) !== 'o/a') throw new Error(`sin &rotate= pasó a ${await shown()}`);
  });
  await page.context().close();
}

if (seccion('Capa para streaming: &theme= fija el tema (?embed=1)'))
{
  const page = await openPage({ viewport: { width: 640, height: 400 }, colorScheme: 'light' });
  await step(page, '&theme=dark pinta la capa oscura aunque el sistema sea claro; sin &theme= sigue al sistema', async () => {
    const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await page.goto(`${base}/index.html?lang=es&embed=1&theme=dark`);
    await loaded(page);
    if ((await page.getAttribute('html', 'data-theme')) !== 'dark') throw new Error('falta data-theme=dark');
    const dark = await bg();
    await page.goto(`${base}/index.html?lang=es&embed=1`);
    await loaded(page);
    if (await page.getAttribute('html', 'data-theme')) throw new Error('data-theme sin &theme=');
    if ((await bg()) === dark) throw new Error('el fondo no cambió con &theme=dark');
  });
  await page.context().close();
}

if (seccion('Capa para streaming: &spin=0 apaga la rotación 3D (?embed=1)'))
{
  const page = await openPage({ viewport: { width: 640, height: 400 } });
  await step(page, '&spin=0 deja la vista 3D quieta sin guardarlo; sin &spin= gira como siempre', async () => {
    const spin = () => page.getAttribute('#spin-btn', 'aria-pressed');
    await page.goto(`${base}/index.html?lang=es&embed=1&spin=0`);
    await loaded(page);
    if ((await spin()) !== 'false') throw new Error('&spin=0 no apaga la rotación');
    if (await page.evaluate(() => localStorage.getItem('graphbranch:spin3d'))) throw new Error('&spin=0 guardó la preferencia');
    await page.goto(`${base}/index.html?lang=es&embed=1`);
    await loaded(page);
    if ((await spin()) !== 'true') throw new Error('sin &spin= la rotación no sigue encendida');
  });
  await page.context().close();
}

if (seccion('Capa para streaming: &view= fija la vista (?embed=1)'))
{
  const page = await openPage({ viewport: { width: 640, height: 400 } });
  await step(page, '&view=2d y &view=3d fijan la vista sin guardarla; sin &view= manda la guardada', async () => {
    const pressed = (id) => page.getAttribute(id, 'aria-pressed');
    await page.goto(`${base}/index.html?lang=es&embed=1&view=2d`);
    await loaded(page);
    if ((await pressed('#view-2d')) !== 'true') throw new Error('&view=2d no deja la vista 2D');
    if (await page.evaluate(() => localStorage.getItem('graphbranch:view'))) throw new Error('&view=2d guardó la vista');
    await page.goto(`${base}/index.html?lang=es&embed=1&view=3d`);
    await loaded(page);
    if ((await pressed('#view-3d')) !== 'true') throw new Error('&view=3d no deja la vista 3D');
    await page.evaluate(() => localStorage.setItem('graphbranch:view', JSON.stringify('2d')));
    await page.goto(`${base}/index.html?lang=es&embed=1`);
    await loaded(page);
    if ((await pressed('#view-2d')) !== 'true') throw new Error('sin &view= no manda la vista guardada');
  });
  await page.context().close();
}

if (seccion('Capa para streaming: &title= pone un rótulo propio (?embed=1)'))
{
  const page = await openPage({ viewport: { width: 640, height: 400 } });
  await step(page, '&title= muestra el texto escapado sobre la capa; sin &title= no hay rótulo', async () => {
    await page.goto(`${base}/index.html?lang=es&embed=1&title=${encodeURIComponent('<b>Directo</b> de hoy')}`);
    await loaded(page);
    const t = await page.evaluate(() => {
      const el = document.querySelector('.embed-title');
      return el && { text: el.textContent, bolds: el.querySelectorAll('b').length, shown: el.offsetHeight > 0 };
    });
    if (!t || t.text !== '<b>Directo</b> de hoy' || t.bolds || !t.shown) throw new Error('rótulo mal: ' + JSON.stringify(t));
    await page.goto(`${base}/index.html?lang=es&embed=1`);
    await loaded(page);
    if (await page.$('.embed-title')) throw new Error('rótulo sin &title=');
  });
  await page.context().close();
}

if (seccion('Capa para streaming: &max= limita las ramas (?embed=1)'))
{
  const page = await openPage({ viewport: { width: 640, height: 400 } });
  await step(page, '&max=2 deja 2 ramas en la capa; sin &max= las de la demo; valores inválidos, todas', async () => {
    const shown = async (q) => {
      await page.goto(`${base}/index.html?lang=es&embed=1${q}`);
      await loaded(page);
      await page.waitForSelector('#graph3d canvas, #graph canvas', { timeout: T(30000) });
      return page.evaluate(() => Number(document.querySelector('.graph-stage').dataset.embedBranches ?? -1));
    };
    if ((await shown('&max=2')) !== 2) throw new Error('&max=2 no deja 2 ramas');
    if (await shown('')  !== -1) throw new Error('sin &max= la capa marca ramas');
    if (await shown('&max=0') !== -1 || await shown('&max=abc') !== -1) throw new Error('un &max= inválido limita');
  });
  await page.context().close();
}

if (seccion('Capa para streaming: &branch= deja una rama (?embed=1)'))
{
  const page = await openPage({ viewport: { width: 640, height: 400 } });
  await step(page, '&branch=develop deja 2 ramas (develop y la por defecto); una que no existe, solo la por defecto; sin &branch= ninguna marca', async () => {
    const shown = async (q) => {
      await page.goto(`${base}/index.html?lang=es&embed=1${q}`);
      await loaded(page);
      await page.waitForSelector('#graph3d canvas, #graph canvas', { timeout: T(30000) });
      return page.evaluate(() => Number(document.querySelector('.graph-stage').dataset.embedBranches ?? -1));
    };
    if ((await shown('&branch=develop')) !== 2) throw new Error('&branch=develop no deja 2 ramas');
    if ((await shown('&branch=no-existe')) !== 1) throw new Error('una rama inexistente no deja solo la por defecto');
    if ((await shown('&branch=%3Cb%3Ex')) !== 1) throw new Error('un nombre con HTML no se compara como texto');
    if ((await shown('')) !== -1) throw new Error('sin &branch= la capa marca ramas');
  });
  await page.context().close();
}

if (seccion('Capa para streaming: &pr=1 deja las ramas con un PR abierto (?embed=1)'))
{
  const page = await openPage({ viewport: { width: 640, height: 400 } });
  await step(page, '&pr=1 deja la rama por defecto y solo las ramas con PR abierto (2D y 3D); se combina con &max= y &branch=; &pr=0 no filtra', async () => {
    const open = async (q) => {
      await page.goto(`${base}/index.html?lang=es&embed=1${q}`);
      await loaded(page);
      await page.waitForSelector('#graph3d canvas, #graph svg .head', { timeout: T(30000), state: 'attached' });
      return page.evaluate(() => ({
        marked: Number(document.querySelector('.graph-stage').dataset.embedBranches ?? -1),
        heads: [...document.querySelectorAll('#graph svg .head:not(.ghost)')].map((g) => ({ name: g.__name, def: g.classList.contains('default'), pr: !!g.querySelector('.h-pr') })),
      }));
    };
    const all = await open('&view=2d');
    if (all.marked !== -1) throw new Error('sin &pr=1 la capa marca ramas');
    if (!all.heads.some((h) => !h.def && !h.pr)) throw new Error('la demo no trae una rama sin PR con que probar: ' + JSON.stringify(all.heads));
    const only = await open('&view=2d&pr=1');
    const rest = only.heads.filter((h) => !h.def);
    if (!only.heads.some((h) => h.def)) throw new Error('&pr=1 quitó la rama por defecto');
    if (!rest.length || rest.some((h) => !h.pr)) throw new Error('&pr=1 deja ramas sin PR o ninguna con PR: ' + JSON.stringify(only.heads));
    if (only.marked !== only.heads.length) throw new Error(`la marca (${only.marked}) no cuenta las ramas dibujadas (${only.heads.length})`);
    const in3d = await open('&view=3d&pr=1');
    if (in3d.marked !== only.marked) throw new Error(`en 3D &pr=1 deja ${in3d.marked} ramas y en 2D ${only.marked}`);
    if ((await open('&view=2d&pr=1&max=2')).marked !== 2) throw new Error('&pr=1&max=2 no deja 2 ramas');
    const sinPr = all.heads.find((h) => !h.def && !h.pr).name;
    if ((await open('&view=2d&pr=1&branch=' + encodeURIComponent(sinPr))).marked !== 1) throw new Error('&pr=1&branch= con una rama sin PR no deja solo la por defecto');
    if ((await open('&view=2d&pr=0')).marked !== -1) throw new Error('&pr=0 filtra la capa');
  });
  await page.context().close();
}

if (seccion('Filtro por ruta desde la URL (?path=)'))
{
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await step(page, 'abre ya filtrado, atenúa el grafo, mantiene la ruta en la URL y al quitarlo la suelta', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    await page.click('#search-btn');
    await page.waitForSelector('#search[open]', { timeout: T(3000) });
    const word = await page.evaluate(() => {
      const msg = document.querySelector('#search .sr-hit .tv-msg')?.textContent || '';
      return msg.split(/[^\p{L}\p{N}]+/u).sort((a, b) => b.length - a.length)[0] || '';
    });
    if (!word) throw new Error('no hay un mensaje del que sacar una ruta');
    await page.goto(`${base}/index.html?lang=es&path=${encodeURIComponent('/' + word)}`);
    await loaded(page);
    await page.waitForSelector('#search-path-clear:not([hidden])', { state: 'attached', timeout: T(5000) }).catch(async () => {
      const st = await page.evaluate(() => ({ v: document.querySelector('#search-path').value, s: document.querySelector('#search-path-status').textContent, u: location.search }));
      throw new Error(`?path= no aplicó el filtro: ${JSON.stringify(st)} (ruta pedida «${word}»)`);
    });
    const on = await page.evaluate(() => ({
      value: document.querySelector('#search-path').value,
      dim: document.querySelectorAll('#graph svg .node.pfx').length,
      all: document.querySelectorAll('#graph svg .node').length,
      url: location.search,
    }));
    if (on.value !== word) throw new Error(`el campo de ruta quedó en «${on.value}», no en «${word}»`);
    if (!on.dim || on.dim >= on.all) throw new Error(`?path= no acota: ${on.dim} atenuados de ${on.all}`);
    if (!on.url.includes('path=')) throw new Error('la URL perdió la ruta: ' + on.url);
    await page.click('#search-btn');
    await page.waitForSelector('#search[open]', { timeout: T(3000) });
    await page.click('#search-path-clear');
    if ((await page.evaluate(() => location.search)).includes('path=')) throw new Error('quitar el filtro deja la ruta en la URL');
  });
  await page.context().close();
}

if (seccion('Vista de un PR desde la URL (?pr=N)'))
{
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await step(page, '?pr=N abre la vista del PR con su descripción y comentarios, y Esc la cierra', async () => {
    await page.goto(`${base}/index.html?lang=es&pr=36`);
    await loaded(page);
    await page.waitForSelector('#prview[open] #prview-body .pv-list li', { timeout: T(5000) }).catch(() => {
      throw new Error('?pr=36 no abrió la vista del PR');
    });
    const r = await page.evaluate(() => ({
      title: document.querySelector('#prview-title').textContent,
      body: document.querySelector('#prview-body').textContent,
      n: document.querySelectorAll('#prview-body .pv-list li').length,
    }));
    if (!r.title.includes('36') || !r.n || /undefined|NaN|prview\./.test(r.title + r.body)) throw new Error('vista del PR rota: ' + JSON.stringify(r));
    await page.keyboard.press('Escape');
    await page.waitForSelector('#prview:not([open])', { state: 'attached', timeout: T(3000) });
  });
  await step(page, '?pr=abc no abre nada', async () => {
    await page.goto(`${base}/index.html?lang=es&pr=abc`);
    await loaded(page);
    if (await page.$('#prview[open]')) throw new Error('?pr=abc abrió la vista del PR');
  });
  await page.context().close();
}

if (seccion('Vista de texto desde la URL (?vista=texto)'))
{
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await step(page, 'abre la vista de texto con el filtro por ruta y el ?q= aplicados, y lo anuncia en la región viva', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    await page.click('#search-btn');
    await page.waitForSelector('#search[open]', { timeout: T(3000) });
    const word = await page.evaluate(() => {
      const msg = document.querySelector('#search .sr-hit .tv-msg')?.textContent || '';
      return msg.split(/[^\p{L}\p{N}]+/u).sort((a, b) => b.length - a.length)[0] || '';
    });
    if (!word) throw new Error('no hay un mensaje del que sacar una ruta');
    await page.goto(`${base}/index.html?lang=es&vista=texto&path=${encodeURIComponent(word)}&q=main`);
    await loaded(page);
    await page.waitForSelector('#textview[open]', { timeout: T(5000) }).catch(() => {
      throw new Error('?vista=texto no abrió la vista de texto');
    });
    const st = await page.evaluate(() => ({
      search: document.querySelector('#search').open,
      filter: document.querySelector('#textview-filter').value,
      scope: document.querySelector('#textview-scope').textContent,
      live: document.querySelector('#textview-live').textContent,
      branches: document.querySelectorAll('#textview .tv-branch').length,
    }));
    if (st.search) throw new Error('?q= abrió también la búsqueda');
    if (st.filter !== 'main') throw new Error(`el filtro de ramas quedó en «${st.filter}», no en «main»`);
    if (!st.scope.includes(word)) throw new Error('la nota no dice la ruta: ' + st.scope);
    if (!st.live.includes(st.scope) || !/Ramas mostradas: \d+ de \d+/.test(st.live)) throw new Error('la región viva no anuncia ruta y filtro: ' + st.live);
    if (/undefined|NaN|textview\./.test(st.live)) throw new Error('texto sin resolver: ' + st.live);
  });
  await step(page, '?view=text, el alias en inglés, abre también la vista de texto', async () => {
    await page.goto(`${base}/index.html?lang=es&view=text`);
    await loaded(page);
    await page.waitForSelector('#textview[open]', { timeout: T(5000) }).catch(() => {
      throw new Error('?view=text no abrió la vista de texto');
    });
  });
  await page.context().close();
}

if (seccion('Vista de texto: ramas quietas (GitHub simulado)'))
{
  const gh = fakeGitHub();
  gh.repo('o/q');
  gh.push('o/q', 'gh-pages', 'publica la documentación', Date.now() - 45 * 864e5); // una rama aparte cuyo último commit es de hace 45 días
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await page.unroute('https://api.github.com/**');
  await page.route('https://api.github.com/**', gh.handle);
  await step(page, 'una rama sin actividad hace más de 30 días lo dice en su nombre accesible y con una marca; la de hoy no', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=o/q&vista=texto`);
    await loaded(page);
    await page.waitForSelector('#textview[open]', { timeout: T(10000) }).catch(() => {
      throw new Error('?vista=texto no abrió la vista de texto');
    });
    // sin token las ramas llegan de a poco: la vista abierta se pone al día sola
    await page.waitForFunction(() => document.querySelectorAll('#textview .tv-branch').length === 2, null, { timeout: T(15000) }).catch(async () => {
      throw new Error('la vista de texto no llegó a las 2 ramas: ' + (await page.$$eval('#textview .tv-branch', (bs) => bs.map((n) => n.dataset.branch).join(', '))));
    });
    const rows = await page.$$eval('#textview .tv-branch', (bs) => bs.map((n) => ({ name: n.dataset.branch, label: n.getAttribute('aria-label'), head: n.querySelector('.tv-head').textContent })));
    const old = rows.find((r) => r.name === 'gh-pages');
    const main = rows.find((r) => r.name === 'main');
    if (!old || !/^gh-pages, sin PR abierto, sin actividad hace más de 30 días, último commit de [^,]+, commits mostrados: 1$/.test(old.label)) throw new Error('la rama de hace 45 días no lo dice en su nombre accesible: ' + JSON.stringify(old));
    if (!old.head.includes('sin actividad hace más de 30 días')) throw new Error('la rama de hace 45 días no lleva la marca visible: ' + old.head);
    if (!main || /sin actividad/.test(main.label + main.head)) throw new Error('la rama por defecto, con commits de hoy, se dice quieta: ' + JSON.stringify(main));
  });
  await page.context().close();
}

if (seccion('Búsqueda desde la URL (?q=)'))
{
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await step(page, 'abre la búsqueda ya escrita, con resultados, y mantiene el texto en la URL', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    await page.click('#search-btn');
    await page.waitForSelector('#search[open]', { timeout: T(3000) });
    const word = await page.evaluate(() => {
      // el más viejo de la lista: el primero puede ser uno que la demo acaba de publicar, y la segunda carga todavía no lo tiene
      const msg = [...document.querySelectorAll('#search .sr-hit .tv-msg')].pop()?.textContent || '';
      return msg.split(/[^\p{L}\p{N}]+/u).sort((a, b) => b.length - a.length)[0] || '';
    });
    if (!word) throw new Error('no hay un mensaje del que sacar una búsqueda');
    await page.goto(`${base}/index.html?lang=es&q=${encodeURIComponent(' ' + word + ' ')}`);
    await loaded(page);
    await page.waitForSelector('#search[open]', { timeout: T(5000) }).catch(() => {
      throw new Error('?q= no abrió la búsqueda');
    });
    const st = await page.evaluate(() => ({
      value: document.querySelector('#search-input').value,
      hits: document.querySelectorAll('#search .sr-hit').length,
      focus: document.activeElement?.id,
    }));
    if (st.value !== word) throw new Error(`el campo quedó en «${st.value}», no en «${word}»`);
    if (!st.hits) throw new Error('?q= no lista resultados');
    if (st.focus !== 'search-input') throw new Error('el foco no está en el campo: ' + st.focus);
    await page.fill('#search-input', 'zzzz-no-existe');
    if (!(await page.evaluate(() => location.search)).includes('q=zzzz')) throw new Error('la URL no sigue al texto');
    await page.fill('#search-input', '');
    if ((await page.evaluate(() => location.search)).includes('q=')) throw new Error('vaciar el campo deja ?q= en la URL');
  });
  await page.context().close();
}

if (seccion('Choques entre ramas desde la URL (?conflicts=1)'))
{
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await step(page, 'abre la salud con los choques ya buscados, los mantiene en la URL y al cerrar los suelta', async () => {
    await page.goto(`${base}/index.html?lang=es&conflicts=1`);
    await loaded(page);
    await page.waitForSelector('#health[open]', { timeout: T(5000) }).catch(() => {
      throw new Error('?conflicts=1 no abrió la salud');
    });
    await page
      .waitForFunction(() => document.querySelector('#hl-clash-out')?.textContent.trim() && !document.querySelector('#hl-clash-go').disabled, null, { timeout: T(8000) })
      .catch(() => {
        throw new Error('?conflicts=1 no buscó los choques');
      });
    const st = await page.evaluate(() => ({ text: document.querySelector('#hl-clash-out').textContent, rows: document.querySelectorAll('#hl-clash-out .hl-row').length, url: location.search }));
    if (/undefined|NaN|health\./.test(st.text)) throw new Error('texto sin resolver en los choques: ' + st.text.slice(0, 120));
    if (!st.rows) throw new Error('la demo tiene ramas que tocan los mismos archivos y ?conflicts=1 no las lista: ' + st.text.slice(0, 120));
    if (!st.url.includes('conflicts=1')) throw new Error('la URL perdió conflicts=1: ' + st.url);
    await page.keyboard.press('Escape');
    await page.waitForSelector('#health:not([open])', { state: 'attached', timeout: T(3000) });
    await page.waitForFunction(() => !location.search.includes('conflicts'), null, { timeout: T(3000) }).catch(async () => {
      throw new Error('cerrar la salud deja ?conflicts= en la URL: ' + (await page.evaluate(() => location.search)));
    }); // el evento close del diálogo llega en la tarea siguiente
    await clickMas(page, '#health-btn');
    await page.waitForSelector('#health[open]', { timeout: T(3000) });
    if ((await page.evaluate(() => document.querySelector('#hl-clash-out').textContent.trim()))) throw new Error('reabrir la salud a mano volvió a buscar choques');
    await page.click('#hl-clash-go');
    await page.waitForFunction(() => location.search.includes('conflicts=1'), null, { timeout: T(8000) }).catch(() => {
      throw new Error('«Buscar choques» no deja la vista en la URL');
    });
  });
  await page.context().close();
}

if (seccion('Filtro por autor desde la URL (?author=)'))
{
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await step(page, 'abre ya filtrado por esa persona, lo mantiene en la URL y al quitarlo la suelta', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    const all = await page.evaluate(() => document.querySelectorAll('#graph svg .head').length);
    await page.click('#search-btn');
    await page.waitForSelector('#search[open]', { timeout: T(3000) });
    const options = await page.evaluate(() => [...document.querySelectorAll('#graph-author option')].map((o) => o.value).filter(Boolean));
    let who = null;
    for (const o of options) {
      await page.goto(`${base}/index.html?lang=es&author=${encodeURIComponent(o)}`);
      await loaded(page);
      const n = await page.evaluate(() => document.querySelectorAll('#graph svg .head').length);
      if (n && n < all) { who = o; break; }
    }
    if (!who) throw new Error(`?author= no acota el grafo con ningún autor (${all} ramas, ${options.length} autores)`);
    const on = await page.evaluate(() => ({ mark: document.querySelector('#search-btn').classList.contains('filtered'), url: location.search }));
    if (!on.mark) throw new Error('?author= no marca el filtro');
    if (!on.url.includes('author=')) throw new Error('la URL perdió el autor: ' + on.url);
    await page.click('#search-btn');
    await page.waitForSelector('#search[open]', { timeout: T(3000) });
    await page.selectOption('#graph-author', '');
    if ((await page.evaluate(() => location.search)).includes('author=')) throw new Error('quitar el filtro deja el autor en la URL');
  });
  await page.context().close();
}

if (seccion('Grafo de primer padre (?firstparent=1)'))
{
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await step(page, 'deja menos commits que el grafo entero, queda en la URL y el interruptor lo apaga', async () => {
    // los commits del grafo dibujado (la cifra del resumen, que sale del layout), no los nodos del SVG: el 2D crea
    // solo los que están en pantalla, y con menos carriles caben más. Todo en la misma demo: otra carga es otra historia
    const commits = () => page.evaluate(() => Number(document.querySelector('#st-commits').textContent.replace(/\D/g, '')) || 0);
    await page.goto(`${base}/index.html?lang=es&firstparent=1`);
    await loaded(page);
    const on = await page.evaluate(() => ({ mark: document.querySelector('#search-btn').classList.contains('filtered'), url: location.search }));
    on.n = await commits();
    if (!on.mark) throw new Error('?firstparent=1 no marca el filtro');
    if (!on.url.includes('firstparent=1')) throw new Error('la URL perdió firstparent: ' + on.url);
    await page.click('#search-btn');
    await page.waitForSelector('#search[open]', { timeout: T(3000) });
    if (!(await page.locator('#graph-firstparent').isChecked())) throw new Error('el interruptor no refleja ?firstparent=1');
    if (!(await page.evaluate(() => !!document.querySelector('#graph-firstparent').closest('label')?.textContent.trim()))) throw new Error('el interruptor no tiene nombre');
    await page.uncheck('#graph-firstparent');
    await page.waitForFunction((n) => Number(document.querySelector('#st-commits').textContent.replace(/\D/g, '')) > n, on.n, { timeout: T(5000) }).catch(() => {});
    const all = await commits();
    if (!(on.n > 0 && on.n < all)) throw new Error(`?firstparent=1 no acota los commits (${on.n} con el interruptor, ${all} sin él)`);
    if ((await page.evaluate(() => location.search)).includes('firstparent')) throw new Error('apagarlo deja firstparent en la URL');
  });
  await page.context().close();
}

if (seccion('Columnas de SHA, autor y fecha en el 2D'))
{
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await step(page, 'el interruptor de columnas pone «SHA · autor · fecha» junto a los commits del 2D, se recuerda y al apagarlo se quitan', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    const metas = () => page.evaluate(() => [...document.querySelectorAll('.graph-svg .node .node-meta')].map((t) => t.textContent));
    if ((await metas()).length) throw new Error('las columnas salen sin encender el interruptor');
    await page.click('#search-btn');
    await page.waitForSelector('#search[open]', { timeout: T(3000) });
    if (!(await page.evaluate(() => !!document.querySelector('#graph-columns').closest('label')?.textContent.trim()))) throw new Error('el interruptor no tiene nombre');
    await page.check('#graph-columns');
    await page.waitForFunction(() => document.querySelectorAll('.graph-svg .node .node-meta').length > 0, null, { timeout: T(5000) });
    const on = await metas();
    // el SHA corto va primero (7 caracteres hexadecimales) y es el comienzo del SHA de un commit cargado: la lupa lo encuentra
    const bad = on.find((x) => !/^[0-9a-f]{7} · .+ · /.test(x));
    if (bad) throw new Error('una columna no es «SHA · autor · fecha»: ' + JSON.stringify(bad));
    const sha = on[0].slice(0, 7);
    await page.fill('#search-input', sha);
    const hits = await page.evaluate((p) => [...document.querySelectorAll('#search .sr-hit')].filter((b) => b.dataset.sha.startsWith(p)).length, sha);
    if (hits < 1) throw new Error(`ningún commit cargado empieza por el SHA de una columna (${sha})`);
    await page.fill('#search-input', '');
    await page.reload();
    await loaded(page);
    await page.waitForFunction(() => document.querySelectorAll('.graph-svg .node .node-meta').length > 0, null, { timeout: T(5000) });
    await page.click('#search-btn');
    await page.waitForSelector('#search[open]', { timeout: T(3000) });
    await page.uncheck('#graph-columns');
    await page.waitForFunction(() => !document.querySelector('.graph-svg .node .node-meta'), null, { timeout: T(5000) });
  });
  await page.context().close();
}

if (seccion('Columnas de SHA, autor y fecha en el 3D'))
{
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  // la vista 3D no se expone: se toma la instancia del primer cuadro que dibuja
  await page.addInitScript(() => {
    const hook = () => {
      const G3 = window.GB?.Graph3D?.prototype;
      if (!G3) return setTimeout(hook, 5);
      const step = G3.stepCamera;
      G3.stepCamera = function (...args) {
        window.__g3 = this;
        return step.apply(this, args);
      };
    };
    hook();
  });
  await step(page, 'el interruptor de columnas también pone «SHA · autor · fecha» bajo el mensaje de los commits cercanos del 3D, se recuerda y al apagarlo se quitan', async () => {
    await page.goto(`${base}/index.html?lang=es&view=3d`);
    await loaded(page);
    if (!(await page.locator('#graph3d canvas').count())) return console.log('    (sin WebGL: se salta)');
    // los rótulos de commit a la vista: su mensaje y, si lo lleva, su columna
    const notes = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('#graph3d .g3-note')]
          .filter((n) => getComputedStyle(n).display !== 'none')
          .map((n) => ({ meta: n.querySelector('.g3-meta:not([hidden])')?.textContent || '', h: Math.round(n.getBoundingClientRect().height) }))
      );
    // de cerca: los mensajes (y las columnas) solo salen junto a los commits cercanos a la cámara
    const near = async () => {
      await page.waitForFunction(() => window.__g3?.nodes.size > 0, null, { timeout: T(15000) });
      await page.evaluate(() => {
        const g = window.__g3;
        g.setSpin?.(false);
        g.focusSha([...g.nodes.values()].find((it) => it.data.heads.length)?.sha || [...g.nodes.keys()][0], 9);
      });
      await page.waitForTimeout(1500); // la cámara llega a su lugar antes de mirar los rótulos
      await page.waitForFunction(() => [...document.querySelectorAll('#graph3d .g3-note')].some((n) => getComputedStyle(n).display !== 'none'), null, { timeout: T(10000) });
    };
    const withMeta = () => page.waitForFunction(() => [...document.querySelectorAll('#graph3d .g3-note')].some((n) => getComputedStyle(n).display !== 'none' && n.querySelector('.g3-meta:not([hidden])')), null, { timeout: T(5000) });
    await near();
    const off = await notes();
    if (!off.length) throw new Error('de cerca no hay ningún rótulo de commit en el 3D');
    if (off.some((n) => n.meta)) throw new Error('las columnas salen en el 3D sin encender el interruptor');
    await page.click('#search-btn');
    await page.waitForSelector('#search[open]', { timeout: T(3000) });
    await page.check('#graph-columns');
    await withMeta();
    const on = (await notes()).filter((n) => n.meta);
    if (!on.length) throw new Error('las columnas del 3D se fueron apenas salieron');
    const bad = on.find((n) => !/^[0-9a-f]{7} · .+ · /.test(n.meta));
    if (bad) throw new Error('una columna del 3D no es «SHA · autor · fecha»: ' + JSON.stringify(bad.meta));
    // el SHA corto es el comienzo del SHA de un commit del grafo 3D
    const sha = on[0].meta.slice(0, 7);
    if (!(await page.evaluate((p) => [...window.__g3.nodes.keys()].some((k) => k.startsWith(p)), sha))) throw new Error(`ningún commit del 3D empieza por el SHA de una columna (${sha})`);
    // la columna va en su propio renglón, debajo del mensaje: el rótulo crece
    const tall = Math.max(...on.map((n) => n.h)), flat = Math.max(...off.map((n) => n.h));
    if (!(tall > flat + 6)) throw new Error(`la columna no suma un renglón al rótulo del commit (${flat} px sin ella, ${tall} px con ella)`);
    await page.reload();
    await loaded(page);
    await near();
    await withMeta();
    await page.click('#search-btn');
    await page.waitForSelector('#search[open]', { timeout: T(3000) });
    await page.uncheck('#graph-columns');
    // en un mismo cuadro: mensajes a la vista y ninguno con columna (la demo sigue, y un rótulo puede ocultarse un momento)
    await page.waitForFunction(() => {
      const vistos = [...document.querySelectorAll('#graph3d .g3-note')].filter((n) => getComputedStyle(n).display !== 'none');
      return vistos.length > 0 && !vistos.some((n) => n.querySelector('.g3-meta:not([hidden])'));
    }, null, { timeout: T(5000) }).catch(async () => {
      const quedan = await notes();
      throw new Error(quedan.length ? `al apagar las columnas, ${quedan.filter((n) => n.meta).length} siguen` : 'al apagar las columnas también se fueron los mensajes de los commits');
    });
  });
  await page.context().close();
}

if (seccion('Grafo de primer padre en el 3D'))
{
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await step(page, 'el interruptor de primer padre también deja menos commits en el grafo 3D, y al apagarlo vuelven', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    if (!(await page.evaluate(() => !!window.GB?.Graph3D))) return; // sin WebGL no hay grafo 3D
    await page.evaluate(() => {
      const G3 = window.GB.Graph3D.prototype;
      window.__g3n = [];
      const orig = G3.update;
      G3.update = function (L, ...a) {
        window.__g3n.push(L?.nodes?.length ?? -1);
        return orig.call(this, L, ...a);
      };
    });
    const last = () => page.evaluate(() => window.__g3n[window.__g3n.length - 1]);
    await page.click('#search-btn');
    await page.waitForSelector('#search[open]', { timeout: T(3000) });
    await page.check('#graph-firstparent');
    await page.waitForFunction(() => window.__g3n.length > 0, null, { timeout: T(5000) });
    const on = await last();
    await page.uncheck('#graph-firstparent');
    const n = await page.evaluate(() => window.__g3n.length);
    await page.waitForFunction((k) => window.__g3n.length > k, n - 1, { timeout: T(5000) });
    const off = await last();
    if (!(on > 0 && on < off)) throw new Error(`el 3D no recibió menos commits con el primer padre (${on} con el interruptor, ${off} sin él)`);
  });
  await page.context().close();
}

if (seccion('Ramas ocultas o solas desde la URL (?solo=, ?ocultar=)'))
{
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await step(page, '?ocultar= y ?solo= abren el grafo con menos ramas, la URL las sigue y «Ver todas» las limpia', async () => {
    const count = () => page.evaluate(() => document.querySelectorAll('#graph svg .head').length);
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    const all = await count();
    await page.goto(`${base}/index.html?lang=es&ocultar=feature/login&ocultar=fix/rate-limit`);
    await loaded(page);
    await page.waitForFunction((n) => document.querySelectorAll('#graph svg .head').length < n, all, { timeout: T(5000) });
    const hid = await count();
    if (hid !== all - 2) throw new Error(`?ocultar= quitó ${all - hid} ramas, no 2`);
    const url = await page.evaluate(() => location.search);
    if ((url.match(/ocultar=/g) || []).length !== 2) throw new Error('la URL perdió ocultar: ' + url);
    await page.goto(`${base}/index.html?lang=es&solo=feature/login`);
    await loaded(page);
    await page.waitForFunction((n) => document.querySelectorAll('#graph svg .head').length < n, hid, { timeout: T(5000) });
    const solo = await count();
    if (solo !== 2) throw new Error(`?solo= dejó ${solo} ramas, no 2 (la elegida y la por defecto)`);
    // «Ver todas» se compara con las ramas que tiene esta página ahora, con la demo quieta, y no con las de la primera
    // carga: la demo viva crea y fusiona ramas (de 6 a 5, 7 u 8 en los primeros 6 s), y con la máquina cargada el clic
    // llegaba con una rama más y la espera de «=== 6» vencía (pendiente 1: `Timeout 15000ms exceeded`, 1 de 10 con
    // carga 8 en 2 CPU, iteración 307)
    await quieta(page, async () => {
      await page.click('#search-btn');
      await page.waitForSelector('#search[open]', { timeout: T(3000) });
      if (!(await page.evaluate(() => document.querySelector('#search-btn').classList.contains('filtered')))) throw new Error('?solo= no marca el filtro');
      const status = await page.textContent('#branch-view-status');
      const total = Number((/^\d+ de (\d+) ramas a la vista$/.exec(status) || [])[1]);
      if (!(total > solo)) throw new Error(`?solo= no dice cuántas ramas hay: «${status}»`);
      await page.click('#branch-view-reset');
      await page.waitForFunction((n) => document.querySelectorAll('#graph svg .head').length === n, total, { timeout: T(5000) }).catch(async () => {
        throw new Error(`«Ver todas» deja ${await count()} ramas a la vista y no las ${total} que había (${status})`);
      });
    });
    const after = await page.evaluate(() => location.search);
    if (/solo=|ocultar=/.test(after)) throw new Error('«Ver todas» deja la rama en la URL: ' + after);
  });

  await step(page, 'plegar las ramas de un prefijo: una sola línea con su cuenta, en la URL, y la misma ficha las despliega', async () => {
    const heads = () => page.evaluate(() => [...document.querySelectorAll('#graph svg .head:not(.exit)')].map((h) => ({ name: h.__name, text: h.querySelector('.h-name').textContent, aria: h.getAttribute('aria-label') })));
    const pulsa = async (name, rotulo) => {
      await page.evaluate((n) => {
        const h = [...document.querySelectorAll('#graph svg .head[role=button]:not(.exit)')].find((x) => x.__name === n);
        h.focus();
        h.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      }, name);
      const boton = page.locator('#graph .tip-fold');
      await boton.waitFor({ timeout: T(3000) });
      const dice = await boton.textContent();
      if (!rotulo.test(dice)) throw new Error(`la ficha de ${name} dice «${dice}»`);
      await boton.click();
      await page.waitForFunction(() => document.querySelector('#graph .tip-fold')?.offsetParent == null, null, { timeout: T(3000) });
    };
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    await clickMas(page, '#view-2d');
    await quieta(page, async () => {
      const antes = await heads();
      const juntas = antes.filter((h) => h.name.startsWith('feature/'));
      if (juntas.length < 2) throw new Error('la demo no trae dos ramas feature/: ' + antes.map((h) => h.name).join(', '));
      await pulsa(juntas[0].name, new RegExp(`^Plegar feature/ \\(${juntas.length}\\)$`));
      await page.waitForFunction((n) => document.querySelectorAll('#graph svg .head:not(.exit)').length === n, antes.length - juntas.length + 1, { timeout: T(5000) });
      const una = (await heads()).filter((h) => h.name.startsWith('feature/'));
      if (una.length !== 1 || una[0].text !== `feature/… ×${juntas.length}` || una[0].aria !== `feature/… ×${juntas.length}, ramas plegadas: ${juntas.length}`) throw new Error('el pliegue no se lee: ' + JSON.stringify(una));
      // la que no representa al grupo se va: el foco no se pierde con su etiqueta, y saltar a ella lleva a la línea plegada
      await page.waitForTimeout(600);
      if (await page.evaluate(() => document.activeElement === document.body)) throw new Error('plegar deja el foco en ninguna parte');
      // al volver del Replay, el pliegue sigue con su rótulo
      await clickMas(page, '#replay-btn');
      await page.waitForSelector('#replay-btn[aria-pressed=true]', { timeout: T(5000) });
      await clickMas(page, '#replay-btn');
      await page.waitForFunction((t) => [...document.querySelectorAll('#graph svg .head:not(.exit) .h-name')].some((n) => n.textContent === t), una[0].text, { timeout: T(5000) }).catch(() => {
        throw new Error('al salir del Replay el pliegue pierde su rótulo');
      });
      if (!(await page.evaluate(() => new URLSearchParams(location.search).get('plegar') === 'feature/'))) throw new Error('la URL no lleva plegar');
      await pulsa(una[0].name, new RegExp(`^Desplegar feature/ \\(${juntas.length}\\)$`));
      await page.waitForFunction((n) => document.querySelectorAll('#graph svg .head:not(.exit)').length === n, antes.length, { timeout: T(5000) });
      if (/plegar=/.test(await page.evaluate(() => location.search))) throw new Error('desplegar deja plegar en la URL');
    });
    // desde la URL
    await page.goto(`${base}/index.html?lang=es&plegar=feature/`);
    await loaded(page);
    await page.waitForFunction(() => [...document.querySelectorAll('#graph svg .head .h-name')].some((t) => /^feature\/… ×\d+$/.test(t.textContent)), null, { timeout: T(5000) });
    // y en el 3D, si esta máquina lo dibuja
    if (await page.evaluate(() => document.querySelector('#view-3d').disabled)) return;
    await clickMas(page, '#view-3d');
    await page.waitForFunction(() => [...document.querySelectorAll('.g3-head .h3-name')].some((t) => /^feature\/… ×\d+$/.test(t.textContent)), null, { timeout: T(10000) }).catch(() => {
      throw new Error('el 3D no rotula el pliegue');
    });
  });
  await page.context().close();
}

if (seccion('Esqueleto del grafo mientras carga la página'))
{
  // GB-7 del issue #438: con la red lenta, el escenario del grafo quedaba vacío hasta que cargaba el último script
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  let soltar;
  const suelto = new Promise((ok) => (soltar = ok));
  await page.route('**/js/app.js', async (route) => {
    await suelto;
    await route.continue();
  });
  await step(page, 'mientras no llega app.js, el escenario muestra el esqueleto; con el grafo, ya no está', async () => {
    try {
      await page.goto(`${base}/index.html?lang=es`, { waitUntil: 'commit' });
      await page.locator('#graph-skel').waitFor({ state: 'visible', timeout: T(8000) });
      const skel = await page.evaluate(() => {
        const s = document.querySelector('#graph-skel');
        const r = s.getBoundingClientRect();
        const e = document.querySelector('.graph-stage').getBoundingClientRect();
        return { w: r.width, h: r.height, dentro: r.left >= e.left - 1 && r.right <= e.right + 1 && r.top >= e.top - 1 && r.bottom <= e.bottom + 1, oculto: s.getAttribute('aria-hidden'), foco: s.getAttribute('focusable'), grafo: !document.querySelector('#graph3d').hidden || !document.querySelector('#graph').hidden };
      });
      if (skel.w < 200 || skel.h < 100 || !skel.dentro) throw new Error(`el esqueleto no ocupa el escenario: ${JSON.stringify(skel)}`);
      if (skel.oculto !== 'true' || skel.foco !== 'false') throw new Error('el esqueleto es un adorno: va con aria-hidden y sin foco');
      if (skel.grafo) throw new Error('el grafo ya estaba a la vista: el paso no probó la carga');
    } finally {
      soltar();
    }
    await page.locator('#graph3d, #graph').filter({ visible: true }).first().waitFor({ timeout: T(20000) });
    if (await page.locator('#graph-skel').count()) throw new Error('el esqueleto sigue en la página con el grafo ya puesto');
  });
  await page.context().close();
}

if (seccion('Accesos directos del ícono de la app'))
{
  const gh = fakeGitHub();
  for (const r of ['o/a', 'o/b']) gh.repo(r);
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await page.unroute('https://api.github.com/**');
  await page.route('https://api.github.com/**', gh.handle);
  await page.goto(`${base}/index.html?lang=es&repo=o/a&repo=o/b`);
  await loaded(page);
  const { shortcuts } = JSON.parse(readFileSync(join(root, 'manifest.webmanifest'), 'utf8'));
  const abre = async (donde) => {
    const s = shortcuts.find((x) => x.url === donde);
    if (!s) throw new Error(`el manifiesto no trae ${donde}`);
    await page.goto(new URL(s.url, `${base}/`).href);
    await loaded(page);
  };
  await step(page, 'cada acceso directo del manifiesto abre lo que dice, con los repos que ya se siguen', async () => {
    await abre('./?all=1');
    await page.waitForFunction(() => document.querySelector('#all-tab').getAttribute('aria-pressed') === 'true' && document.querySelectorAll('#repo-tabs .rt').length === 2, null, { timeout: T(15000) });
    // con la vista conjunta recordada, que taparía el tablero
    await page.evaluate(() => localStorage.setItem('graphbranch:all', 'true'));
    await abre('./?agents=all');
    await page.waitForFunction(() => document.querySelector('#agents-btn').getAttribute('aria-pressed') === 'true' && document.querySelector('#agents-all').checked && document.querySelector('#agents').checkVisibility(), null, { timeout: T(15000) });
    // la práctica abre el primer ejercicio sin resolver, como su botón
    const ids = await page.evaluate(() => GB.gitsim.EXERCISES.map((e) => e.id));
    await page.evaluate((hechos) => localStorage.setItem('graphbranch:practice', JSON.stringify(hechos)), ids.slice(0, 3));
    await abre('./?practice=next');
    await page.waitForSelector('#practice:not([hidden]) .pr-input', { timeout: T(15000) });
    const ex = await page.$eval('.pr-ex', (e) => e.value);
    if (ex !== '3') throw new Error(`abrió el ejercicio ${ex}, y el primero sin resolver es el 3 (desde 0)`);
    const saved = await page.evaluate(() => localStorage.getItem('graphbranch:repos'));
    if (saved !== '["o/a","o/b"]') throw new Error(`los repos seguidos cambiaron: ${saved}`);
  });
  await page.context().close();
}

if (seccion('Título de la pestaña'))
{
  // lo que indexa un buscador después de ejecutar la página, y lo que ve quien tiene la pestaña entre otras veinte
  const gh = fakeGitHub();
  gh.repo('o/t');
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await page.unroute('https://api.github.com/**');
  await page.route('https://api.github.com/**', gh.handle);
  const titulo = (code) => page.evaluate((c) => GB.i18n.t('meta.title') && document.documentElement.lang === c && document.title, code);
  await step(page, 'con la demo, el título dice qué es la página, en el idioma activo, y no «acme/orbita»', async () => {
    await page.goto(`${base}/index.html?lang=en`);
    await loaded(page);
    const en = await titulo('en');
    if (en !== "Live graph of a GitHub repository's branches · GraphBranch") throw new Error(`en inglés el título es «${en}»`);
    await page.selectOption('#lang-select', 'es');
    await page.waitForFunction(() => document.documentElement.lang === 'es', null, { timeout: T(5000) });
    await loaded(page);
    const es = await titulo('es');
    if (es !== 'Grafo en vivo de las ramas de un repositorio de GitHub · GraphBranch') throw new Error(`en español el título es «${es}»`);
    const ld = await page.evaluate(() => JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent).url);
    if (ld !== (await page.getAttribute('link[rel=canonical]', 'href'))) throw new Error(`el JSON-LD (${ld}) y la canónica no dicen la misma dirección`);
  });
  await step(page, 'con un repo, el título es el del repo, también después de cambiar de idioma', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=o/t`);
    await loaded(page);
    await page.waitForFunction(() => document.title === 'o/t · GraphBranch', null, { timeout: T(5000) }).catch(async () => {
      throw new Error(`el título es «${await page.title()}»`);
    });
    await page.selectOption('#lang-select', 'en');
    await page.waitForFunction(() => document.documentElement.lang === 'en', null, { timeout: T(5000) });
    await loaded(page);
    await page.waitForTimeout(300);
    if ((await page.title()) !== 'o/t · GraphBranch') throw new Error(`tras cambiar de idioma el título es «${await page.title()}»`);
  });
  await page.context().close();
}

if (seccion('Modo TV directo (?tv=1)'))
{
  const page = await openPage({ viewport: { width: 1920, height: 1080 } });
  await step(page, 'abre en modo TV y el director toma la cámara', async () => {
    await page.goto(`${base}/index.html?lang=es&tv=1`);
    await loaded(page);
    await page.waitForFunction(() => document.documentElement.classList.contains('tv'), null, { timeout: T(5000) });
    await page.waitForTimeout(4000);
    if (!(await page.locator('#graph3d').isVisible())) throw new Error('el modo TV no muestra la vista 3D');
  });
  await step(page, 'a 320 px, todos los botones de la barra del modo TV caben, y el de salir conserva su nombre', async () => {
    const chico = await openPage({ viewport: { width: 320, height: 844 } });
    try {
      for (const lang of ['es', 'el', 'ta', 'ar']) {
        await chico.goto(`${base}/index.html?lang=${lang}&tv=1`);
        await loaded(chico);
        await chico.waitForSelector('html.tv #tv-exit', { timeout: T(5000) });
        const r = await chico.evaluate(() => ({
          fuera: [...document.querySelectorAll('#tv-bar button')].filter((b) => b.offsetParent && (b.getBoundingClientRect().left < 0 || b.getBoundingClientRect().right > document.documentElement.clientWidth)).map((b) => b.id),
          nombre: document.querySelector('#tv-exit').textContent.trim(),
        }));
        if (r.fuera.length || !r.nombre) throw new Error(`${lang}: ${JSON.stringify(r)}`);
      }
    } finally {
      await chico.context().close();
    }
  });
  await step(page, 'el foco en una rama del 3D frena al director y no cae a <body> cuando su etiqueta sale de cuadro (WCAG 2.4.3)', async () => {
    await page.evaluate(() => {
      const proto = GB.Graph3D.prototype;
      const real = proto.placeLabels;
      proto.placeLabels = function () {
        window.__g3 = this;
        return real.call(this);
      };
    });
    await page.waitForFunction(() => window.__g3?.director.rolling && [...document.querySelectorAll('.g3-head')].some((h) => h.style.display !== 'none'), null, { timeout: T(10000) });
    // el director sigue filmando: si justo no había ninguna etiqueta a la vista, se vuelve a entrar
    for (let i = 0; i < 5 && !(await page.evaluate(() => document.activeElement.matches('.g3-head'))); i++) {
      if (i) await page.waitForTimeout(500);
      await page.focus('#graph3d');
      await page.keyboard.press('Tab');
    }
    // en la misma tarea que mira el foco: el director sigue filmando y no hay que esperar a que la saque él
    const at = await page.evaluate((tope) => {
      const g = window.__g3;
      const h = document.activeElement;
      if (!h?.matches('.g3-head') || !g.heads.has(h.__name)) return { foco: h?.id || h?.tagName };
      const cedida = !g.director.rolling;
      const punta = g.heads.get(h.__name).curV;
      const cam = g.camera.position;
      g.fly = null;
      g.controls.target.copy(cam).add(cam.clone().sub(punta)); // la cámara le da la espalda a la rama
      g.needsRender = true;
      return new Promise((ok) => {
        const t0 = performance.now();
        const mira = () => {
          if (h.style.display === 'none' || !h.isConnected) requestAnimationFrame(() => ok({ cedida, oculta: true, foco: document.activeElement.id || document.activeElement.tagName }));
          else if (performance.now() - t0 > tope) ok({ cedida, oculta: false });
          else requestAnimationFrame(mira);
        };
        mira();
      });
    }, T(8000));
    if (!at.cedida || !at.oculta || at.foco !== 'graph3d') throw new Error(JSON.stringify(at));
  });
  await page.context().close();
}

if (seccion('Modo TV de un repo sin actividad (GitHub simulado)'))
{
  // un repo sin actividad reciente: el panel de actividad, que en la pantalla compartida ocupa un tercio, se quedaba
  // con el texto de index.html en inglés hasta la primera novedad, en los 39 idiomas que no son el inglés (iteración 315)
  const gh = fakeGitHub();
  gh.repo('o/quieto');
  const page = await openPage({ viewport: { width: 1920, height: 1080 } });
  await page.unroute('https://api.github.com/**');
  await page.route('https://api.github.com/**', gh.handle);
  await step(page, 'el panel de actividad vacío lo dice en el idioma de la página, también en árabe', async () => {
    for (const lang of ['es', 'ar']) {
      await page.goto(`${base}/index.html?lang=${lang}&repo=o/quieto&tv=1`);
      await loaded(page);
      await page.waitForFunction(() => document.documentElement.classList.contains('tv') && document.querySelector('#status')?.dataset.state === 'live', null, { timeout: T(15000) });
      const got = await page.evaluate(() => ({ text: document.querySelector('#feed-empty').textContent, visible: !!document.querySelector('#feed-empty').getClientRects().length, want: GB.i18n.t('feed.empty'), items: document.querySelectorAll('#feed .act').length }));
      if (got.items) throw new Error(`${lang}: el repo simulado trajo ${got.items} actividades y el panel no está vacío`);
      if (!got.visible) throw new Error(`${lang}: el panel de actividad vacío no dice nada`);
      if (got.text !== got.want) throw new Error(`${lang}: el panel de actividad vacío dice «${got.text}» y no «${got.want}»`);
    }
    if (page.errors.length) throw new Error(page.errors.join(' | '));
  });
  await page.context().close();
}

if (seccion('Salud del repo directa (?health=1)'))
{
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await step(page, 'a 390 px y con más espacio entre letras y palabras, la salud y el tablero de agentes no cortan ningún nombre con «…»', async () => {
    const chico = await openPage({ viewport: { width: 390, height: 844 } });
    try {
      for (const [url, filas] of [['?lang=de&health=1', '#health .hl-main'], ['?lang=es&agents=1', '#agents .hl-main, .sw-bar-name > span:last-child, .sw-log-who, .sw-msg-head b, .sw-insp dd']]) {
        await chico.goto(`${base}/index.html${url}`);
        await loaded(chico);
        await chico.waitForFunction((q) => document.querySelectorAll(q).length > 3, filas, { timeout: T(10000) });
        // lo que pide WCAG 1.4.12: quien agranda el espacio del texto no pierde nada
        await chico.evaluate(() => document.querySelectorAll('.hl-main, .hl-aside, .sw-bar-name, .sw-log-who, .sw-msg-head, .sw-insp dd').forEach((e) => (e.style.cssText += 'line-height:1.5;letter-spacing:.12em;word-spacing:.16em')));
        const mal = await chico.evaluate(
          (q) => [...document.querySelectorAll(q)].filter((e) => e.checkVisibility() && (e.scrollWidth > e.clientWidth + 1 || getComputedStyle(e).textOverflow === 'ellipsis' || (e.closest('.hl-row')?.scrollWidth ?? 0) > (e.closest('.hl-row')?.clientWidth ?? 0) + 1)).map((e) => e.textContent.slice(0, 40)),
          filas
        );
        if (mal.length) throw new Error(`${url}: se corta «${mal.join('», «')}»`);
      }
    } finally {
      await chico.context().close();
    }
  });
  await step(page, 'abre la demo con el panel de salud ya desplegado y con sus secciones', async () => {
    await page.goto(`${base}/index.html?lang=es&health=1`);
    await loaded(page);
    await page.waitForSelector('#health[open]', { timeout: T(5000) }).catch(() => {
      throw new Error('?health=1 no abrió el panel de salud');
    });
    const n = await page.evaluate(() => document.querySelectorAll('#health-body .hl-sec').length);
    if (!n) throw new Error('el panel de salud se abrió vacío');
    await page.click('#health-close');
    await page.waitForFunction(() => !document.querySelector('#health').open && !location.search.includes('health='), null, { timeout: T(5000) }).catch(() => {});
    if (await page.evaluate(() => document.querySelector('#health').open)) throw new Error('el panel no se cierra');
    if ((await page.evaluate(() => location.search)).includes('health=')) throw new Error('cerrar el panel deja health= en la URL');
  });
  await step(page, 'imprimir con la salud abierta saca solo ese panel, entero, en claro y sin botones; cerrada, la página de siempre', async () => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto(`${base}/index.html?lang=es&health=1`);
    await loaded(page);
    await page.waitForSelector('#health[open]', { timeout: T(5000) });
    // con dos ramas comparadas, su resultado sale en el papel y «Quitar el resaltado» no
    await page.evaluate(() => document.querySelector('#cmp-go').click());
    await page.waitForSelector('#cmp-out .hl-ctl', { timeout: T(5000) });
    // el botón del panel pide imprimir, y el papel dice de qué repo es
    const [sello, veces] = await page.evaluate(() => {
      let n = 0;
      window.print = () => n++;
      document.querySelector('#health-print-go').click();
      return [document.querySelector('#health-print').textContent, n];
    });
    if (veces !== 1 || !/ · .*\b20\d\d, \d/.test(sello)) throw new Error(`el botón de imprimir: ${JSON.stringify([sello, veces])}`);
    await page.emulateMedia({ media: 'print', colorScheme: 'dark' });
    const r = await page.evaluate(() => {
      const visto = (e) => !!e && e.checkVisibility();
      const salud = document.querySelector('#health');
      const wrap = salud.querySelector('.tr-wrap');
      const luz = getComputedStyle(salud).backgroundColor.match(/[\d.]+/g).slice(0, 3).map(Number);
      return {
        ajenos: [...document.body.children].filter((e) => e !== salud && visto(e)).map((e) => e.id || e.className || e.tagName),
        controles: [...salud.querySelectorAll('.btn, .icon-btn, .hl-ctl, select, input')].filter(visto).length,
        comparadas: [...salud.querySelectorAll('#cmp-out .hl-row')].filter(visto).length,
        cortado: wrap.scrollHeight - wrap.clientHeight,
        filas: [...salud.querySelectorAll('.hl-main')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).textOverflow === 'ellipsis' && getComputedStyle(e).whiteSpace === 'nowrap').length,
        claro: Math.min(...luz) > 240,
        sello: visto(document.querySelector('#health-print')),
        vacias: ['#hl-clash'].filter((q) => visto(document.querySelector(q))),
      };
    });
    if (r.ajenos.length || r.controles || r.cortado > 1 || r.filas || !r.claro || !r.sello || r.comparadas < 2 || r.vacias.length) throw new Error(`el papel de la salud: ${JSON.stringify(r)}`);
    const hojas = (pdf) => (pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length;
    const n = hojas(await page.pdf({ format: 'A4' }));
    if (n < 2) throw new Error(`el PDF de la salud tiene ${n} hojas: el panel sale cortado`);
    await page.evaluate(() => document.querySelector('#health').close());
    if (!(await page.evaluate(() => document.querySelector('.main').checkVisibility()))) throw new Error('con la salud cerrada, imprimir no saca la página');
    await page.emulateMedia({ media: null, colorScheme: null });
  });
  await step(page, 'a 320 px el panel de salud no se desborda hacia el lado (en español y en tamil)', async () => {
    await page.setViewportSize({ width: 320, height: 640 });
    for (const lang of ['es', 'ta', 'de']) {
      await page.goto(`${base}/index.html?lang=${lang}&health=1`);
      await loaded(page);
      await page.waitForSelector('#health[open]', { timeout: T(5000) });
      const m = await page.evaluate(() => {
        const w = document.querySelector('#health .tr-wrap');
        return { sw: w.scrollWidth, cw: w.clientWidth };
      });
      if (m.sw > m.cw) throw new Error(`[${lang}] el panel de salud se desborda a 320 px: scrollWidth ${m.sw} > clientWidth ${m.cw}`);
    }
    await page.setViewportSize({ width: 1280, height: 800 });
  });
  await step(page, 'las series por semana de la salud se leen con su semana y comas, sin «punto medio» (pendiente 21, WCAG 1.3.1)', async () => {
    for (const [lang, now, old] of [['es', 'esta semana', 'hace 7 semanas'], ['ar', 'هذا الأسبوع', '7']]) {
      await page.goto(`${base}/index.html?lang=${lang}&health=1`);
      await loaded(page);
      await page.waitForSelector('#health[open] #hl-commitweeks', { timeout: T(5000) });
      for (const id of ['hl-commitweeks', 'hl-weeks']) {
        // lo que lee un lector de pantalla: el árbol de accesibilidad de la línea, no su texto
        const said = await page.locator(`#${id}`).ariaSnapshot();
        if (said.includes('·')) throw new Error(`[${lang}] #${id} se lee con «·»: ${said}`);
        if (!said.includes(now) || !said.includes(old)) throw new Error(`[${lang}] #${id} no dice a qué semana va cada cifra: ${said}`);
        if ((said.match(/\d \(/g) || []).length !== 8) throw new Error(`[${lang}] #${id} no dice las 8 semanas: ${said}`);
        // y se ve como antes: las 8 cifras con «·»
        const seen = await page.$eval(`#${id} .hl-vals`, (e) => [getComputedStyle(e).display, e.textContent]).catch(() => ['', '']);
        if (seen[0] === 'none' || !/^(\d+ · ){7}\d+$/.test(seen[1])) throw new Error(`[${lang}] #${id} se ve ${JSON.stringify(seen)}`);
      }
    }
  });
  await step(page, 'sin el parámetro (o con health=0) el panel no se abre solo', async () => {
    await page.goto(`${base}/index.html?lang=es&health=0`);
    await loaded(page);
    await page.waitForTimeout(500);
    if (await page.evaluate(() => document.querySelector('#health').open)) throw new Error('health=0 abrió el panel');
  });
  await page.context().close();

  const gh = fakeGitHub();
  gh.repo('o/calc');
  const p2 = await openPage({ viewport: { width: 1280, height: 800 } });
  await p2.unroute('https://api.github.com/**');
  await p2.route('https://api.github.com/**', gh.handle);
  await step(p2, 'los commits por día del último año: se calculan, llegan y se leen por mes (ítem 310)', async () => {
    const pattern = 'https://api.github.com/repos/o/calc/stats/commit_activity';
    const sunday = Date.UTC(2026, 0, 4) / 1000 + Math.floor((Date.now() / 1000 - Date.UTC(2026, 0, 4) / 1000) / 604800) * 604800;
    let ready = false;
    await p2.route(pattern, (r) =>
      r.fulfill({ status: ready ? 200 : 202, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: ready ? JSON.stringify(Array.from({ length: 52 }, (_, i) => ({ week: sunday - (51 - i) * 604800, total: i === 50 ? 9 : 0, days: i === 50 ? [0, 2, 7, 0, 0, 0, 0] : [0, 0, 0, 0, 0, 0, 0] }))) : '{}' }));
    try {
      await p2.goto(`${base}/index.html?lang=es&repo=o/calc&health=1`);
      await p2.waitForSelector('#health[open] #hl-yearpending', { state: 'attached', timeout: T(10000) });
      const dicho = await p2.$eval('#health-live', (e) => e.textContent);
      if (!/commits del año/.test(dicho)) throw new Error(`no se anuncia que se calcula: «${dicho}»`);
      ready = true;
      await p2.reload();
      await p2.waitForSelector('#health[open] #hl-year', { state: 'attached', timeout: T(10000) });
      const v = await p2.evaluate(() => ({ head: document.querySelector('#hl-year-head').textContent, line: document.querySelector('#hl-year-line').textContent, dias: document.querySelectorAll('.hl-ydays i:not(.y0)').length, celdas: document.querySelectorAll('.hl-ydays > *').length, meses: document.querySelectorAll('#hl-year .sr-only li').length, alto: document.querySelector('.hl-ydays').getBoundingClientRect().height }));
      if (!/: 9$/.test(v.head) || !/1 de 52 · .*\(7\)$/.test(v.line) || v.dias !== 2 || v.celdas !== 364 || v.meses < 12 || v.alto < 40) throw new Error('calendario del año: ' + JSON.stringify(v));
    } finally {
      await p2.unroute(pattern);
    }
  });
  await step(p2, 'quién sostuvo el proyecto en toda su historia: por persona, sus fechas y sus barras (ítem 313)', async () => {
    const pattern = 'https://api.github.com/repos/o/calc/stats/contributors';
    const week = (ago, c) => ({ w: Math.floor(Date.now() / 1000) - ago * 604800, a: 0, d: 0, c });
    await p2.route(pattern, (r) => r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify([{ author: { login: 'fuga', type: 'User' }, total: 3, weeks: [week(300, 3)] }, { author: { login: 'ana', type: 'User' }, total: 1200, weeks: [week(200, 1100), week(1, 100)] }, { author: { login: 'x[bot]', type: 'Bot' }, total: 9, weeks: [week(1, 9)] }]) }));
    try {
      await p2.goto(`${base}/index.html?lang=es&repo=o/calc&health=1`);
      await p2.waitForSelector('#health[open] #hl-history .hl-row', { state: 'attached', timeout: T(10000) });
      const v = await p2.evaluate(() => ({ line: document.querySelector('#hl-history .hl-line').textContent, filas: [...document.querySelectorAll('#hl-history a.hl-row')].map((e) => `${e.textContent} ${e.getAttribute('href')}`), barras: [...document.querySelectorAll('#hl-history .hl-spark')].map((e) => [...e.children].filter((i) => i.getBoundingClientRect().height > 0).length) }));
      if (!/: 1 de 2$/.test(v.line) || v.filas.length !== 2 || !/^ana.*1[.\s]?200.*https:\/\/github\.com\/o\/calc\/commits\?author=ana$/.test(v.filas[0]) || !v.filas[1].startsWith('fuga') || String(v.barras) !== '2,1') throw new Error('quién sostuvo el proyecto: ' + JSON.stringify(v));
      if (!/: 1 de 2$/.test(await p2.textContent('#hl-half'))) throw new Error('la mitad de los commits: ' + (await p2.textContent('#hl-half')));
      const [dl] = await Promise.all([p2.waitForEvent('download', { timeout: T(5000) }), p2.click('#hl-people-csv')]);
      const csv = (await readFile(await dl.path(), 'utf8')).split('\r\n');
      if (!/contributors-[\d-]+\.csv$/.test(dl.suggestedFilename()) || csv.length !== 4 || !csv[1].startsWith('ana,1200,') || !(await p2.textContent('#hl-people-out')).endsWith(dl.suggestedFilename())) throw new Error('el .csv de quienes contribuyeron: ' + JSON.stringify(csv));
    } finally {
      await p2.unroute(pattern);
    }
  });
  await step(p2, 'si GitHub calcula las tres estadísticas, se anuncian todas (iteración 434)', async () => {
    const pattern = 'https://api.github.com/repos/o/calc/stats/*';
    await p2.route(pattern, (r) => r.fulfill({ status: 202, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
    try {
      await p2.goto(`${base}/index.html?lang=es&repo=o/calc&health=1`);
      await p2.waitForFunction(() => document.querySelector('#hl-yearpending') && document.querySelector('#hl-codepending') && document.querySelector('#hl-historypending'), null, { timeout: T(10000) });
      const dicho = await p2.$eval('#health-live', (e) => e.textContent);
      if (!/commits del año/.test(dicho) || !/líneas añadidas/.test(dicho) || !/historia de quienes/.test(dicho)) throw new Error(`se anuncia solo «${dicho}»`);
    } finally {
      await p2.unroute(pattern);
    }
  });
  await step(p2, 'que GitHub todavía calcula las líneas por semana se anuncia aunque llegue con la salud abierta (WCAG 4.1.3)', async () => {
    let release;
    const held = new Promise((r) => (release = r));
    const pattern = 'https://api.github.com/repos/o/calc/stats/code_frequency';
    await p2.route(pattern, async (r) => {
      await held;
      await r.fulfill({ status: 202, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' });
    });
    try {
      await p2.goto(`${base}/index.html?lang=es&repo=o/calc&health=1`);
      await p2.waitForSelector('#health[open]', { timeout: T(10000) });
      // la región viva tiene que existir, vacía, antes de lo que anuncia
      const antes = await p2.evaluate(() => [...document.querySelectorAll('#health [role=status]')].filter((e) => !e.closest('#health-body')).map((e) => e.textContent));
      if (antes.length !== 1 || antes[0]) throw new Error(`regiones vivas fuera del cuerpo al abrir: ${JSON.stringify(antes)}`);
      release();
      await p2.waitForSelector('#hl-codepending', { state: 'attached', timeout: T(8000) });
      const [visto, dicho] = await p2.evaluate(() => ['#hl-codepending', '#health-live'].map((q) => document.querySelector(q)?.textContent));
      if (!visto || dicho !== visto) throw new Error(`se ve «${visto}» y se anuncia «${dicho}»`);
      // al abrirlo otra vez con el aviso ya puesto se lee en su lugar: ni al abrir ni al cambiar otra cosa se anuncia
      await p2.keyboard.press('Escape');
      await clickMas(p2, '#health-btn');
      await p2.waitForSelector('#health[open] #hl-codepending', { state: 'attached', timeout: T(5000) });
      await p2.click('#hl-forks-toggle');
      const otra = await p2.$eval('#health-live', (e) => e.textContent);
      if (otra) throw new Error(`con el aviso ya puesto, marcar los forks vuelve a anunciar «${otra}»`);
    } finally {
      release();
      await p2.unroute(pattern);
    }
  });
  await p2.context().close();
}

if (seccion('OpenSSF Scorecard en la salud'))
{
  // ítem 218: el puntaje ya calculado de un repo público de github.com, de api.scorecard.dev, al abrir la salud
  const gh = fakeGitHub();
  gh.repo('o/s');
  gh.repo('o/n');
  gh.repo('o/p', { private: true });
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  const ghAuth = new Set(); // con qué token salieron las consultas a GitHub: el de la prueba tiene que estar puesto
  await page.unroute('https://api.github.com/**');
  await page.route('https://api.github.com/**', (r) => (ghAuth.add(r.request().headers().authorization || ''), gh.handle(r)));
  const asked = [];
  const SC = {
    date: '2026-11-12T01:38:24Z',
    score: 5.2,
    checks: [
      { name: 'Maintained', score: 10, reason: '30 commit(s) and 18 issue activity found in the last 90 days -- score normalized to 10' },
      { name: 'Vulnerabilities', score: 3, reason: '<img src=x onerror="document.body.dataset.pwned=1"> 7 existing vulnerabilities detected' },
      { name: 'Code-Review', score: 1, reason: 'Found 3/16 approved changesets -- score normalized to 1' },
      { name: 'Signed-Releases', score: -1, reason: 'no releases found' },
      { name: 'Pinned-Dependencies', score: 3, reason: 'https://github.com/ossf/scorecard/blob/main/docs/checks.md#pinned-dependencies' + 'x'.repeat(300) },
    ],
  };
  await page.unroute('https://api.scorecard.dev/**');
  await page.route('https://api.scorecard.dev/**', (r) => {
    const u = new URL(r.request().url());
    asked.push({ path: u.pathname, auth: r.request().headers().authorization || '', referer: r.request().headers().referer || '', cookie: r.request().headers().cookie || '' });
    const headers = { 'access-control-allow-origin': '*' };
    if (u.pathname === '/projects/github.com/o/s') return r.fulfill({ contentType: 'application/json', headers, body: JSON.stringify(SC) });
    return r.fulfill({ status: 404, headers, body: '' }); // sin análisis: como la API, 404 sin cuerpo
  });
  const lines = () => page.$$eval('#hl-scorecard .hl-checks li', (ls) => ls.map((l) => l.textContent.replace(/[⁨⁩]/g, '')));
  await step(page, 'la demo muestra el puntaje de OpenSSF Scorecard y sus tres comprobaciones más bajas, sin consultarlo', async () => {
    await page.goto(`${base}/index.html?lang=es&health=1`);
    await loaded(page);
    const score = await page.waitForSelector('#health[open] #hl-scorecard-score', { timeout: T(5000) }).catch(() => {
      throw new Error('la salud de la demo no muestra el puntaje de Scorecard');
    });
    const text = await score.textContent();
    if (!/^Puntaje: 6,2 de 10, analizado el .+\d{4}$/.test(text)) throw new Error(`el puntaje dice ${JSON.stringify(text)}`);
    const got = await lines();
    const want = ['Security-Policy: 0 de 10 — security policy file not detected', 'Branch-Protection: 3 de 10 — branch protection is not maximal on development and all release branches', 'Code-Review: 4 de 10 — Found 6/15 approved changesets -- score normalized to 4'];
    if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`las comprobaciones más bajas: ${JSON.stringify(got)}`);
    if (page.scorecard.length || asked.length) throw new Error(`la demo consultó Scorecard: ${JSON.stringify([...page.scorecard, ...asked])}`);
    await page.keyboard.press('Escape');
  });
  await step(page, 'un repo público de GitHub: una consulta al abrir la salud y una sola por pestaña, sin el token ni el referer, con el puntaje y los motivos como texto', async () => {
    await page.evaluate(() => localStorage.setItem('graphbranch:token', JSON.stringify('ghp_scorecard0123')));
    await page.goto(`${base}/index.html?lang=es&repo=o/s`);
    await loaded(page);
    await page.waitForSelector('#status:not([data-state=loading])', { timeout: T(20000) });
    await page.waitForTimeout(1500);
    if (asked.length) throw new Error(`se consultó Scorecard sin abrir la salud: ${JSON.stringify(asked)}`);
    if (!gh.calls.some((c) => c === '/repos/o/s')) throw new Error('no se cargó el repo simulado');
    await clickMas(page, '#health-btn');
    const score = await page.waitForSelector('#health[open] #hl-scorecard-score', { timeout: T(8000) });
    if (!/^Puntaje: 5,2 de 10, analizado el /.test(await score.textContent())) throw new Error(`el puntaje dice ${await score.textContent()}`);
    const got = await lines();
    if (got.length !== 3 || !got[0].startsWith('Code-Review: 1 de 10 — Found 3/16') || !got[1].startsWith('Pinned-Dependencies: 3 de 10 — https://github.com/') || !got[2].startsWith('Vulnerabilities: 3 de 10 — <img src=x onerror=')) throw new Error(`las comprobaciones más bajas: ${JSON.stringify(got)}`);
    if (got.some((l) => l.includes('Signed-Releases'))) throw new Error('una comprobación no concluyente (-1) salió entre las más bajas');
    if (await page.$('#hl-scorecard img')) throw new Error('el motivo de la API entró como HTML');
    if (await page.evaluate(() => document.body.dataset.pwned)) throw new Error('el motivo de la API corrió código');
    if (asked.length !== 1 || asked[0].path !== '/projects/github.com/o/s') throw new Error(`consultas a Scorecard: ${JSON.stringify(asked)}`);
    if (asked[0].auth || asked[0].cookie) throw new Error(`la consulta a Scorecard llevó credenciales: ${JSON.stringify(asked[0])}`);
    if (asked[0].referer) throw new Error(`la consulta a Scorecard llevó la URL de la página: ${asked[0].referer}`);
    if (!ghAuth.has('Bearer ghp_scorecard0123')) throw new Error(`GitHub no recibió el token de la prueba (${[...ghAuth].join(', ')}): la prueba no prueba nada`);
    await page.keyboard.press('Escape');
    await clickMas(page, '#health-btn');
    await page.waitForSelector('#health[open] #hl-scorecard-score', { timeout: T(5000) });
    await page.waitForTimeout(500);
    if (asked.length !== 1) throw new Error(`al volver a abrir la salud se consultó otra vez: ${asked.length}`);
    await page.keyboard.press('Escape');
  }, { allow: /404/ });
  await step(page, 'a 320 px y en árabe, la sección de Scorecard no desborda el panel', async () => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`${base}/index.html?lang=ar&repo=o/s&health=1`);
    await loaded(page);
    await page.waitForSelector('#health[open] #hl-scorecard-score', { timeout: T(10000) });
    const m = await page.evaluate(() => {
      const w = document.querySelector('#health .tr-wrap');
      return { sw: w.scrollWidth, cw: w.clientWidth, dir: getComputedStyle(document.querySelector('#hl-scorecard')).direction };
    });
    if (m.sw > m.cw) throw new Error(`la sección desborda el panel: scrollWidth ${m.sw} > clientWidth ${m.cw}`);
    if (m.dir !== 'rtl') throw new Error(`la sección no va de derecha a izquierda en árabe: ${m.dir}`);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.keyboard.press('Escape');
  }, { allow: /404/ });
  await step(page, 'un repo sin análisis lo dice, y uno privado no consulta Scorecard ni muestra la sección', async () => {
    const before = asked.length;
    await page.goto(`${base}/index.html?lang=es&repo=o/n&health=1`);
    await loaded(page);
    const none = await page.waitForSelector('#health[open] #hl-scorecard-none', { timeout: T(10000) });
    if (!/todavía no analizó este repositorio/.test(await none.textContent())) throw new Error(`sin análisis dice ${await none.textContent()}`);
    if (asked.length !== before + 1 || asked.at(-1).path !== '/projects/github.com/o/n') throw new Error(`consultas: ${JSON.stringify(asked.slice(before))}`);
    await page.keyboard.press('Escape');
    const mid = asked.length;
    await page.goto(`${base}/index.html?lang=es&repo=o/p&health=1`);
    await loaded(page);
    await page.waitForSelector('#health[open] #hl-dora', { timeout: T(10000) });
    await page.waitForTimeout(1500);
    if (await page.$('#hl-scorecard')) throw new Error('un repo privado muestra la sección de Scorecard');
    if (asked.length !== mid) throw new Error(`el nombre de un repo privado salió a Scorecard: ${JSON.stringify(asked.slice(mid))}`);
  }, { allow: /404/ });
  await page.context().close();
}

if (seccion('Alertas de Dependabot en la salud'))
{
  // ítem 232: con token, al abrir la salud, una consulta de las alertas abiertas del repo y solo sus cifras
  const gh = fakeGitHub();
  gh.repo('o/d'); // con alertas
  gh.repo('o/x'); // el token no puede leerlas: 403
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  const asked = [];
  const analisis = [];
  const secretos = [];
  const alerta = (n, severity, state = 'open') => ({
    number: n,
    state,
    html_url: `https://github.com/o/d/security/dependabot/${n}`,
    dependency: { package: { ecosystem: 'npm', name: 'paquete-secreto' }, manifest_path: 'package-lock.json' },
    security_advisory: { ghsa_id: 'GHSA-xxxx-yyyy-zzzz', summary: '<img src=x onerror="document.body.dataset.pwned=1">', severity },
    security_vulnerability: { package: { ecosystem: 'npm', name: 'paquete-secreto' }, severity },
  });
  await page.unroute('https://api.github.com/**');
  await page.route('https://api.github.com/**', (r) => {
    const u = new URL(r.request().url());
    if (u.pathname.startsWith('/repos/o/d/traffic/')) {
      // visitas y clones (ítem 288): con permiso en o/d; en o/x, el repo simulado contesta 404 y la sección no sale
      const uno = [{ timestamp: `${new Date().toISOString().slice(0, 10)}T00:00:00Z`, count: 12, uniques: 5 }];
      const body = u.pathname.endsWith('/views') ? { count: 12, uniques: 5, views: uno } : u.pathname.endsWith('/clones') ? { count: 0, uniques: 0, clones: [] } : [{ referrer: '<img src=x onerror="document.body.dataset.pwned=1">', count: 12, uniques: 5 }];
      return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    }
    if (u.pathname === '/repos/o/d/code-scanning/alerts') {
      // las del análisis del código (ítem 296); en o/x, el repo simulado contesta 404 sin decir por qué: sin permiso
      analisis.push(u.search);
      const una = (n, level, tool) => ({ number: n, state: 'open', rule: { id: 'regla-secreta', security_severity_level: level }, tool: { name: tool } });
      return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify([una(1, 'high', 'CodeQL'), una(2, null, 'CodeQL'), una(3, 'low', '<img src=x onerror="document.body.dataset.pwned=1">')]) });
    }
    if (u.pathname === '/repos/o/d/secret-scanning/alerts') {
      // las de secretos expuestos (ítem 297); en o/x, apagadas
      secretos.push(u.search);
      const una = (n, name, validity) => ({ number: n, state: 'open', secret: 'secreto-a-la-vista', secret_type_display_name: name, validity });
      return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(secretos.length > 1 ? [] : [una(1, 'Slack API Token', 'active'), una(2, '<img src=x onerror="document.body.dataset.pwned=1">', 'unknown')]) });
    }
    if (u.pathname === '/repos/o/x/secret-scanning/alerts') return r.fulfill({ status: 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ message: 'Secret scanning is disabled on this repository.' }) });
    if (!u.pathname.endsWith('/dependabot/alerts')) return gh.handle(r);
    asked.push({ path: u.pathname + u.search, auth: r.request().headers().authorization || '' });
    const headers = { 'access-control-allow-origin': '*' };
    if (u.pathname === '/repos/o/d/dependabot/alerts') return r.fulfill({ contentType: 'application/json', headers, body: JSON.stringify([alerta(1, 'critical'), alerta(2, 'high'), alerta(3, 'high'), alerta(4, 'medium'), alerta(5, 'low'), alerta(6, 'critical', 'fixed')]) });
    return r.fulfill({ status: 403, contentType: 'application/json', headers, body: JSON.stringify({ message: 'Resource not accessible by personal access token' }) });
  });
  const text = (sel) => page.$eval(sel, (e) => e.textContent).catch(() => null);
  await step(page, 'la demo muestra sus alertas de Dependabot abiertas por gravedad, sin consultarlas ni enlace', async () => {
    await page.goto(`${base}/index.html?lang=es&health=1`);
    await loaded(page);
    await page.waitForSelector('#health[open] #hl-dependabot-count', { timeout: T(5000) }).catch(() => {
      throw new Error('la salud de la demo no muestra las alertas de Dependabot');
    });
    const got = [await text('#hl-dependabot h3'), await text('#hl-dependabot-count')];
    if (JSON.stringify(got) !== JSON.stringify(['Seguridad: alertas de Dependabot', 'Abiertas: 10 — críticas: 1, altas: 2, medias: 4, bajas: 3'])) throw new Error(`la sección dice ${JSON.stringify(got)}`);
    const codigo = await page.$$eval('#hl-codeScanning .hl-line, #hl-codeScanning a', (els) => els.map((e) => e.textContent.replace(/[\u2068\u2069]/g, '')).join(' | '));
    if (codigo !== 'Abiertas: 6 — críticas: 0, altas: 1, medias: 2, bajas: 0 | Sin gravedad de seguridad: 3 | Herramientas: CodeQL (5) y zizmor (1)') throw new Error(`las del análisis del código en la demo (ítem 296): «${codigo}»`);
    const claves = await page.$$eval('#hl-secrets h3, #hl-secrets .hl-line, #hl-secrets a', (els) => els.map((e) => e.textContent.replace(/[\u2068\u2069]/g, '')).join(' | '));
    if (claves !== 'Seguridad: alertas de secret scanning | Abiertas: 2 | Siguen funcionando, según GitHub: 1 | Clases: Slack API Token (1) y Stripe API Key (1)') throw new Error(`las de secretos expuestos en la demo (ítem 297): «${claves}»`);
    if (await page.$('#hl-dependabot-link')) throw new Error('la demo, que no es un repo de GitHub, lleva un enlace');
    if (asked.length) throw new Error(`la demo consultó las alertas: ${JSON.stringify(asked)}`);
    await page.keyboard.press('Escape');
  });
  await step(page, 'con token, una consulta al abrir la salud (y no otra al volver a abrirla), las cifras como texto y el enlace a la pestaña de seguridad', async () => {
    await page.evaluate(() => localStorage.setItem('graphbranch:token', JSON.stringify('ghp_dependabot0123')));
    await page.goto(`${base}/index.html?lang=es&repo=o/d`);
    await loaded(page);
    await page.waitForSelector('#status:not([data-state=loading])', { timeout: T(20000) });
    await page.waitForTimeout(1500);
    if (asked.length) throw new Error(`se consultaron las alertas sin abrir la salud: ${JSON.stringify(asked)}`);
    if (!gh.calls.some((c) => c === '/repos/o/d')) throw new Error('no se cargó el repo simulado');
    await clickMas(page, '#health-btn');
    await page.waitForSelector('#health[open] #hl-dependabot-count', { timeout: T(8000) });
    const count = await text('#hl-dependabot-count');
    if (count !== 'Abiertas: 5 — críticas: 1, altas: 2, medias: 1, bajas: 1') throw new Error(`la cuenta dice ${JSON.stringify(count)} (la arreglada no cuenta)`);
    const link = await page.$eval('#hl-dependabot-link', (a) => ({ href: a.getAttribute('href'), target: a.target, rel: a.rel, text: a.textContent }));
    if (link.href !== 'https://github.com/o/d/security/dependabot' || link.target !== '_blank' || !/noopener/.test(link.rel) || !/noreferrer/.test(link.rel) || link.text !== 'Ver las alertas en GitHub') throw new Error(`el enlace: ${JSON.stringify(link)}`);
    await page.waitForSelector('#hl-codeScanning-link', { timeout: T(5000) });
    const codigo = (await page.$$eval('#hl-codeScanning h3, #hl-codeScanning .hl-line, #hl-codeScanning a', (els) => els.map((e) => e.getAttribute('href') || e.textContent.replace(/[\u2068\u2069]/g, '')))).join(' | ');
    if (codigo !== 'Seguridad: alertas de code scanning | Abiertas: 3 — críticas: 0, altas: 1, medias: 0, bajas: 1 | Sin gravedad de seguridad: 1 | Herramientas: CodeQL (2) y <img src=x onerror="document.body.datase (1) | https://github.com/o/d/security/code-scanning' || analisis.join() !== '?state=open&per_page=100') throw new Error(`las alertas del análisis del código (ítem 296): «${codigo}», ${JSON.stringify(analisis)}`);
    await page.waitForSelector('#hl-secrets-link', { timeout: T(5000) });
    const claves = (await page.$$eval('#hl-secrets .hl-line, #hl-secrets a', (els) => els.map((e) => e.getAttribute('href') || e.textContent.replace(/[\u2068\u2069]/g, '')))).join(' | ');
    if (!claves.startsWith('Abiertas: 2 | Siguen funcionando, según GitHub: 1 | Clases: Slack API Token (1) y <img src=x') || !claves.endsWith(' | https://github.com/o/d/security/secret-scanning') || secretos.join() !== '?state=open&hide_secret=true&per_page=100') throw new Error(`las alertas de secretos expuestos (ítem 297): «${claves}», ${JSON.stringify(secretos)}`);
    if (!/^Los secretos genéricos/.test(await text('#hl-secrets-generic'))) throw new Error('la cuenta de secretos no dice que faltan los genéricos, que GitHub no manda');
    await page.waitForSelector('#hl-traffic .hl-row', { timeout: T(5000) });
    const visitas = (await page.$$eval('#hl-traffic .hl-line, #hl-traffic .hl-row', (els) => els.map((e) => e.textContent.replace(/[\u2068\u2069]/g, '')))).join(' | ');
    const hoy = new Date().toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    if (!visitas.startsWith('Visitas: 12 · únicas: 5 | Por día: 0 · 0 · ') || !visitas.includes(`, 12 (${hoy}) | Clones: 0 · únicos: 0 | <img src=x`)) throw new Error(`las visitas y los clones (ítem 288) de un repo de GitHub: «${visitas}»`);
    if (asked.length !== 1 || asked[0].path !== '/repos/o/d/dependabot/alerts?state=open&per_page=100' || asked[0].auth !== 'Bearer ghp_dependabot0123') throw new Error(`consultas: ${JSON.stringify(asked)}`);
    const html = await page.$eval('#health', (e) => e.innerHTML);
    if (/paquete-secreto|regla-secreta|secreto-a-la-vista|GHSA|security\/dependabot\/\d|<img/.test(html)) throw new Error('el paquete o el aviso entraron a la página');
    if (await page.evaluate(() => document.body.dataset.pwned)) throw new Error('el aviso corrió código');
    await page.keyboard.press('Escape');
    await clickMas(page, '#health-btn');
    await page.waitForSelector('#health[open] #hl-dependabot-count', { timeout: T(5000) });
    await page.waitForTimeout(500);
    if (asked.length !== 1) throw new Error(`al volver a abrir la salud se consultó otra vez: ${asked.length}`);
    await page.keyboard.press('Escape');
  }, { allow: /40[34]/ });
  await step(page, 'a 320 px y en árabe, la sección de Dependabot no desborda el panel y va de derecha a izquierda', async () => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`${base}/index.html?lang=ar&repo=o/d&health=1`);
    await loaded(page);
    // esta vez sin ninguna alerta: el cero también avisa que los genéricos no se cuentan
    await page.waitForFunction(() => document.querySelector('#hl-secrets-zero') && document.querySelector('#hl-secrets-generic')?.textContent.trim(), null, { timeout: T(10000) });
    await page.waitForSelector('#health[open] #hl-dependabot-link', { timeout: T(10000) });
    const m = await page.evaluate(() => {
      const w = document.querySelector('#health .tr-wrap');
      const a = document.querySelector('#hl-dependabot-link').getBoundingClientRect();
      return { sw: w.scrollWidth, cw: w.clientWidth, dir: getComputedStyle(document.querySelector('#hl-dependabot')).direction, link: [Math.round(a.width), Math.round(a.height)] };
    });
    if (m.sw > m.cw) throw new Error(`la sección desborda el panel: scrollWidth ${m.sw} > clientWidth ${m.cw}`);
    if (m.dir !== 'rtl') throw new Error(`la sección no va de derecha a izquierda en árabe: ${m.dir}`);
    if (m.link[0] < 24 || m.link[1] < 24) throw new Error(`el enlace es chico para pulsarlo: ${m.link.join('×')} px`);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.keyboard.press('Escape');
  }, { allow: /40[34]/ });
  await step(page, 'sin permiso (403) lo dice y no vuelve a preguntar en esa visita; sin token no consulta y dice cómo verlas', async () => {
    const before = asked.length;
    await page.goto(`${base}/index.html?lang=es&repo=o/x&health=1`);
    await loaded(page);
    const denied = await page.waitForSelector('#health[open] #hl-dependabot-denied', { timeout: T(10000) });
    if (!/no puede leer las alertas de code scanning.+«Code scanning alerts»/.test(await page.waitForSelector('#hl-codeScanning-denied', { timeout: T(5000) }).then((e) => e.textContent()))) throw new Error('sin análisis o sin permiso (ítem 296) no lo dice');
    if (!/^El secret scanning está apagado/.test(await page.waitForSelector('#hl-secrets-none', { timeout: T(5000) }).then((e) => e.textContent()))) throw new Error('con el secret scanning apagado (ítem 297) no lo dice');
    if (await page.$('#hl-traffic')) throw new Error('sin permiso para las visitas (ítem 288), la sección salió igual');
    if (!/no puede leer las alertas de Dependabot.+«Dependabot alerts»/.test(await denied.textContent())) throw new Error(`sin permiso dice ${await denied.textContent()}`);
    if (asked.length !== before + 1 || asked.at(-1).path !== '/repos/o/x/dependabot/alerts?state=open&per_page=100') throw new Error(`consultas: ${JSON.stringify(asked.slice(before))}`);
    await page.keyboard.press('Escape');
    await clickMas(page, '#health-btn');
    await page.waitForSelector('#health[open] #hl-dependabot-denied', { timeout: T(5000) });
    await page.waitForTimeout(500);
    if (asked.length !== before + 1) throw new Error(`sin permiso volvió a preguntar: ${JSON.stringify(asked.slice(before))}`);
    await page.keyboard.press('Escape');
    await page.evaluate(() => localStorage.removeItem('graphbranch:token'));
    await page.goto(`${base}/index.html?lang=es&repo=o/d&health=1`);
    await loaded(page);
    const hint = await page.waitForSelector('#health[open] #hl-dependabot-notoken', { timeout: T(10000) });
    if (!/^Con un token que pueda leer las alertas de Dependabot/.test(await hint.textContent())) throw new Error(`sin token dice ${await hint.textContent()}`);
    await page.waitForTimeout(500);
    if (await page.$('#hl-codeScanning, #hl-secrets')) throw new Error('sin token, la sección del análisis del código salió igual');
    if (asked.length !== before + 1) throw new Error(`sin token se consultaron las alertas: ${JSON.stringify(asked.slice(before + 1))}`);
  }, { allow: /40[34]/ });
  await page.context().close();
}

if (seccion('Hitos de GitHub en la salud'))
{
  // ítem 236: al abrir la salud, una consulta de los hitos abiertos (también sin token) y hasta 10, el más cercano primero
  const gh = fakeGitHub();
  gh.repo('o/m'); // con hitos
  gh.repo('o/copia', { parent: { owner: { login: 'original' }, name: 'm', default_branch: 'main' } }); // un fork de original/m (ítem 318)
  gh.repo('o/n'); // sin issues: 410
  gh.repo('o/w', { pagesWorkflow: true }); // un sitio de GitHub Pages que publica un workflow propio (ítem 376)
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  const asked = [];
  const now = Date.now();
  const hito = (n, title, open, closed, due) => ({ number: n, state: 'open', title, open_issues: open, closed_issues: closed, due_on: due ? new Date(due).toISOString() : null, description: 'descripcion-secreta', html_url: `https://evil.example/${n}` });
  await page.unroute('https://api.github.com/**');
  const citas = [];
  let cita = { body: 'esto no es JSON' }; // una respuesta que no se entiende
  let despliegues = { body: '{"message":"no es una lista"}' }; // un 5xx dejaría su error en la consola
  const informes = [];
  let informe = { body: '{"message":"no es un SBOM"}' }; // ítem 338: una respuesta que no sirve (un 5xx ensucia la consola)
  await page.route('https://api.github.com/**', (r) => {
    const u = new URL(r.request().url());
    const headers = { 'access-control-allow-origin': '*' };
    if (u.pathname === '/repos/o/m/pulls') { // ítem 312: uno de un fork y uno del repo
      const pr = (n, title, full) => ({ number: n, title, state: 'open', html_url: `https://github.com/o/m/pull/${n}`, head: { ref: 'main', repo: { full_name: full } }, base: { ref: 'main', repo: { full_name: 'o/m' } }, user: { login: 'zoe' }, created_at: new Date(now - 3 * 864e5).toISOString(), updated_at: new Date(now).toISOString() });
      return r.fulfill({ body: JSON.stringify([pr(41, '<img src=x onerror="document.body.dataset.pwned=1">', 'zoe/m'), pr(42, 'del repo', 'o/m')]), contentType: 'application/json', headers });
    }
    if (u.pathname.endsWith('/dependency-graph/sbom')) { // ítem 338
      informes.push(u.pathname);
      return r.fulfill({ ...informe, contentType: 'application/json', headers });
    }
    if (u.pathname.endsWith('/contents/CITATION.cff')) { // ítem 326
      citas.push(u.pathname + u.search);
      return r.fulfill({ ...cita, contentType: 'application/json', headers });
    }
    if (u.pathname === '/repos/o/m/deployments') return r.fulfill({ ...despliegues, contentType: 'application/json', headers }); // iteración 415
    if (u.pathname === '/repos/o/m/deployments/1/statuses') return r.fulfill({ contentType: 'application/json', headers, body: '[{"state":"failure"}]' });
    if (u.pathname === '/repos/o/m/forks') return r.fulfill({ contentType: 'application/json', headers, body: '{"message":"no es una lista"}' }); // iteración 407: una respuesta que no sirve (un 5xx ensucia la consola)
    if (!u.pathname.endsWith('/milestones') || u.pathname.startsWith('/repos/o/copia/')) return gh.handle(r);
    asked.push(u.pathname + u.search);
    if (u.pathname === '/repos/o/m/milestones') return r.fulfill({ contentType: 'application/json', headers, body: JSON.stringify([hito(1, 'Sin fecha', 1, 1, null), hito(2, '<img src=x onerror="document.body.dataset.pwned=1">', 1, 3, now - 2 * 864e5), hito(3, 'Próximo', 4, 0, now + 9 * 864e5)]) });
    return r.fulfill({ status: 410, contentType: 'application/json', headers, body: JSON.stringify({ message: 'Issues are disabled for this repo' }) });
  });
  const rows = () => page.$$eval('#hl-milestones .hl-row', (els) => els.map((e) => ({ title: e.querySelector('.hl-main').textContent, aside: e.querySelector('.hl-aside').textContent, href: e.getAttribute('href'), overdue: !!e.querySelector('.hl-overdue') })));
  await step(page, 'la demo muestra sus hitos con su avance y su fecha, el vencido marcado, sin consultarlos ni enlace', async () => {
    await page.addInitScript(() => localStorage.setItem('graphbranch:digest-days', '14')); // el resumen de 14 días (ítem 294), elegido en una visita anterior
    await page.goto(`${base}/index.html?lang=es&health=1`);
    await loaded(page);
    await page.waitForSelector('#health[open] #hl-milestones .hl-row', { timeout: T(5000) }).catch(() => {
      throw new Error('la salud de la demo no muestra los hitos');
    });
    const resumen = await page.evaluate(() => [document.querySelector('#digest-days').selectedOptions[0].textContent, document.querySelector('#hl-digest h3').textContent]);
    if (resumen.join(' | ') !== '14 días | Resumen de la actividad') throw new Error(`el resumen no recuerda los 14 días: ${resumen.join(' | ')}`);
    const got = await rows();
    if (got.length !== 4 || got[0].title !== 'v2.3 · login nuevo' || !got[0].overdue || !/^9 de 11 cerrados \(82 %\) · venció el /.test(got[0].aside)) throw new Error(`los hitos dicen ${JSON.stringify(got)}`);
    if (!got.some((r) => /^sin issues · vence el /.test(r.aside)) || !/· sin fecha$/.test(got[3].aside)) throw new Error(`falta el sin issues o el sin fecha: ${JSON.stringify(got)}`);
    if (got.some((r) => r.href)) throw new Error('la demo, que no es un repo de GitHub, lleva enlaces');
    const ci = (await page.$$eval('#hl-citimes h3, #hl-citimes .hl-row', (els) => els.map((e) => e.innerText.replace(/[\u2068\u2069]/g, '').replace(/\s+/g, ' ').trim()))).join(' | ');
    if (ci !== 'Cuánto tarda el CI en main (mediana de las últimas corridas con éxito) | CI 12 min · antes 8 min | Deploy 3 min · antes 3 min | Lint 39 s') throw new Error(`cuánto tarda el CI (ítem 259) dice «${ci}»`);
    const falla = (await page.$$eval('#hl-cifails h3, #hl-cifails .hl-row', (els) => els.map((e) => e.innerText.replace(/[\u2068\u2069]/g, '').replace(/\s+/g, ' ').trim()))).join(' | ');
    if (falla !== 'Cuánto falla el CI en main (últimas corridas) | CI fallidas: 3 de 11 (27 %) · pasaron al repetirse: 2') throw new Error(`cuánto falla el CI (ítem 277) dice «${falla}»`);
    const falta = (await page.$$eval('#hl-unreleased h3, #hl-unreleased p', (els) => els.map((e) => e.innerText.replace(/[\u2068\u2069]/g, '').trim()))).join(' | ');
    if (!/^Lo que falta publicar \| (\d+ commits? en main desde v1\.4\.0 \(.+\) \| El más antiguo: .+ \| Versión siguiente según los commits: v1\.\d\.\d \(.*(feat|fix): \d|Nada: main no tiene commits nuevos desde v1\.4\.0$)/.test(falta)) throw new Error(`lo que falta publicar (ítems 284 y 319) dice «${falta}»`);
    const downs = (await page.$$eval('#hl-downloads h3, #hl-downloads .hl-row', (els) => els.map((e) => `${e.tagName} ${e.innerText.replace(/[\u2068\u2069]/g, '').replace(/\s+/g, ' ').trim()}`))).join(' | ');
    if (!/^H3 Descargas de los últimos releases 13\.089 \| SPAN v2\.2\.0 descargas: 1\.?284 · archivos: 4 · hace 4 .* · inmutable \| SPAN v2\.1\.1 .* · inmutable \| SPAN v2\.1\.0 descargas: 2\.?175 · archivos: 3 · [^·]+$/.test(downs)) throw new Error(`las descargas de los releases (ítems 281 y 335) dicen «${downs}»`);
    const fijos = await page.textContent('#hl-downloads-immutable').catch(() => '');
    if (fijos !== 'Inmutables: 2 de 3 (GitHub no deja cambiar sus archivos ni su etiqueta)') throw new Error(`cuáles releases son inmutables (ítem 335), en la demo: «${fijos}»`);
    const visitas = (await page.$$eval('#hl-traffic h3, #hl-traffic .hl-line, #hl-traffic h4, #hl-traffic .hl-row', (els) => els.map((e) => [...e.childNodes].map((x) => (x.classList?.contains('sr-only') ? '' : x.textContent)).join(' ').replace(/[\u2068\u2069]/g, '').replace(/\s+/g, ' ').trim()))).join(' | ');
    if (visitas !== 'Visitas y clones, últimos 14 días | Visitas: 1508 · únicas: 389 | Por día: 82 · 75 · 31 · 28 · 90 · 104 · 97 · 88 · 79 · 35 · 30 · 412 · 236 · 121 | Clones: 119 · únicos: 64 | Por día: 9 · 7 · 2 · 0 · 11 · 8 · 12 · 6 · 9 · 1 · 3 · 24 · 17 · 10 | De dónde llegan | github.com Visitas: 502 · únicas: 168 | Google Visitas: 311 · únicas: 122 | news.ycombinator.com Visitas: 287 · únicas: 201 | dev.to Visitas: 44 · únicas: 31') throw new Error(`las visitas y los clones (ítem 288) dicen «${visitas}»`);
    const espera = await page.$eval('#hl-waiting .hl-row', (e) => e.innerText.replace(/[\u2068\u2069]/g, '').replace(/\s+/g, ' ').trim()); // ítem 321
    if (espera !== 'Deploy · Release v1.4.0 main · empezó hace 3 h') throw new Error(`las corridas en espera (ítem 321), en la demo: «${espera}»`);
    const temas = await page.$$eval('#hl-labels h3, #hl-labels .hl-line, #hl-labels .hl-row', (els) => els.map((e) => e.innerText.replace(/[\u2068\u2069]/g, '').replace(/\s+/g, ' ').trim()).join(' | ')); // ítem 332
    if (temas !== 'De qué hablan los issues abiertos | Issues abiertos: 8 | bug 4 · 50 % | good first issue 3 · 38 % | docs 1 · 13 % | Sin etiqueta 2 · 25 %') throw new Error(`las etiquetas de los issues (ítem 332), en la demo: «${temas}»`);
    const cache = await page.$$eval('#hl-cache h3, #hl-cache .hl-line, #hl-cache a', (els) => els.map((e) => e.textContent.replace(/[\u2068\u2069]/g, '').replace(/\s/g, ' ')).join(' | ')); // ítem 328
    if (cache !== 'Caché de Actions | 9,7 GB · Cachés guardadas: 38 | Límite: 10 GB · ocupado: 97 % | Está casi llena: para guardar cachés nuevas, GitHub borra las que llevan más tiempo sin usarse.') throw new Error(`la caché de Actions (ítem 328), en la demo: «${cache}»`);
    const sitio = await page.$$eval('#hl-pages h3, #hl-pages .hl-line, #hl-pages a', (els) => els.map((e) => e.textContent.replace(/[\u2068\u2069]/g, '').replace(/\s/g, ' ')).join(' | ')); // ítem 329
    if (sitio !== 'GitHub Pages | Falló la última publicación: el sitio sigue mostrando la anterior · hace 2 h | GitHub dice: The tag `endif` on line 12 in `_layouts/default.html` was not properly closed.') throw new Error(`el sitio de GitHub Pages (ítem 329), en la demo: «${sitio}»`);
    const primera = await page.$$eval('#hl-replies h3, #hl-replies .hl-line', (els) => els.map((e) => e.textContent.replace(/[\u2068\u2069]/g, '')).join(' | ')); // ítem 322
    if (!/^Primera respuesta a un issue \| La mitad tuvo respuesta en 1 d o menos \| Abiertos por gente de afuera desde el \d+ \S+ \d{4}: 7 · sin respuesta: 2$/.test(primera)) throw new Error(`la primera respuesta a un issue (ítem 322), en la demo: «${primera}»`);
    // los issues con sub-issues (ítem 314): cuántos lleva cerrados, y su lista al abrir la fila, con el foco en ella
    const padre = await page.$eval('#hl-parents [data-subs]', (b) => [b.innerText.replace(/\s+/g, ' ').trim(), b.getAttribute('aria-expanded'), document.querySelectorAll('#hl-parents .hl-subs').length]);
    await page.click('#hl-parents [data-subs]');
    const hijos = await page.evaluate(() => [document.activeElement?.dataset.subs, document.activeElement?.getAttribute('aria-expanded'), ...[...document.querySelectorAll('#hl-parents .hl-subs .hl-row')].map((e) => e.innerText.replace(/\s+/g, ' ').trim())]);
    if (!/^Offline mode #921 · 3 de 4 cerrados \(75 %\)$/.test(padre[0]) || padre[1] !== 'false' || padre[2] || hijos.length !== 6 || hijos[0] !== '921' || hijos[1] !== 'true' || hijos[2] !== 'Sync when the network is back #922' || hijos[3] !== 'Cache the last graph #923 · cerrado') throw new Error(`los sub-issues (ítem 314) de la demo: ${JSON.stringify([padre, hijos])}`);
    const pedidos = await page.$$eval('#hl-wanted .hl-row', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim())); // ítem 315
    if (pedidos.length !== 3 || !/^Offline mode 👍 \+1: 128 · #921 · \S/.test(pedidos[0])) throw new Error(`lo que más pide la gente (ítem 315), en la demo: «${pedidos.join(' | ')}»`);
    const [issuesCsv] = await Promise.all([page.waitForEvent('download', { timeout: T(5000) }), page.click('#hl-issues-csv')]); // ítem 330
    const filasIssues = readFileSync(await issuesCsv.path(), 'utf8').split('\r\n');
    if (!/^graphbranch-demo-issues-.*\.csv$/.test(issuesCsv.suggestedFilename()) || filasIssues.length !== 9 || !filasIssues[0].startsWith('\ufeffnumber,title,author,labels,') || !filasIssues[1].startsWith('921,Offline mode,')) throw new Error(`los issues de la demo en .csv: ${filasIssues.join(' | ')}`);
    await page.click('#hl-parents [data-subs]');
    if (await page.$('#hl-parents .hl-subs')) throw new Error('la fila de los sub-issues no se cierra');
    if (!(await page.$eval('#hl-issues-out', (e) => e.textContent)).startsWith('Issues guardados (')) throw new Error('al rehacerse la salud se pierde qué archivo de issues se guardó');
    const starters = await page.$$eval('#hl-starters .hl-row', (els) => els.map((e) => `${e.tagName} ${e.innerText.replace(/\s+/g, ' ').trim()}`));
    if (starters.length !== 3 || !/^SPAN Document the new filters #940 · hace 3 /.test(starters[0])) throw new Error(`los issues para empezar (ítem 272) de la demo: «${starters.join(' | ')}»`);
    const langs = await page.$$eval('#hl-languages .hl-lang', (els) => els.map((e) => `${e.querySelector('.hl-main').textContent} ${e.querySelector('.hl-aside').textContent.replace(/\s/g, ' ')} ${e.querySelector('.hl-lang-bar > span').style.width}`));
    if (langs.join(' | ') !== 'TypeScript 71,5 % 71.5% | CSS 15,3 % 15.3% | Python 8 % 8% | HTML 3,8 % 3.8% | Shell 1,1 % 1.1% | Dockerfile 0,2 % 0.2% | Otros (2) 0,2 % 0.2%') throw new Error(`los lenguajes (ítem 271) dicen «${langs.join(' | ')}»`);
    const com = (await page.$$eval('#hl-community .hl-line', (els) => els.map((e) => e.textContent))).join(' | ');
    if (com !== 'GitHub lo da por completo al 71 %. | Tiene: README, licencia, guía para contribuir, plantilla de issue | GitHub no encontró: código de conducta y plantilla de pull request' || (await page.$('#hl-community-link'))) throw new Error(`el perfil de comunidad (ítem 262) dice «${com}»`);
    if (await page.$('#hl-cite')) throw new Error('la demo, que no es un repo publicado, ofrece citarlo (ítem 326)');
    if (asked.length) throw new Error(`la demo consultó los hitos: ${JSON.stringify(asked)}`);
    await page.keyboard.press('Escape');
  });
  await step(page, 'sin token, una consulta al abrir la salud (y no otra al volver a abrirla), el vencido primero y cada fila lleva a su hito', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=o/m`);
    await loaded(page);
    await page.waitForSelector('#status:not([data-state=loading])', { timeout: T(20000) });
    await page.waitForTimeout(1500);
    if (asked.length) throw new Error(`se consultaron los hitos sin abrir la salud: ${JSON.stringify(asked)}`);
    await clickMas(page, '#health-btn');
    await page.waitForSelector('#health[open] #hl-milestones .hl-row', { timeout: T(8000) });
    const forks = await page.waitForSelector('#hl-forks-error', { timeout: T(5000) }).then((e) => e.textContent(), () => 'nada');
    if (!/^No se pudieron traer estos datos/.test(forks) || (await page.$('#hl-forks .hl-n'))) throw new Error(`con la consulta de los forks caída la sección dice «${forks}» en vez de avisarlo`);
    const deploys = await page.waitForSelector('#hl-deploys-error', { timeout: T(5000) }).then((e) => e.textContent(), () => 'nada');
    if (!/^No se pudieron traer estos datos/.test(deploys)) throw new Error(`con los despliegues caídos la salud dice «${deploys}»`);
    // traer el PR de un fork (ítem 312): copia el comando y lo deja a la vista
    const deFork = await page.$$eval('#hl-forkprs .hl-row', (els) => els.map((e) => e.innerText.replace(/[\u2068\u2069]/g, '').replace(/\s+/g, ' ').trim()));
    if (deFork.length !== 1 || !/^#41 <img .+> zoe · 3 d$/.test(deFork[0])) throw new Error(`los PRs de un fork dicen «${deFork.join(' | ')}»`);
    const traer = 'git fetch origin pull/41/head && git switch --detach FETCH_HEAD';
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s) => void (window.__copia = s) } }));
    await page.click('#hl-forkprs .hl-row');
    await page.waitForFunction((cmd) => window.__copia === cmd && document.querySelector('#hl-forkprs-out').textContent === `Copiado. ${cmd}`, traer, { timeout: T(3000) });
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }));
    await page.click('#hl-forkprs .hl-row');
    await page.waitForFunction((cmd) => /^No se pudo copiar/.test(document.querySelector('#hl-forkprs-out').textContent) && String(getSelection()) === cmd, traer, { timeout: T(3000) });
    const got = await rows();
    if (JSON.stringify(got.map((r) => [r.title, r.overdue])) !== JSON.stringify([['<img src=x onerror="document.body.dataset.pwned=1">', true], ['Próximo', false], ['Sin fecha', false]])) throw new Error(`el orden o la marca: ${JSON.stringify(got)}`);
    if (got[0].href !== 'https://github.com/o/m/milestone/2' || !/^3 de 4 cerrados \(75 %\)/.test(got[0].aside)) throw new Error(`la fila del vencido: ${JSON.stringify(got[0])}`);
    await page.waitForSelector('#hl-starters .hl-row', { timeout: T(5000) });
    // las fechas en un calendario (ítem 293): los dos con fecha, sin otra consulta
    const [bajada] = await Promise.all([page.waitForEvent('download', { timeout: T(5000) }), page.click('#hl-milestones-ics')]);
    const ics = readFileSync(await bajada.path(), 'utf8');
    const dia = (ms) => new Date(ms).toISOString().slice(0, 10).replaceAll('-', '');
    if (!/^graphbranch-o-m-hitos-.*\.ics$/.test(bajada.suggestedFilename()) || ics.match(/BEGIN:VEVENT/g)?.length !== 2 || !ics.includes(`DTSTART;VALUE=DATE:${dia(now + 9 * 864e5)}`) || !ics.includes('URL:https://github.com/o/m/milestone/3')) throw new Error(`el calendario ${bajada.suggestedFilename()}: ${ics}`);
    if (!/^Hitos guardados \(2\): /.test(await page.$eval('#hl-milestones-out', (e) => e.textContent.replace(/[\u2068\u2069]/g, '')))) throw new Error('no dice qué guardó');
    const starters = await page.$$eval('#hl-starters a.hl-row', (els) => els.map((e) => [e.querySelector('.hl-main').textContent, e.getAttribute('href')]));
    if (starters.length !== 9 || starters[0][1] !== 'https://github.com/o/m/issues/30' || !starters[0][0].startsWith('<img') || starters[8][1] !== 'https://github.com/o/m/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22') throw new Error(`los issues para empezar (ítem 272): ${JSON.stringify(starters)}`);
    await page.waitForSelector('#hl-wanted a.hl-row', { timeout: T(5000) });
    const pedido = await page.$eval('#hl-wanted a.hl-row', (e) => `${e.textContent.replace(/[\u2068\u2069]/g, '')} ${e.getAttribute('href')}`);
    if (!/^<img src=x .*👍 \+1: 1[.\s]?500 · #50 · .* https:\/\/github\.com\/o\/m\/issues\/50$/.test(pedido)) throw new Error(`lo que más pide la gente (ítem 315): «${pedido}»`);
    await page.waitForSelector('#hl-waiting a.hl-row', { timeout: T(5000) });
    const espera = await page.$eval('#hl-waiting', (e) => `${e.querySelector('h3').textContent} | ${e.querySelector('a').textContent.replace(/[\u2068\u2069]/g, '')} ${e.querySelector('a').getAttribute('href')}`);
    if (!/^Corridas que esperan permiso para desplegar 1 \| Deploy · <img src=x .*main · .* https:\/\/github\.com\/o\/m\/actions\/runs\/77$/.test(espera)) throw new Error(`las corridas en espera (ítem 321): «${espera}»`);
    await page.waitForSelector('#hl-parents [data-subs="42"]', { timeout: T(5000) });
    await page.click('#hl-parents [data-subs="42"]');
    await page.waitForSelector('#hl-parents .hl-subs a.hl-row', { timeout: T(5000) });
    const partes = await page.$$eval('#hl-parents [data-subs], #hl-parents .hl-subs a.hl-row', (els) => els.map((e) => [e.querySelector('.hl-main').textContent, e.getAttribute('href'), document.activeElement === e]));
    if (partes.length !== 4 || !partes[0][0].startsWith('<img') || !partes[0][2] || partes[1][1] !== 'https://github.com/o/b/issues/7' || partes[2][0] !== 'Parte <b>lista</b>' || partes[2][1] !== 'https://github.com/o/m/issues/44' || partes[3][1] !== 'https://github.com/o/m/issues/42') throw new Error(`los sub-issues de un repo de GitHub (ítem 314): ${JSON.stringify(partes)}`);
    // abrir esa fila rehízo el panel entero: lo que dijo el botón del calendario sigue ahí, y también lo que diga un resumen
    if (!/^Hitos guardados/.test(await page.textContent('#hl-milestones-out'))) throw new Error('al rehacerse el panel se perdió qué archivo se guardó');
    await page.click('#notes-copy'); // sin portapapeles, como quedó arriba: no se calla
    await page.waitForFunction(() => /^No se pudo copiar/.test(document.querySelector('#notes-out').textContent), null, { timeout: T(3000) });
    const [md] = await Promise.all([page.waitForEvent('download', { timeout: T(5000) }), page.click('#notes-save')]);
    if (!(await page.textContent('#notes-out')).endsWith(md.suggestedFilename())) throw new Error('guardar las notas no dice con qué nombre');
    // y con el panel rehecho, el botón nuevo escribe en la línea que se ve
    await page.click('#hl-parents [data-subs="42"]');
    if (!(await page.textContent('#notes-out')).endsWith(md.suggestedFilename())) throw new Error('al rehacerse el panel se perdió con qué nombre se guardaron las notas');
    await page.click('#notes-copy');
    await page.waitForFunction(() => /^No se pudo copiar/.test(document.querySelector('#notes-out').textContent), null, { timeout: T(3000) }).catch(() => {
      throw new Error('tras rehacerse el panel, copiar las notas no dice nada');
    });
    await page.click('#hl-parents [data-subs="42"]');
    await page.waitForSelector('#hl-downloads .hl-row', { timeout: T(5000) });
    const down = await page.$eval('#hl-downloads a.hl-row', (e) => `${e.querySelector('.hl-main').textContent} ${e.getAttribute('href')} ${e.querySelector('.hl-aside').textContent.replace(/[\u2068\u2069]/g, '')}`);
    if (!down.startsWith('<img src=x> https://github.com/o/m/releases/tag/%3Cimg%20src%3Dx%3E descargas: 12 · archivos: 2 · ') || !down.endsWith(' · inmutable')) throw new Error(`las descargas de un repo de GitHub: «${down}»`);
    const fijo = await page.textContent('#hl-downloads-immutable').catch(() => '');
    if (fijo !== 'Inmutables: 1 de 1 (GitHub no deja cambiar sus archivos ni su etiqueta)') throw new Error(`un release inmutable de un repo de GitHub (ítem 335): «${fijo}»`);
    await page.waitForSelector('#hl-languages .hl-lang', { timeout: T(5000) });
    const langs = await page.$$eval('#hl-languages .hl-lang', (els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
    if (langs.join(' | ') !== 'JavaScript 90 % | <b>CSS</b> 10 %') throw new Error(`los lenguajes de un repo de GitHub: «${langs.join(' | ')}»`);
    await page.waitForSelector('#hl-community .hl-line', { timeout: T(5000) }); // el perfil de comunidad (ítem 262)
    const com = await page.$eval('#hl-community', (e) => ({ texto: [...e.querySelectorAll('.hl-line')].map((x) => x.textContent).join(' | '), href: e.querySelector('a')?.getAttribute('href') }));
    if (!/28 %\. \| Tiene: README \| GitHub no encontró: licencia, /.test(com.texto) || com.href !== 'https://github.com/o/m/community') throw new Error(`el perfil de comunidad: ${JSON.stringify(com)}`);
    if (asked.length !== 1 || asked[0] !== '/repos/o/m/milestones?state=open&sort=due_on&direction=asc&per_page=100') throw new Error(`consultas: ${JSON.stringify(asked)}`);
    const html = await page.$eval('#health', (e) => e.innerHTML);
    if (/descripcion-secreta|evil\.example|<img/.test(html)) throw new Error('la descripción o el enlace de la API entraron a la página');
    if (await page.evaluate(() => document.body.dataset.pwned)) throw new Error('un título corrió código');
    await page.keyboard.press('Escape');
    despliegues = { body: JSON.stringify([{ id: 1, sha: 'a'.repeat(40), ref: 'main', environment: 'producción' }]) };
    await clickMas(page, '#health-btn');
    await page.waitForSelector('#health[open] #hl-milestones .hl-row', { timeout: T(5000) });
    await page.waitForSelector('#hl-deploys .hl-row', { timeout: T(5000) }).catch(() => {
      throw new Error('al volver a abrir la salud no pidió otra vez los despliegues que habían fallado');
    });
    await page.waitForFunction(() => /falló/.test(document.querySelector('#hl-deploys')?.textContent), null, { timeout: T(5000) }).catch(() => {
      throw new Error('los despliegues que llegaron al reintentar no dicen cómo terminaron');
    });
    const temas = await page.$$eval('#hl-labels a', (els) => els.map((e) => `${e.querySelector('.hl-main').textContent} ${decodeURIComponent(e.getAttribute('href'))}`).join(' | '));
    if (temas !== '<b>raro</b> https://github.com/o/m/issues?q=is:issue is:open label:"<b>raro</b>" | área: ui https://github.com/o/m/issues?q=is:issue is:open label:"área: ui" | Sin etiqueta https://github.com/o/m/issues?q=is:issue is:open no:label') throw new Error(`las etiquetas de los issues (ítem 332): «${temas}»`);
    const cache = await page.$eval('#hl-cache', (e) => `${[...e.querySelectorAll('.hl-line')].map((x) => x.textContent.replace(/[\u2068\u2069]/g, '').replace(/\s/g, ' ')).join(' | ')} ${e.querySelector('a').getAttribute('href')}`);
    if (cache !== '3 MB · Cachés guardadas: 2 https://github.com/o/m/actions/caches') throw new Error(`la caché de Actions (ítem 328), sin token: «${cache}»`);
    await page.waitForSelector('#hl-pages a', { timeout: T(5000) }); // el sitio de GitHub Pages (ítem 329), con el error que escribió quien rompió el sitio
    const sitio = await page.$eval('#hl-pages', (e) => [...e.querySelectorAll('.hl-line, a')].map((x) => `${x.textContent.replace(/[\u2068\u2069]/g, '').replace(/\s/g, ' ')}${x.href ? ` ${x.getAttribute('href')}` : ''}`).join(' | '));
    if (sitio !== 'Falló la última publicación: el sitio sigue mostrando la anterior · hace 3 h | GitHub dice: Falta <img src=x onerror="document.body.dataset.pwned=1"> en _config.yml | Abrir el sitio https://o.github.io/m/ | Ver las publicaciones en GitHub https://github.com/o/m/deployments/github-pages') throw new Error(`el sitio de GitHub Pages (ítem 329), sin token: «${sitio}»`);
    await page.waitForTimeout(500);
    if (asked.length !== 1) throw new Error(`al volver a abrir la salud se consultó otra vez: ${asked.length}`);
    await page.keyboard.press('Escape');
  });
  await step(page, 'a 320 px y en árabe, los hitos no desbordan el panel y van de derecha a izquierda', async () => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`${base}/index.html?lang=ar&repo=o/m&health=1`);
    await loaded(page);
    await page.waitForSelector('#health[open] #hl-milestones .hl-row', { timeout: T(10000) });
    const m = await page.evaluate(() => {
      const w = document.querySelector('#health .tr-wrap');
      const a = document.querySelector('#hl-milestones .hl-row').getBoundingClientRect();
      return { sw: w.scrollWidth, cw: w.clientWidth, dir: getComputedStyle(document.querySelector('#hl-milestones')).direction, row: [Math.round(a.width), Math.round(a.height)] };
    });
    if (m.sw > m.cw) throw new Error(`los hitos desbordan el panel: scrollWidth ${m.sw} > clientWidth ${m.cw}`);
    if (m.dir !== 'rtl') throw new Error(`los hitos no van de derecha a izquierda en árabe: ${m.dir}`);
    // los selectores y las casillas de la salud (la casilla se marca con toda su fila) también se tocan con el dedo
    const chicos = await page.$$eval('#health .sr-row select, #health .hl-switch', (els) => els.map((e) => [e.id || e.textContent.trim(), Math.round(e.getBoundingClientRect().height)]).filter(([, h]) => h > 0 && h < 24));
    if (chicos.length) throw new Error(`controles de la salud chicos para el dedo: ${JSON.stringify(chicos)}`);
    if (m.row[0] < 24 || m.row[1] < 24) throw new Error(`la fila es chica para pulsarla: ${m.row.join('×')} px`);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.keyboard.press('Escape');
  });
  await step(page, 'cómo citar el repo: lee su CITATION.cff solo al pedirlo, y sin él la cita sale del nombre y la dirección (ítem 326)', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=o/m&health=1`);
    await loaded(page);
    await page.waitForSelector('#hl-cite-go', { timeout: T(5000) });
    await page.waitForSelector('#hl-milestones .hl-row', { timeout: T(5000) });
    if (citas.length) throw new Error('pidió el archivo sin que nadie lo pidiera');
    await page.focus('#hl-cite-go');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#hl-cite-out')?.textContent.trim() && !/…$/.test(document.querySelector('#hl-cite-out').textContent), null, { timeout: T(5000) }).catch(() => {
      throw new Error('un CITATION.cff que no se puede pedir no dice por qué');
    });
    if ((await page.evaluate(() => document.activeElement?.id)) !== 'hl-cite-go') throw new Error('tras el fallo el foco no vuelve al botón');
    cita = { body: JSON.stringify({ type: 'file', encoding: 'base64', size: 90, sha: 'a', content: Buffer.from('cff-version: 1.2.0\ntitle: "<img src=x onerror=1> Ñandú"\nauthors:\n  - family-names: Pérez\n    given-names: Ana\ndate-released: 2025-03-02\n').toString('base64') }) };
    await page.keyboard.press('Enter');
    await page.waitForSelector('#cite-md', { timeout: T(5000) });
    const propia = await page.evaluate(() => [document.activeElement?.id, document.querySelector('#hl-cite-from').textContent, document.querySelector('#cite-md').textContent]);
    if (propia[0] !== 'cite-md' || propia[1] !== 'Sale del CITATION.cff del repositorio.' || !/^@software\{Perez_img_srcx_onerror1_2025,\n {2}author = \{Pérez, Ana\},\n {2}title = \{\{<img src=x onerror=1> Ñandú\}\},/.test(propia[2])) throw new Error(`la cita del archivo: ${JSON.stringify(propia)}`);
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (x) => (window.copiado = x) } }));
    await page.click('#cite-copy');
    await page.waitForFunction(() => document.querySelector('#cite-out').textContent.trim() && window.copiado === document.querySelector('#cite-md').textContent, null, { timeout: T(5000) });
    if (citas.length !== 2 || citas[1] !== '/repos/o/m/contents/CITATION.cff?ref=main') throw new Error(`las consultas de la cita: ${JSON.stringify(citas)}`);
    // sin archivo, en árabe y a 320 px: la cita genérica, de izquierda a derecha y sin ensanchar el panel
    cita = { body: '[]' }; // una carpeta con ese nombre: como si no estuviera (un 404 ensucia la consola)
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`${base}/index.html?lang=ar&repo=o/m&health=1`);
    await loaded(page);
    await page.waitForSelector('#hl-cite-go', { timeout: T(5000) });
    await page.click('#hl-cite-go');
    await page.waitForSelector('#cite-md', { timeout: T(5000) });
    const generica = await page.evaluate(() => {
      const w = document.querySelector('#health .tr-wrap');
      const pre = document.querySelector('#cite-md');
      return [pre.textContent, getComputedStyle(pre).direction, w.scrollWidth <= w.clientWidth];
    });
    if (!/^@software\{o_m,\n {2}author = \{\{o\}\},\n {2}title = \{\{m\}\},\n {2}url = \{https:\/\/github\.com\/o\/m\},\n {2}urldate = \{\d{4}-\d\d-\d\d\}\n\}\n$/.test(generica[0]) || generica[1] !== 'ltr' || !generica[2]) throw new Error(`la cita sin archivo: ${JSON.stringify(generica)}`);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.keyboard.press('Escape');
  });
  await step(page, 'de qué depende el proyecto: pide el informe de dependencias solo al pedirlo y dice cuántas son y con qué licencias (ítem 338)', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=o/m&health=1`);
    await loaded(page);
    await page.waitForSelector('#hl-deps-go', { timeout: T(5000) });
    await page.waitForSelector('#hl-milestones .hl-row', { timeout: T(5000) });
    if (informes.length) throw new Error('pidió el informe sin que nadie lo pidiera');
    await page.focus('#hl-deps-go');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#hl-deps-out')?.textContent.trim() && !/…$/.test(document.querySelector('#hl-deps-out').textContent), null, { timeout: T(5000) }).catch(() => {
      throw new Error('un informe que no se entiende no lo dice');
    });
    const fallo = await page.evaluate(() => [document.activeElement?.id, document.querySelector('#hl-deps-out').textContent]);
    if (fallo.join(' | ') !== 'hl-deps-go | No se pudo leer el informe de dependencias.') throw new Error(`tras el fallo: ${fallo.join(' | ')}`);
    const pkg = (name, lic, purl) => ({ name, SPDXID: `SPDXRef-${name}`, licenseConcluded: lic, externalRefs: [{ referenceType: 'purl', referenceLocator: purl }] });
    informe = { body: JSON.stringify({ sbom: { packages: [pkg('m', 'MIT', 'pkg:github/o/m@main'), pkg('a', 'MIT', 'pkg:npm/a@1'), pkg('b', 'MIT', 'pkg:npm/b@1'), pkg('c', '<img src=x onerror="document.body.dataset.pwned=1">', 'pkg:pypi/c@1'), pkg('d', 'NOASSERTION', 'pkg:githubactions/actions/checkout@4')], relationships: [{ spdxElementId: 'SPDXRef-DOCUMENT', relatedSpdxElement: 'SPDXRef-m', relationshipType: 'DESCRIBES' }] } }) };
    await page.keyboard.press('Enter');
    await page.waitForSelector('#hl-deps-count', { timeout: T(5000) });
    const dice = await page.evaluate(() => [document.activeElement?.id, ...[...document.querySelectorAll('#hl-deps .hl-line, #hl-deps a')].map((e) => `${e.textContent.replace(/[\u2068\u2069]/g, '').replace(/\s/g, ' ')}${e.href ? ` ${e.getAttribute('href')}` : ''}`), document.body.dataset.pwned || '']);
    const quiere = ['hl-deps-count', 'Dependencias: 4', 'Por ecosistema: npm 2, githubactions 1, pypi 1', 'Por licencia: MIT 2 y <img src=x onerror="document.body.dataset.pwned=1"> 1', 'Sin licencia conocida: 1', 'Ver las dependencias en GitHub https://github.com/o/m/network/dependencies', ''];
    if (JSON.stringify(dice) !== JSON.stringify(quiere)) throw new Error(`el informe dice ${JSON.stringify(dice)}`);
    if (informes.length !== 2 || informes[1] !== '/repos/o/m/dependency-graph/sbom') throw new Error(`las consultas del informe: ${JSON.stringify(informes)}`);
    await page.keyboard.press('Escape');
    // la demo lo muestra sin consultar nada, y sin enlace (sin las pestañas guardadas, que volverían a abrir o/m)
    await page.evaluate(() => localStorage.clear());
    await page.goto(`${base}/index.html?lang=es&health=1`);
    await loaded(page);
    await page.waitForSelector('#hl-deps-go', { timeout: T(5000) });
    await page.click('#hl-deps-go');
    const demo = await page.waitForFunction(() => document.querySelector('#hl-deps-other') && [document.querySelector('#hl-deps-count').textContent, document.querySelector('#hl-deps-other').textContent, !!document.querySelector('#hl-deps a')], null, { timeout: T(5000) }).then((h) => h.jsonValue()).catch(async () => {
      throw new Error(`la demo no muestra el informe: ${await page.$eval('#hl-deps', (e) => e.textContent).catch(() => 'sin sección')}`);
    });
    if (demo.join(' | ') !== 'Dependencias: 186 | Con otras licencias: 2 | false') throw new Error(`la demo dice ${demo.join(' | ')}`);
    if (informes.length !== 2) throw new Error('la demo consultó el informe');
    await page.keyboard.press('Escape');
  });
  await step(page, 'un fork dice cuánto va por delante y por detrás de su original, y lleva a lo que le falta (ítem 318)', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=o/copia&health=1`);
    await loaded(page);
    await page.waitForSelector('#hl-origin a.hl-row', { timeout: T(5000) });
    const origen = await page.$eval('#hl-origin', (e) => `${e.querySelector('.hl-line').textContent.replace(/[\u2068\u2069]/g, '')} ${e.querySelector('a').getAttribute('href')}`);
    if (origen !== 'Frente a original/m:main: 4 por delante · 7 por detrás https://github.com/o/copia/compare/main...original%3Amain') throw new Error(`el fork frente a su original (ítem 318): «${origen}»`);
    await page.keyboard.press('Escape');
  });
  await step(page, 'un repo sin issues (410) no muestra la sección ni vuelve a preguntar', async () => {
    const before = asked.length;
    await page.goto(`${base}/index.html?lang=es&repo=o/n&health=1`);
    await loaded(page);
    await page.waitForSelector('#health[open]', { timeout: T(10000) });
    await page.waitForTimeout(1500);
    if (asked.length !== before + 1) throw new Error(`consultas: ${JSON.stringify(asked.slice(before))}`);
    if (await page.$('#hl-milestones')) throw new Error('sin hitos salió la sección');
    await page.keyboard.press('Escape');
    await clickMas(page, '#health-btn');
    await page.waitForTimeout(800);
    if (asked.length !== before + 1) throw new Error(`volvió a preguntar: ${JSON.stringify(asked.slice(before))}`);
  }, { allow: /410/ });
  await step(page, 'sin token y con poca cuota, la salud no la gasta: dice cuántas consultas quedan y pide lo que falta con un botón (iteración 431)', async () => {
    const before = asked.length;
    gh.left(24);
    try {
      await page.goto(`${base}/index.html?lang=es&repo=o/m&health=1`);
      await loaded(page);
      await page.waitForSelector('#health[open] #hl-tight', { timeout: T(10000) }).catch(() => {
        throw new Error('la salud no dice que queda poca cuota');
      });
      await page.waitForTimeout(800);
      if (asked.length !== before || (await page.$('#hl-milestones'))) throw new Error(`pidió los hitos con poca cuota: ${JSON.stringify(asked.slice(before))}`);
      const dice = (await page.textContent('#hl-tight p')).replace(/[\u2068\u2069]/g, '');
      if (!dice.startsWith('Consultas a GitHub que quedan esta hora, sin token: 24.')) throw new Error('dice ' + dice);
      await page.click('#hl-tight-go');
      await page.waitForSelector('#hl-milestones .hl-row', { timeout: T(5000) }).catch(() => {
        throw new Error('el botón no trajo los hitos');
      });
      if ((await page.$('#hl-tight')) || asked.length !== before + 1) throw new Error(`después del botón: ${asked.length - before} consultas de hitos, y el aviso ${(await page.$('#hl-tight')) ? 'sigue' : 'se fue'}`);
      if (!(await page.evaluate(() => document.querySelector('#health').contains(document.activeElement)))) throw new Error('el foco salió del panel');
      // sin pulsar nada, cuando la cuota se renueva se pide solo
      gh.left(24, 15);
      await page.goto(`${base}/index.html?lang=es&repo=o/m&health=1`);
      await loaded(page);
      await page.waitForSelector('#health[open] #hl-tight', { timeout: T(10000) });
      await page.waitForSelector('#hl-milestones .hl-row', { timeout: T(30000) }).catch(() => {
        throw new Error('con la cuota renovada y el panel abierto, no pidió lo que faltaba');
      });
      if (await page.$('#hl-tight')) throw new Error('la cuota se renovó y el aviso sigue');
    } finally {
      gh.left(4900);
    }
  });
  await step(page, 'un sitio de GitHub Pages que publica un workflow: si su última corrida falló, y el enlace a su registro (ítem 376)', async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${base}/index.html?lang=es&repo=o/w&health=1`);
    await loaded(page);
    await page.waitForSelector('#health[open] #hl-pages #hl-pages-run', { timeout: T(10000) }).catch(() => {
      throw new Error('la salud de un sitio que publica con un workflow no da su última corrida');
    });
    const sitio = await page.$eval('#hl-pages', (e) => [...e.querySelectorAll('.hl-line, a')].map((x) => `${x.textContent.replace(/[\u2068\u2069]/g, '').replace(/\s/g, ' ')}${x.href ? ` ${x.getAttribute('href')}` : ''}`).join(' | '));
    if (sitio !== 'Falló la última corrida de «Deploy <img src=x onerror="document.body.dataset.pwned=1">»: el sitio sigue mostrando la anterior · hace 2 h | Abrir el sitio https://o.github.io/w/ | Ver el registro de la corrida https://github.com/o/w/actions/runs/901 | Ver las publicaciones en GitHub https://github.com/o/w/deployments/github-pages') throw new Error(`el sitio que publica un workflow (ítem 376): «${sitio}»`);
    if (/evil\.example|<img/.test(await page.$eval('#hl-pages', (e) => e.innerHTML)) || (await page.evaluate(() => document.body.dataset.pwned))) throw new Error('el nombre o el enlace de la corrida entraron a la página');
    await page.keyboard.press('Escape');
  }, { allow: /410/ }); // los hitos de o/w: sin issues
  await page.context().close();
}

if (seccion('Ramas ya fusionadas en la salud'))
{
  // ítem 302: las ramas que ya entraron en la rama por defecto y el comando que las borra, sin borrar nada desde la app
  const gh = fakeGitHub();
  const r = gh.repo('o/z');
  const sha = (c) => c.repeat(40);
  const tip = r.branches.get('main');
  const add = (id, message, ...parents) => r.commits.set(id, { sha: id, parents: parents.map((x) => ({ sha: x })), commit: { message, author: { name: 'Ana', date: new Date().toISOString() }, committer: { date: new Date().toISOString() } }, html_url: `https://github.com/o/z/commit/${id}`, author: null });
  add(sha('a'), 'la función', tip);
  add(sha('c'), "Merge branch 'feature/login'", tip, sha('a'));
  add(sha('e'), 'a medias', sha('c'));
  for (const [name, at] of [['main', sha('c')], ['feature/login', sha('a')], ["raro';id;'", sha('a')], ['en-curso', sha('e')], ['develop', sha('a')]]) r.branches.set(name, at);
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await page.unroute('https://api.github.com/**');
  // cada historia tarda más que el plazo del primer ciclo: el panel se abre con una rama y las demás llegan cuando todo lo que pidió ya respondió
  await page.route('https://api.github.com/**', async (x) => {
    if (/\/commits\?/.test(x.request().url())) await new Promise((r) => setTimeout(r, 1600));
    return gh.handle(x);
  });
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (x) => void (window.__copiado = x) } }));
  await step(page, 'la salud dice qué ramas ya entraron en main y copia el comando que las borra, sin escribir en el repo', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=o/z&health=1`);
    await loaded(page);
    await page.waitForSelector('#health[open] #hl-merged .hl-row', { timeout: T(10000) }).catch(() => {
      throw new Error('la salud no muestra las ramas ya fusionadas');
    });
    const filas = await page.$$eval('#hl-merged .hl-main', (els) => els.map((e) => e.textContent));
    if (filas.join(' | ') !== "feature/login | raro';id;'") throw new Error(`las ramas fusionadas son «${filas.join(' | ')}»`);
    const texto = (await page.$eval('#hl-merged', (e) => e.innerText)).replace(/[\u2068\u2069]/g, '');
    if (!/^Ramas ya fusionadas en main que siguen en el remoto/.test(texto) || !/Fuera del comando, por su nombre o porque no caben: 1$/.test(texto.trim())) throw new Error(`la sección dice «${texto}»`);
    await page.click('#cleanup-copy');
    await page.waitForFunction(() => document.querySelector('#cleanup-out').textContent === 'Copiado.', null, { timeout: T(3000) });
    const cmd = await page.evaluate(() => window.__copiado);
    if (cmd !== `git push origin --force-with-lease=refs/heads/feature/login:${sha('a')} :refs/heads/feature/login`) throw new Error(`se copió «${cmd}»`);
    if (gh.writes.length) throw new Error(`se escribió en el repo: ${gh.writes.join(', ')}`);
  });
  await step(page, 'con la salud abierta, un push que fusiona otra rama la pone al día sin mover el foco', async () => {
    await page.focus('#hl-merged .hl-row, #cleanup-copy');
    const antes = await page.evaluate(() => document.activeElement.id || document.activeElement.dataset.key);
    add(sha('f'), "Merge branch 'en-curso'", sha('c'), sha('e'));
    r.branches.set('main', sha('f'));
    await page.evaluate(() => document.querySelector('#refresh-btn').click()); // el ciclo que sigue, sin esperar el minuto
    await page.waitForFunction(() => [...document.querySelectorAll('#hl-merged .hl-main')].some((e) => e.textContent === 'en-curso'), null, { timeout: T(20000) }).catch(async () => {
      throw new Error(`la salud abierta sigue diciendo «${(await page.$$eval('#hl-merged .hl-main', (els) => els.map((e) => e.textContent))).join(' | ')}»`);
    });
    const despues = await page.evaluate(() => document.activeElement.id || document.activeElement.dataset.key);
    if (despues !== antes) throw new Error(`el foco pasó de «${antes}» a «${despues}»`);
  });
  await step(page, 'lo que llega con la salud abierta no mueve lo que se está leyendo ni cierra una lista desplegada', async () => {
    const nueva = async (name) => {
      r.branches.set(name, sha('a'));
      await page.evaluate(() => document.querySelector('#refresh-btn').click());
    };
    await page.focus('#hl-merged .hl-row');
    const abajo = await page.evaluate(() => {
      window.__panel = [document.querySelector('#health'), ...document.querySelectorAll('#health *')].find((e) => e.scrollHeight > e.clientHeight + 200 && /auto|scroll/.test(getComputedStyle(e).overflowY));
      if (!window.__panel) return 0;
      window.__panel.scrollTop = 1e6;
      return window.__panel.scrollTop;
    });
    if (!abajo) throw new Error('la salud no se desplaza: el paso no prueba nada');
    await nueva('nueva-uno');
    await page.waitForFunction(() => [...document.querySelectorAll('#cmp-a option')].some((o) => o.value === 'nueva-uno'), null, { timeout: T(20000) });
    const queda = await page.evaluate(() => window.__panel.scrollTop);
    if (Math.abs(queda - abajo) > 60) throw new Error(`el panel saltó de ${abajo} a ${queda}`);
    await page.click('#cmp-a');
    if (!(await page.evaluate(() => document.querySelector('#cmp-a').matches(':open')))) throw new Error('la lista no se abrió: el paso no prueba nada');
    await page.evaluate(() => (window.__lista = document.querySelector('#cmp-a')));
    await nueva('nueva-dos');
    await page.waitForTimeout(4000);
    if (!(await page.evaluate(() => window.__lista.isConnected && window.__lista.matches(':open')))) throw new Error('la lista desplegada se cerró sola');
    await page.keyboard.press('Escape');
    await page.focus('#health-close');
    await page.evaluate(() => document.querySelector('#refresh-btn').click());
    await page.waitForFunction(() => [...document.querySelectorAll('#cmp-a option')].some((o) => o.value === 'nueva-dos'), null, { timeout: T(20000) });
  });
  await step(page, 'a 320 px y en árabe, el comando no desborda el panel y se lee de izquierda a derecha', async () => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`${base}/index.html?lang=ar&repo=o/z&health=1`);
    await loaded(page);
    await page.waitForSelector('#health[open] #cleanup-md', { timeout: T(10000) });
    const m = await page.evaluate(() => ({ sw: document.querySelector('#health .tr-wrap').scrollWidth, cw: document.querySelector('#health .tr-wrap').clientWidth, dir: getComputedStyle(document.querySelector('#cleanup-md')).direction }));
    if (m.sw > m.cw) throw new Error(`el comando desborda el panel: ${m.sw} > ${m.cw}`);
    if (m.dir !== 'ltr') throw new Error('el comando va de derecha a izquierda');
  });
  await page.context().close();
}

if (seccion('Discusiones sin respuesta en la salud'))
{
  // ítem 238: con token, al abrir la salud, una consulta GraphQL de las discusiones sin respuesta y las 5 más viejas
  const gh = fakeGitHub();
  gh.repo('o/q'); // con discusiones sin respuesta
  gh.repo('o/s'); // sin discusiones activadas
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  const asked = [];
  const now = Date.now();
  const disc = (n, title, days, category = 'Q&A', extra = {}) => ({ number: n, title, createdAt: new Date(now - days * 864e5).toISOString(), closed: false, isAnswered: false, category: { name: category, isAnswerable: true }, body: 'texto-secreto', ...extra });
  await page.unroute('https://api.github.com/**');
  await page.route('https://api.github.com/**', (r) => {
    const u = new URL(r.request().url());
    const { query = '', variables = {} } = u.pathname === '/graphql' && r.request().method() === 'POST' ? JSON.parse(r.request().postData() || '{}') : {};
    if (!/discussions\(/.test(query)) return gh.handle(r);
    asked.push({ repo: `${variables.owner}/${variables.name}`, auth: r.request().headers().authorization || '' });
    const repository =
      variables.name === 'q'
        ? {
            hasDiscussionsEnabled: true,
            discussions: {
              pageInfo: { hasNextPage: false },
              nodes: [
                disc(3, '<img src=x onerror="document.body.dataset.pwned=1">', 50),
                disc(5, 'Anuncio de la versión', 40, 'Anuncios', { category: { name: 'Anuncios', isAnswerable: false } }),
                disc(6, '¿Cómo se configura el proxy?', 30, 'Ayuda'),
                disc(7, 'Ya respondida', 20, 'Q&A', { isAnswered: true }),
                ...[8, 9, 10, 11, 12].map((n, i) => disc(n, `Pregunta ${n}`, 10 - i)),
              ],
            },
          }
        : { hasDiscussionsEnabled: false, discussions: { pageInfo: { hasNextPage: false }, nodes: [] } };
    return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type' }, body: JSON.stringify({ data: { repository } }) });
  });
  const rows = () => page.$$eval('#hl-discussions .hl-row', (els) => els.map((e) => ({ title: e.querySelector('.hl-main').textContent, aside: (e.querySelector('.hl-aside')?.textContent || '').replace(/[\u2068\u2069]/g, ''), href: e.getAttribute('href') })));
  const text = (sel) => page.$eval(sel, (e) => e.textContent).catch(() => null);
  await step(page, 'la demo muestra sus discusiones sin respuesta, las más viejas primero, sin consultarlas ni enlace', async () => {
    await page.goto(`${base}/index.html?lang=es&health=1`);
    await loaded(page);
    await page.waitForSelector('#health[open] #hl-discussions .hl-row', { timeout: T(5000) }).catch(() => {
      throw new Error('la salud de la demo no muestra las discusiones');
    });
    const got = await rows();
    if (got.length !== 5 || got[0].title !== '¿Cómo se usa órbita detrás de un proxy?' || !/^Q&A · /.test(got[0].aside)) throw new Error(`las discusiones dicen ${JSON.stringify(got)}`);
    if ((await text('#hl-discussions h3')) !== 'Discusiones sin respuesta 7' || (await text('#hl-discussions-oldest')) !== 'Aquí van las 5 más viejas.') throw new Error(`el encabezado o la nota: ${await text('#hl-discussions')}`);
    if (got.some((r) => r.href)) throw new Error('la demo, que no es un repo de GitHub, lleva enlaces');
    if (asked.length) throw new Error(`la demo consultó las discusiones: ${JSON.stringify(asked)}`);
    await page.keyboard.press('Escape');
  });
  await step(page, 'sin token no consulta y dice cómo verlas', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=o/q&health=1`);
    await loaded(page);
    const hint = await page.waitForSelector('#health[open] #hl-discussions-notoken', { timeout: T(10000) });
    if (!/^Con un token, aquí se cuentan las discusiones de GitHub/.test(await hint.textContent())) throw new Error(`sin token dice ${await hint.textContent()}`);
    await page.waitForTimeout(500);
    if (asked.length) throw new Error(`sin token se consultaron las discusiones: ${JSON.stringify(asked)}`);
    await page.keyboard.press('Escape');
  });
  await step(page, 'con token, una consulta al abrir la salud (y no otra al volver a abrirla), las de preguntas sin respuesta, la más vieja primero, con su enlace', async () => {
    await page.evaluate(() => localStorage.setItem('graphbranch:token', JSON.stringify('ghp_discusiones0123')));
    await page.goto(`${base}/index.html?lang=es&repo=o/q`);
    await loaded(page);
    await page.waitForSelector('#status:not([data-state=loading])', { timeout: T(20000) });
    await page.waitForTimeout(1500);
    if (asked.length) throw new Error(`se consultaron las discusiones sin abrir la salud: ${JSON.stringify(asked)}`);
    await clickMas(page, '#health-btn');
    await page.waitForSelector('#health[open] #hl-discussions .hl-row', { timeout: T(8000) });
    const got = await rows();
    if (JSON.stringify(got.map((r) => r.title)) !== JSON.stringify(['<img src=x onerror="document.body.dataset.pwned=1">', '¿Cómo se configura el proxy?', 'Pregunta 8', 'Pregunta 9', 'Pregunta 10'])) throw new Error(`el orden o el filtro: ${JSON.stringify(got)}`);
    if (got[0].href !== 'https://github.com/o/q/discussions/3' || !/^Q&A · \S/.test(got[0].aside) || !/^Ayuda · /.test(got[1].aside)) throw new Error(`la primera fila: ${JSON.stringify(got.slice(0, 2))}`);
    if ((await text('#hl-discussions h3')) !== 'Discusiones sin respuesta 7') throw new Error(`el encabezado: ${await text('#hl-discussions h3')}`);
    if (asked.length !== 1 || asked[0].repo !== 'o/q' || asked[0].auth !== 'Bearer ghp_discusiones0123') throw new Error(`consultas: ${JSON.stringify(asked)}`);
    const html = await page.$eval('#health', (e) => e.innerHTML);
    if (/texto-secreto|Anuncio de la versión|Ya respondida|<img/.test(html)) throw new Error('el texto, un anuncio o una respondida entraron a la página');
    if (await page.evaluate(() => document.body.dataset.pwned)) throw new Error('un título corrió código');
    await page.keyboard.press('Escape');
    await clickMas(page, '#health-btn');
    await page.waitForSelector('#health[open] #hl-discussions .hl-row', { timeout: T(5000) });
    await page.waitForTimeout(500);
    if (asked.length !== 1) throw new Error(`al volver a abrir la salud se consultó otra vez: ${asked.length}`);
    await page.keyboard.press('Escape');
  }, { allow: /404/ }); // el GitHub simulado no tiene el GraphQL del ciclo ni Dependabot: la fuente sigue por REST
  await step(page, 'a 320 px y en árabe, las discusiones no desbordan el panel y van de derecha a izquierda', async () => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`${base}/index.html?lang=ar&repo=o/q&health=1`);
    await loaded(page);
    await page.waitForSelector('#health[open] #hl-discussions .hl-row', { timeout: T(10000) });
    const m = await page.evaluate(() => {
      const w = document.querySelector('#health .tr-wrap');
      const a = document.querySelector('#hl-discussions .hl-row').getBoundingClientRect();
      return { sw: w.scrollWidth, cw: w.clientWidth, dir: getComputedStyle(document.querySelector('#hl-discussions')).direction, row: [Math.round(a.width), Math.round(a.height)] };
    });
    if (m.sw > m.cw) throw new Error(`las discusiones desbordan el panel: scrollWidth ${m.sw} > clientWidth ${m.cw}`);
    if (m.dir !== 'rtl') throw new Error(`las discusiones no van de derecha a izquierda en árabe: ${m.dir}`);
    if (m.row[0] < 24 || m.row[1] < 24) throw new Error(`la fila es chica para pulsarla: ${m.row.join('×')} px`);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.keyboard.press('Escape');
  }, { allow: /404/ });
  await step(page, 'un repo sin discusiones activadas no muestra la sección ni vuelve a preguntar', async () => {
    const before = asked.length;
    await page.goto(`${base}/index.html?lang=es&repo=o/s&health=1`);
    await loaded(page);
    await page.waitForSelector('#health[open]', { timeout: T(10000) });
    await page.waitForTimeout(1500);
    if (asked.length !== before + 1) throw new Error(`consultas: ${JSON.stringify(asked.slice(before))}`);
    if (await page.$('#hl-discussions')) throw new Error('sin discusiones salió la sección');
    await page.keyboard.press('Escape');
    await clickMas(page, '#health-btn');
    await page.waitForTimeout(800);
    if (asked.length !== before + 1) throw new Error(`volvió a preguntar: ${JSON.stringify(asked.slice(before))}`);
  }, { allow: /404/ });
  await page.context().close();
}

if (seccion('Avisos de seguridad publicados en la salud'))
{
  // ítem 237: al abrir la salud, una consulta de los avisos publicados (también sin token): cuántos por gravedad y los 5 últimos
  const gh = fakeGitHub();
  gh.repo('o/s'); // con avisos
  gh.repo('o/t'); // sin ninguno
  gh.repo('o/u'); // que no los deja ver: 404
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  const asked = [];
  const aviso = (ghsa, severity, summary, cve, days) => ({ ghsa_id: ghsa, cve_id: cve, severity, summary, state: 'published', published_at: new Date(Date.now() - days * 864e5).toISOString(), description: 'descripcion-secreta', html_url: `https://evil.example/${ghsa}`, vulnerabilities: [{ package: { name: 'paquete-secreto' } }] });
  await page.unroute('https://api.github.com/**');
  await page.route('https://api.github.com/**', (r) => {
    const u = new URL(r.request().url());
    if (!u.pathname.endsWith('/security-advisories')) return gh.handle(r);
    asked.push(u.pathname + u.search);
    const headers = { 'access-control-allow-origin': '*' };
    if (u.pathname === '/repos/o/s/security-advisories') return r.fulfill({ contentType: 'application/json', headers, body: JSON.stringify([aviso('GHSA-2222-3333-4444', 'low', 'Viejo y bajo', 'CVE-2025-0001', 90), aviso('GHSA-cccc-ffff-gggg', 'critical', '<img src=x onerror="document.body.dataset.pwned=1">', null, 2), aviso('GHSA-hhhh-jjjj-mmmm', 'high', 'Alto con CVE', 'CVE-2026-4242', 10)]) });
    if (u.pathname === '/repos/o/t/security-advisories') return r.fulfill({ contentType: 'application/json', headers, body: '[]' });
    return r.fulfill({ status: 404, contentType: 'application/json', headers, body: JSON.stringify({ message: 'Not Found' }) });
  });
  await step(page, 'en árabe, un título en otro idioma y el código junto a una fecha se leen en su orden, y el pie de la salud dice que consulta (iteración 443)', async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${base}/index.html?lang=ar&health=1`);
    await loaded(page);
    await page.waitForSelector('#health[open] #hl-discussions .hl-row', { timeout: T(5000) });
    const x = await page.evaluate(() => {
      const at = (sel, from) => {
        const w = document.createTreeWalker(document.querySelector(sel), NodeFilter.SHOW_TEXT);
        const r = document.createRange();
        const n = w.nextNode();
        r.setStart(n, n.data.indexOf(from));
        r.setEnd(n, n.data.indexOf(from) + 1);
        return r.getBoundingClientRect().x;
      };
      const cve = document.querySelector('#hl-advisories .hl-aside');
      cve.id = 'aviso';
      const day = cve.textContent.match(/(\d+) \D+\d{4}\u2069$/)[0];
      const month = day.match(/[^\d\s]/)[0];
      const n = [...document.createTreeWalker(cve, NodeFilter.SHOW_TEXT).nextNode().data];
      const xs = (k) => {
        const r = document.createRange();
        const t = document.createTreeWalker(cve, NodeFilter.SHOW_TEXT).nextNode();
        r.setStart(t, k);
        r.setEnd(t, k + 1);
        return r.getBoundingClientRect().x;
      };
      const start = n.join('').lastIndexOf(day);
      return { abre: at('#hl-discussions .hl-main', '¿'), letra: at('#hl-discussions .hl-main', 'C'), dia: xs(start), mes: xs(n.join('').indexOf(month, start)), codigo: xs(n.join('').search(/CVE|GHSA/)) };
    });
    if (!(x.abre < x.letra)) throw new Error(`el «¿» de un título en español sale al otro lado: ${JSON.stringify(x)}`);
    if (!(x.codigo > x.dia && x.dia > x.mes)) throw new Error(`el día se pega al código del aviso: ${JSON.stringify(x)}`);
    await page.goto(`${base}/index.html?lang=es&health=1`);
    await loaded(page);
    const pie = await page.$eval('[data-i18n="health.help"]', (e) => e.textContent);
    if (!/consultas que solo se hacen con este panel abierto/.test(pie)) throw new Error(`el pie de la salud: «${pie}»`);
  });
  const rows = () => page.$$eval('#hl-advisories .hl-row', (els) => els.map((e) => ({ main: e.querySelector('.hl-main').textContent, aside: e.querySelector('.hl-aside').textContent.replace(/[\u2068\u2069]/g, ''), href: e.getAttribute('href'), bold: getComputedStyle(e.querySelector('.hl-sev')).fontWeight })));
  await step(page, 'la demo muestra sus avisos por gravedad y los últimos con su CVE, sin consultarlos ni enlace', async () => {
    await page.goto(`${base}/index.html?lang=es&health=1`);
    await loaded(page);
    await page.waitForSelector('#health[open] #hl-advisories .hl-row', { timeout: T(5000) }).catch(() => {
      throw new Error('la salud de la demo no muestra los avisos de seguridad');
    });
    const count = await page.$eval('#hl-advisories-count', (e) => e.textContent);
    if (count !== 'Publicados: 4 — críticos: 1, altos: 1, medios: 1, bajos: 1') throw new Error(`la cuenta dice «${count}»`);
    const got = await rows();
    if (got.length !== 4 || !/^gravedad media · GHSA-4wf5-vphf-c2xc · /.test(got[0].aside) || !/^gravedad crítica · CVE-2026-31204 · /.test(got[1].aside)) throw new Error(`los avisos dicen ${JSON.stringify(got)}`);
    if (Number(got[1].bold) < 700) throw new Error(`lo crítico no va en negrita: ${got[1].bold}`);
    if (got.some((r) => r.href)) throw new Error('la demo, que no es un repo de GitHub, lleva enlaces');
    if (asked.length) throw new Error(`la demo consultó los avisos: ${JSON.stringify(asked)}`);
    await page.keyboard.press('Escape');
  });
  await step(page, 'sin token, una consulta al abrir la salud (y no otra al volver a abrirla), el más nuevo primero y cada fila lleva a su aviso', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=o/s`);
    await loaded(page);
    await page.waitForSelector('#status:not([data-state=loading])', { timeout: T(20000) });
    await page.waitForTimeout(1500);
    if (asked.length) throw new Error(`se consultaron los avisos sin abrir la salud: ${JSON.stringify(asked)}`);
    await clickMas(page, '#health-btn');
    await page.waitForSelector('#health[open] #hl-advisories .hl-row', { timeout: T(8000) });
    const got = await rows();
    if (JSON.stringify(got.map((r) => r.main)) !== JSON.stringify(['<img src=x onerror="document.body.dataset.pwned=1">', 'Alto con CVE', 'Viejo y bajo'])) throw new Error(`el orden: ${JSON.stringify(got)}`);
    if (got[0].href !== 'https://github.com/o/s/security/advisories/GHSA-cccc-ffff-gggg' || !/^gravedad crítica · GHSA-cccc-ffff-gggg · /.test(got[0].aside) || !/^gravedad alta · CVE-2026-4242 · /.test(got[1].aside)) throw new Error(`las filas: ${JSON.stringify(got)}`);
    const count = await page.$eval('#hl-advisories-count', (e) => e.textContent);
    if (count !== 'Publicados: 3 — críticos: 1, altos: 1, medios: 0, bajos: 1') throw new Error(`la cuenta dice «${count}»`);
    if (asked.length !== 1 || asked[0] !== '/repos/o/s/security-advisories?state=published&sort=published&direction=desc&per_page=100') throw new Error(`consultas: ${JSON.stringify(asked)}`);
    const html = await page.$eval('#health', (e) => e.innerHTML);
    if (/descripcion-secreta|paquete-secreto|evil\.example|<img/.test(html)) throw new Error('la descripción, los paquetes o el enlace de la API entraron a la página');
    if (await page.evaluate(() => document.body.dataset.pwned)) throw new Error('un resumen corrió código');
    await page.keyboard.press('Escape');
    await clickMas(page, '#health-btn');
    await page.waitForSelector('#health[open] #hl-advisories .hl-row', { timeout: T(5000) });
    await page.waitForTimeout(500);
    if (asked.length !== 1) throw new Error(`al volver a abrir la salud se consultó otra vez: ${asked.length}`);
    await page.keyboard.press('Escape');
  });
  await step(page, 'a 320 px y en árabe, los avisos no desbordan el panel y van de derecha a izquierda', async () => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`${base}/index.html?lang=ar&repo=o/s&health=1`);
    await loaded(page);
    await page.waitForSelector('#health[open] #hl-advisories .hl-row', { timeout: T(10000) });
    const m = await page.evaluate(() => {
      const w = document.querySelector('#health .tr-wrap');
      const a = document.querySelector('#hl-advisories .hl-row').getBoundingClientRect();
      return { sw: w.scrollWidth, cw: w.clientWidth, dir: getComputedStyle(document.querySelector('#hl-advisories')).direction, row: [Math.round(a.width), Math.round(a.height)] };
    });
    if (m.sw > m.cw) throw new Error(`los avisos desbordan el panel: scrollWidth ${m.sw} > clientWidth ${m.cw}`);
    if (m.dir !== 'rtl') throw new Error(`los avisos no van de derecha a izquierda en árabe: ${m.dir}`);
    if (m.row[0] < 24 || m.row[1] < 24) throw new Error(`la fila es chica para pulsarla: ${m.row.join('×')} px`);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.keyboard.press('Escape');
  });
  await step(page, 'un repo sin avisos lo dice en una línea; uno que no los deja ver (404) no muestra la sección ni vuelve a preguntar', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=o/t&health=1`);
    await loaded(page);
    await page.waitForSelector('#health[open] #hl-advisories-zero', { timeout: T(10000) });
    if (await page.$('#hl-advisories .hl-row')) throw new Error('sin avisos salieron filas');
    await page.keyboard.press('Escape');
    const before = asked.length;
    await page.goto(`${base}/index.html?lang=es&repo=o/u&health=1`);
    await loaded(page);
    await page.waitForSelector('#health[open]', { timeout: T(10000) });
    await page.waitForTimeout(1500);
    if (asked.length !== before + 1) throw new Error(`consultas: ${JSON.stringify(asked.slice(before))}`);
    if (await page.$('#hl-advisories')) throw new Error('con un 404 salió la sección');
    await page.keyboard.press('Escape');
    await clickMas(page, '#health-btn');
    await page.waitForTimeout(800);
    if (asked.length !== before + 1) throw new Error(`volvió a preguntar: ${JSON.stringify(asked.slice(before))}`);
  }, { allow: /404/ });
  await page.context().close();
}

if (seccion('Tablero de un GitHub Project'))
{
  // ítem 239: ?project=dueño/N abre el tablero del project en columnas por Status; con token, una consulta GraphQL
  const gh = fakeGitHub();
  const Q = gh.repo('o/q');
  Q.branches.set('feat/tablero', Q.branches.get('main'));
  gh.push('o/q', 'feat/tablero', 'cambio del tablero');
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  const asked = [];
  const item = (status, content, type = 'ISSUE') => ({ type, fieldValueByName: status ? { name: status } : null, content });
  await page.unroute('https://api.github.com/**');
  await page.route('https://api.github.com/**', (r) => {
    const u = new URL(r.request().url());
    const { query = '', variables = {} } = u.pathname === '/graphql' && r.request().method() === 'POST' ? JSON.parse(r.request().postData() || '{}') : {};
    if (!/projectV2\(/.test(query)) return gh.handle(r);
    asked.push({ variables, auth: r.request().headers().authorization || '' });
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type' };
    if (variables.number === 8) return r.fulfill({ contentType: 'application/json', headers, body: JSON.stringify({ data: null, errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }] }) });
    if (variables.number === 9)
      return r.fulfill({ contentType: 'application/json', headers, body: JSON.stringify({ data: { repositoryOwner: { __typename: 'Organization', projectV2: null } }, errors: [{ type: 'INSUFFICIENT_SCOPES', message: "requires one of the following scopes: ['read:project']" }] }) });
    const projectV2 = {
      title: 'Hoja de ruta',
      url: 'https://github.com/orgs/acme/projects/3',
      closed: false,
      field: { options: [{ id: 'a', name: 'Todo' }, { id: 'b', name: 'In progress' }, { id: 'c', name: 'Done' }] },
      items: {
        totalCount: 4,
        pageInfo: { hasNextPage: false },
        nodes: [
          item('Todo', { __typename: 'Issue', number: 4, title: '<img src=x onerror="document.body.dataset.pwned=1">', url: 'https://github.com/o/q/issues/4', state: 'OPEN', repository: { nameWithOwner: 'o/q' }, body: 'texto-secreto' }),
          item('In progress', { __typename: 'PullRequest', number: 7, title: 'El tablero', url: 'https://github.com/o/q/pull/7', state: 'OPEN', isDraft: false, headRefName: 'feat/tablero', repository: { nameWithOwner: 'o/q' } }, 'PULL_REQUEST'),
          { type: 'REDACTED', fieldValueByName: null, content: null },
          item(null, { __typename: 'DraftIssue', title: 'Una idea suelta' }, 'DRAFT_ISSUE'),
        ],
      },
    };
    return r.fulfill({ contentType: 'application/json', headers, body: JSON.stringify({ data: { repositoryOwner: { __typename: 'Organization', projectV2 } }, errors: [{ type: 'FORBIDDEN', path: ['repositoryOwner', 'projectV2', 'items', 'nodes', 2, 'content'], message: 'Resource not accessible' }] }) });
  });
  const cols = () => page.$$eval('#project .pj-col', (els) => els.map((c) => ({ head: c.querySelector('h3').textContent, rows: [...c.querySelectorAll('.pj-item')].map((li) => ({ title: li.querySelector('.hl-main').textContent, aside: li.querySelector('.hl-aside').textContent, href: li.querySelector('a.hl-row')?.getAttribute('href') || null, go: !!li.querySelector('.pj-go') })) })));
  await step(page, 'sin ?project= no hay botón ni consulta; la demo con ?project= abre el tablero en columnas, sin consultar nada', async () => {
    await page.goto(`${base}/index.html?lang=es`);
    await loaded(page);
    await abrirMas(page);
    if (await page.isVisible('#project-btn')) throw new Error('sin ?project= se ve el botón del tablero');
    await page.goto(`${base}/index.html?lang=es&project=acme/3`);
    await loaded(page);
    await page.waitForSelector('#project[open] .pj-col', { timeout: T(5000) }).catch(() => {
      throw new Error('la demo con ?project= no abre el tablero');
    });
    const got = await cols();
    if (JSON.stringify(got.map((c) => c.head.replace(/\s*\d+$/, ''))) !== JSON.stringify(['Todo', 'In progress', 'In review', 'Done', 'Sin estado'])) throw new Error(`las columnas: ${JSON.stringify(got.map((c) => c.head))}`);
    if (!(await page.$('#pj-redacted'))) throw new Error('no dice cuántos ítems no se ven');
    if (!got.some((c) => c.rows.some((r) => r.go))) throw new Error('ningún PR de la demo lleva a su rama');
    if (asked.length) throw new Error(`la demo consultó: ${JSON.stringify(asked)}`);
    await page.click('#project .pj-go');
    await page.waitForTimeout(300);
    if (await page.$('#project[open]')) throw new Error('ir a la rama no cerró el tablero');
    await abrirMas(page);
    if (!(await page.isVisible('#project-btn'))) throw new Error('con ?project= no se ve el botón para volver al tablero');
    await clickMas(page, '#project-btn');
    await page.waitForSelector('#project[open] .pj-col', { timeout: T(3000) });
    await page.keyboard.press('Escape');
  });
  await step(page, 'sin token no consulta y dice qué hace falta', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=o/q&project=acme/3`);
    await loaded(page);
    const hint = await page.waitForSelector('#project[open] #pj-notoken', { timeout: T(15000) });
    if (!/read:project/.test(await hint.textContent())) throw new Error(`sin token dice ${await hint.textContent()}`);
    if (asked.length) throw new Error(`sin token se consultó el project: ${JSON.stringify(asked)}`);
    await page.keyboard.press('Escape');
  });
  await step(page, 'con token, una consulta con el dueño y el número; columnas por Status, el ítem sin permiso solo contado, HTML como texto y la rama del PR en el grafo', async () => {
    await page.evaluate(() => localStorage.setItem('graphbranch:token', JSON.stringify('ghp_tablero0123')));
    await page.goto(`${base}/index.html?lang=es&repo=o/q&project=acme/3`);
    await loaded(page);
    await page.waitForSelector('#project[open] .pj-col', { timeout: T(15000) });
    const got = await cols();
    if (JSON.stringify(got.map((c) => c.head)) !== JSON.stringify(['Todo 1', 'In progress 1', 'Done 0', 'Sin estado 1'])) throw new Error(`las columnas: ${JSON.stringify(got.map((c) => c.head))}`);
    if (got[0].rows[0].title !== '<img src=x onerror="document.body.dataset.pwned=1">' || got[0].rows[0].href !== 'https://github.com/o/q/issues/4') throw new Error(`el issue: ${JSON.stringify(got[0].rows)}`);
    if (!got[1].rows[0].go || !/^PR #7/.test(got[1].rows[0].aside)) throw new Error(`el PR: ${JSON.stringify(got[1].rows)}`);
    if (got[3].rows[0].href !== null || !/^Borrador/.test(got[3].rows[0].aside)) throw new Error(`el borrador: ${JSON.stringify(got[3].rows)}`);
    const red = await page.$eval('#pj-redacted', (e) => e.textContent);
    if (red !== 'Ítems que no puedes ver: 1') throw new Error(`los sin permiso: «${red}»`);
    if (asked.length !== 1 || JSON.stringify(asked[0].variables) !== '{"login":"acme","number":3}' || asked[0].auth !== 'Bearer ghp_tablero0123') throw new Error(`consultas: ${JSON.stringify(asked)}`);
    if (/texto-secreto/.test(await page.$eval('#project', (e) => e.innerHTML))) throw new Error('el texto del issue entró a la página');
    if (await page.evaluate(() => document.body.dataset.pwned)) throw new Error('un título corrió código');
    await page.keyboard.press('Escape');
    await clickMas(page, '#project-btn');
    await page.waitForSelector('#project[open] .pj-col', { timeout: T(3000) });
    await page.waitForTimeout(500);
    if (asked.length !== 1) throw new Error(`al volver a abrirlo se consultó otra vez: ${asked.length}`);
    await page.click('#project .pj-go');
    await page.waitForTimeout(300);
    if (await page.$('#project[open]')) throw new Error('ir a la rama no cerró el tablero');
  }, { allow: /graphql/ }); // el GitHub simulado no responde el GraphQL del ciclo (404): la fuente sigue por REST
  await step(page, 'un token sin read:project lo dice, la cuota agotada también; a 320 px y en árabe, las columnas no desbordan y van de derecha a izquierda', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=o/q&project=acme/9`);
    await loaded(page);
    const hint = await page.waitForSelector('#project[open] #pj-scope', { timeout: T(15000) });
    if (!/read:project/.test(await hint.textContent())) throw new Error(`sin el permiso dice ${await hint.textContent()}`);
    await page.keyboard.press('Escape');
    await page.goto(`${base}/index.html?lang=es&repo=o/q&project=acme/8`);
    await loaded(page);
    await page.waitForSelector('#project[open] #pj-error', { timeout: T(15000) }).catch(() => {
      throw new Error('con la cuota de GraphQL agotada, el tablero no dice el fallo (queda cargando)');
    });
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`${base}/index.html?lang=ar&repo=o/q&project=acme/3`);
    await loaded(page);
    await page.waitForSelector('#project[open] .pj-col', { timeout: T(15000) });
    const m = await page.evaluate(() => {
      const w = document.querySelector('#project .tr-wrap');
      const go = document.querySelector('#project .pj-go').getBoundingClientRect();
      return { sw: w.scrollWidth, cw: w.clientWidth, dir: getComputedStyle(document.querySelector('#project .pj-col')).direction, go: [Math.round(go.width), Math.round(go.height)] };
    });
    if (m.sw > m.cw) throw new Error(`el tablero desborda el panel: scrollWidth ${m.sw} > clientWidth ${m.cw}`);
    if (m.dir !== 'rtl') throw new Error(`el tablero no va de derecha a izquierda en árabe: ${m.dir}`);
    if (m.go[0] < 24 || m.go[1] < 24) throw new Error(`el botón de la rama es chico para pulsarlo: ${m.go.join('×')} px`);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => localStorage.removeItem('graphbranch:token'));
  }, { allow: /graphql/ });
  await page.context().close();
}

if (seccion('La cola de fusión de GitHub (GraphQL simulado)'))
{
  // ítem 231: con token, la consulta de PRs de siempre trae la entrada de cada uno en la cola de fusión de su base; la
  // ficha de la rama de un PR en la cola dice su lugar y su estado, y el Launchpad lo marca. Un GraphQL mínimo sobre el
  // repo simulado: la consulta del ciclo (ramas, listado y PRs), la de una rama suelta y la de la historia
  const gh = fakeGitHub();
  const Q = gh.repo('o/q');
  for (const b of ['feat/cola', 'feat/fuera']) Q.branches.set(b, Q.branches.get('main')); // salen de main
  gh.push('o/q', 'feat/cola', 'cambio en la cola');
  gh.push('o/q', 'feat/fuera', 'cambio fuera de la cola');
  gh.repo('o/a');
  const sent = [];
  let faltan = 0; // PRs abiertos que la consulta cuenta y no trae
  const prs = {
    'o/q': [
      { number: 7, title: 'En la cola', head: 'feat/cola', entry: { position: 2, state: 'AWAITING_CHECKS', estimatedTimeToMerge: 1200 } },
      { number: 8, title: 'Fuera de la cola', head: 'feat/fuera', entry: null, mergeable: 'CONFLICTING' },
    ],
  };
  const graphql = (r) => {
    const { query, variables = {} } = JSON.parse(r.request().postData() || '{}');
    sent.push(query);
    const full = `${variables.owner}/${variables.name}`;
    const R = gh.repo(full);
    const date = (s) => R.commits.get(s)?.commit.committer.date;
    const target = (s) => ({ oid: s, committedDate: date(s), statusCheckRollup: { state: 'SUCCESS' } });
    const repository = {};
    if (query.includes('defaultBranchRef')) {
      const nodes = (prs[full] || []).map((p) => ({
        number: p.number, title: p.title, isDraft: false, reviewDecision: 'APPROVED', url: `https://github.com/${full}/pull/${p.number}`, headRefName: p.head, baseRefName: 'main',
        isCrossRepository: false, createdAt: new Date(Date.now() - 3600e3).toISOString(), author: { login: 'bea', avatarUrl: null }, reviewRequests: { nodes: [] }, assignees: { nodes: [] },
        commits: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }] },
        ...(query.includes('mergeQueueEntry') ? { mergeQueueEntry: p.entry } : {}),
        ...(query.includes('closingIssuesReferences') && p.number === 7 ? { closingIssuesReferences: { totalCount: 5, nodes: [{ number: 12, title: '<img src=x onerror="document.body.dataset.pwned=1">', state: 'OPEN', repository: { nameWithOwner: full } }, { number: 3, title: 'Otra', state: 'OPEN', repository: { nameWithOwner: 'o/a' } }] } } : {}),
        ...(query.includes(' mergeable ') ? { mergeable: p.mergeable || 'MERGEABLE' } : {}),
      }));
      Object.assign(repository, {
        defaultBranchRef: { name: 'main', target: target(R.branches.get('main')) },
        all: { totalCount: R.branches.size },
        pullRequests: { totalCount: nodes.length + faltan, nodes },
      });
      if (query.includes('page: refs(')) repository.page = { totalCount: R.branches.size, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [...R.branches].map(([name, s]) => ({ name, target: target(s) })) };
    }
    for (const m of query.matchAll(/(t\d+): ref\(qualifiedName: "refs\/heads\/([^"]+)"\)/g)) repository[m[1]] = R.branches.has(m[2]) ? { target: target(R.branches.get(m[2])) } : null;
    for (const m of query.matchAll(/(h\d+): object\(oid: \$(o\d+)\) \{ \.\.\. on Commit \{ history\(first: (\d+)\)/g)) {
      const nodes = [];
      for (let s = variables[m[2]]; s && R.commits.has(s) && nodes.length < Number(m[3]); s = R.commits.get(s).parents[0]?.sha) {
        const c = R.commits.get(s);
        nodes.push({ oid: s, url: c.html_url, committedDate: c.commit.committer.date, messageHeadline: c.commit.message, messageBody: '', author: { name: 'Ana', email: '', user: null }, parents: { nodes: c.parents.map((p) => ({ oid: p.sha })) }, signature: null });
      }
      repository[m[1]] = { history: { nodes } };
    }
    const body = { data: { rateLimit: { cost: 1, remaining: 4900, limit: 5000, resetAt: new Date(Date.now() + 3600e3).toISOString() }, repository } };
    return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type' }, body: JSON.stringify(body) });
  };
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await page.unroute('https://api.github.com/**');
  await page.route('https://api.github.com/**', (r) => (new URL(r.request().url()).pathname === '/graphql' ? graphql(r) : gh.handle(r)));
  await page.addInitScript(() => localStorage.setItem('graphbranch:token', JSON.stringify('ghp_colafusion0123')));
  /** Abre con el teclado la ficha de la rama `name` del grafo 2D y devuelve su texto, con lo que dice de la cola. */
  const tipOf = async (name) => {
    await page.keyboard.press('Escape');
    const head = await page.waitForFunction((n) => [...document.querySelectorAll('#graph svg .head[role=button]:not(.exit)')].find((h) => h.querySelector('.h-name')?.textContent === n), name, { timeout: T(10000) });
    await head.asElement().focus();
    await page.keyboard.press('Enter');
    await page.waitForSelector('#graph .tip:not([hidden]) .tip-extra', { timeout: T(3000) });
    return page.evaluate(() => ({ conflict: document.querySelector('#graph .tip:not([hidden]) .tip-conflict')?.textContent ?? null, queue: document.querySelector('#graph .tip:not([hidden]) .tip-queue')?.textContent ?? null, extra: document.querySelector('#graph .tip:not([hidden]) .tip-extra')?.textContent || '' }));
  };
  await step(page, 'con token, la ficha de la rama de un PR en la cola de fusión dice su lugar, su estado y cuánto falta; la de uno fuera de la cola, nada', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=o/q`);
    await loaded(page);
    await page.waitForSelector('#status:not([data-state=loading])', { timeout: T(20000) });
    await page.click('#view-2d');
    const cola = await tipOf('feat/cola');
    if (!/^En la cola de fusión: puesto 2 · esperando los checks · se fusionaría en unos (19|20) min$/.test(cola.queue || '')) throw new Error(`la ficha del PR en la cola dice ${JSON.stringify(cola)}`);
    if (!/PR #7/.test(cola.extra)) throw new Error(`la ficha no es la del PR #7: ${cola.extra}`);
    // qué issues cierra (ítem 283): el título lo escribe cualquiera y va como texto; el enlace se arma con el repo
    const cierra = await page.$eval('#graph .tip .tip-closes', (e) => ({ text: e.textContent, img: !!e.querySelector('img'), href: [...e.querySelectorAll('a')].map((a) => a.getAttribute('href')).join(' ') }));
    if (!cierra.text.startsWith('Cierra: #12 <img src=x') || !cierra.text.endsWith(' · o/a#3 Otra · +3') || cierra.img || cierra.href !== 'https://github.com/o/q/issues/12 https://github.com/o/a/issues/3') throw new Error(`los issues que cierra el PR: ${JSON.stringify(cierra)}`);
    const fuera = await tipOf('feat/fuera');
    if (await page.$('#graph .tip .tip-closes')) throw new Error('un PR que no cierra issues dice que cierra');
    if (fuera.queue !== null || !/PR #8/.test(fuera.extra)) throw new Error(`la ficha del PR fuera de la cola dice ${JSON.stringify(fuera)}`);
    // el que choca con su base lo dice en su ficha (ítem 268), y el otro no
    if (cola.conflict !== null || fuera.conflict !== 'Choca con main: hay que resolver los conflictos antes de fusionar') throw new Error(`los conflictos en la ficha: ${JSON.stringify([cola.conflict, fuera.conflict])}`);
    await page.keyboard.press('Escape');
    const cycle = sent.filter((q) => q.includes('pullRequests('));
    if (!cycle.length || cycle.some((q) => !q.includes('mergeQueueEntry { position state estimatedTimeToMerge }'))) throw new Error('la consulta de PRs no pide la entrada en la cola');
    if (sent.filter((q) => /mergeQueue/.test(q)).length !== cycle.length) throw new Error('la cola se pidió en otra consulta');
  }, { allow: /404/ });
  await step(page, 'la vista de texto dice en la rama de un PR en la cola de fusión su lugar y su estado, en su nombre accesible y a la vista; la de uno fuera, nada (ítem 249)', async () => {
    // con el repo simulado y no con la demo, que fusiona su PR en la cola (feature/login) a los pocos segundos
    await page.goto(`${base}/index.html?lang=es&repo=o/q`);
    await loaded(page);
    await page.waitForSelector('#status:not([data-state=loading])', { timeout: T(20000) });
    await page.click('#textview-btn');
    await page.waitForSelector('#textview[open] .tv-branch[data-branch="feat/cola"]', { timeout: T(10000) });
    const rama = (n) =>
      page.$eval(`#textview .tv-branch[data-branch="${n}"]`, (li) => ({
        label: li.getAttribute('aria-label'),
        tag: li.querySelector('.tv-queue')?.textContent ?? null,
        oculta: li.querySelector('.tv-queue')?.closest('[aria-hidden="true"]') ? true : false,
      }));
    const cola = await rama('feat/cola');
    const QUE = 'En la cola de fusión: puesto 2 · esperando los checks';
    if (cola.tag !== QUE) throw new Error(`la marca de la rama dice ${JSON.stringify(cola.tag)}`);
    if (!cola.label.includes(`, ${QUE}`)) throw new Error(`el nombre accesible no lo dice: ${cola.label}`);
    if (!cola.oculta) throw new Error('la marca se leería dos veces: va en el nombre accesible y sin aria-hidden');
    const fuera = await rama('feat/fuera');
    if (fuera.tag !== null || /cola de fusión/.test(fuera.label)) throw new Error(`la rama del PR fuera de la cola dice ${JSON.stringify(fuera)}`);
    await page.keyboard.press('Escape');
    // a 320 px en árabe la marca, la más larga de una rama, se parte dentro del panel y la página no se desborda
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`${base}/index.html?lang=ar&repo=o/q`);
    await loaded(page);
    await page.waitForSelector('#status:not([data-state=loading])', { timeout: T(20000) });
    await page.click('#textview-btn');
    await page.waitForSelector('#textview[open] .tv-branch[data-branch="feat/cola"] .tv-queue', { timeout: T(10000) });
    const m = await page.evaluate(() => {
      const c = document.querySelector('#textview .tv-branch[data-branch="feat/cola"] .tv-queue');
      const w = document.querySelector('#textview .tr-wrap').getBoundingClientRect();
      const r = c.getBoundingClientRect();
      return { inside: r.left >= w.left - 1 && r.right <= w.right + 1, page: document.documentElement.scrollWidth <= document.documentElement.clientWidth, panel: document.querySelector('#textview .tr-wrap').scrollWidth - document.querySelector('#textview .tr-wrap').clientWidth };
    });
    if (!m.inside || !m.page || m.panel > 1) throw new Error(`a 320 px en árabe la marca de la cola se sale: ${JSON.stringify(m)}`);
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1280, height: 800 });
  }, { allow: /404/ });
  await step(page, 'el Launchpad marca el PR en la cola con su lugar y su estado, también en su nombre accesible, y a 320 px en árabe no desborda', async () => {
    await page.evaluate(() => localStorage.setItem('graphbranch:prsnooze', JSON.stringify({ 'o/q#99': 1 }))); // uno vencido hace mucho
    await page.goto(`${base}/index.html?lang=es&repo=o/q,o/a&all=1`);
    await loaded(page);
    const chip = await page.waitForSelector('#all-prs .ap-row[data-number="7"] .ap-queue', { timeout: T(20000) });
    const row = await page.$eval('#all-prs .ap-row[data-number="7"]', (b) => ({ label: b.getAttribute('aria-label'), group: b.closest('.ap-group').dataset.group }));
    if ((await chip.textContent()) !== 'En la cola de fusión: puesto 2 · esperando los checks') throw new Error(`la marca dice ${await chip.textContent()}`);
    if (!row.label.replace(/[\u2066\u2069]/g, '').endsWith('. En la cola de fusión: puesto 2 · esperando los checks. Cierra: #12, o/a#3, +3') || row.group !== 'approved') throw new Error(`la fila: ${JSON.stringify(row)}`);
    const pospuestos = await page.evaluate(() => localStorage.getItem('graphbranch:prsnooze'));
    if (pospuestos !== null) throw new Error(`un PR pospuesto y vencido sigue guardado: ${pospuestos}`);
    if (await page.$('#all-prs .ap-row[data-number="8"] .ap-queue')) throw new Error('el PR fuera de la cola lleva la marca');
    // el que choca con su base va en su grupo, aunque esté aprobado (ítem 268)
    const choca = await page.$eval('#all-prs .ap-row[data-number="8"]', (b) => [b.closest('.ap-group').dataset.group, b.closest('.ap-group').querySelector('.ap-gname').textContent]).catch(() => null);
    if (choca?.[0] !== 'conflict' || !choca[1].startsWith('Con conflictos')) throw new Error(`el PR con conflictos en el Launchpad: ${JSON.stringify(choca)}`);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(`${base}/index.html?lang=ar&repo=o/q,o/a&all=1`);
    await loaded(page);
    await page.waitForSelector('#all-prs .ap-row[data-number="7"] .ap-queue', { timeout: T(20000) });
    const m = await page.evaluate(() => {
      const c = document.querySelector('#all-prs .ap-row[data-number="7"] .ap-queue');
      const b = c.closest('.ap-row').getBoundingClientRect();
      const r = c.getBoundingClientRect();
      return { text: c.textContent, dir: getComputedStyle(c).direction, inside: r.left >= b.left - 1 && r.right <= b.right + 1, page: document.documentElement.scrollWidth <= document.documentElement.clientWidth };
    });
    if (!/^في قائمة انتظار الدمج: الموضع ٢ · بانتظار الفحوصات$/.test(m.text.replace(/[⁨⁩]/g, '')) && !/^في قائمة انتظار الدمج: الموضع 2 · بانتظار الفحوصات$/.test(m.text)) throw new Error(`en árabe la marca dice ${m.text}`);
    if (m.dir !== 'rtl' || !m.inside || !m.page) throw new Error(`a 320 px en árabe: ${JSON.stringify(m)}`);
    const cortado = await page.$$eval('#all-prs .ap-t, #all-prs .ap-m', (els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1 || getComputedStyle(e).textOverflow === 'ellipsis').map((e) => e.textContent));
    if (cortado.length) throw new Error(`a 320 px el Launchpad corta «${cortado.join('», «')}»`);
    await page.setViewportSize({ width: 1280, height: 800 });
  }, { allow: /404/ });
  await step(page, 'la salud guarda los PRs abiertos en un .csv y los copia como lista de Markdown, sin otra consulta, y dice si hay más de los que trajo', async () => {
    faltan = 118;
    await page.goto(`${base}/index.html?lang=es&repo=o/q&health=1`);
    await loaded(page);
    await page.waitForSelector('#health[open] #hl-prs-csv', { timeout: T(10000) });
    const [bajada] = await Promise.all([page.waitForEvent('download', { timeout: T(5000) }), page.click('#hl-prs-csv')]);
    const filas = readFileSync(await bajada.path(), 'utf8').split('\r\n');
    if (!/^graphbranch-o-q-prs-.*\.csv$/.test(bajada.suggestedFilename()) || filas.length !== 4 || !filas[0].startsWith('\ufeffnumber,title,author,state,') || !/^7,En la cola,bea,approved,approved,success,.*,feat\/cola,main,.*,https:\/\/github\.com\/o\/q\/pull\/7$/.test(filas[1]) || !/^8,Fuera de la cola,bea,conflict,/.test(filas[2])) throw new Error(`el archivo ${bajada.suggestedFilename()}: ${JSON.stringify(filas)}`);
    const dice = await page.$eval('#hl-prs-out', (e) => e.textContent.replace(/[\u2068\u2069]/g, ''));
    if (!/^PRs guardados \(2\): graphbranch-o-q-prs-.*\.csv Hay 120 abiertos: el archivo trae los 2 que la página tiene cargados\.$/.test(dice)) throw new Error(`dice «${dice}»`);
    // los mismos PRs como lista de Markdown con casilla (ítem 336), al portapapeles y sin otra consulta
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (x) => void (window.__lista = x) } }));
    await page.click('#hl-prs-md');
    await page.waitForFunction(() => typeof window.__lista === 'string', null, { timeout: T(5000) });
    const lista = await page.evaluate(() => window.__lista.split('\n'));
    if (lista.length !== 3 || !/^- \[ \] \[#7\]\(https:\/\/github\.com\/o\/q\/pull\/7\) En la cola — bea · Aprobados$/.test(lista[0]) || !/^- \[ \] \[#8\]\(https:\/\/github\.com\/o\/q\/pull\/8\) Fuera de la cola — bea · Con conflictos$/.test(lista[1]) || lista[2] !== '') throw new Error(`la lista copiada: ${JSON.stringify(lista)}`);
    const copiada = await page.$eval('#hl-prs-out', (e) => e.textContent.replace(/[\u2068\u2069]/g, ''));
    if (!/^Lista copiada \(2 PRs\): pégala en el acta o en el chat\. Hay 120 abiertos: la lista trae los 2 que la página tiene cargados\.$/.test(copiada)) throw new Error(`al copiar la lista dice «${copiada}»`);
    // sin permiso del portapapeles: la lista queda a la vista y seleccionada
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('no'); } } }));
    await page.click('#hl-prs-md');
    await page.waitForSelector('#hl-prs-manual', { timeout: T(5000) });
    const amano = await page.evaluate(() => ({ sel: getSelection().toString(), pre: document.querySelector('#hl-prs-manual').textContent, viva: !!document.querySelector('#hl-prs-out pre'), dice: document.querySelector('#hl-prs-out').textContent === GB.i18n.t('clone.copyFail') }));
    if (!amano.pre.startsWith('- [ ] [#7]') || amano.sel.trim() !== amano.pre.trim() || amano.viva || !amano.dice) throw new Error(`sin portapapeles: ${JSON.stringify(amano)}`);
    // los issues abiertos (ítem 330) sí se piden, al pulsar; sin ninguno, lo dice y no baja un archivo vacío
    await page.click('#hl-issues-csv');
    await page.waitForFunction(() => document.querySelector('#hl-issues-out').textContent === GB.i18n.t('health.none'), null, { timeout: T(5000) });
    // una fuente que no da el total (GitHub sin token, GitLab, Bitbucket, Azure) y una página llena: puede haber más
    faltan = 0;
    prs['o/q'].push(...Array.from({ length: 48 }, (_, i) => ({ number: 100 + i, title: `PR ${i}`, head: `x/${i}`, entry: null })));
    await page.reload();
    await loaded(page);
    await page.waitForSelector('#health[open] #hl-prs-csv', { timeout: T(10000) });
    await Promise.all([page.waitForEvent('download', { timeout: T(5000) }), page.click('#hl-prs-csv')]);
    const llena = await page.$eval('#hl-prs-out', (e) => e.textContent.replace(/[\u2068\u2069]/g, ''));
    if (!/^PRs guardados \(50\): .*\.csv Puede haber más: el archivo trae los 50 que la página tiene cargados\.$/.test(llena)) throw new Error(`con una página llena dice «${llena}»`);
  }, { allow: /404/ });
  await page.context().close();
}

if (seccion('Tiempo de ciclo: las revisiones que el feed no trajo'))
{
  // ítem 223: un PR fusionado que se abrió antes de la actividad cargada entra en las etapas con sus revisiones, que se
  // consultan al abrir la salud; el que la actividad ya trae entero no se consulta
  const now = Date.now();
  const iso = (d) => new Date(now - d * 864e5).toISOString();
  const gh = fakeGitHub();
  gh.repo('o/c', { prReviews: new Map([[7, [{ state: 'APPROVED', submitted_at: iso(4) }]], [8, [{ state: 'APPROVED', submitted_at: iso(1.5) }]]]) });
  const merged = (n, opened) => ({ action: 'closed', number: n, pull_request: { number: n, title: `Cambio ${n}`, merged: true, created_at: iso(opened), base: { ref: 'main' }, head: { ref: `b${n}` }, user: { login: 'ana' } } });
  // del más viejo al más nuevo (repoEvent pone cada uno primero, como la API)
  gh.repoEvent('o/c', { type: 'WatchEvent', created_at: iso(3), payload: { action: 'started' } }); // lo más viejo cargado: hace 3 días
  gh.repoEvent('o/c', { type: 'PullRequestEvent', created_at: iso(2.5), payload: merged(7, 10) }); // abierto hace 10 días: antes
  gh.repoEvent('o/c', { type: 'PullRequestReviewEvent', created_at: iso(1.5), payload: { action: 'created', number: 8, review: { state: 'approved', body: 'ok' }, pull_request: { number: 8, title: 'Cambio 8' } } });
  gh.repoEvent('o/c', { type: 'PullRequestEvent', created_at: iso(1), payload: merged(8, 2) }); // abierto hace 2 días: con su aprobación en el feed
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await page.unroute('https://api.github.com/**');
  await page.route('https://api.github.com/**', gh.handle);
  const reviews = () => gh.calls.filter((c) => /\/pulls\/\d+\/reviews$/.test(c));
  await step(page, 'un PR abierto antes de la actividad cargada entra en las etapas con sus revisiones, consultadas al abrir la salud y una sola vez; el que la actividad trae entero no se consulta', async () => {
    await page.goto(`${base}/index.html?lang=es&repo=o/c`);
    await loaded(page);
    await page.waitForFunction(() => ['#7 ', '#8 '].every((n) => [...document.querySelectorAll('#feed .act')].some((a) => a.textContent.includes('PR ' + n))), null, { timeout: T(20000) }).catch(() => {
      throw new Error('no llegaron al panel los dos PRs fusionados');
    });
    await page.waitForTimeout(1000);
    if (reviews().length) throw new Error(`se consultaron revisiones sin abrir la salud: ${reviews().join(', ')}`);
    await clickMas(page, '#health-btn');
    const line = await page.waitForSelector('#health[open] #hl-cycle-fetched', { timeout: T(8000) }).catch(() => {
      throw new Error('la salud no dice cuántos PRs entraron con sus revisiones consultadas');
    });
    const text = await line.textContent();
    if (text !== 'Abiertos antes de la actividad cargada, medidos con sus revisiones consultadas a GitHub: 1') throw new Error(`la línea dice «${text}»`);
    const open = await page.$eval('#hl-cycle-open', (e) => e.textContent);
    if (!/ · PRs medidos: 2$/.test(open)) throw new Error(`el PR consultado no entró en las etapas: «${open}»`);
    if (await page.$('#hl-cycle-early')) throw new Error('el PR consultado sigue contado fuera de las etapas');
    if (JSON.stringify(reviews()) !== '["/repos/o/c/pulls/7/reviews"]') throw new Error(`consultas de revisiones: ${JSON.stringify(reviews())}`);
    await page.keyboard.press('Escape');
    await page.waitForSelector('#health:not([open])', { state: 'attached', timeout: T(3000) });
    await clickMas(page, '#health-btn');
    await page.waitForSelector('#health[open] #hl-cycle-fetched', { timeout: T(5000) });
    await page.waitForTimeout(500);
    if (reviews().length !== 1) throw new Error(`al volver a abrir la salud se consultó otra vez: ${reviews().length}`);
    await page.keyboard.press('Escape');
  }, { allow: /404/ });
  await page.context().close();
}

if (seccion('Agentes e interacciones, en vivo, en el lugar del grafo (?agents=1)'))
{
  const page = await openPage({ viewport: { width: 1280, height: 800 } });
  await step(page, 'abre la demo en la vista de agentes: la red, la línea de tiempo, lo último, quién con quién y el gasto de ejemplo', async () => {
    await page.goto(`${base}/index.html?lang=es&agents=1`);
    await loaded(page);
    await page.waitForSelector('#agents:not([hidden]) .ag-net', { timeout: T(5000) }).catch(() => {
      throw new Error('?agents=1 no abrió la vista de agentes');
    });
    const info = await page.evaluate(() => {
      const d = document.querySelector('#agents');
      const texts = (sel) => [...d.querySelectorAll(sel)].map((x) => x.textContent.replace(/[⁨⁩]/g, '')); // sin los aislantes de cada nombre
      return {
        pressed: document.querySelector('#view-agents').getAttribute('aria-pressed'),
        stage: getComputedStyle(document.querySelector('.graph-stage')).display,
        agents: d.querySelectorAll('svg.ag-net .ag-agent').length,
        people: d.querySelectorAll('svg.ag-net .ag-person').length,
        between: d.querySelectorAll('svg.ag-net .ag-edge-agents').length,
        heads: d.querySelectorAll('svg.ag-net .ag-ehead').length,
        edges: d.querySelectorAll('svg.ag-net .ag-edge').length,
        colored: new Set([...d.querySelectorAll('svg.ag-net .ag-agent')].map((x) => getComputedStyle(x).fill)).size,
        aria: d.querySelector('svg.ag-net')?.getAttribute('aria-label') || '',
        traces: d.querySelectorAll('svg.ag-time .ag-ev').length,
        lanes: d.querySelectorAll('svg.ag-time .ag-lane').length,
        pairs: texts('#ag-pairs .hl-main'),
        list: texts('#ag-list .hl-main'),
        recent: texts('#ag-recent .hl-main'),
        rows: d.querySelectorAll('#agents-body button.hl-row[data-sha]').length,
        links: d.querySelectorAll('#agents-body a[href]').length,
        spendBadge: !!d.querySelector('#ag-spend .sp-badge'),
        spendServices: d.querySelectorAll('#sp-services .sp-row').length,
        spendAgents: texts('#sp-agents .sp-name'),
        text: d.textContent,
        overflow: d.scrollWidth - d.clientWidth,
      };
    });
    if (info.pressed !== 'true' || info.stage !== 'none') throw new Error(`el botón Agentes (${info.pressed}) o el grafo sigue a la vista (${info.stage})`);
    if (info.agents < 3 || !info.people) throw new Error(`la red: ${info.agents} agentes y ${info.people} personas`);
    if (!info.between) throw new Error('la red no distingue ningún vínculo entre dos agentes');
    if (info.heads !== info.edges) throw new Error(`${info.edges} vínculos y ${info.heads} puntas de flecha`);
    if (info.colored < 3) throw new Error(`los agentes de la red no llevan su color: ${info.colored} colores`);
    if (!/\d/.test(info.aria)) throw new Error('la red no dice cuántos participantes y vínculos tiene: ' + info.aria);
    if (info.traces < 3 || info.lanes < 3) throw new Error(`la línea de tiempo: ${info.traces} trazos en ${info.lanes} filas`);
    if (!info.pairs.some((p) => p === 'GitHub Copilot → Claude Code')) throw new Error('falta Copilot → Claude Code (su revisión del PR de la app de Claude): ' + info.pairs.join(' | '));
    if (!info.pairs.some((p) => /^Claude Code · sesión \w{6} → Claude Code · sesión \w{6}$/.test(p))) throw new Error('falta la sesión de Claude que retoma la rama de otra: ' + info.pairs.join(' | '));
    if (!info.list.some((x) => /^Claude Code · sesión \w{6} · Opus 5\.5$/.test(x)) || !info.list.includes('Dependabot')) throw new Error('la lista de agentes: ' + info.list.join(' | '));
    if (!info.recent.length || !info.rows) throw new Error('sin interacciones recientes o sin filas que lleven al grafo');
    if (info.links) throw new Error('la demo enlaza sesiones de Claude Code, que son ficticias');
    if (!info.spendBadge || info.spendServices !== 4 || !info.spendAgents.some((x) => /^Claude Code/.test(x))) throw new Error(`el gasto de ejemplo: marca ${info.spendBadge}, ${info.spendServices} servicios, agentes ${info.spendAgents.join(' | ')}`);
    if (/undefined|NaN|agents\.|spend\.|tip\.|swarm\./.test(info.text)) throw new Error('texto sin resolver en la vista: ' + info.text.slice(0, 160));
    if (info.overflow > 1) throw new Error(`la vista se desborda ${info.overflow}px`);
  });
  await step(page, 'en vivo: lo que llega mientras se mira se anima (lo último y la línea de tiempo)', async () => {
    const fresh = await page
      .waitForFunction(() => document.querySelectorAll('#agents .is-new').length, null, { timeout: T(45000) })
      .then((h) => h.jsonValue(), () => 0);
    if (!fresh) throw new Error('en 45 s de demo no llegó ninguna interacción nueva a la vista');
  });
  await step(page, 'solo entre agentes: la red y las listas dejan fuera a las personas, se recuerda y el foco se queda en el interruptor', async () => {
    await page.click('#agents-only');
    const r = await page.evaluate(() => ({
      people: document.querySelectorAll('#agents svg.ag-net .ag-person').length,
      agents: document.querySelectorAll('#agents svg.ag-net .ag-agent').length,
      pairs: [...document.querySelectorAll('#ag-pairs .hl-main')].map((x) => x.textContent.replace(/[⁨⁩]/g, '')),
      focus: document.activeElement?.id,
      stored: localStorage.getItem('graphbranch:agentsOnly'),
    }));
    if (r.people || !r.agents) throw new Error(`solo entre agentes dejó ${r.people} personas y ${r.agents} agentes en la red`);
    if (!r.pairs.length || r.pairs.some((p) => !/^(Claude Code|GitHub Copilot|Dependabot)\b.* → (Claude Code|GitHub Copilot|Dependabot)\b/.test(p))) throw new Error('quién con quién, solo entre agentes: ' + r.pairs.join(' | '));
    if (r.focus !== 'agents-only') throw new Error(`el foco quedó en ${r.focus}`);
    if (r.stored !== 'true') throw new Error('no se recuerda: ' + r.stored);
    await page.click('#agents-only');
    if (await page.evaluate(() => localStorage.getItem('graphbranch:agentsOnly'))) throw new Error('apagado sigue guardado');
  });
  await step(page, 'elegir a alguien en la red centra las listas en él; Enter lo suelta y el foco se queda en su nodo', async () => {
    await page.click('#pause-btn'); // la demo quieta: lo que se cuenta no cambia a mitad
    try {
      const node = page.locator('#agents .ag-net .ag-n[data-key^="a:claude:"]').first();
      const key = await node.getAttribute('data-key');
      await node.locator('.ag-node').click(); // en su figura: el centro del grupo cae entre ella y su rótulo
      const r = await page.evaluate((key) => ({
        chip: (document.querySelector('#ag-focus .ag-focus-name')?.textContent || '').replace(/[⁨⁩]/g, ''),
        pressed: document.querySelector(`#agents .ag-n[data-key="${CSS.escape(key)}"]`)?.getAttribute('aria-pressed'),
        pairs: [...document.querySelectorAll('#ag-pairs .hl-main')].map((x) => x.textContent.replace(/[⁨⁩]/g, '')),
        focus: document.activeElement?.getAttribute('data-key'),
      }), key);
      if (!/^Solo con Claude Code · sesión \w{6}/.test(r.chip) || r.pressed !== 'true') throw new Error(`elegir: «${r.chip}», aria-pressed ${r.pressed}`);
      if (!r.pairs.length || r.pairs.some((p) => !p.includes('sesión'))) throw new Error('las listas no se centraron en la sesión elegida: ' + r.pairs.join(' | '));
      if (r.focus !== key) throw new Error(`el foco quedó en ${r.focus}`);
      await page.keyboard.press('Enter');
      if (await page.locator('#ag-focus').count()) throw new Error('Enter no soltó al participante elegido');
    } finally {
      await page.click('#pause-btn'); // la demo sigue como estaba, también si algo falló
    }
  });
  await step(page, 'el enjambre: los indicadores, la corteza con sus cortes y su ficha, el ingreso de tareas, el hilo, el ritmo, las barras, el log y el reloj', async () => {
    await page.waitForSelector('#sw-cortex .sw-viz .sw-label', { timeout: T(5000) }).catch(() => {
      throw new Error('la corteza no llegó al tablero');
    });
    const r = await page.evaluate(() => {
      const d = document.querySelector('#agents');
      return {
        kpis: d.querySelectorAll('#sw-kpis .sw-kpi').length,
        sparks: d.querySelectorAll('#sw-kpis .sw-spark').length,
        gl: !!d.querySelector('#sw-cortex .sw-canvas'),
        flat: !!d.querySelector('#sw-cortex .sw-stage.is-flat'),
        labels: [...d.querySelectorAll('#sw-cortex .sw-label')].map((b) => (b.getAttribute('aria-label') || '').replace(/[⁨⁩]/g, '')),
        caps: [...d.querySelectorAll('#sw-cortex .sw-slice figcaption')].map((x) => x.textContent),
        drawn: [...d.querySelectorAll('#sw-cortex .sw-slice canvas')].filter((c) => c.width > 0 && c.height > 0).length,
        insp: d.querySelector('#sw-insp dl')?.textContent || '',
        tasks: d.querySelectorAll('#sw-ingest li').length,
        routed: d.querySelector('#sw-ingest h3 .hl-n')?.textContent || '',
        tabs: d.querySelectorAll('#sw-thread .sw-tab[data-pick]').length,
        msgs: d.querySelectorAll('#sw-thread .sw-msg').length,
        rate: d.querySelectorAll('#sw-rate svg .sw-rate-l, #sw-rate svg .sw-rate-p').length,
        bars: d.querySelectorAll('#sw-per .sw-bar-fill').length,
        log: d.querySelectorAll('#sw-log li').length,
        clock: document.querySelector('#agents-clock').textContent,
      };
    });
    if (r.kpis !== 7 || r.sparks < 2) throw new Error(`los indicadores: ${r.kpis} y ${r.sparks} curvas`);
    if (!r.gl && !r.flat) throw new Error('la corteza no se dibujó ni en 3D ni como lista');
    if (r.labels.length < 3 || r.labels.some((x) => !/ · (escribe|integra|revisa|comenta)$/.test(x))) throw new Error('los rótulos de la corteza no dicen quién es y su rol: ' + r.labels.join(' | '));
    if (r.caps.length !== 3 || !r.caps.every((x) => /^(Axial|Coronal|Sagital) · [xyz] [+−]\d\.\d\d$/.test(x))) throw new Error('los cortes: ' + r.caps.join(' | '));
    if (r.drawn !== 3) throw new Error(`se dibujaron ${r.drawn} de 3 cortes`);
    if (!/Rol/.test(r.insp)) throw new Error('la ficha no dice el rol: ' + r.insp);
    if (!r.tasks || !/^\d+\/\d+ con un agente$/.test(r.routed)) throw new Error(`el ingreso de tareas: ${r.tasks} filas, «${r.routed}»`);
    if (!r.tabs || !r.msgs) throw new Error(`el hilo: ${r.tabs} pestañas y ${r.msgs} mensajes`);
    if (r.rate !== 2 || !r.bars || !r.log) throw new Error(`el ritmo (${r.rate} series), las barras (${r.bars}) o el log (${r.log})`);
    if (!/\d\d:\d\d:\d\d/.test(r.clock)) throw new Error('el reloj del tablero: ' + JSON.stringify(r.clock));
  });
  await step(page, 'elegir a alguien en la corteza (o en una pestaña del hilo) lo elige en todo el tablero, el foco se queda ahí y Enter lo suelta', async () => {
    await page.click('#pause-btn'); // la demo quieta: lo que se cuenta no cambia a mitad
    try {
      const label = page.locator('#sw-cortex .sw-label[data-key^="a:claude:"]').first();
      const key = await label.getAttribute('data-key');
      await label.focus();
      await page.keyboard.press('Enter');
      const r = await page.evaluate((key) => ({
        chip: (document.querySelector('#ag-focus .ag-focus-name')?.textContent || '').replace(/[⁨⁩]/g, ''),
        pressed: document.querySelector(`#sw-cortex .sw-label[data-key="${CSS.escape(key)}"]`)?.getAttribute('aria-pressed'),
        focus: document.activeElement?.dataset?.key,
        tab: document.querySelector('#sw-thread .sw-tab.on')?.dataset.pick,
        insp: (document.querySelector('#sw-insp .sw-insp-name')?.textContent || '').replace(/[⁨⁩]/g, ''),
      }), key);
      if (!/^Solo con Claude Code · sesión \w{6}/.test(r.chip) || r.pressed !== 'true') throw new Error(`elegir en la corteza: «${r.chip}», aria-pressed ${r.pressed}`);
      if (r.focus !== key) throw new Error(`el foco quedó en ${r.focus}`);
      if (r.tab !== key || !/^Claude Code · sesión \w{6}$/.test(r.insp)) throw new Error(`el hilo (${r.tab}) o la ficha («${r.insp}») no siguieron al elegido`);
      await page.keyboard.press('Enter');
      if (await page.locator('#ag-focus').count()) throw new Error('Enter no soltó al elegido desde la corteza');
      const tab = page.locator('#sw-thread .sw-tab[data-pick]').nth(1);
      const pick = await tab.getAttribute('data-pick');
      await tab.click();
      const t = await page.evaluate(() => ({ on: document.querySelector('#sw-thread .sw-tab.on')?.dataset.pick, focus: document.activeElement?.dataset?.pick, chip: !!document.querySelector('#ag-focus') }));
      if (t.on !== pick || t.focus !== pick || !t.chip) throw new Error(`la pestaña del hilo: ${JSON.stringify(t)} (se esperaba ${pick})`);
      await page.click('#ag-focus-clear');
    } finally {
      await page.click('#pause-btn'); // la demo sigue como estaba, también si algo falló
    }
  });
  await step(page, 'a 320 px el tablero de agentes, con el enjambre, no se desborda hacia el lado (en español y en tamil)', async () => {
    const back = page.url();
    await page.setViewportSize({ width: 320, height: 640 });
    try {
      for (const lang of ['es', 'ta', 'de']) {
        await page.goto(`${base}/index.html?lang=${lang}&agents=1`);
        await loaded(page);
        await page.waitForSelector('#agents:not([hidden]) #sw-kpis', { timeout: T(5000) });
        const m = await page.evaluate(() => ({ board: document.querySelector('#agents').scrollWidth - document.querySelector('#agents').clientWidth, doc: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
        if (m.board > 1 || m.doc > 1) throw new Error(`[${lang}] a 320 px se desborda: tablero ${m.board}px, página ${m.doc}px`);
      }
    } finally {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(back);
      await loaded(page);
      await page.waitForSelector('#agents:not([hidden]) .ag-net', { timeout: T(5000) });
    }
  });
  await step(page, 'en la corteza, un rótulo lejano se lee y el que se enfoca queda encima del que lo tapaba; a 320 px, la red que se desplaza recibe el foco con su nombre', async () => {
    const r = await page.evaluate(() => {
      const host = document.querySelector('#sw-cortex .sw-labels');
      const mk = (cls, text) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `sw-label ${cls}`;
        b.innerHTML = `<b>${text}</b><span>escribe</span>`;
        b.style.transform = 'translate(20px, 20px)';
        b.style.transition = 'none';
        host.append(b);
        return b;
      };
      const oculto = mk('is-hidden is-far', 'Tapado');
      const encima = mk('', 'El que lo tapa');
      const at = () => {
        const q = oculto.getBoundingClientRect();
        return document.elementsFromPoint(q.left + 8, q.top + 8).find((x) => x.closest('.sw-label'))?.closest('.sw-label') === oculto;
      };
      host.scrollIntoView({ block: 'center' });
      oculto.focus({ focusVisible: true, preventScroll: true });
      oculto.style.pointerEvents = 'auto'; // escondido no recibe el puntero; aquí solo se mira quién queda arriba
      const out = { arriba: at(), op: getComputedStyle(oculto).opacity };
      oculto.blur();
      const lejos = mk('is-far', 'Lejos');
      out.lejos = getComputedStyle(lejos).opacity;
      out.wide = document.querySelectorAll('#agents .ab-scroll[tabindex]').length;
      for (const b of [oculto, encima, lejos]) b.remove();
      return out;
    });
    if (!r.arriba || r.op !== '1') throw new Error('el rótulo enfocado quedó debajo de otro: ' + JSON.stringify(r));
    if (r.lejos !== '1') throw new Error(`el texto de un rótulo lejano se atenúa al ${r.lejos}: su rol baja de 4,5:1`);
    if (r.wide) throw new Error('lo que cabe entero no necesita una parada del tabulador');
    await page.setViewportSize({ width: 320, height: 640 });
    try {
      await page
        .waitForFunction(() => {
          const b = document.querySelector('#ag-net .ab-scroll');
          return b && b.tabIndex === 0 && b.getAttribute('role') === 'region' && !!b.getAttribute('aria-label');
        }, null, { timeout: T(3000) })
        .catch(() => {
          throw new Error('a 320 px la red se desplaza de lado y el teclado no llega a ella');
        });
      const left = await page.evaluate(() => {
        const b = document.querySelector('#ag-net .ab-scroll');
        b.focus();
        return document.activeElement === b && b.getAttribute('aria-label');
      });
      if (!left) throw new Error('la red no toma el foco');
    } finally {
      await page.setViewportSize({ width: 1280, height: 800 });
    }
  });
  await step(page, 'en modo TV el tablero de agentes entra entero en la pantalla: entrar desde la vista lo conserva, el robot de la barra y la A pasan al grafo y vuelven, y al salir queda la vista de antes sin guardar nada', async () => {
    const st = () =>
      page.evaluate(() => ({
        tv: document.documentElement.classList.contains('tv'),
        agents: !document.querySelector('#agents').hidden,
        bar: document.querySelector('#tv-bar').parentNode.classList.contains('ab-head') ? 'tablero' : document.querySelector('#tv-bar').parentNode.classList.contains('graph-stage') ? 'grafo' : 'otro',
        pressed: document.querySelector('#tv-agents').getAttribute('aria-pressed'),
        focus: document.activeElement?.id || document.activeElement?.tagName,
        stored: localStorage.getItem('graphbranch:agentsView'),
      }));
    // cada cambio de pantalla es inmediato (el clic o la tecla lo hacen en el momento)
    const want = async (what, ok) => {
      const s = await st();
      if (!ok(s)) throw new Error(`${what}: ${JSON.stringify(s)}`);
    };
    const before = await st();
    if (!before.agents) throw new Error('la vista de agentes no estaba abierta');
    try {
      await page.click('#tv-btn'); // el botón TV se ve también en la vista de agentes
      await page.waitForFunction(() => document.documentElement.classList.contains('tv'), null, { timeout: T(5000) });
      await want('al entrar desde la vista de agentes', (s) => s.agents && s.bar === 'tablero' && s.pressed === 'true' && s.focus === 'graph-panel');
      const fit = await page.evaluate(() => {
        const shown = (sel) => !!document.querySelector(sel)?.getClientRects().length;
        const b = document.querySelector('#agents');
        const stage = document.querySelector('#sw-cortex .sw-stage')?.getBoundingClientRect();
        const card = document.querySelector('#sw-cortex-card')?.getBoundingClientRect();
        return {
          over: b.scrollHeight - b.clientHeight,
          page: document.documentElement.scrollHeight - document.documentElement.clientHeight,
          shown: ['#sw-kpis', '#sw-cortex-card', '#ag-recent', '#sw-log', '#tv-agents'].filter((x) => !shown(x)),
          hidden: ['.ab-switches', '.ab-help', '#ag-net', '#ag-time', '#ag-spend', '#sw-thread'].filter(shown),
          cortex: stage && card ? Math.round(card.bottom - stage.bottom) : null,
        };
      });
      if (fit.over > 1 || fit.page > 1) throw new Error(`el tablero no entra en la pantalla: se desplaza ${fit.over}px (la página, ${fit.page}px)`);
      if (fit.shown.length || fit.hidden.length) throw new Error(`en TV faltan ${fit.shown.join(', ') || 'nada'} y sobran ${fit.hidden.join(', ') || 'nada'}`);
      if (fit.cortex == null || fit.cortex < 0) throw new Error(`la corteza se sale de su tarjeta (${fit.cortex}px)`);
      await page.click('#tv-agents');
      await want('el robot de la barra vuelve al grafo', (s) => s.tv && !s.agents && s.bar === 'grafo' && s.pressed === 'false' && s.focus === 'graph3d');
      await page.keyboard.press('a');
      await want('la A vuelve al tablero', (s) => s.tv && s.agents && s.bar === 'tablero' && s.pressed === 'true');
      await page.keyboard.press('a');
      await want('la A pasa otra vez al grafo', (s) => s.tv && !s.agents && s.bar === 'grafo');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.documentElement.classList.contains('tv'), null, { timeout: T(5000) });
      await want('al salir queda la vista de agentes, como antes de entrar', (s) => s.agents && s.bar === 'tablero' && s.focus === 'tv-btn' && s.stored === before.stored);
      if (new URL(page.url()).searchParams.has('tv')) throw new Error('la URL sigue con ?tv');
    } finally {
      if (await page.evaluate(() => document.documentElement.classList.contains('tv'))) await page.keyboard.press('Escape');
    }
  });
  await step(page, 'plegar las partes del tablero: cada una lleva su flecha, los indicadores y lo último quedan en su título, se recuerda al rehacerse y al volver, y el título las despliega', async () => {
    const fold = () =>
      page.evaluate(() => {
        const secs = [...document.querySelectorAll('#agents-body section.ab-card[id], #agents-body section.ab-kpis[id]')];
        const one = (id) => {
          const sec = document.getElementById(id);
          const b = sec?.querySelector(':scope > h3 > .ab-fold');
          const body = sec?.querySelector(':scope > .ab-fold-body');
          return { expanded: b?.getAttribute('aria-expanded'), controls: !!body && b?.getAttribute('aria-controls') === body.id, label: b?.getAttribute('aria-label') || '', shown: !!body?.querySelector('*')?.getClientRects().length, title: !!sec?.querySelector(':scope > h3')?.getClientRects().length, folded: !!sec?.classList.contains('is-folded'), h: Math.round(sec?.getBoundingClientRect().height || 0) };
        };
        return {
          missing: secs.filter((s) => !s.querySelector(':scope > h3 > button.ab-fold')).map((s) => s.id),
          count: secs.length,
          kpis: one('sw-kpis-sec'),
          recent: one('ag-recent'),
          tiles: !!document.querySelector('#sw-kpis')?.getClientRects().length,
          saved: localStorage.getItem('graphbranch:agentsFolded'),
          focus: document.activeElement?.closest?.('section')?.id || null,
          text: document.querySelector('#agents-body').textContent,
        };
      });
    const open = await fold();
    if (open.missing.length || open.count < 10) throw new Error(`partes del tablero sin su flecha: ${open.missing.join(', ') || 'ninguna'} (de ${open.count})`);
    if (open.kpis.expanded !== 'true' || !open.kpis.controls || !open.tiles || open.recent.expanded !== 'true' || !open.recent.shown) throw new Error('desplegado al empezar: ' + JSON.stringify(open));
    if (!/^Ocultar o mostrar: Indicadores$/.test(open.kpis.label) || !/^Ocultar o mostrar: Lo último$/.test(open.recent.label)) throw new Error(`el nombre de la flecha: «${open.kpis.label}», «${open.recent.label}»`);
    if (/undefined|NaN|agents\.|swarm\./.test(open.text)) throw new Error('texto sin resolver: ' + open.text.slice(0, 160));
    await page.click('#sw-kpis-sec .ab-fold');
    await page.click('#ag-recent .ab-fold');
    const shut = await fold();
    if (shut.kpis.expanded !== 'false' || shut.tiles || !shut.kpis.title || shut.recent.expanded !== 'false' || shut.recent.shown || !shut.recent.title) throw new Error('plegar los indicadores y lo último: ' + JSON.stringify(shut));
    if (!(shut.recent.h < open.recent.h / 2) || shut.focus !== 'ag-recent') throw new Error(`lo último plegado mide ${shut.recent.h}px (antes ${open.recent.h}px) y el foco quedó en ${shut.focus}`);
    if (JSON.stringify(JSON.parse(shut.saved || '[]').sort()) !== '["ag-recent","sw-kpis-sec"]') throw new Error('no se recuerda lo plegado: ' + shut.saved);
    // el tablero se rehace entero (solo entre agentes, y de vuelta): lo plegado sigue plegado
    await page.click('#agents-only');
    await page.click('#agents-only');
    const redone = await fold();
    if (redone.kpis.expanded !== 'false' || redone.tiles || redone.recent.shown) throw new Error('al rehacerse el tablero se desplegó: ' + JSON.stringify(redone));
    // y al volver a la página
    await page.reload();
    await loaded(page);
    await page.waitForSelector('#agents:not([hidden]) #sw-kpis-sec .ab-fold', { timeout: T(5000) });
    const back = await fold();
    if (back.kpis.expanded !== 'false' || back.tiles || back.recent.expanded !== 'false') throw new Error('al volver no abre plegado: ' + JSON.stringify(back));
    await page.click('#sw-kpis-sec > h3');
    await page.click('#ag-recent > h3');
    const reopened = await fold();
    if (reopened.kpis.expanded !== 'true' || !reopened.tiles || reopened.recent.expanded !== 'true' || !reopened.recent.shown || reopened.saved !== null) throw new Error('desplegar con el título: ' + JSON.stringify(reopened));
  });
  await step(page, 'en modo TV también se pliegan: lo último cede su alto al log, la actividad queda en una franja y el tablero sigue entrando en la pantalla; al salir, todo desplegado otra vez', async () => {
    const tvState = () =>
      page.evaluate(() => {
        const r = (sel) => document.querySelector(sel)?.getBoundingClientRect();
        const b = document.querySelector('#agents');
        return {
          tv: document.documentElement.classList.contains('tv'),
          arrows: [...document.querySelectorAll('#sw-kpis-sec .ab-fold, #sw-cortex-card .ab-fold, #ag-recent .ab-fold, #sw-log .ab-fold, #feed-fold')].filter((x) => x.getClientRects().length).length,
          log: Math.round(r('#sw-log')?.height || 0),
          recent: Math.round(r('#ag-recent')?.height || 0),
          feed: Math.round(r('#feed-panel')?.width || 0),
          board: Math.round(b.getBoundingClientRect().width),
          over: b.scrollHeight - b.clientHeight,
          page: document.documentElement.scrollHeight - document.documentElement.clientHeight,
          feedFolded: localStorage.getItem('graphbranch:feedFolded'),
          agentsFolded: localStorage.getItem('graphbranch:agentsFolded'),
        };
      });
    try {
      await page.click('#tv-btn');
      await page.waitForFunction(() => document.documentElement.classList.contains('tv') && !document.querySelector('#agents').hidden, null, { timeout: T(5000) });
      const before = await tvState();
      if (before.arrows !== 5) throw new Error(`en TV se ven ${before.arrows} de 5 flechas de plegar (indicadores, corteza, lo último, log y actividad)`);
      await page.click('#ag-recent .ab-fold');
      const noRecent = await tvState();
      if (!(noRecent.log > before.log + 40) || !(noRecent.recent < before.recent / 2)) throw new Error(`plegar lo último en TV: el log pasó de ${before.log} a ${noRecent.log}px y lo último de ${before.recent} a ${noRecent.recent}px`);
      await page.click('#feed-fold');
      const noFeed = await tvState();
      if (!(noFeed.feed < before.feed / 2) || !(noFeed.board > before.board + 100) || noFeed.feedFolded !== 'true') throw new Error(`plegar la actividad en TV: ${JSON.stringify({ before, noFeed })}`);
      if (noFeed.over > 1 || noFeed.page > 1) throw new Error(`con lo plegado el tablero no entra en la pantalla: se desplaza ${noFeed.over}px (la página, ${noFeed.page}px)`);
      await page.click('#feed-fold');
      await page.click('#ag-recent .ab-fold');
      const again = await tvState();
      if (Math.abs(again.log - before.log) > 2 || Math.abs(again.feed - before.feed) > 2 || again.feedFolded !== null || again.agentsFolded !== null) throw new Error(`desplegar en TV no dejó todo como estaba: ${JSON.stringify({ before, again })}`);
    } finally {
      if (await page.evaluate(() => document.documentElement.classList.contains('tv'))) await page.keyboard.press('Escape');
    }
  });
  await step(page, 'el gasto: el diálogo de claves rechaza una dirección de OmniRoute que no es http(s) y se cierra sin guardar', async () => {
    await page.click('#spend-connect');
    await page.waitForSelector('#spend-keys[open]', { timeout: T(3000) });
    await page.fill('#spend-omniroute-url', 'javascript:alert(1)');
    await page.click('#spend-form button[type=submit]');
    const r = await page.evaluate(() => ({ open: document.querySelector('#spend-keys').open, valid: document.querySelector('#spend-omniroute-url').checkValidity() }));
    if (!r.open || r.valid) throw new Error(`una dirección javascript: se aceptó (abierto ${r.open}, válida ${r.valid})`);
    await page.click('#spend-cancel');
    const stored = await page.evaluate(() => Object.keys(localStorage).concat(Object.keys(sessionStorage)).filter((k) => k.includes('spend:')));
    if (stored.length) throw new Error('cancelar dejó claves guardadas: ' + stored.join(', '));
  });
  await step(page, 'una fila lleva a su commit y vuelve al grafo; el botón de arriba entra y sale de la vista y agents= sale de la URL', async () => {
    await page.click('#ag-list button.hl-row[data-sha]');
    await page.waitForFunction(() => document.querySelector('#agents').hidden && !location.search.includes('agents='), null, { timeout: T(3000) }).catch(() => {});
    const back = await page.evaluate(() => ({ hidden: document.querySelector('#agents').hidden, url: location.search, stage: getComputedStyle(document.querySelector('.graph-stage')).display }));
    if (!back.hidden || back.stage === 'none') throw new Error('la fila no volvió al grafo');
    if (back.url.includes('agents=')) throw new Error('volver al grafo deja agents= en la URL');
    await clickMas(page, '#agents-btn');
    if (await page.evaluate(() => document.querySelector('#agents').hidden || document.querySelector('#agents-btn').getAttribute('aria-pressed') !== 'true')) throw new Error('el botón de arriba no abrió la vista');
    await clickMas(page, '#agents-btn');
    if (!(await page.evaluate(() => document.querySelector('#agents').hidden))) throw new Error('el botón de arriba no volvió al grafo');
  });
  await step(page, 'la ficha de un commit de agente dice cuál es, con su modelo y su sesión (2D)', async () => {
    await page.click('#pause-btn'); // la demo quieta: el commit elegido no se mueve mientras se lo busca
    await page.click('#view-2d');
    // el commit sale de la lista de agentes (el último de una sesión de Claude Code), no de las etiquetas de rama: con la
    // demo viva, la rama de las sesiones se fusiona y se borra, y en 3 de 8 corridas ninguna etiqueta a la vista quedaba
    // en un commit de agente (iteración 291)
    const openAgents = async () => (await page.evaluate(() => document.querySelector('#agents').hidden)) && clickMas(page, '#agents-btn');
    await openAgents();
    const rows = page.locator('#ag-list button.hl-row[data-sha]', { hasText: 'Claude Code' });
    await rows.first().waitFor({ timeout: T(5000) });
    const shas = await rows.evaluateAll((bs) => bs.map((b) => b.dataset.sha));
    // el último commit de una sesión puede haber quedado fuera de toda rama (la demo también hace force push) y el grafo
    // no lo dibuja: se prueba con la sesión siguiente
    let sha = '';
    let node = null;
    for (const s of shas) {
      await openAgents();
      await page.locator(`#ag-list button.hl-row[data-sha="${s}"]`).first().click(); // vuelve al grafo 2D y lo lleva a ese commit
      node = await page
        .waitForFunction((x) => [...document.querySelectorAll('#graph svg .node:not(.exit)')].find((n) => n.__sha === x && n.getClientRects().length), s, { timeout: T(3000) })
        .catch(() => null);
      if (node) {
        sha = s;
        break;
      }
    }
    if (!node) throw new Error(`el grafo 2D no dibuja ningún commit de Claude Code de la lista de agentes (${shas.map((s) => s.slice(0, 7)).join(', ')})`);
    await node.evaluate((n) => n.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    const tip = await page.waitForSelector('#graph .tip:not([hidden]) .tip-agent', { timeout: T(3000) }).then((x) => x.textContent(), () => '');
    await page.focus('#graph');
    await page.keyboard.press('Escape');
    if (!/^Agente: Claude Code · Opus 5\.5 · sesión \w{6}$/.test(tip)) throw new Error(`la ficha del commit ${sha.slice(0, 7)} de Claude Code no dice su agente: ${JSON.stringify(tip)}`);
    await page.click('#pause-btn');
  });
  await step(page, 'interacciones en el grafo (?interactions=1): en 2D, el marco de cada commit de agente, los arcos y las insignias, con su leyenda', async () => {
    await page.goto(`${base}/index.html?lang=es&interactions=1`);
    await loaded(page);
    await page.click('#pause-btn'); // la demo quieta: lo que se cuenta no cambia a mitad
    await page.click('#view-2d');
    await page.waitForSelector('#graph .ag-arc', { timeout: T(5000) }).catch(() => {
      throw new Error('?interactions=1 no dibujó ningún arco en el grafo 2D');
    });
    const r = await page.evaluate(() => {
      const plain = (x) => x.textContent.replace(/[⁨⁩]/g, '');
      const key = document.querySelector('#ag-key');
      return {
        key: !key.hidden && key.getBoundingClientRect().height > 0,
        rows: [...key.querySelectorAll('.agk-name')].map(plain),
        locate: key.querySelectorAll('button.agk-row[data-sha]').length,
        text: key.textContent,
        rings: document.querySelectorAll('#graph .node .ag-ring').length,
        arcs: [...document.querySelectorAll('#graph .ag-arc title')].map(plain),
        pins: [...document.querySelectorAll('#graph .ag-pin title')].map(plain),
        heads: document.querySelectorAll('#graph .ag-arc .ag-head').length,
        checked: document.querySelector('#agents-graph').checked,
        url: location.search,
      };
    });
    if (!r.key) throw new Error('la leyenda de las interacciones no se ve');
    if (r.rings < 3) throw new Error(`solo ${r.rings} commits de agente llevan su marco`);
    if (!r.arcs.some((x) => /^Claude Code · sesión \w{6} continuó el trabajo de Claude Code · sesión \w{6}$/.test(x))) throw new Error('falta el arco de la sesión de Claude que retoma la rama de otra: ' + r.arcs.join(' | '));
    if (r.heads !== r.arcs.length) throw new Error(`${r.arcs.length} arcos y ${r.heads} puntas de flecha`);
    if (!r.pins.some((x) => /^GitHub Copilot revisó el PR de Claude Code · #\d+$/.test(x))) throw new Error('falta la insignia de la revisión de Copilot: ' + r.pins.join(' | '));
    if (r.arcs.some((x) => !/Claude Code|Copilot|Dependabot/.test(x))) throw new Error('un arco entre dos personas: ' + r.arcs.join(' | '));
    if (!r.rows.some((x) => /^Claude Code · sesión \w{6}$/.test(x)) || !r.rows.includes('GitHub Copilot')) throw new Error('la leyenda: ' + r.rows.join(' | '));
    if (!r.locate) throw new Error('ninguna fila de la leyenda lleva a su commit');
    if (/undefined|NaN|agents\./.test(r.text)) throw new Error('texto sin resolver en la leyenda: ' + r.text.slice(0, 160));
    if (!r.checked || !r.url.includes('interactions=1')) throw new Error(`el interruptor (${r.checked}) o la URL (${r.url})`);
  });
  await step(page, 'interacciones en el grafo: en 3D, los cubos, los arcos y las insignias; la ficha de un commit las dice', async () => {
    await page.click('#view-3d');
    // sin WebGL no hay lienzo: la app se queda en la 2D, que ya se miró
    if ((await page.locator('#graph3d canvas').count()) > 0) {
      const seen = await page
        .waitForFunction(() => document.querySelector('#graph3d')?.dataset.agents?.split(' ').map(Number), null, { timeout: T(5000) })
        .then((h) => h.jsonValue(), () => null);
      if (!seen) throw new Error('la vista 3D no dibujó las interacciones');
      const [arcs, pins, boxes] = seen;
      if (arcs < 1 || pins < 1 || boxes < 3) throw new Error(`en 3D: ${arcs} arcos, ${pins} insignias y ${boxes} cubos`);
    }
    // la ficha (la misma en 2D y 3D: graph.js tipHTML) de la punta del PR de la app de Claude dice quién lo revisó
    await page.click('#view-2d');
    await page.focus('#graph');
    await page.keyboard.press('End');
    await page.waitForTimeout(500);
    let tip = '';
    for (const h of await page.$$('#graph svg .head[role=button]:not(.exit)')) {
      if (!(await h.isVisible())) continue;
      await h.focus();
      await page.keyboard.press('Enter');
      tip = await page.waitForSelector('#graph .tip:not([hidden]) .tip-ag', { timeout: T(800) }).then((x) => x.textContent(), () => '');
      await page.keyboard.press('Escape');
      if (tip) break;
    }
    if (!/ (continuó|fusionó|revisó|comentó) /.test(tip)) throw new Error('ninguna ficha de rama dice sus interacciones: ' + JSON.stringify(tip));
  });
  await step(page, 'pasar por un agente de la leyenda enciende sus interacciones en el grafo y deja tenues las demás', async () => {
    await page.hover('#ag-key-body .agk-row[data-key]');
    const r = await page.evaluate(() => ({ dim: document.querySelectorAll('#graph .ag-arc.ag-dim, #graph .ag-pin.ag-dim').length, hot: document.querySelectorAll('#graph .ag-arc.ag-hot, #graph .ag-pin.ag-hot').length }));
    if (!r.hot || !r.dim) throw new Error(`la leyenda no ilumina: ${r.hot} encendidas y ${r.dim} tenues`);
    await page.mouse.move(5, 5);
    await page.waitForFunction(() => !document.querySelector('#graph .ag-dim'), null, { timeout: T(2000) }).catch(() => {
      throw new Error('al salir de la leyenda las interacciones siguen tenues');
    });
  });
  await step(page, 'solo entre agentes vale también en el grafo; × quita las interacciones, el foco no se pierde y se olvida', async () => {
    await page.click('#view-agents');
    await page.waitForSelector('#agents:not([hidden])', { timeout: T(3000) });
    await page.click('#agents-only');
    // el grafo no se ve: la paleta no ofrece guardarlo; al volver a él, sí
    const guardar = async () => {
      await page.keyboard.press('Control+k');
      await page.waitForSelector('#cmdk[open]', { timeout: T(3000) });
      await page.fill('#cmdk-input', 'SVG');
      const n = await page.evaluate(() => [...document.querySelectorAll('#cmdk .ck-opt')].filter((o) => /SVG/.test(o.textContent)).length);
      await page.keyboard.press('Escape');
      await page.waitForSelector('#cmdk:not([open])', { state: 'attached', timeout: T(3000) });
      return n;
    };
    if (await guardar()) throw new Error('con los agentes a la vista, la paleta ofrece guardar el grafo');
    await page.click('#view-2d');
    if (!(await guardar())) throw new Error('de vuelta en el grafo, la paleta no ofrece guardarlo en SVG');
    const only = await page.evaluate(() => [...document.querySelectorAll('#graph .ag-arc title, #graph .ag-pin title')].map((x) => x.textContent.replace(/[⁨⁩]/g, '')));
    const both = /^(Claude Code|GitHub Copilot|Dependabot)\b.* (continuó|fusionó|revisó|comentó) .*(Claude Code|GitHub Copilot|Dependabot)/;
    if (!only.length || only.some((x) => !both.test(x))) throw new Error('solo entre agentes, en el grafo: ' + only.join(' | '));
    await page.evaluate(() => localStorage.removeItem('graphbranch:agentsOnly'));
    await page.click('#ag-key-close');
    await page.waitForTimeout(300);
    const off = await page.evaluate(() => ({
      key: document.querySelector('#ag-key').hidden,
      left: document.querySelectorAll('#graph .ag-arc, #graph .ag-pin, #graph .ag-ring').length,
      url: location.search,
      stored: localStorage.getItem('graphbranch:agentGraph'),
      checked: document.querySelector('#agents-graph').checked,
      focus: document.activeElement === document.body ? 'body' : document.activeElement?.id || document.activeElement?.className,
    }));
    if (!off.key || off.left || off.checked) throw new Error(`× dejó la leyenda (${!off.key}), ${off.left} marcas o el interruptor (${off.checked})`);
    if (off.url.includes('interactions=') || off.stored) throw new Error(`× dejó interactions= en la URL (${off.url}) o guardado (${off.stored})`);
    if (off.focus === 'body') throw new Error('al quitar las interacciones el foco cayó a <body>');
    await page.click('#pause-btn');
  });
  await page.context().close();
}

if (seccion(`Celular (390×844), ${langs.length} idiomas`))
{
  const page = await openPage(phone);
  for (const lang of langs) {
    await step(page, `${lang}: carga sin desbordar`, async () => {
      await page.goto(`${base}/index.html?lang=${lang}`);
      await loaded(page);
      const over = await noOverflow(page);
      if (over > 1) throw new Error(`la página es ${over}px más ancha que la pantalla`);
    });
  }
  await page.context().close();
}

sinContextos();
await browser?.close();
server.close();

if (!corridas.length) {
  console.log(`\nNinguna sección coincide con ${[...solo, ...exactas].join(', ')} (node tools/smoke.mjs --secciones las lista).`);
  process.exit(2);
}
if (listar) process.exit(0);
if (failures) {
  console.log(`\n${failures} fallo(s).`);
  for (const [titulo, pasos] of conFallos) {
    console.log(`§ ${titulo}`);
    for (const paso of pasos) console.log(`· ${paso}`);
  }
  process.exit(1);
}
console.log(pedidas ? `\nTodo bien (${corridas.length} de las secciones: ${corridas.join(' · ')}).` : '\nTodo bien.');
