#!/usr/bin/env node
/* Pruebas de los avisos en voz alta (js/voice.js, ítem 300), con una voz simulada.
   Uso: node --test tools/voice.test.mjs */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { pick, clean, batch, speaker } = createRequire(import.meta.url)('../js/voice.js');
const v = (lang, extra = {}) => ({ name: lang, lang, localService: true, default: false, ...extra });

test('la voz: del idioma de la app y del equipo, nunca una que hable por la red', () => {
  const voces = [v('en-US', { default: true }), v('es-ES', { name: 'red', localService: false }), v('es-MX'), v('es_CL')];
  assert.equal(pick(voces, 'es', 'es-CL').lang, 'es_CL', 'la de la región, también con guion bajo');
  assert.equal(pick(voces, 'es', 'es-AR').lang, 'es-MX', 'si no, la primera del equipo');
  assert.equal(pick([...voces, v('es-US', { default: true })], 'es', 'fr-FR').lang, 'es-US', 'o la de por defecto');
  assert.equal(pick([v('es-ES', { localService: false })], 'es'), null, 'solo por la red: ninguna');
  assert.equal(pick([v('es-ES', { localService: undefined })], 'es'), null, 'si no se sabe, tampoco');
  assert.equal(pick([v('es-CL'), v('es-CL', { name: 'elegida', default: true })], 'es', 'es-CL').name, 'elegida', 'entre las de la región, la que eligió la persona en su sistema');
  assert.equal(pick(voces, 'de'), null);
  assert.equal(pick([v('fil-PH')], 'fi'), null, 'fi no es fil');
  assert.equal(pick([], 'es'), null);
  assert.equal(pick(undefined, 'es'), null);
  const chinas = [v('zh-TW'), v('zh-CN')];
  assert.equal(pick(chinas, 'zh-Hans').lang, 'zh-CN');
  assert.equal(pick(chinas, 'zh-Hant').lang, 'zh-TW');
  assert.equal(pick([v('zh-HK'), v('zh-TW')], 'zh-Hant').lang, 'zh-TW');
  assert.equal(pick([v('zh-HK'), v('zh-TW')], 'zh-Hant', 'zh-HK').lang, 'zh-HK');
  assert.equal(pick([v('no-NO')], 'nb').lang, 'no-NO');
});

test('lo que se dice: sin direcciones ni marcas, en una línea y corto; de una tanda grande, dos y cuántos quedan', () => {
  assert.doesNotMatch(`${clean('hola [[slnc 9000]x]] chau [[volm 0')} ${clean('otro ]] final')}`, /\[\[|\]\]/, 'ni con un ] suelto ni repartida en dos avisos');
  assert.equal(clean('Ana  subió\n`fix`: ver https://ejemplo.com/a?b=1 [[volm 0]] **ya**'), 'Ana subió fix : ver ya');
  assert.equal(clean('\u2068feat/x\u2069'), 'feat/x');
  const largo = clean('palabra '.repeat(60));
  assert.ok(largo.length <= 161 && largo.endsWith('palabra…'), largo);
  assert.ok(!/[\ud800-\udbff]…$/.test(clean('😀'.repeat(200))), 'no parte un emoji');
  const mas = (n) => `${n} más`;
  assert.deepEqual(batch(['a', 'b', 'c'], mas), ['a', 'b', 'c']);
  assert.deepEqual(batch(['a', '', 'b', 'c', 'd', 'e'], mas), ['a', 'b', '3 más']);
});

test('habla de a una vez: lo que llega mientras tanto se junta, y si algo se traba sigue', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const dichas = [];
  let cortes = 0;
  const synth = { voces: [v('es-ES')], getVoices: () => synth.voces, speak: (u) => dichas.push(u), cancel: () => cortes++ };
  class Utterance {
    constructor(text) {
      this.text = text;
    }
  }
  const a = (text, rank = 0) => ({ text, rank });
  let callada = false;
  const quien = speaker({ synth, Utterance, lang: () => 'es', region: () => '', more: (n) => `${n} más`, quiet: () => callada });
  assert.equal(quien.ready(), true);
  quien.say([a('uno')]);
  quien.say([a('dos'), a('tres')]);
  quien.say([a('cuatro'), a('cinco')]);
  assert.deepEqual(dichas.map((u) => u.text), ['uno'], 'no se pisan');
  assert.equal(dichas[0].voice.lang, 'es-ES');
  dichas[0].onend();
  assert.equal(dichas[1].text, 'dos. tres. 2 más');
  quien.say([a('seis')]);
  synth.speaking = true;
  for (let i = 0; i < 3; i++) t.mock.timers.tick(30_000);
  assert.equal(cortes, 0, 'una frase larga que se está diciendo no se corta');
  synth.speaking = false;
  t.mock.timers.tick(30_000); // el navegador nunca avisó
  assert.equal(cortes, 1);
  assert.equal(dichas[2].text, 'seis');
  dichas[1].onerror?.({ error: 'interrupted' }); // el aviso tardío de la que se cortó no salta nada
  quien.say([a('siete')]);
  assert.equal(dichas.length, 3);
  quien.stop();
  dichas[2].onend();
  assert.equal(dichas.length, 3, 'apagada, lo que esperaba no se dice');
  synth.voces = [];
  quien.say([a('ocho')]);
  assert.equal(quien.ready(), false);
  assert.equal(dichas.length, 3, 'sin voz del equipo, nada');
  synth.voces = [v('es-ES')];
  quien.say([a('nueve')]);
  assert.equal(dichas[3].text, 'nueve', 'y lo que no se pudo decir no se guarda para después');
  quien.say([a('b'), a('c'), a('d'), a('falló', 3)]);
  dichas[3].onend();
  assert.equal(dichas[4].text, 'falló. b. 2 más', 'lo grave primero, aunque llegue al final');
  quien.say([a('tarde')]);
  callada = true;
  dichas[4].onend();
  assert.equal(dichas.length, 5, 'lo que esperaba turno al empezar las horas sin avisos ya no se dice');
  callada = false;
  quien.say([a('otra')]);
  synth.speaking = true; // un navegador que dice que habla para siempre
  for (let i = 0; i < 6; i++) t.mock.timers.tick(30_000);
  assert.equal(cortes, 3, 'tampoco lo traba');
});
