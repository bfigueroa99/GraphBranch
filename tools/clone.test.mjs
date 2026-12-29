#!/usr/bin/env node
/* Pruebas de «Clonar o abrir en otro programa» (ítem 266): js/clone.js con las fuentes de verdad, sin red, y electron/clone-link.js.

     node --test                   todas las pruebas (archivos *.test.mjs)
     node tools/clone.test.mjs     solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { isCloneLink } = createRequire(import.meta.url)('../electron/clone-link.js');

const ctx = vm.createContext({
  console, setTimeout, clearTimeout, URL, URLSearchParams, AbortController, TextEncoder, TextDecoder,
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
run('sources/github-parse.js');
run('sources/github.js');
for (const f of readdirSync(join(root, 'js', 'sources'))) if (/extends GB\.GitHubSource/.test(readFileSync(join(root, 'js', 'sources', f), 'utf8'))) run('sources/' + f);
run('textview.js'); // `pullsComplete`: si se sabe que una rama no tiene PR
run('clone.js');
const { GB } = ctx;
const { urlOf, command, partialOf, apps, switchTo, worktreeOf, pullTo, pickOf, codespace, webEditor, openPr } = GB.clone;

test('la dirección para clonar, en cada servicio', () => {
  const casos = [
    [new GB.GitHubSource({ owner: 'o', name: 'r.js', token: 'ghp_x' }), 'https://github.com/o/r.js.git'],
    [new GB.GitHubSource({ owner: 'o', name: 'r', apiUrl: 'https://ghe.example.com/api/v3' }), 'https://ghe.example.com/o/r.git'],
    [new GB.GitLabSource({ path: 'grupo/sub/repo', token: 'glpat' }), 'https://gitlab.com/grupo/sub/repo.git'],
    [new GB.CodebergSource({ owner: 'o', name: 'r' }), 'https://codeberg.org/o/r.git'],
    [new GB.CodebergSource({ owner: 'o', name: 'r', webUrl: 'https://git.example.com/forja' }), 'https://git.example.com/forja/o/r.git'],
    [new GB.BitbucketSource({ owner: 'o', name: 'r' }), 'https://bitbucket.org/o/r.git'],
    [new GB.BitbucketServerSource({ owner: 'ANA', name: 'api', webUrl: 'https://bb.example.com' }), 'https://bb.example.com/scm/ANA/api.git'],
    [new GB.BitbucketServerSource({ owner: '~ana', name: 'api', webUrl: 'https://bb.example.com' }), 'https://bb.example.com/scm/~ana/api.git'],
    [new GB.AzureSource({ owner: 'org/Mi proyecto', name: 'api' }), 'https://dev.azure.com/org/Mi%20proyecto/_git/api'],
    [new GB.HuggingFaceSource({ owner: 'datasets/o', name: 'r' }), 'https://huggingface.co/datasets/o/r'],
  ];
  for (const [src, url] of casos) {
    assert.equal(urlOf(src), url);
    assert.equal(command(url), `git clone ${url}`);
  }
  const g = new GB.GerritSource({ owner: 'review.example.com/a/b', name: 'c' });
  assert.equal(urlOf(g), `https://${g.server}/${g.project}`);
});

test('clonar un repo enorme sin esperar (ítem 337): el clon parcial desde 500 MB, solo donde el servicio lo documenta', () => {
  const big = 2_100_000; // 2 GB, en KB como lo da GitHub
  const con = (src, kb) => Object.assign(src, { data: Object.assign(src.data, { repo: Object.assign(src.data.repo, { sizeKB: kb }) }) });
  const gh = con(new GB.GitHubSource({ owner: 'o', name: 'r.js', token: 'ghp_x' }), big);
  assert.equal(partialOf(gh), 'git clone --filter=blob:none https://github.com/o/r.js.git');
  assert.equal(partialOf(con(new GB.GitHubSource({ owner: 'o', name: 'r', apiUrl: 'https://ghe.example.com/api/v3' }), big)), 'git clone --filter=blob:none https://ghe.example.com/o/r.git', 'también Enterprise');
  assert.equal(partialOf(con(new GB.CodebergSource({ owner: 'o', name: 'r' }), big)), 'git clone --filter=blob:none https://codeberg.org/o/r.git');
  assert.equal(partialOf(con(new GB.CodebergSource({ owner: 'o', name: 'r', webUrl: 'https://git.example.com' }), big)), 'git clone --filter=blob:none https://git.example.com/o/r.git');
  // hasta 500 MB, o sin el tamaño, el clon de siempre basta
  for (const kb of [500 * 1024, 30_000, 0, null, undefined, -1, NaN, 'x']) assert.equal(partialOf(con(new GB.GitHubSource({ owner: 'o', name: 'r' }), kb)), '', String(kb));
  assert.equal(partialOf(con(new GB.GitHubSource({ owner: 'o', name: 'r' }), 500 * 1024 + 1)), 'git clone --filter=blob:none https://github.com/o/r.git', 'un KB más ya es enorme');
  // donde el servicio no documenta el clon parcial, ni sin dirección (la demo, una carpeta de este equipo), no se ofrece
  for (const src of [new GB.GitLabSource({ path: 'o/r' }), new GB.BitbucketSource({ owner: 'o', name: 'r' }), new GB.AzureSource({ owner: 'o/p', name: 'r' }), new GB.HuggingFaceSource({ owner: 'o', name: 'r' }), new GB.LocalGitSource({ id: 'x', name: 'c' })]) assert.equal(partialOf(con(src, big)), '', src.constructor.name);
  assert.equal(partialOf({ data: { repo: { url: 'https://github.com/o/r', demo: true, sizeKB: big } } }), '');
  assert.equal(partialOf({ data: { repo: { url: 'https://github.com/o/$(id)', sizeKB: big } } }), '', 'nada que una terminal interprete');
  assert.equal(partialOf(null), '');
});

test('traer el PR de un fork (ítem 312): la referencia de cada servicio, y nada donde no la publica', () => {
  const gh = new GB.GitHubSource({ owner: 'o', name: 'r' });
  assert.equal(pullTo(gh, 12), 'git fetch origin pull/12/head && git switch --detach FETCH_HEAD');
  assert.equal(pullTo(new GB.CodebergSource({ owner: 'o', name: 'r', webUrl: 'https://git.example.com' }), 3), 'git fetch origin pull/3/head && git switch --detach FETCH_HEAD');
  assert.equal(pullTo(new GB.GitLabSource({ path: 'o/r' }), 7), 'git fetch origin merge-requests/7/head && git switch --detach FETCH_HEAD');
  for (const src of [new GB.BitbucketSource({ owner: 'o', name: 'r' }), new GB.AzureSource({ owner: 'o/p', name: 'r' }), new GB.LocalGitSource({ id: 'x', name: 'c' }), { data: { repo: { url: 'https://github.com/o/r', demo: true } } }, null]) assert.equal(pullTo(src, 1), '');
  for (const n of [0, -1, 1.5, '1', '1; id', null, NaN]) assert.equal(pullTo(gh, n), '', String(n));
});

test('abrir una rama en otra carpeta (ítem 334): su git worktree add al lado del clon, y nada con un nombre peligroso', () => {
  assert.equal(worktreeOf('feat'), 'git fetch origin && git worktree add ../feat feat');
  assert.equal(worktreeOf('feat/login'), 'git fetch origin && git worktree add ../feat-login feat/login', 'la carpeta, sin subcarpetas');
  assert.equal(worktreeOf('equipo/año/v1.2'), 'git fetch origin && git worktree add ../equipo-año-v1.2 equipo/año/v1.2');
  // lo que una terminal interpretaría, o lo que no es un nombre, no se ofrece
  for (const malo of ['$(id)', 'a;id', 'a b', '-x', '../a', '.oculta', 'a\nb', '`id`', '', null, undefined]) assert.equal(worktreeOf(malo), '', String(malo));
});

test('llevar un commit a otra rama (ítem 333): su git cherry-pick -x con el SHA entero, y nada con otra cosa', () => {
  const sha = 'a'.repeat(39) + 'f';
  assert.equal(pickOf(sha), `git cherry-pick -x ${sha}`);
  assert.equal(pickOf(sha.toUpperCase()), `git cherry-pick -x ${sha}`, 'en minúsculas, como lo escribe git');
  assert.equal(pickOf('b'.repeat(64)), `git cherry-pick -x ${'b'.repeat(64)}`, 'un repo con SHA-256');
  // uno corto puede ser ambiguo en otro clon; lo demás no es un SHA y no va a una terminal
  for (const malo of ['abc1234', 'a'.repeat(41), 'g'.repeat(40), `${'a'.repeat(40)};id`, `${'a'.repeat(40)}\nid`, ` ${'a'.repeat(40)}`, '$(id)', '', null, undefined, 42]) assert.equal(pickOf(malo), '', String(malo));
});

test('sin dirección no hay nada que clonar: la demo, una carpeta local, un servicio que no se conoce', () => {
  assert.equal(urlOf(null), '');
  assert.equal(urlOf({ data: { repo: { url: null, demo: true } } }), '');
  assert.equal(urlOf({ data: { repo: { url: 'https://github.com/o/r', demo: true } } }), '');
  assert.equal(urlOf(new GB.LocalGitSource({ id: 'x', name: 'carpeta' })), '');
  assert.equal(urlOf({ host: 'otro', data: { repo: { url: 'https://otro.example/o/r' } } }), '');
});

test('nada que una terminal pueda interpretar se ofrece para copiar', () => {
  for (const url of ['https://github.com/o/$(id).git', 'https://github.com/o/r;id', 'https://u:clave@github.com/o/r.git', "https://github.com/o/r'", 'https://github.com/o/r&x=1', 'ssh://git@github.com/o/r', 'javascript:alert(1)', 'https://github.com/o/r\nid']) {
    assert.equal(command(url), '', url);
    assert.equal(apps(url).length, 0, url);
    assert.equal(urlOf({ data: { repo: { url } } }), '', url);
  }
  for (const b of ['$(id)', 'a$(id)', 'a`id`', 'a;id', 'a&id', 'a|id', "a'b", 'a"b', '-f', '--orphan', 'a>b', 'a b', 'a\nid', 'a%PATH%', '!x', '@', 'a#b', '', null]) assert.equal(switchTo(b), '', String(b));
  for (const b of ['main', 'feat/x-1', 'dependabot/npm_and_yarn/a-1.2.3', 'año/ñandú', '修正/甲', 'feat/@scope/x']) assert.equal(switchTo(b), `git fetch origin && git switch ${b}`);
});

test('abrir una rama en un Codespace (ítem 317): solo de github.com, con el nombre codificado y sin token', () => {
  const src = new GB.GitHubSource({ owner: 'o', name: 'r.js', token: 'ghp_x' });
  assert.equal(codespace(src, 'main'), 'https://codespaces.new/o/r.js/tree/main?quickstart=1');
  assert.equal(codespace(src, 'feat/$(id)?a#b&c'), 'https://codespaces.new/o/r.js/tree/feat/%24(id)%3Fa%23b%26c?quickstart=1');
  assert.equal(codespace(src, ''), '');
  for (const otro of [new GB.GitHubSource({ owner: 'o', name: 'r', apiUrl: 'https://ghe.example.com/api/v3' }), new GB.GitLabSource({ path: 'o/r' }), new GB.CodebergSource({ owner: 'o', name: 'r' }), new GB.LocalGitSource({ id: 'x', name: 'c' }), { data: { repo: { url: 'https://github.com/o/r', demo: true } } }]) assert.equal(codespace(otro, 'main'), '');
});

test('abrir el pull request de una rama (ítem 331): con commits propios, sin PR abierto y con la lista de PRs completa', () => {
  const src = new GB.GitHubSource({ owner: 'o', name: 'r.js', token: 'ghp_x' });
  const d = src.data;
  Object.assign(d.repo, { defaultBranch: 'dev/v2' });
  Object.assign(d, { loaded: true, totalPulls: 0 });
  for (const [sha, ...parents] of [['a'], ['b', 'a'], ['m', 'b', 'x'], ['x', 'a'], ['y', 'x']]) d.commits.set(sha, { sha, parents });
  for (const [name, sha] of [['dev/v2', 'm'], ['feat/$(id)?a#b&c', 'y'], ['fusionada', 'x'], ['recien', 'm'], ['suelta', 'zz']]) d.branches.set(name, { name, sha });
  const raro = 'feat/$(id)?a#b&c';
  const url = 'https://github.com/o/r.js/compare/dev/v2...feat/%24(id)%3Fa%23b%26c?quick_pull=1';
  assert.equal(openPr(src, raro), url);
  assert.match(openPr(src, 'suelta'), /\.\.\.suelta\?quick_pull=1$/, 'su historia no está cargada: se ofrece');
  for (const b of ['dev/v2', 'fusionada', 'recien', 'no-existe', '', undefined]) assert.equal(openPr(src, b), '', String(b));
  d.pulls.set(7, { number: 7, head: raro, sameRepo: false });
  assert.equal(openPr(src, raro), url, 'un PR de un fork con el mismo nombre no es de esta rama');
  d.pulls.set(7, { number: 7, head: raro, sameRepo: true });
  assert.equal(openPr(src, raro), '', 'ya tiene uno');
  d.pulls.clear();
  d.totalPulls = 80;
  assert.equal(openPr(src, raro), '', 'la lista de PRs quedó cortada: no se sabe');
  d.totalPulls = 0;
  d.repo.demo = true;
  assert.equal(openPr(src, raro), '');
  assert.equal(openPr(new GB.GitLabSource({ path: 'o/r' }), 'x'), '');
  assert.equal(openPr(null, 'x'), '');
});

test('abrir en github.dev (ítem 327): el PR de la rama, o el repo desde su rama por defecto; otra rama sin PR, nada', () => {
  const src = new GB.GitHubSource({ owner: 'o', name: 'r.js', token: 'ghp_x' });
  src.data.repo.defaultBranch = 'main';
  assert.equal(webEditor(src, 'feat/x', 12), 'https://github.dev/o/r.js/pull/12');
  assert.equal(webEditor(src, 'main'), 'https://github.dev/o/r.js');
  assert.equal(webEditor(src, 'main', 7), 'https://github.dev/o/r.js/pull/7', 'dev con un PR hacia master: el PR');
  for (const [b, pr] of [['feat/x', null], ['feat/x', 0], ['feat/x', '12/../../x'], ['', null], [undefined, undefined]]) assert.equal(webEditor(src, b, pr), '', String([b, pr]));
  for (const otro of [new GB.GitHubSource({ owner: 'o', name: 'r', apiUrl: 'https://ghe.example.com/api/v3' }), new GB.GitLabSource({ path: 'o/r' }), new GB.LocalGitSource({ id: 'x', name: 'c' }), { data: { repo: { url: 'https://github.com/o/r', demo: true, defaultBranch: 'main' } } }]) assert.equal(webEditor(otro, 'main', 3), '');
});

test('los enlaces a los programas llevan la dirección codificada, y la app de escritorio solo abre esos', () => {
  const list = apps('https://github.com/o/r.git');
  assert.deepEqual([...list].map((a) => a.href), [
    'vscode://vscode.git/clone?url=https%3A%2F%2Fgithub.com%2Fo%2Fr.git',
    'gittower://openRepo/https%3A%2F%2Fgithub.com%2Fo%2Fr.git',
    'sourcetree://cloneRepo?cloneUrl=https%3A%2F%2Fgithub.com%2Fo%2Fr.git',
  ]);
  for (const a of list) assert.equal(isCloneLink(a.href), true, a.id);
  for (const a of apps('https://dev.azure.com/org/Mi%20proyecto/_git/api')) assert.equal(isCloneLink(a.href), true, a.id);
  for (const malo of [
    'vscode://file/etc/passwd', 'vscode://vscode.git/clone?url=file%3A%2F%2F%2Fetc', 'vscode://vscode.git/clone?url=https%3A%2F%2Fu%3Ap%40h.com%2Fr',
    'vscode://vscode.git/clone?url=https%3A%2F%2Fh.com%2Fr&ref=--x', 'vscode://otra.extension/clone?url=https%3A%2F%2Fh.com%2Fr', 'vscode://vscode.git/clone?url=ssh%3A%2F%2Fh.com%2Fr',
    'vscode://vscode.git/clone?url=https%3A%2F%2Fh.com%2Fr%', ...['https://h.com/r\n--upload-pack=x', 'https://h.com/r --config a=b', 'https://h.com/";calc', 'https://h.com\\x', 'https://h.com/r?x=1', 'https://h.com/r#x'].map((u) => `vscode://vscode.git/clone?url=${encodeURIComponent(u)}`),
    'file:///etc/passwd', 'http://h.com', 'ms-msdt:/id', '', null,
  ]) assert.equal(isCloneLink(malo), false, String(malo));
  const forma = (file, name) => readFileSync(join(root, file), 'utf8').match(new RegExp(`const ${name} = (.+);`))[1];
  assert.equal(forma('electron/clone-link.js', 'REPO'), forma('js/clone.js', 'SAFE_URL'), 'la página y la app de escritorio piden la misma forma');
});
