// Images pasted or dropped into a reply. They are kept as files on this Mac (data/attachments) and the reply
// names them by path, so the Claude Code session opens them the same way it opens any other file.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';

export function imageKind(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.toString('latin1', 0, 4) === 'GIF8') return 'gif';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}
export function saveImage(dir, buf) {
  const kind = imageKind(buf); if (!kind) throw new Error('not an image Quiet Lectern can attach (png, jpg, gif, webp)');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${crypto.randomBytes(10).toString('hex')}.${kind}`);
  fs.writeFileSync(file, buf, { mode: 0o600 }); return file;
}
