import { useState } from 'react';
import { Check } from 'lucide-react';
import {
  STATUSES,
  STATUS_LABELS,
  formatRub,
  itemTotalKopecks,
  type ProductRecord,
  type ProductStatus,
} from '@remontik/shared';
import { setProductStatus } from '../db/repo';
import { Sheet } from './Sheet';
import { STATUS_ICONS } from './StatusChip';
import { useToast } from './Toast';

const STATUS_HINTS: Record<ProductStatus, string> = {
  want: 'Присмотрела, но ещё не заказала — в смете считается планом',
  ordered: 'Уже заказано — считается купленным',
  delivered: 'Посылка у тебя — считается купленной',
  installed: 'Всё на месте и установлено — считается купленной',
};

interface StatusSheetProps {
  product: ProductRecord;
  onClose: () => void;
}

export function StatusSheet({ product, onClose }: StatusSheetProps) {
  const { showToast } = useToast();
  const [busyStatus, setBusyStatus] = useState<ProductStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function choose(status: ProductStatus) {
    if (busyStatus) return;
    if (status === product.status) {
      onClose();
      return;
    }
    setBusyStatus(status);
    setError(null);
    try {
      await setProductStatus(product.id, status);
      showToast(`Статус: ${STATUS_LABELS[status]}`);
      onClose();
    } catch {
      setError('Не удалось сохранить статус. Попробуй ещё раз.');
      setBusyStatus(null);
    }
  }

  return (
    <Sheet title="Статус товара" onClose={onClose} dismissible={!busyStatus}>
      <div className="status-sheet__product">
        <p className="status-sheet__name">{product.title}</p>
        <p className="status-sheet__sum">{formatRub(itemTotalKopecks(product.unitPriceKopecks, product.quantity))}</p>
      </div>

      <div className="status-options" role="group" aria-label="Выбери статус товара">
        {STATUSES.map((status) => {
          const Icon = STATUS_ICONS[status];
          const active = product.status === status;
          return (
            <button
              key={status}
              type="button"
              className={`status-option status-option--${status}${active ? ' is-active' : ''}`}
              onClick={() => choose(status)}
              disabled={Boolean(busyStatus)}
              aria-pressed={active}
            >
              <span className="status-option__icon" aria-hidden="true">
                <Icon size={20} />
              </span>
              <span className="status-option__text">
                <span className="status-option__label">{STATUS_LABELS[status]}</span>
                <span className="status-option__hint">{STATUS_HINTS[status]}</span>
              </span>
              {busyStatus === status ? (
                <span className="spinner spinner--sm" aria-label="Сохраняю" />
              ) : active ? (
                <Check size={20} className="status-option__check" aria-hidden="true" />
              ) : null}
            </button>
          );
        })}
      </div>

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </Sheet>
  );
}
