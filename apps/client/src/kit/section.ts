import { Pressable } from '@effect/ui-native/kit/Pressable';
import * as Native from '@effect/ui-native/Native';
import { Array } from 'effect';

import { colors } from './colors.ts';
import { Icon } from './icon.ts';
import type { AppSymbol } from './symbols.ts';

const group = Native.defineView(
  () => new Native.ViewElement<never, never, Native.ViewEvents, 'group'>('group'),
  {
    viewName: 'RCTView',
    defaults: ({ os }) => ({
      overflow: 'hidden',
      marginHorizontal: 16,
      ...(os === 'android' ? { borderRadius: 20, gap: 2 } : { borderRadius: 26 }),
    }),
  }
);

const Group = <Msg>(
  _h: Native.H<Msg>
): Native.ViewElement<Msg, never, Native.ViewEvents, 'group'> => group;

const row = Native.defineView(
  () => new Native.ViewElement<never, never, Native.ViewEvents, 'row'>('row'),
  {
    viewName: 'RCTView',
    defaults: ({ os, color }) => ({
      overflow: 'hidden',
      backgroundColor: color(colors.container),
      ...(os === 'android' && { borderRadius: 4 }),
    }),
  }
);

const Row = <Msg>(_h: Native.H<Msg>): Native.ViewElement<Msg, never, Native.ViewEvents, 'row'> =>
  row;

const divider = Native.defineView(
  () => new Native.ViewElement<never, never, Native.ViewEvents, 'divider'>('divider'),
  {
    viewName: 'RCTView',
    defaults: ({ os, color }) =>
      os === 'android'
        ? { display: 'none' }
        : {
            position: 'absolute',
            top: 0,
            left: 16,
            right: 16,
            height: 0.33,
            backgroundColor: color(colors.separator),
          },
  }
);

export const Section = <Msg>(
  h: Native.H<Msg>,
  {
    rows,
  }: {
    readonly rows: ReadonlyArray<{
      readonly title: string;
      readonly symbol?: AppSymbol;
      readonly onPress: Msg;
    }>;
  }
) =>
  Group(h).children(
    Array.map(rows, ({ title, symbol, onPress }, index) =>
      Row(h)
        .key(title)
        .children(
          Pressable(h, {
            onPress,
            element: h.view
              .style({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 16,
                minHeight: 56,
                paddingHorizontal: 16,
                paddingVertical: 10,
              })
              .children(
                symbol !== void 0 && Icon(h, { symbol, size: 24, tint: colors.accent }),
                h.text.style({ flex: 1, fontSize: 17, color: colors.text }).children(title)
              ),
            props: {
              android_ripple: { color: colors.pressed },
              pressedStyle: { opacity: 0.5 },
            },
          }).props({ accessible: true, accessibilityRole: 'button', accessibilityLabel: title }),
          index > 0 && divider
        )
    )
  );
