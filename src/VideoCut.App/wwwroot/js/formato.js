// Formatos de tiempo y tamaño. Sin DOM: se prueba con node --test
// (tests/web/formato.test.mjs).

/**
 * Segundos → "hh:mm:ss.mmm" (horas siempre, milisegundos opcionales).
 * Redondea al milisegundo y nunca muestra "60" en segundos o minutos.
 */
export function formatTime(seconds, { ms = true } = {}) {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const totalMs = Math.round(seconds * 1000);
  const h = Math.floor(totalMs / 3_600_000);
  const m = Math.floor((totalMs % 3_600_000) / 60_000);
  const s = Math.floor((totalMs % 60_000) / 1000);
  const resto = totalMs % 1000;
  const base = [h, m, s].map(n => String(n).padStart(2, '0')).join(':');
  return ms ? base + '.' + String(resto).padStart(3, '0') : base;
}

/** Bytes → "850 KB", "1,2 GB" (separador decimal con coma). */
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  const unidades = ['B', 'KB', 'MB', 'GB', 'TB'];
  let valor = bytes;
  let i = 0;
  while (valor >= 1024 && i < unidades.length - 1) {
    valor /= 1024;
    i++;
  }
  const texto = i === 0 || valor >= 100 ? String(Math.round(valor)) : valor.toFixed(1).replace('.', ',');
  return texto + ' ' + unidades[i];
}

/** "1920×1080 · 29,97 cps" con lo que haya. */
export function formatVideo({ width, height, fps }) {
  const partes = [];
  if (width && height) partes.push(width + '×' + height);
  if (fps) partes.push(String(Math.round(fps * 1000) / 1000).replace('.', ',') + ' cps');
  return partes.join(' · ');
}
