import { expect, type Page } from '@playwright/test';
import { deflateSync } from 'node:zlib';

/* --------------------------- Генерация PNG ---------------------------- */

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc ^= buffer[i]!;
    for (let k = 0; k < 8; k += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBytes = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

/** Рисует простой цветной градиентный PNG без внешних зависимостей. */
export function makePng(width = 160, height = 120, rgb: [number, number, number] = [231, 163, 180]): Buffer {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * stride;
    raw[row] = 0; // фильтр None
    for (let x = 0; x < width; x += 1) {
      const offset = row + 1 + x * 4;
      raw[offset] = (rgb[0] + Math.round((x / width) * 30)) & 0xff;
      raw[offset + 1] = (rgb[1] + Math.round((y / height) * 30)) & 0xff;
      raw[offset + 2] = rgb[2];
      raw[offset + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // глубина цвета
  ihdr[9] = 6; // RGBA
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

export interface TestPhoto {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

export function photo(name: string, rgb: [number, number, number] = [231, 163, 180]): TestPhoto {
  return { name, mimeType: 'image/png', buffer: makePng(160, 120, rgb) };
}

/* ------------------------------ Навигация ----------------------------- */

export const RUB = {
  plan: '41 000 ₽',
  bought: '25 000 ₽',
  remaining: '16 000 ₽',
};

export async function gotoHome(page: Page): Promise<void> {
  // Относительный путь работает и в корне (baseURL без пути), и в подпапке GitHub Pages (/remontik/).
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Мои комнаты' })).toBeVisible();
}

/** После первой загрузки баннер «работает офлайн» может перекрывать нижнюю навигацию пару секунд. */
export async function waitForOfflineBannerGone(page: Page): Promise<void> {
  await page.waitForTimeout(350);
  await expect(page.locator('.pwa-banner')).toHaveCount(0, { timeout: 8000 });
}

export async function createRoom(page: Page, name: string, photos: TestPhoto[] = []): Promise<void> {
  await page.getByRole('button', { name: 'Добавить комнату' }).click();
  const sheet = page.getByRole('dialog', { name: 'Новая комната' });
  await expect(sheet).toBeVisible();
  await sheet.getByLabel('Название комнаты').fill(name);
  if (photos.length > 0) {
    await sheet.locator('input[type="file"][multiple]').setInputFiles(photos);
    await expect(sheet.locator('.photo-edit-item')).toHaveCount(photos.length);
  }
  const submit = sheet.getByRole('button', { name: 'Создать комнату' });
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(sheet).toBeHidden();
  await expect(page.locator('.room-card', { hasText: name })).toBeVisible();
}

export async function openRoom(page: Page, name: string): Promise<void> {
  const card = page.locator('.room-card', { hasText: name });
  await card.getByRole('link').click();
  await expect(page).toHaveURL(/\/room\/[A-Za-z0-9_-]+$/);
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
}

export function currentRoomId(page: Page): string {
  const match = /\/room\/([A-Za-z0-9_-]+)/.exec(new URL(page.url()).pathname);
  if (!match) throw new Error(`Не удалось определить id комнаты из ${page.url()}`);
  return match[1]!;
}

export interface ProductInput {
  title: string;
  price: string;
  quantity?: string;
  unit?: string;
  status?: string;
  link?: string;
  note?: string;
  mainPhoto?: TestPhoto;
  additionalPhotos?: TestPhoto[];
}

export async function addProduct(page: Page, input: ProductInput): Promise<void> {
  await page.getByRole('button', { name: 'Товар', exact: true }).click();
  await expect(page).toHaveURL(/\/room\/[^/]+\/item\/new$/);
  await expect(page.getByRole('heading', { name: 'Новый товар', exact: true })).toBeVisible();

  if (input.mainPhoto) {
    await page.locator('[data-testid="main-gallery-input"]').setInputFiles(input.mainPhoto);
    await expect(page.getByAltText('Главное фото товара')).toBeVisible();
  }
  if (input.additionalPhotos && input.additionalPhotos.length > 0) {
    await page.locator('[data-testid="add-gallery-input"]').setInputFiles(input.additionalPhotos);
    await expect(page.locator('.photo-edit-item')).toHaveCount(input.additionalPhotos.length);
  }

  await page.locator('#product-title').fill(input.title);
  await page.locator('#product-price').fill(input.price);
  if (input.quantity !== undefined) await page.locator('#product-qty').fill(input.quantity);
  if (input.unit) await page.getByRole('radio', { name: input.unit, exact: true }).click();
  if (input.status) await page.getByRole('radio', { name: input.status, exact: true }).click();
  if (input.link) await page.locator('#product-link').fill(input.link);
  if (input.note) await page.locator('#product-note').fill(input.note);

  const submit = page.getByRole('button', { name: 'Добавить товар' });
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page).toHaveURL(/\/room\/[^/]+$/);
  await expect(page.getByRole('heading', { name: 'Товары', exact: true })).toBeVisible();
  await expect(page.locator('.product-card', { hasText: input.title })).toBeVisible();
}

/** Базовая комната «Кухня» со столом (25 000 ₽, заказано) и стулом (8 000 ₽ × 2, хочу). */
export async function seedSampleData(page: Page): Promise<void> {
  await gotoHome(page);
  await createRoom(page, 'Кухня', [photo('room-1.png', [235, 170, 195]), photo('room-2.png', [200, 180, 232])]);
  await openRoom(page, 'Кухня');
  await addProduct(page, {
    title: 'Стол обеденный',
    price: '25000',
    quantity: '1',
    status: 'Заказано',
    link: 'https://www.ozon.ru/product/123456',
    note: 'Дубовый, 140 см',
    mainPhoto: photo('main.png', [170, 120, 90]),
    additionalPhotos: [photo('add-1.png', [120, 140, 180]), photo('add-2.png', [180, 200, 160])],
  });
  await addProduct(page, { title: 'Стул', price: '8000', quantity: '2' });
}

export function roomSummary(page: Page) {
  const section = page.getByRole('region', { name: 'Итог по комнате' });
  return {
    root: section,
    plan: section.locator('.room-summary__sum'),
    bought: section.locator('.room-summary__col-value--bought'),
    caption: section.locator('.room-summary__caption'),
  };
}

export function homeTotal(page: Page) {
  const section = page.getByRole('region', { name: 'Общий итог ремонта' });
  return {
    root: section,
    plan: section.locator('.total-card__sum'),
    stats: section.locator('.total-card__stats'),
    caption: section.locator('.total-card__caption'),
  };
}

export function statValue(page: Page, label: string) {
  return page.locator('.stats-grid__item', { hasText: label }).locator('dd');
}
