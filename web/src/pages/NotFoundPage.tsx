import { Link } from 'react-router-dom';
import { Home, PackageOpen } from 'lucide-react';
import { usePageTitle } from '../lib/usePageTitle';
import { EmptyState } from '../components/EmptyState';

export function NotFoundPage() {
  usePageTitle('Страница не найдена');
  return (
    <div className="page notfound-page">
      <EmptyState
        icon={<PackageOpen size={38} strokeWidth={1.7} />}
        title="Такой страницы нет"
        text="Возможно, ссылка устарела или в адресе опечатка. Вернись на главную — там комнаты и смета."
        action={
          <Link to="/" className="btn btn--primary">
            <Home size={18} aria-hidden="true" />
            На главную
          </Link>
        }
      />
    </div>
  );
}
