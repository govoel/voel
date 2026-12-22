import * as Native from '@effect/ui-native/Native';
import { Schema } from 'effect';
import { Component, UiSchema } from 'effect/ui';

import { BottomSheet, Sheet } from './kit/sheet.ts';
import { Stack } from './kit/stack.ts';
import type { DrawnOptions } from './kit/stack.ts';
import { Library } from './library.ts';
import { Move } from './navigation/navigation.ts';
import type { NavigationState } from './navigation/navigation.ts';
import { Navigator, NavigatorMessage } from './navigation/navigator.ts';
import { ScreenId, screens } from './navigation/stacks.ts';
import { AccountPage } from './pages/account-page.ts';
import { EmptyPage } from './pages/empty-page.ts';
import { AppRoute } from './routes.ts';

const AccountPresentation = Schema.Literals(['wholeAreaInSheet', 'rootInBottomSheet']);

const AccountRoute = AppRoute.subset(['Account', 'Profile', 'Servers', 'Settings']);

type AccountScreen = ReturnType<typeof screens<NonNullable<NavigationState['area']>>>[number];

const drawAccountScreen = (
  h: Native.H<never>,
  { id, route }: AccountScreen,
  options: DrawnOptions
) =>
  AccountRoute.match(route, {
    Account: () => AccountPage(h, { ...options, props: { screen: id, frame: 'screen' } }),
    Profile: () => EmptyPage(h, { ...options, props: { title: 'Profile' } }),
    Servers: () => EmptyPage(h, { ...options, props: { title: 'Servers' } }),
    Settings: () => EmptyPage(h, { ...options, props: { title: 'Settings' } }),
  });

const library = { id: ScreenId.make(-1), route: null };

const AppMessage = UiSchema.TaggedEnum({
  PoppedStack: { screen: ScreenId },
  DismissedAccountSheet: {},
});

export const AppNoDeps = Native.component({
  name: 'App',
  props: Schema.Struct({
    initialLink: Schema.NullOr(AppRoute),
    accountPresentation: AccountPresentation,
  }),
  model: Schema.Null,
  message: AppMessage,
  reads: { navigator: Navigator },
}).make({
  init: () => null,
  update: ($, message) => {
    const { area } = $.reads.navigator;
    const close = (screen: ScreenId) =>
      $.send(Navigator, NavigatorMessage.RequestedMove({ move: Move.Close({ screen }) }));
    return AppMessage.match(message, {
      PoppedStack: ({ screen }) => close(screen),
      DismissedAccountSheet: () => (area === null ? $.model : close(area.root.id)),
    });
  },
  view: (h) => {
    const { area } = h.reads.navigator;
    const onPopped = (screen: ScreenId) => AppMessage.PoppedStack({ screen });
    const onDismissed = AppMessage.DismissedAccountSheet();
    const root = h.view.style({ flex: 1 });
    if (h.props.accountPresentation === 'rootInBottomSheet') {
      return root.children(
        Stack(h, {
          key: 'app',
          entries: [library, ...(area?.pushed ?? [])],
          draw: (s, entry, options) =>
            entry.route === null ? Library(s, options) : drawAccountScreen(s, entry, options),
          onPopped,
        }),
        BottomSheet(h, {
          entry: area?.pushed.length === 0 ? area.root : null,
          draw: (s, { id }, options) =>
            AccountPage(s, { ...options, props: { screen: id, frame: 'sheet' } }),
          onDismissed,
        })
      );
    }
    return root.children(
      Library(h, {}),
      Sheet(h, {
        entries: area === null ? [] : screens(area),
        draw: drawAccountScreen,
        onPopped,
        onDismissed,
      })
    );
  },
});

export const App = Component.provide(AppNoDeps, [
  {
    provider: Navigator,
    props: ({ initialLink, accountPresentation }) => ({
      initialLink,
      areaRoot:
        accountPresentation === 'rootInBottomSheet'
          ? ('closesWhenCovered' as const)
          : ('staysUnderPushed' as const),
    }),
  },
]);
