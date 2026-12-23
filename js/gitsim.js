/* GraphBranch — intérprete de git de práctica. Un repo en memoria y los comandos de todos los días
   (commit, branch, checkout/switch, merge, rebase, reset, stash, log, status), más los ejercicios guiados.
   El árbol de trabajo es solo la lista de archivos con cambios sin commit (`touch` los crea) y de los
   borrados a mano (`rm` sin `git`); `git rm` y `git mv` preparan el borrado o el renombre.
   Sin DOM ni red: lo usa la fuente de práctica (sources/practice.js) y lo prueba tools/gitsim.test.mjs.
   La salida de los comandos es la de git (en inglés, como en cualquier terminal); los textos de la
   interfaz van en los idiomas de la app. */
(function (GB) {
  'use strict';

  const AUTHOR = { name: 'You', login: 'you', avatar: null };
  const TEAMMATE = { name: 'Ana', login: 'ana', avatar: null }; // quien sube al remoto en los ejercicios
  const MINUTE = 60e3;
  const UNDO_MAX = 50; // cuántos comandos hacia atrás deshace undo

  /** Hash determinista de 40 hex: la misma historia da los mismos shas (las pruebas y los ejercicios lo necesitan). */
  function hash(text) {
    let out = '';
    let h = 0x811c9dc5;
    for (let round = 0; out.length < 40; round++) {
      for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
      h = Math.imul(h ^ round, 0x85ebca6b) >>> 0;
      out += h.toString(16).padStart(8, '0');
    }
    return out.slice(0, 40);
  }

  /** Separa una línea en palabras, con comillas simples o dobles, como la terminal: `--message="a b"` es una palabra, `--message=a b`. */
  function tokenize(line) {
    const out = [];
    const re = /(?:"[^"]*"|'[^']*'|[^\s"']+)+(?:["'][^\s]*)?|["'][^\s]*/g; // una comilla sin cerrar queda dentro de su palabra: it's
    let m;
    while ((m = re.exec(line))) out.push(m[0].replace(/"([^"]*)"|'([^']*)'/g, (_, d, q) => d ?? q));
    return out;
  }

  /** Copia honda del estado del repo (Map, Set, listas y objetos de datos), para la foto de undo. Sin structuredClone:
      las pruebas cargan este archivo en un contexto de vm que no lo trae. */
  function clone(v) {
    if (v instanceof Map) return new Map([...v].map(([k, x]) => [k, clone(x)]));
    if (v instanceof Set) return new Set([...v].map(clone));
    if (Array.isArray(v)) return v.map(clone);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)]));
    return v;
  }

  class GitError extends Error {}
  const fail = (msg) => {
    throw new GitError(msg);
  };

  /** La carpeta donde vive el proyecto de la práctica: los demás árboles de trabajo se crean a su lado. */
  const HOME = '/home/you';
  /** Lo que cada árbol de trabajo tiene para sí; ramas, etiquetas, stash y remoto son de todos, como en git. */
  const IGNORE = '.gitignore';
  const TREE_KEYS = ['head', 'work', 'staged', 'deleted', 'moved', 'untracked', 'rules', 'merging', 'squash', 'conflicts', 'picking', 'rebasing', 'bisecting', 'reflog'];

  class Repo {
    /** `now`: el instante del primer commit; cada commit nuevo cae un rato después. */
    constructor({ now = Date.now(), branch = 'main' } = {}) {
      this.clock = now;
      this.seq = 0;
      this.commits = new Map();
      this.branches = new Map(); // nombre -> sha
      this.tags = new Map(); // nombre -> sha
      this.notes = new Map(); // nombre -> { message, sha }: las etiquetas anotadas (tag -a), con su mensaje y el sha de su objeto
      this.head = { branch }; // { branch } o { sha } (desprendido)
      this.work = []; // archivos con cambios sin commit y sin preparar, en orden de llegada
      this.staged = []; // { file, isNew }, { file, gone } (git rm) o { file, from } (git mv): lo preparado, a la espera del commit
      this.deleted = []; // archivos que git sigue y se borraron a mano (rm sin git), sin preparar
      this.moved = new Map(); // nuevo -> viejo: lo que movió un mv sin git, para que add lo prepare como renombre
      this.untracked = []; // archivos nuevos que git no sigue (touch --new): clean los borra
      this.rules = []; // las líneas de .gitignore mientras no está en un commit (ver ignoreLines)
      this.cleans = 0; // cuántas veces clean -f borró archivos sin seguir
      this.adds = 0; // cuántas veces add preparó algo
      this.stashes = []; // { files, removed, added, untracked, line, also, base }, el más nuevo primero (stash@{0})
      this.stashShows = 0; // cuántas veces stash show listó lo que guarda un stash
      this.stashSeq = 0; // id del próximo stash: el ejercicio de stash show sabe cuál se miró y cuál volvió
      this.stashSeen = new Set(); // ids de los stash que stash show listó
      this.stashBack = new Set(); // ids de los stash que volvieron con pop o apply
      this.lenient = false; // las partidas de un ejercicio propio fusionan sin conflictos (los enlaces de antes siguen valiendo)
      this.merging = null; // { name, theirs } mientras una fusión (merge --no-commit) espera su commit
      this.squash = null; // el mensaje que deja listo `merge --squash` (SQUASH_MSG) para el próximo commit sin -m
      this.squashed = null; // la punta de la última rama que trajo un merge --squash
      this.aborts = 0; // cuántas fusiones se cancelaron con merge --abort
      this.conflicts = []; // los archivos en conflicto de una fusión a medias («both modified»), hasta que add los marca resueltos
      this.conflictMerges = 0; // cuántas fusiones con conflicto se cerraron con commit tras resolverlos
      this.picking = null; // { sha } mientras un cherry-pick --no-commit espera su commit
      this.pickAborts = 0; // cuántos cherry-pick se cancelaron con cherry-pick --abort
      this.revertAborts = 0; // cuántos revert --no-commit se cancelaron con revert --abort
      this.rebasing = null; // { orig, branch, onto, rest, done, stopped } mientras un rebase espera su --continue
      this.conflictRebases = 0; // cuántos rebase terminaron tras resolver algún conflicto
      this.rebaseAborts = 0; // cuántos rebase se cancelaron con rebase --abort
      this.bisecting = null; // { from: HEAD al empezar, bad, good, skip, log, checked } mientras un bisect busca
      this.bug = null; // el commit que rompió las pruebas del proyecto simulado (npm test): el ejercicio de bisect lo pone
      this.bisected = null; // el primer commit malo que encontró el último bisect
      this.reflog = []; // { sha, msg }, el más nuevo al final (HEAD@{0}); cada vez que HEAD se mueve
      this.renamed = null; // { from, to } si el último comando renombró una rama (branch -m): el panel de actividad lo dice así
      this.remote = null; // { name, branches: Map rama -> sha }: el remoto simulado (origin), lo que tiene «el servidor»
      this.tracking = new Map(); // rama -> sha: las ramas de seguimiento (origin/<rama>), lo que se supo en el último fetch o push
      this.upstream = new Map(); // rama local -> rama del remoto que sigue (push -u, o la de partida del escenario)
      this.defaultBranch = branch;
      this.branches.set(branch, null);
      this.trees = [{ path: `${HOME}/app`, state: null }]; // los árboles de trabajo (git worktree), el principal primero; `state` guarda lo propio de cada uno (TREE_KEYS) mientras se está en otro
      this.here = this.trees[0].path; // en cuál se está: lo suyo son los campos de este repo, y su `state` es null
      this.back = null; // el árbol de antes del último cd (cd -)
      this.treesUsed = 0; // cuántos árboles con algo hecho en ellos se quitaron (worktree remove, o rm y worktree prune)
      this.undos = []; // { line, state }: la foto del repo antes de cada comando que lo cambió (undo la repone), la más nueva al final
    }

    /* ---------- lectura ---------- */

    get headSha() {
      return this.head.branch ? this.branches.get(this.head.branch) : this.head.sha;
    }

    short(sha) {
      return sha.slice(0, 7);
    }

    /** El asunto de un commit: lo que git pone cuando el mensaje va en una línea (su primer párrafo). */
    subject(sha) {
      return this.commits.get(sha).message.split(/\n\s*\n/)[0].replace(/\n/g, ' ');
    }

    /** Todos los commits alcanzables desde `sha` (incluido él). */
    ancestors(sha) {
      const seen = new Set();
      const stack = sha ? [sha] : [];
      while (stack.length) {
        const s = stack.pop();
        if (seen.has(s)) continue;
        seen.add(s);
        stack.push(...this.commits.get(s).parents);
      }
      return seen;
    }

    isAncestor(a, b) {
      return this.ancestors(b).has(a);
    }

    /** La rama de seguimiento que nombra `ref` (origin/main, remotes/origin/main o refs/remotes/origin/main): «main», o nulo. */
    trackingName(ref) {
      if (!this.remote) return null;
      const m = /^(?:refs\/)?(?:remotes\/)?([^/]+)\/(.+)$/.exec(ref);
      return m && m[1] === this.remote.name && this.tracking.has(m[2]) ? m[2] : null;
    }

    /** Cuántos commits tiene `a` que `b` no: el adelanto (o, al revés, el atraso) de una rama frente a su remoto. */
    aheadOf(a, b) {
      const theirs = this.ancestors(b);
      return [...this.ancestors(a)].filter((s) => !theirs.has(s)).length;
    }

    /** La línea de status que compara la rama actual con la que sigue en el remoto (vacía si no sigue ninguna). */
    trackingLines() {
      const b = this.head.branch;
      const up = b && this.remote && this.upstream.get(b);
      if (!up) return [];
      const name = `${this.remote.name}/${up}`;
      if (!this.tracking.has(up)) return [`Your branch is based on '${name}', but the upstream is gone.`];
      const ahead = this.aheadOf(this.headSha, this.tracking.get(up));
      const behind = this.aheadOf(this.tracking.get(up), this.headSha);
      const n = (k) => `${k} commit${k > 1 ? 's' : ''}`;
      if (ahead && behind) return [`Your branch and '${name}' have diverged,`, `and have ${ahead} and ${behind} different commits each, respectively.`, '  (use "git merge" or "git rebase" to bring in the remote changes)'];
      if (ahead) return [`Your branch is ahead of '${name}' by ${n(ahead)}.`, '  (use "git push" to publish your local commits)'];
      if (behind) return [`Your branch is behind '${name}' by ${n(behind)}, and can be fast-forwarded.`, '  (use "git merge" to update your local branch)'];
      return [`Your branch is up to date with '${name}'.`];
    }

    /** Qué commit nombra `ref`: HEAD, rama, sha (o su principio), con ~n y ^ detrás. Nulo si no existe. */
    resolve(ref) {
      const m = /^(.*?)((?:[~^]\d*)*)$/.exec(ref);
      let base = m[1];
      let sha;
      const log = /^(?:HEAD|@)@\{(\d+)\}$/.exec(base);
      if (log) {
        const i = this.reflog.length - 1 - Number(log[1]);
        if (!this.reflog.length && log[1] === '0') sha = this.headSha;
        else if (i >= 0) sha = this.reflog[i].sha;
        else return null;
      } else if (base === 'HEAD' || base === '@') sha = this.headSha;
      else if (this.branches.has(base)) sha = this.branches.get(base);
      else if (this.tags.has(base)) sha = this.tags.get(base);
      else if (this.trackingName(base) != null) sha = this.tracking.get(this.trackingName(base));
      else if (/^[0-9a-f]{4,40}$/i.test(base)) {
        const hits = [...this.commits.keys()].filter((s) => s.startsWith(base.toLowerCase()));
        if (hits.length !== 1) return null;
        sha = hits[0];
      } else if (/-g[0-9a-f]{4,40}$/i.test(base)) {
        // lo que escribe describe (v1.0-2-g1a2b3c4): git solo mira el sha del final
        const tail = base.slice(base.lastIndexOf('-g') + 2).toLowerCase();
        const hits = [...this.commits.keys()].filter((s) => s.startsWith(tail));
        if (hits.length !== 1) return null;
        sha = hits[0];
      } else return null;
      if (sha == null) return null;
      for (const [, op, n] of m[2].matchAll(/([~^])(\d*)/g)) {
        const steps = n === '' ? 1 : Number(n);
        if (op === '~') {
          for (let i = 0; i < steps; i++) {
            sha = this.commits.get(sha).parents[0];
            if (!sha) return null;
          }
        } else {
          sha = this.commits.get(sha).parents[steps - 1];
          if (!sha) return null;
        }
      }
      return sha;
    }

    /** Commits de la historia de `sha` (o de varios, juntos), del más nuevo al más viejo (los padres siempre después del hijo).
        Los de `without` (un conjunto) no entran. */
    log(sha, without = new Set()) {
      const set = new Set();
      for (const tip of Array.isArray(sha) ? sha : [sha]) for (const s of this.ancestors(tip)) if (!without.has(s)) set.add(s);
      const out = [];
      const children = new Map([...set].map((s) => [s, 0]));
      for (const s of set) for (const p of this.commits.get(s).parents) if (set.has(p)) children.set(p, children.get(p) + 1);
      const ready = [...set].filter((s) => children.get(s) === 0);
      while (ready.length) {
        ready.sort((a, b) => this.commits.get(a).date - this.commits.get(b).date || (a < b ? -1 : 1));
        const s = ready.pop();
        out.push(s);
        for (const p of this.commits.get(s).parents) {
          if (!set.has(p)) continue;
          children.set(p, children.get(p) - 1);
          if (children.get(p) === 0) ready.push(p);
        }
      }
      return out;
    }

    /** Lo mismo en el orden de --graph: cada línea de historia seguida, sin mezclarla con las otras. */
    topoLog(tips, without = new Set()) {
      const set = new Set();
      for (const tip of tips) for (const s of this.ancestors(tip)) if (!without.has(s)) set.add(s);
      const children = new Map([...set].map((s) => [s, 0]));
      for (const s of set) for (const p of this.commits.get(s).parents) if (set.has(p)) children.set(p, children.get(p) + 1);
      const ready = tips.filter((s) => children.get(s) === 0).sort((a, b) => this.commits.get(a).date - this.commits.get(b).date);
      const out = [];
      while (ready.length) {
        const s = ready.pop();
        out.push(s);
        for (const p of this.commits.get(s).parents) {
          if (!set.has(p)) continue;
          children.set(p, children.get(p) - 1);
          if (children.get(p) === 0) ready.push(p);
        }
      }
      return out;
    }

    /** Dónde apuntan las ramas, las etiquetas y HEAD: «HEAD -> main, tag: v1, feature». */
    decorations(sha) {
      const names = [...this.branches].filter(([, s]) => s === sha).map(([n]) => n);
      const head = this.head.branch ? this.branches.get(this.head.branch) === sha : this.head.sha === sha;
      const list = names.map((n) => (head && this.head.branch === n ? `HEAD -> ${n}` : n));
      if (this.remote) for (const [n, s] of this.tracking) if (s === sha) list.push(`${this.remote.name}/${n}`);
      for (const [n, s] of this.tags) if (s === sha) list.push(`tag: ${n}`);
      if (head && !this.head.branch) list.unshift('HEAD');
      return list.length ? ` (${list.join(', ')})` : '';
    }

    /* ---------- escritura ---------- */

    /** Un commit nuevo con esos padres (no mueve ninguna rama). */
    make(message, parents) {
      this.clock += (7 + (this.seq % 5)) * MINUTE;
      const sha = hash(`${parents.join(',')}|${message}|${this.seq++}`);
      this.commits.set(sha, { sha, parents, message, author: AUTHOR, date: this.clock, url: null });
      return sha;
    }

    /** Un commit nuevo que copia otro (rebase, cherry-pick): se lleva lo que ese cambió, borró y renombró. */
    copy(src, parents, message) {
      const sha = this.make(message ?? this.commits.get(src).message, parents);
      const from = this.commits.get(src);
      const to = this.commits.get(sha);
      if (from.files) to.files = from.files.slice();
      if (from.files) to.blobs = Object.fromEntries(from.files.map((f) => [f, from.blobs?.[f] ?? src])); // el mismo contenido (ver treeOf)
      if (from.removed) to.removed = from.removed.slice();
      if (from.renames) to.renames = from.renames;
      if (from.rules) to.rules = from.rules.slice();
      if (from.added) to.added = from.added.slice();
      to.patch = from.patch ?? src; // el mismo cambio en otro lugar: lo que git compara con el patch-id
      return sha;
    }

    /** Los archivos de un commit: nombre → de qué commit es su contenido, o null si se borró. Uno que ningún commit tocó no
        está. Sin contenido de verdad, es lo que dice si dos versiones son la misma: una copia lleva la del original. */
    treeOf(sha, memo) {
      const path = [];
      let at = sha;
      for (; at && !memo.has(at); at = this.commits.get(at).parents[0]) path.push(at);
      let tree = at ? memo.get(at) : new Map();
      for (const s of path.reverse()) {
        const c = this.commits.get(s);
        const theirs = c.parents[1];
        if (theirs || c.files || c.removed) tree = new Map(tree);
        const drop = (f) => (tree.has(`+${f}`) ? tree.delete(f) : tree.set(f, null)); // creado y borrado: como si nunca hubiera estado
        if (theirs) {
          const other = this.treeOf(theirs, memo);
          // sin ningún archivo anotado en esa historia (un repo de verdad copiado) no hay qué traer, y mirarla cuesta
          if (other.size) {
            for (const [f, was] of this.sideStates(theirs, c.parents[0])) {
              if (was === 'A' && !tree.has(f)) tree.set(`+${f}`, true);
              was === 'D' ? drop(f) : tree.set(f, other.get(f));
            }
          }
        }
        for (const f of c.removed || []) drop(f);
        for (const f of c.files || []) {
          if ((c.added || []).includes(f) && !tree.has(f)) tree.set(`+${f}`, true);
          tree.set(f, c.blobs?.[f] ?? s);
        }
        memo.set(s, tree);
      }
      return tree;
    }

    /** Repite los commits que le faltan al rebase en curso, uno por uno: se detiene en el que choca (o tras el primero, con
        -i) y al terminar deja la rama en el último. `out`: lo que ya se dijo. */
    replay(out = []) {
      const st = this.rebasing;
      const memo = new Map();
      let fresh = null; // la copia que hizo esta misma vuelta: solo a esa se le puede juntar un «fixup!» sin copiarla otra vez
      while (st.rest.length) {
        const [{ sha: s, fixup }, ...left] = st.rest;
        const c = this.commits.get(s);
        const base = this.headSha;
        st.rest = left;
        st.done++;
        if (!fixup && !left[0]?.fixup && c.parents[0] === base) this.head = { sha: s }; // ya está donde tiene que quedar: es el mismo, no una copia
        else {
          // fusión de tres lados, archivo por archivo: el del padre del commit, el del commit y el de aquí
          const mine = this.statesOf([s]);
          const [was, theirs, ours] = this.lenient || !mine.size ? [] : [c.parents[0] ? this.treeOf(c.parents[0], memo) : new Map(), this.treeOf(s, memo), this.treeOf(base, memo)];
          const same = (f) => !!ours && ours.get(f) === theirs.get(f); // ya está aquí igual
          const clash = [...mine.keys()].filter((f) => ours && !same(f) && ours.get(f) !== was.get(f)).sort();
          if (clash.length) {
            for (const [f, how] of mine) if (!clash.includes(f) && !same(f)) this.staged.push(how === 'D' ? { file: f, gone: true } : { file: f, isNew: how === 'A', blob: theirs.get(f) });
            this.conflicts = clash;
            Object.assign(st, { stopped: s, fixup: !!fixup, edit: false });
            const name = `${this.short(s)}... ${this.subject(s)}`;
            return [
              ...out,
              ...clash.flatMap((f) => [`Auto-merging ${f}`, `CONFLICT (content): Merge conflict in ${f}`]),
              `error: could not apply ${name}`,
              'hint: Resolve all conflicts manually, mark them as resolved with',
              'hint: "git add/rm <conflicted_files>", then run "git rebase --continue".',
              'hint: You can instead skip this commit: run "git rebase --skip".',
              'hint: To abort and get back to the state before "git rebase", run "git rebase --abort".',
              `Could not apply ${name}`,
            ];
          }
          if (mine.size && [...mine.keys()].every(same)) {
            // no queda nada que cambiar: git tampoco deja un commit vacío
            out = [...out, `dropping ${s} ${this.subject(s)} -- patch contents already upstream`];
            // sus «fixup!» no se juntan al commit de antes, que es de la base: quedan como commits propios
            const own = fixup ? 0 : left.findIndex((x) => !x.fixup);
            st.rest = left.map((x, i) => (own < 0 || i < own ? { sha: x.sha } : x));
            continue;
          }
          if (fixup) {
            if (base !== fresh) fresh = this.copy(base, this.commits.get(base).parents);
            this.meld(fresh, [s]);
            memo.delete(fresh);
          } else {
            fresh = this.copy(s, [base]);
            const to = this.commits.get(fresh);
            for (const k of ['files', 'removed', 'added']) if (to[k]?.some(same)) to[k] = to[k].filter((f) => !same(f));
          }
          this.head = { sha: fresh };
        }
        if (st.edit) {
          // sin editor: rebase -i se detiene tras el primer commit, como con «edit», hasta --continue o --abort
          st.edit = false;
          return [...out, `Stopped at ${this.short(this.headSha)}  ${this.subject(s)}`, "You can amend the commit now, then run 'rebase --continue' (or 'rebase --abort' to cancel)."];
        }
      }
      this.branches.set(st.branch, this.headSha);
      this.head = { branch: st.branch };
      if (st.solved) this.conflictRebases++;
      this.rebasing = null;
      return [...out, `Successfully rebased and updated refs/heads/${st.branch}.`];
    }

    /** Lo resuelto entra en el commit que se había detenido (`msg`, o el mensaje que traía); un «fixup!», en el de antes. */
    settle(msg, all = false) {
      const st = this.rebasing;
      const head = this.headSha;
      const sha = st.fixup ? this.copy(head, this.commits.get(head).parents) : this.make(msg ?? this.commits.get(st.stopped).message, [head]);
      this.head = { sha };
      this.take(sha, all);
      Object.assign(st, { stopped: null, fixup: false, solved: true });
      return `[detached HEAD ${this.short(sha)}] ${this.subject(sha)}`;
    }

    /** La lista de un rebase con --autosquash: cada «fixup! …» detrás del commit anterior que nombra (por su titular, su sha o
        el principio del titular, en ese orden, como git) → [{ sha, fixups }]. El que no encuentra el suyo queda donde estaba. */
    autosquash(own) {
      const out = [];
      for (const sha of own) {
        const m = /^(?:fixup! +)+(.+)$/.exec(this.subject(sha));
        const at = m && [(x) => this.subject(x.sha) === m[1], (x) => /^[0-9a-f]{4,40}$/.test(m[1]) && [x.sha, ...x.fixups].some((s) => s.startsWith(m[1])), (x) => this.subject(x.sha).startsWith(m[1])].map((is) => out.find(is)).find(Boolean);
        if (at) at.fixups.push(sha);
        else out.push({ sha, fixups: [] });
      }
      return out;
    }

    /** Junta en el commit `sha` lo que cambiaron `fixups`, sin su mensaje. `sha` tiene que ser una copia nueva. */
    meld(sha, fixups) {
      const to = this.commits.get(sha);
      for (const c of fixups.map((s) => this.commits.get(s))) {
        const again = to.removed || []; // lo que ese commit borró y el arreglo repone no es nuevo: solo cambió
        this.staged = [
          ...(c.files || []).map((file) => ({ file, isNew: (c.added || []).includes(file) && !again.includes(file), blob: c.blobs?.[file] ?? c.sha })),
          ...(c.removed || []).map((file) => ({ file, gone: true })),
        ];
        this.take(sha, false);
        // un archivo que el commit creó y el arreglo renombra solo quedó creado; renombrado dos veces, es un cambio de nombre
        const renames = Math.min((to.renames || 0) + (c.renames || 0), (to.added || []).length, (to.removed || []).length);
        if (renames) to.renames = renames;
        else delete to.renames;
      }
    }

    /** Cómo dejaron los commits de `sha` que `other` no tiene cada archivo que tocaron: 'A' creado, 'D' borrado, 'M' cambiado. */
    sideStates(sha, other) {
      return this.statesOf(this.log(sha, this.ancestors(other)).reverse());
    }

    /** Lo mismo de una lista de commits, del más viejo al más nuevo. */
    statesOf(shas) {
      const states = new Map();
      for (const s of shas) {
        const c = this.commits.get(s);
        // lo que nació y se borró en el camino no llega a ningún lado, y lo que se borró y volvió solo cambió
        for (const f of c.removed || []) states.get(f) === 'A' ? states.delete(f) : states.set(f, 'D');
        for (const f of c.files || []) states.set(f, states.get(f) === 'A' || ((c.added || []).includes(f) && !states.has(f)) ? 'A' : 'M');
      }
      return states;
    }

    /** Prepara lo que trae la otra rama (`sideStates`) como llegó: nuevo, cambiado o borrado. Lo de `mine` no: choca o ya está.
        `theirs`: la punta de la otra rama. */
    stageIncoming(incoming, theirs, mine = new Map()) {
      const tree = this.treeOf(theirs, new Map());
      for (const f of [...incoming.keys()].filter((x) => !mine.has(x)).sort()) {
        const st = incoming.get(f);
        this.staged.push(st === 'D' ? { file: f, gone: true } : { file: f, isNew: st === 'A', ...(tree.has(f) && { blob: tree.get(f) }) });
        if (f === IGNORE && st !== 'D') this.rules = this.rulesAt(theirs).slice();
      }
    }

    /** Se niega, como git, si lo que trae la otra rama pisaría un archivo sin seguir. */
    needRoom(incoming) {
      const over = this.untracked.filter((f) => incoming.has(f) && incoming.get(f) !== 'D').sort();
      const rules = this.ignoreRules();
      const lost = over.filter((f) => this.ignoredAt(f, false, null, rules) === null); // uno ignorado se pisa sin avisar, como en git
      if (lost.length) fail(`error: The following untracked working tree files would be overwritten by merge:\n${lost.map((f) => `\t${f}`).join('\n')}\nPlease move or remove them before you merge.\nAborting`);
      if (over.length) this.untracked = this.untracked.filter((f) => !over.includes(f));
    }

    /** merge --squash: HEAD no se mueve y no queda una fusión abierta; solo el mensaje del próximo commit, que cuenta los de la
        rama (el SQUASH_MSG de git, sin la fecha, que el log de la práctica tampoco dice). */
    leaveSquashed(ours, theirs) {
      const had = this.ancestors(ours);
      const list = this.log(theirs).filter((s) => !had.has(s)).flatMap((s) => {
        const c = this.commits.get(s);
        return ['', `commit ${s}`, ...(c.parents.length > 1 ? [`Merge: ${c.parents.map((p) => this.short(p)).join(' ')}`] : []), `Author: ${c.author.name}`, '', ...c.message.trimEnd().split('\n').map((l) => `    ${l}`)];
      });
      this.squashed = theirs;
      this.squash = ['Squashed commit of the following:', ...list].join('\n');
    }

    /** Un archivo que chocó quedó resuelto de verdad: con add o git rm, no con `restore --staged`, que solo lo suelta. */
    solved(f) {
      if (this.merging?.clash) this.merging.clash = this.merging.clash.filter((x) => x !== f);
    }

    /** Marca resuelto un archivo en conflicto (add): sale de la lista y queda preparado como cambiado, o como borrado si
        se borró a mano. */
    resolveConflict(f) {
      this.solved(f);
      this.conflicts = this.conflicts.filter((x) => x !== f);
      if (this.deleted.includes(f)) {
        this.stageDeletion(f);
        return;
      }
      this.work = this.work.filter((w) => w !== f);
      if (!this.staged.some((s) => s.file === f)) this.staged.push({ file: f, isNew: false });
      this.adds++;
    }

    /** Mueve la rama de HEAD (o HEAD, si está desprendido). */
    moveHead(sha) {
      if (this.head.branch) this.branches.set(this.head.branch, sha);
      else this.head = { sha };
    }

    commit(message) {
      const sha = this.make(message, this.headSha ? [this.headSha] : []);
      this.moveHead(sha);
      this.clearTree();
      return sha;
    }

    /** Lo que se lleva el próximo commit: lo preparado y, con `all` (commit -a), también lo cambiado sin preparar.
        Lo sin seguir nunca entra. Lo que se lleva sale de las listas y se suma a lo anotado en el commit (`files`). */
    take(sha, all) {
      const staged = this.staged.filter((s) => !(all && s.isNew && this.deleted.includes(s.file)));
      const files = [...new Set([...staged.filter((s) => !s.gone).map((s) => s.file), ...(all ? this.work : [])])];
      const removed = [...new Set([...staged.filter((s) => s.gone || s.from).map((s) => s.from ?? s.file), ...(all ? this.deleted.filter((f) => !this.staged.some((s) => s.isNew && s.file === f)) : [])])];
      const loose = all ? this.work : [];
      this.staged = [];
      if (all) {
        this.work = [];
        this.deleted = [];
      }
      const c = this.commits.get(sha);
      if (files.includes(IGNORE)) c.rules = this.rules.slice();
      if (files.length || removed.length) delete c.patch; // ya no es el mismo cambio que el commit que copió
      // lo que este commit borra deja de contar como cambiado, y lo que crea deja de contar como borrado (commit --amend)
      const keep = (list, drop) => (list || []).filter((f) => !drop.includes(f));
      if (files.length || removed.length) {
        const nextFiles = [...new Set([...keep(c.files, removed), ...files])];
        // con --amend, borrar con git rm un archivo que este mismo commit creó lo deja como si nunca hubiera estado
        const unmade = staged.filter((s) => s.gone && (c.added || []).includes(s.file)).map((s) => s.file);
        const nextRemoved = [...new Set([...keep(c.removed, files), ...removed])].filter((f) => !unmade.includes(f));
        for (const f of files) (c.blobs ??= {})[f] = (!loose.includes(f) && staged.find((x) => x.file === f)?.blob) || sha;
        if (nextFiles.length) c.files = nextFiles;
        else delete c.files;
        if (nextRemoved.length) c.removed = nextRemoved;
        else delete c.removed;
        // lo que entra como nuevo (show lo marca con A); lo que el commit borra deja de serlo
        const nextAdded = [...new Set([...keep(c.added, removed), ...staged.filter((s) => s.isNew || s.from).map((s) => s.file)])].filter((f) => nextFiles.includes(f));
        if (nextAdded.length) c.added = nextAdded;
        else delete c.added;
      }
      const renames = staged.filter((s) => s.from).length;
      if (renames) c.renames = (c.renames || 0) + renames;
      return files;
    }

    /**
     * stash show [<stash>]: los archivos que guarda un stash, sin devolverlos ni soltarlo. Sin contenido no hay
     * líneas que contar: la forma de siempre (--stat) lista los nombres y cuántos son; --name-only y --name-status
     * como git (A nuevo, M cambiado, D borrado). -u suma lo sin seguir que apartó stash -u, --only-untracked solo eso.
     */
    stashShow(args) {
      const opts = { stat: false, names: false, status: false, untracked: false, only: false };
      const refs = [];
      let ends = false;
      for (const a of args) {
        if (ends) refs.push(a);
        else if (a === '--') ends = true;
        else if (a === '--stat') opts.stat = true;
        else if (a === '--name-only') opts.names = true;
        else if (a === '--name-status') opts.status = true;
        else if (a === '-u' || a === '--include-untracked') opts.untracked = true;
        else if (a === '--only-untracked') opts.only = true;
        else if (a === '--no-include-untracked') opts.untracked = opts.only = false;
        else if (a === '-p' || a === '--patch') fail('fatal: stash show -p needs file contents, and the practice has none: try --name-status');
        else if (a.length > 1 && a[0] === '-' && !/^-\d/.test(a)) fail(`error: unknown option '${a.replace(/^-+/, '')}'\nusage: stash show [-u | --include-untracked | --only-untracked] [--stat | --name-only | --name-status] [<stash>]`);
        else refs.push(a);
      }
      if (refs.length > 1) fail(`error: Too many revisions specified: ${refs.map((r) => `'${r}'`).join(' ')}`);
      if (!this.stashes.length) fail('error: No stash entries found.');
      const ref = refs[0] ?? '0';
      const m = /^(?:stash@\{(\d+)\}|(\d+))$/.exec(ref);
      const i = m ? Number(m[1] ?? m[2]) : -1;
      if (i < 0 || i >= this.stashes.length) fail(`error: ${ref} is not a valid reference`);
      const entry = this.stashes[i];
      const rows = [];
      if (!opts.only) {
        for (const f of entry.files) rows.push([(entry.added || []).includes(f) ? 'A' : 'M', f]);
        for (const f of entry.removed || []) rows.push(['D', f]);
      }
      if (opts.untracked || opts.only) for (const f of entry.untracked || []) rows.push(['A', f]);
      rows.sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
      this.stashShows++;
      this.stashSeen.add(entry.id);
      return fileLines(rows, opts);
    }

    /** Lo que cambió un commit: [A|M|D, archivo], ordenado por nombre. A es lo que entró preparado como nuevo (add de
        un archivo sin seguir, o el nombre nuevo de un mv): la práctica no sabe qué archivos traía el escenario. */
    commitRows(sha) {
      const c = this.commits.get(sha);
      const rows = [...(c.files || []).map((f) => [(c.added || []).includes(f) ? 'A' : 'M', f]), ...(c.removed || []).map((f) => ['D', f])];
      return rows.sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
    }

    /** Vacía el árbol de trabajo y lo preparado (commit, reset --hard, stash, merge --abort): lo sin seguir se queda. */
    clearTree(mine = () => true) {
      const rest = (f) => !mine(f);
      this.work = this.work.filter(rest);
      this.staged = this.staged.filter((s) => rest(s.file));
      this.deleted = this.deleted.filter(rest);
      for (const [to, from] of this.moved) if (mine(to) || mine(from)) this.moved.delete(to);
    }

    /** Qué archivos nombran esas rutas (un archivo, una carpeta, `.` o un patrón): sin ninguna, todos. Como git, una que no
        nombra nada que siga es un error (con `withNew`, tampoco entre lo sin seguir). */
    pathPicker(paths, withNew) {
      if (!paths.length) return () => true;
      const out = new Set(this.staged.flatMap((s) => (s.gone ? [s.file] : s.from ? [s.from] : [])));
      const known = [...this.inHistory(), ...this.work, ...this.deleted, ...this.staged.map((s) => s.file)].filter((f) => !out.has(f)).concat(withNew ? this.loose() : []);
      const lost = paths.filter((p) => !pathMatch(p, '') && !known.some((f) => pathMatch(p, f)));
      if (withNew && lost.length === paths.length) return () => false; // con -u, git no se queja: no hay nada que apartar
      if (lost.length) fail(`${lost.map((p) => `error: pathspec ':(,prefix:0)${p}' did not match any file(s) known to git`).join('\n')}\nDid you forget to 'git add'?`);
      return (f) => paths.some((p) => pathMatch(p, f));
    }

    /** Tira lo cambiado y lo preparado (reset --hard, merge --abort): lo que sacó un rm --cached vuelve a seguirse. */
    discardTree(mine = () => true) {
      this.untracked = this.untracked.filter((f) => !this.staged.some((s) => s.gone && s.cached && s.file === f && mine(f)));
      this.clearTree(mine);
    }

    /** Un borrado y un archivo nuevo preparados que salieron de un mv sin git son un renombre, como lo ve git. */
    pairMoves() {
      for (const [to, from] of this.moved) {
        const a = this.staged.findIndex((s) => s.isNew && s.file === to);
        const b = this.staged.findIndex((s) => s.gone && !s.cached && s.file === from);
        if (a < 0 || b < 0) continue;
        // el renombre queda donde estaba el borrado del nombre viejo
        this.staged[b] = { file: to, from };
        this.staged.splice(a, 1);
        this.moved.delete(to);
      }
    }

    /** Cuántos archivos tocó el commit: los nuevos o cambiados y los borrados (un renombre cuenta uno). */
    changedCount(sha) {
      const c = this.commits.get(sha);
      if (!c.files && !c.removed) return 0;
      return new Set([...(c.files || []), ...(c.removed || [])]).size - (c.renames || 0);
    }

    /** Los archivos que la historia de HEAD borró (git rm) y no volvió a crear: ya no existen. */
    goneInHistory() {
      const gone = new Set();
      if (!this.headSha) return gone;
      for (const s of this.log(this.headSha).reverse()) {
        const c = this.commits.get(s);
        for (const f of c.files || []) gone.delete(f);
        for (const f of c.removed || []) gone.add(f);
      }
      return gone;
    }

    /** Los archivos que la historia de HEAD creó o cambió y no borró: existen aunque no tengan cambios. */
    inHistory() {
      const seen = new Set();
      if (!this.headSha) return seen;
      for (const s of this.log(this.headSha).reverse()) {
        const c = this.commits.get(s);
        for (const f of c.removed || []) seen.delete(f);
        for (const f of c.files || []) seen.add(f);
      }
      return seen;
    }

    /** Las líneas de .gitignore: lo escrito en el árbol y, si no cambió, lo del commit más nuevo que lo tocó. */
    ignoreLines() {
      if (!this.exists(IGNORE)) return [];
      if (this.untracked.includes(IGNORE) || this.work.includes(IGNORE) || this.staged.some((s) => s.file === IGNORE)) return this.rules;
      return this.rulesAt(this.headSha);
    }

    /** Las de un commit: las del más nuevo de su historia que las escribió. */
    rulesAt(sha) {
      const last = sha && this.log(sha).find((s) => this.commits.get(s).rules);
      return last ? this.commits.get(last).rules : [];
    }

    /** Sus reglas, la última primero. Quien mira muchos archivos las arma una vez y las pasa. */
    ignoreRules() {
      return this.ignoreLines().map((line, i) => ignoreRule(line, i + 1)).filter(Boolean).reverse();
    }

    /** Lo que .gitignore hace con una ruta, como git: la carpeta o el archivo que deja fuera (una carpeta se lleva todo lo
        de adentro, y ningún `!` lo recupera), o null. `why` recibe el número y el texto de la línea que decidió. */
    ignoredAt(path, isDir = false, why = null, rules = this.ignoreRules()) {
      if (!rules.length) return null;
      const parts = path.split('/');
      for (let i = 1; i <= parts.length; i++) {
        const at = parts.slice(0, i).join('/');
        const hit = rules.find((r) => (!r.dir || i < parts.length || isDir) && r.test(r.whole ? at : parts[i - 1]));
        if (!hit) continue;
        if (why && (i === parts.length || !hit.not)) Object.assign(why, { n: hit.n, line: hit.line, not: hit.not });
        if (!hit.not) return at;
      }
      return null;
    }

    ignored(f) {
      return this.ignoredAt(f) !== null;
    }

    /** Lo que git muestra como sin seguir: lo nuevo que .gitignore no deja fuera. */
    loose() {
      const rules = this.ignoreRules();
      return this.untracked.filter((f) => this.ignoredAt(f, false, null, rules) === null);
    }

    /** Lo que .gitignore deja fuera, como lo lista status --ignored: una carpeta entera, con su `/`. */
    ignoredNames() {
      const loose = this.loose();
      const shown = new Set(loose);
      return [...new Set(this.untracked.filter((f) => !shown.has(f)).map((f) => this.untrackedDir(f, loose) || f))].sort();
    }

    /** Si git sigue el archivo (está en el índice). Sin contenido real, todo nombre que no sea nuevo sin seguir,
        borrado en la historia o con su borrado ya preparado se da por seguido, como hace `touch`. */
    tracked(f) {
      const s = this.staged.find((x) => x.file === f);
      if (s) return !s.gone;
      if (this.untracked.includes(f)) return false;
      if (this.staged.some((x) => x.from === f)) return false;
      if (this.work.includes(f) || this.deleted.includes(f)) return true;
      return !this.goneInHistory().has(f);
    }

    /** Si el archivo existe con certeza en el árbol (para no pisarlo con un mv): sin contenido, solo lo que se nombró. */
    exists(f) {
      if (this.deleted.includes(f)) return false;
      if (this.work.includes(f) || this.untracked.includes(f)) return true;
      const s = this.staged.find((x) => x.file === f);
      if (s) return !s.gone;
      if (this.staged.some((x) => x.from === f)) return false;
      return this.inHistory().has(f);
    }

    /** Lo que git anota en el reflog de HEAD por ese comando. */
    reflogMessage(cmd, args, from) {
      const { flags, rest } = parse(args, ['-m']);
      if (cmd === 'commit' && flags['--amend']) return `commit (amend): ${this.subject(this.headSha)}`;
      if (cmd === 'commit') return `commit: ${flags['-m'] ?? this.subject(this.headSha)}`;
      if (cmd === 'checkout' || cmd === 'switch' || cmd === 'bisect') return `checkout: moving from ${from} to ${this.head.branch ?? this.short(this.headSha)}`;
      if (cmd === 'reset') return `reset: moving to ${rest[0] || 'HEAD'}`;
      if (cmd === 'branch') return `Branch: renamed refs/heads/${from} to refs/heads/${this.head.branch}`;
      return `${cmd}${args.length ? ` ${args.join(' ')}` : ''}`;
    }

    /** Saca de lo preparado esos archivos: los cambiados vuelven a «sin preparar» y los nuevos a «sin seguir». */
    unstage(files) {
      for (const f of files) {
        const i = this.staged.findIndex((s) => s.file === f);
        if (i < 0) continue;
        const [out] = this.staged.splice(i, 1);
        if (out.gone) {
          // un borrado preparado vuelve a ser un borrado a mano; si fue rm --cached, el archivo sigue ahí, sin seguir: vuelve a seguirse
          if (out.cached) this.untracked = this.untracked.filter((u) => u !== f);
          else if (!this.deleted.includes(f)) this.deleted.push(f);
          continue;
        }
        if (out.from) {
          // un renombre preparado se deshace como lo haría git: el viejo, borrado; el nuevo, sin seguir
          if (!this.deleted.includes(out.from)) this.deleted.push(out.from);
          if (!this.untracked.includes(f)) this.untracked.push(f);
          this.work = this.work.filter((w) => w !== f);
          continue;
        }
        const list = out.isNew ? this.untracked : this.work;
        if (!list.includes(f)) list.push(f);
      }
    }

    /** Lo cambiado y lo borrado sin preparar, como lo lista git. */
    unstagedLines() {
      return [...this.work.map((f) => `\tmodified:   ${f}`), ...this.deleted.map((f) => `\tdeleted:    ${f}`)];
    }

    /** Los archivos con cambios sin commit, preparados o no (los sin seguir no cuentan). */
    dirty() {
      return [...new Set([...this.staged.map((s) => s.file), ...this.work, ...this.deleted])];
    }

    /** Las tres áreas de git a la vista, en orden alfabético: `work` (el árbol de trabajo: M cambiado, D borrado a
        mano, U sin seguir), `index` (lo preparado: M, A nuevo, D borrado, R renombrado, con `from`, y C en conflicto) y `head` (los
        archivos del commit de HEAD: los que la historia creó o cambió y los que un cambio sin commit da por
        existentes, porque sin contenido real solo se conoce lo que se nombró). Sin DOM: la dibuja la práctica. */
    areas() {
      const by = (a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0);
      const work = [...this.work.map((file) => ({ file, state: 'M' })), ...this.deleted.map((file) => ({ file, state: 'D' })), ...this.loose().map((file) => ({ file, state: 'U' }))].sort(by);
      const index = this.staged.map((s) => (s.gone ? { file: s.file, state: 'D' } : s.from ? { file: s.file, state: 'R', from: s.from } : { file: s.file, state: s.isNew ? 'A' : 'M' })).sort(by);
      // un archivo en conflicto va en el índice como C («both modified»): add lo pasa a M
      index.push(...this.conflicts.map((file) => ({ file, state: 'C' })));
      index.sort(by);
      const head = new Set(this.inHistory());
      for (const f of [...this.work, ...this.deleted, ...this.conflicts]) head.add(f);
      for (const s of this.staged) if (!s.isNew) head.add(s.from ?? s.file);
      return { work, index, head: [...head].sort() };
    }

    /** `status -s`: dos letras por archivo (lo preparado y lo que falta preparar), por nombre, y al final lo que no se sigue
        (??). Con `branch`, antes la rama, la que sigue y cuánto se separaron; con `paths`, solo lo de esas rutas. */
    shortStatus(branch, paths = [], withIgnored = false) {
      const here = (f) => !paths.length || paths.some((p) => p === '.' || f === p || f.startsWith(p.replace(/\/?$/, '/')));
      const { index, work } = this.areas();
      const rows = new Map();
      for (const x of index) rows.set(x.file, { name: x.from ? `${x.from} -> ${x.file}` : x.file, xy: x.state === 'C' ? 'UU' : `${x.state} ` });
      for (const x of work) {
        if (x.state === 'U') continue;
        const row = rows.get(x.file) || { name: x.file, xy: '  ' };
        rows.set(x.file, { ...row, xy: row.xy === 'UU' ? 'UU' : row.xy[0] + x.state });
      }
      const loose = [...new Set(this.loose().map((f) => this.untrackedDir(f) || f))].sort();
      const lines = [...[...rows].filter(([f]) => here(f)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, r]) => `${r.xy} ${r.name}`), ...loose.filter(here).map((f) => `?? ${f}`), ...(withIgnored ? this.ignoredNames().filter(here).map((f) => `!! ${f}`) : [])];
      if (!branch) return lines;
      const b = this.head.branch;
      const up = b && this.remote && this.upstream.get(b);
      let where = !b ? 'HEAD (no branch)' : this.headSha ? b : `No commits yet on ${b}`;
      if (up) {
        const theirs = this.tracking.get(up);
        const ahead = theirs && this.headSha ? this.aheadOf(this.headSha, theirs) : 0;
        const behind = theirs && this.headSha ? this.aheadOf(theirs, this.headSha) : 0;
        const apart = !theirs ? ['gone'] : [ahead && `ahead ${ahead}`, behind && `behind ${behind}`].filter(Boolean);
        where += `...${this.remote.name}/${up}${apart.length ? ` [${apart.join(', ')}]` : ''}`;
      }
      return [`## ${where}`, ...lines];
    }

    /** Falla como git si una fusión dejó archivos en conflicto sin resolver (checkout, rebase, stash…). */
    needResolved() {
      if (this.conflicts.length) fail(`${this.conflicts.map((f) => `${f}: needs merge`).join('\n')}\nerror: you need to resolve your current index first`);
    }

    /** Cambiar de rama con una fusión abierta, resuelta o no. La segunda línea no es la de git, que nombra una opción que
        aquí no está (`merge --quit`). */
    notMerging() {
      if (this.merging) fail("fatal: cannot switch branch while merging\nConclude it with 'commit', cancel it with 'merge --abort', or use 'worktree add'.");
    }

    /** Lo que dice git al negarse a fusionar, traer, copiar o guardar con archivos en conflicto. */
    needMerged(what, fatal = 'Exiting because of an unresolved conflict.') {
      if (this.conflicts.length) fail(`error: ${what} is not possible because you have unmerged files.\nhint: Fix them up in the work tree, and then use 'git add/rm <file>'\nhint: as appropriate to mark resolution and make a commit.\nfatal: ${fatal}`);
    }

    /** Falla como git si hay cambios sin commit: en esta simulación, ir a otro commit siempre pisa los archivos cambiados. */
    needClean(verb) {
      this.needResolved();
      if (this.merging) fail(`fatal: You have not concluded your merge (MERGE_HEAD exists).\nPlease, commit your changes before you ${verb}.`);
      if (this.picking) fail(`error: You have not concluded your ${this.picking.revert ? 'revert' : 'cherry-pick'} (${this.picking.revert ? 'REVERT_HEAD' : 'CHERRY_PICK_HEAD'} exists).\nPlease, commit your changes or use '${this.picking.revert ? 'revert' : 'cherry-pick'} --abort' before you ${verb === 'checkout' ? 'switch branches' : verb}.`);
      if (!this.dirty().length) return;
      fail(`error: Your local changes to the following files would be overwritten by ${verb}:\n${this.dirty().map((f) => `\t${f}`).join('\n')}\nPlease commit your changes or stash them before you ${verb === 'checkout' ? 'switch branches' : verb}.\nAborting`);
    }

    /* ---------- los árboles de trabajo ---------- */

    /** Lo propio de un árbol: del que se está usando, los campos de este repo. */
    ownOf(tree) {
      return tree.state ?? this;
    }

    /** La ruta del otro árbol de trabajo que ocupa esa rama (la tiene fuera, o con un rebase o un bisect a medias), o null. */
    usedElsewhere(name) {
      const uses = (own) => own.head.branch === name || own.rebasing?.branch === name || own.bisecting?.from.branch === name;
      return this.trees.find((w) => w.path !== this.here && uses(w.state))?.path ?? null;
    }

    /** Como git: una rama no puede estar fuera en dos árboles a la vez. */
    needFree(name) {
      const path = this.usedElsewhere(name);
      if (path) fail(`fatal: '${name}' is already used by worktree at '${path}'`);
    }

    /** El nombre de la carpeta del árbol en que se está, o vacío en el principal: la línea de comandos lo muestra. */
    get treeName() {
      return this.here === this.trees[0].path ? '' : baseName(this.here);
    }

    /** Una rama que nace de una de seguimiento (origin/main) queda siguiéndola, y git lo dice. */
    follow(name, start) {
      const up = start == null || this.branches.has(start) ? null : this.trackingName(start);
      if (up == null) return [];
      this.upstream.set(name, up);
      return [`branch '${name}' set up to track '${this.remote.name}/${up}'.`];
    }

    /** Olvida esos árboles; sus ramas se quedan. */
    forget(gone) {
      this.treesUsed += gone.filter((w) => w.state.reflog.length > 1).length;
      this.trees = this.trees.filter((w) => !gone.includes(w));
    }

    /** Pasa a otro árbol: guarda lo propio del que se deja y repone lo del otro. */
    enter(tree) {
      const from = this.trees.find((w) => w.path === this.here);
      if (tree === from) return;
      this.back = from.path;
      from.state = Object.fromEntries(TREE_KEYS.map((k) => [k, this[k]]));
      Object.assign(this, tree.state);
      tree.state = null;
      this.here = tree.path;
    }

    /* ---------- los comandos ---------- */

    /** Lo que mira run() para saber si un comando cambió el repo. */
    snapshot() {
      return JSON.stringify([this.bisecting, [...this.branches], [...this.tags], [...this.tracking], this.remote && [...this.remote.branches], this.head, this.commits.size, this.merging, this.squash, this.conflicts, this.aborts, this.picking, this.pickAborts, this.revertAborts, this.rebasing, this.rebaseAborts, this.trees, this.here]);
    }

    /** La foto de todo lo que un comando puede cambiar, para que undo la reponga. Los commits no se clonan uno por uno:
        un comando nunca toca uno que ya estaba (amend, rebase y cherry-pick hacen otro), así que basta con la lista. */
    photo() {
      const state = {};
      for (const [k, v] of Object.entries(this)) if (k !== 'undos' && k !== 'commits') state[k] = clone(v);
      state.commits = new Map(this.commits);
      return state;
    }

    /** La huella de la foto, para saber si un comando cambió algo (log, status y show no dejan nada que deshacer). */
    static print(state) {
      const keys = Object.keys(state).filter((k) => k !== 'undos').sort(); // la foto y el repo no tienen las claves en el mismo orden
      return JSON.stringify(keys.map((k) => [k, state[k]]), (k, v) => (v instanceof Map && v === state.commits ? v.size : v instanceof Map || v instanceof Set ? [...v] : v));
    }

    /** undo: el repo vuelve a como estaba antes del último comando que lo cambió (hasta UNDO_MAX hacia atrás). No es un
        comando de git: es el «deshacer» de la práctica, y lo que hizo la preparación del ejercicio no se deshace. */
    undo(args) {
      if (args.length) fail('usage: undo (it takes no arguments)');
      const last = this.undos.pop();
      if (!last) fail('nothing to undo');
      Object.assign(this, last.state);
      return [`Undid: ${last.line}`];
    }

    /** Guarda la foto de antes si el comando cambió algo, con la línea que se corrió (`typed`). */
    keep(photo, line) {
      if (Repo.print(photo) === Repo.print(this)) return;
      this.undos.push({ line: typed(line), state: photo });
      if (this.undos.length > UNDO_MAX) this.undos.shift();
    }

    /** Corre una línea («git commit -m "x"» o «commit -m x»). Devuelve { ok, lines } y changed si cambió el repo,
        también cuando el comando falla después de cambiar algo (el fetch de un pull que se niega). */
    run(line) {
      const words = tokenize(line.trim());
      const viaGit = words[0] === 'git';
      if (viaGit) words.shift();
      if (!words.length) return { ok: true, lines: [], changed: false };
      const [cmd, ...args] = words;
      if (cmd === 'undo') {
        try {
          return { ok: true, lines: this.undo(args), changed: true, undone: true };
        } catch (e) {
          if (!(e instanceof GitError)) throw e;
          return { ok: false, lines: e.message.split('\n'), changed: false };
        }
      }
      const headBefore = this.head.branch ?? null;
      const shaBefore = this.headSha;
      this.renamed = null;
      this.rules = this.ignoreLines().slice(); // sin cambios en .gitignore, lo escrito es lo del commit: lo de otra rama no se queda
      // la primera línea del reflog es de dónde partió HEAD
      if (!this.reflog.length && shaBefore) this.reflog.push({ sha: shaBefore, msg: `commit: ${this.subject(shaBefore)}` });
      const photo = this.photo(); // después de esa primera línea: un comando que solo lee no deja nada que deshacer
      const before = this.snapshot();
      try {
        // rm y mv sin «git» delante son los de la terminal: borran o mueven el archivo sin preparar nada
        const own = (list) => (Object.hasOwn(list, cmd) ? list[cmd] : null); // «constructor» no es un comando
        const handler = (!viaGit && own(SHELL)) || own(this.commands);
        if (cmd === '-C') fail('fatal: this practice does not have git -C: go to that folder with cd first');
        if (!handler) fail(`git: '${cmd}' is not a git command. Try 'help'.`);
        const reading = cmd === 'stash' && (args[0] === 'list' || args[0] === 'show'); // solo leen: git los deja pasar
        if (this.rebasing && REBASE_BLOCKED.has(cmd) && !reading && !(cmd === 'rebase' && ['--abort', '--continue', '--skip'].some((f) => args.includes(f)))) {
          fail(`fatal: It seems that there is already a rebase-merge directory (a rebase is in progress).\nUse 'rebase --continue' to finish it, 'rebase --skip' to leave this commit out or 'rebase --abort' to cancel it before you ${cmd}.`);
        }
        const lines = handler.call(this, readOptions(cmd, cmd === 'touch' || (!viaGit && !!SHELL[cmd]), args)) || [];
        // como git, el mensaje de un merge --squash se olvida al hacer el commit, al cambiar de rama y al tirar los cambios (y al apartarlos todos: ver stash)
        const moved = cmd !== 'cd'; // cd cambia de árbol: el HEAD de cada uno se queda donde estaba
        if ((moved && this.headSha !== shaBefore) || ['reset', 'switch', 'checkout'].includes(cmd)) this.squash = null;
        if (cmd !== 'reflog' && moved && this.headSha && (this.headSha !== shaBefore || (this.head.branch ?? null) !== headBefore)) {
          this.reflog.push({ sha: this.headSha, msg: this.reflogMessage(cmd, args, headBefore ?? this.short(shaBefore ?? '')) });
          if (this.reflog.length > 100) this.reflog.shift();
        }
        const after = this.snapshot();
        this.keep(photo, line);
        return { ok: true, lines, changed: before !== after };
      } catch (e) {
        if (!(e instanceof GitError)) throw e;
        // un comando que se niega a medias (pull trae con fetch y después se niega) deja lo hecho, como git: el grafo lo dibuja
        this.keep(photo, line);
        return { ok: false, lines: e.message.split('\n'), changed: before !== this.snapshot() };
      }
    }
  }

  /** Los archivos de stash show y show: --name-status (A nuevo, M cambiado, D borrado), --name-only o, sin contenido
      que contar, la forma de --stat con lo que le pasó a cada uno y cuántos son. */
  function fileLines(rows, opts) {
    if (opts.status) return rows.map(([k, f]) => `${k}\t${f}`);
    if (opts.names) return rows.map(([, f]) => f);
    if (!rows.length) return [];
    const width = Math.max(...rows.map(([, f]) => f.length));
    const note = { A: 'new', M: 'changed', D: 'deleted' };
    return [...rows.map(([k, f]) => ` ${f.padEnd(width)} | ${note[k]}`), ` ${rows.length} file${rows.length > 1 ? 's' : ''} changed`];
  }

  /** Una línea como la mostraría una terminal de verdad: «git» delante aunque no se escriba, salvo en lo que no es de git
      (npm, touch, undo) y en rm y mv, que sin él son otros. */
  function typed(line) {
    const text = line.trim();
    const [first] = text.split(/\s/);
    return first === 'git' || first === 'touch' || first === 'undo' || Object.hasOwn(SHELL, first) ? text : `git ${text}`;
  }

  /* ---------- log --graph ---------- */

  /** El dibujo de `git log --graph` (el `graph.c` de git, sin colores): se le pasa cada commit en orden y va dando las líneas.
      `columns` son los commits que esperan salir, uno por columna; `mapping`, a qué columna va cada raya de la línea de abajo,
      dos lugares por columna. Una fusión abre columnas y las rayas vuelven a su sitio de a un paso por línea. */
  class GraphText {
    constructor() {
      this.next = []; // las columnas de debajo del commit
      this.state = 'padding';
      this.before = 'padding';
      this.at = 0; // en qué columna está el commit
      this.edges = 0;
      this.mapping = [];
      this.old = [];
    }

    go(state) {
      this.before = this.state;
      this.state = state;
    }

    settled() {
      return this.mapping.every((to, i) => to < 0 || to === i >> 1);
    }

    /** Un padre del commit (`from`: su columna) o una columna que sigue: qué columna le toca debajo. */
    insert(commit, from) {
      let i = this.next.indexOf(commit);
      if (i < 0) i = this.next.push(commit) - 1;
      let at = this.width;
      if (this.parents.length > 1 && from >= 0 && this.layout < 0) {
        const dist = from - i;
        const shift = dist > 1 ? 2 * dist - 3 : 1;
        this.layout = dist > 0 ? 0 : 1;
        this.edges = this.parents.length + this.layout - 2;
        at = this.width + (this.layout - 1) * shift;
        this.width += 2 * this.layout;
      } else if (this.edges > 0 && i === this.mapping[this.width - 2]) {
        at = this.width - 2;
        this.edges = -1; // las dos rayas se juntan enseguida
      } else this.width += 2;
      this.mapping[at] = i;
    }

    /** Pasa al commit que sigue. */
    commit(sha, parents) {
      this.sha = sha;
      this.parents = parents;
      this.atBefore = this.at;
      this.edgesBefore = this.edges;
      this.edges = 0;
      this.layout = -1;
      this.width = 0;
      this.rows = 0;
      this.columns = this.next;
      this.above = this.next; // sin la que abre este commit, si no lo esperaba ninguna
      this.next = [];
      this.mapping = new Array(2 * (this.columns.length + parents.length + 1)).fill(-1);
      if (!this.columns.includes(sha)) this.columns = [...this.columns, sha];
      this.columns.forEach((c, i) => {
        if (c !== sha) return this.insert(c, -1);
        this.at = i;
        for (const p of parents) this.insert(p, i);
        if (!parents.length) this.width += 2;
        return null;
      });
      while (this.mapping.length > 1 && this.mapping[this.mapping.length - 1] < 0) this.mapping.pop();
      this.state = this.crowded() ? 'expand' : 'commit'; // sin tocar `before`: todavía no se dibujó nada
    }

    /** Una fusión de tres o más padres con columnas a su derecha: hay que hacerle sitio antes. */
    crowded() {
      return this.parents.length > 2 && this.at < this.columns.length - 1 && this.rows < 2 * (this.parents.length + this.layout - 3);
    }

    done() {
      return this.state === 'padding';
    }

    /** La línea que sigue, sin rellenar. */
    line() {
      return { padding: this.padding, expand: this.expand, commit: this.star, merge: this.merge, collapse: this.collapse }[this.state].call(this);
    }

    padding() {
      return this.next.map(() => '| ').join('');
    }

    /** La línea vacía entre dos commits, ya con el que sigue puesto: si le está haciendo sitio, gasta una de esas líneas. */
    blank() {
      if (this.state !== 'commit') return this.line();
      this.before = 'padding';
      const wide = this.parents.length > 2 ? 2 * (this.parents.length - 2) : 1;
      return this.above.map((c) => `|${' '.repeat(c === this.sha ? wide : 1)}`).join('');
    }

    expand() {
      let seen = false;
      let out = '';
      this.columns.forEach((c, i) => {
        if (c === this.sha) {
          seen = true;
          out += `|${' '.repeat(this.rows)}`;
        } else if (seen && (this.rows > 0 || (this.before === 'merge' && this.atBefore < i))) out += '\\';
        else out += '|';
        out += ' ';
      });
      this.rows++;
      if (!this.crowded()) this.go('commit');
      return out;
    }

    star() {
      let seen = false;
      let out = '';
      this.columns.forEach((c, i) => {
        if (c === this.sha) {
          seen = true;
          out += '*';
          const dashes = this.parents.length + this.layout - 3;
          if (this.parents.length > 2) for (let k = 0; k < dashes; k++) out += k === dashes - 1 ? '-.' : '--';
        } else if (seen && this.edges > 1) out += '\\';
        else if (seen && this.edges === 1) out += this.before === 'merge' && this.edgesBefore > 0 && this.atBefore < i ? '\\' : '|';
        else if (this.before === 'collapse' && this.old[2 * i + 1] === i && this.mapping[2 * i] < i) out += '/';
        else out += '|';
        out += ' ';
      });
      this.go(this.parents.length > 1 ? 'merge' : this.settled() ? 'padding' : 'collapse');
      return out;
    }

    merge() {
      let seen = false;
      let parent = false;
      let out = '';
      this.columns.forEach((c, i) => {
        if (c === this.sha) {
          seen = true;
          let k = this.layout;
          this.parents.forEach((_, j) => {
            out += '/|\\'[k];
            if (k < 2) k++;
            else if (this.edges > 0 || j < this.parents.length - 1) out += ' ';
          });
          if (this.edges === 0) out += ' ';
        } else if (seen) out += this.edges > 0 ? '\\ ' : '| ';
        else {
          out += '|';
          if (this.layout !== 0 || i !== this.at - 1) out += parent ? '_' : ' ';
        }
        if (c === this.parents[0]) parent = true;
      });
      this.go(this.settled() ? 'padding' : 'collapse');
      return out;
    }

    collapse() {
      const from = this.mapping;
      const to = new Array(from.length).fill(-1);
      let edge = -1; // la raya que corre en horizontal, una por línea
      let edgeTo = -1;
      const run = (i, target, end) => {
        if (edge >= 0) return;
        edge = i;
        edgeTo = target;
        for (let j = target * 2 + 3; j < end - 2; j += 2) to[j] = target;
      };
      from.forEach((target, i) => {
        if (target < 0) return;
        if (target * 2 === i) to[i] = target;
        else if (to[i - 1] < 0) {
          to[i - 1] = target;
          run(i, target, i);
        } else if (to[i - 1] !== target) {
          to[i - 2] = target;
          run(i - 1, target, i);
        }
      });
      this.old = to.slice();
      this.mapping = to;
      if (to[to.length - 1] < 0) to.pop();
      let flat = false;
      let out = '';
      for (let i = 0; i < to.length; i++) {
        const target = to[i];
        if (target < 0) out += ' ';
        else if (target * 2 === i) out += '|';
        else if (target === edgeTo && i !== edge - 1) {
          if (i !== target * 2 + 3) to[i] = -1; // solo el primer tramo sigue en la línea de abajo
          flat = true;
          out += '_';
        } else {
          if (flat && i < edge) to[i] = -1;
          out += '/';
        }
      }
      if (this.settled()) this.go('padding');
      return out;
    }
  }

  /** Las líneas de `log --graph`: `textOf` da las de cada commit; `gap`, si va una vacía entre uno y otro. */
  function graphLog(commits, textOf, gap) {
    const g = new GraphText();
    const out = [];
    const put = (text = '', line = g.line()) => out.push(`${line.padEnd(g.width)}${text}`.trimEnd());
    commits.forEach(({ sha, parents }, i) => {
      g.commit(sha, parents);
      if (i && gap) put('', g.blank());
      while (g.state !== 'commit') put();
      for (const text of textOf(sha)) put(text);
      while (!g.done()) put();
    });
    return out;
  }

  /** Lo que se niega con un rebase a medias (git exige terminarlo o cancelarlo antes). */
  const REBASE_BLOCKED = new Set(['checkout', 'switch', 'merge', 'rebase', 'reset', 'cherry-pick', 'revert', 'stash']);

  /** Separa banderas y argumentos: `flags` son las que llevan valor (-m). */
  function parse(args, withValue = []) {
    const flags = {};
    const rest = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '--') return { flags, rest: [...rest, ...args.slice(i + 1)] }; // lo que sigue ya no son opciones
      if (a.length > 1 && a[0] === '-' && !/^-\d/.test(a)) {
        if (withValue.includes(a)) flags[a] = args[++i];
        else flags[a] = true;
      } else rest.push(a);
    }
    return { flags, rest };
  }

  /** Las opciones que la práctica conoce de los comandos que las leen con parse(), y su `usage:`. Las que terminan en `=`
      llevan valor. Un comando que no está aquí lee y rechaza las suyas (add, clean, diff, show, tag, push, fetch, pull…).
      `rm` y `mv` van dos veces: con git delante son los de git; sin él, los de la terminal. */
  const OPTIONS = {
    commit: ['-a --all -m= --message= --amend --fixup= --no-edit --allow-empty -q --quiet', 'commit [-a] [--amend] [--fixup <commit>] [-m "msg"]'],
    status: ['-s --short -b --branch --porcelain --ignored', 'status [-s [-b]] [--ignored]'],
    log: ['--oneline --all --graph --decorate -n= --max-count=', 'log [--oneline] [--graph] [--all] [-<n>] [<commit>...] [<from>..<to>] [^<commit>]'],
    branch: ['-d -D --delete -m -M --move -c -C --copy -f --force -r --remotes -a --all -l --list -q --quiet', 'branch [-r | -a] [--list | --merged [<commit>] | --no-merged [<commit>]] [<pattern>...]\n   or: branch <name> [<commit>] | (-d | -D) <name>... | (-m | -M | -c | -C) [<old>] <new>'],
    checkout: ['-b= -d --detach -q --quiet', 'checkout [-b <new-branch> | --detach] [<branch> | <commit>]'],
    switch: ['-c= --create= -d --detach -q --quiet', 'switch [-c <new-branch> | --detach] [<branch> | <commit>]'],
    merge: ['--no-ff --ff --ff-only --squash --no-commit --no-edit -m= --message= --abort -q --quiet', 'merge [--no-ff | --ff-only] [--squash] [--no-commit] [-m "msg"] <branch> | merge --abort'],
    rebase: ['-i --interactive --autosquash --onto= --abort --continue --skip -q --quiet', 'rebase [-i] [--autosquash] [--onto <newbase>] <branch> [<branch to move>] | rebase (--continue | --skip | --abort)'],
    'cherry-pick': ['-n --no-commit --abort --continue', 'cherry-pick [-n] <commit>... | cherry-pick (--continue | --abort)'],
    revert: ['-n --no-commit --no-edit --abort --continue', 'revert [-n] <commit>... | revert (--continue | --abort)'],
    reset: ['--soft --mixed --hard -q --quiet', 'reset [--soft | --mixed | --hard] [<commit>]'],
    restore: ['-S --staged -s= --source= -q --quiet', 'restore [--staged] [--source=<commit>] <file|.>...'],
    stash: ['-u --include-untracked -m= --message= -q --quiet', 'stash [push [-u] [-m "msg"] [--] [<path>...] | list | show | pop | apply | drop] [<stash>]'],
    'git rm': ['--cached -f --force -r -q --quiet', 'git rm [-f] [--cached] [-r] <file|.>...'],
    'git mv': ['-f --force', 'git mv [-f] <source> <destination>'],
    rm: ['-f --force -r -R --recursive'],
    mv: ['-f --force'],
    touch: ['-n --new'],
    worktree: ['-f --force -b= -d --detach -n --dry-run -v --verbose -q --quiet', 'worktree add [-f] [--detach | -b <new-branch>] <path> [<commit>] | worktree list | worktree remove [-f] <worktree> | worktree prune [-n] [-v]'],
    cd: [''],
    'check-ignore': ['-v --verbose -q --quiet', 'check-ignore [-v] <path>...'],
    describe: ['--tags --always --long --exact-match --dirty --abbrev=', 'describe [--tags] [--always] [--long] [--exact-match] [--abbrev=<n>] [<commit>...] | describe --dirty'],
  };
  for (const [name, [list, usage]] of Object.entries(OPTIONS)) {
    const words = list.split(' ').filter(Boolean);
    OPTIONS[name] = { usage, known: new Map(words.map((w) => [w.replace(/=$/, ''), w.endsWith('=')])) };
  }

  /** Lee las opciones de una línea como git: niega la que la práctica no conoce antes de tocar nada (`commit --dry-run`
      no puede hacer el commit), separa las cortas juntas (`-am "x"`) y el valor pegado (`-mx`, `--message=x`). Devuelve
      los argumentos con cada opción suelta y su valor detrás. Tras `--`, todo es argumento; `-1` tampoco es una opción. */
  function readOptions(name, shell, args) {
    const key = !shell && (name === 'rm' || name === 'mv') ? `git ${name}` : name;
    const spec = Object.hasOwn(OPTIONS, key) && OPTIONS[key];
    if (!spec || (name === 'stash' && args[0] === 'show')) return args; // stash show lee las suyas
    const unknown = (kind, opt) => {
      if (shell) fail(kind === 'switch' ? `${name}: invalid option -- '${opt}'` : `${name}: unrecognized option '--${opt}'`);
      fail(`error: unknown ${kind} \`${opt}'\nusage: ${spec.usage}`);
    };
    const out = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '--') return [...out, ...args.slice(i)];
      if (a.length < 2 || a[0] !== '-' || /^-\d/.test(a)) {
        out.push(a);
        continue;
      }
      const need = (opt) => {
        if (i + 1 >= args.length) fail(`error: ${opt[1] === '-' ? 'option' : 'switch'} \`${opt.replace(/^-+/, '')}' requires a value`);
        out.push(opt, args[++i]);
      };
      if (a.startsWith('--')) {
        const cut = a.indexOf('=');
        const opt = cut < 0 ? a : a.slice(0, cut);
        if (name === 'branch' && /^--(no-)?merged$/.test(opt)) out.push(a); // su commit es opcional: lo lee branch
        else if (name === 'log' && opt === '--decorate') out.push(opt); // --decorate=short: el log de la práctica siempre decora
        else if (!spec.known.has(opt)) unknown('option', opt.slice(2));
        else if (cut >= 0 && !spec.known.get(opt)) fail(`error: option \`${opt.slice(2)}' takes no value`);
        else if (cut >= 0) out.push(opt, a.slice(cut + 1));
        else if (opt === '--abbrev') out.push(opt, '7'); // su valor es opcional y solo va pegado con «=»
        else if (spec.known.get(opt)) need(opt);
        else out.push(opt);
        continue;
      }
      for (let k = 1; k < a.length; k++) {
        const opt = `-${a[k]}`;
        if (!spec.known.has(opt)) unknown('switch', a[k]);
        if (!spec.known.get(opt)) {
          out.push(opt);
          continue;
        }
        if (k + 1 < a.length) out.push(opt, a.slice(k + 1));
        else need(opt);
        break;
      }
    }
    return out;
  }

  const validName = (n) => /^[\w][\w./-]*$/.test(n) && n !== 'HEAD' && !n.endsWith('/') && !n.includes('..') && !n.endsWith('.lock');

  Repo.prototype.commands = {
    help() {
      return [
        'commit -m "msg"             save what is prepared (add) on the current branch; -a also takes every changed file',
        'commit --amend [-m "msg"]   redo the last commit (with what is prepared)',
        'commit --fixup <commit>     a commit that corrects an earlier one: rebase --autosquash melds it into it',
        'branch [name] [-d name]     list, create or delete branches',
        'branch -m [old] <new>       rename a branch (the current one without old; -M replaces an existing one)',
        'branch -c [old] <new>       copy a branch without moving HEAD (the current one without old; -C replaces an existing one)',
        'checkout [-b] <name|sha>    move to a branch or commit (also: switch [-c|--detach])',
        'restore <file|.>            throw away the uncommitted changes of a file (see touch)',
        'merge <branch>              bring another branch into this one (--no-ff always makes a merge commit, --ff-only, --no-commit, -m "msg"; --squash leaves its changes staged for one ordinary commit)',
        'merge --abort              cancel a merge that is waiting for its commit or stopped on a conflict',
        'rebase [-i] <branch>        replay this branch on top of another (-i stops after the first commit)',
        'rebase --onto <base> <from> [branch]  replay on <base> only what the branch has and <from> does not',
        'rebase -i --autosquash <branch>  meld each "fixup!" commit into the one it corrects',
        'rebase --abort|--continue  cancel a stopped rebase, or replay the rest of it',
        'rebase --skip              leave out the commit that conflicts and replay the rest',
        'reset [--soft|--mixed|--hard] <to>  move the branch back (HEAD~1, a sha, HEAD@{1}); --hard drops changes',
        'reflog                      where HEAD has been (HEAD@{n}): find a commit again after a reset --hard',
        'stash [-u] [list|pop|apply|drop] put uncommitted changes aside (-u also the untracked files) and bring them back',
        'stash push <path>...        put aside only those files (a folder or "*.css" too); the rest stays as it is',
        'stash show [--name-only|--name-status] [-u] [stash@{n}]  list the files a stash keeps, without bringing them back',
        'add <file|.>                prepare changes (and new files) for the next commit; after a merge conflict, mark the file resolved',
        'add -u [file|.]             prepare only changed files git already tracks (new files stay out)',
        'add -A [file|.]             prepare everything: changed files and new ones (like add .)',
        'add -f <file>               prepare a file even if .gitignore leaves it out',
        'restore --staged <file|.>   take a file back out of what is prepared',
        'git rm [--cached] [-f] <file>  delete a tracked file and prepare the deletion (--cached keeps it, untracked)',
        'git mv <old> <new>          rename a tracked file and prepare the rename',
        'rm <file> / mv <old> <new>  without git: delete or move the file by hand (add -A prepares it)',
        'clean [-n|-f] [-d] [path]   delete files git does not track (-n only lists them, -f deletes; -d also untracked folders, -e <pattern> keeps some)',
        'touch [--new] <file>        change a file (uncommitted work); --new makes an untracked one',
        'echo "*.log" >> .gitignore  not git: add a line to .gitignore (cat .gitignore shows it): git leaves out the untracked files it names',
        'check-ignore [-v] <path>    which of those paths .gitignore leaves out (-v: because of which line); status --ignored lists them all',
        'cherry-pick <commit>        copy one commit on top of the current branch (-n holds it until commit or --continue)',
        'cherry-pick --abort        cancel a cherry-pick that is waiting for its commit',
        'revert <commit>             undo a commit with a new one, keeping the history (-n holds it until commit or --continue)',
        'revert --abort             cancel a revert that is waiting for its commit',
        'tag [name] [-d name]        list, create or delete tags on a commit',
        'tag -a <name> -m "msg"      an annotated tag, with its message (tag -n lists the messages, -l "v1*" filters)',
        'describe [<commit>]         the version name of a commit (HEAD without one): v1.0-2-g1a2b3c4 is 2 commits after the tag v1.0, at 1a2b3c4 (--tags also counts the tags without a message, --always falls back to the sha)',
        'log [--oneline] [--graph]   the history that leads to HEAD; --graph draws its lines, --all adds every branch',
        'log -3 | log main..feature  only the last 3 commits, or what feature has and main does not',
        'bisect start [<bad> [<good>...]]  search for the commit that broke something: it goes halfway, you say if it works',
        'bisect good|bad|skip [<commit>]  mark a commit (HEAD without one) and go to the next one to test',
        'bisect log | reset          what has been marked, or finish and go back to where you started',
        'worktree add <path> [<branch>]  another working tree beside this one (../name), on its own branch (-b creates it): nothing here moves',
        'worktree list | remove <path> | prune  the working trees, delete one (its branch stays), or forget the ones whose folder is gone',
        'cd <path>                   not git: go to another working tree (cd ../name, and cd ../app to come back)',
        'npm test                    not git: run the project tests on the files of HEAD (to know if a commit is good or bad)',
        'undo                        not git: put the practice repo back as it was before the last command that changed it (also Ctrl+Z on an empty line)',
        'show [<commit>]             the sha, message and files of a commit (HEAD without one), moving nothing (--name-status, -s)',
        'diff [--staged] [-- <path>] the changed files not yet prepared (--staged: the prepared ones), moving nothing (--name-status)',
        'status [-s [-b]]            where HEAD is (and how far ahead or behind origin the branch is)',
        'push [-u] [-f] [origin [<branch>]]  send the current branch to the remote (-u remembers it as upstream)',
        'push origin --delete <branch>  delete a branch on the remote (and its origin/<branch>)',
        'fetch [origin] [--prune]    bring what the remote has into origin/<branch>, without touching your branches (--prune drops the ones deleted there)',
        'pull [--rebase|--no-rebase|--ff-only] [origin [<branch>]]  fetch, then bring the branch it follows into the current one',
        'branch -r | -a              list the remote-tracking branches (origin/<branch>), or every branch',
        'branch --merged [<commit>]  list the branches already in HEAD (or in that commit): safe to delete with -d; --no-merged lists the rest',
      ];
    },

    commit(args) {
      // -am "msg" es -a -m "msg", como en git
      const { flags } = parse(args.flatMap((a, i) => (a === '-am' && args[i - 1] !== '-m' && args[i - 1] !== '--message' ? ['-a', '-m'] : [a])), ['-m', '--message', '--fixup']);
      let msg = flags['-m'] ?? flags['--message'];
      if (flags['--fixup'] !== undefined) {
        // el mensaje dice a qué commit corrige: con eso lo encuentra rebase --autosquash; -m va debajo
        const fixed = this.resolve(flags['--fixup']) ?? fail(`fatal: could not lookup commit '${flags['--fixup']}'`);
        msg = `fixup! ${this.subject(fixed)}${typeof msg === 'string' && msg ? `\n\n${msg}` : ''}`;
      }
      const all = !!(flags['-a'] || flags['--all']);
      if (flags['--amend']) {
        if (!this.headSha) fail('fatal: You have nothing to amend.');
        if (this.merging) fail('fatal: You are in the middle of a merge -- cannot amend.');
        if (this.picking) fail(`fatal: You are in the middle of a ${this.picking.revert ? 'revert' : 'cherry-pick'} -- cannot amend.`);
        this.needMerged('Committing');
        if (msg === true) fail('error: switch `m\' requires a value');
        const old = this.commits.get(this.headSha);
        const text = msg || old.message;
        // como git: el commit viejo se reemplaza por uno nuevo con los mismos padres (el viejo queda en el reflog)
        const sha = this.make(text, old.parents);
        if (old.files) Object.assign(this.commits.get(sha), { files: old.files.slice(), blobs: Object.fromEntries(old.files.map((f) => [f, old.blobs?.[f] ?? old.sha])) });
        if (old.removed) Object.assign(this.commits.get(sha), { removed: old.removed.slice(), renames: old.renames });
        if (old.added) this.commits.get(sha).added = old.added.slice();
        if (old.rules) this.commits.get(sha).rules = old.rules.slice();
        this.moveHead(sha);
        this.take(sha, all);
        if (this.rebasing?.stopped) Object.assign(this.rebasing, { stopped: null, fixup: false, solved: true }); // lo que chocó quedó en el commit de antes
        return [`[${this.head.branch || 'detached HEAD'} ${this.short(sha)}] ${this.subject(sha)}`];
      }
      this.needMerged('Committing');
      if (this.merging) {
        // sin -m, el mensaje que git deja preparado para la fusión (MERGE_MSG)
        if (msg === true) fail('error: switch `m\' requires a value');
        if (msg === '') fail('Aborting commit due to empty commit message.');
        const { theirs } = this.merging;
        const text = msg || this.merging.msg || `Merge branch '${this.merging.name}'`;
        const merged = this.make(text, [this.headSha, theirs]);
        this.moveHead(merged);
        this.take(merged, all);
        if (this.merging.clash && !this.merging.clash.length) this.conflictMerges++;
        this.merging = null;
        return [`[${this.head.branch} ${this.short(merged)}] ${this.subject(merged)}`];
      }
      const text = msg ?? this.squash ?? (this.rebasing?.stopped ? this.commits.get(this.rebasing.stopped).message : undefined);
      if (!text || text === true) fail('Aborting commit due to empty commit message.\n(use: commit -m "message")');
      // los commits de esta práctica pueden ir vacíos («una foto» de la rama); pero con cambios sin preparar
      // y nada preparado, git no hace el commit: hay que elegir qué entra con add, o llevarse todo con -a
      if (!this.picking && !all && !this.staged.length && (this.work.length || this.deleted.length)) {
        fail(`no changes added to commit (use "git add" and/or "git commit -a")\n${this.commands.status.call(this)[0]}\nChanges not staged for commit:\n${this.unstagedLines().join('\n')}`);
      }
      if (this.rebasing?.stopped && !this.rebasing.fixup) return [this.settle(text, all)]; // el commit que chocó, hecho a mano: --continue sigue desde aquí
      if (this.picking) this.picking = null;
      const sha = this.make(text, this.headSha ? [this.headSha] : []);
      if (this.rebasing?.stopped) Object.assign(this.rebasing, { stopped: null, fixup: false, solved: true }); // un «fixup!» resuelto y guardado aparte
      this.moveHead(sha);
      this.take(sha, all);
      const where = this.head.branch || 'detached HEAD';
      const n = this.changedCount(sha);
      return [`[${where} ${this.short(sha)}] ${this.subject(sha)}`, ...(n ? [` ${n} file${n > 1 ? 's' : ''} changed`] : [])];
    },

    status(args = []) {
      const { flags, rest } = parse(args);
      if (flags['-s'] || flags['--short'] || flags['--porcelain']) return this.shortStatus(!!(flags['-b'] || flags['--branch']), rest, !!flags['--ignored']);
      const where = this.head.branch ? [`On branch ${this.head.branch}`, ...this.trackingLines()] : [`HEAD detached at ${this.short(this.head.sha)}`];
      if (this.bisecting) {
        const { from } = this.bisecting;
        where.push(`You are currently bisecting, started from ${from.branch ? `branch '${from.branch}'` : this.short(from.sha)}.`, '  (use "git bisect reset" to get back to the original branch)');
      }
      const kind = (s) => (s.gone ? `deleted:    ${s.file}` : s.from ? `renamed:    ${s.from} -> ${s.file}` : `${s.isNew ? 'new file' : 'modified'}:   ${s.file}`);
      if (this.merging) {
        const loose = this.work.length || this.deleted.length ? ['', 'Changes not staged for commit:', ...this.unstagedLines()] : [];
        const ready = this.staged.length ? ['', 'Changes to be committed:', ...this.staged.map((s) => `\t${kind(s)}`)] : [];
        if (!this.conflicts.length) return [...where, 'All conflicts fixed but you are still merging.', '  (use "git commit" to conclude merge)', '  (use "git merge --abort" to cancel it)', ...ready, ...loose];
        return [...where, 'You have unmerged paths.', '  (fix conflicts and run "git commit")', '  (use "git merge --abort" to abort the merge)', ...ready, '', 'Unmerged paths:', '  (use "git add <file>..." to mark resolution)', ...this.conflicts.map((f) => `\tboth modified:   ${f}`), ...loose];
      }
      if (this.rebasing?.stopped) {
        const { onto, done, rest: left, branch } = this.rebasing;
        where.push(
          `interactive rebase in progress; onto ${this.short(onto)}`,
          `Last command${done > 1 ? 's' : ''} done (${done} command${done > 1 ? 's' : ''} done), ${left.length} remaining.`,
          `You are currently rebasing branch '${branch}' on '${this.short(onto)}'.`,
          ...(this.conflicts.length ? ['  (fix conflicts and then run "git rebase --continue")', '  (use "git rebase --skip" to skip this patch)', '  (use "git rebase --abort" to check out the original branch)'] : ['  (all conflicts fixed: run "git rebase --continue")'])
        );
      } else if (this.rebasing) return [...where, `interactive rebase in progress; onto ${this.short(this.rebasing.onto)}`, `Last command done (1 command done), ${this.rebasing.rest.length} remaining.`, '  (use "git rebase --continue" to replay the rest)', '  (use "git rebase --abort" to check out the original branch)'];
      if (this.picking) {
        const verb = this.picking.revert ? 'revert' : 'cherry-pick';
        return [...where, `You are currently ${this.picking.revert ? 'reverting' : 'cherry-picking'} commit ${this.short(this.picking.sha)}.`, `  (use "git ${verb} --continue" to commit it)`, `  (use "git ${verb} --abort" to cancel the ${verb} operation)`];
      }
      const loose = [...new Set(this.loose().map((f) => this.untrackedDir(f) || f))];
      const skipped = flags['--ignored'] ? this.ignoredNames() : [];
      if (!this.dirty().length && !loose.length && !skipped.length && !this.conflicts.length) return [...where, 'nothing to commit, working tree clean'];
      const out = [...where];
      if (this.staged.length) out.push('Changes to be committed:', '  (use "git restore --staged <file>..." to unstage)', ...this.staged.map((s) => `\t${kind(s)}`));
      // un merge --squash con choques no deja una fusión abierta: solo los archivos por resolver
      if (this.conflicts.length) out.push('Unmerged paths:', '  (use "git restore --staged <file>..." to unstage)', '  (use "git add <file>..." to mark resolution)', ...this.conflicts.map((f) => `\tboth modified:   ${f}`));
      if (this.work.length || this.deleted.length) out.push('Changes not staged for commit:', ...this.unstagedLines());
      if (loose.length) out.push('Untracked files:', ...loose.map((f) => `\t${f}`));
      if (skipped.length) out.push('Ignored files:', '  (use "git add -f <file>..." to include in what will be committed)', ...skipped.map((f) => `\t${f}`));
      return out;
    },

    touch(args) {
      const { flags, rest } = parse(args);
      const fresh = !!(flags['--new'] || flags['-n']);
      if (!rest.length) fail('usage: touch [--new] <file>');
      for (const f of rest) {
        if (!/^\.?\w[\w./-]{0,60}$/.test(f) || f.includes('..')) fail(`touch: invalid file name '${f}'`);
        if (fresh) {
          if (!this.untracked.includes(f) && !this.staged.some((s) => s.file === f)) this.untracked.push(f);
        } else if (this.deleted.includes(f)) {
          // volver a crear un archivo borrado a mano: queda cambiado
          this.deleted = this.deleted.filter((d) => d !== f);
          if (!this.work.includes(f)) this.work.push(f);
        } else if (!this.tracked(f) && !this.untracked.includes(f)) this.untracked.push(f);
        else if (!this.work.includes(f) && !this.untracked.includes(f)) this.work.push(f);
      }
      return [];
    },

    stash(args) {
      const cut = args.indexOf('--');
      const { flags, rest } = parse(cut < 0 ? args : args.slice(0, cut), ['-m', '--message']);
      const tail = cut < 0 ? [] : args.slice(cut + 1); // tras `--`: rutas de push, el resto del mensaje de save o el stash
      const [sub = 'push', ref = tail[0]] = rest;
      const msg = (sub === 'save' && [...rest.slice(1), ...args.slice(cut < 0 ? args.length : cut)].join(' ')) || (flags['-m'] ?? flags['--message']);
      const withNew = !!(flags['-u'] || flags['--include-untracked']);
      const pick = () => {
        if (!this.stashes.length) fail('error: No stash entries found.');
        const m = /^(?:stash@\{(\d+)\}|(\d+))$/.exec(ref ?? '0');
        const i = m ? Number(m[1] ?? m[2]) : -1;
        if (i < 0 || i >= this.stashes.length) fail(`error: ${ref} is not a valid reference`);
        return i;
      };
      const merges = () => this.conflicts.map((f) => `${f}: needs merge`); // y nada más: stash no se explica
      if (sub === 'push' || sub === 'save') {
        if (this.conflicts.length) fail(merges().join('\n'));
        // stash push <ruta>… (o -- <ruta>…) aparta solo eso; sin rutas, todo
        const paths = sub === 'push' ? [...rest.slice(1), ...tail] : [];
        const mine = this.pathPicker(paths, withNew);
        const dirty = [...this.dirty(), ...this.staged.map((x) => x.file)].some(mine);
        if (!dirty && !(withNew && this.loose().some(mine))) return ['No local changes to save'];
        if (this.staged.some((x) => x.from && mine(x.from) !== mine(x.file))) fail('error: this practice does not stash half of a rename: use a folder that holds both names, or .');
        if (!this.headSha) fail('You do not have the initial commit yet');
        const branch = this.head.branch || '(no branch)';
        const line = typeof msg === 'string' && msg ? `On ${branch}: ${msg}` : `WIP on ${branch}: ${this.short(this.headSha)} ${this.subject(this.headSha)}`;
        // lo borrado (a mano o con git rm, y el nombre viejo de un renombre) se aparta aparte: vuelve borrado
        // un archivo nuevo preparado y borrado a mano no estaba en HEAD ni queda en el árbol: no se aparta como borrado
        const removed = [...new Set([...this.deleted.filter((f) => !this.staged.some((x) => x.isNew && x.file === f)), ...this.staged.filter((x) => x.gone || x.from).map((x) => x.from ?? x.file)])].filter(mine);
        const files = [...new Set([...this.staged.filter((x) => !x.gone).map((x) => x.file), ...this.work])].filter((f) => !this.deleted.includes(f) && mine(f));
        // lo nuevo preparado (y el nombre nuevo de un renombre) es un archivo que el commit del stash añade: stash show lo marca con A
        // como git, lo preparado fuera de esas rutas también va en el stash, y además se queda preparado
        const also = this.staged.filter((x) => !mine(x.file));
        const inIndex = also.filter((x) => !x.gone).map((x) => x.file);
        const outIndex = also.filter((x) => x.gone || x.from).map((x) => x.from ?? x.file);
        files.push(...inIndex.filter((f) => !files.includes(f)));
        removed.push(...outIndex.filter((f) => !removed.includes(f)));
        const added = files.filter((f) => this.staged.some((x) => x.file === f && (x.isNew || x.from)));
        this.stashes.unshift({ id: ++this.stashSeq, files, removed, added, untracked: withNew ? this.loose().filter(mine) : [], line, also: [...inIndex, ...outIndex], base: this.headSha, rules: this.ignoreLines().slice() });
        this.discardTree(mine);
        if (!paths.length) this.squash = null; // el stash entero vacía el índice: se olvida el mensaje de un merge --squash
        if (withNew) this.untracked = this.untracked.filter((f) => !this.stashes[0].untracked.includes(f));
        return [`Saved working directory and index state ${line}`];
      }
      if (sub === 'list') return this.stashes.map((s, i) => `stash@{${i}}: ${s.line}`);
      if (sub === 'show') {
        // en git, `stash -u show` es un push con la ruta show; aquí, que las opciones vayan detrás
        if (args[0] !== 'show') fail(`error: options go after show here: try 'stash show ${args.filter((a) => a !== 'show').join(' ')}'`);
        return this.stashShow(args.slice(1));
      }
      if (sub === 'drop') {
        const i = pick();
        const [gone] = this.stashes.splice(i, 1);
        return [`Dropped stash@{${i}} (${hash(gone.line)})`];
      }
      if (sub === 'pop' || sub === 'apply') {
        const i = pick();
        if (this.conflicts.length) fail([...merges(), ...(sub === 'pop' ? ['The stash entry is kept in case you need it again.'] : [])].join('\n'));
        // lo preparado que el stash llevó de paso y sigue preparado, o ya se guardó en un commit, no se toca
        const before = this.ancestors(this.stashes[i].base);
        const later = new Set([...this.ancestors(this.headSha)].filter((s) => !before.has(s)).flatMap((s) => [...(this.commits.get(s).files || []), ...(this.commits.get(s).removed || [])]));
        const same = new Set((this.stashes[i].also || []).filter((f) => later.has(f) || this.staged.some((x) => x.file === f || x.from === f)));
        const entry = { ...this.stashes[i], files: this.stashes[i].files.filter((f) => !same.has(f)), removed: (this.stashes[i].removed || []).filter((f) => !same.has(f)) };
        const clash = [...entry.files, ...(entry.removed || [])].filter((f) => this.dirty().includes(f));
        if (clash.length) fail(`error: Your local changes to the following files would be overwritten by merge:\n${clash.map((f) => `\t${f}`).join('\n')}\nPlease commit your changes or stash them before you merge.\nAborting`);
        const taken = entry.untracked.filter((f) => this.untracked.includes(f) || this.dirty().includes(f));
        if (taken.length) fail(`${taken.map((f) => `${f} already exists, no checkout`).join('\n')}\nerror: could not restore untracked files from stash`);
        // lo nuevo vuelve preparado, como en git; si HEAD ya lo tiene (se guardó en un commit después del stash), es un cambio más
        const known = this.inHistory();
        const added = new Set((entry.added || []).filter((f) => !known.has(f)));
        this.staged = [...this.staged, ...entry.files.filter((f) => added.has(f)).map((file) => ({ file, isNew: true }))];
        this.work = [...this.work, ...entry.files.filter((f) => !added.has(f))];
        this.deleted = [...this.deleted, ...(entry.removed || [])];
        this.untracked = [...this.untracked, ...entry.untracked];
        if (entry.files.includes(IGNORE) || entry.untracked.includes(IGNORE)) this.rules = entry.rules.slice();
        this.stashBack.add(entry.id);
        const out = this.commands.status.call(this);
        if (sub === 'pop') {
          this.stashes.splice(i, 1);
          out.push(`Dropped stash@{${i}} (${hash(entry.line)})`);
        }
        return out;
      }
      fail(`fatal: subcommand wasn't specified; 'push' can't be assumed due to unexpected token '${sub}'`); // stash <ruta>: en git también falta el push
    },

    log(args) {
      // -3 es -n 3; de varios, vale el último, y uno negativo con -n no pone tope
      const valued = (i) => ['-n', '--max-count'].includes(args[i - 1]);
      const { flags, rest } = parse(args.flatMap((a, i) => (valued(i) ? [a] : a === '--max-count' ? ['-n'] : /^-\d/.test(a) ? ['-n', a.slice(1)] : [a])), ['-n']);
      const n = flags['-n'] ?? '-1';
      if (!/^[+-]?\d+$/.test(n)) fail(`fatal: '${n}': not ${/^\d/.test(n) ? 'a non-negative' : 'an'} integer`);
      const max = Number(n) < 0 ? Infinity : Number(n);
      // log <ref>… desde esos commits (origin/main tras un fetch), sin lo que ya tiene cada ^<ref>; a..b es b ^a, y a...b, lo
      // que está en uno de los dos y no en el otro. --all, desde todas las ramas, las de seguimiento y las etiquetas
      const tips = [];
      const without = new Set();
      const hide = (sha) => this.ancestors(sha).forEach((s) => without.add(s));
      for (const ref of rest) {
        const find = (name) => this.resolve(name) ?? fail(`fatal: ambiguous argument '${ref}': unknown revision or path not in the working tree.`);
        const range = /^(.*?)(\.{2,3})(.*)$/.exec(ref);
        if (range && ref !== '..') {
          const [a, b] = [find(range[1] || 'HEAD'), find(range[3] || 'HEAD')];
          tips.push(b);
          if (range[2] === '..') hide(a);
          else {
            tips.push(a);
            const theirs = this.ancestors(b);
            for (const s of this.ancestors(a)) if (theirs.has(s)) without.add(s);
          }
        } else if (ref[0] === '^') hide(this.resolve(ref.slice(1)) ?? fail(`fatal: bad revision '${ref}'`));
        else tips.push(find(ref));
      }
      if (flags['--all']) tips.push(...[...this.branches.values(), ...(this.remote ? this.tracking.values() : []), ...this.tags.values()].filter(Boolean));
      if (!tips.length && !rest.length) {
        if (!this.headSha) fail('fatal: your current branch does not have any commits yet');
        tips.push(this.headSha);
      } else if (flags['--all'] && this.headSha) tips.push(this.headSha);
      const oneline = !!flags['--oneline'];
      const text = (s) => {
        const c = this.commits.get(s);
        if (oneline) return [`${this.short(s)}${this.decorations(s)} ${this.subject(s)}`];
        const merge = c.parents.length > 1 ? [`Merge: ${c.parents.map((p) => this.short(p)).join(' ')}`] : [];
        return [`commit ${s}${this.decorations(s)}`, ...merge, `Author: ${c.author.name}`, '', ...c.message.trimEnd().split('\n').map((l) => `    ${l}`)]; // en un ensayo, los commits traen su mensaje entero
      };
      const from = [...new Set(tips)].filter((s) => !without.has(s));
      if (flags['--graph']) {
        // lo que el rango deja fuera no se dibuja: la línea del commit que sale de ahí termina en él
        const shown = this.topoLog(from, without).slice(0, max).map((s) => this.commits.get(s));
        return graphLog(shown.map(({ sha, parents }) => ({ sha, parents: parents.filter((p) => !without.has(p)) })), text, !oneline);
      }
      return this.log(from, without).slice(0, max).flatMap((s) => [...text(s), ...(oneline ? [] : [''])]);
    },

    /**
     * show [<commit>...]: el sha, las ramas, el autor, el mensaje y los archivos de un commit (HEAD si no se da otro),
     * sin mover nada. Una etiqueta anotada sale antes con su mensaje. Sin contenido no hay diff: los archivos van como
     * en --stat, o con --name-only o --name-status; -s (--no-patch) los calla y --oneline acorta la cabecera.
     */
    show(args) {
      const opts = { names: false, status: false, quiet: false, oneline: false };
      const refs = [];
      for (const a of args) {
        // como en git, gana el último formato: -s calla los archivos y --stat o --name-* los vuelven a mostrar
        if (a === '--stat') Object.assign(opts, { quiet: false, names: false, status: false });
        else if (a === '--name-only') Object.assign(opts, { quiet: false, names: true, status: false });
        else if (a === '--name-status') Object.assign(opts, { quiet: false, names: false, status: true });
        else if (a === '-s' || a === '--no-patch') opts.quiet = true;
        else if (a === '--oneline') opts.oneline = true;
        else if (a === '-p' || a === '--patch') fail('fatal: show -p needs file contents, and the practice has none: try show --name-status');
        else if (a === '--') fail('fatal: show <commit> -- <path> is not in this practice: try show --name-status <commit>');
        else if (a.length > 1 && a[0] === '-') fail(`fatal: unrecognized argument: ${a}\nusage: show [--oneline] [-s | --stat | --name-only | --name-status] [<commit>...]`);
        else refs.push(a);
      }
      if (!refs.length && !this.headSha) fail(`fatal: your current branch '${this.head.branch}' does not have any commits yet`);
      const picked = (refs.length ? refs : ['HEAD']).map((ref) => {
        const sha = this.resolve(ref);
        if (!sha) fail(`fatal: ambiguous argument '${ref}': unknown revision or path not in the working tree.\nUse '--' to separate paths from revisions, like this:\n'git <command> [<revision>...] -- [<file>...]'`);
        // una etiqueta anotada (y no una rama con ese nombre, que resolve elige antes) muestra primero su objeto
        const note = !this.branches.has(ref) && this.notes.get(ref);
        return { sha, tag: note ? { name: ref, message: note.message } : null };
      });
      return picked.flatMap(({ sha, tag }, i) => {
        const c = this.commits.get(sha);
        const head = opts.oneline
          ? [`${this.short(sha)}${this.decorations(sha)} ${this.subject(sha)}`]
          : [`commit ${sha}${this.decorations(sha)}`, ...(c.parents.length > 1 ? [`Merge: ${c.parents.map((p) => this.short(p)).join(' ')}`] : []), `Author: ${c.author.name}`, '', ...c.message.trimEnd().split('\n').map((l) => `    ${l}`)];
        const files = opts.quiet ? [] : fileLines(this.commitRows(sha), opts);
        const block = [...(tag ? [`tag ${tag.name}`, `Tagger: ${AUTHOR.name}`, '', tag.message, ''] : []), ...head, ...(files.length && !opts.oneline ? [''] : []), ...files];
        return i ? ['', ...block] : block;
      });
    },

    /**
     * diff [--staged|--cached] [-- <ruta>...]: los archivos cambiados sin preparar (contra lo preparado) o, con
     * --staged, los preparados (contra HEAD), sin tocar nada. Sin contenido no hay parche: cada archivo va como en
     * --stat, o con --name-only o --name-status; los sin seguir no salen, como en git.
     */
    diff(args) {
      const opts = { names: false, status: false };
      let staged = false;
      const paths = [];
      let dashes = false;
      for (const a of args) {
        if (dashes) paths.push(a);
        else if (a === '--') dashes = true;
        else if (a === '--staged' || a === '--cached') staged = true;
        else if (a === '--stat') Object.assign(opts, { names: false, status: false });
        else if (a === '--name-only') Object.assign(opts, { names: true, status: false });
        else if (a === '--name-status') Object.assign(opts, { names: false, status: true });
        else if (a === '-p' || a === '--patch' || a === '-u') fail('fatal: diff -p needs file contents, and the practice has none: try diff --name-status');
        else if (a.length > 1 && a[0] === '-') fail(`fatal: unrecognized argument: ${a}\nusage: diff [--staged | --cached] [--stat | --name-only | --name-status] [-- <path>...]`);
        else if (this.resolve(a) || a.split(/\.{2,3}/).some((x) => x && this.resolve(x))) fail(`fatal: diff <commit> is not in this practice: try diff, or diff --staged to compare what is prepared with HEAD`);
        else if (this.diffKnown(a)) paths.push(a);
        else fail(`fatal: ambiguous argument '${a}': unknown revision or path not in the working tree.\nUse '--' to separate paths from revisions, like this:\n'git <command> [<revision>...] -- [<file>...]'`);
      }
      // el nombre viejo de un git mv que se vuelve a crear y preparar sigue en HEAD: es un cambio, no un borrado y un nuevo
      const back = new Set(this.staged.filter((s) => s.from && this.staged.some((x) => x.file === s.from && !x.gone)).map((s) => s.from));
      const rows = staged
        ? this.staged.flatMap((s) => (s.gone ? [['D', s.file]] : s.from ? [...(back.has(s.from) ? [] : [['D', s.from]]), ['A', s.file]] : [[s.isNew && !back.has(s.file) ? 'A' : 'M', s.file]]))
        : [...this.work.map((f) => ['M', f]), ...this.deleted.map((f) => ['D', f])];
      const picked = rows.filter(([, f]) => !paths.length || paths.some((p) => pathMatch(p, f)));
      return fileLines(picked.sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)), opts);
    },

    branch(args) {
      /* --merged y --no-merged [<commit>]: el commit es opcional (HEAD) y va como el argumento siguiente o con =, como
         en git; los dos juntos dejan las contenidas en uno y no en el otro (git 2.29) */
      const filters = [];
      const others = [];
      for (let i = 0; i < args.length; i++) {
        const m = /^--(no-)?merged(?:=(.*))?$/.exec(args[i]);
        if (!m) {
          others.push(args[i]);
          continue;
        }
        let ref = m[2];
        if (ref === undefined && i + 1 < args.length && !args[i + 1].startsWith('-')) ref = args[++i];
        filters.push({ merged: !m[1], ref: ref ?? 'HEAD' }); // --merged= (vacío) no es HEAD: git lo rechaza
      }
      const { flags, rest } = parse(others);
      const del = flags['-d'] || flags['-D'] || flags['--delete'];
      const move = flags['-m'] || flags['-M'] || flags['--move'];
      const copy = flags['-c'] || flags['-C'] || flags['--copy'];
      if (filters.length && (del || move || copy)) fail('usage: branch [-r | -a] [--merged [<commit>]] [--no-merged [<commit>]] [<pattern>...]\n   --merged and --no-merged only list branches: they do not go with -d, -m or -c');
      if ((del || move || copy) && (flags['-r'] || flags['--remotes'] || flags['-a'] || flags['--all'])) fail('error: this practice does not change remote-tracking branches with branch: use push --delete <branch>, or fetch --prune');
      if ((del || move || copy) && (flags['-l'] || flags['--list'])) fail(`error: --list only lists branches: it does not go with -d, -m or -c\nusage: ${OPTIONS.branch.usage}`);
      if (del && move) fail('usage: branch (-m | -M) [<old-branch>] <new-branch>');
      if (copy && (del || move)) fail('usage: branch (-c | -C) [<old-branch>] <new-branch>');
      if (move) return renameBranch.call(this, rest, !!(flags['-M'] || flags['-f'] || flags['--force']));
      if (copy) return copyBranch.call(this, rest, !!(flags['-C'] || flags['-f'] || flags['--force']));
      if (del) {
        if (!rest.length) fail('fatal: branch name required');
        const out = [];
        for (const name of rest) {
          if (!this.branches.has(name)) fail(`error: branch '${name}' not found.`);
          if (this.head.branch === name || this.rebasing?.branch === name || this.bisecting?.from.branch === name) fail(`error: cannot delete branch '${name}' used by worktree`);
          const other = this.usedElsewhere(name);
          if (other) fail(`error: cannot delete branch '${name}' used by worktree at '${other}'`);
          const tip = this.branches.get(name);
          if (!flags['-D'] && !this.isAncestor(tip, this.headSha)) {
            fail(`error: the branch '${name}' is not fully merged.\nIf you are sure you want to delete it, run 'branch -D ${name}'.`);
          }
          this.branches.delete(name);
          this.upstream.delete(name);
          out.push(`Deleted branch ${name} (was ${this.short(tip)}).`);
        }
        return out;
      }
      // con --merged o --no-merged, solo las ramas cuya punta está (o no) en la historia de ese commit; lo que queda
      // suelto son patrones, como en git (branch --merged main "feat*")
      for (const f of filters) {
        const sha = this.resolve(f.ref);
        if (!sha) fail(`error: malformed object name ${f.ref}`);
        f.history = this.ancestors(sha);
      }
      const listing = filters.length > 0 || !!(flags['-l'] || flags['--list'] || flags['-r'] || flags['--remotes'] || flags['-a'] || flags['--all']); // con --list, lo suelto también son patrones y no una rama nueva
      const keep = (name, tip) => filters.every((f) => f.history.has(tip) === f.merged) && (!listing || !rest.length || rest.some((p) => globRe(p, true).test(name)));
      const remotes = () => (this.remote ? [...this.tracking.keys()].sort().filter((n) => keep(`${this.remote.name}/${n}`, this.tracking.get(n))).map((n) => `${this.remote.name}/${n}`) : []);
      if (flags['-r'] || flags['--remotes']) return remotes().map((n) => `  ${n}`);
      const locals = () => [...this.branches.keys()].sort().filter((n) => keep(n, this.branches.get(n))).map((n) => `${this.head.branch === n ? '*' : this.trees.some((w) => w.state?.head.branch === n) ? '+' : ' '} ${n}`); // + es de otro árbol
      if (flags['-a'] || flags['--all']) return [...locals(), ...remotes().map((n) => `  remotes/${n}`)];
      if (!rest.length || listing) return locals();
      const [name, start] = rest;
      if (!validName(name)) fail(`fatal: '${name}' is not a valid branch name`);
      if (this.branches.has(name)) {
        if (!flags['-f'] && !flags['--force']) fail(`fatal: a branch named '${name}' already exists`);
        if (this.head.branch === name || this.rebasing?.branch === name || this.bisecting?.from.branch === name) fail(`fatal: cannot force update the branch '${name}' used by worktree`);
        const other = this.usedElsewhere(name);
        if (other) fail(`fatal: cannot force update the branch '${name}' used by worktree at '${other}'`);
      }
      const from = start ? this.resolve(start) : this.headSha;
      if (!from) fail(start ? `fatal: not a valid object name: '${start}'` : 'fatal: not a valid object name: the current branch has no commits');
      this.branches.set(name, from);
      return this.follow(name, start);
    },

    checkout(args) {
      const { flags, rest } = parse(args, ['-b']);
      this.needResolved(); // también con -b: git crea la rama y olvida la fusión, que es como perderla sin saberlo
      if ((flags['--detach'] || flags['-d']) && '-b' in flags) fail("fatal: '--detach' cannot be used with '-b'");
      if (flags['--detach'] || flags['-d']) return this.commands.switch.call(this, ['--detach', ...(rest.length ? rest : ['HEAD'])]);
      if (this.merging && !('-b' in flags) && rest[0] !== this.head.branch) this.notMerging();
      if ('-b' in flags) {
        const name = flags['-b'];
        const [start] = rest;
        if (!name) fail('fatal: missing branch name');
        if (!validName(name)) fail(`fatal: '${name}' is not a valid branch name`); // -b -q: el valor de -b es -q
        const out = this.commands.branch.call(this, start ? [name, start] : [name]);
        this.head = { branch: name };
        this.merging = null; // como git: lo preparado se queda, pero ya no es una fusión
        return [...out, `Switched to a new branch '${name}'`];
      }
      const [target] = rest;
      if (!target) fail('fatal: missing branch or commit argument');
      // como git: checkout de una rama que solo está en el remoto la crea siguiéndolo
      if (!this.branches.has(target) && this.remote && this.tracking.has(target) && validName(target)) {
        const sha = this.tracking.get(target);
        if (sha !== this.headSha) this.needClean('checkout');
        this.branches.set(target, sha);
        this.upstream.set(target, target);
        this.head = { branch: target };
        return [`branch '${target}' set up to track '${this.remote.name}/${target}'.`, `Switched to a new branch '${target}'`];
      }
      if (this.branches.has(target)) {
        if (this.head.branch === target) return [`Already on '${target}'`];
        this.needFree(target);
        if (this.branches.get(target) !== this.headSha) this.needClean('checkout');
        this.head = { branch: target };
        return [`Switched to branch '${target}'`];
      }
      const sha = this.resolve(target);
      if (!sha) fail(`error: pathspec '${target}' did not match any branch or commit known to git`);
      if (sha !== this.headSha) this.needClean('checkout');
      this.head = { sha };
      return [`HEAD is now at ${this.short(sha)} ${this.subject(sha)}`];
    },

    merge(args) {
      const { flags, rest } = parse(args, ['-m', '--message']);
      const [name] = rest;
      if (flags['--abort']) {
        if (!this.merging) fail('fatal: There is no merge to abort (MERGE_HEAD missing).');
        this.merging = null;
        this.conflicts = [];
        this.discardTree();
        this.aborts++;
        return [];
      }
      this.needMerged('Merging');
      if (this.merging) fail('fatal: You have not concluded your merge (MERGE_HEAD exists).\nPlease, commit your changes before you merge.');
      if (this.picking) fail('fatal: You have not concluded your cherry-pick (CHERRY_PICK_HEAD exists).\nPlease, commit your changes or use \'cherry-pick --abort\' before you merge.');
      if (!name) fail('fatal: no branch to merge was given');
      if (flags['--no-ff'] && flags['--ff-only']) fail('fatal: options \'--ff-only\' and \'--no-ff\' cannot be used together.');
      if (flags['--squash'] && flags['--no-ff']) fail('fatal: options \'--squash\' and \'--no-ff\' cannot be used together');
      if (!this.head.branch) fail('fatal: you are in a detached HEAD state: go to a branch first (checkout <branch>)');
      const theirs = this.resolve(name);
      if (!theirs) fail(`merge: ${name} - not something we can merge`);
      const ours = this.headSha;
      const squash = !!flags['--squash'];
      if (this.isAncestor(theirs, ours)) return [squash ? 'Already up to date. (nothing to squash)' : 'Already up to date.'];
      this.needClean('merge');
      const forward = this.isAncestor(ours, theirs);
      if (forward && squash) {
        const all = this.sideStates(theirs, ours);
        this.needRoom(all);
        this.leaveSquashed(ours, theirs);
        this.stageIncoming(all, theirs);
        return [`Updating ${this.short(ours)}..${this.short(theirs)}`, flags['-m'] || flags['--message'] ? 'Fast-forward (no commit created; -m option ignored)' : 'Fast-forward', 'Squash commit -- not updating HEAD'];
      }
      if (forward && !flags['--no-ff']) {
        this.moveHead(theirs);
        return [`Updating ${this.short(ours)}..${this.short(theirs)}`, 'Fast-forward'];
      }
      if (flags['--ff-only']) fail('fatal: Not possible to fast-forward, aborting.');
      const msg = flags['-m'] ?? flags['--message'];
      if (msg === true || msg === '') fail('error: switch `m\' requires a value');
      const text = msg || (this.trackingName(name) != null && !this.branches.has(name) ? `Merge remote-tracking branch '${name}'` : `Merge branch '${name}'`);
      // los archivos que las dos ramas tocaron desde su base chocan (sin contenido, no se sabe si en las mismas líneas)
      // (si las dos lo borraron, no hay nada que elegir; las partidas de un ejercicio propio fusionan sin conflictos)
      const mine = this.sideStates(ours, theirs);
      const incoming = this.sideStates(theirs, ours);
      const clash = this.lenient ? [] : [...incoming.keys()].filter((f) => mine.has(f) && !(mine.get(f) === 'D' && incoming.get(f) === 'D')).sort();
      if (squash) {
        this.needRoom(incoming);
        this.leaveSquashed(ours, theirs);
      }
      if (clash.length) {
        if (!squash) this.merging = { name, theirs, msg: text, clash: [...clash] }; // `clash`: los que faltan resolver con add o git rm
        this.conflicts = clash;
        // lo que llega de la otra rama sin chocar ya queda preparado como llegó (nuevo, cambiado o borrado), como en git
        this.stageIncoming(incoming, theirs, mine);
        return [...clash.flatMap((f) => [`Auto-merging ${f}`, `CONFLICT (content): Merge conflict in ${f}`]), ...(squash ? ['Squash commit -- not updating HEAD'] : []), 'Automatic merge failed; fix conflicts and then commit the result.'];
      }
      if (squash) {
        // en una partida que fusiona sin conflictos, lo que tocaron las dos ramas también entra, sobre lo que ya hay aquí
        for (const [f, st] of this.lenient ? incoming : []) {
          if (!mine.has(f)) continue;
          if (st === 'D' && mine.get(f) === 'D') incoming.delete(f);
          else if (st === 'A' && mine.get(f) !== 'D') incoming.set(f, 'M');
        }
        this.stageIncoming(incoming, theirs, this.lenient ? new Map() : mine);
        return ['Automatic merge went well; stopped before committing as requested', 'Squash commit -- not updating HEAD'];
      }
      if (flags['--no-commit']) {
        this.merging = { name, theirs, msg: text };
        return ['Automatic merge went well; stopped before committing as requested'];
      }
      const sha = this.make(text, [ours, theirs]);
      this.moveHead(sha);
      return ["Merge made by the 'ort' strategy."];
    },

    rebase(args) {
      const { flags, rest } = parse(args, ['--onto']);
      if (flags['--abort']) {
        if (!this.rebasing) fail('fatal: No rebase in progress?');
        this.branches.set(this.rebasing.branch, this.rebasing.orig);
        this.head = { branch: this.rebasing.branch };
        this.rebasing = null;
        this.conflicts = [];
        this.discardTree();
        this.rebaseAborts++;
        return [];
      }
      if (flags['--continue'] || flags['--skip']) {
        const st = this.rebasing ?? fail('fatal: No rebase in progress?');
        if (!flags['--skip']) {
          if (this.conflicts.length || this.work.length || this.deleted.length) fail([...this.conflicts.map((f) => `${f}: needs merge`), 'You must edit all merge conflicts and then', 'mark them as resolved using git add'].join('\n'));
          if (st.stopped && this.staged.length) return this.replay([this.settle()]);
          if (this.staged.length) {
            // detenido por -i: lo preparado entra en el commit que se estaba editando
            this.head = { sha: this.copy(this.headSha, this.commits.get(this.headSha).parents) };
            this.take(this.headSha, false);
          }
        }
        if (st.stopped) {
          // saltado, o resuelto sin dejar ningún cambio: ese commit no queda
          // los «fixup!» que lo corregían se van con él (git los juntaría al commit de antes, que no es el suyo)
          while (!st.fixup && st.rest[0]?.fixup) st.rest.shift();
          Object.assign(st, { stopped: null, fixup: false });
        }
        this.conflicts = [];
        this.discardTree();
        return this.replay();
      }
      // rebase [--onto <base>] <desde> [<rama>]: los commits de la rama que <desde> no tiene, repetidos sobre <base> (o sobre <desde>)
      if (rest.length > 2) fail('usage: git rebase [-i] [--onto <newbase>] [<upstream> [<branch>]]');
      const [name, branch = this.head.branch] = rest;
      const newBase = flags['--onto'];
      if (!name) fail('fatal: no upstream given (rebase <branch>)');
      if (!branch) fail('fatal: you are in a detached HEAD state: go to a branch first (checkout <branch>)');
      const upstream = this.resolve(name) ?? fail(`fatal: invalid upstream '${name}'`);
      const onto = newBase === undefined ? upstream : (this.resolve(newBase) ?? fail(`fatal: Does not point to a valid commit '${newBase}'`));
      if (!this.branches.has(branch)) fail(this.resolve(branch) ? `error: '${branch}' is not a branch: name the branch to move` : `fatal: no such branch/commit '${branch}'`);
      const tip = this.branches.get(branch) ?? fail(`fatal: no such branch/commit '${branch}'`);
      if (rest[1]) this.needFree(branch);
      this.needResolved();
      if (this.dirty().length) fail('error: cannot rebase: You have unstaged changes.\nerror: Please commit or stash them.');
      this.head = { branch }; // con <rama>, primero se pasa a ella; sin cambios a la vista, lo que quedó a medias se olvida, como en git
      this.merging = null;
      this.picking = null;
      const without = (sha) => this.log(tip, this.ancestors(sha));
      const mine = without(upstream);
      const ahead = without(onto);
      const linear = ahead.every((s) => this.commits.get(s).parents.length < 2);
      const autosquash = flags['--autosquash'];
      const interactive = flags['-i'] || flags['--interactive'];
      if (linear && this.isAncestor(onto, tip) && mine.length === ahead.length && !((interactive || autosquash) && ahead.length)) return [`Current branch ${branch} is up to date.`];
      // los commits propios (sin las fusiones, que git descarta al rebasar, ni lo que la base ya tiene), del más viejo al más nuevo
      const there = this.ancestors(onto);
      const own = mine.filter((s) => !there.has(s) && this.commits.get(s).parents.length < 2).reverse();
      // lo que la base ya tiene como copia (un cherry-pick) no se repite
      const patch = (s) => this.commits.get(s).patch ?? s;
      const known = new Set(this.log(upstream, this.ancestors(tip)).map(patch));
      const isKnown = (s) => known.has(patch(s));
      const applied = own.filter(isKnown);
      const todo = own.filter((s) => !isKnown(s));
      // con --autosquash la lista ya viene ordenada: se sigue de corrido, como quien la acepta tal cual en el editor
      const steps = autosquash ? this.autosquash(todo).flatMap(({ sha, fixups }) => [{ sha }, ...fixups.map((f) => ({ sha: f, fixup: true }))]) : todo.map((sha) => ({ sha }));
      this.rebasing = { orig: tip, branch, onto, rest: steps, done: 0, stopped: null, edit: !!interactive && !autosquash };
      this.head = { sha: onto };
      return this.replay(applied.length ? [...applied.map((s) => `warning: skipped previously applied commit ${this.short(s)}`), 'hint: use --reapply-cherry-picks to include skipped commits'] : []);
    },

    'cherry-pick'(args) {
      const { flags, rest } = parse(args);
      if (flags['--abort']) {
        if (!this.picking) fail('error: no cherry-pick or revert in progress');
        if (this.picking.revert) this.revertAborts++;
        else this.pickAborts++;
        this.picking = null;
        return [];
      }
      if (flags['--continue']) {
        if (!this.picking) fail('error: no cherry-pick or revert in progress');
        const { sha: pick, revert } = this.picking;
        this.picking = null;
        const c = this.commits.get(pick);
        const msg = revert ? `Revert "${this.subject(c.sha)}"` : c.message;
        // como commit: lo cambiado después del --no-commit queda sin commit
        const sha = revert ? this.make(msg, [this.headSha]) : this.copy(pick, [this.headSha], msg);
        this.moveHead(sha);
        this.take(sha, false);
        return [`[${this.head.branch} ${this.short(sha)}] ${msg}`];
      }
      if (!rest.length) fail('fatal: you must specify a commit to cherry-pick');
      if (!this.head.branch) fail('fatal: you are in a detached HEAD state: go to a branch first (checkout <branch>)');
      this.needMerged('Cherry-picking', 'cherry-pick failed');
      this.needClean('cherry-pick');
      if (flags['--no-commit'] || flags['-n']) {
        if (rest.length > 1) fail('error: --no-commit takes a single commit in this practice');
        const pick = this.resolve(rest[0]);
        if (!pick) fail(`fatal: bad revision '${rest[0]}'`);
        if (this.commits.get(pick).parents.length > 1) fail(`error: commit ${pick} is a merge but no -m option was given.`);
        this.picking = { sha: pick };
        return [];
      }
      const out = [];
      for (const ref of rest) {
        const pick = this.resolve(ref);
        if (!pick) fail(`fatal: bad revision '${ref}'`);
        const c = this.commits.get(pick);
        if (c.parents.length > 1) fail(`error: commit ${pick} is a merge but no -m option was given.`);
        const sha = this.copy(pick, [this.headSha]);
        this.moveHead(sha);
        out.push(`[${this.head.branch} ${this.short(sha)}] ${this.subject(sha)}`);
      }
      return out;
    },

    revert(args) {
      const { flags, rest } = parse(args);
      if (flags['--abort']) {
        if (!this.picking?.revert) fail('error: no cherry-pick or revert in progress');
        this.picking = null;
        this.revertAborts++;
        return [];
      }
      if (flags['--continue']) return this.commands['cherry-pick'].call(this, ['--continue']);
      if (!rest.length) fail('fatal: you must specify a commit to revert');
      if (!this.head.branch) fail('fatal: you are in a detached HEAD state: go to a branch first (checkout <branch>)');
      this.needMerged('Reverting', 'revert failed');
      this.needClean('revert');
      if (flags['--no-commit'] || flags['-n']) {
        if (rest.length > 1) fail('error: --no-commit takes a single commit in this practice');
        const target = this.resolve(rest[0]);
        if (!target) fail(`fatal: bad revision '${rest[0]}'`);
        if (this.commits.get(target).parents.length > 1) fail(`error: commit ${target} is a merge but no -m option was given.`);
        this.picking = { sha: target, revert: true };
        return [];
      }
      const out = [];
      for (const ref of rest) {
        const target = this.resolve(ref);
        if (!target) fail(`fatal: bad revision '${ref}'`);
        const c = this.commits.get(target);
        if (c.parents.length > 1) fail(`error: commit ${target} is a merge but no -m option was given.`);
        const lines = this.ignoreLines();
        const has = this.exists(IGNORE) || this.inHistory().has(IGNORE);
        const sha = this.commit(`Revert "${this.subject(target)}"`);
        // lo que un commit cambió no se anota, así que revertirlo no lista archivos; .gitignore sí tiene contenido, y se deshace
        const undone = [...(c.files || []), ...(c.removed || [])].includes(IGNORE) ? this.rulesAt(c.parents[0]) : null;
        if (undone) {
          const now = this.commits.get(sha);
          const made = (c.added || []).includes(IGNORE);
          if (made && has) now.removed = [IGNORE];
          else if (!made) Object.assign(now, { files: [IGNORE], blobs: { [IGNORE]: sha }, ...(!has && { added: [IGNORE] }), rules: [...undone, ...lines.filter((l) => !(c.rules || lines).includes(l))] });
        }
        out.push(`[${this.head.branch} ${this.short(sha)}] Revert "${this.subject(target)}"`);
      }
      return out;
    },

    /**
     * tag [-n] | tag [-a] [-m "msg"] <nombre> [<commit>] | tag -d <nombre>…: ligera sin -a ni -m; con -a o -m,
     * anotada: guarda su mensaje (y un objeto con su propio sha), que `tag -n` lista. El log la decora igual.
     */
    tag(args) {
      const flags = {};
      const rest = [];
      let message = null;
      const usage = 'usage: tag [-a] [-f] [-m "msg"] <tagname> [<commit>] | tag -d <tagname>... | tag [-n] [-l [<pattern>...]]';
      for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === '-m' || a === '--message' || a === '-am') {
          if (i + 1 >= args.length) fail(`error: switch \`m' requires a value\n${usage}`);
          message = args[++i];
          if (a === '-am') flags['-a'] = true;
        } else if (a.startsWith('--message=')) message = a.slice(10);
        else if (a === '-a' || a === '--annotate') flags['-a'] = true;
        else if (a === '-d' || a === '--delete') flags['-d'] = true;
        else if (/^-n\d*$/.test(a)) flags['-n'] = true;
        else if (a === '-l' || a === '--list') flags['-l'] = true;
        else if (a === '-f' || a === '--force') flags['-f'] = true;
        else if (a === '--') {
          rest.push(...args.slice(i + 1));
          break;
        }
        else if (a.length > 1 && a[0] === '-') fail(`error: unknown option '${a.replace(/^-+/, '')}'\n${usage}`);
        else rest.push(a);
      }
      const annotated = flags['-a'] || message !== null;
      if (flags['-d']) {
        if (annotated || flags['-n'] || flags['-l'] || flags['-f']) fail(`fatal: -d does not take -a, -m or -n\n${usage}`);
        if (!rest.length) fail('fatal: tag name required');
        // todos antes de borrar ninguno: un nombre que no existe no deja la lista a medias
        for (const name of rest) if (!this.tags.has(name)) fail(`error: tag '${name}' not found.`);
        return [...new Set(rest)].map((name) => {
          const tip = this.tags.get(name);
          const was = this.notes.get(name)?.sha ?? tip;
          this.tags.delete(name);
          this.notes.delete(name);
          return `Deleted tag '${name}' (was ${this.short(was)})`;
        });
      }
      const listing = flags['-n'] || flags['-l'];
      if (listing && (annotated || flags['-f'])) fail(`fatal: -n and -l are only for listing tags\n${usage}`);
      // tag -l <patrón>…: solo las que coinciden con alguno (`*` y `?`, como git)
      const names = () => [...this.tags.keys()].sort().filter((n) => !listing || !rest.length || rest.some((p) => globRe(p, true).test(n)));
      if (flags['-n']) {
        // como git: la primera línea del mensaje de la anotada; de una ligera, el titular de su commit
        return names().map((name) => `${name.padEnd(15)} ${(this.notes.get(name)?.message ?? this.commits.get(this.tags.get(name))?.message ?? '').split('\n')[0]}`);
      }
      if (listing) return names();
      if (!rest.length) {
        if (annotated) fail(`fatal: tag name required\n${usage}`);
        return names();
      }
      if (rest.length > 2) fail(`fatal: too many arguments\n${usage}`);
      const [name, target] = rest;
      if (!validName(name)) fail(`fatal: '${name}' is not a valid tag name.`);
      if (this.tags.has(name) && !flags['-f']) fail(`fatal: tag '${name}' already exists`);
      // git abre el editor para escribir el mensaje; la práctica no tiene editor
      if (annotated && message === null) fail('fatal: no tag message given: the practice has no editor, so write it with -m "message"');
      const sha = target ? this.resolve(target) : this.headSha;
      if (!sha) fail(target ? `fatal: Failed to resolve '${target}' as a valid ref.` : 'fatal: Failed to resolve HEAD as a valid ref.');
      // -f pisa la que ya existe, como git, que avisa dónde estaba
      const old = this.tags.has(name) ? (this.notes.get(name)?.sha ?? this.tags.get(name)) : null;
      this.tags.set(name, sha);
      this.notes.delete(name);
      if (annotated) this.notes.set(name, { message, sha: hash(`tag|${name}|${sha}|${message}|${this.clock}`) });
      return old ? [`Updated tag '${name}' (was ${this.short(old)})`] : [];
    },

    /**
     * describe [--tags] [--always] [--long] [--exact-match] [--abbrev=<n>] [<commit>…] | describe --dirty: el nombre de
     * versión de un commit. La etiqueta anotada más cercana de su historia, cuántos commits hay desde ella y el sha
     * («v1.0-2-g1a2b3c4»), o la etiqueta sola si está justo ahí. Las ligeras solo cuentan con --tags.
     */
    describe(args) {
      const { flags, rest } = parse(args, ['--abbrev']);
      const abbrev = flags['--abbrev'] === undefined ? 7 : /^\d+$/.test(flags['--abbrev']) ? Number(flags['--abbrev']) : fail("error: option `abbrev' expects a numerical value");
      if (flags['--long'] && !abbrev) fail("fatal: options '--long' and '--abbrev=0' cannot be used together");
      const short = (sha) => (abbrev ? sha.slice(0, Math.max(4, abbrev)) : sha);
      // una etiqueta por commit: antes una anotada (la última que se hizo) que una ligera (la primera por orden)
      const named = new Map();
      for (const name of [...this.tags.keys()].filter((n) => !this.notes.has(n)).sort().reverse()) named.set(this.tags.get(name), { name, light: true });
      for (const name of this.notes.keys()) named.set(this.tags.get(name), { name, light: false });
      if (!named.size && !flags['--always']) fail('fatal: No names found, cannot describe anything.');
      if (flags['--dirty'] && rest.length) fail("fatal: option '--dirty' and commit-ishes cannot be used together");
      const out = [];
      const stop = (msg) => fail([...out, msg].join('\n')); // con varios commits, git escribe los que ya resolvió antes del error
      const counts = (tag) => tag && (flags['--tags'] || !tag.light);
      const nameOf = (sha) => {
        const own = named.get(sha);
        if (counts(own)) return flags['--long'] ? `${own.name}-0-g${short(sha)}` : own.name;
        if (flags['--exact-match']) stop(`fatal: no tag exactly matches '${sha}'`);
        const mine = this.log(sha);
        let best = null; // la que deja menos commits fuera; empatadas, la más nueva
        for (const s of mine) {
          if (!counts(named.get(s))) continue;
          const n = mine.length - this.ancestors(s).size;
          if (!best || n < best.n) best = { name: named.get(s).name, n };
        }
        if (best) return abbrev ? `${best.name}-${best.n}-g${short(sha)}` : best.name;
        if (flags['--always']) return short(sha);
        if (mine.some((s) => named.has(s))) stop(`fatal: No annotated tags can describe '${sha}'.\nHowever, there were unannotated tags: try --tags.`);
        stop(`fatal: No tags can describe '${sha}'.\nTry --always, or create some tags.`);
      };
      const dirty = flags['--dirty'] && (this.staged.length || this.work.length || this.deleted.length || this.conflicts.length) ? '-dirty' : '';
      for (const ref of rest.length ? rest : ['HEAD']) {
        const sha = this.resolve(ref) ?? stop(`fatal: Not a valid object name ${ref}`);
        out.push(nameOf(sha) + dirty);
      }
      return out;
    },

    reset(args) {
      const { flags, rest } = parse(args);
      const modes = ['--soft', '--mixed', '--hard'].filter((m) => flags[m]);
      if (modes.length > 1) fail(`fatal: ${modes.join(', ')} are incompatible: use only one of --soft, --mixed or --hard`);
      if (flags['--soft'] && (this.merging || this.conflicts.length)) fail('fatal: Cannot do a soft reset in the middle of a merge.');
      const to = rest[0] || 'HEAD';
      const sha = this.resolve(to);
      if (!sha) fail(`fatal: ambiguous argument '${to}': unknown revision`);
      this.moveHead(sha);
      // lo que quedó en conflicto sigue cambiado en el árbol (con --hard, se tira)
      for (const f of this.conflicts) if (!this.work.includes(f) && !this.deleted.includes(f)) this.work.push(f);
      this.conflicts = [];
      if (flags['--hard']) this.discardTree();
      else if (!flags['--soft']) this.unstage(this.staged.map((s) => s.file));
      this.merging = null;
      this.picking = null;
      if (flags['--hard']) return [`HEAD is now at ${this.short(sha)} ${this.subject(sha)}`];
      // --mixed (lo que hace `reset` a secas): los cambios sin commit se quedan, sin preparar
      if (!flags['--soft'] && (this.work.length || this.deleted.length)) return ['Unstaged changes after reset:', ...this.work.map((f) => `M\t${f}`), ...this.deleted.map((f) => `D\t${f}`)];
      return [];
    },

    /** `reflog` (o `reflog show [HEAD]`): dónde estuvo HEAD, del más nuevo al más viejo. */
    reflog(args) {
      const [sub, ref] = args;
      if (sub && sub !== 'show') fail(`error: unknown subcommand: '${sub}'\nusage: reflog [show [HEAD]]`);
      if (ref && ref !== 'HEAD') fail(`fatal: ambiguous argument '${ref}': only HEAD has a reflog in this practice`);
      return this.reflog.map((e, i) => `${this.short(e.sha)} HEAD@{${this.reflog.length - 1 - i}}: ${e.msg}`).reverse();
    },
  };
  /** `branch -m [vieja] nueva`: renombra la rama (sin vieja, la actual) con sus commits; HEAD y la rama por defecto la
      siguen. Como git: `-M` pisa una rama que ya existe, salvo la que está en uso; con el mismo nombre no hace nada. */
  function renameBranch(rest, force) {
    if (!rest.length) fail('fatal: branch name required');
    if (rest.length > 2) fail('fatal: too many arguments for a rename operation');
    if (rest.length === 1 && !this.head.branch) fail('fatal: cannot rename the current branch while not on any');
    const [old, name] = rest.length === 2 ? rest : [this.head.branch, rest[0]];
    if (!this.branches.has(old)) fail(`fatal: no branch named '${old}'`);
    if (this.rebasing?.branch === old) fail(`fatal: branch refs/heads/${old} is being rebased`);
    if (this.bisecting?.from.branch === old) fail(`fatal: branch refs/heads/${old} is being bisected`);
    for (const { path, state } of this.trees) {
      if (state?.rebasing?.branch === old) fail(`fatal: branch refs/heads/${old} is being rebased at ${path}`);
      if (state?.bisecting?.from.branch === old) fail(`fatal: branch refs/heads/${old} is being bisected at ${path}`);
    }
    if (!validName(name)) fail(`fatal: '${name}' is not a valid branch name`);
    if (old === name) return [];
    if (this.branches.has(name)) {
      if (!force) fail(`fatal: a branch named '${name}' already exists`);
      if (this.head.branch === name || this.rebasing?.branch === name || this.bisecting?.from.branch === name) fail(`fatal: cannot force update the branch '${name}' used by worktree`);
      const other = this.usedElsewhere(name);
      if (other) fail(`fatal: cannot force update the branch '${name}' used by worktree at '${other}'`);
    }
    // en su mismo lugar de la lista: el grafo no reordena los carriles por un cambio de nombre
    const entries = [...this.branches].filter(([n]) => n !== name).map(([n, s]) => [n === old ? name : n, s]);
    this.branches.clear();
    for (const [n, s] of entries) this.branches.set(n, s);
    if (this.head.branch === old) this.head = { branch: name };
    for (const { state } of this.trees) {
      if (state?.head.branch !== old) continue;
      state.head = { branch: name }; // el otro árbol que la tenía la sigue
      if (this.branches.get(name)) state.reflog.push({ sha: this.branches.get(name), msg: `Branch: renamed refs/heads/${old} to refs/heads/${name}` });
    }
    if (this.defaultBranch === old) this.defaultBranch = name;
    // como git: la rama renombrada sigue al mismo remoto, y la que se pisó con -M pierde el suyo
    this.upstream.delete(name);
    if (this.upstream.has(old)) {
      this.upstream.set(name, this.upstream.get(old));
      this.upstream.delete(old);
    }
    this.renamed = { from: old, to: name };
    return [];
  }

  /** `branch -c [vieja] <nueva>`: otra rama en el mismo commit (la actual si no se dice cuál), sin mover HEAD; `-C` pisa una que no está en uso. */
  function copyBranch(rest, force) {
    if (!rest.length) fail('fatal: branch name required');
    if (rest.length > 2) fail('fatal: too many branches for a copy operation');
    if (rest.length === 1 && !this.head.branch) fail('fatal: cannot copy the current branch while not on any');
    const [old, name] = rest.length === 2 ? rest : [this.head.branch, rest[0]];
    if (!this.branches.has(old)) fail(`fatal: no branch named '${old}'`);
    if (this.rebasing?.branch === old) fail(`fatal: branch refs/heads/${old} is being rebased`);
    const tip = this.branches.get(old);
    if (!tip) fail(`fatal: no commit on branch '${old}' yet`);
    if (!validName(name)) fail(`fatal: '${name}' is not a valid branch name`);
    if (old === name) return []; // como git: copiar una rama sobre sí misma no hace nada, con -c o con -C
    if (this.branches.has(name)) {
      if (!force) fail(`fatal: a branch named '${name}' already exists`);
      if (this.head.branch === name || this.rebasing?.branch === name || this.bisecting?.from.branch === name) fail(`fatal: cannot force update the branch '${name}' used by worktree`);
      const other = this.usedElsewhere(name);
      if (other) fail(`fatal: cannot force update the branch '${name}' used by worktree at '${other}'`);
    }
    this.branches.set(name, tip);
    return [];
  }

  /** `switch` solo mueve entre ramas: `-c` crea, `--detach` va a un commit; un commit a secas no vale. */
  Repo.prototype.commands.switch = function (args) {
    this.notMerging();
    const { flags, rest } = parse(args, ['-c', '--create']);
    if ((flags['--detach'] || flags['-d']) && ('-c' in flags || '--create' in flags)) fail("fatal: '--detach' cannot be used with '-c'");
    if (flags['--detach'] || flags['-d']) {
      const [target = 'HEAD'] = rest; // como git: sin decir cuál, se desprende donde está
      const sha = this.resolve(target);
      if (!sha) fail(`fatal: invalid reference: ${target}`);
      if (sha !== this.headSha) this.needClean('switch');
      this.head = { sha };
      return [`HEAD is now at ${this.short(sha)} ${this.subject(sha)}`];
    }
    if ('-c' in flags || '--create' in flags) {
      const name = flags['-c'] ?? flags['--create'];
      const [start] = rest;
      if (!name) fail('fatal: missing branch name');
      return Repo.prototype.commands.checkout.call(this, ['-b', ...(start ? [name, start] : [name])]);
    }
    const [target] = rest;
    if (!target) fail('fatal: missing branch or commit argument');
    if (!this.branches.has(target) && !(this.remote && this.tracking.has(target))) {
      if (this.trackingName(target) != null) fail(`fatal: a branch is expected, got remote branch '${target}'\nhint: use 'switch --detach ${target}' to look at it, or 'switch ${this.trackingName(target)}' to work on it`);
      if (this.resolve(target)) fail(`fatal: a branch is expected, got commit '${target}'\nhint: use 'switch --detach ${target}' to go there without a branch`);
      fail(`fatal: invalid reference: ${target}`);
    }
    return Repo.prototype.commands.checkout.call(this, [target]);
  };

  /* ---------- bisect ---------- */

  /** Los commits entre los que puede estar el primero malo: los que alcanza el malo y ninguno de los buenos, del más viejo al
      más nuevo, que es como los recorre git. */
  Repo.prototype.suspects = function () {
    const { bad, good } = this.bisecting;
    const ok = new Set();
    for (const g of good) for (const s of this.ancestors(g)) ok.add(s);
    return this.log(bad).filter((s) => !ok.has(s)).reverse();
  };

  /** El que sigue, elegido como git (`find_bisection`): el que parte los sospechosos lo más por la mitad que se pueda. Con
      commits saltados, el mejor de los demás (git, además, se aleja un poco de lo saltado). Devuelve { sha, reach }, con
      cuántos sospechosos alcanza el mejor, o nulo si todos se saltaron. */
  Repo.prototype.halfway = function (list) {
    const inside = new Set(list);
    const { skip } = this.bisecting;
    const parentsOf = (sha) => this.commits.get(sha).parents.filter((p) => inside.has(p));
    const parents = (sha) => parentsOf(sha).length;
    // cuántos sospechosos alcanza cada uno: en línea, los de su padre y él mismo; solo una fusión recorre la historia
    const reached = new Map();
    for (const sha of list) {
      const from = parentsOf(sha);
      const line = from.length === 1 ? reached.get(from[0]) : from.length ? null : 0;
      if (line != null) {
        reached.set(sha, line + 1);
        continue;
      }
      const seen = new Set([sha]);
      for (const s of seen) for (const q of parentsOf(s)) seen.add(q);
      reached.set(sha, seen.size);
    }
    const reach = (sha) => reached.get(sha);
    // git cuenta primero las fusiones, y después baja por la historia; el primero que cae en la mitad justa gana
    const order = [...list.filter((s) => parents(s) > 1), ...list.filter((s) => parents(s) === 1)].map((sha) => ({ sha, reach: reach(sha) }));
    const exact = !skip.length && order.find((c) => Math.abs(2 * c.reach - list.length) <= 1);
    if (exact) return exact;
    let best = null;
    let top = null; // con saltados: el mejor de todos es el que git cuenta en «left to test»
    for (const sha of list) {
      const c = { sha, reach: reach(sha) };
      c.far = Math.min(c.reach, list.length - c.reach);
      if (!top || c.far > top.far) top = c;
      if (!skip.includes(sha) && (!best || c.far > best.far)) best = c;
    }
    return best && { sha: best.sha, reach: top.reach };
  };

  /** Va a otro commit durante un bisect, como checkout --detach. */
  Repo.prototype.bisectGo = function (sha, text) {
    if (sha !== this.headSha) this.needClean('checkout');
    this.head = { sha };
    this.bisecting.expected = sha; // si se marca otro, los buenos se vuelven a mirar
    return [text, `[${sha}] ${this.subject(sha)}`];
  };

  /** Con un malo y un bueno, va al que toca probar o dice cuál fue el primero malo; si falta alguno, dice qué espera. */
  Repo.prototype.bisectNext = function () {
    const b = this.bisecting;
    const n = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`;
    if (!b.bad || !b.good.length) {
      const line = `status: waiting for ${!b.bad && !b.good.length ? 'both good and bad commits' : b.bad ? 'good commit(s), bad commit known' : `bad commit, ${n(b.good.length, 'good commit')} known`}`;
      b.log.push(`# ${line}`);
      return [line];
    }
    if (b.good.includes(b.bad)) fail(`${b.bad} was both good and bad`);
    const warnings = [];
    // git mira una sola vez, mientras se marque el que propuso, si los buenos son antepasados del malo; uno de otra rama pide probar antes dónde se separaron
    if (!b.checked) {
      const aside = b.good.filter((g) => !this.isAncestor(g, b.bad));
      const past = aside.some((g) => this.isAncestor(b.bad, g));
      // el lugar donde dos ramas se separan también falla: el arreglo está entre él y el bueno, no hay un primer malo que buscar
      if (past && b.bad === b.expected) fail(`The merge base ${b.bad} is bad.\nThis means the bug has been fixed between ${b.bad} and [${b.good.join(' ')}].`);
      if (past) fail('Some good revs are not ancestors of the bad rev.\ngit bisect cannot work properly in this case.\nMaybe you mistook good and bad revs?');
      for (const g of aside) {
        const mine = this.ancestors(b.bad);
        const base = this.log(g).find((s) => mine.has(s));
        if (!base || b.good.includes(base)) continue;
        if (!b.skip.includes(base)) return this.bisectGo(base, 'Bisecting: a merge base must be tested');
        warnings.push(`warning: the merge base between ${b.bad} and [${b.good.join(' ')}] must be skipped.`, `So we cannot be sure the first bad commit is between ${base} and ${b.bad}.`, 'We continue anyway.');
      }
      b.checked = true;
    }
    const list = this.suspects();
    const next = this.halfway(list);
    if (list.length === 1) {
      this.bisected = b.bad;
      const line = `# first bad commit: [${b.bad}] ${this.subject(b.bad)}`;
      if (b.log[b.log.length - 1] !== line) b.log.push(line);
      return [...warnings, `${b.bad} is the first bad commit`, ...this.commands.show.call(this, [b.bad])];
    }
    if (list.every((s) => s === b.bad || b.skip.includes(s))) {
      const lines = ['# only skipped commits left to test', ...[...list].reverse().map((s) => `# possible first bad commit: [${s}] ${this.subject(s)}`)];
      if (b.log[b.log.length - 1] !== lines[lines.length - 1]) b.log.push(...lines);
      fail(`There are only 'skip'ped commits left to test.\nThe first bad commit could be any of:\n${[...list].reverse().join('\n')}\nWe cannot bisect more!`);
    }
    const left = list.length - next.reach - 1;
    // los pasos que calcula git: el logaritmo en base 2, redondeado según lo que sobre
    const log2 = Math.floor(Math.log2(list.length));
    const power = 2 ** log2;
    const steps = list.length < 3 ? 0 : power < 3 * (list.length - power) ? log2 : log2 - 1;
    return [...warnings, ...this.bisectGo(next.sha, `Bisecting: ${n(left, 'revision')} left to test after this (roughly ${n(steps, 'step')})`)];
  };

  /** bisect start|good|bad|skip|log|reset: busca a mitades el primer commit malo. */
  Repo.prototype.commands.bisect = function (args) {
    const usage = 'usage: git bisect start [<bad> [<good>...]]\n   or: git bisect (good|bad) [<rev>...]\n   or: git bisect skip [<rev>...]\n   or: git bisect reset [<commit>]\n   or: git bisect log';
    const [verb, ...rest] = args;
    if (!verb) fail(`fatal: need a command\n\n${usage}`);
    if (!['start', 'good', 'bad', 'skip', 'log', 'reset'].includes(verb)) fail(`error: unknown command: 'git bisect ${verb}'\n\n${usage}`);
    const odd = rest.find((a) => a.length > 1 && a[0] === '-');
    if (odd) fail(`error: unrecognized option: '${odd}'`);
    if (verb === 'reset' && rest.length > 1) fail("error: 'git bisect reset' requires either no argument or a commit");
    if (verb === 'reset' && !this.bisecting && !rest.length) return ['We are not bisecting.'];
    if (verb === 'log') return this.bisecting ? this.bisecting.log.slice() : fail('error: We are not bisecting.');
    const message = (sha) => `[${sha}] ${this.subject(sha)}`;
    // a una rama o a un commit, con las líneas de checkout; un commit sale desprendido
    const back = (to) => {
      const sha = this.resolve(to);
      const was = this.headSha;
      if (sha !== was) this.needClean('checkout');
      const old = this.head.branch;
      const branch = this.branches.has(to);
      this.head = branch ? { branch: to } : { sha };
      const left = !old && was !== sha ? [`Previous HEAD position was ${this.short(was)} ${this.subject(was)}`] : [];
      return [...left, branch ? `${old === to ? 'Already on' : 'Switched to branch'} '${to}'` : `HEAD is now at ${this.short(sha)} ${this.subject(sha)}`];
    };
    if (verb === 'reset') {
      const from = this.bisecting?.from;
      const to = rest[0] ?? from.branch ?? from.sha;
      if (!this.resolve(to)) fail(rest[0] ? `error: '${to}' is not a valid commit` : `error: could not check out original HEAD '${to}'. Try 'git bisect reset <commit>'.`);
      const lines = back(to);
      this.bisecting = null;
      return lines;
    }
    if (verb === 'start') {
      this.needResolved();
      if (!this.headSha) fail('error: bad HEAD - strange symbolic ref');
      // git empieza igual y la fusión o el rebase quedan a medias por debajo; aquí se niega, como switch
      if (this.merging) fail('fatal: cannot switch branch while merging');
      if (this.rebasing) fail('fatal: cannot switch branch while rebasing');
      const revs = rest.map((r) => this.resolve(r) || fail(`fatal: '${r}' does not appear to be a valid revision`));
      // con otro bisect en curso, git vuelve primero a donde empezó ese: desde ahí se leen HEAD y HEAD~n
      const old = this.bisecting?.from;
      const lines = old ? back(old.branch ?? old.sha) : [];
      this.bisecting = { from: old ?? { ...this.head }, bad: revs[0] || null, good: revs.slice(1), skip: [], checked: false, expected: null, log: revs.map((s, i) => `# ${i ? 'good' : 'bad'}: ${message(s)}`) };
      this.bisecting.log.push(['git bisect start', ...rest.map((r) => `'${r}'`)].join(' '));
      try {
        return [...lines, ...this.bisectNext()];
      } catch (e) {
        this.bisecting = null; // como git: un start que no se puede empezar no deja ningún bisect en curso
        throw e;
      }
    }
    if (!this.bisecting) fail('You need to start by "git bisect start"');
    if (verb === 'bad' && rest.length > 1) fail("error: 'git bisect bad' can take only one argument.");
    const b = this.bisecting;
    const revs = (rest.length ? rest : ['HEAD']).map((r) => this.resolve(r) || fail(`error: Bad rev input: ${r}`));
    if (revs.some((sha) => sha !== b.expected)) b.checked = false;
    for (const sha of revs) {
      if (verb === 'bad') b.bad = sha;
      else if (!b[verb].includes(sha)) b[verb].push(sha);
      b.log.push(`# ${verb}: ${message(sha)}`, `git bisect ${verb} ${sha}`);
    }
    return this.bisectNext();
  };

  /** `add <archivo>…` o `add .` prepara los cambios (y los archivos nuevos) para el próximo commit;
   *  `add -u` (`--update`) prepara solo lo cambiado que git ya sigue y deja fuera lo sin seguir;
   *  `add -A` (`--all`) prepara todo, lo cambiado y lo sin seguir: sin rutas es `add .`. */
  Repo.prototype.commands.add = function (args) {
    // una bandera que la práctica no conoce se niega como git, antes de tocar nada: `add -n .` o `add -p` no pueden
    // preparar todo en silencio a quien solo quería mirar la lista o elegir trozos
    const usage = 'usage: add [-u | -A] [-f] [--] <file|.>...';
    for (const a of args) {
      if (a === '--') break;
      if (a.startsWith('--')) {
        if (!['--update', '--all', '--force'].includes(a)) fail(`error: unknown option \`${a.slice(2)}'\n${usage}`);
      } else if (a.length > 1 && a[0] === '-') {
        for (const l of a.slice(1)) if (!'uAf'.includes(l)) fail(`error: unknown switch \`${l}'\n${usage}`);
      }
    }
    // después de `--` todo es ruta, aunque empiece con `-`; las banderas cortas juntas (-Au, -uA) son dos, como en git
    const cut = args.indexOf('--');
    const { flags, rest } = parse((cut < 0 ? args : args.slice(0, cut)).flatMap((a) => (/^-[Auf]{2,}$/.test(a) ? [...a.slice(1)].map((c) => `-${c}`) : [a])));
    if (cut >= 0) rest.push(...args.slice(cut + 1));
    // una carpeta (`build/` o `build`, como la muestra status) vale por los archivos de adentro que la práctica conoce
    const names = [...new Set([...this.work, ...this.untracked, ...this.deleted, ...this.staged.map((x) => x.file)])];
    const force = !!(flags['-f'] || flags['--force']);
    // lo que .gitignore deja fuera, nombrado con todas sus letras, se niega; dentro de una carpeta o de `.` se salta
    const refused = new Set();
    const rules = this.ignoreRules();
    rest.splice(0, rest.length, ...rest.flatMap((f) => {
      const top = force || f === '.' ? null : this.ignoredAt(f.replace(/\/+$/, ''), f.endsWith('/') || names.some((n) => n.startsWith(`${f}/`)));
      if (top && (this.untracked.includes(f) || this.untracked.some((n) => n.startsWith(`${f.replace(/\/+$/, '')}/`)))) {
        refused.add(top);
        return [];
      }
      const dir = `${f.replace(/\/+$/, '')}/`;
      const inside = f === '.' || names.includes(f) ? [] : names.filter((n) => n.startsWith(dir));
      return inside.length ? inside.filter((n) => force || !this.untracked.includes(n) || this.ignoredAt(n, false, null, rules) === null) : [f];
    }));
    if (refused.size) {
      if (rest.length) this.commands.add.call(this, ['--', ...rest]); // lo demás se prepara igual
      fail(`The following paths are ignored by one of your .gitignore files:\n${[...refused].sort().join('\n')}\nhint: Use -f if you really want to add them.\nhint: Turn this message off by running\nhint: "git config advice.addIgnoredFile false"`);
    }
    const update = !!(flags['-u'] || flags['--update']);
    if (flags['-A'] || flags['--all']) {
      if (update) fail("fatal: options '-A' and '-u' cannot be used together");
      if (!rest.length) rest.push('.');
    }
    // add marca resuelto un archivo en conflicto (con su nombre, con . o con -A y -u sin rutas)
    if (this.conflicts.length) {
      const every = rest.includes('.') || (update && !rest.length);
      const fix = every ? [...this.conflicts] : this.conflicts.filter((f) => rest.includes(f));
      for (const f of fix) this.resolveConflict(f);
      if (!every && fix.length) {
        rest.splice(0, rest.length, ...rest.filter((f) => !fix.includes(f)));
        if (!rest.length) return [];
      }
    }
    if (update) {
      // sin rutas, -u toma todo el árbol; con rutas, solo las que git sigue y están cambiadas
      const tracked = new Set([...this.work, ...this.deleted, ...this.staged.filter((s) => !s.isNew).map((s) => s.file)]);
      for (const f of rest) if (f !== '.' && !tracked.has(f) && !this.untracked.includes(f) && !this.staged.some((s) => s.file === f)) fail(`fatal: pathspec '${f}' did not match any files`);
      const every = !rest.length || rest.includes('.');
      for (const f of every ? [...this.deleted] : this.deleted.filter((d) => rest.includes(d))) this.stageDeletion(f);
      const pick = every ? [...this.work] : this.work.filter((w) => rest.includes(w));
      for (const f of pick) {
        this.work = this.work.filter((w) => w !== f);
        const ready = this.staged.find((s) => s.file === f);
        if (ready) {
          delete ready.blob; // cambió: ya no es el de la otra rama
          continue;
        }
        this.staged.push({ file: f, isNew: false });
        this.adds++;
      }
      this.pairMoves();
      return [];
    }
    if (!rest.length) return ['Nothing specified, nothing added.', 'hint: Maybe you wanted to say \'git add .\'?'];
    const all = rest.includes('.');
    const known = new Set([...this.work, ...(force ? this.untracked : this.loose()), ...this.deleted]);
    for (const f of rest) if (f !== '.' && !known.has(f) && !this.staged.some((s) => s.file === f)) fail(`fatal: pathspec '${f}' did not match any files`);
    for (const f of all ? [...known] : rest) {
      // borrado a mano: add (con la ruta, ., o -A) prepara el borrado, como git desde la 2.0
      if (this.deleted.includes(f)) {
        this.stageDeletion(f);
        continue;
      }
      // sacado con rm --cached y todavía en el árbol: add lo vuelve a seguir, como si nada
      const cachedOut = this.staged.findIndex((s) => s.file === f && s.gone && s.cached);
      if (cachedOut >= 0 && this.untracked.includes(f)) {
        this.staged.splice(cachedOut, 1);
        this.untracked = this.untracked.filter((u) => u !== f);
        this.adds++;
        continue;
      }
      // preparado y cambiado otra vez: add vuelve a prepararlo (sale de lo sin preparar)
      const ready = this.staged.find((s) => s.file === f);
      if (ready) {
        if (this.work.includes(f)) delete ready.blob; // cambió: ya no es el de la otra rama
        this.work = this.work.filter((w) => w !== f);
        continue;
      }
      const isNew = this.untracked.includes(f);
      this.work = this.work.filter((w) => w !== f);
      this.untracked = this.untracked.filter((u) => u !== f);
      if (isNew || known.has(f)) {
        this.staged.push({ file: f, isNew });
        this.adds++;
      }
    }
    this.pairMoves();
    return [];
  };

  /** Prepara el borrado de un archivo borrado a mano (lo usan add y git rm). Si era nuevo, sale del índice sin más. */
  Repo.prototype.stageDeletion = function (f) {
    this.deleted = this.deleted.filter((d) => d !== f);
    this.work = this.work.filter((w) => w !== f);
    const i = this.staged.findIndex((s) => s.file === f);
    const was = i < 0 ? null : this.staged.splice(i, 1)[0];
    this.adds++;
    if (was?.isNew) return;
    // el nuevo nombre de un renombre preparado: lo que queda es el borrado del viejo
    if (was?.from) this.staged.push({ file: was.from, gone: true });
    else this.staged.push({ file: f, gone: true });
  };

  const bad = (f) => !/^\.?\w[\w./-]{0,60}$/.test(f) || f.includes('..');

  /** `git rm <archivo>…`: borra archivos que git sigue y prepara el borrado; `--cached` lo saca del índice y lo deja
   *  en el árbol, sin seguir; sin `-f`, se niega como git si el archivo tiene cambios sin commit. */
  Repo.prototype.commands.rm = function (args) {
    const { flags, rest } = parse(args);
    const cached = !!flags['--cached'];
    const force = !!(flags['-f'] || flags['--force']);
    if (!rest.length) fail('usage: git rm [-f | --force] [--cached] <file>...');
    // git rm de un archivo en conflicto lo da por resuelto: borrado
    for (const f of rest) if (this.conflicts.includes(f)) this.solved(f);
    this.conflicts = this.conflicts.filter((f) => !rest.includes(f));
    if (rest.includes('.') && !flags['-r']) fail("fatal: not removing '.' recursively without -r");
    if (!this.headSha) fail('fatal: could not resolve HEAD');
    const files = rest.includes('.') ? [...new Set([...this.inHistory(), ...this.work, ...this.deleted, ...this.staged.filter((s) => !s.gone).map((s) => s.file)])] : rest;
    if (!files.length) fail("fatal: pathspec '.' did not match any files (this practice only knows the files you named with touch, add or commit)");
    for (const f of files) if (bad(f) || !this.tracked(f)) fail(`fatal: pathspec '${f}' did not match any files`);
    if (!force) {
      const indexed = (f) => this.staged.some((s) => s.file === f && !s.gone);
      const both = files.filter((f) => indexed(f) && this.work.includes(f));
      const inIndex = files.filter((f) => indexed(f));
      const local = files.filter((f) => this.work.includes(f));
      const why = (head, list, hint) => fail(`error: ${head}:\n${list.map((f) => `    ${f}`).join('\n')}\n(${hint})`);
      if (cached && both.length) why('the following file has staged content different from both the\nfile and the HEAD', both, 'use -f to force removal');
      if (!cached && inIndex.length) why('the following file has changes staged in the index', inIndex, 'use --cached to keep the file, or -f to force removal');
      if (!cached && local.length) why('the following file has local modifications', local, 'use --cached to keep the file, or -f to force removal');
    }
    for (const f of files) {
      const s = this.staged.find((x) => x.file === f);
      this.stageDeletion(f);
      if (cached && !this.deleted.includes(f)) {
        // --cached: el archivo se queda en el árbol, ahora sin seguir
        if (!this.untracked.includes(f)) this.untracked.push(f);
        const g = this.staged.find((x) => x.gone && x.file === f);
        if (g) g.cached = true;
      }
      if (cached && s?.from) this.work = this.work.filter((w) => w !== f);
    }
    return files.map((f) => `rm '${f}'`);
  };

  /** `git mv <viejo> <nuevo>`: renombra un archivo que git sigue y deja el renombre preparado. */
  Repo.prototype.commands.mv = function (args) {
    const { flags, rest } = parse(args);
    if (rest.length !== 2) fail('usage: git mv [<options>] <source> <destination>');
    const [from, to] = rest;
    const where = `source=${from}, destination=${to}`;
    if (bad(from) || bad(to)) fail(`fatal: bad source, ${where}`);
    if (this.untracked.includes(from)) fail(`fatal: not under version control, ${where}`);
    if (!this.tracked(from) || this.deleted.includes(from)) fail(`fatal: bad source, ${where}`);
    if (this.conflicts.includes(from)) fail(`fatal: conflicted, ${where}`);
    if (from === to || (this.exists(to) && !(flags['-f'] || flags['--force']))) fail(`fatal: destination exists, ${where}`);
    // -f pisa el destino: lo que hubiera ahí deja de contar
    this.untracked = this.untracked.filter((u) => u !== to);
    if (this.conflicts.includes(to)) this.solved(to);
    this.conflicts = this.conflicts.filter((c) => c !== to);
    this.work = this.work.filter((w) => w !== to);
    this.staged = this.staged.filter((s) => s.file !== to);
    const s = this.staged.find((x) => x.file === from);
    if (s?.from === to) this.staged = this.staged.filter((x) => x !== s); // de vuelta a su nombre: nada que preparar
    else if (s?.isNew || s?.from) s.file = to;
    else {
      this.staged = this.staged.filter((x) => x !== s);
      this.staged.push({ file: to, from });
    }
    // un archivo cambiado se lleva sus cambios sin preparar al nombre nuevo
    if (this.work.includes(from)) this.work = this.work.map((w) => (w === from ? to : w));
    this.adds++;
    return [];
  };

  /* ---------- worktree ---------- */

  /** La ruta completa de lo que se escribió, desde el árbol en que se está: `../fix`, `.` o entera. */
  function resolvePath(from, arg) {
    const parts = arg[0] === '/' ? [] : from.split('/').filter(Boolean);
    for (const p of arg.split('/')) {
      if (p === '..') parts.pop();
      else if (p && p !== '.') parts.push(p);
    }
    return `/${parts.join('/')}`;
  }

  const baseName = (path) => path.slice(path.lastIndexOf('/') + 1);

  /** El árbol que nombra ese argumento: por su ruta o, como en git, por el final de ella (`fix` es `../fix`). */
  function findTree(repo, arg) {
    const path = resolvePath(repo.here, arg);
    return repo.trees.find((w) => w.path === path) ?? repo.trees.find((w) => /^[\w.-]+$/.test(arg) && baseName(w.path) === arg);
  }

  /** Los demás árboles van a un lado del proyecto: la práctica no tiene más carpetas. */
  function siblingPath(repo, arg) {
    const path = resolvePath(repo.here, arg);
    if (!path.startsWith(`${HOME}/`) || !/^[\w][\w.-]{0,60}$/.test(baseName(path)) || path !== `${HOME}/${baseName(path)}`) {
      fail('fatal: this practice keeps every working tree beside the project: use a path like ../fix');
    }
    return path;
  }

  const WORKTREE = {
    add(args) {
      const { flags, rest } = parse(args, ['-b']);
      const detach = !!(flags['--detach'] || flags['-d']);
      if (!rest.length || rest.length > 2) fail(`usage: ${OPTIONS.worktree.usage}`);
      if (detach && '-b' in flags) fail("fatal: options '-b', '-B', and '--detach' cannot be used together");
      const [where, ref] = rest;
      const path = siblingPath(this, where);
      const start = ref ?? 'HEAD';
      // sin decir cuál, la rama con el nombre de la carpeta: si ya existe se saca, y si no, se crea aquí
      const follows = ref && !('-b' in flags) && !detach && !this.branches.has(ref) && this.remote && this.tracking.has(ref) && !this.resolve(ref);
      const fresh = '-b' in flags ? flags['-b'] : follows ? ref : !ref && !detach && !this.branches.has(baseName(path)) ? baseName(path) : null;
      const branch = fresh ?? (detach ? null : ref ? (this.branches.has(ref) ? ref : null) : baseName(path));
      const sha = follows ? this.tracking.get(ref) : branch && !fresh ? this.branches.get(branch) : this.resolve(start);
      if (!sha) fail(`fatal: invalid reference: ${start}`);
      const out = [fresh ? `Preparing worktree (new branch '${fresh}')` : branch ? `Preparing worktree (checking out '${branch}')` : `Preparing worktree (detached HEAD ${this.short(sha)})`];
      const stop = (msg) => fail([...out, msg].join('\n'));
      if (fresh !== null) {
        if (!validName(fresh)) stop(`fatal: '${fresh}' is not a valid branch name`);
        if (this.branches.has(fresh)) stop(`fatal: a branch named '${fresh}' already exists`);
        // como git: la rama se crea antes de mirar la carpeta, y se queda aunque lo que sigue falle
        this.branches.set(fresh, sha);
        if (follows) {
          this.upstream.set(ref, ref);
          out.push(`branch '${ref}' set up to track '${this.remote.name}/${ref}'.`);
        } else out.push(...this.follow(fresh, ref));
      }
      const old = this.trees.find((w) => w.path === path);
      if (old && !old.gone) stop(`fatal: '${where}' already exists`);
      const force = flags['-f'] || flags['--force'];
      if (old && !force) stop(`fatal: '${where}' is a missing but already registered worktree;\nuse 'add -f' to override, or 'prune' or 'remove' to clear`);
      // con -f, git deja la misma rama en dos árboles
      if (branch && !force) {
        const other = this.trees.find((w) => w !== old && this.ownOf(w).head.branch === branch)?.path ?? (this.usedElsewhere(branch) !== path ? this.usedElsewhere(branch) : null);
        const mine = this.rebasing?.branch === branch || this.bisecting?.from.branch === branch ? this.here : null;
        if (other || mine) stop(`fatal: '${branch}' is already used by worktree at '${other || mine}'`);
      }
      const state = Object.fromEntries(TREE_KEYS.map((k) => [k, clone(BLANK[k])]));
      state.head = branch ? { branch } : { sha };
      state.reflog = [{ sha, msg: 'reset: moving to HEAD' }];
      this.trees = [...this.trees.filter((w) => w !== old), { path, state }];
      return flags['-q'] || flags['--quiet'] ? [] : [...out, `HEAD is now at ${this.short(sha)} ${this.subject(sha)}`];
    },

    list(args) {
      const { flags, rest } = parse(args);
      if (rest.length || Object.keys(flags).some((f) => !['-v', '--verbose'].includes(f))) fail(`usage: ${OPTIONS.worktree.usage}`);
      const [main, ...others] = this.trees;
      const width = Math.max(...this.trees.map((w) => w.path.length));
      return [main, ...others.sort((a, b) => (a.path < b.path ? -1 : 1))].map((w) => {
        const { branch, sha } = this.ownOf(w).head;
        const tip = branch ? this.branches.get(branch) : sha;
        return `${w.path.padEnd(width)}  ${tip ? this.short(tip) : '0000000'} ${branch ? `[${branch}]` : '(detached HEAD)'}${w.gone ? ' prunable' : ''}`;
      });
    },

    remove(args) {
      const { flags, rest } = parse(args);
      if (rest.length !== 1) fail(`usage: ${OPTIONS.worktree.usage}`);
      const [arg] = rest;
      const tree = findTree(this, arg);
      if (!tree) fail(`fatal: '${arg}' is not a working tree`);
      if (tree === this.trees[0]) fail(`fatal: '${arg}' is a main working tree`);
      const own = this.ownOf(tree);
      const there = Object.assign(Object.create(Repo.prototype), this, own); // lo que ignora es cosa del .gitignore de ese árbol, no del de aquí
      // una fusión o un cherry-pick a medias tienen sus cambios preparados, aunque aquí no se anoten como archivos
      const dirty = !tree.gone && (own.merging || own.picking || ['work', 'staged', 'deleted', 'conflicts'].some((k) => own[k].length) || there.loose().length);
      if (dirty && !flags['-f'] && !flags['--force']) fail(`fatal: '${arg}' contains modified or untracked files, use --force to delete it`);
      // git lo borra igual y deja la terminal en una carpeta que ya no existe
      if (tree.path === this.here) fail(`fatal: you are inside '${tree.path}': in this practice, leave it first (cd ../${baseName(this.trees[0].path)})`);
      this.forget([tree]);
      return [];
    },

    prune(args) {
      const { flags, rest } = parse(args);
      if (rest.length) fail(`usage: ${OPTIONS.worktree.usage}`);
      const dry = flags['-n'] || flags['--dry-run'];
      const gone = this.trees.filter((w) => w.gone);
      if (!dry) this.forget(gone);
      return dry || flags['-v'] || flags['--verbose'] ? gone.map((w) => `Removing worktrees/${baseName(w.path)}: gitdir file points to non-existent location`) : [];
    },
  };

  /** Un árbol recién sacado: nada a medias. */
  const BLANK = { head: null, work: [], staged: [], deleted: [], moved: new Map(), untracked: [], rules: [], merging: null, squash: null, conflicts: [], picking: null, rebasing: null, bisecting: null, reflog: [] };

  /** `git worktree`: otra carpeta con otra rama fuera, sin tocar lo que hay en esta. */
  Repo.prototype.commands.worktree = function (args) {
    const [verb, ...rest] = args;
    if (!verb) fail(`error: need a subcommand\nusage: ${OPTIONS.worktree.usage}`);
    if (['lock', 'unlock', 'move', 'repair'].includes(verb)) fail(`error: this practice does not have worktree ${verb}\nusage: ${OPTIONS.worktree.usage}`);
    if (!Object.hasOwn(WORKTREE, verb)) fail(`error: unknown subcommand: \`${verb}'\nusage: ${OPTIONS.worktree.usage}`);
    return WORKTREE[verb].call(this, rest);
  };

  /** rm y mv de la terminal (sin git delante): cambian el árbol y nada más; git los ve como borrado y archivo nuevo. */
  const SHELL = {
    /** `echo "texto" >> archivo`: agrega una línea (o, con `>`, deja solo esa). La práctica guarda el contenido de .gitignore y de
        ningún otro: los demás solo quedan cambiados. */
    echo(args) {
      const at = args.findIndex((a) => /^>>?/.test(a));
      if (at < 0) return [args.join(' ')];
      const [, op, stuck] = /^(>>?)(.*)$/.exec(args[at]);
      const [file, ...more] = [...(stuck ? [stuck] : []), ...args.slice(at + 1)];
      if (!file || more.length) fail('usage: echo "<text>" >> <file>');
      if (bad(file)) fail(`echo: ${file}: No such file or directory`);
      const text = args.slice(0, at).join(' ');
      const now = op === '>>' && file === IGNORE ? this.ignoreLines().slice() : [];
      this.commands.touch.call(this, this.exists(file) || this.deleted.includes(file) ? [file] : ['--new', file]);
      if (file === IGNORE) this.rules = [...now, text];
      return [];
    },
    cat(args) {
      if (args.length !== 1) fail('usage: cat .gitignore');
      if (!this.exists(args[0])) fail(`cat: ${args[0]}: No such file or directory`);
      if (args[0] !== IGNORE) fail(`cat: ${args[0]}: this practice only keeps what .gitignore says, not the content of other files`);
      return this.ignoreLines();
    },
    /** Las pruebas del proyecto simulado: fallan en los commits que traen el que las rompió. Dicen si marcar good o bad. */
    npm(args) {
      if (args.length !== 1 || !['test', 't'].includes(args[0])) fail("npm: only 'npm test' works in this practice repo");
      if (!this.headSha) fail('npm error Missing script: "test"');
      if (this.bug && this.isAncestor(this.bug, this.headSha)) fail('FAIL  login keeps the session\nTests: 1 failed, 11 passed, 12 total');
      return ['PASS  login keeps the session', 'Tests: 12 passed, 12 total'];
    },
    /** Va a otro árbol de trabajo: es la única carpeta a la que se puede ir. */
    cd(args) {
      const [to, ...more] = args;
      if (more.length) fail('cd: too many arguments');
      if (!to || to === '~') fail(`cd: this practice only goes from one working tree to another: cd ../${baseName(this.trees[0].path)}`);
      if (to === '-' && !this.back) fail('cd: OLDPWD not set');
      const path = to === '-' ? this.back : resolvePath(this.here, to);
      const tree = this.trees.find((w) => w.path === path && !w.gone);
      if (!tree) fail(path === HOME ? 'cd: this practice only goes from one working tree to another (see worktree list)' : `cd: ${to}: No such file or directory`);
      this.enter(tree);
      return to === '-' ? [path] : []; // como la terminal, que dice a dónde volvió
    },
    rm(args) {
      const { flags, rest } = parse(args);
      if (!rest.length) fail('rm: missing operand');
      for (const f of rest) {
        const tree = f.includes('/') && this.trees.find((w) => w.path === resolvePath(this.here, f) && !w.gone);
        if (tree) {
          // la carpeta de otro árbol, borrada a mano: git lo sigue anotando hasta un worktree prune
          if (!['-r', '-R', '--recursive'].some((o) => flags[o])) fail(`rm: cannot remove '${f}': Is a directory`);
          if (tree === this.trees[0] || tree.path === this.here) fail(`rm: refusing to remove '${f}': in this practice, only another working tree can go`);
          tree.gone = true;
          continue;
        }
        if (bad(f)) fail(`rm: cannot remove '${f}': No such file or directory`);
        if (this.untracked.includes(f)) {
          this.untracked = this.untracked.filter((u) => u !== f);
          continue;
        }
        if (!this.tracked(f) || this.deleted.includes(f)) fail(`rm: cannot remove '${f}': No such file or directory`);
        this.work = this.work.filter((w) => w !== f);
        this.deleted.push(f);
      }
      return [];
    },
    mv(args) {
      const { rest } = parse(args);
      if (rest.length !== 2) fail('mv: missing destination file operand');
      const [from, to] = rest;
      if (bad(to)) fail(`mv: cannot move '${from}' to '${to}': No such file or directory`);
      const there = bad(from) ? false : this.untracked.includes(from) || (this.tracked(from) && !this.deleted.includes(from));
      if (!there) fail(`mv: cannot stat '${from}': No such file or directory`);
      if (from === to) fail(`mv: '${from}' and '${to}' are the same file`);
      if (this.exists(to)) fail(`mv: refusing to overwrite '${to}' in this practice (it already exists)`);
      if (this.untracked.includes(from) && this.deleted.includes(to)) {
        // de vuelta a un nombre que git sigue: el archivo vuelve a existir (cambiado, salvo que sea el mismo mv deshecho)
        this.untracked = this.untracked.filter((u) => u !== from);
        this.deleted = this.deleted.filter((d) => d !== to);
        if (this.moved.get(from) !== to && !this.work.includes(to)) this.work.push(to);
        this.moved.delete(from);
        return [];
      }
      if (this.untracked.includes(from)) {
        this.untracked = this.untracked.map((u) => (u === from ? to : u));
        return [];
      }
      this.work = this.work.filter((w) => w !== from);
      this.deleted.push(from);
      this.untracked.push(to);
      this.moved.set(to, from);
      return [];
    },
  };

  /** Un patrón de git: `*` y `?` (con `slash`, también cruzan carpetas, como en una ruta de git). Sin expresión regular: un patrón con
      varios `*` contra un nombre largo la dejaba probando combinaciones por minutos, y un enlace ?practice= puede traerlo. */
  function globRe(pat, slash) {
    if (slash) return { test: (s) => wild(pat, s) };
    const parts = pat.split('/'); // sin cruzar carpetas, cada tramo del patrón va con el suyo
    return {
      test: (s) => {
        const own = s.split('/');
        return own.length === parts.length && parts.every((p, i) => wild(p, own[i]));
      },
    };
  }

  /** ¿El patrón `p` cubre `s` entera? Al fallar solo retrocede hasta el último `*`: cuesta a lo más |p| × |s|. */
  function wild(p, s) {
    let i = 0, j = 0, star = -1, at = 0;
    while (i < s.length) {
      if (p[j] === '*') {
        star = j++;
        at = i;
      } else if (j < p.length && (p[j] === '?' || p[j] === s[i])) {
        i++;
        j++;
      } else if (star >= 0) {
        j = star + 1;
        i = ++at;
      } else return false;
    }
    while (p[j] === '*') j++;
    return j === p.length;
  }

  /** Si una ruta de `clean` (un archivo, una carpeta, `.` o un patrón con `*`) alcanza al archivo. */
  function pathMatch(pat, f) {
    const p = pat.replace(/^\.\//, '').replace(/\/+$/, '');
    if (p === '.' || p === '' || f === p || f.startsWith(`${p}/`)) return true;
    return /[*?]/.test(p) && globRe(p, true).test(f);
  }

  /** Una línea de .gitignore: { test, whole, dir, not, line, n }, o null si está vacía o es un comentario. Sin `/` al principio
      o en medio vale para cualquier parte de la ruta; con ella (`whole`), desde donde está el archivo. */
  function ignoreRule(raw, n) {
    const line = raw.replace(/(\\ )? +$/, '$1'); // los espacios del final no cuentan, salvo con \ delante
    if (!line || line[0] === '#') return null;
    const not = line[0] === '!';
    let p = not ? line.slice(1) : line;
    const dir = p.endsWith('/');
    if (dir) p = p.slice(0, -1);
    if (!p) return null;
    const whole = p.includes('/');
    if (p[0] === '/') p = p.slice(1);
    // las piezas del patrón, en orden: cada una lleva todas las posiciones alcanzadas a las siguientes, en una pasada del nombre
    // (así, aunque tenga muchos asteriscos, el costo es el largo del patrón por el del nombre: un ejercicio compartido trae sus
    // propias líneas). `at` y lo que devuelve: una casilla por posición, y repetir una pieza de asteriscos no cambia nada
    const steps = [];
    const one = (ok) => steps.push((s, at) => [false, ...s.map((x, k) => !!at[k] && x !== '/' && ok(x))]);
    const deep = (s, at) => {
      let seen = false;
      return [at[0], ...s.map((x, k) => (seen ||= at[k]) && x === '/' || at[k + 1])];
    };
    const star = (s, at) => {
      let on = at[0];
      return [on, ...s.map((x, k) => (on = (on && x !== '/') || at[k + 1]))];
    };
    const wild = (step) => steps[steps.length - 1] !== step && steps.push(step);
    for (let i = 0; i < p.length; i++) {
      const c = p[i];
      const end = c === '[' ? p.indexOf(']', i + (p[i + 1] === '!' || p[i + 1] === '^' ? 3 : 2)) : -1;
      if (whole && p.startsWith('**/', i) && (i === 0 || p[i - 1] === '/')) {
        wild(deep);
        i += 2;
      } else if (whole && i > 0 && p[i - 1] === '/' && p.slice(i) === '**') {
        steps.push((s, at) => s.map(() => false).concat(at.slice(0, -1).some(Boolean)));
        i++;
      } else if (c === '*') wild(star);
      else if (c === '?') one(() => true);
      else if (end > 0) {
        const ok = charClass(p.slice(i + 1, end));
        one(ok);
        i = end;
      } else if (c === '/') steps.push((s, at) => [false, ...s.map((x, k) => !!at[k] && x === '/')]);
      else {
        const want = c === '\\' && i + 1 < p.length ? p[++i] : c;
        one((x) => x === want);
      }
    }
    const test = (name) => {
      const s = name.split('');
      let at = [true, ...s.map(() => false)];
      for (const step of steps) at = step(s, at);
      return !!at[s.length];
    };
    return { test, whole, dir, not, line, n };
  }

  /** Los caracteres de `[abc]`, `[a-z]` o `[!0-9]`: una función que dice si uno está. */
  function charClass(body) {
    const not = body[0] === '!' || body[0] === '^';
    const list = not ? body.slice(1) : body;
    const ranges = [];
    for (let i = 0; i < list.length; i++) {
      if (list[i] === '\\' && i + 1 < list.length) i++;
      if (list[i + 1] === '-' && i + 2 < list.length) {
        ranges.push([list[i], list[i + 2]]);
        i += 2;
      } else ranges.push([list[i], list[i]]);
    }
    return (c) => ranges.some(([a, b]) => c >= a && c <= b) !== not;
  }

  /** Si un `-e <patrón>` (como una línea de .gitignore) deja fuera al archivo: sin `/`, vale para cualquier parte de la ruta. */
  function excluded(pat, f) {
    const p = pat.replace(/\/+$/, '');
    if (!p) return false;
    if (p.replace(/^\//, '').includes('/')) {
      const full = p.replace(/^\//, '');
      return globRe(full, false).test(f) || f.startsWith(`${full}/`);
    }
    const re = globRe(p, false);
    return f.split('/').some((part) => re.test(part));
  }

  /** Los archivos que la práctica sabe seguidos: en la historia, cambiados, borrados o preparados (con el nombre viejo de un renombre). */
  Repo.prototype.knownNames = function () {
    return [...this.inHistory(), ...this.work, ...this.deleted, ...this.staged.map((s) => s.file), ...this.staged.filter((s) => s.from).map((s) => s.from)];
  };

  /** Si una ruta de `diff` sin `--` delante alcanza un archivo que la práctica conoce (seguido o sin seguir; `.` siempre):
      si no, git la toma por una revisión que no existe. */
  Repo.prototype.diffKnown = function (p) {
    if (pathMatch(p, '')) return true;
    return [...this.knownNames(), ...this.untracked].some((f) => pathMatch(p, f));
  };

  /** La carpeta más alta del archivo sin seguir en la que git no sigue nada (`build/`), o null: status la muestra entera y `clean` la pide con `-d`. */
  Repo.prototype.untrackedDir = function (f, also = []) {
    const known = [...this.knownNames(), ...also];
    const parts = f.split('/');
    for (let i = 1; i < parts.length; i++) {
      const dir = `${parts.slice(0, i).join('/')}/`;
      if (!known.some((k) => k.startsWith(dir))) return dir;
    }
    return null;
  };

  /** `check-ignore [-v] <ruta>…`: de esas rutas, las que .gitignore deja fuera y, con -v, por qué línea. Lo que git ya sigue
      no sale aunque una línea lo nombre: .gitignore no lo toca. */
  Repo.prototype.commands['check-ignore'] = function (args) {
    const { flags, rest } = parse(args);
    if (!rest.length) fail('fatal: no path specified');
    const verbose = flags['-v'] || flags['--verbose'];
    const known = this.knownNames();
    const out = [];
    for (const path of rest) {
      const f = path.replace(/^\.\//, '').replace(/\/+$/, '');
      const inside = (n) => n.startsWith(`${f}/`);
      if (this.exists(f) && !this.untracked.includes(f) && !this.staged.some((s) => s.file === f && s.gone)) continue;
      if (known.some(inside)) continue;
      const why = {};
      const top = this.ignoredAt(f, path.endsWith('/') || this.untracked.some(inside), why);
      if (verbose ? why.n : top) out.push(verbose ? `${IGNORE}:${why.n}:${why.line}\t${path}` : path);
    }
    return flags['-q'] || flags['--quiet'] ? [] : out;
  };

  /** `clean -n` lista lo que borraría y `clean -f` lo borra: solo archivos sin seguir, nunca lo preparado ni lo cambiado.
      Admite rutas y patrones (`clean -f '*.tmp'`), `-d` para las carpetas que git no sigue, `-e <patrón>` para dejar
      algo fuera, `-q`, `-x` (también lo ignorado), `-X` (solo lo ignorado) y las banderas juntas (`-fd`, `-nd`). */
  Repo.prototype.commands.clean = function (args) {
    const flags = new Set();
    const keep = [];
    const paths = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '--') {
        paths.push(...args.slice(i + 1));
        break;
      }
      if (a === '-e' || a === '--exclude') {
        if (i + 1 >= args.length) fail(`error: switch \`${a === '-e' ? 'e' : 'exclude'}' requires a value`);
        keep.push(args[++i]);
      } else if (a.startsWith('--exclude=')) keep.push(a.slice(10));
      else if (a.startsWith('--')) {
        const long = { '--force': 'f', '--dry-run': 'n', '--quiet': 'q', '--interactive': 'i' }[a];
        if (!long) fail(`error: unknown option \`${a.slice(2)}'`);
        flags.add(long);
      } else if (a.length > 1 && a[0] === '-') {
        const letters = a.slice(1);
        for (let k = 0; k < letters.length; k++) {
          const l = letters[k];
          if (l === 'e') {
            // -e pegado a su patrón (`-e*.log`) o al final del grupo (`-fe nuevo.js`)
            const rest = letters.slice(k + 1);
            if (rest) keep.push(rest);
            else if (i + 1 < args.length) keep.push(args[++i]);
            else fail("error: switch `e' requires a value");
            break;
          }
          if (!'fndqxXi'.includes(l)) fail(`error: unknown switch \`${l}'`);
          flags.add(l);
        }
      } else paths.push(a);
    }
    if (flags.has('i')) fail('error: interactive clean (-i) is not available in this practice; use clean -n to see the list and clean -f to remove it');
    if (flags.has('x') && flags.has('X')) fail('fatal: -x and -X cannot be used together');
    const dry = flags.has('n');
    if (!dry && !flags.has('f')) fail('fatal: clean.requireForce defaults to true and neither -i, -n, nor -f given; refusing to clean');
    // sin -x, lo que ignora .gitignore se queda; con -X se va solo eso
    const rules = this.ignoreRules();
    const ignored = (f) => this.ignoredAt(f, false, null, rules) !== null;
    const reach = flags.has('x') ? () => true : flags.has('X') ? ignored : (f) => !ignored(f);
    const pick = this.untracked.filter((f) => reach(f) && (!paths.length || paths.some((p) => pathMatch(p, f))) && !keep.some((p) => excluded(p, f)));
    // sin rutas, lo que vive en una carpeta que git no sigue necesita -d, y la carpeta se borra entera (si nada suyo queda fuera)
    const dirs = new Map();
    const files = [];
    for (const f of pick) {
      const dir = this.untrackedDir(f, flags.has('X') ? this.loose() : []);
      // sin rutas, la carpeta sin seguir pide -d; con una ruta que la cubre entera (`clean -f build`), se borra como carpeta
      const covered = dir && paths.some((p) => pathMatch(p, dir.slice(0, -1)));
      if (!dir || (paths.length && !covered)) files.push(f);
      else if (paths.length || flags.has('d')) dirs.set(dir, [...(dirs.get(dir) || []), f]);
    }
    const lines = [];
    const gone = [...files, ...[...dirs.values()].flat()];
    const stay = this.untracked.filter((f) => !gone.includes(f)); // la carpeta de algo que se queda no se borra
    for (const list of dirs.values()) lines.push(...new Set(list.map((f) => this.untrackedDir(f, stay) || f)));
    const shown = [...files, ...lines].sort();
    if (dry) return shown.map((f) => `Would remove ${f}`);
    this.untracked = this.untracked.filter((f) => !gone.includes(f));
    if (gone.length) this.cleans++;
    return flags.has('q') ? [] : shown.map((f) => `Removing ${f}`);
  };

  /** `restore <archivo>…` o `restore .` deja los archivos como en HEAD: tira los cambios sin commit de esos archivos. */
  Repo.prototype.commands.restore = function (args) {
    const { flags, rest } = parse(args, ['-s', '--source']);
    const staged = !!(flags['--staged'] || flags['-S']);
    const source = flags['--source'] ?? flags['-s'];
    const from = source == null ? this.headSha : this.resolve(source);
    if (!from) fail(`fatal: could not resolve ${source ?? 'HEAD'}`);
    if (source != null && from !== this.headSha && (staged || rest.includes('.'))) fail('fatal: restore --source takes file names in this practice, without --staged or .');
    if (!rest.length) fail('fatal: you must specify path(s) to restore');
    if (!this.headSha) fail('fatal: could not resolve HEAD');
    for (const f of rest) {
      if (f !== '.' && (!/^\.?\w[\w./-]{0,60}$/.test(f) || f.includes('..'))) fail(`error: pathspec '${f}' did not match any file(s) known to git`);
    }
    if (staged) {
      // restore --staged: lo preparado vuelve a su sitio, sin tocar los archivos
      const known = new Set(this.staged.map((x) => x.file));
      for (const f of this.conflicts) known.add(f);
      for (const f of rest) if (f !== '.' && !known.has(f)) fail(`error: pathspec '${f}' did not match any file(s) known to git`);
      // uno en conflicto deja de estarlo y queda cambiado sin preparar, con las marcas dentro
      const freed = this.conflicts.filter((f) => rest.includes('.') || rest.includes(f));
      this.conflicts = this.conflicts.filter((f) => !freed.includes(f));
      this.unstage(rest.includes('.') ? [...known] : rest);
      for (const f of freed) if (!this.work.includes(f) && !this.deleted.includes(f)) this.work.push(f);
      return [];
    }
    if (from !== this.headSha) {
      // otra fuente que HEAD: los archivos quedan distintos de HEAD, o sea cambiados sin commit
      // (uno en conflicto sigue en conflicto)
      for (const f of rest) if (f !== '.' && !this.work.includes(f) && !this.conflicts.includes(f)) this.work.push(f);
      return [];
    }
    const stuck = this.conflicts.filter((f) => rest.includes('.') || rest.includes(f));
    if (stuck.length && source == null) fail(stuck.map((f) => `error: path '${f}' is unmerged`).join('\n'));
    this.work = rest.includes('.') ? [] : this.work.filter((f) => !rest.includes(f));
    // un archivo borrado a mano vuelve, como estaba en HEAD
    this.deleted = rest.includes('.') ? [] : this.deleted.filter((f) => !rest.includes(f));
    return [];
  };

  /* ---------- ejercicios ---------- */

  /* ---------- el remoto simulado ---------- */

  /** Sin remoto (un repo vacío, un ensayo sobre un repo real) push y fetch fallan como git sin `origin`. */
  Repo.prototype.needRemote = function (name, verb) {
    if (!this.remote) {
      fail(verb === 'push'
        ? 'fatal: No configured push destination.\nThis practice repository has no remote to push to.'
        : 'fatal: No remote repository specified.  Please, specify either a URL or a\nremote name from which new revisions should be fetched.');
    }
    if (name != null && name !== this.remote.name) fail(`fatal: '${name}' does not appear to be a git repository\nfatal: Could not read from remote repository.`);
  };

  /** Una línea de la tabla de push y fetch: «   a1b2c3d..e4f5a6b  main -> origin/main». */
  function refLine(from, to, src, dst, short) {
    if (!from) return ` * [new branch]      ${src} -> ${dst}`;
    if (to === null) return ` - [deleted]         ${dst}`;
    return `   ${short(from)}..${short(to)}  ${src} -> ${dst}`;
  }

  /** `push [-u] [-f] [origin [<rama>]]`: sube la rama (la actual sin nombre) al remoto, si solo avanza o con -f. */
  Repo.prototype.commands.push = function (args) {
    const { flags, rest } = parse(args);
    for (const f of Object.keys(flags)) if (!['-u', '--set-upstream', '-f', '--force', '-d', '--delete'].includes(f)) fail(`error: unknown option '${f.replace(/^-+/, '')}'\nusage: push [-u] [-f] [-d] [origin [<branch>]]`);
    if (rest.length > 2) fail('fatal: this practice pushes one branch at a time: push [origin [<branch>]]');
    const [remote, ref] = rest;
    this.needRemote(remote, 'push');
    if (flags['-d'] || flags['--delete']) {
      if (!ref) fail('fatal: --delete doesn\'t make sense without any refs');
      return this.deleteRemote(ref);
    }
    if (ref && /^:[^:]+$/.test(ref)) return this.deleteRemote(ref.slice(1));
    if (ref && ref.includes(':')) fail(`fatal: this practice pushes branches by name, without refspecs: push origin <branch>`);
    const branch = ref ?? this.head.branch;
    if (!branch) fail('fatal: You are not currently on a branch.\nTo push the history leading to the current (detached HEAD)\nstate now, use\n\n    git push origin HEAD:<name-of-remote-branch>');
    if (!this.branches.has(branch) || !this.branches.get(branch)) fail(`error: src refspec ${branch} does not match any\nerror: failed to push some refs to '${this.remote.name}'`);
    const setUp = !!(flags['-u'] || flags['--set-upstream']);
    // sin nombre y sin rama de seguimiento, git (push.default=simple) no adivina a dónde subirla
    if (!remote && !setUp && !this.upstream.has(branch)) fail(`fatal: The current branch ${branch} has no upstream branch.\nTo push the current branch and set the remote as upstream, use\n\n    git push --set-upstream ${this.remote.name} ${branch}`);
    // como git (push.default=simple): sin decir a dónde, la rama que se sigue tiene que llamarse igual
    if (!remote && this.upstream.has(branch) && this.upstream.get(branch) !== branch) fail(`fatal: The upstream branch of your current branch does not match\nthe name of your current branch.  To push to the branch of the same name\non the remote, use\n\n    git push ${this.remote.name} ${branch}`);
    const dst = branch;
    const ours = this.branches.get(branch);
    const theirs = this.remote.branches.get(dst) ?? null;
    const out = [];
    const track = () => {
      if (!setUp) return;
      this.upstream.set(branch, dst);
      out.push(`branch '${branch}' set up to track '${this.remote.name}/${dst}'.`);
    };
    if (theirs === ours) {
      this.tracking.set(dst, ours);
      track();
      return ['Everything up-to-date', ...out];
    }
    const force = !!(flags['-f'] || flags['--force']);
    if (theirs && !this.isAncestor(theirs, ours) && !force) {
      // «fetch first» si el remoto tiene commits que aquí no se conocen; «non-fast-forward» si se conocen pero faltan en la rama
      const known = this.tracking.get(dst) === theirs;
      fail([
        `To ${this.remote.name}`,
        ` ! [rejected]        ${branch} -> ${dst} (${known ? 'non-fast-forward' : 'fetch first'})`,
        `error: failed to push some refs to '${this.remote.name}'`,
        known
          ? `hint: Updates were rejected because the tip of your current branch is behind\nhint: its remote counterpart. Integrate the remote changes (e.g. 'merge ${this.remote.name}/${dst}')\nhint: before pushing again.`
          : `hint: Updates were rejected because the remote contains work that you do not\nhint: have locally. Use 'fetch' to bring it, then 'merge' or 'rebase' it,\nhint: before pushing again.`,
      ].join('\n'));
    }
    const forced = theirs && !this.isAncestor(theirs, ours);
    this.remote.branches.set(dst, ours);
    this.tracking.set(dst, ours);
    out.unshift(`To ${this.remote.name}`, forced ? ` + ${this.short(theirs)}...${this.short(ours)} ${branch} -> ${dst} (forced update)` : refLine(theirs, ours, branch, dst, (x) => this.short(x)));
    track();
    return out;
  };

  /** `push origin --delete <rama>` (o `-d`, o `origin :<rama>`): la borra del remoto y olvida su origin/<rama>;
      la rama propia y lo que sigue quedan («the upstream is gone»). La rama por defecto no se borra, como en GitHub. */
  Repo.prototype.deleteRemote = function (name) {
    if (!this.remote.branches.has(name)) fail(`error: unable to delete '${name}': remote ref does not exist\nerror: failed to push some refs to '${this.remote.name}'`);
    if (name === this.defaultBranch) fail(`To ${this.remote.name}\n ! [remote rejected] ${name} (refusing to delete the current branch: refs/heads/${name})\nerror: failed to push some refs to '${this.remote.name}'`);
    this.remote.branches.delete(name);
    this.tracking.delete(name);
    return [`To ${this.remote.name}`, refLine('x', null, name, name, (x) => x)];
  };

  /** `fetch [origin] [--prune]`: copia lo que tiene el remoto en las ramas de seguimiento (origin/<rama>); no mueve
      las propias. Con --prune (-p) quita las origin/<rama> de las ramas que ya no están en el remoto. */
  Repo.prototype.commands.fetch = function (args) {
    const { flags, rest } = parse(args);
    for (const f of Object.keys(flags)) if (!['--all', '-v', '--verbose', '-p', '--prune'].includes(f)) fail(`error: unknown option '${f.replace(/^-+/, '')}'\nusage: fetch [origin] [--prune]`);
    if (rest.length > 1) fail('fatal: this practice fetches whole remotes: fetch [origin] [--prune]');
    this.needRemote(rest[0], 'fetch');
    const lines = [];
    if (flags['-p'] || flags['--prune']) {
      for (const name of [...this.tracking.keys()].sort()) {
        if (this.remote.branches.has(name)) continue;
        lines.push(` - [deleted]         (none)     -> ${this.remote.name}/${name}`);
        this.tracking.delete(name);
      }
    }
    for (const [name, sha] of [...this.remote.branches].sort(([a], [b]) => (a < b ? -1 : 1))) {
      const had = this.tracking.get(name) ?? null;
      if (had === sha) continue;
      const forced = had && !this.isAncestor(had, sha);
      lines.push(forced ? ` + ${this.short(had)}...${this.short(sha)} ${name} -> ${this.remote.name}/${name}  (forced update)` : refLine(had, sha, name, `${this.remote.name}/${name}`, (x) => this.short(x)));
      this.tracking.set(name, sha);
    }
    return lines.length ? [`From ${this.remote.name}`, ...lines] : [];
  };

  /** `pull [--rebase|--no-rebase|--ff-only] [origin [<rama>]]`: fetch y después trae a la rama actual la que sigue
      (o la que se nombra): avanza rápido si puede; si divergieron, como git desde 2.33, pide merge o rebase. */
  Repo.prototype.commands.pull = function (args) {
    const { flags, rest } = parse(args);
    const known = ['--rebase', '-r', '--no-rebase', '--ff-only', '--ff', '--no-ff'];
    for (const f of Object.keys(flags)) if (!known.includes(f)) fail(`error: unknown option '${f.replace(/^-+/, '')}'\nusage: pull [--rebase | --no-rebase | --ff-only] [origin [<branch>]]`);
    if (rest.length > 2) fail('fatal: this practice pulls one branch at a time: pull [origin [<branch>]]');
    const [remote, ref] = rest;
    this.needRemote(remote, 'fetch');
    // antes de traer nada
    this.needMerged('Pulling');
    if (this.merging) fail('error: You have not concluded your merge (MERGE_HEAD exists).\nhint: Please, commit your changes before merging.\nfatal: Exiting because of unfinished merge.');
    if (ref && ref.includes(':')) fail('fatal: this practice pulls branches by name, without refspecs: pull origin <branch>');
    const branch = this.head.branch;
    if (!branch) fail('You are not currently on a branch.\nPlease specify which branch you want to merge with.\n\n    git pull origin <branch>');
    const target = ref ?? this.upstream.get(branch);
    if (!target) fail(`There is no tracking information for the current branch.\nPlease specify which branch you want to merge with.\n\n    git pull origin <branch>\n\nTo make this branch follow one on the remote, push it with -u:\n\n    git push -u ${this.remote.name} ${branch}`);
    // entre --rebase y --no-rebase gana la última, como en git
    const rebase = args.reduce((on, a) => (a === '--rebase' || a === '-r' ? true : a === '--no-rebase' ? false : on), false);
    // como git: con --rebase y cambios sin commit se niega antes de traer nada
    if (rebase && this.dirty().length) fail('error: cannot pull with rebase: You have unstaged changes.\nerror: Please commit or stash them.');
    const fetched = this.commands.fetch.call(this, []);
    const out = (lines) => [...fetched, ...lines];
    const failWith = (msg) => fail([...fetched, msg].join('\n'));
    if (!this.remote.branches.has(target)) {
      failWith(ref ? `fatal: couldn't find remote ref ${target}` : `Your configuration specifies to merge with the ref 'refs/heads/${target}'\nfrom the remote, but no such ref was fetched.`);
    }
    const theirs = this.tracking.get(target);
    const ours = this.headSha;
    const name = `${this.remote.name}/${target}`;
    const step = (fn) => {
      try {
        return out(fn());
      } catch (e) {
        if (e instanceof GitError) failWith(e.message);
        throw e;
      }
    };
    if (rebase) return step(() => this.commands.rebase.call(this, [name]));
    if (ours && this.isAncestor(theirs, ours)) return out(['Already up to date.']);
    const ff = !ours || this.isAncestor(ours, theirs);
    if (!ff && flags['--ff-only']) failWith('fatal: Not possible to fast-forward, aborting.');
    if (!ff && !flags['--no-rebase'] && !flags['--ff'] && !flags['--no-ff']) {
      failWith([
        'hint: You have divergent branches and need to specify how to reconcile them.',
        "hint: Use 'pull --no-rebase' to merge them, or 'pull --rebase' to put your",
        'hint: commits on top of the remote ones.',
        'fatal: Need to specify how to reconcile divergent branches.',
      ].join('\n'));
    }
    return step(() => this.commands.merge.call(this, ['-m', `Merge branch '${target}' of ${this.remote.name}`, ...(flags['--no-ff'] ? ['--no-ff'] : []), name]));
  };

  /** Lo que un ejercicio deja en el remoto como si lo hubiera subido otra persona: un commit nuevo en esa rama del
      remoto, que aquí no se conoce hasta el próximo fetch. */
  Repo.prototype.remoteCommit = function (branch, message, author) {
    const tip = this.remote.branches.get(branch) ?? null;
    const sha = this.make(message, tip ? [tip] : []);
    if (author) this.commits.get(sha).author = author;
    this.remote.branches.set(branch, sha);
    return sha;
  };

  /** Los comandos de partida de un ejercicio propio que hacen «otra persona» en el remoto, sin pasar por aquí:
      `origin commit <rama> "<mensaje>"` deja un commit ajeno en esa rama del remoto (o la crea) y `origin delete
      <rama>` la borra allá. Solo valen al partir; en la terminal, `origin` no es un comando de git. */
  Repo.prototype.setupOrigin = function (args) {
    const [verb, branch, ...words] = args;
    if (!this.remote) fail('origin: this repository has no remote');
    if (verb === 'commit') {
      const message = words.join(' ').trim();
      if (!branch || !validName(branch) || !message) fail('usage: origin commit <branch> "<message>"');
      this.remoteCommit(branch, message, TEAMMATE);
      return [];
    }
    if (verb === 'delete') {
      if (!branch || words.length) fail('usage: origin delete <branch>');
      if (!this.remote.branches.has(branch)) fail(`origin: the remote has no branch '${branch}'`);
      if (branch === this.defaultBranch) fail(`origin: the remote keeps its default branch '${branch}'`);
      this.remote.branches.delete(branch);
      return [];
    }
    fail('usage: origin commit <branch> "<message>" | origin delete <branch>');
  };

  /** Un comando de partida de un ejercicio propio: los de la terminal, más `origin …` (ver setupOrigin). */
  function runSetup(r, line) {
    const words = tokenize(line.trim());
    if (words[0] !== 'origin') return r.run(line);
    try {
      return { ok: true, lines: r.setupOrigin(words.slice(1)) };
    } catch (e) {
      if (!(e instanceof GitError)) throw e;
      return { ok: false, lines: e.message.split('\n') };
    }
  }

  /** Un remoto `origin` con una copia de la rama por defecto, seguida por ella: como un repo recién clonado. */
  Repo.prototype.addOrigin = function () {
    const tip = this.branches.get(this.defaultBranch);
    this.remote = { name: 'origin', branches: new Map(tip ? [[this.defaultBranch, tip]] : []) };
    if (tip) this.tracking.set(this.defaultBranch, tip);
    this.upstream.set(this.defaultBranch, this.defaultBranch);
  };

  const BASE = ['Initial commit', 'Add README', 'Add login form'];

  /** Un repo con la historia de partida: main con sus commits, y lo que pida cada ejercicio. */
  function scenario(build, now) {
    const r = new Repo({ now: now ?? Date.now() - 6 * 36e5 });
    for (const m of BASE) r.commit(m);
    r.addOrigin();
    build?.(r);
    r.undos = []; // la preparación del ejercicio no se deshace: undo llega como mucho al repo de partida
    return r;
  }

  /** Cada ejercicio: cómo parte el repo y cuándo está resuelto. Sus textos son `practice.exN.title` y `.goal`. */
  const EXERCISES = [
    {
      id: 'branch',
      setup: () => {},
      done: (r) => {
        const tip = r.branches.get('feature');
        if (!tip) return false;
        const main = r.ancestors(r.branches.get('main'));
        return r.log(tip).filter((s) => !main.has(s)).length >= 2;
      },
    },
    {
      id: 'merge',
      setup: diverge,
      done: (r) => {
        const feature = r.branches.get('feature');
        const main = r.branches.get('main');
        return !!feature && r.commits.get(main).parents.length === 2 && r.isAncestor(feature, main);
      },
    },
    {
      id: 'rebase',
      setup: diverge,
      done: (r) => {
        const feature = r.branches.get('feature');
        const main = r.branches.get('main');
        if (!feature || !r.isAncestor(main, feature) || feature === main) return false;
        // lineal: sus dos commits cuelgan uno del otro, sin fusiones
        const own = r.log(feature).filter((s) => !r.ancestors(main).has(s));
        return own.length === 2 && own.every((s) => r.commits.get(s).parents.length === 1) && r.log(main).length === BASE.length + 1;
      },
    },
    {
      id: 'reset',
      setup: (r) => {
        r.commit('Oops: debug logging left in');
      },
      done: (r) => {
        const main = r.branches.get('main');
        return !!main && r.log(main).length === BASE.length && !r.log(main).some((s) => /^Oops/.test(r.commits.get(s).message));
      },
    },
    {
      id: 'cherrypick',
      setup: (r) => {
        r.commands.checkout.call(r, ['-b', 'feature']);
        r.commit('Add profile page');
        r.commit('Hotfix: escape the login URL');
        r.commands.checkout.call(r, ['main']);
      },
      done: (r) => {
        const main = r.branches.get('main');
        const feature = r.branches.get('feature');
        const tag = r.tags.get('v1.0.1');
        if (!main || !feature || tag !== main) return false;
        // main tiene el arreglo (copiado, no fusionado) y no trajo el otro commit de feature
        const mine = r.log(main).filter((s) => !r.ancestors(feature).has(s));
        return mine.length === 1 && r.commits.get(mine[0]).message === 'Hotfix: escape the login URL' && !r.isAncestor(feature, main);
      },
    },
    {
      id: 'revert',
      setup: (r) => {
        r.commit('Add dark mode');
        r.commit('Break checkout totals');
        r.commit('Add footer links');
      },
      done: (r) => {
        const main = r.branches.get('main');
        if (!main) return false;
        // el historial se conserva entero y encima hay un commit nuevo que deshace el malo
        const msgs = r.log(main).slice().reverse().map((s) => r.commits.get(s).message);
        return msgs.length === BASE.length + 4 && msgs.slice(BASE.length).join('|') === 'Add dark mode|Break checkout totals|Add footer links|Revert "Break checkout totals"';
      },
    },
    {
      id: 'stash',
      setup: (r) => {
        r.commands.checkout.call(r, ['-b', 'feature']);
        r.commit('Add profile page');
        r.work = ['profile.js', 'profile.css'];
      },
      done: (r) => {
        const main = r.branches.get('main');
        const feature = r.branches.get('feature');
        if (!main || !feature || r.head.branch !== 'feature' || r.stashes.length) return false;
        // el arreglo llegó a main solo, feature sigue con su único commit y los cambios a medias volvieron sin commitear
        const fix = r.log(main).filter((s) => !r.ancestors(feature).has(s));
        const own = r.log(feature).filter((s) => !r.ancestors(main).has(s));
        return fix.length === 1 && r.log(main).length === BASE.length + 1 && own.length === 1 && ['profile.js', 'profile.css'].every((f) => r.work.includes(f));
      },
    },
    {
      id: 'abort',
      setup: diverge,
      done: (r) => {
        const feature = r.branches.get('feature');
        const main = r.branches.get('main');
        // se probó la fusión y se canceló: main sigue en su commit, feature intacta y nada a medias
        return !!feature && r.aborts > 0 && !r.merging && r.head.branch === 'main' && r.log(main).length === BASE.length + 1 && !r.isAncestor(feature, main);
      },
    },
    {
      id: 'tagabort',
      setup: (r) => {
        r.tags.set('v2', r.headSha);
        r.commands.checkout.call(r, ['-b', 'feature']);
        r.commit('Hotfix: escape the login URL');
        r.commands.checkout.call(r, ['main']);
      },
      done: (r) => {
        const main = r.branches.get('main');
        const feature = r.branches.get('feature');
        // la etiqueta puesta de más se borró, el cherry-pick se probó y se canceló: main y feature intactas y nada a medias
        return !!feature && !r.tags.has('v2') && r.pickAborts > 0 && !r.picking && r.head.branch === 'main' && r.log(main).length === BASE.length && !r.isAncestor(feature, main);
      },
    },
    {
      id: 'clean',
      setup: (r) => {
        r.work = ['app.js'];
        r.staged = [{ file: 'debug.log', isNew: true }];
        r.untracked = ['tmp.txt', 'notes.tmp'];
      },
      done: (r) => {
        const main = r.branches.get('main');
        // lo preparado por error salió, lo que git no seguía se borró con clean y el cambio de verdad sigue ahí, sin commits de más
        return !!main && r.cleans > 0 && !r.staged.length && !r.untracked.length && r.work.join() === 'app.js' && r.log(main).length === BASE.length;
      },
    },
    {
      id: 'stage',
      setup: (r) => {
        r.work = ['login.js', 'debug.js'];
      },
      done: (r) => {
        const main = r.branches.get('main');
        // un solo commit nuevo con login.js y nada más, preparado con add; debug.js sigue cambiado sin commit (ni preparado)
        return !!main && r.adds > 0 && r.head.branch === 'main' && r.log(main).length === BASE.length + 1 && r.commits.get(main).files?.join() === 'login.js' && r.work.join() === 'debug.js' && !r.staged.length;
      },
    },
    {
      id: 'cleandir',
      setup: (r) => {
        r.untracked = ['nuevo.js', 'a.tmp', 'b.tmp', 'build/out.js', 'build/map.js'];
      },
      done: (r) => {
        const main = r.branches.get('main');
        // los temporales y la carpeta build se borraron con clean, y nuevo.js sigue ahí, sin seguir y sin commits de más
        return !!main && r.cleans > 0 && r.untracked.join() === 'nuevo.js' && !r.staged.length && !r.work.length && r.head.branch === 'main' && r.log(main).length === BASE.length;
      },
    },
    {
      id: 'stashshow',
      setup: (r) => {
        // dos stash con la misma línea en list: solo stash show dice cuál guarda el formulario de login
        r.work = ['login.js', 'login.css'];
        r.commands.stash.call(r, []);
        r.work = ['notes.txt'];
        r.commands.stash.call(r, []);
      },
      done: (r) => {
        const main = r.branches.get('main');
        // se miró con stash show, volvió el stash del login y el de notes.txt sigue guardado, sin commits de más
        // los ids del setup: 1 es el del login y 2 el de notes.txt; el del login se miró con stash show y volvió con pop o apply
        return !!main && r.stashes.length === 1 && r.stashes[0].id === 2 && r.stashSeen.has(1) && r.stashBack.has(1) && r.stashes[0].files.join() === 'notes.txt' && [...r.work].sort().join() === 'login.css,login.js' && r.head.branch === 'main' && r.log(main).length === BASE.length;
      },
    },
    {
      id: 'push',
      setup: (r) => {
        // otra persona subió un arreglo a origin/main que aquí todavía no se conoce, y main tiene un commit propio
        r.remoteCommit('main', 'Fix typo in README', TEAMMATE);
        r.commit('Add search box');
      },
      done: (r) => {
        const main = r.branches.get('main');
        const up = r.remote?.branches.get('main');
        if (!main || up !== main) return false;
        // el remoto tiene los dos: el arreglo ajeno (nada se pisó con push -f) y el commit propio
        const msgs = r.log(main).map((s) => r.commits.get(s).message);
        return msgs.includes('Fix typo in README') && msgs.includes('Add search box');
      },
    },
    {
      id: 'prune',
      setup: (r) => {
        // feature y experiment están subidas; Ana fusionó feature en origin/main y borró origin/feature allá
        for (const [name, msg] of [['feature', 'Add profile page'], ['experiment', 'Try dark mode']]) {
          r.commands.checkout.call(r, ['-b', name, 'main']);
          r.commit(msg);
          r.commands.push.call(r, ['-u', 'origin', name]);
        }
        r.commands.checkout.call(r, ['main']);
        const merge = r.make("Merge branch 'feature'", [r.remote.branches.get('main'), r.branches.get('feature')]);
        r.commits.get(merge).author = TEAMMATE;
        r.remote.branches.set('main', merge);
        r.remote.branches.delete('feature');
      },
      done: (r) => {
        const main = r.branches.get('main');
        const up = r.remote?.branches.get('main');
        // main al día con la fusión de Ana; ni rastro de feature (ni local ni origin/feature) y experiment fuera del remoto
        return !!main && main === up && r.commits.get(main).parents.length === 2 && !r.branches.has('feature') && !r.tracking.has('feature') && !r.remote.branches.has('experiment') && !r.tracking.has('experiment');
      },
    },
    {
      id: 'conflict',
      setup: (r) => {
        // feature y main cambiaron login.js desde su base (y feature, además, profile.js): la fusión choca en login.js
        r.commands.checkout.call(r, ['-b', 'feature']);
        r.commands.touch.call(r, ['login.js', 'profile.js']);
        r.commands.add.call(r, ['login.js', 'profile.js']);
        r.commands.commit.call(r, ['-m', 'Validate the login email']);
        r.commands.checkout.call(r, ['main']);
        r.commands.touch.call(r, ['login.js']);
        r.commands.add.call(r, ['login.js']);
        r.commands.commit.call(r, ['-m', 'Trim the login input']);
      },
      done: (r) => {
        const feature = r.branches.get('feature');
        const main = r.branches.get('main');
        // la fusión chocó, el conflicto se resolvió con add y commit la cerró: main es un commit de fusión con feature dentro
        return !!feature && r.conflictMerges > 0 && !r.merging && !r.conflicts.length && r.head.branch === 'main' && r.commits.get(main).parents.length === 2 && r.isAncestor(feature, main);
      },
    },
    {
      id: 'bisect',
      setup: (r) => {
        for (const m of ['Add profile page', 'Add search box', 'Tidy the styles', 'Cache the session', 'Rename the helpers', 'Add dark theme', 'Speed up the list', 'Update the footer']) {
          r.commit(m);
          if (m === 'Cache the session') r.bug = r.headSha; // desde aquí fallan las pruebas: solo npm test lo dice
        }
      },
      // bisect dio con el commit que rompió las pruebas y se volvió a main
      done: (r) => !!r.bug && r.bisected === r.bug && !r.bisecting && r.head.branch === 'main',
    },
    {
      id: 'squash',
      setup: (r) => {
        // feature lleva tres commits chicos sobre profile.js y profile.css, y main avanzó por su lado
        r.commands.checkout.call(r, ['-b', 'feature']);
        for (const [msg, file] of [['Add profile page', 'profile.js'], ['Style the profile page', 'profile.css'], ['Fix a typo in the profile', 'profile.js']]) {
          r.commands.touch.call(r, r.inHistory().has(file) ? [file] : ['--new', file]);
          r.commands.add.call(r, [file]);
          r.commands.commit.call(r, ['-m', msg]);
        }
        r.commands.checkout.call(r, ['main']);
        r.commit('Fix login redirect');
      },
      done: (r) => {
        const main = r.branches.get('main');
        const feature = r.branches.get('feature');
        const tip = r.commits.get(main);
        // main ganó un solo commit, de un solo padre y con los archivos de feature, que para git sigue sin fusionar
        return !!r.squashed && (!feature || r.squashed === feature) && r.head.branch === 'main' && !r.dirty().length && tip.parents.length === 1 && r.log(main).length === BASE.length + 2 && ['profile.css', 'profile.js'].every((f) => (tip.files || []).includes(f)) && !(feature && r.isAncestor(feature, main));
      },
    },
    {
      id: 'onto',
      setup: (r) => {
        // fix salió de feature, que todavía no está lista, y sus dos commits no la necesitan; main avanzó por su lado
        diverge(r);
        r.commands.checkout.call(r, ['feature']);
        r.commands.checkout.call(r, ['-b', 'fix']);
        r.commit('Escape the search box');
        r.commit('Test the search box');
      },
      done: (r) => {
        const [main, feature, fix] = ['main', 'feature', 'fix'].map((b) => r.branches.get(b));
        if (!main || !feature || !fix || r.rebasing) return false;
        // fix quedó sobre main con lo suyo y nada más; main y feature, donde estaban
        const own = r.log(fix, r.ancestors(main)).map((s) => r.commits.get(s));
        return r.isAncestor(main, fix) && own.map((c) => c.message).join() === 'Test the search box,Escape the search box' && own.every((c) => c.parents.length === 1) && r.log(main).length === BASE.length + 1 && r.log(feature, r.ancestors(main)).length === 2;
      },
    },
    {
      id: 'autosquash',
      setup: (r) => {
        // al segundo de los tres commits de feature le faltó su prueba, que está suelta en la carpeta
        r.commands.checkout.call(r, ['-b', 'feature']);
        for (const [msg, file] of [['Add cart page', 'cart.js'], ['Add cart totals', 'totals.js'], ['Style the cart', 'cart.css']]) {
          r.commands.touch.call(r, ['--new', file]);
          r.commands.add.call(r, [file]);
          r.commands.commit.call(r, ['-m', msg]);
        }
        r.commands.touch.call(r, ['--new', 'totals.test.js']);
      },
      done: (r) => {
        const [main, feature] = ['main', 'feature'].map((b) => r.branches.get(b));
        if (!main || !feature || r.rebasing || r.dirty().length) return false;
        // los tres commits de antes, con su mensaje, y la prueba dentro del segundo
        const own = r.log(feature, r.ancestors(main)).map((s) => r.commits.get(s));
        return own.map((c) => c.message).join() === 'Style the cart,Add cart totals,Add cart page' && own.map((c) => (c.files || []).join('+')).join() === 'cart.css,totals.js+totals.test.js,cart.js' && own.every((c) => !(c.removed || []).length);
      },
    },
    {
      id: 'worktree',
      setup: (r) => {
        r.commands.checkout.call(r, ['-b', 'feature']);
        r.commit('Add profile page');
        r.work = ['profile.js'];
        r.untracked = ['avatar.js'];
      },
      done: (r) => {
        const [main, feature] = ['main', 'feature'].map((b) => r.branches.get(b));
        // el arreglo llegó a main desde otro árbol, que ya se quitó, y en este todo sigue a medias como estaba
        if (!main || !feature || r.trees.length > 1 || !r.treesUsed || r.stashes.length || r.head.branch !== 'feature') return false;
        const here = (f) => [...r.work, ...r.untracked, ...r.staged.map((s) => s.file)].includes(f);
        return r.log(main, r.ancestors(feature)).length > 0 && r.isAncestor(r.commits.get(feature).parents[0], main) && r.log(feature, r.ancestors(main)).length === 1 && here('profile.js') && here('avatar.js');
      },
    },
    {
      id: 'rebaseconflict',
      setup: (r) => {
        // main y el primer commit de feature cambiaron login.js: el rebase se detiene ahí; el segundo pasa solo
        const save = (file, msg) => {
          r.commands.touch.call(r, [file]);
          r.commands.add.call(r, [file]);
          r.commands.commit.call(r, ['-m', msg]);
        };
        r.commands.checkout.call(r, ['-b', 'feature']);
        save('login.js', 'Validate the login email');
        save('profile.js', 'Add profile page');
        r.commands.checkout.call(r, ['main']);
        save('login.js', 'Trim the login input');
        r.commands.checkout.call(r, ['feature']);
      },
      done: (r) => {
        const [main, feature] = ['main', 'feature'].map((b) => r.branches.get(b));
        if (!main || !feature || r.rebasing || !r.conflictRebases || !r.isAncestor(main, feature)) return false;
        // los dos commits de feature, en su orden y sobre main, que no se movió: saltarse el que choca no cuenta
        const own = r.log(feature, r.ancestors(main)).map((s) => r.commits.get(s));
        return own.length === 2 && own.every((c) => c.parents.length === 1) && own[0].files?.includes('profile.js') && own[1].files?.includes('login.js') && r.log(main).length === BASE.length + 1;
      },
    },
    {
      id: 'describe',
      setup: (r) => {
        r.commands.tag.call(r, ['-a', 'v1.0', '-m', 'First release']);
        for (const m of ['Add cart page', 'Add coupons', 'Add cart totals', 'Add footer links']) r.commit(m);
      },
      done: (r) => {
        const [main, fix] = ['main', 'fix'].map((b) => r.branches.get(b));
        if (!main || !fix) return false;
        // fix sale de v1.0-2 (dos commits después de la etiqueta), ni antes ni después, y main no se movió
        const line = r.log(main);
        return line.length === BASE.length + 4 && r.isAncestor(line[2], fix) && !r.isAncestor(line[1], fix);
      },
    },
    {
      id: 'gitignore',
      setup: (r) => {
        r.commands.touch.call(r, ['--new', '.env']);
        r.commands.add.call(r, ['.env']);
        r.commands.commit.call(r, ['-m', 'Add the settings']);
        r.commands.touch.call(r, ['--new', 'node_modules/left-pad/index.js']);
      },
      done: (r) => {
        const main = r.branches.get('main');
        if (!main || r.head.branch !== 'main' || r.dirty().length || !r.inHistory().has('.gitignore')) return false;
        // .env sigue en la carpeta, fuera del índice e ignorado; y lo de node_modules/ no se borró ni entró
        const files = ['.env', 'node_modules/left-pad/index.js'];
        return files.every((f) => r.untracked.includes(f) && r.ignored(f)) && !r.loose().length;
      },
    },
  ];

  /** main avanzó un commit mientras feature llevaba dos: las ramas divergieron. */
  function diverge(r) {
    r.commands.checkout.call(r, ['-b', 'feature']);
    r.commit('Add profile page');
    r.commit('Add profile avatar');
    r.commands.checkout.call(r, ['main']);
    r.commit('Fix login redirect');
  }

  /* ---------- ejercicios propios, compartidos por URL ---------- */

  /* Un ejercicio propio es datos, nunca código: título, meta, los comandos con que parte el repo (los mismos
     de la terminal) y las condiciones que lo dan por resuelto. Va en la URL como JSON en base64 seguro. */
  const LIMITS = { code: 1800, title: 60, goal: 280, setup: 30, command: 120, checks: 8, hints: 3, hint: 160, solution: 10 };
  const BRANCH = '[\\w][\\w./-]{0,60}';
  const CHECKS = [
    [new RegExp(`^exists:(${BRANCH})$`), (r, [a]) => r.branches.get(a) != null],
    [new RegExp(`^missing:(${BRANCH})$`), (r, [a]) => !r.branches.has(a)],
    [new RegExp(`^merged:(${BRANCH})>(${BRANCH})$`), (r, [a, b]) => !!r.branches.get(a) && !!r.branches.get(b) && r.isAncestor(r.branches.get(a), r.branches.get(b))],
    [new RegExp(`^merge-commit:(${BRANCH})$`), (r, [a]) => !!r.branches.get(a) && r.commits.get(r.branches.get(a)).parents.length === 2],
    [new RegExp(`^linear:(${BRANCH})$`), (r, [a]) => !!r.branches.get(a) && r.log(r.branches.get(a)).every((s) => r.commits.get(s).parents.length < 2)],
    [new RegExp(`^commits:(${BRANCH})=(\\d{1,3})$`), (r, [a, n]) => !!r.branches.get(a) && r.log(r.branches.get(a)).length === Number(n)],
    [new RegExp(`^on:(${BRANCH})$`), (r, [a]) => r.head.branch === a],
    // el mensaje del último commit de la rama contiene ese texto (sin distinguir mayúsculas)
    [new RegExp(`^tip:(${BRANCH})~(.{1,60})$`), (r, [a, t]) => !!r.branches.get(a) && r.commits.get(r.branches.get(a)).message.toLowerCase().includes(t.toLowerCase())],
    // la rama tiene commits que la otra no (sin fusionar en ella)
    [new RegExp(`^unmerged:(${BRANCH})>(${BRANCH})$`), (r, [a, b]) => !!r.branches.get(a) && !!r.branches.get(b) && !r.isAncestor(r.branches.get(a), r.branches.get(b))],
    // la rama está en origin tal cual: se subió con push y no quedó nada sin subir
    [new RegExp(`^pushed:(${BRANCH})$`), (r, [a]) => !!r.branches.get(a) && r.remote?.branches.get(a) === r.branches.get(a)],
    // la rama no está en origin ni queda su origin/<rama> aquí: se borró con push --delete, o allá y se podó con fetch --prune
    [new RegExp(`^gone:(${BRANCH})$`), (r, [a]) => !!r.remote && !r.remote.branches.has(a) && !r.tracking.has(a)],
  ];

  const b64 = {
    enc(text) {
      const bytes = new TextEncoder().encode(text);
      let bin = '';
      for (const b of bytes) bin += String.fromCharCode(b);
      return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    },
    dec(code) {
      const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
      return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    },
  };

  const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '').slice(0, max);

  /** Valida un ejercicio propio: devuelve { title, goal, setup, checks, hints } o { error } con la razón. */
  function cleanExercise(raw) {
    if (!raw || typeof raw !== 'object') return { error: 'format' };
    const title = text(raw.title, LIMITS.title);
    const goal = text(raw.goal, LIMITS.goal);
    if (!title || !goal) return { error: 'text' };
    const setup = Array.isArray(raw.setup) ? raw.setup.map((c) => text(c, LIMITS.command + 1)).filter(Boolean) : [];
    if (setup.length > LIMITS.setup || setup.some((c) => c.length > LIMITS.command)) return { error: 'setup' };
    const checks = Array.isArray(raw.checks) ? raw.checks.map((c) => text(c, 200)).filter(Boolean) : [];
    if (!checks.length || checks.length > LIMITS.checks) return { error: 'checks' };
    for (const c of checks) if (!CHECKS.some(([re]) => re.test(c))) return { error: 'check', detail: c };
    const hints = Array.isArray(raw.hints) ? raw.hints.map((h) => text(h, LIMITS.hint + 1)).filter(Boolean) : [];
    if (hints.length > LIMITS.hints || hints.some((h) => h.length > LIMITS.hint)) return { error: 'hints' };
    const solution = Array.isArray(raw.solution) ? raw.solution.map((c) => text(c, LIMITS.command + 1)).filter(Boolean) : [];
    if (solution.length > LIMITS.solution || solution.some((c) => c.length > LIMITS.command)) return { error: 'solution' };
    const spec = { title, goal, setup, checks, hints, ...(solution.length && { solution }) };
    const r = scenario();
    r.lenient = true;
    for (const c of setup) {
      const res = runSetup(r, c);
      // el error y no lo de antes (un pull que se niega imprime primero la tabla de su fetch)
      if (!res.ok) return { error: 'command', detail: c, message: res.lines.find((l) => /^(fatal|error):/.test(l)) ?? res.lines[0] };
    }
    r.lenient = false;
    // la solución propuesta tiene que resolver el ejercicio: si no, mostrarla enseñaría algo falso
    if (solution.length) {
      for (const c of solution) {
        const res = r.run(c);
        if (!res.ok) return { error: 'solution', detail: c, message: res.lines[0] };
      }
      if (!checkTests(checks).every((t) => t(r))) return { error: 'solution', detail: solution[solution.length - 1], message: '' };
    }
    return spec;
  }

  /** Las condiciones de resuelto ya validadas, como funciones del repo. */
  function checkTests(checks) {
    return checks.map((c) => {
      for (const [re, fn] of CHECKS) {
        const m = re.exec(c);
        if (m) return (r) => fn(r, m.slice(1));
      }
      return () => false;
    });
  }

  /** El ejercicio listo para jugar: mismo molde que los de EXERCISES, más sus textos propios. */
  function customExercise(spec) {
    const tests = checkTests(spec.checks);
    return {
      id: `custom:${hash(JSON.stringify(spec)).slice(0, 8)}`,
      custom: true,
      spec,
      title: spec.title,
      goal: spec.goal,
      hints: spec.hints,
      solution: spec.solution || [],
      setup: (r) => {
        // como los enlaces de antes de los conflictos: las partidas fusionan sin chocar; la terminal, después, sí choca
        r.lenient = true;
        for (const c of spec.setup) runSetup(r, c);
        r.lenient = false;
      },
      done: (r) => tests.every((t) => t(r)),
    };
  }

  /** De la persona a la URL: el texto que va tras `?practice=`. Nulo si el ejercicio no vale.
      La solución propuesta solo viaja si se pide (`{ solution: true }`): el enlace común no la lleva. */
  function encodeExercise(raw, { solution = false } = {}) {
    const spec = cleanExercise(raw);
    if (spec.error) return null;
    const code = b64.enc(JSON.stringify({ v: 1, t: spec.title, g: spec.goal, s: spec.setup, c: spec.checks, ...(spec.hints.length && { h: spec.hints }), ...(solution && spec.solution && { r: spec.solution }) }));
    return code.length <= LIMITS.code ? code : null;
  }

  /** De la URL a un ejercicio: { exercise } (de EXERCISES, por su número desde 1), { custom } o nulo si es basura. */
  function decodeExercise(code) {
    if (typeof code !== 'string' || !code || code.length > LIMITS.code) return null;
    if (/^\d{1,2}$/.test(code)) {
      const index = Number(code) - 1;
      return index >= 0 && index < EXERCISES.length ? { index } : null;
    }
    if (!/^[\w-]+$/.test(code)) return null;
    try {
      const o = JSON.parse(b64.dec(code));
      if (o?.v !== 1) return null;
      const spec = cleanExercise({ title: o.t, goal: o.g, setup: o.s, checks: o.c, hints: o.h, solution: o.r });
      return spec.error ? null : { custom: spec };
    } catch {
      return null;
    }
  }

  /** Un repo en memoria con las ramas y los commits que el grafo ya tiene de un repo real (`data` de una fuente):
      es una copia, no se escribe nada en el original. Un padre que no se cargó se descarta (queda como raíz);
      una rama cuyo commit no se cargó no entra. HEAD parte en la rama por defecto (o en la primera). */
  function fromData(data) {
    const real = data.commits;
    const names = [...data.branches.keys()].filter((n) => real.has(data.branches.get(n).sha));
    if (!names.length) return null;
    const def = names.includes(data.repo.defaultBranch) ? data.repo.defaultBranch : names[0];
    const r = new Repo({ now: Date.now(), branch: def });
    r.branches.clear();
    for (const n of names) r.branches.set(n, data.branches.get(n).sha);
    for (const [sha, c] of real) {
      r.commits.set(sha, { sha, parents: c.parents.filter((p) => real.has(p)), message: c.message, author: c.author, date: c.date, url: c.url || null });
      if (c.date > r.clock) r.clock = c.date;
    }
    return r;
  }

  /** Las cartas de comandos bajo la terminal de la práctica: pulsar una escribe `line` en la línea, sin ejecutarla,
      con el cursor en `caret` (o al final). Su descripción es `practice.card.<id>`; `id` es el comando, sin traducir. */
  const CARDS = [
    { id: 'status', line: 'status' },
    { id: 'add', line: 'add .' },
    { id: 'commit', line: 'commit -m ""', caret: 11 },
    { id: 'branch', line: 'branch ' },
    { id: 'switch', line: 'switch ' },
    { id: 'merge', line: 'merge ' },
    { id: 'rebase', line: 'rebase ' },
    { id: 'reset', line: 'reset HEAD~1' },
    { id: 'log', line: 'log --oneline' },
    { id: 'stash', line: 'stash' },
  ];

  GB.gitsim = {
    typed,
    Repo,
    fromData,
    EXERCISES,
    CARDS,
    LIMITS,
    hash,
    tokenize,
    cleanExercise,
    customExercise,
    encodeExercise,
    decodeExercise,
    /** El repo de partida de un ejercicio (índice de 0 a EXERCISES.length - 1). */
    start(index, now) {
      return scenario(EXERCISES[index].setup, now);
    },
    /** El repo de partida de un ejercicio propio (el de customExercise). */
    startCustom(exercise, now) {
      return scenario(exercise.setup, now);
    },
  };
})(window.GB);
