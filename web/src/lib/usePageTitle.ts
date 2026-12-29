import { useEffect } from 'react';

export const DEFAULT_TITLE = 'Ремонтик — уютный план ремонта';

/** Меняет заголовок вкладки; при пустом значении возвращает стандартный. */
export function usePageTitle(title?: string | null): void {
  useEffect(() => {
    document.title = title ? `${title} — Ремонтик` : DEFAULT_TITLE;
  }, [title]);
}
