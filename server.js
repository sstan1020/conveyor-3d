// A very small web server so the browser may load the files. It listens on this PC only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PORT = 8321;
const ADDRESS = `http://localhost:${PORT}`;
const ROOT = path.dirname(fileURLToPath(import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.scl': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
};

// --open shows the start page, --open some/page.html shows that page
function openBrowser() {
  const at = process.argv.indexOf('--open');
  if (at >= 0) exec(`start "" ${ADDRESS}/${process.argv[at + 1] ?? ''}`);
}

const server = http.createServer((request, response) => {
  const name = request.url.split('?')[0];
  const file = path.join(ROOT, name === '/' ? 'index.html' : name);
  const type = TYPES[path.extname(file)];
  const notFound = () => { response.writeHead(404); response.end('not found'); };
  if (!type || !file.startsWith(ROOT + path.sep)) return notFound();

  fs.readFile(file, (error, data) => {
    if (error) return notFound();
    response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    response.end(data);
  });
});

server.on('error', (error) => {
  if (error.code !== 'EADDRINUSE') throw error;
  console.log(`The page server is already running: ${ADDRESS}`);
  openBrowser();
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`3D simulator: ${ADDRESS}`);
  console.log('Keep this window open. Close it to stop.');
  openBrowser();
});
