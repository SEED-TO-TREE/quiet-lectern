import { test } from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { hooksInstalled, writeKey, readKey } from '../lib/setup.js'; import { planInstall, planRemove } from '../lib/install-hooks.js';
import { plist, LABEL } from '../lib/service.js';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lectern-setup-'));

test('hooks count as installed only when all four point at this server', () => {
  const U = 'http://127.0.0.1:5174/hook'; const full = planInstall({}, U);
  assert.equal(hooksInstalled(full, 5174), true); assert.equal(hooksInstalled({}, 5174), false); assert.equal(hooksInstalled(planRemove(full), 5174), false);
  const partial = structuredClone(full); delete partial.hooks.Stop; assert.equal(hooksInstalled(partial, 5174), false);
  assert.equal(hooksInstalled(full, 9999), false);                       // installed for another port
});
test('saving a key creates .env, keeps other lines, replaces an old key, and keeps the file private', () => {
  const f = path.join(dir, '.env'); writeKey(f, 'abc-123'); assert.equal(readKey(f), 'abc-123');
  fs.writeFileSync(f, '# note\nOTHER=1\nAPI_KEY=old\n'); writeKey(f, '  new-key  ');
  assert.equal(fs.readFileSync(f, 'utf8'), '# note\nOTHER=1\nAPI_KEY=new-key\n'); assert.equal(fs.statSync(f).mode & 0o777, 0o600);
});
test('a key with a line break, or an empty one, is refused and nothing is written', () => {
  const f = path.join(dir, 'bad.env'); assert.throws(() => writeKey(f, ''), /empty/); assert.throws(() => writeKey(f, 'a\nB=1'), /one line/); assert.equal(fs.existsSync(f), false);
});
test('the login item runs this server with this node, restarts it, and logs beside the data', () => {
  const x = plist({ node: '/usr/local/bin/node', server: '/Users/me/lectern/server.js', port: 5174, log: '/Users/me/lectern/data/server.log' });
  assert.ok(x.includes(`<string>${LABEL}</string>`)); assert.ok(x.includes('<string>/usr/local/bin/node</string>') && x.includes('<string>/Users/me/lectern/server.js</string>'));
  assert.ok(/<key>RunAtLoad<\/key>\s*<true\/>/.test(x)); assert.ok(/<key>KeepAlive<\/key>\s*<true\/>/.test(x)); assert.ok(x.includes('/Users/me/lectern/data/server.log'));
  assert.ok(x.includes('<key>WorkingDirectory</key>') && x.includes('<string>/Users/me/lectern</string>'));
});
test('paths with characters XML reserves are escaped', () => {
  assert.ok(plist({ node: '/n', server: '/a & b/<x>/server.js', port: 5174, log: '/l' }).includes('/a &amp; b/&lt;x&gt;/server.js'));
});
