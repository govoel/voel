// oxlint-disable-next-line typescript/triple-slash-reference -- Apps compile this source, so they need the ambient declaration too.
/// <reference path="./react-native.d.ts" />
import { Component, Mount } from '@effect/ui';
import { Native } from '@effect/ui-native';
import { Effect, Schema, Stream } from 'effect';
import Platform from 'react-native/Libraries/Utilities/Platform';

type Empty = Record<string, never>;

export const os = Platform.OS;

export const isIOS26OrHigher = os === 'ios' && Math.trunc(Number(String(Platform.Version))) >= 26;

export const fill = {
  position: 'absolute',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
} as const;

const element = <E, Tag extends string>(
  tag: Tag,
  viewName: Native.ViewKind['viewName'],
  kind?: Omit<Native.ViewKind, 'viewName'>
) => {
  const builder = Native.defineView(() => new Native.ViewElement<never, never, E, Tag>(tag), {
    viewName,
    ...kind,
  });
  return <Msg>(_h: Native.H<Msg>): Native.ViewElement<Msg, never, E, Tag> => builder;
};

export const screenStack = element<{ finishTransitioning: Empty }, 'rnsScreenStack'>(
  'rnsScreenStack',
  'RNSScreenStack'
);

interface ScreenEvents {
  readonly dismissed: { readonly dismissCount: number };
  readonly nativeDismissCancelled: { readonly dismissCount: number };
  readonly headerBackButtonClicked: Empty;
  readonly appear: Empty;
  readonly disappear: Empty;
  readonly willAppear: Empty;
  readonly willDisappear: Empty;
}

export const screen = element<ScreenEvents, 'rnsScreen'>('rnsScreen', 'RNSScreen');

// iOS lays modal screens out with their own shadow node.
export const modalScreen = element<ScreenEvents, 'rnsModalScreen'>('rnsModalScreen', (_, host) =>
  host.os === 'ios' ? 'RNSModalScreen' : 'RNSScreen'
);

export const screenContentWrapper = element<Empty, 'rnsScreenContentWrapper'>(
  'rnsScreenContentWrapper',
  'RNSScreenContentWrapper'
);

export const headerConfig = element<
  { attached: Empty; detached: Empty; pressHeaderBarButtonItem: { readonly buttonId: string } },
  'rnsHeaderConfig'
>('rnsHeaderConfig', 'RNSScreenStackHeaderConfig');

export const safeArea = element<Empty, 'rnsSafeArea'>('rnsSafeArea', 'RNSSafeAreaView');

export interface TabSelectedEvent {
  readonly selectedScreenKey: string;
  readonly provenance: number;
  readonly isRepeated: boolean;
  readonly hasTriggeredSpecialEffect: boolean;
  readonly actionOrigin: 'user' | 'programmatic-js' | 'programmatic-native' | 'implicit';
}

export const tabsHost = element<{ tabSelected: TabSelectedEvent }, 'rnsTabsHost'>(
  'rnsTabsHost',
  (_, host) => (host.os === 'ios' ? 'RNSTabsHostIOS' : 'RNSTabsHostAndroid')
);

export const tabsScreen = element<
  { willAppear: Empty; didAppear: Empty; willDisappear: Empty; didDisappear: Empty },
  'rnsTabsScreen'
>('rnsTabsScreen', (_, host) => (host.os === 'ios' ? 'RNSTabsScreenIOS' : 'RNSTabsScreenAndroid'));

export const headerSubview = element<Empty, 'rnsHeaderSubview'>(
  'rnsHeaderSubview',
  'RNSScreenStackHeaderSubview'
);

const typedSearchTexts = new WeakMap<object, string>();

export const searchBar = element<
  {
    changeText: { readonly text?: string };
    searchButtonPress: { readonly text?: string };
  },
  'rnsSearchBar'
>('rnsSearchBar', 'RNSSearchBar', {
  events: {
    topChangeText(node, payload: { readonly text?: string }, host) {
      typedSearchTexts.set(node, payload.text ?? '');
      host.fire(node, 'changeText', payload);
    },
  },
});

export const SearchText = Mount.make(
  'SearchText',
  { args: { text: Schema.String } },
  (node: Parameters<Native.Host['Service']['command']>[0], _args, changes) =>
    Stream.runForEach(changes, ({ text }) =>
      Native.Host.useSync((host) => {
        if (typedSearchTexts.get(node) !== text) {
          typedSearchTexts.set(node, text);
          host.command(node, 'setText', [text]);
        }
      })
    ).pipe(Effect.as(Component.noop))
);

export const topAppBar = element<
  {
    back: Empty;
    action: { readonly id: string };
    changeText: { readonly text: string };
    searchButtonPress: { readonly text: string };
  },
  'voelTopAppBar'
>('voelTopAppBar', 'ViewManagerAdapter_VoelTopAppBar_TopAppBarView');
