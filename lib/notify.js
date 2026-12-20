// A quiet word from Quiet Lectern.app when something needs the reader: an answer is ready, Claude is asking permission,
// or a run stopped. It says what was asked (the reader's own words) and where, never what the AI wrote.
import { labelOf } from './library.js';

export function noticeFor(kind, book, { focused = null, enabled = true } = {}) {
  if (!enabled || !book || book.id === focused) return null;          // not for the book that is open in front of the reader
  const what = labelOf(book.cover) || book.title || 'A book', where = book.title || '';
  if (kind === 'chapter') return { title: 'A chapter is ready', subtitle: what, body: where ? `in ${where}` : '', book: book.id };
  if (kind === 'permission') return { title: 'Claude is asking before it continues', subtitle: what, body: where ? `in ${where}` : '', book: book.id };
  if (kind === 'interrupted') return { title: 'A session stopped before answering', subtitle: what, body: where ? `in ${where}` : '', book: book.id };
  return null;
}
// Quiet Lectern.app keeps a line open to the server and posts notices itself, under its own name and icon. When no app is
// listening (or macOS does not let it notify) nothing is posted: the system script would show up as Script Editor.
// The page's own Alerts list still has it.
export function deliver(n, { apps } = {}) {
  if (!n || !apps || !apps.size) return false;
  for (const res of apps) res.write(`event: notice\ndata: ${JSON.stringify(n)}\n\n`);
  return true;
}
