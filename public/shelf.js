// The shelf. Each session is a book, seen only by its spine: faded while the AI is still writing,
// pulled forward when it holds a chapter you have not read, flush when read. No previews, no counts, no alerts.
// Books that work in the same folder stand together above a small plaque with the folder's name,
// and each spine carries the start of the reader's own first prompt, so sessions can be told apart.
const PALETTE = [['#b8522f', '#fff3e6'], ['#2b3a35', '#d7dccf'], ['#d8d1c0', '#2a251d'], ['#3a2f45', '#e2d9ea'], ['#8a6b2f', '#fff1cf'],
  ['#1f2a3a', '#cfd8e6'], ['#e9e3d3', '#3a342a'], ['#5a2a2a', '#f0d9d2'], ['#445a3a', '#e6eed8'], ['#26221e', '#d9d2c3']];
function hash(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }
export const colorsOf = (id) => PALETTE[hash(id) % PALETTE.length];

// A book goes to the back room when its session has ended, nothing in it is unread, and it has been quiet for half a day.
export const isOld = (b) => b.state === 'ended' && b.unread === 0 && Date.now() - (b.updatedAt || 0) > 12 * 3600 * 1000;

const made = new Map();           // book id -> element, kept across redraws so the spines do not jump
function spine(b, { onPick, onOpen }) {
  let e = made.get(b.id);
  if (!e) {
    e = document.createElement('div'); e.className = 'book'; e.dataset.id = b.id; e.tabIndex = 0; made.set(b.id, e);
    const [c, t] = colorsOf(b.id); e.style.setProperty('--c', c); e.style.setProperty('--t', t);
    const h0 = hash(b.id + 'style'); e.classList.add(h0 % 3 === 0 ? 'labelled' : 'stamped');
    e.innerHTML = `<div class="spine"><i class="band a"></i><span class="label"></span><i class="orn">${['❦', '✢', '❧', '✥', '⁂'][h0 % 5]}</i><i class="band b"></i></div><div class="quill"></div>`;
    e.onclick = () => (e.classList.contains('picked') ? onOpen(b.id) : onPick(b.id));
    e.onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); e.classList.contains('picked') ? onOpen(b.id) : onPick(b.id); } };
  }
  return e;
}

// Which books stand on the shelf: worked on within the last `hours` (0 = any time), and in `folder` ('' = every folder).
// A book that is being written right now always shows.
export function visible(all, { hours = 0, folder = '' } = {}, now = Date.now()) {
  return all.filter((b) => (!folder || b.cwd === folder) && (!hours || b.state === 'writing' || now - (b.updatedAt || 0) <= hours * 3600 * 1000));
}

export function renderShelf(row, all, { picked, onPick, onOpen, showOld = false, grouped = true, onNew = null, emptyText = '', home = '' }) {
  const shortPath = (p) => { const t = home && p.startsWith(home) ? '~' + p.slice(home.length) : p; return t.length > 44 ? '…' + t.slice(-43) : t; };
  const books = showOld ? all : all.filter((b) => !isOld(b) || b.id === picked);
  // groups: one per folder (in order of latest activity), or a single run when grouping is off
  const groups = [];
  for (const b of books) {
    const key = grouped ? (b.cwd || `:${b.kind}`) : ':all';
    let g = groups.find((x) => x.key === key); if (!g) { g = { key, cwd: b.cwd, name: b.cwd ? b.title : b.kind === 'loose' ? 'Loose pages' : 'No folder', books: [] }; groups.push(g); }
    g.books.push(b);
  }
  const frag = document.createDocumentFragment(); const alive = new Set();
  if (!books.length) { const d = document.createElement('div'); d.className = 'empty'; d.textContent = emptyText || 'The shelf is empty. Start a new book.'; frag.appendChild(d); }
  for (const g of groups) {
    const box = document.createElement('div'); box.className = 'group'; const run = document.createElement('div'); run.className = 'books'; box.appendChild(run);
    for (const b of g.books) {
      const e = spine(b, { onPick, onOpen }); alive.add(b.id);
      // in a folder group the plaque names the folder, so the spine can say what the session is about
      e.querySelector('.label').textContent = b.name || b.label || b.title;
      const mins = Math.round((Date.now() - (b.updatedAt || 0)) / 60000); const when = mins < 2 ? 'active just now' : mins < 60 ? `active ${mins} min ago` : mins < 1440 ? `active ${Math.round(mins / 60)} h ago` : `active ${Math.round(mins / 1440)} d ago`;
      e.removeAttribute('title'); e.dataset.tip = JSON.stringify({ what: b.name || b.label || b.title, where: b.cwd ? shortPath(b.cwd) : '', meta: `${b.chapters} chapter${b.chapters === 1 ? '' : 's'}${b.unread ? `, ${b.unread} to read` : ''} · ${b.state === 'writing' ? 'being written now' : when}` });
      e.style.width = `${44 + (hash(b.id) % 4) * 7 + Math.min(b.chapters, 14) * 2}px`; e.style.height = `${236 + (hash(b.id + 'h') % 5) * 13}px`;
      e.classList.toggle('writing', b.state === 'writing'); e.classList.toggle('unread', b.unread > 0 && b.state !== 'writing');
      e.classList.toggle('ended', b.state === 'ended'); e.classList.toggle('stalled', !!b.interrupted); e.classList.toggle('picked', picked === b.id);
      run.appendChild(e);
    }
    if (grouped) {
      const p = document.createElement('div'); p.className = 'plaque'; p.title = g.cwd || '';
      const name = document.createElement('span'); name.textContent = g.name; p.appendChild(name);
      if (g.cwd && onNew) { const add = document.createElement('a'); add.textContent = '＋'; add.title = 'a new book in this folder'; add.onclick = (ev) => { ev.stopPropagation(); onNew(g.cwd); }; p.appendChild(add); }
      box.appendChild(p);
    }
    frag.appendChild(box);
  }
  if (onNew) {                                  // a small lit alcove at the end: the way in to a new session
    const box = document.createElement('div'); box.className = 'group'; const run = document.createElement('div'); run.className = 'books';
    const e = document.createElement('div'); e.className = 'book blank'; e.tabIndex = 0; e.setAttribute('aria-label', 'a new book');
    e.dataset.tip = JSON.stringify({ what: 'A new book', where: 'start a Claude Code session here', meta: 'click to choose the folder and say what it should do' });
    e.innerHTML = '<div class="nook"><i class="arch"></i><i class="glow"></i><i class="steps"></i><span class="plaque">new book</span></div>';
    e.style.width = '92px'; e.style.height = '286px'; e.onclick = () => onNew(); e.onkeydown = (ev) => { if (ev.key === 'Enter') onNew(); };
    run.appendChild(e); box.appendChild(run); if (grouped) { const p = document.createElement('div'); p.className = 'plaque ghost'; p.innerHTML = '&nbsp;'; box.appendChild(p); }
    frag.appendChild(box);
  }
  for (const id of [...made.keys()]) if (!alive.has(id)) made.delete(id);
  row.replaceChildren(frag);
  [...row.querySelectorAll('.book')].forEach((e, i) => e.style.setProperty('--i', i));
  if (!row._arrived) { row._arrived = true; row.classList.add('arriving'); setTimeout(() => row.classList.remove('arriving'), 700 + row.querySelectorAll('.book').length * 55); }
  fan(row);
}

// Books stand packed together. As the pointer comes near, the ones around it lean out and rise, one after another,
// like running a finger along a shelf; the nearest one says what it is.
function fan(row) {
  if (row._fan) return; row._fan = true;
  const tip = document.getElementById('spine-tip');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let raf = 0, last = null;
  const settle = () => { row.querySelectorAll('.book').forEach((e) => { e.style.setProperty('--near', 0); }); if (tip) tip.hidden = true; };
  const move = () => {
    raf = 0; if (!last) return; let best = null;
    const rowBox = row.getBoundingClientRect();
    row.querySelectorAll('.book').forEach((e) => {
      // layout position (untouched by the transform), so the motion cannot chase itself
      let x = e.offsetWidth / 2, n = e; while (n && n !== row) { x += n.offsetLeft; n = n.offsetParent; }
      const cx = rowBox.left + x - row.scrollLeft, d = last.x - cx, near = Math.max(0, 1 - Math.abs(d) / 190);
      e.style.setProperty('--near', calm ? 0 : near.toFixed(3)); e.style.setProperty('--side', d > 0 ? 1 : -1);
      if (near > 0.55 && (!best || near > best.near)) best = { e, near, cx };          // the alcove speaks for itself too, not for its neighbour
    });
    if (!tip) return;
    if (!best || document.querySelector('#cover-veil:not([hidden])')) { tip.hidden = true; return; }
    const t = JSON.parse(best.e.dataset.tip || '{}'); tip.innerHTML = '<b></b><i></i><span></span>';
    tip.children[0].textContent = t.what || ''; tip.children[1].textContent = t.where || ''; tip.children[2].textContent = t.meta || '';
    tip.hidden = false; const top = best.e.getBoundingClientRect().top;
    tip.style.left = `${Math.max(150, Math.min(innerWidth - 150, best.cx))}px`; tip.style.top = `${Math.max(70, top - 18)}px`;
  };
  row.addEventListener('mousemove', (ev) => { last = { x: ev.clientX }; if (!raf) raf = requestAnimationFrame(move); });
  row.addEventListener('mouseleave', () => { last = null; settle(); });
  row.addEventListener('scroll', settle, { passive: true });
}
