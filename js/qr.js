/* GraphBranch — código QR de un enlace (ítem 311): arma la matriz aquí mismo, sin pedirle el dibujo a un servicio que vería qué
   repo se comparte. Es el QR de la norma ISO/IEC 18004 en modo de bytes (UTF-8) y con corrección M (se lee con hasta un 15 %
   tapado), que es lo que necesita una dirección web. No toca la página. */
(function (GB) {
  'use strict';

  // por versión (1 a 40), con corrección M: bytes de corrección de cada bloque y cantidad de bloques
  const ECC = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, ...Array(19).fill(28)];
  const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];

  /** Los módulos de datos que caben en una versión: todos menos los patrones fijos, el formato y la versión. */
  function rawModules(ver) {
    let n = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      const a = Math.floor(ver / 7) + 2;
      n -= (25 * a - 10) * a - 55;
      if (ver >= 7) n -= 36;
    }
    return n;
  }
  const dataBytes = (ver) => Math.floor(rawModules(ver) / 8) - ECC[ver - 1] * BLOCKS[ver - 1];
  const lengthBits = (ver) => (ver < 10 ? 8 : 16);

  /** El producto en GF(2^8) con el polinomio 0x11D de la norma. */
  function mul(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) z = (z << 1) ^ ((z >>> 7) * 0x11d) ^ (((y >>> i) & 1) * x);
    return z;
  }
  /** El polinomio generador de Reed-Solomon de grado `n`, sin el coeficiente mayor (que es 1). */
  function generator(n) {
    const out = Array(n).fill(0);
    out[n - 1] = 1;
    for (let i = 0, root = 1; i < n; i++, root = mul(root, 2)) {
      for (let j = 0; j < n; j++) out[j] = mul(out[j], root) ^ (out[j + 1] || 0);
    }
    return out;
  }
  function remainder(data, gen) {
    const out = gen.map(() => 0);
    for (const b of data) {
      const f = b ^ out.shift();
      out.push(0);
      gen.forEach((g, i) => (out[i] ^= mul(g, f)));
    }
    return out;
  }

  /** Los bytes del texto con su cabecera y su relleno, repartidos en bloques con su corrección e intercalados. */
  function codewords(bytes, ver) {
    const bits = [];
    const push = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1); };
    push(4, 4); // modo de bytes
    push(bytes.length, lengthBits(ver));
    for (const b of bytes) push(b, 8);
    const room = dataBytes(ver) * 8;
    push(0, Math.min(4, room - bits.length));
    push(0, (8 - (bits.length % 8)) % 8);
    for (let pad = 0xec; bits.length < room; pad ^= 0xec ^ 0x11) push(pad, 8);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));

    const n = BLOCKS[ver - 1];
    const gen = generator(ECC[ver - 1]);
    const short = Math.floor(data.length / n);
    const longFrom = n - (data.length % n); // los últimos bloques llevan un byte más
    const blocks = [];
    for (let i = 0, at = 0; i < n; i++) {
      const part = data.slice(at, (at += short + (i >= longFrom ? 1 : 0)));
      blocks.push({ part, ecc: remainder(part, gen) });
    }
    const out = [];
    for (let i = 0; i <= short; i++) for (const b of blocks) if (i < b.part.length) out.push(b.part[i]);
    for (let i = 0; i < gen.length; i++) for (const b of blocks) out.push(b.ecc[i]);
    return out;
  }

  const MASKS = [
    (x, y) => (x + y) % 2,
    (x, y) => y % 2,
    (x) => x % 3,
    (x, y) => (x + y) % 3,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2,
    (x, y) => ((x * y) % 2) + ((x * y) % 3),
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2,
    (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2,
  ];

  /** Los centros de los patrones de alineación de una versión. */
  function alignment(ver, size) {
    if (ver === 1) return [];
    const n = Math.floor(ver / 7) + 2;
    const step = Math.floor((ver * 8 + n * 3 + 5) / (n * 4 - 4)) * 2;
    const out = [6];
    for (let pos = size - 7; out.length < n; pos -= step) out.splice(1, 0, pos);
    return out;
  }

  /** Lo incómoda que es una matriz para un lector (la norma elige la máscara que menos sume). */
  function penalty(m) {
    const size = m.length;
    let sum = 0;
    let dark = 0;
    const line = (get) => {
      for (let run = 1, i = 1; i <= size; i++) {
        if (i < size && get(i) === get(i - 1)) run++;
        else {
          if (run >= 5) sum += run - 2;
          run = 1;
        }
      }
      // 1:1:3:1:1 con cuatro claros a un lado: se confunde con una esquina
      let s = '0000'; // el margen también es claro
      for (let i = 0; i < size; i++) s += get(i) ? 1 : 0;
      s += '0000';
      for (const p of ['10111010000', '00001011101']) for (let at = s.indexOf(p); at >= 0; at = s.indexOf(p, at + 1)) sum += 40;
    };
    for (let y = 0; y < size; y++) {
      line((i) => m[y][i]);
      line((i) => m[i][y]);
      for (let x = 0; x < size; x++) {
        if (m[y][x]) dark++;
        if (x && y && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x] && m[y][x] === m[y - 1][x - 1]) sum += 3;
      }
    }
    return sum + Math.floor(Math.abs((dark * 20) / (size * size) - 10)) * 10;
  }

  function draw(words, ver, mask) {
    const size = ver * 4 + 17;
    const m = Array.from({ length: size }, () => Array(size).fill(false));
    const fixed = Array.from({ length: size }, () => Array(size).fill(false));
    const set = (x, y, on) => {
      if (x < 0 || y < 0 || x >= size || y >= size) return;
      m[y][x] = !!on;
      fixed[y][x] = true;
    };
    for (let i = 0; i < size; i++) {
      set(6, i, i % 2 === 0);
      set(i, 6, i % 2 === 0);
    }
    for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, d !== 2 && d !== 4);
      }
    }
    const al = alignment(ver, size);
    const last = al.length - 1;
    al.forEach((cx, i) => al.forEach((cy, j) => {
      if ((!i && !j) || (!i && j === last) || (i === last && !j)) return; // ahí van las esquinas
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }));
    // el formato (corrección M = 00 y la máscara), dos veces, y el módulo que siempre es oscuro
    let rem = mask;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const fmt = ((mask << 10) | rem) ^ 0x5412;
    const bit = (v, i) => (v >>> i) & 1;
    for (let i = 0; i < 15; i++) {
      if (i < 8) set(size - 1 - i, 8, bit(fmt, i));
      else set(8, size - 15 + i, bit(fmt, i));
      if (i < 6) set(8, i, bit(fmt, i));
      else if (i < 8) set(8, i + 1, bit(fmt, i));
      else if (i === 8) set(7, 8, bit(fmt, i));
      else set(14 - i, 8, bit(fmt, i));
    }
    set(8, size - 8, true);
    if (ver >= 7) {
      let r = ver;
      for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
      const v = (ver << 12) | r;
      for (let i = 0; i < 18; i++) {
        const a = size - 11 + (i % 3);
        const b = Math.floor(i / 3);
        set(a, b, bit(v, i));
        set(b, a, bit(v, i));
      }
    }
    // los datos, en zigzag de a dos columnas desde la esquina de abajo a la derecha
    let at = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let k = 0; k < size; k++) for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? size - 1 - k : k;
        if (fixed[y][x]) continue;
        const on = at < words.length * 8 && bit(words[at >>> 3], 7 - (at & 7));
        at++;
        m[y][x] = !!on !== (MASKS[mask](x, y) === 0);
      }
    }
    return m;
  }

  /** La matriz del QR de `text` (filas de booleanos, `true` = oscuro) en la versión más chica en que cabe, o null si no cabe
      en ninguna. `mask` fija la máscara (0 a 7); sin ella se elige la mejor. */
  function matrix(text, mask = null) {
    const bytes = [...new TextEncoder().encode(String(text))];
    let ver = 1;
    while (ver <= 40 && 4 + lengthBits(ver) + bytes.length * 8 > dataBytes(ver) * 8) ver++;
    if (ver > 40) return null;
    const words = codewords(bytes, ver);
    if (mask != null) return draw(words, ver, mask);
    return MASKS.map((_, i) => draw(words, ver, i)).map((m) => ({ m, p: penalty(m) })).reduce((a, b) => (b.p < a.p ? b : a)).m;
  }

  /** El trazo de un <path> con la matriz: un rectángulo por tramo oscuro, corrido `quiet` módulos por el margen claro. */
  function path(m, quiet = 4) {
    let d = '';
    m.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        if (!row[x]) continue;
        const from = x;
        while (row[x + 1]) x++;
        d += `M${from + quiet} ${y + quiet}h${x + 1 - from}v1H${from + quiet}z`;
      }
    });
    return d;
  }

  /** ¿Esta dirección solo existe en este equipo? Un teléfono que la lea no llegaría a ninguna parte. */
  function onlyHere(href) {
    const u = new URL(href);
    return !/^https?:$/.test(u.protocol) || /^(localhost\.?|.+\.localhost\.?|127(\.\d+){3}|0\.0\.0\.0|\[::1?\]|\[::ffff:7f[0-9a-f]{2}:[0-9a-f]+\])$/.test(u.hostname);
  }

  /** La página que abriría el repo en otro equipo, o null si ninguna llega: esta misma, o la publicada (`web`) si esta solo existe
      aquí (la app, VS Code, un `localhost`), que no conoce un servidor propio (`server`) ni un Gerrit. */
  function pageFor({ page, web, app = false, host = 'github', server = null }) {
    const here = app || onlyHere(page);
    if ((here && (server || host === 'gerrit')) || (server && onlyHere(server))) return null;
    return here ? web : page;
  }

  /** La dirección de un servidor sin credenciales, consulta ni ancla: solo dónde está. */
  function bare(href) {
    const u = new URL(href);
    return (u.origin + u.pathname).replace(/\/+$/, '');
  }

  /** La insignia para el README (ítem 364): una imagen de shields.io que lleva a `url`, en Markdown. En la dirección, los paréntesis
      van escapados: uno suelto cerraría el enlace antes de tiempo. */
  function badge(url) {
    const to = String(url).replace(/[()\s<>]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);
    return `[![GraphBranch](https://img.shields.io/badge/GraphBranch-6b5cff)](${to})`;
  }

  GB.qr = { badge, bare, matrix, onlyHere, pageFor, path };
})((window.GB = window.GB || {}));
