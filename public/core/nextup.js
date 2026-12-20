// Which book next. Pure: takes the library's summaries, returns what to offer and in what order.
// A turn is whose move it is in a book: 'ask' (it stopped to ask permission), 'read' (an answer is waiting),
// 'writing' (the AI is still at it), 'done' (nothing new).
const RANK = { ask: 0, read: 1, writing: 2, done: 3 };
const none = new Set();

export function turnOf(b, asks = none) {
  if (asks.has(b.id)) return 'ask';
  if (b.state === 'writing') return 'writing';
  return b.unread > 0 ? 'read' : 'done';
}

const rows = (books, here, asks) => books.filter((b) => b.id !== here).map((book) => ({ book, turn: turnOf(book, asks) }))
  .sort((a, b) => RANK[a.turn] - RANK[b.turn] || (b.book.updatedAt || 0) - (a.book.updatedAt || 0));

// The few books worth going to right now. The one the reader came from leads, so going back is one step.
export function nextUp(books, { here = '', from = '', asks = none, limit = 3 } = {}) {
  const mine = rows(books, here, asks).filter((r) => r.turn === 'ask' || r.turn === 'read').map((r) => ({ ...r, back: r.book.id === from }));
  return mine.sort((a, b) => b.back - a.back).slice(0, limit);
}

const TITLES = { ask: 'Your turn', read: 'Your turn', writing: 'Being written', done: 'All read' };
// Every other book, grouped by whose turn it is or by the folder it works in, or in one list with the newest first.
export function groups(books, { here = '', asks = none, by = 'turn' } = {}) {
  const out = [];
  if (by === 'recent') {
    const all = rows(books, here, asks).sort((a, b) => (b.book.updatedAt || 0) - (a.book.updatedAt || 0));
    return all.length ? [{ key: 'recent', title: 'Newest first', rows: all }] : [];
  }
  for (const r of rows(books, here, asks)) {
    const key = by === 'folder' ? r.book.cwd || '' : TITLES[r.turn];
    let g = out.find((x) => x.key === key);
    if (!g) out.push(g = by === 'folder' ? { key, title: key ? key.split('/').pop() || key : 'No folder', path: key, rows: [] } : { key, title: key, rows: [] });
    g.rows.push(r);
  }
  return out;
}

export function todo(b, turn) {
  return turn === 'ask' ? 'answer its question' : turn === 'read' ? `read ${b.unread} chapter${b.unread === 1 ? '' : 's'}` : turn === 'writing' ? 'being written' : 'all read';
}
