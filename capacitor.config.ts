import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.nepalirestaurant.pos',
  appName: 'Restaurant POS',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#f4f5f7'
  },
  plugins: {
    CapacitorSQLite: {
      androidIsEncryption: false,
      androidBiometric: {
        biometricAuth: false
      }
    },
    Keyboard: {
      resize: 'body',
      resizeOnFullScreen: true
    }
  }
};

export default config;
