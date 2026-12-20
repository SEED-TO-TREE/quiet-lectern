// Quiet Lectern page: connects the shelf, the reading page, the camera and the server.
import { renderShelf, colorsOf, isOld, visible } from '/shelf.js';
import { attachSlash } from '/slashmenu.js';
import { openReader } from '/reader.js';
import { mountFiles } from '/files.js';
import { mountSignals } from '/signals.js';
import { nextUp, groups, todo } from '/core/nextup.js';
import { sync as syncAlerts, asked as askedAlert, seen as seenAlerts, unseen } from '/core/alerts.js';

const $ = (id) => document.getElementById(id);
const clientId = Math.random().toString(36).slice(2) + Date.now().toString(36);      // this window's name when it holds the camera
const camera = (what, more = '') => fetch(`/api/camera/${what}?client=${clientId}${more}`, { method: 'POST' }).catch(() => {});
const api = (path, method = 'GET', body) => fetch(path, { method, headers: body && typeof body !== 'string' ? { 'Content-Type': 'application/json' } : {}, body: body == null ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
const prefs = Object.assign({ unit: 'paragraph', cps: 26, consent: null, theme: null, size: 0 }, JSON.parse(localStorage.getItem('lectern') || '{}'));
// v2: reading got faster by default (the first default of 14 felt slow in use)
if (prefs.v !== 2) { prefs.v = 2; if (!prefs.cps || prefs.cps <= 14) prefs.cps = 26; }
const savePrefs = () => localStorage.setItem('lectern', JSON.stringify(prefs));

let state = { canSend: false, home: '' }; api('/api/state').then((r) => r.json()).then((j) => { state = j; $('f-folder').dataset.sig = ''; if (!reader) drawShelf(); });
let files = null; const toggleFiles = () => { if (!files) return; files.toggleTree(); prefs.tree = files.treeOpen(); savePrefs(); };
let books = [], picked = null, reader = null, cameraStatus = { state: 'off', facing: true }, keepAlive = 0, stopTimer = 0;

// slow dust, the only decoration
for (let i = 0; i < 26; i++) { const d = document.createElement('i'); d.style.left = `${Math.random() * 100}%`; d.style.top = `${40 + Math.random() * 70}%`; d.style.animationDuration = `${28 + Math.random() * 40}s`; d.style.animationDelay = `${-Math.random() * 60}s`; $('dust').appendChild(d); }

// ---------- shelf ----------
const ago = (ms) => { const s = (Date.now() - ms) / 1000; return s < 90 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`; };
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
const day = (ms) => { const d = new Date(ms), t = new Date(); return d.toDateString() === t.toDateString() ? 'today' : d.toLocaleDateString([], { month: 'short', day: 'numeric' }); };
const short = (s, n) => { const line = String(s || '').split('\n')[0].trim(); return line.length > n ? line.slice(0, n - 1) + '…' : line; };
const tilde = (p) => (state.home && p.startsWith(state.home) ? '~' + p.slice(state.home.length) : p);
let showOld = false;
function drawShelf() {
  // which books stand on the shelf: by how recently they were worked on, and by folder
  const f = { hours: Number(prefs.hours) || 0, folder: prefs.folder || '' }; const filtering = !!(f.hours || f.folder);
  const shown = visible(books, f);
  // the shelf itself stays bare; when a filter hides books, one small line says so and undoes it
  const chip = $('f-chip'); chip.classList.toggle('on', filtering); $('f-clear').hidden = !filtering;
  chip.textContent = filtering ? `${[f.hours ? `last ${f.hours >= 168 ? '7 days' : `${f.hours} h`}` : '', f.folder ? f.folder.split('/').pop() : ''].filter(Boolean).join(' · ')}  ·  ${shown.length} of ${books.length} books  ▾` : `every book  ▾`;
  renderShelf($('row'), shown, { picked, onPick: pick, onOpen: open, showOld: showOld || filtering, grouped: prefs.group !== false, onNew: (cwd) => openFinder(cwd),
    home: state.home, emptyText: filtering && books.length ? 'No book matches this view. Choose "any time" and "every folder" to see them all.' : '' });
  document.querySelectorAll('#f-time button').forEach((b) => b.classList.toggle('on', Number(b.dataset.h) === f.hours));
  // the folder choice is a short list drawn like the rest of the desk, not the system's own menu
  const sel = $('f-folder'), folders = [...new Set(books.map((b) => b.cwd).filter(Boolean))].sort();
  const count = (p) => books.filter((b) => b.cwd === p).length;
  const sig = folders.map((p) => `${p}:${count(p)}`).join('|') + `#${books.length}`; if (sel.dataset.sig !== sig) { sel.dataset.sig = sig; sel.innerHTML = '';
    const row = (value, name, where, n) => { const o = document.createElement('button'); o.type = 'button'; o.className = 'frow'; o.dataset.v = value; o.setAttribute('role', 'option');
      const t = document.createElement('span'); const nm = document.createElement('b'); nm.textContent = name; t.appendChild(nm); if (where) { const w = document.createElement('em'); w.textContent = where; t.appendChild(w); }
      const c = document.createElement('i'); c.textContent = n; o.append(t, c); o.title = value ? tilde(value) : name;
      o.onclick = () => { prefs.folder = value; savePrefs(); drawShelf(); }; sel.appendChild(o); };
    row('', 'every folder', '', books.length);
    for (const p of folders) row(p, p.split('/').pop() || p, tilde(p.slice(0, p.lastIndexOf('/')) || '/'), count(p)); }
  if (books.length && !folders.includes(f.folder) && f.folder) { prefs.folder = ''; savePrefs(); }   // not before the library has arrived: that forgot the folder on every reload
  const cur = folders.includes(f.folder) ? f.folder : '';
  sel.querySelectorAll('.frow').forEach((o) => { const on = o.dataset.v === cur; o.classList.toggle('on', on); o.setAttribute('aria-selected', on); });
  $('group-v').textContent = prefs.group !== false ? 'by folder' : 'by recent';
  const old = filtering ? 0 : books.filter(isOld).length; const link = $('old-link');
  link.hidden = !old; link.textContent = showOld ? 'hide older books' : `${old} older book${old === 1 ? '' : 's'}`;
  // a quiet count in the tab title: how many books hold something unread. No sound, no pop-up.
  const waiting = books.filter((b) => b.unread > 0 && b.state !== 'writing').length; document.title = waiting ? `(${waiting}) Quiet Lectern` : 'Quiet Lectern';
}
async function pick(id) {
  picked = id; drawShelf();
  const b = await (await api(`/api/books/${encodeURIComponent(id)}`)).json(); if (picked !== id) return;
  const unread = b.chapters.filter((c) => !c.done).length, c = $('cover');
  $('cover-veil').hidden = false; c.innerHTML = ''; const [bg, fg] = colorsOf(b.id); c.style.setProperty('--c', bg); c.style.setProperty('--t', fg);
  const add = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; c.appendChild(e); return e; };
  // the title says what the session is about (the reader's own first words); the folder comes second
  const known = (books.find((x) => x.id === id) || {}).label;          // empty when the saved first prompt is only tool markup
  const topic = known ? short(b.cover, 90) : ''; b.cover = '';       // the title carries the whole first line; it is not repeated below
  add('div', 'kind', b.kind === 'loose' ? 'text you pasted · not a session' : `${b.kind === 'lectern' ? 'written here' : 'from a terminal'} · ${b.title}`);
  const h = add('h3', '', b.name || topic || b.title);
  if (b.kind !== 'loose') {                     // the name can be changed here: click it, type, Enter. An empty name gives back the session's own.
    h.title = 'click to rename this book'; h.classList.add('renamable');
    h.onclick = () => { if (h.isContentEditable) return; const was = h.textContent; h.contentEditable = 'plaintext-only'; h.focus(); document.getSelection().selectAllChildren(h);
      const done = async (save) => { h.contentEditable = 'false'; h.onkeydown = null; h.onblur = null; const name = h.textContent.replace(/\s+/g, ' ').trim(); if (!save || name === was) { h.textContent = was; return; }
        await api(`/api/books/${encodeURIComponent(id)}/name`, 'POST', { name }); if (picked === id) pick(id); };
      h.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); done(true); } else if (e.key === 'Escape') { e.preventDefault(); done(false); } };
      h.onblur = () => done(true); };
  }
  if (b.name && topic) b.cover = topic;        // the first words still show, under the name
  if (b.cwd) { const where = add('div', 'path', tilde(b.cwd)); where.title = b.cwd; }       // where this session works
  // when: so the right book can be found by time as well as by place
  add('div', 'when', `started ${day(b.createdAt)} ${clock(b.createdAt)} · last active ${ago(b.updatedAt || b.createdAt)}`);
  if (b.cover && b.cover.trim() !== topic) add('p', '', b.cover);
  // contents: what was asked in each chapter, in the reader's own words, with the time and whether it has been read
  if (b.chapters.length) {
    add('div', 'toc-head', 'Contents'); const toc = add('div', 'toc', '');
    for (const ch of b.chapters.slice(-8)) {
      const r = document.createElement('div'); r.className = `tline${ch.done ? ' read' : ''}`;
      const n = document.createElement('span'); n.className = 'n'; n.textContent = ch.n;
      const t = document.createElement('span'); t.className = 't'; t.textContent = short(ch.prompt, 44) || '(continued)';
      const w = document.createElement('span'); w.className = 'at'; w.textContent = `${clock(ch.at)}${ch.done ? ' ✓' : ''}`;
      r.append(n, t, w); r.title = ch.prompt || ''; toc.appendChild(r);
    }
    if (b.chapters.length > 8) toc.insertAdjacentHTML('afterbegin', `<div class="tline more">${b.chapters.length - 8} earlier chapter${b.chapters.length - 8 === 1 ? '' : 's'}</div>`);
    toc.scrollTop = toc.scrollHeight;
  }
  add('div', 'meta', `${b.chapters.length} chapter${b.chapters.length === 1 ? '' : 's'}${unread ? `, ${unread} to read` : ''}${b.state === 'writing' ? ' · the next one is being written' : ''}${b.interrupted ? ' · the last request was interrupted' : ''}`);
  const row = add('div', 'actions', ''); const go = document.createElement('button'); go.className = 'primary';
  if (b.interrupted && b.pendingPrompt) {            // the server stopped, or the run failed: offer to send the same prompt again
    go.textContent = 'Send it again';
    go.onclick = async () => { go.disabled = true; const r = await api(`/api/books/${encodeURIComponent(id)}/retry`, 'POST'); if (!r.ok) { flash((await r.json()).error || 'could not send'); go.disabled = false; } else pick(id); };
    const o = document.createElement('button'); o.textContent = 'Open'; o.onclick = () => open(id); row.appendChild(o);      // an empty book opens too: it shows what was asked
  } else { go.textContent = 'Open'; go.onclick = () => open(id); }
  // removing a book deletes its chapters here, so it takes two deliberate clicks
  const rm = document.createElement('a'); rm.className = 'remove'; rm.textContent = 'remove from shelf'; let sure = false;
  rm.onclick = async () => { if (!sure) { sure = true; rm.textContent = `really remove? ${b.chapters.length} chapter${b.chapters.length === 1 ? '' : 's'} will be deleted here`; setTimeout(() => { sure = false; rm.textContent = 'remove from shelf'; }, 5000); return; }
    await api(`/api/books/${encodeURIComponent(id)}`, 'DELETE'); unpick(); };
  row.append(go);
  row.append(rm);
}
function unpick() { picked = null; $('cover-veil').hidden = true; drawShelf(); }

// ---------- another book, straight from the page ----------
// The bottom bar's Books button lists the other books (those with a chapter to read first), so changing book does not need the shelf.
const sinceText = (t) => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };
// What a book was last asked: the line that tells one session from another. The shelf's summary only carries it while
// the answer is being written, so for the rest it is read once from the book itself and kept until the book changes.
const askedCache = new Map();
function lastAsked(b) {
  if (b.asking) return b.asking; if (b.kind === 'loose') return '';
  const c = askedCache.get(b.id); if (c && c.at === b.updatedAt) return c.text;
  askedCache.set(b.id, { at: b.updatedAt, text: c ? c.text : '' });
  api(`/api/books/${encodeURIComponent(b.id)}`).then((r) => r.json()).then((full) => {
    const last = full.chapters && full.chapters[full.chapters.length - 1]; askedCache.set(b.id, { at: b.updatedAt, text: (last && last.prompt) || '' }); drawSwitch(); drawNextUp(true);
  }).catch(() => {});
  return c ? c.text : '';
}
const asks = new Map();                          // permission request id -> the book that is waiting on it
const askSet = () => new Set(asks.values());
const trail = [];                                // the books the reader came through, so going back is one step (⌘0)
const cameFrom = () => { for (let i = trail.length - 1; i >= 0; i--) if (books.some((b) => b.id === trail[i]) && !(reader && reader.bookId === trail[i])) return trail[i]; return ''; };
function goBack() { const id = cameFrom(); if (!id) return; trail.length = trail.lastIndexOf(id); if (reader) close(); open(id); }
function drawPrev() { const id = reader ? cameFrom() : '', b = id && books.find((x) => x.id === id); $('prev-link').hidden = !b; if (b) { $('prev-name').textContent = short(nameOf(b), 22); $('prev-link').title = `back to "${nameOf(b)}" (⌘0)`; } }
const goTo = (id) => dispatchEvent(new CustomEvent('lectern-open', { detail: id }));
const plain = (t) => (/^\s*</.test(t || '') ? '' : t);          // a prompt that opens with markup (a tool's own preamble) names nothing
const nameOf = (b) => b.name || short(plain(lastAsked(b)) || plain(b.label) || b.title, 46);     // its own name first; else what it was last asked
const folderOf = (b) => (b.cwd ? b.cwd.split('/').pop() : '');
function bookRow(r, { folder = true, key = '' } = {}) {
  const b = r.book, row = document.createElement('button'); row.className = `srow t-${r.turn}`; row.title = b.cwd ? tilde(b.cwd) : b.title;
  const mini = document.createElement('i'); mini.className = 'mini'; const [c, t0] = colorsOf(b.id); mini.style.setProperty('--c', c); mini.style.setProperty('--t', t0); row.appendChild(mini);
  const text = document.createElement('span'); const t = document.createElement('b'); t.textContent = nameOf(b); text.appendChild(t);
  const m = document.createElement('em'); m.textContent = [r.back ? 'where you were' : '', folder ? folderOf(b) : '', b.updatedAt ? sinceText(r.at || b.updatedAt) : ''].filter(Boolean).join(' · '); text.appendChild(m);
  const what = document.createElement('u'); what.textContent = r.what || todo(b, r.turn);
  row.append(text, what); if (key) { const k = document.createElement('kbd'); k.textContent = key; row.appendChild(k); } row.onclick = () => { $('switch').hidden = true; $('alerts').hidden = true; if (reader && reader.bookId === b.id) return; reader ? goTo(b.id) : open(b.id); };
  return row;
}
function drawSwitch() {
  const here = reader && reader.bookId, set = askSet();
  const waiting = nextUp(books, { here, asks: set, limit: 99 }).length; $('books-n').hidden = !waiting; $('books-n').textContent = waiting;
  const box = $('switch'); if (box.hidden) return; box.textContent = '';
  const by = ['folder', 'recent'].includes(prefs.switchBy) ? prefs.switchBy : 'turn', list = groups(books, { here, asks: set, by });
  const head = document.createElement('header'); const h = document.createElement('h6'); h.textContent = list.length ? 'Go to another book' : 'No other book yet'; head.appendChild(h);
  if (list.length) { const seg = document.createElement('span'); seg.className = 'seg';
    for (const [v, label] of [['turn', 'By turn'], ['recent', 'Newest'], ['folder', 'By folder']]) { const o = document.createElement('button'); o.textContent = label; o.classList.toggle('on', v === by); o.onclick = (e) => { e.stopPropagation(); prefs.switchBy = v; savePrefs(); drawSwitch(); }; seg.appendChild(o); }
    head.appendChild(seg); }
  box.appendChild(head);
  for (const g of list) {
    const t = document.createElement('h6'); t.className = 'gtitle'; t.textContent = g.title; if (g.path) t.title = tilde(g.path);
    const n = document.createElement('span'); n.textContent = g.rows.length; t.appendChild(n); box.appendChild(t);
    for (const r of g.rows) box.appendChild(bookRow(r, { folder: by !== 'folder' }));
  }
  const foot = document.createElement('a'); foot.className = 'sfoot'; const on = prefs.nextup !== false; foot.textContent = `Suggest books while an answer is being written: ${on ? 'on' : 'off'}`; foot.onclick = (e) => { e.stopPropagation(); setNextUp(!on); }; box.appendChild(foot);
}
// While this book's next answer is being written, the dock offers the few books that have something ready, so the wait is
// spent reading instead of watching. A finished book stays clear for rereading: the count on the Books button is enough there.
let nextKey = '', nextList = [];
// the suggestions can be switched off; the choice is kept with the other preferences
function setNextUp(on) { prefs.nextup = !!on; savePrefs(); $('nextup-v').textContent = on ? 'on' : 'off'; drawNextUp(true); drawSwitch(); }
function drawNextUp(force = false) {
  const box = $('nextup'), mine = reader && books.find((b) => b.id === reader.bookId);
  const idle = prefs.nextup !== false && mine && !reader.reading() && mine.state === 'writing';
  nextList = idle ? nextUp(books, { here: mine.id, from: cameFrom(), asks: askSet() }) : [];
  const key = nextList.map((r) => `${r.book.id}:${r.turn}:${r.book.unread}:${r.back}:${nameOf(r.book)}:${sinceText(r.book.updatedAt || 0)}`).join('|') + (mine ? mine.state : '');
  if (key === nextKey && !force) return; nextKey = key; box.textContent = ''; box.hidden = !nextList.length;
  if (nextList.length) {
    const h = document.createElement('h6'); h.textContent = 'While this one is being written'; box.appendChild(h);
    const off = document.createElement('a'); off.textContent = 'hide'; off.title = 'stop suggesting books here. Turn it back on from the Books list or the shelf menu.'; off.onclick = () => setNextUp(false); h.appendChild(off);
    const rowsBox = document.createElement('div'); rowsBox.className = 'rows'; nextList.forEach((r, i) => rowsBox.appendChild(bookRow(r, { key: `⌘${i + 1}` }))); box.appendChild(rowsBox);
  }
  $('bookpane').style.setProperty('--dock-h', `${$('dock').offsetHeight}px`);
}
setInterval(() => drawNextUp(), 1500);
addEventListener('keydown', (e) => { if (!e.metaKey || e.shiftKey || e.altKey || e.ctrlKey || !/^[0-3]$/.test(e.key)) return; if (e.key === '0') { if (reader && cameFrom()) { e.preventDefault(); goBack(); } return; } const r = nextList[Number(e.key) - 1]; if (!r || $('nextup').hidden) return; e.preventDefault(); goTo(r.book.id); });
$('nextup-link').onclick = () => setNextUp(prefs.nextup === false); $('nextup-v').textContent = prefs.nextup !== false ? 'on' : 'off';
$('books-link').onclick = (e) => { e.stopPropagation(); $('switch').hidden = !$('switch').hidden; drawSwitch(); };
addEventListener('click', (e) => { if (!$('switch').hidden && !$('switch').contains(e.target)) $('switch').hidden = true; });

// ---------- letting go of the camera ----------
// When this window goes away (the app is quit, the tab is closed) it lets go of the camera at once;
// when it is only hidden it lets go after 20 s. The server also drops a window it has not heard from for 30 s.
const bye = () => { try { navigator.sendBeacon(`/api/camera/stop?client=${clientId}`); } catch { /* the server notices by itself */ } };
window.lecternBye = bye;                        // Quiet Lectern.app calls this before it quits
addEventListener('pagehide', bye);
let hiddenTimer = 0;
addEventListener('visibilitychange', () => { clearTimeout(hiddenTimer); if (document.hidden) hiddenTimer = setTimeout(() => { if (document.hidden) bye(); }, 20000); });

// ---------- reading ----------
// a click on a notification (Quiet Lectern.app) opens the book it was about
addEventListener('lectern-open', (e) => { const id = e.detail; if (typeof id !== 'string' || !id) return; if (reader) { if (reader.bookId === id) return; trail.push(reader.bookId); if (trail.length > 20) trail.shift(); close(); } open(id); });
let opening = false;
async function open(id) {
  if (prefs.consent === null) return askConsent(() => open(id));
  if (opening || reader) return; opening = true;                 // a double click or a held Enter must not open two readers
  try { await openBook(id); } finally { opening = false; }
}
async function openBook(id) {
  const b = await (await api(`/api/books/${encodeURIComponent(id)}`)).json(); if (!b.chapters) return;
  const spine = $('row').querySelector(`.book[data-id="${CSS.escape(id)}"]`); if (spine) spine.classList.add('opening');
  await new Promise((r) => setTimeout(r, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 650));
  $('shelf').hidden = true; $('reader').hidden = false; $('cover-veil').hidden = true;
  reader = openReader(b, {
    prefs, onPrefs: savePrefs,
    onProgress: (chapter, position) => api(`/api/books/${encodeURIComponent(id)}/progress`, 'POST', { chapter, position }),
    onFinished: (chapter, position, stats) => api(`/api/books/${encodeURIComponent(id)}/progress`, 'POST', { chapter, position, stats }),
    canSend: state.canSend,
    onReply: async (chapter, text, mode) => {
      if (mode === 'send') {          // continue the session from the book: the answer arrives as the next chapter
        const r = await api(`/api/books/${encodeURIComponent(id)}/send`, 'POST', { chapter, text });
        const j = await r.json(); if (!r.ok) return { ok: false, note: j.error || 'could not send' };
        if (j.queued) return { ok: true, queued: true, note: 'waiting - it goes out after the answer being written now' };
        return { ok: true, note: 'sent - the next chapter will appear here when it is written' };
      }
      await api(`/api/books/${encodeURIComponent(id)}/reply`, 'POST', { chapter, text });
      try { await navigator.clipboard.writeText(text); } catch { return { ok: true, note: 'saved - copy it by hand, the browser refused the clipboard' }; }
      return { ok: true, note: b.kind === 'terminal' ? 'copied - paste it in the terminal of this session' : 'copied' };
    },
    onBack: () => (files && files.fileOpen() ? files.closeFile() : close()),
    onUnqueue: async (item) => { const r = await api(`/api/books/${encodeURIComponent(id)}/queue/${encodeURIComponent(item)}`, 'DELETE'); const j = await r.json(); if (!r.ok) flash(j.error || 'could not take it back'); return r.ok ? j.text : null; },
    onNext: async () => { const r = await api(`/api/books/${encodeURIComponent(id)}/queue/next`, 'POST'); if (!r.ok) flash((await r.json()).error || 'could not send'); },
    onStop: () => api(`/api/books/${encodeURIComponent(id)}/stop`, 'POST'),
    onRetry: async () => { const r = await api(`/api/books/${encodeURIComponent(id)}/retry`, 'POST'); if (!r.ok) flash((await r.json()).error || 'could not send'); },
    onFiles: () => toggleFiles(),
    onOpenFile: (p) => { if (!files) return; files.showTree(true); files.open(b.cwd && p.startsWith(b.cwd + '/') ? p.slice(b.cwd.length + 1) : p.replace(/^\.\//, '')); },
  });
  // files: the folder of this book on the left, an opened file in the middle, like an editor
  files = mountFiles(b, {
    onLayout: () => reader && reader.relayout(),
    onReadAsBook: async (text) => { const r = await api('/text', 'POST', text); return r.ok ? 'added to "Loose pages" on the shelf' : 'could not add it'; },
  });
  files.showTree(prefs.tree !== false);
  $('tree-path').textContent = b.cwd ? tilde(b.cwd) : '~ (this book has no folder of its own)'; $('tree-path').title = b.cwd || state.home;
  reader.camera(cameraStatus); reader.status(b); tellFocus(); drawNextUp(true); drawPrev(); alerts = seenAlerts(alerts, id); saveAlerts(); drawAlerts2();
  clearTimeout(stopTimer);
  // The camera costs credits while it runs, so it is on only while there is something left to read:
  // it stops 45 s after the last chapter is finished and starts again when a new chapter arrives.
  cameraLoop();
}
let cameraHeld = false;                          // turned off by hand in the Signals panel: it stays off until it is turned on there
function cameraLoop() {
  clearInterval(keepAlive); let lastReading = Date.now(); if (cameraHeld) return;
  if (prefs.consent === 'camera') keepAlive = setInterval(() => {
    if (!reader) return;
    if (document.hidden) return;                 // a window nobody is looking at does not hold the camera
    if (!reader.paused() && (reader.reading() || signals.isOpen())) { lastReading = Date.now(); if (cameraStatus.state === 'off' || cameraStatus.state === 'error' && false) camera('start'); else camera('keepalive'); }
    else if (Date.now() - lastReading > 45000 && cameraStatus.state === 'on') camera('stop');
  }, 5000);
  if (prefs.consent === 'camera' && reader && !reader.paused() && (reader.reading() || signals.isOpen())) camera('start');
}
function close() {
  $('keys').hidden = true; signals.close(); $('reader').classList.remove('with-signals'); if (!reader) return; reader.close(); reader = null; clearInterval(keepAlive); if (files) files.close(); files = null;
  $('reader').hidden = true; $('shelf').hidden = false; picked = null; setTimeout(tellFocus, 0);
  $('row').querySelectorAll('.opening').forEach((e) => e.classList.remove('opening')); drawShelf();
  // the camera takes about 20 s to start, so keep it for a short while in case another book is opened
  clearTimeout(stopTimer); stopTimer = setTimeout(() => { if (!reader) camera('stop'); }, 90000);
}

// ---------- server events ----------
const es = new EventSource('/events');
// when the server is not answering, say so plainly: without it nothing on this page can work
let downTimer = 0; es.onerror = () => { clearTimeout(downTimer); downTimer = setTimeout(() => { if (es.readyState !== 1) $('offline').hidden = false; }, 1500); };
es.onopen = () => { clearTimeout(downTimer); if (!$('offline').hidden) { $('offline').hidden = true; api('/api/library').then((r) => r.json()).then((l) => { books = l; if (!reader) drawShelf(); }); } };
es.addEventListener('library', async (e) => {
  books = JSON.parse(e.data);
  drawShelf(); if (!reader) return;
  if (files) files.refresh();
  const mine = books.find((b) => b.id === reader.bookId); if (mine) reader.status(mine);     // new chapters go to the end of the open book, quietly
  if (mine && mine.chapters > reader.count()) {
    const full = await (await api(`/api/books/${encodeURIComponent(mine.id)}`)).json();
    if (reader && reader.bookId === mine.id) full.chapters.slice(reader.count()).forEach((c) => reader.append(c));
  }
});
es.addEventListener('camera', (e) => { cameraStatus = JSON.parse(e.data); if (reader) reader.camera(cameraStatus); });
es.addEventListener('signal', (e) => { if (reader) reader.signal(JSON.parse(e.data)); });

// ---------- consent, records, small things ----------
let afterConsent = null;
function askConsent(then) { afterConsent = then || null; $('consent').hidden = false; }
$('consent-yes').onclick = () => { prefs.consent = 'camera'; cameraHeld = false; savePrefs(); $('consent').hidden = true; camera('start', '&by=hand'); if (afterConsent) afterConsent(); else if (reader) cameraLoop(); };
$('consent-no').onclick = () => { prefs.consent = 'none'; savePrefs(); $('consent').hidden = true; camera('stop'); if (afterConsent) afterConsent(); };
// Opening the Signals panel means "read my mouth and breath now". If the reader chose to read without the camera, they are asked again first.
let sensePending = null;
function sense() {
  cameraHeld = false; if (prefs.consent === 'camera') { camera('start', '&by=hand'); cameraLoop(); return Promise.resolve(true); }
  if (!sensePending) sensePending = new Promise((done) => askConsent(() => { sensePending = null; const yes = prefs.consent === 'camera'; if (yes) cameraLoop(); done(yes); }));
  return sensePending;
}
$('consent-link').onclick = () => askConsent(null);

$('records-link').onclick = async () => {
  const rows = [];
  for (const s of books) { const b = await (await api(`/api/books/${encodeURIComponent(s.id)}`)).json(); for (const c of b.chapters) if (c.done && c.stats) rows.push([new Date(c.at).toLocaleDateString(), s.name || plain(s.label) || b.title, c.n, c.stats.mouth, c.stats.hand, c.stats.breaths, Math.max(1, Math.round(c.stats.ms / 60000)), c.answeredUnread ? 'yes' : '']); }
  const body = $('records-body'); body.innerHTML = '';
  if (!rows.length) body.textContent = 'Nothing read yet.';
  else {
    const t = document.createElement('table'); const head = ['day', 'book', 'ch.', 'by mouth', 'by hand', 'breaths', 'min', 'answered unread'];
    t.innerHTML = `<tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr>`;
    for (const r of rows) { const tr = document.createElement('tr'); r.forEach((v) => { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); }); t.appendChild(tr); }
    body.appendChild(t);
  }
  $('records').hidden = false;
};
$('records-close').onclick = () => { $('records').hidden = true; };
$('records-clear').onclick = async () => { await api('/api/library', 'DELETE'); $('records').hidden = true; unpick(); };

// one button holds everything that is not "a new book": it opens a small menu and closes again after a choice
const more = $('more'), moreBtn = $('more-link');
const showMore = (on) => { more.hidden = !on; moreBtn.classList.toggle('open', on); moreBtn.setAttribute('aria-expanded', String(on)); };
moreBtn.onclick = (e) => { e.stopPropagation(); showMore(more.hidden); };
more.addEventListener('click', (e) => { if (e.target.closest('button, a') ) setTimeout(() => showMore(false), 0); }, true);
addEventListener('click', (e) => { if (!more.hidden && !more.contains(e.target)) showMore(false); });
function flash(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; setTimeout(() => { t.hidden = true; }, 6000); }
// Esc (or a click on the dimmed backdrop) closes a sheet that only shows something. Consent and permission need an answer, so they stay.
const closable = { records: 'records-close', new: 'new-close', setup: 'setup-close' };
function closeSheet() { for (const [id, btn] of Object.entries(closable)) { const el = $(id); if (el && !el.hidden) { const b = $(btn); if (b) b.click(); else el.hidden = true; return true; } } return false; }
addEventListener('keydown', (e) => { if (e.key !== 'Escape' || document.querySelector('.slash:not([hidden])')) return; if (!more.hidden) { showMore(false); e.preventDefault(); e.stopPropagation(); return; } if (!$('f-pop').hidden) { $('f-pop').hidden = true; e.preventDefault(); e.stopPropagation(); return; } if (!$('switch').hidden) { $('switch').hidden = true; e.preventDefault(); e.stopPropagation(); return; } if (!$('alerts').hidden) { $('alerts').hidden = true; e.preventDefault(); e.stopPropagation(); return; } if (closeSheet()) { e.preventDefault(); e.stopPropagation(); return; } if (!reader) unpick(); }, true);
for (const id of Object.keys(closable)) { const el = $(id); if (el) el.addEventListener('mousedown', (e) => { if (e.target === el) closeSheet(); }); }
$('shelf').addEventListener('click', (e) => { if (e.target.id === 'shelf' || e.target.id === 'row') unpick(); });
$('cover-veil').addEventListener('click', (e) => { if (e.target.id === 'cover-veil') unpick(); });

// ---------- style: themes and text size ----------
const THEMES = [['candle', 'Candlelight'], ['daylight', 'Daylight'], ['sepia', 'Sepia'], ['midnight', 'Midnight'], ['studio', 'Studio'], ['terminal', 'Terminal']];
function applyStyle() {
  // until the reader picks one, follow the system: Daylight in light mode, Candlelight in dark mode
  const theme = prefs.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'candle' : 'daylight');
  const root = document.documentElement; root.dataset.theme = theme; root.style.removeProperty('--fs');
  if (prefs.size) root.style.setProperty('--fs', `${parseFloat(getComputedStyle(root).getPropertyValue('--fs')) + Number(prefs.size)}px`);
  document.querySelectorAll('.swatch').forEach((e) => e.classList.toggle('on', e.dataset.theme === theme));
  // the app's title bar takes the page's colour; said again once the colour change has settled
  const frame = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.lectern;
  if (frame) for (const ms of [60, 500, 1200]) setTimeout(() => frame.postMessage({ bg: getComputedStyle(document.body).backgroundColor }), ms);
  $('text-size').value = prefs.size; $('text-size-v').textContent = prefs.size > 0 ? `+${prefs.size}` : String(prefs.size);
}
for (const [id, name] of THEMES) {
  const b = document.createElement('div'); b.className = 'swatch'; b.dataset.theme = id;       // each card previews itself with its own theme variables
  b.innerHTML = `<div class="mini">Aa 가<i></i><i></i><i></i></div><span>${name}</span>`;
  b.onclick = () => { prefs.theme = id; savePrefs(); applyStyle(); };
  $('style-grid').appendChild(b);
}
$('text-size').oninput = (e) => { prefs.size = Number(e.target.value); savePrefs(); applyStyle(); };
// the picker opens next to the button that asked for it (under the top bar on the shelf, above the bottom bar while reading)
document.querySelectorAll('[data-style]').forEach((a) => { a.onclick = (e) => {
  e.stopPropagation(); const p = $('styles'); p.hidden = !p.hidden; if (p.hidden) return;
  const r = (a.closest('#more') ? $('more-link') : a).getBoundingClientRect(), up = r.top > innerHeight / 2;      // from the menu, it opens under the menu's button
  p.style.right = `${Math.max(12, innerWidth - r.right)}px`; p.style.top = up ? 'auto' : `${r.bottom + 10}px`; p.style.bottom = up ? `${innerHeight - r.top + 10}px` : 'auto';
}; });
addEventListener('click', (e) => { if (!$('styles').hidden && !$('styles').contains(e.target)) $('styles').hidden = true; });
applyStyle();

// ---------- a new book, permission questions, errors ----------
$('new-cancel').onclick = () => { $('new').hidden = true; };
$('new-go').onclick = async () => {
  let r; try { r = await api('/api/books', 'POST', { cwd: $('new-cwd').value.trim(), prompt: $('new-prompt').value }); } catch { $('new-note').textContent = 'Quiet Lectern is not running, so the book could not be started.'; return; }
  if (!r.ok) { $('new-note').textContent = (await r.json().catch(() => ({}))).error || 'could not start'; return; }
  $('new').hidden = true; $('new-prompt').value = '';
};
let asking = null;
function ask(req) {
  asking = req; const b = books.find((x) => x.id === req.bookId);
  $('perm-what').textContent = `In "${b ? b.name || plain(b.label) || b.title : 'a book'}"${b && (b.name || b.label) && b.cwd ? ` (${b.title})` : ''}, Claude wants to use ${req.tool}.`;
  const text = JSON.stringify(req.input, null, 2) || ''; $('perm-input').textContent = text.length > 1500 ? text.slice(0, 1500) + '\n…' : text;
  $('perm').hidden = false;
}
const answer = async (allow) => { if (!asking) return; const id = asking.id; asking = null; $('perm').hidden = true; await api(`/api/permissions/${id}`, 'POST', { allow }); nextAsk(); };
const nextAsk = async () => { const list = await (await api('/api/permissions')).json(); if (list.length && !asking) ask(list[0]); };
$('perm-allow').onclick = () => answer(true); $('perm-deny').onclick = () => answer(false);
es.addEventListener('permission', (e) => { const req = JSON.parse(e.data); asks.set(req.id, req.bookId); alerts = askedAlert(alerts, req, Date.now()); saveAlerts(); drawAlerts2(); drawSwitch(); drawNextUp(); if (!asking) ask(req); });
es.addEventListener('permission-done', (e) => { asks.delete(JSON.parse(e.data).id); drawSwitch(); drawNextUp(); if (asking && asking.id === JSON.parse(e.data).id) { asking = null; $('perm').hidden = true; nextAsk(); } });
es.addEventListener('agent-error', (e) => { const t = $('toast'); t.textContent = `Could not continue the session: ${JSON.parse(e.data).message}`; t.hidden = false; setTimeout(() => { t.hidden = true; }, 9000); });
nextAsk();

$('files-link').onclick = () => toggleFiles();

// ---------- finder: choose where a new book works ----------
async function pickFolder(path) {
  const r = await api(`/api/fs?root=home&path=${encodeURIComponent(path || '')}`); const box = $('picker');
  if (!r.ok) { $('new-note').textContent = (await r.json()).error; return; }
  const d = await r.json(); $('new-cwd').value = d.path; $('new-note').textContent = ''; box.innerHTML = '';
  // breadcrumbs from the home folder down
  const crumbs = $('crumbs'); crumbs.innerHTML = ''; const parts = d.rel ? d.rel.split('/') : [];
  const crumb = (label, to, last) => { const a = document.createElement(last ? 'b' : 'a'); a.textContent = label; if (!last) a.onclick = () => pickFolder(to); crumbs.appendChild(a); if (!last) crumbs.append(' › '); };
  crumb('Home', state.home, !parts.length); let acc = state.home; parts.forEach((p, i) => { acc += '/' + p; crumb(p, acc, i === parts.length - 1); });
  for (const name of d.dirs) {
    const e = document.createElement('div'); e.className = 'frow dir'; e.innerHTML = '<span class="ico">▸</span><span class="nm"></span>'; e.querySelector('.nm').textContent = name;
    e.onclick = () => pickFolder(`${d.path}/${name}`); box.appendChild(e);
  }
  if (!d.dirs.length) { const n = document.createElement('div'); n.className = 'none'; n.textContent = 'No folders inside. The book will work here.'; box.appendChild(n); }
  document.querySelectorAll('#places .frow').forEach((e) => e.classList.toggle('sel', e.dataset.path === d.path));
}
function drawPlaces() {
  const nav = $('places'); nav.innerHTML = '';
  const head = (t) => { const h = document.createElement('h5'); h.textContent = t; nav.appendChild(h); };
  const place = (label, path, ico) => { const e = document.createElement('div'); e.className = 'frow dir'; e.dataset.path = path; e.title = path; e.innerHTML = `<span class="ico">${ico}</span><span class="nm"></span>`; e.querySelector('.nm').textContent = label; e.onclick = () => pickFolder(path); nav.appendChild(e); };
  head('Places'); place('Home', state.home, '⌂'); for (const n of ['Desktop', 'Documents', 'Downloads']) place(n, `${state.home}/${n}`, '▸');
  const seen = new Set(); const recent = books.filter((b) => b.cwd && !seen.has(b.cwd) && seen.add(b.cwd)).slice(0, 8);
  if (recent.length) { head('Where your books work'); for (const b of recent) place(b.title, b.cwd, '❧'); }
}
function openFinder(at) {
  $('new-note').textContent = state.canSend ? '' : 'The Claude Agent SDK is not available here, so a book cannot be started from this page.';
  $('new').hidden = false; drawPlaces(); pickFolder(at || prefs.folder || $('new-cwd').value || state.home); $('new-prompt').focus();
}
$('new-link').onclick = () => openFinder();
$('tree-new').onclick = () => { const b = reader && books.find((x) => x.id === reader.bookId); openFinder(b && b.cwd ? b.cwd : state.home); };
$('new-cwd').addEventListener('change', () => pickFolder($('new-cwd').value));
// Enter begins, Shift+Enter makes a new line (and Enter while composing Korean only finishes the syllable)
attachSlash($('new-prompt'), () => `cwd=${encodeURIComponent($('new-cwd').value.trim())}`);
$('new-prompt').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); $('new-go').click(); } e.stopPropagation(); });
$('new').addEventListener('click', (e) => { if (e.target.id === 'new') $('new').hidden = true; });

$('keys-link').onclick = (e) => { e.stopPropagation(); $('keys').hidden = !$('keys').hidden; };
addEventListener('click', (e) => { if (!$('keys').hidden && !$('keys').contains(e.target)) $('keys').hidden = true; });
// when the picked book changes state (a chapter arrives, a run fails), redraw its cover
let lastPickedSig = ''; es.addEventListener('library', () => { const b = books.find((x) => x.id === picked); const sig = b ? `${b.state}|${b.chapters}|${b.interrupted}` : ''; if (b && !reader && sig !== lastPickedSig) { lastPickedSig = sig; pick(picked); } });

$('group-link').onclick = () => { prefs.group = prefs.group === false; savePrefs(); drawShelf(); };

es.addEventListener('activity', (e) => { const a = JSON.parse(e.data); if (reader && reader.bookId === a.bookId) reader.activity(a); });

// ---------- setup: what is ready, and what a new reader still has to connect ----------
async function drawSetup() {
  const st = await (await api('/api/setup')).json(); const box = $('setup-rows'); box.innerHTML = '';
  const row = (ok, title, text) => { const r = document.createElement('div'); r.className = `srow ${ok ? 'ok' : 'todo'}`;
    r.innerHTML = '<i class="dot"></i><div class="what"><b></b><p></p><div class="act"></div></div>'; r.querySelector('b').textContent = title; r.querySelector('p').textContent = text; box.appendChild(r); return r.querySelector('.act'); };
  const btn = (label, fn, primary) => { const b = document.createElement('button'); b.textContent = label; if (primary) b.className = 'primary'; b.onclick = async () => { b.disabled = true; await fn(); drawSetup(); }; return b; };

  // 1. reading with the camera
  if (!st.sdk) row(false, 'Read with your mouth', 'The camera SDK is not available on this machine (it needs macOS on Apple Silicon). Everything else works, with the space bar.');
  else if (st.key) row(true, 'Read with your mouth', 'A Presage key is in place. The camera turns on only after you agree, when you open a book.');
  else {
    const act = row(false, 'Read with your mouth', 'Paste a Presage API key (free at physiology.presagetech.com). It is saved in the .env file of this folder, on this Mac only. Without it, the space bar does the same job.');
    const input = document.createElement('input'); input.type = 'password'; input.placeholder = 'Presage API key'; input.autocomplete = 'off'; input.spellcheck = false;
    const note = document.createElement('span'); note.className = 'note';
    act.append(input, btn('Save', async () => { const r = await api('/api/setup/key', 'POST', { key: input.value }); if (!r.ok) { note.textContent = (await r.json()).error; throw 0; } state.hasKey = true; }, true), note);
    input.addEventListener('keydown', (e) => e.stopPropagation());
  }
  // 2. sessions as books
  const act2 = row(st.hooks, 'Your Claude Code sessions as books',
    st.hooks ? `Connected: four hooks in ${st.settings} tell Quiet Lectern when a session starts, is asked something, answers, and ends.`
      : `Adds four hooks to ${st.settings} (a backup copy is made first). Each has a 2 second limit and never blocks a session. Sessions started from here appear either way.`);
  act2.append(st.hooks ? btn('Disconnect', () => api('/api/setup/hooks', 'POST', { install: false })) : btn('Connect', () => api('/api/setup/hooks', 'POST', { install: true }), true));
  // 3. working from the page
  row(st.canSend, 'Start and continue sessions from here', st.canSend ? 'Ready. It uses the Claude Code login and permission settings of this Mac.' : 'The Claude Agent SDK did not load. Run `npm install` again. Until then a reply is copied for you to paste into a terminal.');
  // 4. like an app
  const act4 = row(st.autostart, 'Start at login', st.autostart ? 'Installed: Quiet Lectern starts when you log in and restarts if it stops.' : 'To have it always there, run this once in the Quiet Lectern folder (it shows what it will do first):');
  if (!st.autostart) { const c = document.createElement('code'); c.textContent = 'npm run service:install -- --yes'; act4.appendChild(c); }
  state.canSend = st.canSend;
}
$('setup-link').onclick = () => { $('setup').hidden = false; drawSetup(); };
$('setup-close').onclick = () => { $('setup').hidden = true; prefs.setupSeen = true; savePrefs(); };
$('setup').addEventListener('click', (e) => { if (e.target.id === 'setup') $('setup-close').click(); });
// a first visit opens it once, so a fresh install explains itself
if (!prefs.setupSeen) api('/api/setup').then((r) => r.json()).then((st) => { if ((!st.key && st.sdk) || !st.hooks) { $('setup').hidden = false; drawSetup(); } else { prefs.setupSeen = true; savePrefs(); } });

// ---------- live signals: what the SDK is reading, shown as it happens ----------
const signals = mountSignals(es, { onSense: sense, onStop: () => { cameraHeld = true; clearInterval(keepAlive); camera('stop', '&all=1'); if (reader) reader.camera({ state: 'off' }); }, isPaused: () => !!reader && reader.paused() });
const syncColumn = () => $('reader').classList.toggle('no-tree', $('reader').classList.contains('files-off') && !$('reader').classList.contains('with-signals'));
$('signals-link').onclick = () => { signals.toggle(); $('reader').classList.toggle('with-signals', signals.isOpen()); syncColumn(); if (reader) reader.relayout(); };
// The left column's edge can be dragged: a wider column gives a bigger camera picture and taller traces. Kept for next time; a double-click puts it back.
{ const grip = $('tree-grip'), r = $('reader');
  const size = (w) => { if (!w) { r.classList.remove('sized', 'wide-tree'); r.style.removeProperty('--tree-user'); return 0; }
    w = Math.round(Math.max(220, Math.min(w, innerWidth * 0.55, 820))); r.style.setProperty('--tree-user', `${w}px`); r.classList.add('sized'); r.classList.toggle('wide-tree', w >= 420); return w; };
  const keep = (w) => { prefs.treeW = size(w); savePrefs(); if (reader) reader.relayout(); };
  size(prefs.treeW);
  grip.onpointerdown = (e) => { e.preventDefault(); grip.setPointerCapture(e.pointerId); grip.classList.add('drag'); };
  grip.onpointermove = (e) => { if (grip.classList.contains('drag')) { size(e.clientX); if (reader) reader.relayout(); } };
  grip.onpointerup = grip.onpointercancel = (e) => { if (grip.classList.contains('drag')) { grip.classList.remove('drag'); keep(e.clientX); } };
  grip.ondblclick = () => keep(0); }
// find in the folder of the open book, as in an editor: Cmd+Shift+F (Cmd+P opens the same box)
addEventListener('keydown', (e) => { if (!reader || !files || !(e.metaKey || e.ctrlKey) || e.altKey) return; const k = e.key.toLowerCase(); if ((k === 'f' && e.shiftKey) || (k === 'p' && !e.shiftKey)) { e.preventDefault(); e.stopPropagation(); files.search(); prefs.tree = true; savePrefs(); } }, true);
addEventListener('keydown', (e) => { if (reader && (e.key === 's' || e.key === 'S') && !e.metaKey && !e.ctrlKey && !/TEXTAREA|INPUT|SELECT/.test((e.target && e.target.tagName) || '')) { e.preventDefault(); $('signals-link').onclick(); } });

// ---------- shelf view: how recent, and which folder ----------
document.querySelectorAll('#f-time button').forEach((b) => { b.onclick = () => { prefs.hours = Number(b.dataset.h); savePrefs(); drawShelf(); }; });
// the line under the title opens the choice of which books stand; choosing keeps it open, a click elsewhere closes it
$('f-chip').onclick = (e) => { e.stopPropagation(); $('f-pop').hidden = !$('f-pop').hidden; };
$('f-clear').onclick = () => { prefs.hours = 0; prefs.folder = ''; savePrefs(); drawShelf(); };
addEventListener('click', (e) => { if (!$('f-pop').hidden && !$('f-pop').contains(e.target)) $('f-pop').hidden = true; });

// ---------- alerts: macOS says when a session finishes, unless that book is the one open in front of you ----------
let settings = { notify: true };
// In Quiet Lectern.app the notices come from the app itself, which macOS has to allow. When it does not, the button says so and leads to the setting.
const appBridge = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.lectern; let macAllows = true;
const drawAlerts = () => {
  const blocked = appBridge && settings.notify && !macAllows;
  $('notify-v').textContent = blocked ? 'allow in macOS' : settings.notify ? 'on' : 'off';
  $('notify-link').classList.toggle('warn', !!blocked);
  $('notify-link').title = blocked ? 'macOS is not letting Quiet Lectern show notifications. Click to open System Settings > Notifications > Quiet Lectern and switch them on.' : 'Quiet Lectern.app shows a notification when a session finishes or asks permission (only while the app is open)';
};
addEventListener('lectern-notify', (e) => { macAllows = !!e.detail; drawAlerts(); });
if (appBridge) appBridge.postMessage({ notifyStatus: true });
api('/api/settings').then((r) => r.json()).then((j) => { settings = j; drawAlerts(); });
$('notify-link').onclick = async () => { if (appBridge && settings.notify && !macAllows) return appBridge.postMessage({ notifySettings: true }); settings = await (await api('/api/settings', 'POST', { notify: !settings.notify })).json(); drawAlerts(); };
const tellFocus = () => api('/api/focus', 'POST', { book: reader && document.visibilityState === 'visible' && document.hasFocus() ? reader.bookId : null }).catch(() => {});
setInterval(tellFocus, 20000); addEventListener('visibilitychange', tellFocus); addEventListener('focus', tellFocus); addEventListener('blur', tellFocus);
// the Books list in the reading bar follows the shelf
// ---------- alerts, kept ----------
// Every answer that finished, every permission question and every interrupted request leaves one line here, newest first,
// until its book is opened. Kept on this Mac in the page's own storage; nothing is sent anywhere.
let alerts = []; try { alerts = JSON.parse(localStorage.getItem('lectern-alerts')) || []; } catch { alerts = []; }
function saveAlerts() { try { localStorage.setItem('lectern-alerts', JSON.stringify(alerts)); } catch { /* storage is full or off: the list still works until the page closes */ } }
const KIND = { chapter: 'answer ready', ask: 'asks permission', cut: 'interrupted' };
function drawAlerts2() {
  const n = unseen(alerts); for (const id of ['alerts-n', 'bell-n']) { $(id).hidden = !n; $(id).textContent = n; }
  const box = $('alerts'); if (box.hidden) return; box.textContent = '';
  const head = document.createElement('header'); const h = document.createElement('h6'); h.textContent = alerts.length ? 'Alerts' : 'No alerts yet'; head.appendChild(h);
  if (alerts.length) { const clear = document.createElement('a'); clear.textContent = 'clear'; clear.onclick = (e) => { e.stopPropagation(); alerts = alerts.map((a) => ({ ...a, seen: true, hidden: true })); saveAlerts(); drawAlerts2(); }; head.appendChild(clear); }
  box.appendChild(head);
  const shown = alerts.filter((a) => !a.hidden);
  if (alerts.length && !shown.length) { const d = document.createElement('div'); d.className = 'none'; d.textContent = 'Nothing new since you cleared the list.'; box.appendChild(d); }
  for (const a of shown) { const b = books.find((x) => x.id === a.book); if (!b) continue;
    const row = bookRow({ book: b, turn: a.seen ? 'done' : a.kind === 'ask' ? 'ask' : 'read', what: KIND[a.kind], at: a.at }); box.appendChild(row); }
}
function placeAlerts(anchor) {                    // the same list opens under the shelf's bell and above the reading bar's button
  const box = $('alerts'), r = anchor.getBoundingClientRect(), up = r.top > innerHeight / 2;
  box.style.left = `${Math.max(12, Math.min(r.left, innerWidth - 432))}px`; box.style.top = up ? 'auto' : `${r.bottom + 10}px`; box.style.bottom = up ? `${innerHeight - r.top + 10}px` : 'auto';
}
for (const id of ['alerts-link', 'bell-link']) $(id).onclick = (e) => { e.stopPropagation(); const box = $('alerts'); box.hidden = !box.hidden; if (!box.hidden) { placeAlerts(e.currentTarget); drawAlerts2(); } };
addEventListener('click', (e) => { if (!$('alerts').hidden && !$('alerts').contains(e.target)) $('alerts').hidden = true; });
$('prev-link').onclick = () => goBack();
const refreshAlerts = () => { alerts = syncAlerts(alerts, books); saveAlerts(); drawAlerts2(); };
api('/api/library').then((r) => r.json()).then((l) => { if (!books.length) books = l; refreshAlerts(); }).catch(() => {});
es.addEventListener('library', () => setTimeout(() => { drawSwitch(); drawNextUp(); drawPrev(); refreshAlerts(); }, 0));
