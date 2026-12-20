import { test } from 'node:test'; import assert from 'node:assert/strict';
import { noticeFor, deliver } from '../lib/notify.js';
const book = { id: 's1', title: 'login-service', cover: 'Fix the "login" tests', kind: 'terminal' };

test('a finished answer is announced by what was asked, never by what the AI wrote', () => {
  const n = noticeFor('chapter', book, { focused: null }); assert.equal(n.title, 'A chapter is ready'); assert.equal(n.subtitle, 'Fix the "login" tests'); assert.match(n.body, /login-service/);
  assert.ok(!JSON.stringify(n).includes('secret'));
});
test('nothing is announced for the book that is open in front of the reader, or when alerts are off', () => {
  assert.equal(noticeFor('chapter', book, { focused: 's1' }), null); assert.equal(noticeFor('chapter', book, { focused: null, enabled: false }), null);
  assert.ok(noticeFor('chapter', book, { focused: 'other' }));
});
test('a permission question and an interrupted run are announced too', () => {
  assert.match(noticeFor('permission', book, {}).title, /asking/i); assert.match(noticeFor('interrupted', book, {}).title, /stopped/i); assert.equal(noticeFor('unknown', book, {}), null);
});
test('only Quiet Lectern.app posts a notice; with no app listening nothing is posted', () => {
  const wrote = [], app = { write: (x) => wrote.push(x) }, n = noticeFor('chapter', book, {}); assert.equal(n.book, 's1');
  assert.equal(deliver(n, { apps: new Set([app]) }), true); assert.match(wrote[0], /^event: notice\ndata: \{.*"book":"s1".*\}\n\n$/);
  assert.equal(deliver(n, { apps: new Set() }), false); assert.equal(deliver(null, { apps: new Set([app]) }), false); assert.equal(wrote.length, 1);
});
