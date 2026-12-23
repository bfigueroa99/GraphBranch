/* GraphBranch — el mensaje de un commit en el idioma de la página (ítem 320), con el traductor que traen algunos navegadores
   (Translator y LanguageDetector: hoy, Chrome y Edge). Traduce en el propio equipo: el mensaje no sale hacia ningún servidor, ni de
   GraphBranch ni de otro. Donde esas dos piezas no están o no sirven, el botón no sale: en la app de escritorio Electron las nombra pero
   no trae el modelo, y metida en otra página el navegador no las presta. */
(function (GB) {
  'use strict';

  // los idiomas de la página que el traductor nombra de otra forma; los demás, igual
  const CODES = { nb: 'no', 'zh-Hans': 'zh' };
  const codeOf = (locale) => CODES[locale] || String(locale);
  const base = (code) => String(code).split('-')[0].toLowerCase();
  const isChinese = (code) => base(code) === 'zh';
  /** ¿Es el mismo idioma? El chino tradicional y el simplificado se traducen entre sí; «pt-BR» y «pt», no. Uno escrito con letras
      latinas («hi-Latn») no es lo que lee quien tiene la página en ese idioma. */
  const same = (a, b) => (isChinese(a) && isChinese(b) ? /hant/i.test(a) === /hant/i.test(b) : base(a) === base(b) && !/latn/i.test(a));

  const MIN = 0.5; // por debajo de esta confianza, el idioma detectado es un azar: en textos cortos pasa seguido
  const MAX = 2000; // letras: el título de un commit; uno más largo se corta antes de traducirlo
  const KEEP = 200; // traducciones que se recuerdan
  const ASK_MS = 8000; // lo que se espera una respuesta del navegador
  const MAKE_MS = 180000; // y a que prepare un idioma, que puede ser una descarga

  /** El traductor de una página: `api` son las dos piezas del navegador (`window`, o una simulada en las pruebas). */
  function create(api, { askMs = ASK_MS, makeMs = MAKE_MS } = {}) {
    const done = new Map(); // «idioma\ntexto» → la traducción
    const makers = new Map(); // «de>a» → su traductor, y el detector: cuestan crear

    const can = () => !api.GBDesktop && api.self === api.top && typeof api.Translator?.create === 'function' && typeof api.LanguageDetector?.create === 'function';
    const keyOf = (text, locale) => `${locale}\n${text}`;
    const known = (text, locale) => done.get(keyOf(text, locale)) || null;

    /** Una promesa con tope: el navegador puede no contestar nunca, y el botón no se queda ocupado. */
    const within = (ms, p) => {
      let timer;
      return Promise.race([p, new Promise((_, no) => (timer = setTimeout(() => no(new Error('sin respuesta')), ms)))]).finally(() => clearTimeout(timer));
    };

    /** Guarda lo que se está creando mientras sirva: si falla o no contesta, el próximo intento empieza de nuevo. */
    const keep = (map, key, make) => {
      if (!map.has(key)) {
        const p = within(makeMs, Promise.resolve().then(make));
        map.set(key, p);
        p.catch(() => map.get(key) === p && map.delete(key));
      }
      return map.get(key);
    };

    /** Traduce `text` a `locale`: `{ state: 'ok', text }`; 'same' si ya está en ese idioma; 'again' si bajar el idioma gastó el
        permiso que da la pulsación y hay que pulsar otra vez; y 'none' si el navegador no puede. No lanza. El tipo de un commit
        convencional («feat(ui):») no se traduce ni cuenta para saber el idioma. */
    async function run(text, locale) {
      const whole = String(text || '').trim();
      const cut = whole.slice(0, MAX);
      const [, head = '', body = ''] = /^([a-z]+(?:\([^()\n]{1,40}\))?!?:(?:\s+|$))?([\s\S]*)$/i.exec(cut) || [];
      if (!can() || !body.trim()) return { state: 'none' };
      const had = known(whole, locale);
      if (had) return { state: 'ok', text: had };
      try {
        const detector = await keep(makers, 'detector', () => api.LanguageDetector.create());
        const [best] = (await within(askMs, detector.detect(body)).catch((err) => (makers.delete('detector'), Promise.reject(err)))) || [];
        if (!best || best.detectedLanguage === 'und' || !(best.confidence >= MIN)) return { state: 'none' };
        const pair = { sourceLanguage: best.detectedLanguage, targetLanguage: codeOf(locale) };
        if (same(pair.sourceLanguage, pair.targetLanguage)) return { state: 'same' };
        if (api.Translator.availability && (await within(askMs, api.Translator.availability(pair))) === 'unavailable') return { state: 'none' };
        const translator = await keep(makers, `${pair.sourceLanguage}>${pair.targetLanguage}`, () => api.Translator.create(pair));
        const out = String((await within(makeMs, translator.translate(body))) || '').trim();
        if (!out) return { state: 'none' };
        done.set(keyOf(whole, locale), head + out);
        if (done.size > KEEP) done.delete(done.keys().next().value);
        return { state: 'ok', text: head + out };
      } catch (err) {
        return { state: err?.name === 'NotAllowedError' && api.navigator?.userActivation?.isActive === false ? 'again' : 'none' };
      }
    }
    return { can, known, run };
  }

  GB.translate = { ...create(window), create };
})((window.GB = window.GB || {}));
