import * as Native from '@effect/ui-native/Native';
import type { NativeNode } from '@effect/ui-native/NativeHost';
import { String } from 'effect';
import { View } from 'effect/ui';

import type { AppSymbol } from './symbols.ts';

interface Shown {
  readonly selectedScreenKey: string;
  readonly provenance: number;
}

interface TabsEvents {
  readonly select: { readonly tab: string; readonly isRepeated: boolean };
}

const shown = new WeakMap<NativeNode, Shown>();

const remember = (node: NativeNode, { selectedScreenKey, provenance }: Shown) => {
  shown.set(node, { selectedScreenKey, provenance });
};

const host = Native.defineView(
  () => new Native.ViewElement<never, never, TabsEvents, 'tabs'>('tabs'),
  {
    viewName: (_node, { os }) => (os === 'android' ? 'RNSTabsHostAndroid' : 'RNSTabsHostIOS'),
    defaults: {
      flex: 1,
      width: '100%',
      height: '100%',
      // Native refuses a request made before JS heard of the user's latest tap.
      rejectStaleNavStateUpdates: true,
      tabBarMinimizeBehavior: 'onScrollDown',
    },
    props: {
      value: (node, value, { set }) => {
        const now = shown.get(node);
        if (now?.selectedScreenKey !== value) {
          set(node, 'navStateRequest', {
            selectedScreenKey: value,
            baseProvenance: now?.provenance ?? 0,
          });
        }
      },
    },
    events: {
      topTabSelected: (
        node,
        event: Shown & { readonly actionOrigin: string; readonly isRepeated: boolean },
        { fire }
      ) => {
        remember(node, event);
        if (!String.startsWith('programmatic')(event.actionOrigin)) {
          fire(node, 'select', { tab: event.selectedScreenKey, isRepeated: event.isRepeated });
        }
      },
      topTabSelectionRejected: remember,
    },
  }
);

const screen = Native.defineView(
  () => new Native.ViewElement<never, never, Native.ViewEvents, 'tab'>('tab'),
  {
    viewName: (_node, { os }) => (os === 'android' ? 'RNSTabsScreenAndroid' : 'RNSTabsScreenIOS'),
    defaults: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      collapsable: false,
      isTitleUndefined: false,
      iconType: 'sfSymbol',
      standardAppearance: { tabBarItemLabelVisibilityMode: 'labeled' },
      specialEffects: { repeatedTabSelection: { popToRoot: false, scrollToTop: true } },
    },
  }
);

export const Tabs = <Msg, Name extends string>(
  _h: Native.H<Msg>,
  {
    selected,
    search,
    onSelect,
  }: {
    readonly selected: Name;
    readonly search: NoInfer<Name>;
    readonly onSelect: (tap: { readonly tab: NoInfer<Name>; readonly isRepeated: boolean }) => Msg;
  }
): Native.ViewElement<Msg, never, TabsEvents, 'tabs'> =>
  View.withFields(host, {
    elementProps: { value: selected, prominentScreenKey: search },
    handlers: {
      select: ({ tab, isRepeated }: TabsEvents['select']) =>
        onSelect({ tab: tab as Name, isRepeated }),
    },
  });

export const Tab = <Msg>(
  _h: Native.H<Msg>,
  {
    name,
    title,
    symbol,
    role = 'none',
  }: {
    readonly name: string;
    readonly title: string;
    readonly symbol: AppSymbol;
    readonly role?: 'none' | 'search';
  }
): Native.ViewElement<Msg, never, Native.ViewEvents, 'tab'> =>
  View.withFields(screen, {
    elementKey: name,
    elementProps: {
      screenKey: name,
      title,
      tabRole: role,
      iconResourceName: symbol.ios,
      drawableIconResourceName: symbol.android,
      selectedDrawableIconResourceName: `${symbol.android}_fill1`,
    },
  });
