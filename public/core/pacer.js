// The pacer decides when the next word, sentence, table or code block appears.
// Nothing arrives unless the reader's mouth (or the space bar) asks for it, ink never runs faster
// than the reader's own setting, and it rests where a reader would: commas, sentence ends, paragraph ends.
// Pure: time only comes in through tick(nowMs, ...).
import { wordCost } from './typeset.js';

const REST = { comma: 140, sentence: 320, paragraph: 600 };
const FLOW_MS = 220;        // ease in and out when the mouth starts and stops
const ARM_MS = 250;         // a table or code block shows itself; the mouth (or space bar) rests this long before it can pull past it
const SWEEP = 3;            // a long exhale opens the rest of the paragraph this many times faster than ink

export class Pacer {
  constructor(items, { unit = 'paragraph', cps = 24 } = {}) {
    this.items = [...items]; this.unit = unit; this.cps = cps;
    this.i = 0; this.w = 0; this.acc = 0; this.flow = 0;
    this.latched = false; this.latchSrc = 'mouth'; this.pending = null; this.restUntil = -Infinity;
    this.last = null; this.lastActiveAt = -Infinity;
    this.contrib = { mouth: 0, hand: 0 }; this.plate = null;
    this.counts = { mouth: 0, hand: 0, breath: 0 }; this.finished = false; this._announced = false; this.sweeping = false;
  }
  // a long exhale: the rest of the paragraph the reader is in opens quickly, with no further pull. Never a table or code block,
  // and never a paragraph that has not been begun: a breath alone does not turn the page, starting one is the mouth's job.
  begun() { if (this.i >= this.items.length) return false; if (this.w > 0) return true; const prev = this.items[this.i - 1]; return !!prev && prev.kind !== 'plate' && prev.role !== 'title' && !prev.endsPara; }
  sweep() { if (this.i < this.items.length && this.items[this.i].kind !== 'plate' && this.begun()) { this.sweeping = true; return true; } return false; }
  get position() { return { item: this.i, word: this.w }; }
  setUnit(unit) { this.unit = unit; }
  setCps(cps) { this.cps = cps; }
  append(items) { this.items.push(...items); if (items.length) { this.finished = false; this._announced = false; } }
  _scale() { return Math.min(1.4, Math.sqrt(24 / (this.cps || 24))); }

  _next(by, now, rest, out) {
    out.push({ type: 'itemDone', item: this.i, by });
    if (by in this.counts) this.counts[by]++;
    this.i++; this.w = 0; this.acc = 0; this.contrib = { mouth: 0, hand: 0 }; this.plate = null;
    if (rest) this.restUntil = now + rest * this._scale();
    if (this.i >= this.items.length) this.finished = true;
  }

  skipToEnd() {
    const out = [];
    while (this.i < this.items.length) {
      const cur = this.items[this.i];
      if (cur.kind === 'plate') out.push({ type: 'plateOpen', item: this.i, by: 'hand' });
      else for (let k = this.w; k < cur.words.length; k++) out.push({ type: 'word', item: this.i, word: k });
      this._next(cur.role === 'title' ? 'auto' : 'hand', 0, 0, out);
    }
    this.latched = false; this.flow = 0; this.restUntil = -Infinity; this.sweeping = false;
    if (!this._announced) { this._announced = true; out.push({ type: 'finished' }); }
    return out;
  }

  tick(nowMs, { moving = false, facing = true, key = false } = {}) {
    const out = [];
    const dt = this.last === null ? 0 : Math.max(0, Math.min(100, nowMs - this.last)); this.last = nowMs;
    const active = key || (moving && facing);     // the space bar always works, the mouth only while facing the page
    const src = key ? 'hand' : 'mouth';
    if (active) this.lastActiveAt = nowMs;

    // chapter titles simply appear
    while (this.i < this.items.length && this.items[this.i].role === 'title') {
      const cur = this.items[this.i];
      for (let k = 0; k < cur.words.length; k++) out.push({ type: 'word', item: this.i, word: k });
      this._next('auto', nowMs, 0, out);
    }
    if (this.i >= this.items.length) {
      this.finished = true;                     // also true for a chapter with nothing to show: it must not block the next one
      if (!this._announced) { this._announced = true; out.push({ type: 'finished' }); }
      return out;
    }
    const cur = this.items[this.i];

    if (cur.kind === 'plate') {
      // It shows itself on arrival and the page holds there. Only a new pull, after a rest, goes on to the text below it.
      if (!this.plate) { this.plate = { seenAt: nowMs, rested: false }; out.push({ type: 'plateOpen', item: this.i, by: 'auto' }); }
      this.latched = false; this.pending = null; this.flow = 0; this.sweeping = false;
      if (nowMs - Math.max(this.lastActiveAt, this.plate.seenAt) >= ARM_MS) this.plate.rested = true;
      if (this.plate.rested && active) this._next(src, nowMs, 0, out);
    } else if (this.sweeping) {
      if (facing) {                              // it pauses while the reader looks away, like the mouth does
        this.acc += dt; const word = cur.words[this.w];
        if (this.acc >= wordCost(word, this.cps) / SWEEP) {
          this.acc = 0; out.push({ type: 'word', item: this.i, word: this.w }); this.w++;
          if (this.w >= cur.words.length) {
            const next = this.items[this.i + 1], last = cur.endsPara || !next || next.kind === 'plate';
            this._next('breath', nowMs, last ? REST.paragraph : 0, out);
            if (last) { this.sweeping = false; this.latched = false; this.pending = null; this.flow = 0; }
          }
        }
      }
    } else {
      const resting = nowMs < this.restUntil;
      // a pull made during a rest is remembered, so a tap is never lost; one made mid-passage is not queued
      if (this.unit !== 'word' && active && resting && !this.latched) { this.pending = src; }
      if (this.unit !== 'word' && !resting && (active || this.pending)) { this.latched = true; this.latchSrc = active ? src : this.pending; this.pending = null; }
      const drive = this.unit === 'word' ? active : (this.latched && (facing || this.latchSrc === 'hand' || key));
      this.flow += ((drive && !resting ? 1 : 0) - this.flow) * Math.min(1, dt / FLOW_MS);
      if (this.flow > 0.05 && !resting && drive) {
        const step = dt * this.flow; this.acc += step;
        this.contrib[this.unit === 'word' ? src : (active ? src : this.latchSrc)] += step;
        const word = cur.words[this.w];
        if (this.acc >= wordCost(word, this.cps)) {
          this.acc = 0; out.push({ type: 'word', item: this.i, word: this.w }); this.w++;
          if (/[,，:;]$/.test(word)) this.restUntil = nowMs + REST.comma * this._scale();
          if (this.w >= cur.words.length) {
            const by = this.contrib.hand > this.contrib.mouth ? 'hand' : 'mouth';
            if (this.unit === 'sentence' || cur.endsPara) this.latched = false;
            this._next(by, nowMs, cur.endsPara ? REST.paragraph : REST.sentence, out);
          }
        }
      }
    }
    if (this.finished && !this._announced) { this._announced = true; out.push({ type: 'finished' }); }
    return out;
  }
}
