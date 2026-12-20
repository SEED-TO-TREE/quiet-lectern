import { test } from 'node:test'; import assert from 'node:assert/strict';
import { Pacer } from '../public/core/pacer.js';
const S = (w, endsPara = false) => ({ kind: 'text', role: 'para', words: w.split(' '), endsPara });
const P = { kind: 'plate', plate: 'table', html: '', caption: 'Table 1' };
function run(p, plan, ms, from = 0) { const ev = []; for (let t = from; t <= from + ms; t += 16) ev.push(...p.tick(t, plan(t)).map((e) => ({ ...e, t }))); return ev; }
const on = { moving: true, facing: true, key: false }, off = { moving: false, facing: true, key: false };

test('nothing moves without the mouth', () => {
  const p = new Pacer([S('가나 다라')], {}); assert.equal(run(p, () => off, 5000).length, 0);
});
test('word unit: stops where the mouth stops, resumes without resetting', () => {
  const p = new Pacer([S('하나 둘 셋 넷 다섯 여섯 일곱 여덟')], { unit: 'word' });
  const a = run(p, (t) => (t < 700 ? on : off), 3000).filter((e) => e.type === 'word').length;
  assert.ok(a > 0 && a < 8, `opened ${a}`); const before = p.position.word;
  run(p, () => off, 2000, 3016); assert.equal(p.position.word, before);
});
test('paragraph unit: one short movement carries to the end of the paragraph, then waits', () => {
  const p = new Pacer([S('첫 문장.'), S('둘째 문장.', true), S('다음 문단.', true)], { unit: 'paragraph' });
  const ev = run(p, (t) => (t < 300 ? on : off), 20000);
  assert.deepEqual(ev.filter((e) => e.type === 'itemDone').map((e) => e.item), [0, 1]);
});
test('sentence unit: one movement opens one sentence', () => {
  const p = new Pacer([S('첫 문장.'), S('둘째 문장.', true)], { unit: 'sentence' });
  assert.deepEqual(run(p, (t) => (t < 300 ? on : off), 20000).filter((e) => e.type === 'itemDone').map((e) => e.item), [0]);
});
test('rests: the next sentence starts at least 320 ms after the previous one ends, 600 after a paragraph', () => {
  const p = new Pacer([S('가.'), S('나.', true), S('다.', true)], { unit: 'word' });
  const ev = run(p, () => on, 20000); const done = ev.filter((e) => e.type === 'itemDone'), w = ev.filter((e) => e.type === 'word');
  const a = w.find((e) => e.item === 1).t - done[0].t, b = w.find((e) => e.item === 2).t - done[1].t;
  assert.ok(a >= 320 && a < 620, `sentence rest ${a}`); assert.ok(b >= 600 && b < 1000, `paragraph rest ${b}`);
});
test('plate: it shows itself on arrival, and movement carried over does not run past it', () => {
  const p = new Pacer([S('가.', true), P, S('표 뒤.', true)], { unit: 'word' });
  const ev = run(p, () => on, 15000), done = ev.find((e) => e.type === 'itemDone'), open = ev.filter((e) => e.type === 'plateOpen');
  assert.equal(open.length, 1); assert.ok(open[0].t - done.t <= 32); assert.deepEqual(p.position, { item: 1, word: 0 });
});
test('plate: the page holds there until the mouth rests and moves again, and that one pull brings the text below', () => {
  const p = new Pacer([P, S('표 뒤 문장.', true)], { unit: 'paragraph' });
  run(p, () => off, 8000); assert.equal(p.position.item, 0);
  run(p, (t) => (t < 8300 ? on : off), 5000, 8016); assert.equal(p.finished, true);
});
test('plate: looking away does not go past it, and a held space bar must be let go first', () => {
  const p = new Pacer([P, S('뒤.', true)], {}), key = { moving: false, facing: true, key: true };
  run(p, () => key, 2000); assert.equal(p.position.item, 0); run(p, () => ({ ...on, facing: false }), 1000, 2016); assert.equal(p.position.item, 0);
  run(p, () => key, 100, 3032); assert.equal(p.position.item, 1);
});
test('looking away pauses everything', () => {
  const p = new Pacer([S('하나 둘 셋')], { unit: 'word' });
  assert.equal(run(p, () => ({ moving: true, facing: false, key: false }), 5000).length, 0);
});
test('looking away pauses a paragraph that is already flowing', () => {
  const p = new Pacer([S('하나 둘 셋 넷 다섯 여섯 일곱 여덟 아홉 열', true)], { unit: 'paragraph' });
  run(p, (t) => (t < 300 ? on : off), 600); const at = p.position.word;
  run(p, () => ({ moving: false, facing: false, key: false }), 1000, 616); const settled = p.position.word;
  run(p, () => ({ moving: false, facing: false, key: false }), 5000, 1632); assert.equal(p.position.word, settled); assert.ok(settled < 10 && settled >= at);
});
test('keyboard pulls too, and is counted as hand', () => {
  const p = new Pacer([S('가.', true)], { unit: 'word' });
  run(p, () => ({ moving: false, facing: true, key: true }), 5000); assert.deepEqual(p.counts, { mouth: 0, hand: 1, breath: 0 });
});
test('append keeps the reading position', () => {
  const p = new Pacer([S('하나 둘 셋 넷', true)], { unit: 'word' }); run(p, (t) => (t < 600 ? on : off), 1500);
  const pos = { ...p.position }; p.append([S('새 장.', true)]); assert.deepEqual(p.position, pos);
});
test('a chapter of only plates can be finished', () => {
  const p = new Pacer([P, { ...P }], { unit: 'paragraph' });
  const ev = run(p, (t) => (Math.floor(t / 600) % 2 ? on : off), 12000); assert.ok(ev.some((e) => e.type === 'finished'));
});
test('faster ink finishes sooner', () => {
  const mk = (cps) => { const p = new Pacer([S('하나 둘 셋 넷 다섯', true)], { unit: 'word', cps }); return run(p, () => on, 20000).find((e) => e.type === 'itemDone').t; };
  assert.ok(mk(28) < mk(14));
});
test('the chapter title appears by itself and is not counted', () => {
  const p = new Pacer([{ kind: 'text', role: 'title', words: ['결과'], endsPara: true }, S('가.', true)], {});
  const ev = run(p, () => off, 1000); assert.ok(ev.some((e) => e.type === 'itemDone' && e.item === 0 && e.by === 'auto')); assert.deepEqual(p.counts, { mouth: 0, hand: 0, breath: 0 });
});
test('skipToEnd opens everything by hand', () => {
  const p = new Pacer([S('가 나.', true), P], {}); const ev = p.skipToEnd();
  assert.ok(p.finished); assert.deepEqual(p.counts, { mouth: 0, hand: 2, breath: 0 }); assert.ok(ev.some((e) => e.type === 'finished'));
});
test('a pull made during the rest after a paragraph is remembered and starts the next paragraph', () => {
  const p = new Pacer([S('가.', true), S('나.', true)], { unit: 'paragraph' });
  const first = run(p, (t) => (t < 200 ? on : off), 3000).find((e) => e.type === 'itemDone');
  const ev = run(p, (t) => (t >= first.t + 100 && t < first.t + 300 ? on : off), 6000, first.t + 16);       // the rest is 600 ms   // tap inside the paragraph rest
  assert.ok(ev.some((e) => e.type === 'itemDone' && e.item === 1));
});
test('a pull made while a paragraph is still flowing does not queue the next one', () => {
  const p = new Pacer([S('하나 둘 셋 넷 다섯 여섯.', true), S('나.', true)], { unit: 'paragraph' });
  const ev = run(p, (t) => (t < 200 || (t > 600 && t < 800) ? on : off), 12000);
  assert.deepEqual(ev.filter((e) => e.type === 'itemDone').map((e) => e.item), [0]);
});
test('a chapter with nothing to show is finished at once instead of blocking the ones after it', () => {
  const p = new Pacer([], {}); const ev = p.tick(0, off); assert.ok(ev.some((e) => e.type === 'finished')); assert.equal(p.finished, true);
  assert.equal(p.tick(16, on).length, 0);
});

test('a long exhale sweeps the rest of a paragraph already begun, fast, without another pull, and stops at its end', () => {
  const items = [S('첫째 문장은 조금 길게 씁니다 그리고 더 길게 이어서 씁니다.'), S('둘째 문장도 이어집니다.', true), S('다음 문단은 남습니다.', true)];
  const slow = new Pacer(items, { unit: 'sentence' }); const a = run(slow, (t) => (t < 300 ? on : off), 20000).filter((e) => e.type === 'itemDone');
  const p = new Pacer(items, { unit: 'word' }); run(p, () => on, 600);          // the mouth begins the paragraph
  assert.equal(p.position.item, 0); assert.ok(p.position.word > 0); assert.equal(p.sweep(), true);
  const ev = run(p, () => off, 20000, 616); const done = ev.filter((e) => e.type === 'itemDone');
  assert.deepEqual(done.map((e) => e.item), [0, 1]); assert.ok(done.every((e) => e.by === 'breath'));
  assert.ok(done[0].t - 616 < a[0].t / 2, `sweep ${done[0].t - 616} ms vs pull ${a[0].t} ms`);
  assert.equal(p.counts.breath, 2); assert.equal(p.position.item, 2);
});
test('a breath alone never begins a paragraph: not the first one, not the next one', () => {
  const p = new Pacer([S('첫 문단입니다.', true), S('다음 문단입니다.', true)], { unit: 'paragraph' });
  assert.equal(p.sweep(), false); assert.equal(run(p, () => off, 3000).length, 0);
  const ev = run(p, (t) => (t < 3300 ? on : off), 9000, 3016);                   // one pull: the first paragraph, then it waits
  assert.deepEqual(ev.filter((e) => e.type === 'itemDone').map((e) => e.item), [0]);
  assert.equal(p.sweep(), false); assert.equal(run(p, () => off, 3000, 12032).length, 0); assert.equal(p.position.item, 1);
});
test('an exhale never goes past a table or code block, and does nothing when the chapter is finished', () => {
  const p = new Pacer([S('표 앞에 있는 조금 긴 문장 하나를 여기에 둡니다.'), P, S('표 뒤.', true)], { unit: 'word' }); run(p, () => on, 600);
  assert.equal(p.position.item, 0); assert.equal(p.sweep(), true);
  const ev = run(p, () => off, 20000, 616);
  assert.deepEqual(ev.filter((e) => e.type === 'itemDone').map((e) => e.item), [0]); assert.equal(p.position.item, 1);
  assert.equal(p.sweep(), false); run(p, () => off, 3000, 20632); assert.equal(p.position.item, 1);
});
test('looking away pauses a sweep', () => {
  const p = new Pacer([S('하나 둘 셋 넷 다섯 여섯 일곱 여덟 아홉 열 열하나 열둘 열셋 열넷.', true)], { unit: 'word' }); run(p, () => on, 600);
  assert.equal(p.sweep(), true);
  assert.equal(run(p, () => ({ moving: false, facing: false, key: false }), 5000, 616).length, 0);
});
