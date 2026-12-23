#!/usr/bin/env node
/* Pruebas de la fuente del Hub de Hugging Face (js/sources/huggingface.js) contra una API de huggingface.co simulada.

     node --test                        todas las pruebas (archivos *.test.mjs)
     node tools/huggingface.test.mjs    solo estas

   La API falsa sirve el modelo ana/modelo como la del Hub (comprobada contra huggingface.co el 2026-12-07): el
   modelo (`?expand[]=private`), `refs` (ramas y tags con su `targetCommit`) y la lista de commits de una revisión,
   que NO trae los padres, en páginas de `limit` con la siguiente en la cabecera `Link` (`?p=1&limit=…`). Un modelo
   privado, que no existe o de acceso restringido responde 401, como el real. Un dataset o un space (`kind`) se sirve
   igual bajo su ruta (`/api/datasets/…`, `/api/spaces/…`; comprobadas el 2026-12-11), y lo de otra ruta es 401. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const code = (file) => readFileSync(join(root, 'js', file), 'utf8');
const HOST = 'https://huggingface.co';
const API = '/api/models/ana/modelo';
const WEB = `${HOST}/ana/modelo`;
/** El SHA de git (40 hex) de un commit con nombre corto: las pruebas hablan de m1, f2…; el Hub, de SHA. */
const sha = (id) => createHash('sha1').update(String(id)).digest('hex');

function load(hf) {
  const ctx = vm.createContext({
    console: { ...console, warn() {} },
    setTimeout,
    clearTimeout,
    URL,
    AbortController,
    TextEncoder,
    TextDecoder,
    btoa,
    fetch: hf.fetch,
    navigator: { onLine: true },
    document: { hidden: false, addEventListener() {}, removeEventListener() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener() {},
    removeEventListener() {},
  });
  ctx.window = ctx;
  vm.runInContext(code('util.js'), ctx, { filename: 'util.js' });
  vm.runInContext(code('diff.js'), ctx, { filename: 'diff.js' });
  vm.runInContext(
    `GB.i18n = { msg: (k, p) => ({ key: k, params: p }), text: (m) => (m && m.key) || String(m ?? ''),
       timeAgo: () => '', fmtNum: String, fmtDate: String, fmtDateTime: String };`,
    ctx,
  );
  vm.runInContext(code('sources/github-parse.js'), ctx, { filename: 'sources/github-parse.js' });
  vm.runInContext(code('sources/github.js'), ctx, { filename: 'sources/github.js' });
  vm.runInContext(code('sources/huggingface.js'), ctx, { filename: 'sources/huggingface.js' });
  return ctx.GB;
}

/** El Hub simulado. `cap`: el tope de commits por página del servidor (el real da hasta el `limit` pedido; uno más
    chico obliga a seguir `Link`). `id`: el nombre que el Hub devuelve para el modelo (el suyo, con sus mayúsculas). */
function fakeHub() {
  const hf = { commits: new Map(), branches: new Map(), tags: [], calls: [], init: [], cap: 1000, status: 200, id: 'ana/modelo', override: null, link: null, quota: null, kind: 'models', token: null };
  let n = 0;
  /** Un commit `id` hijo de `parent` (el Hub no lo dice: solo el orden de la lista). */
  hf.commit = (id, parent = null, more = {}) => {
    const date = new Date(Date.UTC(2026, 0, 1) + ++n * 60000).toISOString();
    hf.commits.set(sha(id), { id: sha(id), title: `commit ${id}`, message: '', authors: [{ user: 'ana', avatar: 'https://cdn-avatars.huggingface.co/v1/production/uploads/ana.png' }], date, parent: parent && sha(parent), ...more });
  };
  hf.push = (branch, id, parent = null, more) => {
    hf.commit(id, parent, more);
    hf.branches.set(branch, sha(id));
  };
  const chain = (head) => {
    const out = [];
    for (let s = head; s && hf.commits.has(s) && out.length < 10000; s = hf.commits.get(s).parent) out.push(hf.commits.get(s));
    return out;
  };
  const json = (body, headers = {}) => ({ status: 200, body, headers });
  const denied = { status: 401, body: { error: 'Invalid username or password.' } };

  function route(path) {
    const u = new URL(HOST + path);
    const p = u.pathname;
    const q = u.searchParams;
    const API = `/api/${hf.kind}/ana/modelo`; // el repo servido, bajo la ruta de su tipo
    if (hf.status !== 200) return { status: hf.status, body: { error: 'Access to model ana/modelo is restricted.' } };
    if (p === API) {
      assert.deepEqual(q.getAll('expand[]'), ['private'], 'del modelo se pide solo si es privado');
      return json({ _id: 'x', id: hf.id, private: false });
    }
    if (p === `${API}/refs`) {
      return json({
        tags: hf.tags.map(([name, id]) => ({ name, ref: `refs/tags/${name}`, targetCommit: typeof id === 'string' && /^[0-9a-f]{40}$/.test(id) ? id : sha(id) })),
        branches: [...hf.branches].map(([name, targetCommit]) => ({ name, ref: `refs/heads/${name}`, targetCommit })),
        converts: [],
      });
    }
    const m = p.startsWith(`${API}/commits/`) && p.slice(API.length).match(/^\/commits\/([^/]+)$/);
    if (m) {
      const rev = decodeURIComponent(m[1]);
      const head = hf.branches.get(rev) || rev;
      if (!hf.commits.has(head)) return { status: 404, body: { error: `Invalid rev id: ${rev}` } };
      const limit = Number(q.get('limit') || 50);
      const page = Number(q.get('p') || 0);
      const size = Math.min(limit, hf.cap);
      const all = chain(head);
      const list = all.slice(page * size, (page + 1) * size).map(({ parent, ...c }) => c); // la lista del Hub no trae los padres
      const more = (page + 1) * size < all.length;
      const next = hf.link ?? `${HOST}${p}?p=${page + 1}&limit=${limit}`;
      return json(list, { 'x-total-count': all.length, ...(more ? { link: `<${next}>; rel="next"` } : {}) });
    }
    return denied;
  }

  hf.fetch = async (url, opts = {}) => {
    assert.ok(url.startsWith(HOST + '/api/'), `consulta fuera de la API de huggingface.co: ${url}`);
    if (!hf.token) assert.equal(opts.headers?.Authorization, undefined, 'sin token de Hugging Face, ninguna consulta al Hub lleva uno');
    assert.equal(opts.credentials, 'omit', 'sin cookies');
    assert.equal(opts.referrerPolicy, 'no-referrer', 'la URL de la página no sale');
    hf.init.push(opts);
    const path = url.slice(HOST.length);
    hf.calls.push(path);
    // con `token`, el repo es privado: solo lo ve quien lo lleva (otro, vencido o mal copiado, es 401, como el Hub)
    const { status = 200, body, headers = {} } = hf.override?.(path) || (hf.token && opts.headers?.Authorization !== `Bearer ${hf.token}` ? denied : route(path));
    const hs = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
    if (hf.quota != null) hs.set('ratelimit', `"api";r=${Math.max(0, hf.quota--)};t=200`); // lo que queda de la ventana, como el Hub
    return { type: 'cors', status, ok: status >= 200 && status < 300, statusText: '', headers: { get: (k) => hs.get(k.toLowerCase()) || null }, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
  };
  return hf;
}

function connect(hf, opts = {}) {
  const GB = load(hf);
  const src = new GB.HuggingFaceSource({ owner: 'ana', name: 'modelo', ...opts });
  const updates = [];
  const errors = [];
  src.on('update', (u) => updates.push(u));
  src.on('status', (s) => s.state === 'error' && errors.push(s));
  src.running = true;
  src.cycle = async () => {
    await src.loop();
    clearTimeout(src.timer);
  };
  return { src, updates, errors, GB };
}

const acts = (updates) => Array.from(updates.at(-1)?.activities || [], (a) => ({ kind: a.kind, key: a.title?.key, branch: a.branch ?? null, url: a.url ?? null }));

/** main con m1…m3 y feature con f1, f2 sobre m3. */
function repo() {
  const hf = fakeHub();
  hf.push('main', 'm1');
  hf.push('main', 'm2', 'm1');
  hf.push('main', 'm3', 'm2');
  hf.push('feature', 'f1', 'm3');
  hf.push('feature', 'f2', 'f1');
  return hf;
}

test('parseRepo entiende huggingface:dueño/modelo y las URL de un modelo en huggingface.co', () => {
  const { GB } = connect(fakeHub());
  const plain = (x) => JSON.parse(JSON.stringify(x));
  const want = { host: 'huggingface', owner: 'openai-community', name: 'gpt2' };
  for (const s of [
    'huggingface:openai-community/gpt2',
    'https://huggingface.co/openai-community/gpt2',
    'huggingface.co/openai-community/gpt2',
    'https://huggingface.co/openai-community/gpt2/',
    'https://huggingface.co/openai-community/gpt2/tree/main',
    'https://huggingface.co/openai-community/gpt2/blob/main/config.json',
    'https://huggingface.co/openai-community/gpt2/commit/607a30d783dfa663caf39e06633721c8d4cfcd7e',
    'https://huggingface.co/openai-community/gpt2?library=transformers',
    'https://huggingface.co/openai-community/gpt2.git',
    'https://hf.co/openai-community/gpt2',
    'https://www.huggingface.co/openai-community/gpt2',
  ])
    assert.deepEqual(plain(GB.U.parseRepo(s)), want, s);
  assert.deepEqual(plain(GB.U.parseRepo('https://huggingface.co/Qwen/Qwen2.5-7B-Instruct')), { host: 'huggingface', owner: 'Qwen', name: 'Qwen2.5-7B-Instruct' }, 'con puntos y mayúsculas');
  for (const s of [
    'huggingface:datasets/ana', // un dataset sin nombre
    'https://huggingface.co/spaces/ana',
    'https://huggingface.co/datasets',
    'huggingface:datasets/ana/..',
    'https://huggingface.co/models/ana/modelo', // la página de modelos del Hub no lleva tipo delante
    'https://huggingface.co/ana', // un usuario, no un modelo
    'https://huggingface.co/docs/hub',
    'https://huggingface.co/models',
    'huggingface:ana/..',
    'huggingface:ana',
    'https://huggingface.co/ana/mo%2Fdelo',
  ])
    assert.equal(GB.U.parseRepo(s), null, s);
  assert.deepEqual(plain(GB.U.parseRepo('ana/modelo')), { owner: 'ana', name: 'modelo' }, 'GitHub sigue igual');
  assert.equal(GB.U.parseRepo('https://evil.example/huggingface.co/ana/modelo')?.host, undefined, 'solo el host del Hub, no una ruta que lo nombra');
});

test('compartir hacia la PWA un modelo del Hub lo abre; una página del Hub que no es un repo, no', () => {
  const { GB } = connect(fakeHub());
  const shared = (o) => GB.U.sharedRepo(new URLSearchParams(o));
  assert.equal(shared({ shared_url: 'https://huggingface.co/openai-community/gpt2' }), 'https://huggingface.co/openai-community/gpt2');
  assert.equal(shared({ shared_text: 'Mira https://hf.co/ana/modelo.' }), 'https://hf.co/ana/modelo');
  assert.equal(shared({ shared_url: 'https://huggingface.co/spaces/ana/demo' }), 'https://huggingface.co/spaces/ana/demo', 'un space también');
  assert.equal(shared({ shared_url: 'https://huggingface.co/spaces' }), '', 'la lista de spaces no es un repo');
});

test('parseRepo entiende los datasets y los spaces del Hub, con su tipo en el dueño: no son el modelo homónimo', () => {
  const { GB } = connect(fakeHub());
  const plain = (x) => JSON.parse(JSON.stringify(x));
  const ds = { host: 'huggingface', owner: 'datasets/stanfordnlp', name: 'imdb' };
  for (const s of [
    'huggingface:datasets/stanfordnlp/imdb',
    'huggingface:Datasets/stanfordnlp/imdb',
    'https://huggingface.co/datasets/stanfordnlp/imdb',
    'https://huggingface.co/datasets/stanfordnlp/imdb/tree/main/plain_text',
    'https://huggingface.co/datasets/stanfordnlp/imdb/commit/e6281661ce1c48d982bc483cf8a173c1bbeb5d31',
    'https://hf.co/datasets/stanfordnlp/imdb?row=3',
    'huggingface.co/datasets/stanfordnlp/imdb.git',
  ])
    assert.deepEqual(plain(GB.U.parseRepo(s)), ds, s);
  const sp = { host: 'huggingface', owner: 'spaces/gradio', name: 'hello_world' };
  for (const s of ['huggingface:spaces/gradio/hello_world', 'https://huggingface.co/spaces/gradio/hello_world', 'https://huggingface.co/spaces/gradio/hello_world/blob/main/app.py'])
    assert.deepEqual(plain(GB.U.parseRepo(s)), sp, s);
  // un modelo que se llama como un tipo sigue siendo un modelo
  assert.deepEqual(plain(GB.U.parseRepo('huggingface:ana/datasets')), { host: 'huggingface', owner: 'ana', name: 'datasets' });
  const keys = ['huggingface:ana/modelo', 'huggingface:datasets/ana/modelo', 'huggingface:spaces/ana/modelo'].map((s) => {
    const r = GB.U.parseRepo(s);
    return `${r.owner}/${r.name}`;
  });
  assert.equal(new Set(keys).size, 3, `cada tipo con su clave: ${keys.join(', ')}`);
});

for (const kind of ['datasets', 'spaces'])
  test(`carga un ${kind === 'datasets' ? 'dataset' : 'space'}: la API y la página del Hub de su tipo, y nunca las del modelo homónimo`, async () => {
    const hf = repo();
    hf.kind = kind;
    hf.tags = [['v1.0', 'm2']];
    const { src, errors } = connect(hf, { owner: `${kind}/ana`, name: 'modelo' });
    await src.cycle();
    assert.deepEqual(errors, []);
    const api = `/api/${kind}/ana/modelo`;
    const web = `${HOST}/${kind}/ana/modelo`;
    assert.equal(src.kind, kind);
    assert.deepEqual([src.data.repo.owner, src.data.repo.name, src.data.repo.url], [`${kind}/ana`, 'modelo', web], 'el nombre a la vista lleva su tipo, y el enlace va a su página del Hub');
    assert.deepEqual([src.owner, src.name], [`${kind}/ana`, 'modelo'], 'lo escrito, con su tipo: es la clave de lo que se guarda');
    assert.deepEqual([...src.data.branches.keys()].sort(), ['feature', 'main']);
    assert.deepEqual([...src.data.commits.get(sha('f1')).parents], [sha('m3')]);
    assert.equal(src.data.commits.get(sha('f2')).url, `${web}/commit/${sha('f2')}`);
    assert.deepEqual([...src.data.tags.get(sha('m2'))], ['v1.0']);
    assert.equal(src.link('tree', 'main'), `${web}/tree/main`);
    assert.ok(hf.calls.length >= 3);
    assert.ok(hf.calls.every((p) => p.startsWith(api)), `solo la ruta de su tipo: ${hf.calls.join(', ')}`);
    assert.ok(!hf.calls.some((p) => p.startsWith('/api/models/')), 'ninguna consulta al modelo homónimo');
  });

test('un dataset que no existe se dice con su tipo delante, y uno con otras mayúsculas toma el nombre del Hub sin perder su tipo', async () => {
  const hf = repo();
  hf.kind = 'datasets';
  hf.status = 401;
  const lost = connect(hf, { owner: 'datasets/ana', name: 'nada' });
  await lost.src.cycle();
  assert.equal(lost.errors.length, 1);
  assert.equal(lost.errors[0].message.key, 'err.notFoundHf');
  assert.deepEqual({ ...lost.errors[0].message.params }, { repo: 'datasets/ana/nada' });
  const hf2 = repo();
  hf2.kind = 'spaces';
  const { src, errors } = connect(hf2, { owner: 'spaces/Ana', name: 'MODELO' });
  hf2.override = (path) => (path.startsWith('/api/spaces/Ana/MODELO?') ? { status: 200, body: { id: 'ana/modelo', private: false } } : null);
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.deepEqual([src.data.repo.owner, src.data.repo.name, src.data.repo.url], ['spaces/ana', 'modelo', `${HOST}/spaces/ana/modelo`]);
  assert.ok(hf2.calls.slice(1).every((p) => p.startsWith('/api/spaces/ana/modelo')), hf2.calls.join(', '));
});

test('carga un modelo: ramas y tags de refs, la historia de cada rama en línea, sin token y solo contra la API del Hub', async () => {
  const hf = repo();
  hf.tags = [['v1.0', 'm2']];
  const { src, updates, errors } = connect(hf);
  await src.cycle();
  assert.deepEqual(errors, []);
  const { repo: r, branches, commits, pulls, tags } = src.data;
  assert.equal(src.host, 'huggingface');
  assert.equal(r.host, 'huggingface');
  assert.equal(r.url, WEB);
  assert.equal(r.defaultBranch, 'main', 'la rama por defecto del Hub');
  assert.equal(r.private, false);
  assert.deepEqual([...branches.keys()].sort(), ['feature', 'main']);
  for (const id of ['m1', 'm2', 'm3', 'f1', 'f2']) assert.ok(commits.has(sha(id)), `falta ${id}`);
  assert.deepEqual([...commits.get(sha('f1')).parents], [sha('m3')], 'cada commit, hijo del siguiente de la lista');
  assert.deepEqual([...commits.get(sha('f2')).parents], [sha('f1')]);
  assert.deepEqual([...commits.get(sha('m1')).parents], [], 'el último de la historia es la raíz');
  const c = commits.get(sha('f2'));
  assert.equal(c.url, `${WEB}/commit/${sha('f2')}`);
  assert.equal(c.message, 'commit f2');
  assert.deepEqual([c.author.name, c.author.login, c.author.avatar], ['ana', 'ana', null], 'el usuario del Hub, sin avatar (su CDN no está en la CSP)');
  assert.equal(c.date, Date.parse(hf.commits.get(sha('f2')).date));
  assert.deepEqual([...tags.get(sha('m2'))], ['v1.0'], 'los tags salen de la misma consulta refs');
  assert.equal(pulls.size, 0, 'sin PRs en esta entrega');
  assert.equal(hf.calls.filter((p) => p.endsWith('/refs')).length, 1, 'una sola consulta para ramas y tags');
  assert.ok(hf.calls.every((p) => p.startsWith(API)), `solo el modelo pedido: ${hf.calls.join(', ')}`);
  assert.ok(updates.length >= 1);
});

test('el título y el cuerpo de un commit del Hub forman su mensaje; manda el primer autor, y lo raro no entra', async () => {
  const hf = fakeHub();
  hf.push('main', 'm1');
  hf.push('main', 'm2', 'm1', { title: 'Adds the tokenizer configuration file (#80)', message: '\n\n\n- Adds tokenizer_config.json file (db6d579)\n\n', authors: [{ user: 'lysandre' }, { user: 'ybelkada' }] });
  hf.push('main', 'm3', 'm2', { authors: [], title: 'Upload folder using huggingface_hub' });
  hf.commits.set('no-es-un-sha', { id: 'no-es-un-sha', title: 'x', authors: [], date: '2026-01-01T00:00:00Z', parent: sha('m1') });
  hf.commits.get(sha('m2')).parent = 'no-es-un-sha'; // la lista lo trae en medio: se salta y la línea sigue
  const { src, errors } = connect(hf);
  await src.cycle();
  assert.deepEqual(errors, []);
  const { commits } = src.data;
  assert.equal(commits.get(sha('m2')).message, 'Adds the tokenizer configuration file (#80)\n\n- Adds tokenizer_config.json file (db6d579)');
  assert.equal(commits.get(sha('m2')).author.login, 'lysandre');
  assert.deepEqual([commits.get(sha('m3')).author.name, commits.get(sha('m3')).author.login], ['', null], 'un commit sin usuario del Hub queda sin autor');
  assert.equal(commits.has('no-es-un-sha'), false, 'un id que no es un SHA de git no entra al grafo');
  assert.deepEqual([...commits.get(sha('m2')).parents], [sha('m1')], 'y no corta la línea');
});

test('la historia se pide con uno más que el tope: el más viejo sabe a qué padre sigue, y «Cargar más» trae la tanda siguiente', async () => {
  const hf = fakeHub();
  hf.push('main', 'c0');
  for (let i = 1; i < 30; i++) hf.push('main', `c${i}`, `c${i - 1}`);
  const { src, errors } = connect(hf, { depth: 10 });
  await src.cycle();
  assert.deepEqual(errors, []);
  const { commits } = src.data;
  assert.equal(commits.size, 10, 'el tope de «Commits por rama»');
  assert.ok(hf.calls.some((p) => p.includes(`/commits/${sha('c29')}?limit=11`)), 'pide el tope y uno más');
  assert.equal(commits.has(sha('c19')), false, 'el de más no se dibuja');
  assert.deepEqual([...commits.get(sha('c20')).parents], [sha('c19')], 'pero es el padre del más viejo');
  assert.equal(await src.loadMore('main'), 10, 'la tanda siguiente, desde donde se cortó');
  assert.ok(hf.calls.some((p) => p.includes(`/commits/${sha('c19')}?limit=11`)));
  assert.ok(commits.has(sha('c10')) && !commits.has(sha('c9')));
  assert.deepEqual([...commits.get(sha('c10')).parents], [sha('c9')]);
  for (let i = 0; i < 2; i++) await src.loadMore('main');
  assert.ok(commits.has(sha('c0')), 'hasta la raíz');
  assert.deepEqual([...commits.get(sha('c0')).parents], []);
  assert.equal(await src.loadMore('main'), 0, 'con la historia entera no hay más que traer');
});

test('si el Hub corta las páginas, la historia sigue la cabecera Link hasta el tope (dos páginas)', async () => {
  const hf = fakeHub();
  hf.push('main', 'c0');
  for (let i = 1; i < 20; i++) hf.push('main', `c${i}`, `c${i - 1}`);
  hf.cap = 6;
  const { src, errors } = connect(hf, { depth: 10 });
  await src.cycle();
  assert.deepEqual(errors, []);
  const pages = hf.calls.filter((p) => p.includes('/commits/'));
  assert.deepEqual(pages, [`${API}/commits/${sha('c19')}?limit=11`, `${API}/commits/${sha('c19')}?p=1&limit=11`], 'la primera página y la de Link, nada más');
  const { commits } = src.data;
  assert.equal(commits.size, 10);
  assert.deepEqual([...commits.get(sha('c14')).parents], [sha('c13')], 'la línea sigue de una página a la otra');
  assert.deepEqual([...commits.get(sha('c10')).parents], [sha('c9')], 'y el más viejo sabe su padre por la segunda');
});

test('un Link que sale de la lista del modelo (otro sitio, otro modelo) no se sigue', async () => {
  for (const link of ['https://evil.example/api/models/ana/modelo/commits/x?p=1', `${HOST}/api/models/otra/cosa/commits/main?p=1`, `${HOST}/ana/modelo`]) {
    const hf = fakeHub();
    hf.push('main', 'c0');
    for (let i = 1; i < 20; i++) hf.push('main', `c${i}`, `c${i - 1}`);
    hf.cap = 6;
    hf.link = link;
    const { src, errors } = connect(hf, { depth: 10 });
    await src.cycle();
    assert.deepEqual(errors, [], link);
    assert.equal(hf.calls.filter((p) => p.includes('/commits/')).length, 1, `${link}: solo la primera página`);
    assert.equal(src.data.commits.size, 6, link);
  }
});

test('el nombre del modelo como lo escribe el Hub: las consultas siguientes van a él, sin pasar por su redirección', async () => {
  const hf = repo();
  hf.id = 'ana/modelo';
  const { src, errors } = connect(hf, { owner: 'Ana', name: 'MODELO' });
  // el Hub redirige el nombre con otras mayúsculas; la API falsa responde solo al suyo (la primera consulta sí lo acepta)
  hf.override = (path) => (path.startsWith('/api/models/Ana/MODELO?') ? { status: 200, body: { id: 'ana/modelo', private: false } } : null);
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.deepEqual([src.data.repo.owner, src.data.repo.name, src.data.repo.url], ['ana', 'modelo', WEB]);
  assert.deepEqual([src.owner, src.name], ['Ana', 'MODELO'], 'lo escrito no cambia: es la clave de lo que se guarda');
  assert.ok(hf.calls.slice(1).every((p) => p.startsWith(API)), hf.calls.join(', '));
  assert.ok(src.data.commits.has(sha('f2')));
});

test('en vivo: push, rama nueva, force-push y rama borrada, con los enlaces del Hub', async () => {
  const hf = repo();
  const { src, updates, errors } = connect(hf);
  await src.cycle();

  hf.push('main', 'm4', 'm3');
  hf.push('main', 'm5', 'm4');
  hf.push('fix', 'x1', 'm5');
  await src.cycle();
  assert.deepEqual(errors, []);
  const live = acts(updates);
  assert.deepEqual(live.find((a) => a.kind === 'push'), { kind: 'push', key: 'act.pushNew', branch: 'main', url: `${WEB}/commits/main` });
  assert.equal(Array.from(updates.at(-1).activities).find((a) => a.kind === 'push').title.params.n, 2);
  assert.deepEqual(live.find((a) => a.kind === 'branch-create'), { kind: 'branch-create', key: 'act.branchCreated', branch: 'fix', url: `${WEB}/tree/fix` });

  hf.push('main', 'm6', 'm5');
  await src.cycle();
  assert.deepEqual(acts(updates).find((a) => a.kind === 'push'), { kind: 'push', key: 'act.pushNew', branch: 'main', url: `${WEB}/commit/${sha('m6')}` }, 'un solo commit lleva a su página');

  hf.push('feature', 'g1', 'm3'); // reescribe feature desde m3: f1 y f2 se pierden, y la historia nueva llega a la raíz
  await src.cycle();
  assert.deepEqual(acts(updates).find((a) => a.kind === 'force'), { kind: 'force', key: 'act.force', branch: 'feature', url: `${WEB}/commits/feature` });

  hf.branches.delete('fix');
  await src.cycle();
  assert.deepEqual(acts(updates).filter((a) => a.kind.startsWith('branch-delete')).map((a) => a.branch), ['fix']);
});

test('un modelo privado, que no existe o de acceso restringido (401) lo dice y no insiste', async () => {
  for (const status of [401, 403, 404]) {
    const hf = repo();
    hf.status = status;
    const { src, errors } = connect(hf);
    await src.cycle();
    assert.equal(errors.length, 1, String(status));
    assert.equal(errors[0].message.key, 'err.notFoundHf');
    assert.deepEqual({ ...errors[0].message.params }, { repo: 'ana/modelo' });
    assert.equal(errors[0].nextAt, null, 'no se reintenta');
    assert.equal(src.running, false);
  }
});

test('si el Hub pide bajar el ritmo (429), espera un minuto y lo dice; otro error lleva su mensaje', async () => {
  const hf = repo();
  const { src, errors } = connect(hf);
  hf.override = (path) => (path.endsWith('/refs') ? { status: 429, body: { error: 'Too many requests' } } : null);
  await src.cycle();
  assert.equal(errors.length, 1);
  assert.equal(errors[0].message.key, 'err.rateForge');
  const wait = errors[0].nextAt - Date.now();
  assert.ok(wait > 55000 && wait < 65000, `espera ${wait} ms`);

  const hf2 = fakeHub();
  hf2.push('main', 'm1');
  hf2.override = (path) => (path.endsWith('/refs') ? { status: 500, body: { error: 'Internal Error - We\'re working hard to fix this as soon as possible!' } } : null);
  const broken = connect(hf2);
  await broken.src.cycle();
  assert.equal(broken.errors[0].message.key, 'err.httpForge');
  assert.equal(broken.errors[0].message.params.status, 500);
});

test('sin main, la rama por defecto es la primera por orden alfabético; las ramas y los tags raros no entran', async () => {
  const hf = fakeHub();
  hf.push('step2000', 'a1');
  hf.push('step1000', 'b1');
  const { src, errors } = connect(hf);
  hf.override = (path) => {
    if (!path.endsWith('/refs')) return null;
    return {
      status: 200,
      body: {
        branches: [
          { name: 'step2000', targetCommit: sha('a1') },
          { name: 'step1000', targetCommit: sha('b1') },
          { name: 'rara\nrama', targetCommit: sha('a1') },
          { name: 'sin-sha', targetCommit: 'xyz' },
          { name: 42, targetCommit: sha('a1') },
        ],
        tags: [
          { name: 'ok', targetCommit: sha('a1') },
          { name: 'mal\u0007', targetCommit: sha('a1') },
          { name: 'corto', targetCommit: 'abc' },
        ],
      },
    };
  };
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.equal(src.data.repo.defaultBranch, 'step1000');
  assert.deepEqual([...src.data.branches.keys()].sort(), ['step1000', 'step2000']);
  assert.deepEqual([...src.data.tags.entries()].map(([k, v]) => [k, [...v]]), [[sha('a1'), ['ok']]]);
});

test('la primera rama cambia a main cuando aparece después del primer sondeo', async () => {
  const hf = fakeHub();
  const { src } = connect(hf);
  let branches = [{ name: 'alpha', targetCommit: sha('a1') }];
  src.api = async () => ({ data: { branches, tags: [] } });
  src.applyBranchList = async () => {};
  await src.syncRefs([], true);
  assert.equal(src.data.repo.defaultBranch, 'alpha');
  // sin main, una rama nueva que va antes por orden alfabético no cambia la que ya estaba
  branches = [{ name: 'aaa', targetCommit: sha('c1') }, ...branches];
  await src.syncRefs([], true);
  assert.equal(src.data.repo.defaultBranch, 'alpha');
  branches = [...branches, { name: 'main', targetCommit: sha('b1') }];
  await src.syncRefs([], true);
  assert.equal(src.data.repo.defaultBranch, 'main');
});

test('con «Mostrar tags» apagado no se guardan tags; el resto de lo que el Hub no da no se ofrece ni se consulta', async () => {
  const hf = repo();
  hf.tags = [['v1', 'm1']];
  const { src } = connect(hf, { marks: false });
  await src.cycle();
  assert.equal(src.data.tags.size, 0);
  for (const k of ['files', 'commitDiff', 'prDetail', 'commitsByPath', 'fileLog', 'fileBlame', 'codeOwners', 'syncForks', 'syncCodeFrequency', 'syncCommitYear', 'syncHistory', 'syncWanted', 'syncParents', 'syncSubs', 'syncDeployStatuses', 'syncScorecard', 'syncDependabot', 'syncCodeScanning', 'syncSecrets', 'syncFirstCommits', 'syncPrReviews'])
    assert.equal(src[k], null, `${k}: la app ve que no está`);
  assert.equal(src.canEdit(), false);
  assert.equal(src.givesReviews(), false);
  assert.equal(src.diffCheap(), false);
  const before = hf.calls.length;
  src.lastPoll.branches = 0;
  await src.cycle();
  assert.deepEqual(hf.calls.slice(before), [`${API}/refs`], 'un ciclo sin cambios es una sola consulta');
});

test('la cuota del Hub (cabecera RateLimit): con pocas consultas en la ventana deja de cargar historia y sigue al renovarse', async () => {
  const hf = fakeHub();
  hf.push('main', 'm1');
  for (let i = 0; i < 20; i++) hf.push(`step${String(i).padStart(2, '0')}`, `s${i}`, 'm1');
  hf.quota = 156; // el modelo, refs y 6 ramas la dejan en 149: por debajo de la reserva (150)
  const { src, errors } = connect(hf);
  const loads = () => hf.calls.filter((p) => p.includes('/commits/')).length;
  await src.cycle();
  assert.deepEqual(errors, []);
  const first = loads();
  assert.ok(first >= 1 && first <= 6, `carga como mucho 6 ramas por ciclo (${first})`);
  assert.ok(hf.quota < 150, `quedan ${hf.quota}`);
  assert.ok(src.data.pending > 0, 'quedan ramas esperando');
  assert.equal(src.more, false, 'sin margen en la ventana no sigue enseguida');
  assert.ok(src.nextAt - Date.now() > 55000, 'el próximo ciclo, en un minuto');
  await src.cycle();
  assert.equal(loads(), first, 'con la ventana por debajo de la reserva no pide historia (solo refs)');
  hf.quota = 500; // la ventana se renovó
  await src.cycle();
  assert.ok(loads() > first, 'con la ventana renovada vuelve a cargar');
  assert.ok(src.data.branches.size > 1);
});

test('un repo sin ningún commit se dice vacío y se mira de nuevo con calma, sin contarlo como fallo', async () => {
  const { src, errors, GB } = connect(fakeHub());
  await src.cycle();
  assert.equal(errors[0]?.error?.kind, 'empty');
  assert.equal(GB.U.statusKey(src.status), 'status.errorEmpty');
  assert.ok(src.running && src.failures === 0 && src.status.nextAt - Date.now() >= 55000 && src.status.nextAt - Date.now() <= 60000, `reintenta en ${src.status.nextAt - Date.now()} ms`);
});

test('con el token de Hugging Face se lee un repo privado: va como Bearer en cada consulta y nunca se usa el de GitHub (ítem 235)', async () => {
  const hf = repo();
  hf.token = 'hf_lee';
  hf.cap = 2;
  const { src, updates, errors } = connect(hf, { token: '  hf_lee\n' });
  await src.cycle();
  assert.equal(errors.length, 0);
  assert.ok(updates.length);
  assert.deepEqual([...src.data.branches.keys()].sort(), ['feature', 'main']);
  assert.ok(hf.calls.some((c) => c.includes('p=1')), 'también en la página siguiente de Link');
  assert.ok(hf.init.length >= 3);
  assert.ok(hf.init.every((o) => o.headers.Authorization === 'Bearer hf_lee' && o.credentials === 'omit'));
  assert.equal(src.token, '', 'el de GitHub queda vacío: prendería lo que solo da GitHub');
});

test('un token de Hugging Face rechazado lo dice; sin token, el 401 sigue siendo «no se encontró» (ítem 235)', async () => {
  for (const [token, key] of [['hf_vencido', 'err.authHf'], ['', 'err.notFoundHf']]) {
    const hf = repo();
    hf.token = 'hf_lee';
    const { src, errors } = connect(hf, { token });
    await src.cycle();
    assert.equal(errors.at(-1)?.message?.key, key);
  }
});

test('un token que no cabe en una cabecera no se manda: se dice que no es válido, sin consultar (ítem 235)', async () => {
  for (const token of ['hf_ñandú', 'hf_a\nb', 'hf a']) {
    const hf = repo();
    hf.token = 'hf_lee';
    const { src, errors } = connect(hf, { token });
    await src.cycle();
    assert.equal(errors.at(-1)?.message?.key, 'err.authHf', JSON.stringify(token));
    assert.equal(hf.calls.length, 0);
  }
});

test('un repo de acceso restringido con un token sin acceso no culpa al token: dice que hace falta uno que lo vea (ítem 235)', async () => {
  for (const status of [401, 403]) {
    const hf = repo();
    hf.token = 'hf_lee';
    hf.override = () => ({ status, body: { error: 'Access to model ana/modelo is restricted.' }, headers: { 'X-Error-Code': 'GatedRepo' } });
    const { src, errors } = connect(hf, { token: 'hf_lee' });
    await src.cycle();
    assert.equal(errors.at(-1)?.message?.key, 'err.notFoundHf', String(status));
  }
});

test('ninguna ruta, por rara que venga, lleva el token a otro servidor (ítem 235)', async () => {
  const hf = repo();
  hf.token = 'hf_lee';
  const { src } = connect(hf, { token: 'hf_lee' });
  await assert.rejects(src.api('@evil.example/api/models/ana/modelo'));
  await assert.rejects(src.api('.evil.example/api/'));
  assert.equal(hf.calls.length, 0);
});
