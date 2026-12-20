import { test } from 'node:test'; import assert from 'node:assert/strict';
import { marked } from 'marked';
import { typeset, splitSentences, wordCost } from '../public/core/typeset.js';
const ts = (md) => typeset(md, (s) => marked.lexer(s), (html) => html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/ on\w+="[^"]*"/gi, ''));

test('sentences: Korean and English, keeps inline code whole', () => {
  assert.deepEqual(splitSentences('테스트가 통과했습니다. 두 개는 실패했습니다! Is it `a.b()` or not? Yes.'),
    ['테스트가 통과했습니다.', '두 개는 실패했습니다!', 'Is it `a.b()` or not?', 'Yes.']);
});
test('paragraph becomes sentence items, last one ends the paragraph', () => {
  const it = ts('# 결과\n\n첫 문장입니다. 둘째 문장입니다.\n\n다음 문단.');
  assert.equal(it[0].role, 'title'); assert.deepEqual(it[0].words, ['결과']);
  assert.deepEqual(it.slice(1).map((x) => x.endsPara), [false, true, true]);
});
test('table, code and image become plates with numbered captions', () => {
  const it = ts('| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nx\n```\n\n| c |\n|---|\n| 3 |');
  assert.deepEqual(it.filter((x) => x.kind === 'plate').map((x) => x.caption), ['Table 1', 'Code 1', 'Table 2']);
});
test('no heading: no title is made up from the body, so the first sentence is not shown twice', () => {
  const it = ts('Goodbye.'); assert.equal(it.length, 1); assert.equal(it[0].role, 'para'); assert.deepEqual(it[0].words, ['Goodbye.']);
});
test('script and event handlers in the response never survive', () => {
  const html = ts('<script>alert(1)</script>\n\n| <img src=x onerror="alert(1)"> |\n|---|\n| 1 |').map((x) => x.html || x.words.join(' ')).join('');
  assert.ok(!/<script|onerror=/i.test(html));
});
test('code-only response still yields items', () => {
  assert.equal(ts('```\na\n```').filter((x) => x.kind === 'plate').length, 1);
});
test('3000 lines typeset under one second', () => {
  const t = Date.now(); ts(Array(3000).fill('한 줄입니다. 또 한 문장.').join('\n\n')); assert.ok(Date.now() - t < 1000);
});
test('word cost grows with length; Hangul costs more than Latin per character', () => {
  assert.ok(wordCost('토큰만료시간', 14) > wordCost('토큰', 14));
  assert.ok(wordCost('가나다라', 14) > wordCost('abcd', 14));
});
test('bold survives as a mark on each word, and costs no extra time', () => {
  const it = ts('This is **very important** here.'); const w = it[it.length - 1].words;
  assert.deepEqual(w, ['This', 'is', '\uE000very', '\uE000important', 'here.']); assert.equal(wordCost('\uE000very', 14), wordCost('very', 14));
});
test('bold in a heading or a table cell leaves no marks behind', () => {
  const it = ts('# **Result**\n\n| **a** |\n|---|\n| 1 |'); assert.deepEqual(it[0].words, ['Result']); assert.ok(!it[1].html.includes('\uE000'));
});
test('an image in an answer never becomes an <img>: it would be fetched before the reader asked, from wherever the answer says', () => {
  const it = ts('See this.\n\n![the chart](https://evil.example/p.png?d=secret)\n\n![local](out/chart.png)');
  assert.ok(!it.some((x) => x.kind === 'plate' && /<img/i.test(x.html))); const words = it.flatMap((x) => x.words || []);
  assert.ok(words.includes('https://evil.example/p.png?d=secret')); assert.ok(words.includes('out/chart.png'));
});
