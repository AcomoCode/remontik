import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { BottomNav } from './BottomNav';

export function AppLayout() {
  const location = useLocation();
  const showNav = location.pathname === '/' || location.pathname === '/estimate';

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  return (
    <div className={`app-shell${showNav ? ' app-shell--nav' : ''}`}>
      <div className="app-main">
        <Outlet />
      </div>
      {showNav ? <BottomNav /> : null}
    </div>
  );
}
