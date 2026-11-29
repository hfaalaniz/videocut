// Interfaz de VideoCut. Habla con C# (MainForm) por mensajes JSON con "type".
// El contrato está en Bridge.cs: si se cambia algo acá, cambiar también allá.

import { formatTime, formatBytes, formatVideo } from './formato.js';

const $ = id => document.getElementById(id);
const host = window.chrome && window.chrome.webview;
const video = $('video');

function send(message, extra) {
  if (!host) return;
  if (extra) host.postMessageWithAdditionalObjects(message, extra);
  else host.postMessage(message);
}

// ---- mensajes de C# ----------------------------------------------------------

const manejadores = {
  media(m) {
    ocultarAviso();
    $('nombre').textContent = m.name;
    $('nombre').title = m.path;
    $('detalle').textContent = [
      formatTime(m.duration),
      formatVideo(m),
      m.rotation ? 'rotado ' + m.rotation + '°' : '',
      formatBytes(m.sizeBytes),
    ].filter(Boolean).join(' · ');

    const lista = $('pistas');
    lista.replaceChildren(...m.streams.map(s => {
      const li = document.createElement('li');
      const tipo = document.createElement('span');
      tipo.className = 'tipo';
      tipo.textContent = s.kind;
      li.append(tipo, s.description);
      return li;
    }));

    document.body.dataset.estado = 'cargado';
    document.body.dataset.keyframes = '';
    video.src = m.url;
    video.load();
  },

  keyframes(m) {
    const p = $('keyframes');
    p.classList.toggle('cargando', m.state === 'loading');
    if (m.state === 'loading') p.textContent = 'leyendo…';
    else if (m.state === 'error') p.textContent = 'no se pudieron leer';
    else p.textContent = m.times.length + (m.times.length === 1 ? ' keyframe' : ' keyframes') + promedio(m.times);
    document.body.dataset.keyframes = m.state === 'ready' ? String(m.times.length) : '';
  },

  error(m) {
    mostrarAviso(m.message);
  },
};

function promedio(times) {
  if (times.length < 2) return '';
  const cada = (times[times.length - 1] - times[0]) / (times.length - 1);
  return ' · uno cada ' + cada.toFixed(2).replace('.', ',') + ' s';
}

if (host) {
  host.addEventListener('message', e => {
    const m = e.data;
    if (m && manejadores[m.type]) manejadores[m.type](m);
  });
}

// ---- reproductor -------------------------------------------------------------

video.addEventListener('error', () => {
  const err = video.error;
  if (!err || !video.src) return;
  mostrarAviso('El visor no puede reproducir este archivo. La vista previa para estos formatos llega en una próxima versión.');
  send({ type: 'videoError', code: err.code, message: err.message || null });
});

// ---- abrir -------------------------------------------------------------------

$('botonAbrir').addEventListener('click', () => send({ type: 'open' }));
$('botonAbrirVacio').addEventListener('click', () => send({ type: 'open' }));

// Arrastrar y soltar: sin preventDefault, el navegador intentaría abrir el
// archivo como página. Los File van a C# como objetos adicionales (ruta real).
let profundidad = 0;
document.addEventListener('dragenter', e => {
  if (!tieneArchivos(e)) return;
  e.preventDefault();
  profundidad++;
  document.body.classList.add('arrastrando');
});
document.addEventListener('dragleave', e => {
  if (!tieneArchivos(e)) return;
  profundidad = Math.max(0, profundidad - 1);
  if (profundidad === 0) document.body.classList.remove('arrastrando');
});
document.addEventListener('dragover', e => {
  if (!tieneArchivos(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
});
document.addEventListener('drop', e => {
  e.preventDefault();
  profundidad = 0;
  document.body.classList.remove('arrastrando');
  const files = e.dataTransfer && e.dataTransfer.files;
  if (files && files.length > 0) send({ type: 'drop' }, files);
});

function tieneArchivos(e) {
  return e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
}

// ---- avisos ------------------------------------------------------------------

function mostrarAviso(texto) {
  const a = $('aviso');
  a.textContent = texto;
  a.hidden = false;
}

function ocultarAviso() {
  $('aviso').hidden = true;
}

send({ type: 'ready' });
