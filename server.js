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
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.mp3': 'audio/mpeg',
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
    const head = { 'Content-Type': type, 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes' };
    // a browser asks for a part of a music file when it goes to a place in the song
    const part = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? '');
    if (part && (part[1] || part[2])) {
      const from = part[1] ? Number(part[1]) : Math.max(0, data.length - Number(part[2]));
      const to = part[1] && part[2] ? Math.min(Number(part[2]), data.length - 1) : data.length - 1;
      if (from > to) {
        response.writeHead(416, { 'Content-Range': `bytes */${data.length}` });
        return response.end();
      }
      response.writeHead(206, { ...head, 'Content-Range': `bytes ${from}-${to}/${data.length}`, 'Content-Length': to - from + 1 });
      return response.end(data.subarray(from, to + 1));
    }
    response.writeHead(200, head);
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
