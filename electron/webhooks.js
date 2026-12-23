/* Avisos a Slack, Discord, Microsoft Teams, Mattermost, Google Chat, Matrix, ntfy, Gotify y Zulip desde la app de escritorio: una URL de webhook no acepta llamadas desde
   una página (no manda CORS), así que las hace el proceso principal. La URL es un secreto (quien la
   tiene puede escribir en el canal): se guarda cifrada como un token (electron/token.js, servicios
   'slack', 'discord', 'teams', 'mattermost', 'googlechat', 'matrix' y 'ntfy') y solo se acepta si es de verdad del servicio, nunca una dirección
   cualquiera (la de Mattermost, de un servidor propio: un nombre DNS con /hooks/<clave>; la de Matrix, el puente hookshot
   de un servidor propio: un nombre DNS con el id del webhook al final; la de ntfy, el público o uno propio, con el tema al final).
   Este archivo no usa Electron: lo prueban tools/webhooks.test.mjs y la e2e de escritorio. */

const SERVICES = ['slack', 'discord', 'teams', 'mattermost', 'googlechat', 'matrix', 'ntfy', 'gotify', 'zulip'];
const URLS = {
  slack: /^https:\/\/hooks\.slack\.com\/(services|workflows|triggers)\/[\w\-/]{8,200}$/,
  discord: /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d{5,30}\/[\w-]{8,200}$/,
  // Teams: el webhook de un flujo de Workflows (Power Automate) o el conector heredado de Office 365
  // Mattermost (ítem 250): el servidor es de quien lo usa (un nombre DNS, no una IP; con puerto y bajo una carpeta si hace
  // falta), y la URL de su webhook termina en /hooks/<clave>; sin usuario, consulta ni fragmento
  mattermost: /^https:\/\/(?=[a-z0-9.-]{4,253}(?::\d{1,5})?\/)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?(?::(?:[1-9]\d{0,3}|[1-5]\d{4}|6[0-4]\d{3}|65[0-4]\d{2}|655[0-2]\d|6553[0-5]))?(?:\/(?!\.\.?\/)[\w.~-]+){0,6}\/hooks\/[A-Za-z0-9]{16,64}$/,
  // Google Chat (ítem 251): el webhook entrante de un espacio, con su `key` (común a los webhooks) y su `token` (el secreto),
  // en ese orden y nada más, como lo da Chat al crearlo
  googlechat: /^https:\/\/chat\.googleapis\.com\/v1\/spaces\/[A-Za-z0-9_-]{4,64}\/messages\?key=[\w-]{16,100}&token=[\w%-]{16,200}$/,
  // Matrix (ítem 252): el webhook genérico del puente hookshot de un servidor propio, su `urlPrefix` y el id del webhook al
  // final; como en Mattermost, un nombre DNS (no una IP), con puerto y bajo una carpeta si hace falta, sin usuario,
  // consulta ni fragmento
  matrix: /^https:\/\/(?=[a-z0-9.-]{4,253}(?::\d{1,5})?\/)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?(?::(?:[1-9]\d{0,3}|[1-5]\d{4}|6[0-4]\d{3}|65[0-4]\d{2}|655[0-2]\d|6553[0-5]))?(?:\/(?!\.\.?\/)[\w.~-]{1,100}){0,6}\/[A-Za-z0-9_-]{8,64}$/,
  // ntfy (ítem 286): la dirección de un tema, en ntfy.sh o en un servidor propio con nombre DNS. El tema es lo único que
  // hay que saber para leerlo y escribirle, así que se trata como una clave; ntfy se sirve en la raíz de su dominio
  ntfy: /^https:\/\/(?=[a-z0-9.-]{4,253}(?::\d{1,5})?\/)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?(?::(?:[1-9]\d{0,3}|[1-5]\d{4}|6[0-4]\d{3}|65[0-4]\d{2}|655[0-2]\d|6553[0-5]))?\/[A-Za-z0-9_-]{1,64}\/?$/,
  // Gotify (ítem 356): un servidor propio, la dirección a la que se publica con el token de la aplicación, que es el secreto
  gotify: /^https:\/\/(?=[a-z0-9.-]{4,253}(?::\d{1,5})?\/)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?(?::(?:[1-9]\d{0,3}|[1-5]\d{4}|6[0-4]\d{3}|65[0-4]\d{2}|655[0-2]\d|6553[0-5]))?(?:\/(?!\.\.?\/)[\w.~-]{1,100}){0,6}\/message\?token=[A-Za-z0-9._-]{8,100}$/,
  // Zulip (ítem 357): la integración «Slack incoming webhook» de un bot, en Zulip Cloud o en un servidor propio, con su `api_key`
  // (el secreto) y el canal y el tema a donde escribe
  zulip: /^https:\/\/(?=[a-z0-9.-]{4,253}(?::\d{1,5})?\/)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?(?::(?:[1-9]\d{0,3}|[1-5]\d{4}|6[0-4]\d{3}|65[0-4]\d{2}|655[0-2]\d|6553[0-5]))?\/api\/v1\/external\/slack_incoming\?api_key=[A-Za-z0-9]{32}(?:&(?:stream|topic)=[\w%.+~!'()*-]{1,200}){0,2}$/,
  teams: /^https:\/\/(?:[\w-]+\.)+(?:logic\.azure\.com(?::443)?\/workflows|environment\.api\.powerplatform\.com(?::443)?\/powerautomate\/automations\/direct\/workflows)\/[\w-]{8,64}\/triggers\/\w{1,40}\/paths\/invoke\?[\w\-.~%=&]{8,600}$|^https:\/\/[\w-]+\.webhook\.office\.com\/webhookb2\/[\w@.-]{8,200}\/IncomingWebhook\/[\w-]{8,100}\/[\w-]{8,100}(?:\/[\w-]{1,60})?$/,
};
const TIMEOUT = 10_000;

/** ¿Es `url` un webhook de `service`? `testPrefix` (solo en pruebas, nunca empaquetada) admite además
    un servidor local. */
function valid(service, url, testPrefix = '') {
  if (!SERVICES.includes(service) || typeof url !== 'string') return false;
  if (testPrefix && url.startsWith(testPrefix)) return true;
  return URLS[service].test(url);
}

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const link = (v) => (typeof v === 'string' && v.length <= 500 && /^https:\/\/[^\s<>|]+$/.test(v) ? v : ''); // entera: un resto sin mirar cerraría el <enlace>

/** El aviso, con los textos que mandó la página (ya en su idioma): { repo, kind, title, detail, url }. */
function clean(ev = {}) {
  const t = (v, max) => str(v, max).trim(); // un texto de puros espacios sería un bloque vacío que Slack rechaza
  return { repo: t(ev.repo, 100), kind: t(ev.kind, 60), title: t(ev.title, 200), detail: t(ev.detail, 300), url: link(ev.url) };
}

const slackText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); // sin @canal ni enlaces ajenos
// mrkdwn no tiene cómo escapar * _ ~ `: lo que viene de GitHub va en bloques plain_text (sin formato ni :emoji:)
const slackPlain = (s) => ({ type: 'plain_text', text: slackText(s), emoji: false });
/** `s` recortado para que escapado no pase de `max` (un `&` escapado ocupa 5). */
const fit = (s, max) => { while (slackText(s).length > max) s = s.slice(0, -1); return s; };
/** ¿Es un webhook de Workflow Builder? Ese recibe variables de texto, no bloques. */
const slackWorkflow = (url) => /^https:\/\/hooks\.slack\.com\/(workflows|triggers)\//.test(String(url));

const discordText = (s) => s.replace(/([\\`*_~|>[\]()#-])/g, '\\$1'); // Markdown de Discord: sin enlaces enmascarados [x](url) ni formato de un texto ajeno

/* Mattermost: `text` es Markdown, `@usuario`, `@channel` y `@here` notifican, y traduce lo de Slack (`<!channel>`,
   `<userid>`, `<url|texto>`). Un texto ajeno no puede nada de eso: `&`, `<` y `>` van como entidades, los caracteres de
   Markdown (`` \ ` * _ { } [ ] ( ) # + ! | ~ - = $ ``: formato, enlaces e imágenes `![](url)`, tablas, `#hashtags`,
   `~canal`, encabezados con `===`, el LaTeX en línea con `$`)
   y `:` (los :emoji:) con `\`, y tras cada `@` (una mención o un correo), tras `://` y en `www.` un espacio de ancho cero
   (sin menciones ni enlaces automáticos). Las palabras clave con que cada persona pide que le avisen no se pueden
   neutralizar (README, Límites). */
const mattermostText = (s) =>
  s
    .replace(/:\/\//g, ':\u200b//') // sin enlaces automáticos: ni https://…, ni www.…, ni un correo (su @, abajo)
    .replace(/\bwww\./gi, (w) => w.slice(0, 3) + '\u200b.')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/([\\`*_{}[\]()#+!|~:=$-])/g, '\\$1')
    .replace(/@/g, '@\u200b');

/* Google Chat: el `text` de un webhook va con la sintaxis de Chat (`*negrita*`, `_cursiva_`, `~tachado~`, `` `código` ``,
   `<url|texto>`, `<users/all>` y `<users/ID>` mencionan) y enlaza solo las URL, y esa sintaxis no tiene cómo escapar un
   carácter. Un texto ajeno lleva un espacio de ancho cero tras cada `<` (sin menciones ni enlaces con otro texto), tras
   cada carácter de formato y cada `@`, en `://`, en `www.` y tras el punto de un dominio (sin enlaces automáticos), tras
   un `-` al principio (sin listas), y va en una línea. */
const chatText = (s) =>
  s
    .replace(/\s*[\r\n\u2028\u2029\u0085]\s*/g, ' ') // todo salto de línea, no solo \n: una línea propia empezaría una lista
    .trim()
    .replace(/:\/\//g, ':\u200b//')
    .replace(/\bwww\./gi, (w) => w.slice(0, 3) + '\u200b.')
    .replace(/([\w-])\.(?=[\w-])/g, '$1.\u200b') // un dominio suelto (evil.com/login) tampoco se enlaza solo
    .replace(/^-/, '-\u200b') // ni empieza una lista con «- »
    .replace(/([<>*_~`@|])/g, '$1\u200b');
/** `s` cortado para que no pase de `max` bytes en UTF-8 (Chat acepta hasta 4 KB por mensaje de texto), sin partir un carácter. */
function bytesFit(s, max) {
  let out = '';
  let n = 0;
  for (const ch of s) {
    n += Buffer.byteLength(ch);
    if (n > max) break;
    out += ch;
  }
  return out;
}

/* Matrix: el puente hookshot pasa `text` de Markdown a HTML salvo que venga `html`, así que van los dos y el HTML se arma
   aquí, escapado entero: un texto ajeno no da formato ni arma etiquetas o enlaces. Las menciones de Matrix (`@room`, un
   `@usuario:servidor`) y los enlaces que los clientes arman solos (una URL, `www.`, un dominio suelto) llevan un espacio
   de ancho cero, en los dos. Los nombres visibles y las palabras clave con que cada persona pide que le avisen no se
   pueden neutralizar (README, Límites). No va `username`, que hookshot antepone al mensaje. */
const matrixText = (s) =>
  s
    .replace(/\s*[\r\n\u2028\u2029\u0085]\s*/g, ' ')
    .trim()
    .replace(/:\/\//g, ':\u200b//')
    .replace(/\bwww\./gi, (w) => w.slice(0, 3) + '\u200b.')
    .replace(/([\p{L}\p{N}_-])\.(?=[\p{L}\p{N}_-])/gu, '$1.\u200b') // también un dominio con letras no ASCII (пример.рф)
    .replace(/@/g, '@\u200b');
const html = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/* Zulip: su integración pasa `text` de la sintaxis de Slack a su Markdown (`*x*` queda en negrita, `<url|texto>` en un enlace) y
   no hay cómo escapar un carácter: lo que da formato, enlaza o menciona (`@**nombre**`, `#**canal**`, `$$`) lleva detrás un
   espacio de ancho cero, además de lo de Matrix. */
const zulipText = (s) => matrixText(s).replace(/[*_~`$#<>|[\]\\]/g, '$&\u200b').replace(/^([-+>\d/])/, '\u200b$1');

const teamsText = (s) => s.replace(/([\\`*_{}[\]()#+!|<>~&@:-])/g, '\\$1'); // Markdown de la tarjeta, sin @menciones ni enlaces ajenos

/** El cuerpo JSON que cada servicio espera. Un texto de GitHub no puede mencionar a nadie ni dar formato.
    En Slack, `blocks: false` deja solo el texto (el webhook de un flujo de Workflow Builder). */
function payload(service, ev, { blocks = true } = {}) {
  const e = clean(ev);
  if (service === 'slack') {
    const head = [e.repo, e.kind].filter(Boolean).join(' · ');
    // el texto de respaldo (notificaciones, flujos): sin menciones ni enlaces ajenos
    const text = [slackText(head), slackText(e.title), e.detail && slackText(e.detail), e.url && `<${e.url}>`].filter(Boolean).join('\n');
    if (!blocks) return { text };
    const list = [
      head && { type: 'header', text: slackPlain(fit(head, 150)) },
      e.title && { type: 'section', text: slackPlain(e.title) },
      e.detail && { type: 'context', elements: [slackPlain(e.detail)] },
      e.url && { type: 'section', text: { type: 'mrkdwn', text: `<${e.url}>` } },
    ].filter(Boolean);
    return list.length ? { text, blocks: list } : { text };
  }
  if (service === 'teams') {
    const text = (t, extra = {}) => ({ type: 'TextBlock', text: t, wrap: true, ...extra });
    const head = [e.repo && teamsText(e.repo), teamsText(e.kind)].filter(Boolean).join(' · ');
    const body = [
      head && text(head, { weight: 'Bolder' }),
      e.title && text(teamsText(e.title)),
      e.detail && text(teamsText(e.detail.replace(/\n/g, ' ')), { isSubtle: true }),
      e.url && text(`[${teamsText(e.url)}](${e.url.replace(/\(/g, '%28').replace(/\)/g, '%29')})`),
    ].filter(Boolean);
    return {
      type: 'message',
      attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', content: { $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard', version: '1.4', body } }],
    };
  }
  if (service === 'mattermost') {
    const head = [e.repo && `**${mattermostText(e.repo)}**`, mattermostText(e.kind)].filter(Boolean).join(' · ');
    // en una línea cada uno (una lista `1.` o un bloque de código de cuatro espacios no arman nada), y sin espacios al principio
    const line = (v) => mattermostText(v.replace(/\s*\n\s*/g, ' ').trim());
    const lines = [head, line(e.title), e.detail && `> ${line(e.detail)}`, e.url && `<${e.url}>`].filter(Boolean);
    return { text: lines.join('\n').slice(0, 4000) };
  }
  if (service === 'matrix') {
    const head = [e.repo && matrixText(e.repo), matrixText(e.kind)].filter(Boolean).join(' · ');
    const lines = [head, matrixText(e.title), e.detail && matrixText(e.detail)].filter(Boolean);
    const text = [...lines, e.url].filter(Boolean).join('\n').slice(0, 4000);
    const body = [head && `<strong>${html(head)}</strong>`, e.title && html(matrixText(e.title)), e.detail && `<em>${html(matrixText(e.detail))}</em>`, e.url && `<a href="${html(e.url)}">${html(e.url)}</a>`].filter(Boolean);
    return { text, html: body.join('<br>') }; // sin cortar: los topes de cada campo (clean) ya lo acotan
  }
  if (service === 'ntfy') {
    // texto sin formato (sin `markdown`), con el repo y el evento de título, y el enlace al tocar el aviso; el tema lo pone `send`
    const title = [e.repo && matrixText(e.repo), matrixText(e.kind)].filter(Boolean).join(' · ');
    const message = [matrixText(e.title), e.detail && matrixText(e.detail)].filter(Boolean).join('\n');
    return { ...(title && { title }), message: message || title, ...(e.url && { click: e.url }) };
  }
  if (service === 'gotify') {
    // como ntfy, texto sin formato: se dice en `client::display`, para que ningún cliente lo lea como Markdown
    const title = [e.repo && matrixText(e.repo), matrixText(e.kind)].filter(Boolean).join(' · ');
    const message = [matrixText(e.title), e.detail && matrixText(e.detail)].filter(Boolean).join('\n');
    return {
      ...(title && { title }),
      message: message || title,
      priority: 5, // sin ella el servidor la guarda en 0, y la app de Android no muestra nada bajo 1 ni suena bajo 4
      extras: { 'client::display': { contentType: 'text/plain' }, ...(e.url && { 'client::notification': { click: { url: e.url } } }) },
    };
  }
  if (service === 'zulip') {
    const head = [e.repo && `*${zulipText(e.repo)}*`, zulipText(e.kind)].filter(Boolean).join(' · ');
    const lines = [head, zulipText(e.title), e.detail && zulipText(e.detail), e.url].filter(Boolean);
    return { text: lines.join('\n') }; // sin cortar: los topes de cada campo (clean) quedan muy por debajo de los 10 000 de Zulip
  }
  if (service === 'googlechat') {
    const head = [e.repo && `*${chatText(e.repo)}*`, chatText(e.kind)].filter(Boolean).join(' · ');
    const lines = [head, chatText(e.title), e.detail && `> ${chatText(e.detail)}`, e.url].filter(Boolean);
    return { text: bytesFit(lines.join('\n'), 4000) };
  }
  const head = [e.repo && `**${discordText(e.repo)}**`, discordText(e.kind)].filter(Boolean).join(' · ');
  const lines = [head, discordText(e.title), e.detail && `> ${discordText(e.detail.replace(/\n/g, ' '))}`, e.url && `<${e.url}>`].filter(Boolean);
  return { content: lines.join('\n').slice(0, 2000), allowed_mentions: { parse: [] } };
}

/* El servidor de Mattermost lo elige quien usa la app, y la URL la guarda la página: antes de escribirle, su nombre no
   puede resolver al propio equipo (bucle local), a una dirección de enlace local (la de los metadatos de una nube,
   169.254.169.254) ni a una sin especificar. La red privada sí: ahí vive un Mattermost propio. */
const net = require('node:net');
const dns = require('node:dns');
const BLOCKED = new net.BlockList();
for (const [a, p] of [['0.0.0.0', 8], ['127.0.0.0', 8], ['169.254.0.0', 16]]) BLOCKED.addSubnet(a, p, 'ipv4');
// en IPv6 también las que llevan una IPv4 dentro (compatible, SIIT, NAT64, 6to4): se miran enteras, como en Gerrit
for (const [a, p] of [['::', 96], ['::1', 128], ['::ffff:0:0:0', 96], ['64:ff9b::', 96], ['2002::', 16], ['fe80::', 10]]) BLOCKED.addSubnet(a, p, 'ipv6');
function local(ip) {
  const s = String(ip);
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(s)?.[1]; // una IPv4 dentro de una IPv6
  if (net.isIPv4(v4 || s)) return BLOCKED.check(v4 || s, 'ipv4');
  if (net.isIPv6(s)) return BLOCKED.check(s, 'ipv6');
  return true;
}

/** Manda el aviso → { ok, status }. Nunca lleva la URL en un error. `lookup` (dns.promises.lookup; otro en las pruebas)
    se usa solo con Mattermost, Matrix, ntfy, Gotify y Zulip, cuyos servidores no son fijos; `fetchFn` recibe esas direcciones al final. */
const OWN = new Set(['mattermost', 'matrix', 'ntfy', 'gotify', 'zulip']);
async function send(service, url, ev, fetchFn, testPrefix = '', lookup = dns.promises.lookup) {
  if (!valid(service, url, testPrefix)) throw new Error('webhook inválido');
  let addrs; // las que se comprobaron: el aviso va a una de ellas y no a lo que el DNS conteste después (electron/pinned.js)
  if (OWN.has(service) && !(testPrefix && url.startsWith(testPrefix))) {
    let host;
    try {
      host = new URL(url).hostname;
    } catch {
      return { ok: false, status: 0 }; // sin el error de URL, que llevaría la URL (un secreto) a la consola
    }
    const late = new Promise((resolve) => setTimeout(resolve, TIMEOUT).unref?.());
    addrs = await Promise.race([Promise.resolve(lookup(host, { all: true, verbatim: true })).catch(() => null), late]);
    if (!Array.isArray(addrs) || !addrs.length || addrs.some((x) => local(x.address))) return { ok: false, status: 0 };
  }
  const body = payload(service, ev, { blocks: !(service === 'slack' && slackWorkflow(url)) });
  let to = url;
  if (service === 'ntfy') {
    // el JSON de ntfy se publica en la raíz del servidor, con el tema en el cuerpo (en /<tema>, el JSON sería el mensaje)
    const [, root, topic] = /^(.*\/)([^/]+)\/?$/.exec(url); // con o sin la barra final
    to = root;
    body.topic = topic;
  }
  const headers = { 'Content-Type': 'application/json' };
  if (service === 'gotify') {
    // el token va en su cabecera y no en la dirección, que queda en el registro de cualquier proxy del camino
    const at = url.lastIndexOf('?token=');
    to = url.slice(0, at);
    headers['X-Gotify-Key'] = url.slice(at + '?token='.length);
  }
  const res = await fetchFn(to, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT),
  }, addrs).catch(() => null);
  return { ok: !!res && res.status >= 200 && res.status < 300, status: res ? res.status : 0 };
}

module.exports = { SERVICES, valid, payload, send, local };
