// Diagnóstico E2.4 (29/11/2026): ¿qué escala de tiempo usa el <video> de
// Chromium comparada con la de ffmpeg (relativa al inicio del archivo)?
//
// Para cada muestra: ffprobe (inicio del archivo, del video, keyframes en
// tiempo absoluto) y, en la app real, qué cuadro muestra el <video>
// (mediaTime de requestVideoFrameCallback) al saltar a distintos tiempos.
//
// Uso: node diagnostico/humo/medir-cero.mjs   (log: diagnostico/logs/medir-cero.log)
// Antes: dotnet build src/VideoCut.App

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const exe = path.join(raiz, 'src', 'VideoCut.App', 'bin', 'Debug', 'net10.0-windows', 'VideoCut.exe');
const ffmpeg = path.join(raiz, 'vendor', 'ffmpeg', 'ffmpeg.exe');
const ffprobe = path.join(raiz, 'vendor', 'ffmpeg', 'ffprobe.exe');
const logPath = path.join(raiz, 'diagnostico', 'logs', 'medir-cero.log');
const carpeta = path.join(os.tmpdir(), `videocut-medir-cero-${process.pid}`);
fs.mkdirSync(path.dirname(logPath), { recursive: true });
fs.writeFileSync(logPath, '');
const escribir = l => { console.log(l); fs.appendFileSync(logPath, l + '\n'); };
const esperar = ms => new Promise(r => setTimeout(r, ms));

function ff(args) {
  const r = spawnSync(ffmpeg, ['-hide_banner', '-v', 'error', '-y', ...args]);
  if (r.status !== 0) throw new Error('ffmpeg: ' + r.stderr);
}

function probe(archivo) {
  const j = JSON.parse(spawnSync(ffprobe, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', archivo]).stdout);
  const v = j.streams.find(s => s.codec_type === 'video');
  const kf = String(spawnSync(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time,flags', '-of', 'csv=p=0', archivo]).stdout)
    .split('\n').map(l => l.trim().split(',')).filter(p => p[1] && p[1].includes('K')).map(p => Number(p[0])).sort((a, b) => a - b);
  return { formatStart: Number(j.format.start_time), duracion: Number(j.format.duration), videoStart: Number(v.start_time), kfAbs: kf };
}

fs.mkdirSync(carpeta, { recursive: true });
const fuente = ['-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=10', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=10'];
const h264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '60', '-keyint_min', '60', '-sc_threshold', '0'];
const m = n => path.join(carpeta, n);
ff([...fuente, ...h264, '-c:a', 'aac', m('a-normal.mp4')]);
ff([...fuente, ...h264, '-c:a', 'aac', m('b-aac.mkv')]);
ff(['-i', m('b-aac.mkv'), '-c', 'copy', '-output_ts_offset', '3', m('c-mas3.mkv')]);
ff(['-i', m('a-normal.mp4'), '-c', 'copy', '-output_ts_offset', '3', m('d-mas3.mp4')]);
ff([...fuente, '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-g', '60', '-c:a', 'libopus', m('e-opus.webm')]);
const archivos = ['a-normal.mp4', 'b-aac.mkv', 'c-mas3.mkv', 'd-mas3.mp4', 'e-opus.webm'].map(m);

const puerto = await new Promise(res => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const app = spawn(exe, [], {
  env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${puerto}`, VIDEOCUT_DATOS: path.join(carpeta, 'datos') },
  stdio: 'ignore',
});

try {
  let pagina;
  for (let i = 0; i < 100 && !pagina; i++) {
    try { pagina = (await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json()).find(t => t.url.includes('app.videocut')); } catch { }
    if (!pagina) await esperar(200);
  }
  const ws = new WebSocket(pagina.webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  let id = 0; const pend = new Map();
  ws.onmessage = e => { const x = JSON.parse(e.data); if (x.id) { pend.get(x.id)?.(x); pend.delete(x.id); } };
  const cdp = (method, params = {}) => new Promise(r => { const n = ++id; pend.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const ev = async x => (await cdp('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value;
  const hasta = async (x, ms = 15000) => { const fin = Date.now() + ms; while (Date.now() < fin) { try { if (await ev(x)) return true; } catch { } await esperar(150); } return false; };

  // Qué cuadro se ve (mediaTime) después de poner currentTime = t en el <video>.
  const cuadroEn = t => ev(`new Promise(res => {
    const v = document.getElementById('video');
    let listo = false;
    v.requestVideoFrameCallback((now, meta) => { listo = true; res({ pedido: ${t}, currentTime: v.currentTime, mediaTime: meta.mediaTime }); });
    v.currentTime = ${t};
    setTimeout(() => { if (!listo) res({ pedido: ${t}, currentTime: v.currentTime, mediaTime: null }); }, 4000);
  })`);

  for (const archivo of archivos) {
    const p = probe(archivo);
    escribir(`\n===== ${path.basename(archivo)}`);
    escribir(`ffprobe: inicio archivo ${p.formatStart} · inicio video ${p.videoStart} · duración ${p.duracion}`);
    escribir(`keyframes absolutos: ${p.kfAbs.join(', ')}`);
    escribir(`keyframes relativos (como los da la app): ${p.kfAbs.map(k => +(k - p.formatStart).toFixed(6)).join(', ')}`);

    const data = { items: [], files: [archivo], dragOperationsMask: 1 };
    for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp('Input.dispatchDragEvent', { type, x: 300, y: 200, data });
    const cargo = await hasta(`document.getElementById('nombre').textContent === ${JSON.stringify(path.basename(archivo))} && document.getElementById('video').readyState >= 2`);
    if (!cargo) { escribir('NO CARGÓ: ' + JSON.stringify(await ev(`(() => { const v = document.getElementById('video'); return { rs: v.readyState, err: v.error && v.error.code }; })()`))); continue; }
    const v = await ev(`(() => { const v = document.getElementById('video'); return { duration: v.duration, seekable: v.seekable.length ? [v.seekable.start(0), v.seekable.end(0)] : null, buffered: v.buffered.length ? [v.buffered.start(0), v.buffered.end(0)] : null }; })()`);
    escribir(`<video>: duration ${v.duration} · seekable ${JSON.stringify(v.seekable)} · buffered ${JSON.stringify(v.buffered)}`);

    const kf2abs = p.kfAbs[1];
    const kf2rel = +(kf2abs - p.formatStart).toFixed(6);
    for (const t of [0, kf2abs, kf2rel, kf2abs + 0.5 / 30]) {
      const r = await cuadroEn(t);
      escribir(`  currentTime = ${t.toFixed(6)} → se ve el cuadro mediaTime ${r.mediaTime} (currentTime quedó ${r.currentTime})`);
    }
  }
  ws.close();
} finally {
  spawnSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' });
  await esperar(500);
  try { fs.rmSync(carpeta, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { }
}
