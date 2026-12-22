/* Los enlaces de «Clonar o abrir» (js/clone.js) que la app de escritorio puede abrir en otro programa (ítem 266): solo los
   tres esquemas que arma la página, y solo con la dirección http(s) de un repo, codificada entera. Cualquier otro
   esquema que llegue a la ventana sigue sin abrirse. */
'use strict';

const LINK = /^(?:vscode:\/\/vscode\.git\/clone\?url=|gittower:\/\/openRepo\/|sourcetree:\/\/cloneRepo\?cloneUrl=)(https?%3A%2F%2F[A-Za-z0-9._~%+-]+)$/;
/** La dirección que lleva dentro: la misma forma que SAFE_URL de js/clone.js (una prueba compara las dos). */
const REPO = /^https?:\/\/[A-Za-z0-9.-]+(?::\d+)?(?:\/[A-Za-z0-9._~%+-]+)+$/;

exports.isCloneLink = (url) => {
  const m = LINK.exec(String(url));
  if (!m) return false;
  try {
    return REPO.test(decodeURIComponent(m[1]));
  } catch {
    return false; // un % suelto
  }
};
