import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { ProductRecord, RoomRecord } from '@remontik/shared';
import { db } from './db';

/** Все комнаты, сначала новые. undefined — пока идёт первая загрузка. */
export function useRooms(): RoomRecord[] | undefined {
  return useLiveQuery(() => db.rooms.orderBy('createdAt').reverse().toArray(), []);
}

/** Все товары всех комнат. */
export function useAllProducts(): ProductRecord[] | undefined {
  return useLiveQuery(() => db.products.toArray(), []);
}

/** Комната по id: undefined — загрузка, null — не найдена. */
export function useRoom(roomId: string | undefined): RoomRecord | null | undefined {
  return useLiveQuery(async () => {
    if (!roomId) return null;
    return (await db.rooms.get(roomId)) ?? null;
  }, [roomId]);
}

/** Товары комнаты, сначала новые. undefined — загрузка. */
export function useRoomProducts(roomId: string | undefined): ProductRecord[] | undefined {
  return useLiveQuery(async () => {
    if (!roomId) return [];
    const list = await db.products.where('roomId').equals(roomId).toArray();
    return list.sort((a, b) => b.createdAt - a.createdAt);
  }, [roomId]);
}

/** Товар по id: undefined — загрузка, null — не найден. */
export function useProduct(productId: string | undefined): ProductRecord | null | undefined {
  return useLiveQuery(async () => {
    if (!productId) return null;
    return (await db.products.get(productId)) ?? null;
  }, [productId]);
}

/** Локальный object URL для фото из IndexedDB. */
export function useImageUrl(imageId: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    setUrl(null);
    if (!imageId) return undefined;
    db.images
      .get(imageId)
      .then((record) => {
        if (cancelled || !record) return;
        objectUrl = URL.createObjectURL(record.blob);
        setUrl(objectUrl);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [imageId]);

  return url;
}
