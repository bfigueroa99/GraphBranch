#!/usr/bin/env node
/* Pruebas de la fuente de repos locales (js/sources/local.js) contra repositorios git reales creados en la
   prueba, leídos con electron/git.js como lo hace el proceso principal de la app de escritorio.

     node --test                  todas las pruebas (archivos *.test.mjs)
     node tools/local.test.mjs    solo estas

   La página no tiene red: el `fetch` del contexto falla si la fuente lo toca (nunca debe). */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const code = (file) => readFileSync(join(root, 'js', file), 'utf8');
const gitMain = createRequire(import.meta.url)('../electron/git.js');
const base = realpathSync(mkdtempSync(join(tmpdir(), 'gb-localsrc-')));
after(() => rmSync(base, { recursive: true, force: true }));

const env = { ...process.env, GIT_AUTHOR_NAME: 'Ana', GIT_AUTHOR_EMAIL: 'ana@example.com', GIT_COMMITTER_NAME: 'Ana', GIT_COMMITTER_EMAIL: 'ana@example.com' };
const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, env, encoding: 'utf8' }).trim();
const commit = (dir, file, text, msg) => {
  writeFileSync(join(dir, file), text);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', msg);
  return git(dir, 'rev-parse', 'HEAD');
};
let n = 0;
function makeRepo() {
  const dir = join(base, `r${++n}`);
  mkdirSync(dir);
  git(dir, 'init', '-q', '-b', 'main');
  return dir;
}

/** Carga util.js, github.js y local.js con un GBDesktop.git que lee de electron/git.js. */
function load() {
  const listeners = new Set();
  const calls = { watch: 0, unwatch: 0, owners: 0, ahead: 0 };
  const ctx = vm.createContext({
    console: { ...console, warn() {} },
    setTimeout,
    clearTimeout,
    URL,
    AbortController,
    fetch: () => Promise.reject(new Error('un repo local no usa la red')),
    navigator: { onLine: true },
    document: { hidden: false, addEventListener() {}, removeEventListener() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener() {},
    removeEventListener() {},
  });
  ctx.window = ctx;
  ctx.GBDesktop = {
    git: {
      branches: (id, marks) => gitMain.branches(id, marks),
      log: (id, sha, exclude, count) => gitMain.log(id, sha, exclude, count),
      isAncestor: (id, a, b) => gitMain.isAncestor(id, a, b),
      ahead: (id, from, to) => (calls.ahead++, gitMain.ahead(id, from, to)),
      upstream: (id, name) => gitMain.upstream(id, name),
      pathLog: (id, sha, file, n) => gitMain.pathLog(id, sha, file, n),
      blame: (id, sha, file) => gitMain.blame(id, sha, file),
      people: (id, sha) => gitMain.people(id, sha),
      year: (id, sha) => gitMain.year(id, sha),
      lines: (id, sha) => gitMain.lines(id, sha),
      sizes: (id, sha) => gitMain.sizes(id, sha),
      stashes: (id) => gitMain.stashes(id),
      worktrees: (id) => gitMain.worktrees(id),
      unpushed: (id) => gitMain.unpushed(id),
      files: (id, sha, from) => gitMain.files(id, sha, from),
      ages: (id, sha, from) => gitMain.ages(id, sha, from),
      codeOwners: (id) => (calls.owners++, gitMain.codeOwners(id)),
      watch: async () => void calls.watch++,
      unwatch: async () => void calls.unwatch++,
      onChange: (fn) => (listeners.add(fn), () => listeners.delete(fn)),
    },
  };
  vm.runInContext(code('util.js'), ctx, { filename: 'util.js' });
  vm.runInContext(
    `GB.i18n = { msg: (k, p) => ({ key: k, params: p }), text: (m) => (m && m.key) || String(m ?? ''),
       timeAgo: () => '', fmtNum: String, fmtDate: String, fmtDateTime: String };`,
    ctx,
  );
  vm.runInContext(code('sources/github-parse.js'), ctx, { filename: 'sources/github-parse.js' });
  vm.runInContext(code('sources/github.js'), ctx, { filename: 'sources/github.js' });
  vm.runInContext(code('sources/local.js'), ctx, { filename: 'sources/local.js' });
  vm.runInContext(code('health.js'), ctx, { filename: 'health.js' });
  return { GB: ctx.GB, ctx, emit: (id) => listeners.forEach((fn) => fn(id)), calls };
}

/** Ciclos hasta que no quede ninguna rama esperando su historia; devuelve las actividades de todos. */
async function settle(src, initial = false) {
  const acts = [];
  for (let i = 0; i < 20; i++) {
    acts.push(...(await src.poll(initial && i === 0)));
    src.data.loaded = true;
    if (!src.data.pending) break;
  }
  return acts;
}

async function open(dir, opts = {}) {
  const { GB, ...rest } = load();
  const { id, name } = await gitMain.allow(dir);
  return { src: new GB.LocalGitSource({ id, name, ...opts }), id, name, GB, ...rest };
}

test('carga las ramas locales con su historia, sin red y sin enlaces a la web', async () => {
  const dir = makeRepo();
  const c1 = commit(dir, 'a.txt', '1\n', 'uno');
  const c2 = commit(dir, 'a.txt', '2\n', 'dos');
  git(dir, 'checkout', '-q', '-b', 'feature/x');
  const c3 = commit(dir, 'b.txt', '3\n', 'tres en la rama sin publicar');
  git(dir, 'checkout', '-q', 'main');
  const { src, name } = await open(dir);
  await settle(src, true);
  const d = src.data;
  assert.equal(d.repo.defaultBranch, 'main');
  assert.equal(d.repo.name, name);
  assert.equal(d.repo.url, null);
  assert.equal(d.repo.local, true);
  assert.equal(src.givesReviews(), false, 'una carpeta local no tiene PRs ni revisiones');
  // lo cuenta git y no el /compare de GitHub (ítem 260): con red sería un rechazo, el `fetch` de aquí falla
  assert.equal((await src.aheadBehind('feature/x'))[0].base, 'main');
  assert.deepEqual([...d.branches.keys()].sort(), ['feature/x', 'main']);
  assert.equal(d.branches.get('main').isDefault, true);
  assert.equal(d.branches.get('feature/x').sha, c3);
  assert.deepEqual([...d.commits.keys()].sort(), [c1, c2, c3].sort());
  assert.deepEqual([...d.commits.get(c3).parents], [c2]);
  assert.equal(d.commits.get(c3).author.name, 'Ana');
  assert.equal(d.commits.get(c3).url, null);
  assert.equal(d.totalBranches, 2);
  assert.equal(d.pending, 0);
});

test('un commit, una rama nueva, un force-push y un borrado salen como actividades', async () => {
  const dir = makeRepo();
  commit(dir, 'a.txt', '1\n', 'uno');
  const { src } = await open(dir);
  await settle(src, true);

  const c2 = commit(dir, 'a.txt', '2\n', 'dos');
  let acts = await settle(src);
  assert.deepEqual(acts.map((a) => [a.kind, a.branch, a.url]), [['push', 'main', undefined]]);
  assert.equal(src.data.branches.get('main').sha, c2);

  git(dir, 'checkout', '-q', '-b', 'nueva');
  const c3 = commit(dir, 'b.txt', '3\n', 'tres');
  acts = await settle(src);
  assert.deepEqual(acts.map((a) => [a.kind, a.branch, a.url]), [['branch-create', 'nueva', null]]);
  assert.equal(src.data.branches.get('nueva').sha, c3);

  git(dir, 'commit', '-q', '--amend', '-m', 'tres, reescrito');
  const c3b = git(dir, 'rev-parse', 'HEAD');
  acts = await settle(src);
  assert.deepEqual(acts.map((a) => [a.kind, a.branch]), [['force', 'nueva']]);
  assert.equal(src.data.branches.get('nueva').sha, c3b);

  git(dir, 'checkout', '-q', 'main');
  git(dir, 'merge', '-q', '--no-ff', '-m', 'une nueva', 'nueva');
  acts = await settle(src);
  assert.deepEqual(acts.map((a) => [a.kind, a.branch]), [['merge', 'main']]);

  git(dir, 'branch', '-q', '-D', 'nueva');
  acts = await settle(src);
  assert.deepEqual(acts.map((a) => [a.kind, a.branch]), [['branch-delete', 'nueva']]);
  assert.ok(!src.data.branches.has('nueva'));
});

test('un aviso del proceso principal adelanta el ciclo y solo si es de su carpeta; al detenerla deja de vigilar', async () => {
  const dir = makeRepo();
  commit(dir, 'a.txt', '1\n', 'uno');
  const { src, id, emit, calls } = await open(dir);
  const updates = [];
  src.on('update', (u) => updates.push(u));
  src.start();
  for (let i = 0; i < 100 && !src.data.loaded; i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(src.data.loaded, 'no cargó');
  assert.equal(calls.watch, 1);
  const before = updates.length;
  const c2 = commit(dir, 'a.txt', '2\n', 'dos');
  emit('otra-carpeta');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(updates.length, before, 'un aviso de otra carpeta no tiene que correr un ciclo');
  emit(id);
  for (let i = 0; i < 100 && updates.length === before; i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(updates.length > before, 'el aviso no adelantó el ciclo');
  assert.equal(src.data.branches.get('main').sha, c2);
  src.stop();
  assert.equal(calls.unwatch, 1);
});

test('una carpeta desconocida o que ya no es un repo es un error que corta la carga, con su mensaje', async () => {
  const { GB } = load();
  const src = new GB.LocalGitSource({ id: '0123456789ab', name: 'perdida' });
  await assert.rejects(src.poll(true), (err) => err.kind === 'notfound' && err.msg.key === 'err.notFoundLocal' && err.msg.params.repo === 'perdida');
});

test('fuera de la app de escritorio (sin GBDesktop) también es un error claro, sin colgarse', async () => {
  const { GB, ctx } = load();
  delete ctx.GBDesktop;
  const src = new GB.LocalGitSource({ id: '0123456789ab', name: 'web' });
  await assert.rejects(src.poll(true), (err) => err.kind === 'notfound');
});

test('por delante y por detrás de la rama por defecto (ítem 365): lo cuenta git, una vez por par de puntas', async () => {
  const dir = makeRepo();
  commit(dir, 'README.md', 'hola\n', 'uno');
  git(dir, 'checkout', '-q', '-b', 'rama');
  commit(dir, 'a.txt', 'a\n', 'dos');
  commit(dir, 'b.txt', 'b\n', 'tres');
  git(dir, 'checkout', '-q', 'main');
  commit(dir, 'c.txt', 'c\n', 'cuatro');
  const { src, calls } = await open(dir);
  await settle(src, true);
  assert.equal(src.givesAhead('no-está'), false);
  const [r] = await src.aheadBehind('rama');
  assert.deepEqual({ ...r }, { base: 'main', ahead: 2, behind: 1 });
  await src.aheadBehind('rama');
  assert.equal(calls.ahead, 1);
  await assert.rejects(gitMain.ahead(src.id, '--all', r.base), /commit inválido/);
});

test('la remota que sigue una rama (ítem 366): cuánto falta publicar, si ya no existe o si nunca se publicó', async () => {
  const origen = makeRepo();
  commit(origen, 'README.md', 'hola\n', 'uno');
  git(origen, 'branch', 'vieja');
  const dir = `${origen}-clon`;
  execFileSync('git', ['clone', '-q', origen, dir]);
  git(dir, 'config', 'user.name', 'Ana');
  git(dir, 'config', 'user.email', 'ana@example.com');
  git(dir, 'checkout', '-q', 'vieja');
  git(dir, 'checkout', '-q', '-b', 'mia', '--no-track', 'main');
  git(dir, 'checkout', '-q', 'main');
  commit(dir, 'a.txt', 'a\n', 'dos');
  git(origen, 'branch', '-D', 'vieja');
  git(dir, 'fetch', '-q', '--prune');
  const { src } = await open(dir);
  await settle(src, true);
  const de = async (name) => JSON.parse(JSON.stringify(await src.aheadBehind(name)));
  assert.deepEqual(await de('main'), [null, { base: 'origin/main', ahead: 1, behind: 0 }]);
  assert.deepEqual(await de('vieja'), [{ base: 'main', ahead: 0, behind: 1 }, { base: 'origin/vieja', gone: true }]);
  assert.deepEqual(await de('mia'), [{ base: 'main', ahead: 0, behind: 1 }, { none: true }]);
  assert.equal(await gitMain.upstream(src.id, 'no-está'), null);
});

test('quién tocó un archivo y el filtro por ruta (ítem 339): los contesta git, por tramos y con la ruta literal', async () => {
  const dir = makeRepo();
  mkdirSync(join(dir, 'src'));
  const c1 = commit(dir, 'src/a b.js', 'uno\ndos\ntres\n', 'el primero');
  const c2 = commit(dir, 'src/a b.js', 'uno\nDOS\ntres\n', 'el del medio');
  const c3 = commit(dir, 'otro*.txt', 'x\n', 'otro');
  const { src } = await open(dir);
  await settle(src, true);
  const log = await src.fileLog('src/a b.js', c3);
  assert.deepEqual(log.map((x) => [x.sha, x.author, x.message]), [[c2, 'Ana', 'el del medio'], [c1, 'Ana', 'el primero']]);
  assert.ok(Math.abs(log[0].date - Date.now()) < 60e3);
  const lines = await src.fileBlame('src/a b.js', c3);
  assert.deepEqual(lines.map((x) => [x.from, x.to, x.sha, x.author, x.message]), [[1, 1, c1, 'Ana', 'el primero'], [2, 2, c2, 'Ana', 'el del medio'], [3, 3, c1, 'Ana', 'el primero']]);
  assert.equal(await src.fileBlame('no-está.js', c3), null);
  assert.deepEqual([...(await src.commitsByPath('src'))].sort(), [c1, c2].sort(), 'una carpeta');
  assert.deepEqual([...(await src.commitsByPath('otro*.txt'))], [c3]);
  assert.equal((await src.commitsByPath('*.js')).size, 0, 'sin comodines');
  assert.equal((await src.commitsByPath(':(top)src')).size, 0, 'ni la magia de git');
  await assert.rejects(gitMain.blame(src.id, '--output=x', 'a'), /commit inválido/);
});

test('files: el árbol de la rama por defecto y lo que cambió en las demás, sin enlaces', async () => {
  const dir = makeRepo();
  commit(dir, 'README.md', 'hola\n', 'uno');
  git(dir, 'checkout', '-q', '-b', 'rama');
  const c2 = commit(dir, 'nuevo.txt', 'a\nb\n', 'dos');
  git(dir, 'checkout', '-q', 'main');
  const { src } = await open(dir);
  await settle(src, true);
  const main = await src.files({ name: 'main', sha: src.data.branches.get('main').sha, isDefault: true });
  assert.equal(main.kind, 'tree');
  assert.deepEqual(main.files.map((f) => [f.path, f.size, f.url]), [['README.md', 5, null]]);
  const ages = await src.fileAges({ sha: src.data.branches.get('main').sha, isDefault: true });
  assert.ok(Math.abs(ages.at.get('README.md') - Date.now()) < 60e3, 'la fecha de su último cambio, aparte');
  assert.deepEqual([...(await src.fileAges({ sha: c2, isDefault: false })).at.keys()], ['nuevo.txt']);
  const rama = await src.files({ name: 'rama', sha: c2, isDefault: false });
  assert.equal(rama.kind, 'diff');
  assert.equal(rama.base, 'main');
  assert.deepEqual(rama.files.map((f) => [f.path, f.status, f.add, f.del, f.url]), [['nuevo.txt', 'added', 2, 0, null]]);
});

test('parseRepo entiende local:<id>/<nombre> y lo distingue de GitHub y GitLab', async () => {
  const { GB } = load();
  assert.deepEqual({ ...GB.U.parseRepo('local:0123456789ab/mi proyecto') }, { host: 'local', owner: '0123456789ab', name: 'mi proyecto' });
  assert.equal(GB.U.parseRepo('local:zzz/x'), null);
  assert.equal(GB.U.parseRepo('local:0123456789ab/'), null);
  assert.equal(GB.U.parseRepo('a/b').host, undefined);
});

test('parseRepo rechaza owner o nombre hechos solo de puntos (.., .) en GitHub', async () => {
  const { GB } = load();
  for (const x of ['../x', 'x/..', '../..', './x', 'x/.', 'https://github.com/../x', 'git@github.com:x/..']) {
    assert.equal(GB.U.parseRepo(x), null, x);
  }
  assert.deepEqual({ ...GB.U.parseRepo('a.b/c-d.js') }, { owner: 'a.b', name: 'c-d.js' });
  assert.deepEqual({ ...GB.U.parseRepo('.github/.github') }, { owner: '.github', name: '.github' });
});

test('codeOwners: el CODEOWNERS de HEAD, pedido una vez y otra vez tras un aviso de cambio (checkout o commit) de su carpeta (ítem 246)', async () => {
  const dir = makeRepo();
  commit(dir, 'CODEOWNERS', '* @main\n', 'dueños en main');
  git(dir, 'checkout', '-q', '-b', 'otra');
  commit(dir, 'CODEOWNERS', '* @otra\n', 'dueños en otra');
  git(dir, 'checkout', '-q', 'main');
  const { src, id, emit, calls } = await open(dir);
  src.start();
  try {
    for (let i = 0; i < 100 && !src.data.loaded; i++) await new Promise((r) => setTimeout(r, 50));
    const plain = (x) => JSON.parse(JSON.stringify(x));
    assert.deepEqual(plain(await src.codeOwners()), { path: 'CODEOWNERS', text: '* @main\n' });
    await src.codeOwners();
    assert.equal(calls.owners, 1, 'una vez hasta que algo cambie');
    emit('otra-carpeta');
    await src.codeOwners();
    assert.equal(calls.owners, 1, 'un aviso de otra carpeta no lo borra');
    git(dir, 'checkout', '-q', 'otra');
    emit(id);
    assert.deepEqual(plain(await src.codeOwners()), { path: 'CODEOWNERS', text: '* @otra\n' }, 'tras el checkout, el de la rama sacada');
    assert.equal(calls.owners, 2);
  } finally {
    src.stop(); // también si algo falla: una fuente andando dejaría la prueba colgada
  }
});

test('una carpeta recién creada, sin commits, se dice vacía; y un fallo del git de esta máquina no se rotula como de un servicio', async () => {
  const { src, GB } = await open(makeRepo());
  src.running = true;
  await src.loop();
  clearTimeout(src.timer);
  assert.equal(src.status.error?.kind, 'empty');
  assert.equal(src.status.message.params.repo, src.name, 'por su nombre, no por su id interno');
  assert.ok(src.status.nextAt - Date.now() <= 4000, 'se mira tan seguido como cualquier carpeta');
  assert.equal(GB.U.statusKey({ state: 'error', error: src.toError({ message: 'fatal: bad object' }) }), 'status.errorGit');
});

test('abrir la salud de una carpeta no pregunta nada por la red: su nombre no sale del equipo (iteración 407)', async () => {
  const dir = makeRepo();
  commit(dir, 'a.txt', '1', 'uno');
  const { src, ctx, GB } = await open(dir);
  const pedidas = [];
  ctx.fetch = async (url) => (pedidas.push(String(url)), Promise.reject(new TypeError('Failed to fetch')));
  await settle(src, true);
  const deLaSalud = [...code('app.js').matchAll(/asked\.(sync\w+)\(([^)]*)\)/g)].map((m) => m[1]).concat(GB.GitHubSource.HEALTH_ASKS);
  assert.ok(deLaSalud.includes('syncForks') && deLaSalud.includes('syncCodeFrequency') && deLaSalud.length > 12, deLaSalud.join(' '));
  for (const k of GB.GitHubSource.HEALTH_ASKS) assert.equal(typeof src[k], 'function', `${k}: la salud la pide y ninguna fuente la tiene`); // una carpeta hereda las de GitHub y suma las suyas
  for (const k of new Set(deLaSalud)) await src[k]?.(k === 'syncFirstCommits' || k === 'syncPrReviews' ? [1] : undefined).catch(() => {});
  assert.deepEqual(pedidas, []);
  assert.ok(!src.data.forksFailed, 'y no lo cuenta como un fallo');
});

test('los tags de una carpeta (ítem 351): livianos y anotados, sobre su commit, y uno nuevo llega con el ciclo siguiente', async () => {
  const dir = makeRepo();
  const c1 = commit(dir, 'a.txt', '1\n', 'uno');
  const c2 = commit(dir, 'a.txt', '2\n', 'dos');
  git(dir, 'tag', 'v1.0', c1);
  git(dir, 'tag', '-a', 'v2.0', '-m', 'anotado', c2);
  git(dir, 'tag', 'arbol', `${c2}^{tree}`); // no lleva a un commit
  const { src } = await open(dir);
  await settle(src, true);
  const plain = (s) => JSON.parse(JSON.stringify([...s.data.tags].sort((a, b) => (a[1][0] < b[1][0] ? -1 : 1))));
  assert.deepEqual(plain(src), [[c1, ['v1.0']], [c2, ['v2.0']]]);
  git(dir, 'tag', 'v2.0-lts', c2);
  await src.poll(false);
  assert.deepEqual(plain(src)[1], [c2, ['v2.0', 'v2.0-lts'].sort((a, b) => src.data.tags.get(c2).indexOf(a) - src.data.tags.get(c2).indexOf(b))]);
  const off = await open(dir, { marks: false });
  await settle(off.src, true);
  assert.equal(off.src.data.tags.size, 0, 'apagados en Ajustes no se ven');
  assert.equal((await gitMain.branches(off.src.id, false)).tags.length, 0, 'ni se le piden a git');
});

/** Un commit con autor y fecha propios. */
const commitBy = (dir, name, date, text) => {
  writeFileSync(join(dir, 'h.txt'), text);
  git(dir, 'add', '-A');
  execFileSync('git', ['commit', '-q', '-m', text], { cwd: dir, env: { ...env, GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: 'x@example.com', GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
  return git(dir, 'rev-parse', 'HEAD');
};
const healthOf = (GB, src, now = Date.now()) => JSON.parse(JSON.stringify(GB.health.compute(src.data, [], now)));

test('quién sostuvo el proyecto, en una carpeta local (ítem 352): toda la historia, con .mailmap, sin merges ni bots', async () => {
  const dir = makeRepo();
  writeFileSync(join(dir, '.mailmap'), 'Beatriz <x@example.com> Bea <x@example.com>\n');
  commitBy(dir, 'Bea', '2024-01-07T12:00:00Z', '1'); // domingo
  commitBy(dir, 'Beatriz', '2024-01-13T23:00:00Z', '2'); // sábado de la misma semana
  commitBy(dir, 'dependabot[bot]', '2024-01-14T01:00:00Z', '3');
  commitBy(dir, 'Carla', '2025-06-01T12:00:00Z', '4');
  const { src, GB } = await open(dir, { depth: 1 });
  await settle(src, true);
  assert.deepEqual(await Promise.all([src.syncHistory(), src.syncHistory()]), [true, false], 'dos a la vez, una llamada');
  assert.deepEqual(JSON.parse(JSON.stringify(src.data.history.weeks)), [
    { login: 'Beatriz', total: 2, weeks: [[Date.UTC(2024, 0, 7), 2]] },
    { login: 'Carla', total: 1, weeks: [[Date.UTC(2025, 5, 1), 1]] },
  ]);
  const h = healthOf(GB, src, Date.UTC(2025, 5, 3)).history;
  assert.deepEqual([h.total, h.active, h.rows.map((r) => [r.login, r.url])], [2, 1, [['Beatriz', null], ['Carla', null]]]);
  assert.equal(await src.syncHistory(), false, 'reabrir el panel enseguida no la vuelve a leer');
});

test('el calendario de commits del año, en una carpeta local (ítem 353): cada commit en su día, y lo de antes no cuenta', async () => {
  const dir = makeRepo();
  const day = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10) + 'T12:00:00Z';
  commitBy(dir, 'Ana', day(500), '0');
  commitBy(dir, 'Ana', day(200), '1');
  commitBy(dir, 'Bea', day(10), '2');
  commitBy(dir, 'Ana', day(10), '3');
  const { src, GB } = await open(dir, { depth: 1 });
  await settle(src, true);
  assert.equal(await src.syncCommitYear(), true);
  const y = healthOf(GB, src).year;
  assert.deepEqual([y.total, y.active, y.weeks.length], [3, 2, 53]);
  assert.deepEqual(y.best, { time: Date.parse(day(10).slice(0, 10)), n: 2 });
});

test('las líneas por semana, en una carpeta local (ítem 354): lo añadido y lo borrado en su semana, sin correr el diff del repo', async () => {
  const dir = makeRepo();
  const day = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10) + 'T12:00:00Z';
  commitBy(dir, 'Ana', day(200), 'vieja');
  commitBy(dir, 'Ana', day(15), 'a\nb\nc\n');
  commitBy(dir, 'Ana', day(8), 'a\n');
  git(dir, 'config', 'diff.external', 'no-existe-este-programa');
  const { src, GB } = await open(dir, { depth: 1 });
  await settle(src, true);
  assert.equal(await src.syncCodeFrequency(), true);
  const weeks = JSON.parse(JSON.stringify(src.data.codeFreq.weeks));
  assert.equal(weeks.length, 12);
  assert.deepEqual(weeks.filter((w) => w.added || w.deleted).map((w) => [w.added, w.deleted]), [[3, 1], [0, 2]]);
  assert.ok(healthOf(GB, src));
});

test('los lenguajes, en una carpeta local (ítem 355): por extensión, sin datos, textos ni lo de terceros', async () => {
  const dir = makeRepo();
  mkdirSync(join(dir, 'node_modules'));
  writeFileSync(join(dir, 'node_modules', 'x.js'), 'x'.repeat(5000));
  writeFileSync(join(dir, 'datos.json'), 'x'.repeat(5000));
  writeFileSync(join(dir, 'LEEME.md'), 'x'.repeat(5000));
  writeFileSync(join(dir, 'app.min.js'), 'x'.repeat(5000));
  writeFileSync(join(dir, 'a.TS'), 'x'.repeat(200));
  writeFileSync(join(dir, 'b.tsx'), 'x'.repeat(100));
  writeFileSync(join(dir, 'Makefile'), 'x'.repeat(100));
  commit(dir, 'c.py', 'x'.repeat(600), 'uno');
  const { src, GB } = await open(dir, { depth: 1 });
  await settle(src, true);
  assert.equal(await src.syncLanguages(), true);
  assert.deepEqual(JSON.parse(JSON.stringify(src.data.languages.list)), [{ name: 'Python', bytes: 600 }, { name: 'TypeScript', bytes: 300 }, { name: 'Makefile', bytes: 100 }]);
  assert.deepEqual(healthOf(GB, src).languages.rows[0], { name: 'Python', share: 0.6 });
});

test('lo guardado con git stash (ítem 361): lo más nuevo primero, con su mensaje y su edad; sin nada, la sección no sale', async () => {
  const dir = makeRepo();
  commit(dir, 'a.txt', 'uno', 'uno');
  const { src, GB } = await open(dir, { depth: 5 });
  await settle(src, true);
  assert.equal(await src.syncStashes(), true);
  assert.equal(healthOf(GB, src).stashes, null);
  for (const text of ['dos', 'tres']) {
    writeFileSync(join(dir, 'a.txt'), text);
    git(dir, 'stash', 'push', '-m', `a medias: ${text}`);
  }
  assert.equal(await src.syncStashes(), false, 'no más de una vez por minuto');
  src.lastPoll.stashes = 0;
  assert.equal(await src.syncStashes(), true);
  const s = JSON.parse(JSON.stringify(healthOf(GB, src).stashes));
  assert.equal(s.total, 2);
  assert.deepEqual(s.rows.map((r) => [r.number, r.message]), [['stash@{0}', 'On main: a medias: tres'], ['stash@{1}', 'On main: a medias: dos']]);
  assert.ok(s.rows.every((r) => r.age >= 0));
});

test('las otras carpetas de trabajo (ítem 362): su rama o su commit, la que ya no está en el disco, y nunca la ruta', async () => {
  const dir = makeRepo();
  commit(dir, 'a.txt', 'uno', 'uno');
  const { src, GB } = await open(dir, { depth: 5 });
  await settle(src, true);
  await src.syncWorktrees();
  assert.equal(healthOf(GB, src).worktrees, null, 'con una sola carpeta no hay nada que decir');
  const at = (name) => join(dir, '..', `${basename(dir)}-${name}`);
  git(dir, 'worktree', 'add', '-q', '-b', 'arreglo', at('arreglo con espacio'));
  git(dir, 'worktree', 'add', '-q', '--detach', at('suelta'));
  rmSync(at('suelta'), { recursive: true });
  await settle(src);
  src.lastPoll.worktrees = 0;
  assert.equal(await src.syncWorktrees(), true);
  assert.ok(!JSON.stringify(src.data.worktrees).includes('/'), 'la ruta no llega a la página');
  const { total, rows } = JSON.parse(JSON.stringify(healthOf(GB, src).worktrees));
  assert.equal(total, 2);
  const [a, b] = rows.sort((x, y) => (x.folder < y.folder ? -1 : 1));
  assert.deepEqual([a.folder, a.head, a.on, a.gone], [`${basename(dir)}-arreglo con espacio`, 'arreglo', 'arreglo', false]);
  assert.deepEqual([b.head, b.gone], ['', true]);
  assert.match(b.on, /^[0-9a-f]{7}$/);
  // abierta desde una de ellas, se listan las demás, la principal también, y no ella misma
  const linked = await open(at('arreglo con espacio'), { depth: 5 });
  assert.deepEqual(JSON.parse(JSON.stringify(await gitMain.worktrees(linked.src.id))).map((w) => w.folder).sort(), [basename(dir), `${basename(dir)}-suelta`]);
  rmSync(at('arreglo con espacio'), { recursive: true, force: true });
});

test('ramas con commits sin publicar (ítem 363): cuántos no están en ninguna remota, aunque la rama no siga a nadie', async () => {
  const dir = makeRepo();
  commit(dir, 'a.txt', 'uno', 'uno');
  const { src, GB } = await open(dir, { depth: 5 });
  await settle(src, true);
  await src.syncUnpushed();
  assert.equal(healthOf(GB, src).unpushed, null, 'sin remotas no hay con qué comparar');
  git(dir, 'update-ref', 'refs/remotes/origin/main', 'HEAD'); // lo último que se publicó
  git(dir, 'checkout', '-q', '-b', 'nueva');
  commit(dir, 'b.txt', 'dos', 'dos');
  commit(dir, 'b.txt', 'tres', 'tres');
  git(dir, 'branch', 'publicada', 'main');
  await settle(src);
  src.lastPoll.unpushed = 0;
  assert.equal(await src.syncUnpushed(), true);
  const { total, rows } = JSON.parse(JSON.stringify(healthOf(GB, src).unpushed));
  assert.equal(total, 1);
  assert.deepEqual([rows[0].name, rows[0].n], ['nueva', 2]);
});
