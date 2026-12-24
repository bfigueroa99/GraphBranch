/* GraphBranch — salud del repo: lo que ya está cargado, leído como señales de equipo.
   Ramas sin actividad hace más de 30 días y sin PR, pull requests abiertos por edad y por estado (borrador, con conflictos, checks en rojo, aprobado, esperando revisión) y los que llevan más de 7 días sin ninguna revisión, cuánto tardaron
   en fusionarse los últimos, el ritmo de merges y releases y, los PRs fusionados y abiertos, los issues cerrados y las ramas nuevas y los commits, sus autores distintos y los autores nuevos por semana y, en el idioma de DORA, la frecuencia de
   despliegues (cada release cuenta como uno, también por semana) y el tiempo de entrega (de abierto a fusionado), el estado del último despliegue de cada entorno y las estrellas nuevas de la semana frente a las de la anterior y, con lo que trajo la fuente al abrir el panel, las líneas añadidas y borradas por semana y el puntaje de OpenSSF Scorecard con sus comprobaciones más bajas y las alertas de Dependabot abiertas por gravedad y los hitos abiertos con su avance y las discusiones sin respuesta, y los commits de la rama por defecto de las últimas 4 semanas sin firma verificada (de las fuentes que dan la firma). No hace ninguna consulta: parte del
   estado del grafo y de la actividad que ya llegó, y cuenta lo que pasa en el repo, no a personas. */
(function (GB) {
  'use strict';

  const DAY = 864e5;
  const STALE_DAYS = 30;
  const UNREVIEWED_DAYS = 7; // un PR abierto que pasa de esto sin ninguna revisión cuenta como «sin revisión»
  const RECENT_MERGES = 20; // cuántos PRs fusionados entran en el tiempo de abierto a fusionado
  const RECENT_RELEASES = 10; // cuántos releases entran en el tiempo entre despliegues
  const CYCLE_DAYS = 28; // los PRs fusionados de las últimas 4 semanas entran en el tiempo de ciclo por etapas
  const SIGN_DAYS = 28; // los commits de la rama por defecto de las últimas 4 semanas entran en la cuenta de firmas
  const WEEKS = 8; // semanas que entran en la frecuencia de despliegue y en las tendencias de merges, de PRs abiertos, de issues cerrados, de ramas nuevas, de commits, de autores, de autores nuevos, de forks nuevos y de líneas añadidas y borradas
  const SIZE_SMALL = 200; // líneas sumadas y quitadas: menos es un PR chico
  const SIZE_LARGE = 500; // y desde aquí, uno grande (los tramos de Swarmia)
  const ROWS = 8; // filas que muestra cada lista

  const at = (x) => (typeof x === 'number' ? x : Date.parse(x) || 0);
  const median = (xs) => {
    const s = [...xs].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };

  const SCORECARD_LOWEST = 3; // comprobaciones de OpenSSF Scorecard que muestra la salud: las más bajas

  /** El puntaje de OpenSSF Scorecard que trajo la fuente al abrir el panel (`data.scorecard`, ítem 218) listo para
      mostrar: null sin consulta (otra fuente, un repo privado o de GitHub Enterprise: la sección no sale); `{ state }`
      sin análisis (`none`), de un proyecto de un subgrupo de GitLab, que la API de Scorecard no da (`subgroup`, ítem
      225), o con un fallo (`error`, también un estado que no se conoce); y con análisis, el puntaje, la
      fecha y las SCORECARD_LOWEST comprobaciones más bajas, de la más baja a la más alta y a igual puntaje por nombre.
      Las de -1 (Scorecard no pudo concluir) no son bajas: no entran, ni en la cuenta de comprobaciones. */
  function scorecardView(sc) {
    if (!sc) return null;
    if (sc.state === 'none' || sc.state === 'subgroup') return { state: sc.state };
    if (sc.state !== 'ok') return { state: 'error' };
    const rated = (sc.checks || []).filter((c) => c && Number.isInteger(c.score) && c.score >= 0 && c.score <= 10);
    const lowest = [...rated].sort((a, b) => a.score - b.score || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)).slice(0, SCORECARD_LOWEST);
    return { state: 'ok', score: sc.score, date: sc.date || null, lowest: lowest.map((c) => ({ name: c.name, score: c.score, reason: c.reason || '' })), checks: rated.length };
  }

  const count = (x) => (Number.isFinite(x) && x > 0 ? Math.floor(x) : 0); // una cifra rara cuenta 0

  /** Las alertas de Dependabot abiertas que trajo la fuente al abrir el panel (`data.dependabot`, ítem 232) listas para
      mostrar: null sin consulta (otra fuente, un repo local: la sección no sale); `{ state }` sin token (`notoken`), sin
      permiso para leerlas (`denied`) o con un fallo (`error`, también un estado que no se conoce); y con la respuesta, la
      cuenta de cada gravedad (una cifra rara cuenta 0), su total, si había más de una página (`more`) y el enlace a la
      pestaña de seguridad del repo (null sin repo de verdad, como en la demo). */
  function dependabotView(d, repoUrl) {
    if (!d) return null;
    if (d.state === 'notoken' || d.state === 'denied') return { state: d.state };
    if (d.state !== 'ok') return { state: 'error' };
    const n = { critical: count(d.critical), high: count(d.high), medium: count(d.medium), low: count(d.low) };
    return { state: 'ok', total: n.critical + n.high + n.medium + n.low, ...n, more: !!d.more, url: repoUrl ? `${repoUrl}/security/dependabot` : null };
  }

  /** Las del análisis del código (`data.codeScanning`, ítem 296): como las de Dependabot, más las que no llevan gravedad de
      seguridad (`other`, dentro del total) y las herramientas que las encontraron. Sin token la sección no sale: el aviso
      de Dependabot ya dice que hace falta uno. */
  function codeScanningView(d, repoUrl) {
    if (d?.state === 'none') return { state: 'none' }; // el repo no tiene el análisis
    const v = d?.state === 'notoken' ? null : dependabotView(d, null);
    if (v?.state !== 'ok') return v;
    const other = count(d.other);
    return { ...v, total: v.total + other, other, tools: Array.isArray(d.tools) ? d.tools : [], url: repoUrl ? `${repoUrl}/security/code-scanning` : null };
  }

  /** Las de secretos expuestos (`data.secrets`, ítem 297): cuántas hay, cuántas siguen funcionando y de qué clase. Sin token la
      sección no sale, como la del análisis del código. */
  function secretsView(d, repoUrl) {
    if (!d || d.state === 'notoken') return null;
    if (d.state === 'denied' || d.state === 'none') return { state: d.state };
    if (d.state !== 'ok') return { state: 'error' };
    return { state: 'ok', total: count(d.total), active: count(d.active), types: Array.isArray(d.types) ? d.types : [], more: !!d.more, url: repoUrl ? `${repoUrl}/security/secret-scanning` : null };
  }

  /** La parte cerrada, en porcentaje: 100 solo cuando no falta ninguno. */
  const donePct = (closed, total) => (closed >= total ? 100 : Math.min(99, Math.round((100 * closed) / total)));

  /** Los hitos abiertos que trajo la fuente al abrir el panel (`data.milestones`, ítem 236) listos para mostrar: null sin
      consulta (otra fuente, un repo local), sin hitos o con un repo que no los tiene (la sección no sale); `{ state:
      'error' }` con un fallo (también un estado que no se conoce); y con la respuesta, cada hito con su avance (cerrados
      sobre el total: null sin ningún issue), su fecha, si venció (la fecha ya pasó) y el enlace a su página (null sin
      repo de verdad, como en la demo), y cuántos abiertos hay que no se muestran (`hidden`; `more`: más de una página). */
  function milestonesView(d, repoUrl, now) {
    if (!d || d.state === 'none') return null;
    if (d.state !== 'ok') return { state: 'error' };
    const rows = (Array.isArray(d.list) ? d.list : [])
      .filter((m) => m && Number.isInteger(m.number) && m.number > 0 && typeof m.title === 'string' && m.title)
      .map((m) => {
        const open = count(m.open), closed = count(m.closed), total = open + closed;
        const due = Number.isFinite(m.due) && m.due > 0 ? m.due : null;
        return { number: m.number, title: m.title, open, closed, total, pct: total ? donePct(closed, total) : null, due, overdue: !!due && due < now, url: repoUrl ? `${repoUrl}/${m.path || `milestone/${m.number}`}` : null };
      });
    if (!rows.length) return null;
    return { state: 'ok', rows, hidden: Math.max(0, count(d.total) - rows.length), more: !!d.more };
  }

  /** Cuánto tarda el CI de la rama por defecto (`data.ciTimes`, ítem 259): null sin consulta o sin corridas; `{ state: 'error' }`
      con un fallo; y si no, hasta 5 workflows, el más lento primero, con la mediana de la mitad más nueva de sus corridas (hasta
      10) y la de las anteriores (`before`: null con menos de 3 a cada lado, que no alcanzan para comparar). */
  function ciTimesView(d) {
    if (!d || d.state === 'none') return null;
    if (d.state !== 'ok') return { state: 'error', branch: d.branch };
    const rows = (Array.isArray(d.list) ? d.list : [])
      .map((w) => {
        const runs = (Array.isArray(w?.runs) ? w.runs : []).filter((ms) => Number.isFinite(ms) && ms >= 0);
        const half = runs.length < 6 ? runs.length : Math.min(10, Math.ceil(runs.length / 2));
        const older = runs.slice(half, half + 10);
        return { name: w?.name, median: runs.length ? median(runs.slice(0, half)) : null, before: older.length >= 3 ? median(older) : null, n: half };
      })
      .filter((r) => r.name && r.median != null)
      .sort((a, b) => b.median - a.median);
    return rows.length ? { state: 'ok', branch: d.branch, rows: rows.slice(0, 5), hidden: Math.max(0, rows.length - 5) } : null;
  }

  /** Cuánto falla el CI de la rama por defecto (ítem 277, también de `data.ciTimes`): null sin consulta, con un fallo (lo dice
      `ciTimesView`) o sin corridas; y si no, cuántas corridas se miraron (`runs`) y hasta 5 workflows que fallaron o pasaron
      recién al repetirse, el que más falla primero. Sin ninguno, `rows` va vacía: nada falló. */
  function ciFailsView(d) {
    if (d?.state !== 'ok' || !Array.isArray(d.list)) return null;
    const list = d.list.filter((w) => w?.name && w.total > 0).map((w) => ({ name: w.name, failed: w.failed, total: w.total, rate: w.failed / w.total, retried: w.retried }));
    const runs = list.reduce((sum, w) => sum + w.total, 0);
    if (!runs) return null;
    const rows = list.filter((w) => w.failed || w.retried).sort((a, b) => b.rate - a.rate || b.failed - a.failed || b.retried / b.total - a.retried / a.total);
    return { branch: d.branch, runs, rows: rows.slice(0, 5), hidden: Math.max(0, rows.length - 5) };
  }

  /** Los lenguajes del repo (`data.languages`, ítem 271): null sin consulta o sin ninguno; `{ state: 'error' }` con un fallo; y
      si no, los LANGUAGES_SHOWN que más pesan con su parte del total (0 a 1), y cuántos y cuánto suman los demás. Un solo
      lenguaje de más va con su nombre: «Otros (1)» ocuparía lo mismo y diría menos. Con `whole` (GitLab), el total es ese y no
      la suma: lo que falta son los lenguajes que la API no nombra (`missing`, sin saber cuántos; por debajo de 0,1 % es redondeo). */
  const LANGUAGES_SHOWN = 6;
  function languagesView(d) {
    if (!d || d.state === 'none') return null;
    if (d.state !== 'ok') return { state: 'error' };
    if (!d.list.length) return null; // sin código
    const sum = d.list.reduce((n, l) => n + l.bytes, 0);
    const total = Math.max(sum, d.whole || 0);
    const missing = (total - sum) / total;
    const shown = d.list.length === LANGUAGES_SHOWN + 1 ? d.list.length : LANGUAGES_SHOWN;
    const rows = d.list.slice(0, shown).map((l) => ({ name: l.name, share: l.bytes / total }));
    const rest = d.list.slice(shown);
    return { state: 'ok', rows, others: rest.length, othersShare: rest.reduce((n, l) => n + l.bytes, 0) / total, ...(missing >= 0.001 && { missing }) };
  }

  /** Los issues para empezar a contribuir (`data.starters`, ítem 272): null sin consulta o sin ninguno; `{ state: 'error' }` con un
      fallo; y si no, los STARTERS_SHOWN más nuevos, cuántos son (`more`: hay más de esos) y la página que los lista. Los enlaces se
      arman con la dirección del repo; en la demo no hay. */
  const STARTERS_SHOWN = 8;
  function startersView(d, repoUrl, host = 'github') {
    if (!d || d.state === 'none') return null;
    if (d.state !== 'ok') return { state: 'error' };
    if (!d.list.length && !(d.more && repoUrl)) return null; // ninguno; con una página llena de PRs puede haberlos más atrás: queda el enlace
    const rows = d.list.slice(0, STARTERS_SHOWN).map((i) => ({ ...i, url: repoUrl ? `${repoUrl}/issues/${i.number}` : null }));
    const forge = host === 'codeberg' || host === 'forgejo'; // ahí la página filtra por el id de la etiqueta
    const query = forge ? (d.label ? `state=open&labels=${d.label}` : '') : `q=${encodeURIComponent('is:issue is:open label:"good first issue"')}`;
    return { state: 'ok', rows, total: d.list.length, more: d.more, url: repoUrl && query ? `${repoUrl}/issues?${query}` : null };
  }

  /** Los issues abiertos con más 👍 (`data.wanted`, ítem 315), como los de arriba; null si ninguno tiene. */
  function wantedView(d, repoUrl) {
    if (!d || d.state === 'none') return null;
    if (d.state !== 'ok') return { state: 'error' };
    if (!d.list.length) return null;
    return { state: 'ok', rows: d.list.map((i) => ({ ...i, url: repoUrl ? `${repoUrl}/${d.path}/${i.number}` : null })) };
  }

  /** Cuánto ocupan las cachés de Actions (`data.cache`, ítem 328): `pct` del tope (0 a 100, o null si no se sabe), `full` desde
      CACHE_FULL y el enlace a su página; `{ state: 'error' }` con un fallo; null sin consulta o sin cachés. */
  const CACHE_FULL = 90;
  function cacheView(d, repoUrl) {
    if (!d || d.state === 'none') return null;
    if (d.state !== 'ok') return { state: 'error' };
    if (!d.count) return null;
    const pct = d.limit ? Math.min(100, Math.floor((d.bytes / d.limit) * 100)) : null;
    return { state: 'ok', bytes: d.bytes, count: d.count, limit: d.limit, pct, full: pct !== null && pct >= CACHE_FULL, url: repoUrl ? `${repoUrl}/actions/caches` : null };
  }

  /** La última publicación de GitHub Pages (`data.pages`, ítem 329): `result` es 'ok', 'failed' (con su `error`) o 'running'; un estado que
      no se conoce va como 'running', porque GitHub solo documenta con nombre los que terminan. `{ state: 'error' }` con un fallo; null sin
      consulta o sin sitio. */
  function pagesView(d, now) {
    if (!d || d.state === 'none') return null;
    if (d.state !== 'ok') return { state: 'error' };
    const result = d.status === 'built' ? 'ok' : d.status === 'errored' ? 'failed' : 'running';
    return { state: 'ok', result, error: result === 'failed' ? d.error : '', sha: d.sha, age: d.at ? Math.max(0, now - d.at) : null, site: d.site };
  }

  /** Las corridas que esperan un permiso para desplegar (`data.waiting`, ítem 321): hasta WAITING_SHOWN, la que empezó antes primero, con su
      enlace; `{ state: 'error' }` con un fallo; null sin consulta o si no espera ninguna. */
  const WAITING_SHOWN = 5;
  function waitingView(d, repoUrl) {
    if (!d || d.state === 'none') return null;
    if (d.state !== 'ok') return { state: 'error' };
    if (!d.list.length) return null;
    return { state: 'ok', total: d.total, rows: d.list.slice(0, WAITING_SHOWN).map((r) => ({ ...r, url: repoUrl ? `${repoUrl}/actions/runs/${r.id}` : null })), url: d.total > WAITING_SHOWN && repoUrl ? `${repoUrl}/actions` : null };
  }

  /** Los workflows apagados (`data.offWorkflows`, ítem 377): hasta OFF_SHOWN, los que apagó GitHub primero, cada uno con el enlace a su
      página, donde se vuelve a prender; `{ state: 'error' }` con un fallo; null sin consulta o si no hay ninguno. */
  const OFF_SHOWN = 8;
  function offWorkflowsView(d, repoUrl) {
    if (!d || d.state === 'none') return null;
    if (d.state !== 'ok') return { state: 'error' };
    if (!d.list.length) return null;
    const page = repoUrl ? `${repoUrl}/actions` : null;
    return { state: 'ok', total: d.list.length, rows: d.list.slice(0, OFF_SHOWN).map((w) => ({ ...w, url: page && w.file ? `${page}/workflows/${encodeURIComponent(w.file)}` : page })), url: d.list.length > OFF_SHOWN ? page : null };
  }

  /** Cuánto espera quien abre un issue (`data.replies`, ítem 322): `{ from, total, open, median }`, con `open` los que nadie contestó. La
      mediana es de todos: en cuánto tuvo respuesta la mitad, o null si más de la mitad sigue sin ella (la de los contestados saldría corta); `{ state: 'error' }` con un fallo; null sin consulta o sin issues. */
  function repliesView(d) {
    if (!d || d.state === 'none') return null;
    if (d.state !== 'ok') return { state: 'error' };
    const waits = d.rows.map((r) => r.wait ?? Infinity).sort((a, b) => a - b);
    const half = waits[Math.ceil(waits.length / 2) - 1];
    return d.rows.length ? { state: 'ok', from: d.from, total: d.rows.length, open: waits.filter((w) => w === Infinity).length, median: half < Infinity ? half : null } : null;
  }

  /** Un fork frente a su original (`data.origin`, ítem 318): `{ base, ahead, behind, missing }`, con `missing` el enlace a los commits
      que le faltan (null si no le falta ninguno); `{ state: 'error' }` con un fallo; null sin consulta o si no es un fork. */
  function originView({ origin: d, repo }) {
    if (!d || d.state === 'none' || !repo?.parent) return null;
    if (d.state !== 'ok') return { state: 'error' };
    const { owner, name, branch } = repo.parent;
    return {
      state: 'ok',
      base: `${owner}/${name}:${branch}`,
      ahead: d.ahead,
      behind: d.behind,
      missing: d.behind && repo.url ? `${repo.url}/compare/${encodeURIComponent(repo.defaultBranch)}...${encodeURIComponent(`${owner}:${branch}`)}` : null,
    };
  }

  /** El avance de los issues con sub-issues (`data.parents`, ítem 314): null sin consulta o sin ninguno; `{ state: 'error' }` con un
      fallo; y si no, los PARENTS_SHOWN movidos hace menos, cada uno con cuántos lleva cerrados y, si ya se pidieron, sus sub-issues
      (`subs`, como `data['subs:n']`). Los enlaces se arman con la dirección del servicio. */
  const PARENTS_SHOWN = 8;
  function parentsView(data) {
    const d = data.parents;
    if (!d || d.state === 'none') return null;
    if (d.state !== 'ok') return { state: 'error' };
    if (!d.list.length) return null;
    const url = data.repo?.url || '';
    const web = url.split('/').slice(0, -2).join('/'); // sin el dueño y el nombre
    const rows = d.list.slice(0, PARENTS_SHOWN).map((i) => {
      const s = data[`subs:${i.number}`];
      const list = s?.state === 'ok' ? s.list.map((x) => ({ ...x, url: url ? `${x.repo ? `${web}/${x.repo}` : url}/issues/${x.number}` : null })) : null;
      return { ...i, pct: donePct(i.closed, i.total), url: url ? `${url}/issues/${i.number}` : null, subs: s ? { state: s.state, list } : null };
    });
    return { state: 'ok', rows, total: d.list.length, more: d.more, url: url && (d.more || d.list.length > rows.length) ? `${url}/issues` : null };
  }

  /** De qué hablan los issues abiertos (ítem 332): las LABELS_SHOWN etiquetas más usadas en los que trajo la consulta de arriba, cuántos
      llevan cada una, qué parte son y su lista en GitHub; al final, los que no llevan ninguna. `more`: hay más issues que los mirados,
      que son los movidos hace menos. Null sin consulta, con un fallo (ya lo dice la sección de sub-issues) o si nadie usa etiquetas. */
  const LABELS_SHOWN = 6;
  function labelsView({ parents: d, repo }) {
    if (d?.state !== 'ok' || !d.about?.labels.length) return null;
    const { total, bare, kinds, labels } = d.about;
    const find = (q) => (repo?.url ? `${repo.url}/issues?q=${encodeURIComponent(`is:issue is:open ${q}`)}` : null);
    const rows = labels.slice(0, LABELS_SHOWN).map(([name, n]) => ({ name, n, share: n / total, url: /["\\]/.test(name) ? null : find(`label:"${name}"`) }));
    if (bare) rows.push({ name: null, n: bare, share: bare / total, url: find('no:label') });
    return { total, more: d.more, rest: Math.max(0, kinds - LABELS_SHOWN), rows };
  }

  /** Las visitas y los clones de los últimos 14 días y de dónde llegan (ítem 288): null sin consulta o sin permiso para leerlos;
      `{ state: 'error' }` si fallan las visitas; y si no, `views` y `clones` con su suma, los únicos y las cifras por día (del
      más viejo a hoy, en cero los días que GitHub no manda), y los 5 sitios de los que más llegan. Clones o sitios que
      fallan quedan en null y no se muestran. */
  const TRAFFIC_FROM = 5;
  const DAY_MS = 86400000;
  function trafficView({ views, clones, referrers }, now) {
    if (!views || views.state === 'none') return null;
    if (views.state !== 'ok') return { state: 'error' };
    const today = Math.floor(now / DAY_MS) * DAY_MS;
    const first = Math.min(...[views, clones].flatMap((x) => (x?.state === 'ok' ? x.days.map((d) => d.day) : [])), today - 13 * DAY_MS);
    const start = Math.max(first, today - 14 * DAY_MS); // la ventana de GitHub puede empezar un día antes; los dos, con los mismos días
    const side = (x) => {
      if (x?.state !== 'ok') return null;
      const by = new Map(x.days.map((d) => [d.day, d.n]));
      const days = [];
      for (let day = start; day <= today; day += DAY_MS) days.push({ day, n: by.get(day) || 0 });
      return { count: x.count, uniques: x.uniques, days };
    };
    return { state: 'ok', views: side(views), clones: side(clones), from: referrers?.state === 'ok' ? referrers.list.slice(0, TRAFFIC_FROM) : [] };
  }

  /** Las descargas de los últimos releases (`data.downloads`, ítem 281): null sin consulta o sin releases con archivos;
      `{ state: 'error' }` con un fallo; y si no, cada release con las suyas y su enlace (en la demo no hay), y la suma. */
  function downloadsView(d, repoUrl) {
    if (!d || d.state === 'none') return null;
    if (d.state !== 'ok') return { state: 'error' };
    if (!d.list.length) return null;
    // `fixed` (ítem 335): cuáles son inmutables ('some'), que ninguno lo es ('none'), o null si no se sabe de todos
    const fixed = d.list.some((r) => r.fixed) ? 'some' : d.list.every((r) => r.fixed === false) ? 'none' : null;
    return { state: 'ok', fixed, total: d.list.reduce((sum, r) => sum + r.downloads, 0), rows: d.list.map((r) => ({ ...r, url: repoUrl ? `${repoUrl}/releases/tag/${encodeURIComponent(r.tag)}` : null })) };
  }

  /** El perfil de comunidad (`data.community`, ítem 262): null sin consulta o sin perfil (un fork, un repo privado);
      `{ state: 'error' }` con un fallo; y si no, el porcentaje de GitHub, los archivos recomendados que encontró, los que no, y
      la página donde GitHub los explica (null en la demo). */
  function communityView(d, repoUrl) {
    if (!d || d.state === 'none') return null;
    if (d.state !== 'ok') return { state: 'error' };
    const keys = Object.keys(d.has || {});
    return { state: 'ok', pct: d.pct, has: keys.filter((k) => d.has[k]), missing: keys.filter((k) => !d.has[k]), url: repoUrl ? `${repoUrl}/community` : null };
  }

  /** Las discusiones sin respuesta que trajo la fuente al abrir el panel (`data.discussions`, ítem 238) listas para mostrar:
      null sin consulta (otra fuente, un repo local) o con un repo sin discusiones (la sección no sale); `{ state }` sin
      token (`notoken`) o con un fallo (`error`, también un estado que no se conoce); y con la respuesta, cuántas hay sin
      respuesta (`total`; `more`: más de una página), las más viejas con su categoría, cuándo se abrieron y el enlace a su
      página (null sin repo de verdad, como en la demo). */
  function discussionsView(d, repoUrl) {
    if (!d || d.state === 'none') return null;
    if (d.state === 'notoken') return { state: 'notoken' };
    if (d.state !== 'ok') return { state: 'error' };
    const rows = (Array.isArray(d.list) ? d.list : [])
      .filter((x) => x && Number.isInteger(x.number) && x.number > 0 && typeof x.title === 'string' && x.title)
      .map((x) => ({ number: x.number, title: x.title, category: typeof x.category === 'string' ? x.category : '', created: Number.isFinite(x.created) && x.created > 0 ? x.created : null, url: repoUrl ? `${repoUrl}/discussions/${x.number}` : null }));
    const total = Math.max(rows.length, Number.isFinite(d.total) && d.total > 0 ? Math.floor(d.total) : 0);
    if (!total && d.more) return null; // la primera página fue toda de anuncios o ideas y hay otra: no se sabe, y no se dice «ninguna»
    return { state: 'ok', rows, total, more: !!d.more };
  }

  /** Los avisos de seguridad publicados que trajo la fuente al abrir el panel (`data.advisories`, ítem 237) listos para
      mostrar: null sin consulta (otra fuente, un repo local) o con un repo que no los deja ver (la sección no sale);
      `{ state: 'error' }` con un fallo (también un estado que no se conoce); y con la respuesta, cuántos hay de cada
      gravedad (una cifra rara cuenta 0; `unknown`: sin gravedad), su total (0: ninguno publicado, y la salud lo dice), si
      había más de una página y los últimos publicados, cada uno con el enlace a su página (null sin repo de verdad, como
      en la demo, o sin un GHSA que se entienda). */
  function advisoriesView(d, repoUrl) {
    if (!d || d.state === 'none') return null;
    if (d.state !== 'ok') return { state: 'error' };
    const c = d.counts || {};
    const counts = { critical: count(c.critical), high: count(c.high), medium: count(c.medium), low: count(c.low), unknown: count(c.unknown) };
    const rows = (Array.isArray(d.list) ? d.list : [])
      .filter((a) => a && typeof a.ghsa === 'string' && /^GHSA(-[23456789cfghjmpqrvwx]{4}){3}$/.test(a.ghsa) && typeof a.summary === 'string' && a.summary)
      .map((a) => ({
        ghsa: a.ghsa,
        cve: typeof a.cve === 'string' && a.cve ? a.cve : null,
        severity: ['critical', 'high', 'medium', 'low'].includes(a.severity) ? a.severity : null,
        summary: a.summary,
        published: Number.isFinite(a.published) && a.published > 0 ? a.published : null,
        url: repoUrl ? `${repoUrl}/security/advisories/${a.ghsa}` : null,
      }));
    const total = counts.critical + counts.high + counts.medium + counts.low + counts.unknown;
    return { state: 'ok', total, ...counts, rows, page: Math.max(total, count(d.page)), more: !!d.more };
  }

  /** Cuenta los eventos (releases, PRs fusionados, PRs abiertos, issues cerrados, ramas creadas, forks nuevos…) de cada una de las últimas WEEKS semanas (bloques de 7 días hacia atrás desde `now`). */
  function weekly(list, now) {
    const weeks = new Array(WEEKS).fill(0);
    for (const a of list) {
      if (a.time > now) continue;
      const k = Math.floor((now - a.time) / (7 * DAY));
      if (k < WEEKS) weeks[WEEKS - 1 - k]++;
    }
    return weeks;
  }

  /** Los commits cargados de las últimas WEEKS semanas por día de la semana (ítem 207), de lunes a domingo, en la hora local
      del navegador (los commits cargados son un Map por sha: cada uno una vez). Sin fecha válida, del futuro o más viejos,
      no cuentan. */
  function weekdays(commits, now) {
    const days = new Array(7).fill(0);
    for (const c of commits) {
      const t = at(c?.date);
      if (!t || t > now || now - t >= WEEKS * 7 * DAY) continue;
      days[(new Date(t).getDay() + 6) % 7]++; // getDay: 0 es domingo; aquí 0 es lunes
    }
    return days;
  }

  /** Los mismos commits de `weekdays` por día y hora (ítem 258, como la «punch card» que tuvo GitHub): `{ hours, peak }`, con
      `hours[día][hora]` (0 es lunes; de 0 a 23, en la hora local del navegador) y `peak`, la casilla con más commits
      `{ day, hour, n }` (a igual cifra, la primera de la semana). Sin ninguno, null (el panel no lo dibuja). */
  function commitHours(commits, now) {
    const hours = Array.from({ length: 7 }, () => new Array(24).fill(0));
    let peak = null;
    for (const c of commits) {
      const t = at(c?.date);
      if (!t || t > now || now - t >= WEEKS * 7 * DAY) continue;
      const d = new Date(t);
      hours[(d.getDay() + 6) % 7][d.getHours()]++;
    }
    hours.forEach((row, day) => row.forEach((n, hour) => n > (peak?.n || 0) && (peak = { day, hour, n })));
    return peak && { hours, peak };
  }

  /** Los archivos que más commits tocaron en lo cargado de las últimas WEEKS semanas (ítem 253, como el primer paso de
      los «hotspots» de CodeScene, sin medir el código): `[{ path, n }]`, de más a menos y, a igual cifra, por nombre;
      hasta `max`. Solo cuentan los commits que traen sus archivos (`paths`: hoy, los de una carpeta local); sin ninguno,
      null (el panel no dice nada, en vez de «ninguno»). Un merge no cuenta: repetiría lo de sus ramas. */
  function hotspots(commits, now, max = 10) {
    const count = new Map();
    let known = false;
    for (const c of commits) {
      if (!Array.isArray(c?.paths)) continue;
      known = true;
      const t = at(c.date);
      if (!t || t > now || now - t >= WEEKS * 7 * DAY || (c.parents?.length || 0) > 1) continue;
      for (const p of new Set(c.paths)) if (typeof p === 'string' && p) count.set(p, (count.get(p) || 0) + 1);
    }
    if (!known) return null;
    return [...count].map(([path, n]) => ({ path, n })).sort((a, b) => b.n - a.n || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)).slice(0, max);
  }

  const COMMIT_TYPES = ['feat', 'fix', 'perf', 'refactor', 'docs', 'test', 'build', 'ci', 'style', 'chore', 'revert']; // los de Conventional Commits y la convención de Angular

  const BREAKING_FOOTER = /^BREAKING[ -]CHANGE: /m; // el mismo que js/sources/github.js

  /** Los commits cargados de las últimas WEEKS semanas por el tipo de su título (ítem 256, Conventional Commits):
      `{ types: [{ type, n }], other, breaking }`, de más a menos y, a igual cifra, en el orden de COMMIT_TYPES. `other`
      son los demás: los que no siguen la convención y los de un tipo que no está en la lista («deps: …», «WIP: …»);
      `breaking`, los que rompen algo, de cualquier tipo: con `!` antes de los dos puntos o el pie `BREAKING CHANGE:` (en
      mayúsculas, como pide la convención), que en GitHub por GraphQL llega como `c.breaking`, porque ahí el cuerpo del
      mensaje no se guarda. Un merge no cuenta: su título lo escribe git. Sin
      ninguno con tipo, null (el panel no lo nombra). */
  function commitTypes(commits, now) {
    const count = new Map();
    let other = 0;
    let breaking = 0;
    for (const c of commits) {
      const t = at(c?.date);
      if (!t || t > now || now - t >= WEEKS * 7 * DAY || (c.parents?.length || 0) > 1) continue;
      const message = String(c.message || '');
      const m = /^([a-z]+)(?:\([^()\r\n]+\))?(!)?:[ \t]+\S/i.exec(message);
      if (m && (m[2] || c.breaking || BREAKING_FOOTER.test(message))) breaking++;
      const type = m && m[1].toLowerCase();
      if (!COMMIT_TYPES.includes(type)) {
        other++;
        continue;
      }
      count.set(type, (count.get(type) || 0) + 1);
    }
    if (!count.size) return null;
    const types = COMMIT_TYPES.filter((type) => count.has(type)).map((type) => ({ type, n: count.get(type) })).sort((a, b) => b.n - a.n);
    return { types, other, breaking };
  }

  /** Los commits que revierten a otro (ítem 360), de los cargados de las últimas WEEKS semanas y sin los merges: `{ n, total }`, o
      null si no hay ninguno. Se reconocen por lo que escribe `git revert` (y los botones de GitHub y GitLab) en el título o en el
      cuerpo, y por el tipo `revert:` de Conventional Commits. */
  const REVERT = /^(?:revert "|revert(?:\([^()\r\n]+\))?!?:[ \t]+\S)|^This reverts (?:commit|merge request) /im;
  function reverts(commits, now) {
    let n = 0;
    let total = 0;
    for (const c of commits) {
      const t = at(c?.date);
      if (!t || t > now || now - t >= WEEKS * 7 * DAY || (c.parents?.length || 0) > 1) continue;
      total++;
      if (REVERT.test(String(c.message || ''))) n++;
    }
    return n ? { n, total } : null;
  }

  /** La clave de un autor: su usuario o, sin usuario, su nombre (como en la búsqueda por autor), sin distinguir
      mayúsculas; vacía si el commit no trae autor. La misma en los autores distintos y en los nuevos, para que
      nunca salgan más nuevos que distintos en una semana. */
  const authorKey = (c) => String(c?.author?.login || c?.author?.name || '').trim().toLowerCase();

  /** Líneas añadidas y borradas en cada una de las últimas WEEKS semanas, con las semanas de `/stats/code_frequency`
      (`data.codeFreq.weeks`: `[{ time, added, deleted }]`, la que empieza en `time`). Cada semana de GitHub va al bloque de
      7 días donde empieza, como un evento más; una cifra que no es un número no suma. */
  function codeWeekly(code, now) {
    const added = new Array(WEEKS).fill(0);
    const deleted = new Array(WEEKS).fill(0);
    for (const w of code?.weeks || []) {
      if (!(w?.time > 0) || w.time > now) continue;
      const k = Math.floor((now - w.time) / (7 * DAY));
      if (k >= WEEKS) continue;
      if (Number.isFinite(w.added) && w.added > 0) added[WEEKS - 1 - k] += w.added;
      if (Number.isFinite(w.deleted) && w.deleted > 0) deleted[WEEKS - 1 - k] += w.deleted;
    }
    return { added, deleted };
  }

  /** El calendario de commits del último año (ítem 310), con las semanas de `/stats/commit_activity` (días en UTC, desde el
      domingo): el total, cuántas semanas tienen commits, el día con más, los de cada mes, y cada día con su nivel de 1 a 4
      (0: ninguno). Los días que todavía no llegan son null. null sin consulta o sin commits en el año. */
  function yearView(year, now) {
    if (!year) return null;
    const weeks = [];
    const months = [];
    let total = 0;
    let active = 0;
    let best = null;
    for (const w of year.weeks || []) {
      const days = w.days.map((n, i) => {
        const time = w.time + i * DAY;
        if (time > now) return null;
        total += n;
        if (n > (best?.n || 0)) best = { time, n };
        const month = new Date(time).toISOString().slice(0, 7);
        if (months.at(-1)?.month !== month) months.push({ month, time, n: 0 });
        months.at(-1).n += n;
        return { time, n };
      });
      if (days.some((d) => d?.n)) active++;
      weeks.push(days);
    }
    if (!total) return year.state === 'pending' ? { pending: true } : null;
    for (const days of weeks) for (const d of days) if (d) d.level = d.n && 1 + Math.floor(3 * Math.sqrt((d.n - 1) / (Math.max(4, best.n) - 1))); // la raíz: un día de locos no apaga a los demás
    return { pending: false, total, active, best, months, weeks };
  }

  /** Quién sostuvo el proyecto en toda su historia (ítem 313): null sin consulta o sin nadie; `{ pending: true }` mientras GitHub la
      calcula; y si no, las HISTORY_SHOWN personas con más commits, cada una con su total, la semana de su primer y su último
      commit y sus commits en hasta HISTORY_BINS tramos de semanas enteras (partidas, un ritmo parejo saldría con picos), desde el
      primer commit que GitHub da. `h` va de 0 a 100 sobre el tramo más alto de
      todas, para compararlas entre sí. `active`: cuántas hicieron commits en las últimas 13 semanas. */
  const HISTORY_SHOWN = 8;
  const HISTORY_BINS = 40;
  function historyView(history, url, now) {
    if (!history) return null;
    const people = history.weeks || [];
    if (!people.length) return history.state === 'pending' ? { pending: true } : null;
    const WEEK_MS = 7 * DAY;
    const start = Math.min(...people.map((p) => p.weeks[0][0]));
    const lapse = Math.max(1, Math.ceil((now - start) / WEEK_MS));
    const per = Math.ceil(lapse / HISTORY_BINS);
    const bins = Math.ceil(lapse / per);
    const middle = (time) => Math.min(now, time + 3 * DAY); // solo se sabe la semana: su mitad cae en el mes que más le toca
    const rows = people.slice(0, HISTORY_SHOWN).map((p) => {
      const sums = Array(bins).fill(0);
      for (const [time, n] of p.weeks) sums[Math.min(bins - 1, Math.floor(Math.round((time - start) / WEEK_MS) / per))] += n;
      const enc = encodeURIComponent(p.login);
      return { login: p.login, total: p.total, first: middle(p.weeks[0][0]), last: middle(p.weeks.at(-1)[0]), sums, url: url && p.login ? `${url}/commits?author=${enc}` : null };
    });
    const top = Math.max(...rows.flatMap((r) => r.sums));
    for (const r of rows) r.bars = r.sums.map((n) => (n ? Math.max(8, Math.round((100 * n) / top)) : 0)); // con uno solo ya se ve
    // cuántas hacen falta para la mitad de los commits (ítem 359): el factor de ausencia, aquí sobre la historia entera
    const totals = people.map((p) => p.total).sort((a, b) => b - a);
    const all = totals.reduce((sum, n) => sum + n, 0);
    let half = 0;
    for (let sum = 0; sum * 2 < all; half++) sum += totals[half];
    return { pending: false, total: people.length, half, active: people.filter((p) => now - p.weeks.at(-1)[0] < 14 * WEEK_MS).length, rows };
  }

  /** Cuántos autores distintos hicieron commits en cada una de las últimas WEEKS semanas, con los commits
      cargados. Un autor es su usuario o, sin usuario, su nombre (como en la búsqueda por autor); un commit
      sin autor no suma. Cuenta personas distintas, nunca cuánto hizo cada una. */
  function authorsWeekly(commits, now) {
    const weeks = Array.from({ length: WEEKS }, () => new Set());
    for (const c of commits) {
      const time = at(c?.date);
      const key = authorKey(c);
      if (!time || !key || time > now) continue;
      const k = Math.floor((now - time) / (7 * DAY));
      if (k < WEEKS) weeks[WEEKS - 1 - k].add(key);
    }
    return weeks.map((w) => w.size);
  }

  /** Cuántos autores nuevos hubo en cada una de las últimas WEEKS semanas: quienes firmaron ahí su primer commit
      de los cargados. Cada autor cuenta una sola vez, en la semana de su primer commit (con la misma clave que
      `authorsWeekly`); uno cuyo primer commit cargado es de antes de las 8 semanas no suma. Con la historia cortada,
      «primero» es el primero de lo cargado, no el primero del repo. Cuenta personas, nunca cuánto hizo cada una. */
  function newAuthorsWeekly(commits, now) {
    const first = new Map();
    for (const c of commits) {
      const time = at(c?.date);
      const key = authorKey(c);
      if (!time || !key || time > now) continue;
      if (!first.has(key) || time < first.get(key)) first.set(key, time);
    }
    return weekly([...first.values()].map((time) => ({ time })), now);
  }

  /** El factor de ausencia de CHAOSS («Contributor Absence Factor»): cuántas personas, de las que más commits firmaron
      a las que menos, hacen falta para llegar a la mitad de los commits cargados. Con la misma clave que los autores
      por semana; un commit sin autor no cuenta ni para la mitad ni para el total. Devuelve solo cifras del conjunto
      (`n`, cuántos autores y cuántos commits), nunca quién ni cuánto hizo cada uno; `null` sin commits con autor. */
  function absenceFactor(commits) {
    const by = new Map();
    let total = 0;
    for (const c of commits) {
      const key = authorKey(c);
      if (!key) continue;
      by.set(key, (by.get(key) || 0) + 1);
      total++;
    }
    if (!total) return null;
    const counts = [...by.values()].sort((a, b) => b - a);
    let n = 0;
    for (let sum = 0; sum * 2 < total; n++) sum += counts[n];
    return { n, authors: counts.length, commits: total };
  }

  const nameOf = (x) => x?.login || x?.name || '';
  const isBot = (who) => /\[bot\]$/i.test(who) || !!GB.agents?.detectActor?.({ login: who });

  /** Cuántos PRs abiertos tiene cada persona a la vez (ítem 376), con los que ya llegaron: `rows`, primero quien más tiene, con cuántos son
      borradores y la edad del más viejo. Sin bots ni agentes. `counted` son los que entraron, de `total`, o con `more` si faltan y el servicio no dice cuántos. null
      si nadie tiene más de uno: ahí no hay nada que repartir. */
  function wipView(data, now) {
    const people = new Map();
    let counted = 0;
    for (const p of data.pulls.values()) {
      const name = nameOf(p.user);
      if (!name || isBot(name)) continue;
      counted++;
      const r = people.get(name) || people.set(name, { name, n: 0, drafts: 0, age: 0 }).get(name);
      r.n++;
      if (p.draft) r.drafts++;
      if (p.createdAt) r.age = Math.max(r.age, now - p.createdAt);
    }
    const rows = [...people.values()].sort((a, b) => b.n - a.n || b.age - a.age);
    if (!(rows[0]?.n > 1)) return null;
    const total = data.totalPulls > data.pulls.size ? data.totalPulls : null;
    return { counted, total, more: !total && GB.textview?.pullsComplete(data) === false, rows: rows.slice(0, ROWS) };
  }

  /** Quién revisa los PRs (ítem 267): por persona, cuántos PRs revisó en las últimas CYCLE_DAYS (cada PR cuenta una vez,
      por más comentarios que deje) y en cuántos de los abiertos se le pidió revisión y todavía no la dio. Sale de la
      actividad y los PRs ya cargados. No cuentan los bots ni agentes, ni lo que alguien contesta en su propio PR, ni los
      borradores. Con `stays`, la fuente deja en `requested` a quien ya revisó (GitLab) y ahí no espera nada; sin él (GitHub),
      quien ya revisó y sigue en la lista es que se le volvió a pedir. `prs` son los PRs con alguna revisión de otra
      persona; null si no hay nada que decir, o si la fuente no da revisiones. */
  function reviewLoad(data, acts, now, reviews = true, stays = false) {
    if (!reviews) return null;
    const opener = new Map(); // quien abrió cada PR que se fusionó, dicho por su merge
    const authors = new Map(); // de los PRs que ya no están abiertos, quien los abrió, si la actividad lo trae
    for (const a of acts) {
      if (a.number == null) continue;
      if (a.kind === 'pr-open' && a.time && nameOf(a.actor) && !(authors.get(a.number)?.time <= a.time)) authors.set(a.number, { who: nameOf(a.actor), time: a.time }); // la primera: reabrirlo lo puede hacer otro
      if (a.kind === 'pr-merge' && nameOf(a.author)) opener.set(a.number, nameOf(a.author));
    }
    const people = new Map();
    const of = (who) => people.get(who) || people.set(who, { name: who, done: new Set(), waiting: 0 }).get(who);
    const did = new Set(); // `número persona`: las revisiones de cualquier fecha
    const prs = new Set();
    for (const a of acts) {
      const who = nameOf(a.actor);
      if (a.number == null || a.request || !a.time || !who || !(a.kind === 'review' || a.kind === 'review-ok' || a.kind === 'review-changes')) continue;
      did.add(`${a.number} ${who}`);
      const author = nameOf(data.pulls.get(a.number)?.user) || opener.get(a.number) || authors.get(a.number)?.who;
      if (who === author || a.time < now - CYCLE_DAYS * DAY || a.time > now || a.actor.bot || isBot(who)) continue;
      of(who).done.add(a.number);
      prs.add(a.number);
    }
    for (const p of data.pulls.values()) {
      if (p.draft) continue;
      for (const who of new Set(p.requested || [])) {
        if (!who || isBot(who) || (stays && did.has(`${p.number} ${who}`))) continue;
        of(who).waiting++;
      }
    }
    if (!people.size) return null;
    const rows = [...people.values()].map((r) => ({ ...r, done: r.done.size })).sort((a, b) => b.done - a.done || b.waiting - a.waiting || (a.name < b.name ? -1 : 1));
    return { weeks: CYCLE_DAYS / 7, prs: prs.size, people: rows.length, rows: rows.slice(0, ROWS) };
  }

  /** Los commits cargados de la rama por defecto (los que alcanza su punta, por todos sus padres, como `git log main`) de
      los últimos SIGN_DAYS días sin firma verificada (ítem 230), con lo que dijo la fuente de cada uno (`sig`: `{ ok }` o
      `{ ok: false, state }`). Solo cuentan los commits de los que la fuente dio la firma: con GitHub, todos; con otra
      fuente, ninguno, y entonces es null (la sección no sale). `total` son los que entraron, `unsigned` los que no tienen
      firma y `invalid` los firmados que GitHub no verificó; las filas, del más reciente al más viejo. Sin consultas. */
  function signatures(data, now) {
    const head = data.branches?.get(data.repo?.defaultBranch) || [...(data.branches?.values() || [])].find((b) => b.isDefault);
    if (!head?.sha) return null;
    const seen = new Set([head.sha]);
    const queue = [head.sha];
    const bad = [];
    let total = 0;
    let unsigned = 0;
    for (let i = 0; i < queue.length; i++) {
      const c = data.commits.get(queue[i]);
      if (!c) continue;
      for (const p of c.parents || []) {
        if (!p || seen.has(p)) continue;
        seen.add(p);
        queue.push(p);
      }
      const time = at(c.date);
      if (!c.sig || !time || time > now || now - time > SIGN_DAYS * DAY) continue;
      total++;
      if (c.sig.ok === true) continue;
      if (c.sig.state === 'UNSIGNED') unsigned++;
      bad.push({ sha: c.sha || queue[i], message: String(c.message || '').split('\n')[0], time, state: c.sig.state === 'UNSIGNED' ? 'UNSIGNED' : String(c.sig.state || 'INVALID') });
    }
    if (!total) return null;
    bad.sort((a, b) => b.time - a.time);
    return { branch: head.name || data.repo?.defaultBranch || '', total, unverified: bad.length, unsigned, invalid: bad.length - unsigned, rows: bad.slice(0, ROWS) };
  }

  /** El estado del último despliegue de un entorno con lo ya cargado: `current` si su commit es la punta de su rama
      (la de `ref` si está cargada, si no la rama por defecto), `behind` con cuántos commits lleva la rama que el
      despliegue no tiene (como `git rev-list desplegado..rama`), y `unknown` si la rama no está cargada o su historia
      cargada no contiene el commit desplegado (otra rama, un tag, historia reescrita o aún sin cargar). Sin consultas. */
  function deployState(data, d) {
    const branch = (d.ref && data.branches.get(d.ref)) || data.branches.get(data.repo?.defaultBranch);
    if (!branch) return { state: 'unknown', branch: null };
    if (branch.sha === d.sha) return { state: 'current', branch: branch.name };
    const walk = (from) => {
      const seen = new Set();
      const stack = [from];
      while (stack.length) {
        const s = stack.pop();
        if (seen.has(s)) continue;
        const c = data.commits.get(s);
        if (!c) continue;
        seen.add(s);
        for (const p of c.parents || []) stack.push(p);
      }
      return seen;
    };
    const tip = walk(branch.sha);
    if (!tip.has(d.sha)) return { state: 'unknown', branch: null };
    const deployed = walk(d.sha);
    let behind = 0;
    for (const s of tip) if (!deployed.has(s)) behind++;
    return { state: 'behind', branch: branch.name, behind };
  }

  /** El estado de un despliegue como lo da GitHub (`/deployments/:id/statuses`) en tres: `ok` (salió bien), `failed`
      (falló o dio error) y `running` (en cola, pendiente o en curso); `null` si no se sabe o ya no está activo. */
  function deployOutcome(state) {
    if (state === 'success') return 'ok';
    if (state === 'failure' || state === 'error') return 'failed';
    if (state === 'queued' || state === 'pending' || state === 'in_progress') return 'running';
    return null;
  }

  /** Los PRs fusionados en las últimas CYCLE_DAYS, cada número una vez: su primer merge visto y su apertura más temprana. */
  function cycleMerges(acts, now) {
    const merges = new Map();
    for (const a of acts) {
      if (a.kind !== 'pr-merge' || a.number == null || !(a.openedAt > 0) || !(a.time > a.openedAt) || a.time > now || now - a.time > CYCLE_DAYS * DAY) continue;
      const m = merges.get(a.number);
      if (!m) merges.set(a.number, { time: a.time, openedAt: a.openedAt });
      else merges.set(a.number, { time: Math.min(m.time, a.time), openedAt: Math.min(m.openedAt, a.openedAt) });
    }
    return merges;
  }

  /** Hasta dónde llega la actividad cargada (su hora más vieja): antes de eso, no se sabe si un PR tuvo revisiones. */
  function loadedSince(acts) {
    let since = Infinity;
    for (const a of acts) if (a.time > 0 && a.time < since) since = a.time;
    return since;
  }

  /** Los números de los PRs fusionados en las últimas CYCLE_DAYS que se abrieron antes de la actividad cargada (ítem 223):
      los que el tiempo de ciclo deja fuera de las etapas porque el feed no trae sus revisiones de entonces. El de fusión
      más reciente primero: la fuente consulta las revisiones de los primeros (`syncPrReviews`), con su tope. */
  function earlyMerges(acts, now) {
    const since = loadedSince(acts);
    return [...cycleMerges(acts, now)]
      .filter(([, m]) => m.openedAt < since)
      .sort((a, b) => b[1].time - a[1].time)
      .map(([number]) => number);
  }

  /* Ramas que viven aunque se fusionen una y otra vez: nadie las borra después de un merge. */
  const LONG_LIVED = new RegExp(
'^(main|master|trunk|mainline|dev|devel|develop|development|integration|staging|stage|qa|uat|acceptance|homolog|pre-?prod|pre-?production|prod|production)([-_/].*)?$' +
      '|^(next|edge|test|testing|preview|sandbox|demo|live|stable|latest|beta|alpha|canary|nightly|gh-pages|pages|docs|website)$' +
      '|^v?\\d+([.-](\\d+|x))*([-_.](dev|lts|stable|maint|x))?$|^(rel|releases?|stable|support|maint|maintenance|lts|env|deploy|branch|gh-readonly-queue)([-_/].*)?$|[-_/](stable|lts)$',
    'i',
  );
  const CLEAN_MAX = 20; // ramas a la vista y por comando: se revisan antes de borrarlas
  const CLEAN_CHARS = 7000; // la línea de cmd.exe admite 8191
  /** Lo que puede ir sin comillas igual en bash, PowerShell y cmd, y que se lee como lo que es: solo ASCII, sin signos que una
      terminal interprete ni letras que parezcan otra cosa o cambien el orden. */
  const PLAIN_REF = /^[A-Za-z0-9._/@#+=-]+$/;

  /** Las ramas que ya están enteras en la rama por defecto y siguen en el remoto (ítem 302), con lo ya cargado: su punta es la
      que trajo un merge que está en la historia de la rama por defecto. Quedan fuera las protegidas que la fuente marque, las de
      vida larga (por su nombre, o porque ya se fusionaron antes) y las que son origen o destino de un PR abierto, o destino de
      uno ya fusionado. `command` borra del remoto las que se listan, y cada una solo si sigue en el commit que se vio
      (`--force-with-lease`); `left` son las que no van en él. null si la rama por defecto no está cargada, o si no hay un remoto
      de verdad: una carpeta local, la demo, la práctica (un ensayo lleva los nombres y los commits de un repo real) y Gerrit. */
  function mergedBranches(data, acts = [], now = Date.now()) {
    const repo = data.repo || {};
    const def = repo.defaultBranch;
    const tip = data.branches?.get(def)?.sha;
    if (repo.local || repo.demo || repo.practice || repo.rehearsal || repo.host === 'gerrit' || !tip || !data.commits.has(tip)) return null;
    const inside = new Set();
    const merged = new Set(); // lo que trajo cada merge: sus padres, menos el primero
    for (const stack = [tip]; stack.length; ) {
      const s = stack.pop();
      if (inside.has(s) || !data.commits.has(s)) continue;
      inside.add(s);
      const parents = data.commits.get(s).parents || [];
      for (const p of parents.slice(1)) merged.add(p);
      stack.push(...parents);
    }
    const line = new Set();
    for (let s = tip; s && inside.has(s) && !line.has(s); s = data.commits.get(s).parents?.[0]) line.add(s);
    /** Si alguno de los commits de su línea, antes de salir de la rama por defecto, ya había entrado con otro merge. */
    const again = (sha) => {
      for (let s = data.commits.get(sha).parents?.[0], n = 0; s && inside.has(s) && !line.has(s) && n < 2000; s = data.commits.get(s).parents?.[0], n++) if (merged.has(s)) return true;
      return false;
    };
    const used = new Set();
    for (const p of data.pulls?.values() || []) {
      if (p.base) used.add(p.base);
      if (p.sameRepo && p.head) used.add(p.head);
    }
    for (const a of acts) if (a.kind === 'pr-merge' && a.branch) used.add(a.branch);
    const list = [];
    for (const b of data.branches.values()) {
      if (b.isDefault || b.name === def || b.protected || b.remote || used.has(b.name) || LONG_LIVED.test(b.name)) continue;
      if (!inside.has(b.sha) || line.has(b.sha) || !merged.has(b.sha) || again(b.sha)) continue;
      list.push({ name: b.name, sha: b.sha, idle: Math.max(0, now - at(data.commits.get(b.sha).date)) });
    }
    list.sort((a, b) => b.idle - a.idle);
    const rows = list.slice(0, CLEAN_MAX);
    const go = [];
    let size = 0;
    for (const r of rows) {
      if (!PLAIN_REF.test(r.name) || !/^([0-9a-f]{40}|[0-9a-f]{64})$/i.test(r.sha)) continue;
      size += r.name.length * 2 + r.sha.length + 46;
      if (size > CLEAN_CHARS) break;
      go.push(r);
    }
    const command = go.length ? ['git push origin', ...go.map((r) => `--force-with-lease=refs/heads/${r.name}:${r.sha}`), ...go.map((r) => `:refs/heads/${r.name}`)].join(' ') : '';
    return { branch: def, total: list.length, rows, command, left: list.length - go.length };
  }

  /** El tiempo de ciclo de los PRs fusionados en las últimas CYCLE_DAYS, partido en tres etapas como lo hace Swarmia: de
      abierto a la primera revisión, de ahí a la aprobación (la última antes de fusionar) y de la aprobación a la fusión,
      cada una con su mediana y cuántos PRs la midieron. Sale de la actividad ya cargada: el merge (con su número y su
      `openedAt`) y las revisiones de ese número entre la apertura y la fusión (pedir una no cuenta; en GitLab solo llegan
      las aprobaciones). Sin revisión, ninguna etapa se mide y el PR va a `noReview`; con revisión y sin aprobación, solo
      la primera, y va a `noApproval`. Un PR abierto antes de la actividad más vieja cargada no entra en las etapas (sus
      revisiones de entonces pueden faltar) y va a `early`, salvo que `asked` (`data.prReviews`: número → sus revisiones
      consultadas, `{ kind, time }`, o null si la consulta falló) traiga las suyas: entonces entra con ellas y las del
      feed, y se cuenta en `fetched`. Con `reviews` en false (la fuente no da revisiones) no se mide nada: solo cuántos se
      fusionaron. `null` si la fuente da revisiones y no hay PRs fusionados que mirar. */
  function cycleTime(acts, now, reviews = true, asked = null) {
    const merges = cycleMerges(acts, now);
    if (!reviews) return { reviews: false, merged: merges.size };
    if (!merges.size) return null;
    const since = loadedSince(acts);
    const isReview = (a) => a.kind === 'review' || a.kind === 'review-ok' || a.kind === 'review-changes';
    const byPr = new Map();
    for (const a of acts) {
      if (a.number == null || a.request || !a.time || !isReview(a)) continue;
      (byPr.get(a.number) || byPr.set(a.number, []).get(a.number)).push(a);
    }
    const stage = { open: [], review: [], merge: [] };
    let noReview = 0;
    let noApproval = 0;
    let early = 0;
    let fetched = 0;
    for (const [number, m] of merges) {
      let revs = byPr.get(number) || [];
      if (m.openedAt < since) {
        const got = asked?.get?.(number);
        if (!Array.isArray(got)) {
          early++;
          continue;
        }
        fetched++;
        revs = revs.concat(got.filter((a) => a && a.time > 0 && isReview(a)));
      }
      revs = revs.filter((a) => a.time >= m.openedAt && a.time <= m.time);
      if (!revs.length) {
        noReview++;
        continue;
      }
      const first = Math.min(...revs.map((a) => a.time));
      stage.open.push(first - m.openedAt);
      const oks = revs.filter((a) => a.kind === 'review-ok').map((a) => a.time);
      if (!oks.length) {
        noApproval++;
        continue;
      }
      const ok = Math.max(...oks);
      stage.review.push(ok - first);
      stage.merge.push(m.time - ok);
    }
    const of = (xs) => ({ median: xs.length ? median(xs) : null, n: xs.length });
    return { reviews: true, merged: merges.size, open: of(stage.open), review: of(stage.review), merge: of(stage.merge), noReview, noApproval, early, fetched };
  }

  /** Los checks de un PR abierto: los suyos o, si la rama es de este repo, los de ella ('success', 'failure', 'pending' o null). */
  const prChecks = (p, data) => p.ci || (p.sameRepo && data.ci?.get(p.head)) || null;

  /** En qué está un PR abierto: borrador, con conflictos con su base (ítem 268), con los checks en rojo, aprobado o
      esperando revisión, en ese orden de precedencia. */
  const prState = (p, data) => (p.draft ? 'draft' : p.conflict ? 'conflict' : prChecks(p, data) === 'failure' ? 'failing' : p.review === 'approved' ? 'approved' : 'waiting');

  /** `data`: el estado del repo (ramas, commits, PRs abiertos); `acts`: su actividad ya cargada; `opts.reviews` en false,
      una fuente que no da las revisiones de sus PRs (el tiempo de ciclo no se parte en etapas).
      Devuelve las listas ordenadas (lo peor primero) con su total, y el ritmo. */
  function compute(data, acts = [], now = Date.now(), forkSort = 'recent', opts = {}) {
    const withPr = new Set();
    for (const p of data.pulls.values()) if (p.sameRepo && p.head) withPr.add(p.head);

    const stale = [];
    for (const b of data.branches.values()) {
      if (b.isDefault || b.name === data.repo.defaultBranch || withPr.has(b.name)) continue;
      const date = at(data.commits.get(b.sha)?.date); // sin historia aún: no se sabe su edad
      if (date && now - date > STALE_DAYS * DAY) stale.push({ name: b.name, date, idle: now - date });
    }
    stale.sort((a, b) => b.idle - a.idle);

    const prs = [...data.pulls.values()]
      .filter((p) => p.createdAt)
      .map((p) => ({ number: p.number, title: p.title, head: p.sameRepo ? p.head : null, draft: !!p.draft, url: p.url, age: now - at(p.createdAt) }))
      .sort((a, b) => b.age - a.age);

    // los que vienen de un fork, los más nuevos primero (ítem 312): su rama no está en el repo ni en el grafo
    const forkPrs = prs
      .filter((r) => data.pulls.get(r.number).sameRepo === false)
      .reverse()
      .map((r) => ({ ...r, author: data.pulls.get(r.number).user?.name || data.pulls.get(r.number).user?.login || '' }));

    // estado de cada PR (prState)
    const states = { draft: [], conflict: [], failing: [], approved: [], waiting: [] };
    for (const r of prs) {
      const key = prState(data.pulls.get(r.number), data);
      states[key].push({ ...r, state: key });
    }
    const prStates = {};
    for (const k in states) prStates[k] = { total: states[k].length, rows: states[k].slice(0, ROWS) };

    // por tamaño (ítem 265): las líneas sumadas y quitadas que ya trajo la consulta de PRs; null si ninguno trae su tamaño
    // (otra forja, sin token), y los que la consulta no trajo cuentan como sin tamaño. La lista, sin los chicos: el más grande primero
    const bySize = { small: 0, medium: 0, large: 0 };
    const sized = [];
    for (const r of prs) {
      const s = data.pulls.get(r.number).size;
      if (!s) continue;
      const lines = s.add + s.del;
      const tier = lines < SIZE_SMALL ? 'small' : lines < SIZE_LARGE ? 'medium' : 'large';
      bySize[tier]++;
      sized.push({ ...r, size: s, lines, tier });
    }
    const bigger = sized.filter((r) => r.tier !== 'small').sort((a, b) => b.lines - a.lines || b.age - a.age);
    const prSizes = sized.length ? { total: sized.length, ...bySize, unknown: Math.max(data.totalPulls || 0, prs.length) - sized.length, rows: bigger.slice(0, ROWS) } : null;

    // sin revisión hace días: abiertos hace más de UNREVIEWED_DAYS, fuera de los borradores, sin decisión de revisión
    // (aprobado o con cambios pedidos), sin un revisor que ya votó y sin ninguna revisión en la actividad ya cargada (pedir una no cuenta)
    const reviewed = new Set();
    for (const a of acts) if (a.number != null && !a.request && (a.kind === 'review' || a.kind === 'review-ok' || a.kind === 'review-changes')) reviewed.add(a.number);
    const unreviewed = prs.filter((r) => {
      const p = data.pulls.get(r.number);
      return !r.draft && !p.review && !p.reviewers?.some((x) => x.vote) && !reviewed.has(r.number) && r.age > UNREVIEWED_DAYS * DAY; // `reviewers` con voto: Azure DevOps
    });

    const seen = new Set();
    const merges = acts.filter((a) => a.kind === 'pr-merge' && a.time && !seen.has(a.id) && seen.add(a.id));
    // PRs abiertos: cada número cuenta una vez, con la hora de su primera apertura (un `pr-open`, o el `openedAt` de su merge)
    const opened = new Map();
    for (const a of acts) {
      const t = a.kind === 'pr-open' ? a.time : a.kind === 'pr-merge' ? a.openedAt : 0;
      if (!t) continue;
      const k = a.number != null ? `#${a.number}` : a.id;
      if (!opened.has(k) || t < opened.get(k).time) opened.set(k, { time: t });
    }
    // issues cerrados: cada número cuenta una vez, con la hora de su primer cierre (un issue reabierto y cerrado de nuevo no suma dos)
    const closed = new Map();
    for (const a of acts) {
      if (a.kind !== 'issue-close' || !a.time) continue;
      const k = a.number != null ? `#${a.number}` : a.id;
      if (!closed.has(k) || a.time < closed.get(k).time) closed.set(k, { time: a.time });
    }
    // issues abiertos: cada número cuenta una vez, con la hora de su primera apertura (un issue reabierto no suma dos)
    const issueOpened = new Map();
    for (const a of acts) {
      if (a.kind !== 'issue-open' || !a.time) continue;
      const k = a.number != null ? `#${a.number}` : a.id;
      if (!issueOpened.has(k) || a.time < issueOpened.get(k).time) issueOpened.set(k, { time: a.time });
    }
    // PRs cerrados sin fusionar: cada número cuenta una vez, con la hora de su primer cierre; uno que el feed también vio
    // fusionado no entra (un cierre y un merge del mismo número es un PR fusionado)
    const mergedNums = new Set(acts.filter((a) => a.kind === 'pr-merge' && a.number != null).map((a) => `#${a.number}`));
    const prClosed = new Map();
    for (const a of acts) {
      if (a.kind !== 'pr-close' || !a.time) continue;
      const k = a.number != null ? `#${a.number}` : a.id;
      if (mergedNums.has(k)) continue;
      if (!prClosed.has(k) || a.time < prClosed.get(k).time) prClosed.set(k, { time: a.time });
    }
    // ramas nuevas: cada nombre cuenta una vez, con la hora de su primera creación (la misma rama vista por el feed de
    // eventos y por la comparación en vivo, o borrada y creada otra vez, no suma dos)
    const created = new Map();
    for (const a of acts) {
      if (a.kind !== 'branch-create' || !a.time) continue;
      const k = a.branch ? `b:${a.branch}` : a.id;
      if (k == null) continue;
      if (!created.has(k) || a.time < created.get(k).time) created.set(k, { time: a.time });
    }
    // estrellas nuevas: cada usuario cuenta una vez, con la hora de su primera estrella vista (quitarla y volver a ponerla no
    // suma dos); sin usuario, cada actividad cuenta sola
    const starred = new Map();
    for (const a of acts) {
      if (a.kind !== 'star' || !a.time) continue;
      const login = String(a.actor?.login || '').trim().toLowerCase();
      const k = login ? `u:${login}` : a.id;
      if (k == null) continue;
      if (!starred.has(k) || a.time < starred.get(k).time) starred.set(k, { time: a.time });
    }
    const starWeeks = weekly([...starred.values()], now);
    // la semana anterior solo se mide si la actividad cargada llega a ella entera: la más vieja (de cualquier tipo) es de
    // hace dos semanas o más. Si no (el feed de GitHub trae pocos eventos), la anterior es null y el panel no la compara
    const fullPrev = acts.some((a) => a.time && a.time <= now - 2 * 7 * DAY);
    const activityWeekComplete = acts.some((a) => a.time && a.time <= now - 7 * DAY);
    // forks nuevos: cada fork (su nombre completo, sin distinguir mayúsculas) cuenta una vez, con la hora en que se vio
    // primero; sin nombre, cada actividad cuenta sola. Sale de la actividad ya cargada: no pide la lista de forks
    const forked = new Map();
    for (const a of acts) {
      if (a.kind !== 'fork' || !a.time) continue;
      const name = String(a.detail || '').trim().toLowerCase();
      const k = name ? `f:${name}` : a.id;
      if (k == null) continue;
      if (!forked.has(k) || a.time < forked.get(k).time) forked.set(k, { time: a.time });
    }
    const forkWeeks = weekly([...forked.values()], now);
    // el tiempo de entrega cuenta desde el primer commit del PR si ya se conoce (data.firstCommits), si no desde su apertura
    let fromCommit = 0;
    const lead = merges
      .filter((a) => a.openedAt && a.time > a.openedAt)
      .sort((a, b) => b.time - a.time)
      .slice(0, RECENT_MERGES)
      .map((a) => {
        const first = data.firstCommits?.get(a.number);
        if (first && first < a.time) {
          fromCommit++;
          return a.time - first;
        }
        return a.time - a.openedAt;
      });
    const spans = merges
      .filter((a) => a.openedAt && a.time > a.openedAt)
      .sort((a, b) => b.time - a.time)
      .slice(0, RECENT_MERGES)
      .map((a) => a.time - a.openedAt);
    const within = (list, days) => list.filter((a) => now - a.time <= days * DAY && a.time <= now).length;
    const releases = acts.filter((a) => a.kind === 'release' && a.time && !seen.has(a.id) && seen.add(a.id));

    // frecuencia de despliegues: los releases ya vistos; el hueco es la mediana entre los últimos RECENT_RELEASES
    const relTimes = releases.map((a) => a.time).filter((x) => x <= now).sort((a, b) => b - a).slice(0, RECENT_RELEASES);
    const gaps = relTimes.slice(1).map((x, i) => relTimes[i] - x).filter((g) => g > 0);
    const dora = {
      deploys30: within(releases, 30),
      gap: gaps.length ? median(gaps) : null,
      lead: lead.length ? median(lead) : null,
      weeks: weekly(releases, now), // despliegues por semana, de la más vieja (a la izquierda) a la actual
    };

    // tasa de fallos de CI: de los PRs abiertos con checks conocidos, cuántos están en rojo; y cuántas veces
    // la rama por defecto pasó a rojo en los últimos 30 días, según la actividad ya cargada
    let withCi = 0;
    let failing = 0;
    for (const p of data.pulls.values()) {
      const ci = p.ci || (p.sameRepo && data.ci?.get(p.head)) || null;
      if (ci === 'success' || ci === 'failure') {
        withCi++;
        if (ci === 'failure') failing++;
      }
    }
    const ci = {
      prs: withCi ? { failing, total: withCi, rate: failing / withCi } : null,
      fails30: within(acts.filter((a) => a.kind === 'ci-fail' && a.time), 30),
    };

    const forks = (data.forks || []).filter((f) => f.pushedAt && f.url).map((f) => ({ fullName: f.fullName, url: f.url, idle: Math.max(0, now - at(f.pushedAt)), stars: Math.max(0, Math.floor(Number(f.stars)) || 0) })).sort((a, b) => (forkSort === 'stars' ? b.stars - a.stars : 0) || a.idle - b.idle); // el push más reciente primero (o las estrellas, con el desempate por push), venga como venga la lista

    // tags por semana: cada nombre cuenta en la fecha de su commit, si ese commit está cargado
    const tagTimes = [];
    if (data.tags) for (const [sha, names] of data.tags) {
      const c = data.commits.get(sha);
      const time = c && at(c.date);
      if (time) for (const name of names) if (name) tagTimes.push({ time });
    }

    // el último despliegue de cada entorno (lo que trae la carga de despliegues), el más reciente primero
    const deploys = [...(data.deploys || [])]
      .filter(([env, d]) => env && typeof d?.sha === 'string' && d.sha)
      .map(([env, d]) => {
        const time = at(d.at) || at(data.commits.get(d.sha)?.date);
        const st = deployState(data, d);
        return { env, sha: d.sha, ref: d.ref || '', head: st.branch, state: st.state, behind: st.behind || 0, status: deployOutcome(data.deployStatus?.get(d.id)?.state ?? d.status), time, age: time && time <= now ? now - time : null };
      })
      .sort((a, b) => b.time - a.time || (a.env < b.env ? -1 : 1));

    const code = codeWeekly(data.codeFreq, now);
    return {
      deploys: { total: deploys.length, rows: deploys.slice(0, ROWS), failed: !!data.deploysFailed && !deploys.length }, // failed: como en los forks
      forks: { total: forks.length, rows: forks.slice(0, ROWS), failed: !!data.forksFailed && !forks.length }, // failed: la consulta falló y no hay una lista anterior
      stale: { total: stale.length, rows: stale.slice(0, ROWS) },
      stashes: data.stashes?.list?.length ? { total: data.stashes.list.length, rows: data.stashes.list.slice(0, ROWS).map((s) => ({ number: s.ref, message: s.message, age: Math.max(0, now - s.time * 1000) })) } : null, // lo guardado con git stash, en una carpeta local
      worktrees: data.worktrees?.list?.length ? { total: data.worktrees.list.length, rows: data.worktrees.list.slice(0, ROWS).map((w, i) => ({ number: `${i}:${w.folder}`, folder: w.folder, head: data.branches.has(w.branch) ? w.branch : '', on: w.branch || w.sha.slice(0, 7), gone: w.gone })) } : null, // las otras carpetas de trabajo (git worktree)
      unpushed: data.unpushed?.list?.length ? { total: data.unpushed.list.length, rows: data.unpushed.list.slice(0, ROWS).map((b) => ({ name: b.name, n: b.n, age: Math.max(0, now - b.time * 1000) })) } : null, // ramas con commits que solo están en este equipo
      mergedBranches: mergedBranches(data, acts, now), // las que ya entraron en la rama por defecto y se pueden borrar
      prs: { total: prs.length, rows: prs.slice(0, ROWS) },
      forkPrs: { total: forkPrs.length, rows: forkPrs.slice(0, ROWS) },
      prStates,
      prSizes, // PRs abiertos por tamaño: null si ninguno trae el suyo
      unreviewed: opts.reviews === false && !opts.votes ? null : { total: unreviewed.length, rows: unreviewed.slice(0, ROWS) }, // null: la fuente no dice si se revisó, ni con la actividad ni con votos
      wip: wipView(data, now), // cuántos PRs abiertos tiene cada persona a la vez (null: nadie más de uno)
      reviewers: reviewLoad(data, acts, now, opts.reviews !== false, !!opts.requestedStays), // cuántos PRs revisó cada persona y cuántas revisiones le esperan (null: nada que decir)
      merged: spans.length ? { n: spans.length, median: median(spans), max: Math.max(...spans) } : null,
      cycle: cycleTime(acts, now, opts.reviews !== false, data.prReviews), // el tiempo de ciclo de los PRs fusionados de las 4 semanas, por etapas (con las revisiones consultadas de los que el feed no trajo)
      dora,
      leadSource: { fromCommit, total: lead.length },
      ci,
      activityWeekComplete,
      forkTrend: { week: forkWeeks[WEEKS - 1], prev: fullPrev ? forkWeeks[WEEKS - 2] : null }, // forks nuevos en los últimos 7 días y en los 7 anteriores (null: sin medir)
      stars: { week: starWeeks[WEEKS - 1], prev: fullPrev ? starWeeks[WEEKS - 2] : null }, // estrellas nuevas en los últimos 7 días y en los 7 anteriores (null: sin medir)
      code: data.codeFreq ? { pending: data.codeFreq.state === 'pending' } : null, // las líneas por semana: null sin consulta; pending si GitHub todavía las calcula (202)
      year: yearView(data.commitYear, now), // los commits por día del último año: null sin consulta o sin ninguno; pending como arriba
      history: historyView(data.history, data.repo?.url, now), // quién hizo commits en toda la historia: null sin consulta o sin nadie; pending como arriba
      scorecard: scorecardView(data.scorecard), // OpenSSF Scorecard: null sin consulta; sin análisis, un fallo, o el puntaje con las comprobaciones más bajas
      advisories: advisoriesView(data.advisories, data.repo?.url), // los avisos de seguridad publicados: null sin consulta; un fallo, o las cifras por gravedad y los últimos 5
      ciFails: ciFailsView(data.ciTimes), // cuánto falla, de las mismas corridas
      ciTimes: ciTimesView(data.ciTimes), // cuánto tarda el CI de la rama por defecto, por workflow: null sin consulta o sin corridas
      milestones: milestonesView(data.milestones, data.repo?.url, now), // los hitos abiertos: null sin consulta o sin hitos; un fallo, o hasta 10 con su avance y su fecha
      languages: languagesView(data.languages), // de qué está hecho el repo: null sin consulta o sin código; un fallo, o cada lenguaje con su parte
      downloads: downloadsView(data.downloads, data.repo?.url), // descargas de los últimos releases: null sin consulta o sin releases con archivos
      traffic: trafficView(data, now), // visitas, clones y de dónde llegan: null sin consulta o sin permiso
      labels: labelsView(data), // las etiquetas de los issues abiertos: null sin consulta o sin ninguna
      parents: parentsView(data), // issues con sub-issues y cuánto falta: null sin consulta o sin ninguno
      cache: cacheView(data.cache, data.repo?.url), // la caché de Actions: null sin consulta o sin ninguna
      pages: pagesView(data.pages, now), // la última publicación de GitHub Pages: null sin consulta o sin sitio
      waiting: waitingView(data.waiting, data.repo?.url), // corridas que esperan permiso para desplegar: null sin consulta o sin ninguna
      offWorkflows: offWorkflowsView(data.offWorkflows, data.repo?.url), // los workflows apagados: null sin consulta o sin ninguno
      replies: repliesView(data.replies), // cuánto espera quien abre un issue: null sin consulta, sin token o sin issues de gente de afuera
      origin: originView(data), // un fork frente a su original: null sin consulta o si no es un fork
      wanted: wantedView(data.wanted, data.repo?.url), // los issues con más 👍: null sin consulta o sin ninguno
      pinned: wantedView(data.pinned, data.repo?.url), // los issues que fijó el equipo: null sin consulta, sin token o sin ninguno
      starters: startersView(data.starters, data.repo?.url, data.repo?.host), // issues para empezar a contribuir: null sin consulta o sin ninguno; un fallo, o los más nuevos
      community: communityView(data.community, data.repo?.url), // el perfil de comunidad: null sin consulta o sin perfil; un fallo, o el porcentaje y los archivos
      discussions: discussionsView(data.discussions, data.repo?.url), // las discusiones sin respuesta: null sin consulta o sin discusiones; sin token, un fallo, o cuántas y las 5 más viejas
      dependabot: dependabotView(data.dependabot, data.repo?.url), // las alertas de Dependabot abiertas por gravedad: null sin consulta; sin token, sin permiso, un fallo o las cifras
      codeScanning: codeScanningView(data.codeScanning, data.repo?.url), // las del análisis del código, por gravedad y con sus herramientas: null sin consulta o sin token
      secrets: secretsView(data.secrets, data.repo?.url), // las de secretos expuestos: cuántas, cuántas siguen funcionando y de qué clase
      absence: absenceFactor(data.commits.values()), // cuántas personas suman la mitad de los commits cargados (null: ninguno con autor)
      reverts: reverts(data.commits.values(), now), // cuántos commits revierten a otro (null: ninguno)
      signed: signatures(data, now), // los commits de la rama por defecto de las 4 semanas sin firma verificada (null: la fuente no da la firma)
      pace: { merges7: within(merges, 7), merges30: within(merges, 30), releases30: within(releases, 30), mergeWeeks: weekly(merges, now), openedWeeks: weekly([...opened.values()], now), closedWeeks: weekly([...closed.values()], now), branchWeeks: weekly([...created.values()], now), commitWeeks: weekly([...data.commits.values()].map((c) => ({ time: at(c.date) })).filter((c) => c.time), now), commitWeekdays: weekdays(data.commits.values(), now), commitHours: commitHours(data.commits.values(), now), hotspots: hotspots(data.commits.values(), now), commitTypes: commitTypes(data.commits.values(), now), authorWeeks: authorsWeekly(data.commits.values(), now), newAuthorWeeks: newAuthorsWeekly(data.commits.values(), now), tagWeeks: weekly(tagTimes, now), issueWeeks: weekly([...issueOpened.values()], now), prCloseWeeks: weekly([...prClosed.values()], now), forkWeeks, starWeeks, addedWeeks: code.added, deletedWeeks: code.deleted }, // mergeWeeks, openedWeeks, closedWeeks y branchWeeks: de la semana más vieja a la actual
    };
  }

  /** Archivos que tocan a la vez varias ramas abiertas. `entries`: `[{ name, files: [ruta] }]`, lo que
      cada rama cambió respecto de la rama por defecto. Primero los más disputados. */
  function clashes(entries) {
    const by = new Map();
    for (const e of entries) for (const path of new Set(e.files)) (by.get(path) || by.set(path, []).get(path)).push(e.name);
    const rows = [...by]
      .filter(([, names]) => names.length > 1)
      .map(([path, branches]) => ({ path, branches: branches.sort() }))
      .sort((a, b) => b.branches.length - a.branches.length || (a.path < b.path ? -1 : 1));
    return { total: rows.length, rows: rows.slice(0, ROWS * 2) };
  }

  /** Ramas que se comparan: las de los PRs abiertos del mismo repo (su rama por defecto no cuenta). */
  function clashCandidates(data, max = 20) {
    const names = new Set();
    for (const p of data.pulls.values()) if (p.sameRepo && p.head && p.head !== data.repo.defaultBranch && data.branches.has(p.head)) names.add(p.head);
    return [...names].slice(0, max);
  }

  /** Comparar dos ramas con lo ya cargado: cuántos commits lleva cada una por delante, y desde dónde
      se separaron (el ancestro común más nuevo). `partial` avisa que alguna historia llegó incompleta
      (un padre que no está cargado), así que las cuentas pueden quedar cortas. */
  function compare(data, a, b) {
    const ba = data.branches.get(a);
    const bb = data.branches.get(b);
    if (!ba || !bb) return null;
    let partial = false;
    const anc = (sha) => {
      const seen = new Set();
      const stack = [sha];
      while (stack.length) {
        const s = stack.pop();
        if (seen.has(s)) continue;
        const c = data.commits.get(s);
        if (!c) {
          partial = true;
          continue;
        }
        seen.add(s);
        for (const p of c.parents || []) stack.push(p);
      }
      return seen;
    };
    const sa = anc(ba.sha);
    const sb = anc(bb.sha);
    const only = (x, y) => [...x].filter((s) => !y.has(s));
    const common = [...sa].filter((s) => sb.has(s));
    // el punto de separación: un ancestro común que ningún otro común tiene por descendiente
    const covered = new Set();
    for (const s of common) for (const p of data.commits.get(s).parents || []) if (sb.has(p) && sa.has(p)) covered.add(p);
    const tips = common.filter((s) => !covered.has(s));
    tips.sort((x, y) => (data.commits.get(y).date || 0) - (data.commits.get(x).date || 0) || (x < y ? -1 : 1));
    const base = tips[0] ? data.commits.get(tips[0]) : null;
    return {
      a: { name: a, ahead: only(sa, sb).length, shas: only(sa, sb) },
      b: { name: b, ahead: only(sb, sa).length, shas: only(sb, sa) },
      base: base ? { sha: base.sha, message: String(base.message || '').split('\n')[0], date: base.date } : null,
      partial,
    };
  }

  /** Archivos que cambió cada rama respecto de la rama por defecto: solo en A, solo en B y en las dos. */
  function splitFiles(filesA, filesB) {
    const sa = new Set(filesA);
    const sb = new Set(filesB);
    const list = (xs, not) => [...xs].filter((p) => !not.has(p)).sort();
    return { onlyA: list(sa, sb), onlyB: list(sb, sa), both: [...sa].filter((p) => sb.has(p)).sort() };
  }

  /** ?conflicts=1 (o cualquier valor que no sea 0, false, no u off): abrir la salud con los choques ya buscados. */
  function conflictsParam(q) {
    if (!q || typeof q.has !== 'function' || !q.has('conflicts')) return false;
    return !/^(0|false|no|off)$/i.test(String(q.get('conflicts')).trim());
  }

  /** ?health=1 (o solo ?health): abrir el panel al cargar el repo, para compartir la vista. 0, false, no u off lo apagan. */
  function healthParam(q) {
    return !!q && q.has('health') && !/^(0|false|no|off)$/i.test(String(q.get('health')).trim());
  }

  /** ?forks=0 (o false, no u off): el panel de salud no muestra los forks ni los pide. Sin el parámetro, se muestran. */
  function forksParam(q) {
    return !(q && typeof q.has === 'function' && q.has('forks') && /^(0|false|no|off)$/i.test(String(q.get('forks')).trim()));
  }

  GB.health = { donePct, compute, prState, prChecks, mergedBranches, hotspots, commitTypes, commitHours, clashes, clashCandidates, compare, conflictsParam, healthParam, forksParam, splitFiles, earlyMerges, signatures, STALE_DAYS, CYCLE_DAYS, SIGN_DAYS, SIZE_SMALL, SIZE_LARGE };
})(window.GB);
