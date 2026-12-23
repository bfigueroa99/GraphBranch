/* GraphBranch — el grafo 2D en una ventana flotante, siempre encima de las demás (ítem 282): para verlo mientras se trabaja en
   otro programa. Usa Document Picture-in-Picture, que hoy traen Chrome, Edge y Firefox de escritorio; sin ella, `supported()` da false y
   el botón no sale.

   El grafo no se muda: la ventana lleva su dibujo (el mismo .svg de «Guardar en SVG», como imagen, así que un texto ajeno no
   puede correr nada) y se rehace cuando el grafo cambia. Al cerrarla no hay nada que devolver. */
(function (GB) {
  'use strict';

  const WIDTH = 480;
  const NOTE = 34; // el alto de la línea de abajo
  const EVERY = 1000; // como mucho un dibujo por segundo…
  const SHARE = 10; // …y nunca más de una décima parte del tiempo dibujando: un grafo enorme se rehace más espaciado
  const TICK = 30_000; // «hace 2 min» se pone al día

  let win = null;
  let opening = false;
  let opts = null;
  let parts = null;
  let timer = 0;
  let last = { at: 0, cost: 0 };
  let watch = null;
  const frames = new Set();

  const supported = () => typeof window.documentPictureInPicture?.requestWindow === 'function' && window.top === window;

  /** Un cuadro de dibujo: el de la ventana flotante mientras está abierta (el navegador no los da a una pestaña tapada), o el de
      la página. Si la ventana se cierra antes, lo pendiente pasa a la página. */
  function frame(fn) {
    if (!win) return requestAnimationFrame(fn);
    frames.add(fn);
    win.requestAnimationFrame((now) => frames.delete(fn) && fn(now));
    return -1;
  }

  function schedule() {
    if (!win || timer) return;
    const wait = Math.max(EVERY, last.cost * SHARE) - (performance.now() - last.at);
    timer = win.setTimeout(() => {
      timer = 0;
      paint();
    }, Math.max(60, wait));
  }

  function paint() {
    if (!win) return;
    if (!opts.svg.getBoundingClientRect().width) return close(); // se pasó a otra vista
    const doc = win.document;
    const root = getComputedStyle(document.documentElement);
    const color = (v, d) => root.getPropertyValue(v).trim() || d;
    doc.documentElement.lang = document.documentElement.lang;
    doc.documentElement.dir = document.documentElement.dir;
    doc.title = opts.title();
    Object.assign(doc.body.style, { background: color('--bg', '#0e1514'), color: color('--ink', '#e6efed') });
    Object.assign(parts.note.style, { background: color('--surface', '#111816'), borderTop: `1px solid ${color('--line', '#333')}` });
    parts.note.textContent = opts.note();
    const t0 = performance.now();
    let text = '';
    try {
      text = GB.snapshot.toSvg(opts.svg, { height: opts.height() });
    } catch (err) {
      console.error(err); // queda el dibujo anterior
      last = { at: performance.now(), cost: performance.now() - t0 };
      return;
    }
    last = { at: performance.now(), cost: performance.now() - t0 };
    // la imagen nueva reemplaza a la de antes cuando ya está lista: sin un parpadeo en blanco
    const img = doc.createElement('img');
    img.alt = opts.alt();
    Object.assign(img.style, { width: '100%', height: '100%', objectFit: 'contain', display: 'block' });
    img.onload = () => win && parts.view.replaceChildren(img);
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text);
  }

  function closed() {
    if (!win) return;
    win.clearTimeout(timer);
    watch?.off();
    win = parts = watch = null;
    timer = 0;
    for (const fn of frames) requestAnimationFrame(fn);
    frames.clear();
    opts.onChange(false);
  }

  function close() {
    win?.close(); // y su `pagehide` hace el resto
  }

  /** Abre la ventana, o la cierra si ya está. Hay que llamarla desde un clic. `o`: { svg, height(), title(), alt(), note(),
      onChange(abierta) }. Rechaza si el navegador no la abre. */
  async function toggle(o) {
    if (win) return close();
    if (opening) return;
    opening = true;
    try {
      const r = o.svg.getBoundingClientRect();
      const h = Math.min(o.height(), r.height);
      const w = await window.documentPictureInPicture.requestWindow({ width: WIDTH, height: Math.round(Math.min(600, Math.max(180, (WIDTH * h) / (r.width || 1)))) + NOTE });
      win = w;
      opts = o;
      w.addEventListener('pagehide', closed); // lo primero: pase lo que pase después, cerrarla deja todo como estaba
      last = { at: 0, cost: 0 };
      const doc = w.document;
      Object.assign(doc.body.style, { margin: '0', height: '100vh', display: 'flex', flexDirection: 'column', font: '13px system-ui, sans-serif' });
      const view = doc.createElement('div');
      Object.assign(view.style, { flex: '1', minHeight: '0' });
      const note = doc.createElement('p');
      note.dir = 'auto';
      Object.assign(note.style, { margin: '0', padding: '0 12px', height: `${NOTE - 1}px`, lineHeight: `${NOTE - 1}px`, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' });
      doc.body.append(view, note);
      parts = { view, note };
      const changes = new MutationObserver(schedule);
      changes.observe(o.svg, { subtree: true, childList: true, attributes: true, characterData: true });
      const size = new ResizeObserver(([e]) => (e.contentRect.width ? schedule() : close())); // sin tamaño: se pasó a otra vista
      size.observe(o.svg);
      const offTheme = GB.U.onThemeChange(schedule);
      w.setInterval(paint, TICK); // se va con la ventana
      watch = {
        off() {
          changes.disconnect();
          size.disconnect();
          offTheme();
        },
      };
      o.onChange(true);
      paint();
    } catch (err) {
      close();
      throw err;
    } finally {
      opening = false;
    }
  }

  GB.pip = { supported, toggle, close, frame, isOpen: () => !!win };
})(window.GB);
