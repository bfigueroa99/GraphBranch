/* GraphBranch — el tablero de un GitHub Project (ítem 239): `?project=dueño/N` abre, junto al grafo, las columnas del
   project por su campo `Status`, cada ítem con su issue o su PR y, si es un PR de este repo, su rama en el grafo.
   Aquí va lo que no toca la página: leer el parámetro, la consulta GraphQL y pasar lo que devuelve GitHub a lo que se
   muestra. La consulta la hace la fuente de GitHub (`syncProject`, con token) y el diálogo lo arma app.js. Solo lectura y
   hasta 100 ítems en esta primera entrega. */
(function (GB) {
  'use strict';

  const PAGE = 100; // ítems que trae la consulta: los demás se cuentan («hay más»), no se muestran
  const TITLE_MAX = 160;

  /** Texto de afuera en una línea, sin caracteres de control y cortado a `max`; '' si no es texto. */
  function line(v, max) {
    if (typeof v !== 'string') return '';
    const s = v.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim();
    return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s;
  }

  /** ?project=dueño/N (o la URL de un project de GitHub: github.com/orgs/dueño/projects/N o /users/dueño/projects/N):
      `{ owner, number }`, o null si no hay o no tiene esa forma. El dueño, como un nombre de usuario u organización de
      GitHub; N, un entero de 1 a 9 cifras. */
  function param(q) {
    const v = q && typeof q.get === 'function' ? q.get('project') : null;
    if (typeof v !== 'string') return null;
    const s = v.trim();
    const m =
      /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/(\d{1,9})$/.exec(s) ||
      /^https:\/\/github\.com\/(?:orgs|users)\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/projects\/(\d{1,9})\/?(?:[?#].*)?$/.exec(s);
    if (!m) return null;
    const number = Number(m[2]);
    return number >= 1 ? { owner: m[1], number } : null;
  }

  /* La consulta: el dueño puede ser una persona o una organización, y `repositoryOwner` sirve para las dos sin que la que
     no aplica dé NOT_FOUND. Por ítem, su tipo (REDACTED si el token no lo ve), su `Status` y lo justo de su contenido. */
  const FIELDS = `title url closed
        field(name: "Status") { ... on ProjectV2SingleSelectField { options { id name } } }
        items(first: ${PAGE}) {
          totalCount
          pageInfo { hasNextPage }
          nodes {
            type
            fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name optionId } }
            content {
              __typename
              ... on Issue { number title url state repository { nameWithOwner } }
              ... on PullRequest { number title url state isDraft headRefName repository { nameWithOwner } }
              ... on DraftIssue { title }
            }
          }
        }`;
  const QUERY = `query($login: String!, $number: Int!) {
    rateLimit { limit remaining resetAt cost }
    repositoryOwner(login: $login) {
      __typename
      ... on User { projectV2(number: $number) { ${FIELDS} } }
      ... on Organization { projectV2(number: $number) { ${FIELDS} } }
    }
  }`;

  /** La URL de un issue, un PR o un project, solo si es https y de la web de GitHub, o de la de Enterprise (`web`) en su lugar. */
  function link(url, web) {
    if (typeof url !== 'string') return null;
    let u;
    try {
      u = new URL(url);
    } catch {
      return null;
    }
    const origin = typeof web === 'string' && /^https:\/\/[^/]+\/?$/.test(web) ? web.replace(/\/+$/, '') : 'https://github.com'; // la de Enterprise reemplaza a github.com
    return u.protocol === 'https:' && u.origin === origin && !u.username && !u.password ? u.href : null;
  }

  const KINDS = { Issue: 'issue', PullRequest: 'pr', DraftIssue: 'draft' };
  const BRANCH_RE = /^(?!\/|.*\/\/|.*\.\.|.*\/$|.*\.lock$)[^\u0000- ~^:?*[\\\u007f]{1,255}$/;

  /** Lo que devuelve GitHub de un project (`projectV2`), listo para mostrar: `{ state: 'ok', title, url, total, more,
      columns: [{ name, none, items }], redacted }`. Las columnas van en el orden de las opciones de `Status`, cada una aunque
      esté vacía (como en el tablero de GitHub); los ítems sin `Status` (o de un project sin ese campo) van en una columna
      aparte, al final, con `none: true`, solo si hay alguno. Un ítem que el token no ve (`REDACTED`, o sin contenido) solo
      se cuenta en `redacted`: ni título ni columna. Cada ítem: `{ kind, number, title, url, repo, branch, state, draft }`;
      `branch` solo en un PR abierto de `repo` (el repo a la vista, `dueño/nombre`), con un nombre de rama válido. Títulos en
      una línea y cortados; las URLs, solo de `web` (la de GitHub o la de Enterprise). null si no hay project. */
  function board(project, { repo = '', web = '' } = {}) {
    if (!project || typeof project !== 'object') return null;
    const options = (Array.isArray(project.field?.options) ? project.field.options : [])
      .map((o) => (o && typeof o === 'object' ? line(o.name, 60) : ''))
      .filter((name, i, all) => name && all.indexOf(name) === i);
    const columns = options.map((name) => ({ name, none: false, items: [] }));
    const byName = new Map(columns.map((c) => [c.name, c]));
    const loose = { name: '', none: true, items: [] };
    const here = String(repo || '').toLowerCase();
    const nodes = Array.isArray(project.items?.nodes) ? project.items.nodes : [];
    let redacted = 0;
    for (const n of nodes) {
      if (!n || typeof n !== 'object') continue;
      const c = n.content;
      const kind = c && typeof c === 'object' ? KINDS[c.__typename] : null;
      if (n.type === 'REDACTED' || !kind) {
        redacted++;
        continue;
      }
      const title = line(c.title, TITLE_MAX);
      const number = kind !== 'draft' && Number.isInteger(c.number) && c.number > 0 ? c.number : null;
      const itemRepo = kind !== 'draft' && typeof c.repository?.nameWithOwner === 'string' && /^[\w.-]+\/[\w.-]+$/.test(c.repository.nameWithOwner) ? c.repository.nameWithOwner : '';
      const state = typeof c.state === 'string' && /^[A-Z_]{1,20}$/.test(c.state) ? c.state.toLowerCase() : '';
      const branch =
        kind === 'pr' && state === 'open' && here && itemRepo.toLowerCase() === here && typeof c.headRefName === 'string' && BRANCH_RE.test(c.headRefName) ? c.headRefName : '';
      const item = { kind, number, title, url: kind === 'draft' ? null : link(c.url, web), repo: itemRepo, branch, state, draft: kind === 'pr' && c.isDraft === true };
      const status = n.fieldValueByName && typeof n.fieldValueByName === 'object' ? line(n.fieldValueByName.name, 60) : '';
      (byName.get(status) || loose).items.push(item);
    }
    if (loose.items.length) columns.push(loose);
    const total = Number.isInteger(project.items?.totalCount) && project.items.totalCount >= nodes.length ? project.items.totalCount : nodes.length;
    return {
      state: 'ok',
      title: line(project.title, 120),
      url: link(project.url, web),
      closed: project.closed === true,
      total,
      more: project.items?.pageInfo?.hasNextPage === true || total > nodes.length,
      columns,
      redacted,
    };
  }

  GB.project = { param, board, QUERY, PAGE };
})(window.GB);
