// Собирает статическую версию PWA для GitHub Pages:
// подпуть /<repo>/ (по умолчанию /remontik/), без сервера облачных ссылок, с 404.html для глубоких ссылок.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const base = process.env.VITE_BASE ?? '/remontik/';
const shareApiBase = process.env.VITE_SHARE_API_BASE ?? 'off';
const outDir = process.env.PAGES_OUT_DIR ?? 'dist-pages';

process.env.VITE_BASE = base;
process.env.VITE_SHARE_API_BASE = shareApiBase;

await build({
  root: webDir,
  build: { outDir, emptyOutDir: true },
});

console.log(
  `[remontik] GitHub Pages build → web/${outDir} (base: ${base}, share API: ${shareApiBase || 'same-origin'})`,
);
