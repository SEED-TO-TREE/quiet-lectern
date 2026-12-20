import { test } from 'node:test'; import assert from 'node:assert/strict'; import { EventEmitter } from 'node:events';
import { readBody } from '../lib/body.js';
const send = (chunks) => { const r = new EventEmitter(); r.destroy = () => {}; setTimeout(() => { for (const c of chunks) r.emit('data', c); r.emit('end'); }, 0); return r; };

test('text split in the middle of a multi-byte character is put back together', async () => {
  const b = Buffer.from('가나다라'); assert.equal(await readBody(send([b.subarray(0, 4), b.subarray(4)])), '가나다라');
});
test('a body over the limit is refused', async () => {
  await assert.rejects(readBody(send([Buffer.alloc(600), Buffer.alloc(600)]), 1000), /too large/);
});
