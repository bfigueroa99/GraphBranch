#!/usr/bin/env node
/* Pruebas de la fuente de un Bitbucket Data Center o Server propio (js/sources/bitbucket-server.js) contra una API REST 1.0 simulada.

     node --test                              todas las pruebas (archivos *.test.mjs)
     node tools/bitbucket-server.test.mjs     solo estas

   La API falsa sirve el repo ANA/api en https://bb.example.com: ramas con `isLastPage`/`nextPageStart`, el listado de
   commits (`until`/`since`), PRs, `files` y el diff en JSON. Ninguna consulta puede salir a otro host ni llevar credenciales. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const code = (file) => readFileSync(join(root, 'js', file), 'utf8');
const OWN = 'https://bb.example.com';
const API = `${OWN}/rest/api/1.0`;
const REPO = '/projects/ANA/repos/api';
const WEB = `${OWN}/projects/ANA/repos/api`;

function load(fetch) {
  const ctx = vm.createContext({
    console: { ...console, warn() {} },
    setTimeout,
    clearTimeout,
    URL,
    AbortController,
    TextEncoder,
    TextDecoder,
    fetch,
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
  vm.runInContext(code('sources/bitbucket-server.js'), ctx, { filename: 'sources/bitbucket-server.js' });
  return ctx.GB;
}

function fakeServer() {
  const bb = { commits: new Map(), branches: new Map(), pulls: [], override: null, calls: [], headers: [], status: 200 };
  let n = 0;
  bb.commit = (id, ...parents) => {
    bb.commits.set(id, {
      id,
      displayId: id.slice(0, 7),
      message: `commit ${id}\n`,
      parents: parents.map((p) => ({ id: p })),
      authorTimestamp: Date.UTC(2026, 0, 1) + ++n * 60000,
      author: { name: 'ana', displayName: 'Ana Pérez', slug: 'ana', emailAddress: 'ana@example.com' },
    });
  };
  bb.push = (branch, id, ...parents) => {
    bb.commit(id, ...parents);
    bb.branches.set(branch, id);
  };
  const reach = (id) => {
    const out = new Set();
    const stack = [id];
    while (stack.length) {
      const s = stack.pop();
      if (!s || out.has(s) || !bb.commits.has(s)) continue;
      out.add(s);
      stack.push(...bb.commits.get(s).parents.map((p) => p.id));
    }
    return out;
  };
  const paged = (all, q) => {
    const limit = Math.min(Number(q.get('limit') || 25), 100);
    const start = Number(q.get('start') || 0);
    const values = all.slice(start, start + limit);
    const last = start + limit >= all.length;
    return { body: { size: values.length, limit, isLastPage: last, start, values, ...(last ? {} : { nextPageStart: start + limit }) } };
  };
  bb.pull = (id, from, to, more = {}) => {
    bb.pulls.push({
      id,
      title: `PR ${id}`,
      state: 'OPEN',
      draft: false,
      createdDate: Date.now(),
      fromRef: { displayId: from, repository: { slug: 'api', project: { key: 'ANA' } } },
      toRef: { displayId: to, repository: { slug: 'api', project: { key: 'ANA' } } },
      author: { user: { name: 'ana', slug: 'ana', displayName: 'Ana Pérez' } },
      links: { self: [{ href: `${WEB}/pull-requests/${id}` }] },
      ...more,
    });
  };
  const missing = { status: 404, body: { errors: [{ message: 'no existe' }] } };
  function route(path) {
    const u = new URL(API + path);
    const p = u.pathname.replace('/rest/api/1.0', '');
    const q = u.searchParams;
    if (p === REPO) return { body: { slug: 'api', name: 'api', project: { key: 'ANA' }, public: true, description: 'un repo' } };
    if (p === REPO + '/default-branch') return { body: { displayId: 'main', id: 'refs/heads/main' } };
    if (p === REPO + '/tags') return { body: { values: bb.tags || [] } };
    if (p === REPO + '/branches') {
      const all = [...bb.branches]
        .map(([displayId, latestCommit]) => ({ id: `refs/heads/${displayId}`, displayId, latestCommit }))
        .sort((a, b) => bb.commits.get(b.latestCommit).authorTimestamp - bb.commits.get(a.latestCommit).authorTimestamp);
      return paged(all, q);
    }
    if (p === REPO + '/commits') {
      const head = q.get('until');
      const since = q.get('since');
      if (!bb.commits.has(head) || (since && !bb.commits.has(since))) return missing;
      const skip = since ? reach(since) : new Set();
      const list = [...reach(head)].filter((s) => !skip.has(s)).map((s) => bb.commits.get(s)).sort((a, b) => b.authorTimestamp - a.authorTimestamp);
      return paged(list, q);
    }
    if (p === REPO + '/pull-requests') return paged(bb.pulls.filter((x) => q.get('state') !== 'OPEN' || x.state === 'OPEN'), q);
    const one = p.match(/\/pull-requests\/(\d+)$/);
    if (one) {
      const pr = bb.pulls.find((x) => x.id === Number(one[1]));
      return pr ? { body: pr } : missing;
    }
    if (p === REPO + '/files') return paged(['README.md', 'src/app.js'], q);
    if (/\/commits\/[^/]+\/diff$/.test(p)) {
      return {
        body: {
          diffs: [
            {
              source: { toString: 'src/app.js' },
              destination: { toString: 'src/app.js' },
              hunks: [{ sourceLine: 1, sourceSpan: 2, destinationLine: 1, destinationSpan: 2, segments: [{ type: 'CONTEXT', lines: [{ line: 'a' }] }, { type: 'REMOVED', lines: [{ line: 'b' }] }, { type: 'ADDED', lines: [{ line: 'c' }] }] }],
            },
          ],
        },
      };
    }
    return missing;
  }
  bb.fetch = async (url, opts = {}) => {
    assert.ok(url.startsWith(API + '/'), `consulta fuera del servidor propio: ${url}`);
    // sin bb.token, ninguna consulta lleva credenciales; con él, solo ese token. bb.private: el servidor no deja leer sin él (401)
    assert.equal(opts.headers?.Authorization, bb.token ? `Bearer ${bb.token}` : undefined, 'credenciales de más o equivocadas');
    bb.headers.push(opts.headers);
    const path = url.slice(API.length);
    bb.calls.push(path);
    const denied = bb.private && opts.headers?.Authorization !== `Bearer ${bb.private}`;
    const { status = 200, body, headers = {} } = denied ? { status: 401, body: {} } : bb.status !== 200 ? { status: bb.status, body: {} } : bb.override?.(path) || route(path);
    const hs = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
    return { status, ok: status >= 200 && status < 300, statusText: '', headers: { get: (k) => hs.get(k.toLowerCase()) || null }, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
  };
  return bb;
}

function connect(bb, opts = {}) {
  const GB = load(bb.fetch);
  const src = new GB.BitbucketServerSource({ owner: 'ANA', name: 'api', webUrl: OWN, ...opts });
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

const acts = (updates) => Array.from(updates.at(-1)?.activities || [], (a) => ({ kind: a.kind, key: a.title?.key, branch: a.branch ?? null }));

function repo() {
  const bb = fakeServer();
  bb.push('main', 'm1');
  bb.push('main', 'm2', 'm1');
  bb.push('main', 'm3', 'm2');
  bb.push('feature', 'f1', 'm3');
  bb.push('feature', 'f2', 'f1');
  return bb;
}

test('endpoints: solo https y sin usuario; la API cuelga de /rest/api/1.0, también bajo una ruta', async () => {
  const { GB } = connect(fakeServer());
  const ep = (u) => JSON.parse(JSON.stringify(GB.BitbucketServerSource.endpoints(u)));
  assert.deepEqual(ep(OWN + '/'), { web: OWN, api: API });
  assert.deepEqual(ep(OWN + '/bitbucket'), { web: `${OWN}/bitbucket`, api: `${OWN}/bitbucket/rest/api/1.0` });
  assert.equal(GB.BitbucketServerSource.endpoints(''), null);
  assert.equal(GB.BitbucketServerSource.endpoints('http://bb.example.com'), null);
  assert.equal(GB.BitbucketServerSource.endpoints('https://ana:clave@bb.example.com'), null);
});

test('parseRepo reconoce las URL del servidor propio y bitbucketdc:CLAVE/repo, solo si hay servidor elegido', async () => {
  const { GB } = connect(fakeServer());
  const plain = (x) => JSON.parse(JSON.stringify(x));
  assert.equal(GB.U.parseRepo('bitbucketdc:ANA/api'), null, 'sin servidor elegido no hay a dónde ir');
  assert.equal(GB.U.parseRepo(`${OWN}/projects/ANA/repos/api/browse`), null);
  GB.U.bitbucketBase = OWN;
  const want = { host: 'bitbucketdc', owner: 'ANA', name: 'api' };
  assert.deepEqual(plain(GB.U.parseRepo('bitbucketdc:ANA/api')), want);
  assert.deepEqual(plain(GB.U.parseRepo(`${OWN}/projects/ANA/repos/api/browse`)), want);
  assert.deepEqual(plain(GB.U.parseRepo(`${OWN}/projects/ANA/repos/api/commits?until=x`)), want);
  assert.deepEqual(plain(GB.U.parseRepo(`${OWN}/scm/ANA/api.git`)), want);
  assert.deepEqual(plain(GB.U.parseRepo(`${OWN}/users/ana/repos/api/browse`)), { host: 'bitbucketdc', owner: '~ana', name: 'api' }, 'un repo personal lleva ~');
  assert.equal(GB.U.parseRepo('bitbucketdc:solo'), null);
  assert.equal(GB.U.parseRepo(`${OWN}/projects/ANA`), null);
  assert.equal(GB.U.parseRepo(`${OWN}/projects/../repos/api`), null);
  assert.equal(GB.U.parseRepo('bitbucketdc:../api'), null);
  assert.equal(GB.U.parseRepo(`${OWN}.evil.net/projects/ANA/repos/api`), null, 'se compara por prefijo exacto');
  assert.deepEqual(plain(GB.U.parseRepo('https://bitbucket.org/atlassian/aui')), { host: 'bitbucket', owner: 'atlassian', name: 'aui' }, 'bitbucket.org sigue igual');
});

test('una dirección que no es https no se usa: ninguna consulta sale', async () => {
  const bb = repo();
  const { src, errors } = connect(bb, { webUrl: 'http://bb.example.com' });
  assert.equal(src.ep.web.includes('example.com'), false);
  await src.cycle().catch(() => {});
  assert.equal(bb.calls.length, 0, 'nada llega al servidor');
  assert.ok(errors.length <= 1);
});

test('carga el repo: solo habla con el servidor propio, sin credenciales, y los enlaces son suyos', async () => {
  const bb = repo();
  bb.pull(5, 'feature', 'main');
  const { src, errors } = connect(bb);
  await src.cycle();
  assert.deepEqual(errors, []);
  const { repo: r, branches, commits, pulls } = src.data;
  assert.equal(src.host, 'bitbucketdc');
  assert.equal(src.givesReviews(), false, 'su actividad no trae revisiones: la salud no parte el tiempo de ciclo');
  assert.equal(r.host, 'bitbucketdc');
  assert.equal(r.url, WEB);
  assert.equal(r.defaultBranch, 'main');
  assert.deepEqual([...branches.keys()].sort(), ['feature', 'main']);
  assert.equal(commits.get('f2').url, `${WEB}/commits/f2`);
  assert.equal(commits.get('f2').author.avatar, null);
  assert.equal(commits.get('f2').parents[0], 'f1');
  assert.equal(pulls.get(5).sameRepo, true);
  assert.equal(pulls.get(5).url, `${WEB}/pull-requests/5`);
  assert.equal(pulls.get(5).user.login, 'ana');
  assert.ok(bb.calls.length > 0);
});

test('un repo renombrado (abierto por su nombre viejo) sigue viendo sus PRs como del mismo repo; los de un fork no', async () => {
  const bb = repo();
  const nuevo = { id: 7, slug: 'api-nuevo', project: { key: 'ANA' } };
  bb.pull(5, 'feature', 'main', { fromRef: { displayId: 'feature', repository: nuevo }, toRef: { displayId: 'main', repository: nuevo } });
  bb.pull(6, 'feature', 'main', {
    fromRef: { displayId: 'feature', repository: { id: 9, slug: 'api', project: { key: '~beto' } } },
    toRef: { displayId: 'main', repository: nuevo },
  });
  const { src, errors } = connect(bb);
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.equal(src.data.pulls.get(5).sameRepo, true, 'el PR del repo renombrado es del mismo repo');
  assert.equal(src.data.pulls.get(6).sameRepo, false, 'el PR desde un fork no');
});

test('un repo personal (~ana) usa /users/ana/repos para sus enlaces', async () => {
  const { src } = connect(repo(), { owner: '~ana' });
  assert.equal(src.data.repo.url, `${OWN}/users/ana/repos/api`);
  assert.equal(src.base, '/projects/~ana/repos/api');
});

test('en vivo: push, rama nueva, PR abierto y fusionado, force-push y rama borrada', async () => {
  const bb = repo();
  const { src, updates, errors } = connect(bb);
  await src.cycle();

  bb.push('main', 'm4', 'm3');
  bb.push('fix/x', 'x1', 'm4');
  bb.pull(6, 'fix/x', 'main', { draft: true });
  src.lastPoll.pulls = 0;
  await src.cycle();
  assert.deepEqual(errors, []);
  const live = acts(updates);
  assert.deepEqual(live.find((a) => a.kind === 'push'), { kind: 'push', key: 'act.pushNew', branch: 'main' });
  assert.equal(live.find((a) => a.kind === 'branch-create')?.branch, 'fix/x');
  assert.equal(live.find((a) => a.kind === 'pr-open')?.key, 'act.prOpenedDraft');
  assert.equal(src.data.pulls.get(6).draft, true);

  bb.pulls.find((x) => x.id === 6).state = 'MERGED';
  bb.push('main', 'm5', 'm4', 'x1');
  bb.push('feature', 'f9', 'm4'); // reescribe feature desde m4: f1 y f2 se pierden
  src.lastPoll.pulls = 0;
  await src.cycle();
  const later = acts(updates);
  assert.equal(later.find((a) => a.kind === 'pr-merge')?.key, 'act.prMergedInto');
  assert.equal(later.find((a) => a.kind === 'merge')?.branch, 'main');
  assert.deepEqual(later.find((a) => a.kind === 'force'), { kind: 'force', key: 'act.force', branch: 'feature' });

  bb.branches.delete('fix/x');
  await src.cycle();
  assert.ok(acts(updates).some((a) => a.branch === 'fix/x' && a.kind.startsWith('branch-delete')), JSON.stringify(acts(updates)));
  assert.equal(src.data.branches.has('fix/x'), false);
  assert.deepEqual(errors, []);
  const urls = Array.from(updates.at(-1).activities, (a) => a.url).filter(Boolean);
  assert.ok(urls.every((u) => u.startsWith(OWN + '/')), 'todos los enlaces son del servidor propio');
});

test('más de 100 ramas: sigue con nextPageStart hasta isLastPage', async () => {
  const bb = fakeServer();
  bb.push('main', 'c0');
  for (let i = 1; i <= 130; i++) bb.push(`r${i}`, `c${i}`, 'c0');
  const { src } = connect(bb);
  await src.cycle();
  assert.equal(src.data.branches.size + src.data.pending, 131);
  assert.ok(bb.calls.filter((c) => c.includes('/branches')).length >= 2, 'pidió la segunda página');
  assert.ok(bb.calls.filter((c) => c.includes('/branches')).some((c) => c.includes('start=100')));
});

test('errores: no se encuentra / sin permiso (401) y 429 llevan los textos del servidor, sin nombrar a Bitbucket Cloud', async () => {
  for (const status of [404, 401, 403]) {
    const bb = repo();
    bb.status = status;
    const c = connect(bb);
    await c.src.cycle();
    assert.equal(c.errors[0].message.key, 'err.notFoundForge', String(status));
  }
  const bb = repo();
  bb.override = (path) => (path.includes('/branches') ? { status: 429, body: {}, headers: { 'Retry-After': '30' } } : null);
  const c = connect(bb);
  await c.src.cycle();
  assert.equal(c.errors[0].message.key, 'err.rateForge');
  const bb2 = repo();
  bb2.override = (path) => (path.includes('/branches') ? { status: 500, body: { errors: [{ message: 'roto' }] } } : null);
  const c2 = connect(bb2);
  await c2.src.cycle();
  assert.equal(c2.errors[0].message.key, 'err.httpForge');
  assert.equal(c2.errors[0].message.params.message, 'roto');
});

test('el árbol de archivos (galaxias) y el diff de un commit salen del servidor propio', async () => {
  const bb = repo();
  const { src } = connect(bb);
  await src.cycle();
  const tree = await src.files({ sha: 'f2' });
  assert.deepEqual([...tree.files.map((f) => f.path)], ['README.md', 'src/app.js']);
  assert.equal(tree.files[1].url, `${WEB}/browse/src/app.js?at=f2`);
  const d = await src.commitDiff('f2');
  assert.equal(d.files.length, 1);
  assert.equal(d.files[0].path, 'src/app.js');
  assert.equal(d.files[0].add, 1);
  assert.equal(d.files[0].del, 1);
});

test('el token de Bitbucket Cloud no sale hacia el servidor propio', async () => {
  const bb = repo();
  const { src } = connect(bb, { token: 'secreto' });
  await src.cycle();
  assert.ok(bb.calls.length > 0);
  assert.ok(bb.headers.every((h) => !JSON.stringify(h).includes('secreto')));
});

test('token de Bitbucket propio: va en cada consulta como Bearer, solo a ese servidor, y abre un repo que sin él no se lee', async () => {
  const bb = repo();
  bb.private = 'tok-dc';
  const anon = connect(bb);
  await anon.src.cycle();
  assert.equal(anon.errors[0].message.key, 'err.notFoundForge', 'sin token: no encontrado, como hasta ahora');
  bb.token = 'tok-dc';
  bb.calls.length = 0;
  const { src, errors } = connect(bb, { serverToken: 'tok-dc', token: 'de-cloud' });
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.deepEqual([...src.data.branches.keys()].sort(), ['feature', 'main']);
  assert.ok(bb.calls.length > 0);
  assert.ok(bb.headers.every((h) => !JSON.stringify(h).includes('de-cloud')), 'el de Bitbucket Cloud no sale');
  assert.equal(src.token, '', 'no va en el campo del token de GitHub');
  await src.files({ sha: 'f2' });
  await src.commitDiff('f2');
});

test('token de Bitbucket propio: 401 es el token y 404 el repo o sus permisos, con sus textos', async () => {
  const bb = repo();
  bb.token = 'viejo';
  bb.private = 'nuevo';
  const c = connect(bb, { serverToken: 'viejo' });
  await c.src.cycle();
  assert.equal(c.errors[0].message.key, 'err.authBbdc');
  assert.equal(c.errors[0].message.params.host, 'bb.example.com');
  const bb2 = repo();
  bb2.token = 'tok';
  bb2.status = 404;
  const c2 = connect(bb2, { serverToken: 'tok' });
  await c2.src.cycle();
  assert.equal(c2.errors[0].message.key, 'err.notFoundBbdc');
});

test('token de Bitbucket propio: se guarda atado a la dirección y otra no lo recibe', async () => {
  const { BitbucketServerSource: S } = load(async () => assert.fail('nada sale'));
  const stored = S.pack('tok', OWN + '/');
  assert.equal(S.unpack(stored, OWN), 'tok');
  assert.equal(S.unpack(stored, 'https://otro.example.com'), '', 'otro host');
  assert.equal(S.unpack(stored, OWN + '/git'), '', 'otra ruta en el mismo host');
  assert.equal(S.unpack(stored, 'http://bb.example.com'), '', 'sin https');
  assert.equal(S.unpack('tok', OWN), '', 'un texto suelto no vale');
  assert.equal(S.unpack('', OWN), '');
  assert.equal(S.pack('', OWN), '');
  assert.equal(S.pack('tok', 'http://bb.example.com'), '', 'sin dirección válida no se guarda');
  // una fuente con dirección no válida no manda el token a ningún lado
  const bb = repo();
  bb.token = 'tok';
  const { src } = connect(bb, { webUrl: 'http://bb.example.com', serverToken: 'tok' });
  assert.equal(src.serverToken, '');
});

test('un repo sin ningún commit se dice vacío y se mira de nuevo con calma, sin contarlo como fallo', async () => {
  const { src, errors, GB } = connect(fakeServer());
  await src.cycle();
  assert.equal(errors[0]?.error?.kind, 'empty');
  assert.equal(GB.U.statusKey(src.status), 'status.errorEmpty');
  assert.ok(src.running && src.failures === 0 && src.status.nextAt - Date.now() >= 55000 && src.status.nextAt - Date.now() <= 60000, `reintenta en ${src.status.nextAt - Date.now()} ms`);
});

test('quién tocó un archivo y el filtro por ruta (ítem 341): los commits que lo cambiaron', async () => {
  const bb = repo();
  const { src } = connect(bb);
  await src.cycle();
  const head = src.data.branches.get('main').sha;
  bb.override = (path) => (path.includes('&path=') ? { body: { values: [bb.commits.get(head)], isLastPage: true } } : null);
  const [c] = await src.fileLog('src/a b.js', head);
  assert.deepEqual([c.sha, c.author, c.message, c.date], [head, 'Ana Pérez', `commit ${head}`, bb.commits.get(head).authorTimestamp]);
  assert.match(bb.calls.at(-1), new RegExp(`/commits\\?until=${head}&path=src%2Fa%20b\\.js&limit=8$`));
  assert.deepEqual([...(await src.commitsByPath('src'))], [head]);
  assert.equal(await src.fileBlame('a.js', head), null);
});

test('por delante y por detrás en un Bitbucket propio (ítem 344): los commits de cada lado', async () => {
  const bb = repo();
  const { src } = connect(bb);
  await src.cycle();
  const [m, f] = ['main', 'feature'].map((n) => src.data.branches.get(n).sha);
  bb.override = (path) => (path.includes(`until=${f}&since=${m}`) ? { body: { values: [{}, {}] } } : path.includes(`until=${m}&since=${f}`) ? { body: { values: [] } } : null);
  assert.deepEqual(JSON.parse(JSON.stringify(await src.aheadBehind('feature'))), { base: 'main', ahead: 2, behind: 0, cap: 100 });
});

test('los tags de un repo de Bitbucket propio (ítem 350): sobre su commit, una consulta por vez, y sin ellos el grafo sigue', async () => {
  const bb = repo();
  bb.tags = [{ displayId: 'v2.0', latesttag: 'objeto', latestCommit: 'm3' }, { displayId: 'v1.0', latestCommit: 'm1' }, { displayId: 'roto' }];
  const { src, errors } = connect(bb);
  await src.cycle();
  const plain = () => JSON.parse(JSON.stringify([...src.data.tags]));
  const asked = () => bb.calls.filter((c) => c.includes('/tags')).length;
  assert.deepEqual(plain(), [['m3', ['v2.0']], ['m1', ['v1.0']]]);
  await src.cycle();
  assert.equal(asked(), 1, 'no vuelve a pedirlos en cada ciclo');
  bb.override = (path) => (path.includes('/tags') ? { status: 403, body: {} } : null);
  src.lastPoll.marks = 0;
  await src.cycle();
  assert.deepEqual([asked(), plain().length, errors.length], [2, 2, 0], 'si falla, quedan los de antes');
  await connect(bb, { marks: false }).src.cycle();
  assert.equal(asked(), 2, 'apagados en Ajustes no se piden');
});
