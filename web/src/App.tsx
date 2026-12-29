import { useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { AppLayout } from './components/AppLayout';
import { PwaUpdater } from './components/PwaUpdater';
import { ToastProvider } from './components/Toast';
import { EstimatePage } from './pages/EstimatePage';
import { HomePage } from './pages/HomePage';
import { NotFoundPage } from './pages/NotFoundPage';
import { ProductFormPage } from './pages/ProductFormPage';
import { RoomPage } from './pages/RoomPage';
import { SettingsPage } from './pages/SettingsPage';
import { SharedEstimatePage } from './pages/SharedEstimatePage';

/**
 * React Router с basename «/remontik» строит ссылку на главную как «/remontik» — без завершающего слэша.
 * Возвращаем слэш, чтобы адрес главной совпадал с областью действия service worker (scope «/remontik/»)
 * и главная корректно открывалась из офлайн-кэша. В корне домена (base «/») ничего не делает.
 */
function useTrailingSlashForHome(): void {
  const location = useLocation();
  useEffect(() => {
    const base = import.meta.env.BASE_URL.replace(/\/+$/, '');
    if (!base) return;
    if (location.pathname === '/' && window.location.pathname === base) {
      window.history.replaceState(
        window.history.state,
        '',
        `${base}/${window.location.search}${window.location.hash}`,
      );
    }
  }, [location.pathname, location.search, location.hash]);
}

export function App() {
  useTrailingSlashForHome();

  return (
    <ToastProvider>
      <Routes>
        {/* Публичная страница сметы по ссылке — без нижней навигации и без доступа к данным приложения. */}
        <Route path="/s/:shareId" element={<SharedEstimatePage />} />
        <Route element={<AppLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/room/:roomId" element={<RoomPage />} />
          <Route path="/room/:roomId/item/new" element={<ProductFormPage />} />
          <Route path="/room/:roomId/item/:itemId/edit" element={<ProductFormPage />} />
          <Route path="/estimate" element={<EstimatePage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
      <PwaUpdater />
    </ToastProvider>
  );
}
