/* GraphBranch — vista 3D con Three.js.
   El tiempo avanza hacia la cámara (eje Z): lo más nuevo queda adelante, junto
   al anillo del presente, y la historia se pierde en la niebla. La rama por
   defecto es el tronco central; las demás se reparten a su alrededor en una
   espiral (girasol), las más activas más cerca del tronco, así caben decenas
   de ramas sin taparse. Recibe el mismo layout que la vista 2D.

   Rendimiento: los commits y todas las aristas se dibujan con InstancedMesh
   (unas pocas llamadas de dibujo aunque haya miles de ramas): las curvas de
   bifurcación y merge son tramos rectos instanciados, más densos donde la
   curva dobla, y las líneas punteadas van todas en un solo objeto. Los halos
   son cuadrados instanciados. Las matrices se reescriben solo mientras algo
   se mueve; en reposo cada cuadro solo avanza los uniformes de los efectos
   (pulsos, polvo, estrellas) y se dibuja a ~30 fps, o nada si el sistema pide
   reducir el movimiento. Las etiquetas de rama son HTML: se crean al
   mostrarse y, con muchas ramas, solo se ven las más cercanas que no se pisan.
   Al pasar el puntero por una etiqueta su rama se resalta y lo demás se funde
   con el fondo; de cerca, cada commit muestra su mensaje.

   Modo galaxias (galaxy.js): el mismo layout, en otro lugar. Cada rama es una galaxia, sus
   commits un brazo en espiral y sus archivos, planetas que aparecen al acercarse; el valle,
   el anillo del presente y los días dejan paso al espacio. Todo lo demás (efectos, director,
   vuelo, Replay) sigue igual: solo cambian las posiciones de destino y las curvas, y las aristas
   se apagan junto a la cámara (del todo al entrar en una galaxia). */
(function (GB) {
  'use strict';
  const { U, i18n } = GB;
  const tr = i18n.t;
  const SP = 2.0; // distancia entre commits en el eje del tiempo
  const LANE_C = 3.0; // escala de la espiral de carriles
  const GOLDEN = 2.399963229728653;
  const DUR = 700; // reacomodo de commits y etiquetas
  const MORPH = 1500; // al cambiar entre el valle y las galaxias, cada commit vuela a su lugar nuevo
  const ARRIVE = 650; // vuelo de un commit nuevo desde el presente hasta su lugar
  const ARRIVE_Z = 7; // desde cuán lejos (hacia la cámara) llega
  const NODE_R = 0.42;
  const HEAD_SCALE = 1.55;
  const NODE_GLOW_DARK = 0.36; // la luz propia de un commit de noche (era 0,5: los colores claros se quemaban a blanco)
  const LINE_GLOW_DARK = 0.26; // la de un tubo (era 0,42)
  const LABEL_DIM = 0.8; // lo más tenue de una etiqueta con texto: con menos, su tinta baja de 4,5:1 (WCAG 1.4.3)
  const FAR_GLOW_DARK = 0.55; // de noche, la luz propia que gana lo que se mete en la niebla (ver FAR_GLOW_GLSL)
  const EDGE_DARK = 0.42; // cuánto se oscurece el borde de una esfera: separa dos commits que se tapan en la pantalla
  const OBSTACLE_PX = 1.5; // desde este radio en pantalla, un commit es un obstáculo para las etiquetas
  const COMMIT_HALO = 1.15; // el tamaño del halo de un commit de noche (el de una punta es aparte)
  const HIDE_PX = 3; // y desde este, si el único lugar de una etiqueta lo tapa, la etiqueta se oculta en vez de atenuarse
  const EDGE_R = 0.055; // radio de las aristas: finas, como líneas
  const TRUNK_K = 2.4; // el tronco (la rama por defecto), tantas veces más grueso
  /* De dónde mira la cámara de entrada (desde el objetivo): de tres cuartos y desde la izquierda (el pasado a la
     izquierda y al fondo, el presente a la derecha y adelante, como en la 2D), más hacia el fondo del valle para que se
     vean sus dos laderas, y baja: así el horizonte, con su sol o su luna, queda en el tercio de arriba. Más alta (0,34)
     y más de costado, la vista de entrada era casi todo suelo y el valle tenía una sola ladera. */
  const VIEW = [-0.5, 0.15, 0.86];

  /** Dónde cae el horizonte en la pantalla, de -1 (abajo) a 1 (arriba), con la cámara mirando al objetivo desde `dir` y
      un campo vertical de `fov` grados (el horizonte lejano está a la altura de la cámara). */
  function horizonY(dir, fov) {
    const elev = Math.asin(dir[1] / Math.hypot(dir[0], dir[1], dir[2]));
    return Math.tan(elev) / Math.tan((fov * Math.PI) / 360);
  }

  /** Cuánto se ve el anillo del presente (de 0 a 1): `near`, la distancia de la cámara a su centro en radios del
      anillo; `edgeOn`, cuánto se lo mira de frente (0, de canto); `fov`, el campo vertical en grados. Atravesándolo o de
      canto se apaga; grande en la pantalla (cruza la vista de lado a lado, como un rayón) queda tenue, y se marca entero
      solo cuando se ve chico, alrededor de las puntas. */
  function portalFade(near, edgeOn, fov) {
    const screen = 1 / Math.max(1e-3, near * Math.tan((fov * Math.PI) / 360)); // su radio, en mitades del alto
    const big = clamp((1.25 - screen) / 0.8, 0.12, 1);
    return clamp((near - 1.1) / 1.2, 0, 1) * clamp(edgeOn * 3, 0.25, 1) * big;
  }
  /** Cuánto se ve una etiqueta con texto (el nombre de una rama, la fecha de un día) según lo lejos que esté: más tenue
      con la distancia, como lo que nombra en la bruma, pero no bajo LABEL_DIM, porque se sigue leyendo. Quien la llama solo
      baja de ahí la que otra tapa y las que no son de la rama resaltada. */
  function labelFade(dist, range) {
    return clamp(1.15 - (dist - 30) / range, LABEL_DIM, 1);
  }
  const GHOST_R = 0.035;
  const RADIAL = 12; // lados de los tubos (de cerca, menos se ven como facetas)
  const RADIAL_MID = 8; // con miles de tramos
  const THIN_D = 12; // a menos de esta distancia de la cámara los tubos se afinan: tope de grosor aparente
  const LOST_FOG = 0.75; // con la punta tan metida en la niebla (de 0 a 1), su etiqueta ya no se muestra: un solo criterio
  const LABEL_TRIES = 12; // lugares que prueba la etiqueta de una rama antes de atenuarse: cuatro lados, a tres distancias
  const MIN_PX = 2; // y lejos, nunca más finos que esto en pantalla (en píxeles): más finos se cortaban en guiones
  const HEAD_H = 24; // el alto de la etiqueta de una rama, el del CSS (.g3-head)
  /** El ancho de la etiqueta de una rama, sumado sin medir el DOM (fuente monoespaciada, los rellenos y espacios de .g3-head):
      sirve para ver cuáles se pisan, así que cuenta todo lo que la etiqueta muestra: nombre, PR, estado del CI y la marca de fijada. */
  const headFont = (isDefault) => (isDefault ? GB.graphShared.LABEL_FONT.replace(/^\d+/, '600') : GB.graphShared.LABEL_FONT); // la rama por defecto va más gruesa (.g3-head.default)
  function headWidth({ name, isDefault, pr, ci, pinned }) {
    const { measure, SMALL_FONT, CI_MARK } = GB.graphShared;
    const extra = (text) => (text ? 6 + measure(text, SMALL_FONT) : 0);
    return Math.ceil(33 + measure(name, headFont(isDefault)) + extra(pr) + extra(CI_MARK[ci]) + (pinned ? 13 : 0));
  }
  /** El de la fecha de un día o el mensaje de un commit, con su relleno. */
  const smallWidth = (text) => Math.ceil(GB.graphShared.measure(text, GB.graphShared.SMALL_FONT) + 12);
  /** A cuántos píxeles de su punta va una etiqueta (en la dirección `dx`, `dy`, unitaria) para que su caja (de alto `h`,
      anclada por el borde del lado hacia el que va, o centrada en alto) no toque el cuadrado inscrito de su esfera, de
      radio `rr` en la pantalla. Nunca menos que `base`. */
  function labelOffset(dx, dy, rr, h, base) {
    const half = rr * 0.9; // casi el círculo: con su cuadrado inscrito, la esquina redondeada de la etiqueta lo rozaba
    const side = Math.abs(dx) >= 0.2 ? (half + 6) / Math.abs(dx) : Infinity; // de costado
    const over = Math.abs(dy) > 0.05 ? (half + 4 + h / 2) / Math.abs(dy) : Infinity; // por arriba o por abajo
    return Math.max(base, Math.min(side, over));
  }

  /** ¿Se oculta la etiqueta de una rama? Si su único lugar posible tapa una esfera (`onBall`), o si su punta, a `dist` de
      la cámara, ya casi no se ve en la niebla lineal de `near` a `far`. */
  function labelLost(onBall, dist, near, far) {
    return !!onBall || (dist - near) / Math.max(1e-3, far - near) > LOST_FOG;
  }

  const smooth01 = (a, b, x) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };

  /** Cuánto se ve (de 0 a 1) el anillo de un día en un punto que está a `dist` de la cámara, mirado de frente en
      `facing` (1, de frente; 0, de canto), para un anillo de radio `R`: lo mismo que su sombreador (ver updateDays), así
      la fecha solo aparece donde se ve su anillo (sin él, flotaba suelta sobre el llano). */
  function ringSeen(dist, facing, R) {
    return smooth01(R * 1.2, R * 3.5, dist) * smooth01(0.12, 0.4, facing);
  }

  /** Lo que mide un píxel a una unidad de distancia, con un campo vertical de `fov` grados y `h` píxeles de alto. */
  const pxAt = (fov, h) => (2 * Math.tan((fov * Math.PI) / 360)) / Math.max(1, h);
  const CLEAR_D = 10; // en el espacio, fuera de las galaxias, las aristas se apagan a menos de esto de la cámara
  const AMBIENT_MS = 31; // en reposo, los efectos se dibujan a ~30 fps
  const WARM_LAYER = 31; // la capa en que se estrena cada lote de programas antes del primer cuadro (warmUp)
  const WARM_FRAMES = 60; // y el tope de cuadros de ese estreno: después, el primer cuadro estrena lo que quede
  const WARM_MS = 40; // si un cuadro de ese estreno llega antes que esto desde el anterior, el siguiente estrena el doble
  const MAX_PIXELS = 4.6e6; // tope de píxeles del lienzo (pantallas 4K a pantalla completa)
  const SPIN_SPEED = 0.037; // rad/s del giro lento
  const SWAY = 0.55; // en el valle el giro es un vaivén: hasta tantos radianes a cada lado…
  const SWAY_T = 95; // …en tantos segundos de ida y vuelta (a la misma velocidad que el giro)
  const CURVE_SEGS = 18; // tramos de una curva lejana (las cortas, menos)
  const GRID_CELL = 96; // lado en píxeles de cada celda de la grilla de etiquetas
  const FADE_MAX = 60; // hasta tantas ramas a la vista las tapadas se atenúan; con más, se ocultan
  const NOTE_D = 19; // a menos de esta distancia de la cámara (en la vista general, más), cada commit muestra su mensaje
  const MAX_NOTES = 14; // mensajes a la vez, como mucho
  const DIM = 0.82; // con una rama resaltada, cuánto se funde lo demás con el fondo
  const HL_MS = 220; // lo que tarda en apagarse o volver
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const EMPTY = Object.freeze([]); // la lista vacía de lo que se recorre en cada cuadro: una sola, sin crear otra
  /** Escribe un punto en `pts` desde `o` y devuelve el índice siguiente (función del módulo: ni cierre ni objeto por llamada). */
  function putPt(pts, o, x, y, z) {
    pts[o] = x;
    pts[o + 1] = y;
    pts[o + 2] = z;
    return o + 3;
  }
  const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
  const easeOut = (p) => 1 - Math.pow(1 - p, 3);
  const easeOutBack = (p) => 1 + 2.2 * Math.pow(p - 1, 3) + 1.2 * Math.pow(p - 1, 2);
  const motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const reduceMotion = () => !!motionQuery?.matches;

  function lane(row) {
    if (row <= 0) return [0, 0];
    const r = LANE_C * Math.sqrt(row);
    const a = row * GOLDEN + Math.PI / 2;
    return [Math.cos(a) * r, Math.sin(a) * r];
  }

  /* ---------- shaders ---------- */

  /* Materiales estándar retocados: el emisivo toma el color de cada instancia, los commits
     tienen un brillo de borde (parecen esferas de vidrio) y las ramas vivas llevan pulsos de
     luz que viajan hacia el presente. Los pulsos dependen de la posición en el mundo, así
     que recorren igual las rectas instanciadas y las curvas. */
  const EMISSIVE = '#include <emissivemap_fragment>';
  /* la luz propia toma el color de la rama; un color claro (menta, rosa pálido) brilla menos: con la misma luz que uno
     oscuro, de noche llegaba a blanco y perdía lo que dice de qué rama es */
  const TINT_GLSL = `
    #ifdef USE_COLOR
      totalEmissiveRadiance *= vColor * ( 1.0 - 0.6 * smoothstep( 0.5, 0.9, dot( vColor, vec3( 0.299, 0.587, 0.114 ) ) ) );
    #endif`;
  /* lo que ya se perdió en la niebla no se dibuja: se saca del recorte la instancia entera
     (por su extremo más cercano, así ningún tubo queda a medias) */
  const FOG_CULL_GLSL = `
    #ifdef USE_INSTANCING
      float gbNear = min( -( modelViewMatrix * instanceMatrix[ 3 ] ).z, -( modelViewMatrix * ( instanceMatrix[ 3 ] + instanceMatrix[ 2 ] ) ).z );
      if ( gbNear > gbFog.y + 2.0 ) gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 );
    #endif`;

  /* De noche, lo que se va metiendo en la niebla gana luz propia del color de su rama: la niebla lo lleva al color de la
     bruma, que de noche es más clara que una esfera o un tubo apagados, y a media distancia quedaban como siluetas
     negras recortadas contra ella. gbFarGlow: cuánto (0 de día). */
  const FAR_GLOW_GLSL = `
    #ifdef USE_FOG
      totalEmissiveRadiance += diffuseColor.rgb * gbFarGlow * smoothstep( 0.0, 0.6, ( fogDepth - fogNear ) / max( fogFar - fogNear, 1e-3 ) );
    #endif`;

  /* Y, de noche, nada del grafo queda mucho más oscuro que la niebla, y lo que ya está a media niebla, no más oscuro que
     ella (world.js la aclara de noche hacia el halo de la luna, lo que hay detrás en el horizonte): con solo la luz de arriba, un commit
     de un color oscuro seguía siendo una silueta negra recortada contra ella. gbFogLift: 1 de noche, 0 de día (de día lo
     lejano oscuro contra la bruma clara es la perspectiva aérea de siempre). */
  const FOG_LIFT_GLSL = `#include <fog_fragment>
    #ifdef USE_FOG
      gl_FragColor.rgb = max( gl_FragColor.rgb, fogColor * gbFogLift * mix( 0.85, 1.0, smoothstep( 0.0, 0.4, fogFactor ) ) );
    #endif`;

  /** `edge`: un contorno apenas más oscuro en el borde de cada esfera (dos commits que se tapan en la pantalla se veían
      como una sola píldora). Los cubos de vidrio de los agentes no lo llevan: sus caras enteras se oscurecerían. */
  function nodeHook(uniforms, { edge = false } = {}) {
    return (sh) => {
      sh.uniforms.gbRim = uniforms.rim;
      sh.uniforms.gbFog = uniforms.fog;
      sh.uniforms.gbFarGlow = uniforms.farGlow;
      sh.uniforms.gbFogLift = uniforms.fogLift;
      sh.vertexShader = 'uniform vec2 gbFog;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>${FOG_CULL_GLSL}`);
      let fs = sh.fragmentShader.replace(
        EMISSIVE,
        `${EMISSIVE}${TINT_GLSL}
          float gbF = 1.0 - abs( dot( normal, normalize( vViewPosition ) ) );
          totalEmissiveRadiance += diffuseColor.rgb * gbF * gbF * gbF * gbRim;${FAR_GLOW_GLSL}`,
      );
      // el contorno mide al menos ~1,5 px en la pantalla (con fwidth, en WebGL 2): como fracción del radio, en una esfera
      // lejana de pocos píxeles desaparecía y sus vecinas volvían a fundirse
      if (edge)
        fs = fs.replace(
          '#include <tonemapping_fragment>',
          `#if __VERSION__ >= 300
            float gbW = max( 0.18, 2.5 * fwidth( gbF ) );
          #else
            float gbW = 0.18;
          #endif
          gl_FragColor.rgb *= 1.0 - ${EDGE_DARK.toFixed(2)} * smoothstep( 1.0 - gbW, 1.0 - gbW * 0.25, gbF );
          #include <tonemapping_fragment>`,
        );
      fs = fs.replace('#include <fog_fragment>', FOG_LIFT_GLSL);
      sh.fragmentShader = 'uniform float gbRim;\nuniform float gbFarGlow;\nuniform float gbFogLift;\n' + fs;
    };
  }

  /* Tope de grosor aparente: un tubo que pasa junto a la cámara se afina (como una línea de ancho
     fijo en pantalla) en vez de volverse una cañería que tapa la vista. Y un piso: lejos, un tubo más
     fino que un píxel se cortaba en guiones, así que nunca baja de MIN_PX de ancho en pantalla (gbPx
     es lo que mide un píxel a una unidad de distancia). El cilindro unitario va por z de 0 a 1, así que
     (0, 0, position.z) es el punto del eje bajo cada vértice, y el largo de la primera columna de la
     instancia es su radio. */
  const THIN_GLSL = `
    #include <begin_vertex>
    #ifdef USE_INSTANCING
      vec3 gbAxis = ( instanceMatrix * vec4( 0.0, 0.0, position.z, 1.0 ) ).xyz;
      float gbDepth = -( modelViewMatrix * vec4( gbAxis, 1.0 ) ).z;
      float gbK = clamp( gbDepth / gbThin, 0.05, 1.0 );
      float gbR = length( instanceMatrix[ 0 ].xyz ) * gbK;
      float gbWide = max( 1.0, gbPx * gbDepth * ${(MIN_PX / 2).toFixed(2)} / max( gbR, 1e-5 ) );
      transformed.xy *= gbK * gbWide;
    #else
      vec3 gbAxis = transformed;
      float gbWide = 1.0;
    #endif`;

  /* En el espacio las aristas se apagan junto a la cámara: al entrar en una galaxia, su brazo y los
     puentes que la cruzan dejan paso a las estrellas y los planetas (ver beforeRender). gbNear es
     (invisible hasta, entera desde); con 0 no se apaga nada: en el valle las aristas son el grafo. Lo
     que se apagó del todo no escribe profundidad, así no recorta lo que queda detrás. */
  const NEAR_FS = `
    if ( gbNear.y > 0.0 ) {
      diffuseColor.a *= smoothstep( gbNear.x, gbNear.y, vGbDist );
      if ( diffuseColor.a < 0.004 ) discard;
    }
    #include <alphatest_fragment>`;

  function nearFade(sh, near) {
    sh.uniforms.gbNear = near;
    sh.vertexShader =
      'varying float vGbDist;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n      vGbDist = length( mvPosition.xyz );');
    sh.fragmentShader = 'uniform vec2 gbNear;\nvarying float vGbDist;\n' + sh.fragmentShader.replace('#include <alphatest_fragment>', NEAR_FS);
  }

  /** Tubos sin pulsos (tramos de la historia que sigue): solo el afinado junto a la cámara. */
  function thinHook(thin, near, px, fogLift) {
    return (sh) => {
      sh.uniforms.gbThin = thin;
      sh.uniforms.gbPx = px;
      sh.uniforms.gbFogLift = fogLift;
      sh.vertexShader = 'uniform float gbThin;\nuniform float gbPx;\n' + sh.vertexShader.replace('#include <begin_vertex>', THIN_GLSL);
      sh.fragmentShader = 'uniform float gbFogLift;\n' + sh.fragmentShader.replace('#include <fog_fragment>', FOG_LIFT_GLSL);
      nearFade(sh, near);
    };
  }

  function flowHook(flow, time, fog, thin, near, px, farGlow, fogLift) {
    return (sh) => {
      sh.uniforms.gbFarGlow = farGlow;
      sh.uniforms.gbFogLift = fogLift;
      sh.uniforms.gbFlow = flow;
      sh.uniforms.gbTime = time;
      sh.uniforms.gbFog = fog;
      sh.uniforms.gbThin = thin;
      sh.uniforms.gbPx = px;
      // el pulso se mide sobre el eje del tubo, no sobre su superficie: así su frente es
      // perpendicular al tubo y no una cuña (de cerca se veía como una punta de flecha)
      sh.vertexShader =
        'uniform vec2 gbFog;\nuniform float gbThin;\nuniform float gbPx;\nvarying vec3 vGbPos;\nvarying float vGbWide;\n' +
        sh.vertexShader.replace('#include <begin_vertex>', THIN_GLSL).replace(
          '#include <project_vertex>',
          `#include <project_vertex>${FOG_CULL_GLSL}
          vGbPos = ( modelMatrix * vec4( gbAxis, 1.0 ) ).xyz;
          vGbWide = gbWide;`,
        );
      sh.fragmentShader =
        'uniform float gbFlow;\nuniform float gbTime;\nuniform float gbFarGlow;\nuniform float gbFogLift;\nvarying vec3 vGbPos;\nvarying float vGbWide;\n' +
        sh.fragmentShader.replace(
          EMISSIVE,
          `${EMISSIVE}${TINT_GLSL}
          float gbQ = fract( vGbPos.z * 0.11 - gbTime * 0.24 + length( vGbPos.xy ) * 0.37 );
          // cometa: la cola sube despacio y el frente se apaga suave, sin corte seco
          float gbP = smoothstep( 0.6, 0.93, gbQ ) * ( 1.0 - smoothstep( 0.93, 1.0, gbQ ) );
          // en un tubo lejano, ensanchado hasta el piso de grosor, los pulsos se leían como guiones: se apagan
          gbP /= vGbWide * vGbWide;
          totalEmissiveRadiance += mix( diffuseColor.rgb, vec3( 1.0 ), 0.15 ) * gbP * gbFlow;${FAR_GLOW_GLSL}`, // del color del tubo: más blanco, lo quemaba
        ).replace('#include <fog_fragment>', FOG_LIFT_GLSL);
      nearFade(sh, near);
    };
  }

  /* halos: cuadrados que miran a la cámara; se desvanecen con la misma niebla de la escena */
  const GLOW_VS = `
    attribute vec3 iPos;
    attribute vec4 iColor;
    attribute vec2 iSize;
    uniform float uTime;
    uniform vec2 uFog;
    varying vec2 vUv;
    varying vec4 vColor;
    void main() {
      float beat = iSize.y * sin( uTime * 2.4 + iPos.z * 0.45 );
      vec4 mv = modelViewMatrix * vec4( iPos, 1.0 );
      // tamaño aparente con tope: un halo que pasa junto a la cámara no tapa la vista
      float size = min( iSize.x, max( 0.05, -mv.z ) * 0.16 );
      mv.xy += position.xy * size * ( 1.0 + 0.14 * beat );
      gl_Position = projectionMatrix * mv;
      vUv = uv;
      float fade = 1.0 - smoothstep( uFog.x, uFog.y, -mv.z );
      vColor = vec4( iColor.rgb, iColor.a * fade * ( 1.0 + 0.25 * beat ) );
      if ( vColor.a < 0.004 ) gl_Position = vec4( 0.0, 0.0, 2.0, 1.0 ); // perdido en la niebla: fuera del recorte
    }`;
  const GLOW_FS = `
    varying vec2 vUv;
    varying vec4 vColor;
    void main() {
      float d = length( vUv - 0.5 ) * 2.0;
      if ( d >= 1.0 ) discard;
      float a = 1.0 - d;
      a = a * a * 0.7 + pow( a, 6.0 ) * 0.3;
      gl_FragColor = vec4( vColor.rgb, a * vColor.a );
    }`;

  /* anillo del presente: línea fina, halo que respira y marcas que giran despacio */
  const PORTAL_VS = `
    varying vec2 vP;
    void main() {
      vP = position.xy;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }`;
  const PORTAL_FS = `
    uniform vec3 uColor;
    uniform float uTime;
    uniform float uOpacity;
    uniform float uFlash;
    varying vec2 vP;
    void main() {
      vec2 p = vP;
      float r = length( p );
      float dl = ( r - 1.0 ) / 0.006;
      float dh = ( r - 1.0 ) / 0.04;
      float line = exp( -dl * dl );
      float halo = exp( -dh * dh );
      float ang = atan( p.y, p.x ) / 6.2831853 + uTime * 0.006;
      float ticks = step( 0.9, fract( ang * 120.0 ) ) * step( 1.018, r ) * step( r, 1.034 ) * 0.45;
      float major = step( 0.985, fract( ang * 12.0 ) ) * step( 1.018, r ) * step( r, 1.05 ) * 0.45;
      float inner = smoothstep( 0.9, 1.0, r ) * ( 1.0 - step( 1.0, r ) ) * 0.05;
      float k = line * 0.6 + halo * ( 0.1 + 0.05 * sin( uTime * 1.3 ) ) + ticks * 0.16 + major * 0.3 + inner;
      k += uFlash * ( halo * 0.7 + line * 0.4 + inner * 3.0 );
      gl_FragColor = vec4( uColor, clamp( k, 0.0, 1.0 ) * uOpacity );
    }`;

  /* PR fusionado: un cometa recorre el tubo del arco y deja una estela que se apaga */
  const ARC_VS = `
    varying float vU;
    void main() {
      vU = uv.x;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }`;
  const ARC_FS = `
    uniform vec3 uColor;
    uniform float uHead;
    uniform float uOpacity;
    varying float vU;
    uniform float uPath;
    void main() {
      float d = uHead - vU;
      // por delante del cometa, el trayecto apenas insinuado; por detrás, la estela que se apaga
      float a = ( d < 0.0 ? uPath : exp( -d * 2.5 ) ) * uOpacity;
      if ( a < 0.004 ) discard;
      gl_FragColor = vec4( mix( uColor, vec3( 1.0 ), d < 0.0 ? 0.0 : exp( -d * 30.0 ) * 0.7 ), a );
    }`;

  /* PR abierto: un haz vertical que se desvanece hacia arriba, con bandas de luz que suben */
  const BEAM_VS = `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }`;
  const BEAM_FS = `
    uniform vec3 uColor;
    uniform float uOpacity;
    uniform float uTime;
    varying vec2 vUv;
    void main() {
      float fall = pow( 1.0 - vUv.y, 1.5 );
      float bands = 0.72 + 0.28 * sin( vUv.y * 24.0 - uTime * 6.0 );
      gl_FragColor = vec4( mix( uColor, vec3( 1.0 ), 0.2 ), fall * bands * uOpacity );
    }`;

  /* estrellas lejanas: siguen a la cámara (solo giran con la vista) y titilan */
  const STAR_VS = `
    attribute float aSeed;
    uniform float uTime;
    uniform float uPx;
    uniform float uAll;
    varying float vA;
    void main() {
      // en el plano lejano: las montañas (que llegan más lejos que la esfera de estrellas) las tapan, nunca al revés
      gl_Position = ( projectionMatrix * modelViewMatrix * vec4( position, 1.0 ) ).xyww;
      gl_PointSize = ( 0.9 + aSeed * aSeed * 2.3 ) * uPx;
      vA = ( 0.3 + 0.7 * aSeed ) * ( 0.75 + 0.25 * sin( uTime * ( 0.5 + aSeed * 1.9 ) + aSeed * 91.0 ) );
      vA *= mix( smoothstep( -0.02, 0.12, normalize( position ).y ), 1.0, uAll ); // bajo el horizonte está el suelo (en el espacio, no)
    }`;
  /* polvo alrededor de las ramas: deriva despacio hacia el pasado, en una ventana que sigue a la vista */
  const DUST_VS = `
    attribute float aSeed;
    uniform float uTime;
    uniform float uR;
    uniform float uZ0;
    uniform float uLen;
    uniform float uScale;
    uniform vec2 uFog;
    varying float vA;
    void main() {
      float z = uZ0 + mod( position.z * uLen - uTime * 0.35 - uZ0, uLen );
      float ang = position.x + sin( uTime * 0.07 + aSeed * 6.2831 ) * 0.04;
      float r = uR * position.y;
      vec4 mv = modelViewMatrix * vec4( cos( ang ) * r, sin( ang ) * r, z, 1.0 );
      gl_Position = projectionMatrix * mv;
      gl_PointSize = max( 1.0, ( 0.09 + aSeed * 0.15 ) * uScale / max( 0.1, -mv.z ) );
      float u = ( z - uZ0 ) / uLen;
      vA = ( 1.0 - smoothstep( uFog.x, uFog.y, -mv.z ) ) * smoothstep( 0.0, 0.1, u ) * smoothstep( 1.0, 0.9, u ) * ( 0.35 + 0.65 * aSeed );
    }`;
  const POINT_FS = `
    uniform vec3 uColor;
    uniform float uOpacity;
    varying float vA;
    void main() {
      float d = length( gl_PointCoord - 0.5 ) * 2.0;
      float a = 1.0 - smoothstep( 0.0, 1.0, d );
      gl_FragColor = vec4( uColor, a * a * vA * uOpacity );
    }`;

  /* el mapa del repo pintado en el fondo del valle: la sombra de cada rama, que se pierde con la niebla */
  const GROUND_VS = `
    uniform vec2 uFog;
    varying vec3 vC;
    varying float vA;
    void main() {
      vec4 mv = modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
      gl_Position = projectionMatrix * mv;
      vC = instanceColor;
      // se pierde a lo lejos y también muy cerca: bajo la cámara, de costado, se leía como cables sueltos
      vA = ( 1.0 - smoothstep( uFog.x * 0.6, uFog.y * 0.85, -mv.z ) ) * smoothstep( uFog.x * 0.6, uFog.x * 1.8, -mv.z );
    }`;
  const GROUND_FS = `
    uniform float uOpacity;
    uniform vec3 uMute;
    varying vec3 vC;
    varying float vA;
    void main() {
      // a medio camino entre el color de la rama y el de las curvas del mapa: una huella, no un segundo grafo
      gl_FragColor = vec4( mix( vC, uMute, 0.45 ), vA * uOpacity );
    }`;

  /* ---------- lotes instanciados ---------- */

  const nextCap = (n) => Math.max(64, 2 ** Math.ceil(Math.log2(Math.max(1, n))));

  /** Marca para subir a la GPU solo los primeros `count` valores del atributo. */
  function upload(attr, count) {
    attr.updateRange.offset = 0;
    attr.updateRange.count = Math.max(1, count);
    attr.needsUpdate = true;
  }

  /** InstancedMesh que crece según haga falta. Se rellena entero en cada pasada: begin(n), point/segment…, end(). */
  class Instances {
    constructor(parent, geo, mat) {
      this.parent = parent;
      this.geo = geo;
      this.mat = mat;
      this.cap = 0;
      this.n = 0;
      this.mesh = null;
    }

    setGeometry(geo) {
      if (geo === this.geo) return;
      this.geo = geo;
      if (this.mesh) this.mesh.geometry = geo;
    }

    begin(max) {
      if (!this.mesh || max > this.cap) this.alloc(nextCap(max));
      this.n = 0;
      this.m = this.mesh.instanceMatrix.array;
      this.c = this.mesh.instanceColor.array;
    }

    alloc(cap) {
      const mesh = new THREE.InstancedMesh(this.geo, this.mat, cap);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false; // las instancias se reparten por toda la escena
      mesh.count = 0;
      if (this.mesh) {
        this.parent.remove(this.mesh);
        this.mesh.dispose();
      }
      this.parent.add(mesh);
      this.mesh = mesh;
      this.cap = cap;
    }

    color(col) {
      const o = this.n * 3;
      this.c[o] = col.r;
      this.c[o + 1] = col.g;
      this.c[o + 2] = col.b;
      this.n++;
    }

    /** Esfera o toro: escala uniforme, sin rotación. */
    point(x, y, z, s, col) {
      if (this.n >= this.cap) return;
      const m = this.m;
      const o = this.n * 16;
      m.fill(0, o, o + 16);
      m[o] = m[o + 5] = m[o + 10] = s;
      m[o + 12] = x;
      m[o + 13] = y;
      m[o + 14] = z;
      m[o + 15] = 1;
      this.color(col);
    }

    /** Tubo recto de a a b con radio r (el cilindro unitario va de z = 0 a z = 1), alargado `ext`
        por cada punta: así los tramos de una curva se solapan y no dejan huecos en los codos. */
    segment(ax, ay, az, bx, by, bz, r, col, ext = 0) {
      if (this.n >= this.cap) return;
      let dx = bx - ax;
      let dy = by - ay;
      let dz = bz - az;
      let len = Math.hypot(dx, dy, dz);
      if (len < 1e-4) return;
      dx /= len;
      dy /= len;
      dz /= len;
      if (ext) {
        ax -= dx * ext;
        ay -= dy * ext;
        az -= dz * ext;
        len += ext * 2;
      }
      // base ortonormal (u, v, d): u = d × eje Y, o d × eje X si d es casi vertical
      let ux = -dz;
      let uy = 0;
      let uz = dx;
      if (Math.abs(dy) > 0.9) (ux = 0), (uy = dz), (uz = -dy);
      const ul = Math.hypot(ux, uy, uz);
      ux /= ul;
      uy /= ul;
      uz /= ul;
      const m = this.m;
      const o = this.n * 16;
      m[o] = ux * r;
      m[o + 1] = uy * r;
      m[o + 2] = uz * r;
      m[o + 3] = 0;
      m[o + 4] = (dy * uz - dz * uy) * r;
      m[o + 5] = (dz * ux - dx * uz) * r;
      m[o + 6] = (dx * uy - dy * ux) * r;
      m[o + 7] = 0;
      m[o + 8] = dx * len;
      m[o + 9] = dy * len;
      m[o + 10] = dz * len;
      m[o + 11] = 0;
      m[o + 12] = ax;
      m[o + 13] = ay;
      m[o + 14] = az;
      m[o + 15] = 1;
      this.color(col);
    }

    end() {
      this.mesh.count = this.n;
      this.mesh.visible = this.n > 0;
      // a la GPU sube solo lo usado, no toda la capacidad (con miles de ramas son megas por cuadro)
      upload(this.mesh.instanceMatrix, this.n * 16);
      upload(this.mesh.instanceColor, this.n * 3);
    }
  }

  /** Halos: cuadrados instanciados que miran a la cámara (sin el tope de tamaño de los puntos de WebGL). */
  class GlowLayer {
    constructor(parent, material) {
      this.parent = parent;
      this.material = material;
      this.cap = 0;
      this.n = 0;
      this.mesh = null;
    }

    begin(max) {
      if (!this.mesh || max > this.cap) this.alloc(nextCap(max));
      this.n = 0;
    }

    alloc(cap) {
      const base = new THREE.PlaneGeometry(1, 1);
      const g = new THREE.InstancedBufferGeometry();
      g.index = base.index;
      g.setAttribute('position', base.attributes.position);
      g.setAttribute('uv', base.attributes.uv);
      const attr = (size) => new THREE.InstancedBufferAttribute(new Float32Array(cap * size), size).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('iPos', (this.pos = attr(3)));
      g.setAttribute('iColor', (this.col = attr(4)));
      g.setAttribute('iSize', (this.size = attr(2)));
      g.instanceCount = 0;
      if (this.mesh) {
        this.mesh.geometry.dispose();
        this.mesh.geometry = g;
      } else {
        this.mesh = new THREE.Mesh(g, this.material);
        this.mesh.frustumCulled = false;
        this.parent.add(this.mesh);
      }
      this.cap = cap;
    }

    push(x, y, z, col, alpha, size, pulse) {
      if (this.n >= this.cap) return;
      const i = this.n++;
      const p = this.pos.array;
      const c = this.col.array;
      const s = this.size.array;
      p[i * 3] = x;
      p[i * 3 + 1] = y;
      p[i * 3 + 2] = z;
      c[i * 4] = col.r;
      c[i * 4 + 1] = col.g;
      c[i * 4 + 2] = col.b;
      c[i * 4 + 3] = alpha;
      s[i * 2] = size;
      s[i * 2 + 1] = pulse;
    }

    end() {
      this.mesh.geometry.instanceCount = this.n;
      this.mesh.visible = this.n > 0;
      upload(this.pos, this.n * 3);
      upload(this.col, this.n * 4);
      upload(this.size, this.n * 2);
    }
  }

  class Graph3D {
    /* La prueba crea el contexto con los atributos que pediría three (r128) y lo guarda para el
       renderer: crear un contexto WebGL cuesta (236 ms sin GPU) y antes se creaban dos al arrancar.
       `antialias`, el del nivel con que se va a armar (quality.js): el renderer se queda con este contexto. */
    static supported(antialias = true) {
      if (!window.THREE || !THREE.OrbitControls) return false;
      const old = Graph3D.probe; // la prueba de otro nivel, si la hay: sirve si pide lo mismo, y si no, se suelta
      if (old?.antialias === !!antialias && !old.context.isContextLost()) return true;
      try {
        old?.context.getExtension('WEBGL_lose_context')?.loseContext();
        const canvas = document.createElement('canvas');
        const attrs = { alpha: true, depth: true, stencil: true, antialias: !!antialias, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'default', failIfMajorPerformanceCaveat: false };
        const context = canvas.getContext('webgl2', attrs) || canvas.getContext('webgl', attrs);
        Graph3D.probe = context ? { canvas, context, antialias: !!antialias } : null;
        return !!context;
      } catch {
        return false;
      }
    }

    /** El contexto que dejó `supported`, ¿lo dibuja el procesador? Si el navegador no dice con qué, no. */
    static software() {
      const gl = Graph3D.probe?.context;
      try {
        const ext = gl?.getExtension('WEBGL_debug_renderer_info');
        return !!gl && GB.quality.software(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
      } catch {
        return false;
      }
    }

    /* `opts.quality`: el nivel de calidad (high, medium o low; ver quality.js), que fija el antialias, la densidad de
       píxeles y cuántas estrellas, polvo, nubes, facetas del terreno y etiquetas hay. Sin nivel, el más alto. */
    constructor(wrap, opts = {}) {
      this.wrap = wrap;
      this.opts = opts;
      const Q = (this.quality = GB.quality.params(opts.quality) || GB.quality.params('high')); // los parámetros del nivel
      this.dprMax = Math.min(window.devicePixelRatio || 1, Q.dprMax);
      this.dprMin = Math.min(Q.dprMin, this.dprMax); // adapt() no baja de aquí
      this.dprLimit = this.dprMax; // baja sola si el equipo no da abasto
      this.dpr = this.dprMax;
      this.maxLabels = Q.maxLabels; // etiquetas de rama a la vez, como mucho
      const probe = Graph3D.probe;
      Graph3D.probe = null; // un contexto por renderer: el siguiente crea el suyo
      // sin setPixelRatio: rehacía el búfer de 300 × 150; el tamaño y la densidad los pone resize()
      this.renderer = new THREE.WebGLRenderer({ antialias: Q.antialias, alpha: true, ...(probe ?? {}) });
      this.canvas = this.renderer.domElement;
      this.canvas.className = 'g3-canvas';
      this.canvas.setAttribute('aria-hidden', 'true');
      wrap.appendChild(this.canvas);
      wrap.tabIndex = 0;
      wrap.setAttribute('role', 'group');
      wrap.setAttribute('aria-label', tr('graph.aria3d'));

      this.labelLayer = document.createElement('div');
      this.labelLayer.className = 'g3-labels';
      wrap.appendChild(this.labelLayer);

      // fundido para los cortes del director de cámara (va debajo de la ficha)
      this.fadeEl = document.createElement('div');
      this.fadeEl.className = 'g3-fade';
      wrap.appendChild(this.fadeEl);

      this.tip = document.createElement('div');
      this.tip.className = 'tip';
      this.tip.hidden = true;
      this.tip.setAttribute('role', 'dialog');
      this.tip.setAttribute('aria-label', tr('tip.aria'));
      wrap.appendChild(this.tip);
      GB.graphShared.wirePinButton(this.tip, (name) => this.opts.onTogglePin?.(name));
      GB.graphShared.wireViewButtons(this.tip, (name, how) => {
        if (how === 'fold') this.unpin(); // su ficha ya no diría la verdad (ver graph.js)
        this.opts.onBranchView?.(name, how);
      });
      GB.graphShared.wireMoreButton(this.tip, this.opts.onMore);
      GB.graphShared.wireDiffButton(this.tip, (sha) => this.opts.onDiff?.(sha));
      GB.graphShared.wireMapButton(this.tip, (name) => this.opts.onMap?.(name));
      GB.graphShared.wirePrButton(this.tip, (n) => this.opts.onPrView?.(n), () => {
        this.tipBox = null;
        if (!this.tip.hidden) this.placeTip();
      });
      GB.graphShared.wireCiButton(this.tip, (name) => this.opts.onCiWhy?.(name), () => {
        this.tipBox = null;
        if (!this.tip.hidden) this.placeTip();
      });
      GB.graphShared.wireWhoButton(this.tip, (name) => this.opts.onWho?.(name), () => {
        this.tipBox = null;
        if (!this.tip.hidden) this.placeTip();
      });
      GB.graphShared.wireCopyButtons(this.tip, (sha) => this.ctx.linkTo(sha), () => (this.tipBox = null));
      GB.graphShared.wireTranslate(this.tip, () => (this.tipBox = null));

      /* vectores de trabajo: el cuadro a cuadro no crea objetos */
      this.Y = new THREE.Vector3(0, 1, 0);
      this.tmpA = new THREE.Vector3();
      this.tmpB = new THREE.Vector3();
      this.tmpP = new THREE.Vector3();
      this.tmp2 = new THREE.Vector2();
      this.tmpCol = new THREE.Color();
      this.tmpDim = new THREE.Color();
      this.white = new THREE.Color(1, 1, 1);
      this.warmWhite = new THREE.Color(1, 0.93, 0.78);
      this.envCol = new THREE.Color(0x2ea043);
      this.sph = new THREE.Spherical();

      this.scene = new THREE.Scene();
      this.scene.fog = new THREE.Fog(0xffffff, 34, 130);
      this.camera = new THREE.PerspectiveCamera(46, 1, 0.1, 900);
      this.camera.position.set(16, 11, 22);
      this.controls = new THREE.OrbitControls(this.camera, this.canvas);
      Object.assign(this.controls, {
        enableDamping: true,
        dampingFactor: 0.08,
        rotateSpeed: 0.6,
        zoomSpeed: 0.9,
        panSpeed: 0.8,
        screenSpacePanning: true,
        minDistance: 4,
        maxDistance: 220,
      });
      this.controls.addEventListener('start', () => {
        this.touch();
        this.interacting = true;
        this.dragFrom = this.controls.target.clone();
        this.fly = null;
      });
      this.controls.addEventListener('end', () => {
        this.interacting = false;
        this.lastInteract = performance.now();
        if (this.dragFrom && this.dragFrom.distanceTo(this.controls.target) > 0.4) this.setFollowing(false);
      });

      /* luz: cielo y suelo para dar volumen, un sol fijo y una luz cálida en el presente
         (lo nuevo queda iluminado; el pasado, en penumbra) */
      this.hemi = new THREE.HemisphereLight(0xffffff, 0x808080, 0.55);
      this.sun = new THREE.DirectionalLight(0xffffff, 0.7);
      this.sun.position.set(12, 24, 18);
      this.nowLight = new THREE.PointLight(0xffffff, 0.6, 60, 1.4);
      this.scene.add(this.hemi, this.sun, this.nowLight);

      this.gEdges = new THREE.Group();
      this.gNodes = new THREE.Group();
      this.gFx = new THREE.Group();
      this.gDays = new THREE.Group();
      this.gGround = new THREE.Group();
      this.scene.add(this.gGround, this.gDays, this.gEdges, this.gNodes, this.gFx);

      /* uniformes compartidos por todos los materiales */
      this.u = {
        time: { value: 0 },
        fog: { value: new THREE.Vector2(34, 130) },
        flow: { value: 0 },
        noFlow: { value: 0 },
        rim: { value: 0.8 },
        farGlow: { value: 0 }, // de noche, luz propia de lo que se mete en la niebla (ver FAR_GLOW_GLSL)
        fogLift: { value: 0 }, // de noche, lo que está a media niebla no queda más oscuro que ella (ver FOG_LIFT_GLSL)
        thin: { value: THIN_D },
        px: { value: 0.001 }, // lo que mide un píxel a una unidad de distancia (ver resize): el piso de grosor de los tubos
        near: { value: new THREE.Vector2(0, 0) }, // en el espacio, las aristas se apagan junto a la cámara (ver NEAR_FS)
      };

      this.geo = {
        sphere: new THREE.SphereGeometry(NODE_R, 20, 14),
        sphereLo: new THREE.SphereGeometry(NODE_R, 12, 9),
        sphereMin: new THREE.SphereGeometry(NODE_R, 8, 6),
        torus: new THREE.TorusGeometry(0.48, 0.13, 10, 30),
        torusLo: new THREE.TorusGeometry(0.48, 0.13, 6, 16),
        // con tapas: de cerca, una punta que sobresale en un codo o mira a la cámara no se ve hueca
        tube: new THREE.CylinderGeometry(1, 1, 1, RADIAL, 1, false).rotateX(Math.PI / 2).translate(0, 0, 0.5),
        tubeMid: new THREE.CylinderGeometry(1, 1, 1, RADIAL_MID, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5),
        tubeLo: new THREE.CylinderGeometry(1, 1, 1, 5, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5),
        ring: new THREE.RingGeometry(0.94, 1, 72),
        portal: new THREE.RingGeometry(0.9, 1.1, 160, 1), // solo el anillo: el sombreador no corre en toda la pantalla
        beam: new THREE.CylinderGeometry(0.22, 0.6, 1, 18, 1, true).translate(0, 0.5, 0),
        // obelisco de un tag: base cuadrada, punta afilada, apoyado sobre el commit
        obelisk: new THREE.CylinderGeometry(0.05, 0.16, 1, 4, 1, false).rotateY(Math.PI / 4).translate(0, 0.5, 0),
        plate: new THREE.BoxGeometry(0.5, 0.12, 0.5),
        box: new THREE.BoxGeometry(1, 1, 1), // el cubo de un commit de agente y la insignia de un agente
        // la punta de un arco de interacción: va de z = 0 (base) a z = 1 (punta), como el tubo unitario
        cone: new THREE.ConeGeometry(1, 1, 12).rotateX(Math.PI / 2).translate(0, 0, 0.5),
      };

      this.flowLive = flowHook(this.u.flow, this.u.time, this.u.fog, this.u.thin, this.u.near, this.u.px, this.u.farGlow, this.u.fogLift);
      this.nodeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, roughness: 0.42, metalness: 0.1 });
      this.nodeMat.onBeforeCompile = nodeHook(this.u, { edge: true });
      // three cachea el programa por el texto de onBeforeCompile, que es el mismo para los commits y los cubos de agente:
      // con el contorno, sus sombreadores ya no son iguales
      this.nodeMat.customProgramCacheKey = () => 'gb-node-edge';
      this.lineMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xffffff });
      this.lineMat.onBeforeCompile = this.flowLive;
      this.ghostMat = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0xffffff, transparent: true, opacity: 0.5 });
      this.ghostMat.onBeforeCompile = flowHook(this.u.noFlow, this.u.time, this.u.fog, this.u.thin, this.u.near, this.u.px, this.u.farGlow, this.u.fogLift);
      this.stubMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      this.stubMat.onBeforeCompile = thinHook(this.u.thin, this.u.near, this.u.px, this.u.fogLift);
      // líneas punteadas de las ramas sin commits propios: todas en un solo objeto, con color por vértice
      this.pointerLines = new THREE.LineSegments(
        new THREE.BufferGeometry(),
        new THREE.LineDashedMaterial({ vertexColors: true, dashSize: 0.3, gapSize: 0.22, transparent: true, opacity: 0.85 }),
      );
      this.pointerLines.frustumCulled = false;
      this.pointerCap = 0;

      this.iSphere = new Instances(this.gNodes, this.geo.sphere, this.nodeMat);
      this.iTorus = new Instances(this.gNodes, this.geo.torus, this.nodeMat);
      this.iObelisk = new Instances(this.gNodes, this.geo.obelisk, this.nodeMat); // tags
      this.iPlate = new Instances(this.gNodes, this.geo.plate, this.nodeMat); // entornos de despliegue
      /* interacciones de agentes (ver setAgents): cada commit de agente dentro de un cubo de vidrio de su color, un arco con
         punta de un commit a otro (continuó, fusionó) e insignias sobre la punta de un PR (revisó, comentó) */
      this.agMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, roughness: 0.3, metalness: 0.05, transparent: true, opacity: 0.34, depthWrite: false });
      this.agMat.onBeforeCompile = nodeHook(this.u);
      this.agMat.customProgramCacheKey = () => 'gb-node';
      this.iAgBox = new Instances(this.gNodes, this.geo.box, this.agMat);
      this.iAgPin = new Instances(this.gNodes, this.geo.box, this.nodeMat);
      this.iAgPinP = new Instances(this.gNodes, this.geo.sphereLo, this.nodeMat);
      this.iAgArc = new Instances(this.gEdges, this.geo.tube, this.lineMat);
      this.iAgHead = new Instances(this.gEdges, this.geo.cone, this.lineMat);
      this.ag = null;
      this.tmpAg = new THREE.Color();
      this.iLine = new Instances(this.gEdges, this.geo.tube, this.lineMat);
      this.iGhost = new Instances(this.gEdges, this.geo.tube, this.ghostMat);
      this.iStub = new Instances(this.gEdges, this.geo.tube, this.stubMat);
      this.edgeLots = [this.iLine, this.iGhost, this.iStub];
      this.groundMat = new THREE.ShaderMaterial({
        uniforms: { uFog: this.u.fog, uOpacity: { value: 0.3 }, uMute: { value: new THREE.Color() } },
        vertexShader: GROUND_VS,
        fragmentShader: GROUND_FS,
        transparent: true,
        depthWrite: false,
      });
      this.iGround = new Instances(this.gGround, this.geo.tubeLo, this.groundMat);
      this.gEdges.add(this.pointerLines);

      const glowMat = (this.glowMat = () =>
        new THREE.ShaderMaterial({
          uniforms: { uTime: this.u.time, uFog: this.u.fog },
          vertexShader: GLOW_VS,
          fragmentShader: GLOW_FS,
          transparent: true,
          depthWrite: false,
        }));
      this.halos = new GlowLayer(this.gNodes, glowMat());
      this.sparks = new GlowLayer(this.gFx, glowMat());

      this.portal = new THREE.Mesh(
        this.geo.portal,
        new THREE.ShaderMaterial({
          uniforms: { uColor: { value: new THREE.Color() }, uTime: this.u.time, uOpacity: { value: 1 }, uFlash: { value: 0 } },
          vertexShader: PORTAL_VS,
          fragmentShader: PORTAL_FS,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      this.portal.visible = false;
      this.scene.add(this.portal);

      this.makeStars();
      this.makeDust();
      this.world = GB.World ? new GB.World(this, { segs: Q.terrainSegs, clouds: Q.clouds }) : null; // valle, cielo, nubes y lo del vuelo (world.js)
      this.galaxy = false; // modo galaxias: cada rama, una galaxia; sus archivos, planetas (galaxy.js)
      this.gx = GB.Galaxy ? new GB.Galaxy(this) : null;
      this.colorObjs = new Map();

      this.nodes = new Map();
      this.edges = new Map();
      this.heads = new Map();
      this.pointers = new Set(); // ramas sin commits propios: una línea punteada de su cabeza a la etiqueta
      this.days = new Map();
      this.ripples = [];
      this.sparkList = [];
      this.pending = []; // efectos programados: { at, fn }
      this.fx = []; // efectos en curso (arcos, faros): { mesh, step(now) → sigue vivo }
      this.fxGlows = []; // halos que los efectos piden en este cuadro
      this.agRow = new Map(); // los Map de trabajo de writeAgents: se vacían, no se crean por cuadro
      this.agAt = new Map();
      this.edgeCount = { line: 0, ghost: 0, stub: 0, ground: 0 }; // el conteo de tramos de writeEdges, por lo mismo
      this.goneHeads = new Map(); // ramas recién borradas: dónde estaban, para sus efectos
      this.dying = [];
      this.keys = new Set();
      this.maxX = 0;
      this.sp = SP;
      this.radius = 4;
      this.following = true;
      this.hold = false; // pausa: sin giro, sin director y con el fondo quieto
      this.spin = !!U.store.get('spin3d', true);
      this.spinAmt = 0;
      this.swayT = 0; // reloj del vaivén: solo corre mientras la vista se mece
      this.hlHover = null; // rama (cadena) con la etiqueta bajo el puntero…
      this.hlFocus = null; // …o con el foco del teclado…
      this.hlPin = null; // …o la de la ficha abierta desde su etiqueta
      this.hlChain = null; // la resaltada ahora (sigue mientras se apaga)
      this.hlAmt = 0;
      this.notes = []; // mensajes de los commits cercanos: elementos que se reusan
      this.flashAmt = 0;
      this.active = false;
      this.onScreen = true;
      this.placed = false;
      this.lastInteract = 0;
      this.lastRender = 0;
      this.mouse = null;
      this.hoverSha = null;
      this.selSha = null; // el commit de los cambios a la vista (ver select)
      this.raycaster = new THREE.Raycaster();

      this.readTheme();
      this.offTheme = U.onThemeChange(() => this.readTheme());
      // lo que se midió antes de que llegara la fuente (o las letras de otro alfabeto) se midió con otra: se suma de nuevo
      this.onFonts = () => {
        for (const it of this.heads.values()) if (it.parts) it.w = headWidth(it.parts);
        for (const d of this.days.values()) if (d.text) d.w = smallWidth(d.text);
        for (const it of this.nodes.values()) it.noteOf = null; // su mensaje se arma y se mide otra vez
        this.needsRender = true;
      };
      document.fonts?.addEventListener?.('loadingdone', this.onFonts);
      this.onMotion = () => this.applyMotion();
      motionQuery?.addEventListener?.('change', this.onMotion);

      this.bindPointer();
      this.bindKeys();
      this.bindLabels();
      this.flight = GB.Flight ? new GB.Flight(this) : null;
      this.director = GB.Director ? new GB.Director(this) : null;
      this.ride = null;
      this.onPad = () => (this.padSeen = true);
      window.addEventListener('gamepadconnected', this.onPad);
      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(wrap);
      // fuera de pantalla (por ejemplo, al bajar en el celular) no se dibuja
      this.io = new IntersectionObserver((entries) => {
        this.onScreen = entries[entries.length - 1].isIntersecting;
        this.needsRender = true;
      });
      this.io.observe(wrap);
      this.frame = this.frame.bind(this);
      if (U.store.get('galaxy3d', false)) this.setGalaxy(true);
    }

    makeStars() {
      const N = this.quality.stars;
      const pos = new Float32Array(N * 3);
      const seed = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        const z = Math.random() * 2 - 1;
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(1 - z * z) * 380;
        pos.set([Math.cos(a) * r, Math.sin(a) * r, z * 380], i * 3);
        seed[i] = Math.random();
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
      this.stars = new THREE.Points(
        g,
        new THREE.ShaderMaterial({
          uniforms: { uTime: this.u.time, uPx: { value: this.dpr }, uAll: { value: 0 }, uColor: { value: new THREE.Color() }, uOpacity: { value: 1 } },
          vertexShader: STAR_VS,
          fragmentShader: POINT_FS,
          transparent: true,
          depthWrite: false,
        }),
      );
      this.stars.frustumCulled = false;
      this.stars.renderOrder = -1;
      this.scene.add(this.stars);
    }

    makeDust() {
      const N = this.quality.dust; // en el nivel bajo, ninguno: three no dibuja una geometría vacía
      const pos = new Float32Array(N * 3);
      const seed = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        pos.set([Math.random() * Math.PI * 2, 0.9 + Math.random() * 1.5, Math.random()], i * 3);
        seed[i] = Math.random();
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
      this.dust = new THREE.Points(
        g,
        new THREE.ShaderMaterial({
          uniforms: {
            uTime: this.u.time,
            uFog: this.u.fog,
            uR: { value: 4 },
            uZ0: { value: -120 },
            uLen: { value: 175 },
            uScale: { value: 800 },
            uColor: { value: new THREE.Color() },
            uOpacity: { value: 1 },
          },
          vertexShader: DUST_VS,
          fragmentShader: POINT_FS,
          transparent: true,
          depthWrite: false,
        }),
      );
      this.dust.frustumCulled = false;
      this.scene.add(this.dust);
    }

    /* ---------- tema y materiales ---------- */

    readTheme() {
      // del contenedor: en el modo galaxias trae los colores del tema oscuro (el espacio es oscuro)
      const cs = getComputedStyle(this.wrap);
      const v = (n, fb) => cs.getPropertyValue(n).trim() || fb;
      this.colors = { ghost: v('--ghost', '#b4bdb9') };
      for (let i = 1; i <= 8; i++) this.colors['c' + i] = v('--s' + i, '#888888');
      this.colorObjs = new Map();
      this.bg = new THREE.Color(v('--surface', '#ffffff'));
      const hsl = {};
      this.bg.getHSL(hsl);
      const dark = (this.dark = hsl.l < 0.5);
      const ink = new THREE.Color(v('--ink', '#101614'));
      const ink2 = new THREE.Color(v('--ink-2', '#48534f'));
      const ink3 = new THREE.Color(v('--ink-3', '#636e6a'));
      this.lineColor = new THREE.Color(v('--line-strong', '#c9d1cd'));
      this.sevCol = { good: new THREE.Color(v('--good', '#0a8f0a')), warn: new THREE.Color(v('--warn', '#c98a00')), bad: new THREE.Color(v('--bad', '#d03b3b')) };
      this.scene.fog.color.copy(this.bg);
      // el espacio: más oscuro que el fondo, para que lo lejano se pierda en la noche
      this.spaceCol = this.bg.clone().lerp(new THREE.Color(0x020409), 0.62);
      if (this.galaxy) this.scene.fog.color.copy(this.spaceCol);

      this.hemi.color.set(dark ? 0xdfe8ff : 0xffffff);
      this.hemi.groundColor.set(dark ? 0x1c1712 : 0x9a948c);
      this.hemi.intensity = dark ? 0.6 : 0.62;
      this.sun.intensity = dark ? 0.6 : 0.62;
      this.nowLight.color.set(dark ? 0xfff1dc : 0xffffff);
      // de noche, menos luz propia y menos borde: con más, un color claro (menta, rosa) llegaba a blanco y la esfera
      // perdía lo que dice de qué rama es
      this.nodeMat.emissiveIntensity = dark ? NODE_GLOW_DARK : 0.2;
      this.u.rim.value = dark ? 0.55 : 0.28;
      this.u.farGlow.value = dark ? FAR_GLOW_DARK : 0;
      this.u.fogLift.value = dark ? 1 : 0;
      // de noche, menos luz propia en los tubos: con más, un color claro (menta) llegaba a blanco, como en los commits
      this.lineMat.emissiveIntensity = dark ? LINE_GLOW_DARK : 0.14;
      this.agMat.emissiveIntensity = dark ? 0.55 : 0.25;
      // el color de cada participante de las interacciones (0, las personas; 8, los demás agentes)
      this.agCols = Array.from({ length: 9 }, (_, i) => new THREE.Color(v('--ag' + i, '#7f8a86')));
      this.ghostMat.emissiveIntensity = dark ? 0.45 : 0.15;

      const blend = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
      for (const m of [this.halos.material, this.sparks.material, this.portal.material, this.stars.material, this.dust.material]) {
        m.blending = blend;
        m.needsUpdate = true;
      }
      const su = this.stars.material.uniforms;
      su.uColor.value.copy(dark ? ink : ink3);
      su.uOpacity.value = this.galaxy ? 0.95 : dark ? 0.8 : 0; // de día no hay estrellas: eran motas grises en el cielo
      su.uAll.value = this.galaxy ? 1 : 0;
      const du = this.dust.material.uniforms;
      du.uColor.value.copy(dark ? ink2 : ink3);
      du.uOpacity.value = dark ? 0.07 : 0.05; // muy marcado, de día parecía suciedad en el lente y de noche estrellas en el suelo
      const pu = this.portal.material.uniforms;
      pu.uColor.value.copy(dark ? ink2 : ink3).lerp(new THREE.Color(this.colors.c1), 0.4);
      this.portalAlpha = dark ? 0.45 : 0.4; // un aro, no lo más marcado del cuadro

      // los anillos de los días, un poco más marcados que las líneas de la interfaz: con ese gris, sobre el llano claro no
      // se veían y su fecha parecía suelta
      this.dayCol = this.lineColor.clone().lerp(ink3, dark ? 0.4 : 0.55);
      if (this.dayMat) this.dayMat.color.copy(this.dayCol);
      for (const r of this.ripples) r.mesh.material.blending = blend;
      this.groundMat.uniforms.uOpacity.value = dark ? 0.13 : 0.11; // una huella: marcada, se leía como carreteras
      this.groundMat.uniforms.uMute.value.copy(ink3).lerp(this.bg, dark ? 0.3 : 0.2);
      this.world?.readTheme();
      this.gx?.readTheme();
      this.applyMotion();
      this.dirtyNodes = this.dirtyEdges = true;
      this.needsRender = true;
    }

    /** Con "reducir movimiento" no hay pulsos, deriva ni giro: la escena queda quieta. */
    applyMotion() {
      this.motion = !reduceMotion();
      this.u.flow.value = this.motion ? (this.dark ? 0.9 : 0.45) : 0;
      this.needsRender = true;
    }

    /** Color de una clase ('ghost' o 'c<n>'): del 1 al 8 los del CSS, del 9 en adelante la paleta generada. */
    colorHex(key) {
      let hex = this.colors[key];
      if (!hex) {
        const n = Number(/^c(\d+)$/.exec(key)?.[1]);
        hex = this.colors[key] = n > GB.palette.base ? GB.palette.hex(n, this.dark, GB.U.moreContrast()) : this.colors.ghost;
      }
      return hex;
    }

    col(key) {
      let c = this.colorObjs.get(key);
      if (!c) this.colorObjs.set(key, (c = new THREE.Color(this.colorHex(key))));
      return c;
    }

    /* ---------- tamaño y ciclo de dibujo ---------- */

    resize() {
      const W = this.wrap.clientWidth;
      const H = this.wrap.clientHeight;
      if (!W || !H) return;
      // en pantallas enormes no hace falta dibujar más de ~4,6 millones de píxeles (sin bajar del piso del nivel)
      const dpr = Math.min(this.dprLimit, Math.max(this.dprMin, Math.sqrt(MAX_PIXELS / (W * H))));
      // asignar canvas.width rehace y borra el búfer aunque no cambie (el ResizeObserver avisa al empezar
      // a observar, con el mismo tamaño), y setPixelRatio + setSize lo rehacían dos veces: una, si cambió
      if (W !== this.W || H !== this.H || dpr !== this.dpr) this.renderer.setDrawingBufferSize(W, H, dpr);
      this.W = W;
      this.H = H;
      this.dpr = dpr;
      this.camera.aspect = W / H;
      this.camera.updateProjectionMatrix();
      this.u.px.value = pxAt(this.camera.fov, H);
      this.stars.material.uniforms.uPx.value = this.dpr;
      this.dust.material.uniforms.uScale.value = (H * this.dpr) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
      this.world?.resize();
      this.gx?.resize();
      this.needsRender = true;
    }

    setActive(on) {
      this.active = on;
      this.syncSpace();
      if (on) {
        this.resize();
        this.lastNow = 0;
        if (!this.raf) this.raf = requestAnimationFrame(this.frame);
      } else {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
        this.keys.clear();
        this.gx?.endHyper(); // antes que el vuelo: el campo de visión que queda es el de la órbita
        this.flight?.exit();
        this.world?.showHud(false);
        this.director?.end();
        this.ride = null;
        this.gx?.sleep(); // el zumbido del espacio se apaga con la vista
        this.controls.enabled = true;
        this.unpin();
      }
    }

    /** Se desecha (se perdió el contexto de WebGL y app.js arma otro 3D, o ninguno): deja de dibujar y suelta lo que lo
        ataba a la página (el tema, el movimiento reducido, el mando, los observadores, la órbita y su renderer). Lo que
        puso en su contenedor y lo que escucha ahí se va con el contenedor, que app.js cambia por uno limpio. */
    dispose() {
      this.setActive(false);
      this.offTheme?.();
      document.fonts?.removeEventListener?.('loadingdone', this.onFonts);
      motionQuery?.removeEventListener?.('change', this.onMotion);
      window.removeEventListener('gamepadconnected', this.onPad);
      this.ro.disconnect();
      this.io.disconnect();
      this.flight?.dispose();
      this.controls.dispose();
      this.renderer.dispose();
    }

    pos(x, row) {
      const [lx, ly] = lane(row);
      return new THREE.Vector3(lx, ly, x * SP);
    }

    /** Mueve un commit o una etiqueta hacia `to`, con animación o de golpe. */
    retarget(it, to, now, animate) {
      if (it.toV.equals(to)) return false;
      it.fromV.copy(it.curV);
      it.toV = to;
      it.dur = DUR;
      it.easing = ease;
      it.t0 = animate ? now : 0;
      if (!animate) it.curV.copy(to);
      return true;
    }

    /* ---------- actualización de datos ---------- */

    update(L, ctx = {}) {
      const now = performance.now();
      // las ramas que esperaban su historia llegan sin efectos; y si la vista no se ve (2D, pestaña oculta)
      // tampoco: sus efectos esperarían en cola a que vuelva y saldrían todos juntos
      const fx = this.active && !document.hidden && !ctx.initial && !ctx.calm && this.motion;
      const morph = !!ctx.morph; // cambio de modo: todo vuela a su lugar nuevo, sin efectos de llegada
      this.layout = L;
      this.ctx = ctx;
      this.dirtyNodes = true; // los tags y entornos pueden haber cambiado sin que se mueva un commit
      this.maxX = L.maxX;
      this.ghostNames = new Map(L.ghostLabels.map((g) => [g.id, g.name]));
      const gal = this.galaxy ? this.gx : null;
      this.radius = gal ? gal.layout(L) : LANE_C * Math.sqrt(Math.max(1, L.rows.length - 1)) + 2.4;
      const slow = (it) => {
        it.dur = MORPH + Math.random() * 500;
        it.easing = ease;
      };
      // con miles de ramas la espiral es grande: la cámara puede alejarse lo necesario para verla entera
      this.controls.maxDistance = Math.max(220, this.radius * 3 + 60);
      const far = Math.max(900, this.radius * 6 + 400, this.world ? this.world.reach(this.radius) : 0); // y el valle hasta el horizonte
      if (this.camera.far !== far) {
        this.camera.far = far;
        this.camera.updateProjectionMatrix();
      }

      /* nodos: los nuevos llegan volando desde el presente */
      const seen = new Set();
      const arrivals = [];
      for (const n of L.nodes) {
        seen.add(n.sha);
        let it = this.nodes.get(n.sha);
        const to = gal?.posOf.get(n.sha) || this.pos(n.x, n.row);
        if (!it) {
          it = { sha: n.sha, curV: to.clone(), fromV: to.clone(), toV: to, t0: 0, dur: DUR, easing: ease, born: 0, hov: 0 };
          this.nodes.set(n.sha, it);
          if (fx) {
            it.fromV.z += ARRIVE_Z;
            it.curV.copy(it.fromV);
            it.t0 = it.born = now;
            it.dur = ARRIVE;
            it.easing = easeOut;
            arrivals.push(it);
          }
        } else if (this.retarget(it, to, now, fx || morph) && morph) slow(it);
        it.data = n;
      }
      for (const [sha, it] of this.nodes) {
        if (seen.has(sha)) continue;
        this.nodes.delete(sha);
        if (fx) this.dying.push({ it, t0: now });
      }
      // la onda y las chispas, solo para los más nuevos (una rama que aparece trae toda su historia)
      arrivals.sort((a, b) => b.data.x - a.data.x);
      // en el Replay llegan commits sin parar: una sola onda por tanda
      for (const it of arrivals.slice(0, ctx.replay ? 1 : 8)) this.later(ARRIVE * 0.9, () => this.nodes.get(it.sha) === it && this.burst(it.toV, this.col(it.data.color)));

      /* aristas */
      const seenE = new Set();
      for (const e of L.edges) {
        seenE.add(e.id);
        let it = this.edges.get(e.id);
        if (!it) {
          it = { pts: null, born: fx && e.kind !== 'stub' ? now : 0 };
          this.edges.set(e.id, it);
        } else if (it.data.kind !== e.kind) it.pts = null; // rehacer la curva
        it.data = e;
      }
      for (const id of [...this.edges.keys()]) if (!seenE.has(id)) this.edges.delete(id);

      /* cabezas de rama: etiqueta HTML (se crea al mostrarse) + línea punteada si la rama no tiene commits propios */
      const seenH = new Set();
      for (const h of L.heads) {
        seenH.add(h.name);
        let it = this.heads.get(h.name);
        const to = gal?.headPos.get(h.name) || this.pos(h.x, h.row);
        if (!it) {
          it = { el: null, curV: to.clone(), fromV: to.clone(), toV: to, t0: 0, dur: DUR, easing: ease };
          this.heads.set(h.name, it);
          this.goneHeads.delete(h.name);
          it.data = h;
          this.buildHead(it, h, ctx);
          if (fx) this.flash(it);
        } else {
          const moved = this.retarget(it, to, now, fx || morph);
          if (moved && morph) slow(it);
          // en el modo galaxias la etiqueta queda en el núcleo: destella igual con cada push
          else if ((moved || gal) && fx && it.data.sha !== h.sha) this.flash(it);
          it.data = h;
          this.buildHead(it, h, ctx);
        }

        if (h.color !== 'ghost') it.liveColor = h.color; // al fusionarse se vuelve gris; los efectos usan su color de antes
        if (h.own) this.pointers.delete(h.name);
        else this.pointers.add(h.name);
      }
      for (const [name, g] of this.goneHeads) if (now - g.t > 60000) this.goneHeads.delete(name);
      for (const [name, it] of this.heads) {
        if (seenH.has(name)) continue;
        this.goneHeads.set(name, { pos: it.curV.clone(), color: it.liveColor || it.data.color, t: now });
        const el = it.el;
        if (el) {
          this.keepFocus(el);
          el.classList.add('exit');
          setTimeout(() => el.remove(), 420);
        }
        this.heads.delete(name);
        this.pointers.delete(name);
      }

      this.updateDays(L);
      this.portalTarget = L.nodes.length && !gal ? { z: (L.maxX + 1.4) * SP, r: this.radius + 1.2 } : null;

      if (this.pinned && !this.nodes.has(this.pinned)) this.unpin();
      if (this.hoverSha && !this.nodes.has(this.hoverSha)) this.hoverSha = null;
      this.world?.onLayout();
      if (!this.placed && L.nodes.length) {
        this.placeCamera(true);
        this.placed = true;
      }
      this.dirtyNodes = this.dirtyEdges = true;
      this.needsRender = true;
    }

    /** Destello de una etiqueta que se movió o llegó; si aún no se muestra, destella al aparecer. */
    flash(it) {
      it.flashAt = performance.now();
      const el = it.el;
      if (!el) return;
      el.classList.remove('moved');
      void el.offsetWidth;
      el.classList.add('moved');
      clearTimeout(el.__flash);
      el.__flash = setTimeout(() => el.classList.remove('moved'), 2600);
    }

    /** Contenido de la etiqueta de una rama. Se arma como texto y se escribe en el DOM solo si cambió
        y la etiqueta existe (en cada sondeo llegan las mismas ramas). */
    buildHead(it, h, ctx) {
      const fold = ctx.folds?.get(h.name); // las de un prefijo en una (ver graph.js)
      const pr = fold ? null : ctx.prs?.get(h.name);
      const pinned = ctx.pins?.has(h.name);
      it.cls = `g3-head ${h.color}${h.isDefault ? ' default' : ''}`;
      if (it.el) {
        const cls = it.cls + (it.el.classList.contains('moved') ? ' moved' : '') + (it.el.classList.contains('tapada') ? ' tapada' : '');
        if (it.el.className !== cls) it.el.className = cls;
      }
      const { prRef, prKey, CI_MARK, ciText, headAria, foldName, foldAria } = GB.graphShared;
      const name = fold ? foldName(fold, (s) => s.length <= 34) : U.truncate(h.name, 34);
      const aria = fold ? [foldAria(fold, name)] : headAria(h, name, pr);
      const ci = fold ? '' : ctx.ci?.get(h.name);
      if (pr) aria.push(tr(prKey(pr, pr.draft ? 'branch.prDraftAria' : 'branch.prAria'), { num: pr.number, base: pr.base }));
      if (ci) aria.push(ciText(ci));
      if (pinned) aria.push(tr('branch.pinned'));
      const html =
        `<span class="h3-dot" aria-hidden="true"></span><span class="h3-name">${U.esc(name)}</span>` +
        (pr ? `<span class="h3-pr${pr.draft ? ' draft' : ''}">${prRef(pr)}</span>` : '') +
        (ci ? `<span class="h3-ci ci-${ci}" title="${U.esc(ciText(ci))}">${CI_MARK[ci]}</span>` : '') +
        (pinned ? `<span class="h3-pin" title="${U.esc(tr('branch.pinned'))}" aria-hidden="true"></span>` : '');
      const label = aria.join(', ');
      if (it.html === html && it.label === label) return;
      it.html = html;
      it.label = label;
      it.parts = { name, isDefault: h.isDefault, pr: pr ? prRef(pr) : '', ci, pinned };
      it.w = headWidth(it.parts);
      if (!it.el) return;
      it.el.setAttribute('aria-label', label);
      it.el.innerHTML = html;
    }

    makeHead(it) {
      const el = document.createElement('button');
      el.type = 'button';
      el.__name = it.data.name;
      el.className = it.cls;
      el.setAttribute('aria-label', it.label);
      el.innerHTML = it.html;
      this.labelLayer.appendChild(el);
      it.el = el;
      it.st = {};
      if (performance.now() - (it.flashAt || -1e9) < 2000) this.flash(it);
    }

    /** Un oyente para todas las etiquetas de rama (se crean y se van a medida que se muestran). */
    bindLabels() {
      const headOf = (ev) => this.heads.get(ev.target.closest?.('.g3-head')?.__name);
      this.labelLayer.addEventListener('click', (ev) => {
        const it = headOf(ev);
        if (!it) return;
        ev.stopPropagation();
        this.touch(); // quien abre una ficha quiere leerla: el director espera
        this.showTip(it.data.sha, true, it.data.name);
        // con Enter o Espacio (un clic sin puntero), la ficha recibe el foco
        if (ev.detail === 0) GB.graphShared.focusTip(this, ev.target.closest('.g3-head'));
      });
      // pasar por una etiqueta (o llegar con el teclado) resalta su rama entera, como en la vista 2D
      const enter = (ev) => {
        const it = headOf(ev);
        if (!it) return;
        // el foco cuenta si llegó con el teclado: tras un clic, la rama queda resaltada solo mientras su ficha esté abierta
        if (ev.type === 'focusin') {
          this.hlFocus = ev.target.matches?.(':focus-visible') ? it.data.chain : null;
          if (this.hlFocus) this.touch(); // quien recorre las ramas con Tab está mirando: el director espera, como con un gesto
          return;
        }
        this.setHover(it.data.sha);
        this.hlHover = it.data.chain;
      };
      const leave = (ev) => {
        if (ev.type === 'focusout') return void (this.hlFocus = null);
        const el = ev.target.closest?.('.g3-head');
        if (!el || el.contains(ev.relatedTarget)) return;
        const it = this.heads.get(el.__name);
        if (it && this.hoverSha === it.data.sha) this.setHover(null);
        this.hlHover = null;
      };
      this.labelLayer.addEventListener('pointerover', enter);
      this.labelLayer.addEventListener('focusin', enter);
      this.labelLayer.addEventListener('pointerout', leave);
      this.labelLayer.addEventListener('focusout', leave);
    }

    updateDays(L) {
      const R = this.radius + 1.2;
      if (!this.dayMat) {
        this.dayMat = new THREE.MeshBasicMaterial({ color: this.dayCol || this.lineColor, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
        // el tramo de un anillo que pasa junto a la cámara se apaga: visto de tan cerca, era un arco que cruzaba el cielo
        this.dayNear = { value: R };
        this.dayMat.onBeforeCompile = (shader) => {
          shader.uniforms.uNear = this.dayNear;
          // y el que se ve de canto (una franja vertical que cruzaba el cielo y la sierra)
          shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying float vD;\nvarying vec3 vWp;')
            .replace('#include <project_vertex>', '#include <project_vertex>\nvD = -mvPosition.z;\nvWp = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform float uNear;\nvarying float vD;\nvarying vec3 vWp;')
            .replace(
              'vec4 diffuseColor = vec4( diffuse, opacity );',
              'vec4 diffuseColor = vec4( diffuse, opacity * smoothstep( uNear * 1.2, uNear * 3.5, vD ) * smoothstep( 0.12, 0.4, abs( normalize( vWp - cameraPosition ).z ) ) );',
            );
        };
        this.dayMat.customProgramCacheKey = () => 'gb-days';
      }
      if (this.dayR !== R) {
        this.dayNear.value = R;
        this.dayGeo?.dispose();
        this.dayGeo = new THREE.RingGeometry(R - 0.05, R, 96);
        for (const d of this.days.values()) d.mesh.geometry = this.dayGeo;
        this.dayR = R;
      }
      const seen = new Set();
      for (const d of L.days) {
        seen.add(d.id);
        let it = this.days.get(d.id);
        if (!it) {
          it = { mesh: new THREE.Mesh(this.dayGeo, this.dayMat), el: document.createElement('span') };
          it.el.className = 'g3-day';
          this.labelLayer.appendChild(it.el);
          this.gDays.add(it.mesh);
          this.days.set(d.id, it);
        }
        it.data = d;
        it.mesh.position.set(0, 0, (d.x - 0.5) * SP);
        this.dayText(it);
      }
      for (const [id, it] of this.days) {
        if (seen.has(id)) continue;
        this.gDays.remove(it.mesh);
        it.el.remove();
        this.days.delete(id);
      }
      this.daysByZ = null; // el orden de las fechas solo cambia aquí: placeLabels lo ordena una vez, no por cuadro
    }

    /** Texto de la fecha de un día y su ancho estimado (mismo tipo y rellenos que el CSS), para que no se pisen. */
    dayText(it) {
      const text = i18n.dayLabel(it.data.time);
      if (it.el.textContent === text) return;
      it.el.textContent = text;
      it.text = text;
      it.w = smallWidth(text);
    }

    /* ---------- cámara ---------- */

    followPoint(out) {
      if (this.galaxy) return this.gx.home(out); // en el espacio, el centro del universo
      return out.set(0, 0, Math.max(0, this.maxX * SP - 7));
    }

    defaultOffset() {
      // más lejos en paneles angostos (celular) para que la escena no se corte
      const aspect = this.W && this.H ? this.W / this.H : 1.6;
      if (this.galaxy) {
        // el universo desde arriba y de lado: se ven las galaxias de frente y sus puentes
        const d = (16 + Math.min(this.radius, 420) * 1.7) * clamp(1.6 / aspect, 1, 1.9);
        return new THREE.Vector3(0.5, 0.68, 0.62).normalize().multiplyScalar(d);
      }
      // ver VIEW: de tres cuartos, desde la izquierda y baja; las ramas se ven abrirse y volver
      const d = (13 + this.radius * 1.6) * clamp(1.6 / aspect, 1, 1.9);
      return new THREE.Vector3(...VIEW).normalize().multiplyScalar(d);
    }

    /** Primera vista: con movimiento, la cámara entra desde lejos y en arco, desde el pasado hasta su lugar. */
    placeCamera(intro) {
      const t = this.followPoint(new THREE.Vector3());
      const off = this.defaultOffset();
      this.controls.target.copy(t);
      if (intro && this.motion) {
        const from = off.clone().applyAxisAngle(this.Y, this.galaxy ? 1.1 : -1.1).multiplyScalar(2.6);
        from.y += off.length() * 0.8;
        this.camera.position.copy(t).add(from);
        this.controls.update();
        this.flyTo(t, t.clone().add(off), 2600);
      } else {
        this.camera.position.copy(t).add(off);
        this.controls.update();
      }
    }

    /** Vuelo de cámara: el objetivo avanza en línea recta y la cámara orbita a su alrededor
        (interpolación esférica); en saltos largos se aleja un poco a mitad de camino. */
    flyTo(target, camPos, dur = 900) {
      const c = this.controls;
      const s0 = new THREE.Spherical().setFromVector3(this.tmpA.copy(this.camera.position).sub(c.target));
      const s1 = new THREE.Spherical().setFromVector3(this.tmpA.copy(camPos).sub(target));
      let dth = (s1.theta - s0.theta) % (Math.PI * 2);
      if (dth > Math.PI) dth -= Math.PI * 2;
      else if (dth < -Math.PI) dth += Math.PI * 2;
      this.fly = {
        t0: performance.now(),
        dur: this.motion ? dur : 1,
        fromT: c.target.clone(),
        toT: target.clone(),
        s0,
        s1,
        dth,
        hop: clamp(c.target.distanceTo(target) / 80, 0, 1) * 0.4,
      };
    }

    setFollowing(v) {
      if (v) {
        this.flight?.exit();
        if (this.ride) this.endRide();
      }
      if (this.following === v) return;
      this.following = v;
      this.opts.onFollowChange?.(v);
      if (v) {
        const t = this.followPoint(new THREE.Vector3());
        const off = this.camera.position.clone().sub(this.controls.target);
        if (off.length() > 90 || off.length() < 6) off.copy(this.defaultOffset());
        this.flyTo(t, t.clone().add(off));
      }
    }

    /** Modo galaxias: cada rama, una galaxia. Con movimiento, cada commit vuela a su lugar nuevo y la
        cámara, a la vista general del modo. */
    setGalaxy(on) {
      on = !!on && !!this.gx;
      if (on === this.galaxy) return;
      this.galaxy = on;
      U.store.set('galaxy3d', on);
      this.syncSpace();
      if (this.ride) this.endRide();
      this.unpin();
      this.gx.setOn(on);
      this.world?.setSpace(on);
      this.flight?.relocalize(); // la ayuda del vuelo nombra el hiperimpulsor solo en el espacio
      for (const e of this.edges.values()) e.pts = null; // las curvas se rehacen con la forma del modo
      this.readTheme();
      if (this.layout) {
        this.update(this.layout, { ...this.ctx, initial: true, morph: this.motion });
        if (!this.flight?.on) {
          const t = this.followPoint(new THREE.Vector3());
          this.flyTo(t, t.clone().add(this.defaultOffset()), 2200);
          if (!this.following) {
            this.following = true;
            this.opts.onFollowChange?.(true);
          }
        }
      }
      this.needsRender = true;
      this.opts.onGalaxyChange?.(on);
    }

    /** El espacio es oscuro: la vista y lo que flota sobre ella (fecha del Replay, rótulos) toman el tema oscuro. */
    syncSpace() {
      this.wrap.classList.toggle('space', this.galaxy);
      this.wrap.parentElement?.classList.toggle('space', this.galaxy && this.active);
    }

    /** Escala de los efectos (faros, ondas, cometas): en el espacio, la de una galaxia. */
    get fxR() {
      return this.galaxy ? 12 : this.radius;
    }

    setSpin(on) {
      this.spin = on;
      U.store.set('spin3d', on);
      this.lastInteract = 0;
    }

    /** El usuario movió la cámara: el director se la cede (y la retoma cuando vuelve la calma). */
    touch() {
      this.lastInteract = performance.now();
      this.director?.yieldControl();
    }

    /** Pausa (WCAG 2.2.2): se detienen el giro, el director y la animación de fondo. */
    setHold(on) {
      this.hold = on;
      this.director?.setPaused(on);
      this.needsRender = true;
    }

    setFade(on) {
      this.fadeEl.classList.toggle('on', on);
    }

    /** Cambió el tamaño del texto (modo TV): las etiquetas se vuelven a ubicar con la escala nueva. */
    restyle() {
      this.labelZ = 0;
      this.needsRender = true;
    }

    /** Cuánto crece el texto de las etiquetas (en modo TV, con la pantalla); el ancho estimado es a escala 1. */
    labelScale() {
      if (!this.labelZ) {
        const root = document.documentElement;
        this.labelZ = (root.classList.contains('tv') && Number(getComputedStyle(root).getPropertyValue('--tvz'))) || 1;
      }
      return this.labelZ;
    }

    zoomBy(f) {
      this.touch();
      const off = this.camera.position.clone().sub(this.controls.target).multiplyScalar(1 / f);
      off.setLength(clamp(off.length(), this.controls.minDistance, this.controls.maxDistance));
      this.flyTo(this.controls.target.clone(), this.controls.target.clone().add(off), 350);
    }

    /** Comparación de dos ramas: `marks` (Map sha -> 'a' | 'b' | 'base') agranda y enciende el tramo de cada una y el
        punto de separación, y encoge el resto; null lo quita. */
    setCompareMarks(marks) {
      this.cmpMarks = marks && marks.size ? marks : null;
      this.dirtyNodes = true;
    }

    /** Filtro por ruta: `shas` (Set) deja a plena luz solo esos commits y apaga el resto; null lo quita. */
    setPathFilter(shas) {
      this.pathSet = shas || null;
      this.dirtyNodes = true;
    }

    /** Las interacciones de agentes (y de personas) sobre el grafo: lo mismo que recibe la vista 2D (ver graph.js,
        setAgents). null las quita. */
    setAgents(ov) {
      if (!ov && !this.ag) return; // apagadas y sin nada dibujado: cada novedad del repo pasa por aquí
      this.ag = ov || null;
      this.dirtyNodes = this.dirtyEdges = true;
      this.needsRender = true;
    }

    /** El color de un participante, apagado hacia el fondo si hay una rama resaltada y no toca a esta (`lit`). */
    agTint(slot, lit, off = false) {
      const c = this.tmpAg.copy(this.agCols[slot] || this.agCols[0]);
      if (off) return c.lerp(this.bg, 0.82); // otro participante está iluminado desde la leyenda
      return !this.hlAmt || lit ? c : c.lerp(this.bg, this.hlAmt * DIM);
    }

    /** Ilumina las interacciones de un participante (las suyas a pleno color, las demás casi del fondo), como al pasar
        por su fila en la leyenda; null las deja todas iguales. */
    focusAgent(key) {
      if ((key || null) === (this.agFocus || null)) return;
      this.agFocus = key || null;
      this.dirtyNodes = this.dirtyEdges = true;
      this.needsRender = true;
    }

    focusSha(sha, dist = 15) {
      const it = this.nodes.get(sha);
      if (!it) return false;
      this.touch();
      this.flight?.exit();
      if (this.ride) this.endRide();
      this.setFollowing(false);
      const t = it.toV.clone();
      const off = this.camera.position.clone().sub(this.controls.target).setLength(dist);
      this.flyTo(t, t.clone().add(off));
      if (this.motion) this.ripple(it.toV, this.col(it.data.color));
      return true;
    }

    focusBranch(name) {
      const h = GB.graphShared.shownFor(this.heads, this.ctx, name);
      if (!h) return false;
      name = h.data.name;
      const G = this.galaxy && this.gx.galaxyOf(name);
      if (G) {
        // entrar en la galaxia: su sistema entero desde el mirador (fuera de la última órbita, algo por
        // encima de su plano, del lado donde ya estaba la cámara); si sus archivos llegan después, se reencuadra
        this.touch();
        this.flight?.exit();
        if (this.ride) this.endRide();
        this.setFollowing(false);
        const t = G.c.clone();
        const dir = new THREE.Vector3();
        const dist = this.gx.vantage(G, dir);
        this.flyTo(t, t.clone().addScaledVector(dir, dist), 1400);
        this.gx.park(G);
        this.flash(h);
        return true;
      }
      this.focusSha(h.data.sha);
      this.flash(h);
      return true;
    }

    hasBranch(name) {
      return this.heads.has(name);
    }

    /* ---------- puntero y teclado ---------- */

    bindPointer() {
      let down = null;
      this.canvas.addEventListener('pointermove', (ev) => {
        this.hlHover = null; // el puntero ya no está sobre una etiqueta
        if (this.flight?.on) return; // en vuelo apunta la mira
        const r = this.canvas.getBoundingClientRect();
        this.mouse = { x: ev.clientX - r.left, y: ev.clientY - r.top, moved: true };
      });
      this.canvas.addEventListener('pointerleave', () => {
        this.mouse = null;
        this.setHover(null);
        if (!this.pinned) this.hideTip();
        this.canvas.style.cursor = '';
      });
      this.canvas.addEventListener('pointerdown', (ev) => {
        this.touch();
        if (this.ride) this.endRide();
        down = { x: ev.clientX, y: ev.clientY };
        this.wrap.focus({ preventScroll: true }); // así funcionan las flechas y la tecla F
      });
      this.canvas.addEventListener('pointerup', (ev) => {
        if (this.flight?.on) return (down = null);
        if (!down || Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 5) return (down = null);
        down = null;
        const r = this.canvas.getBoundingClientRect();
        this.openAt(ev.clientX - r.left, ev.clientY - r.top);
      });
      // doble clic: volar de cerca hasta ese commit (en el espacio, si es de otra galaxia, entrar en ella)
      this.canvas.addEventListener('dblclick', (ev) => {
        if (this.flight?.on) return;
        const r = this.canvas.getBoundingClientRect();
        const hit = this.pickAny(ev.clientX - r.left, ev.clientY - r.top);
        if (hit?.sha) {
          const G = this.galaxy ? this.gx.galOf.get(hit.sha) : null;
          if (G && this.gx.focus !== G && this.heads.has(G.name)) this.focusBranch(G.name);
          else this.focusSha(hit.sha, 7);
        } else if (hit?.file) this.focusPoint(hit.file.pos, 6);
      });
      this.canvas.addEventListener(
        'wheel',
        () => {
          this.touch();
          if (this.ride) this.endRide();
        },
        { passive: true },
      );
    }

    /** Flechas ← → giran, ↑ ↓ viajan por la historia, + y − acercan; se mantienen pulsadas. */
    bindKeys() {
      const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', '+': 'in', '=': 'in', '-': 'out', _: 'out' };
      this.wrap.addEventListener('keydown', (ev) => {
        if (this.ride && !ev.target.closest?.('.tip')) this.endRide();
        if (ev.key === 'Escape') {
          if (this.pinned) ev.preventDefault(); // Esc cerró la ficha: no hace nada más (salir del modo TV)
          return this.unpin();
        }
        if (this.flight?.on) return; // en vuelo, las teclas las maneja flight.js
        const k = KEYS[ev.key];
        if (!k || ev.ctrlKey || ev.metaKey || ev.altKey || ev.target.closest?.('.tip')) return;
        ev.preventDefault();
        this.touch();
        this.keys.add(k);
        this.fly = null;
      });
      this.wrap.addEventListener('keyup', (ev) => this.keys.delete(KEYS[ev.key]));
      this.wrap.addEventListener('focusout', () => this.keys.clear());
    }

    stepKeys(dt) {
      const k = this.keys;
      const c = this.controls;
      const off = this.tmpB.copy(this.camera.position).sub(c.target);
      const turn = (k.has('right') ? 1 : 0) - (k.has('left') ? 1 : 0);
      const zoom = (k.has('out') ? 1 : 0) - (k.has('in') ? 1 : 0);
      const go = (k.has('up') ? 1 : 0) - (k.has('down') ? 1 : 0);
      if (turn) off.applyAxisAngle(this.Y, turn * 1.2 * dt);
      if (zoom) off.setLength(clamp(off.length() * Math.exp(zoom * 1.3 * dt), c.minDistance, c.maxDistance));
      if (go && this.galaxy) {
        // en el espacio no hay eje del tiempo: ↑ avanza hacia donde mira la cámara
        c.target.addScaledVector(this.tmpA.copy(off).normalize(), -go * (6 + off.length() * 0.5) * dt);
        this.setFollowing(false);
      } else if (go) {
        // ↑ avanza hacia donde mira la cámara (de frente al pasado, hacia lo antiguo)
        const dz = go * (off.z >= 0 ? -1 : 1) * (6 + off.length() * 0.5) * dt;
        c.target.z = clamp(c.target.z + dz, -SP * 4, this.maxX * SP + SP * 4);
        this.setFollowing(false);
      }
      this.camera.position.copy(c.target).add(off);
      this.lastInteract = performance.now();
    }

    pick(x, y) {
      if (!this.W) return null;
      this.raycaster.setFromCamera(this.tmp2.set((x / this.W) * 2 - 1, -(y / this.H) * 2 + 1), this.camera);
      const ray = this.raycaster.ray;
      const far = this.scene.fog.far;
      let best = null;
      let bestT = Infinity;
      // prueba rayo-esfera contra el centro de cada commit: sin recorrer triángulos
      for (const it of this.nodes.values()) {
        const r = (it.data.merge ? 0.61 : NODE_R) * (it.data.heads.length ? HEAD_SCALE : 1) + 0.12;
        if (ray.distanceSqToPoint(it.curV) > r * r) continue;
        const t = this.tmpP.copy(it.curV).sub(ray.origin).dot(ray.direction);
        if (t > 0 && t < bestT && t < far) (bestT = t), (best = it.sha);
      }
      this.pickT = bestT;
      return best;
    }

    /** Lo que está bajo el puntero: un commit ({ sha }) o, en el modo galaxias, un planeta ({ file }). */
    pickAny(x, y) {
      if (!this.W) return null;
      const sha = this.pick(x, y);
      const hit = this.galaxy ? this.gx.pick(this.raycaster.ray, this.scene.fog.far) : null;
      if (hit && (!sha || hit.t < this.pickT)) return { file: hit.p };
      return sha ? { sha } : null;
    }

    /** Clic: abre el detalle de lo que haya ahí (o cierra el que estaba abierto). */
    openAt(x, y) {
      const hit = this.pickAny(x, y);
      // con el panel de cambios abierto, un clic en un commit muestra los suyos
      if (hit?.sha && this.ctx?.canDiff && this.opts.diffing?.()) this.opts.onDiff?.(hit.sha);
      else if (hit?.sha) this.showTip(hit.sha, true);
      else if (hit?.file) this.showFileTip(hit.file, true);
      else this.unpin();
    }

    /** Vuela de cerca hasta un punto (un planeta: sigue girando, la cámara se queda donde pasaba). */
    focusPoint(v, dist) {
      this.touch();
      this.setFollowing(false);
      const t = v.clone();
      const off = this.camera.position.clone().sub(this.controls.target).setLength(dist);
      this.flyTo(t, t.clone().add(off));
    }

    /** El commit cuyos cambios se ven en el panel (js/diff.js) queda resaltado, como bajo el puntero. */
    select(sha) {
      if (this.selSha === sha) return;
      this.selSha = sha || null;
      this.dirtyNodes = true;
    }

    setHover(sha) {
      if (this.hoverSha === sha) return;
      this.hoverSha = sha;
      this.dirtyNodes = true;
    }

    showTip(sha, pin, branchName) {
      const it = this.nodes.get(sha);
      if (!it) return;
      this.tipFile = null;
      this.pinFile = false;
      this.tip.setAttribute('aria-label', tr('tip.aria'));
      this.tip.innerHTML = GB.graphShared.tipHTML(it.data, this.ctx || {}, { pin, branchName, ghostNames: this.ghostNames, notes: this.ag?.notes?.get(sha) });
      const ride = branchName || (it.data.chain.startsWith('b:') ? it.data.chain.slice(2) : null);
      const action = (text, fn) => {
        let actions = this.tip.querySelector('.tip-actions');
        if (!actions) {
          actions = document.createElement('div');
          actions.className = 'tip-actions';
          this.tip.appendChild(actions);
        }
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'tip-ride';
        b.textContent = text;
        b.addEventListener('click', () => fn(b));
        actions.appendChild(b);
      };
      if (pin && ride && this.motion) action(tr('ride.label'), () => this.rideBranch(ride));
      // en el espacio, saltar con el hiperimpulsor hasta la galaxia de la rama (si no se está ya en ella)
      const G = pin && ride && this.galaxy ? this.gx.galaxyOf(ride) : null;
      if (G && G !== this.gx.focus) action(tr('galaxy.jump'), () => this.gx.jumpTo(G));
      // marcar la rama como destino: una columna de luz la señala y la brújula del vuelo lleva hasta ella
      const mark = () => tr(this.world.waypoint === ride ? 'world.unmark' : 'world.mark');
      if (pin && ride && this.world && this.heads.has(ride))
        action(mark(), (b) => {
          this.world.setWaypoint(ride);
          b.textContent = mark();
        });
      this.tip.hidden = false;
      if (this.tipSha !== sha) this.tip.scrollTop = 0; // la de otro commit empieza por arriba
      this.tipBox = null;
      this.tip.classList.toggle('pinned', !!pin);
      this.tipSha = sha;
      if (pin) this.pinned = sha;
      // abierta desde la etiqueta de una rama (también con un toque, sin puntero): la rama queda resaltada
      this.hlPin = pin && branchName ? this.heads.get(branchName)?.data.chain || null : null;
      this.placeTip();
      if (pin) {
        GB.graphShared.fillAhead(this, this.opts.onAhead);
        GB.graphShared.fillRules(this, this.opts.onRules);
        GB.graphShared.fillCloses(this, this.opts.onCloses);
      }
    }

    /** Detalle de un archivo (un planeta del modo galaxias). */
    showFileTip(file, pin) {
      if (!this.gx) return;
      this.tip.innerHTML = this.gx.tipHTML(file, pin);
      this.tip.setAttribute('aria-label', tr('file.aria'));
      this.tip.hidden = false;
      if (this.tipFile !== file) this.tip.scrollTop = 0;
      this.tipBox = null;
      this.tip.classList.toggle('pinned', !!pin);
      this.tipSha = null;
      this.tipFile = file;
      if (pin) {
        this.pinned = null;
        this.pinFile = true;
      }
      this.placeTip();
    }

    placeTip() {
      const v = this.tipFile ? this.tipFile.pos : this.nodes.get(this.tipSha)?.curV;
      if (!v) return this.hideTip();
      const p = this.project(v);
      if (!p) return;
      // el tamaño se mide una vez por contenido y tamaño del grafo (el alto le pone tope): leerlo por cuadro fuerza la maquetación
      if (this.tipBox?.H !== this.H) this.tipBox = null; // con otro alto, la ficha puede medir menos
      if (!this.tipBox || this.tipBox.W !== this.W) this.tipBox = { W: this.W, H: this.H, w: this.tip.offsetWidth, h: this.tip.offsetHeight };
      const { w, h } = this.tipBox;
      let left = p.x + 16;
      let top = p.y - h - 14;
      if (left + w > this.W - 8) left = p.x - w - 16;
      if (left < 8) left = clamp(p.x - w / 2, 8, Math.max(8, this.W - w - 8));
      if (top < 8) top = p.y + 16;
      this.tip.style.transform = `translate(${Math.round(left)}px,${Math.round(clamp(top, 8, Math.max(8, this.H - h - 8)))}px)`;
    }

    hideTip() {
      GB.graphShared.returnFocus(this);
      this.tip.hidden = true;
      this.tipSha = null;
      this.tipFile = null;
      this.hlPin = null;
    }

    unpin() {
      this.pinned = null;
      this.pinFile = false;
      this.hideTip();
    }

    /** Cambio de idioma: etiquetas accesibles, días del eje y rótulos de las ramas. */
    relocalize() {
      this.flight?.relocalize();
      this.world?.relocalize();
      this.gx?.relocalize();
      this.wrap.setAttribute('aria-label', tr('graph.aria3d'));
      this.tip.setAttribute('aria-label', tr('tip.aria'));
      this.unpin();
      for (const d of this.days.values()) if (d.data) this.dayText(d);
      for (const it of this.nodes.values()) it.meta = null; // la fecha y «autor desconocido» de las columnas van en el idioma activo
      for (const it of this.heads.values()) {
        if (!it.data) continue;
        it.html = null;
        this.buildHead(it, it.data, this.ctx || {});
      }
    }

    /** Punto en pantalla de `v`, o null detrás de la cámara. El objeto es uno solo y se pisa en la
        llamada siguiente (se llama miles de veces por cuadro): quien lo guarde, que copie x e y. */
    project(v) {
      const p = this.tmpP.copy(v).project(this.camera);
      if (p.z > 1 || p.z < -1) return null;
      const o = this.projOut || (this.projOut = { x: 0, y: 0 });
      o.x = (p.x + 1) * 0.5 * this.W;
      o.y = (1 - p.y) * 0.5 * this.H;
      return o;
    }

    /* La grilla de placeLabels y placeNotes vive entre cuadros: celdas (arreglos) y rectángulos se
       vacían y se reusan, así ubicar las etiquetas no deja basura por cuadro. */
    gridReset() {
      if (!this.grid) (this.grid = new Map()), (this.rects = []);
      for (const a of this.grid.values()) a.length = 0;
      this.nRects = 0;
    }

    /** Un rectángulo del pool, válido hasta el próximo gridReset. */
    gridRect(x, y, w, h) {
      const r = this.rects[this.nRects] || (this.rects[this.nRects] = { x: 0, y: 0, w: 0, h: 0, ball: false });
      this.nRects++;
      r.x = x;
      r.y = y;
      r.w = w;
      r.h = h;
      r.ball = false;
      return r;
    }

    /** ¿Pisa `s` algo ya ubicado? Solo mira las celdas de su caja. Con `balls`, solo las esferas (no otras etiquetas). */
    gridHits(s, balls = false) {
      const x0 = Math.floor((s.x - 4) / GRID_CELL), x1 = Math.floor((s.x + s.w + 4) / GRID_CELL);
      const y0 = Math.floor(s.y / GRID_CELL), y1 = Math.floor((s.y + s.h + 2) / GRID_CELL);
      for (let cx = x0; cx <= x1; cx++)
        for (let cy = y0; cy <= y1; cy++) {
          const cell = this.grid.get(cx * 4099 + cy);
          if (!cell) continue;
          for (let i = 0; i < cell.length; i++) {
            const r = cell[i];
            if (balls && !r.ball) continue;
            if (s.x < r.x + r.w + 4 && r.x < s.x + s.w + 4 && s.y < r.y + r.h + 2 && r.y < s.y + s.h + 2) return true;
          }
        }
      return false;
    }

    /** Ubica `s` en las celdas que cubre. */
    gridAdd(s) {
      const x0 = Math.floor((s.x - 4) / GRID_CELL), x1 = Math.floor((s.x + s.w + 4) / GRID_CELL);
      const y0 = Math.floor(s.y / GRID_CELL), y1 = Math.floor((s.y + s.h + 2) / GRID_CELL);
      for (let cx = x0; cx <= x1; cx++)
        for (let cy = y0; cy <= y1; cy++) {
          const key = cx * 4099 + cy;
          let cell = this.grid.get(key);
          if (!cell) this.grid.set(key, (cell = []));
          cell.push(s);
        }
    }

    /* ---------- recorrer una rama ---------- */

    /** Recorre una rama en primera persona, desde el commit del que nace hasta su cabeza, como una
        montaña rusa. `auto`: lo pide el director de cámara (no el usuario). */
    rideBranch(name, auto = false) {
      const L = this.layout;
      if (!L) return;
      const key = 'b:' + name;
      let list = L.nodes.filter((n) => n.chain === key).sort((a, b) => a.x - b.x);
      const head = L.heads.find((h) => h.name === name);
      if (!list.length && head) list = [L.nodeOf.get(head.sha)].filter(Boolean);
      if (!list.length) return;
      const fork = L.nodeOf.get(list[0].commit.parents[0]);
      if (fork) list.unshift(fork);
      const lift = new THREE.Vector3(0, 0.9, 0);
      const pts = list.map((n) => this.nodes.get(n.sha)?.toV).filter(Boolean).map((v) => v.clone().add(lift));
      if (!pts.length) return;
      // un tramo de entrada desde el pasado, para subirse a la vía en marcha (en el espacio, desde atrás del primer tramo)
      const back = this.galaxy && pts.length > 1 ? pts[0].clone().sub(pts[1]).setLength(SP * 3) : new THREE.Vector3(0, 0, -SP * 3);
      pts.unshift(pts[0].clone().add(back).add(new THREE.Vector3(0, 1.2, 0)));
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
      if (!auto) this.touch();
      this.flight?.exit();
      this.fly = null;
      this.setFollowing(false);
      this.unpin();
      this.controls.enabled = false;
      this.ride = { name, curve, auto, t0: performance.now(), dur: clamp(curve.getLength() / 7, 3, 20) * 1000 };
    }

    stepRide(now) {
      const r = this.ride;
      const cam = this.camera;
      const p = clamp((now - r.t0) / r.dur, 0, 1);
      const e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
      r.curve.getPointAt(e, cam.position);
      if (e < 0.995) {
        r.curve.getPointAt(Math.min(1, e + 0.035), this.tmpB);
        cam.lookAt(this.tmpB);
      } else if (!this.galaxy) cam.lookAt(this.tmpB.copy(cam.position).add(this.tmpA.set(0, -0.25, 1))); // al final, mirar al presente
      if (p >= 1) {
        this.endRide();
        const G = this.galaxy && this.gx.galaxyOf(r.name);
        if (G) {
          // llegó al núcleo: la cámara se aleja hasta ver la galaxia entera
          const t = G.c.clone();
          this.flyTo(t, t.clone().addScaledVector(G.w, G.R * 2 + 8).addScaledVector(G.u, G.R * 0.8), 1600);
        } else {
          const t = this.controls.target;
          this.flyTo(t.clone(), t.clone().add(new THREE.Vector3(5, 3.5, 10)), 1400);
        }
      }
      return true;
    }

    /** Termina el recorrido: la cámara vuelve a orbitar alrededor de lo que tiene delante. */
    endRide() {
      if (!this.ride) return;
      this.ride = null;
      const fwd = this.tmpA.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
      this.controls.target.copy(this.camera.position).addScaledVector(fwd, 8);
      this.controls.enabled = true;
      this.controls.update();
      this.needsRender = true;
    }

    /** Start en el mando: entra o sale del modo vuelo. */
    padToggle() {
      if (!this.padSeen || !this.flight) return;
      const pads = navigator.getGamepads?.() || [];
      let pressed = false;
      for (const p of pads) if (p?.connected && p.buttons[9]?.pressed) pressed = true;
      if (pressed && !this.padStart) this.flight.toggle();
      this.padStart = pressed;
    }

    /** Dibuja la escena en este instante y devuelve su canvas, para copiarlo en esta misma tarea:
        WebGL no conserva el cuadro (preserveDrawingBuffer apagado), así que más tarde estaría vacío. */
    renderNow() {
      if (this.renderer.getContext().isContextLost()) return this.canvas; // ver frame()
      this.beforeRender();
      this.renderer.render(this.scene, this.camera);
      return this.canvas;
    }

    /* ---------- cuadro a cuadro ---------- */

    frame(now) {
      this.raf = this.active ? requestAnimationFrame(this.frame) : 0;
      // fuera de la vista no se dibuja, salvo el primer cuadro: el estreno de los programas (warmUp) lleva varios cuadros
      // y antes salía en el primero, que llegaba antes de saber que el lienzo no se ve (en el celular queda bajo el panel)
      if (!this.active || !this.W || (!this.onScreen && this.drawn)) {
        this.lastNow = 0;
        return;
      }
      const dt = this.lastNow ? Math.min(0.1, (now - this.lastNow) / 1000) : 0;
      this.lastNow = now;
      if (this.motion && !this.hold) this.u.time.value += dt;

      const camMoved = this.stepCamera(now, dt);
      const sceneMoved = this.stepScene(now, dt);
      const worldMoved = !!this.world?.step(now, dt);
      const spaceMoved = !!this.gx?.step(now, dt);
      const full = this.needsRender || camMoved || sceneMoved || worldMoved || spaceMoved;
      // en reposo los pulsos, el polvo y las estrellas siguen vivos, pero a ~30 fps
      const ambient = this.motion && !this.hold && this.nodes.size > 0 && now - this.lastRender >= AMBIENT_MS;
      /* Con el contexto de WebGL perdido no se dibuja nada. three se entera recién con el evento webglcontextlost, que llega
         en otra tarea: un cuadro en el medio que estrena un material (los commits que acaban de llegar) lo compila con el
         contexto perdido, y getProgramInfoLog da null («Cannot read properties of null (reading 'trim')»). */
      if ((full || ambient) && !this.renderer.getContext().isContextLost()) {
        this.beforeRender();
        if (!this.drawn && !this.warmUp()) return; // antes del primer cuadro no hay nada que señalar ni que adaptar
        this.renderer.render(this.scene, this.camera);
        // el primer cuadro dibujado (con el contexto vivo): el nivel alcanzó (ver app.js)
        if (!this.drawn && !this.renderer.getContext().isContextLost()) {
          this.drawn = true;
          this.opts.onFirstFrame?.();
        }
        if (full) this.placeLabels();
        if (full && this.prevFull) this.adapt(now - this.lastRender, now);
        this.lastRender = now;
        this.needsRender = false;
      }
      this.prevFull = full;
      this.hover();
      const w = this.world;
      if (w) {
        // en vuelo: brújula, minimapa e indicadores; volando o recorriendo una rama, se descubre el mapa
        // (el recorrido que pide el director de cámara no cuenta: nadie está explorando)
        const fly = !!this.flight?.on;
        if (fly !== !!w.hudOn) w.showHud(fly);
        if (fly) w.hud(now);
        if ((fly || (this.ride && !this.ride.auto)) && this.nodes.size && !this.gx?.hyper) w.explore(now); // en el túnel no se descubre nada
      }
    }

    stepCamera(now, dt) {
      const c = this.controls;
      const cam = this.camera;
      let moved = false;
      this.padToggle();
      if (this.gx?.hyper) return true; // en pleno salto hiperespacial la cámara la lleva galaxy.js
      // el director decide el plano antes que nada: puede lanzar un vuelo, un corte o un paseo
      const directed = this.director ? this.director.step(now, dt) : false;
      if (this.ride) return this.stepRide(now);
      if (this.flight?.on) return this.flight.step(dt);
      if (directed) moved = true;
      if (this.fly) {
        const f = this.fly;
        const p = ease(clamp((now - f.t0) / f.dur, 0, 1));
        c.target.lerpVectors(f.fromT, f.toT, p);
        const r = f.s0.radius * Math.pow(f.s1.radius / f.s0.radius, p) * (1 + f.hop * Math.sin(Math.PI * p));
        this.sph.set(r, f.s0.phi + (f.s1.phi - f.s0.phi) * p, f.s0.theta + f.dth * p);
        cam.position.setFromSpherical(this.sph).add(c.target);
        if (p >= 1) this.fly = null;
        moved = true;
      } else {
        if (this.keys.size) {
          this.stepKeys(dt);
          moved = true;
        }
        if (this.following && !this.interacting) {
          // seguimiento suave, igual a 60 o a 144 Hz
          const d = this.followPoint(this.tmpA).sub(c.target).multiplyScalar(1 - Math.exp(-dt * 3.6));
          if (d.lengthSq() > 1e-8) {
            c.target.add(d);
            cam.position.add(d);
            moved = true;
          }
        }
        const spin =
          this.spin &&
          this.following &&
          this.motion &&
          !this.hold &&
          !this.interacting &&
          !this.keys.size &&
          !this.pinned &&
          !this.tipSha &&
          !this.tipFile &&
          now - this.lastInteract > 4000;
        // el giro arranca y se detiene con suavidad
        this.spinAmt = clamp(this.spinAmt + (spin ? dt : -dt * 3) / 1.5, 0, 1);
        if (this.spinAmt > 0) {
          const e = ease(this.spinAmt);
          let w = SPIN_SPEED;
          if (!this.galaxy) {
            // en el valle, un vaivén alrededor de donde se dejó la vista: no termina mirando la historia
            // desde atrás y el tiempo se sigue leyendo de un lado al otro (en el espacio, giro entero)
            const k = (Math.PI * 2) / SWAY_T;
            w = SWAY * k * Math.cos(this.swayT * k);
            this.swayT += dt * e;
          }
          const off = this.tmpB.copy(cam.position).sub(c.target).applyAxisAngle(this.Y, -w * e * dt);
          cam.position.copy(c.target).add(off);
          moved = true;
        }
      }
      this.world?.limitOrbit(c, cam);
      if (c.update()) moved = true;
      return moved;
    }

    stepScene(now, dt) {
      let changed = this.stepHighlight(dt);
      if (this.dirtyNodes || this.dirtyEdges || this.nodeAnim || this.edgeAnim) {
        const { moving, anim } = this.stepNodes(now, dt);
        this.writeNodes(now);
        if (this.dirtyEdges || moving || this.edgeAnim) {
          this.edgeAnim = this.writeEdges(now);
          this.writePointers();
          this.writeAgents();
        }
        this.nodeAnim = anim;
        this.dirtyNodes = this.dirtyEdges = false;
        changed = true;
      }
      if (this.stepFx(now, dt)) changed = true;
      if (this.stepPortal(dt)) changed = true;
      return changed;
    }

    /** Rama resaltada: lo demás se funde con el fondo con suavidad y vuelve igual; de una rama a otra
        cambia sin pasar por el apagado. En el espacio cada rama ya es su propia galaxia: no hace falta. */
    stepHighlight(dt) {
      let want = this.galaxy ? null : this.hlHover || this.hlFocus || this.hlPin;
      if (want && !this.heads.has(want.slice(2))) want = null; // la rama ya no está: nada se queda apagado
      let changed = false;
      if (want && want !== this.hlChain) {
        this.hlChain = want;
        changed = this.hlAmt > 0;
      }
      const to = want ? 1 : 0;
      if (this.hlAmt !== to) {
        this.hlAmt = this.motion ? clamp(this.hlAmt + ((to ? 1 : -1) * dt * 1000) / HL_MS, 0, 1) : to;
        if (!this.hlAmt) this.hlChain = null;
        changed = true;
      }
      if (changed) this.dirtyNodes = this.dirtyEdges = true;
      return changed;
    }

    /** Color de una clase: apagado hacia el fondo si hay una rama resaltada y esto no es de ella (`lit`).
        Devuelve un color de trabajo: hay que usarlo antes de pedir otro. */
    tint(key, lit) {
      const c = this.col(key);
      if (!this.hlAmt || lit) return c;
      return this.tmpDim.copy(c).lerp(this.bg, this.hlAmt * DIM);
    }

    lerpItem(it, now) {
      if (!it.t0) return false;
      const p = clamp((now - it.t0) / it.dur, 0, 1);
      it.curV.lerpVectors(it.fromV, it.toV, it.easing(p));
      if (p >= 1) it.t0 = 0;
      return true;
    }

    stepNodes(now, dt) {
      let moving = this.dying.length > 0;
      let anim = moving;
      const k = 1 - Math.exp(-dt * 14);
      for (const it of this.nodes.values()) {
        if (this.lerpItem(it, now)) moving = true;
        if (it.born && now - it.born >= 550) it.born = 0;
        if (it.born) anim = true;
        const hov = it.sha === this.hoverSha || it.sha === this.selSha ? 1 : 0;
        if (Math.abs(it.hov - hov) > 0.01) {
          it.hov += (hov - it.hov) * k;
          anim = true;
        } else it.hov = hov;
      }
      for (const it of this.heads.values()) if (this.lerpItem(it, now)) moving = true;
      for (let i = this.dying.length - 1; i >= 0; i--) if (now - this.dying[i].t0 >= 350) this.dying.splice(i, 1);
      return { moving, anim: anim || moving };
    }

    writeNodes(now) {
      const n = this.nodes.size + this.dying.length;
      // con miles de commits, esferas y anillos más sencillos: a esa distancia no se nota
      this.iSphere.setGeometry(n > 6000 ? this.geo.sphereMin : n > 1500 ? this.geo.sphereLo : this.geo.sphere);
      this.iTorus.setGeometry(n > 1500 ? this.geo.torusLo : this.geo.torus);
      const gals = this.galaxy ? this.gx.gals : null;
      this.iSphere.begin(n);
      this.iTorus.begin(n);
      const marks = this.ctx?.refs;
      this.iObelisk.begin(marks ? marks.size : 0);
      this.iPlate.begin(marks ? marks.size : 0);
      this.halos.begin(n + (gals ? gals.size : 0));
      const agMarks = this.ag?.marks;
      this.iAgBox.begin(agMarks ? n : 0);
      const dark = this.dark;
      // el núcleo de cada galaxia brilla, también de canto
      if (gals) {
        const c = this.tmpCol;
        for (const G of gals.values()) {
          c.copy(this.col(G.color)).lerp(this.warmWhite, 0.45);
          this.halos.push(G.c.x, G.c.y, G.c.z, c, G.color === 'ghost' ? 0.25 : 0.5, 3.2 + G.R * 0.45, 0.35);
        }
      }
      for (const it of this.nodes.values()) this.putNode(it, it.born ? Math.max(0.001, easeOutBack(clamp((now - it.born) / 550, 0, 1))) : 1);
      for (const d of this.dying) this.putNode(d.it, Math.max(0.001, 1 - clamp((now - d.t0) / 350, 0, 1)));
      this.iSphere.end();
      this.iTorus.end();
      this.iObelisk.end();
      this.iPlate.end();
      this.iAgBox.end();
      this.halos.end();
    }

    /** Un commit a los lotes (nodos, halos, marcas). Método y no cierre: writeNodes corre en cada cuadro y no asigna. */
    putNode(it, s) {
      const marks = this.ctx?.refs;
      const agMarks = this.ag?.marks;
      const dark = this.dark;
      const d = it.data;
      const v = it.curV;
      const head = d.heads.length > 0;
      // de la rama resaltada: sus commits y su cabeza, aunque no tenga commits propios
      const lit = !this.hlAmt || d.chain === this.hlChain || (head && d.heads.includes(this.hlChain.slice(2)));
      let col = this.tint(d.color, lit);
      let a = lit ? 1 : 1 - this.hlAmt * 0.9; // los halos de lo apagado casi se van
      const off = this.pathSet && !this.pathSet.has(d.sha); // no tocó la ruta filtrada
      if (off) {
        col = this.tmpDim.copy(col).lerp(this.bg, 0.7);
        a *= 0.15;
      }
      const cm = this.cmpMarks;
      const side = cm?.get(d.sha);
      const k = s * (1 + 0.3 * it.hov) * (cm ? (side ? (side === 'base' ? 1.8 : 1.35) : 0.55) : 1) * (off ? 0.6 : 1);
      (d.merge ? this.iTorus : this.iSphere).point(v.x, v.y, v.z, (head ? HEAD_SCALE : 1) * k, col);
      const ag = agMarks?.get(d.sha);
      if (ag) this.iAgBox.point(v.x, v.y, v.z, (head ? HEAD_SCALE : 1) * k * 1.3, this.agTint(ag, lit));
      const mk = marks?.get(d.sha);
      if (mk?.tags.length) this.iObelisk.point(v.x, v.y + 0.35 * k, v.z, 1.5 * k, this.warmWhite);
      if (mk?.envs.length) this.iPlate.point(v.x, v.y - 0.55 * k, v.z, k, this.envCol);
      if (side) this.halos.push(v.x, v.y, v.z, side === 'base' ? this.warmWhite : this.col(side === 'a' ? 'c1' : 'c3'), 0.8, (side === 'base' ? 4.2 : 2.6) * k, 1);
      if (head) this.halos.push(v.x, v.y, v.z, col, ((dark ? 0.72 : 0.24) + 0.2 * it.hov) * a, 3.3 * k, 1); // de día, más: una mancha
      // de noche, cada commit con un halo chico (era 1,7: los de una rama que corre hacia la cámara se fundían en un bulto)
      else if (dark && d.color !== 'ghost') this.halos.push(v.x, v.y, v.z, col, (0.2 + 0.4 * it.hov) * a, COMMIT_HALO * k, 0);
      else if (it.hov > 0.01) this.halos.push(v.x, v.y, v.z, col, 0.4 * it.hov * a, 2.2 * k, 0);
    }

    /** ¿Alguno de los dos nodos es de la rama resaltada? (sin parámetros de resto: se llama por cada arco) */
    agLit(a, b) {
      return !this.hlAmt || a.data.chain === this.hlChain || (!!b && b.data.chain === this.hlChain);
    }

    /** Los arcos de las interacciones (se curvan hacia afuera del tronco y hacia arriba; en el espacio, hacia arriba) y
        las insignias sobre la punta de cada PR, unidas a su commit por un tallo. */
    writeAgents() {
      const arcs = this.ag?.arcs || EMPTY;
      const pins = this.ag?.pins || EMPTY;
      const N = 14; // tramos de cada arco
      this.iAgArc.begin(arcs.length * N + pins.length);
      this.iAgHead.begin(arcs.length);
      this.iAgPin.begin(pins.length);
      this.iAgPinP.begin(pins.length);
      let drawn = 0;
      for (const x of arcs) {
        const na = this.nodes.get(x.a);
        const nb = this.nodes.get(x.b);
        if (!na || !nb) continue;
        drawn++;
        const A = na.curV;
        const B = nb.curV;
        let ux = 0;
        let uy = 1;
        const mx = (A.x + B.x) / 2;
        const my = (A.y + B.y) / 2;
        const rr = Math.hypot(mx, my);
        if (!this.galaxy && rr > 0.5) {
          ux = (mx / rr) * 0.8;
          uy = (my / rr) * 0.8 + 0.6;
          const l = Math.hypot(ux, uy);
          ux /= l;
          uy /= l;
        }
        const h = clamp(A.distanceTo(B) * 0.4, 1.4, 8) * 2; // el punto de control: la curva sube la mitad
        const cx = mx + ux * h;
        const cy = my + uy * h;
        const cz = (A.z + B.z) / 2;
        const col = this.agTint(x.slot, this.agLit(na, nb), !!this.agFocus && x.from !== this.agFocus && x.to !== this.agFocus);
        const r = 0.06 + 0.025 * Math.min(3, Math.log2(x.n || 1));
        // la punta queda fuera de la esfera de quien recibe, en la dirección con que llega la curva
        const R = (nb.data.merge ? 0.61 : NODE_R) * (nb.data.heads.length ? HEAD_SCALE : 1) + 0.08;
        let tx = B.x - cx;
        let ty = B.y - cy;
        let tz = B.z - cz;
        const tl = Math.hypot(tx, ty, tz) || 1;
        tx /= tl;
        ty /= tl;
        tz /= tl;
        const hx = B.x - tx * R;
        const hy = B.y - ty * R;
        const hz = B.z - tz * R;
        const bx = hx - tx * 0.62;
        const by = hy - ty * 0.62;
        const bz = hz - tz * 0.62;
        let px = A.x;
        let py = A.y;
        let pz = A.z;
        for (let i = 1; i <= N; i++) {
          const t = i / N;
          const u = 1 - t;
          let qx = u * u * A.x + 2 * u * t * cx + t * t * B.x;
          let qy = u * u * A.y + 2 * u * t * cy + t * t * B.y;
          let qz = u * u * A.z + 2 * u * t * cz + t * t * B.z;
          const last = i === N || Math.hypot(qx - B.x, qy - B.y, qz - B.z) < R + 0.62;
          if (last) (qx = bx), (qy = by), (qz = bz);
          this.iAgArc.segment(px, py, pz, qx, qy, qz, r, col, r * 0.6);
          if (last) break;
          px = qx;
          py = qy;
          pz = qz;
        }
        this.iAgHead.segment(bx, by, bz, hx, hy, hz, r * 3.2 + 0.06, col);
      }
      const marks = this.ctx?.refs;
      // Map.prototype.clear() devuelve undefined: se vacían aparte
      const row = this.agRow;
      row.clear();
      for (const p of pins) row.set(p.at, (row.get(p.at) || 0) + 1);
      const at = this.agAt;
      at.clear();
      let shown = 0;
      for (const p of pins) {
        const it = this.nodes.get(p.at);
        if (!it) continue;
        shown++;
        const v = it.curV;
        const idx = at.get(p.at) || 0;
        at.set(p.at, idx + 1);
        const z = v.z + (idx - (row.get(p.at) - 1) / 2) * 0.8;
        const top = v.y + (it.data.heads.length ? 0.65 : 0.45) + (marks?.get(p.at)?.tags.length ? 1.6 : 0);
        const y = top + 1.1;
        const col = this.agTint(p.slot, this.agLit(it), !!this.agFocus && p.from !== this.agFocus && p.to !== this.agFocus);
        this.iAgArc.segment(v.x, top, v.z, v.x, y - 0.22, z, 0.03, col);
        if (p.agent) this.iAgPin.point(v.x, y, z, 0.46, col);
        else this.iAgPinP.point(v.x, y, z, 0.6, col);
      }
      this.iAgArc.end();
      this.iAgHead.end();
      this.iAgPin.end();
      this.iAgPinP.end();
      // lo que se ve, para el smoke (el lienzo no se puede consultar): «arcos insignias cubos»
      const seen = this.ag ? `${drawn} ${shown} ${this.iAgBox.n}` : null;
      if ((this.wrap.dataset.agents ?? null) !== seen) {
        if (seen) this.wrap.dataset.agents = seen;
        else delete this.wrap.dataset.agents;
      }
    }

    /** Todas las aristas al lote instanciado: las rectas, un tramo; las curvas, varios (ver curvePoints). */
    writeEdges(now) {
      let anim = false;
      // tramos de cada lote, para reservar lo justo (el objeto es de la instancia: se pone en cero, no se crea por cuadro)
      const count = this.edgeCount;
      count.line = count.ghost = count.stub = count.ground = 0;
      for (const it of this.edges.values()) {
        const e = it.data;
        count[e.kind === 'stub' ? 'stub' : e.color === 'ghost' ? 'ghost' : 'line'] += e.kind === 'fork' || e.kind === 'merge' ? CURVE_SEGS + 1 : 1;
        if (e.kind !== 'stub' && !this.galaxy) count.ground++; // su sombra en el suelo: un tramo recto (en el espacio no hay suelo)
      }
      // con miles de tramos, tubos de ocho lados y sin tapas; con decenas de miles, de cinco
      const segs = count.line + count.ghost;
      const tube = segs > 20000 ? this.geo.tubeLo : segs > 6000 ? this.geo.tubeMid : this.geo.tube;
      this.iLine.setGeometry(tube);
      this.iGhost.setGeometry(tube);
      this.iLine.begin(count.line);
      this.iGhost.begin(count.ghost);
      this.iStub.begin(count.stub * 3);
      this.iGround.begin(count.ground);
      for (const it of this.edges.values()) {
        const e = it.data;
        const b = this.nodes.get(e.to)?.curV;
        if (!b) continue;
        const col = this.tint(e.color, e.chain === this.hlChain);
        if (e.kind === 'stub') {
          this.stub(b, col, this.galaxy ? this.gx.stubDir(e.to, this.tmpP) : null);
          continue;
        }
        const a = this.nodes.get(e.from)?.curV;
        if (!a) continue;
        let p = 1;
        if (it.born) {
          p = clamp((now - it.born) / DUR, 0, 1);
          if (p >= 1) it.born = 0;
          else anim = true;
        }
        const ghost = e.color === 'ghost';
        // la rama por defecto es el tronco (sobre el eje): más gruesa, se distingue de las que la rodean
        const trunk = !ghost && !this.galaxy && Math.abs(a.x) + Math.abs(a.y) + Math.abs(b.x) + Math.abs(b.y) < 1e-3;
        const r = ghost ? GHOST_R : trunk ? EDGE_R * TRUNK_K : EDGE_R;
        if (!this.galaxy) this.iGround.segment(a.x, 0, a.z, a.x + (b.x - a.x) * p, 0, a.z + (b.z - a.z) * p, ghost ? 0.08 : 0.14, col);
        const lot = ghost ? this.iGhost : this.iLine;
        if (e.kind === 'line' || (!this.galaxy && Math.abs(a.x - b.x) < 1e-3 && Math.abs(a.y - b.y) < 1e-3)) {
          lot.segment(a.x, a.y, a.z, a.x + (b.x - a.x) * p, a.y + (b.y - a.y) * p, a.z + (b.z - a.z) * p, r, col);
          continue;
        }
        // la curva crece desde su origen mientras nace
        const pts = this.curvePoints(it, a, b);
        const segs = it.npts - 1; // el búfer de la arista puede ser más largo que sus puntos
        const upto = p * segs;
        for (let s = 0; s < segs && s < upto; s++) {
          const f = Math.min(1, upto - s);
          const o = s * 3;
          lot.segment(
            pts[o],
            pts[o + 1],
            pts[o + 2],
            pts[o] + (pts[o + 3] - pts[o]) * f,
            pts[o + 1] + (pts[o + 4] - pts[o + 1]) * f,
            pts[o + 2] + (pts[o + 5] - pts[o + 2]) * f,
            r,
            col,
            r * 0.6,
          );
        }
      }
      this.iLine.end();
      this.iGhost.end();
      this.iStub.end();
      this.iGround.end();
      return anim;
    }

    /** La historia sigue más atrás: tres trazos que se funden con el fondo (en el espacio, brazo afuera). */
    stub(b, col, dir) {
      this.stubDash(b, col, dir, 0.12, 0.42, 0.35);
      this.stubDash(b, col, dir, 0.55, 0.8, 0.6);
      this.stubDash(b, col, dir, 0.93, 1.12, 0.82);
    }

    stubDash(b, col, dir, from, to, fade) {
      const c = this.tmpCol;
      c.copy(col).lerp(this.galaxy ? this.spaceCol : this.bg, fade);
      if (dir) this.iStub.segment(b.x + dir.x * SP * from, b.y + dir.y * SP * from, b.z + dir.z * SP * from, b.x + dir.x * SP * to, b.y + dir.y * SP * to, b.z + dir.z * SP * to, 0.035, c);
      else this.iStub.segment(b.x, b.y, b.z - SP * to, b.x, b.y, b.z - SP * from, 0.035, c);
    }

    /**
     * Puntos de una curva de bifurcación (sale de `a` y se abre hasta el carril de `b`) o de merge
     * (deja su carril y entra en `b`): una Bézier cúbica con muestras más juntas en las puntas, donde
     * dobla, más el tramo recto hasta el otro extremo. Se recalcula solo si los extremos se movieron.
     */
    curvePoints(it, a, b) {
      if (it.pts && it.ax === a.x && it.ay === a.y && it.az === a.z && it.bx === b.x && it.by === b.y && it.bz === b.z) return it.pts;
      const pts = this.galaxy ? this.gx.curve(it, a, b) : this.laneCurve(it, a, b);
      if (this.galaxy) it.npts = pts.length / 3;
      it.pts = pts;
      it.ax = a.x;
      it.ay = a.y;
      it.az = a.z;
      it.bx = b.x;
      it.by = b.y;
      it.bz = b.z;
      return pts;
    }

    laneCurve(it, a, b) {
      const fork = it.data.kind === 'fork';
      const d = Math.max(0.4, Math.min(SP * 1.7, b.z - a.z));
      // P0..P3 de la Bézier; la recta va después (bifurcación) o antes (merge)
      const p0 = fork ? a : this.tmpA.set(a.x, a.y, b.z - d);
      const p3 = fork ? this.tmpB.set(b.x, b.y, a.z + d) : b;
      const z1 = fork ? a.z + d * 0.6 : b.z - d * 0.4;
      const z2 = fork ? a.z + d * 0.4 : b.z - d * 0.6;
      const straight = fork ? b.z - p3.z > 0.01 : p0.z - a.z > 0.01;
      const N = clamp(Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.8) + 6, 8, CURVE_SEGS);
      const n = N + 1 + (straight ? 1 : 0);
      // el búfer es de la arista: solo se crea otro si el anterior no alcanza
      let pts = it.pts;
      if (!pts || pts.length < n * 3) pts = it.pts = new Float32Array(n * 3);
      it.npts = n;
      let o = 0;
      if (straight && !fork) o = putPt(pts, o, a.x, a.y, a.z);
      for (let i = 0; i <= N; i++) {
        const t = 0.5 - 0.5 * Math.cos((Math.PI * i) / N);
        const u = 1 - t;
        const w0 = u * u * u;
        const w1 = 3 * u * u * t;
        const w2 = 3 * u * t * t;
        const w3 = t * t * t;
        // P1 está sobre el carril de a y P2 sobre el de b: solo cambia su z
        o = putPt(
          pts,
          o,
          (w0 + w1) * a.x + (w2 + w3) * b.x,
          (w0 + w1) * a.y + (w2 + w3) * b.y,
          w0 * p0.z + w1 * z1 + w2 * z2 + w3 * p3.z,
        );
      }
      if (straight && fork) putPt(pts, o, b.x, b.y, b.z);
      return pts;
    }

    /** Líneas punteadas de la cabeza de cada rama sin commits propios hasta su etiqueta, en un solo objeto. */
    writePointers() {
      const geo = this.pointerLines.geometry;
      const need = this.pointers.size * 2;
      if (need > this.pointerCap) {
        this.pointerCap = Math.max(64, 2 ** Math.ceil(Math.log2(need)));
        const attr = (size) => new THREE.BufferAttribute(new Float32Array(this.pointerCap * size), size).setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('position', attr(3));
        geo.setAttribute('color', attr(3));
        geo.setAttribute('lineDistance', attr(1));
      }
      if (!this.pointerCap) return;
      const pos = geo.attributes.position.array;
      const colors = geo.attributes.color.array;
      const dist = geo.attributes.lineDistance.array;
      let k = 0;
      for (const name of this.pointers) {
        const h = this.heads.get(name);
        const node = h && this.nodes.get(h.data.sha)?.curV;
        if (!node) continue;
        const col = this.tint(h.data.color, h.data.chain === this.hlChain);
        const v = h.curV;
        pos.set([node.x, node.y, node.z, v.x, v.y, v.z], k * 3);
        colors.set([col.r, col.g, col.b, col.r, col.g, col.b], k * 3);
        dist[k] = 0;
        dist[k + 1] = node.distanceTo(v);
        k += 2;
      }
      geo.setDrawRange(0, k);
      upload(geo.attributes.position, k * 3);
      upload(geo.attributes.color, k * 3);
      upload(geo.attributes.lineDistance, k);
      this.pointerLines.visible = k > 0;
    }

    /* ---------- efectos ---------- */

    /** Onda que se expande en el plano del commit (perpendicular al tiempo). */
    ripple(v, col, k = 1) {
      const mesh = new THREE.Mesh(
        this.geo.ring,
        new THREE.MeshBasicMaterial({
          color: col,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: this.dark ? THREE.AdditiveBlending : THREE.NormalBlending,
        }),
      );
      mesh.position.copy(v);
      mesh.scale.setScalar(0.6);
      if (this.galaxy) mesh.quaternion.copy(this.camera.quaternion); // en el espacio no hay eje del tiempo: de frente
      this.gFx.add(mesh);
      this.ripples.push({ mesh, t0: performance.now(), k });
    }

    /** Llegada de un commit: onda, chispas y un destello del presente. */
    burst(v, col) {
      this.ripple(v, col);
      const spark = col.clone().lerp(new THREE.Color(0xffffff), this.dark ? 0.45 : 0.1);
      for (let i = 0; i < 16; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 2.5 + Math.random() * 4.5;
        this.sparkList.push({
          x: v.x,
          y: v.y,
          z: v.z,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          vz: (Math.random() - 0.35) * 3,
          t: 0,
          life: 0.6 + Math.random() * 0.5,
          size: 0.35 + Math.random() * 0.35,
          col: spark,
        });
      }
      if (this.sparkList.length > 480) this.sparkList.splice(0, this.sparkList.length - 480);
      this.flashAmt = Math.min(1, this.flashAmt + 0.6);
    }

    /* ---------- celebraciones: cada tipo de evento con su efecto ---------- */

    /** Efectos de las actividades que acaban de llegar: solo en vivo, con la vista 3D activa y con
        movimiento. Cada tipo tiene un tope por tanda, así una ráfaga no satura la escena. */
    celebrate(acts) {
      this.director?.push(acts); // el director decide qué filmar (también sin movimiento: con cortes)
      if (!this.active || !this.motion || !this.nodes.size || !acts?.length) return;
      const now = performance.now();
      const prHead = new Map([...(this.ctx?.prs?.values() || [])].map((p) => [p.number, p.head]));
      const count = {};
      const room = (kind, max) => (count[kind] = (count[kind] || 0) + 1) <= max;
      let delay = 0;
      for (const a of [...acts].sort((x, y) => x.time - y.time)) {
        const [head, base] = String(a.ref || '').split(' → ');
        const branch = a.branch || prHead.get(a.number) || null;
        switch (a.kind) {
          case 'pr-merge':
            if (room('arc', 4)) this.later((delay += 200), () => this.mergeArc(head, base || a.branch));
            break;
          case 'pr-open':
            if (room('beacon', 4)) this.later((delay += 150), () => this.beacon(a.branch || head));
            break;
          case 'release':
            if (now - (this.lastFireworks ?? -1e9) > 15000) {
              this.lastFireworks = now;
              this.later(delay, () => this.fireworks());
            }
            break;
          case 'star':
          case 'fork':
            if (room('star', 2)) this.later((delay += 400), () => this.shootingStar(a.kind === 'fork'));
            break;
          case 'force':
            this.alarm(branch, this.sevCol.bad, false);
            break;
          case 'review-ok':
            this.alarm(branch, this.sevCol.good, true);
            break;
          case 'review-changes':
            this.alarm(branch, this.sevCol.warn, false);
            break;
          case 'branch-delete':
          case 'branch-delete-unmerged':
            if (room('puff', 6)) this.puff(a.branch);
            break;
        }
      }
    }

    later(ms, fn) {
      this.pending.push({ at: performance.now() + ms, fn });
    }

    /** Dónde está una rama: su commit cabeza (posición actual y final), o dónde se la vio por última
        vez si se acaba de borrar. */
    branchPos(name) {
      const h = name && this.heads.get(name);
      if (h && this.galaxy) return { pos: h.curV, toV: h.toV, color: h.liveColor || h.data.color }; // el núcleo de su galaxia
      if (h) {
        const node = this.nodes.get(h.data.sha);
        return { pos: node?.curV || h.curV, toV: node?.toV || h.toV, color: h.liveColor || h.data.color };
      }
      const g = name && this.goneHeads.get(name);
      return g ? { pos: g.pos, toV: g.pos, color: g.color } : null;
    }

    defaultHead() {
      for (const h of this.heads.values()) if (h.data.isDefault) return h.data.name;
      return null;
    }

    /** Lado de la pantalla donde está una rama, de -1 a 1: el sonido sale de ahí. */
    panOf(name) {
      const at = this.active && this.W ? this.branchPos(name) : null;
      if (!at) return 0;
      const p = this.tmpP.copy(at.pos).project(this.camera);
      return p.z > 1 ? 0 : clamp(p.x, -1, 1);
    }

    /** Una chispa suelta en una dirección al azar. */
    spark(v, col, size, life, speed, extra) {
      const a = Math.random() * Math.PI * 2;
      const y = Math.random() * 2 - 1;
      const r = Math.sqrt(1 - y * y) * speed;
      this.sparkList.push({ x: v.x, y: v.y, z: v.z, vx: Math.cos(a) * r, vy: y * speed, vz: Math.sin(a) * r, t: 0, life, size, col, ...extra });
    }

    /** PR fusionado: un cometa viaja en arco desde la rama del PR hasta su base y aterriza con una onda. */
    mergeArc(head, base) {
      const to = this.branchPos(base) || this.branchPos(this.defaultHead());
      if (!to) return;
      const from = this.branchPos(head);
      const B = to.toV.clone();
      let A;
      if (from) A = from.pos.clone();
      else {
        // la rama del PR no está en el grafo: el cometa llega desde fuera de la espiral
        const out = this.tmpA.set(B.x, B.y, 0);
        if (out.lengthSq() < 0.01) out.set(0, 1, 0);
        out.normalize().multiplyScalar(this.fxR * 0.9 + 3);
        A = B.clone().add(out).setZ(B.z - 8);
      }
      if (A.distanceTo(B) < 0.5) A.y += 3;
      // el arco se abre hacia afuera del tronco, más alto cuanto más lejos están los extremos
      const lift = this.galaxy ? this.tmpA.set(0, 1, 0) : this.tmpA.set((A.x + B.x) / 2, (A.y + B.y) / 2, 0);
      if (lift.lengthSq() < 0.01) lift.set(0, 1, 0);
      lift.normalize().multiplyScalar(3 + A.distanceTo(B) * 0.35);
      const curve = new THREE.CubicBezierCurve3(A, A.clone().add(lift), B.clone().add(lift), B);
      const col = this.col(from && from.color !== 'ghost' ? from.color : to.color).clone();
      const mesh = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 72, 0.12, 6, false),
        new THREE.ShaderMaterial({
          uniforms: { uColor: { value: col }, uHead: { value: 0 }, uOpacity: { value: 1 }, uPath: { value: this.dark ? 0.14 : 0.2 } },
          vertexShader: ARC_VS,
          fragmentShader: ARC_FS,
          transparent: true,
          depthWrite: false,
          blending: this.dark ? THREE.AdditiveBlending : THREE.NormalBlending,
        }),
      );
      this.gFx.add(mesh);
      const glow = col.clone().lerp(this.white, 0.5);
      const u = mesh.material.uniforms;
      const t0 = performance.now();
      const dur = 1400;
      let landed = false;
      this.fx.push({
        mesh,
        step: (now) => {
          const p = (now - t0) / dur;
          if (p < 1) {
            const e = 1 - (1 - clamp(p, 0, 1)) ** 2; // sale disparado y frena al aterrizar
            u.uHead.value = e;
            const c = curve.getPoint(e, this.tmpP);
            this.fxGlows.push({ x: c.x, y: c.y, z: c.z, col: glow, a: 1, size: 2.4 });
            if (Math.random() < 0.8) this.spark(c, glow, 0.5, 0.6, 0.6);
            return true;
          }
          if (!landed) {
            landed = true;
            this.burst(B, col);
            this.ripple(B, col, 1.7);
          }
          const q = (now - t0 - dur) / 700; // la estela entra en la base y se apaga
          u.uHead.value = 1 + q * 0.8;
          u.uPath.value = 0;
          u.uOpacity.value = Math.max(0, 1 - q);
          return q < 1;
        },
      });
    }

    /** PR abierto: un faro de luz se levanta sobre la rama y la sigue si se mueve. */
    beacon(name) {
      const at = this.branchPos(name);
      if (!at) return;
      const col = this.col(at.color).clone();
      const mesh = new THREE.Mesh(
        this.geo.beam,
        new THREE.ShaderMaterial({
          uniforms: { uColor: { value: col }, uOpacity: { value: 0 }, uTime: this.u.time },
          vertexShader: BEAM_VS,
          fragmentShader: BEAM_FS,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: this.dark ? THREE.AdditiveBlending : THREE.NormalBlending,
        }),
      );
      mesh.position.copy(at.pos);
      mesh.scale.set(1, 0.01, 1);
      this.gFx.add(mesh);
      this.ripple(at.pos, col);
      const top = col.clone().lerp(this.white, 0.4);
      const H = 7 + this.fxR * 0.3;
      const peak = this.dark ? 1 : 0.65;
      const t0 = performance.now();
      this.fx.push({
        mesh,
        step: (now) => {
          const s = (now - t0) / 1000;
          const here = this.branchPos(name);
          if (here) mesh.position.copy(here.pos);
          mesh.scale.y = H * easeOut(clamp(s / 0.6, 0, 1));
          const o = clamp(s / 0.25, 0, 1) * clamp((3.4 - s) / 0.9, 0, 1);
          mesh.material.uniforms.uOpacity.value = peak * o;
          this.fxGlows.push({ x: mesh.position.x, y: mesh.position.y + mesh.scale.y, z: mesh.position.z, col: top, a: 0.7 * o, size: 1.5 });
          return s < 3.4;
        },
      });
    }

    /** Release publicado: fuegos artificiales sobre la rama por defecto. */
    fireworks() {
      const at = this.branchPos(this.defaultHead());
      if (!at) return;
      const from = at.pos.clone();
      for (let i = 0; i < 4; i++) this.later(i * 420, () => this.rocket(from));
      this.flashAmt = 1;
    }

    rocket(from) {
      const a = Math.random() * Math.PI * 2;
      const out = 1.5 + Math.random() * 2;
      this.sparkList.push({
        x: from.x,
        y: from.y,
        z: from.z,
        vx: Math.cos(a) * out,
        vy: 10 + Math.random() * 4,
        vz: Math.sin(a) * out + 1.5,
        t: 0,
        life: 0.95 + Math.random() * 0.3,
        size: 0.6,
        col: this.warmWhite,
        g: 7,
        drag: 0.4,
        trail: 0.025,
        boom: true,
      });
    }

    /** El cohete estalla en una esfera de chispas de dos colores de la paleta, que caen y titilan. */
    explode(s) {
      const pick = () => this.col('c' + (1 + Math.floor(Math.random() * 8))).clone().lerp(this.white, this.dark ? 0.25 : 0);
      const cols = [pick(), pick()];
      for (let i = 0; i < 90; i++) {
        this.spark(s, cols[i % 2], 0.55 + Math.random() * 0.35, 1.3 + Math.random() * 0.7, 4.5 + Math.random() * 3.5, {
          g: 2.6,
          drag: 1.3,
          twinkle: Math.random() * 10,
        });
      }
      this.spark(s, this.warmWhite, 4, 0.35, 0); // el fogonazo del estallido
      this.flashAmt = Math.min(1, this.flashAmt + 0.4);
    }

    /** Estrella o fork nuevos: una estrella fugaz cruza el cielo, delante de la cámara. */
    shootingStar(fork) {
      const e = this.camera.matrixWorld.elements;
      const right = new THREE.Vector3(e[0], e[1], e[2]);
      const up = new THREE.Vector3(e[4], e[5], e[6]);
      const fwd = new THREE.Vector3(-e[8], -e[9], -e[10]);
      const D = 42;
      const side = Math.random() < 0.5 ? -1 : 1;
      const p = this.camera.position
        .clone()
        .addScaledVector(fwd, D)
        .addScaledVector(up, D * (0.22 + Math.random() * 0.12))
        .addScaledVector(right, -side * D * 0.7);
      const v = right.multiplyScalar(side * D * 1.1).addScaledVector(up, -D * 0.25);
      const col = fork ? this.col('c2').clone().lerp(this.white, 0.45) : this.warmWhite;
      this.sparkList.push({ x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, t: 0, life: 1.25, size: 1.1, col, drag: 0, trail: 0.01, trailLife: 0.55, env: 1 });
    }

    /** Rama borrada: se deshace en polvo de su color que sube despacio. */
    puff(name) {
      const at = this.branchPos(name);
      if (!at) return;
      const col = this.col(at.color);
      for (let i = 0; i < 28; i++) this.spark(at.pos, col, 0.3 + Math.random() * 0.25, 1.3 + Math.random() * 0.9, 0.6 + Math.random() * 1.6, { g: -0.5, drag: 1.1 });
    }

    /** Revisión o force-push: dos ondas del color del estado sobre la rama (y chispas si es una aprobación). */
    alarm(name, col, cheer) {
      const at = this.branchPos(name);
      if (!at) return;
      const pos = at.pos.clone();
      this.ripple(pos, col);
      this.later(180, () => this.ripple(pos, col, 0.7));
      if (cheer) {
        const c = col.clone().lerp(this.white, 0.4);
        for (let i = 0; i < 14; i++) this.spark(pos, c, 0.35, 0.8 + Math.random() * 0.4, 2.5 + Math.random() * 2, { g: -2 });
      }
    }

    stepFx(now, dt) {
      let changed = false;
      for (let i = this.pending.length - 1; i >= 0; i--) {
        const f = this.pending[i];
        if (now < f.at) continue;
        this.pending.splice(i, 1);
        if (now - f.at < 1000) f.fn(); // uno muy atrasado (la vista estuvo quieta) ya no viene a cuento
      }
      for (let i = this.fx.length - 1; i >= 0; i--) {
        const f = this.fx[i];
        if (!f.step(now)) {
          this.gFx.remove(f.mesh);
          if (f.mesh.geometry !== this.geo.beam) f.mesh.geometry.dispose();
          f.mesh.material.dispose();
          this.fx.splice(i, 1);
        }
        changed = true;
      }
      for (let i = this.ripples.length - 1; i >= 0; i--) {
        const r = this.ripples[i];
        const p = clamp((now - r.t0) / 1300, 0, 1);
        r.mesh.scale.setScalar((0.6 + 7 * easeOut(p)) * r.k * clamp(this.fxR / 8, 0.5, 1.2)); // proporcional al grafo
        r.mesh.material.opacity = (this.dark ? 0.85 : 0.55) * Math.pow(1 - p, 1.5);
        if (p >= 1) {
          this.gFx.remove(r.mesh);
          r.mesh.material.dispose();
          this.ripples.splice(i, 1);
        }
        changed = true;
      }
      if (this.sparkList.length || this.fxGlows.length || this.sparks.n) {
        const list = this.sparkList;
        this.sparks.begin(list.length + this.fxGlows.length);
        // hacia atrás: lo que se agrega en el cuadro (estelas, explosiones) se mueve desde el siguiente
        for (let i = list.length - 1; i >= 0; i--) {
          const s = list[i];
          s.t += dt;
          if (s.t >= s.life) {
            list[i] = list[list.length - 1]; // el orden no importa: se quita sin desplazar
            list.pop();
            if (s.boom) this.explode(s);
            continue;
          }
          const drag = Math.exp(-(s.drag ?? 2.8) * dt);
          if (s.g) s.vy -= s.g * dt;
          s.vx *= drag;
          s.vy *= drag;
          s.vz *= drag;
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.z += s.vz * dt;
          if (s.trail) {
            for (s.acc = (s.acc || 0) + dt; s.acc >= s.trail; s.acc -= s.trail)
              list.push({ x: s.x, y: s.y, z: s.z, vx: 0, vy: 0, vz: 0, t: 0, life: s.trailLife || 0.35, size: s.size * 0.55, col: s.col });
          }
          const q = 1 - s.t / s.life;
          let a = s.env ? Math.sin(Math.PI * (1 - q)) : q * q;
          if (s.twinkle) a *= 0.55 + 0.45 * Math.sin(s.t * 38 + s.twinkle);
          this.sparks.push(s.x, s.y, s.z, s.col, a, s.size * (0.6 + 0.4 * q), 0);
        }
        for (const g of this.fxGlows) this.sparks.push(g.x, g.y, g.z, g.col, g.a, g.size, 0);
        this.fxGlows.length = 0;
        if (list.length > 1600) list.splice(0, list.length - 1600);
        this.sparks.end();
        changed = true;
      }
      if (this.flashAmt > 0) {
        this.flashAmt = Math.max(0, this.flashAmt - dt * 1.4);
        changed = true;
      }
      this.nowLight.intensity = (this.dark ? 0.75 : 0.45) + this.flashAmt * 1.1;
      this.portal.material.uniforms.uFlash.value = this.flashAmt;
      return changed;
    }

    /** El anillo del presente avanza con suavidad cuando llegan commits. */
    stepPortal(dt) {
      const t = this.portalTarget;
      this.portal.visible = !!t;
      if (!t) return false;
      if (this.portalZ == null) (this.portalZ = t.z), (this.portalR = t.r);
      const dz = t.z - this.portalZ;
      const dr = t.r - this.portalR;
      const moving = Math.abs(dz) > 1e-3 || Math.abs(dr) > 1e-3;
      if (moving) {
        const k = this.motion ? 1 - Math.exp(-dt * 4) : 1;
        this.portalZ += dz * k;
        this.portalR += dr * k;
      }
      this.portal.position.set(0, 0, this.portalZ);
      this.portal.scale.setScalar(this.portalR);
      this.nowLight.position.set(this.portalR * 0.4, this.portalR * 0.7, this.portalZ + 4);
      return moving;
    }

    /** Antes del primer cuadro, estrena los programas de shaders de a pocos por cuadro (pendiente 25): cada lote de lo
        que se va a ver se dibuja solo, en un píxel, y el resto espera al cuadro siguiente. Compilar y estrenar un programa
        (el enlace y el primer dibujo, que sin GPU es lo más caro) se hacía todo en el primer cuadro, una tarea de más de
        medio segundo sin GPU; así se reparte en tareas cortas, y el cuadro que se ve sale igual. Devuelve true cuando ya
        no queda nada que estrenar. */
    warmUp() {
      const r = this.renderer;
      const cam = this.camera;
      const done = (this.warmed ||= new Set());
      const lote = [];
      const luces = [];
      this.scene.traverseVisible((o) => {
        if (o.isLight) return void luces.push(o);
        if (!o.material || !o.layers.test(cam.layers)) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        const k = mats.map((m) => m.uuid).join() + (o.isInstancedMesh ? (o.instanceColor ? '/ic' : '/i') : '') + (o.isSkinnedMesh ? '/s' : '');
        // la clave cuenta como estrenada aunque no se dibuje (fuera del encuadre) o aunque otra geometría con el mismo
        // material pida otro programa: ese se compila al dibujarlo, de una, como antes
        if (!done.has(k)) lote.push([k, o]);
      });
      // con un tope: si cada cuadro trajera materiales nuevos, el primer cuadro no llegaría nunca
      if (!lote.length || (this.warmF = (this.warmF || 0) + 1) > WARM_FRAMES) return true;
      const mask = cam.layers.mask;
      const sombras = r.shadowMap.needsUpdate;
      r.shadowMap.needsUpdate = false;
      r.setScissorTest(true);
      r.setScissor(0, 0, 1, 1);
      for (const l of luces) l.layers.enable(WARM_LAYER);
      cam.layers.set(WARM_LAYER);
      /* Cuánto se estrena en este cuadro: lo caro no se ve al dibujar (el navegador compila después, al entregar el
         cuadro), sino en cuánto tardó en llegar este cuadro desde el anterior. Si llegó rápido, el doble que la vez
         anterior; si no, uno solo. */
      const now = performance.now();
      this.warmN = this.warmAt && now - this.warmAt < WARM_MS ? Math.min(64, (this.warmN || 1) * 2) : 1;
      this.warmAt = now;
      let i = 0;
      // con el contexto perdido a mitad del estreno, compilar lanza (ver frame()): lo que queda espera al cuadro siguiente
      while (i < lote.length && i < this.warmN && !r.getContext().isContextLost()) {
        const [k, o] = lote[i++];
        done.add(k);
        o.layers.enable(WARM_LAYER);
        r.render(this.scene, cam);
        o.layers.disable(WARM_LAYER);
      }
      cam.layers.mask = mask;
      for (const l of luces) l.layers.disable(WARM_LAYER);
      r.setScissorTest(false);
      r.shadowMap.needsUpdate = sombras;
      return i >= lote.length;
    }

    beforeRender() {
      const c = this.controls;
      const free = this.flight?.on || this.ride; // la cámara va suelta: niebla y polvo la siguen a ella
      // la niebla acompaña al zoom: lo que miras queda nítido y la historia se pierde detrás
      const space = this.galaxy;
      // en el espacio, la niebla deja ver los commits de las galaxias vecinas; las lejanas son solo su disco
      const near = (free ? (space ? 20 : 14) : this.camera.position.distanceTo(c.target)) * 0.8 + (space ? 12 : 6);
      const far = near + (space ? 170 : 70 + this.radius * 2.5);
      this.scene.fog.near = near;
      this.scene.fog.far = far;
      this.u.fog.value.set(near, far);
      // en el espacio las aristas se apagan junto a la cámara (NEAR_FS): en el espacio abierto solo las que
      // pasan rozando; dentro de una galaxia, todas hasta donde se pierden en la niebla, así su brazo y la
      // maraña de puentes que la cruzan dejan ver sus estrellas y sus planetas. Para eso van con transparencia
      // y se dibujan antes que los planetas y los halos, que así quedan bien tapados por las que siguen enteras.
      const clear = space ? CLEAR_D + (far - CLEAR_D) * this.gx.within : 0;
      this.u.near.value.set(clear * 0.35, clear);
      this.lineMat.transparent = this.stubMat.transparent = space;
      for (const lot of this.edgeLots) if (lot.mesh) lot.mesh.renderOrder = space ? -1 : 0;
      this.stars.position.copy(this.camera.position);
      this.dust.visible = !space;
      this.gGround.visible = !space;
      this.gDays.visible = !space;
      if (this.world) {
        this.world.beforeRender();
        this.gGround.position.y = this.world.groundY + 0.12;
      }
      // el anillo del presente se desvanece cuando la cámara lo atraviesa o queda de canto
      if (this.portal.visible) {
        const cam = this.camera.position;
        const r = this.portalR;
        const near = Math.hypot(cam.x, cam.y, cam.z - this.portalZ) / r;
        const edgeOn = Math.abs(cam.z - this.portalZ) / Math.max(1e-3, Math.hypot(cam.x, cam.y, cam.z - this.portalZ));
        this.portal.material.uniforms.uOpacity.value = this.portalAlpha * portalFade(near, edgeOn, this.camera.fov);
      }
      const du = this.dust.material.uniforms;
      du.uZ0.value = (free ? this.camera.position.z - 25 : c.target.z) - 120;
      du.uR.value = this.radius;
    }

    /** Si los cuadros tardan de más con la cámara en movimiento, baja la resolución (nunca del piso del nivel: 1×, o
        0,75× en el bajo). */
    adapt(ft, now) {
      if (ft > 80 || this.dpr <= this.dprMin) return; // pestaña recién vuelta o ya al mínimo
      this.ftAvg = this.ftAvg ? this.ftAvg * 0.94 + ft * 0.06 : ft;
      if (this.ftAvg > 27 && now - (this.dprAt || 0) > 2500) {
        this.dprLimit = Math.max(this.dprMin, this.dpr - 0.25);
        this.dprAt = now;
        this.ftAvg = 0;
        this.resize();
      }
    }

    hover() {
      if (!this.mouse?.moved || this.interacting) return;
      this.mouse.moved = false;
      const hit = this.pickAny(this.mouse.x, this.mouse.y);
      const sha = hit?.sha || null;
      const file = hit?.file || null;
      this.canvas.style.cursor = hit ? 'pointer' : '';
      this.setHover(sha);
      this.gx?.setHover(file);
      if (!this.pinned && !this.pinFile) {
        if (sha && sha !== this.tipSha) this.showTip(sha, false);
        else if (file && file !== this.tipFile) this.showFileTip(file, false);
        else if (!hit && (this.tipSha || this.tipFile)) this.hideTip();
      }
    }

    /**
     * Etiquetas de rama: se proyectan todas (es solo cálculo), se ordenan por cercanía (la rama por
     * defecto primero) y se ubican mientras no se pisen, con una grilla para no comparar cada una
     * con todas. Con pocas ramas las tapadas se atenúan; con muchas se ocultan y hay un tope, así
     * miles de ramas no llenan la pantalla ni el DOM.
     */
    placeLabels() {
      const camPos = this.camera.position;
      const axis = this.tmpA;
      const space = this.galaxy;
      const reach = space ? Math.max(260, this.radius * 2.4) : Math.max(160, this.radius * 1.3); // en grafos enormes la cámara está más lejos
      const range = space ? Math.max(140, this.radius * 2) : Math.max(80, this.radius * 2);
      const z = this.labelScale();
      // candidatas de un pool: un objeto por rama que se reusa entre cuadros
      const pool = this.candPool || (this.candPool = []);
      const cand = this.cand || (this.cand = []);
      cand.length = 0;
      for (const it of this.heads.values()) {
        const dist = camPos.distanceTo(it.curV);
        const p = dist < reach ? this.project(it.curV) : null;
        if (p && p.x > -40 && p.x < this.W + 40 && p.y > -20 && p.y < this.H + 20) {
          const c = pool[cand.length] || (pool[cand.length] = { it: null, px: 0, py: 0, dist: 0, rr: 0, x: 0, y: 0, w: 0, h: 0 });
          c.it = it;
          c.px = p.x;
          c.py = p.y;
          c.dist = dist;
          cand.push(c);
        } else if (it.el) this.hideHead(it);
      }
      for (let i = cand.length; i < pool.length && pool[i].it; i++) pool[i].it = null; // no retener ramas que ya no están
      const hl = this.hlAmt ? this.hlChain : null;
      // la etiqueta de la rama resaltada se ubica primero: nunca queda tapada ni oculta
      cand.sort((a, b) => (b.it.data.chain === hl) - (a.it.data.chain === hl) || b.it.data.isDefault - a.it.data.isDefault || a.dist - b.dist);
      const crowd = cand.length > FADE_MAX;
      this.gridReset();
      // las esferas que se ven de más de OBSTACLE_PX de radio, a la grilla antes que las etiquetas: ningún nombre de rama cae
      // encima de un commit (tampoco del punto donde nace otra rama) ni de la punta de otra rama; la suya queda a su
      // lado (labelOffset). Se mide contra su cuadrado inscrito: el círculo entero dejaba poco lugar entre vecinas
      const px = this.u.px.value;
      for (const c of cand) c.rr = (NODE_R * HEAD_SCALE) / Math.max(1e-3, c.dist * px);
      if (!space) {
        const lim = (0.61 * HEAD_SCALE) / (OBSTACLE_PX * px); // más lejos que esto, ninguna esfera llega a ese radio
        for (const it of this.nodes.values()) {
          const dist = it.curV.distanceTo(camPos);
          if (dist > lim) continue;
          const rr = ((it.data.merge ? 0.61 : NODE_R) * (it.data.heads.length ? HEAD_SCALE : 1)) / Math.max(1e-3, dist * px);
          if (rr <= OBSTACLE_PX) continue; // con 3 px, de lejos las etiquetas rozaban commits diminutos
          const p = this.project(it.curV);
          if (!p) continue;
          const r = this.gridRect(p.x - rr * 0.7, p.y - rr * 0.7, rr * 1.4, rr * 1.4);
          // tapar una de pocos píxeles no oculta la etiqueta (solo la desvía): solo cuenta como esfera tapada una que se ve
          r.ball = rr > HIDE_PX;
          this.gridAdd(r);
        }
      }
      const fog = this.scene.fog;
      let shown = 0;
      for (const s of cand) {
        const it = s.it;
        if (shown >= this.maxLabels) {
          if (it.el) this.hideHead(it);
          continue;
        }
        // la etiqueta se aleja del tronco en pantalla, así las ramas vecinas no se pisan
        // (en el espacio, sobre el núcleo de su galaxia, un poco arriba a la derecha)
        const q = space ? null : this.project(axis.set(0, 0, it.curV.z));
        let dx = q ? s.px - q.x : 1;
        let dy = q ? s.py - q.y : -0.4;
        const len = Math.hypot(dx, dy);
        if (space) (dx = 0.62), (dy = -0.78);
        else if (len < 4) {
          // la rama por defecto, sobre el tronco: su etiqueta va más allá de la punta, siguiendo el tronco hacia el presente
          // (arriba a la derecha tapaba su último tramo)
          const back = this.project(axis.set(0, 0, it.curV.z - 6));
          const bl = back ? Math.hypot(s.px - back.x, s.py - back.y) : 0;
          if (bl > 4) (dx = (s.px - back.x) / bl), (dy = (s.py - back.y) / bl);
          else (dx = 0.7), (dy = -0.7);
        }
        else (dx /= len), (dy /= len);
        s.w = Math.ceil(it.w * z);
        s.h = Math.ceil(HEAD_H * z);
        // fuera de su propia esfera, por grande que se vea de cerca: lo justo para que la caja no toque su cuadrado, de
        // costado (si va de un lado) o por arriba o por abajo
        const off = labelOffset(dx, dy, s.rr, s.h, it.data.own ? 18 : 12);
        // primero hacia afuera del tronco; si ahí pisa algo, del otro lado, arriba y abajo, y después lo mismo algo más
        // lejos y más lejos todavía, antes de atenuarse (atenuada, parecía deshabilitada aunque no tuviera otra encima)
        let hit = true;
        for (let k = 0; k < LABEL_TRIES && hit; k++) {
          const sx = k & 1 ? -dx : dx;
          const sy = k & 2 ? -dy : dy;
          const o = k < 4 ? off : k < 8 ? off * 1.7 + 10 : off * 2.5 + 22;
          s.x = clamp(s.px + sx * o - (sx < -0.2 ? s.w : 0), 4, Math.max(4, this.W - s.w - 4));
          s.y = s.py + sy * o - s.h / 2;
          hit = this.gridHits(s);
          if (hit && k === LABEL_TRIES - 1) {
            // ninguno libre: queda en el primero, atenuada
            s.x = clamp(s.px + dx * off - (dx < -0.2 ? s.w : 0), 4, Math.max(4, this.W - s.w - 4));
            s.y = s.py + dy * off - s.h / 2;
          }
        }
        // se oculta si, sin lugar libre, quedaría encima de una esfera (atenuada sobre main parecía su nombre) o si su
        // punta ya se perdió en la bruma (nombraba algo que no se ve); la de la rama resaltada, nunca
        const lost = !space && labelLost(hit && this.gridHits(s, true), s.dist, fog.near, fog.far);
        if (lost && it.data.chain !== hl) {
          if (it.el) this.hideHead(it);
          continue;
        }
        if (hit && crowd) {
          if (it.el) this.hideHead(it);
          continue;
        }
        if (!hit) {
          this.gridAdd(s);
          shown++;
        }
        if (!it.el) this.makeHead(it);
        const fade = labelFade(s.dist, range);
        let op = hit ? fade * 0.22 : fade;
        if (it.tapada !== hit) it.el.classList.toggle('tapada', (it.tapada = hit));
        // con una rama resaltada, su etiqueta pasa al frente y las demás se apagan
        const lit = hl && it.data.chain === hl;
        if (hl) op = lit ? op + (1 - op) * this.hlAmt : op * (1 - 0.75 * this.hlAmt);
        this.setStyle(it, 'display', '');
        this.setStyle(it, 'transform', `translate(${Math.round(s.x)}px,${Math.round(s.y)}px)`);
        this.setStyle(it, 'opacity', op.toFixed(2));
        this.setStyle(it, 'zIndex', String(lit ? 1999 : hit ? 100 : Math.max(101, 1000 - Math.round(s.dist))));
      }
      // las puntas, a la grilla: las fechas y los mensajes de los commits tampoco caen encima de ellas
      for (const c of cand) if (c.rr > 3) this.gridAdd(this.gridRect(c.px - c.rr * 0.7, c.py - c.rr * 0.7, c.rr * 1.4, c.rr * 1.4));
      // fechas del eje: del presente al pasado, sin pisarse entre ellas ni a las etiquetas de rama. Cada una al pie de su
      // anillo, junto al llano (arriba quedaba sola en el cielo), y solo si su anillo se ve: el tramo que pasa junto a la
      // cámara se apaga, y una fecha sin su anillo no marca nada
      const top = this.tmpB;
      const ringR = this.dayR || this.radius;
      const days = space ? [] : this.daysByZ || (this.daysByZ = [...this.days.values()].sort((a, b) => b.mesh.position.z - a.mesh.position.z));
      for (const d of days) {
        top.set(0, -ringR - 0.7, d.mesh.position.z);
        const p = this.project(top);
        const dist = camPos.distanceTo(top);
        let vis = p && p.x > 0 && p.x < this.W - 40 && p.y > 4 && p.y < this.H - 24 && dist < reach * 0.75 && ringSeen(dist, Math.abs(top.z - camPos.z) / Math.max(1e-3, dist), ringR) > 0.5;
        if (vis) {
          const w = Math.ceil(d.w * z), h = Math.ceil(17 * z);
          const r = this.gridRect(p.x - w / 2, p.y, w, h);
          vis = !this.gridHits(r);
          if (vis) this.gridAdd(r);
          else this.nRects--; // no quedó en la grilla: el rectángulo vuelve al pool
        }
        this.setStyle(d, 'display', vis ? '' : 'none');
        if (vis) {
          this.setStyle(d, 'transform', `translate(${Math.round(p.x)}px,${Math.round(p.y)}px) translate(-50%,0)`);
          this.setStyle(d, 'opacity', labelFade(dist, range).toFixed(2));
        }
      }
      if (space) for (const d of this.days.values()) this.setStyle(d, 'display', 'none');
      this.placeNotes(hl);
      if (space) this.gx.placeLabels();
      if ((this.tipSha || this.tipFile) && !this.tip.hidden) this.placeTip();
    }

    /**
     * De cerca, cada commit muestra su mensaje (la primera línea) a su derecha: los más cercanos
     * primero, sin pisar las etiquetas ni a los demás y con un tope. Solo en el valle: en el
     * espacio los rótulos son de las galaxias y los planetas.
     */
    placeNotes(hl) {
      let n = 0;
      if (!this.galaxy && this.nodes.size) {
        const cam = this.camera.position;
        const near = [];
        for (const it of this.nodes.values()) {
          const d2 = it.curV.distanceToSquared(cam);
          if (d2 < NOTE_D * NOTE_D && it.sha !== this.tipSha) near.push({ it, d2 }); // el de la ficha ya lo dice
        }
        near.sort((a, b) => a.d2 - b.d2);
        const z = this.labelScale();
        const cols = this.columns;
        const px = this.H / (2 * Math.tan((this.camera.fov * Math.PI) / 360)); // píxeles por unidad, a distancia 1
        for (const { it, d2 } of near) {
          if (n >= MAX_NOTES) break;
          const p = this.project(it.curV);
          if (!p || p.x < 0 || p.y < 8 || p.y > this.H - 8) continue;
          const c = it.data.commit;
          if (it.noteOf !== c) {
            it.noteOf = c;
            it.note = U.truncate(U.firstLine(c?.message), 48);
            it.noteW = smallWidth(it.note);
            it.meta = null;
          }
          // con las columnas encendidas, debajo del mensaje va «SHA · Autor · fecha» (se arma una vez por commit, no por cuadro)
          if (cols && it.meta == null) {
            const parts = GB.search.columnParts(c, U.fmtDate, tr('author.unknown'));
            parts[1] = U.truncate(parts[1], 24); // el recorte cae en el autor: el SHA y la fecha se leen enteros
            it.metaParts = parts;
            it.meta = parts.filter(Boolean).join(' · ');
            it.metaW = smallWidth(it.meta);
          }
          const meta = cols ? it.meta : '';
          if (!it.note && !meta) continue;
          const dist = Math.sqrt(d2);
          const r = (NODE_R * (it.data.heads.length ? HEAD_SCALE : 1) * px) / dist; // radio del commit en pantalla
          const h = Math.ceil((it.note && meta ? 31 : 17) * z);
          const s = this.gridRect(p.x + r + 6, p.y - h / 2, Math.ceil(Math.max(it.note ? it.noteW : 0, meta ? it.metaW : 0) * z), h);
          if (s.x + s.w > this.W - 4 || this.gridHits(s)) {
            this.nRects--; // no quedó en la grilla: el rectángulo vuelve al pool
            continue;
          }
          this.gridAdd(s);
          const note = this.notes[n] || (this.notes[n] = this.makeNote());
          n++;
          if (note.text !== it.note) note.msg.textContent = note.text = it.note;
          if (note.metaText !== meta) {
            note.metaText = meta;
            note.meta.hidden = !meta;
            // cada parte en su <bdi> (ya creado: aquí solo cambia el texto) y su « · » delante si hay algo antes
            let before = false;
            for (let i = 0; meta && i < 3; i++) {
              const part = it.metaParts[i];
              note.parts[i].textContent = part;
              note.parts[i].hidden = !part;
              if (i) note.seps[i - 1].hidden = !part || !before;
              if (part) before = true;
            }
          }
          // aparece al acercarse; con otra rama resaltada, se apaga como ella
          let op = clamp((NOTE_D - dist) / (NOTE_D * 0.25), 0, 1);
          if (hl && it.data.chain !== hl) op *= 1 - 0.8 * this.hlAmt;
          this.setStyle(note, 'display', '');
          this.setStyle(note, 'transform', `translate(${Math.round(s.x)}px,${Math.round(s.y)}px)`);
          this.setStyle(note, 'opacity', op.toFixed(2));
        }
      }
      for (let i = n; i < this.notes.length; i++) this.setStyle(this.notes[i], 'display', 'none');
    }

    makeNote() {
      const el = document.createElement('span');
      el.className = 'g3-note';
      el.setAttribute('aria-hidden', 'true'); // la ficha del commit dice lo mismo, y más
      const msg = el.appendChild(document.createElement('span'));
      const meta = el.appendChild(document.createElement('span'));
      meta.className = 'g3-meta';
      meta.dir = 'ltr'; // «SHA · Autor · fecha» en ese orden también en árabe o hebreo, como en el 2D
      meta.hidden = true;
      // las tres partes, cada una en su <bdi> (una fecha en árabe o un autor en hebreo no desordenan a sus vecinas),
      // se crean una vez: por cuadro solo cambia su texto
      const parts = [], seps = [];
      for (let i = 0; i < 3; i++) {
        if (i) (seps.push(meta.appendChild(document.createElement('span'))), (seps[i - 1].textContent = ' · '));
        parts.push(meta.appendChild(document.createElement('bdi')));
      }
      this.labelLayer.appendChild(el);
      return { el, msg, meta, parts, seps, text: null, metaText: '', st: {} };
    }

    /** Interruptor de las columnas de SHA, autor y fecha (el mismo del 2D): cada commit cercano las lleva bajo su mensaje. */
    setColumns(on) {
      this.columns = !!on;
      this.needsRender = true;
    }

    /** Escribe un estilo solo si cambió: decenas de etiquetas por cuadro sin trabajo de más. */
    setStyle(it, prop, value) {
      const cache = it.st || (it.st = {});
      if (cache[prop] === value) return;
      cache[prop] = value;
      it.el.style[prop] = value;
    }

    /** Una etiqueta que se va (la cámara se movió, no cabe, su rama se borró) y tenía el foco se lo deja al grafo: con
        `display: none` caía a `<body>` y el siguiente Tab empezaba la página de nuevo (WCAG 2.4.3). */
    keepFocus(el) {
      if (el === document.activeElement) this.wrap.focus({ preventScroll: true });
    }

    hideHead(it) {
      if (it.st?.display !== 'none') this.keepFocus(it.el);
      this.setStyle(it, 'display', 'none');
    }

    clear() {
      this.cmpMarks = null;
      this.ag = null;
      for (const it of this.heads.values()) {
        if (!it.el) continue;
        this.keepFocus(it.el);
        it.el.remove();
      }
      for (const d of this.days.values()) (this.gDays.remove(d.mesh), d.el.remove());
      for (const r of this.ripples) (this.gFx.remove(r.mesh), r.mesh.material.dispose());
      for (const m of [this.nodes, this.edges, this.heads, this.pointers, this.days]) m.clear();
      this.daysByZ = null;
      for (const f of this.fx) {
        this.gFx.remove(f.mesh);
        if (f.mesh.geometry !== this.geo.beam) f.mesh.geometry.dispose();
        f.mesh.material.dispose();
      }
      this.fx = [];
      this.fxGlows = [];
      this.goneHeads.clear();
      this.ripples = [];
      this.sparkList = [];
      this.pending = [];
      this.dying = [];
      this.layout = null;
      this.maxX = 0;
      this.placed = false;
      this.fly = null;
      this.hoverSha = null;
      this.hlHover = this.hlFocus = this.hlPin = this.hlChain = null;
      this.hlAmt = 0;
      this.portalTarget = null;
      this.portalZ = null;
      this.nodeAnim = this.edgeAnim = false;
      this.flight?.exit();
      this.director?.reset();
      this.setFade(false);
      this.ride = null;
      this.world?.clear();
      this.gx?.clear();
      this.controls.enabled = true;
      this.unpin();
      this.following = true;
      this.opts.onFollowChange?.(true);
      this.dirtyNodes = this.dirtyEdges = true;
      this.needsRender = true;
    }
  }

  Graph3D.Instances = Instances; // los usa galaxy.js para sus planetas
  Graph3D.VIEW = VIEW;
  Graph3D.TRUNK_K = TRUNK_K;
  Graph3D.horizonY = horizonY;
  Graph3D.portalFade = portalFade;
  Graph3D.labelOffset = labelOffset;
  Graph3D.headWidth = headWidth;
  Graph3D.ringSeen = ringSeen;
  Graph3D.labelLost = labelLost;
  Graph3D.labelFade = labelFade;
  Graph3D.LABEL_TRIES = LABEL_TRIES;
  Graph3D.pxAt = pxAt;
  Graph3D.MIN_PX = MIN_PX;
  Graph3D.NODE_GLOW_DARK = NODE_GLOW_DARK;
  Graph3D.LINE_GLOW_DARK = LINE_GLOW_DARK;
  Graph3D.FAR_GLOW_DARK = FAR_GLOW_DARK;
  Graph3D.EDGE_DARK = EDGE_DARK;
  Graph3D.OBSTACLE_PX = OBSTACLE_PX;
  Graph3D.HIDE_PX = HIDE_PX;
  Graph3D.COMMIT_HALO = COMMIT_HALO;
  Graph3D.GlowLayer = GlowLayer;
  GB.Graph3D = Graph3D;
})(window.GB);
