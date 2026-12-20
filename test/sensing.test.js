import { test } from 'node:test'; import assert from 'node:assert/strict';
import { reduceMetrics, Sensing } from '../lib/sensing.js';
const pts = (gap) => { const v = Array.from({ length: 478 }, () => ({ x: 0, y: 0 })); v[10] = { x: 0, y: 100 }; v[152] = { x: 0, y: 400 }; v[13] = { x: 0, y: 300 }; v[14] = { x: 0, y: 300 + gap }; return v; };
const MT = { CHEST_BREATHING: 0, ABDOMEN_BREATHING: 1, FACE_LANDMARKS: 11, BREATHING_RATE: 2, PULSE_RATE: 15 };

test('mouth opening is lip gap over face height', () => {
  assert.equal(reduceMetrics({ face: { landmarks: [{ value: pts(6) }] } }).open, 0.02);
});
test('no face gives null, chest trace passes through', () => {
  assert.deepEqual(reduceMetrics({ breathing: { upperTrace: [{ value: 1.5 }, { value: 2 }] } }), { open: null, chest: [1.5, 2] });
});
test('a short or malformed landmark list gives null instead of throwing', () => {
  assert.equal(reduceMetrics({ face: { landmarks: [{ value: [{ x: 1, y: 1 }] }] } }).open, null);
  assert.equal(reduceMetrics(null).open, null);
});
test('only landmarks and breathing traces are requested, telemetry off', async () => {
  let cfg; class Fake { constructor(c) { cfg = c; } on() {} useCamera() {} start() {} async stop() {} }
  const s = new Sensing({ SDK: Fake, apiKey: 'k', MetricType: MT });
  await s.start(); assert.deepEqual([...cfg.requestedMetrics].sort((a, b) => a - b), [0, 1, 11]); assert.equal(cfg.enableTelemetry, false);
});
test('missing key ends in camera error with a reason, never a throw', async () => {
  const seen = []; const s = new Sensing({ SDK: class {}, apiKey: '', MetricType: MT }); s.on('camera', (c) => seen.push(c)); await s.start();
  assert.equal(seen.at(-1).state, 'error'); assert.ok(seen.at(-1).reason);
});
test('a start failure ends in camera error with a reason, never a throw', async () => {
  const seen = []; class Boom { on() {} useCamera() { throw Object.assign(new Error('no camera'), { code: 7 }); } start() {} async stop() {} }
  const s = new Sensing({ SDK: Boom, apiKey: 'k', MetricType: MT }); s.on('camera', (c) => seen.push(c)); await s.start();
  assert.equal(seen.at(-1).state, 'error'); assert.match(seen.at(-1).reason, /no camera/);
});
test('a fatal SDK error while running turns the camera off with the reason', async () => {
  const seen = []; let handlers = {}; class Fake { on(e, f) { handlers[e] = f; } useCamera() {} start() {} async stop() {} }
  const s = new Sensing({ SDK: Fake, apiKey: 'k', MetricType: MT, SmartSpectraErrorCode: { kCreditExhausted: 4 } }); s.on('camera', (c) => seen.push(c)); await s.start();
  handlers.error(4, 'out of credits', false); await new Promise((r) => setTimeout(r, 10));
  assert.equal(seen.at(-1).state, 'error'); assert.match(seen.at(-1).reason, /kCreditExhausted|out of credits/);
});
test('looking away is reported as not facing', async () => {
  const seen = []; let handlers = {}; class Fake { on(e, f) { handlers[e] = f; } useCamera() {} start() {} async stop() {} }
  const s = new Sensing({ SDK: Fake, apiKey: 'k', MetricType: MT, ValidationCode: { kOk: 0, kFaceNotForward: 9 } }); s.on('camera', (c) => seen.push(c)); await s.start();
  handlers.validationStatus(9, 0, 'Look at the camera.'); assert.equal(seen.at(-1).facing, false); assert.equal(seen.at(-1).hint, 'Look at the camera.');
  handlers.validationStatus(0, 0, 'Hold still.'); assert.equal(seen.at(-1).facing, true);
});
