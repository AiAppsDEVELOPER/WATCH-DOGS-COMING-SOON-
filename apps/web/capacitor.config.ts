import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.apexsecured.watchdogs',
  appName: 'Apex Watch Dogs',
  webDir: 'dist',
  backgroundColor: '#0E1217',
  plugins: {
    SplashScreen: { launchShowDuration: 800, backgroundColor: '#0E1217', showSpinner: false },
    FirebaseMessaging: { presentationOptions: ['badge', 'sound', 'alert'] }
  },
  android: { allowMixedContent: false },
  ios: { contentInset: 'always' }
};

export default config;
