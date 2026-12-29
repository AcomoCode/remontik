import { useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, ListFilter, PackageOpen, Sparkles } from 'lucide-react';
import {
  ESTIMATE_FILTERS,
  formatQuantityWithUnit,
  formatRub,
  isPurchased,
  pluralizeItems,
  type EstimateFilter,
  type ShareItem,
  type Stats,
} from '@remontik/shared';
import { EmptyState } from './EmptyState';
import { ProgressBar } from './ProgressBar';
import { StatusChip } from './StatusChip';

export interface EstimateViewRoom {
  key: string;
  name: string;
  items: ShareItem[];
}

interface EstimateViewProps {
  rooms: EstimateViewRoom[];
  /** Общие итоги по всей смете — не зависят от фильтра. */
  stats: Stats;
  emptyAction?: ReactNode;
}

const FILTER_LABELS: Record<EstimateFilter, string> = {
  all: 'Все',
  bought: 'Куплено',
  unbought: 'Не куплено',
};

const ROOM_SUM_LABELS: Record<EstimateFilter, string> = {
  all: 'План комнаты',
  bought: 'Куплено',
  unbought: 'Осталось',
};

function matchesFilter(item: ShareItem, filter: EstimateFilter): boolean {
  if (filter === 'all') return true;
  return isPurchased(item.status) === (filter === 'bought');
}

export function EstimateView({ rooms, stats, emptyAction }: EstimateViewProps) {
  const [filter, setFilter] = useState<EstimateFilter>('all');
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  const percent = Math.round(stats.progress * 100);

  const filterCounts = useMemo(
    () => ({
      all: stats.totalCount,
      bought: stats.boughtCount,
      unbought: stats.totalCount - stats.boughtCount,
    }),
    [stats.totalCount, stats.boughtCount],
  );

  const roomViews = useMemo(
    () =>
      rooms.map((room) => {
        const items = room.items.filter((item) => matchesFilter(item, filter));
        const sumKopecks = items.reduce((acc, item) => acc + item.lineTotalKopecks, 0);
        return { ...room, filteredItems: items, sumKopecks };
      }),
    [rooms, filter],
  );

  const filteredTotalCount = roomViews.reduce((acc, room) => acc + room.filteredItems.length, 0);

  function toggleRoom(key: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <div className="estimate-view">
      <section className="total-card" aria-label="Итоги сметы">
        <div className="total-card__eyebrow">
          <Sparkles size={15} aria-hidden="true" />
          <span>Итоги ремонта</span>
        </div>
        <p className="total-card__label">Общий план</p>
        <p className="total-card__sum" data-testid="estimate-plan-total">
          {formatRub(stats.planKopecks)}
        </p>

        <div className="total-card__stats">
          <div className="total-card__stat">
            <span className="total-card__stat-label">Куплено</span>
            <span className="total-card__stat-value total-card__stat-value--bought" data-testid="estimate-bought-total">
              {formatRub(stats.boughtKopecks)}
            </span>
          </div>
          <div className="total-card__stat total-card__stat--right">
            <span className="total-card__stat-label">Осталось</span>
            <span className="total-card__stat-value" data-testid="estimate-remaining-total">
              {formatRub(stats.remainingKopecks)}
            </span>
          </div>
        </div>

        <ProgressBar value={stats.progress} label="Прогресс ремонта: купленные товары" className="total-card__progress" />
        <p className="total-card__caption">
          Куплено {stats.boughtCount} из {stats.totalCount} · {percent}%
        </p>
      </section>

      <div className="filter-chips" role="group" aria-label="Фильтр сметы">
        {ESTIMATE_FILTERS.map((option) => (
          <button
            key={option}
            type="button"
            className={`filter-chip${filter === option ? ' is-active' : ''}`}
            aria-pressed={filter === option}
            aria-label={`${FILTER_LABELS[option]} ${filterCounts[option]}`}
            onClick={() => setFilter(option)}
          >
            {FILTER_LABELS[option]}
            <span className="filter-chip__count" aria-hidden="true">
              {filterCounts[option]}
            </span>
          </button>
        ))}
      </div>

      {rooms.length === 0 ? (
        <EmptyState
          icon={<PackageOpen size={38} strokeWidth={1.7} />}
          title="Смета пока пустая"
          text="Добавь комнаты и товары — итоги, прогресс и разбивка по комнатам появятся здесь автоматически."
          action={emptyAction}
        />
      ) : (
        <>
          {filteredTotalCount === 0 ? (
            <div className="inline-empty inline-empty--filter" role="status">
              <ListFilter size={26} strokeWidth={1.7} aria-hidden="true" />
              <p>
                {filter === 'bought'
                  ? 'Купленных товаров пока нет. Отметь товар как «Заказано», «Доставлено» или «Установлено» — и он появится здесь.'
                  : 'Все товары уже куплены — некупленных позиций не осталось.'}
              </p>
              <button type="button" className="btn btn--soft btn--sm" onClick={() => setFilter('all')}>
                Показать все
              </button>
            </div>
          ) : null}

          <div className="est-rooms">
            {roomViews.map((room, index) => {
              const isCollapsed = collapsed.has(room.key);
              const bodyId = `est-room-body-${index}`;
              return (
                <section key={room.key} className={`est-room${isCollapsed ? ' is-collapsed' : ''}`}>
                  <button
                    type="button"
                    className="est-room__head"
                    aria-expanded={!isCollapsed}
                    aria-controls={bodyId}
                    onClick={() => toggleRoom(room.key)}
                  >
                    <span className="est-room__chevron" aria-hidden="true">
                      <ChevronDown size={20} />
                    </span>
                    <span className="est-room__title">
                      <span className="est-room__name">{room.name}</span>
                      <span className="est-room__meta">
                        {room.filteredItems.length > 0
                          ? `${pluralizeItems(room.filteredItems.length)} · куплено ${room.filteredItems.filter((item) => isPurchased(item.status)).length} из ${room.filteredItems.length}`
                          : 'нет товаров по фильтру'}
                      </span>
                    </span>
                    <span className="est-room__sum">
                      <span className="est-room__sum-label">{ROOM_SUM_LABELS[filter]}</span>
                      <span className="est-room__sum-value" data-testid={`room-sum-${index}`}>
                        {formatRub(room.sumKopecks)}
                      </span>
                    </span>
                  </button>

                  {!isCollapsed ? (
                    <div className="est-room__body" id={bodyId}>
                      {room.filteredItems.length === 0 ? (
                        <p className="est-room__empty">
                          {filter === 'bought'
                            ? 'В этой комнате пока нет купленных товаров.'
                            : 'В этой комнате все товары уже куплены.'}
                        </p>
                      ) : (
                        <ul className="est-items">
                          {room.filteredItems.map((item, itemIndex) => (
                            <li key={`${item.title}-${itemIndex}`} className="est-item">
                              <div className="est-item__main">
                                <p className="est-item__title">{item.title}</p>
                                <p className="est-item__calc">
                                  {formatQuantityWithUnit(item.quantity, item.unit)} × {formatRub(item.unitPriceKopecks)}
                                </p>
                                {item.note.trim() ? <p className="est-item__note">{item.note.trim()}</p> : null}
                              </div>
                              <div className="est-item__side">
                                <span className="est-item__total">{formatRub(item.lineTotalKopecks)}</span>
                                <StatusChip status={item.status} size="sm" />
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : null}
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
