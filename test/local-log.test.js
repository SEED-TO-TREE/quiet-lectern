// Local only: checks the mouth detector against a real recording when one exists on this machine.
// Recordings are never committed.
import { test } from 'node:test'; import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { MouthDetector } from '../public/core/mouth.js';
const log = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'SDKExplorer', 'logs', 'session_2026-12-18T06-32-51-197Z.jsonl');

test('real recording: silent mouthing is detected, eyes-only reading is not', { skip: !fs.existsSync(log) }, () => {
  const d = new MouthDetector(); const hit = { mouthing: [0, 0], eyes: [0, 0] };
  for (const line of fs.readFileSync(log, 'utf8').split('\n')) {
    if (!line) continue; const e = JSON.parse(line); if (e.kind !== 'metrics') continue;
    for (const l of (e.m.face || {}).landmarks || []) {
      if (typeof l.mouthOpen !== 'number') continue;
      const t = e.t * 1000; d.push(t, l.mouthOpen);
      const k = e.t >= 52 && e.t < 63 ? 'mouthing' : e.t >= 67 && e.t < 80 ? 'eyes' : null;
      if (k) { hit[k][1]++; if (d.moving(t)) hit[k][0]++; }
    }
  }
  const frac = (k) => hit[k][0] / hit[k][1];
  assert.ok(frac('mouthing') > 0.6, `mouthing ${frac('mouthing').toFixed(2)}`);
  assert.ok(frac('eyes') < 0.15, `eyes ${frac('eyes').toFixed(2)}`);
});
