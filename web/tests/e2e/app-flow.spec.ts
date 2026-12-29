import { expect, test, type Page } from '@playwright/test';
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
} from './helpers';

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return doc.scrollWidth - doc.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(1);
}

test('комната, фото, товары, поиск, статус и редактирование', async ({ page }) => {
  await gotoHome(page);
  await expect(page.getByText('Пока нет комнат')).toBeVisible();
  await expect(homeTotal(page).plan).toHaveText('0 ₽');

  // --- Комната с двумя референсами ---
  await createRoom(page, 'Кухня', [photo('room-1.png', [235, 170, 195]), photo('room-2.png', [200, 180, 232])]);
  const card = page.locator('.room-card', { hasText: 'Кухня' });
  await expect(card.locator('.room-card__sum')).toHaveText('0 ₽');
  await expect(card.locator('.room-card__badge')).toHaveText('2');
  await expect(card.locator('img')).toBeVisible();
  await expect(card.locator('.room-card__progress')).toHaveText('Куплено 0 из 0');

  await openRoom(page, 'Кухня');
  await expect(page.locator('.carousel-counter')).toHaveText('1 / 2');
  await expect(page.locator('.carousel-badge')).toHaveText('Обложка');
  await expect(page.getByRole('tab')).toHaveCount(2);

  // Переключаемся на второе фото и делаем его обложкой.
  await page.getByRole('tab', { name: 'Фото 2' }).click();
  await expect(page.locator('.carousel-counter')).toHaveText('2 / 2');
  await expect(page.locator('.carousel-badge')).toHaveCount(0);
  await page.getByRole('button', { name: 'На обложку' }).click();
  await expect(page.locator('.toast', { hasText: 'Обложка комнаты обновлена' })).toBeVisible();
  await expect(page.locator('.carousel-counter')).toHaveText('1 / 2');
  await expect(page.locator('.carousel-badge')).toBeVisible();

  // Добавляем третий референс, заменяем и удаляем текущий.
  await page.locator('[data-testid="room-add-photo-input"]').setInputFiles(photo('room-3.png', [250, 220, 190]));
  await expect(page.getByRole('tab')).toHaveCount(3);
  await expect(page.locator('.toast', { hasText: 'Фото добавлено' })).toBeVisible();

  await page.getByRole('tab', { name: 'Фото 1' }).click();
  await page.locator('[data-testid="room-replace-photo-input"]').setInputFiles(photo('room-new.png', [210, 220, 240]));
  await expect(page.locator('.toast', { hasText: 'Фото заменено' })).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(3);

  await page.locator('.carousel-actions').getByRole('button', { name: 'Удалить' }).click();
  await expect(page.locator('.toast', { hasText: 'Фото удалено' })).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(2);

  // --- Первый товар: с фото, ссылкой, заметкой и статусом «Заказано» ---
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

  await expect(roomSummary(page).plan).toHaveText('25 000 ₽');
  await expect(roomSummary(page).bought).toHaveText('25 000 ₽');
  await expect(roomSummary(page).caption).toHaveText('Куплено 1 из 1 · 100%');

  const tableCard = page.locator('.product-card', { hasText: 'Стол обеденный' });
  await expect(tableCard.locator('.product-card__total')).toHaveText('25 000 ₽');
  await expect(tableCard.locator('.product-card__calc')).toHaveText('1 шт × 25 000 ₽');
  await expect(tableCard.locator('.product-card__domain')).toHaveText('ozon.ru');
  await expect(tableCard.getByRole('link', { name: 'Открыть на маркетплейсе: ozon.ru' })).toHaveAttribute(
    'href',
    'https://www.ozon.ru/product/123456',
  );
  await expect(tableCard.locator('.status-chip')).toHaveText('Заказано');
  await expect(tableCard.locator('img')).toBeVisible();

  // --- Второй товар: без фото, «Хочу» ---
  await addProduct(page, { title: 'Стул', price: '8000', quantity: '2' });
  const chairCard = page.locator('.product-card', { hasText: 'Стул' });
  await expect(chairCard.locator('.product-card__total')).toHaveText('16 000 ₽');
  await expect(chairCard.locator('.product-card__calc')).toHaveText('2 шт × 8 000 ₽');
  await expect(chairCard.locator('.status-chip')).toHaveText('Хочу');
  await expect(chairCard.getByText('Ссылка не добавлена')).toBeVisible();

  await expect(roomSummary(page).plan).toHaveText('41 000 ₽');
  await expect(roomSummary(page).bought).toHaveText('25 000 ₽');
  await expect(roomSummary(page).caption).toHaveText('Куплено 1 из 2 · 50%');

  // --- Поиск по названию и заметке ---
  const search = page.getByRole('searchbox', { name: 'Поиск по товарам' });
  await search.fill('стул');
  await expect(tableCard).toHaveCount(0);
  await expect(chairCard).toBeVisible();
  await search.fill('дубовый');
  await expect(tableCard).toBeVisible();
  await expect(chairCard).toHaveCount(0);
  await page.getByRole('button', { name: 'Очистить поиск' }).click();
  await expect(tableCard).toBeVisible();
  await expect(chairCard).toBeVisible();

  // --- Смена статуса через шторку ---
  await page.getByRole('button', { name: 'Статус товара «Стул»: Хочу. Изменить' }).click();
  const statusSheet = page.getByRole('dialog', { name: 'Статус товара' });
  await expect(statusSheet).toBeVisible();
  await expect(statusSheet.locator('.status-sheet__sum')).toHaveText('16 000 ₽');
  await statusSheet.getByRole('button', { name: /^Установлено/ }).click();
  await expect(statusSheet).toBeHidden();
  await expect(chairCard.locator('.status-chip')).toHaveText('Установлено');
  await expect(roomSummary(page).bought).toHaveText('41 000 ₽');
  await expect(roomSummary(page).caption).toHaveText('Куплено 2 из 2 · 100%');

  await page.getByRole('button', { name: 'Статус товара «Стул»: Установлено. Изменить' }).click();
  await expect(statusSheet).toBeVisible();
  await statusSheet.getByRole('button', { name: /^Хочу/ }).click();
  await expect(statusSheet).toBeHidden();
  await expect(chairCard.locator('.status-chip')).toHaveText('Хочу');
  await expect(roomSummary(page).bought).toHaveText('25 000 ₽');
  await expect(roomSummary(page).caption).toHaveText('Куплено 1 из 2 · 50%');

  // --- Редактирование товара ---
  await page.getByRole('button', { name: 'Редактировать товар: Стол обеденный' }).click();
  await expect(page).toHaveURL(/\/room\/[^/]+\/item\/[^/]+\/edit$/);
  await expect(page.getByRole('heading', { name: 'Редактировать товар', exact: true })).toBeVisible();
  await expect(page.locator('#product-title')).toHaveValue('Стол обеденный');
  await expect(page.locator('#product-price')).toHaveValue('25000');
  await expect(page.locator('#product-qty')).toHaveValue('1');
  await expect(page.locator('#product-link')).toHaveValue('https://www.ozon.ru/product/123456');
  await expect(page.locator('#product-note')).toHaveValue('Дубовый, 140 см');
  await expect(page.getByAltText('Главное фото товара')).toBeVisible();
  await expect(page.locator('.photo-edit-item')).toHaveCount(2);

  await page.locator('#product-qty').fill('2');
  await page.getByRole('radio', { name: 'Установлено', exact: true }).click();
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click();
  await expect(page).toHaveURL(/\/room\/[^/]+$/);
  await expect(page.locator('.toast', { hasText: 'Товар сохранён' })).toBeVisible();
  await expect(tableCard.locator('.product-card__total')).toHaveText('50 000 ₽');
  await expect(tableCard.locator('.product-card__calc')).toHaveText('2 шт × 25 000 ₽');
  await expect(tableCard.locator('.status-chip')).toHaveText('Установлено');
  await expect(roomSummary(page).plan).toHaveText('66 000 ₽');
  await expect(roomSummary(page).bought).toHaveText('50 000 ₽');
  await expect(roomSummary(page).caption).toHaveText('Куплено 1 из 2 · 50%');

  // --- Главная: обложка, сумма и прогресс комнаты ---
  await page.getByRole('link', { name: 'Назад к комнатам' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(homeTotal(page).plan).toHaveText('66 000 ₽');
  await expect(homeTotal(page).root).toContainText('50 000 ₽');
  await expect(homeTotal(page).root).toContainText('16 000 ₽');
  await expect(homeTotal(page).caption).toHaveText('Куплено 1 из 2 товаров · 50%');
  const homeCard = page.locator('.room-card', { hasText: 'Кухня' });
  await expect(homeCard.locator('.room-card__sum')).toHaveText('66 000 ₽');
  await expect(homeCard.locator('.room-card__progress')).toHaveText('Куплено 1 из 2');
  await expect(homeCard.locator('.room-card__badge')).toHaveText('2');
});

test('валидация формы товара, защита от случайного выхода и дробное количество', async ({ page }) => {
  await gotoHome(page);
  await createRoom(page, 'Зал');
  await openRoom(page, 'Зал');
  await expect(page.getByText('Здесь пока пусто')).toBeVisible();

  await page.getByRole('button', { name: 'Добавить товар' }).click();
  await expect(page).toHaveURL(/\/item\/new$/);
  await expect(page.getByRole('heading', { name: 'Новый товар', exact: true })).toBeVisible();
  await expect(page.locator('.photo-main__empty-title')).toHaveText('Главное фото');
  await expect(page.locator('.photo-sub__head')).toContainText('0 из 5');

  // Пустая форма.
  const submit = page.getByRole('button', { name: 'Добавить товар' });
  await submit.click();
  await expect(page.locator('.form-error--card')).toContainText('Проверь выделенные поля — чего-то не хватает.');
  await expect(page.locator('#product-title-error')).toHaveText('Введи название товара');
  await expect(page.locator('#product-price-error')).toHaveText('Укажи цену за единицу');

  // Некорректные цена, количество и ссылка.
  await page.locator('#product-title').fill('Лампа');
  await page.locator('#product-price').fill('12,345');
  await page.locator('#product-qty').fill('1,5');
  await page.locator('#product-link').fill('ftp://files.example.com/lamp');
  await submit.click();
  await expect(page.locator('#product-price-error')).toHaveText('Проверь цену: число до 2 знаков после запятой');
  await expect(page.locator('#product-qty-error')).toHaveText('Для этой единицы — целое число больше нуля');
  await expect(page.locator('#product-link-error')).toHaveText('Проверь ссылку — нужен адрес вида https://…');
  await expect(page.locator('.form-footer__sum')).toHaveText('—');

  // Меняем единицу на м² — дробное количество становится допустимым.
  await page.getByRole('radio', { name: 'м²', exact: true }).click();
  await expect(page.locator('#product-qty-error')).toHaveCount(0);
  await expect(page.locator('#product-qty-hint')).toHaveText('Можно дробное, до 3 знаков');
  await page.locator('#product-price').fill('450,50');
  await page.locator('#product-qty').fill('2,5');
  await page.locator('#product-link').fill('');
  await expect(page.locator('.form-footer__sum')).toHaveText('1 126,25 ₽');
  await expect(page.locator('.form-footer__calc')).toHaveText('2,5 м² × 450,50 ₽');

  // Пытаемся уйти с несохранёнными изменениями.
  await page.getByRole('button', { name: 'Назад к комнате' }).click();
  const leaveDialog = page.getByRole('alertdialog', { name: 'Выйти без сохранения?' });
  await expect(leaveDialog).toBeVisible();
  await leaveDialog.getByRole('button', { name: 'Остаться' }).click();
  await expect(leaveDialog).toBeHidden();
  await expect(page.locator('#product-title')).toHaveValue('Лампа');

  await page.getByRole('button', { name: 'Назад к комнате' }).click();
  await expect(leaveDialog).toBeVisible();
  await leaveDialog.getByRole('button', { name: 'Выйти' }).click();
  await expect(page).toHaveURL(/\/room\/[^/]+$/);
  await expect(page.getByText('Здесь пока пусто')).toBeVisible();

  // Добавляем товар с дробным количеством и единицей м².
  await addProduct(page, { title: 'Краска', price: '450,50', quantity: '2,5', unit: 'м²' });
  const paintCard = page.locator('.product-card', { hasText: 'Краска' });
  await expect(paintCard.locator('.product-card__total')).toHaveText('1 126,25 ₽');
  await expect(paintCard.locator('.product-card__calc')).toHaveText('2,5 м² × 450,50 ₽');
  await expect(roomSummary(page).plan).toHaveText('1 126,25 ₽');
});

test.describe('узкий экран 360×640', () => {
  test.use({ viewport: { width: 360, height: 640 } });

  test('все основные экраны помещаются по ширине без горизонтальной прокрутки', async ({ page }) => {
    await seedSampleData(page);
    const roomUrl = page.url();
    const roomId = currentRoomId(page);

    await expectNoHorizontalOverflow(page);

    await page.goto(roomUrl.replace(/\/room\/.*/, '/room/' + roomId + '/item/new'));
    await expect(page.getByRole('heading', { name: 'Новый товар', exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page);

    await gotoHome(page);
    await expectNoHorizontalOverflow(page);

    await page.goto('/estimate');
    await expect(page.getByRole('heading', { name: 'Смета', exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page);

    await page.getByRole('button', { name: 'Поделиться' }).click();
    const dialog = page.getByRole('dialog', { name: 'Поделиться сметой' });
    await expect(dialog).toBeVisible();
    const dialogBox = await dialog.boundingBox();
    expect(dialogBox?.width ?? 0).toBeLessThanOrEqual(361);
    await dialog.getByRole('button', { name: 'Закрыть' }).click();
    await expect(dialog).toBeHidden();

    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: 'Настройки', exact: true })).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });
});
