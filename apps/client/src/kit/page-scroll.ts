import type { Native } from '@effect/ui-native';
import { PlatformColor } from '@effect/ui-native/kit';

const backgroundColor = PlatformColor.make({
  ios: 'systemGroupedBackground',
  android: '?attr/colorSurface',
});

export const PageScroll = <Msg>(h: Native.H<Msg>) =>
  h.scroll
    .style({ flex: 1, backgroundColor })
    .contentContainerStyle({ paddingVertical: 16 })
    .prop('contentInsetAdjustmentBehavior', 'automatic');
