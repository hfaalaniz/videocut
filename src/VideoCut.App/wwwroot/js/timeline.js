// Línea de tiempo dibujada en un <canvas>: regla, tramo elegido, franja del
// corte real (desde el keyframe), keyframes, marcas arrastrables y cabezal.
//
//   clic o arrastre       → mueve el cabezal (onSeek)
//   arrastrar una marca   → la mueve (onMarca)
//   rueda                 → acerca / aleja alrededor del mouse
//   Shift + rueda         → desplaza
//
// Las cuentas están en linea.js; acá solo se dibuja y se escucha el mouse.

import { timeToX, xToTime, zoom, desplazar, ajustarVista, pasoRegla } from './linea.js';
import { formatTime } from './formato.js';

const ALTO_REGLA = 20;
const TOLERANCIA_MARCA = 7;   // px para agarrar una marca

export class LineaDeTiempo {
  constructor(canvas, { onSeek, onMarca, onVista }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onSeek = onSeek;
    this.onMarca = onMarca;
    this.onVista = onVista;
    this.datos = { duracion: 0, keyframes: [], marcas: { inicio: 0, fin: 0 }, real: { inicio: 0 }, actual: 0 };
    this.vista = { inicio: 0, fin: 0 };
    this.arrastre = null;
    this.colores = {};
    this.pendiente = false;

    this.leerColores();
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { this.leerColores(); this.dibujar(); });
    new ResizeObserver(() => this.dibujar()).observe(canvas);

    canvas.addEventListener('pointerdown', e => this.alApretar(e));
    canvas.addEventListener('pointermove', e => this.alMover(e));
    canvas.addEventListener('pointerup', e => this.alSoltar(e));
    canvas.addEventListener('pointercancel', e => this.alSoltar(e));
    canvas.addEventListener('wheel', e => this.alRueda(e), { passive: false });
  }

  leerColores() {
    const css = getComputedStyle(document.documentElement);
    for (const n of ['--linea-fondo', '--linea-pista', '--linea-texto', '--linea-reja', '--acento', '--tramo', '--real', '--keyframe', '--cabezal']) {
      this.colores[n] = css.getPropertyValue(n).trim();
    }
  }

  /** Datos nuevos (duración, keyframes, marcas, corte real, tiempo actual). */
  actualizar(datos) {
    const durAntes = this.datos.duracion;
    this.datos = { ...this.datos, ...datos };
    if (this.datos.duracion !== durAntes) this.vista = { inicio: 0, fin: this.datos.duracion };
    this.pedirDibujo();
  }

  ponerVista(vista) {
    this.vista = ajustarVista(vista, this.datos.duracion);
    this.onVista?.(this.vista);
    this.pedirDibujo();
  }

  acercar(factor) {
    this.ponerVista(zoom(this.vista, factor, this.datos.actual, this.datos.duracion));
  }

  ajustar() {
    this.ponerVista({ inicio: 0, fin: this.datos.duracion });
  }

  pedirDibujo() {
    if (this.pendiente) return;
    this.pendiente = true;
    requestAnimationFrame(() => { this.pendiente = false; this.dibujar(); });
  }

  // ---- mouse -----------------------------------------------------------------

  ancho() { return this.canvas.clientWidth; }

  tiempoEn(e) {
    const r = this.canvas.getBoundingClientRect();
    const t = xToTime(e.clientX - r.left, this.vista, r.width);
    return Math.min(Math.max(t, 0), this.datos.duracion);
  }

  marcaCerca(e) {
    const r = this.canvas.getBoundingClientRect();
    const x = e.clientX - r.left;
    const { inicio, fin } = this.datos.marcas;
    const dI = Math.abs(timeToX(inicio, this.vista, r.width) - x);
    const dF = Math.abs(timeToX(fin, this.vista, r.width) - x);
    if (Math.min(dI, dF) > TOLERANCIA_MARCA) return null;
    return dI <= dF ? 'inicio' : 'fin';
  }

  alApretar(e) {
    if (!(this.datos.duracion > 0) || e.button !== 0) return;
    this.canvas.setPointerCapture(e.pointerId);
    const marca = this.marcaCerca(e);
    this.arrastre = marca ?? 'cabezal';
    if (marca) this.onMarca(marca, this.tiempoEn(e));
    else this.onSeek(this.tiempoEn(e));
  }

  alMover(e) {
    if (!this.arrastre) {
      this.canvas.style.cursor = this.datos.duracion > 0 && this.marcaCerca(e) ? 'ew-resize' : 'pointer';
      return;
    }
    if (this.arrastre === 'cabezal') this.onSeek(this.tiempoEn(e));
    else this.onMarca(this.arrastre, this.tiempoEn(e));
  }

  alSoltar(e) {
    if (this.arrastre && this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    this.arrastre = null;
  }

  alRueda(e) {
    if (!(this.datos.duracion > 0)) return;
    e.preventDefault();
    const span = this.vista.fin - this.vista.inicio;
    if (e.shiftKey) {
      const delta = (e.deltaY || e.deltaX) / 500 * span;
      this.ponerVista(desplazar(this.vista, delta, this.datos.duracion));
    } else {
      const factor = e.deltaY < 0 ? 0.8 : 1.25;
      this.ponerVista(zoom(this.vista, factor, this.tiempoEn(e), this.datos.duracion));
    }
  }

  // ---- dibujo ------------------------------------------------------------------

  dibujar() {
    const c = this.canvas;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const g = this.ctx;
    const col = this.colores;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.fillStyle = col['--linea-fondo'];
    g.fillRect(0, 0, w, h);

    const { duracion, keyframes, marcas, real, actual } = this.datos;
    if (!(duracion > 0) || this.vista.fin <= this.vista.inicio) return;
    const X = t => timeToX(t, this.vista, w);
    const pistaY = ALTO_REGLA + 4;
    const pistaH = h - pistaY - 4;

    // Pista
    g.fillStyle = col['--linea-pista'];
    g.fillRect(X(0), pistaY, X(duracion) - X(0), pistaH);

    // Regla
    const paso = pasoRegla(this.vista.fin - this.vista.inicio, w);
    g.font = '11px "Segoe UI", system-ui, sans-serif';
    g.textBaseline = 'middle';
    g.fillStyle = col['--linea-texto'];
    g.strokeStyle = col['--linea-reja'];
    g.lineWidth = 1;
    const primero = Math.ceil(this.vista.inicio / paso) * paso;
    for (let t = primero; t <= this.vista.fin + 1e-9; t += paso) {
      const x = Math.round(X(t)) + 0.5;
      g.beginPath();
      g.moveTo(x, ALTO_REGLA - 6);
      g.lineTo(x, h);
      g.stroke();
      g.fillText(formatTime(t, { ms: paso < 1 }).replace(/^00:/, ''), x + 4, ALTO_REGLA / 2);
    }

    // Franja del corte real: desde el keyframe hasta la marca de inicio.
    if (real.inicio < marcas.inicio) {
      g.fillStyle = col['--real'];
      g.fillRect(X(real.inicio), pistaY, X(marcas.inicio) - X(real.inicio), pistaH);
    }

    // Tramo elegido
    g.fillStyle = col['--tramo'];
    g.fillRect(X(marcas.inicio), pistaY, X(marcas.fin) - X(marcas.inicio), pistaH);

    // Keyframes
    g.strokeStyle = col['--keyframe'];
    g.lineWidth = 2;
    const espaciado = keyframes.length > 1 ? (X(keyframes[keyframes.length - 1]) - X(keyframes[0])) / (keyframes.length - 1) : Infinity;
    if (espaciado >= 3) {
      for (const k of keyframes) {
        if (k < this.vista.inicio || k > this.vista.fin) continue;
        const x = Math.round(X(k)) + 0.5;
        g.beginPath();
        g.moveTo(x, pistaY + pistaH - 10);
        g.lineTo(x, pistaY + pistaH);
        g.stroke();
      }
    }

    // Marcas de inicio y fin
    for (const [t, dir] of [[marcas.inicio, 1], [marcas.fin, -1]]) {
      const x = Math.round(X(t));
      g.fillStyle = col['--acento'];
      g.fillRect(x - (dir > 0 ? 0 : 3), pistaY, 3, pistaH);
      g.beginPath();
      g.moveTo(x, pistaY);
      g.lineTo(x + dir * 9, pistaY);
      g.lineTo(x, pistaY + 9);
      g.closePath();
      g.fill();
    }

    // Cabezal
    const xc = Math.round(X(actual)) + 0.5;
    g.strokeStyle = col['--cabezal'];
    g.fillStyle = col['--cabezal'];
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(xc, ALTO_REGLA - 2);
    g.lineTo(xc, h);
    g.stroke();
    g.beginPath();
    g.moveTo(xc - 6, 2);
    g.lineTo(xc + 6, 2);
    g.lineTo(xc, ALTO_REGLA - 2);
    g.closePath();
    g.fill();
  }
}
