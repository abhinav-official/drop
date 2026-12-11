/** Scratch static server for cross-device proof (leg 6). SPA fallback. */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = dirname(fileURLToPath(import.meta.url));
const DIST = join(HERE, '..', 'dist');
const PORT = Number(process.env.PORT || 8791);
const HOST = process.env.HOST || '127.0.0.1';
const MIME = { '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.woff2':'font/woff2' };
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  let path = decodeURIComponent(url.pathname);
  if (path === '/') path = '/index.html';
  const file = join(DIST, path);
  try { const s = await stat(file); if (s.isFile()) { const body = await readFile(file); res.writeHead(200, {'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'content-length': body.length}); res.end(body); return; } } catch {}
  const body = await readFile(join(DIST, 'index.html'));
  res.writeHead(200, {'content-type':'text/html; charset=utf-8','content-length': body.length}); res.end(body);
});
server.listen(PORT, HOST, () => console.log(`serving ${DIST} on http://${HOST}:${PORT}`));
