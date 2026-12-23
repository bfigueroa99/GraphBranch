#!/usr/bin/env node
/* Arma la copia de la web que se publica, empaquetada (pedido de Benjamin en GraphBranch#438, GB-7: «sí a empaquetar y
   minificar, solo al publicar»). El repo no cambia: la app sigue estática y sin compilación, y esto escribe en otra
   carpeta lo que se sube a la web.

     node tools/empaquetar.mjs --salida=<carpeta>     la copia empaquetada (la carpeta no existe o está vacía)

   Qué hace en la copia, y nada más:
   - Los scripts propios y de vendor/ que index.html carga en el <body> van en uno solo, js/graphbranch.js, en el
     mismo orden y sin envolverlos (d3 y Three.js dejan sus globales como siempre).
     js/i18n.js queda aparte, en el <head>: ubica los idiomas por su propia dirección (document.currentScript).
     De unas 55 peticiones al abrir la página quedan 2 scripts.
   - css/styles.css va minificado: sin comentarios y sin los espacios que no cambian nada (las cadenas y url() quedan
     como estaban).
   - sw.js guarda el paquete en lugar de los archivos que juntó, que salen de la copia; lo demás (los idiomas,
     js/sentry.js a demanda, las fuentes, los íconos) queda igual.
   - Los de js/ van minificados (minifyJs: sin comentarios ni sangría, con un tokenizador propio y sin dependencias;
     los de vendor/ ya vienen así), y el paquete trae su mapa de fuentes por línea (js/graphbranch.js.map, con el texto
     original adentro), que las herramientas del navegador piden solo si están abiertas.
   Correrlo dos veces sobre la misma carpeta se niega (no pisa nada). Encima de la copia se puede correr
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
  return packScripts(files, (f) => ({ code: read(f) })).code;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** Un número en base 64 VLQ, como lo piden los mapas de fuentes. */
function vlq(n) {
  let v = n < 0 ? (-n << 1) | 1 : n << 1;
  let out = '';
  do {
    let digit = v & 31;
    v >>>= 5;
    if (v) digit |= 32;
    out += B64[digit];
  } while (v);
  return out;
}

/** El paquete y su mapa de fuentes por línea: `read(f)` da { code, lines } (lines[k], la línea del original de la línea
    k del código; sin lines, una a una). El mapa lleva cada línea del paquete a su archivo y su línea, así las
    herramientas del navegador muestran el archivo de verdad. */
export function packScripts(files, read, name = BUNDLE.split('/').pop()) {
  const out = ['/* GraphBranch: los scripts de index.html en uno solo (tools/empaquetar.mjs). */', ';'];
  const map = ['', ''];
  let prev = { src: 0, line: 0 };
  const contents = [];
  files.forEach((f, k) => {
    const { code, lines, original = code } = read(f);
    contents.push(original);
    out.push(`/* ${f} */`);
    map.push('');
    const body = code.replace(/\s+$/, '').split('\n');
    body.forEach((text, j) => {
      const orig = (lines?.[j] ?? j + 1) - 1;
      map.push(vlq(0) + vlq(k - prev.src) + vlq(orig - prev.line) + vlq(0));
      prev = { src: k, line: orig };
      out.push(text);
    });
    out.push(';');
    map.push('');
  });
  // las rutas, desde js/ (donde está el paquete), y el texto de cada archivo adentro: en la copia no van sueltos
  const json = { version: 3, file: name, sources: files.map((f) => relative('js', f).split('\\').join('/')), sourcesContent: contents, names: [], mappings: map.join(';') };
  return { code: out.join('\n') + '\n', map: JSON.stringify(json) };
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

const KEYWORDS_BEFORE_EXPR = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);

/** JavaScript sin comentarios ni sangría, con los espacios juntados: lo de adentro de una cadena, una plantilla (`…`,
    con sus `${…}`) o una expresión regular queda como estaba. Cada salto de línea entre dos piezas se deja (uno solo),
    así la inserción automática de `;` hace lo mismo que en el original; un espacio se quita solo si de un lado hay un
    signo y no junta dos que cambian de sentido (`+ +`, `- -`, `/ /`). Un `/` es una expresión regular si lo que vino
    antes no puede terminar un valor (un signo que no es `)` ni `]`, o una palabra como `return`). Un comentario que
    empieza con `/*!` (las licencias) se deja. */
export function minifyJs(src, { lines = null } = {}) {
  const out = [];
  let line = 1; // la línea del original donde va la pieza que se está leyendo
  if (lines) lines.length = 0;
  let gap = ''; // '' nada, ' ' espacio, '\n' salto: lo que había entre la pieza anterior y la que sigue
  let last = ''; // la última pieza significativa, para saber si un / es división o una expresión regular
  const recent = []; // las últimas piezas (para un ++ o -- de después: i++ / 2)
  const parens = []; // por cada ( abierta: si es la de un if, while, for o with (tras su ) puede venir una regex)
  let closedCtrl = false; // la última pieza fue la ) de un if, while, for o with
  const braces = []; // por cada { abierta: 'tpl' si es la ${ de una plantilla, 'code' si no
  const word = (c) => /[\w$\u0080-\uffff]/.test(c);
  const emit = (tok) => {
    if (out.length && gap) {
      const prev = out[out.length - 1];
      const a = prev[prev.length - 1];
      const b = tok[0];
      if (gap === '\n') {
        out.push('\n');
        lines?.push(line);
      } else if ((word(a) && word(b)) || (a === '+' && b === '+') || (a === '-' && b === '-') || (a === '/' && b === '/') || (a === '<' && b === '!') || (/\d/.test(a) && b === '.') || (a === '.' && /\d/.test(b)) || (prev[0] === '/' && prev.length > 1 && word(b))) out.push(' '); // a<!--b sería un comentario; /a/ in o, unas banderas
    } else if (!out.length) lines?.push(line);
    gap = '';
    out.push(tok);
    closedCtrl = tok === ')' && parens.pop() === true;
    if (tok === '(') parens.push(['if', 'while', 'for', 'with'].includes(last));
    last = tok;
    recent.push(tok);
    if (recent.length > 3) recent.shift();
    // una plantilla o un comentario /*! de varias líneas: cada línea suya sigue a la del original
    const nl = (tok.match(/\n/g) || []).length;
    for (let k = 1; k <= nl; k++) lines?.push(line + k);
    line += nl;
  };
  const regexAllowed = () => {
    if (!last) return true;
    if (last[0] === '"' || last[0] === "'") return false; // una cadena: un valor
    if (last[0] === '`' || (last[0] === '}' && last.length > 1)) return last.endsWith('${'); // una plantilla, o su ${
    if (last[0] === '/' && last.length > 1) return false; // una expresión regular
    if (word(last[last.length - 1])) return !/^\d/.test(last) && KEYWORDS_BEFORE_EXPR.has(last); // nombre o número
    if (last === ')') return closedCtrl; // if (x) /re/.test(y): tras la ) de un if, while, for o with
    // i++ / 2: un ++ o -- que sigue a un valor termina ese valor
    if ((last === '+' || last === '-') && recent.length >= 3 && recent[1] === last) {
      const before = recent[0];
      if (word(before[before.length - 1]) || before === ')' || before === ']') return false;
    }
    return last !== ']';
  };
  /** Lee una plantilla desde `i` (en el ` o justo tras el } de un ${…}) hasta su ` de cierre o el próximo ${. */
  const template = (i) => {
    let j = i + 1;
    while (j < src.length) {
      if (src[j] === '\\') j += 2;
      else if (src[j] === '`') return { end: j + 1, open: false };
      else if (src[j] === '$' && src[j + 1] === '{') return { end: j + 2, open: true };
      else j++;
    }
    throw new Error('plantilla sin cerrar');
  };
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') {
      const end = src.indexOf('\n', i);
      i = end < 0 ? src.length : end;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) throw new Error('comentario sin cerrar');
      const body = src.slice(i, end + 2);
      if (body[2] === '!') emit(body);
      else {
        if (!gap) gap = body.includes('\n') ? '\n' : ' ';
        else if (body.includes('\n')) gap = '\n';
        line += (body.match(/\n/g) || []).length;
      }
      i = end + 2;
      continue;
    }
    if (/\s/.test(c)) {
      if (c === '\n' || c === '\r' || c === '\u2028' || c === '\u2029') gap = '\n';
      else if (!gap) gap = ' ';
      if (c === '\n') line++;
      i++;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\n') throw new Error('cadena sin cerrar');
        j += src[j] === '\\' ? (src[j + 1] === '\r' && src[j + 2] === '\n' ? 3 : 2) : 1; // \ al final de una línea CRLF
      }
      emit(src.slice(i, j + 1));
      i = j + 1;
      continue;
    }
    if (c === '`') {
      const t = template(i);
      emit(src.slice(i, t.end));
      if (t.open) braces.push('tpl');
      i = t.end;
      continue;
    }
    if (c === '{') {
      braces.push('code');
      emit('{');
      i++;
      continue;
    }
    if (c === '}') {
      if (braces.pop() === 'tpl') {
        const t = template(i);
        emit(src.slice(i, t.end));
        if (t.open) braces.push('tpl');
        i = t.end;
        continue;
      }
      emit('}');
      i++;
      continue;
    }
    if (c === '/' && regexAllowed()) {
      let j = i + 1;
      let cls = false;
      while (j < src.length) {
        const d = src[j];
        if (d === '\n') throw new Error(`expresión regular sin cerrar cerca de «${src.slice(i, i + 40)}»`);
        if (d === '\\') j += 2;
        else {
          if (d === '[') cls = true;
          else if (d === ']') cls = false;
          else if (d === '/' && !cls) break;
          j++;
        }
      }
      j++;
      while (j < src.length && /[a-z]/i.test(src[j])) j++; // las banderas
      emit(src.slice(i, j));
      i = j;
      continue;
    }
    if (word(c)) {
      let j = i + 1;
      while (j < src.length && word(src[j])) j++;
      // un número con punto decimal o exponente sigue siendo una sola pieza (1.5, 1e-3)
      if (/^\d/.test(c)) while (j < src.length && (word(src[j]) || src[j] === '.' || ((src[j] === '-' || src[j] === '+') && /e$/i.test(src.slice(i, j)) && !/^0x/i.test(src.slice(i, j))))) j++;
      emit(src.slice(i, j));
      i = j;
      continue;
    }
    // un signo, de a uno: los de varios caracteres (=== >>> ?. ...) quedan juntos porque no hay espacio entre ellos
    emit(c);
    i++;
  }
  return out.join('') + '\n';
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
  // los de js/ van minificados; los de vendor/ ya vienen así (y llevan su licencia arriba)
  const pack = (f) => {
    if (!f.startsWith('js/')) return { code: read(f) };
    const lines = [];
    const original = read(f);
    return { code: minifyJs(original, { lines }), lines, original };
  };
  const { code, map } = packScripts(files, pack);
  // el mapa de fuentes: las herramientas del navegador lo piden solo si están abiertas, y sw.js no lo guarda
  const bundle = `${code}//# sourceMappingURL=${BUNDLE.split('/').pop()}.map\n`;
  writeFileSync(join(dest, BUNDLE), bundle);
  writeFileSync(join(dest, `${BUNDLE}.map`), map);
  writeFileSync(join(dest, 'index.html'), packed);
  for (const f of files) rmSync(join(dest, f));
  const css = read('css/styles.css');
  const small = minifyCss(css);
  writeFileSync(join(dest, 'css/styles.css'), small);
  writeFileSync(join(dest, 'sw.js'), swWithBundle(read('sw.js'), files));
  const jsBefore = files.reduce((n, f) => n + Buffer.byteLength(read(f)), 0);
  return { files, scriptsBefore: files.length + 1, scriptsAfter: 2, cssBefore: Buffer.byteLength(css), cssAfter: Buffer.byteLength(small), jsBefore, jsAfter: Buffer.byteLength(bundle) };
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
    console.log(`Empaquetada en ${arg.slice('--salida='.length)}: ${r.files.length} scripts en ${BUNDLE} (de ${r.scriptsBefore} a ${r.scriptsAfter} al abrir), css/styles.css de ${kb(r.cssBefore)} a ${kb(r.cssAfter)}, los scripts de ${kb(r.jsBefore)} a ${kb(r.jsAfter)}.`);
  } catch (e) {
    console.error(`No se empaquetó: ${e.message}`);
    process.exit(1);
  }
}
