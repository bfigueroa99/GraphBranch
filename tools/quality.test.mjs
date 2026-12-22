import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ctx = vm.createContext({ console });
ctx.window = ctx;
vm.runInContext(readFileSync(join(root, 'js', 'quality.js'), 'utf8'), ctx);
const Q = ctx.GB.quality;

test('params tiene los valores de la tabla', () => {
  assert.deepEqual({ ...Q.params('high') }, { antialias: true, dprMax: 2, dprMin: 1, stars: 1600, dust: 1400, clouds: 70, terrainSegs: 150, maxLabels: 160 });
  assert.deepEqual({ ...Q.params('medium') }, { antialias: false, dprMax: 1.5, dprMin: 1, stars: 800, dust: 600, clouds: 36, terrainSegs: 100, maxLabels: 100 });
  assert.deepEqual({ ...Q.params('low') }, { antialias: false, dprMax: 1, dprMin: 0.75, stars: 300, dust: 0, clouds: 12, terrainSegs: 64, maxLabels: 60 });
  assert.equal(Q.params('2d'), null);
});
test('pick: pedido > recordado > equipo, y una carga que no terminó baja uno', () => {
  assert.equal(Q.pick({ asked: 'low', saved: 'high' }), 'low');
  assert.equal(Q.pick({ saved: 'medium' }), 'medium');
  assert.equal(Q.pick({ deviceMemory: 2 }), 'low');
  assert.equal(Q.pick({ deviceMemory: 8, coarse: true }), 'medium');
  assert.equal(Q.pick({ deviceMemory: 8 }), 'high');
  assert.equal(Q.pick({ loading: 'high' }), 'medium');
  assert.equal(Q.pick({ loading: 'low' }), '2d');
  assert.equal(Q.pick({ asked: 'ultra', saved: 'x', deviceMemory: 8 }), 'high');
});
test('software: los rasterizadores del procesador, y no las tarjetas', () => {
  for (const r of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'llvmpipe (LLVM 15.0.7, 256 bits)', 'Mesa/X.org, softpipe', 'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Apple Software Renderer; Software Rasterizer'])
    assert.equal(Q.software(r), true, r);
  for (const r of ['ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)', 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)', 'Adreno (TM) 650', 'WebKit WebGL', '', null, undefined])
    assert.equal(Q.software(r), false, String(r));
});
test('lower', () => { assert.deepEqual(['high', 'medium', 'low', '2d'].map(Q.lower), ['medium', 'low', '2d', '2d']); });
