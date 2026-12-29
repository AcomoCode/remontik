import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Ellipsis,
  Images,
  Pencil,
  Plus,
  Settings,
  Sofa,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  computeStats,
  formatRub,
  groupProductsByRoom,
  pluralizeRu,
  type RoomRecord,
} from '@remontik/shared';
import { useAllProducts, useRooms } from '../db/hooks';
import { deleteRoom } from '../db/repo';
import { Brand } from '../components/Logo';
import { EmptyState } from '../components/EmptyState';
import { LocalImage } from '../components/LocalImage';
import { ProgressBar } from '../components/ProgressBar';
import { Sheet } from '../components/Sheet';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { RoomSheet } from '../components/RoomSheet';
import { useToast } from '../components/Toast';

export function HomePage() {
  const { showToast } = useToast();
  const rooms = useRooms();
  const products = useAllProducts();
  const [roomSheet, setRoomSheet] = useState<{ room: RoomRecord | null } | null>(null);
  const [menuRoom, setMenuRoom] = useState<RoomRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RoomRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loading = rooms === undefined || products === undefined;
  const stats = useMemo(() => computeStats(products ?? []), [products]);
  const productsByRoom = useMemo(() => groupProductsByRoom(products ?? []), [products]);
  const percent = Math.round(stats.progress * 100);

  async function handleDeleteRoom() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteRoom(deleteTarget.id);
      showToast('Комната удалена');
      setDeleteTarget(null);
    } catch {
      showToast('Не удалось удалить комнату. Попробуй ещё раз.', 'error');
    } finally {
      setDeleting(false);
    }
  }

  const targetProductsCount = deleteTarget ? (productsByRoom.get(deleteTarget.id)?.length ?? 0) : 0;

  return (
    <div className="page home-page">
      <header className="topbar topbar--home">
        <Brand />
        <Link to="/settings" className="icon-btn icon-btn--soft" aria-label="Настройки">
          <Settings size={21} />
        </Link>
      </header>

      <section className="total-card" aria-label="Общий итог ремонта">
        <div className="total-card__eyebrow">
          <Sparkles size={15} aria-hidden="true" />
          <span>Общий итог ремонта</span>
        </div>
        <p className="total-card__label">Общий план ремонта</p>
        <p className="total-card__sum">{formatRub(stats.planKopecks)}</p>

        <div className="total-card__stats">
          <div className="total-card__stat">
            <span className="total-card__stat-label">Куплено</span>
            <span className="total-card__stat-value total-card__stat-value--bought">{formatRub(stats.boughtKopecks)}</span>
          </div>
          <div className="total-card__stat total-card__stat--right">
            <span className="total-card__stat-label">Осталось</span>
            <span className="total-card__stat-value">{formatRub(stats.remainingKopecks)}</span>
          </div>
        </div>

        <ProgressBar value={stats.progress} label="Прогресс ремонта: купленные товары" className="total-card__progress" />
        <p className="total-card__caption">
          Куплено {stats.boughtCount} из {stats.totalCount}{' '}
          {pluralizeRu(stats.totalCount, ['товара', 'товаров', 'товаров'])} · {percent}%
        </p>
      </section>

      <section className="rooms-section" aria-labelledby="my-rooms-title">
        <div className="section-head">
          <div className="section-head__title">
            <h2 id="my-rooms-title">Мои комнаты</h2>
            {rooms ? <span className="count-pill">{rooms.length}</span> : null}
          </div>
          <button
            type="button"
            className="btn btn--primary btn--sm"
            onClick={() => setRoomSheet({ room: null })}
            aria-label="Добавить комнату"
          >
            <Plus size={18} aria-hidden="true" />
            Комната
          </button>
        </div>

        {loading ? (
          <div className="rooms-grid" aria-label="Загрузка комнат">
            {[0, 1].map((item) => (
              <div key={item} className="room-card room-card--skeleton" aria-hidden="true">
                <div className="room-card__cover skeleton" />
                <div className="room-card__body">
                  <div className="skeleton skeleton--line" style={{ width: '70%' }} />
                  <div className="skeleton skeleton--line" style={{ width: '45%' }} />
                  <div className="skeleton skeleton--line" style={{ width: '90%' }} />
                </div>
              </div>
            ))}
          </div>
        ) : rooms && rooms.length > 0 ? (
          <div className="rooms-grid">
            {rooms.map((room, index) => {
              const roomProducts = productsByRoom.get(room.id) ?? [];
              const roomStats = computeStats(roomProducts);
              const coverId = room.referencePhotoIds[0];
              return (
                <article className="room-card" key={room.id}>
                  <Link to={`/room/${room.id}`} className="room-card__link">
                    <div className="room-card__cover">
                      <LocalImage
                        imageId={coverId}
                        alt={`Обложка комнаты «${room.name}»`}
                        eager={index < 2}
                        fallback={
                          <div className="photo-placeholder photo-placeholder--room" aria-hidden="true">
                            <Sofa size={36} strokeWidth={1.6} />
                          </div>
                        }
                      />
                      {room.referencePhotoIds.length > 1 ? (
                        <span className="room-card__badge">
                          <Images size={13} aria-hidden="true" />
                          {room.referencePhotoIds.length}
                        </span>
                      ) : null}
                    </div>
                    <div className="room-card__body">
                      <h3 className="room-card__name">{room.name}</h3>
                      <p className="room-card__sum">{formatRub(roomStats.planKopecks)}</p>
                      <ProgressBar value={roomStats.progress} label={`Прогресс комнаты «${room.name}»`} />
                      <p className="room-card__progress">
                        Куплено {roomStats.boughtCount} из {roomStats.totalCount}
                      </p>
                    </div>
                  </Link>
                  <button
                    type="button"
                    className="room-card__menu"
                    aria-label={`Действия с комнатой «${room.name}»`}
                    onClick={() => setMenuRoom(room)}
                  >
                    <Ellipsis size={19} />
                  </button>
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyState
            icon={<Sofa size={38} strokeWidth={1.7} />}
            title="Пока нет комнат"
            text="Начни с той, которую хочется обновить первой: добавь референсы и товары, а смета посчитается сама."
            action={
              <button type="button" className="btn btn--primary" onClick={() => setRoomSheet({ room: null })}>
                <Plus size={19} aria-hidden="true" />
                Комната
              </button>
            }
          />
        )}
      </section>

      {roomSheet ? <RoomSheet room={roomSheet.room} onClose={() => setRoomSheet(null)} /> : null}

      {menuRoom ? (
        <Sheet title={menuRoom.name} onClose={() => setMenuRoom(null)}>
          <div className="action-list">
            <button
              type="button"
              className="action-row"
              onClick={() => {
                const room = menuRoom;
                setMenuRoom(null);
                setRoomSheet({ room });
              }}
            >
              <span className="action-row__icon action-row__icon--lavender" aria-hidden="true">
                <Pencil size={19} />
              </span>
              <span className="action-row__text">Редактировать комнату</span>
            </button>
            <button
              type="button"
              className="action-row action-row--danger"
              onClick={() => {
                const room = menuRoom;
                setMenuRoom(null);
                setDeleteTarget(room);
              }}
            >
              <span className="action-row__icon action-row__icon--danger" aria-hidden="true">
                <Trash2 size={19} />
              </span>
              <span className="action-row__text">Удалить комнату</span>
            </button>
          </div>
        </Sheet>
      ) : null}

      {deleteTarget ? (
        <ConfirmDialog
          title="Удалить комнату?"
          message={
            <p>
              Комната «{deleteTarget.name}» и все её товары
              {targetProductsCount > 0 ? ` (${targetProductsCount})` : ''} и фото будут удалены безвозвратно.
            </p>
          }
          confirmLabel="Удалить"
          busy={deleting}
          onConfirm={handleDeleteRoom}
          onCancel={() => {
            if (!deleting) setDeleteTarget(null);
          }}
        />
      ) : null}
    </div>
  );
}
