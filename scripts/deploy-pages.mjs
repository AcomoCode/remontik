// Публикует собранную статику (web/dist-pages) в ветку gh-pages, откуда её раздаёт GitHub Pages.
// Сборка должна быть выполнена заранее: `npm run build:pages`.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.resolve(rootDir, process.env.PAGES_DIST ?? 'web/dist-pages');
const branch = process.env.PAGES_BRANCH ?? 'gh-pages';

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error(`Не найдена сборка ${distDir}. Сначала выполни «npm run build:pages».`);
  process.exit(1);
}

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
}

/** Рекурсивное копирование каталога (без fs.cpSync: на Windows с короткими путями TEMP он падает). */
function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(source, target);
    else if (entry.isFile()) fs.copyFileSync(source, target);
  }
}

const remote = process.env.PAGES_REMOTE ?? git(['remote', 'get-url', 'origin'], rootDir);
const name = (() => {
  try {
    return git(['config', 'user.name'], rootDir) || 'remontik';
  } catch {
    return 'remontik';
  }
})();
const email = (() => {
  try {
    return git(['config', 'user.email'], rootDir) || 'remontik@users.noreply.github.com';
  } catch {
    return 'remontik@users.noreply.github.com';
  }
})();

const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'remontik-pages-'));
try {
  copyDir(distDir, workDir);
  // Отключаем Jekyll: статика отдаётся как есть, сборка Pages не тратит время на обработку.
  fs.writeFileSync(path.join(workDir, '.nojekyll'), '');

  git(['init', '-q', '-b', branch], workDir);
  git(['add', '-A'], workDir);
  git(
    ['-c', `user.name=${name}`, '-c', `user.email=${email}`, 'commit', '-q', '-m', `deploy: ${new Date().toISOString()}`],
    workDir,
  );
  git(['push', '--force', remote, `HEAD:refs/heads/${branch}`], workDir);
  console.log(`[remontik] Опубликовано в ветку ${branch}: ${remote}`);
} finally {
  fs.rmSync(workDir, { recursive: true, force: true });
}
