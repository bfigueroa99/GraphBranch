/* GraphBranch — resumen de la semana, o de los últimos 14 o 30 días (ítem 294): lo que pasó, con lo ya cargado.
   Commits, autores nuevos, estrellas y forks nuevos, pull requests fusionados (y quién los fusionó) y abiertos (y quién abrió más), issues cerrados (y quién cerró más), releases, quién aportó y la rama más activa. No hace ninguna
   consulta; sale como Markdown para copiar o guardar. Lo que no llegó a cargarse no cuenta: es un
   resumen de lo visible, no del repo entero. También da los PRs abiertos como lista con casilla para una reunión (ítem 336). */
(function (GB) {
  'use strict';

  const DAY = 864e5;
  const TOP = 5; // personas que se listan
  const LIST = 10; // filas de PRs y de releases
  const ORG_IMAGE_REPOS = 8; // repos que caben en la imagen del resumen de una organización
  const ORG_REPOS = 20; // repos que salen en el resumen de una organización

  const at = (x) => (typeof x === 'number' ? x : Date.parse(x) || 0);

  /** Quién firmó los commits cargados: `people`, cuántos commits de la semana tiene cada autor; `before`,
      quienes ya firmaron uno anterior a la semana. Un autor es su cuenta o, sin ella, su nombre. */
  function authors(data, since, now) {
    const people = new Map();
    const before = new Set();
    for (const c of data.commits.values()) {
      const who = c.author?.login || c.author?.name;
      if (!who) continue;
      const d = at(c.date);
      if (!Number.isFinite(d) || d === 0) continue;
      if (d > since && d <= now) people.set(who, (people.get(who) || 0) + 1);
      else if (d <= since) before.add(who);
    }
    return { people, before };
  }

  /** Desde cuándo está cargado todo, si no llega a `since` (ítem 294), o null: la fecha del commit donde la historia de la rama
      por defecto queda cortada (siguiendo el primer padre) o la del evento más viejo que trajo la fuente cuando su página
      llegó llena (`data.eventsFrom`: hay más atrás que no se pidieron), la más nueva de las dos. */
  function loadedFrom(data, since) {
    let from = data.eventsFrom || 0;
    const seen = new Set();
    let c = data.commits.get(data.branches.get(data.repo?.defaultBranch)?.sha);
    while (c && !seen.has(c.sha)) {
      seen.add(c.sha);
      const parent = c.parents?.[0];
      if (parent && !data.commits.has(parent)) from = Math.max(from, at(c.date));
      c = data.commits.get(parent);
    }
    return from > since ? from : null;
  }

  /** `data`: el estado del repo; `acts`: su actividad ya cargada; `text`: pasa a texto los títulos que
      llegan como mensajes por traducir (i18n.text). */
  function compute(data, acts = [], now = Date.now(), days = 7, text = (x) => x) {
    const since = now - days * DAY;
    const recent = (c) => {
      const d = at(c.date);
      return d > since && d <= now;
    };

    const week = new Set();
    const perDay = new Array(days).fill(0); // commits de cada día de la semana, del más viejo al de hoy
    const { people, before } = authors(data, since, now);
    for (const c of data.commits.values()) {
      if (!recent(c)) continue;
      week.add(c.sha);
      perDay[Math.min(days - 1, Math.floor((at(c.date) - since) / DAY))]++;
    }

    // la rama más activa: la que más commits de la semana alcanza desde su punta
    let branch = null;
    for (const b of data.branches.values()) {
      let n = 0;
      const seen = new Set();
      const stack = [b.sha];
      while (stack.length) {
        const s = stack.pop();
        if (seen.has(s) || !week.has(s)) continue; // fuera de la semana (o sin cargar) no se sigue
        seen.add(s);
        n++;
        for (const p of data.commits.get(s).parents || []) stack.push(p);
      }
      if (n && (!branch || n > branch.commits || (n === branch.commits && b.name < branch.name))) branch = { name: b.name, commits: n };
    }

    // ramas nacidas en la semana: cada nombre cuenta una vez (la misma rama vista por el feed y por la comparación en vivo, o borrada y creada otra vez, no suma dos)
    const bornNames = new Set();
    for (const a of acts) {
      if (a.kind !== 'branch-create' || !a.time || !(a.time > since && a.time <= now)) continue;
      const k = a.branch ? `b:${a.branch}` : a.id;
      if (k != null) bornNames.add(k);
    }

    // estrellas nuevas en la semana: cada usuario (su cuenta, sin distinguir mayúsculas) una vez, con la hora de su primera
    // estrella vista, como en el panel de salud: quitarla y volver a ponerla no suma dos, y quien ya la había puesto antes
    // de la semana no cuenta; sin usuario, cada actividad cuenta sola (por su id)
    const firstStar = new Map();
    for (const a of acts) {
      if (a.kind !== 'star' || !a.time) continue;
      const login = String(a.actor?.login || '').trim().toLowerCase();
      const k = login ? `u:${login}` : a.id;
      if (k == null) continue;
      if (!firstStar.has(k) || a.time < firstStar.get(k)) firstStar.set(k, a.time);
    }
    let newStars = 0;
    for (const time of firstStar.values()) if (time > since && time <= now) newStars++;

    // forks nuevos en la semana: cada fork (su nombre completo, sin distinguir mayúsculas) una vez, con la hora en que se vio
    // primero, como en el panel de salud: uno que ya se había visto antes de la semana no cuenta; sin nombre, cada actividad
    // cuenta sola (por su id)
    const firstFork = new Map();
    for (const a of acts) {
      if (a.kind !== 'fork' || !a.time) continue;
      const name = String(a.detail || '').trim().toLowerCase();
      const k = name ? `f:${name}` : a.id;
      if (k == null) continue;
      if (!firstFork.has(k) || a.time < firstFork.get(k)) firstFork.set(k, a.time);
    }
    let newForks = 0;
    for (const time of firstFork.values()) if (time > since && time <= now) newForks++;

    const seenIds = new Set();
    const inWeek = (a, kind) => a.kind === kind && a.time && a.time > since && a.time <= now && !seenIds.has(a.id) && seenIds.add(a.id);
    const mergedActs = acts.filter((a) => inWeek(a, 'pr-merge')).sort((a, b) => b.time - a.time);
    const merged = mergedActs.map((a) => ({ number: a.number, title: text(a.detail) || text(a.title), url: a.url || null, time: a.time }));
    // quién fusionó: la cuenta que hizo el merge, una vez por PR; sin ella no suma. Una actividad del sondeo
    // trae `mergedBy` (su actor puede ser quien abrió el PR); la del feed, su actor. Si el mismo PR llega
    // dos veces, cuenta la primera que dice quién lo fusionó.
    const mergers = new Map();
    const mergedNums = new Set();
    for (const a of mergedActs) {
      const by = 'mergedBy' in a ? a.mergedBy : a.actor;
      const who = by?.login || by?.name;
      if (!who || (a.number != null && (mergedNums.has(a.number) || !mergedNums.add(a.number)))) continue;
      mergers.set(who, (mergers.get(who) || 0) + 1);
    }
    // PRs abiertos en la semana: un PR reabierto o marcado como listo no cuenta dos veces
    const openedNums = new Set();
    const opened = acts
      .filter((a) => inWeek(a, 'pr-open') && (a.number == null || (!openedNums.has(a.number) && openedNums.add(a.number))))
      .sort((a, b) => b.time - a.time)
      .map((a) => ({ number: a.number, title: text(a.detail) || text(a.title), url: a.url || null, time: a.time }));
    // quién abrió más PRs: la cuenta (o, sin ella, el nombre) de la actividad «PR abierto» más vieja de la
    // semana de cada PR (el feed llega del más nuevo al más viejo, y la más nueva puede ser quien lo reabrió
    // o lo marcó como listo); cada PR suma una vez, y sin autor no cuenta
    const firstOpen = new Map();
    for (const a of acts) {
      if (a.kind !== 'pr-open' || !a.time || !(a.time > since && a.time <= now)) continue;
      const k = a.number != null ? `n:${a.number}` : `i:${a.id}`;
      const prev = firstOpen.get(k);
      if (!prev || a.time < prev.time) firstOpen.set(k, a);
    }
    const openers = new Map();
    for (const a of firstOpen.values()) {
      const who = a.actor?.login || a.actor?.name;
      if (who) openers.set(who, (openers.get(who) || 0) + 1);
    }
    // issues cerrados en la semana: uno cerrado, reabierto y cerrado otra vez cuenta una sola vez
    const closedNums = new Set();
    const closed = acts
      .filter((a) => inWeek(a, 'issue-close') && (a.number == null || (!closedNums.has(a.number) && closedNums.add(a.number))))
      .sort((a, b) => b.time - a.time)
      .map((a) => ({ number: a.number, title: text(a.detail) || text(a.title), url: a.url || null, time: a.time }));
    // quién cerró más issues: la cuenta (o, sin ella, el nombre) de la actividad «issue cerrado» más nueva de la
    // semana de cada issue (uno cerrado, reabierto y cerrado otra vez por otra persona cuenta para quien lo dejó
    // cerrado); cada issue suma una vez, y sin autor no cuenta
    const lastClose = new Map();
    for (const a of acts) {
      if (a.kind !== 'issue-close' || !a.time || !(a.time > since && a.time <= now)) continue;
      const k = a.number != null ? `n:${a.number}` : `i:${a.id}`;
      const prev = lastClose.get(k);
      if (!prev || a.time > prev.time) lastClose.set(k, a);
    }
    const closers = new Map();
    for (const a of lastClose.values()) {
      const who = a.actor?.login || a.actor?.name;
      if (who) closers.set(who, (closers.get(who) || 0) + 1);
    }
    // PRs cerrados sin fusionar en la semana: uno que se fusionó o que cerró dos veces cuenta una sola vez, y los fusionados no entran
    const droppedNums = new Set();
    const dropped = acts
      .filter((a) => inWeek(a, 'pr-close') && (a.number == null || (!droppedNums.has(a.number) && !mergedActs.some((m) => m.number === a.number) && droppedNums.add(a.number))))
      .sort((a, b) => b.time - a.time)
      .map((a) => ({ number: a.number, title: text(a.detail) || text(a.title), url: a.url || null, time: a.time }));
    const releases = acts
      .filter((a) => inWeek(a, 'release'))
      .sort((a, b) => b.time - a.time)
      .map((a) => ({ title: text(a.title), url: a.url || null, time: a.time }));

    // tags cuyo commit es de la semana (con lo ya cargado), sin repetir los que ya salen como release
    const named = new Set(releases.map((r) => r.title));
    const tags = [];
    if (data.tags) {
      for (const [sha, names] of data.tags) {
        const c = data.commits.get(sha);
        if (!c || !recent(c)) continue;
        for (const name of names) if (name && !named.has(name)) tags.push({ name: String(name), time: at(c.date) });
      }
    }
    tags.sort((a, b) => b.time - a.time || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    return {
      since,
      now,
      days,
      from: loadedFrom(data, since),
      commits: week.size,
      perDay,
      newBranches: bornNames.size, // ramas creadas en la semana, de las actividades ya cargadas
      newStars, // estrellas nuevas en la semana (cada usuario una vez), de las actividades ya cargadas
      newForks, // forks nuevos en la semana (cada fork una vez), de las actividades ya cargadas
      newcomers: [...people.keys()].filter((who) => !before.has(who)).length, // con lo cargado: sin commit anterior a la semana
      merged: { total: merged.length, rows: merged.slice(0, LIST) },
      opened: { total: opened.length, rows: opened.slice(0, LIST) },
      closed: { total: closed.length, rows: closed.slice(0, LIST) },
      dropped: { total: dropped.length, rows: dropped.slice(0, LIST) },
      releases: { total: releases.length, rows: releases.slice(0, LIST) },
      tags: { total: tags.length, rows: tags.slice(0, LIST) },
      openers: { total: openers.size, all: [...openers], rows: [...openers].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, TOP).map(([name, prs]) => ({ name, prs })) },
      closers: { total: closers.size, all: [...closers], rows: [...closers].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, TOP).map(([name, issues]) => ({ name, issues })) },
      mergers: { total: mergers.size, all: [...mergers], rows: [...mergers].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, TOP).map(([name, prs]) => ({ name, prs })) },
      people: { total: people.size, rows: [...people].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, TOP).map(([name, commits]) => ({ name, commits })) },
      branch,
    };
  }

  /** Texto que va en una línea de Markdown: sin saltos ni caracteres que lo rompan. */
  const md = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().replace(/([\\`*_{}[\]<>|])/g, '\\$1').replace(/&(?=#?\w+;)/g, '&amp;');
  /** Una dirección dentro de `[texto](…)`: sin paréntesis ni espacios que cierren el enlace antes de tiempo (`encodeURIComponent` deja
      los paréntesis como están). */
  const mdUrl = (url) => url.replace(/[()\s]/g, (c) => (c === '(' ? '%28' : c === ')' ? '%29' : encodeURIComponent(c)));

  /** Markdown del resumen. `t`: las etiquetas ya traducidas { head, commits, perday, newstars, newforks, merged, mergers, closed, closers, releases, tags, people,
      branch }; `none`: el texto de «nada»; `fmtDate`: cómo escribir un día. */
  function toMarkdown(d, repo, t, fmtDate = (ms) => new Date(ms).toISOString().slice(0, 10), none = '—') {
    const out = [`# ${md(t.head.replace('{repo}', repo))}`, '', `${fmtDate(d.since)} – ${fmtDate(d.now)}`, ...(d.from && t.short ? ['', `> ${t.short.replace('{date}', fmtDate(d.from))}`] : []), '', `- ${t.commits.replace('{n}', d.commits)}`];
    if (d.commits && t.perday) out.push(`- ${t.perday.replace('{n}', d.perDay.join(' · '))}`);
    if (d.newcomers && t.newcomers) out.push(`- ${t.newcomers.replace('{n}', d.newcomers)}`);
    if (d.newBranches && t.newbranches) out.push(`- ${t.newbranches.replace('{n}', d.newBranches)}`);
    if (d.newStars && t.newstars) out.push(`- ${t.newstars.replace('{n}', d.newStars)}`);
    if (d.newForks && t.newforks) out.push(`- ${t.newforks.replace('{n}', d.newForks)}`);
    if (d.branch) out.push(`- ${t.branch}: \`${String(d.branch.name).replace(/`/g, "'")}\` (${d.branch.commits})`);
    const link = (r, text) => (r.url && /^https?:\/\//.test(r.url) ? `[${text}](${mdUrl(r.url)})` : text);
    out.push('', `## ${t.merged} (${d.merged.total})`, '');
    if (d.merged.rows.length) for (const r of d.merged.rows) out.push(`- ${link(r, `${r.number ? `#${r.number} ` : ''}${md(r.title)}`)}`);
    else out.push(none);
    if (d.mergers?.rows.length && t.mergers) out.push('', `${t.mergers}: ${d.mergers.rows.map((r) => `${md(r.name)} (${r.prs})`).join(' · ')}`);
    if (d.opened?.total) out.push('', `## ${t.opened} (${d.opened.total})`, '', ...d.opened.rows.map((r) => `- ${link(r, `${r.number ? `#${r.number} ` : ''}${md(r.title)}`)}`));
    if (d.opened?.total && d.openers?.rows.length && t.openers) out.push('', `${t.openers}: ${d.openers.rows.map((r) => `${md(r.name)} (${r.prs})`).join(' · ')}`);
    if (d.closed?.total) out.push('', `## ${t.closed} (${d.closed.total})`, '', ...d.closed.rows.map((r) => `- ${link(r, `${r.number ? `#${r.number} ` : ''}${md(r.title)}`)}`));
    if (d.closed?.total && d.closers?.rows.length && t.closers) out.push('', `${t.closers}: ${d.closers.rows.map((r) => `${md(r.name)} (${r.issues})`).join(' · ')}`);
    if (d.dropped?.total && t.dropped) out.push('', `## ${t.dropped} (${d.dropped.total})`, '', ...d.dropped.rows.map((r) => `- ${link(r, `${r.number ? `#${r.number} ` : ''}${md(r.title)}`)}`));
    out.push('', `## ${t.releases} (${d.releases.total})`, '');
    if (d.releases.rows.length) for (const r of d.releases.rows) out.push(`- ${link(r, md(r.title))}`);
    else out.push(none);
    if (d.tags?.total) out.push('', `## ${t.tags} (${d.tags.total})`, '', ...d.tags.rows.map((r) => `- ${md(r.name)}`));
    out.push('', `## ${t.people} (${d.people.total})`, '');
    if (d.people.rows.length) for (const r of d.people.rows) out.push(`- ${md(r.name)}: ${r.commits}`);
    else out.push(none);
    return out.join('\n') + '\n';
  }

  /** El resumen de la semana de varios repos (los seguidos de una organización): `entries` es
      [{ repo, data, acts }]. Los repos sin nada en la semana (commits, PRs fusionados o abiertos, releases) no salen; los demás, por commits. */
  function computeOrg(entries, now = Date.now(), days = 7, text = (x) => x) {
    const since = now - days * DAY;
    const rows = entries.map((e) => ({ repo: e.repo, d: compute(e.data, e.acts || [], now, days, text) }));
    const busy = rows.filter((r) => r.d.commits || r.d.merged.total || r.d.opened.total || r.d.closed.total || r.d.dropped.total || r.d.releases.total);
    busy.sort((a, b) => b.d.commits - a.d.commits || (a.repo < b.repo ? -1 : 1));
    const sum = (f) => rows.reduce((n, r) => n + f(r.d), 0);
    // autores nuevos de la organización: firmaron en la semana en algún repo seguido y en ninguno antes
    // (con lo cargado); quien es nuevo en dos repos cuenta una vez, y quien ya firmaba en otro, no cuenta
    const week = new Set();
    const before = new Set();
    for (const e of entries) {
      const a = authors(e.data, since, now);
      for (const who of a.people.keys()) week.add(who);
      for (const who of a.before) before.add(who);
    }
    const newcomers = [...week].filter((who) => !before.has(who)).length;
    // quién fusionó en la organización: la misma cuenta suma sus PRs de todos los repos seguidos
    const byMerger = new Map();
    for (const r of rows) for (const [who, n] of r.d.mergers.all) byMerger.set(who, (byMerger.get(who) || 0) + n);
    const mergers = { total: byMerger.size, rows: [...byMerger].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, TOP).map(([name, prs]) => ({ name, prs })) };
    // quién abrió más PRs en la organización: la misma cuenta suma los PRs que abrió en cada repo seguido
    // (cada PR ya cuenta una vez en su repo, para quien lo abrió primero en la semana)
    const byOpener = new Map();
    for (const r of rows) for (const [who, n] of r.d.openers.all) byOpener.set(who, (byOpener.get(who) || 0) + n);
    const openers = { total: byOpener.size, rows: [...byOpener].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, TOP).map(([name, prs]) => ({ name, prs })) };
    // quién cerró más issues en la organización (ítem 201): la misma cuenta suma los que cerró en cada repo seguido
    // (cada issue ya cuenta una vez en su repo, para quien lo cerró último en la semana)
    const byCloser = new Map();
    for (const r of rows) for (const [who, n] of r.d.closers.all) byCloser.set(who, (byCloser.get(who) || 0) + n);
    const closers = { total: byCloser.size, rows: [...byCloser].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, TOP).map(([name, issues]) => ({ name, issues })) };
    return { since, now, days, repos: rows.length, commits: sum((d) => d.commits), newcomers, mergers, openers, closers, merged: sum((d) => d.merged.total), opened: sum((d) => d.opened.total), closed: sum((d) => d.closed.total), dropped: sum((d) => d.dropped.total), releases: sum((d) => d.releases.total), newBranches: sum((d) => d.newBranches), rows: busy.slice(0, ORG_REPOS), hidden: Math.max(0, busy.length - ORG_REPOS) };
  }

  /** Desde cuándo mira la reunión diaria (ítem 309): el comienzo del último día hábil antes de hoy, de lunes a viernes y en
      la hora del equipo. Un martes, el lunes; un lunes (o un fin de semana), el viernes. Los feriados no se saben. */
  function lastWorkday(now = Date.now()) {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    do d.setDate(d.getDate() - 1);
    while (d.getDay() === 0 || d.getDay() === 6);
    d.setHours(0, 0, 0, 0); // si la hora cambió en medio, puede haber quedado en la 1
    return d.getTime();
  }

  /** Qué hizo cada quien desde el último día hábil (ítem 309), en uno o varios repos: `entries` como en computeOrg. Por
      persona, sus commits (sin los de fusión; quien firma con otro también cuenta) y los PRs que abrió, fusionó o revisó
      (contestar en el propio no es revisarlo), cada uno una vez. Una persona es su cuenta o, sin ella, su nombre; los bots
      y los agentes no van a la reunión, pero sí quien firma con ellos. */
  function standup(entries, now = Date.now(), text = (x) => x) {
    const since = lastWorkday(now);
    const recent = (time) => time >= since && time <= now;
    const low = (x) => String(x ?? '').trim().toLowerCase();
    const accounts = new Map(); // nombre -> cuenta, para quien a veces firma sin ella; null si dos cuentas se llaman igual
    const known = (p) => {
      if (!p?.login || !low(p.name) || low(p.name) === low(p.login)) return;
      const had = accounts.get(low(p.name));
      accounts.set(low(p.name), had === undefined || low(had) === low(p.login) ? p.login : null);
    };
    for (const { data, acts = [] } of entries) {
      for (const c of data.commits.values()) known(c.author);
      for (const p of data.pulls?.values() || []) known(p.user);
      for (const a of acts) known(a.actor);
    }
    const people = new Map();
    const nameOf = (p) => p?.login || (p?.name && accounts.get(low(p.name))) || p?.name || '';
    const of = (p) => {
      const name = String(nameOf(p));
      if (!name || p.bot || /\[bot\]$/i.test(name) || GB.agents?.detectActor?.({ login: name }) || (name === p.name && GB.agents?.detectActor?.(p))) return null; // con cuenta manda ella: hay personas que se llaman Devin
      const key = low(name);
      if (!people.has(key)) people.set(key, { name, commits: [], opened: [], merged: [], reviewed: [] });
      return people.get(key);
    };
    const seen = new Set(); // un commit que está en dos repos (un fork) cuenta una vez
    let from = 0;
    for (const [i, { repo, data, acts = [] }] of entries.entries()) {
      from = Math.max(from, loadedFrom(data, since) || 0);
      const onGitHub = /^https:\/\/github\.com\//i.test(data.repo?.url || '');
      for (const c of data.commits.values()) {
        const time = at(c.date);
        if (!recent(time) || (c.parents?.length || 0) > 1 || seen.has(c.sha)) continue;
        seen.add(c.sha);
        const co = (GB.agents?.withOf(c) || []).map((p) => (onGitHub ? p : { name: p.name }));
        for (const who of new Set([c.author, ...co].map(of))) who?.commits.push({ repo, sha: c.sha, title: String(c.message || '').split('\n')[0], url: c.url || null, time });
      }
      // de cada PR: su título (el detalle de una revisión es lo que escribió quien revisó) y quién lo abrió, la primera vez
      const prs = new Map();
      const pr = (n) => prs.get(n) || prs.set(n, {}).get(n);
      for (const p of data.pulls?.values() || []) Object.assign(pr(p.number), { title: text(p.title), url: p.url || null, user: p.user, time: at(p.createdAt) || 0 });
      for (const a of acts) {
        if (a.number == null || !a.time || (a.kind !== 'pr-open' && a.kind !== 'pr-merge')) continue;
        const x = pr(a.number);
        x.title ||= text(a.detail) || text(a.title);
        x.url ||= a.url || null;
        if (a.kind === 'pr-merge' && a.author) Object.assign(x, { user: x.user || a.author, time: x.time || a.openedAt || 0 });
        else if (a.kind === 'pr-open' && !data.pulls?.has(a.number) && !(x.time <= a.time && x.user)) Object.assign(x, { user: a.actor, time: a.time }); // reabrirlo no es abrirlo
      }
      const add = (list, number, time, url) => list.some((r) => r.i === i && r.number === number) || list.push({ i, repo, number, title: pr(number).title || '', url: url || pr(number).url || null, time });
      for (const [n, x] of prs) if (recent(x.time)) {
        const who = of(x.user);
        if (who) add(who.opened, n, x.time);
      }
      for (const a of acts) {
        if (!a.time || !recent(a.time) || a.number == null) continue;
        const merge = a.kind === 'pr-merge';
        if (!merge && (a.request || !['review', 'review-ok', 'review-changes'].includes(a.kind) || low(nameOf(a.actor)) === low(nameOf(pr(a.number).user)))) continue;
        const who = of(merge && 'mergedBy' in a ? a.mergedBy : a.actor);
        if (who) add(merge ? who.merged : who.reviewed, a.number, a.time, a.url);
      }
    }
    const size = (p) => p.commits.length + p.opened.length + p.merged.length + p.reviewed.length;
    const rows = [...people.values()].filter(size).sort((a, b) => size(b) - size(a) || (low(a.name) < low(b.name) ? -1 : 1));
    for (const p of rows) for (const list of [p.commits, p.opened, p.merged, p.reviewed]) list.sort((a, b) => b.time - a.time);
    return { since, now, from: from || null, repos: entries.length, people: rows };
  }

  /** Markdown de la reunión diaria: una sección por persona. `t`: { title, short, opened, merged, reviewed }. */
  function toMarkdownStandup(s, name, t, fmtDate = (ms) => new Date(ms).toISOString().slice(0, 10), none = '—') {
    const quiet = (x) => md(x).replace(/@/g, '@\u200b'); // pegado en un issue o en el chat del equipo, no avisa a nadie
    const link = (r, label) => (r.url && /^https?:\/\//.test(r.url) ? `[${label}](${mdUrl(r.url)})` : label);
    const where = (r) => (s.repos > 1 ? `${quiet(r.repo)}: ` : '');
    const cap = (list, f, more = '') => [...list.slice(0, LIST).map(f), ...(list.length > LIST ? [`${more}… +${list.length - LIST}`] : [])];
    const out = [`# ${quiet(`${t.title} · ${name}`)}`, '', `${fmtDate(s.since)} – ${fmtDate(s.now)}`];
    if (s.from) out.push('', `> ${t.short.replace('{date}', fmtDate(s.from))}`);
    if (!s.people.length) out.push('', none);
    for (const p of s.people) {
      out.push('', `## ${quiet(p.name)}`, '', ...cap(p.commits, (c) => `- ${where(c)}${link(c, c.sha.slice(0, 7))} ${quiet(c.title)}`.trimEnd(), '- '));
      for (const k of ['opened', 'merged', 'reviewed']) if (p[k].length) out.push(`- ${t[k]}: ${cap(p[k], (r) => `${where(r)}${link(r, `#${r.number}${r.title ? ` ${quiet(r.title)}` : ''}`)}`).join(', ')}`);
    }
    return out.join('\n') + '\n';
  }

  /** La lista corta de una sección por repo: sus filas y, si la semana trae más, cuántas faltan. */
  const shortList = (sec, f) => sec.rows.map(f).join(', ') + (sec.total > sec.rows.length ? ` … +${sec.total - sec.rows.length}` : '');

  /** Markdown del resumen de la organización: los totales y una sección por repo con actividad. */
  function toMarkdownOrg(o, owner, t, fmtDate = (ms) => new Date(ms).toISOString().slice(0, 10), none = '—') {
    const out = [`# ${md(t.head.replace('{repo}', owner))}`, '', `${fmtDate(o.since)} – ${fmtDate(o.now)}`, '', `- ${t.commits.replace('{n}', o.commits)}`];
    if (o.newcomers && t.newcomers) out.push(`- ${t.newcomers.replace('{n}', o.newcomers)}`);
    out.push(`- ${t.merged}: ${o.merged}`);
    if (o.mergers?.rows.length && t.mergers) out.push(`- ${t.mergers}: ${o.mergers.rows.map((r) => `${md(r.name)} (${r.prs})`).join(', ')}`);
    if (o.opened && t.opened) out.push(`- ${t.opened}: ${o.opened}`);
    if (o.opened && o.openers?.rows.length && t.openers) out.push(`- ${t.openers}: ${o.openers.rows.map((r) => `${md(r.name)} (${r.prs})`).join(', ')}`);
    if (o.closed && t.closed) out.push(`- ${t.closed}: ${o.closed}`);
    if (o.closed && o.closers?.rows.length && t.closers) out.push(`- ${t.closers}: ${o.closers.rows.map((r) => `${md(r.name)} (${r.issues})`).join(', ')}`);
    if (o.dropped && t.dropped) out.push(`- ${t.dropped}: ${o.dropped}`);
    out.push(`- ${t.releases}: ${o.releases}`);
    if (o.newBranches && t.newbranches) out.push(`- ${t.newbranches.replace('{n}', o.newBranches)}`);
    if (!o.rows.length) out.push('', none);
    for (const { repo, d } of o.rows) {
      out.push('', `## ${md(repo)}`, '', `- ${t.commits.replace('{n}', d.commits)}`);
      if (d.newcomers && t.newcomers) out.push(`- ${t.newcomers.replace('{n}', d.newcomers)}`);
      if (d.newBranches && t.newbranches) out.push(`- ${t.newbranches.replace('{n}', d.newBranches)}`);
      if (d.branch) out.push(`- ${t.branch}: \`${String(d.branch.name).replace(/`/g, "'")}\` (${d.branch.commits})`);
      if (d.merged.total) out.push(`- ${t.merged}: ${shortList(d.merged, (r) => (r.number ? `#${r.number}` : md(r.title)))}`);
      if (d.opened.total && t.opened) out.push(`- ${t.opened}: ${shortList(d.opened, (r) => (r.number ? `#${r.number}` : md(r.title)))}`);
      if (d.closed.total && t.closed) out.push(`- ${t.closed}: ${shortList(d.closed, (r) => (r.number ? `#${r.number}` : md(r.title)))}`);
      if (d.dropped.total && t.dropped) out.push(`- ${t.dropped}: ${shortList(d.dropped, (r) => (r.number ? `#${r.number}` : md(r.title)))}`);
      if (d.releases.total) out.push(`- ${t.releases}: ${d.releases.rows.map((r) => md(r.title)).join(', ')}`);
    }
    if (o.hidden) out.push('', `… +${o.hidden}`);
    return out.join('\n') + '\n';
  }

  /** `s` en líneas de hasta `max` caracteres, partidas en los espacios; una palabra más larga (o un texto sin espacios) se corta. */
  function wrap(s, max = 70) {
    const out = [''];
    for (let w of s.split(' ')) {
      if (out.at(-1) && out.at(-1).length + 1 + w.length <= max) out.push(`${out.pop()} ${w}`);
      else {
        for (; w.length > max; w = w.slice(max)) out.push(w.slice(0, max));
        out.push(w);
      }
    }
    return out.filter(Boolean);
  }

  /** Las líneas de la imagen del resumen: { text, kind } con kind 'title' | 'sub' | 'head' | 'row'.
      Cada texto va recortado para caber en el ancho de la imagen. */
  function imageLines(d, repo, t, fmtDate = (ms) => new Date(ms).toISOString().slice(0, 10), none = '—') {
    const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
    const cut = (s) => (s.length > 70 ? s.slice(0, 69) + '…' : s);
    const L = [{ text: cut(flat(t.head.replace('{repo}', repo))), kind: 'title' }, { text: `${fmtDate(d.since)} – ${fmtDate(d.now)}`, kind: 'sub' }];
    if (d.from && t.short) for (const text of wrap(t.short.replace('{date}', fmtDate(d.from)))) L.push({ text, kind: 'sub' });
    L.push({ text: t.commits.replace('{n}', d.commits), kind: 'head' });
    if (d.commits && t.perday) for (const text of wrap(t.perday.replace('{n}', d.perDay.join(' · ')))) L.push({ text, kind: 'row' }); // 30 días no caben en una línea
    if (d.newcomers && t.newcomers) L.push({ text: cut(t.newcomers.replace('{n}', d.newcomers)), kind: 'row' });
    if (d.newBranches && t.newbranches) L.push({ text: cut(t.newbranches.replace('{n}', d.newBranches)), kind: 'row' });
    if (d.newStars && t.newstars) L.push({ text: cut(t.newstars.replace('{n}', d.newStars)), kind: 'row' });
    if (d.newForks && t.newforks) L.push({ text: cut(t.newforks.replace('{n}', d.newForks)), kind: 'row' });
    if (d.branch) L.push({ text: cut(`${t.branch}: ${flat(d.branch.name)} (${d.branch.commits})`), kind: 'row' });
    const section = (label, total, rows) => {
      L.push({ text: `${label} (${total})`, kind: 'head' });
      if (rows.length) for (const r of rows.slice(0, 5)) L.push({ text: cut(r), kind: 'row' });
      else L.push({ text: none, kind: 'row' });
    };
    section(t.merged, d.merged.total, d.merged.rows.map((r) => `${r.number ? `#${r.number} ` : ''}${flat(r.title)}`));
    if (d.mergers?.rows.length && t.mergers) L.push({ text: cut(`${t.mergers}: ${d.mergers.rows.map((r) => `${flat(r.name)} (${r.prs})`).join(' · ')}`), kind: 'row' });
    if (d.opened?.total) section(t.opened, d.opened.total, d.opened.rows.map((r) => `${r.number ? `#${r.number} ` : ''}${flat(r.title)}`));
    if (d.opened?.total && d.openers?.rows.length && t.openers) L.push({ text: cut(`${t.openers}: ${d.openers.rows.map((r) => `${flat(r.name)} (${r.prs})`).join(' · ')}`), kind: 'row' });
    if (d.closed?.total) section(t.closed, d.closed.total, d.closed.rows.map((r) => `${r.number ? `#${r.number} ` : ''}${flat(r.title)}`));
    if (d.closed?.total && d.closers?.rows.length && t.closers) L.push({ text: cut(`${t.closers}: ${d.closers.rows.map((r) => `${flat(r.name)} (${r.issues})`).join(' · ')}`), kind: 'row' });
    if (d.dropped?.total && t.dropped) section(t.dropped, d.dropped.total, d.dropped.rows.map((r) => `${r.number ? `#${r.number} ` : ''}${flat(r.title)}`));
    section(t.releases, d.releases.total, d.releases.rows.map((r) => flat(r.title)));
    if (d.tags?.total) section(t.tags, d.tags.total, d.tags.rows.map((r) => flat(r.name)));
    section(t.people, d.people.total, d.people.rows.map((r) => `${flat(r.name)}: ${r.commits}`));
    return L;
  }

  /** Las líneas de la imagen del resumen de la organización: los totales y, por repo con actividad, su
      nombre y sus cifras (hasta ORG_IMAGE_REPOS repos; el resto se cuenta en una última fila). */
  function imageLinesOrg(o, owner, t, fmtDate = (ms) => new Date(ms).toISOString().slice(0, 10), none = '—') {
    const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
    const cut = (s) => (s.length > 70 ? s.slice(0, 69) + '…' : s);
    const L = [{ text: cut(flat(t.head.replace('{repo}', owner))), kind: 'title' }, { text: `${fmtDate(o.since)} – ${fmtDate(o.now)}`, kind: 'sub' }];
    L.push({ text: t.commits.replace('{n}', o.commits), kind: 'head' });
    if (o.newcomers && t.newcomers) L.push({ text: cut(t.newcomers.replace('{n}', o.newcomers)), kind: 'row' });
    L.push({ text: `${t.merged}: ${o.merged}`, kind: 'row' });
    if (o.mergers?.rows.length && t.mergers) L.push({ text: cut(`${t.mergers}: ${o.mergers.rows.map((r) => `${flat(r.name)} (${r.prs})`).join(' · ')}`), kind: 'row' });
    if (o.opened && t.opened) L.push({ text: cut(`${t.opened}: ${o.opened}`), kind: 'row' });
    if (o.opened && o.openers?.rows.length && t.openers) L.push({ text: cut(`${t.openers}: ${o.openers.rows.map((r) => `${flat(r.name)} (${r.prs})`).join(' · ')}`), kind: 'row' });
    if (o.closed && t.closed) L.push({ text: cut(`${t.closed}: ${o.closed}`), kind: 'row' });
    if (o.closed && o.closers?.rows.length && t.closers) L.push({ text: cut(`${t.closers}: ${o.closers.rows.map((r) => `${flat(r.name)} (${r.issues})`).join(' · ')}`), kind: 'row' });
    if (o.dropped && t.dropped) L.push({ text: cut(`${t.dropped}: ${o.dropped}`), kind: 'row' });
    L.push({ text: `${t.releases}: ${o.releases}`, kind: 'row' });
    if (o.newBranches && t.newbranches) L.push({ text: cut(t.newbranches.replace('{n}', o.newBranches)), kind: 'row' });
    if (!o.rows.length) L.push({ text: none, kind: 'row' });
    for (const { repo, d } of o.rows.slice(0, ORG_IMAGE_REPOS)) {
      L.push({ text: cut(flat(repo)), kind: 'head' });
      const parts = [t.commits.replace('{n}', d.commits)];
      if (d.newcomers && t.newcomers) parts.push(t.newcomers.replace('{n}', d.newcomers));
      if (d.newBranches && t.newbranches) parts.push(t.newbranches.replace('{n}', d.newBranches));
      if (d.branch) parts.push(`${t.branch}: ${flat(d.branch.name)} (${d.branch.commits})`);
      if (d.merged.total) parts.push(`${t.merged}: ${shortList(d.merged, (r) => (r.number ? `#${r.number}` : flat(r.title)))}`);
      if (d.opened.total && t.opened) parts.push(`${t.opened}: ${shortList(d.opened, (r) => (r.number ? `#${r.number}` : flat(r.title)))}`);
      if (d.closed.total && t.closed) parts.push(`${t.closed}: ${shortList(d.closed, (r) => (r.number ? `#${r.number}` : flat(r.title)))}`);
      if (d.dropped.total && t.dropped) parts.push(`${t.dropped}: ${shortList(d.dropped, (r) => (r.number ? `#${r.number}` : flat(r.title)))}`);
      if (d.releases.total) parts.push(`${t.releases}: ${d.releases.rows.map((r) => flat(r.title)).join(', ')}`);
      L.push({ text: cut(parts.join(' · ')), kind: 'row' });
    }
    const more = o.hidden + Math.max(0, o.rows.length - ORG_IMAGE_REPOS);
    if (more) L.push({ text: `… +${more}`, kind: 'row' });
    return L;
  }

  const SIZE = { title: 34, sub: 20, head: 24, row: 20 };
  const GAP = { title: 14, sub: 22, head: 10, row: 6 };
  const W = 1200;
  const PAD = 56;

  /** Dibuja el resumen en un canvas nuevo y lo devuelve. `colors`: { bg, fg, dim, accent } ya resueltos
      para el canvas. Con el texto escrito de derecha a izquierda, la imagen se alinea a la derecha. */
  function toCanvas(doc, d, repo, t, fmtDate, none, colors, rtl = false) {
    return drawLines(doc, imageLines(d, repo, t, fmtDate, none), colors, rtl);
  }

  /** Lo mismo para el resumen de la organización. */
  function toCanvasOrg(doc, o, owner, t, fmtDate, none, colors, rtl = false) {
    return drawLines(doc, imageLinesOrg(o, owner, t, fmtDate, none), colors, rtl);
  }

  function drawLines(doc, lines, colors, rtl) {
    const height = PAD * 2 + lines.reduce((n, l) => n + SIZE[l.kind] + GAP[l.kind] + (l.kind === 'head' ? 8 : 0), 0);
    const canvas = doc.createElement('canvas');
    canvas.width = W;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = colors.bg;
    ctx.fillRect(0, 0, W, height);
    ctx.fillStyle = colors.accent;
    ctx.fillRect(rtl ? W - 10 : 0, 0, 10, height);
    ctx.direction = rtl ? 'rtl' : 'ltr';
    ctx.textAlign = rtl ? 'right' : 'left';
    ctx.textBaseline = 'top';
    const x = rtl ? W - PAD : PAD;
    let y = PAD;
    for (const l of lines) {
      if (l.kind === 'head') y += 8;
      ctx.font = `${l.kind === 'row' || l.kind === 'sub' ? '400' : '700'} ${SIZE[l.kind]}px system-ui, sans-serif`;
      ctx.fillStyle = l.kind === 'head' ? colors.accent : l.kind === 'sub' ? colors.dim : colors.fg;
      ctx.fillText(l.text, x, y);
      y += SIZE[l.kind] + GAP[l.kind];
    }
    return canvas;
  }

  /* ---------- borrador de notas de la versión: lo fusionado en la rama por defecto desde su último tag ---------- */

  const NOTES_MAX = 200; // PRs que se listan en el borrador (el total se dice igual)

  /** Los commits cargados que alcanza `sha` (él incluido), siguiendo a todos los padres. */
  function reach(commits, sha) {
    const set = new Set();
    const stack = [sha];
    while (stack.length) {
      const s = stack.pop();
      if (set.has(s)) continue;
      const c = commits.get(s);
      if (!c) continue;
      set.add(s);
      for (const p of c.parents || []) stack.push(p);
    }
    return set;
  }

  /** Como SemVer: «v1» va después de «v1-rc.2» (la misma versión sin sufijo es la publicada). */
  const byVersion = (a, b) => {
    const cmp = (x, y) => String(x).localeCompare(String(y), 'en', { numeric: true });
    const core = (v) => String(v).replace(/^(.*\d)-(?!v?\d)[\w.-]+$/, '$1');
    return cmp(core(a), core(b)) || (core(a) === String(a)) - (core(b) === String(b)) || cmp(a, b);
  };
  const whoOf = (p) => (p?.login ? { name: String(p.login), at: true } : p?.name ? { name: String(p.name), at: false } : null);

  /* Conventional Commits 1.0.0 (ítem 257): «tipo(alcance)!: descripción». La especificación define `feat` y `fix`; los
     demás son los de la convención de Angular. Cada tipo va a una sección de Keep a Changelog 1.1.0; los que rompen
     (con `!`) van arriba, y lo que no es de ninguna, a «otros». */
  const CC = /^([a-z]+)(?:\(([^()\n]{1,40})\))?(!)?:\s+(\S.*)$/i;
  const CC_SECTION = { feat: 'added', fix: 'fixed', perf: 'changed', refactor: 'changed', revert: 'changed', style: 'changed', docs: 'other', test: 'other', tests: 'other', build: 'other', ci: 'other', chore: 'other', deps: 'other' };
  const CC_ORDER = ['breaking', 'added', 'changed', 'fixed', 'other'];
  /** El tipo de un título que sigue la convención → { section, scope, text }, o null. Un tipo que no es de la lista no
      cuenta (un «Nota: algo» no es un commit convencional). */
  function conventional(title) {
    const t = String(title || '').trim();
    if (/^Revert ".+"$/.test(t)) return { section: 'changed', scope: null, text: t }; // el título que pone GitHub al revertir un PR
    const m = CC.exec(t);
    if (!m) return null;
    const type = m[1].toLowerCase();
    if (!(type in CC_SECTION)) return null;
    return { section: m[3] ? 'breaking' : CC_SECTION[type], scope: m[2] ? m[2].trim() : null, text: m[4].trim() };
  }

  /** Los PRs en secciones si la mayoría (y al menos uno) sigue la convención; si no, null y el borrador sale como antes. */
  function sections(rows) {
    const parsed = rows.map((r) => ({ r, cc: conventional(r.title) }));
    const hits = parsed.filter((x) => x.cc).length;
    if (hits * 2 <= rows.length) return null; // la mayoría: más de la mitad
    const by = new Map(CC_ORDER.map((k) => [k, []]));
    for (const { r, cc } of parsed) by.get(cc ? cc.section : 'other').push(cc ? { ...r, title: cc.scope ? `${cc.scope}: ${cc.text}` : cc.text } : r);
    return CC_ORDER.filter((k) => by.get(k).length).map((key) => ({ key, rows: by.get(key) }));
  }

  /** Lo que tiene la rama por defecto y no su último tag (el del commit más nuevo que alcanza su punta), con lo ya cargado:
      `range` son esos commits. Sin tags, todo. null si la rama no está cargada. */
  function sinceTag(data) {
    const branch = data.repo?.defaultBranch;
    const tip = branch && data.branches?.get(branch)?.sha;
    if (!tip || !data.commits.has(tip)) return null;
    const all = reach(data.commits, tip);

    let tag = null;
    for (const [sha, names] of data.tags || []) {
      if (!all.has(sha) || !names?.length) continue;
      const time = at(data.commits.get(sha).date);
      const name = [...names].map(String).sort(byVersion).pop();
      if (!tag || time > tag.time || (time === tag.time && byVersion(name, tag.name) > 0)) tag = { name, sha, time };
    }
    const before = tag ? reach(data.commits, tag.sha) : new Set();
    const range = [...all].filter((s) => !before.has(s)).map((s) => data.commits.get(s));
    return { branch, tip, all, tag, before, range };
  }

  /** En qué versión salió un commit (ítem 324), con lo ya cargado: el tag del commit más viejo que lo incluye (en un mismo commit, la
      versión más alta), como `git describe --contains`. `{ tag }`; `{ tag: null }` si ninguno de los cargados lo incluye; y null si no
      se puede saber: no hay tags a la vista, el commit no está cargado, a la historia de un tag anterior le falta un tramo más nuevo que
      él, por el que podría llegar, o hay tags sin cargar y el que lo incluye es el más viejo de los que se ven (o no hay ninguno). */
  function releasedIn(data, sha) {
    const c = data.commits.get(sha);
    const all = [...(data.tags || [])].map(([s, names]) => [s, (names || []).map(String)]).filter(([, names]) => names.length);
    // «latest» o «nightly» se mueven y no dicen una versión: cuentan solo si ninguno lleva un número
    const numbered = all.map(([s, names]) => [s, names.filter((n) => /\d/.test(n))]).filter(([, names]) => names.length);
    const tags = (numbered.length ? numbered : all).filter(([s]) => data.commits.has(s)).map(([s, names]) => ({ sha: s, name: names.sort(byVersion).pop(), time: at(data.commits.get(s).date) }));
    if (!c || !tags.length) return null;
    const kids = new Map();
    for (const x of data.commits.values()) for (const p of x.parents || []) kids.has(p) ? kids.get(p).push(x.sha) : kids.set(p, [x.sha]);
    const after = new Set([sha]);
    for (const s of after) for (const k of kids.get(s) || []) after.add(k); // un Set se recorre con lo que se le suma
    let best = null;
    for (const t of tags) if (after.has(t.sha) && (!best || t.time < best.time || (t.time === best.time && byVersion(t.name, best.name) < 0))) best = t;
    const older = tags.filter((t) => !best || t.time < best.time);
    if (best ? !older.length && (data.tagsMore || all.some(([s]) => !data.commits.has(s))) : data.tagsMore) return null;
    const seen = new Set(older.map((t) => t.sha));
    for (const s of seen) for (const p of data.commits.get(s).parents || []) {
      if (data.commits.has(p)) seen.add(p);
      else if (at(data.commits.get(s).date) >= at(c.date)) return null;
    }
    return { tag: best ? best.name : null };
  }

  /** Qué versión sigue (ítem 319): Conventional Commits 1.0.0 empareja `fix` con PATCH, `feat` con MINOR y lo que rompe (con `!`
      o el pie «BREAKING CHANGE:») con MAJOR; los demás tipos no cambian la versión. Antes de 1.0.0 lo que rompe sube el número
      del medio: ahí SemVer no promete nada y pasar a 1.0.0 lo decide una persona. `{ tag, breaking, feat, fix }`, o null si el último
      tag no es una versión de tres números (con `v` o sin ella), si la mayoría de los commits no sigue la convención (los
      merges sin tipo no cuentan), si ninguno pide versión o si esa ya está publicada en otra rama. */
  function nextVersion(tag, commits, taken) {
    const v = /^(v?)(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/i.exec(tag);
    if (!v) return null;
    const n = { breaking: 0, feat: 0, fix: 0 };
    let follow = 0;
    let rest = 0;
    for (const c of commits) {
      const message = String(c.message || '');
      const title = message.trim().split('\n')[0].trim();
      const breaks = !!c.breaking || /^BREAKING[ -]CHANGE: *\S/m.test(message);
      const cc = conventional(title);
      if (cc || breaks) follow++;
      else if ((c.parents || []).length < 2) rest++;
      const type = CC.exec(title)?.[1].toLowerCase();
      if (breaks || cc?.section === 'breaking') n.breaking++;
      else if (type === 'feat' || type === 'fix') n[type]++;
    }
    if (follow <= rest || !(n.breaking + n.feat + n.fix)) return null;
    const [major, minor, patch] = v.slice(2).map(Number);
    const up = n.breaking && major ? [major + 1, 0, 0] : n.breaking || n.feat ? [major, minor + 1, 0] : [major, minor, patch + 1];
    const next = v[1] + up.join('.');
    return taken.has(up.join('.')) ? null : { tag: next, ...n };
  }

  /** Lo que falta publicar (ítem 284): cuántos commits lleva la rama por defecto desde su último tag, y de cuándo es el más viejo.
      `partial`: la cuenta puede no ser exacta, porque a alguno le falta un padre por cargar, o porque la historia del tag está
      cortada y entre ellos hay uno más viejo que él, que quizá ya estaba publicado. `next`: la versión que sigue (nextVersion). null sin un tag en la historia cargada. */
  function unreleased(data) {
    const s = sinceTag(data);
    if (!s?.tag) return null;
    const times = s.range.map((c) => at(c.date)).filter(Boolean);
    const cut = (c) => (c.parents || []).some((p) => !data.commits.has(p));
    return {
      branch: s.branch,
      tag: s.tag,
      commits: s.range.length,
      next: nextVersion(s.tag.name, s.range, new Set([...data.tags.values()].flat().map((t) => String(t).replace(/^v/i, '')))),
      oldest: times.length ? times.reduce((a, b) => Math.min(a, b)) : null,
      partial: s.range.some(cut) || (times.some((x) => x < s.tag.time) && [...s.before].some((sha) => cut(data.commits.get(sha)))),
    };
  }

  /** Lo que falta publicar, para comparar repos (ítem 303): como `unreleased`, pero si el repo tiene tags y ninguno está en
      la historia cargada (el último quedó más atrás) son al menos todos sus commits cargados, con `tag` nulo. null sin tags. */
  function pending(data) {
    const known = unreleased(data);
    if (known) return known;
    const s = sinceTag(data);
    if (!s || ![...(data.tags || [])].some(([, names]) => names?.length)) return null;
    return { branch: s.branch, tag: null, commits: s.all.size, oldest: null, partial: true };
  }

  /** El borrador de notas de la versión, con lo ya cargado y sin consultas: el último tag de la rama por defecto
      (el del commit más nuevo que alcanza su punta; en un mismo commit, la versión más alta), los PRs fusionados en
      ella después (de sus commits: «Merge pull request #N» y «Título (#N)»; y de la actividad «PR fusionado» en esa
      rama, por su commit o, sin él, por la fecha), cada uno una vez, y quienes contribuyeron (los autores de los
      commits de la versión y de sus PRs), cada quien una vez aunque firme commits sin su cuenta. Sin tags, todo lo cargado. null si la rama por defecto no está cargada. */
  function releaseNotes(data, acts = [], text = (x) => x) {
    const since = sinceTag(data);
    if (!since) return null;
    const { branch, tip, all, tag, before, range } = since;
    // los PRs salen de los mensajes del primer padre (los commits que llegaron a la rama): «(#N)» en un commit de dentro
    // de un PR puede ser un issue
    const line = [];
    for (let c = data.commits.get(tip); c && !before.has(c.sha) && line.length <= data.commits.size; c = data.commits.get(c.parents?.[0])) line.push(c);
    const prNum = (c) => {
      const head = String(c.message || '').split('\n')[0];
      const m = /^Merge pull request #(\d+) from /.exec(head) || /\(#(\d+)\)\s*$/.exec(head);
      return m ? +m[1] : null;
    };
    const older = new Set(); // PRs que ya están en el tag: no vuelven aunque la actividad los vea fusionarse después
    for (const sha of before) {
      const n = prNum(data.commits.get(sha));
      if (n != null) older.add(n);
    }

    // un nombre sin cuenta es la cuenta cuyos commits cargados firma ese mismo nombre, si es una sola (dos «Ana López» con cuenta
    // no se juntan; una que firma sin cuenta y se llama igual que la única con cuenta, sí: es el borrador, se revisa antes de publicarlo)
    const accounts = new Map();
    for (const { author } of data.commits.values()) {
      if (!author?.login || !author.name) continue;
      const key = String(author.name).trim().toLowerCase();
      accounts.set(key, accounts.has(key) && accounts.get(key) !== author.login ? null : author.login);
    }
    const personOf = (p) => {
      const login = !p?.login && p?.name ? accounts.get(String(p.name).trim().toLowerCase()) : null;
      return whoOf(login ? { login } : p);
    };

    const prs = new Map(); // número -> { number, title, who, author, url, time }
    for (const c of line) {
      const [head, ...rest] = String(c.message || '').split('\n');
      let m = /^Merge pull request #(\d+) from (\S+)/.exec(head);
      if (m) {
        const tipAuthor = c.parents?.[1] && data.commits.get(c.parents[1])?.author;
        const body = rest.map((l) => l.trim()).find(Boolean);
        prs.set(+m[1], { number: +m[1], title: body || m[2], who: personOf(tipAuthor), url: null, time: at(c.date) });
        continue;
      }
      m = /^(.*\S)\s+\(#(\d+)\)\s*$/.exec(head);
      if (m && !prs.has(+m[2])) prs.set(+m[2], { number: +m[2], title: m[1], who: personOf(c.author), url: null, time: at(c.date) });
    }

    const opener = new Map(); // número -> la actividad «PR abierto» más vieja (quien lo abrió)
    for (const a of acts) {
      if (a.kind !== 'pr-open' || a.number == null || !a.actor) continue;
      const prev = opener.get(a.number);
      if (!prev || a.time < prev.time) opener.set(a.number, a);
    }
    const seen = new Set();
    for (const a of acts) {
      if (a.kind !== 'pr-merge' || a.number == null || a.branch !== branch || seen.has(a.id ?? a)) continue;
      seen.add(a.id ?? a);
      const known = a.sha && data.commits.has(a.sha);
      if (known ? !all.has(a.sha) || before.has(a.sha) : older.has(a.number) || (tag && !(at(a.time) > tag.time))) continue; // de antes del tag, o de otra historia
      const prev = prs.get(a.number);
      const title = text(a.detail) || prev?.title || text(a.title);
      const url = a.url && /^https?:\/\//.test(a.url) ? a.url : prev?.url || null;
      prs.set(a.number, { number: a.number, title, who: prev?.who || null, author: prev?.author || personOf(a.author), url, time: prev?.time || at(a.time) });
    }
    // el autor: el que dice la actividad; si no, quien abrió el PR; si no, el de sus commits (la punta del PR o el aplastado)
    for (const r of prs.values()) r.who = r.author || personOf(opener.get(r.number)?.actor) || r.who;

    const onGitHub = /^https:\/\/github\.com\//i.test(data.repo?.url || '');
    const people = new Map(); // nombre -> { name, at, commits }
    const add = (who, n) => {
      if (!who) return;
      const p = people.get(who.name) || { name: who.name, at: who.at, commits: 0 };
      p.commits += n;
      people.set(who.name, p);
    };
    // el autor y quienes firman con él (ítem 307): cada quien cuenta una vez los commits en que está
    for (const c of range) {
      const co = (GB.agents?.withOf(c) || []).map((p) => (onGitHub ? p : { name: p.name })); // esa cuenta es de github.com: en otro servicio puede ser de otra persona
      const who = [c.author, ...co].map(personOf).filter(Boolean);
      for (const p of new Map(who.map((x) => [x.name, x])).values()) add(p, 1);
    }
    const rows = [...prs.values()].sort((a, b) => b.time - a.time || b.number - a.number);
    for (const r of rows) add(r.who, 0);
    return {
      branch,
      tag,
      tagsOut: !tag && [...(data.tags || [])].some(([, names]) => names?.length), // hay tags cargados, pero ninguno en la historia cargada de la rama
      prs: { total: rows.length, rows: rows.slice(0, NOTES_MAX).map((r) => ({ number: r.number, title: String(r.title || ''), author: r.who?.name || null, at: !!r.who?.at, url: r.url, time: r.time })) },
      sections: sections(rows.slice(0, NOTES_MAX).map((r) => ({ number: r.number, title: String(r.title || ''), author: r.who?.name || null, at: !!r.who?.at, url: r.url, time: r.time }))), // ítem 257
      people: { total: people.size, rows: [...people.values()].sort((a, b) => b.commits - a.commits || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) },
    };
  }

  /** Markdown del borrador. `t`: { head, since, noTag, tagsOut, prs, people } ya traducidas, y las de las secciones
      (`breaking`, `added`, `changed`, `fixed`, `other`) si los PRs siguen Conventional Commits (ítem 257). */
  function toMarkdownNotes(n, repo, t, fmtDate = (ms) => new Date(ms).toISOString().slice(0, 10), none = '—') {
    const code = (s) => '`' + String(s).replace(/`/g, "'") + '`';
    // una @ de afuera (un título, un nombre sin cuenta) no avisa a nadie al pegar el borrador en GitHub
    const quiet = (s) => md(s).replace(/@/g, '@\u200b');
    const person = (name, isAt) => (isAt ? '@' + md(name) : quiet(name));
    const fill = (tpl, v) => String(tpl).replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m)); // de una pasada: lo que trae un tag no se vuelve a sustituir
    const out = [`# ${md(fill(t.head, { repo }))}`, ''];
    out.push(n.tag ? fill(t.since, { tag: md(n.tag.name), date: fmtDate(n.tag.time), branch: code(n.branch) }) : fill(n.tagsOut && t.tagsOut ? t.tagsOut : t.noTag, { branch: code(n.branch) }));
    out.push('', `## ${t.prs} (${n.prs.total})`, '');
    const link = (r, s) => (r.url && /^https?:\/\//.test(r.url) ? `[${s}](${mdUrl(r.url)})` : s);
    const row = (r) => `- ${link(r, `#${r.number} ${quiet(r.title)}`)}${r.author ? ` (${person(r.author, r.at)})` : ''}`;
    if (n.sections && n.sections.every((x) => t[x.key])) {
      n.sections.forEach((x, i) => {
        if (i) out.push('');
        out.push(`### ${t[x.key]} (${x.rows.length})`, '', ...x.rows.map(row));
      });
    } else if (n.prs.rows.length) for (const r of n.prs.rows) out.push(row(r));
    else out.push(none);
    // los que no entran: con secciones, en su línea aparte (dentro de la última parecería de ese tipo)
    if (n.prs.total > n.prs.rows.length) out.push(...(n.sections && n.sections.every((x) => t[x.key]) ? ['', `… +${n.prs.total - n.prs.rows.length}`] : [`- … +${n.prs.total - n.prs.rows.length}`]));
    out.push('', `## ${t.people} (${n.people.total})`, '');
    if (n.people.rows.length) for (const p of n.people.rows) out.push(`- ${person(p.name, p.at)} (${p.commits})`);
    else out.push(none);
    return out.join('\n') + '\n';
  }

  /** Los PRs abiertos de `data` como lista de Markdown con casilla (ítem 336), para pegar en el acta de una reunión o en un chat:
      del más viejo al más nuevo, como el .csv de la salud, con su número (enlazado si la forja dio la dirección), su título, quién lo
      abrió y en qué está. `state(p, data)` es prState de js/health.js y `label(key)`, el nombre de ese estado en el idioma de la
      página. Sin consultas. Devuelve { text, count }. */
  function pullsList(data, { state, label = (k) => k }) {
    const rows = [...(data?.pulls?.values() || [])].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || a.number - b.number);
    const lines = rows.map((p) => {
      const num = p.url && /^https?:\/\//.test(p.url) ? `[#${p.number}](${mdUrl(p.url)})` : `#${p.number}`;
      const who = p.user?.login || p.user?.name;
      return `- [ ] ${num} ${md(p.title)}${who ? ` — ${md(who)}` : ''} · ${md(label(state(p, data)))}`;
    });
    return { text: lines.length ? lines.join('\n') + '\n' : '', count: rows.length };
  }

  GB.digest = { compute, toMarkdown, computeOrg, toMarkdownOrg, lastWorkday, standup, toMarkdownStandup, imageLines, imageLinesOrg, toCanvas, toCanvasOrg, releaseNotes, unreleased, pending, releasedIn, toMarkdownNotes, conventional, pullsList };
})(window.GB);
