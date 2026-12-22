#!/usr/bin/env node
/* Pruebas de js/diff.js (leer un diff, el commit anterior y el siguiente) y de los cambios inventados de
   la demo, con datos fijos.

     node --test                  todas las pruebas (archivos *.test.mjs)
     node tools/diff.test.mjs     solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const code = (file) => readFileSync(join(root, 'js', file), 'utf8');
const ctx = vm.createContext({ window: { GB: {} }, TextEncoder, TextDecoder });
vm.runInContext(code('diff.js'), ctx, { filename: 'diff.js' });
const D = ctx.window.GB.diff;
const plain = (x) => JSON.parse(JSON.stringify(x)); // fuera del contexto de vm, para comparar con deepEqual

/** Un `git diff-tree -p --root` de verdad: la línea del commit, un archivo nuevo, uno cambiado,
    un renombre con cambios, uno borrado, un binario y una ruta con comillas. */
const GIT = `0123456789abcdef0123456789abcdef01234567
diff --git a/nuevo.txt b/nuevo.txt
new file mode 100644
index 0000000..3b18e51
--- /dev/null
+++ b/nuevo.txt
@@ -0,0 +1,2 @@
+hola
+mundo
diff --git a/src/app.js b/src/app.js
index 1111111..2222222 100644
--- a/src/app.js
+++ b/src/app.js
@@ -1,4 +1,4 @@
 const a = 1;
-const b = 2;
+const b = 3;

 export { a, b };
@@ -10,2 +10,3 @@ function f() {
   return a;
+  // nada
 }
\\ No newline at end of file
diff --git a/viejo.md b/docs/nuevo.md
similarity index 90%
rename from viejo.md
rename to docs/nuevo.md
index 3333333..4444444 100644
--- a/viejo.md
+++ b/docs/nuevo.md
@@ -1 +1 @@
-# Viejo
+# Nuevo
diff --git a/borrado.txt b/borrado.txt
deleted file mode 100644
index 5555555..0000000
--- a/borrado.txt
+++ /dev/null
@@ -1 +0,0 @@
-adiós
diff --git a/logo.png b/logo.png
index 6666666..7777777 100644
Binary files a/logo.png and b/logo.png differ
diff --git "a/caf\\303\\251 \\"x\\".txt" "b/caf\\303\\251 \\"x\\".txt"
index 8888888..9999999 100644
--- "a/caf\\303\\251 \\"x\\".txt"
+++ "b/caf\\303\\251 \\"x\\".txt"
@@ -1 +1 @@
-a
+b
`;

test('parseGit: cada archivo con su estado, sus líneas y su tramo', () => {
  const files = plain(D.parseGit(GIT));
  assert.deepEqual(
    files.map((f) => [f.path, f.status, f.from, f.add, f.del, f.binary]),
    [
      ['nuevo.txt', 'added', null, 2, 0, false],
      ['src/app.js', 'modified', null, 2, 1, false],
      ['docs/nuevo.md', 'renamed', 'viejo.md', 1, 1, false],
      ['borrado.txt', 'removed', null, 0, 1, false],
      ['logo.png', 'modified', null, 0, 0, true],
      ['café "x".txt', 'modified', null, 1, 1, false],
    ],
  );
  assert.ok(files[1].patch.startsWith('@@ -1,4 +1,4 @@'));
  assert.equal(files[4].patch, null, 'un binario no tiene tramo');
  assert.ok(!files[5].patch.endsWith('\n'), 'el salto final del texto no queda en el último tramo');
});

test('parseGit: un texto vacío (un commit sin cambios) no da archivos', () => {
  assert.deepEqual(plain(D.parseGit('')), []);
  assert.deepEqual(plain(D.parseGit('0123456789abcdef0123456789abcdef01234567\n')), []);
});

test('hunks: los números de línea de antes y de después, la línea de contexto vacía y el aviso del final', () => {
  const [, app] = D.parseGit(GIT);
  const h = plain(D.hunks(app.patch));
  assert.equal(h.length, 2);
  assert.deepEqual(
    h[0].lines.map((l) => [l.t, l.a, l.b, l.s]),
    [
      [' ', 1, 1, 'const a = 1;'],
      ['-', 2, null, 'const b = 2;'],
      ['+', null, 2, 'const b = 3;'],
      [' ', 3, 3, ''],
      [' ', 4, 4, 'export { a, b };'],
    ],
  );
  assert.equal(h[1].head, '@@ -10,2 +10,3 @@ function f() {');
  assert.deepEqual(h[1].lines.at(-1), { t: '\\', a: null, b: null, s: 'No newline at end of file' });
  assert.deepEqual(h[1].lines.at(-2), { t: ' ', a: 11, b: 12, s: '}' });
});

test('rows: lado a lado, el contexto en los dos lados y cada quitada junto a su agregada', () => {
  const lines = plain(D.hunks('@@ -1,5 +1,5 @@\n a\n-b\n-c\n+B\n d\n+e\n-f\n+F\n\\ No newline at end of file'));
  const r = plain(D.rows(lines[0].lines)).map((x) => [x.a ? x.a.t + x.a.s : null, x.b ? x.b.t + x.b.s : null]);
  assert.deepEqual(r, [
    [' a', ' a'],
    ['-b', '+B'],
    ['-c', null],
    [' d', ' d'],
    [null, '+e'],
    ['-f', '+F'],
    [null, '\\No newline at end of file'],
  ]);
});

test('rows: lo quitado después de lo agregado abre otro bloque', () => {
  const lines = plain(D.hunks('@@ -1,2 +1,2 @@\n+x\n-y\n+z')[0].lines);
  const r = plain(D.rows(lines)).map((x) => [x.a?.s ?? null, x.b?.s ?? null]);
  assert.deepEqual(r, [
    [null, 'x'],
    ['y', 'z'],
  ]);
});

test('words: marca solo lo que cambió dentro de la línea', () => {
  assert.deepEqual(plain(D.words('const b = 2;', 'const b = 3;')), {
    a: [['const b = ', false], ['2', true], [';', false]],
    b: [['const b = ', false], ['3', true], [';', false]],
  });
  const w = plain(D.words('  return { ...state, loading: false };', '  return { ...value, loading: true };'));
  assert.deepEqual(w.a.filter(([, ch]) => ch).map(([s]) => s), ['state', 'false']);
  assert.deepEqual(w.b.filter(([, ch]) => ch).map(([s]) => s), ['value', 'true']);
  assert.equal(w.a.map(([s]) => s).join(''), '  return { ...state, loading: false };', 'los tramos rearman la línea entera');
  // una palabra nueva en el medio: del otro lado no se marca nada
  const ins = plain(D.words('foo(a, b)', 'foo(a, extra, b)'));
  assert.deepEqual(ins.a.filter(([, ch]) => ch), []);
  assert.deepEqual(ins.b.filter(([, ch]) => ch).map(([s]) => s.trim()), ['extra,']);
});

test('words: líneas iguales, del todo distintas o enormes no se marcan', () => {
  assert.equal(D.words('igual', 'igual'), null);
  assert.equal(D.words('import x from "y";', 'return 42;'), null, 'comparten muy poco: la línea entera es otra');
  assert.equal(D.words('a'.repeat(600), 'b'.repeat(600)), null);
  assert.ok(D.words('añadir ñandú', 'añadir ñandúes'), 'las palabras con acentos son una sola palabra');
  assert.deepEqual(plain(D.words('añadir ñandú', 'añadir ñandúes')).b, [['añadir ', false], ['ñandúes', true]]);
});

test('count y totals: las líneas de un tramo y lo que suma un commit', () => {
  assert.deepEqual(plain(D.count('@@ -1 +1,2 @@\n-a\n+b\n+c')), { add: 2, del: 1 });
  assert.deepEqual(plain(D.count(null)), { add: 0, del: 0 });
  assert.deepEqual(plain(D.totals([{ add: 2, del: 1 }, { add: 0, del: 4 }])), { files: 2, add: 2, del: 5 });
});

test('unquote: rutas con comillas de git, con escapes y bytes de UTF-8', () => {
  assert.equal(D.unquote('"a/\\303\\261and\\303\\272.js"'), 'a/ñandú.js');
  assert.equal(D.unquote('"tab\\there"'), 'tab\there');
  assert.equal(D.unquote('sin/comillas.js'), 'sin/comillas.js');
});

/** main: m1 ← m2 ← m3 ← m4; feature sale de m2: f1 ← f2; m4 es el merge de f2 en main. */
function repo() {
  const c = (sha, date, ...parents) => [sha, { sha, date, parents }];
  return {
    commits: new Map([c('m1', 1), c('m2', 2, 'm1'), c('f1', 3, 'm2'), c('m3', 4, 'm2'), c('f2', 5, 'f1'), c('m4', 6, 'm3', 'f2')]),
  };
}
const chains = { m1: 'b:main', m2: 'b:main', m3: 'b:main', m4: 'b:main', f1: 'b:feature', f2: 'b:feature' };
const chainOf = (sha) => chains[sha];

test('steps: el anterior es el primer padre; el siguiente sigue la misma rama', () => {
  const d = repo();
  assert.deepEqual(plain(D.steps(d, 'm4', { chainOf })), { older: 'm3', newer: null });
  assert.deepEqual(plain(D.steps(d, 'm2', { chainOf })), { older: 'm1', newer: 'm3' }, 'm2 tiene dos hijos: sigue por main');
  assert.deepEqual(plain(D.steps(d, 'f1', { chainOf })), { older: 'm2', newer: 'f2' });
  assert.deepEqual(plain(D.steps(d, 'm1', { chainOf })), { older: null, newer: 'm2' });
});

test('steps: al volver, el siguiente es el commit de donde se vino; sin cadenas, el hijo más nuevo', () => {
  const d = repo();
  assert.equal(D.steps(d, 'm2', { chainOf, prefer: 'f1' }).newer, 'f1');
  assert.equal(D.steps(d, 'm2', { prefer: 'zzz' }).newer, 'm3', 'm3 (4) es más nuevo que f1 (3)');
  assert.deepEqual(plain(D.steps(d, 'no-está')), { older: null, newer: null });
});

test('steps: un padre que no está cargado no se ofrece', () => {
  const d = repo();
  d.commits.delete('m1');
  assert.equal(D.steps(d, 'm2').older, null);
});

test('la demo inventa los cambios de un commit a partir de su mensaje, y siempre los mismos', async () => {
  const dctx = vm.createContext({
    setTimeout,
    clearTimeout,
    TextEncoder,
    TextDecoder,
    console,
    document: { hidden: false, addEventListener() {}, removeEventListener() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  });
  dctx.window = dctx;
  for (const f of ['util.js', 'diff.js']) vm.runInContext(code(f), dctx, { filename: f });
  vm.runInContext(`GB.i18n = { locale: 'en', msg: (k, p) => ({ key: k, params: p }), text: String, fmtNum: String };`, dctx);
  for (const f of ['sources/demo-content.js', 'sources/demo.js']) vm.runInContext(code(f), dctx, { filename: f });
  const src = new dctx.GB.DemoSource();
  const sha = 'abcdef0123456789abcdef0123456789abcdef01';
  src.data.commits.set(sha, { sha, parents: ['p'], message: 'feat(search): first version', author: {}, date: 1 });
  const a = plain(await src.commitDiff(sha));
  const b = plain(await src.commitDiff(sha));
  assert.deepEqual(a, b, 'el mismo commit da los mismos cambios');
  assert.ok(a.files.length >= 1 && a.files.every((f) => f.path.includes('search') || f.path === 'src/router.ts'), JSON.stringify(a.files.map((f) => f.path)));
  for (const f of a.files) {
    assert.deepEqual(plain(D.count(f.patch)), { add: f.add, del: f.del }, 'las cifras salen del tramo');
    const lines = D.hunks(f.patch).flatMap((h) => h.lines);
    assert.ok(lines.length > 0);
  }
  // lo quitado vuelve retocado: en la demo se ve el resaltado de palabras
  let marked = 0;
  const shas = Array.from({ length: 40 }, (_, i) => (0x10000000 + i * 7919).toString(16).padEnd(40, '0'));
  for (const s of shas) src.data.commits.set(s, { sha: s, parents: ['p'], message: 'fix(api): retry', author: {}, date: 1 });
  for (const r of await Promise.all(shas.map((s) => src.commitDiff(s))))
    for (const f of r.files) for (const h of D.hunks(f.patch)) for (const row of D.rows(h.lines)) if (row.a?.t === '-' && row.b?.t === '+' && D.words(row.a.s, row.b.s)) marked++;
  assert.ok(marked > 10, `solo ${marked} líneas con palabras marcadas`);
  assert.equal(src.diffCheap(), true);
});

/* Dueños del código: el CODEOWNERS de la rama por defecto, con la coincidencia de GitHub (el último patrón que
   coincide manda). */

test('parseOwners: patrones y dueños, sin comentarios, líneas vacías ni patrones que GitHub no admite', () => {
  const rules = D.parseOwners(
    [
      '# comentario',
      '',
      '*       @org/todos',
      '  /docs/   @ana  @org/docs   # al final, otro comentario',
      '\\#raro  @bob',
      '!negado @bob',
      '[ab].js @bob',
      'sin-dueno',
      'build/  dev@ejemplo.com',
    ].join('\r\n'),
  );
  assert.deepEqual(plain(rules.map((r) => [r.pattern, r.owners])), [
    ['*', ['@org/todos']],
    ['/docs/', ['@ana', '@org/docs']],
    ['\\#raro', ['@bob']],
    ['sin-dueno', []],
    ['build/', ['dev@ejemplo.com']],
  ]);
  assert.deepEqual(plain(D.parseOwners('')), []);
  assert.deepEqual(plain(D.parseOwners(null)), []);
});

test('ownersOf: comodines, carpetas, anclas y el último patrón que coincide manda', () => {
  const rules = D.parseOwners(`
*                @todos
*.js             @js
**/logs          @anylogs
/build/logs/     @logs
docs/*           @docs
apps/            @apps
/scripts/        @scripts
src/**/test.ts   @tests
LICENSE          @legal
/src/api/        @api
/src/api/legacy/
\\#notas.md      @hash
`);
  const of = (p) => plain(D.ownersOf(rules, p));
  assert.deepEqual(of('README.md'), ['@todos']);
  assert.deepEqual(of('src/app.js'), ['@js'], 'sin barra, a cualquier profundidad');
  assert.deepEqual(of('build/logs/a.txt'), ['@logs']);
  assert.deepEqual(of('build/logs/deep/b.txt'), ['@logs'], 'una carpeta, con todo lo de adentro');
  assert.deepEqual(of('x/build/logs/a.txt'), ['@anylogs'], '/build/logs/ va anclada a la raíz; **/logs no');
  assert.deepEqual(of('docs/guia.md'), ['@docs']);
  assert.deepEqual(of('docs/sub/guia.md'), ['@todos'], 'docs/* no entra en subcarpetas');
  assert.deepEqual(of('apps/web/main.ts'), ['@apps']);
  assert.deepEqual(of('pkg/apps/web/main.ts'), ['@apps'], 'carpeta sin ancla: en cualquier lugar');
  assert.deepEqual(of('scripts/run.sh'), ['@scripts']);
  assert.deepEqual(of('lib/scripts/run.sh'), ['@todos']);
  assert.deepEqual(of('a/b/logs/x.txt'), ['@anylogs']);
  assert.deepEqual(of('src/test.ts'), ['@tests'], '/**/ también es ninguna carpeta');
  assert.deepEqual(of('src/a/b/test.ts'), ['@tests']);
  assert.deepEqual(of('LICENSE'), ['@legal']);
  assert.deepEqual(of('vendor/LICENSE'), ['@legal']);
  assert.deepEqual(of('LICENSE.md'), ['@todos'], 'el nombre entero, no un prefijo');
  assert.deepEqual(of('src/api/users.js'), ['@api'], 'el último que coincide manda, aunque *.js esté antes');
  assert.deepEqual(of('src/api/legacy/old.js'), [], 'un patrón sin dueños deja el archivo sin dueño');
  assert.deepEqual(of('#notas.md'), ['@hash']);
  assert.equal(D.ownersOf(D.parseOwners('/docs/ @a'), 'src/x.js'), null, 'ningún patrón: null');
  assert.equal(D.ownersOf([], 'x'), null);
  // un punto o un signo de regex en el patrón son literales
  assert.deepEqual(plain(D.ownersOf(D.parseOwners('a.b(c)+.txt @x'), 'a.b(c)+.txt')), ['@x']);
  assert.equal(D.ownersOf(D.parseOwners('a.b @x'), 'aXb'), null);
  assert.deepEqual(plain(D.ownersOf(D.parseOwners('?.md @x'), 'a.md')), ['@x']);
  assert.equal(D.ownersOf(D.parseOwners('?.md @x'), 'ab.md'), null);
});

test('ownersOf: un patrón hecho para retroceder sin fin (`*a*a*a…b`) no cuelga la página, y `/` o un `\` al final no nombran nada', () => {
  const rules = D.parseOwners(`${'*a'.repeat(20)}b @x\n${'**a'.repeat(12)}b @y\n/ @z\nfoo\\ @w`);
  assert.deepEqual(plain(rules.map((r) => r.pattern)), ['*a'.repeat(20) + 'b', '**a'.repeat(12) + 'b']);
  const t0 = Date.now();
  for (const p of ['a'.repeat(200), 'a/'.repeat(100) + 'a', 'a'.repeat(4000)]) assert.equal(D.ownersOf(rules, p), null);
  assert.ok(Date.now() - t0 < 1000, `tardó ${Date.now() - t0} ms`);
  assert.deepEqual(plain(D.ownersOf(rules, 'a'.repeat(30) + 'b')), ['@y'], 'y sigue coincidiendo cuando corresponde');
  assert.deepEqual(plain(D.parseOwners('x'.repeat(3 * 1024 * 1024 + 1))), [], 'de más de 3 MB, GitHub no lo usa');
});

/* Dueños del código en GitLab (ítem 245): sus secciones suman, y sus patrones se anclan solo con la `/` del principio. */

test('parseGitlabOwners: las secciones suman sus dueños; en cada una manda su último patrón (el ejemplo de la documentación de GitLab)', () => {
  const rules = D.parseGitlabOwners(['* @admin', '', '[README Owners]', 'README.md @user1 @user2', 'internal/README.md @user4', '', '[README other owners]', 'README.md @user3'].join('\n'));
  const of = (p) => plain(D.ownersOf(rules, p));
  assert.deepEqual(of('README.md'), ['@admin', '@user1', '@user2', '@user3']);
  assert.deepEqual(of('internal/README.md'), ['@admin', '@user4', '@user3']);
  assert.deepEqual(of('src/app.js'), ['@admin'], 'solo la sección sin nombre');
  assert.equal(D.ownersOf(D.parseGitlabOwners('[S]\n/docs/ @d'), 'src/app.js'), null, 'si ninguna coincide, null');
});

test('parseGitlabOwners: cabeceras con dueños por defecto, opcionales, con aprobaciones y repetidas; comentarios y patrones que no se leen', () => {
  const rules = D.parseGitlabOwners(
    [
      '# comentario',
      '^[Docs][2] @docs-team @org/escritores  # por defecto',
      '/docs/',
      '/docs/api/ @api',
      '[Front]',
      '*.js @front',
      '!*.min.js',
      '[ab].js @nadie',
      '[docs]',
      '/docs/legal/ legal@ejemplo.com',
      '\r',
    ].join('\r\n'),
  );
  assert.deepEqual(plain(rules.map((r) => [r.section, r.pattern, r.owners])), [
    ['docs', '/docs/', ['@docs-team', '@org/escritores']],
    ['docs', '/docs/api/', ['@api']],
    ['front', '*.js', ['@front']],
    ['front', '!*.min.js', []],
    ['docs', '/docs/legal/', ['legal@ejemplo.com']],
  ]);
  const of = (p) => plain(D.ownersOf(rules, p));
  assert.deepEqual(of('docs/guia.md'), ['@docs-team', '@org/escritores'], 'una regla sin dueños toma los de su sección');
  assert.deepEqual(of('docs/api/x.md'), ['@api']);
  assert.deepEqual(of('docs/legal/aviso.js'), ['legal@ejemplo.com', '@front'], '[docs] y ^[Docs] son la misma sección: manda su último patrón');
  assert.equal(D.ownersOf(rules, 'src/app.min.js'), null, 'la exclusión deja sin dueños en su sección');
  assert.deepEqual(plain(D.parseGitlabOwners('')), []);
  assert.deepEqual(plain(D.parseGitlabOwners(null)), []);
});

test('parseGitlabOwners: los patrones como en GitLab: sin `/` al principio valen en cualquier carpeta, y `/**` al final es un nivel', () => {
  const rules = D.parseGitlabOwners('internal/README.md @int\n/docs/** @uno\n/src/**/index.js @idx\n/lib/ @lib\nlib/x.js @x\n');
  const of = (p) => plain(D.ownersOf(rules, p));
  assert.deepEqual(of('internal/README.md'), ['@int']);
  assert.deepEqual(of('docs/internal/README.md'), ['@int'], 'en GitHub iría anclado a la raíz');
  assert.deepEqual(of('docs/api/internal/README.md'), ['@int']);
  assert.deepEqual(of('docs/index.md'), ['@uno']);
  assert.equal(D.ownersOf(rules, 'docs/api/index.md'), null, '/docs/** no entra en subcarpetas');
  assert.deepEqual(of('src/index.js'), ['@idx']);
  assert.deepEqual(of('src/a/b/index.js'), ['@idx'], '**/ sí cruza carpetas');
  assert.deepEqual(of('lib/y.js'), ['@lib']);
  assert.deepEqual(of('pkg/lib/x.js'), ['@x']);
  // el mismo texto leído como de GitHub ancla `internal/README.md`: las dos lecturas no se mezclan
  assert.equal(D.ownersOf(D.parseOwners('internal/README.md @int'), 'docs/internal/README.md'), null);
});

test('parseGitlabOwners: las exclusiones valen en su sección, antes o después; una ruta sin `/` final no abarca la carpeta; `**` suelto y `[ ]` sin nombre', () => {
  // los ejemplos de «Exclusion patterns» de la documentación de GitLab
  const rules = D.parseGitlabOwners(['* @username', '!pom.xml', '', '[Ruby]', '*.rb @ruby-team', '!/config/**/*.rb', '/config/routes.rb @ops', '', '[Config]', '/config/ @ops-team'].join('\n'));
  const of = (p) => plain(D.ownersOf(rules, p));
  assert.equal(D.ownersOf(rules, 'pom.xml'), null, 'pom.xml queda fuera de la sección sin nombre');
  assert.deepEqual(of('app/models/user.rb'), ['@username', '@ruby-team']);
  assert.deepEqual(of('config/routes.rb'), ['@username', '@ops-team'], 'excluido de [Ruby] aunque la regla venga después; [Config] sigue');
  assert.deepEqual(of('config/a/b.rb'), ['@username', '@ops-team']);
  assert.deepEqual(plain(D.ownersOf(D.parseGitlabOwners('* @d\n!*.rb\n/special/*.rb @ruby'), 'special/x.rb')), null, 'una vez excluido, no vuelve a entrar en su sección');
  // carpetas: solo la `/` final las abarca
  const dirs = D.parseGitlabOwners('/** @raiz\n/lib @l\n/src/ @s\n/app/**.js @js');
  const own = (p) => plain(D.ownersOf(dirs, p));
  assert.deepEqual(own('lib'), ['@l']);
  assert.equal(D.ownersOf(D.parseGitlabOwners('/lib @l'), 'lib/y.js'), null, '/lib es el archivo lib, no la carpeta');
  assert.equal(D.ownersOf(D.parseGitlabOwners('docs @d'), 'src/docs/x.md'), null, 'docs, tampoco');
  assert.deepEqual(plain(D.ownersOf(D.parseGitlabOwners('docs @d'), 'src/docs')), ['@d']);
  assert.deepEqual(own('src/a/b.c'), ['@s']);
  assert.deepEqual(own('README.md'), ['@raiz'], '/** es un nivel: los archivos de la raíz');
  assert.equal(D.ownersOf(D.parseGitlabOwners('/** @raiz'), 'a/b.md'), null, '/** no baja a las carpetas');
  assert.deepEqual(own('app/x.js'), ['@js']);
  assert.equal(D.ownersOf(D.parseGitlabOwners('/app/**.js @js'), 'app/a/x.js'), null, '** sin / no cruza carpetas');
  // una cabecera sin nombre no abre una sección ni se mezcla con la sin nombre
  assert.deepEqual(plain(D.ownersOf(D.parseGitlabOwners('* @a\n[ ]\n*.md @b'), 'x.md')), ['@b'], 'sigue en la misma sección: manda su último patrón');
  assert.deepEqual(plain(D.parseGitlabOwners('[ ]\n*.md @b').map((r) => r.section)), ['']);
  // GitHub no cambia: /lib sigue abarcando lo de adentro
  assert.deepEqual(plain(D.ownersOf(D.parseOwners('/lib @l'), 'lib/y.js')), ['@l']);
});
