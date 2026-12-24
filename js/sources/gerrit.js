/* GraphBranch — fuente de datos en vivo desde un servidor Gerrit (android-review.googlesource.com,
   go-review.googlesource.com, review.opendev.org o uno propio): las ramas, los tags y los commits de un proyecto, y sus
   cambios abiertos como PRs (ítem 240, primera entrega, solo en la app de escritorio).

   Hereda de la fuente de GitHub todo lo que no depende del servicio: el ciclo de sondeo con sus reintentos y su
   espera sin red, la prioridad para traer la historia de las ramas de a poco, la comparación entre ciclos que da
   las actividades (ramas nuevas, movidas y borradas; PRs abiertos, fusionados y cerrados) y la limpieza de commits.
   Cambia:

   - El repo se escribe `gerrit:host/proyecto` (el proyecto puede llevar barras: `platform/frameworks/base`). La
     fuente recibe el host y las carpetas del proyecto en el dueño (`host/platform/frameworks`) y la última parte en el
     nombre.
   - Gerrit da CORS solo si su servidor lo configura (`site.allowOriginRegex`; googlesource no), y su host es libre:
     no cabe en el CSP de la página. Así que la consulta la hace el proceso principal de la app de escritorio
     (`GBDesktop.gerrit`, electron/gerrit.js: sin credenciales, solo la API de lectura y solo hosts de internet). En la
     web la fuente se detiene al empezar, sin consultar nada, con un aviso que lo dice.
   - Cada JSON de Gerrit empieza con `)]}'`, que se quita antes de leerlo.
   - Sin token: lo que se ve sin iniciar sesión. Un proyecto que no existe o que no es público responde 404.
   - Ramas: `branches/` paginada con `n` y `S` (hasta MAX_BRANCHES); la por defecto, de `HEAD`. Tags: `tags/` cada 15
     minutos (los MAX_TAGS primeros por orden alfabético, que es como los da Gerrit); el commit de uno anotado es su
     `object`.
   - Gerrit no tiene una lista de commits: cada commit se pide suelto (`commits/<sha>`, con sus padres) y la historia de
     una rama se recorre desde su cabeza, de a PARALLEL a la vez, sin volver a pedir lo que ya está. Para no cargar al
     servidor, cada historia pedida trae como mucho HISTORY commits y cada ciclo gasta como mucho CYCLE_CALLS consultas.
     En googlesource (`<x>-review.googlesource.com`), la historia de una cabeza sale de su gitiles (`<x>.googlesource.com`,
     `/<proyecto>/+log/<sha>?format=JSON&n=`): una consulta por tanda de hasta `depth` commits, con sus padres (ítem 243),
     y el commit enlaza a su página de gitiles. Si gitiles falla la primera vez, o LOG_STRIKES veces seguidas, se apaga
     para la sesión; un fallo suelto sigue commit a commit en esa llamada (walkLog).
   - Los cambios abiertos son los PRs (`changes/?q=project:"…" status:open`, hasta MAX_CHANGES siguiendo
     `_more_changes`): su número, su asunto, su rama de destino y su dueño. Los CHANGE_BRANCHES de actividad más
     reciente se dibujan además como una rama corta, `change/N`, en su último patchset (`current_revision`, con su
     commit y sus padres de `o=CURRENT_COMMIT`: la misma consulta, sin pedir el commit suelto), que sale del commit de
     la rama de destino sobre el que se subió (ítem 242). Un patchset nuevo mueve la rama; fusionado o abandonado, la
     rama se va. Los que dejan de estar abiertos se miran uno por uno: MERGED es fusionado, ABANDONED cerrado y NEW sigue
     abierto.
   - Sin feed de eventos, checks, despliegues, árbol de archivos, cambios de un commit ni avatares. */
(function (GB) {
  'use strict';
  const { U, i18n } = GB;
  const M = i18n.msg;
  const { ApiError } = GB.GitHubSource;
  const POLL_MS = 60000; // entre ciclos
  const PULLS_MS = 120000; // entre consultas de cambios
  const MARKS_MS = 15 * 60000; // entre consultas de tags
  const PAGE = 100; // ramas por página
  const MAX_BRANCHES = 500;
  const MAX_TAGS = 100;
  const MAX_CHANGES = 200; // cambios abiertos leídos como mucho (de a 50)
  const CHANGE_BRANCHES = 20; // cambios abiertos dibujados como rama, los de actividad más reciente (ítem 242)
  const PARALLEL = 6; // commits sueltos pedidos a la vez
  const HISTORY = 30; // commits como mucho por historia pedida commit a commit
  const LOG_MAX = 100; // commits como mucho por consulta de historia a gitiles (ítem 243)
  const LOG_STRIKES = 3; // fallos seguidos de gitiles que lo apagan para la sesión (o el primero, si nunca respondió)
  const CYCLE_CALLS = 60; // consultas de commits como mucho por ciclo
  const LOADS = 4; // ramas por ciclo que se cargan de la lista de espera
  const WAIT_429 = 60000;
  const FIRST_MS = 1500;
  const BATCH_MS = 4000;
  const HARD = new Set(['rate', 'network', 'auth', 'aborted']);
  const hard = (err) => HARD.has(err?.kind);
  const TERMS = {
    'status.connecting': 'status.connectingGerrit',
    'err.network': 'err.networkForge',
    'err.timeout': 'err.timeoutForge',
  };
  /** Escapa una parte de la ruta, también `!'()*`, que la ruta que acepta el proceso principal no admite sueltos. */
  const enc = (v) => encodeURIComponent(v).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  const HEADS = 'refs/heads/';
  const TAGS = 'refs/tags/';
  const SHA = /^[0-9a-f]{40}$/;
  const PREFIX = ")]}'";
  /** Un nombre de rama o de tag que se puede mostrar: texto, sin controles y de largo razonable. */
  const refName = (s) => (typeof s === 'string' && s.length > 0 && s.length <= 255 && !/[\u0000-\u001f\u007f]/.test(s) ? s : '');
  /** Una fecha de Gerrit (`2026-01-02 03:04:05.000000000`, en UTC) en ISO, o ''. */
  const isoDate = (s) => {
    const m = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?$/.exec(String(s || ''));
    return m ? `${m[1]}T${m[2]}.${(m[3] || '0').padEnd(3, '0').slice(0, 3)}Z` : '';
  };

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  /** Una fecha de gitiles (`Mon Dec 21 07:52:58 2026 -0800`, con su zona) en ISO y en UTC, o ''. Sin `Date.parse`, que
      cada motor lee a su manera. */
  const gitilesDate = (s) => {
    const m = /^[A-Z][a-z]{2} ([A-Z][a-z]{2}) {1,2}(\d{1,2}) (\d\d):(\d\d):(\d\d) (\d{4}) ([+-])(\d\d)(\d\d)$/.exec(String(s || ''));
    const mon = m ? MONTHS.indexOf(m[1]) : -1;
    if (mon < 0) return '';
    const off = (m[7] === '-' ? -1 : 1) * (Number(m[8]) * 60 + Number(m[9])) * 60000;
    const t = Date.UTC(Number(m[6]), mon, Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])) - off;
    return Number.isFinite(t) ? new Date(t).toISOString() : '';
  };

  /** Una respuesta del proceso principal con la forma de la de `fetch` (lo que lee `request`). */
  const asResponse = (r) => {
    const status = Number(r?.status) || 0;
    const body = typeof r?.body === 'string' ? r.body : '';
    return { type: 'basic', status, ok: status >= 200 && status < 300, statusText: '', headers: { get: () => null }, text: async () => body };
  };

  class GerritSource extends GB.GitHubSource {
    /** `owner` es "host/carpetas del proyecto"; `name`, la última parte del proyecto. Sin token. */
    constructor({ owner, name, depth = 40, filter = '', pins = [], marks = true }) {
      super({ owner, name, token: '', depth, filter, pins, marks });
      const [host, ...dirs] = String(owner).split('/');
      this.server = host;
      this.project = [...dirs, String(name)].join('/');
      this.host = 'gerrit';
      this.mode = 'list';
      this.data.repo.url = this.web;
      this.data.repo.host = 'gerrit';
      this.data.repo.private = false;
      this.calls = 0; // consultas de commits de este ciclo
      // la historia por gitiles (ítem 243): solo en googlesource, donde `<x>-review` tiene su gitiles en `<x>`
      const gs = /^([a-z0-9](?:[a-z0-9-]*[a-z0-9])?)-review\.googlesource\.com$/.exec(host);
      this.gitiles = gs ? `https://${gs[1]}.googlesource.com` : null;
      this.logOk = false; // gitiles ya respondió una vez en esta sesión
      this.logFails = 0; // fallos seguidos de gitiles
      // las consultas van por el proceso principal de la app de escritorio, cortadas si la fuente se detiene
      this.fetcher = (url, opts) => this.viaDesktop(url, opts);
      for (const k of ['files', 'commitDiff', 'prDetail', 'commitsByPath', 'fileLog', 'fileBlame', 'codeOwners', 'syncForks', 'syncCodeFrequency', 'syncCommitYear', 'syncHistory', 'syncWanted', 'syncOrigin', 'syncWaiting', 'syncCache', 'syncPages', 'syncPinned', 'syncFunding', 'syncReplies', 'syncDeployStatuses', 'syncScorecard', 'syncDependabot', 'syncCodeScanning', 'syncSecrets', 'syncMilestones', 'syncCiTimes', 'syncLanguages', 'syncStarters', 'syncParents', 'syncSubs', 'syncCommunity', 'syncAdvisories', 'syncDiscussions', 'syncFirstCommits', 'syncPrReviews']) this[k] = null;
    }

    /** ¿Está la app de escritorio para hacer las consultas? */
    static available() {
      return typeof globalThis.GBDesktop?.gerrit === 'function';
    }

    get origin() {
      return `https://${this.server}`;
    }

    /** La búsqueda de cambios del proyecto: Gerrit no tiene otra página del proyecto que sirva sin iniciar sesión. */
    get web() {
      return `${this.origin}/q/project:${enc(this.project)}`;
    }

    get base() {
      return `/projects/${enc(this.project)}`;
    }

    term(key) {
      return TERMS[key] || key;
    }

    /* ---------- HTTP ---------- */

    /** Pide `url` (https://host/ruta) al proceso principal. La espera compite con la señal de `request`: si se corta por
        tiempo o porque la fuente se detuvo, la respuesta que llegue tarde se descarta. */
    async viaDesktop(url, opts = {}) {
      const u = new URL(url);
      const signal = opts.signal;
      if (signal?.aborted) throw new Error('aborted');
      // el proceso principal se niega a un host que no es de internet o a una ruta fuera de la API: es un 403 (que se dice
      // como «no se encontró», fatal al empezar), no una red caída que se reintenta para siempre
      const call = globalThis.GBDesktop.gerrit(u.host, u.pathname + u.search).catch((err) => {
        if (/no permitida|no es de internet/.test(String(err?.message))) return { status: 403, body: '' };
        throw err;
      });
      if (!signal) return asResponse(await call);
      let off;
      const cut = new Promise((resolve, reject) => {
        off = () => reject(new Error('aborted'));
        signal.addEventListener('abort', off, { once: true });
      });
      try {
        return asResponse(await Promise.race([call, cut]));
      } finally {
        signal.removeEventListener('abort', off);
        call.catch(() => {}); // la que llegue tarde no deja un rechazo suelto
      }
    }

    /** Una consulta a la API de Gerrit, desde la raíz del servidor. El cuerpo se lee como texto: sin el prefijo `)]}'`
        es JSON; un error de Gerrit llega como texto plano y no se lee. */
    async api(path, { allow = [] } = {}) {
      const { res, body: text } = await this.request(this.origin + path, { raw: true });
      this.cost++;
      if (allow.includes(res.status)) return { data: null, status: res.status };
      if (!res.ok) throw this.toError(res, text);
      let data;
      try {
        const t = String(text || '');
        data = JSON.parse(t.startsWith(PREFIX) ? t.slice(PREFIX.length) : t);
      } catch {
        data = undefined;
      }
      if (data === undefined || data === null) throw new ApiError(M(this.term('err.network')), { kind: 'network' }); // llegó vacía, cortada o no era JSON
      return { data, status: res.status };
    }

    notFound() {
      return new ApiError(M('err.notFoundGerrit', { repo: this.project, host: this.server }), { status: 404, kind: 'notfound' });
    }

    toError(res, text) {
      if ([401, 403, 404].includes(res.status)) return this.notFound(); // sin sesión, uno privado se ve como inexistente
      if (res.status === 429) return new ApiError(M('err.rateForge'), { status: 429, kind: 'rate', resetAt: Date.now() + WAIT_429 });
      const msg = typeof text === 'string' && !text.startsWith(PREFIX) ? U.firstLine(text).slice(0, 200) : '';
      return new ApiError(msg ? M('err.httpForge', { status: res.status, message: msg }) : M('err.httpNoMessageForge', { status: res.status }), { status: res.status, kind: 'http' });
    }

    nextDelay() {
      this.exhausted = false;
      this.throttled = false;
      return POLL_MS;
    }

    due(name) {
      const period = { pulls: PULLS_MS, marks: MARKS_MS }[name];
      return !!period && Date.now() - (this.lastPoll[name] || 0) >= period - 500;
    }

    /** Ramas que se pueden cargar en este ciclo: LOADS mientras queden consultas de commits del ciclo. */
    restBudget() {
      return this.calls < CYCLE_CALLS ? LOADS : 0;
    }

    /** Las páginas de Gerrit: la de un cambio, y la búsqueda de cambios de una rama o de un commit (sin gitiles,
        Gerrit no tiene una página de commit ni de comparación). */
    link(kind, a, b) {
      const o = this.origin;
      const p = enc(this.project);
      if (kind === 'change') return `${o}/c/${this.project.split('/').map(enc).join('/')}/+/${Number(a)}`;
      if (kind === 'tree' || kind === 'commits') return `${o}/q/project:${p}+branch:${enc(a)}`;
      if (kind === 'commit') return this.gitiles ? `${this.gitiles}/${this.project.split('/').map(enc).join('/')}/+/${a}` : `${o}/q/commit:${a}`;
      if (kind === 'compare') return `${o}/q/commit:${b}`;
      return `${o}/q/project:${p}`;
    }

    /* ---------- sondeo ---------- */

    async poll(initial) {
      if (!GerritSource.available()) throw new ApiError(M('err.gerritDesktop', { repo: `${this.server}/${this.project}` }), { status: 0, kind: 'notfound' }); // en la web: nada que consultar
      this.cost = 0;
      this.bulkCost = 0;
      this.calls = 0;
      this.calm = false;
      const acts = (this.acts = []);
      const reseed = this.reseed;
      const quiet = initial || reseed !== this.reseeded;
      const deadline = Date.now() + (initial ? FIRST_MS : BATCH_MS);
      if (initial) await this.loadRepo();
      if (reseed !== this.reseeded) this.prune();
      const continuing = this.more && !quiet && Date.now() - (this.lastPoll.branches || 0) < POLL_MS;
      // los cambios antes que las ramas: sus patchsets son ramas cortas de la lista (changeHeads)
      if (initial || this.due('pulls')) await this.syncPulls(acts, initial);
      if (!continuing) {
        await this.syncBranchList(acts, quiet);
        this.lastPoll.branches = Date.now();
      }
      await this.fillBacklog(deadline);
      if (this.marks && (initial || this.due('marks'))) await this.syncMarks();
      this.data.mode = this.mode;
      this.reseeded = reseed;
      this.gc();
      this.countPending();
      // que la rama de un cambio aparezca o se vaya ya lo dice su PR (abierto, fusionado, cerrado): sin esos dos avisos;
      // un patchset nuevo sí se cuenta, como force-push (es una enmienda del commit)
      return acts.filter((a) => !(/^change\/\d+$/.test(a?.branch || '') && /^branch-(new|create|delete)/.test(a.kind)));
    }

    /** El proyecto (404 si no existe o no es público) y su rama por defecto (`HEAD`). */
    async loadRepo() {
      const { data: p } = await this.api(this.base);
      const { data: head } = await this.api(`${this.base}/HEAD`, { allow: [404] });
      const def = typeof head === 'string' && head.startsWith(HEADS) ? refName(head.slice(HEADS.length)) : '';
      Object.assign(this.data.repo, {
        owner: this.owner,
        name: this.name,
        defaultBranch: def || null,
        url: this.web,
        private: false,
        description: typeof p?.description === 'string' ? p.description.slice(0, 300) : '',
        sizeKB: null,
      });
    }

    /** Las ramas, de a PAGE (Gerrit sigue mientras la página llega llena), hasta MAX_BRANCHES. `HEAD` y
        `refs/meta/config` vienen en la lista y no son ramas: se dejan después de contar la página. */
    async syncBranchList(acts, quiet) {
      const remote = new Map();
      let full = false;
      for (let skip = 0; skip < MAX_BRANCHES; skip += PAGE) {
        const { data } = await this.api(`${this.base}/branches/?n=${PAGE}&S=${skip}`);
        const page = Array.isArray(data) ? data : [];
        for (const b of page) {
          const name = typeof b?.ref === 'string' && b.ref.startsWith(HEADS) ? refName(b.ref.slice(HEADS.length)) : '';
          if (name && SHA.test(b.revision) && remote.size < MAX_BRANCHES) remote.set(name, { sha: b.revision, protected: false });
        }
        full = page.length >= PAGE;
        if (!full) break;
      }
      // con la lista cortada (un proyecto de Android tiene miles de ramas), la por defecto y las fijadas se piden sueltas
      if (full) {
        const head = this.data.repo.defaultBranch;
        const want = [...new Set([head, ...(head ? [] : ['main', 'master']), ...this.pins])].filter((n) => n && !remote.has(n)).slice(0, 6);
        for (const name of want) {
          const { data } = await this.api(`${this.base}/branches/${enc(name)}`, { allow: [404] });
          if (refName(name) && SHA.test(data?.revision)) remote.set(name, { sha: data.revision, protected: false });
        }
      }
      // los cambios abiertos dibujados como rama (syncPulls los dejó en changeHeads), después de las del proyecto
      for (const [name, s] of this.changeHeads || []) if (!remote.has(name)) remote.set(name, { sha: s, protected: false });
      if (!this.data.repo.defaultBranch || !remote.has(this.data.repo.defaultBranch)) {
        const names = [...remote.keys()].filter((n) => !this.changeHeads?.has(n)).sort(); // un cambio nunca es la por defecto
        this.data.repo.defaultBranch = ['main', 'master'].find((n) => remote.has(n)) || names[0] || this.data.repo.defaultBranch;
      }
      await this.applyBranchList(acts, quiet, remote);
      this.data.totalExact = !full;
    }

    /** Tags (commit -> nombres): una consulta cada 15 minutos. Si falla (sin permiso) el grafo sigue sin ellos. */
    async syncMarks() {
      this.lastPoll.marks = Date.now();
      let data;
      try {
        ({ data } = await this.api(`${this.base}/tags/?n=${MAX_TAGS}`));
      } catch (err) {
        if (hard(err)) throw err;
        return;
      }
      if (!Array.isArray(data)) return;
      const byCommit = new Map();
      for (const t of data) {
        const name = typeof t?.ref === 'string' && t.ref.startsWith(TAGS) ? refName(t.ref.slice(TAGS.length)) : '';
        const sha = SHA.test(t?.object) ? t.object : t?.revision; // anotado: el commit es `object`
        if (!name || !SHA.test(sha)) continue;
        (byCommit.get(sha) || byCommit.set(sha, []).get(sha)).push(name);
      }
      this.data.tags = byCommit;
      this.data.tagsMore = data.length >= MAX_TAGS;
    }

    /* ---------- commits ---------- */

    /** Un commit suelto, con sus padres; null si Gerrit no lo da (o se acabaron las consultas del ciclo). */
    async commit(sha) {
      if (this.calls >= CYCLE_CALLS) return null;
      this.calls++;
      try {
        const { data } = await this.api(`${this.base}/commits/${sha}`, { allow: [404, 422] });
        return data && typeof data === 'object' ? { ...data, commit: sha } : null; // a veces sin `commit`: vale el pedido
      } catch (err) {
        if (hard(err)) throw err;
        return null;
      }
    }

    /** Recorre la historia desde `heads` pidiendo de a PARALLEL los commits que faltan, hasta `n` nuevos. `added`
        recibe los que entraron. */
    async walk(heads, n, added = null) {
      const { commits } = this.data;
      const seen = new Set();
      const frontier = heads.filter((s) => SHA.test(s) && !commits.has(s) && !seen.has(s) && seen.add(s));
      let got = 0;
      while (frontier.length && got < n && this.calls < CYCLE_CALLS) {
        const batch = frontier.splice(0, Math.min(PARALLEL, n - got));
        const list = await Promise.all(batch.map((s) => this.commit(s)));
        for (const c of list) {
          if (!c || !this.addCommit(c)) continue;
          got++;
          added?.add(c.commit);
          for (const p of Array.isArray(c.parents) ? c.parents : []) {
            const s = p?.commit;
            if (SHA.test(s) && !commits.has(s) && !seen.has(s)) {
              seen.add(s);
              frontier.push(s);
            }
          }
        }
      }
      return got;
    }

    /** La historia desde `head` en una sola consulta a gitiles (`/<proyecto>/+log/<sha>?format=JSON&n=`), con los padres
        de cada commit; `added` recibe los que entraron. Devuelve cuántos entraron, o -1 si no se pudo usar gitiles: sin
        gitiles, sin consultas en el ciclo, o un fallo (no 2xx, un rechazo del proceso principal, algo que no es su JSON),
        y quien la llama sigue commit a commit; también si el log no trae la cabeza pedida. Solo un corte de la fuente o la cuota se propagan. gitiles se apaga para
        la sesión si falla la primera vez o LOG_STRIKES veces seguidas: un 404 suelto (un commit que gitiles todavía no
        replicó) no lo apaga. */
    async walkLog(head, n, added = null) {
      if (!this.gitiles || !SHA.test(head) || this.calls >= CYCLE_CALLS) return -1;
      this.calls++;
      const url = `${this.gitiles}/${this.project.split('/').map(enc).join('/')}/+log/${head}?format=JSON&n=${Math.max(1, Math.min(LOG_MAX, n))}`;
      let data = null;
      try {
        const { res, body } = await this.request(url, { raw: true });
        this.cost++;
        if (res.status === 429) throw this.toError(res, body);
        if (res.ok) {
          const t = String(body || '');
          try {
            data = JSON.parse(t.startsWith(PREFIX) ? t.slice(PREFIX.length) : t);
          } catch {
            data = null;
          }
        }
      } catch (err) {
        if (err?.kind === 'aborted' || err?.kind === 'rate') throw err;
        data = null;
      }
      // un log que no trae la cabeza pedida (vacío, o con ids que no son SHA) tampoco es la historia: falla igual
      if (!Array.isArray(data?.log) || !data.log.some((c) => c?.commit === head)) {
        this.logFails++;
        if (!this.logOk || this.logFails >= LOG_STRIKES) this.gitiles = null;
        return -1;
      }
      this.logOk = true;
      this.logFails = 0;
      let got = 0;
      for (const c of data.log) {
        if (!SHA.test(c?.commit) || this.data.commits.has(c.commit)) continue;
        const parents = (Array.isArray(c.parents) ? c.parents : []).filter((p) => SHA.test(p)).map((p) => ({ commit: p }));
        const name = typeof c.author?.name === 'string' ? c.author.name : '';
        const date = gitilesDate(c.committer?.time) || gitilesDate(c.author?.time);
        // a la forma de un commit de la API de Gerrit, la que lee addCommit
        const g = { commit: c.commit, parents, author: { name, date: '' }, committer: { date: '' }, message: typeof c.message === 'string' ? c.message : '' };
        if (!this.addCommit(g, { author: gitilesDate(c.author?.time) || date, committer: date })) continue;
        got++;
        added?.add(c.commit);
      }
      return got;
    }

    /** La historia de una cabeza (lo que piden fillBacklog y ensureHistory): por gitiles si lo hay, si no commit a commit. */
    async fetchBranch(sha) {
      if (!SHA.test(sha)) return null;
      if (!this.data.commits.has(sha) && (await this.walkLog(sha, this.depth)) < 0) await this.walk([sha], Math.min(this.depth, HISTORY));
      return this.data.commits.has(sha) ? sha : null;
    }

    /** Una rama cuya historia no se pidió porque se acabaron las consultas del ciclo no está perdida: sigue en la lista
        de espera para el ciclo siguiente (la de GitHub la marcaría `miss` hasta que su cabeza se moviera). */
    settle(name) {
      const e = this.known.get(name);
      if (e?.sha && !this.data.commits.has(e.sha) && this.calls >= CYCLE_CALLS) return;
      super.settle(name);
    }

    /** Pasa un commit de Gerrit a la forma que entiende la fuente de GitHub. */
    addCommit(c, iso = null) {
      if (!SHA.test(c?.commit)) return false;
      const name = typeof c.author?.name === 'string' ? c.author.name.slice(0, 100) : '';
      // `iso`: las fechas ya leídas (las de gitiles, que vienen en otro formato)
      const date = iso ? iso.committer : isoDate(c.committer?.date) || isoDate(c.author?.date);
      const message = typeof c.message === 'string' && c.message ? c.message : typeof c.subject === 'string' ? c.subject : '';
      return super.addCommit({
        sha: c.commit,
        parents: (Array.isArray(c.parents) ? c.parents : []).filter((p) => SHA.test(p?.commit)).map((p) => ({ sha: p.commit })),
        html_url: this.link('commit', c.commit),
        commit: { message, author: { name, date: (iso ? iso.author : isoDate(c.author?.date)) || date }, committer: { date } },
        author: { login: name || null, avatar_url: null },
      });
    }

    /** «Cargar más» de la ficha de una rama: la tanda siguiente desde donde se cortó lo cargado. */
    async loadMore(name) {
      const b = this.data.branches.get(name);
      const from = b && U.historyCut(this.data.commits, b.sha);
      if (!from) return 0;
      const added = new Set();
      const spent = this.calls; // «Cargar más» tiene su propia tanda: no gasta ni libera las del ciclo
      this.calls = 0;
      try {
        if ((await this.walkLog(from, this.depth, added)) < 0) await this.walk([from], Math.min(this.depth, HISTORY), added);
      } finally {
        this.calls = spent;
      }
      if (!added.size) throw new Error('No se pudo traer la historia desde ' + from);
      for (const sha of added) this.kept.add(sha);
      if (this.running) this.emit('update', { activities: [], initial: false, calm: true });
      return added.size;
    }

    branchCreated(name, sha) {
      const a = super.branchCreated(name, sha);
      a.url = this.link('tree', name);
      return a;
    }

    /** Una rama que se movió, con lo cargado (Gerrit no compara dos commits): si la cabeza anterior está en la historia
        nueva es un push; si la historia nueva llega entera a su raíz sin pasar por ella, un force-push; si se corta
        antes, se cuenta como push de lo que se ve. */
    async branchMoved(name, from, to) {
      const { commits } = this.data;
      const head = commits.get(to);
      const now = U.ancestors(commits, to).set;
      const force = !now.has(from) && !U.historyCut(commits, to);
      const before = now.has(from) ? U.ancestors(commits, from).set : new Set();
      const n = Math.max(1, [...now].filter((s) => !before.has(s)).length);
      const base = { branch: name, sha: to, actor: this.authorOf(to), detail: head ? U.firstLine(head.message) : '' };
      if (force) return this.activity('force', { ...base, was: from, title: M('act.force', { name }), detail: M('act.forceDetail', { sha: U.shortSha(to) }), url: this.link('commits', name) });
      if (head && head.parents.length > 1) return this.activity('merge', { ...base, title: M('act.merge', { name }), url: head.url });
      return this.activity('push', { ...base, title: M('act.pushNew', { n, name }), url: n > 1 ? this.link('commits', name) : head?.url });
    }

    /* ---------- cambios (los PRs de Gerrit) ---------- */

    person(a) {
      const name = typeof a?.name === 'string' ? a.name.slice(0, 100) : typeof a?.username === 'string' ? a.username.slice(0, 100) : '';
      return name ? { login: typeof a?.username === 'string' ? a.username.slice(0, 100) : name, name, avatar: null } : null;
    }

    mapPull(c) {
      const n = Number(c._number);
      return {
        reviewers: [],
        number: n,
        title: typeof c.subject === 'string' ? c.subject : '',
        head: `change/${n}`,
        base: refName(c.branch),
        sameRepo: !!this.changeHeads?.has(`change/${n}`), // dibujado como rama: el grafo lo une a su punta
        url: this.link('change', n),
        draft: c.work_in_progress === true,
        user: this.person(c.owner),
        createdAt: Date.parse(isoDate(c.created)) || Date.now(),
      };
    }

    async syncPulls(acts, initial) {
      const q = `project:"${this.project}" status:open`;
      const list = [];
      for (let skip = 0; skip < MAX_CHANGES; skip += 50) {
        const { data } = await this.api(`/changes/?q=${enc(q)}&n=50&S=${skip}&o=DETAILED_ACCOUNTS&o=CURRENT_REVISION&o=CURRENT_COMMIT`);
        const page = Array.isArray(data) ? data : [];
        for (const c of page) if (Number.isInteger(c?._number) && c._number > 0 && (!c.project || c.project === this.project)) list.push(c);
        if (!page.at(-1)?._more_changes) break;
      }
      this.lastPoll.pulls = Date.now();
      await this.changeBranches(list);
      await this.applyPulls(acts, initial, list.map((c) => this.mapPull(c)), null);
    }

    /** Los CHANGE_BRANCHES cambios de actividad más reciente (Gerrit los da así ordenados), como ramas `change/N` en su
        último patchset. Su commit llega con la lista; sus padres que falten (el commit de la rama de destino sobre el que
        se subió) se piden con las consultas del ciclo. Un cambio sin patchset legible no se dibuja. */
    async changeBranches(list) {
      const heads = new Map();
      const parents = [];
      for (const c of list) {
        if (heads.size >= CHANGE_BRANCHES) break;
        if (!this.wanted(`change/${Number(c._number)}`)) continue; // con un filtro de ramas que no la deja, queda como PR solo
        const rev = c.current_revision;
        const commit = SHA.test(rev) ? c.revisions?.[rev]?.commit : null;
        if (!commit || typeof commit !== 'object') continue;
        if (!this.data.commits.has(rev) && !this.addCommit({ ...commit, commit: rev })) continue;
        heads.set(`change/${Number(c._number)}`, rev);
        for (const p of Array.isArray(commit.parents) ? commit.parents : []) if (SHA.test(p?.commit) && !this.data.commits.has(p.commit)) parents.push(p.commit);
      }
      this.changeHeads = heads;
      if (parents.length) await this.walk([...new Set(parents)], Math.min(this.depth, HISTORY));
    }

    /** Qué pasó con los cambios que dejaron de estar entre los abiertos: uno por consulta (son pocos por ciclo). */
    async pullStates(numbers) {
      const out = new Map();
      for (const n of numbers) {
        try {
          const { data: c } = await this.api(`/changes/${enc(this.project)}~${Number(n)}?o=DETAILED_ACCOUNTS`, { allow: [404] });
          if (!c || typeof c.status !== 'string') continue;
          out.set(n, { state: c.status === 'NEW' ? 'open' : 'closed', merged: c.status === 'MERGED', by: null });
        } catch (err) {
          if (hard(err)) throw err;
        }
      }
      return out;
    }

    canEdit() {
      return false;
    }

    diffCheap() {
      return false;
    }
  }

  GB.GerritSource = GerritSource;
})(window.GB);
