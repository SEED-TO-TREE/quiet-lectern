import { test } from 'node:test'; import assert from 'node:assert/strict';
import { Library } from '../lib/library.js';
const h = (e, x = {}) => ({ hook_event_name: e, session_id: 's1', cwd: '/Users/me/work/presage_sdk', ...x });

test('a session becomes a book named after its folder, cover from the first prompt', () => {
  const L = new Library({ file: null }); L.applyHook(h('UserPromptSubmit', { prompt: '테스트를 돌려 줘' }));
  const b = L.list()[0]; assert.equal(b.title, 'presage_sdk'); assert.equal(b.state, 'writing'); assert.equal(L.get(b.id).cover, '테스트를 돌려 줘');
});
test('Stop adds a chapter with the prompt that caused it', () => {
  const L = new Library({ file: null }); L.applyHook(h('UserPromptSubmit', { prompt: 'p1' })); L.applyHook(h('Stop', { last_assistant_message: '결과입니다.' }));
  const b = L.get('s1'); assert.equal(b.chapters.length, 1); assert.equal(b.chapters[0].prompt, 'p1'); assert.equal(L.list()[0].unread, 1); assert.equal(b.state, 'idle');
});
test('a turn with no text makes no chapter', () => {
  const L = new Library({ file: null }); L.applyHook(h('UserPromptSubmit', { prompt: 'p' }));
  for (const m of [undefined, '', '   \n']) L.applyHook(h('Stop', { last_assistant_message: m }));
  assert.equal(L.get('s1').chapters.length, 0); assert.equal(L.get('s1').state, 'idle');
});
test('a new chapter arriving while reading does not move the reading position', () => {
  const L = new Library({ file: null }); L.applyHook(h('Stop', { last_assistant_message: 'one' }));
  const c = L.get('s1').chapters[0]; L.setProgress('s1', c.id, { item: 3, word: 2 }); L.applyHook(h('Stop', { last_assistant_message: 'two' }));
  assert.deepEqual(L.get('s1').chapters[0].readTo, { item: 3, word: 2 }); assert.equal(L.get('s1').chapters.length, 2);
});
test('finishing a chapter clears it from unread and keeps its stats', () => {
  const L = new Library({ file: null }); L.applyHook(h('Stop', { last_assistant_message: 'one' }));
  const c = L.get('s1').chapters[0]; L.setProgress('s1', c.id, { item: 9, word: 0 }, { mouth: 4, hand: 1, breaths: 3, ms: 9000 });
  assert.equal(L.list()[0].unread, 0); assert.equal(L.get('s1').chapters[0].done, true); assert.equal(L.get('s1').chapters[0].stats.mouth, 4);
});
test('summaries never carry what the AI wrote; a book is labelled with the start of the reader\'s own first prompt', () => {
  const L = new Library({ file: null }); L.applyHook(h('UserPromptSubmit', { prompt: 'Fix the login tests and then tell me exactly what was wrong with them\nsecond line' })); L.applyHook(h('Stop', { last_assistant_message: 'secret result' }));
  assert.ok(!/secret/.test(JSON.stringify(L.list()))); const b = L.list()[0];
  assert.equal(b.label, 'Fix the login tests and then…'); assert.ok(b.label.length <= 30);
  const M = new Library({ file: null }); M.applyHook(h('Stop', { last_assistant_message: 'x' })); assert.equal(M.list()[0].label, '');
});
test('unknown events and malformed payloads are ignored', () => {
  const L = new Library({ file: null });
  for (const p of [null, 'x', {}, { hook_event_name: 'PreToolUse', session_id: 'x' }, h('Stop', { session_id: undefined }), h('Stop', { session_id: 42 })]) assert.equal(L.applyHook(p).changed, false);
  assert.equal(L.list().length, 0);
});
test('session end marks the book ended', () => {
  const L = new Library({ file: null }); L.applyHook(h('SessionStart')); L.applyHook(h('UserPromptSubmit', { prompt: 'p' })); L.applyHook(h('SessionEnd')); assert.equal(L.get('s1').state, 'ended');
});
test('loose pages collect pasted text', () => {
  const L = new Library({ file: null }); L.addLoose('# 붙여 넣은 글'); L.addLoose('둘째');
  const b = L.list().find((x) => x.kind === 'loose'); assert.equal(b.chapters, 2); assert.equal(b.title, 'Pasted pages');
});
test('reply is kept on the chapter, and marked when the chapter was not finished', () => {
  const L = new Library({ file: null }); L.applyHook(h('Stop', { last_assistant_message: 'one' })); const c = L.get('s1').chapters[0];
  L.reply('s1', c.id, '다음 해 줘'); assert.equal(L.get('s1').chapters[0].reply, '다음 해 줘'); assert.equal(L.get('s1').chapters[0].answeredUnread, true);
  L.applyHook(h('Stop', { last_assistant_message: 'two' })); const d = L.get('s1').chapters[1]; L.setProgress('s1', d.id, { item: 1, word: 0 }, { mouth: 1, hand: 0, breaths: 0, ms: 1 });
  L.reply('s1', d.id, 'ok'); assert.equal(L.get('s1').chapters[1].answeredUnread, false);
});
test('remove deletes a book', () => {
  const L = new Library({ file: null }); L.applyHook(h('Stop', { last_assistant_message: 'x' })); L.remove('s1'); assert.equal(L.list().length, 0); assert.equal(L.get('s1'), null);
});
test('state survives a restart', async () => {
  const f = `/tmp/lectern-test-${process.pid}.json`; const A = new Library({ file: f }); A.applyHook(h('Stop', { last_assistant_message: 'x' })); await A.flush();
  assert.equal(new Library({ file: f }).get('s1').chapters.length, 1); (await import('node:fs')).rmSync(f);
});
test('a corrupt state file starts empty instead of crashing', async () => {
  const fs = await import('node:fs'); const f = `/tmp/lectern-bad-${process.pid}.json`; fs.writeFileSync(f, '{not json');
  assert.equal(new Library({ file: f }).list().length, 0); fs.rmSync(f);
});
test('the shelf lists the most recently active book first and says where each works', async () => {
  const L = new Library({ file: null }); L.applyHook(h('Stop', { session_id: 'old', cwd: '/w/old', last_assistant_message: 'x' })); await new Promise((r) => setTimeout(r, 5));
  L.applyHook(h('Stop', { session_id: 'new', cwd: '/w/new', last_assistant_message: 'x' })); assert.deepEqual(L.list().map((b) => b.id), ['new', 'old']);
  await new Promise((r) => setTimeout(r, 5)); L.applyHook(h('UserPromptSubmit', { session_id: 'old', prompt: 'again' })); assert.deepEqual(L.list().map((b) => b.id), ['old', 'new']);
  assert.equal(L.list()[0].cwd, '/w/old'); assert.ok(L.list()[0].updatedAt > 0);
});
test('a book that Quiet Lectern was writing when the server stopped is marked interrupted, with its prompt kept for a retry', async () => {
  const fs = await import('node:fs'); const f = `/tmp/lectern-int-${process.pid}.json`;
  const A = new Library({ file: f }); A.create({ id: 'mine', kind: 'lectern', title: 'x', cwd: '/w' }); A.setState('mine', { state: 'writing', pendingPrompt: 'do the thing' });
  A.applyHook(h('UserPromptSubmit', { session_id: 'term', prompt: 'p' })); await A.flush();
  const B = new Library({ file: f }); fs.rmSync(f);
  assert.equal(B.get('mine').state, 'idle'); assert.equal(B.get('mine').interrupted, true); assert.equal(B.get('mine').pendingPrompt, 'do the thing');
  assert.equal(B.list().find((b) => b.id === 'mine').interrupted, true);
  assert.equal(B.get('term').state, 'writing');           // a terminal session may really still be running
  B.setState('mine', { state: 'writing', interrupted: false }); assert.equal(B.list().find((b) => b.id === 'mine').interrupted, false);
});
test('a label skips tool-injected blocks and markup at the start of a prompt', async () => {
  const { labelOf } = await import('../lib/library.js');
  assert.equal(labelOf('<browser_instruction># Claude in Chrome\nmany lines\n</browser_instruction>\n영상 콘티를 짜 줘'), '영상 콘티를 짜 줘');
  assert.equal(labelOf('<ide_opened_file>The user opened x</ide_opened_file> fix the bug'), 'fix the bug');
  assert.equal(labelOf('# Heading\n\nreal request here'), 'Heading');
  assert.equal(labelOf('<unclosed tag and nothing else'), '<unclosed tag and nothing else'); assert.equal(labelOf(''), '');
});
test('injected blocks are kept out of the cover and the chapter prompt, and an unclosed leading tag gives no label', async () => {
  const { labelOf } = await import('../lib/library.js'); assert.equal(labelOf('<browser_instruction># Claude in Chrome browser automation'), '');
  const L = new Library({ file: null }); const p = '<system-reminder>\n' + 'x'.repeat(300) + '\n</system-reminder>\n로그인 테스트를 고쳐 줘';
  L.applyHook(h('UserPromptSubmit', { prompt: p })); L.applyHook(h('Stop', { last_assistant_message: 'done' }));
  assert.equal(L.get('s1').cover, '로그인 테스트를 고쳐 줘'); assert.equal(L.get('s1').chapters[0].prompt, '로그인 테스트를 고쳐 줘'); assert.equal(L.list()[0].label, '로그인 테스트를 고쳐 줘');
});
test('an interrupted book that is picked up again (from a terminal, say) is no longer marked interrupted', () => {
  const L = new Library({ file: null }); L.applyHook(h('Stop', { last_assistant_message: 'x' })); L.setState('s1', { interrupted: true, pendingPrompt: 'old' });
  L.applyHook(h('UserPromptSubmit', { prompt: 'new' })); assert.equal(L.get('s1').interrupted, false);
  L.setState('s1', { interrupted: true }); L.applyHook(h('Stop', { last_assistant_message: 'y' })); assert.equal(L.get('s1').interrupted, false);
});
test('the state file is replaced whole, never left half written', async () => {
  const fs = await import('node:fs'); const f = `/tmp/lectern-atomic-${process.pid}.json`; const A = new Library({ file: f });
  A.applyHook(h('Stop', { last_assistant_message: 'x' })); await A.flush(); assert.ok(!fs.existsSync(f + '.tmp')); assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).books.length, 1); fs.rmSync(f);
});
test('a terminal book left "writing" from long ago is shown idle after a restart', async () => {
  const fs = await import('node:fs'); const f = `/tmp/lectern-stale-${process.pid}.json`;
  fs.writeFileSync(f, JSON.stringify({ books: [{ id: 'a', kind: 'terminal', title: 't', state: 'writing', chapters: [], createdAt: 1, updatedAt: Date.now() - 7 * 3600 * 1000 }, { id: 'b', kind: 'terminal', title: 't', state: 'writing', chapters: [], createdAt: 1, updatedAt: Date.now() - 60000 }] }));
  const L = new Library({ file: f }); fs.rmSync(f); assert.equal(L.get('a').state, 'idle'); assert.equal(L.get('b').state, 'writing');
});
test('the folder of a session is its project folder, read from the transcript path, not wherever a command happened to cd', async () => {
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path'); const { projectDirFromTranscript } = await import('../lib/library.js');
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lectern-proj-'))); const proj = path.join(root, 'my projects', 'presage_smart-sdk.v2'); fs.mkdirSync(path.join(proj, 'app', 'Quiet Lectern'), { recursive: true });
  fs.mkdirSync(path.join(root, 'my'), { recursive: true });                 // a shorter sibling that also matches the start
  const enc = proj.replace(/[^a-zA-Z0-9]/g, '-'); const tp = `/Users/x/.claude/projects/${enc}/abc.jsonl`;
  assert.equal(projectDirFromTranscript(tp), proj); assert.equal(projectDirFromTranscript('/nowhere/-no-such-place-at-all/x.jsonl'), ''); assert.equal(projectDirFromTranscript(''), '');
  const L = new Library({ file: null });
  L.applyHook({ hook_event_name: 'UserPromptSubmit', session_id: 'p1', cwd: path.join(proj, 'app', 'Quiet Lectern'), transcript_path: tp, prompt: 'hello' });
  assert.equal(L.get('p1').cwd, proj); assert.equal(L.get('p1').title, 'presage_smart-sdk.v2');
  // an older book that was filed under the wrong folder is corrected by the next event
  const M = new Library({ file: null }); M.applyHook({ hook_event_name: 'Stop', session_id: 'p2', cwd: path.join(proj, 'app', 'Quiet Lectern'), last_assistant_message: 'x' }); assert.equal(M.get('p2').title, 'Quiet Lectern');
  M.applyHook({ hook_event_name: 'Stop', session_id: 'p2', cwd: path.join(proj, 'app'), transcript_path: tp, last_assistant_message: 'y' }); assert.equal(M.get('p2').cwd, proj); assert.equal(M.get('p2').title, 'presage_smart-sdk.v2');
});
test('a session that starts and ends without a prompt or an answer never becomes a book', () => {
  const L = new Library({ file: null }); L.applyHook(h('SessionStart', { session_id: 'ghost' })); assert.equal(L.list().length, 0);
  L.applyHook(h('SessionEnd', { session_id: 'ghost' })); assert.equal(L.get('ghost'), null); assert.equal(L.list().length, 0);
  L.applyHook(h('SessionStart', { session_id: 'real' })); L.applyHook(h('UserPromptSubmit', { session_id: 'real', prompt: 'do it' })); assert.equal(L.list().length, 1);
  L.applyHook(h('SessionEnd', { session_id: 'real' })); assert.equal(L.list().length, 1);
});
test('pasted text goes to a book whose name says what it is, and an older "Loose pages" is renamed on load', async () => {
  const L = new Library({ file: null }); L.addLoose('x'); assert.equal(L.list().find((b) => b.kind === 'loose').title, 'Pasted pages');
  const fs = await import('node:fs'); const f = `/tmp/lectern-loose-${process.pid}.json`;
  fs.writeFileSync(f, JSON.stringify({ books: [{ id: 'loose-pages', kind: 'loose', title: 'Loose pages', state: 'idle', chapters: [{ id: 'c', n: 1, markdown: 'x' }], createdAt: 1, updatedAt: 1 }] }));
  const M = new Library({ file: f }); fs.rmSync(f); assert.equal(M.get('loose-pages').title, 'Pasted pages');
});
