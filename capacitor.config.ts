import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.tamusic.app',
  appName: 'TAMusic',
  webDir: 'dist',
  plugins: {
    CapacitorHttp: {
      enabled: true,
    },
    CapacitorCookies: {
      enabled: true,
    },
    StatusBar: {
      overlaysWebView: true,
      style: 'DARK',
      backgroundColor: '#00000000',
    },
  },
  android: {
    allowMixedContent: true,
    backgroundColor: '#0c1220',
  },
  ios: {
    contentInset: 'never',
    backgroundColor: '#0c1220',
    allowsLinkPreview: false,
    scrollEnabled: true,
  },
};

export default config;
