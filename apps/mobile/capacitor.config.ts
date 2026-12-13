import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.daybook.local',
  appName: '派序',
  webDir: '../web/dist',
  android: {
    allowMixedContent: true,
    backgroundColor: '#FAF7F2',
  },
  ios: {
    contentInset: 'never',
    backgroundColor: '#FAF7F2',
    allowsLinkPreview: false,
  },
  server: {
    androidScheme: 'https',
  },
};

export default config;
