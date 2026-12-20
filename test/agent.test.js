import { test } from 'node:test'; import assert from 'node:assert/strict';
import { Library } from '../lib/library.js'; import { AgentRunner } from '../lib/agent.js';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// a fake Agent SDK query(): yields an init message with the session id, optionally asks permission, then a result
const fakeQuery = (script, seen) => ({ prompt, options }) => (async function* () {
  seen.push({ prompt, options: { cwd: options.cwd, resume: options.resume } });
  const sid = options.resume || script.sid || 'new-1';
  yield { type: 'system', subtype: 'init', session_id: sid };
  if (script.tool) script.decision = await options.canUseTool(script.tool, { file_path: '/x' });
  if (script.throws) throw new Error(script.throws);
  if (script.hook) script.hook(sid);                       // what the installed Stop hook would do
  yield { type: 'result', subtype: 'success', is_error: false, result: script.text || 'ok', session_id: sid };
})();
const mk = (script = {}) => { const L = new Library({ file: null }), seen = [], events = []; const A = new AgentRunner({ library: L, query: fakeQuery(script, seen), emit: (t, d) => events.push([t, d]), settleMs: 5 }); return { L, A, seen, events, script }; };

test('a reply continues the same session in the book folder', async () => {
  const { L, A, seen } = mk(); L.applyHook({ hook_event_name: 'Stop', session_id: 's1', cwd: '/w/proj', last_assistant_message: 'one' });
  await A.send('s1', 'go on'); assert.deepEqual(seen[0], { prompt: 'go on', options: { cwd: '/w/proj', resume: 's1' } }); assert.equal(L.get('s1').kind, 'lectern');
});
test('without hooks the answer still becomes a chapter, with the prompt that caused it', async () => {
  const { L, A } = mk({ text: 'two' }); L.applyHook({ hook_event_name: 'Stop', session_id: 's1', cwd: '/w/proj', last_assistant_message: 'one' });
  await A.send('s1', 'go on'); const b = L.get('s1'); assert.equal(b.chapters.length, 2); assert.equal(b.chapters[1].markdown, 'two'); assert.equal(b.chapters[1].prompt, 'go on'); assert.equal(b.state, 'idle');
});
test('with hooks installed the chapter is not added twice', async () => {
  const s = { text: 'two' }; const { L, A } = mk(s); L.applyHook({ hook_event_name: 'Stop', session_id: 's1', cwd: '/w/proj', last_assistant_message: 'one' });
  s.hook = (sid) => L.applyHook({ hook_event_name: 'Stop', session_id: sid, cwd: '/w/proj', last_assistant_message: 'two' });
  await A.send('s1', 'go on'); assert.equal(L.get('s1').chapters.length, 2);
});
test('a new book starts a new session and is filed under its session id', async () => {
  const { L, A, seen } = mk({ sid: 'fresh', text: 'hello' }); const id = await A.start('/w/new-thing', 'begin');
  assert.equal(id, 'fresh'); assert.equal(seen[0].options.resume, undefined); const b = L.get('fresh'); assert.equal(b.kind, 'lectern'); assert.equal(b.title, 'new-thing'); assert.equal(b.cover, 'begin'); assert.equal(b.chapters.length, 1);
});
test('one send at a time per book', async () => {
  const { L, A } = mk({ tool: 'Write' }); L.applyHook({ hook_event_name: 'Stop', session_id: 's1', cwd: '/w', last_assistant_message: 'one' });
  const p = A.send('s1', 'a'); await wait(5); assert.equal(A.busy('s1'), true); await assert.rejects(A.send('s1', 'b'), /busy/);
  A.answerPermission(A.pending()[0].id, false); await p; assert.equal(A.busy('s1'), false);
});
test('a tool permission request waits for the reader and passes the answer on', async () => {
  const s = { tool: 'Write' }; const { L, A, events } = mk(s); L.applyHook({ hook_event_name: 'Stop', session_id: 's1', cwd: '/w', last_assistant_message: 'one' });
  const p = A.send('s1', 'a'); await wait(5); const req = events.find((e) => e[0] === 'permission')[1];
  assert.equal(req.tool, 'Write'); assert.equal(req.bookId, 's1'); assert.equal(s.decision, undefined);        // still waiting, nothing auto-approved
  A.answerPermission(req.id, true); await p; assert.equal(s.decision.behavior, 'allow');
});
test('deny is passed on as deny', async () => {
  const s = { tool: 'Bash' }; const { L, A, events } = mk(s); L.applyHook({ hook_event_name: 'Stop', session_id: 's1', cwd: '/w', last_assistant_message: 'one' });
  const p = A.send('s1', 'a'); await wait(5); A.answerPermission(events.find((e) => e[0] === 'permission')[1].id, false); await p; assert.equal(s.decision.behavior, 'deny');
});
test('a failed run leaves the book idle and reports the reason', async () => {
  const { L, A, events } = mk({ throws: 'not logged in' }); L.applyHook({ hook_event_name: 'Stop', session_id: 's1', cwd: '/w', last_assistant_message: 'one' });
  await assert.rejects(A.send('s1', 'a'), /not logged in/); assert.equal(L.get('s1').state, 'idle'); assert.equal(A.busy('s1'), false); assert.ok(events.some((e) => e[0] === 'agent-error'));
});
test('unknown book and empty prompt are refused', async () => {
  const { A } = mk(); await assert.rejects(A.send('nope', 'a'), /no such book/); await assert.rejects(A.start('/w', '   '), /empty/);
});
test('tool use is reported as activity, so a working session does not look frozen', async () => {
  const L = new Library({ file: null }), events = [];
  const query = ({ options }) => (async function* () { yield { type: 'system', subtype: 'init', session_id: options.resume };
    yield { type: 'assistant', message: { content: [{ type: 'text', text: 'looking' }, { type: 'tool_use', name: 'Read', input: { file_path: '/w/a.js' } }] } };
    yield { type: 'result', subtype: 'success', is_error: false, result: 'done' }; })();
  const A = new AgentRunner({ library: L, query, emit: (t, d) => events.push([t, d]), settleMs: 5 }); L.applyHook({ hook_event_name: 'Stop', session_id: 's1', cwd: '/w', last_assistant_message: 'one' });
  await A.send('s1', 'go'); const act = events.filter((e) => e[0] === 'activity').map((e) => e[1]);
  assert.ok(act.some((a) => a.bookId === 's1' && a.tool === 'Read' && /a\.js/.test(a.detail)));
});
test('a running book can be stopped; it is left idle with its prompt kept', async () => {
  const L = new Library({ file: null }); let interrupted = false, release;
  const query = ({ options }) => { const gate = new Promise((r) => { release = r; });
    const it = (async function* () { yield { type: 'system', subtype: 'init', session_id: options.resume }; await gate; })();
    it.interrupt = async () => { interrupted = true; release(); }; return it; };
  const A = new AgentRunner({ library: L, query, emit: () => {}, settleMs: 5 }); L.applyHook({ hook_event_name: 'Stop', session_id: 's1', cwd: '/w', last_assistant_message: 'one' });
  const p = A.send('s1', 'long job'); await wait(5); assert.equal(A.busy('s1'), true);
  assert.equal(await A.stop('s1'), true); await p; assert.equal(interrupted, true); assert.equal(A.busy('s1'), false);
  const b = L.get('s1'); assert.equal(b.state, 'idle'); assert.equal(b.pendingPrompt, 'long job'); assert.equal(b.interrupted, true); assert.equal(b.chapters.length, 1);
  assert.equal(await A.stop('s1'), false);
});
