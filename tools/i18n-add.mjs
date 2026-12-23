#!/usr/bin/env node
/* Suma textos nuevos (o cambia los que hay) en los 40 idiomas de js/locales/ de una vez, desde un JSON:

     { "pr.size": { "es": "Tamaño: {size}", "en": "Size: {size}", … },
       "pr.files": { "es": { "one": "{n} archivo", "other": "{n} archivos" }, … } }

     node tools/i18n-add.mjs textos.json --despues=pr.queue   las claves nuevas van detrás de esa, en el orden del JSON
     node tools/i18n-add.mjs textos.json                      solo cambia el texto de claves que ya están
     node tools/i18n-add.mjs textos.json … --verificar        dice qué haría, sin escribir
     --dir=<carpeta>                                          otra carpeta de idiomas (las pruebas)

   Todo o nada: antes de escribir comprueba que cada clave traiga los 40 idiomas, que cada texto sea un texto o un
   objeto de formas plurales y que el ancla esté en todos, y corre tools/check-i18n.mjs (parámetros, etiquetas y formas
   plurales) sobre una copia temporal con los textos puestos. Si algo falla, los archivos quedan como estaban. Sale 0
   si quedó bien y 1 si no. Una clave repetida en el JSON vale por su última aparición, como en todo JSON. */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FORMAS = ['zero', 'one', 'two', 'few', 'many', 'other'];

const quote = (s) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r')}'`;
const literal = (v) => (typeof v === 'string' ? quote(v) : `{ ${FORMAS.filter((f) => f in v).map((f) => `${f}: ${quote(v[f])}`).join(', ')} }`);
const esTexto = (v) => typeof v === 'string' && !!v.trim();
const esValor = (v) => esTexto(v) || (!!v && typeof v === 'object' && !Array.isArray(v) && 'other' in v && Object.entries(v).every(([f, x]) => FORMAS.includes(f) && esTexto(x)));

/** Dónde está la entrada de una clave en el archivo de un idioma, `{ de, a }` con su salto, o null. Casi todas ocupan una
    línea; las de formas plurales largas abren `{` y cierran con su propio `  },` más abajo. */
function lineaDe(src, key) {
  const inicio = `  ${quote(key)}: `;
  const de = src.startsWith(inicio) ? 0 : src.indexOf(`\n${inicio}`) + 1;
  if (!de && !src.startsWith(inicio)) return null;
  const salto = src.indexOf('\n', de);
  const linea = src.slice(de, salto < 0 ? src.length : salto);
  if (!/\{\s*$/.test(linea)) return { de, a: salto < 0 ? src.length : salto + 1 };
  const cierre = /\n {2}\},?[^\n]*(?:\n|$)/g;
  cierre.lastIndex = salto;
  const m = cierre.exec(src);
  return m ? { de, a: m.index + m[0].length } : null;
}

/** Los errores de tools/check-i18n.mjs con esos archivos puestos, sin tocar los de verdad: corre sobre una copia temporal. */
function comprobar(archivos) {
  const copia = mkdtempSync(join(tmpdir(), 'gb-i18n-add-'));
  try {
    cpSync(join(root, 'js'), join(copia, 'js'), { recursive: true, filter: (f) => f !== join(root, 'js', 'locales') });
    mkdirSync(join(copia, 'js', 'locales'));
    mkdirSync(join(copia, 'tools'));
    for (const f of ['index.html', join('tools', 'check-i18n.mjs')]) cpSync(join(root, f), join(copia, f));
    for (const [c, src] of Object.entries(archivos)) writeFileSync(join(copia, 'js', 'locales', `${c}.js`), src);
    const check = spawnSync(process.execPath, [join(copia, 'tools', 'check-i18n.mjs')], { encoding: 'utf8' });
    if (!check.status) return [];
    const errores = check.stderr.split('\n').filter((l) => l.startsWith('error'));
    return errores.length ? errores : [`error  tools/check-i18n.mjs no terminó: ${check.stderr.trim().split('\n').pop()}`];
  } finally {
    rmSync(copia, { recursive: true, force: true });
  }
}

/** Aplica `textos` a los archivos `{ código: contenido }`. Devuelve `{ archivos, nuevas, cambiadas, errores }`; con
    errores, `archivos` es null: no se escribe ninguno. */
export function aplicar(archivos, textos, despues = '') {
  const codigos = Object.keys(archivos);
  const errores = [];
  const claves = Object.keys(textos && typeof textos === 'object' && !Array.isArray(textos) ? textos : {});
  if (!claves.length) errores.push('el JSON no trae ninguna clave: { "clave": { "es": "…", "en": "…", … } }');
  const nuevas = [];
  for (const key of claves) {
    if (!/^[\w.-]+$/.test(key)) errores.push(`"${key}": no es una clave`);
    const por = textos[key];
    if (!por || typeof por !== 'object' || Array.isArray(por)) {
      errores.push(`"${key}": tiene que ser { "es": "…", "en": "…", … }, un texto por idioma`);
      continue;
    }
    const faltan = codigos.filter((c) => !(c in por));
    const sobran = Object.keys(por).filter((c) => !codigos.includes(c));
    if (faltan.length) errores.push(`"${key}": faltan ${faltan.join(', ')}`);
    if (sobran.length) errores.push(`"${key}": no son idiomas de la app: ${sobran.join(', ')}`);
    const malos = codigos.filter((c) => c in por && !esValor(por[c]));
    if (malos.length) errores.push(`"${key}": ni un texto ni un objeto de formas plurales con "other" en ${malos.join(', ')}`);
    const estan = codigos.filter((c) => lineaDe(archivos[c], key));
    if (!estan.length) nuevas.push(key);
    else if (estan.length < codigos.length) errores.push(`"${key}": ya está en ${estan.length} de ${codigos.length} idiomas; arregla eso antes`);
  }
  if (nuevas.length) {
    const sin = despues ? codigos.filter((c) => !lineaDe(archivos[c], despues)) : [];
    if (!despues) errores.push(`claves nuevas (${nuevas.join(', ')}): di detrás de cuál van con --despues=<clave>`);
    else if (sin.length) errores.push(`el ancla "${despues}" no está en ${sin.join(', ')}`);
  }
  if (errores.length) return { archivos: null, nuevas, cambiadas: [], errores };
  const cambiadas = claves.filter((k) => !nuevas.includes(k));
  const out = {};
  for (const c of codigos) {
    let src = archivos[c];
    const linea = (k) => `  ${quote(k)}: ${literal(textos[k][c])},\n`;
    for (const k of cambiadas) {
      const { de, a } = lineaDe(src, k);
      src = src.slice(0, de) + linea(k) + src.slice(a);
    }
    if (nuevas.length) {
      const { a } = lineaDe(src, despues);
      src = src.slice(0, a) + nuevas.map(linea).join('') + src.slice(a);
    }
    out[c] = src;
  }
  return { archivos: out, nuevas, cambiadas, errores };
}

function main(argv) {
  const op = (n) => argv.find((x) => x.startsWith(`--${n}=`))?.slice(n.length + 3) || '';
  const ruta = argv.find((x) => !x.startsWith('--'));
  const raras = argv.filter((x) => x.startsWith('--') && !/^--(despues=|dir=|verificar$)/.test(x));
  if (!ruta || raras.length) {
    console.error(raras.length ? `opción desconocida: ${raras.join(' ')}` : 'uso: node tools/i18n-add.mjs <textos.json> [--despues=<clave>] [--verificar]');
    return 1;
  }
  const dir = op('dir') || join(root, 'js', 'locales');
  let textos;
  let archivos;
  let leyendo = ruta;
  try {
    textos = JSON.parse(readFileSync(ruta, 'utf8'));
    leyendo = dir;
    archivos = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => [f.slice(0, -3), readFileSync(join(dir, f), 'utf8')]));
  } catch (e) {
    console.error(`no se pudo leer ${leyendo}: ${e.message}`);
    return 1;
  }
  const r = aplicar(archivos, textos, op('despues'));
  for (const e of r.errores) console.error(`error  ${e}`);
  if (r.errores.length) return 1;
  const fallas = comprobar(r.archivos);
  if (fallas.length) {
    console.error(`${fallas.join('\n')}\nNo se escribió nada.`);
    return 1;
  }
  const verificar = argv.includes('--verificar');
  if (!verificar) for (const [c, src] of Object.entries(r.archivos)) if (src !== archivos[c]) writeFileSync(join(dir, `${c}.js`), src);
  console.log(`${verificar ? 'Sin escribir: ' : ''}${r.nuevas.length} clave(s) nueva(s) y ${r.cambiadas.length} cambiada(s) en ${Object.keys(archivos).length} idiomas`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main(process.argv.slice(2));
