/* Prueba e2e del modo anfitrión (?host=1): GraphBranch completo dentro del marco aislado de otra app, que le presta la red.
   e2e/anfitrion.html hace de anfitrión (lo que será la hoja de PantherIA) con el GitHub simulado de tools/fake-github.mjs,
   y lo del marco se sirve con las cabeceras con que PantherIA sirve /gb/ (CSP con sandbox y connect-src 'none'). */
import { test, expect } from '@playwright/test';
import { e2ePort } from './serve.mjs';

test.use({ locale: 'es-ES' });

const PORT = e2ePort();
const WEB = `http://127.0.0.1:${PORT}`;

/** Las cabeceras de /gb/<commit>/<ruta> en PantherIA (CABECERAS_GB): el marco no tiene red propia. */
const CABECERAS_GB = {
  'content-security-policy':
    "sandbox allow-scripts allow-downloads allow-pointer-lock; default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; media-src 'self' blob:; connect-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'",
  'x-frame-options': 'SAMEORIGIN',
  'cache-control': 'public, max-age=31536000, immutable',
  'access-control-allow-origin': '*',
};

/** Errores de consola y de la página (incluidas las violaciones de CSP), de la página y del marco, y pedidos a otros sitios
    (como en web.spec.mjs). */
function watch(page) {
  const problems = [];
  page.on('console', (m) => m.type() === 'error' && problems.push('consola: ' + m.text()));
  page.on('pageerror', (e) => problems.push('error: ' + e.message));
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (![`127.0.0.1:${PORT}`, ''].includes(url.host) && url.protocol !== 'data:') problems.push('petición a ' + r.url());
  });
  return problems;
}

/** Lo que el marco le mandó al anfitrión, en orden. */
const recibidos = (page) => page.evaluate(() => window.anfitrion.recibidos);

test('modo anfitrión: GraphBranch entero en un marco aislado, sin red propia y sin lo que es del anfitrión', async ({ page }) => {
  const problems = watch(page);
  const pedidos = []; // { frame, url } de todo lo que se pidió
  page.on('request', (r) => {
    let frame = null;
    try {
      frame = r.frame();
    } catch {
      /* un pedido sin marco (de un service worker): no es del marco */
    }
    pedidos.push({ frame, url: r.url() });
  });
  // lo del marco (todo menos el anfitrión y su GitHub simulado) llega como lo sirve PantherIA
  await page.route(
    (url) => url.origin === WEB && !/^\/(e2e|tools)\//.test(url.pathname),
    async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, headers: { ...res.headers(), ...CABECERAS_GB } });
    },
  );

  await page.goto(`${WEB}/e2e/anfitrion.html?repo=o/r`);
  const marco = page.frameLocator('iframe');
  await expect(marco.locator('#status')).not.toHaveAttribute('data-state', 'loading', { timeout: 20_000 });
  const frame = page.frames().find((f) => f !== page.mainFrame());
  // la URL del marco queda como la puso el anfitrión: no se guardan pestañas ni se reescribe ?repo=
  expect(frame.url()).toBe(`${WEB}/index.html?host=1&repo=o%2Fr&lang=es&theme=light`);

  // el marco avisó que está listo y le pidió GitHub al anfitrión, en modo GraphQL (el token de relleno)
  await expect.poll(async () => (await recibidos(page)).map((m) => m.type)).toContain('ready');
  await expect.poll(async () => (await recibidos(page)).some((m) => m.type === 'fetch' && m.url === 'https://api.github.com/graphql' && m.method === 'POST')).toBe(true);

  // el repo del anfitrión, cargado: su título y sus commits en la vista de texto
  await expect(marco.locator('#repo-link')).toHaveText('o/r', { timeout: 20_000 });
  await marco.locator('#textview-btn').click();
  await expect(marco.locator('#textview')).toBeVisible();
  await expect.poll(() => marco.locator('#textview-body .tv-commit').count()).toBeGreaterThan(0);
  await marco.locator('#textview-close').click();
  await expect(marco.locator('#textview')).toBeHidden();

  // quien empujó trae su avatar de avatars.githubusercontent.com (anfitrion.js): el marco muestra sus iniciales y no pide
  // la imagen (la CSP de /gb/ la frenaría con una violación)
  await expect(marco.locator('#feed .avatar-i').first()).toBeVisible();
  await expect(marco.locator('img.avatar')).toHaveCount(0);

  // lo que es del anfitrión o no aplica, oculto con `hidden` (así la paleta de comandos tampoco lo ofrece)
  for (const sel of ['#repo-form', '#settings-btn', '#tv-btn', '#notify-btn']) await expect(marco.locator(sel), sel).toBeHidden();
  const ocultos = await frame.evaluate(() =>
    Object.fromEntries(['#repo-form', '#demo-btn', '#practice-btn', '#rehearse-btn', '#folder-btn', '#settings-btn', '#token-banner', '#tv-btn', '#all-tv-btn', '#notify-btn'].map((s) => [s, document.querySelector(s).hidden])),
  );
  expect(Object.entries(ocultos).filter(([, hidden]) => !hidden)).toEqual([]);
  expect(await frame.evaluate(() => document.querySelector('#tabs-row').hidden)).toBe(true);

  // un enlace de GitHub se le pide al anfitrión: el marco no navega ni abre nada
  const antes = frame.url();
  await marco.locator('#repo-link').click();
  await expect.poll(async () => (await recibidos(page)).filter((m) => m.type === 'open').map((m) => m.url)).toEqual(['https://github.com/o/r']);
  expect(frame.url()).toBe(antes);
  expect(page.context().pages()).toHaveLength(1);

  // el tema lo manda el anfitrión
  await expect(marco.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.evaluate(() => window.anfitrion.tema('dark'));
  await expect(marco.locator('html')).toHaveAttribute('data-theme', 'dark');

  // 2D y 3D funcionan
  await marco.locator('#view-2d').click();
  await expect(marco.locator('#view-2d')).toHaveAttribute('aria-pressed', 'true');
  await expect(marco.locator('#graph')).toBeVisible();
  await expect(marco.locator('#graph3d')).toBeHidden();
  await marco.locator('#view-3d').click();
  await expect(marco.locator('#view-3d')).toHaveAttribute('aria-pressed', 'true');
  await expect(marco.locator('#graph3d')).toBeVisible();
  await expect(marco.locator('#graph')).toBeHidden();

  // la vista de agentes queda, sin la tarjeta del gasto en IA (sus claves serían del marco)
  await marco.locator('#view-agents').click();
  await expect(marco.locator('#agents')).toBeVisible();
  await expect(marco.locator('#ag-list')).toBeVisible();
  await expect(marco.locator('#ag-spend')).toHaveCount(0);
  await marco.locator('#view-3d').click();
  await expect(marco.locator('#agents')).toBeHidden();

  // todo lo que pidió cumplía las reglas del anfitrión (lecturas a api.github.com con las cabeceras de la lista)
  expect(await page.evaluate(() => window.anfitrion.rechazados)).toEqual([]);
  // el marco no pidió nada salvo a su mismo servidor: GitHub siempre por el anfitrión
  const delMarco = pedidos.filter((p) => p.frame === frame).map((p) => p.url);
  expect(delMarco.length).toBeGreaterThan(0);
  expect(delMarco.filter((u) => !u.startsWith(`${WEB}/`) && !/^(data|blob):/.test(u))).toEqual([]);
  expect(problems).toEqual([]);
});

/** Abre el anfitrión de prueba con `query` (?repo=…, &quality=…), con lo del marco servido como /gb/ en PantherIA, y espera a
    que el marco termine de cargar. Devuelve el marco como locator y como Frame. */
async function abrir(page, query = 'repo=o/r') {
  await page.route(
    (url) => url.origin === WEB && !/^\/(e2e|tools)\//.test(url.pathname),
    async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, headers: { ...res.headers(), ...CABECERAS_GB } });
    },
  );
  await page.goto(`${WEB}/e2e/anfitrion.html?${query}`);
  const marco = page.frameLocator('iframe');
  await expect(marco.locator('#status')).not.toHaveAttribute('data-state', 'loading', { timeout: 20_000 });
  return { marco, frame: page.frames().find((f) => f !== page.mainFrame()) };
}

test('modo anfitrión: los formularios se envían dentro del marco sin allow-forms, y el clic del medio en GitHub se le pide al anfitrión', async ({ page }) => {
  const problems = watch(page);
  const { marco, frame } = await abrir(page);
  await expect(marco.locator('#repo-link')).toHaveText('o/r', { timeout: 20_000 });
  // los submit que recibe la página. Sin allow-forms, el navegador cortaba el envío antes y dejaba un error en la consola:
  // Copiar del prompt del loop y Aplicar del Replay no hacían nada (los dos pasan por el mismo arreglo, en js/host.js)
  await frame.evaluate(() => {
    window.__envios = [];
    document.addEventListener('submit', (e) => window.__envios.push(e.target.id), true);
  });
  const envios = () => frame.evaluate(() => window.__envios);

  // Copiar del prompt del loop: con el botón y con Enter en un campo (el navegador lo vuelve un clic en el botón de envío)
  await marco.locator('#more-btn').click(); // el prompt del loop vive en el menú «Más» (pedido GraphBranch#435)
  await marco.locator('#loop-btn').click();
  await expect(marco.locator('#loop-prompt')).toBeVisible();
  await marco.locator('#lp-copy').click();
  await expect.poll(envios).toEqual(['lp-form']);
  // lo atendió la página: copió, o dejó el texto seleccionado para copiarlo a mano
  await expect.poll(() => frame.evaluate(() => !!document.querySelector('#lp-out').textContent || document.activeElement?.id === 'lp-text')).toBe(true);
  await marco.locator('#lp-repo').press('Enter');
  await expect.poll(envios).toEqual(['lp-form', 'lp-form']);
  await marco.locator('#lp-close').click();
  await expect(marco.locator('#loop-prompt')).toBeHidden();

  // el clic del medio en un enlace de GitHub: como el clic, se le pide al anfitrión (antes no hacía nada)
  const antes = frame.url();
  await marco.locator('#repo-link').click({ button: 'middle' });
  await expect.poll(async () => (await recibidos(page)).filter((m) => m.type === 'open').map((m) => m.url)).toEqual(['https://github.com/o/r']);
  expect(frame.url()).toBe(antes);
  expect(page.context().pages()).toHaveLength(1);
  expect(problems).toEqual([]);
});

test('modo anfitrión en el celular (390×844): «ir al grafo» lleva al grafo dentro del marco, sin pedirle nada al anfitrión', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const problems = watch(page);
  const { marco, frame } = await abrir(page);
  await expect(marco.locator('#to-graph')).toBeVisible();
  await marco.locator('#to-graph').click();
  await expect.poll(() => frame.evaluate(() => location.hash)).toBe('#graph-panel');
  const r = await frame.evaluate(() => ({ foco: document.activeElement?.id, arriba: Math.round(document.querySelector('#graph-panel').getBoundingClientRect().top) }));
  expect(r.foco).toBe('graph-panel');
  expect(r.arriba).toBeLessThanOrEqual(60);
  expect((await recibidos(page)).filter((m) => m.type === 'open')).toEqual([]);
  expect(problems).toEqual([]);
});

test('modo anfitrión: solo el primer ?repo=, sin pestañas, y nada de organizaciones seguidas', async ({ page }) => {
  const problems = watch(page);
  // tres en uno: otro repo y una organización entera (la hoja manda uno solo; un marco con más no podría pasar a otro)
  const { marco } = await abrir(page, 'repo=' + encodeURIComponent('o/r,o/s,org:o'));
  await expect(marco.locator('#repo-link')).toHaveText('o/r', { timeout: 20_000 });
  await page.waitForTimeout(1500); // lo que se pedía al arrancar ya habría salido
  // la lista de repos de una organización (o de un usuario) no se pide: no se sigue ninguna
  const urls = (await recibidos(page)).filter((m) => m.type === 'fetch').map((m) => m.url);
  expect(urls.filter((u) => /\/(orgs|users)\//.test(u))).toEqual([]);
  await expect(marco.locator('#repo-tabs .rt')).toHaveCount(1);
  await expect(marco.locator('#tabs-row')).toBeHidden();
  expect(problems).toEqual([]);
});

test('modo anfitrión con &quality=2d: la vista 2D, el botón 3D deshabilitado con su motivo, sin lienzo 3D ni avisos de nivel', async ({ page }) => {
  const problems = watch(page);
  const { marco } = await abrir(page, 'repo=o/r&quality=2d');
  await expect(marco.locator('#repo-link')).toHaveText('o/r', { timeout: 20_000 });
  await expect(marco.locator('#view-2d')).toHaveAttribute('aria-pressed', 'true');
  await expect(marco.locator('#graph')).toBeVisible();
  await expect(marco.locator('#view-3d')).toBeDisabled();
  await expect(marco.locator('#view-3d')).toHaveAttribute('title', 'El 3D está apagado en este equipo: la última vez no alcanzó la memoria.');
  await expect(marco.locator('#graph3d canvas')).toHaveCount(0);
  expect((await recibidos(page)).filter((m) => m.type === 'quality')).toEqual([]);
  expect(problems).toEqual([]);
});
