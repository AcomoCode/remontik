import { afterEach, describe, expect, it } from 'vitest';
import {
  LIMITS,
  buildShareSnapshot,
  SharedEstimateResponseSchema,
  CreateShareResponseSchema,
  type ProductStatus,
  type Unit,
} from '@remontik/shared';
import { createApp } from '../src/app';
import { openDatabase, type Db } from '../src/db';

const DAY_MS = 24 * 60 * 60 * 1000;

function makeSnapshot() {
  return buildShareSnapshot(
    [
      {
        name: 'Спальня',
        products: [
          {
            title: 'Плитка',
            quantity: 12.5,
            unit: 'м²' as Unit,
            unitPriceKopecks: 120_000,
            status: 'ordered' as ProductStatus,
            note: 'Брать с запасом 10%',
          },
          {
            title: 'Светильник',
            quantity: 2,
            unit: 'шт' as Unit,
            unitPriceKopecks: 350_000,
            status: 'want' as ProductStatus,
            note: '',
          },
        ],
      },
      { name: 'Кухня', products: [] },
    ],
    new Date('2026-12-29T10:00:00.000Z'),
  );
}

let db: Db | null = null;

function setup(options: { rateLimitMax?: number; now?: () => number } = {}) {
  db = openDatabase(':memory:');
  return createApp({
    db,
    publicBaseUrl: 'https://remontik.example',
    rateLimitMax: options.rateLimitMax ?? 10,
    now: options.now,
  });
}

afterEach(() => {
  db?.close();
  db = null;
});

async function errorCode(response: Response): Promise<string | undefined> {
  const body = (await response.json()) as { error?: string };
  return body.error;
}

function postSnapshot(app: ReturnType<typeof createApp>, body: unknown, headers: Record<string, string> = {}) {
  return app.request('https://remontik.example/api/shares', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

describe('POST /api/shares', () => {
  it('создаёт снимок и возвращает ссылку с TTL 90 дней', async () => {
    const fixedNow = Date.parse('2026-12-29T12:00:00.000Z');
    const app = setup({ now: () => fixedNow });

    const response = await postSnapshot(app, makeSnapshot());
    expect(response.status).toBe(201);

    const data = CreateShareResponseSchema.parse(await response.json());
    expect(data.id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(data.url).toBe(`https://remontik.example/s/${data.id}`);
    expect(Date.parse(data.expiresAt) - fixedNow).toBe(LIMITS.shareTtlDays * DAY_MS);
  });

  it('отдаёт снимок по GET и не раскрывает лишние поля', async () => {
    const app = setup();
    const created = CreateShareResponseSchema.parse(await (await postSnapshot(app, makeSnapshot())).json());

    const response = await app.request(`https://remontik.example/api/shares/${created.id}`);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-robots-tag')).toContain('noindex');

    const data = SharedEstimateResponseSchema.parse(await response.json());
    expect(data.snapshot.rooms).toHaveLength(2);
    expect(data.snapshot.totals).toEqual({
      planKopecks: 2_200_000,
      boughtKopecks: 1_500_000,
      remainingKopecks: 700_000,
      boughtCount: 1,
      totalCount: 2,
    });
    expect(data.snapshot.rooms[0]?.items[0]?.note).toBe('Брать с запасом 10%');
    expect(JSON.stringify(data)).not.toContain('photo');
    expect(JSON.stringify(data)).not.toContain('ozon');
  });

  it('возвращает 400 для некорректного снимка и неверных сумм', async () => {
    const app = setup();
    const invalid = await postSnapshot(app, { version: 1, rooms: [] });
    expect(invalid.status).toBe(400);
    expect((await errorCode(invalid))).toBe('invalid_snapshot');

    const snapshot = makeSnapshot();
    snapshot.totals.planKopecks += 1;
    const badTotals = await postSnapshot(app, snapshot);
    expect(badTotals.status).toBe(400);
    expect((await errorCode(badTotals))).toBe('invalid_snapshot');
  });

  it('возвращает 400 для битого JSON', async () => {
    const app = setup();
    const response = await app.request('https://remontik.example/api/shares', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{oops',
    });
    expect(response.status).toBe(400);
    expect((await errorCode(response))).toBe('invalid_json');
  });

  it('возвращает 413 для слишком большого тела запроса', async () => {
    const app = setup();
    const bigString = 'а'.repeat(LIMITS.shareMaxPayloadBytes + 5000);
    const response = await app.request('https://remontik.example/api/shares', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ junk: bigString }),
    });
    expect(response.status).toBe(413);
    expect((await errorCode(response))).toBe('payload_too_large');
  });

  it('ограничивает частоту создания ссылок', async () => {
    const app = setup({ rateLimitMax: 2 });
    const snapshot = makeSnapshot();
    expect((await postSnapshot(app, snapshot)).status).toBe(201);
    expect((await postSnapshot(app, snapshot)).status).toBe(201);
    const third = await postSnapshot(app, snapshot);
    expect(third.status).toBe(429);
    expect((await errorCode(third))).toBe('rate_limited');
    expect(third.headers.get('retry-after')).toBeTruthy();
    // Другой IP не ограничен.
    expect((await postSnapshot(app, snapshot, { 'x-forwarded-for': '203.0.113.9' })).status).toBe(201);
  });
});

describe('GET /api/shares/:id', () => {
  it('возвращает 404 для несуществующей и некорректной ссылки', async () => {
    const app = setup();
    expect((await app.request('https://remontik.example/api/shares/aaaaaaaaaaaaaaaaaaaaaa')).status).toBe(404);
    expect((await app.request('https://remontik.example/api/shares/..%2F..%2Fetc')).status).toBe(404);
  });

  it('возвращает 410 и удаляет запись после истечения срока', async () => {
    let current = Date.parse('2026-12-29T12:00:00.000Z');
    const app = setup({ now: () => current });
    const created = CreateShareResponseSchema.parse(await (await postSnapshot(app, makeSnapshot())).json());

    current += LIMITS.shareTtlDays * DAY_MS + 1;
    const expired = await app.request(`https://remontik.example/api/shares/${created.id}`);
    expect(expired.status).toBe(410);
    expect((await errorCode(expired))).toBe('expired');

    const again = await app.request(`https://remontik.example/api/shares/${created.id}`);
    expect(again.status).toBe(404);
  });

  it('удаляет просроченные снимки при создании новых', async () => {
    let current = Date.parse('2026-12-29T12:00:00.000Z');
    const app = setup({ now: () => current });
    const first = CreateShareResponseSchema.parse(await (await postSnapshot(app, makeSnapshot())).json());
    current += LIMITS.shareTtlDays * DAY_MS + 1;
    await postSnapshot(app, makeSnapshot());
    const row = db?.prepare('SELECT id FROM shares WHERE id = ?').get(first.id);
    expect(row).toBeUndefined();
    // Старый снимок теперь отсутствует.
    expect((await app.request(`https://remontik.example/api/shares/${first.id}`)).status).toBe(404);
  });
});

describe('CORS для внешнего фронтенда', () => {
  it('отвечает на preflight и добавляет заголовки только разрешённому origin', async () => {
    db = openDatabase(':memory:');
    const app = createApp({ db, corsOrigins: ['https://acomocode.github.io/'] });

    const preflight = await app.request('https://remontik.example/api/shares', {
      method: 'OPTIONS',
      headers: { origin: 'https://acomocode.github.io', 'access-control-request-method': 'POST' },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-origin')).toBe('https://acomocode.github.io');
    expect(preflight.headers.get('access-control-allow-methods')).toContain('POST');
    expect(preflight.headers.get('access-control-allow-headers')).toContain('Content-Type');

    const created = await postSnapshot(app, makeSnapshot(), { origin: 'https://acomocode.github.io' });
    expect(created.status).toBe(201);
    expect(created.headers.get('access-control-allow-origin')).toBe('https://acomocode.github.io');
    expect(created.headers.get('vary')).toBe('Origin');

    const foreign = await postSnapshot(app, makeSnapshot(), { origin: 'https://evil.example' });
    expect(foreign.status).toBe(201);
    expect(foreign.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('служебные маршруты', () => {
  it('health и неизвестный API', async () => {
    const app = setup();
    expect(await (await app.request('https://remontik.example/api/health')).json()).toEqual({ ok: true });
    const missing = await app.request('https://remontik.example/api/nope');
    expect(missing.status).toBe(404);
    expect((await errorCode(missing))).toBe('not_found');
  });
});
