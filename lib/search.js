// Find in the folder of a book: file names and lines of text that contain the words, without regard to case.
// Read-only, and it stays out of the same places the file list does: hidden entries, links, dependency folders.
import fs from 'node:fs'; import path from 'node:path';
import { kindOf } from './fsbrowse.js';

const SKIP = new Set(['node_modules', 'DerivedData', 'build', 'dist', '__pycache__', 'venv', 'target', 'Pods']);
const MAX_FILE = 1024 * 1024, WIDTH = 200;

function clip(line, at, len) {
  const text = line.replace(/\t/g, '  ').trimEnd(); if (text.length <= WIDTH) return text.trimStart();
  const from = Math.max(0, Math.min(at - 60, text.length - WIDTH + 1)), cut = text.slice(from, from + WIDTH - 1 - (from ? 1 : 0));
  return `${from ? '…' : ''}${cut}${from + cut.length < text.length ? '…' : ''}`.slice(0, WIDTH + 2);
}

export function searchFiles(root, query, { limit = 200, maxEntries = 8000, maxDepth = 8 } = {}) {
  const q = String(query || '').trim().toLowerCase(), out = { names: [], hits: [], truncated: false };
  if (q.length < 2) return out;
  const realRoot = fs.realpathSync(root); let seen = 0;
  const walk = (dir, depth) => {
    let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
    for (const e of entries.filter((x) => x.isFile())) {
      if (out.truncated) return; if (++seen > maxEntries) { out.truncated = true; return; }
      if (e.name.startsWith('.')) continue;
      const kind = kindOf(e.name); if (kind === 'other') continue;
      const full = path.join(dir, e.name), rel = path.relative(realRoot, full).split(path.sep).join('/');
      if (e.name.toLowerCase().includes(q) && out.names.length < 50) out.names.push(rel);
      if (kind !== 'text') continue;
      let text; try { if (fs.statSync(full).size > MAX_FILE) continue; text = fs.readFileSync(full, 'utf8'); } catch { continue; }
      if (!text.toLowerCase().includes(q)) continue;
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const at = lines[i].toLowerCase().indexOf(q); if (at < 0) continue;
        if (out.hits.length >= limit) { out.truncated = true; return; }
        out.hits.push({ path: rel, line: i + 1, text: clip(lines[i], at, q.length) });
      }
    }
    for (const e of entries.filter((x) => x.isDirectory())) {
      if (out.truncated) return;
      if (e.name.startsWith('.') || SKIP.has(e.name) || depth >= maxDepth) continue;
      walk(path.join(dir, e.name), depth + 1);
    }
  };
  walk(realRoot, 0);
  return out;
}
