import { Native } from '@effect/ui-native';

import type { TabName } from '#src/navigator.ts';

interface TabsEvents {
  readonly tabSelected: {
    readonly selectedScreenKey: typeof TabName.Type;
    readonly provenance: number;
  };
}

const tabs = Native.defineView(
  () => new Native.ViewElement<never, never, TabsEvents, 'tabs'>('tabs'),
  {
    viewName: (_node, { os }) => (os === 'android' ? 'RNSTabsHostAndroid' : 'RNSTabsHostIOS'),
    defaults: { flex: 1, rejectStaleNavStateUpdates: true, prominentScreenKey: 'Search' },
  }
);

export const Tabs = <Msg>(_h: Native.H<Msg>): Native.ViewElement<Msg, never, TabsEvents, 'tabs'> =>
  tabs;

const tab = Native.defineView(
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
    },
  }
);

export const Tab = <Msg>(
  _h: Native.H<Msg>,
  {
    name,
    sfSymbol,
    drawable,
  }: { readonly name: string; readonly sfSymbol: string; readonly drawable: string }
): Native.ViewElement<Msg, never, Native.ViewEvents, 'tab'> =>
  tab.key(name).props({
    screenKey: name,
    title: name,
    tabRole: name === 'Search' ? 'search' : 'none',
    iconResourceName: sfSymbol,
    drawableIconResourceName: drawable,
    selectedDrawableIconResourceName: `${drawable}_fill1`,
  });
