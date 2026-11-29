// Verificación por rotura.
//
// Cada mutación rompe UNA cosa en una COPIA del repo (diagnostico/romper/trabajo/)
// y corre solo la suite y las pruebas que la tienen que detectar. Ningún
// archivo real se toca.
//
//   - 3 mutaciones en paralelo, cada una en su copia.
//   - Corte en la primera falla: apenas aparece una falla se mata ese proceso
//     (solo el propio, por PID y con su árbol) y la mutación cuenta como detectada.
//   - Testigo: una copia SIN mutar corre en bucle las suites que usa la lista
//     mientras duran las mutaciones. Si falla una sola vez, la corrida no vale.
//
// Suites:
//   core  dotnet test tests/VideoCut.Core.Tests   (filtro: --filter)
//   app   dotnet test tests/VideoCut.App.Tests    (filtro: --filter)
//   web   node --test tests/web/*.test.mjs        (filtro: --test-name-pattern)
//   humo  compila src/VideoCut.App y corre diagnostico/humo/humo-e2.mjs
//
// Uso:  node diagnostico/romper/romper.mjs <e1|e2> [--solo id1,id2]
// Log:  diagnostico/logs/romper_<lista>.log  (termina en "salida=N"; 0 = todo bien)

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '..', '..');
const trabajo = path.join(aqui, 'trabajo');
const logs = path.join(raiz, 'diagnostico', 'logs');
const PARALELO = 3;
const TOPE_MS = 6 * 60 * 1000;

const nombreLista = process.argv[2];
if (!['e1', 'e2'].includes(nombreLista)) {
  console.error('Uso: node diagnostico/romper/romper.mjs <e1|e2> [--solo id1,id2]');
  process.exit(2);
}
const { mutaciones: todas } = await import(`./mutaciones-${nombreLista}.mjs`);
const soloArg = process.argv.indexOf('--solo');
const solo = soloArg > 0 ? process.argv[soloArg + 1].split(',') : null;
const mutaciones = (solo ? todas.filter(m => solo.includes(m.id)) : todas).map(m => ({ suite: 'core', ...m }));
const suitesUsadas = [...new Set(mutaciones.map(m => m.suite))];

const logsDetalle = path.join(logs, `romper_${nombreLista}`);
const logPath = path.join(logs, `romper_${nombreLista}.log`);
fs.mkdirSync(logsDetalle, { recursive: true });
fs.writeFileSync(logPath, '');
const inicio = Date.now();
const tempAntes = new Set(listarTempPruebas());

function escribir(linea) {
  console.log(linea);
  fs.appendFileSync(logPath, linea + '\n');
}

function duracion(ms) {
  const s = Math.round(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s` : `${s}s`;
}

function contador(n, total) {
  const pasado = Date.now() - inicio;
  const falta = n > 0 ? (pasado / n) * (total - n) : 0;
  return `[${n}/${total} · ${duracion(pasado)} · faltan ~${duracion(falta)}]`;
}

function listarTempPruebas() {
  try {
    return fs.readdirSync(os.tmpdir()).filter(n => /^videocut-(pruebas|humo|config)-/.test(n));
  } catch { return []; }
}

// ---- copias ---------------------------------------------------------------

function copiar(destino) {
  fs.rmSync(destino, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  fs.mkdirSync(destino, { recursive: true });
  const filtro = origen => !/[\\/](bin|obj|TestResults)$/.test(origen);
  // De diagnostico/ solo hace falta la prueba de humo (copiar la carpeta
  // entera es imposible: las copias viven adentro, en romper/trabajo).
  for (const parte of ['src', 'tests', path.join('diagnostico', 'humo')]) {
    fs.cpSync(path.join(raiz, parte), path.join(destino, parte), { recursive: true, filter: filtro });
  }
  fs.copyFileSync(path.join(raiz, 'VideoCut.sln'), path.join(destino, 'VideoCut.sln'));

  // La app copia ffmpeg al compilar (..\..\vendor\ffmpeg). Enlaces duros, no
  // copias: borrar la copia borra el enlace, nunca el archivo original. (Una
  // junction de carpeta no: el borrado recursivo podría seguirla.)
  const vendorDestino = path.join(destino, 'vendor', 'ffmpeg');
  fs.mkdirSync(vendorDestino, { recursive: true });
  for (const f of ['ffmpeg.exe', 'ffprobe.exe', 'LICENSE.txt']) {
    const origen = path.join(raiz, 'vendor', 'ffmpeg', f);
    try { fs.linkSync(origen, path.join(vendorDestino, f)); }
    catch { fs.copyFileSync(origen, path.join(vendorDestino, f)); }
  }
}

function aplicar(destino, m) {
  const archivo = path.join(destino, m.archivo);
  const texto = fs.readFileSync(archivo, 'utf8');
  fs.writeFileSync(archivo, texto.replace(m.buscar, m.poner));
}

// Antes de arrancar: cada "buscar" tiene que estar EXACTAMENTE una vez en el
// archivo real; si no, la mutación no rompería lo que dice romper.
for (const m of mutaciones) {
  const texto = fs.readFileSync(path.join(raiz, m.archivo), 'utf8');
  const veces = texto.split(m.buscar).length - 1;
  if (veces !== 1) {
    escribir(`ERROR: la mutación ${m.id} encuentra su texto ${veces} veces en ${m.archivo} (tiene que ser 1).`);
    escribir('salida=2');
    process.exit(2);
  }
}

// ---- correr una suite -----------------------------------------------------------

const procesosVivos = new Set();

function matar(p) {
  if (p.exitCode === null) spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' });
}

const entorno = { ...process.env, MSBUILDDISABLENODEREUSE: '1', DOTNET_CLI_TELEMETRY_OPTOUT: '1' };

/** Cómo correr cada suite y cómo leer su salida. */
const dotnetTest = (copia, proyecto, filtro) => ['dotnet', [
  'test', path.join(copia, 'tests', proyecto), '--logger', 'console;verbosity=normal', '-p:UseSharedCompilation=false',
  ...(filtro ? ['--filter', filtro] : []),
]];

const suites = {
  core: (copia, filtro) => ({
    pasos: [dotnetTest(copia, 'VideoCut.Core.Tests', filtro)],
    falla: /\[FAIL\]/, pasa: /^\s+(Correctas|Passed)\s/gm,
  }),
  app: (copia, filtro) => ({
    pasos: [dotnetTest(copia, 'VideoCut.App.Tests', filtro)],
    falla: /\[FAIL\]/, pasa: /^\s+(Correctas|Passed)\s/gm,
  }),
  web: (copia, filtro) => ({
    // El filtro va antes de los archivos, y el patrón con barras normales.
    pasos: [['node', [
      ...(filtro ? ['--test-name-pattern', filtro] : []),
      '--test', path.join(copia, 'tests', 'web').replaceAll('\\', '/') + '/*.test.mjs',
    ]]],
    falla: /^not ok|^✖|ℹ fail [1-9]/m, pasa: /^✔ /gm,
  }),
  humo: copia => ({
    pasos: [
      ['dotnet', ['build', path.join(copia, 'src', 'VideoCut.App'), '-p:UseSharedCompilation=false', '-v', 'q']],
      ['node', [path.join(copia, 'diagnostico', 'humo', 'humo-e2.mjs')]],
    ],
    falla: /^FALLA /m, pasa: /^ok {3}/gm,
  }),
};

function correrProceso(exe, args, cwd, alSalir) {
  return new Promise(resolve => {
    const p = spawn(exe, args, { cwd, env: entorno });
    procesosVivos.add(p);
    let salida = '';
    p.stdout.on('data', d => { salida += d; alSalir.datos?.(salida, p); });
    p.stderr.on('data', d => { salida += d; alSalir.datos?.(salida, p); });
    p.on('close', codigo => { procesosVivos.delete(p); resolve({ salida, codigo }); });
    alSalir.proceso?.(p);
  });
}

async function correr(copia, suite, filtro, cortarEnFalla, archivoLog) {
  const def = suites[suite](copia, filtro);
  let todo = '';
  let fallo = false;
  let porTope = false;
  let codigoFinal = 0;
  let actual = null;
  const tope = setTimeout(() => { porTope = true; if (actual) matar(actual); }, TOPE_MS);

  for (let i = 0; i < def.pasos.length; i++) {
    const [exe, args] = def.pasos[i];
    const esUltimo = i === def.pasos.length - 1;
    const r = await correrProceso(exe, args, copia, {
      proceso: p => { actual = p; },
      datos: (texto, p) => {
        if (esUltimo && !fallo && def.falla.test(texto)) {
          fallo = true;
          if (cortarEnFalla) matar(p);
        }
      },
    });
    todo += `\n===== ${exe} ${args.join(' ')}\n` + r.salida;
    codigoFinal = r.codigo;
    if (porTope) break;
    if (!esUltimo && r.codigo !== 0) { codigoFinal = r.codigo; break; }   // no compiló
  }
  clearTimeout(tope);
  fs.writeFileSync(archivoLog, todo);
  const pasaron = (todo.match(def.pasa) || []).length;
  const errorCompilacion = /error CS\d+|error MSB\d+/.test(todo);
  return { fallo, porTope, codigo: codigoFinal, pasaron, errorCompilacion };
}

// ---- testigo -----------------------------------------------------------------

let mutacionesTerminadas = false;
const testigo = { corridas: 0, fallas: 0 };

async function bucleTestigo() {
  const copia = path.join(trabajo, `testigo_${process.pid}`);
  copiar(copia);
  while (true) {
    const n = testigo.corridas + 1;
    const partes = [];
    let mal = false;
    for (const suite of suitesUsadas) {
      const r = await correr(copia, suite, null, false, path.join(logsDetalle, `testigo_${n}_${suite}.txt`));
      const bien = !r.fallo && r.codigo === 0 && r.pasaron > 0;
      if (!bien) mal = true;
      partes.push(`${suite} ${bien ? r.pasaron : 'MAL (código ' + r.codigo + ', ' + r.pasaron + ' pasaron' + (r.porTope ? ', por tope' : '') + ')'}`);
    }
    testigo.corridas = n;
    if (mal) {
      testigo.fallas++;
      escribir(`TESTIGO FALLÓ en la corrida ${n}: ${partes.join(' · ')} — ver logs/romper_${nombreLista}/testigo_${n}_*.txt`);
    } else {
      escribir(`testigo ok, corrida ${n} (${partes.join(' · ')})`);
    }
    if (mutacionesTerminadas) break;   // al menos una corrida completa
  }
  fs.rmSync(copia, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}

// ---- mutaciones ----------------------------------------------------------------

const resultados = [];
let hechas = 0;

async function trabajador(k, cola) {
  const copia = path.join(trabajo, `mut_${process.pid}_${k}`);
  while (cola.length > 0) {
    const m = cola.shift();
    copiar(copia);
    aplicar(copia, m);
    const r = await correr(copia, m.suite, m.filtro, true, path.join(logsDetalle, `${m.id}.txt`));
    hechas++;
    // Una falla de prueba manda: al cortar en la primera falla, matar el
    // proceso deja un "error MSB4166" (nodo cerrado) que no es de compilación.
    let estado;
    if (r.fallo) estado = 'detectada';
    else if (r.errorCompilacion) estado = 'NO COMPILA';
    else if (r.porTope) estado = 'TOPE';
    else if (r.pasaron === 0) estado = 'SIN PRUEBAS';
    else estado = 'NO detectada';
    resultados.push({ ...m, estado });
    escribir(`${estado.padEnd(12)} ${m.id} (${m.suite}) — ${m.desc}  ${contador(hechas, mutaciones.length)}`);
  }
  fs.rmSync(copia, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}

process.on('SIGINT', () => {
  for (const p of procesosVivos) matar(p);
  escribir('Cortado a mano.');
  escribir('salida=3');
  process.exit(3);
});

escribir(`Mutaciones ${nombreLista}: ${mutaciones.length} (suites ${suitesUsadas.join(', ')}), de a ${PARALELO}, con testigo  ${contador(0, mutaciones.length)}`);
fs.mkdirSync(trabajo, { recursive: true });

const cola = [...mutaciones];
const promesaTestigo = bucleTestigo();
await Promise.all(Array.from({ length: PARALELO }, (_, k) => trabajador(k, cola)));
mutacionesTerminadas = true;
await promesaTestigo;

// Limpiar las carpetas temporales que dejaron las pruebas cortadas a mitad.
for (const n of listarTempPruebas()) {
  if (tempAntes.has(n)) continue;
  try {
    fs.rmSync(path.join(os.tmpdir(), n), { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  } catch (ex) {
    escribir(`aviso: no se pudo borrar %TEMP%\\${n} (${ex.code})`);
  }
}

const malas = resultados.filter(r => r.estado !== 'detectada');
escribir('');
escribir(`Detectadas: ${resultados.length - malas.length}/${resultados.length}. ` +
  `Testigo: ${testigo.corridas} corridas, ${testigo.fallas} fallas. Tiempo: ${duracion(Date.now() - inicio)}.`);
for (const r of malas) escribir(`  ${r.estado}: ${r.id} — ${r.desc}`);
if (testigo.fallas > 0) escribir('LA CORRIDA NO VALE: el testigo falló.');
const codigo = testigo.fallas > 0 ? 1 : malas.length > 0 ? 1 : 0;
escribir(`salida=${codigo}`);
process.exit(codigo);
