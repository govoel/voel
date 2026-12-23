import type { Native } from '@effect/ui-native';

import { colors } from '#src/kit/colors.ts';

export const PageScroll = <Msg>(h: Native.H<Msg>) =>
  h.scroll
    .style({ flex: 1, backgroundColor: colors.background })
    .contentContainerStyle({ paddingVertical: 16 })
    .prop('contentInsetAdjustmentBehavior', 'automatic');
