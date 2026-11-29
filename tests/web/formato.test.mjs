// node --test "tests/web/*.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatTime, formatBytes, formatVideo } from '../../src/VideoCut.App/wwwroot/js/formato.js';

test('formatTime: horas, minutos, segundos y milisegundos', () => {
  assert.equal(formatTime(0), '00:00:00.000');
  assert.equal(formatTime(7.5), '00:00:07.500');
  assert.equal(formatTime(65.25), '00:01:05.250');
  assert.equal(formatTime(3725.004), '01:02:05.004');
  assert.equal(formatTime(36000), '10:00:00.000');
});

test('formatTime: redondea al milisegundo sin mostrar 60', () => {
  assert.equal(formatTime(59.9996), '00:01:00.000');
  assert.equal(formatTime(3599.9999), '01:00:00.000');
  assert.equal(formatTime(1 / 3), '00:00:00.333');
  assert.equal(formatTime(2 / 3), '00:00:00.667');
});

test('formatTime: sin milisegundos', () => {
  assert.equal(formatTime(65.25, { ms: false }), '00:01:05');
});

test('formatTime: valores raros dan cero', () => {
  for (const v of [-1, NaN, Infinity, undefined, null]) assert.equal(formatTime(v), '00:00:00.000');
});

test('formatBytes', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(1023), '1023 B');
  assert.equal(formatBytes(1024), '1,0 KB');
  assert.equal(formatBytes(1536), '1,5 KB');
  assert.equal(formatBytes(150 * 1024 * 1024), '150 MB');
  assert.equal(formatBytes(1.25 * 1024 ** 3), '1,3 GB');
  assert.equal(formatBytes(-5), '—');
  assert.equal(formatBytes(NaN), '—');
});

test('formatVideo', () => {
  assert.equal(formatVideo({ width: 1920, height: 1080, fps: 29.97 }), '1920×1080 · 29,97 cps');
  assert.equal(formatVideo({ width: 1280, height: 720, fps: 30 }), '1280×720 · 30 cps');
  assert.equal(formatVideo({ fps: 23.976023 }), '23,976 cps');
  assert.equal(formatVideo({}), '');
});
