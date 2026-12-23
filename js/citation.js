/* GraphBranch — cómo citar un repo (ítem 326): su CITATION.cff (Citation File Format 1.x) como una cita en BibTeX, o, si no lo trae o
   no se puede leer, una cita con su nombre, su dirección y el día en que se vio. Solo arma texto: el archivo lo lee la fuente.

   Un .cff es YAML, y aquí se lee solo la parte que esos archivos usan: mapas y listas por sangría, textos con y sin comillas y los
   bloques `|` y `>`. Lo que no se entiende (`[a, b]`, anclas) queda como texto y no entra en la cita.

   Sirve en el navegador (window.GB.citation) y en Node (require: lo usa tools/citation.test.mjs). */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.GB = root.GB || {}).citation = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const MAX_TEXT = 500000; // un archivo de citas mide unos KB
  const MAX_LINES = 8000;
  const MAX_DEPTH = 12;
  const KEY = /^([A-Za-z_][\w-]*)[ ]*:(?:[ \t]+(.*))?$/;

  /** Dónde se cierra la comilla `q` en una línea, o -1: se saltan `\"` y `''`. */
  function closing(line, q) {
    for (let k = 0; k < line.length; k++) {
      if (q === '"' && line[k] === '\\') k++;
      else if (line[k] === q) {
        if (q === '"' || line[k + 1] !== q) return k;
        k++;
      }
    }
    return -1;
  }
  /** Los escapes de un texto entre comillas dobles: `\xe9`, `\u00e9` y `\U0001f600`; los que son espacios, uno; los demás, el carácter. */
  const unescape = (s) =>
    s.replace(/\\(?:x([\da-fA-F]{2})|u([\da-fA-F]{4})|U([\da-fA-F]{8})|(.))/g, (_, x, u, U, c) => {
      if (c) return /[abefnrtvNLP_ 0]/.test(c) ? ' ' : c;
      const n = parseInt(x || u || U, 16);
      return n > 0x10ffff ? '' : String.fromCodePoint(n);
    });

  /** El YAML de un .cff como objetos, o null si no es un mapa. */
  function parse(text) {
    if (typeof text !== 'string' || text.length > MAX_TEXT) return null;
    const raw = text.replace(/^\ufeff/, '').split(/\r?\n/);
    if (raw.length > MAX_LINES) return null;
    const end = raw.findIndex((l) => /^\.\.\.\s*$/.test(l)); // `...` cierra el documento
    if (end >= 0) raw.length = end;
    let i = 0;
    const indentOf = (l) => l.length - l.trimStart().length;
    const skip = () => {
      while (i < raw.length && (!raw[i].trim() || /^\s*#/.test(raw[i]) || /^---\s*(?:#.*)?$/.test(raw[i]) || raw[i].startsWith('%'))) i++;
      return i < raw.length;
    };

    /** Un texto que empieza en `s` y puede seguir en las líneas más metidas que `ind`. */
    function scalar(s, ind) {
      const q = s[0];
      if (q === '"' || q === "'") {
        const parts = [];
        for (let line = s.slice(1); ; line = raw[i++].trim()) {
          const end = closing(line, q);
          parts.push(end < 0 ? line : line.slice(0, end));
          if (end >= 0) {
            if (!/^\s*(?:#.*)?$/.test(line.slice(end + 1))) return null;
            break;
          }
          if (i >= raw.length || (raw[i].trim() && indentOf(raw[i]) <= ind)) return null;
        }
        const all = parts.join(' ');
        return q === "'" ? all.replaceAll("''", "'") : unescape(all);
      }
      if (/^[|>][+-]?\d?[ ]*(?:#.*)?$/.test(s)) {
        const lines = [];
        while (i < raw.length && (!raw[i].trim() || indentOf(raw[i]) > ind)) lines.push(raw[i++].trim());
        return lines.join(s[0] === '|' ? '\n' : ' ').trim();
      }
      if (/^[[{]/.test(s) && !/[\]}]\s*(?:#.*)?$/.test(s)) { // una lista entre corchetes en varias líneas: se salta, aunque cierre sin sangría
        while (i < raw.length && !/^[^#]*[\]}]\s*(?:#.*)?$/.test(raw[i++]));
        return null;
      }
      const plain = (l) => (l.startsWith('#') ? '' : l.split(/\s#/)[0].trim());
      const parts = [plain(s)];
      while (i < raw.length && raw[i].trim() && indentOf(raw[i]) > ind) parts.push(plain(raw[i++].trim()));
      const out = parts.filter(Boolean).join(' ');
      return out === '' || out === '~' || out === 'null' ? null : out;
    }

    function block(ind, depth) {
      if (depth > MAX_DEPTH) throw new Error('demasiado anidado');
      const seq = /^-(?: |$)/.test(raw[i].trim());
      const out = seq ? [] : Object.create(null);
      while (skip() && indentOf(raw[i]) === ind) {
        const line = raw[i].trim();
        if (seq) {
          if (!/^-(?: |$)/.test(line)) break;
          const rest = line.slice(1).trimStart();
          if (KEY.test(rest)) {
            const at = ind + line.length - rest.length;
            raw[i] = ' '.repeat(at) + rest; // el primer campo del elemento, a la altura de los demás
            out.push(block(at, depth + 1));
          } else {
            i++;
            out.push(rest && !rest.startsWith('#') ? scalar(rest, ind) : skip() && indentOf(raw[i]) > ind ? block(indentOf(raw[i]), depth + 1) : null);
          }
          continue;
        }
        const m = KEY.exec(line);
        if (!m) throw new Error('no es un mapa');
        i++;
        const value = (m[2] || '').trim();
        if (value && !value.startsWith('#')) out[m[1]] = scalar(value, ind);
        else if (skip() && (indentOf(raw[i]) > ind || (indentOf(raw[i]) === ind && /^-(?: |$)/.test(raw[i].trim())))) out[m[1]] = block(indentOf(raw[i]), depth + 1);
        else out[m[1]] = null;
      }
      return out;
    }

    try {
      if (!skip()) return null;
      const out = block(indentOf(raw[i]), 0);
      return skip() || Array.isArray(out) ? null : out; // sobró algo: la sangría no cierra y no se sabe qué se leyó
    } catch {
      return null;
    }
  }

  /* ---------- BibTeX ---------- */

  const TEX = { '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}', '&': '\\&', '%': '\\%', $: '\\$', '#': '\\#', _: '\\_' };
  const str = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 2000).replace(/[\ud800-\udbff]$/, '') : '');
  const tex = (v) => str(v).replace(/[\\{}~^&%$#_]/g, (c) => TEX[c]);
  /** Una dirección http(s), sin nada que cierre el campo de BibTeX. */
  const link = (v) => (/^https?:\/\/[^\s<>"]+$/i.test(str(v)) ? str(v).replace(/[{}\\]/g, encodeURIComponent) : '');
  const doiOf = (c) => {
    const ids = Array.isArray(c.identifiers) ? c.identifiers : [];
    const doi = str(c.doi) || str(ids.find((x) => x?.type === 'doi')?.value);
    return /^10\.\d+\/[^\s{}\\]+$/.test(doi) ? doi : '';
  };

  /** Una persona como «Apellido, Nombre»; una organización o un alias, entre llaves para que BibTeX no lo parta en dos. */
  function person(a) {
    if (!a || typeof a !== 'object') return '';
    const part = (v) => (/,|\sand\s/i.test(v) ? `{${v}}` : v); // la coma y «and» parten nombres en BibTeX
    const family = [a['name-particle'], a['family-names']].map(tex).filter(Boolean).join(' ');
    if (family) return [family, tex(a['name-suffix']), tex(a['given-names'])].filter(Boolean).map(part).join(', ');
    const whole = tex(a.name) || tex(a['given-names']) || tex(a.alias);
    return whole ? `{${whole}}` : '';
  }

  const TYPES = new Map([['article', 'article'], ['conference-paper', 'inproceedings'], ['book', 'book'], ['thesis', 'phdthesis'], ['report', 'techreport'], ['software', 'software'], ['software-code', 'software']]);

  const ascii = (s) => str(s).normalize('NFD').replace(/[^A-Za-z0-9 ]+/g, '');
  function keyOf(who, title, year) {
    const words = ascii(title).split(' ').filter(Boolean).slice(0, 3).map((w) => w.slice(0, 30)).join('_');
    return [ascii(who).replaceAll(' ', '').slice(0, 30), words, year].filter(Boolean).join('_') || 'repo';
  }

  function entry(type, key, fields) {
    const lines = fields.filter(([, v]) => v).map(([k, v]) => `  ${k} = {${v}}`);
    return `@${type}{${key},\n${lines.join(',\n')}\n}\n`;
  }

  /** La cita de un .cff ya leído, o '' si le falta lo que la norma obliga: título y al menos un autor. Con `preferred-citation`
      (un artículo sobre el programa, por ejemplo), la que el autor prefiere. */
  function fromCff(cff) {
    if (!cff) return '';
    const pref = cff['preferred-citation'];
    const usable = (c) => !!c && typeof c === 'object' && !!str(c.title) && Array.isArray(c.authors) && c.authors.some(person);
    const c = usable(pref) ? pref : cff;
    if (!usable(c)) return '';
    const own = c === cff;
    const date = /^(\d{4})(?:-(\d{2}))?/.exec(str(c['date-released'] || c['date-published'])) || [];
    const year = /^\d{4}$/.test(str(c.year)) ? str(c.year) : date[1] || '';
    const m = Number(/^\d{1,2}$/.test(str(c.month)) ? c.month : date[2]);
    const month = m >= 1 && m <= 12 ? String(m) : '';
    const pages = str(c.start) && str(c.end) ? `${tex(c.start)}--${tex(c.end)}` : tex(c.pages);
    const first = c.authors.find(person);
    const type = own ? (str(c.type) === 'dataset' ? 'misc' : 'software') : TYPES.get(str(c.type)) || 'misc';
    return entry(type, keyOf(first['family-names'] || first.name || first['given-names'] || first.alias, c.title, year), [
      ['author', c.authors.map(person).filter(Boolean).join(' and ')],
      ['title', `{${tex(c.title)}}`],
      ['journal', tex(c.journal)],
      ['booktitle', type === 'inproceedings' ? tex(c['collection-title'] || c.conference?.name) : ''],
      ['volume', tex(c.volume)],
      ['number', tex(c.issue)],
      ['pages', pages],
      ['publisher', tex(c.publisher?.name)],
      ['month', month],
      ['year', year],
      ['version', own ? tex(c.version) : ''],
      ['doi', doiOf(c)],
      ['url', link(c.url) || link(c['repository-code']) || link(c.repository)],
    ]);
  }

  /** La cita de un repo sin .cff: quién lo publica, su nombre, su dirección y el día en que se vio (`AAAA-MM-DD`). */
  const generic = ({ owner, name, url }, day) => entry('software', keyOf(owner, name, ''), [['author', `{${tex(owner)}}`], ['title', `{${tex(name)}}`], ['url', link(url)], ['urldate', day]]);

  /** La cita de un repo con el texto de su CITATION.cff (o null): `{ bib, own }`, donde `own` dice si salió de su archivo. */
  function cite(text, repo, day) {
    const bib = fromCff(parse(text));
    return bib ? { bib, own: true } : { bib: generic(repo, day), own: false };
  }

  return { parse, cite };
});
