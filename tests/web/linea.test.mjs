// node --test "tests/web/*.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../../src/VideoCut.App/wwwroot/js/linea.js';
import { parseTime } from '../../src/VideoCut.App/wwwroot/js/formato.js';

const cerca = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);
const KF = [0, 2, 4, 6, 8];

test('parseTime: formatos aceptados', () => {
  assert.equal(parseTime('00:00:07.500'), 7.5);
  assert.equal(parseTime('01:02:05.004'), 3725.004);
  assert.equal(parseTime('1:05,25'), 65.25);
  assert.equal(parseTime('8,25'), 8.25);
  assert.equal(parseTime('12'), 12);
  assert.equal(parseTime('  3.5  '), 3.5);
  assert.equal(parseTime('90'), 90);          // sin ":" los segundos pueden pasar de 60
});

test('parseTime: lo que no se entiende da null', () => {
  for (const t of ['', 'abc', '1:2:3:4', '00:60', '1:60:00', '-3', '3.', '.5', '1..2', '1:', null, undefined, 5]) {
    assert.equal(parseTime(t), null, String(t));
  }
});

test('timeToX y xToTime son inversas', () => {
  const vista = { inicio: 2, fin: 12 };
  assert.equal(L.timeToX(2, vista, 1000), 0);
  assert.equal(L.timeToX(7, vista, 1000), 500);
  assert.equal(L.timeToX(12, vista, 1000), 1000);
  cerca(L.xToTime(L.timeToX(5.37, vista, 800), vista, 800), 5.37);
});

test('ajustarVista: dentro del video y con tamaño mínimo', () => {
  assert.deepEqual(L.ajustarVista({ inicio: -3, fin: 2 }, 10), { inicio: 0, fin: 5 });
  assert.deepEqual(L.ajustarVista({ inicio: 8, fin: 13 }, 10), { inicio: 5, fin: 10 });
  assert.deepEqual(L.ajustarVista({ inicio: 0, fin: 50 }, 10), { inicio: 0, fin: 10 });
  assert.deepEqual(L.ajustarVista({ inicio: 4, fin: 4.1 }, 10), { inicio: 4, fin: 4 + L.VISTA_MINIMA });
  assert.deepEqual(L.ajustarVista({ inicio: 0, fin: 1 }, 0), { inicio: 0, fin: 0 });
});

test('zoom: el punto bajo el mouse queda quieto', () => {
  const v = L.zoom({ inicio: 0, fin: 10 }, 0.5, 4, 10);
  cerca(v.fin - v.inicio, 5);
  cerca((4 - v.inicio) / (v.fin - v.inicio), 0.4);
  const lejos = L.zoom(v, 4, 4, 10);
  assert.deepEqual(lejos, { inicio: 0, fin: 10 });
});

test('desplazar y seguir', () => {
  assert.deepEqual(L.desplazar({ inicio: 2, fin: 4 }, 1, 10), { inicio: 3, fin: 5 });
  assert.deepEqual(L.desplazar({ inicio: 2, fin: 4 }, 100, 10), { inicio: 8, fin: 10 });
  assert.deepEqual(L.seguir({ inicio: 2, fin: 4 }, 3, 10), { inicio: 2, fin: 4 });
  const v = L.seguir({ inicio: 2, fin: 4 }, 6, 10);
  assert.ok(v.inicio < 6 && v.fin > 6 && Math.abs(v.fin - v.inicio - 2) < 1e-9);
});

test('keyframeDelCorte: el último que no pasa del inicio (como en C#)', () => {
  assert.equal(L.keyframeDelCorte(KF, 3.5), 2);
  assert.equal(L.keyframeDelCorte(KF, 4), 4);
  assert.equal(L.keyframeDelCorte(KF, 3.9995), 4);
  assert.equal(L.keyframeDelCorte(KF, 3.99), 2);
  assert.equal(L.keyframeDelCorte(KF, 9.5), 8);
  assert.equal(L.keyframeDelCorte([], 5), 0);
  assert.equal(L.keyframeDelCorte([0.021, 2.021], 1.5), 0.021);
  assert.equal(L.keyframeDelCorte([0.021, 2.021], 2.5), 2.021);
});

test('keyframePrevio y keyframeSiguiente: estrictos', () => {
  assert.equal(L.keyframePrevio(KF, 4), 2);
  assert.equal(L.keyframePrevio(KF, 4.5), 4);
  assert.equal(L.keyframePrevio(KF, 0), null);
  assert.equal(L.keyframeSiguiente(KF, 4), 6);
  assert.equal(L.keyframeSiguiente(KF, 3.2), 4);
  assert.equal(L.keyframeSiguiente(KF, 8), null);
});

test('cuadros: número y paso', () => {
  assert.equal(L.cuadro(1, 30), 30);
  assert.equal(L.cuadro(1.0333, 30), 30);
  assert.equal(L.cuadro(1.03334, 30), 31);
  cerca(L.pasoCuadro(1, 30, 1, 10), 31 / 30 + 1e-4);
  cerca(L.pasoCuadro(1, 30, -1, 10), 29 / 30 + 1e-4);
  cerca(L.pasoCuadro(0, 30, -1, 10), 1e-4);
  assert.equal(L.pasoCuadro(9.99, 30, 1, 10), 10);
  // Diez pasos adelante desde 0 dan el cuadro 10.
  let t = 0;
  for (let i = 0; i < 10; i++) t = L.pasoCuadro(t, 30, 1, 10);
  assert.equal(L.cuadro(t, 30), 10);
});

test('marcarInicio', () => {
  assert.deepEqual(L.marcarInicio({ inicio: 0, fin: 10 }, 3.5, 10), { inicio: 3.5, fin: 10 });
  assert.deepEqual(L.marcarInicio({ inicio: 0, fin: 5 }, 7, 10), { inicio: 7, fin: 10 });   // pasa al fin: el fin va al final
  assert.deepEqual(L.marcarInicio({ inicio: 0, fin: 10 }, -2, 10), { inicio: 0, fin: 10 });
  assert.deepEqual(L.marcarInicio({ inicio: 1, fin: 5 }, 10, 10), { inicio: 1, fin: 5 });   // no queda tramo: no cambia
});

test('marcarFin', () => {
  assert.deepEqual(L.marcarFin({ inicio: 2, fin: 10 }, 7, 10), { inicio: 2, fin: 7 });
  assert.deepEqual(L.marcarFin({ inicio: 6, fin: 10 }, 3, 10), { inicio: 0, fin: 3 });     // antes del inicio: el inicio va a 0
  assert.deepEqual(L.marcarFin({ inicio: 2, fin: 10 }, 99, 10), { inicio: 2, fin: 10 });
  assert.deepEqual(L.marcarFin({ inicio: 2, fin: 5 }, 0, 10), { inicio: 2, fin: 5 });       // no queda tramo: no cambia
});

test('corteReal: arranca en el keyframe y dice cuánto antes', () => {
  assert.deepEqual(L.corteReal({ inicio: 3.5, fin: 7 }, KF), { inicio: 2, fin: 7, adelanto: 1.5 });
  assert.deepEqual(L.corteReal({ inicio: 4, fin: 7 }, KF), { inicio: 4, fin: 7, adelanto: 0 });
  assert.deepEqual(L.corteReal({ inicio: 3.5, fin: 7 }, []), { inicio: 0, fin: 7, adelanto: 3.5 });
});

test('pasoRegla: marcas a por lo menos 80 px', () => {
  assert.equal(L.pasoRegla(10, 1000), 1);
  assert.equal(L.pasoRegla(10, 400), 2);
  assert.equal(L.pasoRegla(3600, 1200), 300);
  assert.equal(L.pasoRegla(1, 1000), 0.1);
  assert.equal(L.pasoRegla(0, 1000), 1);
  assert.equal(L.pasoRegla(1e7, 100), 7200);
});
