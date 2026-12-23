/* GraphBranch — los releases de los repos seguidos para un lector de noticias (.opml, ítem 316): una fuente Atom por repo, para
   importarlas todas de una vez en Feedly, Inoreader, NetNewsWire o el que se use. Sin consultas: las direcciones salen del repo ya
   cargado. Un repo privado no entra: su fuente pide una sesión que el lector no tiene, y aquí no se escribe ningún token.

   Sirve en el navegador (window.GB.opml) y en Node (require: lo usa tools/opml.test.mjs). */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.GB = root.GB || {}).opml = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  /** Dónde publica cada servicio el Atom de los releases de un repo, después de su dirección. */
  const FEEDS = new Map([['github', '/releases.atom'], ['gitlab', '/-/releases.atom'], ['codeberg', '/releases.atom'], ['forgejo', '/releases.atom']]);

  /** La fuente de un repo (`{ url, host, private }`, la dirección de su página), o '' si no la tiene. */
  function feedOf({ url, host, private: closed } = {}) {
    const path = FEEDS.get(host || 'github');
    return path && closed === false && /^https?:\/\/[^\s?#@]+$/.test(String(url || '')) ? url + path : '';
  }

  /** Un texto como atributo de XML: sin los caracteres que XML no admite y con los suyos escapados. */
  const attr = (s) =>
    String(s ?? '')
      .replace(/\p{Surrogate}/gu, '\ufffd')
      .replace(/[\u0000-\u001f\u007f-\u009f\ufffe\uffff]+/g, ' ')
      .replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
      .trim();

  /** El .opml de los repos `[{ name, url, host, private }]`: `count` son los que entraron y `left` los que no. */
  function releases(repos, title = 'Releases') {
    const feeds = new Map();
    let left = 0;
    for (const r of repos) {
      const feed = feedOf(r);
      if (feed) feeds.set(feed, `    <outline type="rss" text="${attr(r.name)}" title="${attr(r.name)}" xmlUrl="${attr(feed)}" htmlUrl="${attr(feed.slice(0, -'.atom'.length))}"/>`);
      else left++;
    }
    const text = ['<?xml version="1.0" encoding="UTF-8"?>', '<opml version="2.0">', '  <head>', `    <title>${attr(title)}</title>`, '  </head>', '  <body>', ...feeds.values(), '  </body>', '</opml>', ''].join('\n');
    return { text, count: feeds.size, left };
  }

  return { releases, feedOf };
});
