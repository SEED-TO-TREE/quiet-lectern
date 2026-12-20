// The slash commands and skills a session in a given folder can use, asked from Claude Code itself.
// A session is opened without any message (nothing is sent to the model), asked for its list, and closed.
export class Commands {
  constructor({ query, ttlMs = 5 * 60 * 1000 }) { Object.assign(this, { query, ttlMs }); this.cache = new Map(); }
  async list(cwd) {
    const hit = this.cache.get(cwd); if (hit && Date.now() - hit.at < this.ttlMs) return hit.list;
    let list = [];
    try {
      let release; const hold = new Promise((r) => { release = r; });
      const q = this.query({ prompt: (async function* () { await hold; })(), options: { cwd } });
      try {
        const rows = await Promise.race([q.supportedCommands(), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 8000).unref?.())]);
        list = (rows || []).map((c) => {
          let d = String(c.description || ''); if (c.descriptionEnding && d.endsWith(c.descriptionEnding)) d = d.slice(0, -c.descriptionEnding.length);
          d = d.replace(/\s+/g, ' ').trim(); if (d.length > 200) d = d.slice(0, 197) + '...';
          return { name: String(c.name), description: d, hint: String(c.argumentHint || ''), source: c.builtin ? 'builtin' : String(c.source || '') };
        }).filter((c) => c.name && !/\s/.test(c.name));
      } finally { release(); try { if (q.return) await q.return(); } catch { /* already closed */ } }
      this.cache.set(cwd, { at: Date.now(), list });
    } catch { list = []; }
    return list;
  }
}
