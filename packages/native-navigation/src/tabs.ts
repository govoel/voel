import { PlatformColor } from '@effect/ui-native/kit';
import * as Native from '@effect/ui-native/Native';
import * as Component from '@effect/ui/Component';
import { Array, Schema } from 'effect';

import type { TabSelectedEvent } from './native.ts';
import { os, tabsHost, tabsScreen } from './native.ts';
import { TrackCovered, screenStateLayer } from './screen-state.ts';

// Requirements of drawn screens are erased at this props boundary (as the kit's
// `Stack` does); the app's mount still has to provide them.
const ColorScheme = Schema.Literals(['light', 'dark']);

type Draw = (s: Native.H<never>) => Native.NoTextInput<never, unknown>;

class Icon extends Schema.Struct({
  // SF Symbol names, on iOS.
  sfSymbol: Schema.String,
  sfSymbolSelected: Schema.String,
  // A drawable resource of the app, on Android, such as a Material Symbol's vector drawable.
  drawable: Schema.String,
}) {}

const TabScreen = Component.provide(
  Native.component({
    name: 'TabScreen',
    props: Schema.Struct({
      screenKey: Schema.String,
      title: Schema.String,
      icon: Icon,
      selected: Schema.Boolean,
      colorScheme: ColorScheme,
      draw: Schema.declare((u): u is Draw => typeof u === 'function'),
    }),
    model: Schema.Null,
    message: Schema.Never,
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (s) => {
      const { screenKey, title, icon, selected, colorScheme, draw } = s.props;
      return (
        tabsScreen(s)
          .style({ position: 'absolute', flex: 1, width: '100%', height: '100%' })
          .prop('collapsable', false)
          .props({
            screenKey,
            title,
            ...(os === 'ios'
              ? {
                  isTitleUndefined: false,
                  iconType: 'sfSymbol',
                  iconResourceName: icon.sfSymbol,
                  selectedIconResourceName: icon.sfSymbolSelected,
                }
              : {
                  drawableIconResourceName: icon.drawable,
                  standardAppearance: androidAppearance(colorScheme),
                }),
          })
          .onMount(TrackCovered({ covered: !selected }))
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- As the kit's `Stack` draws its screens.
          .children(draw(s as unknown as Native.H<never>) as Native.NoTextInput<never>)
      );
    },
  }),
  () => screenStateLayer
);

// A Material 3 role of the app theme. RNS's tab bar resolves it against the screen's context,
// where its own forced Material 3 theme would give the baseline palette. The colour scheme rides
// along so a dark mode switch sends the props again and native resolves them anew.
const role = (attribute: string, colorScheme: typeof ColorScheme.Type) =>
  PlatformColor.make({
    android: `?attr/${attribute}`,
    fallback: colorScheme === 'dark' ? '#000000' : '#ffffff',
  });

const androidAppearance = (colorScheme: typeof ColorScheme.Type) => ({
  tabBarBackgroundColor: role('colorSurfaceContainer', colorScheme),
  tabBarItemActiveIndicatorColor: role('colorSecondaryContainer', colorScheme),
  tabBarItemRippleColor: role('colorOnSurfaceVariant', colorScheme),
  normal: {
    tabBarItemIconColor: role('colorOnSurfaceVariant', colorScheme),
    tabBarItemTitleFontColor: role('colorOnSurfaceVariant', colorScheme),
  },
  selected: {
    tabBarItemIconColor: role('colorOnSecondaryContainer', colorScheme),
    tabBarItemTitleFontColor: role('colorOnSurface', colorScheme),
  },
});

export interface Tab<K extends string> {
  readonly key: K;
  readonly title: string;
  readonly icon: typeof Icon.Type;
  readonly draw: Draw;
}

/**
 * Native tabs: UITabBarController on iOS, Material bottom navigation on Android.
 * Native holds the selection; `selected.provenance` is the last one it
 * reported, so a stale request is told apart from a fresh one.
 */
export const Tabs = <Msg, K extends string>(
  h: Native.H<Msg>,
  options: {
    readonly selected: { readonly key: K; readonly provenance: number };
    readonly colorScheme: typeof ColorScheme.Type;
    readonly tabs: Array.NonEmptyReadonlyArray<Tab<K>>;
    readonly onSelected: (event: TabSelectedEvent) => Msg;
  }
) =>
  tabsHost(h)
    .style({ flex: 1, width: '100%', height: '100%' })
    .prop('navStateRequest', {
      selectedScreenKey: options.selected.key,
      baseProvenance: options.selected.provenance,
    })
    .on('tabSelected', options.onSelected)
    .children(
      ...Array.map(options.tabs, (tab) =>
        TabScreen(h, {
          key: tab.key,
          props: {
            screenKey: tab.key,
            title: tab.title,
            icon: tab.icon,
            selected: tab.key === options.selected.key,
            colorScheme: options.colorScheme,
            draw: tab.draw,
          },
        })
      )
    );
