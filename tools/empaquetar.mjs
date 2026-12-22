#!/usr/bin/env node
/* Arma la copia de la web que se publica, empaquetada (pedido de Benjamin en GraphBranch#438, GB-7: «sí a empaquetar y
   minificar, solo al publicar»). El repo no cambia: la app sigue estática y sin compilación, y esto escribe en otra
   carpeta lo que se sube a la web.

     node tools/empaquetar.mjs --salida=<carpeta>     la copia empaquetada (la carpeta no existe o está vacía)

   Qué hace en la copia, y nada más:
   - Los scripts propios y de vendor/ que index.html carga en el <body> van en uno solo, js/graphbranch.js, en el
     mismo orden y cada uno entero (no se reescribe ni se envuelve: d3 y Three.js dejan sus globales como siempre).
     js/i18n.js queda aparte, en el <head>: ubica los idiomas por su propia dirección (document.currentScript).
     De unas 55 peticiones al abrir la página quedan 2 scripts.
   - css/styles.css va minificado: sin comentarios y sin los espacios que no cambian nada (las cadenas y url() quedan
     como estaban).
   - sw.js guarda el paquete en lugar de los archivos que juntó, que salen de la copia; lo demás (los idiomas,
     js/sentry.js a demanda, las fuentes, los íconos) queda igual.
   El JavaScript todavía no se minifica: sin una dependencia nueva hace falta un tokenizador propio, y va en otra
   entrega. Correrlo dos veces sobre la misma carpeta se niega (no pisa nada). Encima de la copia se puede correr
   `node tools/sentry-web.mjs --html=<carpeta>/index.html`. */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, copyFileSync, rmSync, statSync, realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const BUNDLE = 'js/graphbranch.js';
/** Lo que se publica: lo que sirve la página (lo demás del repo no se sube). */
export const PUBLISH = ['index.html', 'sw.js', 'manifest.webmanifest', 'LICENSE', 'icons', 'css', 'js', 'vendor'];

const SCRIPT = /^[ \t]*<script src="((?:js|vendor)\/[\w./-]+\.js)"><\/script>[ \t]*\n/gm;

/** Los scripts del <body> de `html` que van al paquete, en orden, y el html con uno solo en el lugar del primero. */
export function bundleScripts(html) {
  const body = html.indexOf('<body');
  if (body < 0) throw new Error('index.html sin <body>');
  const head = html.slice(0, body);
  const rest = html.slice(body);
  const files = [];
  const out = rest.replace(SCRIPT, (line, src) => {
    files.push(src);
    return files.length === 1 ? `<script src="${BUNDLE}"></script>\n` : '';
  });
  if (!files.length) throw new Error('index.html no carga ningún script en el <body>');
  return { html: head + out, files };
}

/** El paquete: cada archivo entero, en orden, separado por `;` en su propia línea (un archivo que termina sin `;` o
    en un comentario de línea no se pega al siguiente). El primer `;` hace que un 'use strict' de arriba de un archivo
    no valga para todos los que siguen. */
export function joinScripts(files, read) {
  const parts = files.map((f) => `/* ${f} */\n${read(f).replace(/\s+$/, '')}\n;`);
  return `/* GraphBranch: los scripts de index.html en uno solo (tools/empaquetar.mjs). */\n;\n${parts.join('\n')}\n`;
}

/** CSS sin comentarios ni espacios de sobra. Las cadenas ('…', "…") y lo de adentro de url(…) quedan como estaban;
    se quitan los espacios alrededor de { } ; , y el ; antes de }. Nada más: un espacio puede importar en un selector
    (`a :hover`) o en un valor (`calc(1px + 2px)`). */
export function minifyCss(css) {
  let out = '';
  let space = false;
  const put = (s) => {
    if (space && out && !/[{};,]$/.test(out) && !/^[{};,]/.test(s)) out += ' ';
    space = false;
    if (s[0] === '}' && out.endsWith(';')) out = out.slice(0, -1); // el ; antes de }, fuera de toda cadena
    out += s;
  };
  /** Dónde termina la cadena que empieza en `i` (con su comilla de cierre), o el fin de línea si no cierra. */
  const stringEnd = (i) => {
    let j = i + 1;
    while (j < css.length && css[j] !== css[i] && css[j] !== '\n') j += css[j] === '\\' ? 2 : 1;
    return j + 1;
  };
  for (let i = 0; i < css.length; ) {
    const c = css[i];
    if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      i = end < 0 ? css.length : end + 2;
      space = true; // un comentario separa como un espacio (a/**/b no es ab)
      continue;
    }
    if (c === '"' || c === "'") {
      const j = stringEnd(i);
      put(css.slice(i, j));
      i = j;
      continue;
    }
    if (/url\(/i.test(css.slice(i, i + 4)) && !/[\w-]/.test(css[i - 1] || '')) {
      // url(…) entera, con una cadena adentro que puede llevar un paréntesis: url("a)b.png")
      let j = i + 4;
      while (/\s/.test(css[j] || '')) j++;
      if (css[j] === '"' || css[j] === "'") j = stringEnd(j);
      const end = css.indexOf(')', j);
      j = end < 0 ? css.length : end + 1;
      put(css.slice(i, j));
      i = j;
      continue;
    }
    if (/\s/.test(c)) {
      space = true;
      i++;
      continue;
    }
    let j = i + 1;
    while (j < css.length && !/[\s"'/]/.test(css[j]) && !/url\(/i.test(css.slice(j, j + 4))) j++;
    put(css.slice(i, j));
    i = j;
  }
  return out.trim() + '\n';
}

/** sw.js con el paquete en FILES en lugar de los archivos que juntó (que no están en la copia). */
export function swWithBundle(sw, bundled) {
  const m = /const FILES = \[([\s\S]*?)\n\];/.exec(sw);
  if (!m) throw new Error('sw.js sin su lista FILES');
  const files = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  const gone = new Set(bundled);
  const missing = bundled.filter((f) => !files.includes(f));
  if (missing.length) throw new Error(`sw.js no guarda ${missing.join(', ')}: la lista y la página no coinciden`);
  const keep = [BUNDLE, ...files.filter((f) => !gone.has(f))];
  const list = keep.map((f) => `  '${f}',`).join('\n');
  return sw.slice(0, m.index) + `const FILES = [\n${list}\n];` + sw.slice(m.index + m[0].length);
}

/** Los archivos de `p` que se publican: los que git sigue (un archivo sin seguir o ignorado en js/ no se sube); sin git,
    los que hay. */
function filesOf(src, p) {
  try {
    const out = execFileSync('git', ['ls-files', '-z', '--', p], { cwd: src, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const list = out.split('\0').filter(Boolean);
    if (list.length) return list;
  } catch {
    /* sin git: lo que hay */
  }
  const walk = (rel) => (statSync(join(src, rel)).isDirectory() ? readdirSync(join(src, rel)).flatMap((n) => walk(join(rel, n))) : [rel]);
  return walk(p);
}

/** La ruta de verdad de `p` (sigue los enlaces simbólicos de la parte que ya existe). */
function realPath(p) {
  let base = resolve(p);
  const rest = [];
  while (!existsSync(base)) {
    rest.unshift(base.slice(dirname(base).length + 1));
    base = dirname(base);
  }
  return join(realpathSync(base), ...rest);
}

/** Arma la copia en `out` (que no existe o está vacía). Devuelve qué hizo, para contarlo. Si algo falla a mitad, no
    deja la carpeta a medias. */
export function build(out, src = root) {
  const dest = realPath(out);
  src = realpathSync(src);
  const rel = relative(src, dest);
  if (!rel || (!rel.startsWith('..') && !isAbsolute(rel) && PUBLISH.some((p) => rel === p || rel.startsWith(p + '/')))) {
    throw new Error('la salida no puede ser el repo ni una carpeta que se publica');
  }
  if (existsSync(dest) && (!statSync(dest).isDirectory() || readdirSync(dest).length)) throw new Error(`${out} ya existe y no está vacía: no se pisa`);
  const fresh = !existsSync(dest);
  mkdirSync(dest, { recursive: true });
  try {
    return fill(dest, src);
  } catch (e) {
    if (fresh) rmSync(dest, { recursive: true, force: true });
    else for (const n of readdirSync(dest)) rmSync(join(dest, n), { recursive: true, force: true });
    throw e;
  }
}

function fill(dest, src) {
  for (const p of PUBLISH) {
    for (const f of filesOf(src, p)) {
      mkdirSync(dirname(join(dest, f)), { recursive: true });
      copyFileSync(join(src, f), join(dest, f));
    }
  }
  const html = readFileSync(join(src, 'index.html'), 'utf8');
  const { html: packed, files } = bundleScripts(html);
  const read = (f) => readFileSync(join(src, f), 'utf8');
  writeFileSync(join(dest, BUNDLE), joinScripts(files, read));
  writeFileSync(join(dest, 'index.html'), packed);
  for (const f of files) rmSync(join(dest, f));
  const css = read('css/styles.css');
  const small = minifyCss(css);
  writeFileSync(join(dest, 'css/styles.css'), small);
  writeFileSync(join(dest, 'sw.js'), swWithBundle(read('sw.js'), files));
  return { files, scriptsBefore: files.length + 1, scriptsAfter: 2, cssBefore: Buffer.byteLength(css), cssAfter: Buffer.byteLength(small) };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const arg = process.argv.slice(2).find((a) => a.startsWith('--salida='));
  if (!arg || arg === '--salida=') {
    console.error('Uso: node tools/empaquetar.mjs --salida=<carpeta>');
    process.exit(2);
  }
  try {
    const r = build(arg.slice('--salida='.length));
    const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
    console.log(`Empaquetada en ${arg.slice('--salida='.length)}: ${r.files.length} scripts en ${BUNDLE} (de ${r.scriptsBefore} a ${r.scriptsAfter} al abrir), css/styles.css de ${kb(r.cssBefore)} a ${kb(r.cssAfter)}.`);
  } catch (e) {
    console.error(`No se empaquetó: ${e.message}`);
    process.exit(1);
  }
}
