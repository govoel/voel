import { Native } from '@effect/ui-native';
import type { SFSymbol } from 'sf-symbols-typescript';

import type { AndroidSymbol } from '#src/kit/icon.ts';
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
    defaults: { flex: 1, rejectStaleNavStateUpdates: true },
  }
);

export const Tabs = <Msg>(
  _h: Native.H<Msg>,
  {
    selected,
    provenance,
    onSelect,
  }: {
    readonly selected: typeof TabName.Type;
    readonly provenance: number;
    readonly onSelect: (selection: {
      readonly tab: typeof TabName.Type;
      readonly provenance: number;
    }) => NoInfer<Msg>;
  }
) => {
  const host: Native.ViewElement<Msg, never, TabsEvents, 'tabs'> = tabs;

  return host
    .prop('navStateRequest', { selectedScreenKey: selected, baseProvenance: provenance })
    .on('tabSelected', (event) =>
      onSelect({ tab: event.selectedScreenKey, provenance: event.provenance })
    );
};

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
      isTitleUndefined: false,
      standardAppearance: { tabBarItemLabelVisibilityMode: 'labeled' },
    },
  }
);

export const Tab = <Msg>(
  _h: Native.H<Msg>,
  {
    name,
    icon,
    role,
  }: {
    readonly name: typeof TabName.Type;
    readonly icon: {
      readonly ios: SFSymbol;
      readonly android: { readonly default: AndroidSymbol; readonly selected: AndroidSymbol };
    };
    readonly role?: 'search';
  }
): Native.ViewElement<Msg, never, Native.ViewEvents, 'tab'> =>
  tab.key(name).props({
    screenKey: name,
    title: name,
    tabRole: role,
    automaticallyActivatesSearch: role === 'search',
    iconResourceName: icon.ios,
    drawableIconResourceName: `symbol_${icon.android.default}`,
    selectedDrawableIconResourceName: `symbol_${icon.android.selected}`,
  });
