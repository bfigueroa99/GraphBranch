#!/usr/bin/env node
/* Pruebas de la fuente de Codeberg (js/sources/codeberg.js) contra una API de codeberg.org simulada.

     node --test                      todas las pruebas (archivos *.test.mjs)
     node tools/codeberg.test.mjs     solo estas

   La API falsa sirve el repo ana/api como Forgejo: páginas con `limit` (tope de 50, encabezado Link),
   el listado de commits desde una cabeza, comparaciones `a...b`, PRs y árboles. Un repo privado
   responde 404, y ninguna consulta debe llevar un token salvo la prueba del token propio. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const code = (file) => readFileSync(join(root, 'js', file), 'utf8');
const REPO = '/repos/ana/api';
const WEB = 'https://codeberg.org/ana/api';

function load(cb) {
  const ctx = vm.createContext({
    console: { ...console, warn() {} },
    setTimeout,
    clearTimeout,
    URL,
    AbortController,
    TextEncoder,
    TextDecoder,
    btoa,
    atob,
    fetch: cb.fetch,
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
  vm.runInContext(code('project.js'), ctx, { filename: 'project.js' });
  vm.runInContext(code('sources/github-parse.js'), ctx, { filename: 'sources/github-parse.js' });
  vm.runInContext(code('sources/github.js'), ctx, { filename: 'sources/github.js' });
  vm.runInContext(code('sources/codeberg.js'), ctx, { filename: 'sources/codeberg.js' });
  vm.runInContext(code('health.js'), ctx, { filename: 'health.js' });
  return ctx.GB;
}

function fakeCodeberg(site = 'https://codeberg.org') {
  const web = `${site}/ana/api`;
  const cb = { commits: new Map(), branches: new Map(), pulls: [], override: null, calls: [], auths: [], expectAuth: undefined, private: false };
  let n = 0;
  cb.commit = (sha, ...parents) => {
    const date = new Date(Date.UTC(2026, 0, 1) + ++n * 60000).toISOString();
    cb.commits.set(sha, {
      sha,
      html_url: `${web}/commit/${sha}`,
      parents: parents.map((p) => ({ sha: p })),
      commit: { message: `commit ${sha}\n`, author: { name: 'Ana', date }, committer: { date } },
      author: { login: 'ana', avatar_url: `${site}/avatars/ana` },
    });
  };
  cb.push = (branch, sha, ...parents) => {
    cb.commit(sha, ...parents);
    cb.branches.set(branch, sha);
  };
  const reach = (sha) => {
    const out = new Set();
    const stack = [sha];
    while (stack.length) {
      const s = stack.pop();
      if (!s || out.has(s) || !cb.commits.has(s)) continue;
      out.add(s);
      stack.push(...cb.commits.get(s).parents.map((p) => p.sha));
    }
    return out;
  };
  const resolve = (ref) => (cb.branches.get(ref) || (cb.commits.has(ref) ? ref : null));
  const paged = (all, q) => {
    const limit = Math.min(50, Number(q.get('limit') || 30));
    const page = Number(q.get('page') || 1);
    const headers = { 'X-Total-Count': all.length };
    if (page * limit < all.length) headers.Link = `<${site}/next>; rel="next"`;
    return { body: all.slice((page - 1) * limit, page * limit), headers };
  };
  cb.pull = (number, head, base, more = {}) => {
    const p = {
      number,
      title: `PR ${number}`,
      html_url: `${web}/pulls/${number}`,
      state: 'open',
      merged: false,
      head: { ref: head, repo: { full_name: 'ana/api' } },
      base: { ref: base },
      user: { login: 'ana', full_name: 'Ana', avatar_url: 'https://seccdn.libravatar.org/avatar/x' },
      created_at: new Date().toISOString(),
      ...more,
    };
    cb.pulls.push(p);
    return p;
  };

  function route(path) {
    const u = new URL(`${site}/api/v1` + path);
    const p = u.pathname.replace('/api/v1', '');
    const q = u.searchParams;
    if (p === REPO) return { body: { name: 'api', owner: { login: 'ana' }, default_branch: 'main', html_url: web, private: cb.private, description: 'un repo', open_issues_count: 3, open_pr_counter: 1, stars_count: 9, topics: ['mapas'], forks_count: 2, size: 812 } };
    if (p === REPO + '/branches') {
      const all = [...cb.branches].sort((a, b) => a[0].localeCompare(b[0])).map(([name, sha]) => ({ name, commit: { id: sha }, protected: name === 'main' }));
      return paged(all, q);
    }
    if (p === REPO + '/commits') {
      const head = resolve(q.get('sha'));
      if (!head) return { status: 404, body: { message: 'object does not exist' } };
      const list = [...reach(head)].map((s) => cb.commits.get(s)).sort((a, b) => Date.parse(b.commit.committer.date) - Date.parse(a.commit.committer.date));
      return paged(list, q);
    }
    const cmp = p.match(/\/compare\/(.+)\.\.\.(.+)$/);
    if (cmp) {
      const [from, to] = [resolve(decodeURIComponent(cmp[1])), resolve(decodeURIComponent(cmp[2]))];
      if (!from || !to) return { status: 404, body: { message: 'not found' } };
      const old = reach(from);
      const commits = [...reach(to)].filter((s) => !old.has(s));
      return { body: { total_commits: commits.length, commits: commits.map((s) => cb.commits.get(s)) } };
    }
    const st = p.match(/\/commits\/([^/]+)\/status$/);
    if (st && cb.ci) {
      const state = cb.ci.get(st[1]);
      return { body: { sha: st[1], state: state || 'pending', total_count: state ? 1 : 0, statuses: state ? [{ state }] : null } };
    }
    if (p === REPO + '/pulls') {
      const list = cb.pulls.filter((x) => q.get('state') === 'all' || x.state === q.get('state'));
      return paged(list, q);
    }
    const one = p.match(/\/pulls\/(\d+)$/);
    if (one) {
      const pr = cb.pulls.find((x) => x.number === Number(one[1]));
      return pr ? { body: pr } : { status: 404, body: { message: 'not found' } };
    }
    if (p.startsWith(REPO + '/git/trees/')) {
      return { body: { tree: [{ path: 'src', type: 'tree' }, { path: 'src/app.js', type: 'blob', size: 120 }, { path: 'README.md', type: 'blob', size: 30 }], truncated: false } };
    }
    return { status: 404, body: { message: 'not found' } };
  }

  cb.fetch = async (url, opts = {}) => {
    assert.ok(url.startsWith(`${site}/api/v1/`), `consulta fuera de ${site}: ${url}`);
    assert.equal(opts.headers?.Authorization, cb.expectAuth, 'solo lleva el token que se espera');
    cb.auths.push(opts.headers?.Authorization);
    const path = url.replace(`${site}/api/v1`, '');
    cb.calls.push(path);
    const { status = 200, body, headers = {} } =
      cb.private && !cb.expectAuth && path.startsWith(REPO) ? { status: 404, body: { message: 'not found' } } : cb.override?.(path, opts) || route(path);
    const hs = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
    return { status, ok: status >= 200 && status < 300, statusText: '', headers: { get: (k) => hs.get(k.toLowerCase()) || null }, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
  };
  return cb;
}

function connect(cb, opts = {}) {
  const GB = load(cb);
  const src = new GB.CodebergSource({ owner: 'ana', name: 'api', ...opts });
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

function repo(site) {
  const cb = fakeCodeberg(site);
  cb.push('main', 'm1');
  cb.push('main', 'm2', 'm1');
  cb.push('main', 'm3', 'm2');
  cb.push('feature', 'f1', 'm3');
  cb.push('feature', 'f2', 'f1');
  return cb;
}

test('parseRepo entiende codeberg:dueño/repo y las URL de codeberg.org', async () => {
  const { GB } = connect(fakeCodeberg());
  const plain = (x) => JSON.parse(JSON.stringify(x));
  const want = { host: 'codeberg', owner: 'forgejo', name: 'forgejo' };
  assert.deepEqual(plain(GB.U.parseRepo('codeberg:forgejo/forgejo')), want);
  assert.deepEqual(plain(GB.U.parseRepo('https://codeberg.org/forgejo/forgejo')), want);
  assert.deepEqual(plain(GB.U.parseRepo('https://codeberg.org/forgejo/forgejo/src/branch/main/README.md')), want);
  assert.deepEqual(plain(GB.U.parseRepo('git@codeberg.org:forgejo/forgejo.git')), want);
  assert.equal(GB.U.parseRepo('codeberg:solo'), null);
  assert.equal(GB.U.parseRepo('https://codeberg.org/forgejo'), null);
  assert.deepEqual(plain(GB.U.parseRepo('acme/api')), { owner: 'acme', name: 'api' }, 'GitHub sigue igual');
});

test('carga un repo: ramas, historia y PRs, sin token y solo contra codeberg.org', async () => {
  const cb = repo();
  cb.pull(5, 'feature', 'main', { title: 'WIP: algo' });
  const { src, updates, errors } = connect(cb);
  await src.cycle();
  assert.deepEqual(errors, []);
  const { repo: r, branches, commits, pulls } = src.data;
  assert.equal(r.url, WEB);
  assert.equal(r.host, 'codeberg');
  assert.equal(r.openIssues, 3, 'los issues abiertos salen de la consulta del repo, sin contar los PRs');
  assert.equal(r.stars, 9, 'las estrellas salen de la consulta del repo, sin otra');
  assert.deepEqual(JSON.parse(JSON.stringify(r.topics)), [{ name: 'mapas', url: 'https://codeberg.org/explore/repos?q=mapas&topic=1&sort=moststars' }]);
  assert.equal(r.forks, 2, 'los forks también, sin otra');
  assert.equal(r.sizeKB, 812, 'y el tamaño en disco, en KB como en GitHub');
  assert.equal(src.host, 'codeberg');
  assert.deepEqual([...branches.keys()].sort(), ['feature', 'main']);
  for (const sha of ['m1', 'm2', 'm3', 'f1', 'f2']) assert.ok(commits.has(sha), `falta ${sha}`);
  assert.equal(commits.get('f2').url, `${WEB}/commit/f2`);
  assert.equal(commits.get('f2').author.avatar, 'https://codeberg.org/avatars/ana');
  const pr = pulls.get(5);
  assert.equal(pr.draft, true, 'un título «WIP:» es un borrador');
  assert.equal(pr.sameRepo, true);
  assert.equal(pr.user.avatar, null, 'los avatares de otro sitio no se muestran (el CSP los bloquea)');
  assert.ok(updates.length >= 1);
  assert.ok(cb.calls.every((c) => !/per_page/.test(c)), 'el tamaño de página se pide con limit');
});

test('en vivo: push, rama nueva, PR abierto y fusionado, force-push y rama borrada', async () => {
  const cb = repo();
  const { src, updates, errors } = connect(cb);
  await src.cycle();

  cb.push('main', 'm4', 'm3');
  cb.push('fix/x', 'x1', 'm4');
  cb.pull(6, 'fix/x', 'main');
  src.lastPoll.pulls = 0;
  await src.cycle();
  assert.deepEqual(errors, []);
  const live = acts(updates);
  assert.deepEqual(live.find((a) => a.kind === 'push'), { kind: 'push', key: 'act.pushNew', branch: 'main', url: `${WEB}/commit/m4` });
  assert.deepEqual(live.find((a) => a.kind === 'branch-create'), { kind: 'branch-create', key: 'act.branchCreated', branch: 'fix/x', url: `${WEB}/src/branch/fix/x` });
  assert.equal(live.find((a) => a.kind === 'pr-open')?.key, 'act.prOpened');

  Object.assign(cb.pulls.find((x) => x.number === 6), { state: 'closed', merged: true, merged_by: { login: 'bea', avatar_url: 'https://codeberg.org/avatars/bea' } });
  cb.push('main', 'm5', 'm4', 'x1');
  cb.push('feature', 'f9', 'm4'); // reescribe feature desde m4: f1 y f2 se pierden
  src.lastPoll.pulls = 0;
  await src.cycle();
  const later = acts(updates);
  assert.equal(later.find((a) => a.kind === 'pr-merge')?.key, 'act.prMergedInto');
  assert.equal(Array.from(updates.at(-1).activities).find((a) => a.kind === 'pr-merge').actor.login, 'bea');
  assert.equal(later.find((a) => a.kind === 'merge')?.branch, 'main');
  assert.deepEqual(later.find((a) => a.kind === 'force'), { kind: 'force', key: 'act.force', branch: 'feature', url: `${WEB}/commits/branch/feature` });

  cb.branches.delete('fix/x');
  await src.cycle();
  assert.deepEqual(acts(updates).filter((a) => a.kind.startsWith('branch-delete')).map((a) => a.branch), ['fix/x']);
});

test('un repo que no existe (o es privado) lo dice y no insiste', async () => {
  const cb = repo();
  cb.private = true;
  const { src, errors } = connect(cb);
  await src.cycle();
  assert.equal(errors.length, 1);
  assert.equal(errors[0].message.key, 'err.notFoundCodeberg');
  assert.equal(errors[0].nextAt, null);
  assert.equal(src.running, false);
});

test('si Codeberg pide bajar el ritmo (429), espera lo que dice Retry-After', async () => {
  const cb = repo();
  const { src, errors } = connect(cb);
  cb.override = (path) => (path.includes('/branches') ? { status: 429, body: { message: 'slow down' }, headers: { 'Retry-After': '120' } } : null);
  await src.cycle();
  assert.equal(errors.length, 1);
  assert.equal(errors[0].message.key, 'err.rateCodeberg');
  const wait = errors[0].nextAt - Date.now();
  assert.ok(wait > 115000 && wait < 125000, `espera ${wait} ms`);
});

test('con más de 50 ramas lista todas las páginas', async () => {
  const cb = repo();
  for (let i = 0; i < 70; i++) cb.push(`b${i}`, `s${i}`, 'm3');
  const { src, errors } = connect(cb);
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.equal(src.data.totalBranches, 72);
  assert.ok(cb.calls.filter((c) => c.startsWith(REPO + '/branches')).length >= 2, 'pidió la segunda página');
});

test('archivos: el árbol con el tamaño de cada archivo, para el modo galaxias', async () => {
  const cb = repo();
  const { src } = connect(cb);
  await src.cycle();
  const out = await src.files({ name: 'feature', sha: 'f2', isDefault: false });
  assert.equal(out.kind, 'tree');
  assert.deepEqual(Array.from(out.files, (f) => [f.path, f.size, f.url]), [
    ['src/app.js', 120, `${WEB}/src/commit/f2/src/app.js`],
    ['README.md', 30, `${WEB}/src/commit/f2/README.md`],
  ]);
});

test('los cambios de un commit: el diff en texto de Forgejo, leído archivo por archivo', async () => {
  const cb = repo();
  cb.override = (path) =>
    path === REPO + '/git/commits/f2.diff'
      ? { body: 'diff --git a/src/app.js b/src/app.js\nindex 1..2 100644\n--- a/src/app.js\n+++ b/src/app.js\n@@ -1 +1,2 @@\n-a\n+b\n+c\ndiff --git a/x.bin b/x.bin\nnew file mode 100644\nindex 0..3\nBinary files /dev/null and b/x.bin differ\n' }
      : null;
  const { src } = connect(cb);
  await src.cycle();
  const out = await src.commitDiff('f2');
  assert.deepEqual(
    Array.from(out.files, (f) => [f.path, f.status, f.add, f.del, f.binary, f.url]),
    [
      ['src/app.js', 'modified', 2, 1, false, `${WEB}/src/commit/f2/src/app.js`],
      ['x.bin', 'added', 0, 0, true, `${WEB}/src/commit/f2/x.bin`],
    ],
  );
  await assert.rejects(src.commitDiff('nada'), (err) => err.kind === 'notfound');
});

test('el filtro por autor funciona sobre los datos de esta fuente: deja la rama de quien escribió y quita la de nadie', async () => {
  const cb = repo();
  cb.pull(5, 'feature', 'main');
  const { src } = connect(cb);
  await src.cycle();
  const ctx = vm.createContext({ window: { GB: {} } });
  vm.runInContext(code('search.js'), ctx, { filename: 'search.js' });
  const S = ctx.window.GB.search;
  const a = src.data.commits.get('f2').author;
  const who = a.login || a.name;
  const mine = S.byAuthor(src.data, who);
  assert.ok(mine.data.branches.has('feature'), `la rama de ${who} se va`);
  assert.ok(mine.data.branches.has('main'), 'la rama por defecto siempre queda');
  const nobody = S.byAuthor(src.data, 'nadie-escribio-esto');
  assert.deepEqual([...nobody.data.branches.keys()], ['main']);
  assert.equal(nobody.shown, 1);
  assert.equal(nobody.total, 2);
});

/* ---------- un Forgejo o Gitea propio (?forge=, --forge-url=) ---------- */

const OWN = 'https://forge.example.com';
const OWN_WEB = `${OWN}/ana/api`;

test('endpoints: codeberg.org por omisión, un servidor propio solo con https y sin usuario', async () => {
  const { GB } = connect(fakeCodeberg());
  const ep = (u) => JSON.parse(JSON.stringify(GB.CodebergSource.endpoints(u)));
  assert.deepEqual(ep(''), { web: 'https://codeberg.org', api: 'https://codeberg.org/api/v1' });
  assert.deepEqual(ep(OWN + '/'), { web: OWN, api: `${OWN}/api/v1` });
  assert.deepEqual(ep(OWN + '/git'), { web: `${OWN}/git`, api: `${OWN}/git/api/v1` }, 'también si cuelga de una ruta');
  assert.equal(GB.CodebergSource.endpoints('http://forge.example.com'), null);
  assert.equal(GB.CodebergSource.endpoints('https://ana:clave@forge.example.com'), null);
  assert.equal(GB.CodebergSource.endpoints('no es una url'), null);
});

test('parseRepo reconoce la URL del servidor propio y forgejo:dueño/repo, solo si hay servidor elegido', async () => {
  const { GB } = connect(fakeCodeberg(OWN));
  const plain = (x) => JSON.parse(JSON.stringify(x));
  assert.equal(GB.U.parseRepo('forgejo:ana/api'), null, 'sin servidor elegido no hay a dónde ir');
  assert.equal(GB.U.parseRepo(`${OWN}/ana/api`), null);
  GB.U.forgeBase = OWN;
  const want = { host: 'forgejo', owner: 'ana', name: 'api' };
  assert.deepEqual(plain(GB.U.parseRepo('forgejo:ana/api')), want);
  assert.deepEqual(plain(GB.U.parseRepo(`${OWN}/ana/api`)), want);
  assert.deepEqual(plain(GB.U.parseRepo(`${OWN}/ana/api/src/branch/main/README.md`)), want);
  assert.deepEqual(plain(GB.U.parseRepo(`${OWN}/ana/api.git`)), want);
  assert.deepEqual(plain(GB.U.parseRepo('git@forge.example.com:ana/api.git')), want);
  assert.equal(GB.U.parseRepo('forgejo:solo'), null);
  assert.equal(GB.U.parseRepo(`${OWN}/ana`), null);
  assert.equal(GB.U.parseRepo(`${OWN}.evil.net/ana/api`), null, 'se compara por prefijo exacto, no por subcadena');
  assert.deepEqual(plain(GB.U.parseRepo('https://codeberg.org/ana/api')), { host: 'codeberg', owner: 'ana', name: 'api' }, 'codeberg.org sigue igual');
});

test('carga un repo del servidor propio: solo habla con ese host, sin token, y sus avatares quedan fuera sin permiso de CSP', async () => {
  const cb = repo2();
  cb.pull(5, 'feature', 'main');
  const { src, errors } = connect(cb, { webUrl: OWN });
  await src.cycle();
  assert.deepEqual(errors, []);
  const { repo: r, branches, commits, pulls } = src.data;
  assert.equal(src.host, 'forgejo');
  assert.equal(r.host, 'forgejo');
  assert.equal(r.url, OWN_WEB);
  assert.deepEqual([...branches.keys()].sort(), ['feature', 'main']);
  assert.equal(commits.get('f2').url, `${OWN_WEB}/commit/f2`);
  assert.equal(commits.get('f2').author.avatar, null, 'en la web el CSP no deja imágenes de ese host');
  assert.equal(pulls.get(5).user.avatar, null);
  assert.ok(cb.calls.length > 0);
});

test('con avatars (escritorio, host en img-src) muestra solo los del servidor propio', async () => {
  const cb = repo2();
  cb.pull(5, 'feature', 'main');
  const { src } = connect(cb, { webUrl: OWN, avatars: true });
  await src.cycle();
  assert.equal(src.data.commits.get('f2').author.avatar, `${OWN}/avatars/ana`);
  assert.equal(src.data.pulls.get(5).user.avatar, null, 'el de Libravatar es de otro sitio');
});

test('una dirección que no es https no se usa: queda codeberg.org', async () => {
  const { src } = connect(fakeCodeberg(), { webUrl: 'http://forge.example.com' });
  assert.equal(src.host, 'codeberg');
  assert.equal(src.data.repo.url, WEB);
});

test('el servidor propio no puede cambiar de dirección los enlaces con su html_url', async () => {
  const cb = repo2();
  cb.override = (path) => (path === REPO ? { body: { name: 'api', owner: { login: 'ana' }, default_branch: 'main', html_url: 'https://evil.example.net/ana/api' } } : null);
  const { src } = connect(cb, { webUrl: OWN });
  await src.cycle();
  assert.equal(src.data.repo.url, OWN_WEB);
});

test('los errores del servidor propio llevan sus textos y no nombran a Codeberg', async () => {
  const cb = repo2();
  cb.private = true;
  let c = connect(cb, { webUrl: OWN });
  await c.src.cycle();
  assert.equal(c.errors[0].message.key, 'err.notFoundForge');

  const cb2 = repo2();
  cb2.override = (path) => (path.includes('/branches') ? { status: 429, body: {}, headers: { 'Retry-After': '30' } } : null);
  c = connect(cb2, { webUrl: OWN });
  await c.src.cycle();
  assert.equal(c.errors[0].message.key, 'err.rateForge');

  const cb3 = repo2();
  cb3.override = (path) => (path.includes('/branches') ? { status: 500, body: { message: 'boom' } } : null);
  c = connect(cb3, { webUrl: OWN });
  await c.src.cycle();
  assert.equal(c.errors[0].message.key, 'err.httpForge');
  assert.equal(c.src.term('status.connecting'), 'status.connectingForge');
  assert.equal(c.src.term('err.network'), 'err.networkForge');
  assert.equal(c.src.term('err.timeout'), 'err.timeoutForge');
});

test('el servidor propio recibe solo su token, atado a su dirección; el de Codeberg nunca sale hacia él', async () => {
  const cb = repo2();
  cb.expectAuth = 'token mio-0123';
  const { src } = connect(cb, { webUrl: OWN, token: 'de-codeberg', serverToken: 'mio-0123' });
  await src.cycle();
  assert.ok(cb.auths.length > 0);
  assert.ok(cb.auths.every((a) => a === 'token mio-0123'), `salió ${JSON.stringify(cb.auths)}`);
  // sin token propio no se manda nada, aunque haya uno de Codeberg
  const cb2 = repo2();
  const c2 = connect(cb2, { webUrl: OWN, token: 'de-codeberg' });
  await c2.src.cycle();
  assert.ok(cb2.auths.every((a) => !a), `salió ${JSON.stringify(cb2.auths)}`);
  // y el token propio no sale hacia codeberg.org
  const cb3 = fakeCodeberg();
  cb3.push('main', 'm1');
  const c3 = connect(cb3, { serverToken: 'mio-0123' });
  await c3.src.cycle();
  assert.ok(cb3.auths.every((a) => !a), `salió ${JSON.stringify(cb3.auths)}`);
  // una dirección que no vale no usa el token propio
  const c4 = connect(fakeCodeberg(), { webUrl: 'http://forge.example.com', serverToken: 'mio-0123' });
  assert.equal(c4.src.codebergToken, '');
});

test('pack y unpack atan el token a la dirección del servidor', async () => {
  const { GB } = connect(fakeCodeberg());
  const { pack, unpack } = GB.CodebergSource;
  assert.equal(pack('', OWN), '');
  assert.equal(pack('t', ''), '', 'sin servidor elegido no hay a qué atarlo');
  assert.equal(pack('t', 'http://forge.example.com'), '');
  const stored = pack('t-1', OWN + '/');
  assert.equal(unpack(stored, OWN), 't-1');
  assert.equal(unpack(stored, 'https://otro.example.com'), '', 'otro servidor no lo ve');
  assert.equal(unpack(stored, ''), '');
  assert.equal(unpack('t-1', OWN), '', 'un texto suelto no vale');
  assert.equal(unpack(null, OWN), '');
});

test('con token propio, un 401 es el token y un 404 es el repo o sus permisos', async () => {
  const cb = repo2();
  cb.expectAuth = 'token mio-0123';
  cb.override = () => ({ status: 401, body: { message: 'bad' } });
  let c = connect(cb, { webUrl: OWN, serverToken: 'mio-0123' });
  await c.src.cycle();
  assert.equal(c.errors[0].message.key, 'err.authBbdc');
  assert.equal(c.errors[0].message.params.host, 'forge.example.com');
  const cb2 = repo2();
  cb2.private = true;
  cb2.expectAuth = 'token mio-0123';
  cb2.override = () => ({ status: 404, body: { message: 'not found' } });
  c = connect(cb2, { webUrl: OWN, serverToken: 'mio-0123' });
  await c.src.cycle();
  assert.equal(c.errors[0].message.key, 'err.notFoundBbdc');
});

function repo2() {
  const cb = fakeCodeberg(OWN);
  cb.push('main', 'm1');
  cb.push('main', 'm2', 'm1');
  cb.push('main', 'm3', 'm2');
  cb.push('feature', 'f1', 'm3');
  cb.push('feature', 'f2', 'f1');
  return cb;
}

test('el token de Codeberg va en cada consulta a codeberg.org (y un repo privado se abre con él), nunca a un servidor propio', async () => {
  const cb = repo();
  cb.private = true;
  const sinToken = connect(cb);
  await sinToken.src.cycle();
  assert.equal(sinToken.errors.length, 1, 'privado sin token: responde 404');
  assert.ok(cb.auths.every((a) => a === undefined));

  const con = repo();
  con.private = true;
  con.expectAuth = 'token cb-secreto';
  const { src, errors } = connect(con, { token: 'cb-secreto' });
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.ok(src.data.commits.has('f2'));
  assert.ok(con.calls.length > 2);
  assert.ok(con.auths.every((a) => a === 'token cb-secreto'), 'todas las consultas llevan el token');
  assert.equal(src.token, '', 'no se mezcla con el de GitHub');
  await src.diff?.('m2').catch(() => {}); // el diff crudo también lleva la cabecera (assert en fetch)

  const own = repo2();
  const o = connect(own, { token: 'cb-secreto', webUrl: OWN });
  await o.src.cycle();
  assert.deepEqual(o.errors, []);
  assert.ok(own.calls.length > 0);
  assert.ok(own.auths.every((a) => a === undefined), 'un Forgejo propio no recibe el token de Codeberg');
});

/* ---------- editar un archivo (js/editor.js) ---------- */

test('editar: lee el archivo de la rama y escribe con el token de Codeberg (PUT con su sha, POST si es nuevo); un Forgejo propio no', async () => {
  const cb = repo();
  cb.expectAuth = 'token cb-w';
  const sent = [];
  cb.override = (path, opts) => {
    if (path === `${REPO}/contents/src/app.js?ref=feature`) return { body: { type: 'file', encoding: 'base64', size: 13, content: Buffer.from('const a = 1;\n').toString('base64'), sha: 'blob1' } };
    if (opts.method === 'PUT' || opts.method === 'POST') {
      sent.push({ path, method: opts.method, body: JSON.parse(opts.body) });
      return { status: opts.method === 'POST' ? 201 : 200, body: { content: { sha: 'blob2' }, commit: { sha: 'c2', html_url: 'https://codeberg.org/ana/api/commit/c2' } } };
    }
    return null;
  };
  const { src } = connect(cb, { token: 'cb-w' });
  assert.equal(src.canEdit(), true);
  assert.equal(src.givesReviews(), false, 'su actividad no trae revisiones: la salud no parte el tiempo de ciclo');
  assert.equal(src.canWrite(), null);
  const f = await src.readFile({ path: 'src/app.js', ref: 'feature' });
  assert.deepEqual([f.text, f.sha], ['const a = 1;\n', 'blob1']);
  assert.equal((await src.readFile({ path: 'otro.txt', ref: 'feature' })).missing, true);
  const out = await src.writeFile({ path: 'src/app.js', branch: 'feature', text: 'const a = 2;\n', message: 'Actualiza src/app.js', sha: 'blob1' });
  assert.deepEqual({ ...out }, { sha: 'c2', url: 'https://codeberg.org/ana/api/commit/c2', blob: 'blob2' });
  await src.writeFile({ path: 'nuevo.md', branch: 'feature', text: '#\n', message: 'Crea nuevo.md' });
  assert.deepEqual(
    sent.map((x) => [x.method, x.path, x.body.branch, Buffer.from(x.body.content, 'base64').toString(), x.body.message, x.body.sha ?? null]),
    [
      ['PUT', `${REPO}/contents/src/app.js`, 'feature', 'const a = 2;\n', 'Actualiza src/app.js', 'blob1'],
      ['POST', `${REPO}/contents/nuevo.md`, 'feature', '#\n', 'Crea nuevo.md', null],
    ],
  );
  const own = connect(fakeCodeberg('https://git.miempresa.com'), { webUrl: 'https://git.miempresa.com' }).src;
  assert.equal(own.canWrite(), 'editor.noWrite', 'un Forgejo propio no recibe token: no se escribe');
  await assert.rejects(own.writeFile({ path: 'a', branch: 'main', text: '', message: 'm' }), (err) => err.editKind === 'noWrite');
});

test('la url de un PR que no cuelga del servidor se descarta: no llega a la actividad ni a las exportaciones', async () => {
  const cb = repo();
  cb.pull(5, 'feature', 'main', { html_url: 'javascript:alert(1)' });
  cb.pull(6, 'fix', 'main', { html_url: 'https://evil.example.net/ana/api/pulls/6' });
  const { src } = connect(cb);
  await src.cycle();
  assert.equal(src.data.pulls.get(5).url, `${WEB}/pulls/5`);
  assert.equal(src.data.pulls.get(6).url, `${WEB}/pulls/6`);
});

test('mapPull: un repo renombrado sigue marcando sus PRs de la misma repo', () => {
  const { src } = connect(fakeCodeberg());
  const pr = (head) => ({ number: 1, title: 't', head: { ref: 'f', repo: head }, base: { ref: 'main', repo: { full_name: 'Nuevo/Nombre' } }, user: { login: 'ana' }, created_at: '2026-10-01T00:00:00Z' });
  assert.equal(src.mapPull(pr({ full_name: 'nuevo/nombre' })).sameRepo, true);
  assert.equal(src.mapPull(pr({ full_name: 'ana/nombre' })).sameRepo, false);
});

test('mapPull: a quiénes se les pidió revisión y quiénes están asignados, para el filtro por persona del Launchpad', () => {
  const { src } = connect(fakeCodeberg());
  const p = src.mapPull({ number: 1, title: 't', head: { ref: 'f' }, base: { ref: 'main' }, user: { login: 'ana' }, created_at: '2026-10-01T00:00:00Z', requested_reviewers: [{ login: 'beto' }, null], assignees: [{ login: 'carla' }, { login: '' }] });
  assert.deepEqual([...p.requested], ['beto']);
  assert.deepEqual([...p.assignees], ['carla']);
  const none = src.mapPull({ number: 2, title: 't', head: { ref: 'f' }, base: { ref: 'main' }, user: { login: 'ana' }, requested_reviewers: null });
  assert.deepEqual([...none.requested, ...none.assignees], [], 'sin listas, vacías');
});

test('un servidor propio con un tope menor que 50: el total sale de X-Total-Count y la lista recortada no dice «sin PR abierto»', async () => {
  const cb = repo();
  for (let i = 1; i <= 40; i++) cb.pull(i, `r${i}`, 'main');
  const todos = cb.pulls.map((p) => p);
  cb.override = (path) => {
    if (!path.startsWith(REPO + '/pulls?')) return null;
    return { body: todos.slice(0, 30), headers: { 'X-Total-Count': 40, Link: `<${WEB}/next>; rel="next"` } }; // MAX_RESPONSE_ITEMS = 30
  };
  const { src, errors } = connect(cb);
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.equal(src.data.pulls.size, 30);
  assert.equal(src.data.totalPulls, 40, 'el total es el del servidor, no lo que llegó');
  const GB = globalThis.GB;
  if (GB?.textview?.pullsComplete) assert.equal(GB.textview.pullsComplete(src.data), false);
});

test('sin X-Total-Count el total sigue siendo lo que llegó', async () => {
  const cb = repo();
  cb.pull(5, 'feature', 'main');
  cb.override = (path) => (path.startsWith(REPO + '/pulls?') ? { body: cb.pulls } : null);
  const { src } = connect(cb);
  await src.cycle();
  assert.equal(src.data.totalPulls, 1);
});

test('el CI de las ramas (ítem 233): el estado combinado de la punta de cada una, una consulta por rama que se movió', async () => {
  const cb = repo();
  const estados = { ok: 'success', mal: 'failure', error: 'error', aviso: 'warning', corre: 'pending', nada: 'skipped' };
  cb.ci = new Map([['m3', 'success'], ['f2', 'failure']]);
  for (const [name, state] of Object.entries(estados)) {
    cb.push(name, `c-${name}`, 'm3');
    cb.ci.set(`c-${name}`, state);
  }
  cb.pull(1, 'feature', 'main');
  const { src, updates } = connect(cb);
  const pedidas = () => cb.calls.filter((c) => /\/status$/.test(c));
  await src.cycle();
  assert.equal(src.data.ci.get('main'), 'success');
  assert.equal(src.data.ci.get('feature'), 'failure');
  assert.equal(pedidas().length, 3, 'la de por defecto, la del PR y una del resto');
  for (let i = 0; i < 8; i++) await src.cycle();
  assert.deepEqual(Object.keys(estados).map((n) => src.data.ci.get(n) ?? null), ['success', 'failure', 'failure', 'failure', 'pending', null]);
  assert.equal(pedidas().length, 8, 'las quietas y la que sigue en curso no se preguntan en cada ciclo');

  // la que estaba en curso, pasado el rato, y la rama por defecto que se pone en rojo: su aviso
  cb.ci.set('c-corre', 'success');
  src.ciAt.get('corre').at -= 61000;
  cb.push('main', 'm4', 'm3');
  cb.ci.set('m4', 'failure');
  await src.cycle();
  assert.equal(src.data.ci.get('corre'), 'success');
  assert.equal(pedidas().length, 10);
  const aviso = acts(updates).find((a) => a.kind === 'ci-fail');
  assert.equal(aviso?.branch, 'main');
  assert.equal(aviso.url, `${WEB}/commits/branch/main`);
});

test('el CI (ítem 233) en un repo que no tiene, o en un servidor que no lo da: se deja de preguntar', async () => {
  const cb = repo();
  cb.ci = new Map();
  for (let i = 0; i < 12; i++) cb.push(`r${i}`, `r${i}`, 'm3');
  const { src } = connect(cb);
  const pedidas = () => cb.calls.filter((c) => /\/status$/.test(c)).length;
  for (let i = 0; i < 12; i++) await src.cycle();
  assert.equal(pedidas(), 5, 'sin ningún estado en cinco ramas, no hay CI');
  assert.equal(src.data.ci.size, 0, 'sin estados no es «en curso»');
  cb.push('main', 'm9', 'm3');
  cb.ci.set('m9', 'success');
  await src.cycle();
  assert.equal(src.data.ci.get('main'), 'success', 'la rama por defecto se sigue mirando');

  const viejo = repo(); // sin cb.ci la API falsa responde 404
  const { src: s2, errors } = connect(viejo);
  for (let i = 0; i < 6; i++) {
    for (const x of s2.ciAt.values()) x.at -= 61000;
    await s2.cycle();
  }
  assert.equal(viejo.calls.filter((c) => /\/status$/.test(c)).length, 3, 'tres 404 seguidos y no se pregunta más');
  assert.deepEqual(errors, []);
});

test('el CI (ítem 233): ramas que no terminan no dejan sin turno a las demás, varios repos se reparten las consultas y un 429 no corta el ciclo', async () => {
  const cb = repo();
  cb.ci = new Map([['m3', 'success'], ['f2', 'success']]);
  for (const n of ['a', 'b', 'c', 'd']) {
    cb.push(n, `c-${n}`, 'm3');
    cb.ci.set(`c-${n}`, n === 'd' ? 'success' : 'pending');
  }
  const { src, errors } = connect(cb);
  for (let i = 0; i < 8; i++) {
    await src.cycle();
    for (const x of src.ciAt.values()) x.at -= 61000; // pasó el rato: las tres en curso vuelven a tocar
  }
  assert.equal(src.data.ci.get('d'), 'success');

  // una rama que se mueve pierde la marca de su commit anterior hasta saber la del nuevo
  cb.push('d', 'd2', 'c-d');
  cb.ci.delete('d2');
  await src.cycle();
  assert.ok(!src.data.ci.has('d'));

  const pedidas = (x) => x.calls.filter((c) => /\/status$/.test(c)).length;
  const lleno = repo();
  lleno.ci = new Map([['m3', 'pending'], ['f2', 'pending']]);
  lleno.pull(1, 'feature', 'main');
  const { src: s5 } = connect(lleno);
  s5.share = 5;
  await s5.cycle();
  assert.equal(pedidas(lleno), 1, 'con cinco repos, una por ciclo');

  const api = src.api.bind(src);
  src.api = (path, o) => (/\/status$/.test(path) ? Promise.reject(Object.assign(new Error('429'), { kind: 'rate' })) : api(path, o));
  for (const x of src.ciAt.values()) x.at -= 61000;
  cb.push('nueva', 'n1', 'm3');
  await src.cycle();
  assert.deepEqual(errors, [], 'el ciclo sigue');
  assert.ok(src.known.has('nueva'));
});

test('la firma de los commits (ítem 247): el verification de Forgejo, con los motivos de GitHub y sin consultas nuevas', async () => {
  for (const own of [false, true]) {
    const cb = own ? repo('https://git.ejemplo.org') : repo();
    const firma = (sha, verified, reason, signature = 'x') => (cb.commits.get(sha).commit.verification = { verified, reason, signature, payload: 'x' });
    firma('m1', true, 'Ana / 3AA5C34371567BD2');
    firma('m2', false, 'gpg.error.not_signed_commit', '');
    firma('m3', false, 'gpg.error.no_gpg_keys_found');
    const { src } = connect(cb, own ? { webUrl: 'https://git.ejemplo.org' } : {});
    await src.cycle();
    const sig = (sha) => JSON.stringify(src.data.commits.get(sha).sig);
    assert.equal(sig('m1'), '{"ok":true}');
    assert.equal(sig('m2'), '{"ok":false,"state":"UNSIGNED"}');
    assert.equal(sig('m3'), '{"ok":false,"state":"UNKNOWN_KEY"}');
    assert.ok(cb.calls.every((c) => !/verification=false/.test(c)), 'la lista de commits de siempre se pide con la firma');
    const sin = own ? repo('https://git.ejemplo.org') : repo();
    await connect(sin, own ? { webUrl: 'https://git.ejemplo.org' } : {}).src.cycle();
    assert.equal(cb.calls.length, sin.calls.length, 'sin consultas nuevas');
  }
});

test('la firma en Forgejo (ítem 247): un motivo raro es INVALID, sin firma manda sobre el motivo y sin verification no dice nada', async () => {
  const cb = repo();
  cb.commits.get('m1').commit.verification = { verified: false, reason: '<img src=x>', signature: 'x', payload: 'x' };
  cb.commits.get('m2').commit.verification = { verified: false, reason: 'gpg.error.no_committer_account', signature: '', payload: '' };
  const { src } = connect(cb);
  await src.cycle();
  assert.equal(src.data.commits.get('m1').sig.state, 'INVALID');
  assert.equal(src.data.commits.get('m2').sig.state, 'UNSIGNED');
  assert.equal(src.data.commits.get('m3').sig, undefined);
});

const plainOf = (x) => JSON.parse(JSON.stringify(x));
const healthOf = (GB, src) => plainOf(GB.health.compute(src.data, [], Date.now()));

test('los hitos de la salud en Codeberg (ítem 346): con su avance, su página por id y sin nombrar un número que no tienen', async () => {
  const cb = repo();
  const { src, GB } = connect(cb);
  await src.cycle();
  const all = Array.from({ length: 51 }, (_, i) => ({ id: 700 + i, title: `v${i}`, state: 'open', open_issues: 1, closed_issues: i ? 0 : 3, due_on: i ? null : '2026-01-31T23:59:59Z' }));
  let reply = { body: all.slice(0, 2) };
  cb.override = (path) => (path.includes('/milestones') ? reply : null);
  assert.deepEqual(await Promise.all([src.syncMilestones(), src.syncMilestones()]), [true, false], 'dos a la vez, una consulta');
  assert.deepEqual(cb.calls.filter((c) => c.includes('/milestones')).map((c) => c.replace(/^.*\/repos/, '/repos')), ['/repos/ana/api/milestones?state=open&limit=50']);
  const m = healthOf(GB, src).milestones;
  assert.deepEqual([m.rows.length, m.more, m.rows[0].title, m.rows[0].pct, m.rows[0].url], [2, false, 'v0', 75, 'https://codeberg.org/ana/api/milestone/700']);
  const again = (r) => ((reply = r), (src.lastPoll.milestones = 0), src.syncMilestones());
  await again({ body: all.slice(0, 50) });
  assert.equal(healthOf(GB, src).milestones.more, true, 'una página llena: puede haber más');
  await again({ body: { message: 'no' } });
  assert.deepEqual(healthOf(GB, src).milestones, { state: 'error' });
  await again({ body: [] });
  assert.equal(healthOf(GB, src).milestones, null, 'sin hitos no hay sección');
});

test('los lenguajes y las descargas de la salud en Codeberg (ítem 345)', async () => {
  const cb = repo();
  const { src, GB } = connect(cb);
  await src.cycle();
  const rel = (tag, day, ...counts) => ({ tag_name: tag, draft: false, published_at: `2026-01-0${day}T00:00:00Z`, assets: counts.map((download_count) => ({ download_count })) });
  cb.override = (path) => (path.endsWith('/languages') ? { body: { Shell: 100, Go: 300 } } : path.includes('/releases') ? { body: [rel('v1', 1, 5), rel('v2', 2, 7, 1), rel('v0', 1)] } : null);
  assert.deepEqual([await src.syncLanguages(), await src.syncDownloads()], [true, true]);
  assert.deepEqual([await src.syncLanguages(), await src.syncDownloads()], [false, false], 'otra apertura antes de 15 minutos no pregunta');
  const h = healthOf(GB, src);
  assert.deepEqual(plainOf(src.data.languages.list), [{ name: 'Go', bytes: 300 }, { name: 'Shell', bytes: 100 }]);
  assert.ok(h.languages);
  assert.deepEqual([h.downloads.total, h.downloads.rows.map((r) => [r.tag, r.downloads, r.url])], [13, [['v2', 8, 'https://codeberg.org/ana/api/releases/tag/v2'], ['v1', 5, 'https://codeberg.org/ana/api/releases/tag/v1']]]);
});

test('los issues para empezar en Codeberg (ítem 347): solo los que llevan la etiqueta, y el enlace la filtra por su id', async () => {
  const cb = repo();
  const { src, GB } = connect(cb);
  await src.cycle();
  const issue = (number, ...names) => ({ number, title: `t${number}`, created_at: '2026-01-02T00:00:00Z', labels: names.map((name, i) => ({ id: 40 + i, name })) });
  let reply = { body: [issue(9, 'Good First Issue'), issue(8, 'bug'), issue(7)] };
  cb.override = (path) => (path.includes('/issues') ? reply : null);
  assert.equal(await src.syncStarters(), true);
  let s = healthOf(GB, src).starters;
  assert.deepEqual([s.rows.map((r) => r.url), s.more, s.url], [['https://codeberg.org/ana/api/issues/9'], false, 'https://codeberg.org/ana/api/issues?state=open&labels=40']);
  // un repo sin esa etiqueta: el servidor no hace caso del filtro y manda todos
  reply = { body: Array.from({ length: 50 }, (_, i) => issue(i + 1, 'bug')) };
  src.lastPoll.starters = 0;
  await src.syncStarters();
  assert.equal(healthOf(GB, src).starters, null);
  src.data.repo.private = true;
  src.lastPoll.starters = 0;
  assert.equal(await src.syncStarters(), false, 'en uno privado no se pregunta');
});

test('las discusiones sin respuesta (ítem 238) son solo de GitHub: Codeberg y Forgejo no las piden ni dicen nada, con token o sin él', async () => {
  for (const opts of [{}, { token: 'de-codeberg' }]) {
    const cb = repo();
    const { src } = connect(cb, opts);
    await src.cycle();
    assert.equal(await src.syncDiscussions(), false);
    assert.ok(cb.calls.every((c) => !/graphql|discussions/.test(c)), `consultó ${JSON.stringify(cb.calls.filter((c) => /graphql|discussions/.test(c)))}`);
    assert.equal(src.data.discussions ?? null, null, 'la salud no muestra la sección');
  }
});

test('los avisos de seguridad publicados (ítem 237) son solo de GitHub: Codeberg y Forgejo no los piden ni dicen nada', async () => {
  for (const opts of [{}, { token: 'de-codeberg' }]) {
    const cb = repo();
    const { src } = connect(cb, opts);
    await src.cycle();
    assert.equal(await src.syncAdvisories(), false);
    assert.ok(cb.calls.every((c) => !c.includes('security-advisories')), `consultó ${JSON.stringify(cb.calls.filter((c) => c.includes('security-advisories')))}`);
    assert.equal(src.data.advisories ?? null, null, 'la salud no muestra la sección');
  }
});

test('las alertas de Dependabot (ítem 232) son solo de GitHub: Codeberg y Forgejo no las piden ni dicen nada, con token o sin él', async () => {
  for (const opts of [{}, { token: 'de-codeberg' }]) {
    const cb = repo();
    if (opts.token) cb.expectAuth = 'token de-codeberg';
    const { src } = connect(cb, opts);
    await src.cycle();
    assert.equal(await src.syncDependabot(), false);
    assert.ok(cb.calls.every((c) => !c.includes('dependabot')), `consultó ${JSON.stringify(cb.calls.filter((c) => c.includes('dependabot')))}`);
    assert.equal(src.data.dependabot ?? null, null, 'la salud no muestra la sección');
    assert.equal(await src.syncCodeScanning(), false); // y las del análisis del código (ítem 296)
    assert.equal(await src.syncSecrets(), false); // ni las de secretos expuestos (ítem 297)
    assert.ok(cb.calls.every((c) => !/(code|secret)-scanning/.test(c)));
    assert.equal(src.data.codeScanning ?? null, null);
  }
});

test('el tablero de un GitHub Project (ítem 239) es solo de GitHub: Codeberg y Forgejo no lo piden, con token o sin él', async () => {
  for (const opts of [{}, { token: 'de-codeberg' }]) {
    const cb = repo();
    const { src } = connect(cb, opts);
    await src.cycle();
    assert.equal(await src.syncProject('acme', 3), false);
    assert.ok(cb.calls.every((c) => !/graphql/.test(c)), `consultó ${JSON.stringify(cb.calls.filter((c) => /graphql/.test(c)))}`);
    assert.equal(src.data.project ?? null, null);
  }
});

test('un repo sin ningún commit se dice vacío y se mira de nuevo con calma, sin contarlo como fallo', async () => {
  const { src, errors, GB } = connect(fakeCodeberg());
  await src.cycle();
  assert.equal(errors[0]?.error?.kind, 'empty');
  assert.equal(GB.U.statusKey(src.status), 'status.errorEmpty');
  assert.ok(src.running && src.failures === 0 && src.status.nextAt - Date.now() >= 55000 && src.status.nextAt - Date.now() <= 60000, `reintenta en ${src.status.nextAt - Date.now()} ms`);
});

test('por delante y por detrás en Codeberg (ítem 344): el total de cada lado', async () => {
  const cb = repo();
  const { src } = connect(cb);
  await src.cycle();
  const [m, f] = ['main', 'feature'].map((n) => src.data.branches.get(n).sha);
  cb.override = (path) => (path.endsWith(`/compare/${m}...${f}`) ? { body: { total_commits: 312, commits: [] } } : path.endsWith(`/compare/${f}...${m}`) ? { body: { total_commits: 0, commits: [] } } : null);
  assert.deepEqual(JSON.parse(JSON.stringify(await src.aheadBehind('feature'))), { base: 'main', ahead: 312, behind: 0 });
  cb.override = (path) => (path.includes('/compare/') ? { status: 404, body: {} } : null);
  src.aheads.clear();
  await assert.rejects(src.aheadBehind('feature'));
});

test('los tags de un repo de Codeberg (ítem 349): sobre su commit, una consulta cada 15 minutos, y sin ellos el grafo sigue', async () => {
  const cb = repo();
  let reply = { body: [{ name: 'v2.0', id: 'objeto', commit: { sha: 'm3' } }, { name: 'v1.0', commit: { sha: 'm1' } }, { name: 'roto' }] };
  cb.override = (path) => (path.includes('/tags?') ? reply : null);
  const { src, errors } = connect(cb);
  await src.cycle();
  const plain = () => plainOf([...src.data.tags]);
  const asked = () => cb.calls.filter((c) => c.includes('/tags?')).length;
  assert.deepEqual(plain(), [['m3', ['v2.0']], ['m1', ['v1.0']]]);
  await src.cycle();
  assert.equal(asked(), 1, 'no vuelve a pedirlos antes de 15 minutos');
  reply = { status: 404, body: {} };
  src.lastPoll.marks = 0;
  await src.cycle();
  assert.deepEqual([asked(), plain().length, errors.length], [2, 2, 0], 'si falla, quedan los de antes');
  await connect(cb, { marks: false }).src.cycle();
  assert.equal(asked(), 2, 'apagados en Ajustes no se piden');
});
