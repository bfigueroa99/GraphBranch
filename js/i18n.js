/* GraphBranch — internacionalización.

   - Los textos viven en js/locales/<código>.js (uno por idioma). El inglés es la
     base y el respaldo: lo que falte en un idioma se muestra en inglés.
   - El idioma sale de ?lang=, de la elección guardada o del navegador, en ese orden.
   - Fechas, números, "hace 5 min", "hoy"/"ayer" y los plurales salen de Intl, así que
     funcionan en cualquier idioma que el navegador conozca, también sin traducción.
   - Para agregar un idioma: crea js/locales/<código>.js y súmalo a LOCALES.

   Scripts clásicos (sin módulos) para que index.html funcione también desde file://. */
window.GB = window.GB || {};

(function (GB) {
  'use strict';

  /** Lee ?embed=1 y sus ajustes: &bg=transparent (o un color hex, p. ej. &bg=00ff00 para un croma en OBS) y
      &hide=notices,combo,legend,title,clock (lo que no debe verse; lo de siempre se ve) y &rotate=30 (cada cuántos
      segundos pasa al siguiente repo de ?repo=, de 5 a 3600; sin él, 0 y no rota) y &theme=light|dark (fija el
      tema de la capa; sin él, el del sistema) y &title=Texto (un rótulo propio sobre la capa: sin
      caracteres de control, hasta 60 letras; se pone con textContent, nunca como HTML) y &max=N (cuántas ramas muestra: la rama por defecto y
      las de commit más reciente; entero de 1 a 200, sin él, todas) y &spin=0 (apaga la rotación lenta de la vista 3D; solo
      0, off, false o no la apagan, y no toca lo que la persona guardó) y &view=2d|3d (fija la vista de la capa sin
      guardarla; sin él, la que la persona tenía) y &branch=nombre (deja solo esa rama y la rama por defecto;
      el nombre se compara tal cual, hasta 200 caracteres sin control, y nunca entra al DOM como HTML) y &pr=1 (deja solo
      las ramas con un PR abierto y la rama por defecto; solo 1, on, true o yes lo encienden). Sin ?embed, no hay nada. */
  const HIDE = ['notices', 'combo', 'legend', 'title', 'clock'];
  function embedOptions(search) {
    const q = new URLSearchParams(search || '');
    if (!q.has('embed') || /^(0|false|no|off)$/i.test(q.get('embed'))) return null;
    const bg = (q.get('bg') || '').trim().replace(/^#/, '');
    const hide = (q.get('hide') || '')
      .toLowerCase()
      .split(',')
      .map((x) => x.trim())
      .filter((x) => HIDE.includes(x));
    const rotate = /^\d{1,4}$/.test((q.get('rotate') || '').trim()) ? Number(q.get('rotate').trim()) : 0;
    const title = Array.from((q.get('title') || '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim())
      .slice(0, 60)
      .join('')
      .trim();
    const branch = (q.get('branch') || '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, '').trim().slice(0, 200);
    const max = /^\d{1,3}$/.test((q.get('max') || '').trim()) ? Number(q.get('max').trim()) : 0;
    return {
      title,
      branch,
      pr: /^(1|on|true|yes)$/i.test((q.get('pr') || '').trim()),
      max: max >= 1 && max <= 200 ? max : 0,
      theme: /^(light|dark)$/i.test((q.get('theme') || '').trim()) ? q.get('theme').trim().toLowerCase() : '',
      view: /^(2d|3d)$/i.test((q.get('view') || '').trim()) ? q.get('view').trim().toLowerCase() : '',
      spin: !/^(0|off|false|no)$/i.test((q.get('spin') || '').trim()),
      rotate: rotate >= 5 && rotate <= 3600 ? rotate : 0,
      clear: /^transparent$/i.test(bg),
      color: /^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(bg) ? '#' + bg.toLowerCase() : '',
      hide: [...new Set(hide)],
    };
  }
  GB.embedOptions = embedOptions;

  /** Lee ?host=1 (el modo anfitrión: la página dentro del marco aislado de PantherIA, que le presta la red) y sus
      ajustes: &theme=light|dark y &quality=high|medium|low|2d (lo que no sea de esa lista queda vacío). Sin ?host, o con
      0, false, no u off, no hay nada. */
  function hostOptions(search) {
    const q = new URLSearchParams(search || '');
    if (!q.has('host') || /^(0|false|no|off)$/i.test(q.get('host'))) return null;
    const pick = (name, re) => (re.test((q.get(name) || '').trim()) ? q.get(name).trim().toLowerCase() : '');
    return { theme: pick('theme', /^(light|dark)$/i), quality: pick('quality', /^(high|medium|low|2d)$/i) };
  }
  GB.hostOptions = hostOptions;

  /* ?embed=1 y ?host=1: la página dentro de un iframe (el grafo y los avisos, o el modo anfitrión). Se marca aquí, antes de pintar
     nada, para que la interfaz completa no parpadee. */
  try {
    /* ?host=1 vale solo dentro de un marco, y gana sobre ?embed=1: marca `host` y no `embed`. */
    const h = window.parent !== window ? hostOptions(location.search) : null;
    if (h) {
      const de = document.documentElement;
      de.classList.add('host');
      if (h.theme) de.setAttribute('data-theme', h.theme);
    }
    const o = h ? null : embedOptions(location.search);
    if (o) {
      const de = document.documentElement;
      de.classList.add('embed');
      if (o.clear) de.classList.add('embed-clear');
      if (o.color) {
        de.classList.add('embed-color');
        de.style.setProperty('--embed-bg', o.color);
      }
      if (o.theme) de.setAttribute('data-theme', o.theme);
      for (const h of o.hide) de.classList.add('embed-hide-' + h);
    }
  } catch {
    /* sin query string */
  }

  /** Idiomas con traducción. `name` es el nombre en el propio idioma (autónimo). */
  const LOCALES = [
    { code: 'en', name: 'English' },
    { code: 'es', name: 'Español' },
    { code: 'zh-Hans', name: '简体中文' },
    { code: 'zh-Hant', name: '繁體中文' },
    { code: 'hi', name: 'हिन्दी' },
    { code: 'ar', name: 'العربية', rtl: true },
    { code: 'pt', name: 'Português' },
    { code: 'bn', name: 'বাংলা' },
    { code: 'ru', name: 'Русский' },
    { code: 'ja', name: '日本語' },
    { code: 'fr', name: 'Français' },
    { code: 'de', name: 'Deutsch' },
    { code: 'ko', name: '한국어' },
    { code: 'it', name: 'Italiano' },
    { code: 'tr', name: 'Türkçe' },
    { code: 'vi', name: 'Tiếng Việt' },
    { code: 'id', name: 'Bahasa Indonesia' },
    { code: 'ms', name: 'Bahasa Melayu' },
    { code: 'fil', name: 'Filipino' },
    { code: 'th', name: 'ไทย' },
    { code: 'fa', name: 'فارسی', rtl: true },
    { code: 'ur', name: 'اردو', rtl: true },
    { code: 'he', name: 'עברית', rtl: true },
    { code: 'ta', name: 'தமிழ்' },
    { code: 'sw', name: 'Kiswahili' },
    { code: 'nl', name: 'Nederlands' },
    { code: 'pl', name: 'Polski' },
    { code: 'uk', name: 'Українська' },
    { code: 'cs', name: 'Čeština' },
    { code: 'sk', name: 'Slovenčina' },
    { code: 'hu', name: 'Magyar' },
    { code: 'ro', name: 'Română' },
    { code: 'bg', name: 'Български' },
    { code: 'hr', name: 'Hrvatski' },
    { code: 'el', name: 'Ελληνικά' },
    { code: 'sv', name: 'Svenska' },
    { code: 'da', name: 'Dansk' },
    { code: 'nb', name: 'Norsk bokmål' },
    { code: 'fi', name: 'Suomi' },
    { code: 'ca', name: 'Català' },
  ];
  const BY_CODE = new Map(LOCALES.map((l) => [l.code, l]));
  const FALLBACK = 'en';
  const STORE_KEY = 'graphbranch:lang';
  const LOAD_TIMEOUT = 4000;

  /** Códigos antiguos o regionales que apuntan a un idioma de la lista. */
  const ALIAS = { iw: 'he', in: 'id', no: 'nb', nn: 'nb', tl: 'fil', mo: 'ro', sh: 'hr' };

  const dicts = {};
  const loading = new Map();
  const listeners = [];
  const cache = new Map();
  let locale = FALLBACK;
  let pedidos = 0; // cuenta de setLocale, para descartar los que llegan tarde

  // carpeta de los idiomas, relativa a este script (funciona también bajo file://)
  const localesUrl = (() => {
    try {
      return new URL('locales/', document.currentScript.src).href;
    } catch {
      return 'js/locales/';
    }
  })();

  /* ---------- elección del idioma ---------- */

  /** Convierte una etiqueta BCP 47 (p. ej. "pt-BR", "zh-TW") en un idioma de la lista, o null. */
  function resolve(tag) {
    const parts = String(tag || '').replace(/_/g, '-').split('-').filter(Boolean);
    if (!parts.length) return null;
    const lang = parts[0].toLowerCase();
    if (lang === 'zh') {
      const script = parts.find((p) => /^[A-Za-z]{4}$/.test(p));
      const region = parts.slice(1).find((p) => /^([A-Za-z]{2}|\d{3})$/.test(p));
      const trad = script ? /^hant$/i.test(script) : /^(TW|HK|MO)$/i.test(region || '');
      return trad ? 'zh-Hant' : 'zh-Hans';
    }
    const code = ALIAS[lang] || lang;
    return BY_CODE.has(code) ? code : null;
  }

  function readStored() {
    try {
      const v = JSON.parse(localStorage.getItem(STORE_KEY));
      return BY_CODE.has(v) ? v : null;
    } catch {
      return null;
    }
  }

  function writeStored(code) {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(code));
    } catch {
      /* sin almacenamiento: la app funciona igual */
    }
  }

  function detect() {
    let fromUrl = null;
    try {
      fromUrl = resolve(new URLSearchParams(location.search).get('lang'));
    } catch {
      /* sin query string */
    }
    if (fromUrl) return fromUrl;
    const stored = readStored();
    if (stored) return stored;
    const prefs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language]) || [];
    for (const tag of prefs) {
      const code = resolve(tag);
      if (code) return code;
    }
    return FALLBACK;
  }

  /* ---------- carga de diccionarios ---------- */

  function define(code, dict) {
    dicts[code] = dict;
  }

  /** Carga js/locales/<código>.js. Resuelve true si quedó disponible. */
  function load(code) {
    if (dicts[code]) return Promise.resolve(true);
    if (loading.has(code)) return loading.get(code);
    const p = new Promise((done) => {
      const s = document.createElement('script');
      const finish = (ok) => {
        clearTimeout(timer);
        s.onload = s.onerror = null;
        loading.delete(code);
        done(ok && !!dicts[code]);
      };
      const timer = setTimeout(() => finish(false), LOAD_TIMEOUT);
      s.onload = () => finish(true);
      s.onerror = () => finish(false);
      s.src = `${localesUrl}${code}.js`;
      document.head.appendChild(s);
    });
    loading.set(code, p);
    return p;
  }

  /* ---------- traducción ---------- */

  const pluralRules = (loc) => {
    const k = 'pr:' + loc;
    if (!cache.has(k)) cache.set(k, new Intl.PluralRules(loc));
    return cache.get(k);
  };

  /** Busca la clave en el idioma actual y, si falta, en inglés. Devuelve el valor y el idioma que lo aportó. */
  function lookup(key) {
    const own = dicts[locale] && dicts[locale][key];
    if (own !== undefined) return { value: own, loc: locale };
    const base = dicts[FALLBACK] && dicts[FALLBACK][key];
    if (base !== undefined) return { value: base, loc: FALLBACK };
    return null;
  }

  const escapeHTML = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  /** Aplica plural y {parámetros}. Para plurales, `n` decide la forma y se muestra con el formato del idioma. */
  function format(found, params, escape) {
    let v = found.value;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const n = Number(params && params.n);
      v = v[pluralRules(found.loc).select(Number.isFinite(n) ? n : 1)] ?? v.other;
    }
    return String(v).replace(/\{(\w+)\}/g, (m, name) => {
      if (!params || !(name in params)) return m;
      const val = name === 'n' && typeof params.n === 'number' ? fmtNum(params.n) : params[name];
      return escape ? escape(val) : String(val);
    });
  }

  /** Texto traducido (sin HTML). Si no existe la clave, devuelve la clave. */
  function t(key, params) {
    const found = lookup(key);
    return found ? format(found, params) : key;
  }

  /** Igual que t(), pero la plantilla es HTML de confianza (<em>, <code>…) y los parámetros se escapan. */
  function html(key, params) {
    const found = lookup(key);
    return found ? format(found, params, escapeHTML) : escapeHTML(key);
  }

  /** Lista de textos (p. ej. mensajes de ejemplo). */
  function list(key) {
    const found = lookup(key);
    return found && Array.isArray(found.value) ? found.value : [];
  }

  const has = (key) => lookup(key) !== null;

  /** Mensaje diferido: se traduce al mostrarlo, así cambiar de idioma lo actualiza. */
  const msg = (key, params) => ({ $i18n: key, params });
  const text = (m) => (m && typeof m === 'object' && m.$i18n ? t(m.$i18n, m.params) : m == null ? '' : String(m));

  /* ---------- formatos según el idioma (Intl) ---------- */

  function intl(kind, opts) {
    const k = `${kind}:${locale}:${JSON.stringify(opts || {})}`;
    if (!cache.has(k)) {
      try {
        cache.set(k, new Intl[kind](locale, opts));
      } catch {
        cache.set(k, new Intl[kind](FALLBACK, opts));
      }
    }
    return cache.get(k);
  }

  const fmtNum = (n) => intl('NumberFormat').format(Number(n));
  /** Dólares, como los cobran los servicios de IA: con centavos hasta 100, sin ellos desde ahí. */
  const fmtUsd = (n) => intl('NumberFormat', { style: 'currency', currency: 'USD', maximumFractionDigits: Math.abs(Number(n)) < 100 ? 2 : 0 }).format(Number(n) || 0);
  /** Un porcentaje sin decimales. */
  const fmtPct = (x) => intl('NumberFormat', { style: 'percent', maximumFractionDigits: 0 }).format(x);
  /** La hora con segundos, y el día de la semana con ella (el reloj de un tablero). */
  const fmtClock = (ms) => intl('DateTimeFormat', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(ms);
  const fmtDayClock = (ms) => `${intl('DateTimeFormat', { weekday: 'short' }).format(ms)} ${fmtClock(ms)}`;
  const fmtDate = (ms) => intl('DateTimeFormat', { day: 'numeric', month: 'short', year: 'numeric' }).format(ms);
  /** «14 días», con la palabra entera. */
  const fmtDays = (n) => intl('NumberFormat', { style: 'unit', unit: 'day', unitDisplay: 'long' }).format(n);
  /** Un día que es la medianoche UTC (los de /traffic): la misma fecha en cualquier zona horaria. */
  const fmtDayUTC = (ms) => intl('DateTimeFormat', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(ms);
  const fmtDateTime = (ms) => intl('DateTimeFormat', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(ms);
  const fmtDayLong = (ms) => intl('DateTimeFormat', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(ms);
  const fmtTime = (ms) => intl('DateTimeFormat', { hour: '2-digit', minute: '2-digit' }).format(ms);
  const fmtWeekdayDate = (ms) => intl('DateTimeFormat', { weekday: 'short', day: 'numeric', month: 'short' }).format(ms);
  const fmtSeconds = (s) => intl('NumberFormat', { style: 'unit', unit: 'second', unitDisplay: 'narrow' }).format(s);
  const fmtUnit = (n, unit) => intl('NumberFormat', { style: 'unit', unit, unitDisplay: 'short' }).format(n);
  /** «esta semana», «la semana pasada», «hace 3 semanas»… (k semanas atrás) en el idioma activo. */
  const fmtWeeksAgo = (k) => intl('RelativeTimeFormat', { numeric: 'auto' }).format(-k, 'week');
  /** Una lista corta con el separador del idioma («a, b, c»; «a، و b» en árabe), sin la «y» de una enumeración. */
  const fmtList = (items) => intl('ListFormat', { type: 'unit', style: 'short' }).format(items);

  /** "ahora", "hace 5 min", "5 minutes ago", "5分前"…; pasado un mes, la fecha. */
  function timeAgo(ms, now = Date.now()) {
    if (!ms) return '';
    const rel = intl('RelativeTimeFormat', { numeric: 'always', style: 'short' });
    const s = Math.max(0, Math.round((now - ms) / 1000));
    if (s < 5) return intl('RelativeTimeFormat', { numeric: 'auto', style: 'short' }).format(0, 'second');
    if (s < 60) return rel.format(-s, 'second');
    const m = Math.round(s / 60);
    if (m < 60) return rel.format(-m, 'minute');
    const h = Math.round(m / 60);
    if (h < 24) return rel.format(-h, 'hour');
    const d = Math.round(h / 24);
    if (d < 30) return rel.format(-d, 'day');
    return fmtDate(ms);
  }

  /** Un lapso corto ("3 d", "5 h", "20 min") en el idioma activo: el mayor de días, horas o minutos. */
  function fmtSpan(ms) {
    const m = Math.max(0, Math.round(ms / 6e4));
    if (m < 60) return fmtUnit(m, 'minute');
    if (m < 1440) return fmtUnit(Math.round(m / 60), 'hour');
    return fmtUnit(Math.round(m / 1440), 'day');
  }

  /** Etiqueta de un día en los ejes: "hoy", "ayer" o "lun, 3 oct". */
  function dayLabel(ms) {
    const key = (time) => {
      const d = new Date(time);
      return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    };
    const k = key(ms);
    const auto = () => intl('RelativeTimeFormat', { numeric: 'auto' });
    const now = Date.now();
    if (k === key(now)) return auto().format(0, 'day');
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (k === key(yesterday)) return auto().format(-1, 'day');
    return fmtWeekdayDate(ms);
  }

  /* ---------- DOM estático ---------- */

  /** Traduce los elementos con data-i18n (texto), data-i18n-html (HTML) y data-i18n-attr ("atributo:clave;…"). */
  function apply(root = document) {
    for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
    for (const el of root.querySelectorAll('[data-i18n-html]')) el.innerHTML = html(el.dataset.i18nHtml);
    for (const el of root.querySelectorAll('[data-i18n-attr]')) {
      for (const pair of el.dataset.i18nAttr.split(';')) {
        const i = pair.indexOf(':');
        if (i > 0) el.setAttribute(pair.slice(0, i).trim(), t(pair.slice(i + 1).trim()));
      }
    }
  }

  function setDocument() {
    const root = document.documentElement;
    root.lang = locale;
    root.dir = BY_CODE.get(locale)?.rtl ? 'rtl' : 'ltr';
    root.dataset.lang = locale; // también destapa la interfaz (ver styles.css)
  }

  /** Cambia el idioma: carga su diccionario, actualiza el documento y avisa a quien escuche. */
  async function setLocale(code, { persist = true } = {}) {
    const next = BY_CODE.has(code) ? code : FALLBACK;
    const turno = ++pedidos;
    await Promise.all([load(FALLBACK), load(next)]);
    if (turno !== pedidos) return locale; // se pidió otro idioma después: gana el último, no el que carga último
    locale = dicts[next] ? next : FALLBACK;
    if (persist) writeStored(locale);
    setDocument();
    apply();
    for (const fn of listeners) {
      try {
        fn(locale);
      } catch (err) {
        console.error(err);
      }
    }
    return locale;
  }

  const onChange = (fn) => listeners.push(fn);

  /* ---------- arranque ---------- */

  const initial = detect();
  locale = initial;
  const ready = Promise.all([load(FALLBACK), load(initial)]).then(() => {
    locale = dicts[initial] ? initial : FALLBACK;
    setDocument();
    apply();
  });
  // si algo se cuelga, no dejes la interfaz oculta para siempre
  setTimeout(() => {
    if (!document.documentElement.dataset.lang) setDocument();
  }, LOAD_TIMEOUT + 500);

  GB.i18n = {
    locales: LOCALES,
    ready,
    define,
    load,
    setLocale,
    onChange,
    apply,
    resolve,
    t,
    html,
    list,
    has,
    msg,
    text,
    fmtNum,
    fmtUsd,
    fmtPct,
    fmtClock,
    fmtDayClock,
    fmtDate,
    fmtDayUTC,
    fmtDays,
    fmtDayLong,
    fmtDateTime,
    fmtTime,
    fmtSeconds,
    fmtUnit,
    fmtWeeksAgo,
    fmtList,
    fmtSpan,
    timeAgo,
    dayLabel,
    get locale() {
      return locale;
    },
    get dir() {
      return BY_CODE.get(locale)?.rtl ? 'rtl' : 'ltr';
    },
  };
})(window.GB);
