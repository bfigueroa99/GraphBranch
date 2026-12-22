---
description: Una iteración del loop de mejora, como la Routine pero en OpenCode (node tools/opencode.mjs)
---
El prompt de la Routine, tal cual está en `.claude/skills/iteracion/PROMPT.md`:

!`cat .claude/skills/iteracion/PROMPT.md`

Corrés en OpenCode (lo lanza `node tools/opencode.mjs`, normalmente con un modelo detrás de OmniRoute), no en Claude Code. `CLAUDE.md`, la directiva de `IMPROVEMENTS.md`, la skill y la puerta mandan igual; cambian solo las herramientas:

- **La skill**: con la herramienta `skill` (`iteracion`) o leyendo `.claude/skills/iteracion/SKILL.md`. Sus protocolos aparte (los `.md` de su carpeta que ella nombra) se leen cuando su paso lo dice, y la arena (a mano), find-skills, las del pack Replica y las del mapa de `.claude/skills/iteracion/GUIAS.md`, por ruta, como dice la skill (`dataviz` viene con Claude Code y aquí no está: `- Guías:` lo dice); la búsqueda en el catálogo de skillsf99 (`node tools/loop.mjs --skills <palabras>`) y la CLI de find-skills (`npx skills@1.7.4`, solo si el catálogo no tiene) corren con `bash`, igual que en Claude Code, y también el lector de issues de Sentry (`python3 .claude/skills/sentry-debug-issue/scripts/sentry_issues.py`), que reemplaza al MCP de Sentry.
- **GitHub**: no hay MCP de GitHub; cada `mcp__github__*` de la skill se hace con `gh`. Si `gh auth status` falla, no hay cómo abrir ni fusionar: la rama queda empujada y el resumen lo dice.
  - `create_pull_request` → `gh pr create --base dev --head loop/N --title "<título>" --body-file <archivo>`; P es el número de la URL que imprime. Nunca `--base master`: `master` es el release y lo promueve Benjamin.
  - `merge_pull_request` (`merge_method: merge`, `commit_title: "<título> (#P)"`) → `gh pr merge P --merge --subject "<título> (#P)" --body ""`. Nunca `--squash` ni `--rebase`.
  - `update_pull_request` con `state: closed` y su comentario → `gh pr close P --comment "<comentario>"`.
  - `list_pull_requests` (head `loop/N`, state `open`) → `gh pr list --head loop/N --state open --json number,url`.
  - Los issues (`.claude/skills/iteracion/ISSUES.md`): `list_issues` → `node tools/loop.mjs --issues`; `issue_read` → `gh api repos/bfigueroa99/GraphBranch/issues/K` y `gh api repos/bfigueroa99/GraphBranch/issues/K/comments` (cada comentario trae su `author_association`); `add_issue_comment` → `gh issue comment K -R bfigueroa99/GraphBranch -F <archivo>`; `issue_write` con `labels` → `gh issue edit K -R bfigueroa99/GraphBranch --add-label <etiqueta>` o `--remove-label <etiqueta>` (estas no reemplazan el conjunto); cerrar → `gh issue close K -R bfigueroa99/GraphBranch --reason completed`, con el comentario antes; abrir uno de la cola humana → `gh issue create -R bfigueroa99/GraphBranch -t "<título>" -F <archivo> -l loop:necesita-humano`. El cuerpo o comentario empieza con `<!-- loop -->` igual, y su pie dice «Generado con OpenCode (<modelo>)».
- **La Routine**: el prompt de arriba lo pasa este comando tal cual (`--check` lo vigila en R8), así que no hay nada que comparar, y `mcp__claude-code-remote__get_trigger` no existe acá. Este disparo lo programó Benjamin; no crees otro.
- **Subagentes** (la arena y sus jueces): la herramienta `task` con `subagent_type: "general"`. Sin ella, la arena no corre: es de uso a mano y `- Arena:` va solo si corrió, como dice la skill.
- **Agentes de OMC** (`omc-planner`, `omc-critic`…, de las recetas de `.claude/skills/omc/SKILL.md`): OpenCode lee `.claude/skills/` pero no `.claude/agents/`, así que no existen como tipo. Va el fallback de la skill omc («Cómo se lanzan»): `task` con `subagent_type: "general"` y, como prompt, el cuerpo de su archivo en `.claude/agents/` desde `<Adaptacion_Loop>` seguido del brief.
- **Web**: `webfetch` sí; `websearch` solo si OpenCode la trae activada. Sin búsqueda, se dice en la bitácora, como prevé la skill.
- **Comandos largos**: la herramienta `bash` corta a los 2 minutos. Como en Claude Code («Comandos largos» de la skill), `npm run check`, el smoke y la auditoría se lanzan con `node tools/esperar.mjs --lanzar <nombre> -- <comando>` y se esperan con `node tools/esperar.mjs <nombre>` y `timeout: 600000`, repitiendo mientras salga 124; nunca se termina con algo corriendo.
- **Temporales**: en `/tmp/opencode` o en un `mktemp -d`, nunca dentro del repo.
- **Commits y PR**: sin las líneas de Claude Code (`Co-Authored-By: Claude…`, `Claude-Session: …`); el autor de los commits ya lo pone `tools/opencode.mjs`. El cuerpo del PR termina con «Generado con OpenCode (<modelo>)», con el modelo que da `echo "$LOOP_MODELO"`.
