// Count breaths on the chest trace. One breath = the trace falls by `drop` from its peak of the last few seconds.
// This worked better on real recordings than counting baseline crossings, because the trace is not symmetric.
// Ordinary breathing never moves the page; it is drawn and counted. The same counter with a larger drop finds a long,
// deliberate exhale, which the reader uses to sweep in the rest of a paragraph.
export class BreathCounter {
  constructor({ drop = 2.5, windowMs = 6000, refractoryMs = 2000 } = {}) {
    Object.assign(this, { drop, windowMs, refractoryMs });
    this.recent = []; this.lastAt = -Infinity; this.count = 0;
  }
  push(tMs, value) {
    if (typeof value !== 'number' || Number.isNaN(value)) return false;
    this.recent.push([tMs, value]);
    while (this.recent.length && tMs - this.recent[0][0] > this.windowMs) this.recent.shift();
    let peak = -Infinity; for (const [, v] of this.recent) if (v > peak) peak = v;
    if (peak - value <= this.drop) return false;
    this.recent = [[tMs, value]];
    if (tMs - this.lastAt < this.refractoryMs) return false;
    this.lastAt = tMs; this.count++; return true;
  }
}
