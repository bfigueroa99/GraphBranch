/* GraphBranch — los avisos en voz alta (ítem 300), con la voz del equipo (Web Speech API), para quien no mira la pantalla. Se
   enciende en Ajustes y viene apagado.

   Solo usa voces instaladas en el equipo (`localService`): las otras mandan el texto a un servicio de afuera, y un aviso puede
   ser de un repo privado. Sin una voz así en el idioma de la app, no dice nada y Ajustes lo cuenta.

   Sirve en el navegador (window.GB.voice) y en Node (require: lo usa tools/voice.test.mjs). */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.GB = root.GB || {}).voice = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const MAX = 160; // letras de un aviso: un título de commit entero puede durar medio minuto
  const SHOWN = 2; // de una tanda de más de tres, los dos primeros y cuántos quedan
  const STUCK = 30_000; // cada cuánto se mira si sigue hablando: hay navegadores que nunca avisan que terminaron
  const FOREVER = 180_000; // y hasta cuándo se le cree
  // los idiomas cuyo código no es el que llevan las voces
  const ALIAS = { nb: ['nb', 'no'], fil: ['fil', 'tl'], he: ['he', 'iw'], id: ['id', 'in'], 'zh-hans': ['zh-cn', 'zh-sg', 'zh-hans', 'cmn-cn', 'cmn-hans'], 'zh-hant': ['zh-tw', 'zh-hk', 'zh-hant', 'cmn-tw', 'cmn-hant'] };

  /** La voz para `lang` (el idioma de la app) entre las del equipo, o null: la de la región de la persona (`region`,
      navigator.language), si no la primera forma del idioma que haya; y entre varias, la de por defecto del sistema. Nunca una que hable por la red. */
  function pick(voices, lang, region = '') {
    const norm = (s) => String(s || '').replace(/_/g, '-').toLowerCase(); // Android las da con guion bajo
    const want = ALIAS[norm(lang)] || [norm(lang)];
    const local = [...(voices || [])].filter((v) => v?.localService === true);
    const groups = want.map((w) => local.filter((v) => norm(v.lang) === w || norm(v.lang).startsWith(w + '-')));
    const own = groups.flat().filter((v) => norm(v.lang) === norm(region));
    const from = own.length ? own : groups.find((g) => g.length) || [];
    return from.find((v) => v.default) || from[0] || null;
  }

  /** Un aviso como se dice: en una línea, sin direcciones, corto. */
  function clean(text) {
    const s = String(text ?? '')
      .replace(/\[\[[^\]]*\]\]/g, ' ') // órdenes para la voz de macOS: un título ajeno no la calla ni la cambia
      .replace(/\[(?=\[)|\](?=\])/g, ' ') // ni una a medias, que se cerraría con el aviso que sigue
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/[\u2066-\u2069\u200e\u200f`*_#<>|]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (s.length <= MAX) return s;
    const cut = [...s].slice(0, MAX).join('');
    return cut.slice(0, cut.lastIndexOf(' ') > MAX / 2 ? cut.lastIndexOf(' ') : cut.length) + '…';
  }

  /** Lo que se dice de una tanda: hasta tres avisos o, si son más, dos y cuántos quedan (`more(n)`). */
  function batch(lines, more) {
    const all = lines.map(clean).filter(Boolean);
    return all.length > SHOWN + 1 ? [...all.slice(0, SHOWN), more(all.length - SHOWN)] : all;
  }

  /** Quien habla. `o`: { synth (speechSynthesis), Utterance, lang(), region(), more(n) }. */
  function speaker(o) {
    let waiting = [];
    let current = null; // también la guarda: Chrome suelta la frase que nadie referencia y no avisa que terminó
    let timer = 0;

    const voice = () => pick(o.synth.getVoices(), o.lang(), o.region?.());

    /** `later`: sigue con lo que se juntó mientras hablaba; si entretanto empezaron las horas sin avisos, eso ya no se dice. */
    function next(later = false) {
      clearTimeout(timer);
      current = null;
      const v = waiting.length ? voice() : null;
      if (!v || (later && o.quiet?.())) return void (waiting = []);
      const lines = waiting.splice(0).sort((a, b) => (b.rank || 0) - (a.rank || 0)); // lo grave primero: si son muchos, no queda en «N más»
      const u = new o.Utterance(batch(lines.map((l) => l.text), o.more).join('. '));
      u.voice = v;
      u.lang = v.lang;
      const done = () => current === u && next(true);
      u.onend = u.onerror = done;
      current = u;
      const watch = (left) => {
        timer = setTimeout(() => {
          if (current !== u) return;
          if (o.synth.speaking && left > STUCK) return watch(left - STUCK); // una frase larga o una voz lenta
          o.synth.cancel();
          done();
        }, STUCK);
        timer.unref?.();
      };
      watch(FOREVER);
      o.synth.speak(u);
    }

    return {
      /** Si hay con qué hablar en el idioma de la app. */
      ready: () => !!voice(),
      /** Dice estos avisos ({ text, rank }: más rango, más grave); los que llegan mientras habla se juntan para después. */
      say(lines) {
        waiting.push(...lines);
        if (!current) next();
      },
      stop() {
        waiting = [];
        current = null;
        clearTimeout(timer);
        o.synth.cancel();
      },
    };
  }

  return { pick, clean, batch, speaker };
});
