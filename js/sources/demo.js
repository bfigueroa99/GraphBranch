/* GraphBranch — repositorio simulado. Genera historia, ramas, PRs e issues
   con la misma forma de datos que la fuente de GitHub, para ver la app en
   movimiento sin conexión ni token. Todo lo que muestra es ficticio. */
(function (GB) {
  'use strict';
  const { U, i18n } = GB;
  /* mensaje diferido: se traduce al mostrarlo (ver i18n.js) */
  const MSG = i18n.msg;
  /** El tamaño de un PR de la demo (ítem 254): sale de su número, así no cambia lo que la demo sortea después; uno de cada cinco es grande y otro, chico. */
  const demoSize = (n) => ({ add: n % 5 === 1 ? 560 + (n % 7) * 30 : n % 5 === 3 ? 6 + (n % 40) : 8 + ((n * 37) % 380), del: (n * 13) % 90, files: 1 + (n % 9) });
  /** Los issues que cierra un PR de la demo (ítem 283), también por su número: uno de cada tres no cierra ninguno y uno de cada cuatro, dos. */
  const DEMO_ISSUES = ['Search ignores accents', 'Slow start with many branches', 'Colors are hard to tell apart', 'Crash when the list is empty', 'Remember the last filter'];
  const demoCloses = (n) => (n % 3 ? { total: 1 + (n % 4 === 0), list: [n - 23, n - 41].slice(0, 1 + (n % 4 === 0)).map((k) => ({ number: Math.max(1, k), title: DEMO_ISSUES[Math.max(1, k) % 5], repo: '', url: null })) } : null);

  const AUTHORS = [
    { name: 'Valentina Rojas', login: 'vrojas' },
    { name: 'Matías Soto', login: 'msoto' },
    { name: 'Camila Fuentes', login: 'cfuentes' },
    { name: 'Diego Muñoz', login: 'dmunoz' },
    { name: 'Josefa Pérez', login: 'jperez' },
    { name: 'Tomás Araya', login: 'taraya' },
  ];

  /* agentes de la demo (js/agents.js los reconoce como en un repo real): dos sesiones de Claude Code que se pasan una
     rama, la app de Claude que abre su PR, Copilot que revisa y Dependabot que sube una dependencia */
  const CLAUDE_A = { name: 'Claude', login: null, session: '01DemoOrbitaKq7Xz2' };
  const CLAUDE_B = { name: 'Claude', login: null, session: '01DemoOrbitaRf4Wd9' };
  const CLAUDES = [CLAUDE_A, CLAUDE_B];
  const CLAUDE_APP = { name: 'claude[bot]', login: 'claude[bot]' };
  const COPILOT = { name: 'Copilot', login: 'Copilot' };
  const DEPENDABOT = { name: 'dependabot[bot]', login: 'dependabot[bot]' };
  /** El mensaje de un commit de una sesión de Claude Code, con los trailers que deja la herramienta. */
  const signed = (msg, a) => (a.session ? `${msg}\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>\nClaude-Session: https://claude.ai/code/session_${a.session}` : msg);
  /** La firma de cada commit de la demo (ítem 230), como la da la fuente de GitHub (`{ ok }` o `{ ok: false, state }`) y
      siempre la misma por autor, sin gastar el azar de la demo: GitHub firma los de sus bots (Copilot, Dependabot, la app de
      Claude), casi todas las personas firman los suyos, dos no firman, las sesiones de Claude Code tampoco y la llave de
      una venció (firmado, sin verificar). */
  const NO_SIGN = new Set(['msoto', 'taraya']);
  const sigOf = (a) => (!a?.login || NO_SIGN.has(a.login) ? { ok: false, state: 'UNSIGNED' } : a.login === 'dmunoz' ? { ok: false, state: 'EXPIRED_KEY' } : { ok: true });

  /* ramas de ejemplo: [nombre, ámbito]. Son identificadores, así que van en inglés para cualquier idioma */
  const NEW_BRANCHES = [
    ['feature/notifications', 'notif'],
    ['feature/search', 'search'],
    ['feature/export-csv', 'export'],
    ['feature/profile', 'profile'],
    ['feature/i18n', 'i18n'],
    ['feature/onboarding', 'onboarding'],
    ['fix/pagination', 'pager'],
    ['fix/login-timeout', 'auth'],
    ['fix/ios-scroll', 'ui'],
    ['feature/webhooks', 'hooks'],
    ['feature/charts', 'charts'],
    ['fix/worker-memory', 'worker'],
    ['claude/csv-import', 'import'], // las ramas claude/* las trabajan las sesiones de Claude Code
    ['claude/a11y-audit', 'a11y'],
  ];

  const PREHISTORY = 12; // commits de main de antes de la semilla, sin cargar (ver prehistory)
  const MORE_BATCH = 6; // los que trae cada «Cargar más» en la demo

  function mulberry32(seed) {
    return function () {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  class DemoSource extends U.Emitter {
    constructor() {
      super();
      this.data = {
        repo: { owner: 'acme', name: 'orbita', defaultBranch: 'main', url: null, demo: true, topics: ['kanban', 'productivity', 'offline-first'].map((name) => ({ name, url: `https://github.com/topics/${name}?o=desc&s=stars` })) },
        mode: 'demo',
        branches: new Map(),
        commits: new Map(),
        pulls: new Map(),
        ci: new Map(), // rama -> 'success' | 'failure' | 'pending'
        tags: new Map(), // commit -> [tag]
        deploys: new Map(), // entorno -> { sha, ref, status }: status como los de GitHub (success, failure, in_progress…)
        forks: [],
        totalBranches: 0,
        loaded: false,
      };
      this.C = GB.demoContent[i18n.locale] || GB.demoContent[i18n.locale.split('-')[0]] || GB.demoContent.en;
      // el azar de cada demo; las pruebas del navegador lo fijan para que una segunda carga (o repetir un fallo) dé la misma
      this.rnd = mulberry32(Number.isInteger(window.__gbDemoSeed) ? window.__gbDemoSeed : Date.now() % 100000);
      this.prSeq = 30;
      this.issueSeq = 85;
      this.release = [1, 4, 0];
      this.openIssues = [];
      this.older = new Map(); // historia que no está cargada (la de antes de la semilla y lo que trim() saca): «Cargar más» la trae
      this.kept = new Set(); // lo traído con «Cargar más»: trim() no lo vuelve a sacar por viejo
      this.timers = new Set();
      this.running = false;
      this.paused = false;
      this.history = [];
    }

    /* ---------- utilidades ---------- */
    pick(arr) {
      return arr[Math.floor(this.rnd() * arr.length)];
    }
    chance(p) {
      return this.rnd() < p;
    }
    sha() {
      let s = '';
      for (let i = 0; i < 40; i++) s += Math.floor(this.rnd() * 16).toString(16);
      return s;
    }
    actor(a) {
      return { name: a.name, login: a.login, avatar: null };
    }
    later(ms, fn) {
      const id = setTimeout(() => {
        this.timers.delete(id);
        if (!this.running) return;
        if (this.paused) this.later(1000, fn);
        else fn();
      }, ms);
      this.timers.add(id);
    }

    act(kind, fields, time = Date.now()) {
      return { id: `demo:${kind}:${time}:${Math.random().toString(36).slice(2, 8)}`, kind, time, ...fields };
    }

    /* ---------- operaciones git simuladas ---------- */

    commit(branch, message, author, time, extraParents = []) {
      const b = this.data.branches.get(branch);
      const c = {
        sha: this.sha(),
        parents: [b.sha, ...extraParents].filter(Boolean),
        message: signed(message, author),
        author: this.actor(author),
        date: time,
        url: null,
        sig: sigOf(author),
      };
      this.data.commits.set(c.sha, c);
      b.sha = c.sha;
      if (branch === 'develop' && this.data.deploys.has('staging')) this.data.deploys.set('staging', { sha: c.sha, ref: 'develop', status: 'in_progress' }); // staging sigue a develop: cada push lo vuelve a desplegar
      b.own = (b.own || 0) + 1;
      b.movedAt = time;
      return c;
    }

    /** En la demo no hay archivos: una ruta "toca" los commits cuyo titular nombra su último tramo (p. ej. `src/auth`);
        si ninguno lo nombra, su nombre sin extensión (`tests/auth/auth.test.ts` → auth) o la carpeta que lo contiene.
        Solo el titular: los trailers de los commits de agente (`Co-Authored-By`, `Claude-Session`) no nombran rutas. */
    async commitsByPath(path) {
      const parts = String(path || '').trim().replace(/\/+$/g, '').toLowerCase().split('/');
      const last = parts.pop() || '';
      const out = new Set();
      for (const word of [last, last.split('.')[0], parts.pop()]) {
        if (!word) continue;
        for (const c of this.data.commits.values()) if (U.firstLine(c.message).toLowerCase().includes(word)) out.add(c.sha);
        if (out.size) break;
      }
      return out;
    }

    /** Como en GitHub: los últimos commits que tocaron la ruta, del más nuevo al más viejo, desde `sha`. */
    async fileLog(path, sha, n = 8) {
      const upTo = this.data.commits.get(sha)?.date ?? Infinity;
      const touched = new Set(await this.commitsByPath(path));
      // el commit desde el que se pregunta cambió el archivo (está en su diff): nunca queda fuera de su historial
      if (this.data.commits.has(sha)) touched.add(sha);
      return [...touched]
        .map((id) => this.data.commits.get(id))
        .filter((c) => c && c.date <= upTo)
        .sort((a, b) => b.date - a.date)
        .slice(0, n)
        .map((c) => ({ sha: c.sha, author: c.author?.name || c.author?.login || '', date: c.date, message: U.firstLine(c.message) }));
    }

    /** Blame de la demo: las líneas (120, inventadas) se reparten entre los commits de `fileLog`, el más nuevo al final. */
    async fileBlame(path, sha) {
      const log = await this.fileLog(path, sha, 6);
      if (!log.length) return null;
      const total = 120;
      const size = Math.ceil(total / log.length);
      return [...log].reverse().map((e, i) => ({ ...e, from: i * size + 1, to: Math.min(total, (i + 1) * size) }));
    }

    /** El CODEOWNERS de la demo (en `.github/`, como lo busca GitHub): todo archivo que inventan sus cambios tiene dueño. */
    codeOwners() {
      const text = [
        '# Dueños del código de la demo: el último patrón que coincide manda',
        '*                     @vrojas',
        '/src/                 @msoto @demo/frontend',
        '/src/api/             @cfuentes @demo/backend',
        '/src/auth/            @dmunoz @demo/seguridad',
        '*.css                 @demo/diseno',
        '/tests/               @jperez',
        '/docs/                @taraya',
        '/README.md            @taraya @vrojas',
        '/.github/             @demo/plataforma',
        'package*.json         @demo/plataforma',
        '/vite.config.ts       @demo/plataforma',
      ].join('\n');
      return new Promise((resolve) => setTimeout(() => resolve({ path: '.github/CODEOWNERS', text }), 120));
    }

    createBranch(name, from, scope, time) {
      const base = this.data.branches.get(from);
      this.data.branches.set(name, {
        name,
        sha: base.sha,
        isDefault: false,
        protected: false,
        movedAt: time,
        base: from,
        scope,
        own: 0,
        createdAt: time,
      });
      this.data.totalBranches = this.data.branches.size;
    }

    message(b) {
      const pool = b.name === 'develop' ? this.C.develop : b.name.startsWith('fix/') ? this.C.fix : this.C.feature;
      return this.pick(pool).replace('{s}', b.scope || 'app');
    }

    /* ---------- historia inicial ---------- */

    seed() {
      const H = this.history;
      const S = this.C.seed;
      const [V, M, C, D, J, T] = AUTHORS;
      let t = Date.now() - 3.1 * 864e5;
      const step = (min = 35, max = 140) => (t += (min + this.rnd() * (max - min)) * 60e3);
      const push = (branch, author, msg) => {
        const c = this.commit(branch, msg, author, step());
        H.push(this.act('push', { title: MSG('act.pushCommits', { n: 1, name: branch }), detail: msg, branch, sha: c.sha, actor: this.actor(author) }, c.date));
        return c;
      };
      const create = (name, from, scope, author) => {
        this.createBranch(name, from, scope, step(10, 30));
        H.push(this.act('branch-create', { title: MSG('act.branchCreated', { name }), detail: MSG('act.branchFromOnly', { from }), branch: name, actor: this.actor(author) }, t));
      };
      // `reviews`: las revisiones del PR antes de fusionarlo, cada una [tipo, quién, en qué fracción del tiempo que estuvo
      // abierto]; con ellas el panel de salud parte su tiempo de ciclo en etapas (el que no trae ninguna, sin revisión)
      const merge = (head, base, num, author, del, reviews = []) => {
        const hb = this.data.branches.get(head);
        const msg = `Merge pull request #${num} from acme/${head}`;
        const c = this.commit(base, msg, author, step(), [hb.sha]);
        const openedAt = Math.max(hb.createdAt || 0, c.date - (4 + this.rnd() * 44) * 36e5); // nunca antes de que existiera su rama
        for (const [kind, who, f] of reviews) {
          const title = MSG(kind === 'review-ok' ? 'act.prApproved' : kind === 'review-changes' ? 'act.prChanges' : 'act.prReview', { num });
          H.push(this.act(kind, { title, detail: kind === 'review-ok' ? hb.prTitle || msg : this.C.comments[0], branch: head, actor: this.actor(who), number: num }, openedAt + f * (c.date - openedAt)));
        }
        H.push(this.act('pr-merge', { title: MSG('act.prMergedInto', { num, base }), detail: hb.prTitle || msg, ref: `${head} → ${base}`, branch: base, sha: c.sha, actor: this.actor(author), number: num, openedAt }, c.date));
        if (del) {
          this.data.branches.delete(head);
          H.push(this.act('branch-delete', { title: MSG('act.branchDeleted', { name: head }), detail: MSG('act.branchDeletedMerged', { into: base }), branch: head }, t + 20e3));
        }
        return c;
      };

      this.data.branches.set('main', { name: 'main', sha: this.prehistory(t), isDefault: true, protected: true, movedAt: t, scope: 'core', own: 0 });
      const first = push('main', V, S.initial);
      push('main', M, S.health);
      push('main', V, S.install);
      create('develop', 'main', 'core', V);
      this.data.branches.get('develop').protected = true;
      push('develop', C, S.layout);
      push('develop', D, S.userModel);
      create('fix/empty-payload', 'main', 'api', M);
      push('fix/empty-payload', M, S.emptyPayload);
      this.data.branches.get('fix/empty-payload').prTitle = S.emptyPayloadPr;
      merge('fix/empty-payload', 'main', 31, V, true, [['review-ok', V, 0.6]]);
      push('develop', D, S.sessionTests);
      create('feature/login', 'develop', 'login', J);
      push('feature/login', J, S.loginForm);
      push('develop', C, S.tokens);
      create('feature/dark-mode', 'develop', 'theme', T);
      push('feature/login', J, S.oauth);
      push('feature/dark-mode', T, S.darkVars);
      this.data.branches.get('develop').prTitle = 'Release 1.4';
      const rel = merge('develop', 'main', 34, V, false, [['review-changes', M, 0.3], ['review-ok', M, 0.8]]);
      this.data.tags.set(first.sha, ['v1.0.0']);
      this.data.tags.set(rel.sha, ['v1.4.0']);
      this.data.deploys.set('production', { sha: rel.sha, ref: 'main', status: 'success' });
      // líneas añadidas y borradas por semana, como las daría /stats/code_frequency: cifras propias de las últimas 8 semanas (la actual, a medias)
      this.data.codeFreq = { state: 'ok', weeks: [[1840, 420], [960, 310], [2310, 1205], [640, 180], [1475, 890], [3120, 1460], [880, 240], [415, 95]].map(([added, deleted], i) => ({ time: Date.now() - ((7 - i) * 7 + 2) * 864e5, added, deleted })) };
      // los commits por día del último año, como los daría /stats/commit_activity: un ritmo propio, siempre el mismo, con una pausa
      const sunday = Math.floor((Date.now() / 864e5 + 4) / 7) * 7 - 4; // el 1 de enero de 1970 fue jueves
      this.data.commitYear = { state: 'ok', weeks: Array.from({ length: 52 }, (_, w) => ({ time: (sunday - (51 - w) * 7) * 864e5, days: Array.from({ length: 7 }, (_, d) => (w > 17 && w < 21 ? 0 : Math.max(0, ((w * 7 + d) * 37) % 11 - (d === 0 || d === 6 ? 8 : 4) + (w > 40 ? 2 : 0)))) })) };
      // quién hizo commits en toda la historia, como lo daría /stats/contributors: quien empezó, quien se fue y quienes siguen
      const lapse = (login, from, to, n) => { const weeks = Array.from({ length: from - to + 1 }, (_, i) => [(sunday - (from - i) * 7) * 864e5, Math.max(1, (i * 5 + n) % (n + 3))]); return { login, weeks, total: weeks.reduce((s, w) => s + w[1], 0) }; };
      this.data.history = { state: 'ok', weeks: [lapse('vrojas', 150, 0, 9), lapse('msoto', 170, 62, 11), lapse('cfuentes', 96, 0, 6), lapse('dmunoz', 70, 1, 5), lapse('jperez', 48, 20, 4), lapse('taraya', 14, 0, 3)].sort((a, b) => b.total - a.total) };
      // el puntaje de OpenSSF Scorecard, como lo daría api.scorecard.dev (sus motivos van en inglés, como los de la API):
      // un análisis de hace 3 días, con las comprobaciones de un proyecto chico y una no concluyente (-1)
      this.data.scorecard = {
        state: 'ok',
        score: 6.2,
        date: Date.now() - 3 * 864e5,
        checks: [
          ['Maintained', 10, '30 commit(s) and 12 issue activity found in the last 90 days -- score normalized to 10'],
          ['Code-Review', 4, 'Found 6/15 approved changesets -- score normalized to 4'],
          ['Branch-Protection', 3, 'branch protection is not maximal on development and all release branches'],
          ['Pinned-Dependencies', 7, 'dependency not pinned by hash detected -- score normalized to 7'],
          ['Security-Policy', 0, 'security policy file not detected'],
          ['Packaging', -1, 'packaging workflow not detected'],
          ['License', 10, 'license file detected'],
          ['Dependency-Update-Tool', 10, 'update tool detected'],
        ].map(([name, score, reason]) => ({ name, score, reason })),
      };
      // las alertas de Dependabot abiertas, como las contaría la fuente de GitHub (solo las cifras, ítem 232): una de cada
      // gravedad por lo menos, para que se vean todas; la demo no es un repo de GitHub, así que la salud no lleva enlace
      this.data.dependabot = { state: 'ok', critical: 1, high: 2, medium: 4, low: 3, more: false };
      this.data.codeScanning = { state: 'ok', critical: 0, high: 1, medium: 2, low: 0, other: 3, tools: [{ name: 'CodeQL', count: 5 }, { name: 'zizmor', count: 1 }], more: false }; // y las del análisis del código (ítem 296)
      this.data.secrets = { state: 'ok', total: 2, active: 1, types: [{ name: 'Slack API Token', count: 1 }, { name: 'Stripe API Key', count: 1 }], more: false }; // y las de secretos expuestos (ítem 297)
      // cuánto tardaron las últimas corridas del CI en main, como las daría la fuente de GitHub (ítem 259): uno que se volvió
      // más lento y a veces falla (ítem 277), uno estable y uno con pocas corridas, que no se compara
      const mins = (...list) => list.map((m) => m * 6e4);
      this.data.ciTimes = {
        state: 'ok',
        branch: 'main',
        list: [
          { name: 'CI', runs: mins(12, 11, 13, 12, 8, 8, 7, 8), total: 11, failed: 3, retried: 2 },
          { name: 'Deploy', runs: mins(3, 3, 4, 3, 3, 3), total: 6, failed: 0, retried: 0 },
          { name: 'Lint', runs: mins(0.7, 0.6), total: 2, failed: 0, retried: 0 },
        ],
      };
      // los lenguajes, como los daría la fuente de GitHub (ítem 271)
      this.data.languages = { state: 'ok', list: [['TypeScript', 412300], ['CSS', 88100], ['Python', 46200], ['HTML', 21900], ['Shell', 6100], ['Dockerfile', 1400], ['Makefile', 700], ['Batchfile', 180]].map(([name, bytes]) => ({ name, bytes })) };
      // las descargas de los últimos releases, como las daría la fuente de GitHub (ítem 281): el nuevo todavía va detrás del anterior
      this.data.downloads = { state: 'ok', list: [['v2.2.0', 4, 1284, 4], ['v2.1.1', 19, 9630, 4], ['v2.1.0', 33, 2175, 3]].map(([tag, days, downloads, files]) => ({ tag, time: Date.now() - days * 86400000, downloads, files, fixed: tag === 'v2.2.0' })) };
      // las visitas y los clones de 14 días y de dónde llegan, como los daría la fuente de GitHub (ítem 288)
      const today = Math.floor(Date.now() / 86400000) * 86400000;
      const daily = (list, uniques) => ({ state: 'ok', count: list.reduce((a, b) => a + b, 0), uniques, days: list.map((n, i) => ({ day: today - (list.length - 1 - i) * 86400000, n })) });
      this.data.views = daily([82, 75, 31, 28, 90, 104, 97, 88, 79, 35, 30, 412, 236, 121], 389);
      this.data.clones = daily([9, 7, 2, 0, 11, 8, 12, 6, 9, 1, 3, 24, 17, 10], 64);
      this.data.referrers = { state: 'ok', list: [['github.com', 502, 168], ['Google', 311, 122], ['news.ycombinator.com', 287, 201], ['dev.to', 44, 31]].map(([name, count, uniques]) => ({ name, count, uniques })) };
      this.data.replies = { state: 'ok', from: Date.now() - 41 * 864e5, rows: [2, 5, 7, 26, 71, null, null].map((h, i) => ({ number: 930 + i, wait: h && h * 36e5 })) };
      this.data.cache = { state: 'ok', bytes: 9.7 * 1024 ** 3, count: 38, limit: 10 * 1024 ** 3 };
      this.data.pages = { state: 'ok', status: 'errored', error: 'Page build failed: docs/index.md', sha: '', at: Date.now() - 2 * 864e5, site: null };
      this.data.waiting = { state: 'ok', total: 1, list: [{ id: 5120, name: 'Deploy', title: 'Release v1.4.0', branch: 'main', since: Date.now() - 3 * 36e5 }] };
      this.data.offWorkflows = { state: 'ok', list: [{ name: 'Nightly benchmarks', file: 'nightly.yml', why: 'idle' }, { name: 'Old deploy', file: 'deploy-old.yml', why: 'manual' }] }; // ítem 377
      // los issues para empezar a contribuir, como los daría la fuente de GitHub (ítem 272)
      this.data.pinned = { state: 'ok', path: 'issues', list: [['Roadmap 2.0: vote here', 802, 210], ['Known problems with the new board', 951, 4]].map(([title, number, days]) => ({ number, title, created: Date.now() - days * 86400000 })) }; // ítem 374
      this.data.wanted = { state: 'ok', path: 'issues', list: [['Offline mode', 128, 921, 140], ['Keyboard shortcuts for the board', 47, 744, 390], ['Export to CSV', 12, 868, 75]].map(([title, up, number, days]) => ({ number, title, up, created: Date.now() - days * 86400000 })) };
      this.data.starters = { state: 'ok', more: false, list: [['Document the new filters', 3], ['Typo in the welcome message', 11], ['Add an empty state to the search', 26]].map(([title, days], i) => ({ number: 940 - i * 7, title, created: Date.now() - days * 86400000 })) };
      // dos issues con sub-issues, como los daría la fuente de GitHub (ítem 314)
      this.data.parents = { state: 'ok', more: false, about: { total: 8, bare: 2, kinds: 3, labels: [['bug', 4], ['good first issue', 3], ['docs', 1]] }, list: [{ number: 921, title: 'Offline mode', total: 4, closed: 3 }, { number: 902, title: 'Accessibility review', total: 6, closed: 1 }] };
      const subs = (from, titles, closed) => ({ state: 'ok', list: titles.map((title, i) => ({ number: from + i, title, closed: i >= titles.length - closed, repo: '' })) });
      this.data['subs:921'] = subs(922, ['Sync when the network is back', 'Cache the last graph', 'Offline banner', 'Service worker'], 3);
      this.data['subs:902'] = subs(903, ['Keyboard order in settings', 'Labels in the map', 'Contrast in dark mode', 'Focus after closing', 'Reduced motion', 'Alt text'], 1);
      // el perfil de comunidad, como lo daría la fuente de GitHub (ítem 262)
      this.data.community = { state: 'ok', pct: 71, has: { readme: true, license: true, contributing: true, code_of_conduct: false, issue_template: true, pull_request_template: false } };
      // los hitos abiertos, como los daría la fuente de GitHub (ítem 236): uno vencido, uno con fecha, uno sin issues y uno
      // sin fecha, en el orden en que la salud los muestra; la demo no es un repo de GitHub, así que no llevan enlace
      this.data.milestones = {
        state: 'ok',
        list: [
          { number: 3, title: 'v2.3 · login nuevo', open: 2, closed: 9, due: Date.now() - 2 * 864e5 },
          { number: 4, title: 'v2.4 · modo oscuro', open: 5, closed: 3, due: Date.now() + 12 * 864e5 },
          { number: 6, title: 'v3.0 · app de escritorio', open: 0, closed: 0, due: Date.now() + 60 * 864e5 },
          { number: 5, title: 'Deuda técnica', open: 7, closed: 14, due: null },
        ],
        total: 4,
        more: false,
      };
      // las discusiones sin respuesta, como las daría la fuente de GitHub con token (ítem 238): siete esperan respuesta y van
      // las cinco más viejas, de dos categorías de preguntas; la demo no es un repo de GitHub, así que no llevan enlace
      this.data.discussions = {
        state: 'ok',
        list: [
          { number: 12, title: '¿Cómo se usa órbita detrás de un proxy?', category: 'Q&A', created: Date.now() - 41 * 864e5 },
          { number: 15, title: 'El modo oscuro no respeta el tema del sistema', category: 'Ayuda', created: Date.now() - 23 * 864e5 },
          { number: 18, title: '¿Se puede exportar el mapa a SVG?', category: 'Q&A', created: Date.now() - 9 * 864e5 },
          { number: 21, title: 'Error al iniciar sesión con SSO', category: 'Ayuda', created: Date.now() - 3 * 864e5 },
          { number: 22, title: '¿Hay planes para una app móvil?', category: 'Q&A', created: Date.now() - 20 * 36e5 },
        ],
        total: 7,
        more: false,
      };
      // los avisos de seguridad publicados, como los daría la fuente de GitHub (ítem 237): uno de cada gravedad y uno sin
      // CVE, el más nuevo primero; la demo no es un repo de GitHub, así que no llevan enlace
      this.data.advisories = {
        state: 'ok',
        counts: { critical: 1, high: 1, medium: 1, low: 1, unknown: 0 },
        list: [
          { ghsa: 'GHSA-4wf5-vphf-c2xc', cve: null, severity: 'medium', summary: 'El enlace de invitación no caduca al cambiar de equipo', published: Date.now() - 3 * 864e5 },
          { ghsa: 'GHSA-8r3f-844c-mc37', cve: 'CVE-2026-31204', severity: 'critical', summary: 'Ejecución de código al importar un tema con un SVG manipulado', published: Date.now() - 19 * 864e5 },
          { ghsa: 'GHSA-mh63-6h87-95cp', cve: 'CVE-2026-28811', severity: 'high', summary: 'El token de sesión queda en el registro de errores', published: Date.now() - 47 * 864e5 },
          { ghsa: 'GHSA-p6mc-m468-83gw', cve: 'CVE-2025-49010', severity: 'low', summary: 'Redirección abierta en la página de salida', published: Date.now() - 140 * 864e5 },
        ],
        total: 4,
        more: false,
      };
      this.data.forks = [
        { fullName: 'maya-dev/orbita', url: 'https://github.com/maya-dev/orbita', pushedAt: Date.now() - 6 * 36e5, stars: 4 },
        { fullName: 'lucas-r/orbita', url: 'https://github.com/lucas-r/orbita', pushedAt: Date.now() - 9 * 864e5, stars: 0 },
      ];
      H.push(this.act('release', { title: MSG('act.release', { tag: 'v1.4.0' }), detail: S.releaseNotes, actor: this.actor(V) }, t + 60e3));
      // un arreglo fusionado en main después de v1.4.0: lo que traería la versión siguiente (borrador de notas de la versión)
      create('fix/cache-headers', 'main', 'api', C);
      push('fix/cache-headers', C, S.cacheHeaders);
      this.data.branches.get('fix/cache-headers').prTitle = S.cacheHeadersPr;
      merge('fix/cache-headers', 'main', 33, M, true, [['review-ok', M, 0.5]]);
      push('feature/login', J, S.loginA11y);
      push('feature/dark-mode', T, S.darkToggle);
      H.push(this.act('issue-open', { title: MSG('act.issueOpened', { num: ++this.issueSeq }), detail: this.C.issues[0], actor: this.actor(C), number: this.issueSeq }, step(5, 20)));
      this.openIssues.push(this.issueSeq);
      H.push(this.act('issue-close', { title: MSG('act.issueClosed', { num: 84 }), detail: S.resolved, actor: this.actor(M), number: 84 }, step(5, 20)));
      // agentes: Dependabot sube una dependencia y Matías la fusiona; una sesión de Claude Code empieza una rama y
      // otra sesión la retoma. Antes de los últimos commits de la semilla y con mensajes fijos: lo más nuevo de la
      // historia inicial sigue siendo lo mismo de siempre
      const deps = 'dependabot/npm_and_yarn/vite-5.4.2';
      create(deps, 'develop', 'deps', DEPENDABOT);
      push(deps, DEPENDABOT, 'chore(deps): bump vite from 5.4.1 to 5.4.2');
      this.data.branches.get(deps).prTitle = 'Bump vite from 5.4.1 to 5.4.2';
      merge(deps, 'develop', 35, M, true);
      create('claude/search-index', 'develop', 'search', CLAUDE_A);
      const agentBranch = this.data.branches.get('claude/search-index');
      const agentMsg = (i) => this.C.feature[i].replace('{s}', 'search');
      push('claude/search-index', CLAUDE_A, agentMsg(0));
      push('claude/search-index', CLAUDE_A, agentMsg(1));
      push('claude/search-index', CLAUDE_B, agentMsg(3));
      const dev = push('develop', D, S.vite);
      this.data.deploys.set('staging', { sha: dev.sha, ref: 'develop', status: 'failure' });
      create('fix/rate-limit', 'main', 'api', M);
      push('fix/rate-limit', M, S.retryAfter);
      push('feature/login', J, S.loginE2e);

      // a quiénes se les pidió revisión y quiénes están asignados (logins): el filtro por persona del Launchpad los cuenta
      const openPR = (head, base, title, user, draft = false, requested = [], assignees = []) => {
        const n = ++this.prSeq;
        this.data.branches.get(head).pr = n;
        this.data.pulls.set(n, { number: n, title, head, base, sameRepo: true, url: null, draft, user: this.actor(user), requested: requested.map((a) => a.login), assignees: assignees.map((a) => a.login), createdAt: t, size: demoSize(n), closes: demoCloses(n) });
      };
      this.prSeq = 35;
      openPR('feature/login', 'develop', S.prLogin, J, false, [], [J]);
      this.data.pulls.get(this.prSeq).review = 'approved';
      // aprobado y en la cola de fusión de develop, el primero, esperando los checks de su grupo (ítem 231): un dato fijo,
      // sin gastar el azar de la demo
      this.data.pulls.get(this.prSeq).queue = { position: 1, state: 'AWAITING_CHECKS', eta: Date.now() + 9 * 60e3 };
      openPR('feature/dark-mode', 'feature/login', S.prDark, T, true, [], [T]);
      openPR('fix/rate-limit', 'main', S.prRetry, M, false, [V, J]);
      openPR('claude/search-index', 'develop', this.prTitleOf(agentBranch), CLAUDE_APP, false, [M], [V]);
      const agentPr = this.prSeq;
      this.data.pulls.get(agentPr).conflict = true; // choca con develop, un dato fijo: se resuelve con el próximo push a su rama (ítem 268)
      for (const [name, st] of [['main', 'success'], ['develop', 'success'], ['feature/login', 'success'], ['feature/dark-mode', 'pending'], ['fix/rate-limit', 'failure'], ['claude/search-index', 'success']]) this.setCi(name, st);
      H.push(this.act('pr-open', { title: MSG('act.prOpened', { num: agentPr }), detail: this.data.pulls.get(agentPr).title, ref: 'claude/search-index → develop', branch: 'claude/search-index', actor: this.actor(CLAUDE_APP), number: agentPr }, t + 60e3));
      H.push(this.act('review-changes', { title: MSG('act.prChanges', { num: agentPr }), detail: this.C.comments[1] || this.C.comments[0], branch: 'claude/search-index', actor: this.actor(COPILOT), number: agentPr }, t + 100e3));
      H.push(this.act('comment', { title: MSG('act.commentPr', { num: 38 }), detail: this.C.comments[0], actor: this.actor(V), number: 38, pr: true }, t + 120e3));
      H.push(this.act('star', { title: MSG('act.star'), detail: MSG('act.starDetail', { login: 'pgarrido' }), actor: this.actor({ name: 'pgarrido', login: 'pgarrido' }) }, t + 140e3));
      H.push(this.act('fork', { title: MSG('act.fork'), detail: 'icortes/orbita' }, t + 160e3)); // un fork de hace uno o dos días (de una cuenta que no hace forks en vivo): la tendencia de forks del panel de salud
      this.data.totalBranches = this.data.branches.size;
    }

    /* ---------- actividad en vivo ---------- */

    actions() {
      const b = [...this.data.branches.values()];
      const topics = b.filter((x) => !x.isDefault && x.name !== 'develop' && !x.merged);
      const prs = [...this.data.pulls.values()];
      const list = [
        [30, topics.length > 0, () => this.doCommit(this.pick(topics))],
        [7, true, () => this.doCommit(this.data.branches.get('develop'))],
        [10, topics.length < 6, () => this.doNewBranch()],
        [8, topics.some((x) => !x.pr && x.own > 0), () => this.doOpenPR()],
        [7, prs.length > 0, () => this.doReview()],
        [9, prs.some((p) => !p.draft && !p.conflict && this.data.branches.get(p.head)?.own >= 2), () => this.doMerge()],
        [6, true, () => this.doIssue()],
        [3, true, () => [this.chance(0.7) ? ((login) => this.act('star', { title: MSG('act.star'), detail: MSG('act.starDetail', { login }), actor: this.actor({ name: login, login }) }))(this.pick(['pgarrido', 'nlagos', 'fvera', 'icortes'])) : this.act('fork', { title: MSG('act.fork'), detail: `${this.pick(['nlagos', 'fvera'])}/orbita` })]],
        [2, topics.some((x) => x.own >= 2), () => this.doForcePush()],
        [2, true, () => this.doHotfix()],
        [3, prs.every((p) => p.head !== 'develop') && this.data.branches.get('develop').own >= 3, () => this.doReleasePR()],
      ].filter(([, ok]) => ok);
      const total = list.reduce((s, [w]) => s + w, 0);
      let r = this.rnd() * total;
      for (const [w, , fn] of list) if ((r -= w) <= 0) return fn();
      return list[0][2]();
    }

    /** Estado de los checks de una rama (y del PR que sale de ella). */
    setCi(name, state) {
      this.data.ci.set(name, state);
      for (const pr of this.data.pulls.values()) if (pr.head === name) pr.ci = state;
    }

    /** Un push a la rama `name` trae su base: sus PRs dejan de tener conflictos (ítem 268). */
    resolveConflicts(name) {
      for (const pr of this.data.pulls.values()) if (pr.head === name) pr.conflict = false;
    }

    /** Un commit nuevo pone sus checks en curso; unos segundos después terminan, casi siempre en verde. */
    runCi(name) {
      this.setCi(name, 'pending');
      this.later(3500 + this.rnd() * 2500, () => {
        if (!this.data.branches.has(name)) return;
        const bad = this.chance(name === 'main' ? 0.2 : 0.25);
        this.setCi(name, bad ? 'failure' : 'success');
        if (!bad || name !== 'main') return this.publish([]);
        const sha = this.data.branches.get(name).sha;
        this.publish([this.act('ci-fail', { title: MSG('act.ciFailed', { branch: name }), detail: U.firstLine(this.data.commits.get(sha).message), branch: name, sha })]);
      });
    }

    /** Quién hace un commit en la rama `b`: en las ramas claude/* casi siempre una sesión de Claude Code; en las
        demás, una persona y a veces una sesión que ayuda. */
    authorFor(b) {
      if (b.name.startsWith('claude/')) return this.chance(0.85) ? this.pick(CLAUDES) : this.pick(AUTHORS);
      return b.name !== 'main' && this.chance(0.12) ? this.pick(CLAUDES) : this.pick(AUTHORS);
    }

    /** El título de un PR a partir del último commit de su rama, sin el prefijo convencional. */
    prTitleOf(b) {
      const title = U.firstLine(this.data.commits.get(b.sha).message).replace(/^\w+\([^)]*\):\s*/, '');
      return title[0].toUpperCase() + title.slice(1);
    }

    doCommit(b) {
      this.resolveConflicts(b.name);
      this.runCi(b.name);
      const acts = [];
      const n = this.chance(0.75) ? 1 : 2 + Math.floor(this.rnd() * 2);
      const author = this.authorFor(b);
      let c;
      for (let i = 0; i < n; i++) c = this.commit(b.name, this.message(b), author, Date.now() - (n - 1 - i) * 1500);
      acts.push(this.act('push', { title: MSG('act.pushNew', { n, name: b.name }), detail: U.firstLine(c.message), branch: b.name, sha: c.sha, actor: this.actor(author) }));
      return acts;
    }

    doNewBranch() {
      const free = NEW_BRANCHES.filter(([n]) => !this.data.branches.has(n));
      if (!free.length) return [];
      const [name, scope] = this.pick(free);
      const from = name.startsWith('fix/') && this.chance(0.5) ? 'main' : 'develop';
      this.createBranch(name, from, scope, Date.now());
      const author = name.startsWith('claude/') ? this.pick(CLAUDES) : this.pick(AUTHORS);
      const b = this.data.branches.get(name);
      const acts = [this.act('branch-create', { title: MSG('act.branchCreated', { name }), detail: MSG('act.branchFrom', { from, sha: U.shortSha(b.sha) }), branch: name, sha: b.sha, actor: this.actor(author) })];
      if (this.chance(0.5)) {
        this.later(1800, () => this.publish(this.doCommit(this.data.branches.get(name) || b)));
      }
      return acts;
    }

    doOpenPR() {
      const b = this.pick([...this.data.branches.values()].filter((x) => !x.isDefault && x.name !== 'develop' && !x.pr && x.own > 0));
      const n = ++this.prSeq;
      const title = this.prTitleOf(b);
      const draft = this.chance(0.2);
      const user = b.name.startsWith('claude/') ? CLAUDE_APP : this.pick(AUTHORS);
      b.pr = n;
      // un borrador todavía no pide revisión; el revisor sale del número (no del azar: así no cambia lo que la demo sortea después)
      const others = AUTHORS.filter((a) => a.login !== user.login);
      const reviewer = draft ? null : others[n % others.length];
      this.data.pulls.set(n, { number: n, title, head: b.name, base: b.base, sameRepo: true, url: null, draft, user: this.actor(user), requested: reviewer ? [reviewer.login] : [], assignees: [], createdAt: Date.now(), ci: this.data.ci.get(b.name), size: demoSize(n), closes: demoCloses(n) });
      return [this.act('pr-open', { title: MSG(draft ? 'act.prOpenedDraft' : 'act.prOpened', { num: n }), detail: this.data.pulls.get(n).title, ref: `${b.name} → ${b.base}`, branch: b.name, sha: b.sha, actor: this.actor(user), number: n })];
    }

    doReview() {
      const pr = this.pick([...this.data.pulls.values()]);
      const who = this.actor(this.chance(0.3) && pr.user.login !== COPILOT.login ? COPILOT : this.pick(AUTHORS.filter((a) => a.login !== pr.user.login)));
      const r = this.rnd();
      if (pr.draft && this.chance(0.5)) {
        pr.draft = false;
        return [this.act('pr-open', { title: MSG('act.prReady', { num: pr.number }), detail: pr.title, ref: `${pr.head} → ${pr.base}`, branch: pr.head, actor: pr.user, number: pr.number })];
      }
      // como el reviewDecision de GitHub: la última aprobación o el último pedido de cambios queda en el PR (lo leen la
      // salud, el Launchpad y la vista de texto); un comentario no lo cambia
      if (r < 0.55) {
        pr.review = 'approved';
        return [this.act('review-ok', { title: MSG('act.prApproved', { num: pr.number }), detail: pr.title, branch: pr.head, actor: who, number: pr.number })];
      }
      if (r < 0.8) {
        pr.review = 'changes';
        return [this.act('review-changes', { title: MSG('act.prChanges', { num: pr.number }), detail: this.pick(this.C.comments), branch: pr.head, actor: who, number: pr.number })];
      }
      return [this.act('comment', { title: MSG('act.commentPr', { num: pr.number }), detail: this.pick(this.C.comments), branch: pr.head, actor: who, number: pr.number, pr: true })];
    }

    doMerge() {
      const pr = this.pick([...this.data.pulls.values()].filter((p) => !p.draft && !p.conflict && this.data.branches.get(p.head)?.own >= 2));
      const head = this.data.branches.get(pr.head);
      const author = this.pick(AUTHORS);
      const c = this.commit(pr.base, `Merge pull request #${pr.number} from acme/${pr.head}`, author, Date.now(), [head.sha]);
      this.data.pulls.delete(pr.number);
      head.pr = null;
      this.data.ci.delete(pr.head);
      this.runCi(pr.base);
      const acts = [this.act('pr-merge', { title: MSG('act.prMergedInto', { num: pr.number, base: pr.base }), detail: pr.title, ref: `${pr.head} → ${pr.base}`, branch: pr.base, sha: c.sha, actor: this.actor(author), number: pr.number, openedAt: pr.createdAt })];
      head.own = 0;
      if (!head.protected) {
        head.merged = true;
        this.later(2200, () => {
          if (!this.data.branches.has(pr.head)) return;
          this.data.branches.delete(pr.head);
          // como GitHub: un PR apilado sobre la rama borrada pasa a apuntar a la base del que se fusionó
          // (si no, el siguiente merge haría su commit en una rama que ya no existe)
          for (const p of this.data.pulls.values()) if (p.base === pr.head) p.base = pr.base;
          for (const x of this.data.branches.values()) if (x.base === pr.head) x.base = pr.base;
          this.data.totalBranches = this.data.branches.size;
          this.publish([this.act('branch-delete', { title: MSG('act.branchDeleted', { name: pr.head }), detail: MSG('act.branchDeletedMerged', { into: pr.base }), branch: pr.head, sha: c.sha, actor: this.actor(author) })]);
        });
      }
      if (pr.base === 'main' && pr.head === 'develop') {
        this.later(4000, () => {
          this.release[1]++;
          this.release[2] = 0;
          this.publish([this.act('release', { title: MSG('act.release', { tag: `v${this.release.join('.')}` }), detail: this.C.seed.releaseNext, actor: this.actor(author), sha: c.sha })]);
        });
      }
      return acts;
    }

    doReleasePR() {
      const n = ++this.prSeq;
      const dev = this.data.branches.get('develop');
      dev.pr = n;
      dev.base = 'main';
      const user = this.actor(AUTHORS[0]);
      const title = `Release ${this.release[0]}.${this.release[1] + 1}`;
      this.data.pulls.set(n, { number: n, title, head: 'develop', base: 'main', sameRepo: true, url: null, draft: false, user, createdAt: Date.now(), size: demoSize(n), closes: demoCloses(n) });
      dev.own = Math.max(dev.own, 2);
      return [this.act('pr-open', { title: MSG('act.prOpened', { num: n }), detail: title, ref: 'develop → main', branch: 'develop', sha: dev.sha, actor: user, number: n })];
    }

    doIssue() {
      const who = this.actor(this.pick(AUTHORS));
      if (this.openIssues.length && this.chance(0.4)) {
        const n = this.openIssues.shift();
        return [this.act('issue-close', { title: MSG('act.issueClosed', { num: n }), detail: this.C.seed.resolved, actor: who, number: n })];
      }
      if (this.openIssues.length && this.chance(0.3)) {
        const n = this.pick(this.openIssues);
        return [this.act('comment', { title: MSG('act.commentIssue', { num: n }), detail: this.pick(this.C.comments), actor: who, number: n })];
      }
      const n = ++this.issueSeq;
      this.openIssues.push(n);
      return [this.act('issue-open', { title: MSG('act.issueOpened', { num: n }), detail: this.pick(this.C.issues), actor: who, number: n })];
    }

    doForcePush() {
      const b = this.pick([...this.data.branches.values()].filter((x) => !x.isDefault && x.name !== 'develop' && x.own >= 2));
      this.resolveConflicts(b.name);
      const old = this.data.commits.get(b.sha);
      b.sha = old.parents[0];
      b.own -= 1;
      const author = this.pick(AUTHORS);
      const c = this.commit(b.name, U.firstLine(old.message) + ' ' + this.C.seed.amended, author, Date.now());
      return [this.act('force', { title: MSG('act.force', { name: b.name }), detail: MSG('act.forceDetailDropped', { n: 1, sha: U.shortSha(c.sha) }), branch: b.name, sha: c.sha, actor: this.actor(author) })];
    }

    doHotfix() {
      const main = this.data.branches.get('main');
      const author = this.pick(AUTHORS);
      const c = this.commit('main', this.pick(this.C.hotfix), author, Date.now());
      main.own = 0;
      return [this.act('push', { title: MSG('act.pushNew', { n: 1, name: 'main' }), detail: c.message, branch: 'main', sha: c.sha, actor: this.actor(author) })];
    }

    /** Mantiene acotada la historia en memoria. */
    /** La historia de main de antes de la semilla, sin cargar: `PREHISTORY` commits de un prototipo, del más viejo al
        más nuevo, que «Cargar más» trae de a `MORE_BATCH` (como el tope de Commits por rama de un repo real). Con su
        propio azar fijo: no cambia lo que la demo sortea después. Devuelve el sha del más nuevo. */
    prehistory(t) {
      const rnd = mulberry32(4242);
      const pool = this.C.feature;
      let parent = null;
      for (let i = 0; i < PREHISTORY; i++) {
        let sha = '';
        for (let k = 0; k < 40; k++) sha += Math.floor(rnd() * 16).toString(16);
        const author = AUTHORS[i % 2];
        const msg = pool[i % pool.length].replace('{s}', 'prototype');
        this.older.set(sha, { sha, parents: parent ? [parent] : [], message: msg, author: this.actor(author), date: t - (PREHISTORY - i) * (5 + rnd() * 7) * 36e5, url: null, sig: sigOf(author) });
        parent = sha;
      }
      return parent;
    }

    givesIssueList() {
      return true;
    }

    /** Los issues abiertos que ya nombra la salud de la demo, para guardarlos (ítem 330). */
    async openIssueList() {
      const { starters, wanted, parents, repo } = this.data;
      const list = new Map();
      for (const i of [...wanted.list, ...starters.list, ...parents.list]) list.set(i.number, { url: `${repo.url || ''}/issues/${i.number}`, labels: starters.list.includes(i) ? ['good first issue'] : [], ...i, ...list.get(i.number) });
      return { list: [...list.values()], more: false };
    }

    givesAhead(name) {
      const { branches, repo } = this.data;
      return name !== repo.defaultBranch && branches.has(name) && branches.has(repo.defaultBranch);
    }

    /** Por delante y por detrás de la rama por defecto (ítem 260), con la historia de la demo. */
    async aheadBehind(name) {
      const { commits, branches, repo } = this.data;
      const from = branches.get(repo.defaultBranch)?.sha;
      const to = branches.get(name)?.sha;
      if (!from || !to || name === repo.defaultBranch) return null;
      const a = U.ancestors(commits, to).set;
      const b = U.ancestors(commits, from).set;
      return { base: repo.defaultBranch, ahead: [...a].filter((s) => !b.has(s)).length, behind: [...b].filter((s) => !a.has(s)).length };
    }

    /** Las reglas de la rama por defecto de la demo (ítem 261): fijas, como las de un repo de equipo. */
    givesRules(name) {
      return name === this.data.repo.defaultBranch && this.data.branches.has(name);
    }

    async branchRules(name) {
      return this.givesRules(name) ? [{ rule: 'pr', n: 1 }, { rule: 'checks', names: ['test', 'lint'] }, { rule: 'push' }, { rule: 'delete' }] : [];
    }

    /** Por qué falló el CI de una rama de la demo (ítem 367): un check en rojo con dos anotaciones, como las de un test y
        un linter, y la del código de salida, que la ficha dice al final. */
    givesCiWhy(name) {
      return this.data.ci.get(name) === 'failure' && this.data.branches.has(name);
    }

    async ciFailures(name) {
      if (!this.givesCiWhy(name)) return null;
      return {
        runs: [{ name: 'test', url: '' }],
        notes: [
          { path: 'src/graph.test.js', line: 42, level: 'failure', text: 'AssertionError: expected 3 to equal 4', run: 'test' },
          { path: 'src/layout.js', line: 118, level: 'warning', text: "'lane' is assigned a value but never used", run: 'test' },
          { path: '.github', line: null, level: 'failure', text: 'Process completed with exit code 1.', run: 'test' },
        ],
        more: 0,
      };
    }

    /** Los artefactos que dejó el CI de una rama de la demo (ítem 370): dos que se pueden bajar y uno que ya venció. */
    givesArtifacts(name) {
      return !!this.data.ci.get(name);
    }

    async artifactsOf(name) {
      if (!this.givesArtifacts(name)) return null;
      const until = Date.now() + 30 * 86400e3;
      const one = (n, kb, extra) => ({ name: n, bytes: kb * 1024, until, expired: false, url: '', ...extra });
      return { list: [one('orbita-web', 4300), one('coverage', 812), one('screenshots', 9200, { expired: true })], more: 0 };
    }

    /** A quién pedirle la revisión de una rama de la demo con PR (ítem 369): gente del repo que no lo abrió, siempre la misma para el mismo PR. */
    givesReviewers(name) {
      return [...this.data.pulls.values()].some((p) => p.sameRepo && p.head === name);
    }

    async reviewersFor(name) {
      const pr = [...this.data.pulls.values()].find((p) => p.sameRepo && p.head === name);
      if (!pr) return null;
      const seen = new Map();
      for (const c of this.data.commits.values()) if (c.author?.login && c.author.login !== pr.user?.login && !/\[bot\]$/.test(c.author.login)) seen.set(c.author.login, Math.max(seen.get(c.author.login) || 0, c.date));
      const people = [...seen].sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(0, 3);
      return { files: 5, people: people.map(([who, last], i) => ({ name: who, url: '', files: 4 - i, commits: 17 - 5 * i, last })) };
    }

    /** ¿Queda historia guardada para «Cargar más» desde donde se corta la de `name`? (lo que el tope de `older` ya
        soltó no vuelve: entonces el botón no se ofrece) */
    hasMore(name) {
      const from = U.historyCut(this.data.commits, this.data.branches.get(name)?.sha);
      return !!from && this.older.has(from);
    }

    /** «Cargar más» de la ficha de una rama: hasta `MORE_BATCH` commits más de su historia, desde donde se cortó lo
        cargado, sin tocar las demás. Devuelve cuántos (0: no había más). */
    async loadMore(name) {
      const b = this.data.branches.get(name);
      const from = b && U.historyCut(this.data.commits, b.sha);
      const queue = from ? [from] : [];
      let n = 0;
      while (queue.length && n < MORE_BATCH) {
        const c = this.older.get(queue.shift());
        if (!c || this.data.commits.has(c.sha)) continue;
        this.older.delete(c.sha);
        this.data.commits.set(c.sha, c);
        this.kept.add(c.sha);
        queue.push(...c.parents);
        n++;
      }
      if (n && this.running) this.emit('update', { activities: [], initial: false, calm: true });
      return n;
    }

    trim() {
      const { commits, branches } = this.data;
      for (const sha of this.kept) if (!commits.has(sha)) this.kept.delete(sha);
      if (commits.size <= 260 + this.kept.size) return;
      const heads = new Set([...branches.values()].map((b) => b.sha));
      // lo traído con «Cargar más» es lo más viejo: recortar por fecha lo sacaría primero
      const old = [...commits.values()].filter((c) => !heads.has(c.sha) && !this.kept.has(c.sha)).sort((a, b) => a.date - b.date);
      for (const c of old.slice(0, commits.size - 240 - this.kept.size)) {
        commits.delete(c.sha);
        this.older.set(c.sha, c); // lo que sale queda para «Cargar más», como la historia de un repo real
      }
      for (const sha of [...this.older.keys()].slice(0, Math.max(0, this.older.size - 400))) this.older.delete(sha);
    }

    /* ---------- ciclo de vida ---------- */

    publish(activities) {
      if (!this.running) return;
      this.trim();
      this.emit('update', { activities: activities.filter(Boolean), initial: false });
      this.emitStatus();
    }

    emitStatus() {
      this.status = {
        state: this.paused ? 'paused' : 'live',
        message: null,
        rate: null,
        nextAt: this.nextAt || null,
        lastOk: Date.now(),
        demo: true,
      };
      this.emit('status', this.status);
    }

    schedule() {
      if (!this.running || this.paused) return;
      const delay = 2600 + this.rnd() * 4200;
      this.nextAt = Date.now() + delay;
      clearTimeout(this.stepTimer);
      this.stepTimer = setTimeout(() => {
        if (!this.running || this.paused) return;
        this.publish(this.actions() || []);
        this.schedule();
      }, delay);
    }

    start() {
      this.running = true;
      if (!this.data.loaded) this.seed();
      this.data.loaded = true;
      setTimeout(() => {
        if (!this.running) return;
        this.emit('update', { activities: this.history.splice(0), initial: true });
        this.schedule();
        this.emitStatus();
      }, 0);
    }

    stop() {
      this.running = false;
      clearTimeout(this.stepTimer);
      for (const id of this.timers) clearTimeout(id);
      this.timers.clear();
    }

    setPaused(paused) {
      this.paused = paused;
      clearTimeout(this.stepTimer);
      if (!paused) this.schedule();
      this.emitStatus();
    }

    setFilter(filter) {
      this.filter = filter.trim();
      this.publish([]);
    }

    setPins() {
      /* en la demo todas las ramas están siempre visibles */
    }

    /** Datos con el filtro de ramas aplicado (la rama por defecto siempre queda). */
    view() {
      if (!this.filter) return { ...this.data, matchingBranches: null };
      const branches = new Map([...this.data.branches].filter(([n, b]) => b.isDefault || U.matches(n, this.filter)));
      const matching = [...this.data.branches.keys()].filter((n) => U.matches(n, this.filter)).length;
      return { ...this.data, branches, matchingBranches: matching };
    }

    refreshNow() {
      if (this.paused) return;
      clearTimeout(this.stepTimer);
      this.publish(this.actions() || []);
      this.schedule();
    }

    /* ---------- archivos (los planetas del modo galaxias) ---------- */

    /** Archivos de una rama, como los de GitHub: el árbol de la rama por defecto, o lo que cambió
        cada rama respecto de ella. Inventados, pero siempre los mismos para la misma rama. */
    files({ name, isDefault }) {
      const b = this.data.branches.get(name);
      const rnd = mulberry32([...name].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7));
      const size = (path) => 300 + Math.floor(Math.abs(Math.sin([...path].reduce((h, c) => h + c.charCodeAt(0), 0)) * 9e3)) * 3;
      // hace cuánto cambió cada uno (para el color por antigüedad): en la rama por defecto, de días a más de un año
      const at = (path, max) => Date.now() - Math.floor((Math.abs(Math.sin([...path].reduce((h, c) => h + c.charCodeAt(0), 1) * 7.7)) ** 2.2 * max + 0.2) * 864e5);
      let out;
      if (isDefault || !b) {
        out = { kind: 'tree', files: DEMO_TREE.map((path) => ({ path, size: size(path), at: at(path, 600) })) };
      } else {
        const s = b.scope || 'app';
        const Cap = s[0].toUpperCase() + s.slice(1);
        const fix = name.startsWith('fix/');
        const own = b.own || 0;
        const list = [];
        const add = (path, status, k = 1) =>
          !list.some((f) => f.path === path) &&
          list.push({ path, status, at: at(path, 12), add: status === 'removed' ? 0 : Math.round((4 + rnd() * 90) * k), del: status === 'added' ? 0 : Math.round(rnd() * 30 * k) });
        if (name === 'develop') {
          for (let i = 0; i < 9 + Math.min(8, own); i++) add(DEMO_TREE[Math.floor(rnd() * DEMO_TREE.length)], 'modified');
          add('src/hooks/useSession.ts', 'added');
          add('docs/upgrading.md', 'added');
          add('src/utils/legacy.ts', 'removed', 0.5);
        } else if (own > 0) {
          if (!fix) {
            add(`src/${s}/index.ts`, 'added', 0.4);
            add(`src/${s}/${Cap}.tsx`, 'added', 1.6);
            if (own > 1) add(`src/${s}/${s}.css`, 'added');
            if (own > 2) add(`tests/${s}/${s}.test.ts`, 'added', 1.2);
            if (own > 3) add(`src/${s}/use${Cap}.ts`, 'added');
            add('src/router.ts', 'modified', 0.15);
          } else {
            add(`src/api/${s}.ts`, 'modified', 0.4);
            add(`tests/${s}.test.ts`, 'added', 0.6);
          }
          for (let i = 0; i < Math.min(4, Math.floor(own / 2)); i++) add(DEMO_TREE[Math.floor(rnd() * DEMO_TREE.length)], 'modified', 0.3);
          if (own > 4 && rnd() < 0.5) add('package.json', 'modified', 0.05);
        }
        out = { kind: 'diff', base: this.data.repo.defaultBranch, files: list };
      }
      // como si viniera de la red, para ver cómo llegan
      return new Promise((resolve) => setTimeout(() => resolve(out), 350 + Math.random() * 450));
    }

    /* ---------- el mapa del cambio de una rama (js/changemap.js) ---------- */

    givesMap(name, base) {
      return !!base && name !== base && this.data.branches.has(name);
    }

    /** Un cambio inventado, siempre el mismo para la misma rama: una función nueva de punta a punta o, en una rama de arreglo,
        un retoque del cliente de la API. */
    changeFiles(name) {
      const fix = /^(hot)?fix\//.test(name);
      const s = (this.data.branches.get(name).scope || 'app').replace(/\W/g, '') || 'app';
      const files = Object.entries(demoChange(s, fix)).map(([path, [before, after]]) => ({ path, from: null, status: before == null ? 'added' : after == null ? 'removed' : 'modified' }));
      const id = `${fix ? 'fix' : 'feat'}:${s}`;
      // lo que GitHub diría de las dependencias (ítem 368); el paquete con el aviso es inventado, como su aviso
      const dep = (status, name, version, vulns = []) => ({ status, manifest: 'package-lock.json', name, version, vulns });
      const deps = fix ? [] : [dep('removed', 'vite', '6.1.0'), dep('added', 'vite', '6.2.0'), dep('added', 'orbita-query', '1.0.2', [{ severity: 'moderate', summary: 'Regular expression denial of service', url: '' }])];
      return new Promise((resolve) => setTimeout(() => resolve({ from: `0:${id}`, to: `1:${id}`, files, truncated: false, deps }), 150));
    }

    changeText(ref, path) {
      const [side, kind, s] = ref.split(':');
      const text = demoChange(s, kind === 'fix')[path]?.[Number(side)];
      return Promise.resolve(text == null ? { missing: true } : { text });
    }

    /* ---------- los cambios de un commit (el panel de js/diff.js) ---------- */

    /** Los cambios de un commit, inventados a partir de su mensaje («feat(search): …» toca src/search/…),
        pero siempre los mismos para el mismo commit. */
    commitDiff(sha) {
      // un commit hecho con el editor tiene sus cambios de verdad
      const own = this.edits?.diffs.get(sha);
      if (own) return Promise.resolve({ files: own, truncated: false });
      const c = this.data.commits.get(sha);
      const rnd = mulberry32(parseInt(String(sha).slice(0, 8), 16) | 0);
      const m = /^(\w+)(?:\(([\w-]+)\))?!?:/.exec(c?.message || '');
      const merge = (c?.parents || []).length > 1 || /^Merge /.test(c?.message || '');
      const type = merge ? 'merge' : m?.[1] || 'feat';
      const s = m?.[2] && m[2] !== 'deps' ? m[2] : ['app', 'api', 'auth', 'ui'][Math.floor(rnd() * 4)];
      const Cap = s[0].toUpperCase() + s.slice(1);
      const paths = {
        docs: ['README.md', `docs/${s}.md`],
        test: [`tests/${s}/${s}.test.ts`, 'tests/setup.ts'],
        ci: ['.github/workflows/ci.yml'],
        build: ['vite.config.ts', 'package.json'],
        chore: m?.[2] === 'deps' ? ['package.json', 'package-lock.json'] : [`src/${s}/index.ts`, 'src/router.ts'],
        style: [`src/${s}/${s}.css`, 'src/styles/layout.css'],
        merge: [`src/${s}/${Cap}.tsx`, `src/${s}/index.ts`, `tests/${s}/${s}.test.ts`, 'src/router.ts'],
      }[type] || [`src/${s}/${Cap}.tsx`, `src/${s}/use${Cap}.ts`, `tests/${s}/${s}.test.ts`, 'src/router.ts'];
      const n = merge ? paths.length : 1 + Math.floor(rnd() * Math.min(3, paths.length));
      const code = DEMO_CODE.map((l) => l.replace(/\{s\}/g, s).replace(/\{S\}/g, Cap));
      const line = () => code[Math.floor(rnd() * code.length)];
      const files = paths.slice(0, n).map((path, i) => {
        const fresh = (type === 'feat' && i === 0 && rnd() < 0.5) || (type === 'test' && i === 0);
        const out = [];
        if (fresh) {
          const k = 6 + Math.floor(rnd() * 14);
          out.push(`@@ -0,0 +1,${k} @@`);
          for (let j = 0; j < k; j++) out.push('+' + line());
        } else {
          let at = 1 + Math.floor(rnd() * 40);
          let shift = 0; // lo que corrieron las líneas los tramos anteriores
          for (let h = 0, hn = 1 + Math.floor(rnd() * 2); h < hn; h++) {
            const del = Math.floor(rnd() * 3);
            const add = 1 + Math.floor(rnd() * 6);
            out.push(`@@ -${at},${6 + del} +${at + shift},${6 + add} @@ ${h ? code[2] : ''}`.trimEnd());
            shift += add - del;
            for (let j = 0; j < 3; j++) out.push(' ' + line());
            const gone = Array.from({ length: del }, line);
            for (const l of gone) out.push('-' + l);
            // lo quitado vuelve retocado (un número, un nombre), como en un cambio de verdad: el panel marca la palabra
            for (let j = 0; j < add; j++) out.push('+' + (j < del ? tweak(gone[j]) || line() : line()));
            for (let j = 0; j < 3; j++) out.push(' ' + line());
            at += 20 + Math.floor(rnd() * 40);
          }
        }
        const patch = out.join('\n');
        return { path, from: null, status: fresh ? 'added' : 'modified', ...GB.diff.count(patch), binary: false, patch, url: null };
      });
      const out = { files: c ? files : [], truncated: false };
      return new Promise((resolve) => setTimeout(() => resolve(out), 150 + Math.random() * 250));
    }

    /** El tablero de un GitHub Project en la demo (ítem 239): uno fabricado con sus PRs abiertos (cada uno con su rama en
        el grafo), issues, un borrador, un ítem sin permiso y uno sin `Status`, sin consultar nada y sin enlaces. Cualquier
        `?project=` lo muestra con el título del project pedido. */
    syncProject(owner, number) {
      if (typeof owner !== 'string' || !Number.isInteger(number) || !GB.project) return Promise.resolve(false);
      const key = owner.toLowerCase() + '/' + number;
      if (this.data.project?.key === key) return Promise.resolve(false);
      const pr = (p) => ({ type: 'PULL_REQUEST', content: { __typename: 'PullRequest', number: p.number, title: p.title, url: null, state: 'OPEN', isDraft: !!p.draft, headRefName: p.head, repository: { nameWithOwner: 'acme/orbita' } } });
      const issue = (number, title, state = 'OPEN') => ({ type: 'ISSUE', content: { __typename: 'Issue', number, title, url: null, state, repository: { nameWithOwner: 'acme/orbita' } } });
      const at = (node, name) => ({ ...node, fieldValueByName: name ? { name } : null });
      const open = [...this.data.pulls.values()].filter((p) => p.base !== p.head).slice(0, 4);
      const nodes = [
        at(issue(3, 'Exportar el mapa a SVG'), 'Todo'),
        at({ type: 'DRAFT_ISSUE', content: { __typename: 'DraftIssue', title: 'Idea: atajos de teclado para el zoom' } }, 'Todo'),
        ...open.map((p, i) => at(pr(p), i % 2 ? 'In review' : 'In progress')),
        at(issue(1, 'El modo oscuro no respeta el tema del sistema', 'CLOSED'), 'Done'),
        at({ type: 'REDACTED', content: null }, 'Done'),
        at(issue(7, 'Documentar el proxy de la API'), ''),
      ];
      const b = GB.project.board(
        { title: `Roadmap · ${owner}/${number}`, url: null, field: { options: ['Todo', 'In progress', 'In review', 'Done'].map((name, i) => ({ id: 'o' + i, name })) }, items: { totalCount: nodes.length, pageInfo: { hasNextPage: false }, nodes } },
        { repo: 'acme/orbita' },
      );
      this.data.project = { key, ...b };
      return Promise.resolve(true);
    }

    /** La descripción y los comentarios de un PR de la demo (inventados, siempre los mismos para el mismo PR). */
    prDetail(number) {
      const pr = this.data.pulls.get(Number(number));
      const out = {
        number: Number(number),
        body: pr ? `${pr.title}\n\n- ${pr.head} → ${pr.base}\n- Closes #${pr.number}` : '',
        size: pr?.size || null,
        total: pr ? 2 : 0,
        comments: pr
          ? [
              { user: this.actor({ name: 'Ana', login: 'ana' }), body: 'LGTM 👍', date: Date.now() - 3 * 3600e3 },
              { user: this.actor({ name: 'Luis', login: 'luis' }), body: '+1, ship it', date: Date.now() - 3600e3 },
            ]
          : [],
      };
      return new Promise((resolve) => setTimeout(() => resolve(out), 150 + Math.random() * 250));
    }

    diffCheap() {
      return true;
    }

    /** La demo trae revisiones con su hora (las de su historia y las que llegan en vivo): su panel de salud parte el
        tiempo de ciclo en etapas. */
    givesReviews() {
      return true;
    }

    /** Quien ya revisó sigue en la lista de revisores del PR (en GitHub sale de ella). */
    requestedStays() {
      return true;
    }

    /* ---------- editar un archivo (js/editor.js): en la demo, en memoria ---------- */

    canEdit() {
      return true;
    }

    canWrite() {
      return null;
    }

    /** Lo que guardó el editor (rama + ruta → texto) y los cambios de cada commit suyo. */
    get edits() {
      return (this._edits ||= { files: new Map(), diffs: new Map() });
    }

    /** El archivo de una rama: lo que se guardó con el editor o, si no, uno inventado (siempre el mismo) para sus rutas. */
    readFile({ path, ref }) {
      const key = `${ref}\u0000${path}`;
      let text = this.edits.files.get(key);
      if (text == null) {
        const known = demoKnown(path) || this.edits.files.has(`${this.data.repo.defaultBranch}\u0000${path}`);
        if (!known) return Promise.resolve({ missing: true });
        text = this.edits.files.get(`${this.data.repo.defaultBranch}\u0000${path}`) ?? demoFile(path);
      }
      const sha = this.edits.diffs.size + ':' + text.length;
      return new Promise((resolve) => setTimeout(() => resolve({ text, sha, binary: false }), 120));
    }

    /** Un commit en la rama con el archivo nuevo: aparece en el grafo y en el panel de actividad como cualquier push. */
    writeFile({ path, branch, text, message }) {
      const b = this.data.branches.get(branch);
      if (!b) return Promise.reject(new Error(MSG('editor.err.perm')));
      const key = `${branch}\u0000${path}`;
      const known = this.edits.files.has(key) || demoKnown(path);
      const before = this.edits.files.get(key) ?? (known ? this.edits.files.get(`${this.data.repo.defaultBranch}\u0000${path}`) ?? demoFile(path) : '');
      const me = { name: i18n.t('editor.you'), login: 'you' };
      const c = this.commit(branch, message, me, Date.now());
      this.edits.files.set(key, text);
      const patch = GB.editor ? GB.editor.patch(before, text) : '';
      this.edits.diffs.set(c.sha, [{ path, from: null, status: known ? 'modified' : 'added', ...GB.diff.count(patch), binary: false, patch: patch || null, url: null }]);
      this.publish([this.act('push', { title: MSG('act.pushNew', { n: 1, name: branch }), detail: U.firstLine(message), branch, sha: c.sha, actor: this.actor(me) })]);
      return new Promise((resolve) => setTimeout(() => resolve({ sha: c.sha, blob: c.sha }), 200));
    }
  }

  /** ¿Existe esta ruta en la demo? Las de su árbol y las que tocan sus commits inventados (src/, tests/, docs/…). */
  const demoKnown = (path) => DEMO_TREE.includes(path) || /^(src|tests|docs)\/[\w./-]+\.\w+$/.test(path) || ['README.md', 'package.json', 'package-lock.json', 'vite.config.ts', '.github/workflows/ci.yml'].includes(path);

  /** Los archivos del mapa del cambio de una rama de la demo: ruta → [antes, después] (null: no estaba o se fue). Código, así
      que en inglés. */
  function demoChange(s, fix) {
    const Cap = s[0].toUpperCase() + s.slice(1);
    const client = (sig) => `import { ApiError } from './errors';\nexport function request(${sig}) {}\n`;
    if (fix) return { 'src/api/client.ts': [client('path: string'), `import { retry } from './retry';\n${client('path: string, options: RequestOptions')}`] };
    const flow = (extra, needs) => `name: ci\njobs:\n  test:\n    runs-on: ubuntu-latest\n  build:\n    needs: test\n    runs-on: ubuntu-latest\n${extra}  deploy:\n    needs: ${needs}\n    runs-on: ubuntu-latest\n`;
    const pkg = (deps) => JSON.stringify({ name: 'orbita', dependencies: deps });
    return {
      [`server/db/migrations/003_${s}.sql`]: [null, `CREATE TABLE ${s}_items (id bigint PRIMARY KEY, user_id bigint NOT NULL, created_at timestamptz);\nALTER TABLE users ADD COLUMN ${s}_enabled boolean;\nALTER TABLE sessions DROP COLUMN legacy_token;\n`],
      '.github/workflows/ci.yml': [flow('', 'build'), flow('  e2e:\n    needs: build\n    runs-on: ubuntu-latest\n', '[build, e2e]')],
      'package.json': [pkg({ react: '^19.0.0', vite: '^6.1.0' }), pkg({ react: '^19.0.0', vite: '^6.2.0', zod: '^3.24.0' })],
      'src/router.ts': ["import { App } from './App';\nexport const routes = [App];\n", `import { App } from './App';\nimport { ${Cap}View } from './${s}';\nexport const routes = [App, ${Cap}View];\n`],
      [`src/${s}/index.ts`]: [null, `import { use${Cap} } from './use${Cap}';\nexport function ${Cap}View(props: { id: string }) {}\n`],
      [`src/${s}/use${Cap}.ts`]: [null, `import { request } from '../api/client';\nexport function use${Cap}(id: string): ${Cap}State {}\n`],
      'src/api/client.ts': [client('path: string'), client('path: string, options: RequestOptions')],
      'src/utils/legacy.ts': ["import { format } from './format';\nexport const legacyFormat = (value: Date) => format(value);\n", null],
    };
  }

  /** Un archivo de la demo, inventado a partir de su ruta (siempre el mismo): código, Markdown o configuración. */
  function demoFile(path) {
    const rnd = mulberry32([...path].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 11));
    const name = path.split('/').pop();
    const base = name.replace(/\.[^.]+$/, '');
    if (/\.md$/i.test(name)) return `# ${base}\n\n${i18n.t('repo.demoDesc')}\n`;
    if (/\.(json)$/i.test(name)) return `{\n  "name": "orbita",\n  "version": "1.4.0",\n  "private": true\n}\n`;
    if (/\.(ya?ml)$/i.test(name)) return `name: ${base}\non: [push]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm test\n`;
    if (/\.css$/i.test(name)) return `.${base} {\n  display: grid;\n  gap: 8px;\n}\n`;
    const s = base.replace(/[^\w]/g, '') || 'app';
    const Cap = s[0].toUpperCase() + s.slice(1);
    const lines = DEMO_CODE.map((l) => l.replace(/\{s\}/g, s).replace(/\{S\}/g, Cap));
    const out = [];
    for (let i = 0, n = 8 + Math.floor(rnd() * 10); i < n; i++) out.push(lines[Math.floor(rnd() * lines.length)]);
    return out.join('\n') + '\n';
  }

  /* las líneas de código de los cambios inventados: identificadores, así que en inglés; {s} es el ámbito */
  /* el retoque de una línea quitada que vuelve agregada: el primer cambio que le sirve (null si ninguno) */
  const DEMO_TWEAKS = [
    [/\d+/, (d) => String(Number(d) * 2 || 1)],
    [/useState/, 'useReducer'],
    [/client/, 'http'],
    [/items/, 'rows'],
    [/state/, 'value'],
    [/keep/, 'hold'],
    [/load/, 'fetch'],
    [/ApiError/, 'HttpError'],
    [/handles/, 'tolerates'],
    [/component/, 'element'],
  ];
  const tweak = (l) => {
    const hit = DEMO_TWEAKS.find(([re]) => re.test(l));
    return hit ? l.replace(hit[0], hit[1]) : null;
  };

  const DEMO_CODE = [
    "import { useEffect, useState } from 'react';",
    "import { client } from '../api/client';",
    'export function {S}({ items = [] }) {',
    '  const [state, setState] = useState(null);',
    '  if (!items.length) return <Empty label="{s}" />;',
    '  return items.map((it) => <Row key={it.id} {...it} />);',
    '}',
    'export const {s}Limit = 50;',
    '  const res = await client.get(`/{s}`, { retry: 2 });',
    '  if (!res.ok) throw new ApiError(res.status);',
    '  useEffect(() => load{S}(), [query]);',
    "  it('handles an empty {s} response', async () => {",
    '    expect(await load{S}()).toEqual([]);',
    '  });',
    '  .{s}-list { display: grid; gap: 8px; }',
    "  { path: '/{s}', component: {S} },",
    '  // keep the last good value while the next one loads',
    '  return { ...state, loading: false };',
  ];

  /* el árbol del repo de la demo: identificadores, así que en inglés para cualquier idioma */
  const DEMO_TREE = [
    'README.md', 'LICENSE', 'CHANGELOG.md', 'package.json', 'package-lock.json', '.gitignore', '.editorconfig', 'tsconfig.json', 'vite.config.ts', 'Dockerfile',
    '.github/workflows/ci.yml', '.github/workflows/release.yml', '.github/dependabot.yml', '.github/CODEOWNERS',
    'docs/install.md', 'docs/api.md', 'docs/architecture.md', 'docs/contributing.md', 'docs/img/diagram.svg',
    'public/index.html', 'public/favicon.svg', 'public/robots.txt', 'public/logo.png',
    'src/main.ts', 'src/App.tsx', 'src/router.ts', 'src/env.d.ts',
    'src/styles/base.css', 'src/styles/theme.css', 'src/styles/layout.css', 'src/styles/forms.css',
    'src/api/client.ts', 'src/api/health.ts', 'src/api/users.ts', 'src/api/errors.ts', 'src/api/retry.ts',
    'src/auth/session.ts', 'src/auth/tokens.ts', 'src/auth/user.ts', 'src/auth/guard.ts',
    'src/components/Button.tsx', 'src/components/Dialog.tsx', 'src/components/Sidebar.tsx', 'src/components/Table.tsx', 'src/components/Toast.tsx', 'src/components/Avatar.tsx',
    'src/hooks/useFetch.ts', 'src/hooks/useTheme.ts', 'src/hooks/useMedia.ts',
    'src/utils/dates.ts', 'src/utils/format.ts', 'src/utils/storage.ts', 'src/utils/legacy.ts',
    'src/i18n/en.json', 'src/i18n/es.json',
    'tests/auth/session.test.ts', 'tests/api/client.test.ts', 'tests/utils/dates.test.ts', 'tests/setup.ts',
    'server/index.js', 'server/routes/health.js', 'server/routes/users.js', 'server/routes/auth.js', 'server/middleware/rateLimit.js',
    'server/db/schema.sql', 'server/db/migrations/001_init.sql', 'server/db/migrations/002_sessions.sql',
    'scripts/release.sh', 'scripts/seed.js', 'scripts/check-env.sh',
  ];

  GB.DemoSource = DemoSource;
})(window.GB);
