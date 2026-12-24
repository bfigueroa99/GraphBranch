/* GraphBranch — fuente de datos en vivo desde gitlab.com (API REST v4), para proyectos públicos.

   Hereda de la fuente de GitHub todo lo que no depende del servicio: el ciclo de sondeo con sus
   reintentos y su espera sin red, la prioridad para traer la historia de las ramas de a poco, la
   comparación entre ciclos que da las actividades (ramas nuevas, movidas, borradas; MRs abiertas,
   fusionadas y cerradas) y la limpieza de commits. Cambia lo propio de GitLab:

   - Las ramas se listan de a 100 por página, las actualizadas más recientemente primero, con ETag.
     Con más de 100, la primera página va en cada ciclo (ahí aparecen las nuevas y las que se
     movieron) y el listado entero, hasta MAX_PAGES, cada FULL_MS (ahí se notan las borradas).
   - La historia sale de comparar dos puntos (`repository/compare`), no del listado de commits:
     gitlab.com le pone un desafío de Cloudflare a ese listado cuando la consulta no lleva token, y
     una página no lo puede resolver. Una rama nueva trae lo suyo desde la rama por defecto; una
     rama que se movió, lo nuevo desde su cabeza anterior; la rama por defecto, sus últimos pasos.
   - Los eventos del proyecto (`/events`: issues, comentarios, tags, aprobaciones) llenan el panel
     como el feed de GitHub: su historial al abrir y lo nuevo cada EVENTS_MS. Los pushes, las ramas y
     las MRs abiertas, fusionadas o cerradas ya los da la comparación entre ciclos: no se repiten.
   - Las merge requests se muestran como en GitLab: MR !12.
   - Un GitLab propio (`webUrl`, de `?gitlab=` o `--gitlab-url=`) cambia solo la dirección: el token
     va a ese host y a ningún otro.
   - Sin token: gitlab.com permite cientos de consultas por minuto desde cada IP, así que el sondeo
     va cada POLL_MS. Con el token de GitLab de Ajustes (permiso read_api) se ven también los
     proyectos privados: va en cada consulta, y solo a gitlab.com. Un proyecto privado sin token
     responde 404, como uno que no existe. */
(function (GB) {
  'use strict';
  const { U, i18n } = GB;
  const M = i18n.msg;
  const { ApiError } = GB.GitHubSource;
  const WEB = 'https://gitlab.com';
  const MILESTONES = 100; // el máximo de una página
  const CLOSES_MS = 5 * 60000; // cada cuánto se vuelve a preguntar qué issues cierra una MR (ítem 301)
  const CLOSES_MAX = 3; // cuántos nombra la ficha; los demás, por su cuenta
  /** Las direcciones de un GitLab: el público o uno propio (`https://gitlab.miempresa.com`, también con una
      ruta si cuelga de una: `https://host/gitlab`). null si no es una URL https o lleva usuario. */
  const endpoints = (webUrl) => {
    if (!webUrl) return { web: WEB, api: WEB + '/api/v4' };
    try {
      const u = new URL(String(webUrl));
      if (u.protocol !== 'https:' || u.username || u.password) return null;
      const web = (u.origin + u.pathname).replace(/\/+$/, '');
      return { web, api: web + '/api/v4' };
    } catch {
      return null;
    }
  };
  const POLL_MS = 15000; // entre ciclos
  const PULLS_MS = 30000; // entre consultas de MRs
  const MARKS_MS = 15 * 60000; // entre consultas de tags
  const EVENTS_MS = 60000; // entre consultas del feed de eventos
  const FULL_MS = 3 * 60000; // entre listados enteros de ramas, con más de 100
  const MAX_PAGES = 10; // ramas listadas como mucho: 1.000, las actualizadas más recientemente
  const TREE_PAGES = 20; // archivos del árbol como mucho: 2.000 (los planetas del modo galaxias)
  const FIRST_MS = 1500;
  const BATCH_MS = 4000;
  const HARD = new Set(['rate', 'network', 'auth', 'aborted']);
  const hard = (err) => HARD.has(err?.kind);
  /** Los textos que nombran a GitHub o a sus PRs, cambiados por los de GitLab. */
  const TERMS = {
    'status.connecting': 'status.connectingGitlab',
    'err.network': 'err.networkGitlab',
    'err.timeout': 'err.timeoutGitlab',
    'act.prOpened': 'act.mrOpened',
    'act.prOpenedDraft': 'act.mrOpenedDraft',
    'act.prMergedInto': 'act.mrMergedInto',
    'act.prClosed': 'act.mrClosed',
    'act.prApproved': 'act.mrApproved',
    'act.commentPr': 'act.commentMr',
  };
  /** Cada parte de una ruta (grupos, ramas con "/") escapada por separado: las barras quedan. */
  const segs = (path) => String(path).split('/').map(encodeURIComponent).join('/');

  const CI_MAX = 6; // ramas (por defecto, fijadas, de una MR) cuyo pipeline se pregunta por ciclo
  const CI_REST = 2; // y, además, ramas del resto por ciclo,
  const CI_REST_TOP = 20; // entre las 20 más recientes del listado
  /** El estado de un pipeline de GitLab en uno de tres ('success', 'failure', 'pending'); 'skipped' y 'manual' no cuentan. */
  const pipelineState = (s) => {
    if (s === 'success') return 'success';
    if (s === 'failed' || s === 'canceled' || s === 'canceling') return 'failure';
    if (!s || s === 'skipped' || s === 'manual') return null;
    return 'pending';
  };

  /** Los merge trains (ítem 248): `GET /merge_trains?scope=active&sort=asc` da una MR por fila, de todos los trenes del
      proyecto y sin decir su lugar; ordenadas por `id`, el lugar es el orden entre las de su misma rama de destino (lo dice
      la documentación). Devuelve `iid -> { position, state, eta }`, con el puesto desde 1 y el estado en los de la cola de
      fusión de GitHub, que ya tienen texto: su pipeline en verde es «listo», en rojo «no se puede fusionar», en curso
      «esperando los checks» y, sin pipeline, «en espera». */
  const trainsOf = (list) => {
    const out = new Map();
    const seats = new Map(); // rama de destino -> cuántas MRs van
    const cars = (Array.isArray(list) ? list : []).filter((c) => Number.isInteger(c?.id) && Number.isInteger(c.merge_request?.iid) && !c.merged_at).sort((a, b) => a.id - b.id);
    for (const c of cars) {
      const seat = (seats.get(c.target_branch) || 0) + 1;
      seats.set(c.target_branch, seat);
      const ci = c.status === 'stale' ? null : pipelineState(c.pipeline?.status); // stale: el pipeline es de antes de que cambiara el tren
      out.set(c.merge_request.iid, { position: seat, state: { success: 'MERGEABLE', failure: 'UNMERGEABLE', pending: 'AWAITING_CHECKS' }[ci] || 'QUEUED', eta: null });
    }
    return out;
  };

  class GitLabSource extends GB.GitHubSource {
    /** `path`: grupo(s) y proyecto, como en su URL (`gitlab-org/gitlab-runner`, `grupo/sub/proyecto`).
        `token`: el de GitLab. No va en `this.token`, que es el de GitHub y decide cosas de GitHub. */
    constructor({ path, token = '', depth = 40, filter = '', pins = [], webUrl = '', avatars = false, marks = true }) {
      const cut = path.lastIndexOf('/');
      super({ owner: path.slice(0, cut), name: path.slice(cut + 1), token: '', depth, filter, pins, marks });
      this.host = 'gitlab';
      this.ep = endpoints(webUrl) || endpoints(''); // una dirección que no sea https no se usa: queda gitlab.com
      this.path = path;
      this.gitlabToken = token;
      this.avatars = avatars; // los de un GitLab propio, solo si el CSP nombra su host en img-src (escritorio)
      this.mode = 'list';
      this.data.repo.url = `${this.ep.web}/${segs(path)}`;
      this.data.repo.host = 'gitlab';
      this.fullAt = 0; // último listado entero de ramas
      this.paged = false; // tiene más de 100 ramas
      this.prevHead = new Map(); // cabeza nueva -> la anterior de esa rama: de ahí se pide lo nuevo
    }

    get base() {
      return `/projects/${encodeURIComponent(this.path)}`;
    }

    term(key) {
      return TERMS[key] || key;
    }

    /** Las páginas de GitLab de una rama, un commit, una comparación o un archivo. */
    link(kind, a, b) {
      const u = this.data.repo.url;
      if (kind === 'tree') return `${u}/-/tree/${segs(a)}`;
      if (kind === 'commits') return `${u}/-/commits/${segs(a)}`;
      if (kind === 'commit') return `${u}/-/commit/${a}`;
      if (kind === 'compare') return `${u}/-/compare/${a}...${b}`;
      return `${u}/-/blob/${a}/${segs(b)}`;
    }

    /* ---------- HTTP ---------- */

    async api(path, { cacheKey = null, allow = [] } = {}) {
      const headers = {};
      if (this.gitlabToken) headers.Authorization = `Bearer ${this.gitlabToken}`;
      const cached = cacheKey ? this.etags.get(cacheKey) : null;
      if (cached) headers['If-None-Match'] = cached.etag;
      const { res, body } = await this.request(this.ep.api + path, { headers, cache: 'no-store' });
      this.cost++;
      if (res.status === 304 && cached) return { data: cached.data, fresh: false, headers: res.headers };
      if (allow.includes(res.status)) return { data: null, fresh: true, status: res.status, headers: res.headers };
      if (!res.ok) throw this.toError(res, body);
      const etag = res.headers.get('ETag');
      if (cacheKey && etag) this.etags.set(cacheKey, { etag, data: body });
      return { data: body, fresh: true, headers: res.headers };
    }

    notFound() {
      return new ApiError(M('err.notFoundGitlab', { repo: this.path }), { status: 404, kind: 'notfound' });
    }

    toError(res, body) {
      const msg = typeof body?.message === 'string' ? body.message : typeof body?.error === 'string' ? body.error : res.statusText || '';
      if (res.status === 404) return this.notFound();
      // un token que no existe o venció (401), o sin el permiso read_api (403 insufficient_scope)
      if (res.status === 401 || (res.status === 403 && body?.error === 'insufficient_scope')) {
        return new ApiError(M('err.authGitlab'), { status: res.status, kind: 'auth' });
      }
      // demasiadas consultas: GitLab no deja leer cuándo se renueva su cuota, se espera un minuto
      if (res.status === 429) return new ApiError(M('err.rateGitlab'), { status: 429, kind: 'rate', resetAt: Date.now() + 60000 });
      return new ApiError(msg ? M('err.httpGitlab', { status: res.status, message: msg }) : M('err.httpNoMessageGitlab', { status: res.status }), {
        status: res.status,
        kind: 'http',
      });
    }

    /** GitLab no deja leer su cuota desde la página (no expone esos encabezados): un ritmo fijo, holgado. */
    nextDelay() {
      this.exhausted = false;
      this.throttled = false;
      return POLL_MS;
    }

    due(name) {
      const period = { pulls: PULLS_MS, events: EVENTS_MS, marks: MARKS_MS }[name];
      return !!period && Date.now() - (this.lastPoll[name] || 0) >= period - 500;
    }

    /** Historias de rama por ciclo, repartidas entre los proyectos de GitLab que se siguen a la vez. */
    restBudget() {
      return Math.max(1, Math.floor(40 / Math.max(1, this.share || 1)));
    }

    /* ---------- sondeo ---------- */

    async poll(initial) {
      this.cost = 0;
      this.bulkCost = 0;
      this.calm = false;
      const acts = (this.acts = []);
      const reseed = this.reseed;
      const quiet = initial || reseed !== this.reseeded;
      const deadline = Date.now() + (initial ? FIRST_MS : BATCH_MS);
      if (initial) await this.loadRepo();
      if (reseed !== this.reseeded) this.prune();
      await this.syncBranchList(acts, quiet);
      if (initial || this.due('pulls')) await this.syncPulls(acts, initial);
      if (initial || this.due('events')) await this.syncGitlabEvents(acts, initial);
      if (this.marks && (initial || this.due('marks'))) await this.syncMarks();
      const before = this.cost;
      await this.fillBacklog(deadline);
      this.bulkCost += this.cost - before;
      await this.syncCiGitlab(acts, quiet);
      this.data.mode = this.mode;
      this.reseeded = reseed;
      this.gc();
      this.countPending();
      return acts;
    }

    /** El estado del último pipeline de la cabeza de la rama por defecto, las fijadas y las de una MR abierta
        (`/pipelines?ref=`, una consulta por rama que se movió, como mucho CI_MAX por ciclo), en el mismo
        `data.ci` que usa GitHub. Después, y con su propio tope (CI_REST por ciclo), las 20 ramas más
        recientes del resto, para que no queden sin marca. Un proyecto privado sin token ni se pregunta; sin pipelines (403/404) se
        deja de preguntar. Un pipeline de otro commit que la cabeza no cuenta: se vuelve a preguntar luego. */
    async syncCiGitlab(acts, quiet) {
      if (this.noCi || (this.data.repo.private && !this.gitlabToken)) return;
      const { branches, repo } = this.data;
      const heads = [...this.data.pulls.values()].filter((p) => p.sameRepo !== false && p.state !== 'merged').map((p) => p.head);
      let left = CI_MAX;
      const first = new Set([repo.defaultBranch, ...this.pins, ...heads]);
      const rest = [...branches.keys()].filter((n) => !first.has(n)).slice(0, CI_REST_TOP);
      let more = CI_REST;
      for (const name of [...first, ...rest]) {
        const sha = branches.get(name)?.sha;
        if (!sha || this.ciSha.get(name) === sha) continue;
        if (first.has(name) ? left-- <= 0 : more-- <= 0) { if (first.has(name)) continue; break; }
        const res = await this.api(`${this.base}/pipelines?ref=${encodeURIComponent(name)}&per_page=1&order_by=id&sort=desc`, { allow: [403, 404] });
        if (!res.data) {
          this.noCi = true;
          return;
        }
        const last = res.data[0];
        const state = last && last.sha === sha ? pipelineState(last.status) : null;
        if (!last || (last.sha === sha && state !== 'pending')) this.ciSha.set(name, sha); // uno en curso o de otro commit: se vuelve a preguntar
        this.setCi(name, state, acts, quiet);
      }
    }

    async loadRepo() {
      const { data: p } = await this.api(this.base);
      const path = p.path_with_namespace || this.path;
      const cut = path.lastIndexOf('/');
      Object.assign(this.data.repo, {
        owner: path.slice(0, cut),
        name: path.slice(cut + 1),
        defaultBranch: p.default_branch || null,
        url: p.web_url || `${this.ep.web}/${segs(path)}`,
        private: !!p.visibility && p.visibility !== 'public',
        description: p.description || '',
        topics: GB.GitHubSource.health.topicsOf(p.topics, (x) => `${this.ep.web}/explore/projects/topics/${x}?sort=stars_desc`),
        openIssues: Number.isFinite(p.open_issues_count) ? p.open_issues_count : null, // falta si el proyecto no tiene issues
        stars: Number.isFinite(p.star_count) ? p.star_count : null,
        forks: Number.isFinite(p.forks_count) ? p.forks_count : null,
      });
      // OpenSSF Scorecard (ítem 225) solo se consulta de un proyecto que se sabe público: el que GitLab dice público o, si
      // la respuesta no trae la visibilidad, el que se pudo leer sin token (gitlab.com esconde los privados y los internos
      // tras un 404 a quien no inició sesión). Con token y sin visibilidad, podría ser privado: no se consulta.
      this.hasTrains = p.merge_trains_enabled === true; // ítem 248: sin trenes, no se pregunta por ellos
      this.publicProject = p.visibility === 'public' || (!p.visibility && !this.gitlabToken);
    }

    /** El proyecto que se le pregunta a OpenSSF Scorecard (`gitlab.com/grupo/proyecto`, ya escapado), o null si no se
        consulta: solo uno público de gitlab.com (un GitLab propio no está en Scorecard), ya cargado, y con la ruta que da
        su API (Scorecard distingue mayúsculas). Uno de un subgrupo tampoco: la ruta de Scorecard es
        `/projects/{plataforma}/{dueño}/{repo}`, un segmento cada uno, y no tiene dónde preguntarse (ver `syncScorecard`). */
    scorecardProject() {
      const { owner, name } = this.data.repo;
      if (!this.scorecardPublic() || !owner || owner.includes('/')) return null;
      return 'gitlab.com/' + encodeURIComponent(owner) + '/' + encodeURIComponent(name);
    }

    scorecardPublic() {
      return this.ep.web === WEB && this.publicProject === true;
    }

    /** El puntaje de OpenSSF Scorecard (ítem 225), como el de GitHub: una consulta al abrir la salud y una sola por pestaña.
        De un proyecto público de gitlab.com en un subgrupo, que la API de Scorecard no da, la salud lo dice sin consultar
        (devuelve true la primera vez, para que el panel se vuelva a dibujar con el aviso). */
    syncScorecard() {
      const { owner } = this.data.repo;
      if (this.scorecardPublic() && owner && owner.includes('/')) {
        if (this.data.scorecard) return Promise.resolve(false);
        this.data.scorecard = { state: 'subgroup' };
        return Promise.resolve(true);
      }
      return super.syncScorecard();
    }

    /** Una página de ramas, las actualizadas más recientemente primero. */
    async branchPage(page) {
      const res = await this.api(`${this.base}/repository/branches?per_page=100&sort=updated_desc&page=${page}`, { cacheKey: 'branches:' + page });
      const next = Number(res.headers?.get('X-Next-Page')) || (/rel="next"/.test(res.headers?.get('Link') || '') ? page + 1 : 0);
      return { list: res.data || [], next, total: Number(res.headers?.get('X-Total')) || 0 };
    }

    async syncBranchList(acts, quiet) {
      const first = await this.branchPage(1);
      this.paged = !!first.next;
      const entry = (b) => [b.name, { sha: b.commit?.id, protected: !!b.protected }];
      let remote;
      let total = first.list.length;
      if (!this.paged) remote = new Map(first.list.map(entry));
      else if (quiet || !this.fullAt || Date.now() - this.fullAt >= FULL_MS) {
        // el listado entero (hasta MAX_PAGES): con él se notan las ramas borradas
        const list = [...first.list];
        let next = first.next;
        for (let page = 2; next && page <= MAX_PAGES; page++) {
          const res = await this.branchPage(page);
          list.push(...res.list);
          next = res.next;
        }
        remote = new Map(list.map(entry));
        this.fullAt = Date.now();
        total = Math.max(first.total, remote.size);
      } else {
        // entre listados enteros, la primera página: las ramas nuevas y las que se movieron
        remote = new Map(this.remoteHeads);
        for (const b of first.list) remote.set(...entry(b));
        total = Math.max(first.total, remote.size);
      }
      // de dónde viene cada cabeza nueva: lo que falta se pide desde ahí
      this.prevHead.clear();
      for (const [name, info] of remote) {
        const was = this.data.branches.get(name)?.sha || this.remoteHeads.get(name)?.sha;
        if (was && was !== info.sha) this.prevHead.set(info.sha, was);
      }
      await this.applyBranchList(acts, quiet, remote);
      this.data.totalBranches = total;
      this.data.totalExact = !this.paged || remote.size < MAX_PAGES * 100;
    }

    /* ---------- commits ---------- */

    /**
     * Trae la historia que falta de esas cabezas, cada una con una comparación: desde su cabeza
     * anterior (una rama que se movió), desde la rama por defecto (una rama nueva: solo lo suyo) o,
     * para la rama por defecto, sus últimos pasos.
     */
    async ensureHistory(shas) {
      const { commits } = this.data;
      for (const sha of new Set(shas)) if (sha && !commits.has(sha)) await this.fetchBranch(sha);
    }

    /** Trae la historia de una cabeza y devuelve su sha (o null si GitLab no la encuentra). */
    async fetchBranch(sha) {
      const { commits, branches, repo } = this.data;
      const def = branches.get(repo.defaultBranch);
      const from = this.prevHead.get(sha) || (def && def.sha !== sha ? def.sha : null);
      if (from && commits.has(from)) {
        // tres puntos: desde donde se separaron; así una rama nueva trae solo lo suyo
        await this.compare(from, sha, false);
        if (commits.has(sha)) return sha;
      }
      // la rama por defecto, o una que no toca lo ya cargado: sus últimos pasos (o todos, si son
      // menos: cuántos hay lo dice GitLab, así no se pide un `sha~N` que no existe)
      const { data: seq } = await this.api(`${this.base}/repository/commits/${encodeURIComponent(sha)}/sequence?first_parent=true`, { allow: [404] });
      if (!seq) return null; // ese commit ya no existe
      const want = Math.max(2, Math.round(this.depth / 2));
      const n = Math.min(want, Math.max(0, (seq.count || 1) - 1));
      if (n > 0) await this.compare(`${sha}~${n}`, sha, true);
      if (n < want) await this.one(`${sha}~${n}`); // la historia entera cabe: también su primer commit
      return commits.has(sha) ? sha : null;
    }

    /** Un commit suelto (`sha` o `sha~N`); devuelve si existe. */
    async one(ref) {
      const { data } = await this.api(`${this.base}/repository/commits/${encodeURIComponent(ref)}`, { allow: [404] });
      if (data) this.addCommit(data);
      return !!data;
    }

    /** Por delante y por detrás de la rama por defecto, en la ficha de una rama (ítem 343): los commits de `from..to` y los
        de `to..from`, hasta cien de cada lado, en dos consultas. Sin token va por `/compare`, que pesa más (trae el diff):
        el listado de commits, gitlab.com se lo niega a un navegador anónimo. */
    async askAhead(from, to) {
      const count = async (a, b) => {
        const { data } = await this.api(this.gitlabToken ? `${this.base}/repository/commits?ref_name=${encodeURIComponent(`${a}..${b}`)}&per_page=100` : `${this.base}/repository/compare?from=${a}&to=${b}&straight=false`);
        const list = Array.isArray(data) ? data : data?.commits;
        return Math.min(100, list?.length || 0);
      };
      const [ahead, behind] = await Promise.all([count(from, to), count(to, from)]);
      return { ahead, behind, cap: 100 };
    }

    /** Suma los commits de una comparación (con el de la cabeza); null si alguno de los dos no existe. */
    async compare(from, to, straight) {
      const q = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&straight=${straight}`;
      const { data } = await this.api(`${this.base}/repository/compare?${q}`, { allow: [400, 404] });
      if (!data) return null;
      const list = data.commits || [];
      // los más nuevos primero, como mucho el doble de la profundidad (una rama muy larga se corta)
      list.sort((a, b) => Date.parse(b.committed_date) - Date.parse(a.committed_date));
      for (const c of list.slice(0, this.depth * 2)) this.addCommit(c);
      if (data.commit) this.addCommit(data.commit);
      return list.length;
    }

    addCommit(c) {
      if (!c?.id || this.data.commits.has(c.id)) return false;
      this.data.commits.set(c.id, {
        sha: c.id,
        parents: c.parent_ids || [],
        message: c.message || c.title || '',
        author: { name: c.author_name || '', login: null, avatar: null },
        date: Date.parse(c.committed_date || c.authored_date || c.created_at) || Date.now(),
        url: c.web_url || this.link('commit', c.id),
        ...(GB.agents ? { agent: GB.agents.detect({ name: c.author_name, email: c.author_email }, c.message || c.title), co: GB.agents.peopleWith({ name: c.author_name, email: c.author_email }, c.message || c.title) } : {}), // js/agents.js
      });
      this.kids = null;
      return true;
    }

    branchCreated(name, sha) {
      const a = super.branchCreated(name, sha);
      a.url = this.link('tree', name);
      return a;
    }

    async branchMoved(name, from, to) {
      const { commits } = this.data;
      const head = commits.get(to);
      const now = U.ancestors(commits, to).set;
      let count = null;
      let force = false;
      if (now.has(from)) {
        const before = U.ancestors(commits, from).set;
        count = [...now].filter((s) => !before.has(s)).length;
      } else {
        // la cabeza anterior no está en lo cargado: si no es ancestro de la nueva, fue un force-push
        try {
          const { data } = await this.api(`${this.base}/repository/merge_base?refs[]=${encodeURIComponent(from)}&refs[]=${encodeURIComponent(to)}`, {
            allow: [400, 404],
          });
          force = data?.id !== from;
        } catch (err) {
          if (hard(err)) throw err;
          force = true;
        }
      }
      const base = { branch: name, sha: to, actor: this.authorOf(to), detail: head ? U.firstLine(head.message) : '' };
      if (force) {
        return this.activity('force', { ...base, was: from, title: M('act.force', { name }), detail: M('act.forceDetail', { sha: U.shortSha(to) }), url: this.link('commits', name) });
      }
      if (head && head.parents.length > 1) return this.activity('merge', { ...base, title: M('act.merge', { name }), url: head.url });
      const n = count || 1;
      return this.activity('push', { ...base, title: M('act.pushNew', { n, name }), url: n > 1 ? this.link('compare', from.slice(0, 12), to.slice(0, 12)) : head?.url });
    }

    /* ---------- merge requests ---------- */

    /** Una persona de GitLab; su avatar solo si está en gitlab.com (los de Gravatar los bloquea el CSP; un GitLab propio no
        tiene su host en img-src, así que ahí no hay avatares: solo la app de escritorio lo suma, y con `avatars: true` se piden). */
    person(u) {
      if (!u) return null;
      const own = this.ep.web !== WEB;
      const avatar = (own ? this.avatars && String(u.avatar_url || '').startsWith(this.ep.web + '/') : /^https:\/\/gitlab\.com\//.test(u.avatar_url || '')) ? u.avatar_url : null;
      return { login: u.username, name: u.name || u.username, avatar };
    }

    mapPull(m) {
      return {
        number: m.iid,
        title: m.title || '',
        head: m.source_branch || '',
        base: m.target_branch || '',
        sameRepo: m.source_project_id === m.target_project_id,
        url: m.web_url,
        draft: !!(m.draft ?? m.work_in_progress),
        // ¿choca con su rama de destino (ítem 268)? `has_conflicts` es false también mientras GitLab lo vuelve a calcular:
        // entonces vale lo último que dijo, si la rama de destino es la misma
        conflict: m.has_conflicts === true || (['unchecked', 'checking', 'cannot_be_merged_recheck'].includes(m.merge_status) && this.stillConflicts(m.iid, m.target_branch)),
        user: this.person(m.author),
        requested: (Array.isArray(m.reviewers) ? m.reviewers : []).map((u) => u?.username).filter((u) => typeof u === 'string' && u), // el filtro por persona del Launchpad
        assignees: (Array.isArray(m.assignees) ? m.assignees : []).map((u) => u?.username).filter((u) => typeof u === 'string' && u),
        createdAt: Date.parse(m.created_at) || Date.now(),
        mr: true,
      };
    }

    /** Los hitos abiertos del proyecto (ítem 375, `data.milestones`), al abrir la salud, con la forma de los de GitHub. Solo con token: GitLab los
        niega a quien no inició sesión, también en un proyecto público. El hito no trae sus issues: es otra consulta por cada uno de los que se
        muestran. Vence al terminar su día. */
    syncMilestones() {
      if (!this.gitlabToken) return Promise.resolve(false);
      return this.askForHealth('milestones', `/milestones?state=active&per_page=${MILESTONES}`, async (body, headers) => {
        const list = Array.isArray(body) ? body.map((m) => m && { state: 'open', number: m.iid, title: m.title, due_on: m.due_date ? `${m.due_date}T23:59:59Z` : null, name: m.title }) : body;
        const got = GB.GitHubSource.health.milestonesOf(list);
        if (!got) return null;
        const names = new Map(list.filter(Boolean).map((m) => [m.number, m.name])); // el título entero, que es por el que se pregunta
        await Promise.all(
          got.list.map(async (m) => {
            m.path = `-/milestones/${m.number}`;
            const { data } = await this.api(`${this.base}/issues_statistics?milestone=${encodeURIComponent(names.get(m.number))}`, { allow: [403, 404] }); // con los issues cerrados al público: ninguno
            const n = data?.statistics?.counts || {};
            m.open = Number(n.opened) || 0;
            m.closed = Number(n.closed) || 0;
          })
        );
        return { ...got, more: got.more || !!headers?.get?.('X-Next-Page') };
      });
    }

    /** ¿Se puede preguntar qué issues cierra esta MR (ítem 301)? Todas las abiertas: GitLab no lo dice en su lista. */
    givesCloses(pr) {
      return !!pr?.mr && this.data.pulls.has(pr.number);
    }

    /** Los issues abiertos que la MR `n` cierra al fusionarse (`/closes_issues`), como los de un PR de GitHub: `{ list: [{ number,
        title, repo, url }], total }`, con `repo` solo si es de otro proyecto, o null sin ninguno. Una consulta al abrir la
        ficha de su rama, que vale CLOSES_MS; con las MRs o los issues cerrados al público (403, 404) también se guarda. Con un
        gestor de afuera (Jira), GitLab manda solo un título, sin número ni enlace: esos no se muestran. */
    async closesIssues(n) {
      const pr = this.data.pulls.get(n);
      if (!this.givesCloses(pr)) return null;
      this.closes ??= new Map();
      const kept = this.closes.get(n);
      if (kept && Date.now() - kept.at < CLOSES_MS) return kept.ask;
      const entry = { at: Date.now() };
      entry.ask = this.api(`${this.base}/merge_requests/${n}/closes_issues?per_page=100`, { allow: [403, 404] }).then(({ data }) => {
        // la ruta del proyecto como la da GitLab hoy (uno renombrado ya no es la que se escribió), y el enlace con el
        // protocolo de la página: un GitLab propio detrás de un proxy puede darlo en http
        const bare = (s) => String(s || '').replace(/^https?:/, '');
        const root = `${bare(this.ep.web)}/`;
        const home = `${this.data.repo.owner}/${this.data.repo.name}`.toLowerCase();
        const all = (Array.isArray(data) ? data : [])
          .filter((i) => Number.isInteger(i?.iid) && i.iid > 0 && i.state === 'opened' && bare(i.web_url).startsWith(root))
          .map((i) => {
            const rest = bare(i.web_url).slice(root.length);
            const repo = rest.replace(/\/(?:-\/)?(?:issues|work_items)\/\d+$/, '');
            return { number: i.iid, title: U.truncate(String(i.title || '').replace(/\s+/g, ' ').trim(), 120), repo: repo.toLowerCase() === home ? '' : repo, url: `${this.ep.web}/${rest}` };
          });
        return all.length ? { list: all.slice(0, CLOSES_MAX), total: all.length } : null;
      });
      this.closes.set(n, entry);
      entry.ask.catch(() => this.closes.get(n) === entry && this.closes.delete(n));
      return entry.ask;
    }

    /** ¿El PR abierto `n` ya estaba marcado con conflictos, con esta misma base? */
    stillConflicts(n, base) {
      const p = this.data.pulls?.get(n);
      return !!p?.conflict && p.base === base;
    }

    /** Los tags del proyecto (ítem 348), los 100 de cambio más reciente: el commit de uno anotado viene ya resuelto. */
    syncMarks() {
      return this.readTags(`${this.base}/repository/tags?per_page=100`, (d) => (Array.isArray(d) ? d.map((t) => [t?.name, t?.commit?.id]) : null), 100);
    }

    async syncPulls(acts, initial) {
      const { data, fresh } = await this.api(`${this.base}/merge_requests?state=opened&order_by=updated_at&sort=desc&per_page=50&with_merge_status_recheck=true`, { cacheKey: 'pulls' });
      this.lastPoll.pulls = Date.now();
      if (fresh || initial) await this.applyPulls(acts, initial, (data || []).map((m) => this.mapPull(m)), null);
      await this.syncTrains();
    }

    /** El lugar de cada MR abierta en su merge train (ítem 248), en el mismo `queue` que la cola de fusión de GitHub: una
        consulta por vuelta de las MRs, solo si el proyecto dice que tiene trenes y hay token (GitLab los da desde el rol
        Developer). Se pregunta aunque la lista de MRs no haya cambiado: el tren avanza sin tocarlas. Sin permiso o sin
        licencia (401, 403, 404) no se vuelve a preguntar, y otro fallo no corta el ciclo. */
    async syncTrains() {
      if (!this.hasTrains || !this.gitlabToken) return;
      const { pulls } = this.data;
      let seats = this.trains || new Map();
      if (pulls.size) {
        try {
          const { data } = await this.api(`${this.base}/merge_trains?scope=active&sort=asc&per_page=100`, { allow: [401, 403, 404] });
          if (!data) this.hasTrains = false;
          seats = trainsOf(data);
        } catch {
          // ni un 429: aquí las MRs ya se aplicaron, y cortar el ciclo perdería sus avisos. Quedan los lugares de antes
        }
      }
      this.trains = seats;
      for (const pr of pulls.values()) {
        const seat = seats.get(pr.number);
        if (seat) pr.queue = seat;
        else delete pr.queue;
      }
    }

    /** Qué pasó con las MRs que dejaron de estar abiertas: una consulta con las actualizadas hace poco. */
    async pullStates(numbers) {
      const out = new Map();
      try {
        const { data } = await this.api(`${this.base}/merge_requests?state=all&order_by=updated_at&sort=desc&per_page=50`, { cacheKey: 'pulls-all' });
        const page = new Map((data || []).map((m) => [m.iid, m]));
        for (const n of numbers) {
          const m = page.get(n);
          if (!m) continue;
          const state = m.state === 'merged' || m.state === 'closed' ? m.state : 'open';
          out.set(n, { state, merged: state === 'merged', by: this.person(m.merged_by || m.merge_user) });
        }
      } catch (err) {
        if (hard(err)) throw err;
      }
      return out;
    }

    /* ---------- eventos del proyecto ---------- */

    /** Los eventos nuevos del proyecto, de los más antiguos a los más nuevos. Un fallo que no es duro
        (el feed no se puede leer, p. ej. con el token sin permiso sobre él) no corta el ciclo. */
    async syncGitlabEvents(acts, initial) {
      try {
        const res = await this.api(`${this.base}/events?per_page=50`, { cacheKey: 'events' });
        this.lastPoll.events = Date.now();
        if (!res.fresh && !initial) return;
        if (initial) this.data.eventsFrom = U.fullPageFrom(res.data, 50);
        const fresh = (Array.isArray(res.data) ? res.data : []).filter((ev) => ev && !this.seenEvents.has(ev.id)).reverse();
        for (const ev of fresh) {
          this.seenEvents.add(ev.id);
          const a = this.mapGitlabEvent(ev);
          if (a) acts.push(a);
        }
        this.forgetOldEvents();
      } catch (err) {
        if (hard(err)) throw err;
        this.lastPoll.events = Date.now();
      }
    }

    /** Un evento de GitLab como actividad del panel; null si ya lo cubre la comparación entre ciclos
        (pushes, ramas, MRs abiertas, fusionadas o cerradas) o no dice nada. */
    mapGitlabEvent(ev) {
      const repoUrl = this.data.repo.url;
      const p = this.person(ev.author);
      const actor = p ? { login: p.login, avatar: p.avatar } : null;
      const mk = (kind, fields) => ({ id: 'ev:' + ev.id, kind, actor, time: Date.parse(ev.created_at) || Date.now(), ...fields });
      const act = String(ev.action_name || '');
      const iid = ev.target_iid;
      const detail = ev.target_title || '';
      const push = ev.push_data;
      if (push) {
        // solo los tags: las ramas y los pushes los ve la comparación
        if (push.ref_type !== 'tag' || !push.ref) return null;
        const url = `${repoUrl}/-/tags/${segs(push.ref)}`;
        if (push.action === 'removed') return mk('tag', { title: M('act.tagDeleted', { name: push.ref }) });
        return mk('tag', { title: M(push.action === 'created' ? 'act.tagCreated' : 'act.tagPushed', { name: push.ref }), url });
      }
      if (ev.target_type === 'Issue' && iid) {
        const fields = { detail, number: iid, url: `${repoUrl}/-/issues/${iid}` };
        if (act === 'opened') return mk('issue-open', { ...fields, title: M('act.issueOpened', { num: iid }) });
        if (act === 'reopened') return mk('issue-open', { ...fields, title: M('act.issueReopened', { num: iid }) });
        if (act === 'closed') return mk('issue-close', { ...fields, title: M('act.issueClosed', { num: iid }) });
        return null;
      }
      if (ev.target_type === 'MergeRequest' && iid) {
        if (act !== 'approved') return null; // lo demás, la comparación de MRs
        return mk('review-ok', { detail, number: iid, url: `${repoUrl}/-/merge_requests/${iid}`, title: M(this.term('act.prApproved'), { num: iid }) });
      }
      if (ev.target_type === 'Note' && ev.note) {
        const n = ev.note;
        const body = U.truncate(U.firstLine(n.body), 160);
        const at = ev.target_id ? `#note_${ev.target_id}` : '';
        if (n.noteable_type === 'Issue' && n.noteable_iid)
          return mk('comment', { title: M('act.commentIssue', { num: n.noteable_iid }), detail: body, url: `${repoUrl}/-/issues/${n.noteable_iid}${at}` });
        if (n.noteable_type === 'MergeRequest' && n.noteable_iid)
          return mk('comment', { title: M(this.term('act.commentPr'), { num: n.noteable_iid }), detail: body, url: `${repoUrl}/-/merge_requests/${n.noteable_iid}${at}` });
        if (n.noteable_type === 'Commit' && (n.commit_id || n.noteable_id)) {
          const sha = n.commit_id || n.noteable_id;
          return mk('comment', { title: M('act.commentCommit', { sha: U.shortSha(sha) }), detail: body, sha, url: `${this.link('commit', sha)}${at}` });
        }
        return null;
      }
      if (act === 'joined') return mk('other', { title: ev.author?.username ? M('act.member', { login: ev.author.username }) : M('act.memberNoName'), url: repoUrl });
      return null;
    }

    /* ---------- archivos (los planetas del modo galaxias) ---------- */

    /** En la rama por defecto, su árbol (GitLab no da el tamaño de cada archivo: los planetas salen
        parejos); en las demás, lo que cambió respecto de la rama por defecto, con sus líneas. */
    async files({ name, sha, isDefault }) {
      const def = this.data.branches.get(this.data.repo.defaultBranch);
      if (isDefault || !def) {
        const files = [];
        let url = `${this.base}/repository/tree?ref=${encodeURIComponent(sha)}&recursive=true&per_page=100&pagination=keyset`;
        let pages = 0;
        for (; url && pages < TREE_PAGES; pages++) {
          const res = await this.api(url);
          for (const e of res.data || []) if (e.type === 'blob') files.push({ path: e.path, size: null, url: this.link('blob', sha, e.path) });
          const next = (res.headers?.get('Link') || '').match(/<([^>]+)>;\s*rel="next"/);
          url = next ? next[1].replace(this.ep.api, '') : null;
        }
        return { kind: 'tree', files, truncated: !!url };
      }
      const { data } = await this.api(`${this.base}/repository/compare?from=${encodeURIComponent(def.sha)}&to=${encodeURIComponent(sha)}&straight=false`);
      const lines = (diff, mark) => (String(diff || '').match(new RegExp(`^\\${mark}(?!\\${mark}\\${mark} )`, 'gm')) || []).length;
      const files = (data?.diffs || []).map((d) => {
        const status = d.new_file ? 'added' : d.deleted_file ? 'removed' : d.renamed_file ? 'renamed' : 'modified';
        return {
          path: d.new_path,
          status,
          add: lines(d.diff, '+'),
          del: lines(d.diff, '-'),
          from: d.renamed_file ? d.old_path : null,
          url: status === 'removed' ? null : this.link('blob', sha, d.new_path),
        };
      });
      return { kind: 'diff', base: def.name, files, truncated: !!data?.compare_timeout };
    }

    /** Los archivos que cambió la rama desde su ancestro común con `base`, para el mapa del cambio (js/changemap.js). Dos
        consultas: GitLab da el ancestro aparte. */
    async changeFiles(name, base) {
      const to = this.data.branches.get(name).sha;
      const tip = this.data.branches.get(base)?.sha || base;
      const { data: fork } = await this.api(`${this.base}/repository/merge_base?refs[]=${encodeURIComponent(tip)}&refs[]=${encodeURIComponent(to)}`);
      if (!fork?.id) throw new Error('/merge_base sin id');
      const { data } = await this.api(`${this.base}/repository/compare?from=${encodeURIComponent(fork.id)}&to=${encodeURIComponent(to)}&straight=true`);
      const files = (data?.diffs || []).map((d) => ({
        path: d.new_path,
        status: d.new_file ? 'added' : d.deleted_file ? 'removed' : d.renamed_file ? 'renamed' : 'modified',
        from: d.renamed_file ? d.old_path : null,
      }));
      return { from: fork.id, to, files, truncated: !!data?.compare_timeout };
    }

    /** Quién tocó un archivo y el filtro por ruta (ítem 340): los últimos commits que lo cambiaron… */
    async askPath(sha, path, n) {
      const { data } = await this.api(`${this.base}/repository/commits?ref_name=${encodeURIComponent(sha)}&path=${encodeURIComponent(path)}&per_page=${n}`, { allow: [404] });
      return (data || []).map((c) => ({ sha: c.id, author: c.author_name || '', date: Date.parse(c.committed_date) || 0, message: c.title || U.firstLine(c.message || '') }));
    }

    /** …y quién escribió cada tramo de líneas, que GitLab da también sin token. null si no está o no se puede: entonces
        se ven los commits. */
    async fileBlame(path, sha, max = 400) {
      const clean = String(path || '').trim().replace(/^\/+|\/+$/g, '');
      if (!clean || !sha) return null;
      const { data } = await this.api(`${this.base}/repository/files/${encodeURIComponent(clean)}/blame?ref=${encodeURIComponent(sha)}`, { allow: [400, 403, 404] });
      if (!Array.isArray(data) || !data.length) return null;
      let line = 1;
      return data.slice(0, max).map(({ commit: c, lines }) => {
        const from = line;
        line += lines?.length || 0;
        return { from, to: line - 1, sha: c?.id || '', author: c?.author_name || '', date: Date.parse(c?.committed_date) || 0, message: U.firstLine(c?.message || '') };
      });
    }

    /** Los cambios de un commit frente a su primer padre: la comparación de los dos (la misma consulta que ya
        sirve sin token); el primer commit del proyecto, sin padre, con su propio diff. */
    async commitDiff(sha) {
      const parent = this.data.commits.get(sha)?.parents?.[0];
      let diffs;
      let truncated = false;
      if (parent) {
        const { data } = await this.api(`${this.base}/repository/compare?from=${encodeURIComponent(parent)}&to=${encodeURIComponent(sha)}&straight=true`);
        diffs = data?.diffs || [];
        truncated = !!data?.compare_timeout;
      } else {
        const res = await this.api(`${this.base}/repository/commits/${encodeURIComponent(sha)}/diff?per_page=100`);
        diffs = res.data || [];
        truncated = /rel="next"/.test(res.headers?.get?.('Link') || '');
      }
      const files = diffs.map((d) => {
        const status = d.new_file ? 'added' : d.deleted_file ? 'removed' : d.renamed_file ? 'renamed' : 'modified';
        const text = String(d.diff || '');
        const patch = text.startsWith('@@') ? text.replace(/\n$/, '') : null;
        return {
          path: d.new_path,
          from: d.renamed_file ? d.old_path : null,
          status,
          ...(patch ? GB.diff.count(patch) : { add: 0, del: 0 }),
          binary: /^Binary files /.test(text),
          patch,
          url: status === 'removed' ? null : this.link('blob', sha, d.new_path),
        };
      });
      return { files, truncated };
    }

    diffCheap() {
      return true;
    }

    /** Sus eventos traen las aprobaciones de cada MR con su hora (`approved`), no las demás revisiones: el panel de salud
        parte el tiempo de ciclo con ellas, y la primera revisión de una MR es su primera aprobación. */
    givesReviews() {
      return true;
    }

    /** Quien ya revisó sigue en la lista de revisores del PR (en GitHub sale de ella). */
    requestedStays() {
      return true;
    }

    /* ---------- editar un archivo (js/editor.js): la API de archivos del repositorio ---------- */

    canEdit() {
      return true;
    }

    canWrite() {
      return this.gitlabToken ? null : 'editor.noToken';
    }

    /** El CODEOWNERS de la rama por defecto (ítem 245): { path, text, gitlab: true } del primero que existe en la raíz,
        `docs/` o `.gitlab/` (el orden en que lo busca GitLab), o null si no hay. Una consulta por ubicación, en orden, hasta
        el primero; `codeOwners` (de la fuente de GitHub) lo pide una vez por repo y recuerda un fallo 5 minutos. */
    async askCodeOwners() {
      const ref = this.data.repo.defaultBranch || 'HEAD';
      for (const path of ['CODEOWNERS', 'docs/CODEOWNERS', '.gitlab/CODEOWNERS']) {
        const { data, status } = await this.api(`${this.base}/repository/files/${encodeURIComponent(path)}?ref=${encodeURIComponent(ref)}`, { allow: [404] });
        if (status === 404 || !data) continue;
        // el primero que existe manda, aunque sea vacío o no se pueda leer
        if (data.encoding !== 'base64') return { path, text: '', gitlab: true };
        const { text, binary } = U.b64decode(data.content || '');
        return { path, text: binary ? '' : text, gitlab: true };
      }
      return null;
    }

    /** El archivo como está ahora en la rama; su `sha` es el último commit que lo tocó (GitLab compara con él al escribir). */
    async readFile({ path, ref }) {
      if (!U.safePath(path)) throw GB.GitHubSource.editError('path');
      const { data, status } = await this.api(`${this.base}/repository/files/${encodeURIComponent(path)}?ref=${encodeURIComponent(ref)}`, { allow: [404] });
      if (status === 404) return { missing: true };
      if (data?.encoding !== 'base64') return { tooLarge: true };
      const { text, binary } = U.b64decode(data.content);
      return { text, binary, sha: data.last_commit_id || null };
    }

    /** Un commit que deja el archivo con `text` (POST si no existía, PUT si sí). GitLab no dice el sha del commit. */
    async writeFile({ path, branch, text, message, sha = null }) {
      if (!this.gitlabToken) throw GB.GitHubSource.editError('noToken');
      if (!U.safePath(path)) throw GB.GitHubSource.editError('path');
      const payload = { branch, content: U.b64encode(text), encoding: 'base64', commit_message: message };
      if (sha) payload.last_commit_id = sha;
      const { res, body } = await this.request(this.ep.api + `${this.base}/repository/files/${encodeURIComponent(path)}`, {
        method: sha ? 'PUT' : 'POST',
        headers: { Authorization: `Bearer ${this.gitlabToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        cache: 'no-store',
      });
      this.cost++;
      if (!res.ok) throw this.writeError(res, body);
      return { sha: null, blob: null };
    }
  }

  /**
   * Los proyectos de un grupo de GitLab (lo que sigue `group:ruta`), con los de sus subgrupos: los de
   * actividad más reciente primero, sin forks ni archivados. Una consulta (con token, también los
   * privados que ve). → [{ host: 'gitlab', owner, name, pushedAt, private }], hasta 100.
   */
  GitLabSource.groupProjects = async (group, { token = '', webUrl = '' } = {}) => {
    const src = new GitLabSource({ path: `${group}/-`, token, webUrl });
    const q = 'include_subgroups=true&archived=false&order_by=last_activity_at&sort=desc&per_page=100&simple=true';
    const res = await src.api(`/groups/${encodeURIComponent(group)}/projects?${q}`, { allow: [404] });
    if (res.status === 404) throw new ApiError(M('err.ownerNotFound', { owner: group }), { status: 404, kind: 'notfound' });
    return (Array.isArray(res.data) ? res.data : [])
      .filter((r) => r && r.path_with_namespace && r.path_with_namespace.includes('/') && !r.forked_from_project && !r.archived)
      .map((r) => {
        const cut = r.path_with_namespace.lastIndexOf('/');
        return { host: 'gitlab', owner: r.path_with_namespace.slice(0, cut), name: r.path_with_namespace.slice(cut + 1), pushedAt: r.last_activity_at || null, private: r.visibility !== 'public' };
      });
  };

  GitLabSource.endpoints = endpoints;
  GB.GitLabSource = GitLabSource;
})(window.GB);
