/* Una petición a un servidor que eligió otro (el webhook propio, un Gerrit) va a la misma dirección IP que se comprobó.
   Quien llama resuelve el nombre y rechaza las redes que no valen; pero la red de Chromium vuelve a preguntar al DNS al
   conectar, y un DNS que conteste una dirección buena la primera vez y 127.0.0.1 la segunda llevaría la petición al
   propio equipo (DNS rebinding). Aquí el nombre solo sirve para el certificado y la cabecera Host: se conecta a `addrs`.
   Detrás de un proxy el nombre lo resuelve el proxy, así que ahí sigue la red de Chromium. Queda un hueco: si el proxy no
   contesta y la configuración permite ir directo, Chromium se conecta por su cuenta y vuelve a preguntar.
   Este archivo no usa Electron: lo prueba tools/pinned.test.mjs. */

const https = require('node:https');
const tls = require('node:tls');
const { Readable } = require('node:stream');

/** Con varias direcciones, cuánto se espera a cada una antes de probar la que sigue (Node da 250 ms, poco para un servidor lejano). */
const PER_ADDRESS = 2500;

let roots;
/** Las autoridades en que confía el sistema además de las de Node: el certificado de un servidor propio suele venir de ahí. */
function authorities() {
  if (!roots) {
    roots = [...tls.getCACertificates('default')];
    try {
      roots.push(...tls.getCACertificates('system'));
    } catch {
      /* sin acceso al almacén del sistema quedan las de Node */
    }
  }
  return roots;
}

/** El `lookup` de net.connect que no pregunta a nadie: contesta las direcciones ya comprobadas. */
const fixed = (addrs) => (host, opts, cb) => (opts.all ? cb(null, addrs) : cb(null, addrs[0].address, addrs[0].family));

/** Como fetch, para lo que piden los avisos y Gerrit: método, cabeceras, cuerpo de texto y `signal`. Una redirección es
    un error (llevaría a un servidor sin comprobar). `request` (https.request) se cambia solo en las pruebas. */
function direct(url, { method = 'GET', headers = {}, body, signal } = {}, addrs, request = https.request) {
  return new Promise((resolve, reject) => {
    const opts = { method, headers: { 'User-Agent': 'GraphBranch', ...headers }, signal, agent: false, lookup: fixed(addrs), autoSelectFamilyAttemptTimeout: PER_ADDRESS };
    if (request === https.request) Object.assign(opts, { ca: authorities(), rejectUnauthorized: true });
    const req = request(url, opts, (res) => {
      // Response no admite un estado fuera de 200 a 599, y lanzaría fuera de la promesa
      if (res.statusCode < 200 || res.statusCode > 599 || (res.statusCode >= 300 && res.statusCode < 400)) {
        res.destroy();
        reject(new Error('respuesta no admitida'));
        return;
      }
      const empty = [204, 205].includes(res.statusCode);
      if (empty) res.resume();
      const type = res.headers['content-type'];
      const len = res.headers['content-length'];
      resolve(new Response(empty ? null : Readable.toWeb(res), { status: res.statusCode, headers: { ...(type && { 'content-type': type }), ...(len && { 'content-length': len }) } }));
    });
    req.on('error', reject);
    // un 101 no pasa por la respuesta, y sin esto la promesa quedaría pendiente para siempre
    req.on('upgrade', (res, socket) => {
      socket.destroy();
      reject(new Error('respuesta no admitida'));
    });
    req.on('close', () => reject(new Error('conexión cerrada'))); // si ya se resolvió, no hace nada
    req.end(body);
  });
}

/** Lo que tarde más que `signal` se da por perdido. */
const inTime = (promise, signal) =>
  signal ? Promise.race([promise, new Promise((_, no) => (signal.aborted ? no(signal.reason) : signal.addEventListener('abort', () => no(signal.reason), { once: true })))]) : promise;

/** El que consulta: (url, opts, addrs) → Response. Sin `addrs` (un servicio de dirección fija, un servidor de prueba) o
    detrás de un proxy usa `fetch`; con ellas, y sin proxy, se conecta a una de ellas y a ninguna otra. */
function create({ fetch, resolveProxy, request }) {
  return async (url, opts, addrs) => {
    if (!addrs?.length) return fetch(url, opts);
    const route = String(await inTime(resolveProxy(url), opts?.signal));
    return /^\s*DIRECT\b/.test(route) ? direct(url, opts, addrs, request) : fetch(url, opts);
  };
}

module.exports = { create };
