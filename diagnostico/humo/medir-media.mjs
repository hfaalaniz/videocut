// Diagnóstico (29/11/2026): el <video> da error 4 con archivos que Chromium
// sí reproduce. Mide qué responde el host virtual media.videocut a la página:
// con y sin "?v=", con y sin Range, y cómo pide el video el propio <video>.
//
// Uso: node diagnostico/humo/medir-media.mjs   (log: diagnostico/logs/medir-media.log)

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const exe = path.join(raiz, 'src', 'VideoCut.App', 'bin', 'Debug', 'net10.0-windows', 'VideoCut.exe');
const ffmpeg = path.join(raiz, 'vendor', 'ffmpeg', 'ffmpeg.exe');
const logPath = path.join(raiz, 'diagnostico', 'logs', 'medir-media.log');
const carpeta = path.join(os.tmpdir(), 'videocut-medir-media');
fs.writeFileSync(logPath, '');
const escribir = l => { console.log(l); fs.appendFileSync(logPath, l + '\n'); };
const esperar = ms => new Promise(r => setTimeout(r, ms));

fs.rmSync(carpeta, { recursive: true, force: true });
fs.mkdirSync(carpeta, { recursive: true });
const mp4 = path.join(carpeta, 'simple.mp4');
spawnSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', mp4]);

const puerto = await new Promise(res => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const app = spawn(exe, [mp4], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${puerto}` }, stdio: 'ignore' });

try {
  let pagina;
  for (let i = 0; i < 100 && !pagina; i++) {
    try { pagina = (await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json()).find(t => t.url.includes('app.videocut')); } catch { }
    if (!pagina) await esperar(200);
  }
  const ws = new WebSocket(pagina.webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  let id = 0; const pend = new Map(); const eventos = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { pend.get(m.id)?.(m); pend.delete(m.id); } else eventos.push(m); };
  const cdp = (method, params = {}) => new Promise(r => { const n = ++id; pend.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const ev = async x => (await cdp('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value;

  await cdp('Network.enable');
  for (let i = 0; i < 50 && !(await ev(`document.body.dataset.estado === 'cargado'`)); i++) await esperar(200);
  await esperar(1500);

  const src = await ev(`document.getElementById('video').src`);
  escribir('src del <video>: ' + src);
  escribir('error del <video>: ' + JSON.stringify(await ev(`(() => { const v = document.getElementById('video'); return v.error && { code: v.error.code, message: v.error.message }; })()`)));

  escribir('\n== pedidos de red que hizo la página al host media');
  for (const e of eventos) {
    if (e.method === 'Network.requestWillBeSent' && e.params.request.url.includes('media.videocut'))
      escribir(`pedido  ${e.params.requestId}  ${e.params.request.url}  Range=${e.params.request.headers.Range || '-'}  tipo=${e.params.type}`);
    if (e.method === 'Network.responseReceived' && e.params.response.url.includes('media.videocut'))
      escribir(`respuesta ${e.params.requestId}  ${e.params.response.status}  ${e.params.response.mimeType}  ${JSON.stringify(e.params.response.headers)}`);
    if (e.method === 'Network.loadingFailed')
      escribir(`falló   ${e.params.requestId}  ${e.params.errorText}  bloqueado=${e.params.blockedReason || '-'}`);
  }

  const probar = async (url, headers) => ev(`fetch(${JSON.stringify(url)}, { headers: ${JSON.stringify(headers)} })
      .then(r => ({ status: r.status, tipo: r.headers.get('content-type'), largo: r.headers.get('content-length'), rango: r.headers.get('content-range'), aceptaRangos: r.headers.get('accept-ranges') }))
      .catch(e => ({ error: String(e) }))`);
  const sinQuery = src.split('?')[0];
  escribir('\n== fetch desde la página');
  escribir('con ?v, sin Range:  ' + JSON.stringify(await probar(src, {})));
  escribir('con ?v, Range 0-99: ' + JSON.stringify(await probar(src, { Range: 'bytes=0-99' })));
  escribir('sin ?v, sin Range:  ' + JSON.stringify(await probar(sinQuery, {})));
  escribir('sin ?v, Range 0-99: ' + JSON.stringify(await probar(sinQuery, { Range: 'bytes=0-99' })));

  escribir('\n== <video> apuntando sin ?v');
  escribir(JSON.stringify(await ev(`new Promise(res => {
    const v = document.createElement('video');
    v.onloadeddata = () => res({ ok: true, duracion: v.duration });
    v.onerror = () => res({ ok: false, code: v.error.code, message: v.error.message });
    v.src = ${JSON.stringify(sinQuery)};
    setTimeout(() => res({ ok: false, tope: true, rs: v.readyState }), 6000);
  })`)));

  // Hipótesis: el mapeo hecho con la página ya cargada vale recién en la
  // próxima navegación. Se recarga y se prueba de nuevo.
  escribir('\n== después de recargar la página (el mapeo ya existía antes de navegar)');
  await cdp('Page.reload');
  await esperar(2500);
  escribir('sin ?v, Range 0-99: ' + JSON.stringify(await probar(sinQuery, { Range: 'bytes=0-99' })));
  escribir('<video>: ' + JSON.stringify(await ev(`new Promise(res => {
    const v = document.createElement('video');
    v.onloadeddata = () => res({ ok: true, duracion: v.duration });
    v.onerror = () => res({ ok: false, code: v.error.code, message: v.error.message });
    v.src = ${JSON.stringify(sinQuery)};
    setTimeout(() => res({ ok: false, tope: true, rs: v.readyState }), 6000);
  })`)));
  escribir('salto a 3,0 s: ' + JSON.stringify(await ev(`new Promise(res => {
    const v = document.createElement('video');
    v.onloadeddata = () => { v.onseeked = () => res({ t: v.currentTime }); v.currentTime = 3.0; };
    v.onerror = () => res({ error: v.error.code });
    v.src = ${JSON.stringify(sinQuery)};
    setTimeout(() => res({ tope: true }), 6000);
  })`)));
  ws.close();
} finally {
  spawnSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' });
  fs.rmSync(carpeta, { recursive: true, force: true });
}
