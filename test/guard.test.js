import { test } from 'node:test'; import assert from 'node:assert/strict';
import { allowed } from '../lib/guard.js';
const req = (method, headers = {}) => ({ method, headers: { host: '127.0.0.1:5174', ...headers } });

test('the page itself, hooks and curl are allowed', () => {
  assert.equal(allowed(req('POST', { origin: 'http://127.0.0.1:5174' }), 5174), true);
  assert.equal(allowed(req('POST', { origin: 'http://localhost:5174', host: 'localhost:5174' }), 5174), true);
  assert.equal(allowed(req('POST'), 5174), true);                       // Claude Code hook, curl: no Origin header
  assert.equal(allowed(req('GET'), 5174), true);
});
test('another web page cannot make this server act', () => {
  for (const origin of ['https://evil.example', 'http://127.0.0.1:9999', 'http://localhost:3000', 'null', 'http://127.0.0.1.evil.example:5174'])
    assert.equal(allowed(req('POST', { origin }), 5174), false, origin);
  assert.equal(allowed(req('DELETE', { origin: 'https://evil.example' }), 5174), false);
  assert.equal(allowed(req('POST', { 'sec-fetch-site': 'cross-site' }), 5174), false);
});
test('a foreign Host header is refused even for reading (DNS rebinding)', () => {
  assert.equal(allowed(req('GET', { host: 'evil.example' }), 5174), false); assert.equal(allowed(req('GET', { host: 'evil.example:5174' }), 5174), false);
});
test('cross-site reads of the API are refused, plain navigation is not', () => {
  assert.equal(allowed(req('GET', { origin: 'https://evil.example' }), 5174), false);
  assert.equal(allowed(req('GET', { 'sec-fetch-site': 'none' }), 5174), true);
  // following a link or a bookmark from another site is a cross-site navigation, and must still open the page
  assert.equal(allowed(req('GET', { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' }), 5174), true);
});
test('another site cannot probe the API with plain GETs (images, frames), but can still link to the page', () => {
  const g = (url, h) => allowed({ method: 'GET', url, headers: { host: '127.0.0.1:5174', ...h } }, 5174);
  assert.equal(g('/api/fs/raw?book=loose-pages&path=Pictures/x.png', { 'sec-fetch-site': 'cross-site' }), false);
  assert.equal(g('/events', { 'sec-fetch-site': 'cross-site' }), false); assert.equal(g('/vendor/hljs.js', { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'no-cors' }), false);
  assert.equal(g('/', { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' }), true);
  assert.equal(g('/api/library', { 'sec-fetch-site': 'same-origin' }), true); assert.equal(g('/api/library', {}), true);
});
