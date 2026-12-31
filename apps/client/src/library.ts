import { Native } from '@effect/ui-native';
import { Array, Schema } from 'effect';

import { PageScroll } from '#src/kit/page-scroll.ts';
import { Stack, StackScreen } from '#src/kit/stack.ts';
import { Tab, Tabs } from '#src/kit/tabs.ts';
import { Navigator, NavigatorMessage } from '#src/navigator.ts';
import { AppRoute } from '#src/routes.ts';

const tabs = [
  { name: 'Home', icon: { ios: 'house', android: 'home' } },
  { name: 'Books', icon: { ios: 'books.vertical', android: 'book_2' } },
  { name: 'Shows', icon: { ios: 'tv', android: 'tv_gen' } },
  { name: 'Movies', icon: { ios: 'film', android: 'movie' } },
  { name: 'Search', icon: { ios: 'magnifyingglass', android: 'search' }, role: 'search' },
] as const;

export const Library = Native.component({
  name: 'Library',
  model: Schema.Null,
  message: NavigatorMessage,
  reads: { navigator: Navigator },
}).make({
  init: () => null,
  update: ($, message) => $.send(Navigator, message),
  view: (h) => {
    const { navigator } = h.reads;

    return Tabs(h, {
      selected: navigator.tabs.selected,
      provenance: navigator.tabs.provenance,
      onSelect: NavigatorMessage.SelectedTab,
    }).children(
      Array.map(tabs, (tab) =>
        Tab(h, tab).children(
          Stack(h).children(
            StackScreen(h, {
              key: tab.name,
              header: {
                title: tab.name,
                action: {
                  title: 'Account',
                  icon: { ios: 'person.crop.circle', android: 'account_circle' },
                  onPress: NavigatorMessage.OpenedRoute({ route: AppRoute.Account() }),
                },
              },
            }).children(PageScroll(h))
          )
        )
      )
    );
  },
});
