import { test } from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { listDir, readText, resolveInside, recentFiles, kindOf } from '../lib/fsbrowse.js';
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lectern-fs-')));
fs.mkdirSync(path.join(root, 'beta')); fs.mkdirSync(path.join(root, 'Alpha', 'inner'), { recursive: true }); fs.mkdirSync(path.join(root, '.hidden')); fs.mkdirSync(path.join(root, 'node_modules', 'pkg'), { recursive: true });
fs.writeFileSync(path.join(root, 'notes.md'), '# hi'); fs.writeFileSync(path.join(root, 'b.txt'), 'x'); fs.writeFileSync(path.join(root, 'photo.png'), 'x'); fs.writeFileSync(path.join(root, '.env'), 'KEY=1'); fs.writeFileSync(path.join(root, 'data.bin'), 'x');
fs.writeFileSync(path.join(root, 'node_modules', 'pkg', 'index.js'), 'x');
const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lectern-out-'))); fs.writeFileSync(path.join(outside, 'secret.md'), 's');
fs.symlinkSync(outside, path.join(root, 'link'));
const names = (a) => a.map((x) => x.name);

test('lists folders and files, sorted, without hidden entries, each file with its kind', () => {
  const r = listDir(root, root); assert.deepEqual(r.dirs, ['Alpha', 'beta', 'node_modules']); assert.equal(r.parent, null); assert.equal(r.path, root);
  assert.deepEqual(r.files.map((f) => [f.name, f.kind]), [['b.txt', 'text'], ['data.bin', 'other'], ['notes.md', 'text'], ['photo.png', 'image']]);
});
test('a subfolder knows its parent', () => {
  const r = listDir(root, path.join(root, 'Alpha')); assert.deepEqual(r.dirs, ['inner']); assert.equal(r.parent, root);
});
test('nothing outside the root can be listed, directly, with dots, or through a link', () => {
  for (const p of [outside, path.join(root, '..'), path.join(root, 'Alpha', '..', '..'), path.join(root, 'link'), '/etc']) assert.throws(() => listDir(root, p), /outside/);
});
test('a missing folder or a file is refused', () => {
  assert.throws(() => listDir(root, path.join(root, 'nope')), /not a folder/); assert.throws(() => listDir(root, path.join(root, 'notes.md')), /not a folder/);
});
test('an empty path means the root, and a relative path is taken from the root', () => {
  assert.equal(listDir(root, '').path, root); assert.equal(listDir(root, 'Alpha').path, path.join(root, 'Alpha'));
});
test('reads a text file inside the root', () => { const r = readText(root, 'notes.md'); assert.equal(r.text, '# hi'); assert.equal(r.name, 'notes.md'); assert.equal(r.ext, 'md'); });
test('refuses files outside the root, hidden files, other types and large files', () => {
  assert.throws(() => readText(root, path.join(outside, 'secret.md')), /outside/); assert.throws(() => readText(root, path.join(root, 'link', 'secret.md')), /outside/);
  assert.throws(() => readText(root, '.env'), /cannot be opened/); assert.throws(() => readText(root, 'photo.png'), /cannot be opened/); assert.throws(() => readText(root, 'data.bin'), /cannot be opened/);
  fs.writeFileSync(path.join(root, 'big.md'), 'x'.repeat(2 * 1024 * 1024 + 1)); assert.throws(() => readText(root, 'big.md'), /too large/); fs.rmSync(path.join(root, 'big.md'));
});
test('kinds: code and data are text, pictures are images, the rest is other', () => {
  assert.deepEqual(['a.js', 'a.py', 'a.json', 'a.csv', 'a.html', 'Makefile', 'a.swift'].map(kindOf), Array(7).fill('text'));
  assert.deepEqual(['a.png', 'a.JPG', 'a.svg', 'a.webp'].map(kindOf), Array(4).fill('image')); assert.deepEqual(['a.zip', 'a.mov', 'a.docx'].map(kindOf), Array(3).fill('other')); assert.equal(kindOf('Report.PDF'), 'pdf');
});
test('resolveInside gives the real path of an image and refuses the same things', () => {
  assert.equal(resolveInside(root, 'photo.png'), path.join(root, 'photo.png')); assert.throws(() => resolveInside(root, '../x'), /outside/); assert.throws(() => resolveInside(root, '.env'), /cannot be opened/);
});
test('recent files: changed since a time, newest first, skipping dependency and hidden folders', async () => {
  const since = Date.now() + 1500; await new Promise((r) => setTimeout(r, 1600));
  fs.writeFileSync(path.join(root, 'Alpha', 'inner', 'result.md'), 'new'); await new Promise((r) => setTimeout(r, 30)); fs.writeFileSync(path.join(root, 'out.csv'), 'a,b');
  fs.writeFileSync(path.join(root, 'node_modules', 'pkg', 'fresh.js'), 'x'); fs.writeFileSync(path.join(root, '.hidden', 'x.md'), 'x');
  assert.deepEqual(recentFiles(root, since).map((f) => f.path), ['out.csv', path.join('Alpha', 'inner', 'result.md')]);
  assert.equal(recentFiles(root, since, { limit: 1 }).length, 1); assert.equal(recentFiles(root, Date.now() + 60000).length, 0);
});
test('a pdf can be resolved for viewing but not read as text', () => {
  fs.writeFileSync(path.join(root, 'paper.pdf'), '%PDF-1.4'); assert.equal(resolveInside(root, 'paper.pdf'), path.join(root, 'paper.pdf'));
  assert.throws(() => readText(root, 'paper.pdf'), /cannot be opened/); assert.equal(listDir(root, '').files.find((f) => f.name === 'paper.pdf').kind, 'pdf');
});
test('a hidden folder cannot be listed even when asked for by name', () => {
  fs.writeFileSync(path.join(root, '.hidden', 'key.md'), 'k'); assert.throws(() => listDir(root, '.hidden'), /cannot be opened/); assert.throws(() => listDir(root, path.join(root, '.hidden')), /cannot be opened/);
});
