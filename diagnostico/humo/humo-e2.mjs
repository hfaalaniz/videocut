// Prueba de humo de la app real (E2): arranca VideoCut.exe con el puerto de
// depuración de WebView2 y la maneja por CDP.
//
// Uso:  node diagnostico/humo/humo-e2.mjs
// Antes: dotnet build src/VideoCut.App
// Log:  diagnostico/logs/humo-e2.log (termina en "salida=N"); capturas en diagnostico/logs/humo-e2-*.png
//
// Solo mata los procesos que lanza (por PID, con su árbol).

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const exe = path.join(raiz, 'src', 'VideoCut.App', 'bin', 'Debug', 'net10.0-windows', 'VideoCut.exe');
const logs = path.join(raiz, 'diagnostico', 'logs');
const logPath = path.join(logs, 'humo-e2.log');
const unico = `${process.pid}-${Date.now()}`;
const muestras = path.join(os.tmpdir(), `videocut-humo-${unico}`);
// Carpeta de datos propia POR LANZAMIENTO: no toca la configuración del
// usuario, permite varias pruebas de humo a la vez, y evita que el WebView2
// del lanzamiento anterior (que tarda en soltar su carpeta al matarlo) impida
// arrancar al siguiente (medido el 29/11/2026 con carga: "No apareció la página").
const datos = path.join(os.tmpdir(), `videocut-humo-datos-${unico}`);
let lanzamientos = 0;

// vendor\ffmpeg subiendo carpetas: el script también corre desde las copias
// de diagnostico/romper/trabajo/.
function buscarFfmpeg() {
  for (let d = raiz; ; d = path.dirname(d)) {
    const f = path.join(d, 'vendor', 'ffmpeg', 'ffmpeg.exe');
    if (fs.existsSync(f)) return f;
    if (path.dirname(d) === d) throw new Error('No se encontró vendor\\ffmpeg\\ffmpeg.exe');
  }
}
const ffmpeg = buscarFfmpeg();

fs.mkdirSync(logs, { recursive: true });
fs.writeFileSync(logPath, '');
let fallas = 0;
const total = { n: 0 };

function escribir(l) { console.log(l); fs.appendFileSync(logPath, l + '\n'); }
function ok(cond, que, detalle = '') {
  total.n++;
  if (!cond) fallas++;
  escribir(`${cond ? 'ok   ' : 'FALLA'} ${que}${detalle ? '  — ' + detalle : ''}`);
  return cond;
}
const esperar = ms => new Promise(r => setTimeout(r, ms));

// ---- muestras --------------------------------------------------------------------

function generarMuestras() {
  fs.rmSync(muestras, { recursive: true, force: true });
  fs.mkdirSync(muestras, { recursive: true });
  const video = ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '60', '-keyint_min', '60', '-sc_threshold', '0'];
  const fuentes = ['-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=10', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=10'];
  const archivos = {
    mp4: path.join(muestras, 'muestra con espacios año #1.mp4'),
    mkv: path.join(muestras, 'muestra.mkv'),
    // En otra carpeta: obliga a cambiar el mapeo y recargar la página.
    mpg: path.join(muestras, 'otra carpeta', 'muestra.mpg'),
  };
  fs.mkdirSync(path.dirname(archivos.mpg), { recursive: true });
  const correr = args => {
    const r = spawnSync(ffmpeg, ['-hide_banner', '-v', 'error', '-y', ...args]);
    if (r.status !== 0) throw new Error('ffmpeg: ' + r.stderr);
  };
  correr([...fuentes, ...video, '-c:a', 'aac', archivos.mp4]);
  correr([...fuentes, ...video, '-c:a', 'aac', archivos.mkv]);
  correr([...fuentes, '-c:v', 'mpeg2video', '-q:v', '4', '-c:a', 'mp2', archivos.mpg]);
  return archivos;
}

// ---- CDP ---------------------------------------------------------------------------

function puertoLibre() {
  return new Promise((res, rej) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
    s.on('error', rej);
  });
}

async function conectar(puerto) {
  let pagina = null;
  for (let i = 0; i < 100 && !pagina; i++) {
    try {
      const lista = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
      pagina = lista.find(t => t.type === 'page' && t.url.includes('app.videocut'));
    } catch { /* todavía no levantó */ }
    if (!pagina) await esperar(200);
  }
  if (!pagina) throw new Error('No apareció la página de la app en el puerto de depuración.');

  const ws = new WebSocket(pagina.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pendientes = new Map();
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id && pendientes.has(m.id)) {
      const { res, rej } = pendientes.get(m.id);
      pendientes.delete(m.id);
      m.error ? rej(new Error(m.error.message)) : res(m.result);
    }
  };
  const cdp = (method, params = {}) => new Promise((res, rej) => {
    const n = ++id;
    pendientes.set(n, { res, rej });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const evaluar = async expr => {
    const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  return { cdp, evaluar, cerrar: () => ws.close() };
}

async function hasta(evaluar, expr, ms = 15000) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    try { if (await evaluar(expr)) return true; } catch { /* la página puede estar recargando */ }
    await esperar(150);
  }
  return false;
}

async function captura(cdp, nombre, tema) {
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: tema }] });
  await esperar(250);
  const r = await cdp('Page.captureScreenshot', { format: 'png' });
  const archivo = path.join(logs, `humo-e2-${nombre}-${tema}.png`);
  fs.writeFileSync(archivo, Buffer.from(r.data, 'base64'));
  await cdp('Emulation.setEmulatedMedia', { features: [] });
  return archivo;
}

async function soltar(cdp, archivo) {
  const data = { items: [], files: [archivo], dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', 'drop']) {
    await cdp('Input.dispatchDragEvent', { type, x: 400, y: 300, data });
  }
}

function lanzar(puerto, args) {
  const p = spawn(exe, args, {
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${puerto}`,
      VIDEOCUT_DATOS: path.join(datos, String(++lanzamientos)),
    },
    stdio: 'ignore',
  });
  return p;
}

function matar(p) {
  if (p && p.exitCode === null) spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' });
}

const verVideo = `(() => { const v = document.getElementById('video'); return { rs: v.readyState, t: v.currentTime, d: v.duration, err: v.error && v.error.code }; })()`;

async function saltar(evaluar, t) {
  return evaluar(`new Promise(res => {
    const v = document.getElementById('video');
    const listo = () => res(v.currentTime);
    v.addEventListener('seeked', listo, { once: true });
    v.currentTime = ${t};
    setTimeout(() => res(-1), 8000);
  })`);
}

// ---- recorrido -----------------------------------------------------------------------

if (!fs.existsSync(exe)) {
  escribir('No está compilada la app: dotnet build src/VideoCut.App');
  escribir('salida=2');
  process.exit(2);
}

const archivos = generarMuestras();
escribir('Muestras en ' + muestras);
const procesos = [];

try {
  // 1) Sin argumentos: pantalla vacía, después arrastrar los videos.
  {
    const puerto = await puertoLibre();
    const app = lanzar(puerto, []);
    procesos.push(app);
    const { cdp, evaluar, cerrar } = await conectar(puerto);

    ok(await hasta(evaluar, `document.body.dataset.estado === 'vacio'`), 'arranca vacía');
    escribir('captura: ' + await captura(cdp, 'vacia', 'light'));
    escribir('captura: ' + await captura(cdp, 'vacia', 'dark'));

    // MP4 arrastrado (nombre con espacios, ñ y #).
    await soltar(cdp, archivos.mp4);
    ok(await hasta(evaluar, `document.getElementById('nombre').textContent === ${JSON.stringify(path.basename(archivos.mp4))}`),
      'MP4 arrastrado: se abre', await evaluar(`document.getElementById('nombre').textContent`));
    ok(await hasta(evaluar, `document.body.dataset.keyframes === '5'`), 'MP4: 5 keyframes', await evaluar(`document.getElementById('keyframes').textContent`));
    ok(await hasta(evaluar, `document.getElementById('video').readyState >= 2`), 'MP4: el reproductor carga', JSON.stringify(await evaluar(verVideo)));
    const v = await evaluar(verVideo);
    ok(Math.abs(v.d - 10) < 0.1, 'MP4: duración 10 s en el reproductor', String(v.d));
    ok((await evaluar(`document.querySelectorAll('#pistas li').length`)) === 2, 'MP4: 2 pistas listadas');
    ok((await evaluar(`document.getElementById('detalle').textContent`)).includes('00:00:10.000'), 'MP4: detalle con la duración',
      await evaluar(`document.getElementById('detalle').textContent`));

    // Saltar: si el host virtual no atiende rangos, el salto no llega.
    const t1 = await saltar(evaluar, 7.3);
    ok(Math.abs(t1 - 7.3) < 0.05, 'MP4: salta a 7,3 s', String(t1));
    const t2 = await saltar(evaluar, 1.25);
    ok(Math.abs(t2 - 1.25) < 0.05, 'MP4: vuelve a 1,25 s', String(t2));
    ok(await hasta(evaluar, `document.getElementById('video').readyState >= 2`), 'MP4: muestra el cuadro después de saltar');
    ok(await evaluar(`document.getElementById('aviso').hidden`), 'MP4: sin aviso de error');
    escribir('captura: ' + await captura(cdp, 'mp4', 'light'));
    escribir('captura: ' + await captura(cdp, 'mp4', 'dark'));

    // MKV arrastrado, de la MISMA carpeta: no tiene que recargar la página.
    // Además se mide qué toma como 0 el <video> (para E2.4).
    await evaluar(`window.__marca = 'sin recargar'`);
    await soltar(cdp, archivos.mkv);
    ok(await hasta(evaluar, `document.getElementById('nombre').textContent === 'muestra.mkv'`), 'MKV arrastrado: se abre');
    ok(await evaluar(`window.__marca === 'sin recargar'`), 'MKV de la misma carpeta: la página no se recargó');
    ok(await hasta(evaluar, `document.body.dataset.keyframes === '5'`), 'MKV: 5 keyframes');
    ok(await hasta(evaluar, `document.getElementById('video').readyState >= 2`), 'MKV: el reproductor carga', JSON.stringify(await evaluar(verVideo)));
    const cero = await evaluar(`new Promise(res => {
      const v = document.getElementById('video');
      v.requestVideoFrameCallback((now, meta) => res({ mediaTime: meta.mediaTime, currentTime: v.currentTime, duration: v.duration }));
      v.currentTime = 0;
      setTimeout(() => res(null), 5000);
    })`);
    escribir('medición E2.4 — MKV (archivo empieza en -0,021 s): primer cuadro ' + JSON.stringify(cero));

    // MPG (MPEG-2) de OTRA carpeta: recarga la página. Chromium no lo
    // reproduce → aviso, pero el archivo se abre.
    await soltar(cdp, archivos.mpg);
    ok(await hasta(evaluar, `document.getElementById('nombre').textContent === 'muestra.mpg'`), 'MPG arrastrado: se abre');
    ok(await evaluar(`window.__marca === undefined`), 'MPG de otra carpeta: la página se recargó');
    ok(await hasta(evaluar, `!document.getElementById('aviso').hidden`), 'MPG: muestra el aviso de formato',
      await evaluar(`document.getElementById('aviso').textContent`));
    ok(await hasta(evaluar, `document.body.dataset.keyframes !== ''`), 'MPG: lee los keyframes igual',
      await evaluar(`document.getElementById('keyframes').textContent`));
    escribir('captura: ' + await captura(cdp, 'mpg', 'light'));

    cerrar();
    matar(app);
  }

  // 2) Con el video como argumento ("Abrir con…").
  {
    const puerto = await puertoLibre();
    const app = lanzar(puerto, [archivos.mkv]);
    procesos.push(app);
    const { evaluar, cerrar } = await conectar(puerto);
    ok(await hasta(evaluar, `document.getElementById('nombre').textContent === 'muestra.mkv'`), 'línea de comandos: abre el video');
    ok(await hasta(evaluar, `document.body.dataset.keyframes === '5'`), 'línea de comandos: lee los keyframes');
    cerrar();
    matar(app);
  }
} catch (ex) {
  ok(false, 'el recorrido se cortó', ex.message);
} finally {
  for (const p of procesos) matar(p);
  // La limpieza no decide el resultado: con carga, WebView2 tarda en soltar su
  // carpeta (EPERM, medido el 29/11/2026). Si no se puede, queda avisado y la
  // borra después el corredor de mutaciones (o la próxima limpieza de %TEMP%).
  for (const carpeta of [muestras, datos]) {
    try {
      fs.rmSync(carpeta, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
    } catch (ex) {
      escribir(`aviso: no se pudo borrar ${carpeta} (${ex.code}); no afecta el resultado`);
    }
  }
}

escribir('');
escribir(`${total.n - fallas}/${total.n} ok`);
escribir(`salida=${fallas === 0 ? 0 : 1}`);
process.exit(fallas === 0 ? 0 : 1);
