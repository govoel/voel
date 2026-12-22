import * as PlatformColor from '@effect/ui-native/kit/PlatformColor';

export const colors = {
  groupedBackground: PlatformColor.make({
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
  secondaryText: PlatformColor.make({
    ios: 'secondaryLabel',
    android: '?attr/colorOnSurfaceVariant',
    fallback: '#6b7280',
  }),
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
  pressed: PlatformColor.make({
    ios: 'systemGray4',
    android: '?attr/colorSurfaceContainerHighest',
    fallback: '#d1d1d6',
  }),
};
