import { BackHandler, Linking } from '@effect/ui-native/kit';
import { Array, Match, Option, Schema } from 'effect';
import { Component, UiSchema } from 'effect/ui';

import { AccountPageRoute, AppRoute, linkedRoute } from '#src/routes.ts';

export const TabName = Schema.Literals(['Home', 'Books', 'Shows', 'Movies', 'Search']);

export const NavigatorMessage = UiSchema.TaggedEnum({
  OpenedRoute: { route: AppRoute },
  SelectedTab: { tab: TabName, provenance: Schema.Int },
  ClosedAccount: {},
  ClosedAccountPage: { page: AccountPageRoute },
});

class Navigation extends Schema.Struct({
  tab: TabName,
  tabProvenance: Schema.Int,
  isAccountOpen: Schema.Boolean,
  accountPages: Schema.Array(Schema.Struct({ page: AccountPageRoute, isClosing: Schema.Boolean })),
}) {}

const openRoute = (
  navigation: typeof Navigation.Type,
  { route, os }: { readonly route: typeof AppRoute.Type; readonly os: 'android' | 'ios' }
) => {
  const closingPages = Array.map(navigation.accountPages, ({ page }) => ({
    page,
    isClosing: true,
  }));

  return Match.value(route).pipe(
    Match.tag('Home', 'Books', 'Shows', 'Movies', 'Search', ({ _tag }) => ({
      ...navigation,
      tab: _tag,
      isAccountOpen: false,
      accountPages: closingPages,
    })),
    Match.tag('Account', () => ({
      ...navigation,
      isAccountOpen: true,
      accountPages: closingPages,
    })),
    Match.tag('Profile', 'Servers', 'Settings', (page) => ({
      ...navigation,
      isAccountOpen: os === 'ios',
      accountPages: [
        ...Array.filter(closingPages, (closing) => closing.page._tag !== page._tag),
        { page, isClosing: false },
      ],
    })),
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
    receives: ['OpenedRoute', 'SelectedTab', 'ClosedAccount', 'ClosedAccountPage'],
  },
  restore: false,
}).make({
  init: ({ props: { os, initialRoute } }) =>
    openRoute(
      { tab: 'Home', tabProvenance: 0, isAccountOpen: false, accountPages: [] },
      { route: initialRoute, os }
    ),
  update: {
    OpenedRoute: ($, { route }) => openRoute($.model, { route, os: $.props.os }),
    SelectedTab: ($, { tab, provenance }) => $.evolve({ tab, tabProvenance: provenance }),
    ClosedAccount: ($) => $.evolve({ isAccountOpen: false, accountPages: [] }),
    ClosedAccountPage: ($, { page }) =>
      $.evolve({ accountPages: Array.filter((open) => open.page._tag !== page._tag) }),
  },
  subscriptions: ({ model }) => [
    Linking.onURL((url) =>
      Option.getOrUndefined(
        Option.map(linkedRoute(url), (route) => NavigatorMessage.OpenedRoute({ route }))
      )
    ),
    model.tab !== 'Home' &&
      Array.every(model.accountPages, ({ isClosing }) => isClosing) &&
      BackHandler.onPress(NavigatorMessage.OpenedRoute({ route: AppRoute.Home() })),
  ],
});
