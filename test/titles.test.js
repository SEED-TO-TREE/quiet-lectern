import { test } from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { titleIn, Titles } from '../lib/titles.js';
import { Library } from '../lib/library.js';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lectern-titles-')); fs.mkdirSync(path.join(root, '-w-x'));
const file = (id) => path.join(root, '-w-x', `${id}.jsonl`);
const L = (o) => JSON.stringify(o) + '\n';

test('the title Claude Code gave a session is read from its transcript, the last one wins', () => {
  assert.equal(titleIn(L({ type: 'user', message: 'hi' }) + L({ type: 'ai-title', aiTitle: 'First' }) + L({ type: 'ai-title', aiTitle: 'Second title' })), 'Second title');
});
test('a title the user gave in Claude Code beats the automatic one, wherever it stands', () => {
  assert.equal(titleIn(L({ type: 'custom-title', customTitle: 'Mine' }) + L({ type: 'ai-title', aiTitle: 'Auto' })), 'Mine');
});
test('no title, a broken line or an empty title gives nothing', () => {
  assert.equal(titleIn(L({ type: 'user' }) + '{"type":"ai-title","aiTi\n' + L({ type: 'ai-title', aiTitle: '  ' })), '');
});
test('a session is found by its id in any project folder; a session without a transcript has no title', () => {
  fs.writeFileSync(file('s1'), L({ type: 'ai-title', aiTitle: 'Shelf names' }));
  const t = new Titles({ root }); assert.equal(t.of('s1'), 'Shelf names'); assert.equal(t.of('nope'), ''); assert.equal(t.of('../s1'), '');
});
test('a changed transcript is read again', () => {
  fs.writeFileSync(file('s2'), L({ type: 'ai-title', aiTitle: 'Old' })); const t = new Titles({ root, recheckMs: 0 }); assert.equal(t.of('s2'), 'Old');
  fs.writeFileSync(file('s2'), L({ type: 'ai-title', aiTitle: 'Old' }) + L({ type: 'ai-title', aiTitle: 'Newer name' })); assert.equal(t.of('s2'), 'Newer name');
});
test('a book can be given a name by the reader; it shows on the shelf and can be taken back', () => {
  const lib = new Library({ file: path.join(root, 'lib.json') }); lib.create({ id: 'b1', title: 'x', cwd: '/w/x', cover: 'first words' });
  assert.equal(lib.list()[0].name, ''); assert.equal(lib.rename('b1', '  Shelf   work \n'), true); assert.equal(lib.list()[0].name, 'Shelf work');
  assert.equal(lib.rename('b1', 'x'.repeat(200)), true); assert.equal(lib.list()[0].name.length, 80);
  lib.rename('b1', ''); assert.equal(lib.list()[0].name, ''); assert.equal(lib.rename('missing', 'a'), false);
});
