import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import {
  addProduct,
  createRoom,
  currentRoomId,
  gotoHome,
  homeTotal,
  openRoom,
  photo,
  roomSummary,
  seedSampleData,
  waitForOfflineBannerGone,
} from '../e2e/helpers';

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return doc.scrollWidth - doc.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(1);
}

test('подпуть /remontik/: манифест, комнаты, товары, смета и экспорт без сервера', async ({ page }) => {
  const apiRequests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/')) apiRequests.push(request.url());
  });
  const fontResponses: Array<{ url: string; status: number }> = [];
  page.on('response', (response) => {
    if (response.url().includes('/fonts/MPLUS')) fontResponses.push({ url: response.url(), status: response.status() });
  });

  await gotoHome(page);
  await expect(page).toHaveURL(/\/remontik\/$/);

  // --- Манифест, иконки и мета-теги собраны с учётом подпути ---
  expect(await page.locator('link[rel="manifest"]').getAttribute('href')).toBe('/remontik/manifest.webmanifest');
  expect(await page.locator('link[rel="apple-touch-icon"]').getAttribute('href')).toBe('/remontik/icons/v2/apple-touch-icon.png');
  expect(await page.locator('link[rel="icon"][type="image/svg+xml"]').getAttribute('href')).toBe('/remontik/icons/v2/favicon.svg');

  const manifestResponse = await page.request.get('/remontik/manifest.webmanifest');
  expect(manifestResponse.ok()).toBe(true);
  const manifest = await manifestResponse.json();
  expect(manifest).toMatchObject({
    id: '/remontik/',
    start_url: '/remontik/',
    scope: '/remontik/',
    display: 'standalone',
    theme_color: '#FFF8F3',
  });
  expect(manifest.icons.map((icon: { src: string }) => icon.src)).toEqual([
    '/remontik/icons/v2/icon-192.png',
    '/remontik/icons/v2/icon-512.png',
    '/remontik/icons/v2/icon-maskable-512.png',
  ]);
  for (const icon of manifest.icons as Array<{ src: string }>) {
    const iconResponse = await page.request.get(icon.src);
    expect(iconResponse.ok()).toBe(true);
    expect(iconResponse.headers()['content-type']).toContain('image/png');
  }

  // --- Комната с двумя референсами и два товара ---
  await createRoom(page, 'Кухня', [photo('room-1.png', [235, 170, 195]), photo('room-2.png', [200, 180, 232])]);
  await openRoom(page, 'Кухня');
  expect(page.url()).toMatch(/\/remontik\/room\/[A-Za-z0-9_-]+$/);
  await expect(page.locator('.carousel-counter')).toHaveText('1 / 2');
  await expect(page.getByRole('tab')).toHaveCount(2);

  await addProduct(page, {
    title: 'Стол обеденный',
    price: '25000',
    quantity: '1',
    status: 'Заказано',
    link: 'https://www.ozon.ru/product/123456',
    note: 'Дубовый, 140 см',
    mainPhoto: photo('main.png', [170, 120, 90]),
    additionalPhotos: [photo('add-1.png', [120, 140, 180])],
  });
  await addProduct(page, { title: 'Стул', price: '8000', quantity: '2' });

  await expect(roomSummary(page).plan).toHaveText('41 000 ₽');
  await expect(roomSummary(page).bought).toHaveText('25 000 ₽');
  const tableCard = page.locator('.product-card', { hasText: 'Стол обеденный' });
  await expect(tableCard.locator('.product-card__total')).toHaveText('25 000 ₽');
  await expect(tableCard.getByRole('link', { name: 'Открыть на маркетплейсе: ozon.ru' })).toHaveAttribute(
    'href',
    'https://www.ozon.ru/product/123456',
  );
  await expect
    .poll(() => tableCard.locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
    .toBe(true);
  await expectNoHorizontalOverflow(page);

  // --- Главная и смета через нижнюю навигацию ---
  await page.getByRole('link', { name: 'Назад к комнатам' }).click();
  await expect(page).toHaveURL(/\/remontik\/$/);
  await expect(homeTotal(page).plan).toHaveText('41 000 ₽');
  const homeCard = page.locator('.room-card', { hasText: 'Кухня' });
  await expect(homeCard.locator('.room-card__sum')).toHaveText('41 000 ₽');
  await expect(homeCard.locator('img')).toBeVisible();
  await expectNoHorizontalOverflow(page);

  const nav = page.getByRole('navigation', { name: 'Основная навигация' });
  await nav.getByRole('link', { name: 'Смета' }).click();
  await expect(page).toHaveURL(/\/remontik\/estimate$/);
  await expect(page.getByRole('heading', { name: 'Смета', exact: true })).toBeVisible();
  await expect(page.getByTestId('estimate-plan-total')).toHaveText('41 000 ₽');
  await expect(page.getByTestId('estimate-bought-total')).toHaveText('25 000 ₽');
  await expect(page.getByTestId('estimate-remaining-total')).toHaveText('16 000 ₽');
  await expect(page.locator('.est-item', { hasText: 'Стол обеденный' }).locator('.est-item__note')).toHaveText('Дубовый, 140 см');
  await expectNoHorizontalOverflow(page);

  // --- Шторка «Поделиться»: облачной ссылки нет, PDF и картинка доступны ---
  await waitForOfflineBannerGone(page);
  await page.getByRole('button', { name: 'Поделиться', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Поделиться сметой' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.share-note')).toContainText('В файл попадут названия, суммы, статусы и заметки');
  await expect(dialog.getByRole('button', { name: /^PDF/ })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /^Картинка/ })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /^Ссылка для другого человека/ })).toHaveCount(0);
  const disabledNote = dialog.locator('.share-disabled');
  await expect(disabledNote).toBeVisible();
  await expect(disabledNote).toContainText('приложение работает без сервера');
  await expect(disabledNote).toContainText('Сохрани смету в PDF или картинкой');

  // PDF: шрифты грузятся из /remontik/fonts/... — значит, экспорт работает и в подпапке.
  const pdfDownloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: /^PDF/ }).click();
  const pdfDownload = await pdfDownloadPromise;
  expect(pdfDownload.suggestedFilename()).toMatch(/^remontik-smeta-\d{4}-\d{2}-\d{2}\.pdf$/);
  const pdfBytes = await readFile(await pdfDownload.path());
  expect(pdfBytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect(pdfBytes.length).toBeGreaterThan(5_000);
  expect(pdfBytes.toString('latin1')).toContain('/Type /Page');
  expect(pdfBytes.toString('latin1')).toContain('%%EOF');
  expect(fontResponses.length).toBeGreaterThan(0);
  expect(fontResponses.every((response) => response.url.includes('/remontik/fonts/MPLUSRounded1c-') && response.status === 200)).toBe(true);
  await expect(page.locator('.toast', { hasText: 'PDF сохранён' })).toBeVisible();

  // PNG: ширина 1080 px.
  const pngDownloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: /^Картинка/ }).click();
  const pngDownload = await pngDownloadPromise;
  expect(pngDownload.suggestedFilename()).toMatch(/^remontik-smeta-\d{4}-\d{2}-\d{2}\.png$/);
  const pngBytes = await readFile(await pngDownload.path());
  expect(Array.from(pngBytes.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  expect(pngBytes.readUInt32BE(16)).toBe(1080);
  expect(pngBytes.readUInt32BE(20)).toBeGreaterThan(600);
  await expect(page.locator('.toast', { hasText: 'Картинка сохранена' })).toBeVisible();

  await dialog.getByRole('button', { name: 'Закрыть' }).click();
  await expect(dialog).toBeHidden();

  // --- Страница публичной ссылки в статической версии честно говорит, что сервер не подключён ---
  await page.goto('./s/abcdefghijklmnop');
  await expect(page.getByRole('heading', { name: 'Ссылки на смету недоступны' })).toBeVisible();
  await expect(page.locator('.share-state__text')).toContainText('работает без сервера');
  await expect(page.getByRole('button', { name: 'Попробовать снова' })).toHaveCount(0);
  await expect(page.locator('.bottom-nav')).toHaveCount(0);
  await expectNoHorizontalOverflow(page);

  // --- Настройки: тексты без обещаний облачной ссылки ---
  await page.goto('./settings');
  await expect(page.getByRole('heading', { name: 'Настройки', exact: true })).toBeVisible();
  const aboutCard = page.locator('.settings-card--about');
  await expect(aboutCard).toContainText('умеет делиться сметой в PDF, картинкой.');
  await expect(aboutCard).not.toContainText('ссылки нужен интернет');
  await expectNoHorizontalOverflow(page);

  // Ни одного запроса к /api/ за весь сценарий: статическая версия работает без сервера.
  expect(apiRequests).toEqual([]);
});

test.describe('глубокие ссылки на статическом хостинге (без service worker)', () => {
  test.use({ serviceWorkers: 'block' });

  test('404.html + SPA-роутер открывают смету, комнату и настройки по прямому адресу', async ({ page, context }) => {
    await seedSampleData(page);
    const roomUrl = page.url();
    const roomId = currentRoomId(page);

    // Перезагрузка на /remontik/estimate: Pages отдаёт 404.html со статусом 404, приложение оживает.
    const estimateResponse = await page.goto('./estimate');
    expect(estimateResponse?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: 'Смета', exact: true })).toBeVisible();
    await expect(page.getByTestId('estimate-plan-total')).toHaveText('41 000 ₽');
    await expect(page.locator('.est-item', { hasText: 'Стол обеденный' })).toBeVisible();
    await expect(page.locator('.est-item', { hasText: 'Стул' })).toBeVisible();
    await expect(page).toHaveURL(/\/remontik\/estimate$/);

    // Прямой заход в комнату в новой вкладке того же браузера (данные из IndexedDB на месте).
    const direct = await context.newPage();
    const roomResponse = await direct.goto(roomUrl);
    expect(roomResponse?.status()).toBe(404);
    await expect(direct.getByRole('heading', { name: 'Кухня', exact: true })).toBeVisible();
    await expect(direct.locator('.product-card', { hasText: 'Стол обеденный' }).locator('.product-card__total')).toHaveText('25 000 ₽');
    await expect(direct.locator('.carousel-counter')).toHaveText('1 / 2');
    await direct.close();

    // Форма нового товара и настройки по прямому адресу.
    const formResponse = await page.goto(`./room/${roomId}/item/new`);
    expect(formResponse?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: 'Новый товар', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Назад к комнате' }).click();
    await expect(page).toHaveURL(new RegExp(`/remontik/room/${roomId}$`));

    const settingsResponse = await page.goto('./settings');
    expect(settingsResponse?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: 'Настройки', exact: true })).toBeVisible();

    // Неизвестный путь внутри подпути — страница «Не найдено», а не белый экран.
    await page.goto('./no-such-page');
    await expect(page.getByRole('heading', { name: 'Такой страницы нет' })).toBeVisible();
  });
});

test('PWA в подпути: service worker, офлайн-перезагрузка и офлайн-переходы', async ({ page, context }) => {
  await gotoHome(page);
  await createRoom(page, 'Зал', [photo('hall.png', [220, 200, 240])]);
  await openRoom(page, 'Зал');
  const roomUrl = page.url();
  await addProduct(page, { title: 'Диван', price: '30000', quantity: '1', status: 'Заказано', note: 'Угловой, серый' });

  // --- Регистрация service worker с областью действия /remontik/ ---
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Зал', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.scope ?? null);
  expect(scope).toBe(`${new URL(page.url()).origin}/remontik/`);
  const swUrl = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    return registration?.active?.scriptURL ?? null;
  });
  expect(swUrl).toBe(`${new URL(page.url()).origin}/remontik/sw.js`);
  await waitForOfflineBannerGone(page);

  // --- Выключаем сеть ---
  await context.setOffline(true);

  // Перезагрузка комнаты без сети: оболочка и данные из IndexedDB доступны.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Зал', exact: true })).toBeVisible();
  await expect(page.locator('.product-card', { hasText: 'Диван' }).locator('.product-card__total')).toHaveText('30 000 ₽');

  // Переход на смету по нижней навигации и её перезагрузка без сети.
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Мои комнаты' })).toBeVisible();
  await expect(homeTotal(page).plan).toHaveText('30 000 ₽');
  await page.getByRole('navigation', { name: 'Основная навигация' }).getByRole('link', { name: 'Смета' }).click();
  await expect(page).toHaveURL(/\/remontik\/estimate$/);
  await expect(page.getByTestId('estimate-plan-total')).toHaveText('30 000 ₽');

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Смета', exact: true })).toBeVisible();
  await expect(page.getByTestId('estimate-bought-total')).toHaveText('30 000 ₽');
  await expect(page.locator('.est-item', { hasText: 'Диван' }).locator('.est-item__note')).toHaveText('Угловой, серый');

  // Прямой заход по глубокой ссылке без сети: service worker отдаёт оболочку из navigateFallback.
  await page.goto(roomUrl);
  await expect(page.getByRole('heading', { name: 'Зал', exact: true })).toBeVisible();
  await expect(page.locator('.product-card', { hasText: 'Диван' })).toBeVisible();

  // Шторка «Поделиться» открывается офлайн; облачной ссылки в статической версии нет.
  await page.goto('./estimate');
  await page.getByRole('button', { name: 'Поделиться', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Поделиться сметой' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.share-disabled')).toBeVisible();
  await expect(dialog.getByRole('button', { name: /^PDF/ })).toBeVisible();
  await dialog.getByRole('button', { name: 'Закрыть' }).click();
  await expect(dialog).toBeHidden();

  await context.setOffline(false);
});
