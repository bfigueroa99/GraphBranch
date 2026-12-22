#!/usr/bin/env python3
"""Guardia del loop: hook PreToolUse que frena lo que ningún loop debe hacer a mano.

Copia vendorizada: la misma en cada proyecto del dueño. Lo propio de cada repo va en
`guardia.json`, al lado de este archivo; el código no se edita por proyecto.

Por qué existe: en todos los loops, «nunca push --force», «nunca master» y «nunca
--no-verify» vivían solo en prosa. La idea es de ECC (`block-no-verify`,
`config-protection`, los guardarraíles de `/harness-audit`): una regla que el agente
puede olvidar se pone donde no puede olvidarla. Los scripts del loop siguen libres: el
hook ve el comando que el agente escribe en la herramienta Bash, no lo que corre un
script por dentro, así que un `loop_publish.sh` que empuja a `dev` no cambia.

Qué frena (sale 2 y el motivo llega al agente por stderr):
  1. `git push` forzado: `--force`, `-f` (también en grupo, `-uf`), `+refspec` y
     `--mirror`. `--force-with-lease` pasa, salvo hacia una rama protegida.
  2. `git push` hacia una rama protegida (`master` y `main` siempre, más las de
     `guardia.json`), también borrarla, `--all`/`--branches`, o un `git push` sin
     refspec parado en una rama protegida.
  3. Saltarse los hooks de git: `--no-verify`, `git commit -n`, `-c core.hooksPath=…`
     y `git config core.hooksPath …`.
  4. `rm -r` sobre `/`, `~`, `$HOME` o un `.git`.
  5. Escribir en una rama protegida con el MCP de GitHub (`push_files`,
     `create_or_update_file`, `delete_file`).
  6. (v3) Lo que la guardia no puede leer con certeza: un `git push` con `$` o comillas
     invertidas en sus argumentos, `xargs … git push`, y `git -c alias.*|remote.*|push.*`
     o `git config alias.*|push.*|remote.*.push`, que cambian lo que hace un push.
     (v4) También `--config-env` y `GIT_CONFIG_KEY_<n>`/`GIT_CONFIG_PARAMETERS` con esas
     claves, un `git` que sale de una variable o de `$(…)` (`g=git; $g push`), llaves con
     secuencia (`{a..z}`) en un push y un push sin refspec en `git submodule foreach`.

Cómo lee el comando (v3, tras la revisión del PR #587 de cit_sanmiguel): quita
redirecciones (`2>&1`), palabras de la shell (`{`, `then`, `!`), envoltorios hasta el
primer comando vigilado (`timeout -k 5 60 git …`), sigue `bash -lc`/`sh -ec`, `eval` y
`` `…` ``, resuelve prefijos de opciones largas como git (`--mirro`) y normaliza
`refs/heads/x`, `heads/x` y los globs de refspec contra las ramas protegidas.
Desde v4 (ítem 253 de cit_sanmiguel) lo lee antes como bash (`preparar`): junta `\\`+salto
de línea, quita comentarios, deja fuera el cuerpo de un heredoc salvo que lo lea una shell,
no ejecuta las comillas invertidas dentro de comillas simples, expande las llaves de un
push (`HEAD:{master,x}`), entra en `git submodule foreach '…'`, lee el valor de `-uo x`
y deja pasar `git config --get`.
Desde v5 (revisión del release del 2026-11-10) sigue la rama dentro del mismo comando: tras
un `git checkout`/`git switch` (o `git rebase <base> <rama>`, `git rebase --continue`, `git
bisect reset`), un push sin refspec se juzga contra la rama nueva, no contra la de antes
(`git switch master && git push` pasaba); también sigue `pushd`/`popd`, y un `cd -` o un `cd
$X` dejan el directorio, y con él la rama, sin conocer. Separa `<(`/`>(` (sustitución de
procesos), que shlex juntaba en un token que no era separador.
Si la propia guardia revienta, deja pasar y lo dice por stderr: un hook roto con exit 2
trabaría todas las herramientas de la sesión.

`guardia.json` admite:
  - `ramas_protegidas`: ramas que se suman a `master` y `main`;
  - `solo_en_la_nube`: con `true`, la guardia solo actúa en sesiones en la nube
    (`CLAUDE_CODE_REMOTE=true`), donde corre el loop. Sirve en un repo donde la persona
    trabaja a mano sobre `main` (minipc-setup) y solo el loop tiene prohibido tocarla.

Cada bloqueo se anota en `.git/guardia.log` (JSONL, fuera del árbol versionado) para
que el loop pueda contar cuántas veces lo frenó la guardia.

Uso:
  python3 guardia.py            # como hook: lee el JSON de la herramienta por stdin
  python3 guardia.py --probar   # corre los casos embebidos; sale 0 si todos pasan
"""
from __future__ import annotations

import fnmatch
import json
import os
import re
import shlex
import subprocess
import sys

VERSION = "5"
SIEMPRE_PROTEGIDAS = ("master", "main")
ENVOLTORIOS = {"sudo", "env", "command", "exec", "nice", "nohup", "time", "stdbuf", "ionice", "timeout",
               "xargs", "watch", "flock", "setsid", "unbuffer", "chronic", "doas", "caffeinate"}
CONCHAS = {"bash", "sh", "zsh", "dash", "ksh"}
VIGILADOS = {"git", "rm", "eval"} | CONCHAS
# Palabras de la shell que pueden abrir un segmento sin ser el comando: `{ git push -f; }`, `if …; then git …`.
PALABRAS_SHELL = {"{", "}", "!", "if", "then", "else", "elif", "fi", "do", "done", "while", "until"}
OPERADORES = {"&&", "||", ";", "|", "&", "(", ")", ";;", "|&"}
REDIRECCIONES = {">", ">>", "<", "<<", "<<<", ">&", "<&", "&>", "&>>", ">|", "<>"}
# Opciones largas de `git push`: git acepta cualquier prefijo que no sea ambiguo (`--mirro` es `--mirror`).
PUSH_LARGAS = ("--all", "--branches", "--prune", "--mirror", "--dry-run", "--porcelain", "--delete", "--tags",
               "--follow-tags", "--signed", "--no-signed", "--atomic", "--no-atomic", "--push-option",
               "--receive-pack", "--exec", "--force-with-lease", "--no-force-with-lease", "--force",
               "--force-if-includes", "--no-force-if-includes", "--repo", "--set-upstream", "--thin",
               "--no-thin", "--quiet", "--verbose", "--progress", "--recurse-submodules", "--verify",
               "--no-verify", "--ipv4", "--ipv6")
# El directorio de un comando de `git submodule foreach`: cada submódulo, con su rama, que no se conoce.
EN_CADA_SUBMODULO = "\0submódulos"
# Un directorio que no se puede leer (`cd -`, `cd $X`, `popd` sin `pushd`): su rama tampoco.
DIR_DESCONOCIDO = "\0directorio desconocido"
# La rama que deja un cambio de rama del mismo comando cuando no se puede leer (`git checkout -`).
RAMA_DESCONOCIDA = "\0rama desconocida"
MCP_ESCRITURA = (
    "mcp__github__push_files",
    "mcp__github__create_or_update_file",
    "mcp__github__delete_file",
)


def cargar_config(directorio: str) -> dict:
    """Lee `guardia.json` junto al script. Un JSON roto no apaga la guardia: se avisa."""
    ruta = os.path.join(directorio, "guardia.json")
    try:
        with open(ruta, encoding="utf-8") as f:
            datos = json.load(f)
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as e:
        print(f"guardia: no pude leer {ruta} ({e}); sigo con lo mínimo", file=sys.stderr)
        return {}
    return datos if isinstance(datos, dict) else {}


def protegidas(config: dict) -> set[str]:
    extra = config.get("ramas_protegidas") or []
    return set(SIEMPRE_PROTEGIDAS) | {str(r) for r in extra if isinstance(r, str)}


def repo_de(cwd: str) -> str:
    """La raíz del repo de un directorio (la rama es del repo, no del directorio), o el directorio."""
    if cwd.startswith("\0"):
        return cwd
    try:
        r = subprocess.run(["git", "-C", cwd or ".", "rev-parse", "--show-toplevel"],
                           capture_output=True, text=True, timeout=3)
        raiz = r.stdout.strip()
    except (OSError, subprocess.SubprocessError):
        raiz = ""
    return raiz or os.path.normpath(cwd or ".")


def rama_actual(cwd: str, ramas: dict[str, str | None] | None = None) -> str | None:
    """La rama de `cwd` en el punto del comando que se revisa.

    `ramas` trae las que cambió el mismo comando antes de ese punto (`git switch master && git
    push`): la guardia lee HEAD antes de que el comando corra, y un push que va después de un
    cambio de rama sale desde la nueva."""
    if cwd.startswith(EN_CADA_SUBMODULO):
        return None  # cada submódulo tiene la suya; HEAD no se resuelve
    if cwd.startswith(DIR_DESCONOCIDO):
        return RAMA_DESCONOCIDA
    if ramas:
        repo = repo_de(cwd)
        if repo in ramas:
            return ramas[repo]
    forzada = os.environ.get("GUARDIA_RAMA_ACTUAL")
    if forzada is not None:
        return forzada or None
    try:
        r = subprocess.run(
            ["git", "-C", cwd or ".", "symbolic-ref", "--short", "-q", "HEAD"],
            capture_output=True, text=True, timeout=3,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    return r.stdout.strip() or None


def preparar(comando: str) -> tuple[str, list[str], list[tuple[str, str]]]:
    """Lee el comando como bash antes de partirlo (v4, ítem 253 de cit_sanmiguel).

    Devuelve (comando limpio, interiores de `` `…` ``, heredocs como (renglón que lo abre, cuerpo)):
      - quita la continuación `\\`+salto de línea, que bash junta: `git push origin \\⏎ HEAD:dev`
        empujaba a dev porque el salto se leía como `;`;
      - quita los comentarios (`#` al comienzo de una palabra, fuera de comillas): `# luego a dev`
        se leía como tres refspecs;
      - saca el cuerpo de cada heredoc, que es texto y no comandos (un `cat <<'EOF'` que cita un
        rodeo salía con 2); quien decide si el cuerpo se corre es `revisar_comando`;
      - junta las comillas invertidas fuera de comillas simples y de heredocs con delimitador entre
        comillas, que bash no ejecuta (un `commit -m '… `git push -f` …'` salía con 2)."""
    texto = comando.replace("\r", "")
    out: list[str] = []
    invertidas: list[str] = []
    cuerpos: list[tuple[str, str]] = []
    abiertos: list[tuple[str, bool, bool]] = []  # (delimitador, <<-, delimitador entre comillas)
    inicio = 0
    simple = doble = False
    i, n = 0, len(texto)
    sust = 0  # `$(` abiertos dentro de las comillas dobles actuales: ahí sí hay heredocs
    while i < n:
        c = texto[i]
        if simple:
            out.append(c)
            simple = c != "'"
            i += 1
            continue
        if c == "\\" and i + 1 < n:
            if texto[i + 1] != "\n":
                out.append(texto[i:i + 2])
            i += 2
            continue
        if c == "\n":
            out.append(c)
            i += 1
            renglon = "".join(out[inicio:])
            for delim, tabs, citado in abiertos:
                lineas, j, cerrado = [], i, False
                while j < n:
                    fin = texto.find("\n", j)
                    fin = n if fin == -1 else fin
                    linea, j = texto[j:fin], fin + 1
                    if (linea.lstrip("\t") if tabs else linea) == delim:
                        cerrado = True
                        break
                    lineas.append(linea)
                if not cerrado:
                    # Sin su delimitador no se sabe si era un heredoc: lo que sigue se lee como
                    # comandos, que es lo más estricto.
                    break
                i = j
                cuerpo = "\n".join(lineas)
                cuerpos.append((renglon, cuerpo))
                if not citado:
                    # Sin comillas en el delimitador, bash corre las `…` y los `$(…)` del cuerpo.
                    invertidas.extend(re.findall(r"`([^`]*)`", cuerpo))
                    invertidas.extend(sustituciones(cuerpo))
            abiertos = []
            inicio = len(out)
            continue
        if c == "`":
            fin = texto.find("`", i + 1)
            if fin == -1:
                out.append(texto[i:])
                break
            invertidas.append(texto[i + 1:fin])
            out.append(texto[i:fin + 1])
            i = fin + 1
            continue
        if texto.startswith("$((", i):
            # Aritmética: su `<<` es un corrimiento de bits, no un heredoc.
            fin = texto.find("))", i + 3)
            fin = n if fin == -1 else fin + 2
            out.append(texto[i:fin])
            i = fin
            continue
        if texto.startswith("<<<", i):
            out.append("<<<")  # here-string: no abre un heredoc
            i += 3
            continue
        if texto.startswith("<<", i) and (not doble or sust):
            m = re.match(r"<<(-?)[ \t]*(['\"]?)([A-Za-z0-9_.-]+)\2", texto[i:])
            if m:
                abiertos.append((m.group(3), m.group(1) == "-", bool(m.group(2))))
                out.append(texto[i:i + m.end()])
                i += m.end()
                continue
        if c == '"':
            doble, sust = not doble, 0
        elif doble:
            if texto.startswith("$(", i):
                sust += 1
            elif c == ")" and sust:
                sust -= 1
        elif c == "'":
            simple = True
        elif c == "#" and (not out or out[-1] in (" ", "\t", "\n", ";", "&", "|", "(", ")")):
            # Un `#` al comienzo de una palabra abre un comentario; `a\ #` no (`out[-1]` es el par escapado).
            fin = texto.find("\n", i)
            i = n if fin == -1 else fin
            continue
        out.append(c)
        i += 1
    return "".join(out), invertidas, cuerpos


def sustituciones(texto: str) -> list[str]:
    """Los interiores de cada `$(…)` (no `$((…))`) de un texto, con los paréntesis balanceados."""
    out, i = [], 0
    while True:
        i = texto.find("$(", i)
        if i == -1:
            return out
        if texto.startswith("$((", i):
            i += 3
            continue
        nivel, j = 1, i + 2
        while j < len(texto) and nivel:
            nivel += {"(": 1, ")": -1}.get(texto[j], 0)
            j += 1
        out.append(texto[i + 2:j - 1] if not nivel else texto[i + 2:])
        i = j


def expandir_llaves(t: str, tope: int = 64) -> list[str] | None:
    """Las llaves de bash: `HEAD:{master,x}` empuja a master y a x. None si no se puede leer.

    Sin coma ni `..` no son llaves de bash (`HEAD@{1}`) y quedan como están."""
    m = re.search(r"\{([^{}]*)\}", t)
    if not m:
        return [t]
    interior = m.group(1)
    if ".." in interior and "," not in interior:
        return None  # `{a..z}`: una secuencia, no se adivina qué rama da
    if "," not in interior:
        return [t]
    out: list[str] = []
    for parte in interior.split(","):
        sub = expandir_llaves(t[:m.start()] + parte + t[m.end():], tope)
        if sub is None:
            return None
        out.extend(sub)
        if len(out) > tope:
            return None
    return out


def clave_peligrosa(clave: str) -> bool:
    """Una clave de configuración que cambia lo que hace un push o apaga los hooks."""
    k = clave.strip().strip("'\"").lower()
    return k.startswith(("core.hookspath", "alias.", "remote.", "push."))


def asignaciones(seg: list[str]) -> list[str]:
    """Las asignaciones que llegan al entorno: las del comienzo y las de `export`, `env`, `sudo`, `declare`.

    El texto de un `commit -m "GIT_CONFIG_KEY_0=…"` no es una asignación."""
    out = []
    for k, t in enumerate(seg):
        if re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", t):
            out.append(t)
            continue
        if os.path.basename(t) in {"export", "env", "sudo", "declare", "typeset", "readonly", "local"}:
            out.extend(seg[k + 1:])
        break
    return out


def revisar_entorno(seg: list[str]) -> str | None:
    """`GIT_CONFIG_KEY_<n>`/`GIT_CONFIG_PARAMETERS` son el `-c` de git por variables de entorno."""
    for t in seg:
        m = re.match(r"^GIT_CONFIG_(PARAMETERS|KEY_\d+)=(.*)$", t, re.DOTALL)
        if not m:
            continue
        valor = m.group(2)
        if "$" in valor or "`" in valor:
            return f"`{t.split('=', 1)[0]}` con variables no se puede leer con certeza"
        if m.group(1) == "PARAMETERS":
            if re.search(r"(^|['\"\s])(core\.hookspath|alias\.|remote\.|push\.)", valor, re.IGNORECASE):
                return ("`GIT_CONFIG_PARAMETERS` con un alias, `push.*`, `remote.*` o `core.hooksPath` cambia lo "
                        "que hace git sin que la guardia lo vea")
        elif clave_peligrosa(valor):
            return (f"`{t.split('=', 1)[0]}={valor}` es un `git -c` por el entorno: cambia lo que hace un push o "
                    "apaga los hooks sin que la guardia lo vea")
    return None


def tokens(comando: str) -> list[str] | None:
    """Parte el comando en tokens con los operadores aparte. None si no se puede."""
    lex = shlex.shlex(comando.replace("\r", "").replace("\n", " ; "), posix=True,
                      punctuation_chars=True)
    lex.whitespace_split = True
    lex.commenters = ""
    try:
        crudos = list(lex)
    except ValueError:
        return None
    out: list[str] = []
    for t in crudos:
        # shlex junta la puntuación seguida: `<(`/`>(` (sustitución de procesos), `)>`, `))`. Sin
        # separar el paréntesis, `cat <(git push -f origin x)` no abría un segmento y el push pasaba.
        if len(t) > 1 and set(t) <= set("();<>|&") and ("(" in t or ")" in t):
            out.extend(p for p in re.split(r"([()])", t) if p)
        else:
            out.append(t)
    return out


def segmentos(toks: list[str]) -> list[list[str]]:
    out, actual = [], []
    for t in toks:
        if t in OPERADORES or (t and set(t) <= set("&|;()")):
            if actual:
                out.append(actual)
            actual = []
        else:
            actual.append(t)
    if actual:
        out.append(actual)
    return out


def limpiar(seg: list[str]) -> list[str]:
    """Quita redirecciones (`2>&1`, `> f`, `<<EOF`) y palabras de la shell al comienzo del segmento.

    Sin esto, `git push 2>&1 | tail` tomaba `>&` y `1` como refspecs y dejaba pasar un push sin
    refspec parado en una rama protegida (revisión del PR #587 de cit_sanmiguel)."""
    out, i = [], 0
    while i < len(seg):
        t = seg[i]
        if t in REDIRECCIONES or (t and set(t) <= set("<>&|") and ("<" in t or ">" in t)):
            if out and out[-1].isdigit():
                out.pop()  # el número de descriptor de `2>&1`
            i += 2  # el operador y su destino
            continue
        out.append(t)
        i += 1
    while out and out[0] in PALABRAS_SHELL:
        out.pop(0)
    return out


def quitar_envoltorios(seg: list[str]) -> list[str]:
    """Salta asignaciones y envoltorios (`sudo -u x`, `timeout -k 5 60`, `env A=1`) hasta el comando real.

    Con un envoltorio delante no se adivina cuántos argumentos toma: se busca el primer comando vigilado."""
    i = 0
    while i < len(seg) and re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", seg[i]):
        i += 1
    if i < len(seg) and os.path.basename(seg[i]) in ENVOLTORIOS:
        for j in range(i + 1, len(seg)):
            if os.path.basename(seg[j]) in VIGILADOS:
                return seg[j:]
        # Sin un comando vigilado, el que sale de una variable (`timeout 60 $g push`); `sudo -u $U git …`
        # ya volvió arriba con `git`.
        for j in range(i + 1, len(seg)):
            if seg[j].startswith("$"):
                return seg[j:]
        return []
    return seg[i:]


def mover(cwd: str, ruta: str) -> str:
    """`cd`/`-C`: dentro de `submodule foreach` se sigue sin saber la rama, aunque la ruta sea absoluta.

    Una ruta con `$` o comillas invertidas lleva a un directorio que no se conoce."""
    if cwd.startswith(EN_CADA_SUBMODULO):
        return cwd
    if "$" in ruta or "`" in ruta:
        return DIR_DESCONOCIDO
    return os.path.join(cwd, os.path.expanduser(ruta))


def rama_tras_cambio(sub: str, args: list[str], cwd: str, prot: set[str]) -> tuple[bool, str | None]:
    """(¿cambia de rama?, cuál) tras `git checkout`, `git switch`, `git rebase` o `git bisect`.

    La rama None es HEAD suelto (un push sin refspec ahí falla solo); RAMA_DESCONOCIDA, una que
    no se puede leer (`-`, `@{-1}`, una variable, el final de un rebase a medias)."""
    def leer(r: str) -> str:
        if not r or r == "-" or r.startswith("@{") or "$" in r or "`" in r:
            return RAMA_DESCONOCIDA
        return r.removeprefix("refs/").removeprefix("heads/")

    if sub == "bisect":
        # `git bisect reset` vuelve a la rama en que empezó, que la guardia no ve.
        return (True, RAMA_DESCONOCIDA) if args[:1] == ["reset"] else (False, None)
    if sub == "rebase" and any(a in ("--continue", "--abort", "--skip", "--quit") for a in args):
        return True, RAMA_DESCONOCIDA  # termina en la rama del rebase a medias
    crea = {"checkout": "bB", "switch": "cC"}.get(sub, "")
    crea_largas = ("--orphan", "--create", "--force-create") if crea else ()
    con_valor = {"--onto", "-s", "--strategy", "-X", "--strategy-option", "-x", "--exec"} if sub == "rebase" else set()
    pos: list[str] = []
    i = 0
    while i < len(args):
        a = args[i]
        siguiente = args[i + 1] if i + 1 < len(args) else ""
        if a == "--":
            if sub == "checkout":
                return False, None  # `git checkout [<rama>] -- <archivos>` restaura archivos
            pos.extend(args[i + 1:])
            break
        if a.split("=", 1)[0] in crea_largas:
            return True, leer(a.split("=", 1)[1] if "=" in a else siguiente)
        if crea and (a == "--detach" or (sub == "switch" and a == "-d")):
            return True, None
        if a in con_valor:
            i += 2
            continue
        if crea and a.startswith("-") and not a.startswith("--") and len(a) > 1:
            k = next((j for j, c in enumerate(a[1:]) if c in crea), None)
            if k is not None:
                # `-b x`, `-qb x` o `-bx`: la rama nueva va pegada o en el token siguiente
                return True, leer(a[k + 2:] or siguiente)
        if not a.startswith("-") or a == "-":
            pos.append(a)
        i += 1
    if sub == "rebase":
        # `git rebase <base> <rama>` y `git rebase --root <rama>` cambian a <rama> antes de empezar.
        rama = pos[0] if "--root" in args and pos else (pos[1] if len(pos) >= 2 else None)
        return (True, leer(rama)) if rama else (False, None)
    if sub == "switch":
        return (True, leer(pos[0])) if pos else (False, None)
    if len(pos) != 1:
        return False, None  # `git checkout <rama> <archivo>` restaura el archivo y no cambia de rama
    rama = leer(pos[0])
    if rama == RAMA_DESCONOCIDA or rama in prot:
        return True, rama
    if any(a == "-t" or a.startswith("--track") for a in args):
        return True, RAMA_DESCONOCIDA  # `--track origin/x` crea una rama local de nombre propio
    if os.path.exists(os.path.join(cwd, pos[0])):
        return False, None  # `git checkout archivo.py`: un archivo, no una rama
    return True, rama


def destino(refspec: str, actual: str | None) -> tuple[str | None, bool]:
    """Devuelve (rama destino, borra) de un refspec de push."""
    ref = refspec.lstrip("+")
    if ":" in ref:
        src, dst = ref.split(":", 1)
        borra = src == ""
    else:
        dst, borra = ref, False
    # git resuelve `refs/heads/x`, `heads/x` y `x` a la misma rama (`HEAD:heads/master` escribe en master).
    dst = dst.removeprefix("refs/").removeprefix("heads/")
    if dst in ("HEAD", "@"):
        dst = actual or ""
    return (dst or None), borra


def resolver_larga(nombre: str) -> str:
    """`--mirro` → `--mirror`; un prefijo ambiguo que incluye una opción peligrosa vale como esa."""
    if nombre in PUSH_LARGAS:
        return nombre
    candidatas = [o for o in PUSH_LARGAS if o.startswith(nombre)]
    for peligrosa in ("--force", "--mirror", "--all", "--branches", "--no-verify", "--delete"):
        if peligrosa in candidatas:
            return peligrosa
    return candidatas[0] if len(candidatas) == 1 else nombre


def revisar_push(args: list[str], cwd: str, prot: set[str],
                 ramas: dict[str, str | None] | None = None) -> str | None:
    con_valor = {"--repo", "-o", "--push-option", "--receive-pack", "--exec"}
    pos, borrar, lease = [], False, False
    if any("$" in a or "`" in a for a in args):
        return ("un `git push` con variables o `$(…)` no se puede leer con certeza: escribe el remoto y "
                "la rama tal cual")
    expandidos: list[str] = []
    for a in args:
        partes = expandir_llaves(a)
        if partes is None:
            return f"`{a}` lleva llaves que bash expande a quién sabe qué ramas: escribe cada rama tal cual"
        expandidos.extend(partes)
    args = expandidos
    i = 0
    while i < len(args):
        a = args[i]
        if a == "--":
            pos.extend(args[i + 1:])
            break
        if a in con_valor:
            i += 2
            continue
        if a.startswith("--"):
            nombre = resolver_larga(a.split("=", 1)[0])
            if nombre in ("--force", "--mirror"):
                return f"`git push {nombre}` reescribe historia ajena; usa --force-with-lease sobre tu rama"
            if nombre in ("--all", "--branches"):
                return f"`git push {nombre}` empuja también las ramas protegidas ({', '.join(sorted(prot))})"
            if nombre == "--no-verify":
                return "`--no-verify` se salta los hooks de git; arregla lo que el hook frena"
            if nombre == "--delete":
                borrar = True
            if nombre == "--force-with-lease":
                lease = True
        elif a.startswith("-") and len(a) > 1:
            letras = a[1:]
            if "o" in letras:
                # `-o` toma un valor: lo que sigue en el grupo (`-uoci.skip`) o el token siguiente (`-uo x`).
                # Sin esto, `git push -uo x origin` parado en master leía `origin` como refspec y pasaba.
                if letras.endswith("o"):
                    i += 1
                letras = letras[:letras.index("o")]
            if "f" in letras:
                return "`git push -f` reescribe historia ajena; usa --force-with-lease sobre tu rama"
            if "d" in letras:
                borrar = True
        else:
            pos.append(a)
        i += 1
    refspecs = pos[1:]
    actual = rama_actual(cwd, ramas)
    if any(r.startswith("+") for r in refspecs):
        return "un refspec con `+` es un push forzado; usa --force-with-lease sobre tu rama"
    desconocida = ("la rama desde la que sale el push, tras un cambio de rama o de directorio del mismo "
                   "comando (`git checkout -`, `cd -`, `cd $X`), no se puede leer: escribe la rama destino")
    if not refspecs:
        if cwd.startswith(EN_CADA_SUBMODULO):
            return ("un `git push` sin refspec dentro de `git submodule foreach` empuja la rama de cada "
                    "submódulo, que la guardia no ve: escribe la rama destino")
        if actual == RAMA_DESCONOCIDA:
            return f"un `git push` sin refspec: {desconocida}"
        if actual in prot:
            return (f"`git push` sin refspec parado en `{actual}`, que es protegida: "
                    "trabaja en tu rama y publica como dice el protocolo")
        return None
    for r in refspecs:
        if r.lstrip("+").rsplit(":", 1)[-1] in ("HEAD", "@"):
            if cwd.startswith(EN_CADA_SUBMODULO):
                return ("`HEAD` dentro de `git submodule foreach` es la rama de cada submódulo, que la guardia "
                        "no ve: escribe la rama destino")
            if actual == RAMA_DESCONOCIDA:
                return f"`{r}`: {desconocida}"
        dst, borra = destino(r, actual)
        if dst and any(c in dst for c in "*?["):
            tocadas = sorted(p for p in prot if fnmatch.fnmatchcase(p, dst))
            if tocadas:
                return f"el refspec `{r}` alcanza ramas protegidas ({', '.join(tocadas)})"
            continue
        if dst in prot:
            if borrar or borra:
                return f"borrar la rama protegida `{dst}` no lo hace el loop"
            if lease:
                return f"push forzado (lease) hacia la rama protegida `{dst}`"
            return (f"push directo a `{dst}`, que es protegida en este repo: "
                    "publica por el camino del protocolo (PR o script de publicación)")
    return None


def es_no_verify(a: str) -> bool:
    """`--no-verify` o un prefijo suyo que git aceptaría (`--no-verif`)."""
    nombre = a.split("=", 1)[0]
    return nombre.startswith("--no-ver") and "--no-verify".startswith(nombre)


def commit_sin_hooks(args: list[str]) -> bool:
    con_valor = set("mFCct")
    # `-S[<clave>]` y `-u[<modo>]`: el valor es opcional y va pegado, nunca en el token siguiente
    # (`-S -n` salta los hooks; `-uno` es `--untracked-files=no`, no `-n`).
    valor_pegado = set("Su")
    largas_con_valor = {"--message", "--file", "--reuse-message", "--reedit-message", "--author", "--date",
                        "--template", "--fixup", "--squash", "--trailer", "--cleanup"}
    i = 0
    while i < len(args):
        a = args[i]
        if a == "--":
            return False
        if es_no_verify(a):
            return True
        if a in largas_con_valor:
            i += 2  # `-m "-n …"` y `--message "-n"` son texto, no la opción
            continue
        if a.startswith("-") and not a.startswith("--") and len(a) > 1:
            for k, c in enumerate(a[1:]):
                if c == "n":
                    return True
                if c in valor_pegado:
                    break  # el resto del grupo es su valor
                if c in con_valor:
                    if k == len(a) - 2:
                        i += 1  # el valor va en el token siguiente
                    break
        i += 1
    return False


def revisar_git(seg: list[str], cwd: str, prot: set[str], profundidad: int = 0,
                ramas: dict[str, str | None] | None = None) -> str | None:
    ramas = {} if ramas is None else ramas
    i = 1
    while i < len(seg):
        a = seg[i]
        if a == "-C" and i + 1 < len(seg):
            cwd = mover(cwd, seg[i + 1])
            i += 2
        elif (a in ("-c", "--config-env") and i + 1 < len(seg)) or a.startswith("--config-env="):
            # `--config-env=<clave>=<VARIABLE>` es el mismo `-c` con el valor sacado del entorno.
            larga = a.startswith("--config-env=")
            clave = (a.split("=", 1)[1] if larga else seg[i + 1]).lower()
            opcion = "--config-env" if a.startswith("--config-env") else "-c"
            if clave.startswith("core.hookspath"):
                return f"`{opcion} core.hooksPath` apaga los hooks de git"
            if clave_peligrosa(clave):
                return (f"`git {opcion} {clave.split('=', 1)[0]}=…` cambia a qué rama o con qué fuerza se "
                        f"empuja sin que la guardia lo vea; escribe el comando sin `{opcion}`")
            i += 1 if larga else 2
        elif a.startswith("--git-dir") or a.startswith("--work-tree") or a.startswith("--namespace"):
            i += 1 if "=" in a else 2
        elif a.startswith("-"):
            i += 1
        else:
            break
    if i >= len(seg):
        return None
    sub, args = seg[i], seg[i + 1:]
    if sub.startswith("$"):
        return ("un subcomando de git en una variable (`git $x …`, una función con `git \"$@\"`) no se puede "
                "leer con certeza: escribe el subcomando tal cual")
    if sub == "push":
        return revisar_push(args, cwd, prot, ramas)
    if sub in ("checkout", "switch", "rebase", "bisect") and not cwd.startswith(EN_CADA_SUBMODULO):
        cambia, rama = rama_tras_cambio(sub, args, cwd, prot)
        if cambia:
            ramas[repo_de(cwd)] = rama
    if sub == "commit" and commit_sin_hooks(args):
        return "`git commit --no-verify`/`-n` se salta los hooks; arregla lo que frenan"
    if sub in ("merge", "rebase", "am", "cherry-pick", "revert") and any(es_no_verify(a) for a in args):
        return f"`git {sub} --no-verify` se salta los hooks de git"
    if sub == "submodule" and "foreach" in args:
        # `git submodule foreach '<comando>'` corre el comando con sh en cada submódulo.
        resto = args[args.index("foreach") + 1:]
        while resto and resto[0].startswith("-"):
            resto = resto[1:]
        return revisar_comando(" ".join(resto), EN_CADA_SUBMODULO, prot, profundidad + 1, ramas)
    if sub == "config":
        lecturas = {"--get", "--get-all", "--get-regexp", "--get-urlmatch", "--list", "-l", "--get-color",
                    "--get-colorbool"}
        posicionales = [a for k, a in enumerate(args) if not a.startswith("-")
                        and not (k and args[k - 1] in ("--file", "-f", "--blob", "--type", "--default", "--comment"))]
        if lecturas & set(args) or posicionales[:1] in (["get"], ["list"]):
            return None  # leer la configuración no cambia nada (`git config --get remote.origin.push`)
        claves = [a.lower() for a in args if not a.startswith("-")]
        if any(k == "core.hookspath" for k in claves):
            return "cambiar `core.hooksPath` apaga los hooks de git"
        if any(k.startswith(("alias.", "push.")) or (k.startswith("remote.") and k.endswith((".push", ".mirror")))
               for k in claves):
            return ("un alias, un `push.*` o un `remote.*.push` nuevo cambia lo que hace un push sin que la "
                    "guardia lo vea")
    return None


def revisar_rm(seg: list[str]) -> str | None:
    banderas = "".join(a[1:] for a in seg[1:] if a.startswith("-") and not a.startswith("--"))
    recursivo = "r" in banderas.lower() or "--recursive" in seg
    if not recursivo:
        return None
    home = os.path.expanduser("~")
    for a in seg[1:]:
        if a.startswith("-"):
            continue
        limpio = a.rstrip("/") or "/"
        # `~/*`, `"$HOME"/*` y `/.*` vacían lo mismo que `~`, `$HOME` y `/`
        base = limpio
        for comodin in ("/*", "/.*"):
            if base.endswith(comodin):
                base = base[:-len(comodin)] or "/"
        if base in ("/", "~", "$HOME", "${HOME}", home) or limpio == "*" or limpio.endswith("/.git") \
                or limpio == ".git":
            return f"`rm -r {a}` borra algo que no se recupera"
    return None


def lee_una_shell(renglon: str) -> bool:
    """¿El renglón que abre el heredoc le da el cuerpo a una shell como comandos?"""
    for crudo in segmentos(tokens(renglon) or []):
        seg = quitar_envoltorios(limpiar(crudo))
        # Con `-c` también: `sh -c sh <<EOF` le da el cuerpo a la shell de adentro.
        if seg and (os.path.basename(seg[0]) in CONCHAS | {"eval", "source", "."} or seg[0].startswith("$")):
            return True
    return False


def revisar_comando(comando: str, cwd: str, prot: set[str], profundidad: int = 0,
                    ramas: dict[str, str | None] | None = None) -> str | None:
    """`ramas`: {raíz del repo: rama} que cambió el comando hasta acá; la comparten las shells
    anidadas, porque un `git switch` dentro de un `bash -c` deja la rama cambiada afuera."""
    if profundidad > 3:
        return "demasiadas shells anidadas para leer el comando con certeza: escríbelo sin anidar"
    ramas = {} if ramas is None else ramas
    pila: list[str] = []  # la de `pushd`/`popd`
    comando, invertidas, heredocs = preparar(comando)
    toks = tokens(comando)
    if toks is None:
        # Comillas desbalanceadas: bash tampoco lo correría. Un repaso grueso igual.
        if re.search(r"--no-verify|\bpush\b[^\n]*\s(-f|--force)(\s|$)", comando):
            return "comando con comillas rotas que parece saltarse una regla de la guardia"
        return None
    # `` `git push -f` `` no pasa por shlex como comando: se revisa lo que va entre las comillas invertidas.
    for interior in invertidas:
        motivo = revisar_comando(interior, cwd, prot, profundidad + 1, ramas)
        if motivo:
            return motivo
    for renglon, cuerpo in heredocs:
        # El cuerpo de un heredoc es texto, salvo que lo lea una shell (`bash <<EOF`, `sh -s <<EOF`).
        if lee_una_shell(renglon):
            motivo = revisar_comando(cuerpo, cwd, prot, profundidad + 1, ramas)
            if motivo:
                return motivo
    for crudo in segmentos(toks):
        limpio = limpiar(crudo)
        motivo = revisar_entorno(asignaciones(limpio))
        if motivo:
            return motivo
        if any("{" in t for t in limpio):
            # `{git,push} origin main`: bash expande las llaves en todo el segmento, no solo en el refspec.
            expandido: list[str] = []
            for t in limpio:
                partes = expandir_llaves(t)
                if partes is None:
                    if "git" in " ".join(limpio):
                        return f"`{t}` lleva llaves que bash expande a quién sabe qué: escríbelo tal cual"
                    partes = [t]
                expandido.extend(partes)
            limpio = expandido
        seg = quitar_envoltorios(limpio)
        if not seg:
            continue
        cmd = os.path.basename(seg[0])
        if cmd == "push" or (cmd.startswith("$") and any("push" in t for t in seg[1:])):
            # `g=git; $g push …` o `$(echo git) push …`: el comando sale de una variable o una sustitución.
            return ("un `git` que sale de una variable o de `$(…)` no se puede leer con certeza: escribe "
                    "`git push` tal cual")
        envoltorios = {os.path.basename(t) for t in limpio[:len(limpio) - len(seg)]}
        if "xargs" in envoltorios and cmd == "git" and "push" in seg:
            return "`xargs … git push` decide el destino en tiempo de ejecución; escribe el push entero"
        if cmd in ("cd", "pushd", "popd"):
            args = [a for a in seg[1:] if a not in ("-L", "-P", "-e", "-@", "-n", "--")]
            if cmd == "popd":
                cwd = pila.pop() if pila else DIR_DESCONOCIDO  # la pila de antes del comando no se ve
                continue
            if cmd == "pushd":
                pila.append(cwd)
            if not args:
                # `cd` solo va al home; `pushd` solo intercambia los dos de arriba de la pila
                cwd = mover(cwd, "~") if cmd == "cd" else DIR_DESCONOCIDO
            elif args[0] == "-" or (cmd == "pushd" and args[0][:1] in "+-"):
                cwd = DIR_DESCONOCIDO  # el directorio anterior o una rotación de la pila
            else:
                cwd = mover(cwd, args[0])
            continue
        if cmd in CONCHAS:
            # `bash -c`, `bash -lc`, `sh -ec`: el comando va en el token siguiente al grupo con `c`.
            j = next((k for k, a in enumerate(seg[1:], 1)
                      if a.startswith("-") and not a.startswith("--") and "c" in a[1:]), None)
            if j is not None and j + 1 < len(seg):
                motivo = revisar_comando(seg[j + 1], cwd, prot, profundidad + 1, ramas)
                if motivo:
                    return motivo
            continue
        if cmd == "eval":
            motivo = revisar_comando(" ".join(seg[1:]), cwd, prot, profundidad + 1, ramas)
            if motivo:
                return motivo
            continue
        if cmd == "git":
            motivo = revisar_git(seg, cwd, prot, profundidad, ramas)
        elif cmd == "rm":
            motivo = revisar_rm(seg)
        else:
            motivo = None
        if motivo:
            return motivo
    return None


def en_la_nube() -> bool:
    return os.environ.get("CLAUDE_CODE_REMOTE", "").lower() == "true"


def revisar(evento: dict, config: dict) -> str | None:
    if config.get("solo_en_la_nube") and not en_la_nube():
        return None
    prot = protegidas(config)
    herramienta = evento.get("tool_name") or ""
    entrada = evento.get("tool_input") or {}
    if not isinstance(entrada, dict):
        return None
    if herramienta == "Bash":
        return revisar_comando(str(entrada.get("command") or ""), evento.get("cwd") or os.getcwd(), prot)
    if herramienta in MCP_ESCRITURA:
        rama = str(entrada.get("branch") or "")
        if rama.removeprefix("refs/heads/") in prot:
            return f"escribir con el MCP de GitHub directo en `{rama}`, que es protegida"
    return None


def anotar(evento: dict, motivo: str) -> None:
    raiz = os.environ.get("CLAUDE_PROJECT_DIR") or evento.get("cwd") or ""
    ruta = os.path.join(raiz, ".git", "guardia.log")
    if not raiz or not os.path.isdir(os.path.dirname(ruta)):
        return
    linea = {"herramienta": evento.get("tool_name"), "motivo": motivo,
             "sesion": evento.get("session_id")}
    try:
        with open(ruta, "a", encoding="utf-8") as f:
            f.write(json.dumps(linea, ensure_ascii=False) + "\n")
    except OSError:
        pass


CASOS = [
    # (comando, rama actual, ramas extra protegidas, ¿bloquea?)
    ("git status", "loop/12", [], False),
    ("git push -u origin loop/12", "loop/12", [], False),
    ("git push origin HEAD:refs/heads/loop/12", "loop/12", [], False),
    ("git push --force-with-lease origin loop/12", "loop/12", [], False),
    ("git push --force origin loop/12", "loop/12", [], True),
    ("git push -f origin loop/12", "loop/12", [], True),
    ("git push -uf origin loop/12", "loop/12", [], True),
    ("git push origin +loop/12", "loop/12", [], True),
    ("git push origin master", "loop/12", [], True),
    ("git push origin HEAD:main", "loop/12", [], True),
    ("git push origin dev:refs/heads/master", "dev", [], True),
    ("git push origin dev", "loop/12", [], False),
    ("git push origin dev", "loop/12", ["dev"], True),
    ("git push origin HEAD", "dev", ["dev"], True),
    ("git push", "master", [], True),
    ("git push", "loop/12", [], False),
    ("git push --all origin", "loop/12", [], True),
    ("git push origin --delete master", "loop/12", [], True),
    ("git push origin :main", "loop/12", [], True),
    ("git push origin --delete loop/3", "loop/12", [], False),
    ("git push --force-with-lease origin dev", "loop/12", ["dev"], True),
    ("git push --no-verify origin loop/12", "loop/12", [], True),
    ("git commit -m 'arreglo'", "loop/12", [], False),
    ("git commit -am 'no -n aquí'", "loop/12", [], False),
    ("git commit -nm 'salta'", "loop/12", [], True),
    ("git commit --no-verify -m x", "loop/12", [], True),
    ("git -c core.hooksPath=/dev/null commit -m x", "loop/12", [], True),
    ("git config core.hooksPath .nada", "loop/12", [], True),
    ("git -C ../otro push origin master", "loop/12", [], True),
    ("cd repo && git push -f", "loop/12", [], True),
    ("FOO=1 timeout 60 git push origin main", "loop/12", [], True),
    ("bash -c 'git push --force origin x'", "loop/12", [], True),
    ("echo 'git push --force' > nota.txt", "loop/12", [], False),
    ("git log --oneline | head -5; git push origin loop/12", "loop/12", [], False),
    ("git status\ngit push origin master", "loop/12", [], True),
    ("rm -rf /", "loop/12", [], True),
    ("rm -rf ~", "loop/12", [], True),
    ("rm -rf .git", "loop/12", [], True),
    ("rm -rf node_modules build", "loop/12", [], False),
    ("rm -f .git/index.lock", "loop/12", [], False),
    ("sudo rm -rf /", "loop/12", [], True),
    # v3: los rodeos que encontró la revisión del PR #587 de cit_sanmiguel
    ("git push origin HEAD:heads/master", "loop/12", [], True),
    ("git push origin 'refs/heads/*:refs/heads/*'", "loop/12", [], True),
    ("git push origin 'refs/heads/loop/*:refs/heads/loop/*'", "loop/12", [], False),
    ("git push origin 'loop/*:ma*'", "loop/12", [], True),
    ("git push --mirro origin", "loop/12", [], True),
    ("git push --forc origin loop/12", "loop/12", [], True),
    ("git push --force-w origin loop/12", "loop/12", [], False),
    ("git push --no-verif origin loop/12", "loop/12", [], True),
    ("{ git push -f origin x; }", "loop/12", [], True),
    ("if true; then git push origin main; fi", "loop/12", [], True),
    ("! git push -f origin x", "loop/12", [], True),
    ("timeout -k 5 60 git push -f origin x", "loop/12", [], True),
    ("sudo -u nadie env A=1 git push origin main", "loop/12", [], True),
    ("time git push -f origin x", "loop/12", [], True),
    ("bash -lc 'git push -f origin x'", "loop/12", [], True),
    ("sh -ec 'git push origin master'", "loop/12", [], True),
    ("bash -l script.sh", "loop/12", [], False),
    ("echo `git push -f origin x`", "loop/12", [], True),
    ("echo $(git push origin main)", "loop/12", [], True),
    ("git push 2>&1 | tail -3", "master", [], True),
    ("git push 2>&1 | tail -3", "loop/12", [], False),
    ("git push origin 2>&1 | tail -3", "master", [], True),
    ("git push origin loop/12 >/dev/null 2>&1", "loop/12", [], False),
    ("git push origin \"$RAMA\"", "loop/12", [], True),
    ("git push origin HEAD:$(cat rama)", "loop/12", [], True),
    ("echo main | xargs git push origin", "loop/12", [], True),
    ("git -c alias.p='push -f' p origin x", "loop/12", [], True),
    ("git -c remote.origin.push=refs/heads/*:refs/heads/* push", "loop/12", [], True),
    ("git -c push.default=matching push", "loop/12", [], True),
    ("git config alias.publicar 'push -f'", "loop/12", [], True),
    ("git config remote.origin.push HEAD:master", "loop/12", [], True),
    ("git config push.default matching", "loop/12", [], True),
    ("git config user.name bot", "loop/12", [], False),
    ("git -c user.email=a@b commit -m x", "loop/12", [], False),
    ("git commit -m \"-n no es no-verify\"", "loop/12", [], False),
    ("git commit --message -n", "loop/12", [], False),
    ("git commit -m x -n", "loop/12", [], True),
    ("git commit -F - -n", "loop/12", [], True),
    ("git commit --no-verif -m x", "loop/12", [], True),
    ("git merge --no-verif dev", "loop/12", [], True),
    ("git commit -mn", "loop/12", [], False),
    # v4 (ítem 253 b de cit_sanmiguel): los rodeos que dejó la revisión de la REVISION 530
    ("git push origin \\\nHEAD:dev", "loop/12", ["dev"], True),
    ("git submodule foreach 'git push origin HEAD:dev'", "loop/12", ["dev"], True),
    ("git submodule --quiet foreach --recursive 'git push'", "loop/12", [], True),
    ("git submodule foreach 'git push origin HEAD:loop/9'", "loop/12", ["dev"], False),
    ("git submodule foreach 'git status'", "loop/12", [], False),
    ("GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=alias.p GIT_CONFIG_VALUE_0='push -f' git p", "loop/12", [], True),
    ("export GIT_CONFIG_PARAMETERS=\"'push.default=matching'\"; git push", "loop/12", [], True),
    ("GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=user.name GIT_CONFIG_VALUE_0=bot git commit -m x", "loop/12", [], False),
    ("git --config-env=alias.p=VAR p origin x", "loop/12", [], True),
    ("git --config-env remote.origin.push=VAR push", "loop/12", [], True),
    ("git --config-env=user.name=VAR commit -m x", "loop/12", [], False),
    ("git push origin HEAD:{master,x}", "loop/12", [], True),
    ("git push origin HEAD:{a..z}", "loop/12", [], True),
    ("git push origin HEAD:{loop/1,loop/2}", "loop/12", [], False),
    ("git push origin HEAD@{0}:loop/12", "loop/12", [], False),
    ("g=git; $g push origin HEAD:main", "loop/12", [], True),
    ("$(echo git) push origin x", "loop/12", [], True),
    ("timeout 60 $g push origin x", "loop/12", [], True),
    ("git push -uo ci.skip origin", "master", [], True),
    ("git push -uoci.skip origin loop/12", "loop/12", [], False),
    ("git push -o force origin loop/12", "loop/12", [], False),
    # v4 (ítem 253 c): falsos positivos que salían con 2
    ("cat <<'EOF' > nota.md\ngit push --force origin x\nEOF", "loop/12", [], False),
    ("cat <<-FIN\n\tgit push -f\n\tFIN", "loop/12", [], False),
    ("git commit -m \"$(cat <<'EOF'\nCita `git push -f` y git push origin main\nEOF\n)\"", "loop/12", [], False),
    ("cat <<'EOF' > nota.md\ntexto\nEOF\ngit push origin main", "loop/12", [], True),
    ("bash <<'EOF'\ngit push --force origin x\nEOF", "loop/12", [], True),
    ("cat <<'EOF' | sh\ngit push origin main\nEOF", "loop/12", [], True),
    ("source /dev/stdin <<'EOF'\ngit push origin main\nEOF", "loop/12", [], True),
    ("$SHELL <<'EOF'\ngit push origin main\nEOF", "loop/12", [], True),
    ("cat <<EOF\n`git push -f origin x`\nEOF", "loop/12", [], True),
    ("git commit -m \"a << b\"\ngit push origin main", "loop/12", [], True),
    ("git commit -m 'cita `git push -f`'", "loop/12", [], False),
    ("gh pr create --body 'el rodeo `g=git; $g push`'", "loop/12", [], False),
    ("git commit -m \"corre `git push -f origin x`\"", "loop/12", [], True),
    ("git push origin loop/12 # después, a main", "loop/12", [], False),
    ("# git push origin main\ngit status", "loop/12", [], False),
    ("echo a#b; git push origin main", "loop/12", [], True),
    ("git config --get remote.origin.push", "loop/12", [], False),
    ("git config get alias.publicar", "loop/12", [], False),
    # v4, de la revisión de OMC de la iteración 555: lo que la primera versión de `preparar` abría
    ("cat <<EOF\n$(git push origin main)\nEOF", "loop/12", [], True),
    ("gh pr create --body \"$(cat <<EOF\nresumen $(git push origin main)\nEOF\n)\"", "loop/12", [], True),
    ("git commit -m \"usa << EOF\"\ngit push origin main\nEOF", "loop/12", [], True),
    ("echo $((1<<EOF))\ngit push origin main\nEOF", "loop/12", [], True),
    ("cat <<<EOF\ngit push origin main\nEOF", "loop/12", [], True),
    ("echo a\\ #; git push origin main", "loop/12", [], True),
    ("sh -c sh <<EOF\ngit push origin main\nEOF", "loop/12", [], True),
    ("sudo -u $USER git commit --no-verify -m x", "loop/12", [], True),
    ("sudo -u $U rm -rf /", "loop/12", [], True),
    ("git submodule foreach 'git push origin HEAD'", "loop/12", [], True),
    ("git submodule foreach 'cd /tmp && git push'", "loop/12", [], True),
    ("{git,push} origin main", "loop/12", [], True),
    ("x=push; git $x origin main", "loop/12", [], True),
    ("g(){ git \"$@\"; }; g push origin main", "loop/12", [], True),
    ("bash -c 'bash -c \"bash -c \\\"bash -c git\\\"\"'", "loop/12", [], True),
    ("git commit -m \"$(cat <<'EOF'\nCita $(git push origin main)\nEOF\n)\"", "loop/12", [], False),
    ("git commit -m \"GIT_CONFIG_KEY_0=alias.p\"", "loop/12", [], False),
    ("sudo -u $USER git status", "loop/12", [], False),
    ("echo $((2<<3)); cat <<< 'hola'", "loop/12", [], False),
    ("cat <<EOF > nota.md\nhola $(date)\nEOF", "loop/12", [], False),
    # v5 (revisión del release del 2026-11-10): la rama que deja el mismo comando
    ("git switch master && git push", "loop/12", [], True),
    ("git checkout dev && git merge --ff-only loop/12 && git push", "loop/12", ["dev"], True),
    ("git checkout master && git push origin HEAD", "loop/12", [], True),
    ("git -C ../x checkout master && git -C ../x push", "loop/12", [], True),
    ("bash -c 'git switch master' && git push", "loop/12", [], True),
    ("git checkout -B master origin/master && git push", "loop/12", [], True),
    ("git switch -c loop/13 origin/dev && git push", "loop/12", [], False),
    ("git checkout -b loop/13 && git push -u origin loop/13", "loop/12", [], False),
    ("git switch master && git switch loop/12 && git push", "loop/12", [], False),
    ("git switch --detach origin/master && git push", "loop/12", [], False),
    ("git checkout - && git push", "loop/12", [], True),
    ("git checkout @{-1} && git push origin HEAD", "loop/12", [], True),
    ("git checkout master -- README.md && git push", "loop/12", [], False),
    ("git checkout -- README.md && git push", "loop/12", [], False),
    ("git checkout README.md && git push", "loop/12", [], False),
    ("git rebase origin/dev master && git push", "loop/12", [], True),
    ("git rebase origin/dev && git push", "loop/12", [], False),
    ("git rebase --continue && git push", "loop/12", [], True),
    ("git rebase --continue && git push --force-with-lease origin loop/12", "loop/12", [], False),
    ("git bisect reset && git push", "loop/12", [], True),
    ("cd - && git push", "loop/12", [], True),
    ("cd \"$REPO\" && git push", "loop/12", [], True),
    ("cd \"$REPO\" && git push -u origin loop/12", "loop/12", [], False),
    ("popd && git push", "loop/12", [], True),
    ("pushd ../no-existe-guardia && git switch master && popd && git push", "loop/12", [], False),
    ("pushd ../no-existe-guardia && git switch master && git push", "loop/12", [], True),
    # v5: la continuación de línea, ya cerrada en v4 (ítem 253 b), con los casos de la revisión
    ("git push \\\n  --force origin loop/12", "loop/12", [], True),
    ("git push origin \\\n  master", "loop/12", [], True),
    # v5: la sustitución de procesos, que shlex juntaba en `<(`
    ("cat <(git push -f origin x)", "loop/12", [], True),
    ("diff <(git push origin master) /dev/null", "loop/12", [], True),
    ("tee >(git push origin main) </dev/null", "loop/12", [], True),
    ("(git push)>registro.txt", "master", [], True),
    ("diff <(git log -1) <(git log -2)", "loop/12", [], False),
    # v5: `-S` y `-u` de `git commit` llevan el valor pegado
    ("git commit -S -n -m x", "loop/12", [], True),
    ("git commit -S -nm x", "loop/12", [], True),
    ("git commit -uno -m arreglo", "loop/12", [], False),
    ("git commit -Sclave -m x", "loop/12", [], False),
    # v5: vaciar el home con un comodín
    ("rm -rf ~/*", "loop/12", [], True),
    ("rm -rf \"$HOME\"/*", "loop/12", [], True),
    ("rm -rf ~/.*", "loop/12", [], True),
    ("rm -rf /.*", "loop/12", [], True),
    ("rm -rf ~/proyecto/build", "loop/12", [], False),
]

CASOS_MCP = [
    ({"tool_name": "mcp__github__push_files", "tool_input": {"branch": "master"}}, [], True),
    ({"tool_name": "mcp__github__create_or_update_file", "tool_input": {"branch": "loop/9"}}, [], False),
    ({"tool_name": "mcp__github__delete_file", "tool_input": {"branch": "dev"}}, ["dev"], True),
    ({"tool_name": "Read", "tool_input": {"file_path": "/etc/passwd"}}, [], False),
]


def probar() -> int:
    fallas = 0
    for comando, rama, extra, bloquea in CASOS:
        os.environ["GUARDIA_RAMA_ACTUAL"] = rama
        evento = {"tool_name": "Bash", "tool_input": {"command": comando}, "cwd": "."}
        motivo = revisar(evento, {"ramas_protegidas": extra})
        if bool(motivo) != bloquea:
            fallas += 1
            print(f"FALLA: {comando!r} (rama {rama}, extra {extra}) → "
                  f"{'bloquea' if motivo else 'deja pasar'}; se esperaba "
                  f"{'bloquear' if bloquea else 'dejar pasar'}")
    for evento, extra, bloquea in CASOS_MCP:
        motivo = revisar(evento, {"ramas_protegidas": extra})
        if bool(motivo) != bloquea:
            fallas += 1
            print(f"FALLA MCP: {evento} → {'bloquea' if motivo else 'deja pasar'}")
    remoto = os.environ.get("CLAUDE_CODE_REMOTE")
    evento = {"tool_name": "Bash", "tool_input": {"command": "git push origin main"}, "cwd": "."}
    for valor, bloquea in (("true", True), ("", False)):
        os.environ["CLAUDE_CODE_REMOTE"] = valor
        if bool(revisar(evento, {"solo_en_la_nube": True})) != bloquea:
            fallas += 1
            print(f"FALLA solo_en_la_nube con CLAUDE_CODE_REMOTE={valor!r}")
    if remoto is None:
        os.environ.pop("CLAUDE_CODE_REMOTE", None)
    else:
        os.environ["CLAUDE_CODE_REMOTE"] = remoto
    os.environ.pop("GUARDIA_RAMA_ACTUAL", None)
    total = len(CASOS) + len(CASOS_MCP) + 2
    print(f"guardia v{VERSION}: {total - fallas}/{total} casos bien")
    return 1 if fallas else 0


def main(argv: list[str]) -> int:
    if "--probar" in argv:
        return probar()
    try:
        evento = json.load(sys.stdin)
    except ValueError:
        return 0  # sin JSON no hay nada que revisar; la guardia no rompe la sesión
    if not isinstance(evento, dict):
        return 0
    try:
        config = cargar_config(os.path.dirname(os.path.abspath(__file__)))
        motivo = revisar(evento, config)
    except Exception as e:  # noqa: BLE001 — un error propio no puede trabar todas las herramientas
        # Falla abierta y lo dice: con exit 2 cualquier bug de la guardia frenaría todo Bash.
        print(f"guardia del loop: error interno ({type(e).__name__}: {e}); se deja pasar sin revisar",
              file=sys.stderr)
        return 0
    if not motivo:
        return 0
    anotar(evento, motivo)
    print(f"guardia del loop: bloqueado — {motivo}. Si de verdad hace falta, lo hace una "
          "persona; el loop sigue por el camino de su protocolo.", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
