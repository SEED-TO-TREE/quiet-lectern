// Who wants the camera. Several windows can be open at once (the app, a browser tab); the camera stays on
// while any of them holds it, and a window letting go only lets go for itself.
export class Leases {
  constructor({ ttlMs = 30 * 1000, now = () => Date.now() } = {}) { this.ttlMs = ttlMs; this.now = now; this.held = new Map(); this.off = false; }
  _id(id) { return typeof id === 'string' && id ? id.slice(0, 64) : 'unnamed'; }       // pages loaded before windows had names share one
  hold(id) { if (this.off) return false; this.held.set(this._id(id), this.now()); return true; }
  release(id) { this.held.delete(this._id(id)); }
  holders() { const t = this.now(); for (const [k, at] of this.held) if (t - at > this.ttlMs) this.held.delete(k); return [...this.held.keys()]; }
  // Turned off by hand: every window lets go, and none can take the camera back until it is turned on by hand.
  turnOff() { this.held.clear(); this.off = true; }
  turnOn() { this.off = false; }
  any() { return this.holders().length > 0; }
}
