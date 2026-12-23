/* Las consultas a un servidor Gerrit desde la app de escritorio (ítem 240, primera entrega). El host de Gerrit es
   libre (android-review.googlesource.com, review.opendev.org, uno propio) y el CORS depende de cada servidor, así que
   la página no lo consulta: se lo pide al proceso principal por IPC (`gerrit:get`), y el CSP de la página no cambia.
   Como aquí la página elige el destino, lo que se acepta es poco y se mira dos veces:

   - El host: un nombre DNS en minúsculas con al menos un punto, sin puerto, sin IP literal ni `localhost`, y que no
     resuelva a una dirección privada, de bucle local, de enlace local ni compartida (CGNAT). La
     conexión va a una de las direcciones comprobadas (electron/pinned.js), no a lo que el DNS conteste después; detrás de
     un proxy, que es quien resuelve el nombre, no se puede fijar.
   - La ruta: solo GET a la API anónima de lectura (`/projects/…` o `/changes/…`, nunca `/a/…`), validada sobre la URL
     ya normalizada (un `%2e%2e` no la saca de ahí) y con el mismo origen. Y la historia por gitiles (ítem 243): solo en
     `<x>.googlesource.com`, `/<proyecto>/+log/<sha>?format=JSON&n=<1..100>`, exacta (ver `gitilesLog`).
   - Sin credenciales: la consulta sale de una sesión aparte, en memoria (sin cookies ni caché de la ventana), sin
     redirecciones, con un tope de 15 s, de 4 MB de cuerpo (leído por partes) y de 6 consultas a la vez.

   Devuelve `{ status, body }`, con el cuerpo sin el prefijo `)]}'` con que Gerrit abre cada JSON. Este archivo no usa
   Electron: lo prueba tools/gerrit.test.mjs y, con un Gerrit falso, la e2e de escritorio. */
const dns = require('node:dns');
const net = require('node:net');

const TIMEOUT = 15_000;
const MAX_BYTES = 4 * 1024 * 1024;
const PARALLEL = 6;
const HOST = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const PATH = /^\/(?:projects|changes)\/[A-Za-z0-9%._~\-/]*$/;
const QUERY = /^(?:\?[A-Za-z0-9%._~\-+:=&,]*)?$/;
const PREFIX = ")]}'";
/* La historia por gitiles (ítem 243): solo en un host de googlesource que no sea el de Gerrit (`<x>.googlesource.com`,
   no `<x>-review…`), la ruta `/<proyecto>/+log/<sha>` (tramos sin `+`, `%` ni que empiecen con `.`, así que tampoco
   `.`, `..` ni un segundo `/+log/`; el primero no es `a`, `projects` ni `changes`) y la consulta exacta. */
const GITILES_HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.googlesource\.com$/;
const SEG = '[A-Za-z0-9_~-][A-Za-z0-9._~-]*';
const GITILES_PATH = new RegExp(`^/(${SEG}(?:/${SEG})*)/\\+log/[0-9a-f]{40}$`);
const GITILES_QUERY = /^\?format=JSON&n=(?:[1-9]\d?|100)$/;

/** ¿Es `host` + `p` + `query` una consulta de historia a gitiles que se acepta? */
function gitilesLog(host, p, query) {
  if (!GITILES_HOST.test(host) || /-review\.googlesource\.com$/.test(host) || !GITILES_QUERY.test(query)) return false;
  const m = GITILES_PATH.exec(p);
  return !!m && !['a', 'projects', 'changes'].includes(m[1].split('/')[0]);
}

/** ¿Es `host` un nombre que se puede consultar? Sin IP literal (el último tramo es de letras), sin localhost. */
function validHost(host) {
  if (typeof host !== 'string' || !HOST.test(host) || net.isIP(host)) return false;
  return !/(?:^|\.)localhost$/.test(host);
}

/** Las redes que no son internet: privadas, de bucle local, de enlace local, compartida (CGNAT), de documentación y de
    pruebas, multidifusión, reservadas y sin especificar, en IPv4 y en IPv6 (con las de IPv6 que llevan una IPv4 dentro). */
const BLOCKED = new net.BlockList();
for (const [a, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) BLOCKED.addSubnet(a, p, 'ipv4');
for (const [a, p] of [['::', 96], ['64:ff9b::', 96], ['100::', 64], ['2001:db8::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8]]) BLOCKED.addSubnet(a, p, 'ipv6');

/** ¿Es `ip` de una red que no es internet? Lo que no es una IP tampoco sale. Las IPv6 que llevan una IPv4 dentro
    (`::ffff:a.b.c.d`, `::a.b.c.d`, 6to4, NAT64) quedan en sus rangos enteros. */
function privateIp(ip) {
  const s = String(ip);
  if (net.isIPv4(s)) return BLOCKED.check(s, 'ipv4');
  if (net.isIPv6(s)) return BLOCKED.check(s, 'ipv6');
  return true;
}

/** La URL que se consulta, o '' si `host` o `path` no valen. `base` (solo en las pruebas) reemplaza a https://host. */
function target(host, path, base = '') {
  if (!validHost(host) || typeof path !== 'string' || path.length > 2000) return '';
  const q = path.indexOf('?');
  const [p, query] = q < 0 ? [path, ''] : [path.slice(0, q), path.slice(q)];
  const log = gitilesLog(host, p, query);
  if (!log && (!PATH.test(p) || !QUERY.test(query) || p.includes('//'))) return '';
  const origin = `https://${host}`;
  let url;
  try {
    url = new URL(path, origin);
  } catch {
    return '';
  }
  // ya normalizada: un %2e%2e o un /./ que la saquen de la API no pasan
  if (log) return url.origin === origin && url.pathname === p && url.search === query ? (base || origin) + url.pathname + url.search : '';
  if (url.origin !== origin || !PATH.test(url.pathname) || url.pathname !== p || /%2e|%5c/i.test(url.pathname)) return '';
  return (base || origin) + url.pathname + url.search;
}

/** El cuerpo de `res` como texto, cortando si pasa de MAX_BYTES. */
async function readCapped(res) {
  const len = Number(res.headers?.get?.('content-length'));
  if (len > MAX_BYTES) throw new Error('gerrit: respuesta demasiado grande');
  if (!res.body?.getReader) return String(await res.text()).slice(0, MAX_BYTES + 1);
  const reader = res.body.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      reader.cancel().catch(() => {});
      throw new Error('gerrit: respuesta demasiado grande');
    }
    parts.push(value);
  }
  return Buffer.concat(parts.map((v) => Buffer.from(v))).toString('utf8');
}

/** El texto sin el prefijo de Gerrit (y el salto de línea que lo sigue). */
const strip = (text) => (text.startsWith(PREFIX) ? text.slice(PREFIX.length).replace(/^\r?\n/, '') : text);

/** Crea el que consulta: `fetch` (el de una sesión aparte, en memoria), `lookup` (dns.promises.lookup) y `base` (solo
    sin empaquetar: un servidor de prueba en lugar de https://host, sin mirar el DNS). */
function create({ fetch, lookup = dns.promises.lookup, base = '' } = {}) {
  let running = 0;
  const queue = [];
  const slot = () => (running < PARALLEL ? (running++, Promise.resolve()) : new Promise((r) => queue.push(r)));
  const release = () => (queue.length ? queue.shift()() : running--);
  return async function get(host, path) {
    const url = target(host, path, base);
    if (!url) throw new Error('gerrit: dirección no permitida');
    await slot(); // también la consulta al DNS va dentro del cupo
    try {
      let addrs; // la consulta va a una de las que se comprobaron, no a lo que el DNS conteste después (electron/pinned.js)
      if (!base) {
        addrs = await Promise.race([lookup(host, { all: true, verbatim: true }), new Promise((resolve, reject) => setTimeout(() => reject(new Error('gerrit: el DNS no respondió')), TIMEOUT).unref?.())]);
        if (!Array.isArray(addrs) || !addrs.length || addrs.some((a) => privateIp(a.address))) throw new Error('gerrit: el host no es de internet');
      }
      const res = await fetch(url, { method: 'GET', headers: { Accept: 'application/json' }, redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT) }, addrs);
      const text = await readCapped(res);
      return { status: res.status, body: strip(text) };
    } finally {
      release();
    }
  };
}

module.exports = { create, target, validHost, privateIp, strip, gitilesLog, MAX_BYTES, PARALLEL };
