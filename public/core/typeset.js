// Markdown -> reading items. Pure: the markdown parser and the HTML sanitizer are passed in,
// so the same code runs in the browser (marked + DOMPurify) and in Node tests.
//
// Item is one of
//   { kind: 'text',  role: 'title'|'heading'|'para'|'li'|'quote', words: string[], endsPara: boolean, bullet?: string }
//   { kind: 'plate', plate: 'table'|'code'|'image', html: string, caption: string }

export const BOLD = '\uE000';
const unmark = (s) => String(s).split(BOLD).join('');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Inline markdown -> plain text. Inline code keeps its backticks so the reader can style it.
export function plain(text) {
  return String(text || '')
    .replace(/<[^>]*>/g, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    // bold is kept as a mark (U+E000) in front of each word, so the page can set it bold without changing the word list
    .replace(/(\*\*|__)(?=\S)([\s\S]+?)(?<=\S)\1/g, (_m, _a, inner) => inner.split(/(\s+)/).map((w) => (/\S/.test(w) ? BOLD + w : w)).join(''))
    .replace(/(\*\*|__|~~)/g, '')
    .replace(/(^|[\s(])[*_](?=\S)([^*_]+?)[*_](?=[\s).,!?:;]|$)/g, '$1$2')
    .replace(/[ \t]*\n[ \t]*/g, ' ')
    .trim();
}

// Split at sentence-ending punctuation followed by a space. Never inside inline code.
export function splitSentences(text) {
  const out = []; let cur = '', inCode = false;
  const s = String(text || '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i]; cur += c;
    if (c === '`') { inCode = !inCode; continue; }
    if (inCode || !'.!?。…'.includes(c)) continue;
    let j = i + 1;
    while (j < s.length && '"\'”’)]'.includes(s[j])) j++;       // closing quotes stay with the sentence
    if (j < s.length && !/\s/.test(s[j])) continue;               // 3.5, a.b, file.js
    cur += s.slice(i + 1, j); i = j - 1;
    if (cur.trim()) out.push(cur.trim());
    cur = '';
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

// Time one word takes to appear, in ms. Hangul syllables are read slower per character than Latin letters.
export function wordCost(word, cps) {
  let w = 0;
  for (const ch of unmark(word)) {
    if (/[\uAC00-\uD7A3\u3040-\u30FF\u4E00-\u9FFF]/.test(ch)) w += 1;
    else if (/[A-Za-z0-9]/.test(ch)) w += 0.45;
    else w += 0.3;
  }
  return 40 + (w * 1000) / (cps || 24);
}

function sentenceItems(text, role, extra = {}) {
  const ss = splitSentences(plain(text));
  return ss.map((s, i) => ({ kind: 'text', role, words: s.split(/\s+/).filter(Boolean), endsPara: i === ss.length - 1, ...(i === 0 ? extra : {}) }))
    .filter((it) => it.words.length);
}

export function typeset(markdown, parse, sanitize = (h) => h) {
  const items = []; const n = { table: 0, code: 0, image: 0 };
  const label = { table: 'Table', code: 'Code', image: 'Figure' };
  const plate = (kind, html) => items.push({ kind: 'plate', plate: kind, html: sanitize(html), caption: `${label[kind]} ${++n[kind]}` });
  let hasTitle = false;

  const walk = (tokens, role) => {
    for (const t of tokens || []) {
      if (t.type === 'heading') {
        const words = unmark(plain(t.text)).split(/\s+/).filter(Boolean); if (!words.length) continue;
        if (!hasTitle && !items.length) { hasTitle = true; items.push({ kind: 'text', role: 'title', words, endsPara: true }); }
        else items.push({ kind: 'text', role: 'heading', words, endsPara: true });
      } else if (t.type === 'paragraph' || t.type === 'text') {
        const img = (t.tokens || []).length === 1 && t.tokens[0].type === 'image' ? t.tokens[0] : null;
        // A picture in an answer is never loaded by itself: the page would fetch whatever address the answer names,
        // before the reader asked. It is written as a line whose address can be clicked (a file opens beside the book).
        if (img) items.push({ kind: 'text', role, words: ['Figure:', ...String(img.text || '').split(/\s+/).filter(Boolean), String(img.href)], endsPara: true });
        else items.push(...sentenceItems(String(t.text).replace(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, '$1 $2'), role));
      } else if (t.type === 'list') {
        t.items.forEach((li, k) => {
          const first = items.length;
          const block = (li.tokens || []).some((x) => x.type === 'list' || x.type === 'code' || x.type === 'table');
          if (block) walk(li.tokens, 'li'); else items.push(...sentenceItems(li.text, 'li'));
          if (items[first] && items[first].kind === 'text') items[first].bullet = t.ordered ? `${(Number(t.start) || 1) + k}.` : '•';
        });
      } else if (t.type === 'blockquote') {
        walk(t.tokens, 'quote');
      } else if (t.type === 'code') {
        plate('code', `<pre><code${t.lang ? ` class="language-${esc(String(t.lang).split(/\s/)[0])}"` : ''}>${esc(t.text)}</code></pre>`);
      } else if (t.type === 'table') {
        const cell = (c) => esc(unmark(plain(c.text)));
        plate('table', `<table><thead><tr>${t.header.map((c) => `<th>${cell(c)}</th>`).join('')}</tr></thead><tbody>`
          + t.rows.map((r) => `<tr>${r.map((c) => `<td>${cell(c)}</td>`).join('')}</tr>`).join('') + '</tbody></table>');
      } else if (t.type === 'html') {
        items.push(...sentenceItems(String(t.text || t.raw || '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ''), role));
      }
    }
  };
  walk(parse(String(markdown || '')), 'para');

  return items;
}
