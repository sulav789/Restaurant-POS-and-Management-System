import type { PosApi } from '../../../shared/api';

declare global {
  interface Window {
    posApi: PosApi;
    __isElectronPos?: boolean;
  }
}

export {};
