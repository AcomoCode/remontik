import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { gotoHome, openRoom, seedSampleData } from './helpers';

test('смета: общие итоги, фильтры и аккордеон комнат', async ({ page }) => {
  await seedSampleData(page);
  await page.goto('/estimate');
  await expect(page.getByRole('heading', { name: 'Смета', exact: true })).toBeVisible();

  const plan = page.getByTestId('estimate-plan-total');
  const bought = page.getByTestId('estimate-bought-total');
  const remaining = page.getByTestId('estimate-remaining-total');

  await expect(plan).toHaveText('41 000 ₽');
  await expect(bought).toHaveText('25 000 ₽');
  await expect(remaining).toHaveText('16 000 ₽');
  await expect(page.locator('.estimate-view .total-card__caption')).toHaveText('Куплено 1 из 2 · 50%');

  // Все комнаты по умолчанию раскрыты.
  const roomHeader = page.locator('.est-room__head').first();
  await expect(roomHeader).toContainText('Кухня');
  await expect(roomHeader).toHaveAttribute('aria-expanded', 'true');
  await expect(roomHeader.locator('.est-room__sum-label')).toHaveText('План комнаты');
  await expect(page.getByTestId('room-sum-0')).toHaveText('41 000 ₽');
  await expect(page.locator('.est-room__meta')).toContainText('2 товара · куплено 1 из 2');

  const table = page.locator('.est-item', { hasText: 'Стол обеденный' });
  const chair = page.locator('.est-item', { hasText: 'Стул' });
  await expect(table.locator('.est-item__calc')).toHaveText('1 шт × 25 000 ₽');
  await expect(table.locator('.est-item__note')).toHaveText('Дубовый, 140 см');
  await expect(table.locator('.status-chip')).toHaveText('Заказано');
  await expect(table.locator('.est-item__total')).toHaveText('25 000 ₽');
  await expect(chair.locator('.est-item__calc')).toHaveText('2 шт × 8 000 ₽');
  await expect(chair.locator('.est-item__note')).toHaveCount(0);
  await expect(chair.locator('.status-chip')).toHaveText('Хочу');
  await expect(chair.locator('.est-item__total')).toHaveText('16 000 ₽');

  // Фильтр «Куплено»: меняет список и сумму комнаты, но не общие итоги.
  await page.getByRole('button', { name: 'Куплено 1', exact: true }).click();
  await expect(table).toBeVisible();
  await expect(chair).toHaveCount(0);
  await expect(page.getByTestId('room-sum-0')).toHaveText('25 000 ₽');
  await expect(roomHeader.locator('.est-room__sum-label')).toHaveText('Куплено');
  await expect(plan).toHaveText('41 000 ₽');
  await expect(bought).toHaveText('25 000 ₽');
  await expect(remaining).toHaveText('16 000 ₽');

  // Фильтр «Не куплено».
  await page.getByRole('button', { name: 'Не куплено 1', exact: true }).click();
  await expect(table).toHaveCount(0);
  await expect(chair).toBeVisible();
  await expect(page.getByTestId('room-sum-0')).toHaveText('16 000 ₽');
  await expect(roomHeader.locator('.est-room__sum-label')).toHaveText('Осталось');
  await expect(plan).toHaveText('41 000 ₽');

  // Возврат к «Все».
  await page.getByRole('button', { name: 'Все 2', exact: true }).click();
  await expect(table).toBeVisible();
  await expect(chair).toBeVisible();
  await expect(page.getByTestId('room-sum-0')).toHaveText('41 000 ₽');

  // Аккордеон комнаты.
  await roomHeader.click();
  await expect(roomHeader).toHaveAttribute('aria-expanded', 'false');
  await expect(table).toHaveCount(0);
  await expect(chair).toHaveCount(0);
  await expect(page.getByTestId('room-sum-0')).toBeVisible();
  await expect(page.getByTestId('room-sum-0')).toHaveText('41 000 ₽');

  await roomHeader.click();
  await expect(roomHeader).toHaveAttribute('aria-expanded', 'true');
  await expect(table).toBeVisible();
  await expect(chair).toBeVisible();
});

test('экспорт PDF и PNG, облачная ссылка и публичная страница', async ({ page, context }) => {
  await seedSampleData(page);
  await page.goto('/estimate');
  await expect(page.getByTestId('estimate-plan-total')).toHaveText('41 000 ₽');

  // Включаем фильтр «Куплено» — экспорт всё равно должен содержать всю смету.
  await page.getByRole('button', { name: 'Куплено 1', exact: true }).click();
  await expect(page.locator('.est-item', { hasText: 'Стул' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Поделиться' }).click();
  const dialog = page.getByRole('dialog', { name: 'Поделиться сметой' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.share-note')).toContainText('В файл и ссылку попадут названия, суммы, статусы и заметки');
  await expect(dialog.locator('.share-note')).toContainText('Фото и ссылки на маркетплейсы не попадают');

  // --- PDF ---
  const pdfDownloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: /^PDF/ }).click();
  const pdfDownload = await pdfDownloadPromise;
  expect(pdfDownload.suggestedFilename()).toMatch(/^remontik-smeta-\d{4}-\d{2}-\d{2}\.pdf$/);
  const pdfPath = await pdfDownload.path();
  const pdfBytes = await readFile(pdfPath);
  expect(pdfBytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  expect(pdfBytes.length).toBeGreaterThan(5_000);
  expect(pdfBytes.toString('latin1')).toContain('/Type /Page');
  expect(pdfBytes.toString('latin1')).toContain('/Type /Pages');
  expect(pdfBytes.toString('latin1')).toContain('%%EOF');
  await expect(page.locator('.toast', { hasText: 'PDF сохранён' })).toBeVisible();

  // --- PNG ---
  const pngDownloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: /^Картинка/ }).click();
  const pngDownload = await pngDownloadPromise;
  expect(pngDownload.suggestedFilename()).toMatch(/^remontik-smeta-\d{4}-\d{2}-\d{2}\.png$/);
  const pngBytes = await readFile(await pngDownload.path());
  expect(Array.from(pngBytes.subarray(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  const pngWidth = pngBytes.readUInt32BE(16);
  const pngHeight = pngBytes.readUInt32BE(20);
  expect(pngWidth).toBe(1080);
  expect(pngHeight).toBeGreaterThan(600);
  expect(pngBytes.length).toBeGreaterThan(15_000);
  await expect(page.locator('.toast', { hasText: 'Картинка сохранена' })).toBeVisible();

  // --- Облачная ссылка: снимок уходит без фото и ссылок, но со всей сметой ---
  const createSharePromise = page.waitForRequest(
    (request) => request.method() === 'POST' && new URL(request.url()).pathname === '/api/shares',
  );
  await dialog.getByRole('button', { name: /^Ссылка для другого человека/ }).click();
  const createShareRequest = await createSharePromise;
  const payload = createShareRequest.postDataJSON();
  expect(payload.rooms).toHaveLength(1);
  expect(payload.rooms[0].name).toBe('Кухня');
  expect(payload.rooms[0].items).toHaveLength(2);
  const sentTable = payload.rooms[0].items.find((item: { title: string }) => item.title === 'Стол обеденный');
  const sentChair = payload.rooms[0].items.find((item: { title: string }) => item.title === 'Стул');
  expect(sentTable).toMatchObject({ quantity: 1, unit: 'шт', unitPriceKopecks: 2_500_000, lineTotalKopecks: 2_500_000, status: 'ordered' });
  expect(sentTable.note).toBe('Дубовый, 140 см');
  expect(sentChair).toMatchObject({ quantity: 2, lineTotalKopecks: 1_600_000, status: 'want' });
  expect(payload.totals).toMatchObject({
    planKopecks: 4_100_000,
    boughtKopecks: 2_500_000,
    remainingKopecks: 1_600_000,
    totalCount: 2,
    boughtCount: 1,
  });
  const rawPayload = JSON.stringify(payload);
  expect(rawPayload).not.toContain('ozon');
  expect(rawPayload).not.toContain('photo');
  expect(rawPayload).not.toContain('https://');

  await expect(dialog.getByText('Ссылка готова')).toBeVisible();
  const linkInput = dialog.getByLabel('Ссылка на смету');
  const shareUrl = await linkInput.inputValue();
  expect(shareUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/s\/[A-Za-z0-9_-]{16,}$/);
  await expect(dialog.locator('.share-link-result__hint')).toContainText('Это снимок: изменения в приложении не попадут в старую ссылку');
  await dialog.getByRole('button', { name: 'Готово' }).click();
  await expect(dialog).toBeHidden();

  // --- Публичная страница ---
  const shared = await context.newPage();
  await shared.goto(shareUrl);
  await expect(shared.locator('.readonly-badge')).toHaveText('Только просмотр');
  await expect(shared.locator('.share-intro__title')).toHaveText(/^Смета от \d/);
  await expect(shared.locator('.share-intro__text')).toContainText('Ссылка действует до');
  await expect(shared.getByTestId('estimate-plan-total')).toHaveText('41 000 ₽');
  await expect(shared.getByTestId('estimate-bought-total')).toHaveText('25 000 ₽');
  await expect(shared.getByTestId('estimate-remaining-total')).toHaveText('16 000 ₽');
  await expect(shared.locator('.est-room__name')).toHaveText('Кухня');
  await expect(shared.getByText('Стол обеденный')).toBeVisible();
  await expect(shared.getByText('Стул')).toBeVisible();
  await expect(shared.getByText('Дубовый, 140 см')).toBeVisible();
  await expect(shared.getByTestId('room-sum-0')).toHaveText('41 000 ₽');

  // Ни фото, ни ссылок на маркетплейсы, ни элементов редактирования.
  await expect(shared.locator('.estimate-view img')).toHaveCount(0);
  await expect(shared.locator('.estimate-view a')).toHaveCount(0);
  await expect(shared.locator('a[href*="ozon"]')).toHaveCount(0);
  await expect(shared.locator('body')).not.toContainText('ozon');
  await expect(shared.getByRole('button', { name: /Редактировать/ })).toHaveCount(0);
  await expect(shared.locator('.bottom-nav')).toHaveCount(0);
  await expect(shared.locator('.share-footer')).toContainText('Фото товаров и ссылки на маркетплейсы в неё не входят');

  // Фильтры на публичной странице работают так же, как в приложении.
  await shared.getByRole('button', { name: 'Не куплено 1', exact: true }).click();
  await expect(shared.getByText('Стол обеденный')).toHaveCount(0);
  await expect(shared.getByText('Стул')).toBeVisible();
  await expect(shared.getByTestId('room-sum-0')).toHaveText('16 000 ₽');
  await expect(shared.getByTestId('estimate-plan-total')).toHaveText('41 000 ₽');
  await shared.getByRole('button', { name: 'Все 2', exact: true }).click();

  // --- Снимок не обновляется автоматически ---
  await gotoHome(page);
  await openRoom(page, 'Кухня');
  await page.getByRole('button', { name: 'Статус товара «Стул»: Хочу. Изменить' }).click();
  const statusSheet = page.getByRole('dialog', { name: 'Статус товара' });
  await statusSheet.getByRole('button', { name: /^Установлено/ }).click();
  await expect(statusSheet).toBeHidden();
  await expect(page.locator('.room-summary__col-value--bought')).toHaveText('41 000 ₽');

  await shared.reload();
  await expect(shared.getByTestId('estimate-bought-total')).toHaveText('25 000 ₽');
  await expect(shared.getByTestId('estimate-remaining-total')).toHaveText('16 000 ₽');
  await expect(shared.locator('.est-item', { hasText: 'Стул' }).locator('.status-chip')).toHaveText('Хочу');

  // --- Несуществующая ссылка ---
  await shared.goto('/s/aaaaaaaaaaaaaaaa');
  await expect(shared.getByRole('heading', { name: 'Ссылка не найдена' })).toBeVisible();
  await expect(shared.locator('.share-state__text')).toContainText('Попроси отправителя создать новую ссылку');

  await shared.close();
});
