import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { serveStatic } from '@hono/node-server/serve-static';
import {
  LIMITS,
  ShareSnapshotSchema,
  type CreateShareResponse,
  type ShareSnapshot,
  type SharedEstimateResponse,
} from '@remontik/shared';
import type { Db, ShareRow } from './db';

export interface AppOptions {
  db: Db;
  publicBaseUrl?: string;
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
  now?: () => number;
  webDist?: string | null;
  /**
   * Origin'ы фронтенда, которым разрешены кросс-доменные запросы к /api/* (например, статическая версия на GitHub Pages).
   * Пустой список — CORS выключен (фронтенд и API на одном origin). «*» — разрешить любой origin.
   */
  corsOrigins?: string[];
}

const SHARE_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const BODY_LIMIT_BYTES = LIMITS.shareMaxPayloadBytes + 20_000;

export function createApp(options: AppOptions) {
  const { db, webDist } = options;
  const now = options.now ?? (() => Date.now());
  const rateLimitMax = options.rateLimitMax ?? 10;
  const rateLimitWindowMs = options.rateLimitWindowMs ?? HOUR_MS;
  const corsOrigins = (options.corsOrigins ?? []).map((value) => value.trim().replace(/\/+$/, '')).filter(Boolean);
  const corsAllowAny = corsOrigins.includes('*');

  const app = new Hono();

  /* --------------------------- безопасность --------------------------- */

  app.use('/api/*', async (c, next) => {
    const origin = c.req.header('origin');
    const allowedOrigin = origin && (corsAllowAny || corsOrigins.includes(origin)) ? (corsAllowAny ? '*' : origin) : null;

    if (c.req.method === 'OPTIONS') {
      if (allowedOrigin) {
        c.header('Access-Control-Allow-Origin', allowedOrigin);
        c.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        c.header('Access-Control-Allow-Headers', 'Content-Type, Accept');
        c.header('Access-Control-Max-Age', '86400');
        if (allowedOrigin !== '*') c.header('Vary', 'Origin');
      }
      return c.body(null, 204);
    }

    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'no-referrer');
    c.header('X-Robots-Tag', 'noindex, nofollow');
    if (allowedOrigin) {
      c.header('Access-Control-Allow-Origin', allowedOrigin);
      if (allowedOrigin !== '*') c.header('Vary', 'Origin');
    }
  });

  app.use('/s/*', async (c, next) => {
    await next();
    c.header('X-Robots-Tag', 'noindex, nofollow');
    c.header('Referrer-Policy', 'no-referrer');
  });

  /* ----------------------------- health ------------------------------- */

  app.get('/api/health', (c) => c.json({ ok: true }));

  /* ------------------------- создание ссылки -------------------------- */

  const selectShare = db.prepare<[string], ShareRow>('SELECT id, payload, created_at, expires_at FROM shares WHERE id = ?');
  const insertShare = db.prepare<[string, string, number, number]>(
    'INSERT INTO shares (id, payload, created_at, expires_at) VALUES (?, ?, ?, ?)',
  );
  const deleteExpired = db.prepare<[number]>('DELETE FROM shares WHERE expires_at <= ?');

  const attempts = new Map<string, number[]>();

  function clientKey(headers: Headers): string {
    const forwarded = headers.get('x-forwarded-for');
    if (forwarded) return forwarded.split(',')[0]?.trim() || 'unknown';
    return headers.get('x-real-ip') ?? 'local';
  }

  function isRateLimited(key: string): { limited: boolean; retryAfterSeconds: number } {
    const timestamp = now();
    const fresh = (attempts.get(key) ?? []).filter((t) => timestamp - t < rateLimitWindowMs);
    if (fresh.length === 0) {
      attempts.delete(key);
    } else {
      attempts.set(key, fresh);
    }
    if (fresh.length >= rateLimitMax) {
      const oldest = fresh[0] ?? timestamp;
      return { limited: true, retryAfterSeconds: Math.max(1, Math.ceil((oldest + rateLimitWindowMs - timestamp) / 1000)) };
    }
    return { limited: false, retryAfterSeconds: 0 };
  }

  function registerAttempt(key: string): void {
    const timestamp = now();
    const fresh = (attempts.get(key) ?? []).filter((t) => timestamp - t < rateLimitWindowMs);
    fresh.push(timestamp);
    attempts.set(key, fresh);
    // Периодически подчищаем память от старых ключей.
    if (attempts.size > 5000) {
      for (const [mapKey, list] of attempts) {
        if (list.every((t) => timestamp - t >= rateLimitWindowMs)) attempts.delete(mapKey);
      }
    }
  }

  app.post(
    '/api/shares',
    bodyLimit({
      maxSize: BODY_LIMIT_BYTES,
      onError: (c) =>
        c.json(
          { error: 'payload_too_large', message: 'Смета слишком большая для ссылки. Попробуй PDF или картинку.' },
          413,
        ),
    }),
    async (c) => {
      const key = clientKey(c.req.raw.headers);
      const limit = isRateLimited(key);
      if (limit.limited) {
        c.header('Retry-After', String(limit.retryAfterSeconds));
        return c.json(
          { error: 'rate_limited', message: 'Слишком много ссылок за короткое время. Попробуй позже.' },
          429,
        );
      }

      let raw: unknown;
      try {
        raw = await c.req.json();
      } catch {
        return c.json({ error: 'invalid_json', message: 'Некорректный JSON.' }, 400);
      }

      const parsed = ShareSnapshotSchema.safeParse(raw);
      if (!parsed.success) {
        return c.json(
          {
            error: 'invalid_snapshot',
            message: 'Снимок сметы не прошёл проверку.',
            issues: parsed.error.issues.slice(0, 8).map((issue) => ({
              path: issue.path.join('.'),
              message: issue.message,
            })),
          },
          400,
        );
      }

      const snapshot: ShareSnapshot = parsed.data;
      const payload = JSON.stringify(snapshot);
      if (Buffer.byteLength(payload, 'utf8') > LIMITS.shareMaxPayloadBytes) {
        return c.json(
          { error: 'payload_too_large', message: 'Смета слишком большая для ссылки. Попробуй PDF или картинку.' },
          413,
        );
      }

      registerAttempt(key);

      const timestamp = now();
      deleteExpired.run(timestamp);

      let id = '';
      for (let attempt = 0; attempt < 5; attempt += 1) {
        id = randomBytes(16).toString('base64url');
        if (!selectShare.get(id)) break;
      }

      const expiresAtMs = timestamp + LIMITS.shareTtlDays * DAY_MS;
      insertShare.run(id, payload, timestamp, expiresAtMs);

      const base = (options.publicBaseUrl ?? new URL(c.req.url).origin).replace(/\/+$/, '');
      const response: CreateShareResponse = {
        id,
        url: `${base}/s/${id}`,
        expiresAt: new Date(expiresAtMs).toISOString(),
      };
      return c.json(response, 201);
    },
  );

  /* -------------------------- получение ссылки ------------------------ */

  app.get('/api/shares/:id', (c) => {
    const id = c.req.param('id');
    if (!SHARE_ID_PATTERN.test(id)) {
      return c.json({ error: 'not_found', message: 'Ссылка не найдена.' }, 404);
    }
    const row = selectShare.get(id);
    if (!row) {
      return c.json({ error: 'not_found', message: 'Ссылка не найдена.' }, 404);
    }
    if (row.expires_at <= now()) {
      db.prepare<[string]>('DELETE FROM shares WHERE id = ?').run(id);
      c.header('Cache-Control', 'no-store');
      return c.json({ error: 'expired', message: 'Срок действия ссылки истёк.' }, 410);
    }
    let snapshot: ShareSnapshot;
    try {
      const parsed = ShareSnapshotSchema.safeParse(JSON.parse(row.payload));
      if (!parsed.success) throw new Error('invalid payload');
      snapshot = parsed.data;
    } catch {
      return c.json({ error: 'internal', message: 'Не удалось прочитать снимок сметы.' }, 500);
    }
    c.header('Cache-Control', 'no-store');
    const response: SharedEstimateResponse = {
      snapshot,
      createdAt: new Date(row.created_at).toISOString(),
      expiresAt: new Date(row.expires_at).toISOString(),
    };
    return c.json(response);
  });

  /* ------------------------ неизвестные /api/* ------------------------ */

  app.all('/api/*', (c) => c.json({ error: 'not_found', message: 'Метод или адрес API не найдены.' }, 404));

  /* ----------------------- статика и SPA-fallback --------------------- */

  if (webDist && fs.existsSync(path.join(webDist, 'index.html'))) {
    const indexHtmlPath = path.join(webDist, 'index.html');
    app.get('*', serveStatic({ root: webDist }));
    app.get('*', (c) => {
      c.header('Cache-Control', 'no-cache');
      return c.html(fs.readFileSync(indexHtmlPath, 'utf8'));
    });
  }

  app.notFound((c) => c.json({ error: 'not_found', message: 'Ресурс не найден.' }, 404));

  app.onError((error, c) => {
    console.error('[remontik] server error:', error.message);
    return c.json({ error: 'internal', message: 'Внутренняя ошибка сервера.' }, 500);
  });

  return app;
}
