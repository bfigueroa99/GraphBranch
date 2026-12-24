#!/usr/bin/env node
/* Pruebas de «Mapa del cambio» (js/changemap.js): los extractores, el comparador, el dibujo y las fuentes que le dan los archivos,
   sin red ni navegador.

     node --test                       todas las pruebas (archivos *.test.mjs)
     node tools/changemap.test.mjs     solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ctx = vm.createContext({
  console, setTimeout, clearTimeout, URL, URLSearchParams, AbortController, TextEncoder, TextDecoder, btoa, atob,
  fetch: (u) => assert.fail(`consultó ${u}`),
  navigator: { onLine: true },
  document: { hidden: false, addEventListener() {}, removeEventListener() {} },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  addEventListener() {},
  removeEventListener() {},
});
ctx.window = ctx;
const run = (file) => vm.runInContext(readFileSync(join(root, 'js', file), 'utf8'), ctx, { filename: file });
run('util.js');
run('diff.js');
vm.runInContext('GB.i18n = { msg: (k, p) => ({ key: k, params: p }), t: (k) => k, text: (m) => (m && m.key) || String(m ?? ""), fmtNum: String };', ctx);
for (const f of ['github-parse', 'github', 'gitlab', 'codeberg', 'bitbucket', 'demo-content', 'demo']) run(`sources/${f}.js`);
run('changemap.js');
const { GB } = ctx;
const M = GB.changemap;
const plain = (x) => JSON.parse(JSON.stringify(x));
const sigs = (facts) => Object.fromEntries(plain(facts).map((f) => [f.id, f.sig ?? '']));
const file = (path, before, after, more = {}) => ({ path, from: null, status: before == null ? 'added' : after == null ? 'removed' : 'modified', areas: M.areasOf(path), before: before ?? '', after: after ?? '', ...more });
const area = (files, name) => plain(M.project(files).sections).find((s) => s.area === name);
const rows = (files, name) => (area(files, name)?.groups || []).flatMap((g) => g.rows.map((r) => `${r.status} ${r.label}`));

test('qué se lee de cada ruta', () => {
  const casos = {
    'src/a.ts': ['modules', 'api'], 'tests/a.test.ts': ['modules'], 'app/views.py': ['api'], 'tests/test_x.py': [], 'db/001.sql': ['db'], 'db/001.down.sql': [],
    'prisma/schema.prisma': ['db'], '.github/workflows/ci.yml': ['ci'], 'docs/ci.yml': [], 'web/package.json': ['deps'], 'package-lock.json': [], 'requirements-dev.txt': ['deps'],
    'vendor/x.js': [], 'js/locales/es.js': [], 'dist/x.js': [], 'x.min.js': [], 'README.md': [],
  };
  for (const [path, areas] of Object.entries(casos)) assert.deepEqual(plain(M.areasOf(path)), areas, path);
});

test('lo que exporta un archivo de TypeScript, con su firma', () => {
  const got = sigs(M.scriptExports(`
// export function comentada() {}
/* export const tampoco = 1; */
export async function load<T>(
  url: string,
  opts: { retry: number } = { retry: 2 },
): Promise<T> { return "export function texto() {}"; }
export function make(): { a: number } { return { a: 1 }; }
export function hook(): () => void { return () => {}; }
export const add = (a: number, b = ")") => a + b;
export const typed: Handler = (x) => x;
export const LIMIT = 50;
export const { uno, dos: tres } = config;
export interface User { id: string; name?: string }
export type Id = string | number;
export class Store extends Base { get() {} }
export { x, y as z } from './x';
export * from './todo';
export default main;
function privada() {}
`));
  assert.deepEqual(got, {
    load: '(url: string, opts: { retry: number } = { retry: 2 }): Promise<T>', make: '(): { a: number }', hook: '(): () => void', add: '(a: number, b = ")")', typed: ': Handler', LIMIT: '',
    uno: '', tres: '', User: 'interface User { id: string; name?: string }'.replace('User ', ''), Id: 'type = string | number', Store: 'class extends Base', x: '', z: '', '* (./todo)': '', default: 'main',
  });
});

test('cambiar el cuerpo de una función no es un cambio de la API; cambiar su firma, sí, y puede romper', () => {
  assert.deepEqual(rows([file('src/a.js', 'export function f(a) { return 1; }', 'export function f( a ) {\n  return 2; // otra cosa\n}')], 'api'), []);
  const s = area([file('src/a.js', 'export function f(a) {}\nexport const g = 1;', 'export function f(a, b) {}\nexport const h = 1;')], 'api');
  assert.deepEqual(s.groups[0].rows.map((r) => [r.status, r.label, r.breaking]), [['modified', 'f', true], ['removed', 'g', true], ['added', 'h', false]]);
});

test('lo que no es un cambio de la API no lo parece, y lo que sí, se ve', () => {
  const api = (a, b) => rows([file('src/a.ts', a, b)], 'api');
  assert.deepEqual(api('export type A = string\n\nasync function x() { return 1 }', 'export type A = string\n\nasync function x() { return 2 }'), []);
  assert.deepEqual(api('export type A =\n  | "a"\n  | "b"\nfoo()', 'export type A =\n  | "a"\n  | "c"\nfoo()'), ['modified A']);
  assert.deepEqual(api('export function f(): Promise<{ a: number }> {}', 'export function f(): Promise<{ b: string }> {}'), ['modified f']);
  assert.deepEqual(api('function f(a) {}\nexport { f }', 'export function f(a) {}'), []);
  assert.deepEqual(api('export interface I {\n  a: string\n  b: number\n}', 'export interface I { a: string; b: number; }'), []);
});

test('una migración que trae cómo deshacerse, y columnas que se llaman key o index', () => {
  for (const [up, down] of [['-- +goose Up', '-- +goose Down'], ['-- migrate:up', '-- migrate:down']]) {
    assert.deepEqual(rows([file('m/1.sql', null, `${up}\nALTER TABLE u ADD COLUMN age int;\n${down}\nALTER TABLE u DROP COLUMN age;`)], 'db'), ['added u.age']);
  }
  const s = area([file('a.sql', null, 'CREATE TABLE s (key varchar(20) PRIMARY KEY, value text, index int, KEY por_valor (value), UNIQUE (value));\nALTER TABLE t DROP INDEX i, ADD INDEX j (a);')], 'db');
  assert.deepEqual(s.groups[0].rows.map((r) => [r.label, r.after]), [['s', 'key, value, index']]);
});

test('lo que exporta un módulo de CommonJS', () => {
  assert.deepEqual(plain(M.scriptExports('exports.uno = 1;\nif (exports.no === 2) {}\nmodule.exports = {\n  a,\n  b: { x: 1, y: 2 },\n  async c() {},\n  ...resto,\n};')).map((f) => f.id), ['uno', 'a', 'b', 'c']);
});

test('un archivo hecho para trabar al lector no lo traba', () => {
  const KB = 256 * 1024;
  const casos = [['a.ts', ['import a\n', 'export const a=(\n', 'export class a\n', 'export function a(\n', 'export type a=\n', 'export interface a{\n', 'module.exports={\n', 'export {\n', '(']], ['a.py', ['def a(\n']], ['a.prisma', ['model a {\n']], ['a.sql', ['create table a (\n', 'alter table a add (;']]];
  const todos = casos.flatMap(([p, l]) => l.map((s) => [p, s.repeat(KB / s.length)])).concat([['a.ts', `export {${'a'.repeat(KB)}!}`], ['a.ts', 'export type a=' + '\n'.repeat(KB)], ['a.ts', 'export interface a {' + ' '.repeat(KB)]]);
  for (const [path, s] of todos) {
    const t = process.cpuUsage().user;
    M.project([file(path, null, s)]);
    assert.ok(process.cpuUsage().user - t < 3e6, JSON.stringify(s.slice(0, 12)));
  }
});

test('las funciones y clases públicas de Python', () => {
  assert.deepEqual(sigs(M.pythonExports('"""\ndef ejemplo():\n"""\n# def no(): pass\nasync def get(\n    a: int,\n    b: str = ":",\n) -> dict:\n    def dentro(): pass\nclass Foo(Bar):\n    def m(self): pass\ndef _p(): pass\n')), {
    get: '(a: int, b: str = ":") -> dict', Foo: 'class(Bar)',
  });
});

test('las tablas de SQL: lo que crea y lo que cambia una migración', () => {
  const sql = `-- CREATE TABLE no (id int);
CREATE TABLE IF NOT EXISTS "public"."items" (
  id bigint PRIMARY KEY,
  price numeric(10, 2) DEFAULT 0, -- con coma
  PRIMARY KEY (id), CONSTRAINT c FOREIGN KEY (id) REFERENCES x(id)
);
ALTER TABLE users ADD COLUMN age int, DROP COLUMN old, ADD CONSTRAINT z UNIQUE (age);
ALTER TABLE users RENAME COLUMN a TO b;
INSERT INTO t VALUES ('; DROP TABLE users');
DROP TABLE IF EXISTS viejo;`;
  const s = area([file('db/002.sql', null, sql)], 'db');
  assert.deepEqual(s.groups[0].rows.map((r) => [r.status, r.label, r.after, r.breaking]), [
    ['added', 'public.items', 'id, price', false], ['added', 'users.age', 'int', false], ['removed', 'users.old', '', true], ['modified', 'users.a', '→ b', false], ['removed', 'viejo', '', true],
  ]);
});

test('el esquema y su migración no dicen dos veces lo mismo, y una migración que ya estaba no cuenta', () => {
  const files = [file('schema.sql', 'CREATE TABLE u (id int);', 'CREATE TABLE u (id int, age int);'), file('m/2.sql', null, 'ALTER TABLE u ADD COLUMN age int;'), file('m/1.sql', 'DROP TABLE x;', 'DROP TABLE x; -- nota')];
  assert.deepEqual(rows(files, 'db'), ['added u.age']);
});

test('los modelos de Prisma', () => {
  assert.deepEqual(rows([file('p/schema.prisma', 'model User {\n  id Int @id\n  name String\n}', 'model User {\n  id Int @id\n  name String?\n}\nmodel Post {\n  id Int @id\n}')], 'db'), ['modified User.name', 'added Post']);
});

test('los trabajos de GitHub Actions y de cuáles dependen, en las tres formas de `needs`', () => {
  const jobs = M.workflowJobs('name: x\non:\n  push:\njobs:\n  a:\n    runs-on: u\n  b: # nota\n    needs: a\n  c:\n    needs: [a, b]\n    steps:\n      - run: echo "needs: z"\n  d:\n    needs:\n      - b\n      - c\n    if: x\n  e:\n    needs: [\n      a,\n      d\n    ]\n    env: {}\nother: 1\n');
  assert.deepEqual(plain(jobs).map((j) => [j.id, j.needs]), [['a', []], ['b', ['a']], ['c', ['a', 'b']], ['d', ['b', 'c']], ['e', ['a', 'd']]]);
  assert.deepEqual(plain(M.workflowJobs('sin: trabajos')), []);
  const ci = (needs) => `jobs:\n  a:\n    x: 1\n  b:\n    needs: ${needs}\n  c:\n    x: 1\n`;
  assert.deepEqual(rows([file('.github/workflows/ci.yml', ci('a'), ci('c'))], 'ci'), ['modified b', 'removed a → b', 'added c → b']);
  assert.equal(area([file('.github/workflows/ci.yml', ci('a'), '# nota\n' + ci('a'))], 'ci'), undefined, 'un comentario no es un cambio');
});

test('las dependencias de npm y de pip, y un package.json roto que no tira el mapa', () => {
  const pkg = (d) => JSON.stringify({ dependencies: d });
  const s = area([file('package.json', pkg({ a: '1', b: '1' }), pkg({ a: '2', c: '1' })), file('requirements.txt', 'flask==1.0\n-r base.txt\n', 'Flask==2.0 # nota\nhttpx[http2]>=0.27\n')], 'deps');
  assert.deepEqual(s.groups.map((g) => g.rows.map((r) => [r.status, r.label, r.before, r.after])), [
    [['modified', 'a', '1', '2'], ['removed', 'b', '1', ''], ['added', 'c', '', '1']],
    [['modified', 'Flask', '==1.0', '==2.0'], ['added', 'httpx', '', '>=0.27']],
  ]);
  const roto = M.project([file('package.json', '{}', '<<<<<<< HEAD')]);
  assert.deepEqual([roto.sections.length, roto.unread], [0, 1]);
});

test('el mapa no calla un cambio que está en los archivos (iteración 515)', () => {
  const rows = (path, before, after) => M.project([{ path, status: 'modified', areas: M.areasOf(path), before, after }]).sections.flatMap((s) => s.groups.flatMap((g) => g.rows.map((r) => `${s.area} ${r.status} ${r.label}: ${r.before} → ${r.after}`)));
  const pkg = (peer) => JSON.stringify({ peerDependencies: { react: peer }, devDependencies: { react: '^19' } });
  assert.deepEqual([...rows('package.json', pkg('^17'), pkg('^18'))], ['deps modified react: devDependencies ^19, peerDependencies ^17 → devDependencies ^19, peerDependencies ^18'], 'en dos listas, cuentan las dos');
  assert.deepEqual([...rows('requirements.txt', 'Foo_Bar==1', 'foo-bar==1')], [], 'para pip es el mismo paquete');
  assert.deepEqual([...rows('requirements.txt', 'x==1; python_version<"3"\nx==2; python_version>="3"', 'x==0; python_version<"3"\nx==2; python_version>="3"')], ['deps modified x: ==1 | ==2 → ==0 | ==2']);
  const f = 'export function f(a: number): void;\nexport function f(a: any) {}';
  assert.deepEqual([...rows('s.ts', `export function f(a: string): void;\n${f}`, f)], ['api modified f: (a: string): void; (a: number): void → (a: number): void'], 'una sobrecarga que se quita rompe a quien la usa');
  assert.deepEqual([...rows('s.ts', f, f.replace('any', 'number | boolean'))], [], 'la firma del cuerpo de una sobrecarga no la ve nadie');
  const g = (t) => `export function g(a: string): { x: ${t} };\nexport function g(a: number): { x: ${t} };\nexport function g(a: any): { x: any } { return a; }`;
  assert.match([...rows('s.ts', g('string'), g('number'))].join(), /^api modified g: .*x: string.* → .*x: number/, 'lo que devuelve es un objeto, no el cuerpo');
  const muchas = (t) => Array.from({ length: 4000 }, (_, i) => `export function f(a: ${t}${i}): void;`).join('\n');
  const t0 = performance.now();
  assert.equal([...rows('s.ts', muchas('A'), muchas('B'))].length, 1);
  assert.ok(performance.now() - t0 < 2000, 'un archivo generado con miles de sobrecargas no congela la página'); // con el arreglo, unos 100 ms; antes, más de 3 s
  assert.deepEqual([...rows('m.sql', "create table t (/* don't */ a int, -- it's one\n z int);", "create table t (/* don't */ a int, -- it's two\n z int);")], [], 'un apóstrofo en un comentario no abre un texto');
  assert.deepEqual([...rows('m.sql', "create table t (a text default '--', b int);", "create table t (a text default '--', b bigint);")], ['db modified t.b: int → bigint'], 'dos guiones dentro de un texto no son un comentario');
});

test('los imports: flechas nuevas y quitadas, y un archivo renombrado sigue siendo el mismo', () => {
  assert.deepEqual(plain(M.importsOf(`import a, { b } from './a';\nimport './css.js';\nexport { c } from "../c";\nconst d = require('./d');\nawait import('./e');\nimport react from 'react';\n// import z from './z';`)), ['./a', '../c', './css.js', './d', './e']);
  assert.equal(M.resolve('src/a/b.ts', '../c/index.ts'), 'src/c');
  assert.equal(M.resolve('a.ts', '../fuera'), null);
  const s = area([file('src/a.ts', "import './x';\nimport './viejo.js';", "import './y';\nimport './nuevo.js';"), file('src/nuevo.ts', 'export {}', 'export {}', { from: 'src/viejo.ts', status: 'renamed' })], 'modules');
  assert.deepEqual(s.groups[0].rows.map((r) => `${r.status} ${r.label}`), ['removed src/a → src/x', 'added src/a → src/y']);
  assert.ok(s.groups[0].graph.edges.some((e) => e.status === 'same' && e.to === 'src/nuevo'), 'la flecha entre dos archivos que cambiaron queda como contexto');
});

test('el dibujo: cada nodo a la derecha de los que llegan a él, un ciclo no lo cuelga y uno enorme no se dibuja', () => {
  const node = (id) => ({ id, label: id, status: 'same' });
  const edge = (from, to) => ({ from, to, status: 'same' });
  const L = M.layout({ nodes: ['a', 'b', 'c'].map(node), edges: [edge('a', 'b'), edge('b', 'c'), edge('a', 'c'), edge('c', 'a')] });
  assert.ok(L.at.get('a').x < L.at.get('b').x && L.at.get('b').x < L.at.get('c').x);
  assert.equal(M.layout({ nodes: Array.from({ length: 41 }, (_, i) => node('n' + i)), edges: [] }), null);
});

test('lo que viene del repo entra escapado', () => {
  const malo = '<img src=x onerror=alert(1)>';
  const files = [file('package.json', '{}', JSON.stringify({ dependencies: { [malo]: malo } })), file(`src/${malo}.ts`, '', `import './${malo}';\nexport function f(a = "${malo}") {}`)];
  const map = { ...M.project(files), total: 2, read: 2, partial: false };
  const out = M.html(map, { base: malo, text: (k, p) => k + JSON.stringify(p || ''), esc: GB.U.esc });
  assert.ok(!out.includes('<img') && out.includes('&lt;img'));
});

test('armar el mapa: del ancestro, primero lo que más dice, con tope, y dice cuándo no está completo', async () => {
  const asked = [];
  const read = async (ref, path) => (asked.push(`${ref}:${path}`), path === 'b.sql' ? { tooLarge: true } : { text: '' });
  const change = { from: 'F', to: 'T', truncated: false, files: [{ path: 'tests/y.ts', from: null, status: 'added' }, { path: 'x.ts', from: null, status: 'modified' }, { path: 'leeme.md', status: 'added' }, { path: 'a.sql', from: null, status: 'added' }, { path: 'nuevo.py', from: 'viejo.py', status: 'renamed' }] };
  const m = await M.build(change, read, { max: 2 });
  assert.deepEqual(asked, ['T:a.sql', 'F:x.ts', 'T:x.ts'], 'un archivo nuevo no se pide antes');
  assert.deepEqual([m.total, m.known, m.read, m.partial], [5, 4, 2, true]);
  asked.length = 0;
  assert.equal((await M.build(change, read)).partial, false);
  assert.ok(asked.includes('F:viejo.py') && asked.includes('T:nuevo.py'), 'uno renombrado se lee con su nombre de antes');
  assert.equal((await M.build({ ...change, files: [{ path: 'b.sql', status: 'added' }] }, read)).partial, true, 'uno demasiado grande no se leyó');
  await assert.rejects(M.build(change, async () => { throw new Error('sin red'); }), /sin red/);
  asked.length = 0;
  await M.build(change, read, { wanted: () => false });
  assert.deepEqual(asked, [], 'si ya nadie lo espera, no sigue preguntando');
  const uno = await M.build(change, async (ref, path) => { if (path === 'x.ts') throw new Error('falló'); return { text: '' }; });
  assert.deepEqual([uno.read, uno.partial], [3, true]);
});

test('GitHub: compara desde el ancestro común con la base del PR, y solo donde se puede', async () => {
  const src = new GB.GitHubSource({ owner: 'o', name: 'r' });
  src.data.branches.set('main', { name: 'main', sha: 'm1' }).set('x', { name: 'x', sha: 'x1' });
  const asked = [];
  src.api = async (path) => (asked.push(path), { data: { merge_base_commit: { sha: 'f0' }, files: [{ filename: 'b.ts', previous_filename: 'a.ts', status: 'renamed' }, { filename: 'c.ts', status: 'added' }] } });
  assert.deepEqual(plain(await src.changeFiles('x', 'main')), { from: 'f0', to: 'x1', files: [{ path: 'b.ts', status: 'renamed', from: 'a.ts' }, { path: 'c.ts', status: 'added', from: null }], truncated: false, deps: null });
  await src.changeFiles('x', 'release/2');
  assert.deepEqual(asked, ['/repos/o/r/compare/m1...x1', '/repos/o/r/dependency-graph/compare/f0...x1?per_page=100', '/repos/o/r/compare/release%2F2...x1', '/repos/o/r/dependency-graph/compare/f0...x1?per_page=100']);
  assert.deepEqual([src.givesMap('x', 'main'), src.givesMap('main', 'main'), src.givesMap('otra', 'main')], [true, false, false]);
  const cb = new GB.CodebergSource({ owner: 'o', name: 'r' });
  cb.data.branches.set('x', { name: 'x', sha: 'x1' });
  assert.equal(cb.givesMap('x', 'main'), false);
});

test('GitLab: pide el ancestro y compara desde él', async () => {
  const src = new GB.GitLabSource({ path: 'g/r' });
  src.data.branches.set('main', { name: 'main', sha: 'm1' }).set('x', { name: 'x', sha: 'x1' });
  assert.equal(src.givesMap('x', 'main'), true);
  const asked = [];
  src.api = async (path) => (asked.push(path.replace(/^.*\/repository/, '')), { data: path.includes('merge_base') ? { id: 'f0' } : { diffs: [{ new_path: 'b', old_path: 'a', renamed_file: true }, { new_path: 'c', old_path: 'c', deleted_file: true }] } });
  assert.deepEqual(plain(await src.changeFiles('x', 'main')), { from: 'f0', to: 'x1', files: [{ path: 'b', status: 'renamed', from: 'a' }, { path: 'c', status: 'removed', from: null }], truncated: false });
  assert.deepEqual(asked, ['/merge_base?refs[]=m1&refs[]=x1', '/compare?from=f0&to=x1&straight=true']);
});

test('la demo trae las cinco secciones en una rama de función', async () => {
  const src = Object.create(GB.DemoSource.prototype);
  src.data = { branches: new Map([['feature/search', { scope: 'search' }], ['fix/api', { scope: 'api' }]]) };
  const map = (name) => src.changeFiles(name).then((c) => M.build(c, (ref, path) => src.changeText(ref, path)));
  const m = await map('feature/search');
  assert.deepEqual(plain(m.sections.map((s) => s.area)), plain(M.AREAS));
  assert.equal(m.partial, false);
  assert.deepEqual(plain((await map('fix/api')).sections.map((s) => s.area)), ['modules', 'api']);
});

test('qué dependencias cambia una rama y cuáles son vulnerables (ítem 368): con lo que sabe GitHub, sin perder lo que ya leía el mapa', async () => {
  const dep = (change_type, manifest, name, version, vulnerabilities = []) => ({ change_type, manifest, ecosystem: 'npm', name, version, vulnerabilities });
  const aviso = { severity: 'high', advisory_ghsa_id: 'GHSA-1', advisory_summary: '<img src=x>', advisory_url: 'https://github.com/advisories/GHSA-1' };
  let reply = [
    dep('added', 'package.json', 'left-pad', '^2', [aviso]),
    dep('removed', 'go.mod', 'x/net', '0.1'), dep('added', 'go.mod', 'x/net', '0.2'), dep('added', 'go.mod', 'x/mala', '1', [aviso, aviso]), dep('removed', 'go.mod', 'x/vieja', '3', [aviso]),
    null, dep('otro', 'go.mod', 'x', '1'),
  ];
  const { GB } = ctx;
  const src = new GB.GitHubSource({ owner: 'o', name: 'r' });
  for (const [n, sha] of [['main', 'm1'], ['x', 'x1']]) src.data.branches.set(n, { name: n, sha });
  const asked = [];
  let page = null;
  src.api = async (path) => {
    asked.push(path.replace(/^.*\/repos\/o\/r/, ''));
    if (path.includes('/dependency-graph/')) {
      if (reply instanceof Error) throw reply;
      return { data: page ? page(path) : reply, headers: { get: () => (page ? '<https://api.github.com/x>; rel="next"' : null) } };
    }
    return { data: { merge_base_commit: { sha: 'f0' }, files: [{ filename: 'package.json', status: 'modified' }] } };
  };
  const read = async (ref) => ({ text: JSON.stringify({ dependencies: ref === 'f0' ? { a: '1' } : { a: '2', 'left-pad': '^2' } }) });
  const deps = async () => M.build(await src.changeFiles('x', 'main'), read).then((m) => plain(m.sections.find((s) => s.area === 'deps')));
  const s = await deps();
  assert.deepEqual(asked, ['/compare/m1...x1', '/dependency-graph/compare/f0...x1?per_page=100'], 'desde el commit en que se separaron');
  assert.deepEqual(s.groups.map((g) => [g.title, g.rows.map((r) => [r.status, r.label, r.before, r.after, r.vulns.length])]), [
    ['package.json', [['added', 'left-pad', '', '^2', 1], ['modified', 'a', '1', '2', 0]]],
    ['go.mod', [['added', 'x/mala', '', '1', 1], ['modified', 'x/net', '0.1', '0.2', 0], ['removed', 'x/vieja', '3', '', 0]]],
  ]);
  assert.equal(s.note, undefined);
  const html = M.html({ sections: [s], read: 1, total: 1 }, { base: 'main', text: (k) => k, esc: (x) => String(x).replace(/</g, '&lt;') });
  assert.ok(html.includes('<a href="https://github.com/advisories/GHSA-1"') && html.includes('&lt;img src=x>') && html.includes('health.advisoryHigh') && !html.includes('<img'));
  reply = [dep('added', 'go.mod', 'x/net', '0.2')];
  assert.equal((await deps()).note, 'vulnNone', 'se buscó y no hay: se dice');
  asked.length = 0;
  page = (path) => [dep('added', 'go.mod', `x/p${/page=(\d+)$/.exec(path)?.[1]}`, '1')];
  const cinco = await deps();
  assert.deepEqual([asked.length, asked[2], cinco.groups.find((g) => g.title === 'go.mod').rows.length, cinco.note], [6, '/dependency-graph/compare/f0...x1?per_page=100&page=2', 5, undefined], 'las páginas que siguen, hasta cinco, y si quedan más no dice que no hay');
  page = null;
  reply = [dep('removed', 'package-lock.json', 'object-assign', '4.1.1'), dep('added', 'package-lock.json', 'object.assign', '4.1.1', [aviso]), dep('removed', 'poetry.lock', 'Foo_Bar', '1'), dep('added', 'poetry.lock', 'foo-bar', '2')];
  assert.deepEqual((await deps()).groups.slice(1).map((g) => g.rows.map((r) => [r.status, r.label, r.vulns.length])), [[['added', 'object.assign', 1], ['removed', 'object-assign', 0]], [['modified', 'Foo_Bar', 0]]], 'en npm son dos paquetes; en Python, uno');
  reply = [dep('added', 'package.json', 'mala', '1', [aviso])];
  const roto = M.project([{ path: 'package.json', status: 'modified', areas: ['deps'], before: '{}', after: '<<<<<<<' }], undefined, reply.map((d) => ({ ...d, status: d.change_type, vulns: d.vulnerabilities })));
  assert.deepEqual([roto.unread, roto.sections[0].groups[0].rows[0].label], [1, 'mala'], 'un manifiesto que no se pudo leer no tapa lo que dijo GitHub');
  for (const kind of ['notfound', undefined]) {
    reply = Object.assign(new Error('no'), { kind });
    assert.deepEqual((await deps()).groups.map((g) => g.title), ['package.json'], 'sin el grafo de dependencias, el mapa de siempre');
    assert.equal((await deps()).note, undefined, 'y no dice que no hay vulnerabilidades');
  }
  reply = Object.assign(new Error('cuota'), { kind: 'rate' });
  await assert.rejects(deps());
});
