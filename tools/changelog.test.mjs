#!/usr/bin/env node
/* Pruebas de tools/changelog.mjs: los títulos, los grupos y el archivo, y una lectura de un repo de verdad en una carpeta temporal.

     node --test                       todas las pruebas (archivos *.test.mjs)
     node tools/changelog.test.mjs     solo estas */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { entry, groups, listed, plain, read, render } from './changelog.mjs';

test('solo cuenta un título que termina en su PR', () => {
  assert.deepEqual(entry('Salud: hitos (#12 a #20) (#288)'), { title: 'Salud: hitos (#12 a #20)', pr: 288 });
  assert.deepEqual(entry('Merge pull request #471 from ana/arreglo', '\nArregla el foco\n\nMás texto'), { title: 'Arregla el foco', pr: 471 }, 'el merge de GitHub lleva el título en el cuerpo');
  assert.deepEqual(entry('Merge pull request #9 from ana/x'), { title: 'Pull request #9', pr: 9 });
  assert.equal(entry('README: cómo abrir la app'), null);
  assert.equal(entry('Arregla (#12) de una vez'), null);
});

test('cada PR va en la primera promoción que lo trae, y lo que no salió, arriba', () => {
  const has = (...shas) => (sha) => shas.includes(sha);
  const g = groups(
    [{ sha: 'd', subject: 'Cuatro (#6)' }, { sha: 'c', subject: 'suelto' }, { sha: 'b', subject: 'Dos (#3)' }, { sha: 'x', subject: 'Release: promover dev a master — uno (#2)' }, { sha: 'a', subject: 'Uno (#1)' }],
    [{ date: '2026-02-02', subject: 'Promueve dev a master (#5)', has: has('a', 'b', 'c') }, { date: '2026-01-01', subject: 'Release: promover dev a master (#2)', has: has('a') }],
  );
  assert.deepEqual(g, [
    { date: null, pr: null, items: [{ title: 'Cuatro', pr: 6 }] },
    { date: '2026-02-02', pr: 5, items: [{ title: 'Dos', pr: 3 }] },
    { date: '2026-01-01', pr: 2, items: [{ title: 'Uno', pr: 1 }] },
  ]);
});

test('un título no se vuelve HTML, énfasis ni enlace, y lo que va entre acentos graves queda igual', () => {
  assert.equal(plain('Usa <b> & `a_b*` en [x](y)'), 'Usa \\<b\\> \\& `a_b*` en \\[x\\](y)');
  assert.equal(plain('``` <img> ` fin'), '\\`\\`\\` \\<img\\> \\` fin', 'dos corridas de distinto largo no cierran un tramo de código');
  const text = render([{ date: null, pr: null, items: [{ title: 'Uno_dos', pr: 7 }] }, { date: '2026-01-01', pr: 2, items: [{ title: 'Uno', pr: 1 }] }]);
  assert.match(text, /## Sin publicar\n\n- Uno\\_dos \(\[#7\]\(https:\/\/github\.com\/bfigueroa99\/GraphBranch\/pull\/7\)\)\n\n## 2026-01-01 · \[#2\]/);
  assert.deepEqual([...listed(text)], [7, 1]);
});

test('lee un repo de verdad: dos promociones y un PR sin publicar', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gb-changelog-'));
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_AUTHOR_DATE: '2026-03-04T12:00:00Z', GIT_COMMITTER_DATE: '2026-03-04T12:00:00Z' } });
  const commit = (m) => git('-c', 'user.name=x', '-c', 'user.email=x@example.com', 'commit', '-q', '--allow-empty', '-m', m);
  const promote = (n) => {
    git('checkout', '-q', 'master');
    git('-c', 'user.name=x', '-c', 'user.email=x@example.com', 'merge', '-q', '--no-ff', 'dev', '-m', `Promueve dev a master (#${n})`);
    git('checkout', '-q', 'dev');
  };
  try {
    git('init', '-q', '-b', 'master');
    commit('Inicio');
    git('checkout', '-q', '-b', 'dev');
    commit('Uno (#1)');
    promote(2);
    commit('Merge pull request #3 from ana/x\n\nTres\n\nCuerpo');
    promote(4);
    commit('Cinco (#5)');
    assert.deepEqual(read(dir, 'dev', 'master').map((g) => [g.date, g.pr, g.items.map((e) => `${e.title}${e.pr}`)]), [[null, null, ['Cinco5']], ['2026-03-04', 4, ['Tres3']], ['2026-03-04', 2, ['Uno1']]]);
    assert.throws(() => read(dir, 'no-existe', 'master'), /git log/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
