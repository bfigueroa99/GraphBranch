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
