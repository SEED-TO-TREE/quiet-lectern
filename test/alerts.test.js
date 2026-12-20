import { test } from 'node:test'; import assert from 'node:assert/strict';
import { sync, asked, seen, unseen } from '../public/core/alerts.js';
const B = (id, o = {}) => ({ id, state: 'idle', unread: 0, chapters: 1, updatedAt: 100, interrupted: false, ...o });

test('a finished answer that has not been read becomes one alert', () => {
  const l = sync([], [B('a', { unread: 1, chapters: 3, updatedAt: 500 }), B('b')]);
  assert.deepEqual(l, [{ key: 'a:chapter:3', book: 'a', kind: 'chapter', at: 500, seen: false }]);
});
test('the same chapter is not announced twice, even when the book is touched again', () => {
  const l = sync([], [B('a', { unread: 1, chapters: 3, updatedAt: 500 })]);
  assert.equal(sync(l, [B('a', { unread: 1, chapters: 3, updatedAt: 900 })]).length, 1);
});
test('a book still being written is not announced; a new chapter later is, on top', () => {
  assert.deepEqual(sync([], [B('a', { unread: 1, state: 'writing' })]), []);
  const l = sync(sync([], [B('a', { unread: 1, chapters: 1, updatedAt: 10 })]), [B('a', { unread: 2, chapters: 2, updatedAt: 20 }), B('c', { unread: 1, updatedAt: 15 })]);
  assert.deepEqual(l.map((x) => x.key), ['a:chapter:2', 'c:chapter:1', 'a:chapter:1']);
});
test('an interrupted request is an alert of its own', () => {
  assert.deepEqual(sync([], [B('a', { interrupted: true, updatedAt: 7 })]).map((x) => [x.kind, x.key]), [['cut', 'a:cut:1']]);
});
test('alerts of a book that is gone are dropped, and the list keeps to its length', () => {
  const l = sync([], [B('a', { unread: 1 })]); assert.deepEqual(sync(l, [B('b')]), []);
  const many = Array.from({ length: 60 }, (_, i) => B(`b${i}`, { unread: 1, updatedAt: i }));
  const kept = sync([], many, { max: 50 }); assert.equal(kept.length, 50); assert.equal(kept[0].book, 'b59');
});
test('a permission question is recorded once', () => {
  const l = asked(asked([], { id: 'p1', bookId: 'a' }, 42), { id: 'p1', bookId: 'a' }, 43);
  assert.deepEqual(l, [{ key: 'a:ask:p1', book: 'a', kind: 'ask', at: 42, seen: false }]);
});
test('opening a book marks its alerts seen, and only those', () => {
  const l = seen(sync([], [B('a', { unread: 1 }), B('b', { unread: 1 })]), 'a');
  assert.deepEqual(l.map((x) => [x.book, x.seen]).sort(), [['a', true], ['b', false]]); assert.equal(unseen(l), 1);
});
