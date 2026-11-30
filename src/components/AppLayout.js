import React, { useEffect, useState } from 'react';
import { NavLink, Link, useLocation } from 'react-router-dom';
import { adminModuleGroups, ledgerModules } from '../config/appModules';

export default function AppLayout({ children, appName = 'Store Ledger' }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const location = useLocation();
  const isAdmin = location.pathname.startsWith('/admin');
  const navGroups = isAdmin
    ? adminModuleGroups
    : ledgerModules;

  useEffect(() => {
    if (drawerOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [drawerOpen]);

  const closeDrawer = () => setDrawerOpen(false);

  return (
    <div className="app-shell">
      <div className={`app-drawer-backdrop ${drawerOpen ? 'open' : ''}`} onClick={closeDrawer} aria-hidden="true" />
      <aside className={`app-sidebar ${drawerOpen ? 'mobile-open' : ''}`}>
        <div className="app-sidebar-brand">{appName}</div>
        {navGroups.map(group => (
          <React.Fragment key={group.title}>
            <div className="app-sidebar-section">{group.title}</div>
            <ul className="app-nav">
              {group.items.map(item => (
                <li key={item.to}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) => isActive ? 'active' : ''}
                    onClick={closeDrawer}
                  >
                    <span className="nav-icon" aria-hidden="true">{item.icon}</span>
                    {item.label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </React.Fragment>
        ))}
        <div className="app-sidebar-section">Quick links</div>
        <ul className="app-nav">
          {!isAdmin && (
            <li>
              <Link to="/admin/products" onClick={closeDrawer}>
                <span className="nav-icon" aria-hidden="true">⚙️</span>
                Admin Panel
              </Link>
            </li>
          )}
          {isAdmin && (
            <li>
              <Link to="/" onClick={closeDrawer}>
                <span className="nav-icon" aria-hidden="true">🏠</span>
                Back to Ledger
              </Link>
            </li>
          )}
        </ul>
      </aside>
      <div className="app-main">
        <div className="app-mobile-bar">
          <button type="button" aria-label="Open menu" onClick={() => setDrawerOpen(true)}>☰</button>
          <span className="title">{isAdmin ? 'Store management' : 'Inventory'}</span>
        </div>
        <div className="app-main-inner">
          {children}
        </div>
      </div>
    </div>
  );
}
