/* GraphBranch — perfiles: varias listas de repos seguidos en el mismo navegador («Trabajo», «Personal»), para pasar de
   una a otra sin borrar ninguna. Aquí está solo cómo se guardan y se cambian, sin DOM: app.js pone los botones.

   Lo guardado es `profiles`: { v: 1, active, list: [{ id, name, main?, repos, repo, owners }] }. El perfil en uso manda
   en las claves de siempre (`repos`, `repo` y `owners`), que son las que lee y escribe la app: su entrada de la lista es
   una copia de la última vez que se dejó. Así quien nunca hizo un perfil, o vuelve a una versión anterior, sigue como
   estaba. Los tokens no entran nunca: son los mismos en todos los perfiles, y cada uno va a los repos de su dueño. */
(function (GB) {
  'use strict';

  const MAX = 10; // perfiles
  const NAME_MAX = 40;
  const LIVE = ['repos', 'repo', 'owners']; // lo que cambia de un perfil a otro

  const text = (s) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : '');
  const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : null);

  /** Lo de un perfil, sin nada que la app no sepa leer. `owners` es organización -> nombres ya vistos en su lista: entera,
      porque sin ellos la renovación tomaría todos sus repos por nuevos y los abriría. */
  function live(v) {
    const owners = {};
    if (v?.owners && typeof v.owners === 'object' && !Array.isArray(v.owners)) for (const [k, names] of Object.entries(v.owners)) if (Array.isArray(names)) owners[k] = strings(names);
    const repos = strings(v?.repos);
    return { repos: repos?.length ? repos : null, repo: typeof v?.repo === 'string' ? v.repo : null, owners: Object.keys(owners).length ? owners : null };
  }

  /** Lo guardado, comprobado: null si no hay perfiles, si no se entiende o si el que está en uso no está en la lista (la
      app sigue entonces con las claves de siempre, sin perder nada de ellas). */
  function clean(raw) {
    if (!raw || raw.v !== 1 || !Array.isArray(raw.list)) return null;
    const ids = new Set();
    const list = [];
    for (const p of raw.list.slice(0, MAX)) {
      const name = text(p?.name);
      if (typeof p?.id !== 'string' || !p.id || !name || ids.has(p.id)) continue;
      ids.add(p.id);
      list.push({ id: p.id, name, ...(p.main === true && { main: true }), ...live(p) });
    }
    return ids.has(raw.active) ? { v: 1, active: raw.active, list } : null;
  }

  const current = (state) => state?.list.find((p) => p.id === state.active) || null;

  /** Deja el perfil en uso con lo de ahora (`now`: las claves de siempre) y pasa a `id`. → { state, live } con lo que va a
      esas claves, o null si no hay un perfil así. No muta. */
  function change(state, now, id) {
    const to = state?.list.find((p) => p.id === id);
    if (!to) return null;
    const list = state.list.map((p) => (p.id === state.active ? { ...p, ...live(now) } : p));
    return { state: { ...state, active: id, list }, live: live(list.find((p) => p.id === id)) };
  }

  /** `label`, con un número detrás si otro perfil ya se llama así: dos iguales no se distinguen ni en la lista ni al oírla. */
  function free(list, label) {
    const taken = new Set(list.map((p) => p.name.toLowerCase()));
    let name = label;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${label.slice(0, NAME_MAX - 1 - String(n).length)} ${n}`;
    return name;
  }

  /** Un perfil nuevo y vacío, en uso. El primero que se crea deja lo de ahora en otro, `first`: es el principal, el único
      al que llegan solos los repos de la cuenta. → como `change`, o null (sin nombre, o ya hay MAX). */
  function create(state, now, { id, name, first }) {
    const label = text(name);
    const base = state || { v: 1, active: 'main', list: [{ id: 'main', name: text(first) || '1', main: true, ...live(null) }] };
    if (!label || !id || base.list.length >= MAX || base.list.some((p) => p.id === id)) return null;
    return change({ ...base, list: [...base.list, { id, name: free(base.list, label), ...live(null) }] }, now, id);
  }

  /** Otro nombre para `id`; uno vacío no cambia nada. */
  function rename(state, id, name) {
    const label = text(name);
    return label ? { ...state, list: state.list.map((p) => (p.id === id ? { ...p, name: free(state.list.filter((x) => x.id !== id), label) } : p)) } : state;
  }

  /** Quita `id`; ni el que está en uso ni el principal. Con uno solo la lista sigue: así una ventana que ya estaba abierta
      en él lo reconoce como el suyo y sigue guardando. */
  function remove(state, id) {
    return id === state.active || state.list.find((p) => p.id === id)?.main ? state : { ...state, list: state.list.filter((p) => p.id !== id) };
  }

  const read = (store) => clean(store.get('profiles', null));
  const now = (store) => Object.fromEntries(LIVE.map((k) => [k, store.get(k, null)]));

  /** Guarda la lista (y, si cambia el perfil en uso, `next` en las claves de siempre): primero la lista, que lleva lo del
      perfil que se deja. `store` (U.store) calla si no puede, así que cada cosa se vuelve a leer: si una no quedó (el
      almacenamiento lleno), todo vuelve a como estaba. → si se pudo. */
  function commit(store, state, next = null) {
    const before = { profiles: store.get('profiles', null), ...now(store) };
    // unos perfiles que esta versión no entiende (de una más nueva, o dañados) no se pisan sin dejar copia
    if (before.profiles !== null && !clean(before.profiles)) store.set('profiles.bak', before.profiles);
    const put = (all) =>
      Object.entries(all).every(([k, v]) => {
        store.set(k, v);
        return JSON.stringify(store.get(k, null)) === JSON.stringify(v ?? null);
      });
    if (put({ profiles: state, ...next })) return true;
    for (const [k, v] of Object.entries(before)) store.set(k, v);
    return false;
  }

  /** La dirección con que se abre el otro perfil: sin repos ni nada de lo que se miraba, solo con los servidores y el idioma. */
  function urlFor(href) {
    const url = new URL(href);
    const keep = ['api', 'gitlab', 'forge', 'bitbucket', 'lang'].flatMap((k) => url.searchParams.getAll(k).map((v) => [k, v]));
    url.search = new URLSearchParams(keep).toString();
    url.hash = '';
    return url.toString();
  }

  GB.profiles = { MAX, NAME_MAX, clean, current, change, create, rename, remove, commit, read, now, urlFor };
})(window.GB);
