import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Share2 } from 'lucide-react';
import {
  buildShareSnapshot,
  computeStats,
  groupProductsByRoom,
  itemTotalKopecks,
  sortProducts,
  type ProductRecord,
  type ShareItem,
  type ShareSnapshot,
} from '@remontik/shared';
import { useAllProducts, useRooms } from '../db/hooks';
import { shareLinksEnabled } from '../lib/shareApi';
import { usePageTitle } from '../lib/usePageTitle';
import { EstimateView, type EstimateViewRoom } from '../components/EstimateView';
import { ShareSheet } from '../components/ShareSheet';

/** Позиция сметы для отображения (без фото и ссылок на маркетплейсы). */
export function productToShareItem(product: ProductRecord): ShareItem {
  return {
    title: product.title,
    quantity: product.quantity,
    unit: product.unit,
    unitPriceKopecks: product.unitPriceKopecks,
    lineTotalKopecks: itemTotalKopecks(product.unitPriceKopecks, product.quantity),
    status: product.status,
    note: (product.note ?? '').trim(),
  };
}

export function EstimatePage() {
  usePageTitle('Смета');
  const rooms = useRooms();
  const products = useAllProducts();
  const [shareSnapshot, setShareSnapshot] = useState<ShareSnapshot | null>(null);

  const groups = useMemo(() => groupProductsByRoom(products ?? []), [products]);
  const stats = useMemo(() => computeStats(products ?? []), [products]);

  const viewRooms: EstimateViewRoom[] = useMemo(
    () =>
      (rooms ?? []).map((room) => ({
        key: room.id,
        name: room.name,
        items: sortProducts(groups.get(room.id) ?? [], 'newest').map(productToShareItem),
      })),
    [rooms, groups],
  );

  /** Снимок всегда собирается по всей смете — активный фильтр на экспорт не влияет. */
  function openShareSheet() {
    if (!rooms) return;
    const snapshot = buildShareSnapshot(
      rooms.map((room) => ({
        name: room.name,
        products: sortProducts(groups.get(room.id) ?? [], 'newest'),
      })),
      new Date(),
    );
    setShareSnapshot(snapshot);
  }

  const loading = rooms === undefined || products === undefined;

  return (
    <div className="page estimate-page">
      <header className="topbar">
        <div className="topbar__title">
          <span className="topbar__eyebrow">Ремонтик</span>
          <h1>Смета</h1>
        </div>
        <button type="button" className="btn btn--primary btn--sm" onClick={openShareSheet} disabled={loading}>
          <Share2 size={17} aria-hidden="true" />
          Поделиться
        </button>
      </header>

      {loading ? (
        <div aria-busy="true" aria-label="Загрузка сметы">
          <div className="skeleton skeleton--block" style={{ height: 230 }} aria-hidden="true" />
          <div className="skeleton skeleton--block" style={{ height: 92, marginTop: 12 }} aria-hidden="true" />
          <div className="skeleton skeleton--block" style={{ height: 160, marginTop: 12 }} aria-hidden="true" />
        </div>
      ) : (
        <>
          <EstimateView
            rooms={viewRooms}
            stats={stats}
            emptyAction={
              <Link to="/" className="btn btn--primary">
                <Plus size={19} aria-hidden="true" />
                Добавить комнату
              </Link>
            }
          />
          <p className="estimate-footnote">
            Фильтр меняет только список и суммы комнат. Итоги сверху всегда общие, а PDF, картинка
            {shareLinksEnabled ? ' и ссылка' : ''} — всегда по всей смете.
          </p>
        </>
      )}

      {shareSnapshot ? <ShareSheet snapshot={shareSnapshot} onClose={() => setShareSnapshot(null)} /> : null}
    </div>
  );
}
