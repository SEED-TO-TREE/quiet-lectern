// Put Quiet Lectern in the Applications folder: Quiet Lectern.app starts the server if it is not running and shows the page
// in a window of its own (macos/QuietLectern.swift). Without a Swift compiler it falls back to opening the browser.
//   node lib/app-install.js             show what would be done, change nothing
//   node lib/app-install.js --yes       build ~/Applications/Quiet Lectern.app
//   node lib/app-install.js --remove --yes
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { execFileSync } from 'node:child_process';

const sh = (s) => String(s).replace(/(["\\$`])/g, '\\$1');       // safe inside double quotes in bash

export function launcher({ dir, node, port }) {
  const url = `http://127.0.0.1:${port}`;
  return `#!/bin/bash
# Quiet Lectern: start the local server if it is not answering, then open the page.
if ! curl -s -o /dev/null --max-time 1 "${url}/api/state"; then
  cd "${sh(dir)}" || exit 1
  mkdir -p data
  PORT=${port} nohup "${sh(node)}" server.js >> data/server.log 2>&1 &
  for i in $(seq 1 60); do curl -s -o /dev/null --max-time 1 "${url}/api/state" && break; sleep 0.25; done
fi
open "${url}/"
`;
}
export function infoPlist() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Quiet Lectern</string>
  <key>CFBundleDisplayName</key><string>Quiet Lectern</string>
  <key>CFBundleIdentifier</key><string>dev.lectern.app</string>
  <key>CFBundleVersion</key><string>0.1.0</string>
  <key>CFBundleShortVersionString</key><string>0.1.0</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>quiet-lectern</string>
  <key>CFBundleIconFile</key><string>icon</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>NSMicrophoneUsageDescription</key><string>Quiet Lectern listens only while the dictation button is on, to type what you say into the reply box. Speech is turned into text on this Mac; audio is never stored or sent anywhere.</string>
  <key>NSSpeechRecognitionUsageDescription</key><string>Quiet Lectern turns what you say into text on this Mac while the dictation button is on. Nothing is sent to Apple or anyone else.</string>
  <key>NSCameraUsageDescription</key><string>Quiet Lectern watches your mouth and your breathing so the page moves at your pace. Video is never stored.</string>
</dict>
</plist>
`;
}
export const appDir = () => path.join(os.homedir(), 'Applications', 'Quiet Lectern.app');
// the app's own program, when the native app is installed: the server uses it to speak as Quiet Lectern
// It was called Clibrary until 2026-12-20 (and Lectern before that): an app installed under an earlier name still works until it is installed again.
export const FORMER = [['Clibrary.app', 'clibrary'], ['Lectern.app', 'lectern']];
export function helperPath(app = appDir()) {
  for (const [dir, exe] of [[app, 'quiet-lectern'], ...FORMER.map(([name, exe]) => [path.join(path.dirname(app), name), exe])])
    if (fs.existsSync(path.join(dir, 'Contents', 'Resources', 'config.json')) && fs.existsSync(path.join(dir, 'Contents', 'MacOS', exe))) return path.join(dir, 'Contents', 'MacOS', exe);
  return null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const here = path.dirname(fileURLToPath(import.meta.url)); const root = path.resolve(here, '..'); const app = appDir();
  const remove = process.argv.includes('--remove'), yes = process.argv.includes('--yes');
  if (process.platform !== 'darwin') { console.log('The app icon is for macOS. Elsewhere, start it with `npm start` and open the address it prints.'); process.exit(1); }
  if (remove) {
    console.log(`Would delete ${app}`); if (!yes) { console.log('Nothing changed. Run again with --yes to apply.'); process.exit(0); }
    fs.rmSync(app, { recursive: true, force: true }); console.log('Removed.');
  } else {
    console.log(`Would build ${app}\n  It starts the server in ${root} when needed and opens http://127.0.0.1:${process.env.PORT || 5174}/`);
    if (!yes) { console.log('Nothing changed. Run again with --yes to apply.'); process.exit(0); }
    fs.rmSync(app, { recursive: true, force: true });
    // the app was called Lectern before it had its own name: an earlier build of it is replaced, not left beside this one
    for (const [name, exe] of FORMER) {
      const former = path.join(path.dirname(app), name);
      if (fs.existsSync(path.join(former, 'Contents', 'MacOS', exe))) { fs.rmSync(former, { recursive: true, force: true }); console.log(`Removed the earlier build: ${former}`); }
    }
    fs.mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true }); fs.mkdirSync(path.join(app, 'Contents', 'Resources'), { recursive: true });
    fs.writeFileSync(path.join(app, 'Contents', 'Info.plist'), infoPlist());
    const exe = path.join(app, 'Contents', 'MacOS', 'quiet-lectern'); const port = Number(process.env.PORT || 5174);
    // a real window of its own when the Swift compiler is there (Xcode command line tools); otherwise a launcher that opens the browser
    let native = false;
    try {
      execFileSync('swiftc', ['-O', '-o', exe, path.join(root, 'macos', 'QuietLectern.swift')], { stdio: ['ignore', 'ignore', 'pipe'] });
      fs.writeFileSync(path.join(app, 'Contents', 'Resources', 'config.json'), JSON.stringify({ dir: root, node: process.execPath, port }));
      native = true;
    } catch (e) {
      console.log('The Swift compiler was not available, so the icon will open Quiet Lectern in your browser instead of a window of its own.\n  (Install it with: xcode-select --install)');
      fs.writeFileSync(exe, launcher({ dir: root, node: process.execPath, port }), { mode: 0o755 }); fs.chmodSync(exe, 0o755);
    }
    // icon: the PNG in assets/ is cut to the sizes macOS wants, with tools every Mac has
    const set = path.join(os.tmpdir(), `lectern-${process.pid}.iconset`); fs.mkdirSync(set, { recursive: true });
    try {
      for (const [n, px] of [['16x16', 16], ['16x16@2x', 32], ['32x32', 32], ['32x32@2x', 64], ['128x128', 128], ['128x128@2x', 256], ['256x256', 256], ['256x256@2x', 512], ['512x512', 512], ['512x512@2x', 1024]])
        execFileSync('sips', ['-z', String(px), String(px), path.join(root, 'assets', 'icon.png'), '--out', path.join(set, `icon_${n}.png`)], { stdio: 'ignore' });
      execFileSync('iconutil', ['-c', 'icns', set, '-o', path.join(app, 'Contents', 'Resources', 'icon.icns')]);
    } catch (e) { console.log('The icon could not be built; the app still works. ' + e.message); }
    fs.rmSync(set, { recursive: true, force: true });
    // sealed with a local signature so macOS treats it as one app: its own notifications, its own camera permission
    if (native) try { execFileSync('codesign', ['--force', '--sign', '-', app], { stdio: 'ignore' }); } catch (e) { console.log('The app could not be signed locally; notifications may show another sender. ' + e.message); }
    console.log(`Built. Open it from ${app} (or Spotlight: "Quiet Lectern"), and drag it to the Dock to keep it there.\nRemove it with: npm run app:remove -- --yes`);
  }
}
