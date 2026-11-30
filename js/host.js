/* GraphBranch — el puente con el anfitrión (?host=1). Dentro del marco aislado de PantherIA la página no tiene red: cada
   pedido a GitHub va por postMessage a la hoja del chat, que lo hace con el token del repo abierto. Scripts clásicos. */
window.GB = window.GB || {};

(function (GB) {
  'use strict';

  /* Solo dentro de un marco con ?host=1: i18n.js marca <html class="host"> y de esa marca sale `active`. */
  const active = document.documentElement.classList.contains('host');
  const H = { active, TOKEN: 'host' };
  GB.host = H;

  const pending = new Map(); // id -> { resolve, reject, cleanup }
  const prefix = Math.random().toString(36).slice(2, 10);
  let counter = 0;
  let targetOrigin = '';

  function post(msg) {
    window.parent.postMessage({ gb: 1, ...msg }, targetOrigin);
  }

  function abortError() {
    const e = new Error('Pedido cancelado');
    e.name = 'AbortError';
    return e;
  }

  /** Una respuesta que se parece a Response, pero plana: una Response nativa con cuerpo y status 304 lanza. */
  function responseLike(m) {
    const status = Number(m.status) || 0;
    const headers = {};
    for (const [k, v] of Object.entries(m.headers && typeof m.headers === 'object' ? m.headers : {})) headers[String(k).toLowerCase()] = String(v);
    const body = typeof m.body === 'string' ? m.body : '';
    return {
      status,
      ok: status >= 200 && status <= 299,
      statusText: typeof m.statusText === 'string' ? m.statusText : '',
      headers: { get: (name) => (Object.prototype.hasOwnProperty.call(headers, String(name).toLowerCase()) ? headers[String(name).toLowerCase()] : null) },
      text: () => Promise.resolve(body),
    };
  }

  H.fetch = function (url, init) {
    if (!active) return Promise.reject(new Error('El modo anfitrión no está activo'));
    const opts = init || {};
    if (opts.signal && opts.signal.aborted) return Promise.reject(abortError());
    const headers = {};
    for (const [k, v] of Object.entries(opts.headers || {})) headers[String(k).toLowerCase()] = String(v);
    const id = prefix + '-' + ++counter;
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        if (!pending.delete(id)) return;
        post({ type: 'abort', id });
        reject(abortError());
      };
      const cleanup = () => { if (opts.signal) opts.signal.removeEventListener('abort', onAbort); };
      pending.set(id, { resolve, reject, cleanup });
      if (opts.signal) opts.signal.addEventListener('abort', onAbort);
      post({
        type: 'fetch', id, url: String(url), method: String(opts.method || 'GET').toUpperCase(), headers,
        body: typeof opts.body === 'string' ? opts.body : null,
      });
    });
  };

  H.quality = function (level, state) {
    if (!active) return;
    post({ type: 'quality', level, state });
  };

  if (!active) return;

  targetOrigin = new URL(location.href).origin;

  window.addEventListener('message', (e) => {
    const m = e.data;
    if (e.source !== window.parent || !m || typeof m !== 'object' || m.gb !== 1) return;
    if (m.type === 'response') {
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      p.cleanup();
      if (m.error != null) p.reject(new Error(String(m.error)));
      else p.resolve(responseLike(m));
    } else if (m.type === 'theme' && (m.theme === 'light' || m.theme === 'dark')) {
      document.documentElement.setAttribute('data-theme', m.theme);
    }
  });

  /* Los enlaces no abren nada dentro del marco: los de GitHub se piden al anfitrión; el resto se frena. Pasan los de la
     misma página (#…, como «ir al grafo» del celular) y blob: y data: (las descargas de snapshot.js). El clic del medio
     (auxclick) va igual que el clic: el marco no abre pestañas, y sin esto no hacía nada. */
  function onLink(e) {
    if (e.type === 'auxclick' && e.button !== 1) return;
    const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a || (a.getAttribute('href') || '').startsWith('#') || !/^https?:/i.test(a.href)) return;
    e.preventDefault();
    if (a.href.startsWith('https://github.com/')) post({ type: 'open', url: a.href });
  }
  document.addEventListener('click', onLink, true);
  document.addEventListener('auxclick', onLink, true);

  /* Los formularios. El marco va sin allow-forms (diseño del anfitrión), y así el navegador corta el envío antes de su
     evento submit y deja un error en la consola: Aplicar del Replay o Copiar del prompt del loop no hacían nada. El clic
     en un botón de envío (también el que dispara Enter en un campo del formulario) se frena aquí, se valida como lo haría
     el navegador y el submit se manda a mano: la página lo atiende con preventDefault y nunca navega. */
  document.addEventListener('click', (e) => {
    const b = e.target && e.target.closest ? e.target.closest('button, input') : null;
    const form = b && b.type === 'submit' ? b.form : null;
    if (!form || e.defaultPrevented) return;
    e.preventDefault();
    if (!form.noValidate && !b.formNoValidate && !form.reportValidity()) return;
    form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true, submitter: b }));
  }, true);

  post({ type: 'ready' });
})(window.GB);
