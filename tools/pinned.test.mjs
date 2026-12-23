#!/usr/bin/env node
/* Pruebas de electron/pinned.js: la petición a un servidor elegido por otro va a la IP que se comprobó, no a la que el
   DNS conteste después.

     node --test                      todas las pruebas (archivos *.test.mjs)
     node tools/pinned.test.mjs       solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import http from 'node:http';

const require = createRequire(import.meta.url);
const pinned = require('../electron/pinned.js');
const wh = require('../electron/webhooks.js');
const gerrit = require('../electron/gerrit.js');

/** Un servidor en el propio equipo que hace de «el que se comprobó», y el que consulta por él sin TLS. */
async function server(answer, run) {
  const seen = [];
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      seen.push({ url: req.url, method: req.method, headers: req.headers, body });
      answer(req, res);
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const calls = [];
  const make = (route) => pinned.create({ fetch: async (...a) => (calls.push(a), new Response('chromium')), resolveProxy: async () => route, request: http.request });
  try {
    await run({ port: srv.address().port, seen, calls, make });
  } finally {
    srv.closeAllConnections();
    await new Promise((r) => srv.close(r));
  }
}
const HERE = [{ address: '127.0.0.1', family: 4 }];

test('se conecta a la dirección comprobada sin volver a preguntar por el nombre, que va en Host', async () => {
  await server(
    (req, res) => res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":1}'),
    async ({ port, seen, calls, make }) => {
      // «.invalid» no existe en ningún DNS: si se preguntara otra vez, esto fallaría
      const res = await make('DIRECT')(`http://chat.invalid:${port}/hooks/x`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"a":"ñ"}' }, HERE);
      assert.equal(res.status, 200);
      assert.ok(res.ok);
      assert.equal(res.headers.get('content-length'), null);
      assert.deepEqual(await res.json(), { ok: 1 });
      assert.equal(seen[0].headers.host, `chat.invalid:${port}`);
      assert.deepEqual([seen[0].method, seen[0].url, seen[0].body], ['POST', '/hooks/x', '{"a":"ñ"}']);
      assert.equal(calls.length, 0, 'la red de Chromium no interviene');
    },
  );
});

test('una redirección es un error, una respuesta vacía no, y el plazo corta', async () => {
  await server(
    (req, res) => {
      if (req.url === '/redir') res.writeHead(302, { location: 'http://127.0.0.1/' }).end();
      else if (req.url === '/nada') res.writeHead(204).end();
      else if (req.url === '/raro') req.socket.end('HTTP/1.1 600 X\r\nContent-Length: 0\r\n\r\n');
      else if (req.url === '/cambio') req.socket.end('HTTP/1.1 101 X\r\nConnection: Upgrade\r\nUpgrade: x\r\n\r\n');
      // /lento no contesta
    },
    async ({ port, make }) => {
      const get = make('DIRECT');
      const at = (p) => `http://chat.invalid:${port}${p}`;
      await assert.rejects(get(at('/redir'), {}, HERE));
      await assert.rejects(get(at('/raro'), {}, HERE), /no admitida/);
      await assert.rejects(get(at('/cambio'), {}, HERE), /no admitida/, 'un 101 no deja la consulta colgada');
      const colgado = pinned.create({ fetch: null, resolveProxy: () => new Promise(() => {}) });
      await assert.rejects(colgado(at('/'), { signal: AbortSignal.timeout(50) }, HERE), { name: 'TimeoutError' }, 'ni un proxy que no contesta');
      const nada = await get(at('/nada'), {}, HERE);
      assert.equal(nada.status, 204);
      assert.equal(await nada.text(), '');
      await assert.rejects(get(at('/lento'), { signal: AbortSignal.timeout(80) }, HERE), { name: 'AbortError' });
    },
  );
});

test('detrás de un proxy, o sin direcciones que fijar, sigue la red de Chromium', async () => {
  await server(
    (req, res) => res.end('directo'),
    async ({ port, seen, calls, make }) => {
      const url = `http://chat.invalid:${port}/`;
      assert.equal(await (await make('PROXY corp:3128; DIRECT')(url, { method: 'GET' }, HERE)).text(), 'chromium');
      assert.equal(await (await make('DIRECT')(url, {})).text(), 'chromium');
      assert.equal(seen.length, 0);
      assert.equal(calls.length, 2);
      assert.deepEqual(calls[0], [url, { method: 'GET' }], 'sin las direcciones: fetch no las entiende');
    },
  );
});

test('los avisos a un servidor propio y Gerrit pasan al final las direcciones que comprobaron', async () => {
  const good = [{ address: '93.184.216.34', family: 4 }];
  const asked = [];
  const fetchFn = async (url, opts, addrs) => (asked.push(addrs), new Response(')]}\'\n[]'));
  const lookup = async () => good;
  const matt = 'https://chat.example.com/hooks/abcdefghijklmnop1234';
  assert.equal((await wh.send('mattermost', matt, { title: 'x' }, fetchFn, '', lookup)).ok, true);
  await wh.send('discord', 'https://discord.com/api/webhooks/123456789012345678/abcDEF_-123456', { title: 'x' }, fetchFn, '', lookup);
  await gerrit.create({ fetch: fetchFn, lookup })('gerrit.example.com', '/projects/?n=1');
  assert.deepEqual(asked, [good, undefined, good]);
});
