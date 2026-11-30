// Interfaz de VideoCut. Habla con C# (MainForm) por mensajes JSON con "type".
// El contrato está en Bridge.cs: si se cambia algo acá, cambiar también allá.

import { formatTime, formatBytes, formatVideo, parseTime } from './formato.js';
import {
  corteReal, keyframePrevio, keyframeSiguiente, marcarInicio, marcarFin, pasoCuadro, seguir,
} from './linea.js';
import { LineaDeTiempo } from './timeline.js';

const $ = id => document.getElementById(id);
const host = window.chrome && window.chrome.webview;
const video = $('video');

function send(message, extra) {
  if (!host) return;
  if (extra) host.postMessageWithAdditionalObjects(message, extra);
  else host.postMessage(message);
}

// ---- estado de la edición ---------------------------------------------------------

const estado = {
  duracion: 0,
  fps: 30,
  keyframes: [],
  marcas: { inicio: 0, fin: 0 },
  bucle: false,
  keyframesListos: false,
  exportando: false,
  // Tiempo del reproductor = tiempo de la app + offset. La app (marcas,
  // keyframes, exportación) usa siempre los tiempos de ffmpeg; solo se
  // convierte al hablar con el <video>. Lo manda C#: el inicio del archivo
  // para el original, el desfase medido para la vista previa.
  offset: 0,
  vistaPrevia: false,
};

/** Tiempo de la app ahora (lo que muestra el reproductor, convertido). */
const ahora = () => video.currentTime - estado.offset;
const alReproductor = t => t + estado.offset;

const real = () => corteReal(estado.marcas, estado.keyframes);

// Para las pruebas de humo (diagnostico/humo): una foto del estado.
window.__videocut = {
  estado: () => ({
    ...estado,
    marcas: { ...estado.marcas },
    real: real(),
    actual: ahora(),
    pausado: video.paused,
    vista: { ...linea.vista },
  }),
  irA: t => irA(t),
};

const linea = new LineaDeTiempo($('linea'), {
  onSeek: t => irA(t),
  onMarca: (cual, t) => ponerMarcas(cual === 'inicio' ? marcarInicio(estado.marcas, t, estado.duracion) : marcarFin(estado.marcas, t, estado.duracion)),
  onVista: () => {},
});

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

    estado.duracion = m.duration;
    estado.fps = m.fps || 30;
    estado.offset = m.timeOffset || 0;
    estado.vistaPrevia = false;
    mostrarPreparando(null);
    $('etiquetaVista').hidden = true;
    estado.keyframes = [];
    estado.keyframesListos = false;
    if (!estado.exportando) $('exportacion').hidden = true;
    refrescarBotonExportar();
    estado.marcas = { inicio: 0, fin: m.duration };
    ponerBucle(false);
    $('tiempoTotal').textContent = formatTime(m.duration);
    linea.actualizar({ duracion: m.duration, keyframes: [], actual: 0 });
    refrescarTramo();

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
    estado.keyframes = m.state === 'ready' ? m.times : [];
    estado.keyframesListos = m.state === 'ready';
    refrescarBotonExportar();
    refrescarTramo();
  },

  error(m) {
    mostrarAviso(m.message);
  },

  requestExport() {
    iniciarExportacion();
  },

  exportStatus(m) {
    mostrarExportacion(m);
  },

  /** Vista previa para formatos que el reproductor no lee (las marcas no se tocan). */
  preview(m) {
    if (m.state === 'preparing') {
      ocultarAviso();
      mostrarPreparando(m.progress);
    } else if (m.state === 'ready') {
      mostrarPreparando(null);
      estado.offset = m.timeOffset || 0;
      estado.vistaPrevia = true;
      $('etiquetaVista').hidden = false;
      video.src = m.url;
      video.load();
    } else {
      mostrarPreparando(null);
      mostrarAviso(m.message || 'No se pudo preparar la vista previa.');
    }
  },
};

function mostrarPreparando(progreso) {
  const capa = $('preparando');
  capa.hidden = progreso === null;
  if (progreso !== null) {
    $('preparandoTexto').textContent = 'Preparando la vista previa… ' + Math.round(progreso * 100) + ' %';
    $('preparandoProgreso').value = progreso;
  }
}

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

/** Ir a un tiempo de la app (se convierte al del reproductor). */
function irA(t) {
  if (!(estado.duracion > 0)) return;
  const destino = Math.min(Math.max(t, 0), estado.duracion);
  video.currentTime = Math.max(0, alReproductor(destino));
  mostrarTiempo(destino);
}

function alternarPlay() {
  if (!(estado.duracion > 0)) return;
  if (video.paused) video.play().catch(() => {});
  else video.pause();
}

function mostrarTiempo(t) {
  $('tiempoActual').textContent = formatTime(t);
  linea.vista = seguir(linea.vista, t, estado.duracion);
  linea.actualizar({ actual: t });
}

// Mientras reproduce, cada cuadro mostrado actualiza el cabezal y controla el bucle.
function alCuadro(_ahora, meta) {
  // mediaTime es el tiempo del cuadro en el reproductor: se pasa al de la app.
  const t = meta && typeof meta.mediaTime === 'number' ? meta.mediaTime - estado.offset : ahora();
  controlarBucle(t);
  mostrarTiempo(t);
  if (!video.paused) video.requestVideoFrameCallback(alCuadro);
}

video.addEventListener('play', () => {
  $('botonPlay').textContent = '⏸';
  video.requestVideoFrameCallback(alCuadro);
});
video.addEventListener('pause', () => { $('botonPlay').textContent = '▶'; mostrarTiempo(ahora()); });
video.addEventListener('seeked', () => mostrarTiempo(ahora()));
video.addEventListener('timeupdate', () => { if (video.paused) mostrarTiempo(ahora()); });
video.addEventListener('click', alternarPlay);

// El reproductor no puede con el original: C# prepara una vista previa.
// Si la que falla es la vista previa, ya no hay más que hacer: se avisa.
function noSePuedeVer(code, message) {
  if (estado.vistaPrevia) {
    mostrarAviso('El visor tampoco pudo reproducir la vista previa. Igual se puede marcar y exportar con los campos de tiempo.');
    return;
  }
  send({ type: 'videoError', code, message });
}

video.addEventListener('error', () => {
  const err = video.error;
  if (!err || !video.src) return;
  noSePuedeVer(err.code, err.message || null);
});

// Algunos códecs no dan error: se oye el audio pero no hay imagen.
video.addEventListener('loadeddata', () => {
  if (video.videoWidth === 0) noSePuedeVer(0, 'sin imagen');
});

// ---- tramo -------------------------------------------------------------------

function ponerMarcas(marcas) {
  estado.marcas = marcas;
  refrescarTramo();
}

function refrescarTramo() {
  const { inicio, fin } = estado.marcas;
  const r = real();
  for (const [id, valor] of [['campoInicio', inicio], ['campoFin', fin]]) {
    const campo = $(id);
    if (document.activeElement !== campo) {
      campo.value = formatTime(valor);
      campo.classList.remove('invalido');
    }
  }
  $('duracionTramo').textContent = formatTime(Math.max(0, fin - inicio));

  const nota = $('notaCorte');
  if (estado.keyframes.length > 0 && r.adelanto > 0.0005) {
    nota.textContent = 'Sin recodificar, el corte arranca en el keyframe ' + formatTime(r.inicio) +
      ', ' + r.adelanto.toFixed(3).replace('.', ',') + ' s antes de tu marca de inicio. ' +
      'Si querés que arranque justo en la marca, poné el inicio en un keyframe (↑ / ↓).';
    nota.title = nota.textContent;
    nota.classList.remove('oculta');
  } else {
    // Invisible pero en su lugar: así la línea de tiempo no se mueve.
    nota.classList.add('oculta');
    nota.title = '';
  }
  linea.actualizar({ keyframes: estado.keyframes, marcas: { ...estado.marcas }, real: r });
}

/** Campo de tiempo: se aplica con Enter o al salir; Escape lo deja como estaba. */
function cablearCampo(id, aplicar) {
  const campo = $(id);
  const confirmar = () => {
    const t = parseTime(campo.value);
    if (t === null || t > estado.duracion + 0.0005) {
      campo.classList.add('invalido');
      return false;
    }
    campo.classList.remove('invalido');
    aplicar(t);
    return true;
  };
  campo.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      if (confirmar()) campo.blur();
      e.preventDefault();
    } else if (e.key === 'Escape') {
      campo.classList.remove('invalido');
      campo.blur();
      e.preventDefault();
    }
    e.stopPropagation();
  });
  campo.addEventListener('blur', () => {
    if (campo.classList.contains('invalido')) {
      campo.classList.remove('invalido');
    } else {
      confirmar();
    }
    refrescarTramo();
  });
  campo.addEventListener('focus', () => campo.select());
}

cablearCampo('campoInicio', t => ponerMarcas(marcarInicio(estado.marcas, t, estado.duracion)));
cablearCampo('campoFin', t => ponerMarcas(marcarFin(estado.marcas, t, estado.duracion)));

function marcarInicioAqui() { ponerMarcas(marcarInicio(estado.marcas, ahora(), estado.duracion)); }
function marcarFinAqui() { ponerMarcas(marcarFin(estado.marcas, ahora(), estado.duracion)); }

// ---- bucle -------------------------------------------------------------------

function ponerBucle(activo) {
  estado.bucle = activo;
  $('botonBucle').setAttribute('aria-pressed', String(activo));
}

/** El bucle muestra el tramo tal como va a quedar: desde el keyframe hasta el fin. */
function alternarBucle() {
  if (!(estado.duracion > 0)) return;
  ponerBucle(!estado.bucle);
  if (estado.bucle) {
    const r = real();
    if (ahora() < r.inicio - 0.01 || ahora() >= r.fin) irA(r.inicio);
    video.play().catch(() => {});
  }
}

function controlarBucle(t) {
  if (estado.bucle && !video.paused && t >= estado.marcas.fin) irA(real().inicio);
}

function reiniciar() {
  if (!(estado.duracion > 0)) return;
  ponerBucle(false);
  ponerMarcas({ inicio: 0, fin: estado.duracion });
  linea.ajustar();
  irA(0);
}

// ---- exportar ------------------------------------------------------------------

function refrescarBotonExportar() {
  $('botonExportar').disabled = !(estado.duracion > 0 && estado.keyframesListos && !estado.exportando);
}

/**
 * Exportar el tramo. Si el inicio no cae en un keyframe, antes se avisa
 * cuánto antes va a arrancar el corte (se puede cancelar).
 */
function iniciarExportacion() {
  if (!(estado.duracion > 0) || !estado.keyframesListos || estado.exportando) return;
  video.pause();
  const r = real();
  if (r.adelanto > 0.0005) {
    $('dialogoKeyframeTexto').textContent =
      'Marcaste el inicio en ' + formatTime(estado.marcas.inicio) + ', pero el corte va a arrancar en el keyframe ' +
      formatTime(r.inicio) + ': ' + r.adelanto.toFixed(3).replace('.', ',') + ' s antes.';
    $('dialogoKeyframe').showModal();
    $('botonDialogoExportar').focus();
  } else {
    enviarExportacion();
  }
}

function enviarExportacion() {
  send({ type: 'export', start: estado.marcas.inicio, end: estado.marcas.fin });
}

$('botonDialogoExportar').addEventListener('click', () => {
  $('dialogoKeyframe').close();
  enviarExportacion();
});
$('botonDialogoCancelar').addEventListener('click', () => $('dialogoKeyframe').close());

function mostrarExportacion(m) {
  const panel = $('exportacion');
  const titulo = $('exportacionTitulo');
  const detalle = $('exportacionDetalle');
  panel.hidden = false;
  panel.classList.toggle('corriendo', m.state === 'running');
  panel.classList.toggle('listo', m.state === 'done');
  panel.classList.toggle('mal', m.state === 'error');
  panel.dataset.estado = m.state;
  estado.exportando = m.state === 'running';
  refrescarBotonExportar();
  $('botonCancelarExportacion').hidden = m.state !== 'running';
  $('botonMostrarSalida').hidden = m.state !== 'done';
  $('botonCerrarExportacion').hidden = m.state === 'running';

  if (m.state === 'running') {
    titulo.textContent = 'Exportando ' + (m.name || '') + '…';
    detalle.textContent = Math.round(m.progress * 100) + ' %';
    $('exportacionProgreso').value = m.progress;
  } else if (m.state === 'done') {
    titulo.textContent = 'Listo: ' + m.name;
    const partes = ['arranca en ' + formatTime(m.actualStart)];
    const antes = m.requestedStart - m.actualStart;
    if (antes > 0.0005) partes[0] += ' (keyframe, ' + antes.toFixed(3).replace('.', ',') + ' s antes de tu marca)';
    partes.push('termina en ' + formatTime(m.actualEnd));
    const despues = m.actualEnd - m.requestedEnd;
    if (despues > 0.0005) partes[1] += ' (' + despues.toFixed(3).replace('.', ',') + ' s después del fin: cuadros que hacen falta para decodificar)';
    partes.push('dura ' + formatTime(m.actualEnd - m.actualStart));
    detalle.textContent = partes.join(' · ');
  } else if (m.state === 'canceled') {
    titulo.textContent = 'Exportación cancelada';
    detalle.textContent = 'No se guardó nada.';
  } else {
    titulo.textContent = 'No se pudo exportar';
    detalle.textContent = m.message || '';
  }
}

$('botonExportar').addEventListener('click', iniciarExportacion);
$('botonCancelarExportacion').addEventListener('click', () => send({ type: 'cancelExport' }));
$('botonMostrarSalida').addEventListener('click', () => send({ type: 'showOutput' }));
$('botonCerrarExportacion').addEventListener('click', () => { $('exportacion').hidden = true; });

// ---- navegación ----------------------------------------------------------------

function cuadro(dir) {
  video.pause();
  // Los cuadros caen en la grilla del reproductor (tiempos del archivo): el
  // paso se calcula ahí y se vuelve al tiempo de la app.
  const fin = Number.isFinite(video.duration) ? video.duration : alReproductor(estado.duracion);
  irA(pasoCuadro(video.currentTime, estado.fps, dir, fin) - estado.offset);
}

function segundos(delta) {
  irA(ahora() + delta);
}

function keyframe(dir) {
  const t = ahora();
  const k = dir < 0 ? keyframePrevio(estado.keyframes, t) : keyframeSiguiente(estado.keyframes, t);
  if (k !== null) irA(k);
}

// ---- botones ---------------------------------------------------------------------

const botones = {
  botonPlay: alternarPlay,
  botonCuadroPrevio: () => cuadro(-1),
  botonCuadroSiguiente: () => cuadro(1),
  botonKfPrevio: () => keyframe(-1),
  botonKfSiguiente: () => keyframe(1),
  botonMarcarInicio: marcarInicioAqui,
  botonMarcarFin: marcarFinAqui,
  botonBucle: alternarBucle,
  botonReiniciar: reiniciar,
  botonAcercar: () => linea.acercar(0.5),
  botonAlejar: () => linea.acercar(2),
  botonAjustar: () => linea.ajustar(),
};
for (const [id, accion] of Object.entries(botones)) $(id).addEventListener('click', accion);

// ---- teclado -------------------------------------------------------------------

document.addEventListener('keydown', e => {
  // Ctrl+E lo maneja la página (no el menú) para pasar por el aviso del keyframe.
  if (e.ctrlKey && !e.altKey && !e.shiftKey && (e.key === 'e' || e.key === 'E')) {
    e.preventDefault();
    iniciarExportacion();
    return;
  }
  if (!(estado.duracion > 0) || e.ctrlKey || e.altKey || e.metaKey) return;
  if ($('dialogoKeyframe').open) return;
  if (e.target instanceof HTMLInputElement) return;
  const acciones = {
    ' ': alternarPlay,
    ArrowLeft: () => (e.shiftKey ? segundos(-1) : cuadro(-1)),
    ArrowRight: () => (e.shiftKey ? segundos(1) : cuadro(1)),
    ArrowUp: () => keyframe(-1),
    ArrowDown: () => keyframe(1),
    Home: () => irA(0),
    End: () => irA(estado.duracion),
    i: marcarInicioAqui,
    I: marcarInicioAqui,
    o: marcarFinAqui,
    O: marcarFinAqui,
    l: alternarBucle,
    L: alternarBucle,
  };
  const accion = acciones[e.key];
  if (!accion) return;
  e.preventDefault();
  accion();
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
