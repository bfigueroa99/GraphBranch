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
