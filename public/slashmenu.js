// The slash menu: type "/" at the start of a reply and the commands and skills of the book's folder appear,
// the same list Claude Code itself offers. Arrows choose, Enter or Tab takes one, Esc closes.
import { slashToken, matchCommands } from '/core/slash.js';

const cache = new Map();          // query string -> promise of the list
function load(query) {
  if (!cache.has(query)) {
    cache.set(query, fetch(`/api/commands?${query}`).then((r) => r.json()).then((d) => d.commands || []).catch(() => []));
    setTimeout(() => cache.delete(query), 5 * 60 * 1000);
  }
  return cache.get(query);
}
export function attachSlash(textarea, getQuery) {
  const box = document.createElement('div'); box.className = 'slash'; box.hidden = true; document.body.appendChild(box);
  let shown = [], at = 0, open = false, seq = 0;
  const close = () => { open = false; box.hidden = true; };
  const place = () => { const r = textarea.getBoundingClientRect(); box.style.left = `${r.left - 6}px`; box.style.width = `${Math.min(Math.max(r.width, 360), 620)}px`; box.style.bottom = `${innerHeight - r.top + 14}px`; };
  const draw = (typed, total) => {
    box.textContent = '';
    if (!shown.length) { const e = document.createElement('div'); e.className = 'none'; e.textContent = total ? `No command or skill matches "/${typed}"` : 'Looking up the commands of this folder...'; box.appendChild(e); return; }
    shown.forEach((c, i) => {
      const row = document.createElement('div'); row.className = 'opt' + (i === at ? ' on' : '');
      const name = document.createElement('b'); name.textContent = `/${c.name}`; row.appendChild(name);
      if (c.hint) { const h = document.createElement('i'); h.textContent = c.hint; row.appendChild(h); }
      if (c.source) { const s = document.createElement('em'); s.textContent = c.source === 'builtin' ? 'claude code' : c.source; row.appendChild(s); }
      const d = document.createElement('span'); d.textContent = c.description; row.appendChild(d);
      row.onmousedown = (e) => { e.preventDefault(); take(i); };
      box.appendChild(row);
    });
    const on = box.querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest' });
  };
  async function update() {
    const typed = textarea.disabled ? null : slashToken(textarea.value); if (typed === null) return close();
    const mine = ++seq; open = true; box.hidden = false; place();
    if (!shown.length) draw(typed, 0);
    const list = await load(getQuery()); if (mine !== seq) return;
    if (!list.length) return close();                       // no Agent SDK, or no folder: nothing to offer
    shown = matchCommands(list, typed).slice(0, 60); at = 0; draw(typed, list.length);
  }
  function take(i) {
    const c = shown[i]; if (!c) return;
    textarea.value = `/${c.name} `; close(); textarea.focus(); textarea.dispatchEvent(new Event('input', { bubbles: true }));
  }
  const onInput = () => update();
  const onKey = (e) => {
    if (!open || e.isComposing || e.keyCode === 229) return;
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (e.key === 'ArrowDown' && shown.length) { at = (at + 1) % shown.length; draw(); stop(); }
    else if (e.key === 'ArrowUp' && shown.length) { at = (at - 1 + shown.length) % shown.length; draw(); stop(); }
    else if ((e.key === 'Enter' && !e.shiftKey || e.key === 'Tab') && shown.length) { take(at); stop(); }
    else if (e.key === 'Escape') { close(); stop(); }
  };
  textarea.addEventListener('input', onInput); textarea.addEventListener('keydown', onKey, true); textarea.addEventListener('blur', close);
  addEventListener('resize', close);
  return () => { textarea.removeEventListener('input', onInput); textarea.removeEventListener('keydown', onKey, true); textarea.removeEventListener('blur', close); removeEventListener('resize', close); box.remove(); };
}
