import { test } from 'node:test'; import assert from 'node:assert/strict';
import { planInstall, planRemove } from '../lib/install-hooks.js';
const U = 'http://127.0.0.1:5174/hook';
test('adds four hooks and keeps everything else', () => {
  const s = { model: 'x', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'mine.sh' }] }] } }; const out = planInstall(s, U);
  assert.equal(out.model, 'x'); assert.equal(out.hooks.Stop.length, 2); assert.equal(out.hooks.Stop[0].hooks[0].command, 'mine.sh');
  for (const e of ['SessionStart', 'UserPromptSubmit', 'Stop', 'SessionEnd']) assert.ok(JSON.stringify(out.hooks[e]).includes(U));
  assert.deepEqual(s.hooks.Stop.length, 1);
});
test('installing twice changes nothing the second time', () => {
  const once = planInstall({}, U); assert.deepEqual(planInstall(once, U), once);
});
test('remove takes out only ours', () => {
  const s = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'mine.sh' }] }] } };
  assert.deepEqual(planRemove(planInstall(s, U)), s); assert.deepEqual(planRemove(planInstall({ a: 1 }, U)), { a: 1 });
});
test('a hook never blocks or slows a session: short timeout, continue on failure', () => {
  const h = planInstall({}, U).hooks.Stop[0].hooks[0]; assert.equal(h.type, 'http'); assert.ok(h.timeout <= 3); assert.equal(h.onFailure, 'continue');
});
