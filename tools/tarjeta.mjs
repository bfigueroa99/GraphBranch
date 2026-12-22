/*
 * GraphBranch: el Chromium de las pruebas dibuja WebGL con el procesador (SwiftShader), y así la app arranca el 3D en
 * `low` (js/quality.js, `software`). Esto le hace decir que tiene una tarjeta, para probar y medir el 3D entero, el de
 * casi todos. Lo usan el smoke, la auditoría y las capturas de los mundos: `context.addInitScript(conTarjeta)`.
 */
export function conTarjeta() {
  for (const C of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    if (!C) continue;
    const real = C.prototype.getParameter;
    C.prototype.getParameter = function (n) { return n === 0x9246 ? 'Tarjeta de las pruebas' : real.call(this, n); }; // UNMASKED_RENDERER_WEBGL
  }
}
