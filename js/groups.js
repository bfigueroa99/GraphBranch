/* GraphBranch — proyectos: los repos seguidos, agrupados bajo un nombre («Tienda»: su web, su API y su app). Aquí está
   solo cómo se guardan, se cambian y ordenan los repos, sin DOM: app.js pone el selector, los rótulos y el diálogo.

   Lo guardado es `groups`: [{ id, name, repos: [clave] }], en el orden en que se crearon. Un repo va en un proyecto o en
   ninguno, nunca en dos. Un repo que se deja de seguir conserva su lugar: si se vuelve a seguir, vuelve a su proyecto.
   No es el tablero de un GitHub Project (js/project.js) ni un perfil (js/profiles.js), que cambia la lista de repos. */
(function (GB) {
  'use strict';

  const MAX = 50; // proyectos
  const NAME_MAX = 40;
  const NONE = '-'; // lo que se elige para ver los repos sin proyecto: ningún id es así

  const text = (s) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim() : '');

  /** Lo guardado, comprobado: solo proyectos con id y nombre, y cada repo una vez (en el primero que lo tenga). */
  function clean(raw) {
    if (!Array.isArray(raw)) return [];
    const ids = new Set();
    const seen = new Set();
    const out = [];
    for (const g of raw) {
      const name = text(g?.name);
      if (out.length >= MAX || typeof g?.id !== 'string' || !g.id || g.id === NONE || ids.has(g.id) || !name) continue;
      ids.add(g.id);
      const repos = (Array.isArray(g.repos) ? g.repos : []).filter((k) => typeof k === 'string' && k && !seen.has(k) && seen.add(k));
      out.push({ id: g.id, name, repos });
    }
    return out;
  }

  /** El proyecto de un repo, o null. */
  const of = (list, key) => list.find((g) => g.repos.includes(key)) || null;

  /** Pone los repos `keys` en el proyecto `id` (o en ninguno, si `id` no existe) y los saca del que tenían. No muta. */
  function assign(list, keys, id) {
    const move = new Set(keys);
    return list.map((g) => {
      const rest = g.repos.filter((k) => !move.has(k));
      return { ...g, repos: g.id === id ? [...rest, ...move] : rest };
    });
  }

  /** `name`, con un número detrás si otro proyecto ya se llama así: dos iguales no se distinguen en el selector. */
  function free(list, name) {
    const taken = new Set(list.map((g) => g.name.toLowerCase()));
    let out = name;
    for (let n = 2; taken.has(out.toLowerCase()); n++) out = `${name.slice(0, NAME_MAX - 1 - String(n).length)} ${n}`;
    return out;
  }

  /** Un proyecto nuevo con los repos `keys`; si ya hay uno con ese nombre, los repos se suman a él. La misma lista si no
      hay nombre o ya hay MAX. */
  function create(list, { id, name, keys = [] }) {
    const label = text(name);
    const same = label && list.find((g) => g.name.toLowerCase() === label.toLowerCase());
    if (same) return assign(list, keys, same.id);
    if (!label || !id || id === NONE || list.length >= MAX || list.some((g) => g.id === id)) return list;
    return assign([...list, { id, name: label, repos: [] }], keys, id);
  }

  /** Otro nombre para `id`; uno vacío no cambia nada. */
  function rename(list, id, name) {
    const label = text(name);
    return label ? list.map((g) => (g.id === id ? { ...g, name: free(list.filter((x) => x.id !== id), label) } : g)) : list;
  }

  const remove = (list, id) => list.filter((g) => g.id !== id);

  /** Los repos `keys` repartidos en sus proyectos: [{ id, name, keys }], en el orden de los proyectos, cada uno con los
      suyos en el orden en que vienen, y al final los que no tienen (`id: NONE`, sin nombre). Sin los que quedan vacíos. */
  function split(list, keys) {
    const parts = [...list.map((g) => ({ id: g.id, name: g.name, keys: [] })), { id: NONE, name: '', keys: [] }];
    const at = new Map();
    list.forEach((g, i) => g.repos.forEach((k) => at.set(k, i)));
    for (const k of keys) parts[at.get(k) ?? list.length].keys.push(k);
    return parts.filter((p) => p.keys.length);
  }

  GB.groups = { MAX, NAME_MAX, NONE, clean, of, assign, create, rename, remove, split };
})(window.GB);
