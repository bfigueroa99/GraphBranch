#!/usr/bin/env node
/* Pruebas de «Traducir» en la ficha de un commit (ítem 320): js/translate.js con un navegador simulado, sin red.

     node --test                    todas las pruebas (archivos *.test.mjs)
     node tools/translate.test.mjs  solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ventana = { window: { GB: {} }, setTimeout, clearTimeout };
vm.runInNewContext(readFileSync(new URL('../js/translate.js', import.meta.url), 'utf8'), ventana);
const { create, can } = ventana.window.GB.translate;
const plain = (x) => JSON.parse(JSON.stringify(x));

/** Un navegador que «traduce» poniendo el idioma delante; `calls`, lo que se le pidió. */
function browser({ detected = [{ detectedLanguage: 'en', confidence: 0.98 }], available = 'available', fail = null, active = true } = {}) {
  const calls = [];
  const api = {
    navigator: { userActivation: { isActive: active } },
    LanguageDetector: { create: async () => (calls.push('detector'), { detect: async (t) => (calls.push(`detect:${t}`), detected) }) },
    Translator: {
      availability: async (p) => (calls.push(`${p.sourceLanguage}>${p.targetLanguage}`), available),
      create: async (p) => {
        calls.push('create');
        if (api.fail) throw Object.assign(new Error('x'), { name: api.fail });
        return { translate: async (t) => `[${p.targetLanguage}] ${t}` };
      },
    },
    fail,
    calls,
  };
  return api;
}

test('sin las dos piezas del navegador no se ofrece', async () => {
  assert.equal(can(), false);
  const api = browser();
  assert.equal(create(api).can(), true);
  assert.equal(create({ Translator: api.Translator }).can(), false);
  assert.deepEqual(plain(await create({}).run('Fix it', 'es')), { state: 'none' });
});

test('en la app de escritorio y metida en otra página no se ofrece: las piezas están, pero no sirven', () => {
  assert.equal(create({ ...browser(), GBDesktop: {} }).can(), false);
  assert.equal(create({ ...browser(), self: 1, top: 2 }).can(), false);
});

test('un navegador que no contesta no deja el botón ocupado, y se puede volver a intentar', async () => {
  const api = browser();
  const nunca = () => new Promise(() => {});
  const { availability, create: make } = api.Translator;
  api.Translator.availability = nunca;
  const t = create(api, { askMs: 5, makeMs: 5 });
  assert.equal((await t.run('Fix it', 'es')).state, 'none');
  Object.assign(api.Translator, { availability, create: nunca });
  assert.equal((await t.run('Fix it', 'es')).state, 'none');
  api.Translator.create = make;
  assert.equal((await t.run('Fix it', 'es')).state, 'ok');
  const detectores = api.LanguageDetector.create; // un detector colgado no se guarda para el próximo intento
  const roto = { ...api, LanguageDetector: { create: async () => ({ detect: nunca }) } };
  const u = create(roto, { askMs: 5, makeMs: 5 });
  assert.equal((await u.run('Fix it', 'es')).state, 'none');
  roto.LanguageDetector.create = detectores;
  assert.equal((await u.run('Fix it', 'es')).state, 'ok');
});

test('traduce el mensaje y deja el tipo de la convención como está, y no lo pide dos veces', async () => {
  const api = browser();
  const t = create(api);
  assert.equal(t.known('feat(ui): add a dark mode', 'es'), null);
  assert.deepEqual(plain(await t.run('feat(ui): add a dark mode', 'es')), { state: 'ok', text: 'feat(ui): [es] add a dark mode' });
  assert.deepEqual(api.calls, ['detector', 'detect:add a dark mode', 'en>es', 'create']);
  assert.equal(t.known('feat(ui): add a dark mode', 'es'), 'feat(ui): [es] add a dark mode');
  await t.run('feat(ui): add a dark mode', 'es');
  assert.equal(api.calls.length, 4);
  await t.run('Fix the login', 'es');
  assert.deepEqual(api.calls.slice(4), ['detect:Fix the login', 'en>es'], 'el traductor de ese par ya está hecho');
});

test('los idiomas que el traductor nombra de otra forma', async () => {
  for (const [locale, code] of [['nb', 'no'], ['zh-Hans', 'zh'], ['zh-Hant', 'zh-Hant'], ['pt', 'pt']]) {
    const api = browser();
    await create(api).run('Fix the login', locale);
    assert.ok(api.calls.includes(`en>${code}`), locale);
  }
});

test('ya está en tu idioma, sin crear un traductor; el chino simplificado y el tradicional sí se traducen', async () => {
  const en = (code) => browser({ detected: [{ detectedLanguage: code, confidence: 0.9 }] });
  for (const [code, locale] of [['es', 'es'], ['pt-BR', 'pt'], ['no', 'nb'], ['zh', 'zh-Hans'], ['zh-Hant', 'zh-Hant']]) {
    const api = en(code);
    assert.deepEqual(plain(await create(api).run('Hola', locale)), { state: 'same' }, code);
    assert.ok(!api.calls.includes('create'));
  }
  assert.equal((await create(en('zh')).run('修复登录', 'zh-Hant')).state, 'ok');
  assert.equal((await create(en('hi-Latn')).run('Login theek karo', 'hi')).state, 'ok');
});

test('lo que el navegador no puede: idioma dudoso, par que no tiene, mensaje vacío o un fallo, y el próximo intento empieza de nuevo', async () => {
  for (const detected of [[], [{ detectedLanguage: 'und', confidence: 1 }], [{ detectedLanguage: 'la', confidence: 0.3 }]]) assert.equal((await create(browser({ detected })).run('wip', 'es')).state, 'none');
  assert.equal((await create(browser({ available: 'unavailable' })).run('Fix it', 'fil')).state, 'none');
  assert.equal((await create(browser()).run('fix:  ', 'es')).state, 'none');
  const api = browser({ fail: 'NotSupportedError' });
  const t = create(api);
  assert.equal((await t.run('Fix it', 'es')).state, 'none');
  api.fail = null;
  assert.equal((await t.run('Fix it', 'es')).state, 'ok');
});

test('si bajar el idioma gastó el permiso de la pulsación, pide pulsar otra vez', async () => {
  assert.equal((await create(browser({ fail: 'NotAllowedError', active: false })).run('Fix it', 'es')).state, 'again');
  assert.equal((await create(browser({ fail: 'NotAllowedError' })).run('Fix it', 'es')).state, 'none', 'con el permiso intacto lo prohíbe otra cosa: no se pide en vano');
});
