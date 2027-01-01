import type { ExpoConfig } from 'expo/config';

export default {
  name: 'Voel',
  slug: 'voel',
  scheme: 'voel',
  version: '0.0.0',
  orientation: 'default',
  userInterfaceStyle: 'automatic',
  android: {
    package: 'app.voel.client',
    predictiveBackGestureEnabled: true,
  },
  ios: {
    bundleIdentifier: 'app.voel.client',
    supportsTablet: true,
  },
  plugins: [
    [
      'expo-font',
      {
        android: {
          fonts: [
            {
              fontFamily: 'Google Sans',
              path: './assets/google-sans/GoogleSans.ttf',
              fontDefinitions: [{ weight: 400 }, { weight: 500 }, { weight: 600 }, { weight: 700 }],
            },
          ],
        },
      },
    ],
    './plugins/with-material.ts',
    './plugins/with-native-back.ts',
  ],
} satisfies ExpoConfig;
