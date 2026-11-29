// Cuentas de la línea de tiempo y de las marcas. Sin DOM: se prueba con
// node --test (tests/web/linea.test.mjs).
//
// Todos los tiempos en segundos, en la escala de los keyframes que manda C#
// (relativos al inicio del archivo). La equivalencia exacta con el 0 del
// <video> se confirma en la E2.4.

/** Margen para considerar que un tiempo "cae" sobre un keyframe (igual que LosslessCutter.Epsilon). */
export const EPS = 0.001;

/** Lo mínimo que se puede ver de la línea de tiempo al acercar. */
export const VISTA_MINIMA = 0.5;

const limitar = (v, min, max) => Math.min(Math.max(v, min), max);

// ---- tiempo ↔ píxel ------------------------------------------------------------

export function timeToX(t, vista, ancho) {
  return ((t - vista.inicio) / (vista.fin - vista.inicio)) * ancho;
}

export function xToTime(x, vista, ancho) {
  return vista.inicio + (x / ancho) * (vista.fin - vista.inicio);
}

// ---- vista (zoom y desplazamiento) ------------------------------------------------

/** Deja la vista dentro de [0, duración], con un tamaño entre VISTA_MINIMA y la duración. */
export function ajustarVista(vista, duracion) {
  if (!(duracion > 0)) return { inicio: 0, fin: 0 };
  const span = limitar(vista.fin - vista.inicio, Math.min(VISTA_MINIMA, duracion), duracion);
  const inicio = limitar(vista.inicio, 0, duracion - span);
  return { inicio, fin: inicio + span };
}

/**
 * Acerca (factor < 1) o aleja (factor > 1) dejando quieto el punto "ancla":
 * lo que está bajo el mouse sigue bajo el mouse.
 */
export function zoom(vista, factor, ancla, duracion) {
  const span = vista.fin - vista.inicio;
  const nuevo = span * factor;
  const r = span > 0 ? (ancla - vista.inicio) / span : 0;
  const inicio = ancla - r * nuevo;
  return ajustarVista({ inicio, fin: inicio + nuevo }, duracion);
}

export function desplazar(vista, delta, duracion) {
  return ajustarVista({ inicio: vista.inicio + delta, fin: vista.fin + delta }, duracion);
}

/** Corre la vista lo justo para que se vea t (con un margen del 5 %). */
export function seguir(vista, t, duracion) {
  const span = vista.fin - vista.inicio;
  const margen = span * 0.05;
  if (t < vista.inicio + margen) return ajustarVista({ inicio: t - margen, fin: t - margen + span }, duracion);
  if (t > vista.fin - margen) return ajustarVista({ inicio: t + margen - span, fin: t + margen }, duracion);
  return vista;
}

// ---- keyframes -------------------------------------------------------------------

/**
 * El keyframe donde arranca de verdad un corte sin pérdida que empieza en t:
 * el último que no pasa de t (con margen). Misma regla que
 * LosslessCutter.KeyframeAtOrBefore en C#.
 */
export function keyframeDelCorte(kfs, t) {
  let mejor = kfs.length > 0 ? Math.min(kfs[0], 0) : 0;
  for (const k of kfs) {
    if (k <= t + EPS) mejor = k;
    else break;
  }
  return Math.max(mejor, 0);
}

/** Para navegar (↑): el keyframe anterior, estrictamente antes de t. */
export function keyframePrevio(kfs, t) {
  let previo = null;
  for (const k of kfs) {
    if (k < t - EPS) previo = k;
    else break;
  }
  return previo;
}

/** Para navegar (↓): el keyframe siguiente, estrictamente después de t. */
export function keyframeSiguiente(kfs, t) {
  for (const k of kfs) if (k > t + EPS) return k;
  return null;
}

// ---- cuadros ---------------------------------------------------------------------

/** Número del cuadro que se ve en t. */
export function cuadro(t, fps) {
  return Math.floor(t * fps + 1e-6);
}

/**
 * Tiempo para ver el cuadro siguiente (dir = 1) o el anterior (dir = -1).
 * Apunta un poquito dentro del cuadro para que el redondeo no muestre el de al lado.
 */
export function pasoCuadro(t, fps, dir, duracion) {
  const n = Math.max(0, cuadro(t, fps) + dir);
  return limitar(n / fps + 1e-4, 0, duracion);
}

// ---- marcas ----------------------------------------------------------------------

/**
 * Marca el inicio en t. Si queda en o después del fin, el fin pasa al final
 * del video. Si así tampoco queda un tramo, no cambia nada.
 */
export function marcarInicio(marcas, t, duracion) {
  const inicio = limitar(t, 0, duracion);
  const fin = marcas.fin > inicio + EPS ? marcas.fin : duracion;
  return fin - inicio > EPS ? { inicio, fin } : marcas;
}

/** Marca el fin en t. Si queda en o antes del inicio, el inicio pasa a 0. */
export function marcarFin(marcas, t, duracion) {
  const fin = limitar(t, 0, duracion);
  const inicio = marcas.inicio < fin - EPS ? marcas.inicio : 0;
  return fin - inicio > EPS ? { inicio, fin } : marcas;
}

/**
 * Lo que se va a cortar de verdad sin recodificar: desde el keyframe anterior
 * al inicio marcado. "adelanto" = cuánto antes de la marca arranca.
 */
export function corteReal(marcas, kfs) {
  const inicio = keyframeDelCorte(kfs, marcas.inicio);
  return { inicio, fin: marcas.fin, adelanto: Math.max(0, marcas.inicio - inicio) };
}

// ---- regla -----------------------------------------------------------------------

const PASOS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200];

/** Paso de las marcas de la regla para que queden a por lo menos minPx píxeles. */
export function pasoRegla(span, ancho, minPx = 80) {
  if (!(span > 0) || !(ancho > 0)) return 1;
  const porPixel = span / ancho;
  for (const p of PASOS) if (p / porPixel >= minPx) return p;
  return PASOS[PASOS.length - 1];
}
