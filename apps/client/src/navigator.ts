import { BackHandler, Linking } from '@effect/ui-native/kit';
import { Array, Match, Option, Record, Schema } from 'effect';
import { Component, UiSchema, UiStruct } from 'effect/ui';

import { AccountPageRoute, AppRoute, TabPageRoute, linkedRoute } from '#src/routes.ts';

export const TabName = Schema.Literals(['Home', 'Books', 'Shows', 'Movies', 'Search']);

export const NavigatorMessage = UiSchema.TaggedEnum({
  OpenedRoute: { route: AppRoute },
  SelectedTab: { tab: TabName, provenance: Schema.Int },
  ClosedAccount: {},
  ClosedScreen: { id: Schema.Int },
});

const screensOf = <Route extends Schema.Top>(route: Route) =>
  Schema.Array(Schema.Struct({ id: Schema.Int, route, isClosing: Schema.Boolean }));

class Navigation extends Schema.Struct({
  tabs: Schema.Struct({
    selected: TabName,
    provenance: Schema.Int,
    stacks: Schema.Record(TabName, screensOf(TabPageRoute)),
  }),
  account: Schema.Struct({ isOpen: Schema.Boolean, screens: screensOf(AccountPageRoute) }),
  nextScreenId: Schema.Int,
}) {}

const openRoute = (
  navigation: typeof Navigation.Type,
  { route, os }: { readonly route: typeof AppRoute.Type; readonly os: 'android' | 'ios' }
) => {
  const { tabs, account, nextScreenId } = navigation;
  const closing = Array.map(account.screens, (screen) => ({ ...screen, isClosing: true }));

  return Match.value(route).pipe(
    Match.tag('Home', 'Books', 'Shows', 'Movies', 'Search', ({ _tag }) => ({
      ...navigation,
      tabs: { ...tabs, selected: _tag },
      account: { isOpen: false, screens: closing },
    })),
    Match.tag('Account', () => ({ ...navigation, account: { isOpen: true, screens: closing } })),
    Match.tag('Profile', 'Servers', 'Settings', (page) => {
      const isOpen = os === 'ios';

      const isAlreadyOpen = Array.some(
        account.screens,
        (screen) => !screen.isClosing && AppRoute.print(screen.route) === AppRoute.print(page)
      );

      return isAlreadyOpen
        ? { ...navigation, account: { ...account, isOpen } }
        : {
            ...navigation,
            account: {
              isOpen,
              screens: [...closing, { id: nextScreenId, route: page, isClosing: false }],
            },
            nextScreenId: nextScreenId + 1,
          };
    }),
    Match.exhaustive
  );
};

export const Navigator = Component.define({
  name: 'Navigator',
  props: Schema.Struct({ os: Schema.Literals(['android', 'ios']), initialRoute: AppRoute }),
  model: Navigation,
  message: NavigatorMessage,
  shares: {
    value: ({ model }) => model,
    receives: ['OpenedRoute', 'SelectedTab', 'ClosedAccount', 'ClosedScreen'],
  },
  restore: false,
}).make({
  init: ({ props: { os, initialRoute } }) =>
    openRoute(
      {
        tabs: {
          selected: 'Home',
          provenance: 0,
          stacks: { Home: [], Books: [], Shows: [], Movies: [], Search: [] },
        },
        account: { isOpen: false, screens: [] },
        nextScreenId: 0,
      },
      { route: initialRoute, os }
    ),
  update: {
    OpenedRoute: ($, { route }) => openRoute($.model, { route, os: $.props.os }),
    SelectedTab: ($, { tab, provenance }) =>
      $.evolve({ tabs: UiStruct.evolve({ selected: tab, provenance }) }),
    ClosedAccount: ($) => $.evolve({ account: { isOpen: false, screens: [] } }),
    ClosedScreen: ($, { id }) =>
      $.evolve({
        tabs: UiStruct.evolve({
          stacks: Record.map((screens) => Array.filter(screens, (screen) => screen.id !== id)),
        }),
        account: UiStruct.evolve({ screens: Array.filter((screen) => screen.id !== id) }),
      }),
  },
  subscriptions: ({ model }) => [
    Linking.onURL((url) =>
      Option.getOrUndefined(
        Option.map(linkedRoute(url), (route) => NavigatorMessage.OpenedRoute({ route }))
      )
    ),
    model.tabs.selected !== 'Home' &&
      Array.every(
        [...model.tabs.stacks[model.tabs.selected], ...model.account.screens],
        ({ isClosing }) => isClosing
      ) &&
      BackHandler.onPress(NavigatorMessage.OpenedRoute({ route: AppRoute.Home() })),
  ],
});
