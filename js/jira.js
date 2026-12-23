/* GraphBranch — claves de Jira (ítem 244): con la dirección del sitio de Jira de un repo, cada clave con forma de Jira
   (`ABC-123`) en el mensaje de un commit, en el título de un PR o en el nombre de una rama se vuelve un enlace a su
   issue. Sin consultas ni token: solo se arma la dirección `<sitio>/browse/<clave>`. Sin dirección no cambia nada.
   Linear, YouTrack y otros usan claves con la misma forma y otra dirección (ítem 131): se pega la de cualquiera de sus
   issues (`https://linear.app/equipo/issue/ENG-12/titulo`), se guarda hasta su clave, y esa es la que se reemplaza.
   La dirección es de cada repo y vive en este navegador (`graphbranch:jira:<repo>`). */
(function (GB) {
  'use strict';

  /* La clave de un proyecto de Jira empieza con una letra mayúscula y sigue con mayúsculas, dígitos o `_` (de 2 a 10
     en total); el número de su issue no empieza con 0. Ni pegada a otra palabra (sí tras `/` o `-`, como en
     `feature/ABC-12-login`), ni seguida de otro guion con número (`CVE-2024-1234`) o de un punto con número (una
     versión, `ABC-1.2`). */
  const KEY = /(?<![\w.])([A-Z][A-Z0-9_]{1,9})-([1-9]\d{0,6})(?!\w|[-.]\d)/g;
  /* Lo que tiene la forma y casi nunca es una clave: codificaciones, normas, algoritmos, husos horarios. Un proyecto
     de Jira con uno de estos nombres no se enlaza (Límites conocidos del README). */
  const NOT_KEYS = new Set(['UTF', 'ISO', 'SHA', 'MD', 'AES', 'RSA', 'RFC', 'CVE', 'CWE', 'GHSA', 'GPL', 'LGPL', 'AGPL', 'TLS', 'SSL', 'HTTP', 'IPV', 'WCAG', 'ECMA', 'ES', 'IEEE', 'PEP', 'UTC', 'GMT', 'CET', 'EST', 'PST', 'COVID']);

  /** La clave de ejemplo con que termina la dirección de un rastreador que no es Jira. */
  const SAMPLE = /\/[A-Z][A-Z0-9_]{1,9}-[1-9]\d{0,6}$/;

  const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

  /** Los trozos de un texto: `{ text }` y `{ key }` en orden, con cada clave aparte. */
  function split(text) {
    const s = String(text ?? '');
    const out = [];
    let at = 0;
    for (const m of s.matchAll(KEY)) {
      if (NOT_KEYS.has(m[1])) continue;
      if (m.index > at) out.push({ text: s.slice(at, m.index) });
      out.push({ key: m[0] });
      at = m.index + m[0].length;
    }
    if (at < s.length) out.push({ text: s.slice(at) });
    return out;
  }

  /** Las claves de uno o más textos, cada una una vez, en el orden en que aparecen. */
  function keys(...texts) {
    const seen = new Set();
    for (const t of texts) for (const p of split(t)) if (p.key) seen.add(p.key);
    return [...seen];
  }

  /** La dirección de un sitio de Jira como se guarda: https, sin usuario ni contraseña, sin consulta ni fragmento y
      sin la barra final (un Jira propio puede vivir bajo una ruta, `https://jira.equipo.com/jira`). La de una issue de
      otro rastreador queda hasta su clave; la de una de Jira, en su sitio. Lo que no es una dirección así da null. */
  function site(raw) {
    const s = String(raw ?? '').trim();
    if (!s) return null;
    let u;
    try {
      u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`);
    } catch {
      return null;
    }
    if (u.protocol !== 'https:' || u.username || u.password || !u.hostname.includes('.')) return null;
    const parts = u.pathname.split('/');
    const at = parts.findIndex((p) => SAMPLE.test('/' + p));
    const path = (at < 0 ? u.pathname : parts.slice(0, at + 1).join('/')).replace(/\/+$/, '');
    return u.origin + path.replace(/\/browse(\/[^/]+)?$/, '');
  }

  /** La dirección de una issue en un sitio ya normalizado. */
  const url = (where, key) => `${where.replace(SAMPLE, '') + (SAMPLE.test(where) ? '' : '/browse')}/${encodeURIComponent(key)}`;
  /** De quién es un sitio, para nombrarlo: null si es un Jira, o el servidor del otro rastreador (`linear.app`). */
  const tracker = (where) => (SAMPLE.test(where) ? new URL(where).host : null);

  /** El texto de cada enlace: adónde lleva («Abrir ABC-1 en Jira», «ENG-12 · linear.app»). `t` es la de los idiomas. */
  const opens = (where, t) => (key) => (tracker(where) ? `${key} · ${tracker(where)}` : t('jira.open', { key }));

  /** HTML de un texto con sus claves como enlaces al sitio (todo lo demás, escapado). Sin sitio, el texto escapado. */
  function html(text, where, label = (k) => k) {
    if (!where) return esc(text ?? '');
    return split(text)
      .map((p) => (p.key ? `<a class="jira-key" href="${esc(url(where, p.key))}" target="_blank" rel="noopener noreferrer" title="${esc(label(p.key))}">${esc(p.key)}</a>` : esc(p.text)))
      .join('');
  }

  /** HTML de una lista de enlaces a las claves dadas (la ficha y el panel de actividad), o '' sin sitio o sin claves. */
  function links(list, where, label = (k) => k) {
    if (!where || !list.length) return '';
    return list.map((k) => `<a class="jira-key" href="${esc(url(where, k))}" target="_blank" rel="noopener noreferrer" title="${esc(label(k))}">${esc(k)}</a>`).join(' ');
  }

  /** El sitio guardado para un repo (su clave de pestaña), o null. Sin `store` (las pruebas), siempre null. */
  const siteFor = (repo) => (repo && GB.U?.store ? site(GB.U.store.get('jira:' + repo, '')) : null);
  /** Guarda (o borra, con '' o una dirección inválida) el sitio de un repo; devuelve lo que quedó guardado. */
  function setSite(repo, raw) {
    if (!repo || !GB.U?.store) return null;
    const s = site(raw);
    GB.U.store.set('jira:' + repo, s);
    return s;
  }

  GB.jira = { split, keys, site, url, html, links, siteFor, setSite, tracker, opens, NOT_KEYS };
})(window.GB = window.GB || {});
