/* Un anfitrión de prueba del modo anfitrión (?host=1), solo para e2e/host.spec.mjs y el smoke («Calidad del 3D»). Hace lo
   que hará la hoja de GraphBranch en PantherIA, pero con el GitHub simulado de tools/fake-github.mjs en lugar del
   despachador:

   - crea el marco aislado (`sandbox` sin allow-same-origin, así su origen es opaco) con la URL del contrato v1;
   - acepta solo los mensajes de ese marco (`event.source`), con `gb: 1`, y le contesta a su `contentWindow` con
     targetOrigin '*';
   - deja pasar solo lecturas a https://api.github.com/ (GET, o POST a /graphql), sin `authorization` y con las cabeceras
     de la lista; lo demás se contesta con `error`, sin hacer el pedido;
   - `abort` corta un pedido: su respuesta ya no se manda;
   - `open` solo se anota (la hoja abriría la pestaña), y `quality` también, con su nivel y su estado;
   - `?quality=` pasa al marco como `&quality=`, como lo haría la hoja con el nivel que recuerda;
   - `window.anfitrion.tema('dark')` le manda el tema.

   La prueba lee lo que llegó en `window.anfitrion.recibidos` y lo que se rechazó en `window.anfitrion.rechazados`. */
import { fakeGitHub, fakeGraphQL } from '../tools/fake-github.mjs';

const API = 'https://api.github.com/';
/** Las cabeceras de vuelta que pasan al marco (las demás se quedan en el anfitrión). */
const VUELTA = ['etag', 'link', 'x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'x-ratelimit-used', 'x-ratelimit-resource', 'retry-after', 'x-poll-interval', 'x-github-request-id', 'content-type'];

/* El repo o/r con su rama main, y el GraphQL de la página. Quien empujó y el autor del commit traen su avatar de
   avatars.githubusercontent.com, como en GitHub: el marco tiene que mostrar las iniciales sin pedir la imagen. */
const AVATAR = 'https://avatars.githubusercontent.com/u/1?v=4';
const gh = fakeGitHub();
gh.push('main', 'a1').actor.avatar_url = AVATAR;
fakeGraphQL(gh, { main: 'SUCCESS', pr: null, noPulls: true }, { author: { name: 'Ana', email: 'ana@example.com', user: { login: 'ana', avatarUrl: AVATAR } } });

const propios = new URLSearchParams(location.search);
const repo = propios.get('repo') || 'o/r';
// el nivel del 3D, como lo pasaría la hoja (&quality=), solo si se pidió: el smoke, «Calidad del 3D»
const calidad = propios.get('quality') || '';
const marco = document.createElement('iframe');
marco.setAttribute('sandbox', 'allow-scripts allow-downloads allow-pointer-lock');
marco.setAttribute('allow', 'fullscreen; clipboard-write');
marco.title = 'GraphBranch: ' + repo;
marco.src = `/index.html?host=1&repo=${encodeURIComponent(repo)}&lang=es&theme=light` + (calidad ? `&quality=${encodeURIComponent(calidad)}` : '');

const recibidos = []; // lo que mandó el marco, en orden (sin cuerpos; de `quality`, su nivel y su estado)
const rechazados = []; // los pedidos que no cumplían las reglas: { url, method, error }
const vuelo = new Map(); // id -> { cortado }

const enviar = (msg) => marco.contentWindow?.postMessage({ gb: 1, ...msg }, '*');

/** Las reglas de la hoja: { url, metodo, cabeceras } o { error }. */
function pedido(m) {
  if (typeof m.url !== 'string' || !m.url.startsWith(API)) return { error: 'url fuera de api.github.com' };
  let u;
  try {
    u = new URL(m.url);
  } catch {
    return { error: 'url inválida' };
  }
  if (u.origin + '/' !== API || u.username || u.password) return { error: 'url fuera de api.github.com' };
  const metodo = String(m.method || '').toUpperCase();
  if (metodo !== 'GET' && !(metodo === 'POST' && m.url === API + 'graphql')) return { error: 'método no permitido' };
  const cabeceras = {};
  for (const [k, v] of Object.entries(m.headers && typeof m.headers === 'object' ? m.headers : {})) {
    const valor = String(v);
    if (k === 'accept') {
      if (!/^application\/(json|vnd\.github)/.test(valor)) return { error: 'accept no permitido' };
      cabeceras.Accept = valor;
    } else if (k === 'if-none-match') cabeceras['If-None-Match'] = valor;
    else if (k === 'content-type') {
      if (metodo !== 'POST' || !/^application\/json\b/.test(valor)) return { error: 'content-type no permitido' };
      cabeceras['Content-Type'] = valor;
    }
    // authorization y el resto se quedan aquí: el token es del anfitrión
  }
  if (metodo === 'GET' && m.body != null) return { error: 'un GET no lleva cuerpo' };
  return { url: m.url, metodo, cabeceras, cuerpo: typeof m.body === 'string' ? m.body : undefined };
}

async function atender(m) {
  if (typeof m.id !== 'string' || !m.id || vuelo.has(m.id)) return;
  const p = pedido(m);
  if (p.error) {
    rechazados.push({ url: String(m.url), method: String(m.method), error: p.error });
    return enviar({ type: 'response', id: m.id, error: p.error });
  }
  const estado = { cortado: false };
  vuelo.set(m.id, estado);
  try {
    const r = await gh.fetch(p.url, { method: p.metodo, headers: p.cabeceras, body: p.cuerpo });
    const body = r.status === 204 || r.status === 304 ? '' : await r.text();
    const headers = {};
    for (const k of VUELTA) {
      const v = r.headers.get(k);
      if (v != null) headers[k] = String(v);
    }
    if (!estado.cortado) enviar({ type: 'response', id: m.id, status: r.status, statusText: '', headers, body });
  } catch {
    if (!estado.cortado) enviar({ type: 'response', id: m.id, error: 'sin respuesta' });
  } finally {
    vuelo.delete(m.id);
  }
}

window.addEventListener('message', (e) => {
  const m = e.data;
  if (e.source !== marco.contentWindow || !m || typeof m !== 'object' || m.gb !== 1) return;
  recibidos.push({
    type: m.type,
    ...(typeof m.url === 'string' ? { url: m.url } : {}),
    ...(typeof m.method === 'string' ? { method: m.method } : {}),
    ...(m.type === 'quality' ? { level: String(m.level), state: String(m.state) } : {}),
  });
  if (m.type === 'fetch') atender(m);
  else if (m.type === 'abort') {
    const estado = vuelo.get(m.id);
    if (estado) estado.cortado = true;
  }
});

window.anfitrion = { recibidos, rechazados, tema: (theme) => enviar({ type: 'theme', theme }) };
document.body.appendChild(marco);
