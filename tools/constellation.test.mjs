#!/usr/bin/env node
/* Pruebas de js/constellation.js: la disposición de la constelación de repos, con datos fijos.

     node --test                          todas las pruebas (archivos *.test.mjs)
     node tools/constellation.test.mjs    solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ctx = vm.createContext({ window: { GB: {} } });
vm.runInContext(readFileSync(join(root, 'js', 'constellation.js'), 'utf8'), ctx, { filename: 'constellation.js' });
const C = ctx.window.GB.constellation;
const place = (items) => JSON.parse(JSON.stringify(C.place(items)));

const repos = (n) => Array.from({ length: n }, (_, i) => ({ key: `o/r${i}`, commits: (i * 37) % 400 }));

test('sin repos no hay galaxias; con uno, está al centro', () => {
  assert.deepEqual(place([]), []);
  const [g] = place([{ key: 'o/a', commits: 5 }]);
  assert.equal(g.key, 'o/a');
  assert.ok(Math.abs(g.x - 50) < 1e-9 && Math.abs(g.y - 50) < 1e-9);
});

test('10 repos: en el orden dado, dentro del cuadro y sin tocarse', () => {
  const items = repos(10);
  const spots = place(items);
  assert.deepEqual(spots.map((s) => s.key), items.map((i) => i.key));
  for (const s of spots) {
    assert.ok(s.r > 0 && s.x - s.r >= 0 && s.x + s.r <= 100 && s.y - s.r >= 0 && s.y + s.r <= 100, JSON.stringify(s));
  }
  for (let i = 0; i < spots.length; i++)
    for (let j = i + 1; j < spots.length; j++)
      assert.ok(Math.hypot(spots[i].x - spots[j].x, spots[i].y - spots[j].y) >= spots[i].r + spots[j].r, `${i} toca a ${j}`);
});

for (const n of [20, 100, 200]) test(`${n} repos: todos caben en el cuadro y sin tocarse (100 es el tope, y puede haber otros tantos sin pestaña)`, () => {
  const spots = place(repos(n));
  assert.equal(spots.length, n);
  for (const s of spots) assert.ok(s.r > 0 && s.x - s.r >= 0 && s.x + s.r <= 100 && s.y - s.r >= 0 && s.y + s.r <= 100, JSON.stringify(s));
  for (let i = 0; i < spots.length; i++)
    for (let j = i + 1; j < spots.length; j++)
      assert.ok(Math.hypot(spots[i].x - spots[j].x, spots[i].y - spots[j].y) >= spots[i].r + spots[j].r, `${i} toca a ${j}`);
});

test('más commits, galaxia más grande, y la mayor queda al centro', () => {
  const spots = place([{ key: 'chico', commits: 3 }, { key: 'grande', commits: 900 }, { key: 'medio', commits: 80 }]);
  const by = Object.fromEntries(spots.map((s) => [s.key, s]));
  assert.ok(by.grande.r > by.medio.r && by.medio.r > by.chico.r);
  assert.ok(Math.abs(by.grande.x - by.chico.x) + Math.abs(by.grande.y - by.chico.y) > 0);
  const dist = (s) => Math.hypot(s.x - 50, s.y - 50);
  assert.ok(dist(by.grande) <= dist(by.medio) && dist(by.grande) <= dist(by.chico));
});

test('la disposición es estable: lo mismo da lo mismo', () => {
  assert.deepEqual(place(repos(10)), place(repos(10)));
});

test('radio y tono: repos sin commits cargados no rompen, el tono es estable', () => {
  assert.equal(C.radiusOf(0, 0), 1);
  assert.equal(C.radiusOf(undefined, 10), 1);
  assert.ok(C.radiusOf(10, 10) > C.radiusOf(1, 10));
  assert.equal(C.hueOf('o/a'), C.hueOf('o/a'));
  assert.ok(C.hueOf('o/a') >= 0 && C.hueOf('o/a') < 360);
  assert.equal(place([{ key: 'a' }, { key: 'b' }]).length, 2);
});

test('el orden: pestañas tal cual, actividad por commits y nombre sin mayúsculas ni acentos; empata por pestaña', () => {
  const items = [
    { key: 'o/b', name: 'o/beta', commits: 10 },
    { key: 'o/a', name: 'o/Árbol', commits: 90 },
    { key: 'o/c', name: 'o/ceta', commits: 10 },
    { key: 'o/d', name: 'o/alfa', commits: 0 },
  ];
  const keys = (mode) => C.sortItems(items, mode).map((i) => i.key);
  assert.deepEqual(keys('tabs'), ['o/b', 'o/a', 'o/c', 'o/d']);
  assert.deepEqual(keys('desconocido'), keys('tabs'));
  assert.deepEqual(keys('activity'), ['o/a', 'o/b', 'o/c', 'o/d']);
  assert.deepEqual(keys('name'), ['o/d', 'o/a', 'o/b', 'o/c']);
  const withPrs = items.map((it, i) => ({ ...it, prs: [0, 2, 7, 2][i] }));
  assert.deepEqual(C.sortItems(withPrs, 'prs').map((i) => i.key), ['o/c', 'o/a', 'o/d', 'o/b'], 'más PRs abiertos primero; empata por pestaña');
  assert.deepEqual(C.sortItems(items, 'prs').map((i) => i.key), keys('tabs'), 'sin PRs cargados queda el orden de las pestañas');
  assert.equal(C.orderParam(new URLSearchParams('order=%20PRS%20')), 'prs');
  const withNew = items.map((it, i) => ({ ...it, fresh: [1, 0, 3, 1][i] }));
  assert.deepEqual(C.sortItems(withNew, 'new').map((i) => i.key), ['o/c', 'o/b', 'o/d', 'o/a'], 'más ramas nuevas primero; empata por pestaña');
  assert.deepEqual(C.sortItems(items, 'new').map((i) => i.key), keys('tabs'), 'sin ramas nuevas queda el orden de las pestañas');
  assert.equal(C.orderParam(new URLSearchParams('order=NEW')), 'new');
  const withIssues = items.map((it, i) => ({ ...it, issues: [3, null, 12, 3][i] }));
  assert.deepEqual(C.sortItems(withIssues, 'issues').map((i) => i.key), ['o/c', 'o/b', 'o/d', 'o/a'], 'más issues abiertos primero; sin dato cuenta como 0; empata por pestaña');
  assert.deepEqual(C.sortItems(items, 'issues').map((i) => i.key), keys('tabs'), 'sin issues cargados queda el orden de las pestañas');
  assert.equal(C.orderParam(new URLSearchParams('order=%20Issues')), 'issues');
  const withStars = items.map((it, i) => ({ ...it, stars: [40, null, 1200, 40][i] }));
  assert.deepEqual(C.sortItems(withStars, 'stars').map((i) => i.key), ['o/c', 'o/b', 'o/d', 'o/a'], 'más estrellas primero; sin dato cuenta como 0; empata por pestaña');
  assert.deepEqual(C.sortItems(items, 'stars').map((i) => i.key), keys('tabs'), 'sin estrellas cargadas queda el orden de las pestañas');
  assert.equal(C.orderParam(new URLSearchParams('order=STARS')), 'stars');
  const withForks = items.map((it, i) => ({ ...it, forks: [5, null, 90, 5][i] }));
  assert.deepEqual(C.sortItems(withForks, 'forks').map((i) => i.key), ['o/c', 'o/b', 'o/d', 'o/a'], 'más forks primero; sin dato cuenta como 0; empata por pestaña');
  assert.deepEqual(C.sortItems(items, 'forks').map((i) => i.key), keys('tabs'), 'sin forks cargados queda el orden de las pestañas');
  assert.equal(C.orderParam(new URLSearchParams('order=%20Forks')), 'forks');
  const withLast = items.map((it, i) => ({ ...it, last: [2e12, null, 3e12, 2e12][i], state: ['live', 'loading', 'live', 'live'][i] }));
  assert.deepEqual(C.sortItems(withLast, 'recent').map((i) => i.key), ['o/c', 'o/b', 'o/d', 'o/a'], 'el commit más reciente primero; empata por pestaña; sin fecha (cargando o vacío) al final');
  const someEmpty = items.map((it, i) => ({ ...it, last: [null, 5e11, undefined, 9e11][i] }));
  assert.deepEqual(C.sortItems(someEmpty, 'recent').map((i) => i.key), ['o/d', 'o/a', 'o/b', 'o/c'], 'los que no tienen commits van al final, en el orden de las pestañas');
  assert.deepEqual(C.sortItems(items, 'recent').map((i) => i.key), keys('tabs'), 'sin fechas cargadas queda el orden de las pestañas');
  assert.equal(C.orderParam(new URLSearchParams('order=RECENT')), 'recent');
  const withRelease = items.map((it, i) => ({ ...it, release: [{ commits: 0 }, null, { commits: 12 }, { commits: 3 }][i] }));
  assert.deepEqual(C.sortItems(withRelease, 'release').map((i) => i.key), ['o/c', 'o/d', 'o/b', 'o/a'], 'más commits sin publicar primero; al día, después; sin tags, al final');
  assert.deepEqual(C.sortItems(items, 'release').map((i) => i.key), keys('tabs'), 'sin tags queda el orden de las pestañas');
  assert.equal(C.orderParam(new URLSearchParams('order=Release')), 'release');
  assert.deepEqual(items.map((i) => i.key), ['o/b', 'o/a', 'o/c', 'o/d'], 'no toca la lista original');
});

test('?order=activity o ?order=name abre ordenada; lo desconocido o vacío deja el orden de las pestañas', () => {
  const q = (s) => new URLSearchParams(s);
  assert.equal(C.orderParam(q('order=activity')), 'activity');
  assert.equal(C.orderParam(q('order=%20Activity%20')), 'activity');
  assert.equal(C.orderParam(q('order=name')), 'name');
  assert.equal(C.orderParam(q('order=%20NAME%20')), 'name');
  assert.equal(C.orderParam(q('order=')), null);
  assert.equal(C.orderParam(q('order=otro')), null);
  assert.equal(C.orderParam(q('repo=o/a')), null);
});

test('?constellation=texto deja los repos cuyo nombre lo contiene, sin mayúsculas ni acentos', () => {
  const q = (s) => new URLSearchParams(s);
  assert.equal(C.filterParam(q('constellation=%20Api%20')), 'Api');
  assert.equal(C.filterParam(q('constellation=')), '');
  assert.equal(C.filterParam(q('repo=o/a')), '');
  assert.equal(C.filterParam(q('constellation=' + 'x'.repeat(300))).length, 100);
  const items = [{ name: 'o/Café-API' }, { name: 'o/web' }, { name: 'o/api-docs' }];
  assert.deepEqual(C.filterItems(items, 'api').map((i) => i.name), ['o/Café-API', 'o/api-docs']);
  assert.deepEqual(C.filterItems(items, 'CAFE').map((i) => i.name), ['o/Café-API']);
  assert.deepEqual(C.filterItems(items, 'nada'), []);
  assert.deepEqual(C.filterItems(items, '  '), items);
  assert.notEqual(C.filterItems(items, ''), items, 'no devuelve la misma lista');
});

test('?recent=N deja los repos con actividad en los últimos N días; sin fecha solo se conserva el que carga', () => {
  const q = (s) => new URLSearchParams(s);
  assert.equal(C.recentParam(q('recent=30')), 30);
  assert.equal(C.recentParam(q('recent=%207%20')), 7);
  assert.equal(C.recentParam(q('recent=0.5')), 0.5);
  assert.equal(C.recentParam(q('recent=99999')), 3650);
  for (const bad of ['recent=', 'recent=0', 'recent=-3', 'recent=abc', 'recent=Infinity', 'repo=o/a']) assert.equal(C.recentParam(q(bad)), null, bad);
  const now = Date.UTC(2026, 10, 3);
  const items = [
    { name: 'o/hoy', last: now - 3600e3 },
    { name: 'o/mes', last: now - 29 * 864e5 },
    { name: 'o/viejo', last: now - 31 * 864e5 },
    { name: 'o/cargando', last: null, state: 'loading' },
    { name: 'o/vacio', last: null, state: 'live' },
    { name: 'o/error', last: undefined, state: 'error' },
  ];
  assert.deepEqual(C.recentItems(items, 30, now).map((i) => i.name), ['o/hoy', 'o/mes', 'o/cargando']);
  assert.deepEqual(C.recentItems(items, 1, now).map((i) => i.name), ['o/hoy', 'o/cargando']);
  assert.deepEqual(C.recentItems(items, null, now), items);
  assert.notEqual(C.recentItems(items, null, now), items, 'no devuelve la misma lista');
});

test('las ramas nuevas de la semana: cada nombre una vez, solo los últimos 7 días y solo creaciones', () => {
  const now = Date.UTC(2026, 10, 5, 12);
  const day = 864e5;
  const acts = [
    { id: 1, kind: 'branch-create', branch: 'feat/a', time: now - day },
    { id: 2, kind: 'branch-create', branch: 'feat/a', time: now - 2 * day }, // la misma rama vista dos veces
    { id: 3, kind: 'branch-create', branch: 'feat/b', time: now - 6 * day },
    { id: 4, kind: 'branch-create', branch: 'vieja', time: now - 8 * day }, // fuera de la semana
    { id: 5, kind: 'branch-create', branch: 'futura', time: now + day }, // después de ahora
    { id: 6, kind: 'push', branch: 'feat/c', time: now - day }, // no es una creación
    { id: 7, kind: 'branch-create', time: now - day }, // sin nombre: cuenta por su id
    { id: 8, kind: 'branch-create', branch: 'sin-hora' },
    null,
  ];
  assert.equal(C.newBranches(acts, now), 3);
  assert.equal(C.newBranches(acts, now, 1.5), 2, 'otra ventana de días');
  assert.equal(C.newBranches([], now), 0);
  assert.equal(C.newBranches(undefined, now), 0);
});

test('ordenar por ramas nuevas con la actividad de cada repo, como la arma la app', () => {
  const now = Date.UTC(2026, 10, 5, 12);
  const feed = [
    { id: 'a1', repo: 'o/a', kind: 'branch-create', branch: 'x', time: now - 1000 },
    { id: 'b1', repo: 'o/b', kind: 'branch-create', branch: 'x', time: now - 1000 },
    { id: 'b2', repo: 'o/b', kind: 'branch-create', branch: 'y', time: now - 2000 },
    { id: 'c1', repo: 'o/c', kind: 'push', branch: 'z', time: now - 1000 },
  ];
  const tabs = ['o/c', 'o/a', 'o/b'].map((key) => ({ key, name: key, fresh: C.newBranches(feed.filter((a) => a.repo === key), now) }));
  assert.deepEqual(tabs.map((t) => t.fresh), [0, 1, 2], 'cada repo cuenta solo lo suyo');
  assert.deepEqual(C.sortItems(tabs, 'new').map((t) => t.key), ['o/b', 'o/a', 'o/c']);
});

test('issues abiertos con lo ya cargado: aparte si la API los da aparte; si vienen con los PRs, se restan los PRs', () => {
  assert.equal(C.openIssues({ repo: { openIssues: 7 }, totalPulls: 3 }), 7, 'GitLab y Gitea los dan aparte: los PRs no se restan');
  assert.equal(C.openIssues({ repo: { openItems: 10 }, totalPulls: 4, pulls: new Map([[1, {}]]) }), 6, 'GitHub: issues y PRs juntos, menos los PRs');
  assert.equal(C.openIssues({ repo: { openItems: 10 }, totalPulls: 2, pulls: new Map([[1, {}], [2, {}], [3, {}]]) }), 7, 'cuenta los PRs que haya, del total o de la lista');
  assert.equal(C.openIssues({ repo: { openItems: 2 }, totalPulls: 5 }), 0, 'nunca negativo (el total del repo es de antes)');
  assert.equal(C.openIssues({ repo: {} }), null, 'sin dato (Bitbucket, Azure, un repo local): null');
  assert.equal(C.openIssues({ repo: { openItems: null } }), null);
  assert.equal(C.openIssues({ repo: { openItems: 9 }, pullsUnknown: true, pulls: new Map() }), null, 'un token que no puede ver los PRs: no se sabe cuántos restar');
  const prs = (d) => ({ ...C.openPrs(d) });
  const lista = (n) => new Map(Array.from({ length: n }, (_, i) => [i, {}]));
  assert.deepEqual(prs({ repo: {}, pulls: lista(3), totalPulls: 0 }), { n: 3, partial: false });
  assert.deepEqual(prs({ repo: {}, pulls: lista(50) }), { n: 50, partial: true }, 'una página entera sin total: puede haber más');
  assert.deepEqual(prs({ repo: {}, pulls: lista(50), totalPulls: 200 }), { n: 200, partial: false });
  for (const d of [{ repo: { local: true } }, { repo: { practice: true } }, { repo: {}, pullsUnknown: true, pulls: lista(0) }]) assert.deepEqual(prs(d), { n: null, partial: false });
  assert.equal(C.openIssues(null), null);
});

test('estrellas con lo ya cargado: el total de la consulta del repo, o null si la fuente no lo da', () => {
  assert.equal(C.starsOf({ repo: { stars: 1234 } }), 1234);
  assert.equal(C.starsOf({ repo: { stars: 0 } }), 0, 'cero estrellas es un dato, no un hueco');
  assert.equal(C.starsOf({ repo: { stars: -3 } }), 0, 'nunca negativo');
  assert.equal(C.starsOf({ repo: {} }), null, 'sin dato (Bitbucket, Azure, un repo local): null');
  assert.equal(C.starsOf({ repo: { stars: null } }), null);
  assert.equal(C.starsOf(null), null);
});

test('forks con lo ya cargado: el total de la consulta del repo, o null si la fuente no lo da', () => {
  assert.equal(C.forksOf({ repo: { forks: 87 } }), 87);
  assert.equal(C.forksOf({ repo: { forks: 0 } }), 0, 'cero forks es un dato, no un hueco');
  assert.equal(C.forksOf({ repo: { forks: -2 } }), 0, 'nunca negativo');
  assert.equal(C.forksOf({ repo: { stars: 5 } }), null, 'sin dato (Bitbucket, Azure, un repo local): null; no toma las estrellas');
  assert.equal(C.forksOf({ repo: { forks: null } }), null);
  assert.equal(C.forksOf(null), null);
});

test('cada galaxia dice, junto a sus commits y ramas, cuánto hace de su commit más reciente ya cargado; nada si carga o está vacía', () => {
  const NOW = 1_800_000_000_000;
  const text = (k, p) => (k === 'constellation.stats' ? `commits: ${p.commits} · ramas: ${p.branches}` : k === 'tabs.unread' ? `${p.n} sin ver` : k);
  const ago = (ms) => `hace ${(NOW - ms) / 3600e3} h`;
  const fmt = (n) => `#${n}`;
  const d = C.describe({ name: 'o/a', commits: 12, branches: 3, last: NOW - 3 * 3600e3, unread: 2 }, { text, fmt, ago });
  // el lector de pantalla lo lee en el nombre de la galaxia; el globo lo muestra junto a las cifras
  assert.equal(d.label, 'o/a, commits: #12 · ramas: #3, hace 3 h, 2 sin ver');
  assert.equal(d.title, 'o/a · commits: #12 · ramas: #3 · hace 3 h');
  // lo que falta publicar (ítem 303): solo si falta algo, y avisa si la cuenta puede no ser exacta
  const conTag = (commits, partial = false) => C.describe({ name: 'o/a', commits: 9, branches: 1, last: NOW, release: { branch: 'main', commits, tag: { name: 'v2', time: NOW - 5 * 3600e3 }, partial } }, { ago, text: (k, p) => (k === 'health.unreleasedLine' ? `${p.commits} en ${p.branch} desde ${p.tag} (${p.ago})` : k === 'galaxy.commits' ? `${p.n} commits` : k === 'health.unreleasedPartial' ? 'quizá' : 'cifras') });
  assert.equal(conTag(4).label, 'o/a, cifras, hace 0 h, 4 commits en main desde v2 (hace 5 h)');
  assert.equal(conTag(4, true).title, 'o/a · cifras · hace 0 h · 4 commits en main desde v2 (hace 5 h). quizá');
  assert.equal(conTag(0).title, 'o/a · cifras · hace 0 h');
  // el tag quedó fuera de lo cargado: al menos todo lo cargado, y se dice; la frase sigue, así que sin su punto final
  const real = { 'health.unreleasedLine': '{commits} en {branch} desde {tag} ({ago})', 'galaxy.commits': '{n} commits', 'health.unreleasedPartial': 'Puede no ser exacta.', 'notes.tagsOut': 'Ningún tag cargado está en {branch}' };
  const say = (k, p = {}) => (real[k] ?? 'cifras').replace(/\{(\w+)\}/g, (_, x) => p[x]);
  const de = (release) => C.describe({ name: 'o/a', commits: 9, branches: 1, last: NOW, release }, { ago, text: say }).title;
  assert.equal(de({ branch: 'main', commits: 100, tag: null, partial: true }), 'o/a · cifras · hace 0 h · 100 commits. Ningún tag cargado está en main');
  assert.equal(de({ branch: 'main', commits: 4, tag: { name: 'v2', time: 0 }, partial: true }), 'o/a · cifras · hace 0 h · 4 commits en main desde v2. Puede no ser exacta');
  // la que carga o está vacía no tiene `last`: no dice nada de tiempo (y ni siquiera se llama al formato)
  const never = () => assert.fail('sin commit cargado no se formatea ninguna fecha');
  for (const last of [null, undefined, NaN, 'ayer']) {
    const e = C.describe({ name: 'o/b', commits: 0, branches: 0, last, state: 'loading' }, { text, ago: never });
    assert.equal(e.label, 'o/b, commits: 0 · ramas: 0');
    assert.equal(e.title, 'o/b · commits: 0 · ramas: 0');
  }
  // quien monta la constelación sin `ago` sigue viendo nombre y cifras
  assert.equal(C.describe({ name: 'o/c', commits: 1, branches: 1, last: NOW }, { text }).title, 'o/c · commits: 1 · ramas: 1');
});

test('una galaxia quieta (su commit más reciente cargado tiene más de 30 días) lo dice en su nombre y su globo; las que cargan o no tienen fecha no', () => {
  const NOW = 1_800_000_000_000;
  const DAY = 864e5;
  const text = (k, p) => (k === 'constellation.stats' ? `c${p.commits}/r${p.branches}` : k === 'textview.quiet' ? 'sin actividad hace más de 30 días' : k);
  const ago = () => 'hace mucho';
  assert.equal(C.QUIET_DAYS, 30);
  assert.equal(C.isQuiet({ last: NOW - 31 * DAY }, NOW), true);
  assert.equal(C.isQuiet({ last: NOW - 30 * DAY }, NOW), false, 'justo 30 días aún no es quieta');
  assert.equal(C.isQuiet({ last: NOW - 2 * DAY }, NOW), false);
  assert.equal(C.isQuiet({ last: NOW - 90 * DAY, state: 'loading' }, NOW), false, 'a medio cargar, con commits viejos todavía, no se marca');
  for (const last of [null, undefined, NaN, 'ayer']) assert.equal(C.isQuiet({ last, state: 'loading' }, NOW), false, 'sin fecha no hay nada que decir');
  const q = C.describe({ name: 'o/q', commits: 4, branches: 1, last: NOW - 90 * DAY, unread: 1 }, { text, ago, now: NOW });
  assert.equal(q.label, 'o/q, c4/r1, hace mucho, sin actividad hace más de 30 días, tabs.unread');
  assert.equal(q.title, 'o/q · c4/r1 · hace mucho · sin actividad hace más de 30 días');
  const live = C.describe({ name: 'o/v', commits: 4, branches: 1, last: NOW - DAY }, { text, ago, now: NOW });
  assert.ok(!/sin actividad/.test(live.label + live.title));
  const loading = C.describe({ name: 'o/l', commits: 0, branches: 0, state: 'loading' }, { text, ago, now: NOW });
  assert.ok(!/sin actividad/.test(loading.label));
});

test('una organización seguida: sus repos sin pestaña son galaxias tenues con su último push, hasta 100 por dueño y sin repetir', () => {
  const keyOf = ({ owner, name }) => `${owner}/${name}`.toLowerCase();
  const push = (i) => new Date(Date.UTC(2026, 9, 1) - i * 3600e3).toISOString();
  const acme = Array.from({ length: 130 }, (_, i) => ({ owner: 'acme', name: `r${i}`, pushedAt: push(i), private: false }));
  acme[3].pushedAt = null; // sin fecha: la galaxia no la inventa
  const lists = { acme, ana: [{ owner: 'Ana', name: 'Notas', pushedAt: push(0) }, { owner: 'acme', name: 'r5', pushedAt: push(5) }] };
  const open = new Set(['acme/r0', 'acme/r2']); // las que tienen pestaña no se repiten como galaxia tenue
  const ghosts = JSON.parse(JSON.stringify(C.ghostItems(lists, open, keyOf)));
  assert.equal(C.ORG_MAX, 100);
  // de acme, los 100 primeros de su lista (la de push más reciente) menos los 2 con pestaña; de ana, el suyo (r5 ya estaba)
  assert.equal(ghosts.length, 98 + 1);
  assert.deepEqual(ghosts.slice(0, 3).map((g) => g.key), ['acme/r1', 'acme/r3', 'acme/r4']);
  assert.ok(!ghosts.some((g) => g.key === 'acme/r100'), 'pasado el tope de la lista no entra');
  assert.equal(ghosts.filter((g) => g.key === 'acme/r5').length, 1, 'un repo en dos listas, una sola galaxia');
  const notas = ghosts.find((g) => g.key === 'ana/notas');
  assert.deepEqual(notas, { key: 'ana/notas', name: 'Ana/Notas', owner: 'Ana', repo: 'Notas', ghost: true, state: 'ghost', commits: 0, branches: 0, last: Date.parse(push(0)) });
  assert.equal(ghosts.find((g) => g.key === 'acme/r3').last, null);
  // sin listas (ninguna organización seguida, o su lista no llegó) no hay galaxias tenues
  assert.deepEqual(JSON.parse(JSON.stringify(C.ghostItems({}, open, keyOf))), []);
  assert.deepEqual(JSON.parse(JSON.stringify(C.ghostItems(null, open, keyOf))), []);
  assert.deepEqual(JSON.parse(JSON.stringify(C.ghostItems({ x: 'no es una lista', y: [null, { owner: 'y' }] }, open, keyOf))), []);
});

test('una organización de más de 100 repos: las páginas que se piden se suman sin repetir, y la renovada manda (ítem 221)', () => {
  const plain = (x) => JSON.parse(JSON.stringify(x));
  const repo = (name, pushedAt) => ({ owner: 'acme', name, pushedAt });
  const first = [repo('a', '2026-10-09T00:00:00Z'), repo('b', '2026-10-08T00:00:00Z')];
  const all = C.mergeList(first, [repo('b', '2026-10-08T00:00:00Z'), repo('c', '2026-10-01T00:00:00Z')]);
  assert.deepEqual(plain(all.map((p) => p.name)), ['a', 'b', 'c'], 'la página nueva va al final, sin el que ya estaba');
  // la renovación trae solo la primera página: c recibió un push y subió, b bajó de página y no se pierde
  const again = C.mergeList(all, [repo('c', '2026-10-10T00:00:00Z'), repo('a', '2026-10-09T00:00:00Z')], true);
  assert.deepEqual(plain(again), [repo('c', '2026-10-10T00:00:00Z'), repo('a', '2026-10-09T00:00:00Z'), repo('b', '2026-10-08T00:00:00Z')]);
  const long = Array.from({ length: 230 }, (_, i) => repo(`r${i}`, null));
  assert.deepEqual(plain(C.pagesOf(long).map((p) => p.length)), [100, 100, 30]);
  assert.deepEqual(plain(C.pagesOf(undefined)), []);
});

test('una galaxia sin pestaña dice su último push y que no tiene pestaña, sin commits ni ramas que no se cargaron', () => {
  const NOW = 1_800_000_000_000;
  const DAY = 864e5;
  const text = (k, p) => (k === 'constellation.pushed' ? `último push ${p.ago}` : k === 'constellation.ghost' ? 'sin pestaña: elígela para abrirla' : k === 'textview.quiet' ? 'sin actividad hace más de 30 días' : k);
  const ago = (ms) => `hace ${(NOW - ms) / DAY} d`;
  const g = { key: 'acme/web', name: 'acme/web', ghost: true, state: 'ghost', commits: 0, branches: 0, last: NOW - 2 * DAY };
  const d = C.describe(g, { text, ago, now: NOW });
  assert.equal(d.label, 'acme/web, último push hace 2 d, sin pestaña: elígela para abrirla');
  assert.equal(d.title, 'acme/web · último push hace 2 d · sin pestaña: elígela para abrirla');
  const old = C.describe({ ...g, last: NOW - 90 * DAY }, { text, ago, now: NOW });
  assert.equal(old.label, 'acme/web, último push hace 90 d, sin actividad hace más de 30 días, sin pestaña: elígela para abrirla');
  const never = C.describe({ ...g, last: null }, { text, ago: () => assert.fail('sin fecha no se formatea nada'), now: NOW });
  assert.equal(never.label, 'acme/web, sin pestaña: elígela para abrirla');
});

test('20 pestañas y 100 repos más de su organización: las 120 galaxias caben en el cuadro sin tocarse, las tenues afuera', () => {
  const items = [...repos(20), ...Array.from({ length: 100 }, (_, i) => ({ key: `acme/g${i}`, commits: 0, ghost: true }))];
  const spots = place(items);
  assert.equal(spots.length, 120);
  for (const s of spots) assert.ok(s.r > 0 && s.x - s.r >= 0 && s.x + s.r <= 100 && s.y - s.r >= 0 && s.y + s.r <= 100, JSON.stringify(s));
  for (let i = 0; i < spots.length; i++)
    for (let j = i + 1; j < spots.length; j++)
      assert.ok(Math.hypot(spots[i].x - spots[j].x, spots[i].y - spots[j].y) >= spots[i].r + spots[j].r, `${i} toca a ${j}`);
  // la espiral pone primero las de más commits: las tenues (sin commits cargados) quedan, en promedio, más afuera
  const far = (list) => list.reduce((sum, s) => sum + Math.hypot(s.x - 50, s.y - 50), 0) / list.length;
  assert.ok(far(spots.slice(20)) > far(spots.slice(0, 20)), 'las sin commits cargados van hacia afuera');
});

/* Las entregas después del plazo (ítem 222): con una tarea de GitHub Classroom seguida, `?plazo=AAAA-MM-DD` (o el campo
   de la constelación) marca las entregas cuyo último push, el de la lista que ya se pidió, es posterior a ese día. */
test('?plazo=AAAA-MM-DD: solo una fecha que existe; el plazo vence al terminar ese día, en la hora local', () => {
  const q = (s) => new URLSearchParams(s);
  assert.equal(C.dueParam(q('plazo=2026-01-15')), '2026-01-15');
  assert.equal(C.dueParam(q('plazo=%202026-01-15%20')), '2026-01-15');
  assert.equal(C.dueParam(q('plazo=2024-02-29')), '2024-02-29', 'un 29 de febrero bisiesto existe');
  for (const bad of ['plazo=', 'plazo=2026-02-30', 'plazo=2025-02-29', 'plazo=2026-13-01', 'plazo=2026-1-5', 'plazo=15-01-2026', 'plazo=mañana', 'plazo=2026-01-15T10:00', 'repo=o/a'])
    assert.equal(C.dueParam(q(bad)), null, bad);
  // el plazo vence al terminar ese día: lo de ese día llega a tiempo, lo del día siguiente no
  assert.equal(C.dueAt('2026-01-15'), new Date(2026, 0, 16).getTime());
  assert.equal(C.dueAt('2026-12-31'), new Date(2027, 0, 1).getTime(), 'el último día del año vence al empezar el siguiente');
  for (const bad of ['', null, undefined, '2026-02-30', 'ayer']) assert.equal(C.dueAt(bad), null, String(bad));
  // al escribir el año en el campo, Chromium pasa por 0002, 0020 y 0202: no son un plazo (todas saldrían tarde)
  for (const y of ['0002', '0020', '0202', '1969']) assert.equal(C.dueAt(`${y}-01-15`), null, y);
  assert.equal(C.dueAt('1970-01-01'), new Date(1970, 0, 2).getTime());
});

test('las entregas de una tarea: cada repo de su lista con su último push, hasta 100 por lista y sin repetir', () => {
  const keyOf = ({ owner, name }) => `${owner}/${name}`.toLowerCase();
  const t1 = Array.from({ length: 120 }, (_, i) => ({ owner: 'curso', name: `tarea-1-e${i}`, pushedAt: new Date(Date.UTC(2026, 0, 1) + i * 3600e3).toISOString() }));
  t1[2].pushedAt = null; // sin fecha: no la inventa
  const subs = C.submissions({ 'curso/tarea-1-*': t1, otra: [{ owner: 'curso', name: 'tarea-1-e0', pushedAt: t1[0].pushedAt }, null, { owner: 'x' }] }, keyOf);
  assert.equal(subs.size, 100, 'pasado el tope de la lista no entra, y un repo en dos listas es uno');
  assert.equal(subs.get('curso/tarea-1-e1'), Date.UTC(2026, 0, 1) + 3600e3);
  assert.equal(subs.get('curso/tarea-1-e2'), null);
  assert.ok(!subs.has('curso/tarea-1-e100'));
  assert.equal(C.submissions(null, keyOf).size, 0);
  assert.equal(C.submissions({ x: 'no es una lista' }, keyOf).size, 0);
});

test('una entrega está fuera de plazo si su último push es posterior al plazo; sin push, sin plazo o sin ser entrega, no', () => {
  const at = C.dueAt('2026-01-15');
  const sub = (pushed) => ({ sub: true, pushed });
  assert.equal(C.isLate(sub(new Date(2026, 0, 16, 0, 0, 1).getTime()), at), true, 'el día siguiente, ya tarde');
  assert.equal(C.isLate(sub(new Date(2026, 0, 15, 23, 59).getTime()), at), false, 'el mismo día del plazo llega a tiempo');
  assert.equal(C.isLate(sub(new Date(2026, 0, 10).getTime()), at), false);
  for (const pushed of [null, undefined, NaN]) assert.equal(C.isLate(sub(pushed), at), false, 'sin push conocido no se acusa a nadie');
  assert.equal(C.isLate({ pushed: new Date(2026, 1, 1).getTime() }, at), false, 'un repo que no es de la tarea no es una entrega');
  assert.equal(C.isLate(sub(new Date(2026, 1, 1).getTime()), null), false, 'sin plazo, nadie está fuera de él');
  const items = [sub(new Date(2026, 0, 10).getTime()), sub(new Date(2026, 0, 20).getTime()), sub(null), { name: 'o/otro', pushed: new Date(2026, 5, 1).getTime() }, sub(new Date(2026, 2, 1).getTime())];
  assert.deepEqual({ ...C.lateCount(items, at) }, { late: 2, total: 4 });
  assert.deepEqual({ ...C.lateCount(items, null) }, { late: 0, total: 4 });
  assert.deepEqual({ ...C.lateCount([], at) }, { late: 0, total: 0 });
});

test('una entrega fuera de plazo lo dice en su nombre accesible y en su globo, con pestaña o sin ella; a tiempo, no', () => {
  const NOW = 1_800_000_000_000;
  const DAY = 864e5;
  const at = NOW - 5 * DAY;
  const text = (k, p) => (k === 'constellation.stats' ? `c${p.commits}/r${p.branches}` : k === 'constellation.late' ? 'con push después del plazo' : k === 'constellation.pushed' ? `último push ${p.ago}` : k === 'constellation.ghost' ? 'sin pestaña' : k);
  const ago = (ms) => `hace ${(NOW - ms) / DAY} d`;
  const tab = { name: 'curso/tarea-1-ana', commits: 4, branches: 1, last: NOW - DAY, sub: true, pushed: NOW - DAY, unread: 1 };
  const late = C.describe(tab, { text, ago, now: NOW, due: at });
  assert.equal(late.label, 'curso/tarea-1-ana, c4/r1, hace 1 d, con push después del plazo, tabs.unread');
  assert.equal(late.title, 'curso/tarea-1-ana · c4/r1 · hace 1 d · con push después del plazo');
  const ghost = { name: 'curso/tarea-1-beto', ghost: true, state: 'ghost', commits: 0, branches: 0, last: NOW - 2 * DAY, sub: true, pushed: NOW - 2 * DAY };
  assert.equal(C.describe(ghost, { text, ago, now: NOW, due: at }).label, 'curso/tarea-1-beto, último push hace 2 d, con push después del plazo, sin pestaña');
  assert.equal(C.describe(ghost, { text, ago, now: NOW, due: at }).title, 'curso/tarea-1-beto · último push hace 2 d · con push después del plazo · sin pestaña');
  // a tiempo, sin plazo o sin ser entrega: lo de siempre
  const onTime = { ...tab, pushed: NOW - 9 * DAY };
  assert.ok(!/plazo/.test(C.describe(onTime, { text, ago, now: NOW, due: at }).label));
  assert.ok(!/plazo/.test(C.describe(tab, { text, ago, now: NOW }).label));
  assert.ok(!/plazo/.test(C.describe({ ...tab, sub: false }, { text, ago, now: NOW, due: at }).label));
});

test('mil repos de una organización: cada galaxia tiene su lugar, sin tocarse y sin que dibujar tarde (ítem 221)', () => {
  const t0 = process.cpuUsage(); // tiempo de CPU: el de reloj mide también a los vecinos de la máquina
  const spots = C.place(Array.from({ length: 1000 }, (_, i) => ({ key: `r${i}`, commits: i < 20 ? 1000 / (i + 1) : 0 })));
  const cpu = process.cpuUsage(t0);
  const ms = (cpu.user + cpu.system) / 1000;
  assert.equal(spots.length, 1000);
  let touching = 0;
  for (let i = 0; i < spots.length; i++) for (let j = 0; j < i; j++) if (Math.hypot(spots[i].x - spots[j].x, spots[i].y - spots[j].y) < spots[i].r + spots[j].r) touching++;
  assert.equal(touching, 0);
  assert.ok(ms < 2000, `${ms.toFixed(0)} ms`); // comparando con todas: unos 3000; con la cuadrícula, unos 150
});
