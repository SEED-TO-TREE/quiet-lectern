// The slash menu's two decisions, kept apart from the page so they can be tested:
// when the menu is open, and which commands it shows.
export function slashToken(value) {
  const m = /^\/([^\s]*)$/.exec(String(value)); return m ? m[1] : null;
}
export function matchCommands(list, typed) {
  const t = String(typed || '').toLowerCase(); if (!t) return list.slice();
  const rank = (c) => { const n = c.name.toLowerCase(), tail = n.includes(':') ? n.slice(n.indexOf(':') + 1) : n;
    return n.startsWith(t) ? 0 : tail.startsWith(t) ? 1 : n.includes(t) ? 2 : -1; };
  return list.map((c, i) => ({ c, r: rank(c), i })).filter((x) => x.r >= 0).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.c);
}

// a reply with images: each image is named by its path on this Mac, after the words
export function withImages(text, paths) {
  const lines = (paths || []).map((p) => `[Attached image: ${p}]`).join('\n'); const t = String(text || '').trim();
  return lines ? (t ? `${t}\n\n${lines}` : lines) : t;
}

// dictation: the words heard so far go after what was typed before the microphone was switched on
export function dictated(base, heard) {
  const b = String(base || ''), h = String(heard || '').trim(); if (!h) return b;
  return b && !/\s$/.test(b) ? `${b} ${h}` : b + h;
}
