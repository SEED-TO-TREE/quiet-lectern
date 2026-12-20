// First-run setup, so a fresh clone needs nothing but `npm install` and `npm start`:
// the page shows what is ready and what is missing, takes the Presage key, and can add or remove the Claude Code hooks.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { EVENTS, planInstall, planRemove } from './install-hooks.js';

export const settingsFile = () => path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json');
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } };

export function hooksInstalled(settings, port) {
  const url = `http://127.0.0.1:${port}/hook`; const h = (settings && settings.hooks) || {};
  return EVENTS.every((e) => (h[e] || []).some((g) => (g.hooks || []).some((x) => x.type === 'http' && x.url === url)));
}
export const hooksInstalledNow = (port) => hooksInstalled(readJson(settingsFile()), port);

// Add or remove the four hooks in the reader's Claude Code settings. A backup copy is made before the first change of the day.
export function setHooks(on, port) {
  const file = settingsFile(); const before = fs.existsSync(file) ? readJson(file) : {};
  const after = on ? planInstall(before, `http://127.0.0.1:${port}/hook`) : planRemove(before);
  if (JSON.stringify(before) === JSON.stringify(after)) return { changed: false, file };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const backup = `${file}.lectern-backup-${new Date().toISOString().slice(0, 10)}`;
  if (fs.existsSync(file) && !fs.existsSync(backup)) fs.copyFileSync(file, backup);
  fs.writeFileSync(file, JSON.stringify(after, null, 2) + '\n');
  return { changed: true, file, backup };
}

export function readKey(file) {
  if (!fs.existsSync(file)) return '';
  const m = fs.readFileSync(file, 'utf8').match(/^\s*(?:API_KEY|SMARTSPECTRA_API_KEY|PRESAGE_API_KEY)\s*=\s*(.+?)\s*$/m);
  return m ? m[1].replace(/^["']|["']$/g, '') : '';
}
// Put the Presage key in .env (readable only by this user). Other lines are kept.
export function writeKey(file, key) {
  const k = String(key || '').trim(); if (!k) throw new Error('empty key'); if (/[\r\n]/.test(k)) throw new Error('a key is one line');
  const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\n$/, '').split('\n') : [];
  const i = lines.findIndex((l) => /^\s*API_KEY\s*=/.test(l));
  if (i >= 0) lines[i] = `API_KEY=${k}`; else lines.push(`API_KEY=${k}`);
  fs.writeFileSync(file, lines.join('\n') + '\n', { mode: 0o600 }); fs.chmodSync(file, 0o600);
}
