// Add or remove Quiet Lectern's four Claude Code hooks in ~/.claude/settings.json.
//   node lib/install-hooks.js            show what would change, write nothing
//   node lib/install-hooks.js --yes      write (a backup copy is made first)
//   node lib/install-hooks.js --remove [--yes]
// Each hook posts the event to the local Quiet Lectern server. It has a 2 s timeout and continues on failure,
// so a session behaves the same whether Quiet Lectern is running or not.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';

export const EVENTS = ['SessionStart', 'UserPromptSubmit', 'Stop', 'SessionEnd'];
const isOurs = (group) => (group.hooks || []).some((h) => h.type === 'http' && /^http:\/\/127\.0\.0\.1:\d+\/hook$/.test(h.url || ''));

export function planInstall(settings, url) {
  const out = structuredClone(settings || {}); out.hooks = out.hooks || {};
  for (const e of EVENTS) {
    const groups = (out.hooks[e] || []).filter((g) => !isOurs(g));
    groups.push({ hooks: [{ type: 'http', url, timeout: 2, onFailure: 'continue' }] });
    out.hooks[e] = groups;
  }
  return out;
}
export function planRemove(settings) {
  const out = structuredClone(settings || {}); if (!out.hooks) return out;
  for (const e of Object.keys(out.hooks)) {
    out.hooks[e] = out.hooks[e].filter((g) => !isOurs(g));
    if (!out.hooks[e].length) delete out.hooks[e];
  }
  if (!Object.keys(out.hooks).length) delete out.hooks;
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json');
  const url = `http://127.0.0.1:${process.env.PORT || 5174}/hook`;
  const before = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const remove = process.argv.includes('--remove'), yes = process.argv.includes('--yes');
  const after = remove ? planRemove(before) : planInstall(before, url);
  console.log(`${file}\n\n"hooks" before:\n${JSON.stringify(before.hooks || {}, null, 2)}\n\n"hooks" after:\n${JSON.stringify(after.hooks || {}, null, 2)}\n`);
  if (JSON.stringify(before) === JSON.stringify(after)) console.log('Nothing to change.');
  else if (!yes) console.log('Nothing written. Run again with --yes to apply.');
  else {
    const backup = `${file}.lectern-backup-${new Date().toISOString().slice(0, 10)}`;
    if (fs.existsSync(file)) fs.copyFileSync(file, backup);
    fs.writeFileSync(file, JSON.stringify(after, null, 2) + '\n');
    console.log(`Written. Backup: ${backup}`);
  }
}
