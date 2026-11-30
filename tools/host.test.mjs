import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** i18n.js en un contexto aislado; `framed` decide si `window.parent` es otra ventana (dentro de un marco) o la misma. */
function load(search, { framed = true } = {}) {
  const classes = new Set();
  const vars = {};
  const attrs = {};
  const ctx = vm.createContext({
    console,
    setTimeout,
    clearTimeout,
    URLSearchParams,
    location: { search },
    navigator: { language: 'es', languages: ['es'] },
    document: {
      documentElement: {
        classList: { add: (c) => classes.add(c), contains: (c) => classes.has(c) },
        style: { setProperty: (k, v) => (vars[k] = v) },
        dataset: {},
        setAttribute: (k, v) => (attrs[k] = v),
        removeAttribute() {},
        querySelectorAll: () => [],
      },
      querySelectorAll: () => [],
      title: '',
      head: { appendChild() {} },
      createElement: () => ({}),
      addEventListener() {},
    },
    addEventListener() {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  });
  ctx.window = ctx;
  ctx.parent = framed ? {} : ctx;
  vm.runInContext(readFileSync(join(root, 'js', 'i18n.js'), 'utf8'), ctx, { filename: 'i18n.js' });
  return { GB: ctx.GB, classes, vars, attrs };
}

test('hostOptions lee ?host=1 y nada más', () => {
  const { GB } = load('');
  assert.equal(GB.hostOptions(''), null);
  assert.equal(GB.hostOptions('?host=0'), null);
  assert.deepEqual({ ...GB.hostOptions('?host=1&theme=dark&quality=low') }, { theme: 'dark', quality: 'low' });
  assert.deepEqual({ ...GB.hostOptions('?host=1&theme=rojo&quality=ultra') }, { theme: '', quality: '' });
});
test('?host=1 marca <html> antes de pintar, y gana sobre embed', () => {
  const a = load('?host=1&theme=light');
  assert.ok(a.classes.has('host')); assert.ok(!a.classes.has('embed')); assert.equal(a.attrs['data-theme'], 'light');
  const b = load('?host=1&embed=1');
  assert.ok(b.classes.has('host')); assert.ok(!b.classes.has('embed'));
});
test('en una pestaña suelta, ?host=1 no marca nada', () => {
  assert.ok(!load('?host=1', { framed: false }).classes.has('host'));
});

/** util.js y host.js en un contexto aislado, con un `window.parent` falso que guarda lo que recibe (`sent`, `targets`).
    `reply(msg)` entrega un mensaje como si viniera del anfitrión; `click(a)` dispara un clic en captura sobre un <a>. */
function host(search) {
  const classes = new Set();
  const attrs = {};
  const listeners = { window: {}, document: {} };
  const sent = [];
  const targets = [];
  const parent = { postMessage: (m, t) => { sent.push(m); targets.push(t); } };
  const add = (where) => (type, fn) => { (listeners[where][type] ||= []).push(fn); };
  const ctx = vm.createContext({
    console, setTimeout, clearTimeout, URL, URLSearchParams, Error, Map, Promise,
    location: { search, href: 'https://chat.example/gb/abc/index.html' + search },
    document: {
      documentElement: {
        classList: { contains: (c) => classes.has(c) },
        setAttribute: (k, v) => (attrs[k] = v),
      },
      addEventListener: add('document'),
    },
    addEventListener: add('window'),
  });
  ctx.window = ctx;
  ctx.parent = parent;
  if (/[?&]host=1/.test(search)) classes.add('host'); // lo que hace i18n.js (G1) dentro de un marco
  vm.runInContext(readFileSync(join(root, 'js', 'util.js'), 'utf8'), ctx, { filename: 'util.js' });
  vm.runInContext(readFileSync(join(root, 'js', 'host.js'), 'utf8'), ctx, { filename: 'host.js' });
  const reply = (data, source = parent) => (listeners.window.message || []).forEach((fn) => fn({ data, source }));
  const click = (href) => {
    const a = { href };
    const ev = { target: { closest: () => a }, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    (listeners.document.click || []).forEach((fn) => fn(ev));
    return ev;
  };
  return { GB: ctx.GB, sent, targets, attrs, reply, click, listeners };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test('fetch pasa por el anfitrión y arma la respuesta', async () => {
  const h = host('?host=1&repo=o/r');
  const p = h.GB.host.fetch('https://api.github.com/repos/o/r', { headers: { Accept: 'application/vnd.github+json', 'If-None-Match': '"e"' } });
  const m = h.sent.at(-1);
  assert.deepEqual([m.gb, m.type, m.method, m.headers.accept, m.headers['if-none-match']], [1, 'fetch', 'GET', 'application/vnd.github+json', '"e"']);
  assert.equal(m.body, null);
  assert.equal(h.targets.at(-1), 'https://chat.example');
  h.reply({ gb: 1, type: 'response', id: m.id, status: 200, statusText: 'OK', headers: { etag: '"x"' }, body: '{"a":1}' });
  const r = await p;
  assert.deepEqual([r.status, r.ok, r.statusText, r.headers.get('ETag'), r.headers.get('nada'), await r.text()], [200, true, 'OK', '"x"', null, '{"a":1}']);
});
test('fetch manda method y body, y authorization también va (el anfitrión lo descarta)', () => {
  const h = host('?host=1');
  h.GB.host.fetch('https://api.github.com/graphql', { method: 'post', headers: { Authorization: 'bearer host', 'Content-Type': 'application/json' }, body: '{}' });
  const m = h.sent.at(-1);
  assert.deepEqual([m.method, m.body, m.headers.authorization, m.headers['content-type']], ['POST', '{}', 'bearer host', 'application/json']);
});
test('un 304 sin cuerpo no falla', async () => {
  const h = host('?host=1');
  const p = h.GB.host.fetch('https://api.github.com/x');
  h.reply({ gb: 1, type: 'response', id: h.sent.at(-1).id, status: 304, statusText: 'Not Modified', headers: {}, body: '' });
  const r = await p;
  assert.deepEqual([r.ok, r.status, await r.text()], [false, 304, '']);
});
test('una respuesta con error rechaza', async () => {
  const h = host('?host=1');
  const p = h.GB.host.fetch('https://api.github.com/x');
  h.reply({ gb: 1, type: 'response', id: h.sent.at(-1).id, error: 'no' });
  await assert.rejects(p, /no/);
});
test('abort manda abort y rechaza', async () => {
  const h = host('?host=1');
  const ac = new AbortController();
  const p = h.GB.host.fetch('https://api.github.com/x', { signal: ac.signal });
  const id = h.sent.at(-1).id;
  ac.abort();
  assert.deepEqual([h.sent.at(-1).type, h.sent.at(-1).id], ['abort', id]);
  await assert.rejects(p, (e) => e.name === 'AbortError');
  // una respuesta tardía de un pedido ya abortado no hace nada
  h.reply({ gb: 1, type: 'response', id, status: 200, statusText: 'OK', headers: {}, body: '' });
});
test('con la señal ya abortada rechaza sin mandar nada', async () => {
  const h = host('?host=1');
  const ac = new AbortController();
  ac.abort();
  const n = h.sent.length;
  await assert.rejects(h.GB.host.fetch('https://api.github.com/x', { signal: ac.signal }), (e) => e.name === 'AbortError');
  assert.equal(h.sent.length, n);
});
test('ignora lo que no viene de window.parent, sin gb:1 o con un id desconocido', async () => {
  const h = host('?host=1');
  const p = h.GB.host.fetch('https://api.github.com/x');
  const id = h.sent.at(-1).id;
  let done = false;
  p.then(() => (done = true), () => (done = true));
  const ok = { gb: 1, type: 'response', id, status: 200, statusText: 'OK', headers: {}, body: '' };
  h.reply(ok, {});                         // otra ventana
  h.reply({ ...ok, gb: 2 });               // sin gb:1
  h.reply({ ...ok, id: 'otro' });          // id desconocido
  h.reply(null);
  h.reply('texto');
  h.reply({ gb: 1, type: 'theme', theme: 'dark' }, {});
  await tick();
  assert.equal(done, false);
  assert.equal(h.attrs['data-theme'], undefined);
  h.reply(ok);
  assert.equal((await p).status, 200);
});
test('ready al cargar; open solo para https://github.com/; blob: pasa', () => {
  const h = host('?host=1');
  assert.deepEqual([h.sent[0].gb, h.sent[0].type], [1, 'ready']);
  assert.equal(h.sent.filter((m) => m.type === 'ready').length, 1);
  const a = h.click('https://github.com/o/r');
  assert.ok(a.defaultPrevented);
  assert.deepEqual([h.sent.at(-1).type, h.sent.at(-1).url], ['open', 'https://github.com/o/r']);
  const n = h.sent.length;
  const b = h.click('https://evil.example/x');
  assert.ok(b.defaultPrevented);
  assert.equal(h.sent.length, n);
  assert.ok(h.click('http://github.com/o/r').defaultPrevented);
  assert.equal(h.sent.length, n);
  assert.ok(!h.click('blob:https://chat.example/1').defaultPrevented);
  assert.ok(!h.click('data:text/plain,hola').defaultPrevented);
  assert.equal(h.sent.length, n);
});
test('theme pone data-theme', () => {
  const h = host('?host=1');
  h.reply({ gb: 1, type: 'theme', theme: 'dark' });
  assert.equal(h.attrs['data-theme'], 'dark');
  h.reply({ gb: 1, type: 'theme', theme: 'rojo' });
  assert.equal(h.attrs['data-theme'], 'dark');
});
test('quality avisa al anfitrión', () => {
  const h = host('?host=1');
  h.GB.host.quality('medium', 'ready');
  assert.deepEqual({ ...h.sent.at(-1) }, { gb: 1, type: 'quality', level: 'medium', state: 'ready' });
});
test('sin ?host=1, active es false y no manda nada', async () => {
  const h = host('');
  assert.equal(h.GB.host.active, false);
  assert.equal(h.GB.host.TOKEN, 'host');
  assert.equal(h.sent.length, 0);
  assert.equal((h.listeners.document.click || []).length, 0);
  await assert.rejects(h.GB.host.fetch('https://api.github.com/x'));
  h.GB.host.quality('low', 'start');
  assert.equal(h.sent.length, 0);
});

test('en modo anfitrión los avatares son las iniciales, sin pedir la imagen; fuera de él, la imagen', () => {
  const actor = { login: 'ana', name: 'Ana Pérez', avatar: 'https://avatars.githubusercontent.com/u/1?v=4' };
  const dentro = host('?host=1').GB.U.avatarHTML(actor, 20);
  assert.doesNotMatch(dentro, /<img/, 'el marco no tiene red propia: ni avatars.githubusercontent.com, ni gitlab.com, ni codeberg.org');
  assert.doesNotMatch(dentro, /avatars\.githubusercontent\.com/);
  assert.match(dentro, /class="avatar avatar-i[^"]*"[^>]*>AP<\/span>/);
  for (const avatar of [actor.avatar, 'https://gitlab.com/uploads/-/system/user/avatar/1/a.png', 'https://codeberg.org/avatars/abc']) {
    const fuera = host('').GB.U.avatarHTML({ ...actor, avatar }, 20);
    assert.match(fuera, /^<img class="avatar"/, avatar);
    assert.ok(fuera.includes(avatar), avatar);
  }
});
