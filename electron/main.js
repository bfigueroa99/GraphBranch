/* Proceso principal de la app de escritorio: abre la misma página que se publica en la web.

   La página se sirve con un protocolo propio (app://graphbranch/) en vez de file://, así tiene un
   origen fijo: el CSP de index.html ('self') funciona igual que en la web, localStorage queda
   aparte del resto del sistema y el contexto es seguro (notificaciones, Wake Lock).

     npm start                         abre la demo o los repositorios que se seguían
     npm start -- --repo=owner/repo    abre ese repositorio (repetido, sigue varios)
     npm start -- --local=/ruta/repo   sigue un repositorio de esta máquina, sin GitHub (repetido, varios)
     npm start -- --api-url=https://host/api/v3   los repos de GitHub salen de un GitHub Enterprise Server
     npm start -- --gitlab-url=https://host   los proyectos de GitLab salen de un GitLab propio
     npm start -- --bitbucket-url=https://host   se pueden seguir repos de un Bitbucket Data Center o Server propio (bitbucketdc:CLAVE/repo)
     npm start -- --forge-url=https://host    se pueden seguir repos de un Forgejo o Gitea propio (forgejo:dueño/repo)
     npm start -- --tv                 entra en modo TV (también --lang=es)

   Cerrar la ventana la esconde en la bandeja del sistema (electron/tray.js) y la app sigue
   revisando los repositorios; para salir del todo está "Salir" en el menú del ícono. */
const { app, BrowserWindow, dialog, ipcMain, nativeTheme, net, protocol, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const local = require('./git');
const token = require('./token');
const webhooks = require('./webhooks');
const pinned = require('./pinned'); // a un servidor elegido por otro, por la IP que se comprobó y no por la que diga el DNS después
const { isCloneLink } = require('./clone-link'); // los de «Clonar o abrir» (ítem 266)
const gerrit = require('./gerrit'); // un servidor Gerrit (ítem 240): lo consulta este proceso, sin credenciales ni red interna
const sentry = require('./sentry'); // el reporte de errores opcional: sin DSN, y mientras no se prenda, no hace nada
const spend = require('../js/spend.js'); // el gasto de los servicios de IA: el mismo código que la web, sin CORS aquí
const tray = require('./tray');

const SCHEME = 'app';
const HOST = 'graphbranch';
const ORIGIN = `${SCHEME}://${HOST}`;
const ROOT = path.join(__dirname, '..');
/** Lo único que se sirve de la carpeta del proyecto: la página, sus estilos y scripts, y las librerías y fuentes. */
const PUBLIC = new Set(['index.html', 'css', 'js', 'vendor']);
/** Permisos que la página usa; los demás se niegan. */
const PERMISSIONS = new Set(['notifications', 'fullscreen', 'pointerLock', 'screen-wake-lock']);
/** Fondo de la ventana mientras carga, igual al --bg de css/styles.css, para que no destelle en blanco. */
const BG = { light: '#eef1ef', dark: '#0a0f0e' };
/** El DSN de Sentry que deja en el paquete quien lo arma (electron/sentry-dsn.txt, fuera del repo: .gitignore); el
    SENTRY_DSN del entorno manda sobre él. Sin ninguno, Ajustes no ofrece mandar informes de errores. */
function sentryDsn() {
  if (process.env.SENTRY_DSN) return process.env.SENTRY_DSN;
  try {
    return fs.readFileSync(path.join(__dirname, 'sentry-dsn.txt'), 'utf8').trim();
  } catch {
    return '';
  }
}

protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
// Con la ventana oculta o minimizada, Chromium espacia los temporizadores de la página a uno por minuto
// después de 5 minutos; así la vista seguiría al día solo cada minuto. Sin esa regla (IntensiveWakeUpThrottling)
// se siguen espaciando a uno por segundo, y la página sigue sabiendo que está oculta: no dibuja y avisa.
app.commandLine.appendSwitch('disable-features', 'IntensiveWakeUpThrottling');
// En Windows, las notificaciones del sistema necesitan el mismo id que el instalador (build.appId en package.json).
if (process.platform === 'win32') app.setAppUserModelId('io.github.bfigueroa99.graphbranch');

/** Responde app://graphbranch/... con el archivo del proyecto, sin salir de PUBLIC. */
async function serve(request) {
  const notFound = () => new Response('Not found', { status: 404 });
  const url = new URL(request.url);
  let rel;
  try {
    rel = path.normalize(decodeURIComponent(url.pathname)).replace(/^[/\\]+/, '') || 'index.html';
  } catch {
    return notFound();
  }
  const file = path.join(ROOT, rel);
  if (url.host !== HOST || !PUBLIC.has(rel.split(/[/\\]/)[0]) || path.relative(ROOT, file).startsWith('..')) return notFound();
  const res = await net.fetch(pathToFileURL(file).toString());
  // con --api-url, --gitlab-url, --forge-url o --bitbucket-url, el host elegido por quien abre la app entra en el CSP (y solo él)
  if (rel === 'index.html' && (API_ARG || GITLAB_ARG || FORGE_ARG || BITBUCKET_ARG)) {
    let html = await res.text();
    if (API_ARG) html = html.replace('connect-src https://api.github.com', `connect-src https://api.github.com ${API_ARG.origin}`);
    const gl = GITLAB_ARG ? ` ${GITLAB_ARG.origin}` : '';
    const fg = FORGE_ARG ? ` ${FORGE_ARG.origin}` : '';
    const bb = BITBUCKET_ARG ? ` ${BITBUCKET_ARG.origin}` : '';
    if (GITLAB_ARG || FORGE_ARG || BITBUCKET_ARG) {
      html = html.replace('https://gitlab.com https://codeberg.org https://api.bitbucket.org https://dev.azure.com', `https://gitlab.com${gl} https://codeberg.org${fg} https://api.bitbucket.org${bb} https://dev.azure.com`); // solo en connect-src: en img-src no va Bitbucket ni Azure
      html = html.replace('img-src \'self\' data: https://avatars.githubusercontent.com https://gitlab.com https://codeberg.org;', `img-src 'self' data: https://avatars.githubusercontent.com https://gitlab.com${gl} https://codeberg.org${fg};`);
    }
    return new Response(html, { status: res.status, headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
  return res;
}

/** --api-url=https://host/api/v3: la dirección de la API de un GitHub Enterprise Server. Solo https y sin
    usuario; otra cosa se ignora. Es lo único que se suma a connect-src del CSP de la página (ver serve). */
function apiUrlArg(argv) {
  for (const arg of argv) {
    const m = /^--api-url=(.+)$/.exec(arg);
    if (!m) continue;
    try {
      const u = new URL(m[1]);
      if (u.protocol === 'https:' && !u.username && !u.password) return { url: (u.origin + u.pathname).replace(/\/+$/, ''), origin: u.origin };
    } catch {
      /* no es una URL: se ignora */
    }
    console.error(`--api-url=${m[1]}: tiene que ser una URL https`);
  }
  return null;
}
const API_ARG = apiUrlArg(process.argv);

/** --gitlab-url=https://host: la dirección de un GitLab propio. Mismas reglas que --api-url. */
function gitlabUrlArg(argv) {
  for (const arg of argv) {
    const m = /^--gitlab-url=(.+)$/.exec(arg);
    if (!m) continue;
    try {
      const u = new URL(m[1]);
      if (u.protocol === 'https:' && !u.username && !u.password) return { url: (u.origin + u.pathname).replace(/\/+$/, ''), origin: u.origin };
    } catch {
      /* no es una URL: se ignora */
    }
    console.error(`--gitlab-url=${m[1]}: tiene que ser una URL https`);
  }
  return null;
}
const GITLAB_ARG = gitlabUrlArg(process.argv);

/** --forge-url=https://host: la dirección de un Forgejo o Gitea propio. Mismas reglas que --gitlab-url. */
function forgeUrlArg(argv) {
  for (const arg of argv) {
    const m = /^--forge-url=(.+)$/.exec(arg);
    if (!m) continue;
    try {
      const u = new URL(m[1]);
      if (u.protocol === 'https:' && !u.username && !u.password) return { url: (u.origin + u.pathname).replace(/\/+$/, ''), origin: u.origin };
    } catch {
      /* no es una URL: se ignora */
    }
    console.error(`--forge-url=${m[1]}: tiene que ser una URL https`);
  }
  return null;
}
const FORGE_ARG = forgeUrlArg(process.argv);

/** --bitbucket-url=https://host: la dirección de un Bitbucket Data Center o Server propio. Mismas reglas que --gitlab-url; solo entra a connect-src (sin avatares). */
function bitbucketUrlArg(argv) {
  for (const arg of argv) {
    const m = /^--bitbucket-url=(.+)$/.exec(arg);
    if (!m) continue;
    try {
      const u = new URL(m[1]);
      if (u.protocol === 'https:' && !u.username && !u.password) return { url: (u.origin + u.pathname).replace(/\/+$/, ''), origin: u.origin };
    } catch {
      /* no es una URL: se ignora */
    }
    console.error(`--bitbucket-url=${m[1]}: tiene que ser una URL https`);
  }
  return null;
}
const BITBUCKET_ARG = bitbucketUrlArg(process.argv);

/** Los argumentos --repo, --api-url, --gitlab-url, --forge-url, --bitbucket-url, --tv y --lang pasan a la página como en la web (?repo=, ?tv=1, ?lang=).
    --repo se puede repetir para seguir varios repos (el primero queda a la vista). */
function startUrl(argv, locals = []) {
  const url = new URL(`${ORIGIN}/index.html`);
  for (const r of locals) url.searchParams.append('repo', `local:${r.id}/${r.name}`);
  for (const arg of argv) {
    const m = /^--(repo|lang|api-url|gitlab-url|forge-url|bitbucket-url)=(.+)$/.exec(arg);
    if (m && (m[1] === 'api-url' || m[1] === 'gitlab-url' || m[1] === 'forge-url' || m[1] === 'bitbucket-url')) continue; // va validado, abajo
    if (m) url.searchParams[m[1] === 'repo' ? 'append' : 'set'](m[1], m[2]);
    else if (arg === '--tv') url.searchParams.set('tv', '1');
  }
  if (API_ARG) url.searchParams.set('api', API_ARG.url);
  if (GITLAB_ARG) url.searchParams.set('gitlab', GITLAB_ARG.url);
  if (FORGE_ARG) url.searchParams.set('forge', FORGE_ARG.url);
  if (BITBUCKET_ARG) url.searchParams.set('bitbucket', BITBUCKET_ARG.url);
  return url.toString();
}

/** Node no sabe que app: es un esquema estándar (su URL.origin da 'null'): se compara esquema y host. */
const isApp = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === SCHEME + ':' && u.host === HOST;
  } catch {
    return false;
  }
};

/** Los enlaces a GitHub (commits, PRs, archivos) se abren en el navegador del sistema; los de «Clonar o abrir», en su programa. */
function openOutside(url) {
  try {
    if (new URL(url).protocol === 'https:' || isCloneLink(url)) shell.openExternal(url).catch(() => {}); // sin el programa instalado
  } catch {
    /* URL inválida: se ignora */
  }
}

/** Las imágenes (PNG y SVG) y los videos que guarda la página (Guardar imagen y grabar el Replay, js/snapshot.js), los commits en
    .csv (js/csv.js, que deja como texto las celdas que serían fórmulas), los hitos en .ics, un commit en .patch, los releases
    en .opml y los textos en .md y .json (la bitácora, el resumen, el diagrama Mermaid) van a la carpeta de descargas sin preguntar, como
    en un navegador, y sin pisar otro con el mismo nombre. Cualquier otra descarga se cancela: la página no tiene por qué bajar nada más. */
function saveDownload(ev, item) {
  const name = item.getFilename();
  if (!item.getURL().startsWith(`blob:${ORIGIN}/`) || !/^[\w.-]+\.(png|svg|webm|mp4|csv|gv|ics|md|json|patch|opml)$/.test(name)) return item.cancel();
  const dir = app.getPath('downloads');
  const ext = path.extname(name);
  let file = path.join(dir, name);
  for (let i = 1; fs.existsSync(file); i++) file = path.join(dir, `${path.basename(name, ext)} (${i})${ext}`);
  item.setSavePath(file);
}

let win = null;
/** Carpetas vigiladas por la página: id -> { stop, n } (cuántas fuentes la miran). Cada cambio llega como 'git:changed'. */
const watching = new Map();
function watchRepo(id) {
  const w = watching.get(id);
  if (w) return void w.n++;
  watching.set(id, { n: 1, stop: local.watch(id, (changed) => win?.webContents.send('git:changed', changed)) });
}
function unwatchRepo(id) {
  const w = watching.get(id);
  if (w && --w.n <= 0) {
    w.stop();
    watching.delete(id);
  }
}
/** Mientras no se pide salir (menú del ícono, Cmd+Q, apagar el equipo), cerrar la ventana solo la esconde. */
let quitting = false;

function showWindow() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/** Los --local=carpeta de la línea de comandos: quien abre la app con ellos las eligió; las que no son un repo se saltan. */
async function localArgs(argv) {
  const out = [];
  for (const arg of argv) {
    const m = /^--local=(.+)$/.exec(arg);
    if (!m) continue;
    try {
      out.push(await local.allow(m[1]));
    } catch (err) {
      console.error(`--local=${m[1]}: ${err.message}`);
    }
  }
  return out;
}

async function createWindow() {
  const locals = await localArgs(process.argv);
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 640,
    minHeight: 480,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? BG.dark : BG.light,
    icon: process.platform === 'linux' ? path.join(__dirname, 'icon.png') : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  win.once('ready-to-show', () => win.show());
  win.on('close', (ev) => {
    if (quitting) return;
    ev.preventDefault();
    win.hide();
    tray.noticeOnce();
  });
  win.on('session-end', () => (quitting = true)); // Windows: el equipo se apaga o se cierra la sesión
  win.on('closed', () => (win = null));

  const { webContents } = win;
  webContents.setWindowOpenHandler(({ url }) => {
    openOutside(url);
    return { action: 'deny' };
  });
  webContents.on('will-navigate', (ev, url) => {
    if (isApp(url)) return;
    ev.preventDefault();
    openOutside(url);
  });
  webContents.on('will-attach-webview', (ev) => ev.preventDefault());
  webContents.on('page-title-updated', (ev, title) => tray.setToolTip(title));

  win.loadURL(startUrl(process.argv, locals));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // abrir la app otra vez trae la ventana, también si estaba en la bandeja
  app.on('second-instance', showWindow);
  app.on('before-quit', () => (quitting = true));

  app.whenReady().then(() => {
    protocol.handle(SCHEME, serve);
    local.init(path.join(app.getPath('userData'), 'local-repos.json'));
    const allow = (permission, url) => PERMISSIONS.has(permission) && isApp(url);
    session.defaultSession.setPermissionRequestHandler((wc, permission, done, details) => done(allow(permission, details.requestingUrl)));
    session.defaultSession.setPermissionCheckHandler((wc, permission, origin) => allow(permission, origin));
    session.defaultSession.on('will-download', saveDownload);
    nativeTheme.on('updated', () => win?.setBackgroundColor(nativeTheme.shouldUseDarkColors ? BG.dark : BG.light));

    // los tokens solo se entregan a la propia página (electron/preload.js), cada uno con su servicio
    const fromApp = (ev, service) => {
      if (!isApp(ev.senderFrame?.url)) throw new Error('origen no permitido');
      if (!token.SERVICES.includes(service)) throw new Error('servicio desconocido');
    };
    ipcMain.handle('token:get', async (ev, service = 'github') => {
      fromApp(ev, service);
      const [value, where] = await Promise.all([token.read(service), token.where()]);
      return { token: value, where };
    });
    ipcMain.handle('token:set', async (ev, value, service = 'github') => {
      fromApp(ev, service);
      // 'github2' guarda las otras cuentas de GitHub juntas: hasta 5 dueños con su token, que GitHub dice que puede
      // llegar a 255 caracteres (unos 1.600 en total)
      if (typeof value !== 'string' || value.length > (service === 'github2' ? 2000 : 1000)) throw new Error('token inválido');
      await token.write(value.trim(), service);
      return token.where();
    });
    // avisos a Slack, Discord y Teams (electron/webhooks.js): la URL no sale del proceso principal
    const testPrefix = app.isPackaged ? '' : process.env.GB_WEBHOOK_TEST_PREFIX || '';
    const pinnedFor = (ses, fetch) => pinned.create({ fetch, resolveProxy: (url) => ses.resolveProxy(url) });
    const webhookFetch = pinnedFor(session.defaultSession, net.fetch);
    ipcMain.handle('webhook:send', async (ev, service, event) => {
      fromApp(ev, service);
      if (!webhooks.SERVICES.includes(service)) throw new Error('servicio desconocido');
      return webhooks.send(service, await token.read(service), event, webhookFetch, testPrefix);
    });
    // un servidor Gerrit (electron/gerrit.js): el host es libre, así que este proceso valida el host y la ruta, mira que
    // el host no sea de la red interna y consulta desde una sesión aparte, en memoria (sin cookies ni caché de la ventana)
    const gerritSession = session.fromPartition('gerrit-anon', { cache: false });
    const gerritBase = app.isPackaged ? '' : process.env.GB_GERRIT_TEST_PREFIX || ''; // un Gerrit de prueba, solo sin empaquetar
    const gerritGet = gerrit.create({ fetch: pinnedFor(gerritSession, (url, opts) => gerritSession.fetch(url, opts)), base: gerritBase });
    ipcMain.handle('gerrit:get', async (ev, host, apiPath) => {
      if (!isApp(ev.senderFrame?.url)) throw new Error('origen no permitido');
      return gerritGet(String(host), String(apiPath));
    });
    // el gasto de los servicios de IA (js/spend.js): la clave no sale del proceso principal y la consulta no choca
    // con CORS. La página pide un servicio y un período; la dirección de cada API la arma spend.request
    ipcMain.handle('spend:fetch', async (ev, service, opts = {}) => {
      fromApp(ev, service);
      if (!spend.SERVICES.includes(service)) throw new Error('servicio desconocido');
      const days = spend.PERIODS.includes(Number(opts?.days)) ? Number(opts.days) : 30;
      const stored = await token.read(service);
      let cfg = { key: stored, days };
      if (service === 'omniroute') {
        let o = {};
        try {
          o = JSON.parse(stored || '{}');
        } catch {
          /* guardado a mano o dañado: como si no hubiera */
        }
        cfg = { key: String(o.key || ''), url: String(o.url || ''), days };
        if (!spend.baseUrl(cfg.url)) return { error: 'shape' };
      } else if (!stored) return { error: 'auth', status: 0 };
      const fetchJson = async (req) => {
        const r = await net.fetch(req.url, { headers: req.headers, signal: AbortSignal.timeout(15_000) });
        let json = null;
        try {
          json = await r.json();
        } catch {
          /* no era JSON: lo dice collect */
        }
        return { status: r.status, json };
      };
      try {
        return await spend.collect(service, cfg, fetchJson);
      } catch (err) {
        return { error: err.kind || 'net', status: err.status || 0 };
      }
    });
    // el reporte de errores opcional (electron/sentry.js): el DSN no sale del proceso principal ni llega a la página;
    // la página solo sabe si hay uno, si está prendido, y manda el error que vio con los nombres que conoce para quitarlos
    const reports = sentry.createReports({
      dsn: sentryDsn(),
      allowLocal: !app.isPackaged, // un Sentry de prueba en esta máquina (http://…@127.0.0.1), solo sin empaquetar
      consentFile: path.join(app.getPath('userData'), 'error-reports.json'),
      fetch: net.fetch,
      process,
      appRoot: ROOT,
      release: process.env.SENTRY_RELEASE || `graphbranch@${app.getVersion()}`,
      environment: process.env.SENTRY_ENVIRONMENT || (app.isPackaged ? 'production' : 'development'),
      os: process.platform,
      runtime: process.versions.electron,
    });
    const fromPage = (ev) => {
      if (!isApp(ev.senderFrame?.url)) throw new Error('origen no permitido');
    };
    ipcMain.handle('errors:state', (ev) => (fromPage(ev), reports.state()));
    ipcMain.handle('errors:set', (ev, on) => (fromPage(ev), reports.set(on === true)));
    ipcMain.handle('errors:report', (ev, rec, names) => (fromPage(ev), reports.report(rec, names)));
    // repositorios locales (electron/git.js): la página trabaja con ids de carpetas que el usuario eligió
    const guard = (fn) => async (ev, ...args) => {
      if (!isApp(ev.senderFrame?.url)) throw new Error('origen no permitido');
      try {
        return await fn(...args);
      } catch (err) {
        throw new Error(`${err.kind || 'git'}: ${err.message}`); // por IPC solo viaja el mensaje: el tipo va delante
      }
    };
    ipcMain.handle('git:pick', guard(async () => {
      const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
      return r.canceled || !r.filePaths[0] ? null : local.allow(r.filePaths[0]);
    }));
    ipcMain.handle('git:branches', guard((id, marks) => local.branches(id, marks !== false)));
    ipcMain.handle('git:log', guard((id, sha, exclude, n) => local.log(id, sha, exclude, n)));
    ipcMain.handle('git:ancestor', guard((id, a, b) => local.isAncestor(id, a, b)));
    ipcMain.handle('git:ahead', guard((id, from, to) => local.ahead(id, from, to)));
    ipcMain.handle('git:upstream', guard((id, name) => local.upstream(id, name)));
    ipcMain.handle('git:pathLog', guard((id, sha, file, n) => local.pathLog(id, sha, file, n)));
    ipcMain.handle('git:blame', guard((id, sha, file) => local.blame(id, sha, file)));
    ipcMain.handle('git:files', guard((id, sha, base) => local.files(id, sha, base)));
    ipcMain.handle('git:ages', guard((id, sha, base) => local.ages(id, sha, base))); // cuándo cambió cada archivo (ítem 241)
    ipcMain.handle('git:people', guard((id, sha) => local.people(id, sha))); // quién sostuvo el proyecto (ítem 352)
    ipcMain.handle('git:year', guard((id, sha) => local.year(id, sha))); // el calendario del año (ítem 353)
    ipcMain.handle('git:lines', guard((id, sha) => local.lines(id, sha))); // líneas por semana (ítem 354)
    ipcMain.handle('git:stashes', guard((id) => local.stashes(id))); // ítem 361
    ipcMain.handle('git:worktrees', guard((id) => local.worktrees(id))); // ítem 362
    ipcMain.handle('git:unpushed', guard((id) => local.unpushed(id))); // ítem 363
    ipcMain.handle('git:sizes', guard((id, sha) => local.sizes(id, sha))); // bytes por extensión, para los lenguajes (ítem 355)
    ipcMain.handle('git:diff', guard((id, sha) => local.diff(id, sha)));
    ipcMain.handle('git:codeowners', guard((id) => local.codeOwners(id))); // el CODEOWNERS de HEAD (ítem 246): solo el id
    ipcMain.handle('git:watch', guard((id) => watchRepo(id)));
    ipcMain.handle('git:unwatch', guard((id) => unwatchRepo(id)));
    // los textos de la bandeja, en el idioma de la página
    ipcMain.on('labels', (ev, labels) => isApp(ev.senderFrame?.url) && tray.setLabels(labels));
    ipcMain.on('show', (ev) => isApp(ev.senderFrame?.url) && showWindow());

    createWindow();
    tray.create(showWindow);
    app.on('activate', showWindow); // macOS: clic en el ícono del Dock
  });

  app.on('window-all-closed', () => process.platform === 'darwin' || app.quit());
}
