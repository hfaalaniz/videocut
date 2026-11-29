// Diagnóstico (29/11/2026): en la prueba de humo, la rueda sobre la línea de
// tiempo no acercó la vista. Mide si el evento "wheel" llega, a qué elemento,
// con qué deltaY, y cómo queda la vista justo después y un rato después.
//
// Uso: node diagnostico/humo/medir-rueda.mjs   (log: diagnostico/logs/medir-rueda.log)

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const exe = path.join(raiz, 'src', 'VideoCut.App', 'bin', 'Debug', 'net10.0-windows', 'VideoCut.exe');
const ffmpeg = path.join(raiz, 'vendor', 'ffmpeg', 'ffmpeg.exe');
const logPath = path.join(raiz, 'diagnostico', 'logs', 'medir-rueda.log');
const carpeta = path.join(os.tmpdir(), `videocut-medir-rueda-${process.pid}`);
fs.writeFileSync(logPath, '');
const escribir = l => { console.log(l); fs.appendFileSync(logPath, l + '\n'); };
const esperar = ms => new Promise(r => setTimeout(r, ms));

fs.mkdirSync(carpeta, { recursive: true });
const mp4 = path.join(carpeta, 'm.mp4');
spawnSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=10', '-c:v', 'libx264', '-g', '60', '-pix_fmt', 'yuv420p', mp4]);

const puerto = await new Promise(res => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const app = spawn(exe, [mp4], {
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
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { pend.get(m.id)?.(m); pend.delete(m.id); } };
  const cdp = (method, params = {}) => new Promise(r => { const n = ++id; pend.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const ev = async x => (await cdp('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value;

  for (let i = 0; i < 50 && !(await ev(`document.body.dataset.keyframes === '5'`)); i++) await esperar(200);
  await esperar(500);

  await ev(`window.__ruedas = []; document.addEventListener('wheel', e => window.__ruedas.push({
    destino: e.target.id || e.target.tagName, deltaY: e.deltaY, deltaMode: e.deltaMode, shift: e.shiftKey, cancelable: e.cancelable,
    vistaAlLlegar: { ...window.__videocut.estado().vista } }), { capture: true })`);

  const r = await ev(`(() => { const r = document.getElementById('linea').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  escribir('rect de la línea: ' + JSON.stringify(r));
  escribir('elemento en el punto: ' + await ev(`document.elementFromPoint(${r.x + r.w / 2}, ${r.y + r.h * 0.7})?.id`));
  escribir('vista antes: ' + JSON.stringify(await ev(`window.__videocut.estado().vista`)));

  const res = await cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: r.x + r.w / 2, y: r.y + r.h * 0.7, deltaX: 0, deltaY: -300 });
  escribir('respuesta CDP: ' + JSON.stringify(res));
  await esperar(50);
  escribir('ruedas recibidas: ' + JSON.stringify(await ev(`window.__ruedas`)));
  escribir('vista a los 50 ms: ' + JSON.stringify(await ev(`window.__videocut.estado().vista`)));
  escribir('linea.vista directo a los 50 ms: ' + JSON.stringify(await ev(`(() => { const s = window.__videocut.estado(); return { vista: s.vista, actual: s.actual, duracion: s.duracion }; })()`)));
  await esperar(500);
  escribir('vista a los 550 ms: ' + JSON.stringify(await ev(`window.__videocut.estado().vista`)));

  // Segunda fase: la misma secuencia que la prueba de humo (clic, arrastre de
  // la marca de inicio y recién después la rueda).
  escribir('\n== después de clic + arrastre, como en humo-e2');
  await ev(`document.getElementById('botonReiniciar').click(); window.__ruedas = [];`);
  await esperar(200);
  const y = r.y + r.h * 0.7;
  const m = (type, x, extra = {}) => cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra });
  await m('mousePressed', r.x + r.w / 2); await m('mouseReleased', r.x + r.w / 2);
  await esperar(300);
  await m('mousePressed', r.x + 2); await m('mouseMoved', r.x + r.w * 0.15); await m('mouseMoved', r.x + r.w * 0.3); await m('mouseReleased', r.x + r.w * 0.3);
  await esperar(200);
  escribir('vista antes de la rueda: ' + JSON.stringify(await ev(`window.__videocut.estado().vista`)));
  escribir('respuesta CDP: ' + JSON.stringify(await cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: r.x + r.w / 2, y, deltaX: 0, deltaY: -300 })));
  await esperar(200);
  escribir('ruedas recibidas: ' + JSON.stringify(await ev(`window.__ruedas`)));
  escribir('vista después: ' + JSON.stringify(await ev(`window.__videocut.estado().vista`)));
  escribir('sin botones, de nuevo:');
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x + r.w / 2, y, buttons: 0 });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: r.x + r.w / 2, y, deltaX: 0, deltaY: -300 });
  await esperar(200);
  escribir('ruedas recibidas: ' + JSON.stringify(await ev(`window.__ruedas.length`)));
  escribir('vista después: ' + JSON.stringify(await ev(`window.__videocut.estado().vista`)));
  ws.close();
} finally {
  spawnSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' });
  await esperar(500);
  try { fs.rmSync(carpeta, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { }
}
