// Replies written while a book is still being written wait in line and go out one at a time.
import { test } from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { Library } from '../lib/library.js'; import { AgentRunner } from '../lib/agent.js';
const until = async (ok) => { for (let i = 0; i < 400; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 2)); } throw new Error('timed out'); };
// each run waits until the test lets it finish (or fail)
function mk(file = null) {
  const L = new Library({ file }), runs = [];
  const query = ({ prompt, options }) => {
    let go; const gate = new Promise((r) => { go = r; }); const run = { prompt, finish: () => go(), fail: () => go('boom') }; runs.push(run);
    const it = (async function* () { const sid = options.resume || 'new-1'; yield { type: 'system', subtype: 'init', session_id: sid }; const bad = await gate; if (bad) throw new Error(bad); yield { type: 'result', is_error: false, result: `answer to ${prompt}`, session_id: sid }; })();
    it.interrupt = async () => go(); return it;
  };
  const A = new AgentRunner({ library: L, query, settleMs: 1 });
  L.applyHook({ hook_event_name: 'Stop', session_id: 's1', cwd: '/w', last_assistant_message: 'one' });
  return { L, A, runs };
}

test('waiting replies go out one at a time, in order, after each answer', async () => {
  const { L, A, runs } = mk(); A.send('s1', 'a'); A.enqueue('s1', 'b'); A.enqueue('s1', 'c');
  assert.deepEqual(runs.map((r) => r.prompt), ['a']); assert.deepEqual(L.list()[0].queue.map((q) => q.text), ['b', 'c']);
  runs[0].finish(); await until(() => runs.length === 2); assert.equal(runs[1].prompt, 'b'); assert.equal(A.busy('s1'), true); assert.equal(L.get('s1').queue.length, 1);
  runs[1].finish(); await until(() => runs.length === 3); assert.equal(runs[2].prompt, 'c');
  runs[2].finish(); await until(() => !A.busy('s1'));
  assert.deepEqual(L.get('s1').chapters.map((c) => c.prompt).slice(1), ['a', 'b', 'c']); assert.equal(L.get('s1').queue.length, 0);
});
test('a chapter followed by a waiting reply is recorded as answered unread', async () => {
  const { L, A, runs } = mk(); A.send('s1', 'a'); A.enqueue('s1', 'b'); runs[0].finish(); await until(() => runs.length === 2);
  const c = L.get('s1').chapters[1]; assert.equal(c.reply, 'b'); assert.equal(c.answeredUnread, true); runs[1].finish(); await until(() => !A.busy('s1'));
});
test('a waiting reply can be taken back, once', async () => {
  const { L, A, runs } = mk(); A.send('s1', 'a'); const q = A.enqueue('s1', 'b');
  assert.equal(A.unqueue('s1', q.id).text, 'b'); assert.equal(A.unqueue('s1', q.id), null); runs[0].finish(); await until(() => !A.busy('s1')); assert.equal(runs.length, 1);
});
test('stopping holds the line until the reader lets it go on', async () => {
  const { L, A, runs } = mk(); const p = A.send('s1', 'a'); A.enqueue('s1', 'b'); await A.stop('s1'); await p;
  assert.equal(A.busy('s1'), false); assert.equal(runs.length, 1); assert.equal(L.get('s1').queue.length, 1);
  assert.equal(A.next('s1'), true); assert.equal(runs[1].prompt, 'b'); assert.equal(A.next('s1'), false); runs[1].finish(); await until(() => !A.busy('s1'));
});
test('a failed run holds the line', async () => {
  const { L, A, runs } = mk(); const p = A.send('s1', 'a'); A.enqueue('s1', 'b'); runs[0].fail(); await assert.rejects(p, /boom/);
  assert.equal(runs.length, 1); assert.equal(L.get('s1').queue.length, 1);
});
test('only a book being written here takes waiting replies, and never an empty one', () => {
  const { A } = mk(); assert.throws(() => A.enqueue('nope', 'b'), /no such book/); assert.throws(() => A.enqueue('s1', 'b'), /not being written/);
  A.send('s1', 'a'); assert.throws(() => A.enqueue('s1', '  '), /empty/);
});
test('the line survives a restart and does not start by itself', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'clib-q-')), 'l.json'); const { L, A } = mk(file); A.send('s1', 'a'); A.enqueue('s1', 'b'); await L.flush();
  const again = new Library({ file }).list()[0]; assert.equal(again.state, 'idle'); assert.equal(again.interrupted, true); assert.deepEqual(again.queue.map((q) => q.text), ['b']);
});
