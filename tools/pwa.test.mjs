#!/usr/bin/env node
/* Pruebas de la web instalable y sin conexión: el manifiesto, el CSP y el service worker (sw.js),
   este último en un contexto aislado con una caché y una red falsas.

     node --test                 todas las pruebas (archivos *.test.mjs)
     node tools/pwa.test.mjs     solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(join(root, file));
const SITE = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).homepage;

const walk = (dir) =>
  readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [relative(root, join(root, dir, e.name)).split(sep).join('/')],
  );

/** Carga sw.js con una caché y un fetch falsos. `net(request)` responde por la red (o lanza, sin red). */
function load(net) {
  const store = new Map(); // url → respuesta guardada
  const cache = {
    async addAll(requests) {
      for (const r of requests) store.set(r.url, res(200, 'guardado: ' + r.url, { cache: r.cache }));
    },
    async put(key, value) {
      store.set(String(key), value);
    },
    async keys() {
      return [...store.keys()].map((url) => ({ url }));
    },
    async delete(r) {
      return store.delete(r.url);
    },
  };
  const handlers = {};
  const self = {
    location: new URL('sw.js', SITE),
    addEventListener: (type, fn) => (handlers[type] = fn),
    skipWaiting: async () => {},
    registration: { navigationPreload: { enable: async () => {} } },
    clients: { claim: async () => {} },
  };
  const caches = { open: async () => cache, match: async (key) => store.get(String(key)) };
  class Request {
    constructor(url, init = {}) {
      this.url = String(url);
      this.cache = init.cache;
    }
  }
  const ctx = vm.createContext({ self, caches, Request, URL, fetch: async (r) => net(r) });
  vm.runInContext(readFileSync(join(root, 'sw.js'), 'utf8'), ctx, { filename: 'sw.js' });
  const files = vm.runInContext('FILES', ctx);
  const onDemand = vm.runInContext('ON_DEMAND', ctx);

  /** Dispara un evento; devuelve lo que se pasó a respondWith (o null) y espera los waitUntil. */
  async function fire(type, props = {}) {
    const waits = [];
    let responded = null;
    handlers[type]({ ...props, waitUntil: (p) => waits.push(p), respondWith: (p) => (responded = p) });
    const out = responded && (await responded.catch((err) => ({ error: err })));
    for (let i = 0; i < waits.length; i++) await waits[i];
    return { responded: !!responded, res: out };
  }
  const get = (url, more = {}) => fire('fetch', { request: { url: new URL(url, SITE).href, method: 'GET', mode: 'cors', ...more } });
  return { store, files: Array.from(files), onDemand: Array.from(onDemand), fire, get };
}

function res(status, body, more = {}) {
  return { status, ok: status >= 200 && status < 300, type: 'basic', redirected: false, body, ...more, clone() { return { ...this }; } };
}
const offline = () => {
  throw new TypeError('Failed to fetch');
};

test('el service worker guarda todo lo que la página puede pedir, y nada más', () => {
  const { files, onDemand } = load(offline);
  // lo que la página pide solo a veces (js/sentry.js, al mandar un informe de errores) no se guarda: quien no lo usa no lo baja
  assert.deepEqual(onDemand, ['js/sentry.js'], 'ON_DEMAND de sw.js: solo el emisor de los informes de errores');
  const all = ['index.html', 'manifest.webmanifest', ...['icons', 'css', 'js', 'vendor'].flatMap(walk)];
  for (const f of onDemand) assert.ok(all.includes(f), `${f} de ON_DEMAND no existe`);
  const expected = all.filter((f) => !onDemand.includes(f));
  const sorted = (list) => [...list].sort();
  assert.deepEqual(sorted(files), sorted(expected), 'FILES de sw.js tiene que listar cada archivo de icons/, css/, js/ y vendor/ (salvo los de ON_DEMAND)');
  // y la página no pide nada fuera de esa lista
  const html = read('index.html').toString();
  // <link rel="canonical"> no es un pedido: nombra la dirección de la página y el navegador nunca lo carga
  const tags = [...html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="([^"]+)"[^>]*>/g)].filter((m) => !/^<link rel="canonical" href="https:\/\/[^"]+">$/.test(m[0]));
  const refs = tags.map((m) => m[1]).filter((u) => !u.startsWith('data:'));
  assert.ok(refs.length > 40, 'la página trae sus scripts y estilos');
  for (const ref of refs) assert.ok(files.includes(ref), `index.html pide ${ref}, que sw.js no guarda`);
});

test('al instalarse guarda la página entera revalidando con el servidor', async () => {
  const { store, files, fire } = load(offline);
  await fire('install');
  assert.deepEqual([...store.keys()].sort(), files.map((f) => new URL(f, SITE).href).sort());
  assert.ok([...store.values()].every((r) => r.cache === 'no-cache'));
});

test('nunca toca la API de GitHub, los avatares ni otro sitio', async () => {
  const seen = [];
  const { store, get, fire } = load((r) => (seen.push(r.url), res(200, 'red')));
  for (const url of [
    'https://api.github.com/repos/o/r/branches',
    'https://api.github.com/graphql',
    'https://avatars.githubusercontent.com/u/1?s=64',
    'https://example.com/js/app.js',
  ]) {
    assert.equal((await get(url)).responded, false, url);
  }
  assert.equal((await fire('fetch', { request: { url: SITE + 'js/app.js', method: 'POST', mode: 'cors' } })).responded, false);
  assert.equal((await get('sw.js')).responded, false, 'el propio worker no se guarda');
  assert.equal((await get('otra/cosa.js')).responded, false);
  // el emisor de los informes de errores va directo a la red, y su POST a Sentry no pasa por aquí
  assert.equal((await get('js/sentry.js')).responded, false, 'js/sentry.js no se guarda');
  assert.equal((await fire('fetch', { request: { url: 'https://o1.ingest.us.sentry.io/api/7/envelope/?sentry_version=7', method: 'POST', mode: 'cors' } })).responded, false);
  assert.equal(store.size, 0);
  assert.deepEqual(seen, []);
});

test('con red pide a la red y pone al día la copia; sin red sirve la copia', async () => {
  let online = true;
  const { store, get, fire } = load((r) => {
    if (!online) offline();
    return res(200, 'nuevo: ' + r.url);
  });
  await fire('install');
  const key = SITE + 'js/app.js';
  const first = await get('js/app.js?v=2');
  assert.equal(first.res.body, 'nuevo: ' + key + '?v=2', 'con red, la respuesta es la de la red');
  assert.equal(store.get(key).body, 'nuevo: ' + key + '?v=2', 'la copia se guarda sin la query string');
  online = false;
  assert.equal((await get('js/app.js')).res.body, 'nuevo: ' + key + '?v=2');
});

test('sin red, la página abre desde la copia con cualquier query string', async () => {
  const { get, fire } = load(offline);
  await fire('install');
  for (const url of [SITE, SITE + '?repo=o/r&tv=1', SITE + 'index.html?repo=o/r']) {
    const { responded, res: out } = await get(url, { mode: 'navigate' });
    assert.ok(responded, url);
    assert.equal(out.body, 'guardado: ' + SITE + 'index.html', url);
  }
});

test('un error del servidor no pisa la copia buena', async () => {
  const { store, get, fire } = load(() => res(404, 'no está'));
  await fire('install');
  const key = SITE + 'css/styles.css';
  assert.equal((await get('css/styles.css')).res.status, 404);
  assert.equal(store.get(key).body, 'guardado: ' + key);
});

test('al activarse borra lo que ya no forma parte de la página', async () => {
  const { store, fire } = load(offline);
  await fire('install');
  store.set(SITE + 'js/viejo.js', res(200, 'viejo'));
  await fire('activate');
  assert.equal(store.has(SITE + 'js/viejo.js'), false);
  assert.equal(store.has(SITE + 'index.html'), true);
});

test('el manifiesto, sus íconos y el CSP dejan instalar la página', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.display, 'standalone');
  const sizeOf = (file) => {
    const png = read(file);
    assert.equal(png.toString('latin1', 1, 4), 'PNG', file);
    return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;
  };
  for (const icon of manifest.icons) assert.equal(sizeOf(icon.src), icon.sizes, icon.src);
  const any = manifest.icons.filter((i) => i.purpose === 'any').map((i) => i.sizes);
  assert.ok(any.includes('192x192') && any.includes('512x512'), 'hacen falta íconos de 192 y 512');
  assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'), 'falta el ícono adaptable (maskable)');

  const html = read('index.html').toString();
  // el DSN de Sentry de la web y su host los pone quien publica la página (tools/sentry-web.mjs), nunca el repo
  assert.equal(/name="sentry-dsn"/.test(html), false, 'index.html del repo trae un DSN de Sentry');
  assert.match(html, /<link rel="manifest" href="manifest.webmanifest">/);
  assert.match(html, /<script src="js\/pwa.js"><\/script>/);
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1].replace(/\s+/g, ' ');
  const directive = (name) => (new RegExp(`(?:^|;) ?${name} ([^;]+)`).exec(csp) || [])[1]?.trim().split(' ') || [];
  assert.deepEqual(directive('manifest-src'), ["'self'"]);
  assert.deepEqual(directive('worker-src'), ["'self'"]);
  assert.ok(directive('img-src').includes("'self'"), 'los íconos del manifiesto se cargan como imágenes del propio sitio');
  assert.deepEqual(
    directive('connect-src'),
    ['https://api.github.com', 'https://gitlab.com', 'https://codeberg.org', 'https://api.bitbucket.org', 'https://dev.azure.com', 'https://api.anthropic.com', 'https://api.openai.com', 'https://openrouter.ai', 'http://localhost:20128', 'http://127.0.0.1:20128', 'https://api.scorecard.dev', 'https://huggingface.co'],
    'el CSP sigue cerrado: solo las APIs de GitHub, GitLab, Codeberg, Bitbucket, Azure DevOps y el Hub de Hugging Face, las del gasto en IA (Anthropic, OpenAI, OpenRouter y un OmniRoute local en su puerto) y la de OpenSSF Scorecard',
  );
});

/* Accesos directos del ícono (ítem 298): `shortcuts`, con `*_localized` de la especificación (w3c/manifest). */
test('accesos directos: cada uno abre dentro de la app, con su ícono y con el nombre que la página usa en los 40 idiomas', () => {
  const { shortcuts, scope } = JSON.parse(read('manifest.webmanifest'));
  assert.deepEqual(shortcuts.map((s) => s.url), ['./?all=1', './?practice=next', './?agents=all'], 'en este orden: Android muestra los tres primeros');
  const langs = readdirSync(join(root, 'js/locales')).map((f) => f.replace(/\.js$/, ''));
  const RTL = ['ar', 'fa', 'he', 'ur'];
  const text = (lang, key) => {
    const line = new RegExp(`^\\s*'${key.replace('.', '\\.')}':\\s*(.+),\\s*$`, 'm').exec(read(`js/locales/${lang}.js`).toString());
    return vm.runInNewContext(line[1]);
  };
  for (const [i, key] of ['all.title', 'practice.btn', 'agents.title'].entries()) {
    const s = shortcuts[i];
    assert.ok(new URL(s.url, SITE).href.startsWith(new URL(scope, SITE).href), `${s.url} queda fuera de la app`);
    assert.equal(s.name, text('en', key), `el nombre de ${s.url} es el de ${key}`);
    assert.deepEqual(Object.keys(s.name_localized).sort(), langs.filter((l) => l !== 'en').sort(), `${s.url}: un nombre por idioma`);
    for (const [lang, v] of Object.entries(s.name_localized)) {
      // en los que se leen de derecha a izquierda va la dirección: sin ella rige la del manifiesto (ltr)
      assert.deepEqual(v, RTL.includes(lang) ? { value: text(lang, key), dir: 'rtl' } : text(lang, key), `${s.url} en ${lang}: el texto de ${key} en js/locales/${lang}.js`);
    }
    for (const icon of s.icons) {
      const png = read(icon.src);
      assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes, icon.src);
    }
  }
});

test('compartir hacia la PWA: el manifiesto declara share_target y el enlace compartido se reconoce', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'));
  const share = manifest.share_target;
  assert.ok(share, 'falta share_target en el manifiesto');
  // GET a la propia página: funciona sin conexión (el service worker sirve index.html con cualquier query) y sin consultas nuevas
  assert.equal(share.action, './');
  assert.equal(share.method, 'GET');
  assert.equal(share.enctype, undefined, 'con GET no hay cuerpo que codificar');
  assert.deepEqual(share.params, { title: 'shared_title', text: 'shared_text', url: 'shared_url' }, 'nombres propios: ?title= ya es del Replay y de la capa');

  const ctx = vm.createContext({ URL, document: { addEventListener() {} }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, addEventListener() {} });
  ctx.window = ctx;
  vm.runInContext(read('js/util.js').toString(), ctx, { filename: 'util.js' });
  const U = ctx.GB.U;
  assert.ok(U && typeof U.sharedRepo === 'function', 'falta U.sharedRepo');
  assert.deepEqual([...U.SHARE_PARAMS].sort(), Object.values(share.params).sort(), 'la página lee los mismos campos que declara el manifiesto');
  const shared = (o) => U.sharedRepo(new URLSearchParams(o));
  // un enlace por plataforma, en ?shared_url=
  for (const [link, host] of [
    ['https://github.com/torvalds/linux', undefined],
    ['https://github.com/torvalds/linux/pull/12', undefined],
    ['https://gitlab.com/gitlab-org/gitlab-runner/-/merge_requests/3', 'gitlab'],
    ['https://codeberg.org/forgejo/forgejo', 'codeberg'],
    ['https://bitbucket.org/atlassian/python-bitbucket', 'bitbucket'],
    ['https://dev.azure.com/org/proyecto/_git/repo', 'azure'],
    ['https://huggingface.co/openai-community/gpt2', 'huggingface'],
  ]) {
    assert.equal(shared({ shared_url: link }), link, link);
    assert.equal(U.parseRepo(shared({ shared_url: link })).host, host, link);
  }
  // muchas apps mandan el enlace dentro del texto, con la puntuación de la frase pegada
  assert.equal(shared({ shared_text: 'Mira esto: https://github.com/a/b.' }), 'https://github.com/a/b');
  assert.equal(shared({ shared_title: 'GraphBranch', shared_text: '(https://codeberg.org/x/y)' }), 'https://codeberg.org/x/y');
  // ?shared_url= manda sobre el texto; un enlace que no es de un repo se salta y vale el siguiente
  assert.equal(shared({ shared_url: 'https://github.com/a/b', shared_text: 'https://gitlab.com/c/d' }), 'https://github.com/a/b');
  assert.equal(shared({ shared_url: 'https://example.com/a/b', shared_text: 'https://gitlab.com/c/d' }), 'https://gitlab.com/c/d');
  // nada que abrir: sin enlace, un «a/b» suelto, un perfil, otro esquema o nada compartido
  // la coma de ancho completo (o cualquier carácter no ASCII) cierra el enlace
  assert.equal(shared({ shared_text: '看 https://gitlab.com/a/b，看' }), 'https://gitlab.com/a/b');
  // solo el host exacto de cada servicio, y en github.com solo un dueño de verdad (no sus páginas propias)
  for (const link of ['https://evil.example/github.com/a/b', 'https://notgitlab.com/a/b', 'https://gist.github.com/ana/abc123', 'https://github.com/orgs/acme/repositories', 'https://github.com/settings/tokens', 'https://github.com/sponsors/ana', 'https://github.com/marketplace/actions/x'])
    assert.equal(shared({ shared_url: link }), '', link);
  assert.equal(shared({ shared_url: 'https://www.github.com/a/b' }), 'https://www.github.com/a/b');
  for (const o of [{}, { shared_text: 'a/b' }, { shared_url: 'https://example.com/a/b' }, { shared_url: 'javascript:alert(1)//github.com/a/b' }, { shared_text: 'sin enlace' }])
    assert.equal(shared(o), '', JSON.stringify(o));
  assert.equal(U.sharedRepo(null), '');
});

/** js/pwa.js en un contexto aislado: devuelve cuántas veces registró el service worker, ya cargada la página. `host`: el
    GB.host que dejó js/host.js (dentro de otra app, `active`). */
function registra({ host } = {}) {
  let n = 0;
  // en el marco aislado del anfitrión (sin allow-same-origin), leer navigator.serviceWorker lanza, como en Chromium
  const navigator = {
    get serviceWorker() {
      if (host?.active) throw new Error('SecurityError: Service worker is disabled because the context is sandboxed');
      return { register: () => (n++, Promise.resolve()) };
    },
  };
  const ctx = vm.createContext({ navigator, location: { protocol: 'https:' }, document: { readyState: 'complete' }, addEventListener() {}, GB: host ? { host } : undefined });
  ctx.window = ctx;
  vm.runInContext(read('js/pwa.js').toString(), ctx, { filename: 'pwa.js' });
  return n;
}

test('el service worker se registra en la web, pero no dentro de otra app (?host=1)', () => {
  assert.equal(registra(), 1, 'en la web se registra');
  assert.equal(registra({ host: { active: false } }), 1, 'con el puente apagado, igual');
  assert.equal(registra({ host: { active: true } }), 0, 'en el marco del anfitrión no hay service worker');
});
