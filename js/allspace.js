/* GraphBranch — todos los repos en 3D: la vista conjunta como un bosque. Cada repo seguido es un árbol de un mismo
   claro, y su tamaño es el del repo: el alto sale de su tamaño en disco (o, si el servicio no lo da, de sus commits), la
   copa se abre con sus ramas y el tronco engorda con su historia (cada diez veces más grande, el árbol es 1,7 veces más
   alto: de un brote de unos KB a una secuoya de GB). El tronco es la rama por defecto; cada otra rama es un gajo que
   sale de la madera de la que nació (el tronco u otro gajo), a la altura en que se separó, y sube en curva hasta su
   punta, la de su commit más nuevo (lo más nuevo, arriba), afinándose, con ramitas a los lados y follaje en las puntas.
   La madera de una rama va apenas teñida de su color; los commits no se dibujan uno por uno (eran puntos que brillaban
   dentro de la copa): se leen en la forma del árbol. Los árboles se reparten en el claro de mayor a menor, el más
   grande al centro, sin que se toquen sus copas, y un anillo de pinos (decorado) cierra el claro; los que quedan entre
   la cámara y el claro se desvanecen para no taparlo. Cada árbol lleva su nombre y sus cifras en un rótulo con un tallo
   que baja a su copa, que es un botón: abre el repo en su pestaña. Lo que llega a un repo enciende su árbol con una onda
   en el suelo.

   Se puede entrar al bosque a pie (el botón «Caminar»): la cámara baja a la altura de los ojos, W A S D o las flechas
   caminan (Mayús corre) y Esc vuelve a la vista de arriba. Se mira como en un juego en primera persona: un clic en el
   bosque captura el mouse (Pointer Lock) y moverlo mira alrededor sin apretar nada (Esc lo suelta); si el navegador no
   lo deja, arrastrar mira igual. En una pantalla táctil, la mitad izquierda es para caminar y la derecha para mirar.
   No se atraviesan troncos ni pinos y el suelo sube y baja.

   El mundo se arma con el método de la skill mundo-procedural (skillsf99): todo sale de código y de una semilla fija
   (el relieve, los pinos del borde, el pasto, las hojas y las luciérnagas), así dos capturas de las mismas poses se
   pueden comparar; la niebla tiene el color del horizonte, que esconde el borde del suelo, y algo se mueve siempre (las
   copas y el pasto con el viento, y de noche las luciérnagas a ras de suelo). Las hojas son tarjetas con su textura
   recortada, iluminadas como la superficie de la copa (más oscuras adentro), y el sol (de noche, la luna) proyecta
   sombras, que se calculan solo cuando el bosque cambia. `tools/mundos.mjs` saca las poses fijas para la revisión que
   solo ve las imágenes.

   No hace consultas: dibuja los layouts que la vista conjunta ya calcula para cada tarjeta. Troncos, madera, hojas,
   pasto, sombras y pinos son mallas instanciadas (pocas llamadas de dibujo, haya los repos que haya), con tope:
   MAX_LIMBS gajos por árbol, MAX_WOOD tramos de madera y MAX_LEAVES hojas entre todos. El cuadro no crea objetos. Cada
   árbol toma como mucho sus MAX_NODES commits más nuevos. Con movimiento reducido no gira ni se mece: se dibuja solo
   cuando algo cambia. Todo texto del repo entra con textContent. */
(function (GB) {
  'use strict';

  const GOLDEN = 2.399963229728653;
  const GAP = 9; // aire entre las copas de dos árboles vecinos
  const H_MIN = 6; // el alto más chico (un repo de unos KB, o uno sin commits)…
  const H_MAX = 90; // …y el más grande (unos 4 GB o más)
  const CROWN_MIN = 4; // el radio de la copa con una sola rama…
  const CROWN_MAX = 26; // …y con unas 120 o más
  const BARE = 0.24; // el tronco pelado: el commit más viejo que se ve queda a esta fracción del alto
  const MAX_NODES = 3000; // commits por árbol (los más nuevos)
  const RIPPLE = 2600; // lo que dura la onda de una novedad
  const NEWS = 4000; // lo que el rótulo de un repo queda encendido tras una novedad
  const AMBIENT_MS = 31; // con algo moviéndose solo, se dibuja a ~30 fps
  const FIREFLIES = 160; // las luciérnagas de la noche, a ras de suelo (de día no hay nada flotando)
  const PINES = 170; // los pinos del borde del bosque (decorado: no son repos)
  const GRASS = 12000; // matas de pasto en el claro (se ven solo de cerca)
  const MAX_LIMBS = 120; // gajos por árbol: con más ramas, se dibuja una de cada tantas
  const MAX_WOOD = 20000; // tramos de madera entre todos los árboles (gajos, ramitas y ramas de la copa)
  const MAX_LEAVES = 70000; // tarjetas de hojas entre todos los árboles
  const TAPER = 0.8; // lo que se afina la madera en cada tramo: la punta de uno es el pie del siguiente
  const EYE = 1.7; // la altura de los ojos de quien camina por el bosque
  const WALK = 6; // lo que camina en un segundo…
  const RUN = 15; // …y lo que corre (con Mayús)
  const TURN = 1.9; // lo que gira con las flechas, en radianes por segundo
  const LOOK = 0.0022; // lo que gira la cabeza por cada píxel que se mueve el mouse capturado
  const LOOK_JUMP = 250; // un movimiento de más píxeles que esto de una vez es un salto del mouse, no un giro
  const PITCH = 1.2; // lo más que sube o baja la cabeza (no se da vuelta)
  const SEED = 0x6b1a7e; // la semilla del mundo: siempre el mismo relieve, los mismos pinos
  const motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const reduceMotion = () => !!motionQuery?.matches;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const r1 = (x) => Math.round(x * 1000) / 1000;
  const byDepth = (a, b) => !!a.r.of - !!b.r.of || a.z - b.z; // los letreros de los proyectos, al final
  const NEAR = 75; // a cuántos metros se lee el nombre de un árbol sin alto…
  const NEAR_TALL = 1.2; // …y cuántos más por cada metro de alto: uno grande se mira desde más lejos
  const NEAR_KEEP = 1.1; // un nombre que ya se ve aguanta un poco más lejos, para que no parpadee en el borde
  const STEM = 14; // el largo del tallo de un rótulo, en píxeles, cuando no tiene que esquivar a otro

  /** `?all=3d`: la vista conjunta abre en 3D; `?all=2d` (o cards, tarjetas), con las tarjetas. null si no lo dice. */
  function viewParam(q) {
    const v = String(q?.get?.('all') ?? '').trim();
    if (/^3d$/i.test(v)) return '3d';
    if (/^(2d|cards|tarjetas)$/i.test(v)) return '2d';
    return null;
  }

  /** El tamaño del árbol de un repo, de sus cifras ({ commits, branches, allBranches, sizeKB }):
      `height`, su alto, por el tamaño en disco (cada diez veces más, 1,7 veces más alto: 40 KB dan 7, 30 MB 31 y 2 GB 79)
      o, si no se sabe, por sus commits; `crown`, el radio de la copa, por sus ramas (todas, aunque no estén cargadas);
      `trunk`, el radio del pie del tronco, que crece con el alto y con la historia. `by` dice de dónde salió el alto
      ('size' o 'commits'). Una escala logarítmica pura apretaba los grandes: 2 GB se veía apenas más alto que 200 MB. */
  function measure(s) {
    const commits = Math.max(0, Number(s?.commits) || 0);
    const branches = Math.max(1, Number(s?.allBranches) || 0, Number(s?.branches) || 0);
    const kb = Number(s?.sizeKB) > 0 ? Number(s.sizeKB) : null;
    const height = clamp(kb != null ? 3.2 * Math.pow(kb, 0.22) : 4.5 * Math.pow(commits, 0.33), H_MIN, H_MAX);
    const crown = clamp(CROWN_MIN + 2.1 * Math.sqrt(branches - 1), CROWN_MIN, CROWN_MAX);
    const trunk = clamp(0.25 + height * 0.024 + 0.1 * Math.log10(1 + commits), 0.35, 2.8);
    return { height: r1(height), crown: r1(crown), trunk: r1(trunk), by: kb != null ? 'size' : 'commits' };
  }

  /** ¿Está la cámara lo bastante cerca de un árbol (a `d` de su mitad, con `height` de alto) para que salga su nombre?
      `was`: si ya se veía. */
  function near(d, height, was = false) {
    return d <= (NEAR + NEAR_TALL * height) * (was ? NEAR_KEEP : 1);
  }

  /** El tamaño en disco para el rótulo: [valor, unidad] con la unidad de Intl ('kilobyte', 'megabyte', 'gigabyte'),
      con un decimal desde los MB. null si no se sabe. */
  function sizeParts(kb) {
    kb = Number(kb);
    if (!(kb > 0)) return null;
    if (kb < 1024) return [Math.max(1, Math.round(kb)), 'kilobyte'];
    if (kb < 1024 * 1024) return [Math.round((kb / 1024) * 10) / 10, 'megabyte'];
    return [Math.round((kb / 1024 / 1024) * 10) / 10, 'gigabyte'];
  }

  /** Dónde va cada árbol en el suelo ([x, z], en el orden de `radii`, el radio de la copa de cada uno): el más grande al
      centro y los demás, de mayor a menor, en el primer lugar libre de una espiral de girasol, con `gap` de aire entre
      dos copas. Un número `n` en vez de la lista: `n` árboles de copa mínima. */
  function place(radii, gap = GAP) {
    if (typeof radii === 'number') radii = Array.from({ length: Math.max(0, Math.floor(radii) || 0) }, () => CROWN_MIN);
    const n = radii.length;
    const out = new Array(n);
    const order = radii.map((_, i) => i).sort((a, b) => radii[b] - radii[a] || a - b);
    const done = [];
    for (const i of order) {
      const r = Math.max(0, Number(radii[i]) || 0);
      if (!done.length) {
        out[i] = [0, 0];
        done.push([0, 0, r]);
        continue;
      }
      for (let k = 1; ; k++) {
        const d = 1.5 * Math.sqrt(k);
        const x = Math.cos(k * GOLDEN) * d;
        const z = Math.sin(k * GOLDEN) * d;
        if (done.every(([px, pz, pr]) => Math.hypot(x - px, z - pz) >= r + pr + gap)) {
          out[i] = [r1(x), r1(z)];
          done.push([x, z, r]);
          break;
        }
      }
    }
    return out;
  }

  /** Lo mismo con los repos agrupados en proyectos: `groups` es el de cada árbol ('' = sin proyecto). Cada proyecto es una
      arboleda, repartida como `place`, y las arboledas se reparten igual entre ellas, con un claro de por medio. */
  function placeGroups(radii, groups, gap = GAP) {
    const by = new Map();
    radii.forEach((_, i) => by.set(groups[i], [...(by.get(groups[i]) || []), i]));
    if (by.size < 2) return place(radii, gap);
    const groves = [...by.values()].map((ids) => {
      const at = place(ids.map((i) => radii[i]), gap);
      return { ids, at, r: Math.max(...at.map(([x, z], j) => Math.hypot(x, z) + (Number(radii[ids[j]]) || 0))) };
    });
    const mid = place(groves.map((g) => g.r), gap * 4);
    const out = new Array(radii.length);
    groves.forEach((g, n) => g.ids.forEach((i, j) => (out[i] = [r1(mid[n][0] + g.at[j][0]), r1(mid[n][1] + g.at[j][1])])));
    return out;
  }

  /** El carril de una rama alrededor del tronco ([x, z]): el 0 (la rama por defecto) al centro, los demás en espiral. */
  function lane(row, c = 1.6) {
    if (row <= 0) return [0, 0];
    const r = c * Math.sqrt(row);
    const a = row * GOLDEN + Math.PI / 2;
    return [Math.cos(a) * r, Math.sin(a) * r];
  }

  /** El árbol de un repo, en sus coordenadas (el tronco en x = z = 0, el suelo en y = 0), a partir del layout de su grafo
      (GB.Layout) y de su tamaño (`measure`): sus `max` commits más nuevos ({ sha, x, y, z, row, color, head }: `head`, la
      punta de una rama), del más viejo, sobre el tronco pelado, al más nuevo, en lo alto; las ramas se abren hacia afuera
      a medida que suben (la copa tiene forma de copa) hasta el radio de la copa. Las aristas ({ a, b, color, kind, limb }):
      `limb`, entre dos ramas (donde una sale de otra o vuelve a ella), que se dibuja como un gajo. `top`: la altura del
      commit más nuevo; `trunkTop`: la del más nuevo de la rama por defecto; `radius`: lo que se abre la copa. */
  function tree(L, m = measure(null), { max = MAX_NODES } = {}) {
    const all = L?.nodes || [];
    const kept = all.length > max ? [...all].sort((a, b) => b.x - a.x).slice(0, max) : all;
    const y0 = m.height * BARE;
    if (!kept.length) return { nodes: [], edges: [], limbs: [], top: r1(m.height * 0.6), trunkTop: r1(m.height * 0.6), radius: 0, y0: r1(y0), ...m };
    let minX = Infinity;
    let maxX = -Infinity;
    for (const n of kept) {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
    }
    const rows = Math.max(1, (L.rows?.length || 1) - 1);
    const c = (m.crown * 0.78) / Math.sqrt(rows);
    // las ramas suben al salir del tronco (un gajo de verdad no sale horizontal): se les guarda ese alto arriba
    const reserve = (L.rows?.length || 1) > 1 ? Math.min(m.crown * 0.6, (m.height - y0) * 0.3) : 0;
    const step = maxX > minX ? (m.height - y0 - reserve) / (maxX - minX) : 0;
    const heads = new Set((L.heads || []).map((h) => h.sha));
    const at = new Map();
    let radius = 0;
    let top = 0;
    let trunkTop = 0;
    const nodes = kept.map((n) => {
      let y = maxX > minX ? y0 + (n.x - minX) * step : m.height - reserve;
      const f = (y - y0) / Math.max(1e-6, m.height - reserve - y0);
      const [lx, lz] = lane(n.row, c);
      let spread = 0.45 + 0.55 * f; // lo de abajo, más cerca del tronco: la copa se abre hacia arriba
      const d = Math.hypot(lx, lz);
      if (n.row) {
        // nunca adentro del tronco (con su pie que se abre): una rama metida en él se ve como un tramo suelto
        const fy = clamp(y / m.height, 0, 1);
        const skin = m.trunk * (1 - 0.8 * fy) * (1 + 0.95 * Math.exp(-fy * 20)) + 0.6;
        if (d * spread < skin) spread = skin / Math.max(1e-6, d);
        y += Math.min(reserve, d * spread * 0.65);
      }
      const p = { sha: n.sha, x: r1(lx * spread), y: r1(y), z: r1(lz * spread), row: n.row || 0, color: n.color, head: heads.has(n.sha) };
      radius = Math.max(radius, Math.hypot(p.x, p.z));
      top = Math.max(top, p.y);
      if (!p.row) trunkTop = Math.max(trunkTop, p.y);
      at.set(n.sha, p);
      return p;
    });
    const edges = [];
    for (const e of L.edges || []) {
      const a = e.from && at.get(e.from);
      const b = e.to && at.get(e.to);
      if (!a || !b) continue;
      edges.push({ a: [a.x, a.y, a.z], b: [b.x, b.y, b.z], color: e.color, kind: e.kind, limb: a.row !== b.row, trunk: !a.row && !b.row });
    }
    return { nodes, edges, limbs: limbsOf(nodes, L.edges || [], at, y0), top: r1(top), trunkTop: r1(trunkTop || Math.min(top, y0 + 1)), radius: r1(radius), y0: r1(y0), ...m };
  }

  /** Cada rama de un árbol salvo la por defecto (que es el tronco), para dibujarla como un gajo: { row, color, n,
      parent, from, tip }. `from`, el commit de otra rama del que nació (la arista `fork`; si no está a la vista, una que
      llegue de otro carril; si tampoco, el tronco a la altura de su primer commit), y `parent`, el carril de ese commit;
      `tip`, su commit más nuevo (y `color`, el de él); `n`, sus commits a la vista. En el orden de los carriles. */
  function limbsOf(nodes, edges, at, y0) {
    const rows = new Map();
    for (const p of nodes) {
      if (!p.row) continue;
      const b = rows.get(p.row);
      if (!b) rows.set(p.row, { row: p.row, n: 1, low: p, tip: p });
      else {
        b.n++;
        if (p.y < b.low.y) b.low = p;
        if (p.y >= b.tip.y) b.tip = p;
      }
    }
    const fork = new Map();
    for (const e of edges) {
      const a = e.from && at.get(e.from);
      const b = e.to && at.get(e.to);
      if (!a || !b || !b.row || a.row === b.row) continue;
      const rank = (e.kind === 'fork' ? 0 : 1e6) + b.y; // la bifurcación manda sobre una fusión; entre iguales, la más baja
      const f = fork.get(b.row);
      if (!f || rank < f.rank) fork.set(b.row, { a, rank });
    }
    return [...rows.values()]
      .sort((p, q) => p.row - q.row)
      .map((b) => {
        const f = fork.get(b.row)?.a;
        const from = f ? [f.x, f.y, f.z] : [0, r1(Math.max(y0, b.low.y - 1.5)), 0];
        return { row: b.row, color: b.tip.color, n: b.n, parent: f ? f.row : 0, from, tip: [b.tip.x, b.tip.y, b.tip.z] };
      });
  }

  /* ---------- relieve: ruido de valor con semilla (el mismo en cada carga) ---------- */

  function hash(x, y) {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + SEED) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function noise(x, y) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy);
    const b = hash(ix + 1, iy);
    const c = hash(ix, iy + 1);
    const d = hash(ix + 1, iy + 1);
    return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
  }
  function fbm(x, y) {
    let s = 0;
    let a = 0.5;
    for (let i = 0; i < 4; i++) {
      s += a * noise(x, y);
      x = x * 2.03 + 17.1;
      y = y * 2.03 - 9.7;
      a *= 0.5;
    }
    return s / 0.9375;
  }
  /** La semilla de un repo, de su clave: su árbol sale igual en cada carga. */
  function seedOf(key) {
    return [...String(key)].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) | 0, 7) >>> 0;
  }
  /** Un generador con semilla (mulberry32): el mismo bosque en cada carga. */
  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** La altura del suelo en (x, z): un prado con lomas suaves que se aplana en el claro de cada árbol (`trees`:
      [{ x, z, crown }]) y, pasado el borde del bosque (`span`, lo que ocupa), cerros que crecen hasta el horizonte. */
  function relief(x, z, trees, span) {
    let clear = Infinity;
    for (const t of trees) clear = Math.min(clear, Math.hypot(x - t.x, z - t.z) - t.crown - 3);
    const r = Math.hypot(x, z);
    const roll = (fbm(x / 42, z / 42) - 0.45) * 6 * smooth(0, 16, clear);
    const far = smooth(span + 25, span * 2.4 + 160, r);
    const hill = far * Math.pow(fbm(x / 120 + 7.3, z / 120 - 3.1), 1.5) * (30 + r * 0.16);
    return roll + hill;
  }

  /** Lo que se dibuja de un árbol de `tree`: la madera en tramos ({ a, b, w, color, k }: de `a` a `b`, con el grosor `w`
      al pie, que se afina hasta TAPER·w en la punta, teñida con `k` del color de la rama `color`) y las hojas en manojos
      ({ p, s }: dónde y de qué tamaño). Cada rama del repo es un gajo que sale de la madera de la que nació (el tronco u
      otro gajo, si se dibujó) y sube en curva hasta su punta, con ramitas a los lados y un manojo en cada punta; unas
      ramas de la copa, sin color, y un domo de hojas sobre el tronco completan el árbol (un repo de una sola rama también
      es un árbol, no un palo). Con más de `maxLimbs` ramas, se dibuja una de cada tantas. `center`: el centro de la copa
      (para sombrearla, más oscura adentro). Con la semilla `seed`, el mismo árbol en cada carga. */
  function skeleton(t, seed = 1, { maxLimbs = MAX_LIMBS } = {}) {
    const segs = [];
    const tufts = [];
    if (!t) return { segs, tufts, center: [0, 0, 0] };
    const rand = rng(seed);
    const trunkH = Math.max(1, t.trunkTop + 0.6);
    // el radio del tronco a una altura: el mismo perfil que su malla (con el pie que se abre en raíces)
    const trunkW = (y) => {
      const f = clamp(y / trunkH, 0, 1);
      return t.trunk * (1 - 0.8 * f) * (1 + 0.95 * Math.exp(-f * 20));
    };
    const leaf = clamp(t.crown * 0.13 + 1.6, 2, 5.2); // el tamaño de un manojo de hojas
    const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
    const unit = (v) => {
      const l = Math.hypot(v[0], v[1], v[2]) || 1;
      return [v[0] / l, v[1] / l, v[2] / l];
    };
    // hacia afuera del eje del árbol, en horizontal: hacia donde se abre la copa en ese punto
    const outward = (p) => {
      const d = Math.hypot(p[0], p[2]);
      if (d > 1e-3) return [p[0] / d, 0, p[2] / d];
      const a = rand() * Math.PI * 2;
      return [Math.cos(a), 0, Math.sin(a)];
    };
    /** La curva de un gajo (una Bézier de tres puntos, con un leve vaivén `wob` a mitad de camino): dónde va en s ∈ [0, 1]. */
    const curve = (F, C, T, wob) => (s) => {
      const u = 1 - s;
      const k = Math.sin(Math.PI * s);
      return [0, 1, 2].map((i) => u * u * F[i] + 2 * u * s * C[i] + s * s * T[i] + wob[i] * k);
    };
    /** Una ramita que sale de `p` hacia `dir`, de largo `l` y grosor `w`, que se dobla hacia arriba, con su manojo. */
    const twig = (p, dir, l, w, color, k, s) => {
      const m = [p[0] + dir[0] * l * 0.55, p[1] + dir[1] * l * 0.55, p[2] + dir[2] * l * 0.55];
      const d2 = unit([dir[0], dir[1] + 0.45, dir[2]]);
      const e = [m[0] + d2[0] * l * 0.45, m[1] + d2[1] * l * 0.45, m[2] + d2[2] * l * 0.45];
      segs.push({ a: p, b: m, w, color, k }, { a: m, b: e, w: w * TAPER, color, k });
      tufts.push({ p: e, s });
    };
    /** Un gajo de F a T por el punto de control C, con sus ramitas y sus hojas: su curva `P` y su grosor `W` en s (para
        colgarle otros). */
    const limb = (F, C, T, w0, color, k) => {
      const len = Math.hypot(...sub(T, F));
      const side = unit([rand() - 0.5, (rand() - 0.5) * 0.4, rand() - 0.5]);
      const P = curve(
        F,
        C,
        T,
        side.map((v) => v * len * 0.06),
      );
      const n = clamp(Math.round(len / 3.5), 2, 6);
      let prev = P(0);
      for (let i = 1; i <= n; i++) {
        const next = P(i / n);
        segs.push({ a: prev, b: next, w: w0 * Math.pow(TAPER, i - 1), color, k });
        prev = next;
      }
      const W = (s) => w0 * Math.pow(TAPER, clamp(s, 0, 1) * n);
      // la punta, con su manojo un poco hacia afuera: queda en el borde de la copa
      const o = outward(T);
      tufts.push({ p: [T[0] + o[0] * leaf * 0.3, T[1] + leaf * 0.15, T[2] + o[2] * leaf * 0.3], s: leaf * 1.1 });
      const nt = clamp(Math.floor(len / 5), 1, 4);
      for (let j = 0; j < nt; j++) {
        const s = 0.4 + (0.52 * (j + 0.3 + rand() * 0.6)) / nt;
        const p = P(s);
        const tan = unit(sub(P(Math.min(1, s + 0.05)), P(Math.max(0, s - 0.05))));
        const q = outward(p);
        const a = Math.atan2(q[2], q[0]) + (rand() - 0.5) * 2.4;
        const dir = unit([Math.cos(a) * 0.9 + tan[0] * 0.3, 0.45 + rand() * 0.5 + tan[1] * 0.3, Math.sin(a) * 0.9 + tan[2] * 0.3]);
        twig(p, dir, clamp(len * (0.2 + rand() * 0.15), 1.2, leaf * 3), Math.max(0.03, W(s) * 0.55), color, k, leaf * (0.8 + rand() * 0.35));
      }
      // y a lo largo de su mitad de afuera, para que la copa sea una masa y no pompones en palitos
      for (const s of len > 6 ? [0.55, 0.75, 0.9] : [0.75]) {
        const p = P(s);
        const q = outward(p);
        tufts.push({ p: [p[0] + q[0] * leaf * 0.35, p[1] + leaf * 0.1, p[2] + q[2] * leaf * 0.35], s: leaf * (0.8 + rand() * 0.25) });
      }
      return { P, W };
    };

    // las ramas del repo, de abajo arriba: así el gajo del que sale otro ya está (su curva no pasa por sus commits)
    const all = t.limbs || [];
    const step = Math.max(1, Math.ceil(all.length / Math.max(1, maxLimbs)));
    const shown = all.filter((_, i) => i % step === 0).sort((a, b) => a.from[1] - b.from[1] || a.row - b.row);
    const drawn = new Map();
    for (const b of shown) {
      const T = b.tip;
      const par = b.parent ? drawn.get(b.parent) : null;
      let F;
      let wMax;
      if (par) {
        // sobre la curva de su padre, a la altura en que nació (como fracción del alto de ese gajo)
        const s = clamp((b.from[1] - par.y0) / Math.max(1e-6, par.y1 - par.y0), 0.15, 0.95);
        F = par.P(s);
        wMax = par.W(s) * 0.8;
      } else {
        F = [0, b.from[1], 0];
        wMax = trunkW(F[1]) * 0.6;
      }
      const d = sub(T, F);
      // sale hacia afuera y después sube: el punto de control, casi en la vertical de la punta y poco más alto que el pie
      const C = [F[0] + d[0] * 0.8, F[1] + d[1] * 0.22, F[2] + d[2] * 0.8];
      if (Math.hypot(d[0], d[2]) < 1) {
        const o = outward(T);
        const push = Math.min(3, Math.abs(d[1]) * 0.15);
        C[0] += o[0] * push;
        C[2] += o[2] * push;
      }
      const w0 = Math.max(0.05, Math.min(wMax, clamp(0.1 + t.trunk * 0.16 + 0.05 * Math.log2(1 + (b.n || 1)), 0.08, t.trunk * 0.6)));
      const g = limb(F, C, T, w0, b.color, 0.22);
      drawn.set(b.row, { ...g, y0: b.from[1], y1: T[1] });
    }

    // las ramas de la copa (sin color: no son ramas del repo) alrededor de la punta del tronco, y el tronco que sigue
    // hacia arriba dentro de la copa
    const lone = shown.length < 3;
    const top = t.trunkTop;
    const base = Math.max(t.y0 || 0, top * 0.45);
    const ns = shown.length >= 8 ? 2 : lone ? 5 : 3;
    const reach = t.crown * (lone ? 0.62 : 0.5);
    for (let j = 0; j < ns; j++) {
      const y = base + (top - base) * (0.35 + rand() * 0.55);
      const a = (j / ns) * Math.PI * 2 + rand() * 0.9;
      const F = [0, y, 0];
      const T = [Math.cos(a) * reach, y + reach * (0.55 + rand() * 0.35), Math.sin(a) * reach];
      const C = [Math.cos(a) * reach * 0.55, y + reach * 0.18, Math.sin(a) * reach * 0.55];
      limb(F, C, T, Math.max(0.06, trunkW(y) * 0.55), null, 0);
    }
    const R = t.crown * (lone ? 0.55 : 0.38) + leaf * 0.3;
    segs.push({ a: [0, top * 0.9, 0], b: [0, top + R * 0.55, 0], w: Math.max(0.06, trunkW(top * 0.9) * 1.1), color: null, k: 0 });
    // un domo de hojas sobre la punta del tronco: con pocas ramas, es la copa entera
    const nd = lone ? 6 + Math.round(t.crown * 1.4) : 4 + Math.round(t.crown * 0.6);
    for (let j = 0; j < nd; j++) {
      const u = rand() * Math.PI * 2;
      const v = Math.acos(1 - rand() * 1.3); // del cenit hasta algo bajo el ecuador
      const r = R * (0.55 + rand() * 0.45);
      tufts.push({ p: [Math.sin(v) * Math.cos(u) * r, top + leaf * 0.4 + Math.cos(v) * r * 0.75, Math.sin(v) * Math.sin(u) * r], s: leaf * (0.9 + rand() * 0.4) });
    }
    const center = [0, 0, 0];
    for (const f of tufts) for (let i = 0; i < 3; i++) center[i] += f.p[i] / tufts.length;
    return { segs, tufts, center };
  }

  /** Mirar a pie: el puntero se movió (dx, dy) píxeles y cada uno gira `k` radianes. Como en un juego en primera
      persona, a la derecha mira a la derecha y hacia arriba mira hacia arriba (no se arrastra el mundo, como en la vista
      de arriba: a pie eso se siente al revés). Un salto absurdo (el que a veces da el mouse capturado al volver de otra
      ventana) no se cuenta. Devuelve [yaw, pitch]; con `yaw` 0 se mira hacia -z y adelante es (-sen yaw, -cos yaw). */
  function look(yaw, pitch, dx, dy, k) {
    if (!(Math.abs(dx) <= LOOK_JUMP && Math.abs(dy) <= LOOK_JUMP)) return [yaw, pitch];
    return [yaw - dx * k, clamp(pitch - dy * k, -PITCH, PITCH)];
  }

  /** Un paso de quien camina por el bosque, hasta (x, z): sin atravesar troncos ni pinos (`obstacles`: [{ x, z, r }],
      el radio que no se puede pisar) ni alejarse del centro más que `limit`. Devuelve [x, z] ya corrido. */
  function collide(x, z, obstacles = [], limit = Infinity) {
    // entre dos troncos juntos, salir de uno puede meter en el otro: se empuja de nuevo hasta que ninguno lo contenga
    for (let pass = 0, pushed = true; pushed && pass < 12; pass++) {
      pushed = false;
      for (const o of obstacles) {
        const dx = x - o.x;
        const dz = z - o.z;
        const d = Math.hypot(dx, dz);
        if (d >= o.r - 1e-9) continue;
        pushed = true;
        if (d < 1e-6) x = o.x + o.r;
        else {
          x = o.x + (dx / d) * o.r;
          z = o.z + (dz / d) * o.r;
        }
      }
    }
    const d = Math.hypot(x, z);
    if (d > limit) {
      x *= limit / d;
      z *= limit / d;
    }
    return [x, z];
  }

  /** ¿Se puede dibujar en 3D? El canvas y el contexto ya creados (crear otro cuesta), o null. */
  function probe() {
    if (!window.THREE || !THREE.OrbitControls) return null;
    try {
      const canvas = document.createElement('canvas');
      const attrs = { alpha: true, depth: true, stencil: true, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'default', failIfMajorPerformanceCaveat: false };
      const context = canvas.getContext('webgl2', attrs) || canvas.getContext('webgl', attrs);
      return context ? { canvas, context } : null;
    } catch {
      return null;
    }
  }

  /** Un círculo difuso en un lienzo: `stops` son [posición, alfa] del centro al borde (el último, 0: sin aro). */
  function softTexture(stops, size = 64) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    const h = size / 2;
    const grad = g.createRadialGradient(h, h, 0, h, h, h);
    for (const [at, a] of stops) grad.addColorStop(at, `rgba(255,255,255,${a})`);
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return new THREE.CanvasTexture(c);
  }

  /* El cielo: del color del horizonte (el de la niebla, así el suelo se funde con él) al del cenit, con el resplandor
     del sol (de la luna, de noche) hacia donde viene la luz. */
  const SKY_VS = `
    varying vec3 vDir;
    void main() {
      vDir = normalize( position );
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }`;
  const SKY_FS = `
    uniform vec3 uZenith;
    uniform vec3 uHorizon;
    uniform vec3 uSunCol;
    uniform vec3 uSun;
    uniform float uGlow;
    varying vec3 vDir;
    void main() {
      vec3 d = normalize( vDir );
      float up = clamp( d.y, 0.0, 1.0 );
      vec3 col = mix( uHorizon, uZenith, pow( up, 0.42 ) );
      float s = max( dot( d, uSun ), 0.0 );
      col += uSunCol * ( pow( s, 260.0 ) * 0.9 + pow( s, 24.0 ) * 0.35 + pow( s, 3.0 ) * 0.1 ) * uGlow;
      // un poco de ruido: sin él, el degradado largo hace bandas
      col += ( fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - 0.5 ) / 255.0;
      gl_FragColor = vec4( col, 1.0 );
    }`;

  /** Le suma a un material de puntos lo que no trae: un alfa por punto (`aAlpha`) que se prende y se apaga, cada uno a
      su ritmo, y que derive (las luciérnagas). Pegado a la cámara, un punto se achica hasta desaparecer: si no, es una
      mancha que tapa todo. */
  function extendPoints(mat, u, name) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = u.time;
      let vs = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;\nattribute float aAlpha; attribute vec3 aSeed; varying float vAlpha;');
      vs = vs.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n transformed += vec3( sin( uTime * 0.21 + aSeed.x * 6.28 ) * 3.0, sin( uTime * 0.37 + aSeed.y * 6.28 ) * 0.6, cos( uTime * 0.17 + aSeed.z * 6.28 ) * 3.0 );',
      );
      vs = vs.replace(
        '#include <fog_vertex>',
        '#include <fog_vertex>\n gl_PointSize = max( min( gl_PointSize, 160.0 ), 2.0 ) * smoothstep( 2.0, 9.0, -mvPosition.z );\n vAlpha = aAlpha * ( 0.15 + 0.85 * smoothstep( -0.2, 1.0, sin( uTime * ( 0.8 + aSeed.y ) + aSeed.x * 40.0 ) ) );',
      );
      shader.vertexShader = vs;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vAlpha;')
        .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse, opacity * vAlpha );');
    };
    mat.customProgramCacheKey = () => 'gb-allspace-' + name;
    return mat;
  }

  /** Las hojas y el pasto: tarjetas con su textura recortada (alphaTest), de dos caras, que se iluminan igual de los dos
      lados (si no, la mitad sale negra). Las hojas, como si fueran la superficie de la copa: su normal es `aOut` (hacia
      afuera de la copa, una por tarjeta), no la de la tarjeta, así la copa tiene volumen y no un brillo de papel picado.
      El viento: la copa entera se mece en ondas, más arriba más (se mueve en el mundo, después de ubicar cada tarjeta:
      las de un manojo van juntas); con `grass`, solo la punta de cada mata. */
  function extendFoliage(mat, u, name, { grass = false } = {}) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = u.time;
      let vs = shader.vertexShader.replace('#include <common>', `#include <common>\nuniform float uTime;\n${grass ? '' : 'attribute vec3 aOut;'}`);
      if (!grass) vs = vs.replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal = normalize( normalMatrix * aOut );');
      // el pasto, solo de cerca: de lejos una mata es una mota clara (y no hace falta)
      if (grass)
        vs = vs.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
            float gd = -( modelViewMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).z;
            transformed *= 1.0 - smoothstep( 38.0, 62.0, gd );
          #endif`,
        );
      vs = vs.replace(
        '#include <project_vertex>',
        `vec4 mvPosition = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
        #endif
        ${grass ? 'float ph = mvPosition.x * 0.31 + mvPosition.z * 0.17;\n float k = 0.16 * position.y;' : 'float ph = mvPosition.x * 0.06 + mvPosition.z * 0.045;\n float k = 0.05 + 0.004 * mvPosition.y;'}
        mvPosition.x += ( sin( uTime * 1.1 + ph ) + 0.3 * sin( uTime * 2.9 + ph * 3.1 ) ) * k;
        mvPosition.z += cos( uTime * 0.8 + ph * 1.3 ) * k * 0.7;
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`,
      );
      shader.vertexShader = vs;
      // y lo que pasa el recorte, opaco: el lienzo es transparente, y un borde de hoja con alfa a medias dejaba ver el
      // fondo de la página (de día, un contorno blanco en cada hoja)
      shader.fragmentShader = shader.fragmentShader
        .replace('( gl_FrontFacing ) ? vLightFront : vLightBack', 'vLightFront')
        .replace('( gl_FrontFacing ) ? vIndirectFront : vIndirectBack', 'vIndirectFront')
        .replace('#include <alphatest_fragment>', '#include <alphatest_fragment>\n diffuseColor.a = 1.0;');
    };
    mat.customProgramCacheKey = () => 'gb-allspace-' + name;
    return mat;
  }

  /** La corteza a la escala de cada tramo de madera: la textura se repite alrededor según su grosor y a lo largo según
      su largo (cada instancia lleva su escala en su matriz), así un tronco de 90 no la estira en pliegues lisos. */
  function extendBark(mat, name) {
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        #if defined( USE_UV ) && defined( USE_INSTANCING )
          vUv.x *= max( 1.0, floor( length( instanceMatrix[ 0 ].xyz ) * 2.5 + 0.5 ) );
          vUv.y *= max( 1.0, length( instanceMatrix[ 1 ].xyz ) * 0.3 );
        #endif`,
      );
    };
    mat.customProgramCacheKey = () => 'gb-allspace-' + name;
    return mat;
  }

  /** Una textura pintada con código en un lienzo (`paint(g, size, rand)`, con la semilla del mundo). Donde no hay
      pintura, el color es `fill` y no negro: al achicarse (mipmaps) los bordes de una hoja no se oscurecen. Las filas se
      invierten: lo de abajo del lienzo queda abajo en la malla. Repetible con `wrap`. */
  function painted(size, paint, { fill = [200, 200, 200], wrap = false, seed = 1 } = {}) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d', { willReadFrequently: true });
    paint(g, size, rng(SEED ^ seed));
    const img = g.getImageData(0, 0, size, size).data;
    const data = new Uint8Array(img.length);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        const o = ((size - 1 - y) * size + x) * 4;
        const a = img[i + 3];
        data[o] = a ? img[i] : fill[0];
        data[o + 1] = a ? img[i + 1] : fill[1];
        data[o + 2] = a ? img[i + 2] : fill[2];
        data[o + 3] = a;
      }
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    if (wrap) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  /** Un ramito de hojas (claras: el color lo pone cada tarjeta), tupido, con su nervio y unas ramitas, dentro de un
      círculo (la copa no tiene bordes cuadrados): más oscuras hacia el centro, donde se tapan unas a otras. Hojas grandes
      para el tamaño de la tarjeta: hojas chicas dejan huecos de un píxel, que de lejos se ven como motas de cielo. */
  function paintLeaves(g, n, rand) {
    const c = n / 2;
    g.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const a = rand() * Math.PI * 2;
      g.strokeStyle = 'rgb(96,84,72)';
      g.lineWidth = n * 0.014;
      g.beginPath();
      g.moveTo(c, c);
      g.quadraticCurveTo(c + Math.cos(a + 0.3) * n * 0.2, c + Math.sin(a + 0.3) * n * 0.2, c + Math.cos(a) * n * 0.4, c + Math.sin(a) * n * 0.4);
      g.stroke();
    }
    for (let i = 0; i < 120; i++) {
      const f = Math.sqrt((i + rand()) / 120); // de adentro hacia afuera: las de afuera quedan encima
      const r = f * n * 0.36;
      const a = rand() * Math.PI * 2;
      const len = n * (0.12 + rand() * 0.08);
      const wid = len * (0.42 + rand() * 0.14);
      const l = 46 + f * 24 + rand() * 12;
      g.save();
      g.translate(c + Math.cos(a) * r, c + Math.sin(a) * r);
      g.rotate(a + (rand() - 0.5) * 1.2);
      g.fillStyle = `hsl(${72 + rand() * 34}, ${26 + rand() * 22}%, ${l}%)`;
      g.beginPath();
      g.moveTo(-len / 2, 0);
      g.quadraticCurveTo(0, -wid, len / 2, 0);
      g.quadraticCurveTo(0, wid, -len / 2, 0);
      g.fill();
      g.strokeStyle = `hsla(80, 20%, ${l - 14}%, 0.4)`;
      g.lineWidth = n * 0.004;
      g.beginPath();
      g.moveTo(-len / 2, 0);
      g.lineTo(len / 2, 0);
      g.stroke();
      g.restore();
    }
  }

  /** Corteza: surcos a lo largo, que se repiten sin costura (cada trazo se pinta también corrido un lienzo). */
  function paintBark(g, n, rand) {
    g.fillStyle = 'rgb(214,210,204)';
    g.fillRect(0, 0, n, n);
    for (let i = 0; i < 90; i++) {
      const x = rand() * n;
      const y = rand() * n;
      const h = n * (0.25 + rand() * 0.6);
      const w = 1 + rand() * n * 0.035;
      const dark = rand() < 0.75;
      g.strokeStyle = dark ? `rgba(70,62,54,${0.25 + rand() * 0.5})` : `rgba(255,250,240,${0.2 + rand() * 0.3})`;
      g.lineWidth = w;
      const bend = (rand() - 0.5) * n * 0.06;
      for (const dx of [-n, 0, n])
        for (const dy of [-n, 0, n]) {
          g.beginPath();
          g.moveTo(x + dx, y + dy);
          g.quadraticCurveTo(x + dx + bend, y + dy + h / 2, x + dx, y + dy + h);
          g.stroke();
        }
    }
  }

  /** Una mata de pasto: hojas finas que salen de abajo, algo inclinadas. */
  function paintGrass(g, n, rand) {
    for (let i = 0; i < 34; i++) {
      const x = n * (0.12 + rand() * 0.76);
      const h = n * (0.45 + rand() * 0.5);
      const lean = (rand() - 0.5) * n * 0.35;
      const w = n * (0.018 + rand() * 0.02);
      g.fillStyle = `hsl(${74 + rand() * 30}, ${18 + rand() * 20}%, ${34 + rand() * 30}%)`;
      g.beginPath();
      g.moveTo(x - w, n);
      g.quadraticCurveTo(x - w * 0.5 + lean * 0.3, n - h * 0.5, x + lean, n - h);
      g.quadraticCurveTo(x + w * 0.5 + lean * 0.3, n - h * 0.5, x + w, n);
      g.fill();
    }
  }

  /** El detalle del suelo de cerca: motas y briznas claras y oscuras sobre gris claro (el color lo pone cada vértice). */
  function paintGround(g, n, rand) {
    g.fillStyle = 'rgb(222,222,222)';
    g.fillRect(0, 0, n, n);
    for (let i = 0; i < 2600; i++) {
      const x = rand() * n;
      const y = rand() * n;
      const v = Math.round(150 + rand() * 105);
      g.fillStyle = `rgba(${v},${v},${v},${0.35 + rand() * 0.5})`;
      const a = rand() * Math.PI;
      const l = 1 + rand() * 4;
      g.save();
      g.translate(x, y);
      g.rotate(a);
      g.fillRect(-l / 2, -0.6, l, 1.2);
      g.restore();
    }
  }

  /** Une geometrías con índices conservando sus normales (sombreado suave) y su color de vértice. */
  function mergeIndexed(geos) {
    const n = geos.reduce((a, g) => a + g.attributes.position.count, 0);
    const pos = new Float32Array(n * 3);
    const nor = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const idx = [];
    let o = 0;
    for (const g of geos) {
      pos.set(g.attributes.position.array, o * 3);
      nor.set(g.attributes.normal.array, o * 3);
      col.set(g.attributes.color.array, o * 3);
      for (const i of g.index.array) idx.push(i + o);
      o += g.attributes.position.count;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.setIndex(idx);
    return out;
  }

  /** Un pino: un tronco y seis pisos de ramas que cuelgan, con el borde dentado y más oscuro adentro (color de vértice). */
  function pineGeometry() {
    const parts = [];
    const tint = (g, f) => {
      const p = g.attributes.position;
      const c = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) c.fill(f(p.getY(i), i), i * 3, i * 3 + 3);
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      return g;
    };
    const trunk = new THREE.CylinderGeometry(0.05, 0.08, 0.34, 6, 1).translate(0, 0.17, 0);
    trunk.deleteAttribute('uv');
    parts.push(tint(trunk, () => 0.42));
    const tiers = 6;
    for (let i = 0; i < tiers; i++) {
      const f = i / tiers;
      const r = 1 - f * 0.8;
      const h = 0.36 - f * 0.1;
      const y = 0.14 + f * 0.78;
      const cone = new THREE.ConeGeometry(r, h, 14, 2, true).translate(0, y + h / 2, 0);
      cone.deleteAttribute('uv');
      const p = cone.attributes.position;
      for (let k = 0; k < p.count; k++) {
        if (p.getY(k) > y + 0.001) continue;
        // el borde: dentado y algo caído (la misma muesca en la costura: sale del ángulo, no del vértice)
        const a = Math.round(((Math.atan2(p.getZ(k), p.getX(k)) + Math.PI * 2) % (Math.PI * 2)) * 1000) % 6283;
        const s = 0.78 + 0.38 * hash(a, i * 7 + 3);
        p.setXYZ(k, p.getX(k) * s, p.getY(k) - 0.05 * hash(i, a), p.getZ(k) * s);
      }
      cone.computeVertexNormals();
      parts.push(tint(cone, (vy) => 0.62 + 0.5 * clamp((vy - y) / h, 0, 1)));
    }
    return mergeIndexed(parts);
  }

  /** Una mata de pasto: dos tarjetas cruzadas, de pie, con la normal hacia arriba (se ilumina como el suelo). */
  function tuftGeometry() {
    const a = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    const b = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0).rotateY(Math.PI / 2);
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array([...a.attributes.position.array, ...b.attributes.position.array]);
    const uv = new Float32Array([...a.attributes.uv.array, ...b.attributes.uv.array]);
    const nor = new Float32Array(pos.length);
    for (let i = 1; i < nor.length; i += 3) nor[i] = 1;
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex([...a.index.array, ...[...b.index.array].map((i) => i + 4)]);
    return g;
  }

  /** Los pinos: lo que queda más cerca de la cámara que `u.cut` se hunde en el suelo, achicándose de a poco (los pinos
      entre la cámara y el claro no lo tapan; un tramado se veía como puntos). */
  function extendPines(mat, u, name) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uCut = u.cut;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uCut;').replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float cd = -( modelViewMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).z;
          transformed *= smoothstep( uCut * 0.6, uCut, cd );
        #endif`,
      );
    };
    mat.customProgramCacheKey = () => 'gb-allspace-' + name;
    return mat;
  }

  class Space {
    /** `wrap`: donde va la escena (se llena aquí). `opts`: { onOpen(key), text(k, p), num(n), size(kb) }. */
    constructor(wrap, opts = {}) {
      this.wrap = wrap;
      this.opts = opts;
      this.repos = new Map(); // clave -> { key, name, state, L, stats, m: measure, t: tree, pos, el, lp, newsTimer }
      this.order = [];
      this.signs = new Map(); // proyecto -> su letrero sobre la arboleda ({ el, of (sus árboles), pos, m, t }, como un árbol sin copa)
      this.active = false;
      this.hold = false;
      this.frozen = null;
      this.raf = 0;
      this.lastDraw = 0;
      this.dirty = false;
      this.ripples = [];
      this.spanNow = 0;
      this.wrap.classList.add('as-wrap');
      this.wrap.setAttribute('role', 'group');
      this.labels = document.createElement('div');
      this.labels.className = 'as-labels';
      this.note = document.createElement('p');
      this.note.className = 'as-nogl';
      this.note.hidden = true;
      this.wrap.append(this.labels, this.note);
      this.labels.addEventListener('click', (e) => {
        const b = e.target.closest?.('.as-label[data-key]');
        if (b) this.opts.onOpen?.(b.dataset.key);
        const sign = e.target.closest?.('.as-sign');
        if (sign) this.opts.onGroup?.(sign.dataset.group);
      });
      // con el puntero sobre un rótulo el bosque deja de girar: el rótulo se queda quieto para el clic
      const still = (on) => {
        this.still = on;
        if (this.controls) this.controls.autoRotate = this.spinning();
        this.kick();
      };
      this.labels.addEventListener('pointerover', (e) => e.target.closest?.('.as-label') && still(true));
      this.labels.addEventListener('pointerout', (e) => !e.relatedTarget?.closest?.('.as-label') && still(false));
      this.labels.addEventListener('focusin', (e) => {
        const b = e.target.closest?.('.as-label');
        // con el teclado, la cámara va al árbol del rótulo enfocado (con el puntero se ve dónde se hace clic)
        if (b && b.matches(':focus-visible')) this.focus(b.dataset.key || b.dataset.group);
      });
      // a pie por el bosque: el botón, lo que dice cómo moverse (mientras se camina) y quien camina
      this.keys = new Set();
      this.pointers = new Map();
      this.joy = { x: 0, y: 0 };
      this.locked = false; // el mouse capturado (Pointer Lock) mientras se camina: moverlo mira
      this.unlockedAt = -Infinity;
      this.walking = false;
      this.walker = null;
      this.obstacles = [];
      this.walkBtn = document.createElement('button');
      this.walkBtn.type = 'button';
      this.walkBtn.className = 'as-walk';
      this.walkBtn.setAttribute('aria-pressed', 'false');
      const NS = 'http://www.w3.org/2000/svg';
      const ico = document.createElementNS(NS, 'svg');
      ico.setAttribute('class', 'ico');
      ico.setAttribute('viewBox', '0 0 16 16');
      ico.setAttribute('aria-hidden', 'true');
      const head = document.createElementNS(NS, 'circle');
      head.setAttribute('cx', '9.2');
      head.setAttribute('cy', '2.6');
      head.setAttribute('r', '1.3');
      const body = document.createElementNS(NS, 'path');
      body.setAttribute('d', 'M8.6 5.2 7.4 9.4l-2 4.6M7.4 9.4l2.3 2 .6 2.6M8.6 5.2 5.6 7.4M8.6 5.2l1.6 2.4 2.2.6');
      ico.append(head, body);
      this.walkText = document.createElement('span');
      this.walkBtn.append(ico, this.walkText);
      this.walkTip = document.createElement('p');
      this.walkTip.className = 'as-walktip';
      this.walkTip.hidden = true;
      this.wrap.append(this.walkBtn, this.walkTip);
      this.walkBtn.addEventListener('click', () => this.setWalk(!this.walking));
      // las teclas, con el foco en la escena (o en un botón de ella): lo que mueve a quien camina no llega a los atajos
      // de la página (la A del modo TV, por ejemplo)
      this.wrap.addEventListener('keydown', (e) => this.walkKey(e, true));
      this.wrap.addEventListener('keyup', (e) => this.walkKey(e, false));
      this.wrap.addEventListener('focusout', (e) => {
        if (!this.wrap.contains(e.relatedTarget)) this.keys.clear(); // sin el foco, una tecla soltada afuera no llega
      });
      this.paintWalk();
      try {
        this.setup();
      } catch (err) {
        console.error(err);
        this.gl = false;
      }
      if (!this.gl) this.wrap.classList.add('is-flat');
      this.walkBtn.hidden = !this.gl;
      this.wrap.dataset.walk = 'off';
      this.note.hidden = !!this.gl; // sin 3D, los rótulos quedan en una lista y la nota dice por qué
      this.note.textContent = this.opts.text?.('webgl.missing') || '';
      this.resizeObs = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.resize()) : null;
      this.resizeObs?.observe(this.wrap);
      motionQuery?.addEventListener?.('change', () => {
        if (this.controls) this.controls.autoRotate = this.spinning();
        this.kick();
      });
    }

    setup() {
      const p = probe();
      this.gl = !!p;
      if (!p) return;
      this.renderer = new THREE.WebGLRenderer({ canvas: p.canvas, context: p.context, antialias: true, alpha: true });
      this.renderer.setClearColor(0x000000, 0);
      // las sombras del sol: se calculan cuando el bosque cambia, no en cada cuadro (el viento no las mueve)
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.shadowMap.autoUpdate = false;
      this.canvas = this.renderer.domElement;
      this.canvas.className = 'as-canvas';
      this.canvas.setAttribute('aria-hidden', 'true');
      this.wrap.prepend(this.canvas);
      this.scene = new THREE.Scene();
      this.scene.fog = new THREE.Fog(0xffffff, 120, 420);
      this.camera = new THREE.PerspectiveCamera(42, 1, 0.5, 2000);
      this.camera.position.set(0, 46, 92);
      this.controls = new THREE.OrbitControls(this.camera, this.canvas);
      Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, rotateSpeed: 0.6, zoomSpeed: 0.9, autoRotate: this.spinning(), autoRotateSpeed: 0.35, minDistance: 8, maxDistance: 600, maxPolarAngle: Math.PI * 0.47, screenSpacePanning: false });
      this.controls.target.set(0, 14, 0);
      this.controls.addEventListener('change', () => this.kick());
      this.controls.addEventListener('start', () => {
        this.dragging = true;
        this.moved = true; // desde ahora la cámara es de quien mira: los datos nuevos no la vuelven a encuadrar
        this.goal = null; // quien arrastra manda sobre el viaje a un árbol
      });
      this.controls.addEventListener('end', () => (this.dragging = false));
      // a pie, el puntero mira (y, en una pantalla táctil, la mitad izquierda camina); la rueda da pasos
      this.canvas.addEventListener('pointerdown', (e) => this.walkDown(e));
      this.canvas.addEventListener('pointermove', (e) => this.walkMove(e));
      this.canvas.addEventListener('pointerup', (e) => this.walkUp(e));
      this.canvas.addEventListener('pointercancel', (e) => this.walkUp(e));
      this.canvas.addEventListener('wheel', (e) => this.walkWheel(e), { passive: false });
      document.addEventListener('pointerlockchange', () => this.lockChanged());
      this.u = { time: { value: 10 }, cut: { value: 0 } };

      // la luz: el cielo desde arriba, el suelo desde abajo y el sol (la luna) de lado, con sus sombras
      this.sunDir = new THREE.Vector3(-0.55, 0.62, 0.56).normalize();
      this.hemi = new THREE.HemisphereLight(0xffffff, 0x445544, 0.85);
      this.sun = new THREE.DirectionalLight(0xffffff, 0.7);
      this.sun.position.copy(this.sunDir).multiplyScalar(100);
      this.sun.castShadow = true;
      this.sun.shadow.mapSize.set(2048, 2048);
      this.sun.shadow.bias = -0.0006;
      this.sun.shadow.normalBias = 0.04;
      this.scene.add(this.hemi, this.sun);

      this.sky = new THREE.Mesh(
        new THREE.SphereGeometry(1, 32, 16),
        new THREE.ShaderMaterial({
          uniforms: { uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color() }, uSun: { value: this.sunDir }, uGlow: { value: 1 } },
          vertexShader: SKY_VS,
          fragmentShader: SKY_FS,
          side: THREE.BackSide,
          depthTest: false,
          depthWrite: false,
          fog: false,
        }),
      );
      this.sky.renderOrder = -10;
      this.sky.frustumCulled = false;
      this.sky.scale.setScalar(1800);
      // las estrellas de la noche: en el cielo, que acompaña a la cámara
      const sr = rng(SEED ^ 0x5a5a);
      const starPos = new Float32Array(700 * 3);
      for (let i = 0; i < 700; i++) {
        const a = sr() * Math.PI * 2;
        const y = 0.04 + Math.pow(sr(), 0.7) * 0.96;
        const h = Math.sqrt(1 - y * y);
        starPos.set([Math.cos(a) * h * 0.96, y * 0.96, Math.sin(a) * h * 0.96], i * 3);
      }
      const starGeo = new THREE.BufferGeometry();
      starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
      // opacas, dibujadas después del cielo y antes que todo lo demás: el terreno y los árboles quedan delante
      this.starMat = new THREE.PointsMaterial({ size: 1.7, sizeAttenuation: false, color: 0xd5dde9, depthTest: false, depthWrite: false, fog: false });
      this.stars = new THREE.Points(starGeo, this.starMat);
      this.stars.renderOrder = -9;
      this.stars.frustumCulled = false;
      this.sky.add(this.stars);
      this.scene.add(this.sky);

      // las texturas, pintadas con código una vez: un ramito de hojas, la corteza, una mata de pasto y el suelo de cerca
      const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy?.() || 1);
      this.dot = softTexture([
        [0, 1],
        [0.45, 0.9],
        [0.62, 0.35],
        [1, 0],
      ]);
      this.groundTex = softTexture([
        [0, 0.55],
        [0.5, 0.28],
        [1, 0],
      ]);
      this.leafTex = painted(256, paintLeaves, { fill: [120, 150, 95], seed: 0x1eaf });
      this.barkTex = painted(128, paintBark, { wrap: true, seed: 0xba4c });
      this.grassTex = painted(128, paintGrass, { fill: [110, 135, 80], seed: 0x6a55 });
      this.detailTex = painted(256, paintGround, { wrap: true, seed: 0x6e0d });
      for (const tex of [this.leafTex, this.barkTex, this.grassTex, this.detailTex]) tex.anisotropy = aniso;

      this.flyMat = extendPoints(new THREE.PointsMaterial({ size: 0.45, sizeAttenuation: true, vertexColors: true, map: this.dot, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), this.u, 'fly');
      this.barkMat = extendBark(new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, map: this.barkTex }), 'bark');
      this.woodMat = extendBark(new THREE.MeshLambertMaterial({ color: 0xffffff, map: this.barkTex }), 'wood');
      this.leafMat = extendFoliage(new THREE.MeshLambertMaterial({ color: 0xffffff, map: this.leafTex, alphaTest: 0.35, side: THREE.DoubleSide }), this.u, 'leaf');
      this.leafDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: this.leafTex, alphaTest: 0.35 });
      this.grassMat = extendFoliage(new THREE.MeshLambertMaterial({ color: 0xffffff, map: this.grassTex, alphaTest: 0.42, side: THREE.DoubleSide }), this.u, 'grass', { grass: true });
      this.groundMat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, map: this.detailTex });
      this.pineMat = extendPines(new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide }), this.u, 'pine');
      this.footMat = new THREE.MeshBasicMaterial({ map: this.groundTex, color: 0x000000, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      this.rippleMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false });

      // las formas, una vez: el tronco con su pie que se abre en raíces (algo nudoso: no es un torno perfecto), la madera
      // que se afina, una tarjeta de hojas, una mata de pasto y un pino de seis pisos
      const prof = [];
      for (let i = 0; i <= 24; i++) {
        const y = i / 24;
        prof.push(new THREE.Vector2((1 - 0.8 * y) * (1 + 0.95 * Math.exp(-y * 20)), y));
      }
      prof.push(new THREE.Vector2(0, 1.02));
      this.trunkGeo = new THREE.LatheGeometry(prof, 16);
      const tp = this.trunkGeo.attributes.position;
      const tc = new Float32Array(tp.count * 3);
      for (let i = 0; i < tp.count; i++) {
        const x = tp.getX(i);
        const y = tp.getY(i);
        const z = tp.getZ(i);
        // nudos y raíces: el radio varía con el ángulo (más al pie) y con la altura; la costura sale igual por los dos lados
        const a = Math.atan2(z, x);
        const knot = 1 + (0.06 + 0.14 * Math.exp(-y * 12)) * (noise(Math.cos(a) * 2.2 + 5, Math.sin(a) * 2.2 + y * 7) - 0.5) * 2;
        tp.setXYZ(i, x * knot, y, z * knot);
        // la corteza, más oscura al pie
        tc.fill(0.62 + 0.38 * smooth(0, 0.35, y), i * 3, i * 3 + 3);
      }
      this.trunkGeo.computeVertexNormals();
      this.trunkGeo.setAttribute('color', new THREE.BufferAttribute(tc, 3));
      this.woodGeo = new THREE.CylinderGeometry(TAPER, 1, 1, 8, 1, true).translate(0, 0.5, 0);
      this.cardGeo = new THREE.PlaneGeometry(1, 1);
      this.tuftGeo = tuftGeometry();
      this.pineGeo = pineGeometry();
      this.footGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
      this.ringGeo = new THREE.RingGeometry(0.94, 1, 72);

      this.flies = new THREE.Points(new THREE.BufferGeometry(), this.flyMat);
      this.flies.renderOrder = 5;
      this.flies.frustumCulled = false; // se mueven en el sombreador
      this.trunks = null;
      this.wood = null;
      this.leaves = null;
      this.grass = null;
      this.feet = null;
      this.ground = null;
      this.pines = null;
      this.rippleGroup = new THREE.Group();
      this.scene.add(this.flies, this.rippleGroup);
      this.tmp = new THREE.Vector3();
      this.step = new THREE.Vector3();
      this.right = new THREE.Vector3();
      this.shown = []; // los rótulos a la vista en este cuadro (se reusa: el cuadro no crea objetos)
      this.theme();
    }

    /** ¿Gira sola? Sin movimiento reducido, sin la pausa del modo TV y sin el puntero sobre un rótulo. */
    spinning() {
      return !reduceMotion() && !this.hold && !this.still && this.frozen == null && !this.walking;
    }

    /** ¿Algo se mueve solo (el viento en las copas y el pasto)? Lo mismo que girar, salvo el puntero sobre un rótulo o
        caminar. */
    lively() {
      return !reduceMotion() && !this.hold && this.frozen == null;
    }

    /** Congela el tiempo de las animaciones en `t` segundos (null lo suelta): dos capturas de la misma pose dan la
        misma imagen (tools/mundos.mjs). */
    freeze(t) {
      this.frozen = t == null ? null : Number(t) || 0;
      if (this.frozen != null && this.u) this.u.time.value = this.frozen;
      if (this.controls) this.controls.autoRotate = this.spinning();
      this.kick();
    }

    /** Los colores del tema, leídos del contenedor (tiene que estar en la página). */
    theme() {
      const cs = getComputedStyle(this.wrap);
      const v = (n, fb) => cs.getPropertyValue(n).trim() || fb;
      this.colors = { ghost: v('--ghost', '#b4bdb9') };
      for (let i = 1; i <= 8; i++) this.colors['c' + i] = v('--s' + i, '#888888');
      this.colorObjs = new Map();
      if (!this.gl) return;
      const C = (hex) => new THREE.Color(hex);
      const bg = C(v('--surface', '#ffffff'));
      const hsl = {};
      bg.getHSL(hsl);
      const dark = (this.dark = hsl.l < 0.5);
      // el horizonte es la niebla: el suelo lejano y el cielo se juntan sin borde. De noche, más claro que el suelo: la
      // distancia aclara y se lee la profundidad
      const horizon = bg.clone().lerp(dark ? C(0x2a3f4c) : C(0xcfdde6), dark ? 0.85 : 0.7);
      this.scene.fog.color.copy(horizon);
      const s = this.sky.material.uniforms;
      s.uHorizon.value.copy(horizon);
      s.uZenith.value.copy(dark ? C(0x060c16) : bg.clone().lerp(C(0x7fa9cb), 0.85));
      s.uSunCol.value.copy(dark ? C(0xc9d8ec) : C(0xfff0cc));
      s.uGlow.value = dark ? 0.8 : 1;
      this.stars.visible = dark;
      this.hemi.color.copy(dark ? C(0x9db8d6) : C(0xffffff));
      this.hemi.groundColor.copy(dark ? C(0x1a2620) : C(0x6f7f62));
      this.hemi.intensity = dark ? 0.85 : 0.72;
      this.sun.color.copy(dark ? C(0xaec4e0) : C(0xfff3dc));
      this.sun.intensity = dark ? 0.75 : 0.62;
      this.goodCol = C(v('--good', '#0a8f0a'));
      // el prado, las hojas y la corteza: tonos de un bosque de verdad, algo apagados para no competir con los rótulos
      this.meadow = dark ? [C(0x15241a), C(0x1e3322)] : [bg.clone().lerp(C(0x7fa35b), 0.9), bg.clone().lerp(C(0x62894a), 0.92)];
      this.rock = dark ? C(0x22333a) : bg.clone().lerp(C(0x8c9e9c), 0.75);
      this.leafCols = dark ? [C(0x3a7552), C(0x46845a), C(0x2f6648), C(0x4f8752)] : [C(0x6aa34c), C(0x7db556), C(0x578f41), C(0x93bf5c)];
      this.bark = dark ? C(0x6d5d50) : C(0x8d725c);
      this.pineCol = dark ? C(0x1c3d2c) : C(0x3c6b45);
      this.barkMat.color.copy(this.bark);
      this.pineMat.color.copy(this.pineCol);
      // al pie de cada árbol, su sombra suave (la del sol, que no llega abajo de la copa)
      this.footMat.color.copy(C(0x000000));
      this.footMat.opacity = dark ? 0.28 : 0.26;
      this.footMat.needsUpdate = true;
      // de noche, luciérnagas a ras de suelo; de día no flota nada
      this.flyCol = C(0xe9f8a6);
      this.flies.visible = dark;
      this.rippleMat.blending = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
      this.rippleMat.needsUpdate = true;
      this.rippleMat.color.copy(this.goodCol);
      this.groundSig = ''; // el suelo, el pasto, los pinos y las luciérnagas se vuelven a pintar
    }

    /** El color de una clase de rama ('ghost' o 'c<n>'): del 1 al 8 los del CSS, del 9 en adelante la paleta generada. */
    col(key) {
      let c = this.colorObjs.get(key);
      if (c) return c;
      let hex = this.colors[key];
      if (!hex) {
        const n = Number(/^c(\d+)$/.exec(key || '')?.[1]);
        hex = n > (GB.palette?.base || 8) && GB.palette?.hex ? GB.palette.hex(n, this.dark, GB.U.moreContrast()) : this.colors.ghost;
      }
      this.colorObjs.set(key, (c = new THREE.Color(hex)));
      return c;
    }

    /** Los repos, en el orden de las pestañas: [{ key, name, state, stateText, group, groupId }] (su proyecto, si tiene). Los que ya no están se van; los árboles
        se reparten de nuevo. */
    sync(items) {
      const keep = new Set(items.map((it) => it.key));
      for (const [k, r] of this.repos) {
        if (keep.has(k)) continue;
        r.el.remove();
        clearTimeout(r.newsTimer);
        this.repos.delete(k);
      }
      items.forEach((it, i) => {
        let r = this.repos.get(it.key);
        if (!r) this.repos.set(it.key, (r = { key: it.key, L: null, stats: null, m: measure(null), t: null, el: this.makeLabel(it.key) }));
        r.name = it.name;
        r.state = it.state || 'loading';
        r.stateText = it.stateText || '';
        if (r.group !== (it.group || '') || r.groupId !== (it.groupId || '')) this.dirty = true;
        r.group = it.group || '';
        r.groupId = it.groupId || '';
        if (this.labels.children[i] !== r.el) this.labels.insertBefore(r.el, this.labels.children[i] || null);
        this.paintLabel(r);
      });
      const order = items.map((it) => it.key).join('\n');
      if (order !== this.order.join('\n')) {
        this.order = items.map((it) => it.key);
        this.reframe = true; // con otros repos, la cámara vuelve a encuadrar el bosque entero (al dibujarlo)
        this.dirty = true;
      }
      this.wrap.setAttribute('aria-label', this.opts.text?.('all.spaceAria', { n: this.order.length }) || '');
      // con muchos árboles, los rótulos solo con el nombre (las cifras siguen en su nombre accesible y en las tarjetas)
      this.wrap.classList.toggle('is-many', this.order.length > 8);
      this.kick();
    }

    makeLabel(key) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'as-label';
      b.dataset.key = key;
      const head = document.createElement('span');
      head.className = 'as-lhead';
      const dot = document.createElement('span');
      dot.className = 'as-dot';
      dot.setAttribute('aria-hidden', 'true');
      const name = document.createElement('span');
      name.className = 'as-name';
      name.dir = 'ltr';
      head.append(dot, name);
      const stats = document.createElement('span');
      stats.className = 'as-stats';
      b.append(head, stats);
      return b;
    }

    /** El rótulo de un árbol: nombre, estado y cifras (solo lo que cambió), con el tamaño en disco si se sabe. */
    paintLabel(r) {
      const t = this.opts.text || ((k) => k);
      const num = this.opts.num || String;
      const set = (n, s) => n.textContent !== s && (n.textContent = s);
      r.el.dataset.state = r.state;
      set(r.el.querySelector('.as-name'), r.name);
      const s = r.stats;
      const size = s && this.opts.size ? this.opts.size(s.sizeKB) : '';
      const line = s ? t('all.stats', { branches: num(s.branches), commits: num(s.commits), prs: num(s.prs) }) + (size ? ` · ${size}` : '') : r.stateText || '';
      set(r.el.querySelector('.as-stats'), line);
      const label = [r.name, r.state === 'live' ? '' : r.stateText, s ? line : '', t('all.open')].filter(Boolean).join(', ');
      if (r.el.getAttribute('aria-label') !== label) r.el.setAttribute('aria-label', label);
      r.el.title = `${r.name} · ${t('all.open')}`;
    }

    /** Lo nuevo de un repo: su layout (el de su tarjeta) y sus cifras ({ branches, allBranches, commits, prs, sizeKB }). */
    update(key, L, stats) {
      const r = this.repos.get(key);
      if (!r) return;
      r.L = L;
      r.stats = stats || null;
      r.m = measure(r.stats);
      r.t = null; // el árbol se rehace al dibujar
      this.paintLabel(r);
      this.dirty = true;
      this.kick();
    }

    /** Enciende el rótulo de un repo un momento (de lejos, también lo muestra). */
    light(r) {
      r.el.classList.remove('as-news');
      void r.el.offsetWidth;
      r.el.classList.add('as-news');
      clearTimeout(r.newsTimer);
      r.newsTimer = setTimeout(() => {
        r.el.classList.remove('as-news');
        this.kick();
      }, NEWS);
      this.kick();
    }

    /** Una novedad en un repo: una onda sale del pie de su árbol y su rótulo se enciende un momento. */
    celebrate(key) {
      const r = this.repos.get(key);
      if (!r) return;
      this.light(r);
      if (!this.gl || !r.pos || reduceMotion()) return;
      const mesh = new THREE.Mesh(this.ringGeo, this.rippleMat.clone());
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(r.pos[0], 0.08, r.pos[1]);
      mesh.renderOrder = 1;
      this.rippleGroup.add(mesh);
      this.ripples.push({ mesh, t0: performance.now(), r: Math.max(5, r.m.crown + 3) });
      this.kick();
    }

    /** Muestra el árbol de un repo (un clic en su actividad): la cámara va a él y su rótulo se enciende. */
    show(key) {
      const r = this.repos.get(key);
      if (!r) return;
      this.focus(key);
      this.light(r);
    }

    /** La cámara va hacia el árbol de un repo (sin cambiar cuánto se ve). */
    focus(key) {
      const r = this.repos.get(key) || this.signs.get(key);
      if (!r?.pos || !this.gl) return;
      if (this.walking) {
        // a pie, quien camina se da vuelta hacia el árbol (sin moverse de donde está)
        const w = this.walker;
        w.yawGoal = Math.atan2(-(r.pos[0] - w.x), -(r.pos[1] - w.z));
        this.kick();
        return;
      }
      this.moved = true;
      this.goal = new THREE.Vector3(r.pos[0], Math.max(8, (r.t?.top || r.m.height) * 0.5), r.pos[1]);
      this.kick();
    }

    /** Lo que ocupa el bosque desde el centro: hasta el borde de la copa más alejada. */
    span() {
      let s = 0;
      for (const k of this.order) {
        const r = this.repos.get(k);
        if (r?.pos) s = Math.max(s, Math.hypot(r.pos[0], r.pos[1]) + r.m.crown);
      }
      return s;
    }

    /** Desde qué lado (el ángulo de la cámara alrededor del bosque) se tapan menos los árboles entre sí: de 24 lados, el
        que deja menos copas una detrás de otra, pesando más las de árboles altos. */
    bestAzimuth() {
      const list = this.order.map((k) => this.repos.get(k)).filter((r) => r?.pos);
      let best = 0;
      let low = Infinity;
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        const vx = Math.sin(a);
        const vz = Math.cos(a);
        let pen = 0;
        for (let i = 0; i < list.length; i++)
          for (let j = i + 1; j < list.length; j++) {
            const A = list[i];
            const B = list[j];
            // la distancia entre los dos, de costado (perpendicular a la mirada): si es menor que sus copas, se tapan
            const side = Math.abs((A.pos[0] - B.pos[0]) * vz - (A.pos[1] - B.pos[1]) * vx);
            const lim = (A.m.crown + B.m.crown) * 0.9;
            if (side < lim) pen += (lim - side) * Math.min(A.m.height, B.m.height);
          }
        if (pen < low - 1e-6) {
          low = pen;
          best = a;
        }
      }
      return best;
    }

    /** La cámara a la distancia que deja ver el bosque entero: todos los árboles, de lado a lado y con sus rótulos
        arriba, desde algo más alto que ellos (así los de atrás asoman por encima de los de adelante). `top`: la altura
        del árbol más alto. */
    fitCamera(top = H_MAX) {
      if (!this.gl || this.walking) return; // a pie, la cámara es de quien camina
      this.reframe = false;
      const span = this.span() + 4;
      const high = top + 10; // con el rótulo
      const vfov = (this.camera.fov * Math.PI) / 360;
      const hfov = Math.atan(Math.tan(vfov) * Math.max(0.5, this.camera.aspect || 1));
      const tilt = 0.5; // radianes sobre el horizonte
      // de alto: los árboles y el suelo del bosque visto en escorzo (los de adelante bajan, los de atrás suben)
      const tall = high * Math.cos(tilt) + 2 * span * Math.sin(tilt);
      const d = Math.max(40, (tall * 0.54) / Math.tan(vfov), span / Math.tan(hfov)) * 1.06;
      this.controls.target.set(0, high * 0.36, 0);
      const dir = this.camera.position.clone().sub(this.controls.target);
      dir.y = 0;
      if (this.turn != null) dir.set(Math.sin(this.turn), 0, Math.cos(this.turn)); // el lado elegido al repartir los árboles
      this.turn = null;
      if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
      dir.normalize().multiplyScalar(Math.cos(tilt) * d);
      dir.y = Math.sin(tilt) * d;
      this.camera.position.copy(this.controls.target).add(dir);
      this.controls.maxDistance = Math.max(600, d * 3);
      this.fogFor(d);
    }

    /** La niebla y lo lejos que se ve, para mirar el bosque desde `d`: empieza pasado el bosque y se come el horizonte. */
    fogFor(d) {
      this.scene.fog.near = d * 0.9;
      this.scene.fog.far = d * 3.2;
      this.camera.far = Math.max(2000, d * 6);
      this.camera.updateProjectionMatrix();
      this.sky.scale.setScalar(this.camera.far * 0.9);
    }

    /** Rehace el bosque con los árboles de todos: troncos, madera, hojas y sombras (y, si cambió dónde va cada uno, el
        suelo, el pasto, los pinos del borde y las luciérnagas). */
    build() {
      this.dirty = false;
      if (!this.gl) return;
      const list = this.order.map((k) => this.repos.get(k)).filter(Boolean);
      // dónde va cada uno: depende de lo grande que es, así que se reparte de nuevo cuando cambia una copa
      const sig = list.map((r) => `${r.key}:${r.m.crown}:${r.groupId}`).join('|');
      if (sig !== this.placeSig) {
        this.placeSig = sig;
        const at = placeGroups(list.map((r) => r.m.crown), list.map((r) => r.groupId));
        list.forEach((r, i) => (r.pos = at[i]));
        if (!this.moved) {
          this.reframe = true;
          this.turn = this.bestAzimuth(); // mientras nadie mueva la cámara, mira desde donde se tapan menos
        }
      }
      let top = 0;
      for (const r of list) {
        if (!r.t) {
          r.t = tree(r.L, r.m);
          r.sk = skeleton(r.t, seedOf(r.key));
        }
        top = Math.max(top, r.t.top + 2);
      }
      this.top = top;
      this.buildSigns(list);
      // mientras nadie mueva la cámara, encuadra el bosque entero cada vez que crece (los repos cargan de a uno);
      // después manda quien mira, salvo que cambien los repos
      if (top && (this.reframe || !this.moved) && !this.walking) {
        this.framed = true;
        this.fitCamera(top);
      }
      this.buildWood(list);
      this.buildLeaves(list);
      // lo que no se puede atravesar a pie: el pie de cada tronco (con sus raíces) y, más afuera, los pinos
      this.treeObs = list.filter((r) => r.pos && r.t).map((r) => ({ x: r.pos[0], z: r.pos[1], r: r.t.trunk * 1.95 + 0.5 }));
      const span = this.span();
      this.spanNow = span;
      const gsig = `${this.placeSig}|${Math.round(span / 10)}`;
      if (gsig !== this.groundSig) {
        this.groundSig = gsig;
        this.buildGround(list, span);
        this.buildFlies(span);
      }
      this.obstacles = this.treeObs.concat(this.pineObs || []);
      this.shade(span, top);
      this.needsRender = true;
    }

    /** Un letrero por proyecto, sobre el medio de su arboleda: al pulsarlo se ve solo ese proyecto. */
    buildSigns(list) {
      const by = new Map();
      for (const r of list) if (r.groupId) by.set(r.groupId, [...(by.get(r.groupId) || []), r]);
      for (const [id, s] of this.signs) {
        if (by.has(id)) continue;
        s.el.remove();
        this.signs.delete(id);
      }
      for (const [id, rs] of by) {
        let s = this.signs.get(id);
        if (!s) {
          const el = document.createElement('button');
          el.type = 'button';
          el.className = 'as-label as-sign';
          el.dataset.group = id;
          el.dir = 'auto';
          this.signs.set(id, (s = { el, of: null, pos: null, m: { crown: 0, height: 0 }, t: { top: 0 } }));
          this.labels.append(el);
        }
        s.of = rs;
        const mean = (n) => rs.reduce((sum, r) => sum + r.pos[n], 0) / rs.length;
        s.pos = [mean(0), mean(1)];
        s.t.top = Math.max(...rs.map((r) => r.t?.top ?? r.m.height)) + 6;
        const name = rs[0].group;
        if (s.el.textContent !== name) s.el.textContent = name;
        const label = this.opts.text?.('group.to', { name }) || name;
        s.el.setAttribute('aria-label', label);
        s.el.title = label;
      }
    }

    /** Las sombras del sol: su cámara abarca el claro y lo alto de los árboles, y se calculan de nuevo (una vez). */
    shade(span, top) {
      const half = span + top * 0.6 + 20;
      const c = this.sun.shadow.camera;
      c.left = c.bottom = -half;
      c.right = c.top = half;
      c.near = 1;
      c.far = half * 4 + 200;
      c.updateProjectionMatrix();
      this.sun.position.copy(this.sunDir).multiplyScalar(half * 2 + 100);
      this.renderer.shadowMap.needsUpdate = true;
    }

    /** Una malla instanciada nueva en lugar de la anterior (con lugar para `count`, y color por instancia si `tinted`).
        `geo`, si es solo suya (lleva atributos por instancia), se desecha con ella. */
    swap(name, geo, mat, count, tinted, { own = false, cast = false, receive = false } = {}) {
      const old = this[name];
      if (old) {
        this.scene.remove(old);
        old.dispose?.();
        if (old.userData.own) old.geometry.dispose();
      }
      const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, count));
      // el color por instancia existe desde el principio: el programa se compila una vez con él
      if (tinted) mesh.setColorAt(0, this.bark);
      mesh.count = count;
      mesh.frustumCulled = false;
      mesh.userData.own = own;
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      this.scene.add((this[name] = mesh));
      return mesh;
    }

    /** La madera y el pie: un tronco por árbol (del suelo a su commit más nuevo de la rama por defecto, nudoso y con
        corteza) y los tramos de su esqueleto (los gajos, apenas teñidos del color de su rama, sus ramitas y las ramas de
        la copa), y al pie, su sombra suave. */
    buildWood(list) {
      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const p = new THREE.Vector3();
      const s = new THREE.Vector3();
      const up = new THREE.Vector3(0, 1, 0);
      const dir = new THREE.Vector3();
      const tint = new THREE.Color();
      let n = 0;
      for (const r of list) n += r.sk.segs.length;
      n = Math.min(n, MAX_WOOD);
      const trunks = this.swap('trunks', this.trunkGeo, this.barkMat, list.length, false, { cast: true, receive: true });
      const feet = this.swap('feet', this.footGeo, this.footMat, list.length, false);
      feet.renderOrder = 0;
      const wood = this.swap('wood', this.woodGeo, this.woodMat, n, true, { cast: true, receive: true });
      let wi = 0;
      list.forEach((r, i) => {
        const t = r.t;
        const [ox, oz] = r.pos;
        q.setFromAxisAngle(up, (seedOf(r.key) % 628) / 100); // cada tronco, girado a su manera: los nudos no se repiten
        trunks.setMatrixAt(i, m4.compose(p.set(ox, 0, oz), q, s.set(t.trunk, Math.max(1, t.trunkTop + 0.6), t.trunk)));
        q.identity();
        feet.setMatrixAt(i, m4.compose(p.set(ox, 0.04, oz), q, s.setScalar(t.crown * 0.9 + 2.5))); // dentro del claro plano: sobre las lomas se rompía en manchas
        for (const x of r.sk.segs) {
          if (wi >= n) break;
          dir.set(x.b[0] - x.a[0], x.b[1] - x.a[1], x.b[2] - x.a[2]);
          const len = dir.length();
          if (len < 1e-6) q.identity();
          else q.setFromUnitVectors(up, dir.multiplyScalar(1 / len));
          // un poco más largo que el tramo: el siguiente arranca adentro de este y la rama se ve de una pieza
          wood.setMatrixAt(wi, m4.compose(p.set(ox + x.a[0], x.a[1], oz + x.a[2]), q, s.set(x.w, len + x.w * 0.6, x.w)));
          tint.copy(this.bark);
          if (x.color) tint.lerp(this.col(x.color), x.k); // la madera de una rama lleva algo de su color: se sabe cuál es
          wood.setColorAt(wi++, tint);
        }
      });
      wood.count = wi;
      for (const mesh of [trunks, feet, wood]) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }

    /** Las copas: en cada manojo del esqueleto, unas tarjetas con un ramito de hojas, giradas al azar (con la semilla del
        repo), iluminadas hacia afuera de la copa y más oscuras adentro y abajo (donde llega menos luz). */
    buildLeaves(list) {
      let tufts = 0;
      for (const r of list) tufts += r.sk.tufts.length;
      const per = clamp(Math.floor(MAX_LEAVES / Math.max(1, tufts)), 2, 8);
      const count = Math.min(MAX_LEAVES, tufts * per);
      const geo = this.cardGeo.clone();
      const out = new Float32Array(count * 3);
      geo.setAttribute('aOut', new THREE.InstancedBufferAttribute(out, 3));
      const leaves = this.swap('leaves', geo, this.leafMat, count, true, { own: true, cast: true, receive: true });
      leaves.customDepthMaterial = this.leafDepth;
      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      const p = new THREE.Vector3();
      const s = new THREE.Vector3();
      const c = new THREE.Color();
      const o = new THREE.Vector3();
      let i = 0;
      for (const r of list) {
        const [ox, oz] = r.pos;
        const { tufts: ts, center } = r.sk;
        const rand = rng(seedOf(r.key) ^ 0x1eaf);
        let lo = Infinity;
        let hi = -Infinity;
        let ext = 1;
        for (const f of ts) {
          lo = Math.min(lo, f.p[1]);
          hi = Math.max(hi, f.p[1]);
          ext = Math.max(ext, Math.hypot(f.p[0] - center[0], (f.p[1] - center[1]) * 1.3, f.p[2] - center[2]));
        }
        for (const f of ts) {
          if (i + per > count) break;
          const base = this.leafCols[Math.floor(rand() * this.leafCols.length) % this.leafCols.length];
          for (let k = 0; k < per; k++) {
            const a = rand() * Math.PI * 2;
            const b = Math.acos(rand() * 2 - 1);
            const d = Math.cbrt(rand()) * f.s * 0.42;
            p.set(f.p[0] + Math.sin(b) * Math.cos(a) * d, f.p[1] + Math.cos(b) * d * 0.8, f.p[2] + Math.sin(b) * Math.sin(a) * d);
            q.setFromEuler(e.set(rand() * 6.28, rand() * 6.28, rand() * 6.28));
            const sz = f.s * (0.85 + rand() * 0.4);
            leaves.setMatrixAt(i, m4.compose(s.set(ox + p.x, p.y, oz + p.z), q, o.set(sz, sz, sz)));
            // hacia afuera de la copa (algo hacia arriba: el cielo la ilumina desde ahí), con un poco de azar por tarjeta
            o.set(p.x - center[0], (p.y - center[1]) * 1.3, p.z - center[2]).normalize();
            o.y += 0.35;
            o.x += (rand() - 0.5) * 0.5;
            o.y += (rand() - 0.5) * 0.5;
            o.z += (rand() - 0.5) * 0.5;
            o.normalize();
            out.set([o.x, o.y, o.z], i * 3);
            // adentro y abajo de la copa llega menos luz
            const depth = Math.hypot(p.x - center[0], (p.y - center[1]) * 1.3, p.z - center[2]) / ext;
            const shade = (0.55 + 0.45 * smooth(0.15, 0.95, depth)) * (0.82 + 0.18 * smooth(lo, hi, p.y)) * (0.88 + rand() * 0.24);
            leaves.setColorAt(i++, c.copy(base).multiplyScalar(shade));
          }
        }
      }
      leaves.count = i;
      leaves.instanceMatrix.needsUpdate = true;
      if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
    }

    /** El suelo (un prado de lomas suaves con su textura de cerca, plano en el claro de cada árbol, y cerros pasado el
        borde del bosque), el pasto del claro y el anillo de pinos que lo cierra. Una vez por reparto de árboles: el
        relieve se calcula aquí, no por cuadro. */
    buildGround(list, span) {
      const trees = list.map((r) => ({ x: r.pos[0], z: r.pos[1], crown: r.m.crown, trunk: r.t?.trunk || r.m.trunk }));
      this.land = { trees, span };
      const size = Math.max(900, span * 9 + 600);
      this.walkLimit = Math.min(size / 2 - 40, span * 2.4 + 160);
      const segs = 150;
      const cell = size / segs;
      const geo = new THREE.PlaneGeometry(size, size, segs, segs).rotateX(-Math.PI / 2);
      const gp = geo.attributes.position;
      const color = new Float32Array(gp.count * 3);
      const c = new THREE.Color();
      for (let i = 0; i < gp.count; i++) {
        // los vértices, algo corridos: una grilla perfecta se lee como baldosas
        const col = i % (segs + 1);
        const row = Math.floor(i / (segs + 1));
        const edge = !col || !row || col === segs || row === segs;
        const x = gp.getX(i) + (edge ? 0 : (hash(col, row) - 0.5) * cell * 0.45);
        const z = gp.getZ(i) + (edge ? 0 : (hash(row + 911, col) - 0.5) * cell * 0.45);
        const y = relief(x, z, trees, span);
        gp.setXYZ(i, x, y, z);
        const jitter = fbm(x * 0.05 + 3.3, z * 0.05 - 1.7);
        c.copy(this.meadow[0]).lerp(this.meadow[1], clamp(jitter * 1.2 - 0.1 + (y + 2) * 0.04, 0, 1));
        c.lerp(this.rock, smooth(8, 40, y) * 0.85);
        color.set([c.r, c.g, c.b], i * 3);
      }
      geo.computeVertexNormals(); // lomas suaves: sin facetas
      geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
      this.detailTex.repeat.set(size / 10, size / 10);
      if (this.ground) {
        this.scene.remove(this.ground);
        this.ground.geometry.dispose();
      }
      this.ground = new THREE.Mesh(geo, this.groundMat);
      this.ground.renderOrder = -5;
      this.ground.receiveShadow = true;
      this.scene.add(this.ground);
      this.buildGrass(trees, span);
      // el anillo de pinos: denso justo pasado el claro, cada vez más ralo hacia afuera, de altos y tonos distintos
      const rand = rng(SEED ^ 0x9e37);
      const pines = this.swap('pines', this.pineGeo, this.pineMat, PINES, true);
      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const p = new THREE.Vector3();
      const s = new THREE.Vector3();
      const tint = new THREE.Color();
      const up0 = new THREE.Vector3(0, 1, 0);
      const ring = span + GAP + 16;
      this.pineObs = [];
      let n = 0;
      for (let tries = 0; n < PINES && tries < PINES * 10; tries++) {
        const a = rand() * Math.PI * 2;
        const r = ring + Math.pow(rand(), 2.2) * (span * 1.4 + 160);
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        if (trees.some((t) => Math.hypot(x - t.x, z - t.z) < t.crown + GAP)) continue;
        const hgt = (7 + rand() * 10) * (1 + Math.min(1, (r - ring) / 200) * 0.5);
        p.set(x, relief(x, z, trees, span) - 0.4, z);
        q.setFromAxisAngle(up0, rand() * Math.PI * 2);
        const w = hgt * (0.3 + rand() * 0.08);
        pines.setMatrixAt(n, m4.compose(p, q, s.set(w, hgt, w)));
        tint.setScalar(0.8 + rand() * 0.35);
        pines.setColorAt(n++, tint);
        this.pineObs.push({ x, z, r: w * 0.55 });
      }
      pines.count = n;
      pines.instanceMatrix.needsUpdate = true;
      if (pines.instanceColor) pines.instanceColor.needsUpdate = true;
    }

    /** El pasto: matas en el claro y algo más allá, sin pisar los troncos, más oscuras bajo las copas. */
    buildGrass(trees, span) {
      const rand = rng(SEED ^ 0x9a55);
      const grass = this.swap('grass', this.tuftGeo, this.grassMat, GRASS, true, { receive: true });
      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const p = new THREE.Vector3();
      const s = new THREE.Vector3();
      const c = new THREE.Color();
      const up = new THREE.Vector3(0, 1, 0);
      const reach = span + 40;
      let n = 0;
      for (let tries = 0; n < GRASS && tries < GRASS * 3; tries++) {
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * reach;
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        let under = 0;
        let hit = false;
        for (const t of trees) {
          const d = Math.hypot(x - t.x, z - t.z);
          if (d < t.trunk * 2.1 + 0.3) hit = true;
          under = Math.max(under, 1 - smooth(t.crown * 0.4, t.crown * 1.05, d));
        }
        if (hit) continue;
        const h = 0.35 + rand() * 0.55;
        q.setFromAxisAngle(up, rand() * Math.PI);
        grass.setMatrixAt(n, m4.compose(p.set(x, relief(x, z, trees, span) - 0.05, z), q, s.set(h * (1.1 + rand() * 0.6), h, h * (1.1 + rand() * 0.6))));
        c.copy(this.meadow[rand() < 0.5 ? 0 : 1]).multiplyScalar((1.05 + rand() * 0.3) * (1 - under * 0.35));
        grass.setColorAt(n++, c);
      }
      grass.count = n;
      grass.instanceMatrix.needsUpdate = true;
      if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
    }

    /** Las luciérnagas de la noche: cerca del suelo, entre los árboles (nunca adentro de una copa). */
    buildFlies(span) {
      const rand = rng(SEED ^ 0x51f1);
      const pos = new Float32Array(FIREFLIES * 3);
      const col = new Float32Array(FIREFLIES * 3);
      const alpha = new Float32Array(FIREFLIES);
      const seed = new Float32Array(FIREFLIES * 3);
      const reach = span + 20;
      for (let i = 0; i < FIREFLIES; i++) {
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * reach;
        pos.set([Math.cos(a) * r, 1 + Math.pow(rand(), 1.5) * 2.6, Math.sin(a) * r], i * 3);
        const l = 0.8 + rand() * 0.2;
        col.set([this.flyCol.r * l, this.flyCol.g * l, this.flyCol.b * l], i * 3);
        alpha[i] = 0.5 + rand() * 0.5;
        seed.set([rand(), rand(), rand()], i * 3);
      }
      this.flies.geometry.dispose();
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
      g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
      this.flies.geometry = g;
    }

    /** Pone (o quita) la escena en marcha: solo se dibuja mientras se ve. */
    setActive(on) {
      this.active = !!on;
      if (!this.active) this.stopWalker(); // lo que estaba apretado no sigue caminando a escondidas
      if (this.active) {
        this.resize();
        this.kick();
      }
    }

    /** La pausa del modo TV: deja de girar. */
    setHold(on) {
      this.hold = !!on;
      if (this.controls) this.controls.autoRotate = this.spinning();
      this.kick();
    }

    kick() {
      this.needsRender = true;
      if (!this.raf && this.active) this.raf = requestAnimationFrame((t) => this.frame(t));
    }

    resize() {
      if (!this.gl || !this.wrap.isConnected) return;
      const w = this.wrap.clientWidth;
      const h = this.wrap.clientHeight;
      if (!w || !h) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (w === this.w && h === this.h && dpr === this.dpr) return;
      const first = !this.w;
      this.w = w;
      this.h = h;
      this.dpr = dpr;
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      if (first && this.framed) this.reframe = this.dirty = true; // se encuadró sin saber la forma del lienzo
      this.kick();
    }

    frame(now) {
      this.raf = 0;
      if (!this.active || !this.wrap.isConnected) return;
      if (this.dirty) this.build();
      let moving = false;
      if (this.gl) {
        if (this.walking) {
          const dt = this.lastStep ? clamp((now - this.lastStep) / 1000, 0, 0.05) : 0;
          this.lastStep = now;
          if (this.walkStep(dt)) moving = true;
        } else this.lastStep = 0;
        if (this.goal && !this.walking) {
          // la cámara y su centro se mueven juntos hacia el árbol: se ve igual, desde otro lugar
          const d = this.step.copy(this.goal).sub(this.controls.target);
          if (d.length() < 0.05) this.goal = null;
          else {
            d.multiplyScalar(0.12);
            this.controls.target.add(d);
            this.camera.position.add(d);
          }
          moving = true;
        }
        for (let k = this.ripples.length - 1; k >= 0; k--) {
          const x = this.ripples[k];
          const p = (now - x.t0) / RIPPLE;
          if (p >= 1) {
            this.rippleGroup.remove(x.mesh);
            x.mesh.material.dispose();
            this.ripples.splice(k, 1);
            continue;
          }
          x.mesh.scale.setScalar(x.r * (0.3 + 1.4 * p));
          x.mesh.material.opacity = 0.65 * (1 - p);
          moving = true;
        }
        const spin = this.controls.autoRotate;
        const alive = this.lively();
        const changed = this.walking ? false : this.controls.update(); // a pie, la cámara no es de los controles
        if (changed || moving || alive) this.needsRender = true;
        const due = this.needsRender && (!(spin || alive) || moving || this.dragging || now - this.lastDraw >= AMBIENT_MS);
        if (due) {
          if (alive) this.u.time.value = now / 1000;
          // los pinos entre la cámara y el claro se desvanecen (el claro siempre se ve); desde adentro del claro, ninguno
          // (a pie, ninguno: se camina entre ellos)
          this.u.cut.value = this.walking ? 0 : Math.max(0, Math.hypot(this.camera.position.x, this.camera.position.z) - this.spanNow * 0.85);
          this.sky.position.copy(this.camera.position);
          this.renderer.render(this.scene, this.camera);
          this.placeLabels();
          this.lastDraw = now;
          this.needsRender = false;
        }
        if (spin || alive || moving || changed || this.dragging || this.needsRender) this.kick(); // con la inercia, hasta que se detiene
      } else this.placeLabels();
    }

    /* ---------- a pie por el bosque ---------- */

    /** Entra al bosque a pie (o sale): la cámara baja a la altura de los ojos, en el borde del claro del lado en que
        estaba, mirando al centro; al salir vuelve a donde estaba arriba. */
    setWalk(on) {
      on = !!on && !!this.gl;
      if (on === this.walking) return;
      this.walking = on;
      this.stopWalker();
      this.wrap.classList.toggle('is-walking', on);
      this.wrap.dataset.walk = on ? 'on' : 'off';
      this.walkBtn.setAttribute('aria-pressed', String(on));
      this.walkTip.hidden = !on;
      if (on) {
        this.saved = { pos: this.camera.position.clone(), target: this.controls.target.clone() };
        this.controls.enabled = false;
        this.controls.autoRotate = false;
        this.goal = null;
        this.moved = true; // al volver, la cámara sigue siendo de quien mira
        this.wrap.tabIndex = -1; // la escena toma el foco al hacer clic en ella: las teclas llegan aquí
        const a = Math.atan2(this.camera.position.x, this.camera.position.z);
        const R = this.spanNow + 8;
        this.walker = { x: 0, z: 0, y: 0, yaw: a, pitch: 0.14, vx: 0, vz: 0, yawGoal: null };
        this.walkTo(Math.sin(a) * R, Math.cos(a) * R, a, 0.14);
        this.camera.fov = 62;
        this.camera.near = 0.1;
        const span = this.spanNow;
        this.scene.fog.near = Math.max(30, span * 0.5);
        this.scene.fog.far = Math.max(260, span * 3 + 120);
        this.camera.far = Math.max(2000, this.scene.fog.far * 2);
        this.sky.scale.setScalar(this.camera.far * 0.9);
        this.camera.updateProjectionMatrix();
      } else {
        this.wrap.removeAttribute('tabindex');
        this.camera.fov = 42;
        this.camera.near = 0.5;
        if (this.saved) {
          this.camera.position.copy(this.saved.pos);
          this.controls.target.copy(this.saved.target);
        }
        this.camera.updateProjectionMatrix();
        this.controls.enabled = true;
        this.controls.autoRotate = this.spinning();
        this.controls.update();
        this.fogFor(this.camera.position.distanceTo(this.controls.target));
      }
      this.kick();
    }

    /** Pone a quien camina en (x, z) (sin pisar un tronco), mirando hacia `yaw` (0: hacia -z) y con la cabeza en `pitch`. */
    walkTo(x, z, yaw = this.walker?.yaw || 0, pitch = this.walker?.pitch || 0) {
      if (!this.walker) return;
      const w = this.walker;
      [w.x, w.z] = collide(x, z, this.obstacles, this.walkLimit);
      w.y = this.groundAt(w.x, w.z) + EYE;
      w.yaw = yaw;
      w.pitch = clamp(pitch, -PITCH, PITCH);
      w.vx = w.vz = 0;
      this.placeWalker();
      this.kick();
    }

    /** La altura del suelo bajo (x, z): el mismo relieve con que se armó. */
    groundAt(x, z) {
      return this.land ? relief(x, z, this.land.trees, this.land.span) : 0;
    }

    placeWalker() {
      const w = this.walker;
      this.camera.position.set(w.x, w.y, w.z);
      this.camera.rotation.set(w.pitch, w.yaw, 0, 'YXZ');
      this.camera.updateMatrixWorld();
    }

    /** Suelta todo: teclas, dedos y la inercia (al salir, al perder el foco o al dejar de verse la escena). */
    stopWalker() {
      this.keys.clear();
      this.pointers.clear();
      this.joy.x = this.joy.y = 0;
      this.run = false;
      if (this.walker) this.walker.vx = this.walker.vz = 0;
      this.dragging = false;
      if (this.locked) document.exitPointerLock?.(); // al salir o al dejar de verse, el mouse vuelve a ser de la página
    }

    /** Captura el mouse para mirar sin apretar nada (y sin topar con el borde de la pantalla). Si el navegador no lo
        deja (no lo tiene, el marco no lo permite o se soltó hace un instante), no pasa nada: arrastrar mira igual. */
    lockPointer() {
      const c = this.canvas;
      if (!c?.requestPointerLock || document.pointerLockElement === c) return;
      try {
        c.requestPointerLock()?.catch?.(() => {});
      } catch {
        /* sin captura: queda arrastrar */
      }
    }

    /** El mouse se capturó o se soltó (con Esc, al cambiar de ventana o al salir del bosque). */
    lockChanged() {
      const on = !!this.canvas && document.pointerLockElement === this.canvas;
      if (on === this.locked) return;
      this.locked = on;
      if (!on) this.unlockedAt = performance.now();
      this.wrap.classList.toggle('is-locked', on);
      this.kick();
    }

    /** Un cuadro a pie (`dt` segundos): gira con las flechas (o hacia un árbol elegido), camina hacia donde mira (con
        inercia, sin atravesar troncos) y sigue el suelo. true si algo se movió. */
    walkStep(dt) {
      const w = this.walker;
      if (!w) return false;
      const on = (c) => (this.keys.has(c) ? 1 : 0);
      let f = on('f') - on('b') - this.joy.y;
      let s = on('r') - on('l') + this.joy.x;
      const m = Math.hypot(f, s);
      if (m > 1) {
        f /= m;
        s /= m;
      }
      const turn = on('tl') - on('tr');
      if (turn) w.yawGoal = null;
      w.yaw += turn * TURN * dt;
      if (w.yawGoal != null) {
        const d = Math.atan2(Math.sin(w.yawGoal - w.yaw), Math.cos(w.yawGoal - w.yaw));
        if (Math.abs(d) < 0.003) w.yawGoal = null;
        else w.yaw += d * (1 - Math.exp(-dt * 6));
      }
      // adelante es el -z de la cámara: (-sen, -cos); a la derecha, (cos, -sen)
      const speed = this.run ? RUN : WALK;
      const sin = Math.sin(w.yaw);
      const cos = Math.cos(w.yaw);
      const tx = (-sin * f + cos * s) * speed;
      const tz = (-cos * f - sin * s) * speed;
      const e = 1 - Math.exp(-dt * 9);
      w.vx += (tx - w.vx) * e;
      w.vz += (tz - w.vz) * e;
      if (!f && !s && Math.hypot(w.vx, w.vz) < 0.02) w.vx = w.vz = 0;
      [w.x, w.z] = collide(w.x + w.vx * dt, w.z + w.vz * dt, this.obstacles, this.walkLimit);
      const dy = this.groundAt(w.x, w.z) + EYE - w.y;
      w.y += dy * (1 - Math.exp(-dt * 12));
      this.placeWalker();
      return !!(f || s || turn || w.vx || w.vz || w.yawGoal != null || Math.abs(dy) > 0.002);
    }

    /** Las teclas a pie (por su lugar en el teclado, no por la letra: en AZERTY también es la W de QWERTY): W A S D, las
        flechas (← → giran), Q y E giran, Mayús corre y Esc sale. Lo que se usa no sigue a los atajos de la página. */
    walkKey(e, down) {
      if (!this.walking || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target.closest?.('input, select, textarea, [contenteditable]')) return;
      this.run = e.shiftKey;
      if (down && e.key === 'Escape') {
        e.preventDefault();
        // el primer Esc suelta el mouse capturado (el navegador lo hace, y a veces igual avisa la tecla): recién el
        // siguiente sale del bosque
        if (this.locked || performance.now() - this.unlockedAt < 300) {
          document.exitPointerLock?.();
          return;
        }
        this.setWalk(false);
        this.walkBtn.focus({ preventScroll: true });
        return;
      }
      const k = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', KeyD: 'r', ArrowLeft: 'tl', KeyQ: 'tl', ArrowRight: 'tr', KeyE: 'tr' }[e.code];
      if (!k) return;
      e.preventDefault();
      if (down) this.keys.add(k);
      else this.keys.delete(k);
      this.kick();
    }

    /** A pie, un clic con el mouse lo captura para mirar (lockPointer) y, mientras tanto (o si no se puede capturar),
        arrastrar mira; en una pantalla táctil, un dedo en la mitad izquierda camina (hacia donde se arrastra) y otro en
        la derecha mira. */
    walkDown(e) {
      if (!this.walking) return;
      e.preventDefault();
      this.wrap.focus({ preventScroll: true });
      if (this.locked) return; // capturado, mover ya mira: el clic no hace nada más
      try {
        this.canvas.setPointerCapture?.(e.pointerId); // el arrastre sigue aunque el puntero salga del lienzo
      } catch {
        /* con el mouse ya capturado no hace falta (y el navegador no lo deja) */
      }
      const box = this.canvas.getBoundingClientRect();
      const move = e.pointerType === 'touch' && e.clientX - box.left < box.width * 0.45;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, move });
      this.dragging = true;
      // al final: si el navegador captura el mouse en el acto, lo de arriba ya quedó hecho
      if (e.pointerType === 'mouse' && e.button === 0) this.lockPointer();
      this.kick();
    }

    walkMove(e) {
      if (!this.walking) return;
      const w = this.walker;
      if (this.locked) {
        // capturado, el puntero no se mueve en la pantalla: cuenta lo que se movió el mouse
        [w.yaw, w.pitch] = look(w.yaw, w.pitch, e.movementX || 0, e.movementY || 0, LOOK);
        w.yawGoal = null;
        this.placeWalker();
        this.kick();
        return;
      }
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      if (p.move) {
        this.joy.x = clamp((e.clientX - p.sx) / 60, -1, 1);
        this.joy.y = clamp((e.clientY - p.sy) / 60, -1, 1);
      } else {
        const k = ((this.camera.fov * Math.PI) / 180 / Math.max(200, this.h || 600)) * 1.6;
        [w.yaw, w.pitch] = look(w.yaw, w.pitch, e.clientX - p.x, e.clientY - p.y, k);
        w.yawGoal = null;
        this.placeWalker();
      }
      p.x = e.clientX;
      p.y = e.clientY;
      this.kick();
    }

    walkUp(e) {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      this.pointers.delete(e.pointerId);
      if (p.move) this.joy.x = this.joy.y = 0;
      this.dragging = this.pointers.size > 0;
      this.kick();
    }

    /** A pie, la rueda da pasos hacia adelante o hacia atrás (arriba, la acerca). */
    walkWheel(e) {
      if (!this.walking) return;
      e.preventDefault();
      const w = this.walker;
      const d = clamp(-e.deltaY * (e.deltaMode === 1 ? 0.6 : 0.02), -3, 3);
      this.walkTo(w.x - Math.sin(w.yaw) * d, w.z - Math.cos(w.yaw) * d);
    }

    /** Los textos del botón para caminar y de cómo moverse. */
    paintWalk() {
      const t = this.opts.text || ((k) => k);
      this.walkText.textContent = t('all.walk');
      this.walkTip.textContent = t('all.walkHint');
    }

    /** ¿Se muestra este rótulo? El nombre de un repo, solo de cerca; de lejos quedan los letreros de los proyectos.
        También salen el que tiene el foco del teclado y, un momento, el de un repo con una novedad. */
    named(r) {
      if (r.of) return true;
      const c = this.camera.position;
      const h = r.t?.top ?? r.m.height;
      r.near = near(Math.hypot(c.x - r.pos[0], c.y - h / 2, c.z - r.pos[1]), h, r.near);
      return r.near || r.el === document.activeElement || r.el.classList.contains('as-news');
    }

    /** Cada rótulo sobre su árbol, con un tallo que baja a su copa (o escondido si su árbol está lejos, quedó fuera de
        cuadro o detrás de la cámara). Si dos se pisan, el del árbol más lejano sube y su tallo se alarga; ninguno se sale del
        cuadro por los lados ni por arriba. Sin 3D, en una lista. */
    placeLabels() {
      if (!this.gl) return;
      const w = this.w || this.wrap.clientWidth;
      const h = this.h || this.wrap.clientHeight;
      const shown = this.shown;
      shown.length = 0;
      this.right.setFromMatrixColumn(this.camera.matrixWorld, 0);
      const signs = this.signs.values();
      for (let i = 0; i < this.order.length + this.signs.size; i++) {
        const r = i < this.order.length ? this.repos.get(this.order[i]) : signs.next().value;
        if (!r?.pos) continue;
        this.tmp.set(r.pos[0], (r.t?.top ?? r.m.height) + 1.5, r.pos[1]).project(this.camera);
        const off = this.tmp.z > 1 || this.tmp.x < -1.02 || this.tmp.x > 1.02 || this.tmp.y < -1.02 || this.tmp.y > 1.02 || !this.named(r);
        r.el.classList.toggle('is-off', off);
        if (off) continue;
        const it = r.lp || (r.lp = { r, ax: 0, ay: 0, x: 0, y: 0, z: 0, w: 0, h: 0, cx: 0, half: 0, by: 0 });
        it.ax = Math.round((this.tmp.x * 0.5 + 0.5) * w);
        it.ay = Math.round((-this.tmp.y * 0.5 + 0.5) * h);
        it.y = it.ay - STEM;
        it.z = this.tmp.z;
        // la silueta del árbol en la pantalla (el ancho de su copa y del pie a la punta): ¿tapa el rótulo de otro?
        const top = r.t?.top ?? r.m.height;
        this.tmp.set(r.pos[0], top * 0.6, r.pos[1]).project(this.camera);
        it.cx = (this.tmp.x * 0.5 + 0.5) * w;
        this.tmp.set(r.pos[0] + this.right.x * r.m.crown, top * 0.6, r.pos[1] + this.right.z * r.m.crown).project(this.camera);
        it.half = Math.abs((this.tmp.x * 0.5 + 0.5) * w - it.cx);
        this.tmp.set(r.pos[0], 0, r.pos[1]).project(this.camera);
        it.by = (-this.tmp.y * 0.5 + 0.5) * h;
        shown.push(it);
      }
      // primero se miden todos (lecturas juntas, sin escrituras en medio) y después se colocan
      for (const it of shown) {
        it.w = it.r.el.offsetWidth;
        it.h = it.r.el.offsetHeight;
        it.x = clamp(it.ax, it.w / 2 + 4, Math.max(it.w / 2 + 4, w - it.w / 2 - 4));
      }
      shown.sort(byDepth); // el más cercano, primero: se queda donde va
      for (let i = 0; i < shown.length; i++) {
        const it = shown[i];
        // un árbol detrás de otro más cercano: su rótulo se atenúa (se lee que es de uno de atrás, no del de adelante)
        let behind = false;
        for (let j = 0; j < i && !behind; j++) {
          const p = shown[j];
          behind = Math.abs(it.ax - p.cx) < p.half && it.ay > p.ay && it.ay < p.by;
        }
        it.r.el.classList.toggle('is-behind', behind);
        // el letrero de un proyecto, encima de los rótulos de sus repos
        for (const m of it.r.of || []) if (shown.includes(m.lp)) it.y = Math.min(it.y, m.lp.y - m.lp.h - 4);
        // si pisa a uno ya puesto (más cercano), sube hasta quedar encima de él
        for (let guard = 0, moved = true; moved && guard < 24; guard++) {
          moved = false;
          for (let j = 0; j < i; j++) {
            const p = shown[j];
            if (Math.abs(p.x - it.x) * 2 < p.w + it.w + 4 && it.y - it.h < p.y && it.y > p.y - p.h) {
              it.y = p.y - p.h - 3;
              moved = true;
            }
          }
        }
        it.y = Math.max(it.y, it.h + 2); // sin salirse por arriba
        const tr = `translate(${Math.round(it.x)}px, ${it.y}px) translate(-50%, -100%)`;
        if (it.r.el.style.transform !== tr) it.r.el.style.transform = tr;
        const stem = `${Math.max(0, it.ay - it.y)}px`;
        if (it.r.el.style.getPropertyValue('--stem') !== stem) it.r.el.style.setProperty('--stem', stem);
        const sx = `${Math.round(it.ax - it.x)}px`;
        if (it.r.el.style.getPropertyValue('--sx') !== sx) it.r.el.style.setProperty('--sx', sx);
        // lo más cercano, encima
        const z = String(Math.round((1 - it.z) * 1e5));
        if (it.r.el.style.zIndex !== z) it.r.el.style.zIndex = z;
      }
    }

    /** Releer los colores (cambió el tema) y volver a dibujar. */
    retheme() {
      if (!this.wrap.isConnected) return;
      this.theme();
      this.dirty = true;
      this.kick();
    }

    /** Cambió el idioma: los rótulos y el nombre de la escena. */
    relocalize() {
      for (const r of this.repos.values()) this.paintLabel(r);
      this.dirty = true; // los letreros de los proyectos se rehacen con el bosque
      this.kick();
      this.paintWalk();
      this.note.textContent = this.opts.text?.('webgl.missing') || '';
      this.wrap.setAttribute('aria-label', this.opts.text?.('all.spaceAria', { n: this.order.length }) || '');
    }
  }

  GB.allspace = { viewParam, measure, near, sizeParts, place, placeGroups, lane, tree, relief, skeleton, collide, look, create: (wrap, opts) => new Space(wrap, opts), MAX_NODES, MAX_LIMBS, H_MIN, H_MAX, CROWN_MIN, CROWN_MAX, GAP, TAPER, EYE };
})(window.GB);
