// La vista 3D (js/graph3d.js) a medias, en un contexto aislado y sin Three.js: solo los métodos que se prueban, con lotes
// falsos que anotan lo que reciben. Las pruebas de rendimiento.test.mjs miran el texto de estos métodos; estas los corren.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

/** js/graph3d.js en un contexto aislado, con lo mínimo que pide al cargarse. */
function loadGraph3D() {
  const GB = { U: {}, i18n: { t: (k) => k } };
  const ctx = vm.createContext({ window: { GB }, Math, performance, requestAnimationFrame: () => 1 });
  vm.runInContext(readFileSync(new URL('../js/graph3d.js', import.meta.url), 'utf8'), ctx, { filename: 'graph3d.js' });
  return GB.Graph3D;
}
const Graph3D = loadGraph3D();

/** Un lote instanciado falso: anota los tramos y los puntos de cada cuadro. */
function lote() {
  return {
    n: 0,
    segs: [],
    pts: [],
    begin() {
      this.n = 0;
      this.segs = [];
      this.pts = [];
    },
    segment(...a) {
      this.segs.push(a);
      this.n++;
    },
    point(...a) {
      this.pts.push(a);
      this.n++;
    },
    end() {},
  };
}

const vec = (x, y, z) => ({ x, y, z, distanceTo: (o) => Math.hypot(o.x - x, o.y - y, o.z - z) });
const commit = (x, y, z, chain = 'b:main') => ({ curV: vec(x, y, z), data: { heads: [], merge: false, chain } });

/** Un 3D a medias con las marcas de agentes: un arco de b a c y dos insignias de PR sobre c. */
function conAgentes() {
  const g = Object.create(Graph3D.prototype);
  Object.assign(g, {
    ag: {
      arcs: [{ a: 'b', b: 'c', slot: 1, n: 2, from: 'ana', to: 'bot' }],
      pins: [
        { at: 'c', slot: 1, agent: true, from: 'bot', to: 'ana' },
        { at: 'c', slot: 2, agent: false, from: 'ana', to: 'bot' },
      ],
    },
    nodes: new Map([
      ['b', commit(0, 0, 0)],
      ['c', commit(3, 0, 2)],
    ]),
    iAgArc: lote(),
    iAgHead: lote(),
    iAgPin: lote(),
    iAgPinP: lote(),
    iAgBox: { n: 2 },
    // lo que el constructor deja para writeAgents (sin Three.js no se puede construir)
    agRow: new Map(),
    agAt: new Map(),
    wrap: { dataset: {} },
    hlAmt: 0,
    hlChain: null,
    agFocus: null,
    galaxy: false,
    ctx: null,
    agTint: (slot) => ({ slot }),
  });
  return g;
}

test('writeAgents con un arco y dos insignias de PR sobre el mismo commit: no lanza y las apila', () => {
  const g = conAgentes();
  for (let cuadro = 0; cuadro < 3; cuadro++) {
    assert.doesNotThrow(() => g.writeAgents(), `cuadro ${cuadro}`);
    // «arcos insignias cubos», lo que mira el smoke
    assert.equal(g.wrap.dataset.agents, '1 2 2', `cuadro ${cuadro}`);
    assert.equal(g.iAgHead.n, 1, 'la punta del arco');
    assert.equal(g.iAgPin.pts.length, 1, 'la insignia de un agente');
    assert.equal(g.iAgPinP.pts.length, 1, 'la de una persona');
    // las dos sobre c (z = 2), una a cada lado: el conteo por commit se vacía en cada cuadro, no se acumula
    assert.deepEqual([g.iAgPin.pts[0][2], g.iAgPinP.pts[0][2]], [1.6, 2.4], `cuadro ${cuadro}`);
  }
});

test('writeAgents sin marcas de agentes no lanza y borra lo que decía el lienzo', () => {
  const g = conAgentes();
  g.writeAgents();
  g.ag = null;
  assert.doesNotThrow(() => g.writeAgents());
  assert.equal(g.wrap.dataset.agents, undefined);
  assert.equal(g.iAgArc.n + g.iAgHead.n + g.iAgPin.n + g.iAgPinP.n, 0);
});

/** Un 3D a medias para frame(): lo que corre en cada cuadro, con un renderer falso cuyo contexto se puede perder. */
function paraCuadros() {
  const gl = { lost: false, isContextLost() {
    return this.lost;
  } };
  const log = { renders: 0, first: 0 };
  const g = Object.create(Graph3D.prototype);
  Object.assign(g, {
    active: true, W: 800, onScreen: true, motion: false, hold: false, u: { time: { value: 0 } },
    needsRender: true, nodes: new Map(), lastNow: 0, lastRender: 0, prevFull: false, drawn: false,
    opts: { onFirstFrame: () => log.first++ },
    canvas: {},
    renderer: { getContext: () => gl, render: () => log.renders++ },
    // una escena sin nada que estrenar: warmUp (pendiente 25) deja pasar el primer cuadro enseguida
    scene: { traverseVisible() {} }, camera: { layers: { mask: 1 } },
    world: null, gx: null, flight: null,
    stepCamera: () => false, stepScene: () => false, beforeRender() {}, placeLabels() {}, adapt() {}, hover() {},
  });
  g.frame = g.frame.bind(g);
  return { g, gl, log };
}

test('con el contexto de WebGL perdido no se dibuja: three se entera recién con el evento, y compilar un material en el medio lanza', () => {
  const { g, gl, log } = paraCuadros();
  g.frame(1000);
  assert.deepEqual([log.renders, log.first], [1, 1], 'con el contexto vivo dibuja y avisa el primer cuadro');
  // loseContext() (o la GPU que se cae) deja el contexto perdido ya, pero webglcontextlost llega en otra tarea: un cuadro en
  // el medio que estrena un material (los commits que acaban de llegar) haría compilar a three, y getProgramInfoLog da null
  gl.lost = true;
  g.needsRender = true;
  g.frame(1100);
  assert.equal(log.renders, 1, 'no dibuja con el contexto perdido');
  assert.equal(g.renderNow(), g.canvas, 'renderNow devuelve el lienzo sin dibujar');
  assert.equal(log.renders, 1);
});

test('el primer cuadro con el contexto perdido no cuenta como dibujado', () => {
  const { g, gl, log } = paraCuadros();
  gl.lost = true;
  g.frame(1000);
  assert.deepEqual([log.renders, log.first, g.drawn], [0, 0, false]);
});
