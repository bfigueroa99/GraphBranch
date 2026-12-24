/* GraphBranch — clonar o abrir el repo en otro programa (ítem 266): la dirección HTTPS del clon en cada servicio, el comando
   `git clone` (parcial, si el repo pesa mucho), los enlaces que abren el clon en un programa instalado, el `git switch` que trae una rama, el `git worktree` que la abre en otra carpeta, el `git cherry-pick -x` que lleva un commit a otra, el `git fetch` que trae el PR de un fork, la página que la abre en un Codespace y la que abre su pull request. Solo arma texto:
   no consulta nada. Ninguna dirección lleva un token: el permiso de un repo privado lo pide git al clonar.
   Lo que se copia va a una terminal, y git acepta nombres de rama como `$(orden)`: un nombre o una dirección con algo que
   una terminal pudiera interpretar no se ofrece, en vez de confiar en las comillas de cada una. */
(function (GB) {
  'use strict';

  const segs = (path) => String(path).split('/').map(encodeURIComponent).join('/');
  /** Una dirección https (o http, de un servidor propio) sin usuario, consulta ni nada que una terminal interprete. */
  const SAFE_URL = /^https?:\/\/[A-Za-z0-9.-]+(?::\d+)?(?:\/[A-Za-z0-9._~%+-]+)+$/;
  const SAFE_BRANCH = /^[\p{L}\p{N}_][\p{L}\p{M}\p{N}_./+@-]*$/u;

  /** La dirección para clonar el repo de una fuente, o '' si no la tiene (la demo, una carpeta de este equipo). */
  function urlOf(src) {
    const repo = src?.data?.repo;
    if (!repo || repo.demo || typeof repo.url !== 'string') return '';
    const url = {
      github: () => `${repo.url}.git`,
      gitlab: () => `${repo.url}.git`,
      codeberg: () => `${repo.url}.git`,
      forgejo: () => `${repo.url}.git`,
      bitbucket: () => `${repo.url}.git`,
      bitbucketdc: () => `${src.ep.web}/scm/${segs(src.owner)}/${segs(src.name)}.git`.replace('/%7E', '/~'),
      azure: () => repo.url, // …/_git/<repo>: la misma de la página
      huggingface: () => repo.url,
      gerrit: () => `${src.origin}/${segs(src.project)}`,
    }[src.host || 'github']?.();
    return url && SAFE_URL.test(url) ? url : '';
  }

  const command = (url) => (SAFE_URL.test(url) ? `git clone ${url}` : '');
  /** El clon parcial de un repo de más de PARTIAL_KB (ítem 337), o '' si pesa menos o no se sabe: trae todos los commits y baja el contenido de
      cada archivo cuando hace falta. Un servidor que no lo admite clona completo y git lo avisa. */
  const PARTIAL_KB = 500 * 1024;
  const partial = (url, sizeKB) => (sizeKB > PARTIAL_KB && command(url) ? `git clone --filter=blob:none ${url}` : '');

  /** Los programas que abren un clon desde un enlace. Los esquemas de Tower y de Sourcetree son los de la documentación de
      GitLab («Custom Git clients in the Code dropdown list»); el de VS Code, el de su extensión de Git. */
  const APPS = [
    { id: 'vscode', name: 'VS Code', href: (u) => `vscode://vscode.git/clone?url=${u}` },
    { id: 'tower', name: 'Tower', href: (u) => `gittower://openRepo/${u}` },
    { id: 'sourcetree', name: 'Sourcetree', href: (u) => `sourcetree://cloneRepo?cloneUrl=${u}` },
  ];
  const apps = (url) => (SAFE_URL.test(url) ? APPS.map((a) => ({ id: a.id, name: a.name, href: a.href(encodeURIComponent(url)) })) : []);

  /** El comando que trae una rama del repo a un clon ya hecho, o '' si su nombre no puede ir tal cual en una terminal. */
  const switchTo = (branch) => (SAFE_BRANCH.test(String(branch ?? '')) ? `git fetch origin && git switch ${branch}` : '');

  /** El comando que copia un commit sobre la rama en que está el clon (ítem 333), o '' si `sha` no es un SHA entero. Con `-x`, el
      mensaje del nuevo dice de qué commit salió: quien mire la rama de mantenimiento encuentra el original. Solo el SHA entero (40
      caracteres, o 64 en un repo con SHA-256): uno corto puede ser ambiguo en otro clon. La ficha no lo ofrece en una fusión, que
      git solo copia con `-m` y eligiendo un padre. */
  const pickOf = (sha) => (typeof sha === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(sha) ? `git cherry-pick -x ${sha.toLowerCase()}` : '');

  /** El comando que abre una rama en una carpeta nueva, al lado del clon (ítem 334), sin tocar lo que hay a medias en él. La carpeta es
      `<repo>-<rama>` con `-` en lugar de lo que no sea letra ASCII, número, punto o guion: así vale en cualquier sistema. En una carpeta de
      este equipo no hace falta traer nada. '' si el nombre no puede ir en una terminal o si el repo no se puede clonar. */
  function worktree(src, branch) {
    const own = src?.host === 'local';
    if (!SAFE_BRANCH.test(String(branch ?? '')) || !(own || urlOf(src))) return '';
    const slug = (s) => String(s || '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '');
    const dir = [slug(src.data?.repo?.name), slug(branch)].filter(Boolean).join('-') || 'rama';
    return `${own ? '' : 'git fetch origin && '}git worktree add ../${dir} ${branch}`;
  }

  /** El comando que dice qué cambió un push forzado (ítem 371), de la punta `was` a la nueva: `git range-diff` empareja los commits de las dos por su
      contenido. En los servicios que dejan pedir un commit por su identificador se traen las dos puntas, porque la vieja ya no está en ninguna
      rama; en los demás sirve si el clon ya la tenía. '' si no son dos commits o si el repo no se puede clonar. */
  function rangeDiff(src, was, now) {
    const own = src?.host === 'local';
    if (![was, now].every((s) => /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(s || '')) || was === now || !(own || urlOf(src))) return '';
    const both = ['github', 'gitlab', 'codeberg', 'forgejo'].includes(src.host || 'github') ? ` ${was} ${now}` : '';
    return `${own ? '' : `git fetch origin${both} && `}git range-diff ${was}...${now}`;
  }

  /** El comando que trae a un clon ya hecho los commits del PR `n`, aunque su rama esté en un fork (ítem 312): el servicio guarda la
      punta de cada PR en una referencia del repo. '' en un servicio que no la publica. Sin rama (`--detach`): así sirve otra vez
      cuando el PR avanza o reescribe su historia, y nunca pisa un commit propio. */
  function pullTo(src, n) {
    const host = src?.host || 'github';
    const ref = { github: 'pull', codeberg: 'pull', forgejo: 'pull', gitlab: 'merge-requests' }[host];
    return ref && Number.isInteger(n) && n > 0 && urlOf(src) ? `git fetch origin ${ref}/${n}/head && git switch --detach FETCH_HEAD` : '';
  }

  /** La página de GitHub que abre una rama en un Codespace (ítem 317), o '' si el repo no es de github.com. Con `quickstart`,
      GitHub ofrece retomar el que ya tengas de esa rama. Es solo un enlace: el nombre va codificado y no lleva token. */
  function codespace(src, branch) {
    const url = urlOf(src);
    const at = /^https:\/\/github\.com\/([^/]+\/[^/]+)\.git$/.exec(url);
    return at && branch ? `https://codespaces.new/${at[1]}/tree/${segs(branch)}?quickstart=1` : '';
  }

  /** La página de github.dev (el editor web de GitHub, gratis y sin máquina detrás; ítem 327) que abre el PR `pr`, o el repo en su rama
      por defecto. '' si el repo no es de github.com o si es otra rama sin PR: GitHub solo documenta el cambio de dominio en la
      dirección de un repo y en la de un PR. */
  function webEditor(src, branch, pr = null) {
    const at = /^https:\/\/github\.com\/([^/]+\/[^/]+)\.git$/.exec(urlOf(src));
    if (!at) return '';
    if (Number.isInteger(pr) && pr > 0) return `https://github.dev/${at[1]}/pull/${pr}`;
    return branch && branch === src.data.repo.defaultBranch ? `https://github.dev/${at[1]}` : '';
  }

  /** La página de GitHub que abre el pull request de una rama hacia la por defecto, con las dos ya puestas (ítem 331), o '' si no viene
      al caso: el repo no es de GitHub, la rama no tiene commits propios en lo cargado, ya hay un PR abierto desde ella o la lista
      de PRs no está completa y no se sabe. GitLab no documenta una dirección así. Es solo un enlace: el PR lo crea la persona. */
  function openPr(src, branch) {
    const data = src?.data;
    const base = data?.repo?.defaultBranch;
    if ((src?.host || 'github') !== 'github' || !urlOf(src) || !base || !branch || branch === base || !GB.textview.pullsComplete(data)) return '';
    const tip = data.branches.get(branch)?.sha;
    const from = data.branches.get(base)?.sha;
    if (!tip || !from || [...data.pulls.values()].some((p) => p.sameRepo && p.head === branch)) return '';
    const seen = new Set(); // lo que ya está en la rama por defecto: si la punta está ahí, no hay nada que proponer
    for (const next = [from]; next.length; ) {
      const sha = next.pop();
      if (sha === tip) return '';
      if (seen.has(sha)) continue;
      seen.add(sha);
      next.push(...(data.commits.get(sha)?.parents || []));
    }
    return `${data.repo.url}/compare/${segs(base)}...${segs(branch)}?quick_pull=1`;
  }

  GB.clone = { urlOf, command, partial, apps, switchTo, worktree, rangeDiff, pullTo, pickOf, codespace, webEditor, openPr };
})((window.GB = window.GB || {}));
