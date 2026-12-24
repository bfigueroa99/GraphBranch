/* GraphBranch — fuente de datos en vivo desde codeberg.org (API REST v1 de Forgejo, la de Gitea), para
   repositorios públicos.

   Hereda de la fuente de GitHub todo lo que no depende del servicio: el ciclo de sondeo con sus
   reintentos y su espera sin red, la prioridad para traer la historia de las ramas de a poco, la
   comparación entre ciclos que da las actividades (ramas nuevas, movidas, borradas; PRs abiertos,
   fusionados y cerrados) y la limpieza de commits. La API de Forgejo se parece a la de GitHub, y por
   eso casi todo se hereda; cambia:

   - El tamaño de página se pide con `limit` (no `per_page`), con 50 como tope del servidor.
   - Las ramas se listan enteras en cada ciclo (el servidor las da por orden alfabético, no por
     actividad), hasta MAX_PAGES páginas: 500 ramas. Un repo grande tarda más entre ciclos.
   - La historia sale del listado de commits de cada cabeza (`commits?sha=`), igual que en GitHub.
   - Una rama que se movió y cuya cabeza anterior no está cargada se distingue de un force-push con
     dos comparaciones (`compare/a...b` y `compare/b...a`).
   - Los PRs son los de siempre ("#12"); un título que empieza con "WIP:" o "Draft:" es un borrador.
   - El CI de la punta de las ramas sale del estado combinado de su commit (`commits/{sha}/status`),
     una consulta por rama que se movió y con tope por ciclo.
   - Sin feed de eventos ni despliegues: el panel cuenta lo que se ve comparando
     ciclos. En el modo galaxias, una rama que no es la principal muestra su árbol, no sus cambios.
   - Sin token: solo repositorios públicos. codeberg.org permite varios cientos de consultas cada
     10 minutos por IP, así que el sondeo va cada POLL_MS. Un repo privado responde 404, como uno
     que no existe. Con el token de Codeberg de Ajustes (`Authorization: token …`) se ven también los
     repos privados y la cuota es la de la cuenta: va en cada consulta, y solo a codeberg.org. Un
     Forgejo/Gitea propio nunca lo recibe: tiene el suyo, aparte y atado a la dirección del servidor
     (`serverToken`, `pack`/`unpack`), que va solo a ese host; un 401 con él es el token. */
(function (GB) {
  'use strict';
  const { U, i18n } = GB;
  const M = i18n.msg;
  const { ApiError } = GB.GitHubSource;
  const WEB = 'https://codeberg.org';
  /** Las direcciones de un Forgejo/Gitea: codeberg.org o uno propio (`https://git.miempresa.com`, también con una
      ruta si cuelga de una). null si no es una URL https o lleva usuario. */
  const endpoints = (webUrl) => {
    if (!webUrl) return { web: WEB, api: WEB + '/api/v1' };
    try {
      const u = new URL(String(webUrl));
      if (u.protocol !== 'https:' || u.username || u.password) return null;
      const web = (u.origin + u.pathname).replace(/\/+$/, '');
      return { web, api: web + '/api/v1' };
    } catch {
      return null;
    }
  };
  const POLL_MS = 20000; // entre ciclos
  const PULLS_MS = 40000; // entre consultas de PRs
  const MARKS_MS = 15 * 60000; // entre consultas de tags
  const PAGE = 50; // tope del servidor por página
  const RELEASES = 10; // cada release trae todos sus archivos
  const STARTER = 'good first issue';
  const MAX_PAGES = 10; // ramas listadas como mucho: 500
  const TREE_PAGES = 20; // páginas del árbol como mucho: 20.000 archivos
  const FIRST_MS = 1500;
  const BATCH_MS = 4000;
  const CI_MAX = 4; // ramas (por defecto, fijadas, de un PR) cuyo CI se pregunta por ciclo
  const CI_REST_TOP = 20; // y, además, una por ciclo del resto, entre las 20 primeras del listado
  const CI_AGAIN_MS = 60000; // cada cuánto se vuelve a preguntar por uno en curso
  const CI_NONE_MS = 10 * 60000; // un commit sin estados puede recibirlos después: se vuelve a preguntar si es más nuevo que esto
  const CI_DENIED = 3; // tras tantos 403 o 404 seguidos, el servidor no da los estados
  const CI_BLANK = 5; // tras tantas ramas sin ningún estado, el repo no tiene CI: queda solo la rama por defecto
  /** El estado combinado de Forgejo o Gitea en uno de tres; null si el commit no tiene ninguno (llega como `pending`, con
      `total_count` 0) o si todo se saltó. En Gitea, un aviso (`warning`) cuenta como fallo, y uno saltado, como bueno. */
  const combined = (s) => {
    if (!s || !(Number(s.total_count) > 0)) return null;
    if (s.state === 'success') return 'success';
    if (s.state === 'failure' || s.state === 'error' || s.state === 'warning') return 'failure';
    return s.state === 'skipped' ? null : 'pending';
  };
  const HARD = new Set(['rate', 'network', 'auth', 'aborted']);
  const hard = (err) => HARD.has(err?.kind);
  /** Los textos que nombran a GitHub, cambiados por los de Codeberg o, en un servidor propio, por los del servidor. */
  const TERMS = {
    'status.connecting': 'status.connectingCodeberg',
    'err.network': 'err.networkCodeberg',
    'err.timeout': 'err.timeoutCodeberg',
  };
  const OWN_TERMS = {
    'status.connecting': 'status.connectingForge',
    'err.network': 'err.networkForge',
    'err.timeout': 'err.timeoutForge',
  };
  const segs = (path) => String(path).split('/').map(encodeURIComponent).join('/');
  /** La firma de un commit (ítem 247), del `verification` de Forgejo y Gitea, en la forma y con los motivos de GitHub
      (`{ ok: true }` o `{ ok: false, state }`): el suyo llega como una clave de texto (`gpg.error.…`) y, si la firma vale,
      como el nombre y la llave de quien firmó. undefined si la respuesta no dice nada de la firma. */
  const SIG_REASONS = {
    not_signed_commit: 'UNSIGNED',
    no_gpg_keys_found: 'UNKNOWN_KEY',
    no_committer_account: 'NO_USER',
    probable_bad_signature: 'INVALID',
    probable_bad_default_signature: 'INVALID',
    extract_sign: 'MALFORMED_SIG',
    generate_hash: 'MALFORMED_SIG',
    failed_retrieval_gpg_keys: 'GPGVERIFY_UNAVAILABLE',
    x509_verification_disabled: 'UNKNOWN_SIG_TYPE',
    x509_untrusted_certificate: 'BAD_CERT',
    x509_email_mismatch: 'BAD_EMAIL',
  };
  const sigOf = (v) => {
    if (!v || typeof v !== 'object' || typeof v.verified !== 'boolean') return undefined;
    if (v.verified) return { ok: true };
    const why = String(v.reason || '').replace(/^gpg\.error\./, '');
    // sin firma, un servidor puede dar igual el motivo de la cuenta: manda que no haya firma
    if (!v.signature) return { ok: false, state: 'UNSIGNED' };
    return { ok: false, state: Object.hasOwn(SIG_REASONS, why) ? SIG_REASONS[why] : 'INVALID' };
  };
  const DRAFT = /^\s*(?:\[wip\]|wip:|draft:|\[draft\])/i;

  class CodebergSource extends GB.GitHubSource {
    /** `webUrl` vacío es codeberg.org; con la dirección de un Forgejo/Gitea propio (?forge=, --forge-url=), ese servidor. Sin token en ningún caso.
        `token`: el de Codeberg; no va en `this.token` (el de GitHub) y solo se usa contra codeberg.org.
        `serverToken`: el del servidor propio; solo se usa con `webUrl` válida, y es el único que ese servidor recibe. */
    constructor({ owner, name, token = '', depth = 40, filter = '', pins = [], webUrl = '', avatars = false, serverToken = '', marks = true }) {
      super({ owner, name, token: '', depth, filter, pins, marks });
      const own = !!webUrl && !!endpoints(webUrl); // una dirección que no sea https no se usa: queda codeberg.org
      this.codebergToken = own ? String(serverToken || '') : token;
      this.ep = (own && endpoints(webUrl)) || endpoints('');
      this.own = own;
      this.avatars = !own || avatars; // los de un servidor propio, solo si el CSP nombra su host en img-src (escritorio)
      this.host = own ? 'forgejo' : 'codeberg';
      this.mode = 'list';
      this.data.repo.url = `${this.ep.web}/${segs(owner)}/${segs(name)}`;
      this.data.repo.host = this.host;
      this.prevHead = new Map(); // cabeza nueva -> la anterior de esa rama
      this.ciAt = new Map(); // rama -> cuándo se preguntó por su CI la última vez
      this.ciOf = new Map(); // rama -> el commit del que es la marca que se ve
      this.ciBlank = new Set(); // commits sin ningún estado; null en cuanto se vio uno
      this.ciDenied = 0; // respuestas 403 o 404 seguidas
    }

    get base() {
      return `/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.name)}`;
    }

    term(key) {
      return (this.own ? OWN_TERMS : TERMS)[key] || key;
    }

    /* ---------- HTTP ---------- */

    /** Las cabeceras de una consulta: el token de Codeberg, si lo hay, solo a codeberg.org. */
    headers(accept) {
      return this.codebergToken ? { Accept: accept, Authorization: `token ${this.codebergToken}` } : { Accept: accept };
    }

    async api(path, { allow = [] } = {}) {
      const { res, body } = await this.request(this.ep.api + path, { headers: this.headers('application/json'), cache: 'no-store' });
      this.cost++;
      if (allow.includes(res.status)) return { data: null, fresh: true, status: res.status, headers: res.headers };
      if (!res.ok) throw this.toError(res, body);
      return { data: body, fresh: true, headers: res.headers };
    }

    notFound() {
      if (this.own && this.codebergToken) return new ApiError(M('err.notFoundBbdc', { repo: `${this.owner}/${this.name}` }), { status: 404, kind: 'notfound' });
      return new ApiError(M(this.own ? 'err.notFoundForge' : 'err.notFoundCodeberg', { repo: `${this.owner}/${this.name}` }), { status: 404, kind: 'notfound' });
    }

    toError(res, body) {
      if (res.status === 404) return this.notFound();
      if (res.status === 401 && this.own && this.codebergToken) return new ApiError(M('err.authBbdc', { host: new URL(this.ep.web).host }), { status: 401, kind: 'auth' });
      if (res.status === 429) {
        const wait = Number(res.headers.get('Retry-After'));
        return new ApiError(M(this.own ? 'err.rateForge' : 'err.rateCodeberg'), { status: 429, kind: 'rate', resetAt: Date.now() + (wait > 0 ? wait * 1000 : 60000) });
      }
      const msg = typeof body?.message === 'string' ? body.message : res.statusText || '';
      const [withMsg, noMsg] = this.own ? ['err.httpForge', 'err.httpNoMessageForge'] : ['err.httpCodeberg', 'err.httpNoMessageCodeberg'];
      return new ApiError(msg ? M(withMsg, { status: res.status, message: msg }) : M(noMsg, { status: res.status }), {
        status: res.status,
        kind: 'http',
      });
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

    restBudget() {
      return Math.max(1, Math.floor(40 / Math.max(1, this.share || 1)));
    }

    /** Las páginas de Codeberg de una rama, un commit, una comparación o un archivo. */
    link(kind, a, b) {
      const u = this.data.repo.url;
      if (kind === 'tree') return `${u}/src/branch/${segs(a)}`;
      if (kind === 'commits') return `${u}/commits/branch/${segs(a)}`;
      if (kind === 'commit') return `${u}/commit/${a}`;
      if (kind === 'compare') return `${u}/compare/${a}...${b}`;
      return `${u}/src/commit/${a}/${segs(b)}`;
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
      if (this.marks && (initial || this.due('marks'))) await this.syncMarks();
      const before = this.cost;
      await this.fillBacklog(deadline);
      this.bulkCost += this.cost - before;
      await this.syncCiForge(acts, quiet);
      this.data.mode = this.mode;
      this.reseeded = reseed;
      this.gc();
      this.countPending();
      return acts;
    }

    /** El CI de la cabeza de la rama por defecto, las fijadas, las de un PR abierto y, de a una por ciclo, las demás (ítem
        233), en el mismo `data.ci` que usa GitHub. Una rama quieta no se vuelve a preguntar; una con su CI en curso, cada
        CI_AGAIN_MS. Van primero las que hace más que no se preguntan, así una que no termina no deja sin turno a las demás.
        Los repos del mismo servidor se reparten las consultas (`share`). Un servidor que no da los estados (varios 403 o
        404 seguidos) no se vuelve a preguntar, y ningún otro fallo corta el ciclo, que ya juntó sus avisos. */
    async syncCiForge(acts, quiet) {
      if (this.noCi) return;
      const { branches, pulls, repo, commits } = this.data;
      const heads = [...pulls.values()].filter((p) => p.sameRepo !== false).map((p) => p.head);
      const first = new Set([repo.defaultBranch, ...this.pins, ...heads]);
      const rest = [...branches.keys()].filter((n) => !first.has(n)).filter((n, i) => i < CI_REST_TOP || this.ciOf.has(n));
      const now = Date.now();
      const due = (name) => {
        const sha = branches.get(name)?.sha;
        return sha && this.ciSha.get(name) !== sha && (this.ciAt.get(name)?.sha !== sha || now - this.ciAt.get(name).at >= CI_AGAIN_MS);
      };
      // la marca es del commit que ya no está en la punta: se quita hasta saber la del nuevo
      for (const [name, sha] of this.ciOf) if (branches.get(name)?.sha !== sha) (this.ciOf.delete(name), this.data.ci.delete(name));
      const at = (name) => (this.ciAt.get(name)?.sha === branches.get(name).sha ? this.ciAt.get(name).at : 0);
      const turn = (names) => [...names].filter(due).sort((a, b) => at(a) - at(b));
      const max = Math.max(1, Math.floor(CI_MAX / Math.max(1, this.share || 1)));
      const ask = this.ciBlank && this.ciBlank.size >= CI_BLANK ? [repo.defaultBranch].filter(due) : [...turn(first).slice(0, max), ...turn(rest).slice(0, 1)].slice(0, max + (max === CI_MAX ? 1 : 0));
      for (const name of ask) {
        const sha = branches.get(name).sha;
        let data;
        try {
          ({ data } = await this.api(`${this.base}/commits/${encodeURIComponent(sha)}/status`, { allow: [403, 404] }));
        } catch {
          this.ciAt.set(name, { sha, at: now }); // su turno pasa: que no trabe a las demás
          return;
        }
        if (!data) {
          this.ciAt.set(name, { sha, at: now });
          this.noCi = ++this.ciDenied >= CI_DENIED;
          return;
        }
        this.ciDenied = 0;
        const state = combined(data);
        const some = Number(data.total_count) > 0;
        if (some) this.ciBlank = null;
        else this.ciBlank?.add(sha);
        this.ciAt.set(name, { sha, at: now });
        if (state !== 'pending' && (some || now - (commits.get(sha)?.date || 0) > CI_NONE_MS)) this.ciSha.set(name, sha);
        this.setCi(name, state, acts, quiet);
        if (state) this.ciOf.set(name, sha);
      }
    }

    async loadRepo() {
      const { data: p } = await this.api(this.base);
      Object.assign(this.data.repo, {
        owner: p.owner?.login || this.owner,
        name: p.name || this.name,
        defaultBranch: p.default_branch || null,
        url: typeof p.html_url === 'string' && p.html_url.startsWith(this.ep.web + '/') ? p.html_url : this.data.repo.url,
        private: !!p.private,
        description: p.description || '',
        topics: GB.GitHubSource.health.topicsOf(p.topics, (x) => `${this.ep.web}/explore/repos?q=${x}&topic=1&sort=moststars`),
        openIssues: Number.isFinite(p.open_issues_count) ? p.open_issues_count : null, // solo issues: los PRs van en open_pr_counter
        stars: Number.isFinite(p.stars_count) ? p.stars_count : null,
        forks: Number.isFinite(p.forks_count) ? p.forks_count : null,
        sizeKB: Number.isFinite(p.size) && p.size >= 0 ? p.size : null, // Gitea lo da en KB, como GitHub
      });
    }

    async syncBranchList(acts, quiet) {
      const list = [];
      let full = true;
      for (let page = 1; ; page++) {
        const res = await this.api(`${this.base}/branches?limit=${PAGE}&page=${page}`);
        list.push(...(res.data || []));
        const more = /rel="next"/.test(res.headers?.get('Link') || '') || (res.data || []).length >= PAGE;
        if (!more || !(res.data || []).length) break;
        if (page >= MAX_PAGES) {
          full = false;
          break;
        }
      }
      const remote = new Map(list.map((b) => [b.name, { sha: b.commit?.id, protected: !!b.protected }]));
      this.prevHead.clear();
      for (const [name, info] of remote) {
        const was = this.data.branches.get(name)?.sha || this.remoteHeads.get(name)?.sha;
        if (was && was !== info.sha) this.prevHead.set(info.sha, was);
      }
      await this.applyBranchList(acts, quiet, remote);
      this.data.totalExact = full;
    }

    /* ---------- commits ---------- */

    async fetchBranch(sha) {
      const { data } = await this.api(`${this.base}/commits?sha=${encodeURIComponent(sha)}&limit=${Math.min(PAGE, this.depth)}&stat=false&files=false`, {
        allow: [404, 409, 422],
      });
      for (const c of data || []) this.addCommit(c);
      return data?.[0]?.sha || null;
    }

    addCommit(c) {
      if (!c?.sha) return false;
      const added = super.addCommit(c);
      if (added) {
        const mine = this.data.commits.get(c.sha);
        // los avatares que no son del servidor (Gravatar, Libravatar) los bloquea el CSP: se omiten
        if (mine.author.avatar && !(this.avatars && mine.author.avatar.startsWith(this.ep.web + '/'))) mine.author.avatar = null;
        mine.url = c.html_url || this.link('commit', c.sha);
        const sig = sigOf(c.commit?.verification);
        if (sig) mine.sig = sig;
      }
      return added;
    }

    branchCreated(name, sha) {
      const a = super.branchCreated(name, sha);
      a.url = this.link('tree', name);
      return a;
    }

    /** Los commits que `to` tiene y `from` no (compare/from...to); null si alguno ya no existe. */
    async ahead(from, to) {
      const { data } = await this.api(`${this.base}/compare/${encodeURIComponent(from)}...${encodeURIComponent(to)}`, { allow: [404] });
      return data ? Number(data.total_commits) || (data.commits || []).length : null;
    }

    /** Por delante y por detrás de la rama por defecto, en la ficha de una rama (ítem 344). El servidor los cuenta todos. */
    async askAhead(from, to) {
      const [ahead, behind] = await Promise.all([this.ahead(from, to), this.ahead(to, from)]);
      if (ahead === null || behind === null) throw this.notFound();
      return { ahead, behind };
    }

    async branchMoved(name, from, to) {
      const { commits } = this.data;
      const head = commits.get(to);
      const now = U.ancestors(commits, to).set;
      let count = null;
      let force = false;
      let behind = 0;
      if (now.has(from)) {
        const before = U.ancestors(commits, from).set;
        count = [...now].filter((s) => !before.has(s)).length;
      } else {
        // la cabeza anterior no está en lo cargado: si tiene commits que la nueva no tiene, fue un force-push
        try {
          const lost = await this.ahead(to, from);
          if (lost === null) force = true;
          else if (lost > 0) {
            force = true;
            behind = lost;
          } else count = await this.ahead(from, to);
        } catch (err) {
          if (hard(err)) throw err;
          force = true;
        }
      }
      const base = { branch: name, sha: to, actor: this.authorOf(to), detail: head ? U.firstLine(head.message) : '' };
      if (force) {
        return this.activity('force', {
          ...base,
          was: from,
          title: M('act.force', { name }),
          detail: behind ? M('act.forceDetailDropped', { n: behind, sha: U.shortSha(to) }) : M('act.forceDetail', { sha: U.shortSha(to) }),
          url: this.link('commits', name),
        });
      }
      if (head && head.parents.length > 1) return this.activity('merge', { ...base, title: M('act.merge', { name }), url: head.url });
      const n = count || 1;
      return this.activity('push', { ...base, title: M('act.pushNew', { n, name }), url: n > 1 ? this.link('compare', from.slice(0, 12), to.slice(0, 12)) : head?.url });
    }

    /* ---------- pull requests ---------- */

    person(u) {
      if (!u) return null;
      const avatar = this.avatars && (u.avatar_url || '').startsWith(this.ep.web + '/') ? u.avatar_url : null;
      return { login: u.login, name: u.full_name || u.login, avatar };
    }

    mapPull(p) {
      const full = (p.base?.repo?.full_name || `${this.owner}/${this.name}`).toLowerCase(); // el nombre de hoy, tras un renombrado
      return {
        number: p.number,
        title: p.title || '',
        head: p.head?.ref || '',
        base: p.base?.ref || '',
        sameRepo: (p.head?.repo?.full_name || '').toLowerCase() === full,
        url: typeof p.html_url === 'string' && p.html_url.startsWith(this.ep.web + '/') ? p.html_url : `${this.data.repo.url}/pulls/${p.number}`,
        draft: !!p.draft || DRAFT.test(p.title || ''),
        user: this.person(p.user),
        requested: (Array.isArray(p.requested_reviewers) ? p.requested_reviewers : []).map((u) => u?.login).filter((u) => typeof u === 'string' && u), // el filtro por persona del Launchpad
        assignees: (Array.isArray(p.assignees) ? p.assignees : []).map((u) => u?.login).filter((u) => typeof u === 'string' && u),
        createdAt: Date.parse(p.created_at) || Date.now(),
      };
    }

    /** Los tags del repo (ítem 349), los 50 más nuevos: el commit de uno anotado viene ya resuelto. */
    syncMarks() {
      return this.readTags(`${this.base}/tags?limit=${PAGE}`, (d) => (Array.isArray(d) ? d.map((t) => [t?.name, t?.commit?.sha]) : null), PAGE);
    }

    async syncPulls(acts, initial) {
      const { data, headers } = await this.api(`${this.base}/pulls?state=open&sort=recentupdate&limit=${PAGE}`);
      this.lastPoll.pulls = Date.now();
      // Un Forgejo propio recorta a su MAX_RESPONSE_ITEMS: el total lo da X-Total-Count, no lo que llegó.
      const total = Number(headers?.get('X-Total-Count'));
      await this.applyPulls(acts, initial, (data || []).map((p) => this.mapPull(p)), Number.isFinite(total) && total > 0 ? total : null);
    }

    /** Qué pasó con los PRs que dejaron de estar abiertos: una consulta por PR (son pocos por ciclo). */
    async pullStates(numbers) {
      const out = new Map();
      for (const n of numbers) {
        try {
          const { data: p } = await this.api(`${this.base}/pulls/${Number(n)}`, { allow: [404] });
          if (!p) continue;
          out.set(n, { state: p.state, merged: !!p.merged, by: this.person(p.merged_by) });
        } catch (err) {
          if (hard(err)) throw err;
        }
      }
      return out;
    }

    /* ---------- archivos (los planetas del modo galaxias) ---------- */

    /** El árbol de la rama con el tamaño de cada archivo. Forgejo no da los cambios de una rama
        contra la principal por esta vía: una rama que no es la principal muestra también su árbol. */
    async files({ sha }) {
      const files = [];
      let truncated = false;
      for (let page = 1; ; page++) {
        const { data } = await this.api(`${this.base}/git/trees/${encodeURIComponent(sha)}?recursive=true&per_page=1000&page=${page}`);
        for (const e of data?.tree || []) if (e.type === 'blob') files.push({ path: e.path, size: e.size || 0, url: this.link('blob', sha, e.path) });
        if (!data?.truncated) break;
        if (page >= TREE_PAGES) {
          truncated = true;
          break;
        }
      }
      return { kind: 'tree', files, truncated };
    }

    /** Los cambios de un commit: el diff en texto que da Forgejo (`git/commits/{sha}.diff`), una consulta. */
    async commitDiff(sha) {
      const text = await this.raw(`${this.base}/git/commits/${encodeURIComponent(sha)}.diff`);
      const files = GB.diff.parseGit(text).map((f) => ({ ...f, url: f.status === 'removed' ? null : this.link('blob', sha, f.path) }));
      return { files, truncated: false };
    }

    /** Una consulta cuya respuesta es texto y no JSON. */
    async raw(path) {
      const { res, body } = await this.request(this.ep.api + path, { headers: this.headers('text/plain'), cache: 'no-store', raw: true });
      this.cost++;
      if (!res.ok) throw this.toError(res, null);
      return body;
    }

    diffCheap() {
      return true;
    }

    /* ---------- editar un archivo (js/editor.js): la API de contenidos de Forgejo, como la de GitHub ---------- */

    canEdit() {
      return true;
    }

    /** Un Forgejo propio no recibe token (ver el constructor): ahí no se escribe. */
    canWrite() {
      if (this.own) return 'editor.noWrite';
      return this.codebergToken ? null : 'editor.noToken';
    }

    async readFile({ path, ref }) {
      if (!U.safePath(path)) throw GB.GitHubSource.editError('path');
      const { data, status } = await this.api(`${this.base}/contents/${U.encPath(path)}?ref=${encodeURIComponent(ref)}`, { allow: [404] });
      if (status === 404) return { missing: true };
      if (Array.isArray(data) || data?.type !== 'file') throw GB.GitHubSource.editError('dir');
      if (data.encoding !== 'base64' || (data.size > 0 && !data.content)) return { tooLarge: true };
      const { text, binary } = U.b64decode(data.content);
      return { text, binary, sha: data.sha };
    }

    /* ---------- salud del repo ---------- */

    /** Los lenguajes del repo (ítem 345, `data.languages`), al abrir la salud: la misma ruta y la misma forma que GitHub, en bytes. */
    syncLanguages() {
      return this.askForHealth('languages', '/languages', GB.GitHubSource.health.languagesOf);
    }

    /** Los hitos abiertos (ítem 346, `data.milestones`), al abrir la salud: la forma de GitHub, salvo que un hito no tiene número
        propio (lo nombra su id, que es también el de su página). La cabecera `Link` no se puede leer desde un navegador en
        todos los servidores: una página llena es la señal de que hay más. */
    syncMilestones() {
      return this.askForHealth('milestones', `/milestones?state=open&limit=${PAGE}`, (body) => {
        const got = GB.GitHubSource.health.milestonesOf(Array.isArray(body) ? body.map((m) => m && { ...m, number: m.id }) : body);
        return got && { ...got, more: body.length >= PAGE };
      });
    }

    /** Las descargas de los últimos releases (ítem 345, `data.downloads`), al abrir la salud. */
    syncDownloads() {
      return this.askForHealth('downloads', `/releases?draft=false&limit=${RELEASES}`, GB.GitHubSource.health.downloadsOf);
    }

    /** Los issues para empezar (ítem 347, `data.starters`), al abrir la salud de un repo público. El servidor no hace caso de una
        etiqueta que el repo no tiene y manda todos los issues, así que se vuelve a mirar la etiqueta de cada uno. `label`: el id de
        la etiqueta, que es como la página de issues filtra. */
    syncStarters() {
      if (this.data.repo.private !== false) return Promise.resolve(false);
      return this.askForHealth('starters', `/issues?labels=${encodeURIComponent(STARTER)}&state=open&type=issues&limit=${PAGE}`, (body) => {
        const named = (i) => (Array.isArray(i?.labels) ? i.labels : []).find((l) => typeof l?.name === 'string' && l.name.trim().toLowerCase() === STARTER);
        const got = GB.GitHubSource.health.startersOf(Array.isArray(body) ? body.filter(named) : body);
        const label = got?.list.length ? named(body.find(named)).id : null;
        return got && { ...got, more: got.list.length >= PAGE, label: Number.isInteger(label) ? label : null };
      });
    }

    /** Un commit que deja el archivo con `text`: PUT con su sha si existía, POST si es nuevo. */
    async writeFile({ path, branch, text, message, sha = null }) {
      if (this.own || !this.codebergToken) throw GB.GitHubSource.editError(this.own ? 'noWrite' : 'noToken');
      if (!U.safePath(path)) throw GB.GitHubSource.editError('path');
      const payload = { content: U.b64encode(text), message, branch };
      if (sha) payload.sha = sha;
      const { res, body } = await this.request(this.ep.api + `${this.base}/contents/${U.encPath(path)}`, {
        method: sha ? 'PUT' : 'POST',
        headers: { ...this.headers('application/json'), 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        cache: 'no-store',
      });
      this.cost++;
      if (!res.ok) throw this.writeError(res, body);
      return { sha: body?.commit?.sha || null, url: U.safeUrl(body?.commit?.html_url) || null, blob: body?.content?.sha || null };
    }
  }

  CodebergSource.endpoints = endpoints;
  /** El token de un Forgejo/Gitea propio como se guarda: atado a la dirección del servidor, '' si no hay token o la dirección no vale. */
  CodebergSource.pack = (token, webUrl) => {
    const ep = webUrl ? endpoints(webUrl) : null;
    return token && ep ? JSON.stringify({ base: ep.web, token: String(token) }) : '';
  };
  /** El token guardado, solo si es del servidor `webUrl`; si no, ''. */
  CodebergSource.unpack = (stored, webUrl) => {
    const ep = webUrl ? endpoints(webUrl) : null;
    try {
      const v = JSON.parse(String(stored || ''));
      return ep && v && v.base === ep.web && typeof v.token === 'string' ? v.token : '';
    } catch {
      return '';
    }
  };
  GB.CodebergSource = CodebergSource;
})(window.GB);
