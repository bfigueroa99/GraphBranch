#!/usr/bin/env node
/* Pruebas de tools/esperar.mjs: las opciones, y contra comandos de Node de mentira (cada uno en su carpeta de
   estado temporal, por ESPERAR_DIR), que el comando corre desprendido y su salida queda en el log, que la espera
   devuelve su código, sale 124 mientras sigue y 125 si el vigilante muere sin dejarlo, y que no se lanzan dos con
   el mismo nombre. Ninguna sale a la red.

     node --test                      todas las pruebas (archivos *.test.mjs)
     node tools/esperar.test.mjs      solo estas */
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { MAX_S, MURIO, SIGUE, USO_MAL, arranqueDelEquipo, carpeta, esperable, esperar, lanzar, lista, opciones, vivo } from './esperar.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const script = join(root, 'tools', 'esperar.mjs');
const dirs = [];
const dirNuevo = () => {
  const d = mkdtempSync(join(tmpdir(), 'esperar-'));
  dirs.push(d);
  return d;
};
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

/** Un comando de Node que imprime, tarda `ms` y sale con `codigo`. */
const nodo = (codigo, ms = 0, texto = 'hola') => [process.execPath, '-e', `console.log(${JSON.stringify(texto)}); console.error('por stderr'); setTimeout(() => process.exit(${codigo}), ${ms})`];
/** Las pruebas lanzan comandos de Node de mentira: entran a la lista que se le pasa a `lanzar`; la regla no se afloja. */
const PRUEBA = { ordenes: [], con_argumentos: [[process.execPath]] };
/** Una copia de esperar.mjs con su propio tools/esperar.json, para las pruebas por la línea de comandos: la lista es la
    del repo de la copia, y la de este repo no tiene los comandos de mentira. */
const copiaConLista = (permitidas) => {
  const raiz = dirNuevo();
  mkdirSync(join(raiz, 'tools'));
  copyFileSync(script, join(raiz, 'tools', 'esperar.mjs'));
  writeFileSync(join(raiz, 'tools', 'esperar.json'), JSON.stringify(permitidas));
  return join(raiz, 'tools', 'esperar.mjs');
};
const juntar = () => {
  const lineas = [];
  return { print: (l) => lineas.push(l), lineas };
};

describe('opciones', () => {
  test('--lanzar con nombre y comando tras --; la espera, con el nombre solo', () => {
    assert.deepEqual(opciones(['--lanzar', 'puerta', '--', 'npm', 'run', 'check']).comando, ['npm', 'run', 'check']);
    const o = opciones(['puerta']);
    assert.equal(o.nombre, 'puerta');
    assert.equal(o.max, MAX_S);
    assert.equal(opciones(['puerta', '--max', '30', '--cada', '5']).cada, 5);
  });

  test('cada llamada de espera entra en una llamada de 600 s de la herramienta de shell', () => {
    assert.ok(MAX_S + 30 <= 600, `MAX_S ${MAX_S} deja menos de 30 s de margen bajo los 600 s`);
  });

  test('sin nombre, un nombre con barras, --lanzar sin comando, un comando sin --lanzar o --max no numérico son error de uso', () => {
    assert.throws(() => opciones([]), /falta el nombre/);
    assert.throws(() => opciones(['../x']), /no es válido/);
    assert.throws(() => opciones(['--lanzar', 'puerta']), /falta el comando/);
    assert.throws(() => opciones(['puerta', '--', 'ls']), /solo con --lanzar/);
    assert.throws(() => opciones(['puerta', '--max', 'mucho']), /--max/);
    assert.throws(() => opciones(['--rapido']), /opción desconocida/);
  });

  test('el estado vive fuera del repo: las e2e vacían test-results/ a mitad de la puerta', () => {
    const d = carpeta({}, root);
    assert.ok(!d.startsWith(root), `${d} está dentro del repo`);
    assert.equal(carpeta({ ESPERAR_DIR: '/x/y' }, root), '/x/y');
    assert.notEqual(carpeta({}, '/otro/worktree'), d, 'dos worktrees comparten carpeta y se pisan los nombres');
  });
});

describe('lanzar y esperar', () => {
  test('el comando corre desprendido, su salida va al log y la espera devuelve su código', async () => {
    const dir = dirNuevo();
    const l = juntar();
    assert.equal(lanzar({ permitidas: PRUEBA, nombre: 'tres', comando: nodo(3, 200, 'Validado: todo'), dir, print: l.print }), 0);
    assert.match(l.lineas.join('\n'), /Lanzado «tres»/);
    const e = juntar();
    assert.equal(await esperar({ nombre: 'tres', dir, max: 20, print: e.print, sondeo: 50 }), 3);
    const salida = e.lineas.join('\n');
    assert.match(salida, /Validado: todo/);
    assert.match(salida, /por stderr/);
    assert.match(salida, /terminó con código 3/);
    assert.match(readFileSync(join(dir, 'tres.log'), 'utf8'), /Validado: todo/);
  });

  test('mientras sigue, la espera sale 124 al llegar a --max sin matarlo; la siguiente llamada lo ve terminar', async () => {
    const dir = dirNuevo();
    lanzar({ permitidas: PRUEBA, nombre: 'lento', comando: nodo(0, 2500), dir, print: () => {} });
    const t0 = Date.now();
    const e = juntar();
    assert.equal(await esperar({ nombre: 'lento', dir, max: 0.5, print: e.print, sondeo: 50 }), SIGUE);
    assert.ok(Date.now() - t0 < 2000, 'la espera no respetó --max');
    assert.match(e.lineas.join('\n'), /sigue corriendo.*sin cerrar el turno/);
    const estado = JSON.parse(readFileSync(join(dir, 'lento.json'), 'utf8'));
    assert.ok(vivo(estado.pid), 'la espera mató al comando');
    assert.equal(await esperar({ nombre: 'lento', dir, max: 20, print: () => {}, sondeo: 50 }), 0);
  });

  test('con el vigilante muerto y sin código, la espera sale 125 (no espera para siempre)', async () => {
    const dir = dirNuevo();
    lanzar({ permitidas: PRUEBA, nombre: 'huerfano', comando: [process.execPath, '-e', 'console.log(`pid ${process.pid}`); setTimeout(() => {}, 30000)'], dir, print: () => {} });
    const { pid } = JSON.parse(readFileSync(join(dir, 'huerfano.json'), 'utf8'));
    // el pid del comando, cuando ya escribió: matar al vigilante antes dejaría al comando sin nacer
    let hijo = null;
    for (let i = 0; i < 100 && !hijo; i++) {
      hijo = +(/pid (\d+)/.exec(readFileSync(join(dir, 'huerfano.log'), 'utf8')) || [])[1] || null;
      if (!hijo) await new Promise((ok) => setTimeout(ok, 50));
    }
    assert.ok(hijo, 'el comando no escribió en el log');
    process.kill(pid, 'SIGKILL');
    const e = juntar();
    try {
      assert.equal(await esperar({ nombre: 'huerfano', dir, max: 20, print: e.print, sondeo: 50 }), MURIO);
      assert.match(e.lineas.join('\n'), /murió sin dejar su código/);
    } finally {
      process.kill(hijo, 'SIGKILL'); // el comando quedó huérfano: no se dejan procesos vivos
    }
  });

  test('un estado lanzado antes del arranque del equipo es de una corrida muerta aunque su pid exista: tras un reinicio el número se reusa', async () => {
    // rotación del 2026-11-17: el contenedor se reinició a las 07:08 con la puerta de la 308 a medias (pid 12981, sin
    // fin.json) y el estado en el temporal sobrevivió; con el pid reusado, la espera saldría 124 para siempre y
    // --lanzar diría «Ya corre». El pid de este proceso hace de ese número reusado: está vivo.
    const dir = dirNuevo();
    writeFileSync(join(dir, 'puerta.json'), JSON.stringify({ nombre: 'puerta', comando: ['npm', 'run', 'check'], pid: process.pid, inicio: '2026-11-17T07:01:00.000Z', log: join(dir, 'puerta.log') }));
    writeFileSync(join(dir, 'puerta.log'), 'smoke: a medias\n');
    const arranque = Date.parse('2026-11-17T07:08:00Z');
    const e = juntar();
    assert.equal(await esperar({ nombre: 'puerta', dir, max: 1, print: e.print, sondeo: 50, arranque }), MURIO);
    assert.match(e.lineas.join('\n'), /murió sin dejar su código \(pid \d+, lanzado 2026-11-17T07:01:00\.000Z, antes del arranque del equipo/);
    const l = juntar();
    assert.equal(lanzar({ permitidas: PRUEBA, nombre: 'puerta', comando: nodo(0), dir, print: l.print, arranque }), 0, l.lineas.join('\n'));
    assert.equal(await esperar({ nombre: 'puerta', dir, max: 20, print: () => {}, sondeo: 50, arranque }), 0);
    // lanzado después del arranque, el mismo pid vivo sigue siendo «ya corre»
    writeFileSync(join(dir, 'otra.json'), JSON.stringify({ nombre: 'otra', comando: ['x'], pid: process.pid, inicio: new Date().toISOString(), log: join(dir, 'otra.log') }));
    assert.equal(lanzar({ permitidas: PRUEBA, nombre: 'otra', comando: nodo(0), dir, print: () => {}, arranque }), 3);
  });

  test('el arranque del equipo sale de la línea btime de /proc/stat; sin ella, no se sabe (null) y manda solo el pid', () => {
    assert.equal(arranqueDelEquipo('cpu  1 2 3\nbtime 1700000000\nprocesses 9\n'), 1700000000000);
    assert.equal(arranqueDelEquipo('cpu  1 2 3\n'), null);
    assert.equal(arranqueDelEquipo(null), null);
    // un arranque en el futuro (un reloj raro) no mata nada: sin él, cada puerta se relanzaría sin fin
    assert.equal(arranqueDelEquipo(`btime ${Math.floor(Date.now() / 1000) + 3600}\n`), null);
    if (existsSync('/proc/stat')) assert.ok(arranqueDelEquipo() <= Date.now());
  });

  test('no se lanzan dos con el mismo nombre a la vez; terminado el primero, sí', async () => {
    const dir = dirNuevo();
    lanzar({ permitidas: PRUEBA, nombre: 'puerta', comando: nodo(0, 800), dir, print: () => {} });
    const l = juntar();
    assert.equal(lanzar({ permitidas: PRUEBA, nombre: 'puerta', comando: nodo(1), dir, print: l.print }), 3);
    assert.match(l.lineas.join('\n'), /Ya corre «puerta»/);
    assert.equal(await esperar({ nombre: 'puerta', dir, max: 20, print: () => {}, sondeo: 50 }), 0);
    assert.equal(lanzar({ permitidas: PRUEBA, nombre: 'puerta', comando: nodo(1), dir, print: () => {} }), 0);
    assert.equal(await esperar({ nombre: 'puerta', dir, max: 20, print: () => {}, sondeo: 50 }), 1);
  });

  test('esperar algo que nunca se lanzó es error de uso, no una espera eterna', async () => {
    const e = juntar();
    assert.equal(await esperar({ nombre: 'nada', dir: dirNuevo(), max: 1, print: e.print }), USO_MAL);
    assert.match(e.lineas.join('\n'), /No hay nada lanzado/);
  });

  test('por la línea de comandos: --lanzar vuelve enseguida y la espera sale con el código del comando', () => {
    const dir = dirNuevo();
    const env = { ...process.env, ESPERAR_DIR: dir };
    const copia = copiaConLista(PRUEBA);
    const t0 = Date.now();
    const l = spawnSync(process.execPath, [copia, '--lanzar', 'cli', '--', ...nodo(2, 1500)], { encoding: 'utf8', env });
    assert.equal(l.status, 0, l.stderr);
    assert.ok(Date.now() - t0 < 1400, '--lanzar esperó al comando');
    const e = spawnSync(process.execPath, [copia, 'cli', '--max', '20'], { encoding: 'utf8', env });
    assert.equal(e.status, 2, e.stdout + e.stderr);
    assert.match(e.stdout, /terminó con código 2/);
    assert.ok(existsSync(join(dir, 'cli.fin.json')));
    const u = spawnSync(process.execPath, [copia, '--lanzar', 'sin-comando'], { encoding: 'utf8', env });
    assert.equal(u.status, USO_MAL);
  });
});

describe('solo lo de la lista', () => {
  // `Bash(node tools/esperar.mjs *)` está en el `allow` y un `deny` calza con la forma escrita del comando: si --lanzar
  // corriera cualquier orden, `--lanzar x -- git push --force origin main` correría sin preguntar.
  const marcar = (marca) => [process.execPath, '-e', `require('fs').writeFileSync(${JSON.stringify(marca)}, 'x')`];

  test('--lanzar no lanza una orden que no está en la lista, ni deja estado', async () => {
    const dir = dirNuevo();
    const marca = join(dir, 'marca');
    const l = juntar();
    const permitidas = { ordenes: [['node', 'tools/loop.mjs', 'puerta']], con_argumentos: [] };
    assert.equal(lanzar({ permitidas, nombre: 'libre', comando: marcar(marca), dir, print: l.print }), USO_MAL);
    assert.match(l.lineas.join('\n'), /solo lanza/);
    await new Promise((ok) => setTimeout(ok, 500));
    assert.ok(!existsSync(marca), 'lanzó la orden');
    assert.deepEqual(readdirSync(dir).filter((f) => f !== 'marca'), []);
  });

  test('--correr a mano no corre lo que --lanzar no preparó', async () => {
    const dir = dirNuevo();
    const marca = join(dir, 'marca');
    const env = { ...process.env, ESPERAR_DIR: dir };
    const c = spawnSync(process.execPath, [script, '--correr', 'a-mano', '--', ...marcar(marca)], { encoding: 'utf8', env });
    assert.equal(c.status, USO_MAL, c.stdout + c.stderr);
    writeFileSync(join(dir, 'otra.orden.json'), JSON.stringify(['node', 'tools/loop.mjs', 'puerta']));
    const d = spawnSync(process.execPath, [script, '--correr', 'otra', '--', ...marcar(marca)], { encoding: 'utf8', env });
    assert.equal(d.status, USO_MAL, d.stdout + d.stderr);
    await new Promise((ok) => setTimeout(ok, 300));
    assert.ok(!existsSync(marca), '--correr corrió una orden que nadie preparó');
  });

  test('la lista sale de tools/esperar.json: exactas, o un prefijo con cualquier argumento; sin el archivo, nada', () => {
    const ruta = join(dirNuevo(), 'esperar.json');
    writeFileSync(ruta, JSON.stringify({ ordenes: [['node', 'tools/loop.mjs', 'puerta'], ['scripts/x.sh']], con_argumentos: [['node', 'tools/audit.mjs']] }));
    const p = lista(ruta);
    assert.ok(esperable(['node', 'tools/loop.mjs', 'puerta'], p));
    assert.ok(esperable(['./scripts/x.sh'], p), 'el ./ del principio no cuenta');
    assert.ok(esperable(['node', 'tools/audit.mjs', '--repetir', '3'], p));
    for (const c of [[], ['git', 'push', '--force', 'origin', 'main'], ['node', 'tools/loop.mjs', 'puerta', 'x'], ['node', 'tools/loop.mjs'], ['node', '-e', '1']]) {
      assert.ok(!esperable(c, p), c.join(' '));
    }
    assert.deepEqual(lista(join(dirNuevo(), 'no-existe.json')), { ordenes: [], con_argumentos: [] });
  });

  test('las órdenes que la skill y docs/ mandan lanzar están en la lista de este repo', () => {
    const md = [];
    const recorrer = (d) => {
      if (!existsSync(d)) return;
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if (e.isDirectory()) recorrer(join(d, e.name));
        else if (e.name.endsWith('.md')) md.push(join(d, e.name));
      }
    };
    recorrer(join(root, '.claude', 'skills'));
    recorrer(join(root, 'docs'));
    const vistas = [];
    for (const f of md) {
      for (const m of readFileSync(f, 'utf8').matchAll(/esperar\.mjs --lanzar [\w.-]+ -- ([^`\n#]+)/g)) {
        const c = m[1].trim().split(/\s+/);
        if (c[0].startsWith('<')) continue;
        vistas.push(c);
        assert.ok(esperable(c), `${f}: ${c.join(' ')} no está en tools/esperar.json`);
      }
    }
    assert.ok(vistas.length >= 1, 'no vi ninguna orden lanzada en la skill ni en docs/: pasaría en vacío');
  });
});
