/* GraphBranch — el mapa del cambio: qué partes del sistema mueve una rama, sin leerla línea por línea. La idea es la de
   Projections, de GitHub Next (https://github.com/githubnext/projections): un extractor saca los hechos de cada archivo
   antes y después, un comparador dice cuáles cambiaron y un dibujante los muestra. Aquí corre todo en el navegador, sin
   dependencias y siempre igual con los mismos archivos: no ejecuta nada del repo, solo lee su texto.

   Los extractores reconocen formas comunes y no son compiladores: lo que no entienden, no lo inventan. Lo que se ve:
     modules  los imports relativos entre archivos de JavaScript y TypeScript
     api      lo que exporta un archivo de JavaScript o TypeScript, y las funciones y clases públicas de Python
     db       las tablas y columnas de SQL (con sus migraciones) y de Prisma
     ci       los trabajos de GitHub Actions y de cuáles depende cada uno
     deps     package.json y requirements*.txt; con el grafo de dependencias de GitHub, los demás manifiestos y las vulnerabilidades
   Todo texto que viene del repo pasa por `esc` antes de llegar a la página. */
(function (GB) {
  'use strict';

  const AREAS = ['modules', 'api', 'db', 'ci', 'deps'];
  const MAX_TEXT = 512 * 1024; // un archivo más grande que esto no se lee
  const MAX_NODES = 40; // un grafo con más nodos no se entiende: queda su lista
  const MAX_ROWS = 60; // filas que se ven por sección
  const PARALLEL = 4;

  /* ---------- qué mira cada archivo ---------- */

  const SCRIPT = /\.(?:[cm]?[jt]s|[jt]sx)$/i;
  const SKIP = /(?:^|\/)(?:node_modules|vendor|third_party|dist|build|out|coverage|locales?|translations)\/|\.min\.js$/i;
  const TESTS = /(?:^|\/)(?:tests?|__tests__|e2e|spec)\/|\.(?:test|spec)\.\w+$|(?:^|\/)(?:test_[^/]*|[^/]*_test|conftest)\.py$/i;

  /** Las áreas que se leen de una ruta, o [] si el mapa no la entiende. */
  function areasOf(path) {
    const p = String(path || '');
    if (SKIP.test(p)) return [];
    if (/^\.github\/workflows\/[^/]+\.ya?ml$/i.test(p)) return ['ci'];
    if (/(?:^|\/)package\.json$/.test(p) || /(?:^|\/)requirements[^/]*\.txt$/i.test(p)) return ['deps'];
    if (/\.prisma$/i.test(p) || (/\.sql$/i.test(p) && !/(?:^|[._/-])down\.sql$/i.test(p))) return ['db'];
    if (SCRIPT.test(p)) return TESTS.test(p) ? ['modules'] : ['modules', 'api'];
    if (/\.py$/i.test(p) && !TESTS.test(p)) return ['api'];
    return [];
  }

  /* ---------- leer texto ---------- */

  const squash = (s) => String(s).replace(/\s+/g, ' ').trim();
  const OPEN = { '(': ')', '[': ']', '{': '}' };
  const CLOSE = new Set([')', ']', '}']);

  /* Buscar un cierre que no está llega hasta el final del archivo, y un archivo puede tener miles de esos: cada archivo tiene
     un tope de caracteres que mirar. Uno de verdad gasta unas pocas veces su largo; al que lo agota se lo da por no leído. */
  const FUEL = 8e6;
  let fuel = FUEL;
  const burn = (n) => {
    if ((fuel -= n) < 0) throw new Error('archivo demasiado enredado para el mapa');
  };

  /** Donde termina lo que empieza con un texto entre comillas en `i` (la posición de después de la comilla que cierra). */
  function pastString(src, i) {
    const q = src[i];
    for (let j = i + 1; j < src.length; j++) {
      burn(1);
      if (src[j] === '\\') j++;
      else if (src[j] === q) return j + 1;
      else if (src[j] === '\n' && q !== '`') return j; // sin cerrar: no se come el resto del archivo
    }
    return src.length;
  }

  /** El código sin comentarios, con sus textos entre comillas intactos. */
  function bare(src) {
    let out = '';
    for (let i = 0; i < src.length; ) {
      const ch = src[i];
      if (ch === '"' || ch === "'" || ch === '`') {
        const end = pastString(src, i);
        out += src.slice(i, end);
        i = Math.max(end, i + 1);
      } else if (ch === '/' && src[i + 1] === '/') {
        while (i < src.length && src[i] !== '\n') i++;
      } else if (ch === '/' && src[i + 1] === '*') {
        const end = src.indexOf('*/', i + 2);
        const stop = end < 0 ? src.length : end + 2;
        out += src.slice(i, stop).replace(/[^\n]+/g, ' '); // las líneas se conservan
        i = stop;
      } else {
        out += ch;
        i++;
      }
    }
    return out;
  }

  /** La posición de después del paréntesis, corchete o llave que cierra el de `i`. */
  function pastGroup(src, i) {
    let depth = 0;
    for (let j = i; j < src.length; j++) {
      burn(1);
      const ch = src[j];
      if (ch === '"' || ch === "'" || ch === '`') j = Math.max(pastString(src, j) - 1, j);
      else if (OPEN[ch]) depth++;
      else if (CLOSE.has(ch) && --depth === 0) return j + 1;
    }
    return src.length;
  }

  /** Desde `i` hasta el primer carácter de `stops` que no esté dentro de un grupo ni de un texto. */
  function until(src, i, stops) {
    let j = i;
    while (j < src.length) {
      burn(1);
      const ch = src[j];
      if (stops.includes(ch)) break;
      if (ch === '"' || ch === "'" || ch === '`') j = Math.max(pastString(src, j), j + 1);
      else if (OPEN[ch]) j = pastGroup(src, j);
      else j++;
    }
    return j;
  }

  /** Las partes de una lista separada por comas, sin cortar dentro de un grupo. */
  function parts(src) {
    const out = [];
    for (let i = 0; i <= src.length; ) {
      const j = until(src, i, ',');
      const s = squash(src.slice(i, j));
      if (s) out.push(s);
      i = j + 1;
    }
    return out;
  }

  /* ---------- extractores: cada uno da hechos [{ id, label, sig }] ---------- */

  /** El tipo que sigue a los dos puntos en `i`; un tipo que es un objeto (`: { a: 1 } {`) no se confunde con el cuerpo.
      Con `fn`, lo que devuelve un `function`: ahí un `=>` es parte del tipo, y no la flecha de la función. */
  function typeAfter(src, i, fn = false) {
    const [from, end] = typeSpan(src, i, fn);
    return end > from ? ': ' + squash(src.slice(from, end)) : '';
  }

  /** Dónde empieza y dónde termina ese tipo; sin tipo, `[i, i]`. */
  function typeSpan(src, i, fn) {
    const m = /^\s*:\s*/.exec(src.slice(i, i + 200));
    if (!m) return [i, i];
    const from = i + m[0].length;
    const start = src[from] === '{' ? pastGroup(src, from) : from;
    let end = until(src, start, '{;=\n');
    for (;;) {
      if (fn && src.startsWith('=>', end)) end = until(src, end + 2, '{;=\n');
      else if ((src[end] === '{' || src[end] === '\n') && /[<,|&]\s*$/.test(src.slice(Math.max(from, end - 20), end))) end = until(src, src[end] === '{' ? pastGroup(src, end) : end + 1, '{;=\n'); // Promise<{ a: 1 }>
      else break;
    }
    return [from, end];
  }

  /** Los parámetros y lo que devuelve una función cuyo nombre termina en `i`. */
  function callable(src, i, fn = false) {
    const open = until(src, i, '(');
    if (open >= src.length) return '()';
    const end = pastGroup(src, open);
    return squash(src.slice(open, end)).replace(/\( /g, '(').replace(/,? \)/g, ')') + typeAfter(src, end, fn);
  }

  /** Si la función cuyo nombre termina en `i` no trae cuerpo: es una de las firmas de una sobrecargada. */
  function bodyless(src, i) {
    const open = until(src, i, '(');
    if (open >= src.length) return false;
    const [, end] = typeSpan(src, pastGroup(src, open), true);
    return !/^\s*\{/.test(src.slice(end, end + 200));
  }

  /** Donde termina un `type` que empieza en `i`: en su `;` o, sin él, en la línea que ya no sigue a la siguiente. */
  function pastType(src, i) {
    let j = i;
    for (;;) {
      j = until(src, j, ';\n');
      if (src[j] !== '\n') return j;
      const end = j;
      while (j < src.length && /\s/.test(src[j])) burn(1), j++;
      const open = /(?:=>|[=|&?:,<]|\b(?:extends|keyof|typeof|infer))\s*$/.test(src.slice(Math.max(i, end - 20), end)) || end === i;
      if (!open && !/^(?:[|&?:=]|extends\b)/.test(src.slice(j, j + 8))) return end;
    }
  }

  /** Los miembros de una interfaz o un enum, iguales aunque cambie cómo están separados. */
  const tidy = (s) => squash(s.replace(/[;,]?[ \t\r]{0,200}\n\s*/g, '; ')).replace(/\{[\s;]*/g, '{ ').replace(/[\s;,]{0,200}\}/g, ' }');

  /* `sig` null: se exporta, pero su firma no se ve desde ahí (`export { a }`); eso no es un cambio de firma */
  function scriptExports(text) {
    const src = bare(text);
    const out = new Map();
    const put = (name, sig = '') => name && out.set(name, { id: name, label: name, sig: squash(sig) || null });
    const overloads = new Map(); // las firmas sin cuerpo de una función sobrecargada: son las que ve quien la usa, y no la del cuerpo
    for (const m of src.matchAll(/^[ \t]*export\s+(default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(function\s*\*?|class|interface|type|enum|const\s+enum|const|let|var)(?=[\s{([])\s*([\w$]*)/gm)) {
      const kind = m[2].replace(/\s+/g, ' ');
      const name = m[1] ? 'default' : m[3];
      const at = m.index + m[0].length;
      if (/^function/.test(kind)) {
        const sig = callable(src, at, true);
        if (!bodyless(src, at)) {
          if (!overloads.has(name)) put(name, sig);
        } else if (overloads.has(name)) overloads.get(name).push(sig);
        else put(name, sig), overloads.set(name, [sig]);
      }
      else if (kind === 'class') put(name, 'class ' + src.slice(at, until(src, at, '{')));
      else if (kind === 'interface' || /enum$/.test(kind)) {
        const open = until(src, at, '{');
        put(name, `${kind} ${tidy(src.slice(at, pastGroup(src, open)))}`);
      } else if (kind === 'type') put(name, 'type ' + src.slice(at, pastType(src, at)));
      else if (!name) {
        // export const { a, b: c } = …
        const open = src.slice(at).search(/\S/) + at;
        if (OPEN[src[open]]) for (const p of parts(src.slice(open + 1, pastGroup(src, open) - 1))) put(/([\w$]{1,200}) ?$/.exec(p.replace(/=.*$/, ''))?.[1]);
      } else {
        const type = typeAfter(src, at);
        const eq = until(src, at, '=;\n');
        const arrow = src[eq] === '=' && /^=\s*(?:async\s*)?(?:<[^>\n]*>\s*)?\(/.exec(src.slice(eq, eq + 200));
        let sig = type;
        if (arrow && !type) {
          const open = eq + arrow[0].length - 1;
          const end = pastGroup(src, open);
          const after = until(src, end, '=;\n{');
          if (/^\s*(?::[^=]*)?=>/.test(src.slice(end, after + 2)) || src[end] === ':') sig = callable(src, open);
        } else if (src[eq] === '=' && /^=\s*(?:async\s+)?function\b/.test(src.slice(eq, eq + 60))) sig = callable(src, eq + 1, true);
        put(name, sig);
      }
    }
    for (const [name, sigs] of overloads) put(name, sigs.join('; ')); // al final y de una vez: un archivo generado puede traer miles
    for (const m of src.matchAll(/^[ \t]*export\s+default\s+(?!(?:async\s+)?function\b|(?:abstract\s+)?class\b|interface\b)([\w$]+)?/gm)) put('default', m[1] || '');
    for (const m of src.matchAll(/^[ \t]*export\s+(?:type\s+)?\{([^}]{0,5000})\}/gm)) for (const p of parts(m[1])) put(/([\w$]{1,200})$/.exec(p)?.[1]);
    for (const m of src.matchAll(/^[ \t]*export\s+\*\s*(?:as\s+([\w$]+)\s*)?from\s*['"]([^'"\n]+)['"]/gm)) put(m[1] || `* (${m[2]})`);
    for (const m of src.matchAll(/^[ \t]*(?:module\.)?exports\.([\w$]+)\s*=(?!=)/gm)) put(m[1]);
    // module.exports = { a, b: c, d() {} }
    for (const m of src.matchAll(/^[ \t]*module\.exports\s*=\s*\{/gm)) {
      const open = m.index + m[0].length - 1;
      for (const p of parts(src.slice(open + 1, pastGroup(src, open) - 1))) put(/^(?:async\s+)?([\w$]+)/.exec(p)?.[1]);
    }
    return [...out.values()];
  }

  function pythonExports(text) {
    // sin los textos de tres comillas (la documentación puede traer ejemplos de código)
    const src = text.replace(/("""|''')[\s\S]*?\1/g, '""').replace(/^[ \t]*#.*$/gm, '');
    const out = new Map();
    for (const m of src.matchAll(/^(?:async[ \t]+)?(def|class)[ \t]+([A-Za-z]\w*)/gm)) {
      const at = m.index + m[0].length;
      const end = until(src, at, ':\n');
      out.set(m[2], { id: m[2], label: m[2], sig: (m[1] === 'class' ? 'class' : '') + squash(src.slice(at, end)).replace(/\( /g, '(').replace(/,? \)/g, ')') });
    }
    return [...out.values()];
  }

  /** Los módulos relativos que importa un archivo, como se escribieron. */
  function importsOf(text) {
    const src = bare(text);
    const out = new Set();
    const FORMS = [/^[ \t]*(?:import|export)\b[^'"`;]{0,4000}?\bfrom\s*['"](\.[^'"\n]*)['"]/gm, /^[ \t]*import\s*['"](\.[^'"\n]*)['"]/gm, /\b(?:import|require)\s*\(\s*['"](\.[^'"\n]*)['"]\s*\)/g];
    for (const re of FORMS) for (const m of src.matchAll(re)) out.add(m[1]);
    return [...out];
  }

  /** Un módulo por su ruta, sin extensión ni `/index`: './a', './a.js' y './a/index.ts' son el mismo. */
  const moduleKey = (path) => path.replace(/\.(?:d\.ts|[cm]?[jt]s|[jt]sx)$/i, '').replace(/\/index$/, '') || path;
  function resolve(from, spec) {
    const out = from.split('/').slice(0, -1);
    for (const seg of spec.replace(/[?#].*$/, '').split('/')) {
      if (seg === '..') {
        if (!out.length) return null; // sale del repo
        out.pop();
      } else if (seg && seg !== '.') out.push(seg);
    }
    return out.length ? moduleKey(out.join('/')) : null;
  }

  const ident = (s) => String(s).replace(/["`[\]]/g, '');
  const NAME = '((?:["`\\[]?[\\w$]+["`\\]]?\\.)?["`\\[]?[\\w$]+["`\\]]?)';
  /* `key`, `index` y `value` también son nombres de columna: `key text` lo es, y `KEY por_fecha (fecha)` es un índice */
  const NOT_COLUMN = /^(?:(?:primary|foreign)\s+key\b|constraint\b|unique\s*(?:\(|(?:key|index)\b)|check\s*\(|(?:key|index)\s*(?:[^\s(]+\s*)?\((?!\s*\d)|exclude\s*(?:using\b|\()|(?:fulltext|spatial)\s+(?:key|index)\b|like\s|period\s+for\b)/i;
  /* goose, sql-migrate y dbmate guardan en el mismo archivo cómo deshacer la migración: de ahí en adelante no se lee */
  const UNDO = /^[ \t]*--[ \t]*(?:\+\w+[ \t]+down|migrate:down)\b/im;

  /** Las tablas de un SQL y lo que una migración les hace: { tables: Map(tabla → Map(columna → tipo)), ops }. */
  function sqlTables(text) {
    const undo = text.search(UNDO);
    const src = bare((undo < 0 ? text : text.slice(0, undo)).replace(/'(?:[^'\n]|'')*'|\/\*(?:[\s\S]*?\*\/|[\s\S]*$)|--[^\n]*/g, (m) => (m[0] === '-' ? '' : m)));
    const tables = new Map();
    const ops = [];
    for (let i = 0; i < src.length; ) {
      const end = until(src, i, ';');
      const st = src.slice(i, end).trim();
      i = end + 1;
      let m = new RegExp(`^create\\s+(?:(?:global|local|temp|temporary|unlogged)\\s+)*table\\s+(?:if\\s+not\\s+exists\\s+)?${NAME}\\s*\\(`, 'i').exec(st);
      if (m) {
        const cols = new Map();
        for (const c of parts(st.slice(m[0].length, pastGroup(st, m[0].length - 1) - 1))) {
          if (NOT_COLUMN.test(c)) continue;
          const [name, ...type] = c.split(' ');
          cols.set(ident(name), type.join(' '));
        }
        tables.set(ident(m[1]), cols);
        continue;
      }
      m = new RegExp(`^drop\\s+table\\s+(?:if\\s+exists\\s+)?${NAME}`, 'i').exec(st);
      if (m) {
        ops.push({ status: 'removed', label: ident(m[1]), sig: '' });
        continue;
      }
      m = new RegExp(`^alter\\s+table\\s+(?:if\\s+exists\\s+)?(?:only\\s+)?${NAME}\\s+`, 'i').exec(st);
      if (!m) continue;
      const table = ident(m[1]);
      for (const act of parts(st.slice(m[0].length))) {
        const a = /^(add|drop|alter|modify|change|rename)\s+(column\s+)?(?:if\s+(?:not\s+)?exists\s+)?(\S+)\s*(.*)$/i.exec(act);
        if (!a) continue;
        const verb = a[1].toLowerCase();
        if (verb === 'rename' && /^to$/i.test(a[3])) ops.push({ status: 'modified', label: table, sig: `→ ${ident(a[4])}` });
        else if (!a[2] && (NOT_COLUMN.test(`${a[3]} ${a[4]}`) || (verb !== 'add' && /^(?:index|key|check|constraint)$/i.test(a[3]) && a[4]))) continue; // una restricción o un índice, no una columna
        else ops.push({ status: verb === 'add' ? 'added' : verb === 'drop' ? 'removed' : 'modified', label: `${table}.${ident(a[3])}`, sig: verb === 'rename' ? `→ ${ident(a[4].replace(/^to\s+/i, ''))}` : verb === 'drop' ? '' : a[4] });
      }
    }
    return { tables, ops };
  }

  function prismaTables(text) {
    const src = bare(text);
    const tables = new Map();
    for (const m of src.matchAll(/^[ \t]*model\s+(\w+)\s*\{/gm)) {
      const open = m.index + m[0].length - 1;
      const cols = new Map();
      for (const line of src.slice(open + 1, pastGroup(src, open) - 1).split('\n')) {
        const c = /^\s*(\w+)\s+(\S.*)$/.exec(line);
        if (c) cols.set(c[1], squash(c[2]));
      }
      tables.set(m[1], cols);
    }
    return { tables, ops: [] };
  }

  /** Los trabajos de un workflow: [{ id, needs, sig }]. Lee la sangría que usa GitHub Actions, no todo YAML. */
  function workflowJobs(text) {
    const lines = String(text)
      .split(/\r?\n/)
      .map((l) => l.replace(/(^|\s)#.*$/, '').trimEnd())
      .filter((l) => l.trim());
    const start = lines.findIndex((l) => /^["']?jobs["']?:\s*$/.test(l));
    if (start < 0) return [];
    const depth = (l) => l.length - l.trimStart().length;
    const jobs = [];
    let at = 0;
    for (const l of lines.slice(start + 1)) {
      const d = depth(l);
      if (!d) break;
      at ||= d;
      const head = d === at && /^\s*["']?([\w-]+)["']?:/.exec(l);
      if (head) jobs.push({ id: head[1], body: [] });
      else jobs.at(-1)?.body.push(l);
    }
    return jobs.map(({ id, body }) => {
      const own = body.length ? depth(body[0]) : 0;
      const i = body.findIndex((l) => depth(l) === own && /^\s*needs:/.test(l));
      let list = '';
      if (i >= 0) {
        list = body[i].replace(/^\s*needs:/, '');
        for (let j = i + 1; j < body.length && (/^\s*-\s/.test(body[j]) || (list.includes('[') && !list.includes(']'))); j++) list += ' ' + body[j].replace(/^\s*-\s/, ' ');
      }
      return { id, needs: list.match(/[\w-]+/g) || [], sig: body.map(squash).join('\n') };
    });
  }

  function dependencies(path, text) {
    if (/\.txt$/i.test(path)) {
      const out = new Map(); // un paquete puede ir en varias líneas, cada una con su condición: cuentan todas
      for (const l of text.split(/\r?\n/)) {
        const m = /^\s*([A-Za-z0-9][\w.-]*)(?:\[[^\]]*\])?\s*([^#;]*)/.exec(l);
        if (!m) continue;
        const id = m[1].toLowerCase().replace(/[-_.]+/g, '-'); // para pip, `Foo_Bar` y `foo-bar` son el mismo (PEP 503)
        const had = out.get(id);
        out.set(id, { id, label: m[1], sig: (had ? `${had.sig} | ` : '') + squash(m[2]) });
      }
      return [...out.values()];
    }
    const pkg = JSON.parse(text);
    const out = new Map();
    for (const k of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'])
      for (const [name, v] of Object.entries(pkg?.[k] && typeof pkg[k] === 'object' ? pkg[k] : {})) out.set(name, [...(out.get(name) || []), [k, String(v)]]);
    // en dos listas con versiones distintas (react en `peerDependencies` y en `devDependencies`), cada una con su nombre
    return [...out].map(([name, in_]) => ({ id: name, label: name, sig: in_.every(([, v]) => v === in_[0][1]) ? in_[0][1] : in_.map(([k, v]) => `${k} ${v}`).join(', ') }));
  }

  /** El nombre de un paquete para comparar. Solo en los manifiestos de Python `Foo_Bar` y `foo-bar` son el mismo; en npm, `object-assign` y
      `object.assign` son dos. */
  const PYTHON = /(?:\.txt|(?:^|\/)(?:pyproject\.toml|(?:poetry|uv|pdm)\.lock|Pipfile(?:\.lock)?|setup\.(?:py|cfg)))$/i;
  const depId = (name, manifest) => (PYTHON.test(manifest) ? String(name).toLowerCase().replace(/[-_.]+/g, '-') : String(name));
  /** Suma a los grupos de `dependencies` (uno por manifiesto que el mapa leyó) lo que dijo el servicio, `known`: [{ status: 'added' o 'removed',
      manifest, name, version, vulns: [{ severity, summary, url }] }]. Un manifiesto que el mapa ya leyó se queda como está (sabe de rangos y de
      `peerDependencies`) y gana las vulnerabilidades; los demás (`go.mod`, `pom.xml`, los de bloqueo, o uno de
      `unread`, que no se pudo leer) son grupos nuevos. Lo vulnerable va primero. */
  function withKnown(groups, known, unread) {
    const by = new Map(); // manifiesto → paquete → { label, before: Set, after: Set, vulns }
    for (const d of known) {
      if (!by.has(d.manifest)) by.set(d.manifest, new Map());
      const pkgs = by.get(d.manifest);
      const id = depId(d.name, d.manifest);
      if (!pkgs.has(id)) pkgs.set(id, { label: d.name, before: new Set(), after: new Set(), vulns: [] });
      const p = pkgs.get(id);
      p[d.status === 'added' ? 'after' : 'before'].add(d.version || '?');
      for (const v of (d.status === 'added' && d.vulns) || []) if (!p.vulns.some((x) => x.url === v.url && x.summary === v.summary)) p.vulns.push(v);
    }
    const text = (set) => [...set].sort().join(', ');
    const all = groups.filter((g) => !(unread.has(g.title) && by.has(g.title)));
    for (const [title, pkgs] of by) {
      const own = all.find((g) => g.title === title);
      if (own) for (const r of own.rows) r.vulns = r.status === 'removed' ? [] : pkgs.get(depId(r.label, title))?.vulns || [];
      else
        all.push({
          title,
          rows: [...pkgs.values()]
            .map((p) => ({ status: !p.before.size ? 'added' : !p.after.size ? 'removed' : 'modified', label: p.label, before: text(p.before), after: text(p.after), vulns: p.vulns }))
            .filter((r) => r.before !== r.after),
        });
    }
    for (const g of all) g.rows.sort((a, b) => !!b.vulns?.length - !!a.vulns?.length);
    return all;
  }

  /* ---------- comparador ---------- */

  /** Dos listas de hechos → las filas que cambiaron: [{ status, label, before, after }]. */
  function compare(before, after) {
    const a = new Map(before.map((x) => [x.id, x]));
    const b = new Map(after.map((x) => [x.id, x]));
    const out = [];
    for (const [id, x] of a) {
      const y = b.get(id);
      if (!y) out.push({ status: 'removed', label: x.label, before: x.sig || '', after: '' });
      else if (x.sig !== y.sig && x.sig != null && y.sig != null) out.push({ status: 'modified', label: y.label, before: x.sig, after: y.sig });
    }
    for (const [id, y] of b) if (!a.has(id)) out.push({ status: 'added', label: y.label, before: '', after: y.sig || '' });
    return out;
  }

  /** Lo quitado o cambiado de lo que otros usan: puede romper a quien lo usa. */
  const breaking = (area, row) => (area === 'api' && row.status !== 'added') || (area === 'db' && row.status === 'removed');

  /** Un grafo de antes y uno de después ({ nodes: Map(id → { label, sig }), edges: Set('a\nb') }) → sus nodos y sus flechas con su estado. */
  function compareGraph(a, b) {
    const state = (inA, inB, same) => (!inA ? 'added' : !inB ? 'removed' : same ? 'same' : 'modified');
    const nodes = [...new Set([...a.nodes.keys(), ...b.nodes.keys()])].map((id) => {
      const x = a.nodes.get(id);
      const y = b.nodes.get(id);
      return { id, label: (y || x).label, status: state(x, y, x?.sig === y?.sig) };
    });
    const edges = [...new Set([...a.edges, ...b.edges])].map((k) => {
      const [from, to] = k.split('\n');
      return { from, to, status: state(a.edges.has(k), b.edges.has(k), true) };
    });
    return { nodes, edges };
  }

  /* ---------- armar el mapa ---------- */

  /* las pruebas, al final: si el tope deja algo afuera, que sean ellas */
  const RANK = { db: 0, ci: 1, deps: 2, modules: 3, api: 3 };

  /** Lee los archivos que cambiaron y arma el mapa. `change`: { files: [{ path, from, status }], from, to, truncated, deps } (`deps`: lo que
      el servicio sabe de las dependencias, como lo pide `withKnown`; sin él, solo lo que se lee de los archivos);
      `read(ref, path)` da { text } (o { missing }, { binary }, { tooLarge }). Se leen hasta `max` archivos, dos consultas
      cada uno: mientras `wanted()` diga que alguien lo espera; primero los de base de datos, CI y dependencias, y al final las pruebas. Devuelve { sections, total, known, read, partial }. */
  async function build(change, read, { max = 40, wanted = () => true } = {}) {
    const known = change.files.map((f) => ({ ...f, areas: areasOf(f.path).length ? areasOf(f.path) : areasOf(f.from) })).filter((f) => f.areas.length);
    const rank = (f) => (TESTS.test(f.path) ? 4 : RANK[f.areas[0]]);
    known.sort((x, y) => rank(x) - rank(y)); // `sort` es estable: dentro de un área, el orden del servicio
    const todo = known.slice(0, max);
    const done = [];
    let failed = null;
    const side = async (skip, ref, path) => {
      if (skip) return '';
      const r = await read(ref, path);
      if (r?.missing) return '';
      if (!r || r.binary || r.tooLarge || typeof r.text !== 'string' || r.text.length > MAX_TEXT) return null;
      return r.text;
    };
    let next = 0;
    const worker = async () => {
      while (next < todo.length && failed?.kind !== 'rate' && wanted()) {
        const i = next++;
        const f = todo[i];
        try {
          const [before, after] = await Promise.all([side(f.status === 'added', change.from, f.from || f.path), side(f.status === 'removed', change.to, f.path)]);
          if (before != null && after != null) done[i] = { ...f, before, after };
        } catch (e) {
          failed = e;
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    const got = done.filter(Boolean);
    if (!got.length && failed) throw failed; // ni un archivo: es un fallo, no un mapa vacío
    const { sections, unread } = project(got, change.files, change.deps);
    const n = got.length - unread;
    return { sections, total: change.files.length, known: known.length, read: n, partial: !!change.truncated || n < known.length };
  }

  /** Los archivos leídos ({ path, from, status, areas, before, after }) → las secciones del mapa que tienen algo que decir. */
  function project(files, all = files, known = null) {
    const sections = [];
    let unread = 0;
    const bad = new Set(); // rutas que no se pudieron leer
    const safe = (f, read, none) => {
      fuel = FUEL;
      try {
        return read();
      } catch {
        if (!bad.has(f.path)) bad.add(f.path), unread++;
        return none;
      }
    };
    const of = (area) => files.filter((f) => f.areas.includes(area));
    const add = (area, groups) => {
      const full = groups.filter((g) => g.rows.length || g.graph);
      for (const g of full) for (const r of g.rows) r.breaking = breaking(area, r);
      if (full.length) sections.push({ area, groups: full });
    };

    // módulos: un archivo renombrado es el mismo nodo, también para quien lo importa
    const moved = new Map(all.filter((f) => f.from && f.from !== f.path).map((f) => [moduleKey(f.from), moduleKey(f.path)]));
    const graphs = ['before', 'after'].map((when) => {
      const g = { nodes: new Map(), edges: new Set() };
      for (const f of of('modules')) {
        if (f.status === (when === 'before' ? 'added' : 'removed')) continue;
        const own = when === 'before' && f.from ? f.from : f.path;
        const id = moduleKey(f.path);
        g.nodes.set(id, { label: f.path, sig: f[when] });
        for (const spec of safe(f, () => importsOf(f[when]), [])) {
          const to = resolve(own, spec);
          if (to) g.edges.add(`${id}\n${(when === 'before' && moved.get(to)) || to}`);
        }
      }
      return g;
    });
    const mods = compareGraph(...graphs);
    const changed = new Set(mods.nodes.map((n) => n.id));
    // las flechas nuevas y las que se fueron, y de las iguales solo las que unen dos archivos que cambiaron
    mods.edges = mods.edges.filter((e) => e.from !== e.to && (e.status !== 'same' || changed.has(e.to)));
    for (const e of mods.edges) if (!changed.has(e.to)) changed.add(e.to), mods.nodes.push({ id: e.to, label: e.to, status: 'same' });
    const linked = new Set(mods.edges.flatMap((e) => [e.from, e.to]));
    mods.nodes = mods.nodes.filter((n) => linked.has(n.id));
    const arrows = (g) => g.edges.filter((e) => e.status !== 'same').map((e) => ({ status: e.status, label: `${e.from} → ${e.to}`, before: '', after: '' }));
    const modRows = arrows(mods);
    add('modules', modRows.length ? [{ title: '', rows: modRows, graph: mods }] : []);

    add('api', of('api').map((f) => {
      const facts = (path, text) => (/\.py$/i.test(path) ? pythonExports : scriptExports)(text);
      return { title: f.path, rows: safe(f, () => compare(facts(f.from || f.path, f.before), facts(f.path, f.after)), []) };
    }));

    // base de datos: las tablas de todos los archivos juntas (el esquema y su migración dicen lo mismo dos veces)
    const schema = { before: new Map(), after: new Map() };
    const steps = new Map();
    for (const f of of('db')) {
      const read = /\.prisma$/i.test(f.path) ? prismaTables : sqlTables;
      const [was, now] = safe(f, () => [read(f.before), read(f.after)], [read(''), read('')]);
      for (const [when, x] of [['before', was], ['after', now]]) for (const [t, cols] of x.tables) schema[when].set(t, new Map([...(schema[when].get(t) || []), ...cols]));
      const old = new Set(was.ops.map((o) => JSON.stringify(o)));
      for (const o of now.ops) if (!old.has(JSON.stringify(o))) steps.set(o.label, o);
    }
    const rows = [];
    for (const t of new Set([...schema.before.keys(), ...schema.after.keys()])) {
      const a = schema.before.get(t);
      const b = schema.after.get(t);
      if (!a || !b) rows.push({ status: a ? 'removed' : 'added', label: t, before: a ? [...a.keys()].join(', ') : '', after: b ? [...b.keys()].join(', ') : '' });
      else rows.push(...compare(...[a, b].map((cols) => [...cols].map(([c, type]) => ({ id: c, label: `${t}.${c}`, sig: type })))));
    }
    const said = new Set(rows.map((r) => r.label));
    for (const o of steps.values()) if (!said.has(o.label)) rows.push({ status: o.status, label: o.label, before: '', after: o.sig });
    add('db', [{ title: '', rows }]);

    add('ci', of('ci').map((f) => {
      const [a, b] = [f.before, f.after].map((text) => {
        const jobs = workflowJobs(text);
        const ids = new Set(jobs.map((j) => j.id));
        return { nodes: new Map(jobs.map((j) => [j.id, { label: j.id, sig: j.sig }])), edges: new Set(jobs.flatMap((j) => j.needs.filter((n) => ids.has(n)).map((n) => `${n}\n${j.id}`))) };
      });
      const g = compareGraph(a, b);
      const rows = [...g.nodes.filter((n) => n.status !== 'same').map((n) => ({ status: n.status, label: n.label, before: '', after: '' })), ...arrows(g)];
      return { title: f.path, rows, graph: rows.length ? g : null };
    }));

    const deps = of('deps').map((f) => {
      // un package.json que no es JSON no se leyó, y el mapa lo dice
      const rows = safe(f, () => compare(...[f.before, f.after].map((text) => (text.trim() ? dependencies(f.path, text) : []))), []);
      return { title: f.path, rows };
    });
    add('deps', known ? withKnown(deps, known, bad) : deps);
    const last = sections.at(-1);
    // se buscó y no hay: se dice, para que no parezca que no se miró (`more`: el servicio tenía más y no se pidió)
    if (last?.area === 'deps' && !known?.more && known?.some((d) => d.status === 'added') && !known.some((d) => d.status === 'added' && d.vulns?.length)) last.note = 'vulnNone';
    return { sections, unread };
  }

  /* ---------- dibujar ---------- */

  const MARK = { added: '+', removed: '−', modified: '~', same: '' };
  const NODE_H = 26;
  const GAP_X = 56;
  const GAP_Y = 12;
  const CHAR = 6.7; // ancho de una letra de la fuente fija a 11 px
  const LABEL = 30;

  /** El lugar de cada nodo, por capas: cada uno a la derecha de los que llegan a él. Un ciclo no lo cuelga: la vuelta se
      da a lo más tantas veces como nodos hay. null si el grafo no se puede dibujar de forma que se lea. */
  function layout(graph) {
    const { nodes, edges } = graph;
    if (!nodes.length || nodes.length > MAX_NODES) return null;
    const layer = new Map(nodes.map((n) => [n.id, 0]));
    // las flechas que cierran un ciclo no empujan
    const out = new Map(nodes.map((n) => [n.id, []]));
    for (const e of edges) out.get(e.from)?.push(e.to);
    const seen = new Map();
    const forward = [];
    const visit = (id) => {
      seen.set(id, 1);
      for (const to of out.get(id) || []) {
        if (seen.get(to) === 1) continue;
        forward.push([id, to]);
        if (!seen.has(to)) visit(to);
      }
      seen.set(id, 2);
    };
    for (const n of nodes) if (!seen.has(n.id)) visit(n.id);
    for (let i = 0, moved = true; moved && i < nodes.length; i++) {
      moved = false;
      for (const [a, b] of forward) if (layer.get(b) <= layer.get(a)) layer.set(b, layer.get(a) + 1), (moved = true);
    }
    const cols = [];
    for (const n of nodes) (cols[layer.get(n.id)] ||= []).push(n);
    const at = new Map();
    let x = 1;
    let height = 0;
    for (const col of cols.filter(Boolean)) {
      // cada nodo cerca de los que llegan a él
      const pull = (n) => {
        const ys = edges.filter((e) => e.to === n.id && at.has(e.from)).map((e) => at.get(e.from).y);
        return ys.length ? ys.reduce((s, y) => s + y, 0) / ys.length : 1e6;
      };
      const order = col.map((n) => [n, pull(n)]).sort((p, q) => p[1] - q[1]);
      let w = 0;
      order.forEach(([n], i) => {
        const text = `${MARK[n.status] ? MARK[n.status] + ' ' : ''}${n.label.length > LABEL ? '…' + n.label.slice(1 - LABEL) : n.label}`;
        const box = { x, y: 1 + i * (NODE_H + GAP_Y), w: Math.ceil(text.length * CHAR) + 18, text };
        w = Math.max(w, box.w);
        at.set(n.id, box);
      });
      height = Math.max(height, order.length * (NODE_H + GAP_Y) - GAP_Y + 2);
      x += w + GAP_X;
    }
    return { at, width: x - GAP_X + 1, height };
  }

  function svg(graph, esc) {
    const L = layout(graph);
    if (!L) return '';
    const mid = NODE_H / 2;
    const lines = graph.edges
      .map((e) => {
        const a = L.at.get(e.from);
        const b = L.at.get(e.to);
        if (!a || !b) return '';
        const [x1, y1, x2, y2] = [a.x + a.w, a.y + mid, b.x, b.y + mid];
        const k = Math.max(24, Math.abs(x2 - x1) / 2);
        return `<path class="cm-edge ${e.status}" d="M${x1} ${y1}C${x1 + k} ${y1} ${x2 - k} ${y2} ${x2 - 6} ${y2}"/><path class="cm-tip ${e.status}" d="m${x2 - 7} ${y2 - 4} 7 4-7 4z"/>`;
      })
      .join('');
    const boxes = graph.nodes
      .map((n) => {
        const b = L.at.get(n.id);
        return `<g class="cm-node ${n.status}"><title>${esc(n.label)}</title><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${NODE_H}" rx="7"/><text x="${b.x + 9}" y="${b.y + 17}">${esc(b.text)}</text></g>`;
      })
      .join('');
    return `<svg viewBox="0 0 ${L.width} ${L.height}" width="${L.width}" height="${L.height}" aria-hidden="true">${lines}${boxes}</svg>`;
  }

  /** El mapa como HTML. `text(clave, params)` da los textos de la interfaz; lo del repo entra escapado con `esc`. */
  function html(map, { base, text, esc, num = String }) {
    const status = (s) => `<span class="cm-mark ${s}" aria-hidden="true">${MARK[s]}</span><span class="sr-only">${esc(text('diff.status.' + s))}: </span>`;
    const code = (s) => `<code dir="ltr">${esc(s.length > 240 ? s.slice(0, 239) + '…' : s)}</code>`;
    const SEVERITY = { critical: 'Critical', high: 'High', moderate: 'Medium', medium: 'Medium', low: 'Low' };
    const vuln = (v) => {
      const what = esc(v.summary || v.url || '?');
      return `<span class="cm-sig"><span class="cm-break">${esc(text('map.vuln'))}</span> ${esc(text('health.advisory' + (SEVERITY[v.severity] || 'Unknown')))} · ${/^https:\/\//.test(v.url || '') ? `<a href="${esc(v.url)}" target="_blank" rel="noopener noreferrer"><bdi>${what}</bdi></a>` : `<bdi>${what}</bdi>`}</span>`;
    };
    const row = (r) => {
      const detail = r.before && r.after ? `<del>${code(r.before)}</del> <ins>${code(r.after)}</ins>` : r.before || r.after ? code(r.before || r.after) : '';
      return `<li class="cm-row">${status(r.status)}<b dir="ltr">${esc(r.label)}</b>${r.breaking ? ` <span class="cm-break">${esc(text('map.breaking'))}</span>` : ''}${detail ? `<span class="cm-sig">${detail}</span>` : ''}${(r.vulns || []).slice(0, 5).map(vuln).join('')}</li>`;
    };
    const group = (g, title) => {
      const drawing = g.graph ? svg(g.graph, esc) : '';
      const more = g.rows.length - MAX_ROWS;
      return `${g.title ? `<h4><bdi dir="ltr">${esc(g.title)}</bdi></h4>` : ''}${drawing ? `<div class="cm-graph" dir="ltr" tabindex="0" role="group" aria-label="${esc(g.title || title)}">${drawing}</div>` : ''}<ul class="cm-list">${g.rows.slice(0, MAX_ROWS).map(row).join('')}</ul>${more > 0 ? `<p class="cm-note">+${esc(num(more))}</p>` : ''}`;
    };
    const sections = map.sections
      .map((s) => {
        const title = text('map.' + s.area);
        return `<section class="cm-area" data-area="${s.area}"><h3>${esc(title)}</h3>${s.note ? `<p class="cm-note">${esc(text('map.' + s.note))}</p>` : ''}${s.groups.map((g) => group(g, title)).join('')}</section>`;
      })
      .join('');
    return `<p class="cm-note">${esc(text('map.scope', { base, read: num(map.read), total: num(map.total) }))}</p>
      ${map.partial ? `<p class="cm-note cm-partial">${esc(text('map.partial'))}</p>` : ''}
      ${sections || `<p>${esc(text('map.none'))}</p>`}
      <p class="cm-note">${esc(text('map.limit'))}</p>`;
  }

  GB.changemap = { AREAS, areasOf, scriptExports, pythonExports, importsOf, resolve, sqlTables, prismaTables, workflowJobs, dependencies, compare, compareGraph, project, build, layout, html };
})(window.GB);
