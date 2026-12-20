import { test } from 'node:test'; import assert from 'node:assert/strict';
import { MouthDetector } from '../public/core/mouth.js'; import { BreathCounter } from '../public/core/breath.js';
const feed = (d, f, from, to) => { for (let t = from; t < to; t += 33) d.push(t, f(t)); };

test('closed mouth with pixel noise is not moving', () => {
  const d = new MouthDetector(); feed(d, (t) => (t % 99 === 0 ? 0.003 : 0), 0, 3000); assert.equal(d.moving(3000), false);
});
test('silent mouthing is moving, and stops after the grace', () => {
  const d = new MouthDetector(); feed(d, (t) => 0.008 + 0.008 * Math.sin(t / 60), 0, 2000);
  assert.equal(d.moving(2000), true); feed(d, () => 0.001, 2000, 3200);
  assert.equal(d.moving(2300), true); assert.equal(d.moving(3200), false);
});
test('holding the mouth slightly open counts as moving', () => {
  const d = new MouthDetector(); feed(d, () => 0.012, 0, 2000); assert.equal(d.moving(2000), true);
});
test('no samples for a second means not moving', () => {
  const d = new MouthDetector(); feed(d, (t) => 0.02 * Math.sin(t / 60) ** 2, 0, 1000); assert.equal(d.moving(2500), false);
});
test('deep breaths are counted once each, resting breaths are not', () => {
  const b = new BreathCounter(); let n = 0;
  for (let t = 0; t < 30000; t += 33) n += b.push(t, 0.5 * Math.sin(t / 640)) ? 1 : 0;       // resting, peak to trough 1.0
  assert.equal(n, 0);
  for (let t = 30000; t < 50000; t += 33) n += b.push(t, 2.5 * Math.sin(t / 800)) ? 1 : 0;    // deep, about 4 cycles
  assert.ok(n >= 3 && n <= 5, `counted ${n}`);
});
test('a slow drift without a cycle is not a breath', () => {
  const b = new BreathCounter(); let n = 0; for (let t = 0; t < 20000; t += 33) n += b.push(t, -t / 20000) ? 1 : 0; assert.equal(n, 0);
});
