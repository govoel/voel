import { Native } from '@effect/ui-native';
import { Array, Schema } from 'effect';

import { PageScroll } from '#src/kit/page-scroll.ts';
import { Header, Stack, StackScreen } from '#src/kit/stack.ts';
import { Tab, Tabs } from '#src/kit/tabs.ts';
import { Navigator, NavigatorMessage } from '#src/navigator.ts';
import { PageScreens } from '#src/page-screens.ts';
import { AppRoute } from '#src/routes.ts';

const tabs = [
  { name: 'Home', sfSymbol: 'house', drawable: 'symbol_home' },
  { name: 'Books', sfSymbol: 'books.vertical', drawable: 'symbol_book_2' },
  { name: 'Shows', sfSymbol: 'tv', drawable: 'symbol_tv_gen' },
  { name: 'Movies', sfSymbol: 'film', drawable: 'symbol_movie' },
  { name: 'Search', sfSymbol: 'magnifyingglass', drawable: 'symbol_search' },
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

    return Tabs(h)
      .prop('navStateRequest', {
        selectedScreenKey: navigator.tabs.selected,
        baseProvenance: navigator.tabs.provenance,
      })
      .on('tabSelected', ({ selectedScreenKey, provenance }) =>
        NavigatorMessage.SelectedTab({ tab: selectedScreenKey, provenance })
      )
      .children(
        Array.map(tabs, ({ name, sfSymbol, drawable }) =>
          Tab(h, { name, sfSymbol, drawable }).children(
            Stack(h).children(
              StackScreen(h, { key: name }).children(
                PageScroll(h),
                Header(h, {
                  title: name,
                  action: {
                    title: 'Account',
                    sfSymbol: 'person.crop.circle',
                    drawable: 'symbol_account_circle',
                    onPress: NavigatorMessage.OpenedRoute({ route: AppRoute.Account() }),
                  },
                })
              ),
              PageScreens(h, navigator.tabs.stacks[name])
            )
          )
        )
      );
  },
});
