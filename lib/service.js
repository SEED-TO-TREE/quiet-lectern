// Run Quiet Lectern like an app: start it at login and keep it running (a macOS LaunchAgent).
//   node lib/service.js             show what would be done, change nothing
//   node lib/service.js --yes       install and start
//   node lib/service.js --remove --yes
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { execFileSync } from 'node:child_process';

export const LABEL = 'dev.lectern.server';
const x = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function plist({ node, server, port, log }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>${x(node)}</string><string>${x(server)}</string></array>
  <key>WorkingDirectory</key><string>${x(path.dirname(server))}</string>
  <key>EnvironmentVariables</key><dict><key>PORT</key><string>${x(port)}</string><key>PATH</key><string>${x(path.dirname(node))}:/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${x(log)}</string>
  <key>StandardErrorPath</key><string>${x(log)}</string>
</dict>
</plist>
`;
}
export const plistFile = () => path.join(os.homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);
export const installed = () => fs.existsSync(plistFile());

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const here = path.dirname(fileURLToPath(import.meta.url)); const server = path.join(here, '..', 'server.js');
  const file = plistFile(); const remove = process.argv.includes('--remove'), yes = process.argv.includes('--yes');
  const body = plist({ node: process.execPath, server: path.resolve(server), port: process.env.PORT || 5174, log: path.resolve(here, '..', 'data', 'server.log') });
  if (process.platform !== 'darwin') { console.log('This only works on macOS. On other systems start it with `npm start`.'); process.exit(1); }
  if (remove) {
    console.log(`Would stop Quiet Lectern from starting at login and delete:\n  ${file}`);
    if (!yes) { console.log('\nNothing changed. Run again with --yes to apply.'); process.exit(0); }
    try { execFileSync('launchctl', ['unload', '-w', file], { stdio: 'ignore' }); } catch { /* not loaded */ }
    if (fs.existsSync(file)) fs.rmSync(file); console.log('Removed.');
  } else {
    console.log(`Would write this login item and start it now:\n  ${file}\n\n${body}`);
    if (!yes) { console.log('Nothing changed. Run again with --yes to apply. (Stop any `npm start` first: only one server can use the port.)'); process.exit(0); }
    fs.mkdirSync(path.dirname(file), { recursive: true }); fs.mkdirSync(path.resolve(here, '..', 'data'), { recursive: true });
    try { execFileSync('launchctl', ['unload', file], { stdio: 'ignore' }); } catch { /* first time */ }
    fs.writeFileSync(file, body); execFileSync('launchctl', ['load', '-w', file]);
    console.log(`Installed. Quiet Lectern now starts at login: http://127.0.0.1:${process.env.PORT || 5174}\nRemove it with: npm run service:remove -- --yes`);
  }
}
