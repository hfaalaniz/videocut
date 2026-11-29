// Monitor de la verificación: sigue el log que se escribió último en
// diagnostico/logs (la suite o las mutaciones) y dibuja el avance.
// No se cierra solo. Lo arranca la tarea de VS Code "Progreso de la verificación".
//
// Uso: node diagnostico/romper/progreso.mjs [--una-vez]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const logs = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'logs');
const unaVez = process.argv.includes('--una-vez');

function ultimoLog() {
  let mejor = null;
  for (const n of fs.existsSync(logs) ? fs.readdirSync(logs) : []) {
    if (!n.endsWith('.log')) continue;
    const t = fs.statSync(path.join(logs, n)).mtimeMs;
    if (!mejor || t > mejor.t) mejor = { n, t };
  }
  return mejor;
}

function barra(n, total, ancho = 30) {
  const llenos = total > 0 ? Math.round((n / total) * ancho) : 0;
  return '█'.repeat(llenos) + '░'.repeat(ancho - llenos);
}

function dibujar() {
  const u = ultimoLog();
  const lineas = [];
  if (!u) {
    lineas.push('Sin logs todavía en diagnostico/logs.');
  } else {
    const texto = fs.readFileSync(path.join(logs, u.n), 'utf8');
    const hace = Math.round((Date.now() - u.t) / 1000);
    lineas.push(`${u.n}  (escrito hace ${hace}s)`);
    const final = texto.match(/salida=(\d+)/);
    const conts = [...texto.matchAll(/\[(\d+)\/(\d+) · ([^·\]]+) · faltan ~([^\]]+)\]/g)];
    if (conts.length > 0) {
      const [, n, total, pasado, falta] = conts[conts.length - 1];
      lineas.push(`${barra(+n, +total)}  ${n}/${total}  ${pasado.trim()}  faltan ~${falta.trim()}`);
      const det = (texto.match(/^detectada/gm) || []).length;
      const nodet = (texto.match(/^(NO detectada|NO COMPILA|TOPE|SIN PRUEBAS)/gm) || []).length;
      const tes = (texto.match(/^testigo ok/gm) || []).length;
      const tesMal = (texto.match(/^TESTIGO FALLÓ/gm) || []).length;
      lineas.push(`detectadas ${det} · no detectadas ${nodet} · testigo ok ${tes} · testigo falló ${tesMal}`);
    } else {
      // Suite de dotnet test
      const ok = (texto.match(/^\s+(Correctas|Passed)\s/gm) || []).length;
      const mal = (texto.match(/^\s+(Con error|Failed)\s/gm) || []).length;
      lineas.push(`pruebas: ${ok} correctas · ${mal} con error`);
      const tot = texto.match(/Pruebas totales: (\d+)/);
      if (tot) lineas.push(`total ${tot[1]} — terminada`);
    }
    if (final) lineas.push(final[1] === '0' ? 'TERMINADA: todo bien (salida=0)' : `TERMINADA con problemas (salida=${final[1]})`);
  }
  if (!unaVez) process.stdout.write('\x1b[2J\x1b[H');
  console.log(lineas.join('\n'));
}

dibujar();
if (!unaVez) setInterval(dibujar, 2000);
