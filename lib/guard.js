// Who may talk to the local server.
// A page on some other site, open in the same browser, can send requests to 127.0.0.1. Without this check it
// could start a Claude Code session with its own prompt. So: the Host must be this server (stops DNS rebinding),
// and a request that names an Origin must name this server's own page. Claude Code hooks and curl send no Origin.
export function allowed(req, port) {
  const h = req.headers || {};
  const [host, hostPort] = String(h.host || '').split(':');
  if (!(host === '127.0.0.1' || host === 'localhost') || (hostPort && String(hostPort) !== String(port))) return false;
  // Anything that changes state must come from this page. Another site may link to the page (a navigation),
  // but may not pull anything else: not the API, not the event stream, not even a script or a picture.
  if (h['sec-fetch-site'] === 'cross-site' && !(req.method === 'GET' && h['sec-fetch-mode'] === 'navigate' && !/^\/(api|events|hook|text)\b/.test(String(req.url || '/')))) return false;
  if (h.origin === undefined) return true;
  try { const u = new URL(h.origin); return u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost') && String(u.port) === String(port); }
  catch { return false; }
}
