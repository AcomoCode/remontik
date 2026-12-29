import {
  LIMITS,
  type ProductRecord,
  type ProductStatus,
  type RoomRecord,
  type Unit,
} from '@remontik/shared';
import { db, type ImageRecord } from './db';
import type { DraftPhoto, NewImage } from '../lib/image';

function newId(): string {
  return crypto.randomUUID();
}

function imageRecord(id: string, image: NewImage, createdAt: number): ImageRecord {
  return { id, blob: image.blob, width: image.width, height: image.height, createdAt };
}

function imageIdsOfProduct(product: Pick<ProductRecord, 'mainPhotoId' | 'additionalPhotoIds'>): string[] {
  return [product.mainPhotoId, ...product.additionalPhotoIds].filter((id): id is string => Boolean(id));
}

/* ------------------------------- Комнаты ------------------------------- */

export interface SaveRoomInput {
  roomId?: string;
  name: string;
  photos: DraftPhoto[];
}

export async function saveRoom(input: SaveRoomInput): Promise<string> {
  const name = input.name.trim();
  if (!name) throw new Error('Введите название комнаты.');
  if (name.length > LIMITS.maxTitleLength) throw new Error(`Название не длиннее ${LIMITS.maxTitleLength} символов.`);
  const photos = input.photos.slice(0, LIMITS.maxRoomPhotos);
  const now = Date.now();

  return db.transaction('rw', db.rooms, db.images, async () => {
    const imageIds: string[] = [];
    for (const photo of photos) {
      if (photo.imageId) {
        imageIds.push(photo.imageId);
      } else {
        const id = newId();
        await db.images.add(imageRecord(id, photo, now));
        imageIds.push(id);
      }
    }

    if (!input.roomId) {
      const id = newId();
      await db.rooms.add({ id, name, referencePhotoIds: imageIds, createdAt: now, updatedAt: now });
      return id;
    }

    const existing = await db.rooms.get(input.roomId);
    if (!existing) throw new Error('Комната не найдена.');
    const removed = existing.referencePhotoIds.filter((id) => !imageIds.includes(id));
    await db.rooms.update(input.roomId, { name, referencePhotoIds: imageIds, updatedAt: now });
    if (removed.length > 0) await db.images.bulkDelete(removed);
    return input.roomId;
  });
}

export async function deleteRoom(roomId: string): Promise<boolean> {
  return db.transaction('rw', db.rooms, db.products, db.images, async () => {
    const room = await db.rooms.get(roomId);
    if (!room) return false;
    const products = await db.products.where('roomId').equals(roomId).toArray();
    const imageIds = new Set<string>(room.referencePhotoIds);
    for (const product of products) {
      for (const id of imageIdsOfProduct(product)) imageIds.add(id);
    }
    await db.products.where('roomId').equals(roomId).delete();
    await db.rooms.delete(roomId);
    if (imageIds.size > 0) await db.images.bulkDelete([...imageIds]);
    return true;
  });
}

/** Добавляет новые референсы в конец (не больше лимита). Возвращает количество добавленных. */
export async function addRoomPhotos(roomId: string, images: readonly NewImage[]): Promise<number> {
  if (images.length === 0) return 0;
  const now = Date.now();
  return db.transaction('rw', db.rooms, db.images, async () => {
    const room = await db.rooms.get(roomId);
    if (!room) throw new Error('Комната не найдена.');
    const free = Math.max(0, LIMITS.maxRoomPhotos - room.referencePhotoIds.length);
    const toAdd = images.slice(0, free);
    if (toAdd.length === 0) return 0;
    const addedIds: string[] = [];
    for (const image of toAdd) {
      const id = newId();
      await db.images.add(imageRecord(id, image, now));
      addedIds.push(id);
    }
    await db.rooms.update(roomId, {
      referencePhotoIds: [...room.referencePhotoIds, ...addedIds],
      updatedAt: now,
    });
    return addedIds.length;
  });
}

export async function replaceRoomPhoto(roomId: string, index: number, image: NewImage): Promise<void> {
  const now = Date.now();
  await db.transaction('rw', db.rooms, db.images, async () => {
    const room = await db.rooms.get(roomId);
    if (!room) throw new Error('Комната не найдена.');
    const oldId = room.referencePhotoIds[index];
    if (!oldId) throw new Error('Фото не найдено.');
    const newImageId = newId();
    await db.images.add(imageRecord(newImageId, image, now));
    const referencePhotoIds = [...room.referencePhotoIds];
    referencePhotoIds[index] = newImageId;
    await db.rooms.update(roomId, { referencePhotoIds, updatedAt: now });
    if (!referencePhotoIds.includes(oldId)) await db.images.delete(oldId);
  });
}

export async function setRoomCover(roomId: string, imageId: string): Promise<void> {
  const now = Date.now();
  await db.transaction('rw', db.rooms, async () => {
    const room = await db.rooms.get(roomId);
    if (!room) throw new Error('Комната не найдена.');
    if (!room.referencePhotoIds.includes(imageId) || room.referencePhotoIds[0] === imageId) return;
    const referencePhotoIds = [imageId, ...room.referencePhotoIds.filter((id) => id !== imageId)];
    await db.rooms.update(roomId, { referencePhotoIds, updatedAt: now });
  });
}

export async function removeRoomPhoto(roomId: string, imageId: string): Promise<void> {
  const now = Date.now();
  await db.transaction('rw', db.rooms, db.images, async () => {
    const room = await db.rooms.get(roomId);
    if (!room) throw new Error('Комната не найдена.');
    if (!room.referencePhotoIds.includes(imageId)) return;
    const referencePhotoIds = room.referencePhotoIds.filter((id) => id !== imageId);
    await db.rooms.update(roomId, { referencePhotoIds, updatedAt: now });
    await db.images.delete(imageId);
  });
}

/* -------------------------------- Товары ------------------------------- */

export interface SaveProductInput {
  id?: string;
  roomId: string;
  title: string;
  unitPriceKopecks: number;
  quantity: number;
  unit: Unit;
  link?: string;
  status: ProductStatus;
  note?: string;
  mainPhoto: DraftPhoto | null;
  additionalPhotos: DraftPhoto[];
  /** Фото, удалённые пользователем при редактировании (для очистки, если на них больше никто не ссылается). */
  removedImageIds?: string[];
}

export async function saveProduct(input: SaveProductInput): Promise<string> {
  const title = input.title.trim();
  if (!title) throw new Error('Введите название товара.');
  const note = input.note?.trim() ? input.note.trim() : undefined;
  const link = input.link?.trim() ? input.link.trim() : undefined;
  const additionalPhotos = input.additionalPhotos.slice(0, LIMITS.maxProductPhotos - 1);
  const now = Date.now();

  return db.transaction('rw', db.rooms, db.products, db.images, async () => {
    const room = await db.rooms.get(input.roomId);
    if (!room) throw new Error('Комната не найдена.');

    async function resolvePhoto(draft: DraftPhoto): Promise<string> {
      if (draft.imageId) return draft.imageId;
      const id = newId();
      await db.images.add(imageRecord(id, draft, now));
      return id;
    }

    const mainPhotoId = input.mainPhoto ? await resolvePhoto(input.mainPhoto) : undefined;
    const additionalPhotoIds: string[] = [];
    for (const photo of additionalPhotos) {
      additionalPhotoIds.push(await resolvePhoto(photo));
    }
    const keptIds = new Set<string>([...(mainPhotoId ? [mainPhotoId] : []), ...additionalPhotoIds]);

    const fields = {
      title,
      unitPriceKopecks: input.unitPriceKopecks,
      quantity: input.quantity,
      unit: input.unit,
      status: input.status,
      additionalPhotoIds,
      updatedAt: now,
    };

    if (!input.id) {
      const id = newId();
      const record: ProductRecord = {
        id,
        roomId: input.roomId,
        ...fields,
        createdAt: now,
      };
      if (mainPhotoId) record.mainPhotoId = mainPhotoId;
      if (link) record.link = link;
      if (note) record.note = note;
      await db.products.add(record);
      return id;
    }

    const previous = await db.products.get(input.id);
    if (!previous) throw new Error('Товар не найден.');
    const removed = new Set<string>([...imageIdsOfProduct(previous), ...(input.removedImageIds ?? [])]);
    for (const id of keptIds) removed.delete(id);

    const updated: ProductRecord = {
      ...previous,
      ...fields,
      unitPriceKopecks: input.unitPriceKopecks,
      quantity: input.quantity,
      unit: input.unit,
      status: input.status,
      additionalPhotoIds,
      updatedAt: now,
    };
    delete updated.mainPhotoId;
    delete updated.link;
    delete updated.note;
    if (mainPhotoId) updated.mainPhotoId = mainPhotoId;
    if (link) updated.link = link;
    if (note) updated.note = note;

    await db.products.put(updated);
    if (removed.size > 0) await db.images.bulkDelete([...removed]);
    return input.id;
  });
}

export async function setProductStatus(productId: string, status: ProductStatus): Promise<void> {
  await db.products.update(productId, { status, updatedAt: Date.now() });
}

export async function deleteProduct(productId: string): Promise<boolean> {
  return db.transaction('rw', db.products, db.images, async () => {
    const product = await db.products.get(productId);
    if (!product) return false;
    const imageIds = imageIdsOfProduct(product);
    await db.products.delete(productId);
    if (imageIds.length > 0) await db.images.bulkDelete(imageIds);
    return true;
  });
}

/** Полная замена всех данных (используется при импорте резервной копии). */
export async function replaceAllData(data: {
  rooms: RoomRecord[];
  products: ProductRecord[];
  images: ImageRecord[];
}): Promise<void> {
  await db.transaction('rw', db.rooms, db.products, db.images, async () => {
    await Promise.all([db.rooms.clear(), db.products.clear(), db.images.clear()]);
    if (data.rooms.length > 0) await db.rooms.bulkAdd(data.rooms);
    if (data.products.length > 0) await db.products.bulkAdd(data.products);
    if (data.images.length > 0) await db.images.bulkAdd(data.images);
  });
}
