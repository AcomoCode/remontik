// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../src/db/db';
import {
  addRoomPhotos,
  deleteProduct,
  deleteRoom,
  removeRoomPhoto,
  replaceAllData,
  replaceRoomPhoto,
  saveProduct,
  saveRoom,
  setProductStatus,
  setRoomCover,
} from '../src/db/repo';
import { draftFromNew, type DraftPhoto, type NewImage } from '../src/lib/image';

function newImage(seed: number, width = 800, height = 600): NewImage {
  const bytes = new Uint8Array(64);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = (seed + i) % 256;
  return { blob: new Blob([bytes], { type: 'image/jpeg' }), width, height };
}

function draft(seed: number): DraftPhoto {
  return draftFromNew(newImage(seed));
}

beforeEach(async () => {
  await Promise.all([db.rooms.clear(), db.products.clear(), db.images.clear()]);
});

describe('комнаты и фото', () => {
  it('создаёт комнату с референсами и сохраняет порядок обложки', async () => {
    const roomId = await saveRoom({ name: '  Спальня  ', photos: [draft(1), draft(2), draft(3)] });
    const room = await db.rooms.get(roomId);
    expect(room?.name).toBe('Спальня');
    expect(room?.referencePhotoIds).toHaveLength(3);
    expect(await db.images.count()).toBe(3);

    const secondId = room!.referencePhotoIds[1]!;
    await setRoomCover(roomId, secondId);
    const updated = await db.rooms.get(roomId);
    expect(updated?.referencePhotoIds[0]).toBe(secondId);
    expect(updated?.referencePhotoIds).toHaveLength(3);
    expect(new Set(updated?.referencePhotoIds).size).toBe(3);
  });

  it('не добавляет фото сверх лимита 6 и умеет заменять и удалять их', async () => {
    const roomId = await saveRoom({ name: 'Кухня', photos: [draft(1), draft(2)] });
    const added = await addRoomPhotos(roomId, [newImage(3), newImage(4), newImage(5), newImage(6), newImage(7)]);
    expect(added).toBe(4);
    let room = (await db.rooms.get(roomId))!;
    expect(room.referencePhotoIds).toHaveLength(6);
    expect(await db.images.count()).toBe(6);

    expect(await addRoomPhotos(roomId, [newImage(8)])).toBe(0);

    const oldId = room.referencePhotoIds[2]!;
    await replaceRoomPhoto(roomId, 2, newImage(9));
    room = (await db.rooms.get(roomId))!;
    expect(room.referencePhotoIds[2]).not.toBe(oldId);
    expect(await db.images.get(oldId)).toBeUndefined();
    expect(await db.images.count()).toBe(6);

    const toRemove = room.referencePhotoIds[0]!;
    await removeRoomPhoto(roomId, toRemove);
    room = (await db.rooms.get(roomId))!;
    expect(room.referencePhotoIds).toHaveLength(5);
    expect(await db.images.get(toRemove)).toBeUndefined();
  });

  it('удаляет комнату вместе с товарами и всеми фото', async () => {
    const roomId = await saveRoom({ name: 'Зал', photos: [draft(1)] });
    const main = draft(2);
    const extra = draft(3);
    await saveProduct({
      roomId,
      title: 'Диван',
      unitPriceKopecks: 100000,
      quantity: 1,
      unit: 'шт',
      status: 'want',
      mainPhoto: main,
      additionalPhotos: [extra],
    });
    expect(await db.images.count()).toBe(3);

    expect(await deleteRoom(roomId)).toBe(true);
    expect(await db.rooms.count()).toBe(0);
    expect(await db.products.count()).toBe(0);
    expect(await db.images.count()).toBe(0);
    expect(await deleteRoom(roomId)).toBe(false);
  });
});

describe('товары', () => {
  it('создаёт, редактирует и удаляет товар, подчищая фото', async () => {
    const roomId = await saveRoom({ name: 'Ванная', photos: [] });
    const main = draft(1);
    const first = draft(2);
    const second = draft(3);

    const productId = await saveProduct({
      roomId,
      title: 'Смеситель',
      unitPriceKopecks: 45990,
      quantity: 1,
      unit: 'шт',
      status: 'want',
      link: 'https://www.ozon.ru/product/123',
      note: 'Хром',
      mainPhoto: main,
      additionalPhotos: [first, second],
    });

    let product = (await db.products.get(productId))!;
    expect(product.mainPhotoId).toBeTruthy();
    expect(product.additionalPhotoIds).toHaveLength(2);
    expect(product.link).toBe('https://www.ozon.ru/product/123');
    expect(await db.images.count()).toBe(3);

    // Оставляем одно существующее дополнительное фото, меняем главное и поля.
    const updatedMain = draftFromNew(newImage(10));
    const existingAdditionalId = product.additionalPhotoIds[1]!;
    const existingRecord = (await db.images.get(existingAdditionalId))!;

    await saveProduct({
      id: productId,
      roomId,
      title: 'Смеситель кухонный',
      unitPriceKopecks: 52000,
      quantity: 2,
      unit: 'шт',
      status: 'ordered',
      link: '',
      note: '',
      mainPhoto: updatedMain,
      additionalPhotos: [
        {
          key: 'existing',
          imageId: existingAdditionalId,
          blob: existingRecord.blob,
          width: existingRecord.width,
          height: existingRecord.height,
          url: 'blob:existing',
        },
      ],
    });

    product = (await db.products.get(productId))!;
    expect(product.title).toBe('Смеситель кухонный');
    expect(product.unitPriceKopecks).toBe(52000);
    expect(product.quantity).toBe(2);
    expect(product.status).toBe('ordered');
    expect(product.link).toBeUndefined();
    expect(product.note).toBeUndefined();
    expect(product.additionalPhotoIds).toEqual([existingAdditionalId]);
    expect(await db.images.count()).toBe(2);

    await setProductStatus(productId, 'installed');
    expect((await db.products.get(productId))?.status).toBe('installed');

    expect(await deleteProduct(productId)).toBe(true);
    expect(await db.products.get(productId)).toBeUndefined();
    expect(await db.images.count()).toBe(0);
  });

  it('отклоняет товар для несуществующей комнаты', async () => {
    await expect(
      saveProduct({
        roomId: 'missing-room',
        title: 'Лампа',
        unitPriceKopecks: 1000,
        quantity: 1,
        unit: 'шт',
        status: 'want',
        mainPhoto: null,
        additionalPhotos: [],
      }),
    ).rejects.toThrow('Комната не найдена');
  });
});

describe('замена всех данных', () => {
  it('атомарно заменяет комнаты, товары и фото', async () => {
    const roomId = await saveRoom({ name: 'Старая', photos: [draft(1)] });
    await saveProduct({
      roomId,
      title: 'Старый товар',
      unitPriceKopecks: 1000,
      quantity: 1,
      unit: 'шт',
      status: 'want',
      mainPhoto: null,
      additionalPhotos: [],
    });

    const now = Date.now();
    await replaceAllData({
      rooms: [{ id: 'room-new', name: 'Новая', referencePhotoIds: ['img-new'], createdAt: now, updatedAt: now }],
      products: [
        {
          id: 'product-new',
          roomId: 'room-new',
          title: 'Новый товар',
          unitPriceKopecks: 12345,
          quantity: 2,
          unit: 'шт',
          status: 'delivered',
          mainPhotoId: 'img-new',
          additionalPhotoIds: [],
          createdAt: now,
          updatedAt: now,
        },
      ],
      images: [{ id: 'img-new', blob: newImage(5).blob, width: 800, height: 600, createdAt: now }],
    });

    expect(await db.rooms.toArray()).toHaveLength(1);
    expect((await db.rooms.get('room-new'))?.name).toBe('Новая');
    expect(await db.products.toArray()).toHaveLength(1);
    expect(await db.images.count()).toBe(1);
    expect(await db.rooms.get(roomId)).toBeUndefined();
  });
});
