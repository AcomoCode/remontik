import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Camera, Images, Star, Trash2 } from 'lucide-react';
import { LIMITS, type RoomRecord } from '@remontik/shared';
import { db } from '../db/db';
import { saveRoom } from '../db/repo';
import {
  draftFromNew,
  draftFromRecord,
  processImageFiles,
  revokeDraft,
  type DraftPhoto,
} from '../lib/image';
import { Sheet } from './Sheet';
import { useToast } from './Toast';

interface RoomSheetProps {
  /** Если передана — редактируем существующую комнату, иначе создаём новую. */
  room?: RoomRecord | null;
  onClose: () => void;
  onSaved?: (roomId: string) => void;
}

export function RoomSheet({ room, onClose, onSaved }: RoomSheetProps) {
  const { showToast } = useToast();
  const editing = Boolean(room);
  const [name, setName] = useState(room?.name ?? '');
  const [photos, setPhotos] = useState<DraftPhoto[]>([]);
  const [initialLoading, setInitialLoading] = useState(editing);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoProgress, setPhotoProgress] = useState<{ done: number; total: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const ownedUrlsRef = useRef<Set<string>>(new Set());
  const loadedRoomIdRef = useRef<string | null>(null);

  // Загружаем существующие фото один раз при открытии.
  useEffect(() => {
    if (!room) {
      setInitialLoading(false);
      return;
    }
    if (loadedRoomIdRef.current === room.id) return;
    loadedRoomIdRef.current = room.id;
    let cancelled = false;
    setInitialLoading(true);
    db.images
      .bulkGet(room.referencePhotoIds)
      .then((records) => {
        if (cancelled) return;
        const drafts: DraftPhoto[] = [];
        for (const record of records) {
          if (!record) continue;
          const draft = draftFromRecord(record);
          ownedUrlsRef.current.add(draft.url);
          drafts.push(draft);
        }
        setPhotos(drafts);
      })
      .catch(() => {
        if (!cancelled) setFormError('Не удалось загрузить фото комнаты.');
      })
      .finally(() => {
        if (!cancelled) setInitialLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [room]);

  // Освобождаем все созданные здесь object URL при закрытии.
  useEffect(() => {
    const owned = ownedUrlsRef.current;
    return () => {
      for (const url of owned) URL.revokeObjectURL(url);
      owned.clear();
    };
  }, []);

  async function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (files.length === 0) return;

    const free = LIMITS.maxRoomPhotos - photos.length;
    if (free <= 0) {
      setFormError(`Можно добавить не больше ${LIMITS.maxRoomPhotos} фото.`);
      return;
    }
    const selected = files.slice(0, free);
    setFormError(files.length > free ? `Можно добавить не больше ${LIMITS.maxRoomPhotos} фото — лишние не добавлены.` : null);
    setPhotoBusy(true);
    setPhotoProgress({ done: 0, total: selected.length });
    try {
      const { images, errors } = await processImageFiles(selected, (done, total) => setPhotoProgress({ done, total }));
      const drafts = images.map((image) => {
        const draft = draftFromNew(image);
        ownedUrlsRef.current.add(draft.url);
        return draft;
      });
      if (drafts.length > 0) {
        setPhotos((current) => [...current, ...drafts].slice(0, LIMITS.maxRoomPhotos));
      }
      if (errors.length > 0) setFormError(errors[0] ?? 'Не удалось обработать часть фото.');
    } finally {
      setPhotoBusy(false);
      setPhotoProgress(null);
    }
  }

  function removePhoto(index: number) {
    setPhotos((current) => {
      const target = current[index];
      if (!target) return current;
      revokeDraft(target);
      ownedUrlsRef.current.delete(target.url);
      return current.filter((_, i) => i !== index);
    });
  }

  function makeCover(index: number) {
    setPhotos((current) => {
      const target = current[index];
      if (!target || index === 0) return current;
      return [target, ...current.slice(0, index), ...current.slice(index + 1)];
    });
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving || photoBusy || initialLoading) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError('Придумай название комнаты');
      return;
    }
    if (trimmed.length > LIMITS.maxTitleLength) {
      setNameError(`Название не длиннее ${LIMITS.maxTitleLength} символов`);
      return;
    }
    setNameError(null);
    setFormError(null);
    setSaving(true);
    try {
      const roomId = await saveRoom({ roomId: room?.id, name: trimmed, photos });
      showToast(editing ? 'Комната сохранена' : 'Комната создана');
      onSaved?.(roomId);
      onClose();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Не удалось сохранить комнату.');
      setSaving(false);
    }
  }

  const busy = saving || photoBusy;

  return (
    <Sheet
      title={editing ? 'Редактировать комнату' : 'Новая комната'}
      onClose={onClose}
      dismissible={!busy}
      footer={
        <button
          type="submit"
          form="room-form"
          className="btn btn--primary btn--block"
          disabled={busy || initialLoading}
        >
          {saving ? 'Сохраняю…' : editing ? 'Сохранить' : 'Создать комнату'}
        </button>
      }
    >
      <form id="room-form" className="form-stack" onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label className="field__label" htmlFor="room-name">
            Название комнаты
          </label>
          <input
            id="room-name"
            className={`input${nameError ? ' input--error' : ''}`}
            type="text"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (nameError) setNameError(null);
            }}
            placeholder="Например, Спальня"
            maxLength={LIMITS.maxTitleLength}
            autoComplete="off"
            autoFocus={!editing}
            aria-invalid={Boolean(nameError)}
            aria-describedby={nameError ? 'room-name-error' : undefined}
          />
          {nameError ? (
            <p className="field__error" id="room-name-error" role="alert">
              {nameError}
            </p>
          ) : null}
        </div>

        <div className="field">
          <div className="field__row">
            <span className="field__label">Референсы</span>
            <span className="field__hint">
              {photos.length} из {LIMITS.maxRoomPhotos}
            </span>
          </div>

          {initialLoading ? (
            <div className="photo-edit-grid" aria-hidden="true">
              {[0, 1, 2].map((item) => (
                <div key={item} className="photo-edit-item photo-edit-item--skeleton skeleton" />
              ))}
            </div>
          ) : photos.length > 0 ? (
            <div className="photo-edit-grid">
              {photos.map((photo, index) => (
                <div className="photo-edit-item" key={photo.key}>
                  <img src={photo.url} alt={`Референс ${index + 1}`} draggable={false} />
                  {index === 0 ? <span className="photo-edit-badge">Обложка</span> : null}
                  <div className="photo-edit-actions">
                    {index > 0 ? (
                      <button
                        type="button"
                        className="photo-edit-action"
                        aria-label="Сделать обложкой"
                        title="Сделать обложкой"
                        onClick={() => makeCover(index)}
                        disabled={busy}
                      >
                        <Star size={15} />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="photo-edit-action photo-edit-action--danger"
                      aria-label="Удалить фото"
                      title="Удалить фото"
                      onClick={() => removePhoto(index)}
                      disabled={busy}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="field__hint field__hint--block">Добавь фото-вдохновение — оно станет обложкой комнаты.</p>
          )}

          <div className="photo-add-row">
            <button
              type="button"
              className="btn btn--soft btn--sm"
              onClick={() => cameraInputRef.current?.click()}
              disabled={busy || initialLoading}
            >
              <Camera size={17} aria-hidden="true" />
              Сделать фото
            </button>
            <button
              type="button"
              className="btn btn--soft btn--sm"
              onClick={() => galleryInputRef.current?.click()}
              disabled={busy || initialLoading}
            >
              <Images size={17} aria-hidden="true" />
              Из галереи
            </button>
          </div>
          {photoBusy && photoProgress ? (
            <p className="field__hint field__hint--block" role="status">
              Обрабатываю фото {photoProgress.done} из {photoProgress.total}…
            </p>
          ) : (
            <p className="field__hint field__hint--block">Первое фото станет обложкой. Можно выбрать звёздочкой.</p>
          )}

          <input
            ref={cameraInputRef}
            className="visually-hidden"
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleFiles}
            tabIndex={-1}
            aria-hidden="true"
          />
          <input
            ref={galleryInputRef}
            className="visually-hidden"
            type="file"
            accept="image/*"
            multiple
            onChange={handleFiles}
            tabIndex={-1}
            aria-hidden="true"
          />
        </div>

        {formError ? (
          <p className="form-error" role="alert">
            {formError}
          </p>
        ) : null}
      </form>
    </Sheet>
  );
}
