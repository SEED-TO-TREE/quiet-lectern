import { test } from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { saveImage, imageKind } from '../lib/attachments.js';
import { withImages } from '../public/core/slash.js';

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]);

test('an image is recognised by its first bytes, not by what the sender says it is', () => {
  assert.equal(imageKind(png), 'png'); assert.equal(imageKind(jpg), 'jpg'); assert.equal(imageKind(Buffer.from('GIF89a......')), 'gif');
  assert.equal(imageKind(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(8)])), 'webp');
  assert.equal(imageKind(Buffer.from('<script>alert(1)</script>')), null); assert.equal(imageKind(Buffer.alloc(0)), null);
});
test('a pasted image is kept under a name the page did not choose, inside the attachments folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lectern-att-'));
  const p = saveImage(dir, png); assert.ok(p.startsWith(dir + path.sep)); assert.match(path.basename(p), /^[0-9a-f]{16,}\.png$/); assert.deepEqual(fs.readFileSync(p), png);
  assert.throws(() => saveImage(dir, Buffer.from('not an image')), /image/);
  fs.rmSync(dir, { recursive: true, force: true });
});
test('the reply names each attached image by its path, so the session can open it', () => {
  assert.equal(withImages('look at this', []), 'look at this');
  assert.equal(withImages('look at this', ['/a/1.png', '/a/2.jpg']), 'look at this\n\n[Attached image: /a/1.png]\n[Attached image: /a/2.jpg]');
  assert.equal(withImages('', ['/a/1.png']), '[Attached image: /a/1.png]');
});
