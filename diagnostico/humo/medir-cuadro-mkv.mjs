// Diagnóstico E2.4 (29/11/2026): en la prueba de humo, → y ← sobre el MKV que
// empieza en −0,021 s no presentan ningún cuadro nuevo (el humo da null).
//
// Primera medición: la página hace bien el paso (keydown llega, currentTime
// 2,000 → 2,0334, seeked), pero requestVideoFrameCallback no se dispara en
// 4 s; el cuadro 2,033 aparece recién con el salto siguiente.
//
// Esta versión separa las causas. Para el MKV y para el MP4 (desfase 0):
//   A. → y ← con teclas reales (como el humo).
//   B. Desde 2,000, en UNA evaluación: rVFC + currentTime = 2,0334 (sin la app).
//   C. Igual, pero a 2,5 (varios cuadros adelante, mismo GOP).
//   D. Igual, pero a 4,0 (otro keyframe).
// Y de la ventana: visibilityState, hasFocus.
//
// Uso: node diagnostico/humo/medir-cuadro-mkv.mjs   (log: diagnostico/logs/medir-cuadro-mkv.log)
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
const logPath = path.join(raiz, 'diagnostico', 'logs', 'medir-cuadro-mkv.log');
const carpeta = path.join(os.tmpdir(), `videocut-medir-cuadro-${process.pid}`);
fs.mkdirSync(path.dirname(logPath), { recursive: true });
fs.writeFileSync(logPath, '');
const escribir = l => { console.log(l); fs.appendFileSync(logPath, l + '\n'); };
const esperar = ms => new Promise(r => setTimeout(r, ms));

function ff(args) {
  const r = spawnSync(ffmpeg, ['-hide_banner', '-v', 'error', '-y', ...args]);
  if (r.status !== 0) throw new Error('ffmpeg: ' + r.stderr);
}

// Las mismas muestras que el humo.
fs.mkdirSync(carpeta, { recursive: true });
const video = ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '60', '-keyint_min', '60', '-sc_threshold', '0'];
const fuentes = ['-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=10', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=10'];
const mp4 = path.join(carpeta, 'muestra.mp4');
const mkv = path.join(carpeta, 'muestra.mkv');
ff([...fuentes, ...video, '-c:a', 'aac', mp4]);
ff([...fuentes, ...video, '-c:a', 'aac', mkv]);

const TECLAS = { ArrowLeft: 37, ArrowRight: 39 };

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
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });

  // Soltar un archivo antes de que la página termine de cargar lo pierde.
  escribir('página lista: ' + await hasta(`document.readyState === 'complete' && !!window.__videocut`));
  escribir('ventana: ' + JSON.stringify(await ev(`({ visibilityState: document.visibilityState, hidden: document.hidden, hasFocus: document.hasFocus() })`)));

  const soltar = async archivo => {
    const data = { items: [], files: [archivo], dragOperationsMask: 1 };
    for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp('Input.dispatchDragEvent', { type, x: 300, y: 200, data });
    return hasta(`document.getElementById('nombre').textContent === ${JSON.stringify(path.basename(archivo))} && document.body.dataset.keyframes === '5' && document.getElementById('video').readyState >= 2`);
  };

  // Pone el reproductor en t (tiempo del <video>) esperando que se presente ese cuadro.
  const pararEn = t => ev(`new Promise(res => {
    const v = document.getElementById('video'); let listo = false;
    v.currentTime = ${t > 1 ? 0.5 : 3};
    v.addEventListener('seeked', function f() {
      v.removeEventListener('seeked', f);
      v.requestVideoFrameCallback((n, meta) => { listo = true; res(meta.mediaTime); });
      v.currentTime = ${t};
    });
    setTimeout(() => { if (!listo) res(null); }, 5000);
  })`);

  // rVFC + currentTime en una sola evaluación; cuánto tarda en presentarse.
  const saltoDirecto = t => ev(`new Promise(res => {
    const v = document.getElementById('video'); const t0 = performance.now(); let listo = false;
    v.requestVideoFrameCallback((n, meta) => { listo = true; res({ mediaTime: meta.mediaTime, ms: Math.round(performance.now() - t0) }); });
    v.currentTime = ${t};
    setTimeout(() => { if (!listo) res({ mediaTime: null, currentTime: v.currentTime, seeking: v.seeking }); }, 4000);
  })`);

  for (const archivo of [mkv, mp4]) {
    escribir(`\n===== ${path.basename(archivo)}: abre ${await soltar(archivo)} · desfase ${await ev(`window.__videocut.estado().offset`)}`);

    // A. teclas reales, desde el cuadro 2,000 del reproductor.
    escribir(`A. parado en 2,000 → cuadro ${await pararEn(2.0)}`);
    for (const key of ['ArrowRight', 'ArrowLeft']) {
      await ev(`window.__cuadro = new Promise(res => {
        const v = document.getElementById('video'); const t0 = performance.now();
        v.requestVideoFrameCallback((n, meta) => res({ mediaTime: meta.mediaTime, ms: Math.round(performance.now() - t0) }));
        setTimeout(() => res(null), 4000);
      })`);
      const vk = TECLAS[key];
      const base = { key, code: key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: 0 };
      await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
      await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
      const r = await ev(`window.__cuadro`);
      escribir(`   ${key}: presentado ${JSON.stringify(r)} · currentTime ${await ev(`document.getElementById('video').currentTime`)}`);
    }

    // B, C, D: sin la app, directo sobre el <video>.
    for (const [letra, destino] of [['B', 2 + 1 / 30 + 1e-4], ['C', 2.5], ['D', 4.0]]) {
      escribir(`${letra}. parado en 2,000 (${await pararEn(2.0)}) → currentTime = ${destino.toFixed(4)}: ${JSON.stringify(await saltoDirecto(destino))}`);
    }

    // E. Sin la app ni teclas: rVFC en una evaluación, currentTime en OTRA.
    escribir(`E. parado en 2,000 (${await pararEn(2.0)})`);
    await ev(`window.__cuadro = new Promise(res => {
      const v = document.getElementById('video'); const t0 = performance.now();
      v.requestVideoFrameCallback((n, meta) => res({ mediaTime: meta.mediaTime, ms: Math.round(performance.now() - t0) }));
      setTimeout(() => res(null), 4000);
    })`);
    await ev(`document.getElementById('video').currentTime = ${2 + 1 / 30 + 1e-4}`);
    escribir(`   rVFC y currentTime en evaluaciones separadas: ${JSON.stringify(await ev(`window.__cuadro`))}`);

    // G. Como B, pero con pause() antes del salto (cuadro() de la app lo hace
    // aunque el video ya esté pausado).
    escribir(`G. parado en 2,000 (${await pararEn(2.0)}) → pause() + currentTime = 2,0334: ` + JSON.stringify(await ev(`new Promise(res => {
      const v = document.getElementById('video'); const t0 = performance.now(); let listo = false;
      v.requestVideoFrameCallback((n, meta) => { listo = true; res({ mediaTime: meta.mediaTime, ms: Math.round(performance.now() - t0) }); });
      v.pause();
      v.currentTime = ${2 + 1 / 30 + 1e-4};
      setTimeout(() => { if (!listo) res({ mediaTime: null, currentTime: v.currentTime }); }, 4000);
    })`)));

    // H. Lo que hace el humo desde el 29/11: rVFC pedido en un keydown de captura + tecla real.
    escribir(`H. parado en 2,000 (${await pararEn(2.0)})`);
    await ev(`window.__cuadro = new Promise(res => {
      const t0 = performance.now(); let listo = false;
      document.addEventListener('keydown', () => {
        document.getElementById('video').requestVideoFrameCallback((n, meta) => { listo = true; res({ mediaTime: meta.mediaTime, ms: Math.round(performance.now() - t0) }); });
      }, { capture: true, once: true });
      setTimeout(() => { if (!listo) res({ mediaTime: null, currentTime: document.getElementById('video').currentTime }); }, 4000);
    })`);
    {
      const base = { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39, nativeVirtualKeyCode: 39, modifiers: 0 };
      await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
      await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
    }
    escribir(`   → con rVFC en el keydown: ${JSON.stringify(await ev(`window.__cuadro`))}`);

    // I. El salto de la app (irA, sin pause) con rVFC en la misma evaluación.
    const desfase = await ev(`window.__videocut.estado().offset`);
    escribir(`I. parado en 2,000 (${await pararEn(2.0)}) → irA de la app al cuadro siguiente: ` + JSON.stringify(await ev(`new Promise(res => {
      const v = document.getElementById('video'); const t0 = performance.now(); let listo = false;
      v.requestVideoFrameCallback((n, meta) => { listo = true; res({ mediaTime: meta.mediaTime, ms: Math.round(performance.now() - t0) }); });
      window.__videocut.irA(${2 + 1 / 30 + 1e-4} - ${desfase});
      setTimeout(() => { if (!listo) res({ mediaTime: null, currentTime: v.currentTime }); }, 4000);
    })`)));

    // ⚠ A, E y H esperan la promesa al registrarla (la expresión devuelve la
    // promesa y ev usa awaitPromise): la tecla llega DESPUÉS de los 4 s.
    // J y K registran con void (la evaluación vuelve enseguida).
    const registrar = `void (window.__cuadro = new Promise(res => {
      const v = document.getElementById('video'); const t0 = performance.now();
      v.requestVideoFrameCallback((n, meta) => res({ mediaTime: meta.mediaTime, ms: Math.round(performance.now() - t0) }));
      setTimeout(() => res({ mediaTime: null, currentTime: v.currentTime }), 4000);
    }))`;
    escribir(`J. parado en 2,000 (${await pararEn(2.0)}), registro con void + teclas reales`);
    for (const key of ['ArrowRight', 'ArrowLeft']) {
      await ev(registrar);
      const vk = TECLAS[key];
      const base = { key, code: key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: 0 };
      await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
      await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
      escribir(`   ${key}: ${JSON.stringify(await ev(`window.__cuadro`))}`);
    }
    escribir(`K. parado en 2,000 (${await pararEn(2.0)}), registro con void + currentTime en otra evaluación`);
    await ev(registrar);
    await ev(`document.getElementById('video').currentTime = ${2 + 1 / 30 + 1e-4}`);
    escribir(`   ${JSON.stringify(await ev(`window.__cuadro`))}`);

    // F. Lo que se ve en la ventana: captura de la zona del video en 2,000,
    // después de → y después de ←. Si la app pinta bien: 1.ª ≠ 2.ª y 1.ª = 3.ª.
    const zona = await ev(`(() => { const r = document.getElementById('video').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, scale: 1 }; })()`);
    const base = path.basename(archivo, path.extname(archivo)) + path.extname(archivo).replace('.', '-');
    const captura = async nombre => {
      const r = await cdp('Page.captureScreenshot', { format: 'png', clip: zona });
      const b = Buffer.from(r.result.data, 'base64');
      fs.writeFileSync(path.join(raiz, 'diagnostico', 'logs', `medir-cuadro-${base}-${nombre}.png`), b);
      return (await import('node:crypto')).createHash('sha256').update(b).digest('hex').slice(0, 12);
    };
    // Referencias: ¿la captura es determinista? ¿cómo se ve 2,033 de verdad?
    await pararEn(2.0); await esperar(300);
    const ref2000 = await captura('ref-2000');
    await pararEn(2.0); await esperar(300);
    const ref2000b = await captura('ref-2000-otra-vez');
    await pararEn(2.0); await saltoDirecto(2 + 1 / 30 + 1e-4); await esperar(300);
    const ref2033 = await captura('ref-2033');
    escribir(`F. referencias: 2,000 ${ref2000} · 2,000 otra vez ${ref2000b} (${ref2000 === ref2000b ? 'determinista' : 'NO determinista'}) · 2,033 ${ref2033}`);
    escribir(`   parado en 2,000 (${await pararEn(2.0)})`);
    await esperar(300);
    const h0 = await captura('teclas-0-2000');
    const pasos = [h0];
    for (const key of ['ArrowRight', 'ArrowLeft']) {
      const vk = TECLAS[key];
      const base = { key, code: key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: 0 };
      await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
      await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
      await hasta(`!document.getElementById('video').seeking`, 3000);
      await esperar(300);
      pasos.push(await captura(`teclas-${pasos.length}-${key === 'ArrowRight' ? 'derecha' : 'izquierda'}`));
    }
    const nombreDe = h => h === ref2000 ? '=2,000' : h === ref2000b ? '=2,000(b)' : h === ref2033 ? '=2,033' : '=ninguna';
    escribir(`   capturas: 2,000 ${pasos[0]}${nombreDe(pasos[0])} · tras → ${pasos[1]}${nombreDe(pasos[1])} · tras ← ${pasos[2]}${nombreDe(pasos[2])}`);
  }
  ws.close();
} finally {
  spawnSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' });
  await esperar(800);
  try { fs.rmSync(carpeta, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { }
}
