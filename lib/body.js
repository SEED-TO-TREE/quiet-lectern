// Read a request body as text. Chunks are joined as bytes first: decoding chunk by chunk breaks any
// multi-byte character (Korean, for one) that happens to straddle a chunk boundary.
export const readBody = (req, limit = 1024 * 1024) => readBytes(req, limit).then((b) => b.toString('utf8'));
// the same, as bytes (an attached image)
export function readBytes(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const parts = []; let n = 0, over = false;
    req.on('data', (c) => { if (over) return; n += c.length; if (n > limit) { over = true; reject(new Error('too large')); if (req.destroy) req.destroy(); } else parts.push(Buffer.from(c)); });
    req.on('end', () => { if (!over) resolve(Buffer.concat(parts)); });
    req.on('error', reject);
  });
}
