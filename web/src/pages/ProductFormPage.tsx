import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Camera,
  ImagePlus,
  Images,
  Link2,
  PackageOpen,
  Plus,
  Star,
  Trash2,
} from 'lucide-react';
import {
  LIMITS,
  STATUSES,
  STATUS_LABELS,
  UNITS,
  formatRub,
  itemTotalKopecks,
  kopecksToInput,
  normalizeUrl,
  parseQuantityInput,
  quantityToInput,
  rubToKopecks,
  unitAllowsDecimal,
  type ProductStatus,
  type Unit,
} from '@remontik/shared';
import { db, type ImageRecord } from '../db/db';
import { useProduct, useRoom } from '../db/hooks';
import { deleteProduct, saveProduct } from '../db/repo';
import {
  draftFromNew,
  draftFromRecord,
  processImageFile,
  processImageFiles,
  type DraftPhoto,
} from '../lib/image';
import { usePageTitle } from '../lib/usePageTitle';
import { EmptyState } from '../components/EmptyState';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { STATUS_ICONS } from '../components/StatusChip';
import { useToast } from '../components/Toast';

interface FormValues {
  title: string;
  priceRaw: string;
  qtyRaw: string;
  unit: Unit;
  status: ProductStatus;
  linkRaw: string;
  note: string;
}

type FieldKey = 'title' | 'price' | 'quantity' | 'link' | 'note';
type FormErrors = Partial<Record<FieldKey, string>>;

const MAX_ADDITIONAL = LIMITS.maxProductPhotos - 1;

const DEFAULT_VALUES: FormValues = {
  title: '',
  priceRaw: '',
  qtyRaw: '1',
  unit: 'шт',
  status: 'want',
  linkRaw: '',
  note: '',
};

function signature(values: FormValues, main: DraftPhoto | null, additional: readonly DraftPhoto[]): string {
  return JSON.stringify([
    values.title,
    values.priceRaw,
    values.qtyRaw,
    values.unit,
    values.status,
    values.linkRaw,
    values.note,
    main?.key ?? null,
    additional.map((photo) => photo.key),
  ]);
}

export function ProductFormPage() {
  const { roomId, itemId } = useParams<{ roomId: string; itemId?: string }>();
  const isEdit = Boolean(itemId);
  const navigate = useNavigate();
  const { showToast } = useToast();

  const room = useRoom(roomId);
  const product = useProduct(itemId);

  const [loaded, setLoaded] = useState(!isEdit);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [title, setTitle] = useState(DEFAULT_VALUES.title);
  const [priceRaw, setPriceRaw] = useState(DEFAULT_VALUES.priceRaw);
  const [qtyRaw, setQtyRaw] = useState(DEFAULT_VALUES.qtyRaw);
  const [unit, setUnit] = useState<Unit>(DEFAULT_VALUES.unit);
  const [status, setStatus] = useState<ProductStatus>(DEFAULT_VALUES.status);
  const [linkRaw, setLinkRaw] = useState(DEFAULT_VALUES.linkRaw);
  const [note, setNote] = useState(DEFAULT_VALUES.note);

  const [mainPhoto, setMainPhoto] = useState<DraftPhoto | null>(null);
  const [additionalPhotos, setAdditionalPhotos] = useState<DraftPhoto[]>([]);

  const [initialSig, setInitialSig] = useState(() => (isEdit ? '' : signature(DEFAULT_VALUES, null, [])));
  const [errors, setErrors] = useState<FormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [leaveConfirm, setLeaveConfirm] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const initializedRef = useRef(false);
  const savedRef = useRef(false);
  const ownedUrlsRef = useRef<Set<string>>(new Set());

  const mainCameraRef = useRef<HTMLInputElement>(null);
  const mainGalleryRef = useRef<HTMLInputElement>(null);
  const addCameraRef = useRef<HTMLInputElement>(null);
  const addGalleryRef = useRef<HTMLInputElement>(null);

  usePageTitle(isEdit ? 'Редактирование товара' : 'Новый товар');

  function makeOwnedDraft(record: ImageRecord): DraftPhoto {
    const draft = draftFromRecord(record);
    ownedUrlsRef.current.add(draft.url);
    return draft;
  }

  // Загружаем товар и его фото при редактировании (один раз).
  useEffect(() => {
    if (initializedRef.current) return undefined;
    if (room === undefined) return undefined;

    if (!room) {
      initializedRef.current = true;
      setLoaded(true);
      return undefined;
    }

    if (!isEdit) {
      initializedRef.current = true;
      setLoaded(true);
      return undefined;
    }

    if (product === undefined) return undefined;

    if (!product) {
      initializedRef.current = true;
      setLoaded(true);
      return undefined;
    }

    let cancelled = false;
    (async () => {
      try {
        const [mainRecord, additionalRecords] = await Promise.all([
          product.mainPhotoId ? db.images.get(product.mainPhotoId) : Promise.resolve(undefined),
          db.images.bulkGet(product.additionalPhotoIds),
        ]);
        if (cancelled) return;
        const main = mainRecord ? makeOwnedDraft(mainRecord) : null;
        const additional = additionalRecords
          .filter((record): record is ImageRecord => Boolean(record))
          .map((record) => makeOwnedDraft(record));

        const values: FormValues = {
          title: product.title,
          priceRaw: kopecksToInput(product.unitPriceKopecks),
          qtyRaw: quantityToInput(product.quantity),
          unit: product.unit,
          status: product.status,
          linkRaw: product.link ?? '',
          note: product.note ?? '',
        };

        setTitle(values.title);
        setPriceRaw(values.priceRaw);
        setQtyRaw(values.qtyRaw);
        setUnit(values.unit);
        setStatus(values.status);
        setLinkRaw(values.linkRaw);
        setNote(values.note);
        setMainPhoto(main);
        setAdditionalPhotos(additional);
        setInitialSig(signature(values, main, additional));
        initializedRef.current = true;
        setLoaded(true);
      } catch {
        if (cancelled) return;
        setLoadError('Не удалось загрузить товар. Попробуй обновить страницу.');
        initializedRef.current = true;
        setLoaded(true);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, product, isEdit]);

  // Освобождаем созданные object URL при уходе с экрана.
  useEffect(() => {
    const owned = ownedUrlsRef.current;
    return () => {
      for (const url of owned) URL.revokeObjectURL(url);
      owned.clear();
    };
  }, []);

  const currentValues: FormValues = { title, priceRaw, qtyRaw, unit, status, linkRaw, note };
  const dirty = loaded && initialSig !== '' && signature(currentValues, mainPhoto, additionalPhotos) !== initialSig;

  // Предупреждение при закрытии вкладки/перезагрузке с несохранёнными изменениями.
  useEffect(() => {
    if (!dirty || savedRef.current) return undefined;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const pricePreview = rubToKopecks(priceRaw);
  const qtyPreview = parseQuantityInput(qtyRaw, unit);
  const liveTotal = useMemo(
    () =>
      pricePreview !== null && !Number.isNaN(qtyPreview) && qtyPreview > 0
        ? itemTotalKopecks(pricePreview, qtyPreview)
        : null,
    [pricePreview, qtyPreview],
  );
  const photoCount = (mainPhoto ? 1 : 0) + additionalPhotos.length;
  const busy = saving || photoBusy;

  function clearError(key: FieldKey) {
    setErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  function changeUnit(next: Unit) {
    setUnit(next);
    setErrors((current) => {
      const nextErrors = { ...current };
      const parsed = parseQuantityInput(qtyRaw, next);
      if (qtyRaw.trim() && Number.isNaN(parsed)) {
        nextErrors.quantity = unitAllowsDecimal(next)
          ? 'Количество: число больше нуля, до 3 знаков после запятой'
          : 'Для этой единицы количество — целое число больше нуля';
      } else {
        delete nextErrors.quantity;
      }
      return nextErrors;
    });
  }

  /* ------------------------------- Фото ------------------------------- */

  function releaseDraft(draft: DraftPhoto) {
    URL.revokeObjectURL(draft.url);
    ownedUrlsRef.current.delete(draft.url);
  }

  async function handleMainFile(file: File) {
    setPhotoError(null);
    setPhotoBusy(true);
    try {
      const image = await processImageFile(file);
      const draft = draftFromNew(image);
      ownedUrlsRef.current.add(draft.url);
      if (mainPhoto) releaseDraft(mainPhoto);
      setMainPhoto(draft);
    } catch (error) {
      setPhotoError(error instanceof Error ? error.message : 'Не удалось обработать фото.');
    } finally {
      setPhotoBusy(false);
    }
  }

  async function handleAdditionalFiles(files: File[]) {
    setPhotoError(null);
    const free = MAX_ADDITIONAL - additionalPhotos.length;
    if (free <= 0) {
      setPhotoError(`К главному фото можно добавить ещё не больше ${MAX_ADDITIONAL} — всего ${LIMITS.maxProductPhotos}. Удали лишние.`);
      return;
    }
    const selected = files.slice(0, free);
    if (files.length > free) {
      setPhotoError(`Всего можно добавить до ${LIMITS.maxProductPhotos} фото — лишние не добавлены.`);
    }
    setPhotoBusy(true);
    try {
      const { images, errors: fileErrors } = await processImageFiles(selected);
      const drafts = images.map((image) => {
        const draft = draftFromNew(image);
        ownedUrlsRef.current.add(draft.url);
        return draft;
      });
      if (drafts.length > 0) {
        setAdditionalPhotos((current) => [...current, ...drafts].slice(0, MAX_ADDITIONAL));
      }
      if (fileErrors.length > 0 && drafts.length === 0) setPhotoError(fileErrors[0] ?? 'Не удалось обработать фото.');
      else if (fileErrors.length > 0) setPhotoError(`${fileErrors[0]} Остальные фото добавлены.`);
    } finally {
      setPhotoBusy(false);
    }
  }

  function onPickMain(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file || photoBusy) return;
    void handleMainFile(file);
  }

  function onPickAdditional(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (files.length === 0 || photoBusy) return;
    void handleAdditionalFiles(files);
  }

  function removeMainPhoto() {
    if (!mainPhoto || photoBusy) return;
    releaseDraft(mainPhoto);
    setMainPhoto(null);
    setPhotoError(null);
  }

  function removeAdditionalPhoto(index: number) {
    if (photoBusy) return;
    const target = additionalPhotos[index];
    if (!target) return;
    releaseDraft(target);
    setAdditionalPhotos((current) => current.filter((_, i) => i !== index));
    setPhotoError(null);
  }

  function makeMainPhoto(index: number) {
    if (photoBusy) return;
    const candidate = additionalPhotos[index];
    if (!candidate) return;
    const rest = additionalPhotos.filter((_, i) => i !== index);
    const nextAdditional = (mainPhoto ? [mainPhoto, ...rest] : rest).slice(0, MAX_ADDITIONAL);
    // Если фото вдруг не поместилось в лимит (не должно случаться), освобождаем его URL.
    for (const dropped of (mainPhoto ? [mainPhoto, ...rest] : rest).slice(MAX_ADDITIONAL)) releaseDraft(dropped);
    setMainPhoto(candidate);
    setAdditionalPhotos(nextAdditional);
    setPhotoError(null);
  }

  /* ---------------------------- Валидация ----------------------------- */

  function validate(): { errors: FormErrors; value: FormValues | null; priceKopecks: number | null; quantity: number | null } {
    const next: FormErrors = {};
    const trimmedTitle = title.trim();
    if (!trimmedTitle) next.title = 'Введи название товара';
    else if (trimmedTitle.length > LIMITS.maxTitleLength) next.title = `Название не длиннее ${LIMITS.maxTitleLength} символов`;

    let priceKopecks: number | null = null;
    if (!priceRaw.trim()) {
      next.price = 'Укажи цену за единицу';
    } else {
      priceKopecks = rubToKopecks(priceRaw);
      if (priceKopecks === null) next.price = 'Проверь цену: число до 2 знаков после запятой';
    }

    let quantity: number | null = null;
    if (!qtyRaw.trim()) {
      next.quantity = 'Укажи количество';
    } else {
      quantity = parseQuantityInput(qtyRaw, unit);
      if (Number.isNaN(quantity)) {
        next.quantity = unitAllowsDecimal(unit)
          ? 'Число больше нуля, до 3 знаков после запятой'
          : 'Для этой единицы — целое число больше нуля';
        quantity = null;
      }
    }

    const linkTrimmed = linkRaw.trim();
    if (linkTrimmed && (!normalizeUrl(linkTrimmed) || linkTrimmed.length > 2048)) {
      next.link = 'Проверь ссылку — нужен адрес вида https://…';
    }

    if (note.length > LIMITS.maxNoteLength) {
      next.note = `Заметка не длиннее ${LIMITS.maxNoteLength} символов`;
    }

    if (Object.keys(next).length > 0 || priceKopecks === null || quantity === null) {
      return { errors: next, value: null, priceKopecks, quantity };
    }

    return {
      errors: next,
      priceKopecks,
      quantity,
      value: {
        title: trimmedTitle,
        priceRaw,
        qtyRaw,
        unit,
        status,
        linkRaw,
        note: note.trim(),
      },
    };
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy || !loaded || !room || savedRef.current) return;
    setFormError(null);
    const result = validate();
    setErrors(result.errors);
    if (!result.value || result.priceKopecks === null || result.quantity === null) {
      setFormError('Проверь выделенные поля — чего-то не хватает.');
      return;
    }

    const linkTrimmed = result.value.linkRaw.trim();
    const normalizedLink = linkTrimmed ? normalizeUrl(linkTrimmed) ?? undefined : undefined;

    setSaving(true);
    try {
      await saveProduct({
        id: itemId,
        roomId: room.id,
        title: result.value.title,
        unitPriceKopecks: result.priceKopecks,
        quantity: result.quantity,
        unit: result.value.unit,
        status: result.value.status,
        link: normalizedLink,
        note: result.value.note || undefined,
        mainPhoto,
        additionalPhotos,
      });
      savedRef.current = true;
      showToast(isEdit ? 'Товар сохранён' : 'Товар добавлен в смету');
      navigate(`/room/${room.id}`, { replace: true });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Не удалось сохранить товар. Попробуй ещё раз.');
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!product || deleting) return;
    setDeleting(true);
    try {
      await deleteProduct(product.id);
      savedRef.current = true;
      showToast('Товар удалён');
      navigate(`/room/${roomId}`, { replace: true });
    } catch {
      setDeleting(false);
      setDeleteConfirm(false);
      showToast('Не удалось удалить товар. Попробуй ещё раз.', 'error');
    }
  }

  function requestLeave() {
    if (savedRef.current) {
      navigate(`/room/${roomId}`);
      return;
    }
    if (dirty) {
      setLeaveConfirm(true);
      return;
    }
    navigate(`/room/${roomId}`);
  }

  /* ------------------------------ Рендер ------------------------------ */

  if (room === undefined || !loaded) {
    return (
      <div className="page form-page" aria-busy="true">
        <header className="topbar">
          <span className="icon-btn icon-btn--soft" aria-hidden="true">
            <ArrowLeft size={21} />
          </span>
          <div className="skeleton skeleton--line" style={{ width: '50%', height: 22 }} />
          <span className="icon-btn icon-btn--hidden" aria-hidden="true" />
        </header>
        <div className="skeleton skeleton--block" style={{ height: 240 }} aria-hidden="true" />
        <div className="skeleton skeleton--block" style={{ height: 300 }} aria-hidden="true" />
      </div>
    );
  }

  if (room === null) {
    return (
      <div className="page form-page">
        <header className="topbar">
          <Link to="/" className="icon-btn icon-btn--soft" aria-label="Назад к комнатам">
            <ArrowLeft size={21} />
          </Link>
          <div className="topbar__title">
            <h1>Товар</h1>
          </div>
          <span className="icon-btn icon-btn--hidden" aria-hidden="true" />
        </header>
        <EmptyState
          icon={<PackageOpen size={38} strokeWidth={1.7} />}
          title="Комната не найдена"
          text="Возможно, она была удалена. Вернись на главную и выбери другую комнату."
          action={
            <Link to="/" className="btn btn--primary">
              К моим комнатам
            </Link>
          }
        />
      </div>
    );
  }

  if (isEdit && !product) {
    return (
      <div className="page form-page">
        <header className="topbar">
          <Link to={`/room/${room.id}`} className="icon-btn icon-btn--soft" aria-label="Назад к комнате">
            <ArrowLeft size={21} />
          </Link>
          <div className="topbar__title">
            <h1>Товар</h1>
          </div>
          <span className="icon-btn icon-btn--hidden" aria-hidden="true" />
        </header>
        <EmptyState
          icon={<PackageOpen size={38} strokeWidth={1.7} />}
          title={loadError ?? 'Товар не найден'}
          text={loadError ? 'Попробуй вернуться к комнате и открыть товар ещё раз.' : 'Возможно, он был удалён из сметы.'}
          action={
            <Link to={`/room/${room.id}`} className="btn btn--primary">
              К комнате «{room.name}»
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="page form-page">
      <header className="topbar">
        <button type="button" className="icon-btn icon-btn--soft" aria-label="Назад к комнате" onClick={requestLeave}>
          <ArrowLeft size={21} />
        </button>
        <div className="topbar__title">
          <span className="topbar__eyebrow">Комната «{room.name}»</span>
          <h1>{isEdit ? 'Редактировать товар' : 'Новый товар'}</h1>
        </div>
        <span className="icon-btn icon-btn--hidden" aria-hidden="true" />
      </header>

      <form id="product-form" className="form-stack form-stack--lg" onSubmit={handleSubmit} noValidate>
        {/* ------------------------------ Фото ------------------------------ */}
        <section className="form-card" aria-labelledby="product-photos-title">
          <div className="form-card__head">
            <h2 id="product-photos-title">Фото товара</h2>
            <span className="count-pill">
              {photoCount} из {LIMITS.maxProductPhotos}
            </span>
          </div>

          {mainPhoto ? (
            <div className="photo-main">
              <div className="photo-main__tile">
                <img src={mainPhoto.url} alt="Главное фото товара" draggable={false} />
                <span className="photo-main__badge">Главное</span>
                <div className="photo-main__actions">
                  <button
                    type="button"
                    className="photo-pill"
                    onClick={() => mainGalleryRef.current?.click()}
                    disabled={busy}
                  >
                    <Images size={15} aria-hidden="true" />
                    Заменить
                  </button>
                  <button
                    type="button"
                    className="photo-pill photo-pill--danger"
                    onClick={removeMainPhoto}
                    disabled={busy}
                    aria-label="Удалить главное фото"
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="photo-main__empty">
              <span className="photo-main__empty-icon" aria-hidden="true">
                <ImagePlus size={30} strokeWidth={1.7} />
              </span>
              <p className="photo-main__empty-title">Главное фото</p>
              <p className="photo-main__empty-text">Оно покажется в списке товаров. Можно без фото.</p>
              <div className="photo-add-row">
                <button
                  type="button"
                  className="btn btn--soft btn--sm"
                  onClick={() => mainCameraRef.current?.click()}
                  disabled={busy}
                >
                  <Camera size={16} aria-hidden="true" />
                  Камера
                </button>
                <button
                  type="button"
                  className="btn btn--soft btn--sm"
                  onClick={() => mainGalleryRef.current?.click()}
                  disabled={busy}
                >
                  <Images size={16} aria-hidden="true" />
                  Галерея
                </button>
              </div>
            </div>
          )}

          <div className="photo-sub">
            <div className="photo-sub__head">
              <h3>Ещё фото</h3>
              <span>
                {additionalPhotos.length} из {MAX_ADDITIONAL}
              </span>
            </div>

            {additionalPhotos.length > 0 ? (
              <div className="photo-edit-grid">
                {additionalPhotos.map((photo, index) => (
                  <div className="photo-edit-item" key={photo.key}>
                    <img src={photo.url} alt={`Фото товара ${index + 2}`} draggable={false} />
                    <div className="photo-edit-actions">
                      <button
                        type="button"
                        className="photo-edit-action"
                        aria-label="Сделать главным фото"
                        title="Сделать главным"
                        onClick={() => makeMainPhoto(index)}
                        disabled={busy}
                      >
                        <Star size={15} />
                      </button>
                      <button
                        type="button"
                        className="photo-edit-action photo-edit-action--danger"
                        aria-label="Удалить фото"
                        title="Удалить фото"
                        onClick={() => removeAdditionalPhoto(index)}
                        disabled={busy}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="field__hint field__hint--block">
                До {MAX_ADDITIONAL} дополнительных фото. Звёздочкой можно выбрать другое главное фото.
              </p>
            )}

            {additionalPhotos.length < MAX_ADDITIONAL ? (
              <div className="photo-add-row">
                <button
                  type="button"
                  className="btn btn--soft btn--sm"
                  onClick={() => addCameraRef.current?.click()}
                  disabled={busy}
                >
                  <Camera size={16} aria-hidden="true" />
                  Сделать фото
                </button>
                <button
                  type="button"
                  className="btn btn--soft btn--sm"
                  onClick={() => addGalleryRef.current?.click()}
                  disabled={busy}
                >
                  <Plus size={16} aria-hidden="true" />
                  Добавить из галереи
                </button>
              </div>
            ) : (
              <p className="field__hint field__hint--block">Достигнут лимит — {LIMITS.maxProductPhotos} фото.</p>
            )}
          </div>

          {photoBusy ? (
            <p className="photo-progress" role="status">
              <span className="spinner spinner--sm" aria-hidden="true" />
              Обрабатываю фото…
            </p>
          ) : null}
          {photoError ? (
            <p className="form-error" role="alert">
              {photoError}
            </p>
          ) : null}

          <input
            ref={mainCameraRef}
            className="visually-hidden"
            type="file"
            accept="image/*"
            capture="environment"
            onChange={onPickMain}
            tabIndex={-1}
            aria-hidden="true"
            data-testid="main-camera-input"
          />
          <input
            ref={mainGalleryRef}
            className="visually-hidden"
            type="file"
            accept="image/*"
            onChange={onPickMain}
            tabIndex={-1}
            aria-hidden="true"
            data-testid="main-gallery-input"
          />
          <input
            ref={addCameraRef}
            className="visually-hidden"
            type="file"
            accept="image/*"
            capture="environment"
            onChange={onPickAdditional}
            tabIndex={-1}
            aria-hidden="true"
            data-testid="add-camera-input"
          />
          <input
            ref={addGalleryRef}
            className="visually-hidden"
            type="file"
            accept="image/*"
            multiple
            onChange={onPickAdditional}
            tabIndex={-1}
            aria-hidden="true"
            data-testid="add-gallery-input"
          />
        </section>

        {/* --------------------------- Обязательные -------------------------- */}
        <section className="form-card" aria-labelledby="product-main-title">
          <div className="form-card__head">
            <h2 id="product-main-title">О товаре</h2>
          </div>

          <div className="form-stack">
            <div className="field">
              <div className="field__row">
                <label className="field__label" htmlFor="product-title">
                  Название
                </label>
                <span className="field__counter">
                  {title.length}/{LIMITS.maxTitleLength}
                </span>
              </div>
              <input
                id="product-title"
                className={`input${errors.title ? ' input--error' : ''}`}
                type="text"
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                  clearError('title');
                }}
                placeholder="Например, Смеситель для раковины"
                maxLength={LIMITS.maxTitleLength}
                autoComplete="off"
                aria-invalid={Boolean(errors.title)}
                aria-describedby={errors.title ? 'product-title-error' : undefined}
              />
              {errors.title ? (
                <p className="field__error" id="product-title-error" role="alert">
                  {errors.title}
                </p>
              ) : null}
            </div>

            <div className="field-grid">
              <div className="field">
                <label className="field__label" htmlFor="product-price">
                  Цена за единицу
                </label>
                <div className={`input-affix${errors.price ? ' input-affix--error' : ''}`}>
                  <input
                    id="product-price"
                    className="input-affix__input"
                    type="text"
                    inputMode="decimal"
                    value={priceRaw}
                    onChange={(event) => {
                      setPriceRaw(event.target.value);
                      clearError('price');
                    }}
                    placeholder="0"
                    autoComplete="off"
                    aria-invalid={Boolean(errors.price)}
                    aria-describedby={errors.price ? 'product-price-error' : undefined}
                  />
                  <span className="input-affix__suffix" aria-hidden="true">
                    ₽
                  </span>
                </div>
                {errors.price ? (
                  <p className="field__error" id="product-price-error" role="alert">
                    {errors.price}
                  </p>
                ) : (
                  <p className="field__hint">За 1 {unit}</p>
                )}
              </div>

              <div className="field">
                <label className="field__label" htmlFor="product-qty">
                  Количество
                </label>
                <div className={`input-affix${errors.quantity ? ' input-affix--error' : ''}`}>
                  <input
                    id="product-qty"
                    className="input-affix__input"
                    type="text"
                    inputMode={unitAllowsDecimal(unit) ? 'decimal' : 'numeric'}
                    value={qtyRaw}
                    onChange={(event) => {
                      setQtyRaw(event.target.value);
                      clearError('quantity');
                    }}
                    placeholder="1"
                    autoComplete="off"
                    aria-invalid={Boolean(errors.quantity)}
                    aria-describedby={errors.quantity ? 'product-qty-error' : 'product-qty-hint'}
                  />
                  <span className="input-affix__suffix" aria-hidden="true">
                    {unit}
                  </span>
                </div>
                {errors.quantity ? (
                  <p className="field__error" id="product-qty-error" role="alert">
                    {errors.quantity}
                  </p>
                ) : (
                  <p className="field__hint" id="product-qty-hint">
                    {unitAllowsDecimal(unit) ? 'Можно дробное, до 3 знаков' : 'Только целое число'}
                  </p>
                )}
              </div>
            </div>

            <div className="field">
              <span className="field__label" id="product-unit-label">
                Единица измерения
              </span>
              <div className="unit-picker" role="radiogroup" aria-labelledby="product-unit-label">
                {UNITS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={unit === option}
                    className={`unit-chip${unit === option ? ' is-active' : ''}`}
                    onClick={() => changeUnit(option)}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* ------------------------------ Статус ----------------------------- */}
        <section className="form-card" aria-labelledby="product-status-title">
          <div className="form-card__head">
            <h2 id="product-status-title">Статус</h2>
          </div>
          <div className="status-picker" role="radiogroup" aria-labelledby="product-status-title">
            {STATUSES.map((option) => {
              const Icon = STATUS_ICONS[option];
              const active = status === option;
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`status-pick status-pick--${option}${active ? ' is-active' : ''}`}
                  onClick={() => setStatus(option)}
                >
                  <Icon size={17} aria-hidden="true" />
                  <span>{STATUS_LABELS[option]}</span>
                </button>
              );
            })}
          </div>
          <p className="field__hint field__hint--block">
            «Заказано», «Доставлено» и «Установлено» считаются купленными и идут в прогресс.
          </p>
        </section>

        {/* --------------------------- Ссылка и заметка ---------------------- */}
        <section className="form-card" aria-labelledby="product-extra-title">
          <div className="form-card__head">
            <h2 id="product-extra-title">Ссылка и заметка</h2>
          </div>

          <div className="form-stack">
            <div className="field">
              <label className="field__label" htmlFor="product-link">
                Ссылка на маркетплейс <span className="field__optional">необязательно</span>
              </label>
              <div className={`input-affix input-affix--left${errors.link ? ' input-affix--error' : ''}`}>
                <span className="input-affix__prefix" aria-hidden="true">
                  <Link2 size={16} />
                </span>
                <input
                  id="product-link"
                  className="input-affix__input"
                  type="url"
                  inputMode="url"
                  value={linkRaw}
                  onChange={(event) => {
                    setLinkRaw(event.target.value);
                    clearError('link');
                  }}
                  placeholder="https://www.ozon.ru/…"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  aria-invalid={Boolean(errors.link)}
                  aria-describedby={errors.link ? 'product-link-error' : 'product-link-hint'}
                />
              </div>
              {errors.link ? (
                <p className="field__error" id="product-link-error" role="alert">
                  {errors.link}
                </p>
              ) : (
                <p className="field__hint" id="product-link-hint">
                  Одна ссылка. В смету, PDF и ссылку для других она не попадает.
                </p>
              )}
            </div>

            <div className="field">
              <div className="field__row">
                <label className="field__label" htmlFor="product-note">
                  Заметка <span className="field__optional">необязательно</span>
                </label>
                <span className="field__counter">
                  {note.length}/{LIMITS.maxNoteLength}
                </span>
              </div>
              <textarea
                id="product-note"
                className={`input textarea${errors.note ? ' input--error' : ''}`}
                value={note}
                onChange={(event) => {
                  setNote(event.target.value);
                  clearError('note');
                }}
                placeholder="Например: цвет — белый матовый, размер 60 см, ждать доставку 5 дней"
                rows={4}
                maxLength={LIMITS.maxNoteLength}
                aria-invalid={Boolean(errors.note)}
                aria-describedby="product-note-hint"
              />
              {errors.note ? (
                <p className="field__error" role="alert">
                  {errors.note}
                </p>
              ) : (
                <p className="field__hint" id="product-note-hint">
                  Заметка видна в смете и попадает в PDF, картинку и общую ссылку.
                </p>
              )}
            </div>
          </div>
        </section>

        {formError ? (
          <p className="form-error form-error--card" role="alert">
            {formError}
          </p>
        ) : null}

        {isEdit && product ? (
          <button type="button" className="btn btn--danger-ghost btn--block" onClick={() => setDeleteConfirm(true)} disabled={busy}>
            <Trash2 size={18} aria-hidden="true" />
            Удалить товар
          </button>
        ) : null}
      </form>

      <div className="form-footer">
        <div className="form-footer__total">
          <span className="form-footer__label">Стоимость позиции</span>
          <strong className="form-footer__sum">{liveTotal !== null ? formatRub(liveTotal) : '—'}</strong>
          {liveTotal !== null && pricePreview !== null ? (
            <span className="form-footer__calc">
              {qtyRaw.trim().replace('.', ',')} {unit} × {formatRub(pricePreview)}
            </span>
          ) : null}
        </div>
        <button type="submit" form="product-form" className="btn btn--primary form-footer__submit" disabled={busy}>
          {saving ? <span className="spinner spinner--sm spinner--light" aria-hidden="true" /> : null}
          {saving ? 'Сохраняю…' : isEdit ? 'Сохранить' : 'Добавить товар'}
        </button>
      </div>

      {leaveConfirm ? (
        <ConfirmDialog
          title="Выйти без сохранения?"
          message={<p>Изменения в товаре не сохранятся.</p>}
          confirmLabel="Выйти"
          cancelLabel="Остаться"
          tone="primary"
          onConfirm={() => {
            savedRef.current = true;
            setLeaveConfirm(false);
            navigate(`/room/${roomId}`);
          }}
          onCancel={() => setLeaveConfirm(false)}
        />
      ) : null}

      {deleteConfirm && product ? (
        <ConfirmDialog
          title="Удалить товар?"
          message={
            <p>
              Товар «{product.title}» и его фото будут удалены из сметы комнаты. Это действие нельзя отменить.
            </p>
          }
          confirmLabel="Удалить"
          busy={deleting}
          onConfirm={handleDelete}
          onCancel={() => {
            if (!deleting) setDeleteConfirm(false);
          }}
        />
      ) : null}
    </div>
  );
}
