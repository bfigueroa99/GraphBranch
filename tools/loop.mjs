#!/usr/bin/env node
/* El loop de mejora continua: elige la iteración que toca, vigila IMPROVEMENTS.md, reclama la rama
   de la iteración en origin y mide la web publicada. Solo módulos de Node y git, sin dependencias.

     node tools/loop.mjs --siguiente [--json]     qué iteración toca: número, tipo, eje, ítem y por qué
     node tools/loop.mjs --check [--sin-suites]   las reglas de IMPROVEMENTS.md, la skill, el prompt, las skills del repo y
                                                  la pasada de Replica (sin red); sobre el árbol, también las cifras de la
                                                  última «Validado:» contra node --test y la lista de las e2e (un minuto
                                                  más; --sin-suites lo salta, y npm run check lo pasa)
     node tools/loop.mjs --reclamar [--relevo] [--sin-red] [--horas 1.5] [--repo <dir>]
                                                  reclama la rama loop/N en origin: el push es el candado
     node tools/loop.mjs --publicado              compara la web de GitHub Pages con origin/master (el release)
     node tools/loop.mjs --salud [--sin-red]      la salud del loop: disparos perdidos, reclamos, ramas, issues que
                                                  atender, cumplimiento de la skill, rebanado de un ítem y la cola
                                                  Para Benjamin; cada «Acción:» se atiende
     node tools/loop.mjs --issues [--json] [--entrada <ruta|->]
                                                  los issues abiertos por grupo: pedidos del dueño (--reclamar toma el
                                                  primero), en curso, esperando a una persona, para cerrar, ignorados y
                                                  sin confianza; con gh, o del JSON de --entrada. Nunca sale con error
     node tools/loop.mjs --rotar [--repo <dir>]   deja las últimas entradas de la bitácora en IMPROVEMENTS.md y
                                                  lleva las demás a docs/BITACORA.md, y los ítems hechos de la
                                                  hoja de ruta a docs/HOJA.md
     node tools/loop.mjs --limpiar [--borrar] [--repo <dir>]
                                                  las ramas loop/K de iteraciones ya fusionadas; --borrar las borra
                                                  de origin en un solo push (desde un PC: en la nube, el proxy lo niega)
     node tools/loop.mjs --frontera [--repo <dir>]
                                                  la frontera (tools/frontera.py) sobre lo que se va a publicar: sin
                                                  pruebas borradas ni debilitadas, umbrales ni config de la puerta
                                                  tocados sin declarar; la corre npm run check
     node tools/loop.mjs --skills <palabras…> [--repo <dir>]
                                                  busca en el catálogo de skillsf99 (sin red, con una consulta de
                                                  control) las skills para el ítem o el pendiente elegido
     --archivo <ruta> | --ref <ref>               leen otro IMPROVEMENTS.md: un archivo, o git show <ref>:IMPROVEMENTS.md

   La bitácora vive en dos archivos: las últimas entradas en IMPROVEMENTS.md y las anteriores en
   docs/BITACORA.md; la hoja de ruta también: los pendientes en IMPROVEMENTS.md y los hechos en docs/HOJA.md.
   --siguiente, --check, --reclamar y --salud leen los cuatro juntos.

   Códigos de salida. --siguiente y --check: 0 bien, 1 formato (o algún ERROR), 2 sin ítem.
   --reclamar: 0 reclamada o relevada · 1 formato · 2 sin ítem · 3 ocupada · 4 vencida · 5 sin remoto ·
               6 retomar (el reclamo es de esta misma sesión).
   --publicado: 0 al día · 2 atrasada o sin publicar · 4 no se pudo comprobar.
   --salud: 0 sin acciones · 3 con alguna «Acción:» · 5 sin acceso a origin. --issues: 0, aunque no los pueda leer.
   --rotar: 0 rotada o nada que rotar · 1 formato. --limpiar: 0 bien · 5 sin acceso a origin o push negado.
   --frontera: 0 en verde · 1 rota · 2 no evaluada (sin python3, sin origin/dev o sin la frontera).
   --skills: 0 con candidatas · 1 ninguna en el catálogo (el control sí dio) · 2 sin palabras · 5 sin el catálogo o
             sin comprobar (el control volvió vacío, o falló python3 o elegir.py). */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, hostname, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { TIPOS } from './audit.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Los ejes del Mapa de alcance, en su orden. */
export const EJES = ['Fuentes', 'Datos', 'Plataformas', 'Escala', 'Salidas', 'Análisis', 'Público'];
/** Todos los flags del CLI: --check (R8) comprueba que la skill no nombre otros. */
export const FLAGS = ['--siguiente', '--check', '--reclamar', '--publicado', '--salud', '--issues', '--rotar', '--limpiar', '--frontera', '--skills', '--borrar', '--relevo', '--sin-red', '--horas', '--repo', '--archivo', '--ref', '--entrada', '--json', '--sin-suites', '--help'];
/** Horas sin commits a partir de las cuales una rama loop/N se da por abandonada y se puede relevar. Tiene
    que ser menos que CRON_H: si no, el disparo siguiente a una sesión muerta la encuentra «Ocupada» y se
    pierde también ese (loop/128: reclamada el 2026-10-23 a las 16:05 y dejada sin fusionar a las 16:30; el
    disparo de las 20:04 salió con 3 y la relevó el de las 00:05: 11,9 h sin iteración). Las iteraciones
    109 a 134 tardaron de 8 a 81 min del reclamo al merge (las 136 a 148, de 9 a 36), y cada push renueva el
    reclamo. Con el cron cada 2 h (2026-10-28), 1,5 h: vence antes del disparo siguiente y no antes de lo
    que tardó entera la iteración más larga. Con la rotación de 5 h y después de 6 h (2026-11-16), la siguiente llega mucho después. */
export const RECLAMO_H = 1.5;
/** La rama de integración: cada loop/N sale de ella, su PR se fusiona en ella y de ella se leen la hoja de
    ruta y la bitácora. Pedido de Benjamin, 2026-10-27: el loop trabaja en dev y master queda de release. */
export const BASE = 'dev';
/** La rama de release: la publica GitHub Pages (--publicado la compara con la web) y solo recibe dev cuando
    Benjamin lo promueve. */
export const RELEASE = 'master';
/** El refspec de BASE escrito entero: en un clon de una sola rama (git clone --depth, que trae solo master),
    `git fetch origin dev` deja dev en FETCH_HEAD y no crea origin/dev. */
const REF_BASE = `+refs/heads/${BASE}:refs/remotes/origin/${BASE}`;
/** Los subtipos de una iteración de mantenimiento, en el orden en que desempatan. */
export const SUBTIPOS = ['Errores', 'QA', 'Accesibilidad', 'Seguridad', 'Rendimiento', 'Deuda'];
/** Los que, sin pendientes propios, auditan su área; Errores y Deuda necesitan un pendiente. */
export const AUDITABLES = ['QA', 'Accesibilidad', 'Seguridad', 'Rendimiento'];
/** Las subsecciones de Mantenimiento, en su orden. */
export const PRIORIDADES = ['Alta', 'Media', 'Baja'];
/** La entrada de la bitácora desde la que rige el protocolo de QA: las iteraciones registradas después
    llevan la viñeta «- QA:» y, si son de mantenimiento, su subtipo en la cabecera y su «Reproducción» o
    sus «Hallazgos». Por posición y no por número: las iteraciones siguen fusionándose mientras se revisa. */
export const MARCA_PROTOCOLO = 'Cambio de maquinaria: protocolo de QA';
/** Días que vale la investigación de mercado: pasados, reponer la hoja de ruta empieza por investigar. */
export const INVESTIGACION_DIAS = 30;
/** Días que vale la pasada de Replica (replica/recon.md y replica/features.csv, la paridad con la app de
    referencia): pasados, la próxima reposición de la hoja de ruta la rehace. */
export const REPLICA_DIAS = 30;
/** Las columnas de replica/features.csv que lee parity.py (.claude/skills/replica-diff/). */
export const COLUMNAS_REPLICA = ['feature', 'area', 'priority', 'original', 'clone', 'notes'];
/** Tope de competidores de la arena en el loop (.claude/skills/arena/bracket.py): con 8 son 3 rondas y 43
    llamadas de subagente; la skill trae 100 por defecto (595) y --quick (16, 91), que el loop no usa. */
export const ARENA_MAX = 8;
/** La entrada de la bitácora desde la que cada iteración lleva «- Arena:» (lo que corrió, o por qué no
    aplica). Por posición, como MARCA_PROTOCOLO. */
export const MARCA_ARENA = 'Cambio de maquinaria: la arena';
/** La CLI de find-skills (.claude/skills/find-skills/, de vercel-labs/skills), con la versión fija: si la CLI
    cambia en npm, no cambia bajo el loop. */
export const SKILLS_CLI = 'skills@1.7.4';
/** La entrada de la bitácora desde la que cada iteración lleva «- Skills:» (qué buscó en el ecosistema de
    skills y qué hizo con lo que encontró, o por qué no aplica). Por posición, como MARCA_ARENA. */
export const MARCA_SKILLS = 'Cambio de maquinaria: find-skills';
/** El catálogo de skills de la cuenta: CLAUDE.md (el bloque de skillsf99, pedido de Benjamin del 2026-12-09) manda
    buscar ahí primero, también para un paso del loop, y afuera (find-skills) solo lo que el catálogo no tiene. Hasta
    entonces el paso buscaba solo en skills.sh: en 195 iteraciones con «- Skills:», ninguna consultó una skill de
    afuera (191 «no aplica», 4 descartadas), y desde la 308 el índice no responde desde la nube. --skills corre el
    buscador del catálogo (elegir.py, solo la biblioteca de Python, sin red) donde lo deja la rotación (SKILLSF99),
    en la caché de elegir.py o en un clon hermano del repo. */
export const SKILLSF99 = { script: 'skills/elegir-skills/scripts/elegir.py', indice: 'loop/catalogo.json', cache: ['skillsf99', 'skillsf99'], repo: 'bfigueroa99/skillsf99' };
/** La consulta de control de --skills: tiene que dar resultados en cualquier catálogo. Si vuelve vacía, la búsqueda
    no dio «ninguna»: no se pudo comprobar (una búsqueda vacía no es «no hay», §6 de crear-loop en skillsf99). */
export const CONTROL_SKILLS = 'pruebas';
/** La entrada de la bitácora desde la que «- Skills:» registra la búsqueda en el catálogo de skillsf99 («no aplica»
    solo sin el catálogo) y «- Arena:» va solo si la arena corrió: de 221 iteraciones con la viñeta, ninguna la
    corrió (desde el 2026-12-09 la rotación lanza cada iteración en su sesión, con subagentes, y tampoco: «una sola
    forma obvia»). Por posición, como MARCA_SKILLS. */
export const MARCA_CATALOGO = 'Cambio de maquinaria: las skills de skillsf99';
/** Cómo empieza el motivo de «no aplica: sin el catálogo de skillsf99 (…)» que imprime --skills: R5 no acepta otro. */
export const SIN_CATALOGO = ['no está en SKILLSF99', 'la consulta de control', 'elegir.py salió'];
/** Los huecos de la plantilla que imprime --skills: una línea que todavía los tiene no se llenó. */
const RE_PLANTILLA_SKILLS = /<(?:skill|nombre|consulta|qué se tomó|por qué no calza|motivo|dueño\/repo|commit7|licencia|lo que dijo|lo que dio find-skills[^<>]*)>/;
/** Las palabras que el buscador de skillsf99 no usa (elegir.py: de dos letras o más, en ASCII, sin las vacías): una
    consulta solo con ellas no busca nada, y su «Ninguna skill coincide» no diría que el catálogo no tiene. */
const VACIAS_SKILLS = new Set('de la el los las un una unos unas en y o u a al del lo le les se que con por para sin sobre como mas pero su sus es son the of to in on at an and or for with by from is it as be this that'.split(' '));
const terminosSkills = (q) => q.normalize('NFKD').replace(/[^\x00-\x7f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && !VACIAS_SKILLS.has(w));
/** Los ítems de la hoja de ruta hasta este son anteriores a docs/investigacion.md; los que vienen después
    citan su fuente («[inv. AAAA-MM-DD]») o, si son una entrega más de otro, «[parte del ítem K]». */
export const HOJA_SIN_FUENTE = 26;
/** Lo que tarda más que una llamada en primer plano de la herramienta de shell (la corta a los 600 s y la manda
    al fondo a los 120 s sin `timeout`): en un bloque de código de la skill va lanzado con tools/esperar.mjs y
    esperado en primer plano, nunca suelto (R8). En una Routine el turno terminado es la corrida terminada, y una
    sesión que deja la puerta en el fondo y cierra el turno «esperando» deja el reclamo vivo y nada fusionado.
    Medido: `npm run check` sin e2e, 15 min a carga 12 en 4 CPU (2026-11-01); el smoke solo, ~8 min en la nube. */
export const LARGOS = [
  [/^npm run check\b/, 'npm run check'],
  [/^node tools\/smoke\.mjs\b/, 'node tools/smoke.mjs'],
  [/^node tools\/audit\.mjs\b(?!.*\s--base\b)/, 'node tools/audit.mjs'],
  [/^(?:xvfb-run(?:\s+-a)?\s+)?(?:npm run test:e2e|npx playwright test)\b/, 'las e2e'],
];
/** La guardia del loop (copia vendorizada; lo propio del repo en .claude/hooks/guardia.json): el hook PreToolUse
    que frena el push forzado, el push a master, main o dev, saltarse los hooks de git y escribir con el MCP de
    GitHub en una rama protegida. --check (R8) exige que .claude/settings.json la registre para Bash y para estas
    herramientas del MCP. */
export const GUARDIA = '.claude/hooks/guardia.py';
export const MCP_ESCRITURA = ['mcp__github__push_files', 'mcp__github__create_or_update_file', 'mcp__github__delete_file'];
/** Bytes de la skill (SKILL.md) y de cada uno de sus protocolos: lo que cabe en una salida de la herramienta de
    shell (30.000 caracteres), que es como la lee cada sesión (`git show origin/dev:…SKILL.md`, lo dice el prompt
    de la Routine). Con 42 KB la salida no cabía: la sesión la guardaba en un archivo y la releía con otra
    herramienta, dos o tres llamadas perdidas en cada arranque, y 10 KB eran de tres protocolos (skills de afuera,
    plan por consenso y arena) que no corrieron en ninguna de las iteraciones 192 a 271. Lo que no hace falta en
    cada iteración vive en un protocolo aparte, en la carpeta de la skill, y se lee cuando su paso lo dice. */
export const SKILL_MAX = 28000;
/** La carpeta de la skill: SKILL.md, PROMPT.md y los protocolos que SKILL.md manda leer cuando tocan. */
const DIR_SKILL = ['.claude', 'skills', 'iteracion'];
/** El mapa de la skill (qué skill del repo sirve en cada paso) y el registro de las skills de afuera copiadas de los
    plugins de la cuenta (procedencia, licencia y sha256 de cada SKILL.md). R15 los vigila juntos. */
const ARCHIVO_GUIAS = [...DIR_SKILL, 'GUIAS.md'];
const ARCHIVO_VENDORIZADAS = ['.claude', 'skills', 'VENDORIZADAS.md'];
/** Las skills que vienen con Claude Code: el mapa puede citarlas aunque no estén en .claude/skills/ (no se copian;
    en OpenCode no están). */
export const INCORPORADAS = ['code-review', 'security-review', 'simplify', 'dataviz', 'claude-api'];
/** Los conectores (MCP) que el mapa puede citar: no son skills ni se adjuntan al repo. */
export const CONECTORES = ['github'];
/** La entrada de la bitácora desde la que cada iteración lleva «- Guías:» (las skills del mapa que leyó, o por qué
    ninguna). Por posición, como MARCA_SKILLS. */
export const MARCA_GUIAS = 'Cambio de maquinaria: las guías del repo';
/** La entrada de la bitácora desde la que cada iteración lleva «- Issues:» (el pedido que tomó, «sin pedidos», el que
    quedó en espera o por qué no se pudieron leer). Por posición, como MARCA_GUIAS. */
export const MARCA_ISSUES = 'Cambio de maquinaria: los issues de GitHub';
/** La entrada de la bitácora desde la que cada iteración de Errores o de QA lleva «- Sentry:»: lo que Sentry vio en 24 h
    (el lector de sentry-debug-issue o el MCP), «sin acceso» o el error que dio. Sin la viñeta, «sin acceso» y «no
    miré» se ven igual, y el día que GraphBranch reporte nadie notaría que el loop sigue sin leerlo. Por posición. */
export const MARCA_SENTRY = 'Cambio de maquinaria: Sentry';
/** Los subtipos de mantenimiento que buscan defectos: miran Sentry antes de buscar a mano (MANTENIMIENTO.md). */
export const CON_SENTRY = ['Errores', 'QA'];
/** Bytes del prompt de la Routine: solo apunta a la skill y dice lo que la skill no puede decir antes de que la
    sesión la lea (sincronizar con dev y que el turno terminado es la corrida terminada). */
export const PROMPT_MAX = 750;
/** Cuántos ítems de alcance 2 o 3 (la escala de docs/investigacion.md: 1 un nicho, 2 un grupo claro, 3 casi
    todos o un público nuevo grande) deja una reposición de la hoja de ruta (REPONER.md, en la carpeta de la
    skill). Sin ninguno entre los pendientes, R4
    avisa: la directiva pide ampliar el alcance, y la hoja, repuesta una y otra vez con «otra entrega del ítem K»,
    se había quedado solo con nichos (de los PR #310 a #335, 19 expansiones de 19 fueron de alcance 1, y los 14
    ítems pendientes el 2026-11-12 también; de los primeros 21 con puntaje, 13 eran de alcance 2). */
export const ANCHOS_MIN = 5;
/** Días hacia atrás que --salud detalla los huecos de la cadencia; los anteriores van contados en una línea. */
export const HUECOS_DIAS = 7;
/** Días hacia atrás que --salud nombra las corridas muertas (los relevos fusionados en dev); las anteriores, contadas. */
export const MUERTAS_DIAS = 30;
/** La cola «Para Benjamin» es corta a propósito: con más ítems, aviso. */
export const PARA_BENJAMIN_MAX = 8;
/** Cada cuántas horas dispara el programador, por tramos: la Routine con cron `3 *\/4 * * *` desde la fusión de #44
    (la directiva) y `3 *\/2 * * *` desde el 2026-10-28 (pedido de Benjamin; el disparo de las 18:03 UTC es el primero
    que el cron de 4 h no tenía); desde el 2026-11-16, la tarea programada «Rotación cada 5 h» de seis proyectos, a las
    0, 5, 10, 15 y 20 h de Santiago (cinco por día: 4,8 h de promedio, con un tramo de 4 h a medianoche), con la Routine
    pausada. Su primer disparo para GraphBranch fue el de las 13:00 UTC (las 10 de Santiago). Ese mismo día pasó a
    «Rotación cada 6 h», a las 3, 9, 15 y 21 h de Santiago (6, 12, 18 y 0 h UTC): el de las 18:00 UTC (las 15) está en
    las dos, el de las 23:00 (las 20) ya no llegó y el de las 0:00 del 2026-11-17 (las 21) fue el primero solo de la nueva. Desde
    el 2026-11-17, «Rotación cada 12 h», a las 3 y a las 15 h de Santiago (6 y 18 h UTC): el de las 18:00 UTC de ese día
    (las 15) está en las dos, el de las 0:00 del 2026-11-18 (las 21) ya no llegó y el de las 6:00 (las 3) fue el primero
    solo de la nueva. --salud mide cada tramo
    con su intervalo: con el de ahora para toda la historia, los disparos esperados no cuadraban y cada ventana más
    larga de antes salía como un hueco (o, con un intervalo más corto que el real, cada una de ahora).
    Desde el 2026-12-09, la rotación de turnos de la cuenta (su ficha, con quién dispara y cada cuánto: TAREA.md de
    bfigueroa99/turnos-loops): cada hora elige qué proyecto corre según su peso, y GraphBranch corre cuando le toca,
    en su propia sesión. Ese tramo no tiene intervalo (`horas: null`): no hay disparos esperados ni huecos que
    contar, y no fusionar en días no es una Acción (del 2026-12-18 al 21, 84 h, la rotación no le dio turno y la
    salud lo daba como «¿el programador está pausado?»). `vivaH` es lo que la rotación tarda en dar por perdida una
    corrida que no cerró (VIVA_H de su turnos.py): hasta entonces no abre otra del mismo proyecto. */
export const CADENCIAS = [
  { desde: '2026-10-10T04:32:04Z', horas: 4 },
  { desde: '2026-10-28T18:00:00Z', horas: 2 },
  { desde: '2026-11-16T13:00:00Z', horas: 4.8 },
  { desde: '2026-11-16T18:00:00Z', horas: 6 },
  { desde: '2026-11-17T18:00:00Z', horas: 12 },
  { desde: '2026-12-09T00:00:00Z', horas: null, vivaH: 6 },
];
/** Lo mínimo que separa una corrida muerta de la siguiente del loop: el intervalo del último tramo o, con la rotación
    de turnos, lo que ella tarda en dar la corrida por perdida. RECLAMO_H tiene que ser menor. */
export const CRON_H = CADENCIAS[CADENCIAS.length - 1].horas ?? CADENCIAS[CADENCIAS.length - 1].vivaH;
export const DESDE_DIRECTIVA = CADENCIAS[0].desde;
/** Las entradas viejas de la bitácora: --rotar las lleva ahí y deja ROTAR_DEJA en IMPROVEMENTS.md, que cada
    sesión lee (312 KB el 2026-10-25, 248 KB de bitácora). Con más de ROTAR_MAX, --check (R14) avisa: se rota
    de a lotes, una vez cada ~8 iteraciones, y no en cada PR. */
export const ARCHIVO_BITACORA = 'docs/BITACORA.md';
export const ROTAR_DEJA = 8;
export const ROTAR_MAX = 16;
/** Los ítems hechos de la hoja de ruta: --rotar los lleva ahí, en orden de número, y en IMPROVEMENTS.md quedan
    los pendientes. Eran 37 de los 40 KB de la hoja (115 de 125 ítems, 2026-11-01) en un archivo que cada sesión
    lee; --siguiente, --check, --reclamar y --salud leen los dos (la numeración, los «hecho en #K» y los
    «[parte del ítem K]» ven la hoja entera). Con más de HOJA_MAX hechos en IMPROVEMENTS.md, R14 avisa. */
export const ARCHIVO_HOJA = 'docs/HOJA.md';
export const HOJA_MAX = 10;

const USO = `node tools/loop.mjs --siguiente [--json]     qué iteración toca: número, tipo, eje, ítem y por qué
node tools/loop.mjs --check [--sin-suites]   las reglas de IMPROVEMENTS.md, la skill, el prompt, las skills del repo y la pasada de Replica (sin red);
                                             sobre el árbol compara las cifras de la última «Validado:» con node --test y las e2e (--sin-suites lo salta)
node tools/loop.mjs --reclamar [--relevo] [--sin-red] [--horas ${RECLAMO_H}] [--repo <dir>]
                                             reclama la rama loop/N en origin: el push es el candado
node tools/loop.mjs --publicado              compara la web de GitHub Pages con origin/${RELEASE} (el release)
node tools/loop.mjs --salud [--sin-red]      disparos perdidos, reclamos, corridas muertas, ramas, issues que atender, cumplimiento, rebanado y Para Benjamin
node tools/loop.mjs --issues [--json] [--entrada <ruta|->]
                                             los issues abiertos por grupo (pedidos del dueño, en curso, esperando a una
                                             persona, para cerrar, ignorados, sin confianza), con gh o del JSON de --entrada
node tools/loop.mjs --rotar [--repo <dir>]   deja las últimas ${ROTAR_DEJA} entradas de la bitácora y lleva las demás a ${ARCHIVO_BITACORA},
                                             y los ítems hechos de la hoja de ruta a ${ARCHIVO_HOJA}
node tools/loop.mjs --limpiar [--borrar] [--repo <dir>]
                                             las ramas loop/K de iteraciones ya fusionadas (--borrar: las borra de origin)
node tools/loop.mjs --frontera [--repo <dir>]
                                             la frontera (tools/frontera.py) sobre lo que se va a publicar (la corre npm run check)
node tools/loop.mjs --skills <palabras…> [--repo <dir>]
                                             las skills del catálogo de skillsf99 para el ítem o el pendiente (sin red, con control)
--archivo <ruta> | --ref <ref>               leen otro IMPROVEMENTS.md: un archivo, o git show <ref>:IMPROVEMENTS.md
--help                                       esta ayuda`;

export class LoopError extends Error {
  constructor(mensaje, codigo) {
    super(mensaje);
    this.codigo = codigo;
  }
}

const EJE = EJES.join('|');
const SUB = SUBTIPOS.join('|');
// «N. **Título** · Eje · a×i/e.»: el puntaje (alcance × impacto / esfuerzo, de 1 a 3) es opcional en lo hecho
const RE_HOJA = new RegExp(`^(\\d+)\\. (~~)?\\*\\*(.+?)\\*\\*(?:~~ hecho en #(\\d+))? · (${EJE})(?: · ([1-3])×([1-3])/([1-3]))?\\.`);
// un must de la app de referencia que GraphBranch no tiene (Replica): va antes que los demás en la regla 2
const RE_MUST = /\[replica must \d{4}-\d{2}-\d{2}\]/;
const RE_MAPA = /^\| (.+?) \| (.+?) \| (.+?) \|$/;
const RE_ENTRADA = /^### (\d{4}-\d{2}-\d{2}) · (.+)$/;
const RE_ITERACION = new RegExp(`^Iteración (\\d+)(?: · (?:Expansión · (${EJE})|Mantenimiento(?: · (${SUB}))?))?$`);
const RE_VALIDADO = /^- Validado:\s*/;
const RE_SIGUIENTE = /^- \*\*Siguiente:\*\*\s*/;
const RE_QA = /^- QA:\s*\S/;
const RE_ARENA = /^- Arena:\s*\S/;
const RE_SKILLS = /^- Skills:\s*\S/;
const RE_GUIAS = /^- Guías:\s*\S/;
const RE_ISSUES = /^- Issues:\s*\S/;
// lo que dice: el pedido que tomó, que no hubo, el que esperó (y por qué) o que no se pudieron leer (y por qué)
const RE_ISSUES_FORMA = /^- Issues:\s*(?:sin pedidos\b|pedido [\w.-]+\/[\w.-]+#\d+\b|en espera [\w.-]+\/[\w.-]+#\d+\b.*\(\S.*\)|no se pudieron leer\s*\(\S.*\))/;
const RE_PEDIDO = /^- Issues:\s*pedido [\w.-]+\/[\w.-]+#\d+\b/m;
const RE_SENTRY = /^- Sentry:\s*\S/;
const RE_DECLARADO = new RegExp(`iteración (\\d+), (?:de )?\\*{0,2}(expansión|mantenimiento)\\*{0,2}(?: · (${SUB}))?[:.,]?`, 'i');
// el ítem declarado: el primer «ítem N», «pendiente N» o «auditoría» tras el tipo (un título copiado
// puede citar otro número más adelante); las entradas viejas («el primer ítem sin hacer es el 6», «toca
// el 7») no lo traen así y vale el último «es el N» o «toca el N»
const RE_ITEM = /(?<![\p{L}\p{N}])(?:(?:ítem|pendiente) (\d+)|(auditoría))/u;
const RE_ITEM_VIEJO = /(?<![\p{L}\p{N}])(?:es el|toca el) (\d+)/gu;

/* ------------------------------------------------------------------ parser */

/** Lee IMPROVEMENTS.md: Para Benjamin, Mapa de alcance, Hoja de ruta, Mantenimiento y Bitácora. Con `archivo`
    (el texto de docs/BITACORA.md), sus entradas van antes que las de IMPROVEMENTS.md, con `origen`: así la
    rotación de los subtipos, la numeración y las marcas del protocolo ven la bitácora entera. Con `hoja` (el
    texto de docs/HOJA.md, los ítems hechos que llevó --rotar), sus ítems se suman a la hoja en orden de número,
    con `origen`. */
export function parse(texto, { archivo = null, hoja = null } = {}) {
  const out = { secciones: [], benjamin: [], mapa: [], hoja: [], mantenimiento: [], subsecciones: [], bitacora: [], errores: [] };
  let seccion = '';
  let sub = '';
  let entrada = null;
  let pendiente = null;
  let item = null;
  let pedido = null;
  texto.split(/\r?\n/).forEach((linea, i) => {
    const num = i + 1;
    if (linea.startsWith('## ')) {
      seccion = linea.slice(3).trim();
      out.secciones.push(seccion);
      sub = '';
      entrada = pendiente = item = pedido = null;
      return;
    }
    const sigue = /^\s+\S/.test(linea);
    if (seccion.startsWith('Para Benjamin')) {
      const m = /^(\d+)\. (.+)/.exec(linea);
      if (m) out.benjamin.push((pedido = { n: +m[1], texto: m[2].trim(), linea: num }));
      else if (pedido && sigue) pedido.texto += ' ' + linea.trim();
      else pedido = null;
    } else if (seccion.startsWith('Mapa de alcance')) {
      const m = RE_MAPA.exec(linea);
      if (m && m[1] !== 'Eje' && !m[1].startsWith('---')) out.mapa.push({ eje: m[1], hoy: m[2], siguiente: m[3], linea: num });
    } else if (seccion.startsWith('Hoja de ruta')) {
      if (item && sigue) {
        item.texto += ' ' + linea.trim();
        return;
      }
      item = null;
      if (!/^\d+\. /.test(linea)) return;
      const m = RE_HOJA.exec(linea);
      if (!m) return out.errores.push({ linea: num, texto: linea });
      const [a, im, e] = [m[6], m[7], m[8]].map((x) => (x ? +x : null));
      item = { n: +m[1], titulo: m[3], hecho: !!m[2], pr: m[4] ? +m[4] : null, eje: m[5], puntaje: a ? { a, i: im, e, valor: (a * im) / e } : null, texto: linea, linea: num };
      out.hoja.push(item);
    } else if (seccion.startsWith('Mantenimiento')) {
      if (linea.startsWith('### ')) {
        sub = linea.slice(4).trim();
        out.subsecciones.push({ nombre: sub, linea: num });
        pendiente = null;
        return;
      }
      const m = /^(\d+)\. (.+)/.exec(linea);
      if (m) {
        // «N. [Subtipo] texto»: el subtipo dice qué clase de mantenimiento lo cierra
        const t = /^\[([^\]]+)\] (.*)$/.exec(m[2].trim());
        pendiente = { n: +m[1], texto: t ? t[2] : m[2].trim(), subtipo: t ? t[1] : null, prioridad: PRIORIDADES.includes(sub) ? sub : null, alta: sub === 'Alta', linea: num };
        out.mantenimiento.push(pendiente);
      } else if (pendiente && sigue) pendiente.texto += ' ' + linea.trim();
      else pendiente = null;
    } else if (seccion.startsWith('Bitácora')) {
      const m = RE_ENTRADA.exec(linea);
      if (m) {
        const it = RE_ITERACION.exec(m[2]);
        let tipo = null;
        if (it && it[2]) tipo = 'Expansión';
        else if (it && / · Mantenimiento( · |$)/.test(m[2])) tipo = 'Mantenimiento';
        entrada = { fecha: m[1], titulo: m[2], n: it ? +it[1] : null, tipo, eje: it?.[2] ?? null, subtipo: it?.[3] ?? null, cuerpo: '', linea: num };
        out.bitacora.push(entrada);
      } else if (entrada) entrada.cuerpo += (entrada.cuerpo ? '\n' : '') + linea;
    }
  });
  for (const p of out.mantenimiento) if (p.texto.includes('**Alta**')) p.alta = true;
  for (const it of out.hoja) it.must = RE_MUST.test(it.texto);
  out.propias = out.bitacora.length;
  out.propiasHoja = out.hoja.length;
  if (archivo) out.bitacora = [...parse(archivo).bitacora.map((e) => ({ ...e, origen: ARCHIVO_BITACORA })), ...out.bitacora];
  if (hoja) {
    const h = parse(hoja);
    out.hoja = [...h.hoja.map((it) => ({ ...it, origen: ARCHIVO_HOJA })), ...out.hoja].sort((a, b) => a.n - b.n);
    out.errores.push(...h.errores.map((x) => ({ ...x, origen: ARCHIVO_HOJA })));
  }
  return out;
}

/** Una viñeta del cuerpo de una entrada («- Validado:», «- **Siguiente:**»), con sus líneas unidas. */
function vineta(cuerpo, re) {
  const lineas = cuerpo.split('\n');
  const i = lineas.findIndex((l) => re.test(l));
  if (i < 0) return null;
  const partes = [lineas[i].replace(re, '').trim()];
  for (let j = i + 1; j < lineas.length && /^\s+\S/.test(lineas[j]); j++) partes.push(lineas[j].trim());
  return partes.join(' ');
}

/** Las cifras de una línea «- Validado:»: cuántas pruebas de `node --test` y cuántas e2e dice que pasaron (null la que
    no dice). Una puerta sin verde («pendiente», «sin verde: …») no da cifras que comparar. */
export function cifrasValidado(linea) {
  const v = String(linea ?? '').replace(RE_VALIDADO, '').trim();
  if (!v || /^(?:pendiente|sin verde)\b/i.test(v)) return { pruebas: null, e2e: null };
  const p = /(\d+) pruebas\b/.exec(v);
  // con @lento (npm run check -- --lento) corrieron más e2e que las que lista --grep-invert @lento: esa cifra no se compara
  const e = /@lento/.test(v) ? null : /(\d+) e2e\b/.exec(v);
  return { pruebas: p ? +p[1] : null, e2e: e ? +e[1] : null };
}

/** Los avisos de R6 si las cifras de la última «Validado:» no son las de las suites del árbol: una cifra copiada de
    otra corrida, o un árbol que cambió después de la puerta. `suites` es lo que da contarSuites. */
export function avisosCifras(declaradas, suites) {
  if (!suites) return [];
  if (suites.error) return [`no se pudieron contar las suites para comparar la «Validado:»: ${suites.error}`];
  const a = [];
  if (declaradas.pruebas != null && suites.pruebas != null && declaradas.pruebas !== suites.pruebas)
    a.push(`la «Validado:» de la última entrada dice ${declaradas.pruebas} pruebas y \`node --test\` corre ${suites.pruebas}: se copió de otra corrida o el árbol cambió después de la puerta`);
  if (declaradas.e2e != null && suites.e2e == null) a.push(`la «Validado:» de la última entrada dice ${declaradas.e2e} e2e y no se pudieron listar las e2e (¿falta \`npm ci\`?): esa cifra queda sin comparar`);
  else if (declaradas.e2e != null && declaradas.e2e !== suites.e2e)
    a.push(`la «Validado:» de la última entrada dice ${declaradas.e2e} e2e y \`npx playwright test --list --grep-invert @lento\` lista ${suites.e2e}: se copió de otra corrida o el árbol cambió después de la puerta`);
  return a;
}

/** Cuenta las suites del árbol de `dir`: el total de `node --test` y las e2e que corre la puerta (sin @lento), con
    GB_SIN_SUITES en el entorno para que el --check que corren las pruebas no vuelva a contarlas. */
export function contarSuites(dir = root) {
  const opts = { cwd: dir, encoding: 'utf8', env: { ...process.env, GB_SIN_SUITES: '1' }, maxBuffer: 64 * 1024 * 1024 };
  // con tope: una prueba que deja un handle abierto no cuelga el --check del arranque y del cierre
  const t = spawnSync(process.execPath, ['--test', '--test-reporter=tap'], { ...opts, timeout: 5 * 60 * 1000 });
  const pruebas = +(/^# tests (\d+)/m.exec(t.stdout ?? '') || [])[1] || 0;
  if (!pruebas) return { error: `node --test no dio su total (${t.error ? t.error.code : t.signal ? `cortado por ${t.signal}` : `salió ${t.status}`})` };
  const cli = join(dir, 'node_modules', '@playwright', 'test', 'cli.js');
  let e2e = null;
  if (existsSync(cli)) {
    const l = spawnSync(process.execPath, [cli, 'test', '--list', '--grep-invert', '@lento'], { ...opts, timeout: 2 * 60 * 1000 });
    const m = /^Total: (\d+) tests?\b/m.exec(l.stdout ?? '');
    if (m) e2e = +m[1];
  }
  return { pruebas, e2e };
}

/** Un subtipo escrito con otra caja («errores») en su forma de SUBTIPOS, o null. */
const subtipoDe = (t) => SUBTIPOS.find((s) => s.toLowerCase() === String(t || '').toLowerCase()) ?? null;

/** Qué iteración declara el «Siguiente» de una entrada: {n, tipo, subtipo, item} o null si no se entiende.
    `item` es un número o 'auditoría' (un mantenimiento sin pendiente de su subtipo). */
function declarado(sig) {
  const m = RE_DECLARADO.exec(sig);
  if (!m) return null;
  const resto = sig.slice(m.index + m[0].length);
  const directo = RE_ITEM.exec(resto);
  const viejos = [...resto.matchAll(RE_ITEM_VIEJO)];
  let item = null;
  if (directo) item = directo[2] ? 'auditoría' : +directo[1];
  else if (viejos.length) item = +viejos[viejos.length - 1][1];
  if (item === null) return null;
  return { n: +m[1], tipo: m[2].toLowerCase() === 'expansión' ? 'Expansión' : 'Mantenimiento', subtipo: subtipoDe(m[3]), item };
}

const corta = (t, max) => (t.length > max ? t.slice(0, max - 1) + '…' : t);

/* --------------------------------------------------------------- siguiente */

/** Cuánto necesita cada subtipo de mantenimiento su turno, con lo que dicen IMPROVEMENTS.md y la bitácora:
      necesidad = 2 × espera + 3 × pendientes Media + pendientes Baja (hasta 3) + expansiones sin auditar (QA, hasta 6)
    `espera`: mantenimientos con subtipo desde su último turno (si nunca tuvo, todos más uno). Así ninguno
    se queda sin turno, lo urgente adelanta y el código nuevo sin auditar empuja la QA exploratoria.
    Errores y Deuda solo compiten con un pendiente propio; los demás, sin pendientes, auditan su área.
    Devuelve los elegibles, del más necesitado al menos (empate: el orden de SUBTIPOS). */
export function necesidades(doc) {
  const its = doc.bitacora.filter((e) => e.n !== null);
  const mants = its.filter((e) => e.tipo === 'Mantenimiento' && e.subtipo);
  return SUBTIPOS.map((subtipo, orden) => {
    const p = doc.mantenimiento.filter((x) => x.subtipo === subtipo && !x.alta);
    const media = p.filter((x) => x.prioridad === 'Media').length;
    const baja = p.length - media;
    const i = mants.map((e) => e.subtipo).lastIndexOf(subtipo);
    const espera = i < 0 ? mants.length + 1 : mants.length - 1 - i;
    const desde = i < 0 ? 0 : mants[i].n;
    const codigo = subtipo === 'QA' ? Math.min(6, its.filter((e) => e.tipo === 'Expansión' && e.n > desde).length) : 0;
    const valor = 2 * espera + 3 * media + Math.min(baja, 3) + codigo;
    return { subtipo, valor, espera, media, baja, codigo, orden, elegible: AUDITABLES.includes(subtipo) || p.length > 0 };
  })
    .filter((x) => x.elegible)
    .sort((a, b) => b.valor - a.valor || a.orden - b.orden);
}

/** La hoja sin hacer en el orden en que la toma una expansión (regla 2 de la directiva; pedido de Benjamin,
    2026-10-28: por puntaje y no por el orden escrito). Primero los must de la app de referencia que faltan
    («[replica must AAAA-MM-DD]»), después los demás; dentro de cada grupo, de mayor a menor puntaje (alcance ×
    impacto / esfuerzo) y, a igual puntaje, por número, que es el orden escrito. Un ítem sin puntaje (R10 ya lo
    da como error) va al final de su grupo. */
export function ordenHoja(pend) {
  return [...pend].sort((a, b) => b.must - a.must || (b.puntaje?.valor ?? 0) - (a.puntaje?.valor ?? 0) || a.n - b.n);
}

const textoPuntaje = (it) => (it.puntaje ? `puntaje ${(Math.round(it.puntaje.valor * 10) / 10).toFixed(1).replace('.', ',')}` : 'sin puntaje');
const textoPrimero = (it) => `el primero (ítem ${it.n}, ${it.must ? 'must de Replica, ' : ''}${textoPuntaje(it)})`;

const textoNecesidad = (x) => `${x.subtipo} ${x.valor} (espera ${x.espera}, ${x.media} Media, ${x.baja} Baja${x.subtipo === 'QA' ? `, ${x.codigo} expansiones sin auditar` : ''})`;

/** Qué iteración toca según IMPROVEMENTS.md (y `archivo`, la bitácora vieja): número, tipo, eje o subtipo,
    ítem y por qué. Lanza LoopError. */
export function siguiente(texto, { archivo = null, hoja = null } = {}) {
  const doc = parse(texto, { archivo, hoja });
  const its = doc.bitacora.filter((e) => e.n !== null);
  if (!its.length) throw new LoopError('no hay ninguna «Iteración N» en la bitácora', 1);
  const M = Math.max(...its.map((e) => e.n));
  const n = M + 1;
  let tipo = n % 4 === 3 ? 'Mantenimiento' : 'Expansión';
  const pend = doc.hoja.filter((i) => !i.hecho);
  const alta = doc.mantenimiento.find((p) => p.alta);
  let item = null;
  let motivo;
  let eje = null;
  let subtipo = null;
  let lista = null;
  if (alta) {
    tipo = 'Mantenimiento';
    item = alta;
    subtipo = subtipoDe(alta.subtipo);
    motivo = 'pendiente Alta: va antes que todo';
  } else if (tipo === 'Expansión') {
    if (!pend.length) throw new LoopError('no hay ítem para expansión: reponer la hoja de ruta (regla 5)', 2);
    const ant = [...its].reverse().find((e) => e.tipo === 'Expansión');
    const ejeAnt = ant?.eje ?? null;
    const orden = ordenHoja(pend);
    item = orden.slice(0, 3).find((i) => i.eje !== ejeAnt) ?? orden[0];
    eje = item.eje;
    const primero = textoPrimero(orden[0]);
    if (!ant) motivo = `${primero}; no hay una expansión anterior`;
    else if (orden[0].eje !== ejeAnt) motivo = `${primero}; la expansión anterior (${ant.n}) fue de ${ejeAnt}`;
    else if (item !== orden[0]) motivo = `${primero} es del mismo eje que la ${ant.n} (${ejeAnt}) y entre los tres primeros hay otro eje`;
    else motivo = `${primero} es del mismo eje que la ${ant.n} (${ejeAnt}) y no hay otro eje entre los tres primeros`;
  } else {
    lista = necesidades(doc);
    subtipo = lista[0].subtipo;
    const propios = doc.mantenimiento.filter((p) => p.subtipo === subtipo);
    item = propios.find((p) => p.prioridad === 'Media') ?? propios[0] ?? null;
    motivo = `${n} mod 4 = 3; necesidad: ${lista.slice(0, 3).map(textoNecesidad).join(' > ')}`;
  }
  const ultima = doc.bitacora[doc.bitacora.length - 1];
  const s = {
    n,
    tipo,
    eje,
    subtipo,
    item: item ? item.n : 'auditoría',
    prioridad: item?.prioridad ?? null,
    titulo: tipo === 'Expansión' ? item.titulo : item ? item.texto : `auditoría de ${subtipo} (sin pendientes de ${subtipo})`,
    rama: `loop/${n}`,
    motivo,
    // un pendiente Alta va antes que todo, también que el pedido de un issue (--reclamar)
    alta: !!alta,
    necesidades: lista,
    declarado: vineta(ultima.cuerpo, RE_SIGUIENTE),
    pendientes: pend.length,
    hechos: doc.hoja.length - pend.length,
    proximo: Math.max(0, ...doc.hoja.map((i) => i.n)) + 1,
    mantenimiento: doc.mantenimiento.length,
    ultima: ultima.n === null ? `«${ultima.titulo}»` : `la iteración ${ultima.n}`,
  };
  s.siguiente = lineaSiguiente(s);
  return s;
}

/** El «Siguiente» que va a la bitácora, tal cual: R6 lo compara con --siguiente. */
export function lineaSiguiente(s) {
  if (s.tipo === 'Expansión') return `iteración ${s.n}, expansión: ítem ${s.item} (${s.titulo}, ${s.eje})`;
  const que = s.item === 'auditoría' ? `auditoría (sin pendientes de ${s.subtipo})` : `pendiente ${s.item} (${corta(s.titulo.replace(/\s+/g, ' '), 80)})`;
  return `iteración ${s.n}, mantenimiento${s.subtipo ? ` · ${s.subtipo}` : ''}: ${que}`;
}

/** El bloque de --siguiente: siete líneas, la última es el «Siguiente» para copiar. */
export function textoSiguiente(s) {
  let cabecera = `Iteración ${s.n} · Expansión · ${s.eje}`;
  let que = `Ítem ${s.item} de la hoja de ruta: ${s.titulo}`;
  if (s.tipo === 'Mantenimiento') {
    cabecera = `Iteración ${s.n} · Mantenimiento${s.subtipo ? ` · ${s.subtipo}` : ''}`;
    que = s.item === 'auditoría' ? `Auditoría de ${s.subtipo}: sin pendientes de ${s.subtipo}, se audita el área (protocolo en la skill)` : `Pendiente ${s.item}${s.prioridad ? ` (${s.prioridad})` : ''} de mantenimiento: ${corta(s.titulo, 100)}`;
  }
  return [
    cabecera,
    que,
    `Por qué: ${s.motivo}`,
    `Rama: ${s.rama}`,
    `Declarado en ${s.ultima}: ${s.declarado ?? '(sin Siguiente)'}`,
    `Hoja de ruta: ${s.pendientes} pendientes, ${s.hechos} hechos (un ítem nuevo es el ${s.proximo}) · mantenimiento: ${s.mantenimiento} pendientes`,
    `Siguiente: ${s.siguiente}`,
  ].join('\n');
}

/* ------------------------------------------------------------------- check */

function git(dir, args, env) {
  // por defecto spawnSync corta en 1 MiB y lo da por fallido: docs/BITACORA.md ya pesa más, y --reclamar elegía sin la bitácora vieja
  const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, env: env ? { ...process.env, ...env } : process.env });
  return { status: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? (r.error ? r.error.message : '') };
}
const primera = (s) => (s || '').split('\n').find((l) => l.trim()) || 'sin detalle';
const leer = (ruta) => (existsSync(ruta) ? readFileSync(ruta, 'utf8') : null);
/** true si el clon no tiene toda la historia (git clone --depth, como las sesiones cloud). */
const esSuperficial = (dir) => git(dir, ['rev-parse', '--is-shallow-repository']).stdout.trim() === 'true';
/** El fetch de los modos que salen a la red: completa la historia si el clon es superficial, porque R3, la
    cadencia y los huecos de --salud la necesitan (con --depth 50, --salud veía un hueco falso de 172 h). */
const fetchOrigin = (dir, refspecs) => git(dir, ['fetch', '-q', '--prune', ...(esSuperficial(dir) ? ['--unshallow'] : []), 'origin', ...refspecs]);
/** IMPROVEMENTS.md, la bitácora vieja y la hoja hecha tal como están en un ref; `archivo` y `hoja` son null si
    ese ref no los tiene. */
function deRef(dir, ref) {
  const t = git(dir, ['show', `${ref}:IMPROVEMENTS.md`]);
  const a = git(dir, ['show', `${ref}:${ARCHIVO_BITACORA}`]);
  const h = git(dir, ['show', `${ref}:${ARCHIVO_HOJA}`]);
  return { status: t.status, stderr: t.stderr, texto: t.stdout, archivo: a.status === 0 ? a.stdout : null, hoja: h.status === 0 ? h.stdout : null };
}

/** Las filas de un CSV como el que escribe Replica: comillas dobles (con "" dentro), comas y saltos de
    línea entre comillas, BOM y CRLF. Sin las filas en blanco. */
export function parseCsv(texto) {
  const t = texto.replace(/^﻿/, '');
  const filas = [];
  let fila = [];
  let campo = '';
  let comillas = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (comillas) {
      if (ch !== '"') campo += ch;
      else if (t[i + 1] === '"') campo += t[i++];
      else comillas = false;
    } else if (ch === '"') comillas = true;
    else if (ch === ',') {
      fila.push(campo);
      campo = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      fila.push(campo);
      filas.push(fila);
      fila = [];
      campo = '';
    } else campo += ch;
  }
  if (campo || fila.length) filas.push([...fila, campo]);
  return filas.filter((f) => f.some((c) => c.trim()));
}

/** replica/features.csv con las reglas de parity.py, pero estrictas: lo que parity.py cuenta como «no» o
    como «could» sin decirlo es aquí un error, para que la paridad mida lo que dice. Devuelve los errores,
    las filas y los must de la referencia que GraphBranch ya hace (los `skip` no cuentan, como en parity.py). */
export function matrizReplica(texto) {
  const filas = parseCsv(texto);
  const cab = (filas[0] ?? []).map((c) => c.trim().toLowerCase());
  const faltan = COLUMNAS_REPLICA.filter((c) => !cab.includes(c));
  if (!filas.length) return { errores: ['replica/features.csv está vacío'], filas: 0, must: 0, mustHechos: 0 };
  if (faltan.length) return { errores: [`replica/features.csv sin las columnas ${faltan.join(', ')} (las de parity.py: ${COLUMNAS_REPLICA.join(', ')})`], filas: 0, must: 0, mustHechos: 0 };
  const errores = [];
  let n = 0;
  let must = 0;
  let mustHechos = 0;
  filas.slice(1).forEach((f, i) => {
    const v = (c) => (f[cab.indexOf(c)] ?? '').trim();
    if (!v('feature')) return;
    n++;
    const fila = i + 2;
    const prio = v('priority').toLowerCase();
    const original = v('original').toLowerCase() || 'yes';
    const clone = v('clone').toLowerCase();
    if (!['must', 'should', 'could'].includes(prio)) errores.push(`fila ${fila}: priority «${v('priority')}» no es must, should ni could`);
    if (!['yes', 'no'].includes(original)) errores.push(`fila ${fila}: original «${v('original')}» no es yes ni no`);
    if (!['yes', 'partial', 'no', 'skip'].includes(clone)) errores.push(`fila ${fila}: clone «${v('clone')}» no es yes, partial, no ni skip`);
    else if ((clone === 'skip' || clone === 'partial') && !v('notes')) errores.push(`fila ${fila}: «${clone}» sin nota (${clone === 'skip' ? 'el motivo' : 'qué falta'})`);
    if (prio === 'must' && original === 'yes' && clone !== 'skip') {
      must++;
      if (clone === 'yes') mustHechos++;
    }
  });
  if (!n) errores.push('replica/features.csv sin filas');
  const MAX = 5;
  const cortos = errores.length > MAX ? [...errores.slice(0, MAX), `y ${errores.length - MAX} más`] : errores;
  return { errores: cortos.map((x) => (x.startsWith('fila') ? `replica/features.csv, ${x}` : x)), filas: n, must, mustHechos };
}

/** La app de referencia de Replica: «- **App de referencia:** Nombre (URL)…» en IMPROVEMENTS.md. */
export function appReferencia(texto) {
  return /^- \*\*App de referencia:\*\*\s*([^(·\n]+?)\s*(?:\(|·|$)/m.exec(texto)?.[1] ?? null;
}

/** Las entradas de docs/investigacion.md: «### AAAA-MM-DD · Nombre» bajo «## Fuentes», con su URL y su «**Implica:**». */
export function parseInvestigacion(texto) {
  const out = [];
  let seccion = '';
  let x = null;
  texto.split(/\r?\n/).forEach((linea, i) => {
    if (linea.startsWith('## ')) {
      seccion = linea.slice(3).trim();
      x = null;
      return;
    }
    if (!seccion.startsWith('Fuentes')) return;
    const m = /^### (\d{4}-\d{2}-\d{2}) · (.+)$/.exec(linea);
    if (m) out.push((x = { fecha: m[1], nombre: m[2].trim(), url: false, implica: false, linea: i + 1 }));
    else if (x) {
      if (/https:\/\/\S+/.test(linea)) x.url = true;
      if (/\*\*Implica:\*\*\s*\S/.test(linea)) x.implica = true;
    }
  });
  return out;
}

/** Las reglas R1–R14. `log` (títulos de commits), `superficial` (el clon no tiene toda la historia), `skill`,
    `protocolos` ({nombre: texto} de los demás .md de la carpeta de la skill; sin él y con `skill` inyectada, ninguno),
    `prompt`, `settings`, `investigacion` y `auditBase` (textos) y `hoy` se inyectan en las pruebas; si no, se
    leen del repo y del reloj. `archivo` es docs/BITACORA.md (la bitácora vieja), que pasa quien lee el repo. */
/** El mapa de la skill (GUIAS.md): las skills de la columna «Skill» de la tabla de «## El mapa» (lo demás de esa
    sección, la prosa, no cuenta) y las de «## De uso a mano» (`- \`nombre\`: motivo`), con su línea. */
export function parseGuias(texto) {
  const mapa = [];
  const aMano = [];
  let seccion = null;
  let col = null;
  for (const [i, linea] of texto.split('\n').entries()) {
    const h = /^## (.+?)\s*$/.exec(linea);
    if (h) {
      seccion = h[1];
      col = null;
      continue;
    }
    if (seccion === 'El mapa' && linea.startsWith('|')) {
      const celdas = linea.split('|').slice(1, -1).map((c) => c.trim());
      if (col === null) col = celdas.indexOf('Skill');
      else if (col >= 0 && !celdas.every((c) => /^:?-+:?$/.test(c))) for (const m of (celdas[col] ?? '').matchAll(/`([^`]+)`/g)) mapa.push({ skill: m[1], linea: i + 1 });
    } else if (seccion === 'De uso a mano') {
      const m = /^- `([^`]+)`(?::\s*(.*))?$/.exec(linea);
      if (m) aMano.push({ skill: m[1], motivo: m[2] ?? '', linea: i + 1 });
    }
  }
  return { mapa, aMano, sinColumna: col === -1 };
}

/** Las skills de la viñeta «- Guías: <skill> (<para qué>), …»: el nombre al empezar cada una (admite «:», para que
    el prefijo de un plugin, que en el repo no va, se vea como lo que es) y su para qué entero, aunque lleve
    paréntesis («guides/css/anchor.md (posicionamiento)»); `resto` es lo que no tiene esa forma: una skill sin su
    para qué, texto suelto. */
export function guiasLeidas(linea) {
  const s = linea.replace(/^- Guías:\s*/, '');
  const nombres = [];
  let i = 0;
  for (;;) {
    const m = /^\s*(?:y\s+)?`?([A-Za-z0-9][\w:.-]*)`?\s*\(/.exec(s.slice(i));
    if (!m) break;
    nombres.push(m[1]);
    i += m[0].length;
    for (let prof = 1; i < s.length && prof; i++) prof += s[i] === '(' ? 1 : s[i] === ')' ? -1 : 0;
    i += /^\s*[,;]?\s*/.exec(s.slice(i))[0].length;
  }
  return { nombres, resto: s.slice(i).trim().replace(/\.$/, '') };
}

/** Las filas del registro (VENDORIZADAS.md): la skill, entre comillas invertidas en la primera celda, y el sha256 de
    su SKILL.md tal como quedó en el repo (con finales de línea LF). */
export function parseVendorizadas(texto) {
  const out = [];
  for (const [i, linea] of texto.split('\n').entries()) {
    const m = /^\| `([^`]+)` \|/.exec(linea);
    if (m) out.push({ skill: m[1], sha256: /\b[0-9a-f]{64}\b/.exec(linea)?.[0] ?? null, linea: i + 1 });
  }
  return out;
}

export function check(texto, { archivo = null, hoja = null, log, superficial, skill, protocolos, prompt, settings, opencode, investigacion, auditBase, recon, features, guias, vendorizadas, suites = null, hoy = new Date(), dir = root } = {}) {
  const doc = parse(texto, { archivo, hoja });
  // las skills del repo: el mapa de la skill y el registro de las vendorizadas (R15); R5 mira que lo que la bitácora
  // dice haber leído esté en el mapa. Una skill existe si su carpeta tiene SKILL.md, si viene con Claude Code o si es
  // un conector
  const guiasTxt = guias ?? leer(join(dir, ...ARCHIVO_GUIAS));
  const vendorTxt = vendorizadas ?? leer(join(dir, ...ARCHIVO_VENDORIZADAS));
  const mapaGuias = guiasTxt == null ? null : parseGuias(guiasTxt);
  const enMapa = mapaGuias && new Set([...mapaGuias.mapa, ...mapaGuias.aMano].map((x) => x.skill));
  const carpetaSkill = (n) => join(dir, '.claude', 'skills', n);
  const existeSkill = (n) => INCORPORADAS.includes(n) || CONECTORES.includes(n) || (/^[\w.-]+$/.test(n) && existsSync(join(carpetaSkill(n), 'SKILL.md')));
  // la pasada de Replica: la leen R10 (los ítems que la citan) y R13
  const reconTxt = recon ?? leer(join(dir, 'replica', 'recon.md'));
  const featuresTxt = features ?? leer(join(dir, 'replica', 'features.csv'));
  const replicaFecha = /^(?:Fecha|Date):\s*(\d{4}-\d{2}-\d{2})\b/m.exec(reconTxt ?? '')?.[1] ?? null;
  const lineas = [];
  const regla = (nombre, errores, avisos, ok) => {
    const nivel = errores.length ? 'ERROR' : avisos.length ? 'aviso' : 'ok';
    const msg = nivel === 'ok' ? ok : [...errores, ...avisos].join('; ');
    lineas.push({ regla: nombre, nivel, msg });
  };

  // R1: el Mapa de alcance tiene los 7 ejes, en orden
  {
    const e = [];
    if (doc.mapa.length !== 7) e.push(`Mapa de alcance con ${doc.mapa.length} filas (hacen falta 7: ${EJES.join(', ')})`);
    else doc.mapa.forEach((f, i) => f.eje !== EJES[i] && e.push(`fila ${i + 1} del Mapa es «${f.eje}», se esperaba «${EJES[i]}»`));
    regla('R1', e, [], 'Mapa de alcance con los 7 ejes en orden');
  }
  // R2: hoja de ruta numerada 1..n, cada ítem con el patrón y un eje válido
  {
    const de = (x) => (x.origen ? ` de ${x.origen}` : '');
    const e = doc.errores.map((x) => `línea ${x.linea}${de(x)}: «${corta(x.texto, 60)}» no cumple «N. **Título** · Eje.» ni «N. ~~**Título**~~ hecho en #K · Eje.»`);
    const mal = doc.hoja.findIndex((it, i) => it.n !== i + 1);
    if (mal >= 0) e.push(`hoja de ruta: el ítem ${mal + 1} está numerado ${doc.hoja[mal].n} (línea ${doc.hoja[mal].linea}${de(doc.hoja[mal])})`);
    for (const it of doc.hoja.filter((x) => x.origen && !x.hecho)) e.push(`${ARCHIVO_HOJA} tiene el ítem ${it.n} sin hacer (línea ${it.linea}): los pendientes van en IMPROVEMENTS.md`);
    if (!doc.hoja.length) e.push('hoja de ruta vacía');
    regla('R2', e, [], `hoja de ruta: ${doc.hoja.length} ítems numerados 1..${doc.hoja.length}`);
  }
  // R3: cada «hecho en #K» está en origin/dev (BASE), salvo a lo sumo el PR en curso
  {
    const e = [];
    const a = [];
    let titulos = log;
    let corto = superficial ?? false;
    if (!titulos) {
      if (git(dir, ['rev-parse', '--verify', '-q', `origin/${BASE}`]).status !== 0) a.push(`sin origin/${BASE}: no se comprobaron los PR`);
      // el log entero: un PR que llegó a dev dentro de un «Merge master en la rama» (#177 y #178) no es primer padre
      else titulos = git(dir, ['log', `origin/${BASE}`, '--format=%s']).stdout.split('\n');
      corto = superficial ?? esSuperficial(dir);
    }
    let ok = 'sin ítems hechos';
    if (titulos) {
      const enLog = new Set();
      for (const t of titulos) for (const m of t.matchAll(/\(#(\d+)\)/g)) enLog.add(+m[1]);
      const hechos = doc.hoja.filter((i) => i.hecho);
      // el PR en curso es el único «hecho en #K» que puede faltar en origin/dev: tiene que ser mayor
      // que los demás de la hoja, no que el último del log (entre medio se fusionan PR ajenos)
      const maxHoja = Math.max(0, ...hechos.filter((i) => enLog.has(i.pr)).map((i) => i.pr));
      // un clon superficial (las sesiones cloud clonan con --depth) no ve los PR anteriores a su primer merge:
      // esos no se pueden comprobar, los posteriores sí
      const primero = Math.min(...enLog);
      const vistos = new Map();
      const enCurso = [];
      const antiguos = [];
      for (const it of hechos) {
        if (vistos.has(it.pr)) e.push(`hecho en #${it.pr} repetido (ítems ${vistos.get(it.pr)} y ${it.n})`);
        vistos.set(it.pr, it.n);
        if (enLog.has(it.pr)) continue;
        if (corto && it.pr < primero) antiguos.push(it.pr);
        else if (it.pr > maxHoja) enCurso.push(it.pr);
        else e.push(`hecho en #${it.pr} (ítem ${it.n}): ese PR no está en origin/${BASE}`);
      }
      if (enCurso.length > 1) e.push(`${enCurso.length} PR en curso (#${enCurso.join(', #')}): a lo sumo uno puede faltar en origin/${BASE}`);
      if (antiguos.length) a.push(`clon superficial: ${antiguos.length} «hecho en #K» anteriores a #${primero} no se pudieron comprobar (git fetch --unshallow origin)`);
      ok = `los ${hechos.length} «hecho en #K» están en origin/${BASE}${enCurso.length === 1 ? ` (#${enCurso[0]} es el PR en curso)` : ''}`;
    }
    regla('R3', e, a, ok);
  }
  // R4: la hoja de ruta no se vacía, ni de ítems ni de alcance
  {
    const pend = doc.hoja.filter((i) => !i.hecho);
    const p = pend.length;
    const e = p < 10 ? [`quedan ${p}: reponer hasta 15, regla 5 de la directiva`] : [];
    const a = p >= 10 && p < 15 ? [`quedan ${p} ítems sin hacer: reponer hasta 15 al cerrar (regla 5)`] : [];
    // sin un solo ítem de alcance 2 o 3, lo que queda son nichos. Es un aviso y no dispara nada por sí solo: la
    // reposición sigue siendo al bajar de 10 (si no, cada iteración volvería a buscar ideas), y es ella la que
    // trae las de alcance 2 o 3. Un ítem sin puntaje no cuenta ni a favor ni en contra: R10 ya lo da como error
    const anchos = pend.filter((i) => i.puntaje?.a >= 2).length;
    if (p && !anchos && pend.every((i) => i.puntaje)) (p < 10 ? e : a).push(`ninguno de los ${p} ítems sin hacer amplía el alcance (todos son de alcance 1, un nicho): la reposición${p < 10 ? '' : ', al bajar de 10,'} deja al menos ${ANCHOS_MIN} de alcance 2 o 3 (${DIR_SKILL.join('/')}/REPONER.md)`);
    regla('R4', e, a, `hoja de ruta: ${p} pendientes, ${anchos} de alcance 2 o 3`);
  }
  // R5: iteraciones sin repetir, con tipo desde la 20 y el tipo que toca por N mod 4
  {
    const e = [];
    const a = [];
    const its = doc.bitacora.filter((x) => x.n !== null);
    const marca = doc.bitacora.findIndex((x) => x.n === null && x.titulo.startsWith(MARCA_PROTOCOLO));
    const conProtocolo = new Set(marca < 0 ? [] : doc.bitacora.slice(marca + 1).filter((x) => x.n !== null));
    const marcaArena = doc.bitacora.findIndex((x) => x.n === null && x.titulo.startsWith(MARCA_ARENA));
    const conArena = new Set(marcaArena < 0 ? [] : doc.bitacora.slice(marcaArena + 1).filter((x) => x.n !== null));
    const marcaSkills = doc.bitacora.findIndex((x) => x.n === null && x.titulo.startsWith(MARCA_SKILLS));
    const conSkills = new Set(marcaSkills < 0 ? [] : doc.bitacora.slice(marcaSkills + 1).filter((x) => x.n !== null));
    const marcaCatalogo = doc.bitacora.findIndex((x) => x.n === null && x.titulo.startsWith(MARCA_CATALOGO));
    const conCatalogo = new Set(marcaCatalogo < 0 ? [] : doc.bitacora.slice(marcaCatalogo + 1).filter((x) => x.n !== null));
    const marcaGuias = doc.bitacora.findIndex((x) => x.n === null && x.titulo.startsWith(MARCA_GUIAS));
    const conGuias = new Set(marcaGuias < 0 ? [] : doc.bitacora.slice(marcaGuias + 1).filter((x) => x.n !== null));
    const marcaIssues = doc.bitacora.findIndex((x) => x.n === null && x.titulo.startsWith(MARCA_ISSUES));
    const conIssues = new Set(marcaIssues < 0 ? [] : doc.bitacora.slice(marcaIssues + 1).filter((x) => x.n !== null));
    const marcaSentry = doc.bitacora.findIndex((x) => x.n === null && x.titulo.startsWith(MARCA_SENTRY));
    const conSentry = new Set(marcaSentry < 0 ? [] : doc.bitacora.slice(marcaSentry + 1).filter((x) => x.n !== null && x.tipo === 'Mantenimiento' && CON_SENTRY.includes(x.subtipo)));
    const vistos = new Set();
    for (const it of its) {
      if (vistos.has(it.n)) e.push(`iteración ${it.n} repetida (línea ${it.linea}${it.origen ? ` de ${it.origen}` : ''})`);
      vistos.add(it.n);
      if (it.n < 20) continue;
      // el pedido de un issue del dueño toma el turno que le toque y lleva el tipo que es: una capacidad, expansión;
      // un arreglo, mantenimiento (regla 7 de la directiva)
      const pedido = conIssues.has(it) && RE_PEDIDO.test(it.cuerpo);
      if (!it.tipo) e.push(`iteración ${it.n} sin tipo en la cabecera (Expansión · <Eje> o Mantenimiento)`);
      else if (!pedido && it.n % 4 === 3 && it.tipo !== 'Mantenimiento') e.push(`iteración ${it.n} tiene que ser de mantenimiento (${it.n} mod 4 = 3)`);
      else if (!pedido && it.n % 4 !== 3 && it.tipo === 'Mantenimiento' && !it.cuerpo.includes('**Alta**')) e.push(`iteración ${it.n} es de mantenimiento sin un pendiente **Alta** (${it.n} mod 4 = ${it.n % 4})`);
      // la arena: lo que corrió (N, seed y rondas) o por qué no aplicaba; desde MARCA_CATALOGO va a mano y la viñeta,
      // solo si corrió
      if (conArena.has(it)) {
        const arena = it.cuerpo.split('\n').find((l) => RE_ARENA.test(l));
        // desde MARCA_CATALOGO falta si no corrió, pero una viñeta de la arena escrita de otra forma («- **Arena:**»,
        // «- arena:», vacía) no es «no corrió»: es un registro que no se lee
        const otra = !arena && it.cuerpo.split('\n').find((l) => /^\s*[-*+]\s*[*_]*arena[*_]*\s*[:—–(-]/i.test(l));
        if (otra) e.push(`iteración ${it.n}: la viñeta de la arena va como «- Arena: N 4, seed …, 2 rondas; ganador …» («${corta(otra, 40)}»)`);
        else if (!arena) {
          if (!conCatalogo.has(it)) e.push(`iteración ${it.n} sin la viñeta «- Arena:» (N, seed, rondas, carta y puntaje del ganador, o «no aplica: <por qué>»)`);
        } else if (/^- Arena:\s*no aplica\b/i.test(arena)) {
          if (!/^- Arena:\s*no aplica\s*[:,(—–-]\s*\S.{9,}/i.test(arena)) e.push(`iteración ${it.n}: «- Arena: no aplica» sin el porqué`);
        } else if (!/\bN \d+\b/.test(arena) || !/\bseed \d+\b/.test(arena) || !/\b\d+ rondas?\b/.test(arena)) e.push(`iteración ${it.n}: «- Arena:» sin N, seed o rondas («N 4, seed 123, 2 rondas; ganador …»)`);
      }
      // las skills: qué buscó y qué hizo con lo que encontró, o por qué no aplicaba; desde MARCA_CATALOGO la búsqueda
      // en el catálogo de skillsf99 (--skills) va siempre, y «no aplica» solo vale sin el catálogo
      if (conSkills.has(it)) {
        // sin las comillas invertidas de un nombre en código: cuentan igual con ellas o sin ellas
        const skills = it.cuerpo.split('\n').find((l) => RE_SKILLS.test(l))?.replace(/`/g, '');
        const catalogo = conCatalogo.has(it);
        if (!skills) e.push(`iteración ${it.n} sin la viñeta «- Skills:» (la búsqueda y qué se hizo con la skill, o «no aplica: <por qué>»)`);
        else if (/^- Skills:\s*no aplica\b/i.test(skills)) {
          if (!/^- Skills:\s*no aplica\s*[:,(—–-]\s*\S.{9,}/i.test(skills)) e.push(`iteración ${it.n}: «- Skills: no aplica» sin el porqué`);
          else if (catalogo && !new RegExp(`^- Skills:\\s*no aplica:\\s*sin el catálogo de skillsf99\\s*\\((?:${SIN_CATALOGO.join('|')})`, 'i').test(skills)) e.push(`iteración ${it.n}: «- Skills: no aplica» solo vale sin el catálogo y con lo que dijo --skills («no aplica: sin el catálogo de skillsf99 (no está en SKILLSF99…», «(la consulta de control…» o «(elegir.py salió…»); con él, la búsqueda (node tools/loop.mjs --skills <palabras>) y lo que se hizo`);
        } else if (catalogo) {
          // desde la marca, la línea nombra lo que dio el catálogo: una skill suya (consultada, instalada o descartada,
          // con el porqué) o «ninguna en el catálogo» (y, después, lo de afuera); nunca la plantilla sin llenar
          const deCatalogo = `${SKILLSF99.repo.replace('/', '\\/')}@[\\w.:-]+`;
          // un porqué de verdad: no «(...)» ni «(…)»
          const porque = '\\(\\s*[^\\s.…)][^)]{2,}';
          const hueco = skills.match(RE_PLANTILLA_SKILLS);
          if (hueco) e.push(`iteración ${it.n}: «- Skills:» con la plantilla de --skills sin llenar («${hueco[0]}»)`);
          else if (!/"[^"]+"\s*→/.test(skills) || !(new RegExp(`${deCatalogo},\\s*(?:consultada|instalada)\\s*${porque}`, 'i').test(skills) || new RegExp(`→\\s*descartadas?:\\s*${deCatalogo}(?:\\s*(?:,|\\by\\b)\\s*(?:${deCatalogo}|[\\w.:-]+))*\\s*${porque}`, 'i').test(skills) || new RegExp(`→\\s*ninguna en el catálogo de skillsf99\\s*${porque}`, 'i').test(skills))) e.push(`iteración ${it.n}: «- Skills:» sin lo que dio el catálogo de skillsf99 («"<consulta>" → ${SKILLSF99.repo}@<skill>, consultada (…)», «"<consulta>" → descartadas: ${SKILLSF99.repo}@<skill> (…)» o «"<consulta>" → ninguna en el catálogo de skillsf99 (…)»: la línea Bitácora de node tools/loop.mjs --skills)`);
        } else if (!/"[^"]+"\s*→/.test(skills) || !(/[\w.-]+\/[\w.-]+@[\w.:-]+.*\b(?:consultada|instalada)\b/.test(skills) || /→\s*descartadas?\b/.test(skills))) e.push(`iteración ${it.n}: «- Skills:» sin la consulta y lo que se hizo («"<consulta>" → dueño/repo@skill, consultada (…)», «…, instalada (…)» o «"<consulta>" → descartadas: …»)`);
      }
      // las guías: las skills del mapa (GUIAS.md) que leyó, cada una con su para qué, o por qué ninguna; sin mapa, al
      // menos que existan
      if (conGuias.has(it)) {
        const g = it.cuerpo.split('\n').find((l) => RE_GUIAS.test(l));
        if (!g) e.push(`iteración ${it.n} sin la viñeta «- Guías:» (las skills del repo que leyó, «<skill> (<para qué>)», o «ninguna: <por qué>»)`);
        else if (/^- Guías:\s*ninguna\b/i.test(g)) {
          if (!/^- Guías:\s*ninguna\s*[:,(—–-]\s*\S.{9,}/i.test(g)) e.push(`iteración ${it.n}: «- Guías: ninguna» sin el porqué`);
        } else {
          const { nombres, resto } = guiasLeidas(g);
          if (!nombres.length || resto) e.push(`iteración ${it.n}: «- Guías:» con algo que no es «<skill> (<para qué>)»${resto ? ` («${corta(resto, 40)}»)` : ''}`);
          for (const n of nombres) if (enMapa ? !enMapa.has(n) : !existeSkill(n)) e.push(`iteración ${it.n}: «- Guías:» nombra ${n}, que no está ${enMapa ? 'en el mapa (GUIAS.md)' : 'en .claude/skills/ ni viene con Claude Code'}`);
        }
      }
      // los issues: el pedido que tomó, que no hubo, el que quedó en espera o por qué no se pudieron leer
      if (conIssues.has(it)) {
        const l = it.cuerpo.split('\n').find((x) => RE_ISSUES.test(x));
        if (!l) e.push(`iteración ${it.n} sin la viñeta «- Issues:» (el pedido que tomó, «sin pedidos», el que quedó en espera o «no se pudieron leer (<motivo>)»)`);
        else if (!RE_ISSUES_FORMA.test(l)) e.push(`iteración ${it.n}: «- Issues:» no dice «pedido dueño/repo#k», «sin pedidos», «en espera dueño/repo#k (<por qué>)» ni «no se pudieron leer (<motivo>)»`);
      }
      // Sentry: en Errores y QA, lo que vio en 24 h, que no hubo acceso o el error que dio (MANTENIMIENTO.md)
      if (conSentry.has(it)) {
        const s = it.cuerpo.split('\n').find((l) => RE_SENTRY.test(l));
        if (!s) e.push(`iteración ${it.n} (${it.subtipo}) sin la viñeta «- Sentry:» («sin acceso», «error (<qué dijo>)» o «n issues en 24 h; …»)`);
        else if (!/^- Sentry:\s*(?:sin acceso\b|error\s*[:,(—–-]\s*\S.{4,}|\d+ issues?\b)/i.test(s)) e.push(`iteración ${it.n}: «- Sentry:» no dice «sin acceso», «error (<qué dijo>)» ni «n issues en 24 h; …»`);
      }
      // el protocolo de QA: cada entrada dice qué se revisó de su propio cambio
      if (!conProtocolo.has(it)) continue;
      if (!it.cuerpo.split('\n').some((l) => RE_QA.test(l))) e.push(`iteración ${it.n} sin la viñeta «- QA:» (Protocolo de QA)`);
      if (it.tipo !== 'Mantenimiento') continue;
      if (!it.subtipo) e.push(`iteración ${it.n}: la cabecera de un mantenimiento lleva su subtipo (· Mantenimiento · <${SUBTIPOS.join('|')}>)`);
      const hallazgos = /^- \*\*Hallazgos:\*\*/m.test(it.cuerpo);
      if (it.subtipo === 'QA' && !hallazgos) e.push(`iteración ${it.n} (QA) sin la viñeta «- **Hallazgos:**»`);
      else if (!hallazgos && !/^- \*\*Reproducción:\*\*/m.test(it.cuerpo)) e.push(`iteración ${it.n} sin «- **Reproducción:**» (o «- **Hallazgos:**» si auditó)`);
    }
    const max = Math.max(0, ...vistos);
    for (let k = 1; k <= max; k++) if (!vistos.has(k)) a.push(`falta la iteración ${k}`);
    if (!its.length) e.push('no hay ninguna «Iteración N» en la bitácora');
    regla('R5', e, a, `${its.length} iteraciones, 1..${max}, con tipo desde la 20${marca < 0 ? '' : `; ${conProtocolo.size} con el protocolo de QA`}${marcaArena < 0 ? '' : `; ${[...conArena].filter((x) => x.cuerpo.split('\n').some((l) => RE_ARENA.test(l))).length} con «- Arena:»`}${marcaSkills < 0 ? '' : `; ${conSkills.size} con «- Skills:»`}${marcaCatalogo < 0 ? '' : ` (${conCatalogo.size} con el catálogo de skillsf99)`}${marcaGuias < 0 ? '' : `; ${conGuias.size} con «- Guías:»`}${marcaSentry < 0 ? '' : `; ${conSentry.size} de Errores o QA con «- Sentry:»`}${marcaIssues < 0 ? '' : `; ${conIssues.size} con «- Issues:»`}`);
  }
  // R6: la última entrada tiene Validado y un Siguiente que coincide con --siguiente
  {
    const e = [];
    const a = [];
    let ok = 'la última entrada tiene Validado y Siguiente';
    let cifras = '';
    const ultima = doc.bitacora[doc.bitacora.length - 1];
    if (!ultima) e.push('bitácora vacía');
    else {
      const validado = vineta(ultima.cuerpo, RE_VALIDADO);
      if (!validado) e.push(`la última entrada («${corta(ultima.titulo, 40)}») no tiene la viñeta «- Validado:»`);
      else if (suites) {
        // las cifras de la Validado contra las suites del árbol (sin --sin-suites ni --archivo): un aviso, no frena
        const d = cifrasValidado(validado);
        a.push(...avisosCifras(d, suites));
        if (!a.length && d.pruebas != null) cifras = `; cifras de la «Validado:» como las suites (${d.pruebas} pruebas${d.e2e != null ? `, ${d.e2e} e2e` : ''})`;
      }
      const sig = vineta(ultima.cuerpo, RE_SIGUIENTE);
      const d = sig && declarado(sig);
      if (!sig) e.push(`la última entrada («${corta(ultima.titulo, 40)}») no tiene la viñeta «- **Siguiente:**»`);
      else if (!d) e.push(`el Siguiente de la última entrada no dice «iteración N, <expansión|mantenimiento>: <ítem|pendiente> k»: «${corta(sig, 60)}»`);
      else {
        let s = null;
        try {
          s = siguiente(texto, { archivo, hoja });
        } catch (err) {
          e.push(`no se puede calcular la siguiente iteración: ${err.message}`);
        }
        if (s) {
          const que = (t, item) => (item === 'auditoría' ? 'auditoría' : `${t === 'Expansión' ? 'ítem' : 'pendiente'} ${item}`);
          if (d.n !== s.n) e.push(`el Siguiente declara la iteración ${d.n} y toca la ${s.n}`);
          if (d.tipo !== s.tipo || d.item !== s.item) e.push(`el Siguiente declara ${d.tipo.toLowerCase()} con ${que(d.tipo, d.item)} y --siguiente da ${s.tipo.toLowerCase()} con ${que(s.tipo, s.item)} («${s.siguiente}»)`);
          else if (s.tipo === 'Mantenimiento' && s.subtipo && d.subtipo !== s.subtipo) e.push(`el Siguiente declara el subtipo ${d.subtipo ?? '(ninguno)'} y --siguiente da ${s.subtipo} («${s.siguiente}»)`);
          ok = `la última entrada tiene Validado y Siguiente (iteración ${s.n}, ${s.tipo.toLowerCase()}${s.subtipo ? ` · ${s.subtipo}` : ''}: ${que(s.tipo, s.item)})`;
        }
      }
    }
    regla('R6', e, a, ok + cifras);
  }
  // R7: pendientes de mantenimiento numerados y nunca vacíos
  {
    const e = [];
    const a = [];
    const m = doc.mantenimiento;
    const mal = m.findIndex((p, i) => p.n !== i + 1);
    if (mal >= 0) e.push(`mantenimiento: el pendiente ${mal + 1} está numerado ${m[mal].n} (línea ${m[mal].linea})`);
    if (!m.length) e.push('Mantenimiento sin pendientes: auditar y cargar pendientes');
    else if (m.length < 3) a.push(`mantenimiento con ${m.length} pendiente(s): auditar y cargar hasta tener al menos 3`);
    // subsecciones Alta, Media y Baja, en ese orden; cada pendiente en una, con su [Subtipo]
    for (const x of doc.subsecciones) if (!PRIORIDADES.includes(x.nombre)) e.push(`Mantenimiento: «### ${x.nombre}» (línea ${x.linea}) no es ${PRIORIDADES.join(', ')}`);
    const orden = doc.subsecciones.map((x) => PRIORIDADES.indexOf(x.nombre)).filter((k) => k >= 0);
    if (orden.some((k, i) => i && k <= orden[i - 1])) e.push(`Mantenimiento: las subsecciones van una vez cada una y en orden ${PRIORIDADES.join(', ')}`);
    for (const p of m) {
      if (!p.prioridad) e.push(`pendiente ${p.n} (línea ${p.linea}) fuera de ### Alta, ### Media o ### Baja`);
      if (!p.subtipo) e.push(`pendiente ${p.n} (línea ${p.linea}) sin subtipo: «${p.n}. [${SUBTIPOS.join('|')}] …»`);
      else if (!SUBTIPOS.includes(p.subtipo)) e.push(`pendiente ${p.n}: el subtipo «${p.subtipo}» no es ${SUBTIPOS.join(', ')}`);
    }
    const por = PRIORIDADES.map((pr) => `${m.filter((p) => p.prioridad === pr).length} ${pr}`).join(', ');
    regla('R7', e, a, `mantenimiento: ${m.length} pendientes numerados 1..${m.length} (${por}), cada uno con su subtipo`);
  }
  // R8: la skill nombra flags, rutas y comandos que existen y están permitidos; el prompt no se pudre; la guardia
  // está registrada
  {
    const e = [];
    const a = [];
    const carpeta = join(dir, ...DIR_SKILL);
    const skillTxt = skill ?? leer(join(carpeta, 'SKILL.md'));
    const promptTxt = prompt ?? leer(join(carpeta, 'PROMPT.md'));
    // los protocolos que la skill manda leer solo cuando tocan (mantenimiento, reponer, arena…) son parte de ella:
    // se revisan con las mismas reglas
    const partes = protocolos ?? (skill == null && existsSync(carpeta) ? Object.fromEntries(readdirSync(carpeta).filter((f) => f.endsWith('.md') && !['SKILL.md', 'PROMPT.md'].includes(f)).sort().map((f) => [f, leer(join(carpeta, f)) ?? ''])) : {});
    const settingsTxt = settings ?? leer(join(dir, '.claude', 'settings.json'));
    if (skillTxt == null || promptTxt == null) a.push('sin skill: faltan .claude/skills/iteracion/SKILL.md o PROMPT.md');
    else {
      const fm = /^---\r?\n([^]*?)\r?\n---/.exec(skillTxt);
      if (!fm || !/^name:\s*\S/m.test(fm[1]) || !/^description:\s*\S/m.test(fm[1])) e.push('SKILL.md sin frontmatter con name: y description:');
      const flags = new Set();
      const rutas = new Set();
      const comandos = new Set();
      const arena = [];
      const cliSkills = [];
      const largos = [];
      // el tamaño: SKILL.md la lee cada sesión de una vez, y cada protocolo, cuando toca
      for (const [nombre, txt] of [['SKILL.md', skillTxt], ...Object.entries(partes)]) {
        const peso = Buffer.byteLength(txt);
        if (peso > SKILL_MAX) e.push(`${nombre} de la skill tiene ${peso} bytes (máximo ${SKILL_MAX}): no cabe en una lectura de la herramienta de shell; lo que no hace falta en cada iteración va a un protocolo aparte en ${DIR_SKILL.join('/')}/, que SKILL.md manda leer cuando toca`);
      }
      // un protocolo que SKILL.md no nombra con su ruta no lo lee nadie
      for (const nombre of Object.keys(partes)) if (!skillTxt.includes(`${DIR_SKILL.join('/')}/${nombre}`)) e.push(`${DIR_SKILL.join('/')}/${nombre} existe y SKILL.md no lo nombra con su ruta: ninguna sesión lo va a leer`);
      const todo = [skillTxt, ...Object.values(partes)].join('\n');
      let enBloque = false;
      for (const linea of todo.split('\n')) {
        // flags que siguen a loop.mjs en la misma línea (hasta el fin del comando)
        let resto = linea;
        for (let i = resto.indexOf('loop.mjs'); i >= 0; i = resto.indexOf('loop.mjs')) {
          resto = resto.slice(i + 'loop.mjs'.length);
          for (const f of resto.split(/`|\||;|&&/)[0].matchAll(/--[a-z][a-z-]*/g)) if (!FLAGS.includes(f[0])) flags.add(f[0]);
        }
        // rutas del repo que nombra
        for (const m of linea.matchAll(/(?:^|[\s`("'])((?:tools|e2e|\.claude)\/[\w./-]*)/g)) {
          const ruta = m[1].replace(/[.,;:]+$/, '');
          if (!existsSync(join(dir, ruta))) rutas.add(ruta);
        }
        // comandos al inicio de cada línea (y tras &&, ||, ; o |) de los bloques de código
        if (/^\s*```/.test(linea)) {
          enBloque = !enBloque;
          continue;
        }
        if (!enBloque) continue;
        if (/\bbracket\.py\b/.test(linea)) arena.push(linea.trim());
        if (/\bnpx\b[^|;&]*\bskills\b/.test(linea)) cliSkills.push(linea.trim());
        for (const seg of linea.split(/&&|\|\||;|\|/)) {
          const toks = seg.trim().split(/\s+/).filter(Boolean);
          while (toks.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(toks[0])) toks.shift();
          if (!toks.length || toks[0].startsWith('#')) continue;
          const largo = LARGOS.find(([re]) => re.test(toks.join(' ')));
          if (largo) largos.push([largo[1], linea.trim()]);
          const [c, sub] = toks;
          if (c === 'git' || c === 'npm' || c === 'npx') comandos.add(sub ? `${c} ${sub}` : c);
          else if (c === 'node' || c === 'xvfb-run') comandos.add(c);
        }
      }
      for (const f of flags) e.push(`SKILL.md nombra ${f}, que loop.mjs no tiene`);
      // lo largo, lanzado y esperado en primer plano: suelto, la herramienta de shell lo manda al fondo y la
      // sesión cierra el turno esperándolo (en una Routine, la corrida termina ahí)
      for (const que of new Set(largos.map(([q]) => q))) {
        const l = largos.find(([q]) => q === que)[1];
        e.push(`SKILL.md corre ${que} suelto («${corta(l, 50)}»), y tarda más que una llamada de la herramienta de shell: va con node tools/esperar.mjs --lanzar <nombre> -- … y se espera con node tools/esperar.mjs <nombre>`);
      }
      for (const r of rutas) e.push(`SKILL.md nombra ${r}, que no existe`);
      // la arena: ruta escrita entera (las variables de la skill solo se expanden al invocarla) y de 1 a
      // ARENA_MAX competidores, nunca los 100 por defecto ni --quick
      for (const l of arena) {
        const cmd = /\bbracket\.py\s+([a-z]+)/.exec(l)?.[1];
        const n = /--agents[ =](\d+)/.exec(l)?.[1];
        if (/\$\{?(?:CLAUDE_SKILL_DIR|ARGUMENTS)\b/.test(l)) e.push(`SKILL.md corre la arena con una variable de la skill («${corta(l, 50)}»): fuera de /arena no se expande; va python3 .claude/skills/arena/bracket.py`);
        if (/--quick\b/.test(l)) e.push(`SKILL.md corre la arena con --quick (16 competidores, 91 llamadas): en el loop, --agents de 1 a ${ARENA_MAX}`);
        else if ((cmd === 'plan' || cmd === 'init') && !n) e.push(`SKILL.md corre «bracket.py ${cmd}» sin --agents: por defecto son 100 competidores (595 llamadas)`);
        if (n && (+n < 1 || +n > ARENA_MAX)) e.push(`SKILL.md corre la arena con --agents ${n}: en el loop, de 1 a ${ARENA_MAX}`);
      }
      // find-skills: la CLI con su versión fija y sin telemetría; solo find, use y add (este, en el proyecto y
      // copiado: sin --copy crea .agents/), nunca global, update ni sync, que traen contenido sin leer
      for (const l of cliSkills) {
        const [, pkg, sub] = /\bnpx\s+(?:-{1,2}[\w-]+\s+)*(skills(?:@\S+)?)(?:\s+([\w-]+))?/.exec(l) ?? [];
        if (pkg !== SKILLS_CLI) e.push(`SKILL.md corre la CLI de skills como «${pkg ?? corta(l, 40)}»: va npx ${SKILLS_CLI}, con la versión fija`);
        if (!/\bDISABLE_TELEMETRY=1\b/.test(l)) e.push(`SKILL.md corre la CLI de skills sin DISABLE_TELEMETRY=1 («${corta(l, 50)}»): sin telemetría (CLAUDE.md)`);
        if (!['find', 'use', 'add'].includes(sub)) e.push(`SKILL.md corre «skills ${sub ?? ''}»: el loop solo usa find, use y add`);
        if (/(?:^|\s)(?:-g|--global)\b/.test(l)) e.push(`SKILL.md instala skills globales («${corta(l, 50)}»): van al proyecto`);
        if (sub === 'add' && (!/--copy\b/.test(l) || !/(?:-a|--agent) claude-code\b/.test(l))) e.push(`SKILL.md corre «skills add» sin --copy -a claude-code: la skill va copiada a .claude/skills/, no enlazada desde .agents/`);
      }
      // cada subtipo que puede elegir --siguiente tiene su protocolo en la skill
      for (const st of SUBTIPOS) if (!new RegExp(`^#{2,4} ${st}\\b`, 'm').test(todo)) e.push(`SKILL.md sin el protocolo del subtipo ${st} («## ${st}» en ${DIR_SKILL.join('/')}/MANTENIMIENTO.md, o «#### ${st}» en la skill)`);
      let allow = [];
      let ajustes = null;
      try {
        ajustes = JSON.parse(settingsTxt ?? '{}');
        allow = ajustes.permissions?.allow ?? [];
      } catch (err) {
        e.push(`.claude/settings.json no es JSON válido: ${err.message}`);
      }
      // la guardia: PreToolUse de Bash y de las escrituras del MCP de GitHub. Sin ella, «nunca force-push, nunca
      // a dev ni a master a mano, nunca saltarse los hooks de git» vuelve a ser solo prosa de esta skill
      if (ajustes) {
        const cubre = (matcher, herramienta) => !matcher || matcher === '*' || new RegExp(`^(?:${matcher})$`).test(herramienta);
        const registros = (ajustes.hooks?.PreToolUse ?? []).filter((h) => (h.hooks ?? []).some((x) => x.type === 'command' && String(x.command ?? '').includes(GUARDIA)));
        const faltan = ['Bash', ...MCP_ESCRITURA].filter((t) => !registros.some((h) => cubre(h.matcher, t)));
        if (!registros.length) e.push(`.claude/settings.json no registra la guardia (${GUARDIA}) en hooks.PreToolUse`);
        else if (faltan.length) e.push(`.claude/settings.json registra la guardia sin cubrir ${faltan.join(', ')} (matcher de hooks.PreToolUse)`);
        if (registros.length && !existsSync(join(dir, GUARDIA))) e.push(`.claude/settings.json registra la guardia y ${GUARDIA} no existe`);
      }
      for (const cmd of comandos) {
        if (allow.includes(`Bash(${cmd}:*)`) || allow.includes(`Bash(${cmd})`)) continue;
        // los permisos los decide Benjamin (sumó el de la CLI de find-skills el 2026-10-27): sin él, la búsqueda
        // depende del modo de permisos de la sesión y la bitácora lo dice, así que avisa y no frena el loop
        if (cmd === `npx ${SKILLS_CLI}`) a.push(`SKILL.md usa «${cmd}» y .claude/settings.json no lo permite (Bash(${cmd}:*)): los permisos los decide Benjamin (Para Benjamin)`);
        else e.push(`SKILL.md usa «${cmd}» y .claude/settings.json no lo permite (Bash(${cmd}:*))`);
      }
      const bytes = Buffer.byteLength(promptTxt);
      if (bytes > PROMPT_MAX) e.push(`PROMPT.md tiene ${bytes} bytes (máximo ${PROMPT_MAX})`);
      for (const m of promptTxt.matchAll(/(?:^|[\s`("'])((?:tools|e2e|\.claude)\/[\w./-]*)/g)) {
        const ruta = m[1].replace(/[.,;:]+$/, '');
        if (!existsSync(join(dir, ruta))) e.push(`PROMPT.md nombra ${ruta}, que no existe`);
      }
      const podridos = [
        [/(?<![.\w])claude\//, 'una rama claude/'],
        [/chromium-\d/, 'una ruta de Chromium'],
        [/Iteración \d/, 'un número de iteración'],
        [/loop\/\d/, 'una rama loop/N'],
        [/\d+ pruebas/, 'una cifra de pruebas'],
        [/\d+ e2e/, 'una cifra de e2e'],
        [/mod \d/, 'una regla mod N'],
      ];
      for (const [re, que] of podridos) if (re.test(promptTxt)) e.push(`PROMPT.md contiene ${que} (${re.source}): eso se pudre, va en la skill`);
      // el comando de OpenCode (tools/opencode.mjs) es la otra vía de disparo: le pasa este mismo prompt,
      // no una copia que se aleje, y nombra rutas que existen
      const comandoTxt = opencode ?? leer(join(dir, '.opencode', 'commands', 'iteracion.md'));
      if (comandoTxt != null) {
        if (!/!`[^`\n]*\.claude\/skills\/iteracion\/PROMPT\.md[^`\n]*`/.test(comandoTxt)) e.push('.opencode/commands/iteracion.md no le pasa el prompt de la Routine con !`cat .claude/skills/iteracion/PROMPT.md`');
        for (const m of comandoTxt.matchAll(/(?:^|[\s`("'])((?:tools|e2e|\.claude)\/[\w./-]*)/g)) {
          const ruta = m[1].replace(/[.,;:]+$/, '');
          if (!existsSync(join(dir, ruta))) e.push(`.opencode/commands/iteracion.md nombra ${ruta}, que no existe`);
        }
      }
    }
    const kb = (t) => (Buffer.byteLength(t ?? '') / 1024).toFixed(1).replace('.', ',');
    const cuantos = Object.keys(partes).length;
    regla('R8', e, a, `la skill (${kb(skillTxt)} KB${cuantos ? ` y ${cuantos} protocolo${cuantos === 1 ? '' : 's'} aparte` : ''}) entra en una lectura, nombra flags, rutas y comandos que existen y están permitidos, tiene el protocolo de cada subtipo, corre la arena con su ruta y de 1 a ${ARENA_MAX} competidores y la CLI de skills fija y sin telemetría; el prompt no lleva hechos que se pudren y el comando de OpenCode lo pasa tal cual; settings.json registra la guardia`);
  }
  // R9: sin flujos de GitHub Actions (CLAUDE.md: no hay CI)
  {
    const carpeta = join(dir, '.github', 'workflows');
    const flujos = existsSync(carpeta) ? readdirSync(carpeta).filter((f) => /\.ya?ml$/.test(f)) : [];
    regla('R9', [], flujos.length ? [`hay flujos en .github/workflows (${flujos.join(', ')}): CLAUDE.md: no hay CI en Actions`] : [], 'sin flujos de GitHub Actions');
  }
  // R10: la hoja de ruta lleva puntaje, los ítems nuevos citan la investigación, y la investigación tiene
  // fecha, fuente y lo que implica, y no está vencida
  {
    const e = [];
    const a = [];
    const inv = investigacion ?? leer(join(dir, 'docs', 'investigacion.md'));
    const fechas = new Set();
    let ok = 'investigación';
    if (inv == null) e.push('falta docs/investigacion.md (la comparación con fecha y fuente de la que sale la hoja de ruta)');
    else {
      const ent = parseInvestigacion(inv);
      if (!ent.length) e.push('docs/investigacion.md sin entradas «### AAAA-MM-DD · Nombre» bajo «## Fuentes»');
      for (const x of ent) {
        fechas.add(x.fecha);
        if (!x.url) e.push(`docs/investigacion.md: «${x.nombre}» (línea ${x.linea}) sin su URL https://`);
        if (!x.implica) e.push(`docs/investigacion.md: «${x.nombre}» (línea ${x.linea}) sin «**Implica:**»`);
      }
      const ultima = [...fechas].sort().pop();
      if (ultima) {
        const dias = Math.floor((hoy - Date.parse(`${ultima}T00:00:00Z`)) / 864e5);
        if (dias > INVESTIGACION_DIAS) a.push(`la investigación de mercado tiene ${dias} días (más de ${INVESTIGACION_DIAS}): la próxima reposición de la hoja de ruta empieza por investigar`);
        ok = `investigación del ${ultima} (${ent.length} fuentes)`;
      }
    }
    for (const it of doc.hoja.filter((i) => !i.hecho && !i.puntaje)) e.push(`ítem ${it.n} sin puntaje «· a×i/e.» tras el eje (alcance × impacto / esfuerzo, de 1 a 3)`);
    for (const it of doc.hoja.filter((i) => i.n > HOJA_SIN_FUENTE)) {
      const f = /\[inv\. (\d{4}-\d{2}-\d{2})\]/.exec(it.texto);
      const rep = /\[replica (?:must )?(\d{4}-\d{2}-\d{2})\]/.exec(it.texto);
      const parte = /\[parte del ítem (\d+)\]/.exec(it.texto);
      if (parte) {
        if (!doc.hoja.some((x) => x.n === +parte[1] && x.n !== it.n)) e.push(`ítem ${it.n} dice [parte del ítem ${parte[1]}] y ese ítem no existe`);
      } else if (rep && !f) {
        // replica/recon.md se rehace en cada pasada: una cita vale si no es posterior a la pasada vigente
        if (!replicaFecha) e.push(`ítem ${it.n} cita [replica ${rep[1]}] y no hay pasada de Replica (replica/recon.md con «Fecha: AAAA-MM-DD»)`);
        else if (rep[1] > replicaFecha) e.push(`ítem ${it.n} cita [replica ${rep[1]}] y la pasada de Replica es del ${replicaFecha}`);
      } else if (!f) e.push(`ítem ${it.n} sin «[inv. AAAA-MM-DD]» (o «[replica AAAA-MM-DD]» o «[parte del ítem K]»): los ítems después del ${HOJA_SIN_FUENTE} salen de docs/investigacion.md o de la paridad con la app de referencia (replica/)`);
      else if (inv != null && !fechas.has(f[1])) e.push(`ítem ${it.n} cita [inv. ${f[1]}] y docs/investigacion.md no tiene fuentes de esa fecha`);
    }
    regla('R10', e, a, `hoja de ruta con puntaje; ${ok}`);
  }
  // R11: cada tipo de hallazgo que la auditoría ya conoce (tools/audit-base.json) tiene su pendiente
  {
    const e = [];
    const a = [];
    const txt = auditBase ?? leer(join(dir, 'tools', 'audit-base.json'));
    let ok = 'sin base de la auditoría';
    if (txt == null) a.push('sin tools/audit-base.json: node tools/audit.mjs --base');
    else {
      let base = null;
      try {
        base = JSON.parse(txt);
      } catch (err) {
        e.push(`tools/audit-base.json no es JSON válido: ${err.message}`);
      }
      if (base && !Array.isArray(base.hallazgos)) e.push('tools/audit-base.json sin la lista «hallazgos»');
      else if (base) {
        const tipos = [...new Set(base.hallazgos.map((k) => String(k).split('|')[0]))];
        const mant = doc.mantenimiento.map((p) => p.texto).join('\n');
        for (const t of tipos) {
          if (!TIPOS[t]) e.push(`tools/audit-base.json tiene el tipo «${t}», que tools/audit.mjs no conoce`);
          else if (!mant.includes(`audit:${t}`)) e.push(`hallazgos conocidos de tipo «${t}» sin un pendiente de Mantenimiento que cite \`audit:${t}\``);
        }
        ok = `${base.hallazgos.length} hallazgos conocidos (${tipos.join(', ') || 'ninguno'}), cada tipo con su pendiente`;
      }
    }
    regla('R11', e, a, ok);
  }
  // R12: lo que solo puede hacer Benjamin está en un solo lugar, corto y fechado
  {
    const e = [];
    const a = [];
    const b = doc.benjamin;
    if (!doc.secciones.some((x) => x.startsWith('Para Benjamin'))) e.push('falta la sección «## Para Benjamin» (lo que solo él puede hacer, en un solo lugar)');
    const mal = b.findIndex((x, i) => x.n !== i + 1);
    if (mal >= 0) e.push(`Para Benjamin: el pedido ${mal + 1} está numerado ${b[mal].n} (línea ${b[mal].linea})`);
    for (const x of b) if (!/\(desde \d{4}-\d{2}-\d{2}\)/.test(x.texto)) e.push(`Para Benjamin ${x.n} (línea ${x.linea}) sin «(desde AAAA-MM-DD)»`);
    if (b.length > PARA_BENJAMIN_MAX) a.push(`Para Benjamin tiene ${b.length} pedidos (más de ${PARA_BENJAMIN_MAX}): juntar o quitar los resueltos`);
    regla('R12', e, a, `Para Benjamin: ${b.length} pedido(s), fechados`);
  }
  // R13: la paridad con la app de referencia (Replica): la pasada existe, es de esa app, no venció y su
  // matriz se puede medir. Sin pasada es un aviso: la hace la próxima reposición de la hoja de ruta.
  {
    const e = [];
    const a = [];
    const ref = appReferencia(texto);
    let ok = 'Replica';
    if (!ref) a.push('IMPROVEMENTS.md sin «- **App de referencia:** …» (sección Replica de la directiva): la pasada no sabe qué app mapear');
    if (reconTxt == null && featuresTxt == null) a.push('sin pasada de Replica (replica/recon.md y replica/features.csv): la próxima reposición de la hoja de ruta empieza por ella');
    else {
      if (reconTxt == null) e.push('falta replica/recon.md (el mapa de la app de referencia)');
      else {
        const titulo = (/^# (.+)$/m.exec(reconTxt)?.[1] ?? '').trim();
        if (!replicaFecha) e.push('replica/recon.md sin «Fecha: AAAA-MM-DD» (o «Date:»)');
        else {
          const dias = Math.floor((hoy - Date.parse(`${replicaFecha}T00:00:00Z`)) / 864e5);
          if (dias > REPLICA_DIAS) a.push(`la pasada de Replica tiene ${dias} días (más de ${REPLICA_DIAS}): la próxima reposición de la hoja de ruta la rehace`);
        }
        if (ref && !titulo.toLowerCase().includes(ref.toLowerCase())) a.push(`replica/recon.md es de «${corta(titulo, 50)}» y la app de referencia es ${ref}: la próxima reposición rehace la pasada`);
      }
      if (featuresTxt == null) e.push('falta replica/features.csv (la matriz que mide parity.py)');
      else {
        const m = matrizReplica(featuresTxt);
        e.push(...m.errores);
        ok = `Replica: ${ref ?? 'sin app de referencia'}, pasada del ${replicaFecha} (${m.filas} filas; must hechos: ${m.mustHechos} de ${m.must})`;
      }
    }
    regla('R13', e, a, ok);
  }
  // R14: la bitácora de IMPROVEMENTS.md se mantiene corta (cada sesión lee el archivo) y la de
  // docs/BITACORA.md es anterior a ella
  {
    const e = [];
    const a = [];
    const viejas = doc.bitacora.slice(0, doc.bitacora.length - doc.propias).filter((x) => x.n !== null);
    const propias = doc.bitacora.slice(doc.bitacora.length - doc.propias).filter((x) => x.n !== null);
    const ultimaVieja = Math.max(0, ...viejas.map((x) => x.n));
    const primeraPropia = Math.min(Infinity, ...propias.map((x) => x.n));
    if (ultimaVieja && ultimaVieja >= primeraPropia) e.push(`${ARCHIVO_BITACORA} llega a la iteración ${ultimaVieja} y la bitácora de IMPROVEMENTS.md empieza en la ${primeraPropia}: una entrada nueva va al final de IMPROVEMENTS.md`);
    if (doc.propias > ROTAR_MAX) a.push(`la bitácora de IMPROVEMENTS.md tiene ${doc.propias} entradas (más de ${ROTAR_MAX}): node tools/loop.mjs --rotar deja las últimas ${ROTAR_DEJA} y lleva las demás a ${ARCHIVO_BITACORA}`);
    const hechosAqui = doc.hoja.filter((x) => !x.origen && x.hecho).length;
    const hechosAlla = doc.hoja.filter((x) => x.origen).length;
    if (hechosAqui > HOJA_MAX) a.push(`la hoja de ruta de IMPROVEMENTS.md tiene ${hechosAqui} ítems hechos (más de ${HOJA_MAX}): node tools/loop.mjs --rotar los lleva a ${ARCHIVO_HOJA}`);
    regla('R14', e, a, `bitácora: ${doc.propias} entradas en IMPROVEMENTS.md${doc.bitacora.length > doc.propias ? ` y ${doc.bitacora.length - doc.propias} en ${ARCHIVO_BITACORA}` : ''}; hoja: ${hechosAqui} hechos en IMPROVEMENTS.md${hechosAlla ? ` y ${hechosAlla} en ${ARCHIVO_HOJA}` : ''}`);
  }
  // R15: el mapa de la skill (GUIAS.md) nombra skills que existen y le da a cada vendorizada un paso o un motivo para
  // ir a mano; el registro (VENDORIZADAS.md) dice la verdad del SKILL.md de cada copia (sus archivos de apoyo no
  // entran en el sha256). Sin eso, una skill copiada que nadie cita es contexto muerto, una citada que no está manda a
  // la sesión a buscarla, y un SKILL.md editado o vuelto a copiar sin anotarlo trae instrucciones que nadie leyó (una
  // CLI @latest que cambia sola y manda telemetría, como la de modern-web-guidance en la cuenta)
  {
    const e = [];
    const vend = vendorTxt == null ? [] : parseVendorizadas(vendorTxt);
    const rel = (p) => p.join('/');
    let ok = 'sin skills vendorizadas ni mapa de guías';
    if (mapaGuias == null) {
      if (vend.length) e.push(`${rel(ARCHIVO_VENDORIZADAS)} registra ${vend.length} skill${vend.length === 1 ? '' : 's'} y no hay mapa (${rel(ARCHIVO_GUIAS)}): ningún paso del loop las cita`);
    } else {
      const { mapa, aMano, sinColumna } = mapaGuias;
      if (sinColumna) e.push('GUIAS.md: la tabla de «## El mapa» no tiene la columna «Skill»');
      for (const { skill: n, linea } of [...mapa, ...aMano]) if (!existeSkill(n)) e.push(`GUIAS.md nombra la skill ${n} (línea ${linea}), que no está en .claude/skills/ ni viene con Claude Code (${INCORPORADAS.join(', ')}) ni es un conector (${CONECTORES.join(', ')})`);
      for (const { skill: n, motivo, linea } of aMano) if (motivo.trim().length < 10) e.push(`GUIAS.md: ${n} «de uso a mano» sin su motivo (línea ${linea})`);
      for (const { skill: n } of vend) if (!enMapa.has(n)) e.push(`${n} está vendorizada y GUIAS.md no la cita en ningún paso ni la pone «de uso a mano» con su motivo`);
      ok = `el mapa cita ${new Set(mapa.map((x) => x.skill)).size} skills en ${mapa.length} pasos y ${aMano.length} de uso a mano, todas existentes; ${vend.length} vendorizadas, cada una con su paso o su motivo, su licencia, sin dispararse sola y con el sha256 registrado`;
    }
    // quien corre una CLI de npm: npx, pnpx, bunx, pnpm dlx, npm exec o yarn dlx, tras variables de entorno o en una cita
    const CLI = String.raw`(?:p?npx|bunx|pnpm\s+dlx|npm\s+exec|yarn\s+dlx)\s`;
    const RE_COMANDO = new RegExp(String.raw`^\s*(?:>\s*)?(?:[A-Za-z_]\w*=\S*\s+)*${CLI}`);
    const RE_LATEST = new RegExp(String.raw`(?:^\s*(?:>\s*)?|\`)(?:[A-Za-z_]\w*=\S*\s+)*${CLI}[^\`]*@latest\b`);
    for (const { skill: n, sha256, linea } of vend) {
      const archivo = join(carpetaSkill(n), 'SKILL.md');
      if (!/^[\w.-]+$/.test(n) || !existsSync(archivo)) {
        e.push(`${rel(ARCHIVO_VENDORIZADAS)} registra ${n} (línea ${linea}) y no está .claude/skills/${n}/SKILL.md`);
        continue;
      }
      // con finales de línea LF: un clon de Windows con core.autocrlf los cambia y la copia sigue siendo la misma
      const txt = readFileSync(archivo, 'utf8').replace(/\r\n/g, '\n');
      const hash = createHash('sha256').update(txt).digest('hex');
      if (hash !== sha256) e.push(`.claude/skills/${n}/SKILL.md no es la copia registrada (sha256 ${hash.slice(0, 12)}…; ${rel(ARCHIVO_VENDORIZADAS)} dice ${sha256 ? `${sha256.slice(0, 12)}…` : 'nada'}): se editó o se volvió a copiar sin anotarlo`);
      if (!['LICENSE.txt', 'LICENSE'].some((f) => existsSync(join(carpetaSkill(n), f)))) e.push(`.claude/skills/${n}/ sin su licencia (LICENSE.txt)`);
      const fm = /^---\r?\n([^]*?)\r?\n---/.exec(txt)?.[1] ?? '';
      if (!/^disable-model-invocation:\s*true\s*$/m.test(fm)) e.push(`.claude/skills/${n}/SKILL.md sin «disable-model-invocation: true»: una skill de afuera no se dispara sola, se lee en el paso que la cita`);
      const nombre = /^name:\s*(\S+)\s*$/m.exec(fm)?.[1];
      if (nombre && nombre !== n) e.push(`.claude/skills/${n}/SKILL.md se llama «${nombre}»: el name: es el de su carpeta`);
      // una CLI que la skill corre: con versión fija (no @latest, que cambia sola) y sin telemetría; en la prosa se
      // puede nombrar lo que no se hace
      for (const l of txt.split('\n')) {
        if (RE_LATEST.test(l)) e.push(`.claude/skills/${n}/SKILL.md corre una CLI sin versión fija («${corta(l.trim(), 60)}»): va @<versión>`);
        else if (RE_COMANDO.test(l) && !/\bDISABLE_TELEMETRY=1\b/.test(l)) e.push(`.claude/skills/${n}/SKILL.md corre una CLI sin DISABLE_TELEMETRY=1 («${corta(l.trim(), 60)}»): sin telemetría (CLAUDE.md)`);
      }
    }
    regla('R15', e, [], ok);
  }

  const cuenta = (nivel) => lineas.filter((l) => l.nivel === nivel).length;
  const ok = cuenta('ok');
  const avisos = cuenta('aviso');
  const errores = cuenta('ERROR');
  const salida = [
    ...lineas.map((l) => `${l.nivel === 'ok' ? 'ok ' : l.nivel} ${l.regla} ${l.msg}`),
    `--check: ${ok} ok, ${avisos} aviso${avisos === 1 ? '' : 's'}, ${errores} error${errores === 1 ? '' : 'es'}`,
  ].join('\n');
  return { lineas, ok, avisos, errores, salida };
}

/* ------------------------------------------------------------------ issues */

/** Quién puede pedirle algo al loop con un issue. El repo es público (cualquiera abre uno) y el loop empuja y fusiona
    en dev: el issue de otra cuenta se cuenta por su número y no se toma, no se comenta ni se lee su título. Lo mismo
    vale para los comentarios. Es el contrato común de los loops de Benjamin (2026-11-14). */
export const CONFIANZA = ['OWNER', 'MEMBER', 'COLLABORATOR'];
/** Las etiquetas del loop, las mismas en todos los repos de Benjamin. `loop:ignorar` la pone él (el loop no toca ese
    issue); `loop:en-curso` y `loop:necesita-humano`, el loop. Uno con la segunda no se vuelve a tomar hasta que una
    persona la quite: esa es la señal de «ya respondí» o «ya lo hice». */
export const ETIQUETAS = { ignorar: 'loop:ignorar', enCurso: 'loop:en-curso', humano: 'loop:necesita-humano' };
/** Las etiquetas que adelantan un pedido; entre los demás, el más viejo primero. */
export const PRIORITARIAS = ['bug', 'prioridad'];
/** Todo lo que el loop escribe en un issue empieza así. La sesión escribe con la cuenta de Benjamin (OWNER): sin el
    marcador, su comentario de reclamo o un issue de la cola humana se leerían como un pedido suyo. */
export const MARCA_LOOP = '<!-- loop -->';
const RE_MARCA_LOOP = /^\s*<!--\s*loop\b/;
const RE_HUMANO = /^\s*<!--\s*loop\s+humano:([\w.-]+)/;
/** Desde esta fecha, cada pedido nuevo de Para Benjamin (la cola de lo que solo él puede hacer) se abre también como
    issue con loop:necesita-humano, uno por iteración; los de antes no se migran. */
export const HUMANO_DESDE = '2026-11-14';
/** Cuántos pedidos de Para Benjamin sin issue busca --salud por corrida (una búsqueda de gh cada uno). */
const HUMANO_BUSCAR = 3;

/** Un título de afuera en una línea: sin saltos, controles ni marcas de dirección que lo hagan parecer otra cosa. */
const plano = (t) => String(t ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Los issues abiertos por grupo (`items`: los de search/issues o de /issues; los PR no cuentan):
      pedidos      de confianza, sin el marcador del loop, sin loop:ignorar ni loop:necesita-humano y sin un
                   loop:en-curso vigente: primero los de PRIORITARIAS, después del más viejo al más nuevo
      enCurso      con loop:en-curso; `vencido` si no se movió en `horas` (el RECLAMO_H de loop/N), y entonces
                   vuelve a ser pedido (salvo uno de la cola humana)
      humano       con loop:necesita-humano: esperan a una persona
      cerrar       de la cola humana (cuerpo con el marcador) sin loop:necesita-humano ni loop:en-curso: la persona
                   quitó la etiqueta, el loop verifica, comenta y cierra
      ignorados, sinConfianza   solo el número: su texto no entra a la sesión
    Un cuerpo con el marcador cuenta como del loop solo si su autor es de confianza: cualquiera puede escribirlo. */
export function clasificarIssues(items, { ahora = Date.now(), horas = RECLAMO_H } = {}) {
  const out = { total: 0, pedidos: [], enCurso: [], humano: [], cerrar: [], ignorados: [], sinConfianza: [] };
  for (const x of Array.isArray(items) ? items : []) {
    if (!x || typeof x !== 'object' || x.pull_request || !Number.isInteger(x.number)) continue;
    out.total++;
    const etiquetas = (Array.isArray(x.labels) ? x.labels : []).map((l) => plano(typeof l === 'string' ? l : l?.name)).filter(Boolean);
    const asociacion = String(x.author_association ?? 'NONE');
    if (etiquetas.includes(ETIQUETAS.ignorar)) {
      out.ignorados.push({ numero: x.number });
      continue;
    }
    if (!CONFIANZA.includes(asociacion)) {
      out.sinConfianza.push({ numero: x.number, asociacion });
      continue;
    }
    const cuerpo = typeof x.body === 'string' ? x.body : '';
    const it = {
      numero: x.number,
      titulo: plano(x.title),
      url: typeof x.html_url === 'string' ? x.html_url : null,
      autor: x.user?.login ?? null,
      asociacion,
      etiquetas,
      creado: x.created_at ?? null,
      actualizado: x.updated_at ?? null,
      comentarios: Number.isInteger(x.comments) ? x.comments : 0,
      prioritario: etiquetas.some((l) => PRIORITARIAS.includes(l.toLowerCase())),
      deLoop: RE_MARCA_LOOP.test(cuerpo),
      humano: RE_HUMANO.exec(cuerpo)?.[1] ?? null,
    };
    if (etiquetas.includes(ETIQUETAS.humano)) out.humano.push(it);
    else if (etiquetas.includes(ETIQUETAS.enCurso)) {
      // sin fecha legible, vencido: un reclamo que no se puede fechar no bloquea el pedido para siempre
      it.vencido = !(ahora - Date.parse(it.actualizado) < horas * 3600e3);
      out.enCurso.push(it);
      if (it.vencido && !it.deLoop) out.pedidos.push(it);
    } else if (it.deLoop) out.cerrar.push(it);
    else out.pedidos.push(it);
  }
  const fecha = (t) => Date.parse(t) || 0;
  out.pedidos.sort((a, b) => b.prioritario - a.prioritario || fecha(a.creado) - fecha(b.creado) || a.numero - b.numero);
  return out;
}

/** El id estable de un pedido de Para Benjamin para su issue (`<!-- loop humano:ID -->`): su fecha y su título en
    negrita, sin tildes ni signos («2026-11-14-activar-pages»). null sin fecha. */
export function idHumano(texto) {
  const desde = /\(desde (\d{4}-\d{2}-\d{2})\)/.exec(texto)?.[1];
  const titulo = /\*\*(.+?)\*\*/.exec(texto)?.[1] ?? texto;
  const slug = titulo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-+|-+$/g, '');
  return desde && slug ? `${desde}-${slug}` : null;
}

/** El primer pedido de Para Benjamin nuevo (desde HUMANO_DESDE) que todavía no tiene issue: uno por iteración.
    `abiertos`, los id de la cola humana con issue abierto; `buscar(id)` dice si alguna vez hubo uno (cerrados
    incluidos): true, false o null si no se pudo saber (entonces no se abre nada a ciegas). */
export function humanoSinIssue(doc, abiertos, buscar, max = HUMANO_BUSCAR) {
  let buscados = 0;
  for (const b of doc?.benjamin ?? []) {
    const id = idHumano(b.texto);
    if (!id || id.slice(0, 10) < HUMANO_DESDE || abiertos.has(id)) continue;
    if (buscados++ >= max) return null;
    const hubo = buscar(id);
    if (hubo === null) return null;
    if (!hubo) return { n: b.n, id, titulo: plano((/\*\*(.+?)\*\*/.exec(b.texto)?.[1] ?? b.texto).replace(/\*\*/g, '')) };
  }
  return null;
}

/** gh, sin shell y con un tope de 20 s; LOOP_GH cambia el binario (las pruebas). */
function correrGh(args) {
  return spawnSync(process.env.LOOP_GH || 'gh', args, { encoding: 'utf8', timeout: 20000, windowsHide: true });
}
const motivoGh = (r) => (r.error ? (r.error.code === 'ENOENT' ? 'sin gh' : r.error.code === 'ETIMEDOUT' ? 'gh: tiempo agotado' : `gh: ${r.error.message}`) : `gh salió ${r.status}: ${corta(primera(r.stderr), 120)}`);

/** Los issues abiertos del repo de origin con gh y la API de búsqueda (en la sesión cloud, gh solo responde a
    search/*; en OpenCode, igual). `entrada` es ese JSON ya leído (o una lista de issues), para las pruebas y para
    mirar sin red. Nunca lanza: { repo, items, total } o { repo, motivo }. */
export function leerIssues({ repo = root, gh = correrGh, entrada = null, slug } = {}) {
  if (slug === undefined) {
    const or = ownerRepo(git(repo, ['remote', 'get-url', 'origin']).stdout.trim());
    slug = or ? `${or.owner}/${or.repo}` : null;
  }
  let crudo = entrada;
  if (crudo == null) {
    if (!slug) return { repo: slug, motivo: 'origin no es un repo de GitHub' };
    const r = gh(['api', '-X', 'GET', 'search/issues', '-f', `q=repo:${slug} is:issue is:open`, '-f', 'per_page=100']);
    if (r.error || r.status !== 0) return { repo: slug, motivo: motivoGh(r) };
    crudo = r.stdout;
  }
  let json;
  try {
    json = JSON.parse(crudo);
  } catch (err) {
    return { repo: slug, motivo: `la respuesta no es JSON (${corta(err.message, 60)})` };
  }
  const items = Array.isArray(json) ? json : json?.items;
  if (!Array.isArray(items)) return { repo: slug, motivo: 'la respuesta no trae «items»' };
  return { repo: slug, items, total: Number.isInteger(json?.total_count) ? json.total_count : items.length, leidos: items.length };
}

/** Si alguna vez hubo un issue de la cola humana con ese id (abierto o cerrado): true, false o null si no se supo. */
function buscarHumano(slug, id, gh = correrGh) {
  const r = gh(['api', '-X', 'GET', 'search/issues', '-f', `q=repo:${slug} is:issue "humano:${id}" in:body`, '-f', 'per_page=1']);
  if (r.error || r.status !== 0) return null;
  try {
    const n = JSON.parse(r.stdout).total_count;
    return Number.isInteger(n) ? n > 0 : null;
  } catch {
    return null;
  }
}

/** Lo que el loop necesita de los issues: la clasificación y, con `doc` (IMPROVEMENTS.md), el primer pedido de Para
    Benjamin sin issue (solo leyendo de gh: hay que buscar también los cerrados). Nunca lanza: si no se pudieron leer,
    { repo, motivo }. */
export function estadoIssues({ repo = root, gh = correrGh, entrada = null, slug, doc = null, ahora = Date.now(), horas = RECLAMO_H } = {}) {
  const r = leerIssues({ repo, gh, entrada, slug });
  if (r.motivo) return r;
  const clas = clasificarIssues(r.items, { ahora, horas });
  const abiertos = new Set([...clas.pedidos, ...clas.enCurso, ...clas.humano, ...clas.cerrar].map((x) => x.humano).filter(Boolean));
  const humano = doc && entrada == null && r.repo ? humanoSinIssue(doc, abiertos, (id) => buscarHumano(r.repo, id, gh)) : null;
  return { repo: r.repo, total: r.total, leidos: r.leidos, clas, humano };
}

/** Las líneas de --issues (y de --salud): un resumen y una línea por cada issue de confianza; de los ignorados y los
    ajenos, solo el número. */
export function lineasIssues({ repo, total, leidos, clas: c, humano = null }) {
  const de = repo ?? 'origin';
  const fila = (x) => `${repo ?? ''}#${x.numero} «${corta(x.titulo, 70)}»${x.etiquetas.length ? ` [${x.etiquetas.join(', ')}]` : ''}`;
  const enCurso = c.enCurso.filter((x) => !x.vencido);
  const l = [];
  if (!c.total) l.push(`Issues abiertos de ${de}: ninguno · sin pedidos`);
  else l.push(`Issues abiertos de ${de}: ${c.total}${total > (leidos ?? c.total) ? ` (de ${total}: la búsqueda trae 100)` : ''} · pedidos ${c.pedidos.length} · en curso ${enCurso.length} · esperando a una persona ${c.humano.length} · para cerrar ${c.cerrar.length} · ignorados ${c.ignorados.length} · sin confianza ${c.sinConfianza.length}`);
  c.pedidos.forEach((x, i) => l.push(`${i ? 'Pedido' : 'Pedido (el primero: lo toma --reclamar)'}: ${fila(x)}${x.vencido ? ' (su loop:en-curso venció)' : ''}`));
  for (const x of enCurso) l.push(`En curso: ${fila(x)}`);
  for (const x of c.humano) l.push(`Esperando a una persona: ${fila(x)}`);
  for (const x of c.cerrar) l.push(`Para cerrar: ${fila(x)} (ya no tiene loop:necesita-humano: verificar, comentar y cerrar)`);
  if (c.ignorados.length) l.push(`Ignorados (loop:ignorar): ${c.ignorados.map((x) => `#${x.numero}`).join(', ')}`);
  if (c.sinConfianza.length) l.push(`Sin confianza (no se toman, no se comentan ni se leen): ${c.sinConfianza.map((x) => `#${x.numero}`).join(', ')}`);
  if (humano) l.push(`Para Benjamin sin issue: el ${humano.n} («${corta(humano.titulo, 60)}»), humano:${humano.id}`);
  return l;
}

const lineaSinIssues = (motivo) => `Issues: no se pudieron leer (${motivo}); el loop sigue con su hoja de ruta. Con el MCP: mcp__github__list_issues (state OPEN), con las reglas de ${DIR_SKILL.join('/')}/ISSUES.md`;

/* ---------------------------------------------------------------- reclamar */

/** owner y repo de la URL de origin (https://github.com/o/r(.git) o git@github.com:o/r.git). */
export function ownerRepo(url) {
  const m = /github\.com[/:]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(url || '');
  return m ? { owner: m[1], repo: m[2] } : null;
}

async function prAbierto(repo, rama, { sinRed, fetchFn }) {
  if (sinRed) return 'no se pudo consultar (--sin-red)';
  const or = ownerRepo(git(repo, ['remote', 'get-url', 'origin']).stdout.trim());
  if (!or) return 'no se pudo consultar (origin no es un repo de GitHub)';
  try {
    const r = await fetchFn(`https://api.github.com/repos/${or.owner}/${or.repo}/pulls?state=open&head=${or.owner}:${rama}`, {
      signal: AbortSignal.timeout(10000),
      headers: { accept: 'application/vnd.github+json' },
    });
    if (!r.ok) return `no se pudo consultar (HTTP ${r.status})`;
    const lista = await r.json();
    return lista.length ? lista[0].html_url : 'ninguno';
  } catch (err) {
    return `no se pudo consultar (${motivo(err)})`;
  }
}

const motivo = (err) => (err?.name === 'TimeoutError' ? 'tiempo agotado' : err?.cause?.message || err?.message || String(err));

/** La sesión que firma el reclamo: la de la nube (la comparten la sesión y sus subagentes, y sobrevive a un reinicio del
    contenedor), la de OpenCode (LOOP_SESION, tools/opencode.mjs) o, sin ninguna, una propia de este proceso. Antes el
    respaldo era «local», fijo: dos sesiones sin variable habrían sido la misma, y con «Retomar» una tomaría el
    reclamo vivo de la otra. */
export const sesionDelEntorno = (env = process.env) => env.CLAUDE_CODE_REMOTE_SESSION_ID || env.LOOP_SESION || `local-${hostname().split('.')[0] || 'pc'}-${process.pid}-${randomBytes(4).toString('hex')}`;

/** El asunto del commit vacío de un reclamo o un relevo: `Iteración N: reclamo|relevo <ISO> · <qué> · sesión <id>`. */
const RE_RECLAMO = /^Iteración (\d+): (reclamo|relevo) (\S+) · .* · sesión (\S+)$/;

/** Lo que dice el asunto de un relevo: su iteración, cuándo (`ct`, segundos) y a quién relevó (`releva <sha7> (sesión
    <id>, <fecha> UTC)`, desde que lo escribe; null en los de antes). null si el asunto no es de un relevo. */
export function relevoDeAsunto(asunto, ct) {
  const m = /^Iteración (\d+): relevo \S+ · /.exec(asunto ?? '');
  if (!m) return null;
  const r = / · releva ([0-9a-f]{7,}) \(sesión (\S+), (\d{4}-\d{2}-\d{2} \d{2}:\d{2}) UTC\)/.exec(asunto);
  return { n: +m[1], fecha: +ct * 1000, releva: r ? { sha7: r[1], sesion: r[2], fecha: r[3] } : null };
}

/** El reclamo vigente de `ref` (una loop/N de origin): el último commit de reclamo o relevo fuera de origin/BASE, con su
    sesión y su fecha; null si no lo hay (una rama escrita a mano, o un reclamo de antes de que firmara la sesión). */
export function reclamoDe(repo, ref) {
  const log = git(repo, ['log', '--format=%H%x09%ct%x09%s', `origin/${BASE}..${ref}`]).stdout.split('\n').filter(Boolean);
  for (const l of log) {
    const [sha, ct, asunto] = l.split('\t');
    const m = RE_RECLAMO.exec(asunto ?? '');
    if (m) return { sha, fecha: +ct * 1000, tipo: m[2], sesion: m[4] };
  }
  return null;
}

/** Reclama la iteración que toca creando loop/N en origin con un commit vacío; devuelve el código de salida.
    Si hay un pedido de Benjamin en un issue (y no un pendiente Alta, que va antes), la iteración lo toma en lugar del
    ítem que calculó --siguiente y el commit del reclamo lo nombra; sin poder leer los issues, sigue igual y lo dice.
    `antesDelPush` es un gancho de las pruebas: corre entre el fetch y el push con lease del relevo; `issues`, el que
    lee los issues (estadoIssues). */
export async function reclamar({ relevo = false, sinRed = false, horas = RECLAMO_H, repo = root, fetchFn = globalThis.fetch, print = console.log, sesion = sesionDelEntorno(), antesDelPush = () => {}, issues = (o) => estadoIssues(o) } = {}) {
  let pedido;
  // una vez por reclamo, solo cuando hay algo que reclamar (una iteración ocupada no los lee)
  const tomarPedido = (s) => {
    if (pedido !== undefined) return pedido;
    pedido = null;
    const e = sinRed ? { motivo: '--sin-red' } : issues({ repo });
    if (e.motivo) {
      print(lineaSinIssues(e.motivo));
      return pedido;
    }
    const p = e.clas.pedidos[0];
    const ajenos = e.clas.sinConfianza.length ? `, ${e.clas.sinConfianza.length} sin confianza` : '';
    if (!p) print(`Issues: sin pedidos (${e.clas.total} abierto(s)${ajenos})`);
    else if (s.alta) print(`Pedido en espera: ${e.repo}#${p.numero} «${corta(p.titulo, 80)}»: el pendiente Alta va antes; lo toma la iteración siguiente`);
    else {
      pedido = { ...p, ref: `${e.repo}#${p.numero}` };
      print(`Pedido: ${pedido.ref} «${corta(p.titulo, 80)}»${p.prioritario ? ` [${p.etiquetas.filter((l) => PRIORITARIAS.includes(l.toLowerCase())).join(', ')}]` : ''}${p.vencido ? ' (su loop:en-curso venció)' : ''}: esta iteración lo toma en lugar de lo de arriba (${DIR_SKILL.join('/')}/ISSUES.md)${p.url ? ` · ${p.url}` : ''}`);
    }
    return pedido;
  };
  for (let intento = 0; intento < 2; intento++) {
    const f = fetchOrigin(repo, [REF_BASE, '+refs/heads/loop/*:refs/remotes/origin/loop/*']);
    if (f.status !== 0) {
      print(`Sin acceso a origin: no se puede reclamar ni publicar (${primera(f.stderr)})`);
      return 5;
    }
    const show = deRef(repo, `origin/${BASE}`);
    if (show.status !== 0) {
      print(`ERROR: no se pudo leer IMPROVEMENTS.md de origin/${BASE} (${primera(show.stderr)})`);
      return 1;
    }
    let s;
    try {
      s = siguiente(show.texto, { archivo: show.archivo, hoja: show.hoja });
    } catch (err) {
      if (!(err instanceof LoopError)) throw err;
      print(`ERROR: ${err.message}`);
      return err.codigo;
    }
    if (intento === 0) print(textoSiguiente(s));
    const M = s.n - 1;
    const rama = s.rama;
    const ref = `refs/remotes/origin/${rama}`;
    const que = s.tipo === 'Expansión' ? `ítem ${s.item} (${s.titulo})` : `pendiente ${s.item} (${corta(s.titulo, 60)})`;
    const resumen = s.tipo === 'Expansión' ? `ítem ${s.item}, ${s.eje}` : `pendiente ${s.item}`;
    const viejas = () => {
      const lista = git(repo, ['for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin/loop/'])
        .stdout.split('\n')
        .map((r) => /^origin\/(loop\/(\d+))$/.exec(r))
        .filter((m) => m && +m[2] <= M)
        .map((m) => m[1]);
      print(`Ramas loop/* de iteraciones ya fusionadas (inocuas): ${lista.length ? lista.join(', ') : 'ninguna'}`);
    };
    const commitVacio = (verbo, extra = '') => {
      const co = git(repo, ['checkout', '-q', '-B', rama, `origin/${BASE}`]);
      if (co.status !== 0) return co;
      // el reclamo nombra el pedido que toma: así otra sesión (y Benjamin) sabe qué issue está en curso
      const p = tomarPedido(s);
      const lo = p ? `pedido ${p.ref} (${corta(p.titulo, 60)})` : que;
      return git(repo, ['commit', '-q', '--allow-empty', '-m', `Iteración ${s.n}: ${verbo} ${new Date().toISOString()} · ${lo}${extra} · sesión ${sesion}`]);
    };
    const de = () => (pedido ? `pedido ${pedido.ref}` : resumen);

    if (git(repo, ['rev-parse', '--verify', '-q', ref]).status !== 0) {
      const c = commitVacio('reclamo');
      if (c.status !== 0) {
        print(`ERROR: no se pudo crear ${rama} (${primera(c.stderr)})`);
        return 1;
      }
      const p = git(repo, ['push', '-q', 'origin', rama]);
      if (p.status === 0) {
        print(`Reclamada la iteración ${s.n} (${de()}): rama ${rama}`);
        viejas();
        return 0;
      }
      // otra sesión pudo crear la rama entre el fetch y el push: se vuelve a mirar una vez
      if (intento === 0) continue;
      print(`Sin acceso a origin: no se puede reclamar ni publicar (${primera(p.stderr)})`);
      return 5;
    }

    const ct = +git(repo, ['log', '-1', '--format=%ct', ref]).stdout.trim();
    const edad = Date.now() / 1000 - ct;
    const asunto = git(repo, ['log', '-1', '--format=%s', ref]).stdout.trim();
    const viejo = git(repo, ['rev-parse', ref]).stdout.trim();
    const sha7 = viejo.slice(0, 7);
    // el reclamo de esta misma sesión (un reinicio del contenedor, un subagente relanzado) se retoma, vigente o
    // vencido: no es «Ocupada» ni hace falta relevarlo. La 308 (2026-11-17) salió 3 frente al suyo y se retomó a mano
    const dueno = reclamoDe(repo, ref);
    if (dueno && dueno.sesion === sesion) {
      const actual = git(repo, ['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim();
      // con el checkout ya en loop/N y lo de origin dentro, se queda: puede traer commits sin empujar
      const yaEsta = actual === rama && git(repo, ['merge-base', '--is-ancestor', ref, 'HEAD']).status === 0;
      const co = yaEsta ? { status: 0 } : git(repo, ['checkout', '-q', '-B', rama, ref]);
      if (co.status !== 0) {
        print(`ERROR: no se pudo crear ${rama} (${primera(co.stderr)})`);
        return 1;
      }
      print(`Retomar: la iteración ${s.n} es de esta sesión (${sesion}): ${rama}, reclamada el ${fechaUTC(dueno.fecha)} UTC, último commit hace ${Math.round(edad / 60)} min (${sha7}) · PR abierto: ${await prAbierto(repo, rama, { sinRed, fetchFn })}`);
      viejas();
      return 6;
    }
    if (edad < horas * 3600) {
      print(`Ocupada: la iteración ${s.n} la trabaja otra sesión desde hace ${Math.round(edad / 60)} min (${rama}: "${asunto}")`);
      viejas();
      return 3;
    }
    const h = Math.floor(edad / 3600);
    // un reclamo vencido sin fusionar es una corrida muerta: se dice de quién, y el relevo lo deja escrito para --salud
    const muerta = dueno ? ` · corrida muerta: la sesión ${dueno.sesion}, reclamada el ${fechaUTC(dueno.fecha)} UTC` : '';
    if (!relevo) {
      print(`Vencida: ${rama} lleva ${h} h sin commits (${sha7})${muerta} · PR abierto: ${await prAbierto(repo, rama, { sinRed, fetchFn })}`);
      viejas();
      return 4;
    }
    // relevo: se conserva el trabajo de la rama vencida (si hay más que el reclamo) y se reemplaza con lease
    if (+git(repo, ['rev-list', '--count', `origin/${BASE}..${ref}`]).stdout.trim() > 1) {
      const g = git(repo, ['push', '-q', 'origin', `${viejo}:refs/heads/${rama}-vencida-${sha7}`]);
      if (g.status !== 0) print(`aviso: no se pudo conservar el trabajo de ${rama} en ${rama}-vencida-${sha7} (${primera(g.stderr)})`);
    }
    const c = commitVacio('relevo', ` · releva ${sha7}${dueno ? ` (sesión ${dueno.sesion}, ${fechaUTC(dueno.fecha)} UTC)` : ''}`);
    if (c.status !== 0) {
      print(`ERROR: no se pudo crear ${rama} (${primera(c.stderr)})`);
      return 1;
    }
    await antesDelPush();
    const p = git(repo, ['push', '-q', `--force-with-lease=refs/heads/${rama}:${viejo}`, 'origin', `HEAD:refs/heads/${rama}`]);
    if (p.status === 0) {
      print(`Relevada la iteración ${s.n} (${de()}): rama ${rama}`);
      viejas();
      return 0;
    }
    print(`Ocupada: otra sesión relevó ${rama}`);
    viejas();
    return 3;
  }
  return 5;
}

/* --------------------------------------------------------------- publicado */

const sha256 = (texto) => createHash('sha256').update(texto).digest('hex');

/** Compara el sw.js publicado en GitHub Pages con el de origin/master, el release (Pages publica master, no
    dev: lo fusionado en dev se ve en la web cuando Benjamin lo promueve). Devuelve {codigo, linea}. */
export async function publicado({ fetch: fetchFn = globalThis.fetch, homepage, swLocal, owner, repo: nombre } = {}) {
  homepage ??= JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).homepage;
  if (!homepage) return { codigo: 4, linea: 'Web publicada: no se pudo comprobar (package.json sin homepage)' };
  if (swLocal === undefined) {
    const s = git(root, ['show', `origin/${RELEASE}:sw.js`]);
    if (s.status !== 0) return { codigo: 4, linea: `Web publicada: no se pudo comprobar (sin origin/${RELEASE}: ${primera(s.stderr)})` };
    swLocal = s.stdout;
  }
  if (!owner) ({ owner, repo: nombre } = ownerRepo(git(root, ['remote', 'get-url', 'origin']).stdout.trim()) ?? {});
  const opciones = () => ({ signal: AbortSignal.timeout(10000), cache: 'no-store' });
  let r;
  try {
    r = await fetchFn(new URL('sw.js', homepage).href, opciones());
  } catch (err) {
    return { codigo: 4, linea: `Web publicada: no se pudo comprobar (${motivo(err)})` };
  }
  if (r.ok) {
    if (sha256(await r.text()) === sha256(swLocal)) return { codigo: 0, linea: 'Web publicada al día (sw.js = origin/master)' };
    return { codigo: 2, linea: 'Web publicada atrasada: sw.js no coincide con origin/master (Pages tarda unos minutos tras el merge)' };
  }
  let hasPages = 'desconocido';
  try {
    const api = await fetchFn(`https://api.github.com/repos/${owner}/${nombre}`, opciones());
    if (api.status === 403 || api.status === 429) return { codigo: 4, linea: `Web publicada: no se pudo comprobar (api.github.com respondió ${api.status}: cuota agotada)` };
    if (api.ok) hasPages = String((await api.json()).has_pages);
  } catch (err) {
    return { codigo: 4, linea: `Web publicada: no se pudo comprobar (${motivo(err)})` };
  }
  return {
    codigo: 2,
    linea: `Web sin publicar: ${homepage} responde ${r.status} y el repo tiene has_pages=${hasPages}. Benjamin: Settings → Pages → Build and deployment → Source: Deploy from a branch → master, /(root). Pages despliega con un flujo interno de GitHub Actions: la cuenta tiene que poder correr jobs de Actions.`,
  };
}

/* ------------------------------------------------------------------- salud */

const horasDe = (ms) => (ms / 3600e3).toFixed(1).replace('.', ',');
const fechaUTC = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');

/** Números en tramos: [28, 29, 30, 32] → «28–30, 32». */
export function tramos(nums) {
  const o = [...new Set(nums)].sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < o.length; i++) {
    let j = i;
    while (j + 1 < o.length && o[j + 1] === o[j] + 1) j++;
    out.push(j > i ? `${o[i]}–${o[j]}` : `${o[i]}`);
    i = j;
  }
  return out.join(', ');
}

/** Cuántos disparos del programador caben entre a y b (ms), cada tramo de `cadencias` con su intervalo: el primero
    vale también antes de su fecha y cada uno llega hasta el siguiente. Un tramo sin intervalo (la rotación de
    turnos) no suma. Fraccionario: quien lo usa redondea. */
export function disparosEntre(a, b, cadencias = CADENCIAS) {
  let total = 0;
  cadencias.forEach((c, i) => {
    const ini = Math.max(a, i ? Date.parse(c.desde) : -Infinity);
    const fin = Math.min(b, i + 1 < cadencias.length ? Date.parse(cadencias[i + 1].desde) : Infinity);
    if (fin > ini && c.horas) total += (fin - ini) / (c.horas * 3600e3);
  });
  return total;
}

/** La mediana de una lista de números (null si está vacía). */
const mediana = (xs) => {
  const o = [...xs].sort((a, b) => a - b);
  return o.length ? (o.length % 2 ? o[(o.length - 1) / 2] : (o[o.length / 2 - 1] + o[o.length / 2]) / 2) : null;
};

/** Las iteraciones que mira la línea «Cumplimiento» de --salud: lo que la skill pide en cada una y no frena nada si
    se salta (medido el 2026-11-08 sobre la bitácora entera: la arena corrió en 0 de 122 iteraciones, find-skills en
    0 de 96, el plan por consenso en 0 de 56 ítems grandes; el verificador, en 17 de las últimas 20). Sin la cifra a
    la vista, «no aplica» se vuelve la respuesta por defecto sin que nadie lo note. */
export const CUMPLIMIENTO_N = 20;
/** El aviso de rebanado de --salud: si de las últimas REBANADO_N capacidades nuevas REBANADO_MAX o más son entregas
    del mismo ítem («[parte del ítem K]»), el loop puede estar contando capacidades en vez de alcance (Goodhart:
    cada rebanada fina suma una iteración «de expansión» y el ítem grande no se termina). */
export const REBANADO_N = 10;
export const REBANADO_MAX = 3;
const RE_OMC = /^- OMC:\s*/;
const RE_ITEM_DE_LA_HOJA = /\(ítem (\d+) de la hoja de ruta/;
const RE_PARTE = /\[parte del ítem (\d+)\]/;

/** Las líneas de cumplimiento de --salud (puras): cuántas de las últimas `n` iteraciones registran el verificador
    de OMC, una búsqueda de skills («- Skills: "<consulta>" → …») y una skill consultada, y cuántas expansiones de un
    ítem de esfuerzo 3 (las que la skill manda a plan por consenso) llevan su plan; y el aviso de rebanado si toca.
    Una viñeta que dice «no aplica» o «no disponible», o un `—` en la de OMC, no cuenta como hecho. La arena ya no
    se cuenta: desde MARCA_CATALOGO es de uso a mano (0 de 221 la corrieron). */
export function cumplimiento(doc, { n = CUMPLIMIENTO_N, rebanadoN = REBANADO_N, rebanadoMax = REBANADO_MAX } = {}) {
  const its = doc.bitacora.filter((e) => e.n !== null).sort((a, b) => a.n - b.n);
  const ultimas = its.slice(-n);
  if (!ultimas.length) return [];
  const hoja = new Map(doc.hoja.map((it) => [it.n, it]));
  const itemDe = (e) => +(RE_ITEM_DE_LA_HOJA.exec(e.cuerpo) || [])[1] || null;
  const omc = (e) => vineta(e.cuerpo, RE_OMC) ?? '';
  const verificadas = ultimas.filter((e) => /verificación=(PASS|FAIL|INCOMPLETE)\b/.test(omc(e))).length;
  const grandes = ultimas.filter((e) => e.tipo === 'Expansión' && hoja.get(itemDe(e))?.puntaje?.e === 3);
  const conPlan = grandes.filter((e) => /plan=(APPROVE|ITERATE|REJECT)\b/.test(omc(e))).length;
  const sk = (e) => (vineta(e.cuerpo, /^- Skills:\s*/) ?? '').replace(/`/g, '');
  const buscadas = ultimas.filter((e) => /^"[^"]+"\s*→/.test(sk(e))).length;
  const skills = ultimas.filter((e) => /^"[^"]+"\s*→.*[\w.-]+\/[\w.-]+@[\w.:-]+,\s*(?:consultada|instalada)\b/.test(sk(e))).length;
  const lineas = [`Cumplimiento (últimas ${ultimas.length}): verificador ${verificadas}/${ultimas.length} · plan ${conPlan}/${grandes.length} en ítems de esfuerzo 3 · Skills buscadas ${buscadas}/${ultimas.length}, consultadas ${skills}/${ultimas.length}`];
  // el rebanado: de qué ítem es parte cada una de las últimas capacidades nuevas (su ítem de la hoja lo dice con
  // «[parte del ítem K]»; si el ítem ya no está, la entrada de la bitácora, «parte del ítem K»)
  const capacidades = its.filter((e) => e.tipo === 'Expansión').slice(-rebanadoN);
  const partes = new Map();
  for (const e of capacidades) {
    const k = itemDe(e);
    const cabeza = e.cuerpo.split('\n').find((l) => l.startsWith('- ')) ?? '';
    const m = RE_PARTE.exec(hoja.get(k)?.texto ?? '') || /parte del ítem (\d+)/.exec(cabeza);
    if (m) partes.set(+m[1], [...(partes.get(+m[1]) ?? []), k ?? e.n]);
  }
  for (const [padre, hijos] of [...partes].sort((a, b) => b[1].length - a[1].length || a[0] - b[0])) {
    if (hijos.length >= rebanadoMax) lineas.push(`Rebanado: ${hijos.length} de las últimas ${capacidades.length} capacidades nuevas son partes del ítem ${padre} (ítems ${hijos.join(', ')}): riesgo de contar entregas en vez de alcance; al reponer la hoja de ruta, la próxima parte de ${padre} junta lo que falta o el ítem se da por cubierto`);
  }
  return lineas;
}

/** La salud del loop con los datos ya reunidos (pura: la prueban las pruebas). Devuelve las líneas y
    cuántas son «Acción:», lo que la sesión tiene que atender antes de seguir.
      merges: [{ fecha (ms), titulo }] de origin/dev · ramas: [{ nombre, fecha (ms), contenida, pr }] de origin
      (pr: el PR fusionado cuya cabeza es la punta de la rama)
      issues: lo de estadoIssues ({ repo, total, clas, humano }), o un texto con el motivo si no se pudieron leer
      superficial: el clon no tiene toda la historia de dev (los huecos se miden desde su primer merge)
      release: los merges de dev que master todavía no tiene (null si no se pudo medir) */
export function diagnostico({ ahora = Date.now(), doc, texto = '', merges = [], ramas = [], relevos = [], issues = null, desde = DESDE_DIRECTIVA, cadencias = CADENCIAS, horas = RECLAMO_H, superficial = false, release = null }) {
  const lineas = [];
  let acciones = 0;
  const accion = (t) => {
    acciones++;
    lineas.push(`Acción: ${t}`);
  };
  const t0 = Date.parse(desde);
  const its = doc.bitacora.filter((e) => e.n !== null);
  const M = Math.max(0, ...its.map((e) => e.n));

  // cadencia: iteraciones desde la directiva frente a los disparos que tuvo que haber; con la rotación de turnos (el
  // último tramo sin intervalo) no hay disparos esperados: las de antes se cuentan contra los suyos y las de después,
  // con la mediana entre fusiones
  const esperados = Math.max(0, Math.floor(disparosEntre(t0, ahora, cadencias)));
  const hechas = its.filter((e) => e.n >= 20).length;
  const fusiones = merges.filter((x) => x.fecha >= t0).sort((a, b) => a.fecha - b.fecha);
  const ultima = fusiones.length ? fusiones[fusiones.length - 1].fecha : null;
  const ult = cadencias[cadencias.length - 1];
  const turnos = !ult.horas && cadencias.length > 1 && ahora >= Date.parse(ult.desde) ? ult : null;
  const haceUltima = ultima ? `; la última fusión fue hace ${horasDe(ahora - ultima)} h` : '';
  if (!turnos) lineas.push(`Cadencia: ${hechas} iteraciones desde la directiva (${desde.slice(0, 10)}) para ${esperados} disparos esperados (${esperados ? Math.round((hechas / esperados) * 100) : 100} %)${haceUltima}`);
  else {
    const corte = ult.desde.slice(0, 10);
    const antes = its.filter((e) => e.n >= 20 && e.fecha < corte).length;
    const enTurnos = fusiones.filter((x) => x.fecha >= Date.parse(ult.desde)).map((x) => x.fecha);
    const med = mediana(enTurnos.slice(1).map((f, i) => f - enTurnos[i]));
    lineas.push(`Cadencia: ${hechas} iteraciones desde la directiva (${desde.slice(0, 10)}); hasta el ${corte}, ${antes} para ${esperados} disparos esperados (${esperados ? Math.round((antes / esperados) * 100) : 100} %); desde entonces, turnos de la rotación según su peso: ${hechas - antes} iteraci${hechas - antes === 1 ? 'ón' : 'ones'} y ${enTurnos.length} fusi${enTurnos.length === 1 ? 'ón' : 'ones'}${med === null ? '' : `, una cada ${horasDe(med)} h de mediana`}${haceUltima}`);
  }
  // sin la historia entera, lo de antes del primer merge visible no es un hueco: es lo que el clon no trajo
  const visible = superficial && fusiones.length ? fusiones[0].fecha : t0;
  if (superficial) lineas.push(`Clon superficial: ${BASE} se ve desde ${fusiones.length ? fechaUTC(visible) : 'ningún merge'} UTC; los huecos anteriores no se miden (git fetch --unshallow origin)`);
  const puntos = [visible, ...fusiones.map((x) => x.fecha).filter((f) => f > visible), ahora];
  // un hueco que terminó hace más de HUECOS_DIAS ya pasó y nadie puede hacer nada con él: repetirlos todos en cada
  // sesión (12 líneas el 2026-11-12, el más viejo de un mes) tapaba el único que importa, el de ahora
  const viejos = [];
  for (let i = 1; i < puntos.length; i++) {
    const d = disparosEntre(puntos[i - 1], puntos[i], cadencias);
    const k = Math.floor(d) - 1;
    if (d <= 2) continue;
    if (ahora - puntos[i] > HUECOS_DIAS * 864e5) viejos.push(puntos[i] - puntos[i - 1]);
    else lineas.push(`Hueco: ${fechaUTC(puntos[i - 1])} → ${i === puntos.length - 1 ? 'ahora' : fechaUTC(puntos[i])} UTC (${horasDe(puntos[i] - puntos[i - 1])} h, ${k === 1 ? 'un disparo' : `unos ${k} disparos`} sin iteración)`);
  }
  if (viejos.length) lineas.push(`Huecos de hace más de ${HUECOS_DIAS} días: ${viejos.length} (${horasDe(viejos.reduce((x, y) => x + y, 0))} h en total), ya pasados`);
  // con la rotación de turnos, días sin fusionar son días sin turno (su peso lo eligió Benjamin): la sesión que lee esto
  // tuvo turno y no tiene nada que anotar; lo que sí es del loop (una corrida que murió) lo dicen Vencida y Corridas
  // muertas
  if (ultima && ahora - ultima > 24 * 3600e3) {
    if (!turnos) accion(`el loop no fusiona nada desde hace ${horasDe(ahora - ultima)} h: anotarlo en Para Benjamin (¿el programador está pausado o sin cuota?)`);
    else lineas.push(`Sin fusionar desde hace ${horasDe(ahora - ultima)} h: con la rotación de turnos el proyecto corre cuando le toca por su peso (TAREA.md de bfigueroa99/turnos-loops; el peso se elige en PantherIA, Turnos), así que no es una Acción ni va a Para Benjamin; una corrida que murió sale en «Vencida» y en «Corridas muertas»`);
  }

  // reclamos: las ramas loop/K
  const loops = ramas.filter((r) => /^loop\/\d+$/.test(r.nombre));
  const conservadas = ramas.filter((r) => /^loop\/\d+-vencida-/.test(r.nombre));
  // las de iteraciones ya fusionadas son inocuas (las fusionadas con commit de merge están contenidas en dev):
  // una línea y no una Acción por rama, porque el proxy de la nube niega el push --delete (iteraciones 111 a 134)
  const fusionadas = loops.map((r) => +r.nombre.slice(5)).filter((k) => k <= M);
  if (fusionadas.length) lineas.push(`Ramas loop/K de iteraciones ya fusionadas: ${fusionadas.length} (loop/${tramos(fusionadas)}), inocuas; la sesión no las borra (en la nube el proxy niega el push --delete): las borra Benjamin con node tools/loop.mjs --limpiar --borrar (Para Benjamin)`);
  for (const r of loops) {
    const k = +r.nombre.slice(5);
    const edad = ahora - r.fecha;
    if (k <= M) continue;
    else if (k === M + 1) lineas.push(edad < horas * 3600e3 ? `En curso: ${r.nombre} (último commit hace ${Math.round(edad / 60e3)} min)` : `Vencida: ${r.nombre} lleva ${horasDe(edad)} h sin commits: --reclamar la releva${r.reclamo ? ` · corrida muerta: la sesión ${r.reclamo.sesion}, reclamada el ${fechaUTC(r.reclamo.fecha)} UTC` : ''}`);
    // reclamada antes de su turno (la 173 y la 174 junto con la 172, el 2026-10-30): no hay nada que hacer a mano;
    // cuando le toque, --reclamar la da vencida (4) y se reanuda su PR. Como Acción, ninguna sesión podía atenderla
    else lineas.push(`En cola: ${r.nombre} (último commit hace ${edad <= 3600e3 ? `${Math.round(edad / 60e3)} min` : `${horasDe(edad)} h`}) se reclamó antes de su turno: se retoma cuando toque la ${k}, con --reclamar (4: reanudar su PR); no se borra ni se reclama otra encima`);
  }
  if (!loops.length) lineas.push('Reclamos: ninguna rama loop/N en origin');
  // corridas muertas: cada relevo fusionado es una corrida que reclamó y murió sin fusionar (o más de una: el relevo
  // reemplaza el reclamo con lease). Aparte de los huecos, que solo dicen que no hubo merge: la 320 tuvo dos corridas de
  // OpenCode muertas el 2026-11-30 y la salud solo mostró un hueco
  const muertas = relevos.filter((x) => ahora - x.fecha <= MUERTAS_DIAS * 864e5).sort((a, b) => b.fecha - a.fecha);
  const deQuien = (x) => (x.releva ? ` (la sesión ${x.releva.sesion}, del ${x.releva.fecha} UTC)` : '');
  lineas.push(`Corridas muertas (relevos en ${BASE}; aparte de los huecos): ${relevos.length ? `${relevos.length} en total, ${muertas.length} en los últimos ${MUERTAS_DIAS} días${muertas.length ? `: ${muertas.map((x) => `loop/${x.n}${deQuien(x)}`).join(', ')}` : ''}` : 'ninguna'}`);
  if (conservadas.length) lineas.push(`Trabajo de relevos conservado: ${conservadas.map((r) => `${r.nombre} (${fechaUTC(r.fecha).slice(0, 10)})`).join(', ')}`);

  // las demás ramas: nunca se fusionan ni se borran solas
  const otras = ramas.filter((r) => !/^loop\//.test(r.nombre));
  const contenidas = otras.filter((r) => r.contenida || r.pr);
  const conTrabajo = otras.filter((r) => !r.contenida && !r.pr);
  if (contenidas.length) lineas.push(`Ramas ya fusionadas o contenidas en ${BASE} (las borra Benjamin, ver Para Benjamin): ${contenidas.length} (${contenidas.map((r) => `${r.nombre}${r.pr ? ` #${r.pr}` : ''}`).join(', ')})`);
  if (conTrabajo.length) lineas.push(`Ramas con trabajo sin fusionar (nunca se fusionan ni se borran solas): ${conTrabajo.length} (${conTrabajo.map((r) => `${r.nombre} ${fechaUTC(r.fecha).slice(0, 10)}`).join(', ')})`);
  // el release: lo que el loop fusionó en dev y la web (master) todavía no muestra; promoverlo es de Benjamin
  if (release !== null) lineas.push(release ? `Release: ${RELEASE} va ${release} merge(s) detrás de ${BASE}; la web publica ${RELEASE} y la promoción (PR ${BASE} → ${RELEASE}) es de Benjamin` : `Release: ${RELEASE} al día con ${BASE}`);

  // issues: los pedidos de Benjamin los toma --reclamar; aquí va lo que la sesión atiende antes de construir: cerrar lo
  // que una persona ya hizo y abrir el issue de un pedido nuevo de Para Benjamin (ISSUES.md). Los ajenos, solo contados
  const protocolo = `${DIR_SKILL.join('/')}/ISSUES.md`;
  if (typeof issues === 'string') lineas.push(lineaSinIssues(issues));
  else if (issues) {
    lineas.push(...lineasIssues(issues));
    for (const x of issues.clas.cerrar) accion(`verificar el issue ${issues.repo ?? ''}#${x.numero} «${corta(x.titulo, 70)}»: ya no tiene loop:necesita-humano; comprobar lo pedido, comentar y cerrarlo (y quitarlo de Para Benjamin), o volver a ponerle la etiqueta diciendo qué falta (${protocolo})`);
    if (issues.humano) accion(`abrir el issue del pedido ${issues.humano.n} de Para Benjamin («${corta(issues.humano.titulo, 60)}»), con loop:necesita-humano y el cuerpo empezando por <!-- loop humano:${issues.humano.id} -->: uno por iteración (${protocolo})`);
  }

  // lo que va antes que todo y lo que solo puede hacer Benjamin
  const altas = doc.mantenimiento.filter((p) => p.alta);
  if (altas.length) accion(`${altas.length} pendiente(s) Alta en Mantenimiento: van antes que todo (${altas.map((p) => p.n).join(', ')})`);
  // lo que la skill pide y no frena nada si se salta, y el rebanado fino de un ítem
  lineas.push(...cumplimiento(doc));
  lineas.push(`Mantenimiento: ${PRIORIDADES.map((pr) => `${doc.mantenimiento.filter((p) => p.prioridad === pr).length} ${pr}`).join(', ')}`);
  lineas.push(`Para Benjamin (${doc.benjamin.length}): ${doc.benjamin.map((b) => `${b.n}. ${corta(b.texto.replace(/\*\*/g, '').split('. ')[0], 70)}`).join(' · ') || 'nada'}`);
  // el alcance de lo que el loop viene haciendo y de lo que le queda: lo que la directiva pide ampliar
  const recientes = doc.hoja.filter((i) => i.hecho && i.puntaje).sort((x, y) => y.pr - x.pr).slice(0, 20);
  const pend = doc.hoja.filter((i) => !i.hecho);
  if (recientes.length) lineas.push(`Alcance: de los últimos ${recientes.length} ítems hechos, ${recientes.filter((i) => i.puntaje.a === 1).length} fueron de alcance 1 (un nicho); de los ${pend.length} pendientes, ${pend.filter((i) => i.puntaje?.a >= 2).length} son de alcance 2 o 3`);
  const kb = (t) => Math.round(Buffer.byteLength(t) / 1024);
  const bit = texto.indexOf('\n## Bitácora');
  if (texto) lineas.push(`IMPROVEMENTS.md: ${kb(texto)} KB (bitácora ${bit >= 0 ? kb(texto.slice(bit)) : 0} KB); se lee por secciones (la skill dice cuáles), no entero`);
  lineas.push(acciones ? `--salud: ${acciones} acción(es)` : '--salud: sin acciones');
  return { lineas, acciones };
}

/** Reúne los datos de --salud (git y, salvo --sin-red, los issues con gh y los PR cerrados de la API pública) y los
    imprime. `issuesFn` lee los issues (estadoIssues; las pruebas lo cambian). */
export async function salud({ sinRed = false, repo = root, fetchFn = globalThis.fetch, print = console.log, ahora = Date.now(), issuesFn = (o) => estadoIssues(o) } = {}) {
  if (!sinRed) {
    const f = fetchOrigin(repo, ['+refs/heads/*:refs/remotes/origin/*']);
    if (f.status !== 0) {
      print(`Sin acceso a origin: ${primera(f.stderr)}`);
      return 5;
    }
  }
  const show = deRef(repo, `origin/${BASE}`);
  if (show.status !== 0) {
    print(`Sin origin/${BASE}: ${primera(show.stderr)}`);
    return 5;
  }
  // --first-parent: una fusión es un commit de dev, no los commits de la rama que trajo (fechados antes)
  const merges = git(repo, ['log', '--first-parent', `origin/${BASE}`, '--format=%ct%x09%s'])
    .stdout.split('\n')
    .filter(Boolean)
    .map((l) => ({ fecha: +l.split('\t')[0] * 1000, titulo: l.split('\t')[1] }));
  const arbol = git(repo, ['rev-parse', `origin/${BASE}^{tree}`]).stdout.trim();
  const atraso = git(repo, ['rev-list', '--count', '--first-parent', `origin/${RELEASE}..origin/${BASE}`]);
  const release = atraso.status === 0 ? +atraso.stdout.trim() : null;
  const ramas = git(repo, ['for-each-ref', '--format=%(refname:short)%09%(committerdate:unix)', 'refs/remotes/origin'])
    .stdout.split('\n')
    .filter(Boolean)
    .map((l) => l.split('\t'))
    .filter(([n]) => n.startsWith('origin/') && !['origin/HEAD', `origin/${BASE}`, `origin/${RELEASE}`].includes(n))
    .map(([n, t]) => {
      const nombre = n.slice('origin/'.length);
      // contenida: ya está en dev, también si se fusionó con squash (unirla no cambiaría el árbol)
      const contenida = !nombre.startsWith('loop/') && (git(repo, ['merge-base', '--is-ancestor', n, `origin/${BASE}`]).status === 0 || git(repo, ['merge-tree', '--write-tree', `origin/${BASE}`, n]).stdout.split('\n')[0] === arbol);
      return { nombre, fecha: +t * 1000, contenida };
    });
  const doc = parse(show.texto, { archivo: show.archivo, hoja: show.hoja });
  // de quién es el reclamo de cada loop/N todavía sin fusionar (las fusionadas son cientos y no lo necesitan)
  const M = Math.max(0, ...doc.bitacora.filter((e) => e.n !== null).map((e) => e.n));
  for (const r of ramas) if (/^loop\/\d+$/.test(r.nombre) && +r.nombre.slice(5) > M) r.reclamo = reclamoDe(repo, `origin/${r.nombre}`);
  const relevos = git(repo, ['log', `origin/${BASE}`, '-E', '--grep=^Iteración [0-9]+: relevo ', '--format=%ct%x09%s'])
    .stdout.split('\n')
    .filter(Boolean)
    .map((l) => relevoDeAsunto(l.slice(l.indexOf('\t') + 1), l.split('\t')[0]))
    .filter(Boolean);
  let issues = '--sin-red';
  if (!sinRed) {
    // los mismos grupos que --issues y --reclamar, de gh: nunca lanza
    const e = issuesFn({ repo, doc, ahora });
    issues = e.motivo ?? e;
    const or = ownerRepo(git(repo, ['remote', 'get-url', 'origin']).stdout.trim());
    const api = async (ruta) => {
      const r = await fetchFn(`https://api.github.com/repos/${or.owner}/${or.repo}/${ruta}`, { signal: AbortSignal.timeout(10000), headers: { accept: 'application/vnd.github+json' } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    };
    if (or) {
      // una rama fusionada con squash no es antecesora de dev: la delata su PR fusionado
      try {
        const puntas = new Map(ramas.map((r) => [r.nombre, r]));
        const shas = git(repo, ['for-each-ref', '--format=%(refname:short)%09%(objectname)', 'refs/remotes/origin']).stdout.split('\n');
        const sha = new Map(shas.filter(Boolean).map((l) => [l.split('\t')[0].slice('origin/'.length), l.split('\t')[1]]));
        for (const pr of await api('pulls?state=closed&per_page=100')) {
          const r = puntas.get(pr.head?.ref);
          if (r && pr.merged_at && pr.head.sha === sha.get(r.nombre)) r.pr = pr.number;
        }
      } catch {
        /* sin la lista de PRs queda la comprobación de git */
      }
    }
  }
  const { lineas, acciones } = diagnostico({ ahora, doc, texto: show.texto, merges, ramas, relevos, issues, superficial: esSuperficial(repo), release });
  for (const l of lineas) print(l);
  return acciones ? 3 : 0;
}

/* ---------------------------------------------------------------- limpiar */

/** Las ramas loop/K de iteraciones que ya están en la bitácora de origin/dev (K ≤ la última): su trabajo ya
    entró por su PR. Sin --borrar las lista; con --borrar las borra de origin en un solo push. No toca la loop/N
    que toca (puede estar en curso), las conservadas de un relevo (loop/K-vencida-…) ni ninguna otra rama.
    En la nube el proxy niega el push --delete: es para Benjamin, desde su PC. Devuelve el código de salida. */
export async function limpiar({ borrar = false, repo = root, print = console.log } = {}) {
  const f = fetchOrigin(repo, [REF_BASE, '+refs/heads/loop/*:refs/remotes/origin/loop/*']);
  if (f.status !== 0) {
    print(`Sin acceso a origin: ${primera(f.stderr)}`);
    return 5;
  }
  const show = deRef(repo, `origin/${BASE}`);
  if (show.status !== 0) {
    print(`ERROR: no se pudo leer IMPROVEMENTS.md de origin/${BASE} (${primera(show.stderr)})`);
    return 1;
  }
  const M = Math.max(0, ...parse(show.texto, { archivo: show.archivo }).bitacora.filter((e) => e.n !== null).map((e) => e.n));
  const ks = git(repo, ['for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin/loop/'])
    .stdout.split('\n')
    .map((r) => /^origin\/loop\/(\d+)$/.exec(r))
    .filter((m) => m && +m[1] <= M)
    .map((m) => +m[1])
    .sort((a, b) => a - b);
  if (!ks.length) {
    print(`Nada que limpiar: ninguna rama loop/K de una iteración ya fusionada (la última es la ${M})`);
    return 0;
  }
  print(`Ramas loop/K de iteraciones ya fusionadas: ${ks.length} (loop/${tramos(ks)})`);
  if (!borrar) {
    print('Para borrarlas de origin en un solo push: node tools/loop.mjs --limpiar --borrar');
    return 0;
  }
  const p = git(repo, ['push', '-q', 'origin', '--delete', ...ks.map((k) => `loop/${k}`)]);
  if (p.status !== 0) {
    print(`No se pudieron borrar (${primera(p.stderr)}): en una sesión cloud el proxy niega el push --delete; desde un PC con permiso de escritura sí`);
    return 5;
  }
  print(`Borradas de origin: ${ks.length} ramas loop/K`);
  return 0;
}

/* ------------------------------------------------------------------ rotar */

const CABECERA_ARCHIVO = `# Bitácora del loop: entradas anteriores

Las entradas de la bitácora de \`IMPROVEMENTS.md\` que ya no van allí, en orden: \`node tools/loop.mjs --rotar\`
deja en ese archivo las más recientes y trae aquí el resto. Es historia: no se edita, y una entrada nueva va
siempre al final de \`IMPROVEMENTS.md\`. \`--siguiente\`, \`--check\`, \`--reclamar\` y \`--salud\` leen las dos
bitácoras juntas (la rotación de los subtipos de mantenimiento, la numeración y las marcas del protocolo).

## Bitácora
`;
const AVISO_ROTADA = `Las entradas anteriores están en [\`${ARCHIVO_BITACORA}\`](${ARCHIVO_BITACORA}) (las lleva \`node tools/loop.mjs --rotar\`); el loop lee las dos.`;

/** Deja las últimas `deja` entradas de la bitácora en IMPROVEMENTS.md y agrega las anteriores al final de
    docs/BITACORA.md (`archivo`, o uno nuevo). Pura: devuelve {texto, archivo, cuantas, primera, ultima} (los
    dos textos nuevos y las entradas movidas) o null si no hay nada que rotar. Lanza LoopError si
    IMPROVEMENTS.md no tiene «## Bitácora». */
export function rotar(texto, archivo = null, deja = ROTAR_DEJA) {
  const lineas = texto.split('\n');
  const ini = lineas.findIndex((l) => /^## Bitácora\s*$/.test(l));
  if (ini < 0) throw new LoopError('IMPROVEMENTS.md sin «## Bitácora»', 1);
  let fin = lineas.findIndex((l, i) => i > ini && l.startsWith('## '));
  if (fin < 0) fin = lineas.length;
  const cab = [];
  for (let i = ini + 1; i < fin; i++) if (RE_ENTRADA.test(lineas[i])) cab.push(i);
  if (cab.length <= deja) return null;
  const corte = cab[cab.length - deja];
  const sinBlancos = (ls) => {
    const o = [...ls];
    while (o.length && !o[0].trim()) o.shift();
    while (o.length && !o[o.length - 1].trim()) o.pop();
    return o;
  };
  const movidas = sinBlancos(lineas.slice(cab[0], corte));
  // lo que hay entre «## Bitácora» y la primera entrada se queda, con el aviso una sola vez
  const intro = sinBlancos(lineas.slice(ini + 1, cab[0]));
  if (!intro.some((l) => l.includes(ARCHIVO_BITACORA))) intro.push(...(intro.length ? [''] : []), AVISO_ROTADA);
  const titulos = movidas.filter((l) => RE_ENTRADA.test(l)).map((l) => l.slice(4));
  return {
    texto: [...lineas.slice(0, ini + 1), '', ...intro, '', ...lineas.slice(corte)].join('\n'),
    archivo: `${(archivo ?? CABECERA_ARCHIVO).replace(/\s+$/, '')}\n\n${movidas.join('\n')}\n`,
    cuantas: titulos.length,
    primera: titulos[0],
    ultima: titulos[titulos.length - 1],
  };
}

const CABECERA_HOJA = `# Hoja de ruta: ítems hechos

Los ítems de la hoja de ruta de \`IMPROVEMENTS.md\` que ya se hicieron, en orden de número: \`node tools/loop.mjs
--rotar\` los trae aquí (allá quedan los pendientes, que son lo que lee cada iteración). Es historia: no se
edita, y un ítem nuevo va siempre a \`IMPROVEMENTS.md\`, con el número que dice \`node tools/loop.mjs --siguiente\`.
\`--siguiente\`, \`--check\`, \`--reclamar\` y \`--salud\` leen las dos hojas juntas (la numeración, los
«hecho en #K» y los «[parte del ítem K]»).

## Hoja de ruta
`;
const AVISO_HOJA = `Los ítems hechos están en [\`${ARCHIVO_HOJA}\`](${ARCHIVO_HOJA}) (los lleva \`node tools/loop.mjs --rotar\`); el loop lee las dos hojas, y un ítem nuevo lleva el número que dice \`--siguiente\`.`;

/** Los bloques de ítems de la sección «## Hoja de ruta» de un texto: [{n, hecho, lineas}] con sus líneas de
    continuación, y los índices de línea que ocupan. */
function bloquesHoja(lineas) {
  const ini = lineas.findIndex((l) => /^## Hoja de ruta\s*$/.test(l));
  if (ini < 0) return null;
  let fin = lineas.findIndex((l, i) => i > ini && l.startsWith('## '));
  if (fin < 0) fin = lineas.length;
  const bloques = [];
  for (let i = ini + 1; i < fin; i++) {
    const m = RE_HOJA.exec(lineas[i]);
    if (!m) continue;
    let j = i + 1;
    while (j < fin && /^\s+\S/.test(lineas[j])) j++;
    bloques.push({ n: +m[1], hecho: !!m[2], desde: i, hasta: j, lineas: lineas.slice(i, j) });
    i = j - 1;
  }
  return { ini, fin, bloques };
}

/** Lleva los ítems hechos de la hoja de ruta de IMPROVEMENTS.md a docs/HOJA.md (`hoja`, o uno nuevo), en orden de
    número junto con los que ya estaban, y deja en IMPROVEMENTS.md los pendientes y el aviso. Pura: devuelve
    {texto, hoja, cuantos, primero, ultimo} o null si no hay ítems hechos que llevar. Lanza LoopError si
    IMPROVEMENTS.md no tiene «## Hoja de ruta». */
export function rotarHoja(texto, hoja = null) {
  const lineas = texto.split('\n');
  const b = bloquesHoja(lineas);
  if (!b) throw new LoopError('IMPROVEMENTS.md sin «## Hoja de ruta»', 1);
  const hechos = b.bloques.filter((x) => x.hecho);
  if (!hechos.length) return null;
  const fuera = new Set(hechos.flatMap((x) => Array.from({ length: x.hasta - x.desde }, (_, k) => x.desde + k)));
  const quedan = lineas.filter((_, i) => !fuera.has(i));
  // el aviso, una vez, antes del primer ítem (se mira solo la sección: la cabecera del archivo también enlaza
  // docs/HOJA.md)
  if (!lineas.slice(b.ini, b.fin).some((l) => l.includes(`](${ARCHIVO_HOJA})`))) {
    const q = bloquesHoja(quedan);
    const antes = q.bloques.length ? q.bloques[0].desde : q.fin;
    let k = antes;
    while (k > q.ini + 1 && !quedan[k - 1].trim()) k--;
    quedan.splice(k, antes - k, '', AVISO_HOJA, '');
  }
  const base = (hoja ?? CABECERA_HOJA).replace(/\s+$/, '');
  const ls = base.split('\n');
  const v = bloquesHoja(ls) ?? { ini: ls.length, fin: ls.length, bloques: [] };
  const todos = [...v.bloques, ...hechos].sort((x, y) => x.n - y.n);
  const cabeza = ls.slice(0, v.bloques.length ? v.bloques[0].desde : v.fin);
  while (cabeza.length && !cabeza[cabeza.length - 1].trim()) cabeza.pop();
  const cola = ls.slice(v.fin);
  return {
    texto: quedan.join('\n').replace(/\n{3,}/g, '\n\n'),
    hoja: `${[...cabeza, '', ...todos.flatMap((x) => x.lineas), ...(cola.length ? ['', ...cola] : [])].join('\n')}\n`,
    cuantos: hechos.length,
    primero: hechos[0].n,
    ultimo: hechos[hechos.length - 1].n,
  };
}

/* --------------------------------------------------------------- frontera */

/** Dónde vive la frontera: tools/frontera.py es la copia vendorizada (la misma en cada proyecto de Benjamin, no se
    edita aquí) y tools/frontera.json, lo propio de este repo. */
export const FRONTERA = { script: 'tools/frontera.py', config: 'tools/frontera.json' };

/** La frontera anti-Goodhart: que la puerta siga siendo la de ayer. Juzga con tools/frontera.py lo que se va a
    publicar, merge-base(origin/dev, HEAD)..HEAD, y lo marca si borra o debilita pruebas, afloja un umbral o toca la
    puerta sin una línea `Frontera: <motivo>` en un commit (un umbral, ni declarado). Dos decisiones:
    - Con cambios sin commitear también los juzga (un commit temporal fuera de toda rama, en un worktree sin
      checkout): la puerta del paso 3 corre antes del commit del paso 5, y en el 5.2 «solo cambió IMPROVEMENTS.md»
      no la repite; sin esto, lo que se publica no lo habría juzgado nunca.
    - Juzga con las reglas de origin/dev (su frontera.py y su frontera.json) si las tiene: un cambio que afloja la
      frontera no se juzga con la frontera aflojada.
    Devuelve 0 (en verde), 1 (rota) o 2 (no evaluada: sin python3, sin origin/dev o sin la frontera), como la
    puerta: no evaluada es rojo, nunca un paso que se salta. `python` se inyecta en las pruebas. */
export function frontera({ repo = root, python = 'python3', print = console.log } = {}) {
  const base = `origin/${BASE}`;
  const noEvaluada = (motivo) => {
    print(`Frontera no evaluada: ${motivo}`);
    return 2;
  };
  if (git(repo, ['rev-parse', '--verify', '-q', `${base}^{commit}`]).status !== 0) return noEvaluada(`sin ${base} (git fetch origin ${REF_BASE})`);
  const version = spawnSync(python, ['--version'], { encoding: 'utf8' });
  if (version.error || version.status !== 0) return noEvaluada(`sin ${python}, que corre ${FRONTERA.script}: hay que instalarlo, la frontera no se salta`);
  const tmp = mkdtempSync(join(tmpdir(), 'frontera-'));
  let arbol = null;
  try {
    let script = join(repo, FRONTERA.script);
    let config = join(repo, FRONTERA.config);
    let reglas = 'las del árbol (origin/dev todavía no tiene la frontera)';
    const py = git(repo, ['show', `${base}:${FRONTERA.script}`]);
    const cfg = git(repo, ['show', `${base}:${FRONTERA.config}`]);
    if (py.status === 0 && cfg.status === 0) {
      writeFileSync((script = join(tmp, 'frontera.py')), py.stdout);
      writeFileSync((config = join(tmp, 'frontera.json')), cfg.stdout);
      reglas = `las de ${base}`;
    } else if (!existsSync(script) || !existsSync(config)) return noEvaluada(`sin ${FRONTERA.script} o ${FRONTERA.config}`);
    let dir = repo;
    const sucio = git(repo, ['status', '--porcelain', '--untracked-files=all']).stdout.trim().split('\n').filter(Boolean).length;
    if (sucio) {
      // el árbol de trabajo entero (lo que .gitignore deja) en un índice aparte, sin tocar el de la sesión; el
      // mensaje no empieza por «Frontera:», que lo contaría como declaración
      const indice = { GIT_INDEX_FILE: join(tmp, 'index') };
      const autor = { GIT_AUTHOR_NAME: 'frontera', GIT_AUTHOR_EMAIL: 'frontera@local', GIT_COMMITTER_NAME: 'frontera', GIT_COMMITTER_EMAIL: 'frontera@local' };
      const pasos = [['read-tree', 'HEAD'], ['add', '-A']];
      for (const args of pasos) {
        const r = git(repo, args, indice);
        if (r.status !== 0) return noEvaluada(`git ${args.join(' ')} sobre lo sin commitear: ${primera(r.stderr)}`);
      }
      const tree = git(repo, ['write-tree'], indice);
      const commit = tree.status === 0 ? git(repo, ['commit-tree', tree.stdout.trim(), '-p', 'HEAD', '-m', 'Lo sin commitear, juntado para juzgarlo'], autor) : tree;
      if (commit.status !== 0) return noEvaluada(`no se pudo juntar lo sin commitear: ${primera(commit.stderr)}`);
      dir = join(tmp, 'arbol');
      const wt = git(repo, ['worktree', 'add', '--no-checkout', '--detach', dir, commit.stdout.trim()]);
      if (wt.status !== 0) return noEvaluada(`git worktree add: ${primera(wt.stderr)}`);
      arbol = dir;
    }
    print(`Frontera: reglas ${reglas}; juzga ${base}...HEAD${sucio ? ` y ${sucio} archivo(s) sin commitear` : ''}`);
    const r = spawnSync(python, [script, '-C', dir, '--config', config, '--base', base], { encoding: 'utf8' });
    if (r.stdout) print(r.stdout.trimEnd());
    if (r.status === 0 || r.status === 1) return r.status;
    return noEvaluada(primera(r.stderr || r.error?.message));
  } finally {
    if (arbol) {
      git(repo, ['worktree', 'remove', '--force', arbol]);
      git(repo, ['worktree', 'prune']);
    }
    rmSync(tmp, { recursive: true, force: true });
  }
}

/* ------------------------------------------------------------------ skills */

/** Dónde está el catálogo de skillsf99: SKILLSF99 (lo exporta la rotación de turnos), la caché de elegir.py
    (${XDG_CACHE_HOME:-~/.cache}/skillsf99/skillsf99, como la busca él) o un clon hermano del repo; el primero que
    trae el buscador y su índice. */
export function catalogoSkills({ env = process.env, repo = root, home = homedir() } = {}) {
  const candidatos = [env.SKILLSF99, join(env.XDG_CACHE_HOME || join(home, '.cache'), ...SKILLSF99.cache), join(repo, '..', 'skillsf99')].filter(Boolean);
  for (const c of candidatos) if (existsSync(join(c, SKILLSF99.script)) && existsSync(join(c, SKILLSF99.indice))) return resolve(c);
  return null;
}

/** --skills: las skills del catálogo de skillsf99 para las palabras del ítem o del pendiente, con el buscador del
    catálogo (elegir.py, en modo aislado: solo su biblioteca) y una consulta de control que tiene que dar resultados.
    Imprime las candidatas (las que el repo ya tiene van marcadas) y la forma de la viñeta «- Skills:». Devuelve el
    código de salida: 0 con candidatas, 1 ninguna (con el control en verde), 5 sin catálogo o sin comprobar. */
export function buscarSkills(palabras, { repo = root, env = process.env, home = homedir(), python = 'python3', print = console.log, timeoutMs = 60000 } = {}) {
  // sin comillas: la consulta va entre comillas en la bitácora
  const consulta = palabras.join(' ').replace(/"/g, '').replace(/\s+/g, ' ').trim();
  if (!consulta) throw new LoopError('--skills necesita palabras del ítem o del pendiente (de 2 a 4 rinden más), en inglés o en español', 2);
  // una palabra con «-» delante, elegir.py la tomaría por una opción (y su error, por un catálogo que no está)
  const opcion = consulta.split(' ').find((w) => w.startsWith('-'));
  if (opcion) throw new LoopError(`--skills: «${opcion}» no es una palabra de búsqueda (empieza con «-»)`, 2);
  if (!terminosSkills(consulta).length) throw new LoopError(`--skills: en «${consulta}» no hay ninguna palabra que el buscador use (de dos letras o más, sin acentos raros, que no sea «de», «la», «the»…): no diría si el catálogo tiene`, 2);
  // de un error de Python, la última línea (la excepción), no la primera («Traceback …»)
  const detalle = (err) => {
    const l = (err || '').split('\n').map((x) => x.trim()).filter(Boolean);
    return l.length ? `: ${l[l.length - 1]}` : '';
  };
  const sin = (motivo) => {
    print(`Sin comprobar: ${motivo}`);
    print(`Bitácora: - Skills: no aplica: sin el catálogo de skillsf99 (${motivo})`);
    return 5;
  };
  const cat = catalogoSkills({ env, repo, home });
  if (!cat) return sin(`no está en SKILLSF99, \${XDG_CACHE_HOME:-~/.cache}/${SKILLSF99.cache.join('/')} ni ../skillsf99; en la nube, add_repo ${SKILLSF99.repo} y SKILLSF99 con la ruta de su clon`);
  const elegir = (args) => spawnSync(python, ['-I', join(cat, SKILLSF99.script), '--repo', cat, 'buscar', ...args, '--proyecto', repo], { encoding: 'utf8', timeout: timeoutMs });
  const control = elegir([CONTROL_SKILLS, '-n', '1']);
  if (control.error || control.status !== 0 || !control.stdout.trim()) return sin(`la consulta de control («${CONTROL_SKILLS}») no dio resultados (${control.error?.code ?? `salió ${control.status}`}${detalle(control.stderr)})`);
  const r = elegir([...consulta.split(' '), '-n', '8']);
  const commit = git(cat, ['rev-parse', '--short=7', 'HEAD']).stdout.trim();
  const donde = `${cat}${commit ? ` en ${commit}` : ''}`;
  if (r.status === 0 && r.stdout.trim()) {
    print(`Catálogo de skillsf99 (${donde}) para «${consulta}»:`);
    print(r.stdout.trimEnd());
    print(`Leer la que calza, entera: ${join(cat, 'skills', '<nombre>', 'SKILL.md')} (la marcada «[ya está en el proyecto]», la del repo)`);
    print(`Bitácora: - Skills: "${consulta}" → ${SKILLSF99.repo}@<skill>, consultada (<qué se tomó>), o "${consulta}" → descartadas: ${SKILLSF99.repo}@<skill> (<por qué no calza>); la que el repo ya tiene se lee por su ruta del repo`);
    return 0;
  }
  if (r.status === 1 && /Ninguna skill coincide/.test(r.stdout)) {
    print(`Ninguna en el catálogo de skillsf99 (${donde}) para «${consulta}»; la consulta de control («${CONTROL_SKILLS}») sí dio. Afuera, find-skills (CONSTRUIR.md), si hay red.`);
    print(`Bitácora: - Skills: "${consulta}" → ninguna en el catálogo de skillsf99 (<lo que dio find-skills, o por qué no se buscó afuera>)`);
    return 1;
  }
  return sin(`elegir.py salió ${r.error?.code ?? r.status}${detalle(r.stderr)}`);
}

/* --------------------------------------------------------------------- CLI */

function opciones(argv) {
  const o = { modo: null, json: false, relevo: false, borrar: false, sinRed: false, sinSuites: false, horas: RECLAMO_H, repo: root, archivo: null, ref: null, entrada: null, help: false, palabras: [] };
  const valor = (i, flag) => {
    if (i + 1 >= argv.length) throw new LoopError(`${flag} necesita un valor`, 1);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (['--siguiente', '--check', '--reclamar', '--publicado', '--salud', '--issues', '--rotar', '--limpiar', '--frontera'].includes(a)) o.modo = a.slice(2);
    else if (a === '--json') o.json = true;
    else if (a === '--relevo') o.relevo = true;
    else if (a === '--borrar') o.borrar = true;
    else if (a === '--sin-red') o.sinRed = true;
    else if (a === '--sin-suites') o.sinSuites = true;
    else if (a === '--horas') o.horas = Number(valor(i++, a));
    else if (a === '--repo') o.repo = resolve(valor(i++, a));
    else if (a === '--archivo') o.archivo = resolve(valor(i++, a));
    else if (a === '--ref') o.ref = valor(i++, a);
    else if (a === '--entrada') o.entrada = valor(i++, a);
    else if (a === '--help' || a === '-h') o.help = true;
    else if (a === '--skills') {
      // las palabras de la búsqueda: todo lo que sigue hasta el próximo flag
      o.modo = 'skills';
      while (i + 1 < argv.length && !argv[i + 1].startsWith('--')) o.palabras.push(argv[++i]);
    } else throw new LoopError(`opción desconocida: ${a} (node tools/loop.mjs --help)`, 1);
  }
  if (!(o.horas > 0)) throw new LoopError('--horas necesita un número de horas mayor que 0', 1);
  return o;
}

/** El IMPROVEMENTS.md que se lee y su bitácora vieja: los del árbol de trabajo, los de un ref (--ref) o los de
    un archivo (--archivo, con el docs/BITACORA.md de su carpeta, si lo hay). */
function textoDe(o) {
  if (o.archivo) return { texto: readFileSync(o.archivo, 'utf8'), archivo: leer(join(dirname(o.archivo), ARCHIVO_BITACORA)), hoja: leer(join(dirname(o.archivo), ARCHIVO_HOJA)) };
  if (o.ref) {
    const r = deRef(o.repo, o.ref);
    if (r.status !== 0) throw new LoopError(`no se pudo leer ${o.ref}:IMPROVEMENTS.md (${primera(r.stderr)})`, 1);
    return { texto: r.texto, archivo: r.archivo, hoja: r.hoja };
  }
  return { texto: readFileSync(join(root, 'IMPROVEMENTS.md'), 'utf8'), archivo: leer(join(root, ARCHIVO_BITACORA)), hoja: leer(join(root, ARCHIVO_HOJA)) };
}

/** El fetch de Node no mira HTTPS_PROXY por sí solo: en una sesión cloud (proxy obligatorio) los modos
    que salen a la red se relanzan con NODE_USE_ENV_PROXY=1; en un PC sin proxy no cambia nada. */
function conProxy(argv, o) {
  const red = ['publicado', 'limpiar'].includes(o.modo) || (['reclamar', 'salud'].includes(o.modo) && !o.sinRed);
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  if (!red || !proxy || process.env.NODE_USE_ENV_PROXY) return null;
  const r = spawnSync(process.execPath, ['--disable-warning=UNDICI-EHPA', fileURLToPath(import.meta.url), ...argv], {
    stdio: 'inherit',
    env: { ...process.env, NODE_USE_ENV_PROXY: '1' },
  });
  return r.status ?? 1;
}

async function main(argv) {
  const o = opciones(argv);
  if (o.help || !o.modo) {
    console.log(USO);
    return o.help ? 0 : 1;
  }
  const relanzado = conProxy(argv, o);
  if (relanzado !== null) return relanzado;
  if (o.modo === 'siguiente') {
    const { texto, archivo, hoja } = textoDe(o);
    const s = siguiente(texto, { archivo, hoja });
    if (o.json) {
      const { ultima, ...json } = s;
      console.log(JSON.stringify(json, null, 2));
    } else console.log(textoSiguiente(s));
    return 0;
  }
  if (o.modo === 'check') {
    const { texto, archivo, hoja } = textoDe(o);
    // las suites solo del árbol de trabajo: otro archivo u otro ref no son el código que se cuenta
    const suites = o.sinSuites || o.archivo || o.ref || process.env.GB_SIN_SUITES === '1' ? null : contarSuites();
    const r = check(texto, { archivo, hoja, suites });
    console.log(r.salida);
    return r.errores ? 1 : 0;
  }
  if (o.modo === 'rotar') {
    const ruta = join(o.repo, ARCHIVO_BITACORA);
    const rutaHoja = join(o.repo, ARCHIVO_HOJA);
    const mejoras = join(o.repo, 'IMPROVEMENTS.md');
    const r = rotar(readFileSync(mejoras, 'utf8'), leer(ruta));
    if (r) {
      mkdirSync(dirname(ruta), { recursive: true });
      writeFileSync(ruta, r.archivo);
      writeFileSync(mejoras, r.texto);
      console.log(`Rotadas ${r.cuantas} entradas a ${ARCHIVO_BITACORA} (de «${r.primera}» a «${r.ultima}»); quedan ${ROTAR_DEJA} en IMPROVEMENTS.md`);
    }
    const h = rotarHoja(readFileSync(mejoras, 'utf8'), leer(rutaHoja));
    if (h) {
      mkdirSync(dirname(rutaHoja), { recursive: true });
      writeFileSync(rutaHoja, h.hoja);
      writeFileSync(mejoras, h.texto);
      console.log(`Llevados ${h.cuantos} ítems hechos a ${ARCHIVO_HOJA} (del ${h.primero} al ${h.ultimo}); en IMPROVEMENTS.md quedan los pendientes`);
    }
    if (!r && !h) console.log(`Nada que rotar: la bitácora de IMPROVEMENTS.md tiene ${ROTAR_DEJA} entradas o menos y su hoja de ruta, ningún ítem hecho`);
    return 0;
  }
  if (o.modo === 'issues') {
    // --entrada: el JSON de search/issues (o una lista) de un archivo, o de stdin con «-»: sin gh ni red
    const entrada = o.entrada === null ? null : readFileSync(o.entrada === '-' ? 0 : resolve(o.entrada), 'utf8');
    let doc = null;
    try {
      const { texto, archivo, hoja } = textoDe(o);
      doc = parse(texto, { archivo, hoja });
    } catch {
      /* sin IMPROVEMENTS.md no hay cola humana que mirar */
    }
    const e = estadoIssues({ repo: o.repo, entrada, doc });
    if (o.json) console.log(JSON.stringify(e, null, 2));
    else console.log((e.motivo ? [lineaSinIssues(e.motivo)] : lineasIssues(e)).join('\n'));
    return 0;
  }
  if (o.modo === 'reclamar') return reclamar({ relevo: o.relevo, sinRed: o.sinRed, horas: o.horas, repo: o.repo });
  if (o.modo === 'salud') return salud({ sinRed: o.sinRed, repo: o.repo });
  if (o.modo === 'limpiar') return limpiar({ borrar: o.borrar, repo: o.repo });
  if (o.modo === 'frontera') return frontera({ repo: o.repo });
  if (o.modo === 'skills') return buscarSkills(o.palabras, { repo: o.repo });
  const p = await publicado();
  console.log(p.linea);
  return p.codigo;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (codigo) => process.exit(codigo),
    (err) => {
      console.error(`ERROR: ${err.message}`);
      process.exit(err instanceof LoopError ? err.codigo : 1);
    },
  );
}
