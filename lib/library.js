// Books and chapters. One Claude Code session is one book; one finished response is one chapter.
// Fed by Claude Code hook payloads (SessionStart, UserPromptSubmit, Stop, SessionEnd) and by pasted text.
// Kept in memory and in one JSON file on this machine. Nothing is summarized: titles and covers come
// from the reader's own words (folder name, first prompt).
import fs from 'node:fs'; import path from 'node:path'; import { EventEmitter } from 'node:events';

const LOOSE = 'loose-pages';
// What the reader actually typed: tools sometimes wrap a prompt in their own blocks (<system-reminder>..</system-reminder> and the like).
export const cleanPrompt = (p) => String(p || '').replace(/<([a-zA-Z_][\w-]*)\b[^>]*>[\s\S]*?<\/\1>/g, ' ').trim();
// A short label for the spine, taken from the reader's own first prompt (never from what the AI wrote).
export function labelOf(cover) {
  // drop blocks that tools put in front of a prompt (<system-reminder>..</system-reminder> and the like), then take the first real line
  const text = cleanPrompt(cover); if (/^<[a-zA-Z_][\w-]*>/.test(text)) return '';      // an old cover cut off inside an injected block
  const line = (text.split('\n').map((l) => l.replace(/^#+\s*/, '').trim()).find(Boolean) || '').trim(); if (line.length <= 30) return line;
  const cut = line.slice(0, 29), sp = cut.lastIndexOf(' '); return (sp > 12 ? cut.slice(0, sp) : cut) + '…';
}
// Where a session really works. Claude Code keeps a session's transcript in a folder named after its project folder,
// with every character that is not a letter or digit turned into "-". The hook's own `cwd` follows the session around
// (a `cd` in a command moves it), so the project folder is recovered from the transcript path by walking the disk.
const projCache = new Map();
export function projectDirFromTranscript(transcriptPath) {
  const enc = path.basename(path.dirname(String(transcriptPath || ''))); if (!enc.startsWith('-')) return '';
  if (projCache.has(enc)) return projCache.get(enc);
  const encode = (name) => name.replace(/[^a-zA-Z0-9]/g, '-');
  let cur = path.sep, rest = enc.slice(1), found = '';
  for (let guard = 0; rest && guard < 64; guard++) {
    let entries; try { entries = fs.readdirSync(cur, { withFileTypes: true }); } catch { cur = ''; break; }
    let best = null;
    for (const e of entries) {
      const ee = encode(e.name); if (!(rest === ee || rest.startsWith(ee + '-'))) continue;
      let isDir = e.isDirectory(); if (e.isSymbolicLink()) { try { isDir = fs.statSync(path.join(cur, e.name)).isDirectory(); } catch { isDir = false; } }
      if (isDir && (!best || ee.length > best.ee.length)) best = { name: e.name, ee };
    }
    if (!best) { cur = ''; break; }
    cur = path.join(cur, best.name); rest = rest.slice(best.ee.length + 1);
  }
  if (cur && !rest) found = cur;
  projCache.set(enc, found); return found;
}
const HANDLED = new Set(['SessionStart', 'UserPromptSubmit', 'Stop', 'SessionEnd']);

export class Library extends EventEmitter {
  constructor({ file = null } = {}) {
    super(); this.file = file; this.books = new Map(); this._timer = null;
    if (file && fs.existsSync(file)) {
      try { for (const b of JSON.parse(fs.readFileSync(file, 'utf8')).books || []) this.books.set(b.id, b); } catch { /* corrupt file: start empty */ }
      for (const b of this.books.values()) if (b.kind === 'loose' && b.title === 'Loose pages') b.title = 'Pasted pages';      // the old name did not say what it was
      // A book Quiet Lectern itself was writing cannot still be running after a restart: say so instead of showing "writing" forever.
      for (const b of this.books.values()) if (b.kind === 'lectern' && b.state === 'writing') { b.state = 'idle'; b.interrupted = true; }
      // A terminal session may really still be running, but not after hours of silence (a missed Stop, an Esc in the terminal).
      for (const b of this.books.values()) if (b.kind !== 'lectern' && b.state === 'writing' && Date.now() - (b.updatedAt || b.createdAt || 0) > 6 * 3600 * 1000) b.state = 'idle';
    }
  }

  _book(id, init) {
    let b = this.books.get(id);
    if (!b) { b = { id, kind: 'terminal', title: 'Untitled', cover: '', cwd: '', state: 'idle', pendingPrompt: '', chapters: [], createdAt: Date.now(), ...init }; this.books.set(id, b); }
    return b;
  }
  _touch(b) { if (b) b.updatedAt = Date.now(); }
  _changed() {
    this.emit('change', this.list());
    if (!this.file || this._timer) return;
    this._timer = setTimeout(() => { this._timer = null; this._write(); }, 500); if (this._timer.unref) this._timer.unref();
  }
  _write() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';          // write beside it, then swap: a crash mid-write cannot leave a broken file
    fs.writeFileSync(tmp, JSON.stringify({ books: [...this.books.values()] })); fs.renameSync(tmp, this.file);
  }
  async flush() { if (this._timer) { clearTimeout(this._timer); this._timer = null; } this._write(); }

  _addChapter(b, markdown, prompt = '') {
    const c = { id: `${b.id}-${b.chapters.length + 1}-${Date.now().toString(36)}`, n: b.chapters.length + 1, prompt, markdown, at: Date.now(), readTo: null, done: false, stats: null, reply: '', answeredUnread: false };
    b.chapters.push(c); this._touch(b); return c;
  }

  applyHook(p) {
    if (!p || typeof p !== 'object' || !HANDLED.has(p.hook_event_name) || typeof p.session_id !== 'string' || !p.session_id) return { changed: false };
    const b = this._book(p.session_id); this._touch(b);
    // The home of a session is its project folder (from the transcript path). Without that, the first folder it reports.
    // It names the book and is where the session can be resumed.
    const proj = projectDirFromTranscript(p.transcript_path);
    const home = proj || (!b.cwd && typeof p.cwd === 'string' ? p.cwd : '');
    if (home && home !== b.cwd) { if (b.title === 'Untitled' || b.title === path.basename(b.cwd || '')) b.title = path.basename(home) || b.title; b.cwd = home; }
    if (p.hook_event_name === 'UserPromptSubmit' || p.hook_event_name === 'Stop') b.interrupted = false;      // it is being worked on again
    if (p.hook_event_name === 'UserPromptSubmit') {
      const prompt = typeof p.prompt === 'string' ? p.prompt : '';
      if (!b.cover && cleanPrompt(prompt)) b.cover = cleanPrompt(prompt).slice(0, 80);
      b.pendingPrompt = prompt; b.state = 'writing';
    } else if (p.hook_event_name === 'Stop') {
      const text = typeof p.last_assistant_message === 'string' ? p.last_assistant_message : '';
      if (text.trim()) this._addChapter(b, text, cleanPrompt(b.pendingPrompt));       // a turn with no text (tools only) makes no chapter
      b.pendingPrompt = ''; b.state = 'idle';
    } else if (p.hook_event_name === 'SessionEnd') {
      // a session that came and went without a prompt or an answer (a helper process, a window opened and closed) is not a book
      if (b.kind !== 'lectern' && !b.chapters.length && !b.cover && !cleanPrompt(b.pendingPrompt)) { this.books.delete(b.id); this._changed(); return { changed: true }; }
      if (b.kind !== 'lectern') b.state = 'ended';        // a book continued from Quiet Lectern ends a process after every answer; it is not over
    } else if (b.state === 'ended') b.state = 'idle';
    this._changed(); return { changed: true };
  }

  addLoose(markdown) {
    const b = this._book(LOOSE, { kind: 'loose', title: 'Pasted pages' });
    const c = this._addChapter(b, String(markdown || '')); this._changed(); return c;
  }
  create({ id, kind = 'lectern', title, cwd = '', cover = '' }) { const b = this._book(id, { kind, title, cwd, cover }); this._changed(); return b; }

  // Shelf view: no chapter text and no cover text, by design.
  list() {
    return [...this.books.values()].filter((b) => b.kind !== 'terminal' || b.chapters.length || b.cover || cleanPrompt(b.pendingPrompt))      // nothing asked, nothing answered: not on the shelf yet
      .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt))
      .map((b) => ({ id: b.id, kind: b.kind, title: b.title, name: b.name || '', label: labelOf(b.cover), cwd: b.cwd || '', state: b.state, interrupted: !!b.interrupted, asking: cleanPrompt(b.pendingPrompt).slice(0, 300), queue: (b.queue || []).map((q) => ({ id: q.id, text: q.text.slice(0, 300) })), updatedAt: b.updatedAt || b.createdAt, unread: b.chapters.filter((c) => !c.done).length, chapters: b.chapters.length }));
  }
  // A name the reader gives a book. It wins over every other name; an empty one takes it back.
  rename(id, name) { const b = this.books.get(id); if (!b) return false; b.name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80); this._changed(); return true; }
  get(id) { return this.books.get(id) || null; }

  setProgress(bookId, chapterId, position, stats) {
    const c = this._chapter(bookId, chapterId); if (!c) return false;
    c.readTo = position; if (stats) { c.done = true; c.stats = stats; }
    this._changed(); return true;
  }
  reply(bookId, chapterId, text) {
    const c = this._chapter(bookId, chapterId); if (!c) return false;
    c.reply = String(text || ''); c.answeredUnread = !c.done; this._changed(); return true;
  }
  setState(bookId, patch) { const b = this.get(bookId); if (!b) return false; Object.assign(b, patch); this._changed(); return true; }
  appendTo(bookId, chapterId, more) { const c = this._chapter(bookId, chapterId); if (!c) return false; c.markdown += more; this._changed(); return true; }
  addChapter(bookId, markdown, prompt = '') { const b = this.get(bookId); if (!b) return null; const c = this._addChapter(b, markdown, prompt); this._changed(); return c; }
  _chapter(bookId, chapterId) { const b = this.get(bookId); return b ? b.chapters.find((c) => c.id === chapterId) || null : null; }
  remove(id) { const had = this.books.delete(id); if (had) this._changed(); return had; }
  clear() { this.books.clear(); this._changed(); }
}
