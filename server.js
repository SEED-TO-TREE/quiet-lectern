// Quiet Lectern: local server. Listens on 127.0.0.1 only.
// - opens the Mac camera through the SmartSpectra Node SDK and streams two numbers to the page
// - receives Claude Code hook events and keeps them as books and chapters
// - serves the bookshelf and the reading page
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
import { fork } from 'node:child_process';
import { loadApiKey } from './lib/env.js'; import { SensingProxy } from './lib/sensing-proxy.js';
import { Library } from './lib/library.js'; import { Leases } from './lib/leases.js';
import { AgentRunner } from './lib/agent.js'; import { Commands } from './lib/commands.js';
import { listDir, readText, resolveInside, recentFiles } from './lib/fsbrowse.js';
import { searchFiles } from './lib/search.js'; import { Titles } from './lib/titles.js';
import { allowed } from './lib/guard.js';
import { noticeFor, deliver } from './lib/notify.js';
import { readBody, readBytes } from './lib/body.js'; import { saveImage } from './lib/attachments.js';
import { hooksInstalledNow, setHooks, writeKey, settingsFile } from './lib/setup.js';
import { installed as serviceInstalled } from './lib/service.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const PORT = Number(process.env.PORT || 5174), HOST = '127.0.0.1';
const DEMO = process.env.LECTERN_DEMO === '1';       // demo/start.sh: a second shelf for filming, which must never touch ~/.claude
const PUBLIC = path.join(here, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
// browser builds of the two page libraries, served from node_modules (resolved next to each package's main file)
const VENDOR = { '/vendor/marked.js': ['marked', 'marked.esm.js'], '/vendor/purify.js': ['dompurify', 'purify.es.mjs'] };
const HLJS = path.join(here, 'node_modules', '@highlightjs', 'cdn-assets', 'es', 'highlight.min.js');

// ---------- sensing ----------
function makeSensing() {
  // The SDK is only checked for here; it is loaded and run in a child process (lib/sensing-worker.js),
  // so a crash inside its native code cannot stop this server.
  let unavailable = '';
  try { require.resolve('@smartspectra/node-sdk'); } catch { unavailable = 'The SmartSpectra SDK is not installed on this machine (it needs macOS on Apple Silicon).'; }
  return new SensingProxy({ apiKey: loadApiKey(), unavailable, fork: () => fork(path.join(here, 'lib', 'sensing-worker.js'), [], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] }) });
}
const sensing = makeSensing();

// ---------- SSE ----------
const clients = new Set();
export function broadcast(type, data) {
  const payload = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(payload);
}
sensing.on('signal', (s) => { lastSignalWanted = Date.now(); broadcast('signal', s); });
sensing.on('camera', (c) => broadcast('camera', c));
sensing.on('insight', () => console.error('[lectern] WARNING: the SDK produced an Insight. Values were sent to Presage LLM service. This should not happen with the requested metrics.'));

// Credit guard: the camera turns itself off when no reading page has asked for it for 10 minutes.
let lastKeepAlive = 0, lastSignalWanted = 0;
setInterval(() => { if (['on', 'starting'].includes(sensing.status.state) && (Date.now() - lastKeepAlive > 10 * 60 * 1000 || !cameraLeases.any())) sensing.stop(); }, 5 * 1000).unref();

// ---------- helpers ----------
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };
const parseJson = (s) => { try { return s ? JSON.parse(s) : {}; } catch { return null; } };
function localOnly(req) { const h = String(req.headers.host || '').split(':')[0]; return h === '127.0.0.1' || h === 'localhost'; }

// ---------- routes ----------
export const routes = [];   // { method, match: (pathname) => params|null, handle(req, res, params, url) }
const route = (method, pattern, handle) => {
  const keys = []; const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, match: (p) => { const m = p.match(re); return m ? Object.fromEntries(keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) : null; }, handle });
};

// Quiet Lectern.app listens here too (app=1) and says whether macOS lets it notify; it is the only one that posts notices
const appListeners = new Set(); const announce = (n) => { if (n) note(deliver(n, { apps: appListeners }) ? 'notice-via-app' : 'notice-not-shown'); };
route('GET', '/events', (req, res, _p, url) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.write(': connected\n\n');
  if (url.searchParams.get('app') === '1') {             // the app wants notices only, not the page's events
    if (url.searchParams.get('notify') === '1') appListeners.add(res);
    const beat = setInterval(() => res.write(': still here\n\n'), 20000); req.on('close', () => { clearInterval(beat); appListeners.delete(res); }); return;
  }
  clients.add(res); req.on('close', () => clients.delete(res));
  res.write(`event: camera\ndata: ${JSON.stringify(sensing.status)}\n\n`);
  res.write(`event: library\ndata: ${JSON.stringify(shelf(library.list()))}\n\n`);
});
route('GET', '/api/state', (req, res) => json(res, 200, { camera: sensing.status, hasKey: !!sensing.apiKey, canSend: !!runner, home: process.env.HOME || '' }));
// Several windows can be open (the app, a browser tab). Each holds the camera under its own name;
// it is switched off only when the last one lets go, so one window cannot take it from another.
const cameraLeases = new Leases();
const who = async (req, url) => url.searchParams.get('client') || (parseJson(await readBody(req, 1024).catch(() => '')) || {}).client;
// "Off" in the Signals panel (all=1) is different: it means off, whatever other windows want, until someone turns it on by hand (by=hand).
route('POST', '/api/camera/start', async (req, res, _p, url) => { if (url.searchParams.get('by') === 'hand') cameraLeases.turnOn(); if (cameraLeases.hold(await who(req, url))) { lastKeepAlive = Date.now(); await sensing.start(); } json(res, 200, sensing.status); });
route('POST', '/api/camera/keepalive', async (req, res, _p, url) => { if (cameraLeases.hold(await who(req, url))) lastKeepAlive = Date.now(); json(res, 200, {}); });
route('POST', '/api/camera/stop', async (req, res, _p, url) => { if (url.searchParams.get('all') === '1') cameraLeases.turnOff(); else cameraLeases.release(await who(req, url)); if (!cameraLeases.any()) await sensing.stop(); json(res, 200, sensing.status); });
// ---------- books ----------
const library = new Library({ file: process.env.LECTERN_DATA || path.join(here, 'data', 'library.json') });
// A book's name: the one the reader gave it, else the title Claude Code keeps for the session. Read, never written or summarized here.
const titles = new Titles();
const nameOf = (b) => b.name || (b.kind === 'loose' ? '' : titles.of(b.id));
const shelf = (list) => list.map((b) => ({ ...b, name: nameOf(b) }));
library.on('change', (list) => broadcast('library', shelf(list)));

// A small trail of what happened to the shelf (event name, short id, time: never any text), so a book that
// appears or disappears can be explained afterwards. Kept to the last few hundred lines in data/events.log.
const trailFile = path.join(here, 'data', 'events.log'); let trail = [];
try { trail = fs.readFileSync(trailFile, 'utf8').split('\n').filter(Boolean).slice(-400); } catch { /* first run */ }
function note(what, id = '', extra = '') {
  trail.push(`${new Date().toISOString()} ${what} ${String(id).slice(0, 8)} ${extra}`.trim()); if (trail.length > 400) trail = trail.slice(-400);
  try { fs.mkdirSync(path.dirname(trailFile), { recursive: true }); fs.writeFileSync(trailFile, trail.join('\n') + '\n'); } catch { /* not worth failing for */ }
}
note('server-start');
// Claude Code hooks post here. Always answer 200 with an empty object: a reading tool must never block a session.
route('POST', '/hook', async (req, res) => {
  let body = null; try { body = parseJson(await readBody(req)); } catch { /* too large: ignore */ }
  try { const had = body && library.get(body.session_id) ? library.get(body.session_id).chapters.length : -1; library.applyHook(body);
    const nowBook = body && library.get(body.session_id); if (nowBook && had >= 0 && nowBook.chapters.length > had) announce(noticeFor('chapter', nowBook, { focused, enabled: settings.notify }));
    if (body && body.hook_event_name) note(`hook:${body.hook_event_name}`, body.session_id, `${body.source || body.reason || ''} chapters ${had}->${library.get(body.session_id) ? library.get(body.session_id).chapters.length : 'gone'}`); } catch { /* never fail a hook */ }
  json(res, 200, {});
});
// Pasted or piped text becomes a chapter of "Loose pages".  curl --data-binary @- 127.0.0.1:5174/text
route('POST', '/text', async (req, res) => {
  const text = await readBody(req, 4 * 1024 * 1024); if (!text.trim()) return json(res, 400, { error: 'empty' });
  const c = library.addLoose(text); json(res, 200, { chapter: c.id });
});
route('GET', '/api/library', (req, res) => json(res, 200, shelf(library.list())));
route('GET', '/api/books/:id', (req, res, { id }) => { const b = library.get(id); b ? json(res, 200, { ...b, name: nameOf(b) }) : json(res, 404, { error: 'no such book' }); });
// the reader's own name for a book; an empty name gives the book back the name its session has
route('POST', '/api/books/:id/name', async (req, res, { id }) => {
  const b = parseJson(await readBody(req, 2048).catch(() => '')) || {};
  json(res, library.rename(id, typeof b.name === 'string' ? b.name : '') ? 200 : 404, {});
});
route('POST', '/api/books/:id/progress', async (req, res, { id }) => {
  const b = parseJson(await readBody(req)) || {};
  json(res, library.setProgress(id, b.chapter, b.position || null, b.stats || undefined) ? 200 : 404, {});
});
route('POST', '/api/books/:id/reply', async (req, res, { id }) => {
  const b = parseJson(await readBody(req)) || {};
  json(res, library.reply(id, b.chapter, b.text) ? 200 : 404, {});
});
route('DELETE', '/api/books/:id', (req, res, { id }) => { const b = library.get(id); note('removed-from-page', id, b ? `chapters ${b.chapters.length}` : 'missing'); json(res, library.remove(id) ? 200 : 404, {}); });
route('DELETE', '/api/library', (req, res) => { note('cleared-from-page'); library.clear(); json(res, 200, {}); });

// ---------- settings kept on this Mac, and which book is open in front of the reader ----------
const prefsFile = path.join(here, 'data', 'settings.json'); let settings = { notify: true };
try { settings = { ...settings, ...JSON.parse(fs.readFileSync(prefsFile, 'utf8')) }; } catch { /* defaults */ }
let focused = null, focusedAt = 0;
route('GET', '/api/settings', (req, res) => json(res, 200, settings));
route('POST', '/api/settings', async (req, res) => {
  const b = parseJson(await readBody(req, 4096)) || {}; if (typeof b.notify === 'boolean') settings.notify = b.notify;
  try { fs.mkdirSync(path.dirname(prefsFile), { recursive: true }); fs.writeFileSync(prefsFile, JSON.stringify(settings)); } catch { /* keep in memory */ }
  json(res, 200, settings);
});
// the page says which book is open and visible, so that book is not announced
route('POST', '/api/focus', async (req, res) => { const b = parseJson(await readBody(req, 4096)) || {}; focused = typeof b.book === 'string' ? b.book : null; focusedAt = Date.now(); json(res, 200, {}); });
setInterval(() => { if (focused && Date.now() - focusedAt > 90 * 1000) focused = null; }, 30 * 1000).unref();      // a closed page stops refreshing it

// ---------- continuing a session from a book ----------
let runner = null, commands = null;
try {
  const { query } = await import('@anthropic-ai/claude-agent-sdk');
  commands = new Commands({ query });
  runner = new AgentRunner({ library, query, emit: (type, data) => {
    broadcast(type, data);
    if (type === 'permission') announce(noticeFor('permission', library.get(data.bookId), { focused, enabled: settings.notify }));
    if (type === 'agent-error') announce(noticeFor('interrupted', library.get(data.bookId), { focused, enabled: settings.notify }));
  } });
} catch { /* Agent SDK not installed: books can still be read, replies are copied to the clipboard */ }
// an image pasted or dropped into a reply: kept on this Mac, named in the reply by its path
route('POST', '/api/attachments', async (req, res) => {
  let buf; try { buf = await readBytes(req, 15 * 1024 * 1024); } catch { return json(res, 413, { error: 'That image is larger than 15 MB.' }); }
  try { json(res, 200, { path: saveImage(path.join(here, 'data', 'attachments'), buf) }); } catch (e) { json(res, 415, { error: e.message }); }
});
// the slash commands and skills of a book's folder (or of the folder a new book would work in), for the reply box's menu
route('GET', '/api/commands', async (req, res, _p, url) => {
  const b = library.get(url.searchParams.get('book') || ''); const cwd = b ? b.cwd : url.searchParams.get('cwd') || '';
  let ok = false; try { ok = !!commands && path.isAbsolute(cwd) && fs.statSync(cwd).isDirectory(); } catch { ok = false; }
  json(res, 200, { commands: ok ? await commands.list(path.resolve(cwd)) : [] });
});
const needRunner = (res) => { if (!runner) { json(res, 501, { error: 'The Claude Agent SDK is not available here. Copy the reply into the terminal instead.' }); return false; } return true; };
const fail = (res, e) => json(res, /busy/.test(e.message) ? 409 : /no such book/.test(e.message) ? 404 : 400, { error: e.message });

route('POST', '/api/books', async (req, res) => {          // a new book: a new session in a folder
  if (!needRunner(res)) return; const b = parseJson(await readBody(req)) || {};
  if (!b.cwd || !fs.existsSync(b.cwd) || !fs.statSync(b.cwd).isDirectory()) return json(res, 400, { error: 'That folder does not exist.' });
  if (!String(b.prompt || '').trim()) return json(res, 400, { error: 'Write the first prompt.' });
  runner.start(b.cwd, b.prompt).catch(() => {}); json(res, 202, {});
});
route('POST', '/api/books/:id/send', async (req, res, { id }) => {
  if (!needRunner(res)) return; const b = parseJson(await readBody(req)) || {};
  const book = library.get(id); if (!book) return json(res, 404, { error: 'no such book' });
  if (!String(b.text || '').trim()) return json(res, 400, { error: 'empty' });
  if (runner.busy(id)) { runner.enqueue(id, b.text); return json(res, 202, { queued: true }); }      // it waits its turn
  if (b.chapter) library.reply(id, b.chapter, b.text);
  runner.send(id, b.text).catch(() => {}); json(res, 202, {});     // errors reach the page as an agent-error event
});
// send the prompt of an interrupted book again, into the same session
route('POST', '/api/books/:id/retry', (req, res, { id }) => {
  if (!needRunner(res)) return; const book = library.get(id); if (!book) return json(res, 404, { error: 'no such book' });
  if (runner.busy(id)) return json(res, 409, { error: 'This book is still being written.' });
  if (!String(book.pendingPrompt || '').trim()) return json(res, 400, { error: 'There is no prompt to send again.' });
  runner.send(id, book.pendingPrompt).catch(() => {}); json(res, 202, {});
});
// replies waiting in line: take one back (its full text is returned, so it can be edited), or let a held line go on
route('DELETE', '/api/books/:id/queue/:item', (req, res, { id, item }) => { if (!needRunner(res)) return; const q = runner.unqueue(id, item); q ? json(res, 200, { text: q.text }) : json(res, 404, { error: 'That one has already been sent.' }); });
route('POST', '/api/books/:id/queue/next', (req, res, { id }) => { if (!needRunner(res)) return; runner.next(id) ? json(res, 202, {}) : json(res, 409, { error: 'Nothing is waiting, or the book is already being written.' }); });
route('POST', '/api/books/:id/stop', async (req, res, { id }) => { if (!needRunner(res)) return; json(res, (await runner.stop(id)) ? 200 : 409, {}); });
route('GET', '/api/permissions', (req, res) => json(res, 200, runner ? runner.pending() : []));
route('POST', '/api/permissions/:id', async (req, res, { id }) => {
  if (!needRunner(res)) return; const b = parseJson(await readBody(req)) || {};
  json(res, runner.answerPermission(id, b.allow === true) ? 200 : 404, {});
});

// ---------- results: a read-only look into the folder of a book ----------
const IMG = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp' };
// a book without a folder of its own (pasted pages) looks into the home folder
function bookRoot(url) { const b = library.get(url.searchParams.get('book') || ''); if (!b) throw new Error('no such book'); const root = b.cwd && fs.existsSync(b.cwd) ? b.cwd : process.env.HOME; return { book: b, root, own: root === b.cwd }; }
const fsFail = (res, e) => json(res, /outside|cannot be opened/.test(e.message) ? 403 : 404, { error: e.message });
route('GET', '/api/fs', (req, res, _p, url) => {
  try {
    if (url.searchParams.get('root') === 'home') {            // choosing where a new book lives: folders only
      const r = listDir(process.env.HOME, url.searchParams.get('path') || ''); return json(res, 200, { ...r, files: [] });
    }
    json(res, 200, listDir(bookRoot(url).root, url.searchParams.get('path') || ''));
  } catch (e) { fsFail(res, e); }
});
// find in the folder of a book: file names and lines of text
route('GET', '/api/fs/search', (req, res, _p, url) => { try { json(res, 200, searchFiles(bookRoot(url).root, url.searchParams.get('q') || '')); } catch (e) { fsFail(res, e); } });
route('GET', '/api/fs/recent', (req, res, _p, url) => { try { const { book, root, own } = bookRoot(url); json(res, 200, own ? recentFiles(root, book.createdAt) : []); } catch (e) { fsFail(res, e); } });
route('GET', '/api/fs/text', (req, res, _p, url) => { try { const r = readText(bookRoot(url).root, url.searchParams.get('path') || ''); json(res, 200, { name: r.name, ext: r.ext, text: r.text }); } catch (e) { fsFail(res, e); } });
route('GET', '/api/fs/raw', (req, res, _p, url) => {
  try {
    const file = resolveInside(bookRoot(url).root, url.searchParams.get('path') || ''); const ext = path.extname(file).slice(1).toLowerCase();
    const type = ext === 'pdf' ? 'application/pdf' : IMG[ext];
    if (!type) return json(res, 403, { error: 'only pictures and PDF files are served raw' });
    // pictures are sandboxed (an SVG could carry script); a PDF is handed to the browser's own viewer
    const head = { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };
    if (ext !== 'pdf') head['Content-Security-Policy'] = "sandbox; default-src 'none'; style-src 'unsafe-inline'";
    res.writeHead(200, head);
    fs.createReadStream(file).pipe(res);
  } catch (e) { fsFail(res, e); }
});

// ---------- setup: what is ready, and the two things a new reader has to connect ----------
route('GET', '/api/setup', (req, res) => json(res, 200, {
  sdk: !sensing.unavailable, key: !!sensing.apiKey, hooks: DEMO || hooksInstalledNow(PORT), canSend: !!runner, autostart: serviceInstalled(),
  settings: settingsFile().replace(process.env.HOME || '\0', '~'), port: PORT,
}));
route('POST', '/api/setup/key', async (req, res) => {
  const b = parseJson(await readBody(req, 4096)) || {};
  try { writeKey(path.join(here, '.env'), b.key); sensing.apiKey = String(b.key).trim(); json(res, 200, {}); } catch (e) { json(res, 400, { error: e.message }); }
});
route('POST', '/api/setup/hooks', async (req, res) => {
  if (DEMO) return json(res, 403, { error: 'This is the demo shelf: its projects carry their own hooks, and your Claude Code settings are left alone.' });
  const b = parseJson(await readBody(req, 4096)) || {};
  try { json(res, 200, setHooks(b.install === true, PORT)); } catch (e) { json(res, 500, { error: e.message }); }
});

export { route, json, readBody, parseJson, library };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${HOST}`);
  try {
    if (!allowed(req, PORT)) { res.writeHead(403); return res.end('forbidden'); }
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const params = r.match(url.pathname); if (params) return await r.handle(req, res, params, url);
    }
    if (req.method !== 'GET') { res.writeHead(404); return res.end('not found'); }
    let file;
    if (url.pathname === '/vendor/hljs.js') file = HLJS;
    else if (VENDOR[url.pathname]) { const [pkg, name] = VENDOR[url.pathname]; file = path.join(path.dirname(require.resolve(pkg)), name); }
    else {
      file = path.join(PUBLIC, path.normalize(url.pathname === '/' ? '/index.html' : url.pathname));
      if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end('forbidden'); }
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || (file.endsWith('.mjs') ? MIME['.js'] : 'application/octet-stream'), 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    if (!res.headersSent) json(res, 500, { error: String(e && e.message ? e.message : e) }); else res.end();
  }
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  server.listen(PORT, HOST, () => console.log(`Quiet Lectern: http://${HOST}:${PORT}`));
  const bye = async () => { try { await library.flush(); await sensing.stop(); } finally { process.exit(0); } };
  process.on('SIGINT', bye); process.on('SIGTERM', bye);
}
export { server, sensing };
