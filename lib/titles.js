// The name of a session, as Claude Code itself keeps it. Claude Code writes a short title into the session's
// transcript (an "ai-title" line, or a "custom-title" line when the user renamed the session there). Quiet Lectern
// only reads it: nothing is summarized here, and nothing leaves this machine.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';

const CHUNK = 512 * 1024;
export function titleIn(text) {
  let auto = '', own = '';
  for (const line of String(text || '').split('\n')) {
    if (!line.includes('-title"')) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (o.type === 'custom-title' && typeof o.customTitle === 'string' && o.customTitle.trim()) own = o.customTitle.trim();
    else if (o.type === 'ai-title' && typeof o.aiTitle === 'string' && o.aiTitle.trim()) auto = o.aiTitle.trim();
  }
  return (own || auto).replace(/\s+/g, ' ').slice(0, 80);
}

export class Titles {
  constructor({ root = path.join(os.homedir(), '.claude', 'projects'), recheckMs = 15000, now = Date.now } = {}) { this.root = root; this.recheckMs = recheckMs; this.now = now; this.cache = new Map(); }
  _find(id) {
    let dirs; try { dirs = fs.readdirSync(this.root, { withFileTypes: true }); } catch { return ''; }
    for (const d of dirs) { if (!d.isDirectory()) continue; const f = path.join(this.root, d.name, `${id}.jsonl`); if (fs.existsSync(f)) return f; }
    return '';
  }
  // the end of the transcript holds the newest title; only when it has none is the beginning read too
  _read(file, size) {
    const fd = fs.openSync(file, 'r');
    try {
      const part = (from, len) => { const buf = Buffer.alloc(len); return buf.toString('utf8', 0, fs.readSync(fd, buf, 0, len, from)); };
      const tail = titleIn(part(Math.max(0, size - CHUNK), Math.min(size, CHUNK)));
      return tail || (size > CHUNK ? titleIn(part(0, CHUNK)) : '');
    } finally { fs.closeSync(fd); }
  }
  of(id) {
    if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) return '';
    const c = this.cache.get(id), t = this.now(); if (c && t - c.checked < this.recheckMs) return c.title;
    try {
      const file = (c && c.file && fs.existsSync(c.file) ? c.file : this._find(id)); if (!file) { this.cache.set(id, { checked: t, title: '', file: '' }); return ''; }
      const s = fs.statSync(file), sig = `${s.size}:${s.mtimeMs}`;
      const title = c && c.sig === sig ? c.title : this._read(file, s.size);
      this.cache.set(id, { checked: t, title, file, sig }); return title;
    } catch { return c ? c.title : ''; }
  }
}
