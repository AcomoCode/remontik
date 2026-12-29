import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface SheetProps {
  title?: string;
  ariaLabel?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** Если передан, закрытие по клику на фон отключается (например, пока идёт сохранение). */
  dismissible?: boolean;
}

export function Sheet({ title, ariaLabel, onClose, children, footer, dismissible = true }: SheetProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const dismissibleRef = useRef(dismissible);
  dismissibleRef.current = dismissible;

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus({ preventScroll: true });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && dismissibleRef.current) {
        event.preventDefault();
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div className="sheet-root">
      <div
        className="sheet-backdrop"
        aria-hidden="true"
        onClick={() => {
          if (dismissibleRef.current) onCloseRef.current();
        }}
      />
      <div
        ref={panelRef}
        className="sheet-panel"
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel ?? title ?? 'Диалог'}
        tabIndex={-1}
      >
        <div className="sheet-handle" aria-hidden="true" />
        {title ? (
          <div className="sheet-head">
            <h2 className="sheet-title">{title}</h2>
            <button
              type="button"
              className="icon-btn icon-btn--soft"
              aria-label="Закрыть"
              onClick={onClose}
              disabled={!dismissible}
            >
              <X size={20} />
            </button>
          </div>
        ) : null}
        <div className="sheet-body">{children}</div>
        {footer ? <div className="sheet-footer">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}
