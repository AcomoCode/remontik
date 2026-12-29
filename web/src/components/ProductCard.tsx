import { ExternalLink } from 'lucide-react';
import {
  extractDomain,
  formatQuantityWithUnit,
  formatRub,
  itemTotalKopecks,
  STATUS_LABELS,
  type ProductRecord,
} from '@remontik/shared';
import { LocalImage, PhotoPlaceholder } from './LocalImage';
import { StatusChip } from './StatusChip';

interface ProductCardProps {
  product: ProductRecord;
  onEdit: () => void;
  onChangeStatus: () => void;
}

export function ProductCard({ product, onEdit, onChangeStatus }: ProductCardProps) {
  const total = itemTotalKopecks(product.unitPriceKopecks, product.quantity);
  return (
    <article className="product-card">
      <button
        type="button"
        className="product-card__main"
        onClick={onEdit}
        aria-label={`Редактировать товар: ${product.title}`}
      >
        <span className="product-card__thumb">
          <LocalImage
            imageId={product.mainPhotoId}
            alt={product.title}
            fallback={<PhotoPlaceholder size={26} />}
          />
        </span>
        <span className="product-card__info">
          <span className="product-card__title">{product.title}</span>
          <span className="product-card__total">{formatRub(total)}</span>
          <span className="product-card__calc">
            {formatQuantityWithUnit(product.quantity, product.unit)} × {formatRub(product.unitPriceKopecks)}
          </span>
        </span>
      </button>

      <div className="product-card__footer">
        {product.link ? (
          <a
            className="product-card__link"
            href={product.link}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Открыть на маркетплейсе: ${extractDomain(product.link)}`}
          >
            <span className="product-card__domain">{extractDomain(product.link)}</span>
            <span className="product-card__open">
              Открыть
              <ExternalLink size={14} aria-hidden="true" />
            </span>
          </a>
        ) : (
          <span className="product-card__nolink">Ссылка не добавлена</span>
        )}

        <StatusChip
          status={product.status}
          onClick={onChangeStatus}
          ariaLabel={`Статус товара «${product.title}»: ${STATUS_LABELS[product.status]}. Изменить`}
        />
      </div>
    </article>
  );
}
