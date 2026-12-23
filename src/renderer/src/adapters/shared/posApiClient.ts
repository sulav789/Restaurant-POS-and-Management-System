import type { PosApi } from '../../../../shared/api';
import { createAndroidPosApi } from '../android/androidPosApi';
import { isElectronEnv } from './platform';

export async function initPosApi(): Promise<PosApi> {
  if (isElectronEnv() && window.posApi) {
    return window.posApi;
  }

  const androidApi = await createAndroidPosApi();
  window.posApi = androidApi;
  return androidApi;
}
