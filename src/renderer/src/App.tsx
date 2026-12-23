import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  BarChart3,
  ClipboardList,
  DatabaseBackup,
  Grid2x2,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Settings,
  ShoppingCart,
  Sun,
  Users,
  Utensils,
  Wallet,
  X
} from 'lucide-react';
import { AppProvider, useApp } from './context/AppContext';
import { ErrorBanner } from './components/ErrorBanner';
import { SetupPage } from './pages/SetupPage';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { PosPage } from './pages/PosPage';
import { TablesPage } from './pages/TablesPage';
import { OrdersPage } from './pages/OrdersPage';
import { MenuPage } from './pages/MenuPage';
import { ReportsPage } from './pages/ReportsPage';
import { CashPage } from './pages/CashPage';
import { UsersPage } from './pages/UsersPage';
import { SettingsPage } from './pages/SettingsPage';
import { BackupPage } from './pages/BackupPage';

type NavKey =
  | 'dashboard'
  | 'pos'
  | 'tables'
  | 'orders'
  | 'menu'
  | 'reports'
  | 'cash'
  | 'users'
  | 'settings'
  | 'backup';

function MainShell() {
  const { loading, setupCompleted, user, settings, errorAlert, clearError, toggleTheme, logout } =
    useApp();

  const navItems = useMemo(() => {
    if (!user) return [];
    const items: Array<{ key: NavKey; label: string; icon: ReactNode; visible: boolean }> = [
      {
        key: 'dashboard',
        label: 'Dashboard',
        icon: <LayoutDashboard size={17} />,
        visible: user.permissions.access_dashboard
      },
      {
        key: 'pos',
        label: 'POS Ordering',
        icon: <ShoppingCart size={17} />,
        visible: user.permissions.access_pos
      },
      {
        key: 'tables',
        label: 'Tables',
        icon: <Grid2x2 size={17} />,
        visible: user.permissions.access_pos || user.permissions.manage_tables
      },
      {
        key: 'orders',
        label: 'Orders',
        icon: <ClipboardList size={17} />,
        visible: user.permissions.view_orders
      },
      {
        key: 'menu',
        label: 'Menu Management',
        icon: <Utensils size={17} />,
        visible: user.permissions.manage_menu
      },
      {
        key: 'reports',
        label: 'Sales Reports',
        icon: <BarChart3 size={17} />,
        visible: user.permissions.view_reports
      },
      {
        key: 'cash',
        label: 'Cash Balance',
        icon: <Wallet size={17} />,
        visible: user.permissions.manage_cash
      },
      {
        key: 'users',
        label: 'Staff & Roles',
        icon: <Users size={17} />,
        visible: user.permissions.manage_users
      },
      {
        key: 'settings',
        label: 'Restaurant Settings',
        icon: <Settings size={17} />,
        visible: user.permissions.manage_settings
      },
      {
        key: 'backup',
        label: 'Backup & Restore',
        icon: <DatabaseBackup size={17} />,
        visible: user.permissions.manage_backup
      }
    ];
    return items.filter((i) => i.visible);
  }, [user]);

  const [activeNav, setActiveNav] = useState<NavKey>('pos');
  const [presetTableId, setPresetTableId] = useState<number | null>(null);
  const [editingOrderId, setEditingOrderId] = useState<number | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    if (navItems.length === 0) return;
    if (!navItems.some((n) => n.key === activeNav)) {
      setActiveNav(navItems[0].key);
    }
  }, [navItems, activeNav]);

  if (loading) {
    return (
      <div className="auth-screen">
        <div className="muted">Loading local Restaurant POS...</div>
      </div>
    );
  }

  if (!setupCompleted) {
    return <SetupPage />;
  }

  if (!user) {
    return <LoginPage />;
  }

  const currentNavLabel = navItems.find((n) => n.key === activeNav)?.label ?? 'Restaurant POS';
  const bottomNavItems = navItems.slice(0, 4);

  function selectNav(key: NavKey) {
    clearError();
    if (key !== 'pos') {
      setPresetTableId(null);
      setEditingOrderId(null);
    }
    setActiveNav(key);
    setMobileMenuOpen(false);
  }

  return (
    <div className="app-shell">
      {mobileMenuOpen ? (
        <div
          className="mobile-drawer-backdrop"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      ) : null}

      <aside className={`sidebar ${mobileMenuOpen ? 'open' : ''}`}>
        <div className="brand-box row-between">
          <div>
            <div className="brand-title">{settings?.restaurantName || 'Restaurant POS'}</div>
            <div className="brand-subtitle">Offline Single-Device POS</div>
          </div>
          <button
            type="button"
            className="btn btn-sm mobile-only-btn"
            aria-label="Close navigation"
            onClick={() => setMobileMenuOpen(false)}
          >
            <X size={16} />
          </button>
        </div>

        <nav className="nav-list" aria-label="Primary Navigation">
          {navItems.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`nav-item ${activeNav === item.key ? 'active' : ''}`}
              onClick={() => selectNav(item.key)}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div style={{ padding: '4px 6px' }}>
            <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{user.fullName}</div>
            <div className="muted" style={{ fontSize: '0.78rem' }}>
              {user.role} (@{user.username})
            </div>
          </div>

          <button type="button" className="btn btn-sm" onClick={() => void toggleTheme()}>
            {settings?.themeMode === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            {settings?.themeMode === 'dark' ? 'Light Mode' : 'Dark Mode'}
          </button>

          <button type="button" className="btn btn-sm" onClick={() => void logout()}>
            <LogOut size={15} />
            Sign Out
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="row-wrap" style={{ gap: 8 }}>
            <button
              type="button"
              className="btn btn-sm mobile-only-btn"
              aria-label="Open menu"
              onClick={() => setMobileMenuOpen(true)}
            >
              <Menu size={18} />
            </button>
            <div className="topbar-title">{currentNavLabel}</div>
          </div>
          <div className="topbar-actions">
            <span className="badge badge-neutral hide-xs">Currency: NPR</span>
            <span className="badge badge-neutral">{user.role}</span>
          </div>
        </header>

        <main className="main-content">
          <ErrorBanner error={errorAlert} onDismiss={clearError} />

          {activeNav === 'dashboard' ? <DashboardPage /> : null}
          {activeNav === 'pos' ? (
            <PosPage
              initialTableId={presetTableId}
              editingOrderId={editingOrderId}
              onClearPreset={() => {
                setPresetTableId(null);
                setEditingOrderId(null);
              }}
            />
          ) : null}
          {activeNav === 'tables' ? (
            <TablesPage
              onStartDineInOrder={(tableId) => {
                setEditingOrderId(null);
                setPresetTableId(tableId);
                setActiveNav('pos');
              }}
              onEditOrderInPos={(orderId) => {
                setPresetTableId(null);
                setEditingOrderId(orderId);
                setActiveNav('pos');
              }}
            />
          ) : null}
          {activeNav === 'orders' ? (
            <OrdersPage
              onEditOrderInPos={(orderId) => {
                setPresetTableId(null);
                setEditingOrderId(orderId);
                setActiveNav('pos');
              }}
            />
          ) : null}
          {activeNav === 'menu' ? <MenuPage /> : null}
          {activeNav === 'reports' ? <ReportsPage /> : null}
          {activeNav === 'cash' ? <CashPage /> : null}
          {activeNav === 'users' ? <UsersPage /> : null}
          {activeNav === 'settings' ? <SettingsPage /> : null}
          {activeNav === 'backup' ? <BackupPage /> : null}
        </main>

        <nav className="mobile-bottom-nav" aria-label="Mobile Quick Navigation">
          {bottomNavItems.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`mobile-bottom-btn ${activeNav === item.key ? 'active' : ''}`}
              onClick={() => selectNav(item.key)}
            >
              {item.icon}
              <span>{item.label.split(' ')[0]}</span>
            </button>
          ))}
          <button
            type="button"
            className={`mobile-bottom-btn ${mobileMenuOpen ? 'active' : ''}`}
            onClick={() => setMobileMenuOpen(true)}
          >
            <Menu size={17} />
            <span>More</span>
          </button>
        </nav>
      </div>
    </div>
  );
}

export function App() {
  return (
    <AppProvider>
      <MainShell />
    </AppProvider>
  );
}
