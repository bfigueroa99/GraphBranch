/* GraphBranch — conecta fuente de datos, layout, grafo y feed, con uno o varios repos seguidos a la vez. */
(async function (GB) {
  'use strict';
  const { U, i18n } = GB;
  const { t } = i18n;
  const $ = U.$;

  await i18n.ready; // el idioma (y su diccionario) antes de dibujar nada

  const el = {
    repoForm: $('#repo-form'),
    repoInput: $('#repo-input'),
    repoPrefix: $('.repo-prefix'),
    demoBtn: $('#demo-btn'),
    mineBtn: $('#mine-btn'),
    practiceBtn: $('#practice-btn'),
    rehearseBtn: $('#rehearse-btn'),
    practice: $('#practice'),
    folderBtn: $('#folder-btn'),
    status: $('#status'),
    statusText: $('#status-text'),
    statusSub: $('#status-sub'),
    rate: $('#rate'),
    rateText: $('#rate-text'),
    rateBar: $('#rate-bar'),
    pauseBtn: $('#pause-btn'),
    refreshBtn: $('#refresh-btn'),
    soundBtn: $('#sound-btn'),
    notifyBtn: $('#notify-btn'),
    langBtn: $('#lang-btn'),
    langSelect: $('#lang-select'),
    settingsBtn: $('#settings-btn'),
    repoLink: $('#repo-link'),
    repoBadge: $('#repo-badge'),
    repoDesc: $('#repo-desc'),
    graph: $('#graph'),
    graph3d: $('#graph3d'),
    view3d: $('#view-3d'),
    view2d: $('#view-2d'),
    viewAgents: $('#view-agents'),
    spinBtn: $('#spin-btn'),
    fullscreenBtn: $('#fullscreen-btn'),
    replayBtn: $('#replay-btn'),
    snapBtn: $('#snap-btn'),
    svgBtn: $('#svg-btn'),
    pipBtn: $('#pip-btn'),
    mermaidBtn: $('#mermaid-btn'),
    snapNote: $('#snap-note'),
    flyBtn: $('#fly-btn'),
    galaxyBtn: $('#galaxy-btn'),
    directorBtn: $('#director-btn'),
    tvBtn: $('#tv-btn'),
    tvClock: $('#tv-clock'),
    tvAgents: $('#tv-agents'),
    tvAll: $('#tv-all'),
    tvAll3d: $('#tv-all3d'),
    all3d: $('#all-3d'),
    all2d: $('#all-2d'),
    allSpace: $('#all-space'),
    allSpaceHint: $('#all-space-hint'),
    allHint: $('#all-hint'),
    allTvBtn: $('#all-tv-btn'),
    tvPause: $('#tv-pause'),
    tvSound: $('#tv-sound'),
    tvFs: $('#tv-fs'),
    tvExit: $('#tv-exit'),
    tvBar: $('#tv-bar'),
    lower: $('#lower'),
    healthBtn: $('#health-btn'),
    health: $('#health'),
    healthBody: $('#health-body'),
    healthLive: $('#health-live'),
    agentsBtn: $('#agents-btn'),
    agents: $('#agents'),
    agentsBody: $('#agents-body'),
    agentsOnly: $('#agents-only'),
    agentsAll: $('#agents-all'),
    agentsAllWrap: $('#agents-all-wrap'),
    graphAll: $('#graph-all'),
    agentsGraph: $('#agents-graph'),
    agentsClock: $('#agents-clock'),
    agKey: $('#ag-key'),
    agKeyBody: $('#ag-key-body'),
    agKeyFold: $('#ag-key-fold'),
    agKeyN: $('#ag-key-n'),
    stBit: $('#st-bitacora'),
    stBitLabel: $('#st-bitacora-label'),
    stBitScore: $('#st-bitacora-score'),
    stBitTrend: $('#st-bitacora-trend'),
    stBitSub: $('#st-bitacora-sub'),
    stBitDesc: $('#st-bitacora-desc'),
    bitacora: $('#bitacora'),
    btEyebrow: $('#bt-eyebrow'),
    btTitle: $('#bt-title'),
    btDek: $('#bt-dek'),
    btWindow: $('#bt-window'),
    btUpdated: $('#bt-updated'),
    btBody: $('#bt-body'),
    btTitleInput: $('#bt-title-input'),
    btCloseBtn: $('#bt-close-btn'),
    btCloseHelp: $('#bt-close-help'),
    btOutText: $('#bt-out-text'),
    btUndo: $('#bt-undo'),
    changemap: $('#changemap'),
    changemapBody: $('#changemap-body'),
    changemapTitle: $('#changemap-title'),
    prview: $('#prview'),
    prviewBody: $('#prview-body'),
    prviewTitle: $('#prview-title'),
    textview: $('#textview'),
    textviewBody: $('#textview-body'),
    textviewFilter: $('#textview-filter'),
    textviewLive: $('#textview-live'),
    search: $('#search'),
    trophyBtn: $('#trophy-btn'),
    trophyCount: $('#trophy-count'),
    gameStrip: $('#game-strip'),
    gsLevel: $('#gs-level'),
    gsLv: $('#gs-lv'),
    gsFill: $('#gs-fill'),
    gsXp: $('#gs-xp'),
    gsMission: $('#gs-mission'),
    gsMtext: $('#gs-mtext'),
    gsMprog: $('#gs-mprog'),
    combo: $('#combo'),
    trophies: $('#trophies'),
    trLv: $('#tr-lv'),
    trFill: $('#tr-fill'),
    trXp: $('#tr-xp'),
    trMission: $('#tr-mission'),
    trProgress: $('#tr-progress'),
    trGrid: $('#tr-grid'),
    gameEnable: $('#game-enable'),
    gameStripShow: $('#game-strip-show'),
    graphPanel: $('.graph-panel'),
    main: $('.main'),
    diffPanel: $('#diff-panel'),
    repoTabs: $('#repo-tabs'),
    tabsRow: $('#tabs-row'),
    allTab: $('#all-tab'),
    groupPick: $('#group-pick'),
    groupBtn: $('#group-btn'),
    groupsDialog: $('#groups'),
    groupName: $('#group-name'),
    groupsList: $('#groups-list'),
    groupsRepos: $('#groups-repos'),
    groupsStatus: $('#groups-status'),
    allN: $('#all-n'),
    allPanel: $('#all-panel'),
    allSum: $('#all-sum'),
    app: $('.app'),
    toasts: $('#toasts'),
    hint: $('#hint'),
    overlay: $('#overlay'),
    zoomIn: $('#zoom-in'),
    zoomOut: $('#zoom-out'),
    followBtn: $('#follow-btn'),
    tokenBanner: $('#token-banner'),
    tokenBannerText: $('#token-banner-text'),
    branchFilter: $('#branch-filter'),
    st: {
      branches: $('#st-branches'),
      branchesSub: $('#st-branches-sub'),
      commits: $('#st-commits'),
      commitsSub: $('#st-commits-sub'),
      prs: $('#st-prs'),
      prsSub: $('#st-prs-sub'),
      last: $('#st-last'),
      lastSub: $('#st-last-sub'),
    },
    dialog: $('#settings'),
    settingsForm: $('#settings-form'),
    tokenInput: $('#token-input'),
    tokenToggle: $('#token-toggle'),
    tokenClear: $('#token-clear'),
    tokenWhere: $('#token-where'),
    gitlabTokenInput: $('#gitlab-token-input'),
    gitlabTokenToggle: $('#gitlab-token-toggle'),
    gitlabTokenWhere: $('#gitlab-token-where'),
    codebergTokenInput: $('#codeberg-token-input'),
    codebergTokenToggle: $('#codeberg-token-toggle'),
    codebergTokenWhere: $('#codeberg-token-where'),
    bitbucketTokenInput: $('#bitbucket-token-input'),
    bitbucketTokenToggle: $('#bitbucket-token-toggle'),
    bitbucketTokenWhere: $('#bitbucket-token-where'),
    azureTokenInput: $('#azure-token-input'),
    azureTokenToggle: $('#azure-token-toggle'),
    azureTokenWhere: $('#azure-token-where'),
    hfTokenInput: $('#hf-token-input'),
    hfTokenToggle: $('#hf-token-toggle'),
    hfTokenWhere: $('#hf-token-where'),
    bbdcTokenField: $('#bbdc-token-field'),
    bbdcTokenInput: $('#bbdc-token-input'),
    bbdcTokenToggle: $('#bbdc-token-toggle'),
    bbdcTokenWhere: $('#bbdc-token-where'),
    forgeTokenField: $('#forge-token-field'),
    jiraField: $('#jira-field'),
    jiraInput: $('#jira-input'),
    jiraRepo: $('#jira-repo'),
    forgeTokenInput: $('#forge-token-input'),
    forgeTokenToggle: $('#forge-token-toggle'),
    forgeTokenWhere: $('#forge-token-where'),
    accountsList: $('#accounts-list'),
    accountAdd: $('#account-add'),
    profilesBox: $('#profiles-box'),
    profilesList: $('#profiles-list'),
    profilesStatus: $('#profiles-status'),
    profileName: $('#profile-name'),
    profileAdd: $('#profile-add'),
    hooksBox: $('#hooks-box'),
    hooksList: $('#hooks-list'),
    errorsField: $('#errors-field'),
    errorsReport: $('#errors-report'),
    depth: $('#depth'),
    marks: $('#marks'),
    voice: $('#voice'),
    voiceField: $('#voice-field'),
    voiceHelp: $('#voice-help'),
    quietFrom: $('#quiet-from'),
    cvd: $('#cvd'),
    quietTo: $('#quiet-to'),
    settingsCancel: $('#settings-cancel'),
  };

  /* los tokens (el de GitHub y el de GitLab): en la web, en localStorage; en la app de escritorio,
     cifrados con el llavero del sistema (electron/preload.js expone GBDesktop) y se leen antes de
     conectar, ver el arranque. Cada uno va solo a la fuente de su servicio (sourceFor). */
  const desktop = window.GBDesktop;
  /** ?api=https://host/api/v3: los repos de GitHub salen de un GitHub Enterprise Server en vez de github.com.
      Solo https, y la página solo llega a hosts que su CSP nombra (ver README); sin eso, no hay efecto. */
  const API_URL = (() => {
    try {
      const v = new URLSearchParams(location.search).get('api') || '';
      return GB.GitHubSource.endpoints(v) ? v : '';
    } catch {
      return '';
    }
  })();
  /** ?gitlab=https://gitlab.miempresa.com: los proyectos de GitLab salen de un GitLab propio en vez de gitlab.com.
      Mismas reglas que ?api=: solo https y solo si su CSP nombra ese host. Se escriben como "gitlab:grupo/proyecto". */
  const GITLAB_URL = (() => {
    try {
      const v = new URLSearchParams(location.search).get('gitlab') || '';
      return GB.GitLabSource.endpoints(v) ? v : '';
    } catch {
      return '';
    }
  })();
  U.gitlabBase = GITLAB_URL; // para que parseRepo reconozca las URLs de ese GitLab
  /** ?forge=https://git.miempresa.com: un Forgejo o Gitea propio, además de codeberg.org. Mismas reglas que ?gitlab=: solo
      https y solo si su CSP nombra ese host. Se escriben como "forgejo:dueño/repo" o con su URL. */
  const FORGE_URL = (() => {
    try {
      const v = new URLSearchParams(location.search).get('forge') || '';
      return GB.CodebergSource.endpoints(v) ? v : '';
    } catch {
      return '';
    }
  })();
  U.forgeBase = FORGE_URL;
  /** ?bitbucket=https://git.miempresa.com: un Bitbucket Data Center o Server propio. Mismas reglas que ?forge=. Se escriben como "bitbucketdc:CLAVE/repo" o con su URL. */
  const BITBUCKET_URL = (() => {
    try {
      const v = new URLSearchParams(location.search).get('bitbucket') || '';
      return GB.BitbucketServerSource.endpoints(v) ? v : '';
    } catch {
      return '';
    }
  })();
  U.bitbucketBase = BITBUCKET_URL;
  const EMBED = document.documentElement.classList.contains('embed'); // ?embed=1, ver i18n.js
  // ?host=1 dentro de un marco (ver i18n.js y host.js): la red, la cuenta y el repo son del anfitrión. Quedan todas las
  // vistas; se apaga lo que es suyo o no aplica ahí (repos, tokens, pestañas, TV, notificaciones, gasto, Sentry, editar)
  const HOST = !!GB.host?.active;
  const pipOK = GB.pip.supported() && !desktop && !EMBED && !HOST; // el grafo en una ventana flotante (js/pip.js)
  const away = () => document.hidden && !GB.pip.isOpen(); // con la ventana flotante abierta la pestaña tapada se sigue mirando
  const embedBranch = EMBED ? GB.embedOptions(location.search)?.branch || '' : ''; // &branch=nombre: solo esa rama y la por defecto
  const embedPr = EMBED ? !!GB.embedOptions(location.search)?.pr : false; // &pr=1: solo las ramas con un PR abierto
  const embedMax = EMBED ? GB.embedOptions(location.search)?.max || 0 : 0; // &max=N: tope de ramas de la capa
  const settings = {
    token: desktop || HOST ? '' : U.secret.get('token', ''),
    gitlabToken: desktop || HOST ? '' : U.secret.get('gitlabToken', ''),
    codebergToken: desktop || HOST ? '' : U.secret.get('codebergToken', ''),
    bitbucketToken: desktop || HOST ? '' : U.secret.get('bitbucketToken', ''),
    azureToken: desktop || HOST ? '' : U.secret.get('azureToken', ''),
    hfToken: desktop || HOST ? '' : U.secret.get('hfToken', ''),
    // el de un Bitbucket propio, aparte y atado a su dirección: si ?bitbucket= es otro, no se usa (ni se pisa hasta guardar Ajustes)
    bbdcToken: desktop || HOST ? '' : GB.BitbucketServerSource.unpack(U.secret.get('bbdcToken', ''), BITBUCKET_URL),
    // el de un Forgejo/Gitea propio, igual: aparte y atado a su dirección (?forge=)
    forgeToken: desktop || HOST ? '' : GB.CodebergSource.unpack(U.secret.get('forgeToken', ''), FORGE_URL),
    // las otras cuentas de GitHub: cada token atado a un dueño u organización, solo para sus repos ('account2' es
    // donde se guardaba la segunda cuenta de antes, que pasa a ser la primera de la lista)
    accounts: desktop || HOST ? [] : GB.GitHubSource.unpackAccounts(U.secret.get('account2', '')),
    depth: U.store.get('depth', 40),
    cvd: U.store.get('cvd', false) === true, // colores para daltonismo (ítem 291)
    marks: U.store.get('marks', true) !== false, // tags y entornos de despliegue (2 consultas más por repo de GitHub)
  };
  /* colores para daltonismo: una clase en <html>, que cambia las variables del CSS; el grafo se entera por
     U.onThemeChange. Se elige en Ajustes y vale para todas las ventanas de este navegador; donde no se puede guardar (el
     modo anfitrión), para esta visita */
  const showCvd = () => document.documentElement.classList.toggle('cvd', settings.cvd);
  showCvd();
  addEventListener('storage', (ev) => {
    if (ev.key !== null && !ev.key.endsWith(':cvd')) return; // null: se borró todo
    settings.cvd = U.store.get('cvd', false) === true;
    showCvd();
  });
  U.store.set('maxBranches', null); // ya no hay tope: se muestran todas las ramas

  /* repos seguidos: cada uno en su pestaña, con su fuente, que sigue consultando GitHub aunque no
     esté a la vista; así sus novedades llegan al panel de actividad, a los avisos y a la pestaña.
     El grafo, las cifras, el Replay y los logros que se ven son del repo a la vista (`active`). */
  const MAX_REPOS = 100;
  const OLD_MAX_REPOS = 20; // el tope anterior: lo importado con él pudo quedar cortado (cutImport)
  const tabs = []; // { key, demo, source, layout, game, unread, status, el, startTimer }
  let active = null;
  let source = null; // la fuente del repo a la vista
  let layout = null; // y su layout (colores y carriles estables)
  let game = null; // y sus logros
  let status = null;
  let paused = false;
  let allOn = false; // la vista conjunta: todos los repos a la vez, cada uno en su tarjeta (ver overview.js)
  let diffTab = null; // el repo del commit cuyos cambios se ven (en la vista conjunta, puede no ser `active`)
  let diffKey = null; // y de qué repo son los cambios guardados en el panel

  /* dos vistas del mismo layout: 3D (Three.js) y 2D (SVG) */
  function followUI(v) {
    el.followBtn.dataset.following = String(!!v);
    el.followBtn.querySelector('.follow-label').textContent = v ? t('follow.live') : t('follow.jump');
    el.followBtn.title = v ? t('follow.live.title') : t('follow.jump.title');
  }
  const graph2d = new GB.Graph(el.graph, {
    onFollowChange: (v) => graph === graph2d && followUI(v),
    onTogglePin: (name) => togglePin(name),
    onBranchView: (name, how) => onBranchView(name, how),
    onMore: (name) => loadMore(name),
    onDiff: (sha) => openDiff(sha),
    onMap: (name) => openMap(name),
    onPrView: (n) => active.source.prDetail(n),
    onAhead: (name) => active.source.aheadBehind(name),
    onRules: (name) => active.source.branchRules(name),
    onCiWhy: (name) => active.source.ciFailures(name),
    onWho: (name) => active.source.reviewers(name),
    onCloses: (n) => active.source.closesIssues(n),
    diffing: () => diffView.isOpen,
  });
  /* El nivel de calidad del 3D (ver quality.js): el que pidió el anfitrión (&quality=), el último que terminó de cargar
     o el que sugiere el equipo, y uno más abajo si la carga anterior no terminó (la pestaña reventó). En el marco opaco
     del anfitrión no hay almacenamiento: los recuerda el anfitrión, con lo que el marco le avisa. Con `2d`, no hay 3D. */
  let q3d = GB.quality.pick({
    asked: HOST ? GB.hostOptions(location.search)?.quality || '' : '',
    saved: HOST ? '' : U.store.get('q3d', ''),
    loading: HOST ? '' : U.store.get('q3d-loading', ''),
    deviceMemory: navigator.deviceMemory,
    coarse: !!window.matchMedia?.('(pointer: coarse)').matches,
  });
  let soft = false; // el nivel bajó porque no hay tarjeta gráfica: no se recuerda
  const blank3d = el.graph3d.cloneNode(false); // el contenedor del 3D, vacío: si se pierde el contexto, el nuevo va en otro así
  /** Arma el 3D en `level`, avisando antes que empieza (al anfitrión, o con la marca q3d-loading, que sobrevive solo a una
      pestaña que revienta) y, con su primer cuadro, que alcanzó. */
  function make3d(level) {
    if (HOST) GB.host.quality(level, 'start');
    else U.store.set('q3d-loading', level);
    const g = new GB.Graph3D(el.graph3d, {
      quality: level,
      onFirstFrame: () => {
        if (HOST) return GB.host.quality(level, 'ready');
        U.store.set('q3d-loading', null);
        if (!soft) U.store.set('q3d', level);
      },
      onFollowChange: (v) => graph === graph3d && followUI(v),
      onTogglePin: (name) => togglePin(name),
      onBranchView: (name, how) => onBranchView(name, how),
      onMore: (name) => loadMore(name),
      onDiff: (sha) => openDiff(sha),
      onMap: (name) => openMap(name),
      onPrView: (n) => active.source.prDetail(n),
      onAhead: (name) => active.source.aheadBehind(name),
      onRules: (name) => active.source.branchRules(name),
      onCiWhy: (name) => active.source.ciFailures(name),
      onWho: (name) => active.source.reviewers(name),
      onCloses: (n) => active.source.closesIssues(n),
      diffing: () => diffView.isOpen,
      onFlightChange: (on) => setPressed(el.flyBtn, on),
      // zumbido del motor mientras se vuela (solo con el sonido activado)
      onFlightSpeed: (level) => feed.synth.engine(feed.sound ? level : 0),
      // mundo abierto: cada rama descubierta suena; descubrirlas todas es un logro (ver world.js)
      onExplore: (e) => {
        if (feed.sound) feed.synth.discover(e.kind, e.name, e.name ? graph3d.panOf(e.name) : 0);
        if (e.kind === 'complete') game?.mapped();
      },
      onShot: (a) => lowerThird(a),
      onDirector: (st) => renderDirector(st),
      // modo galaxias: los archivos de una rama (los planetas) se piden al acercarse a su galaxia
      loadFiles: (q) => (source?.files ? source.files(q) : null),
      loadAges: (q) => source?.fileAges?.(q),
      // y cada planeta se puede editar en la rama de su galaxia (ver editor.js)
      canEdit: () => canEditTab(active),
      onEditFile: (path, branch) => openEditor(active, path, { branch }),
      onGalaxyChange: (on) => setPressed(el.galaxyBtn, on),
      onScan: () => feed.sound && feed.synth.discover('scan', null, 0),
      // el espacio tiene su zumbido de fondo, en la nota de la galaxia en la que se está
      onAmbience: (level, name) => feed.synth.drone(feed.sound && !isQuiet() ? level : 0, name),
      // el hiperimpulsor: la carga que sube y el golpe del salto
      onJump: (kind, name) => feed.sound && feed.synth.hyper(kind, name),
    });
    g.canvas.addEventListener('webglcontextlost', (ev) => {
      ev.preventDefault();
      lost3d(g);
    });
    return g;
  }
  let graph3d = null;
  /** ¿Se puede armar el 3D en `q3d`? Sin tarjeta gráfica (una máquina virtual, un escritorio remoto, o un proceso de GPU
      que se cayó) el procesador dibuja cada píxel: `high` queda en 15 cuadros por segundo y `low` en 40, así que baja a
      `low`, salvo que el anfitrión haya pedido otro nivel. No se recuerda como nivel del equipo: con la tarjeta de vuelta,
      vuelve al suyo. */
  const fit3d = () => {
    const ok = !!GB.Graph3D?.supported(GB.quality.params(q3d).antialias);
    if (!ok || !['high', 'medium'].includes(q3d) || (HOST && GB.hostOptions(location.search)?.quality) || !GB.Graph3D.software()) return ok;
    soft = true;
    q3d = 'low';
    return GB.Graph3D.supported(GB.quality.params(q3d).antialias);
  };
  try {
    if (q3d !== '2d' && fit3d()) graph3d = make3d(q3d);
  } catch (err) {
    console.warn('La vista 3D no está disponible:', err);
  }
  // cerrar o recargar no es reventar: la marca de carga sobrevive solo a una pestaña que se cae. Con la 2D en pantalla el
  // 3D no dibuja su primer cuadro, y sin esto cada recarga lo bajaría un nivel
  if (!HOST) window.addEventListener('pagehide', () => U.store.set('q3d-loading', null));
  let graph = graph2d;
  let director = graph3d?.director || null;

  let view = '2d';
  let agentsOn = false; // la vista de agentes, en el lugar del grafo (ver setAgentsView)

  /** `agents`: el tablero de agentes, si está abierto, sigue (el 3D se cayó o se rearmó detrás de él; ver lost3d). */
  function setView(v, save = true, { agents = false } = {}) {
    if (v === '3d' && !graph3d) v = '2d';
    if (agentsOn && !agents) setAgentsView(false, { save }); // 3D o 2D vuelven al grafo
    view = v;
    graph = v === '3d' ? graph3d : graph2d;
    document.getElementById('graph-skel')?.remove(); // ya hay un grafo que ocupa el escenario
    el.graph3d.hidden = v !== '3d';
    el.graph.hidden = v !== '2d';
    el.graph.parentElement.dataset.view = v; // el Replay acomoda su fecha según la vista
    graph3d?.setActive(v === '3d' && !allOn && !agentsOn); // con la vista conjunta o la de agentes el grafo no se ve: el 3D no dibuja
    setPressed(el.view3d, !agentsOn && v === '3d');
    setPressed(el.view2d, !agentsOn && v === '2d');
    el.spinBtn.hidden = v !== '3d';
    el.svgBtn.hidden = v !== '2d';
    el.pipBtn.hidden = v !== '2d' || !pipOK;
    if (v !== '2d') GB.pip.close();
    el.flyBtn.hidden = v !== '3d' || !graph3d?.flight;
    el.galaxyBtn.hidden = v !== '3d' || !graph3d?.gx;
    el.directorBtn.hidden = v !== '3d' || !director;
    // los atajos de teclado solo se anuncian donde hay teclado y ratón
    const keys = window.matchMedia?.('(pointer: fine)').matches;
    el.hint.innerHTML = i18n.html('hint.' + v) + (keys ? ' · ' + i18n.html(v === '3d' ? 'hint.keys' : 'hint.keys2d') : '');
    followUI(graph.following);
    if (replay.active && replayFrame) graph.update(replayFrame.L, { ...replayFrame.gctx, initial: true }); // la vista oculta no se actualizó
    if (save) U.store.set('view', v);
  }

  /* ramas fijadas y filtro: se recuerdan por repositorio */
  const repoKey = () => active?.key || '';
  const getPins = () => new Set(U.store.get('pins:' + repoKey(), []));

  function togglePin(name) {
    const pins = getPins();
    const on = !pins.has(name);
    if (on) pins.add(name);
    else pins.delete(name);
    U.store.set('pins:' + repoKey(), [...pins]);
    source?.setPins([...pins]);
    return on;
  }

  const practice = new GB.PracticePanel(el.practice, {
    onPick: (i, custom, solution) => startPractice(i, custom, solution),
    onMake: (spec) => startPractice(null, GB.gitsim.customExercise(spec)),
    onRehearse: (data) => startRehearsal(data),
    urlFor: (source, solution = false) => {
      const code = source.custom ? GB.gitsim.encodeExercise(source.custom.spec, { solution }) : String(source.index + 1);
      if (!code) return null;
      const url = new URL(location.href);
      url.search = '';
      url.hash = '';
      url.searchParams.set('practice', code);
      if (solution && source.custom?.solution?.length) url.searchParams.set('solution', '1');
      return url.href;
    },
  });

  // los avisos en voz alta (js/voice.js, ítem 300): apagados, y solo con una voz instalada en el equipo
  const voice =
    !EMBED && !HOST && window.speechSynthesis && window.SpeechSynthesisUtterance
      ? GB.voice.speaker({ synth: window.speechSynthesis, Utterance: window.SpeechSynthesisUtterance, lang: () => i18n.locale, region: () => navigator.language, more: (n) => t('toast.more', { n }), quiet: () => isQuiet() })
      : null;
  let voiceOn = !!voice && U.store.get('voice', false) === true;
  function showVoice() {
    const ready = !!voice?.ready();
    el.voiceField.hidden = !voice;
    // sin voz no se enciende, pero se llega con el teclado y se oye por qué (y encendida se puede apagar siempre)
    if (ready || voiceOn) el.voice.removeAttribute('aria-disabled');
    else el.voice.setAttribute('aria-disabled', 'true');
    el.voiceHelp.textContent = t(ready ? 'settings.voiceHelp' : 'settings.voiceNone');
  }
  el.voice.addEventListener('click', (ev) => el.voice.getAttribute('aria-disabled') === 'true' && ev.preventDefault());
  voice?.ready(); // el navegador arma la lista de voces recién al pedirla la primera vez
  if (voice) window.speechSynthesis.addEventListener?.('voiceschanged', () => $('#settings').open && showVoice());

  // las horas sin avisos (ítem 305), por el reloj de este equipo: { from, to } en «HH:MM», o null sin ellas
  let quietHours = U.store.get('quiet', null);
  window.addEventListener('storage', () => (quietHours = U.store.get('quiet', null))); // elegidas en otra pestaña, valen también aquí
  const isQuiet = () => U.inHours(quietHours?.from, quietHours?.to);
  // con una sola de las dos no hay horario: al guardar, el navegador pide la que falta
  const pairQuiet = () => {
    el.quietFrom.required = !!el.quietTo.value;
    el.quietTo.required = !!el.quietFrom.value;
  };
  for (const input of [el.quietFrom, el.quietTo]) input.addEventListener('input', pairQuiet);

  const feed = new GB.Feed({
    quiet: isQuiet,
    // en modo TV la oye toda la sala: habla solo si ahí se encendió el sonido
    onAlert: (acts) => voiceOn && (!tv.on || feed.sound) && voice.say(acts.map((a) => ({ text: [feed.repoOf(a), i18n.text(a.title), i18n.text(a.detail)].filter(Boolean).join('. '), rank: GB.Feed.rank(a) }))),
    list: $('#feed'),
    empty: $('#feed-empty'),
    chips: $('#chips'),
    toasts: $('#toasts'),
    count: $('#feed-count'),
    onSelect: (a) => {
      // en la vista conjunta, a la tarjeta de su repo y a su commit o su rama, sin salir de ella
      if (allOn && a.repo != null) return spaceOn() ? allSpace.show(a.repo) : overview.focus(a.repo, { sha: a.sha, branch: a.branch }); // en 3D, a su torre
      // la actividad de otro repo seguido lleva a su pestaña (la de uno que ya no se sigue, a ninguna parte)
      if (a.repo != null) {
        const tab = tabs.find((x) => x.key === a.repo);
        if (!tab) return;
        if (tab !== active) showTab(tab);
      }
      if (a.sha && graph.focusSha(a.sha)) return;
      if (a.branch) graph.focusBranch(a.branch);
    },
    // con la vista 3D, cada sonido sale del lado de la pantalla donde está su rama (si es del repo a la vista)
    panOf: (a) => (graph === graph3d && (a.repo == null || a.repo === active?.key) ? graph3d.panOf(a.branch) : 0),
    onLive: (n) => feedPanel.arrived(n),
  });
  if (HOST) feed.notifySupported = feed.notify = false; // dentro del anfitrión los avisos son suyos (y un marco aislado no los pide)

  /* ---------- el panel de actividad: su borde se arrastra (o se mueve con las flechas) y se pliega a una franja ----------
     Los dos se recuerdan en este navegador. Solo en pantallas anchas: en una columna el panel va debajo del grafo. */
  const feedPanel = (() => {
    const grip = $('#feed-resize');
    const fold = $('#feed-fold');
    const unseenEl = $('#feed-unseen');
    const MIN = 280;
    const MAX = 720;
    const DEF = 370;
    const GRAPH_MIN = 420; // lo que el grafo conserva siempre a su lado
    let unseen = 0;
    const rtl = () => document.documentElement.dir === 'rtl';
    const maxNow = () => Math.max(MIN, Math.min(MAX, el.main.clientWidth - 12 - GRAPH_MIN));
    const shownWidth = () => Math.round($('#feed-panel').getBoundingClientRect().width);
    const folded = () => el.main.classList.contains('feed-folded');
    /** Ancho pedido, dentro de lo que cabe; `save` lo recuerda (el de siempre no se guarda). */
    function setWidth(w, save) {
      const v = Math.round(Math.min(maxNow(), Math.max(MIN, w)));
      el.main.style.setProperty('--feed-w', v + 'px');
      grip.setAttribute('aria-valuemax', String(maxNow()));
      grip.setAttribute('aria-valuenow', String(v));
      if (save) U.store.set('feedWidth', v === DEF ? null : v);
    }
    function setFolded(on, save) {
      el.main.classList.toggle('feed-folded', on);
      fold.setAttribute('aria-expanded', String(!on));
      if (!on) {
        unseen = 0;
        unseenEl.hidden = true;
      }
      if (save) U.store.set('feedFolded', on || null);
    }
    const saved = Number(U.store.get('feedWidth', 0));
    if (saved >= MIN && saved <= MAX) {
      el.main.style.setProperty('--feed-w', saved + 'px'); // sin recortar todavía: el CSS ya lo deja en la mitad como mucho
      grip.setAttribute('aria-valuenow', String(saved));
    }
    if (U.store.get('feedFolded', false) === true) setFolded(true, false);

    fold.addEventListener('click', () => setFolded(!folded(), true));
    grip.addEventListener('dblclick', () => setWidth(DEF, true));
    grip.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      const x0 = ev.clientX;
      const w0 = shownWidth();
      let want = w0;
      let frame = 0;
      grip.setPointerCapture?.(ev.pointerId);
      grip.classList.add('dragging');
      document.documentElement.classList.add('resizing-feed');
      // un cambio por cuadro: el grafo se redibuja con cada ancho nuevo
      const move = (e) => {
        want = w0 + (x0 - e.clientX) * (rtl() ? -1 : 1);
        frame ||= requestAnimationFrame(() => ((frame = 0), setWidth(want, false)));
      };
      const up = () => {
        cancelAnimationFrame(frame);
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', up);
        grip.removeEventListener('pointercancel', up);
        grip.classList.remove('dragging');
        document.documentElement.classList.remove('resizing-feed');
        setWidth(want, false);
        setWidth(shownWidth(), true); // lo que de verdad quedó (el CSS lo topa en la mitad)
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up);
      grip.addEventListener('pointercancel', up);
    });
    // teclado (patrón de separador de WAI-ARIA): flechas de a 24 px (con Mayús, de a 96), Inicio y Fin a los topes,
    // Enter pliega el panel
    grip.addEventListener('keydown', (ev) => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const step = ev.shiftKey ? 96 : 24;
      const wider = rtl() ? 'ArrowRight' : 'ArrowLeft';
      const narrower = rtl() ? 'ArrowLeft' : 'ArrowRight';
      if (ev.key === wider) setWidth(shownWidth() + step, true);
      else if (ev.key === narrower) setWidth(shownWidth() - step, true);
      else if (ev.key === 'Home') setWidth(MIN, true);
      else if (ev.key === 'End') setWidth(maxNow(), true);
      else if (ev.key === 'Enter') {
        setFolded(true, true);
        fold.focus();
      } else return;
      ev.preventDefault();
    });
    return {
      /** Llegó actividad en vivo: con el panel plegado, la franja la cuenta. */
      arrived(n) {
        if (!folded() || !n) return;
        unseen += n;
        unseenEl.textContent = '+' + U.fmtNum(Math.min(unseen, 999));
        unseenEl.hidden = false;
      },
    };
  })();

  /* ---------- los cambios de cada commit (ver diff.js): un panel junto al grafo para pasar de un commit a otro ---------- */
  const diffView = GB.diff.mount(el.diffPanel, {
    text: (k, p) => t(k, p),
    ago: (ms) => U.timeAgo(ms),
    dateTime: (ms) => U.fmtDateTime(ms),
    num: (n) => U.fmtNum(n),
    avatar: (a) => U.avatarHTML(a, 22),
    errText: (err) => i18n.text(err?.msg || err?.message || ''),
    load: (sha) => (diffSrc()?.commitDiff ? diffSrc().commitDiff(sha) : null),
    cheap: () => !!diffSrc()?.diffCheap?.(),
    data: () => diffSrc().data,
    chainOf: (sha) => diffLayout()?.nodeOf.get(sha)?.chain || null,
    onFocus: (sha) => {
      diffGraph()?.focusSha?.(sha);
      selectCommit(sha);
    },
    onWide: (on) => el.main.classList.toggle('diff-wide', on && diffView.isOpen),
    canEdit: () => canEditTab(diffTab || active),
    onEdit: (path, sha) => openEditor(diffTab || active, path, { sha }),
    // el commit como parche para `git am` (ítem 323), de la fuente del diff; el anfitrión de un marco solo pasa texto
    canPatch: (sha) => !HOST && !!diffSrc()?.givesPatch?.(sha),
    onPatch: async (sha) => {
      const name = GB.snapshot.fileName(diffSrc().data.repo.name, { ext: 'patch', kind: U.shortSha(sha) });
      GB.snapshot.download(new Blob([await diffSrc().commitPatch(sha)], { type: 'text/x-patch;charset=utf-8' }), name);
    },
    // el filtro por ruta es del repo a la vista: no existe en la vista conjunta ni en una fuente que no lo sepa
    canHistory: () => !allOn && typeof source?.commitsByPath === 'function' && diffSrc() === source,
    onHistory: (path) => fileHistory(path),
    // «Quién lo tocó»: los últimos commits del archivo desde ese commit, de la fuente del diff
    canBlame: () => typeof diffSrc()?.fileLog === 'function',
    fileLog: (path, sha) => diffSrc().fileLog(path, sha),
    fileBlame: (path, sha) => (typeof diffSrc()?.fileBlame === 'function' ? diffSrc().fileBlame(path, sha) : null),
    // los dueños de cada archivo: el CODEOWNERS de la rama por defecto, si la fuente lo sabe leer (GitHub y la demo)
    codeOwners: () => (typeof diffSrc()?.codeOwners === 'function' ? diffSrc().codeOwners() : null),
    onClose: () => {
      el.main.classList.remove('diffing', 'diff-wide');
      selectCommit(null);
      // el foco que estaba en el panel vuelve al grafo (en la vista conjunta, al de la tarjeta de ese repo)
      const back = allOn ? overview.graphOf(diffTab?.key)?.wrap : graph === graph3d ? el.graph3d : el.graph;
      diffTab = null;
      if (el.diffPanel.contains(document.activeElement) || document.activeElement === document.body) back?.focus?.({ preventScroll: true });
    },
  });
  /** ¿Se pueden ver los cambios de los commits de este repo? */
  const canDiffTab = (tab) => !!tab?.source?.commitDiff && !EMBED;
  const canDiff = () => canDiffTab(active);
  /* los cambios que se ven son de `diffTab`: su fuente, su grafo (el de la vista o el de su tarjeta) y su layout */
  const diffSrc = () => (diffTab || active)?.source;
  const diffGraph = () => (allOn ? overview.graphOf(diffTab?.key) : graph);
  const diffLayout = () => (allOn ? overview.layoutOf(diffTab?.key) : lastRender?.L);
  const selectCommit = (sha) => {
    if (allOn) return overview.select(diffTab?.key, sha);
    graph2d.select(sha);
    graph3d?.select(sha);
  };

  /** Abre los cambios de un commit (el botón «Ver cambios» de su ficha), del repo a la vista o, en la vista
      conjunta, del de su tarjeta. El panel toma el lugar del de actividad; el grafo se angosta y, ya con su
      ancho nuevo, va hasta el commit. */
  function openDiff(sha, tab = active) {
    if (!canDiffTab(tab) || tv.on) return;
    if (diffKey !== tab.key) diffView.reset(); // los cambios que se veían (o se guardaron) eran de otro repo
    diffKey = tab.key;
    diffTab = tab;
    diffGraph()?.unpin?.();
    const was = el.main.classList.contains('diffing');
    el.main.classList.add('diffing');
    el.main.classList.toggle('diff-wide', diffView.wide);
    if (!diffView.open(sha, { focusGraph: was })) return;
    if (!was) {
      selectCommit(sha);
      setTimeout(() => diffView.sha === sha && diffGraph()?.focusSha?.(sha), 60);
    }
    el.diffPanel.querySelector('#diff-title').focus({ preventScroll: true });
    // en pantallas angostas el panel va debajo del grafo
    if (window.matchMedia?.('(max-width: 860px)').matches) el.diffPanel.scrollIntoView({ block: 'nearest' });
  }

  /* ---------- editar el código (ver editor.js): un archivo de una rama, guardado como un commit en ella ---------- */

  let editTab = null; // el repo del archivo que se edita
  /** ¿Se pueden editar los archivos de este repo? (GitHub, GitLab, Codeberg y la demo; no la práctica ni la capa embebida) */
  const canEditTab = (tab) => !!tab?.source?.canEdit?.() && !EMBED && !HOST && !tab.source.data.repo.practice;
  /** El campo de Ajustes del token que escribe en el servicio de ese repo. */
  const tokenFieldOf = (tab) => ({ gitlab: el.gitlabTokenInput, codeberg: el.codebergTokenInput, azure: el.azureTokenInput, huggingface: el.hfTokenInput })[tab?.source?.host] || el.tokenInput;
  const editor = GB.editor.mount($('#editor'), {
    text: (k, p) => t(k, p),
    num: (n) => U.fmtNum(n),
    errText: (err) => i18n.text(err?.msg || err?.message || ''),
    repo() {
      const d = editTab?.source?.data;
      if (!d) return null;
      const def = d.repo.defaultBranch;
      // la rama por defecto primero; las demás por nombre
      const branches = [...d.branches.keys()].sort((a, b) => (b === def) - (a === def) || a.localeCompare(b));
      return { name: nameOf(editTab), branches, defaultBranch: def };
    },
    read: (q) => editTab.source.readFile(q),
    write: (q) => editTab.source.writeFile(q),
    canWrite: () => {
      const why = editTab?.source?.canWrite?.();
      return why ? t(why) : null;
    },
    // el commit nuevo llega al grafo en el próximo ciclo: se adelanta (la demo ya lo dibujó)
    onSaved: () => !editTab?.demo && editTab?.source?.refreshNow?.(),
    onSettings: () => openSettings(tokenFieldOf(editTab)),
  });

  /** Abre el editor con un archivo del repo de `tab`: en la rama que se diga, la del commit que se veía o la por defecto. */
  function openEditor(tab, path, { sha = null, branch = null } = {}) {
    if (!canEditTab(tab) || tv.on) return;
    editTab = tab;
    const chain = sha ? (tab === diffTab ? diffLayout() : lastRender?.L)?.nodeOf.get(sha)?.chain : null;
    const onBranch = chain?.startsWith('b:') ? chain.slice(2) : null;
    const want = [branch, onBranch].find((b) => b && tab.source.data.branches.has(b)) || tab.source.data.repo.defaultBranch;
    editor.open({ path, branch: want });
  }

  /* ---------- repos seguidos y fuente de datos ---------- */

  /* Perfiles (js/profiles.js): el que estaba en uso al abrir esta ventana. Las claves `repos`, `repo` y `owners` son
     siempre las del perfil en uso; si otra ventana lo cambia, o si esta ya se va a otro, lo de aquí no se guarda más: caería
     en la lista del perfil nuevo. */
  // en el panel de VS Code no: su estado (vscode/server.js, STATE_KEYS) guarda los repos y no los perfiles
  const PROFILES = !HOST && !EMBED && !window.GBSessionSecrets;
  const profileAtStart = PROFILES ? GB.profiles.read(U.store) : null;
  let leaving = false;
  const ownsFollowed = () => !leaving && (!PROFILES || (GB.profiles.read(U.store)?.active ?? null) === (profileAtStart?.active ?? null));
  /** Los repos de la cuenta llegan solos nada más que al principal: un perfil recién hecho se queda con lo que se le ponga. */
  const autoImport = () => !profileAtStart || GB.profiles.current(profileAtStart).main === true;
  const saveOwners = () => ownsFollowed() && U.store.set('owners', Object.keys(followedOwners).length ? followedOwners : null);

  const OWNER_REFRESH = 30 * 60 * 1000; // cada cuánto se renueva la lista de una organización seguida
  const OWNER_SEEN_MAX = 1000; // los nombres ya vistos que se recuerdan de cada una: diez páginas de su lista
  const followedOwners = (() => {
    // organización (o tarea, «curso/tarea-1-*», U.ownerKey) -> nombres de repos ya vistos en su lista. Una versión
    // anterior a las tareas no reconoce esas claves y las salta: sigue leyendo las de las organizaciones
    const v = HOST ? null : U.store.get('owners', null); // en el anfitrión no se sigue ninguna organización
    const out = {};
    if (v && typeof v === 'object')
      for (const [k, names] of Object.entries(v)) {
        const who = U.parseOwner('@' + k);
        if (who && U.ownerKey(who) === k && Array.isArray(names)) out[k] = names.filter((n) => typeof n === 'string');
      }
    return out;
  })();
  /* La última lista de cada organización seguida, con el último push de cada repo: la constelación dibuja los que no
     tienen pestaña como galaxias tenues. Solo en memoria: llega al seguirla y en cada renovación (OWNER_REFRESH). */
  const ownerLists = {};
  /* De una organización con más de 100 repos (una lista con `next`): la ruta de la página que sigue y si ya se pidió
     alguna más con el botón de la constelación. También en memoria: al recargar vuelve a la primera página. */
  const ownerMore = {};
  const STAGGER = 700; // los repos que arrancan juntos, escalonados: GitHub no recibe todo a la vez
  /** Clave de un repo (de su fuente o de { owner, name }): con ella se guarda lo suyo (fijadas, filtro, logros). */
  /** Los proyectos de GitLab llevan "gitlab:" delante (en la clave, en lo que se guarda y en la URL). */
  const hostPrefix = (src) => (src.host === 'gitlab' ? 'gitlab:' : src.host === 'codeberg' ? 'codeberg:' : src.host === 'forgejo' ? 'forgejo:' : src.host === 'bitbucket' ? 'bitbucket:' : src.host === 'bitbucketdc' ? 'bitbucketdc:' : src.host === 'azure' ? 'azure:' : src.host === 'huggingface' ? 'huggingface:' : src.host === 'gerrit' ? 'gerrit:' : src.host === 'local' ? 'local:' : '');
  /** Los servicios que no son GitHub, con el nombre que lleva su etiqueta. */
  const FORGES = { gitlab: 'GitLab', codeberg: 'Codeberg', forgejo: 'Forgejo', bitbucket: 'Bitbucket', bitbucketdc: 'Bitbucket', azure: 'Azure DevOps', huggingface: 'Hugging Face', gerrit: 'Gerrit' };
  /** Las claves de un GitLab propio llevan su host: lo guardado de `grupo/proyecto` en gitlab.com no se mezcla con el suyo. */
  const keyPrefix = (src) =>
    src.host === 'gitlab' && GITLAB_URL ? `gitlab@${new URL(GITLAB_URL).host}:` : src.host === 'forgejo' && FORGE_URL ? `forgejo@${new URL(FORGE_URL).host}:` : src.host === 'bitbucketdc' && BITBUCKET_URL ? `bitbucketdc@${new URL(BITBUCKET_URL).host}:` : hostPrefix(src);
  const keyOf = (src) => `${keyPrefix(src)}${src.owner || 'demo'}/${src.name || ''}`.toLowerCase();
  /** Nombre a la vista (el del servicio, ya cargado) y el escrito, que es el que se guarda (de él sale la clave). */
  const nameOf = (tab) => `${tab.source.data.repo.owner}/${tab.source.data.repo.name}`;
  const savedName = (tab) => `${hostPrefix(tab.source)}${tab.source.owner}/${tab.source.name}`;
  /** El servidor propio del que sale un repo, como `[parámetro de la URL, dirección]`, o null si es el del servicio. */
  const ownServer = (src) => {
    const own = { github: ['api', API_URL], gitlab: ['gitlab', GITLAB_URL], forgejo: ['forge', FORGE_URL], bitbucketdc: ['bitbucket', BITBUCKET_URL] }[src.host || 'github'];
    return own?.[1] ? [own[0], GB.qr.bare(own[1])] : null; // va a un enlace que se comparte: sin lo que traiga después de la ruta
  };
  /** El enlace que abre el repo de `tab` con el commit `sha` (ítem 269), o null si otra persona no lo podría abrir. En la app
      de escritorio y en la extensión de VS Code la página vive en este equipo (en VS Code, además, en una dirección con la
      clave que da el token): ahí el enlace es a la web, que no llega a un servidor propio ni a Gerrit. */
  const commitLink = (tab, sha) => {
    const src = tab.source;
    const app = !!desktop || window.GBSessionSecrets === true;
    const server = ownServer(src);
    if (!GB.clone.urlOf(src) || (app && (server || src.host === 'gerrit'))) return null;
    return GB.search.commitUrl(app ? $('link[rel="canonical"]').href : location.href, savedName(tab), sha, server);
  };
  /** El enlace que abre el repo de `tab` en otro equipo (ítem 311), o null si no llegaría. */
  const repoLink = (tab) => {
    const server = ownServer(tab.source);
    const page = GB.clone.urlOf(tab.source) && GB.qr.pageFor({ page: location.href, web: $('link[rel="canonical"]').href, app: !!desktop || window.GBSessionSecrets === true, host: tab.source.host, server: server?.[1] });
    return page ? GB.search.commitUrl(page, savedName(tab), null, server) : null;
  };
  const realTabs = () => tabs.filter((x) => !x.demo);
  const filterOf = (tab) => (tab.demo ? tab.source.filter || '' : U.store.get('filter:' + tab.key, ''));

  /** La fuente de un repo de GitHub, de un proyecto de GitLab o de un repo de Codeberg, con lo que se recuerda de él: su
      filtro y sus ramas fijadas. El token de GitHub va solo a la fuente de GitHub, y el de GitLab,
      el de Codeberg, el de Bitbucket, el de Azure DevOps y el de Hugging Face, cada uno solo a la suya, y el de un Bitbucket propio solo a ese servidor (un Forgejo
      propio no recibe ninguno). */
  function sourceFor({ host, owner, name }) {
    const key = keyOf({ host, owner, name });
    const remembered = { depth: settings.depth, marks: settings.marks, filter: U.store.get('filter:' + key, ''), pins: U.store.get('pins:' + key, []) };
    if (host === 'local') return new GB.LocalGitSource({ id: owner, name, ...remembered });
    if (host === 'azure') return new GB.AzureSource({ owner, name, token: settings.azureToken, ...remembered });
    if (host === 'huggingface') return new GB.HuggingFaceSource({ owner, name, token: settings.hfToken, ...remembered });
    if (host === 'gerrit') return new GB.GerritSource({ owner, name, ...remembered }); // sin token; las consultas, por la app de escritorio
    if (host === 'bitbucketdc') return new GB.BitbucketServerSource({ owner, name, webUrl: BITBUCKET_URL, serverToken: settings.bbdcToken, ...remembered });
    if (host === 'bitbucket') return new GB.BitbucketSource({ owner, name, token: settings.bitbucketToken, ...remembered });
    if (host === 'codeberg') return new GB.CodebergSource({ owner, name, token: settings.codebergToken, ...remembered });
    if (host === 'forgejo') return new GB.CodebergSource({ owner, name, webUrl: FORGE_URL, avatars: desktop, serverToken: settings.forgeToken, ...remembered });
    if (host === 'gitlab') return new GB.GitLabSource({ path: `${owner}/${name}`, token: settings.gitlabToken, webUrl: GITLAB_URL, avatars: desktop, ...remembered });
    // en modo anfitrión, el token de relleno: GraphBranch usa GraphQL y el anfitrión pone el del repo abierto
    return new GB.GitHubSource({ owner, name, token: HOST ? GB.host.TOKEN : GB.GitHubSource.tokenFor(owner, settings.token, settings.accounts), apiUrl: API_URL, ...remembered });
  }

  /** Suma una pestaña al final, con su fuente, sin mostrarla ni arrancarla. */
  function addTab(src) {
    const tab = { key: keyOf(src), demo: !!src.data.repo.demo, alias: '', source: null, layout: null, game: null, unread: 0, status: null, el: null, startTimer: 0 };
    if (!tab.demo) tab.alias = U.cleanAlias(U.store.get('alias:' + tab.key, '')); // el alias es de este navegador, por repo
    tab.game = new GB.Game(gameHooks(tab));
    tab.game.load(tab.key); // cada repo tiene sus logros, su nivel y su misión
    setSource(tab, src);
    tabs.push(tab);
    shareQuota();
    return tab;
  }

  /** Le da a una pestaña su fuente (al seguir el repo, o al reconectarlo con otro token). */
  function setSource(tab, src) {
    clearTimeout(tab.startTimer);
    tab.source?.stop();
    tab.source = src;
    tab.layout = new GB.Layout();
    tab.status = null;
    // lo que emita una fuente que ya no es la de su pestaña (se cerró o se reemplazó) no se escucha
    src.on('update', (u) => tab.source === src && onUpdate(tab, u));
    src.on('status', (s) => tab.source === src && onStatus(tab, s));
    if (tab === active) {
      source = src;
      layout = tab.layout;
      clearPathFilter();
    }
  }

  /** Arranca la fuente de una pestaña, ahora o dentro de `delay` ms. */
  function startTab(tab, delay = 0) {
    const src = tab.source;
    clearTimeout(tab.startTimer);
    const go = () => {
      if (tab.source !== src) return;
      if (paused) src.setPaused(true); // se pausó mientras esperaba su turno
      src.start();
    };
    if (delay) tab.startTimer = setTimeout(go, delay);
    else go();
  }

  /** La cuota de cada servicio es una para todos sus repos seguidos: cada fuente cuida su parte. */
  function shareQuota() {
    const real = realTabs();
    for (const x of real) x.source.share = real.filter((y) => y.source.host === x.source.host).length;
  }

  /** Deja de seguir un repo. Si era el que estaba a la vista, pasa al de al lado (o a la demo). */
  function removeTab(tab, { replace = true } = {}) {
    const i = tabs.indexOf(tab);
    if (i < 0) return;
    const near = nextTo(tab);
    clearTimeout(tab.startTimer);
    if (diffKey === tab.key) diffView.reset(); // los cambios abiertos (o guardados) eran suyos
    tab.source.stop();
    tab.source = null;
    tabs.splice(i, 1);
    tab.el?.remove();
    feed.drop(tab.key);
    shareQuota();
    if (tab === active) {
      active = null;
      if (replace) {
        if (near) showTab(near);
        else startDemo();
      }
    }
    saveTabs();
    pruneOwners();
    renderTabs();
  }

  /** El botón de cerrar de una pestaña: si tenía el foco, pasa a la pestaña que queda en su lugar. */
  function closeTab(tab) {
    const hadFocus = tab.el?.contains(document.activeElement);
    const next = nextTo(tab);
    removeTab(tab);
    if (!hadFocus) return;
    if (next?.el?.isConnected && !el.repoTabs.hidden) next.el.querySelector('.rt-main').focus();
    else el.repoInput.focus();
  }

  /**
   * Muestra un repo seguido: su grafo, sus cifras y su estado. Los demás siguen consultando atrás.
   * `force`: vuelve a armar la vista aunque ya fuera el repo a la vista (se reconectó).
   */
  function showTab(tab, { force = false } = {}) {
    if (tab === active && !force) return;
    const prev = active;
    active = tab;
    // lo que se abre siempre se ve: si es de otro proyecto que el elegido, vuelven todos
    if (group && !inGroup(tab)) saveGroup('');
    source = tab.source;
    clearPathFilter();
    authorFilter = initialAuthor || U.store.get('author:' + tab.key, ''); // ?author=ana manda sobre lo guardado, solo al abrir
    initialAuthor = '';
    setUrlParam('author', authorFilter);
    firstParentOn = initialFirstParent ?? U.store.get('firstparent:' + tab.key, false) === true; // ?firstparent=1 manda sobre lo guardado, solo al abrir
    initialFirstParent = null;
    setUrlParam('firstparent', firstParentOn ? '1' : '');
    $('#graph-firstparent').checked = firstParentOn;
    branchView = initialBranchView || loadBranchView(tab.key); // la URL manda sobre lo guardado, solo al abrir
    if (initialBranchView) U.store.set('bview:' + tab.key, branchView);
    initialBranchView = null;
    setBranchViewUrl();
    syncFiltered();
    layout = tab.layout;
    game = tab.game;
    if (commitTab && tab.key !== commitTab) setUrlParam('commit', null); // el commit de la URL era del repo que se deja
    // la demo no se sigue, solo se mira: al pasar a otro repo se cierra
    if (prev && prev !== tab && prev.demo) removeTab(prev);
    replay.stop(true);
    diffView.reset(); // los cambios que se veían eran de otro repo
    tv.attract = false;
    tv.lastSwitch = Date.now();
    clearTimeout(filterTimer); // un filtro a medio escribir era para el repo anterior
    tab.unread = 0;
    graph2d.clear();
    graph3d?.clear();
    paintAgentGraph(); // la leyenda de las interacciones ya es la del repo nuevo (con lo que tenga cargado)
    graph3d?.world?.load(tab.key); // y sus ramas descubiertas en el modo vuelo
    graph3d?.gx?.reset(); // los archivos que se habían pedido eran de otro repo
    followUI(true);
    lowerThird(null);
    // nada de otro repo: ni sus cifras ni su grafo (el Replay lo reproduciría si este no carga)
    lastRender = null;
    clearStats();
    renderGame();
    // de otro servicio, con su prefijo (el que entiende la caja): sin él, pulsar «Conectar» abriría el repo de GitHub de ese nombre
    // una carpeta de esta máquina se abre con su botón, no escribiendo su id: la caja queda vacía
    const local = tab.source.host === 'local';
    const prefix = local ? '' : hostPrefix(tab.source);
    el.repoInput.value = tab.demo || local ? '' : prefix ? savedName(tab) : nameOf(tab);
    el.repoPrefix.hidden = !!prefix;
    el.repoInput.setCustomValidity('');
    el.branchFilter.value = filterOf(tab);
    renderRepo(source.data.repo);
    practice.attach(source);
    if (!source.custom) {
      setUrlParam('practice', null);
      setUrlParam('solution', null);
    }
    saveTabs();
    renderTabs();
    status = tab.status;
    if (source.data.loaded) {
      const { data, L } = drawGraph(true);
      feed.setDefaultBranch(data.repo.defaultBranch);
      renderSummary(data, L);
      if (initialText && L.nodes.length) startUrlText();
      if (initialCommit && L.nodes.length) startUrlCommit();
      if (initialPr && L.nodes.length) startUrlPr();
      if (initialProject && L.nodes.length) openProject();
      if (initialQuery && L.nodes.length) startUrlQuery();
      if (initialPath && L.nodes.length) startUrlPath(); // la demo y los repos ya cargados no pasan por onUpdate
      if (initialConflicts && L.nodes.length) startUrlConflicts();
    } else if (status?.state === 'error') showFailure(status);
    else showOverlay('loading', tab.demo ? i18n.msg('overlay.demoLoading') : i18n.msg('overlay.loading', { repo: nameOf(tab) }));
    renderStatus();
  }

  /** Reanuda todo: seguir un repo nuevo (o volver a la demo) saca de la pausa, como siempre. */
  function resume() {
    if (paused) setPaused(false);
  }

  /** El aviso del campo del repo (vacío: ninguno). */
  function repoNote(text) {
    el.repoInput.setCustomValidity(text);
    if (text) el.repoInput.reportValidity();
  }

  /** Conectar: sigue el repo (además de los que ya se siguen) y lo muestra; si ya se seguía, lo muestra.
      Con org:nombre o @usuario, los repos de esa organización o ese usuario (connectOwner). */
  function connectRepo(input) {
    const parsed = U.parseRepo(input);
    if (!parsed) {
      const grp = U.parseGroup(input);
      if (grp) return connectGroup(grp.group);
      const who = U.parseOwner(input);
      if (who) return connectOwner(who);
      return repoNote(t('repo.invalid'));
    }
    let tab = tabs.find((x) => x.key === keyOf(parsed));
    if (tab) {
      // conectarse otra vez a uno que quedó sin conexión es reintentar
      if (tab.status?.state === 'error') tab.source.refreshNow();
    } else {
      if (realTabs().length >= MAX_REPOS) return repoNote(t('repo.limit'));
      resume();
      tab = addTab(sourceFor(parsed));
      startTab(tab);
    }
    repoNote('');
    showTab(tab);
  }

  // en los avisos, la tarea aislada (FSI…PDI): en árabe, el «-*» del final saltaba al otro lado («*-curso/tarea-1»)
  const iso = (x) => '\u2068' + x + '\u2069';

  /**
   * org:nombre o @usuario: sigue sus repos de push más reciente (sin forks ni archivados), cada uno en
   * su pestaña, hasta el tope, y muestra el más reciente. La lista se arma al conectar (una o dos
   * consultas a GitHub); lo que se guarda y comparte son los repos, como si se hubieran escrito uno a uno.
   * `who` es lo que da U.parseOwner: con `prefix` (org:curso/tarea-1-*, una tarea de GitHub Classroom), solo
   * los de esa lista cuyo nombre empieza así, seguidos aparte de la organización entera (con la clave de
   * U.ownerKey): su renovación, sus eventos y sus galaxias sin pestaña son solo los de la tarea.
   */
  async function connectOwner(who, { refresh = false } = {}) {
    const { owner, prefix = '' } = who;
    const key = U.ownerKey(who);
    const label = prefix ? iso(key) : owner;
    if (realTabs().length >= MAX_REPOS) return refresh ? undefined : repoNote(t('repo.limit'));
    if (!refresh) el.repoForm.setAttribute('aria-busy', 'true');
    let list;
    try {
      list = await GB.GitHubSource.ownerRepos(owner, { token: GB.GitHubSource.tokenFor(owner, settings.token, settings.accounts), apiUrl: API_URL, prefix });
    } catch (err) {
      return refresh ? undefined : repoNote(i18n.text(err.msg || err.message));
    } finally {
      if (!refresh) el.repoForm.removeAttribute('aria-busy');
    }
    if (!list.length) return refresh ? undefined : repoNote(prefix ? t('owner.emptyPrefix', { owner, prefix: iso(prefix) }) : t('owner.empty', { owner }));
    // se dejó de seguir mientras llegaba la lista (se cerró su último repo): no se guarda de nuevo ni reabre nada
    if (refresh && !followedOwners[key]) return;
    const seen = followOwner(key, list);
    const fresh = list.filter((p) => !tabs.some((x) => x.key === keyOf(p)) && (!refresh || !seen.has(p.name)));
    if (refresh) {
      const room = fresh.slice(0, Math.max(0, MAX_REPOS - realTabs().length));
      if (!room.length) return;
      resume();
      room.forEach((p, i) => startTab(addTab(sourceFor(p)), i * STAGGER));
      saveTabs();
      renderTabs();
      feed.toast({ kind: 'other', title: i18n.msg('owner.followed', { owner: label }), detail: room.map((p) => p.name).join(', '), time: Date.now() });
      return;
    }
    // el tope se mira otra vez: mientras llegaba la lista pudieron sumarse otros repos
    const add = fresh.slice(0, Math.max(0, MAX_REPOS - realTabs().length));
    if (fresh.length && !add.length) return repoNote(t('repo.limit'));
    resume();
    add.forEach((p, i) => startTab(addTab(sourceFor(p)), i * STAGGER));
    repoNote('');
    // a la vista, el de push más reciente (ya seguido o recién sumado)
    showTab(list.map((p) => tabs.find((x) => x.key === keyOf(p))).find(Boolean));
    if (!add.length) return; // ya se seguían todos
    // si ese ya estaba a la vista, showTab no hizo nada: las pestañas nuevas se dibujan y se guardan aquí (pasaba al
    // seguir la organización entera con una tarea suya ya abierta, o al volver a escribir org:nombre)
    saveTabs();
    renderTabs();
    const more = fresh.length > add.length ? t('owner.limited', { owner: label, max: MAX_REPOS }) : '';
    const detail = [add.map((p) => p.name).join(', '), more].filter(Boolean).join(' · ');
    feed.toast({ kind: 'other', title: i18n.msg('owner.followed', { owner: label }), detail, time: Date.now() });
  }

  /** La organización (o la tarea) de la clave `key` queda seguida con su lista: lo que ya se vio de ella no vuelve a
      avisar como nuevo, y sus repos sin pestaña van a la constelación. → lo que ya se había visto antes de esta lista. */
  function followOwner(key, list) {
    // con más páginas ya traídas a la constelación, la renovación (solo la primera) se suma a ellas, y un repo de
    // esas páginas que recibe un push y sube a la primera ya se había visto: no se abre como nuevo
    const deep = ownerMore[key]?.deep;
    const known = deep ? ownerLists[key] || [] : [];
    const seen = new Set([...(followedOwners[key] || []), ...known.map((p) => p.name)]);
    followedOwners[key] = list.map((p) => p.name).concat([...seen]).filter((n, i, a) => a.indexOf(n) === i).slice(0, OWNER_SEEN_MAX);
    saveOwners();
    ownerLists[key] = GB.constellation.mergeList(known, list.slice(0, GB.constellation.ORG_MAX), true);
    if (!deep) ownerMore[key] = Object.assign(ownerMore[key] || { deep: false }, { next: list.next || '' }); // el mismo objeto: moreOf lo compara
    return seen;
  }

  /**
   * «Mis repos»: todo lo que ve el token de GitHub, los repos del usuario del token (también los privados) y los de
   * cada organización a la que pertenece (GitHubSource.viewerOwners, y ownerRepos por dueño: una o dos consultas cada
   * uno). Cada dueño queda seguido como con @usuario u org:nombre: su lista se renueva cada 30 minutos y sus repos sin
   * pestaña son galaxias tenues de la constelación. Las pestañas libres se reparten (U.spreadRepos): primero una para
   * cada dueño que no tiene ninguna, después los repos de push más reciente. Un dueño que se queda sin pestaña no se
   * sigue (pruneOwners lo dejaría al cerrar cualquier pestaña) y el aviso lo nombra.
   *
   * También corre sola (Benjamin, 2026-12-02: «esperaba que fuera solo»): con `auto`, al guardar un token nuevo en
   * Ajustes y al abrir la app si este navegador todavía no importó la cuenta (autoAccount); con `onlyNew`, en cada
   * renovación de las organizaciones seguidas, solo las cuentas del token que nunca se siguieron (una organización a la
   * que se entró después). Las que ya se siguieron quedan en 'mine': una que se dejó de seguir no vuelve sola. Lo que
   * corre solo no abre Ajustes ni avisa en el campo si falla (lo dicen las pestañas), y la renovación no cambia el repo
   * a la vista; tampoco la importación que completa una cortada por el tope anterior (`stay`).
   */
  let accountBusy = false;
  const mineSeen = () => {
    const v = U.store.get('mine', null);
    return v && Array.isArray(v.owners) ? v.owners.filter((o) => typeof o === 'string') : null;
  };
  /** ¿«Mis repos» se importó con un tope menor que el de ahora y lo llenó? Entonces quedaron repos sin pestaña solo por
      el tope: al abrir se vuelve a importar una vez ('mineMax' guarda el tope de la última importación completa). */
  const cutImport = (saved) => {
    const max = U.store.get('mineMax', OLD_MAX_REPOS);
    return !!mineSeen() && max < MAX_REPOS && saved >= max;
  };
  async function connectAccount({ auto = false, onlyNew = false, stay = false } = {}) {
    const token = settings.token;
    const quiet = auto || onlyNew;
    if (HOST || !token) return quiet ? undefined : openSettings();
    if (quiet && !autoImport()) return;
    if (accountBusy) return; // ya se está pidiendo
    accountBusy = true;
    if (!onlyNew) {
      el.repoForm.setAttribute('aria-busy', 'true');
      el.mineBtn.disabled = true;
    }
    let lists;
    try {
      const { login, orgs } = await GB.GitHubSource.viewerOwners({ token, apiUrl: API_URL });
      const known = new Set(onlyNew ? [...(mineSeen() || []), ...Object.keys(followedOwners)].map((o) => o.toLowerCase()) : []);
      lists = await Promise.all(
        [login, ...orgs].filter((owner) => !known.has(owner.toLowerCase())).map((owner) =>
          GB.GitHubSource.ownerRepos(owner, { token: GB.GitHubSource.tokenFor(owner, token, settings.accounts), apiUrl: API_URL }).then(
            (list) => ({ owner, list }),
            // una organización que no deja ver sus repos (con SSO que el token no autorizó, 403) queda sin repos; sin
            // cuota o sin red, no se sigue nada: el campo lo dice
            (err) => (err.kind === 'rate' || err.kind === 'network' ? Promise.reject(err) : { owner, list: [] }),
          ),
        ),
      );
    } catch (err) {
      return quiet ? undefined : repoNote(i18n.text(err.msg || err.message));
    } finally {
      accountBusy = false;
      if (!onlyNew) {
        el.repoForm.removeAttribute('aria-busy');
        el.mineBtn.disabled = false;
      }
    }
    if (settings.token !== token) return; // el token cambió mientras llegaban las listas: el nuevo importa lo suyo
    lists = lists.filter((x) => x.list.length);
    if (!lists.length) return quiet ? undefined : repoNote(t('account.empty'));
    const open = new Set(tabs.map((x) => x.key));
    const add = U.spreadRepos(
      lists.map((x) => x.list),
      Math.max(0, MAX_REPOS - realTabs().length),
      (p) => open.has(keyOf(p)),
    );
    if (add.length) resume();
    add.forEach((p, i) => startTab(addTab(sourceFor(p)), i * STAGGER));
    const followed = lists.filter((x) => ownerHasTab({ owner: x.owner }));
    const left = lists.filter((x) => !followed.includes(x));
    if (!followed.length) return quiet ? undefined : repoNote(t('repo.limit'));
    for (const x of followed) followOwner(Object.keys(followedOwners).find((k) => k.toLowerCase() === x.owner.toLowerCase()) || x.owner, x.list);
    U.store.set('mine', { owners: [...new Set([...(mineSeen() || []), ...followed.map((x) => x.owner)])] });
    if (!onlyNew) U.store.set('mineMax', MAX_REPOS);
    const at = (p) => Date.parse(p.pushedAt) || 0;
    const recent = followed.flatMap((x) => x.list).sort((a, b) => at(b) - at(a));
    if (!onlyNew) {
      repoNote('');
      // a la vista, el de push más reciente de todos (ya seguido o recién sumado)
      if (!stay) showTab(recent.map((p) => tabs.find((x) => x.key === keyOf(p))).find(Boolean));
    }
    if (stay && !add.length) return; // no faltaba ninguno: nada que avisar
    if (add.length) {
      saveTabs(); // si el más reciente ya estaba a la vista, showTab no hizo nada (como en connectOwner)
      renderTabs();
    }
    const ghosts = recent.filter((p) => !tabs.some((x) => x.key === keyOf(p))).length;
    const detail = [
      followed.map((x) => `${x.owner} (${U.fmtNum(x.list.length)})`).join(', '),
      ghosts ? t('account.ghosts', { n: U.fmtNum(ghosts) }) : '',
      left.length && !onlyNew ? t('account.left', { owners: left.map((x) => x.owner).join(', ') }) : '',
    ].filter(Boolean);
    feed.toast({ kind: 'other', title: i18n.msg('account.followed'), detail: detail.join(' · '), time: Date.now() });
  }

  /**
   * group:ruta: sigue los proyectos de un grupo de GitLab (con sus subgrupos) de actividad más reciente,
   * cada uno en su pestaña, hasta el tope. A diferencia de org:nombre no queda seguido: la lista se
   * arma una vez, al conectar, y lo que se guarda y comparte son los proyectos.
   */
  async function connectGroup(group) {
    if (realTabs().length >= MAX_REPOS) return repoNote(t('repo.limit'));
    el.repoForm.setAttribute('aria-busy', 'true');
    let list;
    try {
      list = await GB.GitLabSource.groupProjects(group, { token: settings.gitlabToken, webUrl: GITLAB_URL });
    } catch (err) {
      return repoNote(i18n.text(err.msg || err.message));
    } finally {
      el.repoForm.removeAttribute('aria-busy');
    }
    if (!list.length) return repoNote(t('owner.empty', { owner: group }));
    const fresh = list.filter((p) => !tabs.some((x) => x.key === keyOf(p)));
    const add = fresh.slice(0, Math.max(0, MAX_REPOS - realTabs().length));
    if (fresh.length && !add.length) return repoNote(t('repo.limit'));
    resume();
    add.forEach((p, i) => startTab(addTab(sourceFor(p)), i * STAGGER));
    repoNote('');
    showTab(list.map((p) => tabs.find((x) => x.key === keyOf(p))).find(Boolean));
    if (!add.length) return;
    saveTabs();
    renderTabs();
    const more = fresh.length > add.length ? t('owner.limited', { owner: group, max: MAX_REPOS }) : '';
    feed.toast({ kind: 'other', title: i18n.msg('owner.followed', { owner: group }), detail: [add.map((p) => p.name).join(', '), more].filter(Boolean).join(' · '), time: Date.now() });
  }

  /** Vuelve a mirar la lista de cada organización seguida: los repos nuevos se suman solos. */
  function refreshOwners() {
    if (paused || away()) return;
    Object.keys(followedOwners).forEach((key, i) => setTimeout(() => connectOwner(U.parseOwner('@' + key), { refresh: true }), i * STAGGER));
    if (settings.token && mineSeen()) connectAccount({ onlyNew: true }); // y las cuentas nuevas del token
  }

  /** Lo seguido, por dueño (en minúsculas): org:curso y org:curso/tarea-1-* son del mismo, que tiene un solo feed de eventos. */
  function ownerFollows() {
    const by = new Map();
    for (const key of Object.keys(followedOwners)) {
      const who = U.parseOwner('@' + key);
      const low = who.owner.toLowerCase();
      by.set(low, (by.get(low) || []).concat(who));
    }
    return by;
  }

  /* Los eventos de cada organización seguida: una consulta (con ETag) para todos sus repos. Solo se
     muestran los de repos sin pestaña propia (los demás ya los trae su pestaña) y, de una tarea, los de sus
     repos; si la organización no existe como tal (un usuario) o no hay eventos visibles, no se muestra nada. */
  const ORG_EVENTS_EVERY = 5 * 60 * 1000;
  const orgFeeds = new Map(); // organización (en minúsculas) -> { token, feed }
  async function pollOrgEvents() {
    if (paused || away() || EMBED) return;
    for (const [low, follows] of ownerFollows()) {
      const owner = follows[0].owner;
      let entry = orgFeeds.get(low);
      const tk = GB.GitHubSource.tokenFor(owner, settings.token, settings.accounts);
      if (!entry || entry.token !== tk) {
        entry = { token: tk, feed: GB.GitHubSource.orgFeed(owner, { token: tk, apiUrl: API_URL }), first: true };
        orgFeeds.set(low, entry);
      }
      let acts;
      try {
        acts = await entry.feed.poll();
      } catch {
        continue; // sin red o sin cuota: se intenta en el próximo ciclo
      }
      const key = 'org:' + low;
      const open = new Set(realTabs().map((x) => x.key));
      acts = acts.filter((a) => !open.has(a.repoFull.toLowerCase()) && follows.some((who) => U.ownerMatch(who, a.repoFull.split('/')[1])));
      for (const a of acts) {
        a.repo = key;
        a.repoName = a.repoFull;
      }
      feed.add(acts, { live: !entry.first });
      entry.first = false;
    }
  }

  /** ¿Hay una pestaña de GitHub de lo que sigue `who` (un dueño, o una tarea con su prefijo)? */
  function ownerHasTab(who) {
    const low = who.owner.toLowerCase();
    return realTabs().some((x) => !['gitlab', 'codeberg', 'forgejo', 'bitbucket', 'bitbucketdc', 'azure', 'huggingface', 'gerrit', 'local'].includes(x.source.host) && String(x.source.owner).toLowerCase() === low && U.ownerMatch(who, x.source.name));
  }

  /** Una organización (o una tarea) deja de seguirse cuando se cierra el último de sus repos. */
  function pruneOwners() {
    let changed = false;
    for (const key of Object.keys(followedOwners)) {
      const who = U.parseOwner('@' + key);
      const low = who.owner.toLowerCase();
      if (!ownerHasTab(who)) {
        delete followedOwners[key];
        delete ownerLists[key];
        delete ownerMore[key];
        // sus eventos, solo si no queda nada más seguido de ese dueño: el feed es uno por organización
        if (!ownerFollows().has(low)) {
          orgFeeds.delete(low);
          feed.drop('org:' + low);
        }
        changed = true;
      }
    }
    if (changed) saveOwners();
  }

  /** La demo: una pestaña más mientras se mira (no se guarda). Si ya estaba, empieza de nuevo. */
  function startDemo() {
    setAll(false, { save: false }); // se mira un repo solo
    const old = tabs.find((x) => x.demo);
    if (old) removeTab(old, { replace: false });
    resume();
    const tab = addTab(new GB.DemoSource());
    startTab(tab);
    showTab(tab);
  }

  /** La práctica de git: una pestaña como la demo, pero que solo cambia con los comandos que se escriben.
      Sin ejercicio dado, empieza por el primero que falta. */
  function startPractice(index, custom = null, solution = false) {
    wantAll = false; // un ?all=1 que esperaba otro repo no se abre encima de la práctica
    setAll(false, { save: false }); // se mira un repo solo
    const old = tabs.find((x) => x.demo);
    if (old) removeTab(old, { replace: false });
    resume();
    if (index == null && !custom) {
      const solved = new Set(U.store.get('practice', []));
      index = Math.max(0, GB.gitsim.EXERCISES.findIndex((ex) => !solved.has(ex.id)));
    }
    const tab = addTab(new GB.PracticeSource(index, custom));
    const source = tab.source;
    source.solutionOn = !!(solution && custom?.solution?.length);
    startTab(tab);
    showTab(tab);
    practice.focus();
    // el enlace del ejercicio queda en la barra, para copiarlo; al salir de la práctica se quita
    setUrlParam('practice', custom ? GB.gitsim.encodeExercise(source.custom.spec, { solution: source.solutionOn }) : null);
    setUrlParam('solution', source.solutionOn ? '1' : null);
  }

  /** Ensayar un comando: la copia en memoria del repo real a la vista (sus ramas y commits ya cargados), en una pestaña
      como la de la práctica. Lo que se escribe solo cambia la copia: no hay escritura ni consulta a la API.
      `data`: los datos de la fuente real (por defecto, la de la pestaña a la vista). */
  function startRehearsal(data = source?.data) {
    wantAll = false;
    setAll(false, { save: false }); // se mira un repo solo
    if (!data || data.repo.demo || !data.loaded) return;
    const git = GB.gitsim.fromData(data);
    if (!git) return;
    const old = tabs.find((x) => x.demo);
    if (old) removeTab(old, { replace: false });
    resume();
    const tab = addTab(new GB.PracticeSource(0, null, { git, owner: data.repo.owner, name: data.repo.name, data }));
    startTab(tab);
    showTab(tab);
    practice.focus();
  }

  /** ¿Se puede ensayar sobre lo que se ve? Solo un repo real ya cargado y con ramas. Y ¿se puede clonar? */
  function updateRehearse() {
    const d = source?.data;
    el.rehearseBtn.hidden = HOST || !(d && !d.repo.demo && d.loaded && d.branches.size);
    cl.btn.hidden = EMBED || !GB.clone.urlOf(source); // «Clonar o abrir»: también si no cargó, que un repo privado sin token se clona igual
    $('#qr-btn').hidden = EMBED || HOST || !active || !repoLink(active);
  }

  /** Recuerda qué repos se siguen y cuál está a la vista; la URL los lleva también, para compartirla. */
  function saveTabs() {
    if (EMBED || HOST) return; // un iframe ajeno no pisa los repos que la persona sigue en la app (ni su URL, en el anfitrión)
    if (!ownsFollowed()) return; // ni una ventana del perfil anterior, los del que se eligió después
    const names = realTabs().map(savedName);
    const shown = active && !active.demo ? savedName(active) : null;
    U.store.set('repos', names.length ? names : null);
    U.store.set('repo', shown);
    setUrlRepos(shown ? [shown, ...names.filter((n) => n !== shown)] : names);
  }

  /** Token o profundidad nuevos: cada repo seguido (o los que diga `which`) se vuelve a conectar,
      el de la vista primero. */
  function reconnectAll(which = () => true) {
    resume();
    const order = realTabs()
      .filter(which)
      .sort((a, b) => (b === active) - (a === active));
    order.forEach((tab, i) => {
      feed.drop(tab.key);
      tab.unread = 0;
      setSource(tab, sourceFor({ host: tab.source.host, owner: tab.source.owner, name: tab.source.name }));
      startTab(tab, i * STAGGER);
    });
    shareQuota();
    if (active && !active.demo && order.includes(active)) showTab(active, { force: true });
    else renderTabs();
  }

  /* ---------- pestañas ---------- */

  const setText = (node, text) => node.textContent !== text && (node.textContent = text);

  /** Las pestañas se ven con más de un repo; con uno solo, el título del grafo ya dice cuál es. Delante, «Todos»:
      la vista conjunta. */
  function renderTabs() {
    const box = el.repoTabs;
    box.hidden = tabs.length < 2;
    el.tabsRow.hidden = box.hidden || EMBED || HOST;
    feed.setMulti(tabs.length > 1);
    const nodes = [];
    for (const part of tabParts()) {
      if (part.name) nodes.push(groupHead(part));
      for (const tab of part.tabs) nodes.push((tab.el ||= makeTabEl(tab)));
    }
    for (const node of [...box.children]) if (!nodes.includes(node)) node.remove(); // las de otro proyecto que el elegido
    nodes.forEach((node, i) => {
      // solo se mueve lo que no está en su lugar: mover una pestaña le quitaría el foco
      if (box.children[i] !== node) box.insertBefore(node, box.children[i] || null);
    });
    for (const tab of tabs) renderTab(tab);
    renderGroupPick();
    feed.setScope(groupNow() ? shownTabs().map((x) => x.key) : null);
    if (allOn && tabs.length < 2) setAll(false); // con un solo repo no hay nada que juntar
    else if (allOn) syncAll();
    else if (wantAll && tabs.length > 1) {
      // ?all=1 (o lo recordado) con repos que llegan después, como los de org:nombre
      wantAll = false;
      setAll(true, { save: false });
    }
    renderAllTab();
    paintAgentsScope();
  }

  /* ---------- proyectos: los repos seguidos, agrupados bajo un nombre (js/groups.js) ----------
     Las pestañas y la vista conjunta van por proyecto, y con uno elegido se ven solo sus repos (también en el panel de
     actividad). Los demás se siguen igual. Se guardan en este navegador; ni la demo ni un widget los tienen. */
  const GROUPS = !EMBED && !HOST;
  const readGroups = () => (GROUPS ? GB.groups.clean(U.store.get('groups', null)) : []);
  let groups = readGroups();
  let group = GROUPS ? String(U.store.get('group', '') || '') : ''; // el elegido: su id, NONE (sin proyecto) o '' (todos)
  const groupHeads = new Map(); // id -> el rótulo que va delante de sus pestañas
  const groupIdOf = (tab) => GB.groups.of(groups, tab.key)?.id || GB.groups.NONE;
  const inGroup = (tab) => groupIdOf(tab) === group;
  /** El proyecto elegido, si se puede ver: '' si ya no existe o si no se sigue ninguno de sus repos. */
  const groupNow = () => (group && groups.length && tabs.some(inGroup) ? group : '');

  /** Las pestañas a la vista, repartidas por proyecto: [{ id, name, tabs }]. Con uno elegido (o sin proyectos), en una sola
      parte y sin nombre: no hace falta rotularla. */
  function tabParts() {
    const now = groupNow();
    if (now || !groups.length) return [{ id: now, name: '', tabs: now ? tabs.filter(inGroup) : tabs }];
    const by = new Map(tabs.map((x) => [x.key, x]));
    return GB.groups.split(groups, [...by.keys()]).map((p) => ({ id: p.id, name: p.name || t('group.none'), tabs: p.keys.map((k) => by.get(k)) }));
  }
  const shownTabs = () => tabParts().flatMap((p) => p.tabs);
  const tabShown = (tab) => !groupNow() || inGroup(tab);
  /** La pestaña que queda en el lugar de `tab` al cerrarla: la de al lado de las que se ven. */
  function nextTo(tab) {
    const list = shownTabs();
    const rest = list.filter((x) => x !== tab);
    return rest[Math.min(Math.max(0, list.indexOf(tab)), rest.length - 1)] || tabs.find((x) => x !== tab) || null;
  }

  function saveGroup(id) {
    group = id;
    U.store.set('group', id || null);
  }

  /** Muestra solo un proyecto ('' = todos). El repo a la vista pasa a ser uno de los suyos. */
  function pickGroup(id) {
    saveGroup(id);
    const list = shownTabs();
    if (list.length && !list.includes(active)) showTab(list[0]);
    groupsChanged();
  }

  /** Todo lo que depende de los proyectos, al día. */
  function groupsChanged() {
    renderTabs();
    if (allOn) {
      for (const x of shownTabs()) x.unread = 0; // en la vista conjunta, los que vuelven a verse
      renderTabs();
      renderAllSum();
    }
    if (agentsOn && agentsCombined()) scheduleAgents();
  }

  /** El rótulo de un proyecto delante de sus pestañas; un clic deja solo ese. */
  function groupHead({ id, name }) {
    let b = groupHeads.get(id);
    if (!b) {
      b = document.createElement('button');
      b.type = 'button';
      b.className = 'rt-group';
      b.dir = 'auto';
      b.addEventListener('click', () => {
        pickGroup(id);
        el.groupPick.focus(); // el rótulo ya no está: el foco pasa al selector, que dice cuál se ve
      });
      groupHeads.set(id, b);
    }
    setText(b, name);
    b.title = t('group.to', { name });
    b.setAttribute('aria-label', b.title);
    return b;
  }

  /** El selector de proyecto (con al menos uno que tenga repos seguidos), cada uno con cuántos repos. */
  let groupSig = '';
  function renderGroupPick() {
    const parts = groups.length ? GB.groups.split(groups, tabs.map((x) => x.key)) : [];
    const now = groupNow();
    const opts = [[t('group.all'), ''], ...parts.map((p) => [`${p.name || t('group.none')} (${U.fmtNum(p.keys.length)})`, p.id])];
    el.groupPick.hidden = !parts.some((p) => p.id !== GB.groups.NONE);
    el.groupBtn.classList.toggle('icon-only', !el.groupPick.hidden);
    const sig = JSON.stringify(opts);
    if (sig !== groupSig) {
      groupSig = sig;
      el.groupPick.replaceChildren(...opts.map(([label, id]) => new Option(label, id)));
    }
    if (el.groupPick.value !== now) el.groupPick.value = now;
    // el título de la vista conjunta dice qué proyecto se ve
    setText($('#all-title'), now ? groups.find((g) => g.id === now)?.name || t('group.none') : t('all.title'));
  }

  /** Cambia los proyectos sobre lo guardado ahora (otra ventana pudo tocarlos). → si se pudo guardar. */
  function editGroups(change) {
    const before = U.store.get('groups', null);
    const next = change(GB.groups.clean(before));
    const value = next.length ? next : null;
    U.store.set('groups', value);
    const ok = JSON.stringify(U.store.get('groups', null)) === JSON.stringify(value);
    if (!ok) U.store.set('groups', before); // sin sitio: queda lo de antes
    groups = readGroups();
    setText(el.groupsStatus, ok ? '' : t('profile.full'));
    // el repo a la vista pudo salir del proyecto elegido
    if (groupNow() && !shownTabs().includes(active)) showTab(shownTabs()[0]);
    groupsChanged();
    return ok;
  }

  /** El diálogo: los proyectos (nombre y «Quitar») y los repos seguidos, cada uno con su casilla y su proyecto. */
  function renderGroupsDialog() {
    const ticked = new Set([...el.groupsRepos.querySelectorAll('input:checked')].map((x) => x.value));
    el.groupsList.hidden = !groups.length;
    el.groupsList.replaceChildren(
      ...groups.map((g) => {
        const row = document.createElement('li');
        row.className = 'field-row';
        row.dataset.id = g.id;
        row.innerHTML = `<input type="text" autocomplete="off" maxlength="${GB.groups.NAME_MAX}"><button type="button" class="btn btn-ghost"></button>`;
        const [name, drop] = row.children;
        name.value = g.name;
        name.dir = 'auto';
        name.setAttribute('aria-label', t('group.name'));
        name.addEventListener('change', () => {
          editGroups((list) => GB.groups.rename(list, g.id, name.value));
          const now = groups.find((x) => x.id === g.id)?.name || g.name;
          name.value = now;
          drop.setAttribute('aria-label', `${drop.textContent}: ${now}`);
          renderGroupRepos(new Set([...el.groupsRepos.querySelectorAll('input:checked')].map((x) => x.value)));
        });
        name.addEventListener('keydown', (ev) => ev.key === 'Enter' && name.blur());
        drop.textContent = t('settings.accountRemove');
        drop.setAttribute('aria-label', `${drop.textContent}: ${g.name}`);
        drop.addEventListener('click', () => {
          if (!window.confirm(t('group.confirm', { name: groups.find((x) => x.id === g.id)?.name || g.name }))) return;
          editGroups((list) => GB.groups.remove(list, g.id));
          renderGroupsDialog();
          el.groupName.focus(); // la fila con el foco ya no está
        });
        return row;
      }),
    );
    renderGroupRepos(ticked);
  }
  function renderGroupRepos(ticked) {
    el.groupsRepos.replaceChildren(
      ...realTabs().map((tab) => {
        const name = nameOf(tab);
        const row = document.createElement('li');
        row.innerHTML = '<label><input type="checkbox"> <span></span></label><select></select>';
        const box = row.querySelector('input');
        const sel = row.querySelector('select');
        box.value = tab.key;
        box.checked = ticked.has(tab.key);
        const label = row.querySelector('span');
        label.textContent = tab.alias ? `${tab.alias} · ${name}` : name;
        label.dir = 'ltr';
        sel.setAttribute('aria-label', t('group.of', { repo: name }));
        sel.append(new Option(t('group.none'), ''), ...groups.map((g) => new Option(g.name, g.id)));
        sel.value = GB.groups.of(groups, tab.key)?.id || '';
        sel.addEventListener('change', () => {
          editGroups((list) => GB.groups.assign(list, [tab.key], sel.value));
          sel.value = GB.groups.of(groups, tab.key)?.id || '';
        });
        return row;
      }),
    );
  }
  /** Para la paleta de comandos: el diálogo y cada proyecto que se puede ver. */
  function groupTargets() {
    if (!GROUPS || tabs.length < 2) return [];
    const now = groupNow();
    const parts = groups.length ? GB.groups.split(groups, tabs.map((x) => x.key)).filter((p) => p.id !== now && p.id !== GB.groups.NONE) : [];
    return [
      { id: 'groups', kind: 'group', group: null, label: t('group.title') },
      ...(now ? [{ id: 'group:', kind: 'group', group: '', label: t('group.all') }] : []),
      ...parts.map((p) => ({ id: `group:${p.id}`, kind: 'group', group: p.id, label: t('group.to', { name: p.name }) })),
    ];
  }
  function openGroups() {
    groups = readGroups();
    setText(el.groupsStatus, '');
    el.groupName.value = '';
    el.groupName.setCustomValidity('');
    el.groupsRepos.replaceChildren(); // sin casillas de la vez anterior
    renderGroupsDialog();
    el.groupsDialog.showModal();
  }
  if (GROUPS) {
    el.groupBtn.addEventListener('click', openGroups);
    el.groupPick.addEventListener('change', () => pickGroup(el.groupPick.value));
    $('#groups-close').addEventListener('click', () => el.groupsDialog.close());
    for (const type of ['input', 'blur']) el.groupName.addEventListener(type, () => el.groupName.setCustomValidity(''));
    $('#group-form').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const name = el.groupName.value.trim();
      if (!name) {
        el.groupName.setCustomValidity(t('group.needName'));
        return el.groupName.reportValidity();
      }
      const keys = [...el.groupsRepos.querySelectorAll('input:checked')].map((x) => x.value);
      if (!editGroups((list) => GB.groups.create(list, { id: 'g' + Date.now().toString(36), name, keys }))) return;
      el.groupName.value = '';
      for (const x of el.groupsRepos.querySelectorAll('input:checked')) x.checked = false; // ya están en el suyo
      renderGroupsDialog();
      el.groupName.focus();
    });
    // otra ventana cambió los proyectos: esta los toma (cuál se ve es de cada ventana)
    addEventListener('storage', (ev) => {
      if (ev.key !== null && !ev.key.endsWith(':groups')) return;
      groups = readGroups();
      groupsChanged();
      if (el.groupsDialog.open) renderGroupsDialog();
    });
  }

  /** Un clic en la pestaña de un repo: lo muestra (y deja la vista conjunta, si estaba). */
  function openTab(tab) {
    if (allOn) setAll(false, { save: !tv.on });
    const was = agentsOn && agentsCombined();
    if (was) setAgentsAll(false, { save: !tv.on, render: false }); // el tablero pasa a ser el de ese repo
    showTab(tab);
    if (was) renderAgents();
  }

  function makeTabEl(tab) {
    const node = document.createElement('div');
    node.className = 'rt';
    node.innerHTML = `<button type="button" class="rt-main">
        <span class="rt-dot" aria-hidden="true"></span><span class="rt-name" dir="ltr"></span><span class="rt-n" aria-hidden="true"></span><span class="sr-only rt-sr"></span>
      </button><button type="button" class="rt-close">${GB.Feed.icon('close')}</button>`;
    node.querySelector('.rt-main').addEventListener('click', () => openTab(tab));
    node.querySelector('.rt-close').addEventListener('click', () => closeTab(tab));
    const main = node.querySelector('.rt-main');
    main.addEventListener('dblclick', () => renameTab(tab));
    main.addEventListener('keydown', (ev) => {
      if (ev.key === 'F2' && !ev.altKey && !ev.ctrlKey && !ev.metaKey) {
        ev.preventDefault();
        renameTab(tab);
      }
    });
    return node;
  }

  /** Renombra la pestaña con un alias propio (doble clic o F2): Enter lo guarda, Esc lo deja como estaba y vacío lo quita.
      Solo cambia lo que se ve en la pestaña; el repo, su URL y su título siguen siendo los reales. */
  function renameTab(tab) {
    const node = tab.el;
    if (!node || tab.demo || node.querySelector('.rt-alias')) return;
    const main = node.querySelector('.rt-main');
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'rt-alias';
    input.maxLength = U.ALIAS_MAX;
    input.value = tab.alias || nameOf(tab);
    input.setAttribute('aria-label', t('tabs.rename', { repo: nameOf(tab) }));
    input.title = input.getAttribute('aria-label');
    input.dir = 'auto';
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      const alias = U.cleanAlias(input.value);
      if (save) {
        tab.alias = alias === nameOf(tab) ? '' : alias;
        U.store.set('alias:' + tab.key, tab.alias || null);
      }
      const focused = document.activeElement === input;
      input.remove();
      main.hidden = false;
      renderTab(tab);
      if (focused) main.focus({ preventScroll: true });
    };
    input.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter') {
        ev.preventDefault();
        finish(true);
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        finish(false);
      }
    });
    input.addEventListener('blur', () => finish(true));
    main.hidden = true;
    main.after(input);
    input.focus();
    input.select();
  }

  /** Estado, nombre y novedades sin ver de una pestaña (cambia solo lo que cambió). */
  function renderTab(tab) {
    const node = tab.el;
    if (!node || !tab.source) return;
    const st = tab.status?.state || 'loading';
    const name = nameOf(tab);
    const stateText = tab.demo && st === 'live' ? t('status.demoLive') : t(U.statusKey(tab.status) || 'status.loading');
    const n = tab.unread;
    node.dataset.state = st;
    // con la vista conjunta ninguna pestaña es «la que se ve»: se ven todas
    const shown = tab === active && !allOn && !(agentsOn && agentsCombined());
    node.classList.toggle('on', shown);
    node.classList.toggle('demo', tab.demo);
    const main = node.firstElementChild;
    if (shown) main.setAttribute('aria-current', 'true');
    else main.removeAttribute('aria-current');
    const shownName = tab.alias || name;
    main.title = `${name} · ${stateText}`;
    setText(node.querySelector('.rt-name'), shownName);
    setText(node.querySelector('.rt-n'), n ? (n > 99 ? '99+' : U.fmtNum(n)) : '');
    // el lector de pantalla oye el estado si no es el normal, y cuántas novedades esperan
    const extra = [tab.alias ? name : '', st === 'live' ? '' : stateText, n ? t('tabs.unread', { n }) : ''].filter(Boolean).join(', ');
    setText(node.querySelector('.rt-sr'), extra ? `, ${extra}` : '');
    const close = node.querySelector('.rt-close');
    const label = t('tabs.close', { repo: name });
    if (close.getAttribute('aria-label') !== label) {
      close.setAttribute('aria-label', label);
      close.title = label;
    }
    renderAllTab();
  }

  function setUrlParam(key, value) {
    try {
      const url = new URL(location.href);
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
      history.replaceState(null, '', url);
    } catch {
      /* algunos visores no permiten cambiar la URL */
    }
  }

  /** ?repo=a/b&repo=c/d: los repos seguidos, el de la vista primero. */
  function setUrlRepos(list) {
    try {
      const url = new URL(location.href);
      url.searchParams.delete('repo');
      for (const r of list) url.searchParams.append('repo', r);
      history.replaceState(null, '', url);
    } catch {
      /* algunos visores no permiten cambiar la URL */
    }
  }

  /* ---------- vista conjunta: todos los repos seguidos a la vez, cada uno en su tarjeta (ver overview.js) ---------- */

  let wantAll = false; // ?all=1 o lo recordado: se aplica en cuanto hay más de un repo
  let initialBy = ''; // ?by=login: la persona con que abre el Launchpad
  try {
    initialBy = EMBED ? '' : GB.overview.personParam(new URLSearchParams(location.search));
  } catch {
    /* sin query string */
  }
  /** Pospone un PR del Launchpad un día (o deja de posponerlo); se guarda por repo y número, sin el título; lo vencido se
      limpia al leer. */
  function getPrSnoozes() {
    const saved = U.store.get('prsnooze', null);
    const live = GB.overview.liveSnoozes(saved);
    if (saved && Object.keys(live).length !== Object.keys(saved).length) U.store.set('prsnooze', Object.keys(live).length ? live : null);
    return live;
  }
  function setPrSnooze(id, on) {
    const m = getPrSnoozes();
    if (on) m[id] = Date.now() + GB.overview.SNOOZE_MS;
    else delete m[id];
    U.store.set('prsnooze', Object.keys(m).length ? m : null);
  }

  const overview = GB.overview.mount($('#all-grid'), {
    text: (k, p) => t(k, p),
    num: (n) => U.fmtNum(n),
    ago: (ms) => U.timeAgo(ms),
    dateTime: (ms) => U.fmtDateTime(ms),
    onOpen: (key) => openFromAll(key), // la tarjeta ya no se ve: el foco queda en la pestaña del repo
    onDiff: (key, sha) => openDiff(sha, tabs.find((x) => x.key === key)),
    canDiff: (key) => canDiffTab(tabs.find((x) => x.key === key)),
    diffing: () => diffView.isOpen,
    onStats: (list) => renderAllSum(list),
    prsRoot: $('#all-prs'),
    prsFolded: U.store.get('prsFolded', false) === true, // el Launchpad plegado a su título se recuerda en este navegador
    onPrsFold: (on) => U.store.set('prsFolded', on || null),
    person: initialBy,
    onPerson: (login) => setUrlParam('by', login),
    getPins: () => U.store.get('prpins', []),
    onPin: (id, on) => {
      const set = new Set(U.store.get('prpins', []));
      if (on) set.add(id);
      else set.delete(id);
      U.store.set('prpins', set.size ? [...set] : null);
      if (on) setPrSnooze(id, false); // fijar gana a posponer
    },
    getSnoozes: getPrSnoozes,
    onSnooze: (id, on) => {
      setPrSnooze(id, on);
      if (on) {
        // posponer suelta el PR si estaba fijado: no puede ir arriba y abajo a la vez
        const set = new Set(U.store.get('prpins', []));
        if (set.delete(id)) U.store.set('prpins', set.size ? [...set] : null);
      }
    },
    onOpenIssue: (key) => {
      // un issue sin enlace (la demo): se abre su repo, donde el panel de actividad lo tiene
      const tab = tabs.find((x) => x.key === key);
      if (!tab) return;
      openTab(tab);
      tab.el?.querySelector('.rt-main')?.focus({ preventScroll: true });
    },
    onOpenPr: (key, head) => {
      const tab = tabs.find((x) => x.key === key);
      if (!tab) return;
      openTab(tab);
      if (head) graph.focusBranch(head);
      tab.el?.querySelector('.rt-main')?.focus({ preventScroll: true });
    },
  });

  /** La etiqueta de un repo (la del encabezado y la de su tarjeta): simulación, local, privado o su servicio. */
  function badgeOf(repo) {
    const forge = repo.demo ? null : FORGES[repo.host];
    return repo.demo ? t('badge.demo') : repo.local ? t('badge.local') : repo.private ? (forge ? forge + ' · ' : '') + t('badge.private') : forge || '';
  }

  function allItems() {
    const named = !groupNow() && groups.length; // con un proyecto elegido, el título ya dice cuál es
    return shownTabs()
      .filter((x) => x.source)
      .map((x) => {
        const st = x.status?.state || 'loading';
        const g = named ? GB.groups.of(groups, x.key) : null;
        return { group: g?.name || '', groupId: g?.id || '', key: x.key, name: nameOf(x), state: st, stateText: x.demo && st === 'live' ? t('status.demoLive') : t(U.statusKey(x.status) || 'status.loading'), badge: badgeOf(x.source.data.repo), demo: x.demo };
      });
  }

  /** Las tarjetas al día con las pestañas; las de repos nuevos se dibujan con lo que ya cargaron. */
  function syncAll() {
    overview.sync(allItems());
    if (spaceOn()) allSpace.sync(allItems());
    for (const x of shownTabs()) if (!overview.layoutOf(x.key)) drawCard(x, { initial: true });
  }

  /* ---------- la vista conjunta en 3D (js/allspace.js): todos los repos como árboles de un mismo bosque ----------
     Las tarjetas siguen calculando el layout de cada repo (es lo que dibuja la escena), pero no sus grafos 2D. Se
     recuerda (y viaja en la URL: ?all=3d); sin WebGL no hay. */
  let allView = U.store.get('allView', '2d') === '3d' ? '3d' : '2d';
  let allSpace = null; // se crea la primera vez que se pide: un contexto WebGL cuesta
  const spaceOn = () => allOn && allView === '3d' && !!graph3d && !!allSpace;

  /** Cambia entre las tarjetas y el 3D. En el modo TV no se guarda. */
  function setAllView(v, { save = true } = {}) {
    v = v === '3d' && graph3d ? '3d' : '2d';
    const was = allView;
    allView = v;
    if (allOn && v === '3d') diffView.close(); // eran los cambios de un commit de una tarjeta, que deja de verse
    if (save && !tv.on) U.store.set('allView', v === '3d' ? '3d' : null);
    paintAllView();
    // de vuelta a las tarjetas: sus grafos no se dibujaban mientras se veía el 3D
    if (allOn && was === '3d' && v === '2d') for (const x of tabs) drawCard(x, { initial: true });
    if (allOn && tv.on) fitTvGrid();
  }

  /** La vista conjunta como se eligió: las tarjetas o la escena (que se crea, se llena y se anima solo mientras se ve). */
  function paintAllView() {
    const on3d = allOn && allView === '3d' && !!graph3d;
    setPressed(el.all3d, allView === '3d' && !!graph3d);
    setPressed(el.all2d, !(allView === '3d' && graph3d));
    setPressed(el.tvAll3d, on3d);
    el.all3d.disabled = !graph3d;
    el.tvAll3d.hidden = !allOn || !graph3d;
    $('#all-grid').hidden = on3d;
    el.allSpace.hidden = !on3d;
    el.allSpaceHint.hidden = !on3d;
    el.allHint.hidden = on3d;
    el.allPanel.classList.toggle('as-on', on3d);
    overview.setGraphs(!on3d);
    if (on3d) {
      if (!allSpace) {
        allSpace = GB.allspace.create(el.allSpace, {
          onOpen: openFromAll,
          onGroup: (id) => {
            pickGroup(id);
            el.groupPick.focus();
          },
          text: (k, p) => t(k, p),
          num: (n) => U.fmtNum(n),
          // el tamaño en disco con la unidad del idioma (2,1 GB, 2.1 ГБ…): Intl la trae, no hace falta traducirla
          size: (kb) => {
            const p = GB.allspace.sizeParts(kb);
            return p ? i18n.fmtUnit(p[0], p[1]) : '';
          },
        });
        allSpace.setHold(paused);
        U.onThemeChange(() => allSpace.retheme());
      }
      allSpace.sync(allItems());
      for (const x of tabs) {
        const L = overview.layoutOf(x.key);
        if (L) allSpace.update(x.key, L, overview.statsOf(x.key));
      }
    }
    allSpace?.setActive(on3d);
    if (allOn) setUrlParam('all', on3d ? '3d' : '1');
  }

  /** El nombre de un repo (en su tarjeta o en su torre) lo abre en su pestaña; el foco queda en ella. */
  function openFromAll(key) {
    const tab = tabs.find((x) => x.key === key);
    if (!tab) return;
    openTab(tab);
    tab.el?.querySelector('.rt-main')?.focus({ preventScroll: true });
  }
  el.all3d.addEventListener('click', () => setAllView('3d'));
  el.all2d.addEventListener('click', () => setAllView('2d'));
  el.tvAll3d.addEventListener('click', () => setAllView(allView === '3d' ? '2d' : '3d', { save: false }));

  /** Dibuja la tarjeta de un repo con lo suyo, y los efectos de lo que acaba de llegar. Solo con la vista conjunta. */
  function drawCard(tab, { initial = false, calm = false, activities = [] } = {}) {
    if (!allOn || !tab.source?.data.loaded) return;
    const data = tab.source.view ? tab.source.view() : tab.source.data;
    // un issue que se abre o se cierra no cambia el grafo: el Launchpad se pone al día igual
    if (activities.some((a) => a.kind === 'issue-open' || a.kind === 'issue-close')) renderAllPrs();
    const L = overview.draw(tab.key, data, liveCtx(data, initial, calm, tab));
    if (!L) return;
    if (spaceOn()) allSpace.update(tab.key, L, overview.statsOf(tab.key));
    if (initial || !activities.length) return;
    overview.celebrate(tab.key, activities);
    if (spaceOn()) allSpace.celebrate(tab.key);
  }

  /** «Todos»: la pestaña de la vista conjunta, con las novedades sin ver de todos los repos. */
  function renderAllTab() {
    const list = shownTabs();
    const n = list.reduce((sum, x) => sum + (x.unread || 0), 0);
    setText(el.allN, n ? (n > 99 ? '99+' : U.fmtNum(n)) : '');
    setPressed(el.allTab, allOn);
    el.tvAll.hidden = tabs.length < 2; // en la barra del modo TV: con un solo repo no hay nada que juntar
    const label = [t('all.tabLabel', { n: list.length }), n ? t('tabs.unread', { n }) : ''].filter(Boolean).join(', ');
    if (el.allTab.getAttribute('aria-label') !== label) el.allTab.setAttribute('aria-label', label);
  }

  /** La cabecera de la vista conjunta: repos, ramas y PRs abiertos entre todos (de lo ya cargado). */
  function renderAllSum(list = overview.stats()) {
    const sum = GB.overview.totals(list);
    const line = t('all.summary', { repos: U.fmtNum(shownTabs().length), branches: U.fmtNum(sum.branches), prs: U.fmtNum(sum.prs) });
    setText(el.allSum, GB.overview.heavy(sum) ? `${line} · ${t('all.heavy', { n: U.fmtNum(GB.overview.HEAVY_BRANCHES) })}` : line);
    renderAllPrs();
  }

  /** El Launchpad de la vista conjunta: los PRs abiertos de lo ya cargado en cada pestaña, por estado, y los issues
      abiertos que vio su actividad. */
  function renderAllPrs() {
    overview.setPulls(shownTabs().filter((x) => x.source?.data.loaded).map((x) => ({ key: x.key, name: nameOf(x), pulls: x.source.data.pulls.values(), issues: GB.overview.openIssues(feed.itemsOf(x.key)) })));
  }

  /** Entra o sale de la vista conjunta (se recuerda y viaja en la URL, ?all=1). Con un solo repo no hay. En modo TV
      también (la pantalla compartida con todos los repos a la vez), sin guardarse. */
  function setAll(on, { save = true } = {}) {
    on = !!on && tabs.length > 1 && !EMBED && !HOST;
    if (on === allOn) return renderAllTab();
    if (tv.on) save = false; // lo que se cambia en TV no se guarda: al salir queda la vista de antes
    if (on && tv.on && agentsOn) setAgentsView(false, { save: false }); // en TV, una pantalla por vez
    diffView.close(); // los cambios abiertos eran del grafo que se deja de ver
    allOn = on;
    el.app.classList.toggle('all-on', on);
    el.allPanel.hidden = !on;
    paintAllView(); // antes de dibujar las tarjetas: en 3D no dibujan sus grafos
    if (on) {
      if (replay.active) replay.stop(true);
      graph.unpin?.();
      lowerThird(null);
      for (const x of shownTabs()) x.unread = 0; // se ven todos: nada queda sin ver
      overview.sync(allItems());
      for (const x of tabs) drawCard(x, { initial: true }); // lo que llegó mientras no se veía
      renderAllSum();
    }
    graph3d?.setActive(view === '3d' && !on && !agentsOn);
    cortex?.setActive(cortexLive());
    if (!on && agentsOn) renderAgents(); // el tablero que quedó detrás vuelve al día
    renderTabs();
    if (save) U.store.set('all', on || null);
    setUrlParam('all', on ? (allView === '3d' && graph3d ? '3d' : '1') : null);
    setPressed(el.tvAll, on);
    if (tv.on) {
      placeTvBar();
      fitTvGrid();
    }
  }
  el.allTab.addEventListener('click', () => setAll(!allOn));
  /** El grafo del repo a la vista, a la vista: ir a una rama o a un commit desde la salud, la búsqueda o la vista de
      texto deja la vista conjunta. */
  const shownGraph = () => {
    if (allOn) setAll(false);
    if (agentsOn) setAgentsView(false, { save: !document.documentElement.classList.contains('tv') }); // en TV no se guarda
    return graph;
  };

  let lastRender = null;

  /* Filtro por autor: el grafo (2D, 3D) y el árbol de texto muestran solo las ramas con commits de esa persona
     (y la rama por defecto). Se guarda por repo; no hace ninguna consulta. */
  let authorFilter = '';
  let firstParentOn = false; // el grafo solo con la cadena del primer padre de cada rama (?firstparent=1)
  let initialFirstParent = null; // ?firstparent=1: el repo a la vista abre con el grafo de primer padre
  let initialBranchView = null; // ?solo=rama u ?ocultar=rama: el repo a la vista abre con esas ramas quitadas del grafo
  let initialAuthor = ''; // ?author=ana: el repo a la vista abre ya filtrado por esa persona
  const authorView = (data) => GB.search.byAuthor(data, authorFilter);

  /* Ramas ocultas o «solo esta» (desde la ficha de una rama): el grafo muestra menos. Se guarda por repo; la rama por
     defecto siempre queda. Sin consultas. */
  let branchView = { hidden: [], solo: '', folded: [] };
  const loadBranchView = (key) => {
    const v = U.store.get('bview:' + key, null);
    const names = (list) => (Array.isArray(list) ? list.filter((n) => typeof n === 'string') : []);
    return { hidden: names(v?.hidden), solo: typeof v?.solo === 'string' ? v.solo : '', folded: names(v?.folded) };
  };
  const lessBranches = () => !!(branchView.hidden.length || branchView.solo); // ramas quitadas, sin contar las plegadas
  const branchViewOn = () => lessBranches() || !!lastRender?.folds?.size; // un prefijo guardado que ya no junta nada no filtra
  const foldView = () => ({ ...branchView, pins: source.data.repo?.demo ? null : getPins() }); // una rama fijada no se pliega
  /** Lo que se dibuja: los filtros por autor y por rama, uno sobre el otro. Con `folds`, las ramas de un prefijo plegado
      en una sola (el grafo); sin él, todas (la vista de texto y las copias, donde nada tapa a nada). */
  const viewOf = (data, folds = false) => {
    const v = GB.search.byBranches(authorView(data).data, folds ? foldView() : { ...branchView, folded: [] });
    return firstParentOn ? { ...v, data: GB.search.firstParent(v.data) } : v;
  };
  /** La dirección sigue a las ramas quitadas: ?solo=rama, o ?ocultar= una vez por rama y ?plegar= una por prefijo. */
  function setBranchViewUrl() {
    try {
      const url = new URL(location.href);
      url.searchParams.delete('solo');
      url.searchParams.delete('ocultar');
      url.searchParams.delete('plegar');
      if (branchView.solo) url.searchParams.set('solo', branchView.solo);
      else {
        for (const n of branchView.hidden) url.searchParams.append('ocultar', n);
        for (const p of branchView.folded || []) url.searchParams.append('plegar', p);
      }
      history.replaceState(null, '', url);
    } catch {
      /* algunos visores no permiten cambiar la URL */
    }
  }
  function setBranchView(next) {
    branchView = next;
    U.store.set('bview:' + repoKey(), lessBranches() || next.folded?.length ? next : null);
    setBranchViewUrl();
    if (lastRender) {
      const { data, L } = drawGraph(false, true);
      renderSummary(data, L);
    }
    syncFiltered();
    branchViewStatus();
  }
  /** «Ocultar», «Solo esta» o «Plegar» (las de su prefijo) de la ficha de `name`; repetir «Solo esta» sobre la misma
      vuelve a verlas todas, y repetir «Plegar», a ver las de ese prefijo. */
  function onBranchView(name, how) {
    const folded = branchView.folded || [];
    if (how === 'solo') return setBranchView({ hidden: [], solo: branchView.solo === name ? '' : name, folded: [] });
    if (how === 'fold') {
      const prefix = GB.search.prefixOf(name);
      return setBranchView({ hidden: branchView.hidden, solo: '', folded: folded.includes(prefix) ? folded.filter((p) => p !== prefix) : [...folded, prefix] });
    }
    const hidden = branchView.hidden.includes(name) ? branchView.hidden : [...branchView.hidden, name];
    setBranchView({ hidden, solo: '', folded });
  }

  /** ¿La historia cargada de la rama `name` se corta antes de su raíz y se puede traer más? (la ficha ofrece «Cargar
      más»; la demo dice si aún guarda esa historia) */
  const historyCut = (src, name) => (src.hasMore ? src.hasMore(name) : !!U.historyCut(src.data.commits, src.data.branches.get(name)?.sha));
  const loadingMore = new WeakMap(); // fuente -> rama -> la carga en curso: volver a abrir la ficha y pulsar otra vez no pide dos veces
  /** «Cargar más» de la ficha de una rama: otra tanda de su historia, solo de esa rama (ver loadMore de la fuente);
      el grafo la dibuja con el `update` que avisa la fuente. Da cuántos commits sumó y si queda más por traer. */
  function loadMore(name) {
    const src = active.source;
    let byName = loadingMore.get(src);
    if (!byName) loadingMore.set(src, (byName = new Map()));
    if (byName.has(name)) return byName.get(name);
    const p = src
      .loadMore(name)
      .then((n) => ({ n, more: historyCut(src, name) }))
      .finally(() => byName.delete(name));
    byName.set(name, p);
    return p;
  }

  /* `calm`: llegan ramas que esperaban su historia (la carga de a poco de un repo grande): se
     suman sin efectos de llegada, que son para lo nuevo */
  const liveCtx = (data, initial, calm = false, tab = active) => ({
    initial,
    calm,
    prs: prsByBranch(data),
    stacks: GB.Layout.stackedPulls(data.pulls, new Set(data.branches.keys()), data.repo.defaultBranch),
    ci: data.ci,
    refs: refsBySha(data),
    pins: data.repo.demo ? new Set() : tab === active ? getPins() : new Set(U.store.get('pins:' + tab.key, [])),
    canPin: !data.repo.demo && tab === active && !allOn, // fijar una rama es del grafo de la vista
    canHide: tab === active && !allOn, // y ocultarla o dejarla sola, también en la demo
    canDiff: canDiffTab(tab),
    canPrView: !!tab.source.prDetail && !EMBED && tab === active && !allOn, // la vista del PR pide su descripción al pulsarla
    // el mapa del cambio (js/changemap.js): lee los archivos que cambió la rama, solo al pedirlo
    canMap: tab.source.changeFiles && !EMBED && tab === active && !allOn ? (name) => tab.source.givesMap(name, mapBase(tab, name)) : null,
    // por delante y por detrás de la rama por defecto (ítem 260): una consulta al abrir la ficha de otra rama
    canAhead: tab.source.givesAhead && !EMBED && tab === active && !allOn ? (name) => tab.source.givesAhead(name) : null,
    // las reglas que protegen la rama por defecto (ítem 261): una consulta al abrir su ficha
    canRules: tab.source.givesRules && !EMBED && tab === active && !allOn ? (name) => tab.source.givesRules(name) : null,
    // por qué falló el CI de una rama en rojo (ítem 367): sus check-runs y anotaciones, solo al pulsar «Por qué falló»
    canCiWhy: tab.source.givesCiWhy && !EMBED && tab === active && !allOn ? (name) => tab.source.givesCiWhy(name) : null,
    // a quién pedirle la revisión del PR de una rama (ítem 369): quienes más tocaron sus archivos, solo al pulsar el botón
    canWho: tab.source.givesReviewers && !EMBED && tab === active && !allOn ? (name) => tab.source.givesReviewers(name) : null,
    // los issues que cierra una MR de GitLab (ítem 301): una consulta al abrir la ficha de su rama
    canCloses: tab.source.givesCloses && !EMBED && tab === active && !allOn ? (pr) => tab.source.givesCloses(pr) : null,
    // copiar el `git switch` que trae la rama (ítem 266): de un repo que se puede clonar
    canSwitch: !EMBED && tab === active && !allOn && GB.clone.urlOf(tab.source) ? (name) => GB.clone.switchTo(name) : null,
    // copiar el `git worktree add` que abre la rama en otra carpeta (ítem 334), con las mismas condiciones y no en la rama por defecto
    canWorktree: !EMBED && tab === active && !allOn && GB.clone.urlOf(tab.source) ? (name) => (name !== tab.source.data.repo.defaultBranch ? GB.clone.worktreeOf(name) : '') : null,
    // copiar el `git cherry-pick -x` que lleva un commit a otra rama (ítem 333), con las mismas condiciones
    canPick: !EMBED && tab === active && !allOn && GB.clone.urlOf(tab.source) ? (sha) => GB.clone.pickOf(sha) : null,
    // abrir la rama en un Codespace (ítem 317): solo de un repo de github.com, y no dentro de otra app, que frena los enlaces
    codespace: !EMBED && !HOST && tab === active && !allOn && GB.clone.codespace(tab.source, 'x') ? (name) => GB.clone.codespace(tab.source, name) : null,
    // y en github.dev, el PR de la rama o el repo (ítem 327), con las mismas condiciones
    webEditor: !EMBED && !HOST && tab === active && !allOn ? (name, pr) => GB.clone.webEditor(tab.source, name, pr) : null,
    // abrir el pull request de una rama con commits propios y sin ninguno (ítem 331), con las mismas condiciones
    openPr: !EMBED && !HOST && tab === active && !allOn ? (name) => GB.clone.openPr(tab.source, name) : null,
    // copiar el enlace que abre el repo con ese commit a la vista (ítem 269): de un repo que otra persona puede abrir en la web
    linkTo: !EMBED && !HOST && tab === active && !allOn && commitLink(tab, '0') ? (sha) => commitLink(tab, sha) : null,
    releasedIn: (sha) => GB.digest.releasedIn(tab.source.data, sha), // en qué versión salió un commit (ítem 324), con los tags cargados
    jira: GB.jira.siteFor(tab.key), // claves de Jira como enlaces en la ficha (ítem 244); sin sitio, null
    // «Cargar más» en la ficha de una rama cuya historia quedó cortada (una consulta, solo al pulsarlo)
    hasMore: tab.source.loadMore && tab === active && !allOn ? (name) => historyCut(tab.source, name) : null,
  });

  /** Lo que miran los logros: el estado del repo de ahora (`L`, su layout, si está a la vista). */
  const gameCtx = (acts, data, L) => ({
    openPrs: Math.max(data.totalPulls || 0, data.pulls.size),
    // sin layout: las ramas que ya tienen su historia, que son las que se dibujarían
    liveBranches: L ? L.heads.filter((h) => h.color !== 'ghost').length : [...data.branches.values()].filter((b) => data.commits.has(b.sha)).length,
    recordDay: acts.some((a) => a.kind === 'push') && isRecordDay(data),
  });

  /** El contexto del dibujo de ahora (`lastRender`) con sus pliegues: el rótulo de cada uno y qué ofrece plegar una ficha. */
  const withFolds = (gctx) => {
    gctx.folds = lastRender.folds;
    if (!EMBED && gctx.canHide && !branchView.solo) gctx.foldOf = (name) => GB.search.foldOf(authorView(lastRender.data).data, foldView(), GB.search.prefixOf(name));
    return gctx;
  };

  /** Calcula el layout del repo a la vista y dibuja el grafo (salvo durante el Replay). `agents`: también las
      interacciones sobre el grafo (onUpdate las dibuja después, cuando la actividad nueva ya está en el panel). */
  function drawGraph(initial, calm = false, agents = true) {
    const data = source.view ? source.view() : source.data;
    const view = viewOf(data, !EMBED); // la capa embebida no pliega: tiene sus propios filtros en la URL
    const only = embedBranch ? GB.search.byBranches(view.data, { solo: embedBranch }).data : view.data; // &branch=: solo la capa embebida
    const withPr = embedPr ? GB.search.withOpenPr(only) : only; // &pr=1: solo la capa embebida
    const shownData = GB.search.limitBranches(withPr, embedMax); // &max=N: solo la capa embebida
    const L = layout.compute(shownData);
    lastRender = { data, L, folds: view.folds };
    syncFiltered();
    if (embedMax || embedBranch || embedPr) document.querySelector('.graph-stage')?.setAttribute('data-embed-branches', String(L.heads.filter((h) => h.color !== 'ghost').length)); // lo que comprueba el smoke
    // durante el Replay el grafo muestra el pasado; lo nuevo sigue llegando al panel y se dibuja al volver
    if (!replay.active) {
      const gctx = withFolds(liveCtx(shownData, initial, calm));
      graph2d.update(L, gctx);
      graph3d?.update(L, gctx);
    }
    if (agents) paintAgentGraph(data);
    return { data, L };
  }

  function renderSummary(data, L) {
    renderRepo(data.repo);
    renderStats(data, L);
    if (!L.nodes.length) showOverlay('empty');
    else hideOverlay();
  }

  /** Novedades de un repo seguido. Cada actividad lleva de qué repo es (el panel junta las de todos);
      las del repo a la vista, además, se dibujan. */
  function onUpdate(tab, { activities, initial, calm }) {
    const name = nameOf(tab);
    for (const a of activities) {
      a.repo = tab.key;
      a.repoName = name;
    }
    sendHooks(tab, activities, initial);
    if (tab !== active) return onBackground(tab, activities, initial);
    const news = !initial && activities.length > 0;
    // en modo TV lo que pasa ahora manda: el Replay de ambiente deja paso al presente
    if (news && tv.attract && replay.active) replay.stop();
    if (news) tv.lastNews = Date.now();
    const { data, L } = drawGraph(initial, calm, false);
    if (el.textview.open) textview.update(textTree(viewOf(data).data)); // con la vista de texto abierta, avisa de lo nuevo
    feed.setDefaultBranch(data.repo.defaultBranch);
    feed.add(activities, { live: !initial });
    paintAgentGraph(data); // con las revisiones y los comentarios que acaban de llegar
    if (news) game.observe(activities, gameCtx(activities, data, L));
    // cada tipo de evento con su efecto, en la vista que esté a la vista
    if (!initial && !replay.active) {
      graph3d?.celebrate(activities);
      graph2d.celebrate(activities);
    }
    drawCard(tab, { initial, calm, activities });
    renderSummary(data, L);
    renderTab(tab);
    tab.updatedAt = Date.now();
    if (el.bitacora.open) scheduleBitacora();
    if (initialBitacora && L.nodes.length) openBitacora();
    if (initialHealth && tab === active && L.nodes.length) openHealth();
    if (tab === active && el.health.open && $('#hl-tight') && source.healthTight?.() == null) renderHealth(); // la cuota se renovó: lo que faltaba se pide solo
    else if (el.health.open && healthOf?.source === source && (healthOf.partial || news || healthOf.tips !== tipsOf(data))) {
      // abierto a medio cargar (?health=1), con algo nuevo del repo o con una rama movida; si se está usando, espera al próximo aviso
      if (!healthInUse()) renderHealth();
      else healthOf.partial = true;
    }
    if (agentsOn) scheduleAgents();
    if (initialAgents && tab === active && L.nodes.length) setAgentsView(true, { save: false });
    if (initialReplay && L.nodes.length) startUrlReplay();
    if (initialText && tab === active && L.nodes.length) startUrlText();
    if (initialCommit && tab === active && L.nodes.length) startUrlCommit();
    if (initialPr && tab === active && L.nodes.length) startUrlPr();
    if (initialProject && tab === active && L.nodes.length) openProject();
    if (initialQuery && tab === active && L.nodes.length) startUrlQuery();
    if (initialPath && tab === active && L.nodes.length) startUrlPath();
    if (initialConflicts && tab === active && L.nodes.length) startUrlConflicts();
    if (diffTab === tab) diffView.refresh(); // puede haber llegado el commit siguiente
  }

  /* avisos a Slack, Discord, Teams, Mattermost, Google Chat, Matrix, ntfy, Gotify y Zulip (solo escritorio, js/hooks.js decide y electron/webhooks.js envía): lo
     que pasa en vivo en un repo real, nunca la primera carga ni la demo */
  const hookUrls = Object.fromEntries(GB.hooks.SERVICES.map((service) => [service, ''])); // se llenan al abrir, desde el llavero
  const hookPrefs = U.store.get('hooks', {});
  function sendHooks(tab, activities, initial) {
    if (!desktop || initial || tab.demo || !activities.length) return;
    const routed = GB.hooks.route(activities, tab.source.data.repo.defaultBranch, hookPrefs, hookUrls);
    for (const service of GB.hooks.SERVICES) {
      routed[service].forEach((a, i) => {
        const ev = { repo: a.repoName, kind: t('kind.' + a.kind), title: i18n.text(a.title), detail: i18n.text(a.detail), url: a.url }; // en el idioma de ahora, aunque salga después
        const go = () => desktop.webhook(service, ev).catch(() => {});
        // Google Chat deja escribir un mensaje por segundo en cada espacio: los de un lote salen escalonados
        if (service === 'googlechat' && i) setTimeout(go, i * 1100);
        else go();
      });
    }
  }

  /* en modo TV la pantalla va adonde pasan las cosas: a otro repo seguido con novedades, si el de la
     vista lleva este rato sin ellas (y sin cambiar de repo) */
  const TV_FOLLOW = 45e3;

  /** Novedades de un repo seguido que no está a la vista: al panel, a los avisos y a su pestaña. */
  function onBackground(tab, activities, initial) {
    feed.add(activities, { live: !initial });
    drawCard(tab, { initial, activities });
    if (agentsOn && agentsCombined()) scheduleAgents();
    if (diffTab === tab) diffView.refresh();
    if (initial || !activities.length) return renderTab(tab);
    if (!allOn || !tabShown(tab)) tab.unread += activities.length;
    const data = tab.source.view ? tab.source.view() : tab.source.data;
    tab.game.observe(activities, gameCtx(activities, data, null));
    renderTab(tab);
    const now = Date.now();
    // con todos los repos a la vista (las tarjetas o el tablero de agentes de todos) no hay a dónde saltar
    if (!tv.on || !tabShown(tab) || allOn || (agentsOn && agentsCombined()) || paused || now - tv.lastNews < TV_FOLLOW || now - tv.lastSwitch < TV_FOLLOW) return;
    tv.lastNews = now;
    showTab(tab);
    graph3d?.celebrate(activities);
    graph2d.celebrate(activities);
  }

  /* ---------- Replay: la historia como time-lapse ---------- */

  let replayFrame = null; // el último cuadro del Replay: la vista que estaba oculta lo recibe al mostrarse
  const replay = new GB.Replay({
    root: $('#replay'),
    onFrame: (data, L, { jump, acts, quiet }) => {
      const gctx = { initial: jump || quiet, replay: true, prs: new Map(), pins: new Set(), canPin: false, canDiff: canDiff() };
      replayFrame = { L, gctx };
      graph.update(L, gctx); // solo la vista a la vista: la otra se pone al día al cambiar
      if (!acts.length) return;
      graph.celebrate(acts);
      if (feed.sound && !(tv.attract && isQuiet())) feed.synth.play(acts, feed.panOf); // el de ambiente del modo TV lo lanza la app, no una persona
    },
    onExit: () => {
      tv.attract = false;
      showLive();
    },
    onState: (on) => {
      setPressed(el.replayBtn, on);
      if (on) lowerThird(null); // el Replay trae sus propios rótulos
      else if (recorder) stopRecording(); // salir del Replay termina la grabación, y se guarda
    },
    onEnd: () => {
      if (recorder) stopRecording(); // la historia llegó al final: el video también
      if (!tv.attract) return game?.replayDone();
      // el Replay de ambiente (modo TV) se queda un momento en el final y vuelve al presente
      setTimeout(() => tv.attract && replay.active && !paused && replay.stop(), 6000);
    },
  });

  /* guardar la vista como imagen (js/snapshot.js): la que está a la vista, con el repo y la fecha abajo */
  let snapping = false;
  let snapTimer = 0;
  function snapNote(text) {
    el.snapNote.textContent = text;
    el.snapNote.classList.add('on');
    clearTimeout(snapTimer);
    // al irse se vacía: que el lector de pantalla no encuentre después un aviso viejo
    snapTimer = setTimeout(() => {
      el.snapNote.classList.remove('on');
      el.snapNote.textContent = '';
    }, 3500);
  }

  /** Lo que dice la franja de abajo: el repo, si es la demo, la fecha (en el Replay, la del momento que se ve) y el nombre de la app. */
  function snapCaption() {
    const now = replay.active ? replay.dateAt(replay.u) : Date.now();
    return [nameOf(active), active.demo ? el.repoBadge.textContent : '', `${i18n.fmtDate(now)} ${i18n.fmtTime(now)}`, 'GraphBranch'].filter(Boolean).join(' · ');
  }

  /** El grafo 2D como .svg (ítem 279): lo que se ve, para ampliarlo o editarlo en otro programa. */
  function saveSvg() {
    if (!active || graph !== graph2d) return;
    try {
      snapNote(t('snap.done', { file: GB.snapshot.saveSvg(graph2d.svg, { repo: active.demo ? 'demo' : nameOf(active), caption: snapCaption(), height: graph2d.viewH }) }));
    } catch (err) {
      console.error(err);
      snapNote(t('snap.failed'));
    }
  }

  /** El grafo 2D en una ventana chica siempre encima (js/pip.js, ítem 282), o la cierra si ya está. Abajo lleva lo último que pasó. */
  async function togglePip() {
    if (!active || graph !== graph2d) return;
    try {
      await GB.pip.toggle({
        svg: graph2d.svg,
        height: () => graph2d.viewH,
        title: () => (active ? `${nameOf(active)} · GraphBranch` : 'GraphBranch'),
        alt: () => t('pip.alt', { repo: active ? nameOf(active) : '' }),
        note: () => {
          if (!active) return '';
          if (replay.active) return snapCaption();
          const a = feed.itemsOf(active.key)[0];
          return [a ? `${i18n.text(a.title)} (${i18n.timeAgo(a.time)})` : nameOf(active), a && i18n.text(a.detail)].filter(Boolean).join(' · ');
        },
        onChange: (on) => setPressed(el.pipBtn, on),
      });
    } catch (err) {
      console.error(err);
      snapNote(t('pip.failed'));
    }
  }

  async function saveImage() {
    if (snapping || !active) return;
    snapping = true;
    el.snapBtn.setAttribute('aria-busy', 'true');
    try {
      const repo = nameOf(active);
      const caption = snapCaption();
      const wrap = graph === graph3d ? el.graph3d : el.graph;
      const file = await GB.snapshot.save(wrap, graph, { repo: active.demo ? 'demo' : repo, caption });
      // un destello, como el de una cámara (sin él si se pidió menos movimiento)
      el.graphPanel.classList.remove('snap-flash');
      void el.graphPanel.offsetWidth;
      el.graphPanel.classList.add('snap-flash');
      snapNote(t('snap.done', { file }));
    } catch (err) {
      console.error(err);
      snapNote(t('snap.failed'));
    } finally {
      snapping = false;
      el.snapBtn.removeAttribute('aria-busy');
    }
  }

  /** El grafo como diagrama Mermaid (js/mermaid.js): lo que se dibuja (con los filtros por autor y por rama), en un
      bloque de Markdown que se copia; sin permiso del portapapeles, se guarda como .md. No hace consultas. */
  async function copyMermaid() {
    if (!active || !source) return;
    const data = source.view ? source.view() : source.data;
    const graph = GB.mermaid.gitGraph(viewOf(data).data);
    const text = GB.mermaid.markdown(graph);
    try {
      await navigator.clipboard.writeText(text);
      snapNote(t('mermaid.copied', { commits: graph.commits, branches: graph.branches }));
    } catch (err) {
      // la app de escritorio solo deja bajar imágenes, videos y .csv (electron/main.js): ahí no hay .md que guardar
      if (desktop) {
        console.error(err);
        return snapNote(t('mermaid.failed'));
      }
      const file = GB.snapshot.fileName(active.demo ? 'demo' : nameOf(active), { ext: 'md', kind: 'mermaid' });
      GB.snapshot.download(new Blob([text], { type: 'text/markdown' }), file);
      snapNote(t('mermaid.saved', { file }));
    }
  }

  /* grabar el Replay en video (js/snapshot.js): desde el principio hasta el final, o hasta que se pare */
  const recBtn = $('#replay .rp-rec');
  let recorder = null;
  recBtn.hidden = !GB.snapshot.videoFormat(); // sin MediaRecorder (navegadores viejos) no se ofrece
  recBtn.addEventListener('click', () => (recorder ? stopRecording() : startRecording()));
  setRecUI(false);

  function setRecUI(on) {
    setPressed(recBtn, on);
    recBtn.setAttribute('aria-label', t(on ? 'rec.stop' : 'rec.label'));
    recBtn.title = t(on ? 'rec.stop' : 'rec.title');
  }

  function startRecording() {
    if (!replay.active || recorder || !active) return;
    try {
      recorder = GB.snapshot.record(() => ({ wrap: graph === graph3d ? el.graph3d : el.graph, view: graph }), {
        caption: `${nameOf(active)} · GraphBranch`,
        extra: () => [$('#replay .rp-clock'), $('#replay .rp-caption'), $('#replay .rp-head'), $('#replay .rp-foot')], // la fecha grande y los rótulos
      });
    } catch (err) {
      console.error(err);
      return snapNote(t('rec.failed'));
    }
    recorder.repo = active.demo ? 'demo' : nameOf(active);
    setRecUI(true);
    replay.restart();
  }

  async function stopRecording() {
    const r = recorder;
    if (!r) return;
    recorder = null;
    setRecUI(false);
    try {
      const blob = await r.stop();
      if (!blob.size) throw new Error('el video quedó vacío');
      const name = GB.snapshot.fileName(r.repo, { ext: r.format.ext, kind: 'replay' });
      GB.snapshot.download(blob, name);
      snapNote(t('rec.done', { file: name }));
    } catch (err) {
      console.error(err);
      snapNote(t('rec.failed'));
    }
  }

  function toggleReplay() {
    if (replay.active) return replay.stop();
    if (!lastRender) return;
    graph2d.clear();
    graph3d?.clear();
    paintAgentGraph(); // en el Replay cada arco aparece cuando llegan sus dos commits
    replayFrame = null;
    if (!replay.start(lastRender.data, feed.itemsOf(active.key), replayOpts)) {
      showLive();
      if (replayOpts.from != null || replayOpts.to != null) snapNote(t('replay.empty'));
    }
  }

  /* tramo y rótulos propios del Replay (js/replay.js): el formulario de la barra */
  let replayOpts = {};
  /** El Replay que pide la URL, una sola vez y con la primera historia que llega; un tramo sin commits avisa. */
  function startUrlReplay() {
    const opts = initialReplay;
    initialReplay = null;
    if (replay.active || tv.attract) return;
    replayOpts = opts;
    toggleReplay();
    if (!replay.active) return void (replayOpts = {});
    const f = rpForm.elements;
    f.from.value = opts.from != null ? new Date(opts.from).toLocaleDateString('en-CA') : '';
    f.to.value = opts.to != null ? new Date(opts.to).toLocaleDateString('en-CA') : '';
    f.title.value = opts.title || '';
    f.footer.value = opts.footer || '';
  }
  const rpForm = $('#rp-form');
  const rpOptsBtn = $('#replay .rp-opts');
  const dayMs = (v, end) => (v ? new Date(`${v}T${end ? '23:59:59.999' : '00:00:00'}`).getTime() : null);
  function openRpForm(on) {
    rpForm.hidden = !on;
    rpOptsBtn.setAttribute('aria-expanded', String(on));
    if (on) rpForm.elements.from.focus();
    else rpOptsBtn.focus();
  }
  rpOptsBtn.addEventListener('click', () => openRpForm(rpForm.hidden));
  rpForm.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    ev.stopPropagation();
    openRpForm(false);
  });
  rpForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = rpForm.elements;
    const next = { from: dayMs(f.from.value), to: dayMs(f.to.value, true), title: f.title.value.trim(), footer: f.footer.value.trim() };
    const msg = rpForm.querySelector('.rp-form-msg');
    if (!replay.active || !lastRender) return;
    if (!replay.start(lastRender.data, feed.itemsOf(active.key), next)) {
      msg.textContent = t('replay.empty'); // se queda el tramo anterior, no se pierde la vista
      replay.start(lastRender.data, feed.itemsOf(active.key), replayOpts);
      return;
    }
    msg.textContent = '';
    replayOpts = next;
    openRpForm(false);
  });
  rpForm.addEventListener('reset', () => {
    // «Toda la historia»: sin tramo ni rótulos
    replayOpts = {};
    setTimeout(() => {
      if (replay.active && lastRender) replay.start(lastRender.data, feed.itemsOf(active.key), replayOpts);
      rpForm.querySelector('.rp-form-msg').textContent = '';
    });
  });

  /** Vuelve a dibujar el repo tal como está ahora (al salir del Replay). */
  function showLive() {
    graph2d.clear();
    graph3d?.clear();
    if (!lastRender) return;
    const gctx = withFolds(liveCtx(lastRender.data, true));
    graph2d.update(lastRender.L, gctx);
    graph3d?.update(lastRender.L, gctx);
    paintAgentGraph(lastRender.data);
  }

  /* ---------- capa de juego: logros del repo, nivel y misión del día (ver game.js) ---------- */

  /** Cada repo seguido tiene su juego; solo el del repo a la vista festeja (los demás suman en silencio). */
  function gameHooks(tab) {
    const shown = () => tab === active;
    return {
      onUnlock: (a) => shown() && celebrate(`${a.icon} ${t('ach.' + a.id)}`, i18n.msg(`ach.${a.id}.d`)),
      onLevel: (n) => {
        if (!shown()) return;
        celebrate(i18n.msg('game.levelUp', { n }), i18n.msg('game.levelUpDetail'));
        flashClass(el.gsLevel, 'up');
      },
      onMission: (m) => shown() && celebrate(i18n.msg('game.missionDone'), i18n.msg('mission.' + m.id, { n: m.n })),
      onCombo: (n) => {
        if (!shown() || !game.enabled) return;
        el.combo.textContent = t('game.combo', { n });
        flashClass(el.combo, 'pop');
      },
      onChange: (v) => shown() && renderGame(v),
    };
  }

  /** Logro, nivel o misión: aviso dorado, fuegos artificiales y fanfarria (como mucho una fiesta cada 6 s). */
  let lastParty = 0;
  function celebrate(title, detail) {
    if (!game?.enabled || tv.on) return; // en modo TV, pantalla profesional: sin fiestas
    feed.toast({ kind: 'achievement', title, detail, time: Date.now() });
    const now = Date.now();
    if (now - lastParty < 6000) return;
    lastParty = now;
    if (graph === graph3d && graph3d.motion && !replay.active) graph3d.fireworks();
    if (feed.sound && !isQuiet()) feed.synth.play([{ kind: 'release', time: now }]);
  }

  function flashClass(node, cls) {
    node.classList.remove(cls);
    void node.offsetWidth;
    node.classList.add(cls);
  }

  /** ¿Hoy hay más commits que cualquier otro día del grafo? (al menos 5) */
  function isRecordDay(data) {
    const today = U.dayKey(Date.now());
    const perDay = new Map();
    for (const c of data.commits.values()) {
      const k = U.dayKey(c.date);
      perDay.set(k, (perDay.get(k) || 0) + 1);
    }
    const n = perDay.get(today) || 0;
    perDay.delete(today);
    return n >= 5 && n > Math.max(0, ...perDay.values());
  }

  // la franja de nivel y misión sobre el grafo: solo si se pidió en Trofeos (pedido GraphBranch#438, GB-5); los logros,
  // las misiones y sus avisos siguen como estaban
  // (una función declarada, no una variable: renderGame puede correr antes de llegar a esta línea)
  function stripShown() {
    return U.store.get('gameStrip', false) === true;
  }
  function renderGame(v = game?.view()) {
    el.trophyCount.hidden = !v?.count;
    $('#more-dot').hidden = !v?.count; // los trofeos viven en «Más»: un punto en él dice que hay (su cifra, adentro)
    if (v) el.trophyCount.textContent = U.fmtNum(v.count);
    // con la cifra a la vista, el nombre la lleva (WCAG 2.5.3): «Trofeos 3»
    el.trophyBtn.setAttribute('aria-label', v?.count ? `${t('game.trophies')} ${U.fmtNum(v.count)}` : t('game.trophies'));
    el.gameStrip.hidden = !v?.enabled || !stripShown();
    if (!v) return;
    const pct = `${Math.round(Math.min(1, (v.xp - v.floor) / Math.max(1, v.next - v.floor)) * 100)}%`;
    const lv = t('game.level', { n: v.level });
    const xp = t('game.xp', { xp: U.fmtNum(v.xp), next: U.fmtNum(v.next) });
    el.gsLv.textContent = lv;
    el.gsXp.textContent = xp;
    el.gsFill.style.width = pct;
    const m = v.mission;
    el.gsMission.hidden = !m;
    if (m) {
      el.gsMtext.textContent = t('mission.' + m.id, { n: m.n });
      el.gsMprog.textContent = m.done ? '✓' : `${m.progress}/${m.n}`;
      el.gsMission.classList.toggle('done', m.done);
    }
    if (el.trophies.open) renderTrophies(v, { lv, xp, pct });
  }

  function renderTrophies(v = game?.view(), pre) {
    if (!v) return;
    el.trLv.textContent = pre?.lv || t('game.level', { n: v.level });
    el.trXp.textContent = pre?.xp || t('game.xp', { xp: U.fmtNum(v.xp), next: U.fmtNum(v.next) });
    el.trFill.style.width = pre?.pct || `${Math.round(Math.min(1, (v.xp - v.floor) / Math.max(1, v.next - v.floor)) * 100)}%`;
    const m = v.mission;
    el.trMission.hidden = !m;
    if (m) {
      el.trMission.textContent = `🎯 ${t('game.mission')}: ${t('mission.' + m.id, { n: m.n })} · ${m.done ? '✓' : `${m.progress}/${m.n}`}`;
      el.trMission.classList.toggle('done', m.done);
    }
    el.trProgress.textContent = t('game.progress', { n: v.count, total: v.total });
    el.trGrid.innerHTML = GB.Game.achievements
      .map((a) => {
        const at = v.unlocked[a.id];
        const when = at ? t('game.unlockedOn', { date: U.fmtDate(at) }) : t('game.locked');
        return `<li class="tr-card${at ? ' on' : ''}">
            <span class="tr-icon" aria-hidden="true">${a.icon}</span>
            <span class="tr-text">
              <span class="tr-name">${U.esc(t('ach.' + a.id))}</span>
              <span class="tr-desc">${U.esc(t(`ach.${a.id}.d`))}</span>
              <span class="tr-when">${U.esc(when)}</span>
            </span>
          </li>`;
      })
      .join('');
    el.gameEnable.checked = v.enabled;
    el.gameStripShow.checked = stripShown();
    el.gameStripShow.disabled = !v.enabled;
  }

  function openTrophies() {
    renderTrophies();
    if (typeof el.trophies.showModal === 'function') el.trophies.showModal();
    else el.trophies.setAttribute('open', '');
  }

  for (const b of [el.trophyBtn, el.gsLevel, el.gsMission]) b.addEventListener('click', openTrophies);
  $('#trophies-close').addEventListener('click', () => (typeof el.trophies.close === 'function' ? el.trophies.close() : el.trophies.removeAttribute('open')));
  // la capa de juego se apaga o enciende para todos los repos
  el.gameEnable.addEventListener('change', () => {
    for (const x of tabs) x.game.setEnabled(el.gameEnable.checked);
    el.gameStripShow.disabled = !el.gameEnable.checked;
  });
  el.gameStripShow.addEventListener('change', () => {
    U.store.set('gameStrip', el.gameStripShow.checked || null);
    renderGame();
  });

  /* ---------- salud del repo: lo ya cargado como señales de equipo (ver health.js) ---------- */

  // Las series por semana del panel de salud: el periodo («últimas 8 semanas, de la más vieja a la actual») va una sola
  // vez, como encabezado del grupo, y cada línea dice solo qué cuenta y sus cifras (pendiente 12: un lector de pantalla
  // leía la frase larga en cada una). Las que dan cero todas las semanas no salen; sin ninguna, tampoco el encabezado.
  const WEEKLY_SERIES = [['merge', 'mergeWeeks'], ['opened', 'openedWeeks'], ['closed', 'closedWeeks'], ['branch', 'branchWeeks'], ['commit', 'commitWeeks'], ['author', 'authorWeeks'], ['newauthor', 'newAuthorWeeks'], ['tag', 'tagWeeks'], ['issue', 'issueWeeks'], ['prclose', 'prCloseWeeks'], ['fork', 'forkWeeks'], ['star', 'starWeeks'], ['added', 'addedWeeks'], ['deleted', 'deletedWeeks']];
  const BIG_SERIES = new Set(['addedWeeks', 'deletedWeeks']); // cifras que pueden pasar de mil: con el separador del idioma
  /* Una serie por semana en su línea: se ven las cifras con «·» (corto, de un vistazo), y un lector de pantalla lee
     cada una con su semana y el separador del idioma («3 (hace 7 semanas), 0 (hace 6 semanas), …, 5 (esta semana)»)
     en vez de «punto medio» entre cifras sueltas (pendiente 21, WCAG 1.3.1). `key` es el texto con {list}. */
  function seriesLine(id, key, params, values) {
    const vals = values.map(String);
    const said = i18n.fmtList(vals.map((v, i) => `${v} (${i18n.fmtWeeksAgo(vals.length - 1 - i)})`));
    const [before, after = ''] = t(key, { ...params, list: '\u0001' }).split('\u0001');
    return `<p class="hl-line" id="${id}">${U.esc(before)}<span class="hl-vals" aria-hidden="true">${U.esc(vals.join(' · '))}</span><span class="sr-only">${U.esc(said)}</span>${U.esc(after)}</p>`;
  }
  function weeklyLines(pace, withForks = true) {
    const shown = WEEKLY_SERIES.filter(([, k]) => (withForks || k !== 'forkWeeks') && pace[k].some(Boolean)); // ?forks=0 también calla los forks nuevos por semana
    if (!shown.length) return '';
    const n = pace[shown[0][1]].length;
    return `<div class="hl-weekly" id="hl-weekly" role="group" aria-labelledby="hl-weekly-head"><p class="hl-line hl-weekly-head" id="hl-weekly-head">${U.esc(t('health.weeksHead', { n }))}</p>${shown
      .map(([id, k]) => seriesLine(`hl-${id}weeks`, 'health.' + k, {}, BIG_SERIES.has(k) ? pace[k].map(U.fmtNum) : pace[k]))
      .join('')}</div>`;
  }

  /* Los commits por día de la semana (ítem 207), de lunes a domingo, con los nombres de los días del idioma (Intl): se ven
     cortos con «·» y un lector de pantalla oye cada día entero con su cifra. Sin commits en esas semanas, no sale. */
  function weekdayLine(days) {
    if (!days?.some(Boolean)) return '';
    const name = (i, style) => new Intl.DateTimeFormat(i18n.locale, { weekday: style, timeZone: 'UTC' }).format(Date.UTC(2024, 0, 1 + i)); // el 1 de enero de 2024 fue lunes
    const shown = days.map((n, i) => `${name(i, 'short')} ${U.fmtNum(n)}`).join(' · ');
    const said = i18n.fmtList(days.map((n, i) => `${name(i, 'long')}: ${U.fmtNum(n)}`));
    const [before, after = ''] = t('health.commitWeekdays', { n: 8, list: '\u0001' }).split('\u0001');
    return `<p class="hl-line" id="hl-weekdays">${U.esc(before)}<span class="hl-vals" aria-hidden="true">${U.esc(shown)}</span><span class="sr-only">${U.esc(said)}</span>${U.esc(after)}</p>`;
  }

  /* Los commits por día y hora (ítem 258): una fila por día y una columna por hora, con un punto más grande cuantos más
     commits (el tamaño lo dice sin depender del color), y debajo, la casilla con más (si pasa de uno). Un lector de pantalla no recorre las
     168 casillas: oye cada día que tiene commits con sus horas. Los nombres de días y horas son los del idioma (Intl). */
  const PUNCH_LEVELS = 5;
  const PUNCH_FULL = 4; // con menos commits que estos en la casilla mayor, ninguna llega al punto más grande: pocos commits se ven pocos
  function punchCard(ch) {
    if (!ch) return '';
    const fmt = (opts) => new Intl.DateTimeFormat(i18n.locale, { ...opts, timeZone: 'UTC' });
    const when = (day, hour) => Date.UTC(2024, 0, 1 + day, hour); // el 1 de enero de 2024 fue lunes
    // con minutos («4:00») donde la hora va junto a una cifra: en español, la hora sola es otro número
    const [short, long, hourHead, hourOf, both] = [{ weekday: 'short' }, { weekday: 'long' }, { hour: 'numeric' }, { hour: 'numeric', minute: '2-digit' }, { weekday: 'long', hour: 'numeric', minute: '2-digit' }].map(fmt);
    const head = [0, 6, 12, 18].map((h) => `<span class="hl-ph">${U.esc(hourHead.format(when(0, h)))}</span>`).join('');
    const rows = ch.hours
      .map((row, day) => `<span class="hl-pd">${U.esc(short.format(when(day, 0)))}</span>${row
        .map((n, hour) => (n ? `<i class="p${Math.ceil(PUNCH_LEVELS * Math.sqrt(n / Math.max(PUNCH_FULL, ch.peak.n)))}" title="${U.esc(`${both.format(when(day, hour))}: ${U.fmtNum(n)}`)}"></i>` : '<i></i>'))
        .join('')}`)
      .join('');
    const said = ch.hours
      .map((row, day) => [day, row.map((n, hour) => n && `${U.fmtNum(n)} (${hourOf.format(when(day, hour))})`).filter(Boolean)])
      .filter(([, list]) => list.length)
      .map(([day, list]) => `<li>${U.esc(`${long.format(when(day, 0))}: ${i18n.fmtList(list)}`)}</li>`)
      .join('');
    return `<div class="hl-punch" id="hl-hours" role="group" aria-labelledby="hl-hours-head"><p class="hl-line hl-weekly-head" id="hl-hours-head">${U.esc(t('health.commitHours'))}</p><div class="hl-pgrid" aria-hidden="true"><span></span>${head}${rows}</div><ul class="sr-only">${said}</ul>${ch.peak.n > 1 ? `<p class="hl-line" id="hl-peak">${U.esc(t('health.commitPeak', { when: both.format(when(ch.peak.day, ch.peak.hour)), n: U.fmtNum(ch.peak.n) }))}</p>` : ''}</div>`;
  }

  /* El calendario de commits del último año (ítem 310): una columna por semana y una fila por día, más oscuro cuantos más
     commits, con un mes cada 12 semanas arriba. Un lector de pantalla oye los commits de cada mes, no los 365 días. */
  function yearCalendar(y) {
    if (!y) return '';
    if (y.pending) return `<p class="hl-none" id="hl-yearpending">${U.esc(t('health.yearPending'))}</p>`;
    const fmt = (opts) => new Intl.DateTimeFormat(i18n.locale, { ...opts, timeZone: 'UTC' });
    const [day, month, monthYear] = [{ weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }, { month: 'short' }, { month: 'long', year: 'numeric' }].map(fmt);
    let last = -99;
    const head = y.weeks
      .map((days, i) => {
        const first = days.find((d) => d && new Date(d.time).getUTCDate() <= 7);
        if (!first || i - last < 12 || i > y.weeks.length - 6) return '';
        last = i;
        return `<span class="hl-ym" style="grid-column-start:${i + 1}">${U.esc(month.format(first.time))}</span>`;
      })
      .join('');
    const cells = y.weeks.map((days) => days.map((d) => (d ? `<i class="y${d.level}" title="${U.esc(`${day.format(d.time)}: ${U.fmtNum(d.n)}`)}"></i>` : '<b></b>')).join('')).join('');
    const said = y.months.map((m) => `<li>${U.esc(`${monthYear.format(m.time)}: ${U.fmtNum(m.n)}`)}</li>`).join('');
    return `<div class="hl-punch" id="hl-year" role="group" aria-labelledby="hl-year-head"><p class="hl-line hl-weekly-head" id="hl-year-head">${U.esc(t('health.yearDays', { n: U.fmtNum(y.total) }))}</p><div class="hl-ygrid" style="--weeks:${y.weeks.length}" aria-hidden="true">${head}<div class="hl-ydays">${cells}</div></div><ul class="sr-only">${said}</ul><p class="hl-line" id="hl-year-line">${U.esc(t('health.yearWeeks', { n: U.fmtNum(y.active), total: U.fmtNum(y.weeks.length) }))} · ${U.esc(t('health.yearBest', { when: day.format(y.best.time), n: U.fmtNum(y.best.n) }))}</p></div>`;
  }

  /* Los commits por tipo (ítem 256, Conventional Commits): el tipo es un dato y va sin traducir; los demás, al final. En otra línea, los que rompen la compatibilidad, si hay. Sin ninguno con tipo, no sale. */
  function commitTypeLines(ct) {
    if (!ct) return '';
    const cells = ct.types.map(({ type, n }) => [`<span lang="en" translate="no">${U.esc(type)}</span>`, n]);
    if (ct.other) cells.push([U.esc(t('health.commitOther')), ct.other]);
    const shown = cells.map(([name, n]) => `<bdi>${name} ${U.esc(U.fmtNum(n))}</bdi>`).join(' · ');
    const said = i18n.fmtList(cells.map(([name, n]) => `${name}: ${U.esc(U.fmtNum(n))}`)); // ya va como HTML: el tipo con su idioma
    const [before, after = ''] = t('health.commitTypes', { n: 8, list: '\u0001' }).split('\u0001');
    return `<p class="hl-line" id="hl-types">${U.esc(before)}<span class="hl-vals" aria-hidden="true">${shown}</span><span class="sr-only">${said}</span>${U.esc(after)}</p>${ct.breaking ? `<p class="hl-line" id="hl-breaking">${U.esc(t('health.commitBreaking', { n: U.fmtNum(ct.breaking) }))}</p>` : ''}`;
  }

  /* Los archivos que más cambian (ítem 253): los que más commits tocaron en las últimas 8 semanas de lo cargado, cada uno
     con su cifra. Hoy solo los trae una carpeta local (js/sources/local.js); sin archivos conocidos, no sale. La ruta es un
     dato: va de izquierda a derecha y sin traducir. */
  function hotspotLines(list) {
    if (!list?.length) return '';
    const rows = list.map((h) => `<li><code dir="ltr" translate="no">${U.esc(h.path)}</code> <span class="hl-hot-n">${U.esc(t('galaxy.commits', { n: h.n }))}</span></li>`).join('');
    return `<div class="hl-hot" id="hl-hotspots" role="group" aria-labelledby="hl-hot-head"><p class="hl-line hl-weekly-head" id="hl-hot-head">${U.esc(t('health.hotspots', { n: 8 }))}</p><ol class="hl-hot-list">${rows}</ol></div>`;
  }

  /** Lo de la derecha de una fila: cada dato aislado, para que en árabe un código seguido de una fecha no le robe el número del día. */
  const asideOf = (parts) => parts.filter(Boolean).map((p) => `\u2068${p}\u2069`).join(' · ');

  /** Una fila con su salto a la rama; sin rama (un PR de un fork), solo texto. La clave es el número del PR: dos pueden
      salir de la misma rama. */
  const healthRow = (r, i, main, aside) => {
    const go = r.name || r.head;
    const body = `<span class="hl-main"><bdi>${U.esc(main)}</bdi></span><span class="hl-aside">${U.esc(aside)}</span>`;
    return `<li>${go ? `<button type="button" class="hl-row" data-go="${i}" data-key="${U.esc(r.number ?? go)}" title="${U.esc(t('feed.locate'))}">${body}</button>` : `<span class="hl-row">${body}</span>`}</li>`;
  };
  /** Una lista de filas; cada una lleva a su rama en el grafo. */
  function healthList(id, title, block, rowOf, sub = false) {
    const rows = block.rows
      .map((r, i) => {
        const [main, aside] = rowOf(r);
        return healthRow(r, i, main, aside);
      })
      .join('');
    const [box, head] = sub ? ['div class="hl-sub"', 'h4'] : ['section class="hl-sec"', 'h3'];
    return `<${box}><${head}>${U.esc(title)} <span class="hl-n">${U.fmtNum(block.total)}</span></${head}>${rows ? `<ul class="hl-list" data-list="${id}">${rows}</ul>` : `<p class="hl-none">${U.esc(t('health.none'))}</p>`}</${sub ? 'div' : 'section'}>`;
  }

  /** Los PRs que vienen de un fork (ítem 312): cada fila copia el comando que lo trae al clon de quien mira. Nada donde el
      servicio no guarda la punta de sus PRs o el repo no tiene de dónde clonarse. */
  function forkPrsHtml(f, span) {
    if (EMBED || !f.total || !GB.clone.pullTo(source, f.rows[0].number)) return '';
    const rows = f.rows.map((r) => `<li><button type="button" class="hl-row" data-key="${Number(r.number)}" data-forkpr="${Number(r.number)}" aria-describedby="hl-forkprs-help"><span class="hl-main"><bdi>${U.esc(`#${r.number} ${r.title}`)}</bdi></span><span class="hl-aside">${U.esc(asideOf([r.author, span(r.age)]))}</span></button></li>`);
    return `<section class="hl-sec" id="hl-forkprs"><h3>${U.esc(t('health.forkPrs'))} <span class="hl-n">${U.fmtNum(f.total)}</span></h3><p class="hl-none" id="hl-forkprs-help">${U.esc(t('health.forkPrsHelp'))}</p><ul class="hl-list" data-list="forkprs">${rows.join('')}</ul><div id="hl-forkprs-out" role="status" aria-live="polite"></div></section>`;
  }

  /** Cómo volver a encontrar el control enfocado del panel después de rehacerlo: su id o, si es una fila, su lista y su
      número. Sin esto, lo que llega después de abrir (forks, líneas por semana, despliegues) tiraba el foco a `<body>`. */
  function healthFocusKey() {
    const a = document.activeElement;
    if (!a || a === el.healthBody || !el.healthBody.contains(a)) return null;
    if (a.id) return '#' + CSS.escape(a.id);
    const ul = a.closest('.hl-list[data-list]');
    // la fila por su rama, PR o fork y no por su lugar: si la lista se reordena, el foco no cae en otra
    if (ul && a.dataset.key != null) return `.hl-list[data-list="${CSS.escape(ul.dataset.list)}"] [data-key="${CSS.escape(a.dataset.key)}"]`;
    return '#health-close'; // un control sin forma de volver a encontrarlo: el foco queda en el panel, no en <body>
  }

  /** El tiempo de ciclo por etapas (ítem 217): la mediana de cada etapa de los PRs fusionados de las últimas 4 semanas,
      con cuántos la midieron, y aparte los fusionados sin revisión o sin aprobación, los abiertos antes de la actividad
      cargada que entraron con sus revisiones consultadas (ítem 223) y los que siguen fuera. Una fuente que no da
      revisiones lo dice; sin PRs fusionados, nada que mostrar. */
  function cycleHtml(c, span) {
    const line = (id, text) => `<p class="hl-line" id="${id}">${U.esc(text)}</p>`;
    const body = !c
      ? `<p class="hl-none">${U.esc(t('health.none'))}</p>`
      : !c.reviews
        ? `<p class="hl-none" id="hl-cycle-noreviews">${U.esc(t('health.cycleNoReviews'))}</p>`
        : [['open', 'health.cycleOpen'], ['review', 'health.cycleReview'], ['merge', 'health.cycleMerge']].map(([k, key]) => line('hl-cycle-' + k, t(key, { median: c[k].median != null ? span(c[k].median) : '—', count: U.fmtNum(c[k].n) }))).join('') +
          (c.noReview || c.noApproval ? line('hl-cycle-skipped', t('health.cycleSkipped', { none: U.fmtNum(c.noReview), unapproved: U.fmtNum(c.noApproval) })) : '') +
          (c.fetched ? line('hl-cycle-fetched', t('health.cycleFetched', { count: U.fmtNum(c.fetched) })) : '') +
          (c.early ? line('hl-cycle-early', t('health.cycleEarly', { count: U.fmtNum(c.early) })) : '');
    return `<section class="hl-sec" id="hl-cycle"><h3>${U.esc(t('health.cycle', { weeks: GB.health.CYCLE_DAYS / 7 }))}</h3>${body}</section>`;
  }

  /** El puntaje de OpenSSF Scorecard (ítem 218): de 0 a 10, la fecha del análisis y las tres comprobaciones más bajas con
      su motivo, como texto (el nombre y el motivo vienen de api.scorecard.dev: van escapados, nunca como HTML). Sin
      análisis o con un fallo, lo dice (sin análisis, cómo se consigue uno, que en gitlab.com no es la acción de GitHub:
      ítem 225), y de un proyecto de un subgrupo de GitLab, que Scorecard no da, también; sin consulta (otra fuente, un
      repo privado o de GitHub Enterprise, un GitLab propio), no sale. */
  function scorecardHtml(sc, host) {
    if (!sc) return '';
    const body =
      sc.state === 'none'
        ? `<p class="hl-none" id="hl-scorecard-none">${U.esc(t(host === 'gitlab' ? 'health.scorecardNoneGitlab' : 'health.scorecardNone'))}</p>`
        : sc.state === 'subgroup'
          ? `<p class="hl-none" id="hl-scorecard-subgroup">${U.esc(t('health.scorecardSubgroup'))}</p>`
          : sc.state !== 'ok'
            ? `<p class="hl-none" id="hl-scorecard-error">${U.esc(t('health.scorecardError'))}</p>`
            : `<p class="hl-line" id="hl-scorecard-score">${U.esc(t('health.scorecardScore', { score: U.fmtNum(sc.score), date: sc.date ? GB.i18n.fmtDate(sc.date) : '—' }))}</p>` +
              (sc.lowest.length
                ? `<div class="hl-sub"><h4 id="hl-scorecard-low">${U.esc(t('health.scorecardLowest'))}</h4><ul class="hl-list hl-checks" aria-labelledby="hl-scorecard-low">${sc.lowest
                    // el nombre y el motivo van aislados (FSI…PDI): son texto en inglés de la API y, en árabe o hebreo, sin
                    // aislarlos la puntuación del motivo saltaba al otro lado de la frase
                    .map((c) => `<li class="hl-line">${U.esc(t('health.scorecardCheck', { name: '\u2068' + c.name + '\u2069', score: U.fmtNum(c.score), reason: '\u2068' + (c.reason || '—') + '\u2069' }))}</li>`)
                    .join('')}</ul></div>`
                : '');
    return `<section class="hl-sec" id="hl-scorecard"><h3>${U.esc(t('health.scorecard'))}</h3>${body}</section>`;
  }

  /** Las alertas de Dependabot abiertas (ítem 232): cuántas de cada gravedad, de la más grave a la más leve, y el enlace a
      la pestaña de seguridad del repo, donde están el paquete y el aviso, que la página no trae. Sin token, sin permiso
      para leerlas o con un fallo, lo dice; sin consulta (otra fuente, un repo local), no sale. */
  const dependabotHtml = (d) => alertsHtml(d, 'dependabot');

  /** Las del análisis del código (ítem 296): además, las que no llevan gravedad de seguridad y con qué se encontraron. */
  const codeScanningHtml = (d) =>
    alertsHtml(d, 'codeScanning', () => {
      if (!d.total) return '';
      const list = U.esc(i18n.fmtList(d.tools.map((x) => `\u2068${x.name}\u2069 (${U.fmtNum(x.count)})`)));
      return (d.other ? `<p class="hl-line" id="hl-codeScanning-other">${U.esc(t('health.codeScanningOther', { n: U.fmtNum(d.other) }))}</p>` : '') + (list ? `<p class="hl-line" id="hl-codeScanning-tools">${t('health.codeScanningTools', { list })}</p>` : '');
    });

  /** Las de secretos expuestos (ítem 297): cuántas, las que siguen funcionando (son las urgentes) y de qué clase. */
  const secretsHtml = (d) =>
    alertsHtml(d, 'secrets', () => {
      // GitHub no manda los genéricos en esa consulta: se dice siempre, para que un cero no pase por «no hay ninguno»
      const generic = `<p class="hl-none" id="hl-secrets-generic">${U.esc(t('health.secretsGeneric'))}</p>`;
      if (!d.total) return generic;
      const list = U.esc(i18n.fmtList(d.types.map((x) => `\u2068${x.name}\u2069 (${U.fmtNum(x.count)})`)));
      return (d.active ? `<p class="hl-line" id="hl-secrets-active">${U.esc(t('health.secretsActive', { n: U.fmtNum(d.active) }))}</p>` : '') + (list ? `<p class="hl-line" id="hl-secrets-types">${t('health.secretsTypes', { list })}</p>` : '') + generic;
    }, () => t('health.secretsCount', { n: U.fmtNum(d.total) }));

  const bySeverity = (d) => t('health.dependabotCount', { n: U.fmtNum(d.total), critical: U.fmtNum(d.critical), high: U.fmtNum(d.high), medium: U.fmtNum(d.medium), low: U.fmtNum(d.low) });

  function alertsHtml(d, kind, extra = () => '', count = () => bySeverity(d)) {
    if (!d) return '';
    const note = (id, key, p) => `<p class="hl-none" id="hl-${kind}-${id}">${U.esc(t(key, p))}</p>`;
    const body =
      d.state === 'notoken'
        ? note('notoken', `health.${kind}NoToken`)
        : d.state === 'denied' || d.state === 'none'
          ? note(d.state, `health.${kind}${d.state === 'none' ? 'None' : 'Denied'}`)
          : d.state !== 'ok'
            ? note('error', `health.${kind}Error`)
            : (d.total
                ? `<p class="hl-line" id="hl-${kind}-count">${U.esc(count())}</p>`
                : `<p class="hl-line" id="hl-${kind}-zero">${U.esc(t('health.dependabotZero'))}</p>`) +
              extra() +
              (d.more ? note('more', 'health.dependabotMore', { n: U.fmtNum(d.total) }) : '') +
              (U.safeUrl(d.url)
                ? `<ul class="hl-list"><li><a class="hl-row" id="hl-${kind}-link" href="${U.esc(U.safeUrl(d.url))}" target="_blank" rel="noopener noreferrer"><span class="hl-main">${U.esc(t('health.dependabotOpen'))}</span></a></li></ul>`
                : '');
    return `<section class="hl-sec" id="hl-${kind}"><h3>${U.esc(t(`health.${kind}`))}</h3>${body}</section>`;
  }

  /** Los avisos de seguridad publicados del repo (ítem 237): cuántos hay por gravedad (o una línea que dice que no hay
      ninguno) y los últimos 5, cada uno con su gravedad, su CVE (o su GHSA si no tiene) y su fecha; cada fila lleva a la
      página del aviso, salvo en la demo. Con un fallo, lo dice; sin consulta, no sale. El resumen lo escribió alguien: va
      como texto. */
  const ADVISORY_LEVEL = { critical: 'health.advisoryCritical', high: 'health.advisoryHigh', medium: 'health.advisoryMedium', low: 'health.advisoryLow' };
  function advisoriesHtml(a) {
    if (!a) return '';
    if (a.state !== 'ok') return `<section class="hl-sec" id="hl-advisories"><h3>${U.esc(t('health.advisories'))}</h3><p class="hl-none" id="hl-advisories-error">${U.esc(t('health.advisoriesError'))}</p></section>`;
    if (!a.total) return `<section class="hl-sec" id="hl-advisories"><h3>${U.esc(t('health.advisories'))}</h3><p class="hl-line" id="hl-advisories-zero">${U.esc(t('health.advisoriesZero'))}</p></section>`;
    const rows = a.rows
      .map((r) => {
        const aside = asideOf([t(ADVISORY_LEVEL[r.severity] || 'health.advisoryUnknown'), r.cve || r.ghsa, r.published ? U.fmtDate(r.published) : '']);
        const body = `<span class="hl-main"><bdi>${U.esc(r.summary)}</bdi></span><span class="hl-aside"><span class="hl-sev hl-sev-${r.severity || 'unknown'}">${U.esc(aside)}</span></span>`;
        return `<li>${U.safeUrl(r.url) ? `<a class="hl-row" data-key="${U.esc(r.ghsa)}" href="${U.esc(U.safeUrl(r.url))}" target="_blank" rel="noopener noreferrer">${body}</a>` : `<span class="hl-row" data-key="${U.esc(r.ghsa)}">${body}</span>`}</li>`;
      })
      .join('');
    const count = `<p class="hl-line" id="hl-advisories-count">${U.esc(t('health.advisoriesCount', { n: U.fmtNum(a.total), critical: U.fmtNum(a.critical), high: U.fmtNum(a.high), medium: U.fmtNum(a.medium), low: U.fmtNum(a.low) }) + (a.unknown ? ` · ${t('health.advisoryUnknown')}: ${U.fmtNum(a.unknown)}` : ''))}</p>`; // sin gravedad, aparte: así la cuenta suma el total
    const more = a.more ? `<p class="hl-none" id="hl-advisories-more">${U.esc(t('health.advisoriesMore', { n: U.fmtNum(a.page || a.total) }))}</p>` : '';
    return `<section class="hl-sec" id="hl-advisories"><h3>${U.esc(t('health.advisories'))} <span class="hl-n">${U.fmtNum(a.total)}${a.more ? '+' : ''}</span></h3>${count}${more}<ul class="hl-list" data-list="advisories">${rows}</ul></section>`;
  }

  /** Los PRs abiertos por tamaño (ítem 265): cuántos son chicos, medianos o grandes y, sin los chicos, los más grandes
      primero, cada uno con sus líneas y sus archivos. Si a alguno no le llegó el tamaño, dice a cuántos; si a ninguno, no sale. */
  function prSizesHtml(p) {
    if (!p) return '';
    const n = U.fmtNum;
    const { SIZE_SMALL, SIZE_LARGE } = GB.health;
    const line = t('health.prSizesLine', { small: n(SIZE_SMALL), large: n(SIZE_LARGE), s: n(p.small), m: n(p.medium), l: n(p.large) });
    const rows = p.rows
      .map((r, i) => healthRow(r, i, `#${r.number} ${r.title}`, U.prSizeText(r.size)))
      .join('');
    return `<section class="hl-sec" id="hl-prsizes"><h3>${U.esc(t('health.prSizes'))} <span class="hl-n">${n(p.total)}</span></h3><p class="hl-line">${U.esc(line)}</p>${p.unknown ? `<p class="hl-none">${U.esc(t('health.prSizesUnknown', { n: n(p.unknown) }))}</p>` : ''}${rows ? `<ul class="hl-list" data-list="prSizes">${rows}</ul>` : ''}</section>`;
  }

  /** Quién revisa los PRs (ítem 267): por persona, los que revisó en 4 semanas y los que esperan la suya. */
  function reviewersHtml(v) {
    if (!v) return '';
    const n = U.fmtNum;
    const rows = v.rows
      .map((r) => `<li><span class="hl-row"><span class="hl-main"><bdi>${U.esc(r.name)}</bdi></span><span class="hl-aside">${U.esc(t('health.reviewersRow', { done: n(r.done), waiting: n(r.waiting) }))}</span></span></li>`)
      .join('');
    return `<section class="hl-sec" id="hl-reviewers"><h3>${U.esc(t('health.reviewers'))} <span class="hl-n">${n(v.people)}</span></h3><p class="hl-line">${U.esc(t('health.reviewersLine', { n: n(v.prs), weeks: n(v.weeks) }))}</p><ul class="hl-list">${rows}</ul></section>`;
  }

  /** Cuánto tarda el CI de la rama por defecto (ítem 259): por workflow, el más lento primero, la mediana de sus últimas
      corridas con éxito y la de las anteriores. Con un fallo, lo dice; sin consulta o sin corridas, no sale. */
  function ciTimesHtml(c) {
    if (!c) return '';
    const title = `<h3>${U.esc(t('health.ciTimes', { branch: `\u2068${c.branch}\u2069` }))}</h3>`;
    if (c.state !== 'ok') return `<section class="hl-sec" id="hl-citimes">${title}<p class="hl-none" id="hl-citimes-error">${U.esc(t('health.ciTimesError'))}</p></section>`;
    // en segundos o en minutos hasta las 3 horas: «2 h» no deja ver que un CI pasó de 95 a 130 minutos
    const took = (ms) => (ms < 6e4 ? GB.i18n.fmtUnit(Math.max(1, Math.round(ms / 1e3)), 'second') : ms < 108e5 ? GB.i18n.fmtUnit(Math.round(ms / 6e4), 'minute') : GB.i18n.fmtSpan(ms));
    const rows = c.rows
      .map((r) => `<li><span class="hl-row" data-key="${U.esc(r.name)}"><span class="hl-main"><bdi>${U.esc(r.name)}</bdi></span><span class="hl-aside">${U.esc(r.before == null ? took(r.median) : t('health.ciTimesBefore', { median: took(r.median), before: took(r.before) }))}</span></span></li>`)
      .join('');
    return `<section class="hl-sec" id="hl-citimes">${title}<ul class="hl-list" data-list="citimes">${rows}</ul>${c.hidden ? `<p class="hl-none">+${U.fmtNum(c.hidden)}</p>` : ''}</section>`;
  }

  /** Cuánto falla el CI de la rama por defecto (ítem 277): por workflow, el que más falla primero, cuántas de sus últimas
      corridas fallaron y cuántas pasaron recién al repetirse. Si nada falló, lo dice; sin consulta o sin corridas, no sale. */
  function ciFailsHtml(c) {
    if (!c) return '';
    const pct = new Intl.NumberFormat(i18n.locale, { style: 'percent' });
    const said = (r) =>
      [
        r.failed && t('health.ciFailsRow', { failed: U.fmtNum(r.failed), total: U.fmtNum(r.total), pct: pct.format(r.rate) }),
        r.retried && t('health.ciRetried', { n: U.fmtNum(r.retried) }),
      ].filter(Boolean).join(' · ');
    const rows = c.rows.map((r) => `<li><span class="hl-row" data-key="${U.esc(r.name)}"><span class="hl-main"><bdi>${U.esc(r.name)}</bdi></span><span class="hl-aside">${U.esc(said(r))}</span></span></li>`).join('');
    const body = rows ? `<ul class="hl-list" data-list="cifails">${rows}</ul>${c.hidden ? `<p class="hl-none">+${U.fmtNum(c.hidden)}</p>` : ''}` : `<p class="hl-none">${U.esc(t('health.ciFailsNone', { n: U.fmtNum(c.runs) }))}</p>`;
    return `<section class="hl-sec" id="hl-cifails"><h3>${U.esc(t('health.ciFails', { branch: `\u2068${c.branch}\u2069` }))}</h3>${body}</section>`;
  }

  /** Cuánto espera quien abre un issue (ítem 322): en cuánto tuvo respuesta la mitad, si la tuvo, y cuántos siguen sin ella. */
  function repliesHtml(r, span) {
    if (!r) return '';
    const lines = r.state !== 'ok' ? [['hl-none', t('health.panelError')]] : [r.median !== null && ['hl-line', t('health.repliesHalf', { time: span(r.median) })], ['hl-line', t('health.repliesStat', { date: U.fmtDate(r.from), n: U.fmtNum(r.total), open: U.fmtNum(r.open) })]].filter(Boolean);
    return `<section class="hl-sec" id="hl-replies"><h3>${U.esc(t('health.replies'))}</h3>${lines.map(([c, x]) => `<p class="${c}">${U.esc(x)}</p>`).join('')}</section>`;
  }

  /** La caché de Actions (ítem 328): cuánto ocupa y cuántas son, el tope si se sabe, un aviso cuando está casi llena y el
      enlace a su página, donde se borran. Con un fallo, lo dice; sin consulta o sin cachés, no sale. */
  function cacheHtml(c) {
    if (!c) return '';
    const size = (bytes) => i18n.fmtUnit(...(GB.allspace.sizeParts(bytes / 1024) || [0, 'kilobyte']));
    const line = (text) => `<p class="hl-line">${U.esc(text)}</p>`;
    const body = c.state !== 'ok' ? `<p class="hl-none">${U.esc(t('health.panelError'))}</p>`
      : line(asideOf([size(c.bytes), t('health.cacheCount', { n: U.fmtNum(c.count) })])) +
        (c.limit ? line(t('health.cacheLimit', { limit: size(c.limit), pct: i18n.fmtPct(c.pct / 100) })) : '') +
        (c.full ? line(t('health.cacheFull')) : '') +
        (U.safeUrl(c.url) ? `<ul class="hl-list"><li><a class="hl-row" id="hl-cache-link" href="${U.esc(U.safeUrl(c.url))}" target="_blank" rel="noopener noreferrer"><span class="hl-main">${U.esc(t('health.cacheOpen'))}</span></a></li></ul>` : '');
    return `<section class="hl-sec" id="hl-cache"><h3>${U.esc(t('health.cache'))}</h3>${body}</section>`;
  }

  /** El sitio de GitHub Pages (ítem 329): cómo terminó su última publicación y hace cuánto, el error que dio GitHub si falló, el
      enlace al sitio y el de sus publicaciones. Con un workflow propio, si su última corrida falló o sigue corriendo, eso, y el enlace a
      su registro (ítem 376). Con un fallo de la consulta, lo dice; sin consulta o sin sitio, no sale. */
  function pagesHtml(p) {
    if (!p) return '';
    const head = `<h3>${U.esc(t('health.pages'))}</h3>`;
    if (p.state !== 'ok') return `<section class="hl-sec" id="hl-pages">${head}<p class="hl-none">${U.esc(t('health.panelError'))}</p></section>`;
    // con un workflow propio, su última corrida manda (ítem 376): si falló antes de desplegar, el sitio sigue diciendo «publicado»
    const run = p.run && ['failed', 'running'].includes(p.run.state) ? p.run : null;
    const status = run ? t(run.state === 'failed' ? 'health.pagesRunFailed' : 'health.pagesRunActive', { name: `\u2068${run.name || 'GitHub Actions'}\u2069` }) // el nombre aislado: puede ir en otra dirección que la frase
      : t(p.status === 'built' ? 'health.pagesBuilt' : p.status === 'building' ? 'health.pagesBuilding' : p.status === 'queued' ? 'health.pagesQueued' : p.status === 'errored' ? 'health.pagesErrored' : 'health.pagesNone');
    const at = run ? run.at : p.at || p.run?.at;
    const link = (id, url, text) => (U.safeUrl(url) ? `<li><a class="hl-row" id="${id}" href="${U.esc(U.safeUrl(url))}" target="_blank" rel="noopener noreferrer"><span class="hl-main">${U.esc(text)}</span></a></li>` : '');
    const links = link('hl-pages-site', p.site, t('health.pagesOpen')) + link('hl-pages-run', p.run?.url, t('health.pagesRunLog')) + link('hl-pages-runs', p.url, t('health.pagesRuns'));
    return `<section class="hl-sec" id="hl-pages">${head}` +
      `<p class="hl-line">${U.esc(asideOf([status, at ? U.timeAgo(at, Date.now()) : '']))}</p>` +
      (p.failed && p.error ? `<p class="hl-line"><bdi>${U.esc(t('health.pagesWhy', { msg: p.error }))}</bdi></p>` : '') +
      (links ? `<ul class="hl-list">${links}</ul>` : '') + '</section>';
  }

  /** Las corridas que esperan un permiso para desplegar (ítem 321), cada una a su página, donde GitHub deja aprobarla. */
  function waitingHtml(w) {
    if (!w) return '';
    const head = (n) => `<h3>${U.esc(t('health.waiting'))}${n ? ` <span class="hl-n">${U.esc(n)}</span>` : ''}</h3>`;
    if (w.state !== 'ok') return `<section class="hl-sec" id="hl-waiting">${head('')}<p class="hl-none">${U.esc(t('health.panelError'))}</p></section>`;
    const row = (key, url, body) => `<li>${U.safeUrl(url) ? `<a class="hl-row" data-key="${key}" href="${U.esc(U.safeUrl(url))}" target="_blank" rel="noopener noreferrer">${body}</a>` : `<span class="hl-row" data-key="${key}">${body}</span>`}</li>`;
    const now = Date.now();
    const rows = w.rows.map((r) => row(r.id, r.url, `<span class="hl-main"><bdi>${U.esc([r.name, r.title].filter((x, i, a) => x && a.indexOf(x) === i).join(' · ') || `#${r.id}`)}</bdi></span><span class="hl-aside">${U.esc(asideOf([r.branch, r.since ? t('health.waitingSince', { ago: U.timeAgo(r.since, now) }) : '']))}</span>`)); // desde que empezó la corrida: GitHub no dice desde cuándo espera
    if (w.url) rows.push(row('all', w.url, `<span class="hl-main">${U.esc(t('health.startersAll'))}</span>`));
    return `<section class="hl-sec" id="hl-waiting">${head(U.fmtNum(w.total))}<ul class="hl-list" data-list="waiting">${rows.join('')}</ul></section>`;
  }

  /** Los lenguajes del repo (ítem 271): cada uno con su parte del total y su barra, el que más pesa primero, y los demás
      juntos al final. Con un fallo, lo dice; sin consulta o sin código, no sale. */
  function languagesHtml(l) {
    if (!l) return '';
    const title = `<h3>${U.esc(t('health.languages'))}</h3>`;
    if (l.state !== 'ok') return `<section class="hl-sec" id="hl-languages">${title}<p class="hl-none" id="hl-languages-error">${U.esc(t('health.panelError'))}</p></section>`;
    const pct = (x) => {
      const fmt = new Intl.NumberFormat(i18n.locale, { style: 'percent', maximumFractionDigits: 1 });
      return x < 0.001 ? `<${fmt.format(0.001)}` : fmt.format(x);
    };
    const row = (key, name, share) => // aislado: en árabe, «C++» saldría como «++C»
      `<li class="hl-lang" data-key="${U.esc(key)}"><span class="hl-row"><span class="hl-main"><bdi>${U.esc(name)}</bdi></span><span class="hl-aside">${U.esc(pct(share))}</span></span><span class="hl-lang-bar" aria-hidden="true"><span style="width:${(share * 100).toFixed(1)}%"></span></span></li>`;
    const rows = l.rows.map((r) => row(r.name, r.name, r.share)).join('') + (l.others ? row('', t('health.languagesOthers', { n: U.fmtNum(l.others) }), l.othersShare) : '') + (l.missing ? row('', t('health.languagesRest'), l.missing) : '');
    return `<section class="hl-sec" id="hl-languages">${title}<ul class="hl-list" data-list="languages">${rows}</ul></section>`;
  }

  /** Quién sostuvo el proyecto en toda su historia (ítem 313): por persona, cuántos commits, entre qué meses y una barra por tramo. */
  function historyHtml(v) {
    if (!v) return '';
    const head = `<h3>${U.esc(t('health.history'))}${v.pending ? '' : ` <span class="hl-n">${U.fmtNum(v.total)}</span>`}</h3>`;
    if (v.pending) return `<section class="hl-sec" id="hl-history">${head}<p class="hl-none" id="hl-historypending">${U.esc(t('health.historyPending'))}</p></section>`;
    const months = new Intl.DateTimeFormat(i18n.locale, { month: 'short', year: 'numeric', timeZone: 'UTC' });
    const rows = v.rows.map((r) => {
      const body = `<span class="hl-main"><bdi>${U.esc(r.login || t('author.unknown'))}</bdi></span><span class="hl-aside">${U.esc(`${t('galaxy.commits', { n: r.total })} · ${months.formatRange(r.first, r.last)}`)}</span>`;
      const row = U.safeUrl(r.url) ? `<a class="hl-row" data-key="${U.esc(r.login)}" href="${U.esc(U.safeUrl(r.url))}" target="_blank" rel="noopener noreferrer">${body}</a>` : `<span class="hl-row">${body}</span>`;
      return `<li>${row}<span class="hl-spark" aria-hidden="true">${r.bars.map((h) => `<i style="height:${h}%"></i>`).join('')}</span></li>`;
    });
    return `<section class="hl-sec" id="hl-history">${head}<p class="hl-line">${U.esc(t('health.historyActive', { n: U.fmtNum(v.active), total: U.fmtNum(v.total) }))}</p><p class="hl-line" id="hl-half">${U.esc(t('health.historyHalf', { n: U.fmtNum(v.half), total: U.fmtNum(v.total) }))}</p><ul class="hl-list" data-list="history">${rows.join('')}</ul><div class="sr-row"><button type="button" class="btn btn-ghost" id="hl-people-csv">${U.esc(t('health.historyCsv'))}</button></div><div id="hl-people-out" role="status" aria-live="polite"></div></section>`;
  }

  /** Un fork frente a su original (ítem 318): cuánto va por delante y por detrás y, si le falta algo, el enlace para verlo. */
  function originHtml(o) {
    if (!o) return '';
    const link = U.safeUrl(o.missing) ? `<ul class="hl-list" data-list="origin"><li><a class="hl-row" data-key="missing" href="${U.esc(U.safeUrl(o.missing))}" target="_blank" rel="noopener noreferrer"><span class="hl-main">${U.esc(t('health.originMissing'))}</span></a></li></ul>` : '';
    const body = o.state === 'ok' ? `<p class="hl-line">${i18n.html('tip.ahead', { base: `\u2068${o.base}\u2069`, ahead: U.fmtNum(o.ahead), behind: U.fmtNum(o.behind) })}</p>${link}` : `<p class="hl-none">${U.esc(t('health.panelError'))}</p>`;
    return `<section class="hl-sec" id="hl-origin"><h3>${U.esc(t('health.origin'))}</h3>${body}</section>`;
  }

  /** El avance de los issues con sub-issues (ítem 314): cada fila dice cuántos lleva cerrados y, al abrirla, los trae y los lista. */
  function parentsHtml(p) {
    if (!p) return '';
    const head = (n) => `<h3>${U.esc(t('health.parents'))}${n ? ` <span class="hl-n">${U.esc(n)}</span>` : ''}</h3>`;
    if (p.state !== 'ok') return `<section class="hl-sec" id="hl-parents">${head('')}<p class="hl-none">${U.esc(t('health.panelError'))}</p></section>`;
    const link = (key, url, body, cls = '') => `<li>${U.safeUrl(url) ? `<a class="hl-row${cls}" data-key="${U.esc(key)}" href="${U.esc(U.safeUrl(url))}" target="_blank" rel="noopener noreferrer">${body}</a>` : `<span class="hl-row${cls}" data-key="${U.esc(key)}">${body}</span>`}</li>`;
    const subs = (r) => {
      if (!r.subs) return `<p class="hl-none">${U.esc(t('spend.loading'))}</p>`;
      if (r.subs.state === 'error') return `<p class="hl-none">${U.esc(t('health.panelError'))}</p>`;
      const rows = (r.subs.list || []).map((s) => link(`${r.number}>${s.repo}#${s.number}`, s.url, `<span class="hl-main"><bdi>${U.esc(s.title)}</bdi></span><span class="hl-aside">${U.esc([`${s.repo}#${s.number}`, s.closed ? t('health.subClosed') : ''].filter(Boolean).join(' · '))}</span>`, s.closed ? ' hl-done' : ''));
      return `<ul class="hl-list hl-subs" data-list="parents">${rows.join('')}${r.url ? link(`${r.number}>`, r.url, `<span class="hl-main">${U.esc(t('feed.openGithub'))}</span><span class="hl-aside">#${r.number}</span>`) : ''}</ul>`;
    };
    const rows = p.rows.map((r) => {
      const open = source.openSubs?.has(r.number);
      return `<li><button type="button" class="hl-row" data-key="${r.number}" data-subs="${r.number}" aria-expanded="${!!open}"><span class="hl-main"><bdi>${U.esc(r.title)}</bdi></span><span class="hl-aside">${U.esc(`#${r.number} · ${milestoneProgress(r)}`)}</span></button><span class="hl-lang-bar" aria-hidden="true"><span style="width:${r.pct}%"></span></span>${open ? subs(r) : ''}</li>`;
    });
    if (p.url) rows.push(link('all', p.url, `<span class="hl-main">${U.esc(t('health.startersAll'))}</span>`));
    return `<section class="hl-sec" id="hl-parents">${head(U.fmtNum(p.total) + (p.more ? '+' : ''))}<ul class="hl-list" data-list="parents">${rows.join('')}</ul></section>`;
  }

  /** De qué hablan los issues abiertos (ítem 332): las etiquetas más usadas, cada una con cuántos la llevan y el enlace a esos
      issues. El nombre lo escribió alguien: va como texto. Sin consulta o sin etiquetas, no sale. */
  function labelsHtml(l) {
    if (!l) return '';
    const row = (r) => {
      const body = `<span class="hl-main">${r.name === null ? U.esc(t('health.labelsBare')) : `<bdi>${U.esc(r.name)}</bdi>`}</span><span class="hl-aside">${U.esc(asideOf([U.fmtNum(r.n), i18n.fmtPct(r.share)]))}</span>`;
      const key = r.name === null ? 'bare' : `l:${r.name}`;
      return `<li>${U.safeUrl(r.url) ? `<a class="hl-row" data-key="${U.esc(key)}" href="${U.esc(U.safeUrl(r.url))}" target="_blank" rel="noopener noreferrer">${body}</a>` : `<span class="hl-row" data-key="${U.esc(key)}">${body}</span>`}</li>`;
    };
    return `<section class="hl-sec" id="hl-labels"><h3>${U.esc(t('health.labels'))}</h3><p class="hl-line">${U.esc(t(l.more ? 'health.labelsMore' : 'health.labelsAll', { n: U.fmtNum(l.total) }))}</p><ul class="hl-list" data-list="labels">${l.rows.map(row).join('')}</ul>${l.rest ? `<p class="hl-line" id="hl-labels-rest">${U.esc(t('notify.more', { n: U.fmtNum(l.rest) }))}</p>` : ''}</section>`;
  }

  /** Dos listas de issues con la misma forma. Los que más pide la gente (`wanted`, ítem 315), con sus 👍; y los de para empezar a
      contribuir (ítem 272): los más nuevos con la etiqueta «good first issue», cada uno a su página
      salvo en la demo, y si hay más, el enlace a todos. Con un fallo, lo dice; sin ninguno, no sale. El título lo escribió
      alguien: va como texto. */
  function startersHtml(s, id = 'starters') {
    if (!s) return '';
    const head = (n) => `<h3>${U.esc(t(id === 'wanted' ? 'health.wanted' : 'health.starters'))}${n ? ` <span class="hl-n">${U.esc(n)}</span>` : ''}</h3>`;
    if (s.state !== 'ok') return `<section class="hl-sec" id="hl-${id}">${head('')}<p class="hl-none" id="hl-${id}-error">${U.esc(t('health.panelError'))}</p></section>`;
    const now = Date.now();
    const row = (key, url, body, own = '') =>
      `<li>${U.safeUrl(url) ? `<a class="hl-row"${own} data-key="${key}" href="${U.esc(U.safeUrl(url))}" target="_blank" rel="noopener noreferrer">${body}</a>` : `<span class="hl-row" data-key="${key}">${body}</span>`}</li>`;
    const rows = s.rows.map((r) => row(r.number, r.url, `<span class="hl-main"><bdi>${U.esc(r.title)}</bdi></span><span class="hl-aside">${r.up ? `<span aria-hidden="true">👍 </span><span class="sr-only">+1: </span>${U.esc(U.fmtNum(r.up))} · ` : ''}${U.esc([`#${r.number}`, r.created ? U.timeAgo(r.created, now) : ''].filter(Boolean).join(' · '))}</span>`)).join('');
    const all = (s.more || s.total > s.rows.length) && s.url ? row('all', s.url, `<span class="hl-main">${U.esc(t(/^(codeberg|forgejo)$/.test(source?.host) ? 'health.seeAll' : 'health.startersAll'))}</span>`, ' id="hl-starters-all"') : '';
    return `<section class="hl-sec" id="hl-${id}">${head(s.total ? U.fmtNum(s.total) + (s.more ? '+' : '') : '')}<ul class="hl-list" data-list="${id}">${rows}${all}</ul></section>`;
  }

  /** Las ramas ya fusionadas (ítem 302) y el comando que las borra: GraphBranch lo escribe y no lo corre. Nada sin ramas así. */
  function mergedBranchesHtml(m, span) {
    if (!m?.total) return '';
    const title = t('health.mergedBranches', { branch: '\u2068' + m.branch + '\u2069' });
    const cmd = m.command
      ? `<p class="hl-none">${U.esc(t('health.mergedHelp'))}</p><p class="hl-none">${U.esc(t('health.mergedCheck'))}</p><pre class="hl-digest" id="cleanup-md" dir="ltr" tabindex="0" aria-label="${U.esc(title)}"></pre><div class="sr-row"><button type="button" class="btn btn-ghost" id="cleanup-copy" aria-label="${U.esc(`${t('clone.copy')}: ${title}`)}">${U.esc(t('clone.copy'))}</button></div><div id="cleanup-out" role="status" aria-live="polite"></div>`
      : '';
    const left = m.left ? `<p class="hl-none">${U.esc(t('health.mergedLeft', { n: U.fmtNum(m.left) }))}</p>` : '';
    return `<div id="hl-merged">${healthList('merged', title, m, (r) => [r.name, span(r.idle)]).replace(/<\/section>$/, () => `${cmd}${left}</section>`)}</div>`;
  }

  /** La versión que sigue (ítem 319), con cuántos commits de cada tipo la piden. Los tipos van como los escribe la convención. */
  function nextLine(n) {
    if (!n) return '';
    const list = [['BREAKING CHANGE', n.breaking], ['feat', n.feat], ['fix', n.fix]].filter(([, k]) => k).map(([type, k]) => `${type}: ${U.fmtNum(k)}`);
    return t('health.unreleasedNext', { tag: `\u2068${n.tag}\u2069`, list: `\u2068${list.join(' · ')}\u2069` });
  }

  /** Lo que falta publicar (ítem 284): los commits de la rama por defecto desde su último tag. Sin un tag cargado, no sale. */
  function unreleasedHtml(u) {
    if (!u) return '';
    const now = Date.now();
    const iso = (s) => `\u2068${s}\u2069`; // un nombre de rama o de tag, aislado: en árabe no desordena la frase
    const names = { branch: iso(u.branch), tag: iso(u.tag.name) };
    const lines = u.commits
      ? [t('health.unreleasedLine', { ...names, commits: t('galaxy.commits', { n: u.commits }), ago: U.timeAgo(u.tag.time, now) }), u.oldest ? t('health.unreleasedOldest', { ago: U.timeAgo(u.oldest, now) }) : '', nextLine(u.next), u.partial ? t('health.unreleasedPartial') : '']
      : [t('health.unreleasedNone', names)];
    return `<section class="hl-sec" id="hl-unreleased"><h3>${U.esc(t('health.unreleased'))}</h3>${lines.filter(Boolean).map((l) => `<p class="hl-line">${U.esc(l)}</p>`).join('')}</section>`;
  }

  /** Las visitas y los clones de los últimos 14 días (ítem 288): cuántos, cuántos únicos y cada día, y de dónde llegan las
      visitas. Se ven las cifras con «·»; un lector de pantalla lee cada una con su fecha. */
  function trafficHtml(x) {
    if (!x) return '';
    const head = `<h3>${U.esc(t('health.traffic'))}</h3>`;
    if (x.state !== 'ok') return `<section class="hl-sec" id="hl-traffic">${head}<p class="hl-none" id="hl-traffic-error">${U.esc(t('health.panelError'))}</p></section>`;
    const side = (id, key, s) => {
      if (!s) return '';
      const vals = s.days.map((d) => U.fmtNum(d.n));
      const said = i18n.fmtList(s.days.map((d, i) => `${vals[i]} (${i18n.fmtDayUTC(d.day)})`));
      const [before, after = ''] = t('health.trafficDays', { list: '\u0001' }).split('\u0001');
      return (
        `<p class="hl-line" id="hl-${id}">${U.esc(t(key, { n: U.fmtNum(s.count), unique: U.fmtNum(s.uniques) }))}</p>` +
        (s.count ? `<p class="hl-line" id="hl-${id}-days">${U.esc(before)}<span class="hl-vals" aria-hidden="true">${U.esc(vals.join(' · '))}</span><span class="sr-only">${U.esc(said)}</span>${U.esc(after)}</p>` : '')
      );
    };
    const from = x.from.map((r) => `<li><span class="hl-row"><span class="hl-main"><bdi>${U.esc(r.name)}</bdi></span><span class="hl-aside">${U.esc(t('health.trafficViews', { n: U.fmtNum(r.count), unique: U.fmtNum(r.uniques) }))}</span></span></li>`);
    return `<section class="hl-sec" id="hl-traffic">${head}${side('views', 'health.trafficViews', x.views)}${side('clones', 'health.trafficClones', x.clones)}${from.length ? `<div class="hl-sub"><h4 id="hl-from-h">${U.esc(t('health.trafficFrom'))}</h4><ul class="hl-list" data-list="from" aria-labelledby="hl-from-h">${from.join('')}</ul></div>` : ''}</section>`;
  }

  /** Las descargas de los últimos releases (ítem 281): la suma en el título y una fila por release, el más nuevo primero, a su
      página salvo en la demo. Con un fallo, lo dice; sin releases con archivos, no sale. Si la forja dice cuáles son inmutables
      (ítem 335), cuántos lo son y la marca en su fila. */
  function downloadsHtml(d) {
    if (!d) return '';
    const head = (n) => `<h3>${U.esc(t('health.downloads'))}${n ? ` <span class="hl-n">${U.esc(n)}</span>` : ''}</h3>`;
    if (d.state !== 'ok') return `<section class="hl-sec" id="hl-downloads">${head('')}<p class="hl-none" id="hl-downloads-error">${U.esc(t('health.panelError'))}</p></section>`;
    const now = Date.now();
    const rows = d.rows.map((r) => {
      const aside = [t('health.downloadsRow', { n: U.fmtNum(r.downloads), files: U.fmtNum(r.files) }), r.time ? U.timeAgo(r.time, now) : '', r.immutable ? t('health.downloadsImmutable') : ''].filter(Boolean).join(' · ');
      const body = `<span class="hl-main"><bdi>${U.esc(r.tag)}</bdi></span><span class="hl-aside">${U.esc(aside)}</span>`;
      return `<li>${U.safeUrl(r.url) ? `<a class="hl-row" data-key="${U.esc(r.tag)}" href="${U.esc(U.safeUrl(r.url))}" target="_blank" rel="noopener noreferrer">${body}</a>` : `<span class="hl-row" data-key="${U.esc(r.tag)}">${body}</span>`}</li>`;
    });
    const fixed = d.immutable ? `<p class="hl-line" id="hl-downloads-immutable">${U.esc(t('health.downloadsImmutableN', { n: U.fmtNum(d.immutable.n), of: U.fmtNum(d.immutable.of) }))}</p>` : '';
    return `<section class="hl-sec" id="hl-downloads">${head(U.fmtNum(d.total))}${fixed}<ul class="hl-list" data-list="downloads">${rows.join('')}</ul></section>`;
  }

  /** El perfil de comunidad (ítem 262): el porcentaje de GitHub, qué archivos recomendados tiene el repo y cuáles le faltan, y
      el enlace a la página donde GitHub los explica. Con un fallo, lo dice; sin consulta, privado o de un fork, no sale. */
  const COMMUNITY = { readme: 'README', license: 'health.fileLicense', contributing: 'health.fileContributing', code_of_conduct: 'health.fileConduct', issue_template: 'health.fileIssue', pull_request_template: 'health.filePr' };
  function communityHtml(c) {
    if (!c) return '';
    const names = (list) => i18n.fmtList(list.map((k) => (k === 'readme' ? COMMUNITY.readme : t(COMMUNITY[k]))));
    const body =
      c.state !== 'ok'
        ? `<p class="hl-none" id="hl-community-error">${U.esc(t('health.communityError'))}</p>`
        : `<p class="hl-line">${U.esc(t('health.communityPct', { pct: U.fmtNum(c.pct) }))}</p>` +
          (c.has.length ? `<p class="hl-line" id="hl-community-has">${U.esc(t('health.communityHas', { list: names(c.has) }))}</p>` : '') +
          (c.missing.length ? `<p class="hl-line" id="hl-community-missing">${U.esc(t('health.communityMissing', { list: names(c.missing) }))}</p>` : '') +
          (U.safeUrl(c.url) && c.missing.length ? `<ul class="hl-list"><li><a class="hl-row" id="hl-community-link" href="${U.esc(U.safeUrl(c.url))}" target="_blank" rel="noopener noreferrer"><span class="hl-main">${U.esc(t('health.communityOpen'))}</span></a></li></ul>` : '');
    return `<section class="hl-sec" id="hl-community"><h3>${U.esc(t('health.community'))}</h3>${body}</section>`;
  }

  /** Cómo citar el repo (ítem 326): un botón que lee su CITATION.cff (una consulta) y, con eso, la cita en BibTeX para copiar.
      La guarda la fuente (`source.cite`): sigue ahí cuando la salud se rehace. */
  const canCite = (s) => ['github', 'gitlab', 'codeberg', 'forgejo'].includes(s.host || 'github') && typeof s.readFile === 'function' && !!GB.clone.urlOf(s);
  function citeHtml(s) {
    if (!canCite(s)) return '';
    const c = s.cite;
    const title = t('health.cite');
    const body = c?.bib
      ? `<p class="hl-none" id="hl-cite-from">${U.esc(t(c.own ? 'health.citeOwn' : 'health.citeNone'))}</p><pre class="hl-digest" id="cite-md" dir="ltr" tabindex="0" aria-label="${U.esc(title)}" aria-describedby="hl-cite-from"></pre><div class="sr-row"><button type="button" class="btn btn-ghost" id="cite-copy" aria-label="${U.esc(`${t('clone.copy')}: ${title}`)}">${U.esc(t('clone.copy'))}</button></div><div id="cite-out" role="status" aria-live="polite"></div>`
      : `<p class="hl-none">${U.esc(t('health.citeHelp'))}</p><button type="button" class="btn btn-ghost" id="hl-cite-go">${U.esc(t('health.citeGo'))}</button><div id="hl-cite-out" role="status" aria-live="polite">${U.esc(c?.busy ? t('spend.loading') : c?.error ? i18n.text(c.error) : '')}</div>`;
    return `<section class="hl-sec" id="hl-cite"><h3>${U.esc(title)}</h3>${body}</section>`;
  }
  async function askCite() {
    const asked = source;
    if (asked.cite?.busy) return;
    const paint = () => {
      if (source !== asked || !el.health.open) return;
      const had = document.activeElement?.id === 'hl-cite-go';
      renderHealth();
      if (had) ($('#cite-md') || $('#hl-cite-go'))?.focus();
    };
    const repoToCite = ({ data: { repo } }) => ({ owner: repo.owner, name: repo.name, url: repo.url });
    const today = () => {
      const d = new Date();
      return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
    };
    asked.cite = { busy: true };
    $('#hl-cite-out').textContent = t('spend.loading');
    try {
      const file = await asked.readFile({ path: 'CITATION.cff', ref: asked.data.repo.defaultBranch || 'HEAD' });
      asked.cite = GB.citation.cite(file.binary ? null : file.text, repoToCite(asked), today());
    } catch (err) {
      if (err?.editKind === 'dir') asked.cite = GB.citation.cite(null, repoToCite(asked), today()); // una carpeta con ese nombre: como si no estuviera
      else {
        asked.cite = { error: err?.msg || err?.message || String(err) };
        const out = source === asked && $('#hl-cite-out');
        if (out) out.textContent = i18n.text(asked.cite.error); // en el mismo sitio, sin rehacer el panel: así se anuncia
        return;
      }
    }
    paint();
  }

  /** De qué depende el proyecto (ítem 338): un botón que pide a GitHub su informe de dependencias (una consulta) y dice cuántas
      son, de qué ecosistemas y con qué licencias. Solo GitHub y la demo. Lo guarda la fuente (`source.deps`): sigue ahí cuando la
      salud se rehace. Los nombres de las licencias los escribió alguien: van como texto. */
  const canDeps = (s) => (s.host || 'github') === 'github' && typeof s.dependencies === 'function';
  const depsList = (rows) => i18n.fmtList(rows.map((r) => `\u2068${r.name}\u2069 ${U.fmtNum(r.n)}`));
  function depsHtml(s) {
    if (!canDeps(s)) return '';
    const d = s.deps;
    const title = t('health.deps');
    const line = (id, text) => `<p class="hl-line" id="hl-deps-${id}">${U.esc(text)}</p>`;
    const link = U.safeUrl(s.data?.repo?.url) ? `<ul class="hl-list"><li><a class="hl-row" id="hl-deps-link" href="${U.esc(U.safeUrl(s.data.repo.url) + '/network/dependencies')}" target="_blank" rel="noopener noreferrer"><span class="hl-main">${U.esc(t('health.depsOpen'))}</span></a></li></ul>` : '';
    let body;
    if (d?.state === 'ok') {
      body = !d.total
        ? line('zero', t('health.depsZero'))
        : line('count', t('health.depsCount', { n: U.fmtNum(d.total) })) +
          (d.ecosystems.length ? line('eco', t('health.depsEcosystems', { list: depsList(d.ecosystems) })) : '') +
          (d.licenses.length ? line('licenses', t('health.depsLicenses', { list: depsList(d.licenses) })) : '') +
          (d.otherLicenses ? line('other', t('health.depsOther', { n: U.fmtNum(d.otherLicenses) })) : '') +
          (d.unlicensed ? line('unlicensed', t('health.depsUnlicensed', { n: U.fmtNum(d.unlicensed) })) : '') +
          link;
    } else if (d?.state === 'none') body = `<p class="hl-none" id="hl-deps-none">${U.esc(t('health.depsNone'))}</p>`;
    else
      body = `<p class="hl-none">${U.esc(t('health.depsHelp'))}</p><button type="button" class="btn btn-ghost" id="hl-deps-go">${U.esc(t('health.depsGo'))}</button><div id="hl-deps-out" role="status" aria-live="polite">${U.esc(d?.busy ? t('spend.loading') : d?.state === 'error' ? t('health.depsError') : d?.error ? i18n.text(d.error) : '')}</div>`;
    return `<section class="hl-sec" id="hl-deps"><h3>${U.esc(title)}</h3>${body}</section>`;
  }
  async function askDeps() {
    const asked = source;
    if (asked.deps?.busy) return;
    asked.deps = { busy: true };
    $('#hl-deps-out').textContent = t('spend.loading');
    let next;
    try {
      next = (await asked.dependencies()) || { state: 'none' };
    } catch (err) {
      next = { error: err?.msg || err?.message || String(err) };
    }
    asked.deps = next;
    if (source !== asked || !el.health.open) return;
    if (next.state !== 'ok' && next.state !== 'none') {
      const out = $('#hl-deps-out'); // en el mismo sitio, sin rehacer el panel: así se anuncia y el foco sigue en el botón
      if (out) out.textContent = next.error ? i18n.text(next.error) : t('health.depsError');
      return;
    }
    const had = document.activeElement?.id === 'hl-deps-go';
    renderHealth();
    if (had) {
      const to = $('#hl-deps-count') || $('#hl-deps-zero') || $('#hl-deps-none');
      if (to) {
        to.tabIndex = -1; // el botón se fue: el foco va a lo que llegó, y el lector lo lee
        to.focus();
      }
    }
  }

  /** Lo que se cerró de un hito, sobre el total. */
  const milestoneProgress = (r) => (r.total ? t('health.milestoneProgress', { closed: U.fmtNum(r.closed), total: U.fmtNum(r.total), pct: U.fmtNum(r.pct) }) : t('health.milestoneEmpty'));

  /** Los hitos abiertos de GitHub (ítem 236): hasta 10, el de fecha más cercana primero, cada uno con su avance (issues
      cerrados sobre el total), su fecha y, si ya pasó, «venció»; cada fila lleva a la página del hito, salvo en la demo.
      Con un fallo, lo dice; sin consulta o sin hitos, no sale. El título lo escribió alguien: va como texto. */
  function milestonesHtml(m) {
    if (!m) return '';
    if (m.state !== 'ok') return `<section class="hl-sec" id="hl-milestones"><h3>${U.esc(t('health.milestones'))}</h3><p class="hl-none" id="hl-milestones-error">${U.esc(t('health.milestonesError'))}</p></section>`;
    const rows = m.rows
      .map((r) => {
        const progress = milestoneProgress(r);
        const when = r.due ? t(r.overdue ? 'health.milestoneOverdue' : 'health.milestoneDue', { date: i18n.fmtDayUTC(r.due) }) : t('health.milestoneNoDue') /* en UTC, como lo cuenta GitHub: el mismo día que lleva el .ics */;
        const body = `<span class="hl-main"><bdi>${U.esc(r.title)}</bdi></span><span class="hl-aside">${U.esc(progress)} · <span class="${r.overdue ? 'hl-overdue' : 'hl-due'}">${U.esc(when)}</span></span>`;
        return `<li>${U.safeUrl(r.url) ? `<a class="hl-row" data-key="${r.number}" href="${U.esc(U.safeUrl(r.url))}" target="_blank" rel="noopener noreferrer">${body}</a>` : `<span class="hl-row" data-key="${r.number}">${body}</span>`}</li>`;
      })
      .join('');
    const forge = /^(codeberg|forgejo)$/.test(source?.host); // los otros textos nombran a GitHub
    const tail = m.more || m.hidden ? t(forge ? 'health.milestonesHere' : m.more ? 'health.milestonesMany' : 'health.milestonesMore', { n: U.fmtNum(m.rows.length + m.hidden) + (forge && m.more ? '+' : ''), shown: U.fmtNum(m.rows.length) }) : '';
    return `<section class="hl-sec" id="hl-milestones"><h3>${U.esc(t('health.milestones'))} <span class="hl-n">${U.fmtNum(m.rows.length + m.hidden)}</span></h3><ul class="hl-list" data-list="milestones">${rows}</ul>${tail ? `<p class="hl-none" id="hl-milestones-more">${U.esc(tail)}</p>` : ''}${m.rows.some((r) => r.due) ? `<div class="sr-row"><button type="button" class="btn btn-ghost" id="hl-milestones-ics">${U.esc(t('health.milestonesIcs'))}</button></div><div id="hl-milestones-out" role="status" aria-live="polite"></div>` : ''}</section>`;
  }

  /** Las discusiones de GitHub sin respuesta (ítem 238): cuántas hay y las más viejas, cada una con su categoría y hace
      cuánto se abrió; cada fila lleva a su página, salvo en la demo. Sin token, ninguna o con un fallo, lo dice; sin
      consulta o sin discusiones, no sale. El título y la categoría los escribió alguien: van como texto. */
  function discussionsHtml(d) {
    if (!d) return '';
    const head = (n) => `<h3>${U.esc(t('health.discussions'))}${n ? ` <span class="hl-n">${U.esc(n)}</span>` : ''}</h3>`;
    const note = (id, key, p) => `<p class="hl-none" id="hl-discussions-${id}">${U.esc(t(key, p))}</p>`;
    if (d.state === 'notoken') return `<section class="hl-sec" id="hl-discussions">${head('')}${note('notoken', 'health.discussionsNoToken')}</section>`;
    if (d.state !== 'ok') return `<section class="hl-sec" id="hl-discussions">${head('')}${note('error', 'health.discussionsError')}</section>`;
    if (!d.total) return `<section class="hl-sec" id="hl-discussions">${head('0')}${note('zero', 'health.discussionsZero')}</section>`;
    const now = Date.now();
    const rows = d.rows
      .map((r) => {
        const aside = asideOf([r.category, r.created ? U.timeAgo(r.created, now) : '']);
        const body = `<span class="hl-main"><bdi>${U.esc(r.title)}</bdi></span>${aside ? `<span class="hl-aside">${U.esc(aside)}</span>` : ''}`;
        return `<li>${U.safeUrl(r.url) ? `<a class="hl-row" data-key="${r.number}" href="${U.esc(U.safeUrl(r.url))}" target="_blank" rel="noopener noreferrer">${body}</a>` : `<span class="hl-row" data-key="${r.number}">${body}</span>`}</li>`;
      })
      .join('');
    const n = U.fmtNum(d.total) + (d.more ? '+' : '');
    const tail = d.more || d.total > d.rows.length ? note('oldest', 'health.discussionsOldest', { shown: U.fmtNum(d.rows.length) }) : '';
    return `<section class="hl-sec" id="hl-discussions">${head(n)}<ul class="hl-list" data-list="discussions">${rows}</ul>${tail}</section>`;
  }

  /** La firma de un commit en palabras (ítem 230), para las filas de la salud: sin firma, o firmado sin verificar con el
      motivo que da GitHub. */
  const sigText = (r) => (r.state === 'UNSIGNED' ? t('tip.sigNone') : t('tip.sigBad', { reason: r.state }));

  /** Los commits de la rama por defecto de las últimas 4 semanas sin firma verificada (ítem 230): cuántos de los que entraron
      y los más recientes, cada uno con su motivo, que llevan a su commit en el grafo. Sin la firma (otra fuente, un repo
      local), la sección no sale. */
  function signedHtml(s) {
    if (!s) return '';
    const rows = s.rows
      .map((r, i) => `<li><button type="button" class="hl-row" data-go="${i}" data-key="${U.esc(r.sha)}" title="${U.esc(t('feed.locate'))}"><span class="hl-main"><bdi>${U.esc(`${r.sha.slice(0, 7)} ${r.message}`)}</bdi></span><span class="hl-aside">${U.esc(sigText(r))}</span></button></li>`)
      .join('');
    // la rama va aislada (FSI…PDI): en árabe o hebreo un nombre en caracteres latinos no desordena la frase
    return `<section class="hl-sec" id="hl-signed"><h3>${U.esc(t('health.signed'))}</h3><p class="hl-line" id="hl-signed-count">${U.esc(t('health.signedCount', { branch: '\u2068' + s.branch + '\u2069', weeks: GB.health.SIGN_DAYS / 7, n: U.fmtNum(s.unverified), total: U.fmtNum(s.total) }))}</p>${rows ? `<ul class="hl-list" data-list="signed">${rows}</ul>` : ''}</section>`;
  }

  let statsWaiting = []; // lo que el último dibujo del panel ya decía que GitHub está calculando
  let healthOf = null; // de qué fuente y en qué idioma es lo que está dibujado en el panel, y si aún quedaban ramas por cargar
  const tipsOf = (data) => [...data.branches.values()].map((b) => `${b.name}:${b.sha}`).join(' ');
  let tightTimer = 0; // hasta que se renueve la cuota, con el aviso a la vista
  /** ¿Rehacer el panel le quitaría algo de las manos a quien lo usa? Un texto elegido o una lista desplegada. */
  function healthInUse() {
    const picked = getSelection();
    if (!picked.isCollapsed && el.healthBody.contains(picked.anchorNode)) return true;
    const at = document.activeElement;
    if (at?.tagName !== 'SELECT' || !el.healthBody.contains(at)) return false;
    try {
      return at.matches(':open');
    } catch {
      return true; // un navegador sin :open no dice si está desplegada
    }
  }

  function renderHealth() {
    const had = healthFocusKey();
    // lo que la persona ya pidió en el panel abierto (comparar dos ramas, los choques, los PRs guardados) sigue ahí cuando llega otro dato
    const kept =
      el.health.open && healthOf?.source === source && healthOf.locale === i18n.locale
        ? { cmp: $('#cmp-out'), clash: $('#hl-clash-out'), pull: $('#hl-forkprs-out'), a: $('#cmp-a').value, b: $('#cmp-b').value, comparing: $('#cmp-go').disabled, clashing: $('#hl-clash-go').disabled }
        : null;
    // y lo que dijo cada botón (qué archivo se guardó, «Copiado»), mientras el texto que copió siga siendo el mismo
    const mdOf = (n) => document.getElementById(n.id.replace(/-out$/, '-md'))?.textContent;
    const said = kept ? [...el.healthBody.querySelectorAll('[role="status"][id$="-out"]')].filter((n) => n.textContent && !Object.values(kept).includes(n)).map((n) => [n, mdOf(n)]) : [];
    // hasta dónde se había bajado, en el panel y en cada resumen con su propio desplazamiento
    const scrolled = kept ? [el.health, el.healthBody.parentElement, ...el.healthBody.querySelectorAll('pre[id]')].filter((n) => n.scrollTop).map((n) => [n, n.scrollTop]) : [];
    const inKept = kept && [kept.cmp, kept.clash].some((n) => n.contains(document.activeElement)) ? document.activeElement : null;
    healthOf = { source, locale: i18n.locale, partial: !!source.more };
    const data = source.view ? source.view() : source.data;
    healthOf.tips = tipsOf(data);
    const acts = feed.items.filter((a) => a.repo === active?.key);
    const h = GB.health.compute(data, acts, Date.now(), forksByStars ? 'stars' : 'recent', { reviews: source.givesReviews?.() !== false, votes: !!source.givesVotes?.(), requestedStays: !!source.requestedStays?.() });
    const span = (ms) => GB.i18n.fmtSpan(ms);
    const stat = (label, n) => `<div class="hl-stat"><b>${U.fmtNum(n)}</b><span>${U.esc(label)}</span></div>`;
    // sin una dirección válida, una fila sin enlace: uno vacío abriría esta misma página
    const forkRows = h.forks.rows
      .map((r) => `<li><${U.safeUrl(r.url) ? 'a' : 'span'} class="hl-row" data-key="${U.esc(r.fullName)}"${U.safeUrl(r.url) ? ` href="${U.esc(U.safeUrl(r.url))}" target="_blank" rel="noopener noreferrer"` : ''}><span class="hl-main">${U.esc(r.fullName)}</span><span class="hl-aside">${r.stars ? `★ ${U.fmtNum(r.stars)} · ` : ''}${U.esc(span(r.idle))}</span></${U.safeUrl(r.url) ? 'a' : 'span'}></li>`)
      .join('');
    const delta = (w, p) => (w > p ? `+${U.fmtNum(w - p)}` : w < p ? `−${U.fmtNum(p - w)}` : '±0'); // la diferencia de esta semana frente a la anterior
    // forks nuevos de la semana frente a la anterior, de la actividad ya cargada (sin consultas): solo si alguna de las dos tiene alguno
    // la semana frente a la anterior; si la actividad cargada no llega entera a la anterior (prev null), solo esta semana
    const weekText = (n) => `${h.activityWeekComplete ? '' : '≥ '}${U.fmtNum(n)}`;
    const trend = (x, full, only) => (x.prev == null ? t(only, { week: weekText(x.week) }) : t(full, { week: weekText(x.week), prev: U.fmtNum(x.prev), delta: delta(x.week, x.prev) }));
    const forkTrend = showForks && (h.forkTrend.week || h.forkTrend.prev) ? `<p class="hl-line" id="hl-forks-trend">${U.esc(trend(h.forkTrend, 'health.forksNew', 'health.forksNewOnly'))}</p>` : '';
    const givesForks = isGitHub({ source });
    const forksBody = !showForks ? '' : !givesForks ? forkTrend : forkTrend + (forkRows ? `<ul class="hl-list" data-list="forks">${forkRows}</ul>` : h.forks.failed ? `<p class="hl-none" id="hl-forks-error">${U.esc(t('health.panelError'))}</p>` : `<p class="hl-none">${U.esc(t('health.none'))}</p>`);
    clearTimeout(tightTimer);
    const tight = source.healthTight?.() ?? null; // sin token y con poca cuota: lo que falta se pide con un botón
    if (tight === null && $('#hl-tight') && el.health.open) queueMicrotask(() => askHealthRest(source)); // lo pidieron, o la cuota se renovó con el panel abierto
    if (tight !== null) tightTimer = setTimeout(() => el.health.open && renderHealth(), Math.min(source.rate.reset * 1000 - Date.now() + 5000, 3700000)); // al renovarse, con margen por si el reloj va adelantado
    el.healthBody.innerHTML =
      (tight === null ? '' : `<section class="hl-sec" id="hl-tight"><p class="hl-line">${U.esc(t('health.tight', { n: U.fmtNum(tight) }))}</p>${tight ? `<button type="button" class="btn btn-ghost" id="hl-tight-go">${U.esc(t('health.tightGo'))}</button>` : ''}</section>`) +
      originHtml(h.origin) +
      // en otro servicio no hay lista que pedir: la sección sale solo si la actividad trajo forks nuevos
      (!givesForks && !forkTrend ? '' : `<section class="hl-sec" id="hl-forks"><h3>${U.esc(t('health.forks'))}${showForks && givesForks && !h.forks.failed ? ` <span class="hl-n">${U.fmtNum(h.forks.total)}</span>` : ''}</h3><label class="hl-switch"><input type="checkbox" id="hl-forks-toggle"${showForks ? ' checked' : ''}> ${U.esc(t('health.forksShow'))}</label>${showForks && givesForks ? `<label class="hl-switch"><input type="checkbox" id="hl-forks-stars"${forksByStars ? ' checked' : ''}> ${U.esc(t('health.forksByStars'))}</label>` : ''}${forksBody}</section>`) +
      `<section class="hl-sec" id="hl-stars"><h3>${U.esc(t('health.stars'))}</h3>${
        h.stars.week || h.stars.prev
          ? `<p class="hl-line">${U.esc(trend(h.stars, 'health.starsWeek', 'health.starsWeekOnly'))}</p>`
          : `<p class="hl-none">${U.esc(t('health.none'))}</p>`
      }</section>` +
      healthList('stale', t('health.stale'), h.stale, (r) => [r.name, span(r.idle)]) +
      (h.stashes ? healthList('stashes', t('health.stashes'), h.stashes, (r) => [r.message, asideOf([r.number, span(r.age)])]) : '') +
      (h.worktrees ? healthList('worktrees', t('health.worktrees'), h.worktrees, (r) => [r.folder, asideOf([r.on, r.gone && t('health.worktreeGone')])]) : '') +
      (h.unpushed ? healthList('unpushed', t('health.unpushed'), h.unpushed, (r) => [r.name, asideOf([t('galaxy.commits', { n: r.n }), span(r.age)])]) : '') +
      mergedBranchesHtml(h.mergedBranches, span) +
      healthList('prs', t('health.prs'), h.prs, (r) => [`#${r.number} ${r.title}`, span(r.age)]) +
      forkPrsHtml(h.forkPrs, span) +
      `<section class="hl-sec" id="hl-prstates"><h3>${U.esc(t('health.prStates'))}</h3>${['draft', 'conflict', 'failing', 'approved', 'waiting']
        .filter((k) => h.prStates[k].total)
        .map((k) => healthList('prs-' + k, t({ draft: 'health.prState.draft', conflict: 'health.prState.conflict', failing: 'health.prState.failing', approved: 'health.prState.approved', waiting: 'health.prState.waiting' }[k]), h.prStates[k], (r) => [`#${r.number} ${r.title}`, span(r.age)], true))
        .join('') || `<p class="hl-none">${U.esc(t('health.none'))}</p>`}${data.pulls.size ? `<div class="sr-row"><button type="button" class="btn btn-ghost" id="hl-prs-csv">${U.esc(t('health.prsCsv'))}</button><button type="button" class="btn btn-ghost" id="hl-prs-md">${U.esc(t('health.prsMd'))}</button></div><div id="hl-prs-out" role="status" aria-live="polite"></div>` : ''}${source.givesIssueList?.() ? `<div class="sr-row"><button type="button" class="btn btn-ghost" id="hl-issues-csv">${U.esc(t('health.issuesCsv'))}</button></div><div id="hl-issues-out" role="status" aria-live="polite"></div>` : ''}</section>` +
      prSizesHtml(h.prSizes) +
      (h.unreviewed ? `<div id="hl-unreviewed">${healthList('unreviewed', t('health.unreviewed'), h.unreviewed, (r) => [`#${r.number} ${r.title}`, span(r.age)])}</div>` : '') +
      reviewersHtml(h.reviewers) +
      `<section class="hl-sec"><h3>${U.esc(t('health.merged'))}</h3>${
        h.merged ? `<p class="hl-line">${U.esc(t('health.mergedStat', { median: span(h.merged.median), max: span(h.merged.max) }))}</p>` : `<p class="hl-none">${U.esc(t('health.none'))}</p>`
      }${weeklyLines(h.pace, showForks)}${weekdayLine(h.pace.commitWeekdays)}${punchCard(h.pace.commitHours)}${yearCalendar(h.year)}${commitTypeLines(h.pace.commitTypes)}${h.reverts ? `<p class="hl-line" id="hl-reverts">${U.esc(t('health.reverts', { n: U.fmtNum(h.reverts.n), total: U.fmtNum(h.reverts.total) }))}</p>` : ''}${hotspotLines(h.pace.hotspots)}${h.code?.pending ? `<p class="hl-none" id="hl-codepending">${U.esc(t('health.codePending'))}</p>` : ''}${h.absence ? `<p class="hl-line" id="hl-absence">${U.esc(t('health.absence', { n: h.absence.n, authors: U.fmtNum(h.absence.authors), commits: U.fmtNum(h.absence.commits) }))}</p>` : ''}</section>` +
      historyHtml(h.history) +
      cycleHtml(h.cycle, span) +
      `<section class="hl-sec" id="hl-dora"><h3>${U.esc(t('health.dora'))}</h3>${
        h.dora.deploys30 || h.dora.gap != null || h.dora.lead != null || h.dora.weeks.some(Boolean)
          ? `<p class="hl-line">${U.esc(t('health.doraFreq', { n: h.dora.deploys30, gap: h.dora.gap != null ? span(h.dora.gap) : '—' }))}</p>${seriesLine('hl-weeks', 'health.doraWeeks', { n: h.dora.weeks.length }, h.dora.weeks)}<p class="hl-line">${U.esc(h.leadSource.fromCommit ? t('health.doraLeadCommit', { median: span(h.dora.lead), n: h.leadSource.fromCommit, total: h.leadSource.total }) : t('health.doraLead', { median: h.dora.lead != null ? span(h.dora.lead) : '—' }))}</p>`
          : `<p class="hl-none">${U.esc(t('health.none'))}</p>`
      }</section>` +
      (data.deploys?.size ? `<div id="hl-deploys">${healthList('deploys', t('health.deploys'), h.deploys, (r) => [r.env, asideOf([r.sha.slice(0, 7), r.state === 'current' ? t('health.deployCurrent', { branch: r.head }) : r.state === 'behind' ? t('health.deployBehind', { branch: r.head, n: r.behind }) : t('health.deployUnknown'), r.status === 'ok' ? t('health.deployOk') : r.status === 'failed' ? t('health.deployFailed') : r.status === 'running' ? t('health.deployRunning') : '', r.age != null ? span(r.age) : ''])])}</div>` : h.deploys.failed ? `<section class="hl-sec" id="hl-deploys"><h3>${U.esc(t('health.deploys'))}</h3><p class="hl-none" id="hl-deploys-error">${U.esc(t('health.panelError'))}</p></section>` : '') +
      waitingHtml(h.waiting) +
      cacheHtml(h.cache) +
      pagesHtml(h.pages) +
      `<section class="hl-sec" id="hl-ci"><h3>${U.esc(t('health.ci'))}</h3>${
        h.ci.prs || h.ci.fails30
          ? (h.ci.prs ? `<p class="hl-line">${U.esc(t('health.ciPrs', { failing: h.ci.prs.failing, total: h.ci.prs.total, pct: Math.round(h.ci.prs.rate * 100) }))}</p>` : '') +
            `<p class="hl-line">${U.esc(t('health.ciFeed', { n: h.ci.fails30 }))}</p>`
          : `<p class="hl-none">${U.esc(t('health.none'))}</p>`
      }</section>` +
      ciTimesHtml(h.ciTimes) +
      ciFailsHtml(h.ciFails) +
      signedHtml(h.signed) +
      milestonesHtml(h.milestones) +
      languagesHtml(h.languages) +
      unreleasedHtml(GB.digest.unreleased(data)) +
      downloadsHtml(h.downloads) +
      trafficHtml(h.traffic) +
      labelsHtml(h.labels) +
      parentsHtml(h.parents) +
      repliesHtml(h.replies, span) +
      startersHtml(h.wanted, 'wanted') +
      startersHtml(h.starters) +
      communityHtml(h.community) +
      citeHtml(source) +
      depsHtml(source) +
      discussionsHtml(h.discussions) +
      dependabotHtml(h.dependabot) +
      codeScanningHtml(h.codeScanning) +
      secretsHtml(h.secrets) +
      advisoriesHtml(h.advisories) +
      scorecardHtml(h.scorecard, data.repo?.host) +
      `<section class="hl-sec" id="hl-clash"><h3>${U.esc(t('health.clash'))}</h3><p class="hl-none">${U.esc(t('health.clashHelp'))}</p><button type="button" class="btn btn-ghost" id="hl-clash-go">${U.esc(t('health.clashGo'))}</button><div id="hl-clash-out" role="status" aria-live="polite"></div></section>` +
      `<section class="hl-sec" id="hl-cmp"><h3>${U.esc(t('cmp.title'))}</h3><p class="hl-none">${U.esc(t('cmp.help'))}</p><div class="sr-row"><select id="cmp-a" aria-label="${U.esc(t('cmp.a'))}"></select><select id="cmp-b" aria-label="${U.esc(t('cmp.b'))}"></select></div><button type="button" class="btn btn-ghost" id="cmp-go">${U.esc(t('cmp.go'))}</button><div id="cmp-out" role="status" aria-live="polite"></div></section>` +
      `<section class="hl-sec" id="hl-digest"><h3>${U.esc(digestTitle())}</h3><p class="hl-none">${U.esc(t(digestDays === 7 ? 'digest.help' : 'digest.helpAny'))}</p><div class="sr-row"><select id="digest-days" aria-label="${U.esc(t('digest.span'))}">${DIGEST_SPANS.map((n) => `<option value="${n}"${n === digestDays ? ' selected' : ''}>${U.esc(i18n.fmtDays(n))}</option>`).join('')}</select></div><pre class="hl-digest" id="digest-md" tabindex="0" aria-label="${U.esc(digestTitle())}"></pre><div class="sr-row"><button type="button" class="btn btn-ghost" id="digest-copy">${U.esc(t('digest.copy'))}</button><button type="button" class="btn btn-ghost" id="digest-save">${U.esc(t('digest.save'))}</button><button type="button" class="btn btn-ghost" id="digest-png">${U.esc(t('digest.png'))}</button></div><div id="digest-out" role="status" aria-live="polite"></div></section>` +
      `<section class="hl-sec" id="hl-notes"><h3>${U.esc(t('notes.title'))}</h3><p class="hl-none">${U.esc(t('notes.help'))}</p><pre class="hl-digest" id="notes-md" tabindex="0" aria-label="${U.esc(t('notes.title'))}"></pre><div class="sr-row"><button type="button" class="btn btn-ghost" id="notes-copy">${U.esc(t('digest.copy'))}</button><button type="button" class="btn btn-ghost" id="notes-save">${U.esc(t('digest.save'))}</button></div><div id="notes-out" role="status" aria-live="polite"></div></section>` +
      standupHtml() +
      orgDigestHtml() +
      `<div class="hl-stats">${stat(t('health.merges7'), h.pace.merges7)}${stat(t('health.merges30'), h.pace.merges30)}${stat(t('health.releases30'), h.pace.releases30)}</div>`;
    $('#hl-tight-go')?.addEventListener('click', () => {
      source.healthAt = Date.now(); // ya no hay aviso que mostrar, y al quitarlo se pide lo que faltaba
      renderHealth();
      el.healthLive.textContent = t('spend.loading'); // el botón se fue: que se oiga que algo pasa
    });
    $('#hl-forks-toggle')?.addEventListener('change', (e) => {
      showForks = e.target.checked;
      setUrlParam('forks', showForks ? null : '0');
      renderHealth();
      if (showForks) syncHealthForks();
      $('#hl-forks-toggle').focus();
    });
    $('#digest-days').addEventListener('change', (e) => {
      digestDays = Number(e.target.value);
      U.store.set('digest-days', digestDays);
      renderHealth();
      $('#digest-days').focus();
    });
    // los PRs abiertos que ya están cargados, en un .csv (js/csv.js): sin consultas
    $('#hl-prs-csv')?.addEventListener('click', () => {
      const { text, count } = GB.csv.pulls(data, { state: GB.health.prState, checks: GB.health.prChecks });
      const file = GB.snapshot.fileName(active.demo ? 'demo' : nameOf(active), { ext: 'csv', kind: 'prs' });
      GB.snapshot.download(new Blob([text], { type: 'text/csv;charset=utf-8' }), file);
      // el total solo lo dan algunas fuentes: donde no, una página llena (50) puede haber dejado PRs afuera
      const n = U.fmtNum(count);
      const left = data.totalPulls > count ? ` ${t('health.prsCsvPart', { total: U.fmtNum(data.totalPulls), n })}` : GB.textview.pullsComplete(source.data) ? '' : ` ${t('health.prsCsvMaybe', { n })}`;
      $('#hl-prs-out').textContent = t('health.prsCsvDone', { n, file }) + left;
    });
    // los mismos PRs como lista de Markdown con casilla (ítem 336), para un acta o un chat: sin consultas
    $('#hl-prs-md')?.addEventListener('click', async () => {
      const { text, count } = GB.digest.pullsList(data, { state: GB.health.prState, label: (k) => t(`health.prState.${k}`) });
      const n = U.fmtNum(count);
      const left = data.totalPulls > count ? ` ${t('health.prsMdPart', { total: U.fmtNum(data.totalPulls), n })}` : GB.textview.pullsComplete(source.data) ? '' : ` ${t('health.prsMdMaybe', { n })}`;
      const out = $('#hl-prs-out');
      try {
        await navigator.clipboard.writeText(text);
        if (out.isConnected) out.textContent = t('health.prsMdDone', { n }) + left;
      } catch {
        // sin permiso del portapapeles: la lista queda a la vista y seleccionada, para copiarla a mano; fuera de la región viva,
        // para que un lector de pantalla diga solo el aviso y no lea la lista entera
        if (!out.isConnected) return;
        out.textContent = t('clone.copyFail');
        const pre = $('#hl-prs-manual') || document.createElement('pre');
        pre.id = 'hl-prs-manual';
        pre.className = 'hl-digest';
        pre.tabIndex = 0;
        pre.setAttribute('aria-label', t('health.prsMd'));
        pre.textContent = text;
        out.after(pre);
        const range = document.createRange();
        range.selectNodeContents(pre);
        const sel = getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      }
    });
    // quienes contribuyeron en toda la historia (ítem 359), con lo que ya trajo la sección: sin consultas
    $('#hl-people-csv')?.addEventListener('click', () => {
      const file = GB.snapshot.fileName(active.demo ? 'demo' : nameOf(active), { ext: 'csv', kind: 'contributors' });
      GB.snapshot.download(new Blob([GB.csv.people(data.history?.weeks).text], { type: 'text/csv;charset=utf-8' }), file);
      $('#hl-people-out').textContent = t('health.saved', { file });
    });
    // los issues abiertos (ítem 330), en un .csv: se piden al pulsar, hasta 5 páginas
    $('#hl-issues-csv')?.addEventListener('click', async () => {
      const asked = source;
      if (asked.issueListAsk) return;
      const name = active.demo ? 'demo' : nameOf(active);
      const say = (text) => source === asked && $('#hl-issues-out') && ($('#hl-issues-out').textContent = text); // el panel pudo rehacerse mientras tanto
      say(t('spend.loading'));
      asked.issueListAsk = true;
      try {
        const { list, more } = await asked.openIssueList();
        const { text, count } = GB.csv.issues(list);
        const file = GB.snapshot.fileName(name, { ext: 'csv', kind: 'issues' });
        if (count) GB.snapshot.download(new Blob([text], { type: 'text/csv;charset=utf-8' }), file);
        const n = U.fmtNum(count);
        say(count ? `${t('health.issuesCsvDone', { n, file })}${more ? ` ${t('health.issuesCsvMore', { n })}` : ''}` : t(more ? 'health.issuesCsvPrs' : 'health.none'));
      } catch (err) {
        console.warn('No se pudieron traer los issues:', err?.message || err);
        say(i18n.text(err?.msg || t('health.panelError'))); // sin cuota, sin red o sin permiso, con las palabras de esa fuente
      } finally {
        asked.issueListAsk = false;
      }
    });
    // traer el PR de un fork (ítem 312): el comando queda a la vista, también sin permiso del portapapeles
    el.healthBody.querySelectorAll('[data-forkpr]').forEach((b) =>
      b.addEventListener('click', async () => {
        const cmd = GB.clone.pullTo(source, Number(b.dataset.forkpr));
        let done = true;
        try {
          await navigator.clipboard.writeText(cmd);
        } catch {
          done = false;
        }
        const out = $('#hl-forkprs-out');
        if (!out) return;
        out.innerHTML = `${U.esc(t(done ? 'digest.copied' : 'clone.copyFail'))} <code dir="ltr">${U.esc(cmd)}</code>`;
        out.dataset.pr = b.dataset.forkpr;
        if (!done) getSelection().selectAllChildren(out.querySelector('code'));
      })
    );
    // los sub-issues de un issue (ítem 314): se piden al abrir su fila, una vez
    el.healthBody.querySelectorAll('[data-subs]').forEach((b) =>
      b.addEventListener('click', () => {
        const n = Number(b.dataset.subs);
        const asked = source;
        const open = (asked.openSubs ||= new Set());
        if (!open.delete(n)) open.add(n);
        const say = (text) => source === asked && el.health.open && (renderHealth(), (el.healthLive.textContent = text)); // el dibujo vacía la región viva
        const progress = (closed, total) => milestoneProgress({ closed, total, pct: GB.health.donePct(closed, total) });
        const loaded = () => {
          const got = asked.data[`subs:${n}`];
          say(got?.state === 'ok' ? progress(got.list.filter((i) => i.closed).length, got.list.length) : got?.state === 'error' ? t('health.panelError') : '');
        };
        const fail = (err) => (open.delete(n), say(t('health.panelError')), cutHealth(asked, err)); // sin cuota se cierra: abrirla otra vez la vuelve a pedir
        renderHealth();
        if (open.has(n) && asked.syncSubs) {
          if (!asked.data[`subs:${n}`]) say(t('spend.loading'));
          asked.syncSubs(n).then((ran) => ran && loaded(), fail);
        }
      }),
    );
    // los hitos con fecha que muestra la salud, en un .ics (js/ics.js): sin consultas
    $('#hl-milestones-ics')?.addEventListener('click', () => {
      const repo = nameOf(active);
      const { text, count } = GB.ics.milestones(h.milestones.rows, { repo, note: milestoneProgress });
      const file = GB.snapshot.fileName(active.demo ? 'demo' : repo, { ext: 'ics', kind: 'hitos' });
      GB.snapshot.download(new Blob([text], { type: 'text/calendar;charset=utf-8' }), file);
      $('#hl-milestones-out').textContent = t('health.milestonesIcsDone', { n: U.fmtNum(count), file });
    });
    $('#hl-forks-stars')?.addEventListener('change', (e) => {
      forksByStars = e.target.checked;
      renderHealth();
      $('#hl-forks-stars').focus();
    });
    $('#hl-cite-go')?.addEventListener('click', askCite);
    $('#hl-deps-go')?.addEventListener('click', askDeps);
    if ($('#cite-md')) wireDigest('cite', source.cite.bib);
    if ($('#cleanup-md')) wireDigest('cleanup', h.mergedBranches.command);
    const clashBtn = $('#hl-clash-go');
    if (!source.files) clashBtn.hidden = true;
    if (kept) {
      $('#cmp-out').replaceWith(kept.cmp);
      $('#hl-clash-out').replaceWith(kept.clash);
      clashBtn.disabled = kept.clashing;
      if (kept.pull && $(`[data-forkpr="${Number(kept.pull.dataset.pr)}"]`)) $('#hl-forkprs-out')?.replaceWith(kept.pull);
    }
    clashBtn.addEventListener('click', () => findClashes(data, clashBtn));
    setupCompare(data, kept);
    setupDigest(data, acts);
    setupNotes(data, acts);
    setupStandup(data, acts);
    setupOrgDigest();
    el.healthBody.querySelectorAll('.hl-list').forEach((ul) =>
      ul.querySelectorAll('[data-go]').forEach((b) =>
        b.addEventListener('click', () => {
          const id = ul.dataset.list;
          const r = (id.startsWith('prs-') ? h.prStates[id.slice(4)] : h[id]).rows[Number(b.dataset.go)];
          closeHealth();
          if (id === 'signed') shownGraph().focusSha?.(r.sha); // un commit sin firma verificada: a ese commit
          else shownGraph().focusBranch(r.name || r.head);
        }),
      ),
    );
    /* Lo que aparece con el panel ya abierto y pide hacer algo se anuncia: el cuerpo se rehace entero, así que la región viva
       está fuera de él y ya existía (WCAG 4.1.3). Lo que ya estaba al abrir no: esa línea se lee en su lugar, y otro
       cambio del panel (los forks, una casilla) no tiene por qué volver a decirla. */
    const waiting = [h.year?.pending && 'health.yearPending', h.history?.pending && 'health.historyPending', h.code?.pending && 'health.codePending'].filter(Boolean);
    const news = waiting.filter((k) => !statsWaiting.includes(k));
    if (!waiting.length || !el.health.open) el.healthLive.textContent = '';
    else if (news.length) el.healthLive.textContent = waiting.map((k) => t(k)).join(' '); // todos: llegan en dibujos seguidos y uno taparía al otro
    else if (statsWaiting.some((k) => !waiting.includes(k))) el.healthLive.textContent = ''; // ya no es cierto
    statsWaiting = waiting;
    for (const [n, md] of said) if (mdOf(n) === md) document.getElementById(n.id)?.replaceWith(n); // con los resúmenes ya escritos
    if (inKept) inKept.focus({ preventScroll: true });
    else if (had) (el.healthBody.querySelector(had) || $('#health-close')).focus({ preventScroll: !!kept }); // la fila que ya no está: el foco queda en el panel
    for (const [n, top] of scrolled) (n.isConnected ? n : document.getElementById(n.id) || n).scrollTop = top;
  }

  /** Comparar dos ramas: commits por delante y punto de separación con lo ya cargado; los archivos
      cambiados (dos consultas) solo al pedirlo. Cada línea lleva a su rama o commit en el grafo. */
  function setupCompare(data, kept) {
    const names = [...data.branches.keys()];
    const selA = $('#cmp-a');
    const selB = $('#cmp-b');
    const go = $('#cmp-go');
    const out = $('#cmp-out');
    for (const sel of [selA, selB]) for (const n of names) sel.append(new Option(n, n));
    const def = data.repo.defaultBranch;
    selA.value = names.includes(def) ? def : names[0] || '';
    selB.value = names.find((n) => n !== selA.value) || '';
    if (names.includes(kept?.a)) selA.value = kept.a;
    if (names.includes(kept?.b) && kept.b !== selA.value) selB.value = kept.b;
    else if (selB.value === selA.value) selB.value = names.find((n) => n !== selA.value) || '';
    go.disabled = !!kept?.comparing;
    const row = (main, aside, onGo, keepOpen) => {
      const li = document.createElement('li');
      const b = document.createElement(onGo ? 'button' : 'span');
      b.className = 'hl-row';
      if (onGo) {
        b.type = 'button';
        b.title = t('feed.locate');
        b.addEventListener('click', () => {
          if (!keepOpen) closeHealth();
          onGo();
        });
      }
      const m = document.createElement('span');
      m.className = 'hl-main';
      m.textContent = main;
      const x = document.createElement('span');
      x.className = 'hl-aside';
      x.textContent = aside;
      b.append(m, x);
      li.append(b);
      return li;
    };
    const note = (text) => {
      const p = document.createElement('p');
      p.className = 'hl-none';
      p.textContent = text;
      return p;
    };
    const clearMarks = () => {
      for (const g of [graph2d, graph3d]) g?.setCompareMarks?.(null);
    };
    go.addEventListener('click', async () => {
      const a = selA.value;
      const b = selB.value;
      out.replaceChildren();
      if (!a || !b || a === b) return void out.append(note(t('cmp.same')));
      const r = GB.health.compare(data, a, b);
      if (!r) return void out.append(note(t('cmp.same')));
      const marks = new Map();
      for (const sha of r.a.shas) marks.set(sha, 'a');
      for (const sha of r.b.shas) marks.set(sha, 'b');
      if (r.base) marks.set(r.base.sha, 'base');
      for (const g of [graph2d, graph3d]) g?.setCompareMarks?.(marks);
      const ul = document.createElement('ul');
      ul.className = 'hl-list';
      ul.append(
        row(t('cmp.ahead', { name: a, n: U.fmtNum(r.a.ahead) }), '', () => shownGraph().focusBranch(a)),
        row(t('cmp.ahead', { name: b, n: U.fmtNum(r.b.ahead) }), '', () => shownGraph().focusBranch(b)),
      );
      const clear = row(t('cmp.clear'), '', () => clearMarks(), true);
      clear.classList.add('hl-ctl'); // un botón más: en el papel no sale
      ul.append(clear);
      if (r.base) ul.append(row(t('cmp.base', { sha: r.base.sha.slice(0, 7), age: r.base.date ? GB.i18n.fmtSpan(Date.now() - r.base.date) : '' }), r.base.message, () => shownGraph().focusSha?.(r.base.sha)));
      out.append(ul);
      if (!r.base) out.append(note(t('cmp.nobase')));
      if (r.partial) out.append(note(t('cmp.partial')));
      if (!source.files) return;
      go.disabled = true;
      out.append(note(t('cmp.busy')));
      const busy = out.lastChild;
      try {
        const changed = async (name) => {
          const br = data.branches.get(name);
          if (name === def) return [];
          const res = await source.files({ name, sha: br.sha, isDefault: false });
          return res?.kind === 'diff' ? res.files.map((f) => f.path) : [];
        };
        const f = GB.health.splitFiles(await changed(a), await changed(b));
        busy.remove();
        const files = document.createElement('ul');
        files.className = 'hl-list';
        const MAX = 8;
        const block = (label, paths) => {
          files.append(row(label, ''));
          for (const p of paths.slice(0, MAX)) files.append(row(p, ''));
          if (paths.length > MAX) files.append(row(t('cmp.more', { n: U.fmtNum(paths.length - MAX) }), ''));
        };
        block(t('cmp.only', { name: a, n: U.fmtNum(f.onlyA.length) }), f.onlyA);
        block(t('cmp.only', { name: b, n: U.fmtNum(f.onlyB.length) }), f.onlyB);
        block(t('cmp.both', { n: U.fmtNum(f.both.length) }), f.both);
        out.append(files);
      } catch (e) {
        busy.textContent = t('cmp.fail');
      }
      healthReady('#cmp-go', out);
    });
  }

  /** Vuelve a dejar pulsar un botón del panel de salud: el que hay ahora, que puede ser otro si el panel se rehízo mientras tanto. Si
      el lugar de su respuesta (`out`) ya no está en la página, el botón es de otra consulta y no se toca. */
  function healthReady(id, out) {
    const btn = $(id);
    if (btn && out.isConnected) btn.disabled = false;
  }

  /** Choques: una comparación por rama con PR abierto, solo cuando se pide (cuesta consultas). */
  async function findClashes(data, btn) {
    const out = $('#hl-clash-out');
    const names = GB.health.clashCandidates(data);
    if (names.length < 2) return void (out.innerHTML = `<p class="hl-none">${U.esc(t('health.none'))}</p>`);
    const asked = source; // si se cambia de repo a mitad, no se mezclan los archivos de los dos
    btn.disabled = true;
    out.textContent = t('health.clashBusy', { n: names.length });
    const entries = [];
    try {
      for (const name of names) {
        const b = data.branches.get(name);
        const r = await asked.files({ name, sha: b.sha, isDefault: false });
        if (r?.kind === 'diff') entries.push({ name, files: r.files.map((f) => f.path) });
      }
    } catch (e) {
      out.innerHTML = `<p class="hl-none">${U.esc(t('health.clashFail'))}</p>`;
      healthReady('#hl-clash-go', out);
      return;
    }
    const c = GB.health.clashes(entries);
    healthReady('#hl-clash-go', out);
    if (!out.isConnected) return; // se cambió de repo o se cerró y se abrió mientras tanto: ya no es lo que se ve
    setUrlParam('conflicts', '1'); // la vista con los choques se comparte con la URL
    if (!c.rows.length) return void (out.innerHTML = `<p class="hl-none">${U.esc(t('health.clashNone', { n: entries.length }))}</p>`);
    out.innerHTML = `<ul class="hl-list" data-list="clash">${c.rows
      .map((r, i) => `<li><button type="button" class="hl-row" data-go="${i}" title="${U.esc(t('feed.locate'))}"><span class="hl-main"><bdi dir="ltr">${U.esc(r.path)}</bdi></span><span class="hl-aside">${U.esc(r.branches.map((b) => `\u2068${b}\u2069`).join(', '))}</span></button></li>`)
      .join('')}</ul>`;
    out.querySelectorAll('[data-go]').forEach((b) =>
      b.addEventListener('click', () => {
        closeHealth();
        shownGraph().focusBranch(c.rows[Number(b.dataset.go)].branches[0]);
      }),
    );
  }

  /** Las pestañas abiertas de la organización seguida a la que pertenece el repo activo (GitHub), o null. */
  const isGitHub = (x) => !x.source.host || x.source.host === 'github';
  function orgTabs() {
    const owner = !active || active.demo || !isGitHub(active) ? '' : String(active.source.owner || '').toLowerCase();
    // también con una tarea suya seguida (org:curso/tarea-1-*): el resumen es de la organización
    const who = owner && Object.keys(followedOwners).map((k) => U.parseOwner('@' + k)).find((w) => w.owner.toLowerCase() === owner);
    if (!who) return null;
    const mine = realTabs().filter((x) => isGitHub(x) && String(x.source.owner || '').toLowerCase() === owner);
    return mine.length > 1 ? { owner: who.owner, tabs: mine } : null;
  }

  /** La sección del resumen de la organización (solo con 2 o más de sus repos abiertos). */
  function orgDigestHtml() {
    const o = orgTabs();
    if (!o) return '';
    const title = t('digest.org', { owner: o.owner });
    return `<section class="hl-sec" id="hl-digest-org"><h3>${U.esc(title)}</h3><p class="hl-none">${U.esc(t('digest.help'))}</p><pre class="hl-digest" id="digest-org-md" tabindex="0" aria-label="${U.esc(title)}"></pre><div class="sr-row"><button type="button" class="btn btn-ghost" id="digest-org-copy">${U.esc(t('digest.copy'))}</button><button type="button" class="btn btn-ghost" id="digest-org-save">${U.esc(t('digest.save'))}</button><button type="button" class="btn btn-ghost" id="digest-org-png">${U.esc(t('digest.png'))}</button></div><div id="digest-org-out" role="status" aria-live="polite"></div></section>`;
  }

  /** Copiar y guardar un resumen como Markdown o como imagen: `id` es el prefijo de sus elementos y
      `image()` arma el canvas de la imagen. */
  function wireDigest(id, text, name, image, kind = 'semana') { // `kind`: la parte del nombre del archivo que dice qué es
    const say = (text) => $(`#${id}-out`) && ($(`#${id}-out`).textContent = text); // el que hay ahora: al rehacerse la salud, el de antes vuelve a su lugar
    $(`#${id}-md`).textContent = text;
    $(`#${id}-copy`).addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(text);
        say(t('digest.copied'));
      } catch {
        const range = document.createRange();
        range.selectNodeContents($(`#${id}-md`));
        const sel = getSelection();
        sel.removeAllRanges();
        sel.addRange(range); // sin permiso del portapapeles: queda seleccionado para copiar a mano
        say(t('clone.copyFail'));
      }
    });
    const save = (blob, file) => {
      GB.snapshot.download(blob, file);
      say(t('health.saved', { file }));
    };
    $(`#${id}-save`)?.addEventListener('click', () => save(new Blob([text], { type: 'text/markdown' }), GB.snapshot.fileName(name, { ext: 'md', kind })));
    $(`#${id}-png`)?.addEventListener('click', () => {
      image().toBlob((b) => {
        if (b) save(b, GB.snapshot.fileName(name, { kind }));
      }, 'image/png');
    });
  }

  // colores fijos: la imagen es para compartir y se ve igual con cualquier tema de la página
  const DIGEST_COLORS = { bg: '#0e1514', fg: '#e6efed', dim: '#93a5a1', accent: '#4ade80' };
  // cuántos días cubre el resumen de un repo (ítem 294): se elige en el panel y se recuerda; el de una organización es siempre de la semana
  const DIGEST_SPANS = [7, 14, 30];
  let digestDays = DIGEST_SPANS.includes(U.store.get('digest-days', 7)) ? U.store.get('digest-days', 7) : 7;
  const digestTitle = () => t(digestDays === 7 ? 'digest.title' : 'digest.titleAny');
  const digestLabels = (days = 7) => {
    const label = (k) => t('digest.' + k);
    return { head: label(days === 7 ? 'head' : 'headAny'), short: label('short'), commits: label('commits'), perday: label('perday'), newcomers: label('newcomers'), newbranches: label('newbranches'), newstars: label('newstars'), newforks: label('newforks'), merged: label('merged'), mergers: label('mergers'), opened: label('opened'), openers: label('openers'), closed: label('closed'), closers: label('closers'), dropped: label('dropped'), releases: label('releases'), tags: label('tags'), people: label('people'), branch: label('branch') };
  };

  /** El resumen de la semana, o de los días elegidos (js/digest.js): se arma con lo ya cargado, se copia o se baja como .md. */
  function setupDigest(data, acts) {
    const d = GB.digest.compute(data, acts, Date.now(), digestDays, GB.i18n.text);
    const repoName = active?.demo ? 'demo' : active?.key || data.repo.name || '';
    const rtl = getComputedStyle(document.documentElement).direction === 'rtl';
    wireDigest('digest', GB.digest.toMarkdown(d, repoName, digestLabels(digestDays), GB.i18n.fmtDate, t('health.none')), repoName, () =>
      GB.digest.toCanvas(document, d, repoName, digestLabels(digestDays), GB.i18n.fmtDate, t('health.none'), DIGEST_COLORS, rtl), digestDays === 7 ? 'semana' : `${digestDays}-dias`);
  }

  /** El borrador de notas de la versión (js/digest.js): los PRs fusionados en la rama por defecto desde su último
      tag y quienes contribuyeron, con lo ya cargado; se copia o se baja como .md, sin publicar nada. Sin la rama por
      defecto cargada, la sección no sale. */
  function setupNotes(data, acts) {
    const n = GB.digest.releaseNotes(data, acts, GB.i18n.text);
    if (!n) {
      $('#hl-notes').hidden = true;
      return;
    }
    const repoName = active?.demo ? 'demo' : active?.key || data.repo.name || '';
    const label = (k) => t('notes.' + k);
    const labels = { head: label('head'), since: label('since'), noTag: label('noTag'), tagsOut: label('tagsOut'), prs: label('prs'), people: label('people'), breaking: label('breaking'), added: label('added'), changed: label('changed'), fixed: label('fixed'), other: label('other') }; // las secciones: ítem 257
    wireDigest('notes', GB.digest.toMarkdownNotes(n, repoName, labels, GB.i18n.fmtDate, t('health.none')), repoName, null, 'notas');
  }

  /** Qué hizo cada quien desde el último día hábil (ítem 309): del repo activo o, con varios abiertos, de todos. */
  let standupAll = U.store.get('standup-all', false) === true;
  const canStandupAll = () => !!active && !active.demo && realTabs().length > 1;
  function standupHtml() {
    const title = t('standup.title');
    const opt = (v, text, on) => `<option value="${v}"${on ? ' selected' : ''}>${U.esc(text)}</option>`;
    const pick = canStandupAll() ? `<div class="sr-row"><select id="standup-repos" aria-label="${U.esc(t('standup.repos'))}">${opt('one', nameOf(active), !standupAll)}${opt('all', t('all.prs.allRepos'), standupAll)}</select></div>` : '';
    return `<section class="hl-sec" id="hl-standup"><h3>${U.esc(title)}</h3><p class="hl-none">${U.esc(t('standup.help'))}</p>${pick}<pre class="hl-digest" id="standup-md" tabindex="0" aria-label="${U.esc(title)}"></pre><div class="sr-row"><button type="button" class="btn btn-ghost" id="standup-copy">${U.esc(t('digest.copy'))}</button><button type="button" class="btn btn-ghost" id="standup-save">${U.esc(t('digest.save'))}</button></div><div id="standup-out" role="status" aria-live="polite"></div></section>`;
  }
  function setupStandup(data, acts) {
    const all = standupAll && canStandupAll();
    const entries = all
      ? realTabs().filter((x) => x.source.data.loaded).map((x, _, list) => ({ repo: list.some((y) => y !== x && nameOf(y) === nameOf(x)) ? savedName(x) : nameOf(x), data: x.source.view ? x.source.view() : x.source.data, acts: feed.items.filter((a) => a.repo === x.key) }))
      : [{ repo: active?.demo ? 'demo' : active ? nameOf(active) : data.repo.name || '', data, acts }];
    const name = all ? t('all.prs.allRepos') : entries[0].repo;
    const labels = { title: t('standup.title'), short: t('digest.short'), opened: t('digest.opened'), merged: t('digest.merged'), reviewed: t('standup.reviewed') };
    wireDigest('standup', GB.digest.toMarkdownStandup(GB.digest.standup(entries, Date.now(), GB.i18n.text), name, labels, GB.i18n.fmtDate, t('health.none')), all ? 'repos' : name, null, 'dia-habil');
    $('#standup-repos')?.addEventListener('change', (e) => {
      standupAll = e.target.value === 'all';
      U.store.set('standup-all', standupAll);
      renderHealth();
      $('#standup-repos').focus();
    });
  }

  /** El de toda la organización: los repos abiertos de la misma organización seguida, sin consultas nuevas. */
  function setupOrgDigest() {
    const o = orgTabs();
    if (!o) return;
    const entries = o.tabs.map((x) => ({ repo: `${x.source.owner}/${x.source.name}`, data: x.source.view ? x.source.view() : x.source.data, acts: feed.items.filter((a) => a.repo === x.key) }));
    const d = GB.digest.computeOrg(entries, Date.now(), 7, GB.i18n.text);
    wireDigest('digest-org', GB.digest.toMarkdownOrg(d, o.owner, digestLabels(), GB.i18n.fmtDate, t('health.none')), o.owner, () =>
      GB.digest.toCanvasOrg(document, d, o.owner, digestLabels(), GB.i18n.fmtDate, t('health.none'), DIGEST_COLORS, getComputedStyle(document.documentElement).direction === 'rtl'));
  }

  // en el papel, de qué repo es y de cuándo: la página impresa no tiene la barra de arriba
  const healthStamp = () => ($('#health-print').textContent = active ? `${active.demo ? el.repoBadge.textContent : nameOf(active)} · ${GB.i18n.fmtDayLong(Date.now())}, ${GB.i18n.fmtTime(Date.now())}` : ''); // con el año: el PDF se guarda
  window.addEventListener('beforeprint', healthStamp);
  $('#health-print-go').addEventListener('click', () => {
    healthStamp();
    window.print();
  });
  function closeHealth() {
    if (typeof el.health.close === 'function') el.health.close();
    else el.health.removeAttribute('open');
  }
  let forksByStars = false; // el panel de salud ordena los forks por estrellas en vez de por push
  let showForks = true; // ?forks=0: el panel de salud no muestra los forks ni los pide (cuota)
  function syncHealthForks() {
    const asked = source;
    const again = () => source === asked && el.health.open && renderHealth(); // también si la red o la cuota la cortaron: la sección lo dice
    if (showForks && asked.syncForks) asked.syncForks().then((ran) => ran && again(), again);
  }
  let initialHealth = false; // ?health=1: el panel de salud se abre solo en cuanto el repo a la vista tiene grafo
  /** Si la cuota se acaba a medias, vuelve el aviso con las que quedan (cero) en vez de un panel incompleto que no lo dice. */
  function cutHealth(asked, err) {
    if (err?.kind !== 'rate' || asked.token || !asked.healthAt) return;
    asked.healthAt = 0;
    if (source !== asked || !el.health.open) return;
    renderHealth();
    const left = asked.healthTight?.() ?? null;
    if (left !== null) el.healthLive.textContent = t('health.tight', { n: U.fmtNum(left) });
  }
  /** Lo demás que la salud le pide a la fuente, al abrirla. Sin token y con poca cuota espera a que alguien lo pida (`#hl-tight-go`). */
  function askHealthRest(asked) {
    asked.healthAt = Date.now();
    const cut = (err) => cutHealth(asked, err);
    if (asked.data.forksFailed) syncHealthForks(); // la cuota los cortó al abrir el panel
    if (asked.syncHistory) asked.syncHistory().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // quién hizo commits en toda la historia: solo con el panel abierto y en GitHub
    if (asked.syncStashes) asked.syncStashes().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // solo en una carpeta local
    if (asked.syncWorktrees) asked.syncWorktrees().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // solo en una carpeta local
    if (asked.syncUnpushed) asked.syncUnpushed().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // solo en una carpeta local
    if (asked.syncCommitYear) asked.syncCommitYear().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // calendario de commits del último año: solo con el panel abierto y de GitHub
    if (asked.syncCodeFrequency) asked.syncCodeFrequency().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // líneas añadidas y borradas: solo con el panel abierto
    const deployStatuses = () => asked.syncDeployStatuses && asked.data.deploys?.size && asked.syncDeployStatuses().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut);
    // los despliegues fallaron al cargar el repo: se piden otra vez al abrir el panel, de a una vez, y con ellos cómo terminaron
    if (asked.data.deploysFailed) {
      asked.marksAsk ||= asked.syncMarks().then(
        () => {
          if (asked.data.deploysFailed) return;
          if (source === asked && el.health.open) renderHealth();
          deployStatuses();
        },
        () => {}
      ).finally(() => (asked.marksAsk = null));
    } else deployStatuses();
    if (asked.syncDependabot) asked.syncDependabot().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // alertas de Dependabot: solo con el panel abierto, de GitHub y con token
    if (asked.syncCodeScanning) asked.syncCodeScanning().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // alertas del análisis del código: igual
    if (asked.syncSecrets) asked.syncSecrets().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // alertas de secretos expuestos: igual
    if (asked.syncAdvisories) asked.syncAdvisories().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // avisos de seguridad publicados: solo con el panel abierto y de GitHub
    if (asked.syncCiTimes) asked.syncCiTimes().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // cuánto tarda el CI: solo con el panel abierto y de GitHub
    if (asked.syncLanguages) asked.syncLanguages().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // lenguajes: solo con el panel abierto y de GitHub
    if (asked.syncTraffic) asked.syncTraffic().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // visitas y clones: solo con el panel abierto, de GitHub y con token
    if (asked.syncDownloads) asked.syncDownloads().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // descargas de los releases: solo con el panel abierto y de GitHub
    if (asked.syncParents) asked.syncParents().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // issues con sub-issues: solo con el panel abierto y de GitHub
    for (const n of asked.openSubs || []) asked.syncSubs?.(n).then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // las filas que quedaron abiertas, al día con su cifra
    if (asked.syncWaiting) asked.syncWaiting().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // corridas que esperan permiso para desplegar: solo con el panel abierto y de GitHub
    if (asked.syncCache) asked.syncCache().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // la caché de Actions: solo con el panel abierto y de GitHub
    if (asked.syncPages) asked.syncPages().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // el sitio de GitHub Pages: solo con el panel abierto y de GitHub
    if (asked.syncReplies) asked.syncReplies().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // primera respuesta a un issue: solo con el panel abierto, de GitHub y con token
    if (asked.syncOrigin) asked.syncOrigin().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // un fork frente a su original: solo con el panel abierto y de GitHub
    if (asked.syncWanted) asked.syncWanted().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // los issues con más 👍: solo con el panel abierto, de GitHub o GitLab
    if (asked.syncStarters) asked.syncStarters().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // issues para empezar: solo con el panel abierto y de un repo público de GitHub
    if (asked.syncCommunity) asked.syncCommunity().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // perfil de comunidad: solo con el panel abierto y de un repo público de GitHub
    if (asked.syncMilestones) asked.syncMilestones().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // hitos abiertos: solo con el panel abierto y de GitHub
    if (asked.syncDiscussions) asked.syncDiscussions().then((ran) => ran && source === asked && el.health.open && renderHealth(), cut); // discusiones sin respuesta: solo con el panel abierto, de GitHub y con token
    if (asked.syncFirstCommits) {
      const merged = feed.items.filter((a) => a.repo === active?.key && a.kind === 'pr-merge' && a.number && a.openedAt).sort((a, b) => b.time - a.time).slice(0, 20);
      asked.syncFirstCommits(merged.map((a) => a.number)).then((ran) => ran && source === asked && el.health.open && renderHealth(), cut);
    }
    if (asked.syncPrReviews) {
      // tiempo de ciclo (ítem 223): las revisiones de los fusionados abiertos antes de la actividad cargada, que el feed no trajo
      const early = GB.health.earlyMerges(feed.items.filter((a) => a.repo === active?.key), Date.now());
      if (early.length) asked.syncPrReviews(early).then((ran) => ran && source === asked && el.health.open && renderHealth(), cut);
    }
  }
  function openHealth() {
    initialHealth = false;
    if (el.health.open) return;
    renderHealth();
    const asked = source;
    syncHealthForks();
    if (asked.syncScorecard) asked.syncScorecard().then((ran) => ran && source === asked && el.health.open && renderHealth(), () => {}); // OpenSSF Scorecard: solo con el panel abierto y de un repo público de github.com o gitlab.com
    if (asked.healthLow?.() == null) askHealthRest(asked); // con poca cuota y todo ya pedido en esta hora, tampoco se repite
    if (typeof el.health.showModal === 'function') el.health.showModal();
    else el.health.setAttribute('open', '');
  }
  el.healthBtn.addEventListener('click', openHealth);
  $('#health-close').addEventListener('click', closeHealth);
  el.health.addEventListener('close', () => {
    setUrlParam('conflicts', null);
    setUrlParam('health', null);
  });

  let initialConflicts = false; // ?conflicts=1: la salud se abre sola y busca los choques en cuanto hay dos ramas con PR
  let conflictsOpened = false;
  function startUrlConflicts() {
    if (!source.files || source.data.repo.practice || source.data.repo.rehearsal) return void (initialConflicts = false);
    if (conflictsOpened && !el.health.open) return void (initialConflicts = false); // quien lo cerró no lo quiere de vuelta
    if (!el.health.open) {
      conflictsOpened = true;
      el.healthBtn.click();
      setUrlParam('conflicts', '1'); // cerrar el panel la quita; abrirlo así la conserva
    }
    const data = source.view ? source.view() : source.data;
    if (GB.health.clashCandidates(data).length < 2) return; // los PRs pueden llegar después que las ramas
    initialConflicts = false;
    renderHealth(); // con los PRs ya cargados
    const btn = $('#hl-clash-go');
    if (btn && !btn.hidden && !btn.disabled) findClashes(data, btn);
  }

  /* ---------- agentes e interacciones: quién trabaja con quién, entre personas y agentes (ver agents.js) ---------- */
  const AGENTS_EVERY = 1500; // con el panel abierto, se rehace a lo más cada 1,5 s
  const AGENTS_ROWS = 12; // filas de cada lista
  const AG_KIND = { continued: 'agents.kind.continued', merged: 'agents.kind.merged', reviewed: 'agents.kind.reviewed', commented: 'agents.kind.commented' };
  const AG_EVENT = { continued: 'agents.ev.continued', merged: 'agents.ev.merged', reviewed: 'agents.ev.reviewed', commented: 'agents.ev.commented' };
  let initialAgents = false; // ?agents=1: el panel se abre solo en cuanto el repo a la vista tiene grafo
  let agentsOnly = U.store.get('agentsOnly', false) === true; // solo los vínculos entre dos agentes
  // todos los repos seguidos juntos en el tablero (se entra así desde la vista conjunta), no solo el que está a la vista
  let agentsAll = U.store.get('agentsAll', false) === true;
  try {
    // ?agents=all los junta y ?agents=1 no (sin guardarlo). Se lee aquí, antes de que la vista recordada reescriba la URL
    const q = new URLSearchParams(location.search);
    if (!EMBED && GB.agents.openParam(q)) agentsAll = GB.agents.allParam(q);
  } catch {
    /* sin query string */
  }
  const agentsCombined = () => agentsAll && tabs.length > 1;
  let agentsRepoOf = null; // con todos juntos: sha -> repo de cada commit (ir a un commit lleva a su pestaña)
  let agentsTimer = 0;
  let agentsHtml = ''; // el último HTML: si no cambió, no se toca (ni el foco ni el desplazamiento)
  let agentsSel = null; // el participante elegido en la red: las listas y la línea de tiempo se centran en él
  let agentsSeen = null; // lo que ya se mostró ({ ev: Set, edges: Map }): lo que llega después se anima
  let agentsLit = null; // a quién se ilumina en la red (puntero o foco): sobrevive a que el tablero se rehaga
  /** El id de una interacción, el mismo en cada vuelta: para saber cuál es nueva. */
  const agentEventId = (e) => [e.kind, e.from, e.to, e.time, e.sha || '', e.number ?? '', e.repo ?? ''].join('|');
  const agentSession = (a) => (a?.session ? t('agents.session', { id: GB.agents.shortSession(a.session) }) : '');
  /** Cómo se nombra a un participante: una persona, por su nombre; un agente, por su producto y su sesión, si la tiene.
      Va aislado (FSI…PDI): dos nombres latinos en una frase en árabe no dan vuelta la flecha ni el orden. */
  const actorName = (x) => '\u2068' + (!x ? t('author.unknown') : x.agent ? [x.agent.name, agentSession(x.agent)].filter(Boolean).join(' · ') : x.name || x.login || t('author.unknown')) + '\u2069';
  const kindsText = (k) => Object.keys(AG_KIND).filter((x) => k[x]).map((x) => `${t(AG_KIND[x])}: ${U.fmtNum(k[x])}`).join(' · ');

  /** Qué es cada trazo (continuó, fusionó, revisó, comentó): en la leyenda del grafo y en la del panel. */
  const kindsLegend = () =>
    `<span class="agk-k"><span class="agk-line" aria-hidden="true"></span>${U.esc(t('agents.kind.continued'))}</span>` +
    `<span class="agk-k"><span class="agk-line agk-dash" aria-hidden="true"></span>${U.esc(t('agents.kind.merged'))}</span>` +
    `<span class="agk-k"><span class="agk-glyph" aria-hidden="true">✓</span>${U.esc(t('agents.kind.reviewed'))}</span>` +
    `<span class="agk-k"><span class="agk-glyph" aria-hidden="true">…</span>${U.esc(t('agents.kind.commented'))}</span>`;

  /* ---------- el enjambre: la vista de agentes como una consola en vivo (ver swarm.js y cortex.js) ---------- */
  const SWARM_TABS = 6; // pestañas del hilo
  const SWARM_LINES = 12; // líneas del hilo
  const SWARM_LOG = 14; // líneas del log
  const SWARM_PULSES = 16; // interacciones que viajan por la corteza
  const SWARM_TASKS = 9; // filas del ingreso de tareas
  const SWARM_BARS = 6; // agentes en las barras
  const CI_STATES = new Set(['success', 'failure', 'pending']);
  const SW_ROLE = { writes: 'swarm.role.writes', integrates: 'swarm.role.integrates', reviews: 'swarm.role.reviews', comments: 'swarm.role.comments' };
  let cortex = null; // la corteza 3D: una sola, sobrevive a que el tablero se rehaga (ver pushCortex)
  let swarmView = null; // lo último que se armó para ella: { model, text }, o null si no hay a quién mostrar
  const r2 = (x) => Math.round(x * 100) / 100;
  const { fmtPct, fmtClock } = i18n;

  /** Las partes del enjambre en el tablero: los indicadores, la corteza (con la ficha de quien está elegido), el ingreso
      de tareas, el hilo de un agente, el ritmo, las barras por agente y el log. Deja en `swarmView` lo que recibe la
      corteza. `ctx`: lo que agentsMarkup ya tiene a mano. */
  function swarmParts({ data, r, byKey, net, slot, sw, row, none, prRef }) {
    const S = GB.swarm;
    const now = Date.now();
    const k = S.kpis(r, data, { now });
    const roleMap = S.roles(r, data);
    const keys = net.nodes.map((n) => n.key);
    const hubKey = S.hub(roleMap, keys);
    const pos = S.place(keys, roleMap, hubKey);
    const roleOf = (key) => t(SW_ROLE[roleMap.get(key)?.role] || SW_ROLE.writes);
    const topAgent = r.actors.find((a) => a.agent)?.key || null;
    const pick = agentsSel && byKey.has(agentsSel) ? agentsSel : null;
    const name = (key) => actorName(byKey.get(key));
    const plainName = (key) => name(key).replace(/[⁨⁩]/g, '');
    /** Corto, para las pestañas, las barras y el log: el producto y los últimos 6 de su sesión; una persona, su nombre. */
    const short = (key) => {
      const a = byKey.get(key);
      return a?.agent ? [a.agent.name, a.agent.session ? GB.agents.shortSession(a.agent.session) : ''].filter(Boolean).join(' · ') : plainName(key);
    };
    const span = t('swarm.window', { span: i18n.fmtSpan(k.win.span) });
    const evText = (x) => U.esc(t(AG_EVENT[x.kind], { from: name(x.from), to: name(x.to) })) + (x.number != null ? ` · ${U.esc(prRef(x))}` : '');

    // los indicadores: lo que es, el número en grande, una línea más y, si tiene, su curva en la ventana (decorativa)
    const tile = (id, label, value, sub, series = null, cls = '') =>
      `<div class="sw-kpi${cls}" id="${id}"><span class="sw-kpi-label">${U.esc(label)}</span><b class="sw-kpi-n">${U.esc(value)}</b>${sub ? `<span class="sw-kpi-sub">${U.esc(sub)}</span>` : ''}${series ? S.spark(series) : ''}</div>`;
    // con su título, que es lo que queda a la vista si se pliegan (ver foldAgents)
    const kpis =
      `<section class="ab-kpis" id="sw-kpis-sec"><h3>${U.esc(t('swarm.kpis'))}</h3><div class="sw-kpis" id="sw-kpis">` +
      tile('sw-k-active', t('swarm.kpiActive'), `${U.fmtNum(k.active.n)}/${U.fmtNum(k.active.total)}`, t('agents.people', { n: U.fmtNum(r.actors.length - k.active.total) })) +
      tile('sw-k-commits', t('swarm.kpiCommits'), U.fmtNum(k.commits.n), k.commits.share == null ? span : `${t('swarm.kpiShare', { pct: fmtPct(k.commits.share) })} · ${span}`, k.commits.series) +
      tile('sw-k-links', t('agents.statLinks'), U.fmtNum(k.links.n), span, k.links.series) +
      tile('sw-k-ci', t('swarm.kpiCi'), k.ci ? fmtPct(k.ci.ok / k.ci.known) : '—', k.ci ? `${U.fmtNum(k.ci.ok)}/${U.fmtNum(k.ci.known)}` : '', null, k.ci && k.ci.ok < k.ci.known ? ' is-warn' : '') +
      tile('sw-k-queue', t('swarm.kpiQueue'), U.fmtNum(k.queue), '') +
      tile('sw-k-waiting', t('swarm.kpiWaiting'), U.fmtNum(k.waiting), '', null, k.waiting ? ' is-ask' : '') +
      tile('sw-k-last', t('swarm.kpiLast'), k.last ? U.timeAgo(k.last.time, now) : '—', k.last ? short(k.last.key) : '') +
      `</div></section>`;

    // la corteza: cada participante de la red en el lóbulo de su rol; los vínculos y las últimas interacciones, por dentro
    const maxW = Math.max(1, ...keys.map((x) => net.weight.get(x) || 0));
    const maxT = Math.max(1, ...net.links.map((l) => l.total));
    const linked = new Set(net.links.map((l) => l.from + '>' + l.to));
    const pulses = r.events.filter((e) => linked.has(e.from + '>' + e.to)).slice(0, SWARM_PULSES);
    const focusKey = pick && pos.has(pick) ? pick : hubKey || keys[0] || null;
    swarmView = keys.length
      ? {
          model: {
            nodes: net.nodes.map((n) => ({
              key: n.key,
              label: n.agent ? n.agent.name : n.name || n.login || t('author.unknown'),
              sub: [n.agent?.session ? GB.agents.shortSession(n.agent.session) : '', roleOf(n.key)].filter(Boolean).join(' · '),
              title: `${plainName(n.key)} · ${roleOf(n.key)}`,
              slot: slot.get(n.key) ?? 0,
              agent: !!n.agent,
              w: r2((net.weight.get(n.key) || 0) / maxW),
              pos: pos.get(n.key),
            })),
            links: net.links.map((l) => ({ from: l.from, to: l.to, slot: slot.get(l.from) ?? 0, w: r2(l.total / maxT) })),
            pulses: pulses.map((e) => ({ id: agentEventId(e), from: e.from, to: e.to, slot: slot.get(e.from) ?? 0 })),
            sel: pick,
            focus: focusKey,
          },
          text: {
            aria: t('swarm.cortexAria', { nodes: net.nodes.length, links: net.links.length }),
            noGl: t('swarm.noGl'),
            planes: { axial: t('swarm.axial'), coronal: t('swarm.coronal'), sagittal: t('swarm.sagittal') },
          },
        }
      : null;
    // la ficha: quien está elegido (o el orquestador, o el agente más activo), su rol y en qué anda
    const inspKey = pick || hubKey || topAgent;
    const insp = byKey.get(inspKey);
    let inspHtml = '';
    if (insp) {
      const task = U.firstLine(data.commits.get(insp.sha)?.message || '');
      const rows = [[t('swarm.fRole'), roleOf(inspKey)], task ? [t('swarm.fTask'), task] : null, insp.agent?.model ? [t('swarm.fModel'), insp.agent.model] : null, insp.last ? [t('swarm.fLast'), U.timeAgo(insp.last, now)] : null].filter(Boolean);
      inspHtml =
        `<div class="sw-insp" id="sw-insp"><p class="sw-insp-name">${sw(inspKey)}<span>${U.esc(name(inspKey))}</span></p>` +
        `<dl>${rows.map(([a, b]) => `<div><dt>${U.esc(a)}</dt><dd>${U.esc(b)}</dd></div>`).join('')}</dl>` +
        `<p class="sw-insp-foot">${U.esc(t('agents.commits', { n: U.fmtNum(insp.commits) }))} · ${U.esc(t('agents.statLinks'))}: ${U.fmtNum(insp.links)}</p></div>`;
    }
    const cortexHtml = swarmView
      ? `<section class="hl-sec ab-card sw-cortex-card" id="sw-cortex-card"><h3>${U.esc(t('swarm.cortex'))} <span class="hl-n">${U.fmtNum(keys.length)}</span></h3>` +
        `<div class="sw-cortex-wrap"><div class="sw-slot" id="sw-cortex"></div>${inspHtml}</div><p class="hl-line ag-hint">${U.esc(t('swarm.cortexHint'))}</p></section>`
      : '';

    // el ingreso de tareas: los PRs abiertos y las ramas sin PR, y a quién le tocó cada uno
    const g = S.ingest(r, data, { max: SWARM_TASKS });
    const ciMark = (ci) => (CI_STATES.has(ci) ? `<span class="sw-ci sw-ci-${ci}" role="img" aria-label="${U.esc(t('ci.' + ci))}" title="${U.esc(t('ci.' + ci))}"></span>` : '');
    const taskRows = g.items.map((x) => {
      // con todos los repos juntos, cada tarea dice de qué repo es
      const repo = x.repo ? `<span class="sw-repo" dir="ltr">${U.esc(x.repo)}</span>` : '';
      const tag = x.kind === 'branch' ? `<span class="sw-tag" aria-hidden="true">⎇</span>${repo}` : `<span class="sw-tag" dir="ltr">${U.esc(x.repo ? `${x.repo}#${x.number}` : `#${x.number}`)}</span>`;
      const draft = x.kind === 'draft' ? `<span class="sw-chip">${U.esc(t('health.prState.draft'))}</span>` : '';
      const ask = x.waiting ? `<span class="sw-chip sw-chip-ask">${U.esc(t('swarm.waits'))}</span>` : '';
      const to = x.who && byKey.has(x.who) ? `<span class="sw-to">→ ${sw(x.who)}${U.esc(short(x.who))}</span>` : '';
      return row('', `${ciMark(x.ci)}${to}`, x.sha, '', `${tag}<span class="sw-task">${U.esc(x.title || x.branch)}</span>${draft}${ask}`);
    });
    const ingestHtml =
      `<section class="hl-sec ab-card" id="sw-ingest"><h3>${U.esc(t('swarm.ingest'))}${g.total ? ` <span class="hl-n">${U.esc(t('swarm.routed', { n: U.fmtNum(g.routed), m: U.fmtNum(g.total) }))}</span>` : ''}</h3>` +
      (taskRows.length ? `<ul class="hl-list">${taskRows.join('')}</ul>` : none) +
      `</section>`;

    // el hilo: lo que escribió un agente (sus commits) y lo que pasó con él (sus interacciones), como una conversación
    const threadKey = pick || topAgent || hubKey;
    const tabKeys = r.actors.filter((a) => a.agent).slice(0, SWARM_TABS).map((a) => a.key);
    if (threadKey && !tabKeys.includes(threadKey)) tabKeys.splice(0, tabKeys.length >= SWARM_TABS ? 1 : 0, threadKey);
    const tabs = tabKeys.map((key) => `<button type="button" class="sw-tab${key === threadKey ? ' on' : ''}" data-pick="${U.esc(key)}" aria-pressed="${key === pick}">${sw(key)}${U.esc(short(key))}</button>`).join('');
    const msgs = (threadKey ? S.lines(r, data, threadKey, { max: SWARM_LINES }) : []).map((x) => {
      const text = x.type === 'commit' ? U.esc(x.text) : evText(x);
      const body = `<span class="sw-msg-head">${sw(x.key)}<b>${U.esc(short(x.key))}</b><time>${U.esc(U.fmtDateTime(x.time))}</time></span><span class="sw-msg-text">${text}</span>`;
      const cls = `sw-msg${x.key === threadKey ? ' mine' : ''}${x.type === 'event' ? ' is-ev' : ''}`;
      return x.sha && data.commits.has(x.sha) ? `<li class="${cls}"><button type="button" class="sw-msg-btn" data-sha="${U.esc(x.sha)}" title="${U.esc(t('feed.locate'))}">${body}</button></li>` : `<li class="${cls}"><div class="sw-msg-btn">${body}</div></li>`;
    });
    const threadHtml =
      `<section class="hl-sec ab-card sw-thread" id="sw-thread"><h3>${U.esc(t('swarm.thread'))}</h3>` +
      (tabs ? `<div class="sw-tabs" role="group" aria-label="${U.esc(t('swarm.thread'))}">${tabs}</div>` : '') +
      (msgs.length ? `<ol class="sw-msgs">${msgs.join('')}</ol>` : none) +
      `</section>`;

    // el ritmo: commits de agentes y de personas por tramo de la ventana
    const edge = (ms) => (k.win.span <= 7 * 864e5 ? U.fmtDateTime(ms) : U.fmtDate(ms));
    const rateHtml =
      `<section class="hl-sec ab-card" id="sw-rate"><h3>${U.esc(t('swarm.throughput'))} <span class="hl-n">${U.esc(span)}</span></h3>` +
      S.rate(k, { aria: t('swarm.rateAria', { a: U.fmtNum(k.commits.n), p: U.fmtNum(k.people.n), span: i18n.fmtSpan(k.win.span) }), start: edge(k.win.t0), end: edge(k.win.t1) }) +
      `<p class="sw-legend"><span class="sw-key sw-key-a" aria-hidden="true"></span>${U.esc(t('agents.statAgents'))}<span class="sw-key sw-key-p" aria-hidden="true"></span>${U.esc(t('agents.statPeople'))}</p></section>`;

    // por agente: sus commits, en barras de su color
    const per = S.perAgent(r, { max: SWARM_BARS });
    const maxC = Math.max(1, ...per.map((x) => x.commits));
    const bars = per.map(
      (x) =>
        `<li class="sw-bar-row"><span class="sw-bar-name">${sw(x.key)}<span>${U.esc(short(x.key))}</span></span><span class="sw-bar" aria-hidden="true"><span class="sw-bar-fill ag-s${slot.get(x.key) ?? 0}" style="width:${Math.max(2, Math.round((x.commits / maxC) * 100))}%"></span></span><b class="sw-bar-n">${U.fmtNum(x.commits)}</b></li>`,
    );
    const perHtml =
      `<section class="hl-sec ab-card" id="sw-per"><h3>${U.esc(t('swarm.perAgent'))} <span class="hl-n">${U.esc(t('agents.commits', { n: U.fmtNum(per.reduce((n, x) => n + x.commits, 0)) }))}</span></h3>` +
      (bars.length ? `<ul class="sw-bars">${bars.join('')}</ul>` : none) +
      `</section>`;

    // el log: todo lo de los agentes, de lo más viejo a lo más nuevo, como un tail -f
    const logRows = S.lines(r, data, null, { max: SWARM_LOG }).map((x) => {
      // un commit: su sha corto y su titular; una interacción: qué hizo y con quién (quién la hizo ya va al lado)
      const what =
        x.type === 'commit'
          ? `<span class="sw-log-sha">${U.esc(x.sha.slice(0, 7))}</span> ${U.esc(x.text)}`
          : `<span class="sw-log-kind">${U.esc(t(AG_KIND[x.kind]))}</span> → ${U.esc(short(x.to))}${x.number != null ? ` · ${U.esc(prRef(x))}` : ''}`;
      const when = x.time > now - 864e5 ? fmtClock(x.time) : U.fmtDateTime(x.time);
      const body = `<time>${U.esc(when)}</time><span class="sw-log-who ag-s${slot.get(x.key) ?? 0}">${U.esc(short(x.key))}</span><span class="sw-log-what">${what}</span>`;
      const id = x.type === 'commit' ? `log|c|${x.sha}` : `log|${agentEventId(x)}`;
      return `<li data-ev="${U.esc(id)}">${x.sha && data.commits.has(x.sha) ? `<button type="button" class="sw-log-row" data-sha="${U.esc(x.sha)}" title="${U.esc(t('feed.locate'))}">${body}</button>` : `<span class="sw-log-row">${body}</span>`}</li>`;
    });
    const logHtml =
      `<section class="hl-sec ab-card ab-live sw-log" id="sw-log"><h3><span class="live-dot" aria-hidden="true"></span><code>tail -f ${U.esc(t('swarm.log'))}</code></h3>` +
      (logRows.length ? `<ol class="sw-log-list">${logRows.join('')}</ol><span class="sw-caret" aria-hidden="true"></span>` : none) +
      `</section>`;

    return { kpis, cortex: cortexHtml, ingest: ingestHtml, thread: threadHtml, rate: rateHtml, per: perHtml, log: logHtml };
  }

  /** La corteza en su lugar del tablero recién rehecho, con lo último que se armó para ella. Se crea la primera vez. */
  function pushCortex() {
    const slotEl = el.agentsBody.querySelector('#sw-cortex');
    if (!slotEl || !swarmView || !GB.cortex) return cortex?.setActive(false);
    if (!cortex) {
      cortex = GB.cortex.create({ onPick: (key) => selectAgent(key, '.sw-label[data-key]') });
      U.onThemeChange(() => cortex.retheme());
    }
    if (cortex.host.parentNode !== slotEl) slotEl.append(cortex.host);
    cortex.update(swarmView.model, swarmView.text);
    cortex.setActive(cortexLive());
  }
  // las partes del tablero plegadas (sus ids): ver foldAgents, más abajo
  const agentsFolded = new Set(U.store.get('agentsFolded', []).filter((x) => typeof x === 'string'));
  /** La corteza se anima mientras se ve, salvo con el modo TV en pausa (ahí la pausa detiene todo lo que se mueve) o con
      su tarjeta plegada. */
  const cortexLive = () => agentsOn && !allOn && !(paused && tv.on) && !agentsFolded.has('sw-cortex-card');

  /* ---------- plegar las partes del tablero: cada una a su título, con el botón de la flecha o con el título mismo ----------
     Los indicadores, la corteza, lo último, el log y las demás tarjetas. Cuáles van plegadas (sus ids) se recuerda en este
     navegador, dentro y fuera del modo TV. El tablero se rehace entero cuando cambia algo: foldAgents le vuelve a poner
     los botones, con lo que estaba plegado, antes de devolver el foco (así el foco cae en el mismo botón). */
  const FOLD_ICO = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 10 4-4 4 4"/></svg>'; // fijo, sin datos
  /** Una parte del tablero, plegada o no: su clase, su botón y lo que esconde. */
  function setCardFold(sec, on) {
    const btn = sec.querySelector(':scope > h3 > .ab-fold');
    const body = sec.querySelector(':scope > .ab-fold-body');
    if (!btn || !body) return;
    sec.classList.toggle('is-folded', on);
    btn.setAttribute('aria-expanded', String(!on));
    body.hidden = on;
  }
  /** A cada parte del tablero recién rehecho: su botón en el título y, debajo, lo que se pliega (en un div que no cambia
      el diseño: display: contents). */
  function foldAgents() {
    for (const sec of el.agentsBody.querySelectorAll('section.ab-card[id], section.ab-kpis[id]')) {
      const head = sec.firstElementChild;
      if (head?.tagName !== 'H3') continue;
      // el nombre de la parte, sin las cuentas ni las marcas que lleva el título (cambian con cada dato)
      const name = [...head.childNodes].filter((n) => n.nodeType === 3 || n.nodeName === 'CODE').map((n) => n.textContent).join('').trim();
      const body = document.createElement('div');
      body.className = 'ab-fold-body';
      body.id = `${sec.id}-body`;
      while (head.nextSibling) body.append(head.nextSibling);
      sec.append(body);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ab-fold';
      btn.innerHTML = FOLD_ICO;
      btn.setAttribute('aria-controls', body.id);
      btn.setAttribute('aria-label', t('agents.fold', { name }));
      btn.title = t('agents.fold', { name });
      head.append(btn);
      sec.classList.add('ab-foldable');
      setCardFold(sec, agentsFolded.has(sec.id));
    }
  }
  /** Pliega o despliega una parte y lo recuerda; la corteza se detiene plegada y el modo TV vuelve a medir lo cortado. */
  function toggleCardFold(sec) {
    const on = !agentsFolded.has(sec.id);
    if (on) agentsFolded.add(sec.id);
    else agentsFolded.delete(sec.id);
    U.store.set('agentsFolded', agentsFolded.size ? [...agentsFolded] : null);
    setCardFold(sec, on);
    if (sec.id === 'sw-cortex-card') cortex?.setActive(cortexLive());
    wideAgents();
    markCut();
  }
  // el botón o el título: el título es lo que queda a la vista plegado y el blanco más grande
  el.agentsBody.addEventListener('click', (e) => {
    const head = e.target.closest?.('.ab-foldable > h3');
    if (head && el.agentsBody.contains(head)) toggleCardFold(head.parentNode);
  });

  /** El reloj del tablero, al segundo, mientras se mira. */
  let clockTimer = 0;
  function tickClock() {
    clearInterval(clockTimer);
    clockTimer = 0;
    if (!agentsOn || !el.agentsClock) return;
    const put = () => {
      const now = Date.now();
      el.agentsClock.textContent = i18n.fmtDayClock(now);
      el.agentsClock.dateTime = new Date(now).toISOString();
    };
    put();
    clockTimer = setInterval(put, 1000);
  }

  /** Lo que muestra el tablero: el repo a la vista o, con todos juntos (agentsCombined), lo de cada repo ya cargado
      sumado en uno (GB.agents.combine). Deja en agentsRepoOf de qué repo es cada commit (null con uno solo). */
  function agentsSource() {
    if (!agentsCombined()) {
      agentsRepoOf = null;
      const data = source.view ? source.view() : source.data;
      const acts = feed.items.filter((a) => a.repo === active?.key);
      return { data, r: GB.agents.compute(data, acts, { max: Infinity }), all: false };
    }
    const parts = shownTabs().filter((x) => x.source?.data.loaded).map((x) => ({ key: x.key, name: nameOf(x), data: x.source.view ? x.source.view() : x.source.data, acts: feed.itemsOf(x.key) }));
    const c = GB.agents.combine(parts, { max: Infinity });
    agentsRepoOf = c.repoOf;
    return { data: c.data, r: c, all: true };
  }
  /** El nombre de un repo seguido por su clave (o la clave, si ya no se sigue). */
  const repoNameOf = (key) => {
    const x = tabs.find((tab) => tab.key === key);
    return x ? nameOf(x) : String(key || '');
  };

  function agentsMarkup() {
    const { data, r, all } = agentsSource();
    /** El número de PR de una interacción: «#12» o, con todos los repos juntos, «o/a#12» (el #12 de un repo no es el de otro). */
    const prRef = (x) => (x.number == null ? '' : all && x.repo ? `${repoNameOf(x.repo)}#${x.number}` : `#${x.number}`);
    const byKey = new Map(r.actors.map((a) => [a.key, a]));
    const both = (x) => !!(byKey.get(x.from)?.agent && byKey.get(x.to)?.agent);
    if (agentsSel && !byKey.has(agentsSel)) agentsSel = null; // quien estaba elegido ya no está en lo cargado
    const mine = (x) => !agentsSel || x.from === agentsSel || x.to === agentsSel;
    const links = (agentsOnly ? r.links.filter(both) : r.links).filter(mine);
    const events = (agentsOnly ? r.events.filter(both) : r.events).filter(mine).slice(0, AGENTS_ROWS);
    const agents = r.actors.filter((a) => a.agent);
    const net = GB.agents.network(r, { onlyAgents: agentsOnly });
    const slot = net.slot;
    const none = `<p class="hl-none">${U.esc(t('health.none'))}</p>`;
    /** Una fila: lleva al commit `sha` en el grafo si lo hay; `aside`, HTML ya escapado; `extra`, algo más junto a ella (el
        enlace a la sesión). */
    const row = (main, aside, sha, extra = '', mainHtml = null) => {
      const body = `<span class="hl-main">${mainHtml ?? U.esc(main)}</span><span class="hl-aside">${aside}</span>`;
      const item = sha && data.commits.has(sha) ? `<button type="button" class="hl-row" data-sha="${U.esc(sha)}" title="${U.esc(t('feed.locate'))}">${body}</button>` : `<span class="hl-row">${body}</span>`;
      return `<li${extra ? ' class="ag-item"' : ''}>${item}${extra}</li>`;
    };
    const list = (rows) => (rows.length ? `<ul class="hl-list">${rows.join('')}</ul>` : none);
    /** La marca de color de un participante: cuadrada si es un agente, redonda si es una persona. */
    const sw = (key) => `<span class="agk-sw ag-s${slot.get(key) ?? 0}${byKey.get(key)?.agent ? ' agk-agent' : ''}" aria-hidden="true"></span>`;
    /** Quién → quién, cada uno con su color: se lee igual (el texto va entero y aislado), y se ve de un vistazo. */
    const pairHtml = (from, to) => `${sw(from)}${U.esc(t('agents.pair', { from: actorName(byKey.get(from)), to: actorName(byKey.get(to)) }))}${sw(to).replace('agk-sw', 'agk-sw agk-sw-to')}`;
    const chips = (k) =>
      Object.keys(AG_KIND)
        .filter((x) => k[x])
        .map((x) => `<span class="ag-chip ag-k-${x}"><span class="ag-chip-g" aria-hidden="true"></span>${U.esc(t(AG_KIND[x]))}: ${U.fmtNum(k[x])}</span>`)
        .join('');
    const legend = `<p class="ag-legend"><span class="ag-key ag-key-agent" aria-hidden="true"></span>${U.esc(t('agents.legendAgent'))}<span class="ag-key ag-key-person" aria-hidden="true"></span>${U.esc(t('agents.legendPerson'))}<span class="ag-legend-kinds">${kindsLegend()}</span></p>`;
    const netHtml = net.nodes.length
      ? GB.agents.svg(
          net,
          {
            label: (n) => (n.agent ? n.agent.name : n.name || n.login || t('author.unknown')),
            sub: (n) => (n.agent ? agentSession(n.agent) : ''),
            title: (l) => `${t('agents.pair', { from: actorName(byKey.get(l.from)), to: actorName(byKey.get(l.to)) })}: ${kindsText(l.kinds)}`,
            node: (n) => `${actorName(n)} · ${t('agents.statLinks')}: ${U.fmtNum(net.weight.get(n.key) || 0)}`,
            aria: t('agents.netAria', { nodes: net.nodes.length, links: net.links.length }),
          },
          { sel: agentsSel },
        ) +
        legend +
        `<p class="hl-line ag-hint">${U.esc(t('agents.netHint'))}</p>`
      : none;
    const tl = GB.agents.timeline(r, { onlyAgents: agentsOnly });
    const sayEvent = (e) => `${t(AG_EVENT[e.kind], { from: actorName(byKey.get(e.from)), to: actorName(byKey.get(e.to)) })}${e.number != null ? ` · ${prRef(e)}` : ''} · ${U.fmtDateTime(e.time)}`;
    const timeHtml = tl
      ? GB.agents.timelineSvg(
          tl,
          {
            label: (l) => actorName(l).replace(/[⁨⁩]/g, ''),
            event: sayEvent,
            id: agentEventId,
            tick: (ms) => (tl.t1 - tl.t0 < 3 * 864e5 ? U.fmtDateTime(ms) : U.fmtDate(ms)), // en pocos días, la fecha sola se repite
            aria: t('agents.timelineAria', { n: tl.events.length }),
          },
          { sel: agentsSel },
        )
      : none;
    const pairs = links.slice(0, AGENTS_ROWS).map((l) => row('', chips(l.kinds), l.sha, '', pairHtml(l.from, l.to)));
    const demo = !!data.repo?.demo;
    const agentRows = agents.slice(0, AGENTS_ROWS).map((a) => {
      const main = [a.agent.name, agentSession(a.agent), a.agent.model].filter(Boolean).join(' · ');
      const aside = [t('agents.commits', { n: U.fmtNum(a.commits) }), a.last ? U.timeAgo(a.last) : ''].filter(Boolean).join(' · ');
      const url = demo ? null : U.safeUrl(GB.agents.sessionUrl(a.agent));
      const open = url ? `<a class="ag-open" href="${U.esc(U.safeUrl(url))}" target="_blank" rel="noopener noreferrer" title="${U.esc(t('agents.openSession'))}" aria-label="${U.esc(t('agents.openSession') + ': ' + main)}">↗</a>` : '';
      return row(main, U.esc(aside), a.sha, open, `${sw(a.key)}${U.esc(main)}`);
    });
    const eventRows = events.map((e) =>
      row(
        t(AG_EVENT[e.kind], { from: actorName(byKey.get(e.from)), to: actorName(byKey.get(e.to)) }),
        U.esc([prRef(e), e.time ? U.timeAgo(e.time) : ''].filter(Boolean).join(' · ')),
        e.sha,
        '',
        `<span class="ag-chip ag-k-${e.kind} ag-chip-dot" aria-hidden="true"><span class="ag-chip-g"></span></span>${U.esc(t(AG_EVENT[e.kind], { from: actorName(byKey.get(e.from)), to: actorName(byKey.get(e.to)) }))}`,
      ).replace('<li', `<li data-ev="${U.esc(agentEventId(e))}"`),
    );
    const focus = agentsSel
      ? `<p class="ag-focus" id="ag-focus">${sw(agentsSel)}<span class="ag-focus-name">${U.esc(t('agents.focus', { name: actorName(byKey.get(agentsSel)) }))}</span><button type="button" class="btn btn-ghost ag-focus-clear" id="ag-focus-clear">${U.esc(t('agents.focusClear'))}</button></p>`
      : '';
    const swarm = swarmParts({ data, r, byKey, net, slot, sw, row, none, prRef });
    return (
      swarm.kpis +
      (agents.length ? '' : `<p class="hl-line" id="ag-noagents">${U.esc(t('agents.noAgents'))}</p>`) +
      focus +
      swarm.cortex +
      `<div class="ab-row">${swarm.ingest}${swarm.thread}</div>` +
      `<div class="ab-row sw-row3">${swarm.rate}${swarm.per}${swarm.log}</div>` +
      `<div class="ab-row">` +
      `<section class="hl-sec ab-card" id="ag-net"><h3>${U.esc(t('agents.network'))}</h3>${netHtml.replace(/^(<svg[\s\S]*?<\/svg>)/, '<div class="ab-scroll">$1</div>')}</section>` +
      `<section class="hl-sec ab-card ab-live" id="ag-recent"><h3><span class="live-dot" aria-hidden="true"></span>${U.esc(t('agents.recent'))}</h3>${list(eventRows)}</section>` +
      `</div>` +
      `<section class="hl-sec ab-card" id="ag-time"><h3>${U.esc(t('agents.timeline'))}${tl ? ` <span class="hl-n">${U.fmtNum(tl.events.length)}</span>` : ''}</h3>${tl ? `<div class="ab-scroll">${timeHtml}</div>` : timeHtml}</section>` +
      `<div class="ab-row ab-row3">` +
      spendMarkup(data, r, slot) +
      `<section class="hl-sec ab-card" id="ag-pairs"><h3>${U.esc(t('agents.pairs'))} <span class="hl-n">${U.fmtNum(links.length)}</span></h3>${list(pairs)}</section>` +
      `<section class="hl-sec ab-card" id="ag-list"><h3>${U.esc(t('agents.statAgents'))} <span class="hl-n">${U.fmtNum(agents.length)}</span></h3>${list(agentRows)}</section>` +
      `</div>`
    );
  }

  /** Rehace el panel. Si nada cambió no toca el DOM; si cambió con el foco adentro, lo deja en el mismo control. */
  function renderAgents() {
    clearTimeout(agentsTimer);
    agentsTimer = 0;
    if (!source) return;
    if (allOn) return void (agentsHtml = ''); // detrás de la vista conjunta no se ve: se rehace al volver (setAll)
    const html = agentsMarkup();
    if (html === agentsHtml) return pushCortex(); // la corteza igual recibe lo nuevo (un pulso más, por ejemplo)
    const focusables = () => [...el.agentsBody.querySelectorAll('button, a, select, [tabindex="0"]')];
    const at = el.agentsBody.contains(document.activeElement) ? focusables().indexOf(document.activeElement) : -1;
    agentsHtml = html;
    el.agentsBody.innerHTML = html;
    foldAgents(); // los botones de plegar, también antes: cuentan entre los controles
    wideAgents(); // y lo que se desplaza de lado
    pushCortex(); // antes de devolver el foco: sus rótulos cuentan entre los controles
    if (at >= 0) (focusables()[at] || focusables().pop() || el.agentsOnly).focus({ preventScroll: true });
    // en vivo: lo que no estaba en la vuelta anterior se anima (una interacción nueva, un vínculo que suma una vez)
    const evs = [...el.agentsBody.querySelectorAll('[data-ev]')];
    const edges = [...el.agentsBody.querySelectorAll('.ag-net .ag-e')];
    const edgeKey = (g) => g.dataset.from + '>' + g.dataset.to;
    // otro repo, «solo entre agentes» o alguien elegido muestran otras cosas, pero no nuevas: no se anima nada
    const mode = `${agentsCombined() ? '*' : active?.key}|${agentsOnly}|${agentsSel}`;
    if (agentsSeen && agentsSeen.mode !== mode) agentsSeen = null;
    if (agentsSeen) {
      for (const n of evs) if (!agentsSeen.ev.has(n.dataset.ev)) n.classList.add('is-new');
      for (const g of edges) if ((agentsSeen.edges.get(edgeKey(g)) || 0) < Number(g.dataset.n)) g.classList.add('is-new');
    }
    agentsSeen = { mode, ev: new Set([...(agentsSeen?.ev || []), ...evs.map((n) => n.dataset.ev)]), edges: new Map(edges.map((g) => [edgeKey(g), Number(g.dataset.n)])) };
    if (agentsLit) lightAgent([...el.agentsBody.querySelectorAll('.ag-net .ag-n[data-key]')].find((n) => n.dataset.key === agentsLit) || null);
    markCut();
  }
  /** La red y la línea de tiempo se desplazan de lado cuando no caben (una pantalla angosta): entonces, y solo entonces,
      reciben el foco con el nombre de su sección, para recorrerlas con las flechas también donde el navegador no enfoca
      solo lo que se desplaza (Safari). */
  function wideAgents() {
    for (const box of el.agentsBody.querySelectorAll('.ab-scroll')) {
      const wide = box.scrollWidth > box.clientWidth + 1;
      if (wide === box.hasAttribute('tabindex') || (!wide && box === document.activeElement)) continue; // enfocada, lo conserva: sin él el foco caería a la página
      const attrs = { tabindex: '0', role: 'region', 'aria-label': box.closest('section').querySelector('h3').firstChild.textContent };
      for (const [k, v] of Object.entries(attrs)) wide ? box.setAttribute(k, v) : box.removeAttribute(k);
    }
  }
  /** En el modo TV el tablero no se desplaza: lo último y el log muestran lo que cabe y, si algo queda cortado (lo más
      viejo: abajo en lo último, arriba en el log), lo dicen desvaneciéndose de ese lado. */
  function markCut() {
    if (!agentsOn || !document.documentElement.classList.contains('tv')) return; // fuera del modo TV la marca no se usa
    for (const [sel, top] of [['#ag-recent .hl-list', false], ['#sw-log .sw-log-list', true]]) {
      const list = el.agentsBody.querySelector(sel);
      const edge = top ? list?.firstElementChild : list?.lastElementChild;
      if (!edge) continue;
      const a = list.getBoundingClientRect();
      const b = edge.getBoundingClientRect();
      list.classList.toggle('is-cut', top ? b.top < a.top - 1 : b.bottom > a.bottom + 1);
    }
  }
  function scheduleAgents() {
    if (Date.now() - spendState.at > SPEND_EVERY) refreshSpend(); // con la vista abierta, el gasto se renueva solo
    if (!agentsTimer) agentsTimer = setTimeout(() => agentsOn && renderAgents(), AGENTS_EVERY);
  }
  /** La vista de agentes, en el lugar del grafo: el tablero en vivo (la red, la línea de tiempo, lo último, quién con
      quién y el gasto de IA). 3D o 2D, o ir a un commit, vuelven al grafo. Se recuerda como la vista. */
  function setAgentsView(on, { save = true } = {}) {
    on = !!on && !EMBED;
    initialAgents = false;
    if (on === agentsOn) {
      if (on && source) renderAgents();
      return;
    }
    agentsOn = on;
    el.graphPanel.classList.toggle('agents-on', on);
    el.agents.hidden = !on;
    setPressed(el.viewAgents, on);
    setPressed(el.agentsBtn, on);
    setPressed(el.tvAgents, on);
    placeTvBar();
    setPressed(el.view3d, !on && view === '3d');
    setPressed(el.view2d, !on && view === '2d');
    graph3d?.setActive(view === '3d' && !allOn && !on);
    clearTimeout(agentsTimer);
    agentsTimer = 0;
    tickClock();
    cortex?.setActive(cortexLive());
    if (on) {
      graph.unpin?.(); // una ficha fijada quedaría flotando sobre el tablero
      lowerThird(null);
      el.agentsOnly.checked = agentsOnly;
      agentsHtml = '';
      agentsSeen = null; // lo que ya está no se anima: solo lo que llegue mientras se mira
      if (source) renderAgents();
      refreshSpend();
    } else {
      agentsSel = null; // la próxima vez se abre con todos
      lightAgent(null);
    }
    if (save) U.store.set('agentsView', on || null);
    paintAgentsScope();
  }
  /** El alcance del tablero a la vista: con todos los repos juntos, la cabecera lo dice (en lugar del nombre del repo),
      las cifras del repo se esconden, ninguna pestaña queda marcada y la URL lleva ?agents=all. */
  function paintAgentsScope() {
    const all = agentsOn && agentsCombined();
    const was = el.graphPanel.classList.contains('agents-all');
    el.graphPanel.classList.toggle('agents-all', all);
    el.app.classList.toggle('agents-all', all);
    el.graphAll.hidden = !all;
    if (all) setText(el.graphAll, t('all.tabLabel', { n: shownTabs().length }));
    el.agentsAllWrap.hidden = tabs.length < 2;
    el.agentsAll.checked = agentsCombined();
    if (agentsOn || !initialAgents) setUrlParam('agents', agentsOn ? (all ? 'all' : '1') : null); // ?agents=… espera al repo
    if (was === all) return;
    for (const x of tabs) renderTab(x);
    if (agentsOn) scheduleAgents(); // llegó (o se fue) el segundo repo: el tablero junta a todos, o deja de hacerlo
  }
  /** Junta (o separa) a todos los repos seguidos en el tablero de agentes. Se recuerda, salvo en el modo TV. */
  function setAgentsAll(on, { save = true, render = true } = {}) {
    on = !!on;
    if (on !== agentsAll) {
      agentsAll = on;
      if (save) U.store.set('agentsAll', on || null);
      agentsSel = null; // quien estaba elegido era de lo que se veía antes
      agentsHtml = '';
      agentsSeen = null;
    }
    paintAgentsScope();
    if (render && agentsOn && source) renderAgents();
  }
  el.viewAgents.addEventListener('click', () => {
    if (!agentsOn) setAgentsAll(false, { render: false }); // desde el grafo de un repo, los agentes de ese repo
    setAgentsView(true);
  });
  /** El botón de los agentes (arriba y en la barra del modo TV): desde la vista conjunta abre el tablero con todos los
      repos juntos y, desde ese tablero, vuelve a la vista conjunta; desde el grafo de un repo, el de ese repo. */
  function toggleAgents({ save = true } = {}) {
    if (allOn) {
      setAgentsAll(true, { save, render: false });
      setAll(false, { save });
      return setAgentsView(true, { save });
    }
    if (agentsOn && agentsCombined()) {
      setAgentsView(false, { save });
      return setAll(true, { save });
    }
    if (!agentsOn) setAgentsAll(false, { save, render: false });
    setAgentsView(!agentsOn, { save });
  }
  el.agentsBtn.addEventListener('click', () => {
    toggleAgents();
    if (agentsOn) el.graphPanel.scrollIntoView?.({ block: 'nearest' });
  });
  el.agentsAll.addEventListener('change', () => setAgentsAll(el.agentsAll.checked, { save: !tv.on }));
  /** Elige (o suelta, si ya estaba elegido) a un participante de la red: las listas y la línea de tiempo se centran
      en él. El foco se queda en su nodo (o en el botón de soltarlo). */
  function selectAgent(key, from = null) {
    const prev = agentsSel;
    agentsSel = key && key !== agentsSel ? key : null;
    renderAgents();
    const want = agentsSel || prev;
    // el foco vuelve a donde se eligió (un rótulo de la corteza, una pestaña del hilo) o, si no, a su nodo en la red
    const find = (sel) => [...el.agentsBody.querySelectorAll(sel)].find((n) => (n.dataset.key ?? n.dataset.pick) === want);
    const node = (from && find(from)) || find('.ag-net .ag-n[data-key]');
    (node || el.agentsOnly).focus({ preventScroll: true });
  }
  /** Al pasar o enfocar un participante de la red, él y sus vínculos se encienden y lo demás queda tenue. */
  function lightAgent(g) {
    const key = g?.dataset.key || null;
    agentsLit = key;
    const svg = el.agentsBody.querySelector('.ag-net');
    if (!svg) return;
    svg.classList.toggle('ag-hl', !!key);
    for (const e of svg.querySelectorAll('.ag-e')) e.classList.toggle('hl', !!key && (e.dataset.from === key || e.dataset.to === key));
    const near = new Set(key ? [key] : []);
    if (key) for (const e of svg.querySelectorAll('.ag-e.hl')) near.add(e.dataset.from).add(e.dataset.to);
    for (const n of svg.querySelectorAll('.ag-n')) n.classList.toggle('hl', near.has(n.dataset.key));
  }
  el.agentsBody.addEventListener('pointerover', (e) => lightAgent(e.target.closest?.('.ag-net .ag-n')));
  el.agentsBody.addEventListener('pointerleave', () => lightAgent(null));
  el.agentsBody.addEventListener('focusin', (e) => lightAgent(e.target.closest?.('.ag-net .ag-n')));
  el.agentsBody.addEventListener('focusout', (e) => {
    if (!e.relatedTarget?.closest?.('.ag-net .ag-n')) lightAgent(null);
  });
  el.agentsBody.addEventListener('keydown', (e) => {
    const g = e.target.closest?.('.ag-net .ag-n[data-key]');
    if (!g || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    selectAgent(g.dataset.key);
  });
  el.agentsOnly.addEventListener('change', () => {
    agentsOnly = el.agentsOnly.checked;
    U.store.set('agentsOnly', agentsOnly || null);
    renderAgents();
    paintAgentGraph(); // «Solo entre agentes» vale también para lo que se ve en el grafo
  });

  /* ---------- las interacciones sobre el grafo, en 2D y en 3D (ver agents.js, overlay) ---------- */
  let agentGraph = U.store.get('agentGraph', false) === true; // de quien lo enciende, en todos sus repos
  // la leyenda desplegada o solo su título; sin decirlo, en el celular empieza plegada (taparía medio grafo)
  let agKeyOpen = U.store.get('agentKeyOpen', null) ?? !window.matchMedia?.('(max-width: 640px)').matches;
  let agKeyHtml = '';
  /** Las interacciones del repo a la vista con sus textos: lo que reciben graph.js y graph3d.js (setAgents). */
  function agentGraphData(data) {
    const acts = feed.items.filter((a) => a.repo === active?.key);
    const r = GB.agents.compute(data, acts, { max: Infinity });
    const ov = GB.agents.overlay(r, { onlyAgents: agentsOnly });
    const byKey = new Map(r.actors.map((a) => [a.key, a]));
    const say = (x) =>
      t(AG_EVENT[x.kind], { from: actorName(byKey.get(x.from)), to: actorName(byKey.get(x.to)) }) +
      (x.number != null ? ` · #${x.number}` : '') +
      (x.n > 1 ? ` · ×${U.fmtNum(x.n)}` : '');
    const notes = new Map(); // sha -> lo que dice su ficha: las interacciones que salen de él o llegan a él
    const note = (sha, text) => (notes.get(sha) || notes.set(sha, []).get(sha)).push(text);
    const arcs = ov.arcs.map((x) => {
      const title = say(x);
      note(x.a, title);
      note(x.b, title);
      return { ...x, id: `${x.kind}|${x.a}|${x.b}|${x.from}|${x.to}`, title };
    });
    const pins = ov.pins.map((x) => {
      const title = say(x);
      note(x.at, title);
      return { ...x, id: `${x.kind}|${x.at}|${x.from}|${x.to}`, title };
    });
    return { ...ov, arcs, pins, notes, byKey };
  }
  /** La leyenda sobre el grafo: cada agente con su color (los de más interacciones primero; cada fila lleva a su último
      commit), los demás agentes y las personas en una línea cada uno, y qué es cada trazo. Si nada cambió no toca el DOM
      (ni el foco). */
  function renderAgentKey(ov) {
    const sw = (slot, agent) => `<span class="agk-sw ag-s${slot}${agent ? ' agk-agent' : ''}" aria-hidden="true"></span>`;
    const line = (slot, agent, text) => `<li><span class="agk-row">${sw(slot, agent)}<span class="agk-name">${U.esc(text)}</span></span></li>`;
    const rows = ov.actors
      .filter((a) => a.agent && a.slot < GB.agents.OTHERS)
      .map((a) => {
        const body = `${sw(a.slot, true)}<span class="agk-name">${U.esc(actorName(ov.byKey.get(a.key) || a))}</span>${a.n ? `<span class="agk-n">${U.fmtNum(a.n)}</span>` : ''}`;
        return `<li>${a.sha ? `<button type="button" class="agk-row" data-sha="${U.esc(a.sha)}" data-key="${U.esc(a.key)}" title="${U.esc(t('agents.keyLocate'))}">${body}</button>` : `<span class="agk-row" data-key="${U.esc(a.key)}">${body}</span>`}</li>`;
      });
    const others = ov.actors.filter((a) => a.agent && a.slot === GB.agents.OTHERS).length;
    const people = ov.actors.filter((a) => !a.agent).length;
    if (others) rows.push(line(GB.agents.OTHERS, true, t('agents.others', { n: U.fmtNum(others) })));
    if (people) rows.push(line(0, false, t('agents.people', { n: U.fmtNum(people) })));
    const kinds = kindsLegend();
    el.agKeyN.textContent = ov.total ? U.fmtNum(ov.total) : '';
    el.agKeyN.title = ov.total ? t('agents.keyShown', { n: U.fmtNum(ov.total) }) : '';
    const html =
      (ov.total ? '' : `<p class="agk-none">${U.esc(t('agents.keyNone'))}</p>`) +
      (rows.length ? `<ul class="agk-list">${rows.join('')}</ul>` : '') +
      `<p class="agk-kinds">${kinds}</p>`;
    if (html === agKeyHtml) return;
    const had = el.agKeyBody.contains(document.activeElement) ? [...el.agKeyBody.querySelectorAll('button')].indexOf(document.activeElement) : -1;
    agKeyHtml = html;
    el.agKeyBody.innerHTML = html;
    if (had >= 0) ([...el.agKeyBody.querySelectorAll('button')][had] || el.agKeyFold).focus({ preventScroll: true });
  }
  function foldAgentKey(open) {
    agKeyOpen = open;
    el.agKey.classList.toggle('folded', !open);
    el.agKeyFold.setAttribute('aria-expanded', String(open));
    el.agKeyBody.hidden = !open;
  }
  /** Dibuja (o quita) las interacciones en las dos vistas con lo ya cargado del repo a la vista. `data`, si ya se tiene. */
  function paintAgentGraph(data) {
    const on = agentGraph && !EMBED && !!source;
    const ov = on ? agentGraphData(data || (source.view ? source.view() : source.data)) : null;
    graph2d?.setAgents?.(ov);
    graph3d?.setAgents?.(ov);
    el.agKey.hidden = !ov;
    if (ov) renderAgentKey(ov);
    else agKeyHtml = '';
  }
  function setAgentGraph(on, { save = true } = {}) {
    agentGraph = !!on;
    el.agentsGraph.checked = agentGraph;
    if (save) U.store.set('agentGraph', agentGraph || null);
    setUrlParam('interactions', agentGraph ? '1' : null);
    paintAgentGraph();
  }
  el.agentsGraph.checked = agentGraph;
  foldAgentKey(agKeyOpen);
  el.agentsGraph.addEventListener('change', () => setAgentGraph(el.agentsGraph.checked));
  $('#ag-key-close').addEventListener('click', () => {
    setAgentGraph(false);
    (el.agentsBtn.offsetParent ? el.agentsBtn : $('#more-btn').offsetParent ? $('#more-btn') : shownGraph().wrap)?.focus?.({ preventScroll: true }); // el foco no cae a <body>
  });
  el.agKeyFold.addEventListener('click', () => {
    foldAgentKey(!agKeyOpen);
    U.store.set('agentKeyOpen', agKeyOpen); // también desplegada: en el celular empieza plegada
  });
  // al pasar o enfocar a un participante de la leyenda, sus interacciones se encienden en el grafo y las demás quedan
  // tenues (en 2D y en 3D)
  const keyFocus = (row) => {
    const key = row?.dataset.key || null;
    graph2d?.focusAgent?.(key);
    graph3d?.focusAgent?.(key);
  };
  el.agKeyBody.addEventListener('pointerover', (e) => keyFocus(e.target.closest?.('.agk-row[data-key]')));
  el.agKeyBody.addEventListener('pointerleave', () => keyFocus(null));
  el.agKeyBody.addEventListener('focusin', (e) => keyFocus(e.target.closest?.('.agk-row[data-key]')));
  el.agKeyBody.addEventListener('focusout', (e) => {
    if (!e.relatedTarget?.closest?.('#ag-key-body .agk-row[data-key]')) keyFocus(null);
  });
  // cada participante de la leyenda lleva a su último commit en el grafo
  el.agKeyBody.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-sha]');
    if (b) shownGraph().focusSha?.(b.dataset.sha);
  });
  // cada fila lleva a su commit en el grafo (el enlace a la sesión de Claude Code abre aparte)
  el.agentsBody.addEventListener('click', (e) => {
    const g = e.target.closest('.ag-net .ag-n[data-key]');
    if (g) return selectAgent(g.dataset.key);
    if (e.target.closest('#ag-focus-clear')) return selectAgent(null);
    const tab = e.target.closest('.sw-tab[data-pick]');
    if (tab) return selectAgent(tab.dataset.pick, '.sw-tab[data-pick]');
    const b = e.target.closest('button[data-sha], .ag-time .ag-ev[data-sha]');
    if (!b) return;
    // con todos los repos juntos, el commit puede ser de otro: primero su pestaña
    const repo = agentsRepoOf?.get(b.dataset.sha);
    const other = repo && repo !== active?.key ? tabs.find((x) => x.key === repo) : null;
    if (other) openTab(other);
    shownGraph().focusSha?.(b.dataset.sha); // deja la vista de agentes y va al commit
  });

  /* ---------- gasto en IA (js/spend.js): lo de cada servicio conectado y, con OmniRoute, lo de cada agente ---------- */
  const SPEND_EVERY = 5 * 60_000; // con la vista de agentes abierta, el gasto se vuelve a consultar cada 5 minutos
  let spendDays = U.store.get('spendDays', 30) === 7 ? 7 : 30;
  /* keys: las claves ({ anthropic, openai, openrouter, omniroute: { url, key } }); results: Map servicio -> lo de
     collect o { error, status }; at: cuándo se consultó; loaded: si las claves ya se leyeron */
  const spendState = { keys: {}, results: new Map(), at: 0, busy: false, loaded: false };
  const spendEl = {
    dialog: $('#spend-keys'),
    form: $('#spend-form'),
    anthropic: $('#spend-anthropic'),
    openai: $('#spend-openai'),
    openrouter: $('#spend-openrouter'),
    omnirouteUrl: $('#spend-omniroute-url'),
    omniroute: $('#spend-omniroute'),
    where: $('#spend-where'),
  };
  const spendConnected = (s) => (s === 'omniroute' ? !!GB.spend.baseUrl(spendState.keys.omniroute?.url || '') && !!spendState.keys.omniroute?.url : !!spendState.keys[s]);
  const spendAny = () => GB.spend.SERVICES.some(spendConnected);

  /** Lee las claves guardadas: en la web, de este navegador (U.secret); en escritorio, del llavero. */
  async function loadSpendKeys() {
    const k = {};
    for (const s of GB.spend.SERVICES) {
      const raw = desktop ? (await desktop.getToken(s).catch(() => ({ token: '' }))).token : U.secret.get('spend:' + s, '');
      if (s !== 'omniroute') k[s] = String(raw || '');
      else {
        let o = raw;
        if (typeof raw === 'string') {
          try {
            o = JSON.parse(raw || '{}');
          } catch {
            o = {};
          }
        }
        k.omniroute = { url: String(o?.url || ''), key: String(o?.key || '') };
      }
    }
    spendState.keys = k;
    spendState.loaded = true;
  }

  /** Una consulta desde la página (la web): sin cookies ni referer, con un tope de 15 s. */
  async function spendFetchJson(req) {
    const r = await fetch(req.url, { headers: req.headers, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: AbortSignal.timeout?.(15_000) });
    let json = null;
    try {
      json = await r.json();
    } catch {
      /* no era JSON: lo dice collect */
    }
    return { status: r.status, json };
  }

  /** Consulta el gasto de cada servicio conectado (en escritorio, lo hace el proceso principal) y rehace el tablero. */
  async function refreshSpend({ force = false } = {}) {
    if (HOST || spendState.busy || (!force && Date.now() - spendState.at < SPEND_EVERY)) return;
    spendState.busy = true;
    try {
      if (!spendState.loaded) await loadSpendKeys();
      spendState.at = Date.now();
      const results = new Map();
      await Promise.all(
        GB.spend.SERVICES.filter(spendConnected).map(async (s) => {
          let r;
          if (desktop?.spend) r = await desktop.spend(s, { days: spendDays }).catch(() => ({ error: 'net' }));
          else {
            const cfg = s === 'omniroute' ? { ...spendState.keys.omniroute, days: spendDays, browser: true } : { key: spendState.keys[s], days: spendDays, browser: true };
            r = await GB.spend.collect(s, cfg, spendFetchJson).catch((err) => ({ error: err.kind || 'net', status: err.status || 0 }));
          }
          results.set(s, { service: s, ...r });
        }),
      );
      spendState.results = results;
    } finally {
      spendState.busy = false;
    }
    if (agentsOn) {
      agentsHtml = '';
      renderAgents();
    }
  }

  /** La tarjeta del gasto en el tablero: el total, las barras por día (un color por servicio), cada servicio con sus
      modelos y, con OmniRoute, cada agente (su clave), con su color si el agente trabaja en este repo. En la demo, sin
      servicios conectados, un ejemplo que lo dice. */
  function spendMarkup(data, r, slot) {
    if (HOST) return ''; // en el anfitrión no hay claves de gasto: el tablero va sin su tarjeta
    const demo = !!data.repo?.demo && !spendAny();
    const results = demo ? GB.spend.demo({ days: spendDays }) : [...spendState.results.values()];
    const name = (s) => GB.spend.NAMES[s] || s;
    const select = `<select id="spend-days" class="sp-days" aria-label="${U.esc(t('spend.title'))}">${GB.spend.PERIODS.map((n) => `<option value="${n}"${n === spendDays ? ' selected' : ''}>${U.esc(t('spend.days', { n }))}</option>`).join('')}</select>`;
    const connect = `<button type="button" class="btn btn-ghost sp-connect" id="spend-connect">${U.esc(t('spend.connect'))}</button>`;
    const sum = GB.spend.combine(results, { days: spendDays });
    const head = `<h3>${U.esc(t('spend.title'))}${results.length ? ` <span class="hl-n">${U.esc(U.fmtUsd(sum.total))}</span>` : ''}${demo ? ` <span class="sp-badge">${U.esc(t('spend.example'))}</span>` : ''}</h3>`;
    const tools = `<div class="sp-tools">${select}${connect}</div>`;
    if (!results.length) {
      const msg = spendState.busy ? t('spend.loading') : t('spend.none');
      return `<section class="hl-sec ab-card ab-spend" id="ag-spend">${head}${tools}<p class="hl-line">${U.esc(msg)}</p></section>`;
    }
    // las barras: un día por columna, cada servicio apilado con su color
    const W = 600;
    const H = 120;
    const max = Math.max(1e-9, ...sum.days.map((_, i) => sum.series.reduce((n, x) => n + x.values[i], 0)));
    const bw = W / sum.days.length;
    const bars = sum.days
      .map((d, i) => {
        let y = H;
        const parts = sum.series
          .map((x) => {
            const h = (x.values[i] / max) * (H - 4);
            if (h <= 0) return '';
            y -= h;
            return `<rect class="sp-bar sp-${x.service}" x="${(i * bw + 1).toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${h.toFixed(1)}"/>`;
          })
          .join('');
        const tip = `${U.fmtDate(Date.parse(d))}: ${sum.series.filter((x) => x.values[i]).map((x) => `${name(x.service)} ${U.fmtUsd(x.values[i])}`).join(' · ') || U.fmtUsd(0)}`;
        return `<g>${parts}<rect class="sp-hit" x="${(i * bw).toFixed(1)}" y="0" width="${bw.toFixed(1)}" height="${H}"><title>${U.esc(tip)}</title></rect></g>`;
      })
      .join('');
    const chart = `<svg class="sp-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${U.esc(t('spend.chartAria', { total: U.fmtUsd(sum.total) }))}">${bars}</svg><p class="sp-axis"><span>${U.esc(U.fmtDate(Date.parse(sum.days[0])))}</span><span>${U.esc(U.fmtUsd(max))}</span><span>${U.esc(U.fmtDate(Date.parse(sum.days[sum.days.length - 1])))}</span></p>`;
    const err = (x) =>
      x.error === 'auth' ? t('spend.err.auth') : x.error === 'net' ? t('spend.err.net', { service: name(x.service) }) : t('spend.err.http', { service: name(x.service), status: x.status || '' });
    const services = results
      .map((x) => {
        const detail = x.error
          ? `<span class="sp-err">${U.esc(err(x))}</span>`
          : `${x.window ? `<span class="sp-win">${U.esc(t(x.window === 'month' ? 'spend.month' : 'spend.week'))}</span>` : ''}${x.models
              .slice(0, 3)
              .map(([m, usd]) => `<span class="sp-model">${U.esc(m)} <b>${U.esc(U.fmtUsd(usd))}</b></span>`)
              .join('')}`;
        return `<li class="sp-row"><span class="sp-name"><span class="sp-sw sp-${x.service}" aria-hidden="true"></span>${U.esc(name(x.service))}</span><b class="sp-usd">${x.error ? '–' : U.esc(U.fmtUsd(x.total))}</b><span class="sp-detail">${detail}</span></li>`;
      })
      .join('');
    // por agente: las claves de OmniRoute; si nombran un agente que trabaja en este repo, con su color y sus sesiones
    const firstSlot = new Map();
    const sessions = new Map();
    for (const a of r.actors)
      if (a.agent) {
        if (!firstSlot.has(a.agent.id)) firstSlot.set(a.agent.id, slot.get(a.key) ?? 0);
        sessions.set(a.agent.id, (sessions.get(a.agent.id) || 0) + 1);
      }
    const agents = results.flatMap((x) => x.agents || []);
    const agentRows = agents
      .map((a) => {
        const sw = a.agent && firstSlot.has(a.agent) ? `<span class="agk-sw agk-agent ag-s${firstSlot.get(a.agent)}" aria-hidden="true"></span>` : `<span class="agk-sw agk-agent ag-s0" aria-hidden="true"></span>`;
        const sub = [a.requests ? t('spend.requests', { n: U.fmtNum(a.requests) }) : '', a.agent && sessions.get(a.agent) ? t('spend.sessions', { n: U.fmtNum(sessions.get(a.agent)) }) : ''].filter(Boolean).join(' · ');
        return `<li class="sp-row"><span class="sp-name">${sw}${U.esc(a.name)}</span><b class="sp-usd">${U.esc(U.fmtUsd(a.usd))}</b>${sub ? `<span class="sp-detail">${U.esc(sub)}</span>` : ''}</li>`;
      })
      .join('');
    return (
      `<section class="hl-sec ab-card ab-spend" id="ag-spend">${head}${tools}${demo ? `<p class="hl-line sp-note">${U.esc(t('spend.exampleNote'))}</p>` : ''}${chart}` +
      `<ul class="sp-list" id="sp-services">${services}</ul>` +
      (agentRows ? `<h4 class="sp-h4">${U.esc(t('spend.byAgent'))}</h4><ul class="sp-list" id="sp-agents">${agentRows}</ul>` : '') +
      `</section>`
    );
  }

  /** El diálogo de las claves: abre con lo guardado (escondido) y guarda cada una donde va. */
  async function openSpendKeys() {
    if (!spendState.loaded) await loadSpendKeys();
    const k = spendState.keys;
    spendEl.anthropic.value = k.anthropic || '';
    spendEl.openai.value = k.openai || '';
    spendEl.openrouter.value = k.openrouter || '';
    spendEl.omnirouteUrl.value = k.omniroute?.url || '';
    spendEl.omniroute.value = k.omniroute?.key || '';
    spendEl.where.textContent = t(desktop ? 'spend.whereDesktop' : 'spend.whereWeb');
    spendEl.omnirouteUrl.setCustomValidity('');
    if (typeof spendEl.dialog.showModal === 'function') spendEl.dialog.showModal();
    else spendEl.dialog.setAttribute('open', '');
  }
  const closeSpendKeys = () => (typeof spendEl.dialog.close === 'function' ? spendEl.dialog.close() : spendEl.dialog.removeAttribute('open'));
  spendEl.form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const url = spendEl.omnirouteUrl.value.trim();
    if (url && !GB.spend.baseUrl(url)) {
      spendEl.omnirouteUrl.setCustomValidity(t('spend.badUrl'));
      spendEl.omnirouteUrl.reportValidity();
      return;
    }
    const keys = {
      anthropic: spendEl.anthropic.value.trim(),
      openai: spendEl.openai.value.trim(),
      openrouter: spendEl.openrouter.value.trim(),
      omniroute: { url, key: spendEl.omniroute.value.trim() },
    };
    for (const s of GB.spend.SERVICES) {
      const v = s === 'omniroute' ? (keys.omniroute.url ? JSON.stringify(keys.omniroute) : '') : keys[s];
      if (desktop) await desktop.setToken(v, s).catch((err) => console.error('No se pudo guardar la clave:', err));
      else U.secret.set('spend:' + s, s === 'omniroute' ? (keys.omniroute.url ? keys.omniroute : null) : v || null);
    }
    spendState.keys = keys;
    spendState.loaded = true;
    spendState.results = new Map();
    closeSpendKeys();
    if (agentsOn) {
      agentsHtml = '';
      renderAgents();
    }
    refreshSpend({ force: true });
  });
  spendEl.omnirouteUrl.addEventListener('input', () => spendEl.omnirouteUrl.setCustomValidity(''));
  $('#spend-cancel').addEventListener('click', closeSpendKeys);
  $('#spend-clear').addEventListener('click', () => {
    for (const f of [spendEl.anthropic, spendEl.openai, spendEl.openrouter, spendEl.omnirouteUrl, spendEl.omniroute]) f.value = '';
    spendEl.anthropic.focus();
  });
  // los controles de la tarjeta viven en el tablero, que se rehace: se escuchan desde él
  el.agentsBody.addEventListener('change', (e) => {
    if (e.target.id !== 'spend-days') return;
    spendDays = Number(e.target.value) === 7 ? 7 : 30;
    U.store.set('spendDays', spendDays === 30 ? null : spendDays);
    agentsHtml = '';
    renderAgents();
    refreshSpend({ force: true });
  });
  el.agentsBody.addEventListener('click', (e) => {
    if (e.target.closest('#spend-connect')) openSpendKeys();
  });

  /* ---------- bitácora en vivo: lo que hizo el repo desde la anterior, con su nota y sus hallazgos (ver bitacora.js) ---------- */
  const BIT_EVERY = 1500; // con el panel abierto, se rehace a lo más cada 1,5 s
  const BIT_CARD_EVERY = 2000; // la tarjeta del resumen, a lo más cada 2 s
  let initialBitacora = false; // ?bitacora=1: el panel se abre solo, con la primera historia del repo a la vista
  let bitCard = { at: 0, key: null, timer: 0 };
  let bitTimer = 0;
  let bitBody = ''; // el último HTML de las secciones: si no cambió, no se toca (ni el foco ni el desplazamiento)
  let bitUndo = null; // la bitácora recién cerrada, para deshacer: { key, n, title }
  let demoBitacoras = null; // la demo trae su historia ficticia; lo que se cierra en ella no se guarda
  const demoTitles = new Map();
  /** La bitácora no tiene sentido en la práctica de git ni en el ensayo de comandos. */
  const bitOn = (tab = active) => !!tab && !tab.source.data.repo.practice && !tab.source.data.repo.rehearsal;
  const bitDemo = (tab) => !!tab.source.data.repo.demo;
  function bitPrev(tab = active) {
    if (!tab) return [];
    if (bitDemo(tab)) return (demoBitacoras ||= GB.bitacora.demoHistory());
    return GB.bitacora.sanitize(U.store.get('bitacora:' + tab.key, []));
  }
  function bitSave(tab, list) {
    if (bitDemo(tab)) demoBitacoras = list;
    else U.store.set('bitacora:' + tab.key, list);
  }
  /** El título que se escribe para la bitácora en curso (vacío: el automático), por repo. */
  const bitDraft = (tab) => (bitDemo(tab) ? demoTitles.get(tab.key) || '' : U.store.get('bitacora-title:' + tab.key, ''));
  function setBitDraft(tab, v) {
    if (bitDemo(tab)) demoTitles.set(tab.key, v);
    else U.store.set('bitacora-title:' + tab.key, v || null);
  }
  function bitCompute(tab = active) {
    const data = tab.source.view ? tab.source.view() : tab.source.data;
    return GB.bitacora.compute(data, feed.items.filter((a) => a.repo === tab.key), { prev: bitPrev(tab), text: i18n.text });
  }
  let bitDay = null;
  /** Día y mes cortos ("18 oct.") en el idioma activo. */
  const bitShort = (ms) => {
    if (bitDay?.locale !== i18n.locale) bitDay = { locale: i18n.locale, f: new Intl.DateTimeFormat(i18n.locale, { day: 'numeric', month: 'short' }) };
    return bitDay.f.format(ms);
  };
  const bitFormat = (tab = active) => ({ t, esc: U.esc, num: U.fmtNum, short: bitShort, text: i18n.text, repo: nameOf(tab), title: bitDraft(tab).trim() });
  const bitTrend = (b) => (!b.trend ? t('bitacora.trend.first') : b.score.total > b.trend.prev ? t('bitacora.trend.up', { prev: b.trend.prev }) : b.score.total < b.trend.prev ? t('bitacora.trend.down', { prev: b.trend.prev }) : t('bitacora.trend.same', { n: b.trend.n }));

  /** La tarjeta del resumen: número, nota, si subió o bajó y cuántos hallazgos. Se recalcula a lo más cada 2 s. */
  function renderBitacoraCard(force = false) {
    const on = bitOn();
    el.stBit.hidden = !on;
    if (!on || !source?.data.loaded) return;
    const wait = !force && bitCard.key === active.key ? BIT_CARD_EVERY - (Date.now() - bitCard.at) : 0;
    if (wait > 0) {
      if (!bitCard.timer) bitCard.timer = setTimeout(() => ((bitCard.timer = 0), renderBitacoraCard()), wait);
      return;
    }
    clearTimeout(bitCard.timer);
    bitCard = { at: Date.now(), key: active.key, timer: 0 };
    const b = bitCompute();
    const d = b.trend ? b.score.total - b.trend.prev : 0;
    setText(el.stBitLabel, t('bitacora.card', { n: b.n }));
    setText(el.stBitScore, U.fmtNum(b.score.total));
    setText(el.stBitTrend, d ? `${d > 0 ? '▲' : '▼'}${U.fmtNum(Math.abs(d))}` : '');
    el.stBitTrend.className = `bt-trend${d > 0 ? ' up' : d < 0 ? ' down' : ''}`;
    setText(el.stBitSub, `${t('status.live')} · ${t('bitacora.cardFindings', { n: b.findings.length })}`);
    // el nombre es lo que se ve (número, nota, ▲2, hallazgos), para quien la maneja por voz (WCAG 2.5.3); la nota
    // explicada, de descripción
    setText(el.stBitDesc, t('bitacora.score', { score: b.score.total, trend: bitTrend(b) }));
  }

  /** El panel entero. Las secciones solo se reemplazan si cambiaron y nadie está parado con el foco en ellas. */
  function renderBitacora() {
    clearTimeout(bitTimer);
    bitTimer = 0;
    if (!el.bitacora.open || !bitOn()) return;
    const b = bitCompute();
    const f = bitFormat();
    const r = GB.bitacora.render(b, f);
    setText(el.btEyebrow, r.eyebrow);
    setText(el.btTitle, r.title);
    setText(el.btDek, r.dek);
    setText(el.btWindow, r.window);
    setText(el.btUpdated, t('bitacora.updated', { ago: U.timeAgo(active.updatedAt || Date.now()) }));
    if (document.activeElement !== el.btTitleInput) {
      el.btTitleInput.value = f.title;
      el.btTitleInput.dataset.key = active.key;
    }
    el.btTitleInput.placeholder = GB.bitacora.autoTitle(b, f);
    setText(el.btCloseBtn, t('bitacora.close', { n: b.n }));
    setText(el.btCloseHelp, t('bitacora.closeHelp', { next: b.n + 1 }));
    if (r.body !== bitBody) {
      if (el.btBody.contains(document.activeElement)) scheduleBitacora(); // se rehace cuando el foco salga
      else {
        el.btBody.innerHTML = r.body;
        bitBody = r.body;
      }
    }
  }
  function scheduleBitacora() {
    if (!bitTimer) bitTimer = setTimeout(renderBitacora, BIT_EVERY);
  }

  function openBitacora() {
    initialBitacora = false;
    if (!bitOn() || el.bitacora.open) return;
    bitBody = '';
    el.btOutText.textContent = '';
    el.btUndo.hidden = true;
    if (typeof el.bitacora.showModal === 'function') el.bitacora.showModal();
    else el.bitacora.setAttribute('open', '');
    renderBitacora();
  }
  function closeBitacora() {
    if (typeof el.bitacora.close === 'function') el.bitacora.close();
    else el.bitacora.removeAttribute('open');
  }
  el.stBit.addEventListener('click', openBitacora);
  $('#bitacora-close').addEventListener('click', closeBitacora);
  el.bitacora.addEventListener('close', () => {
    clearTimeout(bitTimer);
    bitTimer = 0;
  });
  // cada rama de un hallazgo o de lo grande lleva a ella en el grafo
  el.btBody.addEventListener('click', (ev) => {
    const go = ev.target.closest('[data-branch]');
    if (!go) return;
    closeBitacora();
    shownGraph().focusBranch(go.dataset.branch);
  });
  el.btBody.addEventListener('focusout', () => setTimeout(() => !el.btBody.contains(document.activeElement) && bitTimer && renderBitacora(), 0));
  el.btTitleInput.addEventListener('input', () => {
    if (!active || el.btTitleInput.dataset.key !== active.key) return;
    setBitDraft(active, el.btTitleInput.value);
    setText(el.btTitle, el.btTitleInput.value.trim() || el.btTitleInput.placeholder);
  });
  // ¿pasó un rato sin novedades? la línea de "actualizada hace…" igual avanza
  setInterval(() => el.bitacora.open && active && setText(el.btUpdated, t('bitacora.updated', { ago: U.timeAgo(active.updatedAt || Date.now()) })), 10000);

  /** Cerrar la bitácora: se guarda (en la demo, solo en memoria) y la siguiente empieza ahora. */
  el.btCloseBtn.addEventListener('click', () => {
    const tab = active;
    if (!bitOn(tab)) return;
    const b = bitCompute(tab);
    const title = bitDraft(tab).trim() || GB.bitacora.autoTitle(b, bitFormat(tab));
    bitSave(tab, GB.bitacora.append(bitPrev(tab), GB.bitacora.closeEntry(b, title)));
    setBitDraft(tab, '');
    el.btTitleInput.value = '';
    bitUndo = { key: tab.key, n: b.n, title };
    el.btOutText.textContent = t('bitacora.closed', { n: b.n, next: b.n + 1 });
    el.btUndo.hidden = false;
    renderBitacora();
    renderBitacoraCard(true);
  });
  el.btUndo.addEventListener('click', () => {
    const tab = active;
    if (!bitUndo || !tab || bitUndo.key !== tab.key) return;
    const list = bitPrev(tab);
    if (list[list.length - 1]?.n === bitUndo.n) {
      bitSave(tab, list.slice(0, -1));
      setBitDraft(tab, bitUndo.title);
    }
    bitUndo = null;
    el.btOutText.textContent = '';
    el.btUndo.hidden = true;
    el.btCloseBtn.focus();
    renderBitacora();
    renderBitacoraCard(true);
  });
  const bitFile = (ext) => GB.snapshot.fileName(active.demo ? 'demo' : active.key, { ext, kind: 'bitacora' });
  $('#bt-copy').addEventListener('click', async () => {
    const text = GB.bitacora.toMarkdown(bitCompute(), bitFormat());
    try {
      await navigator.clipboard.writeText(text);
      el.btOutText.textContent = t('digest.copied');
    } catch {
      GB.snapshot.download(new Blob([text], { type: 'text/markdown' }), bitFile('md')); // sin permiso del portapapeles, se guarda
    }
    el.btUndo.hidden = true;
  });
  $('#bt-save').addEventListener('click', () => GB.snapshot.download(new Blob([GB.bitacora.toMarkdown(bitCompute(), bitFormat())], { type: 'text/markdown' }), bitFile('md')));
  $('#bt-json').addEventListener('click', () => GB.snapshot.download(new Blob([JSON.stringify(GB.bitacora.toEstado(bitCompute(), bitFormat()), null, 2) + '\n'], { type: 'application/json' }), bitFile('json')));

  /* ---------- el prompt del loop autónomo: para que Claude Code desarrolle el repo solo (ver loopprompt.js) ---------- */
  const lp = { dialog: $('#loop-prompt'), repo: $('#lp-repo'), lang: $('#lp-lang'), integration: $('#lp-integration'), release: $('#lp-release'), goal: $('#lp-goal'), text: $('#lp-text'), size: $('#lp-size'), out: $('#lp-out') };
  const LP_FIELDS = ['repo', 'integration', 'release', 'goal'];
  let lpTab = null; // el repo para el que se abrió: lo escrito se guarda para él (en la demo, no se guarda)
  const lpRead = () => ({ repo: lp.repo.value, integration: lp.integration.value, release: lp.release.value, goal: lp.goal.value, lang: lp.lang.value });
  function lpRender() {
    const text = GB.loopPrompt.build(lpRead());
    lp.text.value = text; // como valor, no como texto del nodo: el prompt nombra cosas como {n} que no son claves
    lp.size.textContent = t('loopPrompt.chars', { n: text.length });
    return text;
  }
  function openLoopPrompt() {
    if (!active) return;
    lpTab = active;
    const repo = active.source.data.repo;
    const saved = active.demo ? {} : U.store.get('loopPrompt:' + active.key, {});
    const v = { repo: active.demo ? '' : nameOf(active), integration: repo.defaultBranch || 'main', release: '', goal: '', lang: i18n.locale === 'es' ? 'es' : 'en', ...saved };
    for (const k of LP_FIELDS) lp[k].value = typeof v[k] === 'string' ? v[k] : '';
    lp.lang.value = GB.loopPrompt.LANGS.includes(v.lang) ? v.lang : 'en';
    lp.out.textContent = '';
    lpRender();
    if (typeof lp.dialog.showModal === 'function') lp.dialog.showModal();
    else lp.dialog.setAttribute('open', '');
  }
  function closeLoopPrompt() {
    if (typeof lp.dialog.close === 'function') lp.dialog.close();
    else lp.dialog.removeAttribute('open');
  }
  $('#loop-btn').addEventListener('click', openLoopPrompt);

  // el menú «Más» (pedido GraphBranch#435): un <details> con lo secundario de la barra, cada acción con su nombre.
  // Se cierra al elegir una acción, con Esc o con un clic afuera. Al elegir, el foco vuelve a «Más» (su botón ya no
  // se ve): enseguida, si la acción no abrió un diálogo, o cuando este se cierra (el navegador lo devolvería al botón
  // escondido, y caería en <body>).
  {
    const more = $('#more-menu');
    const summary = $('#more-btn');
    const close = (focus) => {
      if (!more.open) return;
      more.open = false;
      if (focus) summary.focus({ preventScroll: true });
    };
    // en una barra angosta «Más» puede quedar al principio de su fila y el panel, alineado a su final, salirse de
    // la pantalla: al abrirlo se corre lo justo para que entre (con transform, igual en los dos sentidos de escritura)
    const panel = $('#more-panel');
    more.addEventListener('toggle', () => {
      panel.style.transform = '';
      if (!more.open) return;
      const r = panel.getBoundingClientRect();
      const dx = Math.max(0, 8 - r.left) - Math.max(0, r.right - (innerWidth - 8));
      if (dx) panel.style.transform = `translateX(${Math.round(dx)}px)`;
    });
    let volver = false;
    $('#more-panel').addEventListener('click', (e) => {
      if (!more.open || !e.target.closest('button')) return; // la paleta de comandos los pulsa con el menú cerrado
      // los oyentes del botón ya corrieron (el clic llega aquí al subir): si abrió un diálogo, ya está abierto
      volver = !!document.querySelector('dialog[open]');
      close(false);
      const a = document.activeElement;
      if (!volver && (!a || a === document.body || more.contains(a))) summary.focus({ preventScroll: true });
    });
    for (const d of document.querySelectorAll('dialog')) {
      d.addEventListener('close', () => {
        if (!volver) return;
        volver = false;
        // el foco queda en <body>, en el diálogo ya cerrado o en el botón escondido del menú: se lleva a «Más»
        const a = document.activeElement;
        if (!a || a === document.body || a.closest('dialog:not([open])') || more.contains(a)) summary.focus({ preventScroll: true });
      });
    }
    document.addEventListener('pointerdown', (e) => {
      if (more.open && !more.contains(e.target) && !e.target.closest?.('dialog')) close(false);
    }, true);
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !more.open || document.querySelector('dialog[open]')) return;
      const inside = more.contains(document.activeElement);
      close(inside);
      if (inside) e.preventDefault();
    });
  }
  $('#bt-loop').addEventListener('click', () => {
    closeBitacora();
    openLoopPrompt();
  });
  $('#lp-close').addEventListener('click', closeLoopPrompt);
  for (const k of [...LP_FIELDS, 'lang'])
    lp[k].addEventListener('input', () => {
      lpRender();
      lp.out.textContent = '';
      if (lpTab && !lpTab.demo) U.store.set('loopPrompt:' + lpTab.key, lpRead());
    });
  $('#lp-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const text = lpRender();
    try {
      await navigator.clipboard.writeText(text);
      lp.out.textContent = t('digest.copied');
    } catch {
      lp.text.focus();
      lp.text.select(); // sin permiso del portapapeles: queda seleccionado para copiar a mano
    }
  });
  $('#lp-save').addEventListener('click', () => GB.snapshot.download(new Blob([lpRender()], { type: 'text/markdown' }), GB.snapshot.fileName(lp.repo.value.trim() || 'loop', { ext: 'md', kind: 'loop' })));

  /* ---------- vista de texto: el árbol de ramas y commits para teclado y lector de pantalla (ver textview.js) ---------- */
  function closeTextview() {
    if (typeof el.textview.close === 'function') el.textview.close();
    else el.textview.removeAttribute('open');
  }
  const textview = GB.textview.mount(el.textviewBody, {
    filterInput: el.textviewFilter,
    live: el.textviewLive,
    scopeEl: $('#textview-scope'),
    showAllEl: $('#textview-showall'),
    text: (k, p) => t(k, p),
    ago: (ms) => U.timeAgo(ms),
    num: (n) => U.fmtNum(n),
    canHide: () => !allOn, // en la vista conjunta no se ocultan ramas (como en el grafo)
    onView: (name, how) => {
      onBranchView(name, how);
      textview.update(textTree(viewOf(source.view ? source.view() : source.data).data), textScope());
      textview.say(GB.textview.viewNote(how, name, branchView.solo, t));
    },
    onReset: () => {
      setBranchView({ hidden: [], solo: '', folded: branchView.folded });
      textview.update(textTree(viewOf(source.view ? source.view() : source.data).data), textScope());
      textview.say(GB.textview.viewNote('all', '', '', t));
    },
    onGo: ({ branch, sha }) => {
      closeTextview();
      if (sha && shownGraph().focusSha) shownGraph().focusSha(sha);
      else shownGraph().focusBranch(branch);
    },
  });
  /** El árbol de `data` con los filtros de ruta y los releases que el feed dice de este repo. */
  const textTree = (data) => GB.textview.build(data, { withForks: showForks, pullsKnown: GB.textview.pullsComplete(source?.data), paths: pathShas, releases: GB.textview.releaseMarks(feed.items.filter((a) => a.repo === active?.key)), fresh: GB.textview.freshBranches(feed.items.filter((a) => a.repo === active?.key)) });
  /** El árbol con los filtros del grafo (autor y ruta) y una nota que los dice, también para el lector de pantalla. */
  function textScope() {
    const v = viewOf(source.view ? source.view() : source.data);
    const name = authorFilter && (GB.search.authors(source.data).find((a) => a.key === authorFilter)?.name || authorFilter);
    return authorFilter || pathShas || lessBranches() || firstParentOn ? { author: name, shown: v.shown, total: v.total, branches: lessBranches() ? { shown: v.shown, total: v.total } : null, path: pathShas ? pathText : '', count: pathShas ? pathShas.size : 0 } : null;
  }
  function openTextview() {
    textview.render(textTree(viewOf(source.view ? source.view() : source.data).data), textScope());
  }
  function showTextview() {
    openTextview();
    $('#textview-csv-note').textContent = '';
    $('#textview-csv').disabled = $('#textview-dot').disabled = !source.data.commits.size;
    if (typeof el.textview.showModal === 'function') el.textview.showModal();
    else el.textview.setAttribute('open', '');
    el.textviewBody.querySelector('[tabindex="0"]')?.focus();
  }
  $('#textview-btn').addEventListener('click', showTextview);
  /** Los commits cargados en un .csv (js/csv.js), con los filtros del grafo: los mismos que dice la nota de esta vista. */
  $('#textview-csv').addEventListener('click', () => {
    if (!active || !source) return;
    const { text, count } = GB.csv.commits(viewOf(source.view ? source.view() : source.data).data, { paths: pathText && !pathShas ? new Set() : pathShas }); // una ruta que ningún commit toca no es «sin filtro»
    const file = GB.snapshot.fileName(active.demo ? 'demo' : nameOf(active), { ext: 'csv', kind: 'commits' });
    GB.snapshot.download(new Blob([text], { type: 'text/csv;charset=utf-8' }), file);
    const note = t('textview.csvDone', { n: U.fmtNum(count), file });
    if (el.textview.open) $('#textview-csv-note').textContent = note;
    else snapNote(note); // desde la paleta de comandos, sin la vista abierta
  });
  /** Lo mismo como grafo de Graphviz (js/mermaid.js, ítem 358), para dibujarlo o analizarlo fuera de aquí. */
  $('#textview-dot').addEventListener('click', () => {
    if (!active || !source) return;
    const { text } = GB.mermaid.dot(viewOf(source.view ? source.view() : source.data).data);
    const file = GB.snapshot.fileName(active.demo ? 'demo' : nameOf(active), { ext: 'gv', kind: 'graphviz' });
    GB.snapshot.download(new Blob([text], { type: 'text/vnd.graphviz;charset=utf-8' }), file);
    const note = t('health.saved', { file });
    if (el.textview.open) $('#textview-csv-note').textContent = note;
    else snapNote(note);
  });
  let initialCommit = ''; // ?commit=<sha>: ese commit a la vista y con su ficha abierta, una vez
  let commitTab = ''; // la pestaña del repo de ese enlace: en otra no se busca
  /** Lleva al commit que pide la URL. Si no está dibujado, espera a las ramas que faltan traer; después lo dice. Sale de la
      vista conjunta o de la de agentes sin cambiar la que se recuerda, y no le quita el foco a quien ya está en otra cosa. */
  function startUrlCommit() {
    if ((commitTab && active.key !== commitTab) || replay.active) return;
    const sha = GB.search.bySha(graph.nodes.keys(), initialCommit);
    if (!sha && source.more) return;
    if (sha) {
      const redraw = allOn; // en la vista conjunta el grafo se dibuja sin las acciones de su ficha
      if (allOn) setAll(false, { save: false });
      if (agentsOn) setAgentsView(false, { save: false });
      if (redraw) drawGraph(false, true);
      graph.focusSha(sha);
      graph.showTip(sha, true);
      if (!document.activeElement || document.activeElement === document.body) GB.graphShared.focusTip(graph);
    } else feed.toast({ kind: 'other', title: i18n.msg('commit.notInView', { sha: initialCommit.slice(0, 7) }), time: Date.now() });
    initialCommit = '';
  }
  let initialPr = 0; // ?pr=N: la vista de ese pull request (descripción y comentarios) al abrir, una vez
  /** La vista del PR que pide la URL: una consulta (`prDetail`), en un diálogo; sin soporte de la fuente, no abre nada. */
  async function startUrlPr() {
    const n = initialPr;
    const src = source;
    initialPr = 0;
    if (!n || !src.prDetail) return;
    el.prviewTitle.textContent = t('prview.title', { n });
    el.prviewBody.textContent = t('prview.busy');
    if (typeof el.prview.showModal === 'function') el.prview.showModal();
    else el.prview.setAttribute('open', '');
    el.prviewBody.focus();
    try {
      const d = await src.prDetail(n);
      if (src !== source || !el.prview.open) return;
      el.prviewBody.innerHTML = GB.graphShared.prBodyHTML(d || {});
    } catch {
      el.prviewBody.textContent = t('prview.fail');
    }
  }
  $('#prview-close').addEventListener('click', () => {
    if (typeof el.prview.close === 'function') el.prview.close();
    else el.prview.removeAttribute('open');
  });

  /* ---------- el mapa del cambio de una rama (ver changemap.js) ---------- */

  /** Contra qué se compara una rama: la base de su PR abierto o, sin PR, la rama por defecto. */
  const mapBase = (tab, name) => prsByBranch(tab.source.data).get(name)?.base || tab.source.data.repo.defaultBranch;
  const MAPS = 20; // mapas que se recuerdan: el de dos puntas no cambia nunca
  const maps = new Map();
  let mapAsk = 0; // el último pedido: la respuesta de uno anterior no pisa la vista
  /** Abre el mapa de una rama del repo a la vista. Dos consultas por archivo que el mapa sabe leer: con la cuota justa (sin
      token), hasta 10 archivos en vez de 40. */
  async function openMap(name) {
    const src = source;
    const base = mapBase(active, name);
    if (!src.givesMap?.(name, base)) return;
    const ask = ++mapAsk;
    const now = () => ask === mapAsk && src === source && el.changemap.open;
    el.changemapTitle.textContent = t('map.title', { branch: name });
    el.changemapBody.textContent = t('map.busy');
    if (!el.changemap.open) el.changemap.showModal();
    el.changemapBody.focus();
    const max = src.diffCheap?.() ? 40 : 10;
    const { branches } = src.data;
    const key = [active.key, branches.get(base)?.sha || base, branches.get(name).sha, max].join(' ');
    try {
      let map = maps.get(key);
      if (!map) {
        map = await GB.changemap.build(await src.changeFiles(name, base), (ref, path) => src.changeText(ref, path), { max, wanted: now });
        // uno al que le faltó algo se vuelve a pedir la próxima vez, y uno frente a una base cuya punta no se conoce también
        if (!map.partial && branches.has(base)) maps.set(key, map);
        if (maps.size > MAPS) maps.delete(maps.keys().next().value);
      }
      if (now()) el.changemapBody.innerHTML = GB.changemap.html(map, { base, text: t, esc: U.esc, num: U.fmtNum });
    } catch {
      if (now()) el.changemapBody.textContent = t('map.fail');
    }
  }
  $('#changemap-close').addEventListener('click', () => el.changemap.close());
  let initialText = false; // ?vista=texto: se abre una vez, con ?path= y ?q= aplicados a la vista
  /** La vista de texto que pide la URL: espera al filtro por ruta, lo abre y escribe el ?q= en su filtro de ramas. */
  async function startUrlText() {
    const q = initialQuery;
    const path = initialPath;
    initialText = false;
    initialQuery = '';
    initialPath = '';
    if (path) {
      pathEl.input.value = path;
      await applyPathFilter();
    }
    showTextview();
    if (q) textview.setFilter(q);
  }
  $('#textview-close').addEventListener('click', closeTextview);

  /* ---------- el tablero de un GitHub Project: ?project=dueño/N (ver project.js), de solo lectura ---------- */
  let wantProject = null; // { owner, number } de la URL: sin él, ni botón ni consulta
  let initialProject = false; // se abre solo una vez, en cuanto el repo a la vista tiene grafo
  el.project = $('#project');
  el.projectBody = $('#project-body');
  el.projectBtn = $('#project-btn');
  function closeProject() {
    if (typeof el.project.close === 'function') el.project.close();
    else el.project.removeAttribute('open');
  }
  /** Una línea de aviso del tablero (sin project que mostrar, o una nota sobre el que se muestra). */
  const pjNote = (id, key, params) => `<p class="hl-none" id="pj-${id}">${U.esc(t(key, params))}</p>`;
  function renderProject() {
    const want = wantProject;
    const d = source?.data?.project;
    const key = want ? want.owner.toLowerCase() + '/' + want.number : '';
    let html;
    if (!want) html = '';
    else if (!source?.syncProject) html = pjNote('unsupported', 'project.unsupported');
    else if (!d || d.key !== key) html = pjNote('busy', 'project.busy');
    else if (d.state !== 'ok') html = pjNote(d.state, { notoken: 'project.notoken', scope: 'project.scope', denied: 'project.denied', none: 'project.none' }[d.state] || 'project.error');
    else {
      const loaded = source.data.branches;
      const item = (it, i, c) => {
        const ref = it.number ? '#' + it.number : '';
        const kind = it.kind === 'pr' ? t('project.pr') : it.kind === 'issue' ? t('project.issue') : t('project.draft');
        const meta = [kind + (ref ? ' ' + ref : ''), it.repo && it.repo.toLowerCase() !== (source.data.repo.owner + '/' + source.data.repo.name).toLowerCase() ? '\u2068' + it.repo + '\u2069' : '', it.draft ? t('project.prDraft') : '', it.state === 'closed' || it.state === 'merged' ? t('project.' + it.state) : ''].filter(Boolean).join(' · ');
        const main = `<span class="hl-main"><bdi>${U.esc(it.title || ref || '—')}</bdi></span><span class="hl-aside">${U.esc(meta)}</span>`;
        const row = it.url ? `<a class="hl-row" href="${U.esc(U.safeUrl(it.url))}" target="_blank" rel="noopener noreferrer">${main}</a>` : `<span class="hl-row">${main}</span>`;
        const go = it.branch && loaded?.has(it.branch) ? `<button type="button" class="btn pj-go" data-col="${c}" data-go="${i}">${U.esc(t('project.goBranch', { branch: '\u2068' + it.branch + '\u2069' }))}</button>` : '';
        return `<li class="pj-item">${row}${go}</li>`;
      };
      const cols = d.columns
        .map((col, c) => {
          const name = col.none ? t('project.noStatus') : col.name;
          const id = 'pj-col-' + c;
          return `<section class="pj-col" aria-labelledby="${id}"><h3 id="${id}">${U.esc(name)} <span class="hl-n">${U.fmtNum(col.items.length)}</span></h3>${col.items.length ? `<ul class="hl-list">${col.items.map((it, i) => item(it, i, c)).join('')}</ul>` : `<p class="hl-none">${U.esc(t('project.empty'))}</p>`}</section>`;
        })
        .join('');
      const head = `<p class="hl-line pj-name" id="pj-name">${d.url ? `<a href="${U.esc(U.safeUrl(d.url))}" target="_blank" rel="noopener noreferrer">${U.esc(d.title || key)}</a>` : U.esc(d.title || key)} <span class="hl-n">${U.fmtNum(d.total)}${d.more ? '+' : ''}</span></p>`;
      html =
        head +
        (d.redacted ? pjNote('redacted', 'project.redacted', { n: U.fmtNum(d.redacted) }) : '') +
        (d.more ? pjNote('more', 'project.more', { n: U.fmtNum(GB.project.PAGE) }) : '') +
        (d.columns.length ? `<div class="pj-cols">${cols}</div>` : pjNote('empty', 'project.emptyBoard'));
    }
    el.projectBody.innerHTML = html;
    el.projectBody.querySelectorAll('.pj-go').forEach((b) =>
      b.addEventListener('click', () => {
        const it = d.columns[Number(b.dataset.col)]?.items[Number(b.dataset.go)];
        if (!it?.branch) return;
        closeProject();
        shownGraph().focusBranch(it.branch);
      }),
    );
  }
  /** Abre el tablero del project de la URL y lo pide a la fuente (una consulta, con token; la demo lo fabrica). */
  function openProject() {
    initialProject = false;
    if (!wantProject) return;
    renderProject();
    const asked = source;
    if (asked?.syncProject)
      asked.syncProject(wantProject.owner, wantProject.number).then(
        (ran) => ran && source === asked && el.project.open && renderProject(),
        () => source === asked && el.project.open && !source.data.project && (el.projectBody.innerHTML = pjNote('error', 'project.error')), // la cuota o un corte: lo dice en vez de quedar «cargando»
      );
    if (!el.project.open) {
      if (typeof el.project.showModal === 'function') el.project.showModal();
      else el.project.setAttribute('open', '');
    }
  }
  el.projectBtn.addEventListener('click', openProject);
  $('#project-close').addEventListener('click', closeProject);

  /* ---------- clonar el repo a la vista o abrirlo en otro programa (ver clone.js) ---------- */
  const cl = { dialog: $('#clone'), btn: $('#clone-btn'), out: $('#cl-out'), apps: $('#cl-apps') };
  function openClone() {
    const url = GB.clone.urlOf(source);
    if (!url) return;
    $('#cl-url').value = url;
    $('#cl-cmd').value = GB.clone.command(url);
    // un repo enorme (ítem 337): además, el clon que trae la historia y baja cada archivo cuando hace falta
    const partial = GB.clone.partialOf(source);
    const size = partial && GB.allspace.sizeParts(source.data.repo.sizeKB);
    $('#cl-partial-row').hidden = !partial;
    $('#cl-partial').value = partial;
    $('#cl-partial-help').textContent = partial ? t('clone.partialHelp', { size: size ? i18n.fmtUnit(size[0], size[1]) : '' }) : '';
    // en el marco de un anfitrión, un enlace a otro programa no puede salir: quedan la dirección y el comando
    cl.apps.hidden = !!HOST;
    $('#cl-links').replaceChildren(
      ...GB.clone.apps(url).map(({ id, name, href }) => Object.assign(document.createElement('a'), { className: 'btn', id: 'cl-' + id, rel: 'noopener noreferrer', textContent: name, href })),
    );
    cl.out.textContent = '';
    if (typeof cl.dialog.showModal === 'function') cl.dialog.showModal();
    else cl.dialog.setAttribute('open', '');
  }
  function closeClone() {
    if (typeof cl.dialog.close === 'function') cl.dialog.close();
    else cl.dialog.removeAttribute('open');
  }
  cl.btn.addEventListener('click', openClone);
  $('#clone-close').addEventListener('click', closeClone);

  /* ---------- el código QR del repo a la vista (ver qr.js) ---------- */
  const qrDialog = $('#qr');
  // la hoja de compartir del equipo (ítem 325): solo donde el navegador la trae y acepta un enlace
  const shareData = () => ({ title: `${$('#qr-name').textContent} · GraphBranch`, url: $('#qr-url').value });
  const canShare = (data) => typeof navigator.share === 'function' && (typeof navigator.canShare !== 'function' || navigator.canShare(data));
  $('#qr-share').addEventListener('click', async () => {
    $('#qr-out').textContent = '';
    const data = shareData();
    try {
      await navigator.share(data);
    } catch (e) {
      // cerrar la hoja (AbortError) o pulsar otra vez con ella abierta (InvalidStateError) no es un fallo; el de otro repo no se dice en este
      if (!['AbortError', 'InvalidStateError'].includes(e?.name) && $('#qr-url').value === data.url) $('#qr-out').textContent = t('qr.shareFail');
    }
  });
  $('#qr-btn').addEventListener('click', () => {
    const url = active && repoLink(active);
    const m = url && GB.qr.matrix(url);
    if (!m) return;
    const size = m.length + 8; // el margen claro que pide la norma: 4 módulos por lado
    $('#qr-code').setAttribute('viewBox', `0 0 ${size} ${size}`);
    $('#qr-code path').setAttribute('d', GB.qr.path(m));
    $('#qr-url').value = url;
    $('#qr-badge').value = GB.qr.badge(url);
    $('#qr-name').textContent = nameOf(active); // en la vista conjunta no se ve cuál está activo
    $('#qr-out').textContent = '';
    $('#qr-share').hidden = !canShare(shareData());
    if (typeof qrDialog.showModal === 'function') qrDialog.showModal();
    else qrDialog.setAttribute('open', '');
  });
  $('#qr-close').addEventListener('click', () => (typeof qrDialog.close === 'function' ? qrDialog.close() : qrDialog.removeAttribute('open')));

  // los botones de copiar de los dos diálogos: el campo que nombra `data-copy`, y el aviso en el suyo
  const copyFrom = (out) => async (ev) => {
    const b = ev.target.closest('.cl-copy');
    if (!b) return;
    const input = $('#' + b.dataset.copy);
    out.textContent = '';
    try {
      await navigator.clipboard.writeText(input.value);
      out.textContent = t('digest.copied');
    } catch {
      input.focus();
      input.select(); // sin permiso del portapapeles: queda seleccionado para copiar a mano, y se dice
      out.textContent = t('clone.copyFail');
    }
  };
  cl.dialog.addEventListener('click', copyFrom(cl.out));
  qrDialog.addEventListener('click', copyFrom($('#qr-out')));

  /* ---------- constelación: cada repo seguido, una galaxia (ver constellation.js) ---------- */
  const constellation = GB.constellation.mount($('#constellation-body'), {
    text: t,
    fmt: U.fmtNum,
    ago: (ms) => U.timeAgo(ms),
    select: $('#constellation-order'),
    status: $('#constellation-status'),
    plazo: { field: $('#constellation-due-field'), input: $('#constellation-due'), count: $('#constellation-late') },
    onGo(key) {
      const tab = tabs.find((x) => x.key === key);
      const ghost = !tab && constellationGhosts.get(key);
      if (typeof el.constellation.close === 'function') el.constellation.close();
      else el.constellation.removeAttribute('open');
      if (tab) showTab(tab);
      else if (ghost) openGhost(ghost);
    },
  });
  /** Las galaxias tenues de la última vez que se abrió la constelación (clave -> repo), para abrir la elegida. */
  let constellationGhosts = new Map();
  /** Un repo de una organización seguida que no tenía pestaña: se abre en una, si queda lugar (como al escribirlo). */
  function openGhost(ghost) {
    const open = tabs.find((x) => x.key === ghost.key); // se abrió por otro lado mientras la constelación estaba abierta
    if (open) return showTab(open);
    if (realTabs().length >= MAX_REPOS) return repoNote(t('repo.limit'));
    resume();
    const tab = addTab(sourceFor({ owner: ghost.owner, name: ghost.repo }));
    startTab(tab);
    repoNote('');
    showTab(tab);
  }
  el.constellation = $('#constellation');
  try {
    // ?order=activity|prs|issues|stars|forks|new|release|name: la constelación abre ya ordenada (sin anunciarlo: no la pidió nadie con el selector)
    const order = GB.constellation.orderParam(new URLSearchParams(location.search));
    if (order) constellation.setOrder(order, false);
    // ?constellation=texto: solo los repos cuyo nombre lo contiene
    constellation.setFilter(GB.constellation.filterParam(new URLSearchParams(location.search)));
    // ?recent=30: solo los repos con algún commit en los últimos 30 días
    constellation.setRecent(GB.constellation.recentParam(new URLSearchParams(location.search)));
    // ?plazo=2026-01-15: con una tarea de GitHub Classroom seguida, marca las entregas con push después de ese día
    constellation.setDue(GB.constellation.dueParam(new URLSearchParams(location.search)) || '');
  } catch {
    /* sin query string */
  }
  /** Fecha (ms) del commit más reciente cargado, o `null` si aún no hay ninguno. */
  function lastCommitAt(data) {
    let last = null;
    for (const c of data.commits?.values() || []) if (Number.isFinite(c.date) && (last === null || c.date > last)) last = c.date;
    return last;
  }
  /** Dibuja la constelación con lo ya cargado: las pestañas y los repos sin pestaña de las listas ya pedidas. */
  function drawConstellation() {
    // las listas de más de 100 repos, en páginas (`curso/tarea-1-* 2`): cada una es una lista para ghostItems y submissions
    const pages = (keys) => Object.fromEntries(keys.flatMap((k) => GB.constellation.pagesOf(ownerLists[k]).map((l, i) => [`${k} ${i + 1}`, l])));
    const lists = pages(Object.keys(ownerLists));
    // los repos sin pestaña de las organizaciones seguidas, de su lista ya pedida: ninguna consulta nueva
    const ghosts = GB.constellation.ghostItems(lists, tabs.filter((x) => x.source).map((x) => x.key), keyOf);
    constellationGhosts = new Map(ghosts.map((g) => [g.key, g]));
    // las entregas de las tareas seguidas (org:curso/tarea-1-*), con el último push de esa misma lista: el plazo las mide
    const tasks = pages(Object.keys(ownerLists).filter((k) => U.parseOwner('@' + k)?.prefix));
    const subs = GB.constellation.submissions(tasks, keyOf);
    const pushes = GB.constellation.submissions(lists, keyOf); // el último push de los que están en alguna lista ya pedida
    const asSub = (it) => (subs.has(it.key) ? { ...it, sub: true, pushed: subs.get(it.key) } : pushes.has(it.key) ? { ...it, pushed: pushes.get(it.key) } : it);
    constellation.render(
      tabs
        .filter((x) => x.source)
        .map((x) => ({
          key: x.key,
          name: nameOf(x),
          url: x.source.data.repo?.url,
          commits: x.source.data.commits?.size || 0,
          last: lastCommitAt(x.source.data),
          branches: x.source.data.branches?.size || 0,
          loaded: !!x.source.data.loaded,
          prs: GB.constellation.openPrs(x.source.data).n,
          prsPartial: GB.constellation.openPrs(x.source.data).partial,
          issues: GB.constellation.openIssues(x.source.data),
          stars: GB.constellation.starsOf(x.source.data),
          forks: GB.constellation.forksOf(x.source.data),
          fresh: GB.constellation.newBranches(feed.items.filter((a) => a.repo === x.key), Date.now()),
          release: GB.digest.pending(x.source.data), // lo que falta publicar (ítem 303), con lo ya cargado
          state: x.status?.state || 'loading',
          unread: x.unread,
          active: x === active,
        }))
        .concat(ghosts)
        .map(asSub),
    );
    $('#constellation-csv').disabled = !constellation.rows().items.length;
    $('#constellation-opml').disabled = !realTabs().length;
    $('#constellation-csv-out').textContent = '';
    drawMore();
  }
  /** Un botón por cada organización (o tarea) seguida cuya lista tiene más páginas: trae la siguiente. */
  function drawMore() {
    const box = $('#constellation-more');
    const had = document.activeElement?.closest?.('#constellation-more') ? document.activeElement.dataset.owner : null;
    const keys = Object.keys(ownerMore).filter((k) => ownerMore[k].next);
    box.hidden = !keys.length;
    box.replaceChildren(
      ...keys.map((k) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn btn-ghost';
        b.dataset.owner = k;
        b.textContent = t('constellation.more', { owner: iso(k) });
        b.addEventListener('click', () => moreOf(k, b));
        return b;
      }),
    );
    if (had) [...box.children].find((b) => b.dataset.owner === had)?.focus();
  }
  /** La página siguiente de la lista de `key` (100 más, una consulta): sus repos son galaxias tenues, sin cargar nada
      de cada uno, y quedan vistos, así la renovación no los abre como repos nuevos. */
  async function moreOf(key, btn) {
    const more = ownerMore[key];
    if (!more?.next || btn.getAttribute('aria-busy') === 'true') return;
    const { owner, prefix = '' } = U.parseOwner('@' + key);
    const out = $('#constellation-more-out');
    out.textContent = '';
    btn.setAttribute('aria-busy', 'true'); // sin `disabled`: el foco se queda en él
    let list;
    try {
      list = await GB.GitHubSource.ownerRepos(owner, { token: GB.GitHubSource.tokenFor(owner, settings.token, settings.accounts), apiUrl: API_URL, prefix, next: more.next });
    } catch (err) {
      out.textContent = i18n.text(err.msg || err.message);
      return;
    } finally {
      btn.removeAttribute('aria-busy');
    }
    if (ownerMore[key] !== more) return; // se dejó de seguir mientras llegaba
    const before = new Set((ownerLists[key] || []).map((p) => p.name));
    const fresh = list.filter((p) => !before.has(p.name));
    ownerLists[key] = GB.constellation.mergeList(ownerLists[key] || [], list);
    more.next = list.next || '';
    more.deep = true;
    followedOwners[key] = [...new Set([...(followedOwners[key] || []), ...fresh.map((p) => p.name)])].slice(0, OWNER_SEEN_MAX);
    saveOwners();
    if (!el.constellation.hasAttribute('open')) return; // se cerró mientras llegaba: al abrirla estarán
    const mine = document.activeElement === btn;
    drawConstellation();
    out.textContent = t('constellation.moreDone', { n: U.fmtNum(fresh.length), owner: iso(key) });
    // sin más páginas el botón ya no está: el foco sigue en lo que trajo
    if (mine && !more.next) {
      const first = fresh.map((p) => keyOf(p)).find((k) => constellationGhosts.has(k));
      ([...$('#constellation-body').children].find((g) => g.dataset.key === first) || $('#constellation-close')).focus();
    }
  }
  $('#constellation-btn').addEventListener('click', () => {
    $('#constellation-more-out').textContent = '';
    drawConstellation();
    if (typeof el.constellation.showModal === 'function') el.constellation.showModal();
    else el.constellation.setAttribute('open', '');
    ($('#constellation-body .cs-gx[aria-current]') || $('#constellation-body .cs-gx'))?.focus();
  });
  // los repos que se ven, en su orden, en un .csv (js/csv.js): sin consultas
  $('#constellation-csv').addEventListener('click', () => {
    const { items, late } = constellation.rows();
    const { text, count } = GB.csv.repos(items, { late });
    const file = GB.snapshot.fileName('repos', { ext: 'csv' });
    GB.snapshot.download(new Blob([text], { type: 'text/csv;charset=utf-8' }), file);
    $('#constellation-csv-out').textContent = t('constellation.csvDone', { n: U.fmtNum(count), file });
  });
  // los releases de los repos seguidos, para un lector de noticias (js/opml.js, ítem 316): sin consultas
  $('#constellation-opml').addEventListener('click', () => {
    const list = realTabs().map((x) => ({ name: savedName(x), url: x.source.data?.repo?.url, host: x.source.host, private: x.source.data?.repo?.private }));
    const { text, count, left } = GB.opml.releases(list, 'GraphBranch: releases');
    const file = GB.snapshot.fileName('releases', { ext: 'opml' });
    if (count) GB.snapshot.download(new Blob([text], { type: 'text/x-opml;charset=utf-8' }), file);
    $('#constellation-csv-out').textContent = [count ? t('constellation.csvDone', { n: U.fmtNum(count), file }) : '', left ? t('constellation.opmlLeft', { n: U.fmtNum(left) }) : ''].filter(Boolean).join(' ');
  });
  $('#constellation-close').addEventListener('click', () => el.constellation.close?.() ?? el.constellation.removeAttribute('open'));

  /* ---------- búsqueda de commits por mensaje, SHA o autor (ver search.js) ---------- */
  function closeSearch() {
    if (typeof el.search.close === 'function') el.search.close();
    else el.search.removeAttribute('open');
  }
  const search = GB.search.mount(
    { input: $('#search-input'), select: $('#search-author'), list: $('#search-list'), status: $('#search-status') },
    {
      text: (k, p) => t(k, p),
      ago: (ms) => U.timeAgo(ms),
      data: () => source.data,
      onGo: (sha) => {
        closeSearch();
        shownGraph().focusSha?.(sha);
      },
    }
  );
  function openSearch() {
    search.open();
    fillGraphAuthor();
    if (typeof el.search.showModal === 'function') el.search.showModal();
    else el.search.setAttribute('open', '');
    $('#search-input').focus();
  }
  $('#search-btn').addEventListener('click', openSearch);

  /* ---------- paleta de comandos, Ctrl+K (ver cmdk.js) ---------- */
  if (!EMBED) {
    const cmdBtn = (a) => $(a.btn);
    const palette = GB.cmdk.mount(
      { dialog: $('#cmdk'), input: $('#cmdk-input'), list: $('#cmdk-list'), status: $('#cmdk-status') },
      {
        text: (k, p) => t(k, p),
        available: (a) => {
          const b = cmdBtn(a);
          // plegar el panel de actividad solo tiene sentido con el panel al lado del grafo (en una columna va debajo)
          if (a.id === 'feedFold' && !matchMedia('(min-width: 861px)').matches) return false;
          // los commits en .csv son de un repo: no en la vista de todos, ni antes de que cargue
          if (a.id === 'csv') return !allOn && !!source?.data.commits.size;
          // guardar la imagen o el SVG, solo con el grafo a la vista (no en la de todos ni en la de agentes)
          if ((a.id === 'snap' || a.id === 'svg' || a.id === 'pip') && (allOn || agentsOn)) return false;
          return !!b && !b.disabled && !b.closest('[hidden]');
        },
        run: (a) => cmdBtn(a)?.click(),
        extra: () => [
          ...otherProfiles().map((p) => ({ id: `profile:${p.id}`, kind: 'profile', profile: p.id, label: t('profile.to', { name: p.name }) })),
          ...groupTargets(),
        ],
        targets: (q) => GB.cmdk.jumpTargets(source.data, q),
        jump: (j) => (j.kind === 'profile' ? useProfile(j.profile) : j.kind === 'group' ? (j.group === null ? openGroups() : pickGroup(j.group)) : j.kind === 'branch' ? shownGraph().focusBranch(j.name) : shownGraph().focusSha?.(j.sha)),
      }
    );
    document.addEventListener('keydown', (ev) => {
      if (!GB.cmdk.isShortcut(ev) || ev.defaultPrevented) return;
      ev.preventDefault();
      if ($('#cmdk').open) palette.close();
      else if (!document.querySelector('dialog[open]')) palette.open();
    });
    // el botón de la barra: la misma paleta, para quien no sabe del atajo (que se ve a su lado: ⌘K en Mac)
    if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '')) $('#cmdk-kbd').textContent = '⌘K';
    // su nombre empieza por el atajo que se ve en él, para quien lo dice por voz (WCAG 2.5.3): «Ctrl K, Paleta de comandos»
    const cmdkName = () => $('#cmdk-btn').setAttribute('aria-label', `${$('#cmdk-kbd').textContent}, ${t('cmdk.title')}`);
    cmdkName();
    i18n.onChange(cmdkName);
    $('#cmdk-btn').addEventListener('click', () => palette.open());
  } else $('#cmdk-btn').hidden = true;
  $('#search-input').addEventListener('input', () => {
    if (!initialQuery) setUrlParam('q', $('#search-input').value.trim().slice(0, 100)); // la búsqueda se comparte con la URL
  });
  let initialQuery = ''; // ?q=texto: se abre una vez, con la primera historia del repo a la vista
  /** La búsqueda que pide la URL, una sola vez y con la primera historia que llega. */
  function startUrlQuery() {
    $('#search-input').value = initialQuery;
    initialQuery = '';
    openSearch();
  }
  $('#search-close').addEventListener('click', closeSearch);

  const syncFiltered = () => $('#search-btn').classList.toggle('filtered', !!authorFilter || !pathEl.clear.hidden || branchViewOn() || firstParentOn);
  const graphAuthor = $('#graph-author');
  function fillGraphAuthor() {
    graphAuthor.textContent = '';
    const all = document.createElement('option');
    all.value = '';
    all.textContent = t('search.anyAuthor');
    graphAuthor.appendChild(all);
    const list = GB.search.authors(source.data);
    if (authorFilter && !list.some((a) => a.key === authorFilter)) list.push({ key: authorFilter, name: authorFilter, count: 0 });
    for (const a of list) {
      const o = document.createElement('option');
      o.value = a.key;
      o.textContent = `${a.name} (${a.count})`;
      graphAuthor.appendChild(o);
    }
    graphAuthor.value = authorFilter;
    graphAuthorStatus();
    branchViewStatus();
  }
  function graphAuthorStatus() {
    const { shown, total } = authorView(source.view ? source.view() : source.data);
    $('#graph-author-status').textContent = authorFilter ? t('search.graphAuthorCount', { n: shown, total }) : '';
  }
  const branchViewReset = $('#branch-view-reset');
  function branchViewStatus() {
    const on = branchViewOn();
    branchViewReset.hidden = !on;
    const { shown, total } = viewOf(source.view ? source.view() : source.data, true);
    $('#branch-view-status').textContent = on ? t('branchview.status', { n: shown, total }) : '';
  }
  branchViewReset.addEventListener('click', () => {
    setBranchView({ hidden: [], solo: '', folded: [] });
    graphAuthor.focus(); // el botón se esconde: el foco no se pierde
  });
  const columnsEl = $('#graph-columns');
  columnsEl.checked = U.store.get('columns', false) === true; // SHA, autor y fecha junto a cada commit del 2D y del 3D: de quien lo enciende, en todos sus repos
  for (const g of [graph2d, graph3d]) g?.setColumns?.(columnsEl.checked);
  columnsEl.addEventListener('change', () => {
    U.store.set('columns', columnsEl.checked ? true : null);
    for (const g of [graph2d, graph3d]) g?.setColumns?.(columnsEl.checked);
  });
  $('#graph-firstparent').addEventListener('change', (e) => {
    firstParentOn = e.target.checked;
    U.store.set('firstparent:' + repoKey(), firstParentOn ? true : null);
    setUrlParam('firstparent', firstParentOn ? '1' : '');
    syncFiltered();
    if (lastRender) {
      const { data, L } = drawGraph(false, true);
      renderSummary(data, L);
    }
  });
  graphAuthor.addEventListener('change', () => {
    authorFilter = graphAuthor.value;
    U.store.set('author:' + repoKey(), authorFilter || null);
    setUrlParam('author', authorFilter);
    syncFiltered();
    graphAuthorStatus();
    if (lastRender) {
      const { data, L } = drawGraph(false, true);
      renderSummary(data, L);
    }
  });

  /* Filtro por ruta: los commits que tocaron un archivo o carpeta quedan a plena luz y el resto se atenúa. */
  const pathEl = { input: $('#search-path'), go: $('#search-path-go'), clear: $('#search-path-clear'), status: $('#search-path-status') };
  let pathToken = 0;
  let pathShas = null; // los commits del filtro por ruta activo (para la vista de texto) y su texto
  let pathText = '';
  let initialPath = ''; // ?path=src/: se aplica una vez, con la primera historia del repo a la vista
  function clearPathFilter() {
    pathToken++;
    pathShas = null;
    pathText = '';
    if (!initialPath) setUrlParam('path', '');
    for (const g of [graph2d, graph3d]) g?.setPathFilter?.(null);
    $('#search-path-clear').hidden = true;
    $('#search-path-status').textContent = '';
    syncFiltered();
  }
  async function applyPathFilter() {
    const path = pathEl.input.value.trim();
    if (!path) return clearPathFilter();
    if (typeof source.commitsByPath !== 'function') {
      pathEl.status.textContent = t('search.pathUnsupported');
      return;
    }
    const mine = ++pathToken;
    pathEl.go.disabled = true;
    try {
      const shas = await source.commitsByPath(path);
      if (mine !== pathToken) return;
      for (const g of [graph2d, graph3d]) g?.setPathFilter?.(shas);
      pathShas = shas.size ? shas : null;
      pathText = path;
      pathEl.clear.hidden = false;
      setUrlParam('path', path); // la vista filtrada se comparte con la URL
      syncFiltered();
      pathEl.status.textContent = shas.size ? t('search.pathCount', { n: shas.size, path }) : t('search.pathNone');
    } catch {
      if (mine === pathToken) pathEl.status.textContent = t('search.pathFail');
    } finally {
      pathEl.go.disabled = false;
    }
  }
  /** «Historial» de un archivo del diff: el filtro por ruta aplicado a ese archivo, con un aviso de cuántos commits tocó. */
  async function fileHistory(path) {
    pathEl.input.value = path;
    await applyPathFilter();
    if (pathEl.input.value !== path) return; // otro filtro pisó a este mientras la consulta volvía
    feed.toast({ kind: 'other', title: t('diff.historyOf', { path }), detail: pathEl.status.textContent, time: Date.now() });
  }
  /** El filtro que pide la URL, una sola vez y con la primera historia que llega. */
  function startUrlPath() {
    pathEl.input.value = initialPath;
    initialPath = '';
    applyPathFilter();
  }
  pathEl.go.addEventListener('click', applyPathFilter);
  pathEl.clear.addEventListener('click', () => {
    pathEl.input.value = '';
    clearPathFilter();
  });
  pathEl.input.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    applyPathFilter();
  });

  /** Tags y entornos de despliegue por commit: sha -> { tags: [nombre], envs: [entorno] }. */
  function refsBySha(data) {
    const map = new Map();
    const at = (sha) => map.get(sha) || map.set(sha, { tags: [], envs: [] }).get(sha);
    if (data.tags) for (const [sha, names] of data.tags) if (data.commits.has(sha)) at(sha).tags.push(...names);
    if (data.deploys) for (const [env, d] of data.deploys) if (data.commits.has(d.sha)) at(d.sha).envs.push(env);
    return map;
  }

  function prsByBranch(data) {
    const map = new Map();
    for (const p of data.pulls.values()) if (p.sameRepo && !map.has(p.head)) map.set(p.head, p);
    return map;
  }

  /* ---------- encabezado y resumen ---------- */

  /** El título de la pestaña: el repo a la vista. Con la demo (lo que abre quien llega sin `?repo=`, y lo que un
      buscador indexa después de ejecutar la página) o sin repo, lo que la página es, en el idioma activo: un
      «acme/orbita · GraphBranch» no le dice a nadie qué encontró. La práctica y el ensayo llevan su nombre. */
  function pageTitle(repo) {
    return repo && !(repo.demo && !repo.practice) ? `${repo.owner}/${repo.name} · GraphBranch` : t('meta.title');
  }

  function renderRepo(repo) {
    const full = `${repo.owner}/${repo.name}`;
    el.repoLink.textContent = full;
    if (U.safeUrl(repo.url)) {
      el.repoLink.href = U.safeUrl(repo.url);
      el.repoLink.removeAttribute('aria-disabled');
    } else {
      el.repoLink.removeAttribute('href');
      el.repoLink.setAttribute('aria-disabled', 'true');
    }
    el.repoBadge.textContent = badgeOf(repo);
    el.repoBadge.hidden = !el.repoBadge.textContent;
    el.repoBadge.className = `badge${repo.demo ? ' demo' : ''}`;
    el.repoDesc.textContent = repo.rehearsal ? t('practice.rehearseGoal', { repo: `${repo.owner}/${repo.name}` }) : repo.practice ? t('practice.desc') : repo.demo ? t('repo.demoDesc') : repo.description || '';
    el.repoDesc.hidden = !el.repoDesc.textContent;
    feed.setBaseTitle(pageTitle(repo));
    renderTokenBanner();
    updateRehearse();
  }

  function renderTokenBanner() {
    const data = source?.data;
    // el aviso es del token de GitHub: a un proyecto de GitLab o de Codeberg, o a un repo local, no le cambia nada
    const show = !HOST && data && !data.repo.demo && !FORGES[data.repo.host] && data.repo.host !== 'local' && !settings.token && data.mode; // en el anfitrión el token es suyo
    el.tokenBanner.hidden = !show;
    if (!show) return;
    el.tokenBannerText.textContent =
      data.mode === 'events' ? t('banner.events', { total: U.fmtNum(data.totalBranches) }) : t('banner.anon');
  }

  function renderStats(data, L) {
    const visible = data.branches.size;
    const total = data.totalBranches || visible;
    el.st.branches.textContent = U.fmtNum(visible);
    let sub;
    const totalText = U.fmtNum(total);
    if (data.pending > 0) {
      // un repo grande se dibuja de a poco: las ramas que faltan llegan en los próximos ciclos
      sub = t('stats.branches.loading', { total: U.fmtNum(visible + data.pending) });
    } else if (data.matchingBranches != null) {
      sub = t('stats.branches.matching', { n: data.matchingBranches, filter: U.truncate(source.filter || '', 18), total: totalText });
    } else if (total <= visible) {
      sub = visible === 1 ? t('stats.branches.only') : t('stats.branches.all');
    } else if (data.mode === 'events') {
      sub = t('stats.branches.recent', { total: totalText });
    } else sub = t('stats.branches.of', { total: totalText });
    el.st.branchesSub.textContent = sub;
    el.st.branchesSub.title = sub;

    el.st.commits.textContent = U.fmtNum(L.nodes.length);
    const merges = L.nodes.filter((n) => n.merge).length;
    el.st.commitsSub.textContent = merges ? t('stats.merges', { n: merges }) : t('stats.noMerges');

    const prs = [...data.pulls.values()];
    el.st.prs.textContent = U.fmtNum(Math.max(data.totalPulls || 0, prs.length));
    const drafts = prs.filter((p) => p.draft).length;
    el.st.prsSub.textContent = prs.length ? (drafts ? t('stats.drafts', { n: drafts }) : t('stats.readyForReview')) : t('stats.noneOpen');

    renderLast();
    renderTokenBanner();
    renderBitacoraCard();
  }

  /** El detalle de cada cifra, de title de su tarjeta: a ≤560 px la línea se esconde a la vista. */
  function syncStatTitles() {
    for (const sub of [el.st.branchesSub, el.st.commitsSub, el.st.prsSub, el.st.lastSub]) {
      const card = sub.closest('.stat');
      if (card) card.title = sub.textContent;
    }
  }

  /** Cifras en blanco hasta que el repo recién conectado traiga las suyas. */
  function clearStats() {
    for (const [key, node] of Object.entries(el.st)) node.textContent = key.endsWith('Sub') ? '' : '–';
    el.st.branchesSub.title = '';
    syncStatTitles();
    clearTimeout(bitCard.timer);
    bitCard = { at: 0, key: null, timer: 0 };
    el.stBitScore.textContent = '–';
    el.stBitTrend.textContent = '';
    el.stBitSub.textContent = '';
    el.stBitDesc.textContent = '';
    el.stBit.hidden = !bitOn();
  }

  function renderLast() {
    const last = active ? feed.lastTime(active.key) : null;
    el.st.last.textContent = last ? U.timeAgo(last) : '–';
    el.st.lastSub.textContent = last ? U.fmtDateTime(last) : t('stats.noEvents');
    syncStatTitles();
  }

  /* ---------- estado de conexión ---------- */

  /** Un repo que no llegó a cargar. Sin commits no es un fallo: el aviso de repo vacío, no la tarjeta con «Reintentar». */
  function showFailure(s) {
    if (s.error?.kind === 'empty') showOverlay('empty');
    else showOverlay('error', s.message, s.nextAt == null);
  }

  function onStatus(tab, s) {
    const changed = tab.status?.state !== s.state;
    tab.status = s;
    if (changed) renderTab(tab);
    if (changed && allOn) syncAll();
    if (tab !== active) return;
    status = s;
    if (s.state === 'error' && !source.data.loaded) {
      showFailure(s);
    }
    renderStatus();
  }

  function renderStatus() {
    // un repo que todavía no empezó a consultar (los que arrancan juntos esperan su turno)
    const s = status || { state: 'loading', demo: !!active?.demo };
    el.status.dataset.state = s.state;
    const text = s.demo && s.state === 'live' ? t('status.demoLive') : U.statusKey(s) ? t(U.statusKey(s)) : s.state;
    // es región viva y esto corre cada segundo: reescribir el mismo texto podría volver a anunciarlo
    if (el.statusText.textContent !== text) el.statusText.textContent = text;
    const now = Date.now();
    let sub = '';
    const secsTo = (at) => i18n.fmtSeconds(Math.max(0, Math.ceil((at - now) / 1000)));
    if (s.state === 'error') {
      sub = s.offline ? t('status.offline') : s.nextAt ? t('status.retryIn', { time: secsTo(s.nextAt) }) : t('status.stopped');
      el.status.title = i18n.text(s.message);
    } else if (s.state === 'paused') {
      sub = t('status.resumeHint');
      el.status.title = '';
    } else if (s.state === 'loading') {
      sub = '';
      el.status.title = '';
    } else {
      const parts = [];
      if (s.lastOk) parts.push(t('status.updated', { ago: U.timeAgo(s.lastOk, now) }));
      if (s.syncing) parts.push(t('status.syncing')); // un ciclo en curso o a punto de empezar
      else if (s.nextAt && !s.demo) parts.push(t('status.nextIn', { time: secsTo(s.nextAt) }));
      sub = parts.join(' · ');
      el.status.title = s.state === 'limited' ? t('status.throttled') : '';
    }
    el.statusSub.textContent = sub;

    if (s.rate && !s.demo) {
      el.rate.hidden = false;
      const pct = s.rate.limit ? s.rate.remaining / s.rate.limit : 0;
      el.rate.querySelector('.rate-label').textContent = s.rateLabel || 'API';
      el.rateText.textContent = `${U.fmtNum(s.rate.remaining)} / ${U.fmtNum(s.rate.limit)}`;
      el.rateBar.style.setProperty('--pct', pct);
      el.rate.dataset.level = pct < 0.1 ? 'bad' : pct < 0.3 ? 'warn' : 'ok';
      el.rate.title = t('status.rateTitle', { time: i18n.fmtTime(s.rate.reset * 1000) });
    } else el.rate.hidden = true;
  }

  setInterval(() => {
    renderStatus();
    renderLast();
    tvTick();
  }, 1000);

  /* ---------- capa sobre el grafo ---------- */

  /* `message` puede ser un mensaje diferido (i18n.msg): se traduce al dibujar, así sigue el idioma activo */
  let overlayState = null;

  function showOverlay(kind, message, fatal) {
    overlayState = { kind, message, fatal };
    const o = el.overlay;
    o.hidden = false;
    o.dataset.kind = kind;
    if (kind === 'loading') {
      o.innerHTML = `<div class="ov-card"><span class="spinner" aria-hidden="true"></span><p>${U.esc(i18n.text(message))}</p></div>`;
    } else if (kind === 'empty') {
      o.innerHTML = `<div class="ov-card"><p class="ov-title">${U.esc(t('overlay.empty.title'))}</p><p>${U.esc(t('overlay.empty.body'))}</p></div>`;
    } else {
      const settingsOk = fatal && !HOST && source?.host !== 'gerrit'; // Gerrit no tiene token en Ajustes: no hay nada que cambiar ahí
      o.innerHTML = `<div class="ov-card" role="alert">
          <p class="ov-title">${U.esc(t('overlay.error.title'))}</p>
          <p>${U.esc(i18n.text(message))}</p>
          <div class="ov-actions">
            ${settingsOk ? `<button type="button" class="btn btn-primary" data-ov="settings">${U.esc(t('overlay.openSettings'))}</button>` : ''}
            <button type="button" class="btn ${settingsOk ? 'btn-ghost' : 'btn-primary'}" data-ov="retry">${U.esc(t('overlay.retry'))}</button>
            ${HOST ? '' : `<button type="button" class="btn btn-ghost" data-ov="demo">${U.esc(t('overlay.viewDemo'))}</button>`}
          </div>
        </div>`;
    }
  }

  function hideOverlay() {
    overlayState = null;
    el.overlay.hidden = true;
    el.overlay.textContent = '';
  }

  el.overlay.addEventListener('click', (ev) => {
    const action = ev.target.closest('[data-ov]')?.dataset.ov;
    if (action === 'retry') {
      showOverlay('loading', i18n.msg('status.retrying'));
      source.refreshNow();
    } else if (action === 'demo') startDemo();
    else if (action === 'settings') openSettings({ gitlab: el.gitlabTokenInput, codeberg: el.codebergTokenInput, bitbucket: el.bitbucketTokenInput, bitbucketdc: el.bbdcTokenInput, forgejo: el.forgeTokenInput, azure: el.azureTokenInput, huggingface: el.hfTokenInput }[source?.host] || el.tokenInput);
  });

  /* ---------- controles ---------- */

  function setPressed(btn, v) {
    btn.setAttribute('aria-pressed', v ? 'true' : 'false');
  }

  el.repoForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    connectRepo(el.repoInput.value);
  });
  el.repoInput.addEventListener('input', () => el.repoInput.setCustomValidity(''));
  for (const type of ['input', 'blur']) el.profileName.addEventListener(type, () => el.profileName.setCustomValidity('')); // que no frene guardar los demás ajustes
  el.demoBtn.addEventListener('click', startDemo);
  el.mineBtn.addEventListener('click', () => connectAccount());
  /** «Mis repos», solo con un token de GitHub: sin él, GitHub no dice de quién es uno (en el anfitrión el token es suyo). */
  const renderMineBtn = () => (el.mineBtn.hidden = HOST || EMBED || !settings.token);
  el.practiceBtn.addEventListener('click', () => startPractice());
  el.rehearseBtn.addEventListener('click', () => startRehearsal());
  /* Abrir carpeta (solo en la app de escritorio): el diálogo del sistema elige un repo de esta máquina y el
     proceso principal lo lee con git; la página recibe su id (electron/git.js). */
  el.folderBtn.hidden = !desktop?.git;
  // en el anfitrión el repo lo elige él: fuera el formulario y sus botones (con `hidden`, así la paleta tampoco los ofrece)
  if (HOST) for (const b of [el.repoForm, el.demoBtn, el.mineBtn, el.practiceBtn, el.rehearseBtn, el.folderBtn]) b.hidden = true;
  el.folderBtn.addEventListener('click', async () => {
    try {
      const picked = await desktop.git.pick();
      if (picked) connectRepo(`local:${picked.id}/${picked.name}`);
    } catch (err) {
      repoNote(/nogit/.test(err?.message) ? t('err.noGit') : t('repo.notGit'));
    }
  });

  function renderPause() {
    for (const b of [el.pauseBtn, el.tvPause]) {
      b.title = paused ? t('ctl.resume') : t('ctl.pause');
      b.setAttribute('aria-label', b.title);
    }
  }

  /** Pausa: no llegan novedades y tampoco se mueve nada solo (giro, director, fondo, Replay de ambiente). */
  function setPaused(v) {
    paused = v;
    if (v) voice?.stop();
    setPressed(el.pauseBtn, v);
    setPressed(el.tvPause, v);
    renderPause();
    for (const x of tabs) x.source.setPaused(v);
    graph3d?.setHold(v);
    allSpace?.setHold(v);
    cortex?.setActive(cortexLive());
    if (tv.attract && replay.active) {
      if (v) replay.pause();
      else if (replay.u >= replay.U) replay.stop();
      else replay.play();
    }
  }

  el.pauseBtn.addEventListener('click', () => setPaused(!paused));
  el.refreshBtn.addEventListener('click', () => {
    if (paused) el.pauseBtn.click();
    else source?.refreshNow();
  });

  setPressed(el.soundBtn, feed.sound);
  el.soundBtn.addEventListener('click', () => {
    feed.setSound(!feed.sound);
    setPressed(el.soundBtn, feed.sound);
    graph3d?.gx?.pokeAmbience(); // el zumbido del espacio arranca o se apaga con el sonido
  });

  if (!feed.notifySupported) el.notifyBtn.hidden = true;
  setPressed(el.notifyBtn, feed.notify);
  el.notifyBtn.addEventListener('click', async () => {
    const on = await feed.setNotify(!feed.notify);
    setPressed(el.notifyBtn, on);
    if (!on && Notification.permission === 'denied') {
      feed.toast({ kind: 'other', title: i18n.msg('notify.blockedTitle'), detail: i18n.msg('notify.blockedBody'), time: Date.now() });
    }
  });

  el.zoomIn.addEventListener('click', () => graph.zoomBy(1.4));
  el.zoomOut.addEventListener('click', () => graph.zoomBy(1 / 1.4));
  el.followBtn.addEventListener('click', () => {
    if (graph === graph3d) graph3d.touch(); // el director de cámara cede el mando
    graph.setFollowing(!graph.following);
  });

  /* pantalla completa: el panel del grafo ocupa toda la pantalla y los avisos lo acompañan
     (dentro de pantalla completa solo se ve ese elemento) */
  const fullscreenEl = () => document.fullscreenElement || document.webkitFullscreenElement || null;
  const fullscreenOK = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  el.fullscreenBtn.hidden = !fullscreenOK;

  /* Safari antiguo no devuelve promesa; el navegador puede negarse */
  const requestFs = (node) => Promise.resolve((node.requestFullscreen || node.webkitRequestFullscreen).call(node)).catch(() => {});
  const exitFs = () => Promise.resolve((document.exitFullscreen || document.webkitExitFullscreen).call(document)).catch(() => {});

  /** En modo TV la pantalla completa es la página entera; si no, solo el panel del grafo. */
  function toggleFullscreen() {
    if (fullscreenEl()) exitFs();
    else requestFs(tv.on ? document.documentElement : el.graphPanel);
  }

  function onFullscreen() {
    const on = fullscreenEl() === el.graphPanel;
    setPressed(el.fullscreenBtn, on);
    setPressed(el.tvFs, !!fullscreenEl());
    (on ? el.graphPanel : document.body).appendChild(el.toasts);
    if (on) (view === '3d' ? el.graph3d : el.graph).focus({ preventScroll: true }); // las flechas funcionan de inmediato
  }

  document.addEventListener('fullscreenchange', onFullscreen);
  document.addEventListener('webkitfullscreenchange', onFullscreen);
  el.fullscreenBtn.addEventListener('click', toggleFullscreen);
  el.replayBtn.addEventListener('click', toggleReplay);
  el.snapBtn.addEventListener('click', saveImage);
  el.svgBtn.addEventListener('click', saveSvg);
  el.pipBtn.addEventListener('click', togglePip);
  el.mermaidBtn.addEventListener('click', copyMermaid);
  el.flyBtn.addEventListener('click', () => graph3d?.flight?.toggle());
  setPressed(el.galaxyBtn, !!graph3d?.galaxy);
  el.galaxyBtn.addEventListener('click', () => graph3d?.setGalaxy(!graph3d.galaxy));
  el.graphPanel.addEventListener('keydown', (ev) => {
    // espacio: pausar o seguir el Replay (los botones y controles ya manejan su propio espacio;
    // en modo TV el espacio pausa todo, ver más abajo)
    if (ev.key === ' ' && !ev.defaultPrevented && replay.active && !tv.on && !ev.target.closest('button, input, select, textarea, a, [contenteditable]')) {
      ev.preventDefault();
      replay.toggle();
    }
  });
  el.graphPanel.addEventListener('keydown', (ev) => {
    if ((ev.key || '').toLowerCase() !== 'f' || ev.ctrlKey || ev.metaKey || ev.altKey || !fullscreenOK) return;
    if (ev.target.closest('input, textarea, select, [contenteditable]')) return;
    ev.preventDefault();
    toggleFullscreen();
  });

  /* ---------- director de cámara (ver director.js) ---------- */

  function renderDirector(st = director) {
    setPressed(el.directorBtn, !!st?.on);
    // cedió la cámara: el botón lo muestra hasta que la retome
    el.directorBtn.classList.toggle('waiting', !!(st?.on && st.manual));
  }

  el.directorBtn.addEventListener('click', () => {
    if (!director) return;
    U.store.set('director', !director.on);
    director.setOn(!director.on);
  });

  /** Rótulo inferior, como en una transmisión: qué está filmando el director. */
  let lowerTimer = 0;
  function lowerThird(a) {
    const box = el.lower;
    clearTimeout(lowerTimer);
    box.classList.remove('show');
    if (!a || replay.active) return;
    const K = GB.Feed.KINDS;
    const m = K[a.kind] || K.other;
    const title = i18n.text(a.title);
    const detail = i18n.text(a.detail);
    const where = a.ref || a.branch;
    const who = a.actor ? `${U.avatarHTML(a.actor, 18)}<span>${U.esc(a.actor.login || a.actor.name || '')}</span>` : '';
    box.className = `lower sev-${m.sev}`;
    box.innerHTML = `<span class="act-icon">${GB.Feed.icon(m.icon)}</span>
      <span class="lt-body">
        <span class="act-kind">${U.esc(t('kind.' + (K[a.kind] ? a.kind : 'other')))}</span>
        <span class="lt-title">${U.esc(U.truncate(title, 90))}</span>
        ${detail ? `<span class="lt-detail">${U.esc(U.truncate(detail, 110))}</span>` : ''}
        ${who || where ? `<span class="lt-meta">${who}${where ? `<code>${U.esc(where)}</code>` : ''}</span>` : ''}
      </span>`;
    lowerTimer = setTimeout(() => box.classList.add('show'), 450); // entra cuando la cámara ya va en camino
  }

  /* ---------- modo TV: una pantalla compartida que informa sola ---------- */

  const ATTRACT_IDLE = 3 * 60e3; // sin novedades durante este tiempo…
  const ATTRACT_EVERY = 10 * 60e3; // …se reproduce la historia, como mucho una vez cada tanto
  const tv = { on: false, prevView: null, prevAgents: false, prevAll: false, lock: null, locking: false, attract: false, lastNews: 0, lastAttract: 0, lastSwitch: 0, idleTimer: 0 };
  const tvBarHome = el.tvBar.parentNode; // sobre el grafo; con la vista de agentes va a la cabecera del tablero

  /** La barra del modo TV, donde se ve: sobre el grafo o, con la vista de agentes, en la cabecera del tablero (el grafo
      queda escondido y ella con él). Si tenía el foco, lo conserva. */
  function placeTvBar() {
    const host = allOn ? el.allPanel.querySelector('.panel-head') : agentsOn ? el.agents.querySelector('.ab-head') : tvBarHome;
    if (!host || el.tvBar.parentNode === host) return;
    const had = el.tvBar.contains(document.activeElement) ? document.activeElement : null;
    host.append(el.tvBar);
    had?.focus({ preventScroll: true });
  }

  /** El foco del modo TV: en lo que se ve (el grafo o, con la vista de agentes, su panel), donde están los atajos del
      modo; no en la barra, que no se escondería mientras lo tenga. */
  const tvFocus = () => (allOn ? el.allPanel : agentsOn ? el.graphPanel : graph3d ? el.graph3d : el.graph).focus({ preventScroll: true });

  /** En modo TV, la pantalla pasa del grafo (con el director) al tablero de agentes y vuelve. No cambia lo guardado:
      al salir del modo TV queda la vista que había antes de entrar. */
  function tvShowAgents() {
    if (!tv.on) return;
    const before = document.activeElement;
    // desde la vista conjunta se abre (con todos los repos juntos), aunque el tablero hubiera quedado abierto detrás
    const on = allOn || !agentsOn;
    if (on && tv.attract && replay.active) replay.stop(); // el tablero es el presente: el Replay de ambiente se acaba
    tv.attract = false;
    toggleAgents({ save: false }); // una pantalla por vez: el tablero de todos vuelve a la vista conjunta
    // el foco no se queda en lo que se escondió (ni en la barra): pasa a lo que ahora se ve
    if (!before || before === document.body || el.graphPanel.contains(before) || el.allPanel.contains(before)) tvFocus();
  }

  /** En modo TV, la pantalla pasa del grafo (con el director) a todos los repos seguidos a la vez, cada uno en su
      tarjeta, y vuelve. Tampoco cambia lo guardado. */
  function tvShowAll(on) {
    if (!tv.on || (on && tabs.length < 2)) return;
    const before = document.activeElement;
    if (on && tv.attract && replay.active) replay.stop(); // con todos a la vista no hay Replay de ambiente
    tv.attract = false;
    setAll(on, { save: false });
    if (!before || before === document.body || el.graphPanel.contains(before) || el.allPanel.contains(before)) tvFocus();
  }

  /** En modo TV, las tarjetas de la vista conjunta entran todas en la pantalla: tantas columnas y filas como pide
      su cantidad en el lugar que hay (--tv-cols, --tv-rows; ver GB.overview.fitGrid). */
  const allGrid = $('#all-grid');
  function fitTvGrid() {
    if (!tv.on || !allOn) return;
    const n = allGrid.children.length;
    const r = allGrid.getBoundingClientRect();
    const { cols, rows } = GB.overview.fitGrid(n, r.width, r.height);
    allGrid.style.setProperty('--tv-cols', String(cols));
    allGrid.style.setProperty('--tv-rows', String(rows));
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => fitTvGrid()).observe(allGrid);

  /** Entra o sale del modo TV. `user`: viene de un clic (solo así se puede pedir pantalla completa). */
  function setTV(on, user = false) {
    if (on) $('#more-menu').open = false; // el modo TV esconde la barra: el menú «Más» no queda abierto detrás
    if (tv.on === on) return;
    tv.on = on;
    voice?.stop();
    const root = document.documentElement;
    // el botón TV (en la barra que el modo esconde) o el de salir (en la barra del modo) tenía el foco
    const lostFocus = (on ? [el.tvBtn, el.allTvBtn] : [el.tvBar]).some((b) => b.contains(document.activeElement));
    root.classList.toggle('tv', on);
    setPressed(el.tvBtn, on);
    setPressed(el.allTvBtn, on);
    if (on) {
      // desde la vista conjunta se queda en ella (todos los repos a la vez); si no, el grafo con el director, que pasa
      // solo de un repo a otro. La R (o su botón) cambia de una a otra
      tv.prevAll = allOn;
      diffView.close(); // la pantalla compartida no es la de los cambios de un commit
      tv.prevView = view;
      tv.prevAgents = agentsOn || initialAgents; // con ?tv=1&agents=1 el tablero llega cuando el repo tiene grafo
      tv.prevAgentsAll = agentsAll; // y con qué alcance (el de un repo o todos juntos), y la vista conjunta en 2D o 3D
      tv.prevAllView = allView;
      tv.lastNews = tv.lastAttract = Date.now();
      if (graph3d) setView('3d', false); // detrás, el grafo en 3D con el director
      if (tv.prevAgents && !initialAgents && !allOn) setAgentsView(true, { save: false }); // desde la vista de agentes, se queda en ella
      feed.sound = false; // en un espacio compartido el sonido llega a todos: se enciende a mano
      graph3d?.flight?.exit(); // la pantalla compartida la lleva el director, no un piloto
      director?.setTV(true);
      director?.setOn(true);
      if (user && fullscreenOK && !fullscreenEl()) requestFs(root);
      placeTvBar();
      tvScale();
      lockScreen();
      // el foco pasa al grafo (o al tablero de agentes), donde están los atajos del modo (espacio, F, A, Esc); no a la
      // barra, que no se escondería mientras tenga el foco
      if (lostFocus || document.activeElement === document.body) tvFocus();
    } else {
      if (tv.attract && replay.active) replay.stop();
      tv.attract = false;
      feed.sound = !!U.store.get('sound', false);
      director?.setTV(false);
      director?.setOn(!!U.store.get('director', false));
      if (fullscreenEl() === root) exitFs();
      setView(tv.prevView || view, false);
      setAgentsAll(tv.prevAgentsAll, { save: false, render: false });
      if (allView !== tv.prevAllView) setAllView(tv.prevAllView, { save: false });
      if (tv.prevAgents) setAgentsView(true, { save: false }); // se vuelve a la vista de agentes si se entró desde ella
      setAll(tv.prevAll, { save: false }); // y a la vista conjunta, si se entró desde ella (o se sale de la que se abrió en TV)
      tv.lock?.release().catch(() => {});
      tv.lock = null;
      root.style.removeProperty('--tvz');
      // también si lo que tenía el foco se escondió (el grafo, al volver a la vista de agentes): el navegador lo suelta
      // recién al dibujar, así que se mira si todavía se ve
      const at = document.activeElement;
      if (lostFocus || !at || at === document.body || !at.getClientRects().length) (allOn ? el.allTvBtn : el.tvBtn).focus({ preventScroll: true });
    }
    setPressed(el.soundBtn, feed.sound);
    setPressed(el.tvSound, feed.sound);
    cortex?.setActive(cortexLive()); // la pausa del modo TV también detiene la corteza
    graph3d?.gx?.pokeAmbience(); // el zumbido del espacio sigue al sonido, como con sus botones
    setUrlParam('tv', on ? '1' : null);
    graph3d?.restyle();
    wake();
    tvTick();
  }

  /** Letra más grande cuanto más grande es la pantalla (una TV se mira desde lejos). */
  function tvScale() {
    if (!tv.on) return;
    const z = Math.min(2.2, Math.max(1, Math.min(innerWidth / 1500, innerHeight / 860)));
    document.documentElement.style.setProperty('--tvz', z.toFixed(3));
    graph3d?.restyle();
    markCut(); // con otra letra, en lo último y en el log cabe otra cantidad
    fitTvGrid();
  }

  /** Pantalla siempre encendida (Screen Wake Lock); el navegador la suelta al ocultar la pestaña. */
  async function lockScreen() {
    if (!tv.on || tv.lock || tv.locking || document.hidden || !navigator.wakeLock) return;
    tv.locking = true;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (!tv.on) lock.release().catch(() => {});
      else {
        tv.lock = lock;
        lock.addEventListener('release', () => tv.lock === lock && (tv.lock = null));
      }
    } catch {
      /* sin permiso, sin batería o sin soporte: la pantalla puede apagarse */
    }
    tv.locking = false;
  }

  /** Sin mover el ratón un rato, se esconden el puntero y los controles (con el teclado siguen a mano). */
  function wake() {
    const root = document.documentElement;
    if (root.classList.contains('tv-idle')) root.classList.remove('tv-idle'); // corre en cada movimiento del ratón
    clearTimeout(tv.idleTimer);
    if (tv.on) tv.idleTimer = setTimeout(() => root.classList.add('tv-idle'), 3500);
  }

  /** Cada segundo: el reloj y, si hace rato que no pasa nada, el Replay de ambiente. */
  function tvTick() {
    if (!tv.on) return;
    const now = Date.now();
    el.tvClock.textContent = i18n.fmtTime(now);
    // con el tablero de agentes a la vista no hay grafo que reproducir: el tablero ya es lo que pasa ahora
    if (paused || replay.active || agentsOn || allOn || !lastRender || lastRender.L.nodes.length < 8) return;
    if (now - tv.lastNews < ATTRACT_IDLE || now - tv.lastAttract < ATTRACT_EVERY) return;
    tv.lastAttract = now;
    tv.attract = true;
    toggleReplay();
    if (!replay.active) tv.attract = false;
  }

  el.tvBtn.addEventListener('click', () => setTV(!tv.on, true));
  el.allTvBtn.addEventListener('click', () => setTV(!tv.on, true));
  if (HOST) el.tvBtn.hidden = el.allTvBtn.hidden = true; // una pantalla compartida no es una hoja dentro de otra app
  el.tvAgents.addEventListener('click', () => tvShowAgents());
  el.tvAll.addEventListener('click', () => tvShowAll(!allOn));
  el.tvExit.addEventListener('click', () => setTV(false));
  el.tvFs.addEventListener('click', toggleFullscreen);
  el.tvFs.hidden = !fullscreenOK;
  el.tvPause.addEventListener('click', () => setPaused(!paused));
  el.tvSound.addEventListener('click', () => {
    feed.sound = !feed.sound; // solo mientras dura el modo TV: no cambia la preferencia guardada
    if (feed.sound) feed.synth.preview();
    else voice?.stop();
    setPressed(el.tvSound, feed.sound);
    setPressed(el.soundBtn, feed.sound);
    graph3d?.gx?.pokeAmbience();
  });
  window.addEventListener('resize', tvScale);
  window.addEventListener('resize', wideAgents);
  document.addEventListener('visibilitychange', () => !document.hidden && lockScreen());
  // en segundo plano no hay cuadros que bajen los zumbidos (el motor del vuelo y el del espacio): se
  // callan al ocultarse y se vuelven a pedir al volver. Los avisos de actividad siguen sonando.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      feed.synth.engine(0);
      feed.synth.drone(0);
    } else graph3d?.gx?.pokeAmbience();
  });
  for (const type of ['pointermove', 'pointerdown', 'keydown']) document.addEventListener(type, () => tv.on && wake(), { passive: true });
  // en modo TV: espacio pausa todo, F pone la página entera en pantalla completa, A pasa del grafo al tablero de agentes
  // (y vuelve), R a todos los repos a la vez (y vuelve) y Esc sale del modo
  document.addEventListener('keydown', (ev) => {
    if (!tv.on || ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    // Esc sirve también con el foco en un botón; si el grafo la usó para cerrar una ficha, ya lo marcó
    if (ev.key === 'Escape' && !ev.target.closest?.('input, select, textarea, [contenteditable], dialog')) {
      ev.preventDefault();
      return setTV(false);
    }
    if (ev.target.closest?.('button, input, select, textarea, a, [contenteditable], dialog')) return;
    const k = (ev.key || '').toLowerCase();
    if (k === ' ') {
      ev.preventDefault();
      setPaused(!paused);
    } else if (k === 'f' && fullscreenOK) {
      ev.preventDefault();
      toggleFullscreen();
    } else if (k === 'a') {
      ev.preventDefault();
      tvShowAgents();
    } else if (k === 'r' && tabs.length > 1) {
      ev.preventDefault();
      tvShowAll(!allOn);
    } else if (k === '3' && allOn && graph3d) {
      ev.preventDefault();
      setAllView(allView === '3d' ? '2d' : '3d', { save: false }); // la vista conjunta: tarjetas o todos en 3D
    }
  });

  el.view3d.addEventListener('click', () => setView('3d'));
  el.view2d.addEventListener('click', () => setView('2d'));
  if (!graph3d) el.view3d.disabled = true;
  function renderWebglNote() {
    el.view3d.title = graph3d ? '' : t(q3d === '2d' ? 'quality.off' : 'webgl.missing');
  }

  /** Se perdió el contexto de WebGL del 3D. Con la página a la vista, el equipo se quedó sin memoria de video: se baja un
      nivel en vivo, y por debajo de `low` queda la vista 2D, sin 3D. Con la página en el fondo no: el celular (iOS Safari,
      Chrome de Android) suelta la GPU de la página que pasa al fondo, y bajar ahí dejaría guardado un nivel de menos por
      cada cambio de app. Entonces se espera a que la página vuelva a verse y se rearma en el mismo nivel, una sola vez. */
  let back3d = null; // el oyente que espera a que la página vuelva a verse, si hay uno
  function lost3d(old) {
    if (old !== graph3d || back3d) return; // uno que ya se desechó, o que ya espera
    if (document.visibilityState !== 'hidden') return swap3d(old, GB.quality.lower(q3d));
    back3d = () => {
      if (document.visibilityState === 'hidden') return;
      document.removeEventListener('visibilitychange', back3d);
      back3d = null;
      if (old === graph3d) swap3d(old, q3d);
    };
    document.addEventListener('visibilitychange', back3d);
  }

  /** Cambia el 3D caído por uno en `level` (avisando igual que al arrancar), o por ninguno con `2d`. El caído se va con su
      contenedor, que se cambia por uno limpio: así no quedan sus etiquetas ni lo que escuchaba ahí. */
  function swap3d(old, level) {
    const focused = el.graph3d.contains(document.activeElement);
    old.dispose();
    const wrap = blank3d.cloneNode(false);
    wrap.hidden = el.graph3d.hidden;
    el.graph3d.replaceWith(wrap);
    el.graph3d = wrap;
    graph3d = null;
    q3d = level;
    if (q3d !== '2d') {
      try {
        if (fit3d()) graph3d = make3d(q3d);
      } catch (err) {
        console.warn('La vista 3D no está disponible:', err);
      }
      if (!graph3d) q3d = '2d';
    }
    director = graph3d?.director || null;
    if (graph3d) {
      // lo que tenía el 3D caído: su modo, su giro, la pausa, el director y lo que se dibujaba
      if (old.galaxy !== graph3d.galaxy) graph3d.setGalaxy(old.galaxy);
      graph3d.spin = old.spin;
      graph3d.setHold(paused);
      graph3d.setColumns?.(columnsEl.checked);
      if (pathShas) graph3d.setPathFilter?.(pathShas);
      graph3d.select(graph2d.selSha);
      if (active) graph3d.world?.load(active.key);
      director?.setTV(!!old.director?.tv);
      director?.setOn(!!old.director?.on);
      if (lastRender && !replay.active) graph3d.update(lastRender.L, withFolds(liveCtx(lastRender.data, true)));
      paintAgentGraph(lastRender?.data);
    }
    el.view3d.disabled = !graph3d;
    renderWebglNote();
    setPressed(el.spinBtn, !!graph3d?.spin);
    setPressed(el.galaxyBtn, !!graph3d?.galaxy);
    renderDirector();
    setView(view, false, { agents: true }); // la misma vista con el 3D nuevo o, sin 3D, la 2D (sin guardarla)
    if (!graph3d) setAllView(allView, { save: false }); // la vista conjunta, en tarjetas
    if (focused) (graph3d ? el.graph3d : el.graph).focus({ preventScroll: true });
  }
  if (graph3d && EMBED && GB.embedOptions(location.search)?.spin === false) graph3d.spin = false; // &spin=0: capa quieta, sin guardarlo
  setPressed(el.spinBtn, !!graph3d?.spin);
  el.spinBtn.addEventListener('click', () => {
    graph3d?.setSpin(!graph3d.spin);
    setPressed(el.spinBtn, !!graph3d?.spin);
  });
  const embedView = EMBED ? GB.embedOptions(location.search)?.view || '' : ''; // &view=2d|3d: la vista de la capa, sin guardarla
  setView(embedView || U.store.get('view', '3d'), !embedView && q3d !== '2d'); // con el 3D apagado por su nivel, la 2D no se guarda
  if (!EMBED && U.store.get('agentsView', false) === true) setAgentsView(true, { save: false }); // se dejó en la vista de agentes
  director?.setOn(!!U.store.get('director', false));
  renderDirector();
  renderPause();
  renderWebglNote();

  /* ---------- ajustes ---------- */

  /** Abre Ajustes con el foco en `focus` (el campo del token de GitHub, si no se dice otro). */
  function openSettings(focus = el.tokenInput) {
    el.tokenInput.value = settings.token;
    el.gitlabTokenInput.value = settings.gitlabToken;
    el.codebergTokenInput.value = settings.codebergToken;
    el.bitbucketTokenInput.value = settings.bitbucketToken;
    el.azureTokenInput.value = settings.azureToken;
    el.hfTokenInput.value = settings.hfToken;
    el.bbdcTokenInput.value = settings.bbdcToken;
    el.forgeTokenInput.value = settings.forgeToken;
    renderAccountRows(settings.accounts);
    renderProfiles();
    for (const [input, toggle] of tokenFields) {
      input.type = 'password';
      toggle.textContent = t('settings.show');
    }
    el.depth.value = settings.depth;
    el.marks.checked = settings.marks;
    el.cvd.checked = settings.cvd;
    el.voice.checked = voiceOn;
    showVoice();
    el.quietFrom.value = quietHours?.from || '';
    el.quietTo.value = quietHours?.to || '';
    pairQuiet();
    // el sitio de Jira es del repo a la vista (ítem 244): sin repo, el campo no se ve
    el.jiraField.hidden = !active || allOn;
    el.jiraRepo.textContent = active && !allOn ? nameOf(active) : '';
    el.jiraInput.value = active && !allOn ? GB.jira.siteFor(active.key) || '' : '';
    errorReports.show();
    for (const f of hookFields) {
      f.input.value = hookUrls[f.service];
      f.warn();
      f.state.textContent = '';
      const on = GB.hooks.chosen(hookPrefs, f.service);
      for (const box of f.boxes) box.checked = on.includes(box.dataset.event);
    }
    if (typeof el.dialog.showModal === 'function') el.dialog.showModal();
    else el.dialog.setAttribute('open', '');
    (focus instanceof HTMLElement ? focus : el.tokenInput).focus();
  }

  function closeSettings() {
    if (typeof el.dialog.close === 'function') el.dialog.close();
    else el.dialog.removeAttribute('open');
  }

  /* Las otras cuentas de GitHub en Ajustes: una fila por cuenta (y una vacía si no hay ninguna), cada una con su
     dueño, su token, mostrar y quitar, y «Agregar una cuenta» hasta GitHubSource.MAX_ACCOUNTS. Las filas se rehacen
     desde sus valores al agregar o quitar, así su número y sus nombres accesibles siguen el orden. */
  /** Lo escrito en las filas, en orden ({ owner, token } de cada una, aunque esté vacía). */
  const readAccountRows = () =>
    [...el.accountsList.querySelectorAll('.account')].map((row) => ({ owner: row.querySelector('.account-owner').value, token: row.querySelector('.account-token').value }));

  /** Dibuja las filas de `list` (al menos una) y, si se pide, deja el foco en el dueño de la fila `focusAt`. */
  function renderAccountRows(list, focusAt = -1) {
    const rows = (list.length ? list : [{ owner: '', token: '' }]).slice(0, GB.GitHubSource.MAX_ACCOUNTS);
    el.accountsList.replaceChildren(
      ...rows.map(({ owner, token }, i) => {
        const row = document.createElement('fieldset');
        row.className = 'account';
        row.innerHTML = `
          <legend id="account-legend-${i + 1}"></legend>
          <div class="field-row">
            <input class="account-owner" id="account-owner-${i + 1}" type="text" autocomplete="off" spellcheck="false" maxlength="39" placeholder="org">
            <button type="button" class="btn btn-ghost account-remove" id="account-remove-${i + 1}" aria-labelledby="account-remove-${i + 1} account-legend-${i + 1}"></button>
          </div>
          <div class="field-row">
            <input class="account-token" id="account-token-${i + 1}" type="password" autocomplete="off" spellcheck="false">
            <button type="button" class="btn btn-ghost account-toggle"></button>
          </div>`;
        const ownerIn = row.querySelector('.account-owner');
        const tokenIn = row.querySelector('.account-token');
        const toggle = row.querySelector('.account-toggle');
        ownerIn.value = owner;
        tokenIn.value = token;
        toggle.addEventListener('click', () => {
          tokenIn.type = tokenIn.type === 'password' ? 'text' : 'password';
          showToggle(tokenIn, toggle);
        });
        row.querySelector('.account-remove').addEventListener('click', () => {
          const left = readAccountRows();
          left.splice(i, 1);
          renderAccountRows(left, Math.min(i, Math.max(0, left.length - 1)));
        });
        return row;
      }),
    );
    labelAccountRows();
    if (focusAt >= 0) el.accountsList.querySelectorAll('.account-owner')[focusAt]?.focus();
  }

  /** Los textos de las filas, en el idioma activo: el número de cada cuenta, los nombres de sus campos y sus botones. */
  function labelAccountRows() {
    el.accountsList.querySelectorAll('.account').forEach((row, i) => {
      row.querySelector('legend').textContent = t('settings.account', { n: i + 1 });
      row.querySelector('.account-owner').setAttribute('aria-label', t('settings.accountOwner'));
      row.querySelector('.account-token').setAttribute('aria-label', t('settings.accountToken'));
      row.querySelector('.account-remove').textContent = t('settings.accountRemove');
      showToggle(row.querySelector('.account-token'), row.querySelector('.account-toggle'));
    });
    el.accountAdd.hidden = el.accountsList.children.length >= GB.GitHubSource.MAX_ACCOUNTS;
  }

  /* Los perfiles en Ajustes: uno por fila, con su nombre (se cambia ahí mismo) y, menos el que está en uso, «Usar» y
     «Quitar». Todo vale al momento, sin «Guardar»: elegir o crear uno guarda lo de ahora y recarga la página con lo suyo. */
  const otherProfiles = () => {
    const state = PROFILES ? GB.profiles.read(U.store) : null;
    return state ? state.list.filter((p) => p.id !== state.active) : [];
  };
  const profileNote = (key, params) => (el.profilesStatus.textContent = key ? t(key, params) : '');

  /** Guarda el cambio y abre el otro perfil; sin sitio donde guardarlo, no cambia nada y lo dice. */
  function goToProfile(next) {
    if (!next) return;
    if (!GB.profiles.commit(U.store, next.state, next.live)) {
      if (el.dialog.open) profileNote('profile.full');
      else feed.toast({ kind: 'other', title: i18n.msg('profile.full'), time: Date.now() });
      return;
    }
    leaving = true;
    location.replace(GB.profiles.urlFor(location.href));
  }
  // siempre sobre lo guardado ahora, no sobre lo de esta ventana: otra pudo cambiar el perfil, y las claves de siempre son del suyo
  const useProfile = (id) => goToProfile(GB.profiles.change(GB.profiles.read(U.store), GB.profiles.now(U.store), id));
  function addProfile() {
    const name = el.profileName.value.trim();
    el.profileName.setCustomValidity(name ? '' : t('profile.needName')); // el globo del navegador lo dice y el lector de pantalla lo lee
    if (!name) return el.profileName.reportValidity();
    goToProfile(GB.profiles.create(GB.profiles.read(U.store), GB.profiles.now(U.store), { id: 'p' + Date.now().toString(36), name, first: t('profile.first') }));
  }

  function renderProfiles() {
    el.profilesBox.hidden = !PROFILES;
    if (!PROFILES) return;
    const state = GB.profiles.read(U.store);
    profileNote('');
    el.profileName.value = '';
    el.profileName.disabled = el.profileAdd.disabled = (state?.list.length || 0) >= GB.profiles.MAX;
    el.profilesList.hidden = !state;
    el.profilesList.replaceChildren(
      ...(state?.list || []).map((p) => {
        const inUse = p.id === state.active;
        const row = document.createElement('li');
        row.className = 'field-row';
        row.innerHTML = `<input class="profile-rename" type="text" autocomplete="off" maxlength="${GB.profiles.NAME_MAX}">
          <button type="button" class="btn btn-ghost profile-use"></button>
          ${inUse || p.main ? '' : '<button type="button" class="btn btn-ghost profile-remove"></button>'}`;
        const [name, use, drop] = row.children;
        name.value = p.name;
        name.setAttribute('aria-label', t('profile.name'));
        use.textContent = t(inUse ? 'profile.current' : 'profile.use');
        use.disabled = inUse;
        use.setAttribute('aria-label', `${use.textContent}: ${p.name}`);
        name.addEventListener('change', () => {
          const old = GB.profiles.read(U.store);
          if (old && !GB.profiles.commit(U.store, GB.profiles.rename(old, p.id, name.value))) profileNote('profile.full');
          p.name = GB.profiles.read(U.store)?.list.find((x) => x.id === p.id)?.name || p.name;
          name.value = p.name;
          use.setAttribute('aria-label', `${use.textContent}: ${p.name}`);
          drop?.setAttribute('aria-label', `${drop.textContent}: ${p.name}`);
        });
        use.addEventListener('click', () => useProfile(p.id));
        if (drop) {
          drop.textContent = t('settings.accountRemove');
          drop.setAttribute('aria-label', `${drop.textContent}: ${p.name}`);
          drop.addEventListener('click', () => {
            if (!window.confirm(t('profile.confirm', { name: p.name }))) return;
            const old = GB.profiles.read(U.store);
            if (old) GB.profiles.commit(U.store, GB.profiles.remove(old, p.id));
            renderProfiles();
            el.profileName.focus(); // la fila con el foco ya no está
          });
        }
        return row;
      }),
    );
  }
  el.profileAdd.addEventListener('click', addProfile);
  // Intro en un nombre no es «Guardar Ajustes»: crea el perfil, o deja el nombre puesto
  el.profilesBox.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' || ev.target.tagName !== 'INPUT') return;
    ev.preventDefault();
    if (ev.target === el.profileName) addProfile();
    else ev.target.blur();
  });
  // otra ventana cambió de perfil: esta deja de guardar, y su dirección ya no arrastra sus repos al recargar
  let staleSaid = false;
  if (PROFILES)
    addEventListener('storage', (ev) => {
      if ((ev.key !== null && !ev.key.endsWith(':profiles')) || leaving || staleSaid || ownsFollowed()) return;
      staleSaid = true;
      setUrlRepos([]);
      feed.toast({ kind: 'other', title: i18n.msg('profile.stale'), time: Date.now() });
    });

  el.accountAdd.addEventListener('click', () => {
    const rows = readAccountRows();
    renderAccountRows([...rows, { owner: '', token: '' }], rows.length);
  });

  /** Los avisos de Ajustes (solo escritorio): por servicio, su URL, los eventos que recibe y una prueba. */
  const hookFields = !desktop
    ? []
    : GB.hooks.SERVICES.map((service) => {
        const name = { slack: 'Slack', discord: 'Discord', teams: 'Microsoft Teams', mattermost: 'Mattermost', googlechat: 'Google Chat', matrix: 'Matrix (hookshot)', ntfy: 'ntfy', gotify: 'Gotify', zulip: 'Zulip' }[service];
        const row = document.createElement('div');
        row.className = 'field hook';
        const events = GB.hooks.EVENTS.map(
          (e) => `<label><input type="checkbox" data-event="${e}"> <span>${U.esc(t('kind.' + { ci: 'ci-fail' }[e] || e))}</span></label>`,
        ).join('');
        row.innerHTML = `
          <label for="hook-${service}">${U.esc(t('settings.webhook', { service: name }))} <span class="opt">${U.esc(t('settings.optional'))}</span></label>
          <div class="field-row">
            <input id="hook-${service}" type="password" autocomplete="off" spellcheck="false" placeholder="${{ slack: 'https://hooks.slack.com/services/…', discord: 'https://discord.com/api/webhooks/…', teams: 'https://….logic.azure.com/workflows/…', mattermost: 'https://mattermost.example.com/hooks/…', googlechat: 'https://chat.googleapis.com/v1/spaces/…/messages?key=…&token=…', matrix: 'https://matrix.example.com/webhook/…', ntfy: 'https://ntfy.sh/…', gotify: 'https://gotify.example.com/message?token=…', zulip: 'https://example.zulipchat.com/api/v1/external/slack_incoming?api_key=…&stream=…' }[service]}">
            <button type="button" class="btn btn-ghost hook-toggle"></button>
            <button type="button" class="btn btn-ghost hook-test">${U.esc(t('settings.hooksTest'))}</button>
          </div>
          <div class="hook-events">${events}</div>
          ${service === 'ntfy' ? `<p class="hook-warn" id="hook-guess" role="status"></p>` : ''}
          <span class="hook-state" role="status"></span>`;
        el.hooksList.append(row);
        el.hooksBox.hidden = false;
        const field = { service, input: row.querySelector('input[type=password]'), toggle: row.querySelector('.hook-toggle'), state: row.querySelector('.hook-state'), boxes: [...row.querySelectorAll('[data-event]')] };
        const guess = row.querySelector('.hook-warn');
        field.warn = () => guess && (guess.textContent = GB.hooks.guessable(field.input.value) ? t('settings.hooksGuess') : '');
        field.input.addEventListener('change', field.warn); // al salir del campo: a medio escribir, todo tema es corto
        row.querySelector('.hook-test').addEventListener('click', async () => {
          const url = field.input.value.trim();
          field.state.textContent = '';
          try {
            hookUrls[service] = url;
            await desktop.setToken(url, service);
            const r = url ? await desktop.webhook(service, { repo: 'GraphBranch', kind: t('settings.hooksTest'), title: t('settings.hooksTestMsg') }) : { ok: false };
            field.state.textContent = t(r.ok ? 'settings.hooksOk' : 'settings.hooksFail');
          } catch {
            field.state.textContent = t('settings.hooksFail');
          }
        });
        return field;
      });

  /* El reporte de errores opcional con Sentry en la web: el mismo puente que el de escritorio (state, set, report),
     pero aquí. Solo existe si quien publica la página dejó su DSN en index.html con tools/sentry-web.mjs (un
     <meta name="sentry-dsn">) y el host de ingestión de ese DSN está en connect-src del CSP: sin los dos, no se
     ofrece (un DSN sin su host no podría salir). Lo prendido queda en este navegador (solo `true` cuenta), y
     js/sentry.js (la misma limpieza y el mismo sobre que el escritorio) se carga solo al mandar el primer informe:
     quien no lo prende no baja nada ni escucha nada. En escritorio manda el proceso principal y esto no corre. */
  function webErrors() {
    const meta = document.querySelector('meta[name="sentry-dsn"]');
    const dsn = meta?.content?.trim() || '';
    if (desktop || HOST || !dsn) return null; // en el anfitrión, el marco no tiene red propia
    let origin = '';
    try {
      const u = new URL(dsn);
      // lo mismo que pide parseDsn de js/sentry.js (que se carga después): un DSN que no lo cumple no se ofrece
      if (u.protocol === 'https:' && /^[\w-]{8,64}$/.test(u.username) && !u.search && !u.hash && /^\/(?:.*\/)?\d{1,20}$/.test(u.pathname)) origin = u.origin;
    } catch {
      /* no es una URL: no se ofrece */
    }
    const csp = document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content || '';
    const connect = (/(?:^|;)\s*connect-src\s+([^;]*)/.exec(csp)?.[1] || '').trim().split(/\s+/);
    if (!origin || !connect.includes(origin)) return null;
    const KEY = 'errorReports';
    const on = () => U.store.get(KEY, false) === true;
    let client = null;
    // js/sentry.js, una vez y solo cuando hay algo que mandar; si no carga (sin red), no se insiste en esta visita
    const load = () =>
      (client ||= new Promise((resolve, reject) => {
        if (GB.sentry) return resolve(GB.sentry);
        const s = document.createElement('script');
        s.src = 'js/sentry.js';
        s.onload = () => (GB.sentry ? resolve(GB.sentry) : reject(new Error('js/sentry.js no se cargó')));
        s.onerror = () => reject(new Error('js/sentry.js no se cargó'));
        document.head.append(s);
      }).then((S) =>
        S.createClient({
          dsn,
          isEnabled: on,
          fetch: (url, init) => fetch(url, init),
          auth: 'query',
          surface: 'web',
          fileOf: S.baseFileOf(new URL('./', location.href).href),
          release: meta.dataset.release || '',
          environment: meta.dataset.environment || '',
          os: S.osName(navigator),
        }),
      ));
    const state = () => ({ available: true, enabled: on() });
    return {
      state: async () => state(),
      async set(value) {
        U.store.set(KEY, value === true ? true : null);
        return state();
      },
      report: (rec, names) => load().then((c) => c.report(rec, names)),
    };
  }

  /* El reporte de errores opcional con Sentry: en la app de escritorio lo manda el proceso principal
     (electron/sentry.js) y en la web, webErrors. Ajustes lo ofrece solo si hay un DSN, apagado mientras quien usa la
     app no lo prenda; prendido, la página escucha sus errores sin atrapar y los pasa al puente junto con los nombres
     que conoce (repos, alias, ramas, autores) para que se quiten antes de mandarlos. En escritorio, el DSN y el envío
     nunca están en la página. */
  const errorReports = (() => {
    const bridge = desktop?.errors || webErrors();
    let state = { available: false, enabled: false };
    let listening = false;
    /** Los nombres de lo cargado que no pueden salir en un informe, hasta 5000. */
    function knownNames() {
      const out = new Set();
      const add = (v) => typeof v === 'string' && v.trim().length >= 3 && out.size < 5000 && out.add(v.trim());
      try {
        for (const g of groups) add(g.name); // los nombres de los proyectos los escribe la persona
        for (const tab of tabs) {
          const data = tab.source?.data;
          add(tab.key);
          add(tab.alias);
          if (!data) continue;
          add(data.repo?.owner);
          add(data.repo?.name);
          if (data.repo?.owner && data.repo?.name) add(`${data.repo.owner}/${data.repo.name}`);
          for (const name of data.branches?.keys?.() || []) add(name);
          for (const c of data.commits?.values?.() || []) {
            add(c.author?.login);
            add(c.author?.name);
            if (out.size >= 5000) break;
          }
          for (const p of data.pulls?.values?.() || []) add(p.user?.login);
        }
      } catch {
        /* a medio cargar: se manda con lo que se juntó, y el proceso principal quita igual lo que reconoce */
      }
      return [...out];
    }
    /* Como el proceso principal, hasta 10 por sesión y cada error una vez: un error en cada cuadro de una animación
       no junta los nombres 60 veces por segundo. Un fallo aquí no puede volver a disparar 'error'. */
    const seen = new Set();
    const send = (kind, err) => {
      try {
        const e = err && typeof err === 'object' ? err : { message: String(err ?? '') };
        const rec = { kind, type: String(e.name || ''), message: String(e.message || ''), stack: String(e.stack || '') };
        const key = `${kind}|${rec.type}|${rec.message}|${rec.stack.split('\n')[1] || ''}`;
        if (seen.has(key) || seen.size >= 10) return;
        seen.add(key);
        bridge.report(rec, knownNames()).catch(() => {});
      } catch {
        /* un error raro (un getter que lanza): no se informa */
      }
    };
    const onError = (ev) => send('error', ev.error || { message: ev.message });
    const onRejection = (ev) => send('rejection', ev.reason);
    function listen(on) {
      if (on === listening) return;
      listening = on;
      const fn = on ? 'addEventListener' : 'removeEventListener';
      window[fn]('error', onError);
      window[fn]('unhandledrejection', onRejection);
    }
    function apply(s) {
      state = { available: !!s?.available, enabled: !!s?.available && !!s?.enabled };
      el.errorsField.hidden = !state.available;
      el.errorsReport.checked = state.enabled;
      listen(state.enabled);
    }
    if (bridge) bridge.state().then(apply, () => apply(null));
    return {
      /** Al abrir Ajustes: la casilla como está guardado. */
      show: () => (el.errorsReport.checked = state.enabled),
      /** Al guardar Ajustes: si cambió, se guarda en el proceso principal y se empieza o deja de escuchar. */
      save() {
        if (!bridge || !state.available || el.errorsReport.checked === state.enabled) return;
        bridge.set(el.errorsReport.checked).then(apply, (err) => console.error('No se pudo guardar el informe de errores:', err));
      },
    };
  })();

  /** Los campos de los tokens, cada uno con su botón de mostrar u ocultar. */
  const tokenFields = [
    [el.tokenInput, el.tokenToggle],
    [el.gitlabTokenInput, el.gitlabTokenToggle],
    [el.codebergTokenInput, el.codebergTokenToggle],
    [el.bitbucketTokenInput, el.bitbucketTokenToggle],
    [el.azureTokenInput, el.azureTokenToggle],
    [el.hfTokenInput, el.hfTokenToggle],
    [el.bbdcTokenInput, el.bbdcTokenToggle],
    [el.forgeTokenInput, el.forgeTokenToggle],
    ...hookFields.map((f) => [f.input, f.toggle]),
  ];
  const showToggle = (input, toggle) => (toggle.textContent = input.type === 'password' ? t('settings.show') : t('settings.hide'));

  el.settingsBtn.addEventListener('click', () => openSettings());
  if (HOST) el.settingsBtn.hidden = true; // los tokens y los avisos son del anfitrión (el aviso de token tampoco sale)
  $('#token-banner-btn').addEventListener('click', () => openSettings());
  el.settingsCancel.addEventListener('click', closeSettings);
  for (const [input, toggle] of tokenFields) {
    toggle.addEventListener('click', () => {
      input.type = input.type === 'password' ? 'text' : 'password';
      showToggle(input, toggle);
    });
  }
  el.tokenClear.addEventListener('click', () => {
    el.tokenInput.value = '';
    el.gitlabTokenInput.value = '';
    el.codebergTokenInput.value = '';
    el.bitbucketTokenInput.value = '';
    el.azureTokenInput.value = '';
    el.hfTokenInput.value = '';
    el.bbdcTokenInput.value = '';
    el.forgeTokenInput.value = '';
    renderAccountRows([]);
    for (const f of hookFields) {
      f.input.value = '';
      f.warn();
    }
    el.tokenInput.focus();
  });
  el.settingsForm.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const before = { ...settings };
    settings.token = el.tokenInput.value.trim();
    settings.gitlabToken = el.gitlabTokenInput.value.trim();
    settings.codebergToken = el.codebergTokenInput.value.trim();
    settings.bitbucketToken = el.bitbucketTokenInput.value.trim();
    settings.azureToken = el.azureTokenInput.value.trim();
    settings.hfToken = el.hfTokenInput.value.trim();
    if (BITBUCKET_URL) settings.bbdcToken = el.bbdcTokenInput.value.trim(); // sin servidor elegido, el campo no se ve y lo guardado queda como está
    if (FORGE_URL) settings.forgeToken = el.forgeTokenInput.value.trim();
    const accountsStored = GB.GitHubSource.packAccounts(readAccountRows()); // una fila sin dueño o sin token no es una cuenta
    settings.accounts = GB.GitHubSource.unpackAccounts(accountsStored);
    const bbdcStored = GB.BitbucketServerSource.pack(settings.bbdcToken, BITBUCKET_URL) || null;
    const forgeStored = GB.CodebergSource.pack(settings.forgeToken, FORGE_URL) || null;
    settings.depth = Math.max(10, Math.min(100, Number(el.depth.value) || 40));
    settings.marks = el.marks.checked;
    const voiceChanged = !!voice && el.voice.checked !== voiceOn;
    if (voiceChanged) {
      voiceOn = el.voice.checked;
      U.store.set('voice', voiceOn || null);
      if (voiceOn) voice.say([{ text: t('settings.voiceSample') }]);
      else voice.stop();
    }
    const quietBefore = JSON.stringify(quietHours);
    quietHours = el.quietFrom.value && el.quietTo.value ? { from: el.quietFrom.value, to: el.quietTo.value } : null;
    const quietChanged = JSON.stringify(quietHours) !== quietBefore;
    if (quietChanged) U.store.set('quiet', quietHours);
    if (desktop) {
      const failed = (err) => console.error('No se pudo guardar el token:', err);
      desktop.setToken(settings.token).then(showTokenWhere, failed);
      desktop.setToken(settings.gitlabToken, 'gitlab').catch(failed);
      desktop.setToken(settings.codebergToken, 'codeberg').catch(failed);
      desktop.setToken(settings.bitbucketToken, 'bitbucket').catch(failed);
      desktop.setToken(settings.azureToken, 'azure').catch(failed);
      desktop.setToken(settings.hfToken, 'huggingface').catch(failed);
      if (BITBUCKET_URL) desktop.setToken(bbdcStored || '', 'bitbucketdc').catch(failed);
      if (FORGE_URL) desktop.setToken(forgeStored || '', 'forgejo').catch(failed);
      desktop.setToken(accountsStored, 'github2').catch(failed);
    } else {
      U.secret.set('token', settings.token || null);
      U.secret.set('gitlabToken', settings.gitlabToken || null);
      U.secret.set('codebergToken', settings.codebergToken || null);
      U.secret.set('bitbucketToken', settings.bitbucketToken || null);
      U.secret.set('azureToken', settings.azureToken || null);
      U.secret.set('hfToken', settings.hfToken || null);
      if (BITBUCKET_URL) U.secret.set('bbdcToken', bbdcStored);
      if (FORGE_URL) U.secret.set('forgeToken', forgeStored);
      U.secret.set('account2', accountsStored || null);
    }
    U.store.set('depth', settings.depth);
    U.store.set('marks', settings.marks ? null : false);
    settings.cvd = el.cvd.checked;
    U.store.set('cvd', settings.cvd ? true : null);
    showCvd();
    for (const f of hookFields) {
      hookUrls[f.service] = f.input.value.trim();
      hookPrefs[f.service] = f.boxes.filter((b) => b.checked).map((b) => b.dataset.event);
      desktop.setToken(hookUrls[f.service], f.service).catch((err) => console.error('No se pudo guardar el webhook:', err));
    }
    if (hookFields.length) U.store.set('hooks', hookPrefs);
    if (active && !allOn && !el.jiraField.hidden) {
      // sin consultas: la ficha y el panel de actividad vuelven a armar sus enlaces con el sitio nuevo
      const jira = GB.jira.setSite(active.key, el.jiraInput.value);
      for (const g of [graph2d, graph3d]) if (g?.ctx) g.ctx.jira = jira;
      feed.relocalize();
    }
    errorReports.save();
    closeSettings();
    renderMineBtn();
    // se reconecta lo que cambió: un token de GitLab nuevo no gasta la cuota de GitHub. Si no cambió
    // nada, todo, como dice el botón
    const changed = (tab) =>
      settings.depth !== before.depth || settings.marks !== before.marks || ({ gitlab: settings.gitlabToken !== before.gitlabToken, codeberg: settings.codebergToken !== before.codebergToken, bitbucket: settings.bitbucketToken !== before.bitbucketToken, forgejo: settings.forgeToken !== before.forgeToken, azure: settings.azureToken !== before.azureToken, huggingface: settings.hfToken !== before.hfToken, gerrit: false, bitbucketdc: settings.bbdcToken !== before.bbdcToken }[tab.source.host] ?? (settings.token !== before.token || accountsStored !== GB.GitHubSource.packAccounts(before.accounts)));
    // encender la voz, elegir las horas o los colores no pide nada
    const quietly = voiceChanged || quietChanged || settings.cvd !== before.cvd;
    if (quietly && !realTabs().some(changed) && settings.token === before.token) return;
    if (realTabs().length && (realTabs().some(changed) || !quietly)) reconnectAll(realTabs().some(changed) ? changed : undefined);
    else if (!realTabs().length) el.tokenBanner.hidden = true;
    // un token nuevo de GitHub importa solo sus repos y los de sus organizaciones; sin token, lo importado se olvida
    if (!settings.token) {
      U.store.set('mine', null);
      U.store.set('mineMax', null);
    }
    else if (settings.token !== before.token) connectAccount({ auto: true });
  });

  /** En la app de escritorio, los avisos de Ajustes dicen si los tokens quedan cifrados ('keychain') o no ('plain'). */
  function showTokenWhere(where) {
    const keychain = where === 'keychain';
    el.tokenWhere.dataset.i18n = keychain ? 'settings.tokenWhereKeychain' : 'settings.tokenWherePlain';
    el.gitlabTokenWhere.dataset.i18n = keychain ? 'settings.gitlabTokenWhereKeychain' : 'settings.gitlabTokenWherePlain';
    el.codebergTokenWhere.dataset.i18n = keychain ? 'settings.codebergTokenWhereKeychain' : 'settings.codebergTokenWherePlain';
    el.bitbucketTokenWhere.dataset.i18n = keychain ? 'settings.bitbucketTokenWhereKeychain' : 'settings.bitbucketTokenWherePlain';
    el.azureTokenWhere.dataset.i18n = keychain ? 'settings.azureTokenWhereKeychain' : 'settings.azureTokenWherePlain';
    el.hfTokenWhere.dataset.i18n = keychain ? 'settings.hfTokenWhereKeychain' : 'settings.hfTokenWherePlain';
    for (const note of [el.tokenWhere, el.gitlabTokenWhere, el.codebergTokenWhere, el.bitbucketTokenWhere, el.azureTokenWhere, el.hfTokenWhere]) note.textContent = t(note.dataset.i18n);
    bbdcWhere = keychain ? 'settings.bbdcTokenWhereKeychain' : 'settings.bbdcTokenWherePlain';
    renderBbdcField();
    renderForgeField();
  }

  /** El campo del token de un Bitbucket propio: solo con un servidor elegido (?bitbucket=, --bitbucket-url=), y su aviso nombra ese host. */
  let bbdcWhere = 'settings.bbdcTokenWhere';
  function renderBbdcField() {
    el.bbdcTokenField.hidden = !BITBUCKET_URL;
    el.bbdcTokenWhere.textContent = BITBUCKET_URL ? t(bbdcWhere, { host: new URL(BITBUCKET_URL).host }) : '';
  }
  renderBbdcField();

  /** El campo del token de un Forgejo/Gitea propio: igual, solo con ?forge= / --forge-url=. Usa los avisos del Bitbucket propio (dicen lo mismo). */
  function renderForgeField() {
    el.forgeTokenField.hidden = !FORGE_URL;
    el.forgeTokenWhere.textContent = FORGE_URL ? t(bbdcWhere, { host: new URL(FORGE_URL).host }) : '';
  }
  renderForgeField();

  /** En la app de escritorio, el ícono de la bandeja y su aviso van en el idioma de la página. */
  function sendDesktopLabels() {
    desktop?.setLabels({ show: t('tray.show'), quit: t('tray.quit'), hiddenTitle: t('tray.hiddenTitle'), hiddenBody: t('tray.hiddenBody') });
  }

  async function loadDesktopToken() {
    let { token, where } = await desktop.getToken();
    // la primera versión de escritorio lo dejaba en localStorage, sin cifrar: pasa al llavero y se borra de ahí
    const legacy = U.store.get('token', '');
    if (legacy) {
      if (!token) where = await desktop.setToken((token = legacy));
      U.store.set('token', null);
    }
    settings.token = token;
    settings.gitlabToken = (await desktop.getToken('gitlab')).token;
    settings.codebergToken = (await desktop.getToken('codeberg')).token;
    settings.bitbucketToken = (await desktop.getToken('bitbucket')).token;
    settings.azureToken = (await desktop.getToken('azure')).token;
    settings.hfToken = (await desktop.getToken('huggingface')).token;
    if (BITBUCKET_URL) settings.bbdcToken = GB.BitbucketServerSource.unpack((await desktop.getToken('bitbucketdc')).token, BITBUCKET_URL);
    if (FORGE_URL) settings.forgeToken = GB.CodebergSource.unpack((await desktop.getToken('forgejo')).token, FORGE_URL);
    settings.accounts = GB.GitHubSource.unpackAccounts((await desktop.getToken('github2')).token);
    for (const service of GB.hooks.SERVICES) hookUrls[service] = (await desktop.getToken(service)).token;
    showTokenWhere(where);
  }

  /* filtro de ramas: en repos grandes se aplica en GitHub (con token) */
  let filterTimer = null;
  el.branchFilter.addEventListener('input', () => {
    clearTimeout(filterTimer);
    filterTimer = setTimeout(() => {
      const q = el.branchFilter.value.trim();
      if (source && !source.data.repo.demo) U.store.set('filter:' + repoKey(), q || null);
      source?.setFilter(q);
    }, 450);
  });

  /* ---------- idioma ---------- */

  function fillLanguages() {
    el.langSelect.innerHTML = i18n.locales
      .map((l) => `<option value="${U.esc(l.code)}" lang="${U.esc(l.code)}">${U.esc(l.name)}</option>`)
      .join('');
    el.langSelect.value = i18n.locale;
    const current = i18n.locales.find((l) => l.code === i18n.locale);
    el.langBtn.title = `${t('ctl.language')}: ${current ? current.name : i18n.locale}`;
    $('#lang-code').textContent = i18n.locale.toUpperCase();
  }

  fillLanguages();
  el.langSelect.addEventListener('change', () => i18n.setLocale(el.langSelect.value));

  /* al cambiar de idioma se vuelve a dibujar todo lo que tiene texto (lo estático ya lo tradujo i18n.apply) */
  i18n.onChange(() => {
    voice?.stop(); // lo que esperaba está en el idioma de antes
    feed.setBaseTitle(pageTitle(source?.data.repo)); // i18n.apply acaba de traducir el <title>: vuelve el del repo, con su contador
    setRecUI(!!recorder);
    sendDesktopLabels();
    fillLanguages();
    setView(view, !tv.on);
    renderPause();
    renderWebglNote();
    for (const [input, toggle] of tokenFields) showToggle(input, toggle);
    labelAccountRows();
    if (el.dialog.open) renderProfiles();
    if (el.groupsDialog.open) renderGroupsDialog();
    renderBbdcField();
    renderForgeField();
    el.repoInput.setCustomValidity('');
    graph2d.relocalize();
    graph3d?.relocalize();
    replay.relocalize();
    lowerThird(null);
    tvTick();
    renderGame();
    feed.relocalize();
    renderTabs();
    overview.relocalize();
    allSpace?.relocalize();
    editor.relocalize();
    if (allOn) renderAllSum();
    diffView.relocalize();
    if (lp.dialog.open) lpRender();
    if (agentsOn && source) renderAgents();
    if (!source) return;
    // la demo inventa mensajes, incidencias y comentarios en el idioma activo: se reinicia para no mezclarlos
    if (source.data.repo.practice) practice.render(); // su historia no se inventa: se queda como está
    else if (source.data.repo.demo) return startDemo();
    renderRepo(source.data.repo);
    if (lastRender) renderStats(lastRender.data, lastRender.L);
    renderBitacoraCard(true);
    if (el.bitacora.open) renderBitacora();
    renderStatus();
    if (overlayState) showOverlay(overlayState.kind, overlayState.message, overlayState.fatal);
  });

  /* ---------- arranque ---------- */

  let urlRepos = [];
  let initialTV = false;
  let initialReplay = null; // ?replay=2026-09-01..2026-09-14&title=…: arranca el Replay con ese tramo en cuanto hay historia
  let initialPractice = null; // ?practice=3, ?practice=next o ?practice=<código>: un ejercicio de Aprender git, de la lista, el próximo o de quien enseña
  let initialAll = null; // ?all=1 o ?all=0: la vista conjunta al abrir (sin decirlo, la que se recuerda)
  try {
    const q0 = new URLSearchParams(location.search);
    initialBitacora = !EMBED && q0.has('bitacora') && !/^(0|false|no|off)$/i.test(q0.get('bitacora'));
    initialHealth = !EMBED && GB.health.healthParam(q0);
    initialAgents = !EMBED && GB.agents.openParam(q0);
    const ig = EMBED ? null : GB.agents.graphParam(q0); // ?interactions=1 manda sobre lo guardado (y =0 lo apaga)
    if (ig != null) setAgentGraph(ig, { save: false });
    else if (agentGraph) setUrlParam('interactions', '1');
    showForks = GB.health.forksParam(q0);
  } catch {
    /* sin query string */
  }
  try {
    const q = new URLSearchParams(location.search);
    // ?repo=a/b&repo=c/d (o separados por comas): los repos a seguir, el primero a la vista
    urlRepos = q.getAll('repo').flatMap((r) => r.split(',')).map((r) => r.trim()).filter(Boolean);
    if (HOST) urlRepos = urlRepos.slice(0, 1); // en el anfitrión, un repo: sin pestañas no se podría pasar a otro
    // compartido desde el menú del móvil (share_target del manifiesto): ese repo se abre a la vista, y los
    // ?shared_*= salen de la dirección (recargar o copiar el enlace no los arrastra; ?repo= lo pone saveTabs)
    const shared = EMBED || HOST ? '' : U.sharedRepo(q);
    if (shared) urlRepos.unshift(shared);
    if (U.SHARE_PARAMS.some((k) => q.has(k))) {
      const url = new URL(location.href);
      for (const k of U.SHARE_PARAMS) url.searchParams.delete(k);
      try {
        history.replaceState(null, '', url);
      } catch {
        /* algunos visores no permiten cambiar la URL */
      }
    }
    // ?practice=next: el primer ejercicio sin resolver, como el botón (el acceso directo del ícono de la app instalada)
    const exercise = EMBED ? '' : (q.get('practice') || '').trim();
    initialPractice = exercise === 'next' ? {} : exercise ? GB.gitsim.decodeExercise(exercise) : null;
    if (initialPractice) initialPractice.solution = q.get('solution') === '1'; // ?solution=1: muestra la solución propuesta, si el ejercicio la trae
    initialReplay = GB.Replay.paramsOf(q);
    initialPath = EMBED ? '' : GB.search.pathParam(q);
    initialAuthor = EMBED ? '' : GB.search.authorParam(q);
    initialFirstParent = !EMBED && q.has('firstparent') ? GB.search.firstParentParam(q) : null;
    initialBranchView = EMBED ? null : GB.search.branchViewParam(q);
    initialQuery = EMBED ? '' : GB.search.queryParam(q);
    initialText = !EMBED && GB.textview.openParam(q);
    initialPr = EMBED ? 0 : GB.search.prParam(q);
    initialCommit = EMBED ? '' : GB.search.commitParam(q);
    wantProject = EMBED ? null : GB.project.param(q); // ?project=dueño/N: el tablero de ese GitHub Project, junto al grafo
    initialProject = !!wantProject;
    el.projectBtn.hidden = !wantProject;
    initialConflicts = !EMBED && GB.health.conflictsParam(q);
    initialTV = !EMBED && !HOST && q.has('tv') && !/^(0|false|no|off)$/i.test(q.get('tv'));
    initialAll = EMBED ? false : GB.overview.allParam(q);
    const av = EMBED ? null : GB.allspace.viewParam(q); // ?all=3d: la vista conjunta en 3D (sin guardarlo)
    if (av) allView = av;
  } catch {
    /* sin query string */
  }

  /** Sigue los repos guardados y los de la URL; muestra el de la URL, el último que se miraba o el primero. */
  function start() {
    renderMineBtn();
    wantAll = !EMBED && !HOST && !initialCommit && (initialAll ?? (!initialTV && !initialAgents && U.store.get('all', false) === true)); // con ?tv=1 o ?agents=, que la vista conjunta taparía, solo si la URL lo pide
    // en el anfitrión, solo los de ?repo=: nada de lo guardado en este navegador
    const saved = HOST ? null : U.store.get('repos', null);
    const shown = HOST ? null : U.store.get('repo', null);
    const list = EMBED || HOST ? [] : Array.isArray(saved) ? saved : typeof shown === 'string' ? [shown] : []; // antes se seguía uno solo
    const parse = (input) => (typeof input === 'string' && U.parseRepo(input)) || null;
    const repos = new Map(); // clave -> repo: los guardados y después los de la URL, sin repetir
    for (const p of [...list, ...urlRepos].map(parse)) if (p && !repos.has(keyOf(p))) repos.set(keyOf(p), p);
    // pasado el tope quedan fuera los guardados del final, no los que pide la URL
    const asked = new Set(urlRepos.map(parse).filter(Boolean).map(keyOf));
    for (const k of [...repos.keys()].reverse()) if (repos.size > MAX_REPOS && !asked.has(k)) repos.delete(k);
    for (const p of [...repos.values()].slice(0, MAX_REPOS)) addTab(sourceFor(p));
    const want = parse(urlRepos[0]) || parse(shown);
    const first = (want && tabs.find((x) => x.key === keyOf(want))) || tabs[0];
    if (initialCommit && first) commitTab = first.key;
    if (!first) startDemo();
    else {
      startTab(first);
      tabs.filter((x) => x !== first).forEach((x, i) => startTab(x, (i + 1) * STAGGER));
      showTab(first);
    }
    // ?repo=org:nombre: sus repos se suman después, con la lista de GitHub (en el anfitrión no: no se sigue ninguna)
    for (const input of HOST ? [] : urlRepos) {
      if (parse(input)) continue;
      const grp = U.parseGroup(input);
      const who = !grp && U.parseOwner(input);
      if (grp) connectGroup(grp.group);
      else if (who) connectOwner(who);
    }
    const embedTitle = EMBED ? GB.embedOptions(location.search)?.title || '' : ''; // &title=: rótulo propio sobre la capa
    if (embedTitle) {
      const el = document.createElement('div');
      el.className = 'embed-title';
      el.textContent = embedTitle;
      el.setAttribute('aria-hidden', 'true'); // el h1 del repo sigue siendo el título para los lectores
      document.querySelector('.graph-stage')?.appendChild(el);
    }
    const rotate = EMBED ? GB.embedOptions(location.search)?.rotate || 0 : 0; // &rotate=30: la capa pasa de un repo a otro
    if (rotate)
      setInterval(() => {
        const live = tabs.filter((x) => !x.demo);
        if (live.length > 1) showTab(live[(live.indexOf(active) + 1) % live.length]);
      }, rotate * 1000);
    if (!HOST) {
      // las organizaciones seguidas: su lista y sus eventos (en el anfitrión no hay ninguna)
      setTimeout(refreshOwners, 5000 + Math.max(20, tabs.length) * STAGGER);
      setInterval(refreshOwners, OWNER_REFRESH);
      setTimeout(pollOrgEvents, 8000 + Math.max(20, tabs.length) * STAGGER);
      setInterval(pollOrgEvents, ORG_EVENTS_EVERY);
    }
    if (initialPractice) {
      if (initialPractice.custom) startPractice(null, GB.gitsim.customExercise(initialPractice.custom), initialPractice.solution);
      else startPractice(initialPractice.index);
    }
    if (initialTV) setTV(true); // ?tv=1: pensado para dejar la URL abierta en una pantalla
    // con un token de GitHub que este navegador nunca importó, sus repos y los de sus organizaciones se importan solos
    // (no con ?repo=, que pide algo concreto, ni con un ejercicio de Aprender git)
    // y si los importó con el tope anterior y lo llenó, los que quedaron fuera se suman ahora, sin cambiar lo que se ve
    if (!HOST && !EMBED && settings.token && !urlRepos.length && !initialPractice) {
      if (!mineSeen()) connectAccount({ auto: true });
      else if (cutImport(list.length)) connectAccount({ auto: true, stay: true });
    }
  }
  if (desktop) {
    sendDesktopLabels();
    loadDesktopToken().catch((err) => console.error('No se pudo leer el token:', err)).finally(start);
  } else start();
})(window.GB);
