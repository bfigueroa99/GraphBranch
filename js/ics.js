/* GraphBranch — los hitos con fecha en un calendario (.ics, ítem 293): un evento de todo el día por hito, para abrirlo en
   Google Calendar, Outlook o el calendario del equipo. Sin consultas: lo que ya muestra la salud. Sigue el RFC 5545: líneas
   de 75 bytes como mucho, CRLF, y los signos que separan valores, escapados; un título de hito lo escribe cualquiera y no
   puede agregar un evento ni una propiedad.

   Sirve en el navegador (window.GB.ics) y en Node (require: lo usa tools/ics.test.mjs). */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.GB = root.GB || {}).ics = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const DAY = 86400000;

  /** Un texto como valor: sin caracteres de control, y con la barra, el punto y coma y la coma escapados. */
  const text = (s) =>
    String(s ?? '')
      .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ')
      .replace(/[\\;,]/g, '\\$&')
      .trim();

  /** Una línea partida en trozos de hasta 75 bytes, sin cortar un carácter: cada trozo que sigue empieza con un espacio. */
  function fold(line) {
    const bytes = new TextEncoder();
    const out = [];
    let cur = '';
    let size = 0;
    for (const ch of line) {
      const n = bytes.encode(ch).length;
      if (size + n > 75) {
        out.push(cur);
        cur = ' ';
        size = 1;
      }
      cur += ch;
      size += n;
    }
    return [...out, cur].join('\r\n');
  }

  const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d+/g, ''); // 20261224T093000Z
  const day = (ms) => stamp(ms).slice(0, 8);

  /** Los hitos de `rows` (los de la salud) que tienen fecha, como texto .ics: `{ text, count }`. `repo` es `dueño/nombre`, y
      va delante del título y en el UID, que no cambia: abrir un archivo más nuevo actualiza los eventos en vez de repetirlos.
      El día es el de la fecha en UTC, que es como GitHub guarda el que se eligió. `note(row)`: la descripción de cada uno. */
  function milestones(rows, { repo, note = () => '', now = Date.now() }) {
    const dated = (rows || []).filter((r) => Number.isFinite(r?.due) && Math.abs(r.due) < 8.64e15 - DAY);
    const id = encodeURIComponent(String(repo || '').toLowerCase());
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//GraphBranch//GraphBranch//EN', 'CALSCALE:GREGORIAN'];
    for (const r of dated) {
      const more = text(note(r));
      lines.push(
        'BEGIN:VEVENT',
        `UID:milestone-${r.number}-${id}@graphbranch`,
        `DTSTAMP:${stamp(now)}`,
        `DTSTART;VALUE=DATE:${day(r.due)}`,
        `DTEND;VALUE=DATE:${day(r.due + DAY)}`,
        `SUMMARY:${text(`${repo}: ${r.title}`)}`,
        ...(more ? [`DESCRIPTION:${more}`] : []),
        ...(/^https?:\/\/[^\s\u0000-\u001f]+$/.test(r.url || '') ? [`URL:${r.url}`] : []),
        'TRANSP:TRANSPARENT', // no ocupa el día: quien lo mira sigue disponible
        'END:VEVENT'
      );
    }
    lines.push('END:VCALENDAR', '');
    return { text: lines.map(fold).join('\r\n'), count: dated.length };
  }

  return { milestones, fold };
});
