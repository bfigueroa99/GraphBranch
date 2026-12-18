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
