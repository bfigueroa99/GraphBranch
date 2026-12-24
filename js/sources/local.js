/* GraphBranch — fuente de datos de un repositorio de esta máquina (solo en la app de escritorio).

   Hereda de la fuente de GitHub el ciclo de sondeo, la prioridad para traer la historia de las ramas
   de a poco, la comparación entre ciclos que da las actividades (ramas nuevas, movidas, borradas) y la
   limpieza de commits. Cambia de dónde sale todo: nada va a la red. El proceso principal lee la
   carpeta con `git` (electron/git.js) y la página solo conoce su id, el de una carpeta que el usuario
   eligió; sin GitHub ni cuota, sirve para repos privados, sin conexión y de cualquier servidor.

   - Las ramas son las locales (refs/heads), también las que nunca se publicaron, y las remotas (refs/remotes,
     `origin/x`) que no tienen una local con su nombre: lo que otro publicó y llegó con un fetch.
   - La historia de una rama sale de `git log`: lo suyo desde la rama por defecto (una rama nueva),
     lo nuevo desde su cabeza anterior (una rama que se movió) o sus últimos commits.
   - Cada cambio en .git (un commit, una rama nueva o borrada, un fetch) llega al instante porque el
     proceso principal vigila refs, packed-refs y HEAD; el sondeo cada POLL_MS es solo la red de
     seguridad por si el sistema no avisa.
   - Sin pull requests, sin eventos y sin enlaces a la web: no hay a dónde llevar. */
(function (GB) {
  'use strict';
  const { U, i18n } = GB;
  const M = i18n.msg;
  const { ApiError } = GB.GitHubSource;
  const POLL_MS = 4000;
  const FIRST_MS = 1500;
  const BATCH_MS = 4000;
  const BUDGET = 40; // historias de rama por ciclo: git local no cuesta cuota
  const TERMS = { 'status.connecting': 'status.connectingLocal' };

  /** De qué lenguaje es cada extensión, o cada archivo sin ella (ítem 355): los de código y de páginas, con el nombre que les da GitHub.
      Los datos (JSON, YAML…) y los textos no cuentan, como allí. */
  const LANGUAGES = {
    JavaScript: 'js mjs cjs jsx', TypeScript: 'ts tsx mts cts', Python: 'py pyw pyi', Java: 'java', Kotlin: 'kt kts',
    Swift: 'swift', 'Objective-C': 'm', C: 'c h', 'C++': 'cpp cc cxx hpp hh hxx', 'C#': 'cs', 'F#': 'fs fsx',
    'Visual Basic .NET': 'vb', Go: 'go', Rust: 'rs', Zig: 'zig', Ruby: 'rb rake gemspec rakefile gemfile', PHP: 'php',
    Perl: 'pl pm', Lua: 'lua', R: 'r', Julia: 'jl', Scala: 'scala sc', Groovy: 'groovy gradle', Clojure: 'clj cljs cljc edn',
    Elixir: 'ex exs', Erlang: 'erl hrl', Haskell: 'hs', OCaml: 'ml mli', Dart: 'dart', Nim: 'nim', Crystal: 'cr',
    Fortran: 'f90 f95 f03', Pascal: 'pas', Assembly: 'asm s', Shell: 'sh bash zsh', PowerShell: 'ps1 psm1', Batchfile: 'bat cmd',
    HTML: 'html htm', CSS: 'css', SCSS: 'scss', Sass: 'sass', Less: 'less', Vue: 'vue', Svelte: 'svelte', Astro: 'astro',
    Makefile: 'makefile mk', CMake: 'cmake', Dockerfile: 'dockerfile', HCL: 'tf hcl', Nix: 'nix', Solidity: 'sol',
    GDScript: 'gd', GLSL: 'glsl vert frag', HLSL: 'hlsl', 'Jupyter Notebook': 'ipynb', TeX: 'tex', 'Emacs Lisp': 'el',
    'Vim Script': 'vim', 'Common Lisp': 'lisp', Scheme: 'scm', Prolog: 'pro', Tcl: 'tcl', Verilog: 'v', VHDL: 'vhd vhdl',
    CoffeeScript: 'coffee', Handlebars: 'hbs', Pug: 'pug', Twig: 'twig', Jinja: 'j2 jinja', MDX: 'mdx', WebAssembly: 'wat',
    Cuda: 'cu', MATLAB: 'mlx',
  };
  const LANGUAGE_OF = new Map(Object.entries(LANGUAGES).flatMap(([name, exts]) => exts.split(' ').map((e) => [e, name])));

  class LocalGitSource extends GB.GitHubSource {
    /** `id`: el de la carpeta que dio el diálogo de la app de escritorio; `name`: su nombre, para mostrarlo. */
    constructor({ id, name, depth = 40, filter = '', pins = [], marks = true }) {
      super({ owner: id, name, token: '', depth, filter, pins, marks });
      this.host = 'local';
      this.id = id;
      this.mode = 'list';
      Object.assign(this.data.repo, { owner: 'local', url: null, host: 'local', local: true });
      this.prevHead = new Map(); // cabeza nueva -> la anterior de esa rama: de ahí se pide lo nuevo
      this.unfollow = null;
    }

    term(key) {
      return TERMS[key] || key;
    }

    /** Una carpeta de este equipo no pregunta nada por la red: lo que se herede y lo intente falla acá, sin mandar su nombre. */
    request() {
      return Promise.reject(this.toError({ kind: 'unknown' }));
    }

    get git() {
      return window.GBDesktop?.git || null;
    }

    /* ---------- git ---------- */

    /** Una llamada al proceso principal. Por IPC solo viaja el mensaje: el proceso principal le pone el tipo delante. */
    async call(fn, ...args) {
      const git = this.git;
      if (!git) throw this.toError({ kind: 'unknown' });
      try {
        return await git[fn](this.id, ...args);
      } catch (err) {
        throw this.toError(err);
      }
    }

    toError(err) {
      const m = /(nogit|notrepo|unknown|git): ([^]*)$/.exec(String(err?.message || ''));
      const kind = err?.kind || m?.[1] || 'git';
      if (kind === 'nogit') return new ApiError(M('err.noGit'), { kind: 'notfound' });
      if (kind === 'unknown' || kind === 'notrepo') return new ApiError(M('err.notFoundLocal', { repo: this.name }), { status: 404, kind: 'notfound' });
      return new ApiError(M('err.gitLocal', { message: (m?.[2] || err?.message || '').trim() }), { kind: 'http', git: true });
    }

    /** Una carpeta sin commits, por su nombre (el dueño es un id interno), y mirada tan seguido como las demás: no gasta cuota. */
    empty() {
      return new ApiError(M('err.empty', { repo: this.name }), { kind: 'empty' });
    }

    emptyMs() {
      return POLL_MS;
    }

    /** El proceso principal avisa de cada cambio en las ramas: el ciclo siguiente va ya. */
    wake() {
      super.wake();
      const git = this.git;
      if (!git || this.unfollow) return;
      const off = git.onChange((id) => {
        if (id !== this.id) return;
        this.ownersAsk = null; // un checkout o un commit pueden cambiar el CODEOWNERS de HEAD: el panel siguiente lo pide de nuevo
        if (this.running && !this.paused) this.busy ? (this.again = true) : this.loop();
      });
      git.watch(this.id).catch(() => {});
      this.unfollow = () => {
        off();
        git.unwatch(this.id).catch(() => {});
      };
    }

    stop() {
      super.stop();
      this.unfollow?.();
      this.unfollow = null;
    }

    nextDelay() {
      this.exhausted = false;
      this.throttled = false;
      return POLL_MS;
    }

    restBudget() {
      return BUDGET;
    }

    due() {
      return false;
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
      const info = await this.call('branches', this.marks); // sin tags en Ajustes, git no los lista
      Object.assign(this.data.repo, { name: info.name || this.name, defaultBranch: info.defaultBranch });
      if (this.marks) this.setTags(info.tags);
      if (reseed !== this.reseeded) this.prune();
      const remote = new Map(info.branches.map((b) => [b.name, { sha: b.sha, protected: false, date: b.date }]));
      // de dónde viene cada cabeza nueva: lo que falta se pide desde ahí
      this.prevHead.clear();
      for (const [name, b] of remote) {
        const was = this.data.branches.get(name)?.sha || this.remoteHeads.get(name)?.sha;
        if (was && was !== b.sha) this.prevHead.set(b.sha, was);
      }
      await this.applyBranchList(acts, quiet, remote);
      for (const [name, e] of this.known) e.date = remote.get(name)?.date || 0;
      await this.fillBacklog(deadline);
      this.data.totalExact = true;
      this.data.mode = this.mode;
      this.reseeded = reseed;
      this.gc();
      this.countPending();
      return acts;
    }

    /** Los tags de la carpeta (ítem 351), que llegan con las ramas: sin otra llamada. */
    setTags(list) {
      const byCommit = new Map();
      for (const [name, sha] of Array.isArray(list) ? list : []) (byCommit.get(sha) || byCommit.set(sha, []).get(sha)).push(name);
      this.data.tags = byCommit;
      this.data.tagsMore = Array.isArray(list) && list.length >= 1000;
    }

    /* ---------- commits ---------- */

    async ensureHistory(shas) {
      const { commits } = this.data;
      for (const sha of new Set(shas)) if (sha && !commits.has(sha)) await this.fetchBranch(sha);
    }

    /** Trae la historia de una cabeza y devuelve su sha (o null si ya no existe). */
    async fetchBranch(sha) {
      const { commits, branches, repo } = this.data;
      const def = branches.get(repo.defaultBranch);
      const from = this.prevHead.get(sha) || (def && def.sha !== sha ? def.sha : null);
      // lo nuevo de una rama que se movió, lo suyo en una nueva, o los últimos commits
      const list = await this.call('log', sha, from && commits.has(from) ? from : null, this.depth * 2).catch((err) => {
        if (err.kind === 'notfound' || err.kind === 'http') return [];
        throw err;
      });
      for (const c of list) this.addCommit(c);
      return commits.has(sha) ? sha : null;
    }

    addCommit(c) {
      if (!c?.sha || this.data.commits.has(c.sha)) return false;
      this.data.commits.set(c.sha, {
        sha: c.sha,
        parents: c.parents || [],
        message: c.message || '',
        author: { name: c.name || '', login: null, avatar: null },
        date: c.date || Date.now(),
        url: null,
        ...(Array.isArray(c.paths) ? { paths: c.paths.filter((p) => typeof p === 'string').slice(0, 200) } : {}), // los archivos que tocó (ítem 253)
        ...(GB.agents ? { agent: GB.agents.detect({ name: c.name, email: c.email }, c.message), co: GB.agents.peopleWith({ name: c.name, email: c.email }, c.message) } : {}), // js/agents.js
      });
      this.kids = null;
      return true;
    }

    branchCreated(name, sha) {
      const a = super.branchCreated(name, sha);
      a.url = null;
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
        // la cabeza anterior no está en lo cargado: si no es ancestro de la nueva, fue una reescritura
        try {
          force = !(await this.call('isAncestor', from, to));
        } catch {
          force = true;
        }
      }
      const base = { branch: name, sha: to, actor: this.authorOf(to), detail: head ? U.firstLine(head.message) : '' };
      if (force) return this.activity('force', { ...base, was: from, title: M('act.force', { name }), detail: M('act.forceDetail', { sha: U.shortSha(to) }) });
      if (head && head.parents.length > 1) return this.activity('merge', { ...base, title: M('act.merge', { name }) });
      return this.activity('push', { ...base, title: M('act.pushNew', { n: count || 1, name }) });
    }

    /** Por delante y por detrás, en la ficha de una rama: de la rama por defecto (ítem 365) y de la remota que sigue, o si
        falta publicarla (ítem 366). Aquí lo cuenta git. La de una remota cambia con cada fetch: no se guarda. */
    givesAhead(name) {
      return typeof this.git?.ahead === 'function' && this.data.branches.has(name);
    }

    async aheadBehind(name) {
      if (!this.givesAhead(name)) return null;
      const { repo, branches } = this.data;
      // si una de las dos falla, la otra se dice igual
      const lines = await Promise.allSettled([name !== repo.defaultBranch && branches.has(repo.defaultBranch) ? super.aheadBehind(name) : null, this.call('upstream', name)]);
      if (lines.every((l) => l.status === 'rejected')) throw lines[1].reason;
      return lines.map((l) => l.value ?? null);
    }

    askAhead(from, to) {
      return this.call('ahead', from, to);
    }

    /* ---------- salud del repo ---------- */

    /** Un dato de la salud que saca git, en `data[field]`: `ask` recibe la cabeza de la rama por defecto. Solo al abrir el panel,
        nunca dos a la vez y no más de una vez por minuto. Si git no puede, la sección no sale. Devuelve si preguntó. */
    fromGit(field, ask) {
      const head = this.data.branches.get(this.data.repo.defaultBranch)?.sha;
      this.statsAsk ||= {};
      if (this.statsAsk[field]) return this.statsAsk[field].then(() => false);
      if (!head || (this.lastPoll[field] && Date.now() - this.lastPoll[field] < 60000)) return Promise.resolve(false);
      this.lastPoll[field] = Date.now();
      this.statsAsk[field] = ask(head)
        .then(
          (got) => (this.data[field] = { state: 'ok', ...got }),
          () => (this.data[field] = { state: 'none', weeks: [], list: [] })
        )
        .then(() => true)
        .finally(() => (this.statsAsk[field] = null));
      return this.statsAsk[field];
    }

    /** Quién hizo commits en toda la historia de la rama por defecto (ítem 352). */
    syncHistory() {
      return this.fromGit('history', async (head) => ({
        weeks: (await this.call('people', head)).map((p) => ({ login: p.name, total: p.weeks.reduce((sum, [, n]) => sum + n, 0), weeks: p.weeks.map(([t, n]) => [t * 1000, n]) })),
      }));
    }

    /** Los commits de cada día del último año (ítem 353). */
    syncCommitYear() {
      return this.fromGit('commitYear', async (head) => ({ weeks: await this.call('year', head) }));
    }

    /** Líneas añadidas y borradas por semana (ítem 354). */
    syncCodeFrequency() {
      return this.fromGit('codeFreq', async (head) => ({ weeks: await this.call('lines', head) }));
    }

    /** Los lenguajes (ítem 355): los bytes de cada uno en la rama por defecto, por la extensión de sus archivos. */
    syncLanguages() {
      return this.fromGit('languages', async (head) => {
        const by = {};
        for (const [ext, bytes] of await this.call('sizes', head)) {
          const name = LANGUAGE_OF.get(ext);
          if (name) by[name] = (by[name] || 0) + bytes;
        }
        return GB.GitHubSource.health.languagesOf(by);
      });
    }

    /** Lo guardado con `git stash` (ítem 361): trabajo que no está en ninguna rama y se olvida. */
    syncStashes() {
      return this.fromGit('stashes', async () => ({ list: await this.call('stashes') }));
    }

    /** Las otras carpetas de trabajo del repo (ítem 362). */
    syncWorktrees() {
      return this.fromGit('worktrees', async () => ({ list: await this.call('worktrees') }));
    }

    /** Las ramas con commits que solo están en este equipo (ítem 363). */
    syncUnpushed() {
      return this.fromGit('unpushed', async () => ({ list: await this.call('unpushed') }));
    }

    /* ---------- archivos (los planetas del modo galaxias) ---------- */

    async files({ sha, isDefault }) {
      const def = this.data.branches.get(this.data.repo.defaultBranch);
      if (isDefault || !def) {
        const r = await this.call('files', sha, null);
        return { kind: 'tree', files: r.files.map((f) => ({ ...f, url: null })), truncated: !!r.truncated };
      }
      const r = await this.call('files', sha, def.sha);
      return { kind: 'diff', base: def.name, files: r.files.map((f) => ({ ...f, url: null })), truncated: !!r.truncated };
    }

    /** Cuándo cambió por última vez cada archivo (ítem 241): { at: Map(ruta -> ms), before } o null. Va aparte de `files`
        porque leer la historia puede tardar: los planetas salen antes, y toman su edad al llegar. */
    async fileAges({ sha, isDefault }) {
      const def = this.data.branches.get(this.data.repo.defaultBranch);
      const r = await this.call('ages', sha, isDefault || !def ? null : def.sha);
      return r && { at: new Map(r.at), before: r.before };
    }

    /** Quién tocó un archivo y el filtro por ruta (ítem 339): lo contesta git, sin consultas. */
    askPath(sha, path, n) {
      return this.call('pathLog', sha, path, n);
    }

    async fileBlame(path, sha) {
      const rows = path && sha ? await this.call('blame', sha, path) : [];
      return rows.length ? rows : null;
    }

    /* ---------- los cambios de un commit (el panel de js/diff.js) ---------- */

    async commitDiff(sha) {
      const r = await this.call('diff', sha);
      return { files: GB.diff.parseGit(r.text), truncated: !!r.truncated };
    }

    /** El CODEOWNERS de HEAD, la rama sacada (ítem 246): { path, text } o null, del proceso principal (electron/git.js).
        `codeOwners` (de la fuente de GitHub) lo pide una vez y lo recuerda hasta que el vigilante avisa de un cambio. */
    async askCodeOwners() {
      const r = await this.call('codeOwners');
      return r && typeof r.path === 'string' ? { path: r.path, text: typeof r.text === 'string' ? r.text : '' } : null;
    }

    /** git local no gasta cuota: los commits vecinos se adelantan. */
    diffCheap() {
      return true;
    }
  }

  GB.LocalGitSource = LocalGitSource;
})(window.GB);
