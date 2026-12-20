// Is the mouth moving? Input is one number per camera frame: lip gap divided by face height.
// SDK landmarks are whole pixels, so a single frame says little; the detector looks at the spread
// over a short window, and also accepts a mouth simply held a little open.
export class MouthDetector {
  constructor({ threshold = 0.006, windowMs = 600, graceMs = 350, openFactor = 1.5 } = {}) {
    Object.assign(this, { threshold, windowMs, graceMs, openFactor });
    this.buf = []; this.lastMoveAt = -Infinity;
  }
  push(tMs, open) {
    if (typeof open !== 'number' || Number.isNaN(open)) return;
    this.buf.push([tMs, open]);
    while (this.buf.length && tMs - this.buf[0][0] > this.windowMs) this.buf.shift();
    if (this.range() > this.threshold || open > this.threshold * this.openFactor) this.lastMoveAt = tMs;
  }
  range() {
    if (this.buf.length < 4) return 0;
    let lo = Infinity, hi = -Infinity;
    for (const [, o] of this.buf) { if (o < lo) lo = o; if (o > hi) hi = o; }
    return hi - lo;
  }
  moving(nowMs) { return nowMs - this.lastMoveAt < this.graceMs; }
  stillFor(nowMs) { return nowMs - this.lastMoveAt; }
}
