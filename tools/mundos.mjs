#!/usr/bin/env node
/* Capturas de los mundos 3D para la puerta visual (el método de la skill mundo-procedural de skillsf99: un crítico que
   solo ve las imágenes, siempre de las mismas poses y con los mismos datos, para que dos rondas se puedan comparar).

     node tools/mundos.mjs                         el bosque de la vista conjunta, tema claro y oscuro (seis poses de
                                                   arriba y dos a pie)
     node tools/mundos.mjs --salida DIR            dónde quedan los PNG (por defecto, graphbranch-mundos en el temporal)
     node tools/mundos.mjs --tamano 1600x1000      el tamaño de la ventana (el de las capturas)
     node tools/mundos.mjs --valle                 además, el valle de la vista 3D de un repo (tres poses por tema)
     node tools/mundos.mjs --solo-valle            solo el valle

   Sirve la app, simula la API de GitHub con cinco repos de tamaños muy distintos (de una semilla de 40 KB y una rama a
   una secuoya de 2 GB y 60 ramas), abre la vista conjunta en 3D y saca seis poses fijas por tema, más una secuencia de
   cuadros con la escena girando (para ver parpadeos). No mide rendimiento: sin GPU real (este Chromium dibuja con
   SwiftShader) un tiempo de cuadro no vale, así que esa puerta queda para una máquina con GPU.

   Sale con 0 si sacó todo, con 1 si la página tuvo errores y con 2 si una captura salió de un solo color. Necesita
   Playwright con Chromium, como el smoke. */
import http from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { conTarjeta } from './tarjeta.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, fb) => {
  const i = process.argv.indexOf(name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fb;
};
const OUT = arg('--salida', join(tmpdir(), 'graphbranch-mundos'));
const [W, H] = arg('--tamano', '1600x1000').split('x').map(Number);
const VALLE = process.argv.includes('--valle');
const SOLO_VALLE = process.argv.includes('--solo-valle');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

function serve() {
  const server = http.createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
    const file = join(root, path || 'index.html');
    if (!file.startsWith(root + sep) && file !== root) return res.writeHead(403).end();
    try {
      res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' }).end(await readFile(file));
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
    /* no está en el proyecto: el global */
  }
  try {
    return createRequire(join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'noop.js'))('playwright');
  } catch {
    console.error('Falta Playwright: npm i -g playwright && npx playwright install chromium');
    process.exit(2);
  }
}

/* ---------- la API simulada: repos de tamaños fijos (la misma «semilla» en cada corrida) ---------- */

/** Los repos del bosque: commits de la rama por defecto, ramas (cada una con sus commits) y tamaño en disco (KB, como
    lo da GitHub en `size`). Con estrellas, para que se note qué cifra manda en cada rasgo del árbol. */
const BOSQUE = [
  { full: 'o/semilla', main: 6, branches: 0, per: 0, size: 40, stars: 0 },
  { full: 'o/brote', main: 22, branches: 3, per: 4, size: 800, stars: 3 },
  { full: 'o/roble', main: 40, branches: 10, per: 8, size: 30_000, stars: 120 },
  { full: 'o/sauce', main: 40, branches: 25, per: 6, size: 210_000, stars: 900 },
  { full: 'o/secuoya', main: 40, branches: 60, per: 10, size: 2_100_000, stars: 15_000 },
];

function fakeGitHub(specs) {
  const repos = new Map();
  let n = 0;
  const t0 = Date.UTC(2026, 10, 1);
  const sha = (s) => createHash('sha1').update(s).digest('hex');
  for (const s of specs) {
    const r = { ...s, branches: new Map(), commits: new Map() };
    const commit = (branch, msg, parent) => {
      const id = sha(`${s.full}:${++n}`);
      const date = new Date(t0 + n * 3600e3).toISOString();
      r.commits.set(id, { sha: id, parents: parent ? [{ sha: parent }] : [], commit: { message: msg, author: { name: 'Ana', date }, committer: { date } }, html_url: `https://github.com/${s.full}/commit/${id}`, author: null });
      r.branches.set(branch, id);
      return id;
    };
    // como en un repo de verdad: la rama por defecto avanza todo el tiempo y cada rama sale de ella en algún punto y
    // suma sus commits poco después, mezclados en el tiempo con los de la rama por defecto
    const events = [];
    for (let i = 0; i < s.main; i++) events.push({ t: i, branch: 'main' });
    for (let b = 0; b < s.branches; b++) {
      const fork = Math.floor(1 + ((b * 0.618034 + 0.31) % 1) * Math.max(1, s.main - 2));
      const per = Math.max(1, s.per - (b % 4));
      for (let k = 0; k < per; k++) events.push({ t: fork + 0.2 + k * (0.3 + (b % 3) * 0.25), branch: `rama-${String(b + 1).padStart(2, '0')}`, fork });
    }
    events.sort((a, b) => a.t - b.t);
    const trunk = [];
    for (const e of events) {
      if (e.branch === 'main') trunk.push(commit('main', `commit ${trunk.length} de main`, trunk[trunk.length - 1]));
      else commit(e.branch, `commit de ${e.branch}`, r.branches.get(e.branch) || trunk[Math.min(e.fork, trunk.length - 1)]);
    }
    repos.set(s.full, r);
  }
  const route = (path, q) => {
    const m = path.match(/^\/repos\/([^/]+\/[^/]+)(\/.*)?$/);
    if (!m || !repos.has(m[1])) return { status: 404, body: { message: 'Not Found' } };
    const r = repos.get(m[1]);
    const [owner, name] = m[1].split('/');
    const rest = m[2] || '';
    if (!rest) return { body: { name, owner: { login: owner }, default_branch: 'main', html_url: `https://github.com/${m[1]}`, private: false, description: '', open_issues_count: 0, stargazers_count: r.stars, forks_count: 0, size: r.size } };
    if (rest === '/branches') return { body: [...r.branches].map(([b, s]) => ({ name: b, commit: { sha: s }, protected: false })) };
    if (rest === '/commits') {
      let s = r.branches.get(q.get('sha')) || q.get('sha');
      const out = [];
      while (s && r.commits.has(s) && out.length < Number(q.get('per_page') || 30)) {
        out.push(r.commits.get(s));
        s = r.commits.get(s).parents[0]?.sha;
      }
      return out.length ? { body: out } : { status: 404, body: { message: 'No commit found' } };
    }
    if (/^\/commits\/[^/]+\/check-runs$/.test(rest)) return { body: { total_count: 0, check_runs: [] } };
    return { body: [] };
  };
  return {
    handle: (req) => {
      const u = new URL(req.request().url());
      const { status = 200, body } = route(u.pathname, u.searchParams);
      return req.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'ETag, Link, X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, X-RateLimit-Resource', 'x-ratelimit-limit': '5000', 'x-ratelimit-remaining': '4900', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 3600), 'x-ratelimit-resource': 'core' },
        body: JSON.stringify(body),
      });
    },
  };
}

/* ---------- la página ---------- */

/** Antes de que cargue la app: guarda la escena que se crea (para poner la cámara a mano) y acorta la espera entre
    ciclos de la API simulada. Nada de esto toca el producto. */
const hooks = () => {
  const wait = () => {
    const GB = window.GB;
    if (!GB?.allspace || !GB?.Graph3D || !GB?.GitHubSource) return setTimeout(wait, 5);
    const create = GB.allspace.create;
    GB.allspace.create = (...a) => (window.__bosque = create(...a));
    // la vista 3D de un repo (el valle): una subclase que se guarda al crearse
    const G = GB.Graph3D;
    GB.Graph3D = class extends G {
      constructor(...a) {
        super(...a);
        window.__valle = this;
      }
    };
    const P = GB.GitHubSource.prototype;
    const next = P.nextDelay;
    P.nextDelay = function (...args) {
      return Math.min(1500, next.apply(this, args));
    };
  };
  wait();
};

/** Pone la cámara del bosque en una pose (posición y punto al que mira, en unidades de la escena), con la escena quieta
    y el tiempo de las animaciones fijo, y espera a que se dibuje. */
async function pose(page, p) {
  await page.evaluate(async (p) => {
    const s = window.__bosque;
    s.setHold(true);
    s.freeze?.(p.t ?? 10);
    s.goal = null;
    s.moved = true;
    if (p.walk) {
      // a pie: [x, z, hacia dónde mira, cuánto levanta la cabeza]
      s.setWalk(true);
      s.walkTo(...p.walk);
    } else {
      s.setWalk?.(false);
      s.controls.target.set(...p.target);
      s.camera.position.set(...p.pos);
      s.controls.update();
    }
    s.kick();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
  }, p);
}

/** ¿La captura tiene dibujo? Cuántos colores distintos (en 15 bits) tiene. */
async function colorsOf(page, png) {
  return page.evaluate(async (b64) => {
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
}

const { chromium } = await loadPlaywright();
const server = await serve();
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
await mkdir(OUT, { recursive: true });
const report = { tamano: `${W}x${H}`, capturas: [], errores: [] };
let flat = false;

async function forest(scheme) {
  const context = await browser.newContext({ viewport: { width: W, height: H }, colorScheme: scheme, reducedMotion: 'no-preference', deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on('pageerror', (e) => report.errores.push(`${scheme}: excepción: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && report.errores.push(`${scheme}: consola: ${m.text()}`));
  await page.route('https://api.github.com/**', fakeGitHub(BOSQUE).handle);
  await page.route('https://fonts.googleapis.com/**', (r) => r.fulfill({ contentType: 'text/css', body: '' }));
  await page.route('https://avatars.githubusercontent.com/**', (r) => r.abort());
  await page.route('https://api.scorecard.dev/**', (r) => r.abort());
  await page.addInitScript(hooks);
  const qs = BOSQUE.map((r) => `repo=${r.full}`).join('&');
  await page.goto(`${base}/index.html?lang=es&${qs}&all=3d`);
  await page.waitForSelector('#all-space:not([hidden]) canvas.as-canvas', { timeout: 30000 });
  // todos los repos cargados, con sus cifras en el rótulo, y la escena ya armada con ellos
  await page.waitForFunction((n) => [...document.querySelectorAll('#all-space .as-label')].filter((b) => /\d/.test(b.querySelector('.as-stats')?.textContent || '')).length === n, BOSQUE.length, { timeout: 60000 });
  // y con todas sus ramas: los repos grandes las cargan en varias vueltas, y el árbol crece con ellas
  const want = Object.fromEntries(BOSQUE.map((r) => [r.full, r.branches + 1]));
  await page.waitForFunction((want) => Object.entries(want).every(([k, n]) => window.__bosque?.repos.get(k)?.stats?.branches === n), want, { timeout: 120000 });
  await page.waitForTimeout(1500);
  const geo = await page.evaluate(() => {
    const s = window.__bosque;
    return s.order.map((k) => {
      const r = s.repos.get(k);
      return { key: k, pos: r.pos, top: r.t?.top ?? 0, radius: r.t?.radius ?? 0 };
    });
  });
  const big = geo.reduce((a, b) => (b.top > a.top ? b : a));
  const small = geo.reduce((a, b) => (b.top < a.top ? b : a));
  const fit = await page.evaluate(() => {
    const s = window.__bosque;
    s.turn = s.bestAzimuth(); // el encuadre de entrada: desde donde menos se tapan
    s.fitCamera(Math.max(...s.order.map((k) => s.repos.get(k).t?.top || 0)));
    return { pos: s.camera.position.toArray(), target: s.controls.target.toArray() };
  });
  const span = Math.max(...geo.map((g) => Math.hypot(g.pos[0], g.pos[1]) + g.radius));
  const poses = [
    { name: 'pose-1', note: 'el bosque entero, encuadre por defecto', ...fit },
    { name: 'pose-2', note: 'a ras de suelo, desde el borde del claro', pos: [span * 1.25, 3, span * 0.4], target: [0, Math.max(6, big.top * 0.35), 0] },
    { name: 'pose-3', note: 'cerca del árbol más grande', pos: [big.pos[0] + big.radius * 2.4 + 12, big.top * 0.55, big.pos[1] + big.radius * 2.4 + 12], target: [big.pos[0], big.top * 0.5, big.pos[1]] },
    { name: 'pose-4', note: 'desde arriba, en picada', pos: [span * 0.5, span * 2.4, span * 1.9], target: [0, big.top * 0.25, 0] },
    // la semilla adelante y corrida de lado, con los grandes detrás: se ve chica contra ellos
    { name: 'pose-5', note: 'el árbol más chico, con los grandes detrás', ...(() => {
      const d = Math.hypot(small.pos[0], small.pos[1]) || 1;
      const [ux, uz] = [small.pos[0] / d, small.pos[1] / d];
      return { pos: [small.pos[0] + ux * 50 - uz * 26, 11, small.pos[1] + uz * 50 + ux * 26], target: [small.pos[0] * 0.5, big.top * 0.32, small.pos[1] * 0.5] };
    })() },
    { name: 'pose-6', note: 'el horizonte, a ras de suelo por encima del claro', pos: [span * 0.3, 7, span + 24], target: [-span * 0.4, 14, -span * 3] },
    // a pie (el botón Caminar): desde el borde del claro mirando al árbol más grande, y bajo su copa mirando hacia arriba
    { name: 'pose-7', note: 'a pie, desde el borde del claro', walk: [span * 0.75, span * 0.75, Math.atan2(-(big.pos[0] - span * 0.75), -(big.pos[1] - span * 0.75)), 0.16] },
    { name: 'pose-8', note: 'a pie, bajo la copa del más grande', walk: [big.pos[0] + big.radius * 0.55, big.pos[1] + big.radius * 0.55, Math.atan2(big.radius, big.radius) + 0.45, 0.5] },
  ];
  for (const p of poses) {
    await pose(page, p);
    const file = join(OUT, `${scheme === 'dark' ? 'oscuro' : 'claro'}-${p.name}.png`);
    const png = await page.locator('#all-space').screenshot();
    await writeFile(file, png);
    const colors = await colorsOf(page, png);
    if (colors < 20) flat = true;
    report.capturas.push({ file, note: p.note, colors });
  }
  // la secuencia: la escena girando sola, cuadros seguidos (parpadeos, cosas que saltan)
  await page.evaluate(() => {
    const s = window.__bosque;
    s.setWalk?.(false);
    s.freeze?.(null);
    s.setHold(false);
    s.fitCamera(Math.max(...s.order.map((k) => s.repos.get(k).t?.top || 0)));
    s.kick();
  });
  await page.waitForTimeout(800);
  for (let i = 1; i <= 6; i++) {
    const file = join(OUT, `${scheme === 'dark' ? 'oscuro' : 'claro'}-secuencia-${String(i).padStart(2, '0')}.png`);
    await writeFile(file, await page.locator('#all-space').screenshot());
    report.capturas.push({ file, note: `cuadro ${i} girando` });
    await page.waitForTimeout(250);
  }
  report.arboles = geo;
  // lo que cuesta un cuadro, en llamadas de dibujo y triángulos (sin GPU real no hay tiempos que valgan)
  report[`cuadro_${scheme === 'dark' ? 'oscuro' : 'claro'}`] = await page.evaluate(() => {
    const s = window.__bosque;
    s.renderer.render(s.scene, s.camera);
    const { calls, triangles, points, lines } = s.renderer.info.render;
    return { llamadas: calls, triangulos: triangles, puntos: points, lineas: lines };
  });
  await context.close();
}

async function valley(scheme) {
  const context = await browser.newContext({ viewport: { width: W, height: H }, colorScheme: scheme, reducedMotion: 'no-preference', deviceScaleFactor: 1 });
  await context.addInitScript(conTarjeta); // el valle entero, no el de `low`
  const page = await context.newPage();
  page.on('pageerror', (e) => report.errores.push(`valle ${scheme}: excepción: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && report.errores.push(`valle ${scheme}: consola: ${m.text()}`));
  await page.route('https://api.github.com/**', fakeGitHub(BOSQUE).handle);
  await page.route('https://fonts.googleapis.com/**', (r) => r.fulfill({ contentType: 'text/css', body: '' }));
  await page.route('https://avatars.githubusercontent.com/**', (r) => r.abort());
  await page.route('https://api.scorecard.dev/**', (r) => r.abort());
  await page.addInitScript(hooks);
  await page.goto(`${base}/index.html?lang=es&repo=o/sauce`);
  await page.waitForSelector('#overlay', { state: 'hidden', timeout: 30000 });
  await page.waitForFunction(() => window.__valle?.camera && document.querySelectorAll('#graph3d .lbl, #graph3d [class*="label"]').length > 0, null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(4000);
  // tres poses alrededor de donde la vista deja la cámara sola: esa, más baja y de más cerca, y desde arriba y lejos
  const base0 = await page.evaluate(() => {
    const g = window.__valle;
    g.setHold(true);
    return { pos: g.camera.position.toArray(), target: g.controls.target.toArray() };
  });
  const [px, py, pz] = base0.pos;
  const [tx, ty, tz] = base0.target;
  const poses = [
    { name: 'valle-1', note: 'el valle de un repo, encuadre por defecto', ...base0 },
    { name: 'valle-2', note: 'el valle desde abajo, entre las ramas', pos: [tx + (px - tx) * 0.55, ty + 2, tz + (pz - tz) * 0.55], target: base0.target },
    { name: 'valle-3', note: 'el valle desde arriba y lejos', pos: [tx + (px - tx) * 1.6, ty + Math.abs(py - ty) * 2.2 + 40, tz + (pz - tz) * 1.6], target: base0.target },
  ];
  for (const p of poses) {
    await page.evaluate(async (p) => {
      const g = window.__valle;
      g.controls.target.set(...p.target);
      g.camera.position.set(...p.pos);
      g.controls.update();
      g.touch?.();
      g.needsRender = true;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
    }, p);
    await page.waitForTimeout(700);
    const file = join(OUT, `${scheme === 'dark' ? 'oscuro' : 'claro'}-${p.name}.png`);
    const png = await page.locator('#graph3d').screenshot();
    await writeFile(file, png);
    const colors = await colorsOf(page, png);
    if (colors < 20) flat = true;
    report.capturas.push({ file, note: p.note, colors });
  }
  await context.close();
}

try {
  if (!SOLO_VALLE) {
    await forest('light');
    await forest('dark');
  }
  if (VALLE || SOLO_VALLE) {
    await valley('light');
    await valley('dark');
  }
} finally {
  await browser.close();
  server.close();
}
await writeFile(join(OUT, 'informe.json'), JSON.stringify(report, null, 2));
for (const c of report.capturas) console.log(`${c.file}  ${c.note}${c.colors ? ` (${c.colors} colores)` : ''}`);
if (report.errores.length) console.error(report.errores.join('\n'));
for (const k of ['cuadro_claro', 'cuadro_oscuro']) if (report[k]) console.log(`${k}: ${JSON.stringify(report[k])}`);
console.log(`mundos: ${report.capturas.length} capturas en ${OUT}${report.errores.length ? `, ${report.errores.length} errores` : ''}${flat ? ', alguna de un solo color' : ''}`);
process.exit(flat ? 2 : report.errores.length ? 1 : 0);
