import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

test('Feed.add deduplica eventos dentro de un mismo lote y respecto de los anteriores', () => {
  const GB = { U: {}, i18n: {} };
  vm.runInNewContext(readFileSync(new URL('../js/feed.js', import.meta.url), 'utf8'), { window: { GB } });
  const alerts = [];
  const feed = {
    items: [{ id: 'old', repo: 'a', time: 1 }],
    forget() {},
    render() {},
    alert(list) { alerts.push(list.length); },
    onLive(n) { alerts.push(n); },
  };
  GB.Feed.prototype.add.call(feed, [
    { id: 'old', repo: 'a', time: 1 },
    { id: 'a', repo: 'a', time: 2 },
    { id: 'a', repo: 'a', time: 2 },
    { id: 'b', repo: 'a', time: 3 },
  ], { live: true });
  assert.deepEqual(Array.from(feed.items, (item) => item.id), ['b', 'a', 'old']);
  assert.deepEqual(alerts, [2, 2]);
});

test('el panel lee el sitio de Jira de cada repo una vez por dibujado, no una por elemento', () => {
  const nodo = () => ({ children: [], hidden: false, textContent: '', firstChild: null, nextSibling: null, querySelector: () => null, insertBefore() {}, remove() {} });
  const leidos = [];
  const GB = { U: { fmtNum: String }, i18n: { t: (k) => k }, jira: { siteFor: (repo) => (leidos.push(repo), `https://${repo}.example`) } };
  vm.runInNewContext(readFileSync(new URL('../js/feed.js', import.meta.url), 'utf8'), { window: { GB } });
  const items = Array.from({ length: 40 }, (_, i) => ({ id: String(i), repo: i % 2 ? 'a' : 'b', kind: 'push', time: i }));
  const hechos = [];
  const feed = Object.assign(Object.create(GB.Feed.prototype), { items, els: new Map(), list: nodo(), empty: nodo(), countEl: nodo(), chipsEl: nodo(), filters: { has: () => true }, makeItem: (a, where) => (hechos.push([a.repo, where]), nodo()) });
  feed.render();
  assert.deepEqual(leidos, ['b', 'a']);
  assert.equal(hechos.length, 40);
  assert.ok(hechos.every(([repo, where]) => where === `https://${repo}.example`), 'cada fila, con el sitio de su repo');
  feed.els.clear();
  feed.render();
  assert.equal(leidos.length, 4, 'otro dibujado los vuelve a leer: el sitio pudo cambiar');
});

test('el ícono de la app (ítem 285) lleva la cuenta del título, con las notificaciones encendidas y sin repetirse', async () => {
  const GB = { U: { store: { get: () => null, set() {} } }, i18n: { t: (k) => k, text: (x) => x } };
  const icono = [];
  const nav = {
    setAppBadge: async (n) => void icono.push(n),
    clearAppBadge: () => (icono.push(0), Promise.reject(new Error('sin permiso'))), // que lo nieguen no es un error de la app
  };
  const document = { hidden: true, title: '' };
  const permiso = { permission: 'granted' };
  const abre = (navigator, top) => {
    const ctx = { window: { GB, top }, document, navigator, Notification: permiso };
    vm.runInNewContext(readFileSync(new URL('../js/feed.js', import.meta.url), 'utf8'), ctx);
    return Object.assign(Object.create(GB.Feed.prototype), { baseTitle: 'GraphBranch', notifySupported: true, notify: false, unread: 0, badge: null });
  };
  const feed = abre(nav);
  feed.updateTitle();
  assert.deepEqual(icono, [0], 'al abrir, borra la de la visita anterior');
  feed.unread = 2;
  feed.updateTitle();
  assert.equal(document.title, '(2) GraphBranch');
  assert.deepEqual(icono, [0], 'con las notificaciones apagadas, el ícono no cuenta');
  await feed.setNotify(true);
  feed.setBaseTitle('otro');
  assert.deepEqual(icono, [0, 2], 'el mismo número no se vuelve a pedir');
  feed.unread = 5;
  feed.updateTitle();
  await feed.setNotify(false);
  assert.deepEqual(icono, [0, 2, 5, 0]);
  await new Promise((r) => setTimeout(r)); // un rechazo sin atender haría fallar la prueba
  // lo negado se vuelve a pedir, un permiso retirado deja de contar y un marco no toca el ícono de otra ventana
  icono.length = 0;
  feed.updateTitle();
  assert.deepEqual(icono, [0]);
  feed.notify = true;
  permiso.permission = 'denied';
  feed.unread = 7;
  feed.updateTitle();
  assert.ok(!icono.includes(7));
  const marco = abre(nav, {});
  icono.length = 0;
  marco.updateTitle();
  assert.deepEqual(icono, []);
  const sin = abre({});
  sin.notify = true;
  sin.unread = 1;
  sin.updateTitle(); // un navegador sin esto sigue igual
});

test('en las horas sin avisos (ítem 305) no suena, no habla ni notifica; el globo y la cuenta del título siguen', () => {
  const GB = { U: { store: { get: () => null } }, i18n: { t: (k) => k, text: (x) => x } };
  vm.runInNewContext(readFileSync(new URL('../js/feed.js', import.meta.url), 'utf8'), { window: { GB }, document: { hidden: true } });
  const corre = (quiet) => {
    const hecho = [];
    const feed = Object.assign(Object.create(GB.Feed.prototype), { filters: { has: () => true }, sound: true, notify: true, unread: 0, quiet: () => quiet, onAlert: () => hecho.push('voz'), synth: { play: () => hecho.push('sonido') }, systemNotify: () => hecho.push('notificación'), toast: () => hecho.push('globo'), updateTitle: () => hecho.push('título') });
    feed.alert([{ id: '1', kind: 'push', title: 'x', time: 1 }]);
    return [hecho.sort(), feed.unread];
  };
  assert.deepEqual(corre(false), [['globo', 'notificación', 'sonido', 'título', 'voz'], 1]);
  assert.deepEqual(corre(true), [['globo', 'título'], 1]);
});
