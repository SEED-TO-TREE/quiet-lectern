import { test } from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { searchFiles } from '../lib/search.js';
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lectern-search-')));
const w = (p, text) => { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), text); };
w('notes.md', '# Reading\nthe Pacer pulls a line\nnothing here'); w('src/pacer.js', 'export class Pacer {}\n// pacer again'); w('src/deep/other.txt', 'no match');
w('node_modules/pkg/pacer.js', 'pacer'); w('.git/pacer.md', 'pacer'); w('.env', 'pacer=1'); w('photo-pacer.png', 'pacer'); w('big.txt', 'pacer\n' + 'x'.repeat(1100 * 1024));
const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lectern-search-out-'))); fs.writeFileSync(path.join(outside, 'pacer.md'), 'pacer'); fs.symlinkSync(outside, path.join(root, 'link'));

test('finds lines in text files, without regard to case, with path, line number and the line', () => {
  const r = searchFiles(root, 'pacer');
  assert.deepEqual(r.hits, [{ path: 'notes.md', line: 2, text: 'the Pacer pulls a line' }, { path: 'src/pacer.js', line: 1, text: 'export class Pacer {}' }, { path: 'src/pacer.js', line: 2, text: '// pacer again' }]);
});
test('finds files by name too, pictures included, and never looks in hidden, skipped, linked or oversized places', () => {
  const r = searchFiles(root, 'PACER'); assert.deepEqual(r.names, ['photo-pacer.png', 'src/pacer.js']); assert.equal(r.truncated, false);
});
test('a query shorter than two characters finds nothing', () => { assert.deepEqual(searchFiles(root, 'p'), { names: [], hits: [], truncated: false }); assert.deepEqual(searchFiles(root, '  '), { names: [], hits: [], truncated: false }); });
test('stops at the limit and says so; long lines are cut around the match', () => {
  const r = searchFiles(root, 'pacer', { limit: 2 }); assert.equal(r.hits.length, 2); assert.equal(r.truncated, true);
  w('long.md', 'a'.repeat(500) + ' needle ' + 'b'.repeat(500)); const l = searchFiles(root, 'needle').hits[0];
  assert.ok(l.text.length <= 202); assert.ok(l.text.includes('needle')); assert.ok(l.text.startsWith('…'));
});
