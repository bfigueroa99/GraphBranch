/* GraphBranch — feed de actividad y alertas: lista filtrable, avisos emergentes,
   sonido opcional, notificaciones del sistema y contador en la pestaña. Con varios repos
   seguidos, junta la actividad de todos y cada elemento dice de qué repo es. */
(function (GB) {
  'use strict';
  const { U, i18n } = GB;
  const { t } = i18n;

  const ICONS = {
    commit: '<circle cx="8" cy="8" r="2.6"/><path d="M1.5 8h3.9M10.6 8h3.9"/>',
    merge: '<circle cx="4.5" cy="3.5" r="1.8"/><circle cx="4.5" cy="12.5" r="1.8"/><circle cx="11.5" cy="8.5" r="1.8"/><path d="M4.5 5.3v5.4M4.5 5.3c0 2.6 2.2 3.2 5.2 3.2"/>',
    branch: '<circle cx="4.5" cy="3.5" r="1.8"/><circle cx="4.5" cy="12.5" r="1.8"/><circle cx="11.5" cy="4.5" r="1.8"/><path d="M4.5 5.3v5.4M11.5 6.3c0 3-3 3.2-7 4.4"/>',
    force: '<path d="M9.2 1.5 3.6 9h4.1l-1 5.5L12.4 7H8.3z"/>',
    pr: '<circle cx="4.5" cy="3.5" r="1.8"/><circle cx="4.5" cy="12.5" r="1.8"/><circle cx="11.5" cy="12.5" r="1.8"/><path d="M4.5 5.3v5.4M11.5 10.7V6.5a2 2 0 0 0-2-2H7.4M9 2.9 7.4 4.5 9 6.1"/>',
    prClosed: '<circle cx="4.5" cy="3.5" r="1.8"/><circle cx="4.5" cy="12.5" r="1.8"/><circle cx="11.5" cy="12.5" r="1.8"/><path d="M4.5 5.3v5.4M11.5 10.7V8M9.8 2.3l3.4 3.4M13.2 2.3 9.8 5.7"/>',
    trash: '<path d="M2.8 4.5h10.4M6.3 4.5V2.8h3.4v1.7M4.3 4.5l.7 8.7h6l.7-8.7"/>',
    issue: '<circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="1.3"/>',
    issueClosed: '<circle cx="8" cy="8" r="6"/><path d="m5.3 8.2 1.9 1.9 3.6-3.8"/>',
    comment: '<path d="M2.5 3h11v7.3H8l-3.2 2.7v-2.7H2.5z"/>',
    review: '<path d="M1.5 8s2.4-4.6 6.5-4.6S14.5 8 14.5 8s-2.4 4.6-6.5 4.6S1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.9"/>',
    star: '<path d="m8 1.8 1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z"/>',
    fork: '<circle cx="4" cy="3" r="1.6"/><circle cx="12" cy="3" r="1.6"/><circle cx="8" cy="13" r="1.6"/><path d="M4 4.6v.9c0 1.4 1 2.4 2.4 2.4h3.2c1.4 0 2.4-1 2.4-2.4v-.9M8 7.9v3.5"/>',
    tag: '<path d="M2.2 2.2h5.4l6.2 6.2-5.4 5.4-6.2-6.2z"/><circle cx="5.2" cy="5.2" r="0.9"/>',
    dot: '<circle cx="8" cy="8" r="3"/>',
    link: '<path d="M6.5 3.5h-3v9h9v-3M9.5 2.5h4v4M13.5 2.5 7.5 8.5"/>',
    close: '<path d="m4 4 8 8M12 4l-8 8"/>',
    trophy: '<path d="M5 2.5h6v3.4a3 3 0 0 1-6 0zM5 3.6H2.7v.9a2.3 2.3 0 0 0 2.6 2.3M11 3.6h2.3v.9a2.3 2.3 0 0 1-2.6 2.3M8 8.9v2.2M5.6 13.5h4.8"/>',
  };
  const icon = (name, cls = '') =>
    `<svg class="ico ${cls}" viewBox="0 0 16 16" aria-hidden="true" focusable="false">${ICONS[name] || ICONS.dot}</svg>`;

  const KINDS = {
    push: { cat: 'commits', sev: 'info', icon: 'commit' },
    merge: { cat: 'commits', sev: 'good', icon: 'merge' },
    force: { cat: 'commits', sev: 'warn', icon: 'force' },
    'branch-create': { cat: 'branches', sev: 'info', icon: 'branch' },
    'branch-rename': { cat: 'branches', sev: 'info', icon: 'branch' }, // solo la práctica (branch -m): las fuentes reales no lo saben
    'branch-delete': { cat: 'branches', sev: 'info', icon: 'trash' },
    'branch-delete-unmerged': { cat: 'branches', sev: 'warn', icon: 'trash' },
    'pr-open': { cat: 'prs', sev: 'info', icon: 'pr' },
    'pr-merge': { cat: 'prs', sev: 'good', icon: 'merge' },
    'pr-close': { cat: 'prs', sev: 'info', icon: 'prClosed' },
    'ci-fail': { cat: 'commits', sev: 'bad', icon: 'close' }, // la rama por defecto pasó a rojo
    review: { cat: 'prs', sev: 'info', icon: 'review' },
    'review-ok': { cat: 'prs', sev: 'good', icon: 'review' },
    'review-changes': { cat: 'prs', sev: 'warn', icon: 'review' },
    'issue-open': { cat: 'issues', sev: 'info', icon: 'issue' },
    'issue-close': { cat: 'issues', sev: 'good', icon: 'issueClosed' },
    comment: { cat: 'issues', sev: 'info', icon: 'comment' },
    release: { cat: 'other', sev: 'good', icon: 'tag' },
    tag: { cat: 'other', sev: 'info', icon: 'tag' },
    star: { cat: 'other', sev: 'info', icon: 'star' },
    fork: { cat: 'other', sev: 'info', icon: 'fork' },
    other: { cat: 'other', sev: 'info', icon: 'dot' },
    achievement: { cat: 'other', sev: 'good', icon: 'trophy' }, // logros del repo (ver game.js): solo como aviso
  };
  const CATS = ['commits', 'branches', 'prs', 'issues', 'other'];
  const SEV_RANK = { bad: 3, warn: 2, good: 1, info: 0 };
  const PER_REPO = 300; // elementos que se guardan de cada repo…
  const MAX_ITEMS = 1000; // …y en total, sumando todos los que se siguen
  const meta = (a) => KINDS[a.kind] || KINDS.other;
  const kindLabel = (a) => t('kind.' + (KINDS[a.kind] ? a.kind : 'other'));
  /* titulo y detalle pueden ser texto de GitHub o mensajes diferidos (i18n.msg): se traducen al mostrar */
  const titleOf = (a) => i18n.text(a.title);
  const detailOf = (a) => i18n.text(a.detail);

  class Feed {
    constructor({ list, empty, chips, toasts, count, onSelect, panOf, onLive, onAlert, commandOf, quiet = () => false }) {
      this.list = list;
      this.empty = empty;
      this.chipsEl = chips;
      this.toastsEl = toasts;
      this.countEl = count;
      this.onSelect = onSelect;
      this.onAlert = onAlert; // los avisos que pasan los filtros, los más graves primero (la voz: js/voice.js)
      this.commandOf = commandOf; // el comando de git que dice qué cambió un push forzado (ítem 371), o ''
      this.quiet = quiet; // en las horas sin avisos (ítem 305): ni sonido, ni voz, ni notificaciones del sistema; el panel, el globo en la página y la cuenta del título siguen
      this.onLive = onLive; // llegó actividad en vivo (cuántas): el panel plegado la cuenta
      this.items = [];
      this.els = new Map();
      this.multi = false; // se siguen varios repos: cada elemento lleva el nombre del suyo
      this.filters = new Set(U.store.get('filters', CATS));
      this.sound = !!U.store.get('sound', false);
      this.notifySupported = typeof window.Notification === 'function';
      this.notify = this.notifySupported && U.store.get('notify', false) && Notification.permission === 'granted';
      this.unread = 0;
      this.badge = null; // lo último que se puso en el ícono de la app (null: nada todavía)
      this.baseTitle = document.title;
      this.synth = new GB.Synth();
      this.panOf = panOf; // lado de la pantalla de cada actividad, para el sonido
      this.renderChips();
      // el panel vacío ya en el idioma de la página: sin esto quedaba el texto de index.html, en inglés, hasta la
      // primera actividad (en un repo sin actividad reciente, para siempre; también en el modo TV)
      this.render();
      setInterval(() => this.refreshTimes(), 20000);
      this.updateBadge();
      window.addEventListener('pagehide', () => {
        if (this.badge) navigator.clearAppBadge().catch(() => {}); // cerrada con la cuenta puesta, nadie más la borraría
        this.badge = null;
      });
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
          this.unread = 0;
          this.badge = null; // el ícono es de toda la app: se borra aunque la cuenta la haya puesto otra ventana
          this.updateTitle();
        }
      });
    }

    /* ---------- datos ---------- */

    clear() {
      this.items = [];
      this.els.clear();
      this.list.textContent = '';
      this.toastsEl.textContent = '';
      this.unread = 0;
      this.updateTitle();
      this.render();
    }

    add(acts, { live }) {
      const known = new Set(this.items.map((a) => a.id));
      const fresh = acts.filter((a) => {
        if (!a || known.has(a.id)) return false;
        known.add(a.id);
        return true;
      });
      if (!fresh.length) return;
      const now = Date.now();
      for (const a of fresh) {
        a.live = live;
        a.addedAt = now;
      }
      const per = new Map();
      this.items = [...fresh, ...this.items]
        .sort((a, b) => b.time - a.time)
        .filter((a) => {
          const n = (per.get(a.repo) || 0) + 1;
          per.set(a.repo, n);
          return n <= PER_REPO;
        })
        .slice(0, MAX_ITEMS);
      this.forget();
      this.render();
      if (live) {
        this.alert(fresh);
        this.onLive?.(fresh.length);
      }
    }

    /** Se dejó de seguir un repo: fuera su actividad. */
    drop(repo) {
      const before = this.items.length;
      this.items = this.items.filter((a) => a.repo !== repo);
      if (this.items.length === before) return;
      this.forget();
      this.render();
    }

    /** Quita de la lista los elementos que ya no están entre los guardados. */
    forget() {
      const keep = new Set(this.items.map((a) => a.id));
      for (const id of [...this.els.keys()]) if (!keep.has(id)) (this.els.get(id).remove(), this.els.delete(id));
    }

    /** Actividad de un repo (`repo`: su clave); sin clave, la de todos. */
    itemsOf(repo) {
      return repo == null ? this.items : this.items.filter((a) => a.repo === repo);
    }

    lastTime(repo) {
      return this.itemsOf(repo)[0]?.time || null;
    }

    /** Con más de un repo a la vista, cada elemento y cada aviso dicen de cuál es. */
    setMulti(on) {
      if (this.multi === on) return;
      this.multi = on;
      this.relocalize();
    }

    /** Nombre del repo de una actividad, si hace falta mostrarlo. */
    repoOf(a) {
      return this.multi && a.repoName ? a.repoName : '';
    }

    /* ---------- lista ---------- */

    renderChips() {
      this.drawChips();
      this.chipsEl.addEventListener('click', (ev) => {
        const b = ev.target.closest('.chip');
        if (!b) return;
        const cat = b.dataset.cat;
        if (this.filters.has(cat)) this.filters.delete(cat);
        else this.filters.add(cat);
        b.setAttribute('aria-pressed', this.filters.has(cat));
        U.store.set('filters', [...this.filters]);
        this.render();
      });
    }

    drawChips() {
      this.chipsEl.innerHTML = CATS.map(
        (key) =>
          `<button type="button" class="chip cat-${key}" data-cat="${key}" aria-pressed="${this.filters.has(key)}">${U.esc(t('cat.' + key))}<span class="chip-n" data-n="${key}">0</span></button>`,
      ).join('');
    }

    /** Vuelve a dibujar todo con el idioma activo (los textos de cada actividad se arman al mostrarlos). */
    relocalize() {
      this.drawChips();
      this.els.clear();
      this.list.textContent = '';
      this.render();
    }

    render() {
      const counts = Object.fromEntries(CATS.map((k) => [k, 0]));
      for (const a of this.items) counts[meta(a).cat]++;
      for (const [k, n] of Object.entries(counts)) {
        const el = this.chipsEl.querySelector(`[data-n="${k}"]`);
        if (el) el.textContent = n;
      }
      const visible = this.items.filter((a) => this.filters.has(meta(a).cat));
      const sites = new Map(); // el sitio de Jira de cada repo se lee una vez por dibujado, no una por elemento
      const siteOf = (repo) => (sites.has(repo) ? sites : sites.set(repo, GB.jira?.siteFor(repo) || null)).get(repo);
      const shown = new Set();
      let prev = null;
      for (const a of visible) {
        let li = this.els.get(a.id);
        if (!li) {
          li = this.makeItem(a, siteOf(a.repo));
          this.els.set(a.id, li);
        }
        const want = prev ? prev.nextSibling : this.list.firstChild;
        if (want !== li) this.list.insertBefore(li, want);
        prev = li;
        shown.add(li);
      }
      for (const li of [...this.list.children]) if (!shown.has(li)) li.remove();
      this.empty.hidden = visible.length > 0;
      this.empty.textContent = this.items.length ? t('feed.emptyFiltered') : t('feed.empty');
      this.countEl.textContent = this.items.length ? U.fmtNum(this.items.length) : '';
    }

    /** La fila de una actividad. `where`: el sitio de Jira de su repo, o null. */
    makeItem(a, where) {
      const m = meta(a);
      const li = document.createElement('li');
      li.className = `act sev-${m.sev}${a.live ? ' fresh' : ''}`;
      const focusable = !!(a.sha || a.branch);
      const metaParts = [];
      if (a.actor) metaParts.push(`${U.avatarHTML(a.actor, 16)}<span>${U.esc(a.actor.login || a.actor.name || t('author.unknown'))}</span>`);
      if (a.ref || a.branch) metaParts.push(`<code>${U.esc(a.ref || a.branch)}</code>`);
      metaParts.push(`<time datetime="${new Date(a.time).toISOString()}" title="${U.esc(U.fmtDateTime(a.time))}" data-t="${a.time}">${U.timeAgo(a.time)}</time>`);
      const repo = this.repoOf(a);
      const inner = `
        <span class="act-icon">${icon(m.icon)}</span>
        <span class="act-body">
          <span class="act-kind">${U.esc(kindLabel(a))}${repo ? `<span class="act-repo"><bdi>${U.esc(repo)}</bdi></span>` : ''}</span>
          <span class="act-title">${U.esc(titleOf(a))}</span>
          ${detailOf(a) ? `<span class="act-detail">${U.esc(detailOf(a))}</span>` : ''}
          <span class="act-meta">${metaParts.join('<span class="sep" aria-hidden="true">·</span>')}</span>
        </span>`;
      // claves de Jira (ítem 244) del título, del detalle y de la rama, con el sitio de su repo: enlaces fuera del botón
      const jira = where ? GB.jira.links(GB.jira.keys(titleOf(a), detailOf(a), a.ref || a.branch), where, GB.jira.opens(where, t)) : '';
      const cmd = a.was ? this.commandOf?.(a) || '' : '';
      li.innerHTML =
        (focusable
          ? `<button type="button" class="act-main" title="${U.esc(t('feed.locate'))}">${inner}</button>`
          : `<div class="act-main">${inner}</div>`) +
        (jira ? `<span class="act-jira">${jira}</span>` : '') +
        (U.safeUrl(a.url) ? `<a class="act-link" href="${U.esc(U.safeUrl(a.url))}" target="_blank" rel="noopener" title="${U.esc(t('feed.openGithub'))}" aria-label="${U.esc(t('feed.openGithub'))}">${icon('link')}</a>` : '') +
        (cmd ? `<span class="act-copy"><button type="button">${i18n.html('tip.switch', { cmd: 'git range-diff' })}</button><span role="status"></span></span>` : '');
      li.querySelector('.act-copy button')?.addEventListener('click', async (ev) => {
        const note = ev.currentTarget.nextElementSibling;
        note.textContent = '';
        try {
          await navigator.clipboard.writeText(cmd);
          note.textContent = t('digest.copied');
        } catch {
          note.innerHTML = `<code dir="ltr">${U.esc(cmd)}</code>`; // sin permiso del portapapeles, para copiarlo a mano
        }
      });
      if (focusable) li.querySelector('.act-main').addEventListener('click', () => this.onSelect?.(a));
      if (a.live) setTimeout(() => li.classList.remove('fresh'), 6000);
      return li;
    }

    refreshTimes() {
      const now = Date.now();
      for (const el of this.list.querySelectorAll('time[data-t]')) el.textContent = U.timeAgo(Number(el.dataset.t), now);
    }

    /* ---------- alertas ---------- */

    alert(acts) {
      const ranked = [...acts].sort((a, b) => SEV_RANK[meta(b).sev] - SEV_RANK[meta(a).sev] || b.time - a.time);
      const loud = ranked.filter((a) => this.filters.has(meta(a).cat));
      const shown = loud.length > 3 ? loud.slice(0, 2) : loud;
      for (const a of [...shown].reverse()) this.toast(a);
      if (loud.length > 3) this.summaryToast(loud.length - 2);
      const quiet = this.quiet();
      if (loud.length && !quiet) this.onAlert?.(loud);
      if (this.sound && loud.length && !quiet) this.synth.play(loud, this.panOf);
      if (document.hidden) {
        this.unread += acts.length;
        this.updateTitle();
        if (this.notify && !quiet) this.systemNotify(ranked);
      }
    }

    toast(a) {
      const m = meta(a);
      const el = document.createElement('div');
      // sin rol propio: el contenedor ya es la región viva (anidadas, algunos lectores lo anuncian dos veces)
      el.className = `toast sev-${m.sev}${a.kind === 'achievement' ? ' toast-ach' : ''}`;
      el.innerHTML = `
        <button type="button" class="toast-main">
          <span class="act-icon">${icon(m.icon)}</span>
          <span class="toast-body">
            ${this.repoOf(a) ? `<span class="toast-repo"><bdi>${U.esc(this.repoOf(a))}</bdi></span>` : ''}
            <span class="act-kind">${U.esc(kindLabel(a))}</span>
            <span class="toast-title">${U.esc(titleOf(a))}</span>
            ${detailOf(a) ? `<span class="toast-detail">${U.esc(U.truncate(detailOf(a), 120))}</span>` : ''}
          </span>
        </button>
        <button type="button" class="toast-close" aria-label="${U.esc(t('toast.close'))}">${icon('close')}</button>
        <span class="toast-timer" aria-hidden="true"></span>`;
      const ttl = m.sev === 'bad' ? 14000 : m.sev === 'warn' ? 10000 : 6000;
      el.style.setProperty('--ttl', ttl + 'ms');
      const close = () => {
        if (el.classList.contains('leaving')) return;
        // si tenía el foco (se cerró con el teclado), pasa al aviso siguiente en vez de perderse
        if (el.contains(document.activeElement)) {
          const next = [...this.toastsEl.querySelectorAll('.toast:not(.leaving)')].find((x) => x !== el);
          next?.querySelector('.toast-main').focus({ preventScroll: true });
        }
        el.classList.add('leaving');
        this.restack();
        setTimeout(() => el.remove(), 260);
      };
      let timer = setTimeout(close, ttl);
      let remaining = ttl;
      let started = Date.now();
      // con el puntero encima o el foco adentro, el aviso espera a que se lo termine de leer
      let hover = false;
      let focus = false;
      let held = false;
      const hold = () => {
        if (held === (hover || focus)) return;
        held = hover || focus;
        if (held) {
          clearTimeout(timer);
          remaining -= Date.now() - started;
        } else {
          started = Date.now();
          timer = setTimeout(close, Math.max(1500, remaining));
        }
        el.classList.toggle('paused', held);
      };
      el.addEventListener('pointerenter', () => ((hover = true), hold()));
      el.addEventListener('pointerleave', () => ((hover = false), hold()));
      el.addEventListener('focusin', () => ((focus = true), hold()));
      el.addEventListener('focusout', (ev) => !el.contains(ev.relatedTarget) && ((focus = false), hold()));
      el.querySelector('.toast-close').addEventListener('click', close);
      el.querySelector('.toast-main').addEventListener('click', () => {
        this.onSelect?.(a);
        close();
      });
      this.toastsEl.appendChild(el);
      this.restack();
      // más de tres: se va el más viejo, salvo los que se están leyendo
      const all = this.toastsEl.querySelectorAll('.toast:not(.leaving)');
      if (all.length > 3) this.toastsEl.querySelector('.toast:not(.leaving):not(.paused)')?.querySelector('.toast-close').click();
    }

    /** Los avisos van en mazo: el más nuevo (profundidad 0) se ve entero y los anteriores asoman detrás, así no tapan el
        panel de actividad; el CSS los despliega al pasar el puntero o con el foco adentro. */
    restack() {
      const shown = [...this.toastsEl.querySelectorAll('.toast:not(.leaving)')].reverse();
      shown.forEach((t, i) => (t.dataset.depth = String(Math.min(i, 3))));
    }

    summaryToast(n) {
      this.toast({ kind: 'other', title: i18n.msg('toast.more', { n }), detail: i18n.msg('toast.moreDetail'), time: Date.now() });
    }

    updateTitle() {
      document.title = this.unread ? `(${this.unread}) ${this.baseTitle}` : this.baseTitle;
      this.updateBadge();
    }

    /** Instalada (o en el escritorio), el ícono de la app lleva la misma cuenta que el título, con las notificaciones
        encendidas: es lo que se ve con la ventana detrás de otras. Una pestaña suelta no tiene ícono donde ponerla y el
        navegador lo ignora o lo niega. La cuenta de una visita anterior se borra al abrir. */
    updateBadge() {
      const n = this.notify && Notification.permission === 'granted' ? this.unread : 0;
      // dentro de un marco (el widget) el ícono es el de otra ventana
      if (n === this.badge || !navigator.setAppBadge || (window.top && window.top !== window)) return;
      this.badge = n;
      (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {
        if (this.badge === n) this.badge = null; // no se aceptó: la próxima vez se vuelve a pedir
      });
    }

    setBaseTitle(title) {
      this.baseTitle = title;
      this.updateTitle();
    }

    /* ---------- sonido ---------- */

    setSound(on) {
      this.sound = on;
      U.store.set('sound', on);
      if (on) this.synth.preview();
    }

    /** Rama por defecto: es la tónica de la escala (ver sound.js). */
    setDefaultBranch(name) {
      this.synth.defaultBranch = name;
    }

    /* ---------- notificaciones del sistema ---------- */

    async setNotify(on) {
      if (!on || !this.notifySupported) {
        this.notify = false;
        U.store.set('notify', false);
        this.updateBadge();
        return false;
      }
      let perm = Notification.permission;
      if (perm === 'default') {
        try {
          perm = await Notification.requestPermission();
        } catch {
          perm = 'denied';
        }
      }
      this.notify = perm === 'granted';
      U.store.set('notify', this.notify);
      this.updateBadge();
      return this.notify;
    }

    systemNotify(ranked) {
      try {
        const top = ranked[0];
        const body = ranked.length > 1 ? `${detailOf(top)}\n${t('notify.more', { n: ranked.length - 1 })}` : detailOf(top);
        const repo = this.repoOf(top);
        const n = new Notification(repo ? `${repo} · ${titleOf(top)}` : titleOf(top), { body, tag: 'graphbranch', renotify: true, silent: !this.sound });
        n.onclick = () => {
          // en la app de escritorio la ventana puede estar escondida en la bandeja, y window.focus() no la muestra
          if (window.GBDesktop) window.GBDesktop.show();
          else window.focus();
          this.onSelect?.(top);
          n.close();
        };
      } catch {
        /* el navegador puede negarse */
      }
    }
  }

  Feed.KINDS = KINDS;
  Feed.icon = icon;
  Feed.rank = (a) => SEV_RANK[meta(a).sev];
  GB.Feed = Feed;
})(window.GB);
