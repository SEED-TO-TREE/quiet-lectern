// A small, read-only file browser, so results can be checked next to the book that describes them.
// Everything is confined to one root folder (the book's folder, or the home folder when choosing where
// a new book lives). Hidden files are never listed or opened, links are followed only if they stay inside.
import fs from 'node:fs'; import path from 'node:path';

const TEXT = new Set(['md', 'markdown', 'txt', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'json', 'jsonl', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'csv', 'tsv', 'html', 'htm', 'css', 'scss',
  'py', 'rb', 'go', 'rs', 'java', 'kt', 'swift', 'c', 'h', 'cc', 'cpp', 'hpp', 'm', 'mm', 'cs', 'php', 'sh', 'zsh', 'bash', 'sql', 'r', 'lua', 'xml', 'log', 'tex', 'ino', 'gradle', 'plist', 'diff', 'patch', 'lock']);
const BARE = new Set(['makefile', 'dockerfile', 'license', 'readme', 'gemfile', 'procfile']);
const IMAGE = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp']);
const SKIP = new Set(['node_modules', 'DerivedData', 'build', 'dist', '__pycache__', 'venv', 'target', 'Pods']);
const MAX_TEXT = 2 * 1024 * 1024;

export function kindOf(name) {
  const base = path.basename(name).toLowerCase(); const ext = base.includes('.') ? base.split('.').pop() : '';
  if (!ext) return BARE.has(base) ? 'text' : 'other';
  return TEXT.has(ext) ? 'text' : IMAGE.has(ext) ? 'image' : ext === 'pdf' ? 'pdf' : 'other';
}
const hidden = (p) => p.split(path.sep).some((part) => part.startsWith('.') && part !== '.' && part !== '..');

// Real path of p (absolute, or relative to root). Throws unless it stays inside root after resolving links.
function inside(root, p) {
  const realRoot = fs.realpathSync(root);
  const abs = path.resolve(realRoot, String(p || ''));
  let real = abs; try { real = fs.realpathSync(abs); } catch { /* missing: judged by its literal path */ }
  if (real !== realRoot && !real.startsWith(realRoot + path.sep)) throw new Error('outside the folder of this book');
  return { realRoot, real };
}

export function listDir(root, p) {
  const { realRoot, real } = inside(root, p);
  if (hidden(path.relative(realRoot, real))) throw new Error('this folder cannot be opened here');
  if (!fs.existsSync(real) || !fs.statSync(real).isDirectory()) throw new Error('not a folder');
  const dirs = [], files = [];
  for (const e of fs.readdirSync(real, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    let isDir = e.isDirectory(), isFile = e.isFile();
    if (e.isSymbolicLink()) { try { inside(realRoot, path.join(real, e.name)); const s = fs.statSync(path.join(real, e.name)); isDir = s.isDirectory(); isFile = s.isFile(); } catch { continue; } }
    if (isDir) dirs.push(e.name); else if (isFile) files.push({ name: e.name, kind: kindOf(e.name) });
  }
  const by = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
  dirs.sort(by); files.sort((a, b) => by(a.name, b.name));
  return { path: real, rel: path.relative(realRoot, real), parent: real === realRoot ? null : path.dirname(real), dirs, files };
}

// Real path of a file that may be shown (text or image), or throws.
export function resolveInside(root, p) {
  const { realRoot, real } = inside(root, p);
  if (hidden(path.relative(realRoot, real)) || kindOf(real) === 'other') throw new Error('this file cannot be opened here');
  if (!fs.existsSync(real) || !fs.statSync(real).isFile()) throw new Error('not a file');
  return real;
}
export function readText(root, p) {
  const real = resolveInside(root, p);
  if (kindOf(real) !== 'text') throw new Error('this file cannot be opened here');
  if (fs.statSync(real).size > MAX_TEXT) throw new Error('too large to show (over 2 MB)');
  const name = path.basename(real);
  return { name, ext: name.includes('.') ? name.split('.').pop().toLowerCase() : '', path: real, text: fs.readFileSync(real, 'utf8') };
}

// Files changed since a moment, newest first: "what did this session produce?"
export function recentFiles(root, sinceMs, { limit = 30, maxDepth = 6, maxEntries = 5000 } = {}) {
  const realRoot = fs.realpathSync(root); const out = []; let seen = 0;
  const walk = (dir, depth) => {
    let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (++seen > maxEntries) return;
      if (e.name.startsWith('.') || e.isSymbolicLink()) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP.has(e.name) && depth < maxDepth) walk(full, depth + 1); }
      else if (e.isFile()) { let m; try { m = fs.statSync(full).mtimeMs; } catch { continue; } if (m >= sinceMs) out.push({ path: path.relative(realRoot, full), name: e.name, kind: kindOf(e.name), mtime: m }); }
    }
  };
  walk(realRoot, 0);
  return out.sort((a, b) => b.mtime - a.mtime).slice(0, limit);
}
