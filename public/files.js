// Files, laid out like an editor: a tree on the left, the open file in the middle, the book on the right.
// Read-only and confined to the folder of the open book. Markdown is typeset in the reading style,
// code and text are shown as they are, CSV becomes a table, pictures and PDF files are displayed.
// HTML is shown as source and never run.
import { marked } from '/vendor/marked.js';
import DOMPurify from '/vendor/purify.js';
import hljs from '/vendor/hljs.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const ago = (ms) => { const s = (Date.now() - ms) / 1000; return s < 90 ? 'now' : s < 3600 ? `${Math.round(s / 60)}m` : s < 86400 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86400)}d`; };
const kindOfPath = (p) => (/\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(p) ? 'image' : /\.pdf$/i.test(p) ? 'pdf' : 'text');
const ICON = { dir: '▸', open: '▾', image: '◐', text: '¶', pdf: '▤', other: '·' };

export function mountFiles(book, { onLayout = () => {}, onReadAsBook = null } = {}) {
  const reader = $('reader'), tree = $('tree-body'), tabsEl = $('tabs'), view = $('viewer-body');
  const q = (path, extra = '') => `/api/fs${extra}?book=${encodeURIComponent(book.id)}&path=${encodeURIComponent(path)}`;
  const open = new Set(['']);                 // expanded folders, by relative path
  let tabs = [], current = null;
  $('tree-title').textContent = book.cwd ? book.title : 'Home';

  // ---------- tree ----------
  function row(name, kind, depth, onClick, note) {
    const r = el('div', `frow ${kind}${onClick ? '' : ' off'}`); r.style.paddingLeft = `${8 + depth * 14}px`;
    r.appendChild(el('span', 'ico', ICON[kind] || '·')); r.appendChild(el('span', 'nm', name)); if (note) r.appendChild(el('span', 'nt', note));
    if (onClick) r.onclick = onClick; return r;
  }
  async function branch(rel, depth, into) {
    const r = await fetch(q(rel)); if (!r.ok) { into.appendChild(el('div', 'none', (await r.json()).error)); return; }
    const d = await r.json();
    for (const name of d.dirs) {
      const p = rel ? `${rel}/${name}` : name, isOpen = open.has(p);
      into.appendChild(row(name, isOpen ? 'open' : 'dir', depth, () => { isOpen ? open.delete(p) : open.add(p); draw(); }));
      if (isOpen) await branch(p, depth + 1, into);
    }
    for (const f of d.files) {
      const p = rel ? `${rel}/${f.name}` : f.name;
      const r2 = row(f.name, f.kind, depth, f.kind === 'other' ? null : () => show(p)); r2.dataset.path = p; if (p === current) r2.classList.add('sel'); into.appendChild(r2);
    }
    if (!d.dirs.length && !d.files.length) into.appendChild(el('div', 'none', 'empty'));
  }
  let drawing = 0;
  async function draw() {
    const mine = ++drawing; const box = document.createDocumentFragment();
    const rr = await fetch(`/api/fs/recent?book=${encodeURIComponent(book.id)}`); const recent = rr.ok ? await rr.json() : [];
    if (recent.length) {                       // what this session produced, newest first
      box.appendChild(el('h5', '', 'Changed in this book'));
      for (const f of recent.slice(0, 12)) { const r = row(f.name, f.kind, 0, f.kind === 'other' ? null : () => show(f.path), ago(f.mtime)); r.title = f.path; box.appendChild(r); }
    }
    box.appendChild(el('h5', '', 'Folder')); await branch('', 0, box);
    if (mine !== drawing) return; const top = tree.scrollTop; tree.innerHTML = ''; tree.appendChild(box); tree.scrollTop = top;
  }

  // ---------- open file ----------
  function drawTabs() {
    tabsEl.innerHTML = '';
    for (const p of tabs) {
      const t = el('div', `tab${p === current ? ' on' : ''}`); t.title = p; t.appendChild(el('span', '', p.split('/').pop()));
      const x = el('span', 'x', '×'); x.onclick = (e) => { e.stopPropagation(); closeTab(p); }; t.appendChild(x); t.onclick = () => show(p); tabsEl.appendChild(t);
    }
  }
  function closeTab(p) {
    tabs = tabs.filter((t) => t !== p);
    if (current === p) { current = null; if (tabs.length) return show(tabs[tabs.length - 1]); reader.classList.add('no-file'); view.innerHTML = ''; onLayout(); }
    drawTabs(); tree.querySelectorAll('.sel').forEach((e) => e.classList.remove('sel'));
  }
  async function show(path, at = null) {
    const wasClosed = reader.classList.contains('no-file');
    current = path; if (!tabs.includes(path)) { tabs.push(path); if (tabs.length > 7) tabs.shift(); }
    reader.classList.remove('no-file'); drawTabs(); if (wasClosed) onLayout();
    tree.querySelectorAll('.frow').forEach((e) => e.classList.toggle('sel', e.dataset.path === path));
    view.innerHTML = ''; view.scrollTop = 0; view.appendChild(el('div', 'where', path));
    const kind = kindOfPath(path);
    if (kind === 'image') { const img = el('img', 'shot'); img.src = q(path, '/raw'); img.alt = path; view.appendChild(img); return; }
    if (kind === 'pdf') { const f = el('iframe', 'pdf'); f.src = q(path, '/raw'); f.title = path; view.appendChild(f); return; }
    const r = await fetch(q(path, '/text')); const j = await r.json(); if (current !== path) return;
    if (!r.ok) { view.appendChild(el('div', 'none', j.error)); return; }
    if (j.ext === 'md' || j.ext === 'markdown' || j.ext === 'txt') {
      if (onReadAsBook) { const a = el('a', 'asbook', 'read this as a chapter, pulled in by mouth'); a.onclick = async () => { a.textContent = await onReadAsBook(j.text); a.onclick = null; }; view.appendChild(a); }
    }
    if (j.ext === 'md' || j.ext === 'markdown') {
      const d = el('div', 'prose'); d.innerHTML = DOMPurify.sanitize(marked.parse(j.text), { FORBID_TAGS: ['style', 'form', 'input', 'button', 'iframe', 'img'], FORBID_ATTR: ['style'] }); view.appendChild(d);
      d.querySelectorAll('pre code').forEach((c) => { try { hljs.highlightElement(c); } catch { /* plain */ } });
    } else if ((j.ext === 'csv' || j.ext === 'tsv') && j.text.length < 400000) {
      const lines = j.text.trim().split('\n'); const t = el('table', 'grid');
      lines.slice(0, 201).forEach((l, i) => { const tr = el('tr'); l.split(j.ext === 'tsv' ? '\t' : ',').forEach((c) => tr.appendChild(el(i ? 'td' : 'th', '', c.replace(/^"|"$/g, '')))); t.appendChild(tr); });
      view.appendChild(t); if (lines.length > 201) view.appendChild(el('div', 'none', 'First 200 rows shown.'));
    } else {
      let text = j.text; if (j.ext === 'json') { try { text = JSON.stringify(JSON.parse(text), null, 2); } catch { /* show as is */ } }
      const pre = el('pre', 'src'), code = el('code', '', text); pre.appendChild(code); view.appendChild(pre);
      if (text.length < 300000) {              // color the code by its grammar
        const lang = { mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', tsx: 'typescript', yml: 'yaml', h: 'c', hpp: 'cpp', cc: 'cpp', mm: 'objectivec', m: 'objectivec', zsh: 'bash', sh: 'bash', htm: 'html', ino: 'cpp', jsonl: 'json', plist: 'xml', txt: 'plaintext', log: 'plaintext' }[j.ext] || j.ext;
        if (hljs.getLanguage(lang)) code.className = `language-${lang}`;
        try { hljs.highlightElement(code); } catch { /* leave it plain */ }
      }
    }
    if (at && current === path) reveal(at);
  }

  // ---------- find in this folder ----------
  // Bring a found line into view and mark it. In source the line is found by counting; elsewhere (rendered
  // markdown, a table, reformatted JSON) the words themselves are looked for.
  function reveal({ line, q }) {
    view.querySelectorAll('.hitline').forEach((e) => e.remove());
    const walker = document.createTreeWalker(view, NodeFilter.SHOW_TEXT); const range = document.createRange(); let found = false;
    const code = view.querySelector('pre.src code');
    if (code && line && !current.endsWith('.json')) {       // JSON is shown reformatted, so its line numbers are not the file's
      const w = document.createTreeWalker(code, NodeFilter.SHOW_TEXT); let left = line - 1, n;
      while ((n = w.nextNode())) { let i = -1; const t = n.nodeValue;
        if (left === 0) { range.setStart(n, 0); range.setEnd(n, Math.min(1, t.length)); found = true; break; }
        while (left > 0 && (i = t.indexOf('\n', i + 1)) >= 0) left--;
        if (left === 0) { if (i + 1 < t.length) { range.setStart(n, i + 1); range.setEnd(n, i + 2); found = true; break; } } }
    }
    if (!found && q) { let n; const low = q.toLowerCase(); while ((n = walker.nextNode())) { const i = n.nodeValue.toLowerCase().indexOf(low); if (i >= 0 && !n.parentElement.closest('.where')) { range.setStart(n, i); range.setEnd(n, i + q.length); found = true; break; } } }
    if (!found) return;
    const r = range.getBoundingClientRect(), box = view.getBoundingClientRect(); if (!r.height) return;
    const bar = el('div', 'hitline'); bar.style.top = `${r.top - box.top + view.scrollTop - 2}px`; bar.style.height = `${r.height + 4}px`; view.appendChild(bar);
    view.scrollTop = Math.max(0, r.top - box.top + view.scrollTop - view.clientHeight * 0.35);
  }
  const searchBox = $('tree-search'), qIn = $('tree-q'), qN = $('tree-q-n'); let searching = 0, qTimer = 0, sel = -1;
  const mark = (text, q) => { const span = el('span', 'nm'); const i = text.toLowerCase().indexOf(q.toLowerCase()); if (i < 0) { span.textContent = text; return span; }
    span.append(text.slice(0, i)); span.appendChild(el('mark', '', text.slice(i, i + q.length))); span.append(text.slice(i + q.length)); return span; };
  const pickRow = (i) => { const rows = [...tree.querySelectorAll('.frow.hit')]; if (!rows.length) return; sel = (i + rows.length) % rows.length; rows.forEach((r, n) => r.classList.toggle('sel', n === sel)); rows[sel].scrollIntoView({ block: 'nearest' }); };
  async function runSearch() {
    const q = qIn.value.trim(), mine = ++searching; if (q.length < 2) { qN.textContent = ''; sel = -1; return draw(); }
    const r = await fetch(`/api/fs/search?book=${encodeURIComponent(book.id)}&q=${encodeURIComponent(q)}`); if (mine !== searching) return;
    const box = document.createDocumentFragment();
    if (!r.ok) { box.appendChild(el('div', 'none', r.status === 404 ? 'Search needs Quiet Lectern to be started again once.' : 'The folder could not be searched.')); qN.textContent = ''; }
    else {
      const d = await r.json(); if (mine !== searching) return; const hit = (rowEl, go) => { rowEl.classList.add('hit'); rowEl.onclick = go; return rowEl; };
      qN.textContent = d.hits.length || d.names.length ? `${d.hits.length}${d.truncated ? '+' : ''}` : '';
      if (d.names.length) { box.appendChild(el('h5', '', 'Files'));
        for (const p of d.names) { const rw = el('div', 'frow'); rw.title = p; rw.appendChild(el('span', 'ico', '▫')); rw.appendChild(mark(p.split('/').pop(), q)); const dir = p.split('/').slice(0, -1).join('/'); if (dir) rw.appendChild(el('span', 'nt', dir)); box.appendChild(hit(rw, () => show(p))); } }
      let last = '';
      for (const h of d.hits) {
        if (h.path !== last) { last = h.path; const head = el('h5', 'hfile', h.path.split('/').pop()); head.title = h.path; const dir = h.path.split('/').slice(0, -1).join('/'); if (dir) head.appendChild(el('span', '', dir)); box.appendChild(head); }
        const rw = el('div', 'frow line'); rw.title = `${h.path}:${h.line}`; rw.appendChild(el('span', 'ln', String(h.line))); rw.appendChild(mark(h.text, q)); box.appendChild(hit(rw, () => show(h.path, { line: h.line, q })));
      }
      if (!d.names.length && !d.hits.length) box.appendChild(el('div', 'none', 'Nothing found.'));
      if (d.truncated) box.appendChild(el('div', 'none', 'More was found than is shown. Add a word to narrow it.'));
    }
    ++drawing; tree.innerHTML = ''; tree.appendChild(box); tree.scrollTop = 0; sel = -1;
  }
  const search = (on = true) => {
    if (on) { showTree(true); searchBox.hidden = false; qIn.focus(); qIn.select(); if (qIn.value.trim().length >= 2) runSearch(); }
    else { searchBox.hidden = true; qIn.value = ''; qN.textContent = ''; ++searching; draw(); }
  };
  qIn.oninput = () => { clearTimeout(qTimer); qTimer = setTimeout(runSearch, 180); };
  qIn.onkeydown = (e) => { e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); search(false); qIn.blur(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); pickRow(sel + 1); } else if (e.key === 'ArrowUp') { e.preventDefault(); pickRow(sel - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); const rows = [...tree.querySelectorAll('.frow.hit')]; if (rows.length) rows[Math.max(0, sel)].click(); } };
  $('tree-find').onclick = () => search(searchBox.hidden);

  // the left column holds the files and, below them, the live signals. Each can be shown without the other;
  // the column itself goes away only when both are off.
  const showTree = (on) => { reader.classList.toggle('files-off', !on); reader.classList.toggle('no-tree', reader.classList.contains('files-off') && !reader.classList.contains('with-signals')); if (on) draw(); onLayout(); };
  $('tree-refresh').onclick = draw;
  reader.classList.add('no-file'); tabsEl.innerHTML = ''; view.innerHTML = '';
  return {
    treeOpen: () => !reader.classList.contains('files-off'),
    toggleTree: () => showTree(reader.classList.contains('files-off')),
    showTree, open: show, search, refresh: () => { if (!reader.classList.contains('files-off') && searchBox.hidden) draw(); },
    fileOpen: () => !reader.classList.contains('no-file'),
    closeFile: () => { if (current) closeTab(current); },
    close: () => { searchBox.hidden = true; qIn.value = ''; qIn.oninput = null; qIn.onkeydown = null; ++searching; tabs = []; current = null; reader.classList.add('no-file'); tree.innerHTML = ''; view.innerHTML = ''; tabsEl.innerHTML = ''; },
  };
}
