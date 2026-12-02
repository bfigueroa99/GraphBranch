#!/usr/bin/env node
/* Pruebas del GitHub simulado por HTTP (tools/fake-github.mjs --servir): lo que usa un anfitrión. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), 'fake-github.mjs');

/** Levanta el servidor en un puerto libre y devuelve su base, el proceso y una promesa de su código de salida. */
async function levantar() {
  const child = spawn(process.execPath, [script, '--servir', '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const exit = new Promise((r) => child.on('exit', (code) => r(code)));
  let out = '';
  const linea = await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => {
      out += d;
      if (out.includes('\n')) resolve(out.split('\n')[0]);
    });
    exit.then(() => reject(new Error('salió sin imprimir el puerto: ' + out)));
  });
  assert.equal(out.trim().split('\n').length, 1, 'una sola línea en stdout');
  return { base: `http://127.0.0.1:${JSON.parse(linea).puerto}`, child, exit };
}

const gql = (base, query) =>
  fetch(base + '/graphql', { method: 'POST', body: JSON.stringify({ query }) }).then((r) => r.json());

test('el GitHub simulado por HTTP responde, suma commits y sale con 0', async () => {
  const { base, child, exit } = await levantar();
  try {
    const repo = await fetch(base + '/repos/o/r');
    assert.equal(repo.status, 200);
    assert.equal((await repo.json()).default_branch, 'main');
    assert.ok(repo.headers.get('etag'), 'trae su ETag');
    const cond = await fetch(base + '/repos/o/r', { headers: { 'If-None-Match': repo.headers.get('etag') } });
    assert.equal(cond.status, 304);
    assert.equal((await fetch(base + '/repos/o/r/nada')).status, 404);

    const g = await gql(base, '{ repository(owner:"o",name:"r") { defaultBranchRef { name } } }');
    assert.equal(g.data.repository.defaultBranchRef.name, 'main');

    const cabeza = async () => {
      const ramas = await (await fetch(base + '/repos/o/r/branches?per_page=100')).json();
      return ramas.find((b) => b.name === 'main').commit.sha;
    };
    const antes = await cabeza();
    const push = await fetch(base + '/__fake/push', { method: 'POST', body: JSON.stringify({ branch: 'main' }) });
    assert.equal(push.status, 200);
    assert.notEqual(await cabeza(), antes, 'la rama main tiene otra cabeza');
    const g2 = await gql(base, '{ repository(owner:"o",name:"r") { defaultBranchRef { name target { oid } } } }');
    assert.notEqual(g2.data.repository.defaultBranchRef.target.oid, g.data.repository.defaultBranchRef.target?.oid);
  } finally {
    child.kill('SIGTERM');
  }
  assert.equal(await exit, 0);
});

test('importarlo no levanta nada y no usa APIs de Node', async () => {
  const m = await import('./fake-github.mjs');
  assert.equal(typeof m.fakeGitHub, 'function');
  assert.equal(typeof m.fakeGraphQL, 'function');
});

test('un cliente que corta un pedido a mitad no tumba el servidor', async () => {
  const { base, child, exit } = await levantar();
  try {
    await new Promise((resolve) => {
      const req = http.request(base + '/graphql', { method: 'POST', headers: { 'Content-Length': '1000' } });
      req.on('error', resolve);
      req.write('{"query":');
      setTimeout(() => req.destroy(), 50);
    });
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(child.exitCode, null, 'sigue vivo');
    assert.equal((await fetch(base + '/repos/o/r')).status, 200);
  } finally {
    child.kill('SIGTERM');
  }
  assert.equal(await exit, 0);
});

test('las ramas sin per_page traen la página por defecto de GitHub (30), no vacío', async () => {
  const { base, child, exit } = await levantar();
  try {
    const ramas = await (await fetch(base + '/repos/o/r/branches')).json();
    assert.deepEqual(ramas.map((b) => b.name), ['main']);
  } finally {
    child.kill('SIGTERM');
  }
  await exit;
});
