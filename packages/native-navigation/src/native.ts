/**
 * react-native-screens' Fabric components, drawn by @effect/ui-native.
 *
 * Prop and event names follow the codegen specs in
 * `react-native-screens/src/fabric` (pinned to 4.30.1). A prop left out isn't
 * guaranteed the spec's `WithDefault`: Android keeps the view's own field
 * default until the prop is sent. Send every prop the JS wrappers compute.
 *
 * The app depends on react-native-screens itself, at this version, so autolinking builds it. On
 * every bump, diff `src/fabric` and the JS wrappers in `src/components` against this package.
 * On Android the app's theme is `Theme.Material3.DayNight`, whose colour attributes our top app
 * bar and the tab bar read, and the drawables named by tab icons and header actions are the app's.
 */
// oxlint-disable-next-line typescript/triple-slash-reference -- Apps compile this source, so they need the ambient declaration too.
/// <reference path="./react-native.d.ts" />
import * as Native from '@effect/ui-native/Native';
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
  // The builder has no messages of its own; it takes the caller's, as the kit's elements do.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Msg is phantom on a builder without handlers.
  return <Msg>(_h: Native.H<Msg>) => builder as unknown as Native.ViewElement<Msg, never, E, Tag>;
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

const searchTexts = new WeakMap<object, string>();

export const searchBar = element<
  {
    changeText: { readonly text?: string };
    searchButtonPress: { readonly text?: string };
  },
  'rnsSearchBar'
>('rnsSearchBar', 'RNSSearchBar', {
  props: {
    // The field's text is native; `text` only sets it when it differs from what was last typed,
    // so typing isn't echoed back. A command before the first commit is dropped, hence the delay.
    text(node, value, host) {
      if (searchTexts.get(node) !== value) {
        searchTexts.set(node, String(value));
        // oxlint-disable-next-line effecttsgo/global-timers -- A host hook, outside any Effect; waits for the first commit.
        setTimeout(() => {
          host.command(node, 'setText', [value]);
        }, 0);
      }
    },
  },
  events: {
    topChangeText(node, payload: { readonly text?: string }, host) {
      searchTexts.set(node, payload.text ?? '');
      host.fire(node, 'changeText', payload);
    },
  },
});

// Our Compose top app bar (`android/`), an Expo module view. Its search events are named as
// RNS's search bar's, so both platforms report the same.
export const topAppBar = element<
  {
    back: Empty;
    action: { readonly id: string };
    changeText: { readonly text: string };
    searchButtonPress: { readonly text: string };
  },
  'voelTopAppBar'
>('voelTopAppBar', 'ViewManagerAdapter_VoelTopAppBar_TopAppBarView');
