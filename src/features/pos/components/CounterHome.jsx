import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { COUNTER_HOME_QUERY, COUNTER_SALE_VIEW_QUERY, counterWorkspacePath, getCounterHomeMenus, isCounterSaleView } from '../counterHome.js';
import { getTabRouteSegment } from '../../../utils/tabRoutes.js';
import './counterHome.css';

export default function CounterHome({ currentUser, isAllowed, activeTab, counterNavigationRef, children }) {
  const [openMenu, setOpenMenu] = useState(null);
  const location = useLocation();
  const navigate = useNavigate();
  const menus = getCounterHomeMenus(isAllowed);
  const saleView = activeTab === 'POS' && isCounterSaleView(location.search);
  const open = ([, tab, savedBills]) => {
    if (!tab || !isAllowed(tab)) return;
    setOpenMenu(null);
    if (tab === 'POS' && activeTab === 'POS' && Boolean(savedBills) === saleView) return;
    const leavingFrame = tab === 'Dashboard' && activeTab !== 'POS';
    const show = () => navigate(
      counterWorkspacePath(location.pathname, getTabRouteSegment(tab)) + (leavingFrame ? '' : savedBills ? COUNTER_SALE_VIEW_QUERY : COUNTER_HOME_QUERY),
      { replace: true }
    );
    if (activeTab === 'POS' && tab !== 'POS') counterNavigationRef.current?.(show);
    else show();
  };

  return (
    <section className="counter-home" aria-label="NM Mart POS Home">
      <header className="counter-home-title">
        <h1>NM <span>Mart</span></h1>
        <span className="counter-home-subtitle">Retail POS · Kaushambi</span>
      </header>
      <nav className="counter-home-nav" aria-label="POS Home menu">
        {menus.map(({ label, entries, direct, unavailable }) => {
          if (unavailable) return (
            <button key={label} type="button" disabled title="SMS is not connected" aria-label="SMS (not connected)">SMS</button>
          );
          const current = label !== 'Exit' && entries.some(([,tab,savedBills]) =>
            Boolean(tab) && tab === activeTab && (tab !== 'POS' || Boolean(savedBills) === saleView));
          const highlighted = openMenu ? openMenu === label : current;
          if (direct) return (
            <button key={label} className={label === 'Exit' ? 'counter-home-exit' : undefined}
              type="button" aria-current={current ? "page" : undefined} data-menu-selected={highlighted || undefined}
              onClick={() => open(entries[0])}>{label}</button>
          );
          return (
            <div key={label} className={label === "Master" ? "counter-home-group counter-home-master-group" : "counter-home-group"}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setOpenMenu(value => value === label ? null : value);
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Escape' || openMenu !== label) return;
                event.stopPropagation();
                event.currentTarget.querySelector('button')?.focus();
                setOpenMenu(null);
              }}>
              <button type="button" aria-current={current ? "page" : undefined} data-menu-selected={highlighted || undefined} aria-expanded={openMenu === label} onClick={() => setOpenMenu(openMenu === label ? null : label)}>
                {label}
              </button>
              {openMenu === label && <ul aria-label={label + ' options'} className={label === "Master" ? "counter-home-master-grid" : undefined}>
                {entries.map((entry, index) => <li key={entry[0] + index} className={entry[3] ? 'counter-home-menu-divider' : undefined}>
                  <button type="button" disabled={!entry[1]} title={!entry[1] ? 'Module not connected' : undefined}
                    onClick={() => open(entry)}>{entry[0]}{!entry[1] && <small>Not connected</small>}</button>
                </li>)}
              </ul>}
            </div>
          );
        })}
      </nav>
      <div className={activeTab === 'POS' ? "counter-home-workspace counter-home-billing" : "counter-home-workspace"}
        aria-label={children ? "POS workspace" : "Empty POS workspace"} onClick={() => setOpenMenu(null)}>
        {children && <div className="counter-home-module">{children}</div>}
      </div>
      <footer className="counter-home-status">
        <span><i aria-hidden="true" /> NM Mart · Kaushambi</span>
        <span>{currentUser?.name || currentUser?.username || 'POS Home'}</span>
      </footer>
    </section>
  );
}
