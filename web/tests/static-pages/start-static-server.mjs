// Мини-сервер, имитирующий GitHub Pages для проекта: статика доступна под /<repo>/,
// а на неизвестные пути (глубокие ссылки SPA) отдаётся 404.html со статусом 404.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(here, '../..');
const distDir = path.resolve(webDir, process.env.PAGES_OUT_DIR ?? 'dist-pages');
const base = `/${(process.env.PAGES_BASE ?? 'remontik').replace(/^\/+|\/+$/g, '')}/`;
const port = Number(process.env.E2E_PAGES_PORT ?? 8798);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error(`Не найдена сборка ${distDir}. Сначала выполни «npm run build:pages».`);
  process.exit(1);
}

function sendFile(res, filePath, status = 200) {
  const data = fs.readFileSync(filePath);
  res.writeHead(status, {
    'Content-Type': MIME[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream',
    'Content-Length': data.length,
    'Cache-Control': 'no-cache',
  });
  res.end(data);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400);
    res.end();
    return;
  }

  // Как GitHub Pages: /remontik → редирект на /remontik/.
  if (pathname === base.slice(0, -1)) {
    res.writeHead(301, { Location: base });
    res.end();
    return;
  }
  if (!pathname.startsWith(base)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }

  const relative = pathname.slice(base.length);
  if (relative === '') {
    sendFile(res, path.join(distDir, 'index.html'));
    return;
  }

  const candidate = path.resolve(distDir, relative);
  const inside = candidate.startsWith(distDir + path.sep);
  if (inside && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    sendFile(res, candidate);
    return;
  }

  // Глубокая ссылка SPA получает 404.html (копию index.html) со статусом 404.
  sendFile(res, path.join(distDir, '404.html'), 404);
});

server.listen(port, '127.0.0.1', () => {
  console.log(`[remontik] static pages server: http://127.0.0.1:${port}${base} (${distDir})`);
});
