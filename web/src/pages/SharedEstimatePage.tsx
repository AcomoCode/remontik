import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CircleAlert, CloudOff, Clock3, ReceiptText, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  formatDateRu,
  shareStats,
  type SharedEstimateResponse,
} from '@remontik/shared';
import { ShareApiError, fetchSharedEstimate } from '../lib/shareApi';
import { usePageTitle } from '../lib/usePageTitle';
import { Brand } from '../components/Logo';
import { EstimateView, type EstimateViewRoom } from '../components/EstimateView';

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; error: ShareApiError }
  | { status: 'ready'; data: SharedEstimateResponse };

function errorTitle(error: ShareApiError): string {
  switch (error.code) {
    case 'not_found':
      return 'Ссылка не найдена';
    case 'expired':
      return 'Срок действия ссылки истёк';
    case 'network':
      return 'Нет подключения к интернету';
    case 'disabled':
      return 'Ссылки на смету недоступны';
    default:
      return 'Не получилось загрузить смету';
  }
}

function ErrorIcon({ code }: { code: ShareApiError['code'] }) {
  if (code === 'network') return <CloudOff size={38} strokeWidth={1.7} />;
  if (code === 'expired') return <Clock3 size={38} strokeWidth={1.7} />;
  return <CircleAlert size={38} strokeWidth={1.7} />;
}

export function SharedEstimatePage() {
  const { shareId } = useParams<{ shareId: string }>();
  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  usePageTitle('Смета на ремонт');

  useEffect(() => {
    if (!shareId) {
      setState({ status: 'error', error: new ShareApiError('not_found', 'Ссылка не найдена.') });
      return undefined;
    }
    const controller = new AbortController();
    let active = true;
    setState({ status: 'loading' });

    fetchSharedEstimate(shareId, controller.signal)
      .then((data) => {
        if (active) setState({ status: 'ready', data });
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof DOMException && error.name === 'AbortError') return;
        const apiError =
          error instanceof ShareApiError
            ? error
            : new ShareApiError('server', 'Не удалось загрузить смету. Попробуй ещё раз чуть позже.');
        setState({ status: 'error', error: apiError });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [shareId, attempt]);

  const viewRooms: EstimateViewRoom[] = useMemo(() => {
    if (state.status !== 'ready') return [];
    return state.data.snapshot.rooms.map((room, index) => ({
      key: `room-${index}`,
      name: room.name,
      items: room.items,
    }));
  }, [state]);

  const retryable =
    state.status === 'error' && (state.error.code === 'network' || state.error.code === 'server' || state.error.code === 'invalid');

  return (
    <div className="share-page">
      <div className="share-page__inner">
        <header className="share-header">
          <Brand />
          <span className="readonly-badge">
            <ShieldCheck size={15} aria-hidden="true" />
            Только просмотр
          </span>
        </header>

        {state.status === 'loading' ? (
          <div className="share-state" role="status" aria-live="polite">
            <span className="spinner spinner--lg" aria-hidden="true" />
            <h1 className="share-state__title">Загружаем смету…</h1>
            <p className="share-state__text">Это займёт пару секунд. Нужно подключение к интернету.</p>
          </div>
        ) : null}

        {state.status === 'error' ? (
          <div className="share-state" role="alert">
            <div className="share-state__icon" aria-hidden="true">
              <ErrorIcon code={state.error.code} />
            </div>
            <h1 className="share-state__title">{errorTitle(state.error)}</h1>
            <p className="share-state__text">
              {state.error.code === 'not_found' || state.error.code === 'expired'
                ? `${state.error.message} Попроси отправителя создать новую ссылку на смету.`
                : state.error.message}
            </p>
            {retryable ? (
              <button type="button" className="btn btn--primary" onClick={() => setAttempt((value) => value + 1)}>
                <RefreshCw size={18} aria-hidden="true" />
                Попробовать снова
              </button>
            ) : null}
          </div>
        ) : null}

        {state.status === 'ready' ? (
          <>
            <div className="share-intro">
              <p className="share-intro__eyebrow">
                <ReceiptText size={15} aria-hidden="true" />
                Смета на ремонт
              </p>
              <h1 className="share-intro__title">Смета от {formatDateRu(state.data.snapshot.createdAt)}</h1>
              <p className="share-intro__text">
                Это снимок сметы, сделанный {formatDateRu(state.data.createdAt)}. Изменения в приложении не попадают сюда
                автоматически. Ссылка действует до {formatDateRu(state.data.expiresAt)}.
              </p>
            </div>

            <EstimateView rooms={viewRooms} stats={shareStats(state.data.snapshot)} />

            <footer className="share-footer">
              <p>
                Смета составлена в приложении <strong>«Ремонтик»</strong>. Фото товаров и ссылки на маркетплейсы в неё не
                входят.
              </p>
            </footer>
          </>
        ) : null}
      </div>
    </div>
  );
}
