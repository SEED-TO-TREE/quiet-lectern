// Camera sensing. Wraps the SmartSpectra Node SDK and reduces what it produces to two things:
// one number for how open the mouth is, and the chest breathing trace.
// Landmark arrays never leave this module. No video is stored. Telemetry is off.
// Only FACE_LANDMARKS and the two breathing traces are requested: requesting BREATHING_RATE or
// PULSE_RATE makes the SDK send those values to Presage's LLM service on its own (measured 2026-12-18).
import { EventEmitter } from 'node:events';

const dist = (a, b) => Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0));

// plain metrics object -> { open, chest }
// open = gap between the inner lips (points 13, 14) over face height (points 10, 152), or null without a face.
export function reduceMetrics(m) {
  const out = { open: null, chest: [] };
  if (!m || typeof m !== 'object') return out;
  const marks = (m.face && m.face.landmarks) || [];
  const last = marks.length ? marks[marks.length - 1].value : null;
  if (Array.isArray(last) && last.length > 152 && last[10] && last[152] && last[13] && last[14]) {
    const h = dist(last[10], last[152]);
    if (h > 0) out.open = dist(last[13], last[14]) / h;
  }
  for (const s of (m.breathing && m.breathing.upperTrace) || []) if (typeof s.value === 'number') out.chest.push(s.value);
  return out;
}

const nameOf = (obj, v) => (obj && Object.keys(obj).find((k) => obj[k] === v)) || String(v);

export class Sensing extends EventEmitter {
  constructor({ SDK, apiKey, MetricType = {}, ValidationCode = {}, SmartSpectraErrorCode = {}, ProcessingStatus = {}, CameraSelection = null, decode = (x) => x, unavailable = '' }) {
    super(); this.unavailable = unavailable;
    Object.assign(this, { SDK, apiKey, MetricType, ValidationCode, SmartSpectraErrorCode, ProcessingStatus, CameraSelection, decode });
    this.sdk = null; this.status = { state: 'off', facing: true };
  }
  _camera(patch) { this.status = { ...this.status, ...patch }; this.emit('camera', { ...this.status }); }

  async start() {
    if (this.sdk) return;
    if (this.unavailable) return this._camera({ state: 'error', reason: this.unavailable });
    if (!this.apiKey) return this._camera({ state: 'error', reason: 'No API key. Put API_KEY=... in the .env file, or read with the space bar.' });
    this._camera({ state: 'starting', reason: undefined, facing: true, hint: undefined });
    try {
      const M = this.MetricType;
      const sdk = new this.SDK({
        apiKey: this.apiKey,
        requestedMetrics: [M.CHEST_BREATHING, M.ABDOMEN_BREATHING, M.FACE_LANDMARKS],
        enableTelemetry: false,
      });
      this.sdk = sdk; const t0 = Date.now();
      sdk.on('processingStatus', (s) => { if (nameOf(this.ProcessingStatus, s) === 'kRunning') this._camera({ state: 'on' }); });
      sdk.on('validationStatus', (code, _ts, hint) => {
        const name = nameOf(this.ValidationCode, code);
        const facing = !/FaceNotForward|NoFace/.test(name);
        if (facing !== this.status.facing || hint !== this.status.hint) this._camera({ facing, hint });
      });
      sdk.on('metrics', (buf) => {
        let m; try { m = this.decode(buf); } catch { return; }
        if (this.status.state !== 'on') this._camera({ state: 'on' });
        this.emit('signal', { t: (Date.now() - t0) / 1000, ...reduceMetrics(m) });
      });
      // Should never fire with the metrics requested above. If it does, say so loudly: it means values left the machine.
      sdk.on('insight', () => this.emit('insight'));
      sdk.on('error', (code, message, retryable) => {
        if (retryable) return;
        const name = nameOf(this.SmartSpectraErrorCode, code);
        setTimeout(() => this._fail(`${name}: ${message}`), 0);
      });
      sdk.useCamera(this.CameraSelection ? this.CameraSelection.default : undefined, { width: 1280, height: 720, fps: 30 });
      sdk.start();
    } catch (e) {
      await this._fail(e && e.message ? e.message : String(e));
    }
  }
  async _down() {
    const sdk = this.sdk; this.sdk = null; if (!sdk) return;
    try { if (sdk.stopAsync) await sdk.stopAsync(); else if (sdk.stop) await sdk.stop(); } catch { /* already down */ }
    try { if (sdk.destroy) await sdk.destroy(); } catch { /* ignore */ }
  }
  async _fail(reason) { await this._down(); this._camera({ state: 'error', reason }); }
  async stop() { await this._down(); this._camera({ state: 'off', reason: undefined }); }
}
