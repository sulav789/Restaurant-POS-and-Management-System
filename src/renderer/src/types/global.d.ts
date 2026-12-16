import type { PosApi } from '../../../preload/index';

declare global {
  interface Window {
    posApi: PosApi;
  }
}

export {};
