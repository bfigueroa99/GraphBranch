/* Lo único que la página ve de la app de escritorio: leer y guardar los tokens de GitHub y de
   GitLab, que el proceso principal guarda cifrados con el llavero del sistema (electron/token.js),
   leer repositorios locales por su id (electron/git.js), consultar un servidor Gerrit (electron/gerrit.js), mandar los textos de la bandeja (electron/tray.js) en su idioma, traer la ventana
   y, si quien la usa lo prende, mandar a Sentry los errores de la página (electron/sentry.js). La página usa
   window.GBDesktop si existe; en la web no está y los tokens siguen en localStorage. */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('GBDesktop', {
  /** El token de `service` ('github', 'gitlab', 'codeberg', 'bitbucket', 'bitbucketdc', el de un Bitbucket propio, 'azure' o 'huggingface') → { token, where }: where es 'keychain' (cifrado con
      el llavero) o 'plain' (el sistema no tiene llavero). */
  getToken: (service = 'github') => ipcRenderer.invoke('token:get', String(service)),
  /** Guarda el token de `service` ('' lo borra) → where. */
  setToken: (token, service = 'github') => ipcRenderer.invoke('token:set', String(token), String(service)),
  /** { show, quit, hiddenTitle, hiddenBody }: los textos del ícono de la bandeja y del aviso al cerrar. */
  setLabels: (labels) => ipcRenderer.send('labels', labels),
  /** Repositorios de esta máquina. La página solo conoce el id de una carpeta elegida por el usuario. */
  git: {
    /** Abre el diálogo del sistema → { id, name }, o null si se canceló. Lanza si no es un repositorio. */
    pick: () => ipcRenderer.invoke('git:pick'),
    branches: (id, marks) => ipcRenderer.invoke('git:branches', String(id), marks !== false),
    log: (id, sha, exclude, n) => ipcRenderer.invoke('git:log', String(id), String(sha), exclude == null ? null : String(exclude), Number(n)),
    isAncestor: (id, a, b) => ipcRenderer.invoke('git:ancestor', String(id), String(a), String(b)),
    /** Cuántos commits tiene `to` por delante y por detrás de `from` → { ahead, behind }. */
    ahead: (id, from, to) => ipcRenderer.invoke('git:ahead', String(id), String(from), String(to)),
    /** La remota que sigue una rama local → { base, ahead, behind }, { base, gone }, { none } o null. */
    upstream: (id, name) => ipcRenderer.invoke('git:upstream', String(id), String(name)),
    /** Los últimos commits que cambiaron una ruta, y quién escribió cada tramo de un archivo. */
    pathLog: (id, sha, file, n) => ipcRenderer.invoke('git:pathLog', String(id), String(sha), String(file), Number(n)),
    blame: (id, sha, file) => ipcRenderer.invoke('git:blame', String(id), String(sha), String(file)),
    files: (id, sha, base) => ipcRenderer.invoke('git:files', String(id), String(sha), base == null ? null : String(base)),
    /** Cuándo cambió por última vez cada archivo → { at: [[ruta, ms]…], before } o null. */
    ages: (id, sha, base) => ipcRenderer.invoke('git:ages', String(id), String(sha), base == null ? null : String(base)),
    /** Lo que la salud del repo cuenta con git: personas, calendario, líneas, stash, carpetas, sin publicar y lenguajes. */
    people: (id, sha) => ipcRenderer.invoke('git:people', String(id), String(sha)),
    year: (id, sha) => ipcRenderer.invoke('git:year', String(id), String(sha)),
    lines: (id, sha) => ipcRenderer.invoke('git:lines', String(id), String(sha)),
    stashes: (id) => ipcRenderer.invoke('git:stashes', String(id)),
    worktrees: (id) => ipcRenderer.invoke('git:worktrees', String(id)),
    unpushed: (id) => ipcRenderer.invoke('git:unpushed', String(id)),
    sizes: (id, sha) => ipcRenderer.invoke('git:sizes', String(id), String(sha)),
    /** Los cambios de un commit frente a su primer padre → { text, truncated } (texto de git diff). */
    diff: (id, sha) => ipcRenderer.invoke('git:diff', String(id), String(sha)),
    codeOwners: (id) => ipcRenderer.invoke('git:codeowners', String(id)),
    /** Empieza (o deja) de vigilar las ramas de esa carpeta; los cambios llegan a onChange(id). */
    watch: (id) => ipcRenderer.invoke('git:watch', String(id)),
    unwatch: (id) => ipcRenderer.invoke('git:unwatch', String(id)),
    onChange: (fn) => {
      const on = (ev, id) => fn(String(id));
      ipcRenderer.on('git:changed', on);
      return () => ipcRenderer.removeListener('git:changed', on);
    },
  },
  /** Avisos a Slack, Discord o Teams: lo manda el proceso principal con la URL guardada de `service`
      ('slack', 'discord', 'teams', 'mattermost', 'googlechat', 'matrix' o 'ntfy'). ev = { repo, kind, title, detail, url } → { ok, status }. */
  webhook: (service, ev) => ipcRenderer.invoke('webhook:send', String(service), ev && typeof ev === 'object' ? ev : {}),
  /** Una consulta de solo lectura a la API de un servidor Gerrit (`host`, ruta `/projects/…` o `/changes/…`): la hace el
      proceso principal, sin credenciales, y solo a un host de internet (electron/gerrit.js) → { status, body }. */
  gerrit: (host, apiPath) => ipcRenderer.invoke('gerrit:get', String(host), String(apiPath)),
  /** El gasto de un servicio de IA (js/spend.js) con la clave guardada: lo consulta el proceso principal. */
  spend: (service, opts) => ipcRenderer.invoke('spend:fetch', String(service), { days: Number(opts?.days) || 30 }),
  /** El reporte de errores opcional (electron/sentry.js): el DSN y el envío quedan en el proceso principal. */
  errors: {
    /** → { available, enabled }: available, si la app tiene un DSN (sin él, Ajustes no lo ofrece). */
    state: () => ipcRenderer.invoke('errors:state'),
    /** Lo prende o lo apaga (lo de fábrica es apagado) → { available, enabled }. */
    set: (on) => ipcRenderer.invoke('errors:set', on === true),
    /** Un error que vio la página, { kind: 'error' | 'rejection', type, message, stack }, con los nombres de repos, ramas y
        autores que conoce, para que el proceso principal los quite antes de mandarlo → { sent }. */
    report: (rec, names) =>
      ipcRenderer.invoke(
        'errors:report',
        { kind: String(rec?.kind || ''), type: String(rec?.type || ''), message: String(rec?.message || ''), stack: String(rec?.stack || '') },
        Array.isArray(names) ? names.slice(0, 5000).map(String) : [],
      ),
  },
  /** Trae la ventana aunque esté en la bandeja (al hacer clic en una notificación). */
  show: () => ipcRenderer.send('show'),
});
