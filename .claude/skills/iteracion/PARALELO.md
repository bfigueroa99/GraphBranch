# Iteraciones simultáneas

Parte de la skill `iteracion` (`.claude/skills/iteracion/SKILL.md`, pasos 1 y 5). Pedido de Benjamin, 2026-12-11:
que el loop pueda correr varias iteraciones a la vez. Se lee cuando `--reclamar` imprime `En paralelo` o `Abierta`,
o cuando se lanzan varias sesiones a propósito.

## El tope

`LOOP_MAX_PARALELO` (entorno de la sesión) dice cuántas `loop/K` de sesiones distintas pueden estar abiertas a la
vez: de 1 (por defecto, lo de siempre: la segunda sesión sale **3** `Ocupada`) a 4 (`PARALELO_TOPE` en
`tools/loop.mjs`; más se recorta a 4). Más ramas abiertas son más conflictos al final de `IMPROVEMENTS.md` y más
relevos si mueren: con 2 o 3 alcanza.

## Cómo reclama cada una

`node tools/loop.mjs --reclamar` con el tope en K mira la M+1 (M es la última iteración de la bitácora de
`origin/dev`). Si está viva y es de otra sesión (`Abierta: …`), sigue con la M+2 y así hasta la M+K. Cada lugar
lleva el tipo de su número (N mod 4 = 3, mantenimiento) y no repite lo que tomaron las abiertas: el ítem, el
pendiente, la auditoría de un subtipo o el pedido de un issue que nombra el commit de su reclamo. La línea
`En paralelo (LOOP_MAX_PARALELO=K): …; toca la N` y el bloque de debajo dicen qué hace esta sesión: ese ítem, no el
de la primera cabecera. El candado sigue siendo el push que crea `loop/N`: si dos sesiones lo intentan a la vez,
gana una y la otra vuelve a mirar (hasta K + 1 veces). Con las K abiertas, sale **3** y la sesión termina. Una
`loop/K` del rango que venció sale **4** como siempre (`REANUDAR.md`); la propia, **6**.

## Cada sesión, en su carpeta

En la nube, cada sesión es su contenedor y no hay nada más que hacer. En una misma máquina, cada iteración necesita
su checkout: un worktree o clon propio (`node tools/opencode.mjs --dir <carpeta>` deja uno por corrida, o
`git worktree add <carpeta> origin/dev` y `--reclamar --repo <carpeta>`), su `GB_E2E_PORT` (las e2e web usan ese
puerto y el siguiente: 4173, 4183, 4193…) y su propia sesión (`LOOP_SESION`, o la de la nube). La espera de
`tools/esperar.mjs` ya guarda su estado por carpeta, así que `puerta` no choca entre worktrees.

## Al fusionar (paso 5.2)

Las abiertas salen todas del mismo `origin/dev` y se fusionan de a una por su PR. La que llega segunda trae a la
primera con `git merge origin/dev`:

- El conflicto esperable es el final de `IMPROVEMENTS.md`: se conservan las dos entradas, la propia **después**
  (el orden de la bitácora es el de fusión, aunque su N sea menor). `--check` avisa (R5, aviso) si falta una N que
  sigue abierta en paralelo: no es un error.
- Con la propia entrada al final, `node tools/loop.mjs --siguiente` otra vez y su línea `Siguiente:` en la
  entrada (R6), y P se corrige al número que dio GitHub (R3 admite un solo PR en curso, el propio).
- Si su ítem o pendiente lo cerró la otra (no debería: el reclamo lo excluye), la iteración se rebaja a lo que
  sigue sirviendo o se cierra sin PR, y el resumen lo dice.
- Después, la puerta otra vez (paso 5.2), y recién en verde el merge.

## Lo que no cambia

Una sesión reclama una iteración: nunca varias a mano (paso «Nunca» de la skill). El tope no lo sube la iteración:
lo pone quien lanza las sesiones (Benjamin, o el programador que él configure), y ninguna sesión crea ni cambia
tareas programadas para correr en paralelo.
