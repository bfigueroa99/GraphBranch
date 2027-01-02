# Bitácora de avances

Qué ha avanzado en GraphBranch, para leer de corrido. El detalle de cada iteración está en `IMPROVEMENTS.md` (las últimas) y en `docs/BITACORA.md` (las anteriores), y la lista de PR en `CHANGELOG.md`. La entrada nueva va arriba.

## 2026-12-28 · Revisión general

**En qué va:** GraphBranch dibuja en vivo las ramas de un repositorio, en 2D y 3D. Funciona en el navegador, como app de escritorio y como extensión, en 40 idiomas. Casi todo lo construido ya pasó a `master`. Quedan diez cambios en `dev` y una tanda grande en revisión.

### Avances desde el 14 de diciembre

- 2026-12-14: la salud de un repo muestra los hitos (#427), las discusiones sin respuesta (#428) y los avisos de seguridad publicados (#430).
- 2026-12-15: se puede ver el tablero de un GitHub Project (#431).
- 2026-12-16: la app de escritorio abre repos de Gerrit (#432), y desde el 21 dibuja también sus cambios abiertos (#449).
- 2026-12-21: la pantalla quedó más limpia. Lo secundario está en el menú «Más» (#440) y en el celular el grafo aparece de inmediato (#441).
- 2026-12-21: las claves de Jira son enlaces a su issue (#453).
- 2026-12-22: llegan avisos a Mattermost (#461), Google Chat (#463) y Matrix (#473). El 23 se sumó ntfy (#513), y después Gotify y Zulip (#615 y #616).
- 2026-12-22: se ve cuánto tarda y cuánto falla el CI (#482 y #503), y qué PR tienen conflictos (#491).
- 2026-12-22: los commits se bajan en CSV (#498) y la salud del repo se puede imprimir (#501).
- 2026-12-23: el grafo se guarda en SVG (#506), se ve en una ventana flotante (#517) y tiene colores para daltonismo (#529).
- 2026-12-23: hay perfiles con distintas listas de repos (#586), y se ven completas las organizaciones de más de 100 repos (#582).
- 2026-12-23: GitLab, Codeberg y Bitbucket ganaron datos que antes solo tenía GitHub, como los tags (#604, #606 y #607).

### Hecho en una rama, todavía sin fusionar

- PR #631, en borrador desde el 24 de diciembre: 20 cambios, uno por commit. No se fusiona así, cada uno entra por su propio PR. Cuatro ya entraron (#633, #634, #637 y #638).
- Entre lo que todavía está solo ahí: a quién pedirle la revisión de un PR, los archivos que deja el CI, clonar por partes un repo pesado y los hitos de GitLab. Su descripción dice que pasan 1435 de 1437 pruebas y que falta la revisión completa.

### En `dev`, todavía sin pasar a `master`

Son 54 commits, de diez PR fusionados después del último paso a `master`, del 23 de diciembre (#627). Lo más importante:

- 2026-12-23: el mapa de lo que cambia una rama, por módulos, API y base de datos (#628).
- 2026-12-24: por qué falló el CI de una rama (#629) y el comando para llevar un commit a otra (#630).
- 2026-12-25: un aviso si el sitio de GitHub Pages dejó de publicarse (#633).
- 2026-12-27: los PR abiertos como lista, para una reunión (#637).
- 2026-12-28: la salud dice qué descargas ya no se pueden cambiar (#638).

### Trabado o a la espera de una decisión

- GitHub Pages está sin activar desde el 10 de octubre, así que la versión web no se publica desde este repo.
- Publicar la extensión de VS Code y borrar las ramas viejas le toca al dueño.
- El issue #381 espera que el dueño cree el proyecto de Sentry para recibir los errores reales.
- Falta que una persona pruebe la app con un lector de pantalla de verdad.

### Lo que sigue

- Pasar de a uno los cambios que quedan en el #631.
- El primero es clonar un repo enorme sin esperar (337). Después, en la hoja de ruta, viene ver las dependencias de un proyecto con sus licencias (338).

## Hitos anteriores

- 2026-12 (primeros días): «Mis repos» con token (#403 y #405) y repos de Hugging Face (#409).
- 2026-11: Launchpad, constelación de repos, práctica de git, salud del repo, extensiones de VS Code y Chrome, y varias cuentas de GitHub a la vez.
- 2026-10: nace el proyecto, el día 4. Ese mes llegan el 3D, la repetición de la historia, la app de escritorio, GitLab y el uso sin instalar.
