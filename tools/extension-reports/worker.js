/* Los informes de errores de la extensión de navegador: el fondo de la copia que arma tools/sentry-extension.mjs (la que
   está en browser-extension/ no lo lleva). Recibe de content.js el error que falló al poner el botón, y los suyos, y los
   manda con js/sentry.js, el mismo que usan la web y el escritorio: ahí se limpian. Apagado hasta que la persona lo prende
   en las opciones. Chrome lo corre como service worker y Firefox como página de eventos: los dos lo apagan cuando está
   quieto, así que lo que hay que recordar (cuántos van, cuáles, si Sentry pidió parar) vive en chrome.storage. */
if (typeof importScripts === 'function') importScripts('sentry.js', 'repo.js', 'config.js'); // en Firefox los trae el manifiesto
(function (root) {
  'use strict';
  const PER_HOUR = 5;
  const HOUR = 3600e3;
  const SEEN_MAX = 50; // errores ya mandados que se recuerdan: el mismo no vuelve a salir
  const { release, environment, dsn } = root.GB_REPORTS;
  const S = root.GB.sentry;

  /** El archivo de un cuadro, sin el id de la extensión (en Firefox es distinto en cada instalación, y la identificaría). */
  function fileOf(loc) {
    const m = /^(?:chrome|moz)-extension:\/\/[^/]+\/([\w.-]+)$/.exec(String(loc).replace(/[?#].*$/, ''));
    return m && !m[1].includes('..') ? `app:///browser-extension/${m[1]}` : null;
  }

  /** El repo de la pestaña, solo para borrarlo del mensaje: ni la dirección ni el repo se mandan. */
  function namesOf(url) {
    const target = root.GBRepo.targetFromUrl(String(url || '')) || '';
    const parts = target.replace(/^https:\/\/[^/]+\//, '').split('/').filter(Boolean);
    return parts.length ? [parts.join('/'), ...parts] : [];
  }

  /** Prendido por la persona y, en Firefox 140 o posterior, con el permiso de datos que ella puede quitar en about:addons. */
  async function allowed() {
    if ((await chrome.storage.local.get('reports')).reports !== true) return false;
    const data = (await chrome.permissions.getAll()).data_collection;
    return !Array.isArray(data) || data.includes('technicalAndInteraction');
  }

  async function send(rec, url) {
    if (!(await allowed())) return;
    const names = namesOf(url);
    const now = Date.now();
    const old = (await chrome.storage.local.get('reportLog')).reportLog || {};
    const log = { since: old.since, sent: Number(old.sent) || 0, seen: Array.isArray(old.seen) ? old.seen : [], stopped: Number(old.stopped) || 0 };
    if (!(now - log.since < HOUR && now >= log.since)) Object.assign(log, { since: now, sent: 0 });
    const frame = S.frames(rec.stack, { names, fileOf }).at(-1);
    const key = [release, rec.type, S.scrubText(rec.message, names), frame?.filename, frame?.lineno].join('|');
    if (now < log.stopped || log.sent >= PER_HOUR || log.seen.includes(key)) return;
    log.sent++;
    log.seen = [...log.seen, key].slice(-SEEN_MAX);
    await chrome.storage.local.set({ reportLog: log }); // antes de mandar: si el navegador lo apaga en medio, igual cuenta
    const client = S.createClient({ dsn, fetch: root.fetch.bind(root), auth: 'query', fileOf, release, environment, os: S.osName(root.navigator), surface: 'extension', max: 1 });
    const { status } = await client.report(rec, names);
    // sin red o con Sentry caído no llegó: si vuelve a pasar, se intenta otra vez (cuenta para el tope por hora)
    if (!status || status >= 500) await chrome.storage.local.set({ reportLog: { ...log, seen: log.seen.filter((k) => k !== key) } });
    // Sentry pide esperar, o ya no acepta la clave: no se insiste
    if (status === 429 || status === 401 || status === 403) await chrome.storage.local.set({ reportLog: { ...log, stopped: now + (status === 429 ? HOUR : 24 * HOUR) } });
  }

  // de a uno: dos pestañas que fallan a la vez no se pisan la cuenta
  let queue = Promise.resolve();
  const report = (rec, url) => (queue = queue.then(() => send(rec, url)).catch(() => {}));

  chrome.runtime.onMessage.addListener((msg, sender) => {
    if (sender.id !== chrome.runtime.id || msg?.kind !== 'error') return;
    const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
    report({ kind: 'error', type: str(msg.type, 100), message: str(msg.message, 2000), stack: str(msg.stack, 20000) }, sender.url);
  });
  const own = (kind, e) => report({ kind, type: e?.name || 'Error', message: String(e?.message ?? e), stack: String(e?.stack || '') });
  root.addEventListener('error', (ev) => own('error', ev.error || ev));
  root.addEventListener('unhandledrejection', (ev) => own('rejection', ev.reason));
})(self);
