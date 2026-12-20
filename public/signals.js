// Live signals panel: shows, as it happens, what the Presage SmartSpectra SDK is reading and how the page uses it.
// It exists so the sensing is visible (for a demo, and for trust): the mouth opening that pulls the text,
// the chest breathing trace, whether the reader faces the page, and how many samples arrive each second.
import { MouthDetector } from '/core/mouth.js';
import { BreathCounter } from '/core/breath.js';

const $ = (id) => document.getElementById(id);

// onSense: asks the page to turn the sensing on (with the reader's consent); resolves false when they decline.
export function mountSignals(es, { onSense = async () => true, onStop = () => {}, isPaused = () => false } = {}) {
  const panel = $('signals'), mc = $('sig-mouth'), bc = $('sig-breath'), video = $('sig-video');
  const mouth = new MouthDetector(), breath = new BreathCounter();
  let lastFaceAt = -1e9, opens = [], chest = [], stamps = [], cam = { state: 'off', facing: true }, raf = 0, stream = null, lastOpen = null;

  es.addEventListener('signal', (e) => {
    if (cam.state !== 'on' || asked === 'off' || isPaused()) return; const s = JSON.parse(e.data), now = performance.now(); stamps.push(now);
    if (typeof s.open === 'number') { mouth.push(now, s.open); lastOpen = s.open; lastFaceAt = now; opens.push([now, s.open, mouth.moving(now)]); }
    for (const v of s.chest || []) { breath.push(now, v); chest.push([now, v]); }
  });
  es.addEventListener('camera', (e) => { const was = cam.state; cam = JSON.parse(e.data); if (cam.state !== 'on') forget();
    if (cam.state === 'starting' && was !== 'starting' && !asked) startAt = performance.now();
    if (asked === 'off' ? cam.state === 'off' : cam.state !== 'off') asked = null; });
  // camera off, or reading paused: nothing is followed, and the traces are wiped so nothing looks as if it were
  let asked = null, askedAt = 0, startAt = 0;  // what the button was just pressed for ('on' or 'off'): shown at once, before the camera answers
  const say = (id, text) => { const e = $(id); if (e.textContent !== text) e.textContent = text; };   // a label rewritten under the pointer can swallow the press
  function forget() { opens = []; chest = []; stamps = []; breath.recent = []; mouth.buf = []; mouth.lastMoveAt = -Infinity; lastFaceAt = -1e9; }

  function plot(cv, pts, spanMs, color, { marks = null, floor = null } = {}) {
    const w = cv.clientWidth * 2, h = cv.clientHeight * 2; if (cv.width !== w) { cv.width = w; cv.height = h; }
    const g = cv.getContext('2d'), now = performance.now(); g.clearRect(0, 0, w, h); if (pts.length < 2) return;
    let lo = Infinity, hi = -Infinity; for (const p of pts) { if (p[1] < lo) lo = p[1]; if (p[1] > hi) hi = p[1]; }
    if (floor !== null) { lo = Math.min(lo, 0); hi = Math.max(hi, floor); } const span = Math.max(1e-6, hi - lo);
    const X = (t) => w - ((now - t) / spanMs) * w, Y = (v) => h - 8 - ((v - lo) / span) * (h - 16);
    if (marks) { g.fillStyle = marks; for (let i = 1; i < pts.length; i++) if (pts[i][2]) g.fillRect(X(pts[i - 1][0]), 0, Math.max(1, X(pts[i][0]) - X(pts[i - 1][0])), h); }
    g.strokeStyle = color; g.lineWidth = 3; g.lineJoin = 'round'; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1])))); g.stroke();
  }
  function frame() {
    const now = performance.now(), paused = isPaused(), state = asked === 'off' ? 'off' : asked === 'on' && cam.state !== 'on' ? 'starting' : cam.state, on = state === 'on', live = on && !paused; if (asked && now - askedAt > 12000) asked = null; if (!live) { forget(); previewAt = now; }
    panel.classList.toggle('idle', !live); opens = opens.filter((p) => now - p[0] < 10000); chest = chest.filter((p) => now - p[0] < 20000); stamps = stamps.filter((t) => now - t < 1000);
    const css = getComputedStyle(panel); const accent = css.getPropertyValue('--accent').trim() || '#b8522f';
    plot(mc, opens, 10000, accent, { marks: 'rgba(184,82,47,.16)', floor: 0.02 }); plot(bc, chest, 20000, css.getPropertyValue('--fg').trim() || '#ddd');
    const moving = mouth.moving(now);
    const flowing = stamps.length > 0;            // "live" only while samples are actually arriving
    $('sig-state').textContent = live ? (flowing ? 'live' : 'no data') : on ? 'paused' : state; $('sig-state').className = live && flowing ? 'badge on' : 'badge';
    $('sig-hint').textContent = on ? (paused ? 'Paused: your mouth and breath are not followed. P or Space to go on.' : cam.hint || '') : state === 'starting' ? 'The camera takes about 20 seconds to start. Space works meanwhile.' : (state === 'error' && cam.reason) || 'The camera is off. Nothing is being read.';
    const seen = now - lastFaceAt < 1500;        // landmarks stop arriving when no face is in view
    $('sig-mouth-v').textContent = !on ? 'camera off' : paused ? 'paused' : !seen ? 'no face in view' : `${lastOpen.toFixed(3)} of face height · ${moving ? 'pulling' : 'still'}`;
    $('sig-mouth-v').classList.toggle('hot', moving && seen && live);
    $('sig-breath-v').textContent = !on ? 'camera off' : paused ? 'paused' : `${breath.count} breath${breath.count === 1 ? '' : 's'} counted`;
    $('sig-rate').textContent = !live ? '' : `${stamps.length} samples/s · facing the page: ${cam.facing === false ? 'no' : 'yes'}`;
    // the preview shares the camera with the SDK; if the signals stop while it is on, it is the preview's fault: turn it off
    if (stream && live && now - previewAt > 4000 && !flowing) { $('sig-preview').checked = false; preview(false); $('sig-hint').textContent = 'The camera preview stopped the signals, so it was turned off.'; }
    $('sig-power').className = state; say('sig-power-t', on ? 'Turn the camera off' : state === 'starting' ? `Starting… ${Math.floor((now - startAt) / 1000)} s · press to cancel` : 'Turn the camera on');
    if (want && live && stamps.length > 10) { want = false; preview(true); }
    else if (want && state === 'starting') $('sig-hint').textContent = 'starting (about 20 seconds): the picture appears as soon as your face and breathing are being read';
    raf = requestAnimationFrame(frame);
  }
  // "show the camera" also means "read me": the sensing is turned on first, and the picture joins once samples arrive,
  // so the picture never takes the camera before the SDK has it.
  let previewAt = 0, want = false;
  async function wantPreview(on) {
    want = on; if (!on) return preview(false);
    if (!(await onSense())) { want = false; $('sig-preview').checked = false; }
  }
  async function preview(on) {
    previewAt = performance.now();
    if (!on) { if (stream) stream.getTracks().forEach((t) => t.stop()); stream = null; video.srcObject = null; video.hidden = true; return; }
    // Ask for exactly the picture the SDK already uses. A different size makes the camera switch formats under the SDK,
    // which stops its signals (and once crashed its native code).
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { width: { exact: 1280 }, height: { exact: 720 }, frameRate: 30 } }); video.srcObject = stream; video.hidden = false; }
    catch { $('sig-preview').checked = false; $('sig-hint').textContent = 'the browser did not allow the camera preview'; }
  }
  $('sig-preview').onchange = (e) => wantPreview(e.target.checked);
  const open = () => { panel.hidden = false; cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); onSense(); };
  const close = () => { panel.hidden = true; cancelAnimationFrame(raf); $('sig-preview').checked = false; want = false; preview(false); };
  $('sig-power').onclick = async () => {
    const b = $('sig-power'), running = asked ? asked === 'on' : ['on', 'starting'].includes(cam.state); b.blur(); askedAt = performance.now();
    if (running) { asked = 'off'; cam = { ...cam, state: 'off' }; forget(); want = false; $('sig-preview').checked = false; preview(false); onStop(); }
    else { asked = 'on'; startAt = askedAt; if (!(await onSense())) asked = null; }
  };
  $('sig-close').onclick = () => { close(); const r = $('reader'); r.classList.remove('with-signals'); r.classList.toggle('no-tree', r.classList.contains('files-off')); };
  return { toggle: () => (panel.hidden ? open() : close()), close, isOpen: () => !panel.hidden };
}
