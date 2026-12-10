import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const board = new URL(process.env.ISSUE_BOARD_ORIGIN || 'https://issue-tracking.13.234.109.70.sslip.io');
if (board.protocol !== 'https:' || board.username || board.password || board.pathname !== '/' || board.search || board.hash) {
  throw new Error('ISSUE_BOARD_ORIGIN must be an HTTPS origin without credentials or a path.');
}
const boardApi = new URL('/api/issues', board);
const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/data.js', ['data.js', 'text/javascript']],
  ['/templates.js', ['templates.js', 'text/javascript']],
].map(([path, [file, type]]) => [
  path, [readFileSync(new URL('./public/' + file, import.meta.url)), type],
]));
let recent;
let inFlight;

async function requestBoard() {
  const response = await fetch(boardApi, {
    redirect: 'error', signal: AbortSignal.timeout(7000), headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error('Issue board returned HTTP ' + response.status);
  const payload = await response.json();
  if (!Array.isArray(payload.issues)) throw new Error('Invalid issue board response.');
  recent = {
    issues: payload.issues,
    boardUrl: board.href,
    syncedAt: Date.now(),
    sourceNow: Number.isFinite(payload.now) ? payload.now : Date.now(),
  };
  return recent;
}

async function getBoard() {
  if (recent && Date.now() - recent.syncedAt < 4000) return recent;
  inFlight ??= requestBoard().finally(() => { inFlight = undefined; });
  try {
    return await inFlight;
  } catch (error) {
    if (!recent) throw error;
    return { ...recent, stale: true };
  }
}

createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy',
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  res.setHeader('Cache-Control', 'no-store');
  const path = req.url?.split('?')[0];
  if (req.method === 'GET' && files.has(path)) {
    const [body, type] = files.get(path);
    res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
    return res.end(body);
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method === 'GET' && path === '/health') return res.end('{"status":"ok"}');
  if (req.method === 'GET' && path === '/api/snapshot') {
    try {
      return res.end(JSON.stringify(await getBoard()));
    } catch (error) {
      console.error(error.message);
      res.statusCode = 502;
      return res.end('{"error":"The configured issue board is unavailable."}');
    }
  }
  res.statusCode = 404;
  res.end('{"error":"Not found."}');
}).listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1', () => {
  console.log('Dynatrace lab dashboard ready');
});
