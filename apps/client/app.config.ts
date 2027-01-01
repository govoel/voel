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
    permissions: ['android.permission.ACCESS_LOCAL_NETWORK'],
  },
  ios: {
    bundleIdentifier: 'app.voel.client',
    supportsTablet: true,
    infoPlist: {
      // iOS ignores NSAllowsArbitraryLoads beside the template's NSAllowsLocalNetworking, which this replaces.
      NSAppTransportSecurity: { NSAllowsArbitraryLoads: true },
      NSLocalNetworkUsageDescription: 'Voel connects to your media server on your local network.',
    },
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
    ['expo-build-properties', { android: { usesCleartextTraffic: true } }],
    ['expo-secure-store', { faceIDPermission: false }],
    './plugins/with-material.ts',
    './plugins/with-native-back.ts',
  ],
} satisfies ExpoConfig;
