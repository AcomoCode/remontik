import { useState } from 'react';
import {
  Check,
  ChevronRight,
  CircleCheck,
  Copy,
  FileText,
  Image as ImageIcon,
  Info,
  Link2,
  Share2,
} from 'lucide-react';
import { formatDateRu, type ShareSnapshot } from '@remontik/shared';
import { ShareApiError, createShareLink, shareLinksEnabled } from '../lib/shareApi';
import { copyText, shareLink, shareOrDownloadFile } from '../lib/files';
import { Sheet } from './Sheet';
import { useToast } from './Toast';

interface ShareSheetProps {
  snapshot: ShareSnapshot;
  onClose: () => void;
}

type BusyAction = 'pdf' | 'png' | 'link' | null;

interface LinkResult {
  url: string;
  expiresAt: string;
}

export function ShareSheet({ snapshot, onClose }: ShareSheetProps) {
  const { showToast } = useToast();
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const [error, setError] = useState<string | null>(null);
  const [linkResult, setLinkResult] = useState<LinkResult | null>(null);
  const [copied, setCopied] = useState(false);

  const busy = busyAction !== null;

  async function handlePdf() {
    if (busy) return;
    setError(null);
    setBusyAction('pdf');
    try {
      const { generateEstimatePdf, estimatePdfFileName } = await import('../lib/pdf');
      const blob = await generateEstimatePdf(snapshot);
      setBusyAction(null);
      const result = await shareOrDownloadFile(blob, estimatePdfFileName(), 'Смета на ремонт');
      if (result === 'downloaded') showToast('PDF сохранён');
    } catch (cause) {
      console.error('[remontik] PDF error:', cause);
      setError('Не удалось подготовить PDF. Попробуй ещё раз.');
      setBusyAction(null);
    }
  }

  async function handlePng() {
    if (busy) return;
    setError(null);
    setBusyAction('png');
    try {
      const { generateEstimatePng, estimatePngFileName } = await import('../lib/poster');
      const blob = await generateEstimatePng(snapshot);
      setBusyAction(null);
      const result = await shareOrDownloadFile(blob, estimatePngFileName(), 'Смета на ремонт');
      if (result === 'downloaded') showToast('Картинка сохранена');
    } catch (cause) {
      console.error('[remontik] PNG error:', cause);
      setError('Не удалось подготовить картинку. Попробуй ещё раз.');
      setBusyAction(null);
    }
  }

  async function handleLink() {
    if (busy) return;
    setError(null);
    setBusyAction('link');
    try {
      const result = await createShareLink(snapshot);
      setLinkResult(result);
      setCopied(false);
      showToast('Ссылка на смету готова');
    } catch (cause) {
      setError(cause instanceof ShareApiError ? cause.message : 'Не удалось создать ссылку. Попробуй ещё раз.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCopy() {
    if (!linkResult) return;
    const ok = await copyText(linkResult.url);
    if (ok) {
      setCopied(true);
      showToast('Ссылка скопирована');
    } else {
      showToast('Не удалось скопировать. Выдели ссылку и скопируй вручную.', 'error');
    }
  }

  async function handleNativeShare() {
    if (!linkResult) return;
    const result = await shareLink(linkResult.url, 'Смета на ремонт — Ремонтик', 'Смета на ремонт');
    if (result === 'copied') {
      setCopied(true);
      showToast('Ссылка скопирована');
    } else if (result === 'failed') {
      showToast('Не удалось поделиться ссылкой. Скопируй её вручную.', 'error');
    }
  }

  return (
    <Sheet
      title="Поделиться сметой"
      onClose={onClose}
      dismissible={!busy}
      footer={
        linkResult ? (
          <button type="button" className="btn btn--ghost btn--block" onClick={onClose}>
            Готово
          </button>
        ) : undefined
      }
    >
      <div className="share-note">
        <Info size={18} aria-hidden="true" />
        <p>
          В файл{shareLinksEnabled ? ' и ссылку' : ''} попадут названия, суммы, статусы и заметки. Фото и ссылки на
          маркетплейсы не попадают.
        </p>
      </div>

      {linkResult ? (
        <div className="share-link-result">
          <div className="share-link-result__title">
            <CircleCheck size={20} aria-hidden="true" />
            <span>Ссылка готова</span>
          </div>
          <div className="share-link-row">
            <input
              className="input input--link"
              type="text"
              readOnly
              value={linkResult.url}
              aria-label="Ссылка на смету"
              onFocus={(event) => event.currentTarget.select()}
            />
          </div>
          <p className="share-link-result__hint">
            Действует до {formatDateRu(linkResult.expiresAt)}. Это снимок: изменения в приложении не попадут в старую ссылку.
          </p>
          <div className="share-link-actions">
            <button type="button" className="btn btn--primary" onClick={handleNativeShare}>
              <Share2 size={18} aria-hidden="true" />
              Поделиться
            </button>
            <button type="button" className="btn btn--soft" onClick={handleCopy}>
              {copied ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />}
              {copied ? 'Скопировано' : 'Копировать'}
            </button>
          </div>
          <button type="button" className="link-btn" onClick={() => setLinkResult(null)} disabled={busy}>
            Создать новую ссылку
          </button>
        </div>
      ) : (
        <div className="share-actions">
          <button type="button" className="share-action" onClick={handlePdf} disabled={busy}>
            <span className="share-action__icon share-action__icon--pink" aria-hidden="true">
              <FileText size={22} />
            </span>
            <span className="share-action__text">
              <span className="share-action__title">PDF</span>
              <span className="share-action__desc">Документ A4 для печати и отправки. Работает офлайн.</span>
            </span>
            {busyAction === 'pdf' ? <span className="spinner" aria-label="Готовлю PDF" /> : <ChevronRight size={18} aria-hidden="true" />}
          </button>

          <button type="button" className="share-action" onClick={handlePng} disabled={busy}>
            <span className="share-action__icon share-action__icon--lavender" aria-hidden="true">
              <ImageIcon size={22} />
            </span>
            <span className="share-action__text">
              <span className="share-action__title">Картинка</span>
              <span className="share-action__desc">Красивая вертикальная картинка со всей сметой. Работает офлайн.</span>
            </span>
            {busyAction === 'png' ? <span className="spinner" aria-label="Готовлю картинку" /> : <ChevronRight size={18} aria-hidden="true" />}
          </button>

          {shareLinksEnabled ? (
            <button type="button" className="share-action" onClick={handleLink} disabled={busy}>
              <span className="share-action__icon share-action__icon--mint" aria-hidden="true">
                <Link2 size={22} />
              </span>
              <span className="share-action__text">
                <span className="share-action__title">Ссылка для другого человека</span>
                <span className="share-action__desc">
                  Read-only снимок, действует 90 дней. Нужен интернет; автоматически не обновляется.
                </span>
              </span>
              {busyAction === 'link' ? <span className="spinner" aria-label="Создаю ссылку" /> : <ChevronRight size={18} aria-hidden="true" />}
            </button>
          ) : (
            <div className="share-disabled" role="note">
              <Link2 size={18} aria-hidden="true" />
              <p>
                Ссылка для другого человека в этой версии недоступна: приложение работает без сервера. Сохрани смету в PDF
                или картинкой — они работают офлайн.
              </p>
            </div>
          )}
        </div>
      )}

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </Sheet>
  );
}
