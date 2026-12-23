#!/usr/bin/env node
/* Pruebas de la fuente de Azure DevOps (js/sources/azure.js) contra una API de dev.azure.com simulada.

     node --test                   todas las pruebas (archivos *.test.mjs)
     node tools/azure.test.mjs     solo estas

   La API falsa sirve el repo acme/web/api como Azure Repos 7.1: `refs`, la lista de commits (que NO trae los
   padres, como la real), el commit suelto (que sí), la comparación (con `compareVersion` al revés de lo que
   parece) y los PRs. Un proyecto privado redirige al inicio de sesión (respuesta opaca) y nunca se manda un token. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const code = (file) => readFileSync(join(root, 'js', file), 'utf8');
const HOST = 'https://dev.azure.com';
const REPO = '/acme/web/_apis/git/repositories/api';
const WEB = `${HOST}/acme/web/_git/api`;

function load(az) {
  const ctx = vm.createContext({
    console: { ...console, warn() {} },
    setTimeout,
    clearTimeout,
    URL,
    AbortController,
    TextEncoder,
    TextDecoder,
    btoa,
    fetch: az.fetch,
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
  vm.runInContext(code('sources/azure.js'), ctx, { filename: 'sources/azure.js' });
  return ctx.GB;
}

function fakeAzure() {
  const az = { commits: new Map(), branches: new Map(), pulls: [], override: null, calls: [], init: [], private: false, token: '', valid: '' };
  let n = 0;
  az.commit = (id, ...parents) => {
    const date = new Date(Date.UTC(2026, 0, 1) + ++n * 60000).toISOString();
    az.commits.set(id, { commitId: id, author: { name: 'Ana Pérez', email: null, date }, committer: { name: 'Ana Pérez', date }, comment: `commit ${id}`, parents });
  };
  az.push = (branch, id, ...parents) => {
    az.commit(id, ...parents);
    az.branches.set(branch, id);
  };
  const reach = (id) => {
    const out = new Set();
    const stack = [id];
    while (stack.length) {
      const s = stack.pop();
      if (!s || out.has(s) || !az.commits.has(s)) continue;
      out.add(s);
      stack.push(...az.commits.get(s).parents);
    }
    return out;
  };
  const noParents = ({ parents, ...rest }) => rest; // la lista de Azure no trae los padres
  az.pull = (id, head, base, more = {}) => {
    const p = {
      pullRequestId: id,
      title: `PR ${id}`,
      status: 'active',
      isDraft: false,
      sourceRefName: `refs/heads/${head}`,
      targetRefName: `refs/heads/${base}`,
      createdBy: { displayName: 'Ana Pérez', uniqueName: 'ana@example.com' },
      creationDate: new Date().toISOString(),
      closedBy: null,
      ...more,
    };
    az.pulls.push(p);
    return p;
  };
  const notFound = { status: 404, body: { message: 'TF401019: The Git repository does not exist', typeKey: 'GitRepositoryNotFoundException' } };

  function route(path) {
    const u = new URL(HOST + path);
    const p = u.pathname;
    const q = u.searchParams;
    assert.equal(q.get('api-version'), '7.1', 'siempre pide la versión de la API');
    if (p === REPO) return { body: { id: 'r1', name: 'api', webUrl: WEB, defaultBranch: 'refs/heads/main', project: { name: 'web', visibility: az.private ? 'private' : 'public', description: 'un proyecto' } } };
    if (p === REPO + '/refs') {
      if (q.get('filter') === 'tags/') {
        const value = [...(az.tags || [])].map(([name, objectId, peeledObjectId]) => ({ name: `refs/tags/${name}`, objectId, ...(peeledObjectId ? { peeledObjectId } : {}) }));
        return { body: { count: value.length, value } };
      }
      assert.equal(q.get('filter'), 'heads/');
      const all = [...az.branches].map(([name, objectId]) => ({ name: `refs/heads/${name}`, objectId })).sort((a, b) => a.name.localeCompare(b.name));
      const top = Number(q.get('$top') || 1000);
      return { body: { count: Math.min(top, all.length), value: all.slice(0, top) }, headers: all.length > top ? { 'x-ms-continuationtoken': 'abc' } : {} };
    }
    if (p === REPO + '/commits') {
      const head = q.get('searchCriteria.itemVersion.version');
      assert.equal(q.get('searchCriteria.itemVersion.versionType'), 'commit');
      if (!az.commits.has(head)) return notFound;
      let list = [...reach(head)];
      const cmp = q.get('searchCriteria.compareVersion.version');
      if (cmp) {
        // al revés: lo que `compareVersion` tiene y `itemVersion` no
        if (!az.commits.has(cmp)) return notFound;
        const skip = reach(head);
        list = [...reach(cmp)].filter((s) => !skip.has(s));
      }
      list = list.map((s) => az.commits.get(s)).sort((a, b) => Date.parse(b.author.date) - Date.parse(a.author.date));
      const top = Number(q.get('searchCriteria.$top') || 100);
      return { body: { count: Math.min(top, list.length), value: list.slice(0, top).map(noParents) } };
    }
    const chg = p.match(/\/repositories\/api\/commits\/([^/]+)\/changes$/);
    if (chg) {
      if (!az.commits.has(chg[1])) return notFound;
      assert.equal(q.get('$top'), '300');
      const changes = az.changes?.[chg[1]] || [];
      return { body: { changeCounts: { Edit: changes.length }, changes, allChangesIncluded: !az.moreChanges } };
    }
    const one = p.match(/\/repositories\/api\/commits\/([^/]+)$/);
    if (one) return az.commits.has(one[1]) ? { body: az.commits.get(one[1]) } : notFound;
    if (p === REPO + '/pullrequests') {
      const active = q.get('searchCriteria.status') === 'active';
      const list = az.pulls.filter((x) => !active || x.status === 'active');
      return { body: { count: list.length, value: list } };
    }
    const pr = p.match(/\/pullrequests\/(\d+)$/);
    if (pr) {
      const found = az.pulls.find((x) => x.pullRequestId === Number(pr[1]));
      return found ? { body: found } : notFound;
    }
    return notFound;
  }

  az.fetch = async (url, opts = {}) => {
    assert.ok(url.startsWith(HOST + '/'), `consulta fuera de dev.azure.com: ${url}`);
    const basic = (t) => `Basic ${Buffer.from(`:${t}`).toString('base64')}`;
    assert.equal(opts.headers?.Authorization, az.token ? basic(az.token) : undefined, az.token ? 'con token: cada consulta lleva Authorization: Basic' : 'sin token: ninguna consulta lleva Authorization');
    assert.equal(opts.redirect, 'manual', 'sin seguir la redirección al inicio de sesión (otro origen)');
    az.init.push(opts);
    const path = url.slice(HOST.length);
    az.calls.push(path);
    if (az.private && opts.headers?.Authorization !== (az.valid ? basic(az.valid) : '') && path.startsWith(REPO.split('/_apis')[0])) return { type: 'opaqueredirect', status: 0, ok: false, statusText: '', headers: { get: () => null }, text: async () => '' };
    const { status = 200, body, headers = {} } = az.override?.(path) || route(path);
    const hs = new Map(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]));
    return { type: 'cors', status, ok: status >= 200 && status < 300, statusText: '', headers: { get: (k) => hs.get(k.toLowerCase()) || null }, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
  };
  return az;
}

function connect(az, opts = {}) {
  const GB = load(az);
  const src = new GB.AzureSource({ owner: 'acme/web', name: 'api', ...opts });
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

function repo() {
  const az = fakeAzure();
  az.push('main', 'm1');
  az.push('main', 'm2', 'm1');
  az.push('main', 'm3', 'm2');
  az.push('feature', 'f1', 'm3');
  az.push('feature', 'f2', 'f1');
  return az;
}

test('parseRepo entiende azure:org/proyecto/repo y las URL de dev.azure.com', () => {
  const { GB } = connect(fakeAzure());
  const plain = (x) => JSON.parse(JSON.stringify(x));
  const want = { host: 'azure', owner: 'acme/web', name: 'api' };
  assert.deepEqual(plain(GB.U.parseRepo('azure:acme/web/api')), want);
  assert.deepEqual(plain(GB.U.parseRepo('https://dev.azure.com/acme/web/_git/api')), want);
  assert.deepEqual(plain(GB.U.parseRepo('https://dev.azure.com/acme/web/_git/api?version=GBmain&_a=history')), want);
  assert.deepEqual(plain(GB.U.parseRepo('https://acme@dev.azure.com/acme/web/_git/api')), want);
  assert.deepEqual(plain(GB.U.parseRepo('git@ssh.dev.azure.com:v3/acme/web/api')), want);
  assert.deepEqual(plain(GB.U.parseRepo('https://dev.azure.com/acme/Mi%20Proyecto/_git/api')), { host: 'azure', owner: 'acme/Mi Proyecto', name: 'api' }, 'el proyecto puede llevar espacios');
  assert.deepEqual(plain(GB.U.parseRepo('https://dev.azure.com/acme/_git/api')), { host: 'azure', owner: 'acme/api', name: 'api' }, 'sin proyecto aparte, el repo se llama como él');
  assert.equal(GB.U.parseRepo('azure:acme/web'), null);
  assert.equal(GB.U.parseRepo('https://dev.azure.com/acme'), null);
  assert.equal(GB.U.parseRepo('azure:acme/../api'), null);
  assert.deepEqual(plain(GB.U.parseRepo('acme/api')), { owner: 'acme', name: 'api' }, 'GitHub sigue igual');
});

test('carga un repo: ramas, historia con sus padres y PRs, sin token y solo contra dev.azure.com', async () => {
  const az = repo();
  az.pull(5, 'feature', 'main', { isDraft: true, mergeStatus: 'conflicts' });
  az.pull(6, 'feature', 'main', { mergeStatus: 'succeeded' });
  const { src, updates, errors } = connect(az);
  await src.cycle();
  assert.deepEqual(errors, []);
  const { repo: r, branches, commits, pulls } = src.data;
  assert.equal(r.url, WEB);
  assert.equal(r.host, 'azure');
  assert.equal(r.defaultBranch, 'main');
  assert.equal(r.private, false);
  assert.equal(src.host, 'azure');
  assert.deepEqual([...branches.keys()].sort(), ['feature', 'main']);
  for (const sha of ['m1', 'm2', 'm3', 'f1', 'f2']) assert.ok(commits.has(sha), `falta ${sha}`);
  const c = commits.get('f2');
  assert.equal(c.url, `${WEB}/commit/f2`);
  assert.deepEqual([c.author.name, c.author.avatar], ['Ana Pérez', null], 'sin avatar: los de Azure DevOps piden sesión');
  assert.deepEqual([...c.parents], ['f1'], 'los padres salen del commit suelto, porque la lista no los trae');
  assert.deepEqual([...commits.get('m1').parents], []);
  const pr = pulls.get(5);
  assert.equal(pr.draft, true);
  assert.deepEqual([pr.conflict, pulls.get(6).conflict], [true, false], 'mergeStatus: choca con su rama de destino (ítem 268)');
  assert.equal(pr.sameRepo, true);
  assert.equal(pr.head, 'feature');
  assert.equal(pr.base, 'main');
  assert.equal(pr.user.avatar, null);
  assert.equal(pr.url, `${WEB}/pullrequest/5`);
  assert.ok(updates.length >= 1);
});

test('los revisores de un PR salen con su voto; los grupos y los vacíos se dejan', async () => {
  const az = repo();
  az.pull(8, 'feature', 'main', {
    reviewers: [
      { displayName: 'Bea', uniqueName: 'bea@example.com', vote: 10 },
      { displayName: 'Cy', vote: -10 },
      { displayName: 'Di', vote: -5 },
      { displayName: 'Ed', vote: 0 },
      { displayName: '[web]\\Equipo', isContainer: true, vote: 0 },
      { vote: 10 },
    ],
  });
  az.pull(9, 'fix', 'main');
  const { src, errors } = connect(az);
  const plain = (x) => JSON.parse(JSON.stringify(x));
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.deepEqual(plain(src.data.pulls.get(8).reviewers), [
    { name: 'Bea', vote: 'yes' },
    { name: 'Cy', vote: 'no' },
    { name: 'Di', vote: 'wait' },
    { name: 'Ed', vote: '' },
  ]);
  assert.deepEqual(plain(src.data.pulls.get(9).reviewers), [], 'sin revisores en la respuesta, lista vacía');
});

test('los commits que otra rama ya trajo no se piden otra vez', async () => {
  const az = repo();
  const { src, errors } = connect(az);
  await src.cycle();
  assert.deepEqual(errors, []);
  const details = az.calls.filter((c) => /\/commits\/[0-9a-z]+\?/.test(c));
  assert.equal(details.length, new Set(details).size, 'ningún commit se pidió dos veces');
  assert.equal(details.length, 5, 'uno por commit: m1, m2, m3, f1 y f2');
});

test('en vivo: push, rama nueva, PR abierto y fusionado, force-push y rama borrada', async () => {
  const az = repo();
  const { src, updates, errors } = connect(az);
  await src.cycle();

  az.push('main', 'm4', 'm3');
  az.push('fix/x', 'x1', 'm4');
  az.pull(6, 'fix/x', 'main');
  src.lastPoll.pulls = 0;
  await src.cycle();
  assert.deepEqual(errors, []);
  const live = acts(updates);
  assert.deepEqual(live.find((a) => a.kind === 'push'), { kind: 'push', key: 'act.pushNew', branch: 'main', url: `${WEB}/commit/m4` });
  assert.deepEqual(live.find((a) => a.kind === 'branch-create'), { kind: 'branch-create', key: 'act.branchCreated', branch: 'fix/x', url: `${WEB}?version=GBfix%2Fx` });
  assert.equal(live.find((a) => a.kind === 'pr-open')?.key, 'act.prOpened');

  Object.assign(az.pulls.find((x) => x.pullRequestId === 6), { status: 'completed', closedBy: { displayName: 'Bea', uniqueName: 'bea@example.com' } });
  az.push('main', 'm5', 'm4', 'x1');
  az.push('feature', 'f9', 'm4'); // reescribe feature desde m4: f1 y f2 se pierden
  src.lastPoll.pulls = 0;
  await src.cycle();
  const later = acts(updates);
  assert.equal(later.find((a) => a.kind === 'pr-merge')?.key, 'act.prMergedInto');
  assert.equal(Array.from(updates.at(-1).activities).find((a) => a.kind === 'pr-merge').actor.login, 'bea@example.com');
  assert.equal(later.find((a) => a.kind === 'merge')?.branch, 'main');
  assert.deepEqual(later.find((a) => a.kind === 'force'), { kind: 'force', key: 'act.force', branch: 'feature', url: `${WEB}?version=GBfeature&_a=history` });

  az.branches.delete('fix/x');
  await src.cycle();
  assert.deepEqual(acts(updates).filter((a) => a.kind.startsWith('branch-delete')).map((a) => a.branch), ['fix/x']);
});

test('un PR abandonado cuenta como cerrado, no como fusionado', async () => {
  const az = repo();
  az.pull(7, 'feature', 'main');
  const { src, updates } = connect(az);
  await src.cycle();
  Object.assign(az.pulls[0], { status: 'abandoned', closedBy: { displayName: 'Bea', uniqueName: 'bea@example.com' } });
  src.lastPoll.pulls = 0;
  await src.cycle();
  assert.deepEqual(acts(updates).filter((a) => a.kind.startsWith('pr-')).map((a) => a.kind), ['pr-close']);
});

test('un proyecto privado (redirige al inicio de sesión) o que no existe lo dice y no insiste', async () => {
  const az = repo();
  az.private = true;
  const { src, errors } = connect(az);
  await src.cycle();
  assert.equal(errors.length, 1);
  assert.equal(errors[0].message.key, 'err.notFoundAzure');
  assert.deepEqual({ ...errors[0].message.params }, { repo: 'acme/web/api' });
  assert.equal(errors[0].nextAt, null);
  assert.equal(src.running, false);

  const plain302 = fakeAzure();
  plain302.override = () => ({ status: 302, body: '<html>Object moved</html>' }); // fuera del navegador la redirección llega como 302
  const other = connect(plain302);
  await other.src.cycle();
  assert.equal(other.errors[0].message.key, 'err.notFoundAzure');

  const gone = connect(repo(), { name: 'nada' });
  await gone.src.cycle();
  assert.equal(gone.errors[0].message.key, 'err.notFoundAzure', 'un 404 de Azure también es «no se encontró»');
});

test('si Azure pide bajar el ritmo (429), espera un minuto y lo dice', async () => {
  const az = repo();
  const { src, errors } = connect(az);
  az.override = (path) => (path.includes('/refs') ? { status: 429, body: { message: 'TF400733: slow down' } } : null);
  await src.cycle();
  assert.equal(errors.length, 1);
  assert.equal(errors[0].message.key, 'err.rateForge');
  const wait = errors[0].nextAt - Date.now();
  assert.ok(wait > 55000 && wait < 65000, `espera ${wait} ms`);
});

test('otro error HTTP lleva el mensaje del servicio, sin su código TF', async () => {
  const az = repo();
  const { src, errors } = connect(az);
  az.override = (path) => (path.includes('/refs') ? { status: 500, body: { message: 'TF400898: An Internal Error Occurred.' } } : null);
  await src.cycle();
  assert.equal(errors[0].message.key, 'err.httpForge');
  assert.deepEqual({ ...errors[0].message.params }, { status: 500, message: 'An Internal Error Occurred.' });
});

test('con más ramas de las que se piden dice que el total no es exacto', async () => {
  const az = repo();
  for (let i = 0; i < 520; i++) az.push(`b${String(i).padStart(3, '0')}`, `s${i}`, 'm3');
  const { src, errors } = connect(az);
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.equal(src.data.totalExact, false);
  assert.ok(az.calls.some((c) => c.includes('%24top=500') || c.includes('$top=500')), 'pide hasta 500 ramas');
});

test('los enlaces de la API solo valen si cuelgan de dev.azure.com', async () => {
  const az = repo();
  const { src } = connect(az);
  assert.equal(src.webUrl('javascript:alert(1)'), '');
  assert.equal(src.webUrl('https://evil.example/x'), '');
  assert.equal(src.webUrl(`${HOST}/acme/web/_git/api`), `${HOST}/acme/web/_git/api`);
});

test('los cambios de un commit: la lista de archivos con su tipo de cambio, sin tramos, una consulta', async () => {
  const az = fakeAzure();
  az.push('main', 'm1');
  az.changes = {
    m1: [
      { changeType: 'add', item: { path: '/src/nuevo.js', objectId: 'a' } },
      { changeType: 'edit', item: { path: '/README.md', objectId: 'b' } },
      { changeType: 'delete', item: { path: '/viejo ñ.txt', objectId: 'c' } },
      { changeType: 'rename', item: { path: '/b.txt', objectId: 'd' }, sourceServerItem: '/a.txt' },
      { changeType: 'edit, rename', item: { path: '/d/y.txt' }, sourceServerItem: '/d/x.txt' },
      { changeType: 'add', item: { path: '/src', isFolder: true } },
    ],
  };
  const { src } = connect(az);
  const r = await src.commitDiff('m1');
  const plain = JSON.parse(JSON.stringify(r));
  assert.equal(plain.truncated, false);
  assert.deepEqual(plain.files.map((f) => [f.path, f.status, f.from]), [
    ['src/nuevo.js', 'added', null],
    ['README.md', 'modified', null],
    ['viejo ñ.txt', 'removed', null],
    ['b.txt', 'renamed', 'a.txt'],
    ['d/y.txt', 'renamed', 'd/x.txt'],
  ]);
  assert.equal(plain.files[0].patch, null);
  assert.equal(plain.files[0].url, `${WEB}?path=/src/nuevo.js&version=GCm1`);
  assert.equal(plain.files[2].url, null, 'un archivo borrado no tiene enlace');
  assert.equal(az.calls.filter((c) => c.includes('/changes')).length, 1);
  az.moreChanges = true;
  assert.equal((await src.commitDiff('m1')).truncated, true, 'Azure dice que faltan cambios');
  await assert.rejects(src.commitDiff('nope'), (e) => e.kind === 'notfound');
});

test('todavía sin árbol de archivos y sin edición; los cambios de commit sí', () => {
  const { src } = connect(fakeAzure());
  assert.equal(src.files, null);
  assert.equal(typeof src.commitDiff, 'function');
  assert.equal(src.canEdit(), false);
  assert.equal(src.givesReviews(), false, 'sus revisores votan sin hora en la actividad: la salud no parte el tiempo de ciclo');
});

test('con token, un proyecto privado se lee y cada consulta lleva Authorization: Basic solo a dev.azure.com', async () => {
  const az = repo();
  az.private = true;
  az.valid = az.token = 'pat-secreto';
  const { src, errors } = connect(az, { token: az.token });
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.equal(src.data.repo.private, true);
  assert.ok(src.data.branches.has('feature'));
  assert.ok(az.init.length > 3 && az.init.every((o) => o.headers.Authorization === `Basic ${Buffer.from(':pat-secreto').toString('base64')}`), 'todas llevan el token');
  assert.equal(src.token, '', 'el token de GitHub queda vacío: el de Azure no se mezcla');
});

test('con token, que el servicio lo rechace (redirección, 203, 401 o 403) es «token rechazado», no «no se encontró»', async () => {
  for (const how of ['redirect', 203, 401, 403]) {
    const az = repo();
    az.token = 'pat-malo';
    if (how === 'redirect') {
      az.private = true;
      az.valid = 'otro';
    } else az.override = () => ({ status: how, body: how === 203 ? '<html>sign in</html>' : { message: 'TF400813: no autorizado' } });
    const { src, errors } = connect(az, { token: az.token });
    await src.cycle();
    assert.equal(errors[0]?.message.key, 'err.authAzure', `${how}`);
    assert.equal(src.data.branches.size, 0);
  }
});

test('con token, un repo que no existe sigue siendo «no se encontró» (404)', async () => {
  const az = repo();
  az.token = 'pat-ok';
  const { src, errors } = connect(az, { token: az.token, name: 'nada' });
  await src.cycle();
  assert.equal(errors[0]?.message.key, 'err.notFoundAzure');
});

test('sin token, un 203 no se toma por error de token y una redirección sigue siendo «no se encontró»', async () => {
  const az = fakeAzure();
  az.private = true;
  const { src, errors } = connect(az);
  await src.cycle();
  assert.equal(errors[0]?.message.key, 'err.notFoundAzure');
});

test('los tags salen de refs?filter=tags/ (el anotado, por su commit pelado), una consulta cada 15 minutos', async () => {
  const az = repo();
  az.tags = [['v1.0', 'm1'], ['v2.0', 'tagobj9', 'm3'], ['v2.0-rc', 'm3'], ['fuera', 'zzz']];
  const { src, updates } = connect(az);
  await src.cycle();
  const tags = src.data.tags;
  assert.deepEqual(JSON.parse(JSON.stringify([...tags])), [['m1', ['v1.0']], ['m3', ['v2.0', 'v2.0-rc']], ['zzz', ['fuera']]]);
  assert.equal(az.calls.filter((c) => c.includes('filter=tags/')).length, 1);
  await src.cycle();
  assert.equal(az.calls.filter((c) => c.includes('filter=tags/')).length, 1, 'no vuelve a pedirlos antes de 15 minutos');
});

test('si los tags fallan (403) el grafo sigue sin ellos; con marks apagado ni se piden', async () => {
  const az = repo();
  az.override = (path) => (path.includes('filter=tags/') ? { status: 403, body: { message: 'TF401019: x' } } : null);
  const a = connect(az);
  await a.src.cycle();
  assert.equal(a.errors.length, 0);
  assert.equal(a.src.data.tags.size, 0);
  const b = connect(repo(), { marks: false });
  const calls = b.src;
  await calls.cycle();
  assert.equal(b.src.data.tags.size, 0);
});

test('un repo sin ningún commit se dice vacío y se mira de nuevo con calma, sin contarlo como fallo', async () => {
  const { src, errors, GB } = connect(fakeAzure());
  await src.cycle();
  assert.equal(errors[0]?.error?.kind, 'empty');
  assert.equal(GB.U.statusKey(src.status), 'status.errorEmpty');
  assert.ok(src.running && src.failures === 0 && src.status.nextAt - Date.now() >= 55000 && src.status.nextAt - Date.now() <= 60000, `reintenta en ${src.status.nextAt - Date.now()} ms`);
});

test('quién tocó un archivo y el filtro por ruta (ítem 342): los commits que lo cambiaron', async () => {
  const az = repo();
  const { src } = connect(az);
  await src.cycle();
  const head = src.data.branches.get('main').sha;
  az.override = (path) => (path.includes('itemPath=') ? { body: { value: [az.commits.get(head)] } } : null);
  const [c] = await src.fileLog('src/a b.js', head);
  assert.deepEqual([c.sha, c.author, c.message], [head, 'Ana Pérez', `commit ${head}`]);
  assert.match(az.calls.at(-1), /itemPath=%2Fsrc%2Fa%20b\.js&searchCriteria\.\$top=8/);
  assert.deepEqual([...(await src.commitsByPath('src'))], [head]);
  assert.equal(await src.fileBlame('a.js', head), null);
});

test('por delante y por detrás en Azure DevOps (ítem 344): los cuenta el servidor, en una consulta', async () => {
  const az = repo();
  const { src } = connect(az);
  await src.cycle();
  const m = src.data.branches.get('main').sha;
  az.override = (path) => (path.includes('/stats/branches?name=feature&') && path.includes(`.version=${m}`) ? { body: { name: 'feature', aheadCount: 7, behindCount: 2 } } : null);
  const antes = az.calls.length;
  assert.deepEqual(JSON.parse(JSON.stringify(await src.aheadBehind('feature'))), { base: 'main', ahead: 7, behind: 2 });
  assert.equal(az.calls.length - antes, 1);
});
