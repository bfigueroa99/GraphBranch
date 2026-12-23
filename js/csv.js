/* GraphBranch — los commits, los PRs abiertos, los issues abiertos y los repos de la constelación en CSV: una fila por cada uno de los que le pasan, para abrirlos
   en una hoja de cálculo. Sin consultas. El archivo sigue el RFC 4180 (comas, comillas dobles y CRLF) y empieza con la marca de UTF-8,
   que Excel necesita para leer los acentos.

   Un título de commit o de PR lo escribe cualquiera, y una hoja de cálculo ejecuta como fórmula la celda que empieza con =, +, -
   o @: esas celdas llevan delante un apóstrofo, que las deja como texto (la defensa que recomienda OWASP).

   Sirve en el navegador (window.GB.csv) y en Node (require: lo usa tools/csv.test.mjs). */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.GB = root.GB || {}).csv = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  /** Las columnas, siempre en inglés: el archivo lo leen también programas, y no cambia con el idioma de la página. */
  const HEAD = ['sha', 'date', 'author', 'branch', 'parents', 'title'];

  /** Una celda: sin fórmulas y, si hace falta, entre comillas. También los signos de ancho completo, que en japonés o en
      chino Excel lee como los otros, los que van tras espacios y los que siguen a un punto y coma o a un tabulador, que en
      un equipo en español son los que separan las celdas; ahí las comillas quedan a mitad de campo y no protegen, así que un
      salto de línea (también un `\r` suelto) abriría otra fila: va como espacio. */
  function cell(value) {
    let s = String(value ?? '').replace(/[\r\n\u2028\u2029\u0085]+/g, ' ');
    if (/^[\s"]*[=+\-@＝＋－＠]|^\t/.test(s)) s = `'${s}`;
    s = s.replace(/([;\t][\s"]*)([=+\-@＝＋－＠]?)/g, (m, run, sign) => (sign ? `${run}'${sign}` : m)); // cada tramo se mira una sola vez: con miles de tabuladores no se cuelga
    return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  const file = (head, rows) => '\ufeff' + [head, ...rows].map((r) => r.map(cell).join(',') + '\r\n').join('');

  const dateOf = (c) => {
    const t = typeof c?.date === 'number' ? c.date : Date.parse(c?.date);
    return Number.isFinite(t) ? t : 0;
  };

  /** De qué rama es cada commit: la primera que lo alcanza por su primer padre, la por defecto antes que las demás y
      después las de punta más reciente. Lo que solo se alcanza por otro padre (la rama ya borrada de un merge) no tiene. */
  function owners(data) {
    const def = data.repo?.defaultBranch;
    const isDef = (b) => (b.isDefault || b.name === def ? 1 : 0);
    const list = [...data.branches.values()]
      .filter((b) => b.sha && data.commits.has(b.sha))
      .sort((a, b) => isDef(b) - isDef(a) || dateOf(data.commits.get(b.sha)) - dateOf(data.commits.get(a.sha)) || (a.name < b.name ? -1 : 1));
    const owner = new Map();
    for (const b of list) for (let sha = b.sha; sha && data.commits.has(sha) && !owner.has(sha); sha = data.commits.get(sha).parents?.[0]) owner.set(sha, b.name);
    return owner;
  }

  /** Los commits que se alcanzan desde las ramas de `data`: los que dibuja el grafo. Los filtros quitan ramas y dejan todos
      los commits en el mapa. */
  function visible(data) {
    const seen = new Set();
    const stack = [...data.branches.values()].map((b) => b.sha);
    while (stack.length) {
      const sha = stack.pop();
      if (seen.has(sha) || !data.commits.has(sha)) continue;
      seen.add(sha);
      stack.push(...(data.commits.get(sha).parents || []));
    }
    return seen;
  }

  /** El CSV de los commits de `data` (el estado del repo ya filtrado por quien llama), del más nuevo al más viejo. `paths`
      (un Set de shas, el filtro por ruta): solo esos. Devuelve { text, count }. */
  function commits(data, { paths = null } = {}) {
    const owner = owners(data);
    const rows = [...visible(data)]
      .filter((sha) => !paths || paths.has(sha))
      .map((sha) => [sha, data.commits.get(sha)])
      .sort(([a, x], [b, y]) => dateOf(y) - dateOf(x) || (a < b ? -1 : 1))
      .map(([sha, c]) => [
        sha,
        dateOf(c) ? new Date(dateOf(c)).toISOString() : '',
        c.author?.name || c.author?.login || '',
        owner.get(sha) || '',
        (c.parents || []).join(' '),
        String(c.message || '').split(/\r?\n/)[0],
      ]);
    return { text: file(HEAD, rows), count: rows.length };
  }

  const PULLS = ['number', 'title', 'author', 'state', 'review', 'checks', 'created', 'branch', 'base', 'reviewers', 'assignees', 'additions', 'deletions', 'files', 'url'];

  /** El CSV de los PRs abiertos de `data`, del más viejo al más nuevo, como en la salud. `state` y `checks` son las
      funciones de js/health.js que dicen en qué está cada uno (prState) y cómo van sus checks (prChecks). Lo que la forja
      no dio queda vacío, no en cero. Devuelve { text, count }. */
  function pulls(data, { state, checks }) {
    const rows = [...data.pulls.values()]
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || a.number - b.number)
      .map((p) => [
        p.number,
        p.title,
        p.user?.login || p.user?.name,
        state(p, data),
        p.review,
        checks(p, data),
        p.createdAt ? new Date(p.createdAt).toISOString() : '',
        p.head,
        p.base,
        (p.requested || []).join(' '),
        (p.assignees || []).join(' '),
        p.size?.add,
        p.size?.del,
        p.size?.files,
        p.url,
      ]);
    return { text: file(PULLS, rows), count: rows.length };
  }

  const PEOPLE = ['person', 'commits', 'first_week', 'last_week', 'active_weeks'];

  /** El CSV de quienes contribuyeron en toda la historia (ítem 359), con lo que ya trajo el panel de salud: una fila por persona,
      la de más commits primero, y las semanas por su primer día (domingo, UTC). Devuelve { text, count }. */
  function people(list) {
    const day = (time) => new Date(time).toISOString().slice(0, 10);
    const rows = (list || [])
      .filter((p) => p.weeks?.length)
      .sort((a, b) => b.total - a.total)
      .map((p) => [p.login, p.total, day(p.weeks[0][0]), day(p.weeks.at(-1)[0]), p.weeks.length]);
    return { text: file(PEOPLE, rows), count: rows.length };
  }

  const ISSUES = ['number', 'title', 'author', 'labels', 'assignees', 'milestone', 'comments', 'thumbs_up', 'created', 'updated', 'url'];

  /** El CSV de una lista de issues abiertos (ítem 330), en el orden en que llega: los de `openIssueList` de la fuente. Lo que no
      trajo queda vacío, no en cero. Devuelve { text, count }. */
  function issues(list) {
    const rows = list.map((i) => [i.number, i.title, i.author, (i.labels || []).join(', '), (i.assignees || []).join(' '), i.milestone, i.comments, i.up, iso(i.created), iso(i.updated), i.url]);
    return { text: file(ISSUES, rows), count: rows.length };
  }

  const REPOS = ['repository', 'url', 'open_in_tab', 'last_commit', 'last_push', 'commits_loaded', 'branches', 'open_prs', 'open_prs_partial', 'open_issues', 'stars', 'forks', 'new_branches_7d', 'release_tag', 'unreleased_commits', 'unreleased_partial', 'after_deadline'];
  const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : '');

  /** El CSV de los repos de la constelación, en el orden y con el filtro en que se ven. `items` son los de GB.constellation:
      de un repo sin pestaña (`ghost`) o que todavía carga solo se sabe el nombre y el último push, y lo demás queda vacío,
      no en cero. `late(it)`: si una entrega (`it.sub`) llegó después del plazo, o null sin plazo. Devuelve { text, count }. */
  function repos(items, { late = () => null } = {}) {
    const yes = (v) => (v == null ? '' : v ? 'yes' : 'no');
    const rows = items.map((it) => {
      const known = !it.ghost && (it.loaded || it.commits > 0);
      const only = (v) => (known ? v : '');
      return [
        it.name,
        it.url,
        yes(!it.ghost),
        only(iso(it.last)),
        iso(it.ghost ? it.last : it.pushed),
        only(it.commits),
        only(it.branches),
        only(it.prs),
        only(it.prs == null ? '' : yes(!!it.prsPartial)),
        only(it.issues),
        only(it.stars),
        only(it.forks),
        only(it.fresh),
        it.release?.tag?.name,
        it.release?.commits,
        it.release && yes(it.release.partial),
        it.sub ? yes(late(it)) : '',
      ];
    });
    return { text: file(REPOS, rows), count: rows.length };
  }

  return { cell, commits, pulls, people, issues, repos, owners };
});
