import {
  CreateShareResponseSchema,
  LIMITS,
  SharedEstimateResponseSchema,
  type ShareSnapshot,
  type SharedEstimateResponse,
} from '@remontik/shared';

export type ShareApiErrorCode =
  | 'network'
  | 'too_large'
  | 'rate_limited'
  | 'not_found'
  | 'expired'
  | 'server'
  | 'invalid'
  | 'disabled';

export class ShareApiError extends Error {
  readonly code: ShareApiErrorCode;

  constructor(code: ShareApiErrorCode, message: string) {
    super(message);
    this.name = 'ShareApiError';
    this.code = code;
  }
}

/**
 * Настройка облачных ссылок при сборке (VITE_SHARE_API_BASE):
 * - не задано — API на том же origin (/api/...): Node-сервер, Docker, dev-режим;
 * - «off» — статическая версия без сервера (GitHub Pages): облачные ссылки отключены;
 * - абсолютный URL — внешний сервер «Ремонтика» с включённым CORS.
 */
const RAW_SHARE_API_BASE = (import.meta.env.VITE_SHARE_API_BASE ?? '').trim();
export const shareLinksEnabled = RAW_SHARE_API_BASE.toLowerCase() !== 'off';
const SHARE_API_BASE = (shareLinksEnabled ? RAW_SHARE_API_BASE : '').replace(/\/+$/, '');
/** Базовый путь приложения с завершающим слэшем: «/» или «/remontik/». */
const APP_BASE = import.meta.env.BASE_URL;

const DISABLED_MESSAGE = 'Облачные ссылки не подключены в этой версии приложения. Сохрани смету в PDF или картинкой.';

function apiUrl(path: string): string {
  return `${SHARE_API_BASE}${path}`;
}

async function readJsonSafe(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function apiMessage(data: unknown, fallback: string): string {
  if (data && typeof data === 'object' && 'message' in data && typeof (data as { message?: unknown }).message === 'string') {
    return (data as { message: string }).message;
  }
  return fallback;
}

/** Создаёт облачный read-only снимок сметы и возвращает ссылку вида /s/:id. */
export async function createShareLink(snapshot: ShareSnapshot): Promise<{ id: string; url: string; expiresAt: string }> {
  if (!shareLinksEnabled) {
    throw new ShareApiError('disabled', DISABLED_MESSAGE);
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ShareApiError('network', 'Нет подключения к интернету. Ссылку можно создать, когда появится сеть.');
  }

  const payload = JSON.stringify(snapshot);
  const payloadBytes = new Blob([payload]).size;
  if (payloadBytes > LIMITS.shareMaxPayloadBytes) {
    throw new ShareApiError('too_large', 'Смета слишком большая для ссылки. Попробуй PDF или картинку.');
  }

  let response: Response;
  try {
    response = await fetch(apiUrl('/api/shares'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    });
  } catch {
    throw new ShareApiError('network', 'Не удалось создать ссылку. Проверь интернет и попробуй ещё раз.');
  }

  const data = await readJsonSafe(response);
  if (!response.ok) {
    const code = data && typeof data === 'object' && 'error' in data ? (data as { error?: string }).error : undefined;
    if (response.status === 413 || code === 'payload_too_large') {
      throw new ShareApiError('too_large', 'Смета слишком большая для ссылки. Попробуй PDF или картинку.');
    }
    if (response.status === 429 || code === 'rate_limited') {
      throw new ShareApiError('rate_limited', apiMessage(data, 'Слишком много ссылок за короткое время. Попробуй позже.'));
    }
    throw new ShareApiError('server', apiMessage(data, 'Не удалось создать ссылку. Попробуй ещё раз.'));
  }

  const parsed = CreateShareResponseSchema.safeParse(data);
  if (!parsed.success) {
    throw new ShareApiError('server', 'Сервер вернул неожиданный ответ. Попробуй ещё раз.');
  }

  // Ссылку собираем от текущего origin и базового пути приложения: так она корректно работает
  // и в dev-режиме с прокси, и в подпапке GitHub Pages (/remontik/s/:id).
  return {
    id: parsed.data.id,
    url: `${window.location.origin}${APP_BASE}s/${parsed.data.id}`,
    expiresAt: parsed.data.expiresAt,
  };
}

/** Загружает публичный снимок сметы по id. */
export async function fetchSharedEstimate(shareId: string, signal?: AbortSignal): Promise<SharedEstimateResponse> {
  if (!shareLinksEnabled) {
    throw new ShareApiError(
      'disabled',
      'Приложение работает без сервера, поэтому публичные ссылки на смету недоступны. Попроси отправителя сохранить смету в PDF или картинкой.',
    );
  }
  let response: Response;
  try {
    response = await fetch(apiUrl(`/api/shares/${encodeURIComponent(shareId)}`), {
      signal,
      headers: { Accept: 'application/json' },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ShareApiError('network', 'Не удалось загрузить смету. Проверь подключение к интернету.');
  }

  const data = await readJsonSafe(response);
  if (!response.ok) {
    const code = data && typeof data === 'object' && 'error' in data ? (data as { error?: string }).error : undefined;
    if (response.status === 410 || code === 'expired') {
      throw new ShareApiError('expired', 'Срок действия этой ссылки истёк.');
    }
    if (response.status === 404 || code === 'not_found') {
      throw new ShareApiError('not_found', 'Ссылка не найдена. Возможно, она скопирована с ошибкой.');
    }
    throw new ShareApiError('server', 'Не удалось загрузить смету. Попробуй ещё раз чуть позже.');
  }

  const parsed = SharedEstimateResponseSchema.safeParse(data);
  if (!parsed.success) {
    throw new ShareApiError('invalid', 'Сервер вернул смету в неожиданном формате.');
  }
  return parsed.data;
}
