#!/usr/bin/env node
/* Pruebas de los avisos a Slack y Discord: js/hooks.js (qué evento va a qué webhook) y
   electron/webhooks.js (qué URL se acepta, qué cuerpo se manda y que un texto de GitHub no
   menciona a nadie). El envío usa un servidor local que hace de webhook.

     node --test                      todas las pruebas (archivos *.test.mjs)
     node tools/webhooks.test.mjs     solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const wh = createRequire(import.meta.url)('../electron/webhooks.js');
const ctx = vm.createContext({ window: { GB: {} } });
vm.runInContext(readFileSync(join(root, 'js', 'hooks.js'), 'utf8'), ctx, { filename: 'hooks.js' });
const hooks = ctx.window.GB.hooks;

const SLACK = 'https://hooks.slack.com/services/T000/B000/XXXXXXXXXXXX';
const TEAMS = 'https://prod-12.westus.logic.azure.com:443/workflows/0123456789abcdef0123456789abcdef/triggers/manual/paths/invoke?api-version=2016-06-01&sp=%2Ftriggers%2Fmanual%2Frun&sig=abcDEF_123-456';
const DISCORD = 'https://discord.com/api/webhooks/123456789012345678/abcDEF_-123456';

test('solo se aceptan URL de webhook de su propio servicio', () => {
  assert.ok(wh.valid('slack', SLACK));
  assert.ok(wh.valid('discord', DISCORD));
  for (const bad of [
    'http://hooks.slack.com/services/T000/B000/XXXXXXXXXXXX',
    'https://hooks.slack.com.evil.example/services/T000/B000/XXXXXXXXXXXX',
    'https://evil.example/https://hooks.slack.com/services/T000/B000/XXXXXXXXXXXX',
    'https://hooks.slack.com@evil.example/services/T000/B000/XXXXXXXXXXXX',
    'http://127.0.0.1:1/x',
    '',
    null,
  ]) assert.equal(wh.valid('slack', bad), false, String(bad));
  assert.equal(wh.valid('slack', DISCORD), false); // el webhook de uno no sirve para el otro
  assert.equal(wh.valid('discord', SLACK), false);
  assert.equal(wh.valid('github', SLACK), false);
  assert.ok(wh.valid('teams', TEAMS));
  assert.ok(wh.valid('teams', 'https://acme.webhook.office.com/webhookb2/aaaaaaaa-1111@bbbbbbbb-2222/IncomingWebhook/0123456789abcdef/cccccccc-3333'));
  for (const bad of [
    TEAMS.replace('https', 'http'),
    TEAMS.replace('logic.azure.com', 'logic.azure.com.evil.example'),
    'https://evil.example/prod.logic.azure.com/workflows/0123456789abcdef/triggers/manual/paths/invoke?sig=abcdefgh',
    'https://logic.azure.com@evil.example/workflows/0123456789abcdef/triggers/manual/paths/invoke?sig=abcdefgh',
    'https://prod-12.westus.logic.azure.com/workflows/0123456789abcdef/triggers/manual/paths/invoke',
    SLACK,
  ]) assert.equal(wh.valid('teams', bad), false, bad);
  assert.equal(wh.valid('slack', TEAMS), false);
  assert.equal(wh.valid('discord', TEAMS), false);
  assert.ok(wh.valid('slack', 'http://127.0.0.1:9/x', 'http://127.0.0.1:')); // el servidor de pruebas
});

test('el cuerpo no deja que un texto de GitHub mencione a nadie ni abra enlaces ajenos', () => {
  const ev = { repo: 'acme/app', kind: 'Release', title: 'v1 <!channel> & <https://evil.example|click>', detail: '@everyone', url: 'javascript:alert(1)' };
  const s = wh.payload('slack', ev);
  assert.ok(!s.text.includes('<!channel>') && !s.text.includes('<https://evil'));
  assert.match(s.text, /&lt;!channel&gt; &amp;/);
  assert.ok(!s.text.includes('javascript:')); // solo https
  const d = wh.payload('discord', { ...ev, url: 'https://github.com/acme/app/releases/tag/v1' });
  assert.deepEqual(d.allowed_mentions, { parse: [] });
  assert.match(d.content, /<https:\/\/github\.com\/acme\/app\/releases\/tag\/v1>$/);
  assert.ok(wh.payload('discord', { title: 'x'.repeat(5000) }).content.length <= 2000);
});

test('Discord: un título de GitHub no arma un enlace enmascarado ni formato', () => {
  const ev = { repo: 'acme/**app**', kind: 'PR', title: 'Arregla [login](https://evil.example) y ~~esto~~ `x` # h', detail: '[a](https://evil.example)\n> cita' };
  const d = wh.payload('discord', ev);
  assert.ok(!/(^|[^\\])\[[^\]]*\]\(/.test(d.content), d.content); // ningún [texto](url) sin escapar
  assert.match(d.content, /\\\[login\\\]\\\(https/);
  assert.ok(!/(^|[^\\])\*\*app/.test(d.content.split('\n')[0].replace(/^\*\*acme/, '')));
});

test('el cuerpo de Teams es una tarjeta adaptable sin menciones ni enlaces ajenos', () => {
  const ev = { repo: 'acme/app', kind: 'Release', title: 'v1 <at>Todos</at> [x](https://evil.example) *grueso*', detail: '@everyone', url: 'https://github.com/acme/app/releases/tag/v(1)' };
  const p = wh.payload('teams', ev);
  assert.equal(p.type, 'message');
  const card = p.attachments[0];
  assert.equal(card.contentType, 'application/vnd.microsoft.card.adaptive');
  assert.equal(card.content.type, 'AdaptiveCard');
  const texts = card.content.body.map((b) => b.text);
  assert.match(texts[0], /^acme\/app · Release$/);
  assert.ok(!texts[1].includes('<at>') && !/(^|[^\\])\[x\]\(/.test(texts[1]) && !/(^|[^\\])\*grueso/.test(texts[1]), texts[1]);
  assert.match(texts[1], /^v1 \\<at\\>/);
  assert.ok(texts[3].endsWith('(https://github.com/acme/app/releases/tag/v%281%29)'), texts[3]);
  assert.equal(wh.payload('teams', { ...ev, url: 'javascript:alert(1)' }).attachments[0].content.body.length, 3); // solo https
});

test('send manda el JSON de cada servicio y no sigue redirecciones', async () => {
  const got = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      got.push({ url: req.url, type: req.headers['content-type'], body: JSON.parse(body) });
      if (req.url === '/redir') return res.writeHead(302, { Location: 'http://127.0.0.1:1/' }).end();
      res.writeHead(req.url === '/fail' ? 500 : 204).end();
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const ev = { repo: 'acme/app', kind: 'CI failed', title: 'main falló' };
    assert.deepEqual(await wh.send('slack', `${base}/ok`, ev, fetch, base), { ok: true, status: 204 });
    assert.equal(got[0].type, 'application/json');
    assert.match(got[0].body.text, /^acme\/app · CI failed\nmain falló$/); // el texto de respaldo, sin formato propio
    assert.equal(got[0].body.blocks[1].text.text, 'main falló');
    assert.deepEqual(await wh.send('teams', `${base}/teams`, ev, fetch, base), { ok: true, status: 204 });
    assert.equal(got.pop().body.attachments[0].content.body[1].text, 'main falló');
    assert.equal((await wh.send('discord', `${base}/fail`, ev, fetch, base)).ok, false);
    assert.equal((await wh.send('discord', `${base}/redir`, ev, fetch, base)).ok, false);
    assert.equal(got.length, 3);
    await assert.rejects(wh.send('slack', `${base}/ok`, ev, fetch), /inválido/); // sin prefijo de pruebas, un servidor local no vale
    assert.equal(got.length, 3);
  } finally {
    server.close();
  }
});

const act = (kind, branch, extra = {}) => ({ kind, branch, id: kind + branch, ...extra });
const ON = { slack: true, discord: true, teams: true, mattermost: true };

test('qué actividad es qué evento: solo la rama por defecto cuenta para merge y force-push', () => {
  const e = (a) => hooks.eventOf(a, 'main');
  assert.equal(e(act('release', null)), 'release');
  assert.equal(e(act('ci-fail', 'main')), 'ci');
  assert.equal(e(act('force', 'main')), 'force');
  assert.equal(e(act('force', 'feat/x')), null);
  assert.equal(e(act('pr-merge', 'main')), 'merge');
  assert.equal(e(act('pr-merge', 'release/1')), null);
  assert.equal(e(act('merge', 'main')), 'merge');
  assert.equal(e(act('push', 'main')), null);
  assert.equal(e(act('star', null)), null);
  assert.equal(hooks.eventOf(act('force', 'main'), null), null);
});

test('cada webhook recibe solo los eventos que se marcaron, y solo si tiene URL', () => {
  const acts = [act('release', null), act('ci-fail', 'main'), act('force', 'main'), act('pr-merge', 'main')];
  const all = hooks.route(acts, 'main', {}, ON);
  assert.equal(all.slack.length, 4);
  assert.equal(all.teams.length, 4);
  assert.equal(hooks.route(acts, 'main', {}, { teams: false }).teams.length, 0);
  assert.deepEqual(Array.from(all.slack, (a) => a.kind), ['force', 'ci-fail', 'release', 'pr-merge']); // lo más grave primero
  const some = hooks.route(acts, 'main', { slack: ['ci'], discord: [] }, ON);
  assert.deepEqual(Array.from(some.slack, (a) => a.kind), ['ci-fail']);
  assert.equal(some.discord.length, 0);
  const one = hooks.route(acts, 'main', {}, { slack: true, discord: false });
  assert.equal(one.discord.length, 0);
  assert.equal(one.slack.length, 4);
  assert.equal(hooks.route(acts, 'main', {}, {}).slack.length, 0);
});

test('un PR fusionado avisa una vez aunque llegue también su commit de merge, y un lote grande se recorta', () => {
  const r = hooks.route([act('merge', 'main'), act('pr-merge', 'main')], 'main', {}, ON);
  assert.deepEqual(Array.from(r.slack, (a) => a.kind), ['pr-merge']);
  const many = Array.from({ length: 12 }, (_, i) => act('release', null, { id: 'r' + i }));
  assert.equal(hooks.route(many, 'main', {}, ON).slack.length, hooks.MAX_PER_BATCH);
});

test('Slack: un texto de GitHub sale sin formato mrkdwn (bloques plain_text) y el enlace sigue', () => {
  const ev = { repo: 'acme/a_b_c', kind: 'PR', title: '*URGENTE* _ya_ ~no~ `x` :tada: <!here>', detail: '*negrita*', url: 'https://github.com/acme/a_b_c/pull/1' };
  const s = wh.payload('slack', ev);
  assert.ok(Array.isArray(s.blocks), 'el aviso lleva bloques');
  const textos = [];
  for (const b of s.blocks) {
    for (const t of [b.text, ...(b.elements || [])].filter(Boolean)) {
      if (t.type === 'mrkdwn') assert.equal(t.text, '<https://github.com/acme/a_b_c/pull/1>'); // solo el enlace va en mrkdwn
      else { assert.equal(t.type, 'plain_text'); assert.equal(t.emoji, false); textos.push(t.text); }
    }
  }
  assert.ok(textos.some((t) => t.includes('*URGENTE* _ya_ ~no~ `x` :tada: &lt;!here&gt;')), textos.join('|'));
  assert.ok(textos.some((t) => t === '*negrita*'));
  assert.ok(textos.every((t) => t.length > 0 && t.length <= 3000));
  assert.ok(s.blocks[0].text.text.length <= 150); // el encabezado de Slack admite 150
  assert.ok(wh.payload('slack', { repo: 'r'.repeat(100), kind: 'k'.repeat(60) }).blocks[0].text.text.length <= 150);
  assert.ok(s.text.includes('&lt;!here&gt;')); // el texto de respaldo, como antes
  // el webhook de un flujo de Workflow Builder recibe solo variables de texto: sin bloques
  assert.equal(wh.payload('slack', ev, { blocks: false }).blocks, undefined);
});

test('Slack: send manda bloques a un webhook entrante y solo texto a uno de Workflow Builder', async () => {
  const bodies = [];
  const fake = async (url, opts) => (bodies.push(JSON.parse(opts.body)), { status: 200 });
  const ev = { repo: 'acme/app', kind: 'PR', title: '*x*' };
  await wh.send('slack', 'https://hooks.slack.com/services/T000/B000/XXXXXXXXXXXX', ev, fake);
  await wh.send('slack', 'https://hooks.slack.com/workflows/T000/A000/123/XXXXXXXXXXXX', ev, fake);
  await wh.send('slack', 'https://hooks.slack.com/triggers/T000/123/XXXXXXXXXXXX', ev, fake);
  assert.ok(Array.isArray(bodies[0].blocks));
  assert.deepEqual(bodies.slice(1).map((b) => Object.keys(b)), [['text'], ['text']]);
});

test('una URL larga se valida entera: lo que pasa del carácter 500 no cierra el enlace ni menciona', () => {
  const u = 'https://github.com/' + 'a'.repeat(481) + '> <!channel> *x*';
  for (const service of ['slack', 'discord']) assert.ok(!JSON.stringify(wh.payload(service, { title: 't', url: u })).includes('<!channel>'), service);
  assert.equal(wh.payload('slack', { title: 't', url: 'https://github.com/' + 'a'.repeat(600) }).blocks.length, 1); // demasiado larga: sin enlace
  const blanco = wh.payload('slack', { repo: 'acme/app', title: '   ', detail: ' \n ' });
  assert.ok(blanco.blocks.every((b) => [b.text, ...(b.elements || [])].filter(Boolean).every((x) => x.text.trim())), JSON.stringify(blanco)); // sin bloques vacíos
});

/* ---------- Mattermost (ítem 250) ---------- */

const MM = 'https://mm.example.com/hooks/abcdefghij0123456789abcdef';

test('Mattermost: solo la URL de un webhook de un servidor con nombre DNS, en https y con /hooks/<clave>', () => {
  for (const u of [MM, 'https://chat.equipo.io:8065/hooks/AbCdEf0123456789', 'https://equipo.example.com/mattermost/hooks/abcdefghij0123456789']) assert.equal(wh.valid('mattermost', u), true, u);
  for (const u of [
    'http://mm.example.com/hooks/abcdefghij0123456789', // sin https
    'https://127.0.0.1/hooks/abcdefghij0123456789', // una IP literal
    'https://127.1/hooks/abcdefghij0123456789',
    'https://0x7f.1/hooks/abcdefghij0123456789',
    'https://localhost/hooks/abcdefghij0123456789', // sin punto
    'https://localhost./hooks/abcdefghij0123456789', // con punto final
    'https://mm.example.com./hooks/abcdefghij0123456789',
    'https://Mm.Example.com/hooks/abcdefghij0123456789', // en mayúsculas
    'https://u:p@mm.example.com/hooks/abcdefghij0123456789', // con usuario
    'https://mm.example.com/hooks/abc', // clave corta
    'https://mm.example.com/api/abcdefghij0123456789', // sin /hooks/
    'https://mm.example.com/hooks/abcdefghij0123456789?x=1', // con consulta
    'https://mm.example.com/hooks/abcdefghij0123456789#x', // con fragmento
    'https://mm.example.com/../hooks/abcdefghij0123456789',
    'https://mm.example.com:99999/hooks/abcdefghij0123456789', // un puerto fuera de rango
    'https://mm.example.com:0/hooks/abcdefghij0123456789',
    'javascript:alert(1)//mm.example.com/hooks/abcdefghij0123456789',
  ])
    assert.equal(wh.valid('mattermost', u), false, u);
  assert.equal(wh.valid('slack', MM), false, 'y no vale por otro servicio');
});

test('Mattermost: el cuerpo es solo `text`, y un texto ajeno no menciona, no da formato, no enlaza ni carga imágenes', async () => {
  // (el título se corta en 200 caracteres: lo hostil cabe entero)
  const hostil = 'https://e.vil www.e.vil & @channel @Here @ALL hola@equipo.io <!channel> <5fb5f7iw8tfrfcwssd1xmx3j7y> <https://e.vil|aquí> [x](y) ![i](https://t.k/p.png) #tag ~town :tada: **b** _i_ `c` | t |';
  const body = wh.payload('mattermost', { repo: 'acme/app', kind: 'Release', title: hostil, detail: 'línea\notra', url: 'https://github.com/acme/app/releases/v1' });
  assert.deepEqual(Object.keys(body), ['text'], 'sin channel, username, icon_url ni props');
  const t = body.text;
  assert.ok(t.startsWith('**acme/app** · Release\n'), t);
  assert.ok(t.endsWith('\n> línea otra\n<https://github.com/acme/app/releases/v1>'), 'el enlace propio queda, y el detalle en una línea citada');
  const titulo = t.split('\n')[1];
  for (const m of ['@channel', '@Here', '@ALL', 'hola@equipo']) assert.ok(!titulo.includes(m), `sigue la mención o el correo: ${m}`);
  assert.ok(titulo.includes('@\u200bchannel') && titulo.includes('@\u200bALL'));
  assert.ok(!/[<>]/.test(titulo), 'sin < ni > crudos: ni <!channel>, ni <userid>, ni <url|texto>');
  assert.ok(titulo.includes('&lt;\\!channel&gt;'));
  // cada carácter de formato va escapado con \\ (Markdown lo muestra tal cual)
  for (const c of ['\\[x\\]\\(', '\\!\\[i\\]', '\\#tag', '\\~town', '\\:tada\\:', '\\*\\*b\\*\\*', '\\_i\\_', '\\`c\\`', '\\| t \\|']) assert.ok(titulo.includes(c), `sin escapar: ${c}`);
  assert.ok(wh.payload('mattermost', { title: 'a\n===' }).text.includes('\\=\\=\\='), 'una línea === no hace encabezado');
  assert.equal(wh.payload('mattermost', { title: 'uno\n1. dos\n    tres' }).text, 'uno 1. dos tres', 'el título en una línea: ni listas ni bloques de código');
  assert.ok(wh.payload('mattermost', { title: '$x^2$' }).text.includes('\\$x^2\\$'), 'sin LaTeX en línea');
  // un puerto fuera de rango no llega a armar una URL: no hay error con la URL (un secreto) dentro
  await assert.doesNotReject(async () => assert.deepEqual(await wh.send('mattermost', 'https://mm.example.com:99999/hooks/abcdefghij0123456789', {}, async () => assert.fail('no sale'), '', async () => []).catch((e) => ({ err: String(e.message) })), { err: 'webhook inválido' }));
  assert.ok(!/https:\/\//.test(titulo) && !/www\.e/.test(titulo), 'sin enlaces automáticos');
  assert.ok(titulo.includes(' &amp; @'), 'el & como entidad');
  assert.ok(titulo.endsWith('\\| t \\|'), 'el título entero, sin cortar');
  assert.ok(wh.payload('mattermost', { title: 'x'.repeat(9000) }).text.length <= 4000, 'un tope de 4000 caracteres');
});

test('Mattermost: send no escribe a un servidor que resuelve al propio equipo, a una dirección de enlace local ni a una sin especificar', async () => {
  const sent = [];
  const fake = async (url, opts) => (sent.push({ url, body: JSON.parse(opts.body), redirect: opts.redirect }), { status: 200 });
  const ev = { repo: 'acme/app', kind: 'CI', title: 'main falló' };
  const resolves = (...addresses) => async () => addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
  for (const ip of ['127.0.0.1', '127.8.9.10', '169.254.169.254', '0.0.0.0', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::7f00:1', '::127.0.0.1', '::ffff:0:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::', 'fe80::1']) {
    assert.deepEqual(await wh.send('mattermost', MM, ev, fake, '', resolves('93.184.216.34', ip)), { ok: false, status: 0 }, ip);
  }
  assert.deepEqual(await wh.send('mattermost', MM, ev, fake, '', async () => { throw new Error('ENOTFOUND'); }), { ok: false, status: 0 }, 'un nombre que no resuelve');
  assert.equal(sent.length, 0, 'ninguno salió');
  // la red privada sí: ahí vive un Mattermost propio
  for (const ip of ['10.0.0.5', '192.168.1.2', '172.16.0.9', '93.184.216.34']) assert.deepEqual(await wh.send('mattermost', MM, ev, fake, '', resolves(ip)), { ok: true, status: 200 }, ip);
  assert.equal(sent.length, 4);
  assert.equal(sent[0].redirect, 'error');
  assert.deepEqual(Object.keys(sent[0].body), ['text']);
  // los demás servicios, con su host fijo, no resuelven nada aparte
  let asked = 0;
  await wh.send('slack', SLACK, ev, fake, '', async () => (asked++, []));
  assert.equal(asked, 0);
});

test('Mattermost: la ruta de eventos lo trata como a los demás, con su elección', () => {
  const acts = [act('release', null), act('ci-fail', 'main'), act('force', 'main')];
  assert.equal(hooks.SERVICES.includes('mattermost'), true);
  assert.equal(hooks.route(acts, 'main', {}, ON).mattermost.length, 3);
  assert.deepEqual(Array.from(hooks.route(acts, 'main', { mattermost: ['release'] }, ON).mattermost, (a) => a.kind), ['release']);
  assert.equal(hooks.route(acts, 'main', {}, { mattermost: false }).mattermost.length, 0);
});

/* Google Chat (ítem 251): el webhook entrante de un espacio, con la URL que da Chat y un cuerpo con solo `text` */
const GCHAT = 'https://chat.googleapis.com/v1/spaces/AAAAbcdEFgh/messages?key=FAKE-test-key-0000000000000000&token=aBcD_eFgH-1234567890xyz%3D';

test('Google Chat: solo la URL del webhook de un espacio, con su key y su token', () => {
  assert.equal(wh.valid('googlechat', GCHAT), true);
  for (const bad of [
    GCHAT.replace('https:', 'http:'),
    GCHAT.replace('chat.googleapis.com', 'chat.googleapis.com.evil.example'),
    GCHAT.replace('chat.googleapis.com', 'evil.example/chat.googleapis.com'),
    GCHAT.replace('https://', 'https://user@'),
    GCHAT.replace('/v1/', '/v2/'),
    GCHAT.replace('/messages?', '/members?'),
    GCHAT.replace('spaces/AAAAbcdEFgh', 'spaces/../x'),
    GCHAT.split('&token=')[0], // sin token
    GCHAT.replace('key=', 'k='),
    `${GCHAT}&messageReplyOption=REPLY_MESSAGE_OR_FAIL`, // nada más que key y token
    `${GCHAT}#x`,
    GCHAT.replace('token=aBcD', 'token=a b'),
    'javascript:alert(1)',
  ]) assert.equal(wh.valid('googlechat', bad), false, bad);
  assert.equal(wh.valid('slack', GCHAT), false, 'la URL de Chat no vale como la de otro servicio');
  assert.equal(wh.valid('googlechat', SLACK), false);
});

test('Google Chat: el cuerpo es solo `text`, y un texto ajeno no menciona, no da formato ni enlaza', () => {
  const ev = {
    repo: 'acme/app',
    kind: 'Release',
    title: '- <users/all> <users/123> *bold* _it_ ~tachado~ `code` <https://evil.example|clic> https://evil.example www.evil.example evil.example/login a@b.co',
    detail: 'línea 1\nlínea 2\rlínea 3\u2028línea 4',
    url: 'https://github.com/acme/app/releases/tag/v1',
  };
  const body = wh.payload('googlechat', ev);
  assert.deepEqual(Object.keys(body), ['text']);
  const [head, title, detail, url] = body.text.split('\n');
  assert.equal(head, '*acme/app* · Release');
  assert.equal(url, 'https://github.com/acme/app/releases/tag/v1', 'el enlace del evento sigue, entero');
  assert.equal(detail, '> línea 1 línea 2 línea 3 línea 4', 'el detalle va en una línea, con cualquier salto');
  // ninguna marca de la sintaxis de Chat queda pegada a lo que le sigue, y ninguna URL ajena se enlaza sola
  assert.doesNotMatch(title, /<users\//);
  assert.doesNotMatch(title, /<https?:/);
  assert.doesNotMatch(title, /[<>*_~`@|][^\u200b]/);
  assert.doesNotMatch(title, /:\/\//);
  assert.doesNotMatch(title, /www\./);
  assert.doesNotMatch(title, /\w\.\w/, 'un dominio suelto no se enlaza solo');
  assert.doesNotMatch(title, /^- /, 'el título no empieza una lista');
  // y lo que se lee es el mismo texto, sin los espacios de ancho cero
  assert.equal(title.replace(/\u200b/g, ''), ev.title);
  // el tope de 4 KB es en bytes: un título de caracteres de varios bytes no lo pasa ni queda partido
  const long = wh.payload('googlechat', { repo: 'a/b', kind: 'CI', title: 'ñ'.repeat(5000), detail: '😀'.repeat(2000) });
  assert.ok(new TextEncoder().encode(long.text).length <= 4000);
  assert.doesNotMatch(long.text, /\uFFFD|[\uD800-\uDBFF]$/);
});

test('Google Chat: send manda solo `text` y no sigue redirecciones; la ruta de eventos lo trata como a los demás', async () => {
  const got = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      got.push({ url: req.url, body: JSON.parse(body) });
      if (req.url === '/redir') return res.writeHead(302, { Location: 'http://127.0.0.1:1/' }).end();
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const ev = { repo: 'acme/app', kind: 'CI failed', title: 'main falló' };
    assert.deepEqual(await wh.send('googlechat', `${base}/chat`, ev, fetch, base), { ok: true, status: 200 });
    assert.deepEqual(Object.keys(got[0].body), ['text']);
    assert.equal(got[0].body.text, '*acme/app* · CI failed\nmain falló');
    assert.equal((await wh.send('googlechat', `${base}/redir`, ev, fetch, base)).ok, false);
    await assert.rejects(wh.send('googlechat', `${base}/chat`, ev, fetch), /inválido/);
  } finally {
    server.close();
  }
  const acts = [act('release', null), act('ci-fail', 'main'), act('force', 'main')];
  assert.equal(hooks.SERVICES.includes('googlechat'), true);
  assert.equal(hooks.route(acts, 'main', {}, { googlechat: true }).googlechat.length, 3);
  assert.deepEqual(Array.from(hooks.route(acts, 'main', { googlechat: ['force'] }, { googlechat: true }).googlechat, (a) => a.kind), ['force']);
  assert.equal(hooks.route(acts, 'main', {}, { googlechat: false }).googlechat.length, 0);
});

/* Matrix (ítem 252): el webhook genérico del puente hookshot de un servidor propio */
const MATRIX = 'https://matrix.example.org/webhook/0f7f1b2c-6d3a-4b8e-9f1a-1234567890ab';

test('Matrix: solo la URL de un webhook de hookshot en un servidor con nombre DNS, en https y con el id al final', () => {
  for (const ok of [MATRIX, 'https://example.org/mywebhookspath/abcdef12', 'https://hooks.example.org:8443/webhook/AbC_dEf-12']) assert.equal(wh.valid('matrix', ok), true, ok);
  for (const bad of [
    MATRIX.replace('https:', 'http:'),
    'https://127.0.0.1/webhook/abcdef12',
    'https://[::1]/webhook/abcdef12',
    'https://localhost/webhook/abcdef12',
    'https://Matrix.example.org/webhook/abcdef12',
    'https://user@matrix.example.org/webhook/abcdef12',
    'https://matrix.example.org/webhook/abc', // un id corto
    `${MATRIX}?x=1`,
    `${MATRIX}#x`,
    'https://matrix.example.org/../abcdef12',
    'https://matrix.example.org:99999/webhook/abcdef12',
    `https://matrix.example.org/${'a'.repeat(101)}/abcdef12`, // una carpeta de más de 100
    'javascript:alert(1)',
  ]) assert.equal(wh.valid('matrix', bad), false, bad);
  assert.equal(wh.valid('slack', MATRIX), false);
});

test('Matrix: van `text` y `html` (hookshot no pasa el texto por Markdown), sin username, y un texto ajeno no menciona, no da formato ni enlaza', () => {
  const ev = { repo: 'acme/app', kind: 'Release', title: '<b>@room</b> @ana:matrix.org **x** [a](https://evil.example) www.evil.example evil.example/login пример.рф', detail: 'línea 1\nlínea 2', url: 'https://github.com/acme/app/releases/tag/v1' };
  const body = wh.payload('matrix', ev);
  assert.deepEqual(Object.keys(body), ['text', 'html']);
  assert.doesNotMatch(body.html, /<b>|<a href="https:\/\/evil/, 'ninguna etiqueta del título');
  assert.match(body.html, /^<strong>acme\/app · Release<\/strong><br>&lt;b&gt;/);
  assert.match(body.html, /<a href="https:\/\/github\.com\/acme\/app\/releases\/tag\/v1">/, 'el enlace del evento sí');
  for (const t of [body.text, body.html]) {
    assert.doesNotMatch(t, /@room|@ana/, 'sin menciones');
    assert.doesNotMatch(t, /evil\.example|www\.|:\/\/evil|пример\.рф/, 'sin enlaces automáticos');
  }
  assert.match(body.text, /línea 1 línea 2/);
  assert.equal(body.text.split('\n').at(-1), ev.url);
});

test('Matrix: send no escribe a un servidor que resuelve al propio equipo, a una dirección de enlace local ni a una sin especificar', async () => {
  const calls = [];
  const fetchFn = async (url, opts) => {
    calls.push({ url, body: JSON.parse(opts.body), redirect: opts.redirect });
    return { status: 200 };
  };
  const ev = { repo: 'a/b', kind: 'CI', title: 'rojo' };
  for (const addr of ['127.0.0.1', '169.254.169.254', '0.0.0.0', '::1', 'fe80::1']) {
    assert.deepEqual(await wh.send('matrix', MATRIX, ev, fetchFn, '', async () => [{ address: addr }]), { ok: false, status: 0 }, addr);
  }
  assert.equal(calls.length, 0);
  assert.deepEqual(await wh.send('matrix', MATRIX, ev, fetchFn, '', async () => [{ address: '10.0.0.5' }]), { ok: true, status: 200 }, 'la red privada sí: ahí vive un servidor propio');
  assert.equal(calls[0].redirect, 'error');
  assert.deepEqual(Object.keys(calls[0].body), ['text', 'html']);
  const acts = [act('release', null), act('ci-fail', 'main'), act('force', 'main')];
  assert.equal(hooks.route(acts, 'main', {}, { matrix: true }).matrix.length, 3);
  assert.deepEqual(Array.from(hooks.route(acts, 'main', { matrix: ['ci'] }, { matrix: true }).matrix, (a) => a.kind), ['ci-fail']);
});

/* ntfy (ítem 286): un tema de ntfy.sh o de un servidor propio, publicado como JSON en la raíz del servidor */
const NTFY = 'https://ntfy.sh/mi-equipo_9fK2xQ7';

test('ntfy: solo la dirección de un tema, en https y en un servidor con nombre DNS', () => {
  for (const ok of [NTFY, `${NTFY}/`, 'https://ntfy.example.org/avisos', 'https://ntfy.example.org:8443/a', `https://ntfy.sh/${'a'.repeat(64)}`]) assert.equal(wh.valid('ntfy', ok), true, ok);
  for (const bad of [
    NTFY.replace('https:', 'http:'),
    'https://ntfy.sh',
    'https://ntfy.sh/', // sin tema
    'https://ntfy.sh/a/b', // ntfy vive en la raíz de su dominio
    `${NTFY}/publish`,
    `https://ntfy.sh/${'a'.repeat(65)}`,
    'https://ntfy.sh/con.punto',
    'https://ntfy.sh/uno,dos', // varios temas a la vez
    `${NTFY}?auth=x`,
    `${NTFY}#x`,
    `${NTFY}\n`,
    'https://user:clave@ntfy.sh/tema',
    'https://127.0.0.1/tema',
    'https://[::1]/tema',
    'https://localhost/tema',
    'ntfy://ntfy.sh/tema',
    'javascript:alert(1)',
  ]) assert.equal(wh.valid('ntfy', bad), false, bad);
  assert.equal(wh.valid('slack', NTFY), false);
  assert.equal(wh.valid('ntfy', SLACK), false);
});

test('ntfy: el repo y el evento van de título, el enlace del evento es el que abre el aviso, y un texto ajeno no enlaza', () => {
  const ev = { repo: 'acme/app', kind: 'Release', title: '[clic](https://evil.example) www.evil.example evil.example/x', detail: 'línea 1\nlínea 2', url: 'https://github.com/acme/app/releases/tag/v1' };
  const body = wh.payload('ntfy', ev);
  assert.deepEqual(Object.keys(body).sort(), ['click', 'message', 'title'], 'ni markdown, ni actions, ni attach');
  assert.equal(body.title, 'acme/app · Release');
  assert.equal(body.click, ev.url);
  assert.equal(body.message.replace(/\u200b/g, ''), '[clic](https://evil.example) www.evil.example evil.example/x\nlínea 1 línea 2');
  assert.doesNotMatch(body.message, /evil\.example|www\.|:\/\//);
  assert.equal('click' in wh.payload('ntfy', { ...ev, url: 'javascript:alert(1)' }), false, 'solo un enlace https');
  assert.equal(wh.payload('ntfy', { repo: 'a/b', kind: 'CI' }).message, 'a/b · CI', 'nunca un mensaje vacío: ntfy pondría «triggered»');
  // pasado de 4096 bytes ntfy lo convierte en un adjunto: los topes de cada campo lo impiden
  assert.ok(Buffer.byteLength(wh.payload('ntfy', { title: '漢@'.repeat(3000), detail: '漢@'.repeat(3000) }).message) < 4096);
});

test('ntfy: send publica el JSON en la raíz del servidor con el tema en el cuerpo, y no escribe a uno que resuelve al propio equipo', async () => {
  const got = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      got.push({ method: req.method, url: req.url, body: JSON.parse(body) });
      res.writeHead(got.at(-1).body.topic === 'cerrado' ? 403 : 200, { 'Content-Type': 'application/json' }).end('{}');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ev = { repo: 'acme/app', kind: 'CI', title: 'main falló' };
  try {
    assert.deepEqual(await wh.send('ntfy', `${base}/mi-tema`, ev, fetch, base), { ok: true, status: 200 });
    assert.deepEqual(got[0], { method: 'POST', url: '/', body: { title: 'acme/app · CI', message: 'main falló', topic: 'mi-tema' } });
    await wh.send('ntfy', `${base}/mi-tema/`, ev, fetch, base);
    assert.deepEqual(got[1], got[0], 'con la barra final, lo mismo');
    assert.deepEqual(await wh.send('ntfy', `${base}/cerrado`, ev, fetch, base), { ok: false, status: 403 });
  } finally {
    server.close();
  }
  const calls = [];
  const fetchFn = async (url, opts) => (calls.push([url, opts.redirect]), { status: 200 });
  for (const addr of ['127.0.0.1', '169.254.169.254', '::1']) assert.deepEqual(await wh.send('ntfy', NTFY, ev, fetchFn, '', async () => [{ address: addr }]), { ok: false, status: 0 }, addr);
  assert.equal(calls.length, 0);
  assert.equal((await wh.send('ntfy', 'https://ntfy.example.org:8443/avisos', ev, fetchFn, '', async () => [{ address: '10.0.0.5' }])).ok, true);
  assert.deepEqual(calls, [['https://ntfy.example.org:8443/', 'error']]);
  const acts = [act('release', null), act('ci-fail', 'main'), act('force', 'main')];
  assert.equal(hooks.route(acts, 'main', {}, { ntfy: true }).ntfy.length, 3);
  assert.deepEqual(Array.from(hooks.route(acts, 'main', { ntfy: ['ci'] }, { ntfy: true }).ntfy, (a) => a.kind), ['ci-fail']);
});

test('ntfy.sh: un tema corto, o de solo letras o números, se avisa como adivinable (iteración 435)', () => {
  const { guessable } = ctx.window.GB.hooks;
  for (const bad of ['test', 'mi-equipo', 'avisos-del-repositorio', '20261223001122', 'abc123', 'MIEQUIPO/']) assert.equal(guessable(`https://ntfy.sh/${bad}`), true, bad);
  for (const ok of ['https://ntfy.sh/a7Kq2-Zp91xWmT', 'https://ntfy.example.org/avisos', 'https://ntfy.sh/', '', undefined, 'https://hooks.slack.com/services/T0/B0/x']) assert.equal(guessable(ok), false, String(ok));
});

/* Gotify (ítem 356): el servidor propio de cada quien, con el token de la aplicación en la dirección que se pega */
const GOTIFY = 'https://gotify.example.org/message?token=AbCdEf1234567.x';

test('Gotify: solo /message con su token, en https y en un servidor con nombre DNS', () => {
  for (const ok of [GOTIFY, 'https://push.example.org:8443/gotify/message?token=AbCdEf123456']) assert.equal(wh.valid('gotify', ok), true, ok);
  for (const bad of [GOTIFY.replace('https:', 'http:'), 'https://gotify.example.org/message', 'https://gotify.example.org/message?token=', `${GOTIFY}&x=1`, `${GOTIFY}#x`, `${GOTIFY}\n`, 'https://u:p@gotify.example.org/message?token=AbCdEf123456', 'https://127.0.0.1/message?token=AbCdEf123456', 'https://localhost/message?token=AbCdEf123456', 'https://gotify.example.org/../message?token=AbCdEf123456', 'https://gotify.example.org/client?token=AbCdEf123456', undefined])
    assert.equal(wh.valid('gotify', bad), false, String(bad));
});

test('Gotify: texto sin formato, el enlace al tocar, y el token en su cabecera y nunca en la dirección', async () => {
  const ev = { repo: 'acme/app', kind: 'Release', title: '![x](https://evil.example)', detail: 'uno\ndos', url: 'https://github.com/acme/app/releases/tag/v1' };
  const body = wh.payload('gotify', ev);
  assert.deepEqual(body.extras, { 'client::display': { contentType: 'text/plain' }, 'client::notification': { click: { url: ev.url } } });
  assert.equal(body.priority, 5, 'sin prioridad, el teléfono no avisa');
  assert.equal(body.title, 'acme/app · Release');
  assert.equal(body.message.replace(/\u200b/g, ''), '![x](https://evil.example)\nuno dos');
  assert.doesNotMatch(body.message, /evil\.example|:\/\//);
  assert.equal('client::notification' in wh.payload('gotify', { ...ev, url: 'javascript:alert(1)' }).extras, false);
  const calls = [];
  const fetchFn = async (url, opts) => (calls.push([url, opts.headers, opts.redirect]), { status: 200 });
  for (const addr of ['127.0.0.1', '169.254.169.254', '::1']) assert.equal((await wh.send('gotify', GOTIFY, ev, fetchFn, '', async () => [{ address: addr }])).ok, false, addr);
  assert.equal(calls.length, 0);
  assert.equal((await wh.send('gotify', GOTIFY, ev, fetchFn, '', async () => [{ address: '10.0.0.5' }])).ok, true);
  assert.deepEqual(calls, [['https://gotify.example.org/message', { 'Content-Type': 'application/json', 'X-Gotify-Key': 'AbCdEf1234567.x' }, 'error']]);
  assert.equal(hooks.route([act('release', null)], 'main', {}, { gotify: true }).gotify.length, 1);
});

/* Zulip (ítem 357): la integración que entiende los avisos con el formato de Slack */
const ZULIP = `https://acme.zulipchat.com/api/v1/external/slack_incoming?api_key=${'aB3'.repeat(10)}xy&stream=12&topic=avisos%20del%20repo`;

test('Zulip: solo la integración de Slack de un bot, con su api_key', () => {
  for (const ok of [ZULIP, ZULIP.split('&')[0], ZULIP.replace('acme.zulipchat.com', 'chat.example.org:8443'), `${ZULIP}!%20(de%20Ana)*'`]) assert.equal(wh.valid('zulip', ok), true, ok);
  for (const bad of [ZULIP.replace('https:', 'http:'), ZULIP.replace('slack_incoming', 'github'), ZULIP.replace(/api_key=\w+&/, ''), `${ZULIP}&extra=1`, `${ZULIP}#x`, `${ZULIP}\n`, ZULIP.replace('acme.zulipchat.com', '127.0.0.1'), ZULIP.replace('acme', 'u:p@acme'), null]) assert.equal(wh.valid('zulip', bad), false, String(bad));
  assert.equal(wh.valid('slack', ZULIP), false);
});

test('Zulip: un texto ajeno no menciona, no enlaza ni da formato', async () => {
  const ev = { repo: 'acme/app', kind: 'Merge', title: '@**all** [x](https://evil.example) #**general** `a` *b*', detail: '- uno $$x$$ <https://evil.example|clic>', url: 'https://github.com/acme/app/pull/1' };
  const { text, ...rest } = wh.payload('zulip', ev);
  assert.deepEqual(rest, {});
  const [head, title, detail, url] = text.split('\n');
  assert.equal(head, '*acme/app* · Merge');
  assert.equal(url, ev.url);
  for (const t of [title, detail]) assert.doesNotMatch(t, /@\*|\*\*|\]\(|:\/\/|\$\$|<h|^-|evil\.example/);
  assert.equal(title.replace(/\u200b/g, ''), ev.title);
  const calls = [];
  const fetchFn = async (to, opts) => (calls.push([to, opts.redirect]), { status: 200 });
  assert.equal((await wh.send('zulip', ZULIP, ev, fetchFn, '', async () => [{ address: '127.0.0.1' }])).ok, false);
  assert.equal((await wh.send('zulip', ZULIP, ev, fetchFn, '', async () => [{ address: '203.0.113.9' }])).ok, true);
  assert.deepEqual(calls, [[ZULIP, 'error']]);
  assert.equal(hooks.route([act('release', null)], 'main', {}, { zulip: true }).zulip.length, 1);
});
