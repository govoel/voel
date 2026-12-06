// Bindings for the native navigation containers, the inline modules next to this file.
import type { Native } from '@effect/ui-native';

import type { ExpoViewElement } from '#src/expo-ui/expo-view.ts';
import { defineExpoView } from '#src/expo-ui/expo-view.ts';
import { ScreenKey } from '#src/navigation/navigator.ts';
import type { Tab } from '#src/navigation/routes.ts';

/** Fills the parent. Native sizes stacks and screens to the container they are shown in. */
const fill = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } as const;

const navStackBase = defineExpoView<
  {
    readonly dismissed: { readonly screenKey: number };
    readonly transitionEnd: { readonly screenKey: number };
  },
  'navigation.stack'
>({ tag: 'navigation.stack', module: 'NavStack' });

/**
 * A native stack: a UINavigationController on iOS, a Navigation 3 `NavDisplay` on Android. Its
 * children are `NavScreen`s, bottom first, and JS owns their order.
 *
 * - Native pushes and pops to the screens that aren't `leaving`, after each mount transaction.
 * - The user going back (back button, swipe, predictive or system back) pops natively first and
 *   reports `dismissed`. JS removes the screen without another pop.
 * - A `leaving` screen stays mounted while native animates it out, then native reports
 *   `transitionEnd` and JS unmounts it.
 */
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

/**
 * One screen of a `NavStack`, with its header: a `UINavigationItem` on iOS, a top app bar on
 * Android.
 *
 * `preventDismiss` disables the back button, swipe-back and predictive back; going back sends
 * `dismissPrevented` instead.
 */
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
    /** Header buttons. `icon` is an SF Symbol on iOS; Android draws the screen's `item:<id>` slot. */
    readonly trailingItems: ReadonlyArray<{
      readonly id: string;
      readonly icon: string;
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

/**
 * One tab. `icon` and `selectedIcon` are SF Symbols on iOS, where a `search` tab is the system's
 * search tab and draws its own icon. Android draws the children of the tabs' `icon:<key>` slot.
 */
export interface TabItem {
  readonly key: Tab;
  readonly title: string;
  readonly icon: string;
  readonly selectedIcon: string;
  readonly search: boolean;
}

/**
 * The tab bar: a `UITabBarController` on iOS, a `ShortNavigationBar` on Android. Its children are
 * one `NavStack` per tab, in the order of `tabs`.
 *
 * Selection: the user selecting a tab counts a selection and reports `tabSelected` with the count.
 * Native shows `selected` only when `counter` is at least its count, so props sent before the user's
 * latest selection don't undo it. Tapping the selected tab reports `tabReselected`.
 */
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

/**
 * A modal sheet holding one `NavStack`: a page sheet on iOS, a `ModalBottomSheet` on Android.
 * Sheets present over the ones mounted before them.
 *
 * - `presented: false` dismisses it; native reports `transitionEnd` once it is gone.
 * - The user dismissing it (swipe down, Back at its root, a tap outside) reports `dismissed`.
 * - `preventDismiss` refuses the user's dismissal and reports `dismissAttempted` instead.
 */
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
