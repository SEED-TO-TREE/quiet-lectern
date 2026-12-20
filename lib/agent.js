// Continue a session from inside a book. Uses the Claude Agent SDK to resume the same Claude Code session
// by its id, so the answer comes back as the next chapter. The answer is never streamed to the page:
// it is kept whole and the reader pulls it in at their own pace.
//
// Permissions: Quiet Lectern approves nothing by itself. Tool calls follow the reader's own Claude Code permission
// settings; when Claude Code would ask, the question is shown in the book and waits for the reader.
import path from 'node:path';

export class AgentRunner {
  constructor({ library, query, emit = () => {}, settleMs = 1500 }) {
    Object.assign(this, { library, query, emit, settleMs });
    this.running = new Set(); this.waiting = new Map(); this.seq = 0; this.queries = new Map(); this.stopped = new Set();
  }
  busy(bookId) { return this.running.has(bookId); }
  pending() { return [...this.waiting.values()].map((w) => w.request); }
  answerPermission(id, allow) {
    const w = this.waiting.get(id); if (!w) return false;
    this.waiting.delete(id); w.resolve(!!allow); this.emit('permission-done', { id }); return true;
  }

  // stop a book that is being written. The prompt is kept so it can be sent again.
  async stop(bookId) {
    const q = this.queries.get(bookId); if (!q || !this.running.has(bookId)) return false;
    this.stopped.add(bookId);
    for (const [pid, w] of this.waiting) if (w.request.bookId === bookId) { this.waiting.delete(pid); w.resolve(false); this.emit('permission-done', { id: pid }); }
    try { if (q.interrupt) await q.interrupt(); else if (q.return) await q.return(); } catch { /* already over */ }
    return true;
  }

  // start a new session in a folder; resolves with the book id (the session id) once it is known
  async start(cwd, prompt) {
    if (!String(prompt || '').trim()) throw new Error('empty prompt');
    return this._run({ cwd: String(cwd || process.cwd()), prompt: String(prompt), resume: null });
  }
  // continue an existing book (a terminal session the reader moved here, or one started here)
  async send(bookId, prompt) {
    const b = this.library.get(bookId); if (!b) throw new Error('no such book');
    if (!String(prompt || '').trim()) throw new Error('empty prompt');
    if (this.running.has(bookId)) throw new Error('busy: this book is still being written');
    if (b.kind !== 'lectern') this.library.setState(bookId, { kind: 'lectern' });
    await this._run({ cwd: b.cwd || process.cwd(), prompt: String(prompt), resume: bookId });
    return bookId;
  }

  // Replies written while the book is still being written wait in line (kept with the book, so a restart does not lose them).
  // They go out one at a time, each after the answer before it. A stop, a failure or a restart holds the line until the reader says so.
  enqueue(bookId, prompt) {
    const b = this.library.get(bookId); if (!b) throw new Error('no such book');
    const text = String(prompt || ''); if (!text.trim()) throw new Error('empty prompt');
    if (!this.running.has(bookId)) throw new Error('this book is not being written');
    const item = { id: `q${Date.now().toString(36)}${++this.seq}`, text, at: Date.now() };
    this.library.setState(bookId, { queue: [...(b.queue || []), item] }); return item;
  }
  unqueue(bookId, itemId) {
    const b = this.library.get(bookId), item = b && (b.queue || []).find((q) => q.id === itemId); if (!item) return null;
    this.library.setState(bookId, { queue: b.queue.filter((q) => q !== item) }); return item;
  }
  // send the first waiting reply; false when there is none or the book is busy
  next(bookId) {
    const b = this.library.get(bookId); if (!b || this.running.has(bookId) || !(b.queue || []).length) return false;
    const [item, ...rest] = b.queue; this.library.setState(bookId, { queue: rest });
    const last = b.chapters[b.chapters.length - 1]; if (last && !last.reply) this.library.reply(bookId, last.id, item.text);      // recorded as answered unread when it was
    this.send(bookId, item.text).catch(() => {}); return true;      // errors reach the page as an agent-error event
  }

  async _run({ cwd, prompt, resume }) {
    let id = resume, before = 0, text = '', finished = false;
    const claim = (sid) => {
      id = sid; this.running.add(id);
      if (!this.library.get(id)) this.library.create({ id, kind: 'lectern', title: path.basename(cwd) || 'Untitled', cwd, cover: prompt.trim().slice(0, 80) });
      const b = this.library.get(id); before = b.chapters.length;
      this.library.setState(id, { kind: 'lectern', state: 'writing', interrupted: false, pendingPrompt: prompt, cwd: b.cwd || cwd, cover: b.cover || prompt.trim().slice(0, 80) });
    };
    if (resume) claim(resume);
    try {
      const q = this.query({ prompt, options: {
        cwd, ...(resume ? { resume } : {}),
        canUseTool: (tool, input) => new Promise((resolve) => {
          const request = { id: `p${++this.seq}`, bookId: id, tool, input };
          this.waiting.set(request.id, { request, resolve: (allow) => resolve(allow ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: 'The reader declined this in Quiet Lectern.' }) });
          this.emit('permission', request);
        }),
      } });
      if (id) this.queries.set(id, q);
      for await (const m of q) {
        if (!id && m.session_id) { claim(m.session_id); this.queries.set(id, q); }
        if (m.type === 'assistant' && m.message && Array.isArray(m.message.content)) {      // what it is doing, in a few words
          for (const c of m.message.content) if (c.type === 'tool_use') {
            const i = c.input || {}; const detail = String(i.file_path || i.path || i.command || i.pattern || i.url || i.description || '').split('\n')[0].slice(0, 90);
            this.emit('activity', { bookId: id, tool: c.name, detail, at: Date.now() });
          }
        }
        if (m.type === 'result') { if (m.is_error) throw new Error(String(m.result || m.subtype || 'the run failed')); text = typeof m.result === 'string' ? m.result : ''; }
      }
      if (!id) throw new Error('the session did not start');
      if (this.stopped.has(id)) { this.library.setState(id, { state: 'idle', interrupted: true }); return id; }      // stopped by the reader: no chapter, prompt kept
      // The Stop hook normally files the chapter. If hooks are not installed, file it here.
      await new Promise((r) => setTimeout(r, this.settleMs));
      const b = this.library.get(id);
      if (b && b.chapters.length === before && text.trim()) this.library.addChapter(id, text, prompt);
      if (b) this.library.setState(id, { state: 'idle', pendingPrompt: '' });
      finished = !this.stopped.has(id); return id;
    } catch (e) {
      if (id && this.library.get(id)) this.library.setState(id, { state: 'idle', interrupted: true });      // the prompt is kept so it can be sent again
      if (id && this.stopped.has(id)) return id;
      this.emit('agent-error', { bookId: id, message: String(e && e.message ? e.message : e) });
      throw e;
    } finally {
      if (id) { this.running.delete(id); this.queries.delete(id); this.stopped.delete(id); }
      for (const [pid, w] of this.waiting) if (w.request.bookId === id) { this.waiting.delete(pid); this.emit('permission-done', { id: pid }); }
      if (finished) this.next(id);
    }
  }
}
