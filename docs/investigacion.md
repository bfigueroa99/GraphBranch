# Investigación de mercado

De aquí sale la hoja de ruta de `IMPROVEMENTS.md` cuando se repone (regla 5 de la directiva): qué hacen
las herramientas parecidas, para quién, y qué implica para GraphBranch. Cada fuente lleva la fecha en que
se consultó y su URL, y dice solo lo que la página dice: lo que no consta, se anota como «no consta».

## Reglas

- **Frescura:** la investigación vale 30 días. Pasados, la próxima reposición de la hoja de ruta empieza
  por investigar de nuevo (`node tools/loop.mjs --check` lo avisa en R10).
- **Con qué:** `WebSearch` y `WebFetch` sobre la página oficial de cada herramienta. Sin esas herramientas
  (no están o se niegan) no se inventa nada: se repone con las ideas puntuadas de abajo, si la
  investigación está vigente, y si no, se dice en la bitácora y en Para Benjamin.
- **Puntaje:** `alcance × impacto / esfuerzo`, cada uno de 1 a 3. Alcance: 1 un nicho, 2 un grupo claro,
  3 casi todos los que usan la app o un público nuevo grande. Impacto: 1 un detalle, 2 útil, 3 cambia
  para qué sirve. Esfuerzo: 1 cabe holgado en una iteración, 2 una iteración justa, 3 hay que partirlo.
  En la hoja de ruta va tras el eje (`· Datos · 3×3/2.`), y con él elige el loop qué ítem toma (regla 2 de la
  directiva, desde el 2026-10-28: de mayor a menor puntaje, después de los `must` de Replica).
- **De la investigación a la hoja:** un ítem nuevo (después del 26) cita su fuente con `[inv. AAAA-MM-DD]`
  (una fecha de las entradas de abajo) o, si es una entrega más de otro ítem, `[parte del ítem K]`. Lo
  que falta frente a la app de referencia cita `[replica AAAA-MM-DD]` (la fecha de `replica/recon.md`;
  `[replica must AAAA-MM-DD]` si es un `must`; ver «Replica» en la directiva de `IMPROVEMENTS.md`), y lo que piden sus reseñas entra a la tabla de
  ideas de abajo con «Replica» en «De dónde».

## Fuentes

### 2026-10-13 · Gource

- **Qué es:** animación del historial de un repo como un árbol: directorios como ramas, archivos como
  hojas y los autores apareciendo cuando aportan. Lee logs de Git, Mercurial, Bazaar y SVN; saca la
  animación por `--output-stream` hacia ffmpeg, admite archivos de rótulos (captions), filtra por fechas
  (`--start-date`, `--stop-date`) y guarda capturas PNG. Versión 0.56 del 6 de marzo de 2026.
- **Fuente:** https://gource.io/ (consultada el 2026-10-13)
- **Implica:** el Replay grabado (#49) ya cubre lo de Gource en el navegador y sin instalar nada. Lo que
  falta frente a Gource: elegir el tramo de fechas del Replay y ponerle rótulos propios. Gource no es en
  vivo; GraphBranch sí.

### 2026-10-13 · gitk

- **Qué es:** el navegador gráfico de Git (Tcl/Tk): grafo de commits, detalle de cada uno y sus
  archivos. Filtra por fechas (`--since`, `--until`), por rutas (`-- <path>`), sigue un rango de líneas
  (`-L`) y, tras un merge con conflictos, muestra solo los commits que tocan esos archivos (`--merge`).
- **Fuente:** https://git-scm.com/docs/gitk (consultada el 2026-10-13)
- **Implica:** el filtro por ruta de archivo («qué ramas tocan `src/pagos.js`») es una herramienta básica
  que GraphBranch no tiene; encaja con Choques entre ramas (ítem 14) y la búsqueda (ítem 19).

### 2026-10-13 · Red de ramas de GitHub (network graph)

- **Qué es:** la línea de tiempo de los commits más recientes de toda la red del repo, forks incluidos,
  por dueño de rama. Muestra «hasta 100 de las ramas con push más reciente»; las demás, arrastrando.
- **Fuente:** https://docs.github.com/en/repositories/viewing-activity-and-data-for-your-repository/understanding-connections-between-repositories (consultada el 2026-10-13)
- **Implica:** GraphBranch ya supera el tope de 100 ramas (#15) y es en vivo (la página no dice que la
  red se actualice sola). Lo que la red tiene y GraphBranch no: los forks en el mismo grafo.

### 2026-10-13 · GitHub Pulse

- **Qué es:** el resumen de actividad de un repo: PRs abiertos y fusionados, issues abiertos y cerrados y
  los commits de los 15 que más aportaron a la rama por defecto, en los últimos 7 días (o el período que
  se elija).
- **Fuente:** https://docs.github.com/en/repositories/viewing-activity-and-data-for-your-repository/viewing-a-summary-of-repository-activity (consultada el 2026-10-13)
- **Implica:** el Resumen de la semana (ítem 23) compite con Pulse en un solo repo; su diferencia es
  juntar varios repos y una organización, y sacarlo como Markdown o imagen para compartir.

### 2026-10-13 · Métricas DORA

- **Qué es:** las métricas de entrega de software: tiempo de entrega de un cambio (del commit a
  producción), frecuencia de despliegue, tiempo de recuperación de un despliegue fallido, tasa de
  cambios fallidos y tasa de retrabajo.
- **Fuente:** https://dora.dev/guides/dora-metrics/ (consultada el 2026-10-13)
- **Implica:** lo que los equipos ya miden. Salud del repo (ítem 12) puede hablar ese idioma con lo que
  ya está cargado (de abierto a fusionado); la frecuencia de despliegue necesita Tags y despliegues
  (ítem 17), y la tasa de fallos, CI en el grafo (ítem 9).

### 2026-10-13 · GitKraken Desktop

- **Qué es:** cliente de Git con grafo de commits (gratis en el plan Community para repos locales y
  públicos), integraciones con GitHub, GitLab, Bitbucket y Azure DevOps (las versiones propias de cada
  servidor, desde el plan Advanced), espacios de trabajo con varios repos, Launchpad (PRs e issues por
  estado, Pro) y aviso cuando otro del equipo edita la misma zona del código (Pro). El estado de CI en el
  grafo no consta en la página.
- **Fuente:** https://www.gitkraken.com/git-client (consultada el 2026-10-13)
- **Implica:** los choques entre ramas (ítem 14) y una vista de PRs por estado (ítem 12) son funciones de
  pago en el cliente más conocido: GraphBranch las puede dar gratis y en vivo. Los servidores propios
  (ítems 13 y 25) se cobran como función de empresa: alcance chico para una web estática.

### 2026-10-13 · GitLens (VS Code)

- **Qué es:** extensión de VS Code con más de 40 millones de instalaciones. Gratis: blame en línea,
  CodeLens, búsqueda de commits e historial de archivos. Pro: el Commit Graph, worktrees, el historial
  visual de archivos, Launchpad y los repos privados.
- **Fuente:** https://www.gitkraken.com/gitlens (consultada el 2026-10-13)
- **Implica:** el grafo de ramas dentro de VS Code es de pago en la extensión más usada: la Extensión de
  VS Code (ítem 24) tiene un público enorme, pero hay que partirla (webview, token de la sesión,
  paquete).

### 2026-10-13 · Sourcetree

- **Qué es:** cliente de Git gratis para Windows y macOS, de Atlassian: diagramas de ramas, Git-flow
  integrado, Git LFS, submódulos y rebase interactivo; nombra como integración solo Bitbucket.
- **Fuente:** https://www.sourcetreeapp.com/ (consultada el 2026-10-13)
- **Implica:** el público de Bitbucket usa herramientas de Atlassian y no tiene un grafo en vivo en la
  web: Bitbucket Cloud (ítem 22) amplía la base, a esfuerzo medio. Sin Linux: la app de escritorio de
  GraphBranch sí corre en Linux.

### 2026-10-13 · GitUp

- **Qué es:** cliente de Git gratis y de código abierto para macOS 12.4 o más: un «Live Map» del grafo
  que se actualiza al instante, también con cambios hechos fuera de GitUp; deshacer y rehacer, instantáneas
  del repo y búsqueda instantánea. Dice cargar los 40.000 commits del repo de Git en menos de un segundo.
- **Fuente:** https://gitup.co/ (consultada el 2026-10-13)
- **Implica:** un grafo que reacciona al instante a un repo local es justo lo que pide Repos locales en la
  app de escritorio (ítem 10); GitUp es solo macOS, y GraphBranch corre en Windows, macOS y Linux.

### 2026-10-13 · Fork

- **Qué es:** cliente de Git para macOS y Windows, US$59,99 con evaluación gratis: rebase interactivo,
  resolución de conflictos, diferencias de imágenes y notificaciones discretas de la actividad de
  GitHub. No consta un grafo de ramas en la página.
- **Fuente:** https://git-fork.com/ (consultada el 2026-10-13)
- **Implica:** las notificaciones de actividad de GitHub son un valor reconocido; GraphBranch ya las tiene
  (panel, avisos, sonido, notificaciones del sistema) y le falta llevarlas fuera de la app: Slack y
  Discord (ítem 15).

### 2026-10-13 · Sublime Merge

- **Qué es:** cliente de Git para Windows, macOS y Linux: búsqueda instantánea mientras se escribe en
  todo el repo (por mensaje, autor, ruta o contenido), blame, historial de archivos, paleta de comandos y
  Git Flow. Precio y licencia no constan en la portada.
- **Fuente:** https://www.sublimemerge.com/ (consultada el 2026-10-13)
- **Implica:** buscar por mensaje, autor o ruta es lo esperable en una herramienta de historial:
  Búsqueda y filtro por autor (ítem 19) es una carencia visible y barata.

### 2026-10-13 · GitButler

- **Qué es:** cliente de Git con interfaz y CLI (`but`): ramas en paralelo sin cambiar de rama, ramas
  apiladas, línea de tiempo para deshacer, conflictos que se resuelven después, e integración con GitHub,
  GitLab y Bitbucket para PRs, ramas y estado de CI. Licencia Fair Source que pasa a MIT a los dos años.
- **Fuente:** https://github.com/gitbutlerapp/gitbutler (consultada el 2026-10-13)
- **Implica:** el estado de CI junto a las ramas es parte de lo básico de un cliente moderno: CI en el
  grafo (ítem 9) es de lo más valioso que falta. Las ramas apiladas (un PR sobre otro) son un dato que
  GraphBranch podría dibujar.

### 2026-10-13 · Learn Git Branching

- **Qué es:** visualizador y sandbox para aprender Git en el navegador: el árbol de commits cambia con
  cada comando, niveles por pestañas con «git golf» (cuántos comandos se usan), un constructor de niveles
  que exporta JSON y niveles compartidos por URL (`command`, `gist_level_id`). Todo del lado del cliente,
  sin servidor. Cuántos idiomas trae no consta (nombra a 20 personas que tradujeron).
- **Fuente:** https://github.com/pcottle/learnGitBranching (consultada el 2026-10-13)
- **Implica:** el modelo de Aprender git (ítem 16) está probado y es estático como GraphBranch. La
  diferencia posible: practicar sobre el grafo 2D o 3D de la app y en 40 idiomas, y compartir un ejercicio
  por URL.

### 2026-10-13 · git-sim

- **Qué es:** herramienta en Python (GPL-2.0) que dibuja lo que haría un comando de Git (unos 40: merge,
  rebase, reset, cherry-pick…) sobre el repo propio, sin tocarlo: página HTML interactiva, imagen o video
  (MP4/WebM). Tiene extensión de VS Code, una GitHub Action que comenta PRs y un servidor MCP.
- **Fuente:** https://github.com/initialcommit-com/git-sim (consultada el 2026-10-13)
- **Implica:** «qué pasaría si fusiono esto» sobre el repo real es una forma de aprender y de revisar que
  Aprender git (ítem 16) podría sumar en una segunda entrega; exige instalar Python y Manim, GraphBranch
  no.

### 2026-10-13 · Capas para OBS (streaming)

- **Qué es:** búsqueda de una capa de OBS que muestre la actividad de GitHub de quien transmite mientras
  programa: aparecen capas genéricas en HTML (listas de tareas, alertas) que se cargan como «Browser
  Source», pero ninguna lista para commits o PRs.
- **Fuente:** https://www.jeffgeerling.com/blog/2021/obs-task-list-overlay-livestream-todo-checklist/ y https://github.com/spenibus/obs-overlay-html-js (búsqueda del 2026-10-13)
- **Implica:** el Widget embebible y capa para streaming (ítem 11) llena un hueco sin competencia directa
  encontrada, con poco esfuerzo: la app ya es una página estática que OBS puede cargar.

### 2026-11-12 · Contributor Absence Factor (CHAOSS)

- **Qué es:** métrica de la comunidad CHAOSS (antes «Bus Factor»): el menor número de personas que suman
  el 50 % de las contribuciones de un tipo (commits, issues, comentarios…). Se ordena de más a menos y se
  suma hasta pasar la mitad; cuanto más bajo, más depende el proyecto de pocas personas. Responde «¿qué tan
  alto es el riesgo si se van los más activos?», y sirve mirada en el tiempo y entre varios repos.
- **Fuente:** https://chaoss.community/kb/metric-bus-factor/ (consultada el 2026-11-12)
- **Implica:** una cifra del repo, no una lista de personas: entra en la salud sin romper «describe al
  repositorio, nunca a personas», con los commits ya cargados y sin consultas.

### 2026-11-12 · Git Truck

- **Qué es:** visualización local e interactiva de un repo Git que se abre en el navegador: estructura,
  tipo de archivo, lo cambiado hace poco, quién cambió más líneas de cada archivo, dónde y cuándo trabajó
  cada persona e historia. Se instala con npm y corre sin nube ni seguimiento.
- **Fuente:** https://github.com/git-truck/git-truck (consultada el 2026-11-12)
- **Implica:** colorear las galaxias por la antigüedad del último cambio de cada archivo es lo que más se
  le acerca; en la web pide la fecha de cada archivo (una consulta por archivo en GitHub), así que encaja
  primero en las carpetas locales del escritorio.

### 2026-11-12 · Oh My Git!

- **Qué es:** juego libre para aprender Git: muestra las estructuras internas del repo en tiempo real,
  presenta los comandos como cartas con una descripción y un ícono (acción y referencia a la vez), tiene
  una terminal con un Git real y enseña a trabajar con remotos entre varios repos. Para Linux, macOS y
  Windows (itch.io). No consta su licencia en la portada ni si tiene niveles.
- **Fuente:** https://ohmygit.org/ (consultada el 2026-11-12)
- **Implica:** la práctica de git (ítem 16) solo se usa escribiendo: las cartas abren la puerta a quien
  todavía no sabe qué escribir, y los remotos (`push`, `fetch`) son lo que más falta en el simulador.

### 2026-11-12 · Información del repositorio en GitHub (Commits y Code frequency)

- **Qué es:** las gráficas de «Insights» de GitHub: Commits (los del último año por semana, sin merges, y
  el promedio por día de la semana) y Code frequency (líneas añadidas y borradas cada semana de toda la
  historia, como tabla, CSV o PNG); limitadas a repos de menos de 10.000 commits.
- **Fuente:** https://docs.github.com/en/repositories/viewing-activity-and-data-for-your-repository/analyzing-changes-to-a-repositorys-content (consultada el 2026-11-12)
- **Implica:** la salud ya cuenta commits por semana; le faltan las líneas añadidas y borradas (una
  consulta a `/stats/code_frequency`, al abrir el panel) y el reparto por día de la semana.

### 2026-11-12 · OSS Insight

- **Qué es:** plataforma gratuita de análisis sobre más de 10.000 millones de eventos de GitHub:
  estrellas, PRs, issues, commits, revisiones, contribuidores y salud de la comunidad; repos en tendencia,
  colecciones y un explorador de datos. Avisa que desde mediados de 2025 el feed de eventos de GitHub
  capta de menos estrellas, PRs e issues (cambio de paginación); los commits no.
- **Fuente:** https://ossinsight.io/ (consultada el 2026-11-12)
- **Implica:** lo que GraphBranch saca del feed de eventos (estrellas, forks, ramas nuevas) queda corto en
  repos con mucho movimiento, como ya dice Límites conocidos; las cifras que salen de los commits cargados
  (autores, ausencia) son las más firmes. No consta una comparación entre repos.

### 2026-11-13 · OpenSSF Scorecard

- **Qué es:** la herramienta de la Open Source Security Foundation que evalúa los riesgos de seguridad de un
  proyecto de código abierto con 18 comprobaciones automáticas (vulnerabilidades, herramienta de
  actualización de dependencias, mantenido, política de seguridad, licencia, protección de ramas, revisión de
  código, flujos peligrosos, dependencias fijadas, permisos de tokens, versiones firmadas…), cada una con un
  puntaje sobre 10. La portada le habla a quien mantiene un proyecto, a las organizaciones y a quien consume
  dependencias; el README enlaza una API REST con los puntajes ya calculados (escanea más de 1,3 millones de
  repos cada semana) y la insignia `https://api.scorecard.dev/projects/github.com/{owner}/{repo}/badge`.
- **Fuente:** https://scorecard.dev/ y https://github.com/ossf/scorecard (consultadas el 2026-11-13). Medido
  el 2026-11-13: `GET https://api.scorecard.dev/projects/github.com/ossf/scorecard` responde 200, sin token,
  con `access-control-allow-origin: *`, la fecha del análisis, el puntaje total y cada comprobación con su
  puntaje y su motivo.
- **Implica:** el panel de salud podría dar el puntaje de Scorecard y sus comprobaciones más bajas con una
  consulta por repo al abrirse, sin token; es un servidor nuevo en la CSP (`connect-src`), así que va con plan
  por consenso deliberado. Solo los repos de GitHub que Scorecard analizó tienen puntaje.

### 2026-11-13 · Swarmia (tiempo de ciclo de un PR)

- **Qué es:** plataforma de métricas de ingeniería para equipos. Define el tiempo de ciclo de un PR como la
  suma de tres etapas: en curso (del primer commit o de la apertura del PR, lo que pase antes, al primer
  pedido de revisión), en revisión (del primer pedido de revisión, o de la apertura si no hubo, a la
  aprobación final) y hasta fusionar (de la aprobación final a la fusión).
- **Fuente:** https://help.swarmia.com/features/metrics/pull-request-cycle-time (consultada el 2026-11-13)
- **Implica:** la salud ya da el tiempo a fusionar y el tiempo de entrega desde el primer commit; le falta
  partirlo en etapas para ver dónde espera un PR, con lo que ya traen los PRs fusionados.

### 2026-11-13 · GitHub Classroom

- **Qué es:** el servicio de GitHub para cursos. Cada tarea individual crea un repo por estudiante en la
  organización del curso, con el prefijo de la tarea y el usuario del estudiante (`assignment-1-octocat`; el
  prefijo es por defecto el título de la tarea y se puede cambiar). La visibilidad la elige quien crea la
  tarea.
- **Fuente:** https://docs.github.com/en/education/manage-coursework-with-github-classroom/teach-with-github-classroom/create-an-individual-assignment (consultada el 2026-11-13)
- **Implica:** las entregas de una tarea son los repos de una organización con un mismo prefijo: seguir la
  organización y quedarse con los de ese prefijo deja ver a la clase entera, cada entrega una galaxia (la
  constelación ya dibuja hasta 100 repos de una organización). Las privadas piden un token de la
  organización.

### 2026-11-13 · Dueños del código en GitHub (CODEOWNERS)

- **Qué es:** el archivo `CODEOWNERS` (en `.github/`, en la raíz o en `docs/`; GitHub usa el primero que
  encuentra, en ese orden) asigna patrones de archivo, con la sintaxis de gitignore, a personas o equipos, y
  el último patrón que coincide manda. GitHub pide revisión a los dueños cuando un PR toca sus archivos (no en
  los borradores) y usa el archivo de la rama base del PR.
- **Fuente:** https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners (consultada el 2026-11-13)
- **Implica:** GraphBranch podría decir de quién es cada archivo del diff de un commit, con una consulta al
  archivo de la rama por defecto y la coincidencia hecha en el navegador: a un equipo le dice a quién
  preguntar.

### 2026-11-13 · Notas de la versión generadas por GitHub

- **Qué es:** al publicar una versión, GitHub arma unas notas con la lista de PRs fusionados, la de quienes
  contribuyeron y un enlace al registro completo de cambios, desde la versión anterior que se elija;
  `.github/release.yml` las agrupa en categorías por etiqueta y excluye etiquetas o autores.
- **Fuente:** https://docs.github.com/en/repositories/releasing-projects-on-github/automatically-generated-release-notes (consultada el 2026-11-13)
- **Implica:** con lo ya cargado (los tags y los PRs fusionados con su autor), GraphBranch podría sacar un
  borrador de notas en Markdown de lo fusionado desde el último tag, sin publicar nada (la app no escribe en
  el repo); las categorías por etiqueta, en otra entrega.

### 2026-11-13 · Star History

- **Qué es:** sitio que se presenta como «The de facto GitHub star history graph»: la curva de estrellas de
  un repo de GitHub en el tiempo, la comparación entre repos y los que más crecieron en la semana. La portada
  no dice de dónde saca los datos.
- **Fuente:** https://www.star-history.com/ y, para los datos, https://docs.github.com/en/rest/activity/starring (consultadas el 2026-11-13)
- **Implica:** no entra a la hoja de ruta: la curva necesita la lista de stargazers con su fecha
  (`application/vnd.github.star+json`), y la documentación de la API dice que el acceso a esa lista se limita
  a administradores y colaboradores (desde julio de 2026). La salud sigue contando las estrellas del feed de
  eventos.

### 2026-11-13 · API de Gitea: estado combinado de un commit

- **Qué es:** la API de Gitea (la base de Forgejo y de Codeberg) da el estado combinado del CI de una rama, un
  tag o un commit: `GET /repos/{owner}/{repo}/commits/{ref}/status`, con `state` (pending, success, error,
  failure, warning o skipped), cada estado aparte y su total.
- **Fuente:** https://docs.gitea.com/api/next/operations/repo-get-combined-status-by-ref/ (consultada el 2026-11-13)
- **Implica:** el CI en el grafo, que hoy es de GitHub y de GitLab, podría llegar a Codeberg y a un Forgejo
  propio con una consulta por rama movida, como el de GitLab. La página de Forgejo Actions
  (https://forgejo.org/docs/latest/user/actions/overview/) no dice cómo informa sus resultados. Queda como
  candidata: la usaría un nicho.

### 2026-11-14 · Sentry (reporte de errores)

- **Qué es:** plataforma de monitoreo de aplicaciones: agrupa los errores en issues, cada uno con la traza de la pila,
  las migas (lo que pasó antes) y la versión y el entorno. Sus SDK limpian en el origen: `beforeSend` cambia o descarta
  cada evento antes de que salga y `beforeBreadcrumb` cada miga; en el SDK de JavaScript 10, `dataCollection` decide
  qué datos junta solo (el antiguo `sendDefaultPii` queda de respaldo), y el servidor limpia otra vez al recibir. Para
  una página sin compilación ofrece el Loader Script, que se actualiza solo, o los bundles de su CDN con la versión en
  la URL e `integrity`. En una extensión de navegador pide no usar `Sentry.init` (ensucia el estado global y puede
  mandar eventos al proyecto equivocado), sino un `BrowserClient` con su `Scope`, sin las integraciones globales y
  capturando a mano. El SDK de Electron (`@sentry/electron`, desde Electron 35) se inicia en el proceso principal, los
  eventos del renderizador pasan por él, y por defecto manda la IP y el id del usuario.
- **Fuente:** https://docs.sentry.io/platforms/javascript/configuration/options/,
  https://docs.sentry.io/platforms/javascript/install/loader/,
  https://docs.sentry.io/platforms/javascript/best-practices/shared-environments/ y
  https://docs.sentry.io/platforms/javascript/guides/electron/ (consultadas el 2026-11-14), y las guías del plugin
  `sentry` (https://github.com/getsentry/sentry-for-ai, commit c198c98: `references/concepts/data-scrubbing.md` y
  `errors.md`). Pedido de Benjamin del 2026-11-14.
- **Implica:** GraphBranch puede reportar sus fallos sin romper «sin CDN» ni «sin dependencias nuevas»: un emisor propio
  o el SDK fijado en `vendor/`, cargado solo si quien usa la app lo prende; el Loader queda fuera porque cambia solo.
  Sus reglas (sin tokens, cabeceras, URLs de las APIs, repos, ramas ni usuarios) caben en `beforeSend` y
  `beforeBreadcrumb`; en Electron hay que apagar lo que manda por defecto, y en la extensión va un cliente propio. Cada
  error que llegue es evidencia para Errores y QA del loop.

### 2026-11-17 · Mermaid: diagramas de grafo de git (gitGraph)

- **Qué es:** Mermaid dibuja diagramas a partir de texto; su `gitGraph` describe un grafo de git con `commit` (con
  `id`, `type` NORMAL, REVERSE o HIGHLIGHT y `tag`), `branch` (crea la rama y la deja como actual; un nombre que se
  confunde con una palabra de Mermaid va entre comillas, como `branch "cherry-pick"`), `checkout` (o `switch`),
  `merge` (con `id`, `tag` y `type`) y `cherry-pick` (con el `id` del commit de origen y, si es un merge, su
  `parent`). Va de izquierda a derecha, de arriba abajo o de abajo arriba, y tiene opciones como `mainBranchName` y
  el orden de cada rama. Los colores de los temas cubren 8 ramas y después se repiten. No consta el largo máximo ni
  qué caracteres admite un nombre, más allá de las comillas.
- **Fuente:** https://mermaid.js.org/syntax/gitgraph.html (consultada el 2026-11-17)
- **Implica:** GraphBranch ya tiene el grafo que quien explica una estrategia de ramas escribe a mano en Mermaid:
  exportarlo como `gitGraph` (las ramas a la vista y sus últimos commits, con tags y merges) da un diagrama de texto
  que se pega en la documentación, sin consultas nuevas.

### 2026-11-17 · Hub de Hugging Face (repos de modelos, datasets y spaces)

- **Qué es:** el Hub guarda modelos, datasets y spaces como repos de git. El cliente de JavaScript
  (`@huggingface/hub`) lista los commits de una revisión con `GET <hub>/api/<tipo>s/<repo>/commits/<revisión>`
  (`main` por defecto), con `limit` (100 por defecto) y la página siguiente en la cabecera `Link`; cada commit trae
  su id, título, mensaje, autores (usuario y avatar) y fecha, y el token es opcional (sin él no manda
  `Authorization`). El cliente de Python tiene además `list_repo_refs` para las ramas y los tags. La documentación de
  la API remite a su especificación OpenAPI y a los límites de uso generales; no consta si responde a una página de
  otro origen (CORS).
- **Fuente:** https://huggingface.co/docs/hub/api,
  https://huggingface.co/docs/huggingface_hub/en/package_reference/hf_api.md y
  https://cdn.jsdelivr.net/npm/@huggingface/hub@2.11.0/src/lib/list-commits.ts (consultadas el 2026-11-17)
- **Implica:** una fuente nueva con un público grande que hoy no está (quien publica modelos y datasets): su rama
  `main` y sus commits caben en el modo lista de siempre. Falta comprobar la ruta de las refs y el CORS antes de
  construir; sin CORS, la primera entrega es de escritorio.

### 2026-11-17 · Firma de los commits en GitHub (GraphQL)

- **Qué es:** el objeto `Commit` de la API GraphQL de GitHub tiene `signature`: «Commit signing information, if
  present». Los commits que se hacen con `createCommitOnBranch` los firma GitHub y se ven como verificados. La página
  no detalla los campos de la firma ni sus estados.
- **Fuente:** https://docs.github.com/en/enterprise-server@3.19/graphql/reference/commits (consultada el 2026-11-17)
- **Implica:** la consulta de commits de siempre puede pedir la firma y la app puede decir qué commits de la rama por
  defecto no la tienen verificada, para los equipos que la exigen; los campos se comprueban en el esquema.

### 2026-11-17 · La cola de fusión de GitHub (merge queue)

- **Qué es:** la cola de fusión pone en fila los PRs listos para fusionar. Su API es de GraphQL: las mutaciones
  `enqueuePullRequest` y `dequeuePullRequest`, el campo `mergeQueue` del repositorio (el contenido de la cola o su
  configuración) y `mergeQueueEntry` del PR («its state, position in the queue, estimated time to merge»). No
  menciona REST ni webhooks.
- **Fuente:** https://github.blog/changelog/2023-04-19-pull-request-merge-queue-public-beta-api-support-and-recent-fixes
  (consultada el 2026-11-17)
- **Implica:** en un repo con cola, «aprobado» no dice cuándo se fusiona; un campo más en la consulta de PRs daría
  su lugar y su estado en la ficha de la rama y en el Launchpad, sin consultas nuevas.

### 2026-11-17 · Alertas de Dependabot (API REST de GitHub)

- **Qué es:** `GET /repos/{owner}/{repo}/dependabot/alerts` lista las alertas de dependencias vulnerables de un repo,
  filtradas por `state` (auto_dismissed, dismissed, fixed, open) y `severity` (low, medium, high, critical), hasta
  100 por página. Pide un token con permiso de lectura de «Dependabot alerts» (en un token clásico, `security_events`,
  o `public_repo` si solo se usa con repos públicos). La gravedad viene en `security_advisory.severity` y en
  `security_vulnerability.severity`. No consta si responde sin autenticar.
- **Fuente:** https://docs.github.com/en/enterprise-server@3.19/rest/dependabot/alerts (consultada el 2026-11-17)
- **Implica:** el panel de salud podría contar las alertas abiertas por gravedad con una consulta al abrirlo, con el
  token de siempre y solo si tiene el permiso; sin él, decirlo y no insistir.

### 2026-12-14 · Hitos de un repo de GitHub (API REST)

- **Qué es:** `GET /repos/{owner}/{repo}/milestones` lista los hitos de un repo (`state` open, closed o all;
  orden por `due_on` o `completeness`), cada uno con `title`, `open_issues`, `closed_issues` y `due_on`.
- **Fuente:** https://docs.github.com/en/rest/issues/milestones (consultada el 2026-12-14)
- **Implica:** el panel de salud podría mostrar el avance de cada hito abierto (cerrados sobre el total y su
  fecha) con una consulta al abrirlo, para los equipos que planifican con hitos. La página no dice si se lee sin
  token en un repo público («no consta»): se comprueba al construir.

### 2026-12-14 · Avisos de seguridad publicados de un repo de GitHub

- **Qué es:** `GET /repos/{owner}/{repo}/security-advisories` lista los avisos de seguridad del repo; con
  `state=published`, los publicados, cada uno con `ghsa_id`, `cve_id`, `severity`, `summary` y `published_at`.
- **Fuente:** https://docs.github.com/en/rest/security-advisories/repository-advisories (consultada el 2026-12-14)
- **Implica:** la página dice que cualquiera puede ver un aviso publicado de un repo público; el panel de salud
  podría listar los publicados con su gravedad y su fecha, distinto de las alertas de Dependabot (que piden
  permiso de administración).

### 2026-12-14 · Discusiones de GitHub (GraphQL)

- **Qué es:** `repository.discussions` lista las discusiones de un repo, con filtro `answered` y orden por
  `CREATED_AT` o `UPDATED_AT`; cada una trae `title`, `createdAt`, `isAnswered`, `answer`, `category` y
  `comments.totalCount`. Para un repo público pide un token con `public_repo`.
- **Fuente:** https://docs.github.com/en/graphql/guides/using-the-graphql-api-for-discussions (consultada el 2026-12-14)
- **Implica:** hoy el feed solo muestra las discusiones nuevas y sus comentarios; con token, el panel de salud
  podría contar las preguntas sin respuesta y su edad, como hace con los issues abiertos.

### 2026-12-14 · GitHub Projects (GraphQL)

- **Qué es:** los Projects se leen con la API GraphQL (`ProjectV2`): sus `items`, con `fieldValues` (el
  `Status` es un campo de selección única) y su `content` (issue, PR o borrador). Leer pide un token con
  `read:project`; sin permiso, un ítem sale como `REDACTED`. La página no dice si un project público se lee sin
  token («no consta»).
- **Fuente:** https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/using-the-api-to-manage-projects (consultada el 2026-12-14)
- **Implica:** un tablero del project (columnas por `Status`) junto al grafo, con las ramas de cada issue o PR,
  para los equipos que planifican en Projects; pide un permiso más del token.

### 2026-12-14 · Gerrit (API REST)

- **Qué es:** el servidor de revisión de código de Android, Chromium y Go, entre otros. Su API REST responde
  sin autenticar con lo que un anónimo puede leer; cada respuesta JSON empieza con `)]}'`, que hay que quitar;
  con token, el prefijo `/a/`. El acceso desde otro origen (CORS) existe solo si el administrador configuró
  `site.allowOriginRegex`. Paginación: no consta en esa página.
- **Fuente:** https://gerrit-review.googlesource.com/Documentation/rest-api.html (consultada el 2026-12-14)
- **Implica:** una fuente nueva para un público que hoy no llega (proyectos grandes en Gerrit); por el CORS, la
  primera entrega encaja en la app de escritorio, y en la web solo donde el servidor lo permita.

### 2026-12-22 · `mergeable` de un pull request de GitHub

- **Qué es:** un pull request dice en `mergeable` si se puede fusionar (`true`), si no (`false`) o que GitHub todavía lo calcula
  (`null`, y hay que volver a preguntar).
- **Fuente:** https://docs.github.com/en/rest/pulls/pulls (consultada el 2026-12-22)
- **Implica:** el Launchpad puede decir qué PRs chocan con su base. El nombre de sus valores en GraphQL no se pudo leer en la
  página: se comprueba al construir.

### 2026-12-22 · Enlaces a un commit

- **Qué es:** GitKraken comparte enlaces a un repo, una rama o un commit; en GitHub, un enlace con el ID del commit lleva siempre a esa
  versión.
- **Fuente:** https://help.gitkraken.com/gitkraken-desktop/linking/ y
  https://docs.github.com/en/repositories/working-with-files/using-files/getting-permanent-links-to-files (consultadas el 2026-12-22)
- **Implica:** un enlace de GraphBranch puede abrir el grafo en un commit.

### 2026-12-22 · git merge --squash, git rebase --onto, git log y git commit --fixup

- **Qué es:** `merge --squash` deja el árbol y el índice como tras la fusión, sin commit, sin mover HEAD y sin `MERGE_HEAD`;
  `rebase --onto <newbase>` recrea los commits sobre otra base; `log` acepta `-<n>` y rangos `A..B`; `commit --fixup=<commit>` hace
  un commit que `rebase --autosquash` junta con el suyo.
- **Fuente:** https://git-scm.com/docs/git-merge, https://git-scm.com/docs/git-rebase/2.25.0, https://git-scm.com/docs/git-log y
  https://git-scm.com/docs/git-commit (consultadas el 2026-12-22)
- **Implica:** cuatro entregas para la práctica de git, cada una contra la salida de git de verdad.

### 2026-12-22 · Lenguajes y etiqueta «good first issue» de GitHub

- **Qué es:** `GET /repos/{owner}/{repo}/languages` da un número por lenguaje (visto con este mismo repo); GitHub los saca de Linguist
  al empujar a la rama por defecto. La etiqueta `good first issue` ayuda a que la gente encuentre por dónde empezar, y
  `GET /repos/{owner}/{repo}/issues` filtra por `labels` y mezcla los PRs.
- **Fuente:** https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-repository-languages,
  https://docs.github.com/en/communities/setting-up-your-project-for-healthy-contributions/encouraging-helpful-contributions-to-your-project-with-labels
  y https://docs.github.com/en/rest/issues/issues (consultadas el 2026-12-22)
- **Implica:** dos secciones nuevas de la salud, con una consulta cada una al abrirla.

### 2026-12-22 · prefers-contrast y @media print

- **Qué es:** `prefers-contrast` dice si la persona pidió más contraste (`more`), menos (`less`) o colores propios (`custom`); el medio
  `print` es para el papel y la vista previa de impresión.
- **Fuente:** https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-contrast y
  https://developer.mozilla.org/en-US/docs/web/css/@media (consultadas el 2026-12-22)
- **Implica:** la app puede subir su contraste sola y sacar la salud en papel o PDF.

### 2026-12-22 · Mattermost (webhooks entrantes)

- **Qué es:** un webhook entrante de Mattermost recibe un POST con JSON (`{"text": "…"}`) en una URL con una clave
  generada (`https://<servidor>/hooks/<clave>`) y lo publica en un canal. Por compatibilidad con los webhooks
  entrantes de Slack, sin `Content-Type` el cuerpo va con `payload=` delante. Un administrador del sistema puede
  tenerlos apagados.
- **Fuente:** https://developers.mattermost.com/integrate/webhooks/incoming/ (consultada el 2026-12-22)
- **Implica:** los avisos de la app de escritorio ya van a Slack, Discord y Teams; Mattermost, donde se instala
  en un servidor propio, recibe el mismo `{"text"}` sin otro formato. La URL es un secreto, como las demás.

### 2026-12-22 · Google Chat (webhooks entrantes)

- **Qué es:** un webhook entrante manda mensajes a un espacio de Google Chat desde un servicio externo; cada
  webhook sirve solo en el espacio donde se registró, y en mensajes directos solo si todos tienen las apps de Chat
  activadas.
- **Fuente:** https://developers.google.com/workspace/chat/quickstart/webhooks (consultada el 2026-12-22)
- **Implica:** los equipos de Google Workspace podrían recibir los avisos (releases, merges a la rama por
  defecto, CI en rojo, force-push) en un espacio, como ya los reciben Slack, Discord y Teams. El ejemplo de la
  página manda un JSON con `text` y `Content-Type: application/json`.

### 2026-12-22 · matrix-hookshot (webhooks genéricos de Matrix)

- **Qué es:** el puente hookshot de Matrix admite webhooks genéricos entrantes: un servicio llama a una URL única
  y el mensaje entra a una sala de Matrix, sin saber del protocolo. Se activa en la configuración del puente.
- **Fuente:** https://matrix-org.github.io/matrix-hookshot/latest/setup/webhooks.html (consultada el 2026-12-22)
- **Implica:** una sala de Matrix con hookshot podría recibir los avisos; depende de que quien administra el
  servidor tenga el puente, así que es un nicho.

### 2026-12-22 · CodeScene (hotspots)

- **Qué es:** CodeScene parte de los archivos que más cambian («change frequency») y tienen baja salud de código, y
  los prioriza además si cambian junto con otros módulos o los tocan muchas personas de equipos distintos.
- **Fuente:** https://codescene.io/docs/guides/technical/hotspots.html (consultada el 2026-12-22)
- **Implica:** la frecuencia de cambio sale de la historia que GraphBranch ya lee: los archivos más cambiados en
  lo cargado son una primera mirada a dónde se concentra el trabajo, sin medir la calidad del código (eso es de
  CodeScene). En una carpeta local, `git log` da los archivos de cada commit sin cuota.

### 2026-12-22 · El tamaño de un pull request en la API de GitHub

- **Qué es:** la respuesta de un pull request de la API REST de GitHub trae `commits`, `additions`, `deletions` y
  `changed_files`.
- **Fuente:** https://docs.github.com/en/rest/pulls/pulls (consultada el 2026-12-22)
- **Implica:** el tamaño de cada PR abierto (líneas y archivos) ayuda a ver de un vistazo cuál es grande antes de
  revisarlo. Si la consulta de PRs de GraphQL ya puede pedir esos campos en la misma consulta no consta en esta
  página: se comprueba al construir.

### 2026-12-22 · Tower (deshacer)

- **Qué es:** el cliente de Git Tower promete «Undo Anything — Just press Cmd+Z»: deshacer la última operación con
  un atajo.
- **Fuente:** https://www.git-tower.com/features/undo (consultada el 2026-12-22)
- **Implica:** en la práctica de git de GraphBranch, quien aprende podría deshacer el último comando (el estado
  del repo simulado de antes) con un comando o un atajo, sin empezar el ejercicio de nuevo.

### 2026-12-22 · Conventional Commits 1.0.0

- **Qué es:** una convención para el título de cada commit: «`<type>[optional scope]: <description>`», con el
  alcance entre paréntesis. La especificación define solo `fix` (arregla un error) y `feat` (una función nueva);
  `build`, `chore`, `ci`, `docs`, `style`, `refactor`, `perf` y `test` son los que recomienda la convención de
  Angular y no son obligatorios. Un cambio que rompe se marca con «`!`» justo antes de los dos puntos o con el pie
  «BREAKING CHANGE:», en cualquier tipo; con SemVer, `fix` es PATCH, `feat` MINOR y un cambio que rompe, MAJOR.
- **Fuente:** https://www.conventionalcommits.org/en/v1.0.0/ (consultada el 2026-12-22)
- **Implica:** de los mensajes que GraphBranch ya cargó (sin consultas) se puede contar qué tipo de trabajo entra
  (funciones, arreglos, documentación…) y cuántos cambios rompen, en la salud del repo; y agrupar por tipo el
  borrador de notas de la versión.

### 2026-12-22 · Keep a Changelog 1.1.0

- **Qué es:** una guía para escribir el registro de cambios de un proyecto, con las categorías «Added», «Changed»,
  «Deprecated», «Removed», «Fixed» y «Security», y una sección «Unreleased» arriba para lo que todavía no salió.
- **Fuente:** https://keepachangelog.com/en/1.1.0/ (consultada el 2026-12-22)
- **Implica:** el borrador de notas de la versión de GraphBranch podría salir en esas secciones cuando los commits
  siguen Conventional Commits (`feat` a «Added», `fix` a «Fixed»…), listo para pegar en un CHANGELOG.

### 2026-12-22 · Estadísticas de un repo de GitHub: commits por día y hora (punch card)

- **Qué es:** `GET /repos/{owner}/{repo}/stats/punch_card` da arreglos con «the day number, hour number, and number
  of commits» (día de 0 a 6, de domingo a sábado; hora de 0 a 23), con las horas «based on the time zone of
  individual commits»; sin caché, responde 202 y arma los datos en segundo plano.
- **Fuente:** https://docs.github.com/en/rest/metrics/statistics (consultada el 2026-12-22)
- **Implica:** un mapa de día y hora de los commits; con lo ya cargado alcanza para un primer paso sin consultas,
  como los commits por día de la semana (ítem 207).

### 2026-12-22 · Corridas de workflow de un repo de GitHub (Actions)

- **Qué es:** `GET /repos/{owner}/{repo}/actions/runs` lista las corridas con `created_at`, `updated_at`,
  `run_started_at`, `status`, `conclusion` y `head_branch`; filtra por `branch` y `status`, con `per_page` de
  hasta 100. «Anyone with read access to the repository can use this endpoint»; sin autenticación en un repo
  público, no consta.
- **Fuente:** https://docs.github.com/en/rest/actions/workflow-runs (consultada el 2026-12-22)
- **Implica:** cuánto tarda el CI de la rama por defecto (de `run_started_at` a `updated_at` de las corridas
  terminadas) y si sube o baja, en la salud, con una consulta al abrirla.

### 2026-12-22 · Comparar dos commits en la API de GitHub

- **Qué es:** `GET /repos/{owner}/{repo}/compare/{basehead}` («BASE...HEAD») devuelve `status` (diverged, ahead,
  behind, identical), `ahead_by`, `behind_by`, `total_commits` y `merge_base_commit`, con la lista de commits
  limitada a 250 sin paginar.
- **Fuente:** https://docs.github.com/en/rest/commits/commits (consultada el 2026-12-22)
- **Implica:** la ficha de una rama podría decir exacto cuánto va por delante y por detrás de la rama por defecto,
  aunque su historia no esté cargada entera (hoy «Comparar dos ramas» cuenta solo lo cargado).

### 2026-12-22 · Reglas de una rama en la API de GitHub (rulesets)

- **Qué es:** `GET /repos/{owner}/{repo}/rules/branches/{branch}` «Returns all active rules that apply to the
  specified branch», del nivel que sean (repo u organización); entre sus tipos, `pull_request`,
  `required_status_checks`, `non_fast_forward`, `deletion`, `required_signatures` y `merge_queue`. Quién puede
  leerlas y si se leen sin autenticación: no consta.
- **Fuente:** https://docs.github.com/en/rest/repos/rules (consultada el 2026-12-22)
- **Implica:** la ficha de la rama por defecto podría decir qué la protege (pide PR, pide checks, no deja
  force-push), con una consulta al abrirla; hoy GraphBranch solo marca si una rama está protegida.

### 2026-12-22 · Perfil de comunidad de un repo de GitHub

- **Qué es:** `GET /repos/{owner}/{repo}/community/profile` da `health_percentage` («a percentage of how many of the recommended
  community health files are present»), `description`, `documentation` y `files` (`code_of_conduct`, `contributing`,
  `issue_template`, `pull_request_template`, `license`, `readme`). «The repository cannot be a fork». Con un token fino
  pide leer *Contents*; sin autenticación sirve para lo público.
- **Fuente:** https://docs.github.com/en/rest/metrics/community (consultada el 2026-12-22)
- **Implica:** la salud puede decir qué le falta a un repo público para recibir contribuciones, con una consulta al abrirla.

### 2026-12-22 · git bisect

- **Qué es:** busca con una búsqueda binaria el commit que introdujo un cambio; subcomandos `start`, `bad`, `good`, `skip`, `next`,
  `reset`, `log`, `replay`, `run`, `terms`, `visualize` y `help`. Al terminar «will print out a description of the first bad commit».
- **Fuente:** https://git-scm.com/docs/git-bisect (consultada el 2026-12-22)
- **Implica:** un ejercicio de la práctica de git que hoy no existe: hallar el commit que rompió algo.

### 2026-12-22 · git status y git log

- **Qué es:** `status -s` da `<xy> <path>`: X, el índice; Y, el árbol de trabajo; `??`, sin seguir; con conflictos, `UU` y sus
  variantes; con `-b`, antes una línea `## <rama>` con su seguimiento. `log --graph` dibuja la historia con texto a la izquierda.
- **Fuente:** https://git-scm.com/docs/git-status y https://git-scm.com/docs/git-log (consultada el 2026-12-22)
- **Implica:** las dos formas cortas que faltan en la práctica.

### 2026-12-22 · GitLab: clonar en otros programas

- **Qué es:** GitLab (desde la 19.7) deja a la administración sumar programas al botón de clonar, con una plantilla que lleva
  `{url}` una vez; ejemplos: `vscodium://vscode.git/clone?url={url}`, `gittower://openRepo/{url}` y
  `sourcetree://cloneRepo?cloneUrl={url}`. La de VS Code (`vscode://`) no consta en la página.
- **Fuente:** https://docs.gitlab.com/administration/settings/code-dropdown-custom-clients/ (consultada el 2026-12-22)
- **Implica:** desde el grafo se puede pasar al clon con un enlace, sin permisos ni servidor.

### 2026-12-22 · Swarmia: métricas de código y tamaño de los PRs

- **Qué es:** separa lo que un PR pasa en curso, en revisión y hasta fusionarse; «Time to first human review» deja fuera a los
  bots. El tamaño es «lines added + lines removed», con tramos: «Great: < 200 lines», «Good: < 500 lines» y «Needs attention: ≥ 500 lines».
- **Fuente:** https://help.swarmia.com/features/metrics/code-metrics y https://help.swarmia.com/metrics-and-definitions/batch-size (consultada el 2026-12-22)
- **Implica:** con lo que la app ya carga alcanza para los tramos de tamaño de los PRs abiertos y para ver quién revisa.

### 2026-12-23 · Releases y descargas en GitHub

- **Qué es:** la lista de releases trae de cada archivo `name`, `size` y `download_count`; en un repo público, sin autenticación.
- **Fuente:** https://docs.github.com/en/rest/releases/releases (consultada el 2026-12-23)
- **Implica:** una consulta alcanza para decir qué instalador se baja y cuál no.

### 2026-12-23 · Tráfico de un repo de GitHub

- **Qué es:** `/traffic/views` y `/traffic/clones` dan los últimos 14 días, por día o por semana; `/traffic/popular/paths` y
  `/traffic/popular/referrers`, los 10 primeros. Pide un token con «Administration» de lectura y acceso de escritura al repo.
- **Fuente:** https://docs.github.com/en/rest/metrics/traffic (consultada el 2026-12-23)
- **Implica:** es de quien mantiene el repo: sin permiso, la sección no sale.

### 2026-12-23 · Issues que cierra un PR

- **Qué es:** `closingIssuesReferences` de `PullRequest` en GraphQL: los issues que el PR podría cerrar, paginados.
- **Fuente:** https://docs.github.com/en/graphql/reference/pulls (consultada el 2026-12-23)
- **Implica:** con token, la ficha de un PR puede decir para qué es.

### 2026-12-23 · Ventana flotante (Document Picture-in-Picture)

- **Qué es:** `documentPictureInPicture.requestWindow({ width, height })` abre una ventana siempre encima con contenido propio. Pide un
  gesto de la persona y HTTPS; los estilos se copian a mano y `pagehide` avisa que se cerró. MDN la marca «Limited availability».
- **Fuente:** https://developer.mozilla.org/en-US/docs/Web/API/DocumentPictureInPicture/requestWindow y https://developer.mozilla.org/en-US/docs/Web/API/Document_Picture-in-Picture_API/Using (consultada el 2026-12-23)
- **Implica:** el modo TV en chico, sobre el editor. Donde no está la API, el botón no sale.

### 2026-12-23 · Número en el ícono (Badging API)

- **Qué es:** `navigator.setAppBadge(n)` pone un número en el ícono de una app instalada y `clearAppBadge()` lo quita. Pide HTTPS; MDN la
  marca «Limited availability».
- **Fuente:** https://developer.mozilla.org/en-US/docs/Web/API/Badging_API (consultada el 2026-12-23)
- **Implica:** los avisos que llegaron con la ventana oculta pueden verse en la barra.

### 2026-12-23 · ntfy

- **Qué es:** avisos al celular con un POST a un tema, sin registro; título, prioridad, etiquetas y enlace van en cabeceras (`X-Title`,
  `X-Priority`, `X-Tags`, `X-Click`). El nombre del tema es «essentially a password». ntfy.sh no deja publicar desde páginas web de otros sitios.
- **Fuente:** https://docs.ntfy.sh/publish/ (consultada el 2026-12-23)
- **Implica:** va en la app de escritorio, como los otros avisos, y el tema se guarda como un secreto.

### 2026-12-23 · git worktree

- **Qué es:** `add [-b <rama>] <ruta> [<commit>]`, `list`, `remove` y `prune`. `add` se niega si la rama ya está en otro worktree, y `remove`
  si hay cambios, salvo con `--force`.
- **Fuente:** https://git-scm.com/docs/git-worktree (consultada el 2026-12-23)
- **Implica:** lo que falta en la práctica para quien trabaja en dos ramas, o con agentes, a la vez.

### 2026-12-23 · Alertas de code scanning y de secretos en GitHub

- **Qué es:** `GET /repos/{owner}/{repo}/code-scanning/alerts` (con `state` y `severity`; cada alerta trae `rule` y `tool`) y
  `GET /repos/{owner}/{repo}/secret-scanning/alerts`, que por defecto trae el secreto y con `hide_secret=true` no. Piden un token con
  «Code scanning alerts» o «Secret scanning alerts» de lectura.
- **Fuente:** https://docs.github.com/en/rest/code-scanning/code-scanning y https://docs.github.com/en/rest/secret-scanning/secret-scanning (consultada el 2026-12-23)
- **Implica:** van como las de Dependabot: solo con permiso, y de los secretos solo la cuenta y el tipo.

### 2026-12-23 · Accesos directos en el manifiesto

- **Qué es:** `shortcuts`, una lista con `name` y `url` (y `short_name`, `description` e `icons` si se quiere), que el sistema muestra en el
  menú del ícono de una app instalada. La `url` va dentro del alcance de la app. MDN la marca «Limited availability».
- **Fuente:** https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/shortcuts (consultada el 2026-12-23)
- **Implica:** no necesita código: las URL ya existen.

### 2026-12-23 · Coautores de un commit en GitHub

- **Qué es:** una línea `Co-authored-by: nombre <correo>` por persona al final del mensaje, tras una línea en blanco; el correo tiene que ser de su cuenta (o el privado de GitHub) para que se la atribuya.
- **Fuente:** https://docs.github.com/en/pull-requests/committing-changes-to-your-project/creating-and-editing-commits/creating-a-commit-with-multiple-authors (consultada el 2026-12-23)
- **Implica:** sale del mensaje, sin consultas; el correo no se muestra.

### 2026-12-23 · Reglas de .gitignore

- **Qué es:** gana el último patrón que coincide; `!` vuelve a incluir, pero no si la carpeta de arriba está excluida; `/` al final es solo carpetas y al principio o en medio, relativo al archivo; no toca lo que git ya sigue.
- **Fuente:** https://git-scm.com/docs/gitignore (consultada el 2026-12-23)
- **Implica:** el ejercicio que enseña algo es el del archivo ya seguido.

### 2026-12-23 · git-standup

- **Qué es:** por defecto muestra los commits propios desde el último día hábil (semana de lunes a viernes); se elige autor, cuántos días y la semana laboral.
- **Fuente:** https://github.com/kamranahmedse/git-standup (consultada el 2026-12-23)
- **Implica:** el lunes mira al viernes; con todos los repos a la vez sirve a un equipo.

### 2026-12-23 · Estadísticas de commits por semana

- **Qué es:** `GET /repos/{owner}/{repo}/stats/commit_activity`: por semana, `days` (desde el domingo), `total` y `week`; sin token en repos públicos; responde 202 mientras se calcula y hay que volver a pedir.
- **Fuente:** https://docs.github.com/en/rest/metrics/statistics (consultada el 2026-12-23)
- **Implica:** una consulta por apertura del panel, y decir que se está calculando.

### 2026-12-23 · Generador de códigos QR

- **Qué es:** biblioteca con licencia MIT, también en JavaScript, con las 40 versiones y los 4 niveles de corrección.
- **Fuente:** https://www.nayuki.io/page/qr-code-generator-library (consultada el 2026-12-23)
- **Implica:** se puede copiar un archivo sin sumar una dependencia ni pedir la imagen a un servicio.

### 2026-12-23 · Traer un PR a tu equipo

- **Qué es:** `git fetch origin pull/ID/head:RAMA` y `git switch RAMA`, o `gh pr checkout`; `refs/pull/` es de solo lectura.
- **Fuente:** https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/reviewing-changes-in-pull-requests/checking-out-pull-requests-locally (consultada el 2026-12-23)
- **Implica:** sirve con un fork; en GitLab la referencia es otra y falta su fuente.

### 2026-12-23 · Actividad de cada contribuidor

- **Qué es:** `GET /repos/{owner}/{repo}/stats/contributors`: por persona, `total` y `weeks` con `w`, `a`, `d` y `c`; responde 202 mientras se calcula; con 10.000 commits o más, `a` y `d` van en 0.
- **Fuente:** https://docs.github.com/en/rest/metrics/statistics (consultada el 2026-12-23)
- **Implica:** usar solo los commits (`c`), y decir que se está calculando.

### 2026-12-23 · Sub-issues de GitHub

- **Qué es:** `GET /repos/{owner}/{repo}/issues/{issue_number}/sub_issues`, hasta 100 por página, sin token en repos públicos.
- **Fuente:** https://docs.github.com/en/rest/issues/sub-issues (consultada el 2026-12-23)
- **Implica:** una consulta al abrir la ficha, no una por issue de la lista.

### 2026-12-23 · Ordenar por reacciones

- **Qué es:** `sort:reactions-+1-desc` en la búsqueda de issues; la lista de issues del repo no admite ese orden.
- **Fuente:** https://docs.github.com/en/search-github/getting-started-with-searching-on-github/sorting-search-results (consultada el 2026-12-23)
- **Implica:** gasta la cuota de búsqueda, que es aparte y más chica.

### 2026-12-23 · OPML 2.0

- **Qué es:** una lista de suscripciones es un `outline` por canal, con `type`, `text` y `xmlUrl` obligatorios y `htmlUrl` opcional; la raíz lleva `version`.
- **Fuente:** https://listparser.readthedocs.io/en/latest/specifications/opml-2.0.html (consultada el 2026-12-23)
- **Implica:** un archivo que cualquier lector importa.

### 2026-12-23 · Enlaces directos a Codespaces

- **Qué es:** `https://codespaces.new/OWNER/REPO/tree/RAMA`, con `?quickstart=1` para retomar el que ya existe; pide sesión en GitHub.
- **Fuente:** https://docs.github.com/en/codespaces/setting-up-your-project-for-codespaces/setting-up-your-repository/facilitating-quick-creation-and-resumption-of-codespaces (consultada el 2026-12-23)
- **Implica:** es solo un enlace; gasta las horas de quien lo abre, y hay que decirlo.

### 2026-12-23 · SBOM de GitHub (descartado)

- **Qué es:** la consulta directa, `GET …/dependency-graph/sbom`, figura como en retiro, sin acceso desde el 13 de noviembre de 2026; la nueva genera un informe y redirige a una dirección temporal.
- **Fuente:** https://docs.github.com/en/rest/dependency-graph/sboms (consultada el 2026-12-23)
- **Implica:** no se toma: la página tendría que bajar de un dominio que hoy no permite.

### 2026-12-23 · Comparar entre forks

- **Qué es:** `GET /repos/{owner}/{repo}/compare/{base}...{head}`: con `USUARIO:rama` compara con la rama de otro repo de la misma red, y da `ahead_by` y `behind_by`.
- **Fuente:** https://docs.github.com/en/rest/commits/commits (consultada el 2026-12-23)
- **Implica:** una consulta al abrir la salud; `parent` ya viene en la ficha del repo.

### 2026-12-23 · Versión siguiente según los commits

- **Qué es:** `fix` corresponde a PATCH, `feat` a MINOR y un cambio que rompe, con `!` o el pie `BREAKING CHANGE:`, a MAJOR; los demás tipos no cambian la versión.
- **Fuente:** https://www.conventionalcommits.org/en/v1.0.0/ (consultada el 2026-12-23)
- **Implica:** sale de lo cargado, sin consultas; por debajo de 1.0.0 cada proyecto decide, y hay que decirlo.

### 2026-12-23 · Traductor del navegador

- **Qué es:** la API Translator traduce en el equipo: Chrome de escritorio desde la 138 y de Android desde la 161; pide un gesto si tiene que bajar el idioma; Safari y Firefox no la tienen.
- **Fuente:** https://developer.chrome.com/docs/ai/translator-api (consultada el 2026-12-23)
- **Implica:** el texto no sale del equipo; se ofrece solo donde existe.

### 2026-12-23 · Corridas en espera

- **Qué es:** el listado de corridas acepta `status=waiting` y `status=action_required`.
- **Fuente:** https://docs.github.com/en/rest/actions/workflow-runs (consultada el 2026-12-23)
- **Implica:** una consulta al abrir la salud, solo de GitHub.

### 2026-12-23 · Primera respuesta (CHAOSS)

- **Qué es:** cuánto pasa entre que se crea algo que pide atención y la primera respuesta; recomienda dejar fuera a los bots.
- **Fuente:** https://www.chaoss.community/kb/metric-time-to-first-response/ (consultada el 2026-12-23)
- **Implica:** la respuesta del propio autor tampoco cuenta: eso lo decide GraphBranch.

### 2026-12-23 · Parche de un commit

- **Qué es:** la misma consulta de un commit devuelve el parche con `Accept: application/vnd.github.patch`.
- **Fuente:** https://docs.github.com/en/rest/commits/commits (consultada el 2026-12-23)
- **Implica:** un archivo por commit, sin otra dirección ni permiso.

### 2026-12-23 · git describe --contains

- **Qué es:** busca el tag que viene después del commit y por eso lo incluye.
- **Fuente:** https://git-scm.com/docs/git-describe (consultada el 2026-12-23)
- **Implica:** se calcula con el grafo cargado; si la historia está cortada, no se afirma nada.

### 2026-12-23 · Web Share

- **Qué es:** `navigator.share()` abre la hoja de compartir del sistema: pide HTTPS y un gesto de la persona, y si se cancela falla con `AbortError`. No está en todos los navegadores.
- **Fuente:** https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share (consultada el 2026-12-23)
- **Implica:** el botón sale solo donde existe.

### 2026-12-23 · Archivos CITATION

- **Qué es:** un `CITATION.cff` en la raíz; GitHub arma con él citas APA y BibTeX, y con `preferred-citation` se cita otra cosa, como un artículo.
- **Fuente:** https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-citation-files (consultada el 2026-12-23)
- **Implica:** una consulta al abrir la salud; el archivo lo escriben personas, así que puede venir incompleto.

### 2026-12-23 · github.dev

- **Qué es:** cambiar `github.com` por `github.dev` en la dirección de un repo o de un PR lo abre en el editor web; es gratis y pide sesión en GitHub. No documenta una dirección por rama.
- **Fuente:** https://docs.github.com/en/codespaces/the-githubdev-web-based-editor (consultada el 2026-12-23)
- **Implica:** el enlace se ofrece para el PR o el repo, no para una rama suelta.

### 2026-12-23 · Caché de Actions

- **Qué es:** `GET /repos/{owner}/{repo}/actions/cache/usage` da cuántas cachés activas hay y cuánto ocupan; sirve sin token en repos públicos.
- **Fuente:** https://docs.github.com/en/rest/actions/cache (consultada el 2026-12-23)
- **Implica:** una consulta al abrir la salud, solo de GitHub.

### 2026-12-23 · GitHub Pages

- **Qué es:** `GET /repos/{owner}/{repo}/pages/builds/latest` da el estado, el error, el commit y la fecha de la última publicación, y `/pages` la dirección del sitio; un token fino necesita leer «Pages».
- **Fuente:** https://docs.github.com/en/rest/pages/pages (consultada el 2026-12-23)
- **Implica:** dos consultas, y solo si el repo dice que tiene sitio.

### 2026-12-23 · SBOM de GitHub

- **Qué es:** la ruta directa `dependency-graph/sbom` dejó de estar disponible el 2026-11-13; la que queda genera un informe aparte y hay que volver a buscarlo.
- **Fuente:** https://docs.github.com/en/rest/dependency-graph/sboms (consultada el 2026-12-23)
- **Implica:** descartado como ítem: crear un informe desde una página que solo lee no corresponde.

### 2026-12-23 · Comandos de git listos para pegar

- **Qué es:** `git cherry-pick -x` copia un commit y anota de cuál salió, y uno de fusión pide además `-m`; `git worktree add <carpeta> <rama>` abre una rama en otra carpeta y, si solo está en un remoto, crea la local.
- **Fuente:** https://git-scm.com/docs/git-cherry-pick y https://git-scm.com/docs/git-worktree (consultada el 2026-12-23)
- **Implica:** la página arma el comando y no lo corre: sigue sin escribir en el repo. El nombre de la rama pasa por la misma regla que `git switch`.

### 2026-12-23 · PR de una rama con un enlace

- **Qué es:** GitHub abre la página de crear un PR con las dos ramas ya elegidas en `/compare/<base>...<rama>?quick_pull=1`. GitLab no documenta una dirección así.
- **Fuente:** https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/proposing-changes-to-your-work-with-pull-requests/using-query-parameters-to-create-a-pull-request (consultada el 2026-12-23)
- **Implica:** es solo un enlace: el PR lo crea la persona en GitHub. Por ahora, solo en repos de GitHub.

### 2026-12-23 · Releases inmutables

- **Qué es:** después de publicado, no se cambian sus archivos ni su tag; la lista de releases de la API trae `immutable` y sirve sin token en repos públicos.
- **Fuente:** https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases y https://docs.github.com/en/rest/releases/releases (consultada el 2026-12-23)
- **Implica:** sin otra consulta: la de las descargas ya trae esa lista.

### 2026-12-23 · Clon parcial de git

- **Qué es:** `git clone --filter=blob:none` trae todos los commits y carpetas, y el contenido de cada archivo solo cuando git lo necesita.
- **Fuente:** https://git-scm.com/docs/git-clone (consultada el 2026-12-23)
- **Implica:** es un comando más para copiar, con la misma regla de direcciones que los otros. Conserva la historia entera, a diferencia de un clon con `--depth`.

### 2026-12-23 · SBOM de GitHub

- **Qué es:** GitHub arma la lista de dependencias de un repo en SPDX. La consulta directa (`/dependency-graph/sbom`) se retiraba el 2026-11-13; quedan pedir el informe (`/dependency-graph/sbom/generate-report`) y bajarlo cuando está listo (`/fetch-report/{id}`).
- **Fuente:** https://docs.github.com/en/rest/dependency-graph/sboms (consultada el 2026-12-23)
- **Implica:** son dos pasos y una espera, así que va con un botón y no al abrir la salud. Falta comprobar que la descarga, que redirige a otro servidor, se deje leer desde el navegador.

### 2026-12-23 · Anotaciones de un check

- **Qué es:** cada anotación dice el archivo, la línea, el nivel (`notice`, `warning` o `failure`) y el mensaje; se leen con una consulta por check.
- **Fuente:** https://docs.github.com/en/rest/checks/runs (consultada el 2026-12-23)
- **Implica:** la causa de un CI en rojo cabe en la ficha de la rama. Solo los checks que anotan: los demás siguen con su enlace.

### 2026-12-23 · Diferencia de dependencias entre dos commits

- **Qué es:** una ruta de la API da qué dependencias se agregan, se quitan o cambian de versión entre dos commits, con las vulnerabilidades conocidas de cada una. En repos públicos no pide permiso especial.
- **Fuente:** https://docs.github.com/en/rest/dependency-graph/dependency-review (consultada el 2026-12-23)
- **Implica:** una consulta por rama, solo al pedirla.

### 2026-12-23 · Revisores sugeridos

- **Qué es:** GitHub sugiere revisores según el `git blame` de lo que toca el PR.
- **Fuente:** https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/proposing-changes-to-your-work-with-pull-requests/requesting-a-pull-request-review (consultada el 2026-12-23)
- **Implica:** la app ya sabe quién tocó un archivo; falta juntarlo por PR. Pedir la revisión sigue siendo de la persona.

### 2026-12-23 · Artefactos de Actions

- **Qué es:** la lista de artefactos trae nombre, peso, cuándo vencen y de qué rama y commit salieron.
- **Fuente:** https://docs.github.com/en/rest/actions/artifacts (consultada el 2026-12-23)
- **Implica:** una consulta; la descarga se abre en la página de la corrida, sin bajar nada desde la app.

### 2026-12-23 · git range-diff

- **Qué es:** compara dos versiones de una misma serie de commits, por ejemplo una rama antes y después de reescribirla.
- **Fuente:** https://git-scm.com/docs/git-range-diff (consultada el 2026-12-23)
- **Implica:** la app ya conoce la punta anterior y la nueva de un push forzado: puede armar el comando.

### 2026-12-23 · Temas de un repo

- **Qué es:** los temas agrupan repos de un mismo asunto, y cada uno lleva a la lista de los demás que lo usan.
- **Fuente:** https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/classifying-your-repository-with-topics (consultada el 2026-12-23)
- **Implica:** los datos del repo ya traen sus temas: no hace falta otra consulta.

### 2026-12-23 · Botón de patrocinio (FUNDING.yml)

- **Qué es:** un archivo en `.github` dice cómo apoyar un proyecto: GitHub Sponsors, otras plataformas o una dirección propia.
- **Fuente:** https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/displaying-a-sponsor-button-in-your-repository (consultada el 2026-12-23)
- **Implica:** una consulta al abrir la salud; las direcciones vienen de afuera y solo se abren si son `https`.

### 2026-12-23 · Issues fijados

- **Qué es:** un repo puede fijar hasta tres issues arriba de su lista.
- **Fuente:** https://docs.github.com/en/issues/tracking-your-work-with-issues/administering-issues/pinning-an-issue-to-your-repository (consultada el 2026-12-23)
- **Implica:** es lo que el equipo quiere que se lea primero; se comprueba antes qué consulta lo da.

### 2026-12-23 · Hitos de GitLab

- **Qué es:** la API lista los hitos de un proyecto y los filtra por estado.
- **Fuente:** https://docs.gitlab.com/api/milestones/ (consultada el 2026-12-23)
- **Implica:** la misma sección de la salud que ya usan GitHub y Codeberg.

### 2026-12-29 · Bot API de Telegram

- **Qué es:** cada método se llama en `https://api.telegram.org/bot<token>/METHOD_NAME`, por GET o POST; `sendMessage` pide `text` (de 1 a 4096 caracteres) y `chat_id`, y `parse_mode` es opcional.
- **Fuente:** https://core.telegram.org/bots/api y https://core.telegram.org/bots/api/methods/sendmessage.md (consultadas el 2026-12-29)
- **Implica:** un aviso es una sola llamada con el token del bot. La página no dice nada de CORS: no consta si la web puede llamarla.

### 2026-12-29 · API de endoflife.date

- **Qué es:** `https://endoflife.date/api/v1/products/{product}` da todo lo que sabe de un producto, con sus ciclos; cada ciclo trae `name`, `isEol`, `eolFrom`, `isMaintained`, `isLts` y `latest`.
- **Fuente:** https://endoflife.date/docs/api/v1/openapi.yml (consultada el 2026-12-29)
- **Implica:** con la versión que declara un repo, una consulta dice si su ciclo terminó y desde cuándo. La especificación no dice nada de autenticación ni de CORS.

### 2026-12-29 · Software Heritage: última visita de un origen

- **Qué es:** `https://archive.softwareheritage.org/api/1/origin/{origin_url}/visit/latest/` da la fecha, el estado (`full`, `partial` u `ongoing`) y la instantánea de la última visita; 404 si el origen no está.
- **Fuente:** https://archive.softwareheritage.org/api/1/origin/visit/latest/doc/ (consultada el 2026-12-29)
- **Implica:** una consulta dice si el código de un repo está archivado y desde cuándo. La página no dice si pide cuenta ni su cuota: no consta.

### 2026-12-29 · git sparse-checkout

- **Qué es:** `git sparse-checkout set <carpetas>` deja en la carpeta de trabajo solo esas carpetas (modo cono, el de omisión) y los archivos de arriba; el comando está marcado como experimental.
- **Fuente:** https://git-scm.com/docs/git-sparse-checkout (consultada el 2026-12-29)
- **Implica:** junto al clon parcial, quien trabaja en una carpeta de un repo enorme baja solo esa. La página no trata `git clone --sparse`: se comprueba en `git-clone` antes de construir.

### 2026-12-29 · Despliegues en espera de una corrida de GitHub

- **Qué es:** `GET /repos/{owner}/{repo}/actions/runs/{run_id}/pending_deployments` lista los entornos que esperan sus reglas de protección, con `wait_timer`, `wait_timer_started_at`, `current_user_can_approve` y los revisores; basta acceso de lectura (en un privado, el token con `repo`).
- **Fuente:** https://docs.github.com/en/rest/actions/workflow-runs (consultada el 2026-12-29)
- **Implica:** la ficha de una rama puede decir quién tiene que aprobar para que siga su corrida.

### 2026-12-29 · Paquetes de GitHub (API REST)

- **Qué es:** `GET /orgs/{org}/packages` y `GET /users/{username}/packages` listan los paquetes de un dueño; cada uno trae `repository` (o `null`), el repo al que está ligado. Pide un token clásico con `read:packages`.
- **Fuente:** https://docs.github.com/en/rest/packages/packages (consultada el 2026-12-29)
- **Implica:** filtrando por `repository`, la salud puede decir qué publica un repo, pero solo con un token clásico.

## Ideas puntuadas

Las de la hoja de ruta (su puntaje está también en `IMPROVEMENTS.md`) y las candidatas que salen de esta
investigación, para la próxima reposición. Ordenadas por puntaje.

| Idea | Eje | a×i/e | Puntaje | De dónde | Estado |
| --- | --- | --- | --- | --- | --- |
| Widget embebible y capa para streaming | Plataformas | 2×3/1 | 6,0 | Capas para OBS | ítem 11 |
| Tipos de commit (Conventional Commits) en la salud | Análisis | 3×2/1 | 6,0 | Conventional Commits | ítem 256 |
| Notas de la versión por secciones (Keep a Changelog) | Salidas | 2×2/1 | 4,0 | Keep a Changelog, Conventional Commits | ítem 257 |
| Mapa de día y hora de los commits | Análisis | 2×2/1 | 4,0 | Punch card de GitHub | ítem 258 |
| Adelante y atrás exactos en la ficha de una rama | Datos | 3×1/1 | 3,0 | Comparar dos commits | ítem 260 |
| Avisos a Telegram | Salidas | 2×2/2 | 2,0 | Bot API de Telegram | ítem 377 |
| Cuándo vence lo que usa el repo | Datos | 2×2/2 | 2,0 | endoflife.date | ítem 378 |
| El archivo del repo en Software Heritage | Público | 2×1/1 | 2,0 | Software Heritage | ítem 379 |
| Bajar solo una carpeta de un repo enorme | Salidas | 1×2/1 | 2,0 | git sparse-checkout | ítem 380 |
| Los despliegues que esperan aprobación | Datos | 2×2/2 | 2,0 | Despliegues en espera | ítem 381 |
| Cuánto tarda el CI de la rama por defecto | Análisis | 2×2/2 | 2,0 | Corridas de workflow | ítem 259 |
| Qué protege la rama por defecto (rulesets) | Datos | 2×2/2 | 2,0 | Reglas de una rama | ítem 261 |
| Salud del repo | Análisis | 3×2/1 | 6,0 | GitKraken (Launchpad), DORA | ítem 12 |
| Búsqueda y filtro por autor | Análisis | 3×2/1 | 6,0 | Sublime Merge, GitLens | ítem 19 |
| CI en el grafo | Datos | 3×3/2 | 4,5 | GitButler, DORA | ítem 9 |
| Resumen de la semana | Salidas | 2×2/1 | 4,0 | GitHub Pulse | ítem 23 |
| Replay por tramo de fechas y con rótulos propios | Salidas | 2×2/1 | 4,0 | Gource | ítem 27 |
| Ejercicios de Aprender git compartidos por URL | Público | 2×2/1 | 4,0 | Learn Git Branching | ítem 28 |
| Avisos a Mattermost | Salidas | 2×2/1 | 4,0 | Mattermost | ítem 250 |
| Avisos a Google Chat | Salidas | 2×2/1 | 4,0 | Google Chat | ítem 251 |
| Deshacer el último comando en la práctica de git | Público | 2×2/1 | 4,0 | Tower | ítem 255 |
| Repos locales en la app de escritorio | Fuentes | 3×3/3 | 3,0 | GitUp | ítem 10 |
| Choques entre ramas | Análisis | 2×3/2 | 3,0 | GitKraken (Pro), gitk | ítem 14 |
| Aprender git | Público | 3×3/3 | 3,0 | Learn Git Branching, git-sim | ítem 16 |
| Tamaño de los PRs abiertos | Análisis | 3×2/2 | 3,0 | API de GitHub | ítem 254 |
| Avisos a Slack y Discord | Salidas | 2×2/2 | 2,0 | Fork | ítem 15 |
| Tags y despliegues | Datos | 2×2/2 | 2,0 | DORA | hecho en #68 |
| Comparar dos ramas | Análisis | 2×2/2 | 2,0 | gitk | ítem 20 |
| Bitbucket Cloud | Fuentes | 2×2/2 | 2,0 | Sourcetree | ítem 22 |
| Extensión de VS Code | Plataformas | 3×2/3 | 2,0 | GitLens | ítem 24 |
| Filtrar el grafo por ruta de archivo | Análisis | 2×2/2 | 2,0 | gitk | hecho en #86 |
| Los forks en el grafo | Datos | 2×2/2 | 2,0 | Red de ramas de GitHub | ítem 30 |
| Ensayar un comando sobre el repo real | Público | 2×3/3 | 2,0 | git-sim | ítem 31 |
| Los archivos que más cambian (puntos calientes) | Análisis | 2×2/2 | 2,0 | CodeScene | ítem 253 |
| Avisos a una sala de Matrix | Salidas | 1×2/1 | 2,0 | matrix-hookshot | ítem 252 |
| GitHub Enterprise Server | Fuentes | 1×3/2 | 1,5 | GitKraken (plan Advanced) | ítem 13 |
| Vista de texto accesible | Público | 1×3/2 | 1,5 | (accesibilidad) | hecho en #69 |
| Los paquetes que publica un repo | Datos | 1×2/2 | 1,0 | Paquetes de GitHub | ítem 382 |
| Vista de texto, segunda entrega | Público | 1×2/2 | 1,0 | (accesibilidad) | ítem 33 |
| Una organización entera, tercera entrega | Escala | 2×2/3 | 1,3 | Red de ramas de GitHub | ítem 26 |
| Gitea, Forgejo y Codeberg | Fuentes | 1×2/2 | 1,0 | GitLens (autolinks) | ítem 21 |
| GitLab propio | Fuentes | 1×2/2 | 1,0 | GitKraken (plan Advanced) | hecho en #80 |
| Ramas apiladas (un PR sobre otro) | Datos | 1×2/2 | 1,0 | GitButler | ítem 32 |
| Tokens para Codeberg y Bitbucket | Fuentes | 2×2/2 | 2,0 | Sourcetree, GitLens (autolinks) | ítem 37 |
| Vocabulario DORA en la salud | Análisis | 2×2/2 | 2,0 | DORA | ítem 38 |
| PRs por estado | Análisis | 2×2/2 | 2,0 | GitKraken (Launchpad) | ítem 39 |
| Gitea y Forgejo propios | Fuentes | 1×2/2 | 1,0 | GitLens (autolinks) | ítem 36 |
| GitLab propio, segunda entrega | Fuentes | 1×2/1 | 2,0 | (ítem 25) | hecho en #94 |
| Resaltar el tramo de cada rama comparada | Análisis | 1×2/2 | 1,0 | gitk | ítem 40 |
| Replay por tramo, segunda entrega | Salidas | 1×2/1 | 2,0 | (ítem 27) | ítem 42 |
| Ejercicios compartidos, segunda entrega | Público | 1×2/1 | 2,0 | (ítem 28) | hecho en #105 |
| Filtrar por ruta, segunda entrega | Análisis | 1×2/1 | 2,0 | (ítem 29) | ítem 44 |
| Filtro por autor en la URL | Análisis | 1×2/1 | 2,0 | (ítem 34) | ítem 45 |
| Capa para streaming, segunda entrega | Plataformas | 2×2/1 | 4,0 | Capas para OBS | ítem 46 |
| Resumen de la semana de una organización | Salidas | 2×2/2 | 2,0 | GitHub Pulse | ítem 47 |
| Tasa de fallos de CI en la salud | Análisis | 2×2/2 | 2,0 | DORA | ítem 48 |
| Extensión de VS Code, segunda entrega | Plataformas | 2×2/2 | 2,0 | GitLens | hecho en #113 |
| Bitbucket propio | Fuentes | 1×2/3 | 0,7 | Sourcetree | ítem 50 |
| Tiempo de entrega desde el primer commit | Análisis | 1×2/2 | 1,0 | (ítem 38) | ítem 51 |
| Frecuencia de despliegue en la salud | Análisis | 2×2/2 | 2,0 | DORA | ítem 53 |
| Resumen de la semana como imagen | Salidas | 2×2/2 | 2,0 | GitHub Pulse | ítem 54 |
| Práctica: cherry-pick y tag | Público | 2×2/2 | 2,0 | git-sim | ítem 55 |
| Búsqueda en la URL | Análisis | 1×2/1 | 2,0 | (ítem 19) | ítem 56 |
| Avisos a Microsoft Teams | Salidas | 2×2/2 | 2,0 | Fork | ítem 57 |
| Ejercicios compartidos, tercera entrega | Público | 1×2/1 | 2,0 | (ítem 28) | ítem 58 |
| Extensión de VS Code: recordar repos | Plataformas | 1×2/2 | 1,0 | GitLens | ítem 59 |
| Práctica: rebase y revert | Público | 2×2/2 | 2,0 | git-sim | ítem 60 |
| Capa para streaming, tercera entrega | Plataformas | 2×2/2 | 2,0 | Capas para OBS | ítem 61 |
| Lanzamientos en el resumen de la semana | Salidas | 1×2/1 | 2,0 | GitHub Pulse | hecho en #132 |
| Vista de texto: filtro por autor | Público | 1×2/2 | 1,0 | (ítem 33) | ítem 63 |
| Choques entre ramas en la URL | Análisis | 1×2/1 | 2,0 | (ítem 14) | ítem 64 |
| Salud del repo en la URL | Análisis | 1×2/1 | 2,0 | (ítem 12) | ítem 66 |
| Búsqueda por fecha | Análisis | 1×2/2 | 1,0 | (ítem 19) | ítem 67 |
| Práctica: stash y reset | Público | 2×2/2 | 2,0 | git-sim | ítem 68 |
| Resumen de la organización como imagen | Salidas | 1×2/2 | 1,0 | GitHub Pulse | hecho en #144 |
| Los forks en el grafo, segunda entrega | Datos | 1×2/2 | 1,0 | Red de ramas de GitHub | ítem 70 |
| Vista de texto: filtro por ruta en la URL | Público | 1×2/1 | 2,0 | (ítem 33) | ítem 71 |
| Resumen de la semana: pull requests abiertos | Salidas | 1×2/2 | 1,0 | GitHub Pulse | ítem 72 |
| Vista de texto: tags | Público | 1×2/2 | 1,0 | (accesibilidad) | ítem 73 |
| Capa para streaming, cuarta entrega | Plataformas | 1×2/1 | 2,0 | Capas para OBS | ítem 74 |
| Los forks en el grafo, tercera entrega | Datos | 1×2/2 | 1,0 | Red de ramas de GitHub | ítem 75 |
| Constelación ordenada por actividad | Escala | 1×2/1 | 2,0 | Red de ramas de GitHub | ítem 76 |
| Práctica: branch -d y merge --abort | Público | 2×2/2 | 2,0 | git-sim | ítem 77 |
| Vista de texto: abrirla desde la URL | Público | 1×2/1 | 2,0 | (ítem 33) | ítem 78 |
| Resumen de la semana: issues cerrados | Salidas | 1×2/2 | 1,0 | GitHub Pulse | ítem 79 |
| Vista de texto: releases | Público | 1×2/2 | 1,0 | (accesibilidad) | hecho en #162 |
| Práctica: switch y restore | Público | 2×2/2 | 2,0 | git-sim | ítem 81 |
| Capa para streaming, quinta entrega | Plataformas | 1×2/1 | 2,0 | Capas para OBS | ítem 82 |
| Salud del repo: tendencia de merges | Análisis | 1×2/2 | 1,0 | DORA | ítem 83 |
| Constelación ordenada, en la URL | Escala | 1×2/1 | 2,0 | Red de ramas de GitHub | ítem 84 |
| Práctica: tag -d y cherry-pick --abort | Público | 2×2/2 | 2,0 | git-sim | ítem 85 |
| Vista de texto: forks activos | Público | 1×2/2 | 1,0 | (accesibilidad) | hecho en #169 |
| Salud del repo: tendencia de PRs abiertos | Análisis | 1×2/2 | 1,0 | DORA | ítem 87 |
| Capa para streaming, sexta entrega | Plataformas | 1×2/1 | 2,0 | Capas para OBS | ítem 88 |
| Los forks en el grafo, cuarta entrega | Datos | 1×2/2 | 1,0 | Red de ramas de GitHub | ítem 89 |
| Práctica: revert --abort y rebase --abort | Público | 2×2/2 | 2,0 | git-sim | ítem 90 |
| Resumen de la semana: autores nuevos | Salidas | 1×2/2 | 1,0 | GitHub Pulse | ítem 91 |
| Capa para streaming, séptima entrega | Plataformas | 1×2/1 | 2,0 | Capas para OBS | ítem 92 |
| Constelación ordenada por nombre, en la URL | Escala | 1×2/1 | 2,0 | Red de ramas de GitHub | ítem 93 |
| Vista de texto: PRs abiertos por rama | Público | 1×2/2 | 1,0 | (accesibilidad) | ítem 94 |
| Salud del repo: tendencia de releases | Análisis | 1×2/2 | 1,0 | DORA | ítem 95 |
| Salud del repo: tendencia de issues cerrados | Análisis | 1×2/2 | 1,0 | DORA | ítem 96 |
| Resumen de la semana: commits por día | Salidas | 1×2/2 | 1,0 | GitHub Pulse | ítem 97 |
| Vista de texto: ramas quietas | Público | 1×2/2 | 1,0 | (accesibilidad) | hecho en #195 |
| Capa para streaming, octava entrega | Plataformas | 1×2/1 | 2,0 | Capas para OBS | ítem 99 |
| Salud del repo: tendencia de ramas nuevas | Análisis | 1×2/2 | 1,0 | DORA | hecho en #223 |
| Práctica: reset --mixed y reflog | Público | 2×2/2 | 2,0 | git-sim | ítem 101 |
| Constelación: filtrar por nombre en la URL | Escala | 1×2/1 | 2,0 | Red de ramas de GitHub | ítem 102 |
| Resumen de la semana: ramas nuevas | Salidas | 1×2/2 | 1,0 | GitHub Pulse | ítem 103 |
| Vista de texto: ramas fusionadas | Público | 1×2/2 | 1,0 | (accesibilidad) | ítem 104 |
| Salud del repo: tendencia de commits | Análisis | 1×2/2 | 1,0 | DORA | ítem 105 |
| Capa para streaming, novena entrega | Plataformas | 1×2/1 | 2,0 | Capas para OBS | ítem 106 |
| Práctica: commit --amend | Público | 2×2/2 | 2,0 | git-sim | ítem 107 |
| Fuente Azure DevOps | Fuentes | 2×3/3 | 2,0 | Replica (GitKraken, must) | ítem 107 |
| Launchpad: los PRs de todos los repos seguidos, por estado | Escala | 2×3/2 | 3,0 | Replica (GitKraken, must) | ítem 108 |
| Historial de un archivo | Análisis | 2×2/1 | 4,0 | Replica (GitKraken) | ítem 109 |
| Ocultar una rama o dejarla sola | Análisis | 2×2/2 | 2,0 | Replica (GitKraken) | ítem 110 |
| Primer padre en el grafo | Análisis | 2×2/2 | 2,0 | Replica (reseñas) | ítem 111 |
| Vista de un PR: descripción y comentarios | Datos | 2×2/2 | 2,0 | Replica (GitKraken) | ítem 112 |
| Resaltar una rama al pasar el puntero | Análisis | 2×1/1 | 2,0 | Replica (GitKraken) | ítem 127 |
| Paleta de comandos | Público | 2×2/2 | 2,0 | Replica (GitKraken) | ítem 128 |
| Blame de un archivo | Datos | 2×2/3 | 1,3 | Replica (GitKraken) | ítem 130 |
| Varias cuentas del mismo servicio | Fuentes | 1×2/2 | 1,0 | Replica (reseñas) | ítem 126 |
| Columnas de autor y fecha en el grafo 2D | Análisis | 1×2/2 | 1,0 | Replica (GitKraken) | ítem 129 |
| Alias de las pestañas | Escala | 1×1/1 | 1,0 | Replica (GitKraken) | ítem 125 |
| Issues de Jira y Trello | Fuentes | 1×2/3 | 0,7 | Replica (GitKraken) | ítem 131 |
| Resumen de la semana de la organización: ramas nuevas | Salidas | 1×2/2 | 1,0 | GitHub Pulse | ítem 133 |
| Resumen de la semana de la organización: PRs abiertos | Salidas | 1×2/2 | 1,0 | GitHub Pulse | ítem 143 |
| Resumen de la semana de la organización: autores nuevos | Salidas | 1×2/2 | 1,0 | GitHub Pulse | ítem 144 |
| Salud del repo: tendencia de tags | Análisis | 1×2/2 | 1,0 | DORA | ítem 145 |
| Vista de texto: ramas sin PR | Público | 1×2/2 | 1,0 | (accesibilidad) | ítem 146 |
| Constelación: ordenar por ramas nuevas | Escala | 1×2/2 | 1,0 | Red de ramas de GitHub | ítem 147 |
| Práctica: restore --staged y clean | Público | 1×2/2 | 1,0 | git-sim | ítem 148 |
| Salud del repo: tendencia de releases | Análisis | 1×2/2 | 1,0 | DORA | ítem 134 |
| Vista de texto: ramas nuevas | Público | 1×2/2 | 1,0 | (accesibilidad) | ítem 135 |
| Resumen de la semana de la organización: rama más activa | Salidas | 1×2/2 | 1,0 | GitHub Pulse | ítem 136 |
| Salud del repo: tendencia de issues abiertos | Análisis | 1×2/2 | 1,0 | DORA | ítem 137 |
| Constelación: solo los repos con actividad reciente, en la URL | Escala | 1×2/1 | 2,0 | Red de ramas de GitHub | ítem 138 |
| Vista de texto: ver todas las ramas desde la vista | Público | 1×2/1 | 2,0 | (ítem 110) | ítem 138 |
| Vista de texto: CI de cada rama | Público | 1×2/2 | 1,0 | (accesibilidad) | ítem 139 |
| Vista de texto: autor de la punta de cada rama | Público | 1×2/2 | 1,0 | (accesibilidad) | ítem 140 |
| Salud del repo: tendencia de PRs fusionados | Análisis | 1×2/2 | 1,0 | DORA | ítem 141 |
| Resumen de la semana: PRs fusionados por autor | Salidas | 1×2/2 | 1,0 | GitHub Pulse | hecho en #273 |
| Constelación: ordenar por PRs abiertos | Escala | 1×2/1 | 2,0 | Red de ramas de GitHub | ítem 143 |
| Extensión de Chrome y Firefox, primera entrega | Plataformas | 2×2/3 | 1,3 | GitLens (llevar el grafo donde se lee el repo) | ítem 149 |
| Extensión de Chrome y Firefox: GitLab, Codeberg y Bitbucket | Plataformas | 1×2/2 | 1,0 | GitLens (llevar el grafo donde se lee el repo) | ítem 155 |
| App móvil, primera entrega: compartir hacia la PWA | Plataformas | 2×2/2 | 2,0 | (mapa de alcance) | ítem 150 |
| Más de 10 repos: subir el tope a 20 | Escala | 2×2/2 | 2,0 | Red de ramas de GitHub | ítem 151 |
| CI de GitLab, primera entrega | Datos | 2×2/2 | 2,0 | GitButler, DORA | ítem 152 |
| Estado de los despliegues, primera entrega | Datos | 1×2/2 | 1,0 | DORA | ítem 153 |
| Resumen de la semana de la organización: issues cerrados | Salidas | 1×2/2 | 1,0 | GitHub Pulse | ítem 154 |
| Grafo 2D: el SHA junto a cada commit | Análisis | 1×2/1 | 2,0 | Replica (GitKraken) | ítem 156 |
| Launchpad: fijar un PR arriba | Escala | 1×2/2 | 1,0 | Replica (GitKraken) | ítem 157 |
| Launchpad: filtrar por persona | Escala | 1×2/2 | 1,0 | Replica (GitKraken) | ítem 158 |
| CI de GitLab en el resto de las ramas | Datos | 1×2/2 | 1,0 | GitButler, DORA | ítem 159 |
| Token para un Forgejo o Gitea propio | Fuentes | 1×2/2 | 1,0 | GitLens (autolinks) | ítem 160 |
| Resumen de la semana de la organización: quién fusionó | Salidas | 1×2/2 | 1,0 | GitHub Pulse | ítem 161 |
| Práctica: commit de solo lo preparado | Público | 2×2/2 | 2,0 | git-sim | ítem 162 |
| Práctica: stash -u | Público | 1×2/2 | 1,0 | git-sim | ítem 163 |
| Resumen de la semana de la organización: PRs cerrados sin fusionar | Salidas | 1×2/2 | 1,0 | GitHub Pulse | ítem 164 |
| Constelación: ordenar por issues abiertos | Escala | 1×2/1 | 2,0 | Red de ramas de GitHub | ítem 165 |
| Launchpad: posponer un PR | Escala | 1×2/2 | 1,0 | Replica (GitKraken) | ítem 166 |
| Salud del repo: tendencia de estrellas | Análisis | 1×2/2 | 1,0 | DORA | ítem 167 |
| Constelación: ordenar por último commit | Escala | 1×2/1 | 2,0 | Red de ramas de GitHub | ítem 172 |
| Práctica: stash show | Público | 1×2/2 | 1,0 | (accesibilidad) | ítem 183 |
| Práctica: tag anotado | Público | 1×2/2 | 1,0 | git-sim | ítem 184 |
| Práctica: branch -c | Público | 1×2/2 | 1,0 | git-sim | ítem 185 |
| Resumen de la semana de la organización: quién abrió más PRs | Salidas | 1×2/2 | 1,0 | GitHub Pulse | ítem 186 |
| Salud del repo: tendencia de forks | Análisis | 1×2/2 | 1,0 | DORA | ítem 187 |
| Vista de texto: PRs con CI fallido | Público | 1×2/2 | 1,0 | (accesibilidad) | ítem 188 |
| Resumen de la semana: quién cerró más issues | Salidas | 1×2/2 | 1,0 | GitHub Pulse | ítem 189 |
| Práctica: git show | Público | 1×2/2 | 1,0 | git-sim | ítem 190 |
| Práctica: git diff | Público | 1×2/2 | 1,0 | git-sim | ítem 191 |
| Vista de texto: PRs en borrador | Público | 1×2/2 | 1,0 | (accesibilidad) | ítem 192 |
| Columnas de SHA, autor y fecha en el grafo 3D | Análisis | 1×2/2 | 1,0 | Replica (GitKraken) | ítem 193 |
| Salud del repo: autores nuevos por semana | Análisis | 1×2/2 | 1,0 | DORA | hecho en #342 |
| Salud del repo: forks nuevos por semana | Análisis | 1×2/2 | 1,0 | DORA | ítem 195 |
| Práctica: branch --merged y --no-merged | Público | 1×2/2 | 1,0 | git-sim | ítem 196 |
| Vista de texto: PRs aprobados | Público | 1×2/2 | 1,0 | (accesibilidad) | ítem 197 |
| Resumen de la semana: estrellas nuevas | Salidas | 1×2/2 | 1,0 | GitHub Pulse | ítem 198 |
| Resumen de la semana: forks nuevos | Salidas | 1×2/2 | 1,0 | GitHub Pulse | ítem 199 |
| Salud del repo: estrellas nuevas por semana | Análisis | 1×2/2 | 1,0 | DORA | ítem 200 |
| Salud del repo: factor de ausencia (CHAOSS) | Análisis | 2×2/1 | 4,0 | Contributor Absence Factor (CHAOSS) | ítem 202 |
| Exportar el grafo como diagrama Mermaid | Salidas | 2×2/1 | 4,0 | Mermaid (gitGraph) | ítem 228 |
| Práctica: un remoto con push y fetch | Público | 2×3/2 | 3,0 | Oh My Git! | ítem 203 |
| Práctica: cartas de comandos | Público | 2×2/2 | 2,0 | Oh My Git! | ítem 204 |
| Práctica: el índice y el árbol de trabajo a la vista | Público | 2×2/2 | 2,0 | Oh My Git! | ítem 205 |
| Salud del repo: líneas añadidas y borradas por semana | Análisis | 2×2/2 | 2,0 | Información del repositorio en GitHub | ítem 206 |
| Salud del repo: commits por día de la semana | Análisis | 1×2/2 | 1,0 | Información del repositorio en GitHub | ítem 207 |
| Práctica: conflictos de merge | Público | 2×3/2 | 3,0 | Fork, Learn Git Branching | ítem 209 |
| Launchpad: filtrar por persona | Análisis | 2×2/2 | 2,0 | Replica (GitKraken) | ítem 210 |
| Launchpad: también los issues | Análisis | 2×2/2 | 2,0 | Replica (GitKraken) | ítem 211 |
| Más de dos cuentas de GitHub | Fuentes | 2×2/2 | 2,0 | Replica (GitKraken) | ítem 212 |
| Cargar más historia de una rama | Escala | 2×2/2 | 2,0 | Replica (GitKraken) | ítem 213 |
| Constelación de una organización entera | Escala | 2×2/3 | 1,3 | GitKraken, Mapa de alcance | ítem 214 |
| Galaxias por antigüedad del último cambio (carpetas locales) | Análisis | 1×2/2 | 1,0 | Git Truck | ítem 241 |
| Hitos de GitHub en la salud del repo | Análisis | 2×2/2 | 2,0 | API de hitos de GitHub | ítem 236 |
| Avisos de seguridad publicados en la salud del repo | Análisis | 2×2/2 | 2,0 | Avisos de seguridad de GitHub | ítem 237 |
| Discusiones de GitHub sin respuesta | Datos | 2×2/2 | 2,0 | Discusiones de GitHub | ítem 238 |
| Tablero de un GitHub Project | Datos | 2×2/3 | 1,3 | GitHub Projects | ítem 239 |
| Gerrit como fuente (escritorio) | Fuentes | 2×2/3 | 1,3 | Gerrit | ítem 240 |
| Una tarea de GitHub Classroom: los repos de un prefijo | Público | 2×3/2 | 3,0 | GitHub Classroom | ítem 216 |
| Salud del repo: el tiempo de ciclo de un PR por etapas | Análisis | 2×2/2 | 2,0 | Swarmia | ítem 217 |
| Puntaje de OpenSSF Scorecard en la salud | Datos | 2×2/2 | 2,0 | OpenSSF Scorecard | ítem 218 |
| Dueños del código en el diff | Datos | 2×2/2 | 2,0 | Dueños del código en GitHub (CODEOWNERS) | ítem 219 |
| Borrador de notas de la versión | Salidas | 2×2/2 | 2,0 | Notas de la versión generadas por GitHub | ítem 220 |
| Constelación: organizaciones de más de 100 repos | Escala | 1×2/2 | 1,0 | (ítem 214) | ítem 221 |
| Tiempo de ciclo por etapas: las revisiones que el feed no trajo | Análisis | 2×2/2 | 2,0 | (ítem 217) | ítem 223 |
| Reporte de errores opcional con Sentry | Salidas | 2×2/3 | 1,3 | Sentry (reporte de errores) | ítem 224 |
| CI de Codeberg y Forgejo en el grafo | Datos | 1×2/2 | 1,0 | API de Gitea | ítem 233 |
| Curva de estrellas en el tiempo | Análisis | 2×2/2 | 2,0 | Star History | descartada: la lista de stargazers con su fecha queda para administradores y colaboradores |
| Commits sin firma verificada | Datos | 2×2/2 | 2,0 | Firma de los commits en GitHub | ítem 230 |
| La cola de fusión de GitHub | Datos | 2×2/2 | 2,0 | Cola de fusión de GitHub | ítem 231 |
| Alertas de Dependabot en la salud | Análisis | 2×2/2 | 2,0 | Alertas de Dependabot | ítem 232 |
| Repos del Hub de Hugging Face | Fuentes | 2×2/3 | 1,3 | Hub de Hugging Face | ítem 229 |
| Perfil de comunidad del repo | Análisis | 2×2/1 | 4,0 | Perfil de comunidad de GitHub | ítem 262 |
| Práctica: bisect | Público | 2×2/2 | 2,0 | git bisect | ítem 263 |
| Práctica: status -s y log --graph | Público | 1×2/1 | 2,0 | git status y git log | ítem 264 |
| Tamaño de los PRs abiertos en la salud | Análisis | 2×2/1 | 4,0 | Swarmia | ítem 265 |
| Clonar o abrir el repo en otro programa | Salidas | 2×2/1 | 4,0 | GitLab | ítem 266 |
| Quién revisa los PRs | Análisis | 2×2/1 | 4,0 | Swarmia | ítem 267 |
| PRs abiertos con conflicto | Datos | 3×2/1 | 6,0 | API de pull requests de GitHub | ítem 268 |
| Enlace a un commit | Salidas | 2×2/1 | 4,0 | GitKraken (enlaces) | ítem 269 |
| Práctica: `merge --squash` | Público | 2×2/1 | 4,0 | git merge | ítem 270 |
| Lenguajes del repo | Datos | 2×2/1 | 4,0 | Lenguajes de un repo de GitHub | ítem 271 |
| Issues para empezar a contribuir | Público | 2×2/1 | 4,0 | Etiqueta good first issue | ítem 272 |
| Práctica: `log -n` y rangos `a..b` | Público | 2×2/1 | 4,0 | git log | ítem 273 |
| Los commits en CSV | Salidas | 2×1/1 | 2,0 | idea propia | ítem 274 |
| Imprimir la salud del repo | Salidas | 1×2/1 | 2,0 | @media print (MDN) | ítem 275 |
| Práctica: `rebase --onto` | Público | 1×2/1 | 2,0 | git rebase | ítem 276 |
| Cuánto falla el CI | Análisis | 2×2/2 | 2,0 | Swarmia (CI) | ítem 277 |
| Más contraste | Plataformas | 2×2/2 | 2,0 | prefers-contrast (MDN) | ítem 278 |
| El grafo 2D en SVG | Salidas | 2×2/2 | 2,0 | idea propia | ítem 279 |
| Práctica: `commit --fixup` y `rebase --autosquash` | Público | 1×2/2 | 1,0 | git commit | ítem 280 |
| Descargas de cada release | Análisis | 2×2/1 | 4,0 | Releases y descargas en GitHub | ítem 281 |
| El grafo en una ventana flotante | Plataformas | 2×3/2 | 3,0 | Ventana flotante (Document Picture-in-Picture) | ítem 282 |
| Qué issues cierra cada PR | Datos | 2×2/1 | 4,0 | Issues que cierra un PR | ítem 283 |
| Lo que falta publicar | Análisis | 2×2/1 | 4,0 | idea propia | ítem 284 |
| Avisos sin leer en el ícono de la app | Plataformas | 2×1/1 | 2,0 | Número en el ícono (Badging API) | ítem 285 |
| Avisos a ntfy | Salidas | 2×2/1 | 4,0 | ntfy | ítem 286 |
| Práctica: `worktree` | Público | 2×2/2 | 2,0 | git worktree | ítem 287 |
| Visitas y clones del repo | Análisis | 2×2/1 | 4,0 | Tráfico de un repo de GitHub | ítem 288 |
| Práctica: guardar solo unos archivos con `stash push` | Público | 1×2/1 | 2,0 | idea propia | ítem 289 |
| Plegar las ramas por su prefijo | Escala | 2×2/2 | 2,0 | idea propia | ítem 290 |
| Colores para daltonismo | Público | 2×2/2 | 2,0 | idea propia | ítem 291 |
| Práctica: un `rebase` con conflicto | Público | 2×2/2 | 2,0 | git rebase | ítem 292 |
| Los hitos en el calendario | Salidas | 1×2/1 | 2,0 | idea propia | ítem 293 |
| El resumen de más de una semana | Salidas | 2×2/1 | 4,0 | idea propia | ítem 294 |
| Los lenguajes del repo en GitLab | Datos | 1×2/1 | 2,0 | (ítem 271) | ítem 295 |
| Alertas de code scanning en la salud | Datos | 2×2/1 | 4,0 | Alertas de code scanning y de secretos en GitHub | ítem 296 |
| Secretos expuestos: cuántas alertas hay abiertas | Datos | 1×2/1 | 2,0 | Alertas de code scanning y de secretos en GitHub | ítem 297 |
| Accesos directos en el ícono de la app instalada | Plataformas | 1×2/1 | 2,0 | Accesos directos en el manifiesto | ítem 298 |
| Los PRs abiertos en CSV | Salidas | 1×2/1 | 2,0 | idea propia | ítem 299 |
| Leer los avisos en voz alta | Público | 2×2/1 | 4,0 | Voz del navegador (Web Speech API) | ítem 300 |
| Qué issues cierra una MR de GitLab | Datos | 1×2/1 | 2,0 | Issues que cierra una MR de GitLab | ítem 301 |
| Borrar las ramas ya fusionadas | Análisis | 2×2/1 | 4,0 | idea propia | ítem 302 |
| Constelación: ordenar por lo que falta publicar | Escala | 1×2/1 | 2,0 | idea propia | ítem 303 |
| Práctica: `describe` | Público | 1×2/1 | 2,0 | git describe | ítem 304 |
| Horas sin avisos | Plataformas | 2×2/1 | 4,0 | idea propia | ítem 305 |
| Los repos de la constelación en CSV | Escala | 1×2/1 | 2,0 | idea propia | ítem 306 |
| Coautores de un commit | Datos | 2×2/1 | 4,0 | Coautores de un commit en GitHub | ítem 307 |
| Práctica: `.gitignore` | Público | 2×2/1 | 4,0 | Reglas de .gitignore | ítem 308 |
| Qué hizo cada quien desde el último día hábil | Salidas | 3×2/2 | 3,0 | git-standup | ítem 309 |
| Calendario de commits del último año | Análisis | 3×2/2 | 3,0 | Estadísticas de commits por semana | ítem 310 |
| Código QR del enlace | Público | 2×2/2 | 2,0 | Generador de códigos QR | ítem 311 |
| Traer el PR de un fork a tu equipo | Público | 1×2/1 | 2,0 | Traer un PR a tu equipo | ítem 312 |
| Quién sostuvo el proyecto en toda su historia | Análisis | 3×2/2 | 3,0 | Actividad de cada contribuidor | ítem 313 |
| Avance de un issue con sub-issues | Datos | 3×2/2 | 3,0 | Sub-issues de GitHub | ítem 314 |
| Lo que más pide la gente | Análisis | 3×1/1 | 3,0 | Ordenar por reacciones | ítem 315 |
| Los releases de los repos seguidos en un lector de noticias | Salidas | 2×1/1 | 2,0 | OPML 2.0 | ítem 316 |
| Abrir una rama en un Codespace | Público | 3×1/1 | 3,0 | Enlaces directos a Codespaces | ítem 317 |
| Un fork frente a su origen | Datos | 3×1/1 | 3,0 | Comparar entre forks | ítem 318 |
| Qué versión sigue | Análisis | 3×1/1 | 3,0 | Versión siguiente según los commits | ítem 319 |
| Los mensajes de los commits en tu idioma | Público | 3×2/2 | 3,0 | Traductor del navegador | ítem 320 |
| Despliegues que esperan aprobación | Datos | 3×1/1 | 3,0 | Corridas en espera | ítem 321 |
| Cuánto tarda la primera respuesta a un issue | Análisis | 2×2/2 | 2,0 | Primera respuesta (CHAOSS) | ítem 322 |
| Los cambios de un commit como parche | Salidas | 2×1/1 | 2,0 | Parche de un commit | ítem 323 |
| En qué versión salió un commit | Datos | 3×1/1 | 3,0 | git describe --contains | ítem 324 |
| Compartir el repo con otra app | Público | 2×1/1 | 2,0 | Web Share | ítem 325 |
| Cómo citar un repo | Público | 2×2/2 | 2,0 | Archivos CITATION | ítem 326 |
| Editar o revisar en github.dev | Público | 3×1/1 | 3,0 | github.dev | ítem 327 |
| Cuánto ocupa la caché de Actions | Datos | 2×1/1 | 2,0 | Caché de Actions | ítem 328 |
| El sitio de GitHub Pages: si su última publicación falló | Datos | 2×1/1 | 2,0 | GitHub Pages | ítem 329 |
| Los issues abiertos en una hoja de cálculo | Salidas | 3×1/1 | 3,0 | CSV (RFC 4180) | ítem 330 |
| Abrir el pull request de una rama | Salidas | 3×1/1 | 3,0 | PR de una rama con un enlace | ítem 331 |
| De qué hablan los issues abiertos | Análisis | 2×1/1 | 2,0 | Issues de GitHub | ítem 332 |
| Llevar un commit a otra rama | Salidas | 2×1/1 | 2,0 | Comandos de git listos para pegar | ítem 333 |
| Abrir una rama en otra carpeta | Público | 2×1/1 | 2,0 | Comandos de git listos para pegar | ítem 334 |
| Si los releases se pueden cambiar después de publicados | Datos | 2×1/1 | 2,0 | Releases inmutables | ítem 335 |
| Los PR abiertos como lista para una reunión | Salidas | 2×1/1 | 2,0 | CSV (RFC 4180) | ítem 336 |
| Clonar un repo enorme sin esperar | Salidas | 2×1/1 | 2,0 | Clon parcial de git | ítem 337 |
| De qué depende el proyecto | Datos | 2×2/2 | 2,0 | SBOM de GitHub | ítem 338 |
| Quién tocó un archivo, en una carpeta local | Datos | 1×2/1 | 2,0 | (ítem 130) | ítem 339 |
| Quién tocó un archivo, en GitLab | Datos | 1×2/1 | 2,0 | (ítem 130) | ítem 340 |
| Quién tocó un archivo, en Bitbucket | Datos | 1×2/1 | 2,0 | (ítem 130) | ítem 341 |
| Quién tocó un archivo, en Azure DevOps | Datos | 1×1/1 | 1,0 | (ítem 130) | ítem 342 |
| Por delante y por detrás, en GitLab | Datos | 1×2/1 | 2,0 | (ítem 260) | ítem 343 |
| Por delante y por detrás, en Codeberg, Bitbucket y Azure DevOps | Datos | 1×2/1 | 2,0 | (ítem 260) | ítem 344 |
| Los lenguajes y las descargas, en Codeberg | Análisis | 1×2/1 | 2,0 | (ítem 271) | ítem 345 |
| Los hitos abiertos, en Codeberg | Análisis | 1×2/1 | 2,0 | (ítem 236) | ítem 346 |
| Los issues para empezar, en Codeberg | Público | 1×2/1 | 2,0 | (ítem 272) | ítem 347 |
| Los tags de un proyecto de GitLab | Datos | 1×2/1 | 2,0 | (ítem 17) | ítem 348 |
| Los tags de un repo de Codeberg | Datos | 1×2/1 | 2,0 | (ítem 17) | ítem 349 |
| Los tags de un repo de Bitbucket | Datos | 1×2/1 | 2,0 | (ítem 17) | ítem 350 |
| Los tags de una carpeta local | Datos | 1×2/1 | 2,0 | (ítem 17) | ítem 351 |
| Quién sostuvo el proyecto, en una carpeta local | Análisis | 1×2/1 | 2,0 | (ítem 313) | ítem 352 |
| El calendario del año, en una carpeta local | Análisis | 1×2/1 | 2,0 | (ítem 310) | ítem 353 |
| Las líneas por semana, en una carpeta local | Análisis | 1×2/1 | 2,0 | (ítem 206) | ítem 354 |
| Los lenguajes, en una carpeta local | Análisis | 1×2/1 | 2,0 | (ítem 271) | ítem 355 |
| Avisos a Gotify | Salidas | 1×2/1 | 2,0 | (ítem 286) | ítem 356 |
| Avisos a Zulip | Salidas | 1×2/1 | 2,0 | (ítem 251) | ítem 357 |
| El grafo en Graphviz | Salidas | 1×2/1 | 2,0 | (ítem 228) | ítem 358 |
| Cuántas personas suman la mitad de los commits | Análisis | 1×2/1 | 2,0 | (ítem 313) | ítem 359 |
| Cuántos commits revierten a otro | Análisis | 1×2/1 | 2,0 | (ítem 256) | ítem 360 |
| Lo guardado con git stash | Análisis | 1×2/1 | 2,0 | (ítem 10) | ítem 361 |
| Las otras carpetas de trabajo | Análisis | 1×2/1 | 2,0 | (ítem 10) | ítem 362 |
| Las ramas con commits sin publicar | Análisis | 2×2/1 | 4,0 | (ítem 366) | ítem 363 |
| La insignia para el README | Público | 2×1/1 | 2,0 | (ítem 311) | ítem 364 |
| Por delante y por detrás, en una carpeta local | Datos | 1×2/1 | 2,0 | (ítem 260) | ítem 365 |
| La rama remota que sigue cada rama local | Datos | 2×2/1 | 4,0 | (ítem 365) | ítem 366 |
| Por qué falló el CI de una rama | Datos | 3×2/2 | 3,0 | Anotaciones de un check | ítem 367 |
| Qué dependencias cambia una rama | Datos | 2×2/2 | 2,0 | Diferencia de dependencias entre dos commits | ítem 368 |
| A quién pedirle la revisión | Análisis | 2×2/2 | 2,0 | Revisores sugeridos | ítem 369 |
| Los artefactos de la última corrida | Datos | 2×1/1 | 2,0 | Artefactos de Actions | ítem 370 |
| Qué cambió un push forzado | Salidas | 2×1/1 | 2,0 | git range-diff | ítem 371 |
| Repos con los mismos temas | Público | 2×1/1 | 2,0 | Temas de un repo | ítem 372 |
| Cómo apoyar el proyecto | Público | 2×1/1 | 2,0 | Botón de patrocinio (FUNDING.yml) | ítem 373 |
| Los issues que el equipo fijó | Público | 2×1/1 | 2,0 | Issues fijados | ítem 374 |
| Los hitos de un proyecto de GitLab | Análisis | 1×2/1 | 2,0 | Hitos de GitLab | ítem 375 |

## Públicos

- **Quien enseña o aprende Git:** Learn Git Branching y git-sim muestran que la demanda existe y que
  funciona en el navegador; nadie lo hace sobre un grafo en vivo y en 40 idiomas (ítems 16 y 18).
  Quien enseña con GitHub Classroom tiene cada entrega de una tarea como un repo de la organización del curso,
  con el prefijo de la tarea (ítem 216).
- **Quien transmite mientras programa:** no hay una capa de OBS lista para la actividad de GitHub
  (ítem 11).
- **Equipos:** miden con DORA y miran Pulse; los clientes de escritorio cobran los choques entre ramas y
  la vista de PRs por estado (ítems 9, 12, 14 y 23).
- **Quien usa lector de pantalla:** ninguna de las herramientas revisadas dice nada de accesibilidad en
  su portada (ítem 18).
