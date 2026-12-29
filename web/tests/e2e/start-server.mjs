// Запускает собранный сервер «Ремонтика» на чистой базе для E2E-тестов.
// Требует предварительной сборки: `npm run build` в корне репозитория.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(here, '../..');
const rootDir = path.resolve(webDir, '..');
const dataDir = path.resolve(webDir, 'test-results/e2e-data');

fs.rmSync(dataDir, { recursive: true, force: true });
fs.mkdirSync(dataDir, { recursive: true });

process.env.DATA_DIR = dataDir;
process.env.PORT = process.env.E2E_PORT ?? process.env.PORT ?? '8799';
process.env.WEB_DIST = path.resolve(webDir, 'dist');

const serverEntry = path.resolve(rootDir, 'server/dist/index.js');
if (!fs.existsSync(serverEntry)) {
  console.error(`Не найден ${serverEntry}. Сначала выполни «npm run build» в корне проекта.`);
  process.exit(1);
}

await import(new URL(`file:///${serverEntry.replace(/\\/g, '/')}`).href);
