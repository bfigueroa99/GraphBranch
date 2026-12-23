import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** util.js en un contexto aislado cuyo localStorage guarda lo que se le diga (válido o corrupto). */
function load(saved, hostname = 'localhost', session = {}, extra = {}) {
  const ctx = vm.createContext({
    ...extra,
    console,
    setTimeout,
    clearTimeout,
    URL,
    AbortController,
    navigator: { onLine: true },
    document: { hidden: false, addEventListener() {}, removeEventListener() {} },
    addEventListener() {},
    removeEventListener() {},
    location: { hostname },
    sessionStorage: { getItem: (k) => session[k] ?? null, setItem: (k, v) => (session[k] = v), removeItem: (k) => delete session[k] },
    localStorage: { getItem: (k) => saved[k] ?? null, setItem: (k, v) => (saved[k] = v), removeItem: (k) => delete saved[k] },
  });
  ctx.window = ctx;
  vm.runInContext(readFileSync(join(root, 'js', 'util.js'), 'utf8'), ctx, { filename: 'util.js' });
  return ctx.GB.U;
}

test('U.store.get: un valor guardado de otro tipo que el esperado devuelve el valor por defecto', () => {
  const U = load({
    'graphbranch:pins:a/b': '{}',
    'graphbranch:filter:a/b': '{"a":1}',
    'graphbranch:depth': '"muchas"',
    'graphbranch:marks': '"si"',
    'graphbranch:ok': '["x"]',
  });
  assert.deepEqual([...U.store.get('pins:a/b', [])], []);
  assert.equal(U.store.get('filter:a/b', ''), '');
  assert.equal(U.store.get('depth', 40), 40);
  assert.equal(U.store.get('marks', true), true);
  assert.deepEqual([...U.store.get('ok', [])], ['x']);
  assert.equal(U.store.get('falta', 7), 7);
  assert.equal(U.store.get('owners', null) === null, true);
});

test('U.secret: en <usuario>.github.io el token va a sessionStorage y el de localStorage se muda y se borra', () => {
  const local = { 'graphbranch:token': '"ghp_viejo"' };
  const session = {};
  const U = load(local, 'ana.github.io', session);
  assert.equal(U.secret.get('token', ''), 'ghp_viejo');
  assert.equal('graphbranch:token' in local, false);
  assert.equal(session['graphbranch:token'], '"ghp_viejo"');
  U.secret.set('token', 'ghp_nuevo');
  assert.equal(U.secret.get('token', ''), 'ghp_nuevo');
  assert.equal('graphbranch:token' in local, false);
  U.secret.set('token', null);
  assert.equal(U.secret.get('token', ''), '');
  assert.equal(Object.keys(session).length, 0);
});

test('U.secret: en el panel de VS Code (GBSessionSecrets) el token no toca localStorage, aunque el origen sea 127.0.0.1', () => {
  // el puerto del servidor local cambia en cada sesión del panel: lo que quedara en localStorage se quedaría en el disco, en un origen que nadie vuelve a abrir
  const local = { 'graphbranch:gitlabToken': '"glpat-viejo"' };
  const session = { 'graphbranch:token': '"gho_sesion"' };
  const U = load(local, '127.0.0.1', session, { GBSessionSecrets: true });
  assert.equal(U.secret.shared(), true);
  assert.equal(U.secret.get('token', ''), 'gho_sesion');
  assert.equal(U.secret.get('gitlabToken', ''), 'glpat-viejo'); // el que hubiera quedado se muda a la sesión
  assert.deepEqual(Object.keys(local), []);
  U.secret.set('codebergToken', 'cb_x');
  assert.equal(session['graphbranch:codebergToken'], '"cb_x"');
  assert.deepEqual(Object.keys(local), []);
  // sin la marca, 127.0.0.1 es un origen como cualquier otro (el de las pruebas e2e): localStorage
  assert.equal(load({}, '127.0.0.1', {}).secret.shared(), false);
  assert.equal(load({}, '127.0.0.1', {}, { GBSessionSecrets: 'sí' }).secret.shared(), false);
});

test('U.secret: en otro origen el token sigue en localStorage', () => {
  const local = {};
  const session = {};
  const U = load(local, 'graphbranch.ejemplo.com', session);
  U.secret.set('token', 'ghp_x');
  assert.equal(local['graphbranch:token'], '"ghp_x"');
  assert.equal(Object.keys(session).length, 0);
  assert.equal(U.secret.get('token', ''), 'ghp_x');
});

test('U.safeUrl: solo deja pasar http(s); javascript:, data: y lo que no es texto salen vacíos', () => {
  const U = load({});
  assert.equal(U.safeUrl('https://github.com/a/b'), 'https://github.com/a/b');
  assert.equal(U.safeUrl('http://forge.local/a'), 'http://forge.local/a');
  for (const malo of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', '//evil.test/x', '', null, undefined, 7, {}]) {
    assert.equal(U.safeUrl(malo), '', String(malo));
  }
});

test('ningún enlace de la interfaz arma su href con una URL de la API sin pasar por U.safeUrl', () => {
  const dir = join(root, 'js');
  const sueltos = [];
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.js'))) {
    const src = readFileSync(join(dir, f), 'utf8');
    for (const m of src.matchAll(/href="\$\{U\.esc\((?!U\.safeUrl)([^)]*)\)\}"|\.href = (?!GB\.U\.safeUrl|U\.safeUrl)((?:\w+\.)+url)\b/g)) sueltos.push(`${f}: ${m[0]}`);
  }
  assert.deepEqual(sueltos, []);
});

test('cleanAlias: recorta, junta espacios, limita a 40 letras y vacío es sin alias', () => {
  const U = load({});
  assert.equal(U.cleanAlias('  mi   repo \n'), 'mi repo');
  assert.equal(U.cleanAlias('   '), '');
  assert.equal(U.cleanAlias(null), '');
  assert.equal(U.cleanAlias(42), '');
  assert.equal([...U.cleanAlias('a'.repeat(100))].length, 40);
  assert.equal([...U.cleanAlias('😀'.repeat(60))].length, 40); // por letras, sin partir un emoji
});

test('statusKey: un 404 o la cuota agotada no se rotulan «Sin conexión»', () => {
  const U = load({});
  assert.equal(U.statusKey({ state: 'live' }), 'status.live');
  assert.equal(U.statusKey({ state: 'error', error: { kind: 'notfound' } }), 'status.errorNotFound');
  assert.equal(U.statusKey({ state: 'error', error: { kind: 'rate' } }), 'status.errorRate');
  assert.equal(U.statusKey({ state: 'error', error: { kind: 'auth' } }), 'status.errorAuth');
  assert.equal(U.statusKey({ state: 'error', error: { kind: 'empty' } }), 'status.errorEmpty'); // un repo sin commits no es «Sin conexión»
  // un 500, 502 o 409 llegó por la red: falla el servicio, no la wifi (pendiente 13 de la iteración 303)
  assert.equal(U.statusKey({ state: 'error', error: { kind: 'http' } }), 'status.errorService');
  assert.equal(U.statusKey({ state: 'error', error: { kind: 'http', git: true } }), 'status.errorGit', 'un repo de esta máquina no tiene servicio');
  assert.equal(U.statusKey({ state: 'error', error: { kind: 'graphql' } }), 'status.errorService');
  // salvo el 407 del proxy y el 511 del portal cautivo: ahí sí falla la red de la persona
  assert.equal(U.statusKey({ state: 'error', error: { kind: 'http', status: 407 } }), 'status.error');
  assert.equal(U.statusKey({ state: 'error', error: { kind: 'http', status: 511 } }), 'status.error');
  assert.equal(U.statusKey({ state: 'error', error: { kind: 'http', status: 502 } }), 'status.errorService');
  assert.equal(U.statusKey({ state: 'error', error: { kind: 'network' } }), 'status.error');
  assert.equal(U.statusKey({ state: 'error' }), 'status.error');
  assert.equal(U.statusKey({ state: 'inventado' }), null);
});

test('U.spreadRepos: «Mis repos» da primero una pestaña a cada dueño sin ninguna y después los de push más reciente', () => {
  const U = load({});
  const r = (owner, name, day) => ({ owner, name, pushedAt: `2026-11-${String(day).padStart(2, '0')}T00:00:00Z` });
  const yo = [r('ana', 'notas', 20), r('ana', 'blog', 18), r('ana', 'viejo', 2)];
  const acme = [r('acme', 'api', 19), r('acme', 'web', 17), r('acme', 'docs', 16)];
  const quieta = [r('quieta', 'unico', 1)];
  const names = (list) => Array.from(list, (p) => `${p.owner}/${p.name}`);
  // con 4 pestañas libres: el más reciente de cada dueño (también el de la organización quieta) y después el más reciente que queda
  assert.deepEqual(names(U.spreadRepos([yo, acme, quieta], 4)), ['ana/notas', 'acme/api', 'ana/blog', 'quieta/unico']);
  // con 2, los dueños de push más reciente primero: la quieta se queda sin pestaña
  assert.deepEqual(names(U.spreadRepos([yo, acme, quieta], 2)), ['ana/notas', 'acme/api']);
  // un dueño con un repo ya abierto no necesita otro: lo que queda va a los de push más reciente
  const open = new Set(['acme/web']);
  const isOpen = (p) => open.has(`${p.owner}/${p.name}`);
  assert.deepEqual(names(U.spreadRepos([yo, acme, quieta], 3, isOpen)), ['ana/notas', 'acme/api', 'quieta/unico']);
  assert.deepEqual(names(U.spreadRepos([yo, acme, quieta], 2, isOpen)), ['ana/notas', 'quieta/unico'], 'acme ya tiene pestaña: la quieta va antes que el segundo de acme');
  // sin lugar, nada; con lugar de sobra, todos una vez, sin los abiertos
  assert.deepEqual(names(U.spreadRepos([yo, acme], 0)), []);
  assert.equal(U.spreadRepos([yo, acme, quieta], 50, isOpen).length, 6);
  // listas vacías, rotas o sin fecha no rompen nada
  assert.deepEqual(names(U.spreadRepos([[], null, [{ owner: 'x', name: 'y', pushedAt: null }, null]], 5)), ['x/y']);
  assert.deepEqual(names(U.spreadRepos(null, 5)), []);
  const listedTwice = [
    [{ owner: 'Acme', name: 'Core', pushedAt: '2026-10-10' }],
    [{ owner: 'acme', name: 'core', pushedAt: '2026-10-09' }, { owner: 'acme', name: 'docs', pushedAt: '2026-10-08' }],
  ];
  assert.deepEqual(names(U.spreadRepos(listedTwice, 2)), ['Acme/Core', 'acme/docs']);
});

test('U.prSize y U.prSizeText (ítem 254): solo tres enteros de 0 en adelante, y «+N −M» aislado de izquierda a derecha', () => {
  const U = load({});
  U.fmtNum = String; // sin el i18n de la página: lo que se prueba es la forma, no el formato del idioma
  const ctxGB = { i18n: { t: (k, p) => `${p.n} files` } };
  assert.deepEqual(JSON.parse(JSON.stringify(U.prSize(120, 8, 4))), { add: 120, del: 8, files: 4 });
  for (const bad of [['1', 0, 1], [-1, 0, 1], [1.5, 0, 1], [1, 0, undefined], [1, null, 1]]) assert.equal(U.prSize(...bad), null, JSON.stringify(bad));
  const text = vm.runInNewContext(`(${readFileSync(join(root, 'js', 'util.js'), 'utf8').match(/U\.prSizeText = (\(size\) => [^\n]+);/)[1]})`, { U, GB: ctxGB })({ add: 120, del: 8, files: 4 });
  // en árabe o en hebreo los signos sin número delante se irían al otro lado: van entre U+2066 y U+2069
  assert.equal(text, '\u2066+120 −8\u2069 · 4 files');
});

test('U.inHours: un horario del reloj del equipo, también si cruza la medianoche (ítem 305)', () => {
  const U = load({});
  const a = (h, m = 0) => new Date(2026, 11, 23, h, m);
  const dentro = (from, to) => [0, 6, 8, 12, 21, 22, 23].filter((h) => U.inHours(from, to, a(h)));
  assert.deepEqual(dentro('22:00', '08:00'), [0, 6, 22, 23], 'de noche, y a las 8 en punto ya avisa');
  assert.deepEqual(dentro('08:00', '21:30'), [8, 12, 21]);
  assert.equal(U.inHours('08:00', '21:30', a(21, 29)), true);
  assert.equal(U.inHours('08:00', '21:30', a(21, 30)), false);
  assert.deepEqual(dentro('00:00', '06:00'), [0]);
  assert.deepEqual(dentro('22:00', '00:00'), [22, 23]);
  assert.equal(dentro('22:00', '22:00').length, 7, 'de una hora a la misma, el día entero');
  for (const [f, t] of [['', ''], [undefined, undefined], ['22:00', ''], ['25:00', '08:00'], ['9:00', '10:00'], [22, 8]]) assert.deepEqual(dentro(f, t), [], `${f}-${t}`);
});
