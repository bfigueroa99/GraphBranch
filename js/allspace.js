/* GraphBranch — todos los repos en 3D: la vista conjunta como un bosque. Cada repo seguido es un árbol de un mismo
   claro, y su tamaño es el del repo: el alto sale de su tamaño en disco (o, si el servicio no lo da, de sus commits), la
   copa se abre con sus ramas y el tronco engorda con su historia (cada diez veces más grande, el árbol es 1,7 veces más
   alto: de un brote de unos KB a una secuoya de GB). El tronco es la rama por defecto, con sus commits a lo largo; las
   demás ramas salen de él en el punto donde se separaron, como gajos apenas teñidos de su color con sus commits encima,
   y siguen hacia arriba y hacia afuera en la misma espiral (girasol) que la vista 3D de un repo, con lo más nuevo arriba
   y manojos de hojas de facetas en las puntas y a media rama. Los árboles se
   reparten en el claro de mayor a menor, el más grande al centro, sin que se toquen sus copas, y un anillo de pinos
   (decorado) cierra el claro; los que quedan entre la cámara y el claro se desvanecen para no taparlo. Cada árbol lleva
   su nombre y sus cifras en un rótulo con un tallo que baja a su copa, que es un botón: abre el repo en su pestaña. Lo
   que llega a un repo enciende su árbol con una onda en el suelo.

   El mundo se arma con el método de la skill mundo-procedural (skillsf99): todo sale de código y de una semilla fija
   (el relieve, los pinos del borde, las luciérnagas), así dos capturas de las mismas poses se pueden comparar; la niebla
   tiene el color del horizonte, que esconde el borde del suelo, y algo se mueve siempre (las copas con el viento, el
   polen de día y las luciérnagas de noche). `tools/mundos.mjs` saca las poses fijas para la revisión que solo ve las
   imágenes.

   No hace consultas: dibuja los layouts que la vista conjunta ya calcula para cada tarjeta. Los commits de todos van en
   una nube de puntos; troncos, gajos, hojas, sombras y pinos son mallas instanciadas (pocas llamadas de dibujo, haya los
   repos que haya), y lo que pase de MAX_WOOD gajos va en un objeto de líneas. El cuadro no crea objetos. Cada árbol muestra como mucho sus MAX_NODES commits más nuevos. Con
   movimiento reducido no gira ni se mece: se dibuja solo cuando algo cambia. Todo texto del repo entra con textContent. */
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
  const FIREFLIES = 300; // polen de día, luciérnagas de noche
  const PINES = 170; // los pinos del borde del bosque (decorado: no son repos)
  const MAX_WOOD = 16000; // gajos con volumen entre todos los árboles; los demás, líneas
  const SEED = 0x6b1a7e; // la semilla del mundo: siempre el mismo relieve, los mismos pinos
  const motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const reduceMotion = () => !!motionQuery?.matches;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const r1 = (x) => Math.round(x * 1000) / 1000;
  const byDepth = (a, b) => a.z - b.z;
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
    if (!kept.length) return { nodes: [], edges: [], top: r1(m.height * 0.6), trunkTop: r1(m.height * 0.6), radius: 0, y0: r1(y0), ...m };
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
    return { nodes, edges, top: r1(top), trunkTop: r1(trunkTop || Math.min(top, y0 + 1)), radius: r1(radius), y0: r1(y0), ...m };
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

  /** Une geometrías sin índices (posición y normal) en una sola: un pino de dos pisos es una sola instancia. */
  function merge(geos) {
    const parts = geos.map((g) => (g.index ? g.toNonIndexed() : g));
    const n = parts.reduce((a, g) => a + g.attributes.position.count, 0);
    const pos = new Float32Array(n * 3);
    let o = 0;
    for (const g of parts) {
      pos.set(g.attributes.position.array, o);
      o += g.attributes.position.array.length;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.computeVertexNormals(); // sin índices: cada faceta con su normal
    return out;
  }

  /** Una forma de facetas (low-poly): sin índices, cada cara con su normal. */
  function faceted(geo) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute('uv');
    g.computeVertexNormals();
    return g;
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

  /** Le suma a un material de puntos lo que no trae: un alfa por punto (`aAlpha`), que se separe hacia la cámara
      (`aLift`: los commits quedan por delante de la madera en que están) y que derive (`drift`: el polen y las
      luciérnagas). Pegado a la cámara, un punto se achica hasta desaparecer: si no, es una mancha que tapa todo. */
  function extendPoints(mat, u, name, { lift = false, drift = false, minPx = 0 } = {}) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = u.time;
      let vs = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        ${lift ? 'attribute float aLift;' : ''}
        ${drift ? 'attribute float aAlpha; attribute vec3 aSeed; varying float vAlpha;' : ''}`,
      );
      if (drift)
        vs = vs.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n transformed += vec3( sin( uTime * 0.21 + aSeed.x * 6.28 ) * 3.0, sin( uTime * 0.37 + aSeed.y * 6.28 ) * 1.2, cos( uTime * 0.17 + aSeed.z * 6.28 ) * 3.0 );',
        );
      if (lift) vs = vs.replace('#include <project_vertex>', '#include <project_vertex>\n mvPosition.xyz += normalize( -mvPosition.xyz ) * aLift; gl_Position = projectionMatrix * mvPosition;');
      // y un tamaño mínimo en pantalla: de lejos, un commit de un píxel no se ve
      let tail = '#include <fog_vertex>\n gl_PointSize = max( min( gl_PointSize, 160.0 ), ' + minPx.toFixed(1) + ' ) * smoothstep( 2.0, 9.0, -mvPosition.z );';
      // las luciérnagas se prenden y se apagan, cada una a su ritmo; un tamaño mínimo en pantalla: si no, son ruido
      if (drift) tail += '\n gl_PointSize = max( gl_PointSize, 2.5 );\n vAlpha = aAlpha * ( 0.3 + 0.7 * smoothstep( -0.2, 1.0, sin( uTime * ( 0.8 + aSeed.y ) + aSeed.x * 40.0 ) ) );';
      vs = vs.replace('#include <fog_vertex>', tail);
      shader.vertexShader = vs;
      if (drift)
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vAlpha;')
          .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( diffuse, opacity * vAlpha );');
    };
    mat.customProgramCacheKey = () => 'gb-allspace-' + name;
    return mat;
  }

  /** Lo mismo para una malla instanciada de Lambert: `sway`, las hojas se mecen con el viento (cada manojo a su ritmo,
      más arriba más); `cut`, lo que queda más cerca de la cámara que `u.cut` se hunde en el suelo, achicándose de a poco
      (los pinos entre la cámara y el claro no lo tapan; un tramado se veía como puntos). */
  function extendLambert(mat, u, name, { sway = false, cut = false } = {}) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = u.time;
      shader.uniforms.uCut = u.cut;
      let vs = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;');
      if (sway)
        vs = vs.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
            float ph = instanceMatrix[ 3 ].x * 0.37 + instanceMatrix[ 3 ].z * 0.23;
            float k = 0.05 + 0.0015 * instanceMatrix[ 3 ].y;
            transformed.x += sin( uTime * 0.9 + ph ) * k;
            transformed.z += cos( uTime * 0.7 + ph * 1.3 ) * k * 0.8;
          #endif`,
        );
      if (cut)
        vs = vs.replace('#include <common>', '#include <common>\nuniform float uCut;').replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
            float cd = -( modelViewMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).z;
            transformed *= smoothstep( uCut * 0.6, uCut, cd );
          #endif`,
        );
      shader.vertexShader = vs;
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
        const b = e.target.closest?.('.as-label[data-key]');
        // con el teclado, la cámara va al árbol del rótulo enfocado (con el puntero se ve dónde se hace clic)
        if (b && b.matches(':focus-visible')) this.focus(b.dataset.key);
      });
      try {
        this.setup();
      } catch (err) {
        console.error(err);
        this.gl = false;
      }
      if (!this.gl) this.wrap.classList.add('is-flat');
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
      this.u = { time: { value: 10 }, cut: { value: 0 } };

      // la luz: el cielo desde arriba, el suelo desde abajo y el sol (la luna) de lado
      this.sunDir = new THREE.Vector3(-0.55, 0.62, 0.56).normalize();
      this.hemi = new THREE.HemisphereLight(0xffffff, 0x445544, 0.85);
      this.sun = new THREE.DirectionalLight(0xffffff, 0.7);
      this.sun.position.copy(this.sunDir).multiplyScalar(100);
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
      this.nodeMat = extendPoints(new THREE.PointsMaterial({ size: 1.15, sizeAttenuation: true, vertexColors: true, map: this.dot, transparent: true, alphaTest: 0.05, depthWrite: false }), this.u, 'node', { lift: true, minPx: 2.5 });
      this.headMat = extendPoints(new THREE.PointsMaterial({ size: 2.1, sizeAttenuation: true, vertexColors: true, map: this.dot, transparent: true, alphaTest: 0.05, depthWrite: false }), this.u, 'head', { lift: true, minPx: 5 });
      this.flyMat = extendPoints(new THREE.PointsMaterial({ size: 0.8, sizeAttenuation: true, vertexColors: true, map: this.dot, transparent: true, depthWrite: false }), this.u, 'fly', { drift: true });
      this.edgeMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.7, depthWrite: false });
      this.barkMat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
      this.woodMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
      this.leafMat = extendLambert(new THREE.MeshLambertMaterial({ color: 0xffffff }), this.u, 'leaf', { sway: true });
      this.groundMat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
      this.pineMat = extendLambert(new THREE.MeshLambertMaterial({ color: 0xffffff }), this.u, 'pine', { cut: true });
      this.footMat = new THREE.MeshBasicMaterial({ map: this.groundTex, color: 0x000000, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      this.rippleMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false });

      // las formas, una vez: el tronco con su pie que se abre en raíces, el gajo romo, un manojo de hojas de facetas, un
      // pino de dos pisos
      const prof = [];
      for (let i = 0; i <= 14; i++) {
        const y = i / 14;
        prof.push(new THREE.Vector2((1 - 0.8 * y) * (1 + 0.95 * Math.exp(-y * 20)), y));
      }
      prof.push(new THREE.Vector2(0, 1.02));
      this.trunkGeo = new THREE.LatheGeometry(prof, 9);
      // la corteza, más oscura al pie
      const tp = this.trunkGeo.attributes.position;
      const tc = new Float32Array(tp.count * 3);
      for (let i = 0; i < tp.count; i++) {
        const k = 0.72 + 0.28 * smooth(0, 0.35, tp.getY(i));
        tc.set([k, k, k], i * 3);
      }
      this.trunkGeo.setAttribute('color', new THREE.BufferAttribute(tc, 3));
      this.woodGeo = new THREE.CylinderGeometry(0.72, 1, 1, 6, 1, false).translate(0, 0.5, 0);
      this.leafGeo = faceted(new THREE.IcosahedronGeometry(1, 0));
      this.pineGeo = merge([new THREE.ConeGeometry(1, 0.62, 7, 1).translate(0, 0.45, 0), new THREE.ConeGeometry(0.68, 0.5, 7, 1).translate(0, 0.76, 0), new THREE.CylinderGeometry(0.12, 0.16, 0.2, 5, 1).translate(0, 0.1, 0)]);
      this.footGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
      this.ringGeo = new THREE.RingGeometry(0.94, 1, 72);

      this.nodes = new THREE.Points(new THREE.BufferGeometry(), this.nodeMat);
      this.heads = new THREE.Points(new THREE.BufferGeometry(), this.headMat);
      this.flies = new THREE.Points(new THREE.BufferGeometry(), this.flyMat);
      this.edges = new THREE.LineSegments(new THREE.BufferGeometry(), this.edgeMat);
      // lo transparente, en orden: las sombras sobre el suelo, las líneas, los commits y lo que flota
      this.edges.renderOrder = 2;
      this.nodes.renderOrder = 3;
      this.heads.renderOrder = 4;
      this.flies.renderOrder = 5;
      for (const o of [this.nodes, this.heads, this.flies]) o.frustumCulled = false; // se mueven en el sombreador
      this.trunks = null;
      this.wood = null;
      this.leaves = null;
      this.feet = null;
      this.ground = null;
      this.pines = null;
      this.rippleGroup = new THREE.Group();
      this.scene.add(this.edges, this.nodes, this.heads, this.flies, this.rippleGroup);
      this.tmp = new THREE.Vector3();
      this.step = new THREE.Vector3();
      this.right = new THREE.Vector3();
      this.shown = []; // los rótulos a la vista en este cuadro (se reusa: el cuadro no crea objetos)
      this.theme();
    }

    /** ¿Gira sola? Sin movimiento reducido, sin la pausa del modo TV y sin el puntero sobre un rótulo. */
    spinning() {
      return !reduceMotion() && !this.hold && !this.still && this.frozen == null;
    }

    /** ¿Algo se mueve solo (el viento en las copas, el polen)? Lo mismo que girar, salvo el puntero sobre un rótulo. */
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
      // el prado, las hojas y la corteza: tonos de bosque apagados, que no compiten con los colores de las ramas
      this.meadow = dark ? [C(0x17271f), C(0x203628)] : [bg.clone().lerp(C(0x9fbd8b), 0.82), bg.clone().lerp(C(0x7b9f69), 0.86)];
      this.rock = dark ? C(0x22333a) : bg.clone().lerp(C(0x8c9e9c), 0.75);
      this.leafCols = dark ? [C(0x2f6a4c), C(0x3d7f58), C(0x285c4f)] : [C(0x5b8c52), C(0x74a462), C(0x4b7b59)];
      this.bark = dark ? C(0x8a7461) : C(0x86684f);
      this.pineCol = dark ? C(0x1f4231) : C(0x4f7c58);
      this.barkMat.color.copy(this.bark);
      this.pineMat.color.copy(this.pineCol);
      // al pie de cada árbol: de día su sombra; de noche, el resplandor de sus faroles en el suelo
      this.footMat.color.copy(dark ? C(0xffd9a0) : C(0x000000));
      this.footMat.opacity = dark ? 0.16 : 0.32;
      this.footMat.blending = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
      this.footMat.needsUpdate = true;
      this.flyCol = dark ? C(0xe9f8a6) : C(0xfffbe6);
      this.flyMat.size = 1;
      this.flyMat.opacity = dark ? 1 : 0.9;
      const add = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
      for (const m of [this.nodeMat, this.headMat, this.rippleMat, this.flyMat]) {
        m.blending = add;
        m.needsUpdate = true;
      }
      this.edgeMat.opacity = dark ? 0.6 : 0.8;
      this.rippleMat.color.copy(this.goodCol);
      this.groundSig = ''; // el suelo, los pinos y el polen se vuelven a pintar
    }

    /** El color de una clase de rama ('ghost' o 'c<n>'): del 1 al 8 los del CSS, del 9 en adelante la paleta generada. */
    col(key) {
      let c = this.colorObjs.get(key);
      if (c) return c;
      let hex = this.colors[key];
      if (!hex) {
        const n = Number(/^c(\d+)$/.exec(key || '')?.[1]);
        hex = n > (GB.palette?.base || 8) && GB.palette?.hex ? GB.palette.hex(n, this.dark) : this.colors.ghost;
      }
      this.colorObjs.set(key, (c = new THREE.Color(hex)));
      return c;
    }

    /** Los repos, en el orden de las pestañas: [{ key, name, state, stateText }]. Los que ya no están se van; los árboles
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

    /** Una novedad en un repo: una onda sale del pie de su árbol y su rótulo se enciende un momento. */
    celebrate(key) {
      const r = this.repos.get(key);
      if (!r) return;
      r.el.classList.remove('as-news');
      void r.el.offsetWidth;
      r.el.classList.add('as-news');
      clearTimeout(r.newsTimer);
      r.newsTimer = setTimeout(() => r.el.classList.remove('as-news'), NEWS);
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
      r.el.classList.remove('as-news');
      void r.el.offsetWidth;
      r.el.classList.add('as-news');
      clearTimeout(r.newsTimer);
      r.newsTimer = setTimeout(() => r.el.classList.remove('as-news'), NEWS);
    }

    /** La cámara va hacia el árbol de un repo (sin cambiar cuánto se ve). */
    focus(key) {
      const r = this.repos.get(key);
      if (!r?.pos || !this.gl) return;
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
      if (!this.gl) return;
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

    /** Rehace el bosque con los árboles de todos: commits, madera, hojas y sombras (y, si cambió dónde va cada uno, el
        suelo, los pinos del borde y el polen). */
    build() {
      this.dirty = false;
      if (!this.gl) return;
      const list = this.order.map((k) => this.repos.get(k)).filter(Boolean);
      // dónde va cada uno: depende de lo grande que es, así que se reparte de nuevo cuando cambia una copa
      const sig = list.map((r) => `${r.key}:${r.m.crown}`).join('|');
      if (sig !== this.placeSig) {
        this.placeSig = sig;
        const at = place(list.map((r) => r.m.crown));
        list.forEach((r, i) => (r.pos = at[i]));
        if (!this.moved) {
          this.reframe = true;
          this.turn = this.bestAzimuth(); // mientras nadie mueva la cámara, mira desde donde se tapan menos
        }
      }
      // la madera con volumen: primero todos los gajos que salen de otra rama, después las ramas mismas mientras alcance
      let nN = 0;
      let nH = 0;
      let limbs = 0;
      let twigs = 0;
      let top = 0;
      for (const r of list) {
        if (!r.t) r.t = tree(r.L, r.m);
        for (const n of r.t.nodes) n.head ? nH++ : nN++;
        for (const e of r.t.edges) {
          if (e.limb) limbs++;
          else if (!e.trunk) twigs++;
        }
        top = Math.max(top, r.t.top + 2);
      }
      let budget = Math.max(0, MAX_WOOD - limbs);
      let nE = 0;
      for (const r of list)
        for (const e of r.t.edges) {
          if (e.limb || e.trunk) continue;
          e.tube = budget > 0;
          if (e.tube) budget--;
          else nE++;
        }
      const nWood = limbs + Math.min(twigs, Math.max(0, MAX_WOOD - limbs));
      // mientras nadie mueva la cámara, encuadra el bosque entero cada vez que crece (los repos cargan de a uno);
      // después manda quien mira, salvo que cambien los repos
      if (top && (this.reframe || !this.moved)) {
        this.framed = true;
        this.fitCamera(top);
      }
      const nodePos = new Float32Array(nN * 3);
      const nodeCol = new Float32Array(nN * 3);
      const nodeLift = new Float32Array(nN);
      const headPos = new Float32Array(nH * 3);
      const headCol = new Float32Array(nH * 3);
      const headLift = new Float32Array(nH);
      const edgePos = new Float32Array(nE * 6);
      const edgeCol = new Float32Array(nE * 6);
      let i = 0;
      let h = 0;
      let e = 0;
      for (const r of list) {
        const [ox, oz] = r.pos;
        const t = r.t;
        const twig = this.twigWidth(t);
        const leaf = this.leafSize(t);
        for (const n of t.nodes) {
          const c = this.col(n.color);
          // por delante de la madera en que están: el radio del tronco a esa altura, o el de la rama; la punta de una
          // rama, además, por delante de su manojo de hojas (los commits son lo que importa: no los tapa la copa)
          const lift = n.row ? (n.head ? leaf * 0.9 + 0.2 : twig + 0.12) : t.trunk * (1 - 0.8 * (n.y / Math.max(1, t.trunkTop))) + 0.25;
          if (n.head) {
            headPos.set([ox + n.x, n.y, oz + n.z], h * 3);
            headCol.set([c.r, c.g, c.b], h * 3);
            headLift[h++] = lift;
          } else {
            nodePos.set([ox + n.x, n.y, oz + n.z], i * 3);
            nodeCol.set([c.r, c.g, c.b], i * 3);
            nodeLift[i++] = lift;
          }
        }
        for (const x of t.edges) {
          if (x.limb || x.trunk || x.tube) continue;
          const c = this.col(x.color);
          edgePos.set([ox + x.a[0], x.a[1], oz + x.a[2], ox + x.b[0], x.b[1], oz + x.b[2]], e * 6);
          edgeCol.set([c.r, c.g, c.b, c.r, c.g, c.b], e * 6);
          e++;
        }
      }
      const put = (obj, attrs) => {
        obj.geometry.dispose();
        const g = new THREE.BufferGeometry();
        for (const [name, arr, size] of attrs) g.setAttribute(name, new THREE.BufferAttribute(arr, size));
        obj.geometry = g;
      };
      put(this.nodes, [
        ['position', nodePos, 3],
        ['color', nodeCol, 3],
        ['aLift', nodeLift, 1],
      ]);
      put(this.heads, [
        ['position', headPos, 3],
        ['color', headCol, 3],
        ['aLift', headLift, 1],
      ]);
      put(this.edges, [
        ['position', edgePos, 3],
        ['color', edgeCol, 3],
      ]);
      this.buildWood(list, nWood);
      this.buildLeaves(list);
      const span = this.span();
      this.spanNow = span;
      const gsig = `${this.placeSig}|${Math.round(span / 10)}`;
      if (gsig !== this.groundSig) {
        this.groundSig = gsig;
        this.buildGround(list, span);
        this.buildFlies(span, top);
      }
      this.needsRender = true;
    }

    /** El grosor de una rama de un árbol (la madera entre dos commits de la misma rama). */
    twigWidth(t) {
      return clamp(t.trunk * 0.12, 0.07, 0.3);
    }

    /** El tamaño de un manojo de hojas de un árbol: chico, para que la copa acompañe a las ramas sin taparlas. */
    leafSize(t) {
      return clamp(t.crown * 0.075 + 0.85, 1, 2.4);
    }

    /** Una malla instanciada nueva en lugar de la anterior (con lugar para `count`, y color por instancia si `tinted`). */
    swap(name, geo, mat, count, tinted) {
      const old = this[name];
      if (old) {
        this.scene.remove(old);
        old.dispose?.();
      }
      const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, count));
      // el color por instancia existe desde el principio: el programa se compila una vez con él
      if (tinted) mesh.setColorAt(0, this.bark);
      mesh.count = count;
      mesh.frustumCulled = false;
      this.scene.add((this[name] = mesh));
      return mesh;
    }

    /** La madera y el pie: un tronco por árbol (del suelo a su commit más nuevo de la rama por defecto), un gajo por cada
        arista entre dos ramas y la madera de cada rama bajo sus commits (apenas teñidos del color de la rama), y al pie,
        su sombra (o, de noche, el resplandor de sus faroles). */
    buildWood(list, nWood) {
      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const p = new THREE.Vector3();
      const s = new THREE.Vector3();
      const up = new THREE.Vector3(0, 1, 0);
      const dir = new THREE.Vector3();
      const tint = new THREE.Color();
      const trunks = this.swap('trunks', this.trunkGeo, this.barkMat, list.length, false);
      const feet = this.swap('feet', this.footGeo, this.footMat, list.length, false);
      feet.renderOrder = 0;
      const wood = this.swap('wood', this.woodGeo, this.woodMat, nWood, true);
      let wi = 0;
      list.forEach((r, i) => {
        const t = r.t;
        const [ox, oz] = r.pos;
        q.identity();
        trunks.setMatrixAt(i, m4.compose(p.set(ox, 0, oz), q, s.set(t.trunk, Math.max(1, t.trunkTop + 0.6), t.trunk)));
        feet.setMatrixAt(i, m4.compose(p.set(ox, 0.04, oz), q, s.setScalar(t.crown + 2.5))); // dentro del claro plano: sobre las lomas se rompía en manchas
        const limbW = clamp(t.trunk * 0.26, 0.12, 0.6);
        const twigW = this.twigWidth(t);
        for (const x of t.edges) {
          if (wi >= nWood) break;
          if (!x.limb && !x.tube) continue;
          dir.set(x.b[0] - x.a[0], x.b[1] - x.a[1], x.b[2] - x.a[2]);
          const len = dir.length();
          // el gajo es más grueso donde sale del tronco; la madera de una rama, más fina
          const w = x.limb ? (x.a[0] === 0 && x.a[2] === 0 ? limbW : twigW * 1.3) : twigW;
          if (len < 1e-6) q.identity();
          else q.setFromUnitVectors(up, dir.multiplyScalar(1 / len));
          // un poco más largo que el tramo: el siguiente arranca adentro de este y la rama se ve de una pieza
          wood.setMatrixAt(wi, m4.compose(p.set(ox + x.a[0], x.a[1], oz + x.a[2]), q, s.set(w, len + w * 1.2, w)));
          tint.copy(this.bark).lerp(this.col(x.color), x.limb ? 0.28 : 0.62); // la madera de una rama lleva su color: se sabe cuál es
          wood.setColorAt(wi++, tint);
        }
      });
      wood.count = wi;
      for (const mesh of [trunks, feet, wood]) {
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }

    /** Las copas: manojos de hojas de facetas, opacos, que se mecen. Uno junto a la punta de cada rama (por afuera: la
        punta, su commit más nuevo, queda en su borde) y unos cuantos en la punta del tronco; un árbol sin ramas lleva una copa redonda. La copa tiene la forma del repo. */
    buildLeaves(list) {
      const items = [];
      for (const r of list) {
        const t = r.t;
        const [ox, oz] = r.pos;
        const rand = rng(SEED ^ [...r.key].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) | 0, 7));
        const big = this.leafSize(t);
        const add = (x, y, z, sz) => items.push([ox + x, y, oz + z, sz * (0.85 + rand() * 0.35), rand(), rand()]);
        const out = (n, k) => {
          const d = Math.hypot(n.x, n.z) || 1;
          return [n.x + (n.x / d) * k, n.z + (n.z / d) * k];
        };
        const byRow = new Map();
        for (const n of t.nodes) if (n.row) (byRow.get(n.row) || byRow.set(n.row, []).get(n.row)).push(n);
        const step = Math.max(1, Math.ceil(byRow.size / 90));
        let k = 0;
        for (const ns of byRow.values()) {
          if (k++ % step) continue;
          const tip = ns[ns.length - 1];
          const [x, z] = out(tip, big * 0.8);
          add(x, tip.y - big * 0.15, z, big);
        }
        // la punta del tronco, siempre bajo hojas (si no, asoma como un muñón)
        const lone = byRow.size < 3;
        const n = lone ? 5 : 3;
        const sz = lone ? Math.max(1.6, t.crown * 0.42) : big * 1.2;
        for (let j = 0; j < n; j++) {
          const a = (j / n) * Math.PI * 2 + rand();
          const d = j ? sz * (0.55 + rand() * 0.3) : 0;
          add(Math.cos(a) * d, t.trunkTop + sz * (j ? 0.1 - rand() * 0.6 : 0.45), Math.sin(a) * d, sz);
        }
      }
      const leaves = this.swap('leaves', this.leafGeo, this.leafMat, items.length, true);
      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      const p = new THREE.Vector3();
      const s = new THREE.Vector3();
      const c = new THREE.Color();
      items.forEach(([x, y, z, sz, a, b], i) => {
        q.setFromEuler(e.set(a * 3, b * 6.28, a * b * 2));
        leaves.setMatrixAt(i, m4.compose(p.set(x, y, z), q, s.set(sz, sz * 0.82, sz)));
        c.copy(this.leafCols[Math.floor(a * this.leafCols.length) % this.leafCols.length]).multiplyScalar(0.88 + b * 0.24);
        leaves.setColorAt(i, c);
      });
      leaves.instanceMatrix.needsUpdate = true;
      if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
    }

    /** El suelo (un prado de facetas con lomas, plano en el claro de cada árbol, y cerros pasado el borde del bosque) y
        el anillo de pinos que cierra el claro. Una vez por reparto de árboles: el relieve se calcula aquí, no por cuadro. */
    buildGround(list, span) {
      const trees = list.map((r) => ({ x: r.pos[0], z: r.pos[1], crown: r.m.crown }));
      const size = Math.max(900, span * 9 + 600);
      const segs = 150;
      const cell = size / segs;
      const flat = new THREE.PlaneGeometry(size, size, segs, segs).rotateX(-Math.PI / 2);
      const fp = flat.attributes.position;
      for (let i = 0; i < fp.count; i++) {
        // los vértices, algo corridos: una grilla perfecta se lee como baldosas
        const col = i % (segs + 1);
        const row = Math.floor(i / (segs + 1));
        const edge = !col || !row || col === segs || row === segs;
        const x = fp.getX(i) + (edge ? 0 : (hash(col, row) - 0.5) * cell * 0.45);
        const z = fp.getZ(i) + (edge ? 0 : (hash(row + 911, col) - 0.5) * cell * 0.45);
        fp.setXYZ(i, x, relief(x, z, trees, span), z);
      }
      const geo = faceted(flat);
      const gp = geo.attributes.position;
      const color = new Float32Array(gp.count * 3);
      const c = new THREE.Color();
      for (let f = 0; f < gp.count; f += 3) {
        const x = (gp.getX(f) + gp.getX(f + 1) + gp.getX(f + 2)) / 3;
        const y = (gp.getY(f) + gp.getY(f + 1) + gp.getY(f + 2)) / 3;
        const z = (gp.getZ(f) + gp.getZ(f + 1) + gp.getZ(f + 2)) / 3;
        const jitter = noise(x * 0.35 + 3.3, z * 0.35 - 1.7);
        c.copy(this.meadow[0]).lerp(this.meadow[1], clamp(jitter * 0.8 + (y + 2) * 0.05, 0, 1));
        c.lerp(this.rock, smooth(8, 40, y) * 0.85);
        for (let k = 0; k < 3; k++) color.set([c.r, c.g, c.b], (f + k) * 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
      if (this.ground) {
        this.scene.remove(this.ground);
        this.ground.geometry.dispose();
      }
      this.ground = new THREE.Mesh(geo, this.groundMat);
      this.ground.renderOrder = -5;
      this.scene.add(this.ground);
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
        tint.setScalar(0.75 + rand() * 0.4);
        pines.setColorAt(n++, tint);
      }
      pines.count = n;
      pines.instanceMatrix.needsUpdate = true;
      if (pines.instanceColor) pines.instanceColor.needsUpdate = true;
    }

    /** El polen (de día) o las luciérnagas (de noche) que derivan entre los árboles. */
    buildFlies(span, top) {
      const rand = rng(SEED ^ 0x51f1);
      const pos = new Float32Array(FIREFLIES * 3);
      const col = new Float32Array(FIREFLIES * 3);
      const alpha = new Float32Array(FIREFLIES);
      const seed = new Float32Array(FIREFLIES * 3);
      const reach = span + 12;
      const hi = Math.max(10, (top || 20) * 0.6);
      for (let i = 0; i < FIREFLIES; i++) {
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * reach;
        pos.set([Math.cos(a) * r, 1 + Math.pow(rand(), 1.6) * hi, Math.sin(a) * r], i * 3);
        const l = 0.8 + rand() * 0.2;
        col.set([this.flyCol.r * l, this.flyCol.g * l, this.flyCol.b * l], i * 3);
        alpha[i] = 0.6 + rand() * 0.4;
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
        if (this.goal) {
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
        const changed = this.controls.update();
        if (changed || moving || alive) this.needsRender = true;
        const due = this.needsRender && (!(spin || alive) || moving || this.dragging || now - this.lastDraw >= AMBIENT_MS);
        if (due) {
          if (alive) this.u.time.value = now / 1000;
          // los pinos entre la cámara y el claro se desvanecen (el claro siempre se ve); desde adentro del claro, ninguno
          this.u.cut.value = Math.max(0, Math.hypot(this.camera.position.x, this.camera.position.z) - this.spanNow * 0.85);
          this.sky.position.copy(this.camera.position);
          this.renderer.render(this.scene, this.camera);
          this.placeLabels();
          this.lastDraw = now;
          this.needsRender = false;
        }
        if (spin || alive || moving || changed || this.dragging || this.needsRender) this.kick(); // con la inercia, hasta que se detiene
      } else this.placeLabels();
    }

    /** Cada rótulo sobre su árbol, con un tallo que baja a su copa (o escondido si su árbol quedó fuera de cuadro o
        detrás de la cámara). Si dos se pisan, el del árbol más lejano sube y su tallo se alarga; ninguno se sale del
        cuadro por los lados ni por arriba. Sin 3D, en una lista. */
    placeLabels() {
      if (!this.gl) return;
      const w = this.w || this.wrap.clientWidth;
      const h = this.h || this.wrap.clientHeight;
      const shown = this.shown;
      shown.length = 0;
      this.right.setFromMatrixColumn(this.camera.matrixWorld, 0);
      for (const k of this.order) {
        const r = this.repos.get(k);
        if (!r?.pos) continue;
        this.tmp.set(r.pos[0], (r.t?.top ?? r.m.height) + 1.5, r.pos[1]).project(this.camera);
        const off = this.tmp.z > 1 || this.tmp.x < -1.02 || this.tmp.x > 1.02 || this.tmp.y < -1.02 || this.tmp.y > 1.02;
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
      this.note.textContent = this.opts.text?.('webgl.missing') || '';
      this.wrap.setAttribute('aria-label', this.opts.text?.('all.spaceAria', { n: this.order.length }) || '');
    }
  }

  GB.allspace = { viewParam, measure, sizeParts, place, lane, tree, relief, create: (wrap, opts) => new Space(wrap, opts), MAX_NODES, H_MIN, H_MAX, CROWN_MIN, CROWN_MAX, GAP };
})(window.GB);
