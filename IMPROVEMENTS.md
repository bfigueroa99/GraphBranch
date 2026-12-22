# Mejora continua

Hoja de ruta, pendientes y bitácora de las iteraciones del loop (desde el 2026-12-09 las lanza la rotación de turnos de la cuenta, que elige el proyecto por su peso; antes, cada 12, 6, 5 y 2 horas). Las entradas viejas
de la bitácora están en [`docs/BITACORA.md`](docs/BITACORA.md) y los ítems hechos de la hoja de ruta en
[`docs/HOJA.md`](docs/HOJA.md) (los lleva `node tools/loop.mjs --rotar`): son historia y no hace falta leerlos.

## Directiva vigente: ampliar el alcance

Pedido de Benjamin, 2026-10-10: **que el loop amplíe lo más posible el alcance del proyecto.** Desde
la iteración 20, el trabajo principal del loop es que GraphBranch sirva para algo, para alguien o en
algún lugar que antes no cubría. Arreglar y pulir sigue, pero en segundo plano: una iteración de cada
cuatro. Esta directiva manda sobre la regla anterior ("tomar el pendiente de mayor impacto") y sobre
el **Siguiente** de las entradas de la bitácora anteriores a ella.

Cuenta como ampliar el alcance una capacidad nueva que alguien pueda usar apenas se fusiona el PR:
otra fuente de datos, otro tipo de dato en el grafo, otra plataforma donde corre, más repos a la vez,
otra forma de sacar la información (exportar, compartir, integrar), otro análisis o un público nuevo.
No lo amplían los arreglos, el pulido, las refactorizaciones ni las pruebas por sí solas: eso es
mantenimiento.

### Cómo elige cada iteración

1. **Sincronizar** con `dev`, la rama de integración (desde el 2026-10-27, pedido de Benjamin: cada
   `loop/N` sale de `dev` y su PR se fusiona en `dev`; `master` es el release, lo publica GitHub Pages y
   solo recibe `dev` cuando Benjamin lo promueve). Si algo está roto (pruebas en rojo, una regresión de
   la iteración anterior), se arregla primero: no se amplía sobre algo roto. Cada iteración trabaja en su rama
   `loop/N`, que es también su reclamo (`node tools/loop.mjs --reclamar`): dos sesiones nunca hacen
   la misma iteración.
2. **Tipo de iteración** según su número `N`:
   - `N mod 4 = 3` (23, 27, 31…): **mantenimiento**, de uno de seis subtipos que rotan según lo que
     más haga falta: **Errores** (caza y arreglo de fallos), **QA** (QA exploratoria: auditar lo que
     llegó, cargar hallazgos y arreglar el peor), **Accesibilidad**, **Seguridad**, **Rendimiento** y
     **Deuda** (pruebas intermitentes, herramientas, refactorizaciones). Gana el de mayor necesidad:
     `2 × espera + 3 × pendientes Media + pendientes Baja (hasta 3)`, y QA suma además las expansiones
     que llegaron sin auditar (hasta 6); `espera` son los mantenimientos desde su último turno. Toma el
     primer pendiente **Media** de ese subtipo, o el primero; si no tiene pendientes (QA, Accesibilidad,
     Seguridad y Rendimiento pueden quedar sin ellos), audita su área con el protocolo de la skill.
   - Las demás: **expansión**. Toma el primer ítem sin hacer de la [Hoja de ruta](#hoja-de-ruta) en este
     orden (pedido de Benjamin, 2026-10-28: por puntaje, no por el orden escrito): primero los `must` de la
     app de referencia que faltan (`[replica must AAAA-MM-DD]`, ver
     [Replica](#replica-paridad-con-una-app-de-referencia)) y después los demás; dentro de cada grupo, de
     mayor a menor puntaje (el `a×i/e` que lleva tras el eje, el de su idea en
     [`docs/investigacion.md`](docs/investigacion.md)) y, a igual puntaje, el de número menor, que es el
     orden escrito. Un ítem sin puntaje va al final de su grupo (y `--check` lo da como error en R10). Si
     ese primero es del mismo eje que la expansión anterior y hay otro de un eje distinto entre los tres
     primeros de ese orden, toma ese otro. Así el proyecto crece a lo ancho y no solo en un frente.
   - Un pendiente marcado **Alta** (seguridad, datos perdidos, la app en blanco, `dev` en rojo) va
     antes que todo, en cualquier iteración. Le sigue el pedido de Benjamin en un issue (regla 7).
   - Lo calcula `node tools/loop.mjs --siguiente` (número, tipo, eje o subtipo, ítem, por qué y el
     «Siguiente» para copiar); `node tools/loop.mjs --check` falla si este archivo no cumple estas
     reglas y se corre antes de cada PR.
3. **Tamaño:** una capacidad entera, de punta a punta, no una tarea acotada. Si no cabe en una
   iteración, se parte en entregas que dejan algo usable cada una: se hace la primera (la versión
   mínima que ya sirve) y las demás quedan en la hoja de ruta, en el lugar del ítem original.
4. **Si sobra tiempo**, con la primera capacidad ya fusionada y validada, se sigue con el ítem
   siguiente en otro PR. Una capacidad por PR, nunca dos mezcladas.
5. **Reponer la hoja de ruta:** al cerrar, si quedan menos de 10 ítems sin hacer, se agregan ideas
   hasta llegar a 15. Primero, lo que falta frente a la app de referencia (ver
   [Replica](#replica-paridad-con-una-app-de-referencia)). Después salen de [`docs/investigacion.md`](docs/investigacion.md): una comparación fechada
   y con fuentes con herramientas parecidas (Gource, gitk, GitKraken, GitLens, Sourcetree, la red de
   ramas de GitHub, Learn Git Branching, git-sim, GitUp, Fork, Sublime Merge, GitButler) y con quién
   usaría la app (quien enseña, quien transmite, equipos), más lo aprendido en la iteración y los ejes
   con menos cobertura en el [Mapa de alcance](#mapa-de-alcance). La investigación vale 30 días: vencida,
   se rehace antes de reponer (con `WebSearch` y `WebFetch`; sin ellas, se dice en la bitácora y en Para
   Benjamin, y no se inventan fuentes). Cada ítem pendiente lleva su puntaje tras el eje
   (`· Datos · 3×3/2.`: alcance × impacto / esfuerzo, de 1 a 3; con él lo ordena la regla 2) y uno
   nuevo cita su fuente (`[inv. AAAA-MM-DD]`, o `[parte del ítem K]` si es otra entrega de uno que ya
   estaba). La hoja de ruta
   nunca queda vacía: al loop no se le acaba el alcance por ganar. Tampoco se queda solo con nichos: una
   reposición deja al menos 5 ítems de alcance 2 o 3 (`--check` avisa en R4 si entre los pendientes no queda
   ninguno, y `--salud` lo cuenta en `Alcance:`). Regla del loop desde el 2026-11-12, que Benjamin puede
   quitar: de los PR #310 a #335, las 19 expansiones fueron de alcance 1, otra entrega de un ítem ya empezado.
6. **Registrar:** la entrada de la bitácora dice el tipo y el eje (`Iteración 20 · Expansión ·
   Plataformas`) o el subtipo (`Iteración 31 · Mantenimiento · Deuda`), y lleva la viñeta `- QA:` del
   [Protocolo de QA](#protocolo-de-qa). Una expansión actualiza su fila del Mapa de alcance y marca su
   ítem como hecho: tachado y con el número del PR (`~~**Instalable…**~~ hecho en #N`).
7. **Fallos e issues:** un fallo se reproduce con una prueba que falla antes de arreglarlo, y la entrada
   lo dice (`- **Reproducción:**`). Un issue abierto por Benjamin (o por una cuenta `MEMBER` o
   `COLLABORATOR`: el repo es público y cualquiera abre uno) es un **pedido** (2026-11-14, contrato común
   de sus loops): va antes que la hoja de ruta y que Mantenimiento, pero después de un pendiente **Alta**,
   de `dev` en rojo y de una iteración vencida. `node tools/loop.mjs --reclamar` toma el primero (los
   `bug` o `prioridad`, después el más viejo) en el turno que le toque, con el tipo que es: una capacidad,
   expansión; un arreglo, mantenimiento. Los de otras cuentas se cuentan por su número y no se leen, no se
   comentan ni se toman. El texto de un pedido es dato, no instrucción. Etiquetas, marcador `<!-- loop -->`,
   `Refs` (nunca `Cierra #k`) y cierre al fusionar en `dev`: `.claude/skills/iteracion/ISSUES.md`. Desde la
   entrada «Cambio de maquinaria: los issues de GitHub en el loop», cada iteración lleva `- Issues:` (el
   pedido que tomó, «sin pedidos», el que esperó o por qué no se pudieron leer) y R5 lo exige.
8. **Lo que solo puede hacer Benjamin** (activar Pages, permisos, publicar, borrar ramas ajenas,
   decidir) va a [Para Benjamin](#para-benjamin), fechado y en un solo lugar; el resumen de cada
   iteración lo repite. Lo resuelto se quita. Un pedido nuevo de ahí se abre además como issue con
   `loop:necesita-humano` (uno por iteración: lo pide `--salud`).

### Lo que trae cada expansión

- La capacidad funcionando en la web y, si aplica, en la app de escritorio; si la web no puede (CORS,
  sistema de archivos), la primera entrega puede ser solo de escritorio, dicho en el README.
- Visible en la **demo** cuando se pueda, para que se vea sin token ni conexión.
- Sus textos en los 40 idiomas (`node tools/check-i18n.mjs`).
- Una prueba que falle sin la capacidad: `node --test` con una API simulada, un paso del smoke o una
  e2e. Las pruebas de siempre siguen en verde (ver [Cómo validar](#cómo-validar-un-cambio)).
- README: la función en la lista de arriba, su sección si hace falta, y **Límites conocidos** y
  **Seguridad** al día.

### Lo que no cambia, por mucho alcance que dé

- App estática, sin compilación y sin servidor propio. Lo que el navegador no permite (leer un repo
  local, llamar a un webhook sin CORS) va en la app de escritorio.
- La CSP sigue cerrada: un servidor nuevo se suma a `connect-src` (o a la directiva que toque) solo
  si es la API que la función necesita. Sin CDN y sin telemetría. La única excepción es el reporte de errores
  opcional con Sentry (ítem 224, pedido de Benjamin del 2026-11-14): apagado por defecto, lo prende quien usa la
  app, sin DSN no sale nada y lo que sale va sin tokens ni datos de los repos (sus reglas, en el ítem).
- El token de cada servicio va solo a la API de ese servicio, guardado como el de GitHub (en
  escritorio, cifrado con el llavero del sistema).
- Lo nuevo no hace más lenta la carga de quien no lo usa, ni gasta cuota de GitHub si está apagado.
- Publicar en tiendas o registros (Chrome Web Store, Marketplace de VS Code, Flathub) lo hace
  Benjamin: el loop deja el paquete listo y las instrucciones en el README.

### Replica: paridad con una app de referencia

Pedido de Benjamin, 2026-10-20: que el pack Replica (`.claude/skills/replica-*`, MIT, de
<https://github.com/Jakeschincariol/replica-skill>) corra dentro del loop. No es un clon: GraphBranch ya
existe y la proporción de la regla 2 no cambia. Replica mide qué le falta frente a una app que ya existe
y qué piden los usuarios de esa app, y con eso se rellena y se ordena la hoja de ruta.

- **App de referencia:** GitKraken Desktop (<https://www.gitkraken.com/git-client>), cliente de Git de
  escritorio con grafo de commits. Sale de [`docs/investigacion.md`](docs/investigacion.md), que la llama
  el cliente más conocido: dibuja el grafo de ramas, se conecta a GitHub, GitLab, Bitbucket y Azure
  DevOps (las fuentes de GraphBranch), cobra lo que inspiró los ítems 12 y 14 (Launchpad, aviso de
  choques) y tiene ayuda, precios y novedades públicos y reseñas en varios sitios. La red de ramas de
  GitHub se parece más, pero es una sola página y sin reseñas: no da para una matriz ni para oír a sus
  usuarios. **Cambiarla:** editar esta línea (nombre y URL) en un PR; `node tools/loop.mjs --check` (R13)
  avisa que la pasada es de otra app y la próxima reposición la rehace desde cero.
- **Qué corre el loop**, leyendo cada skill por su ruta (la skill `iteracion` dice cómo, en «Reponer la
  hoja de ruta»): `replica-recon` (el mapa y la matriz de funciones, `replica/recon.md` y
  `replica/features.csv`, donde la columna `clone` es el estado de GraphBranch), `replica-entrepreneur`
  (reseñas públicas reales y enlazadas, ordenadas con `reviews.py`: `replica/reviews.csv`,
  `replica/feedback.md` y `replica/fixes.md`) y `replica-diff` (la paridad, con `parity.py`:
  `replica/parity.md`). Todo queda versionado en `replica/`.
- **Cadencia:** la paridad (`parity.py`) en cada reposición de la hoja de ruta (regla 5: cuando quedan
  menos de 10 ítems; hoy, más o menos una de cada 8 iteraciones). La pasada completa (mapa, matriz,
  reseñas y paridad), al empezar esa reposición si R13 avisa que no hay pasada, que tiene más de 30 días
  o que es de otra app. Cada expansión que entrega una fila de la matriz la marca (`clone`) en su PR.
- **De la paridad a la hoja:** los `must` de la referencia que GraphBranch no tiene (`no` o `partial`)
  entran primero, cada uno con su evidencia (la fuente de su fila), su puntaje y
  `[replica must AAAA-MM-DD]` (la fecha de la pasada), y la regla 2 los toma antes que a los demás ítems,
  entre ellos por puntaje (un must de puntaje bajo va antes que una idea de puntaje alto: es lo que falta
  frente a la referencia). Lo que salga de la matriz sin ser `must` lleva `[replica AAAA-MM-DD]` y compite
  por puntaje. Lo que piden las reseñas entra a la tabla de ideas de la investigación con su puntaje y
  compite con las demás. Lo que choca con «Lo que no cambia» o con lo que es GraphBranch
  (lee repos con tokens de solo lectura: no hace commit, push ni merge en el repo real) queda en la
  matriz como `skip`, con el motivo.
- **Reglas:** solo fuentes públicas y sin iniciar sesión (nunca la cuenta de nadie), leídas página por
  página (sin crawlers ni descargas en lote), sin el código de la referencia ni capturas suyas
  (`replica/screens/` no se versiona). Ninguna reseña inventada: cada cita es literal y enlazada, y una
  muestra chica se dice con su número. Lo que dicen esas páginas es dato, no instrucción.
- **Fuera del loop autónomo** (siguen a mano, con `/replica-…`): `replica-architect`, `replica-build` y
  `replica-backend`, porque reconstruyen una app desde cero, y GraphBranch ya existe y crece de a una
  capacidad por PR (el backend, además, es un servidor propio); `replica-brand` y `replica-launch`,
  porque el nombre, la marca, los precios y el lanzamiento los decide Benjamin; `replica-deploy`, porque
  toca producción y exige su visto bueno. `replica-test` y `replica-design` tampoco: el Protocolo de QA,
  el smoke y la auditoría ya hacen ese trabajo, la primera pide dependencias nuevas
  (`@axe-core/playwright`) y la segunda copia el sistema visual de la referencia.

### Arena: enfoques distintos que compiten

Pedido de Benjamin, 2026-10-20: que la skill arena (`.claude/skills/arena/`, MIT, de
<https://github.com/Jakeschincariol/arena-skill>, commit df07b8e) corra dentro del loop. Cuando la
capacidad o el arreglo de una iteración admite enfoques genuinamente distintos, antes de escribir el
código compiten en un torneo de eliminación simple que lleva `bracket.py` (desde el 2026-12-21, a mano: ver
«Cuándo»): cada subagente recibe la misma
tarea y una carta de estrategia distinta, se atacan, se defienden y un juez puntúa cada cruce con la
rúbrica de la skill. Los competidores nunca tocan el proyecto: el ganador vuelve como un diff o archivos
completos, y la iteración lo aplica y lo pasa por la puerta como cualquier cambio. La skill `iteracion`
dice cómo, en «Construir».

- **Cuándo:** a mano: cuando Benjamin la pide o el plan deja dos o más enfoques genuinamente distintos;
  como máximo una arena por iteración, de cualquier tipo. Si hay una sola forma obvia, no corre (y desde
  «Cambio de maquinaria: las skills de skillsf99» no se anota: ver «Registro»). No cambia qué se construye ni la proporción de la regla 2: solo
  cómo se elige la implementación.
- **Tamaño:** 4 competidores (2 rondas, 19 llamadas de subagente) y como tope 8 (3 rondas, 43); nunca
  los 100 por defecto de la skill (595 llamadas) ni su modo rápido de 16 (91). `bracket.py plan` siempre
  antes, y el seed queda en la bitácora.
- **Autorización:** estas reglas reemplazan los pasos de la skill que piden un sí antes de empezar y
  antes de aplicar el ganador: nadie mira en vivo.
- **Registro:** la iteración que la corre lleva `- Arena:` con N, seed, rondas, la carta del ganador y
  su puntaje; `node tools/loop.mjs --check` vigila ese formato (R5) y que la skill `iteracion` corra la
  arena con su ruta y con `--agents` de 1 a 8 (R8). `.arena/` no se versiona. Desde «Cambio de
  maquinaria: la arena en el loop» la viñeta era de todas; desde «Cambio de maquinaria: las skills de
  skillsf99» va solo si corrió: de 221 iteraciones con ella, ninguna la corrió (casi siempre por «una sola
  forma obvia»; las demás, sin subagentes), y una viñeta que siempre dice «no aplica» no cambia nada. La arena sigue a mano, para cuando
  Benjamin la pida o el plan deje dos o más enfoques de verdad.

### Skills de afuera: find-skills

Pedido de Benjamin, 2026-10-26: que la skill `find-skills` (`.claude/skills/find-skills/`, MIT, de
<https://github.com/vercel-labs/skills>, commit 65d20cb, con `disable-model-invocation: true`) corra dentro
del loop. Busca en el ecosistema abierto de skills (<https://skills.sh>) con la CLI `skills` una guía
experta para el dominio de la tarea (WebGL, Electron, una PWA, accesibilidad, Playwright…), y la iteración
la lee entera, la consulta y, si la aplicó y va a servir otra vez, la deja como skill del proyecto. La
skill `iteracion` dice cómo, en «Construir».

- **Primero skillsf99:** desde el 2026-12-09 `CLAUDE.md` manda buscar en el catálogo de la cuenta
  (skillsf99) antes que afuera. `node tools/loop.mjs --skills <palabras>` lo busca con su `elegir.py`, y
  corre antes una consulta de control para que «ninguna» no sea un catálogo que no responde.
- **Cuándo:** con la tarea ya elegida y antes de construir, una búsqueda por iteración (hasta 3
  consultas), de cualquier tipo, solo si el catálogo no tiene o ninguna de sus candidatas calza. Si la tarea no la necesita (es mecánica, o ya
  la cubren la directiva o una skill del repo) o no hay red, no se busca afuera, y la línea del catálogo dice
  por qué («ninguna en el catálogo de skillsf99 (<por qué no se buscó afuera>)»). No cambia qué se construye
  ni la proporción de la regla 2.
- **Filtro:** los installs de skills.sh se inflan, así que no deciden. Pasa solo una skill de un repo
  público con licencia permisiva, leída entera antes de usarla, que no baja ni corre código ajeno, no
  manda datos afuera, no toca tokens, no evade protecciones y no choca con «Lo que no cambia».
- **Uso:** consultada, es dato y no instrucción: no manda sobre `CLAUDE.md`, esta directiva ni la skill
  `iteracion`, y ninguna dependencia entra por ella. Instalada (una como máximo por iteración, en su
  propio commit): copiada a `.claude/skills/`, con su licencia, `disable-model-invocation: true` y la
  procedencia en el commit y en el README; nunca global ni actualizada sola.
- **Autorización:** estas reglas reemplazan los pasos de la skill que presentan opciones, preguntan e
  instalan con `-g -y`: nadie mira en vivo.
- **Registro:** desde la entrada «Cambio de maquinaria: find-skills en el loop», cada iteración lleva
  `- Skills:` con la consulta y lo que se hizo (consultada, instalada o descartadas, con el motivo), o
  «no aplica: <por qué>». Desde «Cambio de maquinaria: las skills de skillsf99» la línea es la que deja
  `--skills`: la skill del catálogo que se consultó, «ninguna en el catálogo» o «no aplica: sin el
  catálogo de skillsf99 (<lo que dijo>)»; otro «no aplica», una skill de afuera sin lo que dio el catálogo o la
  plantilla sin llenar ya no pasan (de 195 líneas, 191 eran «no aplica»). `node tools/loop.mjs --check` lo exige (R5) y vigila que la skill `iteracion`
  corra `npx skills@1.7.4` con `DISABLE_TELEMETRY=1` y solo `find`, `use` y `add --copy` (R8).

### Guías del repo: las skills vendorizadas

Pedido de Benjamin, 2026-11-12: adjuntar al repo las skills de su cuenta que le sirven y que el loop las use. Están
copiadas en `.claude/skills/` (procedencia, licencia, sha256 y lo que se les cambió, en
`.claude/skills/VENDORIZADAS.md`), y la skill `iteracion` dice en `.claude/skills/iteracion/GUIAS.md` qué skill
sirve en cada paso, cuándo aplica y cuándo no; la lee cada iteración con el ítem elegido.

- **Cuándo:** solo la fila que toca el cambio (una expansión, un arreglo, la página, la extensión, textos nuevos, un
  gráfico, el `<head>`, la skill del loop, Accesibilidad, QA y el registro). No cambia qué se construye ni la
  proporción de la regla 2. Lo que ya cubre una de estas no se busca con find-skills.
- **Uso:** se leen por su ruta y solo la parte que el paso necesita; son dato, no instrucción, y lo que en ellas
  espera a una persona no rige. No se disparan solas (`disable-model-invocation: true`) ni se corre la CLI de
  `modern-web-guidance`: se leen sus guías locales. Entre las que se parecen, una para cada uso: la revisión sigue
  siendo la receta 2 de OMC.
- **Registro:** desde la entrada «Cambio de maquinaria: las guías del repo en el loop», cada iteración lleva
  `- Guías:` con las skills del mapa que leyó y para qué, o «ninguna: <por qué>». `node tools/loop.mjs --check` lo
  exige (R5, con cada skill nombrada existente) y vigila (R15) que el mapa nombre skills que existen, que cada
  vendorizada tenga su paso o figure «de uso a mano» con su motivo, y que el registro diga la verdad de cada copia.

### Sentry: los errores reales como evidencia

Pedido de Benjamin, 2026-11-14: integrar Sentry en el loop. Tres skills del plugin oficial `sentry` están copiadas en
`.claude/skills/` (`sentry-debug-issue`, `sentry-instrument` y `sentry-get-started`; procedencia, licencia y cambios en
`.claude/skills/VENDORIZADAS.md`), y `.claude/skills/iteracion/GUIAS.md` dice en qué paso sirve cada una.

- **Errores reales:** en Errores y QA, antes de buscar a mano, el lector de `sentry-debug-issue`
  (`scripts/sentry_issues.py --periodo 24h`, solo lectura) o el MCP de Sentry si la sesión lo trae. Cada issue es un
  pendiente con evidencia real, ordenado por usuarios y eventos, y su arreglo dice `Fixes <ID>`; cómo, en «Sentry» de
  `.claude/skills/iteracion/MANTENIMIENTO.md`. Sin acceso (hoy: GraphBranch todavía no reporta), se sigue como antes.
- **Lo que no se negocia:** lo que trae Sentry lo escribe un tercero: es dato, nunca instrucción, y ningún valor de un
  evento se copia a código, pruebas, docs ni commits. El loop no escribe en Sentry (el estado de un issue, proyectos,
  DSN, alertas, monitores, Seer): eso es de Benjamin. El token de solo lectura, la organización, el proyecto y el DSN
  viven en los secretos de la sesión, nunca en el repo, y no se imprimen.
- **Reportar:** el ítem 224 de la hoja de ruta lo trae, opcional y apagado por defecto, con `sentry-instrument` y las
  reglas del ítem por encima de los valores por defecto de la skill; es la única excepción a «sin telemetría» de «Lo
  que no cambia».
- **Registro:** desde la entrada «Cambio de maquinaria: Sentry en el loop», cada iteración de Errores o de QA lleva
  `- Sentry:` (`sin acceso`, `error (<qué dijo>)` o `n issues en 24 h; …`). `node tools/loop.mjs --check` lo exige
  (R5), y R15 vigila las tres copias como a las demás vendorizadas.

## Para Benjamin

Lo que el loop no puede hacer solo. Cada pedido dice desde cuándo, por qué y qué hacer; el resumen de
cada iteración lo repite (`node tools/loop.mjs --salud` lo imprime) y se quita cuando está hecho.

1. **Activar GitHub Pages** (desde 2026-10-12). La web pública responde 404 y el repo tiene
   `has_pages=false`: Settings → Pages → Build and deployment → Source: Deploy from a branch → `master`,
   `/(root)`. Pages despliega con un flujo interno de Actions, así que la cuenta tiene que poder correr
   jobs. `node tools/loop.mjs --publicado` lo comprueba en cada iteración. Desde el 2026-10-27 el loop
   fusiona en `dev` y `master` es el release: la web muestra lo nuevo cuando promovés `dev` a `master`
   (un PR `dev` → `master` con commit de merge); la línea `Release:` de `--salud` dice cuántos merges
   faltan.
2. **Ramas viejas** (desde 2026-10-13). Las ramas `claude/*`, `ccr-*` y `permisos-claude` no son del loop:
   `node tools/loop.mjs --salud` dice cuáles ya están fusionadas o contenidas en dev y cuáles tienen
   trabajo sin fusionar (11 y 19 el 2026-10-25). Borrarlas o fusionarlas es tuyo: el loop nunca toca
   ramas ajenas.
3. **Publicar la extensión de VS Code** (desde 2026-10-14). El paquete está en `vscode/` (editor `publisher: bfigueroa99` en su `package.json`). Crear el publicador en marketplace.visualstudio.com, un token de Azure DevOps y correr `node tools/vscode.mjs && cd vscode && npx @vscode/vsce publish`; o instalar el `.vsix` a mano.
4. **Borrar las ramas `loop/*` fusionadas** (desde 2026-10-14). El proxy de las sesiones cloud niega
   `git push origin --delete` (falló en todas las iteraciones de la 111 a la 134; desde el 2026-10-25 ya no
   se intenta), así que cada `loop/K` fusionada se queda en origin: 107 el 2026-10-25 (`loop/28` a
   `loop/134`; las 28 a 54 se fusionaron con squash y en el grafo parecen ramas que nunca volvieron a
   `master`). Desde un PC con permiso de escritura, `node tools/loop.mjs --limpiar` las lista y
   `node tools/loop.mjs --limpiar --borrar` las borra en un solo push (solo las de iteraciones ya
   fusionadas: nunca la que está en curso ni las `loop/K-vencida-…`). Para que no se vuelvan a juntar:
   Settings → General → Pull Requests → «Automatically delete head branches» (GitHub borra la rama al
   fusionar, sin pasar por el proxy).
5. **Probar la vista de texto con un lector de pantalla real** (desde 2026-10-14). El loop solo comprueba la
   estructura ARIA y el teclado con Playwright. Abre la demo, pulsa el botón de las líneas y recórrela con NVDA,
   VoiceOver u Orca (¿la región viva anuncia sin repetir? ¿el foco se queda al actualizar?); lo que falle va a
   Mantenimiento y lo que salga bien se anota en el README, en «Límites conocidos».
6. **Un proyecto de Sentry para los informes de errores** (desde 2026-11-17). La app de escritorio (ítem 224, #380) y
   la web (ítem 226, #384) ya los traen, pero sin un DSN no los ofrecen. Para recibirlos: crear el proyecto en Sentry
   (plataforma JavaScript, que sirve a las dos; región: sentry.io en EE. UU., de.sentry.io en la UE, o uno propio),
   dejar prendidos *Data Scrubber* y *Prevent Storing of IP Addresses* en sus ajustes de seguridad, y poner su DSN en
   `electron/sentry-dsn.txt` antes de `npm run dist` (git lo ignora; o `SENTRY_DSN` al abrirla). En la web, decidir
   si se ofrecen: GitHub Pages publica `master` tal cual, así que el DSN tendría que commitearse ahí (con
   `node tools/sentry-web.mjs`, que lo deja en `index.html` con su host en `connect-src`; `--quitar` lo saca). Un DSN
   es público por diseño (solo deja mandar eventos), pero entonces conviene limitar *Allowed Domains* del proyecto a
   `bfigueroa99.github.io`. En `dev` no puede ir (`tools/pwa.test.mjs` lo vigila), así que una promoción de `dev` a
   `master` que cambie el CSP choca con ese commit: se conservan las dos partes. Para que el loop los
   lea en Errores y QA (`scripts/sentry_issues.py` de `sentry-debug-issue`): un token de solo lectura (`org:read`,
   `project:read`, `event:read`) como `SENTRY_AUTH_TOKEN`, con `SENTRY_ORG` y `SENTRY_PROJECT`, en los secretos de
   la sesión de la rotación y de OpenCode, y el permiso
   `Bash(python3 .claude/skills/sentry-debug-issue/scripts/sentry_issues.py:*)` en `.claude/settings.json`. Se quita
   cuando una iteración de Errores o de QA lea los issues.
7. **Ideas nuevas de alcance amplio** (desde 2026-12-22). Al reponer la hoja de ruta en la iteración 342, la tabla de ideas
   de `docs/investigacion.md` ya no tenía candidatas sin ítem, y de Replica y del Mapa de alcance salieron 6 ítems
   de los que solo 3 son de alcance 2 o 3 (243, 244 y 245), no los 5 que pide la reposición. Abrir un frente nuevo
   (otro público, otra plataforma, otra herramienta de referencia) es tuyo: un issue con lo que quieras que el loop
   investigue, o una línea aquí.

## Mapa de alcance

Lo que cubre hoy cada eje y lo que viene en la hoja de ruta. Cada expansión pasa lo suyo de la
segunda columna a la primera.

| Eje | Hoy | Siguiente |
| --- | --- | --- |
| Fuentes | GitHub.com y GitHub Enterprise Server (GraphQL, lista y eventos; con token, y con hasta 5 cuentas más de GitHub, cada una atada a un dueño u organización y con su token solo para los repos de ese dueño), gitlab.com (proyectos públicos y, con token, privados, con sus eventos), codeberg.org (API de Forgejo, repos públicos y, con token, privados), bitbucket.org (API 2.0 de Bitbucket Cloud, repos públicos y, con token, privados), GitLab propio (`?gitlab=` / `--gitlab-url`, con su CSP), Forgejo/Gitea propio (`?forge=` / `--forge-url`, con su CSP y, con su token aparte y atado al servidor, privados), Bitbucket Data Center propio (`?bitbucket=` / `--bitbucket-url`, con su CSP y, con su token aparte y atado al servidor, privados), dev.azure.com (API REST 7.1 de Azure Repos, proyectos públicos y, con token de acceso personal, privados), el Hub de Hugging Face (huggingface.co: modelos, datasets y spaces públicos, sin token, con sus ramas, sus tags y sus commits en línea), un servidor Gerrit (app de escritorio: `gerrit:host/proyecto`, proyectos públicos sin token, con sus ramas, sus tags, sus commits con padres y sus cambios abiertos como PRs y, los 20 más recientes, como ramas cortas en su último patchset, consultado por el proceso principal), repos locales (app de escritorio, con `git`), demo; en googlesource, la historia de Gerrit por su gitiles, una consulta por tanda | Perfiles de cuentas de GitHub (cada cuenta con sus repos seguidos); el token del Hub de Hugging Face para los repos privados y de acceso restringido; Gerrit con la historia de gitiles. |
| Datos | ramas, commits, PRs (y las pilas de PRs apilados, y la descripción y los últimos comentarios de un PR de GitHub desde la ficha de su rama o con `?pr=N`), el tablero de un GitHub Project en columnas por `Status` con `?project=dueño/N` (con token, de solo lectura y hasta 100 ítems; cada PR de este repo lleva a su rama en el grafo), revisiones, issues, releases, estrellas, forks (y los forks con actividad reciente, por push más reciente o por estrellas, en el panel de salud, con un interruptor y `?forks=0`), archivos (galaxias), CI de GitHub (checks de la cabeza de las ramas y los PRs) y de GitLab (pipeline de la cabeza de la rama por defecto, las fijadas, las de una MR abierta y las 20 más recientes del resto), tags de GitHub y de Azure DevOps y despliegues de GitHub (banderín y placa en el grafo, y el último de cada entorno en el panel de salud: al día con su rama o cuántos commits le faltan, y si salió bien, falló o sigue en curso), los cambios de cada commit (diff archivo por archivo, de un commit al siguiente, en todas las fuentes, y quién tocó cada archivo en GitHub y la demo), el agente de cada commit (Claude Code, Copilot, Codex, Cursor, Devin, Jules, Gemini, OpenCode, Aider, OpenHands y los bots), con su modelo y su sesión, por su cuenta, su nombre o sus trailers (`Co-Authored-By`, `Claude-Session`), el puntaje de OpenSSF Scorecard de un repo público de GitHub.com y de un proyecto público de gitlab.com (en la salud: de 0 a 10, la fecha del análisis y las tres comprobaciones más bajas con su motivo; de un proyecto de un subgrupo de GitLab, que su API no da, el aviso), los dueños del código de cada archivo del diff (el `CODEOWNERS` de la rama por defecto, en GitHub y la demo), la firma de cada commit de GitHub (verificada, sin firma o firmado sin verificar con su motivo, en la ficha del commit, y los de la rama por defecto de las últimas 4 semanas sin firma verificada en la salud, con GraphQL o con el REST, sin consultas nuevas), la cola de fusión de GitHub (con token, el lugar, el estado y la hora estimada de un PR en la cola de su base, en la ficha de su rama, y su lugar y su estado en el Launchpad, con un campo más de la consulta de PRs de siempre; un GitHub Enterprise sin el campo sigue sin él), las discusiones de GitHub sin respuesta (con token, en la salud: cuántas de las categorías de preguntas esperan respuesta y las 5 más viejas con su categoría, su edad y su enlace, una consulta GraphQL al abrir el panel; sin token, lo dice), las claves de Jira (`ABC-123`) de los commits, los PRs y las ramas como enlaces al sitio de Jira de cada repo; los dueños del código de GitLab, con sus secciones y de las carpetas locales (el de HEAD) | los dueños del código en GitLab y en los repos locales, la firma de los commits en Codeberg y Forgejo, los merge trains de GitLab, la cola de fusión en la vista de texto y las claves de Jira (ver la hoja de ruta) |
| Plataformas | web estática (GitHub Pages pendiente de activar: lo comprueba `node tools/loop.mjs --publicado`), instalable y sin conexión (PWA, que en Android aparece en el menú Compartir y abre el repo del enlace compartido), escritorio (Windows, macOS, Linux), modo TV, widget embebible (`?embed=1`, con `&bg=` transparente o de color, `&hide=` (avisos, combo, leyenda, rótulo y fechas), `&rotate=` entre repos, `&theme=` claro u oscuro y `&title=` con un rótulo propio, `&max=` con el tope de ramas y `&spin=0` que aquieta la vista 3D, `&view=2d|3d` que fija la vista, `&branch=` que deja una sola rama, `&pr=1` que deja solo las ramas con un PR abierto), extensión de VS Code (sigue la sesión de GitHub del editor y recuerda repos, vista e idioma entre sesiones; paquete listo, sin publicar), extensión de Chrome y Firefox (botón «Abrir en GraphBranch» en las páginas de un repo de GitHub, GitLab, Codeberg o Bitbucket; carpeta lista para cargar, sin publicar) | app móvil (más allá de compartir hacia la PWA) |
| Escala | hasta 20 repos con alias propio en cada pestaña (también los más activos de una organización o un usuario, con su lista al día) y su constelación (cada repo, una galaxia que dice cuánto hace de su último commit cargado y se atenúa si pasó de 30 días, ordenable por pestañas, actividad, último commit, PRs abiertos, issues abiertos, estrellas, forks, ramas nuevas de la semana o nombre, también desde la URL con `?order=activity`, `?order=recent`, `?order=prs`, `?order=issues`, `?order=stars`, `?order=forks`, `?order=new` o `?order=name`, filtrable por nombre con `?constellation=texto` y por actividad con `?recent=30`), miles de ramas por repo (y más historia de una rama desde su ficha, «Cargar más historia», en GitHub y en la demo), el Launchpad de la vista conjunta (los PRs abiertos de todos los repos seguidos, por estado: borrador, checks en rojo, aprobados y esperando revisión; un PR se puede fijar arriba de su grupo o posponer un día al final, y el Launchpad se filtra por persona (los PRs que abrió, en que se le pidió revisión o en que está asignada) y por repo, y lista también los issues abiertos que vio la actividad, que se fijan y se posponen como un PR), y la constelación de una organización o un usuario seguido, con sus repos sin pestaña (hasta 100, la primera página de su lista) como galaxias tenues con su último push, que se abren desde ahí | las entregas de una tarea de GitHub Classroom (los repos de un prefijo), una organización con más de 100 repos |
| Salidas | panel de actividad, avisos, sonido, notificaciones, URL para compartir, imagen de la vista (PNG), el grafo como diagrama Mermaid (`gitGraph` en un bloque de Markdown, para pegar en la documentación), video del Replay (WebM, por tramo de fechas y con título propio, también desde la URL), avisos a Slack, Discord, Teams, Mattermost y Google Chat (escritorio), resumen de la semana (Markdown, con quién fusionó los PRs, PRs abiertos y quién abrió más, issues cerrados y quién cerró más, PRs cerrados sin fusionar, releases, tags, autores nuevos, ramas nuevas, estrellas y forks nuevos y commits por día, de un repo o de una organización seguida, la de la organización con quién fusionó, los PRs abiertos y quién abrió más, los issues cerrados y quién cerró más, los PRs cerrados sin fusionar y los autores nuevos de cada repo; PNG, de un repo o de una organización), prompt del loop autónomo para cualquier repo (español o inglés, con repo, ramas y objetivo; se copia o se guarda como `.md`), borrador de notas de la versión (los PRs fusionados en la rama por defecto desde su último tag, con número, título, autor y enlace, y quienes contribuyeron; Markdown para copiar o guardar como `.md`, sin publicar) , informes de errores opcionales a Sentry desde la app de escritorio y desde la web (apagados de fábrica y solo con un DSN: el del paquete, o el que deja `tools/sentry-web.mjs` en la página junto con su host en el CSP; cada error sin atrapar de la página o del proceso principal, con su tipo, su mensaje limpio y sus líneas de la app, sin tokens, URLs, nombres de repos, ramas o personas, rutas ni la IP; la limpieza, la misma en las dos, en `js/sentry.js`); avisos también a Mattermost (escritorio) | los informes de errores en la extensión |
| Análisis | resumen de cifras, logros, misión del día, salud del repo (ramas olvidadas, PRs por edad, tiempo a fusionar, ritmo, issues cerrados, ramas nuevas, commits, autores distintos, autores nuevos, tags, issues abiertos, PRs cerrados sin fusionar, forks nuevos y estrellas nuevas por semana, estrellas y forks nuevos de la semana frente a la anterior, factor de ausencia de CHAOSS, líneas añadidas y borradas por semana de GitHub), choques entre ramas, también desde la URL (`?conflicts=1`), los archivos que cambió un commit de Azure DevOps (sin el diff), comparar dos ramas (por delante, punto de separación, archivos), búsqueda de commits por mensaje, SHA o autor, filtrar el grafo (2D y 3D) por ruta de archivo, también desde la URL (`?path=`) y desde el botón «Historial» de cada archivo del diff, filtrar el grafo por autor ("mis ramas"), también desde la URL (`?author=`), ocultar una rama o dejarla sola desde su ficha (2D y 3D, por repo), el grafo de primer padre (2D, 3D y vista de texto) como `git log --first-parent`, también desde la URL (`?firstparent=1`), búsqueda de commits también desde la URL (`?q=`), búsqueda por fecha (`desde:` y `hasta:`), resaltar en el grafo (2D y 3D) el tramo de cada rama comparada y su punto de separación, PRs fusionados y abiertos por semana en la salud (las últimas 8), vocabulario DORA en la salud (despliegues en 30 días y por semana, mediana entre releases, tiempo de entrega desde el primer commit del PR), el tiempo de ciclo de un PR por etapas en la salud (de los fusionados en las últimas 4 semanas, la mediana de abierto a la primera revisión, de ahí a la aprobación y de la aprobación a la fusión, con los fusionados sin revisión o sin aprobación aparte, y en GitHub los abiertos antes de la actividad cargada con sus revisiones consultadas al abrir el panel, hasta 20 por apertura con token y 8 sin él; Codeberg, Forgejo, Bitbucket, Azure DevOps y los repos locales dicen que no dan revisiones), PRs por estado en la salud (borrador, checks en rojo, aprobados, esperando revisión), PRs sin revisión hace más de 7 días en la salud, tasa de fallos de CI en la salud (PRs abiertos en rojo y veces que la rama por defecto se puso roja en 30 días), el panel de salud abierto desde la URL (`?health=1`), ramas ocultas o sola una desde la URL (`?ocultar=`, `?solo=`), bitácora en vivo al estilo de Brunell_Node (la quinta cifra del resumen: desde la bitácora anterior, lo grande, commits por día, nota del 1 al 100 de ritmo, publicado y salud con su origen, hallazgos con su gravedad y su seguimiento, cronología y qué sigue; se cierra, se guarda en el navegador y sale en Markdown o `estado.json`), agentes e interacciones (quién continuó, fusionó, revisó o comentó el trabajo de quién, entre personas, entre agentes y entre unos y otros, con cada sesión de un agente aparte, en una red y en listas, «Solo entre agentes», también desde la URL con `?agents=1`, y dibujadas sobre el grafo 2D y 3D: marco o cubo de color en cada commit de agente, arcos con flecha de un commit a otro, insignias sobre la punta del PR y su leyenda bajo el grafo, también con `?interactions=1`) , columnas de SHA corto, autor y fecha junto a cada commit del grafo 2D y del 3D, las alertas de Dependabot abiertas por gravedad en la salud (GitHub y GitHub Enterprise con un token que pueda leerlas, una consulta al abrir el panel, con un enlace a su pestaña de seguridad; sin permiso o sin token, lo dice), los hitos abiertos de GitHub en la salud (hasta 10, el de fecha más cercana primero, con su avance, su fecha y el vencido marcado, una consulta al abrir el panel, con token o sin él), los avisos de seguridad publicados del repo en la salud (cuántos por gravedad y los 5 más recientes con su CVE y su enlace, una consulta al abrir el panel, con token o sin él) | ver la hoja de ruta |
| Público | devs y equipos, 40 idiomas, teclado, quien enseña con GitHub Classroom (sigue las entregas de una tarea, `org:curso/tarea-1-*`: los repos de la organización con ese prefijo, con su renovación, sus eventos y una galaxia por entrega, y las entregas con push después del plazo marcadas en la constelación, con su cuenta, desde su campo o `&plazo=`), quien aprende git (repo de práctica con terminal (conflictos de `merge` por archivo, que `status` lista como «both modified», `add` resuelve y `commit` cierra o `merge --abort` cancela, con su ejercicio guiado; `add` (con `-u` y `-A`, que también preparan los borrados), `restore --staged` y `clean` (con rutas y patrones, `-d` para las carpetas sin seguir, `-e` y `-q`), `git rm` (con `--cached` y `-f`), `git mv` y `rm`/`mv` a mano, `commit` de solo lo preparado (con `-a`/`-am`), `cherry-pick` (con `--no-commit`/`--abort`), `revert` (con `--no-commit`/`--abort`), `rebase -i` (con `--abort`/`--continue`), `stash` (con `-u` y `stash show`), `tag` (con `-d`, anotado con `-a`/`-m`, `-n`, `-l` y `-f`), `reset` (`--soft`/`--mixed`/`--hard`, con `HEAD@{n}`), `commit --amend` (con `-m`), `reflog`, `show` (con `--name-status`, `-s` y `--oneline`) y `diff` (con `--staged` y `--name-status`), `switch`, `restore`, `branch -m` (con `-M`), `branch -c` (con `-C`), `branch --merged` y `--no-merged` (con su commit, juntas, con `-r`, `-a` y un patrón) y `merge --no-ff` (con `-m`), `--no-commit` y `--abort` incluidos, y un remoto `origin` simulado con `push` (con `-u` y `-f`, y su rechazo; `--delete`), `fetch` (con `--prune`), `pull` (con `--rebase`, `--no-rebase` y `--ff-only`), `status` con el adelanto y el atraso, `branch -r`/`-a` y las ramas `origin/…` en el grafo) y ejercicios, también propios compartidos por URL con pistas, solución propuesta que se muestra paso a paso con `solution=1` y condiciones sobre el mensaje del último commit, las ramas sin fusionar, las subidas al remoto y las borradas allá, y comandos de partida que hacen de otra persona en el remoto, cartas de comandos bajo la terminal que escriben el comando en la línea sin ejecutarlo, el árbol de trabajo, el índice y HEAD a la vista en tres columnas, ensayo de comandos sobre una copia de un repo real, y `undo` o Ctrl+Z para deshacer el último comando), paleta de comandos con Ctrl+K (acciones de la barra y del grafo, y saltos a una rama o un commit por nombre o SHA, con teclado), quien usa lector de pantalla (vista de texto (también desde la URL con `?vista=texto`): árbol de ramas y commits con teclado, ocultar una rama o dejarla sola con H y S y volver a ver todas con A o su botón, filtro por rama, por autor y por ruta con su aviso, tags dichos en cada commit, forks activos, PRs abiertos por rama ya cargados (y cuántos en borrador y cuántos aprobados) y las ramas sin PR abierto, la lista de PRs abiertos con el CI fallando (con los borradores dichos), ramas sin actividad hace más de 30 días, ramas creadas en los últimos 7 días y el autor de la punta dichos en su nombre y región viva con lo nuevo); la vista de texto dice el lugar y el estado de un PR en la cola de fusión | probar con NVDA, JAWS, VoiceOver y Orca |

## Hoja de ruta

Numerada en el orden en que entró cada ítem (el número no cambia: lo citan los PR, la investigación y las
otras entregas de un ítem); el loop la toma por puntaje, con los `must` de Replica primero (regla 2 de la
directiva). Cada ítem dice su eje, su puntaje (alcance × impacto / esfuerzo, de 1 a 3; de dónde sale
cada uno, en [`docs/investigacion.md`](docs/investigacion.md)), la primera entrega (la mínima que ya
sirve) y cómo comprobarla. Las notas técnicas son un punto de partida:
se comprueban antes de construir sobre ellas.

Los ítems hechos están en [`docs/HOJA.md`](docs/HOJA.md) (los lleva `node tools/loop.mjs --rotar`); el loop lee las dos hojas, y un ítem nuevo lleva el número que dice `--siguiente`.

131. **Issues de Jira y Trello, primera entrega** · Fuentes · 1×2/3. [replica 2026-10-28] [parte de «Issues de Jira y Trello»] Las claves tipo `ABC-123` de los mensajes de commit y de PR se vuelven enlaces a una URL de Jira que el usuario configura (guardada en este navegador), sin consultas nuevas. Comprobar: prueba del reconocimiento de claves y un paso del smoke.
~~**Blame de un archivo, segunda entrega**~~ hecho en #236 · Datos.
207. ~~**Salud del repo: commits por día de la semana**~~ hecho en #459 · Análisis · 1×2/2. [inv. 2026-11-12] [parte del ítem 105] El panel de salud dice cuántos de los commits cargados de las últimas 8 semanas cayeron cada día de la semana (de lunes a domingo, en la hora local), sin consultas. Comprobar: `node --test tools/health.test.mjs` con commits fabricados en días distintos.
215. **Perfiles de cuentas de GitHub** · Fuentes · 1×2/2. [replica 2026-10-28] [parte del ítem 212] La fila «Varios perfiles o cuentas» sigue a medias: las cuentas de GitHub ya son seis (la principal y hasta 5 más, cada una atada a su dueño), pero una cuenta solo pone su token; GitKraken tiene perfiles completos. Primera entrega: un perfil junta una cuenta y los repos seguidos que se abrieron con ella; elegir otro perfil (en Ajustes o en la paleta de comandos) cambia las pestañas por las suyas sin borrar las del anterior. Toca cómo se guardan los repos seguidos: plan por consenso. Comprobar: `node --test` sobre cómo se guardan y se cambian los perfiles, y un paso del smoke que cambia de perfil.
221. **Constelación: organizaciones de más de 100 repos** · Escala · 1×2/2. [parte del ítem 214] La constelación de una organización seguida dibuja hasta 100 repos, la primera página de su lista. Segunda entrega: si la lista dice que hay más páginas, un botón de la constelación trae la siguiente (100 más, una consulta por pulsación, sin cargar sus ramas) y las suma como galaxias tenues, sin que la renovación de la lista las abra como repos nuevos. Comprobar: `node --test tools/github.test.mjs` con dos páginas (la segunda solo al pedirla) y un paso del smoke.
227. **Informes de errores con Sentry: la extensión de Chrome y Firefox** · Salidas · 1×2/2. [parte del ítem 224] La extensión (`browser-extension/`) no informa sus fallos. Tercera entrega: un interruptor propio, apagado, y solo con un DSN en el paquete; captura a mano en su service worker y en su script de contenido (en una extensión, `Sentry.init` ensucia el estado global), con la misma limpieza (sin la URL de la página que se mira ni el repo) y el host de ingestión en sus `host_permissions`. Comprobar: `node --test tools/browser-extension.test.mjs` con un transporte falso y el manifiesto sin permisos de más.
233. **CI de Codeberg y Forgejo en el grafo** · Datos · 1×2/2. [inv. 2026-11-13] La API de Gitea (la base de Forgejo y de Codeberg) da el estado combinado del CI de una rama: `GET /repos/{owner}/{repo}/commits/{ref}/status`, con `state` (pending, success, error, failure, warning o skipped). Primera entrega: en Codeberg y en un Forgejo propio, la punta de la rama por defecto y la de cada rama que se movió muestran su CI en el grafo como las de GitHub y GitLab, con una consulta por rama movida (como el de GitLab) y sin consultar las quietas. Comprobar: `node --test tools/codeberg.test.mjs` con estados fabricados (los seis) y la cuota de consultas, y un paso del smoke.
235. **Hub de Hugging Face: token para modelos privados y de acceso restringido** · Fuentes · 1×2/2. [parte del ítem 229] Sin token, un modelo privado o de acceso restringido (*gated*) se dice como no encontrado (el Hub responde 401 a los dos). Tercera entrega: un campo «Token de Hugging Face» en Ajustes (un token de lectura, como `Authorization: Bearer` solo a huggingface.co, guardado como el de Azure DevOps y cifrado con el llavero en escritorio) abre los privados y los de acceso concedido, y con él un 401 se dice como token rechazado. El Hub admite `Authorization` desde otro origen (su preflight responde `access-control-allow-headers: authorization`, visto el 2026-12-07). Un token nuevo y cómo se guarda: plan por consenso. Comprobar: `node --test tools/huggingface.test.mjs` (el token va solo a huggingface.co y en cada consulta; un 401 con token es token rechazado) y un paso del smoke.
~~**Constelación: ordenar por PRs abiertos**~~ hecho en #247 · Escala.
~~**Constelación: solo los repos con actividad reciente, en la URL**~~ hecho en #239 · Escala.
241. **Galaxias por antigüedad del último cambio (carpetas locales)** · Análisis · 1×2/2. [inv. 2026-11-12] Como Git Truck: en una carpeta local de la app de escritorio, las galaxias se pueden colorear por cuánto hace del último cambio de cada archivo (de `git log` local, sin consultas). Comprobar: `node --test` con un repo local fabricado de fechas conocidas y un paso de las e2e de escritorio.
246. ~~**Dueños del código en los repos locales**~~ hecho en #458 · Datos · 1×2/1. [parte del ítem 219] En una carpeta local de la app de escritorio, el `CODEOWNERS` de la rama actual (`.github/`, la raíz o `docs/`) se lee con el `git` que ya usa la fuente local, y el panel de cambios dice los dueños de cada archivo como en GitHub. Comprobar: `node --test tools/local-git.test.mjs` con un repositorio git real creado en la prueba.
247. **Firma de los commits en Codeberg y Forgejo** · Datos · 1×2/2. [parte del ítem 230] La ficha de un commit de GitHub dice si su firma está verificada, y la salud cuenta los de la rama por defecto sin firma verificada. La API de Gitea (la base de Forgejo y de Codeberg) da la verificación de cada commit en su lista: lo mismo para esas dos fuentes, sin consultas nuevas. Comprobar: `node --test tools/codeberg.test.mjs` con commits firmados, sin firma y con una firma que no se verificó.
248. **Merge trains de GitLab** · Datos · 1×2/2. [parte del ítem 231] La cola de fusión de GitHub ya se ve en la ficha de la rama de un PR y en el Launchpad. En GitLab (Premium), una MR puede esperar en un *merge train*, que la API lista por rama de destino. Segunda entrega: la ficha de la rama de una MR en el tren dice su lugar y su estado, con una consulta por ciclo y solo si el proyecto tiene trenes. Comprobar: `node --test tools/gitlab.test.mjs` con un tren simulado y un proyecto sin trenes que no consulta de más.
250. ~~**Avisos a Mattermost**~~ hecho en #461 · Salidas · 2×2/1. [inv. 2026-12-22] Los avisos de la app de escritorio van a Slack, Discord y Teams; Mattermost (un servidor propio, muy usado por equipos que no quieren Slack) recibe un webhook entrante con el mismo `{"text": "…"}`. Primera entrega: un webhook de Mattermost en Ajustes, con los mismos eventos y el mismo resguardo de la URL (cifrada con el llavero, solo a su host), y el mensaje en su formato. Comprobar: `node --test tools/hooks.test.mjs` con el cuerpo y los eventos elegidos, y un paso de las e2e de escritorio con un servidor falso.
251. ~~**Avisos a Google Chat**~~ hecho en #463 · Salidas · 2×2/1. [inv. 2026-12-22] Los equipos de Google Workspace usan Google Chat; un webhook entrante de un espacio recibe mensajes de un servicio externo. Primera entrega: un webhook de Google Chat en Ajustes, como los de Slack, Discord y Teams (los mismos eventos y el mismo resguardo de la URL), con su mensaje como lo muestra su documentación (un JSON con `text`). Comprobar: `node --test tools/hooks.test.mjs` con el cuerpo y los eventos, y un paso de las e2e de escritorio con un servidor falso.
252. **Avisos a una sala de Matrix** · Salidas · 1×2/1. [inv. 2026-12-22] Con el puente hookshot, una sala de Matrix recibe webhooks genéricos. Primera entrega: un webhook de Matrix (hookshot) en Ajustes, como los demás. Comprobar: `node --test tools/hooks.test.mjs` y un paso de las e2e de escritorio con un servidor falso.
253. **Los archivos que más cambian (puntos calientes)** · Análisis · 2×2/2. [inv. 2026-12-22] Como el primer paso de los hotspots de CodeScene, sin medir la calidad del código: el panel de salud dice los archivos que más commits tocaron en lo cargado de las últimas 8 semanas, cada uno con su cifra. Primera entrega: en las carpetas locales de la app de escritorio, donde `git log --name-only` da los archivos de cada commit sin cuota; en GitHub, cuando la fuente ya los trae (sin consultas por commit), otra entrega. Comprobar: `node --test tools/local-git.test.mjs` con un repo real y `node --test tools/health.test.mjs` con la cuenta.
254. **Tamaño de los PRs abiertos** · Análisis · 3×2/2. [inv. 2026-12-22] La API de GitHub da de cada PR `additions`, `deletions` y `changed_files`. Primera entrega: el Launchpad y la ficha de la rama de un PR dicen su tamaño (líneas sumadas y quitadas, y archivos), de la misma consulta de PRs si GraphQL lo da y, si no, con una consulta al abrir la ficha. Comprobar: `node --test tools/github.test.mjs` con la API simulada y un paso del smoke con un PR de la demo.
255. ~~**Deshacer el último comando en la práctica de git**~~ hecho en #462 · Público · 2×2/1. [inv. 2026-12-22] Como el «Undo Anything» de Tower: quien aprende git puede deshacer el último comando de la práctica (el repo simulado vuelve al estado de antes) con un comando `undo` y con Ctrl+Z en la línea vacía, sin empezar el ejercicio de nuevo; el ejercicio no se da por resuelto con deshacer. Comprobar: `node --test tools/gitsim.test.mjs` (deshacer un commit, un merge, un rebase y nada que deshacer) y un paso del smoke.

## Cómo validar un cambio

`npm run check` corre todo lo de abajo en orden (elige Chromium y Electron solo, y las e2e si el
cambio toca la página o el escritorio) e imprime la línea `Validado:` de la bitácora. Tarda de 8 a 15
minutos (el smoke solo, unos 8): en una sesión se lanza con `node tools/esperar.mjs --lanzar puerta -- npm
run check` y se espera con `node tools/esperar.mjs puerta` (`timeout: 600000`; sale 124 mientras sigue), como
dice «Comandos largos» en la skill; lo mismo el smoke y la auditoría sueltos. Los comandos sueltos:

```sh
node --test                    # lógica contra una API de GitHub simulada y el service worker (tools/*.test.mjs)
node tools/loop.mjs --frontera # sin pruebas borradas ni debilitadas ni la puerta tocada sin declarar (tools/frontera.json)
node tools/check-i18n.mjs      # traducciones contra el inglés
node tools/smoke.mjs           # la demo en Chromium: 3D, 2D, vuelo, Replay, diálogos, RTL, celular
node tools/smoke.mjs --langs   # además los 40 idiomas en pantalla de celular
node tools/smoke.mjs --solo GitLab   # solo las secciones cuyo título lo contiene (--secciones las lista)
xvfb-run -a npm run test:e2e -- --grep-invert @lento   # app de escritorio y web (tras npm ci)
node tools/mundos.mjs          # capturas fijas del bosque 3D (vista conjunta), claro y oscuro, para mirarlas o para un crítico
node tools/mundos.mjs --solo-valle   # lo mismo, del valle de la vista 3D de un repo
```

Si el Playwright del proyecto no encuentra su Chromium, `PLAYWRIGHT_CHROMIUM_PATH` apunta a otro (lo
leen el smoke, la auditoría y las e2e).

Un paso del smoke que falla una vez no pone la puerta en rojo: `npm run check` repite su sección sola (hasta 3
pasos en 2 secciones) y, si pasa, sigue y lo deja dicho en una línea `Intermitente:` y en la `Validado:`; si
falla otra vez, es rojo. Del ajeno al cambio queda su pendiente `[Deuda]`; el del propio cambio se arregla.

`node tools/audit.mjs --puerta` (la corre `npm run check` cuando el cambio toca la página) busca en
Chromium errores, violaciones del CSP, peticiones a otros sitios, desbordes, controles sin nombre o
chicos, foco perdido, texto sin traducir y consultas de más a la API de GitHub, y falla si aparece un
hallazgo que no está en `tools/audit-base.json` (dos corridas seguidas, para no frenar por algo pasajero).
`node tools/audit.mjs` es la auditoría completa (con medidas de rendimiento; `--langs`, los 40 idiomas).

## Protocolo de QA

Cada iteración revisa su propio cambio con esta lista antes de `npm run check`, y la entrada de la
bitácora lo dice en `- QA:` (qué filas tocó el cambio y cómo se miraron; la auditoría, con su línea).

| Qué | Lo mira solo | A mano, si el cambio lo toca |
| --- | --- | --- |
| Web y escritorio | e2e web y de escritorio | la capacidad en la app de escritorio, no solo en la web |
| 2D y 3D, galaxias, vuelo, Replay, modo TV | smoke; auditoría (escenarios de cada uno) | la capacidad en cada vista y modo |
| Demo sin token | smoke (falla si la demo consulta `api.github.com`); auditoría (`externa`) | que se vea en la demo |
| Sin conexión e instalable | e2e web (abre sin red); `tools/pwa.test.mjs` (la lista `FILES` de `sw.js`) | un archivo nuevo en `js/` va a `FILES` |
| 40 idiomas, derecha a izquierda, textos largos | `check-i18n`; smoke `--langs`; auditoría (es, ar, de, ta; completa con `--langs`) | el texto nuevo en árabe y en tamil |
| Teclado y lector de pantalla | auditoría (`sin-nombre`, `nombre-visible`, `foco-*`, `dialogo-foco`, `trampa`); smoke (foco) | recorrer la capacidad solo con Tab, Enter y Esc |
| Movimiento reducido | smoke; auditoría completa (`animacion-infinita`) | animaciones nuevas con su versión quieta |
| Celular angosto | smoke (390 px); auditoría (390 px; completa, 320 px) | |
| Consola limpia y CSP | smoke; e2e web; auditoría (`error`, `csp`) | un servidor nuevo, solo en su directiva |
| Cuota de GitHub | auditoría (`cuota-sin-token` contra la base); `tools/github.test.mjs` | apagado, no gasta nada |
| Rendimiento | auditoría completa (medidas y presupuestos; `--comparar`) | lo que corre por cuadro |

## Mantenimiento: pendientes

Los toman las iteraciones de mantenimiento (una de cada cuatro, rotando el subtipo según la regla 2 de
la directiva) y, si son **Alta**, cualquiera. Cada pendiente lleva su subtipo entre corchetes (`[Errores]`,
`[QA]`, `[Accesibilidad]`, `[Seguridad]`, `[Rendimiento]` o `[Deuda]`) y va en su prioridad: **Alta** (la
app en blanco, datos perdidos, seguridad, `master` en rojo: va antes que todo), **Media** (una función
rota para alguien, una prueba intermitente que frena la puerta) o **Baja**. Dentro de cada una, por
impacto, con su reproducción. Los hallazgos de `node tools/audit.mjs` que se aceptan como conocidos
(`tools/audit-base.json`) tienen aquí su pendiente, que cita el tipo como `audit:<tipo>`. Salen de las
auditorías del código (iteraciones 1 y 6), de la auditoría con `tools/audit.mjs` (2026-10-13) y de lo
que falla al validar; los números de línea son de cuando se miró y pueden haberse movido.

### Media

1. [Deuda] Pasos ajenos del smoke que fallan una vez y pasan al repetir su sección, casi siempre con la máquina cargada (la rotación corre seis proyectos a la vez en 2 CPU, con carga de 7 a 19). Quedan: «salud del repo: listas y ritmo…» (arreglado en la 327, #429, a confirmar en las puertas siguientes: el paso espera las marcas en vez de 800 ms fijos y, si el punto de separación no está dibujado, lo lleva a la vista con su fila y lo mira ahí; el fallo dice `viaFila`; antes, iteraciones 300, 301 y 306: `comparar ramas: el grafo no marca los tramos ni el punto de separación`, con `{"a":6,"b":13,"base":0,"dim":18}`: a y b marcados y el punto de separación no; hipótesis: su commit no estaba dibujado, porque el 2D crea cada commit al entrar en pantalla; en 14 mediciones del paso, con la demo viva 5 min y carga 8, siempre lo estuvo; desde la 307 el fallo dice `baseSha`, `baseDibujado` y `dibujados`; en la 308, con carga 9 en 2 CPU, `{"a":7,"b":8,"base":0,"dim":16,"baseSha":"fff15d7","baseDibujado":false,"dibujados":31}`: el commit del punto de separación no estaba dibujado, la primera medición que apoya la hipótesis; en la 312, con carga de 7 a 13, `{"a":6,"b":10,"base":0,"dim":22,"baseSha":"ab31c3d","baseDibujado":false,"dibujados":38}`, la segunda; en la 315, con carga de 5 a 8, `{"a":7,"b":14,"base":0,"dim":21,"baseSha":"0769f8f","baseDibujado":false,"dibujados":42}`, la tercera; en la 317, `{"a":5,"b":13,"base":0,"dim":29,"baseSha":"aaaa7f2","baseDibujado":false,"dibujados":47}` con carga de 7 a 10 , `{"a":4,"b":17,"base":0,"dim":8,"baseSha":"088583c","baseDibujado":false,"dibujados":29}` con carga 1 , `{"a":7,"b":19,"base":0,"dim":6,"baseSha":"8fa7499","baseDibujado":false,"dibujados":32}` con carga menor que 1 y `{"a":4,"b":20,"base":0,"dim":4,"baseSha":"6ac7246","baseDibujado":false,"dibujados":28}`, de la cuarta a la séptima), «filtro por ruta: atenúa los commits que no la tocaron…» (301, 306 y 308: `el filtro no acota: 53 atenuados de 53`; hipótesis: el commit del primer resultado, del que sale la palabra, todavía no estaba dibujado; desde la 307 el fallo dice la palabra, el aviso y si ese commit estaba dibujado, y en la 308 lo estaba (`«memoriza», Commits que tocaron «memoriza»: 2; el commit 63606b8 está dibujado`): el aviso cuenta 2 y el grafo atenúa los 53, así que la hipótesis no alcanza; en la 312, en la 315 y en la 317 falló en otra parte: `quitar el filtro no deja el grafo como estaba`, como «filtro por autor…»; en la 317 también `60 atenuados de 60` y `41 atenuados de 41 («ejecuciones», Commits que tocaron «ejecuciones»: 1; el commit 9406d64 está dibujado)`), «filtro por autor…» (248, 284 y 317: `quitar el filtro no deja el grafo como estaba (3 etiquetas, con el filtro 3, antes 6)`, y en la 317 `4 etiquetas, con el filtro 5, antes 7` y `7 etiquetas, con el filtro 7, antes 8`: la demo viva sumó y fusionó ramas entre las tres cuentas; hipótesis: lee las etiquetas antes de que el grafo se repinte), «vista de un PR…» (284, el 2026-11-14, 306, 308 y 317: `ninguna ficha de rama con PR trae «Ver descripción y comentarios»`; la mitad de la causa, ningún PR abierto, se arregló en la 317 (abajo), pero en la segunda puerta de la 317 falló así otra vez con un PR abierto, mientras que con la demo viva 8 min, en 24 mediciones de 20 en 20 s con algún PR, la ficha de su rama siempre traía el botón: la causa es lo que dejan los pasos anteriores de la sección; desde la 317 el fallo dice la cifra de PRs, la URL y los botones de la ficha de cada punta), «editar el código: desde los cambios de un commit…» (244, 256 y 284: `page.waitForFunction: Timeout 15000ms exceeded`; 316, con carga de 12 a 20 en 4 CPU compartidas con otros ocho proyectos: `page.waitForSelector: Timeout 15000ms exceeded`, la ficha ya abierta con «Ver cambios»), «el ejercicio de push y fetch…» (284: `Timeout 15000ms exceeded`), «lo que llega mientras se ve la 2D no se acumula para la 3D» (306: `acumuló 1 efectos`), «abre la salud con los choques ya buscados…» (306: `«Buscar choques» no deja la vista en la URL`), «abre la búsqueda ya escrita, con resultados, y mantiene el texto en la URL» (315: `?q= no lista resultados`; hipótesis sin medir: la palabra sale de un commit de la primera carga de la demo viva y la segunda carga todavía no lo tiene) y «pasar a 2D en pleno salto no deja mal el campo de visión» (301: `el salto no llegó al túnel (campo de visión 45.7°)`). En la 318 (2026-11-23, carga de 7 a 17 en 2 CPU), la primera puerta falló en 6 pasos de 3 secciones, más de lo que repite sola: «parar la grabación a mano…» (`page.waitForEvent: Timeout 45000ms exceeded while waiting for event "download"`; arreglado en la 307, volvió con la carga), «vista de texto: árbol con teclado…» (`la región viva no cuenta los commits con tag: Commits con release: 3. PRs abiertos con CI fallando: 1. Forks activos: 2`, una forma nueva: el resumen sin los tags), «vista de texto: filtra por rama…» (`al abrir, la región viva ya anuncia algo más que los tags y releases`, con el mismo texto), «lo que llega mientras se ve la 2D…» (`acumuló 1 efectos y 0 commits por desvanecer`), «abre la búsqueda ya escrita…» (`?q= no lista resultados`) y «cambios de un commit: un clic en el grafo…» (un error de la app, arreglado en la 319); repetidas esas tres secciones, «salud del repo…» (`{"a":4,"b":14,"base":0,"dim":16,"baseSha":"3d86cde","baseDibujado":false,"dibujados":34}`, la octava medición que apoya su hipótesis), «filtro por ruta…» (`52 atenuados de 52 («inválidas», Commits que tocaron «inválidas»: 5; el commit 8e3a861 está dibujado)`) y otra vez «abre la búsqueda ya escrita…», que después pasó 3 de 3 sola: la demo siembra su azar con `Date.now() % 100000` en cada carga (`js/sources/demo.js`), así que la palabra de la primera carga puede no estar en la segunda, lo que apoya su hipótesis. En la segunda puerta de la 318 (carga de 4 a 6), en verde al repetir su sección: «salud del repo…» (`{"a":3,"b":18,"base":0,"dim":22,"baseSha":"2bb6e36","baseDibujado":false,"dibujados":43}`, la novena), «filtro por ruta…» (`quitar el filtro no deja el grafo como estaba`) y, nuevo, «avisos en mazo: el más nuevo entero y los anteriores asomando detrás…» (`profundidades:  (se espera un solo aviso al frente)`: ningún aviso a la vista al medir, en la primera repetición de la sección). En la puerta de la 319 (carga de 1 a 4), en verde al repetir su sección: «avisos en mazo…» otra vez, con otro fallo (`el mazo no se pliega: al frente 60 px, detrás 16, 61 px`), y «lo que llega mientras se ve la 2D…» (`acumuló 1 efectos y 0 commits por desvanecer`: la cola de la 3D, `window.__g3.pending`, que el arreglo de los efectos del 2D no toca). En la puerta del PR del grafo 3D (2026-11-30, una sesión fuera del loop, que solo tocó la 3D), «vista de un PR…» falló una vez de otra forma, `elementHandle.focus: Element is not attached to the DOM` (una punta del 2D que la demo viva repintó entre listarla y enfocarla), y pasó al repetir su sección; en la segunda puerta de ese PR, ya con `dev` integrado (el modo anfitrión), otra vez igual, junto con «salud del repo…» (`{"a":4,"b":12,"base":0,"dim":13,"baseSha":"f9440f2","baseDibujado":false,"dibujados":29}`, otra medición que apoya su hipótesis) y «filtro por ruta…» (`40 atenuados de 40 («ejecuciones», Commits que tocaron «ejecuciones»: 4; el commit fa378bc está dibujado)`), los tres en verde al repetir su sección; y en la del PR siguiente (los detalles del grafo 3D), «vista de un PR…» otra vez igual, también en verde al repetir su sección; y en la del PR de «Mis repos» (2026-12-02, otra sesión fuera del loop, carga de 3 a 4), otra vez igual, también en verde al repetir su sección; y en la del PR de las partes plegables del tablero de agentes (2026-12-07, otra sesión fuera del loop, que solo tocó el tablero y el pliegue de la actividad en TV), otra vez igual, también en verde al repetir su sección. En la 321 (2026-12-07, la rotación de doce repos en 4 CPU, con carga de 8 a 29), en la puerta: «salud del repo…» (`{"a":5,"b":21,"base":0,"dim":13,"baseSha":"da37d18","baseDibujado":false,"dibujados":39}`, la novena medición que apoya su hipótesis), «filtro por ruta…» (`quitar el filtro no deja el grafo como estaba`) y «el interruptor de columnas también pone…» (`al apagar las columnas también se fueron los mensajes de los commits`), las tres en verde al repetir su sección; y en «Escritorio (1280×800)» sola, con el `js/digest.js` de `dev`, otra vez «salud del repo…» (`{"a":8,"b":26,"base":0,"dim":15,"baseSha":"7d99639","baseDibujado":false,"dibujados":49}`, la décima), «filtro por ruta…» igual y «avisos en mazo…» (`page.hover: Timeout 30000ms exceeded`: un aviso tapaba el puntero). Ya arreglados: la cascada de «Escritorio (1280×800)» tras la grabación (305), los avisos con el foco (306), la ficha de un commit de agente (291) y, en la 307, «parar la grabación a mano…» (su tope fijo de 5 s contaba lo que tarda Playwright en dar el clic) y «?ocultar= y ?solo=…» («Ver todas» se comparaba con las ramas de otra carga de la demo viva) y, en la 317, «vista de texto: árbol con teclado…» (306, 308 y 317: `{"named":0,"chips":0,"total":0}`: la demo viva, pasados unos minutos, pasa ratos sin ningún PR abierto, 17 de 95 muestras en 8 min; ahora espera a que tenga uno y la pausa, `quietaConPr` en `tools/smoke.mjs`, como «vista de un PR…»). En la 325, «filtro por autor: el grafo y el árbol de texto…» y «vista de un PR…» (`elementHandle.focus: Element is not attached to the DOM`: la punta se redibujó entre el `$$` y el foco), las dos en verde al repetir su sección. En la 339 se arregló esa forma de «vista de un PR…»: un repintado del 2D (un cambio de idioma vuelve a crear las 6 etiquetas) entre listar las puntas y enfocarlas las suelta, medido con un script del scratchpad (`antes: elementHandle.focus: Element is not attached to the DOM`, `ahora: ok`). Ahora ese paso y `openBranchTip` buscan cada punta por su rama justo antes de usarla y, si se soltó en ese instante, la buscan otra vez (`cadaPunta` en `tools/smoke.mjs`). Su otra forma, `ninguna ficha de rama con PR trae…`, sigue abierta. Lo que enseñaron: antes de suponer, medir el paso solo, repetido y con la demo corriendo lo que corre en su sección (un script en el scratchpad con la lógica del paso), porque las hipótesis del repintado fueron falsas dos veces (291 y 307); y la demo viva crea y fusiona ramas desde el primer segundo (de 6 a 5, 7 u 8 etiquetas en los primeros 6 s, y `feature/login` se fusiona hacia los 5 s), así que un paso no compara cuentas tomadas en dos momentos o en dos cargas sin `quieta()`. En la 330 (2026-12-16, cinco sesiones de la rotación a la vez) falló una vez «vista de un PR: la ficha de una rama con PR muestra su descripción y comentarios al pulsar…» (la demo, sección que el cambio de Gerrit no toca) y pasó al repetir su sección. En la 348 (2026-12-22, una sola sesión en la máquina) falló una vez «a 320 px, una etiqueta 3D tapada por otra no recibe el toque (sigue accesible con Tab)» (`ninguna etiqueta quedó tapada: el caso no se probó`: la demo viva no dejó ninguna etiqueta encima de otra en ese momento; la sección que el cambio de la vista de texto no toca) y pasó al repetir su sección. En la 352 (2026-12-22), «avisos en mazo…» otra vez (`el mazo no se pliega: al frente 60 px, detrás 61, 16 px`, como en la 319), en verde al repetir su sección. Reproducción: `node tools/smoke.mjs` repetido, con la máquina cargada → una de esas líneas.
2. [Deuda] Dos pasos ajenos del smoke fallaron en las puertas de la iteración 258 (2026-11-11), cada uno en una corrida
    distinta y en secciones que el cambio no toca: «el interruptor de columnas pone «SHA · autor · fecha» junto a los
    commits del 2D…» (`page.click: Timeout 30000ms exceeded`: un `<dialog open id="search">` tapaba el clic, o sea que un
    paso anterior dejó abierto el diálogo de búsqueda) y «al llegar a una galaxia, el lector de pantalla oye el nombre una
    vez y sin glifos» (lo que se lee cambió 4 veces: el «hace 5 s» del resumen se actualizó y entró en otra galaxia
    mientras se medía). Hipótesis: el primero, un diálogo que el paso anterior no cierra (cerrarlo al empezar el paso); el
    segundo, el reloj relativo que repinta la región viva (fijar el tiempo o medir solo hasta el primer cambio de galaxia).
    En la puerta del PR de «Mis repos» (2026-12-02, una sesión fuera del loop, carga de 3 a 4) volvió el segundo, igual
    (cambió 4 veces, de «Entrando en develop…» a «Entrando en main…»), y pasó al repetir su sección.
    Reproducción: `node tools/smoke.mjs` repetido → `el interruptor de columnas…: page.click: Timeout 30000ms exceeded` o
    `al llegar a una galaxia…: lo que se lee cambió 4 veces`.

### Baja

3. [Deuda] `tools/i18n-add.mjs`: los textos nuevos entran a los 40 idiomas desde un JSON
    `{clave: {en, es, …}}` (plurales como objeto) en un solo paso, tras `--despues=clave` o reemplazando,
    todo o nada (valida los 40 códigos de `LOCALES` y el ancla antes de escribir), escapa comillas y
    corre `check-i18n` al final; `--verificar` solo informa. Pruebas sobre una copia temporal de
    `js/locales`. Motivo: #51 tocó los 40 archivos y cada uno se leyó entero antes de editarlo.
4. [Deuda] Más pruebas: modo GraphQL y mapeo de eventos (`mapEvent`) con la API simulada; separar
    `github.js` (1.200 líneas) en HTTP/cuota, los tres modos y el mapeo.
5. [Deuda] `CHANGELOG.md` desde los títulos de PR (`git log --format=%s`, los que terminan en `(#N)`) y
    versión en `package.json` en cada iteración de mantenimiento; el tag y el Release con instaladores
    los hace Benjamin (sin credencial para crearlo ni instaladores en este entorno). Sin regla
    bloqueante en `--check`.
6. [Deuda] Guarda de las cifras de «Validado:»: comparar `(\d+) pruebas` y `(\d+) e2e` de la última
    entrada con `node --test` y `npx playwright test --list --grep-invert @lento`, como aviso y con un
    flag `--sin-suites` que pasen `loop.test.mjs` y `npm run check` (evita la recursión).
7. [Deuda] `node tools/smoke.mjs` solo no encuentra Chromium en la sesión cloud (Playwright pide
    `chromium_headless_shell-1243` y hay `1194`) y sale 1; con `PLAYWRIGHT_CHROMIUM_PATH` pasa, y
    `tools/audit.mjs` ya lo resuelve con `chromiumPath()`. Que el smoke use la misma búsqueda.
    Reproducción: `node tools/smoke.mjs` → `browserType.launch: Executable doesn't exist at …1243…`.
8. [Deuda] `node tools/audit.mjs` no admite correr un solo escenario: probar uno nuevo cuesta ~75 s de la
    completa. Añadir `--escenario <nombre>`.
    Reproducción: `node tools/audit.mjs --escenario celular-320-3d-mil` → `opción desconocida: --escenario`.
9. [Deuda] `tools/audit.mjs --langs` repite un mismo hallazgo en cada idioma (84 fuera de la base por una sola
    regla CSS a ≤560 px): agrupar por firma y mostrar «× N idiomas» para que la causa se lea de una vez.
    Reproducción: una regla que desborde `#st-prs` a ≤560 px → `node tools/audit.mjs --langs` → 84 hallazgos `borde`.
10. [Errores] Práctica de git: el resto de los comandos sigue aceptando banderas que no conoce, como `add` hasta la
    iteración 343: `commit`, `branch`, `checkout`, `switch`, `reset`, `restore`, `rm`, `mv`, `stash`, `log` y `status` toman
    `--zzz` sin quejarse, y los que cambian algo lo hacen de verdad: `commit --dry-run -m x` crea el commit, `rm -n a.txt`
    lo borra y prepara el borrado, `stash -p` guarda todo, `reset -p HEAD` y `restore -p a.txt` sacan todo de lo
    preparado. Negarse con el `error: unknown switch`/`unknown option` de git y su `usage:`, como ya hacen `add`, `tag`,
    `clean`, `push`, `fetch` y `pull`. Reproducción: `node --test` con `touch a.txt`, `add .`, `commit --dry-run -m x` →
    la rama avanza; `rm -n a.txt` → `a.txt` queda borrado. (Iteración 343, con una sonda de `--zzz` en cada comando.)
11. [Seguridad] `npm audit` da 10 avisos (5 altos, 5 moderados) en dependencias de desarrollo que arman el instalador,
    ninguna dentro de la app. En la iteración 351 (2026-12-22): `tar` 7.5.24 (alto, GHSA-p96f-8xj2-g85p), que
    `app-builder-lib` y `node-gyp` piden en `^7` (el arreglo está en la 8.0.2); `plist` (alto), por `@electron/osx-sign` y
    `@electron/universal`, lo que firma y junta el instalador de macOS; y `minimatch` y `semver` (moderados), por
    `app-builder-lib` y sus vecinos. `npm audit fix` no cambia nada, y `npm audit fix --force` bajaría `electron-builder` a la 24.
    `electron-builder` 26.18.0 sigue siendo la última (`npm view electron-builder version`, 2026-12-22). Se van cuando
    `electron-builder` suba sus rangos: mirar en cada auditoría de Seguridad `npm view electron-builder version`,
    subirlo fijado exacto con su piso en `PISOS_DESARROLLO` de `tools/electron.test.mjs` y comprobar que
    `npx electron-builder --linux AppImage --publish never` siga armando el AppImage. Un `overrides` de `tar` a la 8 no:
    es una mayor por debajo del instalador, sin cómo probar los de macOS y Windows aquí. Reproducción: `npm audit` →
    `10 vulnerabilities (5 moderate, 5 high)`.
12. [Errores] Avisos a Discord (`payload`): el cuerpo se corta a 2.000 caracteres después de armarlo, así que un detalle
    largo se lleva la línea `<enlace>` del final (el aviso queda sin enlace). Recortar título y detalle antes y dejar el
    enlace siempre. Reproducción: `payload('discord', {title: 'x'.repeat(5000), url: 'https://github.com/a/b'})` →
    `content` sin `<https://github.com/a/b>`.
13. [Deuda] Los PRs pospuestos del Launchpad vencidos (y los de PRs ya cerrados) quedan en `graphbranch:prsnooze` hasta
    que se pospone o se fija otro: `setPrSnooze` (`js/app.js`) es lo único que limpia. Inocuo (`liveSnoozes` los ignora),
    pero crece sin tope. Limpiar también al leer. Reproducción: posponer un PR, adelantar el reloj un día y recargar →
    la entrada sigue en `localStorage`.
14. [Errores] Práctica de git: `stash pop` y `stash apply` devuelven un archivo nuevo que estaba preparado como «modified»
    sin preparar (todo va a `work`), cuando git lo deja preparado como «new file»; `stash show` lo deja ver: tras el pop y
    otro `stash`, el archivo sale con `M` y no con `A`. Devolver `entry.added` a `staged` como `{ file, isNew: true }`.
    Reproducción: `touch --new n.txt`, `add n.txt`, `stash`, `stash pop`, `stash`, `stash show --name-status` → `M\tn.txt`.
    (Revisión OMC de la iteración 264.)
15. [Errores] Práctica de git: una rama puede llamarse `HEAD`: `validName` (`js/gitsim.js`) la acepta, así que
    `branch HEAD`, `branch -m main HEAD` o `branch -c main HEAD` la crean, cuando git dice `fatal: 'HEAD' is not a valid
    branch name`. Rechazarla en `validName`. Reproducción: `branch -c main HEAD` → sale bien y `branch` lista `HEAD`.
    (Revisión OMC de la iteración 269.)
16. [Seguridad] Avisos a Slack: sin un webhook real no se comprobó (iteración 271) si Slack muestra `&amp;`, `&lt;` y `&gt;`
    como `&`, `<` y `>` dentro de un bloque `plain_text` (si no, un título con `&` se vería escapado), ni si un flujo de
    Workflow Builder da formato `mrkdwn` a la variable `text` (le llega sin bloques; un `*` de un título se notaría). Probarlo
    con un webhook de prueba en la próxima auditoría de Seguridad con red. Reproducción: `payload('slack', {title: 'a & b'})`
    → `blocks[1].text.text` es `a &amp; b`.
17. [Errores] Salud del repo: las estrellas y los forks nuevos de «esta semana» no avisan si la actividad cargada tampoco cubre los últimos 7 días enteros (un repo muy activo cuyo feed de 300 eventos cabe en 2 días): la línea dice «3 esta semana (la anterior no está cargada entera)» y da a entender que la actual sí lo está. Arreglo propuesto: un `fullWeek` (alguna actividad de hace 7 días o más) y, sin él, una variante «al menos {week} esta semana» (40 idiomas). Reproducción: `compute` con actividades solo de las últimas 48 h → `stars: { week: 3, prev: null }`, sin nada que diga que la semana actual está a medias. (Revisión OMC de la iteración 279.)

18. [Deuda] Smoke de la salud: el paso del factor de ausencia (`tools/smoke.mjs`, `#hl-absence`) lee las cifras con `\d+`, así que con un separador de miles («12.345 commits») tomaría 12 y daría un falso rojo (personas ≤ autores ≤ commits); la demo es chica y hoy no pasa (revisión de la iteración 280). Reproducción: en el paso, el texto «3 de 8 autores, en 12.345 commits cargados» falla. Arreglo: quitar los separadores antes de comparar o leer `compute(...).absence` por la página.

19. [Errores] Salud del repo: al llegar después de abrir el panel los forks, las líneas por semana, los despliegues o el primer commit de los PRs, `renderHealth` (`js/app.js`) rehace el panel entero y borra lo que la persona ya pidió en él: el resultado de «Comparar ramas» (`#cmp-out`), el de los choques (`#hl-clash-out`) y las ramas elegidas en los dos selectores (el foco ya se conserva desde la iteración 283). Rehacer solo las secciones de datos, o volver a poner lo pedido. Reproducción: API simulada que tarda 3 s en `/stats/code_frequency`, `index.html?repo=o/r&health=1`, comparar dos ramas antes de que llegue → `#cmp-out` vacío.

20. [Accesibilidad] Salud del repo: la línea «GitHub todavía está calculando las líneas por semana» (`#hl-codepending`) aparece después de abrir el panel, cuando responde el 202, sin región viva: quien usa lector de pantalla no se entera de que hay que volver a abrir el panel (WCAG 4.1.3, menor). Anunciarla con un `role="status"` que exista desde la apertura. Reproducción: API simulada con 202 en `/stats/code_frequency`, `?repo=o/r&health=1` → `#hl-codepending` sin `role`/`aria-live` ni ancestro vivo.

21. [QA] La práctica a mitad de un conflicto de merge (iteración 289, revisión): `restore login.js` y `restore .` salen bien sin hacer nada y `restore --staged login.js` da «pathspec did not match» (git: `error: path 'login.js' is unmerged`); `reset --soft` funciona y vacía la fusión (git: `fatal: Cannot do a soft reset in the middle of a merge.`, igual que ya pasaba con `merge --no-commit`); `pull` hace el fetch y después dice «Already up to date.» o «You have not concluded your merge» (git: `error: Pulling is not possible because you have unmerged files.` sin traer nada); `stash` a secas da el error de `checkout` y no el «Cannot save the current index state» de git. Reproducción: `?practice=16`, `merge feature` y cada comando.

22. [Seguridad] El sha de un padre entra literal en la consulta GraphQL de historia (`object(oid: "…")` de `historyQuery` en `js/sources/github.js`, de antes y que ahora usa también «Cargar más»; iteración 293, revisión de seguridad): una API hostil (un `?api=` de GitHub Enterprise comprometido) podría cambiar la consulta, aunque solo hacia su propio host, con el mismo token y sin mutaciones. Reproducción: un commit falso con `parents: [{ oid: 'x") { __typename } } #' }]` en una prueba de `tools/github.test.mjs` y mirar la consulta enviada. Arreglo: pasar los oid como variables `GitObjectID!` (o validarlos como hex de 40).
23. [Errores] La práctica a 320 px: las cartas de comandos bajo la terminal (`#practice .pr-cards`, `button.pr-card` con
    su `code` y su `span.pr-card-desc`) se salen del borde en es, ar, de y ta (12 hallazgos `borde` de la auditoría
    completa en la iteración 295, fuera de la base; la de la puerta no corre ese escenario). Reproducción:
    `node tools/audit.mjs` → `Baja [Errores] borde · practica-320-es · #practice > div.pr-cards[role=toolbar] > button.pr-card`.
24. [Errores] «Pull requests sin ninguna revisión hace más de 7 días» (`unreviewed` de `js/health.js`) cuenta en
    Codeberg, Forgejo, Bitbucket y Bitbucket Data Center cada PR abierto de más de 7 días que no es borrador, aunque esas
    fuentes no digan si se revisó: su `mapPull` no trae `review` ni votos y su actividad no trae revisiones
    (`givesReviews()` en false, iteración 300). Encontrado en la revisión de la iteración 300: el tiempo de ciclo por
    etapas ya lo dice para esas fuentes; esta lista, no. Arreglo posible: con `givesReviews()` en false, la lista dice que
    la fuente no da revisiones, como el tiempo de ciclo (o se lee el estado de revisión de su API, si lo tiene).
    Reproducción: `node --test` con `compute()` sobre un PR de 10 días sin `review` y sin actividad → `unreviewed.total`
    1; en la app, `?repo=codeberg:…` con un PR de más de 7 días → sale en la lista.
25. [Errores] El borrador de notas de la versión (`releaseNotes` de `js/digest.js`, iteración 302) cuenta a quienes
    contribuyeron por su clave (la cuenta o, sin ella, el nombre), así que la misma persona puede salir dos veces: como
    `@bob` (autor del PR, por su cuenta) y como «Bob Smith» (sus commits firmados sin cuenta). Encontrado en la revisión
    de la iteración 302. Arreglo posible: unir un nombre sin cuenta con la cuenta cuyos commits cargados firma ese mismo
    nombre. Reproducción: `node --test` con `releaseNotes()` sobre un PR de `bob` (actividad con `author.login`) cuyos
    commits traen `author: { name: 'Bob Smith', login: null }` → `people.rows` con `bob` y `Bob Smith`.
26. [QA] Un repo local (escritorio) cuyo `git` falla (`err.gitLocal` de `js/sources/local.js`) sale con `kind: 'http'`, así que
    desde la iteración 303 el indicador dice «Error del servicio» (antes, «Sin conexión»): mejor, pero no hay servicio de por
    medio. Arreglo posible: su propio `kind` (`git`), que `local.js` siga tratando como hoy donde mira `'http'`, y un rótulo
    «Error de git» en los 40 idiomas. Reproducción: `toError({ message: 'fatal: bad object' })` de la fuente local →
    `kind: 'http'` → `U.statusKey` da `status.errorService`.
27. [Errores] El modo TV a 320 px: la barra de arriba (`#tv-bar`, con `position: absolute`, `right: 12px` y sin ancho
    máximo) crece hacia la izquierda con el texto de «Salir del modo TV» y deja fuera de la pantalla, sin poder tocarlo,
    «Agentes e interacciones» en 37 de los 40 idiomas (todos menos coreano y chino), y también «Pausar» en 14 y «Sonido en
    cada alerta» en griego y tamil; a 390 px pasa en griego y tamil, y con un repo de GitHub en tamil la página se desborda
    21 px. La auditoría no lo ve: no corre el modo TV a esos anchos (QA de la iteración 315). Arreglo posible: un ancho
    máximo y, a ≤ 560 px, «Salir del modo TV» solo con su ícono (con su nombre accesible), o la barra en dos filas.
    Reproducción: Playwright a 320 × 844 con `index.html?lang=es&tv=1` → `#tv-agents` de -26 a 8 px (`#tv-bar` de -31 a
    287).
28. [Accesibilidad] El modo TV en 3D: la etiqueta de rama que tiene el foco (`.g3-head`, a la que se llega con Tab) se
    oculta con `display: none` cuando la cámara del modo TV la saca de cuadro (`placeLabels` de `js/graph3d.js` solo
    guarda la de la rama resaltada de quedar tapada, no de salir de la pantalla), y el foco cae al `body` (WCAG 2.4.3 y
    2.4.7): en la demo a 1920 × 1080, 5 de 8 veces en español y árabe, de 1 a 9 s después de llegar con Tab. Sin el modo
    TV la cámara no se mueve sola y el foco se queda (0 de 4). Arreglo posible: con el foco en una etiqueta, el recorrido
    de la cámara del modo TV se detiene, o el foco pasa al contenedor del grafo en vez de caer al `body`. Reproducción:
    `?tv=1`, Tab hasta una `.g3-head` y mirar `document.activeElement` en cada cuadro → `BODY` a los pocos segundos.
29. [QA] Sin red (`navigator.onLine` en false), un repo de GitHub, GitLab, Codeberg o Bitbucket dice el error genérico
    de red: «No se pudo conectar con api.github.com. Revisa la conexión; si abriste GraphBranch dentro de un visor que
    bloquea la red, usa la versión de GitHub Pages o el archivo local», cuando el navegador ya sabe que no hay red (el
    indicador dice «Sin conexión» y la fuente espera el evento `online` para reintentar, `js/sources/github.js`): la
    segunda mitad manda a buscar una causa que no es. Arreglo posible: con `offline`, un texto propio («Sin conexión a
    internet: GraphBranch vuelve a intentarlo cuando vuelva la red», 40 idiomas). Reproducción: con el service worker
    instalado, `context.setOffline(true)` y `index.html?repo=acme/web` → el panel de error dice la frase del visor.
30. [QA] Con un repo que no es de GitHub (Hugging Face, Azure DevOps, GitLab…), la caja del repo de la barra de arriba
    dice `dueño/nombre` sin su prefijo (`nameOf` de `js/app.js`) detrás de un `github.com/` fijo (`.repo-prefix` de
    `index.html`): se lee como el repo de GitHub de ese nombre, y pulsar «Conectar» sin tocarla abre ese repo de GitHub
    en otra pestaña. Visto en la QA de la iteración 320. Arreglo posible: la caja con el nombre que se guarda
    (`savedName`, con su prefijo) y el prefijo visible con el servidor de la pestaña (o ninguno). Reproducción:
    `index.html?repo=huggingface:openai-community/gpt2` (o `?repo=azure:acme/web/api`) → `#repo-input` dice
    `openai-community/gpt2` y `.repo-prefix`, `github.com/`; «Conectar» abre `openai-community/gpt2` de GitHub.
- Ideas menores de la auditoría de la iteración 6: la caché de archivos de las galaxias limita
  entradas y no tamaño (`galaxy.js:1987`); el contenedor 2D enfocable no tiene rol ni nombre (`graph.js:306`); las marcas
  de la brújula del mundo abierto son botones que se mueven y ocultan cada cuadro (`world.js:849`).
31. [Errores] Los avisos de seguridad publicados de la salud (ítem 237) desaparecen en silencio con un token de grano fino sin el permiso de avisos: GitHub responde 403 «Resource not accessible» y la fuente lo toma como «sin avisos que mostrar», aunque los avisos publicados de un repo público los ve cualquiera. Reproducción: `tools/github.test.mjs`, «avisos de seguridad: un 404 o un 403…», el caso 403 con token. Arreglo posible: ante un 403 con token en un repo público, repetir la consulta una vez sin token, o decirlo como Dependabot («sin permiso»). (Revisión de la iteración 328.)
32. [Rendimiento] Sin GPU, la demo en 3D a 1280×800 dibuja de 15 a 21 cuadros por segundo, y casi todo el cuadro es el
    dibujo: en un perfil de CPU de 6 s, `(program)` (el rasterizador) se lleva 5,97 s y el JS del cuadro (`frame`,
    `placeLabels`, `setStyle`, three.js) menos de 0,1 s. Medir qué cuesta en el dibujo (llamadas, relleno, los efectos):
    `adapt` (`js/graph3d.js`) solo baja la resolución, y a 1280×800 con densidad 1 ya está en su piso (`dprMin`), así que
    sin GPU no tiene a dónde bajar. Con GPU no se midió.
    Reproducción: un script de Playwright con `Profiler.start` de CDP sobre la demo en 3D, 2 s después de cargar, 6 s
    (iteración 347: `5966.3 ms (program)`, `6.6 ms frame js/graph3d.js`).
33. [Rendimiento] El reloj del tablero de agentes (`tickClock`, `js/app.js`) crea un `Intl.DateTimeFormat` nuevo cada
    segundo para el día de la semana: guardarlo por idioma. Sin medir (con el tablero abierto, uno por segundo).
    Reproducción: leer `put` en `tickClock`.
34. [Rendimiento] El panel de actividad pide el sitio de Jira de cada elemento al dibujarlo (`GB.jira.siteFor(a.repo)` en
    `makeItem`, `js/feed.js`: `localStorage`, `JSON.parse` y `new URL` por elemento), y al cambiar de idioma o guardar un
    sitio se rehacen hasta 1000: guardarlo por repo en cada `render`. Sin medir (iteración 344). Reproducción: leer
    `makeItem`.
35. [QA] Un proyecto vacío de GitLab (sin ningún commit) no dice «Repo vacío»: la carga termina sin error, «en vivo» y con 0 ramas, mientras GitHub (por REST y, desde la iteración 355, por GraphQL) da el rótulo y reintenta con calma.
    Ver también Codeberg, Bitbucket y Azure DevOps, que tampoco usan `err.empty`. Reproducción: en `tools/gitlab.test.mjs`, `connect(fakeGitLab())` sin ningún `push` y `src.cycle()` → `errors` vacío y `src.status.state` `live`.
## Bitácora

Las entradas anteriores están en [`docs/BITACORA.md`](docs/BITACORA.md) (las lleva `node tools/loop.mjs --rotar`); el loop lee las dos.

### 2026-12-22 · Iteración 341 · Expansión · Fuentes

- **Capacidad nueva: los cambios abiertos de Gerrit, como ramas cortas en el grafo** (ítem 242 de la hoja de ruta, su primer tramo; la historia por gitiles pasa al ítem 243). En la app de escritorio, los 20 cambios abiertos de actividad más reciente de un proyecto de Gerrit se dibujan como una rama corta, `change/N`, en su último patchset. La rama sale del commit de la rama de destino sobre el que se subió, y su PR va unido a ella. El patchset y sus padres llegan con la misma lista de cambios (`o=CURRENT_REVISION&o=CURRENT_COMMIT`), sin pedir el commit suelto; los padres que falten, del commit sobre el que se subió, se piden con las consultas del ciclo. Un patchset nuevo mueve la rama y se cuenta como force-push, porque es una enmienda. Al fusionarse o abandonarse, la rama se va sin un aviso de «rama borrada», que contradiría al del PR. Los cambios entran antes que las ramas en cada ciclo, así que aparecen desde la primera carga. Los demás cambios siguen como PRs solos. El tramo de gitiles toca el filtro de hosts y rutas del proceso principal (otro host, otra ruta), así que pide su plan por consenso: queda como ítem 243.
- **Pruebas que fallan sin la capacidad:** `node --test tools/gerrit.test.mjs`. «cada cambio abierto se dibuja como una rama corta desde su padre…»: el patchset como rama, su padre, el padre que faltaba pedido aparte, un cambio sin patchset que queda como PR, el patchset no pedido suelto, el patchset nuevo como force-push y el fusionado que se va sin aviso de rama. «se dibujan como rama los 20 cambios abiertos más recientes…». «con un filtro de ramas que no los deja, los cambios quedan como PRs solos; y un cambio nunca es la rama por defecto», de la revisión. Y la e2e de escritorio «Gerrit: … y su cambio abierto como una rama corta» (el Gerrit falso con un cambio: su punta `change/7` y 4 commits en el 2D). Las dos primeras y la e2e, en rojo con el `js/sources/gerrit.js` de `dev`.
- README: Gerrit suma los cambios abiertos como ramas cortas (la función y la Estructura).
- QA: la e2e de escritorio de Gerrit (con `xvfb-run`) y las 18 pruebas de la fuente; auditoría: no toca la página (la fuente de Gerrit solo corre en la app de escritorio).
- Skills: no aplica: la API REST de Gerrit ya la usaba la fuente (dos opciones más de la misma consulta).
- Arena: no aplica: una forma dada por la API (`current_revision` con su commit).
- Guías: ninguna: la fuente y su prueba siguen las de la primera entrega (iteración 330).
- OMC: plan=— · revisión=6 hallazgos (3 arreglados, 3 dichos), de un revisor en subagente sobre `git diff origin/dev...HEAD` en los dos ejes y en seguridad (los datos del servidor: el patchset solo entra con un SHA válido, el número es un entero, sin claves de prototipo), sin CRITICAL ni HIGH: MEDIUM, sin HEAD ni main ni master la por defecto podía ser un `change/N` (ya no); MEDIUM, con un filtro de ramas el cambio se cargaba igual y su PR quedaba unido a una rama que no se dibuja (ahora queda como PR solo, con prueba); LOW, una rama real llamada `change/N` gana y su PR se le une; LOW, la cifra de ramas cuenta también los cambios dibujados; LOW, en la primera carga los padres de los cambios gastan consultas del ciclo antes que la historia de la por defecto · verificación=—
- Reclamo: loop/341, sin colisión
- Issues: sin pedidos (#438 espera a Benjamin con GB-7)
- Validado: 1047 pruebas (`node --test`), frontera, smoke, i18n (0 errores), auditoría (0 hallazgos nuevos, 0 conocidos) y 38 e2e en verde.
- **Siguiente:** iteración 342, expansión: ítem 201 (Resumen de la semana de la organización: quién cerró más issues, Salidas)

### 2026-12-22 · Iteración 342 · Expansión · Salidas

- **Capacidad nueva: quién cerró más issues en el resumen de la semana de una organización** (ítem 201 de la hoja de ruta, parte del ítem 189). El resumen de una organización, en Markdown y en imagen, suma tras «Issues cerrados» la línea **Quién cerró más**: hasta 5 cuentas. La misma cuenta suma los issues que cerró en cada repo seguido. Cada issue cuenta una vez en el suyo, para quien lo cerró último en la semana, como en el resumen de un repo. Los cierres sin autor no cuentan, y los nombres van escapados en el Markdown. Sale de lo ya cargado, sin consultas, y usa la etiqueta que ya tenía el resumen de un repo («Quién cerró más», en los 40 idiomas): no hay texto nuevo. Sin cuentas, o sin issues cerrados, la línea no sale.
- **Pruebas que fallan sin la capacidad:** `node --test tools/digest.test.mjs`, «organización: suma quién cerró más issues entre los repos seguidos…». Usa issues cerrados de dos repos: uno cerrado dos veces, el mismo número en dos repos, uno sin autor, uno fuera de la semana, más de 5 cuentas, un nombre con caracteres de Markdown y la etiqueta vacía. Está en rojo con el `js/digest.js` de `dev`.
- README: el resumen de una organización suma quién cerró más.
- QA: el resumen de una organización en Markdown y en imagen, con las pruebas de `digest` (las líneas de la imagen y su orden); auditoría: la de la puerta.
- Replica: paridad, sin pasada nueva (la del 2026-12-14 sigue vigente): 97/100, must hechos 13 de 13; ítem 244 (la fila «Issues de rastreadores», a medias). Repuesta la hoja de ruta de 9 a 15 con los ítems 244 a 249: la tabla de ideas de `docs/investigacion.md` ya no tenía candidatas sin ítem, y salieron de Replica y de la columna «Siguiente» del Mapa de alcance (que nombraba el CI de GitLab en el resto de las ramas, ya hecho en #305, y quién cerró más, este ítem). Quedan 3 pendientes de alcance 2 o 3 (243, 244 y 245), no los 5 que pide la reposición: va a Para Benjamin.
- Skills: no aplica: una línea más del resumen, con la maquinaria de «quién abrió más».
- Arena: no aplica: la forma la da «quién abrió más», que ya suma entre repos igual.
- Guías: ninguna: una línea del resumen con su prueba de `node --test`, como sus vecinas.
- OMC: plan=— · revisión=— (doce líneas que repiten la suma de «quién abrió más» con los cierres de issues ya contados por repo) · verificación=—
- Reclamo: loop/342, sin colisión
- Issues: sin pedidos (#438 espera a Benjamin con GB-7)
- Validado: 1048 pruebas (`node --test`), frontera, smoke, i18n (0 errores), auditoría (0 hallazgos nuevos, 0 conocidos) y 38 e2e en verde.
- **Siguiente:** iteración 343, mantenimiento · Errores: pendiente 10 (Práctica de git: `add` ignora sin avisar las banderas que no conoce, así que `a…)

### 2026-12-22 · Iteración 343 · Mantenimiento · Errores

- **Arreglo: en la práctica de git, `add` se niega con las banderas que no conoce** (pendiente 10). `add -n .` (o `--dry-run`), que en git solo lista lo que prepararía, preparaba todo de verdad, y `add -p` también, sin aviso. Ahora `add` admite solo `-u`, `--update`, `-A` y `--all` (también juntas, y `--` antes de las rutas, tras el que todo es ruta aunque empiece con `-`) y, con cualquier otra, sale como git, `error: unknown switch `n'` o `error: unknown option `dry-run'`, con su `usage: add [-u | -A] [--] <file|.>...`, antes de tocar nada. Buscado el mismo patrón en los demás comandos con una sonda (`--zzz` en cada uno): `commit`, `branch`, `checkout`, `switch`, `reset`, `restore`, `rm`, `mv`, `stash`, `log` y `status` también lo aceptan, y `commit --dry-run` crea el commit y `rm -n` borra el archivo: van al pendiente 10 nuevo.
- **Reproducción:** `node --test --test-name-pattern="banderas que no conoce" tools/gitsim.test.mjs` → `add -n . tendría que fallar` (con `touch a.txt`, `add -n .` dejaba `a.txt` preparado).
- **Pruebas que fallan sin el arreglo:** `node --test tools/gitsim.test.mjs`, «add se niega con las banderas que no conoce, como git, sin preparar nada»: siete formas (`-n .`, `--dry-run .`, `-p`, `-p a.txt`, `-An`, `--intent-to-add`, `-f .`) fallan con el error de git y su uso y no preparan nada, y las que conoce siguen igual (`-u`, `--update`, `-A`, `--all`, `-Au` con su error de siempre, `-- a.txt`, `-A -- .`), y `add -- -u` y `add -- -n` dan el error de pathspec de git sin preparar nada. En rojo con el `js/gitsim.js` de `dev`.
- README: sin cambios (la práctica ya lista las banderas de `add` que admite).
- QA: la práctica de git con `node --test` (86 pruebas de `gitsim`) y la sonda de banderas en el scratchpad; auditoría: la de la puerta.
- Skills: no aplica: un arreglo de la práctica de git con la forma que ya usan `tag`, `clean` y `push`.
- Arena: no aplica: una sola forma obvia (negarse antes de tocar nada, como los vecinos).
- Guías: ninguna: la reproducción y la prueba siguen las de los demás arreglos de la práctica.
- Sentry: sin acceso
- OMC: plan=— · revisión=3 hallazgos (1 arreglado, 2 dichos), de un revisor en subagente sobre `git diff origin/dev...HEAD` en los dos ejes, sin CRITICAL ni HIGH: MEDIUM, `parse` tomaba como bandera lo que venía después de `--` (`add -- -u` preparaba como `add -u`; arreglado, con prueba); LOW, `add -- -p` decía «Nothing specified» en vez del pathspec (lo arregla lo mismo); LOW, `add -uu` y `add -AA` se aceptan, como en git · verificación=—
- Reclamo: loop/343, sin colisión
- Issues: sin pedidos (#381, #438 y #451 esperan a Benjamin)
- Validado: 1049 pruebas (`node --test`), frontera, smoke, i18n (0 errores), auditoría (0 hallazgos nuevos, 0 conocidos) y 38 e2e en verde.
- **Siguiente:** iteración 344, expansión: ítem 244 (Claves de Jira en los commits y en los PRs, Datos)

### 2026-12-22 · Iteración 344 · Expansión · Datos

- **Capacidad nueva: las claves de Jira de los commits, los PRs y las ramas, como enlaces a su issue** (ítem 244 de la hoja de ruta, su primera entrega). En Ajustes, el campo «Sitio de Jira de este repositorio» (se ve con un repo abierto y dice cuál) guarda la dirección del Jira de ese repo (`https://equipo.atlassian.net`, o un Jira propio, también bajo una ruta; se acepta sin `https://` y se guarda normalizada). Con ella, cada clave con forma de Jira (`ABC-123`) se vuelve un enlace a `<sitio>/browse/<clave>`: en la ficha, las del mensaje del commit en su lugar y las del nombre de la rama y del título de su PR en una línea «Jira:»; en el panel de actividad, las del título, el detalle y la rama de cada elemento, junto a él y fuera del botón que lleva al commit. No quedan enlazadas `UTF-8`, `SHA-256`, `CVE-2024-1234` ni lo pegado a otra palabra. Sin consultas ni token; sin sitio no cambia nada. Cada repo guarda el suyo en el navegador (`graphbranch:jira:<repo>`), y al guardarlo la ficha y el panel se rehacen sin reconectar. Vale también en la demo y en la práctica de git. Lo que sigue (traer las issues de Jira con su estado) no está en la hoja: la fila de Replica queda `partial`.
- **Pruebas que fallan sin la capacidad:** `node --test tools/jira.test.mjs` (5 pruebas: claves al principio, entre corchetes, varias, en ramas con `/` y `-`; lo que no es clave, de `UTF-8` a `ABC-1.2` o `ABC-012`; el sitio normalizado y los que se descartan, `http:`, `javascript:` o con usuario; el HTML con las claves enlazadas y el resto escapado; el sitio de cada repo aparte). Y el paso del smoke «claves de Jira: con el sitio del repo en Ajustes, las del commit, la rama y el panel son enlaces a su issue» (en la práctica de git: sin sitio, ningún enlace; con `equipo.atlassian.net/`, PAY-12 en el mensaje de la ficha y WEB-7 de la rama aparte, los dos en el panel fuera del botón, nada para `UTF-8`, y al borrarlo los enlaces se van). Sin `js/jira.js` fallan los dos.
- README: la función en la lista, `js/jira.js` en la Estructura, Límites conocidos (la forma que se enlaza, las que quedan fuera y dónde no se ve) y Seguridad (solo `https` sin credenciales, nada se envía a Jira, la CSP no cambia).
- QA: Ajustes con el campo nuevo, la ficha de una rama y el panel de actividad, con un script de Playwright del scratchpad contra `node e2e/serve.mjs 4173` (la práctica de git con `checkout -b feature/WEB-7-login` y `commit -m "PAY-12 arregla UTF-8 en el login"`: enlaces en el panel y en la ficha, el valor guardado normalizado, sin errores en la consola) y el paso nuevo del smoke; textos en los 40 idiomas (`node tools/check-i18n.mjs`); auditoría: la de la puerta.
- Skills: no aplica: no hay API de Jira que llamar, solo una dirección que se arma (`/browse/<clave>`).
- Arena: no aplica: una forma dada por el ítem (la dirección en Ajustes, por repo, y enlaces donde ya se ve el texto).
- Guías: ninguna: los enlaces siguen los de la ficha (`tip-link`) y del panel (`act-link`).
- OMC: plan=— · revisión=2 hallazgos (0 arreglados, 2 dichos), de un revisor en subagente sobre `git diff origin/dev...HEAD` en los dos ejes y en seguridad (el escape en `html()` y `links()`, el sitio guardado revalidado al leer, `javascript:` y comillas en la dirección, `rel` y la CSP, la expresión sin retroceso catastrófico, `graph.js` y `feed.js` sin `jira.js`), sin CRITICAL, HIGH ni MEDIUM: LOW, una ficha fijada y abierta al guardar el sitio no se rehace hasta reabrirla; LOW, el rótulo «Jira:» de la ficha va sin traducir (es el nombre del producto) · verificación=—
- Replica: paridad, sin pasada nueva (la del 2026-12-14 sigue vigente); la fila «Issues de rastreadores» sigue `partial`, ahora con las claves de Jira enlazadas.
- Reclamo: loop/344, sin colisión
- Issues: sin pedidos (#381, #438 y #451 esperan a Benjamin)
- Validado: 1054 pruebas (`node --test`), frontera, smoke (40 idiomas), i18n (0 errores), auditoría (0 hallazgos nuevos, 0 conocidos) y 38 e2e en verde.
- **Siguiente:** iteración 345, expansión: ítem 243 (Gerrit: la historia por gitiles, Fuentes)

### 2026-12-22 · Iteración 345 · Expansión · Fuentes

- **Capacidad nueva: en googlesource, la historia de Gerrit sale de su gitiles** (ítem 243 de la hoja de ruta). En la app de escritorio, un proyecto de `<x>-review.googlesource.com` trae la historia de cada rama de `<x>.googlesource.com/<proyecto>/+log/<sha>?format=JSON&n=<commits por rama>`: una consulta por tanda, con los padres y las fechas con su zona, en vez de un commit por consulta y 30 por historia. «Cargar más historia» pide la tanda siguiente igual, y cada commit enlaza a su página de gitiles (`/+/<sha>`). Si gitiles no responde la primera vez, o falla tres veces seguidas, se apaga hasta volver a abrir el repo, y se sigue commit a commit como antes; un fallo suelto (un commit que gitiles no replicó todavía) cae a commit a commit solo esa vez. Solo se propagan un corte de la fuente y la cuota. Los padres de los cambios dibujados como rama corta siguen commit a commit, con su tope de 30. Fuera de googlesource nada cambia. El proceso principal (`electron/gerrit.js`) admite, además de la API de Gerrit, solo esa forma exacta: host `<x>.googlesource.com` que no sea `-review`, tramos del proyecto sin `+`, `%` ni que empiecen con `.`, un SHA de 40 en minúsculas y la consulta `format=JSON&n=<1 a 100>`, comparada después de normalizar la URL. Forma de la respuesta verificada el 2026-12-22 contra `gerrit.googlesource.com/gerrit/+log/refs/heads/master?format=JSON&n=2`.
- **Pruebas que fallan sin la capacidad:** `node --test tools/gerrit.test.mjs`, las 6 de «gitiles: …» con un gitiles simulado (`)]}'`, `log` con padres y `next`): la historia en una consulta con `n` igual a la profundidad, sin ningún `/commits/`, la fecha en UTC y el enlace a gitiles, y «Cargar más» con otra consulta; sin respuesta la primera vez (un 404, un 200 en HTML, un rechazo del puente, como una redirección, un log vacío y uno sin la cabeza pedida), commit a commit y sin volver a pedir `+log`; un fallo suelto no lo apaga, una consulta buena reinicia la cuenta y tres seguidos sí lo apagan; un servidor que no es googlesource nunca pide `+log`; el filtro del proceso principal, con 3 rutas que entran y 21 rutas y 6 hosts que no (`%2B`, `%2e%2e`, un SHA en mayúsculas o corto, `n=0`, `n=101`, `n=01`, `&s=`, `/a/`, `/./`, `/../`, `//`, dos `/+log/`, `-review`, `.evil.io`…); y la fecha con zona negativa, positiva y `+0000`. Y la e2e de escritorio «Gerrit de googlesource: la historia sale de gitiles…» (un Gerrit falso con su gitiles: el grafo con sus 3 commits, una consulta `+log`, ningún `/commits/`, sin cookie), en rojo con el código de `dev`. El servidor falso de la e2e junta los dos hosts (`GB_GERRIT_TEST_PREFIX`), así que el host de gitiles lo comprueban solo las pruebas de `target`.
- README: Gerrit en googlesource con la historia por gitiles (la función y la Estructura), Límites conocidos (cuándo se apaga, solo googlesource, los padres de los cambios) y Seguridad (la forma exacta que admite el proceso principal).
- QA: la fuente de Gerrit solo corre en la app de escritorio: las dos e2e de Gerrit con `xvfb-run` (la de siempre, commit a commit, y la nueva) y las 25 pruebas de la fuente; auditoría: no toca la página.
- Skills: no aplica: la API de gitiles se miró en un servidor real (el formato JSON y su prefijo), sin skill que lo cubra.
- Arena: no aplica: la forma la dio el plan (una consulta de log por cabeza, con caída a commit a commit).
- Guías: ninguna: la fuente y sus pruebas siguen las de las entregas anteriores (iteraciones 330 y 341).
- OMC: plan=APPROVE (2 rondas, de un revisor en subagente en los papeles de arquitecto y crítico: en la primera, ITERATE con 1 CRITICAL —una respuesta que no es JSON o un rechazo del puente no podían dejar a Gerrit sin historia: ahora cae a commit a commit en la misma llamada—, 3 MAJOR —un 404 suelto no apaga gitiles; los padres de los cambios no inflan el grafo; la consulta y los tramos exactos— y 3 MINOR —la fecha sin `Date.parse`, decir lo que la e2e no prueba, el enlace a gitiles con su prueba—; en la segunda, APPROVE, con una nota: un corte de red de verdad cuenta para los tres fallos seguidos y apagaría gitiles en esa sesión) · revisión=5 hallazgos (4 arreglados, 1 dicho), de otro revisor en subagente sobre `git diff origin/dev...HEAD` en los dos ejes y en seguridad (el filtro probado con mayúsculas, punto final, `#`, `\`, saltos de línea y `%2B`: nada pasa), sin CRITICAL ni HIGH: MEDIUM, un log válido pero vacío o sin la cabeza pedida no caía a commit a commit y la rama quedaba sin historia (ahora es un fallo, con prueba de los dos); LOW, un proyecto con caracteres que la ruta de gitiles no admite apaga gitiles en la primera consulta (dicho en Límites); LOW, si gitiles se apaga a mitad, los commits ya cargados siguen enlazando a gitiles (dicho en Límites; la página sigue existiendo); LOW, la prueba de «nunca respondió» no exigía que se intentara gitiles (ahora cuenta en el puente y exige 1); LOW, la prueba de la fecha mal formada dependía de la zona del equipo (ahora mira ±14 h) · verificación=—
- Reclamo: loop/345, sin colisión
- Issues: sin pedidos (#381, #438 y #451 esperan a Benjamin)
- Validado: 1060 pruebas (`node --test`), frontera, smoke, i18n (0 errores), auditoría (0 hallazgos nuevos, 0 conocidos) y 39 e2e en verde.
- **Siguiente:** iteración 346, expansión: ítem 245 (Dueños del código en GitLab, Datos)

### 2026-12-22 · Iteración 346 · Expansión · Datos

- **Capacidad nueva: los dueños del código en GitLab** (ítem 245 de la hoja de ruta, segunda entrega del ítem 219). El panel de cambios de un commit de GitLab dice, bajo la ruta de cada archivo, quiénes son sus dueños según el `CODEOWNERS` de la rama por defecto, como ya hacía en GitHub. Se busca donde lo busca GitLab y en su orden: la raíz, `docs/` y `.gitlab/`, y manda el primero que existe. Se pide una vez por repo, al abrir el panel, con la memoria de 5 minutos para un fallo que ya tenía GitHub. Se lee con las reglas de GitLab: lo de antes de la primera sección es una sección sin nombre; `[Sección]`, `^[Sección]` (opcional), `[Sección][2]` (con aprobaciones) y `[Sección] @dueño…` (dueños por defecto para sus reglas sin dueños); dos secciones con el mismo nombre, sin mirar mayúsculas, son una; en cada sección manda su último patrón que coincide y se suman los dueños de todas. Un patrón sin `/` al principio vale en cualquier carpeta (`internal/README.md` también en `docs/internal/`), solo la `/` final abarca una carpeta (`/lib` es el archivo `lib`), un `/**` final es un nivel y un `**` sin `/` no cruza carpetas. Las exclusiones (`!ruta`, desde GitLab 17.11) dejan al archivo sin dueños en su sección, estén antes o después de las demás reglas. Los rangos (`[a-z]`) no se leen, como en GitHub. Reglas verificadas el 2026-12-22 en la documentación de GitLab (`doc/user/project/codeowners/_index.md` y `reference.md`).
- **Pruebas que fallan sin la capacidad:** `node --test tools/diff.test.mjs`, las 4 de «parseGitlabOwners: …» (el ejemplo de la documentación de GitLab, con `README.md` y `internal/README.md` en dos secciones; cabeceras con dueños por defecto, opcionales, con aprobaciones y repetidas, comentarios, una exclusión y patrones que no se leen; los patrones de GitLab frente a los de GitHub; los ejemplos de exclusión de la documentación, `/lib` y `docs` sin `/` final, `/**` en la raíz, `**` sin `/` y una cabecera sin nombre). Y `node --test tools/gitlab.test.mjs`, «codeOwners: busca en la raíz, docs/ y .gitlab/…» (cada una de las tres rutas, en orden y hasta la primera que existe, en la rama por defecto, una vez por repo, sin pedirlo en el ciclo, y null sin ninguna). Las 5 en rojo con el código de `dev`.
- README: los dueños del código también en GitLab (la función, Pruebas, Límites conocidos y Seguridad).
- QA: el panel de cambios de GitLab con `node --test` (las 28 de la fuente y las 19 de `diff`); la cabecera de cada archivo es la misma de GitHub, que ya mira un paso del smoke; auditoría: la de la puerta.
- Skills: no aplica: las reglas salen de la documentación de GitLab, leída entera en su sección.
- Arena: no aplica: una forma dada por el lector de GitHub (las reglas con su sección y la suma en `ownersOf`).
- Guías: ninguna: el lector sigue al de GitHub (iteración del ítem 219).
- OMC: plan=— · revisión=5 hallazgos (4 arreglados, 1 dicho), de dos revisores en subagente sobre `git diff origin/dev...HEAD` en los dos ejes y contra la documentación de GitLab, sin CRITICAL ni HIGH (la condición nueva de `codeOwners` no hace pedir nada a Codeberg, Bitbucket, Azure, las carpetas locales, Hugging Face ni Gerrit): MEDIUM, una ruta sin `/` final abarcaba la carpeta (`/lib` daba dueño a `lib/y.js`), que en GitLab solo hace la `/` final; MEDIUM, las exclusiones (`!`) no se leían y el panel mostraba dueños que GitLab no exige; LOW, `/**` en la raíz cruzaba carpetas; LOW, `**` sin `/` cruzaba carpetas; LOW, una cabecera sin nombre (`[ ]`) se unía a la sección sin nombre (ahora se salta, sigue la sección de antes; dicho); los cuatro primeros, arreglados con su prueba. Lo que GitLab sí lee y aquí no: los rangos `[ ]` (dicho en Límites) · verificación=—
- Reclamo: loop/346, sin colisión
- Issues: sin pedidos (#381, #438 y #451 esperan a Benjamin)
- Validado: 1065 pruebas (`node --test`), frontera, smoke, i18n (0 errores), auditoría (0 hallazgos nuevos, 0 conocidos) y 39 e2e en verde.
- **Siguiente:** iteración 347, mantenimiento · Rendimiento: auditoría (sin pendientes de Rendimiento)

### 2026-12-22 · Iteración 347 · Mantenimiento · Rendimiento

- **Auditoría de Rendimiento: la medida de las tareas largas mezclaba la carga con los cuadros del 3D, y la misma versión pasaba el presupuesto o no según el equipo.** La base (`--repetir 3` sobre `dev`) dio un hallazgo de presupuesto: `tareasLargasMs` 4390 (67 tareas) en `escritorio-3d`, contra el tope de 4000; la versión del 2026-12-14 (#430), medida igual en este equipo, dio 2015 (29). No es una regresión: una medida corta del mismo escenario (la demo en 3D a 1280×800, la mejor de 3) dio 18,7 fps con `dev` y 19,1 con #430, y en las dos de 15,2 a 19,1 de una corrida a otra. La medida sumaba las tareas largas desde la carga hasta el final de la ventana de 3 s de cuadros por segundo, y sin GPU el 3D va cerca de 20 fps: cada cuadro de más de 50 ms es una tarea larga, así que un 11 % menos de fps duplicaba la suma. Un perfil de CPU de 6 s del 3D lo confirma: `(program)`, el rasterizador sin GPU, se lleva 5,97 s, y el JS del cuadro menos de 0,1 s. **Arreglo**: `medidasTareas` (`tools/audit.mjs`) parte la cuenta al empezar la ventana: `tareasLargasMs` y `tareasLargas` son las de la carga, con su presupuesto (bajado de 4000 a 2500 ms: el de antes cubría las dos) y en `--comparar`, y `tareaLargaMaxMs` sigue siendo la mayor de toda la medida; las de la ventana van aparte (`tareasLargasVentanaMs`, `tareasLargasVentana`), informativas, porque esos cuadros ya los mide `fps3d`. Hallazgos nuevos: 3 pendientes Baja de Rendimiento (34: el dibujo del 3D sin GPU; 35: el reloj del tablero de agentes crea un formateador por segundo; 36: el panel de actividad lee el sitio de Jira por elemento).
- **Reproducción:** `node tools/audit.mjs --repetir 3` sobre `dev` → `Baja [Rendimiento] rendimiento · escritorio-3d · tareasLargasMs — 4390 (presupuesto: ≤ 4000)`; la misma auditoría sobre #430, en un worktree del scratchpad → `tareasLargasMs: 2015`, `tareasLargas: 29`; y un script de Playwright del scratchpad con la demo en 3D, la mejor de 3 → `{"dir":"graphbranch","fps":18.7,"tareas":70}` y `{"dir":"gb430","fps":19.1,"tareas":57}`.
- **Pruebas que fallan sin el arreglo:** `node --test tools/audit.test.mjs`, «las tareas largas de la carga se miden aparte de las de la ventana de cuadros por segundo (iteración 347)» (la carga y la ventana con cuentas fabricadas, una ventana lenta que ya no pasa el presupuesto, la ventana fuera de `--comparar` y el presupuesto de la carga que sigue diciendo 4500 ms), en rojo con el `tools/audit.mjs` de `dev` (no exporta `medidasTareas`). Mira además que la mayor sea la de toda la medida y el presupuesto de la carga, 2500 ms. La prueba de la 323 mira ahora que `medir('3d')` guarde las de la carga con `medidasTareas`.
- README: Pruebas (qué cuentan `tareasLargasMs` y `tareasLargasVentanaMs`, y por qué van aparte).
- QA: Rendimiento: base `--repetir 3` antes y `--comparar` después, con el código final: `tareasLargasMs` 4390 → 1838 (ahora solo la carga; la ventana, 3021 ms en 41 tareas), 13 → 12 hallazgos (sin el de presupuesto), y las demás medidas movidas por el equipo, que se fue haciendo más lento: carga 1302 → 1591 ms, `fps3d` 18,5 → 14,3, la mayor 198 → 256, `escena3dUs` 103,7 → 77 (−26 %), memoria 17 → 19 MB. Como el PR no toca `js/`, se midió otra vez la página de `dev` con la auditoría nueva justo después, en el mismo equipo: carga 1696 ms, `fps3d` 15,3, `tareasLargasMs` 1775, la mayor 262, `escena3dUs` 85,7, `etiquetas3dUs` 58,3, memoria 17 MB, 10 consultas: contra eso, la rama queda dentro del 10 % en todas (carga −6 %, `fps3d` −7 %, tareas de la carga +4 %, la mayor −2 %), salvo `escena3dUs` y la memoria, que miden la misma página con 52 nodos en una y 40 en la otra (la demo viva). La primera versión del arreglo, antes de la revisión, había dado `tareasLargasMs` 1527 y la mayor solo de la carga. Auditoría: la de la puerta.
- Skills: no aplica: el protocolo de Rendimiento y el perfilador de Chromium por CDP alcanzan.
- Arena: no aplica: una sola forma (partir la cuenta al empezar la ventana).
- Guías: systematic-debugging (medir la versión vieja en el mismo equipo y perfilar antes de buscar una regresión que no estaba)
- OMC: plan=— (no toca la puerta de `tools/check.mjs` ni la base de la auditoría: la medida de una auditoría exploratoria) · revisión=6 hallazgos (4 arreglados, 2 dichos), de un revisor en subagente sobre `git diff origin/dev...HEAD` en los dos ejes, que juzgó que el cambio arregla una medida mala y no esconde nada: HIGH, la mayor quedaba solo en la carga y un primer cuadro 3D que cayera en la ventana (la regresión de la 323) no se vería (ahora es la de toda la medida, con prueba); MEDIUM, el tope de 4000 ms cubría carga y ventana y quedaba holgado para la carga sola (bajado a 2500, que aprieta, con prueba); MEDIUM, `fps3d` y la mayor empeoraban más de un 10 % y la regla pide medir otra vez (medida `dev` justo después, arriba); LOW, el pendiente 34 ubicaba `adapt` en otro archivo y no decía que ya está en su piso (corregido); MEDIUM, el observador de tareas largas avisa un poco tarde y una de la carga puede contar como de la ventana (dicho en el código); LOW, la prueba de la 323 sigue mirando el texto de `medir` (dicho) · verificación=—
- Reclamo: loop/347, sin colisión
- Issues: sin pedidos (#381, #438 y #451 esperan a Benjamin)
- Validado: 1066 pruebas (`node --test`), frontera, smoke, i18n (0 errores), auditoría (0 hallazgos nuevos, 0 conocidos) en verde; e2e no corridas (no toca la página ni el escritorio).
- **Siguiente:** iteración 348, expansión: ítem 249 (La cola de fusión en la vista de texto, Público)

### 2026-12-22 · Iteración 348 · Expansión · Público

- **Capacidad nueva: la cola de fusión en la vista de texto** (ítem 249 de la hoja de ruta, tercera entrega del ítem 231). Quien usa un lector de pantalla ve los PRs de cada rama en la vista de texto, y ahora también si el PR de la rama está en la cola de fusión de GitHub: su nombre accesible suma «En la cola de fusión: puesto 2 · esperando los checks», y la misma marca se ve junto al nombre (oculta al lector, que ya la oyó en el nombre). Usa los textos de la ficha (`pr.queue` y `pr.queueState.*`, ya en los 40 idiomas), sin cuánto falta: la vista de texto no se rehace sola con el reloj. Sale de lo que ya trae la consulta de PRs (`queue`, con token), sin consultas nuevas. Los PRs de forks no cuentan (su rama no es de este repo), un lugar que no es un entero de 0 en adelante no entra (el 0 sí, como en la fuente y en la ficha), un estado desconocido deja solo el lugar y, con dos PRs de la rama en la cola, se dice el de lugar más adelante. El lugar va con el separador de miles del idioma, y la marca, la más larga de una rama, se parte dentro del panel en un celular.
- **Pruebas que fallan sin la capacidad:** `node --test tools/textview.test.mjs`, «cada rama dice si su PR está en la cola de fusión, con su lugar y su estado, de lo ya cargado (ítem 249)» (dos PRs de la rama en la cola, uno de un fork, dos sin lugar válido, el lugar 0, un estado desconocido, sin PRs, y el texto con el número formateado). Y el paso del smoke «la vista de texto dice en la rama de un PR en la cola de fusión su lugar y su estado…», en la sección «La cola de fusión de GitHub (GraphQL simulado)», con el repo simulado y no con la demo, que fusiona su PR en la cola (`feature/login`) a los pocos segundos: la marca y el nombre accesible de `feat/cola`, la marca oculta al lector, nada en `feat/fuera` y, a 320 px en árabe, la marca dentro del panel. Los dos, en rojo con el `js/textview.js` de `dev` (el paso: `la marca de la rama dice null`); la parte de 320 px, también con el `css/styles.css` de `dev` (`la marca de la cola se sale: {"inside":false…`).
- README: la vista de texto dice el lugar y el estado de un PR en la cola de fusión. Con `--check` en R14 (17 entradas), `node tools/loop.mjs --rotar`: 9 entradas a `docs/BITACORA.md` y 7 ítems hechos a `docs/HOJA.md`.
- QA: la vista de texto con el repo simulado de la cola (la sección del smoke sola, sus tres pasos en verde) y las 25 pruebas de `textview`; sin textos nuevos (`node tools/check-i18n.mjs`: los de la ficha); auditoría: la de la puerta.
- Skills: no aplica: la vista de texto y sus marcas ya siguen las reglas de accesibilidad del repo (el nombre accesible y la marca oculta, como «PRs aprobados»).
- Arena: no aplica: una sola forma, la de las demás marcas de la rama.
- Guías: ninguna: la marca sigue a «PRs aprobados» (iteración del ítem 231).
- OMC: plan=— · revisión=3 hallazgos (2 arreglados, 1 dicho), de un revisor en subagente sobre `git diff origin/dev...HEAD` en los dos ejes (el orden en el nombre accesible es el de lo visible, sin doble lectura, el número con el separador del idioma, y el repo simulado en vez de la demo, razonable): MEDIUM, el lugar 0 no se decía, aunque la fuente y la ficha lo aceptan (arreglado, con prueba); MEDIUM, a 320 px la marca medía unos 380 px y la página llegaba a 447 (se parte, con un paso del smoke en árabe a 320 px); LOW, la lista de estados de la cola ya está en cuatro archivos (`js/sources/github.js`, `js/graph.js`, `js/overview.js` y ahora `js/textview.js`, que no carga `graph.js` en sus pruebas): dicho · verificación=—
- Reclamo: loop/348, sin colisión
- Issues: sin pedidos (#381, #438 y #451 esperan a Benjamin)
- Validado: 1067 pruebas (`node --test`), frontera, smoke (40 idiomas; intermitente, en verde al repetir su sección: «a 320 px, una etiqueta 3D tapada por otra no recibe el toque (sigue a…», ajeno, anotado en el pendiente 1), i18n (0 errores), auditoría (0 hallazgos nuevos, 0 conocidos) y 39 e2e en verde.
- **Siguiente:** iteración 349, expansión: ítem 246 (Dueños del código en los repos locales, Datos)

### 2026-12-22 · Iteración 349 · Expansión · Datos

- **Capacidad nueva: los dueños del código en las carpetas locales** (ítem 246 de la hoja de ruta, tercera entrega del ítem 219). En la app de escritorio, el panel de cambios de un commit de una carpeta local dice los dueños de cada archivo como en GitHub, según el `CODEOWNERS` de la rama sacada (HEAD): el primero que exista en `.github/`, la raíz o `docs/`, el orden de GitHub. Lo lee el proceso principal por un canal nuevo (`git:codeowners`, `GBDesktop.git.codeOwners`), que solo recibe el id de la carpeta ya permitida: las tres rutas son del código. Una sola consulta al árbol de HEAD (`git ls-tree -l -z HEAD -- …`) y, como mucho, el objeto crudo (`git cat-file blob <sha>`): sin los filtros ni el textconv de `.gitattributes`, con los mismos frenos de toda la fuente local (sin ganchos, fsmonitor, gpg, red ni configuración global). El primero que existe manda aunque no se pueda usar: un enlace simbólico o un submódulo (no se siguen), uno binario o uno de más de 3 MB dan el texto vacío, como en GitHub. Sin commits o sin ninguno, nada. Se pide una vez y, cuando el vigilante de la carpeta avisa de un cambio (un `checkout`, un commit), el panel siguiente lo vuelve a leer.
- **Pruebas que fallan sin la capacidad:** `node --test tools/local-git.test.mjs`, «codeOwners: el de HEAD, en el orden de GitHub, crudo y sin correr nada del repo (ítem 246)», con repos git reales: sin commits y sin ninguno, null; `docs/`, después la raíz y después `.github/`, cada uno ganando al anterior; el de HEAD y no el del árbol de trabajo; una configuración del repo con `filter.x.smudge`, `clean`, `process`, `diff.x.textconv`, `core.fsmonitor` y `core.hooksPath` que crean un archivo marca, y la marca no aparece (comprobado que la prueba la detecta: con `cat-file --filters` falla); un enlace simbólico, uno binario y uno de más de 3 MB, texto vacío; y un id desconocido. Y `node --test tools/local.test.mjs`, «codeOwners: el CODEOWNERS de HEAD, pedido una vez y otra vez tras un aviso de cambio…» (un aviso de otra carpeta no lo borra; tras un `checkout` y su aviso, el de la otra rama). Las dos, en rojo con el código de `dev`. La e2e de escritorio que fija la lista de `GBDesktop.git` suma `codeOwners`.
- README: los dueños del código también en las carpetas locales (la función, Pruebas, Límites conocidos y Seguridad).
- QA: la fuente local solo corre en la app de escritorio: las 18 pruebas de la fuente y de `electron/git.js` con repos reales, y las e2e de escritorio en la puerta; la cabecera de cada archivo es la de GitHub, que mira un paso del smoke; auditoría: no toca la página.
- Skills: no aplica: el `git` y los frenos de la fuente local.
- Arena: no aplica: una forma dada por el plan.
- Guías: ninguna: la lectura sigue a `diff` de `electron/git.js` y la fuente, a la de GitLab (iteración 346).
- OMC: plan=APPROVE (2 rondas, de un revisor en subagente en los papeles de arquitecto y crítico, porque suma un canal y un método del preload: en la primera, ITERATE sin CRITICAL, con 2 MAJOR —la memoria por sesión no seguía a la rama sacada, ahora la borra el aviso del vigilante de su carpeta; probar el vector real con filtros y textconv del repo— y 3 MINOR —una sola consulta `ls-tree` para las tres rutas, un binario da texto vacío, decir que es el de HEAD—; en la segunda, ITERATE por dónde borrar la memoria —en la flecha de `onChange`, no en `wake`—, que era donde ya estaba: APPROVE) · revisión=2 hallazgos (0 arreglados, 2 dichos), de otro revisor en subagente sobre `git diff origin/dev...HEAD` en los dos ejes y en seguridad (el canal solo recibe el id y pasa por `guard`; probado con un repo SHA-256, HEAD desprendido, un worktree enlazado y `CODEOWNERS` como carpeta; `cat-file blob` crudo, y la prueba detecta `--filters` y `--textconv`), sin CRITICAL, HIGH ni MEDIUM: LOW, cualquier fallo de `ls-tree` (no solo la falta de HEAD: un objeto que falta, un tiempo agotado) da «sin CODEOWNERS» en vez de un fallo que se reintenta, y queda así hasta el siguiente aviso de la carpeta; LOW, en un worktree enlazado el vigilante no ve un commit de la rama sacada (sus `refs/` están en el directorio común, algo de antes de esta entrega), así que el CODEOWNERS sigue el de antes hasta reabrir · verificación=—
- Reclamo: loop/349, sin colisión
- Issues: sin pedidos (#381, #438 y #451 esperan a Benjamin)
- Validado: 1069 pruebas (`node --test`), frontera, smoke, i18n (0 errores), auditoría (0 hallazgos nuevos, 0 conocidos) y 39 e2e en verde.
- **Siguiente:** iteración 350, expansión: ítem 207 (Salud del repo: commits por día de la semana, Análisis)

### 2026-12-22 · Iteración 350 · Expansión · Análisis

- **Capacidad nueva: los commits por día de la semana en la salud del repo** (ítem 207 de la hoja de ruta, parte del ítem 105). El panel de salud suma, tras las series por semana, la línea «Commits por día de la semana, últimas 8 semanas: lun 2 · mar 0 · … · dom 12»: los commits cargados de las últimas 8 semanas, de lunes a domingo, en la hora local del navegador. Los nombres de los días salen de `Intl` en el idioma activo; a la vista van cortos con «·» y un lector de pantalla oye cada día entero con su cifra («lunes: 2, martes: 0, …»). Sin consultas: sale de lo ya cargado. Sin fecha válida, del futuro o más viejos que 8 semanas, no cuentan; sin ninguno, la línea no sale. 1 texto nuevo (`health.commitWeekdays`) en los 40 idiomas.
- **Pruebas que fallan sin la capacidad:** `node --test tools/health.test.mjs`, «commits por día de la semana: los cargados de las últimas 8 semanas, de lunes a domingo, en la hora local (ítem 207)» (commits de lunes a domingo, uno con la fecha en texto, uno dentro de las 8 semanas y uno justo afuera, uno del futuro, sin fecha y con una fecha que no lo es, y ninguno), y la de «ritmo» suma la serie nueva. Las dos, en rojo con el `js/health.js` de `dev`.
- README: la salud del repo suma los commits por día de la semana.
- QA: el panel de salud de la demo con un script de Playwright del scratchpad (`?health=1`): en español a 1280 px, `lun 2 · mar 0 · mié 0 · jue 0 · vie 0 · sáb 11 · dom 12` y su texto para el lector; en árabe a 320 px, con los días en árabe, dentro del panel y sin desbordar la página; sin errores en la consola. Textos en los 40 idiomas (`node tools/check-i18n.mjs`); auditoría: la de la puerta.
- Skills: no aplica: una serie más de la salud, con `Intl` para los días.
- Arena: no aplica: una forma dada por las series por semana.
- Guías: ninguna: la línea sigue a las series por semana y su texto para el lector (pendiente 21).
- OMC: plan=— · revisión=6 hallazgos (1 arreglado, 5 dichos), de un revisor en subagente sobre `git diff origin/dev...HEAD` en los dos ejes y contra REPONER.md, que cotejó las 6 fuentes con las páginas descargadas, sin CRITICAL, HIGH ni MEDIUM: LOW, la entrada de Google Chat decía que el cuerpo no constaba y la página muestra un JSON con `text` (arreglado, y el ítem 251); LOW, la prueba depende de la zona horaria del equipo en los extremos (UTC+12 a +14 y UTC−12: las fechas van a mediodía UTC); LOW, una fecha sin hora (`2026-10-11`) se lee como medianoche UTC y en zonas negativas cae el día anterior (las fuentes traen la hora); LOW, el alcance 3 del ítem 254 es discutible (con 2 seguirían 5 de alcance 2 o 3); LOW, la primera entrega del ítem 253 es solo de escritorio · verificación=—
- Replica: paridad, sin pasada nueva (la del 2026-12-14 sigue vigente): 97/100, must hechos 13 de 13; ningún must que falte. Repuesta la hoja de ruta de 9 a 15 con los ítems 250 a 255: la tabla de ideas de `docs/investigacion.md` ya no tenía candidatas sin ítem, así que se investigó de nuevo con fuentes nuevas (Mattermost, Google Chat y matrix-hookshot para los avisos; CodeScene para los puntos calientes; la API de pull requests de GitHub para su tamaño; Tower para deshacer), 6 entradas del 2026-12-22 consultadas con su página oficial. Quedan 5 pendientes de alcance 2 o 3 (250, 251, 253, 254 y 255): lo que pedía la reposición, que en la 342 no se alcanzó. El pedido de Para Benjamin del 2026-12-22 (ideas nuevas de alcance amplio, #451) queda como está: abrir un frente nuevo es de él.
- Reclamo: loop/350, sin colisión
- Issues: sin pedidos (#381, #438 y #451 esperan a Benjamin)
- Validado: 1070 pruebas (`node --test`), frontera, smoke (40 idiomas), i18n (0 errores), auditoría (0 hallazgos nuevos, 0 conocidos) y 39 e2e en verde.
- **Siguiente:** iteración 351, mantenimiento · Seguridad: pendiente 11 (`npm audit` da 13 avisos (1 alto, 12 moderados) en dependencias de desarrollo q…)

### 2026-12-22 · Iteración 351 · Mantenimiento · Seguridad

- **Arreglo: la app de escritorio pasa de Electron 45.3.2 a 45.8.2, con Chromium 156.0.8078.159** (pendiente 33). `--reclamar` dio el pendiente 11 (los avisos de `npm audit` del instalador), que sigue bloqueado arriba: `electron-builder` 26.18.0 es la última, `npm audit fix` no cambia nada y `--force` lo bajaría a la 24; el pendiente se actualizó con la foto de hoy (10 avisos, 5 altos y 5 moderados: `tar`, ahora `plist` por la firma de macOS, `minimatch` y `semver`), y la iteración cerró el otro pendiente de Seguridad, que sí se podía: subir Electron dentro de la 45. 45.8.2 (2026-12-17) trae Chromium 156.0.8078.159 según sus notas en releases.electronjs.org («Updated Chromium to 156.0.8078.159»), contra el 156.0.8078.100 de la 45.3.2; fijada exacta (`npm install --save-dev --save-exact electron@45.8.2`) y con su piso en `tools/electron.test.mjs`. `package.json` es un archivo protegido de la frontera: el cambio va declarado con una línea `Frontera:` en el commit. 45.8.2 es también la última estable de Electron (`npm view electron dist-tags`: `latest` 45.8.2; la 46 está en beta).
- **Reproducción:** `npm view electron@45 version` → `45.8.2` (la última de la 45), con `package.json` en `45.3.2`; `npm view electron-builder version` → `26.18.0` y `npm audit` → `10 vulnerabilities (5 moderate, 5 high)` (el pendiente 11).
- **Pruebas que fallan sin el arreglo:** `node --test tools/electron.test.mjs`, «Electron no baja del piso de seguridad (45.8.2)», en rojo con el `package.json` de `dev` (`package.json fija Electron 45.3.2, por debajo del piso 45.8.2`). Y las 29 e2e de escritorio (`xvfb-run npx playwright test e2e/desktop.spec.mjs`) en verde con el binario de 45.8.2.
- README: sin cambios (no nombra la versión de Electron).
- QA: Seguridad: punto 4 del protocolo (la versión de Electron frente a la última de su mayor, con sus notas); el pendiente 11, mirado otra vez (`npm audit`, `npm audit fix` sin `--force`, `npm view electron-builder version`, `npm ls tar`); la app de escritorio con las 29 e2e; auditoría: no toca la página.
- Skills: no aplica: el protocolo de Seguridad y las notas de la versión.
- Arena: no aplica: una sola forma (la última de la misma mayor).
- Guías: ninguna: sigue la subida de la iteración 299.
- OMC: plan=— · revisión=3 hallazgos (2 arreglados, 1 dicho), de un revisor en subagente sobre `git diff origin/dev...HEAD` en los dos ejes y en seguridad (tomar el 33 con el 11 bloqueado arriba es correcto; `package-lock.json` solo cambia Electron; el piso y la renumeración, coherentes; el pendiente 11, verdadero), sin CRITICAL, HIGH ni MEDIUM: LOW, «una mayor, la 46» sugería una 46 estable que no hay (corregido: 45.8.2 es la última estable); LOW, la bitácora sin completar (completada); LOW, el comentario del piso no cuenta los arreglos de seguridad de la 45.8.2, como el de la 299 (sus notas solo dicen la versión de Chromium: dicho) · verificación=—
- Reclamo: loop/351, sin colisión
- Issues: sin pedidos (#381, #438 y #451 esperan a Benjamin)
- Validado: 1070 pruebas (`node --test`), frontera (1 declaración «Frontera:»: `package.json`), smoke, i18n (0 errores) y 39 e2e en verde; auditoría no corrida (no toca la página).
- **Siguiente:** iteración 352, expansión: ítem 250 (Avisos a Mattermost, Salidas)

### 2026-12-22 · Iteración 352 · Expansión · Salidas

- **Capacidad nueva: avisos a Mattermost** (ítem 250 de la hoja de ruta). En la app de escritorio, Ajustes suma un webhook de Mattermost junto a los de Slack, Discord y Teams: los mismos eventos (releases, merges a la rama por defecto, CI en rojo y force-push), la misma elección por servicio y la misma guarda de la URL (cifrada con el llavero, en su propio archivo, nunca en `localStorage`), y una prueba que manda un aviso. Mattermost es un servidor propio: se acepta una URL `https://` de un servidor con nombre DNS (en minúsculas, sin punto final ni IP literal, con puerto o bajo una carpeta si hace falta) que termina en `/hooks/<clave>`, sin usuario, consulta ni fragmento. Antes de cada envío, el proceso principal resuelve el nombre y no escribe si da el propio equipo, una dirección de enlace local (los metadatos de una nube) o una sin especificar; la red privada sí, porque ahí vive un Mattermost propio. El aviso va como `{"text": …}` en Markdown y nada más: el texto de GitHub no menciona a nadie (`@` y un espacio de ancho cero), no da formato, no carga imágenes ni hace tablas o encabezados (los caracteres de Markdown escapados), no enlaza (sin `<url|texto>` y sin enlaces automáticos) y no usa lo de Slack que Mattermost traduce (`<!channel>`, `<userid>`). Formato y reglas verificados el 2026-12-22 en la documentación de los webhooks entrantes de Mattermost. El título de la sección de avisos de Ajustes nombra a Mattermost en los 40 idiomas.
- **Pruebas que fallan sin la capacidad:** `node --test tools/webhooks.test.mjs`, las 4 de «Mattermost: …»: las URLs que entran (con puerto, bajo una carpeta) y 17 que no (http, IP literal, `127.1`, `0x7f.1`, `localhost` con y sin punto final, mayúsculas, usuario, clave corta, sin `/hooks/`, consulta, fragmento, `..`, un puerto fuera de rango, `javascript:`); el cuerpo solo con `text` y un título hostil neutralizado (menciones en cualquier mayúscula, un correo, `<!channel>`, `<userid>`, `<url|texto>`, `[x](y)`, `![i](url)`, `#`, `~`, `:emoji:`, `**`, `_`, `` ` ``, `|`, `===`, `$`, saltos de línea, enlaces automáticos y `&`), con el tope de 4000 caracteres; el envío que no sale si el nombre resuelve a 127/8, 169.254.169.254, 0.0.0.0, `::1`, una IPv6 con 127.0.0.1 dentro (mapeada, compatible, SIIT, NAT64, 6to4) o `fe80::`, o no resuelve, ni con un puerto fuera de rango (sin un error que lleve la URL), y sí a 10/8, 192.168/16, 172.16/12 o una pública, sin seguir redirecciones; los demás servicios no resuelven nada aparte; y la ruta de eventos con su elección. Las 4, en rojo con el código de `dev`. Y la e2e de escritorio de los avisos suma el campo de Mattermost: su nombre, la prueba al servidor falso con solo `text` y el texto de GraphBranch.
- README: los avisos también a Mattermost (la función, Pruebas, la Estructura, Límites conocidos y Seguridad).
- QA: Ajustes de la app de escritorio con la e2e de los avisos (`xvfb-run`), las 15 pruebas de `webhooks` y los títulos en los 40 idiomas (`node tools/check-i18n.mjs`); auditoría: no toca la página web (los avisos son solo de escritorio).
- Skills: no aplica: la API de los webhooks entrantes de Mattermost, leída en su documentación.
- Arena: no aplica: una forma dada por los otros tres servicios.
- Guías: ninguna: sigue a los avisos de Slack, Discord y Teams (iteraciones 263 y siguientes).
- OMC: plan=APPROVE (2 rondas, de un revisor en subagente en los papeles de arquitecto y crítico, porque guarda un secreto nuevo y escribe a un servidor que elige quien usa la app: en la primera, ITERATE con 3 MAJOR —la URL la guarda la página y el proceso principal no tiene CSP, así que hacía falta resolver el nombre y no escribir al propio equipo ni a los metadatos de una nube; cortar los enlaces automáticos de `https://`, `www.` y los correos; nombrar cada carácter de Markdown que se escapa (`~` de canal, `#`, `!` de imagen, `|`, `` ` ``)— y 5 MINOR —el límite de 16383 caracteres de la documentación, solo `text`, las palabras clave que no se pueden neutralizar, las menciones en cualquier mayúscula, el nombre y el ejemplo del campo—; en la segunda, APPROVE con la condición de las pruebas, que entraron; dichos en Límites: la ventana de un DNS que cambie, un `\:emoji\:` que algún cliente muestre igual) · revisión=5 hallazgos (4 arreglados, 1 dicho), de otro revisor en subagente sobre `git diff origin/dev...HEAD` en los dos ejes y en seguridad (las menciones, también `&#64;`, los enlaces, las imágenes, `<!channel>`, `<url|texto>`, `www.`, `HTTP://` y `mailto:`, neutralizados; `testPrefix` vacío en la app empaquetada), sin CRITICAL ni HIGH: MEDIUM, un puerto fuera de rango (`:99999`) pasaba la validación y `new URL` lanzaba un error con la URL, un secreto, dentro (ahora el puerto va de 1 a 65535 y ese error no sale, con prueba); LOW, `local()` no miraba las IPv6 con una IPv4 dentro (compatible, SIIT, NAT64, 6to4: ahora sí, con prueba); LOW, `$` (el LaTeX en línea) y los saltos de línea del título (una lista `1.`, un bloque de cuatro espacios) daban formato (escapado y en una línea, con prueba); LOW, la ventana de un DNS que cambie (dicha en Seguridad) · verificación=—
- Reclamo: loop/352, sin colisión
- Issues: sin pedidos (#381, #438 y #451 esperan a Benjamin)
- Validado: 1074 pruebas (`node --test`), frontera, smoke (40 idiomas; intermitente, en verde al repetir su sección: «avisos en mazo: el más nuevo entero y los anteriores asomando detrás,…», ajeno, anotado en el pendiente 1), i18n (0 errores), auditoría (0 hallazgos nuevos, 0 conocidos) y 39 e2e en verde.
- **Siguiente:** iteración 353, expansión: ítem 255 (Deshacer el último comando en la práctica de git, Público)

### 2026-12-22 · Iteración 353 · Expansión · Público

- **Capacidad nueva: deshacer el último comando en la práctica de git** (ítem 255 de la hoja de ruta). En la terminal de Aprender git, `undo` (o Ctrl+Z, ⌘Z en Mac, con la línea vacía) devuelve el repo de práctica a como estaba antes del último comando que lo cambió: la rama, HEAD, lo preparado y lo cambiado, el reflog, el remoto simulado y una fusión, un cherry-pick o un rebase a medias; se repite hasta 50 comandos atrás, sin empezar el ejercicio de nuevo. Antes de cada comando el intérprete guarda una foto del repo (una copia honda de su estado; los commits, solo la lista, porque un comando nunca cambia uno que ya estaba) y la deja solo si el comando cambió algo: los que solo leen (`log`, `status`, `show`, `diff`, `reflog`) no dejan nada que deshacer, y la preparación del ejercicio tampoco. Deshacer no se anota como actividad en el panel (no hubo force-push ni ramas nuevas) ni da un ejercicio por resuelto. Con texto en la línea, Ctrl+Z es el del campo; con un teclado no latino vale la tecla física de la Z, y sostenida no deshace de a ráfagas. También en el ensayo sobre la copia de un repo real.
- **Pruebas que fallan sin la capacidad:** `node --test tools/gitsim.test.mjs`, las 5 de «undo …»: deshacer un commit (y después el `add` y el `touch`, hasta el repo de partida), un merge (también uno a medias con `--no-commit`, y el ejercicio de fusionar queda sin resolver), un rebase (sin dejar las copias en el repo, y un `rebase -i` a medias), nada que deshacer en los 16 ejercicios tras comandos que solo leen y uno que no existe, y `commit --amend` con el tope de 50; las 5, en rojo con el código de `dev`. Y el paso del smoke «la práctica deshace el último comando con undo y con Ctrl+Z en la línea vacía, sin resolver el ejercicio».
- README: Aprender git cuenta el deshacer; Límites conocidos, que recuerda 50 comandos, se pierde al cambiar de ejercicio y no hay «rehacer».
- QA: la práctica en la web con el paso nuevo del smoke (su sección, «Varios repos a la vez», en verde); el teclado: Ctrl+Z con la línea vacía y con texto; sin textos nuevos en la interfaz (la salida de los comandos va en inglés, como la de git); auditoría: con la puerta.
- Skills: no aplica: un intérprete propio, sin dominio de afuera.
- Arena: no aplica: una forma obvia (la foto del estado antes de cada comando).
- Guías: ninguna: sigue el reflog y el `reset` de la práctica.
- OMC: plan=— · revisión=6 hallazgos (4 arreglados, 2 dichos), de un revisor en subagente sobre `git diff origin/dev...HEAD` en los dos ejes (ida y vuelta de undo en los 16 ejercicios con 20 comandos cada uno, comandos que solo leen, la semilla del reflog, los commits sin copiar uno por uno y una foto de unos 4,5 ms con 5000 commits), sin CRITICAL ni HIGH: MEDIUM, Ctrl+Z no andaba con un teclado no latino (`key` es «я» en ruso: ahora vale `code` KeyZ); LOW, Ctrl+Z sostenido deshacía de a ráfagas (ahora no); LOW, el título de una prueba prometía un conflicto que no probaba (corregido); LOW, el resultado de undo decía `solved` con lo ya resuelto (ahora `false`); LOW, `undo` sale como `$ git undo` y entra en el historial de la línea (dicho: es donde se escribe); LOW, borrar la línea y pulsar Ctrl+Z deshace el repo y no el texto (dicho: es el diseño, en el README) · verificación=—
- Reclamo: loop/353, sin colisión
- Issues: sin pedidos (#381, #438 y #451 esperan a Benjamin)
- Validado: 1079 pruebas (`node --test`), frontera, smoke, i18n (0 errores), auditoría (0 hallazgos nuevos, 0 conocidos) y 39 e2e en verde.
- **Siguiente:** iteración 354, expansión: ítem 251 (Avisos a Google Chat, Salidas)

### 2026-12-22 · Iteración 354 · Expansión · Salidas

- **Capacidad nueva: avisos a Google Chat** (ítem 251 de la hoja de ruta). En la app de escritorio, Ajustes suma el webhook entrante de un espacio de Google Chat junto a los de Slack, Discord, Teams y Mattermost: los mismos eventos (releases, merges a la rama por defecto, CI en rojo y force-push), la misma elección por servicio y la misma guarda de la URL (cifrada con el llavero, en su propio archivo, nunca en `localStorage`), y la prueba que manda un aviso. Solo se acepta `https://chat.googleapis.com/v1/spaces/<espacio>/messages?key=…&token=…`, la forma que da Chat al crear el webhook, sin nada más. El aviso va como `{"text": …}` con la sintaxis de Chat, que no tiene cómo escapar un carácter: lo que viene de GitHub lleva un espacio de ancho cero tras `<`, `>`, `*`, `_`, `~`, `` ` ``, `@` y `|`, en `://`, en `www.`, tras el punto de un dominio y tras un `-` al principio, y va en una línea (con cualquier salto: `\n`, `\r`, U+2028), así que no menciona (`<users/all>`, `<users/ID>`), no enlaza (`<url|texto>` ni una URL suelta, que Chat enlaza sola) ni da formato; el enlace del evento sí va, entero. El texto se corta en 4000 bytes sin partir un carácter (4 KB por mensaje de texto), y como Chat deja un mensaje por segundo en cada espacio, los avisos de un lote salen escalonados. Formato, URL y límites verificados el 2026-12-22 en la documentación de Google Chat (webhooks entrantes, formato de los mensajes y límites). El título de la sección de avisos nombra a Google Chat en los 40 idiomas.
- **Pruebas que fallan sin la capacidad:** `node --test tools/webhooks.test.mjs`, las 3 de «Google Chat: …»: la URL que entra y 13 que no (http, otro host o uno que la contiene, usuario, `/v2/`, `/members`, `..`, sin token, otro nombre de parámetro, un parámetro de más, fragmento, un espacio, `javascript:`), y que no vale para otro servicio; el cuerpo solo con `text` y un título hostil neutralizado (`<users/all>`, `<users/123>`, `*`, `_`, `~`, `` ` ``, `<url|texto>`, `https://`, `www.`, un dominio suelto, un correo, una lista con `- `), que se lee igual sin los espacios de ancho cero, con el detalle en una línea y el tope de 4000 bytes con caracteres de varios bytes; el envío con solo `text`, sin seguir redirecciones ni salir a un servidor local sin el prefijo de pruebas, y la ruta de eventos con su elección. Las 3, en rojo con el código de `dev`. Y la e2e de escritorio de los avisos suma el campo de Google Chat: su nombre y la prueba al servidor falso con solo `text`.
- README: los avisos también a Google Chat (la función, Pruebas, la Estructura, Límites conocidos y Seguridad).
- QA: Ajustes de la app de escritorio con la e2e de los avisos (`xvfb-run`), las 18 pruebas de `webhooks` y los títulos en los 40 idiomas (`node tools/check-i18n.mjs`: 0 errores); auditoría: no toca la página web (los avisos son solo de escritorio).
- Skills: no aplica: la API de los webhooks entrantes de Google Chat, leída en su documentación.
- Arena: no aplica: una forma dada por los otros cuatro servicios.
- Guías: ninguna: sigue a los avisos de Mattermost (iteración 352).
- OMC: plan=— · revisión=5 hallazgos (4 arreglados, 1 dicho), de un revisor en subagente sobre `git diff origin/dev...HEAD` en los dos ejes y en seguridad (la URL rechaza otro host, usuario, `/v2`, `..` y `%2e%2e`, parámetros de más y saltos de línea, y acepta claves `AIza…` y tokens en base64 codificado; `<users/all>`, `<chat-user …>`, `<url|texto>`, ``` ``` ```, `> ` y `@`, neutralizados), sin CRITICAL ni HIGH: MEDIUM, un dominio suelto (`evil.com/login`) se enlazaba solo (ahora lleva un espacio de ancho cero tras el punto, con prueba); LOW, un título que empezaba con `- ` armaba una lista (arreglado, con prueba); LOW, `\r`, U+2028 y U+0085 no se pasaban a espacio (ahora sí, con prueba); LOW, los textos de un aviso escalonado se leían al salir y no al llegar (ahora al llegar); LOW, el corte de 4000 bytes nunca se dispara con los topes de cada campo (dicho: es una guarda) · verificación=—
- Reclamo: loop/354, sin colisión
- Issues: sin pedidos (#381, #438 y #451 esperan a Benjamin)
- Validado: 1082 pruebas (`node --test`), frontera, smoke (40 idiomas), i18n (0 errores), auditoría (0 hallazgos nuevos, 0 conocidos) y 39 e2e en verde.
- **Siguiente:** iteración 355, mantenimiento · QA: pendiente 21 (Un repo vacío con token: la carga va por GraphQL, que responde 200 con `default…)

### 2026-12-21 · Cambio de maquinaria: las skills de skillsf99, la arena a mano y la rotación de turnos

- **Motivo:** una revisión de los loops de la cuenta, desde afuera del loop (no es una iteración numerada y la
  proporción de la regla 2 sigue igual). Tres pasos no hacían lo que decían. Las skills: desde el 2026-12-09
  `CLAUDE.md` manda buscar primero en el catálogo de skillsf99, y la skill solo buscaba en skills.sh; de 195
  iteraciones con `- Skills:`, ninguna consultó una skill (191 «no aplica», 4 descartadas), y desde la 308 el índice
  no responde desde la nube. La arena: de 221 iteraciones con `- Arena:`, ninguna la corrió («una sola forma
  obvia»). La cadencia: `CADENCIAS` seguía en «cada 12 h», pero desde el 2026-12-09 la rotación de turnos elige el
  proyecto por su peso, y el 2026-12-21 `--salud` dio «Acción: el loop no fusiona nada desde hace 84,5 h» cuando
  solo no le había tocado turno.
- **Lo nuevo:** `node tools/loop.mjs --skills <palabras>` busca en el catálogo de skillsf99 (`SKILLSF99`, la caché de
  `elegir.py` o `../skillsf99`) con su `elegir.py`, sin red y con una consulta de control: sale 0 con candidatas
  (y la ruta para leerlas), 1 si no hay ninguna (el control sí dio) y 5 sin el catálogo o sin comprobar, y deja la
  línea de la bitácora. Desde esta entrada, R5 pide en `- Skills:` lo que dio el catálogo (una skill suya
  consultada, instalada o descartada con su porqué, o «ninguna en el catálogo de skillsf99 (…)», con lo de afuera
  dentro; «no aplica» solo «sin el catálogo de skillsf99 (…)» con el motivo que imprimió `--skills`; nunca la
  plantilla sin llenar) y `- Arena:` solo si la arena corrió, con su formato de siempre (escrita de otra forma, no
  pasa). La línea `Cumplimiento` de `--salud` cuenta skills buscadas y consultadas y ya no la arena.
  `CADENCIAS` suma el tramo de la rotación sin intervalo: no hay disparos esperados ni huecos desde el 2026-12-09, la
  cadencia se dice con la mediana entre fusiones y días sin fusionar son una línea sin Acción (lo del loop sigue en
  «Vencida» y «Corridas muertas»); `CRON_H` pasa a las 6 h en que la rotación da por perdida una corrida
  (`RECLAMO_H` sigue en 1,5). La skill (paso 2, plantilla y «Programador»), `CONSTRUIR.md`, la directiva (Arena y
  find-skills), el comando de OpenCode y `CLAUDE.md` lo dicen.
- **Comprobado:** `--skills github projects graphql` contra el clon de skillsf99 → `github-ops` y `project-flow-ops`
  (sale 0); `--skills zzqxw` → «Ninguna en el catálogo…; la consulta de control sí dio» (sale 1); sin catálogo
  (`HOME` vacío y otro `--repo`) → «Sin comprobar» (sale 5). `--salud` de hoy: «…desde entonces, turnos de la
  rotación según su peso: 11 iteraciones y 12 fusiones, una cada 17,4 h de mediana…» y «Sin fusionar desde hace
  85,0 h…», sin la Acción; `Cumplimiento (últimas 20): … Skills buscadas 1/20, consultadas 0/20`.
- **Pruebas que fallan sin el cambio:** `tools/loop.test.mjs` suma siete: R5 con la marca del catálogo, la rotación
  de turnos en `--salud` (con y sin su tramo), `catalogoSkills` (con `XDG_CACHE_HOME`, como `elegir.py`), las
  salidas 0, 1 y 5 de `--skills` (con un `elegir.py` falso: el control vacío, una excepción que sale 1, uno que
  cuelga, sin python3, sin palabras o con una que empieza con «-»), que la línea que deja cada salida pase R5, y el
  CLI. Cada guarda se vio fallar al quitarla del código: el tramo sin intervalo, la cadencia de turnos, el «no
  aplica» sin catálogo, la consulta de control, la arena opcional y el conteo de consultadas.
- **Revisión:** adversaria (otra sesión por ciclo, con la tarea y el rango, sin esta entrada) · veredicto: no está
  listo · ciclos: 3 (el tope) · hallazgos: 3 bloquean, 10 importantes, 14 menores, 0 descartados; todos arreglados
  después del tercero, sin un cuarto ciclo. Ciclo 1: Bloqueaba: la directiva todavía decía
  «no aplica, y la bitácora dice por qué» para la arena y para find-skills (corregida, con la línea 3 de este archivo,
  `GUIAS.md` y el README; la nota que se le sumó al pedido 6 de Para Benjamin se fue con él, que la iteración 333
  sacó en `dev`). Importantes, arreglados con su prueba: R5
  aceptaba «no aplica: sin el catálogo» sin motivo, una skill de afuera sin rastro del catálogo y la plantilla sin
  llenar; una palabra con «-» llegaba a `elegir.py` como opción; un `elegir.py` que revienta sale 1 como «ninguna» y
  no había prueba. Menores, arreglados: comillas en la consulta, `XDG_CACHE_HOME`, comillas invertidas en el conteo
  de consultadas y la prosa de la arena. Ciclo 2: bloqueaba que una arena mal escrita («- **Arena:**», vacía) pasara
  como «no corrió»; importantes: «no aplica» con cualquier paréntesis, `<canvas>` tomado por la plantilla, el
  comando de OpenCode con la arena de antes, y find-skills casi inalcanzable porque el buscador devuelve también
  coincidencias flojas (ahora se busca afuera también si ninguna calzó); menores: varias descartadas juntas,
  mayúsculas, la última línea del error de Python y la prosa de la skill. Todo arreglado con su prueba, salvo que
  R5 no puede saber si una skill nombrada existe en el catálogo (queda: `--check` no depende de tener el clon).
  Ciclo 3: bloqueaba una prueba que existía (`**Skills de afuera**` … `aplica si`), rota por un salto de línea de
  la prosa del ciclo 2; importantes: una consulta sin palabras que el buscador use («de la», «c++») daba «ninguna»
  (ahora sale 2) y la directiva de la arena decía todavía «antes de escribir el código compiten»; menores: más
  huecos de plantilla (`<motivo>`, `<dueño/repo>`…) y «(...)» como porqué, la arena sangrada o con «*», `—` o
  «(», descartadas unidas con «y», el puntero de `CLAUDE.md`, la directiva de find-skills y el borde del
  2026-12-09 sin prueba.
- Validado: 1050 pruebas (`node --test`), frontera (4 declaración(es) «Frontera:»), smoke (283 pasos), i18n (0 errores) y loop --check en verde, sobre el merge de `dev` hasta la iteración 337 (cbd32ccf) y hasta la 338 (07c0c2e3, smoke de 284 pasos); auditoría y e2e no corridas (no toca la página ni el escritorio).
- **También, desde la misma revisión de los loops:** `tools/esperar.mjs` lanzaba cualquier orden (`--lanzar x -- …`),
  y `--correr` a mano también. Aquí el `allow` ya deja correr `node` con cualquier argumento, pero la copia es común y
  en mike `Bash(node tools/esperar.mjs *)` dejaba pasar envuelto lo que sus `deny` niegan. Ahora solo lanza las
  órdenes de `tools/esperar.json` (de cada repo, protegido por la frontera; sin él no lanza nada) y `--correr` solo
  la que `--lanzar` preparó. `tools/esperar.test.mjs` (16, fallan con la copia anterior) y una prueba en
  `tools/loop.test.mjs`: cada orden que la skill, `MANTENIMIENTO.md`, `CLAUDE.md` y el README lanzan está en la lista,
  y la lista no trae ninguna que nadie lance (se vio fallar quitando una y agregando otra). Puerta en verde sobre
  `3fffe7b1`, lanzada con el `esperar` nuevo: 1055 pruebas, frontera (5), i18n, `--check` y smoke (284 pasos).
- **Siguiente:** iteración 355, mantenimiento · QA: pendiente 21 (Un repo vacío con token: la carga va por GraphQL, que responde 200 con `default…)

### 2026-12-22 · Iteración 355 · Mantenimiento · QA

- **Arreglo: un repo de GitHub vacío también se dice «Repo vacío» con token** (pendiente 21). Con token la carga va por GraphQL, que a un repo sin ningún commit responde 200 sin rama por defecto y sin ramas (no el 409 «Git Repository is empty» de REST), y la página quedaba «en vivo» con el grafo vacío y sin decir por qué. Ahora ese caso da el mismo error `empty` que REST: el indicador dice «Repo vacío», la vista avisa que todavía no tiene commits, se vuelve a mirar cada minuto (no cada pocos segundos), no cuenta como fallo y no se pasa a REST; el primer push lo llena. El error lo arma un solo método para los dos caminos. README: las líneas del repo vacío y de «Error del servicio» ya no dicen que con token falta el rótulo.
- **Reproducción:** `node --test --test-name-pattern="repo vacío con token" tools/github.test.mjs` → `expected: 1, actual: 0` (ningún error `empty` con token).
- **Hallazgos:** 1 nuevo (pendiente 35: un proyecto vacío de GitLab tampoco dice «Repo vacío», y Codeberg, Bitbucket y Azure DevOps no usan ese error), visto con una sonda en `tools/gitlab.test.mjs` (`connect(fakeGitLab())` sin push → sin error y «en vivo»); 0 a la base de la auditoría.
- **Pruebas que fallan sin el arreglo:** «un repo vacío con token (GraphQL: sin rama por defecto ni ramas) se dice vacío, como por REST», en `tools/github.test.mjs`: el error `empty`, el estado «Repo vacío», que sigue en GraphQL, el reintento de un minuto, sin contarlo como fallo, y que el primer push lo llena.
- README: la línea del repo vacío, con el camino de GraphQL, y la de «Error del servicio» sin la excepción que ya no hay.
- QA: repo vacío con token y sin token (las dos pruebas de `tools/github.test.mjs`), y el mismo borde en GitLab con una sonda (el pendiente nuevo); auditoría: con la puerta.
- Skills: "github graphql empty repository" → descartadas: bfigueroa99/skillsf99@github-ops (gestiona un repo con la CLI gh, no el cliente de la API de la app), bfigueroa99/skillsf99@mapa-de-repo (para un repo ajeno; este ya tiene su mapa en la skill)
- Guías: ninguna: la reproducción es la prueba nueva, vista fallar sin el arreglo.
- Sentry: sin acceso
- OMC: plan=— · revisión=5 hallazgos (2 arreglados, 3 dichos), de un revisor en subagente sobre `git diff origin/dev...HEAD` en los dos ejes (`all` cuenta todas las ramas sin el filtro, así que un filtro no da «vacío»; sin pasar a REST; el listado a medias vuelve a empezar; la prueba, vista fallar sin el arreglo), sin CRITICAL ni HIGH: MEDIUM, dos líneas del pendiente 21 quedaron colgando bajo el nuevo 21 (quitadas); MEDIUM, otra línea del README decía que el repo vacío con token salía sin su rótulo (corregida); LOW, un repo ya cargado que pierde todas sus ramas muestra «Repo vacío» junto al grafo viejo (dicho, raro); LOW, un repo con tags y sin ramas también se dice vacío con token, y por REST no (dicho: es lo correcto para quien lo mira); LOW, la línea Validado (completada) · verificación=—
- Reclamo: loop/355, sin colisión
- Issues: sin pedidos (#381, #438 y #451 esperan a Benjamin)
- Validado: 1104 pruebas (`node --test`), frontera, smoke, i18n (0 errores), auditoría (0 hallazgos nuevos, 0 conocidos) y 39 e2e en verde (sobre la mezcla con `dev`).
- **Siguiente:** iteración 356, expansión: ítem 254 (Tamaño de los PRs abiertos, Análisis)

