/* Lo que contesta la API de GitHub a cada consulta secundaria (hitos, releases, tráfico, avisos, incidencias, lenguajes…), pasado a
   lo que muestra la salud del repo: funciones sin red ni estado. Las usa js/sources/github.js, que hace las consultas, y las
   comparten Codeberg y Forgejo, que contestan con la misma forma. Un campo raro o que falta no rompe nada: se cuenta como nada. */
(function (GB) {
  'use strict';
  const { U } = GB;
  const CLOSES_TITLE = 120;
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
  /** Los issues que fijó el equipo (ítem 374): GitHub solo los da por GraphQL y admite tres. */
  const PINNED_QUERY = `query($owner: String!, $name: String!) {
    repository(owner: $owner, name: $name) { pinnedIssues(first: 3) { nodes { issue { number title createdAt } } } }
  }`;
  /** La respuesta de esa consulta, en el orden en que los puso el equipo, o null si no se entiende; de cada uno solo su número, su título y cuándo
      se abrió. */
  const pinnedOf = (repo) => {
    const nodes = repo?.pinnedIssues?.nodes;
    if (!Array.isArray(nodes)) return null;
    const list = nodes.map((n) => n?.issue).filter((i) => Number.isInteger(i?.number) && i.number > 0).map((i) => ({ number: i.number, title: oneLine(i.title, 120), created: Date.parse(i.createdAt) || null }));
    return { state: 'ok', path: 'issues', list: list.filter((i) => i.title) };
  };
  /** Cómo apoyar el proyecto (ítem 373): los enlaces de un `FUNDING.yml`, `[{ name, url }]`. Es YAML de una sola forma (una plataforma por línea,
      con un valor, una lista entre corchetes o una de guiones), así que se lee sin una librería. De cada plataforma conocida se arma la dirección
      con el nombre que trae; una propia (`custom`) solo entra si es `https` o un dominio a secas, como admite GitHub. */
  const FUNDING = {
    github: (x) => `https://github.com/sponsors/${x}`, patreon: (x) => `https://www.patreon.com/${x}`, open_collective: (x) => `https://opencollective.com/${x}`,
    ko_fi: (x) => `https://ko-fi.com/${x}`, liberapay: (x) => `https://liberapay.com/${x}`, buy_me_a_coffee: (x) => `https://buymeacoffee.com/${x}`,
    polar: (x) => `https://polar.sh/${x}`, issuehunt: (x) => `https://issuehunt.io/r/${x}`, thanks_dev: (x) => `https://thanks.dev/${x}`, tidelift: (x) => `https://tidelift.com/funding/github/${x}`,
    community_bridge: (x) => `https://crowdfunding.lfx.linuxfoundation.org/projects/${x}`, lfx_crowdfunding: (x) => `https://crowdfunding.lfx.linuxfoundation.org/projects/${x}`,
  };
  const FUNDING_SHOWN = 12;
  const fundingOf = (text) => {
    const out = new Map();
    let key = '';
    const add = (raw) => {
      const x = raw.trim().replace(/^(["'])(.*)\1$/, '$2').trim();
      if (!x || x === '~' || x === 'null') return;
      let url = '';
      if (key === 'custom') url = /^https:\/\//i.test(x) ? x : /^[\w-]+(?:\.[\w-]+)+(?:[/?#]|$)/.test(x) ? `https://${x}` : '';
      else if (Object.hasOwn(FUNDING, key) && /^[\w.@-]+(?:\/[\w.@-]+){0,3}$/.test(x) && !x.split('/').some((s) => /^\.+$/.test(s))) url = FUNDING[key](x.replace(/^@/, ''));
      url = U.safeUrl(url);
      if (url) out.set(url, { name: url.replace(/^https:\/\/(?:www\.)?/, '').replace(/\/$/, '').slice(0, 80), url });
    };
    // sin comentarios, y una lista entre corchetes en varias líneas, en una
    const plain = String(text).slice(0, 20000).split(/\r?\n/).map((l) => l.replace(/(^|\s)#.*$/, '')).join('\n').replace(/\[[^[\]]*\]/g, (m) => m.replace(/\n/g, ' '));
    for (const clean of plain.split('\n')) {
      const item = /^\s*-\s+(.*)$/.exec(clean);
      if (item) {
        add(item[1]);
        continue;
      }
      const pair = /^(\w+)\s*:\s*(.*)$/.exec(clean);
      if (!pair) continue;
      key = pair[1].toLowerCase();
      const list = /^\[(.*)\]\s*$/.exec(pair[2]);
      for (const x of list ? list[1].split(',') : [pair[2]]) add(x);
    }
    return [...out.values()].slice(0, FUNDING_SHOWN);
  };
  /** Los temas del repo (ítem 372), cada uno con la página del servicio que lista los repos que lo comparten: `[{ name, url }]`. `page` recibe
      el tema ya codificado. */
  const TOPICS_SHOWN = 20; // los que admite GitHub
  const topicsOf = (list, page) =>
    [...new Set((Array.isArray(list) ? list : []).filter((x) => typeof x === 'string').map((x) => oneLine(x, 60)).filter(Boolean))].slice(0, TOPICS_SHOWN).map((name) => ({ name, url: page(encodeURIComponent(name)) }));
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
  /** Los workflows de Actions que están apagados (ítem 377), o null si no se entiende; de cada uno su nombre, su archivo (vacío en los que
      pone GitHub, que no tienen uno en el repo) y por qué: 'idle' (GitHub apaga los programados de un repo público tras 60 días sin
      actividad), 'manual', 'fork' o '' si es un motivo que no se conoce. */
  const WORKFLOWS_PAGE = 100;
  const OFF_WHY = { disabled_inactivity: 'idle', disabled_manually: 'manual', disabled_fork: 'fork' };
  const offWorkflowsOf = (body) => {
    if (!Array.isArray(body?.workflows)) return null;
    const list = body.workflows
      .filter((w) => typeof w?.state === 'string' && w.state.startsWith('disabled'))
      .map((w) => {
        const file = /^\.github\/workflows\/([^/]+)$/.exec(w.path)?.[1] || '';
        return { name: shortTitle(w.name) || file, file, why: (Object.hasOwn(OFF_WHY, w.state) && OFF_WHY[w.state]) || '' };
      })
      .filter((w) => w.name)
      .sort((a, b) => (b.why === 'idle') - (a.why === 'idle') || (a.name < b.name ? -1 : 1));
    return { state: 'ok', list };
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
  /** Las descargas de los últimos releases (ítem 281), el más nuevo primero: `{ state: 'ok', list: [{ tag, time, downloads, files, fixed }] }`,
      solo los publicados que traen archivos, o null si la respuesta no es una lista. GitHub no cuenta las descargas del código fuente.
      `fixed` (ítem 335): si el release es inmutable; sin el dato (Codeberg, un GitHub Enterprise anterior) no viene. */
  const HEALTH_RESERVE = 30; // sin token hay 60 por hora: con menos que esto, la salud pregunta antes de gastar
  const DOWNLOADS_PAGE = 10; // cada release trae todos sus archivos: una página de 100 puede pesar varios MB
  const downloadsOf = (body) => {
    if (!Array.isArray(body)) return null;
    const count = (a) => (Number.isFinite(a?.download_count) && a.download_count > 0 ? a.download_count : 0);
    const list = body
      .filter((r) => r && !r.draft && typeof r.tag_name === 'string' && r.tag_name && Array.isArray(r.assets) && r.assets.length)
      .slice(0, DOWNLOADS_PAGE)
      .map((r) => ({ tag: r.tag_name, time: Date.parse(r.published_at) || null, downloads: r.assets.reduce((sum, a) => sum + count(a), 0), files: r.assets.length, ...(typeof r.immutable === 'boolean' && { fixed: r.immutable }) }))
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

  GB.githubParse = {
    recentForks, codeWeeks, yearWeeks, historyPeople, SCORECARD, scorecardOf, ALERTS_PAGE, dependabotOf,
    codeScanningOf, secretsOf, MILESTONES_PAGE, milestonesOf, topicsOf, fundingOf, CI_RUNS_PAGE, ciTimesOf, communityOf, languagesOf,
    STARTERS_PAGE, startersOf, WANTED_PAGE, wantedOf, WAITING_PAGE, waitingOf, WORKFLOWS_PAGE, offWorkflowsOf, REPLY_PAGE, firstReplies, PARENTS_PAGE,
    parentsOf, subsOf, closesOf, HEALTH_RESERVE, DOWNLOADS_PAGE, downloadsOf, trafficOf, referrersOf,
    DISCUSSIONS_QUERY, discussionsOf, PINNED_QUERY, pinnedOf, ADVISORIES_PAGE, advisoriesOf, reviewsOf,
  };
})((window.GB = window.GB || {}));
