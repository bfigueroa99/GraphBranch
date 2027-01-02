/* El GitHub simulado de las pruebas, para quien lo necesite fuera de ellas.

   Se importa sin APIs de Node (también desde un navegador): `fakeGitHub()` y `fakeGraphQL()`.
   Por la línea de comandos levanta un servidor HTTP solo en 127.0.0.1, para un anfitrión que
   prueba la página de verdad:

     node tools/fake-github.mjs --servir 0      (0: un puerto libre; imprime {"puerto": N})

   Responde cada pedido como `https://api.github.com` + la ruta. Además, `POST /__fake/push` con
   {"branch":"main"} suma un commit nuevo a esa rama. Con SIGTERM sale con 0. */

export function fakeGitHub() {
  const gh = {
    repo: { name: 'r', owner: { login: 'o' }, default_branch: 'main', html_url: 'https://github.com/o/r' },
    commits: new Map(),
    branches: new Map(), // nombre -> sha
    events: [], // lo más reciente primero, como la API
    manyBranches: false, // la lista de ramas dice que hay más páginas (modo events)
    failOnce: null, // (ruta) => true: esa consulta falla por red una vez
    onFetch: null, // (ruta) => …: corre justo antes de responder, para simular algo a mitad de un ciclo
    pulls: [], // PRs como los da la API (los más recién actualizados, primero en la lista)
    override: null, // (ruta) => { status, body } para responder otra cosa, o nada para seguir normal
    tags: null, // [{ name, commit: { sha } }] (si es null, /tags da 404)
    forks: null, // forks como los da /forks (si es null, 404)
    prCommits: null, // número de PR -> fecha ISO de su primer commit, como /pulls/:n/commits (si es null, 404)
    prReviews: null, // número de PR -> sus revisiones como las da /pulls/:n/reviews (un número que no está, 404)
    deployments: null, // despliegues como los da la API, el más nuevo primero (si es null, 404)
    deployStatuses: null, // id del despliegue -> estados como los da /statuses, el más nuevo primero (si es null, 404)
    checks: null, // sha -> check-runs del commit (si es null, la API de checks no existe)
    annotations: null, // id del check-run -> sus anotaciones como las da /check-runs/:id/annotations (un id que no está, 404)
    prFiles: null, // número de PR -> sus archivos como los da /pulls/:n/files (un número que no está, 404)
    calls: [],
    base: 'https://api.github.com', // la API a la que responde; cualquier otro host falla, como si no llegara
    urls: [], // las URL completas pedidas
  };
  let n = 0;
  gh.commit = (sha, parent = null) => {
    const date = new Date(Date.UTC(2026, 0, 1) + ++n * 60000).toISOString();
    gh.commits.set(sha, {
      sha,
      parents: parent ? [{ sha: parent }] : [],
      commit: { message: `commit ${sha}`, author: { name: 'ana', date }, committer: { date } },
      html_url: `https://github.com/o/r/commit/${sha}`,
    });
  };
  gh.event = (type, payload) => {
    const ev = { id: String(1000 + gh.events.length), type, actor: { login: 'ana' }, created_at: new Date().toISOString(), payload };
    gh.events.unshift(ev);
    return ev;
  };
  gh.push = (branch, sha, parent) => {
    gh.commit(sha, parent);
    gh.branches.set(branch, sha);
    return gh.event('PushEvent', { ref: `refs/heads/${branch}`, head: sha });
  };

  function route(path) {
    const u = new URL('https://api.github.com' + path); // solo para leer la ruta y sus parámetros
    const p = u.pathname;
    if (p === '/repos/o/r') return { body: gh.repo };
    if (p === '/repos/o/r/branches') {
      const all = [...gh.branches].map(([name, sha]) => ({ name, commit: { sha }, protected: false }));
      const headers = gh.manyBranches ? { Link: `<${gh.base}/repos/o/r/branches?per_page=100&page=2>; rel="next"` } : {};
      return { body: all.slice(0, Number(u.searchParams.get('per_page')) || 30), headers };
    }
    if (p === '/repos/o/r/events') return { body: gh.events };
    if (p === '/repos/o/r/commits') {
      let sha = gh.branches.get(u.searchParams.get('sha')) || u.searchParams.get('sha');
      if (!gh.commits.has(sha)) return { status: 404, body: { message: 'No commit found' } };
      const out = [];
      const only = u.searchParams.get('path'); // gh.touched: ruta -> shas que la tocaron
      while (sha && out.length < Number(u.searchParams.get('per_page'))) {
        const c = gh.commits.get(sha);
        if (!only || gh.touched?.[only]?.includes(sha)) out.push(c);
        sha = c.parents[0]?.sha;
      }
      return { body: out };
    }
    const one = p.match(/^\/repos\/o\/r\/pulls\/(\d+)$/);
    if (one) {
      const pr = gh.pulls.find((x) => x.number === Number(one[1]));
      return pr ? { body: pr } : { status: 404, body: { message: 'Not Found' } };
    }
    if (p === '/repos/o/r/pulls') {
      // como la API: sin merged_by en las listas, ordenados por la última actualización
      const state = u.searchParams.get('state') || 'open';
      const list = gh.pulls
        .filter((x) => state === 'all' || x.state === state)
        .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
        .slice(0, Number(u.searchParams.get('per_page')) || 30)
        .map(({ merged_by, ...x }) => x);
      return { body: list };
    }
    if (p === '/repos/o/r/tags') return gh.tags ? { body: gh.tags } : { status: 404, body: { message: 'Not Found' } };
    const prCommits = p.match(/^\/repos\/o\/r\/pulls\/(\d+)\/commits$/);
    if (prCommits) return gh.prCommits ? (gh.prCommits.has(Number(prCommits[1])) ? { body: [{ commit: { author: { date: gh.prCommits.get(Number(prCommits[1])) } } }] } : { status: 404, body: { message: 'Not Found' } }) : { status: 404, body: { message: 'Not Found' } };
    const prFiles = p.match(/^\/repos\/o\/r\/pulls\/(\d+)\/files$/);
    if (prFiles) return gh.prFiles?.has(Number(prFiles[1])) ? { body: gh.prFiles.get(Number(prFiles[1])).slice(0, Number(u.searchParams.get('per_page')) || 30) } : { status: 404, body: { message: 'Not Found' } };
    const prReviews = p.match(/^\/repos\/o\/r\/pulls\/(\d+)\/reviews$/);
    if (prReviews) return gh.prReviews?.has(Number(prReviews[1])) ? { body: gh.prReviews.get(Number(prReviews[1])).slice(0, Number(u.searchParams.get('per_page')) || 30) } : { status: 404, body: { message: 'Not Found' } };
    if (p === '/repos/o/r/forks') return gh.forks ?{ body: gh.forks } : { status: 404, body: { message: 'Not Found' } };
    if (p === '/repos/o/r/deployments') return gh.deployments ? { body: gh.deployments } : { status: 404, body: { message: 'Not Found' } };
    const dst = p.match(/^\/repos\/o\/r\/deployments\/(\d+)\/statuses$/);
    if (dst) return gh.deployStatuses?.has(Number(dst[1])) ? { body: gh.deployStatuses.get(Number(dst[1])).slice(0, Number(u.searchParams.get('per_page')) || 30) } : { status: 404, body: { message: 'Not Found' } };
    const runs = p.match(/^\/repos\/o\/r\/commits\/([^/]+)\/check-runs$/);
    if (runs) return gh.checks ? { body: { total_count: 0, check_runs: gh.checks.get(runs[1]) || [] } } : { status: 404, body: { message: 'Not Found' } };
    const notes = p.match(/^\/repos\/o\/r\/check-runs\/(\d+)\/annotations$/);
    if (notes) return gh.annotations?.has(Number(notes[1])) ? { body: gh.annotations.get(Number(notes[1])).slice(0, Number(u.searchParams.get('per_page')) || 30) } : { status: 404, body: { message: 'Not Found' } };
    if (p.startsWith('/repos/o/r/compare/')) return { body: { total_commits: 312, ahead_by: 312, behind_by: 45, commits: [] } };
    return { status: 404, body: { message: 'Not Found' } };
  }

  gh.fetch = async (url, opts = {}) => {
    gh.urls.push(url);
    if (!url.startsWith(gh.base)) throw new TypeError('Failed to fetch'); // otro host: no hay quien responda
    const path = url.slice(gh.base.length).replace(/^\/api(?=\/graphql)/, '');
    gh.calls.push(path);
    gh.onFetch?.(path);
    if (gh.failOnce?.(path)) {
      gh.failOnce = null;
      throw new TypeError('Failed to fetch');
    }
    const { status = 200, body, headers = {} } = gh.override?.(path, opts) || route(path);
    const json = JSON.stringify(body);
    const etag = `"${json.length}-${[...json].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) | 0, 0)}"`;
    const inm = opts.headers?.['If-None-Match'];
    const res = (st, b, h) => {
      const hs = new Map(Object.entries(h).map(([k, v]) => [k.toLowerCase(), String(v)]));
      return {
        status: st,
        ok: st >= 200 && st < 300,
        headers: { get: (k) => hs.get(k.toLowerCase()) ?? null },
        text: async () => b,
        json: async () => JSON.parse(b),
      };
    };
    if (status === 200 && inm === etag) return res(304, 'null', headers);
    return res(status, json, status === 200 ? { ...headers, ETag: etag } : headers);
  };
  return gh;
}

/** GraphQL falso: responde la consulta del ciclo y las de historia con el estado de checks de `ci`. */
export function fakeGraphQL(gh, ci, commit = {}) {
  const fetch = gh.fetch;
  gh.fetch = (url, opts = {}) => {
    if (!url.endsWith('/graphql')) return fetch(url, opts);
    const { query, variables = {} } = JSON.parse(opts.body);
    const target = (sha, state) => ({ oid: sha, committedDate: '2026-01-01T00:00:00Z', statusCheckRollup: state ? { state } : null });
    const repository = {};
    if (query.includes('defaultBranchRef')) {
      Object.assign(repository, {
        defaultBranchRef: { name: 'main', target: target('a1', ci.main) },
        all: { totalCount: 1 },
        pullRequests: ci.noPulls ? null : { // null: el token no puede leer PRs
          totalCount: 1,
          nodes: [{ number: 7, title: 'x', isDraft: false, url: 'u', headRefName: 'feat', baseRefName: 'main', isCrossRepository: false, createdAt: '2020-01-01T00:00:00Z', author: null, commits: { nodes: [{ commit: { statusCheckRollup: { state: ci.pr } } }] }, ...ci.prNode }],
        },
      });
    }
    for (const m of query.matchAll(/(h\d+): object\(oid: \$(o\d+)\)/g)) {
      repository[m[1]] = { history: { nodes: [{ oid: variables[m[2]], url: 'u', committedDate: '2026-01-01T00:00:00Z', messageHeadline: 'c', author: null, parents: { nodes: [] }, ...commit }] } };
    }
    const body = JSON.stringify({ data: { rateLimit: { cost: 1, remaining: 4000, limit: 5000, resetAt: '2030-01-01T00:00:00Z' }, repository } });
    return Promise.resolve({ status: 200, ok: true, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) });
  };
}

/** Cabeceras de la respuesta de `gh.fetch` que se reenvían (el simulado solo contesta por nombre). */
const CABECERAS = ['ETag', 'Link', 'X-RateLimit-Limit', 'X-RateLimit-Remaining', 'X-RateLimit-Reset', 'Content-Type'];

/** Un GitHub simulado con el repo o/r, su rama main y el GraphQL de la página. */
function sembrar() {
  const gh = fakeGitHub();
  gh.push('main', 'a1');
  fakeGraphQL(gh, { main: 'SUCCESS', pr: null, noPulls: true });
  // la cabeza que GraphQL muestra sigue a la de la rama, para que un push se vea también por ahí
  const fetch = gh.fetch;
  gh.fetch = async (url, opts = {}) => {
    const res = await fetch(url, opts);
    if (!url.endsWith('/graphql') || res.status !== 200) return res;
    const j = await res.json();
    const t = j.data?.repository?.defaultBranchRef?.target;
    if (t) t.oid = gh.branches.get('main') || t.oid;
    const body = JSON.stringify(j);
    return { ...res, text: async () => body, json: async () => JSON.parse(body) };
  };
  return gh;
}

// Solo corre como programa (no al importarse, ni en un navegador)
if (typeof process !== 'undefined' && process.argv?.[1]) {
  const { pathToFileURL } = await import('node:url');
  if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    const i = process.argv.indexOf('--servir');
    if (i < 0) {
      console.error('uso: node tools/fake-github.mjs --servir <puerto>');
      process.exit(2);
    }
    const { createServer } = await import('node:http');
    const gh = sembrar();
    let pushes = 0;
    const atender = async (req, res) => {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = Buffer.concat(chunks).toString('utf8');
      const path = req.url || '/';
      const send = (status, text, headers = {}) => {
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
        res.end(text);
      };
      if (req.method === 'POST' && path === '/__fake/push') {
        let branch;
        try {
          branch = JSON.parse(body).branch;
        } catch {}
        if (typeof branch !== 'string' || !branch) return send(400, JSON.stringify({ message: 'falta branch' }));
        gh.push(branch, `p${++pushes}`, gh.branches.get(branch) || null);
        return send(200, JSON.stringify({ branch, head: gh.branches.get(branch) }));
      }
      const headers = {};
      if (req.headers['if-none-match']) headers['If-None-Match'] = req.headers['if-none-match'];
      let r;
      try {
        r = await gh.fetch('https://api.github.com' + path, { method: req.method, headers, body: body || undefined });
      } catch {
        return send(502, JSON.stringify({ message: 'sin respuesta' }));
      }
      const out = {};
      for (const k of CABECERAS) {
        const v = r.headers.get(k);
        if (v != null) out[k] = v;
      }
      send(r.status, r.status === 304 ? '' : await r.text(), out);
    };
    // un cliente que corta a mitad de un pedido no debe tumbar el servidor
    const server = createServer((req, res) => {
      req.on('error', () => {});
      res.on('error', () => {});
      atender(req, res).catch(() => {
        try {
          res.headersSent ? res.destroy() : (res.writeHead(500), res.end());
        } catch {}
      });
    });
    server.listen(Number(process.argv[i + 1]) || 0, '127.0.0.1', () => {
      console.log(JSON.stringify({ puerto: server.address().port }));
    });
    const cerrar = () => {
      server.close(() => process.exit(0));
      server.closeAllConnections?.(); // Node 18 espera los keep-alive si no
    };
    process.on('SIGTERM', cerrar);
    process.on('SIGINT', cerrar);
  }
}
