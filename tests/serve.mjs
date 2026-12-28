// 개발용 정적 서버: npm start → http://localhost:4173/emro-lunch-helper/ (Pages 와 같은 하위 경로)
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (!path.startsWith('/emro-lunch-helper/')) return res.writeHead(302, { location: '/emro-lunch-helper/' }).end();
  const file = normalize(join(root, path.slice('/emro-lunch-helper/'.length) || 'index.html'));
  if (!file.startsWith(root) || file.includes(`${sep}.git${sep}`)) return res.writeHead(403).end();
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
  } catch { res.writeHead(404).end('not found'); }
}).listen(4173, '127.0.0.1', () => console.log('http://localhost:4173/emro-lunch-helper/'));
