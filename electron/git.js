/* Repositorios locales (la fuente LocalGitSource de js/sources/local.js): lee ramas y commits de una
   carpeta con `git`, desde el proceso principal. Sin shell: cada llamada es execFile con una lista de
   argumentos, y lo único que viene de la página (un commit) se comprueba antes de usarse.

   La página nunca pasa rutas. Solo conoce el id de una carpeta que el usuario eligió en el diálogo del
   sistema (o que pidió al abrir la app con --local=): `allow` la anota y la recuerda en un archivo de
   la carpeta de datos, y todo lo demás trabaja sobre ese id. */
const { execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SHA = /^[0-9a-f]{40,64}$/;
const MAX_BUFFER = 64 * 1024 * 1024;
const TIMEOUT = 20000;
const US = '\x1f';
const RS = '\x1e';
const GS = '\x1d'; // fin del mensaje de un commit en `log`: después van sus archivos

/** Carpetas permitidas: id -> ruta absoluta de la raíz del repo. */
const repos = new Map();
let store = null; // archivo donde se recuerdan

/* Una ruta donde nunca puede haber nada: debajo del ejecutable de la app (un archivo no tiene hijos).
   Hace de programa que no corre, de carpeta de ganchos vacía y de configuración global que no existe,
   igual en todos los sistemas: en Windows, /bin/false y /dev/null serían C:\bin\false y C:\dev\null,
   que cualquier usuario puede crear. */
const NOWHERE = path.join(process.execPath, 'ninguna-parte');

/* La configuración del repo la escribe quien escribe en el repo (otra persona, un agente), y git la lee
   aunque solo se pidan ramas y commits. Lo que en ella hace correr un programa se pisa aquí: la línea de
   comandos manda sobre el repo y sus include. */
const OVERRIDES = [
  'core.fsmonitor=false',
  'core.quotepath=off',
  `core.hooksPath=${NOWHERE}`,
  // con log.showSignature, `git log` verifica cada commit firmado con el programa que diga el repo
  'log.showSignature=false',
  `gpg.program=${NOWHERE}`,
  `gpg.openpgp.program=${NOWHERE}`,
  `gpg.ssh.program=${NOWHERE}`,
  `gpg.x509.program=${NOWHERE}`,
  'credential.helper=',
  // `%aN` lee además el .mailmap que diga el repo, y podría ser cualquier archivo de este equipo; el de la raíz vale igual
  'mailmap.file=',
  'mailmap.blob=',
].flatMap((kv) => ['-c', kv]);

const ENV = {
  GIT_OPTIONAL_LOCKS: '0',
  GIT_TERMINAL_PROMPT: '0',
  LC_ALL: 'C',
  // ni la configuración del sistema ni la global: solo la del repo, con lo de arriba encima
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: NOWHERE,
  // sin red: un remoto «promisor» del repo iría a buscar el objeto que falta corriendo su programa (ext::,
  // uploadpack). -c protocol.allow=never no basta, porque el repo puede poner protocol.ext.allow=always;
  // esta lista manda sobre toda configuración y '-' no es el nombre de ningún protocolo.
  GIT_ALLOW_PROTOCOL: '-',
  GIT_NO_LAZY_FETCH: '1',
};

/* safe.directory: las carpetas de otro dueño que el usuario ya aceptó (en WSL, un disco externo…). Git
   solo lo toma de la configuración del sistema, la global o la línea de comandos, y las dos primeras ya no
   se leen: se leen una vez (esos archivos, no los de un repo) y se pasan con -c. */
let trusted = null;
function trustedDirs() {
  const read = (scope) =>
    new Promise((resolve) => {
      const args = ['config', scope, '--includes', '-z', '--get-all', 'safe.directory'];
      execFile('git', args, { cwd: os.homedir(), timeout: TIMEOUT, windowsHide: true }, (err, out) => resolve(err ? [] : String(out).split('\0').slice(0, -1)));
    });
  trusted ??= Promise.all([read('--system'), read('--global')]).then((lists) => lists.flat().flatMap((dir) => ['-c', `safe.directory=${dir}`]));
  return trusted;
}

/** Corre git en `dir`. Nada de lo que hay en el repo se ejecuta (ver OVERRIDES y ENV), sin bloqueos opcionales ni preguntas. */
async function git(dir, args) {
  const opts = {
    cwd: dir,
    maxBuffer: MAX_BUFFER,
    timeout: TIMEOUT,
    windowsHide: true,
    env: { ...process.env, ...ENV },
  };
  const trust = await trustedDirs();
  return new Promise((resolve, reject) => {
    execFile('git', [...OVERRIDES, ...trust, ...args], opts, (err, stdout, stderr) => {
      if (!err) return resolve(stdout);
      if (err.code === 'ENOENT') return reject(Object.assign(new Error('git no está instalado'), { kind: 'nogit' }));
      reject(Object.assign(new Error(String(stderr || err.message).trim().split('\n')[0]), { kind: 'git', code: err.code }));
    });
  });
}

const idOf = (dir) => crypto.createHash('sha1').update(dir).digest('hex').slice(0, 12);

function save() {
  if (!store) return;
  try {
    fs.mkdirSync(path.dirname(store), { recursive: true });
    fs.writeFileSync(store, JSON.stringify([...repos.values()]));
  } catch {
    /* sin disco: la carpeta vale hasta cerrar la app */
  }
}

/** Dónde se recuerdan las carpetas elegidas (en la carpeta de datos de la app); las recupera. */
function init(file) {
  store = file;
  try {
    const list = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Array.isArray(list)) for (const dir of list) if (typeof dir === 'string' && path.isAbsolute(dir)) repos.set(idOf(dir), dir);
  } catch {
    /* primera vez, o el archivo no se entiende: se empieza sin carpetas */
  }
}

/** Anota la carpeta `dir` si es un repositorio git → { id, name } (la raíz del repo, aunque se haya elegido una subcarpeta). */
async function allow(dir) {
  const root = (await git(path.resolve(String(dir)), ['rev-parse', '--show-toplevel'])).trim();
  if (!root) throw Object.assign(new Error('no es un repositorio'), { kind: 'notrepo' });
  const real = fs.realpathSync(path.resolve(root));
  const id = idOf(real);
  if (!repos.has(id)) {
    repos.set(id, real);
    save();
  }
  return { id, name: path.basename(real) };
}

function dirOf(id) {
  const dir = repos.get(String(id));
  if (!dir) throw Object.assign(new Error('carpeta desconocida'), { kind: 'unknown' });
  return dir;
}

const TAGS_MAX = 1000;

/** Los tags, los TAGS_MAX más nuevos: `[nombre, commit]` (ítem 351). De uno anotado, el commit al que lleva; uno que no lleva a un
    commit (un árbol, un archivo) no cuenta. Si git no puede listarlos, ninguno: las ramas se ven igual. */
async function tags(dir) {
  const out = await git(dir, ['for-each-ref', '--sort=-creatordate', `--count=${TAGS_MAX}`, '--format=%(refname)%09%(objecttype)%09%(objectname)%09%(*objecttype)%09%(*objectname)', 'refs/tags']).catch(() => '');
  const list = [];
  for (const line of out.split('\n')) {
    const [ref, type, sha, innerType, inner] = line.split('\t');
    const at = type === 'commit' ? sha : innerType === 'commit' ? inner : null;
    if (at) list.push([ref.slice('refs/tags/'.length), at]);
  }
  return list;
}

/** Lo de una carpeta que no cambia mientras la app está abierta: se pregunta una vez, no en cada sondeo (cada 4 segundos). */
const fixedOnes = new Map();
async function fixedOf(id, dir) {
  if (!fixedOnes.has(id)) {
    const [dirs, init] = await Promise.all([git(dir, ['rev-parse', '--absolute-git-dir', '--git-common-dir']), git(dir, ['config', '--get', 'init.defaultBranch']).catch(() => '')]);
    const [gitDir, common] = dirs.trim().split(/\r?\n/);
    fixedOnes.set(id, { gitDir, common: path.resolve(dir, common), init: init.trim() });
  }
  return fixedOnes.get(id);
}

/** Las ramas con su cabeza, los tags, la rama por defecto y el nombre de la carpeta. Las locales (refs/heads), también las que nunca
    se publicaron, y las remotas (refs/remotes: `origin/x`, lo último que trajo un fetch) que no tienen una local con su
    nombre: la que alguien publicó y aquí no está. Una remota con local (`origin/main` y `main`) no se dibuja aparte: manda
    la local. Sin `origin/HEAD` ni ninguna otra referencia simbólica. */
async function branches(id, marks = true) {
  const dir = dirOf(id);
  const [refs, fixed, tagList] = await Promise.all([
    git(dir, ['for-each-ref', '--format=%(refname)%09%(objectname)%09%(committerdate:unix)%09%(symref)%09%(HEAD)', 'refs/heads', 'refs/remotes']),
    fixedOf(id, dir),
    marks ? tags(dir) : [],
  ]);
  let head = ''; // la rama en la que está la carpeta, y la que el remoto da por defecto: salen de la misma lista
  let origin = '';
  const locals = [];
  const remotes = [];
  for (const line of refs.split('\n')) {
    const [ref, sha, date, symref, here] = line.split('\t');
    if (here === '*') head = ref.slice('refs/heads/'.length);
    if (ref === 'refs/remotes/origin/HEAD') origin = symref.replace(/^refs\/remotes\/origin\//, '');
    if (!ref || symref) continue;
    const b = { name: '', sha, date: Number(date) * 1000 || 0 };
    if (ref.startsWith('refs/heads/')) locals.push({ ...b, name: ref.slice('refs/heads/'.length) });
    else if (ref.startsWith('refs/remotes/')) remotes.push({ ...b, name: ref.slice('refs/remotes/'.length) });
  }
  // si la rama a la que apunta ya no está (el remoto le cambió el nombre), la lista no lo trae: se lee de su archivo
  if (!origin) origin = /^ref: refs\/remotes\/origin\/(.+)/.exec(await fs.promises.readFile(path.join(fixed.common, 'refs', 'remotes', 'origin', 'HEAD'), 'utf8').catch(() => ''))?.[1].trim() || '';
  const names = new Set(locals.map((b) => b.name));
  // `origin/feature/x` es la remota de `feature/x`: el nombre del remoto es lo que va antes de la primera barra
  const list = [...locals, ...remotes.filter((b) => b.name.includes('/') && !names.has(b.name.slice(b.name.indexOf('/') + 1)))];
  // la rama por defecto: a la que apunta origin/HEAD, si no la que tiene HEAD, si no main o master (siempre una local)
  const defaultBranch = [origin, head, fixed.init, 'main', 'master'].find((n) => n && names.has(n)) || list[0]?.name || null;
  return { name: path.basename(dir), gitDir: fixed.gitDir, defaultBranch, branches: list, tags: tagList };
}

const PATHS_MAX = 200; // los archivos de un commit que se anotan (uno enorme, como un vendorizado, no pesa de más)

/** Hasta `n` commits de `sha` hacia atrás, sin los que ya alcanza `exclude` (otra cabeza), los más nuevos primero. Cada
    uno con los archivos que tocó (`paths`, de `--name-only`, en la misma llamada: sin cuota ni otra consulta; ítem 253).
    Cada registro empieza con RS y su mensaje termina en GS: después vienen sus archivos, uno por línea. */
async function log(id, sha, exclude, n) {
  const dir = dirOf(id);
  if (!SHA.test(sha) || (exclude != null && !SHA.test(exclude))) throw new Error('commit inválido');
  const count = Math.max(1, Math.min(2000, Math.floor(Number(n)) || 100));
  const args = (names) => [
    '-c', 'core.quotePath=false', 'log', `--max-count=${count}`, ...(names ? ['--name-only', '--no-renames'] : []),
    `--format=${RS}%H${US}%P${US}%an${US}%ae${US}%ct${US}%B${GS}`, sha, ...(exclude ? ['--not', exclude] : []),
  ];
  // los archivos hacen que git compare cada commit: en un repo enorme eso puede vencer el tiempo o pasar el tope de
  // salida, y entonces se trae la historia sin ellos (los archivos que más cambian no salen; el grafo sí)
  const out = await git(dir, args(true)).catch((err) => {
    if (err.kind === 'nogit') throw err;
    return git(dir, args(false));
  });
  return out
    .split(RS)
    .filter((rec) => rec.includes(GS))
    .map((rec) => {
      const cut = rec.lastIndexOf(GS);
      const [hash, parents, name, email, time, message] = rec.slice(0, cut).split(US);
      const paths = [...new Set(rec.slice(cut + 1).split('\n').filter((l) => l !== '').map(unquote))].slice(0, PATHS_MAX);
      return { sha: hash, parents: parents ? parents.split(' ') : [], name, email, date: Number(time) * 1000, message: (message || '').trim(), paths };
    });
}

/** Una ruta como la escribe git: con `core.quotePath=false` solo va entre comillas y con escapes de C la que lleva
    comillas, una barra invertida, un salto, un tabulador u otro carácter de control. */
function unquote(line) {
  if (!(line.length > 1 && line[0] === '"' && line.endsWith('"'))) return line;
  const C = { n: '\n', t: '\t', r: '\r', '"': '"', '\\': '\\', a: '\x07', b: '\b', f: '\f', v: '\v' };
  const bytes = [];
  const body = line.slice(1, -1);
  for (let i = 0; i < body.length; i++) {
    if (body[i] !== '\\') {
      bytes.push(...Buffer.from(body[i]));
      continue;
    }
    const oct = /^[0-7]{3}/.exec(body.slice(i + 1));
    if (oct) {
      bytes.push(parseInt(oct[0], 8));
      i += 3;
    } else {
      bytes.push(...Buffer.from(C[body[i + 1]] ?? body[i + 1] ?? ''));
      i++;
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

/** ¿`a` es ancestro de `b`? Sirve para distinguir un push de un force-push. false si `a` ya no existe. */
async function isAncestor(id, a, b) {
  const dir = dirOf(id);
  if (!SHA.test(a) || !SHA.test(b)) throw new Error('commit inválido');
  try {
    await git(dir, ['merge-base', '--is-ancestor', a, b]);
    return true;
  } catch (err) {
    if (err.kind === 'nogit') throw err;
    return false;
  }
}

/** Cuántos commits tiene `to` que no están en `from` (`ahead`) y cuántos tiene `from` que no están en `to` (`behind`), en
    toda la historia (ítem 365). Dos historias sin nada en común también se cuentan: cada una entera. */
async function ahead(id, from, to) {
  const dir = dirOf(id);
  if (!SHA.test(from) || !SHA.test(to)) throw new Error('commit inválido');
  const [behind, more] = (await git(dir, ['rev-list', '--left-right', '--count', `${from}...${to}`])).trim().split(/\s+/).map(Number);
  return { ahead: more, behind };
}

/** La rama remota que sigue la local `name` y cuánto les falta a una y a otra (ítem 366): { base, ahead, behind },
    { base, gone: true } si ya no está en el remoto (lo último que trajo un fetch) o { none: true } si no sigue a ninguna.
    null si `name` no es una rama local. */
async function upstream(id, name) {
  const dir = dirOf(id);
  const ref = `refs/heads/${String(name)}`;
  const line = (await git(dir, ['for-each-ref', '--format=%(refname)%09%(objectname)%09%(upstream)%09%(upstream:track)', ref])).split('\n').find((l) => l.startsWith(`${ref}\t`));
  if (!line) return null;
  const [, sha, up, track] = line.split('\t');
  if (!up) return { none: true };
  const base = up.replace(/^refs\/(remotes|heads)\//, '');
  if (track === '[gone]') return { base, gone: true };
  return { base, ...(await ahead(id, (await git(dir, ['rev-parse', '--verify', `${up}^{commit}`])).trim(), sha)) };
}

/** Los últimos `n` commits que cambiaron la ruta `file` (un archivo o una carpeta), desde `sha` hacia atrás, sin los merges
    (ítem 339). La ruta es literal: ni comodines ni la magia de los pathspec. */
async function pathLog(id, sha, file, n) {
  const dir = dirOf(id);
  if (!SHA.test(sha)) throw new Error('commit inválido');
  const count = Math.max(1, Math.min(200, Math.floor(Number(n)) || 8));
  const out = await git(dir, ['--literal-pathspecs', 'log', `--max-count=${count}`, '--no-merges', `--format=%H${US}%an${US}%ct${US}%s${RS}`, sha, '--', String(file)]);
  return out
    .split(RS)
    .map((rec) => rec.trim().split(US))
    .filter((r) => r.length === 4)
    .map(([hash, author, time, message]) => ({ sha: hash, author, date: Number(time) * 1000, message }));
}

const BLAME_MAX = 400; // tramos de un archivo que se muestran

/** Quién escribió cada tramo de líneas de `file` en `sha`: [{ from, to, sha, author, date, message }] (ítem 339). Vacío si
    el archivo no está en ese commit. Sin textconv ni la lista de commits ignorados del repo: su configuración no corre ni
    cambia nada. */
async function blame(id, sha, file) {
  const dir = dirOf(id);
  if (!SHA.test(sha)) throw new Error('commit inválido');
  const out = await git(dir, ['-c', 'blame.ignoreRevsFile=', 'blame', '--no-textconv', '--porcelain', '--root', sha, '--', String(file)]).catch((err) => {
    if (err.kind === 'nogit') throw err;
    return '';
  });
  const commits = new Map();
  const rows = [];
  let c = null;
  for (const line of out.split('\n')) {
    const m = /^([0-9a-f]{40,64}) \d+ (\d+)(?: \d+)?$/.exec(line);
    if (m) {
      const at = Number(m[2]);
      if (!commits.has(m[1])) commits.set(m[1], { sha: m[1], author: '', date: 0, message: '' });
      c = commits.get(m[1]);
      const last = rows[rows.length - 1];
      if (last && last.c === c && last.to === at - 1) last.to = at;
      else rows.push({ from: at, to: at, c });
    } else if (line.startsWith('author ')) c.author = line.slice(7);
    else if (line.startsWith('committer-time ')) c.date = Number(line.slice(15)) * 1000;
    else if (line.startsWith('summary ')) c.message = line.slice(8);
  }
  return rows.slice(0, BLAME_MAX).map(({ from, to, c }) => ({ from, to, ...c }));
}

const AGES_MAX = 3000; // los commits que se miran para saber cuándo cambió cada archivo

/** Cuándo cambió por última vez cada archivo, visto desde `sha` (ítem 241): { at: [[ruta, ms]…], before }. `before` es una
    fecha desde la que se sabe que lo que no está en `at` no cambió, cuando la historia sigue más allá de lo que se miró
    (AGES_MAX, o un clon superficial); null si se vio entera. Con `base`, solo los commits de la rama. Un solo `git log`
    sin renombres (moverlo es cambiarlo) y sin los merges, que solo juntan cambios de otros commits. Si no termina a
    tiempo o su salida pasa del tope, null: los planetas quedan sin su edad. */
async function ages(id, sha, base) {
  const dir = dirOf(id);
  if (!SHA.test(sha) || (base != null && !SHA.test(base))) throw new Error('commit inválido');
  const range = base ? [sha, `^${base}`] : [sha];
  const [out, shallow] = await Promise.all([
    git(dir, ['log', `--max-count=${AGES_MAX}`, '--no-merges', '--name-only', '--no-renames', `--format=${RS}%ct %P`, ...range]).catch(() => null),
    git(dir, ['rev-parse', '--is-shallow-repository']).then((x) => x.trim() === 'true', () => false),
  ]);
  if (out === null) return null;
  const at = new Map();
  let oldest = Infinity;
  let edge = null; // en un clon superficial, el commit más nuevo de los que perdieron a sus padres
  const recs = out.split(RS).slice(1);
  for (const rec of recs) {
    const [head, ...names] = rec.split('\n');
    const [time, parent] = head.split(' ');
    const ms = Number(time) * 1000;
    if (!(ms > 0)) continue;
    if (ms < oldest) oldest = ms;
    // sin su padre, el commit parece traer todos los archivos: solo se sabe que no cambiaron después
    if (shallow && !parent) {
      if (!(edge >= ms)) edge = ms;
      continue;
    }
    for (const line of names) if (line && !(at.get(unquote(line)) >= ms)) at.set(unquote(line), ms);
  }
  const cut = !base && recs.length >= AGES_MAX && oldest < Infinity ? oldest : null;
  return { at: [...at], before: cut || edge ? Math.max(cut || 0, edge || 0) : null };
}

const ACTIVITY_MAX = 200000; // commits que se cuentan como mucho
const PEOPLE_MAX = 2000;
const DAY = 86400;

/** Quién hizo commits en la historia de `sha` (ítem 352): `[{ name, weeks: [[inicio en segundos, commits]…] }]`, el de más commits
    primero, con la semana desde el domingo en UTC, como GitHub. Sin los merges ni los bots; el nombre es el de `.mailmap`, si hay. */
async function people(id, sha) {
  const dir = dirOf(id);
  if (!SHA.test(sha)) throw new Error('commit inválido');
  const out = await git(dir, ['log', `--max-count=${ACTIVITY_MAX}`, '--no-merges', `--format=%at${US}%aN`, sha]);
  const by = new Map();
  const soon = Date.now() / 1000 + DAY; // una fecha imposible (la escribe quien hace el commit) no es una semana del proyecto
  for (const line of out.split('\n')) {
    const [time, name] = line.split(US);
    const t = Number(time);
    if (!(t > 0) || t > soon || !name || /\[bot\]$/i.test(name)) continue;
    const day = Math.floor(t / DAY);
    const week = (day - ((day + 4) % 7)) * DAY; // el 1 de enero de 1970 fue jueves
    const p = by.get(name) || by.set(name, { name, total: 0, weeks: new Map() }).get(name);
    p.total++;
    p.weeks.set(week, (p.weeks.get(week) || 0) + 1);
  }
  return [...by.values()]
    .sort((a, b) => b.total - a.total)
    .slice(0, PEOPLE_MAX)
    .map(({ name, weeks }) => ({ name, weeks: [...weeks].sort((a, b) => a[0] - b[0]) }));
}

/** Los commits de cada día del último año en la historia de `sha` (ítem 353): 53 semanas de domingo a sábado, en UTC, como
    `[{ time, days }]`, `time` en ms. Sin los merges, como los cuenta GitHub. */
async function year(id, sha) {
  const dir = dirOf(id);
  if (!SHA.test(sha)) throw new Error('commit inválido');
  const today = Math.floor(Date.now() / 1000 / DAY);
  const start = today - ((today + 4) % 7) - 52 * 7;
  // git filtra por la fecha en que se hizo el commit y aquí se cuenta la de su autor: una semana de margen por los rebases
  const out = await git(dir, ['log', `--max-count=${ACTIVITY_MAX}`, '--no-merges', `--since=${new Date((start - 7) * DAY * 1000).toISOString()}`, '--format=%at', sha]);
  const weeks = Array.from({ length: 53 }, (_, i) => ({ time: (start + i * 7) * DAY * 1000, days: new Array(7).fill(0) }));
  for (const line of out.split('\n')) {
    const at = Math.floor(Number(line) / DAY) - start;
    if (line && at >= 0 && at < 53 * 7) weeks[Math.floor(at / 7)].days[at % 7]++;
  }
  return weeks;
}

/** Las líneas que añadió y borró cada una de las últimas 12 semanas en la historia de `sha` (ítem 354), como
    `[{ time, added, deleted }]`, `time` en ms (el domingo en que empieza), de la más vieja a la actual. Sin los merges, que
    contarían dos veces lo de su rama, y sin diff ni textconv externos. */
async function lines(id, sha) {
  const dir = dirOf(id);
  if (!SHA.test(sha)) throw new Error('commit inválido');
  const today = Math.floor(Date.now() / 1000 / DAY);
  const start = today - ((today + 4) % 7) - 11 * 7;
  const out = await git(dir, ['log', '--max-count=20000', '--no-merges', `--since=${new Date((start - 7) * DAY * 1000).toISOString()}`, '--shortstat', '--no-ext-diff', '--no-textconv', `--format=${RS}%at`, sha]);
  const weeks = Array.from({ length: 12 }, (_, i) => ({ time: (start + i * 7) * DAY * 1000, added: 0, deleted: 0 }));
  for (const rec of out.split(RS).slice(1)) {
    const w = weeks[Math.floor((Math.floor(Number.parseInt(rec, 10) / DAY) - start) / 7)];
    if (!w) continue;
    w.added += Number(/(\d+) insertion/.exec(rec)?.[1] || 0);
    w.deleted += Number(/(\d+) deletion/.exec(rec)?.[1] || 0);
  }
  return weeks;
}

/** Lo guardado con `git stash` (ítem 361), lo más nuevo primero: `[{ ref, time (segundos), message }]`, hasta 200. */
async function stashes(id) {
  const out = await git(dirOf(id), ['stash', 'list', '--max-count=200', `--format=%gd${US}%ct${US}%gs`, '--date=default']);
  return out
    .split('\n')
    .map((line) => line.split(US))
    .filter((r) => r.length === 3)
    .map(([ref, time, message], i) => ({ ref: `stash@{${i}}`, time: Number(time), message }));
}

/** ¿Esa ruta es de otra máquina (`//servidor/recurso`, `\\??\\UNC\\…`)? No, si es del mismo recurso que la carpeta ya abierta (`dir`). */
function elsewhere(at, dir) {
  const share = (p) => /^\/\/([^/]+\/[^/]+)/.exec(p.trim().replace(/\\/g, '/'))?.[1].toLowerCase();
  if (/^\s*[\\/]\?\?[\\/]/.test(at)) return true;
  return /^\s*[\\/]{2}/.test(at) && (!share(at) || share(at) !== share(dir));
}

/** ¿Alguna carpeta de trabajo anotada en el repo está en otra máquina (`//servidor/carpeta`)? Dónde está cada una lo dice un archivo de
    `.git`, que escribe cualquiera que escriba en el repo, y en Windows basta con mirar si esa ruta existe (git también lo hace al
    listarlas) para que el equipo se conecte a ese servidor y le mande sus credenciales de red: con una así, no se lista ninguna. */
async function remoteWorktree(dir) {
  const common = path.resolve(dir, (await git(dir, ['rev-parse', '--git-common-dir'])).trim());
  const names = await fs.promises.readdir(path.join(common, 'worktrees')).catch(() => []);
  for (const name of names) {
    const at = await fs.promises.readFile(path.join(common, 'worktrees', name, 'gitdir'), 'utf8').catch(() => '');
    if (elsewhere(at, dir)) return true;
  }
  return false;
}

/** Las otras carpetas de trabajo del repo (`git worktree`, ítem 362): `[{ folder, branch, sha, locked, gone }]`, sin la
    abierta ni la desnuda. A la página solo va el nombre de cada carpeta, no su ruta. `gone`: la carpeta ya no está en el disco. */
async function worktrees(id) {
  const dir = dirOf(id);
  if (await remoteWorktree(dir)) return [];
  const out = await git(dir, ['worktree', 'list', '--porcelain']);
  const real = (p) => {
    try {
      return fs.realpathSync(p);
    } catch {
      return p; // ya no está en el disco
    }
  };
  return out
    .split(/\r?\n\r?\n/)
    .map((block) => new Map(block.split(/\r?\n/).map((l) => [l.split(' ', 1)[0], l.slice(l.split(' ', 1)[0].length + 1)])))
    .filter((w) => w.has('worktree') && w.has('HEAD') && real(w.get('worktree')) !== dir) // la abierta puede no ser la principal
    .map((w) => ({ folder: path.basename(w.get('worktree')), branch: (w.get('branch') || '').replace(/^refs\/heads\//, ''), sha: w.get('HEAD'), locked: w.has('locked'), gone: w.has('prunable') || !fs.existsSync(w.get('worktree')) }));
}

/** Las ramas locales con commits que no están en ninguna rama remota conocida (ítem 363): `[{ name, n, time }]`, las de cambio más
    nuevo primero. null si el repo no tiene ramas remotas: no hay con qué comparar. Mira hasta 200 ramas. */
async function unpushed(id) {
  const dir = dirOf(id);
  if (!(await git(dir, ['for-each-ref', '--count=1', 'refs/remotes'])).trim()) return null;
  const heads = (await git(dir, ['for-each-ref', '--count=200', '--sort=-committerdate', '--format=%(objectname) %(committerdate:unix) %(refname)', 'refs/heads'])).split('\n').filter(Boolean);
  if (!Number(await git(dir, ['rev-list', '--count', '--max-count=1', '--branches', '--not', '--remotes']))) return []; // lo corriente: todo publicado
  const out = [];
  const until = Date.now() + 20000;
  for (const line of heads) {
    if (Date.now() > until) break; // en un repo enorme, las de cambio más nuevo
    const [sha, time, ...ref] = line.split(' ');
    const n = Number(await git(dir, ['rev-list', '--count', sha, '--not', '--remotes']).catch(() => 0)); // una rama dañada no tapa a las demás
    if (n) out.push({ name: ref.join(' ').replace(/^refs\/heads\//, ''), n, time: Number(time) });
  }
  return out;
}

/** Los bytes de cada extensión en el árbol de `sha` (ítem 355): `[[extensión en minúsculas, bytes]…]`; un archivo sin extensión va con
    su nombre. Sin lo de terceros ni lo generado, que no dice de qué está hecho el repo. */
const VENDORED = /(^|\/)(node_modules|bower_components|vendor|third[-_]party|dist|build|\.yarn)\/|\.min\.(js|css)$|(^|\/)(package-lock\.json|.*\.lock)$/i;
async function sizes(id, sha) {
  const dir = dirOf(id);
  if (!SHA.test(sha)) throw new Error('commit inválido');
  const out = await git(dir, ['ls-tree', '-r', '-l', '-z', sha]);
  const by = new Map();
  for (const line of out.split('\0')) {
    const m = /^100\d+ blob [0-9a-f]+ +(\d+)\t(.*)$/s.exec(line); // un enlace simbólico o un submódulo no es código
    if (!m || VENDORED.test(m[2])) continue;
    const name = m[2].slice(m[2].lastIndexOf('/') + 1).toLowerCase();
    const dot = name.lastIndexOf('.');
    const ext = dot > 0 ? name.slice(dot + 1) : name;
    by.set(ext, (by.get(ext) || 0) + Number(m[1]));
  }
  return [...by].sort((a, b) => b[1] - a[1]).slice(0, 1000);
}

/** Los archivos de una cabeza (su árbol, con tamaños) o, con `base`, lo que cambió desde donde se separó de esa otra cabeza. */
async function files(id, sha, base) {
  const dir = dirOf(id);
  if (!SHA.test(sha) || (base != null && !SHA.test(base))) throw new Error('commit inválido');
  const CAP = 2000;
  if (!base) {
    const out = await git(dir, ['ls-tree', '-r', '-l', '-z', sha]);
    const list = out.split('\0').filter(Boolean);
    const rows = [];
    for (const line of list.slice(0, CAP)) {
      const m = /^\d+ blob [0-9a-f]+ +(\d+|-)\t(.*)$/s.exec(line);
      if (m) rows.push({ path: m[2], size: m[1] === '-' ? 0 : Number(m[1]) });
    }
    return { kind: 'tree', files: rows, truncated: list.length > CAP };
  }
  const range = `${base}...${sha}`;
  const [names, nums] = await Promise.all([
    git(dir, ['diff', '--name-status', '-z', '--find-renames', range]).catch(() => ''),
    git(dir, ['diff', '--numstat', '-z', '--find-renames', range]).catch(() => ''),
  ]);
  // --numstat -z: «add\tdel\truta\0» y, en un renombre, «add\tdel\t\0antes\0después\0»
  const lines = new Map();
  const np = nums.split('\0');
  for (let i = 0; i < np.length; i++) {
    const m = /^(\d+|-)\t(\d+|-)\t(.*)$/s.exec(np[i]);
    if (!m) continue;
    const row = { add: m[1] === '-' ? 0 : Number(m[1]), del: m[2] === '-' ? 0 : Number(m[2]) };
    if (m[3] === '') {
      lines.set(np[i + 2], row);
      i += 2;
    } else lines.set(m[3], row);
  }
  // --name-status -z: «M\0ruta\0», «R087\0antes\0después\0»
  const STATUS = { A: 'added', D: 'removed', M: 'modified', T: 'modified', R: 'renamed', C: 'added' };
  const rows = [];
  const ns = names.split('\0');
  for (let i = 0; i < ns.length && rows.length < 300; i++) {
    const code = ns[i][0];
    if (!STATUS[code]) continue;
    const renamed = code === 'R' || code === 'C';
    const file = renamed ? ns[i + 2] : ns[i + 1];
    rows.push({ path: file, from: code === 'R' ? ns[i + 1] : null, status: STATUS[code], ...(lines.get(file) || { add: 0, del: 0 }) });
    i += renamed ? 2 : 1;
  }
  return { kind: 'diff', files: rows, truncated: rows.length >= 300 };
}

/** Los cambios de un commit frente a su primer padre (el primero del repo, frente a nada), como texto de
    `git diff`, hasta DIFF_MAX: más largo se corta en el último archivo entero. Sin diff ni textconv
    externos: la configuración del repo no puede hacer correr nada. */
const DIFF_MAX = 4 * 1024 * 1024;
async function diff(id, sha) {
  const dir = dirOf(id);
  if (!SHA.test(sha)) throw new Error('commit inválido');
  const parent = (await git(dir, ['rev-list', '--parents', '-n', '1', sha])).trim().split(' ')[1];
  const args = ['diff-tree', '-p', '-r', '--find-renames', '--no-color', '--no-ext-diff', '--no-textconv'];
  let text = await git(dir, [...args, ...(parent && SHA.test(parent) ? [parent, sha] : ['--root', sha])]);
  let truncated = false;
  if (text.length > DIFF_MAX) {
    const cut = text.lastIndexOf('\ndiff --git ', DIFF_MAX);
    text = text.slice(0, cut > 0 ? cut + 1 : DIFF_MAX);
    truncated = true;
  }
  return { text, truncated };
}

/**
 * Avisa con `onChange(id)` cuando algo se mueve en las ramas del repo: .git/refs (commits, ramas
 * nuevas y borradas), packed-refs y HEAD. Junta los avisos en uno (una operación de git toca varios
 * archivos). Devuelve la función que deja de vigilar.
 */
function watch(id, onChange) {
  const dir = dirOf(id);
  let timer = null;
  const watchers = [];
  const fire = () => {
    clearTimeout(timer);
    timer = setTimeout(() => onChange(id), 120);
  };
  git(dir, ['rev-parse', '--absolute-git-dir'])
    .then((abs) => {
      const gitDir = abs.trim();
      const add = (target, opts, filter) => {
        try {
          const w = fs.watch(target, opts, (ev, name) => (!filter || filter.has(String(name))) && fire());
          w.on('error', () => {});
          watchers.push(w);
        } catch {
          /* no se puede vigilar (carpeta ausente, sin inotify): queda el sondeo de la fuente */
        }
      };
      add(path.join(gitDir, 'refs'), { recursive: true });
      add(gitDir, {}, new Set(['HEAD', 'packed-refs']));
    })
    .catch(() => {});
  return () => {
    clearTimeout(timer);
    for (const w of watchers) w.close();
  };
}

/** El CODEOWNERS de HEAD (la rama sacada; ítem 246): { path, text } del primero que existe en `.github/`, la raíz o `docs/`
    (el orden en que lo busca GitHub), o null si no hay ninguno o el repo no tiene commits. Las rutas son de aquí: la página
    solo da el id. Una sola consulta al árbol (`ls-tree`) y, como mucho, un `cat-file blob` del objeto, crudo: sin filtros
    ni textconv de `.gitattributes`. El primero que existe manda, aunque no se pueda usar: un enlace simbólico o un
    submódulo (no se siguen), uno de más de 3 MB (GitHub tampoco lo usa) o uno binario dan el texto vacío. */
const OWNERS_PATHS = ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS'];
const OWNERS_MAX = 3 * 1024 * 1024;
async function codeOwners(id) {
  const dir = dirOf(id);
  let out;
  try {
    out = await git(dir, ['ls-tree', '-l', '-z', 'HEAD', '--', ...OWNERS_PATHS]);
  } catch (err) {
    if (err.kind === 'nogit') throw err;
    return null; // sin HEAD (un repo sin commits)
  }
  const found = new Map();
  for (const rec of out.split('\0')) {
    const m = /^(\d{6}) (\w+) ([0-9a-f]{40,64}) +(-|\d+)\t(.+)$/.exec(rec);
    if (m) found.set(m[5], { mode: m[1], type: m[2], sha: m[3], size: Number(m[4]) });
  }
  const path = OWNERS_PATHS.find((p) => found.has(p));
  if (!path) return null;
  const e = found.get(path);
  if (e.type !== 'blob' || (e.mode !== '100644' && e.mode !== '100755') || !(e.size <= OWNERS_MAX)) return { path, text: '' };
  const text = await git(dir, ['cat-file', 'blob', e.sha]);
  return { path, text: text.includes('\0') ? '' : text };
}

module.exports = { init, allow, branches, log, isAncestor, ahead, upstream, pathLog, blame, files, ages, diff, people, year, lines, stashes, worktrees, unpushed, sizes, codeOwners, watch, repos, git, elsewhere };
