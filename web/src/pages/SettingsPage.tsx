import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  ArrowLeft,
  Check,
  Download,
  HardDrive,
  Info,
  Plus,
  Share,
  ShieldCheck,
  Smartphone,
  Upload,
} from 'lucide-react';
import { formatDateRu } from '@remontik/shared';
import { db } from '../db/db';
import { useAllProducts, useRooms } from '../db/hooks';
import { replaceAllData } from '../db/repo';
import {
  backupFileName,
  createBackupZip,
  parseBackupZip,
  type ParsedBackup,
} from '../lib/backup';
import { shareOrDownloadFile } from '../lib/files';
import { shareLinksEnabled } from '../lib/shareApi';
import { usePageTitle } from '../lib/usePageTitle';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useToast } from '../components/Toast';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface PendingImport {
  parsed: ParsedBackup;
  fileName: string;
}

function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(bytes / 1024)} КБ`;
  return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(bytes / (1024 * 1024))} МБ`;
}

function isStandaloneMode(): boolean {
  const media = typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone = Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return media || iosStandalone;
}

export function SettingsPage() {
  usePageTitle('Настройки');
  const { showToast } = useToast();
  const rooms = useRooms();
  const products = useAllProducts();
  const imagesCount = useLiveQuery(() => db.images.count(), []);
  const roomsCount = rooms?.length ?? 0;
  const productsCount = products?.length ?? 0;

  /* --------------------------- Установка PWA --------------------------- */

  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [standalone, setStandalone] = useState(() => isStandaloneMode());
  const [isIOS, setIsIOS] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    const ua = navigator.userAgent;
    setIsIOS(/iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

    const media = typeof window.matchMedia === 'function' ? window.matchMedia('(display-mode: standalone)') : null;
    const onModeChange = () => setStandalone(isStandaloneMode());
    media?.addEventListener?.('change', onModeChange);

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPromptEvent(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      media?.removeEventListener?.('change', onModeChange);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  async function handleInstall() {
    if (!promptEvent || installing) return;
    setInstalling(true);
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === 'accepted') {
        setInstalled(true);
        showToast('Приложение установлено');
      }
      setPromptEvent(null);
    } catch {
      showToast('Не удалось запустить установку. Воспользуйся инструкцией ниже.', 'error');
    } finally {
      setInstalling(false);
    }
  }

  /* --------------------------- Резервная копия -------------------------- */

  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleExport = useCallback(async () => {
    if (exporting) return;
    setImportError(null);
    setExporting(true);
    try {
      const blob = await createBackupZip();
      setExporting(false);
      const result = await shareOrDownloadFile(blob, backupFileName(), 'Резервная копия Ремонтика');
      if (result === 'downloaded') showToast('Резервная копия сохранена');
    } catch (error) {
      console.error('[remontik] backup export error:', error);
      setImportError('Не удалось собрать резервную копию. Попробуй ещё раз.');
      setExporting(false);
    }
  }, [exporting, showToast]);

  async function handleImportFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file || importing) return;
    setImportError(null);

    if (file.size > 512 * 1024 * 1024) {
      setImportError('Файл слишком большой для импорта (больше 512 МБ).');
      return;
    }

    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const parsed = parseBackupZip(bytes);
      setPendingImport({ parsed, fileName: file.name });
    } catch (error) {
      setImportError(error instanceof Error ? error.message : 'Не удалось прочитать архив. Убедись, что это резервная копия «Ремонтика».');
    }
  }

  async function handleConfirmImport() {
    if (!pendingImport || importing) return;
    setImporting(true);
    try {
      const { parsed } = pendingImport;
      await replaceAllData({ rooms: parsed.rooms, products: parsed.products, images: parsed.images });
      setPendingImport(null);
      setImporting(false);
      showToast('Данные восстановлены из копии');
      // Перезагружаем интерфейс, чтобы все экраны и фото точно перечитались из IndexedDB.
      window.setTimeout(() => window.location.reload(), 350);
    } catch (error) {
      console.error('[remontik] backup import error:', error);
      setPendingImport(null);
      setImporting(false);
      setImportError('Не удалось заменить данные. Текущие данные не изменились — попробуй ещё раз.');
    }
  }

  /* ------------------------------ Хранилище ----------------------------- */

  const [usageBytes, setUsageBytes] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    if (navigator.storage?.estimate) {
      navigator.storage
        .estimate()
        .then((estimate) => {
          if (active) setUsageBytes(estimate.usage ?? null);
        })
        .catch(() => undefined);
    }
    return () => {
      active = false;
    };
  }, [roomsCount, productsCount, imagesCount]);

  const appInstalled = standalone || installed;
  const pendingCounts = pendingImport
    ? {
        rooms: pendingImport.parsed.rooms.length,
        products: pendingImport.parsed.products.length,
        images: pendingImport.parsed.images.length,
      }
    : null;

  return (
    <div className="page settings-page">
      <header className="topbar">
        <Link to="/" className="icon-btn icon-btn--soft" aria-label="Назад на главную">
          <ArrowLeft size={21} />
        </Link>
        <div className="topbar__title">
          <span className="topbar__eyebrow">Ремонтик</span>
          <h1>Настройки</h1>
        </div>
        <span className="icon-btn icon-btn--hidden" aria-hidden="true" />
      </header>

      {/* ------------------------------ Установка ----------------------------- */}
      <section className="settings-card" aria-labelledby="settings-install-title">
        <div className="settings-card__head">
          <span className="settings-card__icon settings-card__icon--pink" aria-hidden="true">
            <Smartphone size={21} />
          </span>
          <h2 id="settings-install-title">Приложение на телефоне</h2>
        </div>

        {appInstalled ? (
          <div className="install-done">
            <span className="install-done__icon" aria-hidden="true">
              <Check size={18} />
            </span>
            <div>
              <p className="install-done__title">«Ремонтик» уже установлен</p>
              <p className="settings-text">
                Приложение открывается с домашнего экрана, работает офлайн и хранит данные на этом устройстве.
              </p>
            </div>
          </div>
        ) : (
          <>
            <p className="settings-text">
              Установи «Ремонтик» как приложение — оно откроется с домашнего экрана без адресной строки и будет работать
              без интернета. Комнаты, товары и фото останутся на этом устройстве.
            </p>

            {promptEvent ? (
              <button type="button" className="btn btn--primary btn--block" onClick={handleInstall} disabled={installing}>
                <Download size={18} aria-hidden="true" />
                {installing ? 'Устанавливаю…' : 'Установить приложение'}
              </button>
            ) : null}

            {isIOS ? (
              <ol className="install-steps">
                <li>
                  <span className="install-steps__num">1</span>
                  <span>
                    Открой «Ремонтик» в <strong>Safari</strong>.
                  </span>
                </li>
                <li>
                  <span className="install-steps__num">2</span>
                  <span className="install-steps__text-icon">
                    Нажми <strong>«Поделиться»</strong>
                    <span className="inline-icon" aria-hidden="true">
                      <Share size={15} />
                    </span>
                    внизу экрана.
                  </span>
                </li>
                <li>
                  <span className="install-steps__num">3</span>
                  <span className="install-steps__text-icon">
                    Выбери <strong>«На экран „Домой“»</strong>
                    <span className="inline-icon" aria-hidden="true">
                      <Plus size={15} />
                    </span>
                    и нажми «Добавить».
                  </span>
                </li>
              </ol>
            ) : !promptEvent ? (
              <div className="install-hint">
                <p className="settings-text">
                  В меню браузера выбери <strong>«Установить приложение»</strong> или «Добавить на главный экран». В Chrome
                  и Edge установка доступна по иконке в адресной строке.
                </p>
                <p className="settings-text settings-text--muted">
                  На iPhone: открой сайт в Safari → «Поделиться» → «На экран „Домой“».
                </p>
              </div>
            ) : null}
          </>
        )}
      </section>

      {/* --------------------------- Резервная копия -------------------------- */}
      <section className="settings-card" aria-labelledby="settings-backup-title">
        <div className="settings-card__head">
          <span className="settings-card__icon settings-card__icon--lavender" aria-hidden="true">
            <HardDrive size={21} />
          </span>
          <h2 id="settings-backup-title">Резервная копия</h2>
        </div>

        <p className="settings-text">
          Сохрани все комнаты, товары и фото в один ZIP-архив. Копию можно перенести на другое устройство или восстановить
          после очистки браузера.
        </p>

        <div className="settings-actions">
          <button type="button" className="btn btn--primary btn--block" onClick={handleExport} disabled={exporting || importing}>
            {exporting ? <span className="spinner spinner--sm spinner--light" aria-hidden="true" /> : <Download size={18} aria-hidden="true" />}
            {exporting ? 'Собираю архив…' : 'Сохранить копию (ZIP)'}
          </button>
          <button
            type="button"
            className="btn btn--soft btn--block"
            onClick={() => fileInputRef.current?.click()}
            disabled={exporting || importing}
          >
            <Upload size={18} aria-hidden="true" />
            Восстановить из копии
          </button>
          <input
            ref={fileInputRef}
            className="visually-hidden"
            type="file"
            accept=".zip,application/zip,application/x-zip-compressed"
            onChange={handleImportFile}
            tabIndex={-1}
            aria-hidden="true"
            data-testid="backup-import-input"
          />
        </div>

        {importError ? (
          <p className="form-error" role="alert">
            {importError}
          </p>
        ) : null}

        <div className="settings-note">
          <Info size={16} aria-hidden="true" />
          <p>
            В архив входят и фотографии. Восстановление полностью заменяет текущие данные. Облачные ссылки на смету в
            копию не входят{shareLinksEnabled ? ' — их можно создать заново на экране «Смета».' : '.'}
          </p>
        </div>
      </section>

      {/* ------------------------------ Хранилище ----------------------------- */}
      <section className="settings-card" aria-labelledby="settings-storage-title">
        <div className="settings-card__head">
          <span className="settings-card__icon settings-card__icon--mint" aria-hidden="true">
            <ShieldCheck size={21} />
          </span>
          <h2 id="settings-storage-title">Данные на устройстве</h2>
        </div>

        <dl className="stats-grid">
          <div className="stats-grid__item">
            <dt>Комнаты</dt>
            <dd>{rooms === undefined ? '…' : roomsCount}</dd>
          </div>
          <div className="stats-grid__item">
            <dt>Товары</dt>
            <dd>{products === undefined ? '…' : productsCount}</dd>
          </div>
          <div className="stats-grid__item">
            <dt>Фото</dt>
            <dd>{imagesCount === undefined ? '…' : imagesCount}</dd>
          </div>
          <div className="stats-grid__item">
            <dt>Занято</dt>
            <dd>{formatBytes(usageBytes)}</dd>
          </div>
        </dl>

        <p className="settings-text settings-text--muted">
          Аккаунтов и облачной синхронизации нет: комнаты, товары и фото хранятся только в этом браузере (IndexedDB). При
          очистке данных сайта они удалятся — поэтому делай резервную копию.
        </p>
      </section>

      <section className="settings-card settings-card--about" aria-labelledby="settings-about-title">
        <div className="settings-card__head">
          <span className="settings-card__icon settings-card__icon--butter" aria-hidden="true">
            <Info size={21} />
          </span>
          <h2 id="settings-about-title">О приложении</h2>
        </div>
        <p className="settings-text">
          <strong>Ремонтик</strong> 1.0.0 — уютный план ремонта. Считает смету по комнатам, следит за статусами покупок и
          умеет делиться сметой в PDF, картинкой{shareLinksEnabled ? ' или ссылкой' : ''}.
        </p>
        <p className="settings-text settings-text--muted">
          Смета, PDF и картинка работают офлайн.
          {shareLinksEnabled ? ' Для создания и открытия облачной ссылки нужен интернет.' : ''}
        </p>
      </section>

      {pendingImport && pendingCounts ? (
        <ConfirmDialog
          title="Заменить все данные?"
          message={
            <div className="import-confirm">
              <p>
                Копия от {formatDateRu(pendingImport.parsed.exportedAt)}: комнат — {pendingCounts.rooms}, товаров —{' '}
                {pendingCounts.products}, фото — {pendingCounts.images}.
              </p>
              <p>
                Все текущие комнаты, товары и фото будут <strong>удалены и заменены</strong> данными из архива. Отменить
                это будет нельзя.
              </p>
            </div>
          }
          confirmLabel="Заменить данные"
          cancelLabel="Отмена"
          tone="danger"
          busy={importing}
          onConfirm={handleConfirmImport}
          onCancel={() => {
            if (!importing) setPendingImport(null);
          }}
        />
      ) : null}
    </div>
  );
}
