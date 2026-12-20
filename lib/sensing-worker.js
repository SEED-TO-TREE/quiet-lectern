// Child process: owns the SmartSpectra SDK and the camera. Started by SensingProxy, talks over process.send.
// If the SDK's native code aborts, only this process dies.
import { createRequire } from 'node:module';
import { Sensing } from './sensing.js';
const require = createRequire(import.meta.url);

let sensing = null;
process.on('message', async (m) => {
  if (!m) return;
  if (m.type === 'start' && !sensing) {
    try {
      const sdk = require('@smartspectra/node-sdk'); const { Metrics } = require('@smartspectra/node-sdk/messages');
      sensing = new Sensing({
        SDK: sdk.SmartSpectraSDK, apiKey: m.apiKey, MetricType: sdk.MetricType, ValidationCode: sdk.ValidationCode,
        SmartSpectraErrorCode: sdk.SmartSpectraErrorCode, ProcessingStatus: sdk.ProcessingStatus, CameraSelection: sdk.CameraSelection,
        decode: (buf) => Metrics.toObject(Metrics.decode(buf), { longs: Number, enums: String, defaults: false, arrays: false }),
      });
      sensing.on('signal', (signal) => process.send({ type: 'signal', signal }));
      sensing.on('camera', (status) => process.send({ type: 'camera', status }));
      sensing.on('insight', () => process.send({ type: 'insight' }));
      await sensing.start();
    } catch (e) { process.send({ type: 'camera', status: { state: 'error', facing: true, reason: String(e && e.message ? e.message : e) } }); process.exit(0); }
  } else if (m.type === 'stop') { try { if (sensing) await sensing.stop(); } finally { process.exit(0); } }
});
process.on('disconnect', () => process.exit(0));        // the server went away: release the camera
