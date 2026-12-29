import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpDown,
  Camera,
  ChevronLeft,
  ChevronRight,
  Images,
  PackageOpen,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  LIMITS,
  SORT_LABELS,
  SORT_OPTIONS,
  computeStats,
  formatRub,
  pluralizeItems,
  searchProducts,
  sortProducts,
  type SortOption,
} from '@remontik/shared';
import { useRoom, useRoomProducts } from '../db/hooks';
import { addRoomPhotos, removeRoomPhoto, replaceRoomPhoto, setRoomCover } from '../db/repo';
import { processImageFile, processImageFiles } from '../lib/image';
import { usePageTitle } from '../lib/usePageTitle';
import { LocalImage, PhotoPlaceholder } from '../components/LocalImage';
import { EmptyState } from '../components/EmptyState';
import { ProgressBar } from '../components/ProgressBar';
import { ProductCard } from '../components/ProductCard';
import { RoomSheet } from '../components/RoomSheet';
import { StatusSheet } from '../components/StatusSheet';
import { useToast } from '../components/Toast';

export function RoomPage() {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const room = useRoom(roomId);
  const products = useRoomProducts(roomId);

  const [editing, setEditing] = useState(false);
  const [statusProductId, setStatusProductId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortOption>('newest');
  const [slide, setSlide] = useState(0);
  const [photoBusy, setPhotoBusy] = useState(false);

  const trackRef = useRef<HTMLDivElement>(null);
  const slideRef = useRef(0);
  const replaceIndexRef = useRef(0);
  const addInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);

  usePageTitle(room ? room.name : 'Комната');

  // При переходе в другую комнату сбрасываем локальное состояние экрана.
  useEffect(() => {
    setQuery('');
    setSort('newest');
    setSlide(0);
    slideRef.current = 0;
    setStatusProductId(null);
    setEditing(false);
    setPhotoBusy(false);
    if (trackRef.current) trackRef.current.scrollLeft = 0;
  }, [roomId]);

  const photoIds = room?.referencePhotoIds ?? [];
  const photoCount = photoIds.length;

  // Держим активную точку карусели в пределах количества фото.
  useEffect(() => {
    if (slide > Math.max(0, photoCount - 1)) {
      const next = Math.max(0, photoCount - 1);
      setSlide(next);
      slideRef.current = next;
      if (trackRef.current) trackRef.current.scrollLeft = next * trackRef.current.clientWidth;
    }
  }, [photoCount, slide]);

  // При изменении ширины окна выравниваем карусель по текущему слайду.
  useEffect(() => {
    const handleResize = () => {
      const track = trackRef.current;
      if (track) track.scrollLeft = slideRef.current * track.clientWidth;
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const stats = useMemo(() => computeStats(products ?? []), [products]);
  const visibleProducts = useMemo(
    () => sortProducts(searchProducts(products ?? [], query), sort),
    [products, query, sort],
  );

  const statusProduct = useMemo(
    () => (statusProductId && products ? products.find((item) => item.id === statusProductId) ?? null : null),
    [products, statusProductId],
  );

  if (room === undefined || products === undefined) {
    return (
      <div className="page room-page" aria-busy="true">
        <header className="topbar">
          <Link to="/" className="icon-btn icon-btn--soft" aria-label="Назад к комнатам">
            <ArrowLeft size={21} />
          </Link>
          <div className="skeleton skeleton--line" style={{ width: '45%', height: 22 }} />
          <span className="icon-btn icon-btn--hidden" aria-hidden="true" />
        </header>
        <div className="skeleton skeleton--carousel" aria-hidden="true" />
        <div className="skeleton skeleton--block" aria-hidden="true" />
        <div className="skeleton skeleton--block" aria-hidden="true" />
      </div>
    );
  }

  if (room === null) {
    return (
      <div className="page room-page">
        <header className="topbar">
          <Link to="/" className="icon-btn icon-btn--soft" aria-label="Назад к комнатам">
            <ArrowLeft size={21} />
          </Link>
          <div className="topbar__title">
            <h1>Комната</h1>
          </div>
          <span className="icon-btn icon-btn--hidden" aria-hidden="true" />
        </header>
        <EmptyState
          icon={<PackageOpen size={38} strokeWidth={1.7} />}
          title="Комната не найдена"
          text="Возможно, она была удалена или ссылка устарела."
          action={
            <Link to="/" className="btn btn--primary">
              К моим комнатам
            </Link>
          }
        />
      </div>
    );
  }

  const currentPhotoId = photoIds[slide];
  const hasMultiple = photoCount > 1;

  function scrollToSlide(index: number, smooth = true) {
    const track = trackRef.current;
    const clamped = Math.max(0, Math.min(photoCount - 1, index));
    setSlide(clamped);
    slideRef.current = clamped;
    if (track) {
      track.scrollTo({ left: clamped * track.clientWidth, behavior: smooth ? 'smooth' : 'auto' });
    }
  }

  function handleTrackScroll() {
    const track = trackRef.current;
    if (!track || track.clientWidth === 0) return;
    const index = Math.max(0, Math.min(photoCount - 1, Math.round(track.scrollLeft / track.clientWidth)));
    slideRef.current = index;
    setSlide((current) => (current === index ? current : index));
  }

  async function handleAddFiles(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (files.length === 0 || photoBusy) return;

    const free = LIMITS.maxRoomPhotos - photoIds.length;
    if (free <= 0) {
      showToast(`Можно добавить не больше ${LIMITS.maxRoomPhotos} фото`, 'error');
      return;
    }
    const selected = files.slice(0, free);
    if (files.length > free) {
      showToast(`Можно добавить не больше ${LIMITS.maxRoomPhotos} фото — лишние не добавлены`, 'error');
    }
    setPhotoBusy(true);
    try {
      const { images, errors } = await processImageFiles(selected);
      let added = 0;
      if (images.length > 0) added = await addRoomPhotos(room!.id, images);
      for (const error of errors.slice(0, 1)) showToast(error, 'error');
      if (added > 0) {
        showToast(added === 1 ? 'Фото добавлено' : 'Фото добавлены');
        const nextIndex = photoIds.length; // первое добавленное фото
        window.setTimeout(() => scrollToSlide(nextIndex, true), 60);
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Не удалось добавить фото.', 'error');
    } finally {
      setPhotoBusy(false);
    }
  }

  async function handleReplaceFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file || photoBusy) return;
    const index = replaceIndexRef.current;
    setPhotoBusy(true);
    try {
      const image = await processImageFile(file);
      await replaceRoomPhoto(room!.id, index, image);
      showToast('Фото заменено');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Не удалось заменить фото.', 'error');
    } finally {
      setPhotoBusy(false);
    }
  }

  async function handleMakeCover(imageId: string) {
    if (photoBusy) return;
    setPhotoBusy(true);
    try {
      await setRoomCover(room!.id, imageId);
      setSlide(0);
      slideRef.current = 0;
      window.setTimeout(() => scrollToSlide(0, false), 30);
      showToast('Обложка комнаты обновлена');
    } catch {
      showToast('Не удалось выбрать обложку. Попробуй ещё раз.', 'error');
    } finally {
      setPhotoBusy(false);
    }
  }

  async function handleRemovePhoto(imageId: string) {
    if (photoBusy) return;
    setPhotoBusy(true);
    try {
      await removeRoomPhoto(room!.id, imageId);
      showToast('Фото удалено');
    } catch {
      showToast('Не удалось удалить фото. Попробуй ещё раз.', 'error');
    } finally {
      setPhotoBusy(false);
    }
  }

  return (
    <div className="page room-page">
      <header className="topbar">
        <Link to="/" className="icon-btn icon-btn--soft" aria-label="Назад к комнатам">
          <ArrowLeft size={21} />
        </Link>
        <div className="topbar__title">
          <span className="topbar__eyebrow">Комната</span>
          <h1>{room.name}</h1>
        </div>
        <button
          type="button"
          className="icon-btn icon-btn--soft"
          aria-label="Редактировать комнату"
          onClick={() => setEditing(true)}
        >
          <Pencil size={19} />
        </button>
      </header>

      <section className="carousel-section" aria-label="Референсы комнаты" aria-busy={photoBusy}>
        {photoCount > 0 ? (
          <>
            <div className="carousel">
              <div
                className="carousel-track"
                ref={trackRef}
                onScroll={handleTrackScroll}
                tabIndex={0}
                aria-label={`Фото комнаты, слайд ${slide + 1} из ${photoCount}`}
              >
                {photoIds.map((id, index) => (
                  <div className="carousel-slide" key={id}>
                    <LocalImage imageId={id} alt={`Референс ${index + 1} комнаты «${room.name}»`} eager={index === 0} />
                  </div>
                ))}
              </div>

              {hasMultiple ? (
                <>
                  <button
                    type="button"
                    className="carousel-arrow carousel-arrow--prev"
                    aria-label="Предыдущее фото"
                    onClick={() => scrollToSlide(slide - 1)}
                    disabled={slide === 0}
                  >
                    <ChevronLeft size={22} />
                  </button>
                  <button
                    type="button"
                    className="carousel-arrow carousel-arrow--next"
                    aria-label="Следующее фото"
                    onClick={() => scrollToSlide(slide + 1)}
                    disabled={slide === photoCount - 1}
                  >
                    <ChevronRight size={22} />
                  </button>
                </>
              ) : null}

              {slide === 0 ? (
                <span className="carousel-badge">
                  <Star size={13} aria-hidden="true" />
                  Обложка
                </span>
              ) : null}

              <span className="carousel-counter">
                {slide + 1} / {photoCount}
              </span>
            </div>

            {hasMultiple ? (
              <div className="carousel-dots" role="tablist" aria-label="Выбор фото">
                {photoIds.map((id, index) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={index === slide}
                    aria-label={`Фото ${index + 1}`}
                    className={`carousel-dot${index === slide ? ' is-active' : ''}`}
                    onClick={() => scrollToSlide(index)}
                  />
                ))}
              </div>
            ) : null}

            <div className="carousel-actions">
              {slide > 0 && currentPhotoId ? (
                <button
                  type="button"
                  className="chip-btn"
                  onClick={() => handleMakeCover(currentPhotoId)}
                  disabled={photoBusy}
                >
                  <Star size={15} aria-hidden="true" />
                  На обложку
                </button>
              ) : null}
              {currentPhotoId ? (
                <button
                  type="button"
                  className="chip-btn"
                  onClick={() => {
                    replaceIndexRef.current = slide;
                    replaceInputRef.current?.click();
                  }}
                  disabled={photoBusy}
                >
                  <Pencil size={15} aria-hidden="true" />
                  Заменить
                </button>
              ) : null}
              {currentPhotoId ? (
                <button
                  type="button"
                  className="chip-btn chip-btn--danger"
                  onClick={() => handleRemovePhoto(currentPhotoId)}
                  disabled={photoBusy}
                >
                  <Trash2 size={15} aria-hidden="true" />
                  Удалить
                </button>
              ) : null}
              {photoCount < LIMITS.maxRoomPhotos ? (
                <button
                  type="button"
                  className="chip-btn chip-btn--accent"
                  onClick={() => addInputRef.current?.click()}
                  disabled={photoBusy}
                >
                  <Plus size={15} aria-hidden="true" />
                  Добавить фото
                </button>
              ) : null}
            </div>
            {photoBusy ? (
              <p className="carousel-status" role="status">
                <span className="spinner spinner--sm" aria-hidden="true" />
                Обрабатываю фото…
              </p>
            ) : null}
          </>
        ) : (
          <div className="carousel-empty">
            <div className="carousel-empty__icon" aria-hidden="true">
              <Camera size={30} strokeWidth={1.7} />
            </div>
            <p className="carousel-empty__title">Добавь фото-вдохновение</p>
            <p className="carousel-empty__text">
              До {LIMITS.maxRoomPhotos} референсов. Первое фото станет обложкой комнаты.
            </p>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => addInputRef.current?.click()}
              disabled={photoBusy}
            >
              {photoBusy ? <span className="spinner spinner--sm" aria-hidden="true" /> : <Images size={18} aria-hidden="true" />}
              Добавить фото
            </button>
          </div>
        )}

        <input
          ref={addInputRef}
          className="visually-hidden"
          type="file"
          accept="image/*"
          multiple
          onChange={handleAddFiles}
          tabIndex={-1}
          aria-hidden="true"
          data-testid="room-add-photo-input"
        />
        <input
          ref={replaceInputRef}
          className="visually-hidden"
          type="file"
          accept="image/*"
          onChange={handleReplaceFile}
          tabIndex={-1}
          aria-hidden="true"
          data-testid="room-replace-photo-input"
        />
      </section>

      <section className="room-summary card" aria-label="Итог по комнате">
        <div className="room-summary__top">
          <div>
            <p className="room-summary__label">План комнаты</p>
            <p className="room-summary__sum">{formatRub(stats.planKopecks)}</p>
          </div>
          <span className="count-pill">{pluralizeItems(stats.totalCount)}</span>
        </div>
        <ProgressBar value={stats.progress} label={`Прогресс комнаты «${room.name}»`} />
        <div className="room-summary__cols">
          <div>
            <span className="room-summary__col-label">Куплено</span>
            <span className="room-summary__col-value room-summary__col-value--bought">{formatRub(stats.boughtKopecks)}</span>
          </div>
          <div className="room-summary__col--right">
            <span className="room-summary__col-label">Осталось</span>
            <span className="room-summary__col-value">{formatRub(stats.remainingKopecks)}</span>
          </div>
        </div>
        <p className="room-summary__caption">
          Куплено {stats.boughtCount} из {stats.totalCount} · {Math.round(stats.progress * 100)}%
        </p>
      </section>

      <section className="products-section" aria-labelledby="room-products-title">
        <div className="section-head">
          <div className="section-head__title">
            <h2 id="room-products-title">Товары</h2>
            {products.length > 0 ? <span className="count-pill">{products.length}</span> : null}
          </div>
          <button
            type="button"
            className="btn btn--primary btn--sm"
            onClick={() => navigate(`/room/${room.id}/item/new`)}
          >
            <Plus size={18} aria-hidden="true" />
            Товар
          </button>
        </div>

        {products.length > 0 ? (
          <div className="room-toolbar">
            <div className="search-field">
              <Search size={17} aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Поиск по названию и заметке"
                aria-label="Поиск по товарам"
                autoComplete="off"
              />
              {query ? (
                <button type="button" className="search-field__clear" aria-label="Очистить поиск" onClick={() => setQuery('')}>
                  <X size={15} />
                </button>
              ) : null}
            </div>
            <label className="sort-field">
              <ArrowUpDown size={16} aria-hidden="true" />
              <span className="visually-hidden">Сортировка</span>
              <select value={sort} onChange={(event) => setSort(event.target.value as SortOption)} aria-label="Сортировка товаров">
                {SORT_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {SORT_LABELS[option]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}

        {products.length === 0 ? (
          <EmptyState
            compact
            icon={<PackageOpen size={36} strokeWidth={1.7} />}
            title="Здесь пока пусто"
            text="Добавь товары для этой комнаты: цену, количество и статус. Смета и прогресс посчитаются сами."
            action={
              <button type="button" className="btn btn--primary" onClick={() => navigate(`/room/${room.id}/item/new`)}>
                <Plus size={19} aria-hidden="true" />
                Добавить товар
              </button>
            }
          />
        ) : visibleProducts.length === 0 ? (
          <div className="inline-empty">
            <PhotoPlaceholder size={26} icon={<Search size={26} strokeWidth={1.7} />} />
            <p>Ничего не нашлось по запросу «{query.trim()}»</p>
            <button type="button" className="btn btn--soft btn--sm" onClick={() => setQuery('')}>
              Сбросить поиск
            </button>
          </div>
        ) : (
          <div className="product-list">
            {visibleProducts.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                onEdit={() => navigate(`/room/${room.id}/item/${product.id}/edit`)}
                onChangeStatus={() => setStatusProductId(product.id)}
              />
            ))}
          </div>
        )}
      </section>

      {editing ? <RoomSheet room={room} onClose={() => setEditing(false)} /> : null}
      {statusProduct ? <StatusSheet product={statusProduct} onClose={() => setStatusProductId(null)} /> : null}
    </div>
  );
}
