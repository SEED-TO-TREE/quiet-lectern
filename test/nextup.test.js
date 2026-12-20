import { test } from 'node:test'; import assert from 'node:assert/strict';
import { turnOf, nextUp, groups, todo } from '../public/core/nextup.js';
const B = (id, o = {}) => ({ id, cwd: '/w/x', state: 'idle', unread: 0, updatedAt: 0, ...o });
const all = [
  B('here', { state: 'writing', updatedAt: 90 }),
  B('old', { unread: 2, updatedAt: 10 }),
  B('new', { unread: 1, updatedAt: 50, cwd: '/w/y' }),
  B('busy', { state: 'writing', unread: 3, updatedAt: 70, cwd: '/w/y' }),
  B('read', { updatedAt: 80 }),
  B('asks', { state: 'writing', updatedAt: 20, cwd: '' }),
];
const asks = new Set(['asks']);

test('whose turn it is: a question first, then something to read, then being written, then nothing', () => {
  assert.equal(turnOf(all[5], asks), 'ask'); assert.equal(turnOf(all[1]), 'read');
  assert.equal(turnOf(all[3]), 'writing'); assert.equal(turnOf(all[4]), 'done');
});
test('next up leaves out the open book, books still being written and books all read', () => {
  assert.deepEqual(nextUp(all, { here: 'here', asks }).map((r) => r.book.id), ['asks', 'new', 'old']);
});
test('next up keeps to the limit', () => { assert.deepEqual(nextUp(all, { here: 'here', asks, limit: 2 }).map((r) => r.book.id), ['asks', 'new']); });
test('the book the reader came from goes first once it has something, and is marked', () => {
  const r = nextUp(all, { here: 'here', from: 'old' }); assert.equal(r[0].book.id, 'old'); assert.equal(r[0].back, true); assert.equal(r[1].back, false);
});
test('nothing to do elsewhere gives an empty list', () => { assert.deepEqual(nextUp([all[0], all[4]], { here: 'here' }), []); });
test('by turn: your turn, being written, all read, without the open book and without empty groups', () => {
  const g = groups(all, { here: 'here', asks });
  assert.deepEqual(g.map((x) => [x.title, x.rows.map((r) => r.book.id).join(',')]), [['Your turn', 'asks,new,old'], ['Being written', 'busy'], ['All read', 'read']]);
  assert.deepEqual(groups([all[0], all[4]], { here: 'here' }).map((x) => x.title), ['All read']);
});
test('by folder: one group a folder, the folder that needs the reader first, each row still says whose turn', () => {
  const g = groups(all, { here: 'here', asks, by: 'folder' });
  assert.deepEqual(g.map((x) => [x.title, x.rows.map((r) => `${r.book.id}:${r.turn}`).join(',')]), [['No folder', 'asks:ask'], ['y', 'new:read,busy:writing'], ['x', 'old:read,read:done']]);
  assert.equal(g[1].path, '/w/y');
});
test('what to do with a book, in a few words', () => {
  assert.equal(todo(all[5], 'ask'), 'answer its question'); assert.equal(todo(all[2], 'read'), 'read 1 chapter'); assert.equal(todo(all[1], 'read'), 'read 2 chapters');
  assert.equal(todo(all[3], 'writing'), 'being written'); assert.equal(todo(all[4], 'done'), 'all read');
});
test('newest first: one list by time, whatever the turn, without the open book', () => {
  const g = groups(all, { here: 'here', asks, by: 'recent' }); assert.equal(g.length, 1);
  assert.deepEqual(g[0].rows.map((r) => r.book.id), ['read', 'busy', 'new', 'asks', 'old']); assert.deepEqual(groups([all[0]], { here: 'here', by: 'recent' }), []);
});
