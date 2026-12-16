import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type {
  AppErrorCategory,
  AppErrorInfo,
  RestaurantSettingsDTO,
  ThemeMode,
  UserDTO
} from '../../../shared/types';

interface AppContextValue {
  loading: boolean;
  setupCompleted: boolean;
  user: UserDTO | null;
  settings: RestaurantSettingsDTO | null;
  errorAlert: AppErrorInfo | null;
  clearError: () => void;
  reportError: (err: unknown, fallbackCategory?: AppErrorCategory) => void;
  setUserSession: (user: UserDTO | null) => void;
  refreshBootstrap: () => Promise<void>;
  refreshSettings: () => Promise<void>;
  toggleTheme: () => Promise<void>;
  logout: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

function extractErrorInfo(err: unknown, fallbackCategory: AppErrorCategory = 'application'): AppErrorInfo {
  if (err && typeof err === 'object') {
    const e = err as { message?: string; category?: AppErrorCategory; details?: string };
    return {
      category: e.category ?? fallbackCategory,
      message: e.message || 'An unexpected error occurred.',
      details: e.details
    };
  }
  return {
    category: fallbackCategory,
    message: String(err)
  };
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [setupCompleted, setSetupCompleted] = useState(false);
  const [user, setUser] = useState<UserDTO | null>(null);
  const [settings, setSettings] = useState<RestaurantSettingsDTO | null>(null);
  const [errorAlert, setErrorAlert] = useState<AppErrorInfo | null>(null);

  const applyThemeToDom = useCallback((mode: ThemeMode) => {
    document.documentElement.setAttribute('data-theme', mode);
  }, []);

  const reportError = useCallback((err: unknown, fallbackCategory: AppErrorCategory = 'application') => {
    setErrorAlert(extractErrorInfo(err, fallbackCategory));
  }, []);

  const clearError = useCallback(() => setErrorAlert(null), []);

  const refreshSettings = useCallback(async () => {
    try {
      const s = await window.posApi.settings.get();
      setSettings(s);
      applyThemeToDom(s.themeMode);
    } catch (err) {
      reportError(err, 'database');
    }
  }, [applyThemeToDom, reportError]);

  const refreshBootstrap = useCallback(async () => {
    setLoading(true);
    try {
      const [setup, s, currentUser] = await Promise.all([
        window.posApi.auth.getSetupStatus(),
        window.posApi.settings.get(),
        window.posApi.auth.getCurrentUser()
      ]);
      setSetupCompleted(setup.setupCompleted);
      setSettings(s);
      applyThemeToDom(s.themeMode);
      setUser(currentUser);
    } catch (err) {
      reportError(err, 'database');
    } finally {
      setLoading(false);
    }
  }, [applyThemeToDom, reportError]);

  useEffect(() => {
    void refreshBootstrap();
  }, [refreshBootstrap]);

  const toggleTheme = useCallback(async () => {
    const current = settings?.themeMode ?? 'light';
    const next: ThemeMode = current === 'light' ? 'dark' : 'light';
    applyThemeToDom(next);
    if (!user) {
      setSettings((prev) => (prev ? { ...prev, themeMode: next } : prev));
      return;
    }
    try {
      const updated = await window.posApi.settings.update({ themeMode: next });
      setSettings(updated);
    } catch (err) {
      reportError(err, 'database');
    }
  }, [applyThemeToDom, reportError, settings?.themeMode, user]);

  const logout = useCallback(async () => {
    try {
      await window.posApi.auth.logout();
      setUser(null);
      setErrorAlert(null);
    } catch (err) {
      reportError(err, 'application');
    }
  }, [reportError]);

  return (
    <AppContext.Provider
      value={{
        loading,
        setupCompleted,
        user,
        settings,
        errorAlert,
        clearError,
        reportError,
        setUserSession: setUser,
        refreshBootstrap,
        refreshSettings,
        toggleTheme,
        logout
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
