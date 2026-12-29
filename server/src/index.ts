import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { createApp } from './app';
import { openDatabase } from './db';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 8787);
const hostname = process.env.HOST ?? '0.0.0.0';

const dataDir = process.env.DATA_DIR ?? path.resolve(here, '../data');
const dbPath = process.env.DB_PATH ?? path.join(dataDir, 'remontik.db');
const db = openDatabase(dbPath);

const candidateWebDist = process.env.WEB_DIST ?? path.resolve(here, '../../web/dist');
const webDist = fs.existsSync(path.join(candidateWebDist, 'index.html')) ? candidateWebDist : null;

const app = createApp({
  db,
  publicBaseUrl: process.env.PUBLIC_BASE_URL,
  webDist,
  // CORS_ORIGIN — список origin'ов через запятую (например, https://acomocode.github.io) для статической версии на Pages.
  corsOrigins: (process.env.CORS_ORIGIN ?? '').split(','),
});

serve({ fetch: app.fetch, port, hostname }, (info) => {
  console.log(`[remontik] server: http://localhost:${info.port}`);
  console.log(`[remontik] database: ${dbPath}`);
  console.log(`[remontik] web: ${webDist ?? 'не найдена (в dev статику раздаёт Vite)'}`);
});
