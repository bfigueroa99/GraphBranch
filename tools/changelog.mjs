#!/usr/bin/env node
/* Escribe CHANGELOG.md desde el historial: los pull requests fusionados en `dev`, agrupados por la promoción a `master` en que
   salieron publicados, de la más nueva a la más vieja, y arriba los que todavía no salieron.

     node tools/changelog.mjs                  reescribe CHANGELOG.md con origin/dev y origin/master
     node tools/changelog.mjs --verificar      dice si el archivo quedó atrás y cuántos PR le faltan, sin escribir (sale 1 si no está al día)
     --dev=<ref> --master=<ref>                otras ramas (las pruebas)

   No se edita a mano. Un cambio sin PR (un commit suelto) no sale. */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PR = 'https://github.com/bfigueroa99/GraphBranch/pull/';
/** La promoción de `dev` a `master`: su título empezó siendo «Release: promover…» y después «Promueve…» o «Promover…». */
const PROMOTION = /^(?:Release: )?(?:promueve|promover) dev a master\b/i;

/** `{ title, pr }` de un título terminado en «(#N)» o de un «Merge pull request #N from …», que lleva el título en la primera línea
    del cuerpo; null si no es de un PR. */
export function entry(subject, body = '') {
  const merge = /^Merge pull request #(\d+) from \S+$/.exec(String(subject).trim());
  if (merge) return { title: String(body).trim().split('\n')[0].trim() || `Pull request #${merge[1]}`, pr: +merge[1] };
  const m = /^(.*\S)\s*\(#(\d+)\)$/.exec(String(subject).trim());
  return m ? { title: m[1], pr: +m[2] } : null;
}

/** Un título como texto de Markdown: lo que está entre dos acentos graves sueltos queda igual (dos corridas de distinto largo no cierran un tramo); afuera, nada se vuelve HTML, énfasis ni enlace. */
export const plain = (title) => title.split(/((?<!`)`(?!`)[^`]*`(?!`))/).map((x, i) => (i % 2 ? x : x.replace(/[\\<>*_[\]`&~]/g, '\\$&'))).join('');

/** Los grupos del archivo, del más nuevo al más viejo: `[{ date, pr, items }]`, y los que no salieron en uno sin fecha.
    `commits`: los de `dev`, `{ sha, subject, body }`, del más nuevo al más viejo; `releases`: las promociones, igual, con `date` y `has(sha)`. */
export function groups(commits, releases) {
  const old = [...releases].reverse(); // cada cambio va en la primera promoción que lo trae
  const out = [{ date: null, pr: null, items: [] }, ...releases.map((r) => ({ date: r.date, pr: entry(r.subject)?.pr ?? null, items: [] }))];
  for (const c of commits) {
    const e = !PROMOTION.test(c.subject) && entry(c.subject, c.body);
    if (!e) continue;
    const at = old.findIndex((r) => r.has(c.sha));
    out[at < 0 ? 0 : releases.length - at].items.push(e);
  }
  return out.filter((g) => g.items.length);
}

export function render(list) {
  const link = (n) => `[#${n}](${PR}${n})`;
  const parts = list.map((g) => `## ${g.date ? `${g.date}${g.pr ? ` · ${link(g.pr)}` : ''}` : 'Sin publicar'}\n\n${g.items.map((e) => `- ${plain(e.title)} (${link(e.pr)})`).join('\n')}\n`);
  return `# Cambios\n\nLos pull requests de GraphBranch, por la promoción a \`master\` en que salieron. Hasta el #180 los cambios iban directo a \`master\`, así que esos salieron antes de la fecha de su grupo. Lo escribe \`node tools/changelog.mjs\` desde el historial: no se edita a mano.\n\n${parts.join('\n')}`;
}

/** Los PR que nombra un archivo ya escrito. */
export const listed = (text) => new Set([...String(text).matchAll(/^- .*\(\[#(\d+)\]\([^)]*\)\)$/gm)].map((m) => +m[1]));

export function read(cwd, dev, master) {
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 });
    if (r.status) throw new Error(`git ${args[0]}: ${(r.stderr || '').trim()}`);
    return r.stdout;
  };
  const log = (ref) => git('log', ref, '--first-parent', '--date=short', '-z', '--format=%H%x1f%ad%x1f%s%x1f%b').split('\0').filter(Boolean).map((l) => {
    const [sha, date, subject, body] = l.split('\x1f');
    return { sha, date, subject, body };
  });
  const releases = log(master).filter((c) => PROMOTION.test(c.subject)).map((r) => {
    const shas = new Set(git('rev-list', r.sha).split('\n'));
    return { ...r, has: (sha) => shas.has(sha) };
  });
  return groups(log(dev), releases);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const opt = (name, def) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) || def;
  const file = join(root, 'CHANGELOG.md');
  try {
    const list = read(root, opt('dev', 'origin/dev'), opt('master', 'origin/master'));
    const all = list.flatMap((g) => g.items);
    if (process.argv.includes('--verificar')) {
      let had = '';
      try { had = readFileSync(file, 'utf8'); } catch { /* todavía no existe: faltan todos */ }
      const ok = had === render(list);
      const seen = listed(had);
      console.log(ok ? 'CHANGELOG.md al día' : `CHANGELOG.md quedó atrás: faltan ${all.filter((e) => !seen.has(e.pr)).length} pull request(s) o cambió de grupo alguno`);
      process.exitCode = ok ? 0 : 1;
    } else {
      writeFileSync(file, render(list));
      console.log(`CHANGELOG.md: ${all.length} pull request(s), ${list[0]?.date ? 0 : list[0]?.items.length || 0} sin publicar`);
    }
  } catch (err) {
    console.error(`No se pudo leer el historial: ${err.message}`);
    process.exitCode = 2;
  }
}
