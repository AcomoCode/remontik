import { z } from 'zod';

/* ------------------------------------------------------------------ */
/* Константы и базовые типы                                            */
/* ------------------------------------------------------------------ */

export const UNITS = ['шт', 'м²', 'м.п.', 'компл.', 'уп.', 'рулон'] as const;
export type Unit = (typeof UNITS)[number];

export function unitAllowsDecimal(unit: Unit): boolean {
  return unit === 'м²' || unit === 'м.п.';
}

export const STATUSES = ['want', 'ordered', 'delivered', 'installed'] as const;
export type ProductStatus = (typeof STATUSES)[number];

export const STATUS_LABELS: Record<ProductStatus, string> = {
  want: 'Хочу',
  ordered: 'Заказано',
  delivered: 'Доставлено',
  installed: 'Установлено',
};

export const BOUGHT_STATUSES: readonly ProductStatus[] = ['ordered', 'delivered', 'installed'];

export function isPurchased(status: ProductStatus): boolean {
  return status === 'ordered' || status === 'delivered' || status === 'installed';
}

export const ESTIMATE_FILTERS = ['all', 'bought', 'unbought'] as const;
export type EstimateFilter = (typeof ESTIMATE_FILTERS)[number];

export const SORT_OPTIONS = ['newest', 'priceAsc', 'priceDesc', 'title', 'status'] as const;
export type SortOption = (typeof SORT_OPTIONS)[number];

export const SORT_LABELS: Record<SortOption, string> = {
  newest: 'Сначала новые',
  priceAsc: 'Цена: сначала дешевле',
  priceDesc: 'Цена: сначала дороже',
  title: 'Название А–Я',
  status: 'По статусу',
};

export const LIMITS = {
  maxRoomPhotos: 6,
  maxProductPhotos: 6,
  maxTitleLength: 120,
  maxNoteLength: 1000,
  maxPriceKopecks: 9_999_999_999,
  shareTtlDays: 90,
  shareMaxPayloadBytes: 200_000,
} as const;

export interface RoomRecord {
  id: string;
  name: string;
  /** Первое фото — обложка. */
  referencePhotoIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface ProductRecord {
  id: string;
  roomId: string;
  title: string;
  unitPriceKopecks: number;
  quantity: number;
  unit: Unit;
  link?: string;
  status: ProductStatus;
  note?: string;
  mainPhotoId?: string;
  additionalPhotoIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface ProductDraftFields {
  title: string;
  unitPriceKopecks: number;
  quantity: number;
  unit: Unit;
  link?: string;
  status: ProductStatus;
  note?: string;
}

/* ------------------------------------------------------------------ */
/* Расчёты                                                             */
/* ------------------------------------------------------------------ */

export interface Stats {
  planKopecks: number;
  boughtKopecks: number;
  remainingKopecks: number;
  boughtCount: number;
  totalCount: number;
  /** Доля купленных позиций от 0 до 1. */
  progress: number;
}

export function emptyStats(): Stats {
  return {
    planKopecks: 0,
    boughtKopecks: 0,
    remainingKopecks: 0,
    boughtCount: 0,
    totalCount: 0,
    progress: 0,
  };
}

/** Сумма позиции в копейках: цена за единицу × количество, округление до копейки. */
export function itemTotalKopecks(unitPriceKopecks: number, quantity: number): number {
  return Math.round(unitPriceKopecks * quantity);
}

export function computeStats(products: readonly Pick<ProductRecord, 'unitPriceKopecks' | 'quantity' | 'status'>[]): Stats {
  let planKopecks = 0;
  let boughtKopecks = 0;
  let boughtCount = 0;

  for (const product of products) {
    const total = itemTotalKopecks(product.unitPriceKopecks, product.quantity);
    planKopecks += total;
    if (isPurchased(product.status)) {
      boughtKopecks += total;
      boughtCount += 1;
    }
  }

  const totalCount = products.length;
  return {
    planKopecks,
    boughtKopecks,
    remainingKopecks: planKopecks - boughtKopecks,
    boughtCount,
    totalCount,
    progress: totalCount === 0 ? 0 : boughtCount / totalCount,
  };
}

export function groupProductsByRoom(products: readonly ProductRecord[]): Map<string, ProductRecord[]> {
  const map = new Map<string, ProductRecord[]>();
  for (const product of products) {
    const list = map.get(product.roomId);
    if (list) {
      list.push(product);
    } else {
      map.set(product.roomId, [product]);
    }
  }
  return map;
}

export function filterProducts(products: readonly ProductRecord[], filter: EstimateFilter): ProductRecord[] {
  if (filter === 'all') return [...products];
  const wantBought = filter === 'bought';
  return products.filter((product) => isPurchased(product.status) === wantBought);
}

export function sortProducts(products: readonly ProductRecord[], sort: SortOption): ProductRecord[] {
  const list = [...products];
  switch (sort) {
    case 'newest':
      return list.sort((a, b) => b.createdAt - a.createdAt);
    case 'priceAsc':
      return list.sort(
        (a, b) =>
          itemTotalKopecks(a.unitPriceKopecks, a.quantity) - itemTotalKopecks(b.unitPriceKopecks, b.quantity) ||
          b.createdAt - a.createdAt,
      );
    case 'priceDesc':
      return list.sort(
        (a, b) =>
          itemTotalKopecks(b.unitPriceKopecks, b.quantity) - itemTotalKopecks(a.unitPriceKopecks, a.quantity) ||
          b.createdAt - a.createdAt,
      );
    case 'title':
      return list.sort((a, b) => a.title.localeCompare(b.title, 'ru', { sensitivity: 'base' }) || b.createdAt - a.createdAt);
    case 'status':
      return list.sort(
        (a, b) => STATUSES.indexOf(a.status) - STATUSES.indexOf(b.status) || b.createdAt - a.createdAt,
      );
  }
}

export function searchProducts(products: readonly ProductRecord[], query: string): ProductRecord[] {
  const needle = query.trim().toLocaleLowerCase('ru').replace(/ё/g, 'е');
  if (!needle) return [...products];
  return products.filter((product) => {
    const haystack = `${product.title} ${product.note ?? ''}`.toLocaleLowerCase('ru').replace(/ё/g, 'е');
    return haystack.includes(needle);
  });
}

/* ------------------------------------------------------------------ */
/* Форматирование                                                      */
/* ------------------------------------------------------------------ */

const rubFormatterCache = new Map<number, Intl.NumberFormat>();

function getRubFormatter(fractionDigits: number): Intl.NumberFormat {
  let formatter = rubFormatterCache.get(fractionDigits);
  if (!formatter) {
    formatter = new Intl.NumberFormat('ru-RU', {
      style: 'currency',
      currency: 'RUB',
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    });
    rubFormatterCache.set(fractionDigits, formatter);
  }
  return formatter;
}

/** «45 000 ₽» или «45 000,50 ₽». */
export function formatRub(kopecks: number): string {
  const rounded = Math.round(kopecks);
  const fractionDigits = ((rounded % 100) + 100) % 100 === 0 ? 0 : 2;
  return getRubFormatter(fractionDigits).format(rounded / 100);
}

const quantityFormatter = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });

export function formatQuantity(quantity: number): string {
  return quantityFormatter.format(quantity);
}

export function formatQuantityWithUnit(quantity: number, unit: Unit): string {
  return `${formatQuantity(quantity)} ${unit}`;
}

const NATIVE_DATE_FORMAT = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });

/** «29 декабря 2026». */
export function formatDateRu(value: Date | number | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return NATIVE_DATE_FORMAT.format(date).replace(/\s*г\.$/, '');
}

export function formatDateTimeRu(value: Date | number | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return `${formatDateRu(date)}, ${new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' }).format(date)}`;
}

/** Локальная дата для имён файлов: YYYY-MM-DD. */
export function formatDateForFile(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function pluralizeRu(count: number, forms: [one: string, few: string, many: string]): string {
  const abs = Math.abs(count) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return forms[2];
  if (last > 1 && last < 5) return forms[1];
  if (last === 1) return forms[0];
  return forms[2];
}

export function pluralizeItems(count: number): string {
  return `${formatQuantity(count)} ${pluralizeRu(count, ['товар', 'товара', 'товаров'])}`;
}

export function pluralizePositions(count: number): string {
  return `${count} ${pluralizeRu(count, ['позиция', 'позиции', 'позиций'])}`;
}

/* ------------------------------------------------------------------ */
/* Ввод чисел и ссылок                                                 */
/* ------------------------------------------------------------------ */

/** Разбирает десятичную строку (запятая или точка, пробелы как разделители тысяч). NaN при ошибке. */
export function parseDecimalInput(raw: string, maxDecimals = 2): number {
  const cleaned = raw.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return Number.NaN;
  const fraction = cleaned.split('.')[1];
  if (fraction && fraction.length > maxDecimals) return Number.NaN;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : Number.NaN;
}

export function rubToKopecks(raw: string): number | null {
  const value = parseDecimalInput(raw, 2);
  if (Number.isNaN(value)) return null;
  const kopecks = Math.round(value * 100);
  if (kopecks > LIMITS.maxPriceKopecks) return null;
  return kopecks;
}

export function kopecksToInput(kopecks: number): string {
  const fixed = (kopecks / 100).toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return fixed.replace('.', ',');
}

export function quantityToInput(quantity: number): string {
  const fixed = quantity.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
  return fixed.replace('.', ',');
}

export function parseQuantityInput(raw: string, unit: Unit): number {
  const value = parseDecimalInput(raw, unitAllowsDecimal(unit) ? 3 : 0);
  if (Number.isNaN(value) || value <= 0) return Number.NaN;
  if (!unitAllowsDecimal(unit) && !Number.isInteger(value)) return Number.NaN;
  return value;
}

export function isValidUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Нормализует ссылку: добавляет https:// при отсутствии схемы. null — если ссылка некорректна. */
export function normalizeUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  const hasScheme = /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(value);
  const candidate = hasScheme ? value : `https://${value}`;
  return isValidUrl(candidate) ? candidate : null;
}

export function extractDomain(link: string): string {
  try {
    return new URL(link).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return link;
  }
}

/* ------------------------------------------------------------------ */
/* Снимок сметы (шаринг, PDF, PNG, публичная страница)                 */
/* ------------------------------------------------------------------ */

export const ShareItemSchema = z
  .object({
    title: z.string().trim().min(1).max(LIMITS.maxTitleLength),
    quantity: z.number().finite().positive(),
    unit: z.enum(UNITS),
    unitPriceKopecks: z.number().int().nonnegative().max(LIMITS.maxPriceKopecks),
    lineTotalKopecks: z.number().int().nonnegative(),
    status: z.enum(STATUSES),
    note: z.string().max(LIMITS.maxNoteLength).default(''),
  })
  .strict();

export type ShareItem = z.infer<typeof ShareItemSchema>;

export const ShareRoomSchema = z
  .object({
    name: z.string().trim().min(1).max(LIMITS.maxTitleLength),
    items: z.array(ShareItemSchema).max(500),
  })
  .strict();

export type ShareRoom = z.infer<typeof ShareRoomSchema>;

export const ShareTotalsSchema = z
  .object({
    planKopecks: z.number().int().nonnegative(),
    boughtKopecks: z.number().int().nonnegative(),
    remainingKopecks: z.number().int().nonnegative(),
    boughtCount: z.number().int().nonnegative(),
    totalCount: z.number().int().nonnegative(),
  })
  .strict();

export type ShareTotals = z.infer<typeof ShareTotalsSchema>;

const isoDateString = z
  .string()
  .min(10)
  .max(40)
  .refine((value) => !Number.isNaN(Date.parse(value)), { message: 'Некорректная дата' });

export const ShareSnapshotSchema = z
  .object({
    version: z.literal(1),
    createdAt: isoDateString,
    totals: ShareTotalsSchema,
    rooms: z.array(ShareRoomSchema).max(80),
  })
  .strict()
  .superRefine((snapshot, ctx) => {
    let plan = 0;
    let bought = 0;
    let boughtCount = 0;
    let totalCount = 0;
    snapshot.rooms.forEach((room, roomIndex) => {
      room.items.forEach((item, itemIndex) => {
        const expectedLineTotal = itemTotalKopecks(item.unitPriceKopecks, item.quantity);
        if (item.lineTotalKopecks !== expectedLineTotal) {
          ctx.addIssue({
            code: 'custom',
            path: ['rooms', roomIndex, 'items', itemIndex, 'lineTotalKopecks'],
            message: 'Сумма позиции не совпадает с количеством × ценой',
          });
        }
        plan += expectedLineTotal;
        totalCount += 1;
        if (isPurchased(item.status)) {
          bought += expectedLineTotal;
          boughtCount += 1;
        }
      });
    });
    const check = (key: keyof ShareTotals, actual: number, expected: number) => {
      if (actual !== expected) {
        ctx.addIssue({
          code: 'custom',
          path: ['totals', key],
          message: `Итог «${key}» не совпадает с позициями`,
        });
      }
    };
    check('planKopecks', snapshot.totals.planKopecks, plan);
    check('boughtKopecks', snapshot.totals.boughtKopecks, bought);
    check('remainingKopecks', snapshot.totals.remainingKopecks, plan - bought);
    check('boughtCount', snapshot.totals.boughtCount, boughtCount);
    check('totalCount', snapshot.totals.totalCount, totalCount);
  });

export type ShareSnapshot = z.infer<typeof ShareSnapshotSchema>;

export interface ShareableRoom {
  name: string;
  products: readonly Pick<ProductRecord, 'title' | 'quantity' | 'unit' | 'unitPriceKopecks' | 'status' | 'note'>[];
}

/** Собирает снимок сметы из комнат и товаров (без фото и ссылок на маркетплейсы). */
export function buildShareSnapshot(rooms: readonly ShareableRoom[], createdAt: Date = new Date()): ShareSnapshot {
  let planKopecks = 0;
  let boughtKopecks = 0;
  let boughtCount = 0;
  let totalCount = 0;

  const shareRooms: ShareRoom[] = rooms.map((room) => ({
    name: room.name.trim(),
    items: room.products.map((product) => {
      const lineTotalKopecks = itemTotalKopecks(product.unitPriceKopecks, product.quantity);
      planKopecks += lineTotalKopecks;
      totalCount += 1;
      if (isPurchased(product.status)) {
        boughtKopecks += lineTotalKopecks;
        boughtCount += 1;
      }
      return {
        title: product.title.trim(),
        quantity: product.quantity,
        unit: product.unit,
        unitPriceKopecks: product.unitPriceKopecks,
        lineTotalKopecks,
        status: product.status,
        note: (product.note ?? '').trim(),
      };
    }),
  }));

  return {
    version: 1,
    createdAt: createdAt.toISOString(),
    totals: {
      planKopecks,
      boughtKopecks,
      remainingKopecks: planKopecks - boughtKopecks,
      boughtCount,
      totalCount,
    },
    rooms: shareRooms,
  };
}

export function shareStats(snapshot: ShareSnapshot): Stats {
  const { totals } = snapshot;
  return {
    planKopecks: totals.planKopecks,
    boughtKopecks: totals.boughtKopecks,
    remainingKopecks: totals.remainingKopecks,
    boughtCount: totals.boughtCount,
    totalCount: totals.totalCount,
    progress: totals.totalCount === 0 ? 0 : totals.boughtCount / totals.totalCount,
  };
}

export const CreateShareResponseSchema = z.object({
  id: z.string().min(16),
  url: z.string().min(1),
  expiresAt: z.string().min(1),
});
export type CreateShareResponse = z.infer<typeof CreateShareResponseSchema>;

export const SharedEstimateResponseSchema = z.object({
  snapshot: ShareSnapshotSchema,
  createdAt: z.string().min(1),
  expiresAt: z.string().min(1),
});
export type SharedEstimateResponse = z.infer<typeof SharedEstimateResponseSchema>;
