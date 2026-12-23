import { PlatformColor } from '@effect/ui-native/kit';

export const colors = {
  background: PlatformColor.make({
    ios: 'systemGroupedBackground',
    android: '?attr/colorSurface',
    fallback: '#f2f2f7',
  }),
  container: PlatformColor.make({
    ios: 'secondarySystemGroupedBackground',
    android: '?attr/colorSurfaceContainerHigh',
    fallback: '#ffffff',
  }),
  text: PlatformColor.make({ ios: 'label', android: '?attr/colorOnSurface', fallback: '#000000' }),
  separator: PlatformColor.make({
    ios: 'separator',
    android: '?attr/colorOutlineVariant',
    fallback: '#d1d5db',
  }),
  accent: PlatformColor.make({
    ios: 'systemBlue',
    android: '?attr/colorPrimary',
    fallback: '#0a84ff',
  }),
};
