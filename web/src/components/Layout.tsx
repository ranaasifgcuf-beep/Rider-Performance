import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Bike, FlaskConical, Home, LogOut, Users, Wallet } from 'lucide-react';
import { useSession } from '../app';
import { Avatar } from './ui';

const NAV = [
  { to: '/', label: 'Home', icon: Home, end: true, perm: null },
  { to: '/people', label: 'People', icon: Users, end: false, perm: 'HR_UI_VIEW' },
  { to: '/payroll', label: 'Payroll', icon: Wallet, end: false, perm: 'PAYROLL_VIEW' },
] as const;

export function Layout() {
  const { user, signOut, can, api } = useSession();
  const nav = useNavigate();
  const items = NAV.filter((n) => !n.perm || can(n.perm));
  const initials = (user?.fullName ?? '?').replace(/\(.*?\)/g, '').trim().split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase() || '?';

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark"><Bike size={20} /></span>
          <span className="brand-name">Rider HRMS</span>
        </div>
        <nav className="side-nav" aria-label="Main">
          {items.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className="side-link">
              <Icon size={20} /> <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="side-user">
          <Avatar initials={initials} size={34} />
          <div className="side-user-text">
            <strong>{user?.fullName}</strong>
            <span>{user?.username}</span>
          </div>
          <button
            className="icon-btn"
            aria-label="Sign out"
            title="Sign out"
            onClick={async () => { await signOut(); nav('/'); }}
          >
            <LogOut size={18} />
          </button>
        </div>
      </aside>

      <div className="main">
        {api.mode === 'demo' && (
          <div className="demo-banner">
            <FlaskConical size={16} />
            <span>You're exploring with <strong>sample data</strong>. Nothing here touches your real database.</span>
          </div>
        )}
        <header className="mobile-top">
          <span className="brand-mark"><Bike size={18} /></span>
          <span className="brand-name">Rider HRMS</span>
          <button className="icon-btn" aria-label="Sign out" onClick={async () => { await signOut(); nav('/'); }}>
            <LogOut size={18} />
          </button>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>

      <nav className="tabbar" aria-label="Main">
        {items.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className="tab-link">
            <Icon size={22} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
