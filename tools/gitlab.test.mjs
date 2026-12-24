#!/usr/bin/env node
/* Pruebas de la fuente de GitLab (js/sources/gitlab.js) contra una API de gitlab.com simulada.

     node --test                    todas las pruebas (archivos *.test.mjs)
     node tools/gitlab.test.mjs     solo estas

   La API falsa sirve el proyecto g/sub/p (con subgrupo) con ETag, pagina las ramas como GitLab
   (X-Next-Page, las actualizadas más recientemente primero) y, como gitlab.com sin token, responde
   el listado de commits con el desafío de Cloudflare: la fuente nunca debe usarlo. Como gitlab.com,
   un proyecto privado responde 404 sin token, un token que no existe da 401 y uno sin el permiso
   read_api, 403 (insufficient_scope). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const code = (file) => readFileSync(join(root, 'js', file), 'utf8');
const PROJECT = '/projects/g%2Fsub%2Fp';
const WEB = 'https://gitlab.com/g/sub/p';

/** Carga util.js, github.js y gitlab.js en un contexto aislado cuyo `fetch` es el de la API falsa. */
function load(gl) {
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
    fetch: gl.fetch,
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
  vm.runInContext(code('sources/gitlab.js'), ctx, { filename: 'sources/gitlab.js' });
  vm.runInContext(code('health.js'), ctx, { filename: 'health.js' });
  return ctx.GB;
}

function fakeGitLab(web = 'https://gitlab.com') {
  const gl = {
    web, // la dirección de la instancia: gitlab.com o una propia
    commits: new Map(), // sha -> { id, parent_ids, … } como los da la API
    branches: new Map(), // nombre -> sha
    updated: new Map(), // nombre -> cuándo se movió (para ordenar como sort=updated_desc)
    mrs: [], // como los da la API
    events: [], // los eventos del proyecto, del más antiguo al más nuevo
    override: null, // (ruta) => { status, body } para responder otra cosa
    calls: [],
    misses: [], // consultas que respondieron 404 (el navegador las anota como errores en la consola)
    visibility: 'public',
    pipelines: [], // { ref, sha, status }, el último de cada ref es el más nuevo
    tokens: new Map(), // token -> sus permisos
    expect: null, // el token que tiene que llevar cada consulta (null: ninguno)
  };
  let n = 0;
  gl.commit = (sha, ...parents) => {
    const date = new Date(Date.UTC(2026, 0, 1) + ++n * 60000).toISOString();
    gl.commits.set(sha, {
      id: sha,
      short_id: sha.slice(0, 8),
      parent_ids: parents,
      title: `commit ${sha}`,
      message: `commit ${sha}\n`,
      author_name: 'Ana',
      committed_date: date,
      web_url: `${WEB}/-/commit/${sha}`,
    });
  };
  gl.push = (branch, sha, ...parents) => {
    gl.commit(sha, ...parents);
    gl.branches.set(branch, sha);
    gl.updated.set(branch, ++n);
  };
  /** Todo lo que se alcanza desde `sha` siguiendo a los padres. */
  const reach = (sha) => {
    const out = new Set();
    const stack = [sha];
    while (stack.length) {
      const s = stack.pop();
      if (!s || out.has(s) || !gl.commits.has(s)) continue;
      out.add(s);
      stack.push(...gl.commits.get(s).parent_ids);
    }
    return out;
  };
  /** Un nombre, sha o `sha~N` (N pasos por el primer padre); null si no existe. */
  const resolve = (ref) => {
    const m = /^(.+?)(?:~(\d+))?$/.exec(ref);
    let sha = gl.branches.get(m[1]) || m[1];
    for (let i = 0; i < Number(m[2] || 0) && sha; i++) sha = gl.commits.get(sha)?.parent_ids[0];
    return sha && gl.commits.has(sha) ? sha : null;
  };

  function route(path) {
    const u = new URL(gl.web + '/api/v4' + path);
    const p = u.pathname.replace(new URL(gl.web).pathname.replace(/\/$/, '') + '/api/v4', '');
    const q = u.searchParams;
    if (p === PROJECT) return { body: { id: 7, path_with_namespace: 'g/sub/p', default_branch: 'main', web_url: gl.web + '/g/sub/p', visibility: gl.visibility, description: 'un proyecto', open_issues_count: 4, star_count: 11, topics: ['Diseño web'], forks_count: 6, ...gl.extra } };
    const grp = p.match(/^\/groups\/([^/]+)\/projects$/);
    if (grp) {
      const g = decodeURIComponent(grp[1]);
      if (!gl.groups?.[g]) return { status: 404, body: { message: '404 Group Not Found' } };
      gl.groupQuery = q.toString();
      return { body: gl.groups[g] };
    }
    if (p === PROJECT + '/repository/tags') return { body: [] };
    if (p === PROJECT + '/repository/branches') {
      const all = [...gl.branches]
        .sort((a, b) => gl.updated.get(b[0]) - gl.updated.get(a[0]))
        .map(([name, sha]) => ({ name, commit: gl.commits.get(sha), protected: name === 'main', default: name === 'main' }));
      const per = Number(q.get('per_page'));
      const page = Number(q.get('page') || 1);
      const headers = { 'X-Total': all.length, 'X-Next-Page': page * per < all.length ? page + 1 : '' };
      return { body: all.slice((page - 1) * per, page * per), headers };
    }
    if (p === PROJECT + '/repository/commits') {
      return { status: 403, text: '<!DOCTYPE html><title>Just a moment...</title>' }; // Cloudflare, sin token
    }
    const seq = p.match(/\/repository\/commits\/([^/]+)\/sequence$/);
    if (seq) {
      // los commits por el primer padre desde la raíz hasta ese, contándolo
      let sha = resolve(decodeURIComponent(seq[1]));
      if (!sha) return { status: 404, body: { message: '404 Commit Not Found' } };
      let count = 0;
      for (; sha; sha = gl.commits.get(sha)?.parent_ids[0]) count++;
      return { body: { count } };
    }
    const one = p.match(/\/repository\/commits\/([^/]+)$/);
    if (one) {
      const sha = resolve(decodeURIComponent(one[1]));
      return sha ? { body: gl.commits.get(sha) } : { status: 404, body: { message: '404 Commit Not Found' } };
    }
    if (p === PROJECT + '/repository/compare') {
      const from = resolve(q.get('from'));
      const to = resolve(q.get('to'));
      if (!from || !to) return { status: 404, body: { message: '404 Not found' } };
      const old = reach(from);
      const commits = [...reach(to)].filter((s) => !old.has(s)).map((s) => gl.commits.get(s));
      commits.sort((a, b) => Date.parse(a.committed_date) - Date.parse(b.committed_date)); // los más viejos primero, como GitLab
      const diffs = [{ new_path: 'src/app.js', old_path: 'src/app.js', new_file: false, deleted_file: false, renamed_file: false, diff: '@@ -1,2 +1,3 @@\n-a\n+b\n+c\n d\n' }];
      return { body: { commit: gl.commits.get(to), commits, diffs, compare_timeout: false } };
    }
    if (p === PROJECT + '/repository/merge_base') {
      const [a, b] = q.getAll('refs[]').map(resolve);
      const other = reach(b);
      const base = [...reach(a)].filter((s) => other.has(s)).sort((x, y) => Date.parse(gl.commits.get(y).committed_date) - Date.parse(gl.commits.get(x).committed_date))[0];
      return base ? { body: { id: base } } : { status: 404, body: { message: '404 Not found' } };
    }
    if (p === PROJECT + '/merge_requests') {
      const state = q.get('state');
      const list = gl.mrs.filter((m) => state === 'all' || m.state === state).sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
      return { body: list.slice(0, Number(q.get('per_page'))) };
    }
    if (/\/merge_requests\/\d+\/closes_issues$/.test(p)) return gl.closes;
    if (p === PROJECT + '/merge_trains') return gl.trains;
    if (p === PROJECT + '/pipelines') {
      if (gl.noPipelines) return { status: 403, body: { message: '403 Forbidden' } };
      const ref = q.get('ref');
      return { body: gl.pipelines.filter((x) => x.ref === ref).slice(-1) };
    }
    if (p === PROJECT + '/events') return { body: [...gl.events].reverse().slice(0, Number(q.get('per_page'))) }; // los más nuevos primero
    return { status: 404, body: { message: '404 Not Found' } };
  }

  /** Un evento del proyecto como lo da /events; `more` pisa campos. */
  gl.event = (more) => {
    const id = gl.events.length + 100;
    gl.events.push({
      id,
      created_at: new Date().toISOString(),
      author: { username: 'ana', name: 'Ana', avatar_url: 'https://gitlab.com/uploads/ana.png' },
      ...more,
    });
    return id;
  };

  gl.mr = (iid, source, target, more = {}) => {
    const m = {
      iid,
      title: `MR ${iid}`,
      source_branch: source,
      target_branch: target,
      source_project_id: 7,
      target_project_id: 7,
      web_url: `${WEB}/-/merge_requests/${iid}`,
      draft: false,
      state: 'opened',
      author: { username: 'ana', name: 'Ana', avatar_url: 'https://secure.gravatar.com/avatar/x' },
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      ...more,
    };
    gl.mrs.push(m);
    return m;
  };

  gl.fetch = async (url, opts = {}) => {
    assert.ok(url.startsWith(gl.web + '/api/v4/'), `consulta fuera de GitLab: ${url}`);
    const auth = opts.headers?.Authorization;
    assert.equal(auth, gl.expect ? `Bearer ${gl.expect}` : undefined, 'el token va en cada consulta, y solo si hay uno');
    const path = url.replace(gl.web + '/api/v4', '');
    gl.calls.push(path);
    const scopes = auth ? gl.tokens.get(auth.slice(7)) : null;
    const { status = 200, body, text, headers = {} } =
      auth && !scopes
        ? { status: 401, body: { message: '401 Unauthorized' } }
        : scopes && !scopes.some((sc) => sc === 'api' || sc === 'read_api')
          ? { status: 403, body: { error: 'insufficient_scope', error_description: 'The request requires higher privileges than provided by the access token.', scope: 'api read_api' } }
          : !scopes && gl.visibility !== 'public' && path.startsWith(PROJECT)
            ? { status: 404, body: { message: '404 Project Not Found' } }
            : gl.override?.(path, opts) || route(path);
    if (status === 404) gl.misses.push(path);
    const json = text ?? JSON.stringify(body);
    const etag = `W/"${json.length}-${[...json].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) | 0, 0)}"`;
    const inm = opts.headers?.['If-None-Match'];
    const res = (st, b, h) => {
      const hs = new Map(Object.entries(h).map(([k, v]) => [k.toLowerCase(), String(v)]));
      return { status: st, ok: st >= 200 && st < 300, statusText: '', headers: { get: (k) => hs.get(k.toLowerCase()) || null }, text: async () => b };
    };
    if (status === 200 && inm === etag) return res(304, '', headers);
    return res(status, json, status === 200 ? { ...headers, ETag: etag } : headers);
  };
  return gl;
}

/** Fuente conectada a la API falsa; `cycle()` corre un ciclo de sondeo completo. */
function connect(gl, opts = {}) {
  const GB = load(gl);
  const src = new GB.GitLabSource({ path: 'g/sub/p', ...opts });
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

/** Las actividades de la última actualización, sin lo que es del contexto aislado. */
const acts = (updates) =>
  Array.from(updates.at(-1)?.activities || [], (a) => ({ kind: a.kind, key: a.title?.key, branch: a.branch ?? null, url: a.url ?? null }));

/** main con historia, y feature que sale de ella con dos commits propios. */
function project() {
  const gl = fakeGitLab();
  gl.push('main', 'm1');
  gl.push('main', 'm2', 'm1');
  gl.push('main', 'm3', 'm2');
  gl.push('feature', 'f1', 'm3');
  gl.push('feature', 'f2', 'f1');
  return gl;
}

test('carga un proyecto con subgrupos: ramas, historia y MRs, sin el listado de commits bloqueado', async () => {
  const gl = project();
  gl.mr(5, 'feature', 'main', { draft: true, has_conflicts: true });
  gl.mr(6, 'feature', 'main', { has_conflicts: 'sí' });
  const { src, updates, errors } = connect(gl);
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.equal(updates.length, 1);
  const { repo, branches, commits, pulls } = src.data;
  assert.equal(`${repo.owner}/${repo.name}`, 'g/sub/p');
  assert.equal(repo.url, WEB);
  assert.equal(repo.host, 'gitlab');
  assert.deepEqual([...branches.keys()].sort(), ['feature', 'main']);
  for (const sha of ['m1', 'm2', 'm3', 'f1', 'f2']) assert.ok(commits.has(sha), `falta ${sha}`);
  assert.deepEqual(Array.from(commits.get('f1').parents), ['m3'], 'la rama queda unida a la rama por defecto');
  assert.equal(commits.get('f2').url, `${WEB}/-/commit/f2`);
  const mr = pulls.get(5);
  assert.equal(mr.mr, true);
  assert.equal(mr.draft, true);
  assert.deepEqual([mr.conflict, pulls.get(6).conflict], [true, false], 'has_conflicts: choca con su rama de destino (ítem 268)');
  assert.equal(mr.head, 'feature');
  assert.equal(mr.user.avatar, null, 'los avatares de Gravatar no se muestran (el CSP los bloquea)');
  assert.ok(!gl.calls.some((c) => c.startsWith(PROJECT + '/repository/commits?')), 'usó el listado de commits');
});

test('los conflictos de un MR (ítem 268): mientras GitLab los recalcula vale lo último que dijo, si la base es la misma', async () => {
  const gl = project();
  const mr = gl.mr(5, 'feature', 'main', { has_conflicts: true, merge_status: 'cannot_be_merged' });
  const { src } = connect(gl);
  const visto = [];
  const paso = async (cambio) => {
    Object.assign(mr, cambio, { updated_at: new Date(Date.now() + visto.length * 1000).toISOString() });
    src.lastPoll.pulls = 0;
    await src.syncPulls([], false);
    visto.push(src.data.pulls.get(5).conflict);
  };
  await src.cycle();
  await paso({});
  await paso({ has_conflicts: false, merge_status: 'cannot_be_merged_recheck' });
  await paso({ merge_status: 'can_be_merged' });
  await paso({ merge_status: 'checking' });
  await paso({ has_conflicts: true, merge_status: 'cannot_be_merged' });
  await paso({ has_conflicts: false, merge_status: 'unchecked', target_branch: 'develop' });
  assert.deepEqual(visto, [true, true, false, false, true, false]);
  assert.ok(gl.calls.some((c) => /merge_requests\?state=opened.*with_merge_status_recheck=true/.test(c)), 'le pide a GitLab que los recalcule, en la misma consulta');
});

test('qué issues cierra una MR (ítem 301): los abiertos, con su enlace; una consulta que se guarda, salvo si falla', async () => {
  const gl = project();
  gl.mr(5, 'feature', 'main');
  const { src } = connect(gl);
  await src.cycle();
  const pedidas = () => gl.calls.filter((c) => /closes_issues/.test(c)).length;
  assert.equal(pedidas(), 0, 'no sale sola');
  const issue = (iid, more = {}) => ({ iid, title: `Issue ${iid}`, state: 'opened', web_url: `${WEB}/-/work_items/${iid}`, ...more });
  gl.closes = { status: 500, body: {} };
  await assert.rejects(src.closesIssues(5));
  gl.closes = { body: [issue(1, { title: ' con\n saltos ' }), issue(2, { state: 'closed' }), issue(3, { web_url: 'https://gitlab.com/otro/repo/-/issues/3' }), issue(4, { web_url: 'javascript:alert(1)' }), { id: 'JIRA-1', title: 'De Jira' }, null, issue(6, { web_url: `${WEB.replace('https', 'http')}/issues/6` }), issue(7)] };
  const r = await src.closesIssues(5);
  assert.deepEqual(JSON.parse(JSON.stringify(r)), {
    list: [
      { number: 1, title: 'con saltos', repo: '', url: `${WEB}/-/work_items/1` },
      { number: 3, title: 'Issue 3', repo: 'otro/repo', url: 'https://gitlab.com/otro/repo/-/issues/3' },
      { number: 6, title: 'Issue 6', repo: '', url: `${WEB}/issues/6` },
    ],
    total: 4,
  });
  await src.closesIssues(5);
  assert.equal(pedidas(), 2, 'el fallo no se guardó y la respuesta sí');
  assert.equal(await src.closesIssues(99), null, 'una MR que no está abierta no se pregunta');
  src.closes.clear();
  gl.closes = { status: 403, body: { message: '403 Forbidden' } };
  assert.equal(await src.closesIssues(5), null);
  await src.closesIssues(5);
  assert.equal(pedidas(), 3, 'sin permiso no se insiste');
});

test('merge trains (ítem 248): el puesto de cada MR entre las de su rama de destino y su estado, aunque la lista de MRs no cambie', async () => {
  const gl = project();
  gl.extra = { merge_trains_enabled: true };
  gl.tokens.set('glpat-bueno', ['read_api']);
  gl.expect = 'glpat-bueno';
  gl.mr(5, 'feature', 'main');
  gl.mr(6, 'feature', 'main');
  gl.mr(7, 'feature', 'prod');
  gl.mr(8, 'feature', 'main');
  const car = (id, iid, target, status, ci) => ({ id, merge_request: { iid }, target_branch: target, status, merged_at: null, pipeline: ci ? { status: ci } : null });
  // desordenadas y de dos trenes, como las puede dar GitLab
  gl.trains = { body: [car(12, 6, 'main', 'fresh', 'running'), car(10, 5, 'main', 'fresh', 'success'), car(11, 7, 'prod', 'idle'), null, { id: 'x' }] };
  const { src } = connect(gl, { token: 'glpat-bueno' });
  const pedidas = () => gl.calls.filter((c) => /merge_trains/.test(c));
  const seats = () => [5, 6, 7, 8].map((n) => { const q = src.data.pulls.get(n).queue; return q ? `${q.position} ${q.state}` : ''; });
  await src.cycle();
  assert.deepEqual(seats(), ['1 MERGEABLE', '2 AWAITING_CHECKS', '1 QUEUED', '']);
  assert.equal(pedidas().length, 1);
  assert.match(pedidas()[0], /scope=active&sort=asc/);

  // la primera se fusiona fuera de la lista: el tren avanza y la lista de MRs responde 304
  gl.trains = { body: [car(12, 6, 'main', 'stale', 'failed')] };
  src.lastPoll.pulls = 0;
  await src.cycle();
  assert.deepEqual(seats(), ['', '1 QUEUED', '', ''], 'un pipeline viejo (stale) no dice el estado');

  // un fallo pasajero deja lo último que se supo, y sin permiso no se insiste
  gl.trains = { status: 500, body: {} };
  src.lastPoll.pulls = 0;
  await src.cycle();
  assert.equal(seats()[1], '1 QUEUED');
  gl.trains = { status: 403, body: { message: '403 Forbidden' } };
  src.lastPoll.pulls = 0;
  await src.cycle();
  assert.deepEqual(seats(), ['', '', '', '']);
  const n = pedidas().length;
  src.lastPoll.pulls = 0;
  await src.cycle();
  assert.equal(pedidas().length, n);
});

test('merge trains (ítem 248): ni una consulta sin token, sin trenes en el proyecto o sin MRs abiertas', async () => {
  for (const [extra, token, mrs] of [[{ merge_trains_enabled: true }, '', 1], [{ merge_trains_enabled: false }, 'glpat-bueno', 1], [{}, 'glpat-bueno', 1], [{ merge_trains_enabled: true }, 'glpat-bueno', 0]]) {
    const gl = project();
    gl.extra = extra;
    gl.tokens.set('glpat-bueno', ['read_api']);
    gl.expect = token || undefined;
    gl.trains = { body: [] };
    if (mrs) gl.mr(5, 'feature', 'main');
    const { src } = connect(gl, { token });
    await src.cycle();
    assert.equal(src.data.pulls.size, mrs);
    assert.equal(gl.calls.filter((c) => /merge_trains/.test(c)).length, 0);
  }
});

test('en vivo: push, rama nueva, MR abierta y fusionada, force-push y rama borrada', async () => {
  const gl = project();
  const { src, updates, errors } = connect(gl);
  await src.cycle();

  gl.push('main', 'm4', 'm3');
  gl.push('fix/x', 'x1', 'm4');
  gl.mr(6, 'fix/x', 'main');
  src.lastPoll.pulls = 0;
  await src.cycle();
  assert.deepEqual(errors, []);
  const live = acts(updates);
  assert.deepEqual(live.find((a) => a.kind === 'push'), { kind: 'push', key: 'act.pushNew', branch: 'main', url: `${WEB}/-/commit/m4` });
  assert.deepEqual(live.find((a) => a.kind === 'branch-create'), { kind: 'branch-create', key: 'act.branchCreated', branch: 'fix/x', url: `${WEB}/-/tree/fix/x` });
  assert.equal(live.find((a) => a.kind === 'pr-open')?.key, 'act.mrOpened');

  // la MR se fusiona: deja de estar abierta y en la lista de todas aparece fusionada
  Object.assign(gl.mrs.find((m) => m.iid === 6), { state: 'merged', merged_by: { username: 'bea', name: 'Bea', avatar_url: 'https://gitlab.com/uploads/bea.png' }, updated_at: new Date(Date.now() + 1000).toISOString() });
  gl.push('main', 'm5', 'm4', 'x1');
  // y alguien reescribe feature desde m4
  gl.push('feature', 'f9', 'm4');
  src.lastPoll.pulls = 0;
  await src.cycle();
  const later = acts(updates);
  const merged = later.find((a) => a.kind === 'pr-merge');
  assert.equal(merged?.key, 'act.mrMergedInto');
  assert.equal(Array.from(updates.at(-1).activities).find((a) => a.kind === 'pr-merge').actor.avatar, 'https://gitlab.com/uploads/bea.png');
  assert.equal(later.find((a) => a.kind === 'merge')?.branch, 'main');
  assert.deepEqual(later.find((a) => a.kind === 'force'), { kind: 'force', key: 'act.force', branch: 'feature', url: `${WEB}/-/commits/feature` });

  gl.branches.delete('fix/x');
  await src.cycle();
  assert.deepEqual(acts(updates).filter((a) => a.kind.startsWith('branch-delete')).map((a) => a.branch), ['fix/x']);
  assert.ok(!gl.calls.some((c) => c.startsWith(PROJECT + '/repository/commits?')));
});

test('CI: el estado del pipeline de la cabeza va a data.ci, una consulta por rama que se movió, y el rojo de la rama por defecto avisa', async () => {
  const gl = project();
  gl.pipelines.push({ ref: 'main', sha: 'm3', status: 'success' });
  const { src, updates, errors } = connect(gl);
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.equal(src.data.ci.get('main'), 'success');
  const asked = () => gl.calls.filter((c) => c.startsWith(PROJECT + '/pipelines')).length;
  assert.equal(asked(), 2, 'la por defecto y `feature`, del resto');
  await src.cycle();
  assert.equal(asked(), 2, 'la misma cabeza no se vuelve a preguntar');

  // un push sin pipeline todavía: sin estado; después corre y falla
  gl.push('main', 'm4', 'm3');
  await src.cycle();
  assert.equal(src.data.ci.get('main'), undefined);
  gl.pipelines.push({ ref: 'main', sha: 'm4', status: 'running' });
  await src.cycle();
  assert.equal(src.data.ci.get('main'), 'pending');
  gl.pipelines.push({ ref: 'main', sha: 'm4', status: 'failed' });
  await src.cycle();
  assert.equal(src.data.ci.get('main'), 'failure');
  assert.ok(acts(updates).some((a) => a.kind === 'ci-fail' && a.branch === 'main'));
  const n = asked();
  await src.cycle();
  assert.equal(asked(), n);
  assert.ok(gl.calls.filter((c) => c.startsWith(PROJECT + '/pipelines')).every((c) => c.includes('per_page=1')));
});

test('CI: una rama con MR abierta también; un proyecto sin pipelines (403) deja de preguntar; privado sin token no pregunta', async () => {
  const gl = project();
  gl.push('fix/x', 'x1', 'm3');
  gl.mr(6, 'fix/x', 'main');
  gl.pipelines.push({ ref: 'fix/x', sha: 'x1', status: 'canceled' }, { ref: 'main', sha: 'm3', status: 'skipped' });
  const { src } = connect(gl);
  await src.cycle();
  assert.equal(src.data.ci.get('fix/x'), 'failure');
  assert.equal(src.data.ci.get('main'), undefined);

  const off = project();
  off.noPipelines = true;
  const b = connect(off);
  await b.src.cycle();
  await b.src.cycle();
  assert.equal(off.calls.filter((c) => c.startsWith(PROJECT + '/pipelines')).length, 1);
  assert.equal(b.src.data.ci.size, 0);

  const priv = project();
  priv.visibility = 'private';
  priv.pipelines.push({ ref: 'main', sha: 'm3', status: 'success' });
  priv.tokens.set('glpat-x', { read_api: true });
  const noTok = connect(priv);
  noTok.src.data.repo.private = true;
  await noTok.src.syncCiGitlab([], true);
  assert.equal(priv.calls.filter((c) => c.startsWith(PROJECT + '/pipelines')).length, 0);
});

test('CI: el resto de las ramas también, con tope propio por ciclo y solo entre las 20 más recientes', async () => {
  const gl = project();
  for (let i = 0; i < 5; i++) {
    gl.push('r' + i, 'r' + i + 'x', 'm3');
    gl.pipelines.push({ ref: 'r' + i, sha: 'r' + i + 'x', status: 'success' });
  }
  gl.pipelines.push({ ref: 'main', sha: 'm3', status: 'success' });
  const { src, errors } = connect(gl);
  const asked = () => gl.calls.filter((c) => c.startsWith(PROJECT + '/pipelines')).length;
  await src.cycle();
  assert.deepEqual(errors, []);
  const others = () => [...src.data.ci.keys()].filter((k) => k !== 'main').length;
  assert.ok(asked() <= 3, 'la por defecto y como mucho 2 del resto por ciclo');
  const first = others();
  assert.ok(first >= 1 && first <= 2);
  for (let i = 0; i < 6; i++) await src.cycle();
  assert.equal(others(), 5, 'en unos ciclos todas llevan su marca');
  const n = asked();
  await src.cycle();
  assert.equal(asked(), n, 'una cabeza ya resuelta no se vuelve a preguntar');
});

test('un proyecto que no existe (o es privado) lo dice y no insiste', async () => {
  const gl = fakeGitLab();
  gl.override = (path) => (path === PROJECT ? { status: 404, body: { message: '404 Project Not Found' } } : null);
  const { src, errors } = connect(gl);
  await src.cycle();
  assert.equal(errors.length, 1);
  assert.equal(errors[0].message.key, 'err.notFoundGitlab');
  assert.equal(errors[0].nextAt, null);
  assert.equal(src.running, false);
});

test('con un token, un proyecto privado carga, y el token va en cada consulta', async () => {
  const gl = project();
  gl.visibility = 'private';
  gl.mr(5, 'feature', 'main');
  // sin token, gitlab.com lo esconde: 404, como un proyecto que no existe
  let { src, errors } = connect(gl);
  await src.cycle();
  assert.equal(errors[0]?.message.key, 'err.notFoundGitlab');

  gl.tokens.set('glpat-bueno', ['read_api']);
  gl.expect = 'glpat-bueno';
  gl.calls.length = 0;
  ({ src, errors } = connect(gl, { token: 'glpat-bueno' }));
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.equal(src.data.repo.private, true);
  assert.equal(src.data.repo.openIssues, 4, 'los issues abiertos salen de la consulta del proyecto');
  assert.equal(src.data.repo.stars, 11, 'las estrellas salen de la consulta del proyecto');
  assert.deepEqual(JSON.parse(JSON.stringify(src.data.repo.topics)), [{ name: 'Diseño web', url: 'https://gitlab.com/explore/projects/topics/Dise%C3%B1o%20web?sort=stars_desc' }]);
  assert.equal(src.data.repo.forks, 6, 'los forks también');
  assert.deepEqual([...src.data.branches.keys()].sort(), ['feature', 'main']);
  for (const sha of ['m1', 'm2', 'm3', 'f1', 'f2']) assert.ok(src.data.commits.has(sha), `falta ${sha}`);
  assert.ok(src.data.pulls.has(5));
  assert.ok(gl.calls.length > 4);
  assert.equal(src.token, '', 'el token de GitLab no ocupa el lugar del de GitHub');
});

test('un token que no vale, o sin el permiso read_api, lo dice y no insiste', async () => {
  for (const [token, scopes] of [['glpat-viejo', null], ['glpat-corto', ['read_user']]]) {
    const gl = project();
    if (scopes) gl.tokens.set(token, scopes);
    gl.expect = token;
    const { src, errors } = connect(gl, { token });
    await src.cycle();
    assert.equal(errors.length, 1, token);
    assert.equal(errors[0].message.key, 'err.authGitlab', token);
    assert.equal(errors[0].nextAt, null, token);
    assert.equal(src.running, false, token);
  }
});

test('si GitLab pide bajar el ritmo (429), espera un minuto', async () => {
  const gl = project();
  const { src, errors } = connect(gl);
  gl.override = (path) => (path.includes('/repository/branches') ? { status: 429, body: { message: 'Retry later' } } : null);
  await src.cycle();
  assert.equal(errors.length, 1);
  assert.equal(errors[0].message.key, 'err.rateGitlab');
  const wait = errors[0].nextAt - Date.now();
  assert.ok(wait > 55000 && wait < 70000, `espera ${wait} ms`);
});

test('una historia más corta que la profundidad también carga', async () => {
  const gl = fakeGitLab();
  gl.push('main', 'a1');
  gl.push('main', 'a2', 'a1');
  const { src, errors } = connect(gl);
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.ok(src.data.branches.has('main'));
  assert.ok(src.data.commits.has('a1') && src.data.commits.has('a2'));
  assert.deepEqual(gl.misses, [], 'no pide pasos que no existen');
});

test('con más de 100 ramas: la primera página en cada ciclo, y el listado entero cada tanto', async () => {
  const gl = project();
  for (let i = 0; i < 130; i++) gl.push(`topic/${i}`, `t${i}`, 'm3');
  const { src, updates } = connect(gl, { filter: 'topic/1' }); // solo algunas, para no traer 130 historias
  await src.cycle();
  const pages = (from) => gl.calls.slice(from).filter((c) => c.includes('/repository/branches')).map((c) => new URL('http://x' + c).searchParams.get('page'));
  assert.deepEqual(pages(0), ['1', '2']);
  assert.equal(src.data.totalBranches, 132);

  // la rama más vieja (en la segunda página) se borra: entre listados enteros todavía no se nota
  gl.branches.delete('topic/1');
  let from = gl.calls.length;
  await src.cycle();
  assert.deepEqual(pages(from), ['1']);
  assert.ok(src.data.branches.has('topic/1'));

  src.fullAt = Date.now() - 4 * 60000; // pasó el tiempo: toca el listado entero
  from = gl.calls.length;
  await src.cycle();
  assert.deepEqual(pages(from), ['1', '2']);
  assert.ok(!src.data.branches.has('topic/1'));
  assert.deepEqual(acts(updates).filter((a) => a.kind.startsWith('branch-delete')).map((a) => a.branch), ['topic/1']);
});

test('archivos: lo que cambió cada rama, con sus líneas, para el modo galaxias', async () => {
  const gl = project();
  const { src } = connect(gl);
  await src.cycle();
  const out = await src.files({ name: 'feature', sha: 'f2', isDefault: false });
  assert.equal(out.kind, 'diff');
  assert.equal(out.base, 'main');
  assert.deepEqual(JSON.parse(JSON.stringify(out.files)), [{ path: 'src/app.js', status: 'modified', add: 2, del: 1, from: null, url: `${WEB}/-/blob/f2/src/app.js` }]);
});

test('eventos del proyecto: issues, comentarios y tags al panel, sin repetir lo que ya ven las ramas y las MRs', async () => {
  const gl = project();
  gl.event({ action_name: 'opened', target_type: 'Issue', target_iid: 3, target_title: 'Se rompe' });
  gl.event({ action_name: 'pushed to', push_data: { ref_type: 'branch', ref: 'main', action: 'pushed', commit_count: 2 } });
  gl.event({ action_name: 'opened', target_type: 'MergeRequest', target_iid: 5, target_title: 'MR 5' });
  gl.event({ action_name: 'pushed new', push_data: { ref_type: 'tag', ref: 'v1.0', action: 'created' } });
  const { src, updates, errors } = connect(gl);
  await src.cycle();
  assert.deepEqual(errors, []);
  const first = Array.from(updates[0].activities, (a) => ({ kind: a.kind, key: a.title?.key, url: a.url ?? null, login: a.actor?.login }));
  assert.deepEqual(
    first.filter((a) => ['issue-open', 'tag'].includes(a.kind)),
    [
      { kind: 'issue-open', key: 'act.issueOpened', url: `${WEB}/-/issues/3`, login: 'ana' },
      { kind: 'tag', key: 'act.tagCreated', url: `${WEB}/-/tags/v1.0`, login: 'ana' },
    ],
    'el historial del feed, de más antiguo a más nuevo',
  );
  assert.ok(!first.some((a) => a.kind === 'push' || a.kind === 'pr-open'), 'pushes y MRs son de la comparación, no del feed');
  assert.equal(Array.from(updates[0].activities).find((a) => a.kind === 'issue-open').actor.avatar, 'https://gitlab.com/uploads/ana.png');

  // un ciclo sin que venza el feed no lo consulta; al vencer, solo lo nuevo
  const calls = () => gl.calls.filter((c) => c.startsWith(PROJECT + '/events')).length;
  await src.cycle();
  assert.equal(calls(), 1);
  gl.event({ action_name: 'commented on', target_type: 'Note', target_id: 900, note: { noteable_type: 'MergeRequest', noteable_iid: 5, body: 'Se ve bien\nresto' } });
  gl.event({ action_name: 'commented on', target_type: 'Note', target_id: 901, note: { noteable_type: 'Issue', noteable_iid: 3, body: 'Ya lo vi' } });
  gl.event({ action_name: 'approved', target_type: 'MergeRequest', target_iid: 5, target_title: 'MR 5' });
  gl.event({ action_name: 'closed', target_type: 'Issue', target_iid: 3, target_title: 'Se rompe' });
  gl.event({ action_name: 'created', target_type: 'Milestone', target_title: 'v2' });
  src.lastPoll.events = 0;
  await src.cycle();
  assert.equal(calls(), 2);
  const live = Array.from(updates.at(-1).activities, (a) => ({ kind: a.kind, key: a.title?.key, url: a.url ?? null, detail: a.detail ?? null }));
  assert.deepEqual(live, [
    { kind: 'comment', key: 'act.commentMr', url: `${WEB}/-/merge_requests/5#note_900`, detail: 'Se ve bien' },
    { kind: 'comment', key: 'act.commentIssue', url: `${WEB}/-/issues/3#note_901`, detail: 'Ya lo vi' },
    { kind: 'review-ok', key: 'act.mrApproved', url: `${WEB}/-/merge_requests/5`, detail: 'MR 5' },
    { kind: 'issue-close', key: 'act.issueClosed', url: `${WEB}/-/issues/3`, detail: 'Se rompe' },
  ]);
  src.lastPoll.events = 0;
  await src.cycle();
  assert.equal(updates.at(-1).activities.length, 0, 'lo ya visto no vuelve');
});

test('eventos: si el feed no se puede leer, el resto del ciclo sigue; un 429 sí se respeta', async () => {
  const gl = project();
  gl.override = (path) => (path.startsWith(PROJECT + '/events') ? { status: 500, body: { message: '500 Internal Server Error' } } : null);
  const { src, updates, errors } = connect(gl);
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.deepEqual([...src.data.branches.keys()].sort(), ['feature', 'main']);
  assert.equal(updates.length, 1);
  gl.override = (path) => (path.startsWith(PROJECT + '/events') ? { status: 429, body: { message: 'Retry later' } } : null);
  src.lastPoll.events = 0;
  await src.cycle();
  assert.equal(errors.length, 1, 'un 429 corta el ciclo, como en cualquier consulta');
});

test('los cambios de un commit: la comparación con su padre y, el primero, su propio diff; sin el listado bloqueado', async () => {
  const gl = project();
  gl.override = (path) => {
    if (path.startsWith(PROJECT + '/repository/commits/m1/diff'))
      return { body: [{ new_path: 'README.md', old_path: 'README.md', new_file: true, deleted_file: false, renamed_file: false, diff: '@@ -0,0 +1 @@\n+hola\n' }] };
    if (path.startsWith(PROJECT + '/repository/compare?from=f1&to=f2&straight=true'))
      return {
        body: {
          commits: [],
          diffs: [
            { new_path: 'src/b.js', old_path: 'src/a.js', new_file: false, deleted_file: false, renamed_file: true, diff: '@@ -1,2 +1,2 @@\n-x\n+y\n z\n' },
            { new_path: 'img.png', old_path: 'img.png', new_file: false, deleted_file: false, renamed_file: false, diff: 'Binary files a/img.png and b/img.png differ\n' },
            { new_path: 'old.txt', old_path: 'old.txt', new_file: false, deleted_file: true, renamed_file: false, diff: '' },
          ],
          compare_timeout: false,
        },
      };
    return null;
  };
  const { src } = connect(gl);
  await src.cycle();
  const out = await src.commitDiff('f2');
  assert.deepEqual(JSON.parse(JSON.stringify(out.files)), [
    { path: 'src/b.js', from: 'src/a.js', status: 'renamed', add: 1, del: 1, binary: false, patch: '@@ -1,2 +1,2 @@\n-x\n+y\n z', url: `${WEB}/-/blob/f2/src/b.js` },
    { path: 'img.png', from: null, status: 'modified', add: 0, del: 0, binary: true, patch: null, url: `${WEB}/-/blob/f2/img.png` },
    { path: 'old.txt', from: null, status: 'removed', add: 0, del: 0, binary: false, patch: null, url: null },
  ]);
  const first = await src.commitDiff('m1');
  assert.deepEqual(Array.from(first.files, (f) => [f.path, f.status, f.add]), [['README.md', 'added', 1]]);
  assert.ok(!gl.calls.some((c) => /\/repository\/commits(\?|$)/.test(c)), 'nunca el listado de commits');
  assert.equal(src.diffCheap(), true);
});

test('un GitLab propio: todo sale de su host, el token va solo a él, y sin https vuelve a gitlab.com', async () => {
  for (const web of ['https://gitlab.miempresa.com', 'https://git.empresa.com/gitlab']) {
    const gl = project();
    gl.web = web;
    gl.visibility = 'private';
    gl.tokens.set('tok', ['read_api']);
    gl.expect = 'tok';
    const { src, updates, errors } = connect(gl, { token: 'tok', webUrl: web });
    await src.cycle();
    assert.deepEqual(errors, [], web);
    assert.equal(updates.length, 1, web);
    assert.equal(src.data.repo.url, web + '/g/sub/p');
    assert.equal(src.link('commit', 'abc'), web + '/g/sub/p/-/commit/abc');
    assert.ok(gl.calls.length > 0 && gl.misses.length === 0, web);
  }
  const GB = load(fakeGitLab());
  for (const bad of ['http://gitlab.miempresa.com', 'ftp://x', 'no es una url', 'https://u:p@gitlab.miempresa.com']) {
    assert.equal(GB.GitLabSource.endpoints(bad), null, bad);
    const src = new GB.GitLabSource({ path: 'g/p', token: 'secreto', webUrl: bad });
    assert.equal(src.ep.api, 'https://gitlab.com/api/v4', 'una dirección que no sirve no lleva el token a otro lado: queda gitlab.com');
  }
  assert.equal(GB.GitLabSource.endpoints('https://gitlab.miempresa.com/').api, 'https://gitlab.miempresa.com/api/v4');
});

test('un GitLab propio no muestra avatares (su host no está en img-src); gitlab.com sí', async () => {
  const GB = load(fakeGitLab());
  const own = new GB.GitLabSource({ path: 'g/p', webUrl: 'https://gitlab.miempresa.com' });
  assert.equal(own.person({ username: 'a', avatar_url: 'https://gitlab.com/uploads/a.png' }).avatar, null);
  assert.equal(new GB.GitLabSource({ path: 'g/p' }).person({ username: 'a', avatar_url: 'https://gitlab.com/uploads/a.png' }).avatar, 'https://gitlab.com/uploads/a.png');
});

test('mapPull: los revisores y los asignados de un MR, para el filtro por persona del Launchpad', () => {
  const GB = load(fakeGitLab());
  const src = new GB.GitLabSource({ path: 'g/p' });
  const m = src.mapPull({ iid: 4, title: 't', source_branch: 'f', target_branch: 'main', author: { username: 'ana' }, created_at: '2026-10-01T00:00:00Z', reviewers: [{ username: 'beto' }, {}], assignees: [{ username: 'carla' }] });
  assert.deepEqual([...m.requested], ['beto']);
  assert.deepEqual([...m.assignees], ['carla']);
  assert.deepEqual([...src.mapPull({ iid: 5, title: 't' }).requested], [], 'sin listas, vacías');
});

test('el filtro por autor funciona sobre los datos de esta fuente: deja la rama de quien escribió y quita la de nadie', async () => {
  const gl = project();
  gl.mr(5, 'feature', 'main');
  const { src } = connect(gl);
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

test('parseRepo reconoce las URL de un GitLab propio (https y ssh), y sin él no las toma por GitLab', async () => {
  const GB = load(fakeGitLab());
  const plain = (x) => (x ? { ...x } : x);
  const want = { host: 'gitlab', owner: 'grupo/sub', name: 'proyecto' };
  assert.equal(GB.U.parseRepo('https://git.miempresa.com/grupo/sub/proyecto'), null, 'sin ?gitlab= no es de nadie');
  GB.U.gitlabBase = 'https://git.miempresa.com';
  assert.deepEqual(plain(GB.U.parseRepo('https://git.miempresa.com/grupo/sub/proyecto')), want);
  assert.deepEqual(plain(GB.U.parseRepo('https://git.miempresa.com/grupo/sub/proyecto/-/tree/main')), want);
  assert.deepEqual(plain(GB.U.parseRepo('git@git.miempresa.com:grupo/sub/proyecto.git')), want);
  assert.equal(GB.U.parseRepo('https://git.miempresa.com/solo'), null);
  assert.equal(GB.U.parseRepo('https://otro.com/grupo/proyecto'), null, 'otro host no entra');
  assert.equal(GB.U.parseRepo('https://git.miempresa.com.evil.com/grupo/proyecto'), null, 'un host que solo empieza igual no entra');
  assert.deepEqual(plain(GB.U.parseRepo('https://gitlab.com/grupo/proyecto')), { host: 'gitlab', owner: 'grupo', name: 'proyecto' }, 'gitlab.com sigue');
  GB.U.gitlabBase = 'https://host.example.com/gitlab';
  assert.deepEqual(plain(GB.U.parseRepo('https://host.example.com/gitlab/g/p')), { host: 'gitlab', owner: 'g', name: 'p' });
});

test('un GitLab propio muestra avatares solo si se piden (escritorio suma su host a img-src)', async () => {
  const GB = load(fakeGitLab());
  const u = { username: 'a', avatar_url: 'https://gitlab.miempresa.com/uploads/a.png' };
  const web = new GB.GitLabSource({ path: 'g/p', webUrl: 'https://gitlab.miempresa.com' });
  assert.equal(web.person(u).avatar, null);
  const desk = new GB.GitLabSource({ path: 'g/p', webUrl: 'https://gitlab.miempresa.com', avatars: true });
  assert.equal(desk.person(u).avatar, u.avatar_url);
  assert.equal(desk.person({ username: 'a', avatar_url: 'https://www.gravatar.com/avatar/x' }).avatar, null, 'solo los de su host');
});

test('un grupo de GitLab entero: una consulta, con subgrupos, sin forks ni archivados, y el token solo a GitLab', async () => {
  const gl = fakeGitLab();
  gl.groups = {
    'gitlab-org': [
      { path_with_namespace: 'gitlab-org/ci/runner', last_activity_at: '2026-10-02T00:00:00Z', visibility: 'public' },
      { path_with_namespace: 'gitlab-org/viejo', archived: true, visibility: 'public' },
      { path_with_namespace: 'gitlab-org/copia', forked_from_project: { id: 1 }, visibility: 'public' },
      { path_with_namespace: 'gitlab-org/interno', last_activity_at: '2026-10-01T00:00:00Z', visibility: 'private' },
    ],
  };
  gl.tokens.set('tok', ['read_api']);
  gl.expect = 'tok';
  const GB = load(gl);
  const list = Array.from(await GB.GitLabSource.groupProjects('gitlab-org', { token: 'tok' }), (r) => ({ ...r }));
  assert.deepEqual(list, [
    { host: 'gitlab', owner: 'gitlab-org/ci', name: 'runner', pushedAt: '2026-10-02T00:00:00Z', private: false },
    { host: 'gitlab', owner: 'gitlab-org', name: 'interno', pushedAt: '2026-10-01T00:00:00Z', private: true },
  ]);
  assert.equal(gl.calls.length, 1, 'una sola consulta');
  assert.match(gl.groupQuery, /include_subgroups=true/);
  assert.match(gl.groupQuery, /order_by=last_activity_at/);
  await assert.rejects(() => GB.GitLabSource.groupProjects('nadie', { token: 'tok' }), (err) => err.kind === 'notfound');
  const own = fakeGitLab('https://gitlab.miempresa.com');
  own.groups = { eq: [{ path_with_namespace: 'eq/api', visibility: 'public' }] };
  assert.equal((await load(own).GitLabSource.groupProjects('eq', { webUrl: 'https://gitlab.miempresa.com' })).length, 1);
  assert.ok(own.calls.every((c) => c.startsWith('/groups/eq/projects')), 'a la instancia propia');
});

test('parseGroup entiende group:ruta y las URL de grupos, y no confunde un repo ni un usuario de GitHub', async () => {
  const GB = load(fakeGitLab());
  const g = (x) => GB.U.parseGroup(x)?.group ?? null;
  assert.equal(g('group:gitlab-org'), 'gitlab-org');
  assert.equal(g('group:gitlab-org/ci-cd/'), 'gitlab-org/ci-cd');
  assert.equal(g('https://gitlab.com/groups/gitlab-org'), 'gitlab-org');
  assert.equal(g('https://gitlab.com/groups/gitlab-org/ci/-/issues'), 'gitlab-org/ci');
  for (const bad of ['group:', 'group:../x', 'gitlab-org', 'org:acme', '@ana', 'https://gitlab.com/gitlab-org/gitlab', 'https://evil.com/groups/x']) assert.equal(g(bad), null, bad);
  GB.U.gitlabBase = 'https://gitlab.miempresa.com';
  assert.equal(g('https://gitlab.miempresa.com/groups/eq'), 'eq');
});

/* ---------- editar un archivo (js/editor.js) ---------- */

test('editar: lee el archivo de la rama (su huella es el último commit que lo tocó) y escribe con PUT, o POST si es nuevo', async () => {
  const gl = project();
  gl.expect = 'glpat-w';
  gl.tokens.set('glpat-w', ['api']);
  const sent = [];
  gl.override = (path, opts) => {
    if (path === `${PROJECT}/repository/files/src%2Fapp.js?ref=feature`) return { body: { file_path: 'src/app.js', encoding: 'base64', content: Buffer.from('const a = 1;\n').toString('base64'), last_commit_id: 'f2', blob_id: 'b1' } };
    if (opts.method === 'PUT' || opts.method === 'POST') {
      sent.push({ path, method: opts.method, auth: opts.headers?.Authorization, body: JSON.parse(opts.body) });
      return { status: opts.method === 'POST' ? 201 : 200, body: { file_path: 'x', branch: 'feature' } };
    }
    return null;
  };
  const { src } = connect(gl, { token: 'glpat-w' });
  assert.equal(src.canEdit(), true);
  assert.equal(src.givesReviews(), true, 'sus eventos traen las aprobaciones: la salud parte el tiempo de ciclo');
  assert.equal(src.canWrite(), null);
  const f = await src.readFile({ path: 'src/app.js', ref: 'feature' });
  assert.deepEqual([f.text, f.sha, f.binary], ['const a = 1;\n', 'f2', false]);
  assert.equal((await src.readFile({ path: 'nuevo.txt', ref: 'feature' })).missing, true);
  const out = await src.writeFile({ path: 'src/app.js', branch: 'feature', text: 'const a = 2;\n', message: 'Actualiza src/app.js', sha: 'f2' });
  assert.deepEqual({ ...out }, { sha: null, blob: null }, 'GitLab no dice el commit: el editor vuelve a leer');
  await src.writeFile({ path: 'docs/nuevo.md', branch: 'feature', text: '# Nuevo\n', message: 'Crea docs/nuevo.md' });
  assert.deepEqual(
    sent.map((x) => [x.method, x.path, x.auth, x.body.branch, x.body.encoding, Buffer.from(x.body.content, 'base64').toString(), x.body.commit_message, x.body.last_commit_id ?? null]),
    [
      ['PUT', `${PROJECT}/repository/files/src%2Fapp.js`, 'Bearer glpat-w', 'feature', 'base64', 'const a = 2;\n', 'Actualiza src/app.js', 'f2'],
      ['POST', `${PROJECT}/repository/files/docs%2Fnuevo.md`, 'Bearer glpat-w', 'feature', 'base64', '# Nuevo\n', 'Crea docs/nuevo.md', null],
    ],
  );
});

test('editar: sin token no escribe; un token que no puede (403) o un archivo que cambió (400) se dicen', async () => {
  const gl = project();
  gl.visibility = 'public';
  const anon = connect(gl).src;
  assert.equal(anon.canWrite(), 'editor.noToken');
  await assert.rejects(anon.writeFile({ path: 'a', branch: 'main', text: '', message: 'm' }), (err) => err.editKind === 'noToken');
  gl.expect = 'glpat-r';
  gl.tokens.set('glpat-r', ['read_api']);
  let reply = null;
  gl.override = (path, opts) => (opts.method ? reply : null);
  const { src } = connect(gl, { token: 'glpat-r' });
  reply = { status: 403, body: { message: '403 Forbidden' } };
  await assert.rejects(src.writeFile({ path: 'a', branch: 'main', text: 'x', message: 'm', sha: 's' }), (err) => err.editKind === 'perm');
  reply = { status: 400, body: { message: 'You are attempting to update a file that has changed since you started editing it.' } };
  await assert.rejects(src.writeFile({ path: 'a', branch: 'main', text: 'x', message: 'm', sha: 's' }), (err) => err.editKind === 'conflict');
});

/* OpenSSF Scorecard de gitlab.com (ítem 225): la API de Scorecard también da el puntaje de los proyectos públicos de
   gitlab.com que analiza cada semana. Lo mismo que en GitHub: solo al abrir la salud y una vez por pestaña, sin el
   token, sin cookies y sin referer, con la ruta que da la API de GitLab (Scorecard distingue mayúsculas). Su ruta es
   /projects/{plataforma}/{dueño}/{repo}, de un segmento cada uno (leído en ossf/scorecard-infra, api/openapi.yaml):
   un proyecto de un subgrupo no tiene dónde preguntarse, y la salud lo dice sin consultar. */

/** api.scorecard.dev simulada sobre la API falsa de GitLab: `reply` (un objeto fijo o una función de la URL) da
    `{ status, body }`. Devuelve las consultas que recibió, con sus opciones. Va antes de `connect`. */
function withScorecard(gl, reply) {
  const asked = [];
  const gitlab = gl.fetch;
  gl.fetch = async (url, opts = {}) => {
    if (!String(url).startsWith('https://api.scorecard.dev/')) return gitlab(url, opts);
    asked.push({ url, opts });
    const r = typeof reply === 'function' ? reply(url) : reply;
    const status = r.status ?? 200;
    const body = typeof r.body === 'string' ? r.body : r.body == null ? '' : JSON.stringify(r.body);
    return { status, ok: status >= 200 && status < 300, headers: { get: () => null }, text: async () => body };
  };
  return asked;
}
const SCORECARD = { date: '2026-11-15T03:12:40Z', repo: { name: 'gitlab.com/Grupo/Proyecto' }, score: 4.6, checks: [{ name: 'Maintained', score: 10, reason: '30 commit(s) found' }, { name: 'Code-Review', score: 2, reason: 'Found 4/20 approved changesets' }, { name: 'Packaging', score: -1, reason: 'packaging workflow not detected' }] };
/** El proyecto como lo da la API de GitLab, con otra ruta (movido o escrito con otras mayúsculas) y su visibilidad
    (null: la respuesta no la trae, y el proyecto es público). */
const projectAs = (gl, path_with_namespace, visibility = 'public') => {
  gl.visibility = visibility ?? 'public';
  gl.override = (p) => (p === PROJECT ? { body: { id: 7, path_with_namespace, default_branch: 'main', web_url: `${gl.web}/${path_with_namespace}`, ...(visibility == null ? {} : { visibility }) } } : null);
};

test('Scorecard: un proyecto público de gitlab.com, al pedirlo y una vez por pestaña, con la ruta de GitLab, sin token, cookies ni referer', async () => {
  const gl = project();
  projectAs(gl, 'Grupo/Proyecto');
  gl.tokens.set('glpat-x', ['read_api']);
  gl.expect = 'glpat-x';
  const asked = withScorecard(gl, { body: SCORECARD });
  const { src, errors } = connect(gl, { token: 'glpat-x' });
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.equal(asked.length, 0, 'sin abrir el panel no se consulta');
  const [a, b] = await Promise.all([src.syncScorecard(), src.syncScorecard()]);
  assert.deepEqual([a, b], [true, false], 'dos aperturas seguidas: una sola consulta en vuelo');
  assert.equal(asked.length, 1);
  assert.equal(asked[0].url, 'https://api.scorecard.dev/projects/gitlab.com/Grupo/Proyecto', 'la ruta que da la API de GitLab, no la escrita');
  assert.deepEqual(Object.keys(asked[0].opts.headers || {}), ['Accept'], 'el token de GitLab no sale a otro servicio');
  assert.equal(asked[0].opts.credentials, 'omit', 'sin cookies');
  assert.equal(asked[0].opts.referrerPolicy, 'no-referrer', 'sin la URL de la página, que lleva ?repo=');
  const sc = JSON.parse(JSON.stringify(src.data.scorecard));
  assert.equal(sc.state, 'ok');
  assert.equal(sc.score, 4.6);
  assert.deepEqual(sc.checks.map((c) => c.name), ['Maintained', 'Code-Review', 'Packaging']);
  assert.equal(await src.syncScorecard(), false, 'con la respuesta ya llegada, no se vuelve a preguntar');
  assert.equal(asked.length, 1);
  assert.ok(!gl.calls.some((c) => c.includes('scorecard')), 'nada de esto pasa por la API de GitLab');

  const none = project();
  projectAs(none, 'grupo/sin-analisis');
  const askedNone = withScorecard(none, { status: 404, body: '' });
  const c = connect(none);
  await c.src.cycle();
  assert.equal(await c.src.syncScorecard(), true);
  assert.equal(askedNone[0].url, 'https://api.scorecard.dev/projects/gitlab.com/grupo/sin-analisis');
  assert.deepEqual(JSON.parse(JSON.stringify(c.src.data.scorecard)), { state: 'none' }, 'sin análisis lo dice');
});

test('Scorecard: un proyecto privado, interno o de un GitLab propio no se consulta; el de un subgrupo lo dice sin consultar', async () => {
  const run = async (path, visibility, { token = '', web = '' } = {}) => {
    const gl = project();
    if (web) gl.web = web;
    projectAs(gl, path, visibility);
    if (token) {
      gl.tokens.set(token, ['read_api']);
      gl.expect = token;
    }
    const asked = withScorecard(gl, { body: SCORECARD });
    const { src, errors } = connect(gl, { token, webUrl: web });
    await src.cycle();
    assert.deepEqual(errors, [], `${path} (${visibility})`);
    return { src, asked, ran: await src.syncScorecard() };
  };
  for (const visibility of ['private', 'internal']) {
    const r = await run('grupo/proyecto', visibility, { token: 'glpat-x' });
    assert.equal(r.ran, false, visibility);
    assert.equal(r.asked.length, 0, `${visibility}: el nombre del proyecto no sale a un tercero`);
    assert.equal(r.src.data.scorecard, undefined, `${visibility}: la salud no muestra la sección`);
  }
  const own = await run('grupo/proyecto', 'public', { web: 'https://gitlab.miempresa.com' });
  assert.equal(own.ran, false);
  assert.equal(own.asked.length, 0, 'Scorecard solo analiza gitlab.com');
  assert.equal(own.src.data.scorecard, undefined);

  const sub = await run('g/sub/p', 'public');
  assert.equal(sub.ran, true, 'la salud se vuelve a dibujar con el aviso');
  assert.equal(sub.asked.length, 0, 'la API de Scorecard no tiene ruta para un subgrupo: no se pregunta');
  assert.deepEqual(JSON.parse(JSON.stringify(sub.src.data.scorecard)), { state: 'subgroup' });
  assert.equal(await sub.src.syncScorecard(), false, 'una vez');
  const subPriv = await run('g/sub/p', 'private', { token: 'glpat-x' });
  assert.equal(subPriv.src.data.scorecard, undefined, 'de un subgrupo privado, ni el aviso');

  // sin la visibilidad en la respuesta: sin token, gitlab.com solo muestra los públicos; con token, no se sabe
  const bare = await run('grupo/proyecto', null);
  assert.equal(bare.asked.length, 1, 'sin token y sin visibilidad, el proyecto que se pudo leer es público');
  const bareTok = await run('grupo/proyecto', null, { token: 'glpat-x' });
  assert.equal(bareTok.asked.length, 0, 'con token y sin visibilidad, puede ser privado: no se pregunta');

  const early = project();
  const askedEarly = withScorecard(early, { body: SCORECARD });
  const before = connect(early);
  assert.equal(await before.src.syncScorecard(), false, 'antes de cargar el proyecto no se sabe si es público');
  assert.equal(askedEarly.length, 0);
});

test('codeOwners: busca en la raíz, docs/ y .gitlab/ (el primero que existe, en ese orden), una vez por repo y nunca sin pedirlo (ítem 245)', async () => {
  const text = '[Docs] @docs\n/docs/\n';
  const b64 = (s) => Buffer.from(s).toString('base64');
  for (const [where, also] of [
    ['CODEOWNERS', ['docs/CODEOWNERS', '.gitlab/CODEOWNERS']],
    ['docs/CODEOWNERS', ['.gitlab/CODEOWNERS']],
    ['.gitlab/CODEOWNERS', []],
  ]) {
    const gl = project();
    // existen la buscada y las que van después: manda la primera del orden de GitLab
    const have = new Set([where, ...also]);
    gl.override = (path) => {
      const m = /\/repository\/files\/([^?]+)\?ref=([^&]+)$/.exec(path);
      if (!m) return null;
      const file = decodeURIComponent(m[1]);
      if (decodeURIComponent(m[2]) !== 'main') return { status: 400, body: { message: 'otra rama' } };
      return have.has(file) ? { body: { file_path: file, encoding: 'base64', content: b64(`${text}# ${file}\n`) } } : { status: 404, body: { message: '404 File Not Found' } };
    };
    const { src } = connect(gl);
    await src.cycle();
    const before = gl.calls.filter((c) => c.includes('/repository/files/')).length;
    assert.equal(before, 0, 'el ciclo no lo pide: solo el panel de cambios');
    const got = JSON.parse(JSON.stringify(await src.codeOwners()));
    assert.deepEqual(got, { path: where, text: `${text}# ${where}\n`, gitlab: true }, where);
    const asked = gl.calls.filter((c) => c.includes('/repository/files/'));
    const order = ['CODEOWNERS', 'docs/CODEOWNERS', '.gitlab/CODEOWNERS'];
    assert.deepEqual(asked.map((c) => decodeURIComponent(/files\/([^?]+)/.exec(c)[1])), order.slice(0, order.indexOf(where) + 1), `${where}: en orden y hasta el primero`);
    await src.codeOwners();
    assert.equal(gl.calls.filter((c) => c.includes('/repository/files/')).length, asked.length, 'una vez por repo');
  }
  // sin ninguno, null; y el lector lo lee con las secciones de GitLab
  const gl = project();
  gl.override = (path) => (path.includes('/repository/files/') ? { status: 404, body: { message: '404 File Not Found' } } : null);
  const { src } = connect(gl);
  await src.cycle();
  assert.equal(await src.codeOwners(), null);
  assert.equal(gl.calls.filter((c) => c.includes('/repository/files/')).length, 3);
});

test('un repo sin ningún commit se dice vacío y se mira de nuevo con calma, sin contarlo como fallo', async () => {
  const { src, errors } = connect(fakeGitLab());
  await src.cycle();
  assert.equal(errors[0]?.error?.kind, 'empty');
  assert.ok(src.running && src.failures === 0 && src.status.nextAt - Date.now() >= 55000 && src.status.nextAt - Date.now() <= 60000, `reintenta en ${src.status.nextAt - Date.now()} ms`);
});

test('los issues abiertos (ítem 330) de un proyecto de GitLab, con sus nombres de campo', async () => {
  const gl = fakeGitLab();
  gl.push('main', 'a1');
  gl.override = (path) => (path.includes('/issues?state=opened&order_by=updated_at') ? { body: [{ iid: 8, id: 99, title: 'Modo oscuro', author: { username: 'ana' }, labels: ['ui'], assignees: [{ username: 'beto' }], milestone: null, user_notes_count: 4, upvotes: 31, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-02T00:00:00Z', web_url: 'https://evil.example/x' }] } : null);
  const { src } = connect(gl);
  await src.cycle();
  assert.equal(src.givesIssueList(), true);
  const { list, more } = await src.openIssueList();
  assert.equal(more, false);
  const [i] = JSON.parse(JSON.stringify(list));
  assert.deepEqual([i.number, i.author, i.labels, i.assignees, i.milestone, i.comments, i.up], [8, 'ana', ['ui'], ['beto'], undefined, 4, 31]);
  assert.match(i.url, /\/-\/issues\/8$/);
});

test('lo que más pide la gente (ítem 315): los issues con más 👍 de un proyecto de GitLab', async () => {
  const gl = fakeGitLab();
  gl.push('main', 'a1');
  gl.override = (path) => (path.includes('/issues?state=opened&order_by=popularity') ? { body: [{ iid: 8, id: 99, title: 'Modo oscuro', upvotes: 31, created_at: '2026-01-01T00:00:00Z', web_url: 'https://evil.example/x' }, { iid: 2, title: 'Sin votos', upvotes: 0 }] } : null);
  const { src, GB } = connect(gl);
  await src.cycle();
  assert.equal(await src.syncWanted(), true);
  assert.deepEqual(gl.calls.filter((c) => c.includes('popularity')), [`${PROJECT}/issues?state=opened&order_by=popularity&sort=desc&per_page=5`]);
  const v = JSON.parse(JSON.stringify(GB.health.compute(src.data, [], Date.now()).wanted));
  assert.equal(v.rows.length, 1);
  assert.deepEqual([v.rows[0].number, v.rows[0].up], [8, 31]);
  assert.match(v.rows[0].url, /\/-\/issues\/8$/);
  assert.ok(!v.rows[0].url.includes('evil'));
});

/* Lenguajes del repo (ítem 295): la ruta de GitLab, que da porcentajes, solo al abrir la salud. */
test('lenguajes del proyecto: una consulta con su token al pedirlos, cada uno con su parte, y un fallo se dice', async () => {
  const gl = project();
  let reply = { body: { C: 70.2, 'C++': 7.29, Python: 6.46, Roff: 3.3, CMake: 2.46 } }; // GitLab da los 5 que más pesan: lo que falta son otros
  gl.override = (path) => (path.endsWith('/languages') ? reply : null);
  gl.tokens.set('glpat-x', ['read_api']);
  gl.expect = 'glpat-x';
  const { src, errors, GB } = connect(gl, { token: 'glpat-x' });
  await src.cycle();
  const asked = () => gl.calls.filter((c) => c.endsWith('/languages'));
  assert.deepEqual(asked(), [], 'sin abrir la salud no se consulta');
  assert.equal(await src.syncLanguages(), true);
  assert.equal(await src.syncLanguages(), false, 'otra apertura antes de 15 minutos no pregunta');
  assert.deepEqual(asked(), [PROJECT + '/languages']);
  const view = () => JSON.parse(JSON.stringify(GB.health.compute(src.data, [], Date.now()).languages));
  const v = view();
  assert.deepEqual(v.rows.map((r) => `${r.name} ${(r.share * 100).toFixed(1)}`), ['C 70.2', 'C++ 7.3', 'Python 6.5', 'Roff 3.3', 'CMake 2.5'], 'las partes que da GitLab, sin repartir lo que falta');
  assert.deepEqual([v.others, (v.missing * 100).toFixed(2)], [0, '10.29']);
  const again = (r) => ((reply = r), (src.lastPoll.languages = 0), src.syncLanguages());
  await again({ body: { Go: 99.98 } });
  assert.equal(view().missing, undefined, 'un redondeo no es otro lenguaje');
  await again({ body: { Go: 60, C: 60 } });
  assert.deepEqual(view().rows.map((r) => r.share), [0.5, 0.5], 'si pasan de 100, se reparten');
  assert.equal(await again({ status: 500, body: {} }), true);
  assert.deepEqual(view(), { state: 'error' });
  await assert.rejects(again({ status: 429, body: {} }), (e) => e.kind === 'rate');
  assert.equal(await again({ body: {} }), true);
  assert.equal(view(), null, 'un proyecto sin código no muestra nada');
  assert.equal(await again({ status: 404, body: { message: '404 Project Not Found' } }), true);
  assert.equal(await again({ body: { Go: 100 } }), false, 'uno que no se deja ver no se vuelve a preguntar');
  assert.equal(errors.length, 0, 'nada de esto es un error del grafo');
});

test('quién tocó un archivo y el filtro por ruta (ítem 340): por tramos con el blame de GitLab, y con sus commits si no se puede', async () => {
  const gl = project();
  gl.tokens.set('glpat-bueno', ['read_api']); // sin token, gitlab.com puede negar el listado de commits a un navegador
  gl.expect = 'glpat-bueno';
  const { src } = connect(gl, { token: 'glpat-bueno' });
  await src.cycle();
  const head = src.data.branches.get('main').sha;
  const c = (id, name) => ({ id, author_name: name, committed_date: '2026-01-02T03:04:05Z', title: `t ${id}`, message: `t ${id}\n\ncuerpo` });
  let blame = { body: [{ commit: c('x1', 'Ana'), lines: ['a', 'b'] }, { commit: c('x2', 'Beto'), lines: ['c'] }] };
  gl.override = (path) => (path.includes('/blame?') ? blame : path.includes('&path=') ? { body: [c(head, 'Ana'), c('no-cargado', 'Beto')] } : null);
  const plain = (x) => JSON.parse(JSON.stringify(x));
  assert.deepEqual(plain(await src.fileBlame('/src/a b.js', head)).map((r) => [r.from, r.to, r.sha, r.author, r.message]), [[1, 2, 'x1', 'Ana', 't x1'], [3, 3, 'x2', 'Beto', 't x2']]);
  assert.equal(gl.calls.at(-1), `${PROJECT}/repository/files/src%2Fa%20b.js/blame?ref=${head}`);
  assert.deepEqual(plain(await src.fileLog('src/a b.js', head))[0], { sha: head, author: 'Ana', date: Date.parse('2026-01-02T03:04:05Z'), message: `t ${head}` });
  assert.equal(gl.calls.at(-1), `${PROJECT}/repository/commits?ref_name=${head}&path=src%2Fa%20b.js&per_page=8`);
  assert.deepEqual([...(await src.commitsByPath('src'))], [head], 'solo los cargados');
  blame = { status: 404, body: {} };
  assert.equal(await src.fileBlame('no.js', head), null);
});

test('por delante y por detrás en GitLab (ítem 343): los commits de cada lado, hasta cien, una vez por par de puntas', async () => {
  const gl = project();
  gl.tokens.set('glpat-bueno', ['read_api']);
  gl.expect = 'glpat-bueno';
  const { src } = connect(gl, { token: 'glpat-bueno' });
  await src.cycle();
  const [m, f] = ['main', 'feature'].map((n) => src.data.branches.get(n).sha);
  const list = (n) => ({ body: Array.from({ length: n }, (_, i) => ({ id: `x${i}` })) });
  gl.override = (path) => (path.includes(`ref_name=${m}..${f}&`) ? list(3) : path.includes(`ref_name=${f}..${m}&`) ? list(100) : null);
  const antes = gl.calls.length;
  assert.equal(src.givesAhead('main'), false);
  assert.deepEqual(JSON.parse(JSON.stringify(await src.aheadBehind('feature'))), { base: 'main', ahead: 3, behind: 100, cap: 100 });
  await src.aheadBehind('feature');
  assert.equal(gl.calls.length - antes, 2);
  // sin token, por /compare: gitlab.com niega el listado de commits a un navegador anónimo
  const anon = project();
  const { src: sin } = connect(anon);
  await sin.cycle();
  anon.override = (path) => (path.includes('/repository/compare?') ? { body: { commits: Array.from({ length: path.includes(`to=${f}`) ? 2 : 140 }, (_, i) => ({ id: `y${i}` })) } } : null);
  assert.deepEqual(JSON.parse(JSON.stringify(await sin.aheadBehind('feature'))), { base: 'main', ahead: 2, behind: 100, cap: 100 });
  assert.ok(!anon.calls.some((c) => c.includes('/repository/commits?')));
});

test('los tags de un proyecto de GitLab (ítem 348): sobre su commit, una consulta cada 15 minutos, y sin ellos el grafo sigue', async () => {
  const gl = project();
  let reply = { body: [{ name: 'v1.0', target: 'objeto', commit: { id: 'm1' } }, { name: 'v2.0', commit: { id: 'm3' } }, { name: 'v2.0-rc', commit: { id: 'm3' } }, { name: 'roto', commit: null }] };
  gl.override = (path) => (path.includes('/repository/tags') ? reply : null);
  const { src } = connect(gl);
  await src.cycle();
  const plain = () => JSON.parse(JSON.stringify([...src.data.tags]));
  const asked = () => gl.calls.filter((c) => c.includes('/repository/tags')).length;
  assert.deepEqual(plain(), [['m1', ['v1.0']], ['m3', ['v2.0', 'v2.0-rc']]]);
  assert.equal(src.data.tagsMore, false);
  await src.cycle();
  assert.equal(asked(), 1, 'no vuelve a pedirlos antes de 15 minutos');
  reply = { status: 403, body: { message: 'no' } };
  src.lastPoll.marks = 0;
  await src.cycle();
  assert.deepEqual([asked(), plain().length], [2, 2], 'si falla, quedan los de antes');
  // sin cuota: el push de ese ciclo sale igual, y los tags se piden en el siguiente
  reply = { status: 429, body: { message: 'despacio' } };
  src.lastPoll.marks = 0;
  gl.push('main', 'm4', 'm3');
  const news = [];
  src.on('update', (u) => news.push(...u.activities));
  await src.cycle();
  assert.ok(news.some((x) => x.kind === 'push'), 'el push no se pierde');
  assert.equal(src.lastPoll.marks, 0);
  const off = connect(gl, { marks: false });
  await off.src.cycle();
  assert.equal(asked(), 3, 'apagados en Ajustes no se piden');
});

test('los hitos abiertos de un proyecto (ítem 375): solo con token, el que venció primero, con sus issues y sin fecha al final', async () => {
  const gl = project();
  const asked = [];
  gl.override = (path) => {
    if (path.includes('/milestones')) return asked.push(path), { body: gl.hitos };
    if (path.includes('/issues_statistics')) {
      const name = new URL('http://x' + path).searchParams.get('milestone');
      asked.push(name);
      return name === 'Sin acceso' ? { status: 403, body: {} } : { body: { statistics: { counts: { all: 5, closed: 3, opened: 2 } } } };
    }
    return null;
  };
  const hito = (iid, title, due_date) => ({ id: 900 + iid, iid, title, due_date, state: 'active', web_url: 'https://evil.example/x' });
  gl.hitos = [hito(1, 'Sin acceso', null), hito(2, 'Ojo & más', '2026-12-31'), hito(3, 'v1', '2026-12-24')];
  const { src: sin } = connect(gl);
  await sin.cycle();
  assert.deepEqual([await sin.syncMilestones(), asked], [false, []], 'sin token GitLab contesta 401: no se pregunta');
  gl.tokens.set('glpat-bueno', ['read_api']);
  gl.expect = 'glpat-bueno';
  const { src, GB } = connect(gl, { token: 'glpat-bueno' });
  await src.cycle();
  assert.equal(await src.syncMilestones(), true);
  const view = (now) => JSON.parse(JSON.stringify(GB.health.compute(src.data, [], Date.parse(now)).milestones));
  const v = view('2026-12-24T12:00:00Z');
  assert.deepEqual(v.rows.map((r) => [r.title, r.open, r.closed, r.overdue, r.url]), [
    ['v1', 2, 3, false, 'https://gitlab.com/g/sub/p/-/milestones/3'],
    ['Ojo & más', 2, 3, false, 'https://gitlab.com/g/sub/p/-/milestones/2'],
    ['Sin acceso', 0, 0, false, 'https://gitlab.com/g/sub/p/-/milestones/1'],
  ]);
  assert.equal(view('2026-12-25T00:00:01Z').rows[0].overdue, true, 'vence al terminar su día');
  assert.equal(asked.filter((x) => !x.startsWith('/')).length, 3);
});
