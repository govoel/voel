import * as Native from '@effect/ui-native/Native';

import { colors } from './colors.ts';

const marker = Native.defineView(
  () => new Native.ViewElement<never, never, Native.ViewEvents, 'scrollMarker'>('scrollMarker'),
  { viewName: 'RNSScrollViewMarker', defaults: { flex: 1 } }
);

const Marker = <Msg>(
  _h: Native.H<Msg>
): Native.ViewElement<Msg, never, Native.ViewEvents, 'scrollMarker'> => marker;

// Android draws the page behind the bar at the bottom. iOS insets the scroll view by itself.
const clearOfBars = Native.defineView(
  () => new Native.ViewElement<never, never, Native.ViewEvents, 'clearOfBars'>('clearOfBars'),
  {
    viewName: (_node, { os }) => (os === 'android' ? 'RNSSafeAreaView' : 'RCTView'),
    defaults: {
      flex: 1,
      edges: { top: false, right: false, bottom: true, left: false },
      insetType: 'all',
    },
  }
);

const ClearOfBars = <Msg>(
  _h: Native.H<Msg>
): Native.ViewElement<Msg, never, Native.ViewEvents, 'clearOfBars'> => clearOfBars;

export const PageScroll = <Msg>(h: Native.H<Msg>) =>
  h.scroll
    .style({ flex: 1, backgroundColor: colors.groupedBackground })
    .contentContainerStyle({ paddingVertical: 16, gap: 24 })
    .prop('contentInsetAdjustmentBehavior', 'automatic')
    .prop('nestedScrollEnabled', true)
    .forward((scroll) =>
      ClearOfBars(h)
        .style({ backgroundColor: colors.groupedBackground })
        .children(Marker(h).children(scroll))
    );
