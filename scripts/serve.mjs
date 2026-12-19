// Локальний сервер для dist/. Приклад перевірки підпапки репозиторію: node scripts/serve.mjs --base /be-smart
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname, normalize } from 'node:path';
const args = process.argv.slice(2);
const base = (args[args.indexOf('--base') + 1] || '').replace(/\/$/, '');
const port = Number(process.env.PORT || 4173);
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json' };
createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (base) { if (!p.startsWith(base + '/') && p !== base) { res.writeHead(404); return res.end('404'); } p = p.slice(base.length) || '/'; }
  if (p.endsWith('/')) p += 'index.html';
  try { const f = join('dist', normalize(p).replace(/^(\.\.[/\\])+/, '')); const b = await readFile(f); res.writeHead(200, { 'Content-Type': types[extname(f)] || 'application/octet-stream' }); res.end(b); }
  catch { try { res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(await readFile('dist/404.html')); } catch { res.end('404'); } }
}).listen(port, () => console.log(`http://localhost:${port}${base}/`));
