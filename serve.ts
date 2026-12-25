// BotArena local preview server: serves game/ over http so ES modules load without
// file:// restrictions. Node 22 standard library only: `node serve.ts [port]`.

import { readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const gameDir = join(dirname(fileURLToPath(import.meta.url)), 'game');
const port = Number(process.argv[2] || process.env.PORT || 4173);

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

const server = createServer((request, response) => {
  const url = new URL(request.url || '/', 'http://localhost');
  const relative = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  const filePath = join(gameDir, relative === '/' || relative === '.' ? 'index.html' : relative);
  try {
    if (!statSync(filePath).isFile()) throw new Error('not a file');
    response.writeHead(200, { 'content-type': MIME[extname(filePath)] || 'application/octet-stream' });
    response.end(readFileSync(filePath));
  } catch {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('BotArena: not found. Try / or /?shot=arena&seed=7');
  }
});

server.listen(port, () => {
  console.log(`BotArena preview at http://localhost:${port}/  (arena: /?shot=arena&seed=7)`);
});
