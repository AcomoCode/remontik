// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { db } from '../src/db/db';
import { deleteRoom, saveProduct, saveRoom } from '../src/db/repo';
import {
  BACKUP_SCHEMA_VERSION,
  backupFileName,
  createBackupZip,
  importBackupZip,
  parseBackupZip,
} from '../src/lib/backup';
import { draftFromNew } from '../src/lib/image';

function fakeImage(seed: number) {
  const bytes = new Uint8Array(128);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = (seed * 7 + i) % 256;
  return { blob: new Blob([bytes], { type: 'image/jpeg' }), width: 1200, height: 900 };
}

async function zipToBytes(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

beforeEach(async () => {
  await Promise.all([db.rooms.clear(), db.products.clear(), db.images.clear()]);
});

describe('резервная копия', () => {
  it('собирает ZIP с backup.json и фото и читает его обратно без потерь', async () => {
    const roomId = await saveRoom({ name: 'Спальня', photos: [draftFromNew(fakeImage(1)), draftFromNew(fakeImage(2))] });
    const productId = await saveProduct({
      roomId,
      title: 'Кровать',
      unitPriceKopecks: 8999000,
      quantity: 1,
      unit: 'шт',
      status: 'ordered',
      link: 'https://www.wildberries.ru/catalog/123/detail.aspx',
      note: 'Дуб сонома, 160×200',
      mainPhoto: draftFromNew(fakeImage(3)),
      additionalPhotos: [draftFromNew(fakeImage(4))],
    });

    const blob = await createBackupZip();
    expect(blob.type).toBe('application/zip');
    const bytes = await zipToBytes(blob);
    const files = unzipSync(bytes);
    const names = Object.keys(files);
    expect(names).toContain('backup.json');
    expect(names.filter((name) => name.startsWith('images/'))).toHaveLength(4);

    const raw = JSON.parse(strFromU8(files['backup.json']!));
    expect(raw.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(raw.app).toBe('remontik');
    expect(raw.rooms).toHaveLength(1);
    expect(raw.products).toHaveLength(1);
    expect(raw.images).toHaveLength(4);
    // Фото лежат как отдельные JPEG-файлы.
    for (const image of raw.images) {
      expect(files[`images/${image.id}.jpg`]).toBeInstanceOf(Uint8Array);
      expect(files[`images/${image.id}.jpg`]!.length).toBeGreaterThan(0);
    }

    const parsed = parseBackupZip(bytes);
    expect(parsed.rooms).toEqual([expect.objectContaining({ id: roomId, name: 'Спальня' })]);
    expect(parsed.products).toEqual([
      expect.objectContaining({ id: productId, title: 'Кровать', status: 'ordered', note: 'Дуб сонома, 160×200' }),
    ]);
    expect(parsed.images).toHaveLength(4);
    const mainId = parsed.products[0]!.mainPhotoId!;
    const mainImage = parsed.images.find((image) => image.id === mainId)!;
    expect(mainImage.width).toBe(1200);
    expect(mainImage.height).toBe(900);
    expect(mainImage.blob.type).toBe('image/jpeg');
    const restoredBytes = new Uint8Array(await mainImage.blob.arrayBuffer());
    expect(Array.from(restoredBytes)).toEqual(Array.from(new Uint8Array(await fakeImage(3).blob.arrayBuffer())));
  });

  it('восстанавливает данные из копии, полностью заменяя текущие', async () => {
    const roomId = await saveRoom({ name: 'Кухня', photos: [draftFromNew(fakeImage(1))] });
    await saveProduct({
      roomId,
      title: 'Стол',
      unitPriceKopecks: 2500000,
      quantity: 1,
      unit: 'шт',
      status: 'want',
      mainPhoto: null,
      additionalPhotos: [],
    });
    const backupBytes = await zipToBytes(await createBackupZip());

    // Меняем текущие данные: удаляем комнату и добавляем другую.
    await deleteRoom(roomId);
    await saveRoom({ name: 'Временная', photos: [] });
    expect((await db.rooms.toArray()).map((room) => room.name)).toEqual(['Временная']);

    const summary = await importBackupZip(backupBytes);
    expect(summary).toEqual({ rooms: 1, products: 1, images: 1 });
    expect((await db.rooms.toArray()).map((room) => room.name)).toEqual(['Кухня']);
    expect(await db.products.count()).toBe(1);
    expect(await db.images.count()).toBe(1);
  });

  it('пустая копия тоже корректна', async () => {
    const bytes = await zipToBytes(await createBackupZip());
    const parsed = parseBackupZip(bytes);
    expect(parsed.rooms).toEqual([]);
    expect(parsed.products).toEqual([]);
    expect(parsed.images).toEqual([]);
  });

  it('отклоняет мусор вместо ZIP и архив без backup.json', () => {
    expect(() => parseBackupZip(strToU8('это не архив'))).toThrow(/Не удалось открыть архив/);

    const withoutJson = zipSync({ 'readme.txt': strToU8('hello') });
    expect(() => parseBackupZip(withoutJson)).toThrow(/нет файла backup\.json/);
  });

  it('отклоняет копию с битым JSON и с отсутствующим фото', () => {
    const brokenJson = zipSync({ 'backup.json': strToU8('{ "schemaVersion": 1, ') });
    expect(() => parseBackupZip(brokenJson)).toThrow(/повреждён/);

    const missingPhoto = zipSync({
      'backup.json': strToU8(
        JSON.stringify({
          schemaVersion: 1,
          app: 'remontik',
          exportedAt: new Date().toISOString(),
          rooms: [{ id: 'room-1', name: 'Зал', referencePhotoIds: ['ghost-photo'], createdAt: 1, updatedAt: 1 }],
          products: [],
          images: [],
        }),
      ),
    });
    expect(() => parseBackupZip(missingPhoto)).toThrow(/Копия не подходит/);

    const missingFile = zipSync({
      'backup.json': strToU8(
        JSON.stringify({
          schemaVersion: 1,
          app: 'remontik',
          exportedAt: new Date().toISOString(),
          rooms: [],
          products: [],
          images: [{ id: 'img-missing-1', width: 10, height: 10, createdAt: 1 }],
        }),
      ),
    });
    expect(() => parseBackupZip(missingFile)).toThrow(/не хватает изображения/);
  });

  it('имя файла содержит дату', () => {
    expect(backupFileName(new Date(2026, 11, 29))).toBe('remontik-backup-2026-12-29.zip');
  });
});
