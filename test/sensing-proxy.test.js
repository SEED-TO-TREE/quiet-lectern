import { test } from 'node:test'; import assert from 'node:assert/strict'; import { EventEmitter } from 'node:events';
import { SensingProxy } from '../lib/sensing-proxy.js';
// a stand-in for the child process that runs the camera SDK
function fakeFork() { const kids = []; const fork = () => { const c = new EventEmitter(); c.sent = []; c.send = (m) => c.sent.push(m); c.kill = () => { c.killed = true; setTimeout(() => c.emit('exit', 0, 'SIGTERM'), 0); }; c.connected = true; kids.push(c); return c; }; return { fork, kids }; }
const tick = () => new Promise((r) => setTimeout(r, 5));

test('the camera runs in a separate process: start asks it to start, signals and camera states come back', async () => {
  const { fork, kids } = fakeFork(); const s = new SensingProxy({ apiKey: 'k', fork }); const got = [];
  s.on('signal', (x) => got.push(['signal', x])); s.on('camera', (x) => got.push(['camera', x.state]));
  await s.start(); assert.equal(kids.length, 1); assert.deepEqual(kids[0].sent[0], { type: 'start', apiKey: 'k' });
  kids[0].emit('message', { type: 'camera', status: { state: 'on', facing: true } }); kids[0].emit('message', { type: 'signal', signal: { t: 1, open: 0.01, chest: [] } });
  assert.equal(s.status.state, 'on'); assert.deepEqual(got.at(-1), ['signal', { t: 1, open: 0.01, chest: [] }]);
});
test('if the camera process dies (a crash inside the SDK), the server keeps running and says what happened', async () => {
  const { fork, kids } = fakeFork(); const s = new SensingProxy({ apiKey: 'k', fork }); const cams = []; s.on('camera', (c) => cams.push(c));
  await s.start(); kids[0].emit('message', { type: 'camera', status: { state: 'on', facing: true } });
  kids[0].emit('exit', null, 'SIGABRT'); await tick();
  assert.equal(s.status.state, 'error'); assert.match(s.status.reason, /stopped unexpectedly/); assert.equal(cams.at(-1).state, 'error');
  await s.start(); assert.equal(kids.length, 2);                 // and it can be started again
});
test('stop ends the process and reports the camera off, without calling it an error', async () => {
  const { fork, kids } = fakeFork(); const s = new SensingProxy({ apiKey: 'k', fork }); await s.start(); kids[0].emit('message', { type: 'camera', status: { state: 'on', facing: true } });
  await s.stop(); await tick(); assert.equal(kids[0].killed, true); assert.equal(s.status.state, 'off');
});
test('without a key, or when the SDK is unavailable, no process is started', async () => {
  const { fork, kids } = fakeFork(); const a = new SensingProxy({ apiKey: '', fork }); await a.start(); assert.equal(kids.length, 0); assert.equal(a.status.state, 'error');
  const b = new SensingProxy({ apiKey: 'k', fork, unavailable: 'no SDK here' }); await b.start(); assert.equal(kids.length, 0); assert.equal(b.status.reason, 'no SDK here');
});
test('starting twice does not start two cameras', async () => {
  const { fork, kids } = fakeFork(); const s = new SensingProxy({ apiKey: 'k', fork }); await s.start(); await s.start(); assert.equal(kids.length, 1);
});
test('signals still on their way when the camera is turned off are dropped', async () => {
  const { fork, kids } = fakeFork(); const s = new SensingProxy({ apiKey: 'k', fork }); let n = 0; s.on('signal', () => n++);
  await s.start(); kids[0].emit('message', { type: 'camera', status: { state: 'on', facing: true } }); const done = s.stop();
  kids[0].emit('message', { type: 'signal', signal: { open: 0.1 } }); kids[0].emit('message', { type: 'camera', status: { state: 'on', facing: true } });
  await done; await tick(); assert.equal(n, 0); assert.equal(s.status.state, 'off');
});
test('off is said at once, and turning on again while the old process is still leaving starts a new one', async () => {
  const { fork, kids } = fakeFork(); const s = new SensingProxy({ apiKey: 'k', fork }); await s.start(); kids[0].emit('message', { type: 'camera', status: { state: 'on', facing: true } });
  const done = s.stop(); assert.equal(s.status.state, 'off'); await s.start(); assert.equal(s.status.state, 'starting'); assert.equal(kids.length, 1);
  await done; await tick(); assert.equal(kids.length, 2); assert.equal(s.status.state, 'starting');
  const a = s.stop(); s.start(); const b = s.stop(); await Promise.all([a, b]); await tick(); assert.equal(kids.length, 2); assert.equal(s.status.state, 'off');
});
