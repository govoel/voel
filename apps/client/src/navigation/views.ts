import type { Native } from '@effect/ui-native';

import type { ExpoViewElement } from '#src/expo-ui/expo-view.ts';
import { defineExpoView } from '#src/expo-ui/expo-view.ts';
import { ScreenKey } from '#src/navigation/navigator.ts';
import type { Tab } from '#src/navigation/routes.ts';

type SfSymbolName = string;

const fill = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } as const;

const navStackBase = defineExpoView<
  {
    readonly dismissed: { readonly screenKey: number };
    readonly transitionEnd: { readonly screenKey: number };
  },
  'navigation.stack'
>({ tag: 'navigation.stack', module: 'NavStack' });

export const NavStack = <Msg>(
  _h: Native.H<Msg>,
  {
    onDismissed,
    onTransitionEnd,
  }: {
    readonly onDismissed: (screenKey: ScreenKey) => Msg;
    readonly onTransitionEnd: (screenKey: ScreenKey) => Msg;
  }
) => {
  const base: ExpoViewElement<Msg, typeof navStackBase> = navStackBase;
  return base
    .style(fill)
    .on('dismissed', ({ screenKey }) => onDismissed(ScreenKey.make(screenKey)))
    .on('transitionEnd', ({ screenKey }) => onTransitionEnd(ScreenKey.make(screenKey)));
};

const navScreenBase = defineExpoView<
  { readonly itemPress: { readonly id: string }; readonly dismissPrevented: object },
  'navigation.screen'
>({ tag: 'navigation.screen', module: 'NavScreen' });

export const NavScreen = <Msg>(
  _h: Native.H<Msg>,
  {
    screenKey,
    title,
    leaving,
    preventDismiss,
    trailingItems,
    onItemPress,
    onDismissPrevented,
  }: {
    readonly screenKey: ScreenKey;
    readonly title: string;
    readonly leaving: boolean;
    readonly preventDismiss: boolean;
    readonly trailingItems: ReadonlyArray<{
      readonly id: string;
      readonly icon: SfSymbolName;
      readonly label: string;
    }>;
    readonly onItemPress: (id: string) => Msg;
    readonly onDismissPrevented: Msg;
  }
) => {
  const base: ExpoViewElement<Msg, typeof navScreenBase> = navScreenBase;
  return base
    .key(String(screenKey))
    .props({
      screenKey,
      title,
      leaving,
      preventDismiss,
      trailingItems,
    })
    .style(fill)
    .on('itemPress', ({ id }) => onItemPress(id))
    .on('dismissPrevented', onDismissPrevented);
};

const navTabsBase = defineExpoView<
  {
    readonly tabSelected: { readonly key: Tab; readonly counter: number };
    readonly tabReselected: { readonly key: Tab };
  },
  'navigation.tabs'
>({ tag: 'navigation.tabs', module: 'NavTabs' });

export interface TabItem {
  readonly key: Tab;
  readonly title: string;
  readonly icon: SfSymbolName;
  readonly selectedIcon: SfSymbolName;
  readonly search: boolean;
}

export const NavTabs = <Msg>(
  _h: Native.H<Msg>,
  {
    tabs,
    selected,
    counter,
    onTabSelected,
    onTabReselected,
  }: {
    readonly tabs: ReadonlyArray<TabItem>;
    readonly selected: Tab;
    readonly counter: number;
    readonly onTabSelected: (event: { readonly key: Tab; readonly counter: number }) => Msg;
    readonly onTabReselected: (tab: Tab) => Msg;
  }
) => {
  const base: ExpoViewElement<Msg, typeof navTabsBase> = navTabsBase;
  return base
    .props({ tabs, selected, counter })
    .style({ flex: 1 })
    .on('tabSelected', onTabSelected)
    .on('tabReselected', ({ key }) => onTabReselected(key));
};

const navSheetBase = defineExpoView<
  {
    readonly dismissed: object;
    readonly dismissAttempted: object;
    readonly transitionEnd: object;
  },
  'navigation.sheet'
>({ tag: 'navigation.sheet', module: 'NavSheet' });

export const NavSheet = <Msg>(
  _h: Native.H<Msg>,
  {
    presented,
    preventDismiss,
    onDismissed,
    onDismissAttempted,
    onTransitionEnd,
  }: {
    readonly presented: boolean;
    readonly preventDismiss: boolean;
    readonly onDismissed: Msg;
    readonly onDismissAttempted: Msg;
    readonly onTransitionEnd: Msg;
  }
) => {
  const base: ExpoViewElement<Msg, typeof navSheetBase> = navSheetBase;
  return base
    .props({ presented, preventDismiss })
    .style(fill)
    .on('dismissed', onDismissed)
    .on('dismissAttempted', onDismissAttempted)
    .on('transitionEnd', onTransitionEnd);
};
