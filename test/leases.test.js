import { test } from 'node:test'; import assert from 'node:assert/strict';
import { Leases } from '../lib/leases.js';

test('the camera is wanted while any window holds it: one window letting go does not take it from another', () => {
  let now = 0; const l = new Leases({ ttlMs: 90000, now: () => now });
  l.hold('app'); l.hold('tab'); assert.equal(l.any(), true);
  l.release('tab'); assert.equal(l.any(), true);
  l.release('app'); assert.equal(l.any(), false);
});
test('a window that went away without saying so stops counting after a while', () => {
  let now = 0; const l = new Leases({ ttlMs: 90000, now: () => now });
  l.hold('gone'); now = 60000; l.hold('here'); now = 100000; assert.equal(l.any(), true); assert.deepEqual(l.holders(), ['here']);
  now = 200000; assert.equal(l.any(), false);
});
test('a window that never held it cannot switch the camera off for others, and old pages without a name share one', () => {
  const l = new Leases({}); l.hold('app'); l.release('stranger'); assert.equal(l.any(), true);
  l.hold(undefined); l.release(''); assert.deepEqual(l.holders(), ['app']);
});
test('by default a window that vanished (the app was quit) frees the camera within half a minute', () => {
  let now = 0; const l = new Leases({ now: () => now }); l.hold('app'); now = 29000; assert.equal(l.any(), true); now = 31000; assert.equal(l.any(), false);
});
test('turned off by hand means off for every window, and none can take it back until it is turned on by hand', () => {
  const l = new Leases({}); l.hold('app'); l.hold('tab'); l.turnOff(); assert.equal(l.any(), false);
  assert.equal(l.hold('tab'), false); assert.equal(l.any(), false);
  l.turnOn(); assert.equal(l.hold('app'), true); assert.equal(l.any(), true);
});
