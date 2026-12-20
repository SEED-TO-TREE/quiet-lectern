import { test } from 'node:test'; import assert from 'node:assert/strict';
import { visible } from '../public/shelf.js';
const now = 1_000_000_000_000, H = 3600 * 1000;
const B = (id, cwd, hoursAgo, state = 'idle') => ({ id, cwd, state, updatedAt: now - hoursAgo * H });
const all = [B('a', '/w/x', 0.5), B('b', '/w/x', 5), B('c', '/w/y', 30), B('d', '/w/y', 200, 'writing'), B('e', '', 2)];
const ids = (f) => visible(all, f, now).map((b) => b.id).join('');

test('any time and every folder shows everything', () => { assert.equal(ids({}), 'abcde'); assert.equal(ids({ hours: 0, folder: '' }), 'abcde'); });
test('a time window keeps the books worked on inside it, and one that is being written right now', () => {
  assert.equal(ids({ hours: 1 }), 'ad'); assert.equal(ids({ hours: 6 }), 'abde'); assert.equal(ids({ hours: 24 }), 'abde'); assert.equal(ids({ hours: 168 }), 'abcde');
});
test('a folder shows every session that works in it, and only those', () => { assert.equal(ids({ folder: '/w/x' }), 'ab'); assert.equal(ids({ folder: '/w/y' }), 'cd'); });
test('both together', () => { assert.equal(ids({ hours: 1, folder: '/w/x' }), 'a'); assert.equal(ids({ hours: 1, folder: '/w/y' }), 'd'); assert.equal(ids({ hours: 1, folder: '/nope' }), ''); });
