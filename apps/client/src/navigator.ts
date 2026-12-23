import { BackHandler } from '@effect/ui-native/kit';
import { Array, Schema } from 'effect';
import { Component, UiSchema } from 'effect/ui';

export const TabName = Schema.Literals(['Home', 'Books', 'Shows', 'Movies', 'Search']);

export const AccountPage = Schema.Literals(['Profile', 'Servers', 'Settings']);

export const NavigatorMessage = UiSchema.TaggedEnum({
  SelectedTab: { tab: TabName, provenance: Schema.Int },
  OpenedAccount: {},
  ClosedAccount: {},
  OpenedAccountPage: { page: AccountPage },
  ClosedAccountPage: { page: AccountPage },
});

export const Navigator = Component.define({
  name: 'Navigator',
  model: Schema.Struct({
    tab: TabName,
    tabProvenance: Schema.Int,
    isAccountOpen: Schema.Boolean,
    accountPages: Schema.Array(AccountPage),
  }),
  message: NavigatorMessage,
  shares: {
    value: ({ model }) => model,
    receives: [
      'SelectedTab',
      'OpenedAccount',
      'ClosedAccount',
      'OpenedAccountPage',
      'ClosedAccountPage',
    ],
  },
  restore: false,
}).make({
  init: () => ({ tab: 'Home', tabProvenance: 0, isAccountOpen: false, accountPages: [] }),
  update: {
    SelectedTab: ($, { tab, provenance }) => $.evolve({ tab, tabProvenance: provenance }),
    OpenedAccount: ($) => $.evolve({ isAccountOpen: true }),
    ClosedAccount: ($) => $.evolve({ isAccountOpen: false, accountPages: [] }),
    OpenedAccountPage: ($, { page }) => $.evolve({ accountPages: Array.union([page]) }),
    ClosedAccountPage: ($, { page }) =>
      $.evolve({ accountPages: Array.filter((open) => open !== page) }),
  },
  subscriptions: ({ model }) => [
    model.tab !== 'Home' &&
      Array.isReadonlyArrayEmpty(model.accountPages) &&
      BackHandler.onPress(
        NavigatorMessage.SelectedTab({ tab: 'Home', provenance: model.tabProvenance })
      ),
  ],
});
