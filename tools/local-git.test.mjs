/* electron/git.js contra repos reales creados en la prueba: ramas, historia, ancestros, archivos y el vigilante.
   Sin red y sin tocar el repo del proyecto. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import vm from 'node:vm';

const local = createRequire(import.meta.url)('../electron/git.js');
const base = realpathSync(mkdtempSync(join(tmpdir(), 'gb-local-')));
after(() => rmSync(base, { recursive: true, force: true }));

const env = { ...process.env, GIT_AUTHOR_NAME: 'Ana', GIT_AUTHOR_EMAIL: 'ana@example.com', GIT_COMMITTER_NAME: 'Ana', GIT_COMMITTER_EMAIL: 'ana@example.com' };
const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, env, encoding: 'utf8' }).trim();
const commit = (dir, file, text, msg) => {
  writeFileSync(join(dir, file), text);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', msg);
  return git(dir, 'rev-parse', 'HEAD');
};

function makeRepo(name) {
  const dir = join(base, name);
  mkdirSync(dir);
  git(dir, 'init', '-q', '-b', 'main');
  return dir;
}

test('allow acepta la raíz de un repo (también desde una subcarpeta) y rechaza lo que no es un repo', async () => {
  const dir = makeRepo('uno');
  commit(dir, 'a.txt', 'a\n', 'primero');
  mkdirSync(join(dir, 'sub'));
  const a = await local.allow(dir);
  const b = await local.allow(join(dir, 'sub'));
  assert.equal(a.id, b.id);
  assert.equal(a.name, 'uno');
  await assert.rejects(local.allow(base), (err) => err.kind === 'git' || err.kind === 'notrepo');
  await assert.rejects(local.branches('0000'), (err) => err.kind === 'unknown');
});

test('branches lista las ramas locales con su cabeza y la rama por defecto', async () => {
  const dir = makeRepo('ramas');
  const first = commit(dir, 'a.txt', 'a\n', 'primero');
  git(dir, 'checkout', '-q', '-b', 'feature/x');
  const second = commit(dir, 'b.txt', 'b\n', 'segundo');
  git(dir, 'checkout', '-q', 'main');
  const { id } = await local.allow(dir);
  const info = await local.branches(id);
  assert.equal(info.defaultBranch, 'main');
  assert.deepEqual(
    info.branches.map((b) => [b.name, b.sha]).sort(),
    [['feature/x', second], ['main', first]],
  );
  assert.ok(info.branches.every((b) => b.date > 0));
});

test('branches suma las remotas que no tienen una local con su nombre, sin origin/HEAD', async () => {
  const server = makeRepo('servidor');
  const first = commit(server, 'a.txt', 'a\n', 'primero');
  git(server, 'checkout', '-q', '-b', 'solo-remota');
  const remota = commit(server, 'b.txt', 'b\n', 'de otra persona');
  git(server, 'checkout', '-q', '-b', 'feature/x', 'main');
  const fx = commit(server, 'c.txt', 'c\n', 'feature en el servidor');
  git(server, 'checkout', '-q', 'main');
  git(base, 'clone', '-q', server, 'clon');
  const dir = join(base, 'clon');
  // feature/x también es local (con un commit que todavía no se publicó): manda la local, origin/feature/x no se dibuja aparte
  git(dir, 'checkout', '-q', '-b', 'feature/x', 'origin/feature/x');
  const fxLocal = commit(dir, 'd.txt', 'd\n', 'sin publicar');
  git(dir, 'checkout', '-q', 'main');
  const { id } = await local.allow(dir);
  const info = await local.branches(id);
  assert.equal(info.defaultBranch, 'main');
  assert.deepEqual(
    info.branches.map((b) => [b.name, b.sha]).sort(),
    [['feature/x', fxLocal], ['main', first], ['origin/solo-remota', remota]],
  );
  assert.notEqual(fx, fxLocal);
  assert.ok(info.branches.every((b) => b.date > 0));
  // la historia de una remota sale como la de cualquier otra rama
  assert.deepEqual((await local.log(id, remota, first, 10)).map((c) => c.message), ['de otra persona']);
});

test('log trae los commits de una cabeza sin los de la otra, los más nuevos primero, con autor y padres', async () => {
  const dir = makeRepo('historia');
  const c1 = commit(dir, 'a.txt', '1\n', 'uno');
  const c2 = commit(dir, 'a.txt', '2\n', 'dos\n\ncuerpo largo');
  git(dir, 'checkout', '-q', '-b', 'rama');
  const c3 = commit(dir, 'b.txt', '3\n', 'tres');
  const { id } = await local.allow(dir);
  const all = await local.log(id, c3, null, 10);
  assert.deepEqual(all.map((c) => c.sha), [c3, c2, c1]);
  assert.deepEqual(all[0].parents, [c2]);
  assert.deepEqual(all[2].parents, []);
  assert.equal(all[0].name, 'Ana');
  assert.equal(all[1].message, 'dos\n\ncuerpo largo');
  assert.deepEqual((await local.log(id, c3, c2, 10)).map((c) => c.sha), [c3]);
  // los archivos que tocó cada commit, en la misma llamada (ítem 253): sin el del commit anterior ni los de otros
  assert.deepEqual(all.map((c) => c.paths), [['b.txt'], ['a.txt'], ['a.txt']]);
  assert.equal((await local.log(id, c3, null, 2)).length, 2);
  await assert.rejects(local.log(id, '--output=/tmp/x', null, 5), /inválido/);
  await assert.rejects(local.log(id, c3, '-p', 5), /inválido/);
});

test('isAncestor distingue un avance de una reescritura', async () => {
  const dir = makeRepo('ancestro');
  const c1 = commit(dir, 'a.txt', '1\n', 'uno');
  const c2 = commit(dir, 'a.txt', '2\n', 'dos');
  const { id } = await local.allow(dir);
  assert.equal(await local.isAncestor(id, c1, c2), true);
  assert.equal(await local.isAncestor(id, c2, c1), false);
  assert.equal(await local.isAncestor(id, 'f'.repeat(40), c2), false); // un commit que ya no existe
});

test('files da el árbol con tamaños y, con base, lo que cambió en la rama', async () => {
  const dir = makeRepo('archivos');
  mkdirSync(join(dir, 'src'));
  writeFileSync(join(dir, 'src', 'ñandú.js'), 'x'.repeat(12));
  const c1 = commit(dir, 'README.md', 'hola\n', 'uno');
  git(dir, 'checkout', '-q', '-b', 'rama');
  writeFileSync(join(dir, 'nuevo.txt'), 'a\nb\nc\n');
  const c2 = commit(dir, 'README.md', 'hola\nmundo\n', 'dos');
  const { id } = await local.allow(dir);
  const tree = await local.files(id, c2, null);
  assert.equal(tree.kind, 'tree');
  assert.deepEqual(tree.files.map((f) => f.path).sort(), ['README.md', 'nuevo.txt', 'src/ñandú.js']);
  assert.equal(tree.files.find((f) => f.path === 'src/ñandú.js').size, 12);
  const diff = await local.files(id, c2, c1);
  assert.equal(diff.kind, 'diff');
  const by = Object.fromEntries(diff.files.map((f) => [f.path, f]));
  assert.deepEqual([by['nuevo.txt'].status, by['nuevo.txt'].add, by['nuevo.txt'].del], ['added', 3, 0]);
  assert.deepEqual([by['README.md'].status, by['README.md'].add], ['modified', 1]);
});

test('ages dice cuándo cambió por última vez cada archivo, en el árbol y en una rama (ítem 241)', async () => {
  const dir = makeRepo('edades');
  const DAY = 86400;
  const now = Math.floor(Date.now() / 1000);
  /** Un commit con la fecha de hace `days` días. */
  const old = (file, text, days) => {
    writeFileSync(join(dir, file), text);
    git(dir, 'add', '-A');
    const when = `${now - days * DAY} +0000`;
    execFileSync('git', ['commit', '-q', '-m', `${file} hace ${days}`], { cwd: dir, env: { ...process.env, GIT_AUTHOR_NAME: 'Ana', GIT_AUTHOR_EMAIL: 'ana@example.com', GIT_COMMITTER_NAME: 'Ana', GIT_COMMITTER_EMAIL: 'ana@example.com', GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } });
    return git(dir, 'rev-parse', 'HEAD').trim();
  };
  old('viejo "raro".txt', '1', 400);
  old('ñandú.js', '1', 100);
  const main = old('ñandú.js', '2', 20);
  git(dir, 'checkout', '-q', '-b', 'rama');
  const head = old('nuevo.md', '1', 2);
  const { id } = await local.allow(dir);
  const days = (r) => Object.fromEntries(r.at.map(([path, ms]) => [path, Math.round((now - ms / 1000) / DAY)]));
  const tree = await local.ages(id, main, null);
  assert.deepEqual(days(tree), { 'viejo "raro".txt': 400, 'ñandú.js': 20 }, 'el último cambio de cada uno, no el primero');
  assert.equal(tree.before, null, 'se miró la historia entera');
  assert.deepEqual(days(await local.ages(id, head, main)), { 'nuevo.md': 2 }, 'de una rama, solo sus commits');
  await assert.rejects(local.ages(id, '--output=x', null), /commit inválido/);

  // un clon superficial: el commit del borde parece traerlo todo, y de esos archivos no se sabe la fecha
  const corto = join(dirname(dir), 'edades-corto');
  execFileSync('git', ['clone', '-q', '--depth=2', '--branch=rama', `file://${dir}`, corto]);
  const c = await local.allow(corto);
  const poco = await local.ages(c.id, head, null);
  assert.deepEqual(days(poco), { 'nuevo.md': 2 });
  assert.equal(Math.round((now - poco.before / 1000) / DAY), 20, 'lo demás no cambió desde entonces');
});

test('ages mira hasta 3000 commits: lo que no cambió en ellos va con `before`, sin fecha (ítem 241)', async () => {
  const dir = makeRepo('muchos');
  const t0 = Math.floor(Date.now() / 1000) - 5000;
  // con fast-import, tres mil commits en un segundo
  const c = (i, file) => `commit refs/heads/main\ncommitter Ana <ana@example.com> ${t0 + i} +0000\ndata 1\nx\nM 100644 inline ${file}\ndata ${String(i).length}\n${i}\n`;
  execFileSync('git', ['fast-import', '--quiet', '--force'], { cwd: dir, input: Array.from({ length: 3001 }, (_, i) => c(i, i ? 'activo.txt' : 'quieto.txt')).join('') });
  const { id } = await local.allow(dir);
  const r = await local.ages(id, git(dir, 'rev-parse', 'refs/heads/main').trim(), null);
  assert.deepEqual(r.at, [['activo.txt', (t0 + 3000) * 1000]]);
  assert.equal(r.before, (t0 + 1) * 1000);
});

test('diff da los cambios de un commit frente a su primer padre (y el primero, frente a nada), sin correr nada del repo', async () => {
  const dir = makeRepo('cambios');
  const c1 = commit(dir, 'viejo.md', 'uno\ndos\ntres\ncuatro\n', 'uno');
  git(dir, 'mv', 'viejo.md', 'nuevo.md');
  const c2 = commit(dir, 'nuevo.md', 'uno\ndos\ntres\nCUATRO\n', 'renombra y cambia');
  // un diff o un textconv externo en la configuración del repo no debe correr
  const marca = join(dir, 'CORRIO');
  git(dir, 'config', 'diff.external', `touch ${marca}`);
  git(dir, 'config', 'diff.raro.textconv', `touch ${marca};cat`);
  writeFileSync(join(dir, '.gitattributes'), '*.md diff=raro\n');
  const c3 = commit(dir, 'nuevo.md', 'uno\ndos\ntres\ncinco\n', 'otra vez');
  const { id } = await local.allow(dir);
  const ctx = vm.createContext({ window: { GB: {} }, TextEncoder, TextDecoder });
  vm.runInContext(readFileSync(new URL('../js/diff.js', import.meta.url), 'utf8'), ctx);
  const parse = (r) => JSON.parse(JSON.stringify(ctx.window.GB.diff.parseGit(r.text)));
  const root = parse(await local.diff(id, c1));
  assert.deepEqual(root.map((f) => [f.path, f.status, f.add]), [['viejo.md', 'added', 4]]);
  const moved = parse(await local.diff(id, c2));
  assert.deepEqual(moved.map((f) => [f.path, f.from, f.status, f.add, f.del]), [['nuevo.md', 'viejo.md', 'renamed', 1, 1]]);
  const last = parse(await local.diff(id, c3));
  assert.deepEqual(last.map((f) => f.path).sort(), ['.gitattributes', 'nuevo.md']);
  assert.ok(!existsSync(marca), 'el diff corrió un programa de la configuración del repo');
  await assert.rejects(local.diff(id, 'HEAD'), /commit inválido/);
});

test('watch avisa cuando llega un commit y cuando nace una rama, y deja de avisar al detenerlo', async () => {
  const dir = makeRepo('vigia');
  commit(dir, 'a.txt', '1\n', 'uno');
  const { id } = await local.allow(dir);
  let hits = 0;
  const stop = local.watch(id, () => hits++);
  await new Promise((r) => setTimeout(r, 400)); // los vigilantes se arman tras una consulta a git
  const waitFor = async (n) => {
    for (let i = 0; i < 50 && hits < n; i++) await new Promise((r) => setTimeout(r, 100));
    return hits >= n;
  };
  commit(dir, 'a.txt', '2\n', 'dos');
  assert.ok(await waitFor(1), 'un commit nuevo no avisó');
  const seen = hits;
  git(dir, 'branch', 'otra');
  assert.ok(await waitFor(seen + 1), 'una rama nueva no avisó');
  stop();
  const after = hits;
  commit(dir, 'a.txt', '3\n', 'tres');
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(hits, after);
});

test('codeOwners: el de HEAD, en el orden de GitHub, crudo y sin correr nada del repo (ítem 246)', async () => {
  const dir = makeRepo('duenos');
  const { id } = await local.allow(dir);
  assert.equal(await local.codeOwners(id), null, 'sin commits, null');
  commit(dir, 'a.txt', 'a\n', 'sin dueños');
  assert.equal(await local.codeOwners(id), null, 'sin ninguno, null');
  mkdirSync(join(dir, 'docs'));
  commit(dir, 'docs/CODEOWNERS', '* @docs\n', 'docs');
  assert.deepEqual(await local.codeOwners(id), { path: 'docs/CODEOWNERS', text: '* @docs\n' });
  commit(dir, 'CODEOWNERS', '* @raiz\n', 'raíz');
  assert.deepEqual(await local.codeOwners(id), { path: 'CODEOWNERS', text: '* @raiz\n' }, 'la raíz gana a docs/');
  mkdirSync(join(dir, '.github'));
  commit(dir, '.github/CODEOWNERS', '* @github\n', 'github');
  assert.deepEqual(await local.codeOwners(id), { path: '.github/CODEOWNERS', text: '* @github\n' }, '.github/ gana a todos');
  // lo de la rama sacada, no lo del árbol de trabajo
  writeFileSync(join(dir, '.github/CODEOWNERS'), '* @sin-commit\n');
  assert.equal((await local.codeOwners(id)).text, '* @github\n');
  git(dir, 'checkout', '-q', '--', '.github/CODEOWNERS');
  // ni filtros ni textconv de .gitattributes: el blob crudo, y la marca no aparece
  // (la configuración maliciosa va después del commit: así solo la ve la lectura)
  commit(dir, '.gitattributes', 'CODEOWNERS filter=x diff=x\n', 'atributos');
  const marca = join(dir, 'CORRIO');
  for (const [k, v] of [['filter.x.smudge', `touch ${marca}; cat`], ['filter.x.clean', `touch ${marca}; cat`], ['filter.x.process', `touch ${marca}`], ['diff.x.textconv', `touch ${marca}; cat`], ['core.fsmonitor', `touch ${marca}`], ['core.hooksPath', dir]])
    git(dir, 'config', k, v);
  assert.deepEqual(await local.codeOwners(id), { path: '.github/CODEOWNERS', text: '* @github\n' });
  assert.ok(!existsSync(marca), 'leer el CODEOWNERS corrió un programa de la configuración del repo');
  // el primero que existe manda aunque no se pueda usar: un enlace simbólico, uno binario o uno enorme dan texto vacío
  const solo = makeRepo('duenos2');
  const { id: id2 } = await local.allow(solo);
  commit(solo, 'docs.txt', 'x\n', 'base');
  mkdirSync(join(solo, 'docs'));
  commit(solo, 'docs/CODEOWNERS', '* @docs\n', 'docs');
  execFileSync('ln', ['-s', 'docs/CODEOWNERS', 'CODEOWNERS'], { cwd: solo });
  git(solo, 'add', 'CODEOWNERS');
  git(solo, 'commit', '-q', '-m', 'enlace');
  assert.deepEqual(await local.codeOwners(id2), { path: 'CODEOWNERS', text: '' }, 'un enlace simbólico no se sigue');
  git(solo, 'rm', '-q', 'CODEOWNERS');
  commit(solo, 'CODEOWNERS', 'a\0b\n', 'binario');
  assert.deepEqual(await local.codeOwners(id2), { path: 'CODEOWNERS', text: '' }, 'uno binario no se lee');
  commit(solo, 'CODEOWNERS', '#'.repeat(3 * 1024 * 1024 + 1), 'enorme');
  assert.deepEqual(await local.codeOwners(id2), { path: 'CODEOWNERS', text: '' }, 'uno de más de 3 MB no se usa');
  await assert.rejects(local.codeOwners('0000'), (err) => err.kind === 'unknown');
});

test('log trae los archivos de cada commit aunque tengan espacios, acentos o el commit no tenga mensaje, y un merge los suyos', async () => {
  const dir = makeRepo('rutas-raras');
  commit(dir, 'base.txt', '0\n', 'base');
  mkdirSync(join(dir, 'carpeta con espacio'));
  writeFileSync(join(dir, 'carpeta con espacio', 'ñandú.md'), 'x\n');
  writeFileSync(join(dir, 'dos.txt'), 'y\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '--allow-empty-message', '-m', '');
  const sinMensaje = git(dir, 'rev-parse', 'HEAD');
  git(dir, 'checkout', '-q', '-b', 'lado', 'HEAD~1');
  commit(dir, 'lado.txt', 'l\n', 'lado');
  git(dir, 'checkout', '-q', 'main');
  git(dir, 'merge', '-q', '--no-ff', '-m', 'fusión', 'lado');
  const merge = git(dir, 'rev-parse', 'HEAD');
  const { id } = await local.allow(dir);
  const all = await local.log(id, merge, null, 10);
  const by = new Map(all.map((c) => [c.sha, c]));
  assert.deepEqual(by.get(sinMensaje).paths.sort(), ['carpeta con espacio/ñandú.md', 'dos.txt']);
  assert.equal(by.get(sinMensaje).message, '');
  assert.deepEqual(by.get(merge).paths, [], 'un merge sin conflictos no lista archivos con --name-only');
  // una ruta con comillas, un tabulador o espacios a los lados llega como es (git la escribe entre comillas)
  writeFileSync(join(dir, 'con "comillas".txt'), 'q\n');
  writeFileSync(join(dir, 'tab\tab.txt'), 't\n');
  writeFileSync(join(dir, ' lados .txt'), 's\n');
  const raro = commit(dir, 'otro.txt', 'o\n', 'rutas raras');
  const [r] = await local.log(id, raro, null, 1);
  assert.deepEqual(r.paths.sort(), [' lados .txt', 'con "comillas".txt', 'otro.txt', 'tab\tab.txt'].sort());
  assert.equal(all.length, 4);
});
