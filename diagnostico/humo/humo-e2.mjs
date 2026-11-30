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
  // E2.4: archivo que empieza en ≈3 s (como las grabaciones de TV): el
  // reproductor usa tiempos absolutos y la app relativos.
  archivos.mas3 = path.join(muestras, 'corrido 3 s.mp4');
  correr(['-i', archivos.mp4, '-c', 'copy', '-output_ts_offset', '3', archivos.mas3]);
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

function lanzar(puerto, args, entornoExtra = {}) {
  const p = spawn(exe, args, {
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${puerto}`,
      VIDEOCUT_DATOS: path.join(datos, String(++lanzamientos)),
      ...entornoExtra,
    },
    stdio: 'ignore',
  });
  return p;
}

function matar(p) {
  if (p && p.exitCode === null) spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' });
}

// ---- splash: las ventanas de la app ----------------------------------------------

/**
 * Vigía de ventanas (diagnostico/humo/ventanas.ps1): desde CDP no se ven las
 * ventanas de WinForms. Se arranca ANTES de lanzar la app (compilar su parte de
 * Windows tarda) y después se le pasa el PID; junta, cada 100 ms, los tamaños
 * de las ventanas visibles de ESE proceso (sin títulos ni otros programas).
 */
async function vigiaDeVentanas(segundos = 40) {
  const ps = spawn('pwsh', ['-NoProfile', '-NonInteractive', '-File', path.join(raiz, 'diagnostico', 'humo', 'ventanas.ps1'), '-Segundos', String(segundos)],
    { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  const muestras = [];
  let resto = '';
  let avisarListo;
  const listo = new Promise(r => { avisarListo = r; });
  ps.stdout.on('data', d => {
    resto += d;
    for (let i; (i = resto.indexOf('\n')) >= 0;) {
      const linea = resto.slice(0, i).trim();
      resto = resto.slice(i + 1);
      if (linea === 'listo') { avisarListo(true); continue; }
      if (!linea) continue;
      const [ms, lista = ''] = linea.split(' ');
      muestras.push({ ms: Number(ms), ventanas: lista ? lista.split(';').map(s => { const [w, h] = s.split('x').map(Number); return { w, h }; }) : [] });
    }
  });
  const arranco = await Promise.race([listo, esperar(30000).then(() => false)]);
  return {
    arranco,
    muestras,
    seguir(pid) { ps.stdin.write(`${pid}\n`); },
    terminar() { matar(ps); },
    /** Los cambios de estado, para el detalle de una falla. */
    resumen() {
      const partes = [];
      let antes = null;
      for (const m of muestras) {
        const ahora = m.ventanas.map(v => `${v.w}x${v.h}`).join('+') || '-';
        if (ahora !== antes) partes.push(`${m.ms}ms ${ahora}`);
        antes = ahora;
      }
      return partes.join(' | ');
    },
  };
}

// El splash mide 480×260 (1,85:1, a cualquier escala de pantalla); la ventana
// principal, 1184×761 más el borde (≈1,5:1).
const esSplash = v => v.w / v.h > 1.75 && v.w / v.h < 1.95;

/** Espera el fundido de salida y revisa que el splash apareció y se fue. */
async function revisarSplash(vigia, cuando) {
  ok(vigia.arranco, `splash (${cuando}): el vigía de ventanas arrancó`);
  if (!vigia.arranco) return;
  const fin = Date.now() + 3000;
  const soloLaPrincipal = () => {
    const ultimas = vigia.muestras.slice(-3);
    return ultimas.length === 3 && ultimas.every(m => m.ventanas.length === 1 && !m.ventanas.some(esSplash));
  };
  while (Date.now() < fin && !soloLaPrincipal()) await esperar(100);
  ok(vigia.muestras.some(m => m.ventanas.some(esSplash)), `splash (${cuando}): aparece al arrancar`, vigia.resumen());
  ok(soloLaPrincipal(), `splash (${cuando}): con el editor listo queda solo la ventana principal`, vigia.resumen());
}

const verVideo = `(() => { const v = document.getElementById('video'); return { rs: v.readyState, t: v.currentTime, d: v.duration, err: v.error && v.error.code }; })()`;

// ---- entrada real por CDP (E2.2) -------------------------------------------------

const TECLAS = {
  i: { code: 'KeyI', vk: 73, text: 'i' },
  o: { code: 'KeyO', vk: 79, text: 'o' },
  l: { code: 'KeyL', vk: 76, text: 'l' },
  ' ': { code: 'Space', vk: 32, text: ' ' },
  ArrowLeft: { code: 'ArrowLeft', vk: 37 },
  ArrowUp: { code: 'ArrowUp', vk: 38 },
  ArrowRight: { code: 'ArrowRight', vk: 39 },
  ArrowDown: { code: 'ArrowDown', vk: 40 },
  Enter: { code: 'Enter', vk: 13, text: '\r' },
  Escape: { code: 'Escape', vk: 27 },
  e: { code: 'KeyE', vk: 69 },   // se usa con Ctrl: sin texto
};

async function tecla(cdp, key, { shift = false, ctrl = false } = {}) {
  const d = TECLAS[key];
  const base = { key, code: d.code, windowsVirtualKeyCode: d.vk, nativeVirtualKeyCode: d.vk, modifiers: (shift ? 8 : 0) | (ctrl ? 2 : 0) };
  await cdp('Input.dispatchKeyEvent', { type: d.text ? 'keyDown' : 'rawKeyDown', ...base, ...(d.text ? { text: d.text, unmodifiedText: d.text } : {}) });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  await esperar(60);
}

async function escribirEnCampo(cdp, evaluar, id, texto) {
  await evaluar(`document.getElementById('${id}').focus()`);
  await cdp('Input.insertText', { text: texto });
}

async function rectDe(evaluar, id) {
  return evaluar(`(() => { const r = document.getElementById('${id}').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
}

async function mouse(cdp, type, x, y, extra = {}) {
  await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra });
}

const est = `window.__videocut.estado()`;

async function recorridoE22(cdp, evaluar) {
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  ok(await evaluar(`getComputedStyle(document.getElementById('controles')).display !== 'none'`), 'E2.2: se ven los controles y la línea de tiempo');
  let s = await evaluar(est);
  ok(s.marcas.inicio === 0 && Math.abs(s.marcas.fin - 10) < 0.01, 'E2.2: al abrir, el tramo es el video entero', JSON.stringify(s.marcas));

  // Marcas con I / O y la nota del keyframe
  await saltar(evaluar, 3.5);
  await tecla(cdp, 'i');
  s = await evaluar(est);
  ok(Math.abs(s.marcas.inicio - 3.5) < 0.01, 'E2.2: I marca el inicio en el cabezal', String(s.marcas.inicio));
  ok((await evaluar(`document.getElementById('campoInicio').value`)) === '00:00:03.500', 'E2.2: el campo de inicio muestra 00:00:03.500');
  ok(Math.abs(s.real.inicio - 2) < 0.001, 'E2.2: el corte real arranca en el keyframe de 2 s', String(s.real.inicio));
  const nota = await evaluar(`(() => { const n = document.getElementById('notaCorte'); return n.classList.contains('oculta') ? '' : n.textContent; })()`);
  ok(nota.includes('00:00:02.000') && nota.includes('1,500'), 'E2.2: la nota avisa que arranca 1,5 s antes', nota);

  await saltar(evaluar, 7.0);
  await tecla(cdp, 'o');
  s = await evaluar(est);
  ok(Math.abs(s.marcas.fin - 7) < 0.01, 'E2.2: O marca el fin', String(s.marcas.fin));
  ok((await evaluar(`document.getElementById('duracionTramo').textContent`)) === '00:00:03.500', 'E2.2: la duración del tramo es 3,5 s');

  // Campos de tiempo
  await escribirEnCampo(cdp, evaluar, 'campoFin', '8,25');
  await tecla(cdp, 'Enter');
  s = await evaluar(est);
  ok(Math.abs(s.marcas.fin - 8.25) < 0.001, 'E2.2: escribir "8,25" + Enter pone el fin', String(s.marcas.fin));
  await escribirEnCampo(cdp, evaluar, 'campoFin', 'abc');
  await tecla(cdp, 'Enter');
  ok(await evaluar(`document.getElementById('campoFin').classList.contains('invalido')`), 'E2.2: un tiempo inválido marca el campo');
  ok(Math.abs((await evaluar(est)).marcas.fin - 8.25) < 0.001, 'E2.2: un tiempo inválido no cambia el fin');
  await tecla(cdp, 'Escape');
  ok((await evaluar(`document.getElementById('campoFin').value`)) === '00:00:08.250', 'E2.2: Escape deja el campo como estaba',
    await evaluar(`document.getElementById('campoFin').value`));
  escribir('captura: ' + await captura(cdp, 'linea', 'light'));
  escribir('captura: ' + await captura(cdp, 'linea', 'dark'));

  await saltar(evaluar, 4.0);
  await tecla(cdp, 'i');
  ok(await evaluar(`document.getElementById('notaCorte').classList.contains('oculta')`), 'E2.2: con el inicio en un keyframe no hay nota');

  // Navegación
  await saltar(evaluar, 1.0);
  await tecla(cdp, 'ArrowRight');
  await esperar(200);
  s = await evaluar(est);
  ok(Math.floor(s.actual * 30 + 1e-6) === 31, 'E2.2: → avanza un cuadro', String(s.actual));
  await tecla(cdp, 'ArrowLeft');
  await esperar(200);
  s = await evaluar(est);
  ok(Math.floor(s.actual * 30 + 1e-6) === 30, 'E2.2: ← retrocede un cuadro', String(s.actual));
  await tecla(cdp, 'ArrowRight', { shift: true });
  await esperar(200);
  s = await evaluar(est);
  ok(Math.abs(s.actual - 2.0) < 0.01, 'E2.2: Shift+→ avanza un segundo', String(s.actual));
  await tecla(cdp, 'ArrowDown');
  await esperar(200);
  s = await evaluar(est);
  ok(Math.abs(s.actual - 4.0) < 0.01, 'E2.2: ↓ va al keyframe siguiente', String(s.actual));
  await tecla(cdp, 'ArrowUp');
  await esperar(200);
  s = await evaluar(est);
  ok(Math.abs(s.actual - 2.0) < 0.01, 'E2.2: ↑ va al keyframe anterior', String(s.actual));

  // Bucle: tramo 2,5–3,2 → corte real desde 2,0. Reproduce y no sale de ahí.
  await saltar(evaluar, 2.5);
  await tecla(cdp, 'i');
  await saltar(evaluar, 3.2);
  await tecla(cdp, 'o');
  await tecla(cdp, 'l');
  const muestras = [];
  for (let i = 0; i < 30; i++) {
    await esperar(100);
    muestras.push(await evaluar(est));
  }
  const tiempos = muestras.map(m => m.actual);
  ok(muestras.every(m => m.bucle) && muestras.some(m => !m.pausado), 'E2.2: L activa el bucle y reproduce');
  ok(tiempos.every(t => t >= 1.95 && t <= 3.35), 'E2.2: el bucle no sale del tramo real (2,0–3,2)',
    `mín ${Math.min(...tiempos).toFixed(3)} máx ${Math.max(...tiempos).toFixed(3)}`);
  // Al apretar L el cabezal estaba en el fin y salta al keyframe para empezar:
  // ese primer pasaje no prueba la vuelta. Se mira lo que viene después de la
  // primera vuelta (cuando el tiempo retrocede). 29/11/2026: la mutación
  // "bucle-desde-marca" pasaba con la versión que miraba todo.
  const vuelta = tiempos.findIndex((t, i) => i > 0 && t < tiempos[i - 1] - 0.3);
  const despues = vuelta > 0 ? tiempos.slice(vuelta) : [];
  ok(despues.length > 0 && despues.some(t => t < 2.45), 'E2.2: al dar la vuelta, el bucle vuelve al keyframe (antes de la marca)',
    vuelta > 0 ? `después de la vuelta: mín ${Math.min(...despues).toFixed(3)}` : 'no dio ninguna vuelta');
  await tecla(cdp, ' ');
  await esperar(200);
  ok((await evaluar(est)).pausado, 'E2.2: Espacio pausa');

  // Empezar de nuevo
  await evaluar(`document.getElementById('botonReiniciar').click()`);
  s = await evaluar(est);
  ok(s.marcas.inicio === 0 && Math.abs(s.marcas.fin - 10) < 0.01 && !s.bucle, 'E2.2: Empezar de nuevo vuelve al video entero', JSON.stringify(s.marcas));

  // Clic en la línea de tiempo (vista entera: el centro es 5 s)
  const r = await rectDe(evaluar, 'linea');
  const y = r.y + r.h * 0.7;
  await mouse(cdp, 'mousePressed', r.x + r.w / 2, y);
  await mouse(cdp, 'mouseReleased', r.x + r.w / 2, y);
  await esperar(300);
  s = await evaluar(est);
  ok(Math.abs(s.actual - 5) < 0.15, 'E2.2: clic en el medio de la línea va a 5 s', String(s.actual));

  // Arrastrar la marca de inicio (en 0, borde izquierdo) hasta el 30 %
  await mouse(cdp, 'mousePressed', r.x + 2, y);
  await mouse(cdp, 'mouseMoved', r.x + r.w * 0.15, y);
  await mouse(cdp, 'mouseMoved', r.x + r.w * 0.3, y);
  await mouse(cdp, 'mouseReleased', r.x + r.w * 0.3, y);
  await esperar(200);
  s = await evaluar(est);
  ok(Math.abs(s.marcas.inicio - 3) < 0.15, 'E2.2: arrastrar la marca de inicio la mueve', String(s.marcas.inicio));

  // Al arrastrar, el inicio dejó de caer en un keyframe y apareció la nota:
  // la línea de tiempo no se tiene que haber movido (29/11/2026: saltaba).
  ok(!(await evaluar(`document.getElementById('notaCorte').classList.contains('oculta')`)), 'E2.2: tras el arrastre se ve la nota del keyframe');
  const r2 = await rectDe(evaluar, 'linea');
  ok(Math.abs(r2.y - r.y) < 0.5 && Math.abs(r2.h - r.h) < 0.5, 'E2.2: la línea de tiempo no se mueve cuando aparece la nota',
    `antes y=${r.y.toFixed(1)} h=${r.h.toFixed(1)}, después y=${r2.y.toFixed(1)} h=${r2.h.toFixed(1)}`);

  // Rueda: acerca alrededor del mouse (con la posición medida de nuevo)
  const y2 = r2.y + r2.h * 0.7;
  ok((await evaluar(`document.elementFromPoint(${r2.x + r2.w / 2}, ${y2})?.id`)) === 'linea', 'E2.2: la rueda apunta a la línea de tiempo');
  await cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: r2.x + r2.w / 2, y: y2, deltaX: 0, deltaY: -300 });
  await esperar(200);
  s = await evaluar(est);
  ok(s.vista.fin - s.vista.inicio < 9.9, 'E2.2: la rueda acerca la línea de tiempo', JSON.stringify(s.vista));
}

// ---- E2.4: el cuadro que se ve ----------------------------------------------------

/**
 * Va a un tiempo DE LA APP y devuelve el tiempo (en el reproductor) del cuadro
 * que se muestra de verdad. Antes pasa por otro punto: si el cabezal ya está
 * ahí, no se presenta ningún cuadro nuevo.
 */
async function cuadroMostrado(evaluar, rel) {
  await evaluar(`window.__videocut.irA(${rel} > 1 ? 0.5 : 3)`);
  await esperar(400);
  return evaluar(`new Promise(res => {
    const v = document.getElementById('video');
    let listo = false;
    v.requestVideoFrameCallback((n, meta) => { listo = true; res({ mediaTime: meta.mediaTime, offset: window.__videocut.estado().offset }); });
    window.__videocut.irA(${rel});
    setTimeout(() => { if (!listo) res(null); }, 5000);
  })`);
}

// ---- E2.3: exportar -------------------------------------------------------------

function ffprobeDuracion(archivo) {
  const ffprobe = path.join(path.dirname(ffmpeg), 'ffprobe.exe');
  const r = spawnSync(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', archivo]);
  return r.status === 0 ? Number(String(r.stdout).trim()) : NaN;
}

// Cuántos paquetes de video tiene el archivo. La duración del archivo no alcanza: el
// audio la sostiene aunque el video quede con 2 cuadros (E3.0c).
function ffprobePaquetesVideo(archivo) {
  const ffprobe = path.join(path.dirname(ffmpeg), 'ffprobe.exe');
  const r = spawnSync(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-count_packets', '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', archivo]);
  return r.status === 0 ? Number(String(r.stdout).trim()) : NaN;
}

const panel = `(() => { const p = document.getElementById('exportacion'); return { visible: !p.hidden, estado: p.dataset.estado || '',
  titulo: document.getElementById('exportacionTitulo').textContent, detalle: document.getElementById('exportacionDetalle').textContent }; })()`;

async function recorridoE23(cdp, evaluar, salida) {
  ok(await evaluar(`!document.getElementById('botonExportar').disabled`), 'E2.3: con los keyframes leídos se puede exportar');
  await evaluar(`document.getElementById('botonReiniciar').click()`);
  await saltar(evaluar, 3.5);
  await tecla(cdp, 'i');
  await saltar(evaluar, 7.0);
  await tecla(cdp, 'o');

  // Ctrl+E con el inicio fuera de un keyframe: aviso. Cancelar no guarda nada.
  await tecla(cdp, 'e', { ctrl: true });
  ok(await hasta(evaluar, `document.getElementById('dialogoKeyframe').open`, 3000), 'E2.3: Ctrl+E con el inicio fuera de un keyframe muestra el aviso');
  const texto = await evaluar(`document.getElementById('dialogoKeyframeTexto').textContent`);
  ok(texto.includes('00:00:03.500') && texto.includes('00:00:02.000') && texto.includes('1,500'), 'E2.3: el aviso dice la marca, el keyframe y cuánto antes', texto);
  await evaluar(`document.getElementById('botonDialogoCancelar').click()`);
  await esperar(500);
  ok(!(await evaluar(`document.getElementById('dialogoKeyframe').open`)), 'E2.3: Cancelar cierra el aviso');
  ok(!fs.existsSync(salida), 'E2.3: cancelar el aviso no exporta nada');

  // Exportar igual
  await evaluar(`document.getElementById('botonExportar').click()`);
  ok(await hasta(evaluar, `document.getElementById('dialogoKeyframe').open`, 3000), 'E2.3: el botón Exportar también avisa');
  await evaluar(`document.getElementById('botonDialogoExportar').click()`);
  ok(await hasta(evaluar, `document.getElementById('exportacion').dataset.estado === 'done'`, 20000), 'E2.3: la exportación termina', JSON.stringify(await evaluar(panel)));
  const p = await evaluar(panel);
  ok(p.titulo === 'Listo: ' + path.basename(salida), 'E2.3: el panel dice el nombre del archivo', p.titulo);
  ok(p.detalle.includes('arranca en 00:00:02.000') && p.detalle.includes('1,500 s antes'), 'E2.3: el panel dice dónde arranca de verdad', p.detalle);
  ok(/termina en 00:00:07\.\d{3}/.test(p.detalle), 'E2.3: el panel dice dónde termina de verdad', p.detalle);
  ok(fs.existsSync(salida), 'E2.3: el archivo existe');
  const dur = ffprobeDuracion(salida);
  ok(Math.abs(dur - 5.1) < 0.15, 'E2.3: el archivo dura lo que dice el panel (≈5,1 s)', String(dur));
  ok(await evaluar(`!document.getElementById('botonMostrarSalida').hidden`), 'E2.3: ofrece mostrarlo en la carpeta');
  escribir('captura: ' + await captura(cdp, 'exportado', 'light'));
  escribir('captura: ' + await captura(cdp, 'exportado', 'dark'));

  // Con el inicio en un keyframe no hay aviso: exporta directo.
  fs.rmSync(salida, { force: true });
  await saltar(evaluar, 4.0);
  await tecla(cdp, 'i');
  await evaluar(`document.getElementById('botonExportar').click()`);
  await esperar(150);
  ok(!(await evaluar(`document.getElementById('dialogoKeyframe').open`)), 'E2.3: con el inicio en un keyframe no hay aviso');
  ok(await hasta(evaluar, `document.getElementById('exportacion').dataset.estado === 'done' && document.getElementById('exportacionDetalle').textContent.includes('arranca en 00:00:04.000')`, 20000),
    'E2.3: exporta directo desde el keyframe', JSON.stringify(await evaluar(panel)));
  ok(Math.abs(ffprobeDuracion(salida) - 3.1) < 0.15, 'E2.3: el segundo archivo dura ≈3,1 s', String(ffprobeDuracion(salida)));
  await evaluar(`document.getElementById('botonCerrarExportacion').click()`);
  ok(await evaluar(`document.getElementById('exportacion').hidden`), 'E2.3: Cerrar oculta el panel');
}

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
const vigias = [];

try {
  // 1) Sin argumentos: pantalla vacía, después arrastrar los videos.
  {
    const puerto = await puertoLibre();
    const salida = path.join(muestras, 'exportado.mp4');
    const vigia = await vigiaDeVentanas();
    vigias.push(vigia);
    const app = lanzar(puerto, [], { VIDEOCUT_SALIDA_PRUEBA: salida });
    procesos.push(app);
    vigia.seguir(app.pid);
    const { cdp, evaluar, cerrar } = await conectar(puerto);

    ok(await hasta(evaluar, `document.body.dataset.estado === 'vacio'`), 'arranca vacía');
    await revisarSplash(vigia, 'sin argumento');
    vigia.terminar();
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

    await recorridoE22(cdp, evaluar);
    await recorridoE23(cdp, evaluar, salida);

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
    // El keyframe "de 2 s" es 2,021 para la app (relativo) y 2,000 en el archivo.
    let kf = (await evaluar(est)).keyframes;
    ok(Math.abs(kf[1] - 2.021) < 0.001, 'E2.4: MKV: la app ve el keyframe en 2,021 (relativo)', String(kf[1]));
    let c = await cuadroMostrado(evaluar, kf[1]);
    ok(c && Math.abs(c.mediaTime - 2.0) < 0.002, 'E2.4: MKV: ir a 2,021 muestra el cuadro del keyframe (2,000 en el archivo)', JSON.stringify(c));
    // Cuadro a cuadro con desfase: el paso va en la grilla del archivo. Si se
    // calculara en tiempo de la app, → quedaría trabado en el mismo cuadro.
    // void: evaluar espera promesas (awaitPromise). Sin void, esta evaluación
    // esperaba los 4 s y la tecla llegaba cuando ya nadie escuchaba
    // (medido con diagnostico/humo/medir-cuadro-mkv.mjs).
    const proximoCuadro = `void (window.__cuadro = new Promise(res => {
      document.getElementById('video').requestVideoFrameCallback((n, meta) => res(meta.mediaTime));
      setTimeout(() => res(null), 4000);
    }))`;
    await evaluar(proximoCuadro);
    await tecla(cdp, 'ArrowRight');
    const adelante = await evaluar(`window.__cuadro`);
    ok(adelante !== null && Math.abs(adelante - 2 - 1 / 30) < 0.002, 'E2.4: MKV: → desde el keyframe muestra el cuadro siguiente (2,033 en el archivo)', String(adelante));
    await evaluar(proximoCuadro);
    await tecla(cdp, 'ArrowLeft');
    const atras = await evaluar(`window.__cuadro`);
    ok(atras !== null && Math.abs(atras - 2.0) < 0.002, 'E2.4: MKV: ← vuelve al keyframe (2,000 en el archivo)', String(atras));

    // MP4 que empieza en ≈3 s: sin el desfase quedaría todo 3 s corrido.
    await soltar(cdp, archivos.mas3);
    ok(await hasta(evaluar, `document.getElementById('nombre').textContent === ${JSON.stringify(path.basename(archivos.mas3))} && document.body.dataset.keyframes === '5'`),
      'E2.4: abre el MP4 corrido 3 s');
    ok(await hasta(evaluar, `document.getElementById('video').readyState >= 2`), 'E2.4: MP4 corrido: el reproductor carga');
    kf = (await evaluar(est)).keyframes;
    c = await cuadroMostrado(evaluar, kf[1]);
    ok(c && Math.abs(c.mediaTime - 5.0) < 0.002, 'E2.4: MP4 corrido: ir al 2.º keyframe muestra ese cuadro (5,000 en el archivo)',
      `keyframe ${kf[1]} → ${JSON.stringify(c)}`);
    await evaluar(`document.getElementById('botonReiniciar').click()`);
    await evaluar(`window.__videocut.irA(${kf[1]})`);
    await esperar(300);
    await tecla(cdp, 'i');
    await evaluar(`window.__videocut.irA(${kf[2]})`);
    await esperar(300);
    await tecla(cdp, 'o');
    fs.rmSync(salida, { force: true });
    // El panel guarda el estado de la exportación anterior ("done"): se limpia
    // para esperar el "done" de ESTA (si no, la espera se cumple al instante).
    await evaluar(`document.getElementById('exportacion').dataset.estado = ''`);
    await evaluar(`document.getElementById('botonExportar').click()`);
    ok(await hasta(evaluar, `document.getElementById('exportacion').dataset.estado === 'done'`, 20000), 'E2.4: MP4 corrido: exporta el tramo entre dos keyframes',
      JSON.stringify(await evaluar(panel)));
    const durCorrido = ffprobeDuracion(salida);
    ok(Math.abs(durCorrido - 2.0) < 0.15, 'E2.4: MP4 corrido: el archivo dura lo marcado (≈2 s), no 3 s corrido', String(durCorrido));
    // 2 s a 30 cps: los 60 cuadros del tramo (y unos pocos más por los B-frames).
    const cuadrosCorrido = ffprobePaquetesVideo(salida);
    ok(cuadrosCorrido >= 60, 'E3.0c: MP4 corrido: el video exportado tiene todos los cuadros del tramo (≥ 60)', String(cuadrosCorrido));
    await evaluar(`document.getElementById('botonCerrarExportacion').click()`);

    // MPG (MPEG-2) de OTRA carpeta: recarga la página. Chromium no lo
    // reproduce → aviso, pero el archivo se abre.
    await soltar(cdp, archivos.mpg);
    ok(await hasta(evaluar, `document.getElementById('nombre').textContent === 'muestra.mpg'`), 'MPG arrastrado: se abre');
    ok(await evaluar(`window.__marca === undefined`), 'MPG de otra carpeta: la página se recargó');
    ok(await hasta(evaluar, `document.body.dataset.keyframes !== ''`), 'MPG: lee los keyframes igual',
      await evaluar(`document.getElementById('keyframes').textContent`));
    // E2.4: el visor no lee MPEG-2 → vista previa (en vez del aviso).
    ok(await hasta(evaluar, `window.__videocut.estado().vistaPrevia && document.getElementById('video').readyState >= 2`, 60000),
      'E2.4: MPG: se arma la vista previa y se reproduce', JSON.stringify(await evaluar(verVideo)));
    ok(await evaluar(`!document.getElementById('etiquetaVista').hidden && document.getElementById('preparando').hidden`),
      'E2.4: MPG: se ve la etiqueta de vista previa y no la capa de "preparando"');
    ok(await evaluar(`document.getElementById('aviso').hidden`), 'E2.4: MPG: sin aviso de error',
      await evaluar(`document.getElementById('aviso').textContent`));
    const kfMpg = (await evaluar(est)).keyframes;
    const cMpg = await cuadroMostrado(evaluar, kfMpg[2]);
    ok(cMpg && Math.abs(cMpg.mediaTime - cMpg.offset - kfMpg[2]) < 0.002,
      'E2.4: MPG: ir a un keyframe muestra ese cuadro en la vista previa (con el desfase medido)', `keyframe ${kfMpg[2]} → ${JSON.stringify(cMpg)}`);
    escribir('captura: ' + await captura(cdp, 'mpg', 'light'));
    escribir('captura: ' + await captura(cdp, 'mpg', 'dark'));

    cerrar();
    matar(app);
  }

  // 2) Con el video como argumento ("Abrir con…").
  {
    const puerto = await puertoLibre();
    const vigia = await vigiaDeVentanas();
    vigias.push(vigia);
    const app = lanzar(puerto, [archivos.mkv]);
    procesos.push(app);
    vigia.seguir(app.pid);
    const { evaluar, cerrar } = await conectar(puerto);
    ok(await hasta(evaluar, `document.getElementById('nombre').textContent === 'muestra.mkv'`), 'línea de comandos: abre el video');
    // La carpeta del video se mapea antes de la primera navegación: abrirlo no recarga.
    ok(await evaluar(`performance.getEntriesByType('navigation')[0].type`) === 'navigate', 'línea de comandos: abre sin recargar la página',
      await evaluar(`performance.getEntriesByType('navigation')[0].type`));
    await revisarSplash(vigia, 'línea de comandos');
    vigia.terminar();
    ok(await hasta(evaluar, `document.body.dataset.keyframes === '5'`), 'línea de comandos: lee los keyframes');
    cerrar();
    matar(app);
  }

  // 3) Exportar sobre el propio original: se rechaza y el original no cambia.
  {
    const puerto = await puertoLibre();
    const antes = fs.statSync(archivos.mkv).size;
    const app = lanzar(puerto, [archivos.mkv], { VIDEOCUT_SALIDA_PRUEBA: archivos.mkv });
    procesos.push(app);
    const { evaluar, cerrar } = await conectar(puerto);
    ok(await hasta(evaluar, `document.body.dataset.keyframes === '5'`), 'E2.3: abre el MKV para exportar sobre sí mismo');
    await evaluar(`document.getElementById('botonExportar').click()`);
    ok(await hasta(evaluar, `document.getElementById('exportacion').dataset.estado === 'error'`, 10000), 'E2.3: guardar sobre el original da error',
      JSON.stringify(await evaluar(panel)));
    ok((await evaluar(panel)).detalle.includes('original'), 'E2.3: el error lo explica', (await evaluar(panel)).detalle);
    ok(fs.statSync(archivos.mkv).size === antes, 'E2.3: el original no cambió');
    cerrar();
    matar(app);
  }
} catch (ex) {
  ok(false, 'el recorrido se cortó', ex.message);
} finally {
  for (const v of vigias) v.terminar();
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
