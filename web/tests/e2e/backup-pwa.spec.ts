import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import {
  addProduct,
  createRoom,
  gotoHome,
  homeTotal,
  openRoom,
  seedSampleData,
  statValue,
  waitForOfflineBannerGone,
} from './helpers';

async function expectNoHorizontalOverflow(page: import('@playwright/test').Page): Promise<void> {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return doc.scrollWidth - doc.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(1);
}

test('резервная копия: экспорт ZIP, удаление данных и восстановление', async ({ page }, testInfo) => {
  await seedSampleData(page);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Настройки', exact: true })).toBeVisible();

  await expect(statValue(page, 'Комнаты')).toHaveText('1');
  await expect(statValue(page, 'Товары')).toHaveText('2');
  await expect(statValue(page, 'Фото')).toHaveText('5');

  // --- Экспорт ---
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Сохранить копию (ZIP)' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^remontik-backup-\d{4}-\d{2}-\d{2}\.zip$/);
  const zipPath = testInfo.outputPath('backup.zip');
  await download.saveAs(zipPath);
  await expect(page.locator('.toast', { hasText: 'Резервная копия сохранена' })).toBeVisible();

  const files = unzipSync(new Uint8Array(await readFile(zipPath)));
  const names = Object.keys(files);
  expect(names).toContain('backup.json');
  expect(names.filter((name) => name.startsWith('images/'))).toHaveLength(5);
  const backup = JSON.parse(strFromU8(files['backup.json']!));
  expect(backup).toMatchObject({ schemaVersion: 1, app: 'remontik' });
  expect(backup.rooms).toHaveLength(1);
  expect(backup.rooms[0].name).toBe('Кухня');
  expect(backup.products).toHaveLength(2);
  const backedTable = backup.products.find((product: { title: string }) => product.title === 'Стол обеденный');
  expect(backedTable).toMatchObject({
    unitPriceKopecks: 2_500_000,
    quantity: 1,
    unit: 'шт',
    status: 'ordered',
    link: 'https://www.ozon.ru/product/123456',
    note: 'Дубовый, 140 см',
  });
  expect(backedTable.mainPhotoId).toBeTruthy();
  expect(backedTable.additionalPhotoIds).toHaveLength(2);
  // Каждое изображение из backup.json лежит в архиве отдельным непустым файлом.
  for (const image of backup.images as Array<{ id: string }>) {
    const bytes = files[`images/${image.id}.jpg`];
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes!.length).toBeGreaterThan(0);
  }

  // --- Удаляем все данные через интерфейс ---
  await page.getByRole('link', { name: 'Назад на главную' }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.getByRole('button', { name: 'Действия с комнатой «Кухня»' }).click();
  const menu = page.getByRole('dialog', { name: 'Кухня' });
  await expect(menu).toBeVisible();
  await menu.getByRole('button', { name: 'Удалить комнату' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Удалить комнату?' });
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText('и все её товары (2) и фото будут удалены безвозвратно');
  await confirm.getByRole('button', { name: 'Удалить' }).click();
  await expect(confirm).toBeHidden();
  await expect(page.getByText('Пока нет комнат')).toBeVisible();
  await expect(homeTotal(page).plan).toHaveText('0 ₽');

  await page.getByRole('link', { name: 'Настройки' }).click();
  await expect(page.getByRole('heading', { name: 'Настройки', exact: true })).toBeVisible();
  await expect(statValue(page, 'Комнаты')).toHaveText('0');
  await expect(statValue(page, 'Товары')).toHaveText('0');
  await expect(statValue(page, 'Фото')).toHaveText('0');

  // --- Импорт: сначала битый файл, потом настоящая копия ---
  const importInput = page.locator('[data-testid="backup-import-input"]');
  await importInput.setInputFiles({ name: 'broken.zip', mimeType: 'application/zip', buffer: Buffer.from('это не архив') });
  await expect(page.getByRole('alert')).toContainText('Не удалось открыть архив');
  await expect(statValue(page, 'Комнаты')).toHaveText('0');

  await importInput.setInputFiles(zipPath);
  const importDialog = page.getByRole('alertdialog', { name: 'Заменить все данные?' });
  await expect(importDialog).toBeVisible();
  await expect(importDialog).toContainText('комнат — 1, товаров — 2, фото — 5');
  await expect(importDialog).toContainText('Все текущие комнаты, товары и фото будут удалены и заменены данными из архива');
  await importDialog.getByRole('button', { name: 'Заменить данные' }).click();
  await expect(importDialog).toBeHidden();

  // После восстановления страница перезагружается и показывает данные из копии.
  await expect(statValue(page, 'Комнаты')).toHaveText('1');
  await expect(statValue(page, 'Товары')).toHaveText('2');
  await expect(statValue(page, 'Фото')).toHaveText('5');

  await page.getByRole('link', { name: 'Назад на главную' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(homeTotal(page).plan).toHaveText('41 000 ₽');
  const restoredCard = page.locator('.room-card', { hasText: 'Кухня' });
  await expect(restoredCard).toBeVisible();
  await expect(restoredCard.locator('.room-card__sum')).toHaveText('41 000 ₽');
  await expect
    .poll(() => restoredCard.locator('.room-card__cover img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
    .toBe(true);

  await openRoom(page, 'Кухня');
  await expect(page.locator('.carousel-counter')).toHaveText('1 / 2');
  await expect(page.getByRole('tab')).toHaveCount(2);
  const restoredTable = page.locator('.product-card', { hasText: 'Стол обеденный' });
  await expect(restoredTable.locator('.product-card__total')).toHaveText('25 000 ₽');
  await expect(restoredTable.locator('.status-chip')).toHaveText('Заказано');
  await expect(restoredTable.getByRole('link', { name: 'Открыть на маркетплейсе: ozon.ru' })).toBeVisible();
  await expect
    .poll(() => restoredTable.locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
    .toBe(true);
  await expect(page.locator('.product-card', { hasText: 'Стул' }).locator('.status-chip')).toHaveText('Хочу');
});

test('PWA: манифест, нижняя навигация и офлайн-режим', async ({ page, context }) => {
  await gotoHome(page);
  await createRoom(page, 'Зал');
  await openRoom(page, 'Зал');
  await addProduct(page, { title: 'Диван', price: '30000', quantity: '1', status: 'Заказано' });

  // На экране комнаты нижней навигации нет — только на «Комнатах» и «Смете».
  await expect(page.locator('.bottom-nav')).toHaveCount(0);

  await gotoHome(page);
  await expect(page.locator('.bottom-nav')).toBeVisible();
  await waitForOfflineBannerGone(page);

  // --- Манифест и мета-теги для установки на телефон ---
  expect(await page.locator('link[rel="manifest"]').getAttribute('href')).toBe('/manifest.webmanifest');
  expect(await page.locator('meta[name="theme-color"]').getAttribute('content')).toBe('#FFF8F3');
  expect(await page.locator('meta[name="apple-mobile-web-app-capable"]').getAttribute('content')).toBe('yes');
  expect(await page.locator('meta[name="apple-mobile-web-app-title"]').getAttribute('content')).toBe('Ремонтик');
  expect(await page.locator('link[rel="apple-touch-icon"]').getAttribute('href')).toBe('/icons/v2/apple-touch-icon.png');
  const manifestResponse = await page.request.get('/manifest.webmanifest');
  expect(manifestResponse.ok()).toBe(true);
  const manifest = await manifestResponse.json();
  expect(manifest).toMatchObject({
    name: 'Ремонтик — уютный план ремонта',
    short_name: 'Ремонтик',
    display: 'standalone',
    start_url: '/',
    scope: '/',
    theme_color: '#FFF8F3',
    background_color: '#FFF8F3',
    lang: 'ru',
  });
  expect(manifest.icons.map((icon: { sizes: string; purpose?: string }) => `${icon.sizes}:${icon.purpose ?? 'any'}`)).toEqual([
    '192x192:any',
    '512x512:any',
    '512x512:maskable',
  ]);
  for (const icon of manifest.icons as Array<{ src: string }>) {
    const iconResponse = await page.request.get(icon.src);
    expect(iconResponse.ok()).toBe(true);
    expect(iconResponse.headers()['content-type']).toContain('image/png');
  }

  // --- Нижняя навигация ---
  const nav = page.getByRole('navigation', { name: 'Основная навигация' });
  await expect(nav.getByRole('link')).toHaveText(['Комнаты', 'Смета']);
  await expect(nav.getByRole('link', { name: 'Комнаты' })).toHaveAttribute('aria-current', 'page');
  await expect(homeTotal(page).plan).toHaveText('30 000 ₽');
  await expectNoHorizontalOverflow(page);

  await nav.getByRole('link', { name: 'Смета' }).click();
  await expect(page).toHaveURL(/\/estimate$/);
  await expect(page.getByRole('heading', { name: 'Смета', exact: true })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Смета' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('estimate-plan-total')).toHaveText('30 000 ₽');
  await expect(page.getByTestId('estimate-bought-total')).toHaveText('30 000 ₽');
  await expect(page.getByTestId('estimate-remaining-total')).toHaveText('0 ₽');
  await expect(page.getByText('Диван')).toBeVisible();
  await expectNoHorizontalOverflow(page);

  // Настройки открываются шестерёнкой с главной, нижней навигации там нет.
  await nav.getByRole('link', { name: 'Комнаты' }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.getByRole('link', { name: 'Настройки' }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole('heading', { name: 'Настройки', exact: true })).toBeVisible();
  await expect(page.locator('.bottom-nav')).toHaveCount(0);
  await expectNoHorizontalOverflow(page);

  await page.getByRole('link', { name: 'Назад на главную' }).click();
  await expect(page).toHaveURL(/\/$/);

  // --- Service worker и офлайн-режим ---
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Мои комнаты' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await waitForOfflineBannerGone(page);

  await context.setOffline(true);

  // Перезагружаем главную без сети — оболочка и данные из IndexedDB доступны.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Мои комнаты' })).toBeVisible();
  await expect(homeTotal(page).plan).toHaveText('30 000 ₽');
  await expect(page.locator('.room-card', { hasText: 'Зал' })).toBeVisible();

  // Переход на смету и её перезагрузка без сети.
  await page.getByRole('navigation', { name: 'Основная навигация' }).getByRole('link', { name: 'Смета' }).click();
  await expect(page.getByRole('heading', { name: 'Смета', exact: true })).toBeVisible();
  await expect(page.getByText('Диван')).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Смета', exact: true })).toBeVisible();
  await expect(page.getByTestId('estimate-plan-total')).toHaveText('30 000 ₽');
  await expect(page.getByText('Диван')).toBeVisible();

  // Облачная ссылка без сети недоступна и честно об этом сообщает.
  await page.getByRole('button', { name: 'Поделиться' }).click();
  const dialog = page.getByRole('dialog', { name: 'Поделиться сметой' });
  await dialog.getByRole('button', { name: /^Ссылка для другого человека/ }).click();
  await expect(dialog.getByRole('alert')).toContainText('Нет подключения к интернету');
  await dialog.getByRole('button', { name: 'Закрыть' }).click();
  await expect(dialog).toBeHidden();

  await context.setOffline(false);
});
