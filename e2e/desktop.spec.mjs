/* Pruebas e2e de la app de escritorio (Electron): se abre como la abre un usuario, sin red. */
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { closeWindow, launch, launchAgain, loaded, runHidden, tokenFiles, windowState } from './app.mjs';

test('arranca sin red: la demo, las librerías y las fuentes van dentro de la app', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo, { args: ['--lang=es'] });
  await loaded(page);
  expect(page.url()).toMatch(/^app:\/\/graphbranch\/index\.html/);
  await expect(page.locator('#status-text')).toHaveText('Datos simulados');
  const info = await page.evaluate(async () => {
    await document.fonts.ready;
    return {
      libs: [typeof d3, typeof THREE, typeof THREE.OrbitControls],
      node: [typeof require, typeof process],
      bridge: Object.keys(window.GBDesktop).sort(),
      fonts: [...new Set([...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family))].sort(),
    };
  });
  expect(info.libs).toEqual(['object', 'object', 'function']);
  expect(info.node).toEqual(['undefined', 'undefined']); // la página no ve Node
  expect(info.bridge).toEqual(['errors', 'gerrit', 'getToken', 'git', 'setLabels', 'setToken', 'show', 'spend', 'webhook']);
  expect(info.fonts).toEqual(['Bricolage Grotesque', 'Instrument Sans', 'JetBrains Mono']);
  // corre el Electron que fija package.json: con un node_modules viejo (sin npm ci tras subirlo) se probaría otro
  const fijada = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).devDependencies.electron;
  expect(await app.evaluate(() => process.versions.electron), 'Electron instalado frente al de package.json: npm ci').toBe(fijada);
  await app.close();
});

test('Guardar imagen deja un PNG en la carpeta de descargas, sin pisar el anterior', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo, { args: ['--lang=es'] });
  const dir = testInfo.outputPath('descargas');
  mkdirSync(dir, { recursive: true });
  await app.evaluate(({ app }, d) => app.setPath('downloads', d), dir);
  await loaded(page);
  await expect(page.locator('#status-text')).toHaveText('Datos simulados');
  const pngs = () => readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
  for (const n of [1, 2]) {
    await page.click('#snap-btn');
    await expect(page.locator('#snap-note')).toContainText('Imagen guardada: graphbranch-demo-');
    await expect.poll(pngs, { timeout: 10_000 }).toHaveLength(n);
  }
  const files = pngs();
  expect(files[0]).toMatch(/^graphbranch-demo-\d{4}-\d\d-\d\d-\d{4}( \(1\))?\.png$/);
  for (const f of files) {
    const png = readFileSync(join(dir, f));
    expect(png.toString('latin1', 1, 4)).toBe('PNG');
    expect(png.readUInt32BE(16)).toBeGreaterThan(300); // ancho
  }
  // el grafo 2D en .svg también (ítem 279)
  await page.click('#view-2d');
  await page.click('#svg-btn');
  await expect.poll(() => readdirSync(dir).filter((f) => /^graphbranch-demo-[\d-]+\.svg$/.test(f)), { timeout: 10_000 }).toHaveLength(1);
  // los commits en .csv también se guardan
  await page.click('#textview-btn');
  await page.click('#textview-csv');
  await expect(page.locator('#textview-csv-note')).toContainText('graphbranch-demo-commits-');
  await expect.poll(() => readdirSync(dir).filter((f) => /^graphbranch-demo-commits-.*\.csv$/.test(f)).length, { timeout: 10_000 }).toBe(1);
  // y lo demás que la página guarda como texto: un calendario, un informe y un estado
  for (const ext of ['html', 'ics', 'md', 'json', 'patch', 'opml']) await page.evaluate((e) => GB.snapshot.download(new Blob(['x']), `prueba.${e}`), ext);
  await expect.poll(() => readdirSync(dir).filter((f) => f.startsWith('prueba.')).sort(), { timeout: 10_000 }).toEqual(['prueba.ics', 'prueba.json', 'prueba.md', 'prueba.opml', 'prueba.patch']); // el .html, pedido primero, no
  expect(page.url()).toMatch(/^app:\/\/graphbranch\//); // la ventana no navegó al blob
  await app.close();
});

test('grabar el Replay deja el video en la carpeta de descargas, con su duración', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo, { args: ['--lang=es'] });
  const dir = testInfo.outputPath('descargas');
  mkdirSync(dir, { recursive: true });
  await app.evaluate(({ app }, d) => app.setPath('downloads', d), dir);
  await loaded(page);
  await expect(page.locator('#status-text')).toHaveText('Datos simulados');
  await page.click('#replay-btn');
  const rec = page.locator('#replay .rp-rec');
  await expect(rec).toHaveAttribute('aria-label', 'Grabar video');
  await rec.click();
  await expect(rec).toHaveAttribute('aria-pressed', 'true');
  await expect(rec).toHaveAttribute('aria-label', 'Detener y guardar el video');
  await page.waitForTimeout(2000);
  await rec.click();
  await expect(page.locator('#snap-note')).toContainText('Video guardado: graphbranch-demo-replay-');
  const videos = () => readdirSync(dir).filter((f) => /\.(webm|mp4)$/.test(f));
  await expect.poll(videos, { timeout: 10_000 }).toHaveLength(1);
  const [file] = videos();
  expect(file).toMatch(/^graphbranch-demo-replay-\d{4}-\d\d-\d\d-\d{4}\.webm$/);
  const webm = readFileSync(join(dir, file));
  expect(webm.readUInt32BE(0)).toBe(0x1a45dfa3); // la firma de EBML, el contenedor de WebM
  expect(webm.includes(Buffer.from([0x44, 0x89, 0x88]))).toBe(true); // y la duración, que agrega snapshot.js
  expect(webm.length).toBeGreaterThan(5000);
  expect(page.url()).toMatch(/^app:\/\/graphbranch\//);
  await app.close();
});

test('app:// solo sirve la página: el resto del proyecto da 404', async ({}, testInfo) => {
  const { app } = await launch(testInfo);
  const status = await app.evaluate(async ({ session }) => {
    const out = {};
    for (const path of ['/index.html', '/js/app.js', '/vendor/three.min.js', '/package.json', '/electron/main.js', '/%2e%2e/package.json', '/README.md']) {
      out[path] = (await session.defaultSession.fetch('app://graphbranch' + path)).status;
    }
    out.otroHost = (await session.defaultSession.fetch('app://otro/index.html')).status;
    return out;
  });
  expect(status).toEqual({
    '/index.html': 200,
    '/js/app.js': 200,
    '/vendor/three.min.js': 200,
    '/package.json': 404,
    '/electron/main.js': 404,
    '/%2e%2e/package.json': 404,
    '/README.md': 404,
    otroHost: 404,
  });
  await app.close();
});

test('los enlaces van al navegador del sistema y la ventana no navega a otro sitio', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo);
  await loaded(page);
  await app.evaluate(({ shell }) => {
    globalThis.opened = [];
    shell.openExternal = async (url) => globalThis.opened.push(url);
  });
  await page.evaluate(() => window.open('https://github.com/bfigueroa99/GraphBranch'));
  await page.evaluate(() => (location.href = 'https://example.com/')).catch(() => {});
  await expect.poll(() => app.evaluate(() => globalThis.opened)).toEqual(['https://github.com/bfigueroa99/GraphBranch', 'https://example.com/']);
  // «Clonar o abrir» (ítem 266): los enlaces que arma la página abren su programa; otro del mismo esquema, no
  const enlaces = await page.evaluate(() => [...GB.clone.apps('https://github.com/o/r.git').map((a) => a.href), 'vscode://file/etc/passwd']);
  for (const href of enlaces) await page.evaluate((u) => Object.assign(document.createElement('a'), { href: u }).click(), href);
  await page.evaluate(() => window.open('https://example.com/fin'));
  await expect.poll(() => app.evaluate(() => globalThis.opened.slice(2))).toEqual([...enlaces.slice(0, 3), 'https://example.com/fin']);
  expect(page.url()).toMatch(/^app:\/\/graphbranch\//);
  await app.close();
});

test('sin red, un repositorio real avisa que no hay conexión', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo, { args: ['--lang=es', '--repo=bfigueroa99/GraphBranch'] });
  await expect(page.locator('#overlay')).toContainText('api.github.com', { timeout: 20_000 });
  await app.close();
});

test('sin red, un proyecto de GitLab avisa que no llega a gitlab.com', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo, { args: ['--lang=es', '--repo=gitlab:grupo/sub/proyecto'] });
  await expect(page.locator('#overlay')).toContainText('No se pudo conectar con gitlab.com', { timeout: 20_000 });
  await expect(page.locator('#repo-badge')).toHaveText('GitLab');
  await app.close();
});

test('--gitlab-url suma solo ese host al CSP y la página lo recibe; sin https se ignora', async ({}, testInfo) => {
  const csp = (page) => page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  let { app, page } = await launch(testInfo, { args: ['--lang=es', '--gitlab-url=https://git.example.com'] });
  try {
    expect(await csp(page)).toContain('https://gitlab.com https://git.example.com https://codeberg.org https://api.bitbucket.org https://dev.azure.com https://api.anthropic.com');
    expect(await csp(page)).toContain('https://gitlab.com https://git.example.com https://codeberg.org;');
    expect(page.url()).toContain('gitlab=' + encodeURIComponent('https://git.example.com'));
  } finally {
    await app.close();
  }
  ({ app, page } = await launch(testInfo, { args: ['--lang=es', '--gitlab-url=http://git.example.com'] }));
  try {
    expect(await csp(page)).not.toContain('git.example.com');
    expect(page.url()).not.toContain('gitlab=');
  } finally {
    await app.close();
  }
});

test('--forge-url suma solo ese host al CSP (conexiones y avatares) y la página lo recibe; sin https se ignora', async ({}, testInfo) => {
  const csp = (page) => page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  const args = ['--lang=es', '--forge-url=https://forge.example.com'];
  let { app, page, dir } = await launch(testInfo, { args });
  const packed = JSON.stringify({ base: 'https://forge.example.com', token: 'fg-e2e' });
  try {
    expect(await csp(page)).toContain('https://gitlab.com https://codeberg.org https://forge.example.com https://api.bitbucket.org https://dev.azure.com https://api.anthropic.com');
    expect(await csp(page)).toContain('https://gitlab.com https://codeberg.org https://forge.example.com;');
    expect(page.url()).toContain('forge=' + encodeURIComponent('https://forge.example.com'));
    await loaded(page);
    // su token, aparte en el llavero ('forgejo') y atado a ese servidor
    expect(await page.evaluate(async (v) => {
      await window.GBDesktop.setToken(v, 'forgejo');
      return (await window.GBDesktop.getToken('forgejo')).token;
    }, packed)).toBe(packed);
  } finally {
    await app.close();
  }
  ({ app, page } = await launch(testInfo, { dir, args }));
  try {
    await loaded(page);
    await page.click('#settings-btn');
    await expect(page.locator('#forge-token-field')).toBeVisible();
    await expect(page.locator('#forge-token-input')).toHaveValue('fg-e2e');
    await expect(page.locator('#forge-token-where')).toContainText('forge.example.com');
  } finally {
    await app.close();
  }
  ({ app, page } = await launch(testInfo, { args: ['--lang=es', '--forge-url=http://forge.example.com'] }));
  try {
    expect(await csp(page)).not.toContain('forge.example.com');
    expect(page.url()).not.toContain('forge=');
  } finally {
    await app.close();
  }
});

test('--api-url suma solo ese host al CSP y los repos de GitHub salen de él; sin https se ignora', async ({}, testInfo) => {
  const csp = (page) => page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  let { app, page } = await launch(testInfo, { args: ['--lang=es', '--repo=o/r', '--api-url=https://ghe.example.com/api/v3'] });
  try {
    expect(await csp(page)).toContain('connect-src https://api.github.com https://ghe.example.com https://gitlab.com https://codeberg.org https://api.bitbucket.org https://dev.azure.com https://api.anthropic.com');
    expect(page.url()).toContain('api=' + encodeURIComponent('https://ghe.example.com/api/v3'));
  } finally {
    await app.close();
  }
  ({ app, page } = await launch(testInfo, { args: ['--lang=es', '--api-url=http://ghe.example.com/api/v3'] }));
  try {
    expect(await csp(page)).not.toContain('ghe.example.com');
    expect(page.url()).not.toContain('api=');
  } finally {
    await app.close();
  }
});

test('--repo repetido sigue varios repos, cada uno en su pestaña, y se recuerdan al reabrir', async ({}, testInfo) => {
  const repos = ['--repo=bfigueroa99/GraphBranch', '--repo=octo/otro'];
  let { app, page, dir } = await launch(testInfo, { args: ['--lang=es', ...repos] });
  const names = () => page.locator('#repo-tabs .rt-name').allTextContents();
  await expect(page.locator('#repo-tabs')).toBeVisible({ timeout: 20_000 });
  expect(await names()).toEqual(['bfigueroa99/GraphBranch', 'octo/otro']);
  await expect(page.locator('#repo-link')).toHaveText('bfigueroa99/GraphBranch');
  await app.close();
  ({ app, page } = await launch(testInfo, { dir, args: ['--lang=es'] }));
  await expect(page.locator('#repo-tabs')).toBeVisible({ timeout: 20_000 });
  expect(await names()).toEqual(['bfigueroa99/GraphBranch', 'octo/otro']);
  await app.close();
});

test('el token se guarda cifrado, fuera de localStorage, y vuelve al reabrir', async ({}, testInfo) => {
  const TOKEN = 'ghp_e2eFAKE0123456789';
  let { app, page, dir } = await launch(testInfo);
  await loaded(page);
  await page.click('#settings-btn');
  await page.fill('#token-input', TOKEN);
  await page.click('#settings-form button[type=submit]');
  await expect.poll(() => Object.keys(tokenFiles(dir))).not.toEqual([]);

  const files = tokenFiles(dir);
  const where = await page.locator('#token-where').getAttribute('data-i18n');
  if (files['github-token.enc']) expect(files['github-token.enc'].includes(TOKEN)).toBe(false);
  // con llavero queda cifrado; sin él (Linux sin llavero) Ajustes lo dice
  expect(['settings.tokenWhereKeychain', 'settings.tokenWherePlain']).toContain(where);
  expect(await page.evaluate(() => localStorage.getItem('graphbranch:token'))).toBeNull();
  await app.close();

  ({ app, page } = await launch(testInfo, { dir }));
  await loaded(page);
  await page.click('#settings-btn');
  await expect(page.locator('#token-input')).toHaveValue(TOKEN);

  await page.click('#token-clear');
  await page.click('#settings-form button[type=submit]');
  await expect.poll(() => Object.keys(tokenFiles(dir))).toEqual([]);
  await app.close();
});

test('el token de GitLab se guarda cifrado, aparte del de GitHub, y vuelve al reabrir', async ({}, testInfo) => {
  const GH = 'ghp_e2eFAKE0123456789';
  const GL = 'glpat-e2eFAKE0123456789';
  let { app, page, dir } = await launch(testInfo, { args: ['--lang=es'] });
  const services = () => Object.keys(tokenFiles(dir)).map((f) => f.replace(/\.(enc|txt)$/, '')).sort();
  await loaded(page);
  await page.click('#settings-btn');
  await page.fill('#token-input', GH);
  await page.fill('#gitlab-token-input', GL);
  await page.click('#settings-form button[type=submit]');
  await expect.poll(services).toEqual(['github-token', 'gitlab-token']);
  for (const [name, content] of Object.entries(tokenFiles(dir))) {
    if (!name.endsWith('.enc')) continue;
    expect(content.includes(GH) || content.includes(GL)).toBe(false);
  }
  const where = await page.locator('#gitlab-token-where').getAttribute('data-i18n');
  expect(['settings.gitlabTokenWhereKeychain', 'settings.gitlabTokenWherePlain']).toContain(where);
  expect(await page.evaluate(() => localStorage.getItem('graphbranch:gitlabToken'))).toBeNull();
  await app.close();

  ({ app, page } = await launch(testInfo, { dir, args: ['--lang=es'] }));
  await loaded(page);
  await page.click('#settings-btn');
  await expect(page.locator('#token-input')).toHaveValue(GH);
  await expect(page.locator('#gitlab-token-input')).toHaveValue(GL);
  // borrar el de GitLab deja el de GitHub
  await page.fill('#gitlab-token-input', '');
  await page.click('#settings-form button[type=submit]');
  await expect.poll(services).toEqual(['github-token']);
  await app.close();
});

test('las otras cuentas de GitHub: cinco, con tokens largos, quedan cifradas juntas y vuelven al reabrir', async ({}, testInfo) => {
  // GitHub dice que un token puede llegar a 255 caracteres: cinco así pasan de los 1.000 que acepta un token solo
  const accounts = ['acme', 'beta', 'gamma', 'delta', 'epsilon'].map((owner, i) => ({ owner, token: `github_pat_${i}`.padEnd(255, 'x') }));
  let { app, page, dir } = await launch(testInfo, { args: ['--lang=es'] });
  const services = () => Object.keys(tokenFiles(dir)).map((f) => f.replace(/\.(enc|txt)$/, '')).sort();
  await loaded(page);
  await page.click('#settings-btn');
  for (const [i, { owner, token }] of accounts.entries()) {
    if (i) await page.click('#account-add');
    await page.fill(`#account-owner-${i + 1}`, owner);
    await page.fill(`#account-token-${i + 1}`, token);
  }
  await expect(page.locator('#account-add')).toBeHidden();
  await page.click('#settings-form button[type=submit]');
  await expect.poll(services).toEqual(['github2-token']);
  for (const [name, content] of Object.entries(tokenFiles(dir))) {
    if (name.endsWith('.enc')) expect(accounts.some(({ token }) => content.includes(token.slice(0, 40)))).toBe(false);
  }
  expect(await page.evaluate(() => localStorage.getItem('graphbranch:account2'))).toBeNull();
  await app.close();

  ({ app, page } = await launch(testInfo, { dir, args: ['--lang=es'] }));
  await loaded(page);
  await page.click('#settings-btn');
  for (const [i, { owner, token }] of accounts.entries()) {
    await expect(page.locator(`#account-owner-${i + 1}`)).toHaveValue(owner);
    await expect(page.locator(`#account-token-${i + 1}`)).toHaveValue(token);
  }
  // quitar las cinco deja una fila vacía y nada guardado
  for (let n = 5; n >= 1; n--) await page.click(`#account-remove-${n}`);
  await expect(page.locator('#accounts-list .account')).toHaveCount(1);
  await page.click('#settings-form button[type=submit]');
  await expect.poll(services).toEqual([]);
  await app.close();
});

test('el gasto en IA: la clave de OmniRoute queda en el llavero y la consulta la hace el proceso principal', async ({}, testInfo) => {
  const got = [];
  const server = createServer((req, res) => {
    got.push({ url: req.url, auth: req.headers.authorization || '', origin: req.headers.origin || '' });
    if (req.headers.authorization !== 'Bearer sk-e2e-manage') return res.writeHead(401, { 'content-type': 'application/json' }).end('{}');
    const today = new Date().toISOString().slice(0, 10);
    res.writeHead(200, { 'content-type': 'application/json' }).end(
      JSON.stringify({ summary: { totalCost: 7.5 }, dailyTrend: [{ date: today, cost: 7.5 }], byModel: [{ model: 'cc/claude-opus-5-5', cost: 7.5 }], byApiKey: [{ apiKeyName: 'Claude Code · loop', cost: 7.5, requests: 42 }] }),
    );
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const { app, page, dir } = await launch(testInfo, { args: ['--lang=es'] });
    await loaded(page);
    // sin clave guardada, un servicio dice que falta y no consulta nada
    expect(await page.evaluate(() => window.GBDesktop.spend('anthropic', { days: 7 }))).toEqual({ error: 'auth', status: 0 });
    // se conecta OmniRoute desde la vista de agentes
    await page.click('#view-agents');
    await page.click('#spend-connect');
    await page.fill('#spend-omniroute-url', base);
    await page.fill('#spend-omniroute', 'sk-e2e-manage');
    await page.click('#spend-form button[type=submit]');
    await expect(page.locator('#sp-agents .sp-name')).toHaveText(['Claude Code · loop']);
    await expect(page.locator('#ag-spend h3 .hl-n')).toContainText('7,50');
    await expect(page.locator('#ag-spend .sp-badge')).toHaveCount(0); // con un servicio de verdad, ya no es el ejemplo
    expect(got.length).toBeGreaterThan(0);
    expect(got.every((g) => g.url === '/api/usage/analytics?range=30d' && g.auth === 'Bearer sk-e2e-manage')).toBe(true);
    expect(got.every((g) => !g.origin)).toBe(true); // la hizo el proceso principal, no la página
    // la clave, en su archivo de la app y no en el almacenamiento de la página
    expect(readdirSync(dir).some((f) => /^omniroute-token\.(enc|txt)$/.test(f))).toBe(true);
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }))).not.toContain('sk-e2e-manage');
    await app.close();
  } finally {
    server.close();
  }
});

test('los avisos a Slack, Discord, Teams, Mattermost, Google Chat, Matrix y ntfy: la URL se guarda cifrada y la prueba llega al webhook', async ({}, testInfo) => {
  const got = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      got.push({ url: req.url, body: JSON.parse(body) });
      res.writeHead(204).end();
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const extraEnv = { GB_WEBHOOK_TEST_PREFIX: base };
  const SECRET = 'hook-e2eFAKE0123456789';
  try {
    let { app, page, dir } = await launch(testInfo, { args: ['--lang=es'], extraEnv });
    await loaded(page);
    await page.click('#settings-btn');
    await expect(page.locator('#hooks-box')).toBeVisible();
    await expect(page.locator('#hooks-box .hook')).toHaveCount(9);
    await page.fill('#hook-slack', `${base}/slack/${SECRET}`);
    await page.locator('#hooks-box .hook').nth(0).locator('.hook-test').click();
    await expect(page.locator('#hooks-box .hook-state').first()).toHaveText('Enviado.');
    expect(got).toHaveLength(1);
    expect(got[0].url).toBe(`/slack/${SECRET}`);
    expect(got[0].body.text).toContain('GraphBranch');
    // una URL que no es del servicio no sale de la app
    await page.fill('#hook-discord', 'https://evil.example/api/webhooks/1');
    await page.locator('#hooks-box .hook').nth(1).locator('.hook-test').click();
    await expect(page.locator('#hooks-box .hook-state').nth(1)).toHaveText('No se pudo enviar. Revisa la URL.');
    expect(got).toHaveLength(1);
    // Teams recibe una tarjeta adaptable
    await page.fill('#hook-teams', `${base}/teams/${SECRET}`);
    await page.locator('#hooks-box .hook').nth(2).locator('.hook-test').click();
    await expect(page.locator('#hooks-box .hook-state').nth(2)).toHaveText('Enviado.');
    expect(got).toHaveLength(2);
    expect(got[1].url).toBe(`/teams/${SECRET}`);
    expect(got[1].body.attachments[0].contentType).toBe('application/vnd.microsoft.card.adaptive');
    await page.fill('#hook-teams', '');
    // Mattermost (ítem 250) recibe solo `text` en Markdown, con su nombre en el campo
    await expect(page.locator('label[for=hook-mattermost]')).toContainText('Mattermost');
    await page.fill('#hook-mattermost', `${base}/mm/hooks/${SECRET}`);
    await page.locator('#hooks-box .hook').nth(3).locator('.hook-test').click();
    await expect(page.locator('#hooks-box .hook-state').nth(3)).toHaveText('Enviado.');
    expect(got).toHaveLength(3);
    expect(got[2].url).toBe(`/mm/hooks/${SECRET}`);
    expect(Object.keys(got[2].body)).toEqual(['text']);
    expect(got[2].body.text).toContain('GraphBranch');
    await page.fill('#hook-mattermost', '');
    // Google Chat (ítem 251) recibe solo `text`, con la sintaxis de Chat, y su nombre en el campo
    await expect(page.locator('label[for=hook-googlechat]')).toContainText('Google Chat');
    await page.fill('#hook-googlechat', `${base}/gchat/v1/spaces/AAAA/messages?key=${SECRET}`);
    await page.locator('#hooks-box .hook').nth(4).locator('.hook-test').click();
    await expect(page.locator('#hooks-box .hook-state').nth(4)).toHaveText('Enviado.');
    expect(got).toHaveLength(4);
    expect(got[3].url).toBe(`/gchat/v1/spaces/AAAA/messages?key=${SECRET}`);
    expect(Object.keys(got[3].body)).toEqual(['text']);
    expect(got[3].body.text).toContain('GraphBranch');
    await page.fill('#hook-googlechat', '');
    // Matrix (ítem 252) recibe `text` y `html`, sin username, y su nombre en el campo
    await expect(page.locator('label[for=hook-matrix]')).toContainText('Matrix');
    await page.fill('#hook-matrix', `${base}/webhook/${SECRET}`);
    await page.locator('#hooks-box .hook').nth(5).locator('.hook-test').click();
    await expect(page.locator('#hooks-box .hook-state').nth(5)).toHaveText('Enviado.');
    expect(got).toHaveLength(5);
    expect(got[4].url).toBe(`/webhook/${SECRET}`);
    expect(Object.keys(got[4].body)).toEqual(['text', 'html']);
    expect(got[4].body.html).toContain('GraphBranch');
    await page.fill('#hook-matrix', '');
    // ntfy (ítem 286) recibe el JSON en la raíz del servidor, con el tema en el cuerpo, y su nombre en el campo
    await expect(page.locator('label[for=hook-ntfy]')).toContainText('ntfy');
    await page.fill('#hook-ntfy', `${base}/${SECRET}`);
    await page.locator('#hooks-box .hook').nth(6).locator('.hook-test').click();
    await expect(page.locator('#hooks-box .hook-state').nth(6)).toHaveText('Enviado.');
    expect(got).toHaveLength(6);
    expect(got[5].url).toBe('/');
    expect(got[5].body.topic).toBe(SECRET);
    expect(got[5].body.title + got[5].body.message).toContain('GraphBranch');
    // un tema de ntfy.sh fácil de adivinar se avisa bajo el campo; uno largo y al azar, no
    await page.fill('#hook-ntfy', 'https://ntfy.sh/mi-equipo');
    await page.locator('#hook-ntfy').blur();
    await expect(page.locator('#hook-guess')).toContainText('adivine');
    await page.fill('#hook-ntfy', 'https://ntfy.sh/a7Kq2-Zp91xWmT');
    await page.locator('#hook-ntfy').blur();
    await expect(page.locator('#hook-guess')).toBeEmpty();
    await page.fill('#hook-ntfy', '');
    // Gotify (ítem 356): el token viaja en su cabecera, no en la dirección
    await page.fill('#hook-gotify', `${base}/message?token=${SECRET}`);
    await page.locator('#hooks-box .hook').nth(7).locator('.hook-test').click();
    await expect(page.locator('#hooks-box .hook-state').nth(7)).toHaveText('Enviado.');
    expect(got.at(-1).url).toBe('/message');
    expect(got.at(-1).body.title + got.at(-1).body.message).toContain('GraphBranch');
    await page.fill('#hook-gotify', '');
    // los eventos que se desmarcan quedan desmarcados al volver
    await page.locator('#hooks-box .hook').first().locator('[data-event=force]').uncheck();
    await page.fill('#hook-discord', '');
    await page.click('#settings-form button[type=submit]');
    await expect.poll(() => Object.keys(tokenFiles(dir))).toHaveLength(1);
    expect(Object.keys(tokenFiles(dir))[0]).toMatch(/^slack-token\./);
    for (const [name, content] of Object.entries(tokenFiles(dir))) if (name.endsWith('.enc')) expect(content.includes(SECRET)).toBe(false);
    expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(SECRET);
    await app.close();

    ({ app, page } = await launch(testInfo, { dir, args: ['--lang=es'], extraEnv }));
    await loaded(page);
    await page.click('#settings-btn');
    await expect(page.locator('#hook-slack')).toHaveValue(`${base}/slack/${SECRET}`);
    await expect(page.locator('#hooks-box .hook').first().locator('[data-event=force]')).not.toBeChecked();
    await expect(page.locator('#hooks-box .hook').first().locator('[data-event=release]')).toBeChecked();
    await app.close();
  } finally {
    server.close();
  }
});

test('Gerrit: el proceso principal consulta el servidor sin credenciales y el grafo muestra sus ramas y su cambio abierto como una rama corta', async ({}, testInfo) => {
  // un Gerrit falso en esta máquina: GB_GERRIT_TEST_PREFIX (solo sin empaquetar) lo pone en lugar de https://host
  const P = encodeURIComponent('demo/proyecto');
  const c = (id, parents, i) => ({ commit: id, parents: parents.map((p) => ({ commit: p })), author: { name: 'Ana', date: `2026-01-0${i} 10:00:00.000000000` }, committer: { name: 'Ana', date: `2026-01-0${i} 10:00:00.000000000` }, subject: `commit ${i}`, message: `commit ${i}\n` });
  const [a, b, f, k] = ['a', 'b', 'f', 'c'].map((x) => x.repeat(40));
  const patchset = c(k, [b], 4); // el cambio 7: su último patchset, sobre main, llega con la lista de cambios (ítem 242)
  delete patchset.commit;
  const commits = { [a]: c(a, [], 1), [b]: c(b, [a], 2), [f]: c(f, [a], 3) };
  const seen = [];
  const routes = {
    [`/projects/${P}`]: { name: 'demo/proyecto', description: '' },
    [`/projects/${P}/HEAD`]: 'refs/heads/main',
    [`/projects/${P}/branches/?n=100&S=0`]: [{ ref: 'HEAD', revision: 'main' }, { ref: 'refs/heads/main', revision: b }, { ref: 'refs/heads/feature', revision: f }],
    [`/projects/${P}/tags/?n=100`]: [],
  };
  const server = createServer((req, res) => {
    seen.push({ url: req.url, cookie: req.headers.cookie || '', auth: req.headers.authorization || '' });
    const u = req.url;
    const commit = /\/commits\/([0-9a-f]{40})$/.exec(u)?.[1];
    const body = u.startsWith('/changes/?') ? [{ _number: 7, project: 'demo/proyecto', branch: 'main', subject: 'Arreglo del cambio siete', status: 'NEW', created: '2026-01-04 10:00:00.000000000', owner: { name: 'Ana' }, current_revision: k, revisions: { [k]: { commit: patchset } } }] : commit ? commits[commit] : routes[u];
    if (body === undefined) return res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
    res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'GerritAccount=secreto' }).end(`)]}'\n${JSON.stringify(body)}`);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const extraEnv = { GB_GERRIT_TEST_PREFIX: `http://127.0.0.1:${server.address().port}` };
  try {
    const { app, page } = await launch(testInfo, { args: ['--lang=es', '--repo=gerrit:review.example.org/demo/proyecto'], extraEnv });
    await expect(page.locator('#repo-badge')).toHaveText('Gerrit', { timeout: 20_000 });
    await expect(page.locator('#repo-link')).toHaveText('review.example.org/demo/proyecto');
    await page.click('#view-2d');
    await expect.poll(() => page.$$eval('#graph .head', (hs) => hs.map((h) => h.getAttribute('aria-label')).join(' | ')), { timeout: 20_000 }).toMatch(/feature.*main|main.*feature/);
    await expect.poll(() => page.$$eval('#graph .head', (hs) => hs.map((h) => h.getAttribute('aria-label')).join(' | ')), { timeout: 20_000 }).toMatch(/change\/7/);
    await expect.poll(() => page.$$eval('#graph .node', (ns) => ns.length)).toBe(4);
    expect(seen.some((r) => r.url.includes(`/commits/${k}`))).toBe(false); // el patchset llegó con la lista de cambios
    expect(seen.some((r) => r.url.startsWith('/changes/?q='))).toBe(true);
    expect(seen.every((r) => !r.cookie && !r.auth)).toBe(true); // la cookie que dio el servidor no vuelve: la sesión es aparte y sin credenciales
    expect(seen.filter((r) => r.url === `/projects/${P}`).length).toBe(1);
    await app.close();
  } finally {
    server.close();
  }
});

test('Gerrit de googlesource: la historia sale de gitiles en una consulta por rama, sin pedir commit a commit (ítem 243)', async ({}, testInfo) => {
  // el mismo Gerrit falso sirve también el gitiles: GB_GERRIT_TEST_PREFIX pone los dos hosts (demo-review.googlesource.com
  // y demo.googlesource.com) en este servidor, así que el host de gitiles lo comprueban las pruebas de target (gerrit.test.mjs)
  const P = encodeURIComponent('demo/proyecto');
  const [a, b, f] = ['a', 'b', 'f'].map((x) => x.repeat(40));
  const t = (i) => `Fri Jan 0${i} 02:00:00 2026 -0800`; // las 10:00 UTC, en la zona de gitiles
  const log = { [a]: { commit: a, parents: [], i: 1 }, [b]: { commit: b, parents: [a], i: 2 }, [f]: { commit: f, parents: [a], i: 3 } };
  const entry = (c) => ({ commit: c.commit, tree: 'e'.repeat(40), parents: c.parents, author: { name: 'Ana', email: 'ana@example.org', time: t(c.i) }, committer: { name: 'Ana', email: 'ana@example.org', time: t(c.i) }, message: `commit ${c.i}\n` });
  const seen = [];
  const routes = {
    [`/projects/${P}`]: { name: 'demo/proyecto', description: '' },
    [`/projects/${P}/HEAD`]: 'refs/heads/main',
    [`/projects/${P}/branches/?n=100&S=0`]: [{ ref: 'HEAD', revision: 'main' }, { ref: 'refs/heads/main', revision: b }, { ref: 'refs/heads/feature', revision: f }],
    [`/projects/${P}/tags/?n=100`]: [],
  };
  const server = createServer((req, res) => {
    seen.push({ url: req.url, cookie: req.headers.cookie || '', auth: req.headers.authorization || '' });
    const u = new URL(req.url, 'http://x');
    const head = /^\/demo\/proyecto\/\+log\/([0-9a-f]{40})$/.exec(u.pathname)?.[1];
    let body;
    if (head && u.searchParams.get('format') === 'JSON') {
      const out = [];
      for (let s = head; s && log[s]; s = log[s].parents[0]) out.push(entry(log[s]));
      body = { log: out };
    } else body = u.pathname.startsWith('/changes/') ? [] : routes[req.url];
    if (body === undefined) return res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
    res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'GerritAccount=secreto' }).end(`)]}'\n${JSON.stringify(body)}`);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const extraEnv = { GB_GERRIT_TEST_PREFIX: `http://127.0.0.1:${server.address().port}` };
  try {
    const { app, page } = await launch(testInfo, { args: ['--lang=es', '--repo=gerrit:demo-review.googlesource.com/demo/proyecto'], extraEnv });
    await expect(page.locator('#repo-badge')).toHaveText('Gerrit', { timeout: 20_000 });
    await page.click('#view-2d');
    await expect.poll(() => page.$$eval('#graph .head', (hs) => hs.map((h) => h.getAttribute('aria-label')).join(' | ')), { timeout: 20_000 }).toMatch(/feature.*main|main.*feature/);
    await expect.poll(() => page.$$eval('#graph .node', (ns) => ns.length), { timeout: 20_000 }).toBe(3);
    expect(seen.some((r) => /\/\+log\/[0-9a-f]{40}\?format=JSON&n=\d+$/.test(r.url))).toBe(true);
    expect(seen.some((r) => r.url.includes('/commits/'))).toBe(false); // ningún commit suelto: la historia llegó de gitiles
    expect(seen.every((r) => !r.cookie && !r.auth)).toBe(true);
    await app.close();
  } finally {
    server.close();
  }
});

test('los informes de errores a Sentry: sin DSN no se ofrecen; con uno, apagados hasta prenderlos, y el error sale sin tokens, URLs ni nombres', async ({}, testInfo) => {
  const got = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      got.push({ url: req.url, auth: req.headers['x-sentry-auth'] || '', type: req.headers['content-type'] || '', cookie: req.headers.cookie || '', body });
      res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const KEY = '0123456789abcdef0123456789abcdef';
  const TOKEN = 'ghp_FAKEe2e0123456789abcdefABCDEF012345';
  // un error dentro del código de la app (U.esc, de js/util.js, con algo que no se deja pasar a texto) con un token, una
  // URL de la API de GitHub, la URL de la página, el repo de la demo, su rama por defecto y una ruta de este equipo
  const boom = (token) => {
    const bad = { toString: () => { throw new TypeError(`fallo en acme/orbita, rama 'main', de orbita con ${token} desde https://api.github.com/repos/acme/orbita en ${location.href} y /home/alguien/privado`); } };
    setTimeout(GB.U.esc, 0, bad);
  };
  try {
    // sin DSN: la página sabe que no hay, Ajustes no lo muestra y nada sale
    let { app, page, dir } = await launch(testInfo, { args: ['--lang=es'] });
    await loaded(page);
    expect(await page.evaluate(() => window.GBDesktop.errors.state())).toEqual({ available: false, enabled: false });
    expect(await page.evaluate(() => window.GBDesktop.errors.set(true))).toEqual({ available: false, enabled: false });
    await page.click('#settings-btn');
    await expect(page.locator('#errors-field')).toBeHidden();
    await page.evaluate(boom, TOKEN);
    await page.waitForTimeout(500);
    await app.close();
    expect(readdirSync(dir)).not.toContain('error-reports.json');

    // con DSN (de un Sentry de prueba en esta máquina): aparece, apagado
    const extraEnv = { SENTRY_DSN: `http://${KEY}@127.0.0.1:${server.address().port}/7`, SENTRY_RELEASE: 'graphbranch@e2e', SENTRY_ENVIRONMENT: 'e2e' };
    ({ app, page } = await launch(testInfo, { dir, args: ['--lang=es'], extraEnv }));
    await loaded(page);
    await page.click('#settings-btn');
    await expect(page.locator('#errors-field')).toBeVisible();
    await expect(page.locator('#errors-report')).not.toBeChecked();
    await expect(page.locator('#errors-help')).toContainText('Sentry');
    await page.click('#settings-cancel');
    await page.evaluate(boom, TOKEN);
    await page.waitForTimeout(800);
    expect(got, 'apagado no sale nada').toHaveLength(0);

    // prendido desde Ajustes: el error llega a Sentry, limpio
    await page.click('#settings-btn');
    await page.check('#errors-report');
    await page.click('#settings-form button[type=submit]');
    await expect.poll(() => page.evaluate(() => window.GBDesktop.errors.state())).toEqual({ available: true, enabled: true });
    await page.evaluate(boom, TOKEN);
    await expect.poll(() => got.length, { timeout: 10_000 }).toBe(1);
    const [sent] = got;
    expect(sent.url).toBe('/api/7/envelope/');
    expect(sent.type).toBe('application/x-sentry-envelope');
    expect(sent.auth).toBe(`Sentry sentry_version=7, sentry_client=graphbranch/0.1.0, sentry_key=${KEY}`);
    expect(sent.cookie).toBe('');
    const event = JSON.parse(sent.body.split('\n')[2]);
    expect([event.release, event.environment, event.tags.process, event.sdk.settings.infer_ip]).toEqual(['graphbranch@e2e', 'e2e', 'renderer', 'never']);
    expect(event.exception.values[0].type).toBe('TypeError');
    // la pila: el cuadro de la app con su archivo relativo, y nada del script de la prueba (no es de la app)
    const frames = event.exception.values[0].stacktrace.frames;
    expect(frames.at(-1)).toMatchObject({ filename: 'app:///js/util.js', function: 'U.esc', in_app: true });
    expect(frames.every((f) => f.filename.startsWith('app:///') || f.filename.startsWith('node:'))).toBe(true);
    expect(event.exception.values[0].value).toContain('fallo en');
    for (const leak of [TOKEN, 'ghp_', 'api.github.com', 'acme', 'orbita', "'main'", 'index.html', 'lang=es', '/home/', 'alguien']) expect(sent.body, leak).not.toContain(leak);
    for (const k of ['user', 'request', 'breadcrumbs', 'server_name']) expect(event[k], k).toBeUndefined();
    // el DSN no llega a la página
    expect(await page.evaluate(() => JSON.stringify(localStorage) + document.documentElement.outerHTML)).not.toContain(KEY);
    await app.close();

    // al reabrir sigue prendido; apagarlo corta en el momento
    ({ app, page } = await launch(testInfo, { dir, args: ['--lang=es'], extraEnv }));
    await loaded(page);
    await page.click('#settings-btn');
    await expect(page.locator('#errors-report')).toBeChecked();
    await page.uncheck('#errors-report');
    await page.click('#settings-form button[type=submit]');
    await expect.poll(() => page.evaluate(() => window.GBDesktop.errors.state())).toEqual({ available: true, enabled: false });
    await page.evaluate(boom, 'ghp_OTROe2e0123456789abcdefABCDEF0123456');
    await page.waitForTimeout(800);
    expect(got).toHaveLength(1);
    await app.close();
  } finally {
    server.close();
  }
});

test('pasa al llavero el token que la primera versión dejaba en localStorage', async ({}, testInfo) => {
  let { app, page, dir } = await launch(testInfo);
  await loaded(page);
  await page.evaluate(() => localStorage.setItem('graphbranch:token', JSON.stringify('ghp_legacyFAKE')));
  // localStorage se escribe a disco en segundo plano: sin vaciarlo, cerrar enseguida puede perder el token viejo
  await app.evaluate(({ session }) => session.defaultSession.flushStorageData());
  await app.close();

  ({ app, page } = await launch(testInfo, { dir }));
  await loaded(page);
  await expect.poll(() => Object.keys(tokenFiles(dir))).not.toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('graphbranch:token'))).toBeNull();
  await page.click('#settings-btn');
  await expect(page.locator('#token-input')).toHaveValue('ghp_legacyFAKE');
  await app.close();
});

// estas dos pruebas no usan Playwright para la ventana: conectado a la página, la mantiene "visible"
// aunque esté escondida (ver e2e/hidden.cjs)
test('cerrar la ventana la deja en la bandeja: la página lo sabe, sigue contando novedades y vuelve', async ({}, testInfo) => {
  const r = await runHidden(testInfo, 'tray', ['--lang=es']);
  expect(r.error).toBeUndefined();
  expect(r.closed).toEqual({ visible: false, destroyed: false, hidden: true });
  expect(r.counted).toBe(true); // la demo sigue y el título (también el del ícono) cuenta las novedades
  // con la demo, el título dice qué es la página (meta.title, en el idioma de la página) y no el repo inventado
  expect(r.titleHidden).toMatch(/^\(\d+\) Grafo en vivo de las ramas de un repositorio de GitHub · GraphBranch$/);
  expect(r.shown).toEqual({ visible: true, hidden: false, title: 'Grafo en vivo de las ramas de un repositorio de GitHub · GraphBranch' }); // como al hacer clic en una notificación
  expect(r.notices).toEqual(['GraphBranch sigue abierto']); // una sola vez, en el idioma de la página
  expect(existsSync(join(r.dir, 'tray-notice-shown'))).toBe(true);
});

test('abrir la app otra vez trae la ventana que estaba en la bandeja', async ({}, testInfo) => {
  const { app, page, dir } = await launch(testInfo);
  await loaded(page);
  await closeWindow(app);
  await expect.poll(() => windowState(app)).toEqual({ visible: false, destroyed: false });
  expect(await launchAgain(dir)).toBe(0); // la segunda instancia avisa a la primera y sale
  await expect.poll(() => windowState(app)).toEqual({ visible: true, destroyed: false });
  await app.close();
});

test('con la ventana oculta, Chromium no espacia los temporizadores a uno por minuto @lento', async ({}, testInfo) => {
  test.setTimeout(180_000);
  // el plazo antes de espaciarlos baja de 5 minutos a 1: sin el arreglo de main.js, la demo traería
  // una novedad por minuto
  const r = await runHidden(testInfo, 'timers', ['--enable-features=IntensiveWakeUpThrottling:grace_period_seconds/1']);
  expect(r.error).toBeUndefined();
  expect(r.hidden).toBe(true);
  expect(r.second - r.first).toBeGreaterThanOrEqual(6); // la demo trae una cada ~4 s; espaciadas, 1 o 2 por minuto
});

/** Un repositorio git creado en la prueba, con un commit en main. */
function localRepo(testInfo) {
  const dir = testInfo.outputPath('mi repo');
  mkdirSync(dir, { recursive: true });
  const env = { ...process.env, GIT_AUTHOR_NAME: 'Ana', GIT_AUTHOR_EMAIL: 'ana@example.com', GIT_COMMITTER_NAME: 'Ana', GIT_COMMITTER_EMAIL: 'ana@example.com' };
  const git = (...args) => execFileSync('git', args, { cwd: dir, env, encoding: 'utf8' });
  const commit = (file, msg) => {
    writeFileSync(join(dir, file), msg);
    git('add', '-A');
    git('commit', '-q', '-m', msg);
  };
  git('init', '-q', '-b', 'main');
  commit('a.txt', 'primero');
  return { dir, git, commit };
}

test('un repositorio de esta máquina se sigue sin GitHub: ve un commit y una rama nueva al instante y se recuerda al reabrir', async ({}, testInfo) => {
  const repo = localRepo(testInfo);
  let { app, page, dir } = await launch(testInfo, { args: ['--lang=es', `--local=${repo.dir}`] });
  await loaded(page);
  await expect(page.locator('#repo-link')).toHaveText('local/mi repo');
  await expect(page.locator('#repo-badge')).toHaveText('local');
  await expect(page.locator('#st-branches')).toHaveText('1');
  await expect(page.locator('#st-commits')).toHaveText('1');
  // el aviso de las 60 consultas por hora es del token de GitHub: a un repo local no le cambia nada
  await expect(page.locator('#token-banner')).toBeHidden();
  // un commit nuevo llega sin esperar al sondeo (el proceso principal vigila .git)
  repo.commit('b.txt', 'segundo');
  await expect(page.locator('#st-commits')).toHaveText('2', { timeout: 3_000 });
  repo.git('checkout', '-q', '-b', 'experimento');
  repo.commit('c.txt', 'tercero, sin publicar');
  await expect(page.locator('#st-branches')).toHaveText('2', { timeout: 3_000 });
  // la rama aparece al hacer checkout, antes del commit: se espera al commit para que su cabeza ya apunte a él
  await expect(page.locator('#st-commits')).toHaveText('3', { timeout: 3_000 });
  await expect(page.locator('#feed')).toContainText('experimento');
  // los cambios de un commit salen de git, por el proceso principal, y se pasa al anterior con ←
  await page.click('#view-2d');
  const head = page.locator('#graph svg .head[role=button]', { hasText: 'experimento' });
  await head.focus();
  await page.keyboard.press('Enter');
  await page.locator('#graph .tip .tip-diff').click();
  await expect(page.locator('#diff-panel .df-msg')).toHaveText('tercero, sin publicar');
  await expect(page.locator('#diff-panel .df-jump')).toHaveText(['Ac.txt']);
  await expect(page.locator('#diff-panel .df-code .dl-add')).toContainText(['tercero, sin publicar']);
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#diff-panel .df-msg')).toHaveText('segundo');
  await expect(page.locator('#diff-panel .df-jump')).toHaveText(['Ab.txt']);
  await page.keyboard.press('Escape');
  await expect(page.locator('#diff-panel')).toBeHidden();
  // la página nunca llegó a la red: solo habló con el proceso principal
  expect(await page.evaluate(() => performance.getEntriesByType('resource').filter((e) => /^https?:/.test(e.name)).length)).toBe(0);
  await app.close();
  // al reabrir sin --local, la carpeta sigue seguida (el proceso principal recuerda las que se eligieron)
  ({ app, page } = await launch(testInfo, { dir, args: ['--lang=es'] }));
  await loaded(page);
  await expect(page.locator('#repo-link')).toHaveText('local/mi repo');
  await expect(page.locator('#st-branches')).toHaveText('2');
  await app.close();
});

test('los archivos que más cambian: el panel de salud de un repo de esta máquina los dice con su cifra (ítem 253)', async ({}, testInfo) => {
  const repo = localRepo(testInfo);
  repo.commit('a.txt', 'dos');
  repo.commit('a.txt', 'tres');
  repo.commit('b b.txt', 'cuatro'); // un archivo con espacio sigue siendo uno
  const { app, page } = await launch(testInfo, { args: ['--lang=es', `--local=${repo.dir}`] });
  await loaded(page);
  await expect(page.locator('#st-commits')).toHaveText('4');
  if (!(await page.locator('#health-btn').isVisible())) await page.click('#more-btn');
  await page.click('#health-btn');
  const list = page.locator('#hl-hotspots');
  await expect(list.locator('#hl-hot-head')).toHaveText('Los archivos que más cambian, últimas 8 semanas');
  await expect(list.locator('li')).toHaveText(['a.txt 3 commits', 'b b.txt 1 commit']);
  await expect(list.locator('code').first()).toHaveAttribute('dir', 'ltr');
  await app.close();
});

test('la bitácora en vivo de un repo de esta máquina: se cierra en la app de escritorio y sigue cerrada al reabrir', async ({}, testInfo) => {
  const repo = localRepo(testInfo);
  repo.commit('b.txt', 'segundo');
  let { app, page, dir } = await launch(testInfo, { args: ['--lang=es', `--local=${repo.dir}`] });
  await loaded(page);
  await expect(page.locator('#st-bitacora-label')).toHaveText('Bitácora n.º 1');
  await expect(page.locator('#st-bitacora-score')).toHaveText(/^\d+$/);
  await page.click('#st-bitacora');
  await expect(page.locator('#bitacora')).toBeVisible();
  await expect(page.locator('#bt-dek')).toContainText('2 commits');
  await expect(page.locator('#bitacora [data-sec="history"]')).toContainText('Todavía no se cerró ninguna bitácora');
  await page.fill('#bt-title-input', 'Primera semana');
  await page.click('#bt-close-btn');
  await expect(page.locator('#bt-eyebrow')).toContainText('n.º 2');
  await expect(page.locator('#bitacora [data-sec="history"] tbody tr')).toHaveCount(1);
  await app.close();
  // lo cerrado queda en el almacenamiento de la app: al reabrir, la siguiente sigue siendo la n.º 2
  ({ app, page } = await launch(testInfo, { dir, args: ['--lang=es'] }));
  await loaded(page);
  await expect(page.locator('#st-bitacora-label')).toHaveText('Bitácora n.º 2');
  await page.click('#st-bitacora');
  await expect(page.locator('#bitacora [data-sec="history"] tbody tr')).toHaveText([/1\s*.*Primera semana/]);
  await app.close();
});

test('en una carpeta de este equipo los planetas se pueden colorear por la antigüedad de su último cambio (ítem 241)', async ({}, testInfo) => {
  const repo = localRepo(testInfo);
  const when = String(Math.floor(Date.now() / 1000) - 200 * 86400) + ' +0000';
  writeFileSync(join(repo.dir, 'viejo.md'), 'de hace 200 días');
  repo.git('add', '-A');
  execFileSync('git', ['commit', '-q', '-m', 'viejo'], { cwd: repo.dir, env: { ...process.env, GIT_AUTHOR_NAME: 'Ana', GIT_AUTHOR_EMAIL: 'ana@example.com', GIT_COMMITTER_NAME: 'Ana', GIT_COMMITTER_EMAIL: 'ana@example.com', GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } });
  repo.commit('nuevo.js', 'recién hecho');
  const { app, page } = await launch(testInfo, { args: ['--lang=es', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', `--local=${repo.dir}`] });
  await loaded(page);
  await expect(page.locator('#st-commits')).toHaveText('3');
  await expect(page.locator('#graph3d canvas').first()).toBeVisible();
  await page.click('#galaxy-btn');
  const head = page.locator('.gx-head');
  // se acerca con la rueda hasta entrar en la única galaxia
  await page.locator('#graph3d canvas').first().hover();
  await expect(async () => {
    await page.mouse.wheel(0, -400);
    await expect(head).toContainText('main', { timeout: 500 });
  }).toPass({ timeout: 25_000 });
  await expect(head).toContainText('3 archivos', { timeout: 15_000 });
  // el panel se abre y se cierra solo un rato al llegar: si no está abierto, se abre a mano
  const btn = page.locator('.gx-age-btn');
  await expect(async () => {
    if (!(await btn.isVisible())) await head.click();
    await btn.click({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await expect(page.locator('.gx-age-btn')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.gx-age-key li')).toHaveCount(5);
  const color = (name) => page.locator('.gx-world', { hasText: name }).evaluate((e) => e.style.getPropertyValue('--c'));
  expect(await color('nuevo.js')).toBe('#ffe08a');
  expect(await color('viejo.md')).toBe('#8a5cc2');
  await app.close();
});

test('el botón Abrir carpeta está en la app de escritorio y un --local que no es un repo se salta sin romper la demo', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo, { args: ['--lang=es'] });
  await expect(page.locator('#folder-btn')).toBeVisible();
  await expect(page.locator('#folder-btn')).toHaveText('Abrir carpeta…');
  // los argumentos son del usuario: una carpeta que no es un repo se salta y la demo sigue
  await app.close();
  const none = mkdtempSync(join(tmpdir(), 'gb-sin-repo-')); // fuera del proyecto: dentro de él, git subiría hasta su repo
  const again = await launch(testInfo, { args: ['--lang=es', `--local=${none}`] });
  await loaded(again.page);
  await expect(again.page.locator('#repo-badge')).toHaveText('simulación');
  await again.app.close();
});

test('a 320 px la barra con Abrir carpeta no desborda, ni en los idiomas de textos largos', async ({}, testInfo) => {
  for (const lang of ['ta', 'de']) {
    const { app, page } = await launch(testInfo, { dir: testInfo.outputPath('perfil-' + lang), args: [`--lang=${lang}`] });
    await loaded(page);
    await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      win.setMinimumSize(100, 100);
      win.setSize(320, 640);
    });
    await expect(page.locator('#folder-btn')).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), { message: lang })
      .toBeLessThanOrEqual(0);
    const box = await page.locator('#folder-btn').boundingBox();
    expect(box.x + box.width, lang).toBeLessThanOrEqual(320);
    await app.close();
  }
});

test('la página no puede pedir carpetas que el usuario no eligió', async ({}, testInfo) => {
  const { app, page } = await launch(testInfo, { args: ['--lang=es'] });
  const err = await page.evaluate(() => window.GBDesktop.git.branches('0123456789ab').then(() => null, (e) => e.message));
  expect(err).toContain('unknown');
  const bad = await page.evaluate(() => window.GBDesktop.git.log('0123456789ab', '--output=/tmp/x', null, 5).then(() => null, (e) => e.message));
  expect(bad).toContain('unknown'); // el id se comprueba antes que lo demás
  const diff = await page.evaluate(() => window.GBDesktop.git.diff('0123456789ab', '--output=/tmp/x').then(() => null, (e) => e.message));
  expect(diff).toContain('unknown');
  expect(await page.evaluate(() => Object.keys(window.GBDesktop.git).sort())).toEqual(['ages', 'ahead', 'blame', 'branches', 'codeOwners', 'diff', 'files', 'isAncestor', 'lines', 'log', 'onChange', 'pathLog', 'people', 'pick', 'sizes', 'stashes', 'unpushed', 'unwatch', 'upstream', 'watch', 'worktrees', 'year']); // codeOwners: el CODEOWNERS de HEAD (ítem 246), solo con el id
  await app.close();
});

test('--bitbucket-url suma solo ese host a las conexiones del CSP (sin avatares) y la página lo recibe; sin https se ignora', async ({}, testInfo) => {
  const csp = (page) => page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
  const args = ['--lang=es', '--bitbucket-url=https://bb.example.com'];
  let { app, page, dir } = await launch(testInfo, { args });
  const packed = JSON.stringify({ base: 'https://bb.example.com', token: 'dc-e2e' });
  try {
    expect(await csp(page)).toContain('https://gitlab.com https://codeberg.org https://api.bitbucket.org https://bb.example.com https://dev.azure.com https://api.anthropic.com');
    expect(await csp(page)).toContain('img-src \'self\' data: https://avatars.githubusercontent.com https://gitlab.com https://codeberg.org;');
    expect(page.url()).toContain('bitbucket=' + encodeURIComponent('https://bb.example.com'));
    // la app lee el llavero una sola vez al arrancar (loadDesktopToken): se guarda con la página ya cargada y se mira
    // al reabrir; guardarlo mientras arrancaba era una carrera que perdía con el equipo cargado
    await loaded(page);
    // su token, aparte en el llavero ('bitbucketdc') y atado a ese servidor; Ajustes muestra su campo nombrando el host
    const back = await page.evaluate(async (v) => {
      await window.GBDesktop.setToken(v, 'bitbucketdc');
      return (await window.GBDesktop.getToken('bitbucketdc')).token;
    }, packed);
    expect(back).toBe(packed);
    // el de Azure DevOps, también aparte en el llavero ('azure'), con su campo siempre a la vista en Ajustes
    expect(await page.evaluate(async () => {
      await window.GBDesktop.setToken('az-e2e', 'azure');
      return (await window.GBDesktop.getToken('azure')).token;
    })).toBe('az-e2e');
    // y el de Hugging Face ('huggingface'), igual
    expect(await page.evaluate(async () => {
      await window.GBDesktop.setToken('hf-e2e', 'huggingface');
      return (await window.GBDesktop.getToken('huggingface')).token;
    })).toBe('hf-e2e');
  } finally {
    await app.close();
  }
  ({ app, page } = await launch(testInfo, { dir, args }));
  try {
    await loaded(page);
    await page.click('#settings-btn');
    await expect(page.locator('#bbdc-token-field')).toBeVisible();
    await expect(page.locator('#bbdc-token-input')).toHaveValue('dc-e2e');
    await expect(page.locator('#azure-token-input')).toHaveValue('az-e2e');
    await expect(page.locator('#hf-token-input')).toHaveValue('hf-e2e');
    await expect(page.locator('#bbdc-token-where')).toContainText('bb.example.com');
  } finally {
    await app.close();
  }
  ({ app, page } = await launch(testInfo, { args: ['--lang=es', '--bitbucket-url=http://bb.example.com'] }));
  try {
    expect(await csp(page)).not.toContain('bb.example.com');
    expect(page.url()).not.toContain('bitbucket=');
  } finally {
    await app.close();
  }
});
