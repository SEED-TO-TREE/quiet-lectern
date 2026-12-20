// The camera SDK runs in a process of its own. Its native code can abort the whole process (seen 2026-12-19: an OpenCV
// assertion when the camera's frame size changed under it), and that must not take the books, the hooks and any
// running session down with it. This class looks like Sensing to the server, and talks to lib/sensing-worker.js.
import { EventEmitter } from 'node:events';

export class SensingProxy extends EventEmitter {
  constructor({ apiKey, fork, unavailable = '' }) {
    super(); this.apiKey = apiKey; this.fork = fork; this.unavailable = unavailable;
    this.child = null; this.stopping = false; this.again = false; this.status = { state: 'off', facing: true };
  }
  _camera(patch) { this.status = { ...this.status, ...patch }; this.emit('camera', { ...this.status }); }

  async start() {
    if (this.child) { if (this.stopping && !this.again) { this.again = true; this._camera({ state: 'starting', reason: undefined, hint: undefined }); } return; }   // still letting go: start as soon as it has
    if (this.unavailable) return this._camera({ state: 'error', reason: this.unavailable });
    if (!this.apiKey) return this._camera({ state: 'error', reason: 'No API key. Paste one in Setup, or read with the space bar.' });
    const child = this.fork(); this.child = child; this.stopping = false;
    this._camera({ state: 'starting', reason: undefined, facing: true, hint: undefined });
    child.on('message', (m) => {
      if (!m || this.child !== child || this.stopping) return;      // nothing that was still on its way is shown after the camera was turned off
      if (m.type === 'signal') this.emit('signal', m.signal);
      else if (m.type === 'camera') { this.status = m.status; this.emit('camera', { ...m.status }); }
      else if (m.type === 'insight') this.emit('insight');
    });
    child.on('exit', (code, sig) => {
      if (this.child !== child) return; this.child = null;
      if (this.again) { this.again = false; this.start(); }
      else if (this.stopping) this._camera({ state: 'off', reason: undefined });
      else this._camera({ state: 'error', reason: `The camera stopped unexpectedly (${sig || `code ${code}`}). Your books are safe; open the book again to restart it.` });
    });
    child.on('error', () => { /* reported through exit */ });
    child.send({ type: 'start', apiKey: this.apiKey });
  }
  async stop() {
    const child = this.child; if (!child) { if (this.status.state !== 'off') this._camera({ state: 'off', reason: undefined }); return; }
    this.stopping = true; this.again = false; this._camera({ state: 'off', reason: undefined, hint: undefined });   // said at once; the process is gone a moment later
    try { child.send({ type: 'stop' }); } catch { /* already gone */ }
    await new Promise((resolve) => { const t = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } resolve(); }, 3000); child.once('exit', () => { clearTimeout(t); resolve(); }); try { child.kill(); } catch { resolve(); } });
  }
}
