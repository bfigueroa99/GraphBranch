/* GraphBranch — utilidades compartidas. Scripts clásicos (sin módulos) para que
   index.html funcione también abierto directamente desde el disco (file://). */
window.GB = window.GB || {};

(function (GB) {
  'use strict';

  const U = {};

  U.$ = (sel, root = document) => root.querySelector(sel);
  U.$$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  U.esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  /** Solo http(s): una URL que llega de la API no puede ser javascript:, data: ni otro esquema. */
  U.safeUrl = (u) => (typeof u === 'string' && /^https?:\/\//i.test(u) ? u : '');

  U.shortSha = (sha) => (sha || '').slice(0, 7);
  U.firstLine = (msg) => String(msg || '').split('\n')[0].trim();
  U.truncate = (s, n) => {
    if (s.length <= n) return s;
    let end = n - 1;
    const c = s.charCodeAt(end - 1);
    if (c >= 0xd800 && c <= 0xdbff) end--; // no partir un par sustituto (emoji, kanji raros)
    return s.slice(0, end) + '…';
  };

  /* fechas, números y tiempos relativos según el idioma activo (ver i18n.js) */
  U.timeAgo = (ms, now) => GB.i18n.timeAgo(ms, now);
  /** La fecha del evento más viejo de una página que llegó llena (puede haber más atrás), o null si llegó entera. */
  U.fullPageFrom = (list, size) => {
    if (!Array.isArray(list) || list.length < size) return null;
    const times = list.map((e) => Date.parse(e?.created_at)).filter(Boolean);
    return times.length ? Math.min(...times) : null;
  };
  /** Copia un texto y lo dice en `note` (una región viva). Sin permiso del portapapeles nunca se queda callado: hace lo que diga `failed`, o deja el
      texto escrito en la nota para copiarlo a mano. */
  U.copy = async (text, note, failed) => {
    note.textContent = ''; // el «Copiado.» de la vez anterior no puede quedar si esta falla
    try {
      await navigator.clipboard.writeText(text);
      note.textContent = GB.i18n.t('digest.copied');
    } catch {
      if (failed) failed();
      else note.innerHTML = `<code dir="ltr">${U.esc(text)}</code>`;
    }
  };
  /** Lo mismo con lo escrito en un campo: si no se puede, queda seleccionado y la nota lo dice. */
  U.copyField = (field, note) =>
    U.copy(field.value, note, () => {
      field.focus();
      field.select();
      note.textContent = GB.i18n.t('clone.copyFail');
    });
  U.fmtDate = (ms) => GB.i18n.fmtDate(ms);
  U.fmtDateTime = (ms) => GB.i18n.fmtDateTime(ms);
  U.fmtNum = (n) => GB.i18n.fmtNum(n);
  /** Los issues que cierra un PR al fusionarse (ítem 283), listos para mostrar: `{ list: [{ ref, title, url }], more }`, o null sin
      ninguno. `ref` es «#12», o «otro/repo#12» si es de otro. Vienen de afuera: se validan aquí. */
  U.prCloses = (closes) => {
    const list = (Array.isArray(closes?.list) ? closes.list : []).filter((i) => Number.isInteger(i?.number) && i.number > 0).map((i) => ({ ref: `${i.repo || ''}#${i.number}`, title: String(i.title || ''), url: i.url || null }));
    return list.length ? { list, more: Math.max(0, (Number.isInteger(closes.total) ? closes.total : 0) - list.length) } : null;
  };
  /** En una línea: «#12, otro/repo#7, +2», aislado de izquierda a derecha. */
  U.prClosesText = (c) => `\u2066${[...c.list.map((i) => i.ref), ...(c.more ? [`+${U.fmtNum(c.more)}`] : [])].join(', ')}\u2069`;
  /** El tamaño de un PR (ítem 254): { add, del, files } si los tres son enteros de 0 en adelante, o null (otra forja, un
      dato roto). Viene de afuera: se valida aquí y se muestra con U.prSizeText. */
  U.prSize = (add, del, files) => ([add, del, files].every((v) => Number.isInteger(v) && v >= 0) ? { add, del, files } : null);
  /** «+120 −8 · 4 archivos», con los números del idioma. «+120 −8» va aislado de izquierda a derecha (U+2066…U+2069): en
      árabe o en hebreo, los signos sin un número delante se irían al otro lado («120+ 8−»). */
  U.prSizeText = (size) => `\u2066+${U.fmtNum(size.add)} −${U.fmtNum(size.del)}\u2069 · ${GB.i18n.t('galaxy.files', { n: size.files })}`;
  U.fmtUsd = (n) => GB.i18n.fmtUsd(n);
  U.dayKey = (ms) => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  };

  /** Acepta "owner/repo", URLs de GitHub (https o ssh) y quita ".git". Un repo de Bitbucket Cloud, con su URL de bitbucket.org o como "bitbucket:espacio/repo": devuelve { host: 'bitbucket', owner, name }. Un repo de Codeberg va con su
      URL de codeberg.org o como "codeberg:dueño/repo": devuelve { host: 'codeberg', owner, name }. Un servidor propio de Forgejo/Gitea
      (?forge=) va con su URL o como "forgejo:dueño/repo": { host: 'forgejo', owner, name }. Un proyecto de GitLab, con
      sus subgrupos, va con su URL de gitlab.com (también la de una rama o un archivo, o ssh) o como
      "gitlab:grupo/proyecto": devuelve { host: 'gitlab', owner: 'grupo/sub', name: 'proyecto' }. */
  U.forgeBase = ''; // la dirección de un Forgejo/Gitea propio (?forge=, --forge-url=): sus URLs también se reconocen, como "forgejo:dueño/repo" (ver app.js)
  U.bitbucketBase = ''; // la dirección de un Bitbucket Data Center/Server propio (?bitbucket=, --bitbucket-url=): sus URLs también se reconocen, como "bitbucketdc:CLAVE/repo" (ver app.js)
  U.gitlabBase = ''; // la dirección de un GitLab propio (?gitlab=, --gitlab-url=): sus URLs también se reconocen (ver app.js)
  /** Las primeras partes de una ruta de huggingface.co que no son el dueño de un modelo: las páginas del Hub (los
      datasets y los spaces van aparte, con su tipo delante). */
  const HF_RESERVED = new Set('api blog changelog chat collections datasets docs enterprise join learn login models new notifications organizations papers posts pricing search settings spaces tasks'.split(' '));
  U.parseRepo = (input) => {
    // un repo de esta máquina (app de escritorio): local:<id de la carpeta>/<nombre>; el id lo da el proceso principal
    const here = String(input || '').trim().match(/^local:([0-9a-f]{12})\/(.{1,200})$/);
    if (here) return { host: 'local', owner: here[1], name: here[2] };
    const s = String(input || '').trim().replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/\.git$/, '');
    // un GitLab propio: su URL https (con la ruta en que cuelgue) o git@host: por ssh; se compara por prefijo exacto, no por subcadena
    let own = null;
    if (U.gitlabBase) {
      const base = U.gitlabBase.replace(/\/+$/, '');
      const ssh = `git@${base.replace(/^https:\/\//, '')}`;
      const lower = s.toLowerCase();
      if (lower.startsWith(base.toLowerCase() + '/')) own = [null, s.slice(base.length + 1)];
      else if (/^[^/]+$/.test(base.slice(8)) && lower.startsWith(ssh.toLowerCase() + ':')) own = [null, s.slice(ssh.length + 1)];
    }
    // un Forgejo/Gitea propio: su URL https (o git@host: por ssh), también por prefijo exacto
    if (U.forgeBase) {
      const base = U.forgeBase.replace(/\/+$/, '');
      const ssh = `git@${base.replace(/^https:\/\//, '')}`;
      const lower = s.toLowerCase();
      let rest = null;
      if (lower.startsWith(base.toLowerCase() + '/')) rest = s.slice(base.length + 1);
      else if (/^[^/]+$/.test(base.slice(8)) && lower.startsWith(ssh.toLowerCase() + ':')) rest = s.slice(ssh.length + 1);
      else if (/^forgejo:/i.test(s)) rest = s.slice(8);
      if (rest !== null) {
        const parts = rest.split('/').filter(Boolean);
        if (parts.length < 2 || !parts.slice(0, 2).every((p) => /^[\w.-]+$/.test(p) && !/^\.+$/.test(p))) return null;
        return { host: 'forgejo', owner: parts[0], name: parts[1] };
      }
    }
    // un Bitbucket Data Center/Server propio: projects/CLAVE/repos/repo, users/ana/repos/repo o scm/clave/repo.git bajo su dirección
    if (U.bitbucketBase) {
      const base = U.bitbucketBase.replace(/\/+$/, '');
      const lower = s.toLowerCase();
      let owner = null;
      let name = null;
      if (lower.startsWith(base.toLowerCase() + '/')) {
        const parts = s.slice(base.length + 1).split('/').filter(Boolean);
        if ((parts[0] === 'projects' || parts[0] === 'users') && parts[2] === 'repos') [owner, name] = [parts[0] === 'users' ? '~' + parts[1] : parts[1], parts[3]];
        else if (parts[0] === 'scm') [owner, name] = [parts[1], parts[2]];
        else return null;
      } else if (/^bitbucketdc:/i.test(s)) [owner, name] = s.slice(12).split('/').filter(Boolean);
      if (owner !== null) {
        if (!owner || !name || !/^~?[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(name) || /^\.+$/.test(owner.replace(/^~/, '')) || /^\.+$/.test(name)) return null;
        return { host: 'bitbucketdc', owner, name };
      }
    }
    const lab = own || s.match(/^gitlab:(.+)$/i) || s.match(/gitlab\.com[/:](.+)$/i);
    if (lab) {
      const parts = lab[1].split('/-/')[0].split('/').filter(Boolean);
      if (parts.length < 2 || !parts.every((p) => /^[\w.-]+$/.test(p) && !/^\.+$/.test(p))) return null;
      return { host: 'gitlab', owner: parts.slice(0, -1).join('/'), name: parts[parts.length - 1] };
    }
    // un servidor Gerrit (solo en la app de escritorio, ítem 240): gerrit:host/proyecto, donde el proyecto puede llevar
    // barras (gerrit:android-review.googlesource.com/platform/build). También con https:// delante, o la ruta de un
    // cambio (host/c/proyecto/+/123) o de la admin (host/admin/repos/proyecto). El host va en el dueño, como los
    // subgrupos de GitLab: el mismo proyecto en dos servidores tiene su clave y su pestaña
    const ge = s.match(/^gerrit:(?:https?:\/\/)?(.+)$/i);
    if (ge) {
      const parts = ge[1].split(/[?#]/)[0].split('/').filter(Boolean);
      const host = (parts.shift() || '').toLowerCase();
      if (!/^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(host) || /(?:^|\.)localhost$/.test(host)) return null;
      if (parts[0] === 'admin' && parts[1] === 'repos') parts.splice(0, 2);
      else if (parts[0] === 'c' && parts.includes('+')) parts.splice(parts.indexOf('+')), parts.shift();
      if (parts.length) parts[parts.length - 1] = parts[parts.length - 1].replace(/,[a-z]+$/, '').replace(/\.git$/, '');
      if (!parts.length || parts.length > 10 || !parts.every((p) => /^[\w.-]{1,100}$/.test(p) && !/^\.+$/.test(p))) return null;
      return { host: 'gerrit', owner: [host, ...parts.slice(0, -1)].join('/'), name: parts[parts.length - 1] };
    }
    // el Hub de Hugging Face: huggingface:dueño/modelo o la URL de un modelo en huggingface.co (o hf.co), también la de
    // una rama, un archivo o un commit. Un dataset o un space lleva su tipo delante (huggingface:datasets/dueño/nombre,
    // huggingface.co/spaces/dueño/nombre…) y su tipo queda en el dueño, como los subgrupos de GitLab: así su clave, su
    // pestaña y lo que se guarda no se mezclan con los de un modelo homónimo. Las páginas del Hub que no son un repo, no
    const hf = s.match(/^huggingface:(.+)$/i) || s.match(/^(?:https?:\/\/)?(?:www\.)?(?:huggingface|hf)\.co\/(.+)$/i);
    if (hf) {
      const parts = hf[1].split(/[?#]/)[0].split('/').filter(Boolean);
      const kind = /^(datasets|spaces)$/i.test(parts[0] || '') ? parts.shift().toLowerCase() : '';
      if (parts.length < 2 || (!kind && HF_RESERVED.has(parts[0].toLowerCase()))) return null;
      const [owner, name] = [parts[0], parts[1].replace(/\.git$/, '')];
      if (![owner, name].every((p) => /^[\w.-]{1,96}$/.test(p) && !/^\.+$/.test(p))) return null;
      return { host: 'huggingface', owner: kind ? `${kind}/${owner}` : owner, name };
    }
    // Azure DevOps: azure:org/proyecto/repo, dev.azure.com/org/proyecto/_git/repo (con o sin usuario@, o una ruta dentro) o git@ssh.dev.azure.com:v3/org/proyecto/repo
    const az = s.match(/^azure:(.+)$/i) || s.match(/^https:\/\/(?:[^@/]+@)?dev\.azure\.com\/(.+)$/i) || s.match(/^(?:ssh:\/\/)?git@ssh\.dev\.azure\.com[:/]v3\/(.+)$/i);
    if (az) {
      let parts;
      try {
        parts = az[1].split('/').filter(Boolean).map(decodeURIComponent);
      } catch {
        return null;
      }
      const git = parts.indexOf('_git');
      // la URL web lleva `_git` entre el proyecto y el repo (y sin proyecto aparte, el repo se llama como él); las demás formas, org/proyecto/repo
      if (git > -1) parts = git === 1 ? [parts[0], parts[2], parts[2]] : git === 2 ? [parts[0], parts[1], parts[3]] : [];
      else parts = parts.slice(0, 3);
      if (parts.length < 3 || !parts.every((p) => p && p.length <= 100 && !/^\.+$/.test(p) && !/[\\/?#%:@\u0000-\u001f]/.test(p))) return null;
      return { host: 'azure', owner: `${parts[0]}/${parts[1]}`, name: parts[2].replace(/\.git$/, '') };
    }
    const bb = s.match(/^bitbucket:(.+)$/i) || s.match(/bitbucket\.org[/:](.+)$/i);
    if (bb) {
      const parts = bb[1].split('/').filter(Boolean);
      if (parts.length < 2 || !parts.slice(0, 2).every((p) => /^[\w.-]+$/.test(p) && !/^\.+$/.test(p))) return null;
      return { host: 'bitbucket', owner: parts[0], name: parts[1].replace(/\.git$/, '') };
    }
    const cb = s.match(/^codeberg:(.+)$/i) || s.match(/codeberg\.org[/:](.+)$/i);
    if (cb) {
      const parts = cb[1].split('/').filter(Boolean);
      if (parts.length < 2 || !parts.slice(0, 2).every((p) => /^[\w.-]+$/.test(p) && !/^\.+$/.test(p))) return null;
      return { host: 'codeberg', owner: parts[0], name: parts[1] };
    }
    const m = s.match(/github\.com[/:]([\w.-]+)\/([\w.-]+)/i) || s.match(/^([\w.-]+)\/([\w.-]+)$/);
    return m && !/^\.+$/.test(m[1]) && !/^\.+$/.test(m[2]) ? { owner: m[1], name: m[2] } : null;
  };

  /** Lo que llega al compartir hacia la PWA (el `share_target` del manifiesto: ?shared_url=, ?shared_text= y
      ?shared_title=, con nombres propios para no chocar con ?title= del Replay y de la capa):
      el primer enlace http(s) que parseRepo reconoce, buscado en ese orden. Muchas apps del móvil mandan
      el enlace dentro del texto («Mira esto https://github.com/a/b»), por eso se buscan los enlaces en
      los tres campos. Solo enlaces: un «a/b» suelto en un texto no es un repo. '' si no hay ninguno. */
  const SHARE_PARAMS = ['shared_url', 'shared_text', 'shared_title'];
  U.SHARE_PARAMS = SHARE_PARAMS;
  // rutas de github.com que no son un dueño: compartir la página de una de ellas no abre un repo
  const GITHUB_RESERVED = new Set('about apps codespaces collections contact customer-stories enterprise events explore features issues login logout marketplace new notifications orgs organizations pricing pulls search security settings site sponsors stars topics trending users'.split(' '));
  /** El host del enlace tiene que ser exactamente el de un servicio que se sigue (o el de un servidor propio ya configurado): «evil.example/github.com/a/b» o «gist.github.com» no cuentan. */
  const sharedHostOk = (link) => {
    let url;
    try {
      url = new URL(link);
    } catch {
      return false;
    }
    const host = url.hostname.toLowerCase();
    if (host === 'github.com' || host === 'www.github.com') return !GITHUB_RESERVED.has((url.pathname.split('/')[1] || '').toLowerCase());
    if (['gitlab.com', 'www.gitlab.com', 'codeberg.org', 'bitbucket.org', 'dev.azure.com', 'huggingface.co', 'hf.co'].includes(host)) return true;
    return [U.gitlabBase, U.forgeBase, U.bitbucketBase].some((base) => {
      try {
        return !!base && new URL(base).hostname.toLowerCase() === host;
      } catch {
        return false;
      }
    });
  };
  U.sharedRepo = (q) => {
    if (!q || typeof q.get !== 'function') return '';
    for (const key of SHARE_PARAMS) {
      // el enlace termina en el primer espacio o carácter que no es ASCII (la coma de ancho completo de «…/a/b，看»)
      const links = String(q.get(key) || '').slice(0, 4000).match(/https?:\/\/[!#-&(-;=?-~]+/gi) || [];
      for (const raw of links) {
        const link = raw.replace(/[.,;:!?)\]}]+$/, ''); // la puntuación que cierra la frase no es del enlace
        const p = sharedHostOk(link) && U.parseRepo(link);
        if (p && p.host !== 'local') return link;
      }
    }
    return '';
  };

  /** Una organización o un usuario de GitHub entero: org:nombre, user:nombre, @nombre o la URL de su
      perfil (github.com/nombre, github.com/orgs/nombre). null si no es eso: un nombre suelto no
      cuenta, para no confundirlo con un repo mal escrito. Con /prefijo* detrás (org:curso/tarea-1-*),
      solo sus repos cuyo nombre empieza así: una tarea de GitHub Classroom, que crea un repo por
      estudiante con el prefijo de la tarea. La estrella es obligatoria: org:a/b no dice si es el repo
      a/b o los que empiezan con b. */
  U.parseOwner = (input) => {
    const s = String(input || '').trim().replace(/[?#].*$/, '').replace(/\/+$/, '');
    const m = s.match(/^(?:org:|user:|@)([^/]+)(?:\/([\w.-]{0,100})\*)?$/i) || s.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/(?:orgs\/)?([^/]+)$/i);
    // como GitHub: letras, números y guiones sueltos, sin guion al principio ni al final, hasta 39
    if (!m || !/^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/.test(m[1])) return null;
    return m[2] ? { owner: m[1], prefix: m[2] } : { owner: m[1] };
  };
  /** La clave con que se guarda una organización seguida (y su lista): su nombre, o nombre/prefijo* si es una tarea. */
  U.ownerKey = (who) => (who.prefix ? `${who.owner}/${who.prefix}*` : who.owner);
  /** ¿El repo `name` del dueño de `who` entra en lo que sigue? Sin prefijo, todos; con él, los que empiezan así (sin
      distinguir mayúsculas, como los nombres de GitHub). */
  U.ownerMatch = (who, name) => !who.prefix || String(name || '').toLowerCase().startsWith(who.prefix.toLowerCase());

  /** El reparto de «Mis repos»: de `lists` (una lista por dueño, de push más reciente primero, como las da ownerRepos)
      elige hasta `room` repos para abrir en pestañas, sin los que `isOpen(repo)` dice que ya están abiertos. Primero el
      más reciente de cada dueño que no tiene ninguno abierto (los dueños por ese push), así cada uno queda con una
      pestaña; con lo que sobra, los más recientes de todos. → los elegidos, de push más reciente primero. */
  U.spreadRepos = (lists, room, isOpen = () => false) => {
    const at = (p) => Date.parse(p.pushedAt) || 0;
    const byPush = (a, b) => at(b) - at(a);
    const all = (Array.isArray(lists) ? lists : []).map((l) => (Array.isArray(l) ? l.filter((p) => p && p.name) : []));
    const pick = new Map();
    const firsts = all.filter((l) => l.length && !l.some(isOpen)).map((l) => l[0]).sort(byPush);
    const rest = all.flat().filter((p) => !isOpen(p)).sort(byPush);
    for (const p of [...firsts, ...rest]) {
      if (pick.size >= room) break;
      const key = `${p.owner || ''}/${p.name}`.toLowerCase();
      if (!pick.has(key)) pick.set(key, p);
    }
    return [...pick.values()].sort(byPush);
  };

  /** Un grupo de GitLab entero: group:ruta (con subgrupos, `group:gitlab-org/ci-cd`) o la URL de su página
      (`gitlab.com/groups/ruta`, o la de un GitLab propio con `?gitlab=`). null si no es eso. */
  U.parseGroup = (input) => {
    const s = String(input || '').trim().replace(/[?#].*$/, '').replace(/\/+$/, '');
    let rest = (s.match(/^group:(.+)$/i) || [])[1];
    if (rest == null) {
      const bases = ['https://gitlab.com', 'https://www.gitlab.com', 'gitlab.com', 'www.gitlab.com'];
      if (U.gitlabBase) bases.push(U.gitlabBase.replace(/\/+$/, ''));
      const lower = s.toLowerCase();
      const base = bases.find((b) => lower.startsWith(b.toLowerCase() + '/groups/'));
      if (base) rest = s.slice(base.length + 8).split('/-/')[0];
    }
    const parts = String(rest || '').split('/').filter(Boolean);
    return parts.length && parts.every((p) => /^[\w.-]+$/.test(p) && !/^\.+$/.test(p)) ? { group: parts.join('/') } : null;
  };

  /** El alias de una pestaña: sin saltos ni espacios de más y de hasta ALIAS_MAX letras (vacío = sin alias). */
  U.ALIAS_MAX = 40;
  U.cleanAlias = (v) => (typeof v === 'string' ? [...v.replace(/\s+/g, ' ').trim()].slice(0, U.ALIAS_MAX).join('').trim() : '');

  /** La clave del texto del indicador de estado. Un 404 del repo, la cuota agotada, un repo vacío, un 5xx o un fallo del git de esta máquina dicen lo que son, no
      «Sin conexión» (en celular el indicador es lo único que se ve). null si el estado no existe. */
  const STATUS_KEYS = { loading: 'status.loading', live: 'status.live', limited: 'status.limited', paused: 'status.paused', error: 'status.error' };
  const STATUS_ERROR_KEYS = { notfound: 'status.errorNotFound', rate: 'status.errorRate', auth: 'status.errorAuth', empty: 'status.errorEmpty', http: 'status.errorService', graphql: 'status.errorService' };
  // un 407 (el proxy pide clave) o un 511 (el portal cautivo de la wifi) los da la red de la persona, no el servicio
  const OWN_NETWORK = [407, 511];
  U.statusKey = (s) =>
    (s?.state === 'error' && s.error?.git && 'status.errorGit') ||
    (s?.state === 'error' && !(s.error?.kind === 'http' && OWN_NETWORK.includes(s.error?.status)) && STATUS_ERROR_KEYS[s.error?.kind]) ||
    STATUS_KEYS[s?.state] ||
    null;

  /** Si `now` cae en las horas [from, to) del reloj de este equipo, cada una «HH:MM» (ítem 305: horas sin avisos). Cruza la
      medianoche cuando `to` es menor. Las dos iguales son el día entero. Sin las dos o con una que no se entiende, no. */
  U.inHours = (from, to, now = new Date()) => {
    const min = (s) => {
      const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(s ?? ''));
      return m ? m[1] * 60 + +m[2] : NaN;
    };
    const [a, b] = [min(from), min(to)];
    const n = now.getHours() * 60 + now.getMinutes();
    if (Number.isNaN(a) || Number.isNaN(b)) return false;
    return a < b ? n >= a && n < b : n >= a || n < b;
  };

  /** localStorage envuelto: puede no existir o lanzar (modo privado, sandbox). Un valor guardado que no es
      del tipo del `fallback` (lista, texto, número, booleano) está corrupto: se devuelve el `fallback`. */
  U.store = {
    get(key, fallback) {
      try {
        const v = localStorage.getItem('graphbranch:' + key);
        if (v == null) return fallback;
        const got = JSON.parse(v);
        if (fallback == null) return got;
        return Array.isArray(fallback) ? (Array.isArray(got) ? got : fallback) : typeof got === typeof fallback && got !== null && !Array.isArray(got) ? got : fallback;
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try {
        if (value == null) localStorage.removeItem('graphbranch:' + key);
        else localStorage.setItem('graphbranch:' + key, JSON.stringify(value));
      } catch {
        /* sin almacenamiento: la app funciona igual */
      }
    },
  };

  /** Los tokens de la web. En `<usuario>.github.io` el origen lo comparten todos los proyectos del usuario, y un
      `localStorage` ahí lo lee cualquiera de ellos: el token vive en `sessionStorage` (se pierde al cerrar la
      pestaña) y el que ya estuviera en `localStorage` pasa a la sesión y se borra. Lo mismo en el panel de la
      extensión de VS Code (su `vscode-session.js` pone `GBSessionSecrets`): el servidor local cambia de puerto, y
      con él de origen, en cada sesión, así que un token en `localStorage` se quedaría en el disco, en un origen
      que nadie vuelve a abrir. En otro origen sigue en `store`. */
  U.secret = {
    shared: () =>
      (typeof window !== 'undefined' && window.GBSessionSecrets === true) ||
      /\.github\.io$/i.test((typeof location !== 'undefined' && location.hostname) || ''),
    get(key, fallback) {
      if (!U.secret.shared()) return U.store.get(key, fallback);
      try {
        const own = sessionStorage.getItem('graphbranch:' + key);
        if (own != null) return JSON.parse(own);
      } catch {
        /* sin sessionStorage: se sigue con lo que haya en localStorage */
      }
      const old = U.store.get(key, fallback);
      if (old && old !== fallback) {
        U.secret.set(key, old);
        U.store.set(key, null);
      }
      return old;
    },
    set(key, value) {
      if (!U.secret.shared()) return U.store.set(key, value);
      U.store.set(key, null);
      try {
        if (value == null) sessionStorage.removeItem('graphbranch:' + key);
        else sessionStorage.setItem('graphbranch:' + key, JSON.stringify(value));
      } catch {
        /* sin almacenamiento: la app funciona igual */
      }
    },
  };

  U.initials = (name) => {
    const parts = String(name || '?').replace(/[^\p{L}\p{M}\p{N} ]/gu, ' ').trim().split(/\s+/);
    const first = (w) => Array.from(w || '?')[0]; // por carácter, no por unidad UTF-16
    return (first(parts[0]) + (parts.length > 1 ? first(parts[parts.length - 1]) : '')).toUpperCase();
  };

  U.hash = (s) => {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  };

  /** Avatar: imagen real si hay URL; si falla o no existe, iniciales. Dentro de otra app (?host=1, js/host.js), siempre las
      iniciales: el marco no tiene red propia y la imagen (de avatars.githubusercontent.com, gitlab.com o codeberg.org) no
      se pide. */
  U.avatarHTML = (actor, size = 20) => {
    const name = actor?.login || actor?.name || '?';
    const init = U.esc(U.initials(actor?.name || name));
    const tint = U.hash(name) % 6;
    const fallback = `<span class="avatar avatar-i t${tint}" style="--sz:${size}px" aria-hidden="true">${init}</span>`;
    if (!actor?.avatar || GB.host?.active) return fallback;
    const src = actor.avatar + (actor.avatar.includes('?') ? '&' : '?') + 's=' + size * 2;
    return `<img class="avatar" style="--sz:${size}px" src="${U.esc(src)}" alt="" loading="lazy" data-fb="${U.esc(fallback)}">`;
  };

  /* El CSP de index.html no permite manejadores en línea (onerror=…). Los errores de carga de
     una imagen no burbujean, pero sí se capturan en el documento: así sirve para todas. */
  document.addEventListener(
    'error',
    (ev) => {
      const img = ev.target;
      if (img instanceof HTMLImageElement && img.dataset.fb && img.parentNode) img.outerHTML = img.dataset.fb;
    },
    true,
  );

  /** Emisor mínimo de eventos para las fuentes de datos. */
  class Emitter {
    constructor() {
      this._handlers = {};
    }
    on(type, fn) {
      (this._handlers[type] ||= []).push(fn);
      return this;
    }
    emit(type, payload) {
      for (const fn of this._handlers[type] || []) {
        try {
          fn(payload);
        } catch (err) {
          console.error(err);
        }
      }
    }
  }
  U.Emitter = Emitter;

  /** Commits conocidos alcanzables desde `starts` (BFS). Devuelve {set, truncated}. */
  U.reachable = (commits, starts, limit = 100000) => {
    const set = new Set();
    let truncated = false;
    const queue = [...starts];
    for (let i = 0; i < queue.length && set.size < limit; i++) {
      const sha = queue[i];
      if (set.has(sha)) continue;
      const c = commits.get(sha);
      if (!c) {
        truncated = true;
        continue;
      }
      set.add(sha);
      for (const p of c.parents) if (!set.has(p)) queue.push(p);
    }
    return { set, truncated };
  };

  U.ancestors = (commits, start) => U.reachable(commits, [start]);

  /** Dónde se corta la historia cargada de una rama: bajando por el primer padre desde su cabeza `sha`, el
      primer padre que no está cargado (de ahí sigue «Cargar más»). null si la cabeza no está o se llega a la
      raíz del repo: no hay más que traer. */
  U.historyCut = (commits, sha) => {
    let c = sha ? commits.get(sha) : null;
    for (let i = 0; c && i <= commits.size; i++) {
      const p = c.parents[0];
      if (!p) return null;
      const next = commits.get(p);
      if (!next) return p;
      c = next;
    }
    return null;
  };

  U.matches = (name, filter) => !filter || name.toLowerCase().includes(filter.toLowerCase());

  /** Clases de <html> que no cambian colores: tv-idle solo esconde el puntero y la barra del modo TV. */
  const NOT_THEME = new Set(['tv-idle']);
  const themeClasses = (s) => new Set(String(s || '').split(/\s+/).filter((c) => c && !NOT_THEME.has(c)));

  /** ¿Pide más contraste el sistema? (ítem 278; con los colores forzados mandan los del sistema) */
  const CONTRAST = '(prefers-contrast: more) and (forced-colors: none)';
  U.moreContrast = () => !!window.matchMedia?.(CONTRAST).matches;

  /**
   * Avisa cuando cambia el tema: el del sistema, su contraste, `data-theme` o una clase de <html> que pueda
   * cambiar colores. Lo que no cambia nada (reescribir la misma clase, tv-idle) no avisa: el modo TV
   * toca tv-idle en cada movimiento del ratón y releer el tema redibuja el grafo entero.
   * Devuelve con qué dejar de avisar (el 3D que se desecha al perder su contexto de WebGL).
   */
  U.onThemeChange = (fn) => {
    const system = ['(prefers-color-scheme: dark)', CONTRAST].map((q) => window.matchMedia?.(q));
    for (const m of system) m?.addEventListener?.('change', fn);
    const root = document.documentElement;
    const watch = new MutationObserver((list) => {
      const now = themeClasses(root.className);
      const changed = list.some((m) => {
        if (m.attributeName !== 'class') return m.oldValue !== root.getAttribute(m.attributeName);
        const before = themeClasses(m.oldValue);
        return before.size !== now.size || [...before].some((c) => !now.has(c));
      });
      if (changed) fn();
    });
    watch.observe(root, { attributes: true, attributeFilter: ['data-theme', 'class'], attributeOldValue: true });
    return () => {
      for (const m of system) m?.removeEventListener?.('change', fn);
      watch.disconnect();
    };
  };

  /** Extrae el nombre de rama de un mensaje de merge típico de GitHub o git. */
  U.mergedBranchName = (message) => {
    const line = U.firstLine(message);
    let m = line.match(/^Merge pull request #\d+ from [^/\s]+\/(\S+)/);
    if (m) return m[1];
    m = line.match(/^Merge (?:remote-tracking )?branch '([^']+)'/);
    if (m) return m[1].replace(/^origin\//, '');
    return null;
  };

  /** Texto → base64 de sus bytes UTF-8, de a tramos (un archivo grande no revienta la pila). Las APIs de los
      servicios mandan y reciben así el contenido de un archivo (ver js/editor.js). */
  U.b64encode = (text) => {
    const bytes = new TextEncoder().encode(String(text ?? ''));
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  };

  /** base64 → { text, binary }: binary si los bytes no son UTF-8 válido o traen un byte nulo (no se editan como texto). */
  U.b64decode = (b64) => {
    let bin;
    try {
      bin = atob(String(b64 || '').replace(/\s+/g, ''));
    } catch {
      return { text: '', binary: true };
    }
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    if (bytes.includes(0)) return { text: '', binary: true };
    try {
      return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), binary: false };
    } catch {
      return { text: '', binary: true };
    }
  };

  /** ¿Es una ruta de archivo que se puede mandar a una API? Sin tramos vacíos, «.» ni «..»: en una URL se
      normalizan (también escapados como %2E) y el pedido iría a otro lugar de la API. */
  U.safePath = (path) => typeof path === 'string' && path.length > 0 && path.length <= 4096 && !path.includes('\0') && path.split('/').every((seg) => seg && seg !== '.' && seg !== '..');

  /** Una ruta de archivo para la URL de una API: cada tramo escapado, las barras como barras. */
  U.encPath = (path) => String(path || '').split('/').map(encodeURIComponent).join('/');

  GB.U = U;
})(window.GB);
