#!/usr/bin/env node
/* Pruebas de la fuente de Gerrit (js/sources/gerrit.js) y de lo que el proceso principal acepta consultar
   (electron/gerrit.js), contra una API de Gerrit simulada.

     node --test                   todas las pruebas (archivos *.test.mjs)
     node tools/gerrit.test.mjs    solo estas

   La página no consulta Gerrit: se lo pide a la app de escritorio (`GBDesktop.gerrit`). Aquí ese puente es el módulo
   real del proceso principal (`create`) con un `fetch` falso, así que cada consulta pasa por su validación y por el
   corte del prefijo. El Gerrit falso sirve el proyecto `demo/proyecto` como la API REST de Gerrit (cada JSON empieza
   con `)]}'`): el proyecto, `HEAD`, las ramas paginadas con `n` y `S` (con `HEAD` y `refs/meta/config` en la
   lista), los tags (uno anotado), cada commit suelto con sus padres y fechas de Gerrit, y los cambios (con
   `_more_changes` en el último de una página). Lo que no existe es un 404 en texto plano, como en Gerrit. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const code = (file) => readFileSync(join(root, 'js', file), 'utf8');
const gerrit = createRequire(import.meta.url)('../electron/gerrit.js');
const HOST = 'review.example.org';
const PROJECT = 'demo/proyecto';
const P = encodeURIComponent(PROJECT);
const sha = (id) => createHash('sha1').update(String(id)).digest('hex');
const PUBLIC = async () => [{ address: '93.184.216.34', family: 4 }];

function load(desktop) {
  const ctx = vm.createContext({
    console: { ...console, warn() {} },
    setTimeout,
    clearTimeout,
    URL,
    AbortController,
    TextEncoder,
    TextDecoder,
    btoa,
    fetch: () => {
      throw new Error('la fuente de Gerrit no usa el fetch de la página');
    },
    navigator: { onLine: true },
    document: { hidden: false, addEventListener() {}, removeEventListener() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener() {},
    removeEventListener() {},
  });
  ctx.window = ctx;
  if (desktop) ctx.GBDesktop = desktop;
  vm.runInContext(code('util.js'), ctx, { filename: 'util.js' });
  vm.runInContext(code('diff.js'), ctx, { filename: 'diff.js' });
  vm.runInContext(
    `GB.i18n = { msg: (k, p) => ({ key: k, params: p }), text: (m) => (m && m.key) || String(m ?? ''),
       timeAgo: () => '', fmtNum: String, fmtDate: String, fmtDateTime: String };`,
    ctx,
  );
  vm.runInContext(code('sources/github-parse.js'), ctx, { filename: 'sources/github-parse.js' });
  vm.runInContext(code('sources/github.js'), ctx, { filename: 'sources/github.js' });
  vm.runInContext(code('sources/gerrit.js'), ctx, { filename: 'sources/gerrit.js' });
  return ctx.GB;
}

/** El Gerrit simulado. */
function fakeGerrit(host = HOST) {
  const g = { host, gitiles: null, commits: new Map(), branches: new Map(), tags: [], changes: new Map(), calls: [], urls: [], opts: [], head: 'refs/heads/main', missing: false, prefix: true };
  let n = 0;
  const date = () => {
    const d = new Date(Date.UTC(2026, 0, 1) + ++n * 60000).toISOString(); // 2026-01-01T00:01:00.000Z
    return `${d.slice(0, 10)} ${d.slice(11, 19)}.000000000`; // como lo escribe Gerrit
  };
  g.commit = (id, parents = []) => {
    const d = date();
    g.commits.set(sha(id), {
      commit: sha(id),
      parents: parents.map((p) => ({ commit: sha(p), subject: `commit ${p}` })),
      author: { name: 'Ana', email: 'ana@example.org', date: d, tz: 0 },
      committer: { name: 'Ana', email: 'ana@example.org', date: d, tz: 0 },
      subject: `commit ${id}`,
      message: `commit ${id}\n\nChange-Id: I${sha(id).slice(0, 8)}\n`,
    });
  };
  g.push = (branch, id, parents = []) => {
    g.commit(id, parents);
    g.branches.set(branch, sha(id));
  };
  g.change = (num, branch, status = 'NEW', more = {}) => g.changes.set(num, { _number: num, project: PROJECT, branch, subject: `cambio ${num}`, status, created: date(), owner: { _account_id: 1, name: 'Ana', username: 'ana' }, ...more });
  const json = (body) => ({ status: 200, body: (g.prefix ? ")]}'\n" : '') + JSON.stringify(body) });
  const notFound = (what) => ({ status: 404, body: `Not found: ${what}` });

  function route(u) {
    const p = u.pathname;
    const q = u.searchParams;
    if (g.missing && p.startsWith('/projects/')) return notFound(PROJECT);
    if (p === `/projects/${P}`) return json({ id: P, name: PROJECT, description: 'Proyecto de prueba', state: 'ACTIVE' });
    if (p === `/projects/${P}/HEAD`) return json(g.head);
    if (p === `/projects/${P}/branches/`) {
      const all = [{ ref: 'HEAD', revision: g.head.replace('refs/heads/', '') }, { ref: 'refs/meta/config', revision: sha('config') }, ...[...g.branches].sort().map(([b, s]) => ({ ref: `refs/heads/${b}`, revision: s }))];
      const skip = Number(q.get('S') || 0);
      const size = Number(q.get('n') || all.length);
      return json(all.slice(skip, skip + size));
    }
    const one = p.match(new RegExp(`^/projects/${P}/branches/(.+)$`));
    if (one) {
      const b = decodeURIComponent(one[1]);
      return g.branches.has(b) ? json({ ref: `refs/heads/${b}`, revision: g.branches.get(b) }) : notFound(b);
    }
    if (p === `/projects/${P}/tags/`) return json(g.tags);
    const c = p.match(new RegExp(`^/projects/${P.replace(/%/g, '%')}/commits/([0-9a-f]{40})$`));
    if (c) return g.commits.has(c[1]) ? json(g.commits.get(c[1])) : notFound(c[1]);
    if (p === '/changes/') {
      assert.equal(q.get('q'), `project:"${PROJECT}" status:open`, 'el proyecto va entre comillas');
      const open = [...g.changes.values()].filter((x) => x.status === 'NEW');
      const skip = Number(q.get('S') || 0);
      const page = open.slice(skip, skip + Number(q.get('n'))).map((x) => ({ ...x }));
      if (skip + page.length < open.length && page.length) page.at(-1)._more_changes = true;
      return json(page);
    }
    const ch = p.match(new RegExp(`^/changes/${P}~(\\d+)$`));
    if (ch) return g.changes.has(Number(ch[1])) ? json(g.changes.get(Number(ch[1]))) : notFound(ch[1]);
    return notFound(p);
  }

  g.fetch = async (url, opts = {}) => {
    g.urls.push(url);
    g.opts.push(opts);
    const u = new URL(url);
    if (g.gitiles && u.origin === g.gitiles.origin) {
      g.calls.push(u.origin + u.pathname + u.search);
      const { status, body } = g.gitiles.route(u);
      return { status, headers: { get: () => null }, text: async () => body };
    }
    assert.equal(u.origin, `https://${g.host}`, `solo al servidor del proyecto: ${url}`);
    g.calls.push(u.pathname + u.search);
    const { status, body } = g.override?.(u) || route(u);
    return { status, headers: { get: () => null }, text: async () => body };
  };
  g.desktop = { gerrit: gerrit.create({ fetch: g.fetch, lookup: PUBLIC }) };
  return g;
}

function connect(g, opts = {}, desktop = g.desktop) {
  const GB = load(desktop);
  const src = new GB.GerritSource({ owner: `${g.host}/demo`, name: 'proyecto', ...opts });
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

const acts = (updates) => Array.from(updates.at(-1)?.activities || [], (a) => ({ kind: a.kind, key: a.title?.key, branch: a.branch ?? null, number: a.number ?? null }));

/** main: m1 ← m2 ← m3 ← m4 (merge de feature); feature: f1 ← f2 sobre m2. */
function repo() {
  const g = fakeGerrit();
  g.push('main', 'm1');
  g.push('main', 'm2', ['m1']);
  g.push('feature', 'f1', ['m2']);
  g.push('feature', 'f2', ['f1']);
  g.push('main', 'm3', ['m2']);
  g.push('main', 'm4', ['m3', 'f2']);
  return g;
}

test('parseRepo entiende gerrit:host/proyecto, con barras, y lleva el host en el dueño', () => {
  const { GB } = connect(fakeGerrit());
  const plain = (x) => JSON.parse(JSON.stringify(x));
  const want = { host: 'gerrit', owner: 'android-review.googlesource.com/platform/frameworks', name: 'base' };
  for (const s of [
    'gerrit:android-review.googlesource.com/platform/frameworks/base',
    'gerrit:https://android-review.googlesource.com/platform/frameworks/base',
    'gerrit:Android-Review.googlesource.com/platform/frameworks/base/',
    'gerrit:android-review.googlesource.com/c/platform/frameworks/base/+/123456',
    'gerrit:https://android-review.googlesource.com/c/platform/frameworks/base/+/123456/2',
    'gerrit:android-review.googlesource.com/admin/repos/platform/frameworks/base',
    'gerrit:android-review.googlesource.com/admin/repos/platform/frameworks/base,branches',
    'gerrit:android-review.googlesource.com/platform/frameworks/base.git',
  ])
    assert.deepEqual(plain(GB.U.parseRepo(s)), want, s);
  assert.deepEqual(plain(GB.U.parseRepo('gerrit:go-review.googlesource.com/go')), { host: 'gerrit', owner: 'go-review.googlesource.com', name: 'go' }, 'un proyecto sin barras');
  for (const s of [
    'gerrit:go-review.googlesource.com', // sin proyecto
    'gerrit:localhost/go',
    'gerrit:review.localhost/go',
    'gerrit:127.0.0.1/go',
    'gerrit:review.example.org:8080/go',
    'gerrit:review/go', // sin punto
    'gerrit:review.example.org/..',
    'gerrit:review.example.org/a/../b',
    'gerrit:review.example.org/pro yecto',
    'gerrit:user@review.example.org/go',
  ])
    assert.equal(GB.U.parseRepo(s), null, s);
  const a = GB.U.parseRepo('gerrit:a.example.org/x/y');
  const b = GB.U.parseRepo('gerrit:b.example.org/x/y');
  assert.notEqual(`${a.owner}/${a.name}`, `${b.owner}/${b.name}`, 'el mismo proyecto en dos servidores tiene dos claves');
  assert.deepEqual(plain(GB.U.parseRepo('ana/repo')), { owner: 'ana', name: 'repo' }, 'GitHub sigue igual');
});

test('carga el proyecto: ramas paginadas, la rama por defecto de HEAD, commits con sus padres (un merge) y tags', async () => {
  const g = repo();
  for (let i = 0; i < 150; i++) g.branches.set(`rel/${String(i).padStart(3, '0')}`, sha('m1')); // más de una página
  g.tags = [
    { ref: 'refs/tags/v1.0', revision: sha('tag-v1.0'), object: sha('m2'), message: 'v1.0' }, // anotado: el commit es `object`
    { ref: 'refs/tags/v0.9', revision: sha('m1') }, // ligero
  ];
  const { src, errors } = connect(g);
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.equal(src.data.repo.defaultBranch, 'main');
  assert.equal(src.data.repo.description, 'Proyecto de prueba');
  assert.equal(src.data.repo.url, `https://${HOST}/q/project:${P}`);
  const listed = g.calls.filter((c) => c.startsWith(`/projects/${P}/branches/`));
  assert.deepEqual(listed, [`/projects/${P}/branches/?n=100&S=0`, `/projects/${P}/branches/?n=100&S=100`], 'dos páginas: HEAD y refs/meta/config cuentan para seguir');
  assert.equal(src.known.size, 152, 'main, feature y las 150 rel/*: ni HEAD ni refs/meta/config');
  assert.ok(!src.known.has('HEAD') && !src.known.has('meta/config'));
  assert.equal(src.data.totalExact, true);
  const m4 = src.data.commits.get(sha('m4'));
  assert.ok(m4, 'la cabeza de main');
  assert.deepEqual([...m4.parents], [sha('m3'), sha('f2')], 'el merge, con sus dos padres');
  assert.equal(m4.date, Date.parse('2026-01-01T00:06:00.000Z'), 'la fecha de Gerrit, leída en UTC');
  assert.equal(m4.author.name, 'Ana');
  assert.equal(m4.url, `https://${HOST}/q/commit:${sha('m4')}`);
  assert.match(m4.message, /^commit m4\n/);
  for (const id of ['m1', 'm2', 'm3', 'f1', 'f2']) assert.ok(src.data.commits.has(sha(id)), `${id} cargado`);
  assert.ok(src.data.branches.has('main') && src.data.branches.has('feature'));
  assert.deepEqual([...src.data.tags.get(sha('m2'))], ['v1.0'], 'el anotado, en su commit');
  assert.deepEqual([...src.data.tags.get(sha('m1'))], ['v0.9']);
  assert.ok(g.opts.every((o) => o.credentials === 'omit' && o.redirect === 'error' && !o.headers?.Authorization && !o.headers?.Cookie), 'sin credenciales ni redirecciones');
  assert.equal(src.link('change', 42), `https://${HOST}/c/demo/proyecto/+/42`);
  assert.equal(src.link('tree', 'main'), `https://${HOST}/q/project:${P}+branch:main`);
});

test('cada JSON llega sin el prefijo )]}\' y también se lee si no lo trae', async () => {
  for (const prefix of [true, false]) {
    const g = repo();
    g.prefix = prefix;
    const { src, errors } = connect(g);
    await src.cycle();
    assert.deepEqual(errors, [], `prefijo ${prefix}`);
    assert.ok(src.data.branches.has('main'));
  }
  const g = repo();
  const raw = await g.desktop.gerrit(HOST, `/projects/${P}/HEAD`);
  assert.deepEqual([raw.status, raw.body], [200, '"refs/heads/main"'], 'el proceso principal quita el prefijo y su salto de línea');
});

test('un proyecto que no existe se dice como no encontrado, una sola vez y sin seguir consultando', async () => {
  const g = repo();
  g.missing = true;
  const { src, errors } = connect(g);
  await src.cycle();
  assert.equal(errors.length, 1);
  assert.equal(errors[0].message.key, 'err.notFoundGerrit');
  assert.deepEqual(JSON.parse(JSON.stringify(errors[0].message.params)), { repo: PROJECT, host: HOST });
  assert.equal(src.running, false, 'es fatal: no reintenta');
  assert.equal(g.calls.length, 1);
});

test('una respuesta 200 que no es JSON es un fallo de red, no datos', async () => {
  const g = repo();
  g.override = (u) => (u.pathname === `/projects/${P}` ? { status: 200, body: '<html>proxy</html>' } : null);
  const { src, errors } = connect(g);
  await src.cycle();
  assert.equal(errors[0]?.message.key, 'err.networkForge');
  assert.equal(src.data.loaded, false);
});

test('en la web, sin la app de escritorio, no consulta nada y lo dice', async () => {
  const g = repo();
  const { src, errors } = connect(g, {}, null);
  await src.cycle();
  assert.equal(errors.length, 1);
  assert.equal(errors[0].message.key, 'err.gerritDesktop');
  assert.equal(src.running, false);
  assert.equal(g.calls.length, 0);
});

test('los cambios abiertos son los PRs, siguiendo _more_changes; uno fusionado y uno abandonado dan su actividad', async () => {
  const g = repo();
  for (let i = 1; i <= 60; i++) g.change(i, i % 2 ? 'main' : 'feature', 'NEW', i === 3 ? { work_in_progress: true } : {});
  const { src, updates, errors } = connect(g);
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.equal(src.data.pulls.size, 60, 'dos páginas de cambios');
  const pr = src.data.pulls.get(1);
  assert.deepEqual([pr.title, pr.base, pr.head, pr.sameRepo, pr.url, pr.user.name, pr.user.avatar], ['cambio 1', 'main', 'change/1', false, `https://${HOST}/c/demo/proyecto/+/1`, 'Ana', null]);
  assert.equal(src.data.pulls.get(3).draft, true);
  g.changes.get(1).status = 'MERGED';
  g.changes.get(2).status = 'ABANDONED';
  src.lastPoll.pulls = 0;
  await src.cycle();
  assert.deepEqual(errors, []);
  const got = acts(updates).filter((a) => a.kind.startsWith('pr-'));
  assert.deepEqual(got, [
    { kind: 'pr-merge', key: 'act.prMergedInto', branch: 'main', number: 1 },
    { kind: 'pr-close', key: 'act.prClosed', branch: null, number: 2 },
  ]);
  assert.equal(src.data.pulls.size, 58);
});

test('un push y un force-push se cuentan con lo cargado', async () => {
  const g = repo();
  const { src, updates, errors } = connect(g);
  await src.cycle();
  g.push('feature', 'f3', ['f2']);
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.deepEqual(acts(updates).find((a) => a.branch === 'feature'), { kind: 'push', key: 'act.pushNew', branch: 'feature', number: null });
  g.push('feature', 'x1', ['m1']); // reescrita sobre m1
  await src.cycle();
  assert.deepEqual(acts(updates).find((a) => a.branch === 'feature'), { kind: 'force', key: 'act.force', branch: 'feature', number: null });
});

test('cada ciclo gasta un tope de consultas de commits y «Cargar más historia» sigue desde el corte', async () => {
  const g = fakeGerrit();
  g.push('main', 'c0');
  for (let i = 1; i < 200; i++) g.push('main', `c${i}`, [`c${i - 1}`]);
  const { src, errors } = connect(g, { depth: 40 });
  await src.cycle();
  assert.deepEqual(errors, []);
  const commitCalls = g.calls.filter((c) => c.includes('/commits/')).length;
  assert.ok(commitCalls <= 60, `como mucho 60 commits por ciclo: ${commitCalls}`);
  assert.equal(src.data.commits.size, 30, 'una historia trae 30 como mucho');
  const n = await src.loadMore('main');
  assert.equal(n, 30);
  assert.ok(src.data.commits.has(sha('c140')));
});

test('el proceso principal solo consulta la API de lectura de un host de internet, sin credenciales', async () => {
  const urls = [];
  const fetch = async (url, opts) => {
    urls.push([url, opts]);
    return { status: 200, headers: { get: () => null }, text: async () => ")]}'\n[]" };
  };
  const get = gerrit.create({ fetch, lookup: PUBLIC });
  // rutas que no son de la API de lectura, o que se salen de ella al normalizarse
  for (const path of [
    '/a/projects/x', // con sesión
    '/accounts/self',
    '/config/server/info',
    '/projects/%2e%2e/a/accounts/self',
    '/projects/%2E%2E%2Faccounts',
    '/projects/../accounts/self',
    '/projects/./x',
    '/projects//evil.example/x',
    '//evil.example/projects/x',
    'projects/x',
    '/projects/x?q=<script>',
    '/projects/x#y',
    '/projects/x\\y',
    'https://evil.example/projects/x',
  ])
    await assert.rejects(get(HOST, path), /no permitida/, path);
  for (const host of ['localhost', 'review.localhost', '127.0.0.1', '10.0.0.1', '[::1]', 'review.example.org:8080', 'Review.Example.org', 'review', 'review.example.org/x', 'user@review.example.org', '', 'xn--.example.org'])
    await assert.rejects(get(host, '/projects/x'), /no permitida/, host);
  assert.equal(urls.length, 0, 'nada de eso salió');
  // un nombre que resuelve a la red interna no sale (tampoco si una de sus direcciones lo es)
  for (const addrs of [[{ address: '127.0.0.1' }], [{ address: '10.1.2.3' }], [{ address: '192.168.0.5' }], [{ address: '169.254.169.254' }], [{ address: '100.64.0.1' }], [{ address: '::1', family: 6 }], [{ address: 'fd00::1', family: 6 }], [{ address: '::ffff:10.0.0.1', family: 6 }], [{ address: '::7f00:1', family: 6 }], [{ address: 'fec0::1', family: 6 }], [{ address: '2002:c0a8:1::1', family: 6 }], [{ address: '192.0.0.8' }], [{ address: '93.184.216.34' }, { address: '172.16.0.1' }], []]) {
    const inner = gerrit.create({ fetch, lookup: async () => addrs });
    await assert.rejects(inner('gerrit.corp.example', '/projects/x'), /no es de internet/, JSON.stringify(addrs));
  }
  assert.equal(urls.length, 0);
  const ok = await get(HOST, `/changes/?q=${encodeURIComponent('project:"a/b" status:open')}&n=50&S=0&o=DETAILED_ACCOUNTS`);
  assert.deepEqual(ok, { status: 200, body: '[]' });
  assert.equal(urls[0][0], `https://${HOST}/changes/?q=project%3A%22a%2Fb%22%20status%3Aopen&n=50&S=0&o=DETAILED_ACCOUNTS`);
  assert.equal(urls[0][1].redirect, 'error');
  assert.equal(urls[0][1].credentials, 'omit');
  assert.equal(urls[0][1].method, 'GET');
  assert.ok(urls[0][1].signal, 'con tope de tiempo');
});

test('el proceso principal corta una respuesta de más de 4 MB y no deja más de 6 consultas a la vez', async () => {
  const big = gerrit.create({
    lookup: PUBLIC,
    fetch: async () => {
      let sent = 0;
      return {
        status: 200,
        headers: { get: () => null },
        body: {
          getReader: () => ({
            read: async () => (sent++ < 5 ? { done: false, value: new Uint8Array(1024 * 1024) } : { done: true }),
            cancel: async () => {},
          }),
        },
      };
    },
  });
  await assert.rejects(big(HOST, '/projects/x'), /demasiado grande/);
  const declared = gerrit.create({ lookup: PUBLIC, fetch: async () => ({ status: 200, headers: { get: (k) => (k === 'content-length' ? String(5 * 1024 * 1024) : null) }, text: async () => '' }) });
  await assert.rejects(declared(HOST, '/projects/x'), /demasiado grande/);
  let now = 0;
  let max = 0;
  const waiting = [];
  const slow = gerrit.create({
    lookup: PUBLIC,
    fetch: async () => {
      max = Math.max(max, ++now);
      await new Promise((r) => waiting.push(r));
      now--;
      return { status: 200, headers: { get: () => null }, text: async () => '[]' };
    },
  });
  let done = 0;
  const all = Array.from({ length: 10 }, () => slow(HOST, '/projects/x').then(() => done++));
  for (let i = 0; i < 200 && done < 10; i++) {
    await new Promise((r) => setTimeout(r, 1));
    while (waiting.length) waiting.shift()();
  }
  await Promise.all(all);
  assert.equal(max, gerrit.PARALLEL);
});

test('sin empaquetar, el servidor de prueba reemplaza a https://host y no se mira el DNS', async () => {
  const urls = [];
  const get = gerrit.create({ base: 'http://127.0.0.1:9', lookup: async () => assert.fail('no mira el DNS'), fetch: async (url) => (urls.push(url), { status: 200, headers: { get: () => null }, text: async () => '"x"' }) });
  await get(HOST, '/projects/x/HEAD');
  assert.deepEqual(urls, ['http://127.0.0.1:9/projects/x/HEAD']);
  await assert.rejects(get('127.0.0.1', '/projects/x'), /no permitida/, 'el host se valida igual');
});

test('una consulta que tarda más que el tope de la página se corta y la respuesta tardía se descarta', async () => {
  let resolve;
  const desktop = { gerrit: () => new Promise((r) => (resolve = r)) };
  const { src } = connect(fakeGerrit(), {}, desktop);
  const ctl = new AbortController();
  const p = src.viaDesktop(`https://${HOST}/projects/x`, { signal: ctl.signal });
  ctl.abort();
  await assert.rejects(p, /aborted/);
  resolve({ status: 200, body: '[]' }); // llega tarde: nadie la toma
});

test('con más de 500 ramas, la por defecto (HEAD) y las fijadas entran aunque la lista se corte antes', async () => {
  const g = repo();
  for (let i = 0; i < 600; i++) g.branches.set(`aml/${String(i).padStart(3, '0')}`, sha('m1')); // antes que main por orden alfabético
  g.branches.set('zz-fijada', sha('m2'));
  const { src, errors } = connect(g, { pins: ['zz-fijada'] });
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.equal(src.data.repo.defaultBranch, 'main');
  assert.ok(src.known.has('main') && src.known.has('zz-fijada'), 'la por defecto y la fijada, pedidas sueltas');
  assert.ok(src.data.branches.has('main'));
  assert.equal(src.data.totalExact, false);
  assert.ok(g.calls.includes(`/projects/${P}/branches/main`));
});

test('las ramas que esperan porque se acabaron las consultas del ciclo no quedan perdidas: entran en los ciclos siguientes', async () => {
  const g = fakeGerrit();
  // cinco ramas con historias separadas de 40 commits cada una: cada ciclo alcanza para dos
  for (const r of ['a', 'b', 'c', 'd', 'e']) {
    g.push(r, `${r}0`);
    for (let i = 1; i < 40; i++) g.push(r, `${r}${i}`, [`${r}${i - 1}`]);
  }
  g.head = 'refs/heads/a';
  const { src, errors } = connect(g);
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.ok(src.data.branches.size < 5, `el primer ciclo no alcanza para todas: ${src.data.branches.size}`);
  assert.ok(![...src.known.values()].some((e) => e.miss), 'ninguna marcada como perdida');
  for (let i = 0; i < 4 && src.data.branches.size < 5; i++) {
    src.lastPoll.branches = 0;
    await src.cycle();
  }
  assert.equal(src.data.branches.size, 5, 'todas entran');
});

test('una rama fijada con paréntesis se pide escapada, y un host que el proceso principal rechaza se dice como no encontrado sin reintentar', async () => {
  const g = repo();
  for (let i = 0; i < 600; i++) g.branches.set(`aml/${String(i).padStart(3, '0')}`, sha('m1'));
  g.branches.set('fix(ui)', sha('m2'));
  const { src, errors } = connect(g, { pins: ['fix(ui)'] });
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.ok(g.calls.includes(`/projects/${P}/branches/fix%28ui%29`));
  assert.ok(src.known.has('fix(ui)'));
  const blocked = fakeGerrit();
  const desktop = { gerrit: gerrit.create({ fetch: blocked.fetch, lookup: async () => [{ address: '10.0.0.7' }] }) };
  const lost = connect(blocked, {}, desktop);
  await lost.src.cycle();
  assert.equal(lost.errors.length, 1);
  assert.equal(lost.errors[0].message.key, 'err.notFoundGerrit');
  assert.equal(lost.src.running, false, 'fatal: no reintenta para siempre');
  assert.equal(blocked.calls.length, 0);
});

test('cada cambio abierto se dibuja como una rama corta desde su padre, en su último patchset, y se va al cerrarse (ítem 242)', async () => {
  const g = repo();
  // el patchset de un cambio: un commit que no está en ninguna rama, con sus padres, como lo da o=CURRENT_COMMIT
  const patchset = (id, parent) => {
    g.commit(id, [parent]);
    const c = { ...g.commits.get(sha(id)) };
    g.commits.delete(sha(id)); // no se puede pedir suelto: tiene que llegar con la lista de cambios
    delete c.commit;
    return { current_revision: sha(id), revisions: { [sha(id)]: { _number: 1, commit: c } } };
  };
  g.commit('viejo', ['m1']); // un commit de main que la historia cargada no trae: el padre de un cambio que se pide aparte
  g.change(7, 'main', 'NEW', patchset('c7', 'm4'));
  g.change(8, 'feature', 'NEW', patchset('c8', 'viejo'));
  g.change(9, 'main'); // sin patchset legible: es un PR, no una rama
  const { src, updates, errors } = connect(g);
  await src.cycle();
  assert.deepEqual(errors, []);
  const { branches, commits, pulls } = src.data;
  assert.equal(branches.get('change/7')?.sha, sha('c7'), 'el cambio 7 es una rama en su patchset');
  assert.deepEqual([...commits.get(sha('c7')).parents], [sha('m4')], 'que sale del commit de main sobre el que se subió');
  assert.equal(commits.get(sha('c7')).message.split('\n')[0], 'commit c7');
  assert.equal(branches.get('change/8')?.sha, sha('c8'));
  assert.ok(commits.has(sha('viejo')), 'el padre que faltaba se pidió con las consultas del ciclo');
  assert.equal(branches.has('change/9'), false);
  assert.deepEqual([pulls.get(7).head, pulls.get(7).sameRepo, pulls.get(9).sameRepo], ['change/7', true, false], 'el PR dibujado va unido a su rama');
  assert.ok(!g.calls.some((c) => c.includes(`/commits/${sha('c7')}`)), 'el patchset no se pide suelto');
  assert.ok(g.calls.some((c) => c.startsWith('/changes/?') && c.includes('o=CURRENT_REVISION') && c.includes('o=CURRENT_COMMIT')));

  // un patchset nuevo mueve la rama; el cambio fusionado se va con su rama
  Object.assign(g.changes.get(7), patchset('c7b', 'm4'));
  g.changes.get(8).status = 'MERGED';
  src.lastPoll.pulls = 0;
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.equal(src.data.branches.get('change/7')?.sha, sha('c7b'));
  assert.equal(src.data.branches.has('change/8'), false, 'fusionado, ya no es una rama');
  const got = acts(updates);
  assert.ok(got.some((a) => a.branch === 'change/7' && a.kind === 'force'), 'el patchset nuevo es una enmienda: un force-push a la rama del cambio: ' + JSON.stringify(got));
  assert.ok(got.some((a) => a.kind === 'pr-merge' && a.number === 8));
  assert.ok(!got.some((a) => a.branch === 'change/8' && a.kind.startsWith('branch-')), 'la rama del cambio fusionado se va sin un aviso de rama borrada: lo dice el PR');
});

test('se dibujan como rama los 20 cambios abiertos más recientes; los demás quedan como PRs', async () => {
  const g = repo();
  for (let i = 1; i <= 25; i++) {
    g.commit(`p${i}`, ['m4']);
    const c = { ...g.commits.get(sha(`p${i}`)) };
    g.commits.delete(sha(`p${i}`));
    g.change(i, 'main', 'NEW', { current_revision: sha(`p${i}`), revisions: { [sha(`p${i}`)]: { commit: c } } });
  }
  const { src, errors } = connect(g);
  await src.cycle();
  assert.deepEqual(errors, []);
  const drawn = [...src.data.branches.keys()].filter((n) => n.startsWith('change/'));
  assert.equal(drawn.length, 20);
  assert.equal(src.data.pulls.size, 25);
  assert.equal(src.data.pulls.get(21).sameRepo, false);
});

test('con un filtro de ramas que no los deja, los cambios quedan como PRs solos; y un cambio nunca es la rama por defecto', async () => {
  const g = repo();
  g.commit('px', ['m4']);
  const c = { ...g.commits.get(sha('px')) };
  g.commits.delete(sha('px'));
  g.change(5, 'main', 'NEW', { current_revision: sha('px'), revisions: { [sha('px')]: { commit: c } } });
  const { src, errors } = connect(g, { filter: 'main' });
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.equal(src.data.branches.has('change/5'), false);
  assert.equal(src.data.pulls.get(5).sameRepo, false, 'sin rama dibujada, el PR no se une a ninguna');

  const h = repo();
  h.head = 'refs/heads/nada'; // HEAD apunta a una rama que no existe, y no hay main ni master
  h.branches.set('stable', h.branches.get('main'));
  h.branches.delete('main');
  h.commit('py', ['m4']);
  const d = { ...h.commits.get(sha('py')) };
  h.commits.delete(sha('py'));
  h.change(6, 'stable', 'NEW', { current_revision: sha('py'), revisions: { [sha('py')]: { commit: d } } });
  const two = connect(h);
  await two.src.cycle();
  assert.deepEqual(two.errors, []);
  assert.ok(two.src.data.branches.has('change/6'));
  assert.notEqual(two.src.data.repo.defaultBranch, 'change/6', 'la por defecto es una rama del proyecto');
});

/* ---------- la historia por gitiles (ítem 243) ---------- */

/** Un Gerrit de googlesource con su gitiles al lado: `/demo/proyecto/+log/<sha>?format=JSON&n=` da los `n` commits
    alcanzables desde `sha`, del más nuevo al más viejo, con sus padres, la fecha de gitiles y `next`. `mode` cambia la
    respuesta del log: 'ok', '404', 'html' (un 200 que no es JSON) o 'throw' (el puente rechaza, como una redirección). */
function fakeGitiles() {
  const g = fakeGerrit('demo-review.googlesource.com');
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  // la fecha de Gerrit (UTC) escrita como gitiles, en la zona -0800
  const time = (d) => {
    const t = new Date(Date.parse(d.replace(' ', 'T').replace(/\.\d+$/, 'Z')) - 8 * 3600e3);
    const p = (n) => String(n).padStart(2, '0');
    return `${DAYS[t.getUTCDay()]} ${MON[t.getUTCMonth()]} ${p(t.getUTCDate())} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}:${p(t.getUTCSeconds())} ${t.getUTCFullYear()} -0800`;
  };
  g.logMode = 'ok';
  g.gitiles = {
    origin: 'https://demo.googlesource.com',
    route(u) {
      const m = /^\/demo\/proyecto\/\+log\/([0-9a-f]{40})$/.exec(u.pathname);
      if (g.logMode === '404' || !m) return { status: 404, body: 'Not Found' };
      if (g.logMode === 'html') return { status: 200, body: '<html>login</html>' };
      if (g.logMode === 'empty') return { status: 200, body: ")]}'\n" + JSON.stringify({ log: [] }) };
      if (g.logMode === 'other') return { status: 200, body: ")]}'\n" + JSON.stringify({ log: [{ commit: 'no-es-un-sha', parents: [] }] }) };
      const n = Number(u.searchParams.get('n'));
      const seen = new Set();
      const stack = [m[1]];
      while (stack.length) {
        const s = stack.pop();
        if (seen.has(s) || !g.commits.has(s)) continue;
        seen.add(s);
        for (const p of g.commits.get(s).parents) stack.push(p.commit);
      }
      const all = [...seen].map((s) => g.commits.get(s)).sort((a, b) => b.committer.date.localeCompare(a.committer.date));
      const log = all.slice(0, n).map((c) => ({ commit: c.commit, tree: 'f'.repeat(40), parents: c.parents.map((p) => p.commit), author: { name: c.author.name, email: c.author.email, time: time(c.author.date) }, committer: { name: c.committer.name, email: c.committer.email, time: time(c.committer.date) }, message: c.message }));
      return { status: 200, body: ")]}'\n" + JSON.stringify(all.length > n ? { log, next: all[n].commit } : { log }) };
    },
  };
  const bridge = g.desktop.gerrit;
  g.logAsked = 0; // las consultas de log que la fuente le pidió al puente, también las que el puente rechaza
  g.desktop = {
    gerrit: async (host, path) => {
      if (path.includes('/+log/')) g.logAsked++;
      if (g.logMode === 'throw' && path.includes('/+log/')) throw new Error('redirect mode is set to error');
      return bridge(host, path);
    },
  };
  return g;
}

const logCalls = (g) => g.calls.filter((c) => c.includes('/+log/'));

test('gitiles: la historia de una rama llega en una consulta, con padres y fechas con su zona, sin pedir commit a commit', async () => {
  const g = fakeGitiles();
  g.push('main', 'c0');
  for (let i = 1; i < 120; i++) g.push('main', `c${i}`, [`c${i - 1}`]);
  g.push('feature', 'f1', ['c100']);
  const { src, errors } = connect(g, { depth: 60 });
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.equal(g.calls.filter((c) => c.includes('/commits/')).length, 0, 'ningún commit suelto');
  const logs = logCalls(g);
  assert.ok(logs.length >= 1 && logs.length <= 2, `una consulta por historia: ${logs}`);
  assert.ok(logs.every((c) => c.startsWith('https://demo.googlesource.com/demo/proyecto/+log/') && c.endsWith('?format=JSON&n=60')), String(logs));
  assert.ok(src.data.commits.size >= 60, `trae la profundidad, no 30: ${src.data.commits.size}`);
  const head = src.data.commits.get(sha('c119'));
  assert.deepEqual([...head.parents], [sha('c118')]);
  assert.equal(new Date(head.date).toISOString(), new Date(Date.UTC(2026, 0, 1) + 120 * 60000).toISOString(), 'la fecha con su zona, en UTC');
  assert.equal(head.message.split('\n')[0], 'commit c119');
  assert.equal(head.url, `https://demo.googlesource.com/demo/proyecto/+/${sha('c119')}`, 'el commit enlaza a su página de gitiles');
  // «Cargar más» sigue desde el corte con otra consulta de log
  const before = logCalls(g).length;
  const n = await src.loadMore('main');
  assert.ok(n > 0);
  assert.equal(logCalls(g).length, before + 1);
  assert.equal(g.calls.filter((c) => c.includes('/commits/')).length, 0);
});

test('gitiles: si nunca respondió (404, un 200 que no es JSON, un rechazo del puente o un log sin la cabeza), sigue commit a commit y no lo vuelve a pedir', async () => {
  for (const mode of ['404', 'html', 'throw', 'empty', 'other']) {
    const g = fakeGitiles();
    g.logMode = mode;
    g.push('main', 'm1');
    g.push('main', 'm2', ['m1']);
    g.push('feature', 'f1', ['m1']);
    const { src, errors } = connect(g);
    await src.cycle();
    assert.deepEqual(errors, [], mode);
    assert.ok(src.data.commits.has(sha('m2')) && src.data.commits.has(sha('f1')) && src.data.commits.has(sha('m1')), `${mode}: el grafo se llena igual`);
    assert.ok(g.calls.some((c) => c.includes('/commits/')), `${mode}: commit a commit`);
    assert.equal(g.logAsked, 1, `${mode}: gitiles se pidió una vez`);
    assert.equal(src.gitiles, null, mode);
    assert.equal(src.data.commits.get(sha('m2')).url, `https://demo-review.googlesource.com/q/commit:${sha('m2')}`, `${mode}: sin gitiles, el commit enlaza a la búsqueda`);
  }
});

test('gitiles: un fallo suelto después de responder no lo apaga; tres seguidos sí', async () => {
  const g = fakeGitiles();
  g.push('main', 'm1');
  g.push('main', 'm2', ['m1']);
  const { src } = connect(g);
  await src.cycle();
  assert.ok(src.gitiles, 'respondió');
  g.logMode = '404';
  for (const [i, id] of ['x1', 'x2'].entries()) {
    g.push(`b${i}`, id, ['m2']);
    assert.equal(await src.fetchBranch(sha(id)), sha(id), 'cae a commit a commit y la trae igual');
    assert.ok(src.gitiles, `tras ${i + 1} fallo(s) sigue`);
  }
  g.logMode = 'ok';
  g.push('b3', 'x3', ['m2']);
  await src.fetchBranch(sha('x3'));
  assert.equal(src.logFails, 0, 'una consulta buena reinicia la cuenta');
  g.logMode = '404';
  for (const id of ['y1', 'y2', 'y3']) {
    g.push(id, id, ['m2']);
    await src.fetchBranch(sha(id));
  }
  assert.equal(src.gitiles, null, 'tres seguidos lo apagan');
  const n = logCalls(g).length;
  g.push('z', 'z1', ['m2']);
  await src.fetchBranch(sha('z1'));
  assert.equal(logCalls(g).length, n, 'ya no lo pide');
});

test('gitiles: un servidor que no es de googlesource nunca pide +log', async () => {
  const g = fakeGerrit();
  g.push('main', 'm1');
  g.push('main', 'm2', ['m1']);
  const { src } = connect(g);
  await src.cycle();
  assert.equal(src.gitiles, null);
  assert.equal(logCalls(g).length, 0);
  assert.equal(src.data.commits.get(sha('m2')).url, `https://${HOST}/q/commit:${sha('m2')}`);
});

test('gitiles: el proceso principal solo admite el log exacto en <x>.googlesource.com', () => {
  const S = sha('a');
  const ok = [`/platform/build/+log/${S}?format=JSON&n=40`, `/gerrit/+log/${S}?format=JSON&n=100`, `/a-b/c_d/e.f/+log/${S}?format=JSON&n=1`];
  for (const p of ok) assert.equal(gerrit.target('android.googlesource.com', p), `https://android.googlesource.com${p}`, p);
  const bad = [
    `/p/+log/${S.toUpperCase()}?format=JSON&n=40`,
    `/p/+log/${S.slice(1)}?format=JSON&n=40`,
    `/p/+log/${S}?format=JSON&n=0`,
    `/p/+log/${S}?format=JSON&n=101`,
    `/p/+log/${S}?format=JSON&n=01`,
    `/p/+log/${S}?format=JSON&n=4&s=${S}`,
    `/p/+log/${S}?format=TEXT&n=4`,
    `/p/+log/${S}`,
    `/p/+log/refs/heads/main?format=JSON&n=4`,
    `/a/p/+log/${S}?format=JSON&n=4`,
    `/projects/x/+log/${S}?format=JSON&n=4`,
    `/changes/x/+log/${S}?format=JSON&n=4`,
    `/./p/+log/${S}?format=JSON&n=4`,
    `/../p/+log/${S}?format=JSON&n=4`,
    `/.git/+log/${S}?format=JSON&n=4`,
    `/p//q/+log/${S}?format=JSON&n=4`,
    `/p/+log/x/+log/${S}?format=JSON&n=4`,
    `/p%2Bq/+log/${S}?format=JSON&n=4`,
    `/p%2e%2e/+log/${S}?format=JSON&n=4`,
    `/p/%2Blog/${S}?format=JSON&n=4`,
    `/p/+/${S}?format=JSON&n=4`,
  ];
  for (const p of bad) assert.equal(gerrit.target('android.googlesource.com', p), '', p);
  for (const h of ['android-review.googlesource.com', 'review.opendev.org', 'android.googlesource.com.evil.io', 'googlesource.com', 'x.y.googlesource.com.', '-x.googlesource.com'])
    assert.equal(gerrit.target(h, ok[0]), '', h);
  assert.ok(gerrit.target('android-review.googlesource.com', '/projects/platform%2Fbuild'), 'la API de Gerrit sigue igual');
  assert.equal(gerrit.target('android.googlesource.com', '/projects/platform%2Fbuild'), 'https://android.googlesource.com/projects/platform%2Fbuild', 'la API de lectura sigue siendo de cualquier host de internet, como antes');
});

test('gitiles: la fecha se lee con su zona, sin Date.parse, y una mal formada no se inventa', async () => {
  const g = fakeGitiles();
  const { src } = connect(g);
  // un log de un solo commit con la fecha dada; gitilesDate es interna y se prueba por walkLog
  const read = async (time) => {
    g.gitiles.route = () => ({ status: 200, body: JSON.stringify({ log: [{ commit: sha(time), parents: [], author: { name: 'Ana', time }, committer: { name: 'Ana', time }, message: 'x' }] }) });
    assert.equal(await src.walkLog(sha(time), 1), 1, time);
    return src.data.commits.get(sha(time)).date;
  };
  assert.equal(new Date(await read('Mon Dec 21 07:52:58 2026 -0800')).toISOString(), '2026-12-21T15:52:58.000Z');
  assert.equal(new Date(await read('Tue Dec 22 01:02:03 2026 +0530')).toISOString(), '2026-12-21T19:32:03.000Z');
  assert.equal(new Date(await read('Thu Jan  1 00:00:00 2026 +0000')).toISOString(), '2026-01-01T00:00:00.000Z');
  const bad = await read('2026-12-21 07:52:58');
  // sin fecha leída, la fuente hace lo de siempre con un commit sin fecha; lo que no hace es leerla con otro formato, en
  // ninguna zona (de -14 h a +14 h de esa hora)
  assert.ok(Math.abs(bad - Date.UTC(2026, 11, 21, 7, 52, 58)) > 14 * 3600e3, `una fecha que no es de gitiles no se lee con otro formato: ${new Date(bad).toISOString()}`);
});

test('un repo sin ningún commit se dice vacío y se mira de nuevo con calma, sin contarlo como fallo', async () => {
  const { src, errors, GB } = connect(fakeGerrit());
  await src.cycle();
  assert.equal(errors[0]?.error?.kind, 'empty');
  assert.equal(GB.U.statusKey(src.status), 'status.errorEmpty');
  assert.ok(src.running && src.failures === 0 && src.status.nextAt - Date.now() >= 55000 && src.status.nextAt - Date.now() <= 60000, `reintenta en ${src.status.nextAt - Date.now()} ms`);
});
