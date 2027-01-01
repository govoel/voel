import { Native } from '@effect/ui-native';
import { Array, Schema } from 'effect';

import { Navigator, NavigatorMessage } from '#src/components/navigator.ts';
import { PageScroll } from '#src/kit/page-scroll.ts';
import { Stack, StackScreen } from '#src/kit/stack.ts';
import { Tab, Tabs } from '#src/kit/tabs.ts';
import { AppRoute } from '#src/routes.ts';

const tabs = [
  {
    name: 'Home',
    icon: { ios: 'house', android: { default: 'symbol_home', selected: 'symbol_home_fill1' } },
  },
  {
    name: 'Books',
    icon: {
      ios: 'books.vertical',
      android: { default: 'symbol_book_2', selected: 'symbol_book_2_fill1' },
    },
  },
  {
    name: 'Shows',
    icon: { ios: 'tv', android: { default: 'symbol_tv_gen', selected: 'symbol_tv_gen_fill1' } },
  },
  {
    name: 'Movies',
    icon: { ios: 'film', android: { default: 'symbol_movie', selected: 'symbol_movie_fill1' } },
  },
  {
    name: 'Search',
    icon: {
      ios: 'magnifyingglass',
      android: { default: 'symbol_search', selected: 'symbol_search_fill1' },
    },
    role: 'search',
  },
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
                  icon: { ios: 'person.crop.circle', android: 'symbol_account_circle' },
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
