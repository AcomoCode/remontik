import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { RefreshCw, WifiOff } from 'lucide-react';

const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

export function PwaUpdater() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      window.setInterval(() => {
        if (navigator.onLine) {
          registration.update().catch(() => undefined);
        }
      }, UPDATE_CHECK_INTERVAL_MS);
    },
    onRegisterError(error) {
      console.error('[remontik] Ошибка регистрации service worker:', error);
    },
  });

  useEffect(() => {
    if (!offlineReady) return undefined;
    const timer = window.setTimeout(() => setOfflineReady(false), 3500);
    return () => window.clearTimeout(timer);
  }, [offlineReady, setOfflineReady]);

  if (!needRefresh && !offlineReady) return null;

  return createPortal(
    <div className="pwa-banner-region" aria-live="polite">
      {needRefresh ? (
        <div className="pwa-banner" role="status">
          <div className="pwa-banner__text">
            <RefreshCw size={18} aria-hidden="true" />
            <span>Доступно обновление «Ремонтика»</span>
          </div>
          <div className="pwa-banner__actions">
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setNeedRefresh(false)}>
              Позже
            </button>
            <button type="button" className="btn btn--primary btn--sm" onClick={() => updateServiceWorker(true)}>
              Обновить
            </button>
          </div>
        </div>
      ) : null}
      {offlineReady && !needRefresh ? (
        <div className="pwa-banner pwa-banner--soft" role="status">
          <div className="pwa-banner__text">
            <WifiOff size={18} aria-hidden="true" />
            <span>Готово! Приложение работает офлайн</span>
          </div>
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
