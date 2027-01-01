import { Native } from '@effect/ui-native';
import { Match } from 'effect';
import type { SFSymbol } from 'sf-symbols-typescript';

import type { TabName } from '#src/components/navigator.ts';
import { definePlatformView } from '#src/kit/define-platform-view.ts';
import type { AndroidSymbol } from '#src/kit/icon.ts';

interface TabsEvents {
  readonly tabSelected: {
    readonly selectedScreenKey: typeof TabName.Type;
    readonly provenance: number;
  };
}

const tabsDefaults = { flex: 1, rejectStaleNavStateUpdates: true };

const tabs = definePlatformView(
  () => new Native.ViewElement<never, never, TabsEvents, 'tabs'>('tabs'),
  (os) =>
    Match.value(os).pipe(
      Match.literalsExhaustive({
        android: () => ({ viewName: 'RNSTabsHostAndroid', defaults: tabsDefaults }),
        ios: () => ({ viewName: 'RNSTabsHostIOS', defaults: tabsDefaults }),
      })
    )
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

const fill = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 } as const;

const tab = definePlatformView(
  () => new Native.ViewElement<never, never, Native.ViewEvents, 'tab'>('tab'),
  (os) =>
    Match.value(os).pipe(
      Match.literalsExhaustive({
        android: () => ({
          viewName: 'RNSTabsScreenAndroid',
          defaults: { ...fill, standardAppearance: { tabBarItemLabelVisibilityMode: 'labeled' } },
        }),
        ios: () => ({
          viewName: 'RNSTabsScreenIOS',
          defaults: { ...fill, isTitleUndefined: false },
        }),
      })
    )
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
    drawableIconResourceName: icon.android.default,
    selectedDrawableIconResourceName: icon.android.selected,
  });
