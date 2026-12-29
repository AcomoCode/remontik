import type { ImageRecord } from '../db/db';

export interface NewImage {
  blob: Blob;
  width: number;
  height: number;
}

/** Фото в форме: либо уже сохранённое (imageId), либо новое (blob), с готовым object URL для превью. */
export interface DraftPhoto extends NewImage {
  key: string;
  imageId?: string;
  url: string;
}

export const MAX_IMAGE_SIDE = 1600;
export const JPEG_QUALITY = 0.82;

let keyCounter = 0;
function draftKey(): string {
  keyCounter += 1;
  return `draft-${Date.now()}-${keyCounter}`;
}

export function draftFromNew(image: NewImage): DraftPhoto {
  return {
    key: draftKey(),
    blob: image.blob,
    width: image.width,
    height: image.height,
    url: URL.createObjectURL(image.blob),
  };
}

export function draftFromRecord(record: ImageRecord): DraftPhoto {
  return {
    key: draftKey(),
    imageId: record.id,
    blob: record.blob,
    width: record.width,
    height: record.height,
    url: URL.createObjectURL(record.blob),
  };
}

export function revokeDraft(draft: DraftPhoto): void {
  URL.revokeObjectURL(draft.url);
}

async function decodeWithBitmap(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void } | null> {
  if (typeof createImageBitmap !== 'function') return null;
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      close: () => bitmap.close(),
    };
  } catch {
    return null;
  }
}

async function decodeWithImageElement(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Не удалось открыть фото. Попробуй другой файл.'));
      img.src = objectUrl;
    });
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) throw new Error('Не удалось определить размер фото.');
    return { source: img, width, height, close: () => undefined };
  } catch (error) {
    URL.revokeObjectURL(objectUrl);
    throw error;
  }
}

/**
 * Сжимает фото на клиенте: уменьшает длинную сторону до 1600 px и перекодирует в JPEG.
 * Перекодирование через canvas заодно убирает EXIF-метаданные.
 */
export async function processImageFile(file: File): Promise<NewImage> {
  if (file.type && !file.type.startsWith('image/')) {
    throw new Error(`Файл «${file.name}» не является изображением.`);
  }
  if (file.size === 0) {
    throw new Error('Файл пустой.');
  }

  const decoded = (await decodeWithBitmap(file)) ?? (await decodeWithImageElement(file));
  try {
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(decoded.width, decoded.height));
    const width = Math.max(1, Math.round(decoded.width * scale));
    const height = Math.max(1, Math.round(decoded.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Браузер не поддерживает обработку изображений.');
    // Подложка на случай прозрачных PNG.
    context.fillStyle = '#FFF8F3';
    context.fillRect(0, 0, width, height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(decoded.source, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
    if (!blob) throw new Error('Не удалось сохранить фото.');
    return { blob, width, height };
  } finally {
    decoded.close();
  }
}

/** Обрабатывает несколько файлов, возвращая результаты и ошибки по каждому. */
export async function processImageFiles(
  files: readonly File[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ images: NewImage[]; errors: string[] }> {
  const images: NewImage[] = [];
  const errors: string[] = [];
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    if (!file) continue;
    try {
      images.push(await processImageFile(file));
    } catch (error) {
      errors.push(error instanceof Error ? error.message : `Не удалось обработать файл «${file.name}».`);
    }
    onProgress?.(index + 1, files.length);
  }
  return { images, errors };
}
