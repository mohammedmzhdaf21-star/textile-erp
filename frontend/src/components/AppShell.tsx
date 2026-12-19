import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ensureCommissionSettingsSynced } from '../lib/commissionSettingsApi';
import api from '../lib/api';
import { applyShopBranches } from '../lib/inventoryCodes';
import OfflineStatus from './OfflineStatus';
import Sidebar from './Sidebar';
import SidebarToggle from './SidebarToggle';
import TailorCallListener from './TailorCallListener';
import PushNotificationPrompt from './PushNotificationPrompt';
import { prefetchShopData } from '../lib/offlineSync';
import { startShopLive } from '../lib/shopLive';

const SIDEBAR_STORAGE_KEY = 'textile-erp-sidebar-open';

type AppShellProps = {
  children: React.ReactNode;
};

const AppShell: React.FC<AppShellProps> = ({ children }) => {
  const location = useLocation();
  const [branchVersion, setBranchVersion] = useState(0);
  const [isOpen, setIsOpen] = useState(() => {
    const stored = localStorage.getItem(SIDEBAR_STORAGE_KEY);
    return stored === null ? true : stored === 'true';
  });
  const blockNavUntil = useRef(0);
  const guardTimer = useRef<number | null>(null);
  const [swallowClicks, setSwallowClicks] = useState(false);

  const armClickGuard = useCallback(() => {
    blockNavUntil.current = performance.now() + 500;
    document.body.classList.add('sidebar-closing');
    setSwallowClicks(true);
    if (guardTimer.current !== null) window.clearTimeout(guardTimer.current);
    guardTimer.current = window.setTimeout(() => {
      document.body.classList.remove('sidebar-closing');
      setSwallowClicks(false);
      guardTimer.current = null;
    }, 500);
  }, []);

  const openSidebar = useCallback(() => {
    setIsOpen(true);
  }, []);

  const closeSidebar = useCallback(() => {
    armClickGuard();
    setIsOpen(false);
  }, [armClickGuard]);

  useEffect(() => {
    const swallow = (event: Event) => {
      if (performance.now() >= blockNavUntil.current) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target || target.closest('.sidebar-close, .sidebar-toggle')) return;
      if (target.closest('aside a, aside button')) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    document.addEventListener('click', swallow, true);
    document.addEventListener('pointerup', swallow, true);
    return () => {
      document.removeEventListener('click', swallow, true);
      document.removeEventListener('pointerup', swallow, true);
    };
  }, []);

  useEffect(() => {
    startShopLive();
    void prefetchShopData();
  }, []);

  useEffect(() => {
    void ensureCommissionSettingsSynced();
    void api
      .get<{ branches: Array<{ id: string; code: string; name: string }> }>('/branches')
      .then((response) => {
        applyShopBranches(response.data.branches ?? []);
        setBranchVersion((current) => current + 1);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const sync = () => setBranchVersion((current) => current + 1);
    window.addEventListener('shop-branches-updated', sync);
    return () => window.removeEventListener('shop-branches-updated', sync);
  }, []);

  useEffect(() => {
    localStorage.setItem(SIDEBAR_STORAGE_KEY, String(isOpen));
  }, [isOpen]);

  useEffect(() => {
    if (window.innerWidth < 1024) {
      setIsOpen(false);
    }
  }, [location.pathname]);

  useEffect(() => {
    document.body.classList.toggle('sidebar-open', isOpen);
    document.body.classList.toggle('sidebar-closed', !isOpen);
    return () => {
      document.body.classList.remove('sidebar-open', 'sidebar-closed');
    };
  }, [isOpen]);

  return (
    <div className="app-shell">
      <Sidebar isOpen={isOpen} onNavigate={closeSidebar} onClose={closeSidebar} blockNavUntil={blockNavUntil} />
      <button
        type="button"
        aria-hidden={!isOpen}
        tabIndex={isOpen ? 0 : -1}
        className={`sidebar-backdrop ${isOpen ? 'sidebar-backdrop--visible' : ''}`}
        onClick={closeSidebar}
      />
      {swallowClicks ? (
        <div
          className="sidebar-click-guard"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
        />
      ) : null}
      {isOpen ? null : <SidebarToggle isOpen={false} onToggle={openSidebar} />}
      <TailorCallListener />
      <main className={`app-shell__main ${isOpen ? 'app-shell__main--with-sidebar' : ''}`}>
        <div className="app-shell__content" data-branches={branchVersion}>
          <OfflineStatus />
          <PushNotificationPrompt />
          {children}
        </div>
      </main>
    </div>
  );
};

export default AppShell;
