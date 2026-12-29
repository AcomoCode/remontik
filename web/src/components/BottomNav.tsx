import { NavLink } from 'react-router-dom';
import { House, ReceiptText } from 'lucide-react';

const ITEMS = [
  { to: '/', label: 'Комнаты', icon: House, end: true },
  { to: '/estimate', label: 'Смета', icon: ReceiptText, end: false },
] as const;

export function BottomNav() {
  return (
    <nav className="bottom-nav" aria-label="Основная навигация">
      <div className="bottom-nav__inner">
        {ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => `bottom-nav__item${isActive ? ' is-active' : ''}`}>
            <span className="bottom-nav__icon">
              <Icon size={21} strokeWidth={2} aria-hidden="true" />
            </span>
            <span>{label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
