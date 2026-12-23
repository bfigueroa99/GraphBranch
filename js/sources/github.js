/* GraphBranch — fuente de datos en vivo desde la API de GitHub.

   Muestra todas las ramas del repo (o todas las que pasan el filtro), también con miles. Nunca
   consulta todas en cada ciclo; según lo que tenga disponible usa uno de tres modos:

   - graphql (con token): lista todas las ramas por GraphQL, de a 100 por consulta, al cargar y
     cada unos minutos (en cada ciclo si caben en una consulta). Entre medio, la API de actividad
     del repo dice qué ramas recibieron pushes, se crearon o se borraron (casi al instante) y
     solo esas se consultan.
   - list   (sin token, hasta 100 ramas): lista las ramas por REST con ETag.
   - events (sin token, más de 100 ramas): sigue el feed de eventos del repo
     (pushes, ramas creadas y borradas). Llega con algo de retraso.

   La historia de las ramas llega de a poco y por prioridad (la por defecto, las fijadas y las de
   actividad más reciente primero): el grafo aparece enseguida y se completa en unos ciclos, sin
   agotar la cuota. Con GraphQL cada rama pide solo lo suyo: unos pocos commits y, si con eso no
   llega a lo ya cargado, el resto desde donde quedó.

   En todos los modos compara cada respuesta con la anterior y emite
   "actividades" (alertas). Con token, las respuestas 304 no gastan cuota.

   El ciclo (loop) se cuida solo: cada consulta tiene un tope de tiempo, tras un error reintenta cada
   vez más espaciado (o justo cuando GitHub dice, si fue la cuota), sin red espera a que vuelva, y si
   la pestaña vuelve al frente con el ciclo vencido consulta al momento. Detener la fuente corta las
   consultas en curso. */
(function (GB) {
  'use strict';
  const { U, i18n } = GB;
  /* mensaje diferido: se traduce al mostrarlo, no al crearlo (ver i18n.js) */
  const M = i18n.msg;
  const API = 'https://api.github.com';
  /** Las direcciones de un GitHub: el público, o un GitHub Enterprise Server (`https://host/api/v3`, con su
      GraphQL en `https://host/api/graphql` y sus páginas en `https://host`). null si no es una URL https. */
  const endpoints = (apiUrl) => {
    if (!apiUrl) return { api: API, graphql: API + '/graphql', web: 'https://github.com' };
    try {
      const u = new URL(String(apiUrl));
      if (u.protocol !== 'https:' || u.username || u.password) return null;
      const api = (u.origin + u.pathname).replace(/\/+$/, '');
      return { api, graphql: api.replace(/\/v3$/, '') + '/graphql', web: u.origin };
    } catch {
      return null;
    }
  };
  // con la firma de cada commit (ítem 230): si GitHub la verificó y, si no, por qué (`signature` es null sin firma)
  const GQL_COMMIT =
    'oid url committedDate messageHeadline messageBody author { name email user { login avatarUrl } } parents(first: 4) { nodes { oid } } signature { isValid state }';
  const GQL_TARGET = 'target { oid ... on Commit { committedDate } }';
  const GQL_TARGET_CI = 'target { oid ... on Commit { committedDate statusCheckRollup { state } } }'; // con el estado de los checks
  /** Los logins de una lista de personas de GitHub (REST o GraphQL), sin lo que no es un login (un equipo, un null) ni los
      bots: la consulta GraphQL solo trae usuarios, y así con token y sin token salen las mismas personas. */
  const logins = (list) => (Array.isArray(list) ? list.filter((u) => u?.type !== 'Bot').map((u) => u?.login).filter((u) => typeof u === 'string' && u) : []);
  /** Estado de los checks de GitHub (rollup o check-runs) en uno de tres: 'success', 'failure' o 'pending'. */
  const ciState = (s) => {
    s = String(s || '').toUpperCase();
    if (s === 'SUCCESS') return 'success';
    if (s === 'FAILURE' || s === 'ERROR') return 'failure';
    return s ? 'pending' : null;
  };
  /** La firma de un commit (ítem 230) en una sola forma: `{ ok: true }` si GitHub la verificó; si no, `{ ok: false, state }`
      con su motivo: `UNSIGNED` sin firma, o el estado de una firma que no se pudo verificar (`EXPIRED_KEY`, `UNKNOWN_KEY`,
      `INVALID`…), en mayúsculas y solo con letras y `_` (llega a la ficha como texto). `sigOf` lee la de GraphQL
      (`signature { isValid state }`, null sin firma) y `restSig`, la del REST (`commit.verification { verified, reason }`,
      la misma lista de commits de siempre); las dos dan `undefined` si la respuesta no dice nada de la firma. */
  const sigState = (s) => String(s || '').toUpperCase().replace(/[^A-Z_]/g, '').slice(0, 32) || 'INVALID';
  const sigOf = (c) => {
    if (!c || typeof c !== 'object' || !('signature' in c)) return undefined;
    const s = c.signature;
    if (!s || typeof s !== 'object') return { ok: false, state: 'UNSIGNED' };
    return s.isValid === true ? { ok: true } : { ok: false, state: sigState(s.state) };
  };
  const restSig = (v) => {
    if (!v || typeof v !== 'object' || typeof v.verified !== 'boolean') return undefined;
    return v.verified ? { ok: true } : { ok: false, state: sigState(v.reason) };
  };
  /** La cola de fusión (ítem 231): lo que pide la consulta de PRs de siempre de cada uno (`PullRequest.mergeQueueEntry`,
      null si no está en la cola de su base), y los estados que da GitHub (`MergeQueueEntryState`). */
  const GQL_QUEUE = 'mergeQueueEntry { position state estimatedTimeToMerge }';
  // los issues que cierra cada PR (ítem 283): una conexión por PR, que cuesta cuota; va en la consulta de PRs, pero no en cada ciclo
  const CLOSES_PAGE = 3;
  const CLOSES_EVERY = 60000;
  const CLOSES_TITLE = 120;
  const GQL_CLOSES = `closingIssuesReferences(first: ${CLOSES_PAGE}) { totalCount nodes { number title state repository { nameWithOwner } } }`;
  // lo que un GitHub Enterprise viejo puede no tener en su esquema: si rechaza la consulta por uno, se repite sin él
  const GQL_OPTIONAL = ['mergeQueueEntry', 'closingIssuesReferences'];
  const QUEUE_STATES = ['QUEUED', 'AWAITING_CHECKS', 'MERGEABLE', 'UNMERGEABLE', 'LOCKED'];
  /** La entrada de un PR en la cola en una sola forma: `{ position, state, eta }`, con su lugar tal como lo da GitHub (un
      entero desde 0; su documentación no dice desde cuál cuenta), su estado solo si es uno de los de GitHub (si no, null) y
      la hora a la que se fusionaría según su estimación (`estimatedTimeToMerge`, en segundos desde `now`; null si no la da
      o no es un lapso creíble, de 0 a 30 días). null si no está en la cola o la entrada no trae un lugar. */
  const queueOf = (e, now = Date.now()) => {
    if (!e || typeof e !== 'object' || !Number.isInteger(e.position) || e.position < 0 || e.position > 1e6) return null;
    const s = e.estimatedTimeToMerge;
    return {
      position: e.position,
      state: QUEUE_STATES.includes(e.state) ? e.state : null,
      eta: Number.isFinite(s) && s >= 0 && s <= 30 * 86400 ? now + s * 1000 : null,
    };
  };
  /** El agente de un commit y las personas que lo firman con su autor, al traerlo (js/agents.js): `{ agent, co }` para
      sumarlos al commit, o nada si no se cargó. */
  const agentOf = (author, message) => (GB.agents ? { agent: GB.agents.detect(author, message), co: GB.agents.peopleWith(author, message) } : {});
  const FORK_DAYS = 90; // un fork cuenta como activo si hizo push en los últimos 90 días
  const FORK_MAX = 30;
  /** Los forks con push propio reciente, el más nuevo primero: [{ fullName, url, pushedAt, stars }]. Un fork
      que nunca recibió un push suyo (pushed_at igual a su creación) no cuenta. */
  const recentForks = (list, now = Date.now()) =>
    list
      .filter((f) => f && typeof f.full_name === 'string' && /^https:\/\//.test(f.html_url || '') && !f.archived)
      .map((f) => ({ fullName: f.full_name, url: f.html_url, pushedAt: Date.parse(f.pushed_at) || 0, createdAt: Date.parse(f.created_at) || 0, stars: f.stargazers_count || 0 }))
      .filter((f) => f.pushedAt > f.createdAt + 60000 && now - f.pushedAt <= FORK_DAYS * 864e5)
      .sort((a, b) => b.pushedAt - a.pushedAt)
      .slice(0, FORK_MAX)
      .map(({ fullName, url, pushedAt, stars }) => ({ fullName, url, pushedAt, stars }));
  /** Las semanas de `/stats/code_frequency` (`[[inicio en segundos, añadidas, -borradas], …]`, de la más vieja a la
      actual) como `[{ time, added, deleted }]`, las borradas en positivo; solo las últimas 12, que el panel mira 8. Una
      fila sin fecha no entra y una cifra que no es un número cuenta 0. */
  const codeWeeks = (list) =>
    (Array.isArray(list) ? list : [])
      .filter((w) => Array.isArray(w) && Number.isFinite(w[0]) && w[0] > 0)
      .map(([t, add, del]) => ({ time: t * 1000, added: Number.isFinite(add) ? Math.abs(add) : 0, deleted: Number.isFinite(del) ? Math.abs(del) : 0 }))
      .slice(-12);
  /** Las de `/stats/commit_activity` (`[{ week: inicio en segundos, days: de domingo a sábado, total }]`) como
      `[{ time, days }]`, de la más vieja a la actual (ítem 310). Una sin fecha o sin sus 7 días no entra. */
  const yearWeeks = (list) =>
    (Array.isArray(list) ? list : [])
      .filter((w) => Number.isFinite(w?.week) && w.week > 0 && Array.isArray(w.days) && w.days.length === 7)
      .map((w) => ({ time: w.week * 1000, days: w.days.map((n) => (Number.isFinite(n) && n > 0 ? n : 0)) }))
      .sort((a, b) => a.time - b.time)
      .slice(-53);
  /** Las personas de `/stats/contributors` (`[{ author, total, weeks: [{ w: inicio en segundos, c: commits, … }] }]`, hasta 100, sin los
      commits de fusión) como `[{ login, total, weeks: [[time, n], …] }]`, solo con las semanas en que tuvieron commits, de la
      más vieja a la última (ítem 313). Una cuenta borrada llega sin autor y queda sin nombre; los bots no entran. */
  const historyPeople = (list) =>
    (Array.isArray(list) ? list : [])
      .filter((p) => Array.isArray(p?.weeks) && p.author?.type !== 'Bot')
      .map((p) => {
        const weeks = p.weeks.filter((w) => Number.isFinite(w?.w) && w.w > 0 && Number.isFinite(w.c) && w.c > 0).map((w) => [w.w * 1000, w.c]);
        return { login: typeof p.author?.login === 'string' ? p.author.login : '', total: weeks.reduce((s, [, n]) => s + n, 0), weeks: weeks.sort((a, b) => a[0] - b[0]) };
      })
      .filter((p) => p.total)
      .sort((a, b) => b.total - a.total);
  /** La API de OpenSSF Scorecard (ítem 218): el puntaje ya calculado de un repo público de github.com (o, desde la fuente
      de GitLab, de gitlab.com: ítem 225), sin token y con CORS abierto. Es el único servidor que no es de GitHub al que
      habla esta fuente (y está en el CSP por eso). Cada proyecto es `{plataforma}/{dueño}/{repo}`. */
  const SCORECARD = 'https://api.scorecard.dev/projects/';
  const SCORECARD_CHECKS = 40; // Scorecard da 18: un tope por si una respuesta trae una lista enorme
  const SCORECARD_REASON = 200; // caracteres del motivo de cada comprobación: los de Scorecard son una frase
  /** La respuesta de api.scorecard.dev como `{ state: 'ok', score, date, checks: [{ name, score, reason }] }`, o null si no
      es un análisis: el puntaje del repo de 0 a 10, la fecha en ms (null si no es una fecha) y cada comprobación con su
      puntaje de -1 (no concluyente) a 10. Una comprobación con un nombre que no es de Scorecard o un puntaje fuera de
      escala no entra, y el motivo queda en una línea, sin caracteres de control y corto: viene de afuera y se muestra
      como texto. */
  const scorecardOf = (body) => {
    const score = body && !Array.isArray(body) ? body.score : null;
    if (typeof score !== 'number' || !(score >= 0 && score <= 10)) return null;
    const reasonOf = (r) => {
      const s = String(r ?? '').replace(/[\u0000-\u001f\u007f-\u009f\s]+/g, ' ').trim();
      return s.length > SCORECARD_REASON ? s.slice(0, SCORECARD_REASON - 1).trimEnd() + '…' : s;
    };
    const checks = (Array.isArray(body.checks) ? body.checks : [])
      .filter((c) => c && typeof c.name === 'string' && /^[A-Za-z][A-Za-z0-9-]{0,39}$/.test(c.name) && Number.isInteger(c.score) && c.score >= -1 && c.score <= 10)
      .slice(0, SCORECARD_CHECKS)
      .map((c) => ({ name: c.name, score: c.score, reason: reasonOf(c.reason) }));
    return { state: 'ok', score, date: Date.parse(body.date) || null, checks };
  };
  /** Alertas de Dependabot (ítem 232): una página de `/dependabot/alerts?state=open`, la primera (las más recientes).
      Una gravedad de GitHub es una de estas cuatro; la salud las cuenta de la más grave a la más leve. */
  const ALERTS_PAGE = 100; // el máximo de la API: lo que pasa de ahí no se pide (la salud dice que hay más)
  const ALERT_SEVERITIES = ['critical', 'high', 'medium', 'low'];
  /** Una página de alertas de Dependabot como `{ state: 'ok', critical, high, medium, low, more }`, o null si no es una
      lista: solo las cifras, nunca el paquete, el aviso ni su enlace (ni siquiera se copian). Cuenta las abiertas, cada
      una por la gravedad del aviso o, si esa no es una de las cuatro, la de la vulnerabilidad; sin ninguna conocida, no
      cuenta. `more`: la cabecera `Link` dice que hay otra página. */
  const dependabotOf = (body, headers) => {
    if (!Array.isArray(body)) return null;
    const n = { critical: 0, high: 0, medium: 0, low: 0 };
    for (const a of body.slice(0, ALERTS_PAGE)) {
      if (a?.state !== 'open') continue;
      const sev = [a.security_advisory?.severity, a.security_vulnerability?.severity].find((s) => ALERT_SEVERITIES.includes(s));
      if (sev) n[sev]++;
    }
    return { state: 'ok', ...n, more: /\brel="next"/.test(headers?.get?.('Link') || '') };
  };
  /** Alertas de code scanning (ítem 296): una página de `/code-scanning/alerts?state=open`, como la de Dependabot. Cuenta
      las abiertas por la gravedad de seguridad de su regla; las que no tienen (las de calidad), aparte (`other`). `tools`:
      hasta tres herramientas, la de más alertas primero. Ni la regla, ni el archivo, ni el mensaje se copian. */
  const TOOLS_SHOWN = 3;
  const codeScanningOf = (body, headers) => {
    if (!Array.isArray(body)) return null;
    const n = { critical: 0, high: 0, medium: 0, low: 0, other: 0 };
    const tools = new Map();
    for (const a of body.slice(0, ALERTS_PAGE)) {
      if (a?.state !== 'open') continue;
      const sev = a.rule?.security_severity_level;
      n[ALERT_SEVERITIES.includes(sev) ? sev : 'other']++;
      const tool = oneLine(typeof a.tool?.name === 'string' ? a.tool.name.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '') : '', 40);
      if (tool) tools.set(tool, (tools.get(tool) || 0) + 1);
    }
    const top = [...tools].sort((x, y) => y[1] - x[1]).slice(0, TOOLS_SHOWN).map(([name, count]) => ({ name, count }));
    return { state: 'ok', ...n, tools: top, more: /\brel="next"/.test(headers?.get?.('Link') || '') };
  };
  /** Alertas de secretos expuestos (ítem 297): una página de `/secret-scanning/alerts?state=open`. La consulta lleva siempre
      `hide_secret=true`, y de la respuesta quedan solo cifras: cuántas hay, cuántas siguen funcionando según GitHub
      (`validity`) y hasta SECRET_TYPES_SHOWN clases de secreto, la de más alertas primero. Ni el secreto (un GitHub
      Enterprise viejo no conoce ese parámetro y lo mandaría), ni el archivo, ni quién lo subió se copian. */
  const SECRET_TYPES_SHOWN = 5;
  const secretsOf = (body, headers) => {
    if (!Array.isArray(body)) return null;
    const types = new Map();
    let total = 0, active = 0;
    for (const a of body.slice(0, ALERTS_PAGE)) {
      if (a?.state !== 'open') continue;
      total++;
      if (a.validity === 'active') active++;
      const said = [a.secret_type_display_name, a.secret_type].find((x) => typeof x === 'string' && x.trim()) || '';
      const type = oneLine(said.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ''), 60);
      if (type) types.set(type, (types.get(type) || 0) + 1);
    }
    const top = [...types].sort((x, y) => y[1] - x[1]).slice(0, SECRET_TYPES_SHOWN).map(([name, count]) => ({ name, count }));
    return { state: 'ok', total, active, types: top, more: /\brel="next"/.test(headers?.get?.('Link') || '') };
  };
  /** Hitos de GitHub (ítem 236): una página de `/milestones?state=open`, ordenada por fecha de vencimiento. La salud muestra
      hasta MILESTONES_SHOWN, el de fecha más cercana primero. */
  const MILESTONES_PAGE = 100; // el máximo de la API: lo que pasa de ahí no se pide (la salud dice que hay más)
  const MILESTONES_SHOWN = 10;
  const MILESTONE_TITLE = 120; // un título más largo se corta: es una fila del panel, no la descripción del hito
  const issueCount = (x) => (Number.isFinite(x) && x > 0 ? Math.floor(x) : 0); // una cifra rara cuenta 0
  /** Una página de hitos como `{ state: 'ok', list, total, more }`, o null si no es una lista. `list`: los abiertos, hasta
      MILESTONES_SHOWN, primero los que tienen fecha (la más cercana primero, vencidos incluidos) y después los que no (por
      número); de cada uno solo su número, su título, sus issues abiertos y cerrados y su fecha, nunca la descripción ni el
      creador. Un hito sin número entero o sin título se salta. `total`: los abiertos de la página; `more`: la cabecera
      `Link` dice que hay otra página. */
  const milestonesOf = (body, headers) => {
    if (!Array.isArray(body)) return null;
    const open = [];
    for (const m of body.slice(0, MILESTONES_PAGE)) {
      if (!m || m.state !== 'open' || !Number.isInteger(m.number) || m.number < 1) continue;
      const title = typeof m.title === 'string' ? m.title.replace(/\s+/g, ' ').trim().slice(0, MILESTONE_TITLE) : '';
      if (!title) continue;
      open.push({ number: m.number, title, open: issueCount(m.open_issues), closed: issueCount(m.closed_issues), due: Date.parse(m.due_on) || null });
    }
    open.sort((a, b) => (a.due && b.due ? a.due - b.due : a.due ? -1 : b.due ? 1 : 0) || a.number - b.number);
    return { state: 'ok', list: open.slice(0, MILESTONES_SHOWN), total: open.length, more: /\brel="next"/.test(headers?.get?.('Link') || '') };
  };
  /** Cuánto tarda el CI (ítem 259): una página de las corridas de Actions terminadas en la rama por defecto, de la más nueva a
      la más vieja, como `{ state: 'ok', list }`, o null si la respuesta no es una lista. `list`: por workflow (su id), su
      nombre, lo que tardó cada corrida con éxito en ms, desde que empezó su último intento (`runs`), y cuánto falla (ítem 277):
      cuántas terminaron bien o mal (`total`; una cancelada o saltada no dice nada del código), cuántas mal (`failed`) y cuántas
      bien pero tras repetirse (`retried`). Las de un PR no cuentan: la rama de un
      fork también puede llamarse `main`; ni las `dynamic`, que las arma GitHub (Dependabot, Pages) y no son el CI del repo. Una corrida sin fechas, o que «terminó» antes de empezar, no
      da un tiempo. */
  const CI_RUNS_PAGE = 100;
  const CI_FAILED = new Set(['failure', 'timed_out', 'startup_failure']);
  const CI_NAME = 80;
  const ciTimesOf = (body) => {
    if (!Array.isArray(body?.workflow_runs)) return null;
    const by = new Map();
    for (const r of body.workflow_runs.slice(0, CI_RUNS_PAGE)) {
      const failed = CI_FAILED.has(r?.conclusion);
      if (!(failed || r?.conclusion === 'success') || !Number.isInteger(r.workflow_id) || /^(pull_request|dynamic)/.test(r.event || '')) continue;
      const ms = Date.parse(r.updated_at) - Date.parse(r.run_started_at || r.created_at);
      const name = typeof r.name === 'string' ? r.name.replace(/\s+/g, ' ').trim().slice(0, CI_NAME) : '';
      if (!name) continue;
      if (!by.has(r.workflow_id)) by.set(r.workflow_id, { name, unnamed: r.conclusion === 'startup_failure', runs: [], total: 0, failed: 0, retried: 0 });
      const w = by.get(r.workflow_id);
      // un workflow que no pudo ni arrancar puede venir con su ruta de nombre: vale el de otra corrida
      if (w.unnamed && r.conclusion !== 'startup_failure') Object.assign(w, { name, unnamed: false });
      w.total++;
      if (failed) w.failed++;
      else {
        if (r.run_attempt > 1) w.retried++;
        if (ms >= 0) w.runs.push(ms);
      }
    }
    return { state: 'ok', list: [...by.values()].map(({ unnamed, ...w }) => w) };
  };
  /** El perfil de comunidad (ítem 262): el porcentaje que calcula GitHub y, de los archivos que recomienda, cuáles encontró,
      como `{ state: 'ok', pct, has: { readme: true… } }`, o null si la respuesta no es un perfil. */
  const COMMUNITY_FILES = ['readme', 'license', 'contributing', 'code_of_conduct', 'issue_template', 'pull_request_template'];
  const communityOf = (body) => {
    const pct = body?.health_percentage;
    if (!Number.isFinite(pct) || pct < 0 || pct > 100 || !body.files || typeof body.files !== 'object') return null;
    return { state: 'ok', pct: Math.round(pct), has: Object.fromEntries(COMMUNITY_FILES.map((k) => [k, !!body.files[k] || (k === 'code_of_conduct' && !!body.files.code_of_conduct_file)])) };
  };
  /** Los lenguajes del repo (ítem 271), de `{ nombre: bytes }`: `{ state: 'ok', list: [{ name, bytes }] }`, el que más pesa
      primero (vacía en un repo sin código), o null si la respuesta no es eso. */
  const LANGUAGES_MAX = 100; // GitHub no pone tope; con esto un repo raro no llena la memoria
  const languagesOf = (body) => {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    const list = Object.entries(body)
      .map(([name, bytes]) => ({ name: name.replace(/\s+/g, ' ').trim().slice(0, 60), bytes }))
      .filter((l) => l.name && Number.isFinite(l.bytes) && l.bytes > 0)
      .sort((a, b) => b.bytes - a.bytes || (a.name < b.name ? -1 : 1))
      .slice(0, LANGUAGES_MAX);
    return { state: 'ok', list };
  };
  /** Los issues abiertos con la etiqueta `good first issue` (ítem 272), los más nuevos primero: `{ state: 'ok', list: [{ number,
      title, created }], more }`, sin los PRs que la API mezcla, o null si la respuesta no es una lista.
      `more` dice que la página vino llena: puede haber más. */
  const STARTERS_PAGE = 50;
  const STARTER_TITLE = 120;
  /** Un título de afuera en una línea y con tope, para una fila de la salud. */
  const shortTitle = (s) => {
    const letters = [...String(s || '').replace(/\s+/g, ' ').trim()]; // por caracteres: cortar por el medio de un emoji deja un «�»
    return letters.length > STARTER_TITLE ? `${letters.slice(0, STARTER_TITLE - 1).join('')}…` : letters.join('');
  };
  const startersOf = (body) => {
    if (!Array.isArray(body)) return null;
    const list = body
      .filter((i) => i && !i.pull_request && Number.isInteger(i.number) && i.number > 0 && typeof i.title === 'string' && i.title.trim())
      .slice(0, STARTERS_PAGE)
      .map((i) => ({ number: i.number, title: shortTitle(i.title), created: Date.parse(i.created_at) || null }));
    return { state: 'ok', list, more: body.length >= STARTERS_PAGE };
  };
  /** Los issues abiertos con más 👍 (ítem 315), el más pedido primero: `{ list: [{ number, title, up, created }], path }`, sin los que no
      tienen ninguno ni los que llegan repetidos. GitHub los manda en `items`, con `number` y `reactions`; GitLab, en una lista, con `iid` y
      `upvotes`. `path`: dónde vive un issue en la web de cada uno. */
  const WANTED_PAGE = 5;
  const wantedOf = (body) => {
    const lab = Array.isArray(body);
    const items = lab ? body : body?.items;
    if (!Array.isArray(items)) return null;
    const list = items
      .filter((i) => i && !i.pull_request)
      .map((i) => ({ number: lab ? i.iid : i.number, title: shortTitle(i.title), up: Number(lab ? i.upvotes : i.reactions?.['+1']) || 0, created: Date.parse(i.created_at) || null }))
      .filter((i) => Number.isInteger(i.number) && i.number > 0 && i.up > 0 && i.title)
      .sort((a, b) => b.up - a.up)
      .slice(0, WANTED_PAGE);
    return { state: 'ok', list, path: lab ? '-/issues' : 'issues' };
  };
  /** Las corridas de Actions paradas en la protección de un entorno (ítem 321), la que empezó antes primero:
      `{ list: [{ id, name, title, branch, since }], total }`. `total` es el de GitHub: la página trae las más nuevas. */
  const WAITING_PAGE = 100;
  const waitingOf = (body) => {
    if (!Array.isArray(body?.workflow_runs)) return null;
    const list = body.workflow_runs
      .filter((r) => Number.isInteger(r?.id) && r.status === 'waiting')
      .map((r) => ({ id: r.id, name: shortTitle(r.name) || '', title: shortTitle(r.display_title) || '', branch: String(r.head_branch || ''), since: Date.parse(r.run_started_at || r.created_at) || null }))
      .sort((a, b) => (a.since || 0) - (b.since || 0));
    return { state: 'ok', list, total: Math.max(list.length, Number(body.total_count) || 0) };
  };
  /** Cuánto tardó en llegar la primera respuesta a cada issue de alguien de afuera (ítem 322): `{ rows: [{ number, wait }], from }`,
      con `wait` en ms o null sin respuesta. Cuenta el primer comentario de otra persona, no de un bot. Las dos páginas traen lo más
      nuevo: solo entran los issues abiertos desde `from`, el momento desde el que se tienen todos los issues y todos los comentarios. Lo que
      abre alguien del repo no espera respuesta de nadie y no cuenta. */
  const REPLY_PAGE = 100;
  const REPLY_DAYS = 90;
  const INSIDERS = ['OWNER', 'MEMBER', 'COLLABORATOR'];
  const firstReplies = (issues, comments, more = {}, now = Date.now()) => {
    if (!Array.isArray(issues) || !Array.isArray(comments)) return null;
    const bot = (u) => u?.type === 'Bot' || /\[bot\]$/i.test(u?.login || '');
    const when = (x) => Date.parse(x?.created_at) || 0;
    const since = (list, headers) => (list.length >= REPLY_PAGE || /\brel="next"/.test(headers?.get?.('Link') || '') ? Math.min(...list.map(when).filter(Boolean)) : 0);
    const from = Math.max(now - REPLY_DAYS * 864e5, since(issues, more.issues), since(comments, more.comments));
    const first = new Map(); // número -> [quién, cuándo] de sus comentarios
    for (const c of comments) {
      const n = Number(/\/issues\/(\d+)$/.exec(c?.issue_url || '')?.[1]);
      if (n && c.user?.login && !bot(c.user) && when(c)) (first.get(n) || first.set(n, []).get(n)).push([c.user.login, when(c)]);
    }
    const rows = issues
      .filter((i) => Number.isInteger(i?.number) && !i.pull_request && when(i) >= from && !bot(i.user) && !INSIDERS.includes(i.author_association))
      .map((i) => {
        const at = Math.min(...(first.get(i.number) || []).filter(([who]) => who !== i.user?.login).map(([, t]) => t));
        return { number: i.number, wait: Number.isFinite(at) ? Math.max(0, at - when(i)) : null };
      });
    return { state: 'ok', rows, from };
  };
  /** De qué hablan los issues abiertos de una página (ítem 332): `{ total, bare, kinds, labels: [[nombre, cuántos]] }`, la etiqueta más
      usada primero, `kinds` cuántas distintas hay y `bare` los que no llevan ninguna. */
  const labelsOf = (issues) => {
    const n = new Map();
    let bare = 0;
    for (const i of issues) {
      const names = new Set((Array.isArray(i.labels) ? i.labels : []).map((l) => (typeof l?.name === 'string' ? l.name.slice(0, 120) : '')).filter((x) => x.trim()));
      if (!names.size) bare++;
      for (const name of names) n.set(name, (n.get(name) || 0) + 1);
    }
    return { total: issues.length, bare, kinds: n.size, labels: [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 20) };
  };
  /** Los issues abiertos que tienen sub-issues (ítem 314), en el orden en que llegan: `{ list: [{ number, title, total, closed }], more }`,
      y las etiquetas de todos (`about`, ítem 332).
      `more`: la página vino llena y puede haber otros más atrás. */
  const PARENTS_PAGE = 100;
  const parentsOf = (body) => {
    if (!Array.isArray(body)) return null;
    const issues = body.filter((i) => i && !i.pull_request && Number.isInteger(i.number) && i.number > 0);
    const list = issues
      .filter((i) => i.sub_issues_summary?.total > 0)
      .map((i) => ({ number: i.number, title: shortTitle(i.title), total: i.sub_issues_summary.total, closed: Math.min(i.sub_issues_summary.total, Math.max(0, Number(i.sub_issues_summary.completed) || 0)) }));
    return { state: 'ok', list, more: body.length >= PARENTS_PAGE, about: labelsOf(issues) };
  };
  /** Los sub-issues de uno, los abiertos primero: `{ list: [{ number, title, closed, repo }] }`; `repo` solo si es de otro. */
  const subsOf = (home) => (body) => {
    if (!Array.isArray(body)) return null;
    const list = body
      .filter((i) => i && Number.isInteger(i.number) && i.number > 0)
      .map((i) => {
        const repo = /\/repos\/([\w-]+\/[\w.-]+)$/.exec(i.repository_url || '')?.[1] || home;
        return { number: i.number, title: shortTitle(i.title), closed: i.state === 'closed', repo: repo.toLowerCase() === home.toLowerCase() ? '' : repo };
      });
    return { state: 'ok', list: [...list.filter((i) => !i.closed), ...list.filter((i) => i.closed)] };
  };
  /** Los issues que cierra un PR (ítem 283): `{ list: [{ number, title, repo, url }], total }`, o null sin ninguno. `repo` solo si es
      de otro; el enlace se arma con sus partes. */
  const closesOf = (conn, home, web) => {
    const list = (Array.isArray(conn?.nodes) ? conn.nodes : [])
      .filter((i) => Number.isInteger(i?.number) && i.number > 0 && i.state !== 'CLOSED' && /^[\w-]+\/[\w.-]+$/.test(i.repository?.nameWithOwner || ''))
      .map((i) => {
        const repo = i.repository.nameWithOwner;
        return { number: i.number, title: U.truncate(String(i.title || '').replace(/\s+/g, ' ').trim(), CLOSES_TITLE), repo: repo.toLowerCase() === home.toLowerCase() ? '' : repo, url: `${web}/${repo}/issues/${i.number}` };
      });
    return list.length ? { list, total: Number.isInteger(conn.totalCount) ? conn.totalCount : list.length } : null;
  };
  /** Las descargas de los últimos releases (ítem 281), el más nuevo primero: `{ state: 'ok', list: [{ tag, time, downloads, files }] }`,
      solo los publicados que traen archivos, o null si la respuesta no es una lista. GitHub no cuenta las descargas del código fuente. */
  const HEALTH_RESERVE = 30; // sin token hay 60 por hora: con menos que esto, la salud pregunta antes de gastar
  const DOWNLOADS_PAGE = 10; // cada release trae todos sus archivos: una página de 100 puede pesar varios MB
  const downloadsOf = (body) => {
    if (!Array.isArray(body)) return null;
    const count = (a) => (Number.isFinite(a?.download_count) && a.download_count > 0 ? a.download_count : 0);
    const list = body
      .filter((r) => r && !r.draft && typeof r.tag_name === 'string' && r.tag_name && Array.isArray(r.assets) && r.assets.length)
      .slice(0, DOWNLOADS_PAGE)
      .map((r) => ({ tag: r.tag_name, time: Date.parse(r.published_at) || null, downloads: r.assets.reduce((sum, a) => sum + count(a), 0), files: r.assets.length }))
      .sort((a, b) => (b.time || 0) - (a.time || 0)); // GitHub ordena por la fecha del commit, no por la de publicación
    return { state: 'ok', list };
  };
  /** Visitas o clones de los últimos 14 días (ítem 288): `/traffic/views` o `/traffic/clones` como `{ state: 'ok', count,
      uniques, days: [{ day, n }] }` (el día, su medianoche UTC; GitHub no manda los días sin nada), o null si no se entiende. */
  const TRAFFIC_DAYS = 15; // 14 días, más el de hoy a medias
  const trafficCount = (x) => (Number.isFinite(x) && x > 0 ? Math.floor(x) : 0);
  const trafficOf = (key) => (body) => {
    if (!body || !Array.isArray(body[key])) return null;
    const days = body[key].slice(0, TRAFFIC_DAYS).map((d) => ({ day: Date.parse(d?.timestamp), n: trafficCount(d?.count) })).filter((d) => d.day);
    return { state: 'ok', count: trafficCount(body.count), uniques: trafficCount(body.uniques), days };
  };
  /** De dónde llegan las visitas: `/traffic/popular/referrers`, hasta 10, el de más visitas primero. */
  const referrersOf = (body) => {
    if (!Array.isArray(body)) return null;
    const list = body.slice(0, 10).filter((r) => typeof r?.referrer === 'string' && r.referrer);
    return { state: 'ok', list: list.map((r) => ({ name: U.truncate(r.referrer, 80), count: trafficCount(r.count), uniques: trafficCount(r.uniques) })) };
  };
  /** Discusiones de GitHub sin respuesta (ítem 238): una página de `repository.discussions(answered: false)` por GraphQL, de
      la más vieja a la más nueva. La salud muestra hasta DISCUSSIONS_SHOWN. */
  const DISCUSSIONS_PAGE = 100; // el máximo de GraphQL: lo que pasa de ahí no se pide (la salud dice que hay más)
  const DISCUSSIONS_SHOWN = 5;
  const DISCUSSION_TITLE = 120; // un título más largo se corta: es una fila del panel, no la discusión
  const DISCUSSION_CATEGORY = 60;
  const oneLine = (x, max) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const DISCUSSIONS_QUERY = `query($owner: String!, $name: String!) {
    repository(owner: $owner, name: $name) {
      hasDiscussionsEnabled
      discussions(first: ${DISCUSSIONS_PAGE}, answered: false, states: [OPEN], orderBy: { field: CREATED_AT, direction: ASC }) {
        pageInfo { hasNextPage }
        nodes { number title createdAt closed isAnswered category { name isAnswerable } }
      }
    }
  }`;
  /** La respuesta de esa consulta como `{ state: 'ok', list, total, more }`; `{ state: 'none' }` si el repo no tiene las
      discusiones activadas; null si no se entiende. Sin respuesta es una discusión abierta de una categoría de preguntas
      (las que aceptan una respuesta, como «Q&A») sin respuesta marcada: un anuncio o una idea no esperan una. `list`: hasta
      DISCUSSIONS_SHOWN, la más vieja primero; de cada una solo su número, su título, el nombre de su categoría y cuándo se
      abrió, nunca el texto ni quién la abrió. Una sin número entero o sin título se salta. `total`: las sin respuesta de la
      página; `more`: GraphQL dice que hay otra página. */
  const discussionsOf = (repo) => {
    if (!repo || typeof repo !== 'object') return null;
    if (repo.hasDiscussionsEnabled === false) return { state: 'none' };
    const conn = repo.discussions;
    if (!conn || !Array.isArray(conn.nodes)) return null;
    const open = [];
    for (const d of conn.nodes.slice(0, DISCUSSIONS_PAGE)) {
      if (!d || !Number.isInteger(d.number) || d.number < 1 || d.closed === true || d.isAnswered === true || d.category?.isAnswerable !== true) continue;
      const title = oneLine(d.title, DISCUSSION_TITLE);
      if (!title) continue;
      open.push({ number: d.number, title, category: oneLine(d.category.name, DISCUSSION_CATEGORY), created: Date.parse(d.createdAt) || null });
    }
    open.sort((a, b) => (a.created && b.created ? a.created - b.created : a.created ? -1 : b.created ? 1 : 0) || a.number - b.number);
    return { state: 'ok', list: open.slice(0, DISCUSSIONS_SHOWN), total: open.length, more: conn.pageInfo?.hasNextPage === true };
  };
  /** Avisos de seguridad publicados del repo (ítem 237): una página de `/security-advisories?state=published`, los más
      recientes primero. La salud cuenta los de la página por gravedad y lista los ADVISORIES_SHOWN más nuevos. */
  const ADVISORIES_PAGE = 100; // el máximo de la API: con más, la salud dice que las cifras son de los 100 más recientes
  const ADVISORIES_SHOWN = 5;
  const ADVISORY_SUMMARY = 160; // un resumen más largo se corta: es una fila del panel, no el aviso entero
  const ADVISORY_LEVELS = ['critical', 'high', 'medium', 'low'];
  const GHSA = /^GHSA(-[23456789cfghjmpqrvwx]{4}){3}$/; // el identificador de un aviso de GitHub: con él se arma el enlace
  const CVE = /^CVE-\d{4}-\d{4,7}$/;
  /** Una página de avisos como `{ state: 'ok', counts, list, total, more }`, o null si no es una lista. `counts`: cuántos
      de cada gravedad (`unknown`: sin una de las cuatro); `list`: hasta ADVISORIES_SHOWN, el publicado más nuevo primero,
      de cada uno solo su identificador GHSA, su CVE (null si no tiene uno que se entienda), su gravedad, su resumen (como
      texto, en una línea y cortado) y cuándo se publicó; nunca la descripción, los paquetes, quién lo informó ni sus
      créditos. Un aviso sin un GHSA válido o sin resumen se salta. `page`: cuántos trajo la página (de ellos salen las cifras); `more`: la cabecera `Link` dice que hay otra página. */
  const advisoriesOf = (body, headers) => {
    if (!Array.isArray(body)) return null;
    const counts = { critical: 0, high: 0, medium: 0, low: 0, unknown: 0 };
    const all = [];
    for (const a of body.slice(0, ADVISORIES_PAGE)) {
      if (!a || (a.state && a.state !== 'published') || typeof a.ghsa_id !== 'string' || !GHSA.test(a.ghsa_id)) continue;
      const summary = typeof a.summary === 'string' ? a.summary.replace(/\s+/g, ' ').trim().slice(0, ADVISORY_SUMMARY) : '';
      if (!summary) continue;
      const severity = ADVISORY_LEVELS.includes(a.severity) ? a.severity : null;
      counts[severity || 'unknown']++;
      all.push({ ghsa: a.ghsa_id, cve: typeof a.cve_id === 'string' && CVE.test(a.cve_id) ? a.cve_id : null, severity, summary, published: Date.parse(a.published_at) || null });
    }
    all.sort((a, b) => (b.published || 0) - (a.published || 0));
    return { state: 'ok', counts, list: all.slice(0, ADVISORIES_SHOWN), total: all.length, page: Math.min(body.length, ADVISORIES_PAGE), more: /\brel="next"/.test(headers?.get?.('Link') || '') };
  };
  /** Las revisiones de un PR como las da `/pulls/:n/reviews` (ítem 223), con su hora y su tipo como los del feed de
      eventos: aprobada (`review-ok`), con cambios pedidos (`review-changes`) o de comentario, descartada incluida (`review`,
      como la trae el feed). Una pendiente (sin enviar: solo la ve su autor) o sin una fecha que se entienda no cuenta. */
  const reviewsOf = (list) => {
    const out = [];
    for (const r of list) {
      const state = String(r?.state || '').toUpperCase();
      const time = Date.parse(r?.submitted_at);
      if (state === 'PENDING' || !(time > 0)) continue;
      out.push({ kind: state === 'APPROVED' ? 'review-ok' : state === 'CHANGES_REQUESTED' ? 'review-changes' : 'review', time });
    }
    return out;
  };
  const PAGE = 100; // ramas por consulta al listarlas (el máximo de GitHub)
  const FIRST = 10; // commits que pide primero cada rama nueva; casi siempre bastan para tocar lo ya cargado
  const BATCH_MS = 4000; // tiempo por ciclo para listar ramas y traer historia; el resto, en el ciclo siguiente
  const FIRST_MS = 1500; // el primer ciclo es corto: que el grafo aparezca rápido
  const REQUEST_MS = 30000; // tope por consulta: una conexión colgada no deja el ciclo trabado para siempre
  const OWNERS_RETRY_MS = 5 * 60e3; // un CODEOWNERS que no se pudo pedir se vuelve a pedir pasado esto
  const OFFLINE_MS = 30000; // sin red se espera al aviso del navegador; esto es por si no llega
  // un repo vacío no se llena solo en segundos: se mira cada minuto hasta su primer push (sin token, cada 5: cada
  // intento gasta unas 3 consultas de las 60 por hora, y la cuota se comparte con los demás repos seguidos)
  const EMPTY_MS = 60000;
  const EMPTY_ANON_MS = 300000;
  /** Errores de una consulta secundaria (tags, forks, despliegues…) que se dejan pasar: la función queda vacía y el ciclo sigue. */
  const SOFT = new Set(['http', 'notfound', 'auth', 'empty']);
  /** Errores que cortan el ciclo entero: una consulta secundaria que falla así no los tapa. */
  const HARD = new Set(['rate', 'network', 'auth', 'aborted']);
  const hard = (err) => HARD.has(err?.kind);
  /** Errores que dicen que una función no está disponible (y no va a estarlo): los demás, como un 5xx
      suelto, se reintentan en el ciclo siguiente en vez de apagarla para toda la sesión. */
  const unavailable = (err) => err?.kind === 'graphql' || err?.kind === 'notfound' || [400, 403, 404, 410, 422].includes(err?.status);

  class ApiError extends Error {
    constructor(message, { status = 0, kind = 'http', resetAt = 0, git = false } = {}) {
      super(i18n.text(message));
      this.msg = message; // el mensaje diferido, para mostrarlo en el idioma activo
      this.status = status;
      this.kind = kind;
      this.resetAt = resetAt;
      this.git = git; // lo dijo el git de esta máquina, no un servicio (js/sources/local.js)
    }
  }

  /** La clave del texto de un fallo al editar: editor.noToken y editor.noWrite (no se puede ni intentar) o editor.err.<kind>. */
  const editKey = (kind) => (kind === 'noToken' || kind === 'noWrite' ? 'editor.' + kind : 'editor.err.' + kind);

  /** Un fallo al editar que el editor dice con su propio texto. */
  function editError(kind) {
    const err = new ApiError(M(editKey(kind)), { kind: 'edit' });
    err.editKind = kind;
    return err;
  }

  /** Lo que la ficha dice de las reglas de una rama, siempre en el mismo orden (ver branchRules). Las de otros tipos (un
      patrón para el mensaje o el correo, despliegues, análisis de código…) no se dicen. */
  function branchRuleList(data) {
    const of = (type) => (Array.isArray(data) ? data : []).filter((r) => r?.type === type);
    const out = [];
    const prs = of('pull_request');
    if (prs.length) out.push({ rule: 'pr', n: Math.max(0, ...prs.map((r) => Number(r.parameters?.required_approving_review_count) || 0)) });
    const names = [...new Set(of('required_status_checks').flatMap((r) => r.parameters?.required_status_checks || []).map((c) => c?.context).filter((c) => typeof c === 'string' && c))];
    if (names.length) out.push({ rule: 'checks', names });
    for (const [type, rule] of [['update', 'update'], ['non_fast_forward', 'push'], ['deletion', 'delete'], ['required_signatures', 'signed'], ['required_linear_history', 'linear'], ['merge_queue', 'queue']]) if (of(type).length) out.push({ rule });
    return out;
  }

  class GitHubSource extends U.Emitter {
    constructor({ owner, name, token = '', depth = 40, filter = '', pins = [], apiUrl = '', marks = true }) {
      super();
      this.ep = endpoints(apiUrl) || endpoints(''); // una dirección que no sea https no se usa: queda GitHub.com
      this.owner = owner;
      this.name = name;
      this.token = token;
      this.depth = depth;
      this.marks = marks;
      this.filter = filter.trim();
      this.pins = new Set(pins);
      this.mode = token ? 'graphql' : null;
      this.data = {
        repo: { owner, name, defaultBranch: null, url: `${this.ep.web}/${owner}/${name}`, demo: false },
        branches: new Map(), // ramas dibujadas: las que ya tienen su historia
        commits: new Map(),
        pulls: new Map(),
        ci: new Map(), // rama -> 'success' | 'failure' | 'pending': el estado de los checks de su cabeza
        tags: new Map(), // commit -> [nombre de tag]
        tagsMore: false, // hay más tags que los que se pidieron
        deploys: new Map(), // entorno -> { id, sha, ref, at }: el último despliegue de cada uno (at: cuándo se creó)
        deployStatus: new Map(), // id del despliegue -> { state, at }: su último estado (`/statuses`) y cuándo se preguntó
        forks: [], // forks con actividad reciente, el push más nuevo primero
        pins: this.pins, // van justo debajo de la rama por defecto (ver layout.js)
        mode: null,
        totalBranches: 0,
        totalExact: true,
        matchingBranches: null,
        pending: 0, // ramas que existen y esperan su historia para dibujarse
        totalPulls: 0,
        loaded: false,
      };
      this.ciSha = new Map(); // modo REST: rama -> commit cuyos checks ya se preguntaron
      this.known = new Map(); // ramas que existen y se quieren mostrar: nombre -> { sha, date, at, fresh, miss }
      this.listing = null; // listado de todas las ramas en curso (modo graphql): { after, startedAt, pages }
      this.listedAt = 0;
      this.listedOnce = false;
      this.listPages = 1;
      this.pushedAt = new Map(); // último push o borrado conocido por rama: nombre -> { time, deleted }
      this.freshRefs = new Set(); // ramas con actividad nueva (push, creación o borrado) desde el ciclo anterior
      this.seenActivity = new Set();
      this.activityOk = true;
      this.remoteHeads = new Map(); // modo list: todas las ramas
      this.refLatest = new Map(); // último tipo de evento por rama (para el modo events)
      this.recentRefs = [];
      this.seenEvents = new Set();
      this.prInfo = new Map(); // número -> { title, draft } de PRs que solo conocemos por eventos (o null)
      this.prHeads = new Set();
      this.kept = new Set(); // commits traídos con «Cargar más»: gc() no los recorta por viejos (solo si ninguna rama los alcanza)
      this.kids = null; // commit -> hijos, para saber qué ramas contienen un commit (se rehace al cambiar los commits)
      this.etags = new Map();
      this.lastPoll = {};
      this.missing = new Set(); // los campos de GQL_OPTIONAL que este servidor no conoce
      this.healthAsks = new Map(); // las consultas en curso que pidió el panel de salud, por lo que llenan
      this.eventsInterval = 60;
      this.rate = null;
      this.gqlRate = null;
      this.cost = 0;
      this.gqlCost = 0;
      this.bulkCost = 0; // lo gastado en traer ramas que esperaban o en listarlas: no marca el ritmo de los ciclos
      this.avgCost = 3;
      this.failures = 0;
      this.running = false;
      this.paused = false;
      this.busy = false;
      // pedidos de volver a elegir las ramas visibles (filtro o fijadas nuevos) y hasta cuál se atendió:
      // así un cambio que llega a mitad de un ciclo, o un ciclo que falla, no se pierden
      this.reseed = 0;
      this.reseeded = 0;
      this.more = false; // quedan ramas por cargar: el próximo ciclo va enseguida
      this.calm = false; // el ciclo sumó ramas que esperaban: el grafo las agrega sin efectos de llegada
      this.timer = null;
      this.nextAt = null; // cuándo toca el próximo ciclo: para adelantarlo si vuelve la red o la pestaña
      this.lastTry = 0;
      this.limitedUntil = 0; // cuota agotada hasta entonces: no vale la pena insistir antes
      this.offline = false;
      this.avgRest = 1; // gasto REST por ciclo en modo GraphQL (actividad, eventos, comparaciones)
      this.share = 1; // fuentes que consultan a la vez con la misma cuota (varios repos seguidos): cada una cuida su parte
      this.halt = null; // AbortController de esta conexión: stop() corta las consultas en curso
      this.watching = false;
      this.onWake = (ev) => {
        if (ev.type === 'visibilitychange' && document.hidden) return;
        this.nudge(ev.type);
      };
    }

    get base() {
      return `/repos/${this.owner}/${this.name}`;
    }

    /** La clave de un texto que nombra al servicio (GitHub, sus PRs): otra fuente la cambia por la suya. */
    term(key) {
      return key;
    }

    /* ---------- ciclo de vida ---------- */

    start() {
      this.wake();
      this.emitStatus('loading', M(this.term('status.connecting')));
      this.loop();
    }

    stop() {
      this.running = false;
      this.unschedule();
      this.halt?.abort(); // las consultas en curso se cortan: nadie va a usar su respuesta
      this.watch(false);
    }

    /** Deja la fuente lista para consultar: al arrancar y al revivirla tras detenerla o tras un error fatal. */
    wake() {
      this.running = true;
      if (!this.halt || this.halt.signal.aborted) this.halt = new AbortController();
      this.watch(true);
    }

    /** Avisos del navegador que adelantan el ciclo: volvió la red, la pestaña volvió al frente o la descongeló. */
    watch(on) {
      if (this.watching === on) return;
      this.watching = on;
      const fn = on ? 'addEventListener' : 'removeEventListener';
      for (const type of ['online', 'pageshow']) window[fn](type, this.onWake);
      for (const type of ['visibilitychange', 'resume']) document[fn](type, this.onWake);
    }

    unschedule() {
      clearTimeout(this.timer);
      this.timer = null;
      this.nextAt = null;
    }

    schedule(delay) {
      this.unschedule();
      this.nextAt = Date.now() + delay;
      this.timer = setTimeout(() => this.loop(), delay);
    }

    setPaused(paused) {
      this.paused = paused;
      this.unschedule();
      if (paused) this.emitStatus('paused');
      else if (!this.running) this.refreshNow(); // se había detenido por un error fatal: reanudar es reintentar
      else if (this.busy) this.emitStatus(this.throttled ? 'limited' : 'live', null, null, null, { syncing: true }); // el ciclo en curso programa el siguiente
      else this.loop();
    }

    refreshNow() {
      if (!this.running) {
        this.wake();
        this.emitStatus('loading', M('status.retrying'));
      }
      this.unschedule();
      if (this.busy) this.again = true;
      else this.loop();
    }

    setFilter(filter) {
      this.filter = filter.trim();
      this.reseed++;
      if (this.data.loaded) this.refreshNow();
    }

    setPins(pins) {
      this.pins = new Set(pins);
      this.data.pins = this.pins;
      this.reseed++;
      if (this.data.loaded) this.refreshNow();
    }

    /**
     * Si ya tocaba consultar (el navegador frena los temporizadores de las pestañas de atrás) o se
     * estaba esperando para reintentar tras un error, se consulta ahora. Con la cuota agotada no:
     * hasta que se renueve no hay nada que hacer.
     */
    nudge(type) {
      if (!this.running || this.paused || this.busy) return;
      const now = Date.now();
      if (now < this.limitedUntil) return;
      const waiting = this.status?.state === 'error' && navigator.onLine !== false;
      // volvió la red: se reintenta ya; el freno de 2 s es para los demás avisos, que llegan en cadena
      const reconnect = waiting && (type === 'online' || this.offline);
      if (!reconnect && now - this.lastTry < 2000) return;
      const due = this.nextAt != null && this.nextAt - now <= 1000;
      if (due || waiting) this.loop();
    }

    /**
     * Un ciclo: consulta, avisa lo nuevo y deja programado el siguiente. Si algo falla, reintenta
     * cada vez más espaciado (salvo que GitHub diga cuánto esperar); sin red, espera a que vuelva.
     */
    async loop() {
      this.unschedule();
      if (!this.running || this.paused || this.busy) return;
      this.busy = true;
      this.again = false;
      this.lastTry = Date.now();
      let delay = null;
      try {
        const initial = !this.data.loaded;
        if (initial) this.emitStatus('loading', M('status.loadingBranches'));
        else this.emitStatus(this.throttled ? 'limited' : 'live', null, null, null, { syncing: true });
        const activities = await this.poll(initial);
        this.data.loaded = true;
        this.failures = 0;
        this.offline = false;
        this.limitedUntil = 0;
        this.lastOk = Date.now();
        if (!this.running) return;
        this.emit('update', { activities, initial, calm: this.calm });
        delay = this.nextDelay();
        // pidieron actualizar durante el ciclo (botón, filtro, fijadas), o queda un cambio de filtro o fijadas sin atender
        if ((this.again || this.reseed !== this.reseeded) && !this.exhausted) delay = 0;
        else if (this.more && !this.throttled) delay = Math.min(delay, 250); // quedan ramas por cargar: se sigue enseguida
        // si pausaron a mitad del ciclo, el estado lo pone el final
        if (!this.paused) this.emitStatus(this.throttled ? 'limited' : 'live', null, delay, null, { syncing: delay < 1000 });
      } catch (err) {
        if (!this.running) return;
        // el ciclo se cortó: el feed se vuelve a pedir entero, así sus eventos aún no vistos no se pierden tras un 304
        this.etags.delete('events');
        if (err.kind === 'aborted') delay = 0; // stop() cortó el ciclo y refreshNow() revivió la fuente: se empieza de nuevo
        else {
          const offline = navigator.onLine === false;
          const fatal = !this.data.loaded && (err.kind === 'notfound' || err.kind === 'auth');
          if (err.kind === 'rate') {
            // la cuota se agotó: se espera justo hasta que se renueve, y no cuenta como fallo
            this.limitedUntil = err.resetAt;
            delay = Math.max(5000, err.resetAt - Date.now() + 2000);
          } else if (offline) delay = OFFLINE_MS; // sin red no se insiste: el aviso del navegador adelanta el reintento
          else if (err.kind === 'empty') delay = this.emptyMs(); // nada falla: el repo todavía no tiene commits
          else {
            // cada fallo seguido espera el doble (5 s, 10 s… hasta 5 min), con algo de azar: que no reintenten todos a la vez
            this.failures++;
            delay = Math.min(300000, Math.round(2500 * 2 ** Math.min(this.failures, 7) * (0.8 + 0.4 * Math.random())));
          }
          this.offline = offline;
          if (!(err instanceof ApiError)) console.error(err);
          // el navegador ya dice que no hay red: ni el visor ni el servicio tienen que ver. Un repo de esta máquina no usa la red
          const msg = offline && err.kind === 'network' ? M('err.offline') : err.msg || err.message;
          this.emitStatus('error', msg, fatal ? null : delay, err, { offline });
          if (fatal) this.running = false;
        }
      } finally {
        this.busy = false;
      }
      if (this.paused) this.emitStatus('paused');
      else if (this.running && delay != null) this.schedule(delay);
    }

    /**
     * Espacia los ciclos para que la cuota alcance hasta su próximo reinicio: la de GraphQL y la
     * de REST, cada una con lo que gasta un ciclo normal (sin lo de cargar ramas que esperaban).
     * La cuota es de la cuenta (o de la IP sin token): si se siguen varios repos, cada fuente
     * cuenta como si las demás gastaran lo mismo que ella.
     */
    nextDelay() {
      const base = this.token ? 10000 : 60000;
      const gql = this.mode === 'graphql';
      const share = Math.max(1, this.share || 1);
      this.avgCost = this.avgCost * 0.6 + Math.max(1, (gql ? this.gqlCost : this.cost) - this.bulkCost) * 0.4;
      if (gql) this.avgRest = this.avgRest * 0.6 + this.cost * 0.4;
      this.exhausted = false;
      let delay = base;
      const fit = (rate, avg, reserve) => {
        if (!rate) return;
        const secsLeft = rate.reset - Date.now() / 1000;
        if (secsLeft <= 1) return; // ya se renovó (o está por hacerlo): el próximo ciclo trae la cuota nueva
        const usable = rate.remaining - reserve;
        if (usable <= 0) {
          this.exhausted = true;
          delay = Math.max(delay, secsLeft * 1000 + 2000);
        } else delay = Math.max(delay, Math.min((secsLeft / (usable / avg)) * 1000, secsLeft * 1000 + 2000));
      };
      fit(gql ? this.gqlRate : this.rate, this.avgCost * share, this.token ? 50 : 2);
      if (gql) fit(this.rate, this.avgRest * share, 50);
      this.throttled = delay > base * 1.5;
      return delay;
    }

    emitStatus(state, message = null, delay = null, error = null, extra = null) {
      const gql = this.mode === 'graphql';
      this.status = {
        state,
        message,
        error,
        rate: gql ? this.gqlRate : this.rate,
        rateLabel: gql ? 'GraphQL' : 'API',
        nextAt: delay != null ? Date.now() + delay : null,
        lastOk: this.lastOk || null,
        authenticated: !!this.token,
        mode: this.mode,
        syncing: false, // hay un ciclo en curso (o empieza enseguida): "actualizando…"
        offline: false, // el navegador dice que no hay red: se espera a que vuelva
        ...extra,
      };
      this.emit('status', this.status);
    }

    /* ---------- HTTP ---------- */

    async api(path, { cacheKey = null, allow = [] } = {}) {
      const headers = { Accept: 'application/vnd.github+json' };
      if (this.token) headers.Authorization = `Bearer ${this.token}`;
      const cached = cacheKey ? this.etags.get(cacheKey) : null;
      if (cached) headers['If-None-Match'] = cached.etag;

      const { res, body } = await this.request(this.ep.api + path, { headers, cache: 'no-store', emptyOk: allow.includes(202) });
      this.readRate(res);
      if (res.status === 304 && cached) {
        if (!this.token) this.cost++; // sin token, los 304 sí cuentan
        return { data: cached.data, fresh: false, headers: res.headers };
      }
      this.cost++;
      if (allow.includes(res.status)) return { data: null, fresh: true, status: res.status, headers: res.headers };
      if (!res.ok) throw this.toError(res, body);
      const etag = res.headers.get('ETag');
      if (cacheKey && etag) this.etags.set(cacheKey, { etag, data: body });
      return { data: body, fresh: true, headers: res.headers };
    }

    async gql(query, variables = {}) {
      const { res, body } = await this.request(this.ep.graphql, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, variables: { owner: this.owner, name: this.name, ...variables } }),
        cache: 'no-store',
      });
      this.readRate(res);
      if (!res.ok) throw this.toError(res, body);
      const rl = body?.data?.rateLimit;
      if (rl) this.gqlRate = { limit: rl.limit, remaining: rl.remaining, reset: Date.parse(rl.resetAt) / 1000 };
      this.gqlCost += rl?.cost || 1;
      if (body?.errors?.length && !body.data?.repository) {
        const e = body.errors[0];
        if (e.type === 'NOT_FOUND') throw this.notFound();
        if (e.type === 'RATE_LIMITED')
          throw new ApiError(M('err.rateGraphql'), {
            kind: 'rate',
            resetAt: (this.gqlRate?.reset || Date.now() / 1000 + 60) * 1000,
          });
        const err = new ApiError(M('err.graphql', { message: e.message }), { kind: 'graphql' });
        err.detail = String(e.message || ''); // el texto de GitHub sin traducir: dice qué campo no conoce su esquema
        throw err;
      }
      return body?.data;
    }

    /**
     * Una consulta a GitHub con su respuesta ya leída. Si no llega entera en REQUEST_MS se corta y
     * cuenta como fallo de red (se reintenta); si la fuente se detuvo mientras tanto, se corta y no
     * cuenta como nada. Con `raw`, el cuerpo queda como texto (un diff), sin leerlo como JSON; con `bytes`, tal como llegó.
     */
    async request(url, { raw = false, bytes = false, emptyOk = false, ...opts } = {}) {
      const halt = this.halt || (this.halt = new AbortController());
      const stopped = () => new ApiError(M(this.term('err.network')), { kind: 'aborted' });
      if (halt.signal.aborted) throw stopped();
      const ctl = new AbortController();
      const onHalt = () => ctl.abort();
      halt.signal.addEventListener('abort', onHalt, { once: true });
      let late = false;
      const timer = setTimeout(() => {
        late = true;
        ctl.abort();
      }, REQUEST_MS);
      try {
        const res = await (this.fetcher || (GB.host?.active ? GB.host.fetch : fetch))(url, { ...opts, signal: ctl.signal }); // en modo anfitrión (marco aislado) la red es del anfitrión; una fuente con su propio camino (Gerrit, por la app de escritorio) lo pone en `fetcher`
        let body = null;
        if (res.status !== 204 && res.status !== 304) {
          if (bytes) return { res, body: new Uint8Array(await res.arrayBuffer()) };
          const text = await res.text(); // el cuerpo también entra en el tope de tiempo
          if (raw) return { res, body: text };
          try {
            body = text ? JSON.parse(text) : null;
          } catch {
            body = undefined;
          }
          if (res.ok && !(emptyOk && res.status === 202) && !body) throw new ApiError(M(this.term('err.network')), { kind: 'network' }); // llegó vacía o cortada (salvo el 202, «todavía calculando», de quien lo admite: puede venir sin cuerpo)
        }
        return { res, body };
      } catch (err) {
        if (err instanceof ApiError) throw err;
        if (halt.signal.aborted) throw stopped();
        throw new ApiError(M(this.term(late ? 'err.timeout' : 'err.network')), { kind: 'network' });
      } finally {
        clearTimeout(timer);
        halt.signal.removeEventListener('abort', onHalt);
      }
    }

    readRate(res) {
      const limit = Number(res.headers.get('X-RateLimit-Limit'));
      const remaining = res.headers.get('X-RateLimit-Remaining');
      const reset = Number(res.headers.get('X-RateLimit-Reset'));
      const resource = res.headers.get('X-RateLimit-Resource');
      if (!limit || remaining == null) return;
      const rate = { limit, remaining: Number(remaining), reset };
      if (resource === 'graphql') this.gqlRate = rate;
      else if (!resource || resource === 'core') this.rate = rate;
    }

    /** El repo no tiene ningún commit todavía (REST: 409 «Git Repository is empty»; GraphQL: sin rama por defecto ni ramas; en los demás
        servicios, el listado de ramas vacío). */
    empty() {
      return new ApiError(M('err.empty', { repo: `${this.owner}/${this.name}` }), { status: 409, kind: 'empty' });
    }

    /** Cada cuánto se mira un repo vacío. Los 5 minutos son por las 60 consultas por hora de GitHub sin token; los demás dan más. */
    emptyMs() {
      return this.token || (this.host && this.host !== 'github') ? EMPTY_MS : EMPTY_ANON_MS;
    }

    notFound() {
      return new ApiError(M('err.notFound', { repo: `${this.owner}/${this.name}` }), { status: 404, kind: 'notfound' });
    }

    toError(res, body) {
      const msg = body?.message || res.statusText || '';
      if (res.status === 401) {
        return new ApiError(M('err.auth'), { status: 401, kind: 'auth' });
      }
      const retryAfter = Number(res.headers.get('Retry-After')); // límite secundario: GitHub dice cuánto esperar
      const secondary = /secondary rate limit/i.test(msg); // y si no lo dice, pide esperar un minuto
      const limited = retryAfter > 0 || secondary || (this.rate?.remaining === 0 && res.headers.get('X-RateLimit-Resource') !== 'graphql') || /rate limit/i.test(msg);
      if ((res.status === 403 || res.status === 429) && limited) {
        const reset = Number(res.headers.get('X-RateLimit-Reset'));
        const resetAt = retryAfter ? Date.now() + retryAfter * 1000 : !secondary && reset ? reset * 1000 : Date.now() + 60000;
        return new ApiError(M(this.token ? 'err.rate' : 'err.rateAnon'), { status: res.status, kind: 'rate', resetAt });
      }
      if (res.status === 404) return Object.assign(this.notFound(), { said: msg }); // `said`: lo que dijo GitHub, para distinguir casos; no se muestra
      // GitHub responde 409 «Git Repository is empty» a las ramas y los commits de un repo sin ningún commit
      if (res.status === 409 && /repository is empty/i.test(msg)) return this.empty();
      const err = new ApiError(msg ? M('err.http', { status: res.status, message: msg }) : M('err.httpNoMessage', { status: res.status }), {
        status: res.status,
        kind: 'http',
      });
      return Object.assign(err, { said: msg });
    }

    /* ---------- sondeo ---------- */

    due(name) {
      const period = {
        pulls: this.token ? 10000 : 180000,
        events: Math.max(this.eventsInterval * 1000, this.token ? 30000 : 120000),
        count: 15 * 60000,
        marks: 15 * 60000,
      }[name];
      return Date.now() - (this.lastPoll[name] || 0) >= period - 500;
    }

    spent() {
      return this.mode === 'graphql' ? this.gqlCost : this.cost;
    }

    async poll(initial) {
      this.cost = 0;
      this.gqlCost = 0;
      this.bulkCost = 0;
      this.calm = false;
      this.seenNow = []; // eventos leídos en este ciclo: se dan por vistos solo si el ciclo termina bien
      const acts = [];
      const reseed = this.reseed;
      const quiet = initial || reseed !== this.reseeded;
      const deadline = Date.now() + (initial ? FIRST_MS : BATCH_MS);
      if (initial) await this.loadRepo(acts);
      if (reseed !== this.reseeded) this.prune();

      if (this.mode === 'graphql') {
        try {
          await this.syncGraphQL(acts, quiet, deadline);
        } catch (err) {
          // un error pasajero (5xx) corta el ciclo y se reintenta; solo se pasa a REST si GraphQL no está disponible
          if (this.data.loaded || !unavailable(err)) throw err;
          console.warn('GraphQL no disponible, se usa REST:', err.message);
          this.mode = null;
        }
      }
      if (!this.mode) await this.detectRestMode();
      if (this.mode === 'list') await this.syncBranchList(acts, quiet);
      else if (this.mode === 'events') await this.syncFromEvents(acts, initial, quiet);

      if (this.mode !== 'graphql' && (initial || this.due('pulls'))) await this.syncPulls(acts, initial);
      const before = this.spent();
      await this.fillBacklog(deadline);
      this.bulkCost += this.spent() - before;
      if (this.mode && this.mode !== 'graphql') await this.syncCiRest(acts, quiet);
      if (this.marks && (initial || this.due('marks'))) await this.syncMarks();
      if (!initial && this.mode !== 'events' && this.due('events')) await this.syncEvents(acts, false);
      if (this.mode === 'events' && this.due('count')) await this.countBranches();

      await this.completePushes(acts);
      for (const id of this.seenNow) this.seenEvents.add(id);
      this.forgetOldEvents();
      this.data.mode = this.mode;
      this.reseeded = reseed;
      this.gc();
      this.countPending();
      return acts;
    }

    /** Tags (nombre -> commit) y último despliegue de cada entorno: 2 consultas cada 15 minutos, con ETag.
        Si fallan (repo sin permisos, sin despliegues) el grafo sigue sin ellas; la cuota agotada o la red caída cortan el ciclo.
        Un fallo del servicio al pedir los despliegues queda en `data.deploysFailed`: la salud lo dice y vuelve a preguntar. */
    async syncMarks() {
      this.lastPoll.marks = Date.now();
      const get = async (path, cacheKey) => {
        try {
          return (await this.api(`${this.base}/${path}`, { cacheKey })).data;
        } catch (err) {
          if (!SOFT.has(err.kind)) throw err; // cuota, red o corte: el ciclo lo maneja
          return err.status >= 500 ? undefined : null; // undefined: falló el servicio, no es que no haya
        }
      };
      const tags = await get('tags?per_page=100', 'tags');
      if (Array.isArray(tags)) {
        const byCommit = new Map();
        for (const t of tags) {
          const sha = t?.commit?.sha;
          if (!sha || typeof t.name !== 'string') continue;
          (byCommit.get(sha) || byCommit.set(sha, []).get(sha)).push(t.name);
        }
        this.data.tags = byCommit;
        this.data.tagsMore = tags.length >= 100; // página llena: hay otros que no se pidieron (ítem 324)
      }
      const deploys = await get('deployments?per_page=30', 'deploys');
      this.data.deploysFailed = deploys !== null && !Array.isArray(deploys);
      if (Array.isArray(deploys)) {
        const byEnv = new Map();
        for (const d of deploys) if (typeof d?.sha === 'string' && typeof d.environment === 'string' && !byEnv.has(d.environment)) byEnv.set(d.environment, { id: Number.isSafeInteger(d.id) ? d.id : null, sha: d.sha, ref: typeof d.ref === 'string' ? d.ref : '', at: typeof d.created_at === 'string' ? d.created_at : '' }); // el más nuevo va primero
        this.data.deploys = byEnv;
      }
    }

    /** Forks con actividad reciente: una consulta, solo cuando el panel de salud los pide (y no más de una cada 15
        minutos). Si falla, la lista queda como estaba, `data.forksFailed` lo dice (la salud no lo confunde con un repo sin
        forks) y se vuelve a pedir al abrir el panel otra vez; la cuota agotada o la red caída, además, se lanzan. Solo de
        GitHub: las demás fuentes no dan esta lista, y de una carpeta local mandaría su nombre a la API. */
    async syncForks() {
      if (this.host && this.host !== 'github') return false;
      if (this.lastPoll.forks && Date.now() - this.lastPoll.forks < 15 * 60000) return false;
      this.lastPoll.forks = Date.now();
      try {
        const { data } = await this.api(`${this.base}/forks?sort=newest&per_page=100`, { cacheKey: 'forks' });
        if (Array.isArray(data)) this.data.forks = recentForks(data);
        this.data.forksFailed = !Array.isArray(data);
      } catch (err) {
        this.data.forksFailed = true;
        if (!SOFT.has(err.kind)) throw err;
      } finally {
        if (this.data.forksFailed) this.lastPoll.forks = 0;
      }
      return true;
    }

    /** Si salió bien, falló o sigue en curso el último despliegue de cada entorno: una consulta por entorno
        (`/deployments/:id/statuses`, solo el más nuevo), solo cuando el panel de salud lo pide y no más de una cada
        15 minutos por despliegue (con ETag). Un despliegue que falla queda sin estado; la cuota agotada o la red caída
        cortan la tanda (se lanza el error, como en `syncForks`, y lo que faltó se pide al volver a abrir el panel). */
    async syncDeployStatuses(now = Date.now()) {
      const known = (this.data.deployStatus ||= new Map());
      const ids = [...new Set([...(this.data.deploys || new Map()).values()].map((d) => d?.id))].filter((id) => Number.isSafeInteger(id));
      for (const id of [...known.keys()]) {
        if (ids.includes(id)) continue;
        known.delete(id); // los despliegues que ya no son los últimos
        this.etags.delete(`deploy-status-${id}`);
      }
      const todo = ids.filter((id) => !(now - (known.get(id)?.at ?? -Infinity) < 15 * 60000)).slice(0, this.token ? 10 : 5); // sin token, la cuota es de 60 por hora
      for (const id of todo) known.set(id, { state: known.get(id)?.state ?? null, at: now }); // antes de preguntar: otra apertura del panel a mitad de la tanda no los repite
      for (const id of todo) {
        let state = known.get(id).state;
        try {
          const { data } = await this.api(`${this.base}/deployments/${id}/statuses?per_page=1`, { cacheKey: `deploy-status-${id}` });
          state = Array.isArray(data) && typeof data[0]?.state === 'string' ? data[0].state : null;
        } catch (err) {
          if (!SOFT.has(err.kind)) {
            for (const rest of todo.slice(todo.indexOf(id))) if (known.get(rest)?.at === now) known.set(rest, { ...known.get(rest), at: -Infinity }); // lo que no se llegó a preguntar
            throw err;
          }
        }
        if (known.has(id)) known.set(id, { state, at: now });
      }
      return todo.length > 0;
    }

    /** Líneas añadidas y borradas por semana (`/stats/code_frequency`): una consulta, solo cuando el panel de salud la
        pide y no más de una cada 15 minutos (con ETag). GitHub responde 202 mientras la calcula: queda «calculando» y
        se vuelve a preguntar en la próxima apertura; un 204 (repo vacío), un 422 (más de 10 000 commits) o sin permisos,
        sin semanas. Mientras GitHub calcula, una apertura vuelve a preguntar pasado un minuto; nunca dos consultas a la vez.
        La cuota agotada o la red caída cortan la consulta (lanza, como `syncForks`) y se vuelve a pedir la próxima vez.
        Devuelve si preguntó. */
    syncCodeFrequency() {
      return this.syncStats('codeFreq', 'code_frequency', codeWeeks);
    }

    /** Los commits de cada día de las últimas 52 semanas (`/stats/commit_activity`, ítem 310), con las mismas reglas:
        `data.commitYear` = { state, weeks: [{ time, days }] }. */
    syncCommitYear() {
      return this.syncStats('commitYear', 'commit_activity', yearWeeks);
    }

    /** Quién hizo commits en toda la historia de la rama por defecto (`/stats/contributors`, ítem 313), con las mismas reglas:
        `data.history` = { state, weeks: las personas, como las deja `historyPeople` }. La respuesta entera puede pesar megas (cada
        persona trae todas las semanas del repo): no queda en la caché de ETag, aunque reabrir el panel
        pasados 15 minutos la baje otra vez. */
    async syncHistory() {
      const ran = await this.syncStats('history', 'contributors', historyPeople);
      this.etags.delete('stats-contributors');
      return ran;
    }

    /** Una estadística por semana de GitHub en `data[field]`, con `weeks` = `map(respuesta)`. */
    syncStats(field, path, map) {
      if (this.host && this.host !== 'github') return Promise.resolve(false); // las demás no la tienen, y una carpeta local no sale del equipo
      this.statsAsk ||= {};
      if (this.statsAsk[field]) return this.statsAsk[field].then(() => false);
      const wait = this.data[field]?.state === 'pending' ? 60000 : 15 * 60000;
      if (this.lastPoll[field] && Date.now() - this.lastPoll[field] < wait) return Promise.resolve(false);
      this.lastPoll[field] = Date.now();
      const ask = this.askStats(field, path, map).finally(() => (this.statsAsk[field] = null));
      this.statsAsk[field] = ask.catch(() => {});
      return ask;
    }

    async askStats(field, path, map) {
      const prev = this.data[field];
      try {
        const { data, status } = await this.api(`${this.base}/stats/${path}`, { cacheKey: `stats-${path}`, allow: [202, 204] });
        if (status === 202) this.data[field] = { state: 'pending', weeks: prev?.weeks || [] };
        else this.data[field] = { state: 'ok', weeks: map(data) };
      } catch (err) {
        if (!SOFT.has(err.kind)) {
          this.lastPoll[field] = 0; // no llegó a responder: se puede pedir otra vez sin esperar el tope
          throw err;
        }
        this.data[field] = { state: 'none', weeks: [] };
      }
      return true;
    }

    /** El puntaje de OpenSSF Scorecard del repo (ítem 218, `data.scorecard`): una consulta a api.scorecard.dev, solo cuando
        el panel de salud lo pide y una sola vez por pestaña (Scorecard analiza cada semana). Solo de un repo de github.com
        que GitHub dice público (o un proyecto público de gitlab.com: `scorecardProject` de la fuente de GitLab): Scorecard
        no analiza otros, y el nombre de un repo privado no sale a un tercero. La
        consulta va sin el token de GitHub, sin cookies y sin referer (la URL de la página lleva `?repo=`), y no gasta cuota
        de GitHub. Un 404 es «sin análisis» y queda como el puntaje; un fallo (red, 5xx, una respuesta que no es un
        análisis) queda como fallo y la próxima apertura vuelve a preguntar. Nunca dos consultas a la vez, y nada de esto
        corta el ciclo del grafo. Devuelve si preguntó. */
    syncScorecard() {
      const project = this.scorecardProject();
      if (!project) return Promise.resolve(false);
      if (this.scorecardAsk) return this.scorecardAsk.then(() => false);
      if (this.data.scorecard && this.data.scorecard.state !== 'error') return Promise.resolve(false);
      const ask = this.askScorecard(project).finally(() => (this.scorecardAsk = null));
      this.scorecardAsk = ask.catch(() => {});
      return ask;
    }

    /** El proyecto que se le pregunta a Scorecard (`github.com/dueño/repo`, ya escapado), o null si este repo no se
        consulta: solo uno de github.com que GitHub dice público, y ya cargado. La fuente de GitLab da el suyo. */
    scorecardProject() {
      if (GB.host?.active) return null; // el marco aislado no tiene más red que GitHub por el anfitrión
      if (this.ep.api !== API || this.data.repo.private !== false) return null;
      const { owner, name } = this.data.repo; // como lo escribe GitHub: Scorecard distingue mayúsculas
      return 'github.com/' + encodeURIComponent(owner) + '/' + encodeURIComponent(name);
    }

    async askScorecard(project) {
      const url = SCORECARD + project;
      let next;
      try {
        const { res, body } = await this.request(url, { headers: { Accept: 'application/json' }, credentials: 'omit', referrerPolicy: 'no-referrer' });
        next = res.status === 404 ? { state: 'none' } : (res.ok && scorecardOf(body)) || null;
      } catch (err) {
        if (err?.kind === 'aborted') return false; // la fuente se detuvo: nadie va a mirar la respuesta
      }
      this.data.scorecard = next || { state: 'error', at: Date.now() };
      return true;
    }

    /** Las alertas de Dependabot abiertas del repo, por gravedad (ítem 232, `data.dependabot`): una consulta
        (`/dependabot/alerts?state=open&per_page=100`, con ETag), solo cuando el panel de salud lo pide, no más de una cada
        15 minutos y nunca dos a la vez. Solo de GitHub y GitHub Enterprise (las fuentes que heredan de esta no las tienen)
        y solo con token: sin él no se pregunta, y la salud dice cómo verlas. Las ve quien puede escribir en el repo (o a
        quien su administración se las abrió), con un token que pueda leerlas («Dependabot alerts», o `security_events` en
        uno clásico): un 403, un 404 (también si el repo no las tiene activadas) o el token rechazado quedan como «sin
        permiso», y en esta visita no se vuelve a preguntar (en un repo que solo se sigue, es lo de siempre). Otro fallo
        (un 5xx, un 422, la red, una respuesta que no es una lista) queda como fallo y se vuelve a preguntar en la próxima
        apertura, como Scorecard; la cuota agotada lanza su error (como `syncCodeFrequency`) y no cambia nada. Nada de esto
        corta el ciclo del grafo. Devuelve si cambió lo que muestra la salud. */
    syncDependabot() {
      return this.syncAlerts('dependabot', `/dependabot/alerts?state=open&per_page=${ALERTS_PAGE}`, dependabotOf);
    }

    /** Las alertas abiertas del análisis del código (CodeQL y otros), por gravedad y con sus herramientas (ítem 296,
        `data.codeScanning`): igual que las de Dependabot, con el permiso «Code scanning alerts» (o `security_events`). Un
        repo sin análisis responde 404 «no analysis found» (o 403, si no tiene la función): queda como `none`. */
    syncCodeScanning() {
      return this.syncAlerts('codeScanning', `/code-scanning/alerts?state=open&per_page=${ALERTS_PAGE}`, codeScanningOf, /no analysis found|must be enabled|not enabled/i);
    }

    /** Las alertas de secretos expuestos abiertas (ítem 297, `data.secrets`): igual, con el permiso «Secret scanning alerts» (o
        `security_events`). Solo las ve quien administra el repo; con la función apagada responde 404 y lo dice: `none`. */
    syncSecrets() {
      return this.syncAlerts('secrets', `/secret-scanning/alerts?state=open&hide_secret=true&per_page=${ALERTS_PAGE}`, secretsOf, /secret scanning is disabled|must be enabled|not enabled/i);
    }

    /** Lo común de las alertas de seguridad: `key`, dónde quedan en `data`; `of`, de una página a sus cifras; `off`, lo que
        dice GitHub cuando el repo no tiene la función (para no culpar al token). */
    syncAlerts(key, path, of, off) {
      if (this.host && this.host !== 'github') return Promise.resolve(false);
      const prev = this.data[key];
      if (!this.token) {
        if (prev?.state === 'notoken') return Promise.resolve(false);
        this.data[key] = { state: 'notoken' };
        return Promise.resolve(true);
      }
      if (prev?.state === 'denied' || prev?.state === 'none') return Promise.resolve(false);
      if (this.alertAsks?.[key]) return this.alertAsks[key].then(() => false);
      if (prev?.state === 'ok' && Date.now() - this.lastPoll[key] < 15 * 60000) return Promise.resolve(false);
      this.lastPoll[key] = Date.now();
      const ask = this.askAlerts(key, path, of, off).finally(() => (this.alertAsks[key] = null));
      (this.alertAsks ||= {})[key] = ask.catch(() => {});
      return ask;
    }

    async askAlerts(key, path, of, off) {
      let next;
      try {
        const { data, fresh, headers } = await this.api(this.base + path, { cacheKey: key });
        // con un 304, lo de la vez anterior: junto a su ETag se guardan solo las cifras, no la página entera (hasta 100
        // alertas con su aviso), que no tiene por qué quedarse en memoria
        next = fresh ? of(data, headers) : data?.state === 'ok' ? { ...data } : null;
        const kept = this.etags.get(key);
        if (kept && next && (!fresh || kept.etag === headers?.get?.('ETag'))) kept.data = { ...next };
        else this.etags.delete(key); // sin ETag nuevo (o sin cifras) no queda nada que validar con un 304
      } catch (err) {
        if (err?.kind === 'rate' || err?.kind === 'aborted') throw err;
        if (err?.kind === 'notfound' || err?.kind === 'auth' || err?.status === 403) next = { state: off?.test(err.said || '') ? 'none' : 'denied' };
      }
      this.data[key] = next || { state: 'error', at: Date.now() };
      return true;
    }

    /** Los avisos de seguridad publicados del repo (ítem 237, `data.advisories`): una consulta
        (`/security-advisories?state=published&sort=published&direction=desc&per_page=100`, con ETag), solo cuando el
        panel de salud lo pide, no más de una cada 15 minutos y nunca dos a la vez. Solo de GitHub y GitHub Enterprise (las
        fuentes que heredan de esta no la hacen); con token o sin él, porque los avisos publicados de un repo público los ve
        cualquiera: a un token de grano fino sin ese permiso GitHub le responde 403, y en un repo público se pregunta otra vez
        sin el token. Un 404 (un repo que el token ya no ve, o un GitHub Enterprise sin esta API) o un 403 que no es la cuota
        quedan como «sin avisos que mostrar», y la salud no muestra la sección; en esta visita no se vuelve a preguntar.
        Otro fallo (un 5xx, la red, una respuesta que no es una lista) queda como fallo y se vuelve a preguntar en la
        próxima apertura; la cuota agotada lanza su error y no cambia nada. Devuelve si cambió lo que muestra la salud. */
    syncAdvisories() {
      if (this.host && this.host !== 'github') return Promise.resolve(false);
      const prev = this.data.advisories;
      if (prev?.state === 'none') return Promise.resolve(false);
      if (this.advisoriesAsk) return this.advisoriesAsk.then(() => false);
      if (prev?.state === 'ok' && Date.now() - this.lastPoll.advisories < 15 * 60000) return Promise.resolve(false);
      this.lastPoll.advisories = Date.now();
      const ask = this.askAdvisories().finally(() => (this.advisoriesAsk = null));
      this.advisoriesAsk = ask.catch(() => {});
      return ask;
    }

    async askAdvisories() {
      let next;
      try {
        const path = `${this.base}/security-advisories?state=published&sort=published&direction=desc&per_page=${ADVISORIES_PAGE}`;
        const { data, fresh, headers } = await this.api(path, { cacheKey: 'advisories' }).catch(async (err) => {
          if (err?.status !== 403 || err.kind === 'rate' || !this.token || this.data.repo.private !== false) throw err;
          // sin pasar por la cuenta de la cuota: esta consulta gasta la de quien no trae token, no la del token
          const { res, body } = await this.request(this.ep.api + path, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
          const limited = res.status === 429 || Number(res.headers.get('Retry-After')) > 0 || res.headers.get('X-RateLimit-Remaining') === '0' || /rate limit/i.test(body?.message || '');
          if (!res.ok) throw res.status >= 500 || limited ? new ApiError(M('err.network'), { kind: 'http' }) : err;
          return { data: body, fresh: true, headers: res.headers };
        });
        // con un 304, lo de la vez anterior: junto a su ETag se guarda solo lo que muestra la salud, no la página entera
        next = fresh ? advisoriesOf(data, headers) : data?.state === 'ok' ? { ...data } : null;
        const kept = this.etags.get('advisories');
        if (kept && next && (!fresh || kept.etag === headers?.get?.('ETag'))) kept.data = { ...next };
        else this.etags.delete('advisories');
      } catch (err) {
        if (err?.kind === 'rate' || err?.kind === 'aborted') throw err;
        if (err?.kind === 'notfound' || err?.status === 404 || err?.status === 403) next = { state: 'none' };
      }
      this.data.advisories = next || { state: 'error', at: Date.now() };
      return true;
    }

    /** Los hitos abiertos del repo (ítem 236, `data.milestones`): una consulta
        (`/milestones?state=open&sort=due_on&direction=asc&per_page=100`, con ETag), solo cuando el panel de salud lo pide,
        no más de una cada 15 minutos y nunca dos a la vez. Solo de GitHub y GitHub Enterprise (las fuentes que heredan de
        esta no la hacen); con token o sin él, porque los hitos de un repo público los ve cualquiera. Un 404 o un 410 (sin
        issues, o un repo que el token ya no ve) quedan como «sin hitos», y la salud no muestra nada; en esta visita no se
        vuelve a preguntar. Otro fallo (un 5xx, la red, una respuesta que no es una lista) queda como fallo y se vuelve a
        preguntar en la próxima apertura; la cuota agotada lanza su error y no cambia nada. Nada de esto corta el ciclo del
        grafo. Devuelve si cambió lo que muestra la salud. */
    syncMilestones() {
      if (this.host && this.host !== 'github') return Promise.resolve(false);
      const prev = this.data.milestones;
      if (prev?.state === 'none') return Promise.resolve(false);
      if (this.milestonesAsk) return this.milestonesAsk.then(() => false);
      if (prev?.state === 'ok' && Date.now() - this.lastPoll.milestones < 15 * 60000) return Promise.resolve(false);
      this.lastPoll.milestones = Date.now();
      const ask = this.askMilestones().finally(() => (this.milestonesAsk = null));
      this.milestonesAsk = ask.catch(() => {});
      return ask;
    }

    async askMilestones() {
      let next;
      try {
        const { data, fresh, headers } = await this.api(`${this.base}/milestones?state=open&sort=due_on&direction=asc&per_page=${MILESTONES_PAGE}`, { cacheKey: 'milestones' });
        // con un 304, lo de la vez anterior: junto a su ETag se guarda solo lo que muestra la salud, no la página entera
        next = fresh ? milestonesOf(data, headers) : data?.state === 'ok' ? { ...data } : null;
        const kept = this.etags.get('milestones');
        if (kept && next && (!fresh || kept.etag === headers?.get?.('ETag'))) kept.data = { ...next };
        else this.etags.delete('milestones');
      } catch (err) {
        if (err?.kind === 'rate' || err?.kind === 'aborted') throw err;
        if (err?.kind === 'notfound' || err?.status === 404 || err?.status === 410) next = { state: 'none' };
      }
      this.data.milestones = next || { state: 'error', at: Date.now() };
      return true;
    }

    /** Cuánto tarda y cuánto falla el CI de la rama por defecto (ítems 259 y 277, `data.ciTimes`): una consulta de las últimas
        corridas terminadas (`/actions/runs?branch=…&status=completed`, con ETag), solo cuando el panel de salud lo pide, no más de una cada 15
        minutos y nunca dos a la vez. Solo de GitHub y GitHub Enterprise, con token o sin él. Un 403 o un 404 (sin Actions, o
        un token sin ese permiso) quedan como «sin corridas»: la salud no muestra nada y en esta visita no se vuelve a
        preguntar. Otro fallo se reintenta en la próxima apertura; la cuota agotada lanza su error y no cambia nada.
        Devuelve si cambió lo que muestra la salud. */
    syncCiTimes() {
      if (this.host && this.host !== 'github') return Promise.resolve(false);
      const branch = this.data.repo.defaultBranch;
      const prev = this.data.ciTimes?.branch === branch ? this.data.ciTimes : null; // otra rama por defecto: lo de la vieja no vale
      if (!branch || prev?.state === 'none') return Promise.resolve(false);
      if (this.ciTimesAsk) return this.ciTimesAsk.then(() => false);
      if (prev?.state === 'ok' && Date.now() - this.lastPoll.ciTimes < 15 * 60000) return Promise.resolve(false);
      this.lastPoll.ciTimes = Date.now();
      const ask = this.askCiTimes(branch).finally(() => (this.ciTimesAsk = null));
      this.ciTimesAsk = ask.catch(() => {});
      return ask;
    }

    async askCiTimes(branch) {
      const key = `ci-times:${branch}`;
      let next;
      try {
        const { data, fresh, headers } = await this.api(`${this.base}/actions/runs?branch=${encodeURIComponent(branch)}&status=completed&exclude_pull_requests=true&per_page=${CI_RUNS_PAGE}`, { cacheKey: key });
        // con un 304, lo de la vez anterior: junto a su ETag queda solo lo que se cuenta, no la página entera (pesa cientos de kB)
        next = fresh ? ciTimesOf(data) : data?.state === 'ok' ? { ...data } : null;
        const kept = this.etags.get(key);
        if (kept && next && (!fresh || kept.etag === headers?.get?.('ETag'))) kept.data = { ...next };
        else this.etags.delete(key);
      } catch (err) {
        if (err?.kind === 'rate' || err?.kind === 'aborted') throw err;
        if (err?.kind === 'notfound' || err?.status === 404 || err?.status === 403) next = { state: 'none' };
      }
      this.data.ciTimes = { ...(next || { state: 'error', at: Date.now() }), branch };
      return true;
    }

    /** El perfil de comunidad del repo (ítem 262, `data.community`): una consulta (`/community/profile`), solo cuando el panel de
        salud lo pide, no más de una cada 15 minutos y nunca dos a la vez. Solo de un repo que GitHub dice público, con token o sin
        él: en uno privado nadie de afuera va a contribuir, y el perfil de un fork GitHub no lo da. Un 403 o un 404 quedan como «sin
        perfil»: la salud no muestra nada y en esta visita no se vuelve a preguntar. Otro fallo se reintenta en la próxima
        apertura; la cuota agotada lanza su error y no cambia nada. Devuelve si cambió lo que muestra la salud. */
    syncCommunity() {
      const prev = this.data.community;
      if ((this.host && this.host !== 'github') || this.data.repo.private !== false || this.data.repo.fork || prev?.state === 'none') return Promise.resolve(false);
      if (this.communityAsk) return this.communityAsk.then(() => false);
      if (prev?.state === 'ok' && Date.now() - this.lastPoll.community < 15 * 60000) return Promise.resolve(false);
      this.lastPoll.community = Date.now();
      const ask = this.askCommunity().finally(() => (this.communityAsk = null));
      this.communityAsk = ask.catch(() => {});
      return ask;
    }

    async askCommunity() {
      let next;
      try {
        next = communityOf((await this.api(`${this.base}/community/profile`)).data);
      } catch (err) {
        if (err?.kind === 'rate' || err?.kind === 'aborted') throw err;
        if (err?.kind === 'notfound' || err?.status === 404 || err?.status === 403) next = { state: 'none' };
      }
      this.data.community = next || { state: 'error', at: Date.now() };
      return true;
    }

    /** Una consulta REST que solo pide el panel de salud, guardada en `data[key]`: no más de una cada 15 minutos y nunca dos a la
        vez. `read` pasa la respuesta a lo que se muestra, o a null si no se entiende. Un 403, un 404 o un 410 (los
        issues desactivados) quedan como «no hay» y en esta visita no se vuelve a preguntar; otro fallo se dice y se reintenta en la próxima apertura; la cuota agotada lanza su
        error y no cambia nada. Devuelve si cambió lo que muestra la salud. */
    askForHealth(key, path, read, base = this.base) {
      const prev = this.data[key];
      if (prev?.state === 'none') return Promise.resolve(false);
      const going = this.healthAsks.get(key);
      if (going) return going.then(() => false);
      if (prev?.state === 'ok' && Date.now() - this.lastPoll[key] < 15 * 60000) return Promise.resolve(false);
      this.lastPoll[key] = Date.now();
      const ask = (async () => {
        let next;
        try {
          const { data, headers } = await this.api(`${base}${path}`);
          next = await read(data, headers);
        } catch (err) {
          if (err?.kind === 'rate' || err?.kind === 'aborted') throw err;
          if (err?.kind === 'notfound' || [403, 404, 410, 422].includes(err?.status)) next = { state: 'none' };
        }
        this.data[key] = next || { state: 'error', at: Date.now() };
        return true;
      })().finally(() => this.healthAsks.delete(key));
      this.healthAsks.set(key, ask.catch(() => {}));
      return ask;
    }

    /** Los lenguajes del repo (ítem 271, `data.languages`), al abrir la salud. De GitHub, y de GitLab con la misma ruta
        (ítem 295), que da la parte de cada uno en vez de sus bytes y solo de los 5 que más pesan
        (`whole`: el total es 100, no la suma de lo que llega); las demás fuentes que heredan de esta no lo piden. */
    syncLanguages() {
      if (this.host && !['github', 'gitlab'].includes(this.host)) return Promise.resolve(false);
      return this.askForHealth('languages', '/languages', this.host !== 'gitlab' ? languagesOf : (body) => {
        const got = languagesOf(body);
        return got && { ...got, whole: 100 };
      });
    }

    /** Los issues para empezar a contribuir (ítem 272, `data.starters`), al abrir la salud. Solo de un repo que GitHub dice
        público: en uno privado nadie de afuera va a contribuir. */
    syncStarters() {
      if ((this.host && this.host !== 'github') || this.data.repo.private !== false) return Promise.resolve(false);
      return this.askForHealth('starters', `/issues?labels=${encodeURIComponent('good first issue')}&state=open&sort=created&direction=desc&per_page=${STARTERS_PAGE}`, startersOf);
    }

    /** Los issues abiertos con más 👍 (ítem 315, `data.wanted`), al abrir la salud. En GitHub solo su búsqueda ordena por reacciones: tiene
        una cuota aparte y chica, así que agotarla es un fallo de esta sección y no corta lo demás; no sigue los renombres, así que va el
        nombre vigente; y contesta 422 a un repo que el token no puede buscar. GitLab lo ordena en su lista. */
    syncWanted() {
      if (this.host === 'gitlab') return this.askForHealth('wanted', `/issues?state=opened&order_by=popularity&sort=desc&per_page=${WANTED_PAGE}`, wantedOf);
      if (this.host && this.host !== 'github') return Promise.resolve(false);
      const { owner, name } = this.data.repo;
      const q = encodeURIComponent(`repo:${owner || this.owner}/${name || this.name} is:issue is:open`);
      return this.askForHealth('wanted', `/search/issues?q=${q}&sort=${encodeURIComponent('reactions-+1')}&order=desc&per_page=${WANTED_PAGE}`, wantedOf, '').catch((err) => {
        if (err?.kind !== 'rate') throw err;
        if (this.data.wanted?.state === 'ok') return false; // la lista de antes sigue sirviendo
        this.data.wanted = { state: 'error', at: Date.now() };
        return true;
      });
    }

    /** Cuántos commits va este fork por delante y por detrás de la rama por defecto de su original (ítem 318, `data.origin`), al
        abrir la salud: los cuenta GitHub sobre toda la historia, no sobre lo cargado. `USUARIO:rama` nombra la rama de otro repo de la
        misma red, así que si los dos son del mismo dueño no hay cómo decir cuál es cuál, y no se pregunta. */
    syncOrigin() {
      const { owner, defaultBranch, parent } = this.data.repo;
      if ((this.host && this.host !== 'github') || !parent || parent.owner.toLowerCase() === (owner || this.owner).toLowerCase()) return Promise.resolve(false);
      const [from, to] = [`${parent.owner}:${parent.branch}`, `${owner || this.owner}:${defaultBranch}`].map(encodeURIComponent);
      // la página 2, de un commit: los archivos cambiados solo vienen en la primera (y pueden ser megas)
      return this.askForHealth('origin', `/compare/${from}...${to}?per_page=1&page=2`, (d) =>
        Number.isInteger(d?.ahead_by) && Number.isInteger(d?.behind_by) ? { state: 'ok', ahead: d.ahead_by, behind: d.behind_by } : null
      );
    }

    /** Cuánto ocupan las cachés de Actions (ítem 328, `data.cache`: `{ bytes, count, limit }`), al abrir la salud. Solo de GitHub. El
        tope del repo (`limit`, en bytes) pide un token que lea Actions: sin él, o si GitHub no lo da, queda en null. */
    syncCache() {
      if (this.host && this.host !== 'github') return Promise.resolve(false);
      const size = (n) => Number.isFinite(n) && n >= 0;
      return this.askForHealth('cache', '/actions/cache/usage', async (d) => {
        if (!size(d?.active_caches_size_in_bytes) || !size(d.active_caches_count)) return null;
        let gb = null;
        if (this.token && d.active_caches_count) {
          try {
            gb = (await this.api(`${this.base}/actions/cache/storage-limit`)).data?.max_cache_size_gb;
          } catch (err) {
            if (err?.kind === 'aborted' || err?.kind === 'rate') throw err;
            if (err?.kind !== 'notfound' && err?.status !== 403) {
              // un fallo de paso: vale el tope que ya se tenía, y se pregunta otra vez en la próxima apertura
              gb = (this.data.cache?.limit ?? NaN) / 1024 ** 3;
              this.lastPoll.cache = 0;
            }
          }
        }
        return { state: 'ok', bytes: d.active_caches_size_in_bytes, count: d.active_caches_count, limit: Number.isFinite(gb) && gb > 0 ? gb * 1024 ** 3 : null };
      });
    }

    /** Las corridas que esperan un permiso para desplegar (ítem 321, `data.waiting`), al abrir la salud. Solo de GitHub. */
    syncWaiting() {
      if (this.host && this.host !== 'github') return Promise.resolve(false);
      return this.askForHealth('waiting', `/actions/runs?status=waiting&per_page=${WAITING_PAGE}`, waitingOf);
    }

    /** Cuánto espera quien abre un issue (ítem 322, `data.replies`), al abrir la salud: los 100 últimos issues y los 100 últimos comentarios
        del repo, dos consultas. Solo de GitHub y con token: sin él son dos de las 60 de la hora. */
    syncReplies() {
      if ((this.host && this.host !== 'github') || !this.token) return Promise.resolve(false);
      const last = `sort=created&direction=desc&per_page=${REPLY_PAGE}`;
      return this.askForHealth('replies', `/issues/comments?${last}`, async (comments, headers) => {
        const got = await this.api(`${this.base}/issues?state=all&${last}`);
        return firstReplies(got.data, comments, { issues: got.headers, comments: headers });
      });
    }

    /** Los issues abiertos con sub-issues (ítem 314, `data.parents`), al abrir la salud: de los 100 movidos hace menos, que ya
        dicen cuántos tiene cada uno. Solo de GitHub. */
    syncParents() {
      if (this.host && this.host !== 'github') return Promise.resolve(false);
      return this.askForHealth('parents', `/issues?state=open&sort=updated&direction=desc&per_page=${PARENTS_PAGE}`, parentsOf);
    }

    /** ¿Se puede traer la lista de issues abiertos (ítem 330)? De GitHub y de GitLab. */
    givesIssueList() {
      return !this.host || this.host === 'github' || this.host === 'gitlab';
    }

    /** Los issues abiertos, los movidos hace menos primero, para guardarlos en un archivo: `{ list, more }`. Hasta 5 páginas de 100
        (2 en GitHub sin token, que son dos de las 60 consultas de la hora). GitHub mete los PRs en la misma lista: no cuentan. `more`: quedaron
        otros sin pedir. Si la primera página falla, lanza su error; si falla otra, vuelve lo que ya llegó. */
    async openIssueList() {
      const lab = this.host === 'gitlab';
      const pages = this.token || lab ? 5 : 2;
      const query = lab ? 'state=opened&order_by=updated_at&sort=desc' : 'state=open&sort=updated&direction=desc';
      const list = new Map(); // por número: si uno se mueve entre dos páginas, llega dos veces
      let more = true;
      for (let page = 1; more && page <= pages; page++) {
        const { data, headers } = await this.api(`${this.base}/issues?${query}&per_page=100&page=${page}`).catch((err) => {
          if (err?.status === 410) return { data: [] }; // el repo no usa los issues
          if (page === 1) throw err;
          return { data: null };
        });
        if (!data && page > 1) break; // `more` sigue en true: el archivo dice que faltan
        if (!Array.isArray(data)) throw new Error('la lista de issues no se entiende');
        const link = headers?.get?.('Link');
        more = link ? /\brel="next"/.test(link) : data.length >= 100;
        const who = (u) => u?.login || u?.username || '';
        for (const i of data) {
          const n = lab ? i?.iid : i?.number;
          if (!Number.isInteger(n) || i.pull_request || list.has(n)) continue;
          list.set(n, {
            number: n,
            title: String(i.title || ''),
            author: who(i.user || i.author),
            labels: (Array.isArray(i.labels) ? i.labels : []).map((l) => String(l?.name ?? l ?? '')).filter(Boolean),
            assignees: (Array.isArray(i.assignees) ? i.assignees : []).map(who).filter(Boolean),
            milestone: i.milestone?.title,
            comments: lab ? i.user_notes_count : i.comments,
            up: lab ? i.upvotes : i.reactions?.['+1'],
            created: Date.parse(i.created_at),
            updated: Date.parse(i.updated_at),
            url: `${this.data.repo.url}/${lab ? '-/' : ''}issues/${n}`,
          });
        }
      }
      return { list: [...list.values()], more };
    }

    /** Los sub-issues del issue `n` (`data['subs:n']`), cuando alguien abre su fila. */
    syncSubs(n) {
      if ((this.host && this.host !== 'github') || !Number.isInteger(n) || n < 1) return Promise.resolve(false);
      return this.askForHealth(`subs:${n}`, `/issues/${n}/sub_issues?per_page=100`, subsOf(`${this.owner}/${this.name}`));
    }

    /** Las descargas de los últimos releases (ítem 281, `data.downloads`), al abrir la salud. Solo de GitHub. */
    syncDownloads() {
      if (this.host && this.host !== 'github') return Promise.resolve(false);
      return this.askForHealth('downloads', `/releases?per_page=${DOWNLOADS_PAGE}`, downloadsOf);
    }

    /** Las visitas, los clones y de dónde llegan (ítem 288, `data.views`, `data.clones` y `data.referrers`), al abrir la salud.
        Solo de GitHub y con token: los ve quien puede escribir en el repo. Primero las visitas: si el token no puede leerlas,
        lo demás no se pide. */
    async syncTraffic() {
      if ((this.host && this.host !== 'github') || !this.token) return false;
      const ran = await this.askForHealth('views', '/traffic/views', trafficOf('views'));
      if (this.data.views?.state !== 'ok') return ran;
      const rest = await Promise.all([this.askForHealth('clones', '/traffic/clones', trafficOf('clones')), this.askForHealth('referrers', '/traffic/popular/referrers', referrersOf)]);
      return ran || rest.some(Boolean);
    }

    /** Las discusiones sin respuesta del repo (ítem 238, `data.discussions`): una consulta por GraphQL (las discusiones con
        `answered: false` y abiertas, de la más vieja a la más nueva, 100 por página), solo cuando el panel de salud lo pide, no más de
        una cada 15 minutos y nunca dos a la vez. Solo de GitHub y GitHub Enterprise (las fuentes que heredan de esta no la
        hacen) y solo con token, porque GraphQL lo pide siempre: sin él no se pregunta, y la salud dice cómo verlas. Un repo
        sin las discusiones activadas, o que el token ya no ve, queda como «sin discusiones», la salud no muestra nada y en
        esta visita no se vuelve a preguntar. Otro fallo (un 5xx, un error de GraphQL, la red, una respuesta que no se
        entiende) queda como fallo y se vuelve a preguntar en la próxima apertura; la cuota agotada lanza su error y no
        cambia nada. Nada de esto corta el ciclo del grafo. Devuelve si cambió lo que muestra la salud. */
    syncDiscussions() {
      if (this.host && this.host !== 'github') return Promise.resolve(false);
      const prev = this.data.discussions;
      if (!this.token) {
        if (prev?.state === 'notoken') return Promise.resolve(false);
        this.data.discussions = { state: 'notoken' };
        return Promise.resolve(true);
      }
      if (prev?.state === 'none') return Promise.resolve(false);
      if (this.discussionsAsk) return this.discussionsAsk.then(() => false);
      if (prev?.state === 'ok' && Date.now() - this.lastPoll.discussions < 15 * 60000) return Promise.resolve(false);
      this.lastPoll.discussions = Date.now();
      const ask = this.askDiscussions().finally(() => (this.discussionsAsk = null));
      this.discussionsAsk = ask.catch(() => {});
      return ask;
    }

    async askDiscussions() {
      let next;
      try {
        const data = await this.gql(DISCUSSIONS_QUERY);
        next = data?.repository === null ? { state: 'none' } : discussionsOf(data?.repository);
      } catch (err) {
        if (err?.kind === 'rate' || err?.kind === 'aborted') throw err;
        if (err?.kind === 'notfound' || err?.kind === 'auth' || err?.status === 404) next = { state: 'none' }; // el token rechazado: como Dependabot, no se vuelve a preguntar en esta visita
      }
      this.data.discussions = next || { state: 'error', at: Date.now() };
      return true;
    }

    /** El tablero de un GitHub Project (ítem 239, `data.project`): `owner` (persona u organización) y su `number`. Una
        consulta GraphQL (`GB.project.QUERY`, hasta 100 ítems), solo cuando la URL lo pide (`?project=`), no más de una cada
        5 minutos por project y nunca dos a la vez. Solo GitHub y GitHub Enterprise, y solo con token: sin él no se pregunta
        (`notoken`). Los errores de GraphQL se leen por su `path`: los de un ítem (un `REDACTED` que el token no ve) no
        cortan nada y ese ítem solo se cuenta; los de la raíz o del project dicen qué pasó: `INSUFFICIENT_SCOPES`, el token
        sin permiso de leer projects (`scope`); `FORBIDDEN`, una organización que no lo deja (SSO sin autorizar: `denied`);
        `NOT_FOUND` o un project null, no existe o no se ve (`none`). Esos tres y otro fallo (`error`) se vuelven a preguntar
        en la próxima apertura (alguien pudo autorizar el SSO o sumarse al project); solo un tablero que llegó espera 5 minutos; la cuota lanza su error y no cambia nada. Devuelve si cambió lo que muestra el tablero. */
    syncProject(owner, number) {
      if (this.host && this.host !== 'github') return Promise.resolve(false);
      if (!GB.project || typeof owner !== 'string' || !Number.isInteger(number)) return Promise.resolve(false);
      const key = owner.toLowerCase() + '/' + number;
      const prev = this.data.project;
      if (!this.token) {
        if (prev?.key === key && prev.state === 'notoken') return Promise.resolve(false);
        this.data.project = { key, state: 'notoken' };
        return Promise.resolve(true);
      }
      if (this.projectAsk) return this.projectAsk.then(() => false);
      if (prev?.key === key && prev.state === 'ok' && Date.now() - (this.lastPoll.project || 0) < 5 * 60000) return Promise.resolve(false);
      this.lastPoll.project = Date.now();
      const ask = this.askProject(owner, number, key).finally(() => (this.projectAsk = null));
      this.projectAsk = ask.catch(() => {});
      return ask;
    }

    async askProject(owner, number, key) {
      let next;
      try {
        const { res, body } = await this.request(this.ep.graphql, {
          method: 'POST',
          headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: GB.project.QUERY, variables: { login: owner, number } }),
          cache: 'no-store',
        });
        this.readRate(res);
        if (!res.ok) throw this.toError(res, body);
        const rl = body?.data?.rateLimit;
        if (rl) this.gqlRate = { limit: rl.limit, remaining: rl.remaining, reset: Date.parse(rl.resetAt) / 1000 };
        this.gqlCost += rl?.cost || 1;
        // los errores de un ítem (su path pasa por `items`) no cuentan: ese ítem llega REDACTED y solo se cuenta
        const top = (Array.isArray(body?.errors) ? body.errors : []).filter((e) => !(Array.isArray(e?.path) && e.path.includes('items')));
        const types = top.map((e) => String(e?.type || ''));
        if (types.includes('RATE_LIMITED')) throw new ApiError(M('err.rateGraphql'), { kind: 'rate', resetAt: (this.gqlRate?.reset || Date.now() / 1000 + 60) * 1000 });
        const p = body?.data?.repositoryOwner?.projectV2;
        if (types.includes('INSUFFICIENT_SCOPES')) next = { key, state: 'scope' };
        else if (types.includes('FORBIDDEN')) next = { key, state: 'denied' };
        else if (types.includes('NOT_FOUND') || (body?.data && (body.data.repositoryOwner === null || p === null) && !top.length)) next = { key, state: 'none' };
        else if (!top.length && p) {
          const b = GB.project.board(p, { repo: this.owner + '/' + this.name, web: this.ep.web });
          if (b) next = { key, ...b };
        }
      } catch (err) {
        if (err?.kind === 'rate' || err?.kind === 'aborted') throw err;
        if (err?.kind === 'auth') next = { key, state: 'denied' };
      }
      this.data.project = next || { key, state: 'error', at: Date.now() };
      return true;
    }

    /** Fecha del primer commit de cada PR fusionado reciente (`numbers`): una consulta por PR (`/pulls/:n/commits`, solo el
        primero), solo cuando el panel de salud las pide y una vez por PR. Un PR que falla se salta; la cuota o la red se avisan. */
    async syncFirstCommits(numbers) {
      const known = (this.data.firstCommits ||= new Map());
      const todo = [...new Set(numbers)].filter((n) => Number.isInteger(n) && !known.has(n)).slice(0, this.token ? 20 : 8); // sin token, la cuota es de 60 por hora
      for (const n of todo) {
        try {
          const { data } = await this.api(`${this.base}/pulls/${n}/commits?per_page=1`);
          const c = Array.isArray(data) ? data[0]?.commit : null;
          known.set(n, Date.parse(c?.author?.date || c?.committer?.date) || null);
        } catch (err) {
          if (!SOFT.has(err.kind)) throw err;
          known.set(n, null);
        }
      }
      return todo.length > 0;
    }

    /** Las revisiones de los PRs fusionados que el feed no trajo enteros (ítem 223, `data.prReviews`): los de `numbers`,
        que el panel de salud saca de `GB.health.earlyMerges` (abiertos antes de la actividad cargada). Una consulta por PR
        (`/pulls/:n/reviews`, la primera página, de 100), solo cuando el panel las pide y una sola vez por PR, hasta 20 por
        apertura con token y 8 sin él (como el primer commit del tiempo de entrega). Cada PR queda con sus revisiones
        enviadas, con su hora y su tipo como los del feed, o null si la consulta falló (sigue fuera de las etapas); la
        cuota o la red se avisan. Solo GitHub (y GitHub Enterprise Server): las fuentes que heredan de esta tienen otra
        API. Nunca dos tandas a la vez. Devuelve si preguntó. */
    syncPrReviews(numbers) {
      if (this.host && this.host !== 'github') return Promise.resolve(false);
      if (this.prReviewsAsk) return this.prReviewsAsk.then(() => false);
      const ask = this.askPrReviews(numbers).finally(() => (this.prReviewsAsk = null));
      this.prReviewsAsk = ask.catch(() => {});
      return ask;
    }

    async askPrReviews(numbers) {
      const known = (this.data.prReviews ||= new Map());
      const todo = [...new Set(numbers || [])].filter((n) => Number.isInteger(n) && n > 0 && !known.has(n)).slice(0, this.token ? 20 : 8); // sin token, la cuota es de 60 por hora
      for (const n of todo) {
        try {
          const { data } = await this.api(`${this.base}/pulls/${n}/reviews?per_page=100`);
          known.set(n, Array.isArray(data) ? reviewsOf(data) : null);
        } catch (err) {
          if (!SOFT.has(err.kind)) throw err;
          known.set(n, null);
        }
      }
      return todo.length > 0;
    }

    async loadRepo(acts) {
      const { data: repo } = await this.api(this.base);
      Object.assign(this.data.repo, {
        owner: repo.owner?.login || this.owner,
        name: repo.name || this.name,
        defaultBranch: repo.default_branch,
        url: repo.html_url,
        private: !!repo.private,
        fork: !!repo.fork,
        // el repo del que salió este fork (ítem 318); si se borró o el token no lo ve, no viene
        parent: repo.parent?.owner?.login && repo.parent.default_branch ? { owner: repo.parent.owner.login, name: repo.parent.name, branch: repo.parent.default_branch } : null,
        description: repo.description || '',
        openItems: Number.isFinite(repo.open_issues_count) ? repo.open_issues_count : null, // issues y PRs abiertos juntos (así lo cuenta GitHub)
        stars: Number.isFinite(repo.stargazers_count) ? repo.stargazers_count : null,
        forks: Number.isFinite(repo.forks_count) ? repo.forks_count : null,
        sizeKB: Number.isFinite(repo.size) && repo.size >= 0 ? repo.size : null, // el tamaño en disco, en KB: el alto de su árbol en la vista conjunta 3D
      });
      try {
        await this.syncEvents(acts, true); // historial del feed + qué ramas se movieron hace poco
      } catch (err) {
        if (hard(err)) throw err;
      }
    }

    activity(kind, fields) {
      return {
        id: `${kind}:${fields.branch || ''}:${fields.sha || fields.number || ''}:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`,
        kind,
        time: Date.now(),
        ...fields,
      };
    }

    wanted(name) {
      return name === this.data.repo.defaultBranch || this.pins.has(name) || U.matches(name, this.filter);
    }

    /** Filtro o fijadas nuevos: fuera lo que ya no se quiere mostrar. */
    prune() {
      for (const m of [this.known, this.data.branches]) for (const name of [...m.keys()]) if (!this.wanted(name)) m.delete(name);
      if (!this.filter) this.data.matchingBranches = null;
    }

    /* ---------- archivos (los planetas del modo galaxias) ---------- */

    /** Archivos de una rama, una consulta: en la rama por defecto, su árbol completo; en las demás,
        lo que cambió respecto de la rama por defecto (desde donde se separaron, hasta 300 archivos).
        Lo pide la vista 3D recién cuando la cámara se acerca a la galaxia de la rama. */
    async files({ name, sha, isDefault }) {
      const repoUrl = this.data.repo.url;
      const blob = (path) => `${repoUrl}/blob/${sha}/${path.split('/').map(encodeURIComponent).join('/')}`;
      const def = this.data.branches.get(this.data.repo.defaultBranch);
      if (isDefault || !def) {
        const { data } = await this.api(`${this.base}/git/trees/${sha}?recursive=1`);
        const files = (data?.tree || []).filter((e) => e.type === 'blob').map((e) => ({ path: e.path, size: e.size || 0, url: blob(e.path) }));
        return { kind: 'tree', files, truncated: !!data?.truncated };
      }
      const { data } = await this.api(`${this.base}/compare/${def.sha}...${sha}`);
      const files = (data?.files || []).map((f) => ({
        path: f.filename,
        status: f.status,
        add: f.additions || 0,
        del: f.deletions || 0,
        from: f.previous_filename || null,
        url: f.status === 'removed' ? f.blob_url || null : blob(f.filename),
      }));
      return { kind: 'diff', base: def.name, files, truncated: files.length >= 300 };
    }

    /* ---------- los cambios de un commit (el panel de js/diff.js) ---------- */

    /** Los archivos que cambió un commit frente a su primer padre, con sus tramos: una consulta, hasta 300
        archivos (GitHub no da el tramo de un binario ni el de un archivo muy grande). Solo al pedirlo. */
    async commitDiff(sha) {
      const { data, headers } = await this.api(`${this.base}/commits/${encodeURIComponent(sha)}`);
      const repoUrl = this.data.repo.url;
      const blob = (path) => `${repoUrl}/blob/${sha}/${path.split('/').map(encodeURIComponent).join('/')}`;
      const files = (data?.files || []).map((f) => ({
        path: f.filename,
        from: f.status === 'renamed' ? f.previous_filename || null : null,
        status: ['added', 'removed', 'renamed'].includes(f.status) ? f.status : 'modified',
        add: f.additions || 0,
        del: f.deletions || 0,
        binary: false, // sin tramo no se sabe si es binario, vacío o muy grande: el panel lo dice así
        patch: f.patch || null,
        url: f.status === 'removed' || !repoUrl ? null : blob(f.filename),
      }));
      return { files, truncated: /rel="next"/.test(headers?.get?.('Link') || '') };
    }

    /** ¿Se puede guardar este commit como parche (ítem 323)? Solo en GitHub (ver givesAhead) y no uno de fusión: GitHub da los
        commits que trajo, uno tras otro, y no lo que cambió la fusión. */
    givesPatch(sha) {
      const c = this.data.commits.get(sha);
      return (!this.host || this.host === 'github') && !!c && (c.parents || []).length < 2;
    }

    /** Un commit como el parche que entiende `git am`, con su autor, su fecha y su mensaje: una consulta, solo al pedirlo.
        En bytes: un archivo que no está en UTF-8 se rompería al pasar por texto, y el parche ya no aplicaría. */
    async commitPatch(sha) {
      const headers = { Accept: 'application/vnd.github.patch' };
      if (this.token) headers.Authorization = `Bearer ${this.token}`;
      const { res, body } = await this.request(`${this.ep.api}${this.base}/commits/${encodeURIComponent(sha)}`, { headers, cache: 'no-store', bytes: true });
      const text = () => new TextDecoder().decode(body?.subarray(0, 4096));
      this.readRate(res);
      this.cost++;
      if (!res.ok) {
        let said = null;
        try {
          said = JSON.parse(text()); // el error sí viene como JSON
        } catch {
          /* o como una página de error: queda su código */
        }
        throw this.toError(res, said);
      }
      if (!/^From [0-9a-f]{40,64} /.test(text())) throw new ApiError(M(this.term('err.network')), { kind: 'network' });
      return body;
    }

    /** ¿Se puede contar esta rama frente a la de por defecto (ítem 260)? Solo en GitHub y con las dos ya cargadas: las fuentes
        que heredan de esta no tienen ese `/compare`, y la de una carpeta local mandaría sus SHA a GitHub. */
    givesAhead(name) {
      const { repo, branches } = this.data;
      return (!this.host || this.host === 'github') && name !== repo.defaultBranch && branches.has(name) && branches.has(repo.defaultBranch);
    }

    /** Cuántos commits va la rama por delante y por detrás de la rama por defecto, contados por GitHub sobre toda la
        historia y no solo lo cargado (ítem 260): `{ base, ahead, behind }`, o null en la propia rama por defecto o si
        falta alguna de las dos. Una consulta, solo al abrir la ficha de la rama; la respuesta sirve mientras ninguna de
        las dos se mueva (la clave son sus dos puntas). Un fallo no se guarda, salvo el 404: esas dos puntas no se pueden
        comparar (historias sin nada en común) y volver a preguntar gastaría la cuota en lo mismo. Con la cuota agotada
        no se pregunta hasta que se renueve. */
    async aheadBehind(name) {
      if (!this.givesAhead(name)) return null;
      const base = this.data.repo.defaultBranch;
      const from = this.data.branches.get(base).sha;
      const to = this.data.branches.get(name).sha;
      const key = `${from}...${to}`;
      this.aheads ??= new Map();
      if (!this.aheads.has(key)) {
        if (this.rate?.remaining === 0 && this.rate.reset * 1000 > Date.now()) throw new Error('sin cuota para /compare');
        // la página 2, de un commit: los archivos cambiados, con sus tramos, solo vienen en la primera (y pueden ser megas)
        const p = this.api(`${this.base}/compare/${key}?per_page=1&page=2`).then(({ data }) => {
          if (!Number.isInteger(data?.ahead_by) || !Number.isInteger(data?.behind_by)) throw new Error('/compare sin ahead_by ni behind_by');
          return { base, ahead: data.ahead_by, behind: data.behind_by };
        });
        this.aheads.set(key, p);
        p.catch((e) => e?.status === 404 || this.aheads.delete(key));
        if (this.aheads.size > 200) this.aheads.delete(this.aheads.keys().next().value);
      }
      return this.aheads.get(key);
    }

    /** ¿Se puede preguntar qué reglas protegen esta rama (ítem 261)? Solo la de por defecto y solo en GitHub: ver givesAhead. */
    givesRules(name) {
      const { repo, branches } = this.data;
      return (!this.host || this.host === 'github') && name === repo.defaultBranch && branches.has(name);
    }

    /** Las reglas activas (rulesets) de una rama, en lo que la ficha dice en palabras: `[{ rule, n? , names? }]`, vacía si
        no hay ninguna. Una consulta al abrir la ficha de la rama por defecto, que vale 15 minutos; sin permiso (403: en un
        repo privado de un plan que no las tiene) o sin la API (404 en un GitHub Enterprise viejo) no hay nada que decir y
        también queda guardado. Los demás fallos no se guardan. Si dos rulesets piden lo mismo, vale lo más exigente. */
    async branchRules(name) {
      if (!this.givesRules(name)) return [];
      if (this.rulesAsk?.name === name && Date.now() - this.rulesAsk.at < 15 * 60000) return this.rulesAsk.list;
      if (this.rate?.remaining === 0 && this.rate.reset * 1000 > Date.now()) return [];
      const ask = { name, at: Date.now() };
      ask.list = this.api(`${this.base}/rules/branches/${encodeURIComponent(name)}?per_page=100`).then(
        ({ data }) => branchRuleList(data),
        (e) => {
          if (e?.kind !== 'rate' && [403, 404].includes(e?.status)) return [];
          if (this.rulesAsk === ask) this.rulesAsk = null;
          throw e;
        },
      );
      this.rulesAsk = ask;
      return ask.list;
    }

    /** La descripción de un PR y sus últimos comentarios (los de la conversación, no los de revisión): hasta dos
        consultas, y solo al pedir la vista del PR desde la ficha de su rama. */
    async prDetail(number) {
      const n = Number(number);
      const { data: pr } = await this.api(`${this.base}/pulls/${n}`);
      const total = pr?.comments || 0;
      const page = Math.max(1, Math.ceil(total / 100));
      const list = total ? (await this.api(`${this.base}/issues/${n}/comments?per_page=100&page=${page}`)).data || [] : [];
      return {
        number: n,
        body: pr?.body || '',
        size: U.prSize(pr?.additions, pr?.deletions, pr?.changed_files), // por REST, el tamaño llega con la vista del PR (ítem 254)
        total,
        comments: list.slice(-5).map((c) => ({
          user: { login: c.user?.login, name: c.user?.login, avatar: c.user?.avatar_url },
          body: c.body || '',
          date: Date.parse(c.created_at) || 0,
        })),
      };
    }

    /** Pedir los cambios de un commit sin token gasta una de 60 consultas por hora: entonces solo se piden los que se abren. */
    diffCheap() {
      return !!this.token && (this.rate?.remaining ?? 5000) > 500;
    }

    /* ---------- editar un archivo (js/editor.js) ---------- */

    /** ¿Este servicio sabe leer y escribir un archivo? GitHub sí; las fuentes que heredan de esta lo dicen por su
        cuenta (GitLab y Codeberg sí; Bitbucket y las carpetas locales, todavía no). */
    canEdit() {
      return !this.host || this.host === 'github';
    }

    /** ¿La actividad de este servicio trae las revisiones de sus PRs, con su hora? GitHub sí (el feed de eventos); las
        fuentes que heredan de esta lo dicen por su cuenta (GitLab, sus aprobaciones; Codeberg, Bitbucket, Azure DevOps
        y las carpetas locales, no). Sin ellas, el panel de salud no parte el tiempo de ciclo en etapas y lo dice, en vez
        de contar cada PR como fusionado sin revisión. */
    givesReviews() {
      return !this.host || this.host === 'github';
    }

    /** `{ sig }` para sumarle a un commit su firma (ítem 230), o nada: solo GitHub (y GitHub Enterprise) la da así. Las
        fuentes que heredan de esta pasan su commit por `addCommit`; la de Codeberg y Forgejo lee ahí su propio
        `verification` (con otros motivos, ítem 247), y las demás no dicen la firma. */
    signed(sig) {
      return sig && (!this.host || this.host === 'github') ? { sig } : {};
    }

    /** null si se puede intentar un commit; si no, la clave del texto que dice por qué (sin token, nada que escribir). */
    canWrite() {
      return this.token ? null : 'editor.noToken';
    }

    /** El archivo `path` como está ahora en la rama `ref`: { text, sha, missing, binary, tooLarge }. */
    async readFile({ path, ref }) {
      if (!U.safePath(path)) throw editError('path');
      const { data, status } = await this.api(`${this.base}/contents/${U.encPath(path)}?ref=${encodeURIComponent(ref)}`, { allow: [404] });
      if (status === 404) return { missing: true };
      if (Array.isArray(data) || data?.type !== 'file') throw editError('dir');
      // de 1 a 100 MB la API no da el contenido (encoding «none»): no se edita aquí
      if (data.encoding !== 'base64' || (data.size > 0 && !data.content)) return { tooLarge: true };
      const { text, binary } = U.b64decode(data.content);
      return { text, binary, sha: data.sha };
    }

    /** Un commit que deja `path` con `text` en `branch` (lo crea si `sha` es null). Solo con token, y uno que pueda escribir. */
    async writeFile({ path, branch, text, message, sha = null }) {
      if (!this.token) throw editError('noToken');
      if (!U.safePath(path)) throw editError('path');
      const payload = { message, content: U.b64encode(text), branch };
      if (sha) payload.sha = sha;
      const { res, body } = await this.request(this.ep.api + `${this.base}/contents/${U.encPath(path)}`, {
        method: 'PUT',
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        cache: 'no-store',
      });
      this.readRate(res);
      this.cost++;
      if (!res.ok) throw this.writeError(res, body);
      return { sha: body?.commit?.sha || null, url: U.safeUrl(body?.commit?.html_url) || null, blob: body?.content?.sha || null };
    }

    /** El fallo de un commit, con el motivo que el editor sabe decir: token rechazado, sin permiso o el archivo ya cambió. */
    writeError(res, body) {
      const err = this.toError(res, body);
      const msg = String(body?.message || '');
      if (res.status === 401) err.editKind = 'auth';
      else if (res.status === 409 || (/^(400|422)$/.test(String(res.status)) && /\bsha\b|changed since|does not match/i.test(msg))) err.editKind = 'conflict';
      else if ((res.status === 403 || res.status === 404) && err.kind !== 'rate') err.editKind = 'perm';
      return err;
    }

    /* ---------- ramas que esperan su historia ---------- */

    /** Rama ya cargada que pasa a dibujarse. */
    admit(name, e) {
      const b = {
        name,
        sha: e.sha,
        isDefault: name === this.data.repo.defaultBranch,
        protected: !!e.protected,
        movedAt: this.pushedAt.get(name)?.time || 0,
      };
      this.data.branches.set(name, b);
      return b;
    }

    /** No se pudo traer la historia de esa cabeza: no se insiste hasta que la rama se mueva. */
    missed(e) {
      return !!e.sha && e.miss === e.sha;
    }

    /** Prioridad para traer la historia: la por defecto, las fijadas y luego la actividad más reciente. */
    score(name, e) {
      if (name === this.data.repo.defaultBranch) return Infinity;
      if (this.pins.has(name)) return 1e15;
      return Math.max(this.pushedAt.get(name)?.time || 0, e.date || 0) + (this.prHeads.has(name) ? 1 : 0);
    }

    /** Consultas REST que se pueden gastar en historia en este ciclo (sin token la cuota es de 60 por
        hora), repartidas entre los repos que se siguen a la vez. */
    restBudget() {
      const left = (this.rate?.remaining ?? 60) - (this.token ? 100 : 12);
      return Math.max(0, Math.floor(Math.min(this.token ? 60 : 12, left) / Math.max(1, this.share || 1)));
    }

    /** Si, sin token, queda tan poca cuota de esta hora que abrir la salud (hasta unas 25 consultas) dejaría al grafo sin las
        suyas: cuántas quedan, o null si alcanza. */
    healthLow(now = Date.now()) {
      if (this.token || (this.host && this.host !== 'github') || !this.rate) return null;
      return this.rate.remaining < HEALTH_RESERVE && this.rate.reset * 1000 > now ? this.rate.remaining : null;
    }

    /** Lo mismo, si además lo de la salud (`healthAt`) no se pidió todavía en esta hora: falta algo y hay que decirlo. */
    healthTight(now = Date.now()) {
      const left = this.healthLow(now);
      // un minuto de margen: si lo pedido abrió la hora nueva, `healthAt` es de un poco antes de que empezara
      return left === null || (this.healthAt || 0) >= this.rate.reset * 1000 - 3660000 ? null : left;
    }

    canLoad() {
      return this.mode === 'graphql' ? (this.gqlRate?.remaining ?? 5000) > 300 : this.restBudget() > 0;
    }

    /**
     * Trae la historia de las ramas que esperan, las más importantes primero, hasta que se acabe el
     * tiempo del ciclo (GraphQL) o las consultas que se pueden gastar (REST). Lo que quede, en el
     * ciclo siguiente: el grafo se completa de a poco en vez de hacer esperar al primero.
     */
    async fillBacklog(deadline) {
      const { branches: tracked, commits } = this.data;
      const waiting = [];
      for (const [name, e] of this.known) {
        if (tracked.has(name) || this.missed(e)) continue;
        if (e.sha && commits.has(e.sha)) {
          this.admit(name, e); // su cabeza ya está en el grafo: entra sin consultar nada
          this.calm = true;
        } else waiting.push(name);
      }
      if (!waiting.length) return;
      this.prHeads = new Set([...this.data.pulls.values()].filter((p) => p.sameRepo).map((p) => p.head));
      const score = new Map(waiting.map((name) => [name, this.score(name, this.known.get(name))]));
      waiting.sort((a, b) => score.get(b) - score.get(a));

      if (this.mode !== 'graphql') {
        let budget = this.restBudget();
        for (let i = 0; i < waiting.length && budget > 0 && (i === 0 || Date.now() < deadline); i++, budget--) {
          const name = waiting[i];
          const e = this.known.get(name);
          const sha = await this.fetchBranch(e.sha || name); // modo events: el nombre basta, y así se sabe su cabeza
          if (!e.sha) {
            if (!sha) {
              this.known.delete(name); // ya no existe
              continue;
            }
            e.sha = sha;
          }
          this.settle(name);
        }
        return;
      }

      let i = 0;
      // la por defecto primero y entera: así las demás solo piden lo suyo, hasta tocarla
      if (waiting[0] === this.data.repo.defaultBranch) {
        await this.ensureHistory([this.known.get(waiting[0]).sha], this.depth);
        this.settle(waiting[i++]);
      }
      // al menos una tanda por ciclo, aunque el tiempo ya se haya ido en listar
      for (let n = 0; i < waiting.length && (!n || (Date.now() < deadline && this.canLoad())); n++) {
        const slice = waiting.slice(i, (i += 60));
        await this.ensureHistory(slice.map((name) => this.known.get(name).sha));
        for (const name of slice) this.settle(name);
      }
    }

    settle(name) {
      const e = this.known.get(name);
      if (!e?.sha || this.data.branches.has(name)) return;
      if (this.data.commits.has(e.sha)) {
        this.admit(name, e);
        this.calm = true;
      } else e.miss = e.sha;
    }

    countPending() {
      let pending = 0;
      for (const [name, e] of this.known) if (!this.data.branches.has(name) && !this.missed(e)) pending++;
      this.data.pending = pending;
      this.more = !!this.listing || (pending > 0 && this.canLoad());
    }

    /* ---------- modo graphql ---------- */

    async syncGraphQL(acts, quiet, deadline) {
      const { branches: tracked, commits } = this.data;
      await this.syncActivity(quiet, PAGE);
      const now = Date.now();
      if (quiet) {
        this.listing = null; // filtro nuevo o primera carga: se lista todo desde el principio
        this.listedOnce = false;
      }
      if (!this.listing && (quiet || now - this.listedAt >= this.listPeriod())) this.listing = { after: null, startedAt: now, pages: 0 };

      /* ramas que se consultan una por una: las de actividad nueva (pushes, creadas o borradas),
         las fijadas (pueden no pasar el filtro) y, al cargar, las de pushes recientes, así lo más
         activo aparece antes de que el listado llegue a ellas */
      const def0 = this.data.repo.defaultBranch;
      const fresh = new Set([...this.freshRefs].filter((name) => this.wanted(name)));
      this.freshRefs.clear();
      const check = new Set([...this.pins, ...fresh]);
      if (quiet) for (const name of this.recentPushes(PAGE)) check.add(name);
      // sin la API de actividad los cambios llegan tarde por el feed: las más activas se miran en cada ciclo
      if (!this.activityOk) for (const name of this.mostActive(50)) check.add(name);
      check.delete(def0);
      const names = [...check];

      const gone = [];
      const absent = []; // no aparecieron en un listado completo: se confirma una por una antes de darlas por borradas
      const see = (name, target) => {
        if (!target?.oid) return;
        if (target.statusCheckRollup !== undefined) this.setCi(name, ciState(target.statusCheckRollup?.state), acts, quiet);
        const date = Date.parse(target.committedDate) || 0;
        const e = this.known.get(name);
        if (!e) {
          // nueva desde el último listado completo (o con un push recién visto): llega con su aviso
          this.known.set(name, { sha: target.oid, date, at: now, fresh: !quiet && (this.listedOnce || fresh.has(name)) });
          return;
        }
        e.at = now;
        if (e.sha !== target.oid) Object.assign(e, { sha: target.oid, date });
        if (!quiet && fresh.has(name) && !tracked.has(name)) e.fresh = true;
      };
      const readRefs = (repo, list) =>
        list.forEach((name, i) => {
          const r = repo?.['t' + i];
          if (r) see(name, r.target);
          else gone.push(name);
        });
      const aliases = (list) =>
        list.map((name, i) => `t${i}: ref(qualifiedName: ${JSON.stringify('refs/heads/' + name)}) { ${GQL_TARGET_CI} }`).join('\n');

      const listing = this.listing;
      const first = names.slice(0, PAGE);
      // con la entrada de cada PR en la cola de fusión (ítem 231), salvo en un GitHub Enterprise cuyo esquema no la tiene
      const closes = !(Date.now() - (this.lastPoll.closes || 0) < CLOSES_EVERY);
      if (closes) this.lastPoll.closes = Date.now(); // también si falla: el ciclo siguiente va sin ellos
      const query = () => `query($owner: String!, $name: String!${listing ? ', $q: String, $after: String' : ''}) {
        rateLimit { cost remaining limit resetAt }
        repository(owner: $owner, name: $name) {
          defaultBranchRef { name ${GQL_TARGET_CI} }
          all: refs(refPrefix: "refs/heads/", first: 1) { totalCount }
          ${listing ? `page: ${this.refsPage()}` : ''}
          pullRequests(states: OPEN, first: 50, orderBy: {field: UPDATED_AT, direction: DESC}) {
            totalCount
            nodes { number title isDraft reviewDecision mergeable url additions deletions changedFiles headRefName baseRefName isCrossRepository createdAt author { login avatarUrl } reviewRequests(first: 10) { nodes { requestedReviewer { ... on User { login } } } } assignees(first: 10) { nodes { login } } commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }${this.missing.has('mergeQueueEntry') ? '' : ' ' + GQL_QUEUE}${closes && !this.missing.has('closingIssuesReferences') ? ' ' + GQL_CLOSES : ''} }
          }
          ${aliases(first)}
        }
      }`;
      const vars = listing ? { q: this.filter || null, after: listing.after } : {};
      let data;
      while (!data) {
        try {
          data = (await this.gql(query(), vars)) || {};
        } catch (err) {
          // un GitHub Enterprise viejo no conoce un campo y rechaza la consulta entera: se repite sin él, una vez por campo y fuente
          const field = err.kind === 'graphql' && GQL_OPTIONAL.find((f) => !this.missing.has(f) && new RegExp(`\\b${f}\\b`).test(err.detail || ''));
          if (!field) {
            if (listing?.after && err.kind === 'graphql') this.listing = null; // un cursor vencido no traba el ciclo: se vuelve a listar
            throw err;
          }
          this.missing.add(field);
        }
      }
      const repo = data?.repository;
      if (!repo) throw this.notFound();
      // un repo sin ningún commit: GraphQL responde 200 sin rama por defecto y sin ramas (REST, el 409 de abajo); los dos
      // dicen «Repo vacío» y se reintenta con calma hasta el primer push
      if (!repo.defaultBranchRef && repo.all?.totalCount === 0) throw this.empty();

      const def = repo.defaultBranchRef?.name || def0;
      this.data.repo.defaultBranch = def;
      if (repo.defaultBranchRef) see(def, repo.defaultBranchRef.target);
      if (repo.all) this.data.totalBranches = repo.all.totalCount;
      this.data.totalExact = true;
      readRefs(repo, first);
      const checkRefs = async (list) => {
        for (let i = 0; i < list.length; i += PAGE) {
          const chunk = list.slice(i, i + PAGE);
          const more = await this.gql(`query($owner: String!, $name: String!) {
            rateLimit { cost remaining limit resetAt }
            repository(owner: $owner, name: $name) { ${aliases(chunk)} }
          }`);
          readRefs(more?.repository, chunk);
        }
      };
      await checkRefs(names.slice(PAGE));

      if (listing) {
        this.readPage(repo.page, see, absent);
        // el resto del listado mientras quede tiempo (la mitad del ciclo: la otra es para la historia)
        const until = now + (deadline - now) / 2;
        const before = this.spent();
        while (this.listing && Date.now() < until) {
          let page;
          try {
            const more = await this.gql(
              `query($owner: String!, $name: String!, $q: String, $after: String) {
                rateLimit { cost remaining limit resetAt }
                repository(owner: $owner, name: $name) { page: ${this.refsPage()} }
              }`,
              { q: this.filter || null, after: this.listing.after },
            );
            page = more?.repository?.page;
          } catch (err) {
            if (hard(err)) throw err;
            this.listing = null; // se vuelve a empezar en el próximo turno
            break;
          }
          this.readPage(page, see, absent);
        }
        // el listado pagina sobre una lista que puede cambiar mientras tanto: una rama que falta no
        // necesariamente se borró, así que se pregunta por ella antes de avisar
        await checkRefs(absent.filter((name) => name !== def));
        this.bulkCost += this.spent() - before;
      }

      for (const name of new Set(gone)) {
        if (name === def) continue;
        this.known.delete(name);
        this.data.ci.delete(name);
        const p = this.pushedAt.get(name);
        if (p && !p.deleted) p.deleted = true; // no volver a preguntar por ella
        const b = tracked.get(name);
        if (!b) continue;
        tracked.delete(name);
        if (!quiet) acts.push(this.branchDeleted(name, b.sha));
      }

      /* ramas dibujadas que se movieron y ramas nuevas con actividad: su historia va antes que la del resto */
      const moved = [];
      const arrived = [];
      for (const [name, e] of this.known) {
        if (this.missed(e)) continue;
        const b = tracked.get(name);
        if (b ? b.sha !== e.sha : e.fresh) (b ? moved : arrived).push(name);
      }
      await this.ensureHistory([...moved, ...arrived].map((name) => this.known.get(name).sha));
      for (const name of moved) {
        const b = tracked.get(name);
        const e = this.known.get(name);
        if (!commits.has(e.sha)) {
          e.miss = e.sha;
          continue;
        }
        const from = b.sha;
        b.sha = e.sha;
        if (quiet) continue;
        b.movedAt = now;
        const a = await this.branchMoved(name, from, e.sha);
        if (a) acts.push(a);
      }
      for (const name of arrived) {
        const e = this.known.get(name);
        e.fresh = false;
        if (!commits.has(e.sha)) {
          e.miss = e.sha;
          continue;
        }
        this.admit(name, e).movedAt = now;
        acts.push(this.branchAppeared(name, e.sha));
      }

      const prs = repo.pullRequests || { totalCount: 0, nodes: [] }; // null si el token no tiene permiso de PRs
      this.data.pullsUnknown = !repo.pullRequests; // sin permiso no se sabe qué ramas tienen PR (js/textview.js: «sin PR abierto»)
      const at = Date.now();
      const was = (p) => this.data.pulls.get(p.number);
      const pulls = prs.nodes.map((p) => ({
        number: p.number,
        title: p.title || '',
        head: p.headRefName || '',
        base: p.baseRefName || '',
        sameRepo: !p.isCrossRepository,
        url: p.url,
        draft: !!p.isDraft,
        review: p.reviewDecision === 'APPROVED' ? 'approved' : p.reviewDecision === 'CHANGES_REQUESTED' ? 'changes' : null, // «changes» solo lo usa la salud: ya tuvo revisión
        user: p.author ? { login: p.author.login, name: p.author.login, avatar: p.author.avatarUrl } : null,
        requested: logins(p.reviewRequests?.nodes?.map((r) => r?.requestedReviewer)),
        assignees: logins(p.assignees?.nodes),
        createdAt: Date.parse(p.createdAt) || Date.now(),
        ci: ciState(p.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state),
        queue: queueOf(p.mergeQueueEntry, at), // su lugar en la cola de fusión, o null fuera de ella (ítem 231)
        // ¿choca con su base (ítem 268)? Mientras GitHub lo calcula (UNKNOWN: tras cada push a la base), vale lo último que dijo, si la base es la misma
        conflict: p.mergeable === 'CONFLICTING' || (p.mergeable !== 'MERGEABLE' && !!was(p)?.conflict && was(p).base === p.baseRefName),
        closes: closes ? closesOf(p.closingIssuesReferences, `${this.owner}/${this.name}`, this.ep.web) : was(p)?.closes || null, // qué issues cierra (ítem 283); entre consultas vale lo último que dijo
        size: U.prSize(p.additions, p.deletions, p.changedFiles), // líneas sumadas y quitadas, y archivos (ítem 254)
      }));
      await this.applyPulls(acts, quiet, pulls, prs.totalCount);
      this.lastPoll.pulls = Date.now();
    }

    /** Anota el estado de los checks de una rama. Si la rama por defecto pasa a rojo, avisa (no al cargar). */
    setCi(name, state, acts, quiet) {
      const prev = this.data.ci.get(name) || null;
      if (state) this.data.ci.set(name, state);
      else this.data.ci.delete(name);
      if (quiet || state !== 'failure' || prev === 'failure' || name !== this.data.repo.defaultBranch) return;
      const sha = this.known.get(name)?.sha || this.data.branches.get(name)?.sha;
      acts.push(
        this.activity('ci-fail', {
          title: M('act.ciFailed', { branch: name }),
          detail: this.data.commits.get(sha)?.message ? U.firstLine(this.data.commits.get(sha).message) : '',
          branch: name,
          sha,
          url: this.link ? this.link('commits', name) : `${this.ep.web}/${this.owner}/${this.name}/commits/${encodeURIComponent(name)}`, // cada servicio, con su dirección
        }),
      );
    }

    /** Sin token no hay GraphQL: los checks de la rama por defecto y de las fijadas, una consulta por
        cada una que se movió (check-runs del commit). Las demás ramas quedan sin estado, para no gastar cuota. */
    async syncCiRest(acts, quiet) {
      const def = this.data.repo.defaultBranch;
      for (const name of [def, ...this.pins]) {
        const sha = this.data.branches.get(name)?.sha;
        if (!sha || this.ciSha.get(name) === sha) continue;
        const res = await this.api(`${this.base}/commits/${sha}/check-runs?per_page=100`, { allow: [403, 404] });
        const runs = res.data?.check_runs;
        if (!runs) continue; // sin permiso o sin esa API: la rama queda sin estado
        const bad = runs.some((r) => ['failure', 'timed_out', 'cancelled', 'action_required'].includes(r.conclusion));
        const state = !runs.length ? null : bad ? 'failure' : runs.some((r) => r.status !== 'completed') ? 'pending' : 'success';
        // un commit sin terminar se vuelve a preguntar en el próximo ciclo
        if (state !== 'pending') this.ciSha.set(name, sha);
        this.setCi(name, state, acts, quiet);
      }
    }

    /** Una página del listado de ramas (en orden alfabético, con el filtro aplicado en GitHub). */
    refsPage() {
      return `refs(refPrefix: "refs/heads/", first: ${PAGE}, after: $after, query: $q) {
        totalCount
        pageInfo { hasNextPage endCursor }
        nodes { name ${GQL_TARGET} }
      }`;
    }

    readPage(page, see, absent) {
      const l = this.listing;
      if (!l) return;
      if (!page) {
        this.listing = null;
        return;
      }
      for (const r of page.nodes) see(r.name, r.target);
      if (this.filter) this.data.matchingBranches = page.totalCount;
      l.pages++;
      if (page.pageInfo?.hasNextPage) {
        l.after = page.pageInfo.endCursor;
        return;
      }
      // listado completo: lo que no apareció en él ni se vio de otra forma desde que empezó, quizás ya no existe
      for (const [name, e] of this.known) if (e.at < l.startedAt) absent.push(name);
      this.listing = null;
      this.listedAt = Date.now();
      this.listedOnce = true;
      this.listPages = l.pages;
    }

    /** Cada cuánto se vuelve a listar todo: en cada ciclo si cabe en una consulta; si no, cada unos
        minutos (los cambios del medio los trae la API de actividad, que dice qué ramas mirar). */
    listPeriod() {
      if (this.listPages <= 1) return 0;
      return Math.max((this.activityOk ? 5 : 1) * 60000, this.listPages * 6000);
    }

    /** Las n ramas con pushes más recientes según la actividad conocida (que pasan el filtro). */
    recentPushes(n) {
      return [...this.pushedAt]
        .filter(([name, p]) => !p.deleted && U.matches(name, this.filter))
        .sort((a, b) => b[1].time - a[1].time)
        .slice(0, n)
        .map(([name]) => name);
    }

    /** Las n ramas dibujadas con actividad más reciente. */
    mostActive(n) {
      const { commits } = this.data;
      const t = (b) => Math.max(commits.get(b.sha)?.date || 0, b.movedAt || 0);
      return [...this.data.branches.values()]
        .filter((b) => !b.isDefault)
        .sort((a, b) => t(b) - t(a))
        .slice(0, n)
        .map((b) => b.name);
    }

    /** Registra actividad de una rama (push, creación o borrado) con su hora. */
    notePush(name, time, deleted, live) {
      const p = this.pushedAt.get(name);
      if (p && p.time >= time) return;
      this.pushedAt.set(name, { time, deleted });
      if (live && this.mode === 'graphql') this.freshRefs.add(name);
      if (this.pushedAt.size > 20000) this.pushedAt = new Map([...this.pushedAt].sort((a, b) => b[1].time - a[1].time).slice(0, 15000));
    }

    /**
     * Últimos pushes del repo según su API de actividad: qué ramas se movieron y
     * cuándo, casi al instante y en una sola consulta (con ETag). Al cargar sigue
     * unas páginas hacia atrás, así las ramas más activas se cargan primero.
     * Si el token no puede leerla, quedan los eventos del repo (llegan con retraso).
     */
    async syncActivity(deep, need) {
      if (!this.activityOk) return;
      let path = `${this.base}/activity?per_page=100`;
      for (let page = 0; path && page < (deep ? 5 : 1); page++) {
        let res;
        try {
          res = await this.api(path, { cacheKey: page ? null : 'activity' });
        } catch (err) {
          if (hard(err)) throw err;
          if (!unavailable(err)) return; // pasajero: se vuelve a intentar en el ciclo siguiente
          this.activityOk = false;
          console.warn('No se pudo leer la API de actividad; se usan los eventos del repo:', err.message);
          return;
        }
        if (!res.fresh && !deep) return;
        for (const it of res.data || []) {
          if (!it.ref?.startsWith('refs/heads/')) continue;
          const live = !deep && !this.seenActivity.has(it.id);
          this.seenActivity.add(it.id);
          this.notePush(it.ref.slice(11), Date.parse(it.timestamp) || 0, it.activity_type === 'branch_deletion', live);
        }
        if (this.seenActivity.size > 5000) this.seenActivity = new Set([...this.seenActivity].slice(-2000));
        const known = [...this.pushedAt].filter(([name, p]) => !p.deleted && U.matches(name, this.filter)).length;
        if (known >= need + 10) return;
        const next = (res.headers?.get('Link') || '').match(/<([^>]+)>;\s*rel="next"/);
        path = next ? next[1].replace(this.ep.api, '') : null;
      }
    }

    /* ---------- modos REST ---------- */

    async detectRestMode() {
      const res = await this.api(`${this.base}/branches?per_page=100`, { cacheKey: 'branches' });
      const more = /rel="next"/.test(res.headers?.get('Link') || '');
      this.mode = more ? 'events' : 'list';
      if (more) await this.countBranches();
      else this.branchList = res; // syncBranchList la usa en este mismo ciclo: sin token, repetirla gasta cuota
    }

    /** Total de ramas sin listarlas: con per_page=1, la última página es el total. */
    async countBranches() {
      this.lastPoll.count = Date.now();
      const res = await this.api(`${this.base}/branches?per_page=1`);
      const last = (res.headers?.get('Link') || '').match(/[?&]page=(\d+)>; rel="last"/);
      this.data.totalBranches = last ? Number(last[1]) : (res.data || []).length;
      this.data.totalExact = true;
    }

    async syncBranchList(acts, quiet) {
      const res = this.branchList || (await this.api(`${this.base}/branches?per_page=100`, { cacheKey: 'branches' }));
      this.branchList = null;
      if (/rel="next"/.test(res.headers?.get('Link') || '')) this.mode = 'events'; // creció: desde el próximo ciclo

      const remote = new Map(res.data.map((b) => [b.name, { sha: b.commit.sha, protected: !!b.protected }]));
      await this.applyBranchList(acts, quiet, remote);
    }

    /** Compara el listado de ramas (`remote`: nombre -> { sha, protected }) con el anterior: ramas
        nuevas, movidas y borradas, con sus actividades. Las que aún no tienen su historia esperan
        turno (fillBacklog). */
    async applyBranchList(acts, quiet, remote) {
      if (!remote.size && !this.data.loaded) throw this.empty(); // un repo recién creado: «Repo vacío», y se mira de nuevo con calma
      this.data.totalBranches = remote.size;
      this.data.matchingBranches = this.filter ? [...remote.keys()].filter((n) => U.matches(n, this.filter)).length : null;
      const { branches: tracked, commits } = this.data;
      const prev = this.remoteHeads;
      this.remoteHeads = remote;

      // todas las que se quieren mostrar; las que aún no tienen su historia esperan turno (fillBacklog)
      const known = new Map();
      for (const [name, info] of remote) {
        if (!this.wanted(name)) continue;
        const old = this.known.get(name);
        known.set(name, old && old.sha === info.sha ? Object.assign(old, { protected: info.protected }) : { sha: info.sha, protected: info.protected, date: 0 });
      }
      this.known = known;

      for (const [name, info] of prev) {
        if (remote.has(name)) continue;
        const was = tracked.delete(name);
        if (!quiet && (was || this.wanted(name))) acts.push(this.branchDeleted(name, info.sha));
      }
      for (const name of [...tracked.keys()]) if (!known.has(name)) tracked.delete(name); // ya no pasa el filtro

      /* ramas dibujadas que se movieron y, en vivo, ramas nuevas o que se movieron: van antes que el resto */
      const changed = []; // [nombre, sha anterior o null si es nueva]
      for (const [name, e] of known) {
        const b = tracked.get(name);
        if (b) {
          b.protected = e.protected;
          if (b.sha !== e.sha && !this.missed(e)) changed.push([name, b.sha]);
          continue;
        }
        const before = prev.get(name);
        if (!quiet && prev.size && (!before || before.sha !== e.sha)) changed.push([name, before?.sha || null]);
      }
      if (!changed.length) return;
      await this.ensureHistory(changed.map(([name]) => known.get(name).sha));
      for (const [name, from] of changed) {
        const e = known.get(name);
        if (!commits.has(e.sha)) {
          e.miss = e.sha;
          continue;
        }
        let b = tracked.get(name);
        if (b) b.sha = e.sha;
        else b = this.admit(name, e);
        if (quiet) continue;
        b.movedAt = Date.now();
        if (!from) acts.push(this.branchCreated(name, e.sha));
        else {
          const a = await this.branchMoved(name, from, e.sha);
          if (a) acts.push(a);
        }
      }
    }

    async syncFromEvents(acts, initial, quiet) {
      if (quiet) {
        // las que se conocen por el feed (sin token no se pueden listar miles de ramas)
        const def = this.data.repo.defaultBranch;
        const names = new Set([def, ...this.pins, ...this.recentRefs.filter((n) => U.matches(n, this.filter))]);
        const known = new Map();
        for (const name of names) {
          if (!name || this.refLatest.get(name) === 'DeleteEvent') continue;
          known.set(name, this.known.get(name) || { sha: this.data.branches.get(name)?.sha || null, date: 0 });
        }
        this.known = known;
        for (const name of [...this.data.branches.keys()]) if (!known.has(name)) this.data.branches.delete(name);
        if (initial) return; // los eventos iniciales ya se leyeron en loadRepo
      }
      const res = await this.api(`${this.base}/events?per_page=50`, { cacheKey: 'events' });
      this.lastPoll.events = Date.now();
      if (!res.fresh) return;
      const fresh = (res.data || []).filter((ev) => !this.seenEvents.has(ev.id)).reverse(); // más antiguos primero
      await this.enrichPulls(fresh);
      for (const ev of fresh) {
        this.seenNow.push(ev.id);
        await this.applyEvent(ev, acts);
      }
    }

    async applyEvent(ev, acts) {
      const p = ev.payload || {};
      const a = this.mapEvent(ev);
      const tracked = this.data.branches;
      let ref = null;
      if (ev.type === 'PushEvent' && p.ref?.startsWith('refs/heads/')) ref = p.ref.slice(11);
      if ((ev.type === 'CreateEvent' || ev.type === 'DeleteEvent') && p.ref_type === 'branch') ref = p.ref;
      if (!ref) {
        if (a) acts.push(a);
        return;
      }
      this.refLatest.set(ref, ev.type);
      this.recentRefs = this.recentRefs.filter((n) => n !== ref);
      if (ev.type !== 'DeleteEvent') this.recentRefs.unshift(ref);
      if (!this.wanted(ref)) return;
      if (ev.type === 'DeleteEvent') {
        const b = tracked.get(ref);
        tracked.delete(ref);
        this.known.delete(ref);
        if (b && a) {
          const d = this.branchDeleted(ref, b.sha);
          Object.assign(a, { kind: d.kind, detail: d.detail, sha: d.sha });
        }
      } else {
        const sha = p.head && this.data.commits.has(p.head) ? p.head : await this.fetchBranch(p.head || ref);
        if (sha) {
          this.known.set(ref, { sha, date: 0 });
          const b = tracked.get(ref) || this.admit(ref, { sha });
          b.sha = sha;
          b.movedAt = Date.now();
          if (a) {
            a.sha = sha;
            if (ev.type === 'CreateEvent') a.detail = this.branchCreated(ref, sha).detail;
            else a.detail ||= U.firstLine(this.data.commits.get(sha)?.message);
          }
        }
      }
      if (a) acts.push(a);
    }

    /** Trae historial desde una rama o sha (REST) y devuelve el sha de la cabeza. */
    async fetchBranch(refOrSha) {
      const { data } = await this.api(
        `${this.base}/commits?sha=${encodeURIComponent(refOrSha)}&per_page=${this.depth}`,
        { allow: [404, 409, 422] },
      );
      for (const c of data || []) this.addCommit(c);
      return data?.[0]?.sha || null;
    }

    /** Commits cargados que tocaron `path` (archivo o carpeta): una consulta `/commits?path=` por cabeza,
        la de la rama por defecto primero y como mucho 5 en total. Devuelve un Set de SHA. */
    async commitsByPath(path) {
      const clean = String(path || '').trim().replace(/^\/+|\/+$/g, '');
      const out = new Set();
      if (!clean) return out;
      const def = this.data.repo.defaultBranch;
      const heads = [...this.data.branches.values()].sort((a, b) => (b.name === def) - (a.name === def)).slice(0, 5);
      for (const b of heads) {
        const { data } = await this.api(`${this.base}/commits?sha=${encodeURIComponent(b.sha)}&path=${encodeURIComponent(clean)}&per_page=100`, { allow: [404, 409, 422] });
        for (const c of data || []) if (this.data.commits.has(c.sha)) out.add(c.sha);
      }
      return out;
    }

    /** Los últimos commits que tocaron `path` hasta `sha` (el primero, el propio `sha` si lo cambió): una consulta
        `/commits?sha=&path=`. Devuelve [{ sha, author, date, message }], sin líneas (eso es otra entrega). */
    async fileLog(path, sha, n = 8) {
      const clean = String(path || '').trim().replace(/^\/+|\/+$/g, '');
      if (!clean || !sha) return [];
      const { data } = await this.api(`${this.base}/commits?sha=${encodeURIComponent(sha)}&path=${encodeURIComponent(clean)}&per_page=${n}`, { allow: [404, 409, 422] });
      return (data || []).slice(0, n).map((c) => ({
        sha: c.sha,
        author: c.commit?.author?.name || c.author?.login || '',
        date: Date.parse(c.commit?.committer?.date || c.commit?.author?.date) || 0,
        message: U.firstLine(c.commit?.message || ''),
      }));
    }

    /** Blame por líneas (GraphQL `Commit.blame`, solo con token): quién escribió cada tramo del archivo en `sha`.
        Devuelve [{ from, to, sha, author, date, message }] ordenado por línea, o null si no hay token o GitHub no lo da
        (el que llama cae a `fileLog`). Una consulta. */
    async fileBlame(path, sha, max = 400) {
      const clean = String(path || '').trim().replace(/^\/+|\/+$/g, '');
      if (!this.token || !clean || !sha) return null;
      let data;
      try {
        data = await this.gql(
          `query($owner: String!, $name: String!, $oid: GitObjectID!, $path: String!) {
            repository(owner: $owner, name: $name) {
              object(oid: $oid) { ... on Commit { blame(path: $path) { ranges {
                startingLine endingLine
                commit { oid messageHeadline author { name date user { login } } }
              } } } }
            }
          }`,
          { oid: sha, path: clean },
        );
      } catch (err) {
        if (err?.kind === 'rate') throw err;
        return null;
      }
      const ranges = data?.repository?.object?.blame?.ranges;
      if (!Array.isArray(ranges) || !ranges.length) return null;
      return ranges
        .slice(0, max)
        .map((r) => ({
          from: r.startingLine,
          to: r.endingLine,
          sha: r.commit?.oid || '',
          author: r.commit?.author?.name || r.commit?.author?.user?.login || '',
          date: Date.parse(r.commit?.author?.date) || 0,
          message: U.firstLine(r.commit?.messageHeadline || ''),
        }))
        .sort((a, b) => a.from - b.from);
    }

    /** El CODEOWNERS de la rama por defecto: { path, text } del primero que existe en `.github/`, la raíz o `docs/` (el
        orden en que lo busca GitHub), o null si no hay. Se pide una vez por repo y solo cuando el panel de cambios lo
        necesita; un fallo no se recuerda (el próximo panel lo vuelve a pedir). */
    codeOwners() {
      // las fuentes que heredan de esta (Codeberg, Bitbucket, Azure, las carpetas locales) no tienen esta API; la que
      // sabe leer el suyo trae su propio askCodeOwners (GitLab, ítem 245) y usa esta misma memoria
      if (this.constructor !== GitHubSource && this.askCodeOwners === GitHubSource.prototype.askCodeOwners) return Promise.resolve(null);
      // un fallo se recuerda 5 minutos: ni un 403 que no se pasa solo ni la cuota agotada se piden en cada commit
      if (this.ownersAsk && this.ownersFail && Date.now() - this.ownersFail > OWNERS_RETRY_MS) this.ownersAsk = null;
      if (!this.ownersAsk) {
        const ask = this.askCodeOwners();
        this.ownersAsk = ask;
        this.ownersFail = 0;
        ask.catch(() => {
          if (this.ownersAsk === ask) this.ownersFail = Date.now();
        });
      }
      return this.ownersAsk;
    }

    async askCodeOwners() {
      const where = ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS'];
      if (this.token) {
        // con token, una consulta de GraphQL por las tres ubicaciones
        const ref = this.data.repo.defaultBranch || 'HEAD';
        const data = await this.gql(
          `query($owner: String!, $name: String!, $a: String!, $b: String!, $c: String!) {
            repository(owner: $owner, name: $name) {
              a: object(expression: $a) { ... on Blob { text isBinary } }
              b: object(expression: $b) { ... on Blob { text isBinary } }
              c: object(expression: $c) { ... on Blob { text isBinary } }
            }
          }`,
          { a: `${ref}:${where[0]}`, b: `${ref}:${where[1]}`, c: `${ref}:${where[2]}` },
        );
        const repo = data?.repository || {};
        const i = ['a', 'b', 'c'].findIndex((k) => typeof repo[k]?.text === 'string' && !repo[k].isBinary);
        return i < 0 ? null : { path: where[i], text: repo[['a', 'b', 'c'][i]].text };
      }
      // sin token, por REST y en orden, hasta el primero que exista
      for (const path of where) {
        const { data, status } = await this.api(`${this.base}/contents/${U.encPath(path)}`, { allow: [404] });
        if (status === 404 || data?.type !== 'file') continue;
        // el primero que existe manda, aunque sea vacío o no se pueda leer (de más de 1 MB, `/contents` no da su contenido)
        if (data.encoding !== 'base64' || (data.size > 0 && !data.content)) return { path, text: '' };
        const { text, binary } = U.b64decode(data.content || '');
        return { path, text: binary ? '' : text };
      }
      return null;
    }

    /* ---------- commits ---------- */

    /**
     * Trae la historia que falta de esas cabezas. Por REST, `depth` commits por rama (una consulta
     * cada una). Con GraphQL, de a poco y muchas ramas por consulta: primero `first` commits por
     * rama y, si su línea principal aún no llega a lo que ya estaba cargado, el resto hasta `depth`,
     * desde el primer commit que falta. Una rama nueva casi nunca pide más de una vuelta.
     */
    async ensureHistory(shas, first = FIRST) {
      const { commits } = this.data;
      const missing = [...new Set(shas)].filter((s) => s && !commits.has(s));
      if (!missing.length) return;
      if (this.mode !== 'graphql') {
        for (const sha of missing) if (!commits.has(sha)) await this.fetchBranch(sha);
        return;
      }
      const added = new Set(); // lo traído en esta llamada; lo de antes es "lo ya cargado"
      let jobs = missing.map((sha) => ({ head: sha, from: sha, n: Math.min(first, this.depth) }));
      for (let round = 0; jobs.length && round < 8; round++) {
        await this.fetchHistories(jobs, added);
        const next = new Map(); // desde -> pedido (dos ramas que siguen por el mismo camino piden una vez)
        for (const job of jobs) {
          if (!commits.has(job.head)) continue; // GitHub no la encontró
          let sha = job.head;
          let steps = 0;
          while (steps < this.depth && added.has(sha)) {
            sha = commits.get(sha).parents[0];
            steps++;
          }
          // llegó al tope, a la raíz o a lo ya cargado; o se trabó en el mismo commit (no hay más que pedir)
          if (steps >= this.depth || !sha || commits.has(sha) || sha === job.from) continue;
          const n = this.depth - steps;
          if ((next.get(sha)?.n || 0) < n) next.set(sha, { head: job.head, from: sha, n });
        }
        jobs = [...next.values()];
      }
    }

    /**
     * «Cargar más» de la ficha de una rama: otra tanda de su historia (tantos commits como el tope de Commits por
     * rama), desde donde se cortó lo cargado. Una consulta, solo para esa rama: las demás no cambian. Devuelve
     * cuántos commits se sumaron (0: la historia ya estaba entera) y avisa con un `update` tranquilo para que el grafo los dibuje.
     */
    async loadMore(name) {
      const b = this.data.branches.get(name);
      const from = b && U.historyCut(this.data.commits, b.sha);
      if (!from) return 0;
      // se cuentan los que agregó esta consulta (no la diferencia de tamaño: el ciclo de sondeo puede sumar o recortar a la vez)
      const added = new Set();
      if (this.mode === 'graphql') await this.historyQuery([{ head: b.sha, from, n: this.depth }], added, 0);
      else {
        const { data } = await this.api(`${this.base}/commits?sha=${encodeURIComponent(from)}&per_page=${this.depth}`, { allow: [404, 409, 422] });
        for (const c of data || []) if (this.addCommit(c)) added.add(c.sha);
      }
      // el padre que falta existe en GitHub: no traer nada es un fallo (la consulta pesada que se rindió, un 404…)
      if (!added.size) throw new Error('No se pudo traer la historia desde ' + from);
      for (const sha of added) this.kept.add(sha);
      if (this.running) this.emit('update', { activities: [], initial: false, calm: true });
      return added.size;
    }

    /** Historia de varias ramas, en consultas de unos cientos de commits. */
    async fetchHistories(jobs, added) {
      for (let i = 0; i < jobs.length; ) {
        const size = Math.max(4, Math.min(40, Math.floor(400 / jobs[i].n)));
        await this.historyQuery(jobs.slice(i, (i += size)), added);
      }
    }

    /** Si GitHub no alcanza a resolver la consulta (demasiado pesada), se parte en dos, hasta dos veces. */
    async historyQuery(chunk, added, tries = 2) {
      // los sha salen de lo que contestó la API: van como variables, no pegados al texto, para que no puedan cambiar la consulta
      const oids = Object.fromEntries(chunk.map((j, i) => [`o${i}`, j.from]));
      const query = `query($owner: String!, $name: String!${chunk.map((j, i) => `, $o${i}: GitObjectID!`).join('')}) {
        rateLimit { cost remaining limit resetAt }
        repository(owner: $owner, name: $name) {
          ${chunk.map((j, i) => `h${i}: object(oid: $o${i}) { ... on Commit { history(first: ${j.n}) { nodes { ${GQL_COMMIT} } } } }`).join('\n')}
        }
      }`;
      let data;
      try {
        data = await this.gql(query, oids);
      } catch (err) {
        const heavy = err.kind === 'graphql' || err.status === 502 || err.status === 504;
        if (!heavy) throw err;
        if (chunk.length === 1) return console.warn('No se pudo traer la historia de', chunk[0].from, err.message);
        if (!tries) throw err;
        const half = Math.ceil(chunk.length / 2);
        await this.historyQuery(chunk.slice(0, half), added, tries - 1);
        await this.historyQuery(chunk.slice(half), added, tries - 1);
        return;
      }
      chunk.forEach((_, i) => {
        for (const c of data?.repository?.['h' + i]?.history?.nodes || []) if (this.addGqlCommit(c)) added.add(c.oid);
      });
    }

    addCommit(c) {
      if (this.data.commits.has(c.sha)) return false;
      this.data.commits.set(c.sha, {
        sha: c.sha,
        parents: (c.parents || []).map((p) => p.sha),
        message: c.commit?.message || '',
        author: {
          name: c.commit?.author?.name || c.author?.login || '',
          login: c.author?.login || null,
          avatar: c.author?.avatar_url || null,
        },
        date: Date.parse(c.commit?.committer?.date || c.commit?.author?.date) || Date.now(),
        url: c.html_url || `${this.data.repo.url}/commit/${c.sha}`,
        ...agentOf({ name: c.commit?.author?.name, login: c.author?.login, email: c.commit?.author?.email }, c.commit?.message),
        ...this.signed(restSig(c.commit?.verification)),
      });
      this.kids = null;
      return true;
    }

    addGqlCommit(c) {
      if (!c?.oid || this.data.commits.has(c.oid)) return false;
      this.data.commits.set(c.oid, {
        sha: c.oid,
        parents: (c.parents?.nodes || []).map((p) => p.oid),
        message: c.messageHeadline || '',
        author: {
          name: c.author?.name || c.author?.user?.login || '',
          login: c.author?.user?.login || null,
          avatar: c.author?.user?.avatarUrl || null,
        },
        date: Date.parse(c.committedDate) || Date.now(),
        url: c.url || `${this.data.repo.url}/commit/${c.oid}`,
        // el cuerpo no se guarda (solo el titular): de él sale el agente, si lo firma uno (Co-Authored-By, sesión)
        ...agentOf({ name: c.author?.name, login: c.author?.user?.login, email: c.author?.email }, c.messageBody ? `${c.messageHeadline || ''}\n\n${c.messageBody}` : c.messageHeadline),
        // y si dice que rompe la compatibilidad (el pie de Conventional Commits), para la salud del repo
        ...(/^BREAKING[ -]CHANGE: /m.test(c.messageBody || '') ? { breaking: true } : {}),
        ...this.signed(sigOf(c)),
      });
      this.kids = null;
      return true;
    }

    /** Descarta commits que ya no alcanza ninguna rama visible y limita el total. */
    gc() {
      const { commits, branches } = this.data;
      const heads = [...branches.values()].map((b) => b.sha);
      const keep = U.reachable(commits, heads).set;
      const before = commits.size;
      for (const sha of [...commits.keys()]) if (!keep.has(sha)) commits.delete(sha);
      for (const sha of this.kept) if (!commits.has(sha)) this.kept.delete(sha); // ya ninguna rama los alcanza
      const cap = Math.max(600, this.depth * (branches.size + 10) * 2) + this.kept.size;
      if (commits.size > cap) {
        const headSet = new Set(heads);
        // lo traído con «Cargar más» es lo más viejo: recortar por fecha lo borraría primero
        const old = [...commits.values()].filter((c) => !headSet.has(c.sha) && !this.kept.has(c.sha)).sort((a, b) => a.date - b.date);
        for (const c of old.slice(0, commits.size - cap)) commits.delete(c.sha);
      }
      if (commits.size !== before) this.kids = null;
    }

    authorOf(sha) {
      const c = this.data.commits.get(sha);
      return c ? { name: c.author.name, login: c.author.login, avatar: c.author.avatar } : null;
    }

    /** Hijos de cada commit cargado (se rehace solo cuando cambian los commits). */
    childIndex() {
      if (this.kids) return this.kids;
      const kids = new Map();
      for (const c of this.data.commits.values()) for (const p of c.parents) (kids.get(p) || kids.set(p, []).get(p)).push(c.sha);
      return (this.kids = kids);
    }

    /**
     * Rama visible que contiene `sha`: la que lo tiene como cabeza, la por defecto o la más cercana
     * hacia adelante. Recorre los descendientes del commit (unos pocos) en vez de la historia de
     * cada rama, así no cuesta más con miles de ramas.
     */
    branchContaining(sha, exclude) {
      const { branches, commits } = this.data;
      const heads = new Map();
      let def = null;
      for (const b of branches.values()) {
        if (b.name === exclude) continue;
        if (b.sha === sha) return b.name;
        if (b.isDefault) def = b;
        if (!heads.has(b.sha)) heads.set(b.sha, b.name);
      }
      if (def && U.ancestors(commits, def.sha).set.has(sha)) return def.name;
      const kids = this.childIndex();
      const queue = [sha];
      const seen = new Set(queue);
      for (let i = 0; i < queue.length; i++) {
        for (const k of kids.get(queue[i]) || []) {
          if (seen.has(k)) continue;
          if (heads.has(k)) return heads.get(k);
          seen.add(k);
          queue.push(k);
        }
      }
      return null;
    }

    branchCreated(name, sha) {
      const from = this.branchContaining(sha, name);
      const c = this.data.commits.get(sha);
      return this.activity('branch-create', {
        title: M('act.branchCreated', { name }),
        detail: from ? M('act.branchFrom', { from, sha: U.shortSha(sha) }) : c ? U.firstLine(c.message) : M('act.branchAt', { sha: U.shortSha(sha) }),
        actor: this.authorOf(sha),
        branch: name,
        sha,
        url: `${this.data.repo.url}/tree/${encodeURIComponent(name)}`,
      });
    }

    /** Rama que aparece entre las más activas sin haberla visto antes (modo graphql). */
    branchAppeared(name, sha) {
      if (this.branchContaining(sha, name)) return this.branchCreated(name, sha);
      const c = this.data.commits.get(sha);
      return this.activity('push', {
        title: M('act.pushNewIn', { name }),
        detail: c ? U.firstLine(c.message) : '',
        actor: this.authorOf(sha),
        branch: name,
        sha,
        url: c?.url || `${this.data.repo.url}/commits/${encodeURIComponent(name)}`,
      });
    }

    branchDeleted(name, sha) {
      const into = this.branchContaining(sha, name);
      return this.activity(into ? 'branch-delete' : 'branch-delete-unmerged', {
        title: M('act.branchDeleted', { name }),
        detail: into ? M('act.branchDeletedMerged', { into }) : M('act.branchDeletedUnmerged', { sha: U.shortSha(sha) }),
        branch: name,
        sha: into ? sha : null,
      });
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
        try {
          const { data } = await this.api(`${this.base}/compare/${from}...${to}?per_page=1`);
          if (data.status === 'identical') return null;
          count = data.ahead_by;
          if (data.status !== 'ahead') {
            force = true;
            behind = data.behind_by;
          }
        } catch (err) {
          if (hard(err)) throw err;
          force = true;
        }
      }
      const base = { branch: name, sha: to, actor: this.authorOf(to), detail: head ? U.firstLine(head.message) : '' };
      if (force) {
        return this.activity('force', {
          ...base,
          title: M('act.force', { name }),
          detail: behind ? M('act.forceDetailDropped', { n: behind, sha: U.shortSha(to) }) : M('act.forceDetail', { sha: U.shortSha(to) }),
          url: `${this.data.repo.url}/commits/${encodeURIComponent(name)}`,
        });
      }
      if (head && head.parents.length > 1) {
        return this.activity('merge', { ...base, title: M('act.merge', { name }), url: head.url });
      }
      const n = count || 1;
      return this.activity('push', {
        ...base,
        title: M('act.pushNew', { n, name }),
        url: n > 1 ? `${this.data.repo.url}/compare/${from.slice(0, 12)}...${to.slice(0, 12)}` : head?.url,
      });
    }

    /* ---------- pull requests ---------- */

    mapPull(p) {
      // la base es este repo tal como lo nombra GitHub hoy (un repo renombrado ya no es `owner/name` escrito)
      const full = (p.base?.repo?.full_name || `${this.owner}/${this.name}`).toLowerCase();
      return {
        number: p.number,
        title: p.title || '',
        head: p.head?.ref || '',
        base: p.base?.ref || '',
        sameRepo: (p.head?.repo?.full_name || '').toLowerCase() === full,
        url: p.html_url,
        draft: !!p.draft,
        user: { login: p.user?.login, name: p.user?.login, avatar: p.user?.avatar_url },
        requested: logins(p.requested_reviewers), // a quiénes se les pidió revisión (sin los equipos) y quiénes están asignados:
        assignees: logins(p.assignees), //            el filtro por persona del Launchpad
        createdAt: Date.parse(p.created_at) || Date.now(),
      };
    }

    async syncPulls(acts, initial) {
      const { data, fresh } = await this.api(
        `${this.base}/pulls?state=open&per_page=50&sort=updated&direction=desc`,
        { cacheKey: 'pulls' },
      );
      this.lastPoll.pulls = Date.now();
      if (!fresh && !initial) return;
      await this.applyPulls(acts, initial, data.map((p) => this.mapPull(p)), null);
    }

    /** Compara la página de PRs abiertos con la anterior. Solo mira los 50 actualizados más recientemente. */
    async applyPulls(acts, quiet, list, total) {
      const next = new Map(list.map((p) => [p.number, p]));
      this.data.totalPulls = total ?? next.size;
      if (!quiet) {
        const since = (this.lastOk || Date.now()) - 180000;
        for (const [n, pr] of next) {
          if (this.data.pulls.has(n) || pr.createdAt < since) continue; // solo entró a la página, no es nuevo
          acts.push(
            this.activity('pr-open', {
              title: M(this.term(pr.draft ? 'act.prOpenedDraft' : 'act.prOpened'), { num: n }),
              detail: pr.title,
              ref: `${pr.head} → ${pr.base}`,
              branch: pr.sameRepo ? pr.head : null,
              actor: pr.user,
              url: pr.url,
              number: n,
            }),
          );
        }
        const gone = [...this.data.pulls.values()].filter((p) => !next.has(p.number)).slice(0, 20);
        const states = gone.length ? await this.pullStates(gone.map((p) => p.number)) : new Map();
        for (const pr of gone) {
          const s = states.get(pr.number);
          if (!s || s.state === 'open') continue; // sigue abierto, solo salió de la página
          acts.push(
            this.activity(s.merged ? 'pr-merge' : 'pr-close', {
              title: s.merged ? M(this.term('act.prMergedInto'), { num: pr.number, base: pr.base }) : M(this.term('act.prClosed'), { num: pr.number }),
              detail: pr.title,
              ref: `${pr.head} → ${pr.base}`,
              branch: s.merged ? pr.base : null,
              actor: s.by || pr.user,
              ...(s.merged ? { mergedBy: s.by || null, author: pr.user || null } : {}), // quién fusionó, sin el respaldo de quien lo abrió (resumen de la semana); y quién lo abrió (notas de la versión)
              url: pr.url,
              number: pr.number,
              openedAt: pr.createdAt, // para la salud del repo: cuánto tardó en fusionarse
            }),
          );
        }
      }
      this.data.pulls = next;
    }

    async pullStates(numbers) {
      const out = new Map();
      try {
        if (this.mode === 'graphql') {
          const query = `query($owner: String!, $name: String!) {
            rateLimit { cost remaining limit resetAt }
            repository(owner: $owner, name: $name) {
              ${numbers.map((n, i) => `p${i}: pullRequest(number: ${Number(n)}) { state merged mergedBy { login avatarUrl } }`).join('\n')}
            }
          }`;
          const data = await this.gql(query);
          numbers.forEach((n, i) => {
            const p = data?.repository?.['p' + i];
            if (p)
              out.set(n, {
                state: p.state.toLowerCase(),
                merged: !!p.merged,
                by: p.mergedBy ? { login: p.mergedBy.login, avatar: p.mergedBy.avatarUrl } : null,
              });
          });
        } else {
          // sin GraphQL, una sola consulta: los PRs actualizados hace poco, abiertos o no. Uno que se fusionó
          // o se cerró acaba de actualizarse y está ahí; el que no está sigue abierto (solo lo desplazaron
          // otros de la página de abiertos). Antes era una consulta por PR, y sin token la cuota es de 60/h
          const { data } = await this.api(`${this.base}/pulls?state=all&sort=updated&direction=desc&per_page=50`, { cacheKey: 'pulls-all' });
          const page = new Map((data || []).map((p) => [p.number, p]));
          for (const n of numbers) {
            let p = page.get(n);
            if (!p) continue;
            // la lista no dice quién fusionó: eso se pide solo para los fusionados, que son pocos
            if (p.merged_at && !p.merged_by) p = (await this.api(`${this.base}/pulls/${n}`)).data || p;
            out.set(n, {
              state: p.state,
              merged: !!p.merged_at,
              by: p.merged_by ? { login: p.merged_by.login, avatar: p.merged_by.avatar_url } : null,
            });
          }
        }
      } catch (err) {
        if (hard(err)) throw err;
      }
      return out;
    }

    /* ---------- eventos del repositorio ---------- */

    /** Tipos que ya detectamos comparando ramas y PRs (más rápido que el feed de eventos). */
    coveredLive(ev) {
      if (ev.type === 'PushEvent' || ev.type === 'PullRequestEvent') return true;
      if ((ev.type === 'CreateEvent' || ev.type === 'DeleteEvent') && ev.payload?.ref_type === 'branch') return true;
      return false;
    }

    /** Los eventos ya procesados del feed (una página trae 50): acotado, que hay sesiones de días. */
    forgetOldEvents() {
      if (this.seenEvents.size > 2000) this.seenEvents = new Set([...this.seenEvents].slice(-1000));
    }

    async syncEvents(acts, initial) {
      const res = await this.api(`${this.base}/events?per_page=50`, { cacheKey: 'events' });
      this.lastPoll.events = Date.now();
      const pi = Number(res.headers?.get('X-Poll-Interval'));
      if (pi) this.eventsInterval = pi;
      if (!res.fresh && !initial) return;
      if (initial) this.data.eventsFrom = U.fullPageFrom(res.data, 50);
      await this.enrichPulls((res.data || []).filter((ev) => !this.seenEvents.has(ev.id) && (initial || !this.coveredLive(ev))));
      for (const ev of res.data || []) {
        if (this.seenEvents.has(ev.id)) continue;
        this.seenNow.push(ev.id);
        const p = ev.payload || {};
        let ref = null;
        if (ev.type === 'PushEvent' && p.ref?.startsWith('refs/heads/')) ref = p.ref.slice(11);
        if ((ev.type === 'CreateEvent' || ev.type === 'DeleteEvent') && p.ref_type === 'branch') ref = p.ref;
        if (ref) this.notePush(ref, Date.parse(ev.created_at) || 0, ev.type === 'DeleteEvent', !initial);
        if (initial) {
          if (ref && !this.refLatest.has(ref)) {
            this.refLatest.set(ref, ev.type); // la API entrega primero lo más reciente
            if (ev.type !== 'DeleteEvent') this.recentRefs.push(ref);
          }
        } else if (this.coveredLive(ev)) continue;
        const a = this.mapEvent(ev);
        if (a) acts.push(a);
      }
    }

    /* Desde octubre de 2025 GitHub recorta los payloads de la API de eventos: un PushEvent ya no trae
       sus commits (ni cuántos son) y el pull_request de los eventos de PR solo trae número, ramas y
       url; además los merges llegan con action "merged". Lo que falta se completa aparte. */

    /** Títulos de los PRs que solo conocemos por eventos: una consulta por ciclo, y solo si hace falta. */
    async enrichPulls(events) {
      const need = new Set();
      for (const ev of events) {
        if (!String(ev.type).startsWith('PullRequest')) continue;
        const pr = ev.payload?.pull_request;
        const n = ev.payload?.number ?? pr?.number;
        if (n && !pr?.title && !this.prInfo.has(n) && !this.data.pulls.has(n)) need.add(n);
      }
      if (!need.size) return;
      const nums = [...need].slice(0, 25);
      try {
        if (this.token) {
          try {
            const query = `query($owner: String!, $name: String!) {
              rateLimit { cost remaining limit resetAt }
              repository(owner: $owner, name: $name) {
                ${nums.map((n, i) => `p${i}: pullRequest(number: ${Number(n)}) { title isDraft }`).join('\n')}
              }
            }`;
            const data = await this.gql(query);
            nums.forEach((n, i) => {
              const p = data?.repository?.['p' + i];
              this.prInfo.set(n, p ? { title: p.title || '', draft: !!p.isDraft } : null);
            });
            return;
          } catch (err) {
            if (hard(err)) throw err; // si no, se intenta por REST
          }
        }
        // sin GraphQL: la página de PRs actualizados hace poco (abiertos o no) cubre casi siempre el feed
        const { data } = await this.api(`${this.base}/pulls?state=all&sort=updated&direction=desc&per_page=50`, { cacheKey: 'pulls-all' });
        for (const p of data || []) this.prInfo.set(p.number, { title: p.title || '', draft: !!p.draft });
        for (const n of nums) if (!this.prInfo.has(n)) this.prInfo.set(n, null); // no volver a buscarlo
      } catch (err) {
        if (hard(err)) throw err;
      }
    }

    /** Cuántos commits trajo cada push del feed y su mensaje: del grafo ya cargado o, con token,
        de la comparación de GitHub (pocas por ciclo). */
    async completePushes(acts) {
      const { commits } = this.data;
      let budget = this.token ? 6 : 0;
      for (const a of acts) {
        if (a.kind !== 'push' || !('pushFrom' in a)) continue;
        const from = a.pushFrom;
        delete a.pushFrom;
        const created = !from || /^0+$/.test(from); // rama nueva: no hay con qué comparar
        let n = null;
        if (!created && commits.has(from) && commits.has(a.sha)) {
          const now = U.ancestors(commits, a.sha).set;
          if (now.has(from)) {
            const before = U.ancestors(commits, from).set;
            n = [...now].filter((sha) => !before.has(sha)).length;
          }
        }
        if (n == null && !created && budget > 0) {
          budget--;
          try {
            const { data } = await this.api(`${this.base}/compare/${from}...${a.sha}?per_page=1`, { allow: [404, 422] });
            n = data?.ahead_by ?? null;
          } catch (err) {
            if (hard(err)) throw err;
          }
        }
        if (n) a.title = M('act.pushCommits', { n, name: a.branch });
        if (!a.detail) a.detail = U.firstLine(commits.get(a.sha)?.message);
      }
    }

    mapEvent(ev) {
      const p = ev.payload || {};
      const repoUrl = this.data.repo.url;
      const actor = ev.actor ? { login: ev.actor.display_login || ev.actor.login, avatar: ev.actor.avatar_url, ...(/\[bot\]$/i.test(ev.actor.login || '') && { bot: true }) } : null; // el nombre visible de un bot viene sin «[bot]»
      const mk = (kind, fields) => ({ id: 'ev:' + ev.id, kind, actor, time: Date.parse(ev.created_at) || Date.now(), ...fields });
      const pr = p.pull_request || {};
      const prNum = p.number ?? pr.number;
      const prUrl = pr.html_url || (prNum ? `${repoUrl}/pull/${prNum}` : repoUrl);
      const prRef = pr.head?.ref && pr.base?.ref ? `${pr.head.ref} → ${pr.base.ref}` : null;
      const prInfo = this.prInfo.get(prNum) || this.data.pulls.get(prNum);
      const prTitle = pr.title || prInfo?.title || '';
      const issue = p.issue || {};

      switch (ev.type) {
        case 'PushEvent': {
          const ref = p.ref || '';
          if (ref.startsWith('refs/tags/')) return mk('tag', { title: M('act.tagPushed', { name: ref.slice(10) }), url: repoUrl });
          const branch = ref.replace('refs/heads/', '');
          const n = p.size ?? p.distinct_size ?? p.commits?.length; // formato anterior a oct-2025
          const last = p.commits?.[p.commits.length - 1];
          return mk('push', {
            title: n ? M('act.pushCommits', { n, name: branch }) : M('act.pushTo', { name: branch }),
            detail: last ? U.firstLine(last.message) : U.firstLine(this.data.commits.get(p.head)?.message),
            branch,
            sha: p.head || null,
            ...(n == null && p.head ? { pushFrom: p.before || null } : {}), // lo completa completePushes
            url:
              p.before && p.head && !/^0+$/.test(p.before)
                ? `${repoUrl}/compare/${p.before.slice(0, 12)}...${p.head.slice(0, 12)}`
                : `${repoUrl}/commits/${encodeURIComponent(branch)}`,
          });
        }
        case 'CreateEvent':
          if (p.ref_type === 'branch')
            return mk('branch-create', { title: M('act.branchCreated', { name: p.ref }), branch: p.ref, url: `${repoUrl}/tree/${encodeURIComponent(p.ref)}` });
          if (p.ref_type === 'tag')
            return mk('tag', { title: M('act.tagCreated', { name: p.ref }), url: `${repoUrl}/releases/tag/${encodeURIComponent(p.ref)}` });
          return mk('other', { title: M('act.repoCreated'), url: repoUrl });
        case 'DeleteEvent':
          if (p.ref_type === 'branch') return mk('branch-delete', { title: M('act.branchDeleted', { name: p.ref }), branch: p.ref });
          return mk('tag', { title: M('act.tagDeleted', { name: p.ref }) });
        case 'PullRequestEvent': {
          // hoy un merge llega como "merged"; antes, como "closed" con merged: true
          const merged = p.action === 'merged' || (p.action === 'closed' && (pr.merged === true || !!pr.merged_at));
          const fields = { detail: prTitle, ref: prRef, url: prUrl, number: prNum, branch: pr.head?.ref || null };
          const num = { num: prNum };
          if (p.action === 'opened') return mk('pr-open', { ...fields, title: M(prInfo?.draft ? 'act.prOpenedDraft' : 'act.prOpened', num) });
          if (p.action === 'reopened') return mk('pr-open', { ...fields, title: M('act.prReopened', num) });
          if (p.action === 'ready_for_review') return mk('pr-open', { ...fields, title: M('act.prReady', num) });
          if (merged)
            return mk('pr-merge', {
              ...fields,
              branch: pr.base?.ref || null, // la rama del PR suele borrarse al fusionar; el merge vive en la base
              author: pr.user?.login ? { login: pr.user.login, name: pr.user.login, avatar: pr.user.avatar_url || null } : null, // quién lo abrió (notas de la versión): el actor es quien lo fusionó
              openedAt: Date.parse(pr.created_at) || null, // para la salud del repo: cuánto tardó en fusionarse
              title: pr.base?.ref ? M('act.prMergedInto', { num: prNum, base: pr.base.ref }) : M('act.prMerged', num),
            });
          if (p.action === 'closed') return mk('pr-close', { ...fields, title: M('act.prClosed', num) });
          if (p.action === 'review_requested') return mk('review', { ...fields, request: true, title: M('act.reviewRequested', num) });
          return null;
        }
        case 'PullRequestReviewEvent': {
          const state = (p.review?.state || '').toLowerCase();
          const fields = { detail: U.firstLine(p.review?.body) || prTitle, url: p.review?.html_url || prUrl, number: prNum };
          if (state === 'approved') return mk('review-ok', { ...fields, title: M('act.prApproved', { num: prNum }) });
          if (state === 'changes_requested') return mk('review-changes', { ...fields, title: M('act.prChanges', { num: prNum }) });
          return mk('review', { ...fields, title: M('act.prReview', { num: prNum }) });
        }
        case 'PullRequestReviewCommentEvent':
          return mk('comment', {
            title: M('act.prCodeComment', { num: prNum }),
            detail: U.truncate(U.firstLine(p.comment?.body), 160),
            url: p.comment?.html_url || prUrl,
            ...(prNum != null ? { number: prNum, pr: true } : {}), // para las interacciones (js/agents.js)
          });
        case 'IssuesEvent': {
          const n = issue.number;
          const fields = { detail: issue.title || '', url: issue.html_url || `${repoUrl}/issues/${n}`, number: n };
          if (p.action === 'opened') return mk('issue-open', { ...fields, title: M('act.issueOpened', { num: n }) });
          if (p.action === 'reopened') return mk('issue-open', { ...fields, title: M('act.issueReopened', { num: n }) });
          if (p.action === 'closed') return mk('issue-close', { ...fields, title: M('act.issueClosed', { num: n }) });
          return null;
        }
        case 'IssueCommentEvent':
          return mk('comment', {
            title: M(issue.pull_request ? 'act.commentPr' : 'act.commentIssue', { num: issue.number }),
            detail: U.truncate(U.firstLine(p.comment?.body), 160),
            url: p.comment?.html_url || issue.html_url || repoUrl,
            ...(issue.pull_request && issue.number != null ? { number: issue.number, pr: true } : {}), // para las interacciones (js/agents.js)
          });
        case 'CommitCommentEvent':
          return mk('comment', {
            title: M('act.commentCommit', { sha: U.shortSha(p.comment?.commit_id) }),
            detail: U.truncate(U.firstLine(p.comment?.body), 160),
            sha: p.comment?.commit_id || null,
            url: p.comment?.html_url || repoUrl,
          });
        case 'ReleaseEvent':
          if (p.action && !['published', 'released', 'created'].includes(p.action)) return null;
          return mk('release', {
            title: p.release?.tag_name || p.release?.name ? M('act.release', { tag: p.release.tag_name || p.release.name }) : M('act.releaseNoTag'),
            detail: p.release?.name || '',
            url: p.release?.html_url || `${repoUrl}/releases`,
          });
        case 'WatchEvent':
          return mk('star', { title: M('act.star'), detail: actor ? M('act.starDetail', { login: actor.login }) : '', url: repoUrl });
        case 'ForkEvent':
          return mk('fork', { title: M('act.fork'), detail: p.forkee?.full_name || '', url: p.forkee?.html_url || repoUrl });
        case 'MemberEvent':
          return mk('other', { title: p.member?.login ? M('act.member', { login: p.member.login }) : M('act.memberNoName'), url: repoUrl });
        case 'PublicEvent':
          return mk('other', { title: M('act.public'), url: repoUrl });
        case 'GollumEvent':
          return mk('other', {
            title: M('act.wiki'),
            detail: (p.pages || []).map((pg) => pg.title).join(', '),
            url: `${repoUrl}/wiki`,
          });
        case 'DiscussionEvent':
          return mk('comment', { title: M('act.discussionNew'), detail: p.discussion?.title || '', url: p.discussion?.html_url || repoUrl });
        case 'DiscussionCommentEvent':
          return mk('comment', {
            title: M('act.discussionComment'),
            detail: U.truncate(U.firstLine(p.comment?.body), 160),
            url: p.comment?.html_url || repoUrl,
          });
        default:
          return mk('other', { title: String(ev.type || 'Evento').replace(/Event$/, ''), url: repoUrl });
      }
    }
  }

  /**
   * Los repos de una organización o de un usuario (lo que sigue `org:nombre` o `@usuario`): los de
   * push más reciente primero, sin forks ni archivados. Una consulta para una organización (con
   * token, también sus privados que el token ve); dos para un usuario, que primero se prueba como
   * organización. → [{ owner, name, pushedAt, private }], hasta 100. Con `prefix` (una tarea de GitHub
   * Classroom, `org:curso/tarea-1-*`), solo los de esa lista cuyo nombre empieza así: la misma consulta.
   * Si la respuesta dice que hay más, la lista lleva `next` (la ruta de la página siguiente, armada aquí y no con la
   * URL de la respuesta): pasarla como `next` trae esa página con una sola consulta.
   */
  GitHubSource.ownerRepos = async (owner, { token = '', apiUrl = '', prefix = '', next = '' } = {}) => {
    const src = new GitHubSource({ owner, name: '', token, apiUrl });
    const q = 'sort=pushed&direction=desc&per_page=100';
    const who = encodeURIComponent(owner);
    let path = next || `/orgs/${who}/repos?${q}&type=all`;
    let res = await src.api(path, { allow: [404] });
    // el usuario del token: /users/{u}/repos da solo sus repos públicos, aunque haya token; /user/repos, también los privados
    if (res.status === 404 && !next) {
      const me = token ? await viewerLogin(token, apiUrl).catch(() => '') : '';
      if (me && me.toLowerCase() === String(owner).toLowerCase()) res = await src.api((path = `/user/repos?${q}&affiliation=owner`));
      else res = await src.api((path = `/users/${who}/repos?${q}&type=owner`), { allow: [404] });
    }
    if (res.status === 404) throw new ApiError(M('err.ownerNotFound', { owner }), { status: 404, kind: 'notfound' });
    const list = (Array.isArray(res.data) ? res.data : [])
      .filter((r) => r && r.name && !r.fork && !r.archived && !r.disabled && U.ownerMatch({ prefix }, r.name))
      .map((r) => ({ owner: r.owner?.login || owner, name: r.name, pushedAt: r.pushed_at || null, private: !!r.private }));
    if (/\brel="next"/.test(res.headers?.get?.('Link') || '')) {
      const page = Number(path.match(/&page=(\d+)$/)?.[1] || 1);
      list.next = path.replace(/&page=\d+$/, '') + `&page=${page + 1}`;
    }
    return list;
  };

  /* Quién es el dueño de cada token (`/user`): una consulta por token y servidor, que se recuerda en memoria (un fallo
     no: se vuelve a preguntar). La usan ownerRepos, para saber si `@nombre` es el usuario del token, y viewerOwners. */
  const viewers = new Map();
  function viewerLogin(token, apiUrl = '') {
    const key = `${apiUrl}\n${token}`;
    if (!viewers.has(key)) {
      const src = new GitHubSource({ owner: '', name: '', token, apiUrl });
      const login = src.api('/user').then((res) => {
        const name = String(res.data?.login || '');
        if (!OWNER_RE.test(name)) throw new ApiError(M('err.auth'), { status: 401, kind: 'auth' });
        return name;
      });
      login.catch(() => viewers.delete(key));
      viewers.set(key, login);
    }
    return viewers.get(key);
  }

  /**
   * «Mis repos»: el usuario del token (`/user`) y las organizaciones a las que pertenece, para seguir cada una con
   * ownerRepos. Las organizaciones salen de `/user/orgs` y de los dueños de los repos a los que el token llega por ser
   * miembro (`/user/repos?affiliation=organization_member`, la primera página, de push más reciente): un token clásico
   * sin `read:org` recibe 403 en la primera, y uno de grano fino puede llegar a repos de una organización que esa
   * lista no nombra. Los repos ajenos en los que solo se colabora no cuentan: no son suyos ni de sus organizaciones.
   * → { login, orgs: [nombre] }: cada organización una vez (sin distinguir mayúsculas), primero las de push más
   * reciente y después las que no tienen repos a la vista. Tres consultas (dos si `/user` ya se preguntó).
   */
  GitHubSource.viewerOwners = async ({ token = '', apiUrl = '' } = {}) => {
    if (!token) throw new ApiError(M('err.auth'), { status: 401, kind: 'auth' });
    const login = await viewerLogin(token, apiUrl);
    const src = new GitHubSource({ owner: '', name: '', token, apiUrl });
    const [repos, orgs] = await Promise.all([
      src.api('/user/repos?affiliation=organization_member&sort=pushed&direction=desc&per_page=100', { allow: [403, 404] }),
      src.api('/user/orgs?per_page=100', { allow: [403, 404] }),
    ]);
    const out = new Map([[login.toLowerCase(), null]]);
    const add = (name) => {
      if (typeof name === 'string' && OWNER_RE.test(name) && !out.has(name.toLowerCase())) out.set(name.toLowerCase(), name);
    };
    for (const r of Array.isArray(repos.data) ? repos.data : []) if (r?.owner?.type !== 'User') add(r?.owner?.login);
    for (const o of Array.isArray(orgs.data) ? orgs.data : []) add(o?.login);
    return { login, orgs: [...out.values()].filter(Boolean) };
  };

  /**
   * Los eventos de una organización (`/orgs/{org}/events`): una consulta para todos sus repos, con
   * ETag (un 304 no gasta cuota con token). `poll()` devuelve las actividades nuevas desde la
   * consulta anterior, las más antiguas primero, cada una con `repoFull` ("org/repo"); en la primera
   * trae el historial reciente. Un usuario (404) o una organización sin eventos visibles da [].
   */
  GitHubSource.orgFeed = (owner, { token = '', apiUrl = '' } = {}) => {
    const src = new GitHubSource({ owner, name: '', token, apiUrl });
    const seen = new Set();
    return {
      src,
      async poll() {
        const res = await src.api(`/orgs/${encodeURIComponent(owner)}/events?per_page=50`, { cacheKey: 'org-events', allow: [404] });
        if (!res.fresh || !Array.isArray(res.data)) return [];
        const out = [];
        for (const ev of res.data.slice().reverse()) {
          if (!ev?.id || seen.has(ev.id) || !ev.repo?.name) continue;
          seen.add(ev.id);
          src.data.repo.url = `${src.ep.web}/${ev.repo.name}`;
          const a = src.mapEvent(ev);
          if (a) out.push({ ...a, repoFull: ev.repo.name });
        }
        if (seen.size > 2000) [...seen].slice(0, 1000).forEach((id) => seen.delete(id));
        return out;
      },
    };
  };

  /* Las otras cuentas de GitHub: hasta MAX_ACCOUNTS tokens más, cada uno atado a un dueño u organización y usado
     solo con sus repos. Se guardan en el mismo lugar que la segunda cuenta de antes ('account2' en el navegador,
     'github2' en el llavero): con una sola, con la misma forma que entonces ({ owner, token }), así que volver a una
     versión anterior no la pierde; con más, la lista. */
  const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9_.-]{0,38})$/;
  GitHubSource.MAX_ACCOUNTS = 5;
  /** Las cuentas que valen de `list`, limpias: con dueño válido y token, cada dueño una vez (gana la primera, sin
      distinguir mayúsculas: con dos tokens para el mismo dueño no se sabría cuál usar) y hasta MAX_ACCOUNTS. */
  const cleanAccounts = (list) => {
    const out = [];
    const seen = new Set();
    for (const a of list) {
      if (!a || typeof a.owner !== 'string' || typeof a.token !== 'string') continue;
      const owner = a.owner.trim().replace(/^@/, '');
      const token = a.token.trim();
      if (!owner || !OWNER_RE.test(owner) || !token || seen.has(owner.toLowerCase())) continue;
      seen.add(owner.toLowerCase());
      out.push({ owner, token });
      if (out.length === GitHubSource.MAX_ACCOUNTS) break;
    }
    return out;
  };
  /** Las cuentas como se guardan: '' sin ninguna, el objeto de la cuenta con una sola y la lista con más. */
  GitHubSource.packAccounts = (list) => {
    const clean = cleanAccounts(Array.isArray(list) ? list : []);
    return clean.length ? JSON.stringify(clean.length === 1 ? clean[0] : clean) : '';
  };
  /** Lo guardado → la lista de cuentas (vacía si no hay o está roto). La segunda cuenta de antes, un objeto, pasa a
      ser la primera de la lista. */
  GitHubSource.unpackAccounts = (stored) => {
    try {
      const v = JSON.parse(String(stored || ''));
      return cleanAccounts(Array.isArray(v) ? v : [v]);
    } catch {
      return [];
    }
  };
  /** El token que corresponde a los repos de `owner`: el de la cuenta de ese dueño, si hay una; para todo lo demás, el
      principal. Nunca el de otra cuenta. */
  GitHubSource.tokenFor = (owner, main, accounts) => {
    const o = String(owner || '').toLowerCase();
    const hit = o && (Array.isArray(accounts) ? accounts : []).find((a) => a?.token && a.owner && a.owner.toLowerCase() === o);
    return hit ? hit.token : main || '';
  };

  GitHubSource.endpoints = endpoints;
  GitHubSource.scorecardOf = scorecardOf;
  GitHubSource.communityOf = communityOf;
  GitHubSource.sigOf = sigOf;
  GitHubSource.queueOf = queueOf;
  GitHubSource.restSig = restSig;
  GitHubSource.ApiError = ApiError;
  GitHubSource.editError = editError; // para las fuentes que heredan de esta (GitLab, Codeberg)
  GitHubSource.editKey = editKey;
  GB.GitHubSource = GitHubSource;
})(window.GB);
