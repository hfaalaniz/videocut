// Verificación por rotura de las pruebas del motor.
//
// Cada mutación rompe UNA cosa en una COPIA del código (diagnostico/romper/trabajo/)
// y corre solo las pruebas que la tienen que detectar. Ningún archivo real se toca.
//
//   - 3 mutaciones en paralelo, cada una en su copia.
//   - Corte en la primera falla: apenas aparece un [FAIL] se mata ese proceso
//     (solo el propio, por PID) y la mutación cuenta como detectada.
//   - Testigo: una copia SIN mutar corre la suite entera en bucle mientras
//     duran las mutaciones. Si falla una sola vez, la corrida no vale.
//
// Uso:  node diagnostico/romper/romper.mjs [--solo id1,id2]
// Log:  diagnostico/logs/romper_e1.log  (termina en "salida=N"; 0 = todo bien)

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mutaciones as todas } from './mutaciones-e1.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '..', '..');
const trabajo = path.join(aqui, 'trabajo');
const logs = path.join(raiz, 'diagnostico', 'logs');
const logsDetalle = path.join(logs, 'romper');
const logPath = path.join(logs, 'romper_e1.log');
const PARALELO = 3;
const TOPE_MS = 5 * 60 * 1000;

const soloArg = process.argv.indexOf('--solo');
const solo = soloArg > 0 ? process.argv[soloArg + 1].split(',') : null;
const mutaciones = solo ? todas.filter(m => solo.includes(m.id)) : todas;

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
    return fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('videocut-pruebas-'));
  } catch { return []; }
}

// ---- copias ---------------------------------------------------------------

function copiar(destino) {
  fs.rmSync(destino, { recursive: true, force: true });
  fs.mkdirSync(destino, { recursive: true });
  const filtro = origen => !/[\\/](bin|obj|TestResults)$/.test(origen);
  for (const parte of ['src', 'tests']) {
    fs.cpSync(path.join(raiz, parte), path.join(destino, parte), { recursive: true, filter: filtro });
  }
  fs.copyFileSync(path.join(raiz, 'VideoCut.sln'), path.join(destino, 'VideoCut.sln'));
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

// ---- correr dotnet test -----------------------------------------------------

const procesosVivos = new Set();

function matar(p) {
  if (p.exitCode === null) spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' });
}

function correr(copia, filtro, cortarEnFalla, archivoLog) {
  return new Promise(resolve => {
    const args = ['test', path.join(copia, 'tests', 'VideoCut.Core.Tests'),
      '--logger', 'console;verbosity=normal', '-p:UseSharedCompilation=false'];
    if (filtro) args.push('--filter', filtro);
    const p = spawn('dotnet', args, {
      cwd: copia,
      env: { ...process.env, MSBUILDDISABLENODEREUSE: '1', DOTNET_CLI_TELEMETRY_OPTOUT: '1' },
    });
    procesosVivos.add(p);
    let salida = '';
    let fallo = false;
    let porTope = false;
    const tope = setTimeout(() => { porTope = true; matar(p); }, TOPE_MS);
    const leer = d => {
      salida += d.toString();
      if (!fallo && /\[FAIL\]/.test(salida)) {
        fallo = true;
        if (cortarEnFalla) matar(p);
      }
    };
    p.stdout.on('data', leer);
    p.stderr.on('data', leer);
    p.on('close', codigo => {
      clearTimeout(tope);
      procesosVivos.delete(p);
      fs.writeFileSync(archivoLog, salida);
      const pasaron = (salida.match(/^\s+(Correctas|Passed)\s/gm) || []).length;
      const errorCompilacion = /error CS\d+/.test(salida);
      resolve({ fallo, porTope, codigo, pasaron, errorCompilacion });
    });
  });
}

// ---- testigo -----------------------------------------------------------------

let mutacionesTerminadas = false;
const testigo = { corridas: 0, fallas: 0 };

async function bucleTestigo() {
  const copia = path.join(trabajo, `testigo_${process.pid}`);
  copiar(copia);
  while (true) {
    const n = testigo.corridas + 1;
    const r = await correr(copia, null, false, path.join(logsDetalle, `testigo_${n}.txt`));
    testigo.corridas = n;
    if (r.fallo || r.codigo !== 0 || r.pasaron === 0) {
      testigo.fallas++;
      escribir(`TESTIGO FALLÓ en la corrida ${n} (código ${r.codigo}, ${r.pasaron} pasaron${r.porTope ? ', por tope' : ''}): ver logs/romper/testigo_${n}.txt`);
    } else {
      escribir(`testigo ok, corrida ${n} (${r.pasaron} pruebas)`);
    }
    // Al menos una corrida completa, y seguir mientras haya mutaciones.
    if (mutacionesTerminadas) break;
  }
  fs.rmSync(copia, { recursive: true, force: true });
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
    const r = await correr(copia, m.filtro, true, path.join(logsDetalle, `${m.id}.txt`));
    hechas++;
    let estado;
    if (r.errorCompilacion) estado = 'NO COMPILA';
    else if (r.porTope) estado = 'TOPE';
    else if (r.fallo) estado = 'detectada';
    else if (r.pasaron === 0) estado = 'SIN PRUEBAS';
    else estado = 'NO detectada';
    resultados.push({ ...m, estado });
    escribir(`${estado.padEnd(12)} ${m.id} — ${m.desc}  ${contador(hechas, mutaciones.length)}`);
  }
  fs.rmSync(copia, { recursive: true, force: true });
}

process.on('SIGINT', () => {
  for (const p of procesosVivos) matar(p);
  escribir('Cortado a mano.');
  escribir('salida=3');
  process.exit(3);
});

escribir(`Mutaciones E1: ${mutaciones.length}, de a ${PARALELO}, con testigo  ${contador(0, mutaciones.length)}`);
fs.mkdirSync(trabajo, { recursive: true });

const cola = [...mutaciones];
const promesaTestigo = bucleTestigo();
await Promise.all(Array.from({ length: PARALELO }, (_, k) => trabajador(k, cola)));
mutacionesTerminadas = true;
await promesaTestigo;

// Limpiar las carpetas temporales que dejaron las pruebas cortadas a mitad.
for (const n of listarTempPruebas()) {
  if (!tempAntes.has(n)) fs.rmSync(path.join(os.tmpdir(), n), { recursive: true, force: true });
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
