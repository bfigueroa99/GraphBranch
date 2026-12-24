/* GraphBranch — la terminal de práctica de git: el ejercicio, la salida de los comandos y la línea donde se
   escriben. Habla con la fuente (sources/practice.js); el grafo lo dibuja la app con lo que la fuente emite.
   Todo texto entra con textContent: lo que se escribe nunca se interpreta como HTML. */
(function (GB) {
  'use strict';
  const { i18n } = GB;
  const MAX_LINES = 300;

  class PracticePanel {
    /** `root`: el <form> del panel; `onPick(index, custom)`: la persona eligió o reinició un ejercicio;
        `onMake(spec)`: creó uno propio; `onRehearse(data)`: reinicia el ensayo sobre los datos de ese repo; `urlFor(source)`: el enlace que lo comparte (o nulo). */
    constructor(root, { onPick, onMake, onRehearse, urlFor }) {
      this.root = root;
      this.onPick = onPick;
      this.onMake = onMake;
      this.onRehearse = onRehearse;
      this.urlFor = urlFor;
      this.source = null;
      this.history = [];
      this.cursor = 0;
      root.innerHTML = `
        <div class="pr-head">
          <select class="pr-ex"></select>
          <button type="button" class="btn btn-ghost pr-restart"></button>
          <button type="button" class="btn btn-ghost pr-hint" hidden></button>
          <button type="button" class="btn btn-ghost pr-solution" hidden></button>
          <button type="button" class="btn btn-ghost pr-share"></button>
          <button type="button" class="btn btn-ghost pr-share-solution" hidden></button>
        </div>
        <p class="pr-goal"></p>
        <p class="pr-hint-text" role="status" hidden></p>
        <input class="pr-link" type="text" dir="ltr" readonly hidden>
        <div class="pr-log" role="log" aria-live="polite" tabindex="0"></div>
        <p class="pr-status" role="status"></p>
        <div class="pr-line" dir="ltr">
          <span class="pr-prompt" aria-hidden="true"><span class="pr-where"></span>$ git</span>
          <input class="pr-input" type="text" autocomplete="off" spellcheck="false" autocapitalize="off" autocorrect="off">
        </div>
        <div class="pr-cards" role="toolbar"></div>
        <div class="pr-areas" role="group">
          <div class="pr-area" data-area="work"><p class="pr-area-h" id="pr-area-work"></p><ul aria-labelledby="pr-area-work" tabindex="0"></ul></div>
          <div class="pr-area" data-area="index"><p class="pr-area-h" id="pr-area-index"></p><ul aria-labelledby="pr-area-index" tabindex="0"></ul></div>
          <div class="pr-area" data-area="head"><p class="pr-area-h" id="pr-area-head"></p><ul aria-labelledby="pr-area-head" tabindex="0"></ul></div>
        </div>
        <!-- crear un ejercicio propio va al final, plegado y aparte: no se confunde con la línea de comandos (pedido GraphBranch#437) -->
        <details class="pr-make">
          <summary></summary>
          <label><span class="pr-l-title"></span><input class="pr-m-title" type="text" maxlength="60"></label>
          <label><span class="pr-l-goal"></span><textarea class="pr-m-goal" rows="2" maxlength="280"></textarea></label>
          <label><span class="pr-l-setup"></span><textarea class="pr-m-setup" dir="ltr" rows="3" spellcheck="false" placeholder="checkout -b feature&#10;commit -m &quot;one&quot;"></textarea></label>
          <label><span class="pr-l-hints"></span><textarea class="pr-m-hints" rows="2" maxlength="500"></textarea></label>
          <label><span class="pr-l-solution"></span><textarea class="pr-m-solution" dir="ltr" rows="2" spellcheck="false" placeholder="merge feature"></textarea></label>
          <label><span class="pr-l-checks"></span><textarea class="pr-m-checks" dir="ltr" rows="2" spellcheck="false" placeholder="exists:feature&#10;merged:feature>main"></textarea></label>
          <p class="pr-m-help"></p>
          <p class="pr-m-err" role="alert"></p>
          <button type="button" class="btn pr-m-go"></button>
        </details>`;
      this.sel = root.querySelector('.pr-ex');
      this.prompt = root.querySelector('.pr-prompt');
      this.restart = root.querySelector('.pr-restart');
      this.share = root.querySelector('.pr-share');
      this.hint = root.querySelector('.pr-hint');
      this.solution = root.querySelector('.pr-solution');
      this.shareSolution = root.querySelector('.pr-share-solution');
      this.hintText = root.querySelector('.pr-hint-text');
      this.hintsShown = 0;
      this.solutionShown = 0;
      this.link = root.querySelector('.pr-link');
      this.make = root.querySelector('.pr-make');
      this.goal = root.querySelector('.pr-goal');
      this.log = root.querySelector('.pr-log');
      this.status = root.querySelector('.pr-status');
      this.input = root.querySelector('.pr-input');
      this.cards = root.querySelector('.pr-cards');
      this.areas = root.querySelector('.pr-areas');
      this.buildCards();
      root.addEventListener('submit', (ev) => {
        ev.preventDefault();
        this.submit();
      });
      this.sel.addEventListener('change', () => {
        if (this.sel.value !== 'custom' && this.sel.value !== 'rehearsal') this.onPick(Number(this.sel.value));
      });
      this.restart.addEventListener('click', () => (this.source.rehearsal ? this.onRehearse(this.source.rehearsal.data) : this.onPick(this.source.index, this.source.custom, this.source.solutionOn)));
      this.share.addEventListener('click', () => this.shareLink());
      this.shareSolution.addEventListener('click', () => this.shareLink(true));
      this.solution.addEventListener('click', () => this.showSolutionStep());
      this.hint.addEventListener('click', () => {
        this.hintsShown = Math.min(this.hintsShown + 1, this.source?.custom?.hints?.length || 0);
        this.renderHint();
      });
      this.make.querySelector('.pr-m-go').addEventListener('click', () => this.create());
      this.input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          // con más de un campo el formulario ya no envía solo al pulsar Enter
          ev.preventDefault();
          this.submit();
          return;
        }
        // Ctrl+Z (⌘Z en Mac) con la línea vacía deshace el último comando; con texto, deshace lo escrito, como siempre. Con un
        // teclado no latino (ruso, griego, árabe…) `key` es la letra de esa distribución: vale la tecla física de la Z
        const z = ev.key.toLowerCase() === 'z' || (ev.code === 'KeyZ' && !/^[a-z]$/i.test(ev.key));
        if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && !ev.altKey && z && !this.input.value) {
          ev.preventDefault();
          if (ev.repeat) return; // sostenida no deshace de a ráfagas: una pulsación, un comando
          this.input.value = 'undo';
          this.submit();
          return;
        }
        if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
        ev.preventDefault();
        this.cursor = Math.max(0, Math.min(this.history.length, this.cursor + (ev.key === 'ArrowUp' ? -1 : 1)));
        this.input.value = this.history[this.cursor] || '';
      });
    }

    /** Las cartas de comandos (GB.gitsim.CARDS): una barra de botones con un solo punto de tabulación; las flechas,
        Inicio y Fin se mueven entre ellas y pulsar una escribe su comando en la línea, sin ejecutarlo. */
    buildCards() {
      for (const [i, card] of GB.gitsim.CARDS.entries()) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'pr-card';
        b.dataset.cmd = card.id;
        b.tabIndex = i ? -1 : 0;
        const code = document.createElement('code');
        code.dir = 'ltr';
        code.textContent = card.id;
        const desc = document.createElement('span');
        desc.className = 'pr-card-desc';
        b.append(code, desc);
        b.addEventListener('click', () => this.useCard(card));
        this.cards.append(b);
      }
      this.cards.addEventListener('keydown', (ev) => {
        const all = [...this.cards.querySelectorAll('.pr-card')];
        const at = all.indexOf(document.activeElement);
        if (at < 0) return;
        const rtl = getComputedStyle(this.cards).direction === 'rtl';
        const step = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1, ArrowDown: 1, ArrowUp: -1 }[ev.key];
        const to = step ? (at + step + all.length) % all.length : ev.key === 'Home' ? 0 : ev.key === 'End' ? all.length - 1 : -1;
        if (to < 0) return;
        ev.preventDefault();
        all[at].tabIndex = -1;
        all[to].tabIndex = 0;
        all[to].focus();
      });
    }

    /** Escribe el comando de la carta en la línea (en lugar de lo que hubiera) y deja el cursor donde va lo que falta. */
    useCard(card) {
      const at = card.caret ?? card.line.length;
      this.input.value = card.line;
      this.input.focus();
      this.input.setSelectionRange(at, at);
      for (const b of this.cards.querySelectorAll('.pr-card')) b.tabIndex = b.dataset.cmd === card.id ? 0 : -1;
    }

    /** Muestra el panel para esta fuente (o lo esconde si no es de práctica). */
    attach(source) {
      this.source = source?.run ? source : null;
      this.root.hidden = !this.source;
      if (!this.source) return;
      this.log.textContent = '';
      this.link.hidden = true;
      this.hintsShown = 0;
      this.solutionShown = 0;
      this.print(i18n.t('practice.hello'), 'pr-note');
      this.render();
    }

    /** Textos y estado según el idioma y los ejercicios resueltos. */
    render() {
      const src = this.source;
      if (!src) return;
      const t = i18n.t;
      this.sel.setAttribute('aria-label', t('practice.ex'));
      this.sel.textContent = '';
      this.share.hidden = !!src.rehearsal;
      this.make.hidden = !!src.rehearsal;
      if (src.rehearsal) {
        const o = document.createElement('option');
        o.value = 'rehearsal';
        o.textContent = `${src.rehearsal.owner}/${src.rehearsal.name}`;
        this.sel.append(o);
      } else if (src.custom) {
        const o = document.createElement('option');
        o.value = 'custom';
        o.textContent = `${src.check() ? '✓ ' : ''}${src.custom.title}`;
        this.sel.append(o);
      }
      GB.gitsim.EXERCISES.forEach((ex, i) => {
        const o = document.createElement('option');
        o.value = String(i);
        o.textContent = `${src.solved.has(ex.id) ? '✓ ' : ''}${i + 1} · ${t(`practice.ex${i + 1}.title`)}`;
        this.sel.append(o);
      });
      this.sel.value = src.rehearsal ? 'rehearsal' : src.custom ? 'custom' : String(src.index);
      this.restart.textContent = t('practice.restart');
      this.share.textContent = t('practice.share');
      this.shareSolution.hidden = !src.custom?.solution?.length;
      this.shareSolution.textContent = t('practice.shareSolution');
      this.renderHint();
      this.renderSolution();
      this.link.setAttribute('aria-label', t('practice.link'));
      this.goal.textContent = src.rehearsal ? t('practice.rehearseGoal', { repo: `${src.rehearsal.owner}/${src.rehearsal.name}` }) : src.custom ? src.custom.goal : t(`practice.ex${src.index + 1}.goal`);
      this.make.querySelector('summary').textContent = t('practice.make');
      for (const k of ['title', 'goal', 'setup', 'hints', 'solution', 'checks']) this.make.querySelector(`.pr-l-${k}`).textContent = t(`practice.make.${k}`);
      this.make.querySelector('.pr-m-help').textContent = t('practice.make.help');
      this.make.querySelector('.pr-m-go').textContent = t('practice.make.go');
      this.input.setAttribute('aria-label', t('practice.input'));
      this.cards.setAttribute('aria-label', t('practice.cards'));
      for (const b of this.cards.querySelectorAll('.pr-card')) b.querySelector('.pr-card-desc').textContent = t(`practice.card.${b.dataset.cmd}`);
      this.renderAreas();
      this.status.textContent = src.exercise.done(src.git) ? t('practice.solved') : '';
      const note = this.log.querySelector('.pr-note');
      if (note) note.textContent = t('practice.hello');
    }

    /** Las tres áreas de git (árbol de trabajo, índice y HEAD) con sus archivos y el estado de cada uno, de
        GB.gitsim (`areas()`); se rehacen tras cada comando y al cambiar de idioma. Como listas con su título, un
        lector de pantalla las lee como el mismo texto que se ve. */
    renderAreas() {
      const t = i18n.t;
      const git = this.source?.git;
      const name = git?.treeName || '';
      this.prompt.querySelector('.pr-where').textContent = name && `${name} `;
      this.input.setAttribute('aria-label', name ? `${t('practice.input')} (${name})` : t('practice.input'));
      const data = git?.areas ? git.areas() : { work: [], index: [], head: [] };
      this.areas.setAttribute('aria-label', t('practice.areas'));
      for (const box of this.areas.querySelectorAll('.pr-area')) {
        const key = box.dataset.area;
        const rows = key === 'head' ? data.head.map((file) => ({ file })) : data[key];
        box.querySelector('.pr-area-h').textContent = `${t(`practice.area.${key}`)} (${rows.length})`;
        const ul = box.querySelector('ul');
        ul.textContent = '';
        if (!rows.length) {
          const li = document.createElement('li');
          li.className = 'pr-area-empty';
          li.textContent = t('practice.area.empty');
          ul.append(li);
        }
        for (const row of rows) {
          const li = document.createElement('li');
          li.dataset.state = row.state || 'H'; // H: un archivo de HEAD (C es uno en conflicto)
          const code = document.createElement('code');
          code.dir = 'ltr';
          code.translate = false; // un nombre de archivo es un dato: ni el traductor del navegador ni la auditoría lo tratan como texto
          code.textContent = row.file;
          li.append(code);
          if (row.state) {
            const st = document.createElement('span');
            st.className = 'pr-area-state';
            st.textContent = t(`practice.state.${row.state}`, { from: row.from || '' });
            li.append(' ', st);
          }
          ul.append(li);
        }
      }
    }

    /** El botón «Pista» (solo si el ejercicio propio trae pistas) y las pistas ya pedidas, una por una. */
    renderHint() {
      const hints = this.source?.custom?.hints || [];
      const t = i18n.t;
      this.hint.hidden = !hints.length;
      this.hint.textContent = t('practice.hint');
      this.hint.disabled = this.hintsShown >= hints.length;
      this.hintText.hidden = !this.hintsShown;
      this.hintText.textContent = hints.slice(0, this.hintsShown).map((h, i) => t('practice.hintOf', { n: i + 1, total: hints.length, text: h })).join('\n');
    }

    /** El botón «Solución» (solo si el enlace la pidió con `solution=1` y el ejercicio la trae): cada pulsación
        escribe el siguiente paso en la terminal, sin ejecutarlo. */
    renderSolution() {
      const steps = this.source?.solutionOn ? this.source.custom?.solution || [] : [];
      this.solution.hidden = !steps.length;
      this.solution.textContent = i18n.t('practice.solution');
      this.solution.disabled = this.solutionShown >= steps.length;
    }

    showSolutionStep() {
      const steps = this.source?.custom?.solution || [];
      if (!this.source?.solutionOn || this.solutionShown >= steps.length) return;
      const cmd = steps[this.solutionShown++];
      this.print(i18n.t('practice.solutionStep', { n: this.solutionShown, total: steps.length, cmd: `git ${cmd.replace(/^git\s+/, '')}` }), 'pr-note');
      this.renderSolution();
    }

    /** Muestra el enlace del ejercicio y lo copia si el navegador deja. */
    async shareLink(solution = false) {
      const url = this.urlFor?.(this.source, solution);
      if (!url) return;
      this.link.value = url;
      this.link.hidden = false;
      this.link.select();
      try {
        await navigator.clipboard.writeText(url);
        this.status.textContent = i18n.t('practice.copied');
      } catch {
        this.link.focus(); // sin permiso del portapapeles: el enlace queda seleccionado para copiarlo a mano, y se dice
        this.link.select();
        this.status.textContent = i18n.t('clone.copyFail');
      }
    }

    /** Lee el formulario de «Crear un ejercicio» y lo empieza; si no vale, dice por qué. */
    create() {
      const q = (c) => this.make.querySelector(c).value;
      const lines = (c) => q(c).split('\n').map((l) => l.trim()).filter(Boolean);
      const spec = GB.gitsim.cleanExercise({ title: q('.pr-m-title'), goal: q('.pr-m-goal'), setup: lines('.pr-m-setup'), hints: lines('.pr-m-hints'), solution: lines('.pr-m-solution'), checks: lines('.pr-m-checks') });
      const err = this.make.querySelector('.pr-m-err');
      if (spec.error || !GB.gitsim.encodeExercise(spec)) {
        err.textContent = i18n.t(`practice.make.err.${spec.error || 'long'}`, { detail: spec.detail || '', message: spec.message || '' });
        return;
      }
      err.textContent = '';
      this.onMake(spec);
    }

    /** La carpeta delante del `$`, como en una terminal, cuando se está en otro árbol de trabajo (git worktree). */
    where() {
      const name = this.source?.git?.treeName;
      return name ? `${name} ` : '';
    }

    print(text, cls = '') {
      const line = document.createElement('div');
      line.className = `pr-row ${cls}`.trim();
      // lo que escribe git se lee de izquierda a derecha también en árabe o hebreo, aunque el mensaje del commit esté en ese
      // idioma; un aviso de la página, que va traducido, sigue el sentido del suyo
      line.dir = cls === 'pr-note' ? 'auto' : 'ltr';
      line.textContent = text;
      this.log.append(line);
      while (this.log.childElementCount > MAX_LINES) this.log.firstElementChild.remove();
      this.log.scrollTop = this.log.scrollHeight;
    }

    submit() {
      const text = this.input.value.trim();
      if (!text || !this.source) return;
      this.history.push(text);
      this.cursor = this.history.length;
      this.input.value = '';
      this.print(`${this.where()}$ ${GB.gitsim.typed(text)}`, 'pr-cmd');
      const res = this.source.run(text);
      for (const l of res.lines) this.print(l, res.ok ? '' : 'pr-err');
      this.render();
      // la práctica se desplaza por dentro cuando no cabe junto al grafo (`.practice` en styles.css): lo que sumaron el
      // registro y el estado no deja la línea de comandos fuera de la vista mientras se escribe en ella
      if (document.activeElement === this.input) this.input.scrollIntoView?.({ block: 'nearest' });
    }

    focus() {
      this.input.focus();
    }
  }

  GB.PracticePanel = PracticePanel;
})(window.GB);
