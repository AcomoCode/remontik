import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { z } from 'zod';
import {
  LIMITS,
  STATUSES,
  UNITS,
  formatDateForFile,
  isValidUrl,
  type ProductRecord,
  type RoomRecord,
} from '@remontik/shared';
import { db, type ImageRecord } from '../db/db';
import { replaceAllData } from '../db/repo';

export const BACKUP_SCHEMA_VERSION = 1;
const ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/;

const IdSchema = z.string().regex(ID_PATTERN, 'Некорректный идентификатор');

const RoomBackupSchema = z
  .object({
    id: IdSchema,
    name: z.string().trim().min(1).max(LIMITS.maxTitleLength),
    referencePhotoIds: z.array(IdSchema).max(LIMITS.maxRoomPhotos),
    createdAt: z.number().finite().nonnegative(),
    updatedAt: z.number().finite().nonnegative(),
  })
  .strict();

const ProductBackupSchema = z
  .object({
    id: IdSchema,
    roomId: IdSchema,
    title: z.string().trim().min(1).max(LIMITS.maxTitleLength),
    unitPriceKopecks: z.number().int().nonnegative().max(LIMITS.maxPriceKopecks),
    quantity: z.number().finite().positive(),
    unit: z.enum(UNITS),
    link: z
      .string()
      .max(2048)
      .refine((value) => isValidUrl(value), 'Некорректная ссылка')
      .optional(),
    status: z.enum(STATUSES),
    note: z.string().max(LIMITS.maxNoteLength).optional(),
    mainPhotoId: IdSchema.optional(),
    additionalPhotoIds: z.array(IdSchema).max(LIMITS.maxProductPhotos - 1),
    createdAt: z.number().finite().nonnegative(),
    updatedAt: z.number().finite().nonnegative(),
  })
  .strict();

const ImageMetaSchema = z
  .object({
    id: IdSchema,
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    createdAt: z.number().finite().nonnegative(),
  })
  .strict();

const BackupJsonSchema = z
  .object({
    schemaVersion: z.literal(BACKUP_SCHEMA_VERSION),
    app: z.literal('remontik'),
    exportedAt: z.string().min(10),
    rooms: z.array(RoomBackupSchema).max(500),
    products: z.array(ProductBackupSchema).max(5000),
    images: z.array(ImageMetaSchema).max(10000),
  })
  .strict()
  .superRefine((data, ctx) => {
    const imageIds = new Set<string>();
    for (const image of data.images) {
      if (imageIds.has(image.id)) {
        ctx.addIssue({ code: 'custom', message: `Дублирующийся id изображения: ${image.id}`, path: ['images'] });
      }
      imageIds.add(image.id);
    }

    const roomIds = new Set<string>();
    for (const room of data.rooms) {
      if (roomIds.has(room.id)) {
        ctx.addIssue({ code: 'custom', message: `Дублирующийся id комнаты: ${room.id}`, path: ['rooms'] });
      }
      roomIds.add(room.id);
      if (new Set(room.referencePhotoIds).size !== room.referencePhotoIds.length) {
        ctx.addIssue({ code: 'custom', message: `Повторяющееся фото в комнате «${room.name}»`, path: ['rooms'] });
      }
      for (const photoId of room.referencePhotoIds) {
        if (!imageIds.has(photoId)) {
          ctx.addIssue({ code: 'custom', message: `Фото ${photoId} отсутствует в архиве`, path: ['rooms'] });
        }
      }
    }

    const productIds = new Set<string>();
    const usedImageIds = new Set<string>();
    for (const product of data.products) {
      if (productIds.has(product.id)) {
        ctx.addIssue({ code: 'custom', message: `Дублирующийся id товара: ${product.id}`, path: ['products'] });
      }
      productIds.add(product.id);
      if (!roomIds.has(product.roomId)) {
        ctx.addIssue({ code: 'custom', message: `Товар «${product.title}» ссылается на несуществующую комнату`, path: ['products'] });
      }
      const photoIds = [product.mainPhotoId, ...product.additionalPhotoIds].filter((id): id is string => Boolean(id));
      if (new Set(photoIds).size !== photoIds.length) {
        ctx.addIssue({ code: 'custom', message: `Повторяющееся фото у товара «${product.title}»`, path: ['products'] });
      }
      for (const photoId of photoIds) {
        if (!imageIds.has(photoId)) {
          ctx.addIssue({ code: 'custom', message: `Фото ${photoId} отсутствует в архиве`, path: ['products'] });
        }
        if (usedImageIds.has(photoId)) {
          ctx.addIssue({ code: 'custom', message: `Фото ${photoId} используется несколько раз`, path: ['products'] });
        }
        usedImageIds.add(photoId);
      }
    }

    for (const room of data.rooms) {
      for (const photoId of room.referencePhotoIds) {
        if (usedImageIds.has(photoId)) {
          ctx.addIssue({ code: 'custom', message: `Фото ${photoId} используется и в комнате, и в товаре`, path: ['rooms'] });
        }
        usedImageIds.add(photoId);
      }
    }
  });

export type BackupJson = z.infer<typeof BackupJsonSchema>;

export interface ParsedBackup {
  rooms: RoomRecord[];
  products: ProductRecord[];
  images: ImageRecord[];
  exportedAt: string;
}

export interface BackupSummary {
  rooms: number;
  products: number;
  images: number;
}

/** Собирает ZIP со всеми данными и фото. */
export async function createBackupZip(): Promise<Blob> {
  const [rooms, products, images] = await Promise.all([
    db.rooms.toArray(),
    db.products.toArray(),
    db.images.toArray(),
  ]);

  const files: Record<string, Uint8Array> = {};
  const imageMeta: BackupJson['images'] = [];

  for (const image of images) {
    const bytes = new Uint8Array(await image.blob.arrayBuffer());
    files[`images/${image.id}.jpg`] = bytes;
    imageMeta.push({ id: image.id, width: image.width, height: image.height, createdAt: image.createdAt });
  }

  const json: BackupJson = {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    app: 'remontik',
    exportedAt: new Date().toISOString(),
    rooms,
    products,
    images: imageMeta,
  };
  files['backup.json'] = strToU8(JSON.stringify(json, null, 2));

  const zipped = zipSync(files, { level: 6 });
  const buffer = zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer;
  return new Blob([buffer], { type: 'application/zip' });
}

/** Разбирает и валидирует ZIP, не изменяя текущие данные. */
export function parseBackupZip(bytes: Uint8Array): ParsedBackup {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error('Не удалось открыть архив. Убедись, что это резервная копия «Ремонтика».');
  }

  const jsonBytes = files['backup.json'];
  if (!jsonBytes) {
    throw new Error('В архиве нет файла backup.json. Это не резервная копия «Ремонтика».');
  }

  let raw: unknown;
  try {
    raw = JSON.parse(strFromU8(jsonBytes));
  } catch {
    throw new Error('Файл backup.json повреждён.');
  }

  const parsed = BackupJsonSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new Error(`Копия не подходит: ${first?.message ?? 'неизвестная ошибка формата'}.`);
  }
  const data = parsed.data;

  const images: ImageRecord[] = [];
  for (const meta of data.images) {
    const file = files[`images/${meta.id}.jpg`];
    if (!file || file.length === 0) {
      throw new Error(`В архиве не хватает изображения ${meta.id}.`);
    }
    const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
    images.push({
      id: meta.id,
      blob: new Blob([buffer], { type: 'image/jpeg' }),
      width: meta.width,
      height: meta.height,
      createdAt: meta.createdAt,
    });
  }

  return {
    rooms: data.rooms,
    products: data.products as ProductRecord[],
    images,
    exportedAt: data.exportedAt,
  };
}

/** Проверяет архив и атомарно заменяет текущие данные данными из копии. */
export async function importBackupZip(bytes: Uint8Array): Promise<BackupSummary> {
  const parsed = parseBackupZip(bytes);
  await replaceAllData({ rooms: parsed.rooms, products: parsed.products, images: parsed.images });
  return { rooms: parsed.rooms.length, products: parsed.products.length, images: parsed.images.length };
}

export function backupFileName(date: Date = new Date()): string {
  return `remontik-backup-${formatDateForFile(date)}.zip`;
}
