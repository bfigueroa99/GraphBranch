// Trabajo por cuadro: nada que fuerce maquetación o cree formateadores en el camino caliente.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (f) => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');

test('placeTip no lee offsetWidth/offsetHeight en cada cuadro (2D y 3D)', () => {
  for (const f of ['graph.js', 'graph3d.js']) {
    const s = src(f);
    const cuerpo = s.slice(s.indexOf('placeTip() {'), s.indexOf('hideTip() {'));
    assert.match(cuerpo, /tipBox/, `${f}: placeTip usa el tamaño en caché`);
    const lecturas = cuerpo.match(/offset(Width|Height)/g) || [];
    assert.equal(lecturas.length, 2, `${f}: solo se mide al llenar la caché`);
    assert.match(cuerpo, /if \(!this\.tipBox \|\| this\.tipBox\.W !== this\.W\)/, `${f}: la caché se invalida con el ancho`);
  }
});

test('Replay reutiliza el formateador de fecha de i18n en vez de crear uno por cuadro', () => {
  const s = src('replay.js');
  const cuerpo = s.slice(s.indexOf('renderClock() {'), s.indexOf('renderClock() {') + 700);
  assert.doesNotMatch(cuerpo, /new Intl\./);
  assert.match(cuerpo, /i18n\.fmtDayLong/);
  assert.match(src('i18n.js'), /fmtDayLong,/);
});

test('las aristas del 3D usan materiales Lambert: el programa PBR compilaba ~170 ms cada uno sin GPU', () => {
  const s = src('graph3d.js');
  assert.match(s, /this\.lineMat = new THREE\.MeshLambertMaterial\(/);
  assert.match(s, /this\.ghostMat = new THREE\.MeshLambertMaterial\(/);
  assert.match(s, /this\.nodeMat = new THREE\.MeshStandardMaterial\(/, 'los commits conservan el brillo de vidrio');
});

test('placeLabels no ordena las fechas del eje en cada cuadro: el orden se guarda y se invalida al sincronizarlas', () => {
  const s = src('graph3d.js');
  const cuerpo = s.slice(s.indexOf('placeLabels() {'), s.indexOf('placeNotes(hl) {'));
  assert.doesNotMatch(cuerpo, /\? \[\] : \[\.\.\.this\.days/, 'el sort de las fechas no corre por cuadro');
  assert.match(cuerpo, /\? \[\] : this\.daysByZ \|\| \(this\.daysByZ = /);
  assert.match(s, /this\.daysByZ = null; \/\/ el orden de las fechas/, 'se invalida cuando cambian las fechas');
});

test('placeLabels no deja basura por cuadro: project() reusa su punto y la grilla, las candidatas y los rectángulos van en pools', () => {
  const s = src('graph3d.js');
  const ini = s.indexOf('    project(v) {');
  const project = s.slice(ini, s.indexOf('\n    }\n', ini));
  assert.doesNotMatch(project, /return \{ x:/, 'project() no crea un objeto por llamada');
  assert.match(project, /this\.projOut \|\| \(this\.projOut = /);
  const cuerpo = s.slice(s.indexOf('placeLabels() {'), s.indexOf('makeNote() {'));
  assert.doesNotMatch(cuerpo, /new Map\(\)/, 'la grilla no se crea en cada cuadro');
  assert.doesNotMatch(cuerpo, /const (cells|hits) = /, 'sin cierres nuevos por cuadro');
  assert.doesNotMatch(cuerpo, /cand\.push\(\{/, 'las candidatas salen del pool');
  assert.doesNotMatch(cuerpo, /const [rs] = \{ /, 'los rectángulos de fechas y notas salen del pool');
  assert.match(cuerpo, /this\.gridReset\(\)/);
  // indicio, no garantía: el contrato de no retener el punto lo dice el JSDoc de project() y se revisó a mano
  for (const f of ['graph3d.js', 'galaxy.js']) assert.doesNotMatch(src(f), /\.push\(\s*(p|q)\s*\)/, `${f}: nadie apila el punto compartido de project()`);
});

// El cuerpo de un método de graph3d.js, de su firma al cierre a cuatro espacios.
const metodo3d = (s, m) => {
  const ini = s.search(new RegExp(`\\n    ${m}\\([^)]*\\) \\{`));
  assert.ok(ini >= 0, `${m} existe`);
  return s.slice(ini, s.indexOf('\n    }\n', ini));
};

for (const m of ['writeAgents', 'writeNodes', 'writeEdges', 'stub', 'laneCurve']) {
  test(`${m} no asigna memoria en cada cuadro`, () => {
    const cuerpo = metodo3d(src('graph3d.js'), m);
    assert.doesNotMatch(cuerpo, /new (Map|Set|Array)\(/);
    assert.doesNotMatch(cuerpo, /\([^)]*\) =>/, 'sin cierres nuevos por cuadro');
    assert.doesNotMatch(cuerpo, /(\|\||\?\?|=) \[\]/, 'sin arreglos nuevos: la lista vacía es EMPTY, una sola');
    assert.doesNotMatch(cuerpo, /= \{ \w+:/, 'sin objetos nuevos: el conteo de writeEdges es de la instancia');
    if (m === 'laneCurve') {
      // un solo new Float32Array, y solo para agrandar el búfer de la arista
      assert.equal((cuerpo.match(/new Float32Array\(/g) || []).length, 1);
      assert.match(cuerpo, /if \([^\n]*\.length < [^\n]*\) [^\n]*= new Float32Array\(/);
    } else assert.doesNotMatch(cuerpo, /new Float32Array\(/);
  });
}

test('el 3D estrena sus programas de shaders de a pocos antes del primer cuadro, y el cuadro que se ve no cambia (pendiente 25)', () => {
  const s = src('graph3d.js');
  // el primer cuadro espera a que warmUp diga que no queda nada que estrenar
  assert.match(metodo3d(s, 'frame'), /this\.beforeRender\(\);\n\s+if \(!this\.drawn && !this\.warmUp\(\)\) return;/);
  // fuera de la vista también: el estreno lleva varios cuadros y el lienzo puede salir de la vista en el medio (celular-320-3d)
  assert.match(metodo3d(s, 'frame'), /\(!this\.onScreen && this\.drawn\)/);
  const cuerpo = metodo3d(s, 'warmUp').replace(/^[^{]*\{/, '');
  const warmUp = new Function('WARM_LAYER', 'WARM_MS', 'WARM_FRAMES', 'performance', cuerpo);
  // capas como las de three: una máscara de bits
  const capas = () => ({ mask: 1, test(o) { return (this.mask & o.mask) !== 0; }, set(n) { this.mask = 1 << n; }, enable(n) { this.mask |= 1 << n; }, disable(n) { this.mask &= ~(1 << n); } });
  const obj = (mat, extra = {}) => ({ material: mat, layers: capas(), ...extra });
  const A = { uuid: 'a' };
  const B = { uuid: 'b' };
  const C = { uuid: 'c' };
  const luz = { isLight: true, layers: capas() };
  // dos objetos con el mismo material comparten programa; uno instanciado, no
  const objs = [luz, obj(A), obj(A), obj(A, { isInstancedMesh: true }), obj(B), obj(C), { layers: capas() }];
  const dibujos = [];
  const estado = [];
  const gl = { lost: false, isContextLost() { return this.lost; } };
  const renderer = {
    getContext: () => gl,
    shadowMap: { needsUpdate: true },
    setScissorTest(on) { estado.push(['tijera', on]); },
    setScissor(...a) { estado.push(['recorte', ...a]); },
    render(_scene, cam) {
      assert.equal(renderer.shadowMap.needsUpdate, false, 'el estreno no gasta la sombra pendiente');
      assert.ok(luz.layers.test(cam.layers), 'las luces entran: el programa es el mismo que el del cuadro de verdad');
      dibujos.push(objs.filter((o) => o.material && o.layers.test(cam.layers)).map((o) => o.material.uuid + (o.isInstancedMesh ? 'i' : '')));
    },
  };
  const camera = { layers: capas() };
  let reloj = 0;
  const g = { renderer, camera, scene: { traverseVisible: (f) => objs.forEach(f) } };
  const paso = () => warmUp.call(g, 31, 40, 60, { now: () => reloj });
  assert.equal(paso(), false, 'primer cuadro: uno solo');
  reloj += 100; // el cuadro tardó: otra vez uno
  assert.equal(paso(), false);
  reloj += 16; // llegó rápido: el doble
  assert.equal(paso(), true, 'el tercero estrena los dos que quedaban');
  assert.deepEqual(dibujos, [['a'], ['ai'], ['b'], ['c']], 'cada programa una vez, de a uno por dibujo');
  assert.equal(paso(), true, 'sin nada que estrenar no dibuja');
  assert.equal(dibujos.length, 4);
  assert.equal(camera.layers.mask, 1, 'la cámara vuelve a sus capas');
  assert.ok(objs.every((o) => o.layers.mask === 1), 'los objetos y las luces vuelven a las suyas');
  assert.equal(renderer.shadowMap.needsUpdate, true, 'la sombra pendiente sigue pendiente');
  assert.deepEqual(estado.slice(0, 2), [['tijera', true], ['recorte', 0, 0, 1, 1]], 'se dibuja en un píxel');
  assert.deepEqual(estado.at(-1), ['tijera', false]);
  // con un tope de cuadros: si cada cuadro trae más materiales nuevos de los que estrena, al pasarlo se dibuja igual
  const g2 = { renderer, camera, warmF: 0, scene: { traverseVisible: (f) => [luz, obj({ uuid: `m${Math.random()}` }), obj({ uuid: `n${Math.random()}` })].forEach(f) } };
  let n = 0;
  while (!warmUp.call(g2, 31, 40, 60, { now: () => (reloj += 100) }) && n < 1000) n++;
  assert.equal(n, 60, 'sesenta cuadros de estreno y el primero se dibuja');
  // con el contexto perdido no se estrena nada (compilar lanzaría) y queda para el cuadro siguiente
  gl.lost = true;
  const antes = dibujos.length;
  const g3 = { renderer, camera, scene: { traverseVisible: (f) => [luz, obj({ uuid: 'z' })].forEach(f) } };
  assert.equal(warmUp.call(g3, 31, 40, 60, { now: () => 0 }), false);
  assert.equal(dibujos.length, antes);
  assert.equal(g3.warmed.size, 0, 'la clave no cuenta como estrenada');
});

test('las listas de archivos de las galaxias se sueltan por cuántos archivos traen, no solo por cuántas son', () => {
  const s = src('galaxy.js');
  const ini = s.indexOf('  const CACHE_KEYS');
  const trim = new Function(`${s.slice(ini, s.indexOf('\n  }\n', ini) + 4)}\nreturn trimFiles;`)();
  const lista = (n) => ({ state: 'ok', data: { files: Array(n) } });
  // un repo de 60 000 archivos con un push cada tanto: sin el tope quedarían los cinco árboles enteros
  const cache = new Map([['main@1', lista(60000)], ['x@1', { state: 'loading' }], ['main@2', lista(60000)], ['f@1', lista(3)], ['main@3', lista(60000)], ['main@4', lista(60000)]]);
  trim(cache, 'main@4');
  assert.deepEqual([...cache.keys()], ['x@1', 'f@1', 'main@3', 'main@4']);
  const solo = new Map([['main@1', lista(900000)]]);
  trim(solo, 'main@1');
  assert.equal(solo.size, 1, 'la que se mira no se suelta aunque sola pase del tope');
  const muchas = new Map(Array.from({ length: 305 }, (_, i) => [`r${i}`, lista(1)]));
  trim(muchas, 'r0');
  assert.equal(muchas.size, 300);
  assert.ok(muchas.has('r0') && !muchas.has('r5') && muchas.has('r6'));
});

test('mirar una carpeta local lanza dos procesos de git por sondeo (uno sin tags), y la rama por defecto sale igual', async () => {
  const { default: cp } = await import('node:child_process');
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { createRequire } = await import('node:module');
  const { tmpdir } = await import('node:os');
  const real = cp.execFile;
  let ran = 0;
  cp.execFile = (...a) => (ran++, real(...a)); // git.js lo toma al cargarse
  const dir = mkdtempSync(`${tmpdir()}/gb-sondeo-`);
  try {
    const local = createRequire(import.meta.url)('../electron/git.js');
    const git = (...a) => cp.execFileSync('git', ['-c', 'user.name=Ana', '-c', 'user.email=ana@example.com', ...a], { cwd: dir, stdio: 'pipe' });
    git('init', '-q', '-b', 'trabajo');
    git('commit', '-q', '--allow-empty', '-m', 'uno');
    git('branch', 'principal');
    const { id } = await local.allow(dir);
    assert.equal((await local.branches(id)).defaultBranch, 'trabajo', 'sin remoto, la que tiene la carpeta');
    git('update-ref', 'refs/remotes/origin/principal', 'HEAD');
    git('symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/principal');
    ran = 0;
    const info = await local.branches(id);
    assert.equal(ran, 2);
    assert.equal(info.defaultBranch, 'principal', 'con remoto, la suya');
    assert.match(info.gitDir, /\.git$/);
    ran = 0;
    await local.branches(id, false);
    assert.equal(ran, 1);
    // el remoto renombró la suya y aquí queda la local: git calla una referencia que apunta a nada, y sigue siendo la misma
    git('update-ref', '-d', 'refs/remotes/origin/principal');
    assert.equal((await local.branches(id, false)).defaultBranch, 'principal');
  } finally {
    cp.execFile = real;
    rmSync(dir, { recursive: true, force: true });
  }
});
