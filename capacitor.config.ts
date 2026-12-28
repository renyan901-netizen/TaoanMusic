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
    backgroundColor: '#f8fafc',
  },
  ios: {
    contentInset: 'never',
    backgroundColor: '#f8fafc',
    allowsLinkPreview: false,
    scrollEnabled: true,
  },
};

export default config;
