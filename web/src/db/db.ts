import Dexie, { type Table } from 'dexie';
import type { ProductRecord, RoomRecord } from '@remontik/shared';

export interface ImageRecord {
  id: string;
  blob: Blob;
  width: number;
  height: number;
  createdAt: number;
}

export class RemontikDB extends Dexie {
  rooms!: Table<RoomRecord, string>;
  products!: Table<ProductRecord, string>;
  images!: Table<ImageRecord, string>;

  constructor(name = 'remontik') {
    super(name);
    this.version(1).stores({
      rooms: 'id, createdAt, updatedAt',
      products: 'id, roomId, status, createdAt',
      images: 'id, createdAt',
    });
  }
}

export const db = new RemontikDB();
