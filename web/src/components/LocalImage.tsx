import type { ReactNode } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { useImageUrl } from '../db/hooks';

interface LocalImageProps {
  imageId?: string | null;
  alt: string;
  className?: string;
  fallback?: ReactNode;
  eager?: boolean;
}

export function LocalImage({ imageId, alt, className, fallback, eager = false }: LocalImageProps) {
  const url = useImageUrl(imageId);
  if (!url) {
    return <>{fallback ?? <PhotoPlaceholder />}</>;
  }
  return (
    <img
      src={url}
      alt={alt}
      className={className}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
    />
  );
}

export function PhotoPlaceholder({
  size = 28,
  label,
  icon,
}: {
  size?: number;
  label?: string;
  icon?: ReactNode;
}) {
  return (
    <div className="photo-placeholder" aria-hidden={label ? undefined : 'true'}>
      {icon ?? <ImageIcon size={size} strokeWidth={1.7} />}
      {label ? <span>{label}</span> : null}
    </div>
  );
}
