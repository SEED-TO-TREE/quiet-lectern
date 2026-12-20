// The reading page. Chapters are typeset like a book; the Pacer decides what appears, and it only
// advances when the mouth moves (camera) or the space bar is held (hand).
import { typeset, BOLD } from '/core/typeset.js';
import hljs from '/vendor/hljs.js';
import { MouthDetector } from '/core/mouth.js';
import { BreathCounter } from '/core/breath.js';
import { Pacer } from '/core/pacer.js';
import { attachSlash } from '/slashmenu.js';
import { withImages, dictated } from '/core/slash.js';
import { marked } from '/vendor/marked.js';
import DOMPurify from '/vendor/purify.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const parse = (md) => marked.lexer(md);
const clean = (html) => DOMPurify.sanitize(html, { FORBID_TAGS: ['style', 'form', 'input', 'button', 'iframe'], FORBID_ATTR: ['style'] });

export function openReader(book, { prefs, canSend = false, onPrefs, onProgress, onFinished, onReply, onBack, onFiles = null, onOpenFile = null, onRetry = null, onStop = null, onUnqueue = null, onNext = null }) {
  const page = $('page'), wrap = $('wrap'), lamp = $('lamp'), note = $('camera-note'), cv = $('breath');
  page.innerHTML = ''; wrap.scrollTop = 0;
  { const first = String(book.cover || '').split('\n')[0].trim(); const name = book.name ? book.name : first && !first.startsWith('<') ? (first.length > 60 ? first.slice(0, 59) + '…' : first) : ''; page.appendChild(el('div', 'running', name ? `${book.title} · ${name}` : book.title)); }

  const chapters = [];                  // { data, section, items, dom: [{ el, words }], finished }
  let cur = -1, pacer = null, lastItem = -1, startedAt = 0, breathsAtStart = 0, lastSave = 0, closed = false;
  let rushing = false, spaceHeld = false, tapUntil = 0, cameraOn = false, facing = true, raf = 0;
  const mouth = new MouthDetector(), breath = new BreathCounter(); let wave = [];
  // a long exhale (about twice a resting breath on real recordings: resting falls 1-4, deep ones 5-13) sweeps the paragraph
  const exhale = new BreathCounter({ drop: 5, refractoryMs: 3000 });
  const EXHALE_AFTER_MOUTH_MS = 10000;   // an exhale counts only while reading along: the mouth must have moved within this long before it

  // ---------- typesetting ----------
  const FILE_EXT = /\.(md|markdown|txt|js|mjs|cjs|ts|tsx|jsx|json|py|swift|html|css|csv|tsv|png|jpe?g|gif|svg|webp|pdf|ya?ml|sh|go|rs|java|kt|c|h|cpp|toml|sql|ino)$/i;
  function wordSpan(raw) {
    let word = raw, cls = 'w';
    if (word.startsWith(BOLD)) { word = word.slice(BOLD.length); cls += ' b'; }
    if (word.includes('`')) { word = word.replace(/`/g, ''); cls += ' code'; }
    const w = el('span', cls, word + ' ');
    // links and file names stay usable: a link opens in a new tab, a file opens in the middle pane
    const bare = word.replace(/^[("'\[<]+|[)"'\]>.,;:!?]+$/g, '');
    if (/^https?:\/\/\S+$/.test(bare)) { w.classList.add('ref'); w.dataset.url = bare; }
    else if (/^(~\/|\.{0,2}\/)?[\w@.-]+(\/[\w@.-]+)*$/.test(bare) && FILE_EXT.test(bare)) { w.classList.add('ref'); w.dataset.path = bare; }
    return w;
  }
  page.onclick = (e) => {
    const w = e.target.closest && e.target.closest('.w.ref'); if (!w || getComputedStyle(w).color === 'rgba(0, 0, 0, 0)') return;      // not yet pulled in
    if (w.dataset.url) window.open(w.dataset.url, '_blank', 'noopener'); else if (w.dataset.path && onOpenFile) onOpenFile(w.dataset.path);
  };
  function renderChapter(data) {
    const section = el('section', 'chapter');
    const items = typeset(data.markdown, parse, clean); const dom = [];
    section.appendChild(el('div', 'no', `Chapter ${data.n}`));
    if (data.prompt && data.prompt.trim()) section.appendChild(el('div', 'asked', (data.prompt.trim().length > 200 ? data.prompt.trim().slice(0, 200) + '…' : data.prompt.trim())));
    let p = null, firstPara = true;
    items.forEach((it) => {
      if (it.kind === 'plate') {
        const d = el('div', 'plate'); d.appendChild(el('div', 'cap', it.caption));
        const body = el('div'); body.innerHTML = it.html; d.appendChild(body);
        const code = body.querySelector('pre code');
        if (code) {                             // code is colored by its grammar, and can be copied in one click
          if (!code.className && /^[+-] /m.test(code.textContent)) code.className = 'language-diff';
          try { hljs.highlightElement(code); } catch { /* leave it plain */ }
          const cp = el('button', 'copy', 'copy'); d.appendChild(cp);
          cp.onclick = async (e) => { e.stopPropagation(); try { await navigator.clipboard.writeText(code.textContent); cp.textContent = 'copied'; setTimeout(() => { cp.textContent = 'copy'; }, 1500); } catch { cp.textContent = 'select it by hand'; } };
        }
        section.appendChild(d); dom.push({ el: d, words: [] }); p = null; return;
      }
      const s = el('span', 's'); const words = [];
      if (it.role === 'title' || it.role === 'heading') {
        const h = el(it.role === 'title' ? 'h2' : 'h3'); it.words.forEach((w) => { const x = wordSpan(w); words.push(x); s.appendChild(x); });
        h.appendChild(s); section.appendChild(h); dom.push({ el: s, words }); p = null; return;
      }
      if (!p || it.bullet) {
        p = el('p', it.role === 'li' ? 'li' : it.role === 'quote' ? 'quote' : firstPara ? 'first' : ''); firstPara = false; section.appendChild(p);
      }
      if (it.bullet) { const b = el('span', 'w bullet', it.bullet + ' '); s.appendChild(b); s._bullet = b; }
      it.words.forEach((w) => { const x = wordSpan(w); words.push(x); s.appendChild(x); });
      p.appendChild(s); dom.push({ el: s, words });
      if (it.endsPara) p = null;
    });
    page.appendChild(section);
    const ch = { data, section, items, dom, finished: !!data.done };
    if (ch.finished) { section.classList.add('done'); dom.forEach((d) => d.el.classList.add('read')); closing(ch, data.stats, false); }
    chapters.push(ch); return ch;
  }

  // ---------- chapter end: colophon and the reply ----------
  function closing(ch, stats, animate) {
    if (stats) {
      const mins = Math.max(1, Math.round((stats.ms || 0) / 60000));
      const parts = [`pulled by mouth ${stats.mouth || 0}`]; if (stats.breath) parts.push(`by breath ${stats.breath}`); if (stats.hand) parts.push(`by hand ${stats.hand}`);
      parts.push(`${stats.breaths || 0} breaths`, `${mins} min`);
      const c = el('div', 'colophon', parts.join('  ·  ')); if (!animate) c.style.animation = 'none'; ch.section.appendChild(c);
    }
    if (ch.data.reply) ch.section.appendChild(el('div', 'replied', ch.data.reply));
  }
  // The reply lives in a dock under the book, like the input of an editor's assistant panel.
  // It is locked, and out of sight, until the chapter has been read; the Reply button or cmd+enter opens it early and that is recorded.
  // An empty box is put away again with a click on the page or Escape.
  const dock = $('dock'), dockText = $('dock-text'), dockMain = $('dock-main'), dockMove = $('dock-move'), dockNote = $('dock-note');
  const dockLabel = $('dock-main-label');
  // the box grows with what is written (up to a third of the pane), and the page above makes room
  const grow = () => { dockText.style.height = 'auto'; dockText.style.height = `${Math.min(dockText.scrollHeight, Math.round(wrap.parentElement.clientHeight * 0.34))}px`; wrap.parentElement.style.setProperty('--dock-h', `${dock.offsetHeight}px`); };
  dockText.oninput = grow; requestAnimationFrame(grow);
  const dropSlash = attachSlash(dockText, () => `book=${encodeURIComponent(book.id)}`);        // "/" lists the folder's commands and skills
  let dockFor = null, armed = false, writing = false;      // writing: Quiet Lectern itself is writing this book, so a reply waits in line
  const replyLink = $('reply-link');
  function tuck(away) { dock.classList.toggle('away', away); replyLink.hidden = !away && !dock.classList.contains('locked'); grow(); }
  const putAway = () => { if (dock.classList.contains('locked') || dockText.value.trim() || images.length || micOn) return; dockText.blur(); if (pacer) lockDock(); else tuck(true); };
  const sendable = () => canSend && book.kind !== 'loose';        // this page is where the work happens: a reply continues the session
  function lockDock(note = '') {
    dockFor = null; armed = false; dock.classList.add('locked'); dockText.disabled = true; dockText.value = '';
    dockText.placeholder = 'Read to the end of the chapter to reply.  (cmd+enter to reply now)';
    dockMain.disabled = true; dockMove.hidden = true; dockLabel.textContent = sendable() ? 'Send' : 'Copy'; dockNote.textContent = note; tuck(false);
  }
  function showReply(ch, focus = true, again = false) {
    if (!ch && !writing) return; if (ch && ch.data.reply && !again) return; dockFor = ch; armed = false; dock.classList.remove('locked');
    dockText.disabled = false; dockText.placeholder = writing ? 'Write the next one. It waits until this answer is done.' : 'Write what comes next...   (Enter to send, Shift+Enter for a new line)'; dockMain.disabled = false; dockNote.textContent = '';
    dockLabel.textContent = sendable() ? 'Send' : 'Copy'; dockMove.hidden = !(sendable() && book.kind === 'terminal');
    if (sendable() && book.kind === 'terminal') dockNote.textContent = 'Continues this session here. If it is still open in a terminal, close it there first.';
    if (focus) tuck(false); else tuck(dock.classList.contains('away'));
    if (focus) dockText.focus({ preventScroll: true });
  }
  async function sendReply(mode) {
    micStop(); const ch = dockFor; const text = withImages(dockText.value, mode === 'send' ? images.map((i) => i.path) : []); if ((!ch && !writing) || !text) return;
    dockMain.disabled = true; dockMove.disabled = true;
    const result = await onReply(ch ? ch.data.id : null, text, mode); dockMove.disabled = false;
    if (!result.ok) { dockMain.disabled = false; dockNote.textContent = result.note; return; }
    if (result.queued) { dockText.value = ''; clearImages(); dockMain.disabled = false; dockNote.textContent = result.note; return; }      // the box stays open for the next one
    if (!ch) { clearImages(); lockDock(result.note); return; }
    ch.data.reply = text; if (mode === 'send') book.kind = 'lectern'; clearImages();
    ch.section.appendChild(el('div', 'replied', text)); lockDock(result.note); dockText.blur(); if (writing && !pacer) { showReply(ch, false, true); dockNote.textContent = result.note; } scrollTo(ch.section.querySelector('.replied:last-of-type'), true);
  }
  const openDock = () => showReply(chapters[chapters.length - 1] || null, true, writing || dock.classList.contains('away'));
  replyLink.onclick = (e) => { e.stopPropagation(); openDock(); };
  page.addEventListener('click', () => { if (!String(getSelection())) putAway(); });
  // the replies waiting in line, above the box: each can be taken back or edited until it goes out
  const queueBox = $('dock-queue'); let queueKey = null;
  function drawQueue(queue, held) {
    const key = JSON.stringify([queue, held]); if (key === queueKey) return; queueKey = key;
    queueBox.textContent = ''; queueBox.hidden = !queue.length;
    if (queue.length) {
      const head = el('div', 'qhead', held ? `${queue.length} on hold` : `${queue.length} waiting`);
      if (held && onNext) { const go = el('button', '', 'Send the next one'); go.onclick = (e) => { e.stopPropagation(); go.disabled = true; onNext().finally(() => { go.disabled = false; }); }; head.appendChild(go); }
      queueBox.appendChild(head);
    }
    queue.forEach((q, i) => {
      const row = el('div', 'qrow'); row.append(el('i', '', String(i + 1)), el('span', '', q.text));
      const back = async (edit) => {
        const text = await onUnqueue(q.id); if (closed || text == null || !edit) return;
        if (dock.classList.contains('locked')) showReply(chapters[chapters.length - 1] || null, true, true);
        micStop(); dockText.value = dockText.value.trim() ? `${text}\n${dockText.value}` : text; grow(); dockText.focus();
      };
      const ed = el('button', '', 'Edit'), x = el('button', '', '×'); x.title = 'take it back'; x.setAttribute('aria-label', 'take it back');
      ed.onclick = (e) => { e.stopPropagation(); back(true); }; x.onclick = (e) => { e.stopPropagation(); back(false); };
      row.append(ed, x); queueBox.appendChild(row);
    });
    grow();
  }
  // images: paste, drop, or the + button. Each is saved on this Mac and travels with the reply as a path.
  const filesBox = $('dock-files'), fileInput = $('dock-file'), attachBtn = $('dock-attach'); let images = [];
  function drawImages() {
    filesBox.textContent = ''; filesBox.hidden = !images.length;
    for (const im of images) {
      const chip = el('span', 'chip'); const pic = document.createElement('img'); pic.src = im.url; pic.alt = ''; chip.appendChild(pic);
      chip.appendChild(el('b', '', im.name)); const x = el('button', '', '×'); x.title = 'remove';
      x.onclick = (e) => { e.stopPropagation(); URL.revokeObjectURL(im.url); images = images.filter((i) => i !== im); drawImages(); };
      chip.appendChild(x); filesBox.appendChild(chip);
    }
    grow();
  }
  function clearImages() { for (const im of images) URL.revokeObjectURL(im.url); images = []; drawImages(); }
  async function addImages(list) {
    for (const f of list) {
      if (!/^image\/(png|jpeg|gif|webp)$/.test(f.type)) { dockNote.textContent = 'Only png, jpg, gif and webp images can be attached.'; continue; }
      if (!sendable()) { dockNote.textContent = 'Images can be attached when the reply is sent from here.'; return; }
      try {
        const r = await fetch('/api/attachments', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: f }); const d = await r.json();
        if (!r.ok) { dockNote.textContent = d.error || 'The image could not be attached.'; continue; }
        images.push({ path: d.path, name: f.name && f.name !== 'image.png' ? f.name : 'pasted image', url: URL.createObjectURL(f) }); drawImages();
      } catch { dockNote.textContent = 'Quiet Lectern is not running, so the image could not be attached.'; }
    }
  }
  const pasted = (e) => { const fs = [...((e.clipboardData && e.clipboardData.files) || [])].filter((f) => f.type.startsWith('image/')); if (fs.length) { e.preventDefault(); addImages(fs); } };
  const dragged = (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); dock.classList.toggle('dropping', e.type === 'dragover'); } };
  const dropped = (e) => { if (!e.dataTransfer || !e.dataTransfer.files.length) return; e.preventDefault(); dock.classList.remove('dropping'); if (dock.classList.contains('locked')) return; addImages([...e.dataTransfer.files]); };
  dockText.addEventListener('paste', pasted); dock.addEventListener('dragover', dragged); dock.addEventListener('dragleave', dragged); dock.addEventListener('drop', dropped);
  attachBtn.onclick = (e) => { e.stopPropagation(); if (!dock.classList.contains('locked')) fileInput.click(); };
  fileInput.onchange = () => { addImages([...fileInput.files]); fileInput.value = ''; };
  // dictation (Quiet Lectern app only): the app turns speech into text on this Mac and hands the words over as they are heard
  const micBtn = $('dock-mic'), bridge = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.lectern;
  let micOn = false, micBase = '', micSince = 0, micLoud = false, micWords = false;
  const micStop = () => { if (micOn && bridge) bridge.postMessage({ mic: 'stop' }); };
  const micHeard = (e) => {
    const d = e.detail || {};
    if (d.state === 'error') { micOn = false; micBtn.classList.remove('live'); micBtn.style.removeProperty('--mic'); dockNote.textContent = d.error || 'Dictation is not available.'; return; }
    if (d.state === 'off') { micOn = false; micBtn.classList.remove('live'); micBtn.style.removeProperty('--mic'); if (/^(Listening|The microphone hears|Heard)/.test(dockNote.textContent)) dockNote.textContent = ''; micBase = dockText.value; return; }
    if (d.state === 'on') {
      if (!micOn) { micOn = true; micSince = Date.now(); micLoud = false; micWords = false; } micBtn.classList.add('live');
      // the ring around the button follows the sound, so it is plain whether the microphone hears anything at all
      if (typeof d.level === 'number') { micBtn.style.setProperty('--mic', d.level.toFixed(2)); if (d.level > 0.06) micLoud = true;
        const waited = Date.now() - micSince;
        if (!micLoud && waited > 3500) dockNote.textContent = 'The microphone hears nothing. Check the input in System Settings > Sound > Input.';
        else if (micLoud && !micWords && waited > 8000) dockNote.textContent = 'Heard sound but no words yet. Dictation may still be loading the language on this Mac.'; }
      if (typeof d.text === 'string') { if (d.text) micWords = true; if (/^(The microphone hears|Heard)/.test(dockNote.textContent)) dockNote.textContent = 'Listening. Speech becomes text on this Mac; nothing is recorded.'; if (d.text) { dockText.value = dictated(micBase, d.text); grow(); dockText.scrollTop = dockText.scrollHeight; } if (d.final) micBase = dockText.value; } }
  };
  micBtn.hidden = !bridge;
  const micStart = () => {
    if (!bridge || micOn || dock.classList.contains('locked')) return;
    micBase = dockText.value; dockNote.textContent = 'Listening. Speech becomes text on this Mac; nothing is recorded.'; bridge.postMessage({ mic: 'start', lang: prefs.micLang || null }); dockText.focus();
  };
  // The button works like Cmd+D: hold it and speak, let go and it stops. A short click leaves it on until the next click.
  let micPressed = 0;
  micBtn.onpointerdown = (e) => {
    if (e.button !== 0 || !bridge || dock.classList.contains('locked')) return; e.preventDefault();
    if (micOn) { micStop(); return; }
    micPressed = Date.now(); try { micBtn.setPointerCapture(e.pointerId); } catch { /* the release is still seen over the button */ } micStart();
  };
  micBtn.onpointerup = micBtn.onpointercancel = () => { if (!micPressed) return; const held = Date.now() - micPressed >= 400; micPressed = 0; if (held) bridge.postMessage({ mic: 'stop' }); };
  micBtn.onclick = (e) => { e.stopPropagation(); if (e.detail === 0) { if (micOn) micStop(); else micStart(); } };      // from the keyboard; a mouse press was handled above
  addEventListener('lectern-mic', micHeard);
  // Cmd+D: hold it and speak, let go and it stops (a short press leaves it on until the next press). The reply box opens first if it is still closed
  const micToggle = (e) => { if (!bridge) return; const want = (e && e.detail && e.detail.want) || (micOn ? 'stop' : 'start');
    if (want === 'stop') { bridge.postMessage({ mic: 'stop' }); return; }             // also when listening has not begun yet: a short press is taken back
    if (micOn) return; if (dock.classList.contains('locked') || dock.classList.contains('away')) openDock(); micStart(); };
  addEventListener('lectern-mic-toggle', micToggle);
  const dockMode = () => (sendable() ? 'send' : 'copy');
  dockMain.onclick = () => sendReply(dockMode()); dockMove.onclick = () => sendReply('copy');
  // a locked dock opens with one click too (it is recorded as answering before finishing)
  dock.onclick = () => { if (dock.classList.contains('locked')) openDock(); };
  // Enter sends, Shift+Enter makes a new line (Enter while composing Korean only finishes the syllable)
  dockText.onkeydown = (e) => { if (e.key === 'Escape' && !e.isComposing && !e.defaultPrevented) putAway(); if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); sendReply(dockMode()); } e.stopPropagation(); };
  lockDock();

  // ---------- reading ----------
  // Keep the reading line in a comfortable band instead of re-centering on every sentence:
  // the page only glides when the line would leave the band, like lyrics or an e-reader, so the text holds still while it is read.
  // The page is an ordinary scrolling page, so anything already read can be scrolled back to.
  // Scrolling by hand pauses the auto-follow; the next pull (or the pill) brings the reading line back.
  let following = true; const pill = $('follow');
  const quiet = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function scrollTo(target, force = false) {
    if (!target || (!following && !force)) return; const H = wrap.clientHeight;
    const seen = target.getBoundingClientRect().top - wrap.getBoundingClientRect().top;
    if (!force && seen > H * 0.2 && seen < H * 0.6) return;
    wrap.scrollTo({ top: Math.max(0, wrap.scrollTop + seen - H * 0.34), behavior: quiet ? 'auto' : 'smooth' });
  }
  const here = () => { const ch = pacer && chapters[cur]; return ch && ch.dom.length ? ch.dom[Math.min(pacer.position.item, ch.dom.length - 1)].el : null; };
  function resume() { following = true; pill.hidden = true; scrollTo(here(), true); }
  const wandered = () => { if (pacer) { following = false; pill.hidden = false; } };
  wrap.addEventListener('wheel', wandered, { passive: true }); wrap.addEventListener('touchmove', wandered, { passive: true });
  pill.onclick = resume;
  function frontier() {
    page.querySelectorAll('.cur').forEach((e) => e.classList.remove('cur'));
    const ch = chapters[cur]; if (!ch || !pacer || pacer.finished) return;
    let i = pacer.position.item; const it = ch.items[i]; if (!it) return;
    ch.dom[i].el.classList.add('cur');
    if (it.kind === 'text' && prefs.unit === 'paragraph') while (!ch.items[i].endsPara && ch.items[i + 1] && ch.items[i + 1].kind === 'text') ch.dom[++i].el.classList.add('cur');
    const at = ch.dom[pacer.position.item].el;
    scrollTo(at, it.kind === 'plate' && following && at.getBoundingClientRect().bottom > wrap.getBoundingClientRect().bottom);     // a table is brought fully into view
  }
  function start(index) {
    cur = index; const ch = chapters[cur];
    pacer = new Pacer(ch.items, { unit: prefs.unit, cps: prefs.cps });
    const at = ch.data.readTo;
    if (at && at.item < ch.items.length) {       // come back to where the reader stopped
      for (let i = 0; i < at.item; i++) { ch.dom[i].el.classList.add('read'); ch.dom[i].words.forEach((w) => w.classList.add('on')); }
      for (let k = 0; k < at.word; k++) ch.dom[at.item].words[k] && ch.dom[at.item].words[k].classList.add('on');
      pacer.i = at.item; pacer.w = at.word;
    }
    lastItem = -1; startedAt = performance.now(); breathsAtStart = breath.count;
  }
  function apply(events) {
    const ch = chapters[cur];
    for (const e of events) {
      const d = ch.dom[e.item];
      if (e.type === 'word') { if (!following) resume(); d.words[e.word].classList.add('on'); if (e.word === 0 && d.el._bullet) d.el._bullet.classList.add('on'); }
      else if (e.type === 'plateOpen' || e.type === 'itemDone') d.el.classList.add('read');
      else if (e.type === 'finished') finish();
    }
  }
  function finish() {
    if (paused) setPaused(false);
    const ch = chapters[cur]; if (ch.finished) return; ch.finished = true;
    const stats = { mouth: pacer.counts.mouth, hand: pacer.counts.hand, breath: pacer.counts.breath, breaths: breath.count - breathsAtStart, ms: Math.round(performance.now() - startedAt) };
    ch.data.done = true; ch.data.stats = stats; onFinished(ch.data.id, pacer.position, stats);
    page.querySelectorAll('.cur').forEach((e) => e.classList.remove('cur'));
    closing(ch, stats, true);
    const next = chapters.findIndex((c) => !c.finished);
    if (next >= 0 && rushing) { start(next); apply(pacer.skipToEnd()); }      // "show all": keep opening the unread chapters
    else if (next >= 0) setTimeout(() => { if (!closed) { start(next); frontier(); } }, 1400);
    else { pacer = null; setTimeout(() => { if (closed) return; showReply(ch, !fileFocused()); tuck(false); }, 900); scrollTo(ch.section.querySelector('.colophon'), true); }
  }

  // Pause holds the text exactly where it is. Mouth and breath do nothing until the reader goes on (the button, P, or Space).
  let paused = false; const pauseLink = $('pause-link');
  function setPaused(on) {
    paused = on; if (on) forget(); pauseLink.classList.toggle('on', on); pauseLink.firstElementChild.textContent = on ? '▶' : '❚❚'; pauseLink.lastElementChild.textContent = on ? 'Go on' : 'Pause'; drawNote();
  }
  pauseLink.onclick = () => { setPaused(!paused); pauseLink.blur(); };
  // Nothing is followed while paused or with the camera off: the breath line is wiped and the next breath starts from nothing.
  function forget() { wave = []; breath.recent = []; exhale.recent = []; mouth.buf = []; mouth.lastMoveAt = -Infinity; }
  let cam = { state: 'off' };
  function drawNote() {
    const c = cam;
    note.textContent = paused && pacer ? 'Paused · Space or P to go on' : c.state === 'on' ? (facing ? 'Camera on · move your lips to pull' : 'Looking away · the page waits')
      : c.state === 'starting' ? 'Camera starting (about 20 s) · Space works meanwhile'
      : c.state === 'error' ? `Camera off (${c.reason || 'unavailable'}) · hold Space to read` : 'Camera off · hold Space to read';
  }

  function frame(now) {
    if (closed) return;
    const moving = cameraOn && mouth.moving(now);
    const key = spaceHeld || now < tapUntil;
    lamp.classList.toggle('on', (moving && !paused) || key); pauseLink.disabled = !pacer;
    if (pacer && !paused) {
      apply(pacer.tick(now, { moving, facing, key }));
      if (pacer && pacer.position.item !== lastItem) { lastItem = pacer.position.item; frontier(); }
      if (pacer && now - lastSave > 2000 && chapters[cur] && !chapters[cur].finished) { lastSave = now; onProgress(chapters[cur].data.id, pacer.position); }
    }
    drawBreath();
    raf = requestAnimationFrame(frame);
  }

  // the breath line: the real chest trace along the bottom edge of the page. It is shown and counted; only a long, deliberate exhale moves the page.
  function drawBreath() {
    const w = cv.clientWidth; if (cv.width !== w * 2) { cv.width = w * 2; }
    const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); if (wave.length < 8) return;
    let lo = Infinity, hi = -Infinity; for (const v of wave) { if (v < lo) lo = v; if (v > hi) hi = v; }
    const span = Math.max(1.5, hi - lo), step = cv.width / 449;
    g.strokeStyle = getComputedStyle(cv).color; g.globalAlpha = 0.75; g.lineWidth = 2.2; g.lineJoin = 'round'; g.beginPath();
    wave.forEach((v, i) => { const x = (449 - (wave.length - 1 - i)) * step, y = cv.height - 10 - ((v - lo) / span) * (cv.height - 20); i ? g.lineTo(x, y) : g.moveTo(x, y); });
    g.stroke();
  }

  // ---------- input ----------
  // For the times a careful read is not wanted: open everything that is left, at once.
  // It is counted as opened by hand, so the record stays honest.
  function showAll() { if (!pacer) return; if (paused) setPaused(false); rushing = true; apply(pacer.skipToEnd()); rushing = false; }
  $('show-all').onclick = () => { showAll(); $('show-all').blur(); };
  const typing = (e) => /TEXTAREA|INPUT|SELECT/.test((e.target && e.target.tagName) || '');
  const fileFocused = () => !!(document.activeElement && document.activeElement.closest && document.activeElement.closest('#viewer, #tree'));
  function keydown(e) {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !typing(e)) { e.preventDefault(); openDock(); return; }
    if (typing(e)) return;
    if (e.code === 'Space' || e.key === ' ') { e.preventDefault(); if (paused) setPaused(false); spaceHeld = true; tapUntil = performance.now() + 180; }   // a quick tap still counts as one pull
    else if (e.key === 'Enter' && e.shiftKey && pacer) { e.preventDefault(); showAll(); }
    else if ((e.key === 'p' || e.key === 'P') && !e.metaKey && !e.ctrlKey && !e.repeat && pacer) { e.preventDefault(); setPaused(!paused); }
    else if (e.key === 'f' && !e.metaKey && !e.ctrlKey && onFiles) { e.preventDefault(); onFiles(); }
    else if (e.key === 'Escape') onBack();
  }
  function keyup(e) { if (e.code === 'Space' || e.key === ' ') spaceHeld = false; }
  addEventListener('keydown', keydown); addEventListener('keyup', keyup);
  const blur = () => { spaceHeld = false; }; addEventListener('blur', blur);

  const unit = $('unit'), cps = $('cps');
  unit.value = prefs.unit; cps.value = prefs.cps; $('cps-v').textContent = prefs.cps;
  const seg = [...document.querySelectorAll('#unit-seg button')]; const markSeg = () => seg.forEach((b) => b.classList.toggle('on', b.dataset.u === prefs.unit));
  seg.forEach((b) => { b.onclick = () => { unit.value = b.dataset.u; unit.onchange(); b.blur(); }; }); markSeg();
  unit.onchange = () => { prefs.unit = unit.value; onPrefs(); markSeg(); if (pacer) { pacer.setUnit(prefs.unit); frontier(); } };
  cps.oninput = () => { prefs.cps = Number(cps.value); $('cps-v').textContent = prefs.cps; onPrefs(); if (pacer) pacer.setCps(prefs.cps); };
  $('back').onclick = onBack;

  // ---------- begin ----------
  book.chapters.forEach(renderChapter);
  const first = chapters.findIndex((c) => !c.finished);
  if (first >= 0) { start(first); requestAnimationFrame(frontier); }
  else if (chapters.length) requestAnimationFrame(() => { const last = chapters[chapters.length - 1]; scrollTo(last.section.querySelector('.colophon') || last.section, true); showReply(last, false); });
  raf = requestAnimationFrame(frame);

  // What is happening when there is nothing to read: the next chapter is being written, or the last request was cut off.
  const pending = el('section', 'pending'); let pendingKey = '';
  function status(b) {
    const asked = (b.pendingPrompt !== undefined ? b.pendingPrompt : b.asking !== undefined ? b.asking : pending.dataset.asked) || ''; pending.dataset.asked = asked;
    const was = writing; writing = sendable() && b.kind === 'lectern' && b.state === 'writing'; if (b.kind === 'lectern') book.kind = 'lectern';
    drawQueue(b.queue || [], b.state !== 'writing');
    // While the next answer is being written and nothing is left to read, the box is open for a reply that waits its turn.
    if (writing && !pacer && dock.classList.contains('locked')) showReply(chapters[chapters.length - 1] || null, false, true);
    else if (was !== writing && !dock.classList.contains('locked')) showReply(dockFor || chapters[chapters.length - 1] || null, false, true);      // the hint in the box follows
    // Nothing is running and nothing is left to read, yet the last chapter was already answered (a stopped run, or a turn
    // that produced no text): the reply box opens again, otherwise the book could never be continued from here.
    if (b.state !== 'writing' && !pacer && chapters.length && chapters[chapters.length - 1].data.reply && dock.classList.contains('locked')) showReply(chapters[chapters.length - 1], false, true);
    const mode = b.interrupted ? 'cut' : b.state === 'writing' ? 'writing' : ''; const key = `${mode}|${asked}`;
    const empty = !mode && !chapters.length;         // a book with nothing in it: say so instead of showing a blank page
    if (key + empty === pendingKey) return; pendingKey = key + empty; pending.innerHTML = '';
    if (empty) { pending.appendChild(el('div', 'cut', 'Nothing has been written in this book yet.')); page.appendChild(pending); return; }
    if (!mode) { pending.remove(); return; }
    if (asked.trim()) pending.appendChild(el('div', 'asked', asked.trim().length > 200 ? asked.trim().slice(0, 200) + '…' : asked.trim()));
    if (mode === 'writing') {
      const q = el('div', 'quillrow'); q.appendChild(el('i', 'nib')); q.appendChild(el('span', '', 'The next chapter is being written.')); pending.appendChild(q);
      const doing = el('div', 'doing'); doing.id = 'doing'; pending.appendChild(doing);
      pending.appendChild(el('div', 'hint', 'It will appear here, hidden, when it is done.'));
      if (onStop && book.kind === 'lectern') { const stop = el('button', '', 'Stop'); stop.onclick = () => { stop.disabled = true; onStop(); }; pending.appendChild(stop); }
    }
    else { pending.appendChild(el('div', 'cut', 'The last request was interrupted before an answer came.')); if (onRetry) { const again = el('button', 'primary', 'Send it again'); again.onclick = () => { again.disabled = true; onRetry(); }; pending.appendChild(again); } }
    page.appendChild(pending);
    if (!pacer) requestAnimationFrame(() => scrollTo(pending, true));
  }

  return {
    bookId: book.id, status,
    activity(a) { const d = document.getElementById('doing'); if (d) d.textContent = `${a.tool}${a.detail ? '  ' + a.detail : ''}`; },
    count: () => chapters.length,
    relayout: () => setTimeout(() => { if (following) scrollTo(here()); }, 380),
    reading: () => !!pacer, paused: () => paused,
    signal(s) {
      if (paused || !cameraOn) return;
      const now = performance.now();
      if (typeof s.open === 'number') mouth.push(now, s.open);
      for (const v of s.chest || []) {
        breath.push(now, v); wave.push(v);
        if (exhale.push(now, v) && pacer && !paused && cameraOn && facing && prefs.sweep !== false && mouth.stillFor(now) < EXHALE_AFTER_MOUTH_MS && pacer.sweep()) { cv.classList.remove('swept'); void cv.offsetWidth; cv.classList.add('swept'); }
      }
      if (wave.length > 450) wave = wave.slice(-450);
    },
    camera(c) {
      cameraOn = c.state === 'on'; facing = c.facing !== false; if (!cameraOn) forget();
      cam = c; drawNote();
    },
    append(data) {            // a new chapter arrived: it goes to the end and nothing on screen moves
      const ch = renderChapter(data); if (pending.isConnected) page.appendChild(pending);
      if (!pacer && !ch.finished) { if (!dockText.value.trim()) lockDock(); else dockFor = ch; start(chapters.length - 1); frontier(); }
    },
    close() {
      setPaused(false); closed = true; queueBox.textContent = ''; queueBox.hidden = true; cancelAnimationFrame(raf); dock.onclick = null; dockText.oninput = null; dropSlash(); micStop(); removeEventListener('lectern-mic-toggle', micToggle); micBtn.onclick = micBtn.onpointerdown = micBtn.onpointerup = micBtn.onpointercancel = null; micBtn.classList.remove('live'); removeEventListener('lectern-mic', micHeard); clearImages(); dockText.removeEventListener('paste', pasted); dock.removeEventListener('dragover', dragged); dock.removeEventListener('dragleave', dragged); dock.removeEventListener('drop', dropped); attachBtn.onclick = null; fileInput.onchange = null; page.onclick = null; pill.onclick = null; pill.hidden = true; wrap.removeEventListener('wheel', wandered); wrap.removeEventListener('touchmove', wandered); $('show-all').onclick = null; dockMain.onclick = null; dockMove.onclick = null; dockText.onkeydown = null; removeEventListener('keydown', keydown); removeEventListener('keyup', keyup); removeEventListener('blur', blur);
      if (pacer && chapters[cur] && !chapters[cur].finished) onProgress(chapters[cur].data.id, pacer.position);
    },
  };
}
