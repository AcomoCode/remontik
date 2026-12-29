import { ChevronDown, CircleCheck, Heart, ShoppingBag, Truck } from 'lucide-react';
import { STATUS_LABELS, type ProductStatus } from '@remontik/shared';

export const STATUS_ICONS = {
  want: Heart,
  ordered: ShoppingBag,
  delivered: Truck,
  installed: CircleCheck,
} as const;

interface StatusChipProps {
  status: ProductStatus;
  size?: 'sm' | 'md';
  onClick?: () => void;
  ariaLabel?: string;
}

export function StatusChip({ status, size = 'md', onClick, ariaLabel }: StatusChipProps) {
  const Icon = STATUS_ICONS[status];
  const iconSize = size === 'sm' ? 13 : 15;
  const className = `status-chip status-chip--${status} status-chip--${size}${onClick ? ' status-chip--button' : ''}`;

  if (onClick) {
    return (
      <button type="button" className={className} onClick={onClick} aria-label={ariaLabel ?? `Статус: ${STATUS_LABELS[status]}. Изменить`}>
        <Icon size={iconSize} aria-hidden="true" />
        <span>{STATUS_LABELS[status]}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>
    );
  }

  return (
    <span className={className}>
      <Icon size={iconSize} aria-hidden="true" />
      <span>{STATUS_LABELS[status]}</span>
    </span>
  );
}
