#!/usr/bin/env node
/* Pruebas de js/gitsim.js: el intérprete de git de práctica y sus ejercicios.

     node --test                      todas las pruebas (archivos *.test.mjs)
     node tools/gitsim.test.mjs       solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ctx = vm.createContext({ window: { GB: {} }, TextEncoder, TextDecoder, btoa, atob, Uint8Array }); // lo que el navegador ya trae
vm.runInContext(readFileSync(join(root, 'js', 'gitsim.js'), 'utf8'), ctx, { filename: 'gitsim.js' });
const { Repo, fromData, tokenize, EXERCISES, start, startCustom, customExercise, encodeExercise, decodeExercise, cleanExercise } = ctx.window.GB.gitsim;
const NOW = Date.UTC(2026, 9, 13, 12);

/* los arreglos de otro contexto de vm no son «iguales» para deepEqual: se comparan como datos planos */
const plain = (x) => JSON.parse(JSON.stringify(x));
const run = (r, ...lines) => lines.map((l) => r.run(l));
const fresh = () => start(0, NOW);

test('commit mueve la rama y exige mensaje', () => {
  const r = fresh();
  const before = r.headSha;
  assert.equal(r.run('git commit').ok, false);
  assert.equal(r.headSha, before);
  const res = r.run('git commit -m "Add search"');
  assert.ok(res.ok && res.changed);
  assert.match(res.lines[0], /^\[main [0-9a-f]{7}\] Add search$/);
  assert.equal(r.commits.get(r.headSha).parents[0], before);
});

test('commit --amend reemplaza el último commit con los mismos padres', () => {
  const r = fresh();
  r.run('commit -m "Add serch"');
  const typo = r.headSha;
  const parent = r.commits.get(typo).parents[0];
  const count = r.commits.size;
  const res = r.run('git commit --amend -m "Add search"');
  assert.ok(res.ok && res.changed);
  assert.match(res.lines[0], /^\[main [0-9a-f]{7}\] Add search$/);
  assert.notEqual(r.headSha, typo);
  assert.deepEqual(plain(r.commits.get(r.headSha).parents), [parent]);
  assert.equal(r.commits.size, count + 1);
  assert.ok(!r.log(r.headSha).includes(typo), 'el commit viejo ya no está en la rama');
  // sin -m conserva el mensaje; sin -a deja lo cambiado sin preparar, con -a lo recoge
  r.run('touch a.txt');
  assert.ok(r.run('commit --amend').ok);
  assert.equal(r.commits.get(r.headSha).message, 'Add search');
  assert.deepEqual(plain(r.work), ['a.txt']);
  assert.ok(r.run('commit --amend -a').ok);
  assert.deepEqual(plain(r.work), []);
  assert.deepEqual(plain(r.commits.get(r.headSha).files), ['a.txt']);
  assert.match(r.run('reflog').lines.join('\n'), /commit \(amend\): Add search/);
});

test('commit --amend se niega sin commits o con una fusión a medias', () => {
  const r = fresh();
  r.run('checkout -b feature');
  r.run('commit -m uno');
  r.run('checkout main');
  r.run('commit -m dos');
  r.run('merge --no-commit feature');
  const sha = r.headSha;
  const res = r.run('commit --amend -m x');
  assert.equal(res.ok, false);
  assert.match(res.lines[0], /middle of a merge/);
  assert.equal(r.headSha, sha);
});

test('branch y checkout: crear, cambiar, desprender y borrar', () => {
  const r = fresh();
  assert.ok(r.run('checkout -b feature').ok);
  assert.equal(r.head.branch, 'feature');
  assert.equal(r.run('branch feature').ok, false, 'no se pisa una rama');
  assert.equal(r.run('branch bad..name').ok, false);
  assert.deepEqual(plain(r.run('branch').lines), ['* feature', '  main']);
  r.run('commit -m "x"');
  assert.ok(r.run('switch main').ok);
  assert.equal(r.run('branch -d feature').ok, false, 'sin fusionar no se borra con -d');
  assert.ok(r.run('branch -D feature').ok);
  assert.equal(r.branches.has('feature'), false);
  assert.ok(r.run('checkout HEAD~1').ok);
  assert.equal(r.head.branch, undefined);
  assert.match(r.run('status').lines[0], /detached/);
  assert.equal(r.run('checkout nope').ok, false);
});

test('branch --merged y --no-merged: las ramas contenidas en HEAD o en un commit, y las que no, sin tocar nada', () => {
  const r = fresh();
  run(r, 'branch viejo', 'branch feature', 'switch feature', 'commit -m f1', 'switch main');
  const snap = r.snapshot();
  const merged = r.run('branch --merged');
  assert.ok(merged.ok);
  assert.equal(merged.changed, false);
  assert.deepEqual(plain(merged.lines), ['* main', '  viejo']);
  assert.deepEqual(plain(r.run('branch --no-merged').lines), ['  feature']);
  // con un commit: el que se nombra, como rama, sha, HEAD~n o con =
  assert.deepEqual(plain(r.run('branch --merged feature').lines), ['  feature', '* main', '  viejo']);
  assert.deepEqual(plain(r.run(`branch --merged=${r.branches.get('feature').slice(0, 7)}`).lines), ['  feature', '* main', '  viejo']);
  assert.deepEqual(plain(r.run('branch --no-merged feature').lines), []);
  assert.deepEqual(plain(r.run('branch --merged HEAD~1').lines), []);
  // las dos juntas (git 2.29): contenidas en feature y no en main
  assert.deepEqual(plain(r.run('branch --merged feature --no-merged main').lines), ['  feature']);
  // con -r y -a, también las de seguimiento del remoto; y con un patrón, solo las que coinciden
  assert.deepEqual(plain(r.run('branch -r --merged').lines), ['  origin/main']);
  assert.deepEqual(plain(r.run('branch -a --no-merged').lines), ['  feature']);
  assert.deepEqual(plain(r.run('branch --merged feature "v*"').lines), ['  viejo']);
  assert.equal(r.snapshot(), snap, 'listar no toca nada');
  // después del merge, feature ya está en main
  r.run('merge feature');
  assert.deepEqual(plain(r.run('branch --merged').lines), ['  feature', '* main', '  viejo']);
  assert.deepEqual(plain(r.run('branch --no-merged').lines), []);
  assert.deepEqual(plain(r.run('branch -a --no-merged').lines), []);
  assert.deepEqual(plain(r.run('branch -r --no-merged').lines), []);
  // desprendido: las contenidas en ese commit, sin la marca de la actual
  r.run('checkout HEAD~1');
  assert.deepEqual(plain(r.run('branch --merged').lines), ['  viejo']);
  // los errores, como git y sin tocar nada
  const before = r.snapshot();
  const bad = r.run('branch --merged nada');
  assert.deepEqual([bad.ok, plain(bad.lines), bad.changed], [false, ['error: malformed object name nada'], false]);
  assert.deepEqual(plain(r.run('branch --no-merged=').lines), ['error: malformed object name ']);
  for (const line of ['branch -d viejo --merged', 'branch --no-merged -m otro', 'branch -c viejo copia --merged']) {
    const e = r.run(line);
    assert.equal(e.ok, false, line);
    assert.match(e.lines[0], /^usage: branch/, line);
  }
  assert.equal(r.snapshot(), before);
  assert.ok(r.branches.has('viejo'));
  // un repo sin commits no tiene HEAD que mirar
  const empty = new Repo({ now: NOW });
  assert.deepEqual(plain(empty.run('branch --merged').lines), ['error: malformed object name HEAD']);
  // help lo lista
  assert.ok(r.run('help').lines.some((l) => l.startsWith('branch --merged')));
});

test('branch -m renombra una rama (la actual si no se dice cuál) y HEAD, la por defecto y el reflog la siguen', () => {
  const r = fresh();
  r.run('branch feature');
  const tip = r.branches.get('feature');
  const main = r.headSha;
  // otra rama: cambia el nombre, no el commit, y HEAD no se mueve
  let res = r.run('branch -m feature feature/login');
  assert.ok(res.ok && res.changed);
  assert.deepEqual(plain(res.lines), []);
  assert.equal(r.branches.has('feature'), false);
  assert.equal(r.branches.get('feature/login'), tip);
  assert.equal(r.head.branch, 'main');
  assert.deepEqual(plain(r.renamed), { from: 'feature', to: 'feature/login' });
  assert.equal(r.reflog.length, 1, 'renombrar otra rama no mueve HEAD');
  // la actual, sin decir cuál: HEAD y la rama por defecto la siguen, en su mismo lugar, y el reflog lo anota como git
  res = r.run('git branch -m trunk');
  assert.ok(res.ok && res.changed);
  assert.equal(r.head.branch, 'trunk');
  assert.equal(r.headSha, main);
  assert.equal(r.defaultBranch, 'trunk');
  assert.deepEqual([...r.branches.keys()], ['trunk', 'feature/login']);
  assert.match(r.run('reflog').lines[0], /HEAD@\{0\}: Branch: renamed refs\/heads\/main to refs\/heads\/trunk$/);
  assert.deepEqual(plain(r.run('branch').lines), ['  feature/login', '* trunk']);
  assert.match(r.run('log --oneline').lines[0], /\(HEAD -> trunk, feature\/login, origin\/main\)/);
  assert.equal(r.renamed, null, 'otro comando borra la marca del renombre');
  // --move también; con el mismo nombre no hace nada
  assert.ok(r.run('branch --move feature/login login').ok);
  assert.equal(r.branches.get('login'), tip);
  res = r.run('branch -m trunk trunk');
  assert.ok(res.ok);
  assert.equal(res.changed, false);
  // la rama renombrada sigue siendo la misma: se le puede hacer commit y fusionar
  assert.match(r.run('commit -m "On trunk"').lines[0], /^\[trunk [0-9a-f]{7}\] On trunk$/);
});

test('branch -m se niega como git sin tocar nada; -M pisa una rama que no está en uso', () => {
  const r = fresh();
  run(r, 'branch feature', 'checkout -b otra', 'commit -m x', 'checkout main');
  const state = () => JSON.stringify([[...r.branches], r.head, r.defaultBranch]);
  const before = state();
  for (const [line, re] of [
    ['branch -m', /^fatal: branch name required$/],
    ['branch -m a b c', /^fatal: too many arguments for a rename operation$/],
    ['branch -m nope x', /^fatal: no branch named 'nope'$/],
    ['branch -m feature otra', /^fatal: a branch named 'otra' already exists$/],
    ['branch -m feature "a..b"', /^fatal: 'a\.\.b' is not a valid branch name$/],
    ['branch -M feature main', /^fatal: cannot force update the branch 'main' used by worktree$/],
    ['branch -d -m feature x', /^usage: branch \(-m \| -M\) \[<old-branch>\] <new-branch>$/],
  ]) {
    const res = r.run(line);
    assert.equal(res.ok, false, line);
    assert.equal(res.changed, false, line);
    assert.match(res.lines[0], re, line);
  }
  assert.equal(state(), before);
  // -M pisa la otra rama (sus commits quedan sin rama, como en git)
  const tip = r.branches.get('feature');
  assert.ok(r.run('branch -M feature otra').ok);
  assert.equal(r.branches.get('otra'), tip);
  assert.equal(r.branches.has('feature'), false);
  // desprendido no hay rama actual que renombrar
  r.run('checkout HEAD~1');
  assert.match(r.run('branch -m nueva').lines[0], /^fatal: cannot rename the current branch while not on any$/);
});

test('branch -m no renombra la rama de un rebase a medias, y en un repo vacío renombra la rama sin commits', () => {
  const r = start(2, NOW);
  run(r, 'checkout feature', 'rebase -i main');
  assert.match(r.run('branch -m feature otra').lines[0], /^fatal: branch refs\/heads\/feature is being rebased$/);
  assert.match(r.run('branch -M main feature').lines[0], /^fatal: cannot force update the branch 'feature' used by worktree$/);
  assert.ok(r.run('rebase --abort').ok);
  assert.equal(r.head.branch, 'feature');
  const e = new Repo({ now: NOW });
  assert.ok(e.run('branch -m trunk').ok);
  assert.equal(e.head.branch, 'trunk');
  assert.equal(e.defaultBranch, 'trunk');
  assert.match(e.run('commit -m first').lines[0], /^\[trunk [0-9a-f]{7}\] first$/);
  assert.equal(e.branches.has('main'), false);
});

test('branch -c copia una rama (la actual si no se dice cuál) con sus commits, sin mover HEAD ni el reflog', () => {
  const r = fresh();
  run(r, 'checkout -b feature', 'commit -m "En feature"', 'checkout main');
  const tip = r.branches.get('feature');
  const main = r.headSha;
  const reflog = plain(r.run('reflog').lines);
  // otra rama: la copia apunta a su mismo commit y la original sigue ahí
  let res = r.run('branch -c feature feature/copia');
  assert.ok(res.ok && res.changed);
  assert.deepEqual(plain(res.lines), []);
  assert.equal(r.branches.get('feature/copia'), tip);
  assert.equal(r.branches.get('feature'), tip);
  assert.equal(r.head.branch, 'main');
  assert.equal(r.renamed, null, 'copiar no es renombrar');
  // la actual, sin decir cuál: HEAD se queda en main
  res = r.run('git branch --copy respaldo');
  assert.ok(res.ok && res.changed);
  assert.equal(r.branches.get('respaldo'), main);
  assert.equal(r.head.branch, 'main');
  assert.equal(r.headSha, main);
  assert.equal(r.defaultBranch, 'main');
  assert.deepEqual(plain(r.run('reflog').lines), reflog, 'copiar no mueve HEAD: el reflog no cambia');
  assert.deepEqual(plain(r.run('branch').lines), ['  feature', '  feature/copia', '* main', '  respaldo']);
  assert.match(r.run('log --oneline').lines[0], /\(HEAD -> main, respaldo, origin\/main\)/);
  // la copia es una rama independiente: un commit en ella no mueve la original
  run(r, 'checkout feature/copia', 'commit -m "Solo en la copia"');
  assert.equal(r.branches.get('feature'), tip);
  assert.notEqual(r.branches.get('feature/copia'), tip);
  assert.equal(r.commits.get(r.branches.get('feature/copia')).parents[0], tip);
  // -C pisa una rama que no está en uso (sus commits quedan sin rama, como en git); la misma con -C no cambia nada
  assert.ok(r.run('branch -C main feature').ok);
  assert.equal(r.branches.get('feature'), main);
  // como git, copiar una rama sobre sí misma no hace nada, también la actual y con -C
  r.run('checkout main');
  for (const line of ['branch -C respaldo respaldo', 'branch -c main', 'branch -c main main', 'branch -C main main']) {
    res = r.run(line);
    assert.ok(res.ok, line);
    assert.equal(res.changed, false, line);
  }
});

test('branch -c se niega como git sin tocar nada', () => {
  const r = fresh();
  run(r, 'branch feature', 'checkout -b otra', 'commit -m x', 'checkout main');
  const state = () => JSON.stringify([[...r.branches], r.head, r.defaultBranch, r.reflog]);
  const before = state();
  for (const [line, re] of [
    ['branch -c', /^fatal: branch name required$/],
    ['branch -c a b c', /^fatal: too many branches for a copy operation$/],
    ['branch -c nope x', /^fatal: no branch named 'nope'$/],
    ['branch -c feature otra', /^fatal: a branch named 'otra' already exists$/],
    ['branch -c feature "a..b"', /^fatal: 'a\.\.b' is not a valid branch name$/],
    ['branch -C feature main', /^fatal: cannot force update the branch 'main' used by worktree$/],
    ['branch -d -c feature x', /^usage: branch \(-c \| -C\) \[<old-branch>\] <new-branch>$/],
    ['branch -c -m feature x', /^usage: branch \(-c \| -C\) \[<old-branch>\] <new-branch>$/],
  ]) {
    const res = r.run(line);
    assert.equal(res.ok, false, line);
    assert.equal(res.changed, false, line);
    assert.match(res.lines[0], re, line);
  }
  assert.equal(state(), before);
  // desprendido no hay rama actual que copiar, pero sí otra
  r.run('checkout HEAD~1');
  assert.match(r.run('branch -c nueva').lines[0], /^fatal: cannot copy the current branch while not on any$/);
  assert.ok(r.run('branch -c feature nueva').ok);
  assert.equal(r.branches.get('nueva'), r.branches.get('feature'));
  // un rebase a medias: como git, no se copia la rama que se rebasa ni -C la pisa
  const b = start(2, NOW);
  run(b, 'checkout feature', 'rebase -i main');
  const rebasing = JSON.stringify([[...b.branches], b.head]);
  assert.match(b.run('branch -c feature copia').lines[0], /^fatal: branch refs\/heads\/feature is being rebased$/);
  assert.match(b.run('branch -C main feature').lines[0], /^fatal: cannot force update the branch 'feature' used by worktree$/);
  assert.equal(JSON.stringify([[...b.branches], b.head]), rebasing);
  // en un repo vacío la rama no tiene commit que copiar
  const e = new Repo({ now: NOW });
  assert.match(e.run('branch -c otra').lines[0], /^fatal: no commit on branch 'main' yet$/);
  assert.deepEqual([...e.branches.keys()], ['main']);
});

test('switch y restore: solo ramas, desprender a propósito y tirar cambios sin commit', () => {
  const r = fresh();
  assert.ok(r.run('switch -c arreglo').ok);
  assert.equal(r.head.branch, 'arreglo');
  assert.equal(r.run('switch -c arreglo').ok, false, 'no se pisa una rama');
  const sha = r.run('log --oneline').lines[1].slice(0, 7);
  const bad = r.run(`switch ${sha}`);
  assert.equal(bad.ok, false, 'switch no va a un commit a secas');
  assert.match(bad.lines[0], /a branch is expected/);
  assert.match(r.run('switch nope').lines[0], /invalid reference/);
  assert.ok(r.run(`switch --detach ${sha}`).ok);
  assert.equal(r.head.branch, undefined);
  r.run('switch arreglo');
  r.run('commit -m otro');
  r.run('switch main');
  r.run('touch a.txt');
  r.run('touch b.txt');
  assert.equal(r.run('switch arreglo').ok, false, 'con cambios sin commit no se cambia de rama');
  assert.ok(r.run('restore a.txt').ok);
  assert.equal(r.work.join(), 'b.txt');
  assert.equal(r.run('restore').ok, false);
  assert.equal(r.run('restore --staged b.txt').ok, false, 'b.txt no está preparado');
  assert.equal(r.run('restore ../x').ok, false);
  assert.ok(r.run('restore .').ok);
  assert.equal(r.work.length, 0);
  assert.match(r.run('status').lines.at(-1), /working tree clean/);
});

test('merge: avance rápido, commit de fusión y ya al día', () => {
  const r = fresh();
  run(r, 'checkout -b feature', 'commit -m a', 'checkout main');
  assert.deepEqual(plain(r.run('merge feature').lines.at(-1)), 'Fast-forward');
  assert.equal(r.branches.get('main'), r.branches.get('feature'));
  assert.deepEqual(plain(r.run('merge feature').lines), ['Already up to date.']);
  const d = start(1, NOW);
  assert.equal(d.run('merge --ff-only feature').ok, false);
  assert.ok(d.run('merge feature').ok);
  const tip = d.commits.get(d.headSha);
  assert.equal(tip.parents.length, 2);
  assert.equal(tip.message, "Merge branch 'feature'");
});

test('merge --no-ff: hace el commit de fusión aunque se pudiera avanzar, con -m y sin chocar con --ff-only', () => {
  const r = fresh();
  run(r, 'checkout -b feature', 'commit -m a', 'checkout main');
  const before = r.headSha;
  assert.deepEqual(plain(r.run('merge --no-ff feature').lines), ["Merge made by the 'ort' strategy."]);
  const tip = r.commits.get(r.headSha);
  assert.deepEqual([...tip.parents], [before, r.branches.get('feature')]);
  assert.equal(tip.message, "Merge branch 'feature'");
  assert.deepEqual(plain(r.run('merge --no-ff feature').lines), ['Already up to date.']);
  const m = fresh();
  run(m, 'checkout -b feature', 'commit -m a', 'checkout main');
  assert.ok(m.run('merge --no-ff -m "Une feature" feature').ok);
  assert.equal(m.commits.get(m.headSha).message, 'Une feature');
  assert.equal(m.commits.get(m.headSha).parents.length, 2);
  const c = fresh();
  run(c, 'checkout -b feature', 'commit -m a', 'checkout main');
  const res = c.run('merge --no-ff --ff-only feature');
  assert.equal(res.ok, false);
  assert.match(res.lines[0], /cannot be used together/);
  assert.equal(c.branches.get('main'), c.headSha);
  assert.equal(c.commits.get(c.headSha).parents.length, 1);
});

test('rebase: repite los commits propios encima, sin fusiones y sin tocar la otra rama', () => {
  const r = start(2, NOW);
  const main = r.branches.get('main');
  const oldTip = r.branches.get('feature');
  run(r, 'checkout feature');
  assert.ok(r.run('rebase main').ok);
  const tip = r.branches.get('feature');
  assert.notEqual(tip, oldTip, 'los commits son nuevos');
  assert.equal(r.branches.get('main'), main);
  const log = r.log(tip).map((s) => r.commits.get(s).message);
  assert.deepEqual(plain(log.slice(0, 3)), ['Add profile avatar', 'Add profile page', 'Fix login redirect']);
  assert.ok(r.log(tip).every((s) => r.commits.get(s).parents.length < 2));
  assert.deepEqual(plain(r.run('rebase main').lines), ['Current branch feature is up to date.']);
});

test('commit --fixup y rebase --autosquash (ítem 280): el arreglo entra en el commit que corrige, sin su mensaje', () => {
  const r = new Repo({ now: NOW });
  run(r, 'commit -m m0', 'checkout -b feature');
  for (const n of [1, 2, 3]) run(r, `touch --new f${n}.js`, 'add .', `commit -m c${n}`);
  const [c3, , c1] = r.log(r.headSha);
  // lo mismo que git 2.43: el mensaje nombra al commit por su titular, y -m va debajo
  run(r, 'touch f2.js', 'touch --new t2.js', 'add .', 'commit --fixup HEAD~1');
  assert.equal(r.subject(r.headSha), 'fixup! c2');
  run(r, 'commit --fixup HEAD~1 -m extra');
  assert.equal(r.commits.get(r.headSha).message, 'fixup! c3\n\nextra');
  run(r, 'commit --fixup HEAD~1');
  assert.equal(r.subject(r.headSha), 'fixup! fixup! c2');
  const tip = r.headSha;
  assert.ok(r.run('rebase -i --autosquash main').ok);
  const own = r.log(r.headSha, r.ancestors(r.branches.get('main'))).map((s) => r.commits.get(s));
  assert.deepEqual(plain(own.map((c) => c.message)), ['c3', 'c2', 'c1']);
  assert.deepEqual(plain(own.map((c) => c.files)), [['f3.js'], ['f2.js', 't2.js'], ['f1.js']]);
  assert.deepEqual(plain(own[1].added), ['f2.js', 't2.js'], 'el arreglo de un archivo que ese commit creó no deja de crearlo');
  assert.equal(own[2].sha, c1, 'lo de antes del commit corregido no se rehace');
  assert.notEqual(own[0].sha, c3);
  assert.equal(r.dirty().length, 0);
  // ORIG: nada se pierde, se vuelve con el reflog
  assert.ok(r.run('reset --hard HEAD@{1}').ok);
  assert.equal(r.headSha, tip);

  // sobre otra base, y sin -i (git desde la 2.44); lo que corrige algo de fuera de la lista queda como commit
  const o = new Repo({ now: NOW });
  run(o, 'commit -m m0', 'checkout -b feature', 'commit -m a', 'commit --fixup main', 'commit --fixup HEAD~1', 'checkout main', 'commit -m m1', 'checkout feature', 'rebase --autosquash main');
  assert.deepEqual(plain(o.log(o.headSha).map((s) => o.subject(s))), ['fixup! m0', 'a', 'm1', 'm0']);

  // borrar en el arreglo lo que el commit creó, y reponer lo que borró
  const b = new Repo({ now: NOW });
  run(b, 'touch --new x.js y.js', 'add .', 'commit -m m0', 'checkout -b feature', 'touch --new z.js', 'add .', 'git rm x.js', 'commit -m c', 'git rm z.js', 'touch --new x.js', 'add .', 'commit --fixup HEAD', 'rebase -i --autosquash main');
  assert.equal(b.subject(b.headSha), 'c');
  assert.deepEqual(plain([b.commits.get(b.headSha).files, b.commits.get(b.headSha).added ?? [], b.commits.get(b.headSha).removed ?? []]), [['x.js'], [], []]);

  // titulares repetidos (el primero), por sha también de otro arreglo, y un renombre: un solo archivo cambiado
  const m = new Repo({ now: NOW });
  run(m, 'commit -m m0', 'checkout -b feature', 'touch --new a.js', 'add .', 'commit -m igual', 'commit -m igual', 'touch --new f.js', 'add .', 'commit --fixup HEAD');
  run(m, `commit -m "fixup! ${m.short(m.headSha)}"`, 'git mv a.js b.js', `commit -m "fixup! ${m.short(m.headSha)}"`, 'checkout main', 'rebase -i --autosquash main feature');
  assert.equal(m.head.branch, 'feature');
  const [otro, junto] = m.log(m.headSha).map((s) => m.commits.get(s));
  assert.deepEqual(plain([otro.message, otro.files ?? [], junto.message, junto.files, junto.removed ?? [], m.changedCount(junto.sha)]), ['igual', [], 'igual', ['f.js', 'b.js'], [], 2]);

  for (const [cmd, says] of [
    ['commit --fixup nope', "fatal: could not lookup commit 'nope'"],
    ['commit --fixup', "error: option `fixup' requires a value"],
  ]) {
    const bad = b.run(cmd);
    assert.equal(bad.ok, false, cmd);
    assert.equal(bad.lines[0], says);
  }
});

test('rebase (ítem 276): lo que quedó a medias no cruza a la otra rama, y -i sobre un ancestro también se detiene', () => {
  const r = new Repo({ now: NOW });
  run(r, 'commit -m m0', 'checkout -b feature', 'commit -m f1', 'checkout -b fix', 'commit -m x1', 'commit -m x2', 'checkout main', 'commit -m m1', 'cherry-pick -n feature', 'reset --hard');
  r.picking = { sha: r.branches.get('feature') }; // git borra CHERRY_PICK_HEAD al cambiar de rama sin cambios a la vista
  assert.ok(r.run('rebase --onto main feature fix').ok);
  assert.equal(r.picking, null);
  assert.equal(r.run('cherry-pick --abort').ok, false);
  const tip = r.headSha;
  assert.match(plain(r.run('rebase -i HEAD~2').lines)[0], /^Stopped at \w+ {2}x1$/);
  assert.ok(r.run('rebase --continue').ok);
  assert.equal(r.headSha, tip, 'sin cambios, los commits son los mismos');
});

test('rebase --onto (ítem 276): lleva a otra base solo lo que la rama tiene y <desde> no', () => {
  // las líneas y las historias son las de git 2.43 para el mismo repo: feature sale de m0, fix de feature y main avanza
  const repo276 = () => {
    const r = new Repo({ now: NOW });
    run(r, 'commit -m m0', 'checkout -b feature', 'commit -m f1', 'commit -m f2', 'checkout -b fix', 'commit -m x1', 'commit -m x2', 'checkout main', 'commit -m m1');
    const see = (b) => r.log(r.branches.get(b)).map((s) => r.commits.get(s).message).join(' ');
    return { r, see };
  };
  const { r, see } = repo276();
  const [main, feature] = [r.branches.get('main'), r.branches.get('feature')];
  assert.deepEqual(plain(r.run('rebase --onto main feature fix').lines), ['Successfully rebased and updated refs/heads/fix.']);
  assert.equal(see('fix'), 'x2 x1 m1 m0');
  assert.equal(r.head.branch, 'fix', 'pasa a la rama que se nombra');
  assert.deepEqual([r.branches.get('main'), r.branches.get('feature')], [main, feature]);
  const moved = r.headSha;
  // otra vez: main ya tiene m1, y lo demás ya está en su sitio, así que son los mismos commits
  assert.deepEqual(plain(r.run('rebase --onto main feature fix').lines), ['Successfully rebased and updated refs/heads/fix.']);
  assert.equal(r.headSha, moved);
  assert.deepEqual(plain(r.run('rebase --onto fix~1 fix~1 fix').lines), ['Current branch fix is up to date.']);
  // sacar un commit del medio de la rama
  assert.ok(r.run('rebase --onto=fix~2 fix~1').ok);
  assert.equal(see('fix'), 'x2 m1 m0');
  for (const [cmd, error] of [
    ['rebase --onto nope main fix', "fatal: Does not point to a valid commit 'nope'"],
    ['rebase --onto main nope fix', "fatal: invalid upstream 'nope'"],
    ['rebase --onto main main nope', "fatal: no such branch/commit 'nope'"],
    ['rebase --onto main main HEAD~1', "error: 'HEAD~1' is not a branch: name the branch to move"],
    ['rebase --onto main', 'fatal: no upstream given (rebase <branch>)'],
    ['rebase --onto main feature fix sobra', 'usage: git rebase [-i] [--onto <newbase>] [<upstream> [<branch>]]'],
    ['rebase --onto', "error: option `onto' requires a value"],
  ]) {
    const was = r.headSha;
    const res = r.run(cmd);
    assert.deepEqual([res.ok, res.lines[0], r.headSha, r.head.branch], [false, error, was, 'fix'], cmd);
  }
  // la rama también se nombra sin --onto, y cuando no tiene nada propio solo avanza
  assert.deepEqual(plain(r.run('rebase main feature').lines), ['Successfully rebased and updated refs/heads/feature.']);
  assert.equal(see('feature'), 'f2 f1 m1 m0');
  assert.ok(r.run('rebase fix main').ok);
  assert.equal(see('main'), 'x2 m1 m0');
  // -i se detiene en el primero de los que se mueven, y --abort deja la rama donde estaba
  const i = repo276();
  const tip = i.r.branches.get('fix');
  assert.match(i.r.run('rebase -i --onto main feature fix').lines[0], /^Stopped at [0-9a-f]{7} {2}x1$/);
  i.r.run('rebase --abort');
  assert.deepEqual([i.r.branches.get('fix'), i.r.head.branch], [tip, 'fix']);
  run(i.r, 'rebase -i --onto main feature fix', 'rebase --continue');
  assert.equal(i.see('fix'), 'x2 x1 m1 m0');
  // con cambios sin guardar no cambia ni de rama
  const d = repo276();
  d.r.run('touch --new a.js');
  d.r.run('add a.js');
  assert.match(d.r.run('rebase --onto main feature fix').lines[0], /cannot rebase/);
  assert.equal(d.r.head.branch, 'main');
});

test('reset: soft/hard mueven la rama; HEAD~n y shas cortos se resuelven', () => {
  const r = start(3, NOW);
  const oops = r.headSha;
  const prev = r.resolve('HEAD~1');
  assert.equal(r.resolve('HEAD^'), prev);
  assert.equal(r.resolve(prev.slice(0, 6)), prev);
  assert.equal(r.resolve('HEAD~9'), null);
  assert.equal(r.run('reset --hard HEAD~9').ok, false);
  assert.match(r.run('reset --hard HEAD~1').lines[0], /^HEAD is now at [0-9a-f]{7} Add login form$/);
  assert.equal(r.headSha, prev);
  assert.ok(r.commits.has(oops), 'el commit descartado sigue en memoria, pero ya no lo alcanza main');
});

test('log --oneline dice dónde está HEAD y las ramas', () => {
  const r = fresh();
  run(r, 'branch feature');
  const lines = r.run('log --oneline').lines;
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^[0-9a-f]{7} \(HEAD -> main, feature, origin\/main\) Add login form$/);
});

test('comandos desconocidos, ayuda y líneas vacías no rompen nada', () => {
  const r = fresh();
  assert.equal(r.run('push2 origin main').ok, false);
  assert.ok(r.run('help').lines.length > 5);
  assert.deepEqual(plain(r.run('   ').lines), []);
  assert.equal(r.run('git').changed, false);
});

test('los shas son deterministas y distintos', () => {
  const a = start(0, NOW);
  const b = start(0, NOW);
  assert.equal(a.headSha, b.headSha);
  assert.equal(new Set(a.commits.keys()).size, 3);
});

test('cada ejercicio parte sin resolver y se resuelve con sus comandos', () => {
  const solutions = [
    ['checkout -b feature', 'commit -m "one"', 'commit -m "two"'],
    ['merge feature'],
    ['checkout feature', 'rebase main'],
    ['reset --hard HEAD~1'],
    ['cherry-pick feature', 'tag v1.0.1'],
    ['revert HEAD~1'],
    ['stash', 'checkout main', 'commit -m "Fix login redirect"', 'checkout feature', 'stash pop'],
    ['merge feature --no-commit', 'merge --abort'],
    ['tag -d v2', 'cherry-pick feature --no-commit', 'cherry-pick --abort'],
    ['restore --staged debug.log', 'clean -n', 'clean -f'],
    ['add login.js', 'commit -m "Fix login"'],
    ['clean -nd', 'clean -fd -e nuevo.js'],
    ['stash list', 'stash show', 'stash show stash@{1}', 'stash pop stash@{1}'],
    ['fetch', 'merge origin/main', 'push'],
    ['pull', 'fetch --prune', 'branch -d feature', 'push origin --delete experiment'],
    ['merge feature', 'status', 'add login.js', 'commit'],
    ['bisect start', 'bisect bad', 'bisect good HEAD~10', 'bisect good', 'bisect bad', 'bisect bad', 'bisect reset'],
    ['merge --squash feature', 'status', 'commit -m "Add profile page"'],
    ['log --oneline main..fix', 'rebase --onto main feature fix', 'log --oneline main..fix'],
    ['add .', 'commit --fixup HEAD~1', 'log --oneline main..feature', 'rebase -i --autosquash main'],
    ['worktree add ../fix main', 'cd ../fix', 'commit -m "Fix login redirect"', 'cd ../app', 'worktree remove ../fix'],
    ['rebase main', 'status', 'add login.js', 'rebase --continue'],
    ['describe', 'describe HEAD~1', 'describe HEAD~2', 'branch fix HEAD~2'],
    ['echo ".env" >> .gitignore', 'echo "node_modules/" >> .gitignore', 'status', 'git rm --cached .env', 'add .gitignore', 'commit -m "Ignore the settings"'],
  ];
  assert.equal(solutions.length, EXERCISES.length);
  EXERCISES.forEach((ex, i) => {
    const r = start(i, NOW);
    assert.equal(ex.done(r), false, `${ex.id} no parte resuelto`);
    for (const c of solutions[i]) assert.ok(r.run(c).ok, c);
    assert.equal(ex.done(r), true, `${ex.id} queda resuelto`);
  });
});

/** Un repo en línea de n commits, c0 a c(n-1), con el que rompió las pruebas en `bug`. */
function broken(n, bug) {
  const r = new Repo({ now: NOW });
  const shas = [];
  for (let i = 0; i < n; i++) {
    r.commit(`c${i}`);
    shas.push(r.headSha);
  }
  r.bug = shas[bug];
  return { r, shas };
}

test('log --graph dibuja la historia como git, también con cruces y con una fusión de más de dos padres', () => {
  // cada dibujo es la salida de git 2.43 (log --graph --all) para esa historia; el mensaje de cada commit es su número
  const cases = [
    {
      parents: [[], [0], [0], [], [], [2, 4], [4, 0], [6], [7], [7, 6], [8], [10], [11, 8], [10], [12], [12]],
      tips: [1, 3, 4, 5, 9, 13, 14, 15],
      git: [
        '* c15',
        '| * c14',
        '|/',
        '*   c12',
        '|\\',
        '* | c11',
        '| | * c13',
        '| |/',
        '|/|',
        '* | c10',
        '|/',
        '* c8',
        '| * c9',
        '|/|',
        '* | c7',
        '|/',
        '*   c6',
        '|\\',
        '| | *   c5',
        '| | |\\',
        '| |_|/',
        '|/| |',
        '* | | c4',
        ' / /',
        '| * c2',
        '|/',
        '| * c3',
        '| * c1',
        '|/',
        '* c0',
      ],
    },
    {
      parents: [[], [0], [0], [0], [0, 1], [0, 1], [4], [5, 1, 0], [5], [7, 0], [5], [8, 5, 1, 6], [7], [7], [13, 5, 12], [9]],
      tips: [2, 3, 7, 10, 11, 14, 15],
      git: [
        '* c15',
        '*   c9',
        '|\\',
        '| | *-.   c14',
        '| | |\\ \\',
        '| | | | * c12',
        '| |_|_|/',
        '|/| | |',
        '| | * | c13',
        '| |/ /',
        '|/| |',
        '| | |',
        '|  \\ \\',
        '*-. | | c7',
        '|\\ \\| |',
        '| |_|/',
        '|/| |',
        '| | | *---.   c11',
        '| | | |\\ \\ \\',
        '| |_|_|/ / /',
        '|/| | | / /',
        '| | |_|/ /',
        '| |/| | |',
        '| | | | * c6',
        '| | | | * c4',
        '| | | |/|',
        '| | |/|/',
        '| | |/|',
        '| |/| |',
        '| | | * c8',
        '| |_|/',
        '|/| |',
        '| | | * c10',
        '| |_|/',
        '|/| |',
        '* | | c5',
        '|\\| |',
        '| |/',
        '|/|',
        '| * c1',
        '|/',
        '| * c3',
        '|/',
        '| * c2',
        '|/',
        '* c0',
      ],
    },
  ];
  for (const { parents, tips, git } of cases) {
    const r = new Repo({ now: NOW });
    const shas = [];
    parents.forEach((ps, i) => shas.push(r.make('c' + i, ps.map((p) => shas[p]))));
    for (const i of tips) r.branches.set(i === tips[tips.length - 1] ? 'main' : 'b' + i, shas[i]);
    assert.deepEqual(plain(r.run('log --graph --oneline --all').lines.map((l) => l.replace(/[0-9a-f]{7}( \([^)]*\))? /, ''))), git);
  }
  // en el formato largo, las rayas siguen al lado del texto y entre commits
  const r = start(15, NOW);
  run(r, 'merge feature', 'add login.js', 'commit');
  const long = r.run('log --graph').lines;
  assert.match(long[0], /^\*   commit [0-9a-f]{40} \(HEAD -> main\)$/);
  assert.match(long[1], /^\|\\  Merge: [0-9a-f]{7} [0-9a-f]{7}$/);
  assert.match(long[2], /^\| \| Author: /);
  assert.equal(long[long.length - 1].startsWith('      '), true);
  // la línea vacía después de una fusión de tres padres ya le hace sitio a la que sigue, como en git 2.43
  const oct = new Repo({ now: NOW });
  const c = [];
  for (const ps of [[], [0], [1], [2, 1, 0], [2, 3, 1]]) c.push(oct.make('c' + c.length, ps.map((k) => c[k])));
  oct.branches.set('main', c[4]);
  const cut = (l) => l.replace(/ (commit|Author:|Merge:) .*/, ' $1');
  assert.deepEqual(plain(oct.run('log --graph').lines.map(cut)).slice(0, 16), [
    '*-.   commit',
    '|\\ \\  Merge:',
    '| | | Author:',
    '| | |',
    '| | |     c4',
    '| |  |',
    '| * |   commit',
    '|/|\\ \\  Merge:',
    '| | |/  Author:',
    '| |/|',
    '| | |       c3',
    '| | |',
    '* | | commit',
    '|/ /  Author:',
    '| |',
    '| |       c2',
  ]);
  // un repo real trae el mensaje entero: --oneline solo muestra el asunto, y el largo lleva las rayas en cada línea
  const real = new Repo({ now: NOW });
  const base = real.make('uno', []);
  const other = real.make('tres', [base]);
  real.branches.set('b', other);
  real.branches.set('main', real.make('dos\nsigue\n\nmás\n', [base]));
  assert.deepEqual(plain(real.run('log --graph --oneline --all').lines.map((l) => l.replace(/[0-9a-f]{7}( \([^)]*\))? /, ''))), ['* dos sigue', '| * tres', '|/', '* uno']);
  assert.deepEqual(plain(real.run('log --graph').lines).slice(3, 8), ['|     dos', '|     sigue', '|', '|     más', '|']);
  assert.equal(new Repo({ now: NOW }).run('log --graph').ok, false);
});

test('status -s: dos letras por archivo como git, por nombre y lo sin seguir al final; con -b, la rama y cuánto se separó', () => {
  const r = start(13, NOW);
  const out = (c) => plain(r.run(c).lines);
  assert.deepEqual(out('status -s'), []);
  assert.deepEqual(out('status -sb'), ['## main...origin/main [ahead 1]']);
  run(r, 'touch a.txt b.txt c.txt d.txt e.txt', 'add .', 'commit -m i', 'touch a.txt b.txt', 'add b.txt', 'touch b.txt', 'rm c.txt', 'git rm d.txt', 'git mv e.txt f.txt', 'touch --new nuevo aaa docs/k docs/j', 'add nuevo', 'touch nuevo');
  const files = [' M a.txt', 'MM b.txt', ' D c.txt', 'D  d.txt', 'R  e.txt -> f.txt', 'AM nuevo', '?? aaa', '?? docs/'];
  const before = Repo.print(r);
  for (const c of ['status -s', 'status --short', 'status --porcelain']) assert.deepEqual(out(c), files, c);
  assert.equal(Repo.print(r), before, 'solo lee');
  run(r, 'fetch');
  assert.deepEqual(out('status -s -b'), ['## main...origin/main [ahead 2, behind 1]', ...files]);
  assert.match(out('status -b')[0], /^On branch main$/);
  run(r, 'checkout --detach');
  assert.equal(out('status -sb')[0], '## HEAD (no branch)');
  assert.deepEqual(plain(new Repo({ now: NOW }).run('status -sb').lines), ['## No commits yet on main']);
  // un renombrado va por su nombre nuevo; con rutas, solo lo de esas
  const moved = new Repo({ now: NOW });
  run(moved, 'touch a b z', 'add .', 'commit -m i', 'git mv a y', 'touch b z', 'add b z', 'touch --new d/k');
  assert.deepEqual(plain(moved.run('status -s').lines), ['M  b', 'R  a -> y', 'M  z', '?? d/']);
  assert.deepEqual(plain(moved.run('status -s b d').lines), ['M  b', '?? d/']);
  assert.deepEqual(plain(moved.run('status -s nada').lines), []);
  const clash = start(15, NOW);
  run(clash, 'merge feature');
  assert.deepEqual(plain(clash.run('status -s').lines), ['UU login.js', 'M  profile.js']);
  assert.equal(r.run('status -z').ok, false);
});

test('bisect a medias: volver a empezar, la rama de partida protegida, marcar otro commit y lo que no se puede empezar', () => {
  const r = new Repo({ now: NOW });
  const git = (l) => r.run(l);
  for (let i = 0; i < 8; i++) git(`commit -m c${i}`);
  const main = r.headSha;
  const at = () => r.commits.get(r.headSha).message;
  // empezar otra vez vuelve primero a main: HEAD~n se lee desde ahí
  git('bisect start HEAD HEAD~7');
  assert.notEqual(r.headSha, main);
  const again = git('bisect start').lines;
  assert.match(again[0], /^Previous HEAD position was /);
  assert.deepEqual(plain(again.slice(1)), ["Switched to branch 'main'", 'status: waiting for both good and bad commits']);
  assert.equal(r.head.branch, 'main');
  assert.deepEqual(plain(git('bisect reset').lines), ["Already on 'main'"]);
  // uno al revés no empieza, y el de antes se terminó
  git('bisect start HEAD HEAD~7');
  assert.match(git('bisect start HEAD~3 HEAD').lines.join('\n'), /Some good revs are not ancestors of the bad rev/);
  assert.equal(r.bisecting, null);
  git('checkout main');
  // la rama de partida no se borra, ni se renombra, ni se mueve
  git('bisect start HEAD HEAD~7');
  for (const [c, m] of [['branch -D main', /cannot delete branch 'main'/], ['branch -m main otra', /refs\/heads\/main is being bisected/], ['branch -f main HEAD~1', /cannot force update the branch 'main'/]]) {
    const res = git(c);
    assert.equal(res.ok, false, c);
    assert.match(res.lines.join('\n'), m, c);
  }
  // marcar un commit que no es el propuesto vuelve a mirar los buenos: sin una lista de saltados vacía
  git('bisect bad');
  assert.match(git('bisect good main').lines.join('\n'), /^Some good revs are not ancestors/);
  assert.equal(git('bisect reset a b').lines[0], "error: 'git bisect reset' requires either no argument or a commit");
  git('bisect reset');
  // dónde se separan dos ramas: si se salta, avisa; si falla, el arreglo está en la buena
  git('checkout -b f HEAD~4');
  git('commit -m f1');
  git('checkout main');
  assert.equal(git('bisect start main f').lines[0], 'Bisecting: a merge base must be tested');
  assert.equal(at(), 'c3');
  assert.match(git('bisect skip').lines[0], /^warning: the merge base between .* must be skipped\.$/);
  git('bisect start main f');
  assert.match(git('bisect bad').lines[0], /^The merge base .* is bad\.$/);
  git('bisect reset');
  // con una fusión a medias no empieza, y sin commits tampoco
  git('merge --no-commit f');
  assert.equal(git('bisect start').lines[0], 'fatal: cannot switch branch while merging');
  assert.equal(new Repo({ now: NOW }).run('bisect start').ok, false);
});

test('bisect elige la mitad sin recorrer la historia por cada commit', () => {
  const r = new Repo({ now: NOW });
  const shas = [];
  for (let i = 0; i < 6000; i++) shas.push(r.make('c' + i, i ? [shas[i - 1]] : []));
  r.branches.set('main', shas[5999]);
  let walks = 0;
  const ancestors = r.ancestors;
  r.ancestors = function (...a) {
    walks++;
    return ancestors.apply(this, a);
  };
  assert.match(r.run(`bisect start ${shas[5999]} ${shas[0]}`).lines[0], /^Bisecting: 2999 revisions left to test after this \(roughly 12 steps\)$/);
  assert.ok(walks < 20, `recorrió la historia ${walks} veces`);
});

test('typed: git delante, salvo en lo que no es de git', () => {
  const { typed } = ctx.window.GB.gitsim;
  for (const [a, b] of [['commit -m x', 'git commit -m x'], ['git  status', 'git  status'], ['npm test', 'npm test'], ['rm a', 'rm a'], ['git rm a', 'git rm a'], ['touch a', 'touch a'], ['undo', 'undo'], ['constructor', 'git constructor']]) assert.equal(typed(a), b);
});

test('bisect: va a la mitad, cuenta lo que falta y dice el primer commit malo, como git', () => {
  // las líneas son las de git 2.43 con 11 commits en línea y el malo en c4
  const { r, shas } = broken(11, 4);
  const git = (c) => r.run(`git ${c}`);
  const short = (x) => x.lines.map((l) => l.replace(/[0-9a-f]{40}/g, (s) => `#${shas.indexOf(s)}`));
  assert.deepEqual(plain(short(git('bisect start'))), ['status: waiting for both good and bad commits']);
  assert.deepEqual(plain(short(git('bisect bad'))), ['status: waiting for good commit(s), bad commit known']);
  assert.equal(r.head.branch, 'main', 'sin los dos extremos no se mueve');
  assert.deepEqual(plain(short(git('bisect good HEAD~10'))), ['Bisecting: 4 revisions left to test after this (roughly 2 steps)', '[#5] c5']);
  assert.equal(r.headSha, shas[5]);
  assert.match(git('status').lines.join('\n'), /HEAD detached at .*\nYou are currently bisecting, started from branch 'main'\./);
  assert.equal(r.run('npm test').ok, false);
  assert.deepEqual(plain(short(git('bisect bad'))), ['Bisecting: 2 revisions left to test after this (roughly 1 step)', '[#2] c2']);
  assert.equal(r.run('npm test').ok, true);
  assert.deepEqual(plain(short(git('bisect good'))), ['Bisecting: 0 revisions left to test after this (roughly 1 step)', '[#4] c4']);
  git('bisect bad');
  const found = short(git('bisect good'));
  assert.equal(found[0], '#4 is the first bad commit');
  assert.ok(found.some((l) => l.trim() === 'c4'), 'y muestra el commit');
  assert.equal(r.headSha, shas[3], 'HEAD queda en el último que se probó');
  const log = short(git('bisect log'));
  assert.deepEqual(plain(log.slice(0, 5)), ['git bisect start', '# status: waiting for both good and bad commits', '# bad: [#10] c10', 'git bisect bad #10', '# status: waiting for good commit(s), bad commit known']);
  assert.equal(log[log.length - 1], '# first bad commit: [#4] c4');
  assert.deepEqual(plain(git('bisect reset').lines), [`Previous HEAD position was ${shas[3].slice(0, 7)} c3`, "Switched to branch 'main'"]);
  assert.equal(r.head.branch, 'main');
  assert.deepEqual(plain(git('bisect reset').lines), ['We are not bisecting.']);
});

test('bisect: encuentra el malo esté donde esté, también con fusiones y en los pasos que promete', () => {
  for (let bug = 1; bug < 23; bug++) {
    const { r } = broken(23, bug);
    let x = r.run('bisect start main main~22');
    let n = 0;
    while (r.bisected == null && n++ < 10) x = r.run(r.run('npm test').ok ? 'bisect good' : 'bisect bad');
    assert.equal(r.bisected, r.bug, `c${bug}: ${x.lines[0]}`);
    assert.ok(n <= 5, `${n} pasos para 22 sospechosos`);
  }
  const r = start(EXERCISES.findIndex((e) => e.id === 'merge'), NOW);
  r.bug = r.branches.get('feature');
  r.run('merge feature');
  r.run('bisect start HEAD HEAD~2');
  for (let n = 0; r.bisected == null && n < 8; n++) r.run(r.run('npm test').ok ? 'bisect good' : 'bisect bad');
  assert.equal(r.bisected, r.bug, 'el malo venía de la rama fusionada');
});

test('bisect: saltar un commit, un bueno en otra rama y lo que git niega', () => {
  const { r, shas } = broken(6, 2);
  const line = (c) => r.run(c).lines[0];
  assert.equal(line('bisect good'), 'You need to start by "git bisect start"');
  assert.equal(line('bisect log'), 'error: We are not bisecting.');
  assert.match(line('bisect'), /^fatal: need a command/);
  assert.match(line('bisect zzz'), /^error: unknown command: 'git bisect zzz'/);
  assert.match(line('bisect run npm test'), /^error: unknown command/);
  assert.equal(line('bisect start nada'), "fatal: 'nada' does not appear to be a valid revision");
  assert.equal(line('bisect start HEAD~3 HEAD'), 'Some good revs are not ancestors of the bad rev.');
  assert.equal(r.bisecting, null, 'un start al revés no empieza');
  r.run('bisect start HEAD HEAD~3');
  assert.equal(line('bisect good nada'), 'error: Bad rev input: nada');
  r.run('bisect skip');
  assert.equal(r.headSha, shas[3]);
  const only = r.run('bisect skip');
  assert.equal(only.ok, false);
  assert.equal(only.lines[0], "There are only 'skip'ped commits left to test.");
  assert.equal(only.lines.length, 6, 'los dos saltados y el malo');
  r.run('bisect reset');
  r.run('touch a.txt');
  assert.match(line('bisect start HEAD HEAD~4'), /^error: Your local changes/, 'como checkout, no pisa lo cambiado');
  assert.equal(r.bisecting, null);

  // un bueno en otra rama: antes se prueba dónde se separaron; si ya fallaba ahí, el arreglo está en la otra
  const d = start(EXERCISES.findIndex((e) => e.id === 'merge'), NOW);
  assert.equal(d.run('bisect start main feature').lines[0], 'Bisecting: a merge base must be tested');
  assert.match(d.run('bisect bad').lines[0], /^The merge base [0-9a-f]{40} is bad\.$/);
  const e = start(EXERCISES.findIndex((x) => x.id === 'merge'), NOW);
  e.run('bisect start main feature');
  assert.equal(e.run('bisect good').lines[0], `${e.branches.get('main')} is the first bad commit`);
});

test('bisect: undo lo deshace paso a paso, y npm solo sabe test', () => {
  const { r, shas } = broken(8, 3);
  r.run('bisect start HEAD HEAD~7');
  const at = r.headSha;
  r.run('bisect bad');
  assert.notEqual(r.headSha, at);
  r.run('undo');
  assert.equal(r.headSha, at);
  assert.equal(r.bisecting.bad, shas[7]);
  assert.match(r.run('npm install').lines[0], /only 'npm test'/);
  assert.equal(r.run('git npm test').ok, false);
  assert.match(r.run('reflog').lines[0], /checkout: moving from main to /);
});

test('un ejercicio no se da por resuelto con el atajo equivocado', () => {
  // rebase: fusionar no lo resuelve (deja un commit de fusión)
  const r = start(2, NOW);
  r.run('merge feature');
  assert.equal(EXERCISES[2].done(r), false);
  // merge: rebasar y avanzar rápido no es un commit de fusión
  const m = start(1, NOW);
  run(m, 'checkout feature', 'rebase main', 'checkout main', 'merge feature');
  assert.equal(EXERCISES[1].done(m), false);
  // reset: un commit nuevo encima no quita el «Oops»
  const z = start(3, NOW);
  z.run('commit -m "Undo"');
  assert.equal(EXERCISES[3].done(z), false);
  // clean con carpetas: sin -d la carpeta build queda, y -fd a secas se lleva también nuevo.js
  const c = start(11, NOW);
  c.run('clean -f');
  assert.equal(EXERCISES[11].done(c), false, 'sin -d, build/ sigue ahí');
  const all = start(11, NOW);
  all.run('clean -fd');
  assert.equal(EXERCISES[11].done(all), false, 'clean -fd borra también nuevo.js');
  // push: forzar pisa el arreglo de Ana, y reset --hard origin/main tira el commit propio
  const push = EXERCISES.findIndex((e) => e.id === 'push');
  const f = start(push, NOW);
  assert.ok(f.run('push -f').ok);
  assert.equal(EXERCISES[push].done(f), false, 'push -f pisa lo de Ana');
  const h = start(push, NOW);
  run(h, 'fetch', 'reset --hard origin/main', 'push');
  assert.equal(EXERCISES[push].done(h), false, 'reset --hard origin/main tira el commit propio');
  const b = start(push, NOW);
  run(b, 'fetch', 'rebase origin/main', 'push');
  assert.equal(EXERCISES[push].done(b), true, 'rebase en vez de merge también vale');
  // limpiar: sin --prune origin/feature sigue, y borrar experiment solo aquí no la borra del remoto
  const tidy = EXERCISES.findIndex((e) => e.id === 'prune');
  const t = start(tidy, NOW);
  run(t, 'pull', 'fetch', 'branch -d feature', 'push origin --delete experiment');
  assert.equal(EXERCISES[tidy].done(t), false, 'sin --prune queda origin/feature');
  const l = start(tidy, NOW);
  run(l, 'pull', 'fetch --prune', 'branch -d feature', 'branch -D experiment');
  assert.equal(EXERCISES[tidy].done(l), false, 'experiment sigue en el remoto');
  const k = start(tidy, NOW);
  run(k, 'fetch --prune', 'branch -d feature', 'push origin --delete experiment');
  assert.equal(EXERCISES[tidy].done(k), false, 'sin pull main sigue atrás');
  assert.equal(k.run('branch -d feature').ok, false);
});

test('el remoto: push sube la rama, fetch trae lo ajeno y status dice el adelanto y el atraso', () => {
  const r = fresh();
  const tip = r.headSha;
  assert.deepEqual(plain(r.run('status').lines), ['On branch main', "Your branch is up to date with 'origin/main'.", 'nothing to commit, working tree clean']);
  assert.equal(r.resolve('origin/main'), tip);
  assert.equal(r.resolve('remotes/origin/main~1'), r.commits.get(tip).parents[0]);
  assert.deepEqual(plain(r.run('branch -r').lines), ['  origin/main']);
  assert.deepEqual(plain(r.run('branch -a').lines), ['* main', '  remotes/origin/main']);
  assert.deepEqual(plain(r.run('push').lines), ['Everything up-to-date']);
  // dos commits propios: adelanto, y push los sube moviendo origin/main
  run(r, 'commit -m uno', 'commit -m dos');
  assert.equal(r.run('status').lines[1], "Your branch is ahead of 'origin/main' by 2 commits.");
  const pushed = r.run('push');
  assert.ok(pushed.ok && pushed.changed);
  assert.deepEqual(plain(pushed.lines), ['To origin', `   ${tip.slice(0, 7)}..${r.headSha.slice(0, 7)}  main -> main`]);
  assert.equal(r.remote.branches.get('main'), r.headSha);
  assert.equal(r.tracking.get('main'), r.headSha);
  assert.match(r.run('log --oneline').lines[0], /\(HEAD -> main, origin\/main\)/);
  // otra persona sube un commit: hasta el fetch no se sabe; push se rechaza («fetch first»)
  const local = r.headSha;
  const theirs = r.remoteCommit('main', 'Fix typo', { name: 'Ana', login: 'ana', avatar: null });
  assert.equal(r.run('status').lines[1], "Your branch is up to date with 'origin/main'.", 'sin fetch no se sabe');
  assert.equal(r.resolve('origin/main'), local);
  r.run('commit -m tres');
  const rejected = r.run('push');
  assert.equal(rejected.ok, false);
  assert.match(rejected.lines.join('\n'), /! \[rejected\]\s+main -> main \(fetch first\)[\s\S]*failed to push some refs to 'origin'/);
  assert.equal(r.remote.branches.get('main'), theirs, 'el rechazo no toca el remoto');
  // fetch: origin/main avanza, main no; status dice que divergieron
  const head = r.headSha;
  const fetched = r.run('fetch');
  assert.ok(fetched.ok && fetched.changed);
  assert.deepEqual(plain(fetched.lines), ['From origin', `   ${local.slice(0, 7)}..${theirs.slice(0, 7)}  main -> origin/main`]);
  assert.equal(r.headSha, head, 'fetch no mueve la rama');
  assert.equal(r.resolve('origin/main'), theirs);
  assert.deepEqual(plain(r.run('status').lines.slice(1, 3)), ["Your branch and 'origin/main' have diverged,", 'and have 1 and 1 different commits each, respectively.']);
  assert.deepEqual(plain(r.run('fetch').lines), [], 'un segundo fetch no trae nada');
  // log origin/main muestra lo traído; --all, las dos puntas; un ref que no existe se niega
  assert.match(r.run('log --oneline origin/main').lines[0], /^[0-9a-f]{7} \(origin\/main\) Fix typo$/);
  assert.equal(r.run('log --oneline origin/main').lines.some((l) => l.includes('tres')), false);
  const all = r.run('log --oneline --all').lines.join('\n');
  assert.ok(all.includes('Fix typo') && all.includes('tres'));
  assert.match(r.run('log nope').lines[0], /unknown revision/);
  // conocido pero sin integrar: «non-fast-forward»
  assert.match(r.run('push').lines.join('\n'), /\(non-fast-forward\)[\s\S]*merge origin\/main/);
  // merge origin/main con su mensaje de git, y push sube los dos
  assert.ok(r.run('merge origin/main').ok);
  assert.equal(r.commits.get(r.headSha).message, "Merge remote-tracking branch 'origin/main'");
  assert.equal(r.run('status').lines[1], "Your branch is ahead of 'origin/main' by 2 commits.");
  assert.ok(r.run('push').ok);
  assert.equal(r.remote.branches.get('main'), r.headSha);
  // atraso: reset atrás, y status lo dice; merge origin/main avanza rápido
  r.run('reset --hard HEAD~1');
  assert.match(r.run('status').lines[1], /^Your branch is behind 'origin\/main' by 2 commits, and can be fast-forwarded\.$/);
  assert.deepEqual(plain(r.run('merge origin/main').lines.slice(1)), ['Fast-forward']);
});

test('log -n y los rangos dan lo mismo que git', () => {
  // main y feature se separan, y feature trae main una vez: la salida de git 2.43 para esa historia
  const r = fresh();
  run(r, 'checkout -b feature', 'commit -m f1', 'commit -m f2', 'checkout main', 'commit -m m1', 'checkout feature', 'merge main -m junta', 'commit -m f3', 'checkout main', 'commit -m m2');
  const log = (args) => plain(r.run(`log --oneline ${args}`).lines.map((l) => l.replace(/[0-9a-f]{7}( \([^)]*\))? /, '')));
  assert.deepEqual(log('main..feature'), ['f3', 'junta', 'f2', 'f1']);
  assert.deepEqual(log('..feature'), log('main..feature'), 'sin un lado, es HEAD');
  assert.deepEqual(log('feature ^main'), log('main..feature'));
  assert.deepEqual(log('^main'), [], 'solo lo que se quita: nada, no la historia de HEAD');
  assert.deepEqual(log('feature..'), ['m2']);
  assert.deepEqual(log('main...feature'), ['m2', 'f3', 'junta', 'f2', 'f1']);
  assert.deepEqual(log('--graph main..feature'), ['* f3', '* junta', '* f2', '* f1'], 'la raya que va a main no se dibuja');
  for (const n of ['-2', '-n 2', '-n2', '--max-count=2', '--max-count 2', '-5 -2']) assert.deepEqual(log(`${n} main..feature`), ['f3', 'junta'], n);
  assert.deepEqual(log('-0'), []);
  assert.deepEqual(log('-n -1'), log(''), 'un número negativo no pone tope');
  assert.deepEqual(log('--graph -2 feature'), ['* f3', '*   junta', '|\\'], 'el tope sí deja las rayas de lo que sigue');
  for (const [cmd, error] of [
    ['log -n abc', "fatal: 'abc': not an integer"],
    ['log -3x', "fatal: '3x': not a non-negative integer"],
    ['log nope..main', /^fatal: ambiguous argument 'nope\.\.main': unknown revision/],
    ['log ^nope', "fatal: bad revision '^nope'"],
    ['log ..', /unknown revision/],
  ]) {
    const res = r.run(cmd);
    assert.equal(res.ok, false, cmd);
    if (typeof error === 'string') assert.equal(res.lines[0], error);
    else assert.match(res.lines[0], error);
  }
});

test('push de una rama nueva: pide -u, la sigue después y fetch, checkout y switch la conocen', () => {
  const r = fresh();
  run(r, 'checkout -b feature', 'commit -m uno');
  const no = r.run('push');
  assert.equal(no.ok, false);
  assert.match(no.lines.join('\n'), /has no upstream branch[\s\S]*push --set-upstream origin feature/);
  const res = r.run('push -u origin feature');
  assert.deepEqual(plain(res.lines), ['To origin', ' * [new branch]      feature -> feature', "branch 'feature' set up to track 'origin/feature'."]);
  assert.equal(r.upstream.get('feature'), 'feature');
  assert.equal(r.run('status').lines[1], "Your branch is up to date with 'origin/feature'.");
  r.run('commit -m dos');
  assert.ok(r.run('push').ok, 'con -u ya sabe a dónde');
  // push origin <rama> sin -u sube sin recordar
  run(r, 'checkout main', 'branch otra');
  assert.ok(r.run('push origin otra').ok);
  assert.equal(r.upstream.has('otra'), false);
  assert.equal(r.remote.branches.get('otra'), r.branches.get('otra'));
  // una rama que solo está en el remoto: checkout la crea siguiéndola; switch también; switch origin/x no
  r.remoteCommit('docs', 'Add docs');
  assert.deepEqual(plain(r.run('fetch').lines), ['From origin', ' * [new branch]      docs -> origin/docs']);
  assert.deepEqual(plain(r.run('checkout docs').lines), ["branch 'docs' set up to track 'origin/docs'.", "Switched to a new branch 'docs'"]);
  assert.equal(r.branches.get('docs'), r.tracking.get('docs'));
  assert.equal(r.run('status').lines[1], "Your branch is up to date with 'origin/docs'.");
  r.run('checkout main');
  r.run('branch -D docs');
  assert.ok(r.run('switch docs').ok);
  assert.equal(r.run('switch origin/docs').ok, false);
  // branch -m lleva la rama de seguimiento con ella; push sin destino se niega si no se llaman igual; -d la olvida
  r.run('branch -m docs manual');
  assert.equal(r.upstream.get('manual'), 'docs');
  assert.equal(r.run('status').lines[1], "Your branch is up to date with 'origin/docs'.");
  r.run('commit -m nota');
  const other = r.run('push');
  assert.equal(other.ok, false);
  assert.match(other.lines.join('\n'), /does not match[\s\S]*git push origin manual/);
  assert.equal(r.remote.branches.has('manual'), false);
  run(r, 'checkout main', 'branch -D manual');
  assert.equal(r.upstream.has('manual'), false);
});

test('push y fetch se niegan como git: sin remoto, otro remoto, desprendido, refspecs, opciones y ramas que no existen', () => {
  const r = fresh();
  const state = () => JSON.stringify([[...r.remote.branches], [...r.tracking], [...r.branches]]);
  const before = state();
  const no = (line, re) => {
    const res = r.run(line);
    assert.equal(res.ok, false, line);
    assert.match(res.lines.join('\n'), re, line);
  };
  no('push upstream main', /'upstream' does not appear to be a git repository/);
  no('fetch upstream', /'upstream' does not appear to be a git repository/);
  no('push origin nope', /src refspec nope does not match any/);
  no('push origin main:other', /without refspecs/);
  no('push --mirror origin main', /unknown option 'mirror'/);
  no('fetch --unshallow', /unknown option 'unshallow'/);
  no('push origin main extra', /one branch at a time/);
  r.run('checkout HEAD~1');
  no('push', /not currently on a branch/);
  assert.equal(state(), before, 'nada cambió');
  // un repo sin remoto (vacío, o el ensayo de un repo real)
  const e = new Repo({ now: NOW });
  e.run('commit -m uno');
  assert.match(e.run('push').lines[0], /No configured push destination/);
  assert.match(e.run('fetch').lines[0], /No remote repository specified/);
  assert.equal(e.resolve('origin/main'), null);
  assert.deepEqual(plain(e.run('status').lines), ['On branch main', 'nothing to commit, working tree clean']);
  // un ejercicio propio puede pedir que la rama esté subida
  const spec = cleanExercise({ title: 'Sube', goal: 'Sube feature.', setup: ['checkout -b feature', 'commit -m uno'], checks: ['pushed:feature'], solution: ['push -u origin feature'] });
  assert.equal(spec.error, undefined);
  const ex = customExercise(spec);
  const c = startCustom(ex, NOW);
  assert.equal(ex.done(c), false);
  c.run('push -u origin feature');
  assert.equal(ex.done(c), true);
});

test('pull: avanza rápido, fusiona con --no-rebase, rebasa con --rebase y, si divergieron, pide cómo', () => {
  const r = fresh();
  const tip = r.headSha;
  assert.deepEqual(plain(r.run('pull').lines), ['Already up to date.']);
  // avanza rápido: trae lo de Ana y mueve main, con la tabla de fetch delante
  const ana = r.remoteCommit('main', 'Fix typo', { name: 'Ana', login: 'ana', avatar: null });
  const ff = r.run('pull');
  assert.ok(ff.ok && ff.changed);
  assert.deepEqual(plain(ff.lines), ['From origin', `   ${tip.slice(0, 7)}..${ana.slice(0, 7)}  main -> origin/main`, `Updating ${tip.slice(0, 7)}..${ana.slice(0, 7)}`, 'Fast-forward']);
  assert.equal(r.headSha, ana);
  assert.equal(r.run('status').lines[1], "Your branch is up to date with 'origin/main'.");
  // divergieron: sin decir cómo, git se niega, pero el fetch ya quedó hecho
  const ana2 = r.remoteCommit('main', 'Fix typo again');
  r.run('commit -m propio');
  const mine = r.headSha;
  const ask = r.run('pull');
  assert.equal(ask.ok, false);
  assert.ok(ask.changed, 'el fetch del pull cambió origin/main');
  assert.match(ask.lines.join('\n'), /divergent branches[\s\S]*pull --no-rebase[\s\S]*pull --rebase[\s\S]*fatal: Need to specify how to reconcile divergent branches\./);
  assert.equal(r.headSha, mine, 'main no se movió');
  assert.equal(r.tracking.get('main'), ana2);
  assert.match(r.run('pull --ff-only').lines.join('\n'), /Not possible to fast-forward/);
  // --no-rebase: un commit de fusión con el mensaje de git pull
  const m = r.run('pull --no-rebase');
  assert.ok(m.ok, m.lines.join('\n'));
  const merge = r.commits.get(r.headSha);
  assert.equal(merge.message, "Merge branch 'main' of origin");
  assert.deepEqual(plain(merge.parents), [mine, ana2]);
  // --rebase: el commit propio encima de lo de Ana, sin fusión
  const b = fresh();
  const theirs = b.remoteCommit('main', 'Fix typo');
  b.run('commit -m propio');
  const rb = b.run('pull --rebase');
  assert.ok(rb.ok, rb.lines.join('\n'));
  assert.equal(rb.lines.at(-1), 'Successfully rebased and updated refs/heads/main.');
  assert.deepEqual(plain(b.commits.get(b.headSha).parents), [theirs]);
  assert.equal(b.commits.get(b.headSha).message, 'propio');
  assert.equal(b.run('status').lines[1], "Your branch is ahead of 'origin/main' by 1 commit.");
  // pull origin <rama> trae otra rama a la actual; sin rama que seguir pide cuál
  b.remoteCommit('docs', 'Add docs');
  run(b, 'checkout -b solo');
  const none = b.run('pull');
  assert.equal(none.ok, false);
  assert.match(none.lines.join('\n'), /There is no tracking information for the current branch[\s\S]*git pull origin <branch>/);
  const docs = b.run('pull --no-rebase origin docs');
  assert.ok(docs.ok, docs.lines.join('\n'));
  assert.equal(b.commits.get(b.headSha).message, "Merge branch 'docs' of origin");
  assert.match(b.run('pull origin nope').lines.join('\n'), /couldn't find remote ref nope/);
  // desprendido, cambios sin commit y sin remoto: como git
  const d = fresh();
  d.remoteCommit('main', 'Fix typo');
  d.run('checkout HEAD~1');
  assert.match(d.run('pull').lines.join('\n'), /You are not currently on a branch/);
  const w = fresh();
  w.remoteCommit('main', 'Fix typo');
  w.run('touch README.md');
  assert.match(w.run('pull').lines.join('\n'), /Your local changes to the following files would be overwritten by merge/);
  const e = new Repo({ now: NOW });
  e.run('commit -m uno');
  assert.match(e.run('pull').lines[0], /No remote repository specified/);
  assert.match(fresh().run('pull --squash').lines[0], /unknown option 'squash'/);
  // pull --rebase con cambios sin commit se niega antes de traer nada, como git
  const dr = fresh();
  dr.remoteCommit('main', 'Fix typo');
  dr.run('touch README.md');
  const known = dr.tracking.get('main');
  const dirty = dr.run('pull --rebase');
  assert.equal(dirty.ok, false);
  assert.equal(dirty.changed, false);
  assert.match(dirty.lines[0], /^error: cannot pull with rebase: You have unstaged changes\.$/);
  assert.equal(dr.tracking.get('main'), known, 'no trajo nada');
  // entre --rebase y --no-rebase gana la última, como en git
  const last = fresh();
  last.remoteCommit('main', 'Fix typo');
  last.run('commit -m propio');
  assert.ok(last.run('pull --rebase --no-rebase').ok);
  assert.equal(last.commits.get(last.headSha).parents.length, 2, 'fusionó');
  // un ejercicio propio cuyo pull de partida falla dice el error, no la tabla del fetch
  const why = cleanExercise({ title: 'x', goal: 'y', setup: ['origin commit main "Fix"', 'commit -m propio', 'pull'], checks: ['exists:main'] });
  assert.equal(why.error, 'command');
  assert.match(why.message, /^fatal: Need to specify how to reconcile divergent branches\.$/);
  // el mensaje de origin commit puede ir sin comillas; HEAD no es un nombre de rama
  const words = customExercise(cleanExercise({ title: 'x', goal: 'y', setup: ['origin commit main Fix the footer'], checks: ['exists:main'] }));
  assert.equal(startCustom(words, NOW).commits.get(startCustom(words, NOW).remote.branches.get('main')).message, 'Fix the footer');
  assert.equal(cleanExercise({ title: 'x', goal: 'y', setup: ['origin commit HEAD "x"'], checks: ['exists:main'] }).error, 'command');
  assert.equal(fresh().run('branch HEAD').ok, false);
});

test('push --delete y fetch --prune: el borrado sube, la poda quita origin/<rama> y status dice que se fue', () => {
  const r = fresh();
  run(r, 'checkout -b feature', 'commit -m uno', 'push -u origin feature');
  // push --delete (o -d, o origin :rama) borra la rama del remoto y su origin/<rama>; la local sigue
  const del = r.run('push origin --delete feature');
  assert.ok(del.ok && del.changed);
  assert.deepEqual(plain(del.lines), ['To origin', ' - [deleted]         feature']);
  assert.equal(r.remote.branches.has('feature'), false);
  assert.equal(r.tracking.has('feature'), false);
  assert.ok(r.branches.get('feature'), 'la rama propia queda');
  assert.equal(r.run('status').lines[1], "Your branch is based on 'origin/feature', but the upstream is gone.");
  assert.match(r.run('push origin --delete feature').lines.join('\n'), /unable to delete 'feature': remote ref does not exist/);
  assert.match(r.run('push -d origin main').lines.join('\n'), /\[remote rejected\] main \(refusing to delete the current branch: refs\/heads\/main\)/);
  assert.ok(r.remote.branches.has('main'));
  run(r, 'push origin feature');
  assert.ok(r.run('push origin :feature').ok, 'push origin :rama también borra');
  assert.equal(r.remote.branches.has('feature'), false);
  assert.match(r.run('push origin feature:otra').lines.join('\n'), /without refspecs/);
  assert.match(r.run('push --delete origin').lines.join('\n'), /--delete doesn't make sense without any refs/);
  // otra persona borra una rama en el remoto: fetch a secas deja origin/<rama>; fetch --prune la quita
  run(r, 'checkout main', 'checkout -b docs', 'commit -m doc', 'push -u origin docs', 'checkout main');
  r.remote.branches.delete('docs');
  assert.deepEqual(plain(r.run('fetch').lines), [], 'sin --prune nada cambia');
  assert.ok(r.tracking.has('docs'));
  const pruned = r.run('fetch --prune');
  assert.ok(pruned.ok && pruned.changed);
  assert.deepEqual(plain(pruned.lines), ['From origin', ' - [deleted]         (none)     -> origin/docs']);
  assert.equal(r.tracking.has('docs'), false);
  assert.equal(r.resolve('origin/docs'), null);
  assert.deepEqual(plain(r.run('branch -r').lines), ['  origin/main']);
  run(r, 'checkout docs');
  assert.equal(r.run('status').lines[1], "Your branch is based on 'origin/docs', but the upstream is gone.");
  assert.match(r.run('pull').lines.join('\n'), /no such ref was fetched/);
  assert.deepEqual(plain(r.run('fetch -p').lines), [], '-p es --prune');
});

test('un ejercicio propio puede dejar commits ajenos en el remoto (origin commit), borrar ramas de allá (origin delete) y pedir gone:', () => {
  const spec = cleanExercise({
    title: 'Al día',
    goal: 'Trae lo de Ana y limpia la rama que borró.',
    setup: ['checkout -b spike', 'commit -m "Try idea"', 'push -u origin spike', 'checkout main', 'origin commit main "Fix footer"', 'origin delete spike'],
    checks: ['tip:main~footer', 'gone:spike', 'missing:spike'],
    solution: ['pull', 'fetch --prune', 'branch -D spike'],
  });
  assert.equal(spec.error, undefined, JSON.stringify(spec));
  const ex = customExercise(spec);
  const r = startCustom(ex, NOW);
  assert.equal(ex.done(r), false);
  const ana = r.remote.branches.get('main');
  assert.equal(r.commits.get(ana).message, 'Fix footer');
  assert.equal(r.commits.get(ana).author.name, 'Ana', 'el commit es de otra persona');
  assert.equal(r.resolve('origin/main'), r.headSha, 'hasta el fetch no se sabe');
  assert.ok(r.tracking.has('spike'), 'origin/spike sigue hasta la poda');
  run(r, 'pull', 'branch -D spike');
  assert.equal(ex.done(r), false, 'sin --prune origin/spike sigue');
  r.run('fetch --prune');
  assert.equal(ex.done(r), true);
  // gone: también se cumple borrando con push --delete
  const own = cleanExercise({ title: 'Borra', goal: 'Borra old del remoto.', setup: ['branch old', 'push origin old'], checks: ['gone:old', 'exists:old'], solution: ['push -d origin old'] });
  assert.equal(own.error, undefined, JSON.stringify(own));
  // origin solo vale al partir, y bien escrito
  const bad = (setup) => cleanExercise({ title: 'x', goal: 'y', setup, checks: ['exists:main'] });
  assert.equal(bad(['origin commit main']).error, 'command');
  assert.equal(bad(['origin commit ../x "m"']).error, 'command');
  assert.equal(bad(['origin delete nope']).error, 'command');
  assert.equal(bad(['origin delete main']).error, 'command');
  assert.equal(bad(['origin push main']).error, 'command');
  assert.equal(bad(['git origin commit main "m"']).error, 'command');
  assert.match(fresh().run('origin commit main "m"').lines[0], /'origin' is not a git command/);
  // una rama nueva en el remoto, que fetch trae como [new branch]
  const nb = customExercise(cleanExercise({ title: 'x', goal: 'y', setup: ['origin commit docs "Add docs"'], checks: ['exists:docs'] }));
  const n = startCustom(nb, NOW);
  assert.deepEqual(plain(n.run('fetch').lines), ['From origin', ' * [new branch]      docs -> origin/docs']);
  assert.ok(n.run('checkout docs').ok);
  assert.equal(nb.done(n), true);
});

test('Repo vacío: commit crea el primero', () => {
  const r = new Repo({ now: NOW });
  assert.equal(r.run('log').ok, false);
  assert.ok(r.run('commit -m first').ok);
  assert.equal(r.log(r.headSha).length, 1);
});

/* ---------- ejercicios propios por URL ---------- */

const MINE = { title: 'Fusiona «ñ» 日本', goal: 'Trae feature a main.', setup: ['checkout -b feature', 'commit -m uno', 'checkout main', 'commit -m dos'], checks: ['merge-commit:main', 'merged:feature>main'] };

test('un patrón con muchos comodines contra un nombre largo no congela la página, tampoco desde un enlace ?practice=', () => {
  const largo = 'a'.repeat(110);
  const malo = `"${'*a'.repeat(14)}*b"`;
  const t = performance.now();
  decodeExercise(encodeExercise({ ...MINE, setup: ['checkout -b feature', 'commit -m uno', `branch ${largo}`, `branch --list ${malo}`, `tag -l ${malo}`, 'checkout main'] }));
  const r = new Repo({ now: NOW });
  run(r, 'commit -m m0', `branch ${largo}`, `tag ${largo}`);
  const lista = (cmd) => plain(r.run(cmd).lines).map((l) => l.replace(/^[* ] /, ''));
  assert.deepEqual([lista(`branch --list ${malo}`), lista(`tag -l ${malo}`)], [[], []]);
  assert.ok(performance.now() - t < 2000, 'antes, más de un minuto');
  // y los patrones siguen cubriendo lo mismo
  run(r, 'branch feat/uno', 'branch feat/dos', 'tag v1.0', 'tag v1x0');
  assert.deepEqual(lista('branch --list "feat/*"'), ['feat/dos', 'feat/uno']);
  assert.deepEqual(lista('branch --list "*t/?no"'), ['feat/uno']);
  assert.deepEqual(lista('branch --list "feat"'), []);
  assert.deepEqual(lista('tag -l "v1.*"'), ['v1.0'], 'el punto es un punto');
  assert.deepEqual(lista('tag -l "v**0"'), ['v1.0', 'v1x0']);
});

test('un ejercicio propio ida y vuelta por la URL, con acentos y sin caracteres raros', () => {
  const code = encodeExercise(MINE);
  assert.match(code, /^[\w-]+$/);
  const back = decodeExercise(code);
  assert.deepEqual(plain(back.custom), { ...plain(MINE), hints: [] });
});

test('un ejercicio propio parte sin resolver, se resuelve con sus comandos y no con el atajo equivocado', () => {
  const ex = customExercise(decodeExercise(encodeExercise(MINE)).custom);
  const r = startCustom(ex, NOW);
  assert.equal(ex.done(r), false);
  assert.ok(r.branches.has('feature'));
  const ff = startCustom(ex, NOW);
  run(ff, 'rebase feature'); // main no avanza igual: rebasar no deja commit de fusión
  assert.equal(ex.done(ff), false);
  r.run('merge feature');
  assert.equal(ex.done(r), true);
});

test('la solución propuesta solo viaja si se pide, y tiene que resolver el ejercicio', () => {
  const mine = { ...MINE, solution: ['merge feature'] };
  const plainLink = decodeExercise(encodeExercise(mine));
  assert.equal(plainLink.custom.solution, undefined); // el enlace común no lleva la solución
  const withSolution = decodeExercise(encodeExercise(mine, { solution: true }));
  assert.deepEqual(plain(withSolution.custom.solution), ['merge feature']);
  const ex = customExercise(withSolution.custom);
  assert.deepEqual(plain(ex.solution), ['merge feature']);
  const r = startCustom(ex, NOW);
  for (const c of ex.solution) assert.ok(r.run(c).ok);
  assert.equal(ex.done(r), true);
  // una solución que no resuelve, que falla o que se pasa de largo no entra
  assert.equal(cleanExercise({ ...MINE, solution: ['commit -m "otro"'] }).error, 'solution');
  assert.equal(cleanExercise({ ...MINE, solution: ['merge nada'] }).error, 'solution');
  assert.equal(cleanExercise({ ...MINE, solution: Array(11).fill('merge feature') }).error, 'solution');
  assert.equal(cleanExercise({ ...MINE, solution: ['x'.repeat(121)] }).error, 'solution');
  assert.equal(customExercise(plainLink.custom).solution.length, 0);
});

test('un ejercicio propio lleva pistas por la URL, hasta 3 y de 160 caracteres', () => {
  const hints = ['Mira la rama feature', 'Prueba merge', 'Ñandú 日本'];
  const back = decodeExercise(encodeExercise({ ...MINE, hints }));
  assert.deepEqual(plain(back.custom.hints), hints);
  assert.deepEqual(plain(customExercise(back.custom).hints), hints);
  assert.equal(cleanExercise({ ...MINE, hints: ['a', 'b', 'c', 'd'] }).error, 'hints');
  assert.equal(cleanExercise({ ...MINE, hints: ['x'.repeat(161)] }).error, 'hints');
  assert.equal(cleanExercise({ ...MINE, hints: 'no es lista' }).hints.length, 0);
});

test('condiciones nuevas: el mensaje del último commit y las ramas sin fusionar', () => {
  const spec = { title: 't', goal: 'g', setup: ['checkout -b feature', 'commit -m "Add Login"'], checks: ['tip:feature~add login', 'unmerged:feature>main'] };
  const ex = customExercise(cleanExercise(spec));
  const r = startCustom(ex, NOW);
  assert.equal(ex.done(r), true, 'feature lleva «Add Login» y no está en main');
  r.run('checkout main');
  r.run('merge feature');
  assert.equal(ex.done(r), false, 'ya fusionada: deja de estar sin fusionar');
  const other = customExercise(cleanExercise({ ...spec, checks: ['tip:feature~otra cosa'] }));
  assert.equal(other.done(startCustom(other, NOW)), false);
  const none = customExercise(cleanExercise({ ...spec, checks: ['tip:nadie~x', 'unmerged:nadie>main'] }));
  assert.equal(none.done(startCustom(none, NOW)), false, 'una rama que no existe no cumple');
  assert.equal(cleanExercise({ ...spec, checks: ['tip:feature~'] }).error, 'check');
});

test('un ejercicio propio puede pedir renombrar una rama con branch -m', () => {
  const spec = { title: 'Renombra', goal: 'feature pasa a llamarse feature/login.', setup: ['checkout -b feature', 'commit -m uno'], checks: ['exists:feature/login', 'missing:feature', 'on:feature/login'], solution: ['branch -m feature/login'] };
  const clean = cleanExercise(spec);
  assert.equal(clean.error, undefined, 'la solución con branch -m lo resuelve');
  const ex = customExercise(clean);
  const r = startCustom(ex, NOW);
  assert.equal(ex.done(r), false);
  r.run('branch feature/login');
  assert.equal(ex.done(r), false, 'una rama nueva con el nombre no alcanza: la vieja sigue');
  r.run('branch -D feature/login');
  r.run('branch -m feature feature/login');
  assert.equal(ex.done(r), true);
});

/* la fuente de práctica (js/sources/practice.js) cuenta en el panel de actividad lo que hace cada comando */
function practiceSource() {
  const pctx = vm.createContext({ setTimeout, clearTimeout, TextEncoder, TextDecoder, btoa, atob, Uint8Array, console, document: { hidden: false, addEventListener() {}, removeEventListener() {} }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } });
  pctx.window = pctx;
  const load = (f) => vm.runInContext(readFileSync(join(root, 'js', f), 'utf8'), pctx, { filename: f });
  load('util.js');
  vm.runInContext(`GB.i18n = { locale: 'en', msg: (k, p) => ({ key: k, params: p }), t: (k) => k, text: String, fmtNum: String };`, pctx);
  load('gitsim.js');
  load('sources/practice.js');
  const src = new pctx.GB.PracticeSource(0);
  const updates = [];
  src.on('update', (u) => updates.push(u));
  src.running = true;
  return { src, acts: () => plain(updates.at(-1)?.activities ?? []) };
}

test('la práctica dice «rama renombrada» en el panel, no una borrada y otra creada, y el grafo sigue a la rama por defecto', () => {
  const { src, acts } = practiceSource();
  src.run('branch feature');
  assert.equal(src.run('branch -m feature feature/login').ok, true);
  // la rama de seguimiento sale en el grafo con su nombre de git, marcada como del remoto
  assert.equal(src.data.branches.get('origin/main').remote, true);
  assert.equal(src.data.branches.get('origin/main').sha, src.git.branches.get('main'));
  let list = acts();
  assert.equal(list.length, 1);
  assert.equal(list[0].kind, 'branch-rename');
  assert.equal(list[0].branch, 'feature/login');
  assert.deepEqual(list[0].title, { key: 'act.branchRenamed', params: { old: 'feature', name: 'feature/login' } });
  assert.equal(list[0].detail, 'Add login form');
  // la rama por defecto: el grafo la sigue con su nuevo nombre
  src.run('branch -m trunk');
  assert.deepEqual(acts().map((a) => a.title.params), [{ old: 'main', name: 'trunk' }]);
  assert.equal(src.data.repo.defaultBranch, 'trunk');
  assert.equal(src.data.branches.get('trunk').isDefault, true);
  assert.equal(src.data.branches.has('main'), false);
  // -M sobre una rama que existía: un solo aviso, el del renombre
  src.run('branch otra');
  src.run('branch -M feature/login otra');
  list = acts();
  assert.equal(list.length, 1);
  assert.deepEqual(list[0].title.params, { old: 'feature/login', name: 'otra' });
  // y lo de siempre sigue igual: borrar una rama es borrarla
  src.run('branch -d otra');
  assert.deepEqual(acts().map((a) => [a.kind, a.title.key]), [['branch-delete', 'act.branchDeleted']]);
});

/* git worktree (ítem 287). Las salidas son las de git 2.43 con las mismas órdenes, con la carpeta de la práctica. */
const APP = '/home/you/app';

test('worktree add: rama nueva, rama que ya existe o commit suelto, y dice lo que dice git', () => {
  const r = fresh();
  const tip = r.headSha;
  const s = r.short(tip);
  r.run('branch login');
  const out = (cmd) => plain(r.run(cmd).lines);
  assert.deepEqual(out('worktree add ../fix'), ["Preparing worktree (new branch 'fix')", `HEAD is now at ${s} ${r.subject(tip)}`]);
  assert.equal(r.branches.get('fix'), tip);
  assert.equal(out('worktree add ../login')[0], "Preparing worktree (checking out 'login')", 'la rama con el nombre de la carpeta ya existía');
  const back = r.commits.get(tip).parents[0];
  assert.deepEqual(out('worktree add ../old HEAD~1'), [`Preparing worktree (detached HEAD ${r.short(back)})`, `HEAD is now at ${r.short(back)} ${r.subject(back)}`]);
  assert.equal(out('worktree add -b hot ../h HEAD~1')[0], "Preparing worktree (new branch 'hot')");
  assert.equal(r.branches.get('hot'), back);
  assert.equal(r.headSha, tip);
  assert.deepEqual(out('worktree list'), [
    `/home/you/app    ${s} [main]`,
    `/home/you/fix    ${s} [fix]`,
    `/home/you/h      ${r.short(back)} [hot]`,
    `/home/you/login  ${s} [login]`,
    `/home/you/old    ${r.short(back)} (detached HEAD)`,
  ]);
  assert.deepEqual(out('branch'), ['+ fix', '+ hot', '+ login', '* main']);
});

test('worktree add con una rama que solo está en origin la crea y la sigue', () => {
  const r = fresh();
  run(r, 'checkout -b docs', 'commit -m "Docs"', 'push origin docs', 'checkout main', 'branch -D docs');
  const res = r.run('worktree add ../web docs');
  assert.deepEqual(plain(res.lines.slice(0, 2)), ["Preparing worktree (new branch 'docs')", "branch 'docs' set up to track 'origin/docs'."]);
  assert.equal(r.upstream.get('docs'), 'docs');
});

test('cada árbol tiene su HEAD, sus archivos y su reflog; ramas, stash y remoto son de todos', () => {
  const r = fresh();
  run(r, 'touch a.js', 'touch --new b.js', 'add a.js', 'worktree add ../fix');
  const main = r.headSha;
  const mine = plain(r.areas());
  assert.deepEqual(plain(r.run('cd ../fix')), { ok: true, lines: [], changed: true });
  assert.equal(r.treeName, 'fix');
  assert.deepEqual(plain([r.areas().work, r.areas().index]), [[], []], 'el árbol nuevo parte limpio');
  assert.equal(plain(r.run('reflog').lines).length, 1, 'llegar a un árbol no mueve su HEAD');
  run(r, 'commit -m "Fix it"', 'touch c.js', 'stash');
  assert.equal(r.commits.get(r.branches.get('fix')).parents[0], main);
  assert.ok(r.run('cd ../app').ok);
  assert.equal(r.treeName, '');
  assert.equal(r.headSha, main);
  assert.deepEqual(plain(r.areas()), mine, 'lo de este árbol sigue como estaba');
  assert.equal(r.run('stash list').lines.length, 1, 'el stash hecho allá se ve acá');
  assert.ok(!r.run('reflog').lines.join('\n').includes('Fix it'), 'su reflog es suyo');
  // la rama vuelve a su sitio con undo, que también deshace un cd
  r.run('undo');
  assert.equal(r.treeName, 'fix');
  run(r, 'cd .', 'undo', 'undo', 'undo');
  assert.equal(r.branches.get('fix'), main);
});

test('una rama no se saca, borra ni pisa si está en otro árbol', () => {
  const r = fresh();
  run(r, 'branch other', 'worktree add ../fix');
  const at = "used by worktree at '/home/you/fix'";
  for (const [cmd, msg] of [
    ['switch fix', `fatal: 'fix' is already ${at}`],
    ['checkout fix', `fatal: 'fix' is already ${at}`],
    ['rebase main fix', `fatal: 'fix' is already ${at}`],
    ['worktree add ../two fix', `Preparing worktree (checking out 'fix')\nfatal: 'fix' is already ${at}`],
    ['worktree add ../two main', `Preparing worktree (checking out 'main')\nfatal: 'main' is already used by worktree at '${APP}'`],
    ['branch -d fix', `error: cannot delete branch 'fix' ${at}`],
    ['branch -D fix', `error: cannot delete branch 'fix' ${at}`],
    ['branch -f fix HEAD~1', `fatal: cannot force update the branch 'fix' ${at}`],
    ['branch -M other fix', `fatal: cannot force update the branch 'fix' ${at}`],
    ['branch -C other fix', `fatal: cannot force update the branch 'fix' ${at}`],
  ]) {
    const before = Repo.print(r);
    const res = r.run(cmd);
    assert.equal(res.ok, false, cmd);
    assert.equal(res.lines.join('\n'), msg, cmd);
    assert.equal(Repo.print(r), before, `${cmd} no cambia nada`);
  }
  // renombrarla sí se puede, y el otro árbol la sigue
  assert.ok(r.run('branch -m fix fixed').ok);
  assert.ok(r.run('worktree list').lines[1].endsWith('[fixed]'));
  // un rebase a medias allá sigue ocupando su rama, aunque su HEAD esté suelto
  run(r, 'commit -m "Ahead"', 'cd ../fix', 'commit -m one', 'commit -m two', 'rebase -i main', 'cd ../app');
  assert.match(r.run('worktree list').lines[1], /\(detached HEAD\)$/);
  assert.equal(r.run('switch fixed').lines[0], `fatal: 'fixed' is already ${at}`);
  assert.equal(r.run('branch -m fixed x').lines[0], 'fatal: branch refs/heads/fixed is being rebased at /home/you/fix');
  assert.ok(r.run('commit -m "Here"').ok, 'el rebase de allá no frena lo de acá');
});

test('worktree remove y prune: niega lo que se perdería, y la rama se queda', () => {
  const r = fresh();
  run(r, 'worktree add ../fix', 'worktree add ../gone', 'cd ../fix', 'touch --new n.js', 'cd ../app');
  const say = (cmd) => r.run(cmd).lines.join('\n');
  assert.equal(say('worktree remove ../fix'), "fatal: '../fix' contains modified or untracked files, use --force to delete it");
  assert.equal(say('worktree remove ../nada'), "fatal: '../nada' is not a working tree");
  assert.equal(say('worktree remove .'), "fatal: '.' is a main working tree");
  assert.equal(say('worktree remove --force fix'), '');
  assert.ok(r.branches.has('fix'));
  assert.equal(r.run('cd ../fix').ok, false);
  assert.equal(say('rm ../gone'), "rm: cannot remove '../gone': Is a directory");
  assert.equal(say('rm -r ../gone'), '');
  assert.match(say('worktree list'), /\/gone .* \[gone\] prunable$/);
  assert.equal(say('worktree add ../gone gone'), "Preparing worktree (checking out 'gone')\nfatal: '../gone' is a missing but already registered worktree;\nuse 'add -f' to override, or 'prune' or 'remove' to clear");
  assert.equal(say('branch -d gone'), "error: cannot delete branch 'gone' used by worktree at '/home/you/gone'", 'hasta podarlo, la rama sigue tomada');
  const line = 'Removing worktrees/gone: gitdir file points to non-existent location';
  assert.equal(say('worktree prune -n'), line);
  assert.equal(r.trees.length, 2);
  assert.ok(r.run('worktree add -f ../gone gone').ok, 'con -f lo repone');
  run(r, 'rm -r ../gone');
  assert.equal(say('worktree prune -v'), line);
  assert.equal(r.trees.length, 1);
  assert.ok(r.run('branch -d gone').ok);
});

test('worktree como git: -f repite una rama, -q calla, lo que nace de origin la sigue, y una fusión a medias no se pierde', () => {
  const r = fresh();
  const say = (cmd) => r.run(cmd).lines.join('\n');
  run(r, 'worktree add ../fix');
  assert.match(say('worktree add -f ../two fix'), /^Preparing worktree \(checking out 'fix'\)\nHEAD is now at/);
  assert.equal(r.run('worktree list').lines.filter((l) => l.endsWith('[fix]')).length, 2);
  assert.equal(say('worktree add -q ../calla'), '');
  assert.equal(say('worktree add -b n ../n origin/main').split('\n')[1], "branch 'n' set up to track 'origin/main'.");
  assert.equal(say('checkout -b m origin/main'), "branch 'm' set up to track 'origin/main'.\nSwitched to a new branch 'm'");
  assert.equal(r.upstream.get('m'), 'main');
  run(r, 'commit -m "En m"', 'cd ../calla', 'merge --no-ff --no-commit m', 'cd ../app');
  assert.match(say('worktree remove ../calla'), /contains modified or untracked files/);
  assert.equal(say('cd ../n'), '');
  assert.equal(say('cd -'), '/home/you/app');
  assert.equal(r.treeName, '');
  assert.match(say('git -C ../n status'), /does not have git -C/);
  run(r, 'commit -m dos', 'rebase -i main');
  assert.equal(say('branch -D m'), "error: cannot delete branch 'm' used by worktree");
});

test('el ejercicio de worktree se resuelve de otras maneras razonables, y no sin usar la otra carpeta', () => {
  const ex = EXERCISES.findIndex((e) => e.id === 'worktree');
  const done = (...lines) => {
    const r = start(ex, NOW);
    for (const l of lines) assert.ok(r.run(l).ok, l);
    return EXERCISES[ex].done(r);
  };
  const add = 'worktree add ../fix main';
  assert.equal(done(add, 'cd ../fix', 'commit -m x', 'cd -', 'rm -rf ../fix', 'worktree prune'), true);
  assert.equal(done(add, 'cd ../fix', 'commit -m x', 'commit -m y', 'cd ../app', 'worktree remove ../fix'), true);
  assert.equal(done('worktree add -b hotfix ../fix main', 'cd ../fix', 'commit -m x', 'switch main', 'merge --no-ff hotfix', 'cd ../app', 'worktree remove fix'), true);
  assert.equal(done('stash -u', 'stash pop', 'add .', add, 'cd ../fix', 'commit -m x', 'cd ../app', 'worktree remove ../fix'), true);
  assert.equal(done(add, 'cd ../fix', 'commit -m x', 'cd ../app'), false, 'falta quitar la carpeta');
  assert.equal(done('stash -u', 'checkout main', 'commit -m x', 'checkout feature', 'stash pop', 'worktree add ../x', 'worktree remove ../x'), false, 'con stash no se practicó worktree');
});

test('worktree mal escrito, y lo que la práctica no tiene, lo dicen sin tocar nada', () => {
  const r = fresh();
  run(r, 'worktree add ../fix');
  for (const [cmd, re] of [
    ['worktree', /^error: need a subcommand/],
    ['worktree zzz', /^error: unknown subcommand: `zzz'/],
    ['worktree constructor', /^error: unknown subcommand/],
    ['worktree lock ../fix', /does not have worktree lock/],
    ['worktree add', /^usage:/],
    ['worktree add ../x nada', /^fatal: invalid reference: nada$/m],
    ['worktree add -b n --detach ../x', /cannot be used together/],
    ['worktree add inside', /beside the project/],
    ['worktree add ../../etc', /beside the project/],
    ['worktree add ../..', /beside the project/],
    ['cd ..', /only goes from one working tree/],
    ['cd', /only goes from one working tree/],
    ['cd ../nada', /^cd: \.\.\/nada: No such file or directory$/],
    ['rm -r ../app', /refusing/],
    ['git cd ../fix', /not a git command/],
  ]) {
    const before = Repo.print(r);
    const res = r.run(cmd);
    assert.equal(res.ok, false, cmd);
    assert.match(res.lines.join('\n'), re, cmd);
    assert.equal(Repo.print(r), before, `${cmd} no cambia nada`);
  }
  assert.match(run(r, 'cd ../fix', 'worktree remove ../fix')[1].lines[0], /leave it first \(cd \.\.\/app\)/);
  // como git: la rama de -b se crea antes de mirar la carpeta, y se queda
  assert.equal(r.run('worktree add -b late ../app').lines.join('\n'), "Preparing worktree (new branch 'late')\nfatal: '../app' already exists");
  assert.ok(r.branches.has('late'));
});

test('los números de la URL piden un ejercicio de la lista; lo demás se descarta', () => {
  assert.deepEqual(plain(decodeExercise('3')), { index: 2 });
  assert.deepEqual(plain(decodeExercise('12')), { index: 11 });
  assert.deepEqual(plain(decodeExercise('13')), { index: 12 });
  assert.deepEqual(plain(decodeExercise('14')), { index: 13 });
  assert.deepEqual(plain(decodeExercise('15')), { index: 14 });
  assert.deepEqual(plain(decodeExercise('16')), { index: 15 });
  assert.deepEqual(plain(decodeExercise('17')), { index: 16 });
  assert.deepEqual(plain(decodeExercise('19')), { index: 18 });
  assert.deepEqual(plain(decodeExercise('20')), { index: 19 });
  assert.deepEqual(plain(decodeExercise('21')), { index: 20 });
  assert.deepEqual(plain(decodeExercise('22')), { index: 21 });
  assert.deepEqual(plain(decodeExercise('23')), { index: 22 });
  assert.deepEqual(plain(decodeExercise('24')), { index: 23 });
  for (const bad of ['0', '25', '', 'no es base64!', 'eyJ2IjoyfQ', 'x'.repeat(2000), null, undefined, 7]) assert.equal(decodeExercise(bad), null, String(bad));
});

test('un ejercicio propio mal hecho no entra: sin meta, condición inventada, comando que falla o demasiados', () => {
  assert.equal(cleanExercise({ ...MINE, goal: '  ' }).error, 'text');
  assert.equal(cleanExercise({ ...MINE, checks: [] }).error, 'checks');
  assert.equal(cleanExercise({ ...MINE, checks: ['alert(1)'] }).error, 'check');
  assert.equal(cleanExercise({ ...MINE, setup: ['merge nada'] }).error, 'command');
  assert.equal(cleanExercise({ ...MINE, setup: Array(31).fill('commit -m x') }).error, 'setup');
  assert.equal(cleanExercise({ ...MINE, setup: ['commit -m ' + 'x'.repeat(130)] }).error, 'setup');
  assert.equal(encodeExercise({ ...MINE, goal: 'a'.repeat(5000) }) !== null, true, 'la meta se recorta, no rompe');
  // el JSON de la URL se vuelve a validar al abrirlo: una condición inventada ahí no entra
  const forged = Buffer.from(JSON.stringify({ v: 1, t: 'x', g: 'y', s: [], c: ['constructor:x'] })).toString('base64url');
  assert.equal(decodeExercise(forged), null);
});

test('fromData: copia un repo real, ensaya merge y rebase y no toca el original', () => {
  const author = { name: 'Ana', login: 'ana', avatar: null };
  const sha = (n) => n.repeat(40);
  const c = (s, parents, message, date) => [sha(s), { sha: sha(s), parents: parents.map(sha), message, author, date, url: `https://x/${s}` }];
  const data = {
    repo: { owner: 'o', name: 'r', defaultBranch: 'main' },
    commits: new Map([c('a', [], 'root', 1000), c('b', ['a'], 'main work', 2000), c('c', ['a'], 'feature work', 3000), c('d', ['z'], 'huérfano', 4000)]),
    branches: new Map([
      ['main', { sha: sha('b') }],
      ['feature', { sha: sha('c') }],
      ['viejo', { sha: sha('d') }],
      ['sin-commit', { sha: sha('e') }],
    ]),
  };
  const before = JSON.stringify([[...data.commits], [...data.branches]]);
  const r = fromData(data);
  assert.deepEqual(plain([...r.branches.keys()]), ['main', 'feature', 'viejo'], 'la rama sin commit cargado no entra');
  assert.equal(r.head.branch, 'main');
  assert.deepEqual(plain(r.commits.get(sha('d')).parents), [], 'un padre no cargado se descarta');
  assert.ok(r.clock >= 4000, 'los commits nuevos caen después de los reales');
  const m = r.run('merge feature');
  assert.ok(m.ok && m.changed, m.lines.join('\n'));
  assert.equal(r.commits.get(r.headSha).parents.length, 2);
  assert.ok(r.commits.get(r.headSha).date > 4000);
  assert.ok(r.run('checkout feature').ok);
  assert.ok(r.run('rebase main').ok);
  assert.equal(JSON.stringify([[...data.commits], [...data.branches]]), before, 'el original queda igual');
  assert.equal(fromData({ ...data, branches: new Map() }), null, 'sin ramas no hay ensayo');
});

test('cherry-pick copia un commit encima de la rama actual sin traer los demás', () => {
  const r = start(4, NOW);
  const tip = r.branches.get('feature');
  const res = r.run('cherry-pick feature');
  assert.ok(res.ok && res.changed);
  assert.match(res.lines[0], /^\[main [0-9a-f]{7}\] Hotfix: escape the login URL$/);
  const copy = r.headSha;
  assert.notEqual(copy, tip, 'es un commit nuevo, no el mismo');
  assert.deepEqual(plain(r.commits.get(copy).parents), [r.resolve('main~1')]);
  assert.equal(r.isAncestor(r.resolve('feature~1'), copy), false, 'no trae el otro commit de feature');
  assert.equal(r.run('cherry-pick').ok, false);
  assert.equal(r.run('cherry-pick nope').ok, false);
  r.run('checkout main~1');
  assert.equal(r.run('cherry-pick feature').ok, false, 'desprendido no puede');
  const m = start(1, NOW);
  m.run('merge feature');
  m.run('checkout -b other main~1');
  assert.match(m.run('cherry-pick main').lines[0], /is a merge/);
});

test('tag: crear, listar, borrar, mostrarse en el log y resolverse como referencia', () => {
  const r = fresh();
  const first = r.headSha;
  assert.deepEqual(plain(r.run('tag').lines), []);
  assert.ok(r.run('tag v1').changed);
  r.run('commit -m "Next"');
  assert.ok(r.run('tag v2').ok);
  assert.deepEqual(plain(r.run('tag').lines), ['v1', 'v2']);
  assert.equal(r.run('tag v1').ok, false, 'repetida');
  assert.equal(r.run('tag bad..name').ok, false);
  assert.equal(r.run('tag x nope').ok, false);
  assert.match(r.run('log --oneline').lines[0], /\(HEAD -> main, tag: v2\) Next$/);
  assert.equal(r.resolve('v1'), first);
  assert.ok(r.run('tag -d v1').ok);
  assert.equal(r.run('tag -d v1').ok, false);
  assert.ok(r.run('tag late HEAD~1').ok);
  assert.equal(r.tags.get('late'), r.resolve('HEAD~1'));
});

test('tag -a: etiqueta anotada con su mensaje, que tag -n lista y el log decora como tag:', () => {
  const r = fresh();
  const first = r.headSha;
  const res = r.run('tag -a v1 -m "Primera versión"');
  assert.ok(res.ok && res.changed);
  assert.equal(r.tags.get('v1'), first);
  assert.equal(r.notes.get('v1').message, 'Primera versión');
  assert.notEqual(r.notes.get('v1').sha, first, 'el objeto de la anotada tiene su propio sha');
  r.run('commit -m "Next"');
  assert.ok(r.run('tag light').ok, 'una ligera sigue sin mensaje');
  assert.equal(r.notes.has('light'), false);
  assert.ok(r.run('git tag -m "Solo -m también anota" v2 HEAD~1').ok, '-m solo implica -a, y con commit');
  assert.equal(r.tags.get('v2'), first);
  assert.ok(r.run('tag -am "Pegadas" v3').ok);
  assert.ok(r.run('tag --annotate --message="Dos palabras" v4').ok);
  assert.deepEqual(plain(r.run('tag').lines), ['light', 'v1', 'v2', 'v3', 'v4']);
  assert.deepEqual(plain(r.run('tag -n').lines), [
    'light           Next',
    'v1              Primera versión',
    'v2              Solo -m también anota',
    'v3              Pegadas',
    'v4              Dos palabras',
  ]);
  assert.deepEqual(plain(r.run('tag -l').lines), ['light', 'v1', 'v2', 'v3', 'v4']);
  assert.deepEqual(plain(r.run('tag -l "v?" light').lines), ['light', 'v1', 'v2', 'v3', 'v4']);
  assert.deepEqual(plain(r.run('tag -n -l "v[12]*" "*3"').lines), ['v3              Pegadas'], 'los corchetes son literales; * y ? no');
  assert.match(r.run('log --oneline').lines.find((l) => l.startsWith(first.slice(0, 7))), /\(origin\/main, tag: v1, tag: v2\)/);
  assert.match(r.run('log --oneline').lines[0], /tag: v3/);
  assert.equal(r.resolve('v1'), first, 'se resuelve al commit, no al objeto');
  // los errores de git, sin tocar nada
  const before = plain([...r.tags]);
  assert.match(r.run('tag -a v5').lines[0], /no tag message given/, 'sin editor, sin -m no hay mensaje');
  assert.equal(r.run('tag -a v1 -m "otra"').ok, false, 'repetida');
  assert.equal(r.run('tag -a -m "sin nombre"').ok, false);
  assert.equal(r.run('tag -a v6 -m').ok, false, '-m sin valor');
  assert.equal(r.run('tag -a v6 -m x nope').ok, false, 'commit que no existe');
  assert.equal(r.run('tag -a v6 -m x HEAD extra').ok, false);
  assert.equal(r.run('tag -s v6 -m x').ok, false, 'sin firmas');
  assert.equal(r.run('tag -n -a v6 -m x').ok, false);
  assert.equal(r.run('tag -l -m x v6').ok, false);
  assert.equal(r.run('tag -d -m x v1').ok, false);
  assert.deepEqual(plain([...r.tags]), before);
  // borrar una anotada dice el sha de su objeto y se lleva su mensaje
  const obj = r.notes.get('v1').sha;
  assert.deepEqual(plain(r.run('tag -d v1').lines), [`Deleted tag 'v1' (was ${obj.slice(0, 7)})`]);
  assert.equal(r.notes.has('v1'), false);
  assert.ok(r.run('tag v1').ok, 'con el mismo nombre, ahora ligera');
  assert.equal(r.notes.has('v1'), false);
});

test('tag -f pisa una etiqueta, tag -d borra todas o ninguna y una comilla suelta no corta la palabra', () => {
  const r = fresh();
  r.run('tag -a v1 -m "Vieja"');
  const obj = r.notes.get('v1').sha;
  r.run('commit -m "Next"');
  assert.deepEqual(plain(r.run('tag -f v1').lines), [`Updated tag 'v1' (was ${obj.slice(0, 7)})`]);
  assert.equal(r.tags.get('v1'), r.headSha);
  assert.equal(r.notes.has('v1'), false, 'ahora es ligera: el mensaje viejo no queda');
  assert.ok(r.run('tag -f -a v1 -m "Nueva" HEAD~1').ok);
  assert.equal(r.notes.get('v1').message, 'Nueva');
  assert.equal(r.tags.get('v1'), r.resolve('HEAD~1'));
  assert.equal(r.run('tag -d -f v1').ok, false);
  r.run('tag v2');
  const res = r.run('tag -d v2 nope');
  assert.equal(res.ok, false);
  assert.deepEqual(plain([...r.tags.keys()]).sort(), ['v1', 'v2'], 'nombre que no existe: no borra ninguna');
  assert.equal(r.run('tag -d v1 v2').lines.length, 2);
  assert.deepEqual(plain(tokenize("commit -m it's")), ['commit', '-m', "it's"]);
  assert.deepEqual(plain(tokenize(`tag --message="a b" -m 'c d' x"y z"`)), ['tag', '--message=a b', '-m', 'c d', 'xy z']);
});

test('el ejercicio de cherry-pick pide el arreglo copiado y su etiqueta, no una fusión', () => {
  const ex = EXERCISES[4];
  const a = start(4, NOW);
  a.run('merge feature');
  a.run('tag v1.0.1');
  assert.equal(ex.done(a), false, 'fusionar trae también el otro commit');
  const b = start(4, NOW);
  b.run('cherry-pick feature');
  assert.equal(ex.done(b), false, 'falta la etiqueta');
  b.run('tag v1.0.1');
  b.run('commit -m "Later"');
  assert.equal(ex.done(b), false, 'la etiqueta ya no está en la punta de main');
});

test('revert deshace un commit con uno nuevo y conserva el historial', () => {
  const r = start(5, NOW);
  const bad = r.resolve('HEAD~1');
  const before = r.log(r.headSha).length;
  const res = r.run('revert HEAD~1');
  assert.ok(res.ok && res.changed);
  assert.match(res.lines[0], /^\[main [0-9a-f]{7}\] Revert "Break checkout totals"$/);
  assert.equal(r.log(r.headSha).length, before + 1);
  assert.ok(r.isAncestor(bad, r.headSha), 'el commit malo sigue en el historial');
  assert.deepEqual(plain(r.commits.get(r.headSha).parents), [r.resolve('HEAD~1')]);
  assert.equal(r.run('revert').ok, false);
  assert.equal(r.run('revert nope').ok, false);
  r.run('checkout main~1');
  assert.equal(r.run('revert HEAD').ok, false, 'desprendido no puede');
  const m = start(1, NOW);
  m.run('merge feature');
  assert.match(m.run('revert main').lines[0], /is a merge/);
});

test('el ejercicio de revert pide un commit nuevo y no reescribir la historia', () => {
  const ex = EXERCISES[5];
  const a = start(5, NOW);
  assert.equal(ex.done(a), false);
  a.run('reset --hard HEAD~2');
  assert.equal(ex.done(a), false, 'reset reescribe la historia');
  const b = start(5, NOW);
  b.run('revert HEAD');
  assert.equal(ex.done(b), false, 'deshizo otro commit');
  const c = start(5, NOW);
  c.run('revert HEAD~1');
  assert.equal(ex.done(c), true);
});

test('stash guarda los cambios a medias, deja cambiar de rama y pop los devuelve', () => {
  const r = fresh();
  assert.match(r.run('stash').lines[0], /No local changes/);
  assert.equal(r.run('touch').ok, false);
  assert.equal(r.run('touch ../etc').ok, false);
  run(r, 'checkout -b feature', 'touch app.js');
  assert.ok(r.run('checkout main').ok, 'al mismo commit se puede ir con cambios, como en git');
  run(r, 'stash', 'checkout feature', 'commit -m "Feature work"', 'checkout main', 'stash pop', 'touch app.js notes.md');
  assert.deepEqual(plain(r.work), ['app.js', 'notes.md']);
  assert.deepEqual(plain(r.run('status').lines), ['On branch main', "Your branch is up to date with 'origin/main'.", 'Changes not staged for commit:', '\tmodified:   app.js', '\tmodified:   notes.md']);
  // con cambios a medias no se cambia de rama, ni se fusiona, rebasa o copia
  const blocked = r.run('checkout feature');
  assert.equal(blocked.ok, false);
  assert.match(blocked.lines.join('\n'), /would be overwritten by checkout:\n\tapp.js\n\tnotes.md\nPlease commit your changes or stash them/);
  assert.equal(r.head.branch, 'main');
  for (const c of ['rebase feature', 'cherry-pick HEAD~1', 'revert HEAD']) assert.equal(r.run(c).ok, false, c);
  assert.ok(r.run('checkout main').ok, 'quedarse donde está no pide nada');
  const tip = r.headSha;
  const saved = r.run('stash');
  assert.ok(saved.ok);
  assert.match(saved.lines[0], /^Saved working directory and index state WIP on main: [0-9a-f]{7} Add login form$/);
  assert.equal(r.stashes.length, 1, 'el primer stash ya salió con pop');
  assert.equal(r.headSha, tip, 'stash no hace commits en la rama');
  assert.deepEqual(plain(r.work), []);
  assert.match(r.run('stash list').lines[0], /^stash@\{0\}: WIP on main/);
  assert.ok(r.run('checkout feature').ok);
  r.run('touch other.txt');
  run(r, 'stash push -m "second"');
  assert.deepEqual(plain(r.run('stash list').lines.map((l) => l.split(':')[0])), ['stash@{0}', 'stash@{1}']);
  assert.match(r.run('stash list').lines[0], /^stash@\{0\}: On feature: second$/);
  // apply deja la entrada; pop la quita; drop la tira sin aplicar
  const applied = r.run('stash apply stash@{1}');
  assert.ok(applied.ok);
  assert.deepEqual(plain(r.work), ['app.js', 'notes.md']);
  assert.equal(r.stashes.length, 2);
  assert.equal(r.run('stash pop 1').ok, false, 'pisaría los mismos archivos');
  assert.equal(r.run('stash pop stash@{7}').ok, false);
  assert.match(r.run('stash drop 1').lines[0], /^Dropped stash@\{1\} \([0-9a-f]{40}\)$/);
  const popped = r.run('stash pop');
  assert.ok(popped.ok);
  assert.match(popped.lines.at(-1), /^Dropped stash@\{0\}/);
  assert.deepEqual(plain(r.work), ['app.js', 'notes.md', 'other.txt']);
  assert.equal(r.run('stash pop').lines[0], 'error: No stash entries found.');
  assert.equal(r.run('stash frobnicate').ok, false);
  // el commit -a se lleva los cambios
  r.run('commit -am "Use the stash"');
  assert.deepEqual(plain(r.work), []);
});

test('reset --hard a un sha tira los cambios a medias; los otros reset los conservan', () => {
  const r = fresh();
  const first = [...r.log(r.headSha)].at(-1);
  r.run('touch app.js');
  assert.ok(r.run('reset HEAD~1').ok);
  assert.deepEqual(plain(r.work), ['app.js']);
  const res = r.run(`reset --hard ${first.slice(0, 7)}`);
  assert.ok(res.ok);
  assert.equal(res.lines[0], `HEAD is now at ${first.slice(0, 7)} Initial commit`);
  assert.equal(r.headSha, first);
  assert.deepEqual(plain(r.work), []);
  assert.equal(r.run('status').lines.at(-1), 'nothing to commit, working tree clean');
});

test('el ejercicio de stash pide guardar, arreglar main y recuperar los cambios sin commitearlos', () => {
  const ex = EXERCISES.find((e) => e.id === 'stash');
  const i = EXERCISES.indexOf(ex);
  // commitear lo a medias en feature para poder cambiar de rama no vale
  const a = start(i, NOW);
  run(a, 'commit -m "WIP"', 'checkout main', 'commit -m "Fix"', 'checkout feature');
  assert.equal(ex.done(a), false);
  // olvidarse de stash pop tampoco
  const b = start(i, NOW);
  run(b, 'stash', 'checkout main', 'commit -m "Fix"', 'checkout feature');
  assert.equal(ex.done(b), false);
  // tirar los cambios con reset --hard tampoco
  const c = start(i, NOW);
  run(c, 'reset --hard', 'checkout main', 'commit -m "Fix"', 'checkout feature');
  assert.equal(ex.done(c), false);
  // sin arreglo en main, no
  const d = start(i, NOW);
  run(d, 'stash', 'stash pop');
  assert.equal(ex.done(d), false);
});

test('un ejercicio propio puede partir con cambios a medias (touch en sus comandos)', () => {
  const spec = cleanExercise({ title: 'Stash', goal: 'Guarda', setup: ['checkout -b feature', 'touch a.js'], checks: ['on:main'], solution: ['stash', 'checkout main'] });
  assert.equal(spec.error, undefined);
  const r = startCustom(customExercise(spec), NOW);
  assert.deepEqual(plain(r.work), ['a.js']);
  const blocked = { title: 'x', goal: 'y', setup: ['checkout -b feature', 'commit -m "x"', 'checkout main', 'touch a.js'], checks: ['on:feature'] };
  assert.equal(cleanExercise({ ...blocked, solution: ['checkout feature'] }).error, 'solution', 'checkout con cambios falla, así que esa solución no vale');
  assert.equal(cleanExercise({ ...blocked, solution: ['stash', 'checkout feature'] }).error, undefined);
});

test('merge --no-commit deja la fusión a medias: status la nombra, commit la cierra y --abort la cancela', () => {
  const r = start(1, NOW);
  const main = r.branches.get('main');
  assert.equal(r.run('merge --abort').ok, false);
  assert.match(r.run('merge --abort').lines[0], /There is no merge to abort/);
  assert.match(r.run('merge feature --no-commit').lines[0], /stopped before committing/);
  assert.equal(r.branches.get('main'), main, 'main no se movió');
  assert.ok(r.run('status').lines.includes('All conflicts fixed but you are still merging.'));
  const again = r.run('merge feature');
  assert.equal(again.ok, false);
  assert.match(again.lines[0], /not concluded your merge/);
  assert.equal(r.run('merge --abort').ok, true);
  assert.equal(r.merging, null);
  assert.equal(r.branches.get('main'), main);
  assert.equal(r.run('status').lines.at(-1), 'nothing to commit, working tree clean');
  r.run('merge feature --no-commit');
  const c = r.run('commit -m "Join feature"');
  assert.ok(c.ok);
  assert.equal(r.commits.get(r.branches.get('main')).parents.length, 2);
  assert.equal(r.merging, null);
});

test('el ejercicio de abort no se resuelve con una fusión confirmada ni con una fusión a medias', () => {
  const i = EXERCISES.findIndex((e) => e.id === 'abort');
  const a = start(i, NOW);
  run(a, 'merge feature --no-commit');
  assert.equal(EXERCISES[i].done(a), false, 'a medias no cuenta');
  const b = start(i, NOW);
  run(b, 'merge feature');
  assert.equal(EXERCISES[i].done(b), false, 'fusionar de verdad no cuenta');
});

test('merge --squash (ítem 270): deja preparado lo de la rama sin mover HEAD, y el commit que sigue tiene un solo padre', () => {
  // las líneas son las de git 2.43; `main` tiene un commit y `feature` dos más, uno borra lo que nació en el otro
  const start270 = () => {
    const r = new Repo({ now: NOW });
    const git = (c) => {
      const res = r.run(`git ${c}`);
      return res.lines;
    };
    r.commit('Base');
    git('checkout -b feature');
    for (const c of ['touch --new p.js tmp.js', 'git add p.js tmp.js', 'git commit -m "Add profile page"', 'git rm tmp.js', 'touch base.js', 'git add base.js', 'git commit -m "Drop the scratch file"', 'git checkout main']) assert.ok(r.run(c).ok, c);
    return { r, git, main: r.branches.get('main'), feature: r.branches.get('feature') };
  };
  {
    // avance rápido: main podría moverse, pero --squash no la mueve
    const { r, git, main, feature } = start270();
    assert.deepEqual(plain(git('merge --squash feature')), [`Updating ${main.slice(0, 7)}..${feature.slice(0, 7)}`, 'Fast-forward', 'Squash commit -- not updating HEAD']);
    assert.equal(r.headSha, main);
    assert.equal(r.merging, null, 'no queda una fusión abierta');
    assert.deepEqual(plain(git('status -s')), ['M  base.js', 'A  p.js'], 'lo que nació y se borró en la rama no llega');
    assert.equal(git('merge --abort')[0], 'fatal: There is no merge to abort (MERGE_HEAD missing).');
    // sin -m, el mensaje cuenta los commits de la rama
    assert.match(git('commit')[0], /^\[main [0-9a-f]{7}\] Squashed commit of the following:$/);
    const tip = r.commits.get(r.headSha);
    assert.deepEqual(plain(tip.parents), [main]);
    const [own, first] = r.log(feature);
    assert.equal(tip.message, ['Squashed commit of the following:', '', `commit ${own}`, 'Author: You', '', '    Drop the scratch file', '', `commit ${first}`, 'Author: You', '', '    Add profile page'].join('\n').replaceAll('Author: You', `Author: ${tip.author.name}`));
    // para git feature sigue sin fusionar: por eso branch -d se niega
    assert.equal(r.isAncestor(feature, r.headSha), false);
    assert.match(git('branch -d feature')[0], /not fully merged/);
    assert.equal(r.squash, null);
    assert.match(git('commit')[0], /Aborting commit due to empty commit message/, 'el mensaje vale una vez');
  }
  {
    // cada una por su lado, con -m; undo repone el mensaje
    const { r, git } = start270();
    r.commit('Fix');
    const before = r.headSha;
    assert.deepEqual(plain(git('merge --squash feature')), ['Automatic merge went well; stopped before committing as requested', 'Squash commit -- not updating HEAD']);
    assert.match(git('commit -m "Add profile page"')[0], /\] Add profile page$/);
    assert.deepEqual(plain(r.commits.get(r.headSha).parents), [before]);
    r.run('undo');
    assert.equal(r.headSha, before);
    assert.ok(r.squash);
    git('stash list');
    assert.ok(r.squash, 'mirar no lo olvida');
    // tirar lo preparado o cambiar de rama olvida el mensaje
    git('reset --hard');
    assert.equal(r.squash, null);
    git('merge --squash feature');
    git('stash');
    assert.equal(r.squash, null);
    assert.equal(git('merge --squash main')[0], 'Already up to date. (nothing to squash)');
    assert.equal(git('merge --squash --no-ff feature')[0], "fatal: options '--squash' and '--no-ff' cannot be used together");
  }
  {
    // con un choque: no hay fusión abierta, solo el archivo por resolver
    const { r, git } = start270();
    r.run('touch p.js');
    git('add p.js');
    git('commit -m Mine');
    const before = r.headSha;
    assert.deepEqual(plain(git('merge --squash feature')), ['Auto-merging p.js', 'CONFLICT (content): Merge conflict in p.js', 'Squash commit -- not updating HEAD', 'Automatic merge failed; fix conflicts and then commit the result.']);
    assert.deepEqual(plain(git('status')), ['On branch main', 'Changes to be committed:', '  (use "git restore --staged <file>..." to unstage)', '\tmodified:   base.js', 'Unmerged paths:', '  (use "git restore --staged <file>..." to unstage)', '  (use "git add <file>..." to mark resolution)', '\tboth modified:   p.js']);
    assert.match(git('commit -m x')[0], /^error: Committing is not possible because you have unmerged files\.$/);
    git('add p.js');
    assert.match(git('commit -m Resolved')[0], /\] Resolved$/);
    assert.deepEqual(plain(r.commits.get(r.headSha).parents), [before]);
    assert.equal(r.conflictMerges, 0);
  }
  {
    // con el choque sin resolver, ni --amend ni reset --soft pasan
    const { r, git } = start270();
    for (const c of ['touch p.js', 'git add p.js', 'git commit -m Mine', 'git merge --squash feature']) r.run(c);
    assert.match(git('commit --amend')[0], /^error: Committing is not possible because you have unmerged files\.$/);
    assert.equal(git('reset --soft HEAD~1')[0], 'fatal: Cannot do a soft reset in the middle of a merge.');
    assert.deepEqual(plain(r.conflicts), ['p.js']);
  }
  // checkout, aunque se quede en el mismo commit, olvida el mensaje como switch
  for (const c of ['checkout main', 'checkout -b otra', 'switch main']) {
    const { r, git } = start270();
    git('merge --squash feature');
    assert.ok(r.run(c).ok, c);
    assert.match(git('commit')[0], /Aborting commit due to empty commit message/, c);
  }
  {
    // el mensaje de varias líneas sale en una donde git lo dice en una
    const { r, git } = start270();
    assert.equal(git('merge --squash -m x feature')[1], 'Fast-forward (no commit created; -m option ignored)');
    git('commit');
    const said = 'Squashed commit of the following:';
    assert.equal(git('reset --hard HEAD')[0], `HEAD is now at ${r.headSha.slice(0, 7)} ${said}`);
    assert.equal(git('reflog')[0], `${r.headSha.slice(0, 7)} HEAD@{0}: commit: ${said}`);
    assert.equal(git('show --oneline -s').length, 1);
    assert.deepEqual(plain(git('show').filter((l) => /commit [0-9a-f]{40}/.test(l)).map((l) => l.slice(0, 11))), [`commit ${r.headSha.slice(0, 4)}`, '    commit ', '    commit '], 'show sangra el mensaje');
    git('revert HEAD');
    assert.equal(r.commits.get(r.headSha).message, `Revert "${said}"`);
  }
  {
    // no pisa un archivo sin seguir
    const { r, git, main } = start270();
    r.run('touch --new p.js');
    assert.deepEqual(plain(git('merge --squash feature')), ['error: The following untracked working tree files would be overwritten by merge:', '\tp.js', 'Please move or remove them before you merge.', 'Aborting']);
    assert.deepEqual([r.headSha, r.squash, r.staged.length], [main, null, 0]);
  }
});

test('el ejercicio de merge --squash se resuelve también si se rehízo lo preparado, y no con media rama', () => {
  const at = EXERCISES.findIndex((e) => e.id === 'squash');
  const play = (...lines) => {
    const r = start(at, NOW);
    for (const c of lines) assert.ok(r.run(c).ok, c);
    return EXERCISES[at].done(r);
  };
  assert.equal(play('merge --squash feature', 'stash', 'stash pop', 'add .', 'commit -m "Add profile page"'), true);
  assert.equal(play('merge --squash feature', 'commit', 'branch -D feature'), true);
  assert.equal(play('merge --squash feature'), false);
  assert.equal(play('merge --squash feature~1', 'commit -m "Add profile page"'), false);
  assert.equal(play('merge feature'), false);
});

test('cherry-pick --no-commit espera su commit y --abort lo cancela', () => {
  const r = start(EXERCISES.findIndex((e) => e.id === 'tagabort'), NOW);
  const main = r.branches.get('main');
  assert.equal(r.run('cherry-pick --abort').ok, false, 'sin nada a medias no hay qué cancelar');
  assert.ok(r.run('cherry-pick -n feature').ok);
  assert.equal(r.branches.get('main'), main, 'a medias no commitea');
  assert.match(r.run('status').lines.at(-1), /cherry-pick --abort/);
  assert.equal(r.run('checkout feature').ok, false, 'con un cherry-pick a medias no se cambia de rama');
  assert.equal(r.run('merge feature').ok, false);
  assert.equal(r.run('cherry-pick feature').ok, false);
  assert.ok(r.run('cherry-pick --abort').ok);
  assert.equal(r.picking, null);
  assert.equal(r.pickAborts, 1);
  assert.equal(r.branches.get('main'), main);
  // --continue lo confirma con el mensaje del commit copiado
  run(r, 'cherry-pick --no-commit feature');
  assert.match(r.run('cherry-pick --continue').lines[0], /Hotfix: escape the login URL/);
  assert.equal(r.picking, null);
  assert.notEqual(r.branches.get('main'), main);
  // el ejercicio no se resuelve sin borrar la etiqueta ni con el cherry-pick confirmado
  const a = start(EXERCISES.findIndex((e) => e.id === 'tagabort'), NOW);
  run(a, 'cherry-pick -n feature', 'cherry-pick --abort');
  assert.equal(EXERCISES.find((e) => e.id === 'tagabort').done(a), false, 'la etiqueta sigue');
  const b = start(EXERCISES.findIndex((e) => e.id === 'tagabort'), NOW);
  run(b, 'tag -d v2', 'cherry-pick feature');
  assert.equal(EXERCISES.find((e) => e.id === 'tagabort').done(b), false, 'confirmarlo no cuenta');
});

test('revert --no-commit espera su commit y --abort vuelve al estado de antes', () => {
  const r = start(EXERCISES.findIndex((e) => e.id === 'revert'), NOW);
  const main = r.branches.get('main');
  assert.equal(r.run('revert --abort').ok, false, 'sin nada a medias no hay qué cancelar');
  assert.ok(r.run('revert -n HEAD~1').ok);
  assert.equal(r.branches.get('main'), main, 'a medias no commitea');
  assert.match(r.run('status').lines.at(-1), /revert --abort/);
  assert.equal(r.run('checkout HEAD~2').ok, false, 'con un revert a medias no se cambia de rama');
  assert.equal(r.run('revert HEAD').ok, false);
  assert.ok(r.run('revert --abort').ok);
  assert.equal(r.picking, null);
  assert.equal(r.revertAborts, 1);
  assert.equal(r.pickAborts, 0);
  assert.equal(r.branches.get('main'), main);
  assert.match(r.run('status').lines.at(-1), /clean/);
  // --continue lo confirma con el mensaje de un revert
  run(r, 'revert --no-commit HEAD~1');
  assert.match(r.run('revert --continue').lines[0], /Revert "Break checkout totals"/);
  assert.equal(r.picking, null);
  assert.equal(r.log(r.branches.get('main')).length, r.log(main).length + 1);
});

test('rebase -i se detiene tras el primer commit y --abort deja la rama como estaba', () => {
  const r = start(EXERCISES.findIndex((e) => e.id === 'rebase'), NOW);
  run(r, 'checkout feature');
  const feature = r.branches.get('feature');
  const log = r.log(feature);
  assert.equal(r.run('rebase --abort').ok, false, 'sin rebase a medias no hay qué cancelar');
  const res = r.run('rebase -i main');
  assert.ok(res.ok);
  assert.match(res.lines[0], /Stopped at/);
  assert.equal(r.branches.get('feature'), feature, 'la rama no se mueve hasta terminar');
  assert.equal(r.head.branch, undefined, 'HEAD queda desprendido');
  assert.match(r.run('status').lines.join('\n'), /rebase --abort/);
  for (const c of ['checkout main', 'merge main', 'reset --hard HEAD~1', 'rebase main', 'cherry-pick main']) {
    assert.equal(r.run(c).ok, false, `${c} se niega con un rebase a medias`);
  }
  assert.ok(r.run('rebase --abort').ok);
  assert.equal(r.rebasing, null);
  assert.equal(r.rebaseAborts, 1);
  assert.equal(r.head.branch, 'feature');
  assert.deepEqual(r.log(r.branches.get('feature')), log, 'la historia es la de antes');
  // --continue repite el resto y deja la rama rebasada
  run(r, 'rebase --interactive main');
  assert.ok(r.run('rebase --continue').ok);
  assert.equal(r.rebasing, null);
  assert.equal(r.head.branch, 'feature');
  assert.ok(r.isAncestor(r.branches.get('main'), r.branches.get('feature')));
  assert.equal(EXERCISES.find((e) => e.id === 'rebase').done(r), true);
});

test('reflog recuerda dónde estuvo HEAD y deja recuperar un commit tras reset --hard', () => {
  const r = fresh();
  assert.equal(r.run('reflog').ok, true);
  run(r, 'commit -m "Add search"', 'commit -m "Add filters"');
  const lost = r.headSha;
  assert.ok(r.run('reset --hard HEAD~2').ok);
  assert.ok(!r.log(r.headSha).includes(lost), 'el reset soltó los dos commits');
  const lines = r.run('reflog').lines;
  assert.match(lines[0], /^[0-9a-f]{7} HEAD@\{0\}: reset: moving to HEAD~2$/);
  assert.match(lines[1], new RegExp(`^${lost.slice(0, 7)} HEAD@\\{1\\}: commit: Add filters$`));
  assert.equal(r.resolve('HEAD@{1}'), lost);
  assert.equal(r.resolve('HEAD@{99}'), null);
  assert.equal(r.run('reset --hard HEAD@{99}').ok, false);
  assert.ok(r.run('reset --hard HEAD@{1}').ok);
  assert.equal(r.headSha, lost, 'el commit volvió');
  assert.equal(r.run('reflog show HEAD').ok, true);
  assert.equal(r.run('reflog expire').ok, false);
});

test('reflog anota el cambio de rama y reset --mixed deja los cambios sin commit', () => {
  const r = fresh();
  run(r, 'branch feature', 'checkout feature');
  assert.match(r.run('reflog').lines[0], /HEAD@\{0\}: checkout: moving from main to feature$/);
  run(r, 'commit -m "Wip"', 'touch a.js');
  const res = r.run('reset --mixed HEAD~1');
  assert.ok(res.ok);
  assert.deepEqual(plain(res.lines), ['Unstaged changes after reset:', 'M\ta.js']);
  assert.deepEqual(plain(r.work), ['a.js'], 'los cambios sin commit siguen ahí');
  assert.equal(r.run('reset --soft --hard HEAD').ok, false, 'los modos no se mezclan');
  assert.ok(r.run('reset --hard').ok);
  assert.deepEqual(plain(r.work), []);
});

test('add, restore --staged y clean: preparar, sacar y borrar lo que git no sigue', () => {
  const r = fresh();
  run(r, 'touch a.txt', 'touch --new n.txt');
  assert.match(plain(r.run('status').lines).join('\n'), /Untracked files:[\s\S]*n\.txt/);
  assert.equal(r.run('add nope.txt').ok, false);
  assert.ok(r.run('add .').ok);
  const st = plain(r.run('status').lines).join('\n');
  assert.match(st, /Changes to be committed:/);
  assert.match(st, /modified:   a\.txt/);
  assert.match(st, /new file:   n\.txt/);
  assert.equal(r.run('rebase main').ok, false, 'lo preparado también bloquea el rebase');
  assert.equal(r.run('restore --staged nope.txt').ok, false);
  assert.ok(r.run('restore --staged n.txt').ok);
  assert.equal(r.staged.map((s) => s.file).join(), 'a.txt');
  assert.equal(r.untracked.join(), 'n.txt', 'lo nuevo vuelve a «sin seguir»');
  assert.ok(r.run('restore --staged .').ok);
  assert.equal(r.work.join(), 'a.txt', 'lo cambiado vuelve a «sin preparar»');
  // clean pide -f y no toca lo cambiado
  const refuse = r.run('clean');
  assert.equal(refuse.ok, false);
  assert.match(refuse.lines[0], /requireForce/);
  assert.deepEqual(plain(r.run('clean -n').lines), ['Would remove n.txt']);
  assert.equal(r.untracked.length, 1, '-n no borra');
  assert.deepEqual(plain(r.run('clean -f').lines), ['Removing n.txt']);
  assert.equal(r.untracked.length, 0);
  assert.equal(r.work.join(), 'a.txt');
  // commit se lleva lo preparado y deja lo sin seguir; stash guarda lo preparado y reset --hard lo tira
  run(r, 'touch --new k.txt', 'add a.txt', 'stash');
  assert.equal(r.dirty().length, 0);
  run(r, 'stash pop');
  assert.equal(r.work.join(), 'a.txt');
  run(r, 'add a.txt', 'reset');
  assert.equal(r.work.join(), 'a.txt', 'reset mixto saca lo preparado');
  run(r, 'add a.txt', 'reset --hard');
  assert.equal(r.dirty().length, 0);
  assert.equal(r.untracked.join(), 'k.txt');
});

test('el ejercicio de limpiar no se da por resuelto con el atajo equivocado', () => {
  const ex = EXERCISES.find((e) => e.id === 'clean');
  const i = EXERCISES.indexOf(ex);
  const hard = start(i, NOW);
  run(hard, 'reset --hard', 'clean -f');
  assert.equal(ex.done(hard), false, 'reset --hard tira también el cambio de app.js');
  const noClean = start(i, NOW);
  run(noClean, 'restore --staged debug.log');
  assert.equal(ex.done(noClean), false, 'sin clean -f quedan archivos sin seguir');
  const committed = start(i, NOW);
  run(committed, 'restore --staged debug.log', 'clean -f', 'commit -am "x"');
  assert.equal(ex.done(committed), false, 'un commit de más no es la solución');
});

test('commit guarda solo lo preparado; con -a, todo lo cambiado (nunca lo sin seguir)', () => {
  const r = fresh();
  const tip = r.headSha;
  run(r, 'touch a.txt b.txt', 'touch --new n.txt');
  // sin nada preparado no hay commit: git dice que falta add o -a
  const refused = r.run('commit -m "Nada preparado"');
  assert.equal(refused.ok, false);
  assert.match(refused.lines[0], /no changes added to commit \(use "git add" and\/or "git commit -a"\)/);
  assert.equal(r.headSha, tip, 'no se hizo ningún commit');
  // con a.txt preparado, el commit se lleva solo a.txt y b.txt sigue cambiado
  run(r, 'add a.txt');
  const res = r.run('commit -m "Solo a"');
  assert.ok(res.ok && res.changed);
  assert.deepEqual(plain(res.lines.slice(1)), [' 1 file changed']);
  assert.deepEqual(plain(r.commits.get(r.headSha).files), ['a.txt']);
  assert.deepEqual(plain(r.work), ['b.txt']);
  assert.deepEqual(plain(r.untracked), ['n.txt']);
  assert.deepEqual(plain(r.run('status').lines), ['On branch main', "Your branch is ahead of 'origin/main' by 1 commit.", '  (use "git push" to publish your local commits)', 'Changes not staged for commit:', '\tmodified:   b.txt', 'Untracked files:', '\tn.txt']);
  // un archivo preparado y cambiado otra vez: entra lo preparado y el cambio nuevo queda sin preparar
  run(r, 'add b.txt', 'touch b.txt', 'commit -m "b preparado"');
  assert.deepEqual(plain(r.work), ['b.txt']);
  // -a (y -am) se lleva lo cambiado pero no lo sin seguir
  run(r, 'touch c.txt');
  assert.ok(r.run('commit -am "Todo"').ok);
  assert.deepEqual(plain(r.commits.get(r.headSha).files), ['b.txt', 'c.txt']);
  assert.deepEqual(plain(r.work), []);
  assert.deepEqual(plain(r.untracked), ['n.txt']);
  // un archivo nuevo entra solo con add; con el árbol limpio el commit sigue pudiendo ir vacío
  run(r, 'add n.txt');
  assert.ok(r.run('commit -a -m "Nuevo"').ok);
  assert.deepEqual(plain(r.commits.get(r.headSha).files), ['n.txt']);
  assert.ok(r.run('commit -m "Vacío"').ok);
  assert.equal(r.commits.get(r.headSha).files, undefined);  // -m "-am" es un mensaje, no la bandera
  assert.equal(r.run('commit -m -am').ok, true);
  assert.equal(r.commits.get(r.headSha).message, '-am');
  // cherry-pick --continue, como commit, deja fuera lo cambiado después del --no-commit
  run(r, 'checkout -b f', 'commit -m p', 'checkout main', 'cherry-pick f --no-commit', 'touch x.txt');
  assert.ok(r.run('cherry-pick --continue').ok);
  assert.deepEqual(plain(r.work), ['x.txt']);
});

test('el ejercicio de commit parcial no se resuelve con commit -a ni sin add', () => {
  const i = EXERCISES.findIndex((e) => e.id === 'stage');
  const ex = EXERCISES[i];
  const all = start(i, NOW);
  run(all, 'commit -am "Fix login"');
  assert.equal(ex.done(all), false, '-a se lleva también debug.js');
  const noAdd = start(i, NOW);
  assert.equal(noAdd.run('commit -m "Fix login"').ok, false);
  assert.equal(ex.done(noAdd), false, 'sin add no hay commit');
  const both = start(i, NOW);
  run(both, 'add .', 'commit -m "Fix login"');
  assert.equal(ex.done(both), false, 'add . prepara los dos');
  const restored = start(i, NOW);
  run(restored, 'restore debug.js', 'commit -am "Fix login"', 'touch debug.js');
  assert.equal(ex.done(restored), false, 'sin add no vale, aunque el estado final se parezca');
  const fixed = start(i, NOW);
  run(fixed, 'add .', 'restore --staged debug.js', 'commit -m "Fix login"');
  assert.equal(ex.done(fixed), true, 'sacar debug.js de lo preparado también vale');
});

test('add -u prepara solo lo cambiado que git sigue; add . también lo sin seguir', () => {
  const u = fresh();
  run(u, 'touch a.txt', 'touch --new n.txt');
  assert.ok(u.run('add -u').ok);
  assert.deepEqual(plain(u.staged), [{ file: 'a.txt', isNew: false }], '-u prepara el cambiado');
  assert.deepEqual(plain(u.untracked), ['n.txt'], 'lo sin seguir queda fuera');
  assert.deepEqual(plain(u.work), []);
  const st = plain(u.run('status').lines).join('\n');
  assert.match(st, /Changes to be committed:[\s\S]*modified:   a\.txt/);
  assert.match(st, /Untracked files:[\s\S]*n\.txt/);
  assert.doesNotMatch(st, /new file:/);
  // el commit lleva solo a.txt; n.txt sigue sin seguir
  run(u, 'commit -m "solo a"');
  assert.equal(u.untracked.join(), 'n.txt');
  assert.equal(u.staged.length, 0);

  const dot = fresh();
  run(dot, 'touch a.txt', 'touch --new n.txt', 'add .');
  assert.deepEqual(plain(dot.staged.map((s) => s.file).sort()), ['a.txt', 'n.txt'], 'add . prepara los dos');
  assert.equal(dot.untracked.length, 0);

  // --update es lo mismo; con rutas, solo las cambiadas que git sigue
  const long = fresh();
  run(long, 'touch a.txt', 'touch b.txt', 'touch --new n.txt');
  assert.ok(long.run('add --update b.txt n.txt').ok, 'un archivo sin seguir con -u no es un error');
  assert.deepEqual(plain(long.staged.map((s) => s.file)), ['b.txt']);
  assert.deepEqual(plain(long.work), ['a.txt']);
  assert.deepEqual(plain(long.untracked), ['n.txt']);
  assert.equal(long.run('add -u nope.txt').ok, false, 'una ruta que no existe sí');
  assert.ok(long.run('add -u .').ok);
  assert.deepEqual(plain(long.staged.map((s) => s.file)), ['b.txt', 'a.txt']);
  assert.deepEqual(plain(long.untracked), ['n.txt']);
  // sin nada cambiado, -u no prepara nada ni falla
  const clean = fresh();
  assert.ok(clean.run('add -u').ok);
  assert.equal(clean.staged.length, 0);
  assert.match(plain(clean.run('help').lines).join('\n'), /add -u/);
});

test('add se niega con las banderas que no conoce, como git, sin preparar nada', () => {
  // add -n (--dry-run) y add -p preparaban todo en silencio: quien quería solo mirar la lista se encontraba todo preparado
  for (const cmd of ['add -n .', 'add --dry-run .', 'add -p', 'add -p a.txt', 'add -An', 'add --intent-to-add n.txt']) {
    const r = fresh();
    run(r, 'touch a.txt', 'touch --new n.txt');
    const out = r.run(cmd);
    assert.equal(out.ok, false, `${cmd} tendría que fallar`);
    assert.match(plain(out.lines).join('\n'), /^error: unknown (switch|option) `/, cmd);
    assert.match(plain(out.lines).join('\n'), /usage: add /, `${cmd} muestra cómo se usa`);
    assert.equal(r.staged.length, 0, `${cmd} no prepara nada`);
    assert.deepEqual(plain(r.work), ['a.txt'], cmd);
    assert.deepEqual(plain(r.untracked), ['n.txt'], cmd);
  }
  // las que conoce siguen igual, también juntas y con -- antes de las rutas
  for (const cmd of ['add -u', 'add --update', 'add -A', 'add --all', 'add -Au', 'add -- a.txt', 'add -A -- .']) {
    const r = fresh();
    run(r, 'touch a.txt', 'touch --new n.txt');
    const out = r.run(cmd);
    if (cmd === 'add -Au') assert.match(plain(out.lines).join('\n'), /cannot be used together/, cmd);
    else assert.ok(out.ok, cmd);
  }
  // después de -- lo que empieza con - es una ruta, no una bandera (revisión de la iteración 343)
  for (const cmd of ['add -- -u', 'add -- -n']) {
    const r = fresh();
    run(r, 'touch a.txt', 'touch --new n.txt');
    const out = r.run(cmd);
    assert.equal(out.ok, false, cmd);
    assert.match(plain(out.lines).join('\n'), /pathspec '-[un]' did not match any files/, cmd);
    assert.equal(r.staged.length, 0, `${cmd} no prepara nada`);
  }
});

test('add -A prepara todo: lo cambiado y lo sin seguir, como add . y a diferencia de add -u', () => {
  const setup = (cmd) => {
    const r = fresh();
    run(r, 'touch a.txt', 'touch --new n.txt');
    assert.ok(r.run(cmd).ok, cmd);
    return r;
  };
  const files = (r) => plain(r.staged.map((s) => s.file).sort());
  const all = setup('add -A');
  assert.deepEqual(files(all), ['a.txt', 'n.txt'], '-A prepara los dos');
  assert.deepEqual(plain(all.staged.find((s) => s.file === 'n.txt')), { file: 'n.txt', isNew: true }, 'n.txt entra como archivo nuevo');
  assert.equal(all.untracked.length, 0);
  assert.equal(all.work.length, 0);
  assert.match(plain(all.run('status').lines).join('\n'), /new file:   n\.txt/);
  assert.deepEqual(files(setup('add --all')), ['a.txt', 'n.txt'], '--all es lo mismo');
  assert.deepEqual(files(setup('add .')), files(all), 'igual que add .');
  const u = setup('add -u');
  assert.deepEqual(files(u), ['a.txt'], 'add -u deja fuera n.txt');
  assert.deepEqual(plain(u.untracked), ['n.txt']);
  // el commit tras -A se lleva los dos
  run(all, 'commit -m "todo"');
  assert.equal(all.staged.length + all.untracked.length + all.work.length, 0);

  // con rutas, solo esas; -A y -u juntos se niegan como git
  const some = fresh();
  run(some, 'touch a.txt', 'touch b.txt', 'touch --new n.txt');
  assert.ok(some.run('add -A n.txt').ok);
  assert.deepEqual(plain(some.staged.map((s) => s.file)), ['n.txt']);
  assert.deepEqual(plain(some.work.sort()), ['a.txt', 'b.txt']);
  assert.equal(some.run('add -A nope.txt').ok, false, 'una ruta que no existe es un error');
  const both = some.run('add -A -u');
  assert.equal(both.ok, false);
  assert.match(plain(both.lines).join('\n'), /'-A' and '-u' cannot be used together/);
  for (const c of ['add -Au', 'add -uA']) assert.match(plain(some.run(c).lines).join('\n'), /cannot be used together/, `${c} son dos banderas`);
  // preparado y cambiado otra vez: add -A (y add .) prepara también el cambio nuevo
  const again = fresh();
  run(again, 'touch a.txt', 'add a.txt', 'touch a.txt', 'add -A');
  assert.deepEqual(plain(again.work), [], 'el cambio nuevo queda preparado');
  assert.deepEqual(plain(again.staged.map((s) => s.file)), ['a.txt'], 'sin duplicarlo');
  const againDot = fresh();
  run(againDot, 'touch a.txt', 'add a.txt', 'touch a.txt', 'add .');
  assert.deepEqual(plain(againDot.work), []);
  // sin nada que preparar, -A no falla
  const clean = fresh();
  assert.ok(clean.run('add -A').ok);
  assert.equal(clean.staged.length, 0);
  assert.match(plain(clean.run('help').lines).join('\n'), /add -A/);
});

test('stash -u aparta también los archivos sin seguir y pop los devuelve; sin -u se quedan', () => {
  const r = fresh();
  run(r, 'touch --new tmp.txt');
  assert.match(r.run('stash').lines[0], /No local changes/, 'sin -u un archivo sin seguir no cuenta');
  assert.match(r.run('stash -u').lines[0], /^Saved working directory/);
  assert.deepEqual(plain(r.untracked), []);
  assert.match(r.run('status').lines.join('\n'), /nothing to commit, working tree clean/);
  run(r, 'stash pop');
  assert.deepEqual(plain(r.untracked), ['tmp.txt']);
  assert.equal(r.stashes.length, 0);

  run(r, 'touch app.js');
  assert.match(r.run('stash').lines[0], /^Saved/);
  assert.deepEqual(plain(r.untracked), ['tmp.txt'], 'sin -u el archivo nuevo se queda');
  run(r, 'stash pop');
  assert.deepEqual(plain(r.work), ['app.js']);

  run(r, 'stash --include-untracked');
  assert.deepEqual(plain(r.untracked), []);
  assert.deepEqual(plain(r.work), []);
  run(r, 'stash pop stash@{0}');
  assert.deepEqual(plain(r.untracked), ['tmp.txt']);
  assert.deepEqual(plain(r.work), ['app.js']);

  run(r, 'stash push -u -m "con nuevos"');
  assert.match(r.run('stash list').lines[0], /^stash@\{0\}: On main: con nuevos$/);
  run(r, 'touch --new tmp.txt');
  const clash = r.run('stash apply');
  assert.equal(clash.ok, false);
  assert.match(clash.lines.join('\n'), /tmp\.txt already exists, no checkout/);
  assert.equal(r.stashes.length, 1);
});

/* rm y mv: git rm prepara el borrado, git mv el renombre, y lo hecho a mano (sin git) lo prepara add -A */
const status = (r) => plain(r.run('status').lines);
/* lo de status bajo su cabecera: «On branch …» y, si la rama sigue a origin, su adelanto o atraso */
const body = (r) => status(r).slice(1 + r.trackingLines().length);
const last = (r) => r.commits.get(r.headSha);

test('git rm borra un archivo que git sigue, deja el borrado preparado y el commit lo guarda', () => {
  const r = fresh();
  run(r, 'touch app.js', 'add app.js', 'commit -m "Add app"');
  const res = r.run('git rm app.js');
  assert.ok(res.ok, res.lines.join('\n'));
  assert.deepEqual(plain(res.lines), ["rm 'app.js'"]);
  assert.deepEqual(status(r), ['On branch main', "Your branch is ahead of 'origin/main' by 1 commit.", '  (use "git push" to publish your local commits)', 'Changes to be committed:', '  (use "git restore --staged <file>..." to unstage)', '\tdeleted:    app.js']);
  const c = r.run('commit -m "Drop app"');
  assert.ok(c.ok);
  assert.deepEqual(plain(c.lines.slice(1)), [' 1 file changed']);
  assert.deepEqual(plain(last(r).removed), ['app.js']);
  assert.equal(last(r).files, undefined, 'un borrado no es un archivo cambiado');
  assert.deepEqual(body(r), ['nothing to commit, working tree clean']);
  // ya no existe: otro rm (con o sin git) falla, y touch lo crea como archivo nuevo sin seguir
  assert.match(r.run('git rm app.js').lines[0], /pathspec 'app\.js' did not match any files/);
  assert.match(r.run('rm app.js').lines[0], /cannot remove 'app\.js'/);
  run(r, 'touch app.js');
  assert.deepEqual(plain(r.untracked), ['app.js']);
});

test('git rm se niega con cambios sin commit (salvo -f) y git rm --cached deja el archivo, sin seguir', () => {
  const r = fresh();
  run(r, 'touch a.txt');
  const local = r.run('git rm a.txt');
  assert.equal(local.ok, false);
  assert.match(local.lines.join('\n'), /has local modifications:\n {4}a\.txt\n\(use --cached to keep the file, or -f to force removal\)/);
  run(r, 'add a.txt');
  assert.match(r.run('git rm a.txt').lines.join('\n'), /changes staged in the index/);
  assert.equal(r.staged.length, 1, 'al negarse no toca nada');
  // --cached: sale del índice, el archivo se queda sin seguir
  const cached = r.run('git rm --cached a.txt');
  assert.ok(cached.ok, cached.lines.join('\n'));
  assert.deepEqual(status(r), ['On branch main', "Your branch is up to date with 'origin/main'.", 'Changes to be committed:', '  (use "git restore --staged <file>..." to unstage)', '\tdeleted:    a.txt', 'Untracked files:', '\ta.txt']);
  run(r, 'commit -m "Stop tracking a"');
  assert.deepEqual(plain(last(r).removed), ['a.txt']);
  assert.deepEqual(plain(r.untracked), ['a.txt'], 'tras el commit sigue ahí, sin seguir');
  // -f borra aunque haya cambios
  const f = fresh();
  run(f, 'touch b.txt');
  assert.ok(f.run('git rm -f b.txt').ok);
  assert.deepEqual(plain(f.work), []);
  assert.deepEqual(plain(f.staged), [{ file: 'b.txt', gone: true }]);
  // un archivo nuevo preparado y borrado con -f desaparece sin dejar borrado que preparar
  const n = fresh();
  run(n, 'touch --new n.txt', 'add n.txt', 'git rm -f n.txt');
  assert.deepEqual(body(n), ['nothing to commit, working tree clean']);
  // restore --staged deshace un rm --cached: el archivo vuelve a seguirse
  const back = fresh();
  run(back, 'git rm --cached c.txt', 'restore --staged c.txt');
  assert.deepEqual(body(back), ['nothing to commit, working tree clean']);
  // un archivo sin seguir no está en el índice
  const u = fresh();
  run(u, 'touch --new tmp.txt');
  assert.match(u.run('git rm tmp.txt').lines[0], /pathspec 'tmp\.txt' did not match any files/);
});

test('git mv renombra preparado, con los cambios del archivo, y el commit lo guarda como un archivo', () => {
  const r = fresh();
  run(r, 'touch old.js', 'add old.js', 'commit -m "Add old"');
  const res = r.run('git mv old.js new.js');
  assert.ok(res.ok, res.lines.join('\n'));
  assert.deepEqual(status(r), ['On branch main', "Your branch is ahead of 'origin/main' by 1 commit.", '  (use "git push" to publish your local commits)', 'Changes to be committed:', '  (use "git restore --staged <file>..." to unstage)', '\trenamed:    old.js -> new.js']);
  const c = r.run('commit -m "Rename old to new"');
  assert.deepEqual(plain(c.lines.slice(1)), [' 1 file changed']);
  assert.deepEqual(plain(last(r).files), ['new.js']);
  assert.deepEqual(plain(last(r).removed), ['old.js']);
  // el viejo ya no existe y el nuevo sí: mover otra vez el viejo falla, y sobre el nuevo también
  assert.match(r.run('git mv old.js x.js').lines[0], /bad source/);
  run(r, 'touch other.js', 'add other.js', 'commit -m "Add other"');
  assert.match(r.run('git mv other.js new.js').lines[0], /destination exists, source=other\.js, destination=new\.js/);
  // un archivo cambiado se lleva sus cambios: queda renombrado y cambiado sin preparar
  run(r, 'touch other.js', 'git mv other.js renamed.js');
  assert.deepEqual(body(r), ['Changes to be committed:', '  (use "git restore --staged <file>..." to unstage)', '\trenamed:    other.js -> renamed.js', 'Changes not staged for commit:', '\tmodified:   renamed.js']);
  // un archivo sin seguir no se puede mover con git
  run(r, 'touch --new tmp.txt');
  assert.match(r.run('git mv tmp.txt t.txt').lines[0], /not under version control/);
});

test('rm y mv sin git solo tocan el árbol; add -A (y add ., add -u) preparan los borrados y el renombre', () => {
  const r = fresh();
  run(r, 'touch a.js', 'touch b.js', 'add .', 'commit -m "Add a and b"');
  run(r, 'rm a.js');
  assert.deepEqual(status(r), ['On branch main', "Your branch is ahead of 'origin/main' by 1 commit.", '  (use "git push" to publish your local commits)', 'Changes not staged for commit:', '\tdeleted:    a.js']);
  // como en git, un commit sin nada preparado se niega y muestra el borrado
  const no = r.run('commit -m "x"');
  assert.equal(no.ok, false);
  assert.match(no.lines.join('\n'), /deleted: {4}a\.js/);
  // mv a mano: el viejo borrado y el nuevo sin seguir
  run(r, 'mv b.js c.js');
  assert.deepEqual(body(r), ['Changes not staged for commit:', '\tdeleted:    a.js', '\tdeleted:    b.js', 'Untracked files:', '\tc.js']);
  // add -A prepara el borrado y ve el mv como un renombre
  run(r, 'add -A');
  assert.deepEqual(body(r), ['Changes to be committed:', '  (use "git restore --staged <file>..." to unstage)', '\tdeleted:    a.js', '\trenamed:    b.js -> c.js']);
  run(r, 'commit -m "Clean up"');
  assert.deepEqual(plain(last(r).removed.sort()), ['a.js', 'b.js']);
  assert.deepEqual(plain(last(r).files), ['c.js']);
  // add -u y add <archivo> también preparan un borrado a mano; commit -a se lo lleva sin add
  for (const cmd of ['add -u', 'add d.js', 'add .']) {
    const x = fresh();
    run(x, 'rm d.js', cmd);
    assert.deepEqual(plain(x.staged), [{ file: 'd.js', gone: true }], cmd);
  }
  const a = fresh();
  run(a, 'rm d.js', 'commit -am "Drop d"');
  assert.deepEqual(plain(last(a).removed), ['d.js']);
  // restore devuelve un archivo borrado a mano; reset --hard tira el borrado preparado
  const back = fresh();
  run(back, 'rm d.js', 'restore d.js');
  assert.deepEqual(body(back), ['nothing to commit, working tree clean']);
  const hard = fresh();
  run(hard, 'git rm --cached d.js', 'rm e.js', 'reset --hard');
  assert.deepEqual(body(hard), ['nothing to commit, working tree clean']);
  // un borrado a mano es un cambio sin commit: checkout se niega y stash lo aparta y lo devuelve borrado
  const st = fresh();
  run(st, 'checkout -b other', 'commit -m "Other"', 'checkout main', 'rm d.js');
  assert.equal(st.run('checkout other').ok, false);
  run(st, 'stash');
  assert.deepEqual(body(st), ['nothing to commit, working tree clean']);
  run(st, 'stash pop');
  assert.deepEqual(plain(st.deleted), ['d.js']);
  // rm a mano de un archivo sin seguir lo borra del todo
  const tmp = fresh();
  run(tmp, 'touch --new tmp.txt', 'rm tmp.txt');
  assert.deepEqual(body(tmp), ['nothing to commit, working tree clean']);
});

test('rm y mv: deshacer con add, ida y vuelta, amend, rebase, cherry-pick y stash dejan el estado coherente', () => {
  const clean = ['nothing to commit, working tree clean'];
  // add tras rm --cached lo vuelve a seguir
  for (const cmd of ['add a.txt', 'add .', 'add -A']) {
    const r = fresh();
    run(r, 'git rm --cached a.txt', cmd);
    assert.deepEqual(body(r), clean, cmd);
  }
  // git mv y mv de ida y vuelta: nada que preparar
  const g = fresh();
  run(g, 'git mv a.txt b.txt', 'git mv b.txt a.txt');
  assert.deepEqual(body(g), clean);
  const m = fresh();
  run(m, 'mv a.txt b.txt', 'mv b.txt a.txt');
  assert.deepEqual(body(m), clean);
  // amend que borra lo que creó el mismo commit: el commit no lo deja a la vez creado y borrado
  const a = fresh();
  run(a, 'touch x', 'add x', 'commit -m c', 'git rm x', 'commit --amend -m c2');
  assert.equal(last(a).files, undefined);
  assert.deepEqual(plain(last(a).removed), ['x']);
  assert.equal(a.exists('x'), false);
  // rebase y cherry-pick se llevan el borrado: el archivo no revive
  const rb = fresh();
  run(rb, 'checkout -b f', 'git rm a.txt', 'commit -m del', 'checkout main', 'touch m', 'commit -am m', 'checkout f', 'rebase main');
  assert.match(rb.run('git rm a.txt').lines[0], /did not match any files/);
  const cp = fresh();
  run(cp, 'checkout -b f', 'git rm a.txt', 'commit -m del', 'checkout main', 'cherry-pick f');
  assert.match(cp.run('git rm a.txt').lines[0], /did not match any files/);
  // stash de un rm --cached deja el árbol limpio (el índice vuelve como estaba)
  const st = fresh();
  run(st, 'git rm --cached a.txt', 'stash');
  assert.deepEqual(body(st), clean);
  // git rm -r . sin archivos conocidos avisa en vez de no hacer nada
  assert.equal(fresh().run('git rm -r .').ok, false);
});

test('clean con rutas, patrones, -d, -e, -q y banderas juntas', () => {
  const r = fresh();
  run(r, 'touch --new keep.js', 'touch --new a.tmp', 'touch --new docs/b.tmp', 'touch --new build/out.js', 'touch --new build/sub/map.js');
  // status muestra la carpeta que git no sigue entera, como git
  const st = plain(r.run('status').lines);
  assert.deepEqual(st.slice(st.indexOf('Untracked files:') + 1), ['\tkeep.js', '\ta.tmp', '\tdocs/', '\tbuild/']);
  // sin -d, lo que vive en una carpeta sin seguir no se toca
  assert.deepEqual(plain(r.run('clean -n').lines), ['Would remove a.tmp', 'Would remove keep.js']);
  // banderas juntas, y la carpeta se lista una vez
  assert.deepEqual(plain(r.run('clean -nd').lines), ['Would remove a.tmp', 'Would remove build/', 'Would remove docs/', 'Would remove keep.js']);
  assert.deepEqual(plain(r.run('clean -dn -e keep.js -e build').lines), ['Would remove a.tmp', 'Would remove docs/']);
  // -e con un patrón vale en cualquier carpeta; si deja algo de la carpeta, se borran sus archivos uno a uno
  assert.deepEqual(plain(r.run('clean -nd --exclude=map.js').lines), ['Would remove a.tmp', 'Would remove build/out.js', 'Would remove docs/', 'Would remove keep.js']);
  assert.deepEqual(plain(r.run('clean -nde*.tmp').lines), ['Would remove build/', 'Would remove keep.js']);
  // con rutas, -d no hace falta: el patrón cruza carpetas, como una ruta de git
  assert.deepEqual(plain(r.run(`clean -n '*.tmp'`).lines), ['Would remove a.tmp', 'Would remove docs/b.tmp']);
  // una ruta que cubre la carpeta entera la borra como carpeta, con -d o sin él, como git
  assert.deepEqual(plain(r.run('clean -n build/').lines), ['Would remove build/']);
  assert.deepEqual(plain(r.run('clean -n build').lines), ['Would remove build/']);
  assert.deepEqual(plain(r.run('clean -n build/sub').lines), ['Would remove build/sub/map.js']);
  assert.deepEqual(plain(r.run('clean -n -- nada.txt').lines), []);
  assert.equal(r.untracked.length, 5, '-n no borra nada');
  // -f con un patrón borra solo eso
  assert.deepEqual(plain(r.run('clean -f *.tmp').lines), ['Removing a.tmp', 'Removing docs/b.tmp']);
  assert.equal(r.cleans, 1);
  // -q no dice nada pero borra
  assert.deepEqual(plain(r.run('clean -fdq -e keep.js').lines), []);
  assert.deepEqual(plain(r.untracked), ['keep.js']);
  assert.equal(r.cleans, 2);
  // los errores de git, sin tocar nada
  assert.match(r.run('clean -d').lines[0], /requireForce/);
  assert.match(r.run('clean -i').lines[0], /interactive/);
  assert.match(r.run('clean -fz').lines[0], /unknown switch `z'/);
  assert.match(r.run('clean --everything').lines[0], /unknown option/);
  assert.match(r.run('clean -f -e').lines[0], /requires a value/);
  assert.match(r.run('clean -fxX').lines[0], /cannot be used together/);
  // -x no cambia nada (sin .gitignore) y -X no borra nada (no hay nada ignorado)
  assert.deepEqual(plain(r.run('clean -nx').lines), ['Would remove keep.js']);
  assert.deepEqual(plain(r.run('clean -fX').lines), []);
  assert.equal(r.cleans, 2, 'un clean que no borró nada no cuenta');
  assert.deepEqual(plain(r.untracked), ['keep.js']);
});

test('clean -d no toma por carpeta sin seguir una que git sigue', () => {
  const r = fresh();
  // src/app.js va en un commit: src/ es una carpeta seguida, y lo nuevo de adentro se borra sin -d
  run(r, 'touch --new src/app.js', 'add .', 'commit -m "Add app"', 'touch --new src/tmp.js', 'touch --new lib/x.js');
  const st = plain(r.run('status').lines);
  assert.deepEqual(st.slice(st.indexOf('Untracked files:') + 1), ['\tsrc/tmp.js', '\tlib/']);
  assert.deepEqual(plain(r.run('clean -f').lines), ['Removing src/tmp.js']);
  // lo preparado o cambiado dentro de una carpeta tampoco la vuelve «sin seguir»
  run(r, 'touch --new web/a.js', 'touch --new web/b.js', 'add web/a.js');
  assert.deepEqual(plain(r.run('clean -nd').lines), ['Would remove lib/', 'Would remove web/b.js']);
  assert.ok(r.run('clean -fd').ok);
  assert.deepEqual(plain(r.untracked), []);
  assert.equal(r.staged.map((s) => s.file).join(), 'web/a.js', 'lo preparado no se toca');
});

test('add acepta la carpeta sin seguir tal como la muestra status', () => {
  const r = fresh();
  run(r, 'touch --new build/out.js', 'touch --new build/sub/map.js', 'touch --new keep.js');
  assert.ok(plain(r.run('status').lines).includes('\tbuild/'));
  assert.ok(r.run('add build/').ok);
  assert.deepEqual(plain(r.staged.map((s) => s.file).sort()), ['build/out.js', 'build/sub/map.js']);
  assert.deepEqual(plain(r.untracked), ['keep.js']);
  assert.ok(r.run('restore --staged build/out.js').ok);
  assert.ok(r.run('add build').ok, 'sin la barra también');
  assert.equal(r.run('add nada/').ok, false, 'una carpeta que no existe sigue fallando');
});

test('stash push <ruta> (ítem 289) aparta solo eso y deja el resto como estaba, como git', () => {
  const at = () => {
    const r = fresh();
    run(r, 'touch --new a', 'touch --new b', 'touch --new src/x', 'touch --new src/y', 'add .', 'commit -m base');
    return r;
  };
  const left = (r) => plain(r.shortStatus());
  // [antes, comando, lo que queda (status -s), lo que guarda (show --name-status -u)]: lo que dio git 2.43
  for (const [before, cmd, status, kept] of [
    [['touch a', 'touch b', 'add b'], 'stash push a', ['M  b'], ['M\ta', 'M\tb']], // lo preparado va también, y se queda
    [['touch a', 'touch --new n', 'add n', 'git rm --cached src/x'], 'stash push ./a', ['A  n', 'D  src/x', '?? src/x'], ['M\ta', 'A\tn', 'D\tsrc/x']],
    [['touch a', 'touch b', 'add b'], 'stash push b', [' M a'], ['M\tb']],
    [['touch a', 'touch b'], 'stash -- a', [' M b'], ['M\ta']],
    [['touch --new nst', 'add nst', 'touch a'], 'stash push nst', [' M a'], ['A\tnst']],
    [['touch a', 'touch --new new'], 'stash push -u new', [' M a'], ['A\tnew']],
    [['touch a', 'touch --new new'], 'stash push -u a', ['?? new'], ['M\ta']],
    [['rm a', 'touch b'], 'stash push a', [' M b'], ['D\ta']],
    [['touch src/x', 'touch a'], 'stash push -m "solo src" src', [' M a'], ['M\tsrc/x']],
    [['touch src/x', 'touch a'], "stash push 's*'", [' M a'], ['M\tsrc/x']],
    [['touch a', 'touch b'], 'stash push .', [], ['M\ta', 'M\tb']],
  ]) {
    const r = at();
    run(r, ...before);
    const was = left(r);
    const res = r.run(cmd);
    assert.ok(res.ok && /^Saved working directory/.test(res.lines[0]), `${cmd}: ${res.lines.join()}`);
    assert.deepEqual(left(r), status, cmd);
    assert.deepEqual(plain(r.run('stash show --name-status -u').lines), kept, cmd);
    assert.ok(r.run('stash pop').ok, cmd);
    assert.equal(left(r).length, was.length, `${cmd}: con pop vuelve todo`);
  }
  const r = at();
  run(r, 'touch a', 'touch --new new');
  const lost = (p) => `error: pathspec ':(,prefix:0)${p}' did not match any file(s) known to git\nDid you forget to 'git add'?`;
  for (const [cmd, msg, ok] of [
    ['stash push new', lost('new'), false],
    ['stash push a nada', lost('nada'), false],
    ['stash push b', 'No local changes to save', true],
    ['stash a', "fatal: subcommand wasn't specified; 'push' can't be assumed due to unexpected token 'a'", false],
  ]) {
    const before = Repo.print(r);
    const res = r.run(cmd);
    assert.deepEqual([res.ok, res.lines.join('\n')], [ok, msg], cmd);
    assert.equal(Repo.print(r), before, cmd);
  }
  assert.equal(r.run('stash save a').lines[0], 'Saved working directory and index state On main: a', 'con save, lo que sigue es el mensaje');
  run(r, 'mv a z', 'add -A');
  assert.match(r.run('stash push z').lines[0], /half of a rename/);
  // lo preparado que fue de paso: si se tiró, vuelve con el pop; si se guardó en un commit, no
  for (const [mid, status] of [
    ['reset --hard', [' M a', ' M b']],
    ['commit -m b', [' M a']],
  ]) {
    const q = at();
    run(q, 'touch a', 'touch b', 'add b', 'stash push a', mid, 'stash pop');
    assert.deepEqual(left(q), status, mid);
  }
  // el -m de save, el `--` de los demás y una ruta que -u no encuentra
  const s = at();
  run(s, 'touch a', 'stash save -m hola');
  assert.deepEqual(plain(s.run('stash list --').lines), ['stash@{0}: On main: hola']);
  run(s, 'stash pop --');
  assert.deepEqual(plain(s.run('stash push -u nada').lines), ['No local changes to save']);
  assert.match(s.run('stash save -- hola').lines[0], /On main: -- hola$/);
  // el mensaje de un merge --squash sigue ahí tras apartar solo una ruta
  const m = at();
  run(m, 'checkout -b f', 'touch --new ff', 'add .', 'commit -m f', 'checkout main', 'touch b', 'commit -am m', 'merge --squash f', 'touch a', 'stash push a');
  assert.match(m.run('commit').lines[0], /Squashed commit of the following/);
});

test('stash show lista lo que guarda un stash sin devolverlo, antes y después de un pop', () => {
  const r = fresh();
  assert.deepEqual(plain(r.run('stash show').lines), ['error: No stash entries found.']);
  r.run('touch app.js');
  r.run('touch --new nuevo.txt');
  r.run('add nuevo.txt');
  r.run('git rm README.md');
  r.run('touch --new tmp.log');
  run(r, 'stash -u');
  r.run('touch notes.txt');
  run(r, 'stash');
  const before = JSON.stringify([r.stashes, r.work, r.staged, r.untracked]);
  // la forma de siempre: los nombres con lo que les pasó y cuántos son (sin líneas: la práctica no tiene contenido)
  assert.deepEqual(plain(r.run('stash show').lines), [' notes.txt | changed', ' 1 file changed']);
  assert.deepEqual(plain(r.run('stash show --stat stash@{1}').lines), [' README.md | deleted', ' app.js    | changed', ' nuevo.txt | new', ' 3 files changed']);
  assert.deepEqual(plain(r.run('stash show --name-only 1').lines), ['README.md', 'app.js', 'nuevo.txt']);
  assert.deepEqual(plain(r.run('git stash show --name-status stash@{1}').lines), ['D\tREADME.md', 'M\tapp.js', 'A\tnuevo.txt']);
  // lo sin seguir de stash -u solo sale con -u, o solo eso con --only-untracked
  assert.deepEqual(plain(r.run('stash show -u --name-status stash@{1}').lines), ['D\tREADME.md', 'M\tapp.js', 'A\tnuevo.txt', 'A\ttmp.log']);
  assert.deepEqual(plain(r.run('stash show --only-untracked --name-only stash@{1}').lines), ['tmp.log']);
  assert.deepEqual(plain(r.run('stash show --only-untracked stash@{0}').lines), []);
  // mirar no devuelve nada ni suelta el stash, y no cambia el grafo
  assert.equal(JSON.stringify([r.stashes, r.work, r.staged, r.untracked]), before);
  assert.equal(r.run('stash show').changed, false);
  // los errores de git: una referencia que no existe, dos, una bandera desconocida, -p sin contenido
  assert.deepEqual(plain(r.run('stash show stash@{2}').lines), ['error: stash@{2} is not a valid reference']);
  assert.match(r.run('stash show 0 1').lines[0], /^error: Too many revisions specified/);
  assert.deepEqual(plain(r.run('stash show --name-only -- stash@{0}').lines), ['notes.txt']);
  // las opciones antes de show no se pierden en silencio
  assert.equal(r.run('stash -u show').ok, false);
  assert.match(r.run('stash show --bogus').lines[0], /^error: unknown option 'bogus'/);
  assert.equal(r.run('stash show -p').ok, false);
  // después de un pop, stash@{0} es el que quedaba y lo devuelto ya no está guardado
  assert.ok(r.run('stash pop').ok);
  assert.deepEqual(plain(r.run('stash show --name-only').lines), ['README.md', 'app.js', 'nuevo.txt']);
  assert.ok(r.run('stash pop').ok);
  assert.deepEqual(plain(r.run('stash show').lines), ['error: No stash entries found.']);
  assert.ok(r.stashShows >= 8);
});

test('el ejercicio de stash show no se resuelve sin mirar ni con el stash equivocado', () => {
  const i = EXERCISES.findIndex((e) => e.id === 'stashshow');
  // las dos líneas de stash list son iguales: hay que mirar qué guarda cada uno
  const r = start(i, NOW);
  const list = r.run('stash list').lines;
  assert.equal(list.length, 2);
  assert.equal(list[0].replace(/^stash@\{\d\}: /, ''), list[1].replace(/^stash@\{\d\}: /, ''));
  // pop a secas devuelve notes.txt, el equivocado
  const a = start(i, NOW);
  a.run('stash show');
  a.run('stash pop');
  assert.equal(EXERCISES[i].done(a), false);
  // el bueno sin haber mirado tampoco cuenta
  const b = start(i, NOW);
  b.run('stash pop stash@{1}');
  assert.equal(EXERCISES[i].done(b), false);
  // soltar el del login y tocar sus archivos a mano no es recuperarlo
  const d = start(i, NOW);
  run(d, 'stash show 1', 'stash drop 1', 'touch login.js', 'touch login.css');
  assert.equal(EXERCISES[i].done(d), false);
  // mirar solo el de notes.txt no cuenta como haber mirado el del login
  const e = start(i, NOW);
  run(e, 'stash show', 'stash pop 1');
  assert.equal(EXERCISES[i].done(e), false);
  // apply del bueno y drop también lo resuelve, como pop
  const f = start(i, NOW);
  run(f, 'stash show 1', 'stash apply 1', 'stash drop 1');
  assert.equal(EXERCISES[i].done(f), true);
  // apply deja los dos guardados
  const c = start(i, NOW);
  c.run('stash show 1');
  c.run('stash apply 1');
  assert.equal(EXERCISES[i].done(c), false);
});

test('stash show y stash list solo leen: pasan con un rebase a medias; un archivo nuevo borrado a mano no sale como borrado', () => {
  const r = fresh();
  run(r, 'checkout -b feature', 'commit -m "a"', 'commit -m "b"', 'checkout main', 'commit -m "c"', 'checkout feature');
  r.run('touch x.js');
  r.run('stash');
  assert.ok(r.run('rebase -i main').ok);
  assert.ok(r.rebasing);
  assert.deepEqual(plain(r.run('stash show --name-only').lines), ['x.js']);
  assert.equal(r.run('stash list').ok, true);
  assert.equal(r.run('stash pop').ok, false);
  r.run('rebase --abort');
  const n = fresh();
  run(n, 'touch --new n.txt', 'add n.txt', 'rm n.txt', 'touch app.js', 'stash');
  assert.deepEqual(plain(n.run('stash show --name-status').lines), ['M\tapp.js']);
});

test('stash apply y pop restauran los archivos nuevos como preparados', () => {
  for (const sub of ['apply', 'pop']) {
    const r = fresh();
    assert.ok(run(r, 'touch --new nuevo.txt', 'add nuevo.txt', 'touch app.js', 'stash').every((x) => x.ok));
    assert.ok(r.run('stash ' + sub).ok);
    assert.deepEqual(plain(r.staged), [{ file: 'nuevo.txt', isNew: true }]);
    assert.deepEqual(plain(r.work), ['app.js']);
    assert.ok(r.run('stash').ok);
    assert.deepEqual(plain(r.run('stash show --name-status').lines), ['M\tapp.js', 'A\tnuevo.txt']);
  }
});

test('stash apply sobre un commit que ya tiene el archivo nuevo no lo prepara otra vez como nuevo', () => {
  const r = fresh();
  assert.ok(run(r, 'touch --new nuevo.txt', 'add nuevo.txt', 'stash', 'stash apply', 'commit -m "Nuevo"').every((x) => x.ok));
  assert.ok(r.run('stash apply').ok);
  assert.deepEqual(plain(r.staged), []);
  assert.deepEqual(plain(r.work), ['nuevo.txt']);
});

/** Un repo con `main` y `feature` (sacada) desde una base con a, b y c: cada commit es [mensaje, { archivo: 'M' | 'A' | 'D' }]. */
function twoSides(main, feature) {
  const r = fresh();
  const save = ([msg, files]) => {
    for (const [f, how] of Object.entries(files)) for (const c of how === 'D' ? [`git rm ${f}`] : [`touch ${how === 'A' ? '--new ' : ''}${f}`, `add ${f}`]) assert.ok(r.run(c).ok, c);
    assert.ok(r.run(`commit -m "${msg}"`).ok);
  };
  save(['base', { a: 'A', b: 'A', c: 'A' }]);
  r.run('checkout -b feature');
  feature.forEach(save);
  r.run('checkout main');
  main.forEach(save);
  r.run('checkout feature');
  return r;
}
const since = (r, base = 'main') => r.log(r.branches.get('feature'), r.ancestors(r.branches.get(base))).map((s) => r.commits.get(s)).map((c) => `${c.message}:${[...(c.removed || []).map((f) => `-${f}`), ...(c.files || [])].sort().join()}`).join(' ');

/* rebase con conflicto (ítem 292). Lo que dice y lo que deja cada caso es lo de git 2.43 con archivos de verdad. */
test('rebase se detiene en el commit que choca, dice qué hacer y sigue con --continue', () => {
  const r = twoSides([['m', { a: 'M' }]], [['uno', { a: 'M', n: 'A' }], ['dos', { b: 'M' }], ['tres', { a: 'M' }]]);
  const tip = r.branches.get('feature');
  const stop = r.run('rebase main');
  const uno = r.short(r.rebasing.stopped);
  assert.deepEqual(plain(stop.lines.filter((l) => !l.startsWith('hint:'))), ['Auto-merging a', 'CONFLICT (content): Merge conflict in a', `error: could not apply ${uno}... uno`, `Could not apply ${uno}... uno`]);
  assert.deepEqual([r.head.sha, r.branches.get('feature')], [r.branches.get('main'), tip], 'la rama no se mueve hasta el final');
  assert.deepEqual([plain(r.conflicts), plain(r.staged.map((s) => [s.file, s.isNew]))], [['a'], [['n', true]]], 'lo que no choca queda preparado');
  assert.match(r.run('status').lines.join('\n'), /You are currently rebasing branch 'feature' on '\w+'\.\n {2}\(fix conflicts and then run "git rebase --continue"\)[^]*both modified: {3}a/);
  for (const [cmd, says] of [['rebase --continue', /^a: needs merge\nYou must edit all merge conflicts/], ['commit', /unmerged files/], ['checkout main', /already a rebase-merge/], ['rebase main', /rebase --skip/]]) {
    const no = r.run(cmd);
    assert.deepEqual([no.ok, no.changed], [false, false], cmd);
    assert.match(no.lines.join('\n'), says);
  }
  assert.ok(r.run('add a').ok);
  assert.match(r.run('status').lines.join('\n'), /all conflicts fixed: run "git rebase --continue"/);
  const again = r.run('rebase --continue').lines;
  assert.match(again[0], /^\[detached HEAD \w+\] uno$/);
  assert.ok(again.includes('CONFLICT (content): Merge conflict in a'), '«tres» vuelve a chocar en el mismo archivo, como en git');
  r.run('add a');
  assert.equal(r.run('commit').lines[0].replace(/\w{7}\]/, ']'), '[detached HEAD ] tres', 'guardado a mano, con el mensaje que traía');
  assert.equal(r.run('rebase --continue').lines.at(-1), 'Successfully rebased and updated refs/heads/feature.');
  assert.deepEqual([since(r), r.head.branch, r.rebasing, r.conflictRebases], ['tres:a dos:b uno:a,n', 'feature', null, 1]);
});

test('rebase --skip deja fuera el commit que choca, y --abort lo deja todo como estaba, también lo preparado', () => {
  const r = twoSides([['m', { a: 'M' }]], [['uno', { a: 'M' }], ['dos', { b: 'M' }]]);
  const tip = r.headSha;
  r.run('rebase main');
  r.run('add a');
  assert.ok(r.run('rebase --abort').ok);
  assert.deepEqual([r.headSha, r.head.branch, r.dirty().length, r.conflicts.length], [tip, 'feature', 0, 0]);
  assert.match(r.run('rebase --skip').lines[0], /No rebase in progress/);
  r.run('rebase main');
  assert.ok(r.run('rebase --skip').ok);
  assert.deepEqual([since(r), r.conflictRebases], ['dos:b', 0]);
  // lo que cambiaba el commit saltado ya no está: el que lo tocaba después choca
  const s = twoSides([['m', { a: 'M' }]], [['uno', { a: 'M', b: 'M' }], ['dos', { b: 'M' }]]);
  s.run('rebase main');
  s.run('rebase --skip');
  assert.deepEqual(plain(s.conflicts), ['b']);
});

test('rebase no repite lo que la base ya tiene, y con --onto choca lo que se apoyaba en un commit que se queda atrás', () => {
  const picked = twoSides([], [['uno', { a: 'M' }], ['dos', { b: 'M' }]]);
  for (const c of ['checkout main', 'commit -m otro', 'cherry-pick feature~1', 'checkout feature']) assert.ok(picked.run(c).ok, c);
  assert.match(picked.run('rebase main').lines[0], /^warning: skipped previously applied commit \w{7}$/);
  assert.equal(since(picked), 'dos:b');
  const gone = twoSides([['m', { b: 'D' }]], [['uno', { b: 'D' }], ['dos', { c: 'M' }]]);
  assert.match(gone.run('rebase main').lines[0], /^dropping \w+ uno -- patch contents already upstream$/);
  assert.equal(since(gone), 'dos:c');
  const onto = twoSides([['m', { c: 'M' }]], [['uno', { a: 'M' }], ['dos', { a: 'M' }], ['tres', { b: 'M' }]]);
  onto.run('rebase --onto main feature~2');
  assert.deepEqual(plain(onto.conflicts), ['a']);
  const free = twoSides([['m', { c: 'M' }]], [['uno', { a: 'M' }], ['dos', { b: 'M' }]]);
  assert.ok(free.run('rebase --onto main feature~1').ok);
  assert.equal(since(free), 'dos:b');
});

test('tras un merge --squash, rebasar la rama pasa solo si cada archivo cambió una vez; un fixup! que choca se junta al resolverlo', () => {
  const squash = (feature) => {
    const r = twoSides([['m', { c: 'M' }]], feature);
    for (const c of ['checkout main', 'merge --squash feature', 'commit -m todo', 'checkout feature', 'rebase main']) assert.ok(r.run(c).ok, c);
    return r;
  };
  assert.equal(since(squash([['uno', { a: 'M' }], ['dos', { b: 'M' }]])), '', 'es el mismo contenido: no queda nada que repetir');
  assert.deepEqual(plain(squash([['uno', { a: 'M' }], ['dos', { a: 'M' }]]).conflicts), ['a'], 'el primero lleva una versión a medias');
  const r = twoSides([['m', { a: 'M' }]], [['uno', { b: 'M' }], ['dos', { c: 'M' }]]);
  for (const c of ['touch a', 'commit -a --fixup HEAD~1', 'rebase --autosquash main']) assert.ok(r.run(c).ok, c);
  assert.deepEqual(plain(r.conflicts), ['a']);
  r.run('add a');
  assert.ok(r.run('rebase --continue').ok);
  assert.equal(since(r), 'dos:c uno:a,b');
});

test('en un choque, commit --amend no pierde los fixup! que siguen, y los de un commit que sobra quedan como commits propios', () => {
  const r = twoSides([['m', { a: 'M' }]], [['uno', { a: 'M' }], ['fixup! uno', { c: 'M' }]]);
  assert.ok(r.run('rebase --autosquash main').ok);
  assert.deepEqual(plain(r.conflicts), ['a']);
  for (const c of ['add a', 'commit --amend', 'rebase --continue']) assert.ok(r.run(c).ok, c);
  // como git 2.43: ese --amend reescribe la punta de main en la rama, y «c» entra ahí
  assert.deepEqual([plain(r.commits.get(r.headSha).files).sort(), r.subject(r.headSha), r.conflictRebases], [['a', 'c'], 'm', 1]);
  const s = twoSides([], [['uno', { a: 'M' }], ['fixup! uno', { b: 'M' }]]);
  for (const c of ['checkout main', 'cherry-pick feature~1', 'commit --amend -m otro', 'checkout feature', 'rebase --autosquash main']) assert.ok(s.run(c).ok, c);
  assert.equal(since(s), 'fixup! uno:b');
  assert.ok(s.isAncestor(s.branches.get('main'), s.headSha), 'la rama sigue saliendo de main');
});

test('undo, un worktree y pull --rebase con un rebase detenido', () => {
  const r = twoSides([['m', { a: 'M' }]], [['uno', { a: 'M' }], ['dos', { b: 'M' }]]);
  const tip = r.headSha;
  r.run('rebase main');
  r.run('add a');
  assert.ok(r.run('undo').ok);
  assert.deepEqual([plain(r.conflicts), !!r.rebasing.stopped], [['a'], true]);
  assert.ok(r.run('undo').ok);
  assert.deepEqual([r.rebasing, r.headSha, r.head.branch], [null, tip, 'feature']);
  // en otro worktree: la rama queda ocupada y el otro sigue como estaba
  for (const c of ['checkout main', 'worktree add ../w feature', 'cd ../w']) assert.ok(r.run(c).ok, c);
  assert.match(r.run('rebase main').lines.at(-1), /^Could not apply/);
  assert.ok(r.run('cd -').ok);
  assert.deepEqual([r.rebasing, r.conflicts.length, r.head.branch], [null, 0, 'main']);
  assert.equal(r.run('branch -D feature').ok, false);
});

test('rebase en una copia de un repo grande con fusiones no congela la página', () => {
  const commits = new Map();
  const at = (i) => `${i.toString(16).padStart(8, '0')}${'0'.repeat(32)}`;
  for (let i = 0; i < 6000; i++) commits.set(at(i), { sha: at(i), message: `c${i}`, author: { name: 'Ana' }, date: i * 1000, parents: i ? [at(i - 1), ...(i % 3 === 0 ? [at(i - 2)] : [])] : [] });
  const r = fromData({ commits, branches: new Map([['main', { name: 'main', sha: at(5999) }], ['x', { name: 'x', sha: at(5990) }]]), repo: { defaultBranch: 'main' } });
  for (const c of ['checkout x', 'touch --new n', 'add .', 'commit -m n', 'checkout main', 'touch --new n', 'add .', 'commit -m otro', 'checkout x']) assert.ok(r.run(c).ok, c);
  let walks = 0; // cada una recorre la historia: una por fusión eran más de 3 s
  const { sideStates } = r;
  r.sideStates = function (...args) {
    walks++;
    return sideStates.apply(this, args);
  };
  r.run('rebase main');
  assert.deepEqual(plain(r.conflicts), ['n']);
  assert.ok(walks < 10, `${walks} recorridos de la historia`);
});

test('reset --soft no abandona una fusión en conflicto', () => {
  const r = start(EXERCISES.findIndex((e) => e.id === 'conflict'), NOW);
  r.run('merge feature');
  assert.ok(r.merging);
  assert.ok(r.conflicts.length);
  const head = r.headSha;
  const conflicts = plain(r.conflicts);
  const res = r.run('reset --soft HEAD');
  assert.equal(res.ok, false);
  assert.equal(res.lines[0], 'fatal: Cannot do a soft reset in the middle of a merge.');
  assert.equal(r.headSha, head);
  assert.ok(r.merging);
  assert.deepEqual(plain(r.conflicts), conflicts);
});

test('show imprime el sha, el mensaje y los archivos de un commit (HEAD sin otro) sin mover nada', () => {
  const r = fresh();
  const first = r.headSha;
  r.run('touch app.js');
  r.run('touch --new nuevo.txt');
  run(r, 'add .', 'git rm README.md', 'commit -m "Cambios"');
  const head = r.headSha;
  const before = JSON.stringify([[...r.branches], r.head, r.reflog, r.work, r.staged, r.untracked]);
  // HEAD: la cabecera como log, el mensaje y los archivos como --stat (sin contenido, lo que le pasó a cada uno)
  const res = r.run('git show');
  assert.ok(res.ok);
  assert.equal(res.changed, false);
  assert.deepEqual(plain(res.lines), [`commit ${head} (HEAD -> main)`, 'Author: You', '', '    Cambios', '', ' README.md | deleted', ' app.js    | changed', ' nuevo.txt | new', ' 3 files changed']);
  // HEAD~1, por sha corto y con --oneline; --name-status y --name-only como git; -s calla los archivos
  assert.deepEqual(plain(r.run('show HEAD~1 -s').lines), [`commit ${first} (origin/main)`, 'Author: You', '', `    ${r.commits.get(first).message}`]);
  assert.deepEqual(plain(r.run(`show ${head.slice(0, 7)} --name-status`).lines.slice(5)), ['D\tREADME.md', 'M\tapp.js', 'A\tnuevo.txt']);
  assert.deepEqual(plain(r.run('show --oneline --name-only').lines), [`${head.slice(0, 7)} (HEAD -> main) Cambios`, 'README.md', 'app.js', 'nuevo.txt']);
  // varios commits, separados por una línea en blanco
  assert.deepEqual(plain(r.run('show -s --oneline HEAD HEAD~1').lines), [`${head.slice(0, 7)} (HEAD -> main) Cambios`, '', `${first.slice(0, 7)} (origin/main) ${r.commits.get(first).message}`]);
  // una etiqueta anotada sale antes con su mensaje; una ligera, solo el commit
  run(r, 'tag -a v1 -m "Primera versión"', 'tag ligera HEAD~1');
  assert.deepEqual(plain(r.run('show -s v1').lines.slice(0, 5)), ['tag v1', 'Tagger: You', '', 'Primera versión', '']);
  // gana el último formato: --name-status tras -s vuelve a mostrar los archivos
  assert.deepEqual(plain(r.run('show -s --name-status --oneline').lines), [`${r.short(r.headSha)} (HEAD -> main, tag: v1) Cambios`, 'D\tREADME.md', 'M\tapp.js', 'A\tnuevo.txt']);
  assert.match(r.run('show -s ligera').lines[0], /^commit /);
  // un renombre (git mv) sale como el borrado del viejo y el nombre nuevo; un archivo nuevo cambiado después ya es M
  run(r, 'git mv app.js main.js', 'commit -m "Renombra"');
  assert.deepEqual(plain(r.run('show --name-status').lines.slice(5)), ['D\tapp.js', 'A\tmain.js']);
  run(r, 'touch nuevo.txt', 'commit -am "Toca nuevo"');
  assert.deepEqual(plain(r.run('show --name-status').lines.slice(5)), ['M\tnuevo.txt']);
  // un merge dice sus padres
  run(r, 'checkout -b f', 'commit -m x', 'checkout main', 'merge --no-ff f -m "Une f"');
  assert.match(r.run('show -s').lines[1], /^Merge: [0-9a-f]{7} [0-9a-f]{7}$/);
  // mirar no mueve nada ni anota en el reflog
  const after = JSON.stringify([[...r.branches], r.head, r.reflog, r.work, r.staged, r.untracked]);
  run(r, 'show', 'show HEAD~3', 'show v1');
  assert.equal(JSON.stringify([[...r.branches], r.head, r.reflog, r.work, r.staged, r.untracked]), after);
  assert.notEqual(before, after);
});

test('show se niega como git: un sha que no existe, opciones desconocidas, -p sin contenido y un repo vacío', () => {
  const r = fresh();
  const shown = r.run('show 0123abcd');
  assert.equal(shown.ok, false);
  assert.deepEqual(plain(shown.lines), ["fatal: ambiguous argument '0123abcd': unknown revision or path not in the working tree.", "Use '--' to separate paths from revisions, like this:", "'git <command> [<revision>...] -- [<file>...]'"]);
  // si una referencia no existe no se imprime ninguna
  assert.equal(r.run('show HEAD nada').ok, false);
  assert.equal(r.run('show HEAD~99').ok, false);
  assert.match(r.run('show --bogus').lines[0], /^fatal: unrecognized argument: --bogus/);
  assert.equal(r.run('show -p').ok, false);
  assert.match(r.run('show -3').lines[0], /^fatal: unrecognized argument: -3/);
  assert.equal(r.run('show -- README.md').ok, false);
  // un archivo que un commit creó y un --amend borró con git rm no sale como borrado: nunca estuvo
  run(r, 'touch --new n.txt', 'add n.txt', 'commit -m n', 'git rm n.txt', 'commit --amend -m "sin n"');
  assert.deepEqual(plain(r.run('show --name-status').lines.slice(5)), []);
  const empty = new Repo({ now: NOW });
  assert.deepEqual(plain(empty.run('show').lines), ["fatal: your current branch 'main' does not have any commits yet"]);
  assert.match(empty.run('show HEAD').lines[0], /^fatal: ambiguous argument 'HEAD'/);
  // help lo lista
  assert.ok(r.run('help').lines.some((l) => l.startsWith('show ')));
});

test('diff lista los archivos cambiados sin preparar y diff --staged los preparados, sin tocar nada', () => {
  const r = fresh();
  // con el árbol limpio no hay nada que listar
  assert.deepEqual(plain(r.run('diff').lines), []);
  assert.deepEqual(plain(r.run('diff --staged').lines), []);
  r.run('touch app.js');
  r.run('touch --new nuevo.txt');
  r.run('rm README.md');
  const state = () => JSON.stringify([[...r.branches], r.head, r.reflog, r.work, r.staged, r.deleted, r.untracked, r.adds]);
  const before = state();
  // antes de add: lo cambiado y lo borrado sin preparar; lo sin seguir no sale, como en git
  const res = r.run('git diff');
  assert.ok(res.ok);
  assert.equal(res.changed, false);
  assert.deepEqual(plain(res.lines), [' README.md | deleted', ' app.js    | changed', ' 2 files changed']);
  assert.deepEqual(plain(r.run('diff --name-status').lines), ['D\tREADME.md', 'M\tapp.js']);
  assert.deepEqual(plain(r.run('diff --name-only').lines), ['README.md', 'app.js']);
  assert.deepEqual(plain(r.run('diff --staged').lines), []);
  assert.equal(state(), before);
  // después de add: pasan a --staged (también --cached), con lo nuevo como A, y diff queda vacío
  r.run('add .');
  assert.deepEqual(plain(r.run('diff').lines), []);
  assert.deepEqual(plain(r.run('diff --staged --name-status').lines), ['D\tREADME.md', 'M\tapp.js', 'A\tnuevo.txt']);
  assert.deepEqual(plain(r.run('diff --cached').lines), [' README.md | deleted', ' app.js    | changed', ' nuevo.txt | new', ' 3 files changed']);
  // gana el último formato
  assert.deepEqual(plain(r.run('diff --staged --name-only --stat').lines.at(-1)), ' 3 files changed');
  // un archivo preparado y cambiado otra vez sale en los dos
  r.run('touch app.js');
  assert.deepEqual(plain(r.run('diff --name-status').lines), ['M\tapp.js']);
  assert.deepEqual(plain(r.run('diff --cached --name-status').lines), ['D\tREADME.md', 'M\tapp.js', 'A\tnuevo.txt']);
  // con rutas, solo esas (tras -- o a secas, si la práctica conoce el archivo)
  assert.deepEqual(plain(r.run('diff --staged --name-only -- nuevo.txt').lines), ['nuevo.txt']);
  assert.deepEqual(plain(r.run('diff --staged --name-only app.js').lines), ['app.js']);
  assert.deepEqual(plain(r.run('diff -- nada.txt').lines), []);
  // un git mv preparado sale como el borrado del viejo y el nombre nuevo; el cambio sin preparar de app.js lo sigue
  run(r, 'commit -m "Cambios"', 'git mv app.js main.js', 'touch lib.js');
  assert.deepEqual(plain(r.run('diff --staged --name-status').lines), ['D\tapp.js', 'A\tmain.js']);
  assert.deepEqual(plain(r.run('diff --name-status').lines), ['M\tlib.js', 'M\tmain.js']);
  run(r, 'git rm --cached nuevo.txt');
  assert.deepEqual(plain(r.run('diff --staged --name-status').lines), ['D\tapp.js', 'A\tmain.js', 'D\tnuevo.txt']);
  const head = r.headSha;
  const after = JSON.stringify([[...r.branches], r.head, r.reflog, r.work, r.staged]);
  for (const line of ['diff', 'diff --staged', 'diff --cached --name-only']) assert.equal(r.run(line).changed, false);
  assert.equal(r.headSha, head);
  assert.equal(JSON.stringify([[...r.branches], r.head, r.reflog, r.work, r.staged]), after);
  assert.ok(r.run('help').lines.some((l) => l.startsWith('diff ')));
  // el nombre viejo de un git mv, creado y preparado otra vez, es un cambio (M), no un borrado y un nuevo
  const mv = fresh();
  run(mv, 'git mv README.md docs.md', 'touch README.md', 'add README.md');
  assert.deepEqual(plain(mv.run('diff --staged --name-status').lines), ['M\tREADME.md', 'A\tdocs.md']);
});

test('diff se niega como git: opciones desconocidas, -p sin contenido, un commit y una ruta que no existe', () => {
  const r = fresh();
  r.run('touch app.js');
  const work = JSON.stringify(r.work);
  assert.match(r.run('diff -p').lines[0], /^fatal: diff -p needs file contents/);
  assert.equal(r.run('diff --patch').ok, false);
  assert.match(r.run('diff --word-diff').lines[0], /^fatal: unrecognized argument: --word-diff/);
  assert.match(r.run('diff HEAD').lines[0], /^fatal: diff <commit> is not in this practice/);
  assert.match(r.run('diff main').lines[0], /^fatal: diff <commit> is not in this practice/);
  assert.match(r.run('diff nada.txt').lines[0], /^fatal: ambiguous argument 'nada.txt'/);
  // un rango tampoco: se dice que no es de la práctica, no que la rama no existe
  assert.match(r.run('diff main..HEAD').lines[0], /^fatal: diff <commit> is not in this practice/);
  assert.match(r.run('diff HEAD~1...main').lines[0], /^fatal: diff <commit> is not in this practice/);
  assert.equal(JSON.stringify(r.work), work);
  // un repo vacío: diff y diff --staged funcionan (lo nuevo preparado es A); HEAD no existe
  const empty = new Repo({ now: NOW });
  empty.run('touch --new a.txt');
  assert.deepEqual(plain(empty.run('diff').lines), []);
  assert.deepEqual(plain(new Repo({ now: NOW }).run('diff .').lines), []); // . vale siempre, como en git
  empty.run('add a.txt');
  assert.deepEqual(plain(empty.run('diff --staged --name-status').lines), ['A\ta.txt']);
  assert.match(empty.run('diff HEAD').lines[0], /^fatal: ambiguous argument 'HEAD'/);
});

test('las cartas de comandos escriben comandos que el simulador entiende, con el cursor donde va lo que falta', () => {
  const { CARDS } = ctx.window.GB.gitsim;
  assert.ok(CARDS.length >= 8, 'menos de 8 cartas');
  assert.equal(new Set(CARDS.map((c) => c.id)).size, CARDS.length, 'cartas repetidas');
  for (const c of ['commit', 'branch', 'switch', 'merge', 'rebase', 'reset']) assert.ok(CARDS.some((k) => k.id === c), `falta la carta ${c}`);
  for (const card of CARDS) {
    assert.equal(tokenize(card.line)[0], card.id, `${card.id}: la línea no empieza por su comando`);
    assert.equal(typeof Repo.prototype.commands[card.id], 'function', `${card.id}: el simulador no lo conoce`);
    const caret = card.caret ?? card.line.length;
    assert.ok(caret >= 0 && caret <= card.line.length, `${card.id}: cursor fuera de la línea`);
    // lo que la persona completa: un mensaje en el cursor o una rama al final (nueva para crearla)
    const filled = card.line.slice(0, caret) + (card.line.endsWith(' ') ? (card.id === 'branch' ? 'nueva' : 'feature') : card.caret != null ? 'x' : '') + card.line.slice(caret);
    const r = start(1, NOW); // main y feature divergen
    run(r, 'touch app.js'); // algo que preparar o guardar aparte
    if (card.id === 'commit') run(r, 'add .');
    if (card.id === 'switch' || card.id === 'merge' || card.id === 'rebase') run(r, 'stash');
    const res = r.run(filled);
    assert.ok(res.ok, `${card.id}: «${filled}» falló: ${res.lines.join(' / ')}`);
  }
});

test('areas: el árbol de trabajo, el índice y HEAD cambian con touch, add, commit, restore y reset', () => {
  const r = fresh();
  const areas = () => plain(r.areas());
  assert.deepEqual(areas(), { work: [], index: [], head: [] }, 'el repo de partida no tiene archivos a la vista');
  run(r, 'touch app.js', 'touch --new notes.md');
  assert.deepEqual(areas().work, [{ file: 'app.js', state: 'M' }, { file: 'notes.md', state: 'U' }]);
  assert.deepEqual(areas().index, []);
  assert.deepEqual(areas().head, ['app.js'], 'un archivo cambiado ya estaba en HEAD');
  run(r, 'add .');
  assert.deepEqual(areas().work, []);
  assert.deepEqual(areas().index, [{ file: 'app.js', state: 'M' }, { file: 'notes.md', state: 'A' }]);
  assert.deepEqual(areas().head, ['app.js'], 'lo preparado nuevo todavía no está en HEAD');
  run(r, 'commit -m "Add notes"');
  assert.deepEqual(areas(), { work: [], index: [], head: ['app.js', 'notes.md'] });
  run(r, 'touch notes.md', 'add notes.md', 'restore --staged notes.md');
  assert.deepEqual(areas().work, [{ file: 'notes.md', state: 'M' }], 'restore --staged lo devuelve al árbol');
  assert.deepEqual(areas().index, []);
  run(r, 'restore notes.md');
  assert.deepEqual(areas().work, [], 'restore tira el cambio');
  run(r, 'rm app.js', 'mv notes.md docs.md', 'add -A');
  assert.deepEqual(areas().index, [{ file: 'app.js', state: 'D' }, { file: 'docs.md', state: 'R', from: 'notes.md' }].sort((a, b) => a.file.localeCompare(b.file)));
  assert.deepEqual(areas().head, ['app.js', 'notes.md'], 'HEAD no cambia hasta el commit');
  run(r, 'commit -m "Move"');
  assert.deepEqual(areas().head, ['docs.md']);
  run(r, 'reset --soft HEAD~1');
  assert.deepEqual(areas().head, ['app.js', 'notes.md'], 'reset --soft vuelve HEAD atrás');
  run(r, 'touch app.js', 'add app.js', 'reset');
  assert.deepEqual(areas().index, [], 'reset a secas saca lo preparado');
  assert.deepEqual(areas().work, [{ file: 'app.js', state: 'M' }]);
  run(r, 'stash');
  assert.deepEqual(areas().work, [], 'stash aparta lo cambiado');
  run(r, 'stash pop', 'reset --hard');
  assert.deepEqual([areas().work, areas().index], [[], []], 'reset --hard tira lo cambiado');
  run(r, 'git rm --cached app.js');
  assert.deepEqual(areas().index, [{ file: 'app.js', state: 'D' }], 'rm --cached prepara el borrado');
  assert.deepEqual(areas().work, [{ file: 'app.js', state: 'U' }], 'y deja el archivo sin seguir');
});

/** Dos ramas que tocaron login.js desde su base (y cada una un archivo propio): la fusión choca en login.js. */
function clash() {
  const r = fresh();
  run(r, 'checkout -b feature', 'touch login.js', 'touch profile.js', 'add .', 'commit -m "Validate the login email"', 'checkout main', 'touch login.js', 'add login.js', 'commit -m "Trim the login input"');
  return r;
}

test('a mitad de un conflicto, los comandos que lo tocan contestan como git y no cambian nada', () => {
  // las líneas son las de git 2.43 en la misma situación
  const stuck = (what, fatal) => `error: ${what} is not possible because you have unmerged files.\nhint: Fix them up in the work tree, and then use 'git add/rm <file>'\nhint: as appropriate to mark resolution and make a commit.\nfatal: ${fatal}`;
  const exit = 'Exiting because of an unresolved conflict.';
  const at = (...more) => {
    const r = start(15, NOW);
    run(r, ...more, 'merge feature');
    assert.deepEqual(plain(r.conflicts), ['login.js']);
    return r;
  };
  for (const [cmd, said] of [
    ['restore login.js', "error: path 'login.js' is unmerged"],
    ['restore .', "error: path 'login.js' is unmerged"],
    ['restore otro.js login.js', "error: path 'login.js' is unmerged"],
    ['pull', stuck('Pulling', exit)],
    ['pull --rebase', stuck('Pulling', exit)],
    ['merge feature', stuck('Merging', exit)],
    ['cherry-pick feature', stuck('Cherry-picking', 'cherry-pick failed')],
    ['revert HEAD', stuck('Reverting', 'revert failed')],
    ['commit -m x', stuck('Committing', exit)],
    ['stash', 'login.js: needs merge'],
    ['stash push -m x', 'login.js: needs merge'],
    ['stash pop', 'error: No stash entries found.'],
    ['reset --soft HEAD~1', 'fatal: Cannot do a soft reset in the middle of a merge.'],
    ['reset --soft', 'fatal: Cannot do a soft reset in the middle of a merge.'],
    ['git mv login.js b.js', 'fatal: conflicted, source=login.js, destination=b.js'],
    ['switch -c nueva', "fatal: cannot switch branch while merging\nConclude it with 'commit', cancel it with 'merge --abort', or use 'worktree add'."],
  ]) {
    const r = at();
    const before = Repo.print(r);
    const res = r.run(cmd);
    assert.equal(res.ok, false, cmd);
    assert.equal(res.lines.join('\n'), said, cmd);
    r.reflog = r.reflog.slice(0, JSON.parse(before).find(([k]) => k === 'reflog')[1].length);
    assert.equal(Repo.print(r), before, `${cmd} cambió algo`);
  }
  // un stash guardado de antes se queda donde está
  const kept = at('touch README.md', 'stash');
  assert.deepEqual(plain(kept.run('stash pop').lines), ['login.js: needs merge', 'The stash entry is kept in case you need it again.']);
  assert.deepEqual(plain(kept.run('stash apply').lines), ['login.js: needs merge']);
  assert.equal(kept.stashes.length, 1);
  // restore --staged lo saca del conflicto: queda cambiado sin preparar, y la fusión sigue
  for (const cmd of ['restore --staged login.js', 'restore --staged .']) {
    const r = at();
    assert.deepEqual([r.run(cmd).ok, plain(r.conflicts), r.work.includes('login.js'), !!r.merging], [true, [], true, true], cmd);
    assert.equal(r.run('restore login.js').ok, true);
  }
  // `status` dice lo que quedó sin preparar, y soltarlo así no resuelve el ejercicio
  const loose = at();
  run(loose, 'restore --staged login.js');
  assert.match(loose.run('status').lines.join('\n'), /still merging[\s\S]*Changes not staged for commit:\n\tmodified:   login\.js/);
  assert.equal(loose.run('commit').ok, true);
  assert.equal(EXERCISES[15].done(loose), false);
  const good = at();
  run(good, 'add login.js', 'commit');
  assert.equal(EXERCISES[15].done(good), true);
  // borrado a mano y soltado: está borrado, no cambiado
  const cut = at();
  run(cut, 'rm login.js', 'restore --staged login.js');
  assert.deepEqual([plain(cut.work), plain(cut.deleted)], [[], ['login.js']]);
  // una rama nueva a mitad del conflicto se niega; con todo resuelto, git la crea y olvida la fusión: un solo padre
  const r = at();
  assert.equal(r.run('checkout -b nueva').ok, false);
  run(r, 'add login.js', 'checkout -b nueva');
  assert.deepEqual([r.head.branch, r.merging], ['nueva', null]);
  run(r, 'commit -m x');
  assert.equal(r.commits.get(r.headSha).parents.length, 1);
  // resuelto pero sin cerrar, pull tampoco trae nada
  const open = at();
  open.run('add login.js');
  assert.equal(open.run('pull').lines[0], 'error: You have not concluded your merge (MERGE_HEAD exists).');
  for (const c of ['switch feature', 'switch -c z', 'checkout feature']) assert.equal(open.run(c).lines[0], 'fatal: cannot switch branch while merging', c);
  run(open, 'restore --staged .', 'restore .');
  for (const c of ['cherry-pick feature', 'revert HEAD']) assert.match(open.run(c).lines[0], /not concluded your merge/, c);
});

test('merge con un archivo tocado en las dos ramas se detiene en conflicto: status, add y commit lo cierran', () => {
  const r = clash();
  const main = r.branches.get('main');
  const res = r.run('merge feature');
  assert.equal(res.ok, true, 'como git, el merge deja el repo en conflicto sin dar error de la terminal');
  assert.deepEqual(plain(res.lines), ['Auto-merging login.js', 'CONFLICT (content): Merge conflict in login.js', 'Automatic merge failed; fix conflicts and then commit the result.']);
  assert.equal(r.branches.get('main'), main, 'main no se movió');
  assert.deepEqual(plain(r.conflicts), ['login.js']);
  const st = r.run('status').lines;
  assert.ok(st.includes('You have unmerged paths.'));
  assert.ok(st.includes('\tboth modified:   login.js'));
  assert.ok(st.includes('\tmodified:   profile.js'), 'lo que llega sin chocar ya está preparado');
  // el índice lo muestra en conflicto, y HEAD lo tiene
  const areas = plain(r.areas());
  assert.deepEqual(areas.index.find((x) => x.file === 'login.js'), { file: 'login.js', state: 'C' });
  assert.ok(areas.head.includes('login.js'));
  // sin resolver, ni commit ni irse a otra rama
  const early = r.run('commit -m "Merge"');
  assert.equal(early.ok, false);
  assert.match(early.lines[0], /Committing is not possible because you have unmerged files/);
  assert.equal(r.run('commit -a -m "Merge"').ok, false, 'commit -a tampoco');
  const away = r.run('checkout feature');
  assert.equal(away.ok, false);
  assert.match(away.lines.join('\n'), /login\.js: needs merge\nerror: you need to resolve your current index first/);
  assert.equal(r.run('stash').ok, false);
  assert.equal(r.run('merge feature').ok, false, 'otra fusión tampoco');
  // add lo marca resuelto y commit (sin -m, con el mensaje de la fusión) la cierra
  assert.ok(r.run('add login.js').ok);
  assert.deepEqual(plain(r.conflicts), []);
  assert.ok(r.run('status').lines.includes('All conflicts fixed but you are still merging.'));
  assert.deepEqual(plain(r.areas()).index.map((x) => [x.file, x.state]), [['login.js', 'M'], ['profile.js', 'M']]);
  const done = r.run('commit');
  assert.ok(done.ok, done.lines.join('\n'));
  const tip = r.commits.get(r.branches.get('main'));
  assert.deepEqual(plain(tip.parents), [main, r.branches.get('feature')]);
  assert.equal(tip.message, "Merge branch 'feature'");
  assert.equal(r.merging, null);
  assert.equal(r.run('status').lines.at(-1), 'nothing to commit, working tree clean');
});

test('merge --abort cancela un conflicto, y add . o reset --hard también lo dejan atrás', () => {
  const r = clash();
  const main = r.branches.get('main');
  run(r, 'merge feature');
  assert.ok(r.run('merge --abort').ok);
  assert.deepEqual(plain(r.conflicts), []);
  assert.equal(r.merging, null);
  assert.equal(r.branches.get('main'), main);
  assert.equal(r.run('status').lines.at(-1), 'nothing to commit, working tree clean');
  assert.equal(r.aborts, 1);
  // add . resuelve todos; -m pone el mensaje
  run(r, 'merge feature', 'add .');
  assert.deepEqual(plain(r.conflicts), []);
  assert.ok(r.run('commit -m "Join feature"').ok);
  assert.equal(r.commits.get(r.branches.get('main')).message, 'Join feature');
  // reset --hard también sale del conflicto
  const h = clash();
  run(h, 'merge feature --no-commit');
  assert.deepEqual(plain(h.conflicts), ['login.js'], '--no-commit también se detiene en el conflicto');
  assert.ok(h.run('reset --hard').ok);
  assert.deepEqual(plain(h.conflicts), []);
  assert.equal(h.merging, null);
  assert.equal(h.run('status').lines.at(-1), 'nothing to commit, working tree clean');
});

test('una fusión sin archivos en común sigue sin conflicto', () => {
  const r = fresh();
  run(r, 'checkout -b feature', 'touch profile.js', 'add .', 'commit -m "Add profile"', 'checkout main', 'touch login.js', 'add .', 'commit -m "Fix login"');
  const res = r.run('merge feature');
  assert.deepEqual(plain(res.lines), ["Merge made by the 'ort' strategy."]);
  assert.deepEqual(plain(r.conflicts), []);
  assert.equal(r.commits.get(r.branches.get('main')).parents.length, 2);
  // y el mismo archivo tocado solo en una rama, tampoco
  const f = fresh();
  run(f, 'checkout -b feature', 'touch login.js', 'add .', 'commit -m "a"', 'checkout main', 'commit -m "b"');
  assert.deepEqual(plain(f.run('merge feature').lines), ["Merge made by the 'ort' strategy."]);
});

test('el ejercicio de conflictos no se resuelve sin el add ni esquivando el conflicto', () => {
  const i = EXERCISES.findIndex((e) => e.id === 'conflict');
  assert.ok(i >= 0);
  const r = start(i, NOW);
  run(r, 'merge feature');
  assert.equal(r.run('commit -m "x"').ok, false, 'sin add no hay commit');
  assert.equal(EXERCISES[i].done(r), false, 'a medias no cuenta');
  // rebasar feature sobre main y fusionar sin conflicto no enseña a resolverlo
  const b = start(i, NOW);
  run(b, 'checkout feature', 'rebase main', 'checkout main', 'merge --no-ff feature');
  assert.equal(EXERCISES[i].done(b), false);
  // abortar tampoco
  const a = start(i, NOW);
  run(a, 'merge feature', 'merge --abort');
  assert.equal(EXERCISES[i].done(a), false);
});

test('un conflicto: lo que llega sin chocar se prepara como llegó, y git rm, rm con add, stash pop y commit -m "" se portan como git', () => {
  const r = fresh();
  run(r, 'touch old.js', 'add .', 'commit -m base', 'checkout -b feature', 'git rm old.js', 'touch login.js', 'touch --new brand.js', 'add .', 'commit -m f', 'checkout main', 'touch login.js', 'add .', 'commit -m m');
  run(r, 'merge feature');
  assert.deepEqual(plain(r.conflicts), ['login.js']);
  const st = r.run('status').lines;
  assert.ok(st.includes('\tdeleted:    old.js'), 'el borrado de la otra rama llega borrado');
  assert.ok(st.includes('\tnew file:   brand.js'), 'el archivo nuevo de la otra rama llega nuevo');
  assert.deepEqual(plain(r.areas()).index.map((x) => [x.file, x.state]), [['brand.js', 'A'], ['login.js', 'C'], ['old.js', 'D']]);
  assert.equal(r.run('commit -m ""').ok, false, 'un mensaje vacío aborta, como en git');
  assert.equal(r.run('branch foo').ok, true);
  assert.equal(r.run('checkout foo').ok, false, 'ni a una rama en el mismo commit');
  assert.equal(r.run('stash pop').ok, false);
  // git rm lo resuelve como borrado
  assert.ok(r.run('git rm login.js').ok);
  assert.deepEqual(plain(r.conflicts), []);
  assert.ok(r.run('commit').ok);
  assert.ok(!r.areas().head.includes('old.js'), 'el borrado no revive al cerrar la fusión');
  assert.ok(!r.areas().head.includes('login.js'));
  // rm a mano y add: el borrado queda preparado y nada queda colgado en el árbol
  const h = clash();
  run(h, 'merge feature', 'rm login.js', 'add login.js');
  assert.deepEqual(plain(h.conflicts), []);
  assert.deepEqual(plain(h.deleted), []);
  assert.ok(h.run('commit').ok);
  assert.equal(h.run('status').lines.at(-1), 'nothing to commit, working tree clean');
  // si las dos ramas borraron el mismo archivo, no hay nada que elegir
  const d = fresh();
  run(d, 'touch x.js', 'add .', 'commit -m base', 'checkout -b feature', 'git rm x.js', 'commit -m a', 'checkout main', 'git rm x.js', 'commit -m b');
  assert.deepEqual(plain(d.run('merge feature').lines), ["Merge made by the 'ort' strategy."]);
});

test('las partidas de un ejercicio propio fusionan sin conflicto: los enlaces de antes siguen valiendo', () => {
  const setup = ['checkout -b f', 'touch a.js', 'commit -am x', 'checkout main', 'touch a.js', 'commit -am y', 'merge f', 'checkout f'];
  const spec = cleanExercise({ title: 'x', goal: 'y', setup, checks: ['on:f'] });
  assert.equal(spec.error, undefined);
  const r = startCustom(customExercise(spec), NOW);
  assert.deepEqual(plain(r.conflicts), []);
  assert.equal(r.head.branch, 'f');
  // en la terminal, en cambio, sí choca
  const t = startCustom(customExercise(cleanExercise({ title: 'x', goal: 'y', setup: setup.slice(0, 6), checks: ['on:main'] })), NOW);
  assert.deepEqual(plain(t.run('merge f').lines).slice(-1), ['Automatic merge failed; fix conflicts and then commit the result.']);
});

/* ítem 255: undo deshace el último comando de la práctica, sin empezar el ejercicio de nuevo */
const state = (r) => plain({ branches: [...r.branches], head: r.head, work: r.work, staged: r.staged, reflog: r.reflog, commits: r.commits.size, tracking: [...r.tracking] });

test('undo deshace un commit: la rama, lo preparado y el reflog vuelven a como estaban', () => {
  const r = fresh();
  run(r, 'touch a.txt', 'add a.txt');
  const before = state(r);
  assert.ok(r.run('commit -m "Add a"').ok);
  assert.notDeepEqual(state(r), before);
  const res = r.run('undo');
  assert.ok(res.ok && res.changed && res.undone);
  assert.deepEqual(plain(res.lines), ['Undid: git commit -m "Add a"']);
  assert.deepEqual(state(r), before);
  // y otra vez: el add, después el touch, hasta el repo de partida
  assert.deepEqual(plain(r.run('git undo').lines), ['Undid: git add a.txt']);
  assert.deepEqual(plain(r.run('undo').lines), ['Undid: touch a.txt']);
  assert.deepEqual(plain(r.work), []);
});

test('undo deshace un merge, también uno a medias (--no-commit)', () => {
  const r = start(1, NOW);
  const main = r.branches.get('main');
  assert.ok(r.run('merge feature').ok);
  assert.notEqual(r.branches.get('main'), main);
  assert.ok(r.run('undo').ok);
  assert.equal(r.branches.get('main'), main);
  assert.equal(EXERCISES[1].done(r), false, 'deshacer el merge deja el ejercicio sin resolver');
  // una fusión a medias (sin commit) también se deshace entera
  assert.ok(r.run('merge --no-commit feature').ok);
  assert.ok(r.merging);
  assert.ok(r.run('undo').ok);
  assert.equal(r.merging, null);
  assert.equal(r.branches.get('main'), main);
});

test('undo deshace un rebase: la rama vuelve a sus commits de antes', () => {
  const r = start(2, NOW);
  run(r, 'checkout feature');
  const tip = r.branches.get('feature');
  const commits = r.commits.size;
  assert.ok(r.run('rebase main').ok);
  assert.notEqual(r.branches.get('feature'), tip);
  assert.equal(r.run('undo').ok, true);
  assert.equal(r.branches.get('feature'), tip);
  assert.equal(r.commits.size, commits, 'las copias del rebase no quedan colgando en el repo');
  assert.deepEqual(plain(r.head), { branch: 'feature' });
  // un rebase -i a medias también: undo lo cancela como estaba antes de empezar
  assert.ok(r.run('rebase -i main').ok);
  assert.ok(r.rebasing);
  assert.ok(r.run('undo').ok);
  assert.equal(r.rebasing, null);
  assert.equal(r.branches.get('feature'), tip);
});

test('undo sin nada que deshacer: ni la preparación del ejercicio ni los comandos que solo leen', () => {
  for (let i = 0; i < EXERCISES.length; i++) {
    const r = start(i, NOW);
    r.run('status'); // el primer comando anota en el reflog de dónde partió HEAD, como git: eso no es un cambio que deshacer
    const before = state(r);
    run(r, 'status', 'log --oneline', 'reflog', 'branch', 'show', 'diff', 'help', 'nope');
    const res = r.run('undo');
    assert.equal(res.ok, false, `ejercicio ${i + 1}`);
    assert.equal(res.changed, false);
    assert.deepEqual(plain(res.lines), ['nothing to undo']);
    assert.deepEqual(state(r), before, `ejercicio ${i + 1}: undo no tocó nada`);
  }
  assert.equal(fresh().run('undo now').ok, false, 'undo no lleva argumentos');
});

test('undo deshace commit --amend aunque reescriba el último commit, y recuerda hasta 50 comandos', () => {
  const r = fresh();
  run(r, 'commit -m "Fix tpyo"');
  const sha = r.headSha;
  assert.ok(r.run('commit --amend -m "Fix typo"').ok);
  assert.ok(r.run('undo').ok);
  assert.equal(r.headSha, sha);
  assert.equal(r.commits.get(sha).message, 'Fix tpyo');
  const tip = r.headSha;
  for (let i = 0; i < 60; i++) r.run(`commit -m "c${i}"`);
  let undone = 0;
  while (r.run('undo').ok) undone++;
  assert.equal(undone, 50);
  assert.notEqual(r.headSha, tip, 'más allá de 50 comandos no se deshace');
});

test('una opción que la práctica no conoce se niega con el usage del comando y no toca nada (pendiente 10)', () => {
  const r = fresh();
  run(r, 'commit -m "Base"', 'branch otra', 'touch a.txt', 'add a.txt', 'touch b.txt', 'touch --new n.txt');
  const state = () => JSON.stringify([r.areas(), r.headSha, r.head, [...r.branches], r.stashes.length, r.merging, r.rebasing, r.picking]);
  const before = state();
  const undos = r.undos.length;
  // lo que en git ensaya, elige trozos o hace otra cosa: antes se corría como si la opción no estuviera
  const cases = {
    'commit --dry-run -m x': "unknown option `dry-run'",
    'commit -p -m x': "unknown switch `p'",
    'git rm -n a.txt': "unknown switch `n'",
    'git mv -n a.txt c.txt': "unknown switch `n'",
    'stash -p': "unknown switch `p'",
    'stash pop --index': "unknown option `index'",
    'reset -p HEAD': "unknown switch `p'",
    'reset --keep HEAD~1': "unknown option `keep'",
    'restore -p b.txt': "unknown switch `p'",
    'restore --staged --worktree a.txt': "unknown option `worktree'",
    'checkout -f otra': "unknown switch `f'",
    'checkout -B otra': "unknown switch `B'",
    'switch -C otra': "unknown switch `C'",
    'merge --quit': "unknown option `quit'",
    'rebase --root otra': "unknown option `root'",
    'cherry-pick -x HEAD': "unknown switch `x'",
    'revert --zzz HEAD': "unknown option `zzz'",
    'branch --zzz nueva': "unknown option `zzz'",
    'log --zzz': "unknown option `zzz'",
    'status --zzz': "unknown option `zzz'",
  };
  for (const [line, said] of Object.entries(cases)) {
    const res = r.run(line);
    assert.equal(res.ok, false, line);
    assert.equal(res.lines[0], `error: ${said}`, line);
    assert.match(res.lines[1], /^usage: /, line);
    assert.equal(state(), before, `${line}: cambió algo`);
  }
  // rm, mv y touch de la terminal lo dicen como la terminal
  assert.equal(r.run('rm -i b.txt').lines[0], "rm: invalid option -- 'i'");
  assert.equal(r.run('mv --zzz b.txt c.txt').lines[0], "mv: unrecognized option '--zzz'");
  assert.equal(r.run('touch --zzz c.txt').lines[0], "touch: unrecognized option '--zzz'");
  assert.equal(state(), before);
  assert.equal(r.undos.length, undos, 'un comando negado no deja nada que deshacer');
});

test('las opciones se leen como en git: cortas juntas, el valor pegado o con =, y sin valor lo dicen', () => {
  const r = fresh();
  r.run('touch a.txt');
  assert.ok(r.run('commit -qam "Una"').ok);
  assert.equal(r.commits.get(r.headSha).message, 'Una');
  assert.ok(r.run('commit --message="Dos cosas"').ok);
  assert.equal(r.commits.get(r.headSha).message, 'Dos cosas');
  assert.ok(r.run('commit -mTres').ok);
  assert.equal(r.commits.get(r.headSha).message, 'Tres');
  assert.ok(r.run('commit -m --zzz').ok, 'el valor de -m puede empezar con guion');
  assert.equal(r.run('commit -m').lines[0], "error: switch `m' requires a value");
  assert.equal(r.run('commit --amend=x').lines[0], "error: option `amend' takes no value");
  // checkout: la rama nueva es el valor de -b, y --detach se queda en el commit
  assert.ok(r.run('checkout HEAD~1 -b vieja').ok);
  assert.equal(r.head.branch, 'vieja');
  assert.equal(r.run('checkout -b').lines[0], "error: switch `b' requires a value");
  assert.ok(r.run('checkout --detach main').ok);
  assert.equal(r.head.sha, r.branches.get('main'));
  assert.ok(r.run('switch main').ok && r.run('switch --detach').ok);
  assert.equal(r.head.sha, r.branches.get('main'));
  r.run('switch main');
  // branch --list busca; no crea una rama con el patrón
  assert.deepEqual(plain(r.run('branch --list "vie*"').lines), ['  vieja']);
  assert.deepEqual(plain(r.run('branch -l nada').lines), []);
  assert.ok(!r.branches.has('nada'));
  // restore --source con el valor aparte
  assert.ok(r.run('restore --source HEAD~1 a.txt').ok && r.work.includes('a.txt'));
  assert.equal(r.run('restore --source nada a.txt').lines[0], 'fatal: could not resolve nada');
});

test('opciones: el valor que falta, lo que va tras -- y las que se contradicen no dejan el repo a medias', () => {
  const r = fresh();
  run(r, 'commit -m "Base"', 'branch otra', 'touch a.txt', 'add a.txt');
  const state = () => JSON.stringify([r.areas(), r.headSha, r.head, [...r.branches], [...r.upstream]]);
  const before = state();
  for (const [line, said] of [
    ['switch -c -q nueva', /'-q' is not a valid branch name/], // el valor de -c es -q, como en git
    ['checkout -b -x', /'-x' is not a valid branch name/],
    ['checkout -b nueva --detach', /cannot be used with '-b'/],
    ['switch -c nueva --detach', /cannot be used with '-c'/],
    ['branch -- -d otra', /'-d' is not a valid branch name/],
    ['branch -rd otra', /remote-tracking/],
    ['branch --list -d otra', /only lists/],
    ['restore -- --staged a.txt', /pathspec '--staged'/],
    ['restore --staged -s HEAD~1 a.txt', /--source/],
    ['restore --source=HEAD~1 .', /--source/],
    ['branch -f main HEAD~1', /cannot force update/],
    ['constructor --x', /is not a git command/],
  ]) {
    const res = r.run(line);
    assert.equal(res.ok, false, line);
    assert.match(res.lines[0], said, line);
    assert.equal(state(), before, `${line}: cambió algo`);
  }
  assert.ok(r.run('log --decorate=short --oneline').ok);
  assert.deepEqual(plain(r.run('branch -r zzz').lines), []);
  assert.ok(r.run('branch -f otra HEAD~1').ok);
  assert.equal(r.branches.get('otra'), r.commits.get(r.headSha).parents[0]);
  const amended = r.headSha;
  r.run('commit -m x -- --amend');
  assert.equal(r.commits.get(r.headSha).parents[0], amended, 'tras -- no hay opciones: es otro commit');
});

test('describe (ítem 304): la etiqueta anotada más cercana, los commits que van desde ella y el sha, como git 2.43', () => {
  const r = fresh();
  const says = (line, ...lines) => assert.deepEqual(plain(r.run(line).lines).join('\n'), lines.join('\n'), line);
  const sha = (ref) => r.resolve(ref);
  says('describe', 'fatal: No names found, cannot describe anything.');
  says('describe --always', sha('HEAD').slice(0, 7));
  run(r, 'tag nightly HEAD~1');
  says('describe', `fatal: No annotated tags can describe '${sha('HEAD')}'.\nHowever, there were unannotated tags: try --tags.`);
  says('describe --tags', `nightly-1-g${sha('HEAD').slice(0, 7)}`);
  says('describe HEAD~2', `fatal: No tags can describe '${sha('HEAD~2')}'.\nTry --always, or create some tags.`);
  run(r, 'tag -a v1.0 -m "Uno"', 'tag ligera');
  says('describe', 'v1.0');
  says('describe --tags', 'v1.0'); // la anotada gana a la ligera del mismo commit
  says('describe --long', `v1.0-0-g${sha('HEAD').slice(0, 7)}`);
  // dos ramas que se juntan: cuentan todos los commits que v1.0 no tiene, no solo los de la primera línea
  run(r, 'checkout -b feature', 'commit -m "a"', 'commit -m "b"', 'checkout main', 'commit -m "c"', 'merge --no-ff feature -m "m"');
  says('describe', `v1.0-4-g${sha('main').slice(0, 7)}`);
  says('describe main feature --abbrev=10', `v1.0-4-g${sha('main').slice(0, 10)}`, `v1.0-2-g${sha('feature').slice(0, 10)}`);
  says('describe --abbrev=0', 'v1.0');
  says('describe --exact-match', `fatal: no tag exactly matches '${sha('main')}'`);
  // entre dos de su historia, la que deja menos commits fuera
  run(r, 'tag -a v1.1 feature -m "Dos"');
  says('describe', `v1.1-2-g${sha('main').slice(0, 7)}`);
  // con cambios sin commit; un archivo nuevo no cuenta
  run(r, 'touch --new nuevo.txt');
  says('describe --dirty', `v1.1-2-g${sha('main').slice(0, 7)}`);
  run(r, 'touch a.txt');
  says('describe --dirty', `v1.1-2-g${sha('main').slice(0, 7)}-dirty`);
  says('describe --dirty HEAD', "fatal: option '--dirty' and commit-ishes cannot be used together");
  says('describe --long --abbrev=0', "fatal: options '--long' and '--abbrev=0' cannot be used together");
  says('describe nada', 'fatal: Not a valid object name nada');
  says('describe --abbrev 4', 'fatal: Not a valid object name 4'); // el valor solo va pegado con «=»
  says('describe --abbrev', `v1.1-2-g${sha('main').slice(0, 7)}`);
  says('describe v1.1 nada', 'v1.1', 'fatal: Not a valid object name nada');
  says('describe --exact-match v1.1 main', 'v1.1', `fatal: no tag exactly matches '${sha('main')}'`); // lo ya resuelto sale igual
  assert.equal(r.run('describe --contains').ok, false, 'una opción que la práctica no tiene se niega');
  assert.equal(r.run('describe').changed, false);
  // el nombre que da describe sirve para volver al commit, como en git: solo cuenta el sha del final
  assert.equal(sha(`v1.0-2-g${sha('feature').slice(0, 7)}`), sha('feature'));
  assert.equal(sha(`otra-cosa-g${sha('feature').slice(0, 7)}~1`), sha('feature~1'));
  assert.equal(sha('v1.0-2-g0000000'), null);
});

test('.gitignore: status lee las reglas unas pocas veces, no una por archivo (un ejercicio compartido trae sus propias líneas)', () => {
  const r = fresh();
  run(r, 'echo "*.log" >> .gitignore', ...Array.from({ length: 30 }, (_, i) => `touch --new n${i}.log n${i}.txt`));
  let reads = 0;
  const { ignoreLines } = r;
  r.ignoreLines = function () {
    reads++;
    return ignoreLines.call(this);
  };
  assert.equal(plain(r.run('status --ignored').lines).filter((l) => l.endsWith('.log')).length, 30);
  r.run('clean -n');
  r.run('add .');
  assert.ok(reads < 15, `leyó las reglas ${reads} veces`);
});

test('.gitignore: un patrón con muchos ** no se vuelve lento, y con un emoji en la ruta sigue acertando', () => {
  const r = fresh();
  run(r, `echo "${'**/'.repeat(31)}z0" >> .gitignore`, 'echo "**/fin" >> .gitignore', 'touch --new x😀/b/fin');
  for (let i = 0; i < 7; i++) r.run(`touch --new ${'a/'.repeat(29)}x${i}`);
  assert.deepEqual(plain(r.run('check-ignore x😀/b/fin').lines), ['x😀/b/fin']);
  const from = process.cpuUsage();
  for (let i = 0; i < 17; i++) r.run('status -s --ignored');
  const { user } = process.cpuUsage(from);
  assert.ok(user < 2e6, `17 status tardaron ${Math.round(user / 1000)} ms de procesador`);
});

test('.gitignore (ítem 308): deja fuera lo nuevo que nombra, no lo que git ya sigue, como git 2.43', () => {
  const r = fresh();
  const says = (line, ...lines) => assert.deepEqual(plain(r.run(line).lines).join('\n'), lines.join('\n'), line);
  run(r, 'touch --new clave.txt', 'add clave.txt', 'commit -m "Con la clave"', 'touch --new build/a.js', 'touch --new build/keep.log', 'touch --new a.log', 'touch --new docs/keep.log');
  says('echo hola', 'hola');
  says('cat .gitignore', 'cat: .gitignore: No such file or directory');
  run(r, 'echo "*.log" >> .gitignore', 'echo "!keep.log" >> .gitignore', 'echo build/ >> .gitignore', 'echo clave.txt >> .gitignore');
  says('cat .gitignore', '*.log', '!keep.log', 'build/', 'clave.txt');
  // el ! recupera docs/keep.log, pero no build/keep.log: su carpeta ya quedó fuera
  says('status -s', '?? .gitignore', '?? docs/');
  says('status -s --ignored', '?? .gitignore', '?? docs/', '!! a.log', '!! build/');
  assert.match(plain(r.run('status --ignored').lines).join('\n'), /Untracked files:\n\tdocs\/\n\t\.gitignore\nIgnored files:\n.*\n\ta\.log\n\tbuild\/$/);
  says('check-ignore a.log build/keep.log docs/keep.log clave.txt', 'a.log', 'build/keep.log');
  says('check-ignore -v a.log build/keep.log docs/keep.log', '.gitignore:1:*.log\ta.log', '.gitignore:3:build/\tbuild/keep.log', '.gitignore:2:!keep.log\tdocs/keep.log');
  assert.deepEqual(plain(r.areas().work.map((x) => x.file)), ['.gitignore', 'docs/keep.log'], 'las tres áreas tampoco lo muestran');
  // add: un nombre ignorado se niega (y lo demás se prepara), . lo salta y -f lo fuerza
  const no = r.run('add a.log build/a.js docs/keep.log');
  assert.equal(no.ok, false);
  assert.match(plain(no.lines).join('\n'), /^The following paths are ignored by one of your \.gitignore files:\na\.log\nbuild\nhint: Use -f/);
  assert.deepEqual(plain(r.staged.map((s) => s.file)), ['docs/keep.log']);
  run(r, 'add .');
  assert.deepEqual(plain(r.staged.map((s) => s.file)).sort(), ['.gitignore', 'docs/keep.log']);
  run(r, 'add -f a.log', 'commit -m "Reglas"');
  // lo que ya se seguía sigue: hay que sacarlo del índice
  run(r, 'touch clave.txt');
  says('status -s', ' M clave.txt');
  run(r, 'git rm --cached -f clave.txt');
  says('status -s --ignored', 'D  clave.txt', '!! build/', '!! clave.txt');
  run(r, 'commit -m "Sin la clave"');
  assert.equal(plain(r.run('status').lines).at(-1), 'nothing to commit, working tree clean');
  // las reglas van con sus commits: donde no estaban, no valen
  run(r, 'checkout -b antes HEAD~3');
  says('status -s', '?? build/', '?? clave.txt');
});

test('.gitignore y los demás comandos: clean -x y -X, stash -u y undo', () => {
  const r = fresh();
  const says = (line, ...lines) => assert.deepEqual(plain(r.run(line).lines).join('\n'), lines.join('\n'), line);
  run(r, 'echo "*.log" > .gitignore', 'add .', 'commit -m "Reglas"', 'touch --new a.log', 'touch --new n.txt');
  says('clean -n', 'Would remove n.txt');
  says('clean -nx', 'Would remove a.log', 'Would remove n.txt');
  says('clean -nX', 'Would remove a.log');
  run(r, 'stash -u');
  assert.deepEqual(plain(r.untracked), ['a.log'], 'stash -u no se lleva lo ignorado');
  run(r, 'echo "otra" > .gitignore');
  says('status -s', ' M .gitignore', '?? a.log');
  run(r, 'undo');
  says('cat .gitignore', '*.log');
  says('status -s');
  run(r, 'echo "otra" >> .gitignore', 'restore .gitignore');
  says('cat .gitignore', '*.log'); // tirar el cambio repone las del commit
  // un patrón con muchos asteriscos (un ejercicio compartido trae los suyos) no cuelga la página
  run(r, `echo "${'*a'.repeat(50)}b" >> .gitignore`, `touch --new ${'a'.repeat(60)}`);
  const antes = Date.now();
  says('check-ignore ' + 'a'.repeat(60));
  assert.ok(Date.now() - antes < 1000);
});

test('.gitignore: lo que decía cada commit no se pierde ni se cruza con lo escrito en otra rama (ítem 308)', () => {
  // cada guion, contra git 2.43: lo que dice .gitignore al final y cómo quedan los archivos nuevos
  const cases = [
    [['echo "*.log" > .gitignore', 'add .gitignore', 'commit -m r', 'commit --amend -m r2'], '*.log', '!! a.log ?? a.tmp'],
    [['echo "*.log" > .gitignore', 'add .gitignore', 'commit -m r', 'echo "*.tmp" >> .gitignore', 'stash', 'echo otra > .gitignore', 'restore .gitignore', 'stash pop'], '*.log *.tmp', 'M .gitignore !! a.log !! a.tmp'],
    [['echo "*.log" > .gitignore', 'add .gitignore', 'commit -m r', 'switch -c f', 'echo "*.tmp" > .gitignore', 'commit -am f', 'switch main', 'touch .gitignore', 'commit -am z'], '*.log', null],
    [['echo "*.log" > .gitignore', 'add .gitignore', 'commit -m r', 'revert HEAD'], null, '?? a.log ?? a.tmp'],
    [['echo "*.log" > .gitignore', 'add .gitignore', 'commit -m r', 'echo "*.tmp" > .gitignore', 'commit -am t', 'revert HEAD'], '*.log', '!! a.log ?? a.tmp'],
    [['echo "*.log" > .gitignore', 'add .gitignore', 'commit -m r', 'rm .gitignore', 'commit -am q', 'revert HEAD'], '*.log', '!! a.log ?? a.tmp'],
    [['switch -c f', 'echo "*.log" > .gitignore', 'add .gitignore', 'commit -m r', 'switch -c g main', 'echo "*.tmp" > .gitignore', 'add .gitignore', 'commit -m t', 'switch main', 'merge --squash f', 'commit -m s'], '*.log', '!! a.log ?? a.tmp'],
  ];
  for (const [lines, says, status] of cases) {
    const r = new Repo({ now: NOW });
    r.commit('c0');
    for (const l of ['touch --new a.log', 'touch --new a.tmp', ...lines]) {
      const out = r.run(l);
      assert.ok(out.ok, `${l}: ${out.lines}`);
    }
    if (says === null) assert.equal(r.run('cat .gitignore').ok, false, lines.join('; '));
    else assert.equal(r.run('cat .gitignore').lines.join(' '), says, lines.join('; '));
    if (status) assert.equal(r.run('status -s --ignored').lines.map((l) => l.trim()).sort().join('|'), status.split(/ (?=[!?M])/).sort().join('|'), lines.join('; '));
  }
});

test('worktree remove mira el .gitignore del árbol que quita, no el de aquí (ítem 308)', () => {
  const start = (...lines) => {
    const r = new Repo({ now: NOW });
    r.commit('c0');
    for (const l of lines) assert.ok(r.run(l).ok, l);
    return r;
  };
  const here = start('worktree add -b w ../w', 'echo "*.log" > .gitignore', 'add .', 'commit -m r', 'cd ../w', 'touch --new a.log', 'cd ../app');
  assert.match(here.run('worktree remove ../w').lines[0], /contains modified or untracked files/);
  const there = start('worktree add -b w ../w', 'cd ../w', 'echo "*.log" > .gitignore', 'add .', 'commit -m r', 'touch --new a.log', 'cd ../app');
  assert.ok(there.run('worktree remove ../w').ok, 'lo único suelto está ignorado allí');
});

