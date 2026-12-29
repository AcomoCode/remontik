export type ShareFileResult = 'shared' | 'cancelled' | 'downloaded';

/** Скачивает Blob через скрытую ссылку (работает и в standalone-PWA на iOS). */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/**
 * Отдаёт файл через нативный share sheet (если браузер умеет делиться файлами),
 * иначе скачивает. На iPhone это позволяет сохранить PDF/PNG/ZIP в «Файлы» или отправить в чат.
 */
export async function shareOrDownloadFile(blob: Blob, filename: string, title: string): Promise<ShareFileResult> {
  try {
    if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
      const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title });
        return 'shared';
      }
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
    // Если нативный шаринг почему-то не сработал — просто скачиваем файл.
  }
  downloadBlob(blob, filename);
  return 'downloaded';
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback ниже
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

/** Делится ссылкой через Web Share API; если он недоступен — копирует в буфер. */
export async function shareLink(url: string, title: string, text?: string): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  try {
    if (typeof navigator.share === 'function') {
      await navigator.share({ title, text, url });
      return 'shared';
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
  }
  return (await copyText(url)) ? 'copied' : 'failed';
}
