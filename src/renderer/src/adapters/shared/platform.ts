import { Capacitor } from '@capacitor/core';

export type AppPlatform = 'electron' | 'android' | 'web';

export function isElectronEnv(): boolean {
  if (typeof window === 'undefined') return false;
  // Electron preload injects window.posApi before renderer scripts run;
  // also check navigator.userAgent for Electron as a secondary signal.
  return Boolean((window as unknown as { __isElectronPos?: boolean }).__isElectronPos) ||
    navigator.userAgent.toLowerCase().includes('electron');
}

export function getAppPlatform(): AppPlatform {
  if (isElectronEnv()) return 'electron';
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    return 'android';
  }
  return 'web';
}

export function isAndroidPlatform(): boolean {
  return getAppPlatform() === 'android';
}
