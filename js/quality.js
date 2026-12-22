/* GraphBranch — los niveles de calidad del 3D. Lógica pura (sin DOM ni `navigator`): quien llama pasa `deviceMemory` y
   `coarse`. Sirve para que un teléfono no se cuelgue: si la carga anterior no terminó, se arranca un nivel más abajo.
   Scripts clásicos. */
window.GB = window.GB || {};

(function (GB) {
  'use strict';

  const LEVELS = ['high', 'medium', 'low', '2d'];

  const TABLE = {
    high: { antialias: true, dprMax: 2, dprMin: 1, stars: 1600, dust: 1400, clouds: 70, terrainSegs: 150, maxLabels: 160 },
    medium: { antialias: false, dprMax: 1.5, dprMin: 1, stars: 800, dust: 600, clouds: 36, terrainSegs: 100, maxLabels: 100 },
    low: { antialias: false, dprMax: 1, dprMin: 0.75, stars: 300, dust: 0, clouds: 12, terrainSegs: 64, maxLabels: 60 },
  };

  const valid = (l) => typeof l === 'string' && LEVELS.includes(l);

  /* Una copia, para que nadie cambie la tabla. `2d` no arma el 3D: no tiene parámetros. */
  function params(level) {
    return Object.prototype.hasOwnProperty.call(TABLE, level) ? { ...TABLE[level] } : null;
  }

  /* El nivel de abajo; `2d` es el piso. */
  function lower(level) {
    const i = LEVELS.indexOf(level);
    return LEVELS[Math.min(i < 0 ? 0 : i + 1, LEVELS.length - 1)];
  }

  /* Pedido > recordado > por equipo; y si la carga anterior no terminó (`loading`), un nivel más abajo de ese. */
  function pick({ asked, saved, loading, deviceMemory, coarse } = {}) {
    if (valid(asked)) return asked;
    if (valid(loading)) return lower(loading);
    if (valid(saved)) return saved;
    if (typeof deviceMemory === 'number' && deviceMemory <= 2) return 'low';
    return coarse ? 'medium' : 'high';
  }

  /* ¿Dibuja WebGL el procesador, sin tarjeta gráfica? `renderer`: el nombre que da el contexto. Los nombres de los
     rasterizadores por software de Chrome (SwiftShader), de Mesa en Linux (llvmpipe, softpipe) y de Windows (WARP). */
  const software = (renderer) => /swiftshader|llvmpipe|softpipe|microsoft basic render|software rasterizer/i.test(String(renderer || ''));

  GB.quality = { LEVELS: LEVELS.slice(), params, lower, pick, software };
})(window.GB);
