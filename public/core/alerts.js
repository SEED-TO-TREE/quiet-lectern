// The alerts kept on this page: one line for each answer that finished, each permission question and each
// interrupted request, newest first. Pure: the page stores the list and draws it.
const newest = (a, b) => b.at - a.at;

export function sync(list, books, { max = 50 } = {}) {
  const alive = new Set(books.map((b) => b.id)), out = list.filter((a) => alive.has(a.book)), have = new Set(out.map((a) => a.key));
  const add = (b, kind) => { const key = `${b.id}:${kind}:${b.chapters}`; if (!have.has(key)) { have.add(key); out.push({ key, book: b.id, kind, at: b.updatedAt || 0, seen: false }); } };
  for (const b of books) {
    if (b.interrupted) add(b, 'cut');
    else if (b.unread > 0 && b.state !== 'writing') add(b, 'chapter');
  }
  return out.sort(newest).slice(0, max);
}

export function asked(list, req, now) {
  const key = `${req.bookId}:ask:${req.id}`; if (list.some((a) => a.key === key)) return list;
  return [{ key, book: req.bookId, kind: 'ask', at: now, seen: false }, ...list].sort(newest);
}

export const seen = (list, bookId) => list.map((a) => (a.book === bookId && !a.seen ? { ...a, seen: true } : a));
export const unseen = (list) => list.filter((a) => !a.seen).length;
