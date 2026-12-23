#!/usr/bin/env node
/* Arma una copia de la extensión de navegador (browser-extension/) que puede mandar sus errores a Sentry: la del repo no
   pide permisos ni sale a la red, y sigue así. Quien la publica con un DSN corre esto y empaqueta la carpeta que deja.

     node tools/sentry-extension.mjs --salida=<carpeta>                    con el DSN de SENTRY_DSN
     node tools/sentry-extension.mjs --salida=<carpeta> --dsn=https://<clave>@<host>/<proyecto>
       --environment=<nombre>    o SENTRY_ENVIRONMENT; por defecto, production

   La copia suma un fondo (worker.js) y sus opciones (tools/extension-reports/), el limpiador de la app (js/sentry.js) y un
   solo permiso, `storage`: ahí quedan el interruptor, apagado, y la cuenta de lo mandado (5 por hora). No pide acceso al
   host de Sentry: el informe va como el de la web, en una consulta «simple» que Sentry acepta por CORS. content.js cambia
   en un solo sitio: si sync() falla, avisa al fondo y deja seguir el error. La carpeta tiene que estar vacía o no existir;
   ante cualquier problema no se escribe nada. No imprime el DSN. */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = join(root, 'browser-extension');
const EXTRA = join(root, 'tools', 'extension-reports');
const { parseDsn, environmentName } = createRequire(import.meta.url)('../js/sentry.js');

const ANCHOR = 'function sync() {';
/** Todo en la línea de `sync`, para que los números de línea de un informe sean los de browser-extension/content.js. El
    mensaje puede fallar (la extensión se actualizó con la página abierta): entonces se calla, y el error sigue su camino. */
const WRAPPER =
  "function sync() { try { draw(); } catch (e) { tell(e); throw e; } } " +
  "function tell(e) { try { var p = chrome.runtime.sendMessage({ kind: 'error', type: String((e && e.name) || 'Error'), message: String((e && e.message) || e), stack: String((e && e.stack) || '') }); if (p && p.catch) p.catch(function () {}); } catch (_) {} } " +
  'function draw() {';

/** content.js con el aviso al fondo. Lanza si `sync` no está exactamente una vez: antes un fallo que una copia muda. */
export function withReport(content) {
  if (content.split(ANCHOR).length !== 2) throw new Error(`content.js no tiene «${ANCHOR}» una sola vez: hay que revisar tools/sentry-extension.mjs`);
  return content.replace(ANCHOR, () => WRAPPER);
}

/** El manifiesto de la copia. Chrome toma `service_worker` y Firefox `scripts`: los dos juntos, desde la versión 121 de cada uno. */
export function withWorker(manifest) {
  const gecko = manifest.browser_specific_settings.gecko;
  return {
    ...manifest,
    minimum_chrome_version: '121',
    permissions: ['storage'],
    background: { service_worker: 'worker.js', scripts: ['sentry.js', 'repo.js', 'config.js', 'worker.js'] },
    options_ui: { page: 'options.html', open_in_tab: true },
    browser_specific_settings: {
      gecko: { ...gecko, strict_min_version: '121.0', data_collection_permissions: { required: ['none'], optional: ['technicalAndInteraction'] } },
    },
  };
}

const TEXTS = {
  en: {
    reports: 'Send error reports',
    reportsHelp: "Off unless you turn it on. When the button breaks, it sends Sentry the kind of error, its message and where in the extension's code it happened, with its version and your operating system. The page's address, repository and people names and your IP address are left out. Up to 5 an hour.",
  },
  es: {
    reports: 'Enviar informes de errores',
    reportsHelp: 'Apagado hasta que lo actives. Cuando el botón falla, envía a Sentry el tipo de error, su mensaje y en qué parte del código de la extensión pasó, con su versión y tu sistema operativo. Quedan fuera la dirección de la página, los nombres de repositorios y personas y tu dirección IP. Hasta 5 por hora.',
  },
};

/** Los archivos de la copia que no son iguales a los del repo: { ruta: texto }. */
export function filesFor({ dsn, environment = '' }) {
  const target = parseDsn(dsn);
  if (!target) throw new Error('el DSN no es uno de Sentry: https://<clave>@<host>/<proyecto>');
  const read = (f) => readFileSync(join(BASE, f), 'utf8');
  const manifest = JSON.parse(read('manifest.json'));
  const config = { dsn: target.dsn, release: `graphbranch-extension@${manifest.version}`, environment: environmentName(environment, 'production') };
  const out = {
    'manifest.json': JSON.stringify(withWorker(manifest), null, 2) + '\n',
    'content.js': withReport(read('content.js')),
    'config.js': `self.GB_REPORTS = ${JSON.stringify(config)};\n`,
    'sentry.js': readFileSync(join(root, 'js', 'sentry.js'), 'utf8'),
  };
  for (const [lang, texts] of Object.entries(TEXTS)) {
    const file = join('_locales', lang, 'messages.json');
    const extra = Object.entries({ lang, ...texts }).map(([k, message]) => [k, { message }]);
    out[file] = JSON.stringify({ ...JSON.parse(read(file)), ...Object.fromEntries(extra) }, null, 2) + '\n';
  }
  return out;
}

/** Escribe la copia en `out`. */
export function build(out, opts) {
  const dir = resolve(out);
  const inside = relative(BASE, dir);
  if (!inside || (!inside.startsWith('..') && !isAbsolute(inside))) throw new Error('la salida no puede ser browser-extension/: esa es la extensión sin permisos');
  if (existsSync(dir) && readdirSync(dir).length) throw new Error('la carpeta de salida no está vacía');
  const files = filesFor(opts); // antes de crear nada
  mkdirSync(dir, { recursive: true });
  cpSync(BASE, dir, { recursive: true });
  cpSync(EXTRA, dir, { recursive: true });
  for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
  return dir;
}

function main(argv, env) {
  const arg = (name) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const out = arg('salida');
  const dsn = arg('dsn') || env.SENTRY_DSN || '';
  if (!out || !dsn) return console.error(`Falta ${!out ? '--salida=<carpeta>' : 'el DSN: --dsn=… o SENTRY_DSN'}`), 1;
  try {
    console.log(`${build(out, { dsn, environment: arg('environment') || env.SENTRY_ENVIRONMENT || '' })}: la extensión con informes de errores, apagados hasta que la persona los prenda en sus opciones.`);
    return 0;
  } catch (err) {
    return console.error(`No se armó nada: ${err.message}`), 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2), process.env);
