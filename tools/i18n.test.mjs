import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** i18n.js aislado, con los scripts de idioma en espera: `soltar(código)` los termina de cargar. */
function cargar(extra = {}) {
  const pendientes = new Map();
  const ctx = vm.createContext({
    ...extra,
    console,
    setTimeout,
    clearTimeout,
    URLSearchParams,
    location: { search: '' },
    navigator: { language: 'en', languages: ['en'] },
    document: {
      documentElement: { classList: { add() {} }, style: { setProperty() {} }, dataset: {}, setAttribute() {}, removeAttribute() {} },
      querySelectorAll: () => [],
      title: '',
      head: { appendChild: (s) => pendientes.set(s.src.match(/(\w+)\.js$/)[1], s) },
      createElement: () => ({}),
      addEventListener() {},
    },
    addEventListener() {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  });
  ctx.window = ctx;
  vm.runInContext(readFileSync(join(root, 'js', 'i18n.js'), 'utf8'), ctx, { filename: 'i18n.js' });
  const soltar = (code) => {
    ctx.GB.i18n.define(code, {});
    pendientes.get(code).onload();
  };
  return { i18n: ctx.GB.i18n, soltar, ctx };
}

test('setLocale: si se eligen dos idiomas seguidos, gana el último elegido aunque cargue antes', async () => {
  const { i18n, soltar, ctx } = cargar();
  soltar('en');
  await i18n.ready;
  const avisos = [];
  i18n.onChange((l) => avisos.push(l));
  const a = i18n.setLocale('de');
  const b = i18n.setLocale('fr');
  soltar('fr');
  soltar('de'); // el primero en elegirse termina de cargar último
  await Promise.all([a, b]);
  assert.equal(ctx.document.documentElement.lang, 'fr');
  assert.equal(i18n.locale, 'fr');
  assert.deepEqual(avisos, ['fr']);
  assert.equal(await a, 'fr', 'la llamada vieja devuelve el idioma vigente');
});

test('fmtWeeksAgo y fmtList: la semana de cada cifra y el separador de lista, en el idioma activo (las series por semana de la salud)', async () => {
  const { i18n, soltar } = cargar();
  soltar('en');
  await i18n.ready;
  const p = i18n.setLocale('es');
  soltar('es');
  await p;
  assert.deepEqual([0, 1, 7].map((k) => i18n.fmtWeeksAgo(k)), ['esta semana', 'la semana pasada', 'hace 7 semanas']);
  assert.equal(i18n.fmtList(['3 (hace 7 semanas)', '0 (la semana pasada)', '5 (esta semana)']), '3 (hace 7 semanas), 0 (la semana pasada), 5 (esta semana)');
  const q = i18n.setLocale('ar');
  soltar('ar');
  await q;
  assert.equal(i18n.fmtWeeksAgo(0), 'هذا الأسبوع');
  assert.ok(i18n.fmtList(['1', '2', '3']).includes('،'), 'en árabe, la coma árabe');
});

test('dayLabel reconoce ayer tras el salto al horario de verano', async () => {
  const tz = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    class FixedDate extends Date {
      static now() { return new Date('2026-03-09T04:30:00Z').getTime(); }
    }
    const { i18n, soltar } = cargar({ Date: FixedDate });
    soltar('en');
    await i18n.ready;
    assert.equal(i18n.dayLabel(Date.parse('2026-03-08T16:00:00Z')), 'yesterday');
  } finally {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  }
});

test('cada tipo del panel de actividad (GB.Feed.KINDS) tiene su rótulo kind.* en inglés', () => {
  const feed = readFileSync(join(root, 'js', 'feed.js'), 'utf8');
  const bloque = feed.slice(feed.indexOf('const KINDS = {'), feed.indexOf('};', feed.indexOf('const KINDS = {')));
  const tipos = [...bloque.matchAll(/^\s+'?([\w-]+)'?: \{ cat:/gm)].map((m) => m[1]);
  assert.ok(tipos.includes('branch-rename') && tipos.length > 20, `tipos leídos: ${tipos.join(', ')}`);
  let en = null;
  vm.runInNewContext(readFileSync(join(root, 'js', 'locales', 'en.js'), 'utf8'), { GB: { i18n: { define: (c, dict) => (en = dict) } } });
  for (const k of tipos) assert.equal(typeof en[`kind.${k}`], 'string', `falta kind.${k} en en.js`);
});

test('la fuente simulada y el botón que sigue lo nuevo no se llaman igual en ningún idioma (pedido GraphBranch#438, GB-6)', async () => {
  const { readdirSync } = await import('node:fs');
  const dir = join(root, 'js', 'locales');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    let dict = null;
    vm.runInNewContext(readFileSync(join(dir, f), 'utf8'), { GB: { i18n: { define: (_c, d) => (dict = d) } } }, { filename: f });
    const fuente = dict['status.demoLive'].toLowerCase();
    const boton = dict['follow.live'].toLowerCase();
    const estado = dict['status.live'].toLowerCase();
    // la insignia de arriba dice de dónde vienen los datos; el botón del grafo, que la vista sigue lo nuevo: ni uno
    // contiene al otro ni el botón repite el estado «en vivo» de la conexión
    assert.ok(!fuente.includes(boton) && !boton.includes(fuente), `${f}: «${dict['status.demoLive']}» y «${dict['follow.live']}» se confunden`);
    assert.notEqual(boton, estado, `${f}: el botón «${dict['follow.live']}» se llama como el estado de la conexión`);
  }
});

test('el botón de cerrar de un diálogo o un panel no se llama como el de un aviso (auditoría de Accesibilidad, iteración 523)', async () => {
  const { readdirSync } = await import('node:fs');
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  // un lector de pantalla dice el nombre del botón: «Cerrar aviso» dentro de «Clonar» o de la salud no es lo que cierra
  // los avisos se arman en js/feed.js; en la página, ningún botón lleva su nombre, y los de cerrar llevan el suyo
  assert.ok(!html.includes('toast.close'), 'un botón de index.html se llama «Cerrar aviso» (toast.close) y no es un aviso');
  const cierres = html.match(/data-i18n-attr="title:dialog\.close;aria-label:dialog\.close"/g) || [];
  assert.ok(cierres.length >= 14, `botones de cerrar con su nombre: ${cierres.length}`);
  for (const f of readdirSync(join(root, 'js', 'locales')).filter((x) => x.endsWith('.js'))) {
    let dict = null;
    vm.runInNewContext(readFileSync(join(root, 'js', 'locales', f), 'utf8'), { GB: { i18n: { define: (_c, d) => (dict = d) } } }, { filename: f });
    assert.ok(dict['dialog.close'] && dict['dialog.close'] !== dict['toast.close'], `${f}: «dialog.close» falta o es igual a «toast.close»`);
  }
});

test('el reloj de un tablero no arma un formato de fecha nuevo cada segundo', () => {
  let nuevos = 0;
  const contado = (O) => new Proxy(O, { construct: (T, args) => (nuevos++, new T(...args)) });
  const { i18n } = cargar({ Intl: { DateTimeFormat: contado(Intl.DateTimeFormat), NumberFormat: contado(Intl.NumberFormat), PluralRules: Intl.PluralRules, RelativeTimeFormat: Intl.RelativeTimeFormat, ListFormat: Intl.ListFormat } });
  const t0 = new Date(2026, 0, 5, 10, 0, 0).getTime(); // un lunes
  assert.match(i18n.fmtDayClock(t0), /^Mon 10:00:00/);
  const antes = nuevos;
  assert.ok(antes > 0, 'la cuenta mira lo que se usa');
  for (let i = 1; i <= 60; i++) i18n.fmtDayClock(t0 + i * 1000);
  assert.match(i18n.fmtDayClock(t0 + 61000), /10:01:01/);
  assert.equal(nuevos, antes);
  assert.equal(i18n.fmtPct(0.256), '26%');
});
