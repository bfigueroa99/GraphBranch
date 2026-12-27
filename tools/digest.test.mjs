#!/usr/bin/env node
/* Pruebas de js/digest.js: el resumen de la semana con datos fijos.

     node --test                      todas las pruebas (archivos *.test.mjs)
     node tools/digest.test.mjs       solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ctx = vm.createContext({ window: { GB: {} } });
vm.runInContext(readFileSync(join(root, 'js', 'digest.js'), 'utf8'), ctx, { filename: 'digest.js' });
const { compute, toMarkdown, computeOrg, toMarkdownOrg, imageLines, imageLinesOrg, toCanvas, toCanvasOrg, pullsList } = ctx.window.GB.digest;

const DAY = 864e5;
const NOW = Date.UTC(2026, 9, 14, 12);
const ago = (d) => NOW - d * DAY;
const c = (sha, d, parents, login) => [sha, { sha, date: ago(d), parents, author: { login, name: login } }];

function repo() {
  return {
    commits: new Map([
      c('a', 40, [], 'ana'), // vieja
      c('b', 6, ['a'], 'ana'),
      c('x', 3, ['b'], 'beto'),
      c('y', 2, ['x'], 'beto'),
      c('f', 1, ['b'], 'ana'),
      c('m', 0.5, ['y', 'f'], 'beto'),
    ]),
    branches: new Map([
      ['main', { name: 'main', sha: 'm' }],
      ['feat', { name: 'feat', sha: 'f' }],
    ]),
  };
}
const acts = [
  { id: '1', kind: 'pr-merge', time: ago(1), number: 7, detail: 'Arregla `x` [y]', title: 'PR #7', url: 'https://example.com/7' },
  { id: '1', kind: 'pr-merge', time: ago(1), number: 7, detail: 'repetido', url: 'https://example.com/7' },
  { id: '2', kind: 'pr-merge', time: ago(9), number: 3, detail: 'vieja' },
  { id: '3', kind: 'release', time: ago(2), title: 'v1.2.0', url: 'javascript:alert(1)' },
  { id: '4', kind: 'push', time: ago(1) },
];

test('cuenta lo de los últimos 7 días y nada más viejo', () => {
  const d = compute(repo(), acts, NOW);
  assert.equal(d.commits, 5);
  assert.equal(d.merged.total, 1);
  assert.equal(d.merged.rows[0].number, 7);
  assert.equal(d.releases.total, 1);
});

test('quién aportó: orden por commits y empate por nombre', () => {
  const d = compute(repo(), acts, NOW);
  assert.deepEqual(JSON.parse(JSON.stringify(d.people.rows)), [{ name: 'beto', commits: 3 }, { name: 'ana', commits: 2 }]);
});

test('un commit sin fecha válida no deja de considerar nuevo a un autor', () => {
  const d = repo();
  d.commits.set('sin-fecha', { sha: 'sin-fecha', date: 'sin fecha', parents: [], author: { login: 'beto' } });
  assert.equal(compute(d, acts, NOW).newcomers, 1);
});

test('la rama más activa es la que alcanza más commits de la semana', () => {
  const d = compute(repo(), acts, NOW);
  assert.equal(d.branch.name, 'main');
  assert.equal(d.branch.commits, 5);
});

test('semana sin nada: ceros y sin rama', () => {
  const d = compute({ commits: new Map(), branches: new Map() }, [], NOW);
  assert.equal(d.commits, 0);
  assert.equal(d.branch, null);
  assert.match(toMarkdown(d, 'a/b', { head: 'S · {repo}', commits: 'C: {n}', merged: 'M', releases: 'R', people: 'P', branch: 'B' }, undefined, 'nada'), /nada/);
});

test('Markdown: escapa el texto de afuera y no enlaza esquemas raros', () => {
  const d = compute(repo(), acts, NOW);
  const t = { head: 'Semana · {repo}', commits: 'Commits: {n}', merged: 'Fusionados', releases: 'Releases', people: 'Quién', branch: 'Rama' };
  const out = toMarkdown(d, 'acme/orbita', t, (ms) => new Date(ms).toISOString().slice(0, 10), '—');
  assert.match(out, /^# Semana · acme\/orbita/);
  assert.match(out, /\[#7 Arregla \\`x\\` \\\[y\\\]\]\(https:\/\/example\.com\/7\)/);
  assert.match(out, /- v1\.2\.0\n/); // javascript: no se vuelve enlace
  assert.doesNotMatch(out, /javascript:/);
  assert.match(out, /Commits: 5/);
});

test('Markdown: una dirección con paréntesis no abre otro enlace, y una @ escrita como entidad no llega como mención', () => {
  const { standup, toMarkdownStandup } = ctx.window.GB.digest;
  const commits = new Map([['abc1234', { sha: 'abc1234', parents: [], date: NOW - 36e5, author: { login: 'ana', name: 'ana' }, message: 'Gracias &#64;pepe &amp; R&D', url: 'https://g.example/a)[c](http://evil.example' }]]);
  const text = toMarkdownStandup(standup([{ repo: 'o/r', data: { repo: {}, branches: new Map(), commits } }], NOW), 'o/r', { title: 'T', short: '', opened: '', merged: '', reviewed: '' });
  assert.match(text, /\(https:\/\/g\.example\/a%29\[c\]%28http:\/\/evil\.example\) Gracias &amp;#64;pepe &amp;amp; R&D/);
});

test('los títulos que llegan como mensajes por traducir se pasan a texto, y sin número no sobra «#»', () => {
  const msg = { key: 'x' };
  const d = compute(repo(), [{ id: '9', kind: 'pr-merge', time: ago(1), detail: msg }, { id: '8', kind: 'release', time: ago(1), title: msg }], NOW, 7, () => 'Texto');
  assert.equal(d.merged.rows[0].title, 'Texto');
  assert.equal(d.releases.rows[0].title, 'Texto');
  const out = toMarkdown(d, 'a/b', { head: 'S', commits: 'C {n}', merged: 'M', releases: 'R', people: 'P', branch: 'B' });
  assert.match(out, /\n- Texto\n/);
  assert.doesNotMatch(out, /undefined|object Object|#undefined/);
});

test('organización: junta dos repos, ordena por commits y deja fuera los quietos', () => {
  const quiet = { commits: new Map([c('z', 30, [], 'ana')]), branches: new Map([['main', { name: 'main', sha: 'z' }]]) };
  const o = computeOrg([{ repo: 'acme/quieto', data: quiet, acts: [] }, { repo: 'acme/web', data: repo(), acts }, { repo: 'acme/api', data: { commits: new Map([c('q', 1, [], 'ana')]), branches: new Map([['main', { name: 'main', sha: 'q' }]]) }, acts: [] }], NOW);
  assert.equal(o.repos, 3);
  assert.equal(o.commits, 6);
  assert.equal(o.merged, 1);
  assert.equal(o.releases, 1);
  assert.deepEqual(o.rows.map((r) => r.repo), ['acme/web', 'acme/api']);
  const t = { head: 'Semana · {repo}', commits: 'Commits: {n}', merged: 'Fusionados', releases: 'Releases', people: 'Quién', branch: 'Rama' };
  const out = toMarkdownOrg(o, 'acme', t, (ms) => new Date(ms).toISOString().slice(0, 10), '—');
  assert.match(out, /^# Semana · acme\n/);
  assert.match(out, /## acme\/web\n\n- Commits: 5/);
  assert.match(out, /Fusionados: #7/);
  assert.doesNotMatch(out, /acme\/quieto|undefined/);
});

test('organización: más de 20 repos activos se recortan y sin actividad dice «nada»', () => {
  const many = Array.from({ length: 22 }, (_, i) => ({ repo: `o/r${i}`, data: { commits: new Map([c('a' + i, 1, [], 'x')]), branches: new Map() }, acts: [] }));
  const o = computeOrg(many, NOW);
  assert.equal(o.rows.length, 20);
  assert.equal(o.hidden, 2);
  const t = { head: 'S · {repo}', commits: 'C: {n}', merged: 'M', releases: 'R', people: 'P', branch: 'B' };
  assert.match(toMarkdownOrg(o, 'o', t), /… \+2/);
  assert.match(toMarkdownOrg(computeOrg([], NOW), 'o', t, undefined, 'nada'), /nada/);
});

test('organización: el nombre de un repo se escapa en el Markdown', () => {
  const o = computeOrg([{ repo: 'a/x*[y]', data: repo(), acts: [] }], NOW);
  assert.match(toMarkdownOrg(o, 'a', { head: 'S {repo}', commits: 'C {n}', merged: 'M', releases: 'R', people: 'P', branch: 'B' }), /## a\/x\\\*\\\[y\\\]/);
});

test('la imagen del resumen: líneas recortadas y texto pintado en el canvas', () => {
  const d = compute(repo(), acts, NOW);
  const t = { head: 'Semana de {repo}', commits: '{n} commits', merged: 'PRs', releases: 'Releases', people: 'Personas', branch: 'Rama' };
  const lines = imageLines({ ...d, branch: { name: 'x'.repeat(200), commits: 3 } }, 'o/r', t);
  assert.equal(lines[0].text, 'Semana de o/r');
  assert.ok(lines.every((l) => l.text.length <= 71), 'ninguna línea pasa del ancho');
  assert.ok(lines.some((l) => l.kind === 'head' && /^PRs \(\d+\)$/.test(l.text)));

  const calls = [];
  const g = { fillRect: (...a) => calls.push(['rect', ...a]), fillText: (...a) => calls.push(['text', ...a]) };
  const canvas = { getContext: () => g };
  toCanvas({ createElement: () => canvas }, d, 'o/r', t, undefined, '—', { bg: '#000', fg: '#fff', dim: '#888', accent: '#0f0' }, true);
  assert.equal(canvas.width, 1200);
  assert.ok(canvas.height > 300);
  assert.equal(g.textAlign, 'right');
  assert.equal(calls.filter((c) => c[0] === 'text').length, lines.length);
});

test('los tags de la semana salen en el resumen, sin repetir los que ya son release', () => {
  const r = repo();
  // 'a' es de hace 40 días (fuera); 'x' de hace 3; 'm' de hace medio día
  r.tags = new Map([['a', ['v0.1']], ['x', ['v1.1.0']], ['m', ['v1.2.0', 'rc|1'], ], ['zz', ['sin-commit']]]);
  const d = compute(r, acts, NOW);
  assert.deepEqual(JSON.parse(JSON.stringify(d.tags.rows.map((t) => t.name))), ['rc|1', 'v1.1.0']);
  assert.equal(d.tags.total, 2);
  const t = { head: 'S', commits: 'C {n}', merged: 'M', releases: 'R', tags: 'Tags', people: 'P', branch: 'B' };
  const out = toMarkdown(d, 'a/b', t);
  assert.match(out, /## Tags \(2\)\n\n- rc\\\|1\n- v1\.1\.0\n/);
  assert.ok(imageLines(d, 'a/b', t).some((l) => l.text === 'Tags (2)'));
});

test('sin tags en la semana, el resumen no trae la sección', () => {
  const d = compute(repo(), acts, NOW);
  assert.equal(d.tags.total, 0);
  assert.doesNotMatch(toMarkdown(d, 'a/b', { head: 'S', commits: 'C {n}', merged: 'M', releases: 'R', tags: 'Tags', people: 'P', branch: 'B' }), /Tags/);
});

test('la imagen de la organización: totales, un bloque por repo, recortada a 8 y pintada en el canvas', () => {
  const many = Array.from({ length: 10 }, (_, i) => ({ repo: `o/r${i}`, data: { commits: new Map([c('a' + i, 1, [], 'x')]), branches: new Map() }, acts: [] }));
  const o = computeOrg(many, NOW);
  const t = { head: 'Semana · {repo}', commits: '{n} commits', merged: 'PRs', releases: 'Releases', people: 'P', branch: 'B' };
  const lines = imageLinesOrg(o, 'o', t);
  assert.equal(lines[0].text, 'Semana · o');
  assert.equal(lines.filter((l) => l.kind === 'head').length, 1 + 8);
  assert.equal(lines.at(-1).text, '… +2');
  assert.ok(lines.every((l) => l.text.length <= 71));
  assert.equal(imageLinesOrg(computeOrg([], NOW), 'o', t, undefined, 'nada').at(-1).text, 'nada');

  const calls = [];
  const g = { fillRect: () => {}, fillText: (...a) => calls.push(a) };
  const canvas = { getContext: () => g };
  toCanvasOrg({ createElement: () => canvas }, o, 'o', t, undefined, '—', { bg: '#000', fg: '#fff', dim: '#888', accent: '#0f0' }, true);
  assert.equal(canvas.width, 1200);
  assert.equal(g.textAlign, 'right');
  assert.equal(calls.length, lines.length);
});

test('pull requests abiertos: cuenta los de la semana, sin repetir un PR reabierto ni contar los viejos', () => {
  const opens = [
    { id: 'o1', kind: 'pr-open', time: ago(2), number: 11, detail: 'Nuevo `x`', url: 'https://example.com/11' },
    { id: 'o2', kind: 'pr-open', time: ago(1), number: 11, detail: 'Nuevo (reabierto)' },
    { id: 'o3', kind: 'pr-open', time: ago(3), number: 12, detail: 'Otro', url: 'javascript:alert(1)' },
    { id: 'o4', kind: 'pr-open', time: ago(10), number: 5, detail: 'Viejo' },
  ];
  const d = compute(repo(), opens, NOW);
  assert.equal(d.opened.total, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(d.opened.rows.map((r) => r.number))), [11, 12]);
  const t = { head: 'S · {repo}', commits: 'C: {n}', merged: 'M', opened: 'Abiertos', releases: 'R', people: 'P', branch: 'B' };
  const out = toMarkdown(d, 'a/b', t);
  assert.match(out, /## Abiertos \(2\)\n\n- \[#11 Nuevo \\`x\\`\]\(https:\/\/example\.com\/11\)\n- #12 Otro\n/);
  assert.doesNotMatch(out, /javascript:|Viejo/);
  assert.ok(imageLines(d, 'a/b', t).some((l) => l.text === 'Abiertos (2)'));
});

test('pull requests abiertos: sin ninguno no hay sección', () => {
  const d = compute(repo(), acts, NOW);
  assert.equal(d.opened.total, 0);
  const t = { head: 'S', commits: 'C {n}', merged: 'M', opened: 'Abiertos', releases: 'R', people: 'P', branch: 'B' };
  assert.doesNotMatch(toMarkdown(d, 'a/b', t), /Abiertos/);
});

test('issues cerrados: cuenta los de la semana, una vez por issue, sin los viejos ni enlaces peligrosos', () => {
  const closes = [
    { id: 'c1', kind: 'issue-close', time: ago(2), number: 21, detail: 'Falla `x`', url: 'https://example.com/21' },
    { id: 'c2', kind: 'issue-close', time: ago(1), number: 21, detail: 'Falla (otra vez)' },
    { id: 'c3', kind: 'issue-close', time: ago(3), number: 22, detail: 'Otro', url: 'javascript:alert(1)' },
    { id: 'c4', kind: 'issue-close', time: ago(10), number: 5, detail: 'Viejo' },
    { id: 'c5', kind: 'issue-open', time: ago(1), number: 23, detail: 'Abierto' },
  ];
  const d = compute(repo(), closes, NOW);
  assert.equal(d.closed.total, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(d.closed.rows.map((r) => r.number))), [21, 22]);
  const t = { head: 'S · {repo}', commits: 'C: {n}', merged: 'M', closed: 'Cerrados', releases: 'R', people: 'P', branch: 'B' };
  const out = toMarkdown(d, 'a/b', t);
  assert.match(out, /## Cerrados \(2\)\n\n- \[#21 Falla \\`x\\`\]\(https:\/\/example\.com\/21\)\n- #22 Otro\n/);
  assert.doesNotMatch(out, /javascript:|Viejo|Abierto/);
  assert.ok(imageLines(d, 'a/b', t).some((l) => l.text === 'Cerrados (2)'));
});

test('issues cerrados: sin ninguno no hay sección', () => {
  const d = compute(repo(), acts, NOW);
  assert.equal(d.closed.total, 0);
  assert.doesNotMatch(toMarkdown(d, 'a/b', { head: 'S', commits: 'C {n}', merged: 'M', closed: 'Cerrados', releases: 'R', people: 'P', branch: 'B' }), /Cerrados/);
});

test('autores nuevos: quienes no tienen commit cargado anterior a la semana', () => {
  const d = compute(repo(), acts, NOW);
  assert.equal(d.newcomers, 1); // beto; ana ya tenía commits de hace 40 días
  const t = { head: 'S', commits: 'C {n}', merged: 'M', releases: 'R', people: 'P', branch: 'B', newcomers: 'Nuevos: {n}' };
  assert.match(toMarkdown(d, 'a/b', t), /- Nuevos: 1\n/);
  assert.ok(imageLines(d, 'a/b', t).some((l) => l.text === 'Nuevos: 1'));
  const sin = compute({ commits: new Map([c('p', 2, [], 'ana'), c('q', 30, [], 'ana')]), branches: new Map() }, [], NOW);
  assert.equal(sin.newcomers, 0);
  assert.doesNotMatch(toMarkdown(sin, 'a/b', t), /Nuevos/);
});

test('ramas nuevas: las creadas en la semana, cada nombre una vez', () => {
  const mk = (id, branch, days) => ({ id, kind: 'branch-create', branch, time: NOW - days * 864e5 });
  const nuevas = [mk('1', 'feat/a', 2), mk('2', 'feat/a', 1), mk('3', 'feat/b', 3), mk('4', 'vieja', 20), { id: '5', kind: 'branch-create', branch: 'x' }];
  const d = compute(repo(), [...acts, ...nuevas], NOW);
  assert.equal(d.newBranches, 2); // feat/a (una vez) y feat/b; «vieja» es de hace 20 días y «x» no tiene hora
  const t = { head: 'S', commits: 'C {n}', merged: 'M', releases: 'R', people: 'P', branch: 'B', newbranches: 'Ramas: {n}' };
  assert.match(toMarkdown(d, 'a/b', t), /- Ramas: 2\n/);
  assert.ok(imageLines(d, 'a/b', t).some((l) => l.text === 'Ramas: 2'));
  const sin = compute(repo(), acts, NOW);
  assert.equal(sin.newBranches, 0);
  assert.doesNotMatch(toMarkdown(sin, 'a/b', t), /Ramas:/);
});

test('estrellas nuevas: las de la semana, cada usuario una vez, en Markdown e imagen (ítem 198)', () => {
  const star = (id, login, days) => ({ id, kind: 'star', time: ago(days), ...(login === undefined ? {} : { actor: { login, name: login } }) });
  const estrellas = [
    star('s1', 'Ana', 2),
    star('s2', 'ana', 1), // la misma cuenta con otras mayúsculas (la quitó y la volvió a poner): una vez
    star('s3', 'beto', 3),
    star('s4', 'carla', 10), // de la semana anterior: no cuenta
    star('s5', 'carla', 1), // y volver a ponerla esta semana tampoco: su primera estrella vista es de antes
    star('s6', undefined, 4), // sin usuario: cuenta sola
    star('s6', undefined, 4), // la misma actividad repetida (el feed y el sondeo): una vez
    star('s7', 'dani', 9), // de la semana anterior
    { id: 's8', kind: 'star', actor: { login: 'eva' } }, // sin hora: no cuenta
    { id: 's9', kind: 'fork', time: ago(1), detail: 'fede/repo' }, // un fork no es una estrella
  ];
  const d = compute(repo(), [...acts, ...estrellas], NOW);
  assert.equal(d.newStars, 3); // ana (una vez), beto y la anónima
  const t = { head: 'S', commits: 'C {n}', merged: 'M', releases: 'R', people: 'P', branch: 'B', newstars: 'Estrellas: {n}' };
  assert.match(toMarkdown(d, 'a/b', t), /- Estrellas: 3\n/);
  assert.ok(imageLines(d, 'a/b', t).some((l) => l.text === 'Estrellas: 3' && l.kind === 'row'));
  // dos semanas fabricadas: corrido el reloj una semana atrás, las de esa semana son carla y dani
  const antes = compute(repo(), [...acts, ...estrellas], NOW - 7 * DAY);
  assert.equal(antes.newStars, 2);
  const sin = compute(repo(), acts, NOW);
  assert.equal(sin.newStars, 0);
  assert.doesNotMatch(toMarkdown(sin, 'a/b', t), /Estrellas:/);
  assert.ok(!imageLines(sin, 'a/b', t).some((l) => /Estrellas:/.test(l.text)));
});

test('forks nuevos: los de la semana, cada fork una vez, en Markdown e imagen (ítem 199)', () => {
  const fork = (id, name, days) => ({ id, kind: 'fork', time: ago(days), ...(name === undefined ? {} : { detail: name }) });
  const forks = [
    fork('f1', 'Ana/repo', 2),
    fork('f2', 'ana/REPO', 1), // el mismo fork con otras mayúsculas (el feed y el sondeo): una vez
    fork('f3', 'beto/repo', 3),
    fork('f4', 'carla/repo', 10), // de la semana anterior: no cuenta
    fork('f5', 'carla/repo', 1), // y verlo otra vez esta semana tampoco: se vio primero antes
    fork('f6', undefined, 4), // sin nombre: cuenta solo
    fork('f6', undefined, 4), // la misma actividad repetida: una vez
    fork('f7', 'dani/repo', 9), // de la semana anterior
    { id: 'f8', kind: 'fork', detail: 'eva/repo' }, // sin hora: no cuenta
    { id: 'f9', kind: 'star', time: ago(1), actor: { login: 'fede' } }, // una estrella no es un fork
  ];
  const d = compute(repo(), [...acts, ...forks], NOW);
  assert.equal(d.newForks, 3); // ana/repo (una vez), beto/repo y el sin nombre
  const t = { head: 'S', commits: 'C {n}', merged: 'M', releases: 'R', people: 'P', branch: 'B', newstars: 'Estrellas: {n}', newforks: 'Forks: {n}' };
  const md = toMarkdown(d, 'a/b', t);
  assert.match(md, /- Estrellas: 1\n- Forks: 3\n/); // debajo de las estrellas nuevas
  assert.ok(imageLines(d, 'a/b', t).some((l) => l.text === 'Forks: 3' && l.kind === 'row'));
  // dos semanas fabricadas: corrido el reloj una semana atrás, los de esa semana son carla/repo y dani/repo
  const antes = compute(repo(), [...acts, ...forks], NOW - 7 * DAY);
  assert.equal(antes.newForks, 2);
  const sin = compute(repo(), acts, NOW);
  assert.equal(sin.newForks, 0);
  assert.doesNotMatch(toMarkdown(sin, 'a/b', t), /Forks:/);
  assert.ok(!imageLines(sin, 'a/b', t).some((l) => /Forks:/.test(l.text)));
});

test('commits por día: siete cifras, del día más viejo al de hoy', () => {
  const d = compute(repo(), acts, NOW);
  assert.deepEqual([...d.perDay], [0, 1, 0, 0, 1, 1, 2]); // el de hace 40 días no cuenta; el de «ahora» cae en el último día
  assert.equal(d.perDay.reduce((n, x) => n + x, 0), d.commits);
  const t = { head: 'S', commits: 'C {n}', merged: 'M', releases: 'R', people: 'P', branch: 'B', perday: 'Por día: {n}' };
  assert.match(toMarkdown(d, 'a/b', t), /- Por día: 0 · 1 · 0 · 0 · 1 · 1 · 2\n/);
  assert.ok(imageLines(d, 'a/b', t).some((l) => l.text === 'Por día: 0 · 1 · 0 · 0 · 1 · 1 · 2'));
  const sin = compute({ commits: new Map([c('q', 30, [], 'ana')]), branches: new Map() }, [], NOW);
  assert.deepEqual([...sin.perDay], [0, 0, 0, 0, 0, 0, 0]);
  assert.doesNotMatch(toMarkdown(sin, 'a/b', t), /Por día/);
});

test('organización: suma las ramas nuevas de cada repo (cada nombre una vez por repo) y las muestra en Markdown e imagen', () => {
  const mk = (id, branch, days) => ({ id, kind: 'branch-create', branch, time: NOW - days * 864e5 });
  const o = computeOrg([
    { repo: 'acme/web', data: repo(), acts: [mk('1', 'feat/a', 2), mk('2', 'feat/a', 1), mk('3', 'feat/b', 3), mk('4', 'vieja', 20)] },
    { repo: 'acme/api', data: repo(), acts: [mk('5', 'feat/a', 2)] },
  ], NOW);
  assert.equal(o.newBranches, 3); // feat/a y feat/b en web, feat/a en api: el mismo nombre en otro repo cuenta aparte
  assert.equal(o.rows.find((r) => r.repo === 'acme/web').d.newBranches, 2);
  const t = { head: 'S {repo}', commits: 'C {n}', merged: 'M', releases: 'R', people: 'P', branch: 'B', newbranches: 'Ramas nuevas: {n}' };
  const md = toMarkdownOrg(o, 'acme', t);
  assert.match(md, /\n- Ramas nuevas: 3\n/);
  assert.match(md, /## acme\/web\n\n- C 5\n- Ramas nuevas: 2\n/);
  assert.ok(imageLinesOrg(o, 'acme', t).some((l) => l.text === 'Ramas nuevas: 3'));
  assert.ok(imageLinesOrg(o, 'acme', t).some((l) => /C 5 · Ramas nuevas: 2/.test(l.text)));
  assert.doesNotMatch(toMarkdownOrg(computeOrg([{ repo: 'a/b', data: repo(), acts: [] }], NOW), 'a', t), /Ramas nuevas/);
});

test('organización: cada repo nombra su rama más activa, en el Markdown y en la imagen', () => {
  const quiet = { commits: new Map([c('q', 1, [], 'ana')]), branches: new Map([['dev', { name: 'dev', sha: 'q' }]]) };
  const o = computeOrg([{ repo: 'acme/web', data: repo(), acts: [] }, { repo: 'acme/api', data: quiet, acts: [] }], NOW);
  const t = { head: 'S · {repo}', commits: 'C: {n}', merged: 'M', releases: 'R', people: 'P', branch: 'Rama' };
  const md = toMarkdownOrg(o, 'acme', t);
  assert.match(md, /## acme\/web\n\n- C: 5\n- Rama: `main` \(5\)\n/);
  assert.match(md, /## acme\/api\n\n- C: 1\n- Rama: `dev` \(1\)\n/);
  const rows = imageLinesOrg(o, 'acme', t).filter((l) => l.kind === 'row').map((l) => l.text);
  assert.ok(rows.includes('C: 5 · Rama: main (5)'), rows.join('|'));
  assert.ok(rows.includes('C: 1 · Rama: dev (1)'));
  const sin = computeOrg([{ repo: 'acme/x', data: { commits: new Map([c('z', 1, [], 'a')]), branches: new Map() }, acts: [] }], NOW);
  assert.doesNotMatch(imageLinesOrg(sin, 'acme', t).map((l) => l.text).join('\n'), /Rama:/);
});

test('quién fusionó: cuenta los PRs de la semana por la cuenta que los fusionó, una vez por PR, en Markdown e imagen', () => {
  const ana = { login: 'ana' };
  const merges = [
    { id: 'm1', kind: 'pr-merge', time: ago(1), number: 1, detail: 'uno', actor: ana },
    { id: 'm1', kind: 'pr-merge', time: ago(1), number: 1, detail: 'uno', actor: ana }, // la misma actividad dos veces
    { id: 'm1b', kind: 'pr-merge', time: ago(1), number: 1, detail: 'uno', actor: ana }, // el mismo PR por el feed y por el sondeo
    { id: 'm2', kind: 'pr-merge', time: ago(2), number: 2, detail: 'dos', actor: { login: 'beto' } },
    { id: 'm3', kind: 'pr-merge', time: ago(3), number: 3, detail: 'tres', actor: ana },
    { id: 'm4', kind: 'pr-merge', time: ago(3), number: 4, detail: 'cuatro', actor: { name: 'Ca*rla' } }, // sin usuario: su nombre
    { id: 'm5', kind: 'pr-merge', time: ago(4), number: 5, detail: 'sin actor' },
    { id: 'm6', kind: 'pr-merge', time: ago(9), number: 6, detail: 'vieja', actor: { login: 'dora' } },
  ];
  const d = compute(repo(), merges, NOW);
  assert.equal(d.mergers.total, 3);
  assert.deepEqual(JSON.parse(JSON.stringify(d.mergers.rows)), [{ name: 'ana', prs: 2 }, { name: 'Ca*rla', prs: 1 }, { name: 'beto', prs: 1 }]);
  const t = { head: 'Semana de {repo}', commits: 'Commits: {n}', merged: 'Fusionados', mergers: 'Quién fusionó', releases: 'Releases', people: 'Personas', branch: 'Rama' };
  const text = toMarkdown(d, 'o/r', t);
  assert.match(text, /\nQuién fusionó: ana \(2\) · Ca\\\*rla \(1\) · beto \(1\)\n/);
  assert.ok(imageLines(d, 'o/r', t).some((l) => l.kind === 'row' && l.text === 'Quién fusionó: ana (2) · Ca*rla (1) · beto (1)'));
  // el sondeo dice quién fusionó en `mergedBy` (su actor puede ser quien abrió el PR); una copia sin cuenta no tapa a la que la trae
  const polled = compute(repo(), [
    { id: 'p7', kind: 'pr-merge', time: ago(1), number: 7, actor: { login: 'autora' }, mergedBy: null },
    { id: 'ev:7', kind: 'pr-merge', time: ago(2), number: 7, actor: { login: 'ana' } },
    { id: 'p8', kind: 'pr-merge', time: ago(1), number: 8, actor: { login: 'autora' }, mergedBy: { login: 'beto' } },
  ], NOW);
  assert.deepEqual(JSON.parse(JSON.stringify(polled.mergers.rows)), [{ name: 'ana', prs: 1 }, { name: 'beto', prs: 1 }]);
  // sin PRs fusionados con actor, la línea no sale
  const quiet = compute(repo(), [{ id: 'z', kind: 'pr-merge', time: ago(1), number: 9 }], NOW);
  assert.equal(quiet.mergers.total, 0);
  assert.doesNotMatch(toMarkdown(quiet, 'o/r', t), /Quién fusionó/);
});

test('organización: suma los PRs abiertos en la semana de cada repo y los muestra en Markdown e imagen', () => {
  const op = (id, number, days, detail = `PR ${number}`) => ({ id, kind: 'pr-open', number, detail, title: `PR #${number}`, time: NOW - days * 864e5 });
  const quiet = { commits: new Map([c('v', 30, [], 'ana')]), branches: new Map([['main', { name: 'main', sha: 'v' }]]) };
  const o = computeOrg([
    // web: el #3 llega dos veces (feed y sondeo) y cuenta una; el #1 es de hace 20 días y no suma
    { repo: 'acme/web', data: repo(), acts: [op('1', 3, 2), op('2', 3, 2), op('3', 4, 1), op('4', 1, 20)] },
    // api: sin commits en la semana, solo un PR abierto: igual sale en el resumen
    { repo: 'acme/api', data: quiet, acts: [op('5', 9, 3)] },
    { repo: 'acme/quieto', data: quiet, acts: [] },
  ], NOW);
  assert.equal(o.opened, 3);
  assert.equal(o.rows.find((r) => r.repo === 'acme/web').d.opened.total, 2);
  assert.deepEqual(o.rows.map((r) => r.repo), ['acme/web', 'acme/api']);
  const t = { head: 'S {repo}', commits: 'C {n}', merged: 'M', opened: 'Abiertos', releases: 'R', people: 'P', branch: 'B' };
  const md = toMarkdownOrg(o, 'acme', t);
  assert.match(md, /\n- M: 0\n- Abiertos: 3\n- R: 0\n/);
  assert.match(md, /## acme\/web\n[^#]*- Abiertos: #4, #3\n/);
  assert.match(md, /## acme\/api\n\n- C 0\n- Abiertos: #9\n/);
  const lines = imageLinesOrg(o, 'acme', t).map((l) => l.text);
  assert.ok(lines.includes('Abiertos: 3'));
  assert.ok(lines.some((l) => /^C 0 · Abiertos: #9$/.test(l)));
  // sin PRs abiertos, ni la línea del total ni la del repo
  const sin = computeOrg([{ repo: 'a/b', data: repo(), acts: [] }], NOW);
  assert.equal(sin.opened, 0);
  assert.doesNotMatch(toMarkdownOrg(sin, 'a', t), /Abiertos/);
  assert.doesNotMatch(imageLinesOrg(sin, 'a', t).map((l) => l.text).join('\n'), /Abiertos/);
  // más de 10 en un repo: la lista dice cuántos faltan
  const many = computeOrg([{ repo: 'a/b', data: repo(), acts: Array.from({ length: 12 }, (_, i) => op(`m${i}`, 100 + i, 1)) }], NOW);
  assert.match(toMarkdownOrg(many, 'a', t), /- Abiertos: (#\d+, ){9}#\d+ … \+2\n/);
});

test('organización: suma los issues cerrados en la semana de cada repo y los muestra en Markdown e imagen', () => {
  const cl = (id, number, days) => ({ id, kind: 'issue-close', number, detail: `Issue ${number}`, time: NOW - days * 864e5 });
  const quiet = { commits: new Map([c('v', 30, [], 'ana')]), branches: new Map([['main', { name: 'main', sha: 'v' }]]) };
  const o = computeOrg([
    // web: el #7 llega dos veces y cuenta una; el #1 es de hace 20 días y no suma
    { repo: 'acme/web', data: repo(), acts: [cl('1', 7, 2), cl('2', 7, 2), cl('3', 8, 1), cl('4', 1, 20)] },
    // api: sin commits, solo un issue cerrado: igual sale
    { repo: 'acme/api', data: quiet, acts: [cl('5', 9, 3)] },
    { repo: 'acme/quieto', data: quiet, acts: [] },
  ], NOW);
  assert.equal(o.closed, 3);
  assert.equal(o.rows.find((r) => r.repo === 'acme/web').d.closed.total, 2);
  assert.deepEqual(o.rows.map((r) => r.repo), ['acme/web', 'acme/api']);
  const t = { head: 'S {repo}', commits: 'C {n}', merged: 'M', closed: 'Cerrados', releases: 'R', people: 'P', branch: 'B' };
  const md = toMarkdownOrg(o, 'acme', t);
  assert.match(md, /\n- M: 0\n- Cerrados: 3\n- R: 0\n/);
  assert.match(md, /## acme\/web\n[^#]*- Cerrados: #8, #7\n/);
  assert.match(md, /## acme\/api\n\n- C 0\n- Cerrados: #9\n/);
  const lines = imageLinesOrg(o, 'acme', t).map((l) => l.text);
  assert.ok(lines.includes('Cerrados: 3'));
  assert.ok(lines.some((l) => /^C 0 · Cerrados: #9$/.test(l)));
  const sin = computeOrg([{ repo: 'a/b', data: repo(), acts: [] }], NOW);
  assert.equal(sin.closed, 0);
  assert.doesNotMatch(toMarkdownOrg(sin, 'a', t), /Cerrados/);
  assert.doesNotMatch(imageLinesOrg(sin, 'a', t).map((l) => l.text).join('\n'), /Cerrados/);
});

test('organización: suma los PRs cerrados sin fusionar de los repos seguidos, sin los fusionados ni los repetidos, en Markdown e imagen', () => {
  const dr = (id, number, days, kind = 'pr-close') => ({ id, kind, number, detail: `PR ${number}`, time: NOW - days * 864e5 });
  const quiet = { commits: new Map([c('v', 30, [], 'ana')]), branches: new Map([['main', { name: 'main', sha: 'v' }]]) };
  const o = computeOrg([
    // web: el #7 llega dos veces y cuenta una; el #9 se cerró y luego se fusionó (no es «sin fusionar»); el #1 es viejo
    { repo: 'acme/web', data: repo(), acts: [dr('1', 7, 2), dr('2', 7, 1), dr('3', 8, 1), dr('4', 1, 20), dr('5', 9, 3), dr('6', 9, 1, 'pr-merge')] },
    { repo: 'acme/api', data: quiet, acts: [dr('7', 4, 3)] },
    { repo: 'acme/quieto', data: quiet, acts: [] },
  ], NOW);
  assert.equal(o.dropped, 3);
  assert.equal(o.rows.find((r) => r.repo === 'acme/web').d.dropped.total, 2);
  const t = { head: 'S {repo}', commits: 'C {n}', merged: 'M', dropped: 'Sin fusionar', releases: 'R', people: 'P', branch: 'B' };
  const md = toMarkdownOrg(o, 'acme', t);
  assert.match(md, /\n- Sin fusionar: 3\n- R: 0\n/);
  assert.match(md, /## acme\/web\n[\s\S]*?- Sin fusionar: #8, #7\n/);
  assert.match(md, /## acme\/api\n\n- C 0\n- Sin fusionar: #4\n/);
  const lines = imageLinesOrg(o, 'acme', t).map((l) => l.text);
  assert.ok(lines.includes('Sin fusionar: 3'));
  const sin = computeOrg([{ repo: 'a/b', data: repo(), acts: [] }], NOW);
  assert.equal(sin.dropped, 0);
  assert.doesNotMatch(toMarkdownOrg(sin, 'a', t), /Sin fusionar/);
  const one = compute(repo(), [dr('1', 7, 2)], NOW);
  assert.match(toMarkdown(one, 'a/b', t), /## Sin fusionar \(1\)\n\n- #7 PR 7\n/);
});

test('organización: suma los autores nuevos de los repos seguidos, cada persona una vez, en Markdown e imagen', () => {
  // web: ana firma antes de la semana; beto y caro son nuevos en web
  const web = { commits: new Map([c('a', 40, [], 'ana'), c('b', 2, ['a'], 'beto'), c('k', 1, ['b'], 'caro')]), branches: new Map([['main', { name: 'main', sha: 'k' }]]) };
  // api: beto ya firmaba antes de la semana (no es nuevo en la organización); dani y caro son nuevos en api
  const api = { commits: new Map([c('p', 30, [], 'beto'), c('q', 3, ['p'], 'dani'), c('r', 1, ['q'], 'caro')]), branches: new Map([['main', { name: 'main', sha: 'r' }]]) };
  const o = computeOrg([{ repo: 'acme/web', data: web, acts: [] }, { repo: 'acme/api', data: api, acts: [] }], NOW);
  assert.equal(o.newcomers, 2); // caro (nueva en los dos, cuenta una vez) y dani; beto ya firmaba en api
  assert.equal(o.rows.find((r) => r.repo === 'acme/web').d.newcomers, 2);
  assert.equal(o.rows.find((r) => r.repo === 'acme/api').d.newcomers, 2);
  const t = { head: 'S {repo}', commits: 'C {n}', newcomers: 'Autores nuevos: {n}', merged: 'M', releases: 'R', people: 'P', branch: 'B' };
  const md = toMarkdownOrg(o, 'acme', t);
  assert.match(md, /\n- C 4\n- Autores nuevos: 2\n- M: 0\n/);
  assert.match(md, /## acme\/web\n\n- C 2\n- Autores nuevos: 2\n/);
  const lines = imageLinesOrg(o, 'acme', t).map((l) => l.text);
  assert.ok(lines.includes('Autores nuevos: 2'), lines.join('|'));
  assert.ok(lines.some((l) => /^C 2 · Autores nuevos: 2 · /.test(l)), lines.join('|'));
  // sin autores nuevos (todos firmaban antes), ni la línea del total ni la del repo
  const sin = computeOrg([{ repo: 'a/b', data: { commits: new Map([c('v', 30, [], 'ana'), c('w', 1, ['v'], 'ana')]), branches: new Map() }, acts: [] }], NOW);
  assert.equal(sin.newcomers, 0);
  assert.doesNotMatch(toMarkdownOrg(sin, 'a', t), /Autores nuevos/);
  assert.doesNotMatch(imageLinesOrg(sin, 'a', t).map((l) => l.text).join('\n'), /Autores nuevos/);
});

test('organización: suma quién fusionó entre los repos seguidos (la misma cuenta una vez, hasta 5) en Markdown e imagen', () => {
  const mg = (id, number, days, who) => ({ id, kind: 'pr-merge', number, detail: `PR ${number}`, time: NOW - days * 864e5, actor: { login: who } });
  const o = computeOrg([
    { repo: 'acme/web', data: repo(), acts: [mg('1', 1, 1, 'ana'), mg('2', 2, 1, 'ana'), mg('3', 3, 2, 'beto'), mg('4', 4, 20, 'vieja')] },
    { repo: 'acme/api', data: repo(), acts: [mg('5', 1, 1, 'ana'), mg('6', 2, 2, 'caro'), mg('7', 3, 2, 'd1'), mg('8', 4, 2, 'd2'), mg('9', 5, 2, 'd3'), mg('10', 6, 2, 'd4')] },
  ], NOW);
  assert.equal(o.mergers.total, 7); // ana (en los dos repos, una cuenta), beto, caro, d1..d4
  assert.deepEqual(JSON.parse(JSON.stringify(o.mergers.rows[0])), { name: 'ana', prs: 3 });
  assert.equal(o.mergers.rows.length, 5);
  const t = { head: 'S {repo}', commits: 'C {n}', merged: 'M', mergers: 'Quién fusionó', releases: 'R', people: 'P', branch: 'B' };
  assert.match(toMarkdownOrg(o, 'acme', t), /\n- M: 9\n- Quién fusionó: ana \(3\), beto \(1\), caro \(1\), d1 \(1\), d2 \(1\)\n/);
  assert.ok(imageLinesOrg(o, 'acme', t).some((l) => l.text === 'Quién fusionó: ana (3) · beto (1) · caro (1) · d1 (1) · d2 (1)'));
  // sin cuentas, la línea no sale
  const sin = computeOrg([{ repo: 'a/b', data: repo(), acts: [{ id: 'z', kind: 'pr-merge', number: 9, time: NOW - 864e5 }] }], NOW);
  assert.equal(sin.mergers.total, 0);
  assert.doesNotMatch(toMarkdownOrg(sin, 'a', t), /Quién fusionó/);
  assert.doesNotMatch(imageLinesOrg(sin, 'a', t).map((l) => l.text).join('\n'), /Quién fusionó/);
});

test('organización: suma quién abrió más PRs entre los repos seguidos (la misma cuenta una vez, el mismo número en dos repos son dos PRs, hasta 5) en Markdown e imagen', () => {
  const op = (id, number, days, who) => ({ id, kind: 'pr-open', number, detail: `PR ${number}`, time: NOW - days * 864e5, ...(who ? { actor: { login: who } } : {}) });
  const o = computeOrg([
    // en web: beto reabrió el #1 de ana (cuenta para ana), y uno de hace 20 días no entra
    { repo: 'acme/web', data: repo(), acts: [op('1b', 1, 0.5, 'beto'), op('1', 1, 1, 'ana'), op('2', 2, 1, 'ana'), op('3', 3, 2, 'beto'), op('4', 4, 20, 'vieja')] },
    // en api: el #1 es otro PR (otro repo), y uno sin autor no cuenta
    { repo: 'acme/api', data: repo(), acts: [op('5', 1, 1, 'ana'), op('6', 2, 2, 'caro'), op('7', 3, 2, 'd1'), op('8', 4, 2, 'd2'), op('9', 5, 2, 'd3'), op('10', 6, 2, 'd4'), op('11', 7, 2)] },
  ], NOW);
  assert.equal(o.opened, 10);
  assert.equal(o.openers.total, 7); // ana (en los dos repos, una cuenta), beto, caro, d1..d4
  assert.deepEqual(JSON.parse(JSON.stringify(o.openers.rows)), [{ name: 'ana', prs: 3 }, { name: 'beto', prs: 1 }, { name: 'caro', prs: 1 }, { name: 'd1', prs: 1 }, { name: 'd2', prs: 1 }]);
  const t = { head: 'S {repo}', commits: 'C {n}', merged: 'M', opened: 'Abiertos', openers: 'Quién abrió más', releases: 'R', people: 'P', branch: 'B' };
  assert.match(toMarkdownOrg(o, 'acme', t), /\n- Abiertos: 10\n- Quién abrió más: ana \(3\), beto \(1\), caro \(1\), d1 \(1\), d2 \(1\)\n/);
  assert.ok(imageLinesOrg(o, 'acme', t).some((l) => l.kind === 'row' && l.text === 'Quién abrió más: ana (3) · beto (1) · caro (1) · d1 (1) · d2 (1)'));
  // los nombres van escapados en el Markdown
  const raro = computeOrg([{ repo: 'a/b', data: repo(), acts: [{ id: 'r', kind: 'pr-open', number: 1, time: NOW - 864e5, actor: { name: 'Ca*rla' } }] }], NOW);
  assert.match(toMarkdownOrg(raro, 'a', t), /\n- Quién abrió más: Ca\\\*rla \(1\)\n/);
  // sin cuentas (o sin la etiqueta), la línea no sale
  const sin = computeOrg([{ repo: 'a/b', data: repo(), acts: [op('z', 9, 1)] }], NOW);
  assert.equal(sin.opened, 1);
  assert.equal(sin.openers.total, 0);
  assert.doesNotMatch(toMarkdownOrg(sin, 'a', t), /Quién abrió más/);
  assert.doesNotMatch(imageLinesOrg(sin, 'a', t).map((l) => l.text).join('\n'), /Quién abrió más/);
  assert.doesNotMatch(toMarkdownOrg(o, 'acme', { ...t, openers: '' }), /Quién abrió más/);
});

test('quién abrió más PRs: cuenta los PRs abiertos de la semana por su autor, una vez por PR, sin la semana anterior, en Markdown e imagen', () => {
  const ana = { login: 'ana' };
  const opens = [
    // esta semana
    // como llega del feed, del más nuevo al más viejo: beto reabrió el #1 que ana había abierto antes
    { id: 'o1b', kind: 'pr-open', time: ago(0.5), number: 1, detail: 'uno', actor: { login: 'beto' } }, // el mismo PR reabierto por otra cuenta: cuenta para quien lo abrió
    { id: 'o1', kind: 'pr-open', time: ago(1), number: 1, detail: 'uno', actor: ana },
    { id: 'o1', kind: 'pr-open', time: ago(1), number: 1, detail: 'uno', actor: ana }, // la misma actividad dos veces
    { id: 'o2', kind: 'pr-open', time: ago(2), number: 2, detail: 'dos', actor: { login: 'beto' } },
    { id: 'o3', kind: 'pr-open', time: ago(3), number: 3, detail: 'tres', actor: ana },
    { id: 'o4', kind: 'pr-open', time: ago(3), number: 4, detail: 'cuatro', actor: { name: 'Ca*rla' } }, // sin usuario: su nombre
    { id: 'o5', kind: 'pr-open', time: ago(4), number: 5, detail: 'sin actor' },
    { id: 'o7', kind: 'pr-open', time: ago(5), number: 7, detail: 'siete', actor: ana },
    // la semana anterior: no cuenta
    { id: 'o6', kind: 'pr-open', time: ago(9), number: 6, detail: 'vieja', actor: { login: 'dora' } },
    { id: 'o8', kind: 'pr-open', time: ago(10), number: 8, detail: 'vieja', actor: { login: 'beto' } },
    { id: 'o9', kind: 'pr-open', time: ago(12), number: 9, detail: 'vieja', actor: { login: 'beto' } },
  ];
  const d = compute(repo(), opens, NOW);
  assert.equal(d.openers.total, 3);
  assert.deepEqual(JSON.parse(JSON.stringify(d.openers.rows)), [{ name: 'ana', prs: 3 }, { name: 'Ca*rla', prs: 1 }, { name: 'beto', prs: 1 }]);
  const t = { head: 'Semana de {repo}', commits: 'Commits: {n}', merged: 'Fusionados', opened: 'Abiertos', openers: 'Quién abrió más', releases: 'Releases', people: 'Personas', branch: 'Rama' };
  const text = toMarkdown(d, 'o/r', t);
  assert.match(text, /\nQuién abrió más: ana \(3\) · Ca\\\*rla \(1\) · beto \(1\)\n/);
  // va debajo de la lista de PRs abiertos
  assert.ok(text.indexOf('## Abiertos') < text.indexOf('Quién abrió más'));
  assert.ok(imageLines(d, 'o/r', t).some((l) => l.kind === 'row' && l.text === 'Quién abrió más: ana (3) · Ca*rla (1) · beto (1)'));
  // sin PRs abiertos con autor, la línea no sale
  const quiet = compute(repo(), [{ id: 'z', kind: 'pr-open', time: ago(1), number: 9 }], NOW);
  assert.equal(quiet.openers.total, 0);
  assert.doesNotMatch(toMarkdown(quiet, 'o/r', t), /Quién abrió más/);
  assert.ok(!imageLines(quiet, 'o/r', t).some((l) => /Quién abrió más/.test(l.text)));
});

test('quién cerró más issues: cuenta los issues cerrados de la semana por quien los cerró, una vez por issue, sin la semana anterior, en Markdown e imagen', () => {
  const ana = { login: 'ana' };
  const closes = [
    // como llega del feed, del más nuevo al más viejo: el #1 lo cerró ana, beto lo reabrió y ana lo cerró otra vez
    { id: 'k1b', kind: 'issue-close', time: ago(0.5), number: 1, detail: 'uno', actor: ana },
    { id: 'k1', kind: 'issue-close', time: ago(1), number: 1, detail: 'uno', actor: { login: 'beto' } }, // el mismo issue: cuenta una vez, para quien lo cerró al final
    { id: 'k1b', kind: 'issue-close', time: ago(0.5), number: 1, detail: 'uno', actor: ana }, // la misma actividad dos veces
    { id: 'k2', kind: 'issue-close', time: ago(2), number: 2, detail: 'dos', actor: { login: 'beto' } },
    { id: 'k3', kind: 'issue-close', time: ago(3), number: 3, detail: 'tres', actor: ana },
    { id: 'k4', kind: 'issue-close', time: ago(3), number: 4, detail: 'cuatro', actor: { name: 'Ca*rla' } }, // sin usuario: su nombre
    { id: 'k5', kind: 'issue-close', time: ago(4), number: 5, detail: 'sin actor' }, // sin autor no suma
    { id: 'k7', kind: 'issue-close', time: ago(5), number: 7, detail: 'siete', actor: ana },
    { id: 'k9', kind: 'issue-open', time: ago(1), number: 9, detail: 'abierto', actor: { login: 'dora' } }, // abrir no es cerrar
    { id: 'p1', kind: 'pr-close', time: ago(1), number: 10, detail: 'un PR', actor: { login: 'dora' } }, // un PR cerrado no es un issue
    // la semana anterior: no cuenta
    { id: 'k6', kind: 'issue-close', time: ago(9), number: 6, detail: 'vieja', actor: { login: 'dora' } },
    { id: 'k8', kind: 'issue-close', time: ago(10), number: 8, detail: 'vieja', actor: { login: 'beto' } },
    { id: 'k10', kind: 'issue-close', time: ago(12), number: 11, detail: 'vieja', actor: { login: 'beto' } },
  ];
  const d = compute(repo(), closes, NOW);
  assert.equal(d.closed.total, 6);
  assert.equal(d.closers.total, 3);
  assert.deepEqual(JSON.parse(JSON.stringify(d.closers.rows)), [{ name: 'ana', issues: 3 }, { name: 'Ca*rla', issues: 1 }, { name: 'beto', issues: 1 }]);
  const t = { head: 'Semana de {repo}', commits: 'Commits: {n}', merged: 'Fusionados', closed: 'Cerrados', closers: 'Quién cerró más', releases: 'Releases', people: 'Personas', branch: 'Rama' };
  const text = toMarkdown(d, 'o/r', t);
  assert.match(text, /\nQuién cerró más: ana \(3\) · Ca\\\*rla \(1\) · beto \(1\)\n/);
  // va debajo de la lista de issues cerrados
  assert.ok(text.indexOf('## Cerrados') < text.indexOf('Quién cerró más'));
  assert.ok(text.indexOf('Quién cerró más') < text.indexOf('## Releases'));
  assert.ok(imageLines(d, 'o/r', t).some((l) => l.kind === 'row' && l.text === 'Quién cerró más: ana (3) · Ca*rla (1) · beto (1)'));
  // sin la etiqueta, la línea no sale
  assert.doesNotMatch(toMarkdown(d, 'o/r', { ...t, closers: '' }), /Quién cerró más/);
  // sin issues cerrados con autor, la línea no sale
  const quiet = compute(repo(), [{ id: 'z', kind: 'issue-close', time: ago(1), number: 9 }], NOW);
  assert.equal(quiet.closers.total, 0);
  assert.doesNotMatch(toMarkdown(quiet, 'o/r', t), /Quién cerró más/);
  assert.ok(!imageLines(quiet, 'o/r', t).some((l) => /Quién cerró más/.test(l.text)));
});

/* ---------- borrador de notas de la versión (releaseNotes, toMarkdownNotes) ---------- */

const { releaseNotes, toMarkdownNotes } = ctx.window.GB.digest;

test('la versión que sigue (ítem 319): según los tipos de los commits desde el último tag', () => {
  const { unreleased } = ctx.window.GB.digest;
  const next = (tag, ...messages) => {
    const commits = new Map([['t', { sha: 't', date: 1, parents: [], message: 'feat: lo publicado' }]]);
    messages.forEach((m, i) => commits.set(`c${i}`, { sha: `c${i}`, date: i + 2, parents: [i ? `c${i - 1}` : 't', ...(String(m).startsWith('Merge') ? ['t'] : [])], ...(typeof m === 'string' ? { message: m } : m) }));
    const data = { repo: { defaultBranch: 'main' }, branches: new Map([['main', { sha: messages.length ? `c${messages.length - 1}` : 't' }]]), commits, tags: new Map([['t', [tag]], ['en-otra-rama', ['v3.1.0']]]) };
    return JSON.parse(JSON.stringify(unreleased(data).next));
  };
  assert.deepEqual(next('v1.4.2', 'fix: uno', 'docs: dos', 'fix(ui): tres'), { tag: 'v1.4.3', breaking: 0, feat: 0, fix: 2 });
  assert.equal(next('1.4.2', 'fix: uno', 'feat: dos').tag, '1.5.0', 'sin la v, sigue sin ella');
  assert.deepEqual(next('v1.9.2', 'feat!: uno', 'fix: dos'), { tag: 'v2.0.0', breaking: 1, feat: 0, fix: 1 });
  assert.equal(next('v1.9.2', 'chore: x\n\nCuerpo\n\nBREAKING CHANGE: cambia la API').tag, 'v2.0.0', 'el pie rompe con cualquier tipo');
  assert.equal(next('v1.9.2', { message: 'fix: uno', breaking: true }).tag, 'v2.0.0', 'con token el pie llega aparte: el mensaje es solo el título');
  assert.deepEqual(next('v1.0.0', 'feat: uno\r\n\r\nCuerpo', ' fix: dos'), { tag: 'v1.1.0', breaking: 0, feat: 1, fix: 1 }, 'con saltos de Windows o un espacio delante');
  assert.equal(next('v0.3.1', 'feat!: uno').tag, 'v0.4.0', 'antes de 1.0.0 no se salta a 1.0.0');
  assert.equal(next('v1.0.0', 'Merge pull request #1 from o/x', 'Merge branch main', 'fix: uno').tag, 'v1.0.1', 'los merges no cuentan en contra');
  for (const [porque, ...caso] of [
    ['ninguno pide versión', 'v1.0.0', 'docs: x', 'chore: y'],
    ['la mitad no sigue la convención', 'v1.0.0', 'feat: x', 'Arreglo suelto'],
    ['no son tres números', 'v1.4', 'feat: x'],
    ['una versión de prueba', 'v1.4.0-rc.1', 'feat: x'],
    ['el tag de un paquete', 'app@1.4.0', 'feat: x'],
    ['nada desde el tag', 'v1.4.0'],
    ['una fecha', 'v2026.01.05', 'fix: x'],
    ['ya publicada en otra rama', 'v3.0.4', 'feat: x'],
    ['ya publicada, sin la v', '3.0.4', 'feat: x'],
  ]) assert.equal(next(...caso), null, porque);
});

test('en qué versión salió un commit (ítem 324): el primer tag que lo incluye, que todavía no salió, o nada si no se puede saber', () => {
  const { releasedIn } = ctx.window.GB.digest;
  const c = (sha, date, ...parents) => [sha, { sha, date, parents, message: sha }];
  // 0 ← t1 (v1) ← a ← t2 (v2) ← n; la rama r sale de 0 y entra en t2
  const data = { commits: new Map([c('0', 1), c('t1', 2, '0'), c('a', 4, 't1'), c('r', 3, '0'), c('t2', 5, 'a', 'r'), c('n', 6, 't2')]), tags: new Map([['t1', ['v1.0']], ['t2', ['v2.0-rc.1', 'v2.0', 'latest']], ['vacio', []]]) };
  const de = (sha) => JSON.parse(JSON.stringify(releasedIn(data, sha)));
  assert.deepEqual(['0', 'a', 'r', 'n'].map((s) => de(s)?.tag), ['v1.0', 'v2.0', 'v2.0', null]);
  assert.equal(de('no-esta'), null);
  data.tagsMore = true; // hay tags sin pedir: v1.0 es el más viejo que se ve y quizá hubo uno antes; v2.0 no lo es
  assert.deepEqual([de('0'), de('a'), de('n')], [null, { tag: 'v2.0' }, null]);
  data.tagsMore = false;
  data.tags.set('sin-cargar', ['v0.9']);
  assert.equal(de('0'), null, 'un tag de un commit sin cargar vale lo mismo');
  data.tags.delete('sin-cargar');
  data.commits.get('t1').parents = ['no-cargado', '0'];
  assert.deepEqual([de('a'), de('r')], [{ tag: 'v2.0' }, { tag: 'v2.0' }], 'el hueco de v1.0 es más viejo que los dos');
  data.commits.get('t1').date = 3.5;
  assert.equal(de('r'), null, 'y aquí es más nuevo que «r»: quizá ya estaba en v1.0');
  data.commits.get('t1').date = 2;
  data.commits.get('t1').parents = ['0'];
  data.commits.get('t2').parents = ['a', 'no-cargado'];
  assert.equal(de('r'), null, 'a la historia de v2.0 le falta un tramo más nuevo que «r»');
  assert.deepEqual(de('n'), { tag: null }, 'pero «n» es más nuevo que ese hueco');
  data.commits.get('t2').parents = ['a', 'r'];
  data.tags = new Map([['t2', ['4.2.0', 'latest']], ['a', ['nightly']]]);
  assert.deepEqual(de('a'), { tag: '4.2.0' }, 'un tag que se mueve no es una versión');
  data.tags = new Map([['t2', ['estable']]]);
  assert.deepEqual(de('a'), { tag: 'estable' }, 'si ninguno lleva número, sí');
  data.tags = new Map();
  assert.equal(de('a'), null, 'sin tags no se dice nada');
});

test('unreleased (ítem 284): los commits de la rama por defecto desde su último tag, los de un merge incluidos, y si falta historia lo dice', () => {
  const { unreleased } = ctx.window.GB.digest;
  const day = 86400000;
  const c = (sha, d, ...parents) => [sha, { sha, date: d * day, parents, message: sha }];
  // t (v1) ← a ← m; la rama r sale de antes del tag y entra con m
  const commits = new Map([c('0', 1), c('t', 5, '0'), c('a', 6, 't'), c('r', 3, '0'), c('m', 7, 'a', 'r'), c('x', 9, 't')]);
  const data = { repo: { defaultBranch: 'main' }, branches: new Map([['main', { sha: 'm' }], ['x', { sha: 'x' }]]), commits, tags: new Map([['0', ['v0']], ['t', ['v1-rc', 'v1']], ['x', ['v9']]]) };
  const at = () => JSON.parse(JSON.stringify(unreleased(data)));
  assert.deepEqual(at(), { branch: 'main', tag: { name: 'v1', sha: 't', time: 5 * day }, commits: 3, next: null, oldest: 3 * day, partial: false }, 'el tag de otra rama no cuenta');
  commits.get('t').parents = ['no-cargado'];
  assert.deepEqual([at().commits, at().partial], [4, true], 'la historia del tag está cortada: «0» y «r», más viejos, quizá ya se publicaron');
  commits.get('t').parents = ['0'];
  commits.get('r').parents = ['no-cargado'];
  assert.equal(at().partial, true);
  data.branches.get('main').sha = 't';
  assert.deepEqual([at().commits, at().oldest, at().partial], [0, null, false], 'recién publicado');
  const latest = (...names) => ((data.tags = new Map([['t', names]])), releaseNotes(data).tag.name);
  assert.equal(latest('v1.4', 'v1.4-rc.2', 'v1.4-rc.10'), 'v1.4', 'en las notas también: la versión publicada va después de sus pruebas');
  assert.equal(latest('app2-v1.4-rc', 'app2-v1.4'), 'app2-v1.4');
  assert.equal(latest('v1.9', 'v1.10-beta'), 'v1.10-beta');
  assert.equal(latest('2026-12-01', '2026-12-02'), '2026-12-02');
  data.tags = new Map();
  assert.equal(unreleased(data), null, 'sin tags no hay desde dónde contar');
  // para comparar repos: con tags fuera de la historia cargada, al menos todo lo cargado; sin tags, nada
  const { pending } = ctx.window.GB.digest;
  assert.equal(pending(data), null);
  const all = data.commits.size;
  data.tags = new Map([['0'.repeat(40), ['v0.9']]]);
  assert.equal(unreleased(data), null);
  const far = pending(data);
  assert.ok(far.partial && far.tag === null && far.branch === 'main' && far.commits > 0 && far.commits <= all);
});
const NOTES_T = { head: 'Notas de {repo}', since: 'Desde {tag} ({date}) en {branch}', noTag: 'Sin tags en {branch}', prs: 'PRs fusionados', people: 'Quienes contribuyeron' };

/** Un repo con un tag v1.0 en la rama por defecto y, después, dos PRs (uno con commit de merge y uno aplastado),
    uno fusionado en otra rama, otro de antes del tag y un tag más nuevo que no está en la rama por defecto. */
function tagged() {
  const cm = (sha, d, parents, login, message) => [sha, { sha, date: ago(d), parents, message, author: { login, name: login } }];
  return {
    repo: { defaultBranch: 'main' },
    commits: new Map([
      cm('a', 30, [], 'ana', 'init'),
      cm('h1', 25, ['a'], 'beto', 'arregla algo viejo'),
      cm('m1', 24, ['a', 'h1'], 'ana', 'Merge pull request #3 from acme/viejo'), // antes del tag: no entra
      cm('t', 20, ['m1'], 'ana', 'versión 1.0'), // v1.0
      cm('f1', 10, ['t'], 'carla', 'feat: login'),
      cm('f2', 9, ['f1'], 'dani', 'feat: login, pruebas'),
      cm('m2', 8, ['t', 'f2'], 'ana', 'Merge pull request #12 from acme/login\n\nInicio de sesión con GitHub'),
      cm('s', 5, ['m2'], 'eva', 'Arregla el tema oscuro (#15)'),
      cm('d1', 4, ['t'], 'fede', 'Merge pull request #20 from acme/otra'), // en develop, no en main
      cm('x', 3, ['d1'], 'fede', 'algo de develop'),
    ]),
    branches: new Map([
      ['main', { name: 'main', sha: 's' }],
      ['develop', { name: 'develop', sha: 'x' }],
    ]),
    tags: new Map([
      ['t', ['v1.0']],
      ['x', ['v2.0-beta']], // más nuevo, pero fuera de la rama por defecto
    ]),
  };
}

test('notas de la versión: los PRs fusionados en la rama por defecto desde su último tag, cada uno una vez y con su autor', () => {
  const acts = [
    // el mismo #12 llega también por la actividad, con su URL: no se repite y suma la URL
    { id: 'p12', kind: 'pr-merge', time: ago(8), number: 12, detail: 'Inicio de sesión con GitHub', url: 'https://github.com/acme/app/pull/12', branch: 'main', sha: 'm2', actor: { login: 'ana' } },
    // #3 se fusionó antes del tag: su commit está detrás de v1.0
    { id: 'p3', kind: 'pr-merge', time: ago(24), number: 3, detail: 'viejo', branch: 'main', sha: 'm1', actor: { login: 'ana' } },
    // #20 se fusionó en develop: no es de esta versión
    { id: 'p20', kind: 'pr-merge', time: ago(4), number: 20, detail: 'otra', branch: 'develop', actor: { login: 'fede' } },
    // #18 se fusionó en main después del tag y su commit no está cargado: entra por la fecha, con su autor
    { id: 'p18', kind: 'pr-merge', time: ago(2), number: 18, detail: 'Traducciones', branch: 'main', actor: { login: 'ana' }, author: { login: 'gabi', name: 'gabi' } },
    // #9: fusionado en main antes de la fecha del tag y sin commit cargado: no entra
    { id: 'p9', kind: 'pr-merge', time: ago(21), number: 9, detail: 'antes', branch: 'main', actor: { login: 'ana' } },
    { id: 'o18', kind: 'pr-open', time: ago(6), number: 18, actor: { login: 'otra' } },
  ];
  const n = releaseNotes(tagged(), acts);
  assert.equal(n.branch, 'main');
  assert.deepEqual({ ...n.tag }, { name: 'v1.0', sha: 't', time: ago(20) });
  assert.deepEqual([...n.prs.rows].map((r) => r.number), [18, 15, 12], 'del más nuevo al más viejo, sin #3, #9 ni #20');
  assert.equal(n.prs.total, 3);
  const by = Object.fromEntries(n.prs.rows.map((r) => [r.number, r]));
  assert.equal(by[12].title, 'Inicio de sesión con GitHub');
  assert.equal(by[12].author, 'dani', 'el autor de un merge es quien firmó la punta del PR, no quien lo fusionó');
  assert.equal(by[12].url, 'https://github.com/acme/app/pull/12');
  assert.equal(by[15].title, 'Arregla el tema oscuro');
  assert.equal(by[15].author, 'eva');
  assert.equal(by[18].author, 'gabi', 'el autor que trae la actividad manda sobre quien lo abrió');
  // quienes contribuyeron: los autores de los commits de la versión y de sus PRs, sin los de antes del tag ni los de develop
  assert.deepEqual([...n.people.rows].map((r) => r.name), ['ana', 'carla', 'dani', 'eva', 'gabi']);
  assert.equal(n.people.rows.find((r) => r.name === 'gabi').commits, 0);
});

test('notas de la versión: sin autor en la actividad sirve quien abrió el PR; sin tags, todo lo cargado; sin rama por defecto, nada', () => {
  const data = tagged();
  const acts = [
    { id: 'p18', kind: 'pr-merge', time: ago(2), number: 18, detail: 'Traducciones', branch: 'main', actor: { login: 'ana' } },
    { id: 'o18b', kind: 'pr-open', time: ago(3), number: 18, actor: { login: 'reabre' } },
    { id: 'o18', kind: 'pr-open', time: ago(6), number: 18, actor: { login: 'gabi' } },
  ];
  assert.equal(releaseNotes(data, acts).prs.rows[0].author, 'gabi', 'quien lo abrió primero');

  data.tags = new Map();
  const all = releaseNotes(data, []);
  assert.equal(all.tag, null);
  assert.deepEqual([...all.prs.rows].map((r) => r.number), [15, 12, 3]);

  // dos tags en la rama: manda el del commit más nuevo; en el mismo commit, la versión más alta
  data.tags = new Map([['t', ['v1.0']], ['m1', ['v0.9']], ['m2', ['v1.1', 'v1.10', 'v1.9']]]);
  const last = releaseNotes(data, []);
  assert.equal(last.tag.name, 'v1.10');
  assert.deepEqual([...last.prs.rows].map((r) => r.number), [15]);

  assert.equal(releaseNotes({ ...tagged(), repo: { defaultBranch: 'nada' } }, []), null);
  assert.equal(releaseNotes({ ...tagged(), repo: {} }, []), null);
});

test('notas de la versión en Markdown: encabezado, desde qué tag, cada PR con número, título, autor y enlace, y quienes contribuyeron', () => {
  const acts = [{ id: 'p12', kind: 'pr-merge', time: ago(8), number: 12, detail: 'Inicio de *sesión* [GitHub]', url: 'https://github.com/acme/app/pull/12', branch: 'main', sha: 'm2' }];
  const md = toMarkdownNotes(releaseNotes(tagged(), acts), 'acme/app', NOTES_T, (ms) => new Date(ms).toISOString().slice(0, 10), '—');
  const lines = md.split('\n');
  assert.equal(lines[0], '# Notas de acme/app');
  assert.ok(md.includes('Desde v1.0 (2026-09-24) en `main`'), md);
  assert.ok(md.includes('## PRs fusionados (2)'), md);
  assert.ok(md.includes('- [#12 Inicio de \\*sesión\\* \\[GitHub\\]](https://github.com/acme/app/pull/12) (@dani)'), md);
  assert.ok(md.includes('- #15 Arregla el tema oscuro (@eva)'), md);
  assert.ok(md.indexOf('#15') < md.indexOf('#12'));
  assert.ok(md.includes('## Quienes contribuyeron (4)'), md);
  assert.ok(md.includes('- @ana (1)') && md.includes('- @carla (1)'), md);

  const empty = tagged();
  empty.branches.get('main').sha = 't';
  const none = toMarkdownNotes(releaseNotes(empty, []), 'acme/app', NOTES_T, (ms) => new Date(ms).toISOString().slice(0, 10), '—');
  assert.ok(none.includes('## PRs fusionados (0)\n\n—'), none);
  const noTag = toMarkdownNotes(releaseNotes({ ...tagged(), tags: undefined }, []), 'acme/app', NOTES_T, undefined, '—');
  assert.ok(noTag.includes('Sin tags en `main`'), noTag);
  // un nombre sin cuenta va sin @, y un nombre de rama con ` no rompe el código
  const odd = tagged();
  odd.repo.defaultBranch = 'ma`in';
  odd.branches.set('ma`in', odd.branches.get('main'));
  odd.commits.get('s').author = { name: 'Eva Pérez', login: null };
  const oddMd = toMarkdownNotes(releaseNotes(odd, []), 'acme/app', NOTES_T, undefined, '—');
  assert.ok(oddMd.includes("`ma'in`") && oddMd.includes('(Eva Pérez)') && oddMd.includes('- Eva Pérez (1)'), oddMd);
});

test('notas de la versión: quien firma commits sin su cuenta sale una sola vez, con su cuenta', () => {
  const data = tagged();
  data.commits.get('s').author = { name: 'Bob Smith', login: 'bob' };
  data.commits.get('f1').author = { name: 'bob smith ', login: null };
  const gente = () => [...releaseNotes(data, []).people.rows].map((p) => `${p.at ? '@' : ''}${p.name} ${p.commits}`);
  assert.deepEqual([...gente()], ['@bob 2', '@ana 1', '@dani 1']);
  data.commits.get('f2').author = { name: 'Bob Smith', login: null };
  assert.equal(releaseNotes(data, []).prs.rows.find((r) => r.number === 12).author, 'bob', 'también como autor de su PR');
  // dos cuentas con el mismo nombre: no se adivina cuál es
  data.commits.get('d1').author = { name: 'Bob Smith', login: 'otro-bob' };
  assert.ok(gente().includes('bob smith  1'));
});

test('notas de la versión: un PR que ya está en el tag no vuelve por la actividad; solo cuentan los mensajes del primer padre; lo cortado se dice', () => {
  const data = tagged();
  // el sondeo vio el merge del #3 después de etiquetar (sin su commit en la actividad): su commit está detrás del tag
  const late = [{ id: 'p3', kind: 'pr-merge', time: ago(1), number: 3, detail: 'viejo', branch: 'main' }];
  assert.deepEqual([...releaseNotes(data, late).prs.rows].map((r) => r.number), [15, 12]);
  // un commit dentro de la rama del PR con «(#45)» (un issue) no es un PR fusionado en main
  data.commits.get('f1').message = 'Arregla el login (#45)';
  assert.deepEqual([...releaseNotes(data, []).prs.rows].map((r) => r.number), [15, 12]);
  // tags cargados, pero ninguno en la historia cargada de main: lo dice aparte
  const out = tagged();
  out.tags = new Map([['x', ['v2.0-beta']]]);
  const n = releaseNotes(out, []);
  assert.equal(n.tag, null);
  assert.equal(n.tagsOut, true);
  assert.ok(toMarkdownNotes(n, 'acme/app', { ...NOTES_T, tagsOut: 'Ningún tag en lo cargado de {branch}' }, undefined, '—').includes('Ningún tag en lo cargado de `main`'));
  assert.equal(releaseNotes({ ...tagged(), tags: new Map() }, []).tagsOut, false, 'sin tags cargados es «sin tags»');
  // un tag con $' o {branch} en el nombre no se sustituye otra vez
  const odd = tagged();
  odd.tags = new Map([['t', ["v1$'{branch}"]]]);
  const md = toMarkdownNotes(releaseNotes(odd, []), 'acme/app', NOTES_T, (ms) => new Date(ms).toISOString().slice(0, 10), '—');
  assert.ok(md.includes("Desde v1$'\\{branch\\} (2026-09-24) en `main`"), md);
  // más PRs que los que se listan: una línea dice cuántos faltan; una @ de afuera no menciona a nadie
  const many = tagged();
  for (let i = 0; i < 205; i++) many.commits.set('q' + i, { sha: 'q' + i, date: ago(1), parents: [i ? 'q' + (i - 1) : 's'], message: `Cambio ${i} de @alguien (#${100 + i})`, author: { name: 'x @bob', login: null } });
  many.branches.get('main').sha = 'q204';
  const big = toMarkdownNotes(releaseNotes(many, []), 'acme/app', NOTES_T, undefined, '—');
  assert.ok(big.includes('## PRs fusionados (207)') && big.includes('\n- … +7\n'), big.slice(0, 300));
  assert.ok(!/@alguien|@bob/.test(big), 'una @ de un título o de un nombre sin cuenta no queda como mención');
});

test('organización: suma quién cerró más issues entre los repos seguidos (la misma cuenta una vez, cada issue una vez en el suyo, hasta 5) en Markdown e imagen (ítem 201)', () => {
  const cl = (id, number, days, who) => ({ id, kind: 'issue-close', number, detail: `Issue ${number}`, time: NOW - days * 864e5, ...(who ? { actor: { login: who } } : {}) });
  const o = computeOrg([
    // en web: el #1 se cerró dos veces (cuenta una, para quien lo cerró último: beto), y uno de hace 20 días no entra
    { repo: 'acme/web', data: repo(), acts: [cl('1', 1, 2, 'ana'), cl('1b', 1, 1, 'beto'), cl('2', 2, 1, 'ana'), cl('3', 3, 1, 'ana'), cl('4', 4, 20, 'vieja')] },
    // en api: el #1 es otro issue (otro repo), y uno sin autor no cuenta
    { repo: 'acme/api', data: repo(), acts: [cl('5', 1, 1, 'ana'), cl('6', 2, 2, 'caro'), cl('7', 3, 2, 'd1'), cl('8', 4, 2, 'd2'), cl('9', 5, 2, 'd3'), cl('10', 6, 2)] },
  ], NOW);
  assert.equal(o.closed, 9);
  assert.equal(o.closers.total, 6); // ana (en los dos repos, una cuenta), beto, caro, d1, d2, d3
  assert.deepEqual(JSON.parse(JSON.stringify(o.closers.rows)), [{ name: 'ana', issues: 3 }, { name: 'beto', issues: 1 }, { name: 'caro', issues: 1 }, { name: 'd1', issues: 1 }, { name: 'd2', issues: 1 }]);
  const t = { head: 'S {repo}', commits: 'C {n}', merged: 'M', closed: 'Cerrados', closers: 'Quién cerró más', releases: 'R', people: 'P', branch: 'B' };
  assert.match(toMarkdownOrg(o, 'acme', t), /\n- Cerrados: 9\n- Quién cerró más: ana \(3\), beto \(1\), caro \(1\), d1 \(1\), d2 \(1\)\n/);
  assert.ok(imageLinesOrg(o, 'acme', t).some((l) => l.kind === 'row' && l.text === 'Quién cerró más: ana (3) · beto (1) · caro (1) · d1 (1) · d2 (1)'));
  const raro = computeOrg([{ repo: 'a/b', data: repo(), acts: [{ id: 'r', kind: 'issue-close', number: 1, time: NOW - 864e5, actor: { name: 'Ca*rla' } }] }], NOW);
  assert.match(toMarkdownOrg(raro, 'a', t), /\n- Quién cerró más: Ca\\\*rla \(1\)\n/);
  const sin = computeOrg([{ repo: 'a/b', data: repo(), acts: [cl('z', 9, 1)] }], NOW);
  assert.equal(sin.closed, 1);
  assert.equal(sin.closers.total, 0);
  assert.doesNotMatch(toMarkdownOrg(sin, 'a', t), /Quién cerró más/);
  assert.doesNotMatch(imageLinesOrg(sin, 'a', t).map((l) => l.text).join('\n'), /Quién cerró más/);
  assert.doesNotMatch(toMarkdownOrg(o, 'acme', { ...t, closers: '' }), /Quién cerró más/);
});

test('notas de la versión por secciones (ítem 257): con Conventional Commits, los PRs van a las de Keep a Changelog; si la mayoría no la sigue, como antes', () => {
  const { conventional } = ctx.window.GB.digest;
  // el título de cada forma
  assert.deepEqual(JSON.parse(JSON.stringify(conventional('feat(parser): arrays nuevos'))), { section: 'added', scope: 'parser', text: 'arrays nuevos' });
  assert.equal(conventional('fix: un error').section, 'fixed');
  assert.equal(conventional('FIX: en mayúsculas').section, 'fixed');
  assert.equal(conventional('refactor!: la API').section, 'breaking', 'con ! rompe, sea del tipo que sea');
  assert.equal(conventional('docs: guía').section, 'other');
  assert.equal(conventional('Nota: algo'), null, 'un tipo que no es de la lista no cuenta');
  assert.equal(conventional('feat:sin espacio'), null);
  assert.equal(conventional('Arregla el tema oscuro'), null);
  assert.equal(conventional('Revert "feat: modo oscuro"').section, 'changed', 'el título que pone GitHub al revertir');
  // un repo con un tag y cinco PRs aplastados después: cuatro siguen la convención
  const cm = (sha, d, parents, message) => [sha, { sha, date: ago(d), parents, message, author: { login: 'ana', name: 'ana' } }];
  const data = (titles) => ({
    repo: { defaultBranch: 'main' },
    commits: new Map([cm('t', 20, [], 'v1'), ...titles.map((title, i) => cm(`c${i}`, 10 - i, [i ? `c${i - 1}` : 't'], `${title} (#${30 + i})`))]),
    branches: new Map([['main', { name: 'main', sha: `c${titles.length - 1}` }]]),
    tags: new Map([['t', ['v1.0']]]),
  });
  const n = releaseNotes(data(['feat(ui): modo oscuro', 'fix: el login', 'refactor!: la API de fuentes', 'docs: README', 'Arregla una errata']), []);
  assert.deepEqual(JSON.parse(JSON.stringify(n.sections.map((x) => [x.key, x.rows.map((r) => r.title)]))), [
    ['breaking', ['la API de fuentes']],
    ['added', ['ui: modo oscuro']],
    ['fixed', ['el login']],
    ['other', ['Arregla una errata', 'README']], // dentro de cada sección, los más nuevos primero, como siempre
  ]);
  const T = { ...NOTES_T, breaking: 'Cambios que rompen', added: 'Agregado', changed: 'Cambiado', fixed: 'Arreglado', other: 'Otros' };
  const md = toMarkdownNotes(n, 'o/r', T);
  assert.match(md, /## PRs fusionados \(5\)\n\n### Cambios que rompen \(1\)\n\n- #32 la API de fuentes \(@ana\)\n\n### Agregado \(1\)\n\n- #30 ui: modo oscuro/);
  assert.ok(md.indexOf('### Arreglado') < md.indexOf('### Otros'));
  // sin las etiquetas de las secciones, la lista de siempre
  assert.doesNotMatch(toMarkdownNotes(n, 'o/r', NOTES_T), /###/);
  // la mitad justa no es la mayoría
  assert.equal(releaseNotes(data(['feat: una', 'Arregla otra']), []).sections, null);
  // los que no entran (más de 200) van en su línea aparte, no dentro de la última sección
  const many = toMarkdownNotes({ ...n, prs: { ...n.prs, total: n.prs.total + 3 } }, 'o/r', T);
  assert.match(many, /\n\n… \+3\n\n## Quienes contribuyeron/);
  // si la mayoría no sigue la convención, sin secciones
  const plain = releaseNotes(data(['feat: una', 'Arregla otra', 'Mejora una tercera']), []);
  assert.equal(plain.sections, null);
  assert.doesNotMatch(toMarkdownNotes(plain, 'o/r', T), /###/);
  // un título hostil con la convención sigue sin mencionar a nadie
  const hostile = releaseNotes(data(['feat: hola @todos']), []);
  assert.match(toMarkdownNotes(hostile, 'o/r', T), /hola @\u200btodos/);
});

test('el resumen de 14 o 30 días (ítem 294): suma lo de esos días y dice desde cuándo está todo cargado', () => {
  const con = (over = {}) => ({ ...repo(), repo: { defaultBranch: 'main' }, ...over });
  const semana = compute(con(), acts, NOW, 7);
  const mes = compute(con(), acts, NOW, 30);
  assert.equal(mes.perDay.length, 30);
  assert.equal(mes.perDay.reduce((a, b) => a + b, 0), mes.commits);
  assert.ok(mes.merged.total >= semana.merged.total);
  assert.equal(mes.from, null, 'la historia llega entera y los eventos también: sin aviso, aunque la actividad sea reciente');
  // la página de eventos llegó llena y el más viejo es de hace 12 días: lo de antes puede faltar
  assert.equal(compute(con({ eventsFrom: ago(12) }), acts, NOW, 30).from, ago(12));
  assert.equal(compute(con({ eventsFrom: ago(12) }), acts, NOW, 7).from, null, 'cubre la semana');
  // también en un repo nuevo, con su primer commit dentro del período
  const nuevo = con({ eventsFrom: ago(2) });
  nuevo.commits.get('b').parents = [];
  assert.equal(compute(nuevo, acts, NOW, 30).from, ago(2));
  // la historia de la rama por defecto quedó cortada: el padre de «b» no llegó
  const cortada = con({ eventsFrom: ago(50) });
  cortada.commits.delete('a');
  assert.equal(compute(cortada, acts, NOW, 30).from, ago(6));
  assert.equal(compute(repo(), acts, NOW, 30).from, null, 'sin saber cuál es la rama por defecto no dice nada');
  // en el Markdown y en la imagen, entero: el aviso y los 30 días, en las líneas que hagan falta
  const texto = 'Puede faltar lo de antes del {date}: no estaba cargado, y esta frase es más larga que una línea de la imagen.';
  const labels = { head: 'Resumen · {repo}', commits: 'Commits: {n}', perday: 'Commits por día: {n}', merged: 'M', releases: 'R', people: 'P', branch: 'B', short: texto };
  const d = compute(cortada, acts, NOW, 30);
  assert.match(toMarkdown(d, 'o/r', labels), /\n\n> Puede faltar lo de antes del 2026-10-08: .*\.\n\n- Commits: /);
  const L = [...imageLines(d, 'o/r', labels)];
  assert.ok(L.every((l) => l.text.length <= 70));
  const todo = L.map((l) => l.text).join(' ');
  assert.ok(todo.includes(texto.replace('{date}', '2026-10-08')), todo);
  assert.ok(todo.includes(`Commits por día: ${d.perDay.join(' · ')}`), todo);
  // un texto sin espacios también se parte
  assert.deepEqual([...imageLines(d, 'o/r', { ...labels, short: '文'.repeat(150) })].filter((l) => l.kind === 'sub').slice(1).map((l) => l.text.length), [70, 70, 10]);
  assert.doesNotMatch(toMarkdown(mes, 'o/r', labels), /Puede faltar/);
});

test('releaseNotes: quien firma un commit como coautor también contribuyó (ítem 307)', () => {
  ctx.window.GB.agents = { withOf: (c) => c.co || [] };
  const commits = new Map([
    ['a', { sha: 'a', message: 'Uno', date: 1, parents: [], author: { name: 'Ana' }, co: [{ name: 'Beto Soto', login: null }] }],
    ['b', { sha: 'b', message: 'Dos', date: 2, parents: ['a'], author: { name: 'Beto Soto' } }],
  ]);
  const data = { repo: { defaultBranch: 'main' }, branches: new Map([['main', { sha: 'b' }]]), commits, tags: new Map(), pulls: new Map() };
  assert.deepEqual(plainRows(ctx.window.GB.digest.releaseNotes(data)), [['Beto Soto', 2], ['Ana', 1]]);
  // la cuenta del coautor es de github.com: solo ahí se menciona; y quien sale dos veces en un commit cuenta una
  commits.get('a').author = { name: 'beto', login: 'beto' };
  commits.get('a').co = [{ name: 'Beto Soto', login: 'beto' }];
  const quienes = (url) => plainRows(ctx.window.GB.digest.releaseNotes({ ...data, repo: { defaultBranch: 'main', url } }));
  assert.deepEqual(quienes('https://github.com/o/r'), [['Beto Soto', 1], ['beto', 1]]);
  assert.deepEqual(quienes('https://gitlab.com/o/r'), [['Beto Soto', 2], ['beto', 1]], 'fuera de GitHub cuenta por su nombre');
  delete ctx.window.GB.agents;
});
function plainRows(n) {
  return JSON.parse(JSON.stringify(n.people.rows)).map((p) => [p.name, p.commits]);
}

test('la reunión diaria mira desde el último día hábil: un lunes o un fin de semana, el viernes (ítem 309)', () => {
  const { lastWorkday } = ctx.window.GB.digest;
  const day = (d, h = 9) => new Date(2026, 9, d, h).getTime(); // octubre de 2026: el 12 es lunes
  assert.equal(lastWorkday(day(12)), day(9, 0));
  assert.equal(lastWorkday(day(12, 0)), day(9, 0), 'a medianoche ya es lunes');
  assert.equal(lastWorkday(day(11, 23)), day(9, 0), 'domingo');
  assert.equal(lastWorkday(day(10)), day(9, 0), 'sábado');
  assert.equal(lastWorkday(day(13)), day(12, 0));
  assert.equal(lastWorkday(day(16)), day(15, 0));
});

test('la reunión diaria junta por persona los commits y PRs de uno o varios repos (ítem 309)', () => {
  const { standup, toMarkdownStandup } = ctx.window.GB.digest;
  const now = new Date(2026, 9, 12, 10).getTime(); // un lunes
  const on = (d, h) => new Date(2026, 9, d, h).getTime();
  const cm = (sha, time, author, message = sha, parents = ['p']) => [sha, { sha, date: time, parents, author, message, url: `https://github.com/acme/api/commit/${sha}` }];
  const ana = { login: 'ana', name: 'Ana Paz' };
  const data = (list) => ({ repo: { url: 'https://github.com/acme/api', defaultBranch: 'main' }, commits: new Map(list), branches: new Map() });
  const api = data([
    cm('aaaaaaa1', on(9, 0), ana, 'Arregla el *login* de @beto\n\ncuerpo'),
    cm('aaaaaaa2', on(10, 12), { login: null, name: 'ana paz' }, 'En sábado, sin cuenta'),
    cm('aaaaaaa3', on(12, 9), { login: 'beto', name: 'Beto' }, 'De hoy'),
    cm('aaaaaaa4', on(8, 23), ana, 'Del jueves: no'),
    cm('aaaaaaa5', on(12, 9), ana, 'Une ramas', ['p', 'q']),
    cm('aaaaaaa6', on(12, 11), ana, 'Con la hora adelantada: no'),
    cm('aaaaaaa7', on(12, 8), { login: 'dependabot[bot]', name: 'dependabot[bot]' }, 'Sube x'),
  ]);
  const acts = [
    { id: '1', kind: 'pr-open', time: on(9, 10), number: 5, detail: 'Nuevo login', actor: { login: 'Ana' }, url: 'https://github.com/acme/api/pull/5' },
    { id: '2', kind: 'pr-open', time: on(12, 8), number: 5, detail: 'Nuevo login', actor: { login: 'ana' }, url: 'https://github.com/acme/api/pull/5' },
    { id: '3', kind: 'pr-merge', time: on(12, 9), number: 4, detail: 'Otro', actor: { login: 'ana' }, mergedBy: { login: 'caro' } },
    { id: '4', kind: 'review-ok', time: on(12, 9), number: 4, detail: 'Otro', actor: { login: 'caro' } },
    { id: '5', kind: 'review', request: true, time: on(12, 9), number: 6, actor: { login: 'dani' } },
    { id: '6', kind: 'pr-open', time: on(8, 10), number: 3, actor: { login: 'dani' } },
  ];
  const one = standup([{ repo: 'acme/api', data: api, acts }], now);
  assert.equal(one.since, on(9, 0));
  assert.deepEqual([...one.people].map((p) => [p.name, p.commits.length, p.opened.length, p.merged.length, p.reviewed.length]), [['ana', 2, 1, 0, 0], ['caro', 0, 0, 1, 1], ['beto', 1, 0, 0, 0]]);
  const t = { title: 'Qué hizo', short: 'Falta antes del {date}', opened: 'Abiertos', merged: 'Fusionados', reviewed: 'Revisados' };
  const text = toMarkdownStandup(one, 'acme/api', t);
  assert.match(text, /^# Qué hizo · acme\/api\n/);
  assert.match(text, /## ana\n\n- \[aaaaaaa\]\(https:[^)]+aaaaaaa2\) En sábado, sin cuenta\n- \[aaaaaaa\]\([^)]+\) Arregla el \\\*login\\\* de @\u200bbeto\n- Abiertos: \[#5 Nuevo login\]/);
  assert.match(text, /## caro\n\n- Fusionados: #4 Otro\n- Revisados: #4 Otro\n/);
  assert.doesNotMatch(text, /acme\/api: |dani|dependabot|jueves/);
  // en varios repos: cada fila dice de cuál es, y un commit que está en los dos (un fork) cuenta una vez
  const web = data([cm('aaaaaaa3', on(12, 9), { login: 'beto', name: 'Beto' }, 'De hoy'), cm('bbbbbbb1', on(9, 15), { login: 'beto', name: 'Beto' }, 'En la web')]);
  const two = standup([{ repo: 'acme/api', data: api, acts }, { repo: 'acme/web', data: web, acts: [{ ...acts[0], id: '9' }] }], now);
  assert.deepEqual([...two.people].map((p) => [p.name, p.commits.length, p.opened.length]), [['ana', 2, 2], ['beto', 2, 0], ['caro', 0, 0]]);
  assert.match(toMarkdownStandup(two, 'Todos', t), /- acme\/web: \[bbbbbbb\]\([^)]+\) En la web/);
  assert.match(toMarkdownStandup(standup([{ repo: 'x', data: data([]) }], now), 'x', t), /\n\n—\n$/);
});

test('la reunión diaria avisa si no está cargado todo el tramo, y corta las listas largas (ítem 309)', () => {
  const { standup, toMarkdownStandup } = ctx.window.GB.digest;
  const now = new Date(2026, 9, 13, 18).getTime();
  const list = Array.from({ length: 13 }, (_, i) => [`s${i}`, { sha: `s${i}`, date: now - i * 6e5, parents: [`s${i + 1}`], author: { login: 'ana' }, message: `c${i}` }]);
  const s = standup([{ repo: 'r', data: { repo: { defaultBranch: 'main' }, commits: new Map(list), branches: new Map([['main', { sha: 's0' }]]) } }], now);
  assert.equal(s.from, now - 12 * 6e5);
  const text = toMarkdownStandup(s, 'r', { title: 'T', short: 'Falta antes del {date}' });
  assert.match(text, /\n> Falta antes del 2026-/);
  assert.match(text, /s9 c9\n- … \+3\n/);
});

test('la reunión diaria no confunde bots, títulos ni quién abrió cada PR (ítem 309)', () => {
  const { standup, toMarkdownStandup } = ctx.window.GB.digest;
  const now = new Date(2026, 9, 13, 18).getTime();
  const h = (n) => now - n * 36e5;
  const pull = (number, login, name, createdAt, title) => [number, { number, title, user: { login, name }, createdAt, url: `https://x.example/${number}` }];
  const data = {
    repo: { defaultBranch: 'main' }, branches: new Map(),
    commits: new Map([['g1', { sha: 'g1', date: h(3), parents: [], author: { login: null, name: 'Ana Paz' }, message: 'De GitLab' }], ['g2', { sha: 'g2', date: h(3), parents: [], author: { login: null, name: 'Alex' }, message: 'De quién' }]]),
    pulls: new Map([pull(5, 'apaz', 'Ana Paz', h(2), 'El título'), pull(6, 'alex1', 'Alex', h(90), 'Viejo'), pull(7, 'alex2', 'Alex', h(90), 'Otro')]),
  };
  const act = (id, kind, number, login, more) => ({ id, kind, number, time: h(1), actor: { login }, ...more });
  const acts = [
    act('1', 'pr-open', 8, 'dependabot', { actor: { login: 'dependabot', bot: true } }),
    act('2', 'pr-merge', 9, 'x', { mergedBy: { login: 'github-actions[bot]' }, detail: 'Bot' }),
    act('3', 'review-ok', 5, 'beto', { detail: 'Queda bien, gracias' }),
    act('4', 'review', 5, 'apaz', { detail: 'Respondo' }),
    act('5', 'pr-open', 6, 'beto', { detail: 'Lo reabre' }),
  ];
  const s = standup([{ repo: 'a/b', data, acts }, { repo: 'a/b', data: { ...data, commits: new Map() }, acts: [] }], now);
  assert.deepEqual([...s.people].map((p) => [p.name, p.commits.length, p.opened.length, p.merged.length, p.reviewed.length]), [['apaz', 1, 2, 0, 0], ['Alex', 1, 0, 0, 0], ['beto', 0, 0, 0, 1]]);
  assert.match(toMarkdownStandup(s, 'x', { title: 'T', reviewed: 'Revisados', opened: 'Abiertos' }), /Revisados: a\/b: \[#5 El título\]/);
});

test('los PRs abiertos como lista para una reunión (ítem 336): casilla, número enlazado, título, autor y estado, del más viejo al más nuevo', () => {
  const data = {
    pulls: new Map([
      [9, { number: 9, title: 'Arregla *todo* [ya]', user: { login: 'ana' }, createdAt: 3000, url: 'https://github.com/o/r/pull/9' }],
      [7, { number: 7, title: '  uno\n dos ', user: { name: 'Beto_B' }, createdAt: 1000, draft: true, url: 'javascript:alert(1)' }],
      [8, { number: 8, title: 'sin autor <b>`x`</b> &amp;', user: null, createdAt: 2000, url: 'https://x.org/p/(8)' }],
    ]),
  };
  const state = (p) => (p.draft ? 'draft' : 'waiting');
  const label = (k) => ({ draft: 'Borrador', waiting: 'Esperando revisión' })[k];
  const { text, count } = pullsList(data, { state, label });
  assert.equal(count, 3);
  assert.equal(
    text,
    '- [ ] #7 uno dos — Beto\\_B · Borrador\n' +
      '- [ ] [#8](https://x.org/p/%288%29) sin autor \\<b\\>\\`x\\`\\</b\\> &amp;amp; · Esperando revisión\n' +
      '- [ ] [#9](https://github.com/o/r/pull/9) Arregla \\*todo\\* \\[ya\\] — ana · Esperando revisión\n',
  );
  assert.deepEqual({ ...pullsList({ pulls: new Map() }, { state, label }) }, { text: '', count: 0 });
});
