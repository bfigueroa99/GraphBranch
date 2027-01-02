#!/usr/bin/env node
/* Pruebas de la fuente de GitHub (js/sources/github.js) contra una API simulada: sin red ni navegador.

     node --test                    todas las pruebas (archivos *.test.mjs)
     node tools/github.test.mjs     solo estas

   La API falsa sirve el repo o/r con ETag (responde 304 si nada cambió) y puede hacer
   fallar por red una consulta concreta, para probar qué pasa con un ciclo que se corta. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { fakeGitHub, fakeGraphQL } from './fake-github.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const code = (file) => readFileSync(join(root, 'js', file), 'utf8');

/** Carga util.js y github.js en un contexto aislado cuyo `fetch` es el de la API falsa. */
function load(gh) {
  const ctx = vm.createContext({
    console: { ...console, warn() {} }, // los avisos de "se usa otro modo" ensucian la salida
    setTimeout,
    clearTimeout,
    URL,
    AbortController,
    TextEncoder,
    TextDecoder,
    btoa,
    atob,
    fetch: gh.fetch,
    navigator: { get onLine() { return gh.online !== false; } },
    document: { hidden: false, addEventListener() {}, removeEventListener() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    addEventListener() {},
    removeEventListener() {},
  });
  ctx.window = ctx;
  vm.runInContext(code('util.js'), ctx, { filename: 'util.js' });
  // i18n mínimo: los mensajes quedan como su clave
  vm.runInContext(
    `GB.i18n = { msg: (k, p) => ({ key: k, params: p }), text: (m) => (m && m.key) || String(m ?? ''),
       timeAgo: () => '', fmtNum: String, fmtDate: String, fmtDateTime: String };`,
    ctx,
  );
  vm.runInContext(code('agents.js'), ctx, { filename: 'agents.js' });
  vm.runInContext(code('project.js'), ctx, { filename: 'project.js' }); // el tablero de un GitHub Project (ítem 239)
  vm.runInContext(code('sources/github-parse.js'), ctx, { filename: 'sources/github-parse.js' });
  vm.runInContext(code('sources/github.js'), ctx, { filename: 'sources/github.js' });
  vm.runInContext(code('health.js'), ctx, { filename: 'health.js' }); // para ver lo que el panel de salud hace con lo cargado
  return ctx.GB;
}


const plain = (x) => JSON.parse(JSON.stringify(x));

/** Fuente conectada a la API falsa (sin token, salvo que se pida); `cycle()` corre un ciclo de sondeo completo. */
function connect(gh, token = '', apiUrl = '', marks = true) {
  const GB = load(gh);
  const src = new GB.GitHubSource({ owner: 'o', name: 'r', token, apiUrl, marks });
  const updates = [];
  const errors = [];
  src.on('update', (u) => updates.push(u));
  src.on('status', (s) => s.state === 'error' && errors.push(s.error));
  src.running = true;
  src.cycle = async () => {
    await src.loop();
    clearTimeout(src.timer); // el próximo ciclo lo corre la prueba
  };
  return { src, updates, errors, GB };
}

/** Las actividades que vienen de eventos del repo (en un arreglo de este contexto, no del de la app). */
const ids = (u) => Array.from(u?.activities || [], (a) => a.id).filter((id) => id.startsWith('ev:'));

/* Un ciclo que se corta a la mitad no debe dar por vistos sus eventos: el reintento los muestra. */

test('carga inicial cortada: el reintento muestra los eventos del repo', async () => {
  const gh = fakeGitHub();
  gh.commit('a1');
  gh.branches.set('main', 'a1');
  gh.event('WatchEvent', { action: 'started' });
  gh.event('IssuesEvent', { action: 'opened', issue: { number: 1, title: 'falla', html_url: 'https://github.com/o/r/issues/1' } });
  const { src, updates, errors } = connect(gh);

  gh.failOnce = (path) => path.startsWith('/repos/o/r/branches'); // después de leer los eventos
  await src.cycle();
  assert.equal(updates.length, 0);
  assert.equal(errors.length, 1);

  await src.cycle();
  assert.equal(updates.length, 1);
  assert.equal(updates[0].initial, true);
  assert.deepEqual(ids(updates[0]).sort(), ['ev:1000', 'ev:1001']);
});

test('modo events: un push que falla a medias no se pierde', async () => {
  const gh = fakeGitHub();
  gh.manyBranches = true;
  gh.push('main', 'a1');
  const { src, updates } = connect(gh);
  await src.cycle();
  assert.equal(src.mode, 'events');
  assert.equal(updates.length, 1);

  const pa = gh.push('feat-a', 'b1', 'a1');
  const pb = gh.push('feat-b', 'c1', 'a1');
  gh.failOnce = (path) => path.includes('sha=c1') || path.includes('sha=feat-b'); // la historia de feat-b
  await src.cycle();
  assert.equal(updates.length, 1, 'el ciclo cortado no emite nada');

  await src.cycle();
  assert.equal(updates.length, 2);
  assert.deepEqual(ids(updates[1]).sort(), [`ev:${pa.id}`, `ev:${pb.id}`]);
  assert.deepEqual([...src.data.branches.keys()].sort(), ['feat-a', 'feat-b', 'main']);
});

test('un push notado en un ciclo que se corta después sale una vez, con el ciclo que termina', async () => {
  const gh = fakeGitHub();
  gh.commit('a1');
  gh.branches.set('main', 'a1');
  const { src, updates, errors } = connect(gh);
  await src.cycle();
  assert.equal(src.mode, 'list');
  gh.commit('a2', 'a1');
  gh.branches.set('main', 'a2');
  src.lastPoll.marks = 0; // toca pedir los tags, y ahí se corta: la rama ya quedó en a2
  gh.failOnce = (path) => path.includes('/tags');
  await src.cycle();
  assert.equal(errors.length, 1);
  assert.equal(updates.length, 1, 'el ciclo cortado no emite nada');
  await src.cycle();
  assert.deepEqual(plain(updates[1].activities.filter((a) => a.kind === 'push').map((a) => a.sha)), ['a2']);
  await src.cycle();
  assert.equal(updates[2].activities.length, 0, 'y no se repite');
});

test('un push forzado o una rama nueva que se ven justo cuando el ciclo se corta salen con el siguiente', async () => {
  const gh = fakeGitHub();
  gh.commit('a1');
  gh.branches.set('main', 'a1');
  const { src, updates } = connect(gh);
  await src.cycle();
  gh.commit('z1'); // sin pasado común: se compara con una consulta, y ahí se corta
  gh.branches.set('main', 'z1');
  gh.failOnce = (path) => path.includes('/compare/');
  await src.cycle();
  assert.equal(updates.length, 1);
  await src.cycle();
  assert.deepEqual(plain(updates[1].activities.map((a) => [a.kind, a.sha])), [['force', 'z1']]);
  gh.commit('b1', 'z1');
  gh.branches.set('nueva', 'b1');
  gh.failOnce = (path) => path.includes('sha=b1') || path.includes('sha=nueva'); // su historia
  await src.cycle();
  assert.equal(updates.length, 2);
  await src.cycle();
  assert.deepEqual(plain(updates[2].activities.map((a) => [a.kind, a.branch])), [['branch-create', 'nueva']]);
  await src.cycle();
  assert.equal(updates[3].activities.length, 0, 'y no se repiten');
});

test('un PR que se abre no se nota dos veces si la consulta de los que se cerraron corta el ciclo', async () => {
  const { src } = connect(fakeGitHub());
  await src.cycle();
  const pr = (number) => ({ number, title: 't', head: `h${number}`, base: 'main', sameRepo: true, url: 'u', user: null, createdAt: Date.now() });
  src.data.pulls = new Map([[7, pr(7)]]);
  src.pullStates = async () => Promise.reject(new Error('red'));
  const acts = [];
  await assert.rejects(src.applyPulls(acts, false, [pr(8)], null));
  assert.equal(acts.length, 0, 'lo que ya se notó se guarda para el próximo ciclo, que lo volvería a ver');
  src.pullStates = async () => new Map([[7, { state: 'closed', merged: true, by: null }]]);
  await src.applyPulls(acts, false, [pr(8)], null);
  assert.deepEqual(plain(acts.map((a) => [a.kind, a.number])), [['pr-open', 8], ['pr-merge', 7]]);
});

test('un ciclo normal no repite eventos ya mostrados', async () => {
  const gh = fakeGitHub();
  gh.manyBranches = true;
  gh.push('main', 'a1');
  const { src, updates } = connect(gh);
  await src.cycle();
  const ev = gh.push('main', 'a2', 'a1');
  await src.cycle();
  assert.deepEqual(ids(updates[1]), [`ev:${ev.id}`]);
  await src.cycle();
  assert.deepEqual(ids(updates[2]), []);
});

/* Un filtro o una rama fijada que cambian a mitad de un ciclo se aplican en el siguiente. */

const changes = [
  { what: 'el filtro', setup: () => {}, change: (src) => src.setFilter('zet'), before: ['feat-x', 'main', 'zeta'], after: ['main', 'zeta'] },
  // con un filtro puesto, fijar una rama que no lo pasa la hace visible
  { what: 'las fijadas', setup: (src) => src.setFilter('feat'), change: (src) => src.setPins(['zeta']), before: ['feat-x', 'main'], after: ['feat-x', 'main', 'zeta'] },
];
const modes = [
  { mode: 'list', many: false, during: '/repos/o/r/branches' }, // mientras espera la lista de ramas
  { mode: 'events', many: true, during: '/repos/o/r/events' }, // mientras espera el feed
];

for (const { mode, many, during } of modes) {
  for (const { what, setup, change, before, after } of changes) {
    test(`modo ${mode}: cambiar ${what} durante un ciclo se aplica en el siguiente`, async () => {
      const gh = fakeGitHub();
      gh.manyBranches = many;
      gh.push('main', 'a1');
      gh.push('feat-x', 'b1', 'a1');
      gh.push('zeta', 'c1', 'a1');
      const { src } = connect(gh);
      setup(src);
      await src.cycle();
      await src.cycle(); // la historia de las ramas puede llegar en el ciclo siguiente
      assert.equal(src.mode, mode);
      assert.deepEqual([...src.data.branches.keys()].sort(), before);

      gh.onFetch = (path) => {
        if (!path.startsWith(during)) return;
        gh.onFetch = null;
        change(src); // el usuario lo cambia a mitad del ciclo
      };
      await src.cycle();
      await src.cycle();
      await src.cycle();
      assert.deepEqual([...src.data.branches.keys()].sort(), after);
    });
  }
}

/* Sin token: los PRs que salen de la página de abiertos porque otros se actualizaron no cuestan una
   consulta cada uno; los que de verdad se fusionaron o cerraron se avisan igual. */

test('modo lista: los PRs que solo salen de la página de abiertos no se consultan uno por uno', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const at = (min) => new Date(Date.UTC(2026, 9, 1) + min * 60000).toISOString();
  for (let n = 1; n <= 60; n++)
    gh.pulls.push({
      number: n,
      state: 'open',
      title: `PR ${n}`,
      head: { ref: `feat-${n}`, repo: { full_name: 'o/r' } },
      base: { ref: 'main' },
      user: { login: 'ana' },
      html_url: `https://github.com/o/r/pull/${n}`,
      created_at: at(n),
      updated_at: at(n),
      merged_at: null,
      merged_by: null,
    });
  gh.repo.open_issues_count = 64; // GitHub cuenta issues y PRs juntos: 4 issues y 60 PRs
  gh.repo.stargazers_count = 321;
  gh.repo.forks_count = 42;
  gh.repo.size = 2_100_000; // KB, como lo da GitHub
  const { src, updates } = connect(gh);
  await src.cycle();
  assert.equal(src.data.pulls.size, 50); // la página de los 50 actualizados más recientemente
  assert.equal(src.data.repo.openItems, 64, 'el total de issues y PRs abiertos sale de la consulta del repo, sin otra');
  assert.equal(src.data.repo.stars, 321, 'las estrellas salen de la misma consulta del repo');
  assert.equal(src.data.repo.forks, 42, 'los forks también, sin otra consulta');
  assert.equal(src.data.repo.sizeKB, 2_100_000, 'el tamaño en disco (el alto de su árbol en la vista conjunta 3D), de la misma consulta');

  // tres PRs viejos se actualizan (entran a la página y desplazan a otros tres, que siguen abiertos),
  // uno de la página se fusiona y otro se cierra
  for (const n of [1, 2, 3]) gh.pulls[n - 1].updated_at = at(100 + n);
  Object.assign(gh.pulls[59], { state: 'closed', merged_at: at(200), updated_at: at(200), merged_by: { login: 'beto' } });
  Object.assign(gh.pulls[58], { state: 'closed', updated_at: at(201) }); // y otro se cierra sin fusionar
  gh.calls.length = 0;
  src.lastPoll.pulls = 0; // ya toca revisar los PRs
  await src.cycle();

  const single = gh.calls.filter((c) => /\/pulls\/\d+$/.test(c));
  assert.deepEqual(single, ['/repos/o/r/pulls/60'], 'solo se pide el fusionado, para saber quién lo fusionó');
  const prs = Array.from(updates.at(-1).activities, (a) => `${a.kind} #${a.number}`).filter((k) => /^pr-/.test(k));
  assert.deepEqual(prs.sort(), ['pr-close #59', 'pr-merge #60']);
  assert.equal(updates.at(-1).activities.find((a) => a.kind === 'pr-merge').actor.login, 'beto');
  assert.equal(updates.at(-1).activities.find((a) => a.kind === 'pr-merge').author.login, 'ana', 'quien abrió el PR, para las notas de la versión');
});

/* Un error pasajero del servidor (5xx) no apaga funciones para toda la sesión; uno que dice que la
   función no está disponible (403, 404, un error de GraphQL), sí. */

const serverError = { status: 502, body: { message: 'Bad Gateway' } };

test('la API de actividad sigue en uso tras un 502 suelto, y se deja con un 403', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const { src } = connect(gh, 'tok');
  gh.override = (path) => (path.startsWith('/repos/o/r/activity') ? serverError : null);
  await src.syncActivity(false, 10);
  assert.equal(src.activityOk, true, 'un 502 no la apaga');
  gh.override = (path) => (path.startsWith('/repos/o/r/activity') ? { status: 403, body: { message: 'Resource not accessible by personal access token' } } : null);
  await src.syncActivity(false, 10);
  assert.equal(src.activityOk, false, 'un 403 sí: el token no puede leerla');
});

test('un repo vacío (409 «Git Repository is empty») se dice vacío y no se reintenta cada pocos segundos', async () => {
  const gh = fakeGitHub();
  const empty = { status: 409, body: { message: 'Git Repository is empty.' } };
  gh.override = (path) => (path.startsWith('/repos/o/r/commits') || path.startsWith('/repos/o/r/branches') ? empty : null);
  const { src, errors, GB } = connect(gh);
  await src.cycle();
  await src.cycle();
  assert.equal(errors.length, 2);
  assert.equal(errors[1].kind, 'empty');
  assert.equal(errors[1].msg.key, 'err.empty');
  assert.equal(GB.U.statusKey(src.status), 'status.errorEmpty');
  assert.equal(src.running, true, 'sigue mirando: el primer push lo llena');
  // sin token cada intento gasta unas 3 consultas de las 60 por hora: cada 5 minutos, no cada pocos segundos
  assert.ok(src.status.nextAt - Date.now() >= 295000, `reintenta en ${src.status.nextAt - Date.now()} ms`);
  assert.equal(src.failures, 0, 'no cuenta como fallo de red');
  // un 409 cualquiera sigue siendo un error del servicio
  gh.override = (path) => (path.startsWith('/repos/o/r/commits') || path.startsWith('/repos/o/r/branches') ? { status: 409, body: { message: 'Conflict' } } : null);
  const other = connect(gh);
  await other.src.cycle();
  assert.equal(other.errors[0].kind, 'http');
  assert.equal(other.GB.U.statusKey(other.src.status), 'status.errorService', 'un 409 llegó: no es «Sin conexión»');
});

test('un repo vacío con token (GraphQL: sin rama por defecto ni ramas) se dice vacío, como por REST', async () => {
  const gh = fakeGitHub();
  fakeGraphQL(gh, { main: 'SUCCESS', pr: null, noPulls: true });
  // sin ningún push, GraphQL responde 200 con el repo sin rama por defecto y sin ramas (no el 409 de REST)
  const gql = gh.fetch;
  gh.fetch = (url, opts = {}) => {
    if (!url.endsWith('/graphql') || gh.branches.size) return gql(url, opts);
    const body = JSON.stringify({ data: { rateLimit: { cost: 1, remaining: 4000, limit: 5000, resetAt: '2030-01-01T00:00:00Z' }, repository: { defaultBranchRef: null, all: { totalCount: 0 }, pullRequests: { totalCount: 0, nodes: [] } } } });
    return Promise.resolve({ status: 200, ok: true, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) });
  };
  const { src, errors, GB } = connect(gh, 'tok');
  await src.cycle();
  assert.equal(src.mode, 'graphql', 'sigue en GraphQL: no es que no esté disponible');
  assert.equal(errors.length, 1);
  assert.equal(errors[0].kind, 'empty');
  assert.equal(errors[0].msg.key, 'err.empty');
  assert.equal(GB.U.statusKey(src.status), 'status.errorEmpty');
  assert.equal(src.running, true, 'sigue mirando: el primer push lo llena');
  assert.ok(src.status.nextAt - Date.now() >= 55000, `con token reintenta en ${src.status.nextAt - Date.now()} ms, no cada pocos segundos`);
  assert.equal(src.failures, 0, 'no cuenta como fallo de red');
  // el primer push lo llena: el ciclo siguiente ya no dice vacío
  gh.push('main', 'a1');
  await src.cycle();
  assert.equal(errors.length, 1);
  assert.ok(src.data.branches.has('main'));
});

test('un 5xx de GraphQL en la carga inicial no pasa a REST para siempre', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const { src, errors } = connect(gh, 'tok');
  gh.override = (path) => (path === '/graphql' ? serverError : null);
  await src.cycle();
  assert.equal(errors.length, 1, 'el ciclo falla y se reintenta');
  assert.equal(src.mode, 'graphql', 'sigue en GraphQL para el reintento');
  // un error propio de GraphQL (el token no puede usarla) sí pasa a REST
  gh.override = (path) => (path === '/graphql' ? { body: { errors: [{ type: 'FORBIDDEN', message: 'no' }] } } : null);
  await src.cycle();
  assert.notEqual(src.mode, 'graphql');
});

/* Varios repos seguidos a la vez gastan la misma cuota (la de la cuenta, o la de la IP sin token):
   cada fuente se espacia como si las demás gastaran lo mismo que ella. */

test('con varios repos seguidos, cada fuente se queda con su parte de la cuota', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const { src } = connect(gh);
  const hour = Date.now() / 1000 + 3600;
  const delayWith = (share) => {
    src.share = share;
    src.mode = 'list';
    src.cost = 1;
    src.avgCost = 1;
    src.rate = { limit: 60, remaining: 50, reset: hour };
    return src.nextDelay();
  };
  const alone = delayWith(1);
  const four = delayWith(4);
  assert.ok(four > alone * 3.5, `con cuatro repos espera ${Math.round(four / 1000)} s, solo ${Math.round(alone / 1000)} s`);
  assert.equal(src.throttled, true);

  // la historia de las ramas que esperan también se reparte (sin token: 12 consultas por ciclo)
  src.rate = { limit: 60, remaining: 60, reset: hour };
  src.share = 1;
  assert.equal(src.restBudget(), 12);
  src.share = 4;
  assert.equal(src.restBudget(), 3);
});

/* org:nombre y @usuario: seguir los repos de una organización o de un usuario entero. */

test('parseOwner reconoce org:, user:, @ y la URL de un perfil, y nada más', () => {
  const { U } = load(fakeGitHub());
  const ok = [
    ['org:acme', 'acme'],
    ['user:Ana-B', 'Ana-B'],
    ['@ana', 'ana'],
    ['https://github.com/acme', 'acme'],
    ['github.com/orgs/acme/', 'acme'],
    ['https://www.github.com/acme?tab=repositories', 'acme'],
  ];
  for (const [input, owner] of ok) assert.equal(U.parseOwner(input)?.owner, owner, input);
  for (const input of ['acme', 'acme/api', 'org:', '@-ana', '@ana-', 'org:a--b', 'org:a/b', 'https://github.com/acme/api', 'gitlab:grupo', '@x..y', 'org:' + 'a'.repeat(40)]) {
    assert.equal(U.parseOwner(input), null, input);
  }
});

/* Una tarea de GitHub Classroom: un repo por estudiante en la organización del curso, con el prefijo de la tarea
   (`tarea-1-ana`). org:curso/tarea-1-* sigue solo los de ese prefijo. */

test('parseOwner reconoce una tarea: org:curso/prefijo*, también con @ y user:, y su clave guardada', () => {
  const { U } = load(fakeGitHub());
  const ok = [
    ['org:curso/tarea-1-*', 'curso', 'tarea-1-'],
    ['@curso/Tarea_1.b*', 'curso', 'Tarea_1.b'],
    ['user:ana/practica-*', 'ana', 'practica-'],
    [' org:curso/tarea-1-* ', 'curso', 'tarea-1-'],
    ['org:curso/*', 'curso', ''], // sin prefijo: la organización entera
  ];
  for (const [input, owner, prefix] of ok) {
    const who = U.parseOwner(input);
    assert.equal(who?.owner, owner, input);
    assert.equal(who?.prefix || '', prefix, input);
  }
  // la estrella es la que dice «empieza con»: sin ella, org:a/b no es nada (podría ser el repo a/b mal escrito)
  for (const input of ['org:curso/tarea-1-', 'org:curso/tarea*1', 'org:curso/tarea 1*', 'org:curso/a/b*', 'org:curso/**', 'org:-curso/tarea*', 'org:curso/' + 'a'.repeat(101) + '*', 'github.com/curso/tarea-*']) {
    assert.equal(U.parseOwner(input), null, input);
  }
  // la clave con que se guarda la organización seguida: la de siempre sin prefijo, dueño/prefijo* con él
  assert.equal(U.ownerKey({ owner: 'acme' }), 'acme');
  assert.equal(U.ownerKey({ owner: 'curso', prefix: 'tarea-1-' }), 'curso/tarea-1-*');
  for (const key of ['acme', 'curso/tarea-1-*']) assert.equal(U.ownerKey(U.parseOwner('@' + key)), key, key);
  // un repo es de la tarea si su nombre empieza con el prefijo, sin distinguir mayúsculas
  const tarea = U.parseOwner('org:curso/Tarea-1-*');
  assert.equal(U.ownerMatch(tarea, 'tarea-1-Ana'), true);
  assert.equal(U.ownerMatch(tarea, 'tarea-10-ana'), false);
  assert.equal(U.ownerMatch(tarea, 'tarea-2-ana'), false);
  assert.equal(U.ownerMatch(U.parseOwner('org:curso'), 'lo-que-sea'), true, 'sin prefijo, todos');
});

/** Un repo como lo da /orgs/{org}/repos o /users/{u}/repos. */
const listed = (name, more = {}) => ({ name, owner: { login: 'acme' }, fork: false, archived: false, disabled: false, private: false, pushed_at: '2026-10-01T00:00:00Z', ...more });

test('org:nombre: los repos de push más reciente, sin forks ni archivados, en una sola consulta', async () => {
  const gh = fakeGitHub();
  gh.override = (path) =>
    path.startsWith('/orgs/acme/repos?')
      ? { body: [listed('api'), listed('copia', { fork: true }), listed('viejo', { archived: true }), listed('web', { private: true })] }
      : null;
  const GB = load(gh);
  const list = await GB.GitHubSource.ownerRepos('acme');
  assert.deepEqual(Array.from(list, (r) => `${r.owner}/${r.name}`), ['acme/api', 'acme/web']);
  assert.equal(gh.calls.length, 1, 'una consulta para la lista');
  const q = new URL('https://api.github.com' + gh.calls[0]).searchParams;
  assert.equal(q.get('sort'), 'pushed');
  assert.equal(q.get('direction'), 'desc');
});

test('org:nombre con dos páginas de repos: la constelación se arma con la primera (hasta 100), sin pedir la segunda ni las ramas de nadie', async () => {
  const gh = fakeGitHub();
  const page = (from, n) => Array.from({ length: n }, (_, i) => listed(`r${from + i}`, { pushed_at: new Date(Date.UTC(2026, 9, 1) - (from + i) * 3600e3).toISOString() }));
  gh.override = (path) => {
    if (!path.startsWith('/orgs/acme/repos?')) return null;
    const second = new URL('https://api.github.com' + path).searchParams.get('page') === '2';
    return second ? { body: page(100, 30) } : { body: page(0, 100), headers: { Link: '<https://api.github.com/orgs/acme/repos?sort=pushed&direction=desc&per_page=100&type=all&page=2>; rel="next"' } };
  };
  const GB = load(gh);
  const list = await GB.GitHubSource.ownerRepos('acme');
  assert.equal(list.length, 100);
  assert.equal(list[0].pushedAt, '2026-10-01T00:00:00.000Z', 'cada repo trae su último push, para su galaxia');
  assert.deepEqual(gh.calls.map((c) => c.split('?')[0]), ['/orgs/acme/repos'], 'una consulta: ni la segunda página ni las ramas de los repos sin pestaña');
  assert.equal(new URL('https://api.github.com' + gh.calls[0]).searchParams.get('per_page'), '100');
});

test('org:nombre con dos páginas: la segunda llega solo al pedirla, con una consulta más y con el mismo orden (ítem 221)', async () => {
  const gh = fakeGitHub();
  const link = (path, page) => ({ Link: `<https://api.github.com${path}?per_page=100&page=${page}>; rel="next"` });
  gh.override = (path) => {
    const q = new URL('https://api.github.com' + path).searchParams;
    const second = q.get('page') === '2';
    if (path.startsWith('/orgs/acme/repos?')) return second ? { body: [listed('hondo'), listed('copia', { fork: true })] } : { body: [listed('api')], headers: link('/organizations/7/repos', 2) };
    if (path.startsWith('/users/ana/repos?')) return second ? { body: [listed('vieja', { owner: { login: 'ana' } })], headers: link('/user/9/repos', 3) } : { body: [listed('notas', { owner: { login: 'ana' } })], headers: link('/user/9/repos', 2) };
    return null;
  };
  const GB = load(gh);
  const first = await GB.GitHubSource.ownerRepos('acme');
  assert.equal(gh.calls.length, 1, 'la segunda página no se pide sola');
  assert.ok(first.next, 'la lista dice que hay más');
  const second = await GB.GitHubSource.ownerRepos('acme', { next: first.next });
  assert.deepEqual(Array.from(second, (r) => r.name), ['hondo'], 'sin forks ni archivados, como la primera');
  assert.equal(second.next, undefined, 'era la última');
  assert.equal(gh.calls.length, 2);
  const [q1, q2] = gh.calls.map((c) => new URL('https://api.github.com' + c));
  assert.equal(q2.pathname, '/orgs/acme/repos', 'la ruta se arma aquí, no con la URL de la respuesta');
  for (const k of ['sort', 'direction', 'per_page', 'type']) assert.equal(q2.searchParams.get(k), q1.searchParams.get(k), k);

  // un usuario: la primera prueba como organización, las demás van directo a su lista
  gh.calls.length = 0;
  const notas = await GB.GitHubSource.ownerRepos('ana');
  const vieja = await GB.GitHubSource.ownerRepos('ana', { next: notas.next });
  assert.deepEqual(gh.calls.map((c) => c.split('?')[0]), ['/orgs/ana/repos', '/users/ana/repos', '/users/ana/repos']);
  assert.equal(new URL('https://api.github.com' + vieja.next).searchParams.get('page'), '3', 'y la tercera, detrás de la segunda');
});

test('org:curso/tarea-1-*: de una organización con dos tareas, solo los repos del prefijo pedido, con la misma consulta', async () => {
  const gh = fakeGitHub();
  const curso = (name, more = {}) => listed(name, { owner: { login: 'curso' }, ...more });
  gh.override = (path) =>
    path.startsWith('/orgs/curso/repos?')
      ? { body: [curso('tarea-2-ana'), curso('tarea-1-ana'), curso('Tarea-1-Beto'), curso('tarea-10-caro'), curso('tarea-2-beto'), curso('proyecto'), curso('tarea-1-copia', { fork: true }), curso('tarea-1-vieja', { archived: true })] }
      : null;
  const GB = load(gh);
  const list = await GB.GitHubSource.ownerRepos('curso', { prefix: 'tarea-1-' });
  assert.deepEqual(Array.from(list, (r) => `${r.owner}/${r.name}`), ['curso/tarea-1-ana', 'curso/Tarea-1-Beto'], 'los de la tarea 1, en el orden de la lista, sin la 10 ni la 2');
  assert.deepEqual(gh.calls.map((c) => c.split('?')[0]), ['/orgs/curso/repos'], 'una consulta, la de seguir la organización');
  const all = await GB.GitHubSource.ownerRepos('curso');
  assert.equal(all.length, 6, 'sin prefijo, la organización entera (sin el fork ni el archivado)');
  const otra = await GB.GitHubSource.ownerRepos('curso', { prefix: 'tarea-2-' });
  assert.deepEqual(Array.from(otra, (r) => r.name), ['tarea-2-ana', 'tarea-2-beto']);
  assert.equal((await GB.GitHubSource.ownerRepos('curso', { prefix: 'examen-' })).length, 0, 'un prefijo sin repos: la lista vacía, sin error');
});

test('@usuario: si no es una organización, sus repos; si no existe, lo dice', async () => {
  const gh = fakeGitHub();
  gh.override = (path) => (path.startsWith('/users/ana/repos?') ? { body: [listed('notas', { owner: { login: 'ana' } })] } : null);
  const GB = load(gh);
  const list = await GB.GitHubSource.ownerRepos('ana');
  assert.deepEqual(Array.from(list, (r) => `${r.owner}/${r.name}`), ['ana/notas']);
  assert.deepEqual(gh.calls.map((c) => c.split('?')[0]), ['/orgs/ana/repos', '/users/ana/repos'], 'primero como organización, después como usuario');

  gh.calls.length = 0;
  await assert.rejects(GB.GitHubSource.ownerRepos('nadie'), (err) => err.kind === 'notfound' && err.msg.key === 'err.ownerNotFound' && err.msg.params.owner === 'nadie');
  assert.equal(gh.calls.length, 2);
});

test('la lista de una organización lleva el token, si hay', async () => {
  const gh = fakeGitHub();
  const seen = [];
  const fetch = gh.fetch;
  gh.fetch = (url, opts) => (seen.push(opts.headers?.Authorization), fetch(url, opts));
  gh.override = (path) => (path.startsWith('/orgs/acme/repos?') ? { body: [listed('api')] } : null);
  const GB = load(gh);
  await GB.GitHubSource.ownerRepos('acme', { token: 'ghp_x' });
  assert.deepEqual(seen, ['Bearer ghp_x']);
});

test('@usuario del propio token: sus repos con /user/repos (también los privados), y /user se pregunta una vez', async () => {
  const gh = fakeGitHub();
  gh.override = (path) => {
    if (path === '/user') return { body: { login: 'Ana', type: 'User' } };
    if (path.startsWith('/user/repos?')) return { body: [listed('secreto', { owner: { login: 'Ana' }, private: true }), listed('notas', { owner: { login: 'Ana' } })] };
    if (path.startsWith('/users/bea/repos?')) return { body: [listed('suyo', { owner: { login: 'bea' } })] };
    return null;
  };
  const GB = load(gh);
  const list = await GB.GitHubSource.ownerRepos('ana', { token: 'ghp_ana' });
  assert.deepEqual(Array.from(list, (r) => `${r.owner}/${r.name}:${r.private}`), ['Ana/secreto:true', 'Ana/notas:false'], 'con sus privados, sin distinguir mayúsculas en el nombre');
  assert.deepEqual(gh.calls.map((c) => c.split('?')[0]), ['/orgs/ana/repos', '/user', '/user/repos']);
  const q = new URL('https://api.github.com' + gh.calls[2]).searchParams;
  assert.equal(q.get('affiliation'), 'owner', 'solo los suyos: ni los de sus organizaciones ni en los que colabora');
  assert.equal(q.get('sort'), 'pushed');
  assert.equal(q.get('type'), null, 'GitHub responde 422 a type junto con affiliation');

  gh.calls.length = 0;
  await GB.GitHubSource.ownerRepos('Ana', { token: 'ghp_ana' }); // la renovación de cada 30 minutos
  assert.deepEqual(gh.calls.map((c) => c.split('?')[0]), ['/orgs/Ana/repos', '/user/repos'], 'quién es el token ya se sabe');

  gh.calls.length = 0;
  const otro = await GB.GitHubSource.ownerRepos('bea', { token: 'ghp_ana' });
  assert.deepEqual(Array.from(otro, (r) => r.name), ['suyo']);
  assert.deepEqual(gh.calls.map((c) => c.split('?')[0]), ['/orgs/bea/repos', '/users/bea/repos'], 'otro usuario, con el mismo token: sus repos públicos, como siempre');
});

test('«Mis repos»: el usuario del token y sus organizaciones, de /user/orgs y de los repos en que es miembro, cada una una vez', async () => {
  const gh = fakeGitHub();
  const org = (login) => ({ owner: { login, type: 'Organization' } });
  gh.override = (path) => {
    if (path === '/user') return { body: { login: 'ana' } };
    if (path.startsWith('/user/repos?')) return { body: [listed('api', org('Acme')), listed('web', org('acme')), listed('curso-1', org('curso')), listed('ajeno', { owner: { login: 'bea', type: 'User' } })] };
    if (path.startsWith('/user/orgs?')) return { body: [{ login: 'quieta' }, { login: 'ACME' }, { login: 'ana' }] };
    return null;
  };
  const GB = load(gh);
  const v = await GB.GitHubSource.viewerOwners({ token: 'ghp_ana' });
  assert.deepEqual(plain(v), { login: 'ana', orgs: ['Acme', 'curso', 'quieta'] }, 'primero las de push más reciente, después las que no tienen repos a la vista; ni ella misma ni bea, en cuyo repo solo colabora');
  assert.deepEqual(gh.calls.map((c) => c.split('?')[0]).sort(), ['/user', '/user/orgs', '/user/repos']);
  const q = new URL('https://api.github.com' + gh.calls.find((c) => c.startsWith('/user/repos?'))).searchParams;
  assert.equal(q.get('affiliation'), 'organization_member');
  assert.equal(q.get('sort'), 'pushed');
});

test('«Mis repos» con un token clásico sin read:org (403 en /user/orgs): las organizaciones salen de sus repos', async () => {
  const gh = fakeGitHub();
  gh.override = (path) => {
    if (path === '/user') return { body: { login: 'ana' } };
    if (path.startsWith('/user/repos?')) return { body: [listed('api', { owner: { login: 'acme', type: 'Organization' } })] };
    if (path.startsWith('/user/orgs?')) return { status: 403, body: { message: 'You need at least read:org scope or user scope to list your organizations.' } };
    return null;
  };
  const GB = load(gh);
  assert.deepEqual(plain(await GB.GitHubSource.viewerOwners({ token: 'ghp_ana' })), { login: 'ana', orgs: ['acme'] });
});

test('«Mis repos» con un token que no vale o sin token: lo dice, y un fallo de /user no se recuerda', async () => {
  const gh = fakeGitHub();
  let valid = false;
  gh.override = (path) => {
    if (path === '/user') return valid ? { body: { login: 'ana' } } : { status: 401, body: { message: 'Bad credentials' } };
    if (path.startsWith('/user/')) return { body: [] };
    return null;
  };
  const GB = load(gh);
  await assert.rejects(GB.GitHubSource.viewerOwners({ token: 'ghp_viejo' }), (err) => err.kind === 'auth' && err.msg.key === 'err.auth');
  await assert.rejects(GB.GitHubSource.viewerOwners({ token: '' }), (err) => err.kind === 'auth');
  assert.equal(gh.calls.filter((c) => c === '/user').length, 1, 'sin token no se pregunta nada');
  valid = true;
  assert.deepEqual(plain(await GB.GitHubSource.viewerOwners({ token: 'ghp_viejo' })), { login: 'ana', orgs: [] }, 'el token ya vale: se vuelve a preguntar');
});

test('eventos de una organización: una consulta, solo lo nuevo, con el repo de cada uno', async () => {
  const gh = fakeGitHub();
  const ev = (id, repo, type, payload) => ({ id: String(id), type, repo: { name: repo }, actor: { login: 'ana' }, created_at: `2026-01-01T00:00:0${id}Z`, payload });
  let events = [ev(2, 'acme/web', 'WatchEvent', {}), ev(1, 'acme/api', 'IssuesEvent', { action: 'opened', issue: { number: 3, title: 'Falla', html_url: 'https://github.com/acme/api/issues/3' } })];
  gh.override = (path) => (path.startsWith('/orgs/acme/events?') ? { body: events } : null);
  const GB = load(gh);
  const feed = GB.GitHubSource.orgFeed('acme');
  const first = await feed.poll();
  assert.deepEqual(Array.from(first, (a) => `${a.repoFull}:${a.kind}`), ['acme/api:issue-open', 'acme/web:star'], 'las más antiguas primero');
  assert.equal(first[0].url, 'https://github.com/acme/api/issues/3');
  assert.equal(gh.calls.length, 1, 'una sola consulta para todos los repos');
  assert.deepEqual(Array.from(await feed.poll()), [], 'sin cambios (304): nada nuevo');
  events = [ev(3, 'acme/api', 'WatchEvent', {}), ...events];
  assert.deepEqual(Array.from(await feed.poll(), (a) => a.id), ['ev:3'], 'solo el evento nuevo');
});

test('eventos de una organización: un usuario (404) no da nada y no falla', async () => {
  const gh = fakeGitHub();
  const GB = load(gh);
  assert.deepEqual(Array.from(await GB.GitHubSource.orgFeed('ana').poll()), []);
});

/* CI en el grafo: el estado de los checks de la cabeza de cada rama y de cada PR; la rama por defecto
   que se pone en rojo avisa una sola vez. */


test('CI con GraphQL: estado en la rama por defecto y en los PRs, y un aviso al ponerse en rojo', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const ci = { main: 'SUCCESS', pr: 'FAILURE' };
  fakeGraphQL(gh, ci);
  const { src, updates } = connect(gh, 'tok');
  await src.cycle();
  assert.equal(src.mode, 'graphql');
  assert.equal(src.data.ci.get('main'), 'success');
  assert.equal(src.data.pulls.get(7).ci, 'failure');
  assert.equal(updates.flatMap((u) => Array.from(u.activities)).filter((a) => a.kind === 'ci-fail').length, 0, 'al cargar no se avisa');

  ci.main = 'PENDING';
  await src.cycle();
  assert.equal(src.data.ci.get('main'), 'pending');
  ci.main = 'FAILURE';
  await src.cycle();
  assert.equal(src.data.ci.get('main'), 'failure');
  const fails = () => updates.flatMap((u) => Array.from(u.activities)).filter((a) => a.kind === 'ci-fail');
  assert.equal(fails().length, 1);
  assert.equal(fails()[0].branch, 'main');
  await src.cycle();
  assert.equal(fails().length, 1, 'seguir en rojo no repite el aviso');

  ci.main = null; // sin checks: sin estado
  await src.cycle();
  assert.equal(src.data.ci.has('main'), false);
});

test('los PRs dicen a quiénes se les pidió revisión y quiénes están asignados (REST y GraphQL), para el Launchpad', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  gh.pulls.push({
    number: 3, state: 'open', title: 'PR 3', head: { ref: 'feat', repo: { full_name: 'o/r' } }, base: { ref: 'main' }, user: { login: 'ana' },
    html_url: 'https://github.com/o/r/pull/3', created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z',
    requested_reviewers: [{ login: 'beto', type: 'User' }, null, { login: '' }, { login: 'Copilot', type: 'Bot' }], requested_teams: [{ slug: 'core' }], assignees: [{ login: 'carla' }],
  });
  const rest = connect(gh).src;
  await rest.cycle();
  assert.deepEqual(plain(rest.data.pulls.get(3).requested), ['beto'], 'sin los vacíos ni los bots; los equipos van aparte y no cuentan');
  assert.deepEqual(plain(rest.data.pulls.get(3).assignees), ['carla']);

  const g2 = fakeGitHub();
  g2.push('main', 'a1');
  fakeGraphQL(g2, { main: 'SUCCESS', pr: 'SUCCESS', prNode: { reviewRequests: { nodes: [{ requestedReviewer: { login: 'dani' } }, { requestedReviewer: {} }, { requestedReviewer: null }] }, assignees: { nodes: [{ login: 'eva' }] } } });
  const gql = connect(g2, 'tok').src;
  await gql.cycle();
  assert.equal(gql.mode, 'graphql');
  assert.deepEqual(plain(gql.data.pulls.get(7).requested), ['dani'], 'un equipo (sin login) no cuenta');
  assert.deepEqual(plain(gql.data.pulls.get(7).assignees), ['eva']);
});

test('GraphQL: un token sin permiso de PRs deja la lista de PRs como desconocida, no como vacía', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const ci = { main: 'SUCCESS', pr: null, noPulls: true };
  fakeGraphQL(gh, ci);
  const { src } = connect(gh, 'tok');
  await src.cycle();
  assert.equal(src.mode, 'graphql');
  assert.equal(src.data.pulls.size, 0);
  assert.equal(src.data.pullsUnknown, true);
  ci.noPulls = false; // con permiso, la lista vuelve a saberse
  await src.cycle();
  assert.equal(src.data.pullsUnknown, false);
});

test('GraphQL: el cuerpo del commit dice si lo escribió un agente y en qué sesión, sin guardar el cuerpo', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  fakeGraphQL(gh, { main: 'SUCCESS', pr: null }, {
    messageHeadline: 'Vista de texto: ramas quietas',
    messageBody: 'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>\nCo-Authored-By: Ana Soto <ana@example.com>\nClaude-Session: https://claude.ai/code/session_01CqYLDWb4ozXDK5nmAkKCeJ',
    author: { name: 'Claude', email: 'noreply@anthropic.com', user: null },
  });
  const sent = [];
  const fetch = gh.fetch;
  gh.fetch = (url, opts = {}) => (url.endsWith('/graphql') && sent.push(JSON.parse(opts.body).query), fetch(url, opts));
  const { src } = connect(gh, 'tok');
  await src.cycle();
  assert.equal(src.mode, 'graphql');
  assert.ok(sent.some((q) => q.includes('messageBody') && q.includes('email')), 'la historia pide el cuerpo y el correo');
  const c = src.data.commits.get('a1');
  assert.equal(c.message, 'Vista de texto: ramas quietas'); // solo el titular, como antes
  assert.equal(c.agent.id, 'claude');
  assert.equal(c.agent.model, 'Opus 5.5');
  assert.deepEqual(JSON.parse(JSON.stringify(c.co)), [{ name: 'Ana Soto', login: null }], 'y la persona que lo firma con él, sin su correo');
  assert.equal(c.agent.session, '01CqYLDWb4ozXDK5nmAkKCeJ');
});

test('GraphQL: el pie BREAKING CHANGE del cuerpo marca el commit como que rompe, sin guardar el cuerpo (ítem 256)', async () => {
  for (const [messageBody, breaking] of [['Se fue el campo x.\n\nBREAKING CHANGE: usar y', true], ['Nada de breaking change: aquí', undefined], ['', undefined]]) {
    const gh = fakeGitHub();
    gh.push('main', 'a1');
    fakeGraphQL(gh, { main: 'SUCCESS', pr: null }, { messageHeadline: 'feat: usa y', messageBody, author: { name: 'Ana', email: 'ana@example.com', user: null } });
    const { src } = connect(gh, 'tok');
    await src.cycle();
    assert.equal(src.mode, 'graphql');
    const c = src.data.commits.get('a1');
    assert.equal(c.message, 'feat: usa y');
    assert.equal(c.breaking, breaking);
  }
});

test('un commit como parche (ítem 323): una consulta al pedirlo, tal cual, y no de una fusión; un error de GitHub se dice', async () => {
  const gh = fakeGitHub();
  gh.commit('a1');
  gh.commit('b1', 'a1');
  gh.commit('m1', 'a1', 'b1');
  gh.branches.set('main', 'm1');
  gh.branches.set('feat', 'b1');
  const parche = `From ${'a'.repeat(40)} Mon Sep 17 00:00:00 2001\nFrom: Ana <ana@example.com>\nSubject: [PATCH] x\n\n---\n+a\u00f1o\n-- \n`;
  const latin = Buffer.from(parche, 'latin1'); // un archivo en Latin-1: el parche no es UTF-8
  const asked = [];
  let answer = [200, latin];
  const fetch = gh.fetch;
  gh.fetch = async (url, opts) => {
    if (!/patch/.test(opts?.headers?.Accept || '')) return fetch(url, opts);
    asked.push([String(url).replace(/^https:\/\/[^/]+/, ''), opts.headers.Accept]);
    return new Response(answer[1], { status: answer[0] });
  };
  const { src } = connect(gh);
  await src.cycle();
  src.data.commits.get('m1').parents = ['a1', 'b1']; // la API falsa pone un solo padre
  assert.deepEqual(['a1', 'b1', 'm1', 'zz'].map((s) => src.givesPatch(s)), [true, true, false, false]);
  assert.equal(asked.length, 0, 'nada antes de pedirlo');
  assert.deepEqual(Buffer.from(await src.commitPatch('b1')), latin, 'byte por byte');
  assert.deepEqual(asked, [['/repos/o/r/commits/b1', 'application/vnd.github.patch']]);
  for (const [status, body, kind] of [[404, '{"message":"Not Found"}', 'notfound'], [422, '{"message":"too large"}', 'http'], [502, '<html>', 'http'], [200, '{"sha":"b1"}', 'network'], [200, '', 'network']]) {
    answer = [status, body];
    await assert.rejects(src.commitPatch('b1'), (e) => e.kind === kind, `${status} ${body}`);
  }
  src.host = 'gitlab';
  assert.equal(src.givesPatch('b1'), false, 'otro servicio que hereda de esta fuente');
});

test('por delante y por detrás de la rama por defecto (ítem 260): una consulta por rama mientras ninguna se mueva, y un fallo no se guarda', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  gh.push('feat', 'b1', 'a1');
  const asked = [];
  let answer = { ahead_by: 312, behind_by: 45 };
  let failed = 500;
  const fetch = gh.fetch;
  gh.fetch = async (url, opts) => {
    const path = String(url).replace(/^https:\/\/[^/]+/, '');
    if (!path.includes('/compare/')) return fetch(url, opts);
    asked.push(path);
    return new Response(JSON.stringify(answer || { message: 'boom' }), { status: answer ? 200 : failed, headers: { 'content-type': 'application/json' } });
  };
  const { src } = connect(gh);
  await src.cycle();
  asked.length = 0;
  const plain = (x) => JSON.parse(JSON.stringify(x));
  assert.deepEqual(plain(await src.aheadBehind('feat')), { base: 'main', ahead: 312, behind: 45 });
  await src.aheadBehind('feat');
  assert.deepEqual(asked, ['/repos/o/r/compare/a1...b1?per_page=1&page=2'], 'la segunda vez no pregunta');
  assert.equal(await src.aheadBehind('main'), null, 'la rama por defecto no se compara consigo misma');
  assert.equal(await src.aheadBehind('no-existe'), null);
  assert.equal(asked.length, 1);
  src.data.branches.get('feat').sha = 'b2'; // la rama se movió: se vuelve a preguntar
  answer = null;
  await assert.rejects(src.aheadBehind('feat'));
  answer = { ahead_by: 1 }; // una respuesta a medias también es un fallo
  await assert.rejects(src.aheadBehind('feat'));
  answer = { ahead_by: 313, behind_by: 45 };
  assert.equal((await src.aheadBehind('feat')).ahead, 313, 'tras un fallo se vuelve a preguntar');
  // sin historia en común GitHub responde 404: con las mismas puntas no se insiste
  src.data.branches.get('feat').sha = 'huerfana';
  [answer, failed, asked.length] = [null, 404, 0];
  await assert.rejects(src.aheadBehind('feat'));
  await assert.rejects(src.aheadBehind('feat'));
  assert.equal(asked.length, 1, 'un 404 no se vuelve a preguntar');
  // con la cuota agotada no se pregunta; renovada, sí
  src.data.branches.get('feat').sha = 'b3';
  answer = { ahead_by: 2, behind_by: 0 };
  src.rate = { limit: 60, remaining: 0, reset: Date.now() / 1000 + 600 };
  await assert.rejects(src.aheadBehind('feat'), /cuota/);
  assert.equal(asked.length, 1);
  src.rate = { limit: 60, remaining: 0, reset: Date.now() / 1000 - 1 };
  assert.equal((await src.aheadBehind('feat')).ahead, 2);
});

test('qué protege la rama por defecto (ítem 261): las reglas en palabras, una consulta cada 15 minutos, y sin permiso o sin reglas, nada', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  gh.push('feat', 'b1', 'a1');
  const asked = [];
  let answer = { status: 200, body: [] };
  const fetch = gh.fetch;
  gh.fetch = async (url, opts) => {
    const path = String(url).replace(/^https:\/\/[^/]+/, '');
    if (!path.includes('/rules/')) return fetch(url, opts);
    asked.push(path);
    return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { 'content-type': 'application/json' } });
  };
  const { src } = connect(gh);
  await src.cycle();
  const plain = (x) => JSON.parse(JSON.stringify(x));
  const otra = () => (src.rulesAsk.at -= 16 * 60000);
  assert.equal(asked.length, 0, 'nada antes de abrir la ficha');
  assert.equal(src.givesRules('feat'), false);
  assert.deepEqual(plain(await src.branchRules('feat')), []);
  assert.equal(asked.length, 0, 'solo la rama por defecto');
  answer.body = [
    { type: 'merge_queue', parameters: {} },
    { type: 'deletion' },
    { type: 'update', parameters: {} },
    { type: 'non_fast_forward' },
    { type: 'required_signatures' },
    { type: 'required_linear_history' },
    { type: 'pull_request', parameters: { required_approving_review_count: 0 } },
    { type: 'pull_request', parameters: { required_approving_review_count: 2 } }, // otro ruleset, más exigente
    { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'test' }, { context: 'lint' }] } },
    { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'test' }, {}] } },
    { type: 'code_scanning', parameters: {} }, // no se dice
    null,
  ];
  const all = [{ rule: 'pr', n: 2 }, { rule: 'checks', names: ['test', 'lint'] }, { rule: 'update' }, { rule: 'push' }, { rule: 'delete' }, { rule: 'signed' }, { rule: 'linear' }, { rule: 'queue' }];
  assert.deepEqual(plain(await src.branchRules('main')), all);
  assert.deepEqual(plain(await src.branchRules('main')), all);
  assert.deepEqual(asked, ['/repos/o/r/rules/branches/main?per_page=100'], 'la segunda vez no pregunta');
  otra();
  answer = { status: 200, body: [] };
  assert.deepEqual(plain(await src.branchRules('main')), [], 'sin reglas');
  otra();
  answer = { status: 403, body: { message: 'Upgrade to GitHub Pro or make this repository public to enable this feature.' } };
  assert.deepEqual(plain(await src.branchRules('main')), [], 'sin permiso');
  await src.branchRules('main');
  assert.equal(asked.length, 3, 'y no insiste');
  otra();
  answer = { status: 422, body: {} };
  await assert.rejects(src.branchRules('main'));
  answer = { status: 200, body: [{ type: 'deletion' }] };
  assert.deepEqual(plain(await src.branchRules('main')), [{ rule: 'delete' }], 'un fallo pasajero no se guarda');
  otra();
  asked.length = 0;
  src.host = 'local'; // las fuentes que heredan de esta no salen a la red
  assert.equal(src.givesRules('main'), false);
  assert.deepEqual(plain(await src.branchRules('main')), []);
  assert.equal(asked.length, 0);
});

test('por qué falló el CI de una rama (ítem 367): los checks en rojo y sus anotaciones con archivo y línea, solo al pedirlo', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  gh.push('feat', 'b1', 'a1');
  gh.checks = new Map([
    ['a1', [
      { id: 1, name: 'build', status: 'completed', conclusion: 'success', output: { annotations_count: 1 } },
      { id: 2, name: 'test', status: 'completed', conclusion: 'failure', html_url: 'https://github.com/o/r/runs/2', output: { annotations_count: 3 } },
      { id: 3, name: 'lint', status: 'completed', conclusion: 'timed_out', html_url: 'javascript:alert(1)', output: { annotations_count: 0 } },
    ]],
  ]);
  gh.annotations = new Map([
    [1, [{ path: 'no.js', start_line: 1, annotation_level: 'failure', message: 'de un check en verde' }]],
    [2, [
      { path: '.github', start_line: 1, annotation_level: 'failure', message: 'Process completed with exit code 1.' },
      { path: 'src/a.test.js', start_line: 12, annotation_level: 'warning', message: 'lento' },
      { path: 'src/a.js', start_line: 40, annotation_level: 'failure', title: 'AssertionError', message: 'expected 3\nto equal 4' },
    ]],
  ]);
  const { src } = connect(gh);
  await src.cycle();
  assert.equal(src.data.ci.get('main'), 'failure');
  const asked = () => gh.calls.filter((c) => c.includes('/check-runs')).length;
  const before = asked();
  assert.equal(src.givesCiWhy('feat'), false, 'una rama sin checks en rojo no lo ofrece');
  assert.equal(await src.ciFailures('feat'), null);
  assert.equal(asked(), before, 'ni pregunta');
  assert.equal(src.givesCiWhy('main'), true);
  const plain = (x) => JSON.parse(JSON.stringify(x));
  const why = plain(await src.ciFailures('main'));
  assert.deepEqual(why.runs, [{ name: 'test', url: 'https://github.com/o/r/runs/2' }, { name: 'lint', url: '' }], 'los dos en rojo, sin enlaces que no son https');
  assert.deepEqual(why.notes.map((n) => [n.path, n.line, n.level, n.text]), [
    ['src/a.js', 40, 'failure', 'AssertionError'],
    ['src/a.test.js', 12, 'warning', 'lento'],
    ['.github', 1, 'failure', 'Process completed with exit code 1.'],
  ], 'primero los fallos, después las advertencias y al final el código de salida');
  assert.equal(why.more, 0);
  assert.ok(!gh.calls.some((c) => c.includes('/check-runs/1/')), 'no se abre un check en verde');
  assert.ok(!gh.calls.some((c) => c.includes('/check-runs/3/')), 'ni uno sin anotaciones');
  const after = asked();
  await src.ciFailures('main');
  assert.equal(asked(), after, 'el mismo commit no se vuelve a preguntar');

  // muchas: cinco a la vista y cuántas más, y de los check-runs en rojo se abren los tres primeros
  gh.push('main', 'a2', 'a1');
  const many = Array.from({ length: 6 }, (_, i) => ({ id: 10 + i, name: `job${i}`, status: 'completed', conclusion: 'failure', output: { annotations_count: 2 } }));
  gh.checks.set('a2', many);
  for (const r of many) gh.annotations.set(r.id, [{ path: `f${r.id}.js`, start_line: 1, annotation_level: 'failure', message: 'x' }, { path: `g${r.id}.js`, annotation_level: 'notice', message: 'y' }]);
  await src.cycle();
  const lot = plain(await src.ciFailures('main'));
  assert.equal(lot.runs.length, 6);
  assert.equal(lot.notes.length, 5);
  assert.equal(lot.more, 12 - 5);
  assert.equal(gh.calls.filter((c) => /\/check-runs\/\d+\/annotations/.test(c) && /\/1[0-5]\//.test(c)).length, 3);
  assert.equal(lot.notes.find((n) => n.path.startsWith('g'))?.line, null, 'sin línea, null');

  // tres en rojo sin anotaciones no gastan los lugares del cuarto, que sí las dejó; y con uno todavía corriendo, no se guarda
  gh.push('main', 'a4', 'a2');
  gh.checks.set('a4', [
    ...[30, 31, 32].map((id) => ({ id, name: `app${id}`, status: 'completed', conclusion: 'failure', output: { annotations_count: 0 } })),
    { id: 33, name: 'unit', status: 'completed', conclusion: 'failure', output: { annotations_count: 1 } },
    { id: 34, name: 'e2e', status: 'in_progress', conclusion: null },
  ]);
  gh.annotations.set(33, [{ path: 'src/b.js', start_line: 7, annotation_level: 'failure', message: 'boom' }]);
  await src.cycle();
  const four = plain(await src.ciFailures('main'));
  assert.deepEqual(four.notes.map((n) => `${n.path}:${n.line}`), ['src/b.js:7']);
  const runsAsked = asked();
  await src.ciFailures('main');
  assert.equal(asked(), runsAsked + 2, 'con un check corriendo, se pregunta otra vez');

  // sin la API de checks (o sin permiso): nada que decir, sin fallar
  gh.push('main', 'a3', 'a4');
  gh.checks.set('a3', [{ id: 20, name: 't', status: 'completed', conclusion: 'failure', output: { annotations_count: 0 } }]);
  await src.cycle();
  gh.checks = null;
  assert.equal(await src.ciFailures('main'), null);

  // otros servicios que heredan de esta fuente no lo ofrecen
  src.host = 'gitea';
  assert.equal(src.givesCiWhy('main'), false);
});

test('a quién pedirle la revisión (ítem 369): quienes más tocaron los archivos del PR, sin quien lo abrió ni los bots, solo al pedirlo', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  gh.push('main', 'a2', 'a1');
  gh.push('main', 'a3', 'a2');
  gh.push('main', 'a4', 'a3');
  gh.push('main', 'a5', 'a4');
  gh.push('feat', 'f1', 'a5');
  gh.push('otra', 'o1', 'a5');
  const by = { a1: { login: 'beto' }, a2: { login: 'Carla' }, a3: { login: 'ana' }, a4: { login: 'renovate[bot]', type: 'Bot' }, a5: null };
  for (const [sha, who] of Object.entries(by)) gh.commits.get(sha).author = who;
  gh.commits.get('a5').commit.author.name = 'Dani Git';
  gh.touched = { 'src/a.js': ['a1', 'a2', 'a3', 'a4'], 'src/b.js': ['a2', 'a5'], 'old/c.js': ['a1'], 'src/nuevo.js': ['a1'] };
  gh.pulls.push({
    number: 4, state: 'open', title: 'PR 4', head: { ref: 'feat', repo: { full_name: 'o/r' } }, base: { ref: 'main' }, user: { login: 'Ana' },
    html_url: 'https://github.com/o/r/pull/4', created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z',
  });
  gh.prFiles = new Map([[4, [
    { filename: 'src/b.js', status: 'modified', changes: 3 },
    { filename: 'src/nuevo.js', status: 'added', changes: 90 },
    { filename: 'src/a.js', status: 'modified', changes: 40 },
    { filename: 'nuevo/c.js', previous_filename: 'old/c.js', status: 'renamed', changes: 0 },
  ]]]);
  const { src } = connect(gh);
  await src.cycle();
  const asked = () => gh.calls.filter((c) => c.includes('/files') || c.includes('path=')).length;
  assert.equal(asked(), 0, 'sin pedirlo no pregunta');
  assert.equal(src.givesReviewers('otra'), false, 'una rama sin PR no lo ofrece');
  assert.equal(await src.reviewers('otra'), null);
  assert.equal(src.givesReviewers('feat'), true);
  const who = plain(await src.reviewers('feat'));
  assert.deepEqual(who.people, [
    { login: 'beto', name: 'beto', commits: 2, files: 2 },
    { login: 'Carla', name: 'Carla', commits: 2, files: 2 },
    { login: '', name: 'Dani Git', commits: 1, files: 1 },
  ], 'primero quien tocó más archivos y, a la par, por nombre; sin Ana (abrió el PR, con otra mayúscula) ni el bot; sin usuario, el nombre de git');
  assert.equal(who.files, 3, 'el archivo nuevo no tiene historia');
  assert.equal(who.total, 4);
  assert.equal(who.web, 'https://github.com', 'los perfiles, en la web del servicio');
  const paths = gh.calls.filter((c) => c.includes('path='));
  assert.ok(paths[0].includes('path=src%2Fa.js') && paths[0].includes('sha=main'), 'primero el que más cambia, en la historia de la base');
  assert.ok(paths.some((c) => c.includes('path=old%2Fc.js')), 'uno renombrado, por su nombre anterior');
  assert.ok(!paths.some((c) => c.includes('nuevo')), 'el nuevo no se consulta');
  const after = asked();
  await src.reviewers('feat');
  assert.equal(asked(), after, 'la misma punta no se vuelve a preguntar');

  // con muchos archivos, solo los cinco que más cambian
  gh.push('feat', 'f2', 'f1');
  gh.prFiles.set(4, Array.from({ length: 9 }, (_, i) => ({ filename: `x${i}.js`, status: 'modified', changes: i })));
  await src.cycle();
  gh.calls.length = 0;
  const lot = plain(await src.reviewers('feat'));
  assert.equal(lot.files, 5);
  assert.equal(lot.total, 9);
  assert.deepEqual(gh.calls.filter((c) => c.includes('path=')).map((c) => c.match(/path=([^&]+)/)[1]), ['x8.js', 'x7.js', 'x6.js', 'x5.js', 'x4.js']);
  assert.deepEqual(lot.people, [], 'nadie tocó esos archivos');

  // un 403 (la cuota o un límite secundario) no se guarda: se vuelve a preguntar
  gh.push('feat', 'f3', 'f2');
  await src.cycle();
  gh.override = (path) => (path.includes('/files') ? { status: 403, body: { message: 'API rate limit exceeded' } } : undefined);
  assert.equal(await src.reviewers('feat'), null);
  gh.override = null;
  assert.equal(plain(await src.reviewers('feat')).files, 5, 'con la cuota de vuelta, pregunta otra vez');

  // sin los archivos (404): nada que decir, sin fallar
  gh.push('feat', 'f4', 'f3');
  await src.cycle();
  gh.prFiles = null;
  assert.equal(await src.reviewers('feat'), null);

  // otros servicios que heredan de esta fuente no lo ofrecen
  src.host = 'gitea';
  assert.equal(src.givesReviewers('feat'), false);
});

test('por delante y por detrás (ítem 260): solo GitHub lo ofrece; ninguna fuente que hereda de él pregunta', async () => {
  const dir = new URL('../js/sources/', import.meta.url);
  const heirs = readdirSync(dir).filter((f) => /extends GB\.GitHubSource/.test(readFileSync(new URL(f, dir), 'utf8')));
  const hosts = heirs.map((f) => {
    const m = readFileSync(new URL(f, dir), 'utf8').match(/this\.host = (?:own \? )?'(\w+)'/);
    assert.ok(m && m[1] !== 'github', `${f} no dice qué servicio es: heredaría lo que solo da GitHub`);
    return m[1];
  });
  assert.ok(hosts.length >= 8, hosts.join(' '));
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  gh.push('feat', 'b1', 'a1');
  const { src } = connect(gh);
  await src.cycle();
  assert.equal(src.givesAhead('feat'), true);
  assert.equal(src.givesAhead('main'), false);
  gh.fetch = async (url) => assert.fail(`preguntó ${url}`);
  for (const h of hosts) {
    src.host = h;
    assert.equal(src.givesAhead('feat'), false, h);
    assert.equal(await src.aheadBehind('feat'), null, h);
  }
});

test('los comentarios de un PR llevan su número para las interacciones; pedir revisión no es revisar', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const { src } = connect(gh);
  const ev = (type, payload, id) => ({ id, type, actor: { login: 'Copilot', avatar_url: '' }, created_at: '2026-10-28T12:00:00Z', payload });
  const a = src.mapEvent(ev('IssueCommentEvent', { action: 'created', issue: { number: 9, pull_request: {} }, comment: { body: 'ok' } }, '1'));
  assert.equal(a.number, 9);
  assert.equal(a.pr, true);
  const b = src.mapEvent(ev('IssueCommentEvent', { action: 'created', issue: { number: 10 }, comment: { body: 'ok' } }, '2'));
  assert.equal(b.number, undefined); // de un issue: no es de un PR
  const c = src.mapEvent(ev('PullRequestReviewCommentEvent', { action: 'created', number: 9, pull_request: { number: 9 }, comment: { body: 'x' } }, '3'));
  assert.equal(c.number, 9);
  assert.equal(c.pr, true);
  const d = src.mapEvent(ev('PullRequestEvent', { action: 'review_requested', number: 9, pull_request: { number: 9 } }, '4'));
  assert.equal(d.kind, 'review');
  assert.equal(d.request, true);
  assert.equal(d.actor.bot, undefined);
  // el nombre visible de un bot viene sin «[bot]»: la marca sale de su cuenta
  const e = src.mapEvent({ ...ev('PullRequestReviewEvent', { action: 'created', review: { state: 'commented' }, pull_request: { number: 9 } }, '5'), actor: { login: 'coderabbitai[bot]', display_login: 'coderabbitai' } });
  assert.equal(e.actor.bot, true);
});

test('cada tipo de evento de GitHub se vuelve la actividad que le toca, con su texto y su enlace; lo que no dice nada no sale', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const { src } = connect(gh);
  await src.cycle();
  const es = readFileSync(join(root, 'js', 'locales', 'es.js'), 'utf8');
  const R = src.data.repo.url;
  const sha = 'c'.repeat(40);
  const pr = { number: 7, title: 'Arreglo', html_url: `${R}/pull/7`, head: { ref: 'feat' }, base: { ref: 'main' } };
  const issue = { number: 3, title: 'Falla', html_url: `${R}/issues/3` };
  const nota = { body: 'primera línea\nsegunda', html_url: `${R}/x#nota` };
  // [tipo, payload, kind, clave del título, sus datos, enlace, detalle]
  const casos = [
    ['PushEvent', { ref: 'refs/heads/feat/a', size: 2, head: sha, before: '0'.repeat(40), commits: [{ message: 'uno' }, { message: 'dos\n\ncuerpo' }] }, 'push', 'act.pushCommits', { n: 2, name: 'feat/a' }, `${R}/commits/feat%2Fa`, 'dos'],
    ['PushEvent', { ref: 'refs/heads/main', head: sha, before: 'b'.repeat(40) }, 'push', 'act.pushTo', { name: 'main' }, `${R}/compare/${'b'.repeat(12)}...${'c'.repeat(12)}`],
    ['PushEvent', { ref: 'refs/tags/v1' }, 'tag', 'act.tagPushed', { name: 'v1' }, R],
    ['CreateEvent', { ref_type: 'branch', ref: 'a/b' }, 'branch-create', 'act.branchCreated', { name: 'a/b' }, `${R}/tree/a%2Fb`],
    ['CreateEvent', { ref_type: 'tag', ref: 'v1' }, 'tag', 'act.tagCreated', { name: 'v1' }, `${R}/releases/tag/v1`],
    ['CreateEvent', { ref_type: 'repository' }, 'other', 'act.repoCreated', undefined, R],
    ['DeleteEvent', { ref_type: 'branch', ref: 'a' }, 'branch-delete', 'act.branchDeleted', { name: 'a' }, undefined],
    ['DeleteEvent', { ref_type: 'tag', ref: 'v1' }, 'tag', 'act.tagDeleted', { name: 'v1' }, undefined],
    ['PullRequestEvent', { action: 'opened', number: 7, pull_request: pr }, 'pr-open', 'act.prOpened', { num: 7 }, pr.html_url, 'Arreglo'],
    ['PullRequestEvent', { action: 'reopened', number: 7, pull_request: pr }, 'pr-open', 'act.prReopened', { num: 7 }, pr.html_url, 'Arreglo'],
    ['PullRequestEvent', { action: 'ready_for_review', number: 7, pull_request: pr }, 'pr-open', 'act.prReady', { num: 7 }, pr.html_url, 'Arreglo'],
    ['PullRequestEvent', { action: 'merged', number: 7, pull_request: pr }, 'pr-merge', 'act.prMergedInto', { num: 7, base: 'main' }, pr.html_url, 'Arreglo'],
    ['PullRequestEvent', { action: 'closed', number: 7, pull_request: { number: 7, merged_at: '2026-10-28T12:00:00Z' } }, 'pr-merge', 'act.prMerged', { num: 7 }, `${R}/pull/7`, ''],
    ['PullRequestEvent', { action: 'closed', number: 7, pull_request: pr }, 'pr-close', 'act.prClosed', { num: 7 }, pr.html_url, 'Arreglo'],
    ['PullRequestReviewEvent', { review: { state: 'APPROVED' }, pull_request: pr }, 'review-ok', 'act.prApproved', { num: 7 }, pr.html_url, 'Arreglo'],
    ['PullRequestReviewEvent', { review: { state: 'changes_requested', body: 'Falta algo\nmás' }, pull_request: pr }, 'review-changes', 'act.prChanges', { num: 7 }, pr.html_url, 'Falta algo'],
    ['PullRequestReviewEvent', { review: { state: 'commented' }, pull_request: pr }, 'review', 'act.prReview', { num: 7 }, pr.html_url, 'Arreglo'],
    ['PullRequestReviewCommentEvent', { pull_request: pr, comment: nota }, 'comment', 'act.prCodeComment', { num: 7 }, nota.html_url, 'primera línea'],
    ['IssuesEvent', { action: 'opened', issue }, 'issue-open', 'act.issueOpened', { num: 3 }, issue.html_url, 'Falla'],
    ['IssuesEvent', { action: 'reopened', issue }, 'issue-open', 'act.issueReopened', { num: 3 }, issue.html_url, 'Falla'],
    ['IssuesEvent', { action: 'closed', issue }, 'issue-close', 'act.issueClosed', { num: 3 }, issue.html_url, 'Falla'],
    ['IssueCommentEvent', { issue, comment: nota }, 'comment', 'act.commentIssue', { num: 3 }, nota.html_url, 'primera línea'],
    ['IssueCommentEvent', { issue: { ...issue, pull_request: {} }, comment: { body: 'x'.repeat(300) } }, 'comment', 'act.commentPr', { num: 3 }, issue.html_url, 'x'.repeat(159) + '…'],
    ['CommitCommentEvent', { comment: { ...nota, commit_id: sha } }, 'comment', 'act.commentCommit', { sha: 'ccccccc' }, nota.html_url, 'primera línea'],
    ['ReleaseEvent', { action: 'published', release: { tag_name: 'v1', name: 'Uno', html_url: `${R}/releases/tag/v1` } }, 'release', 'act.release', { tag: 'v1' }, `${R}/releases/tag/v1`, 'Uno'],
    ['ReleaseEvent', { action: 'published' }, 'release', 'act.releaseNoTag', undefined, `${R}/releases`, ''],
    ['WatchEvent', { action: 'started' }, 'star', 'act.star', undefined, R],
    ['ForkEvent', { forkee: { full_name: 'ana/r', html_url: 'https://github.com/ana/r' } }, 'fork', 'act.fork', undefined, 'https://github.com/ana/r', 'ana/r'],
    ['MemberEvent', { member: { login: 'ana' } }, 'other', 'act.member', { login: 'ana' }, R],
    ['MemberEvent', {}, 'other', 'act.memberNoName', undefined, R],
    ['PublicEvent', {}, 'other', 'act.public', undefined, R],
    ['GollumEvent', { pages: [{ title: 'Inicio' }, { title: 'Guía' }] }, 'other', 'act.wiki', undefined, `${R}/wiki`, 'Inicio, Guía'],
    ['DiscussionEvent', { discussion: { title: 'Ideas', html_url: `${R}/discussions/1` } }, 'comment', 'act.discussionNew', undefined, `${R}/discussions/1`, 'Ideas'],
    ['DiscussionCommentEvent', { comment: nota }, 'comment', 'act.discussionComment', undefined, nota.html_url, 'primera línea'],
  ];
  const de = (type, payload, id = 1) => plain(src.mapEvent({ id, type, actor: { login: 'beto', avatar_url: '' }, created_at: '2026-10-28T12:00:00Z', payload }));
  for (const [type, payload, kind, key, params, url, detail] of casos) {
    const a = de(type, payload);
    const cual = `${type} ${payload.action || payload.ref_type || payload.ref || ''}`;
    assert.deepEqual([a.id, a.actor.login, a.time, a.kind, a.title.key, a.title.params ?? undefined, a.url], ['ev:1', 'beto', Date.UTC(2026, 9, 28, 12), kind, key, params, url], cual);
    if (detail !== undefined) assert.equal(a.detail, detail, cual);
    assert.ok(es.includes(`'${key}': `), `${key} tiene texto`);
  }
  for (const [type, action] of [['PullRequestEvent', 'labeled'], ['PullRequestEvent', 'synchronize'], ['IssuesEvent', 'labeled'], ['ReleaseEvent', 'edited']]) assert.equal(src.mapEvent({ id: 2, type, payload: { action, pull_request: pr, issue } }), null, `${type} ${action}`);
  assert.equal(de('SponsorshipEvent', {}).title, 'Sponsorship', 'uno nuevo se nombra por su tipo');
});

test('un PR fusionado por el feed lleva quién lo abrió (notas de la versión), no solo quién lo fusionó', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const { src } = connect(gh);
  const ev = (payload, id) => ({ id, type: 'PullRequestEvent', actor: { login: 'beto', avatar_url: '' }, created_at: '2026-10-28T12:00:00Z', payload });
  const m = src.mapEvent(ev({ action: 'closed', number: 7, pull_request: { number: 7, merged: true, title: 'X', base: { ref: 'main' }, user: { login: 'ana', avatar_url: 'https://avatars.githubusercontent.com/u/1' } } }, '1'));
  assert.equal(m.kind, 'pr-merge');
  assert.equal(m.actor.login, 'beto');
  assert.equal(m.author.login, 'ana');
  const sinUsuario = src.mapEvent(ev({ action: 'closed', number: 8, pull_request: { number: 8, merged: true, title: 'Y', base: { ref: 'main' } } }, '2'));
  assert.equal(sinUsuario.author, null, 'sin el usuario del PR no se inventa: quien lo fusionó no es el autor');
});

test('CI sin token: los check-runs de la rama por defecto, una consulta por commit', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  gh.checks = new Map([['a1', [{ status: 'completed', conclusion: 'success' }]]]);
  const { src, updates } = connect(gh);
  await src.cycle();
  assert.equal(src.data.ci.get('main'), 'success');
  const asked = () => gh.calls.filter((c) => c.includes('/check-runs')).length;
  assert.equal(asked(), 1);
  await src.cycle();
  assert.equal(asked(), 1, 'el mismo commit no se vuelve a preguntar');

  gh.push('main', 'a2', 'a1');
  gh.checks.set('a2', [{ status: 'completed', conclusion: 'success' }, { status: 'completed', conclusion: 'failure' }]);
  await src.cycle();
  assert.equal(src.data.ci.get('main'), 'failure');
  assert.equal(updates.flatMap((u) => Array.from(u.activities)).filter((a) => a.kind === 'ci-fail').length, 1);

  gh.push('main', 'a3', 'a2');
  gh.checks.set('a3', [{ status: 'in_progress', conclusion: null }]);
  await src.cycle();
  assert.equal(src.data.ci.get('main'), 'pending');
  const before = asked();
  await src.cycle();
  assert.equal(asked(), before + 1, 'lo que sigue en curso se vuelve a preguntar');
});

test('CI sin la API de checks: la rama queda sin estado y nada falla', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const { src, errors } = connect(gh);
  await src.cycle();
  assert.equal(errors.length, 0);
  assert.equal(src.data.ci.has('main'), false);
});

/* Tags y despliegues: los banderines y las placas del grafo salen de /tags y /deployments. */

test('tags y despliegues: cada tag a su commit y el último despliegue de cada entorno', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  gh.push('main', 'a2', 'a1');
  gh.tags = [
    { name: 'v2.0', commit: { sha: 'a2' } },
    { name: 'latest', commit: { sha: 'a2' } },
    { name: 'v1.0', commit: { sha: 'a1' } },
  ];
  gh.deployments = [
    { id: 3, sha: 'a2', ref: 'main', environment: 'production' },
    { id: 2, sha: 'a1', ref: 'main', environment: 'staging' },
    { id: 1, sha: 'a1', ref: 'main', environment: 'production' }, // más viejo: no cuenta
  ];
  const { src, errors } = connect(gh);
  await src.cycle();
  assert.equal(errors.length, 0);
  assert.deepEqual(Array.from(src.data.tags.get('a2')), ['v2.0', 'latest']);
  assert.deepEqual(Array.from(src.data.tags.get('a1')), ['v1.0']);
  assert.equal(src.data.deploys.get('production').sha, 'a2');
  assert.equal(src.data.deploys.get('staging').sha, 'a1');
  const asked = () => gh.calls.filter((c) => c.startsWith('/repos/o/r/tags') || c.startsWith('/repos/o/r/deployments')).length;
  assert.equal(asked(), 2);
  await src.cycle();
  assert.equal(asked(), 2, 'no se vuelve a preguntar hasta los 15 minutos');
});

test('tags y despliegues: sin la API, o apagados, el grafo sigue y no se gasta cuota', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const on = connect(gh);
  await on.src.cycle();
  assert.equal(on.errors.length, 0);
  assert.equal(on.src.data.tags.size, 0);
  assert.equal(on.src.data.deploys.size, 0);

  const gh2 = fakeGitHub();
  gh2.push('main', 'a1');
  gh2.tags = [{ name: 'v1', commit: { sha: 'a1' } }];
  const off = connect(gh2, '', '', false);
  await off.src.cycle();
  assert.equal(gh2.calls.filter((c) => c.startsWith('/repos/o/r/tags') || c.startsWith('/repos/o/r/deployments')).length, 0);
  assert.equal(off.src.data.tags.size, 0);
});

test('despliegues: un fallo del servicio se dice en la salud y se vuelve a pedir; sin permiso o sin despliegues, la sección no sale', async () => {
  for (const [reply, failed] of [[{ status: 502, body: {} }, true], [{ body: { message: 'no es una lista' } }, true], [{ status: 403, body: { message: 'Resource not accessible' } }, false], [{ status: 404, body: {} }, false], [{ body: [] }, false]]) {
    const gh = fakeGitHub();
    gh.push('main', 'a1');
    gh.override = (path) => (path.includes('/deployments?') ? reply : null);
    const { src, errors, GB } = connect(gh);
    await src.cycle();
    assert.equal(errors.length, 0);
    const vista = () => GB.health.compute(src.data, [], Date.now()).deploys;
    assert.equal(vista().failed, failed, String(reply.status));
    gh.override = () => null;
    gh.deployments = [{ id: 1, sha: 'a1', ref: 'main', environment: 'production' }];
    await src.syncMarks();
    assert.deepEqual([vista().failed, vista().total], [false, 1]);
    gh.override = (path) => (path.includes('/deployments?') ? { status: 500, body: {} } : null);
    await src.syncMarks();
    assert.deepEqual([vista().failed, vista().total], [false, 1], 'con los de antes a la vista, se quedan');
  }
});

/* Estado de los despliegues: /deployments/:id/statuses, una consulta por entorno, solo con el panel de salud abierto. */

test('estado de los despliegues: una consulta por entorno, solo al pedirla, y no más de una cada 15 minutos', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  gh.push('main', 'a2', 'a1');
  gh.deployments = [
    { id: 30, sha: 'a2', ref: 'main', environment: 'production' },
    { id: 20, sha: 'a1', ref: 'main', environment: 'staging' },
    { id: 10, sha: 'a1', ref: 'main', environment: 'production' }, // más viejo: no se pregunta
    { id: 5, sha: 'a1', ref: 'main', environment: 'preview' },
  ];
  gh.deployStatuses = new Map([
    [30, [{ state: 'success' }, { state: 'in_progress' }]],
    [20, [{ state: 'failure' }]],
    [10, [{ state: 'success' }]],
  ]); // el 5 da 404
  const { src, errors, GB } = connect(gh);
  await src.cycle();
  const asked = () => gh.calls.filter((c) => /\/deployments\/\d+\/statuses/.test(c));
  assert.equal(asked().length, 0, 'sin abrir el panel no se consulta');
  const T0 = Date.now();
  assert.equal(await src.syncDeployStatuses(T0), true);
  assert.equal(errors.length, 0);
  assert.deepEqual(asked().map((c) => c.match(/deployments\/(\d+)/)[1]).sort(), ['20', '30', '5'], 'uno por entorno, el último de cada uno');
  assert.ok(asked().every((c) => c.includes('per_page=1')), 'solo el estado más nuevo');
  assert.equal(src.data.deployStatus.get(30).state, 'success');
  assert.equal(src.data.deployStatus.get(20).state, 'failure');
  assert.equal(src.data.deployStatus.get(5).state, null, 'el que falla queda sin estado');
  // el panel de salud lo muestra: salió bien, falló o nada
  const h = GB.health.compute(src.data, [], T0);
  assert.deepEqual(Object.fromEntries(h.deploys.rows.map((r) => [r.env, r.status])), { production: 'ok', staging: 'failed', preview: null });
  assert.equal(await src.syncDeployStatuses(T0 + 14 * 60000), false);
  assert.equal(asked().length, 3, 'no se vuelve a preguntar hasta los 15 minutos');
  gh.deployStatuses.set(30, [{ state: 'in_progress' }]);
  assert.equal(await src.syncDeployStatuses(T0 + 15 * 60000), true);
  assert.equal(asked().length, 6, 'a los 15 minutos, otra vez una por entorno');
  assert.equal(GB.health.compute(src.data, [], T0).deploys.rows.find((r) => r.env === 'production').status, 'running');
});

test('estado de los despliegues: sin token pregunta menos, un despliegue nuevo se pregunta enseguida y el viejo se olvida', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  gh.deployments = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, sha: 'a1', ref: 'main', environment: `env-${i}` }));
  gh.deployStatuses = new Map(Array.from({ length: 9 }, (_, i) => [i + 1, [{ state: 'queued' }]]));
  const { src } = connect(gh);
  await src.cycle();
  const asked = () => gh.calls.filter((c) => /\/deployments\/\d+\/statuses/.test(c)).length;
  const T0 = Date.now();
  await src.syncDeployStatuses(T0);
  assert.equal(asked(), 5, 'sin token, a lo sumo 5 por vez');
  await src.syncDeployStatuses(T0 + 1000);
  assert.equal(asked(), 8, 'los que faltaban, en la vez siguiente');
  // un despliegue nuevo en env-0: se pregunta ya, y el que reemplazó se olvida
  src.data.deploys.set('env-0', { id: 9, sha: 'a1', ref: 'main', at: '' });
  await src.syncDeployStatuses(T0 + 2000);
  assert.equal(asked(), 9);
  assert.equal(src.data.deployStatus.has(1), false);
  assert.equal(src.data.deployStatus.get(9).state, 'queued');
  // dos aperturas del panel a la vez no repiten las consultas
  src.data.deploys.set('env-1', { id: 10, sha: 'a1', ref: 'main', at: '' });
  gh.deployStatuses.set(10, [{ state: 'success' }]);
  await Promise.all([src.syncDeployStatuses(T0 + 2500), src.syncDeployStatuses(T0 + 2500)]);
  assert.equal(asked(), 10);
  assert.equal(src.data.deployStatus.get(10).state, 'success');
  // sin despliegues (o con la carga apagada) no se gasta nada
  src.data.deploys = new Map();
  assert.equal(await src.syncDeployStatuses(T0 + 3000), false);
  assert.equal(asked(), 10);
  assert.equal(src.data.deployStatus.size, 0, 'y se olvida lo que ya no está');
});

/* GitHub Enterprise Server: la misma fuente contra otra URL base (https://host/api/v3 y /api/graphql). */

const GHE = 'https://ghe.example.com/api/v3';

test('GHE sin token: modo events con la URL base configurada, su paginación y sus enlaces', async () => {
  const gh = fakeGitHub();
  gh.base = GHE;
  gh.manyBranches = true;
  gh.push('main', 'a1');
  const { src, updates, errors } = connect(gh, '', GHE);
  assert.equal(src.data.repo.url, 'https://ghe.example.com/o/r', 'antes de cargar, el enlace del repo es el del host');
  await src.cycle();
  assert.deepEqual(errors, []);
  assert.equal(src.mode, 'events');
  assert.equal(updates.length, 1);
  assert.ok(gh.urls.length > 0 && gh.urls.every((u) => u.startsWith(GHE + '/')), 'todo va al host configurado, nada a api.github.com');
  assert.ok(src.data.branches.has('main'));
});

test('GHE con token: GraphQL en /api/graphql y el token solo al host configurado', async () => {
  const gh = fakeGitHub();
  gh.base = 'https://ghe.example.com/api/v3';
  gh.push('main', 'a1');
  fakeGraphQL(gh, { main: 'SUCCESS', pr: 'SUCCESS' });
  const sent = [];
  const fetch = gh.fetch;
  gh.fetch = (url, opts = {}) => (sent.push([url, opts.headers?.Authorization]), fetch(url, opts));
  const { src } = connect(gh, 'tok', GHE + '/');
  await src.cycle();
  assert.equal(src.mode, 'graphql');
  assert.ok(sent.some(([u]) => u === 'https://ghe.example.com/api/graphql'));
  assert.ok(sent.every(([u, a]) => u.startsWith('https://ghe.example.com/') && a === 'Bearer tok'), 'el token no sale a otro host');
});

test('una URL de API que no es https no se usa: la fuente sigue en api.github.com', () => {
  const GB = load(fakeGitHub());
  for (const bad of ['http://ghe.example.com/api/v3', 'https://u:p@ghe.example.com/api/v3', 'basura', 'javascript:alert(1)']) {
    assert.equal(GB.GitHubSource.endpoints(bad), null, bad);
    assert.equal(new GB.GitHubSource({ owner: 'o', name: 'r', apiUrl: bad }).ep.api, 'https://api.github.com');
  }
  assert.equal(GB.GitHubSource.endpoints(GHE).graphql, 'https://ghe.example.com/api/graphql');
});

test('los cambios de un commit: una consulta, con el tramo de cada archivo; sin token no se adelantan los vecinos', async () => {
  const gh = fakeGitHub();
  gh.commit('a1');
  gh.commit('a2', 'a1');
  gh.branches.set('main', 'a2');
  gh.override = (path) => {
    if (path !== '/repos/o/r/commits/a2') return null;
    return {
      body: {
        sha: 'a2',
        files: [
          { filename: 'src/app.js', status: 'modified', additions: 1, deletions: 1, changes: 2, patch: '@@ -1 +1 @@\n-a\n+b' },
          { filename: 'docs/nuevo.md', previous_filename: 'viejo.md', status: 'renamed', additions: 0, deletions: 0, changes: 0 },
          { filename: 'logo.png', status: 'removed', additions: 0, deletions: 0, changes: 0 },
          { filename: 'x.js', status: 'copied', additions: 2, deletions: 0, changes: 2, patch: '@@ -0,0 +1,2 @@\n+a\n+b' },
        ],
      },
      headers: { Link: '<https://api.github.com/repos/o/r/commits/a2?page=2>; rel="next"' },
    };
  };
  const { src, errors } = connect(gh);
  await src.cycle();
  assert.deepEqual(errors, []);
  const before = gh.calls.length;
  const out = await src.commitDiff('a2');
  assert.deepEqual(gh.calls.slice(before), ['/repos/o/r/commits/a2']);
  assert.equal(out.truncated, true, 'con más páginas de archivos, la lista no está completa');
  assert.deepEqual(
    Array.from(out.files, (f) => [f.path, f.status, f.from, f.add, f.del, f.patch, f.url]),
    [
      ['src/app.js', 'modified', null, 1, 1, '@@ -1 +1 @@\n-a\n+b', 'https://github.com/o/r/blob/a2/src/app.js'],
      ['docs/nuevo.md', 'renamed', 'viejo.md', 0, 0, null, 'https://github.com/o/r/blob/a2/docs/nuevo.md'],
      ['logo.png', 'removed', null, 0, 0, null, null],
      ['x.js', 'modified', null, 2, 0, '@@ -0,0 +1,2 @@\n+a\n+b', 'https://github.com/o/r/blob/a2/x.js'],
    ],
  );
  assert.equal(src.diffCheap(), false, 'sin token cada consulta es de 60 por hora');
  const withToken = connect(gh, 'ghp_x').src;
  withToken.rate = { limit: 5000, remaining: 4000, reset: 0 };
  assert.equal(withToken.diffCheap(), true);
  withToken.rate.remaining = 200;
  assert.equal(withToken.diffCheap(), false, 'con la cuota casi gastada, tampoco');
});

test('commitsByPath: pide /commits?path= por cabeza y devuelve solo los commits cargados que tocaron la ruta', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  gh.push('main', 'a2', 'a1');
  gh.push('feat', 'b1', 'a2');
  gh.touched = { 'src/app': ['a1', 'b1'], docs: [] };
  const { src } = connect(gh);
  await src.cycle();
  gh.calls.length = 0;

  const hit = await src.commitsByPath('/src/app/');
  assert.deepEqual([...hit].sort(), ['a1', 'b1']);
  const asked = gh.calls.filter((c) => c.includes('path='));
  assert.equal(asked.length, 2, 'una consulta por cabeza');
  assert.ok(asked.every((c) => c.includes('path=src%2Fapp') && c.includes('per_page=100')), 'sin barras de borde y con la ruta codificada');
  assert.ok(asked[0].includes('sha=a2'), 'la rama por defecto va primero');

  assert.equal((await src.commitsByPath('docs')).size, 0);
  gh.calls.length = 0;
  assert.equal((await src.commitsByPath('  ')).size, 0);
  assert.equal(gh.calls.length, 0, 'una ruta vacía no gasta cuota');
});

test('fileLog: pide /commits?sha=&path= desde ese commit y devuelve autor, fecha y titular de los que tocaron el archivo', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  gh.push('main', 'a2', 'a1');
  gh.push('main', 'a3', 'a2');
  gh.touched = { 'src/app.js': ['a1', 'a3'] };
  const { src } = connect(gh);
  await src.cycle();
  gh.calls.length = 0;

  const log = await src.fileLog('/src/app.js', 'a3');
  assert.deepEqual([...log.map((e) => e.sha)], ['a3', 'a1']);
  assert.ok(log.every((e) => 'author' in e && typeof e.date === 'number' && typeof e.message === 'string'));
  const asked = gh.calls.filter((c) => c.includes('path='));
  assert.equal(asked.length, 1, 'una sola consulta');
  assert.ok(asked[0].includes('sha=a3') && asked[0].includes('path=src%2Fapp.js') && asked[0].includes('per_page=8'));
  assert.equal((await src.fileLog('docs', 'a3')).length, 0);
  gh.calls.length = 0;
  assert.equal((await src.fileLog('', 'a3')).length, 0);
  assert.equal(gh.calls.length, 0, 'sin ruta no gasta cuota');
});

test('fileBlame: con token pide el blame por GraphQL (una consulta) y devuelve tramos de líneas con autor, fecha y titular; sin token no consulta', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const ranges = [
    { startingLine: 21, endingLine: 40, commit: { oid: 'a2', messageHeadline: 'segundo\n\ncuerpo', author: { name: 'Ana', date: '2026-01-02T00:00:00Z', user: { login: 'ana' } } } },
    { startingLine: 1, endingLine: 20, commit: { oid: 'a1', messageHeadline: 'primero', author: { name: null, date: '2026-01-01T00:00:00Z', user: { login: 'bob' } } } },
  ];
  const { src } = connect(gh, 'tok');
  await src.cycle();
  const sent = [];
  gh.override = (path, opts) => {
    if (path !== '/graphql') return null;
    const b = JSON.parse(opts.body);
    if (!/blame\(path/.test(b.query)) return null;
    sent.push(b.variables);
    return { body: { data: { repository: { object: { blame: { ranges } } } } } };
  };
  const out = await src.fileBlame('/src/app.js', 'a2');
  assert.equal(sent.length, 1, 'una sola consulta');
  assert.deepEqual({ oid: sent[0].oid, path: sent[0].path }, { oid: 'a2', path: 'src/app.js' });
  assert.equal(JSON.stringify(out.map((r) => [r.from, r.to, r.sha, r.author, r.message])), JSON.stringify([
    [1, 20, 'a1', 'bob', 'primero'],
    [21, 40, 'a2', 'Ana', 'segundo'],
  ]));
  assert.ok(out.every((r) => typeof r.date === 'number' && r.date > 0));
  // un error de GraphQL (archivo binario, permiso) no rompe: el diff cae al historial del archivo
  gh.override = (path) => (path === '/graphql' ? { body: { data: { repository: { object: null } } } } : null);
  assert.equal(await src.fileBlame('src/app.js', 'a2'), null);
  const anon = connect(gh).src;
  gh.calls.length = 0;
  assert.equal(await anon.fileBlame('src/app.js', 'a2'), null);
  assert.equal(gh.calls.length, 0, 'sin token no gasta cuota');
});

/* Dueños del código: el CODEOWNERS de la rama por defecto, pedido una vez por repo y solo al abrir el panel de cambios. */

test('codeOwners: sin token busca en .github/, la raíz y docs/ (el primero que existe), una vez por repo y nunca sin pedirlo', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const text = '*  @org/todos\n/docs/ @ana\n';
  gh.override = (path) => (path === '/repos/o/r/contents/CODEOWNERS' ? { body: { type: 'file', encoding: 'base64', size: text.length, content: btoa(text), sha: 'x' } } : null);
  const { src } = connect(gh);
  await src.cycle();
  await src.cycle();
  assert.equal(gh.calls.filter((c) => /CODEOWNERS/.test(c)).length, 0, 'sin abrir el panel no se pide');
  gh.calls.length = 0;
  const got = await src.codeOwners();
  assert.deepEqual(plain(got), { path: 'CODEOWNERS', text });
  assert.deepEqual(gh.calls, ['/repos/o/r/contents/.github/CODEOWNERS', '/repos/o/r/contents/CODEOWNERS'], 'para en el primero que existe');
  gh.calls.length = 0;
  assert.deepEqual(plain(await src.codeOwners()), { path: 'CODEOWNERS', text });
  assert.equal(gh.calls.length, 0, 'una vez por repo');
  // sin CODEOWNERS: null, también una sola vez
  gh.override = null;
  const other = connect(gh).src;
  gh.calls.length = 0;
  assert.equal(await other.codeOwners(), null);
  assert.equal(await other.codeOwners(), null);
  assert.equal(gh.calls.length, 3, 'las tres ubicaciones, una vez');
});

test('codeOwners: con token, una consulta de GraphQL por las tres ubicaciones; un fallo se recuerda 5 minutos y después se vuelve a pedir', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const { src } = connect(gh, 'tok');
  await src.cycle();
  const sent = [];
  gh.override = (path, opts) => {
    if (path !== '/graphql') return null;
    const b = JSON.parse(opts.body);
    if (!/CODEOWNERS|on Blob/.test(b.query + JSON.stringify(b.variables))) return null;
    sent.push(b.variables);
    return { body: { data: { repository: { a: null, b: { text: 'raiz @b', isBinary: false }, c: { text: 'docs @c', isBinary: false } } } } };
  };
  gh.calls.length = 0;
  assert.deepEqual(plain(await src.codeOwners()), { path: 'CODEOWNERS', text: 'raiz @b' }, 'la raíz gana a docs/');
  assert.equal(sent.length, 1, 'una sola consulta');
  assert.deepEqual([sent[0].a, sent[0].b, sent[0].c], ['main:.github/CODEOWNERS', 'main:CODEOWNERS', 'main:docs/CODEOWNERS']);
  assert.equal(gh.calls.length, 1);
  await src.codeOwners();
  assert.equal(sent.length, 1, 'una vez por repo');
  // un fallo (500) no se recuerda: el próximo panel lo vuelve a pedir
  const again = connect(gh, 'tok').src;
  await again.cycle();
  const ok = gh.override;
  gh.override = (path, opts) => (path === '/graphql' && /on Blob/.test(JSON.parse(opts.body).query) ? { status: 500, body: { message: 'boom' } } : ok(path, opts));
  await assert.rejects(again.codeOwners());
  gh.override = ok;
  const before = sent.length;
  await assert.rejects(again.codeOwners(), undefined, 'recién fallado: no se pide en cada commit');
  assert.equal(sent.length, before);
  again.ownersFail -= 6 * 60e3; // pasaron más de 5 minutos
  assert.deepEqual(plain(await again.codeOwners()), { path: 'CODEOWNERS', text: 'raiz @b' });
  assert.equal(sent.length, before + 1);
});

test('codeOwners: el primero que existe manda aunque no se pueda leer (más de 1 MB por /contents), y las fuentes que heredan de GitHub no lo piden', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  gh.override = (path) => (path === '/repos/o/r/contents/.github/CODEOWNERS' ? { body: { type: 'file', encoding: 'none', size: 2e6, content: '', sha: 'x' } } : path === '/repos/o/r/contents/CODEOWNERS' ? { body: { type: 'file', encoding: 'base64', size: 4, content: btoa('* @b'), sha: 'y' } } : null);
  const { src, GB } = connect(gh);
  gh.calls.length = 0;
  assert.deepEqual(plain(await src.codeOwners()), { path: '.github/CODEOWNERS', text: '' });
  assert.equal(gh.calls.length, 1, 'no sigue buscando en la raíz');
  const Hija = class extends GB.GitHubSource {};
  const other = new Hija({ owner: 'o', name: 'r' });
  gh.calls.length = 0;
  assert.equal(await other.codeOwners(), null);
  assert.equal(gh.calls.length, 0, 'GitLab, Codeberg, Bitbucket, Azure y las carpetas locales no consultan /contents/CODEOWNERS');
});

/* Forks activos: /forks, solo los que hicieron push propio en los últimos 90 días. */

test('forks: solo los activos, el push más nuevo primero, y una consulta cada 15 minutos, solo al pedirlos', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const ago = (d) => new Date(Date.now() - d * 864e5).toISOString();
  const fk = (name, created, pushed, extra = {}) => ({ full_name: name, html_url: `https://github.com/${name}`, created_at: ago(created), pushed_at: ago(pushed), stargazers_count: 1, ...extra });
  gh.forks = [
    fk('a/viejo', 200, 150), // sin actividad en 90 días
    fk('b/reciente', 40, 2),
    fk('c/sin-push', 5, 5), // nunca hizo push propio
    fk('d/nuevo', 30, 0.1),
    fk('e/archivado', 30, 1, { archived: true }),
    fk('f/malo', 30, 1, { html_url: 'javascript:alert(1)' }),
  ];
  const { src, errors } = connect(gh);
  await src.cycle();
  assert.equal(gh.calls.filter((c) => c.startsWith('/repos/o/r/forks')).length, 0, 'sin abrir el panel no se consulta');
  await src.syncForks();
  assert.equal(errors.length, 0);
  assert.deepEqual(Array.from(src.data.forks, (f) => f.fullName), ['d/nuevo', 'b/reciente']);
  const asked = () => gh.calls.filter((c) => c.startsWith('/repos/o/r/forks')).length;
  assert.equal(asked(), 1);
  await src.syncForks();
  assert.equal(asked(), 1, 'no se vuelve a preguntar hasta los 15 minutos');
});

test('forks: sin la API el grafo sigue y la lista queda vacía', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const on = connect(gh);
  await on.src.cycle();
  await on.src.syncForks();
  assert.equal(on.errors.length, 0);
  assert.equal(on.src.data.forks.length, 0);
});

test('forks: una consulta que falla queda dicha, no pasa por «sin forks», y se repite al volver a abrir', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const hace = (d) => new Date(Date.now() - d * 864e5).toISOString();
  gh.forks = [{ full_name: 'b/x', html_url: 'https://github.com/b/x', created_at: hace(9), pushed_at: hace(1), stargazers_count: 0 }];
  const { src, GB } = connect(gh);
  await src.cycle();
  const forks = () => ({ ...GB.health.compute(src.data, [], Date.now()).forks, rows: undefined });
  assert.equal(forks().failed, false, 'sin preguntar todavía no es un fallo');
  gh.failOnce = (path) => path.includes('/forks');
  await assert.rejects(src.syncForks()); // la red
  assert.equal(forks().failed, true);
  gh.override = (path) => (path.includes('/forks') ? { status: 500, body: {} } : null);
  assert.equal(await src.syncForks(), true, 'se pregunta de nuevo sin esperar los 15 minutos');
  assert.equal(forks().failed, true);
  gh.override = (path) => (path.includes('/forks') ? { body: { message: 'otra cosa' } } : null);
  await src.syncForks();
  assert.equal(forks().failed, true, 'una respuesta que no es una lista tampoco es «sin forks»');
  gh.override = null;
  await src.syncForks();
  assert.deepEqual([forks().failed, forks().total], [false, 1]);
  src.lastPoll.forks = 1; // pasaron los 15 minutos
  gh.override = (path) => (path.includes('/forks') ? { status: 500, body: {} } : null);
  await src.syncForks();
  assert.deepEqual([forks().failed, forks().total], [false, 1], 'con una lista de antes, sigue esa');
});

/* Líneas añadidas y borradas por semana: /stats/code_frequency, solo al abrir la salud, con ETag. */

test('líneas por semana: una consulta al pedirlas (con ETag), el 202 queda «calculando» y se reintenta, el 204 queda vacío', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const wk = (d) => Math.floor((Date.now() - d * 864e5) / 1000);
  let reply = { status: 202, body: {} };
  const inm = [];
  gh.override = (path, opts) => {
    if (path !== '/repos/o/r/stats/code_frequency') return null;
    inm.push(opts.headers?.['If-None-Match'] || null);
    return reply;
  };
  const { src, errors } = connect(gh, 'tok');
  await src.cycle();
  const asked = () => gh.calls.filter((c) => c === '/repos/o/r/stats/code_frequency').length;
  assert.equal(asked(), 0, 'sin abrir el panel no se consulta');
  assert.equal(await src.syncCodeFrequency(), true);
  assert.equal(errors.length, 0);
  assert.equal(src.data.codeFreq.state, 'pending', 'GitHub lo está calculando');
  assert.equal(await src.syncCodeFrequency(), false, 'calculando: no se vuelve a preguntar antes del minuto');
  assert.equal(asked(), 1);
  src.lastPoll.codeFreq = Date.now() - 61000;
  reply = { status: 202, body: null }; // un 202 sin cuerpo tampoco es un fallo de red
  assert.equal(await src.syncCodeFrequency(), true, 'con el 202, pasado el minuto se vuelve a preguntar al abrir otra vez');
  assert.equal(src.data.codeFreq.state, 'pending');
  src.lastPoll.codeFreq = Date.now() - 61000;
  reply = { body: [[wk(10), 40, -12], [wk(2), 3, 0], ['x', 1, 1], [wk(1), 'mucho', -1]] };
  const [a, b] = await Promise.all([src.syncCodeFrequency(), src.syncCodeFrequency()]);
  assert.deepEqual([a, b], [true, false], 'dos aperturas seguidas: una sola consulta en vuelo');
  assert.equal(asked(), 3);
  assert.equal(src.data.codeFreq.state, 'ok');
  assert.deepEqual(JSON.parse(JSON.stringify(src.data.codeFreq.weeks.map((w) => [w.added, w.deleted]))), [[40, 12], [3, 0], [0, 1]], 'las borradas en positivo; una semana sin fecha no entra y una cifra rara cuenta 0');
  assert.equal(src.data.codeFreq.weeks[0].time, wk(10) * 1000);
  assert.equal(await src.syncCodeFrequency(), false, 'con la respuesta ya llegada, no se vuelve a preguntar hasta los 15 minutos');
  assert.equal(asked(), 3);
  src.lastPoll.codeFreq = Date.now() - 16 * 60000;
  assert.equal(await src.syncCodeFrequency(), true);
  assert.equal(asked(), 4);
  assert.equal(src.data.codeFreq.weeks.length, 3, 'el 304 deja las mismas semanas');
  assert.ok(inm.at(-1), 'la última consulta llevó el ETag (y la respuesta fue un 304)');
  assert.ok(!inm[0], 'la primera no tenía ETag');
  const urls = gh.urls.filter((u) => u.endsWith('/stats/code_frequency'));
  assert.equal(urls.length, 4);
  // 204: el repo está vacío; 422 (más de 10 000 commits) o 404: sin la línea y sin error
  for (const r of [{ status: 204, body: null }, { status: 422, body: { message: 'too many' } }, { status: 404, body: { message: 'Not Found' } }]) {
    const other = fakeGitHub();
    other.push('main', 'a1');
    other.override = (path) => (path === '/repos/o/r/stats/code_frequency' ? r : null);
    const c = connect(other, 'tok');
    await c.src.cycle();
    await c.src.syncCodeFrequency();
    assert.equal(c.errors.length, 0);
    assert.equal((c.src.data.codeFreq?.weeks || []).length, 0, `con ${r.status} no hay semanas`);
    assert.notEqual(c.src.data.codeFreq?.state, 'pending');
  }
});

test('quién hizo commits en toda la historia (ítem 313): el 202 mientras se calcula, las personas por total y sin guardar la respuesta entera', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  let res = { status: 202, body: {} };
  gh.override = (path) => (path === '/repos/o/r/stats/contributors' ? res : null);
  const { src, GB } = connect(gh);
  await src.cycle();
  assert.equal(await src.syncHistory(), true);
  const now = Date.UTC(2026, 11, 20);
  const view = () => plain(GB.health.compute(src.data, [], now).history);
  assert.deepEqual(view(), { pending: true });
  assert.equal(await src.syncHistory(), false, 'antes del minuto no se repite');
  const week = (ago, c) => ({ w: now / 1000 - ago * 7 * 86400, a: 1, d: 1, c });
  const who = (login, weeks, type = 'User') => ({ author: login && { login, type }, total: 999, weeks });
  res = { status: 200, headers: { etag: '"h1"' }, body: [who('fuga', [week(200, 5), week(190, 0), week(180, 5)]), who('dependabot[bot]', [week(3, 50)], 'Bot'), who('ana', [week(2, 1), week(100, 40)]), who(null, [week(14, 2)]), who('nadie', [week(5, 0)]), who('mal', 'x'), null] };
  src.lastPoll.history = Date.now() - 61000;
  assert.equal(await src.syncHistory(), true);
  const v = view();
  assert.deepEqual([v.total, v.active], [3, 1], 'sin el bot ni quien no tiene commits');
  assert.equal(v.half, 1, 'ana sola pasa la mitad (ítem 359)');
  assert.deepEqual(v.rows.map((r) => [r.login, r.total, r.first, r.url]), [
    ['ana', 41, now - 697 * 864e5, 'https://github.com/o/r/commits?author=ana'],
    ['fuga', 10, now - 1397 * 864e5, 'https://github.com/o/r/commits?author=fuga'],
    ['', 2, now - 95 * 864e5, null],
  ]);
  assert.ok(v.rows.every((r) => r.last <= now && r.bars.length === 40));
  assert.equal(v.rows[0].bars[20], 100, 'el tramo más alto de todos');
  assert.equal(v.rows[1].bars[0], 13, 'en la misma escala que los demás');
  assert.equal(v.rows[0].bars[39], 8, 'un solo commit ya se ve');
  assert.equal(src.etags.has('stats-contributors'), false);
  // un 202 después de tenerlas no las borra; un ritmo parejo sale parejo; una fecha futura o un repo de una semana no rompen nada
  const only = (weeks) => ((src.data.history = { state: 'ok', weeks: [{ login: 'ana', total: 1, weeks }] }), view().rows[0]);
  res = { status: 202, body: {} };
  src.lastPoll.history = 0;
  await src.syncHistory();
  assert.equal(view().rows.length, 3);
  for (const n of [50, 60, 100, 171]) assert.deepEqual([...new Set(only(Array.from({ length: n }, (_, i) => [now - (n - i) * 7 * 864e5, 10])).bars.slice(0, -1))], [100], `${n} semanas`);
  assert.deepEqual(only([[now - 864e5, 1]]).bars, [100]);
  const later = only([[now + 9e10, 1]]);
  assert.ok(later.first <= later.last && later.last <= now);
  src.host = 'gitlab';
  src.lastPoll.history = 0;
  assert.equal(await src.syncHistory(), false);
});

test('los commits por día del último año (ítem 310): una consulta, con el 202 mientras se calcula, y solo en GitHub', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  let res = { status: 202, body: {} };
  gh.override = (path) => (path === '/repos/o/r/stats/commit_activity' ? res : null);
  const { src } = connect(gh);
  await src.cycle();
  assert.equal(await src.syncCommitYear(), true);
  assert.equal(src.data.commitYear.state, 'pending');
  assert.equal(await src.syncCommitYear(), false, 'antes del minuto no se repite');
  src.lastPoll.commitYear = Date.now() - 61000;
  res = { status: 200, body: [{ week: 1767484800, total: 3, days: [0, 1, 2, 0, 0, 0, 0] }, { week: 1766880000, total: 1, days: [1, 0, 0, null, 0, 0, -4] }, { week: 'x', days: [] }] };
  assert.equal(await src.syncCommitYear(), true);
  assert.deepEqual([...src.data.commitYear.weeks].map((w) => [w.time, [...w.days]]), [[1766880000000, [1, 0, 0, 0, 0, 0, 0]], [1767484800000, [0, 1, 2, 0, 0, 0, 0]]]);
  src.host = 'gitlab';
  src.lastPoll.commitYear = 0;
  assert.equal(await src.syncCommitYear(), false);
});

test('las líneas por semana que cortó la cuota se piden otra vez sin esperar los 15 minutos (iteración 431)', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  let cut = true;
  gh.override = (path) => (path !== '/repos/o/r/stats/code_frequency' ? null : cut ? { status: 403, body: { message: 'API rate limit exceeded' }, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 60) } } : { status: 200, body: [[1767225600, 5, -2]] });
  const { src } = connect(gh);
  await src.cycle();
  await assert.rejects(src.syncCodeFrequency(), (e) => e.kind === 'rate');
  cut = false;
  if (src.rate) src.rate.reset = 0; // la hora se renovó
  assert.equal(await src.syncCodeFrequency(), true);
  assert.equal(src.data.codeFreq.weeks.length, 1);
});

/* Tiempo de entrega desde el primer commit: una consulta de /pulls/:n/commits por PR, solo al pedirla. */

test('primer commit de cada PR fusionado: una consulta por PR, una sola vez, y un PR que falla no corta a los demás', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  gh.prCommits = new Map([
    [3, '2026-01-01T00:00:00Z'],
    [4, '2026-01-02T00:00:00Z'],
  ]);
  const { src, errors } = connect(gh, 'tok');
  await src.cycle();
  const asked = () => gh.calls.filter((c) => /\/pulls\/\d+\/commits/.test(c));
  assert.equal(asked().length, 0, 'sin abrir el panel no se consulta');
  assert.equal(await src.syncFirstCommits([3, 4, 5, 3]), true);
  assert.equal(errors.length, 0);
  assert.equal(asked().length, 3, 'una por PR, sin repetir el 3');
  assert.ok(asked().every((c) => c.includes('per_page=1')));
  assert.equal(src.data.firstCommits.get(3), Date.parse('2026-01-01T00:00:00Z'));
  assert.equal(src.data.firstCommits.get(5), null, 'el que dio 404 queda sin dato');
  assert.equal(await src.syncFirstCommits([3, 4, 5]), false);
  assert.equal(asked().length, 3, 'lo ya sabido no se vuelve a pedir');
});

test('primer commit de cada PR: sin token pide menos, para no gastar los 60 por hora', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  gh.prCommits = new Map();
  const { src } = connect(gh);
  await src.cycle();
  await src.syncFirstCommits(Array.from({ length: 15 }, (_, i) => i + 1));
  assert.equal(gh.calls.filter((c) => /\/pulls\/\d+\/commits/.test(c)).length, 8);
});

/* Tiempo de ciclo por etapas (ítem 223): las revisiones de los PRs que el feed no trajo, con /pulls/:n/reviews, solo al pedirlas. */

test('revisiones de los PRs que el feed no trajo: una consulta por PR y una sola vez, con su hora y su tipo, y un PR que falla no corta a los demás', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const at = (d) => `2026-01-0${d}T12:00:00Z`;
  gh.prReviews = new Map([
    [3, [
      { state: 'COMMENTED', submitted_at: at(1) },
      { state: 'CHANGES_REQUESTED', submitted_at: at(2) },
      { state: 'DISMISSED', submitted_at: at(3) }, // una aprobación descartada sigue siendo una revisión, no una aprobación
      { state: 'APPROVED', submitted_at: at(4) },
      { state: 'PENDING' }, // sin enviar: no tiene hora y no cuenta
      { state: 'APPROVED', submitted_at: 'no es una fecha' },
    ]],
    [4, []],
  ]);
  const { src, errors } = connect(gh, 'tok');
  await src.cycle();
  await src.cycle();
  const asked = () => gh.calls.filter((c) => /\/pulls\/\d+\/reviews/.test(c));
  assert.equal(asked().length, 0, 'sin abrir el panel no se consulta');
  assert.equal(await src.syncPrReviews([3, 4, 5, 3, 0, -1, 2.5, '6']), true);
  assert.equal(errors.length, 0);
  assert.deepEqual(asked(), ['/repos/o/r/pulls/3/reviews?per_page=100', '/repos/o/r/pulls/4/reviews?per_page=100', '/repos/o/r/pulls/5/reviews?per_page=100'], 'una por PR, sin repetir el 3 ni pedir lo que no es un número de PR');
  assert.deepEqual(plain(src.data.prReviews.get(3)), [
    { kind: 'review', time: Date.parse(at(1)) },
    { kind: 'review-changes', time: Date.parse(at(2)) },
    { kind: 'review', time: Date.parse(at(3)) },
    { kind: 'review-ok', time: Date.parse(at(4)) },
  ]);
  assert.deepEqual(plain(src.data.prReviews.get(4)), [], 'sin revisiones: se sabe que no las tuvo');
  assert.equal(src.data.prReviews.get(5), null, 'el que dio 404 queda sin dato');
  assert.equal(await src.syncPrReviews([3, 4, 5]), false);
  assert.equal(asked().length, 3, 'lo ya consultado no se vuelve a pedir');
});

test('revisiones de los PRs que el feed no trajo: hasta 20 por apertura con token y 8 sin él, y dos aperturas seguidas no piden dos veces', async () => {
  for (const [token, max] of [['tok', 20], ['', 8]]) {
    const gh = fakeGitHub();
    gh.push('main', 'a1');
    gh.prReviews = new Map();
    const { src } = connect(gh, token);
    await src.cycle();
    const asked = () => gh.calls.filter((c) => /\/pulls\/\d+\/reviews/.test(c)).length;
    const nums = Array.from({ length: 25 }, (_, i) => i + 1);
    const [a, b] = await Promise.all([src.syncPrReviews(nums), src.syncPrReviews(nums)]);
    assert.deepEqual([a, b], [true, false], 'la segunda espera a la primera');
    assert.equal(asked(), max, `con token «${token}»`);
    await src.syncPrReviews(nums);
    assert.equal(asked(), Math.min(25, 2 * max), 'otra apertura sigue con los que faltaban');
  }
});

test('revisiones de los PRs que el feed no trajo: solo se piden las de los abiertos antes de la actividad cargada, y con ellas el PR entra en las etapas', async () => {
  const gh = fakeGitHub();
  gh.commit('a1');
  gh.branches.set('main', 'a1');
  const now = Date.now();
  const iso = (d) => new Date(now - d * 864e5).toISOString();
  const ev = (id, type, days, payload) => ({ id: String(id), type, actor: { login: 'ana' }, created_at: iso(days), payload });
  const merged = (n, opened) => ({ action: 'closed', number: n, pull_request: { number: n, title: `PR ${n}`, merged: true, created_at: iso(opened), base: { ref: 'main' }, head: { ref: `b${n}` }, user: { login: 'ana' } } });
  gh.events = [
    ev(5, 'PullRequestEvent', 1, merged(8, 2)), // el 8 se abrió hace 2 días, dentro de la actividad cargada…
    ev(4, 'PullRequestReviewEvent', 1.5, { action: 'created', number: 8, review: { state: 'approved', body: 'ok' }, pull_request: { number: 8, title: 'PR 8' } }), // …que trae su aprobación
    ev(3, 'PullRequestEvent', 2.5, merged(7, 10)), // el 7 se abrió hace 10 días: antes de lo más viejo cargado
    ev(2, 'PushEvent', 3, { ref: 'refs/heads/main', head: 'a1' }), // lo más viejo cargado: hace 3 días
  ];
  gh.prReviews = new Map([[7, [{ state: 'APPROVED', submitted_at: iso(4) }]], [8, [{ state: 'APPROVED', submitted_at: iso(1.5) }]]]);
  const { src, updates, GB } = connect(gh, 'tok');
  await src.cycle();
  const acts = updates.flatMap((u) => Array.from(u.activities || []));
  const before = plain(GB.health.compute(src.data, acts, Date.now()).cycle);
  assert.equal(before.early, 1, 'sin consultar, el 7 queda fuera de las etapas');
  assert.equal(before.open.n, 1);
  assert.equal(await src.syncPrReviews(GB.health.earlyMerges(acts, Date.now())), true);
  assert.deepEqual(gh.calls.filter((c) => /\/pulls\/\d+\/reviews/.test(c)), ['/repos/o/r/pulls/7/reviews?per_page=100'], 'solo el que el feed no trajo entero');
  const after = plain(GB.health.compute(src.data, acts, Date.now()).cycle);
  assert.equal(after.early, 0);
  assert.equal(after.fetched, 1);
  assert.equal(after.open.n, 2, 'el 7 entra en las etapas con su aprobación consultada');
  assert.ok(Math.abs(after.review.median - 0) < 1 && after.merge.n === 2);
});

test('revisiones de los PRs que el feed no trajo: GitLab y las demás fuentes hijas no piden /pulls/:n/reviews', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  gh.prReviews = new Map([[3, []]]);
  const { src } = connect(gh, 'tok');
  await src.cycle();
  for (const host of ['gitlab', 'codeberg', 'forgejo', 'bitbucket', 'bitbucketdc', 'azure', 'local']) {
    src.host = host;
    assert.equal(await src.syncPrReviews([3]), false, host);
  }
  assert.equal(gh.calls.filter((c) => /\/reviews/.test(c)).length, 0);
  src.host = 'github';
  assert.equal(await src.syncPrReviews([3]), true, 'GitHub sí');
});

/* ---------- editar un archivo (js/editor.js): leer de una rama y escribir un commit ---------- */

test('readFile: el archivo de la rama (texto UTF-8 y su sha), y uno que no existe, una carpeta, uno enorme o binario', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
  const files = {
    '/repos/o/r/contents/src/caf%C3%A9.js?ref=main': { body: { type: 'file', encoding: 'base64', size: 9, content: b64('const é = 1;\n').replace(/(.{4})/g, '$1\n'), sha: 'blob1' } },
    '/repos/o/r/contents/src?ref=main': { body: [{ type: 'file', name: 'a.js' }] },
    '/repos/o/r/contents/big.bin?ref=main': { body: { type: 'file', encoding: 'none', size: 5e6, content: '', sha: 'blob2' } },
    '/repos/o/r/contents/logo.png?ref=dev': { body: { type: 'file', encoding: 'base64', size: 4, content: Buffer.from([0x89, 0x50, 0x00, 0x47]).toString('base64'), sha: 'blob3' } },
  };
  gh.override = (path) => files[path] || null;
  const { src } = connect(gh);
  const f = await src.readFile({ path: 'src/café.js', ref: 'main' });
  assert.equal(f.text, 'const é = 1;\n', 'base64 con saltos de línea y bytes UTF-8');
  assert.equal(f.sha, 'blob1');
  assert.equal(f.binary, false);
  assert.equal((await src.readFile({ path: 'nada.txt', ref: 'main' })).missing, true, 'un 404 es un archivo que no existe todavía');
  await assert.rejects(src.readFile({ path: 'src', ref: 'main' }), (err) => err.editKind === 'dir');
  assert.equal((await src.readFile({ path: 'big.bin', ref: 'main' })).tooLarge, true);
  assert.equal((await src.readFile({ path: 'logo.png', ref: 'dev' })).binary, true);
  assert.equal(src.canEdit(), true);
  assert.equal(src.givesReviews(), true, 'el feed de eventos trae las revisiones: la salud parte el tiempo de ciclo');
});

test('writeFile: un PUT a contents con el texto en base64, la rama y el sha; sin token ni lo intenta', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  let sent = null;
  gh.override = (path, opts) => {
    if (opts.method !== 'PUT') return null;
    sent = { path, auth: opts.headers?.Authorization, body: JSON.parse(opts.body) };
    return { body: { content: { sha: 'blob-new' }, commit: { sha: 'c0ffee1234', html_url: 'https://github.com/o/r/commit/c0ffee1234' } } };
  };
  const anon = connect(gh).src;
  assert.equal(anon.canWrite(), 'editor.noToken');
  await assert.rejects(anon.writeFile({ path: 'a.txt', branch: 'main', text: 'x', message: 'm' }), (err) => err.editKind === 'noToken');
  assert.equal(sent, null, 'sin token no sale nada');

  const { src } = connect(gh, 'ghp_x');
  assert.equal(src.canWrite(), null);
  const out = await src.writeFile({ path: 'docs/ñandú.md', branch: 'feat/x', text: 'hola ñandú\n', message: 'Actualiza docs', sha: 'blob-old' });
  assert.equal(sent.path, '/repos/o/r/contents/docs/%C3%B1and%C3%BA.md');
  assert.equal(sent.auth, 'Bearer ghp_x');
  assert.deepEqual(sent.body, { message: 'Actualiza docs', content: Buffer.from('hola ñandú\n', 'utf8').toString('base64'), branch: 'feat/x', sha: 'blob-old' });
  assert.deepEqual({ ...out }, { sha: 'c0ffee1234', url: 'https://github.com/o/r/commit/c0ffee1234', blob: 'blob-new' });
  // un archivo nuevo va sin sha
  await src.writeFile({ path: 'nuevo.txt', branch: 'main', text: '', message: 'Crea nuevo.txt' });
  assert.equal('sha' in sent.body, false);
  // una ruta con «..» no sale: en la URL apuntaría a otro lugar de la API, con el token
  sent = null;
  const calls = gh.calls.length;
  await assert.rejects(src.writeFile({ path: '../../user/repos', branch: 'main', text: 'x', message: 'm' }), (err) => err.editKind === 'path');
  await assert.rejects(src.readFile({ path: 'src/../../../user', ref: 'main' }), (err) => err.editKind === 'path');
  assert.equal(sent, null);
  assert.equal(gh.calls.length, calls, 'ni una consulta');
});

test('writeFile: el motivo de cada fallo (token rechazado, sin permiso de escritura, el archivo ya cambió)', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  let reply = null;
  gh.override = (path, opts) => (opts.method === 'PUT' ? reply : null);
  const { src } = connect(gh, 'ghp_x');
  const kind = async (status, message) => {
    reply = { status, body: { message } };
    try {
      await src.writeFile({ path: 'a.txt', branch: 'main', text: 'x', message: 'm', sha: 's' });
    } catch (err) {
      return err.editKind || err.kind;
    }
    return 'ok';
  };
  assert.equal(await kind(401, 'Bad credentials'), 'auth');
  assert.equal(await kind(403, 'Resource not accessible by personal access token'), 'perm');
  assert.equal(await kind(404, 'Not Found'), 'perm', 'un token sin permiso de escritura ve un 404');
  assert.equal(await kind(409, 'a.txt does not match s'), 'conflict');
  assert.equal(await kind(422, 'Invalid request. "sha" wasn\'t supplied.'), 'conflict');
});

test('la vista de un PR: descripción y los últimos 5 comentarios, solo al pedirla (dos consultas)', async () => {
  const gh = fakeGitHub();
  gh.commit('a1');
  gh.branches.set('main', 'a1');
  const { src, errors } = connect(gh);
  await src.cycle();
  assert.deepEqual(errors, []);
  const before = gh.calls.length;
  gh.override = (path) => {
    if (path === '/repos/o/r/pulls/7') return { body: { number: 7, body: 'Arregla el login', comments: 7 } };
    if (path === '/repos/o/r/issues/7/comments?per_page=100&page=1') {
      const user = { login: 'ana', avatar_url: 'https://avatars.example/ana' };
      return { body: Array.from({ length: 7 }, (_, i) => ({ user, body: `c${i + 1}`, created_at: '2026-10-01T00:00:00Z' })) };
    }
    return null;
  };
  const d = await src.prDetail(7);
  assert.deepEqual(gh.calls.slice(before), ['/repos/o/r/pulls/7', '/repos/o/r/issues/7/comments?per_page=100&page=1']);
  assert.equal(d.body, 'Arregla el login');
  assert.equal(d.total, 7);
  assert.deepEqual(Array.from(d.comments, (c) => c.body), ['c3', 'c4', 'c5', 'c6', 'c7']);
  assert.equal(d.comments[0].user.login, 'ana');
  gh.override = (path) => (path === '/repos/o/r/pulls/8' ? { body: { number: 8, body: null, comments: 0 } } : null);
  const n = gh.calls.length;
  const empty = await src.prDetail(8);
  assert.deepEqual(gh.calls.slice(n), ['/repos/o/r/pulls/8'], 'sin comentarios no hay segunda consulta');
  assert.deepEqual([empty.body, empty.comments.length], ['', 0]);
});

test('el tamaño de un PR (ítem 254): GraphQL lo trae en la misma consulta de PRs, REST con la vista del PR, y un dato roto no se muestra', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  fakeGraphQL(gh, { main: 'SUCCESS', pr: 'SUCCESS', prNode: { additions: 120, deletions: 8, changedFiles: 4 } });
  const asked = [];
  const fetch = gh.fetch;
  gh.fetch = (url, opts = {}) => {
    if (url.endsWith('/graphql')) asked.push(JSON.parse(opts.body).query);
    return fetch(url, opts);
  };
  const { src } = connect(gh, 'tok');
  await src.cycle();
  assert.equal(src.mode, 'graphql');
  assert.ok(asked.some((q) => /pullRequests\(states: OPEN[\s\S]*additions deletions changedFiles/.test(q)), 'lo pide en la consulta de PRs de siempre, sin otra');
  assert.deepEqual(plain(src.data.pulls.get(7).size), { add: 120, del: 8, files: 4 });
  // por REST, la vista del PR lo da (la misma consulta de su descripción)
  const r = fakeGitHub();
  r.push('main', 'a1');
  const rest = connect(r).src;
  await rest.cycle();
  r.override = (path) => (path === '/repos/o/r/pulls/9' ? { body: { number: 9, body: 'x', comments: 0, additions: 3, deletions: 0, changed_files: 1 } } : null);
  assert.deepEqual(plain((await rest.prDetail(9)).size), { add: 3, del: 0, files: 1 });
  // un dato que no es un entero de 0 en adelante (otra forja, una respuesta rota) no se muestra
  for (const bad of [{ additions: '3', deletions: 0, changed_files: 1 }, { additions: -1, deletions: 0, changed_files: 1 }, { additions: 1.5, deletions: 0, changed_files: 1 }, {}]) {
    r.override = (path) => (path === '/repos/o/r/pulls/9' ? { body: { number: 9, body: 'x', comments: 0, ...bad } } : null);
    assert.equal((await rest.prDetail(9)).size, null, JSON.stringify(bad));
  }
});

test('mapPull: un repo renombrado sigue marcando sus PRs de la misma repo (compara con la base que da GitHub)', () => {
  const gh = fakeGitHub();
  const { src } = connect(gh); // escrito como o/r, pero GitHub lo conoce ya como nuevo/nombre
  const pr = (head, base) => ({
    number: 1, title: 't', head: { ref: 'feat', repo: head }, base: { ref: 'main', repo: base },
    user: { login: 'ana' }, html_url: 'https://github.com/nuevo/nombre/pull/1', created_at: '2026-10-01T00:00:00Z',
  });
  const nueva = { full_name: 'Nuevo/Nombre' };
  assert.equal(src.mapPull(pr(nueva, nueva)).sameRepo, true, 'rama del propio repo renombrado');
  assert.equal(src.mapPull(pr({ full_name: 'ana/nombre' }, nueva)).sameRepo, false, 'un fork sigue siendo de afuera');
  assert.equal(src.mapPull(pr({ full_name: 'o/r' }, undefined)).sameRepo, true, 'sin base.repo se cae al nombre escrito');
});

test('otras cuentas: tokenFor da a cada dueño su token, y a cualquier otro el principal', () => {
  const GB = load(fakeGitHub());
  const S = GB.GitHubSource;
  const accounts = S.unpackAccounts(S.packAccounts([
    { owner: '@Acme-Corp', token: ' tok-b ' },
    { owner: 'beta', token: 'tok-c' },
    { owner: 'Gamma', token: 'tok-d' },
  ]));
  assert.deepEqual(JSON.parse(JSON.stringify(accounts)), [
    { owner: 'Acme-Corp', token: 'tok-b' },
    { owner: 'beta', token: 'tok-c' },
    { owner: 'Gamma', token: 'tok-d' },
  ]);
  assert.equal(S.tokenFor('acme-corp', 'tok-a', accounts), 'tok-b', 'el dueño no distingue mayúsculas');
  assert.equal(S.tokenFor('BETA', 'tok-a', accounts), 'tok-c');
  assert.equal(S.tokenFor('gamma', 'tok-a', accounts), 'tok-d');
  assert.equal(S.tokenFor('o', 'tok-a', accounts), 'tok-a', 'un tercero usa el principal');
  assert.equal(S.tokenFor('o', '', accounts), '', 'sin principal, un tercero va sin token (nunca con el de otra cuenta)');
  assert.equal(S.tokenFor('', 'tok-a', accounts), 'tok-a', 'sin dueño, el principal');
  assert.equal(S.tokenFor('acme-corp', 'tok-a', []), 'tok-a');
  // sin dueño, sin token o con un dueño que no vale, esa cuenta no está; las demás sí
  for (const [o, t] of [['', 'x'], ['acme', ''], ['../x', 'x'], ['a b', 'x'], ['acme', '   ']]) {
    assert.equal(S.packAccounts([{ owner: o, token: t }]), '', `${o}|${t}`);
    assert.deepEqual(JSON.parse(JSON.stringify(S.unpackAccounts(S.packAccounts([{ owner: o, token: t }, { owner: 'ok', token: 'y' }])))), [{ owner: 'ok', token: 'y' }], `${o}|${t} entre otras`);
  }
  for (const bad of ['', 'basura', '{"owner":"a"}', '{"owner":"a/b","token":"x"}', '[{"owner":"a","token":7}]', '7', 'null', '[null,"x"]']) assert.deepEqual([...S.unpackAccounts(bad)], [], bad);
});

test('otras cuentas: la segunda cuenta guardada pasa a ser la primera de la lista, y una sola se guarda como antes', () => {
  const GB = load(fakeGitHub());
  const S = GB.GitHubSource;
  // lo que guardaba la segunda cuenta de antes: un objeto con su dueño y su token
  const legacy = JSON.stringify({ owner: 'Acme', token: 'tok-b' });
  assert.deepEqual(JSON.parse(JSON.stringify(S.unpackAccounts(legacy))), [{ owner: 'Acme', token: 'tok-b' }]);
  assert.equal(S.tokenFor('acme', 'tok-a', S.unpackAccounts(legacy)), 'tok-b');
  // una sola cuenta se guarda igual que antes: volver a una versión anterior no la pierde
  assert.equal(S.packAccounts(S.unpackAccounts(legacy)), legacy);
  // con más, la lista; la de antes sigue primera
  const more = S.packAccounts([...S.unpackAccounts(legacy), { owner: 'beta', token: 'tok-c' }]);
  assert.deepEqual(JSON.parse(more), [{ owner: 'Acme', token: 'tok-b' }, { owner: 'beta', token: 'tok-c' }]);
});

test('otras cuentas: hasta cinco, y un dueño repetido se queda con su primer token', () => {
  const GB = load(fakeGitHub());
  const S = GB.GitHubSource;
  assert.equal(S.MAX_ACCOUNTS, 5);
  const seven = Array.from({ length: 7 }, (_, i) => ({ owner: `o${i}`, token: `t${i}` }));
  const kept = S.unpackAccounts(S.packAccounts(seven));
  assert.deepEqual([...kept.map((a) => a.owner)], ['o0', 'o1', 'o2', 'o3', 'o4']);
  assert.equal(S.tokenFor('o5', 'tok-a', kept), 'tok-a', 'la sexta no entra: su dueño va con el principal');
  assert.equal(S.unpackAccounts(JSON.stringify(seven)).length, 5, 'lo guardado de más tampoco entra');
  const dup = S.unpackAccounts(S.packAccounts([{ owner: 'Acme', token: 't1' }, { owner: 'acme', token: 't2' }, { owner: 'b', token: 't3' }]));
  assert.deepEqual(JSON.parse(JSON.stringify(dup)), [{ owner: 'Acme', token: 't1' }, { owner: 'b', token: 't3' }]);
  assert.equal(S.tokenFor('ACME', 'tok-a', dup), 't1');
});

test('otras cuentas: con tres dueños, cada repo manda solo su token a la API, y uno de un tercero el principal', async () => {
  const S = load(fakeGitHub()).GitHubSource;
  const accounts = S.unpackAccounts(S.packAccounts([{ owner: 'o', token: 'tok-b' }, { owner: 'p', token: 'tok-c' }, { owner: 'q', token: 'tok-d' }]));
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const sent = [];
  const fetch = gh.fetch;
  gh.fetch = (url, opts = {}) => (sent.push([url, opts.headers?.Authorization]), fetch(url, opts));
  const GB2 = load(gh);
  const run = async (owner) => {
    const src = new GB2.GitHubSource({ owner, name: 'r', token: GB2.GitHubSource.tokenFor(owner, 'tok-a', accounts) });
    src.running = true;
    await src.loop();
    clearTimeout(src.timer);
  };
  for (const owner of ['o', 'p', 'q', 'x']) await run(owner);
  const of = (owner) => sent.filter(([u]) => u.includes(`/repos/${owner}/`));
  for (const [owner, tok] of [['o', 'tok-b'], ['p', 'tok-c'], ['q', 'tok-d'], ['x', 'tok-a']]) {
    assert.ok(of(owner).length, `se consultó ${owner}`);
    assert.ok(of(owner).every(([, a]) => a === `Bearer ${tok}`), `${owner} va solo con ${tok}: ${JSON.stringify(of(owner))}`);
  }
  assert.ok(sent.every(([u]) => u.startsWith('https://api.github.com/')), 'ninguno sale a otro host');
});

/* «Cargar más» de la ficha de una rama: otra tanda de su historia (tantos commits como el tope), desde donde se cortó,
   con una sola consulta y ninguna para las demás ramas. */

/** Un repo con main de `n` commits (m1…mn) y una rama feat de 3 que sale de su cabeza; la fuente, con tope `depth`. */
function longRepo(n, depth, token = '') {
  const gh = fakeGitHub();
  for (let i = 1; i <= n; i++) gh.commit('m' + i, i > 1 ? 'm' + (i - 1) : null);
  gh.branches.set('main', 'm' + n);
  gh.commit('f1', 'm' + n);
  gh.commit('f2', 'f1');
  gh.commit('f3', 'f2');
  gh.branches.set('feat', 'f3');
  const GB = load(gh);
  const src = new GB.GitHubSource({ owner: 'o', name: 'r', token, depth });
  const updates = [];
  src.on('update', (u) => updates.push(u));
  src.running = true;
  src.cycle = async () => {
    await src.loop();
    clearTimeout(src.timer);
  };
  return { gh, src, updates, GB };
}

test('cargar más (REST): una consulta desde donde se cortó main, tantos commits como el tope, y nada para feat', async () => {
  const { gh, src, updates, GB } = longRepo(40, 10);
  await src.cycle();
  const { commits } = src.data;
  assert.equal(GB.U.historyCut(commits, gh.branches.get('main')), 'm30', 'main cargada hasta m31');
  gh.calls.length = 0;
  updates.length = 0;
  assert.equal(await src.loadMore('main'), 10);
  assert.deepEqual(gh.calls, ['/repos/o/r/commits?sha=m30&per_page=10'], 'una sola consulta, la de main desde su corte');
  for (let i = 21; i <= 30; i++) assert.ok(commits.has('m' + i), 'm' + i + ' cargado');
  assert.equal(commits.has('m20'), false, 'ni uno más que el tope');
  assert.equal(GB.U.historyCut(commits, 'm40'), 'm20');
  assert.equal(updates.length, 1, 'avisa para que el grafo los dibuje');
  assert.equal(updates[0].calm, true, 'sin efectos de llegada: no es actividad nueva');
  assert.equal(updates[0].activities.length, 0);
  // el ciclo siguiente no los vuelve a borrar al recortar
  await src.cycle();
  for (let i = 21; i <= 30; i++) assert.ok(commits.has('m' + i), 'm' + i + ' sigue tras el ciclo');
  // y aunque lleguen muchos commits nuevos y haya que recortar, lo traído (lo más viejo) no es lo que se va
  let head = 'm40';
  for (let i = 1; i <= 900; i++) {
    const sha = 'n' + i;
    commits.set(sha, { sha, parents: [head], message: 'n', author: { name: 'ana' }, date: Date.UTC(2027, 0, 1) + i * 1000, url: '' });
    head = sha;
  }
  src.data.branches.get('main').sha = head;
  src.gc();
  assert.ok(commits.size < 900 + 30 + 3, 'gc recortó');
  for (let i = 21; i <= 30; i++) assert.ok(commits.has('m' + i), 'm' + i + ' sigue tras recortar');
});

test('cargar más (GraphQL): una consulta de la historia de esa rama desde su corte, con el tope del repo', async () => {
  const { gh, src } = longRepo(40, 10);
  await src.cycle();
  src.mode = 'graphql';
  src.token = 'tok';
  const sent = [];
  const vars = [];
  gh.override = (path, opts) => {
    if (path !== '/graphql') return null;
    const { query, variables } = JSON.parse(opts.body);
    sent.push(query);
    vars.push(variables);
    const m = query.match(/h0: object\(oid: \$o0\) \{ \.\.\. on Commit \{ history\(first: (\d+)\)/);
    const nodes = [];
    for (let i = Number(variables.o0.slice(1)), k = 0; i >= 1 && k < Number(m[1]); i--, k++) {
      nodes.push({ oid: 'm' + i, url: 'u', committedDate: '2026-01-01T00:00:00Z', messageHeadline: 'c', author: null, parents: { nodes: i > 1 ? [{ oid: 'm' + (i - 1) }] : [] } });
    }
    return { body: { data: { rateLimit: { cost: 1, remaining: 4000, limit: 5000, resetAt: '2030-01-01T00:00:00Z' }, repository: { h0: { history: { nodes } } } } } };
  };
  gh.calls.length = 0;
  assert.equal(await src.loadMore('feat'), 10, 'la ficha de feat trae lo que sigue de su historia (que baja por main)');
  assert.equal(sent.length, 1);
  assert.match(sent[0], /^query\(\$owner: String!, \$name: String!, \$o0: GitObjectID!\)/);
  assert.equal(vars[0].o0, 'm30');
  assert.match(sent[0], /history\(first: 10\)/);
  assert.equal(/h1:/.test(sent[0]), false, 'solo esa rama');
  assert.deepEqual(gh.calls, ['/graphql']);
  assert.ok(src.data.commits.has('m21') && !src.data.commits.has('m20'));
});

test('historia (GraphQL): un sha que inventó la API viaja como dato y no puede cambiar la consulta', async () => {
  const { gh, src } = longRepo(5, 10);
  await src.cycle();
  src.token = 'tok';
  const raro = 'x") { __typename } } otra: repository(owner: "acme", name: "privado") { a: object(oid: "y';
  const sent = [];
  gh.override = (path, opts) => {
    if (path !== '/graphql') return null;
    sent.push(JSON.parse(opts.body));
    return { body: { data: { repository: { h0: { history: { nodes: [] } }, h1: null } } } };
  };
  await src.historyQuery([{ head: 'a', from: raro, n: 5 }, { head: 'b', from: 'b'.repeat(40), n: 5 }], new Set());
  assert.equal(sent.length, 1);
  assert.ok(!sent[0].query.includes('privado') && !sent[0].query.includes('__typename'), 'el texto de la consulta no lo lleva');
  assert.deepEqual([sent[0].variables.o0, sent[0].variables.o1, sent[0].variables.owner], [raro, 'b'.repeat(40), 'o']);
  assert.match(sent[0].query, /h1: object\(oid: \$o1\)/);
});

test('historia (GraphQL): al partir una consulta pesada, cada mitad lleva sus propios sha', async () => {
  const { gh, src } = longRepo(5, 10);
  await src.cycle();
  src.token = 'tok';
  const got = [];
  gh.override = (path, opts) => {
    if (path !== '/graphql') return null;
    const { query, variables } = JSON.parse(opts.body);
    const pide = [...query.matchAll(/h(\d+): object\(oid: \$o(\d+)\)/g)];
    if (pide.length > 10) return { status: 502, body: {} };
    assert.deepEqual(pide.map((m) => m[1]), pide.map((m) => m[2]));
    assert.equal(Object.keys(variables).filter((k) => /^o\d+$/.test(k)).length, pide.length, 'ni una variable de más');
    got.push(...pide.map((m) => variables[`o${m[2]}`]));
    return { body: { data: { repository: Object.fromEntries(pide.map((m) => [`h${m[1]}`, null])) } } };
  };
  const jobs = Array.from({ length: 40 }, (_, i) => ({ head: 'x', from: `sha${i}`, n: 5 }));
  await src.historyQuery(jobs, new Set());
  assert.deepEqual(got, jobs.map((j) => j.from));
});

test('cargar más: sin corte no consulta nada, y un corte que GitHub no devuelve es un error, no «no hay más»', async () => {
  const { gh, src } = longRepo(5, 10);
  await src.cycle();
  gh.calls.length = 0;
  assert.equal(await src.loadMore('main'), 0, 'main llega a su raíz');
  assert.equal(await src.loadMore('no-existe'), 0);
  assert.deepEqual(gh.calls, []);
  const big = longRepo(30, 10);
  await big.src.cycle();
  big.gh.override = (path) => (path.startsWith('/repos/o/r/commits?') ? { status: 404, body: { message: 'No commit found' } } : null);
  await assert.rejects(() => big.src.loadMore('main'));
});

/* OpenSSF Scorecard (ítem 218): el puntaje ya calculado de un repo público de github.com, de api.scorecard.dev, solo al
   abrir la salud y una vez por pestaña, sin el token de GitHub, sin cookies y sin referer. */

/** Una respuesta como la de api.scorecard.dev (recortada de la de ossf/scorecard del 2026-11-14), con lo raro que la
    fuente no debe dejar pasar: una comprobación sin nombre válido, una de -1 (no concluyente), un motivo con saltos de
    línea y caracteres de control, uno larguísimo y HTML en un motivo. */
const SCORECARD = {
  date: '2026-11-14T01:38:24Z',
  repo: { name: 'github.com/Org/R-Repo', commit: '34496c8af50df71ce3d78b7380c27ddf83e012b9' },
  scorecard: { version: 'v5.6.0', commit: '61e84743356275f6ffca23b1b2f2cb945e19eb96' },
  score: 8.3,
  checks: [
    { name: 'Maintained', score: 10, reason: '30 commit(s) and 18 issue activity found in the last 90 days -- score normalized to 10', details: null, documentation: { url: 'https://github.com/ossf/scorecard/blob/x/docs/checks.md#maintained', short: 'Determines if the project is "actively maintained".' } },
    { name: 'Code-Review', score: 1, reason: 'Found 3/16 approved changesets\n-- score\u0000 normalized to 1', details: null },
    { name: 'Vulnerabilities', score: 3, reason: '<img src=x onerror=alert(1)> 7 existing vulnerabilities detected', details: ['Warn: …'] },
    { name: 'Signed-Releases', score: -1, reason: 'no releases found' },
    { name: 'Branch-Protection', score: 5, reason: 'x'.repeat(500) },
    { name: '<b>malo</b>', score: 0, reason: 'un nombre que no es de Scorecard' },
    { name: 'Fuzzing', score: 'diez', reason: 'puntaje que no es un número' },
    { name: 'SAST', score: 11, reason: 'fuera de escala' },
    null,
  ],
};

/** api.scorecard.dev simulada sobre la API falsa de GitHub: `reply(url)` (o un objeto fijo) da `{ status, body }` o un
    Error (la red caída). Devuelve las consultas que recibió, con sus opciones. Va antes de `connect`. */
function withScorecard(gh, reply) {
  const asked = [];
  const github = gh.fetch;
  gh.fetch = async (url, opts = {}) => {
    if (!String(url).startsWith('https://api.scorecard.dev/')) return github(url, opts);
    asked.push({ url, opts });
    const r = typeof reply === 'function' ? reply(url) : reply;
    if (r instanceof Error) throw r;
    const status = r.status ?? 200;
    const body = typeof r.body === 'string' ? r.body : r.body == null ? '' : JSON.stringify(r.body);
    return { status, ok: status >= 200 && status < 300, headers: { get: () => null }, text: async () => body };
  };
  return asked;
}

test('Scorecard: una consulta al pedirla, con el nombre que da GitHub, sin token, cookies ni referer, y una sola vez por pestaña', async () => {
  const gh = fakeGitHub();
  gh.repo = { ...gh.repo, name: 'R-Repo', owner: { login: 'Org' }, private: false }; // Scorecard distingue mayúsculas: va el nombre de GitHub, no el escrito
  gh.push('main', 'a1');
  const asked = withScorecard(gh, { body: SCORECARD });
  const { src, errors } = connect(gh, 'tok');
  await src.cycle();
  assert.equal(asked.length, 0, 'sin abrir el panel no se consulta');
  const [a, b] = await Promise.all([src.syncScorecard(), src.syncScorecard()]);
  assert.deepEqual([a, b], [true, false], 'dos aperturas seguidas: una sola consulta en vuelo');
  assert.equal(errors.length, 0);
  assert.equal(asked.length, 1);
  assert.equal(asked[0].url, 'https://api.scorecard.dev/projects/github.com/Org/R-Repo');
  assert.equal(asked[0].opts.headers?.Authorization, undefined, 'el token de GitHub no sale a otro servicio');
  assert.deepEqual(Object.keys(asked[0].opts.headers || {}), ['Accept']);
  assert.equal(asked[0].opts.credentials, 'omit', 'sin cookies');
  assert.equal(asked[0].opts.referrerPolicy, 'no-referrer', 'sin la URL de la página, que lleva ?repo=');
  assert.equal(asked[0].opts.method, undefined, 'un GET');
  const sc = plain(src.data.scorecard);
  assert.equal(sc.state, 'ok');
  assert.equal(sc.score, 8.3);
  assert.equal(sc.date, Date.parse('2026-11-14T01:38:24Z'));
  assert.deepEqual(sc.checks.map((c) => [c.name, c.score]), [['Maintained', 10], ['Code-Review', 1], ['Vulnerabilities', 3], ['Signed-Releases', -1], ['Branch-Protection', 5]], 'sin el nombre que no es de Scorecard ni los puntajes fuera de escala');
  assert.equal(sc.checks[1].reason, 'Found 3/16 approved changesets -- score normalized to 1', 'el motivo en una línea, sin caracteres de control');
  assert.equal(sc.checks[2].reason, '<img src=x onerror=alert(1)> 7 existing vulnerabilities detected', 'el motivo queda como texto: lo escapa quien lo muestra');
  assert.ok(sc.checks[4].reason.length <= 200 && sc.checks[4].reason.endsWith('…'), 'un motivo larguísimo se corta');
  assert.equal(await src.syncScorecard(), false, 'con la respuesta ya llegada, no se vuelve a preguntar');
  assert.equal(asked.length, 1);
  assert.ok(!gh.calls.some((c) => c.includes('scorecard')), 'nada de esto pasa por la API de GitHub ni gasta su cuota');
});

test('Scorecard: sin análisis (404) lo dice; un fallo lo dice y se reintenta al pedirlo otra vez; un repo privado o de GitHub Enterprise no se consulta', async () => {
  const run = async (reply, { token = '', apiUrl = '', priv = false } = {}) => {
    const gh = fakeGitHub();
    if (apiUrl) gh.base = apiUrl;
    gh.repo = { ...gh.repo, private: priv };
    gh.push('main', 'a1');
    const asked = withScorecard(gh, reply);
    const c = connect(gh, token, apiUrl);
    await c.src.cycle();
    return { ...c, asked, ran: await c.src.syncScorecard() };
  };
  const none = await run({ status: 404, body: '' });
  assert.equal(none.ran, true);
  assert.deepEqual(plain(none.src.data.scorecard), { state: 'none' });
  assert.equal(await none.src.syncScorecard(), false, 'sin análisis: tampoco se vuelve a preguntar en la misma pestaña');
  assert.equal(none.errors.length, 0, 'un repo sin análisis no es un error del grafo');

  for (const [what, reply] of [['un 500', { status: 500, body: '' }], ['la red caída', new TypeError('Failed to fetch')], ['un JSON roto', { body: '{"score": 8.3' }], ['un JSON sin puntaje', { body: { date: '2026-11-14T01:38:24Z', checks: [] } }], ['un puntaje fuera de escala', { body: { ...SCORECARD, score: 42 } }]]) {
    const bad = await run(reply);
    assert.equal(bad.ran, true, what);
    assert.equal(bad.src.data.scorecard?.state, 'error', what);
    assert.equal(bad.errors.length, 0, `${what}: el grafo sigue como si nada`);
    assert.equal(bad.src.status?.state !== 'error', true, `${what}: el estado de la fuente no pasa a error`);
  }
  let first = true;
  const retry = await run(() => (first ? ((first = false), new TypeError('Failed to fetch')) : { body: SCORECARD }));
  assert.equal(retry.src.data.scorecard.state, 'error');
  assert.equal(await retry.src.syncScorecard(), true, 'tras un fallo, la próxima apertura vuelve a preguntar');
  assert.equal(retry.src.data.scorecard.state, 'ok');
  assert.equal(retry.asked.length, 2);

  const priv = await run({ body: SCORECARD }, { token: 'tok', priv: true });
  assert.equal(priv.ran, false);
  assert.equal(priv.asked.length, 0, 'el nombre de un repo privado no sale a un tercero');
  assert.equal(priv.src.data.scorecard, undefined, 'y la salud no muestra la sección');
  const ghe = await run({ body: SCORECARD }, { apiUrl: GHE });
  assert.equal(ghe.ran, false);
  assert.equal(ghe.asked.length, 0, 'Scorecard solo analiza github.com');
  const early = fakeGitHub();
  early.push('main', 'a1');
  const askedEarly = withScorecard(early, { body: SCORECARD });
  const before = connect(early);
  assert.equal(await before.src.syncScorecard(), false, 'antes de cargar el repo no se sabe si es público: no se pregunta');
  assert.equal(askedEarly.length, 0);
});

test('Scorecard: scorecardOf lee la respuesta y descarta lo que no es de Scorecard', () => {
  const { GitHubSource } = load(fakeGitHub());
  assert.equal(GitHubSource.scorecardOf(null), null);
  assert.equal(GitHubSource.scorecardOf([]), null);
  assert.equal(GitHubSource.scorecardOf({ score: -1, checks: [] }), null, 'un puntaje de -1 no es un análisis');
  assert.deepEqual(plain(GitHubSource.scorecardOf({ score: 0, date: 'ayer', checks: 'muchas' })), { state: 'ok', score: 0, date: null, checks: [] }, 'sin fecha válida ni lista, el puntaje igual');
  const many = { score: 5, date: '2026-11-14T01:38:24Z', checks: Array.from({ length: 60 }, (_, i) => ({ name: `Check-${i}`, score: i % 11, reason: 'r' })) };
  assert.equal(GitHubSource.scorecardOf(many).checks.length, 40, 'a lo sumo 40 comprobaciones (Scorecard da 18)');
});

/* La firma de cada commit (ítem 230): GraphQL la pide en la misma consulta de la historia y el REST la trae en la misma
   lista de commits; la salud cuenta los de la rama por defecto de las últimas 4 semanas sin firma verificada. */

test('la firma de cada commit (GraphQL): verificada, sin firma o firmada sin verificar con su motivo, y la salud cuenta los de la rama por defecto', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  fakeGraphQL(gh, { main: 'SUCCESS', pr: null });
  const now = Date.now();
  const iso = (d) => new Date(now - d * 864e5).toISOString();
  const chain = [
    { oid: 'a1', committedDate: iso(1), messageHeadline: 'firmado', parents: { nodes: [{ oid: 'a2' }] }, signature: { isValid: true, state: 'VALID' } },
    { oid: 'a2', committedDate: iso(2), messageHeadline: 'sin firma', parents: { nodes: [{ oid: 'a3' }] }, signature: null },
    { oid: 'a3', committedDate: iso(3), messageHeadline: 'llave vencida', parents: { nodes: [{ oid: 'a4' }] }, signature: { isValid: false, state: 'EXPIRED_KEY' } },
    { oid: 'a4', committedDate: iso(4), messageHeadline: 'estado raro', parents: { nodes: [{ oid: 'a5' }] }, signature: { isValid: false, state: '<b>x</b>' } },
    { oid: 'a5', committedDate: iso(40), messageHeadline: 'viejo sin firma', parents: { nodes: [] }, signature: null },
  ].map((c) => ({ url: 'u', author: null, ...c }));
  const sent = [];
  const fetch = gh.fetch;
  gh.fetch = (url, opts = {}) => {
    if (!url.endsWith('/graphql')) return fetch(url, opts);
    const { query, variables } = JSON.parse(opts.body);
    sent.push(query);
    if (!query.includes('history(')) return fetch(url, opts);
    const repository = {};
    for (const m of query.matchAll(/(h\d+): object\(oid: \$(o\d+)\)/g)) repository[m[1]] = { history: { nodes: chain.slice(chain.findIndex((c) => c.oid === variables[m[2]])) } };
    const body = JSON.stringify({ data: { rateLimit: { cost: 1, remaining: 4000, limit: 5000, resetAt: '2030-01-01T00:00:00Z' }, repository } });
    return Promise.resolve({ status: 200, ok: true, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) });
  };
  const { src, GB } = connect(gh, 'tok');
  await src.cycle();
  assert.equal(src.mode, 'graphql');
  assert.ok(sent.some((q) => q.includes('history(') && q.includes('signature { isValid state }')), 'la historia pide la firma, sin otra consulta');
  const sig = (sha) => plain(src.data.commits.get(sha).sig);
  assert.deepEqual(sig('a1'), { ok: true });
  assert.deepEqual(sig('a2'), { ok: false, state: 'UNSIGNED' });
  assert.deepEqual(sig('a3'), { ok: false, state: 'EXPIRED_KEY' });
  assert.deepEqual(sig('a4'), { ok: false, state: 'BXB' }, 'el motivo llega solo con letras y _: nada que se pueda leer como HTML');
  const h = plain(GB.health.compute(src.data, [], now).signed);
  assert.deepEqual(
    { branch: h.branch, total: h.total, unverified: h.unverified, unsigned: h.unsigned, invalid: h.invalid, rows: h.rows.map((r) => [r.sha, r.message, r.state]) },
    { branch: 'main', total: 4, unverified: 3, unsigned: 1, invalid: 2, rows: [['a2', 'sin firma', 'UNSIGNED'], ['a3', 'llave vencida', 'EXPIRED_KEY'], ['a4', 'estado raro', 'BXB']] },
    'el de hace 40 días no entra; el más reciente primero',
  );
});

test('la firma de cada commit (REST, también sin token): la lista de commits ya trae verification, sin consultas nuevas', async () => {
  const gh = fakeGitHub();
  gh.commit('r1');
  gh.commit('r2', 'r1');
  gh.commit('r3', 'r2');
  gh.push('main', 'r4', 'r3');
  gh.commits.get('r2').commit.verification = { verified: true, reason: 'valid', signature: '-----BEGIN PGP SIGNATURE-----', payload: 'x' };
  gh.commits.get('r3').commit.verification = { verified: false, reason: 'unsigned', signature: null, payload: null };
  gh.commits.get('r4').commit.verification = { verified: false, reason: 'unknown_key', signature: 'x', payload: 'x' };
  const { src, GB } = connect(gh);
  await src.cycle();
  assert.notEqual(src.mode, 'graphql');
  const sig = (sha) => plain(src.data.commits.get(sha).sig ?? null);
  assert.equal(sig('r1'), null, 'sin verification la fuente no dice nada de la firma');
  assert.deepEqual(sig('r2'), { ok: true });
  assert.deepEqual(sig('r3'), { ok: false, state: 'UNSIGNED' });
  assert.deepEqual(sig('r4'), { ok: false, state: 'UNKNOWN_KEY' });
  assert.ok(gh.calls.every((c) => !/verification|signature/.test(c)), 'ninguna consulta nueva');
  const h = plain(GB.health.compute(src.data, [], Date.UTC(2026, 0, 2)).signed);
  assert.deepEqual([h.total, h.unverified, h.unsigned, h.invalid], [3, 2, 1, 1], 'r1, sin firma conocida, no cuenta');
  // sin ninguna firma conocida (otra fuente, un repo local), la salud no dice nada
  for (const c of src.data.commits.values()) delete c.sig;
  assert.equal(GB.health.compute(src.data, [], Date.UTC(2026, 0, 2)).signed, null);
});

test('la firma: sigOf y restSig leen solo la forma de GitHub', () => {
  const GB = load(fakeGitHub());
  const { sigOf, restSig } = GB.GitHubSource;
  assert.equal(sigOf({ oid: 'x' }), undefined, 'una consulta sin el campo no dice nada');
  assert.deepEqual(plain(sigOf({ signature: null })), { ok: false, state: 'UNSIGNED' });
  assert.deepEqual(plain(sigOf({ signature: { isValid: 'true', state: 'VALID' } })), { ok: false, state: 'VALID' }, 'solo un true de verdad es verificada');
  assert.deepEqual(plain(sigOf({ signature: { isValid: false } })), { ok: false, state: 'INVALID' });
  assert.equal(restSig(undefined), undefined);
  assert.equal(restSig({ reason: 'valid' }), undefined, 'sin verified no se sabe');
  assert.deepEqual(plain(restSig({ verified: false, reason: 'gpgverify_unavailable' })), { ok: false, state: 'GPGVERIFY_UNAVAILABLE' });
  assert.equal(restSig({ verified: false, reason: 'x'.repeat(80) }).state.length, 32, 'un motivo largo se corta');
});

/* Alertas de Dependabot (ítem 232): /dependabot/alerts, solo al abrir la salud, solo con token y solo las cifras. */

const DEPENDABOT = '/repos/o/r/dependabot/alerts?state=open&per_page=100';
/** Una alerta como la da la API, con el paquete y el aviso que la página no guarda. */
const depAlert = (n, severity, extra = {}) => ({
  number: n,
  state: 'open',
  html_url: `https://github.com/o/r/security/dependabot/${n}`,
  dependency: { package: { ecosystem: 'npm', name: 'paquete-vulnerable' }, manifest_path: 'package-lock.json', scope: 'runtime' },
  security_advisory: { ghsa_id: 'GHSA-aaaa-bbbb-cccc', cve_id: 'CVE-2026-0001', summary: 'el aviso entero', severity },
  security_vulnerability: { package: { ecosystem: 'npm', name: 'paquete-vulnerable' }, severity, vulnerable_version_range: '< 1.2.3' },
  ...extra,
});
const depAsked = (gh) => gh.calls.filter((c) => c.includes('/dependabot/'));

test('alertas de Dependabot: con token, una consulta al abrir la salud (con ETag), las abiertas por gravedad y solo sus cifras', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  let reply = {
    body: [
      depAlert(1, 'critical'),
      depAlert(2, 'critical'),
      depAlert(3, 'high'),
      depAlert(4, 'medium'),
      depAlert(5, 'medium'),
      depAlert(6, 'medium'),
      depAlert(7, 'low'),
      depAlert(8, 'rara', { security_vulnerability: { severity: 'high' } }), // la gravedad del aviso no se conoce: vale la de la vulnerabilidad
      depAlert(9, 'high', { state: 'dismissed' }), // descartada: aunque llegue, no es abierta
      depAlert(10, '<b>', { security_vulnerability: { severity: '__proto__' } }), // ninguna gravedad conocida: no cuenta
      null,
    ],
  };
  const inm = [];
  gh.override = (path, opts) => {
    if (!path.includes('/dependabot/')) return null;
    inm.push(opts.headers?.['If-None-Match'] || null);
    return reply;
  };
  const { src, errors, GB } = connect(gh, 'tok');
  await src.cycle();
  assert.deepEqual(depAsked(gh), [], 'sin abrir la salud no se consulta');
  assert.equal(await src.syncDependabot(), true);
  assert.deepEqual(depAsked(gh), [DEPENDABOT], 'una consulta: las abiertas, 100 por página');
  assert.equal(errors.length, 0);
  assert.deepEqual(plain(src.data.dependabot), { state: 'ok', critical: 2, high: 2, medium: 3, low: 1, more: false });
  const saved = JSON.stringify([plain(src.data.dependabot), plain([...src.etags.values()])]);
  assert.ok(!/paquete|GHSA|CVE|aviso|package|security\/dependabot\/\d/.test(saved), `ni el paquete ni el aviso quedan en la página: ${saved}`);
  assert.deepEqual(plain(GB.health.compute(src.data, [], Date.now()).dependabot), { state: 'ok', total: 8, critical: 2, high: 2, medium: 3, low: 1, more: false, url: 'https://github.com/o/r/security/dependabot' });
  assert.equal(await src.syncDependabot(), false, 'otra apertura antes de 15 minutos no vuelve a preguntar');
  assert.equal(depAsked(gh).length, 1);
  src.lastPoll.dependabot = Date.now() - 16 * 60000;
  const [a, b] = await Promise.all([src.syncDependabot(), src.syncDependabot()]);
  assert.deepEqual([a, b], [true, false], 'dos aperturas seguidas: una sola consulta en vuelo');
  assert.equal(depAsked(gh).length, 2);
  assert.ok(!inm[0] && inm[1], 'la segunda llevó el ETag de la primera (y la respuesta fue un 304)');
  assert.deepEqual(plain(src.data.dependabot), { state: 'ok', critical: 2, high: 2, medium: 3, low: 1, more: false }, 'el 304 deja las mismas cifras');
  // más de una página: la cuenta es de las primeras 100, y lo dice
  src.lastPoll.dependabot = Date.now() - 16 * 60000;
  reply = { body: Array.from({ length: 100 }, (_, i) => depAlert(i + 1, i < 3 ? 'critical' : 'low')), headers: { Link: `<${gh.base}/repos/o/r/dependabot/alerts?state=open&per_page=100&after=Y3Vyc29y>; rel="next"` } };
  assert.equal(await src.syncDependabot(), true);
  assert.deepEqual(plain(src.data.dependabot), { state: 'ok', critical: 3, high: 0, medium: 0, low: 97, more: true });
  assert.equal(GB.health.compute(src.data, [], Date.now()).dependabot.total, 100);
  // ninguna abierta
  src.lastPoll.dependabot = Date.now() - 16 * 60000;
  reply = { body: [] };
  assert.equal(await src.syncDependabot(), true);
  assert.deepEqual(plain(GB.health.compute(src.data, [], Date.now()).dependabot), { state: 'ok', total: 0, critical: 0, high: 0, medium: 0, low: 0, more: false, url: 'https://github.com/o/r/security/dependabot' });
  assert.equal(errors.length, 0);
});

test('alertas de Dependabot: sin permiso (403, 404 o el token rechazado) lo dice y no vuelve a preguntar en esa visita; sin token no consulta', async () => {
  const denied = [
    { status: 403, body: { message: 'Resource not accessible by personal access token' } },
    { status: 403, body: { message: 'Dependabot alerts are disabled for this repository.' } },
    { status: 404, body: { message: 'Not Found' } },
    { status: 401, body: { message: 'Bad credentials' } },
  ];
  for (const r of denied) {
    const gh = fakeGitHub();
    gh.push('main', 'a1');
    gh.override = (path) => (path.includes('/dependabot/') ? r : null);
    const { src, errors } = connect(gh, 'tok');
    await src.cycle();
    assert.equal(await src.syncDependabot(), true);
    assert.deepEqual(plain(src.data.dependabot), { state: 'denied' }, `${r.status} ${r.body.message}`);
    src.lastPoll.dependabot = Date.now() - 24 * 3600e3;
    assert.equal(await src.syncDependabot(), false, 'no vuelve a preguntar en esa visita, por mucho que pase');
    assert.equal(depAsked(gh).length, 1);
    assert.equal(errors.length, 0, 'el grafo no se entera');
  }
  // sin token: ninguna consulta, y la salud dice cómo verlas
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const { src, GB } = connect(gh);
  await src.cycle();
  assert.equal(await src.syncDependabot(), true, 'la primera vez, la salud se vuelve a pintar con la línea');
  assert.equal(await src.syncDependabot(), false);
  assert.deepEqual(depAsked(gh), [], 'sin token no se consulta');
  assert.deepEqual(plain(GB.health.compute(src.data, [], Date.now()).dependabot), { state: 'notoken' });
});

test('alertas del análisis del código (ítem 296): una consulta con token al pedirla, por gravedad, las que no llevan gravedad aparte y las herramientas; sin permiso no insiste', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const csAsked = () => gh.calls.filter((c) => c.includes('/code-scanning/'));
  const alerta = (n, level, tool = 'CodeQL', extra = {}) => ({
    number: n,
    state: 'open',
    html_url: `https://github.com/o/r/security/code-scanning/${n}`,
    rule: { id: 'js/regla-secreta', severity: 'error', security_severity_level: level, description: 'la regla entera' },
    tool: { name: tool, version: '2.0' },
    most_recent_instance: { location: { path: 'src/archivo-secreto.js' }, message: { text: 'el mensaje' } },
    ...extra,
  });
  let reply = { body: [alerta(1, 'critical'), alerta(2, 'high'), alerta(3, 'medium', 'zizmor'), alerta(4, null), alerta(5, '__proto__', 'a\n\u2069b'), alerta(6, 'low', 'zizmor'), alerta(7, 'high', 'Cuarta'), alerta(8, 'high', 'CodeQL', { state: 'fixed' }), { state: 'open', tool: { name: { x: 1 } } }, null] };
  gh.override = (path) => (path.includes('/code-scanning/') ? reply : null);
  const { src, GB } = connect(gh, 'tok');
  await src.cycle();
  assert.deepEqual(csAsked(), [], 'sin abrir la salud no se consulta');
  const both = await Promise.all([src.syncCodeScanning(), src.syncCodeScanning()]);
  assert.deepEqual(both, [true, false], 'una a la vez');
  assert.deepEqual(csAsked(), ['/repos/o/r/code-scanning/alerts?state=open&per_page=100']);
  const want = { state: 'ok', critical: 1, high: 2, medium: 1, low: 1, other: 3, tools: [{ name: 'CodeQL', count: 3 }, { name: 'zizmor', count: 2 }, { name: 'a b', count: 1 }], more: false };
  assert.deepEqual(plain(src.data.codeScanning), want);
  assert.ok(!/secret|regla|mensaje/.test(JSON.stringify([plain(src.data.codeScanning), plain([...src.etags.values()])])), 'ni la regla, ni el archivo, ni el mensaje quedan en la página');
  const { state, ...rest } = want;
  assert.deepEqual(plain(GB.health.compute(src.data, [], Date.now()).codeScanning), { state, total: 8, ...rest, url: 'https://github.com/o/r/security/code-scanning' });
  assert.equal(await src.syncCodeScanning(), false, 'otra apertura antes de 15 minutos no vuelve a preguntar');
  src.lastPoll.codeScanning = Date.now() - 16 * 60000;
  reply = { status: 502, body: {} };
  assert.equal(await src.syncCodeScanning(), true);
  assert.deepEqual(plain(GB.health.compute(src.data, [], Date.now()).codeScanning), { state: 'error' });
  let n;
  for (const [status, message, state] of [
    [404, 'no analysis found', 'none'],
    [403, 'Advanced Security must be enabled for this repository to use code scanning.', 'none'],
    [403, 'Resource not accessible by personal access token', 'denied'],
    [404, 'Not Found', 'denied'],
    [401, 'Bad credentials', 'denied'],
  ]) {
    src.data.codeScanning = { state: 'error' }; // tras un fallo, la próxima apertura vuelve a preguntar
    reply = { status, body: { message } };
    assert.equal(await src.syncCodeScanning(), true);
    assert.deepEqual(plain(GB.health.compute(src.data, [], Date.now()).codeScanning), { state }, `${status} ${message}`);
    n = csAsked().length;
    assert.equal(await src.syncCodeScanning(), false);
    assert.equal(csAsked().length, n, 'sin análisis o sin permiso no insiste en esa visita');
  }
  const sin = connect(gh);
  await sin.src.cycle();
  await sin.src.syncCodeScanning();
  assert.equal(csAsked().length, n, 'sin token no pregunta');
  assert.equal(sin.GB.health.compute(sin.src.data, [], Date.now()).codeScanning, null, 'y la sección no sale: la de Dependabot ya dice que hace falta uno');
});

test('alertas de secretos expuestos (ítem 297): siempre con hide_secret, solo cuántas, cuántas siguen funcionando y de qué clase; el secreto no queda en la página', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const asked = () => gh.calls.filter((c) => c.includes('/secret-scanning/'));
  const alerta = (n, name, extra = {}) => ({
    number: n,
    state: 'open',
    html_url: `https://github.com/o/r/security/secret-scanning/${n}`,
    secret: 'el-secreto-entero', // como lo mandaría un GitHub Enterprise que no conoce hide_secret
    secret_type: 'tipo_interno',
    secret_type_display_name: name,
    validity: 'unknown',
    first_location_detected: { path: 'src/archivo-del-secreto.env' },
    ...extra,
  });
  let reply = {
    headers: { Link: '<https://api.github.com/x?page=2>; rel="next"' },
    body: [alerta(1, 'Slack API Token', { validity: 'active' }), alerta(2, 'Slack API Token', { validity: 'inactive' }), alerta(3, 'Stripe\n\u2069API  Key'), alerta(4, null), alerta(5, 'A'), alerta(6, 'B'), alerta(7, 'C'), alerta(8, 'Slack API Token', { state: 'resolved', validity: 'active' }), { state: 'open', secret_type: { x: 1 } }, null],
  };
  gh.override = (path) => (path.includes('/secret-scanning/') ? reply : null);
  const { src, GB } = connect(gh, 'tok');
  await src.cycle();
  assert.deepEqual(asked(), [], 'sin abrir la salud no se consulta');
  assert.deepEqual(await Promise.all([src.syncSecrets(), src.syncSecrets()]), [true, false], 'una a la vez');
  assert.deepEqual(asked(), ['/repos/o/r/secret-scanning/alerts?state=open&hide_secret=true&per_page=100']);
  const want = { state: 'ok', total: 8, active: 1, types: [{ name: 'Slack API Token', count: 2 }, { name: 'Stripe API Key', count: 1 }, { name: 'tipo_interno', count: 1 }, { name: 'A', count: 1 }, { name: 'B', count: 1 }], more: true };
  assert.deepEqual(plain(src.data.secrets), want);
  assert.ok(!/secreto/.test(JSON.stringify([plain(src.data), plain([...src.etags.values()])])), 'ni el secreto ni el archivo quedan en la página');
  assert.deepEqual(plain(GB.health.compute(src.data, [], Date.now()).secrets), { ...want, url: 'https://github.com/o/r/security/secret-scanning' });
  for (const [status, message, state] of [
    [404, 'Secret scanning is disabled on this repository.', 'none'],
    [404, 'Not Found', 'denied'],
    [403, 'Resource not accessible by personal access token', 'denied'],
    [502, '', 'error'],
  ]) {
    src.data.secrets = { state: 'error' };
    reply = { status, body: { message } };
    assert.equal(await src.syncSecrets(), true);
    assert.deepEqual(plain(GB.health.compute(src.data, [], Date.now()).secrets), { state }, `${status} ${message}`);
  }
  const n = asked().length;
  const sin = connect(gh);
  await sin.src.cycle();
  await sin.src.syncSecrets();
  assert.equal(asked().length, n, 'sin token no pregunta');
  assert.equal(sin.GB.health.compute(sin.src.data, [], Date.now()).secrets, null);
});

test('alertas de Dependabot: la cuota agotada no es «sin permiso», un fallo se reintenta en la próxima apertura, y en GitHub Enterprise va a su host', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  let reply = { status: 403, body: { message: 'API rate limit exceeded for user ID 1.' }, headers: { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + 600) } };
  gh.override = (path) => (path.includes('/dependabot/') ? reply : null);
  const { src } = connect(gh, 'tok');
  await src.cycle();
  await assert.rejects(src.syncDependabot(), (err) => err.kind === 'rate');
  assert.equal(src.data.dependabot ?? null, null, 'la cuota no es un permiso que falte');
  await assert.rejects(src.syncDependabot(), (err) => err.kind === 'rate', 'ni deja de preguntar en la próxima apertura');
  assert.equal(depAsked(gh).length, 2);
  for (const r of [{ status: 500, body: { message: 'Server Error' } }, { status: 422, body: { message: 'Validation Failed' } }, { body: { message: 'no es una lista' } }]) {
    src.lastPoll.dependabot = Date.now() - 16 * 60000;
    reply = r;
    assert.equal(await src.syncDependabot(), true);
    assert.equal(src.data.dependabot.state, 'error', `${r.status || 200}: un fallo, no un permiso`);
    reply = { body: [depAlert(1, 'high')] };
    assert.equal(await src.syncDependabot(), true, 'la próxima apertura vuelve a preguntar enseguida');
    assert.deepEqual(plain(src.data.dependabot), { state: 'ok', critical: 0, high: 1, medium: 0, low: 0, more: false });
    reply = r;
  }
  gh.failOnce = (path) => path.includes('/dependabot/');
  src.lastPoll.dependabot = Date.now() - 16 * 60000;
  assert.equal(await src.syncDependabot(), true);
  assert.equal(src.data.dependabot.state, 'error', 'sin red, también un fallo que se reintenta');
  // GitHub Enterprise Server: la misma consulta a su host, y el enlace a su pestaña de seguridad
  const ghe = fakeGitHub();
  ghe.base = GHE;
  ghe.repo.html_url = 'https://ghe.example.com/o/r'; // como lo da la API de GitHub Enterprise
  ghe.push('main', 'a1');
  ghe.override = (path) => (path.includes('/dependabot/') ? { body: [depAlert(1, 'critical')] } : null);
  const c = connect(ghe, 'tok', GHE);
  await c.src.cycle();
  assert.equal(await c.src.syncDependabot(), true);
  assert.deepEqual(depAsked(ghe), [DEPENDABOT]);
  assert.ok(ghe.urls.filter((u) => u.includes('/dependabot/')).every((u) => u.startsWith(GHE + '/')));
  assert.equal(c.GB.health.compute(c.src.data, [], Date.now()).dependabot.url, 'https://ghe.example.com/o/r/security/dependabot');
});

/* Hitos (ítem 236): /milestones, solo al abrir la salud, con token o sin él, y solo lo que muestra la salud. */

const MILESTONES = '/repos/o/r/milestones?state=open&sort=due_on&direction=asc&per_page=100';
const DAY = 864e5;
/** Un hito como lo da la API, con la descripción y el creador que la página no guarda. */
const milestone = (n, extra = {}) => ({
  url: `https://api.github.com/repos/o/r/milestones/${n}`,
  html_url: `https://github.com/o/r/milestone/${n}`,
  number: n,
  state: 'open',
  title: `Hito ${n}`,
  description: 'la descripción entera del hito',
  creator: { login: 'quien-lo-creo' },
  open_issues: 3,
  closed_issues: 1,
  due_on: null,
  ...extra,
});
const msAsked = (gh) => gh.calls.filter((c) => c.includes('/milestones'));

test('hitos: una consulta al abrir la salud (con ETag, también sin token), los abiertos por fecha y solo lo que se muestra', async () => {
  for (const token of ['tok', undefined]) {
    const gh = fakeGitHub();
    gh.push('main', 'a1');
    const now = Date.now();
    const iso = (ms) => new Date(ms).toISOString();
    let reply = {
      body: [
        milestone(1, { title: 'Sin fecha', due_on: null }),
        milestone(2, { title: 'Vencido', due_on: iso(now - 3 * DAY), open_issues: 2, closed_issues: 6 }),
        milestone(3, { title: 'Próximo', due_on: iso(now + 5 * DAY) }),
        milestone(4, { title: 'Sin issues', due_on: iso(now + 40 * DAY), open_issues: 0, closed_issues: 0 }),
        milestone(5, { title: '  <img src=x onerror=alert(1)>\n  con\tespacios ', due_on: 'no es una fecha', open_issues: -4, closed_issues: 'x' }),
        milestone(6, { state: 'closed', due_on: iso(now + DAY) }), // cerrado: aunque llegue, no es abierto
        milestone(7, { title: '   ' }), // sin título: se salta
        milestone(1.5), // sin número entero: se salta
        null,
      ],
    };
    const inm = [];
    gh.override = (path, opts) => {
      if (!path.includes('/milestones')) return null;
      inm.push(opts.headers?.['If-None-Match'] || null);
      return reply;
    };
    const { src, errors, GB } = connect(gh, token);
    await src.cycle();
    assert.deepEqual(msAsked(gh), [], 'sin abrir la salud no se consulta');
    assert.equal(await src.syncMilestones(), true);
    assert.deepEqual(msAsked(gh), [MILESTONES], 'una consulta: los abiertos, por fecha, 100 por página');
    assert.equal(errors.length, 0);
    const d = plain(src.data.milestones);
    assert.deepEqual(d.list.map((m) => m.number), [2, 3, 4, 1, 5], 'con fecha primero (la más cercana, vencidos incluidos) y después sin fecha, por número');
    assert.equal(d.total, 5);
    assert.equal(d.more, false);
    assert.deepEqual(d.list[4], { number: 5, title: '<img src=x onerror=alert(1)> con espacios', open: 0, closed: 0, due: null }, 'una cifra rara cuenta 0 y una fecha rara es sin fecha');
    const saved = JSON.stringify([d, plain([...src.etags.values()])]);
    assert.ok(!/descripción|quien-lo-creo|html_url|api\.github/.test(saved), `ni la descripción ni el creador quedan en la página: ${saved}`);
    const v = plain(GB.health.compute(src.data, [], now).milestones);
    assert.equal(v.state, 'ok');
    assert.deepEqual(v.rows.map((r) => [r.number, r.total, r.pct, r.overdue]), [[2, 8, 75, true], [3, 4, 25, false], [4, 0, null, false], [1, 4, 25, false], [5, 0, null, false]]);
    assert.equal(v.rows[0].url, 'https://github.com/o/r/milestone/2', 'el enlace sale del repo, no de lo que dijo la API');
    assert.equal(v.hidden, 0);
    assert.equal(await src.syncMilestones(), false, 'otra apertura antes de 15 minutos no vuelve a preguntar');
    src.lastPoll.milestones = Date.now() - 16 * 60000;
    const [a, b] = await Promise.all([src.syncMilestones(), src.syncMilestones()]);
    assert.deepEqual([a, b], [true, false], 'dos aperturas seguidas: una sola consulta en vuelo');
    assert.equal(msAsked(gh).length, 2);
    assert.ok(!inm[0] && inm[1], 'la segunda llevó el ETag de la primera (y la respuesta fue un 304)');
    assert.deepEqual(plain(src.data.milestones), d, 'el 304 deja lo mismo');
    // más de 10: se muestran los 10 más cercanos, y se dice cuántos hay; más de una página, también
    src.lastPoll.milestones = Date.now() - 16 * 60000;
    reply = { body: Array.from({ length: 100 }, (_, i) => milestone(i + 1, { due_on: iso(now + (100 - i) * DAY) })), headers: { Link: `<${gh.base}${MILESTONES}&page=2>; rel="next"` } };
    assert.equal(await src.syncMilestones(), true);
    const many = GB.health.compute(src.data, [], now).milestones;
    assert.deepEqual([...many.rows.map((r) => r.number)], [100, 99, 98, 97, 96, 95, 94, 93, 92, 91]);
    assert.deepEqual([many.hidden, many.more], [90, true]);
    // ninguno abierto: la sección no sale
    src.lastPoll.milestones = Date.now() - 16 * 60000;
    reply = { body: [] };
    assert.equal(await src.syncMilestones(), true);
    assert.equal(GB.health.compute(src.data, [], now).milestones, null, 'sin hitos, nada');
    assert.equal(errors.length, 0);
  }
});

test('hitos: un 404 o un 410 es «sin hitos» y no vuelve a preguntar; un fallo se reintenta; la cuota lanza; en GitHub Enterprise va a su host', async () => {
  for (const r of [{ status: 404, body: { message: 'Not Found' } }, { status: 410, body: { message: 'Issues are disabled for this repo' } }]) {
    const gh = fakeGitHub();
    gh.push('main', 'a1');
    gh.override = (path) => (path.includes('/milestones') ? r : null);
    const { src, errors, GB } = connect(gh, 'tok');
    await src.cycle();
    assert.equal(await src.syncMilestones(), true);
    assert.deepEqual(plain(src.data.milestones), { state: 'none' }, `${r.status}`);
    assert.equal(GB.health.compute(src.data, [], Date.now()).milestones, null, 'la salud no muestra la sección');
    src.lastPoll.milestones = Date.now() - 24 * 3600e3;
    assert.equal(await src.syncMilestones(), false, 'en esa visita no vuelve a preguntar');
    assert.equal(msAsked(gh).length, 1);
    assert.equal(errors.length, 0, 'el grafo no se entera');
  }
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  let reply = { status: 403, body: { message: 'API rate limit exceeded for user ID 1.' }, headers: { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + 600) } };
  gh.override = (path) => (path.includes('/milestones') ? reply : null);
  const { src, GB } = connect(gh, 'tok');
  await src.cycle();
  await assert.rejects(src.syncMilestones(), (err) => err.kind === 'rate');
  assert.equal(src.data.milestones ?? null, null, 'la cuota no cambia nada');
  for (const r of [{ status: 500, body: { message: 'Server Error' } }, { body: { message: 'no es una lista' } }]) {
    src.lastPoll.milestones = Date.now() - 16 * 60000;
    reply = r;
    assert.equal(await src.syncMilestones(), true);
    assert.equal(src.data.milestones.state, 'error', `${r.status || 200}: un fallo`);
    assert.deepEqual(plain(GB.health.compute(src.data, [], Date.now()).milestones), { state: 'error' });
    reply = { body: [milestone(1)] };
    assert.equal(await src.syncMilestones(), true, 'la próxima apertura vuelve a preguntar enseguida');
    assert.equal(src.data.milestones.list.length, 1);
  }
  gh.failOnce = (path) => path.includes('/milestones');
  src.lastPoll.milestones = Date.now() - 16 * 60000;
  assert.equal(await src.syncMilestones(), true);
  assert.equal(src.data.milestones.state, 'error', 'sin red, también un fallo que se reintenta');
  const ghe = fakeGitHub();
  ghe.base = GHE;
  ghe.repo.html_url = 'https://ghe.example.com/o/r';
  ghe.push('main', 'a1');
  ghe.override = (path) => (path.includes('/milestones') ? { body: [milestone(2)] } : null);
  const c = connect(ghe, 'tok', GHE);
  await c.src.cycle();
  assert.equal(await c.src.syncMilestones(), true);
  assert.deepEqual(msAsked(ghe), [MILESTONES]);
  assert.ok(ghe.urls.filter((u) => u.includes('/milestones')).every((u) => u.startsWith(GHE + '/')));
  assert.equal(c.GB.health.compute(c.src.data, [], Date.now()).milestones.rows[0].url, 'https://ghe.example.com/o/r/milestone/2');
});

/* Lenguajes del repo (ítem 271): /languages, solo al abrir la salud; el de GitLab está en gitlab.test.mjs. */
test('lenguajes del repo (ítem 271): una consulta al pedirlos, cada uno con su parte del total y los que sobran juntos', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  let reply = { body: { CSS: 200, JavaScript: 700, ' Go\n ': 40, Shell: 25, Lua: 15, C: 10, Perl: 6, Roff: 4, Vacío: 0, Raro: 'x' } };
  gh.override = (path) => (path.endsWith('/languages') ? reply : null);
  const asked = () => gh.calls.filter((c) => c.endsWith('/languages'));
  const { src, errors, GB } = connect(gh);
  await src.cycle();
  assert.deepEqual(asked(), [], 'sin abrir la salud no se consulta');
  assert.deepEqual(await Promise.all([src.syncLanguages(), src.syncLanguages()]), [true, false], 'dos a la vez, una consulta');
  assert.deepEqual(asked(), ['/repos/o/r/languages']);
  const view = () => plain(GB.health.compute(src.data, [], Date.now()).languages);
  const v = view();
  assert.deepEqual(v.rows, [{ name: 'JavaScript', share: 0.7 }, { name: 'CSS', share: 0.2 }, { name: 'Go', share: 0.04 }, { name: 'Shell', share: 0.025 }, { name: 'Lua', share: 0.015 }, { name: 'C', share: 0.01 }]);
  assert.deepEqual([v.others, v.othersShare], [2, 0.01]);
  assert.equal(await src.syncLanguages(), false, 'otra apertura antes de 15 minutos no pregunta');
  const again = (r) => ((reply = r), (src.lastPoll.languages = 0), src.syncLanguages());
  // con uno solo de más, va con su nombre
  await again({ body: { A: 7, B: 6, C: 5, D: 4, E: 3, F: 2, G: 1 } });
  assert.deepEqual([view().rows.length, view().others], [7, 0]);
  for (const [what, r] of [['un 500', { status: 500, body: {} }], ['una lista', { body: ['JavaScript'] }]]) {
    assert.equal(await again(r), true, what);
    assert.deepEqual(view(), { state: 'error' }, what);
  }
  assert.equal(errors.length, 0, 'nada de esto es un error del grafo');
  await assert.rejects(again({ status: 403, headers: { 'x-ratelimit-remaining': '0' }, body: { message: 'API rate limit exceeded' } }), (e) => e.kind === 'rate');
  assert.deepEqual(view(), { state: 'error' }, 'la cuota agotada no cambia nada');
  // un repo sin código no muestra nada, y uno que no se deja ver, además, no se vuelve a preguntar
  assert.equal(await again({ body: {} }), true);
  assert.equal(view(), null, 'sin código');
  src.lastPoll.languages = 0;
  assert.equal(await src.syncLanguages(), true, 'pero puede llegar a tenerlo: se vuelve a mirar a los 15 minutos');
  for (const r of [{ status: 404, body: { message: 'x' } }, { status: 410, body: { message: 'x' } }]) {
    src.data.languages = null;
    assert.equal(await again(r), true);
    assert.equal(view(), null);
    const n = asked().length;
    src.lastPoll.languages = 0;
    assert.equal(await src.syncLanguages(), false);
    assert.equal(asked().length, n);
  }
  src.data.languages = null;
  for (const host of ['codeberg', 'bitbucket', 'azure', 'gitea', 'local']) {
    src.host = host;
    assert.equal(await src.syncLanguages(), false, `${host}: una fuente que hereda de esta y no es GitLab no lo pide`);
  }
});

/* Descargas de los releases (ítem 281): /releases, solo al abrir la salud y solo de GitHub. */
test('descargas de cada release (ítem 281): la suma de sus archivos, sin borradores ni releases sin archivos, y con el enlace armado con el repo', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const rel = (tag_name, counts, extra = {}) => ({ tag_name, published_at: '2026-01-01T00:00:00Z', html_url: 'https://evil.example/x', body: 'secreta', assets: counts.map((download_count, i) => ({ name: `a${i}`, download_count })), ...extra });
  let reply = { body: [rel('v3', [9], { draft: true }), rel('web/v2', [10, 5, null]), rel('v1', []), rel('v0', [0], { published_at: null }), rel('', [1]), null] };
  gh.override = (path) => (path.includes('/releases?') ? reply : null);
  const asked = () => gh.calls.filter((c) => c.includes('/releases?'));
  const { src, errors, GB } = connect(gh);
  await src.cycle();
  assert.deepEqual(asked(), [], 'sin abrir la salud no se consulta');
  assert.deepEqual(await Promise.all([src.syncDownloads(), src.syncDownloads()]), [true, false], 'dos a la vez, una consulta');
  assert.deepEqual(asked(), ['/repos/o/r/releases?per_page=10']);
  const view = () => plain(GB.health.compute(src.data, [], Date.now()).downloads);
  assert.deepEqual(view(), {
    state: 'ok',
    total: 15,
    rows: [
      { tag: 'web/v2', time: Date.parse('2026-01-01T00:00:00Z'), downloads: 15, files: 3, immutable: null, url: 'https://github.com/o/r/releases/tag/web%2Fv2' },
      { tag: 'v0', time: null, downloads: 0, files: 1, immutable: null, url: 'https://github.com/o/r/releases/tag/v0' },
    ],
    immutable: null,
  });
  assert.ok(!/secreta|evil/.test(JSON.stringify(src.data.downloads)), 'solo queda lo que se muestra');
  src.lastPoll.downloads = 0;
  reply = { body: [rel('v1.9.1', [1]), rel('v2', [1], { published_at: '2026-02-01T00:00:00Z' })] };
  await src.syncDownloads();
  assert.deepEqual(view().rows.map((r) => r.tag), ['v2', 'v1.9.1'], 'por la fecha de publicación');
  assert.equal(await src.syncDownloads(), false, 'otra apertura antes de 15 minutos no pregunta');
  const again = (r) => ((reply = r), (src.lastPoll.downloads = 0), src.syncDownloads());
  // cuáles son inmutables (ítem 335): solo cuentan los que la API dice, con un booleano; lo demás no es ni sí ni no
  await again({ body: [rel('v4', [1], { immutable: true }), rel('v3', [1], { immutable: false }), rel('v2', [1], { immutable: 'true' }), rel('v1', [1], { immutable: true, draft: true })] });
  assert.deepEqual([view().rows.map((r) => [r.tag, r.immutable]), view().immutable], [[['v4', true], ['v3', false], ['v2', null]], { n: 1, of: 2 }]);
  await again({ body: [rel('v4', [1], { immutable: false })] });
  assert.deepEqual(view().immutable, { n: 0, of: 1 }, 'ninguno inmutable también se dice');
  await again({ body: { message: 'x' } });
  assert.deepEqual(view(), { state: 'error' });
  await again({ body: [rel('v1', [])] });
  assert.equal(view(), null, 'sin archivos que descargar no hay sección');
  assert.equal(errors.length, 0);
  src.lastPoll.downloads = 0;
  src.host = 'gitlab';
  assert.equal(await src.syncDownloads(), false, 'una fuente que hereda de esta no lo pide');
});

/* El resumen de 14 o 30 días (ítem 294) avisa desde cuándo están los eventos: solo si la página llegó llena. */
test('los eventos: con la página llena, la fecha del más viejo queda para el resumen; con una a medias, no falta nada', async () => {
  const cargado = async (n) => {
    const gh = fakeGitHub();
    gh.push('main', 'a1');
    gh.events = Array.from({ length: n }, (_, i) => ({ id: String(9000 - i), type: 'WatchEvent', actor: { login: 'ana' }, created_at: new Date(Date.UTC(2026, 0, 20) - i * 36e5).toISOString(), payload: { action: 'started' } }));
    const { src } = connect(gh);
    await src.cycle();
    return src.data.eventsFrom;
  };
  assert.equal(await cargado(50), Date.UTC(2026, 0, 20) - 49 * 36e5);
  assert.equal(await cargado(49), null);
});

/* Visitas y clones (ítem 288): /traffic, al abrir la salud y con un token que pueda leerlo. */
test('visitas y clones (ítem 288): la suma, los únicos y cada día de los últimos 14, con los que GitHub no manda en cero, y de dónde llegan', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const DIA = 864e5;
  const hoy = Math.floor(Date.now() / DIA) * DIA;
  const iso = (hace) => new Date(hoy - hace * DIA).toISOString().replace('.000', '');
  const replies = {
    '/traffic/views': { body: { count: 60, uniques: 21, views: [{ timestamp: iso(13), count: 10, uniques: 4 }, { timestamp: iso(2), count: 45, uniques: 15 }, { timestamp: iso(0), count: 5, uniques: 2 }] } },
    '/traffic/clones': { body: { count: 7, uniques: 3, clones: [{ timestamp: iso(1), count: 7, uniques: 3 }] } },
    '/traffic/popular/referrers': { body: ['a', 'b', 'c', 'd', 'e', 'f'].map((x, i) => ({ referrer: `${x}.example`, count: 20 - i, uniques: 5 })) },
  };
  gh.override = (path) => (path.includes('/traffic/') ? replies[path.replace('/repos/o/r', '')] : null);
  const asked = () => gh.calls.filter((c) => c.includes('/traffic/'));
  const { src, errors, GB } = connect(gh, 'tok');
  await src.cycle();
  assert.deepEqual(asked(), [], 'sin abrir la salud no se consulta');
  assert.equal(await src.syncTraffic(), true);
  assert.deepEqual(asked(), ['/repos/o/r/traffic/views', '/repos/o/r/traffic/clones', '/repos/o/r/traffic/popular/referrers']);
  const view = (now = hoy + DIA / 2) => plain(GB.health.compute(src.data, [], now).traffic); // el mediodía UTC: la prueba no cambia de día a la medianoche
  const v = view();
  assert.deepEqual([v.state, v.views.count, v.views.uniques, v.clones.count, v.clones.uniques], ['ok', 60, 21, 7, 3]);
  assert.deepEqual(v.views.days.map((d) => d.n), [10, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 45, 0, 5]);
  assert.equal(v.views.days[0].day, hoy - 13 * DIA);
  assert.deepEqual(v.clones.days.map((d) => d.n), [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 7, 0], 'los mismos días que las visitas');
  assert.deepEqual(v.from.map((r) => r.name), ['a.example', 'b.example', 'c.example', 'd.example', 'e.example'], 'hasta 5');
  assert.equal(await src.syncTraffic(), false, 'otra apertura antes de 15 minutos no pregunta');
  assert.equal(asked().length, 3);
  // recién pasada la medianoche UTC, el primer día de GitHub es de hace 14: sale también, en las dos cuentas
  assert.deepEqual([view(hoy + DIA + 1).views.days.length, view(hoy + DIA + 1).clones.days.length], [15, 15]);
  const again = async () => {
    for (const k of ['views', 'clones', 'referrers']) src.lastPoll[k] = 0;
    return src.syncTraffic();
  };
  // si fallan los clones o los sitios, quedan las visitas
  replies['/traffic/clones'] = { status: 500, body: {} };
  replies['/traffic/popular/referrers'] = { body: { message: 'x' } };
  await again();
  assert.deepEqual([view().state, view().views.count, view().clones, view().from], ['ok', 60, null, []]);
  replies['/traffic/views'] = { body: { message: 'no son visitas' } };
  await again();
  assert.deepEqual(view(), { state: 'error' });
  assert.equal(errors.length, 0);
});

test('visitas y clones (ítem 288): sin token no se piden; sin permiso (403), una sola consulta y la sección no sale; en otro servicio, tampoco', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  gh.override = (path) => (path.includes('/traffic/') ? { status: 403, body: { message: 'Must have push access to repository' } } : null);
  const asked = () => gh.calls.filter((c) => c.includes('/traffic/'));
  const { src: anon } = connect(gh);
  await anon.cycle();
  assert.equal(await anon.syncTraffic(), false);
  assert.deepEqual(asked(), []);
  const { src, GB } = connect(gh, 'tok');
  await src.cycle();
  await src.syncTraffic();
  assert.deepEqual(asked(), ['/repos/o/r/traffic/views'], 'sin permiso para las visitas, lo demás no se pide');
  assert.equal(GB.health.compute(src.data, [], Date.now()).traffic, null);
  src.lastPoll.views = 0;
  assert.equal(await src.syncTraffic(), false, 'ni se vuelve a preguntar en esta visita');
  assert.equal(asked().length, 1);
  src.data.views = null;
  src.host = 'gitlab';
  assert.equal(await src.syncTraffic(), false);
  assert.equal(asked().length, 1);
});

test('corridas que esperan permiso para desplegar (ítem 321): la que más lleva primero, con su enlace, y nada si no espera ninguna', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const run = (id, hours, extra = {}) => ({ id, status: 'waiting', name: 'Deploy', display_title: `Release ${id}`, head_branch: 'main', created_at: new Date(Date.now() - hours * 36e5).toISOString(), html_url: 'https://evil.example/x', ...extra });
  let reply = { body: { total_count: 9, workflow_runs: [run(1, 1), run(2, 5), run(3, 2, { name: null }), run(4, 9, { status: 'completed' }), run('x', 1), null, run(5, 3), run(6, 4), run(7, 6)] } };
  const asked = () => gh.calls.filter((c) => c.includes('status=waiting'));
  gh.override = (path) => (path.includes('status=waiting') ? reply : null);
  const { src, GB } = connect(gh);
  await src.cycle();
  assert.deepEqual(asked(), [], 'solo al abrir la salud');
  assert.deepEqual(await Promise.all([src.syncWaiting(), src.syncWaiting()]), [true, false]);
  assert.deepEqual(asked(), ['/repos/o/r/actions/runs?status=waiting&per_page=100']);
  const view = () => JSON.parse(JSON.stringify(GB.health.compute(src.data, [], Date.now()).waiting));
  const w = view();
  assert.deepEqual([w.total, w.rows.map((r) => r.id), w.url], [9, [7, 2, 6, 5, 3], 'https://github.com/o/r/actions']);
  assert.deepEqual([w.rows[0].url, w.rows[0].title, w.rows[4].name], ['https://github.com/o/r/actions/runs/7', 'Release 7', '']);
  const again = (r) => ((reply = r), (src.lastPoll.waiting = 0), src.syncWaiting());
  await again({ body: { total_count: 0, workflow_runs: [] } });
  assert.equal(view(), null);
  await again({ body: { message: 'no es una lista' } });
  assert.deepEqual(view(), { state: 'error' });
  await again({ status: 403, body: { message: 'Resource not accessible' } });
  assert.equal(view(), null, 'sin permiso para Actions: la sección no sale');
  src.data.waiting = null;
  src.host = 'gitlab';
  assert.equal(await src.syncWaiting(), false);
});

test('la caché de Actions (ítem 328): cuánto ocupa, y el tope solo con token', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const GB1 = 1024 ** 3;
  let usage = { body: { full_name: 'o/r', active_caches_size_in_bytes: 9 * GB1, active_caches_count: 4 } };
  let limit = { body: { max_cache_size_gb: 10 } };
  const asked = () => gh.calls.filter((c) => c.includes('/actions/cache/')).map((c) => c.split('/').pop());
  gh.override = (path) => (path.endsWith('/actions/cache/usage') ? usage : path.endsWith('/actions/cache/storage-limit') ? limit : null);
  const { src: anon, GB } = connect(gh);
  await anon.cycle();
  assert.deepEqual(asked(), [], 'solo al abrir la salud');
  const view = (s) => JSON.parse(JSON.stringify(GB.health.compute(s.data, [], Date.now()).cache));
  assert.equal(await anon.syncCache(), true);
  assert.deepEqual([asked(), view(anon)], [['usage'], { state: 'ok', bytes: 9 * GB1, count: 4, limit: null, pct: null, full: false, url: 'https://github.com/o/r/actions/caches' }]);
  const { src } = connect(gh, 'tok');
  await src.cycle();
  await src.syncCache();
  assert.deepEqual([asked(), view(src).pct, view(src).full], [['usage', 'usage', 'storage-limit'], 90, true]);
  const again = () => ((src.lastPoll.cache = 0), src.syncCache());
  limit = { status: 500, body: {} };
  await again();
  assert.equal(view(src).pct, 90, 'con un fallo de paso queda el tope que se tenía');
  limit = { status: 403, body: { message: 'Resource not accessible' } };
  assert.equal(await src.syncCache(), true, 'y se pregunta otra vez sin esperar 15 minutos');
  assert.deepEqual([view(src).bytes, view(src).pct], [9 * GB1, null], 'sin permiso para el tope, el tamaño sigue');
  limit = { body: { max_cache_size_gb: 5 } };
  await again();
  assert.equal(view(src).pct, 100, 'pasada del tope no dice más de 100');
  usage = { body: { active_caches_size_in_bytes: 0, active_caches_count: 0 } };
  await again();
  assert.equal(view(src), null, 'sin cachés, la sección no sale');
  usage = { body: { message: 'no es un tamaño' } };
  await again();
  assert.deepEqual(view(src), { state: 'error' });
  src.host = 'gitlab';
  src.data.cache = null;
  assert.equal(await src.syncCache(), false);
});

test('el sitio de GitHub Pages (ítem 329): si la última publicación falló, hace cuánto y por qué', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  let site = { body: { url: 'https://api.github.com/repos/o/r/pages', status: 'errored', html_url: 'https://o.github.io/r/', build_type: 'legacy' } };
  let build = { body: { status: 'errored', error: { message: 'The tag `endif`\n  on line 12 was not closed.' }, created_at: '2026-12-24T10:00:00Z', updated_at: '2026-12-24T10:01:00Z' } };
  const asked = () => gh.calls.filter((c) => c.includes('/pages')).map((c) => c.split('/repos/o/r')[1]);
  gh.override = (path) => (path.endsWith('/pages/builds/latest') ? build : path.endsWith('/pages') ? site : null);
  const { src: none } = connect(gh);
  await none.cycle();
  assert.equal(await none.syncPages(), false, 'un repo que no dice tener sitio no lo pregunta');
  gh.repo.has_pages = true;
  const { src, GB } = connect(gh);
  await src.cycle();
  assert.deepEqual([src.data.repo.pages, asked()], [true, []], 'solo al abrir la salud');
  const view = () => JSON.parse(JSON.stringify(GB.health.compute(src.data, [], Date.now()).pages));
  assert.equal(await src.syncPages(), true);
  assert.deepEqual([asked(), view()], [['/pages', '/pages/builds/latest'], { state: 'ok', status: 'errored', failed: true, at: Date.parse('2026-12-24T10:01:00Z'), error: 'The tag `endif` on line 12 was not closed.', site: 'https://o.github.io/r/', url: 'https://github.com/o/r/deployments/github-pages', run: null }]);
  assert.equal(await src.syncPages(), false, 'no vuelve a preguntar antes de 15 minutos');
  const again = () => ((src.lastPoll.pages = 0), src.syncPages());
  build = { body: { status: 'errored', error: { message: 'x'.repeat(500) }, created_at: '2026-12-24T10:00:00Z' } };
  await again();
  assert.deepEqual([view().error.length, view().at], [300, Date.parse('2026-12-24T10:00:00Z')], 'el error se corta y sin updated_at vale created_at');
  site = { body: { status: 'built', html_url: 'https://o.github.io/r/' } };
  await again();
  assert.deepEqual([view().status, view().failed, view().at, view().error], ['built', false, null, null], 'una publicación guardada que no dice lo mismo que el sitio no cuenta');
  const before = asked().length;
  site = { body: { status: null, html_url: 'https://o.github.io/r/', build_type: 'workflow' } };
  await again();
  assert.deepEqual([asked().length - before, view().status, view().error], [1, null, null], 'con un workflow propio no se pide la publicación guardada (sería de antes)');
  site = { body: { status: 'errored', html_url: 'https://o.github.io/r/' } };
  build = { status: 502, body: {} };
  await again();
  assert.deepEqual([view().failed, view().error, src.lastPoll.pages], [true, null, 0], 'un fallo de paso de la publicación deja el estado y se pregunta otra vez');
  build = { status: 403, body: { message: 'Resource not accessible' } };
  await src.syncPages();
  assert.notEqual(src.lastPoll.pages, 0, 'sin permiso no se insiste');
  build = { status: 404, body: { message: 'Not Found' } };
  site = { body: { status: 'building', html_url: 'javascript:alert(1)' } };
  await again();
  assert.deepEqual([view().status, view().at, view().site], ['building', null, 'javascript:alert(1)'], 'sin permiso para la publicación, queda el estado del sitio (el enlace lo filtra la página)');
  site = { body: { status: null, html_url: 'https://o.github.io/r/' } };
  build = { body: { status: 'built', created_at: '2026-12-24T10:00:00Z' } };
  await again();
  assert.deepEqual([view().status, view().failed], ['built', false], 'sin estado en el sitio vale el de la publicación');
  site = { body: ['no es un sitio'] };
  await again();
  assert.deepEqual(view(), { state: 'error' });
  site = { status: 404, body: { message: 'Not Found' } };
  await again();
  assert.equal(view(), null, 'un repo sin sitio no muestra la sección');
  src.host = 'gitlab';
  src.data.pages = null;
  assert.equal(await src.syncPages(), false);
});

test('un sitio de GitHub Pages que publica un workflow (ítem 376): si su última corrida falló, y el enlace a su registro', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  gh.repo.has_pages = true;
  const site = { body: { status: 'built', html_url: 'https://o.github.io/r/', build_type: 'workflow' } };
  let deps = { body: [{ id: 5, environment: 'github-pages' }] };
  let statuses = { body: [{ state: 'success', log_url: 'https://github.com/o/r/actions/runs/900/job/1', target_url: '' }] };
  let deployed = { body: { id: 900, workflow_id: 12, head_branch: 'main', name: 'Deploy', status: 'completed', conclusion: 'success', updated_at: '2026-12-24T09:00:00Z' } };
  let runs = { body: { workflow_runs: [{ id: 901, name: 'Deploy\n site', status: 'completed', conclusion: 'failure', run_started_at: '2026-12-25T08:00:00Z', updated_at: '2026-12-25T08:03:00Z' }] } };
  gh.override = (path) => {
    if (path.endsWith('/pages')) return site;
    if (path.startsWith('/repos/o/r/deployments?environment=github-pages')) return deps;
    if (path.startsWith('/repos/o/r/deployments/5/statuses')) return statuses;
    if (path === '/repos/o/r/actions/runs/900') return deployed;
    if (path.startsWith('/repos/o/r/actions/workflows/12/runs')) return runs;
    return null;
  };
  const { src, GB } = connect(gh);
  await src.cycle();
  const view = () => JSON.parse(JSON.stringify(GB.health.compute(src.data, [], Date.now()).pages));
  const again = () => ((src.lastPoll.pages = 0), src.syncPages());
  const from = gh.calls.length; // lo de antes es el sondeo del grafo
  const asked = () => gh.calls.slice(from).filter((c) => /\/(pages|deployments|actions\/(runs\/|workflows\/))/.test(c)).map((c) => c.split('/repos/o/r')[1]);
  assert.equal(await src.syncPages(), true);
  assert.deepEqual(asked(), ['/pages', '/deployments?environment=github-pages&per_page=1', '/deployments/5/statuses?per_page=1', '/actions/runs/900', '/actions/workflows/12/runs?per_page=1&exclude_pull_requests=true&branch=main'], 'del último despliegue en github-pages, su workflow y su rama; no la publicación guardada');
  assert.deepEqual([view().status, view().failed, view().run], ['built', true, { name: 'Deploy site', state: 'failed', at: Date.parse('2026-12-25T08:03:00Z'), url: 'https://github.com/o/r/actions/runs/901' }], 'el sitio dice publicado, pero la corrida que lo iba a cambiar falló');
  runs = { body: { workflow_runs: [{ id: 902, name: 'Deploy', status: 'in_progress', conclusion: null, created_at: '2026-12-25T09:00:00Z' }] } };
  await again();
  assert.deepEqual([view().failed, view().run.state, view().run.url], [false, 'running', 'https://github.com/o/r/actions/runs/902'], 'una que sigue corriendo');
  runs = { body: { workflow_runs: [{ id: 904, status: 'waiting', conclusion: null }] } };
  await again();
  assert.deepEqual([view().failed, view().run.state], [false, 'other'], 'una que espera un permiso no dice que publicará al terminar');
  runs = { body: { workflow_runs: [{ id: 903, status: 'completed', conclusion: 'cancelled' }] } };
  await again();
  assert.deepEqual([view().failed, view().run.state, view().run.name], [false, 'other', ''], 'cancelada no es un fallo');
  runs = { body: { workflow_runs: [] } };
  await again();
  assert.deepEqual([view().failed, view().run.state, view().run.url], [false, 'ok', 'https://github.com/o/r/actions/runs/900'], 'sin otra corrida en la lista, vale la que desplegó');
  statuses = { body: [{ state: 'success', target_url: 'https://evil.example/actions/runs/900/../../x', log_url: 'javascript:alert(1)' }] };
  await again();
  assert.equal(view().run?.url, 'https://github.com/o/r/actions/runs/900', 'del estado solo se toma el número de la corrida; el enlace se arma con el del repo');
  statuses = { body: [{ state: 'success', target_url: 'https://o.github.io/r/' }] };
  await again();
  assert.deepEqual([view().run, view().failed, view().status], [null, false, 'built'], 'un despliegue sin corrida de Actions queda en el estado del sitio');
  deps = { body: [] };
  await again();
  assert.equal(view().run, null, 'sin despliegues en github-pages, sin corrida');
  deps = { body: [{ id: 5 }] };
  statuses = { body: [{ log_url: 'https://github.com/o/r/actions/runs/900/job/1' }] };
  deployed = { status: 403, body: { message: 'Resource not accessible' } };
  await src.syncPages();
  await again();
  assert.deepEqual([view().state, view().run, view().status], ['ok', null, 'built'], 'sin permiso para Actions queda el estado del sitio');
  assert.notEqual(src.lastPoll.pages, 0, 'y no se insiste');
  deployed = { status: 502, body: {} };
  await again();
  assert.deepEqual([view().state, view().run, src.lastPoll.pages], ['ok', null, 0], 'un fallo de paso deja el estado del sitio y se pregunta otra vez');
});

test('de qué hablan los issues abiertos (ítem 332): las etiquetas más usadas, sin otra consulta y sin contar los PRs', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const issue = (number, names, extra = {}) => ({ number, title: 'x', labels: names.map((name) => ({ name })), ...extra });
  let reply = { body: [issue(1, ['bug', 'ui', 'bug']), issue(2, ['bug', 'a "b"']), issue(3, []), issue(4, ['bug'], { pull_request: {} }), { number: 5, labels: 'x' }, null] };
  gh.override = (path) => (path.includes('/issues?state=open&sort=updated') ? reply : null);
  const { src, GB } = connect(gh);
  await src.cycle();
  await src.syncParents();
  assert.equal(gh.calls.filter((c) => c.includes('/issues')).length, 1);
  const view = () => JSON.parse(JSON.stringify(GB.health.compute(src.data, [], Date.now()).labels));
  const q = (x) => `https://github.com/o/r/issues?q=${encodeURIComponent(`is:issue is:open ${x}`)}`;
  assert.deepEqual(view(), { total: 4, more: false, rest: 0, rows: [
    { name: 'bug', n: 2, share: 0.5, url: q('label:"bug"') },
    { name: 'a "b"', n: 1, share: 0.25, url: null },
    { name: 'ui', n: 1, share: 0.25, url: q('label:"ui"') },
    { name: null, n: 2, share: 0.5, url: q('no:label') },
  ] });
  const again = (body) => ((reply = { body }), (src.lastPoll.parents = 0), src.syncParents());
  await again(Array.from({ length: 100 }, (_, i) => issue(i + 1, [`t${i % 9}`])));
  assert.deepEqual([view().rows.length, view().more, view().rest, view().rows[0].n], [6, true, 3, 12]);
  await again([issue(1, ['a  b']), issue(2, ['C:\\'])]);
  assert.deepEqual(view().rows.map((r) => r.url), [null, q('label:"a  b"')], 'el nombre va tal cual en el enlace, y uno que lo rompería no lo lleva');
  await again([issue(1, []), issue(2, [])]);
  assert.equal(view(), null, 'sin etiquetas, la sección no sale');
  await again({ message: 'x' });
  assert.equal(view(), null);
});

test('primera respuesta a un issue (ítem 322): cuenta el primer comentario de otra persona, solo en el tramo que se tiene entero', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const H = 36e5;
  const now = Date.now();
  const iso = (hours) => new Date(now - hours * H).toISOString();
  const issue = (number, hours, extra = {}) => ({ number, created_at: iso(hours), user: { login: 'zoe', type: 'User' }, author_association: 'NONE', ...extra });
  const comment = (n, hours, login, type = 'User') => ({ issue_url: `https://api.github.com/repos/o/r/issues/${n}`, created_at: iso(hours), user: login && { login, type } });
  let issues = [issue(1, 100), issue(2, 90), issue(3, 80), issue(4, 70, { author_association: 'MEMBER' }), issue(5, 60, { pull_request: {} }), issue(6, 50, { user: { login: 'dependabot[bot]', type: 'Bot' } }), issue(7, 40), issue(8, 24 * 100), null];
  let comments = [comment(1, 60, 'ana'), comment(1, 90, 'beto'), comment(1, 99, 'zoe'), comment(2, 89, 'stale[bot]', 'Bot'), comment(2, 60, 'ana'), comment(3, 70, 'zoe'), comment(3, 60, null), comment(4, 69, 'ana'), comment(8, 5, 'ana'), null];
  gh.override = (path) => (path.startsWith('/repos/o/r/issues/comments?') ? { body: comments } : path.startsWith('/repos/o/r/issues?state=all&sort=created') ? { body: issues, ...(more && { headers: { link: '<https://api.github.com/x?page=2>; rel="next"' } }) } : null);
  let more = false;
  const { src, GB } = connect(gh);
  await src.cycle();
  const asked = () => gh.calls.filter((c) => /issues(\/comments)?\?.*sort=created/.test(c)).length;
  const token = src.token;
  src.token = '';
  assert.equal(await src.syncReplies(), false, 'sin token no gasta la cuota');
  assert.equal(asked(), 0);
  src.token = token || 'ghp_x';
  assert.deepEqual(await Promise.all([src.syncReplies(), src.syncReplies()]), [true, false]);
  assert.equal(asked(), 2);
  assert.deepEqual(JSON.parse(JSON.stringify(src.data.replies.rows)).map((r) => [r.number, r.wait && Math.round(r.wait / H)]), [[1, 10], [2, 30], [3, null], [7, null]]);
  const view = () => JSON.parse(JSON.stringify(GB.health.compute(src.data, [], now).replies));
  const v = view();
  assert.deepEqual([v.total, v.open, Math.round(v.median / H)], [4, 2, 30], 'la mitad de todos, no la mediana de los contestados');
  assert.ok(Math.abs(v.from - (now - 90 * 24 * H)) < 6e4, 'como mucho, 90 días');
  // con la página de comentarios llena, solo los issues abiertos después del comentario más viejo que se tiene
  const again = () => ((src.lastPoll.replies = 0), src.syncReplies());
  comments = Array.from({ length: 100 }, (_, i) => comment(7, 39 - i * 0.01, 'ana'));
  comments[99] = comment(2, 85, 'ana');
  await again();
  assert.deepEqual(JSON.parse(JSON.stringify(src.data.replies.rows)).map((r) => r.number), [3, 7]);
  // lo mismo con la de issues, aunque llegue con menos de 100: lo dice Link. Más de la mitad sin respuesta: no hay mediana
  issues = [issue(1, 100), issue(2, 90), issue(3, 80), issue(7, 40)];
  comments = [comment(1, 60, 'ana')];
  more = true;
  await again();
  assert.deepEqual([Math.round((now - view().from) / H), view().total, view().open, view().median], [100, 4, 3, null]);
  more = false;
  // la cuenta de un bot, aunque su nombre no lo diga
  issues = [issue(1, 100)];
  comments = [comment(1, 90, 'robot', 'Bot')];
  await again();
  assert.equal(view().open, 1);
  issues = [issue(4, 1, { author_association: 'OWNER' })];
  await again();
  assert.equal(view(), null, 'sin issues de gente de afuera, la sección no sale');
  issues = { message: 'x' };
  await again();
  assert.deepEqual(view(), { state: 'error' });
  src.data.replies = null;
  src.host = 'gitlab';
  assert.equal(await src.syncReplies(), false);
});

test('un fork frente a su original (ítem 318): cuánto va por delante y por detrás, y el enlace a lo que le falta', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  let parent = { owner: { login: 'Original' }, name: 'base', default_branch: 'release/2' };
  let reply = { body: { ahead_by: 3, behind_by: 12 } };
  const asked = () => gh.calls.filter((c) => c.includes('/compare/'));
  gh.override = (path) => {
    if (path.includes('/compare/')) return reply;
    return path === '/repos/o/r' ? { body: { name: 'r', owner: { login: 'o' }, default_branch: 'main', html_url: 'https://github.com/o/r', fork: true, ...(parent && { parent }) } } : null;
  };
  const { src, GB } = connect(gh);
  await src.cycle();
  assert.deepEqual(asked(), [], 'solo al abrir la salud');
  assert.deepEqual(await Promise.all([src.syncOrigin(), src.syncOrigin()]), [true, false]);
  assert.equal(asked().length, 1);
  assert.match(asked()[0], /\/compare\/Original%3Arelease%2F2\.\.\.o%3Amain\?per_page=1&page=2$/);
  const view = () => GB.health.compute(src.data, [], Date.now()).origin && { ...GB.health.compute(src.data, [], Date.now()).origin };
  assert.deepEqual(view(), { state: 'ok', base: 'Original/base:release/2', ahead: 3, behind: 12, missing: 'https://github.com/o/r/compare/main...Original%3Arelease%2F2' });
  const again = (r) => ((reply = r), (src.lastPoll.origin = 0), src.syncOrigin());
  await again({ body: { ahead_by: 0, behind_by: 0 } });
  assert.equal(view().missing, null, 'al día: nada que ver');
  await again({ body: { message: 'sin las cifras' } });
  assert.deepEqual(view(), { state: 'error' });
  await again({ status: 404, body: { message: 'Not Found' } });
  assert.equal(view(), null, 'historias que no se pueden comparar: la sección no sale');
  // del mismo dueño, `USUARIO:rama` no dice cuál de los dos; sin original (borrado o privado) o en otro servicio, tampoco se pregunta
  const n = asked().length;
  src.data.origin = null;
  src.data.repo.parent = { owner: 'O', name: 'base', branch: 'main' };
  assert.equal(await src.syncOrigin(), false);
  parent = null;
  const { src: suelto } = connect(gh);
  await suelto.cycle();
  assert.equal(suelto.data.repo.parent, null);
  assert.equal(await suelto.syncOrigin(), false);
  src.data.repo.parent = { owner: 'x', name: 'base', branch: 'main' };
  src.host = 'gitlab';
  assert.equal(await src.syncOrigin(), false);
  assert.equal(asked().length, n);
});

test('lo que más pide la gente (ítem 315): los issues con más 👍, y sin cuota de búsqueda no se corta lo demás', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const issue = (number, up, extra = {}) => ({ number, title: ` Pedido  ${number} `, created_at: '2026-01-01T00:00:00Z', reactions: { '+1': up }, html_url: 'https://evil.example/x', ...extra });
  let reply = { body: { total_count: 9, items: [issue(3, 2), issue(4, 40), issue(5, 0), issue(6, 7, { pull_request: {} }), issue('x', 9), issue(7, 1, { reactions: undefined }), null] } };
  gh.override = (path) => (path.startsWith('/search/issues') ? reply : null);
  const { src, GB } = connect(gh);
  await src.cycle();
  assert.deepEqual(await Promise.all([src.syncWanted(), src.syncWanted()]), [true, false]);
  const asked = gh.calls.filter((c) => c.includes('/search/'));
  assert.equal(asked.length, 1);
  assert.equal(decodeURIComponent(asked[0]), '/search/issues?q=repo:o/r is:issue is:open&sort=reactions-+1&order=desc&per_page=5');
  const view = () => plain(GB.health.compute(src.data, [], Date.now()).wanted);
  assert.deepEqual(view().rows.map((r) => [r.number, r.title, r.up, r.url]), [[4, 'Pedido 4', 40, 'https://github.com/o/r/issues/4'], [3, 'Pedido 3', 2, 'https://github.com/o/r/issues/3']]);
  const again = (r) => ((reply = r), (src.lastPoll.wanted = 0), src.syncWanted());
  const core = src.rate;
  const sinCuota = { status: 403, headers: { 'x-ratelimit-limit': '10', 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.ceil(Date.now() / 1000) + 60), 'x-ratelimit-resource': 'search' }, body: { message: 'API rate limit exceeded' } };
  assert.equal(await again(sinCuota), false);
  assert.equal(view().rows.length, 2, 'la lista de antes sigue');
  src.data.wanted = null;
  await again(sinCuota);
  assert.deepEqual(view(), { state: 'error' });
  assert.deepEqual(src.rate, core, 'la cuota de búsqueda no se confunde con la del grafo');
  await again({ body: { items: [issue(5, 0)] } });
  assert.equal(view(), null, 'ninguno con 👍: la sección no sale');
  // la búsqueda no sigue los renombres: se pregunta por el nombre vigente. Un 422 (el token no puede buscar ahí) esconde la sección
  src.data.repo = { ...src.data.repo, owner: 'nuevo', name: 'otro' };
  await again({ status: 422, body: { message: 'Validation Failed' } });
  assert.match(decodeURIComponent(gh.calls.at(-1)), /q=repo:nuevo\/otro is:issue/);
  assert.equal(src.data.wanted.state, 'none');
  src.host = 'codeberg';
  src.data.wanted = null;
  assert.equal(await src.syncWanted(), false);
});

/* Los issues abiertos para una hoja de cálculo (ítem 330): se piden al pulsar, por páginas y sin los PRs. */
test('los issues abiertos (ítem 330): dos páginas sin token, cinco con token, sin PRs ni repetidos, y dice si quedaron más', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  let last = 9;
  const issue = (number, extra = {}) => ({ number, title: `Issue ${number}`, user: { login: 'ana' }, labels: [{ name: 'bug' }, 'suelta'], assignees: [{ login: 'beto' }], milestone: { title: 'v2' }, comments: 3, reactions: { '+1': 5 }, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-02T00:00:00Z', html_url: 'https://evil.example/x', ...extra });
  gh.override = (path) => {
    const m = /^\/repos\/o\/r\/issues\?state=open&sort=updated&direction=desc&per_page=100&page=(\d)$/.exec(path);
    if (!m) return null;
    const p = +m[1];
    return { body: p === last ? [issue(1), issue(1000, { pull_request: {} })] : Array.from({ length: 100 }, (_, i) => issue(p * 100 + i - (p > 1 ? 1 : 0))) }; // el último de una página vuelve en la siguiente
  };
  const { src } = connect(gh);
  await src.cycle();
  const asked = () => gh.calls.filter((c) => c.includes('/issues?')).length;
  const before = asked();
  let got = await src.openIssueList();
  assert.deepEqual([asked() - before, got.list.length, got.more], [2, 199, true]);
  assert.deepEqual(plain(got.list[0]), { number: 100, title: 'Issue 100', author: 'ana', labels: ['bug', 'suelta'], assignees: ['beto'], milestone: 'v2', comments: 3, up: 5, created: Date.UTC(2026, 0, 1), updated: Date.UTC(2026, 0, 2), url: 'https://github.com/o/r/issues/100' });
  last = 1;
  got = await src.openIssueList();
  assert.deepEqual([got.list.map((i) => i.number).join(), got.more], ['1', false], 'el PR no cuenta y no hay otra página');
  src.token = 'ghp_x';
  last = 9;
  const antes = asked();
  got = await src.openIssueList();
  assert.deepEqual([asked() - antes, got.list.length, got.more], [5, 499, true]);
  gh.override = (path) => (path.includes('/issues?') ? { status: 500, body: {} } : null);
  await assert.rejects(src.openIssueList());
  // si falla la segunda página queda lo de la primera; una página llena que es la última lo dice en Link; sin issues en el repo, ninguno
  const llena = Array.from({ length: 100 }, (_, i) => issue(i + 1));
  gh.override = (path) => (!path.includes('/issues?') ? null : path.endsWith('page=1') ? { body: llena } : { status: 500, body: {} });
  got = await src.openIssueList();
  assert.deepEqual([got.list.length, got.more], [100, true]);
  gh.override = (path) => (path.includes('/issues?') ? { body: llena, headers: { link: '<https://api.github.com/x?page=1>; rel="first"' } } : null);
  got = await src.openIssueList();
  assert.deepEqual([got.list.length, got.more], [100, false]);
  gh.override = (path) => (path.includes('/issues?') ? { status: 410, body: { message: 'Issues are disabled for this repo' } } : null);
  assert.deepEqual(plain(await src.openIssueList()), { list: [], more: false });
  src.host = 'codeberg';
  assert.equal(src.givesIssueList(), false);
});

/* El avance de los issues con sub-issues (ítem 314): una consulta al abrir la salud, y otra al abrir cada fila. */
test('issues con sub-issues (ítem 314): cuántos lleva cerrados cada uno, y sus sub-issues solo al pedirlos', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const issue = (number, summary, extra = {}) => ({ number, title: `Issue  ${number}\n`, state: 'open', body: 'secreta', sub_issues_summary: summary, ...extra });
  let reply = { body: [issue(9, { total: 8, completed: 3 }), issue(8, { total: 0, completed: 0 }), issue(7, null), issue(6, { total: 2, completed: 5 }), issue(5, { total: 1, completed: 0 }, { pull_request: {} }), null] };
  gh.override = (path) => (path.startsWith('/repos/o/r/issues?state=open&sort=updated') ? reply : path.startsWith('/repos/o/r/issues/9/sub_issues') ? { body: [issue(11, null, { state: 'closed' }), issue(10, null), issue(3, null, { repository_url: 'https://api.github.com/repos/o/otro' }), { number: 'x' }] } : null);
  const { src, GB } = connect(gh);
  await src.cycle();
  const asked = () => gh.calls.filter((c) => c.includes('/issues'));
  assert.deepEqual(await Promise.all([src.syncParents(), src.syncParents()]), [true, false]);
  const view = () => plain(GB.health.compute(src.data, [], Date.now()).parents);
  assert.deepEqual(view(), { state: 'ok', total: 2, more: false, url: null, rows: [
    { number: 9, title: 'Issue 9', total: 8, closed: 3, pct: 38, url: 'https://github.com/o/r/issues/9', subs: null },
    { number: 6, title: 'Issue 6', total: 2, closed: 2, pct: 100, url: 'https://github.com/o/r/issues/6', subs: null },
  ] });
  assert.equal(asked().length, 1, 'los sub-issues no se piden solos');
  assert.equal(await src.syncSubs(9), true);
  assert.equal(await src.syncSubs(9), false, 'otra vez, no');
  assert.deepEqual(view().rows[0].subs.list.map((s) => [s.number, s.closed, s.url]), [[10, false, 'https://github.com/o/r/issues/10'], [3, false, 'https://github.com/o/otro/issues/3'], [11, true, 'https://github.com/o/r/issues/11']]);
  assert.ok(!/secreta/.test(JSON.stringify([src.data.parents, src.data['subs:9']])), 'solo queda lo que se muestra');
  const again = (r) => ((reply = r), (src.lastPoll.parents = 0), src.syncParents());
  await again({ body: Array.from({ length: 100 }, (_, i) => issue(200 - i, { total: 1, completed: 0 })) });
  assert.deepEqual([view().rows.length, view().total, view().more, view().url], [8, 100, true, 'https://github.com/o/r/issues']);
  await again({ body: { message: 'x' } });
  assert.deepEqual(view(), { state: 'error' });
  await again({ body: [issue(8, { total: 0 })] });
  assert.equal(view(), null, 'ninguno: la sección no sale');
  // si la consulta de una fila falla lo dice y se puede repetir; un 404 no se repite; sin cuota no queda nada a medias
  gh.override = (path) => (/\/issues\/\d+\/sub_issues/.test(path) ? sub : null);
  let sub = { status: 500, body: {} };
  assert.equal(await src.syncSubs(8), true);
  assert.equal(src.data['subs:8'].state, 'error');
  sub = { body: [issue(12, null, { state: 'closed' })] };
  assert.equal(await src.syncSubs(8), true);
  assert.equal(src.data['subs:8'].list.length, 1);
  sub = { status: 404, body: {} };
  await src.syncSubs(7);
  assert.equal(src.data['subs:7'].state, 'none');
  assert.equal(await src.syncSubs(7), false);
  sub = { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.ceil(Date.now() / 1000) + 60) }, body: { message: 'API rate limit exceeded' } };
  await assert.rejects(src.syncSubs(6), (err) => err.kind === 'rate');
  assert.equal(src.data['subs:6'], undefined);
  src.data.parents = { state: 'ok', more: false, list: [{ number: 1, title: 'x', total: 200, closed: 199 }] };
  assert.equal(view().rows[0].pct, 99, '100 % es cuando no falta ninguno');
  src.host = 'gitlab';
  src.data.parents = null;
  assert.equal(await src.syncParents(), false);
  assert.equal(await src.syncSubs(4), false);
});

/* Issues para empezar a contribuir (ítem 272): los de la etiqueta «good first issue», al abrir la salud de un repo público. */
test('issues para empezar (ítem 272): los más nuevos con la etiqueta, sin los PRs que mezcla la API y con el enlace armado con el repo', async () => {
  const gh = fakeGitHub();
  gh.repo = { ...gh.repo, private: false };
  gh.push('main', 'a1');
  const issue = (number, extra = {}) => ({ number, title: `Issue  ${number}\n`, created_at: '2026-01-01T00:00:00Z', html_url: 'https://evil.example/x', body: 'secreta', ...extra });
  let reply = { body: [issue(30, { pull_request: {} }), ...Array.from({ length: 10 }, (_, i) => issue(29 - i)), issue('x'), issue(3, { title: ' ' }), null] };
  gh.override = (path) => (path.includes('/issues?labels=') ? reply : null);
  const asked = () => gh.calls.filter((c) => c.includes('/issues?labels='));
  const { src, errors, GB } = connect(gh);
  assert.equal(await src.syncStarters(), false, 'antes de saber si es público no pregunta');
  await src.cycle();
  assert.deepEqual(asked(), [], 'sin abrir la salud no se consulta');
  assert.deepEqual(await Promise.all([src.syncStarters(), src.syncStarters()]), [true, false]);
  assert.deepEqual(asked(), ['/repos/o/r/issues?labels=good%20first%20issue&state=open&sort=created&direction=desc&per_page=50']);
  const view = () => plain(GB.health.compute(src.data, [], Date.now()).starters);
  const v = view();
  assert.deepEqual([v.rows.length, v.total, v.more], [8, 10, false]);
  assert.deepEqual(v.rows[0], { number: 29, title: 'Issue 29', created: Date.parse('2026-01-01T00:00:00Z'), url: 'https://github.com/o/r/issues/29' });
  assert.equal(v.url, 'https://github.com/o/r/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22');
  assert.ok(!/secreta|evil/.test(JSON.stringify(src.data.starters)), 'solo queda lo que se muestra');
  const again = (r) => ((reply = r), (src.lastPoll.starters = 0), src.syncStarters());
  await again({ body: Array.from({ length: 50 }, (_, i) => issue(100 - i)) });
  assert.equal(view().more, true, 'una página llena: puede haber más');
  await again({ body: { message: 'x' } });
  assert.deepEqual(view(), { state: 'error' });
  assert.equal(errors.length, 0);
  // un título largo se corta con «…» y sin partir un emoji
  await again({ body: [issue(5, { title: '🌱'.repeat(200) })] });
  assert.equal(view().rows[0].title, '🌱'.repeat(119) + '…');
  // una página llena de PRs: no se sabe si hay, y queda el enlace a todos
  await again({ body: Array.from({ length: 50 }, (_, i) => issue(100 - i, { pull_request: {} })) });
  assert.deepEqual([view().rows.length, view().total, view().more], [0, 0, true]);
  // con los issues desactivados (410) no muestra nada ni vuelve a preguntar
  await again({ status: 410, body: { message: 'Issues are disabled for this repo' } });
  assert.equal(view(), null);
  src.lastPoll.starters = 0;
  assert.equal(await src.syncStarters(), false);
  src.data.starters = null;
  // ninguno, o solo PRs: no muestra nada
  await again({ body: [issue(30, { pull_request: {} })] });
  assert.equal(view(), null);
  src.data.starters = null;
  src.lastPoll.starters = 0;
  src.data.repo.private = true;
  assert.equal(await src.syncStarters(), false, 'un repo privado no se consulta');
  src.data.repo.private = false;
  src.host = 'gitea';
  assert.equal(await src.syncStarters(), false, 'ni una fuente que hereda de esta');
});

/* Perfil de comunidad (ítem 262): /community/profile, solo al abrir la salud y solo de un repo público de GitHub. */

test('perfil de comunidad (ítem 262): una consulta al pedirla, qué archivos tiene y cuáles le faltan; privado, de un fork o de otra fuente, nada', async () => {
  const gh = fakeGitHub();
  gh.repo = { ...gh.repo, private: false };
  gh.push('main', 'a1');
  const file = { url: 'https://api.github.com/x', html_url: 'https://github.com/o/r/blob/main/X' };
  let reply = { body: { health_percentage: 57, description: 'secreta', files: { readme: file, license: { key: 'mit' }, contributing: null, code_of_conduct: null, code_of_conduct_file: file, issue_template: null } } };
  gh.override = (path) => (path.includes('/community/') ? reply : null);
  const asked = () => gh.calls.filter((c) => c.includes('/community/'));
  const { src, errors, GB } = connect(gh);
  assert.equal(await src.syncCommunity(), false, 'antes de saber si es público no pregunta');
  await src.cycle();
  assert.deepEqual(asked(), [], 'sin abrir la salud no se consulta');
  const both = await Promise.all([src.syncCommunity(), src.syncCommunity()]);
  assert.deepEqual(both, [true, false], 'dos a la vez, una consulta');
  assert.deepEqual(asked(), ['/repos/o/r/community/profile']);
  const view = () => plain(GB.health.compute(src.data, [], Date.now()).community);
  assert.deepEqual(view(), { state: 'ok', pct: 57, has: ['readme', 'license', 'code_of_conduct'], missing: ['contributing', 'issue_template', 'pull_request_template'], url: 'https://github.com/o/r/community' });
  assert.ok(!JSON.stringify(src.data.community).includes('secreta'), 'solo queda lo que se muestra');
  assert.equal(await src.syncCommunity(), false, 'otra apertura antes de 15 minutos no pregunta');
  const again = (r) => ((reply = r), (src.lastPoll.community = 0), src.syncCommunity());
  for (const [what, r] of [['un 500', { status: 500, body: {} }], ['sin porcentaje', { body: { files: {} } }], ['fuera de escala', { body: { health_percentage: 400, files: {} } }], ['sin archivos', { body: { health_percentage: 40 } }]]) {
    assert.equal(await again(r), true, what);
    assert.deepEqual(view(), { state: 'error' }, what);
  }
  assert.equal(errors.length, 0, 'nada de esto es un error del grafo');
  for (const status of [404, 403]) {
    src.data.community = null;
    assert.equal(await again({ status, body: { message: 'x' } }), true);
    assert.equal(view(), null, `un ${status} (un fork) no muestra nada`);
    const n = asked().length;
    src.lastPoll.community = 0;
    assert.equal(await src.syncCommunity(), false, 'ni se vuelve a preguntar');
    assert.equal(asked().length, n);
  }
  src.data.community = null;
  const n = asked().length;
  src.data.repo.private = true;
  assert.equal(await src.syncCommunity(), false, 'un repo privado no se consulta');
  src.data.repo.private = false;
  src.data.repo.fork = true;
  assert.equal(await src.syncCommunity(), false, 'ni un fork: GitHub no da su perfil');
  src.data.repo.fork = false;
  await assert.rejects(again({ status: 403, headers: { 'x-ratelimit-remaining': '0' }, body: { message: 'API rate limit exceeded' } }), (e) => e.kind === 'rate');
  assert.equal(src.data.community, null, 'la cuota agotada no cambia nada');
  src.host = 'gitlab';
  assert.equal(await src.syncCommunity(), false, 'una fuente que hereda de esta tampoco');
  assert.equal(asked().length, n + 1);
});

/* Cuánto tarda el CI (ítem 259): /actions/runs de la rama por defecto, solo al abrir la salud. */

const CI_RUNS = '/repos/o/r/actions/runs?branch=main&status=completed&exclude_pull_requests=true&per_page=100';
const ciAsked = (gh) => gh.calls.filter((c) => c.includes('/actions/runs'));
/** Una corrida como la da la API, `min` minutos después de empezar su último intento. */
const ciRun = (id, name, min, extra = {}) => ({ id: Math.random(), workflow_id: id, name, event: 'push', conclusion: 'success', created_at: '2026-10-01T00:00:00Z', run_started_at: '2026-10-02T00:00:00Z', updated_at: new Date(Date.parse('2026-10-02T00:00:00Z') + min * 60000).toISOString(), repository: { full_name: 'o/r', description: 'relleno' }, ...extra });

test('cuánto tarda el CI (ítem 259): una consulta al abrir la salud, por workflow, la mediana de las últimas y la de las anteriores', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  let reply = {
    body: {
      workflow_runs: [
        ...[12, 10, 14, 11].map((m) => ciRun(1, 'CI', m)), // las más nuevas
        ...[5, 6, 7].map((m) => ciRun(1, 'CI', m)),
        ciRun(1, 'CI', 900, { event: 'pull_request' }), // la rama main de un fork
        ciRun(1, 'CI', 900, { event: 'pull_request_target' }),
        ciRun(9, 'npm_and_yarn in /. - Update #1', 900, { event: 'dynamic' }), // lo arma GitHub
        ciRun(1, 'CI', 900, { conclusion: 'failure' }),
        ciRun(1, 'CI', -5), // terminó antes de empezar
        ciRun(1, 'CI', 1, { updated_at: null }),
        ciRun(2, 'Lint  \n x', 0.5),
        ciRun(2, 'Lint x', 1.5),
        ciRun(3, '', 3), // sin nombre
        ciRun('4', 'raro', 3),
        ciRun(5, 'Release', 40, { run_started_at: undefined, created_at: '2026-10-02T00:10:00Z' }), // sin run_started_at: desde que se creó
        null,
      ],
    },
  };
  gh.override = (path) => (path.includes('/actions/runs') ? reply : null);
  const { src, errors, GB } = connect(gh); // sin token
  await src.cycle();
  assert.deepEqual(ciAsked(gh), [], 'sin abrir la salud no se consulta');
  assert.equal(await src.syncCiTimes(), true);
  assert.deepEqual(ciAsked(gh), [CI_RUNS]);
  const view = () => plain(GB.health.compute(src.data, [], Date.now()).ciTimes);
  const min = (r) => [r.name, r.median / 6e4, r.before == null ? null : r.before / 6e4];
  assert.deepEqual(view().rows.map(min), [['Release', 30, null], ['CI', 11.5, 6], ['Lint x', 1, null]], 'el más lento primero; con menos de 3 a cada lado no se compara');
  const d = plain(src.data.ciTimes);
  assert.ok(!/relleno|full_name/.test(JSON.stringify([d, plain([...src.etags.values()])])), 'la página de corridas no queda guardada');
  assert.equal(await src.syncCiTimes(), false, 'otra apertura antes de 15 minutos no vuelve a preguntar');
  src.lastPoll.ciTimes = Date.now() - 16 * 60000;
  const both = await Promise.all([src.syncCiTimes(), src.syncCiTimes()]);
  assert.deepEqual(both, [true, false], 'dos aperturas seguidas: una sola consulta en vuelo');
  assert.deepEqual(plain(src.data.ciTimes), d, 'el 304 deja lo mismo');
  // más de 5 workflows: los 5 más lentos y cuántos quedan
  src.lastPoll.ciTimes = Date.now() - 16 * 60000;
  reply = { body: { workflow_runs: Array.from({ length: 7 }, (_, i) => ciRun(i + 1, `W${i + 1}`, i + 1)) } };
  await src.syncCiTimes();
  assert.deepEqual([view().rows.map((r) => r.name), view().hidden], [['W7', 'W6', 'W5', 'W4', 'W3'], 2]);
  // un fallo se dice y se reintenta; sin corridas, nada
  for (const bad of [{ status: 500, body: {} }, { body: [] }]) {
    src.lastPoll.ciTimes = Date.now() - 16 * 60000;
    reply = bad;
    assert.equal(await src.syncCiTimes(), true);
    assert.deepEqual(view(), { state: 'error', branch: 'main' });
  }
  reply = { body: { workflow_runs: [] } };
  assert.equal(await src.syncCiTimes(), true, 'tras un fallo, la próxima apertura pregunta enseguida');
  assert.equal(view(), null);
  src.lastPoll.ciTimes = Date.now() - 16 * 60000;
  reply = { status: 403, body: { message: 'API rate limit exceeded for user ID 1.' }, headers: { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + 600) } };
  await assert.rejects(src.syncCiTimes(), (err) => err.kind === 'rate');
  assert.equal(src.data.ciTimes.state, 'ok', 'la cuota no cambia nada');
  // el corte: con 5 no se compara; con 25, las 10 nuevas y las 10 siguientes
  const cut = (runs) => plain(GB.health.compute({ ...src.data, ciTimes: { state: 'ok', branch: 'main', list: [{ name: 'CI', runs }] } }, [], Date.now()).ciTimes.rows[0]);
  assert.deepEqual(cut([1, 1, 1, 9, 9]), { name: 'CI', median: 1, before: null, n: 5 });
  assert.deepEqual(cut([1, 1, 1, 9, 9, 9]), { name: 'CI', median: 1, before: 9, n: 3 });
  assert.deepEqual(cut([...Array(10).fill(2), ...Array(10).fill(5), ...Array(5).fill(99)]), { name: 'CI', median: 2, before: 5, n: 10 });
  // si cambia la rama por defecto, lo de la vieja no vale: pregunta por la nueva aunque no hayan pasado 15 minutos
  src.lastPoll.ciTimes = Date.now();
  src.data.repo.defaultBranch = 'trunk/a';
  reply = { body: { workflow_runs: [ciRun(1, 'CI', 3)] } };
  assert.equal(await src.syncCiTimes(), true);
  assert.equal(ciAsked(gh).at(-1), CI_RUNS.replace('main', 'trunk%2Fa'));
  assert.equal(view().branch, 'trunk/a');
  assert.equal(errors.length, 0, 'el grafo no se entera');
});

test('cuánto falla el CI (ítem 277): qué parte de las últimas corridas falló y cuántas pasaron al repetirse, de la misma consulta', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const bad = (id, name, conclusion = 'failure', extra = {}) => ciRun(id, name, 2, { conclusion, ...extra });
  let runs = [
    ciRun(1, 'CI', 10), bad(1, 'CI'), ciRun(1, 'CI', 10, { run_attempt: 2 }), bad(1, 'CI', 'timed_out', { run_attempt: 3 }),
    bad(1, 'CI', 'cancelled'), bad(1, 'CI', 'skipped'), bad(1, 'CI', 'action_required'), bad(1, 'CI', null), // no dicen nada del código
    bad(1, 'CI', 'failure', { event: 'pull_request' }), bad(9, 'pages', 'failure', { event: 'dynamic' }),
    bad(2, 'Roto', 'startup_failure'), // siempre falla: no tiene cuánto tarda, pero sí cuánto falla
    ciRun(3, 'Lint', 1, { run_attempt: 2 }), ciRun(3, 'Lint', 1),
    bad(4, '.github/workflows/docs.yml', 'startup_failure'), ciRun(4, 'Docs', 1), ciRun(4, 'Docs', -5), // con las fechas mal, igual terminó bien
  ];
  gh.override = (path) => (path.includes('/actions/runs') ? { body: { workflow_runs: runs } } : null);
  const { src, GB } = connect(gh);
  await src.cycle();
  const health = () => plain(GB.health.compute(src.data, [], Date.now()));
  assert.equal(health().ciFails, null, 'sin consulta, nada');
  await src.syncCiTimes();
  assert.equal(ciAsked(gh).length, 1, 'una sola consulta para las dos cosas');
  assert.deepEqual(health().ciFails, {
    branch: 'main', runs: 10, hidden: 0,
    rows: [
      { name: 'Roto', failed: 1, total: 1, rate: 1, retried: 0 },
      { name: 'CI', failed: 2, total: 4, rate: 0.5, retried: 1 },
      { name: 'Docs', failed: 1, total: 3, rate: 1 / 3, retried: 0 },
      { name: 'Lint', failed: 0, total: 2, rate: 0, retried: 1 },
    ],
  });
  assert.deepEqual(health().ciTimes.rows.map((r) => r.name), ['CI', 'Lint', 'Docs']);
  const next = async (list) => {
    runs = list;
    src.lastPoll.ciTimes = 0;
    await src.syncCiTimes();
    return health();
  };
  assert.deepEqual((await next([ciRun(1, 'CI', 3), ciRun(2, 'Lint', 1)])).ciFails, { branch: 'main', runs: 2, rows: [], hidden: 0 }, 'nada falló: se puede decir');
  const many = await next(Array.from({ length: 7 }, (_, i) => bad(i + 1, `W${i}`)));
  assert.deepEqual([many.ciFails.rows.length, many.ciFails.hidden, many.ciTimes], [5, 2, null], 'si todo falla, no hay cuánto tarda');
  assert.equal((await next([])).ciFails, null);
  gh.override = (path) => (path.includes('/actions/runs') ? { status: 500, body: {} } : null);
  src.lastPoll.ciTimes = 0;
  await src.syncCiTimes();
  assert.deepEqual([health().ciFails, health().ciTimes.state], [null, 'error'], 'el fallo se dice una sola vez');
});

test('cuánto tarda el CI: sin permiso o sin Actions no sale ni insiste, y solo pregunta GitHub', async () => {
  for (const status of [403, 404]) {
    const gh = fakeGitHub();
    gh.push('main', 'a1');
    gh.override = (path) => (path.includes('/actions/runs') ? { status, body: { message: 'Resource not accessible by personal access token' } } : null);
    const { src, GB } = connect(gh, 'tok');
    await src.cycle();
    assert.equal(await src.syncCiTimes(), true);
    assert.equal(GB.health.compute(src.data, [], Date.now()).ciTimes, null);
    src.lastPoll.ciTimes = 0;
    assert.equal(await src.syncCiTimes(), false);
    assert.equal(ciAsked(gh).length, 1);
    src.data.ciTimes = null;
    src.host = 'local';
    assert.equal(await src.syncCiTimes(), false, 'una fuente que hereda de esta no sale a la red');
    assert.equal(ciAsked(gh).length, 1);
  }
});

/* Discusiones sin respuesta (ítem 238): GraphQL `repository.discussions(answered: false)`, solo al abrir la salud y con
   token, y solo lo que muestra la salud. */

/** Una discusión como la da GraphQL, con lo que la consulta no pide pero un servidor podría mandar igual. */
const discussion = (n, extra = {}) => ({
  number: n,
  title: `Pregunta ${n}`,
  createdAt: new Date(Date.now() - (100 - n) * DAY).toISOString(),
  closed: false,
  isAnswered: false,
  category: { name: 'Q&A', isAnswerable: true },
  body: 'el texto entero de la discusión',
  author: { login: 'quien-pregunta' },
  ...extra,
});
const isDiscussions = (path, opts) => path === '/graphql' && /discussions\(/.test(JSON.parse(opts?.body || '{}').query || '');

test('discusiones sin respuesta: una consulta GraphQL al abrir la salud, con token; las de preguntas, la más vieja primero, y solo lo que se muestra', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const now = Date.now();
  const iso = (ms) => new Date(ms).toISOString();
  let reply = {
    hasDiscussionsEnabled: true,
    discussions: {
      pageInfo: { hasNextPage: false },
      nodes: [
        discussion(30, { createdAt: iso(now - 2 * DAY), category: { name: 'Ayuda', isAnswerable: true } }),
        discussion(4, { createdAt: iso(now - 40 * DAY) }),
        discussion(9, { createdAt: iso(now - 30 * DAY), category: { name: 'Anuncios', isAnswerable: false } }), // un anuncio no espera respuesta
        discussion(10, { createdAt: iso(now - 20 * DAY), closed: true }), // cerrada: ya no espera
        discussion(11, { createdAt: iso(now - 19 * DAY), isAnswered: true }), // respondida aunque llegue
        discussion(12, { createdAt: iso(now - 18 * DAY), title: '  <img src=x onerror=alert(1)>\n  con\tespacios ', category: { name: '  Preguntas\n y  respuestas ', isAnswerable: true } }),
        discussion(13, { createdAt: 'no es una fecha' }),
        discussion(14, { title: '   ' }), // sin título: se salta
        discussion(2.5), // sin número entero: se salta
        discussion(15, { category: null }), // sin categoría: no se sabe si espera respuesta
        discussion(16, { createdAt: iso(now - 10 * DAY) }),
        discussion(17, { createdAt: iso(now - 5 * DAY) }),
        null,
      ],
    },
  };
  const sent = [];
  gh.override = (path, opts) => {
    if (!isDiscussions(path, opts)) return null;
    sent.push(JSON.parse(opts.body));
    return { body: { data: { repository: reply } } };
  };
  const { src, errors, GB } = connect(gh, 'tok');
  await src.cycle();
  assert.equal(sent.length, 0, 'sin abrir la salud no se consulta');
  assert.equal(await src.syncDiscussions(), true);
  assert.equal(sent.length, 1, 'una consulta');
  assert.match(sent[0].query, /discussions\(first: 100, answered: false, states: \[OPEN\], orderBy: \{ field: CREATED_AT, direction: ASC \}\)/, 'las abiertas sin respuesta, de la más vieja a la más nueva, 100 por página');
  assert.deepEqual([sent[0].variables.owner, sent[0].variables.name], ['o', 'r']);
  assert.equal(errors.length, 0);
  const d = plain(src.data.discussions);
  assert.deepEqual(d.list.map((x) => x.number), [4, 12, 16, 17, 30], 'las cinco más viejas de preguntas, abiertas y sin respuesta');
  assert.equal(d.total, 6, 'seis esperan respuesta (la 13, sin fecha, va al final)');
  assert.equal(d.more, false);
  assert.deepEqual(d.list[1], { number: 12, title: '<img src=x onerror=alert(1)> con espacios', category: 'Preguntas y respuestas', created: now - 18 * DAY }, 'título y categoría en una línea');
  const saved = JSON.stringify(d);
  assert.ok(!/texto entero|quien-pregunta|Anuncios/.test(saved), `ni el texto ni quién la abrió quedan en la página: ${saved}`);
  const v = plain(GB.health.compute(src.data, [], now).discussions);
  assert.equal(v.state, 'ok');
  assert.deepEqual([v.total, v.more, v.rows.length], [6, false, 5]);
  assert.equal(v.rows[0].url, 'https://github.com/o/r/discussions/4', 'el enlace sale del repo');
  assert.equal(await src.syncDiscussions(), false, 'otra apertura antes de 15 minutos no vuelve a preguntar');
  src.lastPoll.discussions = Date.now() - 16 * 60000;
  const [a, b] = await Promise.all([src.syncDiscussions(), src.syncDiscussions()]);
  assert.deepEqual([a, b], [true, false], 'dos aperturas seguidas: una sola consulta en vuelo');
  assert.equal(sent.length, 2);
  // más de una página: lo dice
  src.lastPoll.discussions = Date.now() - 16 * 60000;
  reply = { hasDiscussionsEnabled: true, discussions: { pageInfo: { hasNextPage: true }, nodes: Array.from({ length: 100 }, (_, i) => discussion(i + 1)) } };
  assert.equal(await src.syncDiscussions(), true);
  const many = plain(GB.health.compute(src.data, [], now).discussions);
  assert.deepEqual([many.total, many.more, many.rows.map((r) => r.number)], [100, true, [1, 2, 3, 4, 5]]);
  // ninguna sin respuesta: la sección lo dice
  src.lastPoll.discussions = Date.now() - 16 * 60000;
  reply = { hasDiscussionsEnabled: true, discussions: { pageInfo: { hasNextPage: false }, nodes: [discussion(1, { isAnswered: true })] } };
  assert.equal(await src.syncDiscussions(), true);
  assert.deepEqual(plain(GB.health.compute(src.data, [], now).discussions), { state: 'ok', rows: [], total: 0, more: false });
  // una página entera de anuncios con otra detrás: no se sabe cuántas esperan, y la sección no dice «ninguna»
  src.lastPoll.discussions = Date.now() - 16 * 60000;
  reply = { hasDiscussionsEnabled: true, discussions: { pageInfo: { hasNextPage: true }, nodes: [discussion(1, { category: { name: 'Anuncios', isAnswerable: false } })] } };
  assert.equal(await src.syncDiscussions(), true);
  assert.equal(GB.health.compute(src.data, [], now).discussions, null);
  // las discusiones desactivadas: la sección no sale y no vuelve a preguntar
  src.lastPoll.discussions = Date.now() - 16 * 60000;
  reply = { hasDiscussionsEnabled: false, discussions: { pageInfo: { hasNextPage: false }, nodes: [] } };
  assert.equal(await src.syncDiscussions(), true);
  assert.deepEqual(plain(src.data.discussions), { state: 'none' });
  assert.equal(GB.health.compute(src.data, [], now).discussions, null);
  src.lastPoll.discussions = Date.now() - 24 * 3600e3;
  assert.equal(await src.syncDiscussions(), false, 'en esa visita no vuelve a preguntar');
  assert.equal(sent.length, 6);
  assert.equal(errors.length, 0);
});

test('discusiones sin respuesta: sin token no consulta y lo dice; un fallo se reintenta; la cuota lanza; un repo que no se ve no sale; en GitHub Enterprise va a su host', async () => {
  {
    const gh = fakeGitHub();
    gh.push('main', 'a1');
    const { src, GB } = connect(gh);
    await src.cycle();
    gh.calls.length = 0;
    assert.equal(await src.syncDiscussions(), true);
    assert.equal(await src.syncDiscussions(), false, 'dice lo mismo: nada que rehacer');
    assert.deepEqual(gh.calls.filter((c) => c.includes('graphql') || c.includes('discussions')), [], 'sin token, ninguna consulta');
    assert.deepEqual(plain(GB.health.compute(src.data, [], Date.now()).discussions), { state: 'notoken' });
  }
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  let reply = { status: 403, body: { message: 'API rate limit exceeded for user ID 1.' }, headers: { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + 600) } };
  gh.override = (path, opts) => (isDiscussions(path, opts) ? reply : null);
  const { src, GB } = connect(gh, 'tok');
  await src.cycle();
  await assert.rejects(src.syncDiscussions(), (err) => err.kind === 'rate');
  assert.equal(src.data.discussions ?? null, null, 'la cuota no cambia nada');
  const ok = { body: { data: { repository: { hasDiscussionsEnabled: true, discussions: { pageInfo: { hasNextPage: false }, nodes: [discussion(1)] } } } } };
  for (const r of [{ status: 502, body: { message: 'Bad Gateway' } }, { body: { errors: [{ type: 'FORBIDDEN', message: 'Resource not accessible by integration' }] } }, { body: { data: { repository: { hasDiscussionsEnabled: true } } } }]) {
    src.lastPoll.discussions = Date.now() - 16 * 60000;
    reply = r;
    assert.equal(await src.syncDiscussions(), true);
    assert.equal(src.data.discussions.state, 'error', `${JSON.stringify(r).slice(0, 60)}: un fallo`);
    assert.deepEqual(plain(GB.health.compute(src.data, [], Date.now()).discussions), { state: 'error' });
    reply = ok;
    assert.equal(await src.syncDiscussions(), true, 'la próxima apertura vuelve a preguntar enseguida');
    assert.equal(src.data.discussions.list.length, 1);
  }
  src.lastPoll.discussions = Date.now() - 16 * 60000;
  reply = { body: { data: { repository: null }, errors: [{ type: 'NOT_FOUND', message: 'Could not resolve to a Repository' }] } };
  assert.equal(await src.syncDiscussions(), true);
  assert.deepEqual(plain(src.data.discussions), { state: 'none' }, 'un repo que el token ya no ve: sin sección');
  {
    const g = fakeGitHub();
    g.push('main', 'a1');
    g.override = (path, opts) => (isDiscussions(path, opts) ? { status: 401, body: { message: 'Bad credentials' } } : null);
    const t = connect(g, 'tok');
    await t.src.cycle();
    await t.src.syncDiscussions();
    assert.deepEqual(plain(t.src.data.discussions), { state: 'none' }, 'el token rechazado: sin sección y sin volver a preguntar');
  }
  const ghe = fakeGitHub();
  ghe.base = GHE;
  ghe.repo.html_url = 'https://ghe.example.com/o/r';
  ghe.push('main', 'a1');
  const fetch0 = ghe.fetch; // GraphQL de Enterprise va a https://host/api/graphql, fuera de la base REST del GitHub simulado
  ghe.fetch = (url, opts = {}) =>
    url === 'https://ghe.example.com/api/graphql' && isDiscussions('/graphql', opts)
      ? (ghe.urls.push(url), Promise.resolve(new Response(JSON.stringify(ok.body), { status: 200, headers: { 'Content-Type': 'application/json' } })))
      : fetch0(url, opts);
  const c = connect(ghe, 'tok', GHE);
  await c.src.cycle();
  ghe.urls.length = 0;
  assert.equal(await c.src.syncDiscussions(), true);
  assert.deepEqual([...ghe.urls], ['https://ghe.example.com/api/graphql']);
  assert.equal(c.GB.health.compute(c.src.data, [], Date.now()).discussions.rows[0].url, 'https://ghe.example.com/o/r/discussions/1');
});

/* Avisos de seguridad publicados (ítem 237): /security-advisories, solo al abrir la salud, con token o sin él, y solo lo que
   muestra la salud. */

const ADVISORIES = '/repos/o/r/security-advisories?state=published&sort=published&direction=desc&per_page=100';
/** Un aviso como lo da la API, con la descripción, los paquetes y los créditos que la página no guarda. */
const advisory = (ghsa, extra = {}) => ({
  ghsa_id: ghsa,
  cve_id: null,
  url: `https://api.github.com/repos/o/r/security-advisories/${ghsa}`,
  html_url: `https://github.com/o/r/security/advisories/${ghsa}`,
  summary: `Aviso ${ghsa}`,
  description: 'la descripción entera del aviso',
  severity: 'high',
  state: 'published',
  published_at: '2026-01-01T00:00:00Z',
  author: { login: 'quien-lo-informo' },
  credits: [{ login: 'quien-lo-encontro' }],
  vulnerabilities: [{ package: { ecosystem: 'npm', name: 'paquete-secreto' } }],
  ...extra,
});
const advAsked = (gh) => gh.calls.filter((c) => c.includes('/security-advisories'));

test('avisos de seguridad: una consulta al abrir la salud (con ETag, también sin token), cuántos por gravedad y los 5 últimos, y solo lo que se muestra', async () => {
  for (const token of ['tok', undefined]) {
    const gh = fakeGitHub();
    gh.push('main', 'a1');
    let reply = {
      body: [
        advisory('GHSA-2222-3333-4444', { severity: 'critical', cve_id: 'CVE-2026-1234', published_at: '2026-03-01T00:00:00Z' }),
        advisory('GHSA-cccc-ffff-gggg', { severity: 'high', published_at: '2026-05-01T00:00:00Z' }), // sin CVE
        advisory('GHSA-hhhh-jjjj-mmmm', { severity: 'medium', cve_id: 'no es un CVE', published_at: '2026-02-01T00:00:00Z' }),
        advisory('GHSA-pppp-qqqq-rrrr', { severity: 'low', published_at: '2026-04-01T00:00:00Z' }),
        advisory('GHSA-vvvv-wwww-xxxx', { severity: null, summary: '  <img src=x onerror=alert(1)>\n  con\tespacios ', published_at: 'no es una fecha' }),
        advisory('GHSA-2345-6789-cfgh', { severity: 'low', published_at: '2025-01-01T00:00:00Z' }),
        advisory('GHSA-mal-formado'), // sin un GHSA que se entienda: se salta
        advisory('GHSA-3333-4444-5555', { summary: '   ' }), // sin resumen: se salta
        advisory('GHSA-4444-5555-6666', { state: 'draft' }), // un borrador, aunque llegue, no es publicado
        null,
      ],
    };
    const inm = [];
    gh.override = (path, opts) => {
      if (!path.includes('/security-advisories')) return null;
      inm.push(opts.headers?.['If-None-Match'] || null);
      return reply;
    };
    const { src, errors, GB } = connect(gh, token);
    await src.cycle();
    assert.deepEqual(advAsked(gh), [], 'sin abrir la salud no se consulta');
    assert.equal(await src.syncAdvisories(), true);
    assert.deepEqual(advAsked(gh), [ADVISORIES], 'una consulta: los publicados, el más nuevo primero, 100 por página');
    assert.equal(errors.length, 0);
    const d = plain(src.data.advisories);
    assert.deepEqual(d.counts, { critical: 1, high: 1, medium: 1, low: 2, unknown: 1 });
    assert.equal(d.total, 6);
    assert.equal(d.page, 10, 'cuántos trajo la página, los saltados incluidos: de ellos salen las cifras');
    assert.equal(d.more, false);
    assert.deepEqual(d.list.map((a) => a.ghsa), ['GHSA-cccc-ffff-gggg', 'GHSA-pppp-qqqq-rrrr', 'GHSA-2222-3333-4444', 'GHSA-hhhh-jjjj-mmmm', 'GHSA-2345-6789-cfgh'], 'los 5 publicados más nuevos, el más nuevo primero (uno sin fecha, al final y fuera)');
    assert.deepEqual(d.list[2], { ghsa: 'GHSA-2222-3333-4444', cve: 'CVE-2026-1234', severity: 'critical', summary: 'Aviso GHSA-2222-3333-4444', published: Date.parse('2026-03-01T00:00:00Z') });
    assert.equal(d.list[0].cve, null, 'sin CVE');
    assert.equal(d.list[3].cve, null, 'un CVE que no se entiende es sin CVE');
    const saved = JSON.stringify([d, plain([...src.etags.values()])]);
    assert.ok(!/descripción|quien-lo|paquete-secreto|html_url|api\.github/.test(saved), `ni la descripción, ni los paquetes, ni quién lo informó quedan en la página: ${saved}`);
    const v = plain(GB.health.compute(src.data, [], Date.now()).advisories);
    assert.deepEqual([v.state, v.total, v.critical, v.high, v.medium, v.low, v.unknown, v.page, v.more], ['ok', 6, 1, 1, 1, 2, 1, 10, false]);
    assert.equal(v.rows[0].url, 'https://github.com/o/r/security/advisories/GHSA-cccc-ffff-gggg', 'el enlace sale del repo y del GHSA, no de lo que dijo la API');
    assert.equal(await src.syncAdvisories(), false, 'otra apertura antes de 15 minutos no vuelve a preguntar');
    src.lastPoll.advisories = Date.now() - 16 * 60000;
    const [a, b] = await Promise.all([src.syncAdvisories(), src.syncAdvisories()]);
    assert.deepEqual([a, b], [true, false], 'dos aperturas seguidas: una sola consulta en vuelo');
    assert.equal(advAsked(gh).length, 2);
    assert.ok(!inm[0] && inm[1], 'la segunda llevó el ETag de la primera (y la respuesta fue un 304)');
    assert.deepEqual(plain(src.data.advisories), d, 'el 304 deja lo mismo');
    // uno sin gravedad y con HTML en el resumen: queda como texto, en una línea
    src.lastPoll.advisories = Date.now() - 16 * 60000;
    reply = { body: [advisory('GHSA-vvvv-wwww-xxxx', { severity: 'moderate', summary: '  <img src=x onerror=alert(1)>\n  con\tespacios ', published_at: '2026-06-01T00:00:00Z' })] };
    assert.equal(await src.syncAdvisories(), true);
    assert.deepEqual(plain(src.data.advisories.list[0]), { ghsa: 'GHSA-vvvv-wwww-xxxx', cve: null, severity: null, summary: '<img src=x onerror=alert(1)> con espacios', published: Date.parse('2026-06-01T00:00:00Z') }, 'una gravedad que no es de las cuatro es sin gravedad');
    // más de una página: se dice
    src.lastPoll.advisories = Date.now() - 16 * 60000;
    reply = { body: [advisory('GHSA-2222-3333-4444')], headers: { Link: `<${gh.base}${ADVISORIES}&after=x>; rel="next"` } };
    assert.equal(await src.syncAdvisories(), true);
    assert.equal(GB.health.compute(src.data, [], Date.now()).advisories.more, true);
    // ninguno publicado: la sección sale y lo dice
    src.lastPoll.advisories = Date.now() - 16 * 60000;
    reply = { body: [] };
    assert.equal(await src.syncAdvisories(), true);
    assert.deepEqual([GB.health.compute(src.data, [], Date.now()).advisories.state, GB.health.compute(src.data, [], Date.now()).advisories.total], ['ok', 0], 'sin avisos, una línea que lo dice');
    assert.equal(errors.length, 0);
  }
});

test('avisos de seguridad: con un 403 al token, los de un repo público se piden sin él y su cuota no se mezcla', async () => {
  const pide = async ({ repo = {}, sin }) => {
    const gh = fakeGitHub();
    Object.assign(gh.repo, { private: false }, repo);
    gh.push('main', 'a1');
    const vistos = [];
    const fetch = gh.fetch;
    let reply = null;
    gh.override = (path) => (path.includes('/security-advisories') ? reply : null);
    gh.fetch = (url, opts) => {
      if (url.includes('/security-advisories')) {
        vistos.push(!!opts.headers?.Authorization);
        reply = opts.headers?.Authorization ? { status: 403, body: { message: 'Resource not accessible by personal access token' } } : sin;
      }
      return fetch(url, opts);
    };
    const { src } = connect(gh, 'tok');
    await src.cycle();
    const rate = plain(src.rate ?? null);
    assert.equal(await src.syncAdvisories(), true);
    return { vistos, a: src.data.advisories, rate, luego: plain(src.rate ?? null) };
  };
  const ok = await pide({ sin: { body: [advisory('GHSA-2222-3333-4444')], headers: { 'X-RateLimit-Limit': '60', 'X-RateLimit-Remaining': '3', 'X-RateLimit-Reset': '1' } } });
  assert.deepEqual(ok.vistos, [true, false]);
  assert.equal(ok.a.list.length, 1);
  assert.deepEqual(ok.luego, ok.rate, 'la cuota de quien no trae token no pisa la del token');
  const priv = await pide({ repo: { private: true }, sin: { status: 404, body: {} } });
  assert.deepEqual([priv.vistos, priv.a.state], [[true], 'none'], 'uno privado no se pregunta sin token');
  assert.equal((await pide({ sin: { status: 404, body: {} } })).a.state, 'none');
  assert.equal((await pide({ sin: { status: 403, body: { message: 'API rate limit exceeded' }, headers: { 'X-RateLimit-Remaining': '0' } } })).a.state, 'error', 'sin cuota para preguntar, se reintenta en la próxima apertura');
  for (const sin of [{ status: 429, body: {} }, { status: 403, body: { message: 'You have exceeded a secondary rate limit' }, headers: { 'X-RateLimit-Remaining': '40' } }]) assert.equal((await pide({ sin })).a.state, 'error', 'un límite secundario también se reintenta');
});

test('avisos de seguridad: un 404 o un 403 es «sin avisos que mostrar» y no vuelve a preguntar; un fallo se reintenta; la cuota lanza; en GitHub Enterprise va a su host', async () => {
  for (const r of [{ status: 404, body: { message: 'Not Found' } }, { status: 403, body: { message: 'Resource not accessible by integration' } }]) {
    const gh = fakeGitHub();
    gh.push('main', 'a1');
    gh.override = (path) => (path.includes('/security-advisories') ? r : null);
    const { src, errors, GB } = connect(gh, 'tok');
    await src.cycle();
    assert.equal(await src.syncAdvisories(), true);
    assert.deepEqual(plain(src.data.advisories), { state: 'none' }, `${r.status}`);
    assert.equal(GB.health.compute(src.data, [], Date.now()).advisories, null, 'la salud no muestra la sección');
    src.lastPoll.advisories = Date.now() - 24 * 3600e3;
    assert.equal(await src.syncAdvisories(), false, 'en esa visita no vuelve a preguntar');
    assert.equal(advAsked(gh).length, r.status === 403 ? 2 : 1); // con un 403, la segunda es sin el token
    assert.equal(errors.length, 0, 'el grafo no se entera');
  }
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  let reply = { status: 403, body: { message: 'API rate limit exceeded for user ID 1.' }, headers: { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + 600) } };
  gh.override = (path) => (path.includes('/security-advisories') ? reply : null);
  const { src, GB } = connect(gh, 'tok');
  await src.cycle();
  await assert.rejects(src.syncAdvisories(), (err) => err.kind === 'rate');
  assert.equal(src.data.advisories ?? null, null, 'la cuota no cambia nada');
  for (const r of [{ status: 500, body: { message: 'Server Error' } }, { body: { message: 'no es una lista' } }]) {
    src.lastPoll.advisories = Date.now() - 16 * 60000;
    reply = r;
    assert.equal(await src.syncAdvisories(), true);
    assert.equal(src.data.advisories.state, 'error', `${r.status || 200}: un fallo`);
    assert.deepEqual(plain(GB.health.compute(src.data, [], Date.now()).advisories), { state: 'error' });
    reply = { body: [advisory('GHSA-2222-3333-4444')] };
    assert.equal(await src.syncAdvisories(), true, 'la próxima apertura vuelve a preguntar enseguida');
    assert.equal(src.data.advisories.list.length, 1);
  }
  gh.failOnce = (path) => path.includes('/security-advisories');
  src.lastPoll.advisories = Date.now() - 16 * 60000;
  assert.equal(await src.syncAdvisories(), true);
  assert.equal(src.data.advisories.state, 'error', 'sin red, también un fallo que se reintenta');
  const ghe = fakeGitHub();
  ghe.base = GHE;
  ghe.repo.html_url = 'https://ghe.example.com/o/r';
  ghe.push('main', 'a1');
  ghe.override = (path) => (path.includes('/security-advisories') ? { body: [advisory('GHSA-2222-3333-4444')] } : null);
  const c = connect(ghe, 'tok', GHE);
  await c.src.cycle();
  assert.equal(await c.src.syncAdvisories(), true);
  assert.deepEqual(advAsked(ghe), [ADVISORIES]);
  assert.ok(ghe.urls.filter((u) => u.includes('/security-advisories')).every((u) => u.startsWith(GHE + '/')));
  assert.equal(c.GB.health.compute(c.src.data, [], Date.now()).advisories.rows[0].url, 'https://ghe.example.com/o/r/security/advisories/GHSA-2222-3333-4444');
});

/* La cola de fusión (ítem 231): con token, la consulta de PRs de siempre pide la entrada de cada PR en la cola de su base
   (`mergeQueueEntry { position state estimatedTimeToMerge }`), sin otra consulta; un PR fuera de la cola no cambia. */

const QUEUE_FIELD = 'mergeQueueEntry { position state estimatedTimeToMerge }';
/** Las consultas GraphQL que salieron (se anotan antes de que las responda `fakeGraphQL`). */
function gqlSent(gh) {
  const sent = [];
  const fetch = gh.fetch;
  gh.fetch = (url, opts = {}) => {
    if (url.endsWith('/graphql')) sent.push(JSON.parse(opts.body).query);
    return fetch(url, opts);
  };
  return sent;
}
const prNode = (number, extra = {}) => ({ number, title: `PR ${number}`, isDraft: false, reviewDecision: 'APPROVED', url: `https://github.com/o/r/pull/${number}`, headRefName: `rama-${number}`, baseRefName: 'main', isCrossRepository: false, createdAt: '2026-01-01T00:00:00Z', author: null, commits: { nodes: [] }, ...extra });

test('los conflictos de un PR (ítem 268): llegan en la consulta de PRs de siempre, y mientras GitHub los calcula vale lo último que dijo', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  fakeGraphQL(gh, { main: 'SUCCESS', pr: null });
  const sent = gqlSent(gh);
  let states = { 7: 'CONFLICTING', 8: 'MERGEABLE', 9: 'UNKNOWN', 10: undefined };
  const fetch = gh.fetch;
  gh.fetch = async (url, opts = {}) => {
    const res = await fetch(url, opts);
    if (!url.endsWith('/graphql') || !JSON.parse(opts.body).query.includes('defaultBranchRef')) return res;
    const body = await res.json();
    const nodes = Object.entries(states).map(([n, mergeable]) => prNode(Number(n), { mergeable }));
    body.data.repository.pullRequests = { totalCount: nodes.length, nodes };
    const text = JSON.stringify(body);
    return { status: 200, ok: true, headers: { get: () => null }, text: async () => text, json: async () => JSON.parse(text) };
  };
  const { src } = connect(gh, 'tok');
  const conflicts = () => [...src.data.pulls.values()].filter((p) => p.conflict).map((p) => p.number);
  await src.cycle();
  assert.equal(src.mode, 'graphql');
  assert.ok(sent.some((q) => /pullRequests\(states: OPEN[\s\S]*reviewDecision mergeable/.test(q)), 'lo pide en la consulta de PRs de siempre, sin otra');
  assert.deepEqual(conflicts(), [7], 'solo el que GitHub dice que choca');
  states = { 7: 'UNKNOWN', 8: 'UNKNOWN', 9: 'CONFLICTING' }; // un push a la base: GitHub vuelve a calcular
  await src.cycle();
  assert.deepEqual(conflicts(), [7, 9], 'sin el resultado nuevo, el PR que chocaba sigue marcado');
  states = { 7: 'MERGEABLE', 8: 'CONFLICTING', 9: 'UNKNOWN' };
  await src.cycle();
  assert.deepEqual(conflicts(), [8, 9], 'resueltos, se va la marca');
});

test('qué issues cierra un PR (ítem 283): en la consulta de PRs, cada minuto y no en cada ciclo, con el enlace armado y los de otro repo con su nombre', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const issue = (number, nameWithOwner = 'O/r', title = `Issue\n ${number}`) => ({ number, title, url: 'https://evil.example/x', repository: { nameWithOwner } });
  let conn = { totalCount: 5, nodes: [issue(12), { ...issue(3), state: 'CLOSED' }, issue(7, 'otra/lib'), issue('x'), issue(9, '../x'), null] };
  fakeGraphQL(gh, { main: 'SUCCESS', pr: 'SUCCESS', get prNode() { return { closingIssuesReferences: conn }; } });
  const sent = gqlSent(gh);
  const { src, GB } = connect(gh, 'tok');
  await src.cycle();
  const asked = () => sent.filter((q) => /pullRequests\(states: OPEN[\s\S]*closingIssuesReferences\(first: 3\)/.test(q)).length;
  assert.equal(asked(), 1);
  const closes = () => plain(src.data.pulls.get(7).closes);
  assert.deepEqual(closes(), { total: 5, list: [{ number: 12, title: 'Issue 12', repo: '', url: 'https://github.com/O/r/issues/12' }, { number: 7, title: 'Issue 7', repo: 'otra/lib', url: 'https://github.com/otra/lib/issues/7' }] });
  assert.equal(GB.U.prClosesText(GB.U.prCloses(src.data.pulls.get(7).closes)), '\u2066#12, otra/lib#7, +3\u2069');
  conn = null; // sin permiso de issues, GitHub da null
  await src.cycle();
  assert.equal(asked(), 1, 'en el ciclo siguiente no gasta cuota otra vez');
  assert.equal(closes().total, 5, 'y vale lo último que dijo');
  src.lastPoll.closes = 0;
  await src.cycle();
  assert.equal(asked(), 2);
  assert.equal(closes(), null);
  assert.equal(GB.U.prCloses({ list: [{ number: '<b>' }], total: 1 }), null, 'un dato roto no se muestra');
});

test('qué issues cierra un PR (ítem 283): un GitHub Enterprise sin ese campo ni la cola de fusión sigue con los dos fuera', async () => {
  const gh = fakeGitHub();
  gh.base = GHE;
  gh.push('main', 'a1');
  fakeGraphQL(gh, { main: 'SUCCESS', pr: 'SUCCESS' });
  const fetch = gh.fetch;
  gh.fetch = (url, opts = {}) => {
    const field = url.endsWith('/graphql') && ['mergeQueueEntry', 'closingIssuesReferences'].find((f) => JSON.parse(opts.body).query.includes(f));
    if (!field) return fetch(url, opts);
    const body = JSON.stringify({ errors: [{ message: `Field '${field}' doesn't exist on type 'PullRequest'` }] });
    return Promise.resolve({ status: 200, ok: true, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) });
  };
  const sent = gqlSent(gh);
  const { src, errors } = connect(gh, 'tok', GHE);
  await src.cycle();
  assert.equal(src.mode, 'graphql');
  assert.deepEqual(errors, []);
  assert.equal(src.data.pulls.get(7).ci, 'success', 'los PRs llegan igual');
  src.lastPoll.closes = 0;
  await src.cycle();
  assert.equal(sent.filter((q) => q.includes('closingIssuesReferences')).length, 2, 'se pidió con la cola y sin ella, y no se vuelve a pedir');
});

test('la cola de fusión: con token, la consulta de PRs de siempre trae el lugar, el estado y el tiempo estimado de los que están en ella', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const ci = { main: 'SUCCESS', pr: null };
  fakeGraphQL(gh, ci);
  const sent = gqlSent(gh);
  const nodes = [
    prNode(7, { mergeQueueEntry: { position: 2, state: 'AWAITING_CHECKS', estimatedTimeToMerge: 600 } }),
    prNode(8, { mergeQueueEntry: null }), // fuera de la cola
    prNode(9, { mergeQueueEntry: { position: 1, state: 'MERGEABLE', estimatedTimeToMerge: null } }),
    prNode(10, { mergeQueueEntry: { position: 3, state: '<b>x</b>', estimatedTimeToMerge: -5 } }), // un estado que no es de GitHub
    prNode(11, { mergeQueueEntry: { position: '1', state: 'QUEUED' } }), // un lugar que no es un entero
    prNode(12, { mergeQueueEntry: { position: 4, state: '__proto__', estimatedTimeToMerge: 1e12 } }),
    prNode(13, {}), // sin el campo (una respuesta parcial)
  ];
  const fetch = gh.fetch;
  gh.fetch = async (url, opts = {}) => {
    const res = await fetch(url, opts);
    if (!url.endsWith('/graphql') || !JSON.parse(opts.body).query.includes('defaultBranchRef')) return res;
    const body = await res.json();
    body.data.repository.pullRequests = { totalCount: nodes.length, nodes };
    const text = JSON.stringify(body);
    return { status: 200, ok: true, headers: { get: () => null }, text: async () => text, json: async () => JSON.parse(text) };
  };
  const { src, GB } = connect(gh, 'tok');
  const before = Date.now();
  await src.cycle();
  assert.equal(src.mode, 'graphql');
  const main = sent.filter((q) => q.includes('defaultBranchRef'));
  assert.ok(main.length >= 1 && main.every((q) => q.includes(QUEUE_FIELD)), 'la consulta de PRs pide la entrada en la cola');
  assert.equal(sent.filter((q) => q.includes('mergeQueue')).length, main.length, 'sin otra consulta para la cola');
  const q = (n) => plain(src.data.pulls.get(n).queue ?? null);
  const seven = q(7);
  assert.equal(seven.position, 2);
  assert.equal(seven.state, 'AWAITING_CHECKS');
  assert.ok(seven.eta >= before + 600e3 && seven.eta <= Date.now() + 600e3, 'el tiempo estimado se guarda como la hora a la que se fusionaría');
  assert.equal(q(8), null, 'fuera de la cola, nada');
  assert.deepEqual(q(9), { position: 1, state: 'MERGEABLE', eta: null });
  assert.deepEqual(q(10), { position: 3, state: null, eta: null }, 'un estado desconocido no se dice; un tiempo negativo tampoco');
  assert.equal(q(11), null, 'sin un lugar entero no hay entrada');
  assert.deepEqual(q(12), { position: 4, state: null, eta: null }, '__proto__ no es un estado; un tiempo de años, tampoco');
  assert.equal(q(13), null);
  assert.deepEqual(plain(GB.GitHubSource.queueOf({ position: 0, state: 'LOCKED', estimatedTimeToMerge: 0 }, 1000)), { position: 0, state: 'LOCKED', eta: 1000 }, 'el lugar 0 vale tal como lo da GitHub');
  assert.equal(GB.GitHubSource.queueOf('x'), null);
  assert.equal(GB.GitHubSource.queueOf({ position: -1, state: 'QUEUED' }), null);
});

test('la cola de fusión: un GitHub Enterprise sin el campo no rompe la consulta de PRs (se repite sin él y no se vuelve a pedir)', async () => {
  const gh = fakeGitHub();
  gh.base = GHE;
  gh.push('main', 'a1');
  fakeGraphQL(gh, { main: 'SUCCESS', pr: 'SUCCESS' });
  const fetch = gh.fetch;
  gh.fetch = (url, opts = {}) => {
    if (url.endsWith('/graphql') && JSON.parse(opts.body).query.includes('mergeQueueEntry')) {
      // como un GitHub Enterprise viejo: el campo no existe en su esquema y la consulta entera falla
      const body = JSON.stringify({ errors: [{ message: "Field 'mergeQueueEntry' doesn't exist on type 'PullRequest'", extensions: { code: 'undefinedField' } }] });
      return Promise.resolve({ status: 200, ok: true, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) });
    }
    return fetch(url, opts);
  };
  const sent = gqlSent(gh); // la última envoltura: anota también las que rechaza el GitHub Enterprise viejo
  const { src, errors } = connect(gh, 'tok', GHE);
  await src.cycle();
  assert.equal(src.mode, 'graphql', 'sigue con GraphQL: no pasa a REST por un campo');
  assert.deepEqual(errors, [], 'sin aviso de error');
  assert.equal(src.data.pulls.get(7).ci, 'success', 'los PRs llegan igual');
  assert.equal(src.data.pulls.get(7).queue ?? null, null);
  const asked = sent.filter((q) => q.includes('mergeQueueEntry')).length;
  assert.equal(asked, 1, 'se pidió una vez');
  await src.cycle();
  assert.equal(sent.filter((q) => q.includes('mergeQueueEntry')).length, asked, 'y no se vuelve a pedir');
  assert.equal(src.data.pulls.get(7).ci, 'success');
});

test('la cola de fusión: otro error de GraphQL no apaga la cola, y sin token (REST) no hay cola', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  fakeGraphQL(gh, { main: 'SUCCESS', pr: 'SUCCESS', prNode: { mergeQueueEntry: { position: 1, state: 'QUEUED', estimatedTimeToMerge: 60 } } });
  const sent = gqlSent(gh);
  const fetch = gh.fetch;
  let fail = 0;
  gh.fetch = (url, opts = {}) => {
    if (url.endsWith('/graphql') && fail && JSON.parse(opts.body).query.includes('defaultBranchRef')) {
      fail--;
      const body = JSON.stringify({ errors: [{ message: 'Something went wrong while executing your query.' }] });
      return Promise.resolve({ status: 200, ok: true, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) });
    }
    return fetch(url, opts);
  };
  const { src, errors } = connect(gh, 'tok');
  await src.cycle();
  fail = 1; // ya cargado: un error pasajero corta el ciclo y se reintenta, sin pasar a REST
  await src.cycle();
  assert.equal(errors.length, 1, 'el fallo se dice');
  await src.cycle();
  assert.equal(src.mode, 'graphql');
  assert.ok(sent.filter((q) => q.includes('defaultBranchRef')).every((q) => q.includes(QUEUE_FIELD)), 'un fallo ajeno no deja de pedir la cola');
  assert.equal(src.data.pulls.get(7).queue.position, 1);

  const rest = fakeGitHub();
  rest.push('main', 'a1');
  rest.pulls.push({ number: 3, state: 'open', title: 'PR 3', head: { ref: 'feat', repo: { full_name: 'o/r' } }, base: { ref: 'main' }, user: { login: 'ana' }, html_url: 'https://github.com/o/r/pull/3', created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z' });
  const r = connect(rest).src;
  await r.cycle();
  assert.equal(r.data.pulls.get(3).queue ?? null, null, 'el REST no da la cola: nada');
});

/* Modo anfitrión: dentro del marco aislado de PantherIA la página no tiene red propia; todo lo de GitHub va por
   `GB.host.fetch` (el anfitrión lo hace con el token del repo abierto). El `fetch` global de la prueba falla si lo llaman. */

/** Como `connect`, pero con un `fetch` global que falla y un `GB.host` activo que contesta con la API falsa. */
function connectHost(gh, token = 'host') {
  const GB = load({ fetch: () => assert.fail('fetch global en modo anfitrión') });
  const via = [];
  const sent = [];
  GB.host = { active: true, TOKEN: 'host', fetch: (u, o = {}) => (via.push(u), sent.push(o), gh.fetch(u, o)) };
  const src = new GB.GitHubSource({ owner: 'o', name: 'r', token, apiUrl: '', marks: true });
  src.on('update', () => {});
  src.running = true;
  src.cycle = async () => {
    await src.loop();
    clearTimeout(src.timer);
  };
  return { src, via, sent, GB };
}

test('en modo anfitrión, ningún fetch propio: todo por GB.host.fetch', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  fakeGraphQL(gh, { main: 'SUCCESS', pr: 'SUCCESS' });
  const { src, via } = connectHost(gh);
  await src.cycle();
  assert.equal(src.mode, 'graphql');
  assert.ok(via.length > 0 && via.every((u) => u.startsWith('https://api.github.com/')));
});

test('en modo anfitrión no se consulta Scorecard', async () => {
  const gh = fakeGitHub();
  gh.repo = { ...gh.repo, private: false };
  gh.push('main', 'a1');
  const { src, via } = connectHost(gh);
  await src.cycle();
  assert.equal(src.scorecardProject(), null);
  assert.equal(await src.syncScorecard(), false);
  assert.ok(!via.some((u) => u.includes('scorecard')));
  // control: sin anfitrión, el mismo repo sí se consulta
  const plainSrc = connect(gh).src;
  await plainSrc.cycle();
  assert.ok(plainSrc.scorecardProject());
});

test('un 304 por el anfitrión reusa la caché', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const { src, GB } = connectHost(gh, ''); // REST: sus GET llevan ETag (GraphQL es POST)
  const seen = []; // [estado, ¿se pidió el cuerpo?] de cada respuesta del anfitrión
  GB.host.fetch = async (u, o = {}) => {
    const r = await gh.fetch(u, o);
    const e = { status: r.status, bodyRead: false };
    seen.push(e);
    // la forma ResponseLike de host.js: un 304 llega con el cuerpo vacío
    return { status: r.status, ok: r.ok, statusText: '', headers: r.headers, text: async () => ((e.bodyRead = true), r.status === 304 ? '' : await r.text()) };
  };
  await src.cycle();
  const branches = [...src.data.branches.keys()];
  assert.ok(branches.length > 0);
  assert.ok(!seen.some((e) => e.status === 304), 'la primera vuelta no tiene caché');
  const before = seen.length;
  await src.cycle();
  const second = seen.slice(before);
  const hits = second.filter((e) => e.status === 304);
  assert.ok(hits.length > 0, 'la segunda vuelta recibió al menos un 304');
  assert.ok(hits.every((e) => !e.bodyRead), 'de un 304 no se vuelve a pedir el cuerpo');
  assert.deepEqual([...src.data.branches.keys()], branches, 'el 304 deja los mismos datos');
});


/* El tablero de un GitHub Project (ítem 239): GraphQL `repositoryOwner.projectV2`, solo cuando la URL lo pide y con
   token; los errores se leen por su path. */

const isProject = (path, opts) => path === '/graphql' && /projectV2\(/.test(JSON.parse(opts?.body || '{}').query || '');
const projectNode = (nodes, more = false) => ({
  title: 'Hoja de ruta',
  url: 'https://github.com/orgs/acme/projects/3',
  closed: false,
  field: { options: [{ id: 'a', name: 'Todo' }, { id: 'b', name: 'Done' }] },
  items: { totalCount: nodes.length + (more ? 50 : 0), pageInfo: { hasNextPage: more }, nodes },
});
const prItem = (n, head, status) => ({ type: 'PULL_REQUEST', fieldValueByName: { name: status }, content: { __typename: 'PullRequest', number: n, title: `PR ${n}`, url: `https://github.com/o/r/pull/${n}`, state: 'OPEN', isDraft: false, headRefName: head, repository: { nameWithOwner: 'o/r' } } });
const redactedError = (i) => ({ type: 'FORBIDDEN', path: ['repositoryOwner', 'projectV2', 'items', 'nodes', i, 'content'], message: 'Resource not accessible by personal access token' });

test('tablero de un project: una consulta GraphQL con el dueño y el número, con token; un ítem sin permiso solo se cuenta, con o sin su error', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  let reply = { body: { data: { rateLimit: { limit: 5000, remaining: 4990, resetAt: new Date(Date.now() + 3600e3).toISOString(), cost: 1 }, repositoryOwner: { __typename: 'Organization', projectV2: projectNode([prItem(4, 'feat/x', 'Todo'), { type: 'REDACTED', fieldValueByName: null, content: null }, prItem(5, 'feat/y', 'Done')]) } }, errors: [redactedError(1)] } };
  const sent = [];
  gh.override = (path, opts) => {
    if (!isProject(path, opts)) return null;
    sent.push({ body: JSON.parse(opts.body), auth: opts.headers.Authorization });
    return reply;
  };
  const { src, errors } = connect(gh, 'tok');
  await src.cycle();
  assert.equal(sent.length, 0, 'sin ?project= no se consulta');
  assert.equal(await src.syncProject('acme', 3), true);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].body.variables, { login: 'acme', number: 3 }, 'solo el dueño y el número del project');
  assert.equal(sent[0].auth, 'Bearer tok');
  const p = plain(src.data.project);
  assert.equal(p.state, 'ok', 'un error de un ítem no corta el tablero');
  assert.equal(p.key, 'acme/3');
  assert.equal(p.redacted, 1);
  assert.deepEqual(p.columns.map((c) => [c.name, c.items.map((i) => i.branch)]), [['Todo', ['feat/x']], ['Done', ['feat/y']]], 'cada PR de este repo con su rama');
  assert.equal(src.gqlRate.remaining, 4990);
  assert.equal(await src.syncProject('acme', 3), false, 'otra apertura antes de 5 minutos no vuelve a preguntar');
  const [a, b] = await Promise.all([src.syncProject('acme', 4), src.syncProject('acme', 4)]);
  assert.deepEqual([a, b], [true, false], 'otro project: una sola consulta en vuelo');
  assert.equal(sent.length, 2);
  // el mismo ítem sin permiso, sin error (otro tipo de token): igual
  src.lastPoll.project = 0;
  reply = { body: { data: { repositoryOwner: { __typename: 'User', projectV2: projectNode([{ type: 'REDACTED', fieldValueByName: null, content: null }], true) } } } };
  assert.equal(await src.syncProject('acme', 4), true);
  assert.deepEqual([src.data.project.state, src.data.project.redacted, src.data.project.more], ['ok', 1, true]);
  assert.equal(errors.length, 0);
});

test('tablero de un project: sin token no consulta; sin read:project, SSO, inexistente, fallo, cuota; otra forja no lo hace', async () => {
  {
    const gh = fakeGitHub();
    gh.push('main', 'a1');
    const { src } = connect(gh);
    await src.cycle();
    gh.calls.length = 0;
    assert.equal(await src.syncProject('acme', 3), true);
    assert.equal(await src.syncProject('acme', 3), false);
    assert.deepEqual(gh.calls.filter((c) => c.includes('graphql')), [], 'sin token, ninguna consulta');
    assert.deepEqual(plain(src.data.project), { key: 'acme/3', state: 'notoken' });
  }
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  let reply;
  gh.override = (path, opts) => (isProject(path, opts) ? reply : null);
  const { src } = connect(gh, 'tok');
  await src.cycle();
  const cases = [
    [{ body: { data: { repositoryOwner: { __typename: 'Organization', projectV2: null } }, errors: [{ type: 'INSUFFICIENT_SCOPES', message: "Your token has not been granted the required scopes to execute this query. The 'id' field requires one of the following scopes: ['read:project']" }] } }, 'scope'],
    [{ body: { data: { repositoryOwner: { __typename: 'Organization', projectV2: null } }, errors: [{ type: 'FORBIDDEN', path: ['repositoryOwner', 'projectV2'], message: 'Resource protected by organization SAML enforcement.' }] } }, 'denied'],
    [{ body: { data: { repositoryOwner: { __typename: 'User', projectV2: null } }, errors: [{ type: 'NOT_FOUND', path: ['repositoryOwner', 'projectV2'], message: 'Could not resolve to a ProjectV2 with the number 3.' }] } }, 'none'],
    [{ body: { data: { repositoryOwner: null } } }, 'none'],
    [{ body: { data: { repositoryOwner: { __typename: 'User', projectV2: null } } } }, 'none'],
    [{ status: 401, body: { message: 'Bad credentials' } }, 'denied'],
    [{ status: 502, body: { message: 'Bad Gateway' } }, 'error'],
    [{ body: { errors: [{ message: "Field 'projectV2' doesn't exist on type 'User'" }] } }, 'error'], // un Enterprise viejo, sin ProjectV2
    [{ body: { data: { repositoryOwner: { __typename: 'User' } } } }, 'error'],
  ];
  for (const [r, state] of cases) {
    src.lastPoll.project = 0;
    reply = r;
    assert.equal(await src.syncProject('acme', 3), true);
    assert.equal(src.data.project.state, state, JSON.stringify(r).slice(0, 120));
  }
  src.lastPoll.project = 0;
  reply = cases[0][0];
  assert.equal(await src.syncProject('acme', 3), true);
  assert.equal(src.data.project.state, 'scope');
  reply = { body: { data: { repositoryOwner: { __typename: 'User', projectV2: projectNode([]) } } } };
  assert.equal(await src.syncProject('acme', 3), true, 'sin el permiso, la próxima apertura vuelve a preguntar enseguida (pudo darse)');
  assert.equal(src.data.project.state, 'ok');
  src.lastPoll.project = 0;
  reply = cases[6][0];
  assert.equal(await src.syncProject('acme', 3), true);
  assert.equal(src.data.project.state, 'error');
  reply = { body: { data: { repositoryOwner: { __typename: 'User', projectV2: projectNode([]) } } } };
  assert.equal(await src.syncProject('acme', 3), true, 'tras un fallo, la próxima apertura vuelve a preguntar enseguida');
  assert.equal(src.data.project.state, 'ok');
  src.lastPoll.project = 0;
  reply = { status: 403, body: { message: 'API rate limit exceeded for user ID 1.' }, headers: { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + 600) } };
  await assert.rejects(src.syncProject('acme', 3), (err) => err.kind === 'rate');
  assert.equal(src.data.project.state, 'ok', 'la cuota no cambia nada');
  src.lastPoll.project = 0;
  reply = { body: { data: null, errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }] } };
  await assert.rejects(src.syncProject('acme', 3), (err) => err.kind === 'rate');
  {
    const GHE = 'https://ghe.example.com/api/v3';
    const g = fakeGitHub();
    g.base = GHE;
    g.repo.html_url = 'https://ghe.example.com/o/r';
    g.push('main', 'a1');
    const fetch0 = g.fetch; // GraphQL de Enterprise va a https://host/api/graphql, fuera de la base REST del GitHub simulado
    const answer = { data: { repositoryOwner: { __typename: 'User', projectV2: projectNode([prItem(4, 'feat/x', 'Todo')]) } } };
    g.fetch = (url, opts = {}) =>
      url === 'https://ghe.example.com/api/graphql' && isProject('/graphql', opts)
        ? (g.urls.push(url), Promise.resolve(new Response(JSON.stringify(answer), { status: 200, headers: { 'Content-Type': 'application/json' } })))
        : fetch0(url, opts);
    const c = connect(g, 'tok', GHE);
    await c.src.cycle();
    g.urls.length = 0;
    assert.equal(await c.src.syncProject('acme', 3), true);
    assert.equal(c.src.data.project.state, 'ok');
    assert.equal(c.src.data.project.columns[0].items[0].url, null, 'un enlace de github.com no es de este Enterprise');
    assert.ok(g.urls.some((u) => u.includes('graphql')));
    assert.deepEqual(g.urls, ['https://ghe.example.com/api/graphql'], 'en Enterprise, a su GraphQL y nada más');
  }
});

test('sin red, un fallo de conexión dice que no hay internet, y no que revises el visor', async () => {
  const gh = fakeGitHub();
  gh.fetch = () => Promise.reject(new TypeError('Failed to fetch'));
  const { src } = connect(gh);
  await src.cycle();
  assert.equal(src.status.message.key, 'err.network');
  gh.online = false;
  await src.cycle();
  assert.equal(src.status.message.key, 'err.offline');
  assert.equal(src.status.offline, true);
});

test('healthTight: sin token y con menos de 30 consultas, la salud avisa antes de gastarlas (iteración 431)', () => {
  const now = Date.now();
  const { src } = connect(fakeGitHub());
  const rate = (remaining, reset = now / 1000 + 600) => (src.rate = { limit: 60, remaining, reset });
  assert.equal(src.healthTight(now), null, 'sin saber la cuota, no');
  rate(30);
  assert.equal(src.healthTight(now), null);
  rate(29);
  assert.equal(src.healthTight(now), 29);
  rate(0);
  assert.equal(src.healthTight(now), 0);
  rate(5, now / 1000 - 1);
  assert.equal(src.healthTight(now), null, 'la hora ya se renovó');
  rate(5); // se renueva en 10 minutos: la hora de esta cuota empezó hace 50
  src.healthAt = now - 40 * 60000;
  assert.equal(src.healthTight(now), null, 'lo de la salud ya se pidió en esta hora: no falta nada');
  assert.equal(src.healthLow(now), 5, 'pero sigue siendo poca: no se repite');
  src.healthAt = now - 50 * 60000 - 20000;
  assert.equal(src.healthTight(now), null, 'lo que abrió la hora nueva se anotó un poco antes de que empezara');
  src.healthAt = now - 52 * 60000;
  assert.equal(src.healthTight(now), 5);
  src.token = 'x';
  assert.equal(src.healthTight(now), null, 'con token alcanza');
});

test('github-parse.js da todo lo que github.js toma de él, sin red ni estado', () => {
  const src = readFileSync(new URL('../js/sources/github.js', import.meta.url), 'utf8');
  const taken = src.match(/const \{([^}]*)\} = GB\.githubParse;/)[1].split(',').map((n) => n.trim()).filter(Boolean);
  const { GB } = connect(fakeGitHub());
  assert.deepEqual(taken.filter((n) => GB.githubParse[n] === undefined), [], 'falta en github-parse.js');
  assert.deepEqual(Object.keys(GB.githubParse).filter((n) => !taken.includes(n)), [], 'sobra en github-parse.js');
  assert.doesNotMatch(readFileSync(new URL('../js/sources/github-parse.js', import.meta.url), 'utf8'), /fetch\(|this\./);
});

/* De qué depende el proyecto (ítem 338): /dependency-graph/sbom, solo cuando alguien lo pide en la salud. */

test('dependencias (ítem 338): una consulta al pedirla, cuántas son por licencia y por ecosistema sin contar el repo mismo; sin grafo, nada; otra fuente, ni pregunta', async () => {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  const pkg = (name, license, purl, extra = {}) => ({ name, SPDXID: `SPDXRef-${name}`, versionInfo: '1.0.0', licenseConcluded: license, externalRefs: purl ? [{ referenceCategory: 'PACKAGE-MANAGER', referenceType: 'purl', referenceLocator: purl }] : [], ...extra });
  const sbom = {
    spdxVersion: 'SPDX-2.3',
    packages: [
      pkg('self', undefined, 'pkg:github/o/r@main', { licenseDeclared: 'MIT' }),
      ...Array.from({ length: 4 }, (_, i) => pkg(`a${i}`, 'MIT', `pkg:npm/a${i}@1.0.0`)),
      ...Array.from({ length: 3 }, (_, i) => pkg(`b${i}`, 'ISC', `pkg:npm/b${i}@1.0.0`)),
      ...'cdefghij'.split('').map((c) => pkg(c, `L-${c}`, `pkg:PyPI/${c}@2`)),
      pkg('sin', 'NOASSERTION', 'pkg:githubactions/actions/checkout@4'),
      pkg('nada', undefined, null),
      pkg('declarada', undefined, 'pkg:npm/d@1', { licenseDeclared: 'Apache-2.0' }),
      pkg('sin-conclusion', 'NOASSERTION', 'pkg:npm/e@1', { licenseDeclared: 'Apache-2.0' }),
      pkg('rara', '<img src=x onerror=1>\u2066', 'pkg:npm/r@1'),
      null,
    ],
    relationships: [{ spdxElementId: 'SPDXRef-DOCUMENT', relatedSpdxElement: 'SPDXRef-self', relationshipType: 'DESCRIBES' }],
  };
  let reply = { body: { sbom } };
  gh.override = (path) => (path.includes('/dependency-graph/') ? reply : null);
  const asked = () => gh.calls.filter((c) => c.includes('/dependency-graph/'));
  const { src, errors, GB } = connect(gh);
  await src.cycle();
  assert.deepEqual(asked(), [], 'sin pedirla no se consulta');
  const both = await Promise.all([src.dependencies(), src.dependencies()]);
  assert.deepEqual(asked(), ['/repos/o/r/dependency-graph/sbom'], 'dos a la vez, una consulta');
  assert.equal(both[0], both[1]);
  const d = plain(both[0]);
  assert.equal(d.state, 'ok');
  assert.equal(d.total, 20, 'sin el repo mismo ni lo que no es un paquete');
  assert.deepEqual(d.licenses.slice(0, 4), [{ name: 'MIT', n: 4 }, { name: 'ISC', n: 3 }, { name: 'Apache-2.0', n: 2 }, { name: '<img src=x onerror=1>', n: 1 }], 'la más usada primero; a igual cuenta, por nombre, y sin marcas de dirección');
  assert.equal(d.licenses.length, 8, 'solo se nombran 8');
  assert.equal(d.otherLicenses, 4, 'las demás se cuentan juntas');
  assert.deepEqual(d.licenses.find((l) => l.name === 'Apache-2.0'), { name: 'Apache-2.0', n: 2 }, 'sin la concluida (o con NOASSERTION), la declarada');
  assert.equal(d.unlicensed, 2, 'NOASSERTION o sin licencia');
  assert.deepEqual(d.ecosystems, [{ name: 'npm', n: 10 }, { name: 'pypi', n: 8 }, { name: 'githubactions', n: 1 }], 'por el tipo del purl, en minúsculas; sin purl no cuenta');
  // sin dependencias
  reply = { body: { sbom: { packages: [pkg('self', 'MIT', 'pkg:github/o/r@main')], relationships: sbom.relationships } } };
  assert.deepEqual(plain(await src.dependencies()), { state: 'ok', total: 0, licenses: [], otherLicenses: 0, unlicensed: 0, ecosystems: [] });
  // una respuesta que no es un SBOM
  for (const body of [{}, { sbom: { packages: 'x' } }, []]) {
    reply = { body };
    assert.deepEqual(plain(await src.dependencies()), { state: 'error' }, JSON.stringify(body));
  }
  // el grafo de dependencias apagado (404) o sin permiso (403): no hay informe
  for (const status of [404, 403]) {
    reply = { status, body: { message: 'Not Found' } };
    assert.deepEqual(plain(await src.dependencies()), { state: 'none' }, String(status));
  }
  reply = { status: 500, body: { message: 'x' } };
  await assert.rejects(src.dependencies(), (e) => e.kind === 'http', 'un 500 se dice');
  await assert.rejects((reply = { status: 403, headers: { 'x-ratelimit-remaining': '0' }, body: { message: 'API rate limit exceeded' } }, src.dependencies()), (e) => e.kind === 'rate', 'la cuota agotada no es «sin informe»');
  assert.equal(errors.length, 0, 'nada de esto es un error del grafo');
  const n = asked().length;
  src.host = 'gitea';
  assert.equal(await src.dependencies(), null, 'una fuente que hereda de esta no pregunta');
  assert.equal(asked().length, n);
});
