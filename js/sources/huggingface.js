/* GraphBranch — fuente de datos en vivo desde el Hub de Hugging Face (huggingface.co): el repo de git de un
   modelo, un dataset o un space públicos, con sus ramas, sus tags y sus últimos commits (ítem 229, primera entrega;
   los datasets y los spaces, ítem 234).

   Hereda de la fuente de GitHub todo lo que no depende del servicio: el ciclo de sondeo con sus reintentos y su
   espera sin red, la prioridad para traer la historia de las ramas de a poco, la comparación entre ciclos que da
   las actividades (ramas nuevas, movidas y borradas) y la limpieza de commits. Cambia:

   - El repo se escribe `huggingface:dueño/modelo` (o con la URL de `huggingface.co/dueño/modelo`, también la de
     una rama, un archivo o un commit). Un dataset o un space lleva su tipo delante, como en el Hub
     (`huggingface:datasets/dueño/nombre`, `huggingface.co/spaces/dueño/nombre`), y la fuente lo recibe en el dueño
     (`datasets/dueño`): así su clave y su pestaña no son las de un modelo homónimo. Los tres tipos usan la misma API,
     cada uno bajo su ruta (`/api/models/…`, `/api/datasets/…`, `/api/spaces/…`), y su página del Hub, bajo la suya.
   - huggingface.co responde con CORS para cualquier origen (`Access-Control-Allow-Origin` con el de la página, y
     `Link` entre las cabeceras expuestas; comprobado el 2026-12-07), así que la web lo lee directo, sin la app de
     escritorio. Cada consulta va sin cookies (`credentials: 'omit'`) y sin referer: la URL de la página no sale.
   - Sin token: solo repos públicos. Uno privado, uno que no existe y uno de acceso restringido (gated) responden
     401; los tres se dicen como «no se encontró», que nombra a los tres. Con el token de Ajustes (uno de lectura; ítem
     235) se leen los privados y los de acceso ya concedido: va como `Authorization: Bearer` en cada consulta, solo a
     huggingface.co, y entonces un 401 (salvo el de un repo restringido) es un token rechazado. En un repo público el
     Hub no mira el token: con uno inválido responde 200 (comprobado el 2026-12-23).
   - Las ramas y los tags salen de una sola consulta, `refs` (la que usa `list_repo_refs` del cliente de Python),
     en cada ciclo; sin los `refs/pr/N` de las discusiones, que la API solo da si se le piden. La rama por defecto
     es `main` (la del Hub); si el repo no la tiene, la primera por orden alfabético.
   - La lista de commits (`commits/<revisión>`, paginada con la cabecera `Link`) no trae los padres: la historia de
     una rama se dibuja como una línea, cada commit hijo del que le sigue en la lista. Se pide uno más que el tope
     de «Commits por rama» y ese último no se dibuja: es el padre del más viejo, así la ficha sabe que la historia
     sigue y «Cargar más historia» trae la tanda siguiente desde él. Un merge hecho con git se ve como un commit más.
   - Sin PRs, feed de eventos, checks, despliegues, árbol de archivos, cambios de un commit ni avatares (los de la
     CDN del Hub no están en la CSP): solo `connect-src` suma `https://huggingface.co`.
   - El Hub da unas 500 consultas cada 5 minutos por IP sin token y dice cuántas quedan en la cabecera `RateLimit`
     (`"api";r=405;t=2`: quedan 405 y la ventana se renueva en 2 s; la expone a la página). El ciclo va cada 60 s,
     carga como mucho LOADS ramas por ciclo y, si quedan RESERVE o menos, deja de cargar historia hasta que la
     ventana se renueve (un modelo con un punto de control por rama tiene cientos). Si contesta 429, se espera un
     minuto. */
(function (GB) {
  'use strict';
  const { U, i18n } = GB;
  const M = i18n.msg;
  const { ApiError } = GB.GitHubSource;
  const WEB = 'https://huggingface.co';
  /** Los tipos de repo del Hub que no son un modelo: van delante del dueño (`datasets/ana`), en la API y en la web. */
  const KINDS = new Set(['datasets', 'spaces']);
  const POLL_MS = 60000; // entre ciclos
  const PAGE = 100; // commits pedidos por página (el Hub da 50 si no se le dice)
  const MAX_PAGES = 4; // y páginas como mucho por historia pedida (un Hub que corte las páginas más cortas)
  const MAX_BRANCHES = 500; // ramas tomadas como mucho (un modelo con un punto de control por rama tiene cientos)
  const MAX_TAGS = 100;
  const LOADS = 6; // ramas por ciclo que se cargan de la lista de espera
  const RESERVE = 150; // consultas de la ventana del Hub que no se gastan en cargar historia (otras pestañas, la web del Hub)
  const WAIT_429 = 60000;
  const FIRST_MS = 1500;
  const BATCH_MS = 4000;
  const HARD = new Set(['rate', 'network', 'auth', 'aborted']);
  const hard = (err) => HARD.has(err?.kind);
  /** Los textos que nombran a GitHub, cambiados por los del servidor genérico (los de Forgejo dicen "el servidor"). */
  const TERMS = {
    'status.connecting': 'status.connectingHf',
    'err.network': 'err.networkForge',
    'err.timeout': 'err.timeoutForge',
  };
  const enc = encodeURIComponent;
  const SHA = /^[0-9a-f]{40}$/; // los commits del Hub son de git (SHA-1): lo demás no entra al grafo
  /** Un nombre de rama o de tag que se puede mostrar: texto, sin controles y de largo razonable. */
  const refName = (s) => (typeof s === 'string' && s.length > 0 && s.length <= 255 && !/[\u0000-\u001f\u007f]/.test(s) ? s : '');
  /** Un token que cabe en una cabecera: ASCII visible, sin espacios. Con otra cosa (un pegado con un salto en medio)
      `fetch` lanza un error que parece de red. */
  const TOKEN = /^[\x21-\x7e]{1,500}$/;
  /** El enlace `rel="next"` de la cabecera `Link`, o ''. */
  const nextLink = (link) => /<([^>]+)>\s*;\s*rel="?next"?/.exec(String(link || ''))?.[1] || '';

  class HuggingFaceSource extends GB.GitHubSource {
    /** `owner` es el usuario u organización del Hub, con `datasets/` o `spaces/` delante si el repo no es un modelo;
        `name`, el repo; `token`, el de Hugging Face. Queda aparte de `this.token`, que es el de GitHub y no va nunca al Hub
        (y que, si estuviera, prendería lo que solo da GitHub). */
    constructor({ owner, name, token = '', depth = 40, filter = '', pins = [], marks = true }) {
      super({ owner, name, token: '', depth, filter, pins, marks });
      this.hfToken = String(token || '').trim();
      const [first, ...rest] = String(owner).split('/');
      const kind = rest.length === 1 && KINDS.has(first) ? first : '';
      /** `models`, `datasets` o `spaces`: la ruta de la API; y lo que va delante del dueño en la web y en el nombre. */
      this.kind = kind || 'models';
      this.prefix = kind ? kind + '/' : '';
      this.hubOwner = kind ? rest[0] : String(owner);
      this.host = 'huggingface';
      this.mode = 'list';
      this.data.repo.url = this.web;
      this.data.repo.host = 'huggingface';
      this.data.repo.private = false;
      // lo que el Hub no da (o esta entrega todavía no lee): la app ve que no está y no lo ofrece ni lo consulta
      for (const k of ['files', 'commitDiff', 'prDetail', 'commitsByPath', 'fileLog', 'fileBlame', 'codeOwners', 'syncForks', 'syncCodeFrequency', 'syncCommitYear', 'syncHistory', 'syncWanted', 'syncOrigin', 'syncWaiting', 'syncCache', 'syncPages', 'syncPinned', 'syncFunding', 'syncReplies', 'syncDeployStatuses', 'syncScorecard', 'syncDependabot', 'syncCodeScanning', 'syncSecrets', 'syncMilestones', 'syncCiTimes', 'syncLanguages', 'syncStarters', 'syncParents', 'syncSubs', 'syncCommunity', 'syncAdvisories', 'syncDiscussions', 'syncFirstCommits', 'syncPrReviews']) this[k] = null;
    }

    /** El dueño y el nombre como los escribe el Hub una vez cargado el repo (así ninguna consulta pasa por su
        redirección), escapados y sin el tipo delante. */
    get path() {
      const { owner, name } = this.data.repo;
      const bare = String(owner).startsWith(this.prefix) ? String(owner).slice(this.prefix.length) : this.hubOwner;
      return `${enc(bare)}/${enc(name)}`;
    }

    /** La página del repo en el Hub: la de un dataset o un space, con su tipo delante. */
    get web() {
      return `${WEB}/${this.prefix}${this.path}`;
    }

    get base() {
      return `/api/${this.kind}/${this.path}`;
    }

    term(key) {
      return TERMS[key] || key;
    }

    /* ---------- HTTP ---------- */

    /** Una consulta a la API del Hub: `path` desde la raíz de huggingface.co o una URL entera que ya cuelga de él (la
        página siguiente de `Link`, ya comprobada). Sin cookies y sin referer; con el token de Hugging Face, si hay. */
    async api(path, { allow = [] } = {}) {
      const url = path.startsWith(WEB + '/') ? path : WEB + path;
      if (this.hfToken && !TOKEN.test(this.hfToken)) throw this.rejected();
      if (new URL(url).origin !== WEB) throw this.notFound(); // el token no sale nunca hacia otro servidor, venga como venga la ruta
      const headers = { Accept: 'application/json', ...(this.hfToken && { Authorization: `Bearer ${this.hfToken}` }) };
      const { res, body } = await this.request(url, { headers, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
      this.cost++;
      this.readQuota(res);
      if (allow.includes(res.status)) return { data: null, status: res.status, headers: res.headers };
      if (!res.ok) throw this.toError(res, body);
      if (body == null) throw new ApiError(M(this.term('err.network')), { kind: 'network' }); // llegó vacía o cortada
      return { data: body, status: res.status, headers: res.headers };
    }

    notFound() {
      return new ApiError(M('err.notFoundHf', { repo: `${this.owner}/${this.name}` }), { status: 404, kind: 'notfound' });
    }

    rejected() {
      return new ApiError(M('err.authHf'), { status: 401, kind: 'auth' });
    }

    toError(res, body) {
      // con token, un 401 lo rechaza; salvo que el Hub diga que el repo es de acceso restringido: ahí el token vale y falta el acceso
      if (res.status === 401 && this.hfToken && res.headers.get('X-Error-Code') !== 'GatedRepo') return this.rejected();
      // privado, inexistente o de acceso restringido: el Hub responde 401 a los tres (sin decir cuál), y 403 o 404 a veces
      if ([401, 403, 404].includes(res.status)) return this.notFound();
      if (res.status === 429) return new ApiError(M('err.rateForge'), { status: 429, kind: 'rate', resetAt: Date.now() + WAIT_429 });
      const msg = typeof body?.error === 'string' ? body.error.slice(0, 200) : '';
      return new ApiError(msg ? M('err.httpForge', { status: res.status, message: msg }) : M('err.httpNoMessageForge', { status: res.status }), {
        status: res.status,
        kind: 'http',
      });
    }

    nextDelay() {
      this.exhausted = false;
      this.throttled = false;
      return POLL_MS;
    }

    /** Sin consultas con su propio reloj: ramas y tags salen de `refs` en cada ciclo. */
    due() {
      return false;
    }

    /** Lo que queda de la ventana del Hub, de la cabecera `RateLimit` de la última respuesta (es de la IP: la comparten
        las pestañas del Hub y la web del Hub abierta al lado). */
    readQuota(res) {
      const h = String(res.headers?.get?.('RateLimit') || '');
      const r = /(?:^|[;,\s])r=(\d+)/.exec(h);
      if (!r) return;
      const t = Number(/(?:^|[;,\s])t=(\d+)/.exec(h)?.[1] ?? 300);
      this.quota = { remaining: Number(r[1]), resetAt: Date.now() + Math.min(t, 3600) * 1000 };
    }

    /** Ramas que se pueden cargar en este ciclo: LOADS, o ninguna si en la ventana del Hub quedan RESERVE consultas o
        menos (la ventana ya renovada cuenta como entera). */
    restBudget() {
      const q = this.quota;
      return q && Date.now() < q.resetAt && q.remaining <= RESERVE ? 0 : LOADS;
    }

    /** Las páginas del Hub de una rama, su historia, un commit o un archivo. El Hub no tiene una página que compare
        dos commits: la de la historia desde el más nuevo hace sus veces. */
    link(kind, a, b) {
      const u = this.data.repo.url;
      if (kind === 'tree') return `${u}/tree/${enc(a)}`;
      if (kind === 'commits') return `${u}/commits/${enc(a)}`;
      if (kind === 'commit') return `${u}/commit/${a}`;
      if (kind === 'compare') return `${u}/commits/${b}`;
      return `${u}/blob/${a}/${String(b).split('/').map(enc).join('/')}`;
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
      // si quedan ramas por cargar, los ciclos de seguido no vuelven a listar las ramas: solo cargan historia
      const continuing = this.more && !quiet && Date.now() - (this.lastPoll.branches || 0) < POLL_MS;
      if (!continuing) {
        await this.syncRefs(acts, quiet);
        this.lastPoll.branches = Date.now();
      }
      await this.fillBacklog(deadline);
      this.data.mode = this.mode;
      this.reseeded = reseed;
      this.gc();
      this.countPending();
      return acts;
    }

    /** El repo: su nombre como lo escribe el Hub (uno con otras mayúsculas, o uno que se mudó, redirige al suyo) y si
        es privado. Desde aquí las consultas van al nombre del Hub, y el de un dataset o un space lleva su tipo delante. */
    async loadRepo() {
      const { data: m } = await this.api(`${this.base}?expand%5B%5D=private`);
      const [owner, name, ...rest] = typeof m?.id === 'string' ? m.id.split('/') : [];
      const ok = (s) => typeof s === 'string' && /^[\w.-]{1,96}$/.test(s) && !/^\.+$/.test(s);
      const valid = !rest.length && ok(owner) && ok(name); // otra cosa (un id raro) deja el nombre escrito
      Object.assign(this.data.repo, { owner: valid ? this.prefix + owner : this.owner, name: valid ? name : this.name, private: m?.private === true, description: '', sizeKB: null });
      this.data.repo.url = this.web;
    }

    /** Ramas y tags, de una sola consulta. La rama por defecto va primero: de ella sale qué ramas se quieren mostrar. */
    async syncRefs(acts, quiet) {
      const { data } = await this.api(`${this.base}/refs`);
      const remote = new Map();
      for (const r of Array.isArray(data?.branches) ? data.branches : []) {
        const name = refName(r?.name);
        if (name && SHA.test(r?.targetCommit) && !remote.has(name)) remote.set(name, { sha: r.targetCommit, protected: false });
      }
      const names = [...remote.keys()].sort();
      // main, aunque aparezca después de otra; sin main, la que ya estaba mientras siga (una rama nueva que va antes por
      // orden alfabético no le quita el tronco al grafo)
      const def = this.data.repo.defaultBranch;
      this.data.repo.defaultBranch = remote.has('main') ? 'main' : remote.has(def) ? def : names[0] || null;
      // con más de MAX_BRANCHES, la por defecto y las fijadas siempre, y después por orden alfabético
      if (remote.size > MAX_BRANCHES) {
        const keep = new Set([this.data.repo.defaultBranch, ...this.pins].filter((n) => remote.has(n)));
        for (const n of names) if (keep.size < MAX_BRANCHES) keep.add(n);
        for (const n of names) if (!keep.has(n)) remote.delete(n);
      }
      await this.applyBranchList(acts, quiet, remote);
      this.data.totalExact = remote.size === names.length;
      if (!this.marks) return;
      const byCommit = new Map();
      let n = 0;
      for (const t of Array.isArray(data?.tags) ? data.tags : []) {
        const name = refName(t?.name);
        if (!name || !SHA.test(t?.targetCommit) || n++ >= MAX_TAGS) continue;
        (byCommit.get(t.targetCommit) || byCommit.set(t.targetCommit, []).get(t.targetCommit)).push(name);
      }
      this.data.tags = byCommit;
      this.data.tagsMore = n > MAX_TAGS;
    }

    /* ---------- commits ---------- */

    /** La historia de una cabeza (lo que pide fillBacklog): la tanda de siempre, hasta el tope de «Commits por rama». */
    async fetchBranch(sha) {
      return this.history(sha, this.depth);
    }

    /** Hasta `n` commits desde `rev`, cada uno hijo del siguiente de la lista, y uno más que no se dibuja: el padre
        del más viejo. Sigue la cabecera `Link` solo si apunta a la misma lista en huggingface.co. Devuelve la cabeza
        (o null si el Hub no la conoce); `added` recibe los commits nuevos. */
    async history(rev, n, added = null) {
      const want = n + 1;
      const list = [];
      const seen = new Set();
      const same = `${WEB}${this.base}/commits/`;
      let url = `${this.base}/commits/${enc(rev)}?limit=${Math.min(want, PAGE)}`;
      for (let page = 0; url && list.length < want && page < MAX_PAGES; page++) {
        const { data, headers } = await this.api(url, { allow: [404] });
        if (!Array.isArray(data)) break;
        for (const c of data) {
          if (!SHA.test(c?.id) || seen.has(c.id)) continue;
          seen.add(c.id);
          list.push(c);
        }
        const next = nextLink(headers?.get?.('Link'));
        url = next.startsWith(same) ? next : '';
      }
      const kept = list.slice(0, n);
      kept.forEach((c, i) => this.addCommit(c, list[i + 1]?.id || null) && added?.add(c.id));
      return kept[0]?.id || null;
    }

    /** Pasa un commit del Hub a la forma que entiende la fuente de GitHub: el título y el cuerpo juntos, como un
        mensaje de git, y el primero de sus autores (su usuario del Hub), sin avatar. */
    addCommit(c, parent = null) {
      if (!SHA.test(c?.id)) return false;
      const title = typeof c.title === 'string' ? c.title : '';
      const body = typeof c.message === 'string' ? c.message.trim() : '';
      const message = body && body !== title ? `${title}\n\n${body}` : title;
      const name = (Array.isArray(c.authors) ? c.authors : []).map((a) => (typeof a?.user === 'string' ? a.user.slice(0, 100) : '')).find(Boolean) || '';
      const date = typeof c.date === 'string' ? c.date : '';
      return super.addCommit({
        sha: c.id,
        parents: SHA.test(parent) ? [{ sha: parent }] : [],
        html_url: this.link('commit', c.id),
        commit: { message, author: { name, date }, committer: { date } },
        author: { login: name || null, avatar_url: null },
      });
    }

    /** «Cargar más» de la ficha de una rama: la tanda siguiente desde el padre del más viejo que se cargó. */
    async loadMore(name) {
      const b = this.data.branches.get(name);
      const from = b && U.historyCut(this.data.commits, b.sha);
      if (!from) return 0;
      const added = new Set();
      await this.history(from, this.depth, added);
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

    /** Una rama que se movió. Sin una API que compare dos commits, con lo cargado: si la cabeza anterior está en la
        historia nueva, es un push de los commits que faltaban; si la historia nueva llega entera hasta su raíz sin
        pasar por ella, fue reescrita (force-push); si se corta antes, se cuenta como push de lo que se ve. */
    async branchMoved(name, from, to) {
      const { commits } = this.data;
      const head = commits.get(to);
      const now = U.ancestors(commits, to).set;
      const force = !now.has(from) && !U.historyCut(commits, to);
      const before = now.has(from) ? U.ancestors(commits, from).set : new Set();
      const n = Math.max(1, [...now].filter((s) => !before.has(s)).length);
      const base = { branch: name, sha: to, actor: this.authorOf(to), detail: head ? U.firstLine(head.message) : '' };
      if (force) return this.activity('force', { ...base, was: from, title: M('act.force', { name }), detail: M('act.forceDetail', { sha: U.shortSha(to) }), url: this.link('commits', name) });
      return this.activity('push', { ...base, title: M('act.pushNew', { n, name }), url: n > 1 ? this.link('commits', name) : head?.url });
    }

    /** Sin edición de archivos ni tramos de un commit. */
    canEdit() {
      return false;
    }

    diffCheap() {
      return false;
    }
  }

  GB.HuggingFaceSource = HuggingFaceSource;
})(window.GB);
