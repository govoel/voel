import * as Native from '@effect/ui-native/Native';
import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';

import { Stack } from './kit/stack.ts';
import type { DrawnOptions } from './kit/stack.ts';
import { symbols } from './kit/symbols.ts';
import { Tab, Tabs } from './kit/tabs.ts';
import { Move, TabName } from './navigation/navigation.ts';
import type { NavigationState } from './navigation/navigation.ts';
import { Navigator, NavigatorMessage } from './navigation/navigator.ts';
import { ScreenId, screens } from './navigation/stacks.ts';
import { EmptyPage } from './pages/empty-page.ts';
import { RootPage } from './pages/root-page.ts';
import { AppRoute } from './routes.ts';

const LibraryMessage = UiSchema.TaggedEnum({
  TappedTab: { tab: TabName, isRepeated: Schema.Boolean },
  PoppedStack: { screen: ScreenId },
});

const LibraryRoute = AppRoute.subset([
  'Home',
  'Books',
  'Book',
  'Shows',
  'Show',
  'Season',
  'Movies',
  'Movie',
  'Search',
]);

type LibraryScreen = ReturnType<typeof screens<NavigationState['tabs'][TabName]>>[number];

const drawScreen = (h: Native.H<never>, { id, route }: LibraryScreen, options: DrawnOptions) => {
  const root = (title: string) => RootPage(h, { ...options, props: { screen: id, title } });
  const empty = (title: string) => EmptyPage(h, { ...options, props: { title } });
  return LibraryRoute.match(route, {
    Home: () => root('Home'),
    Books: () => root('Books'),
    Shows: () => root('Shows'),
    Movies: () => root('Movies'),
    Search: () => root('Search'),
    Book: () => empty('Book'),
    Show: () => empty('Show'),
    Season: () => empty('Season'),
    Movie: () => empty('Movie'),
  });
};

export const Library = Native.component({
  name: 'Library',
  model: Schema.Null,
  message: LibraryMessage,
  reads: { navigator: Navigator },
}).make({
  init: () => null,
  update: ($, message) =>
    $.send(
      Navigator,
      LibraryMessage.match(message, {
        TappedTab: ({ tab, isRepeated }) =>
          isRepeated
            ? NavigatorMessage.TappedTab({ tab })
            : NavigatorMessage.RequestedMove({ move: Move.SelectTab({ tab }) }),
        PoppedStack: ({ screen }) =>
          NavigatorMessage.RequestedMove({ move: Move.Close({ screen }) }),
      })
    ),
  view: (h) => {
    const { tab, tabs } = h.reads.navigator;
    const stack = (name: TabName) =>
      Stack(h, {
        key: name,
        entries: screens(tabs[name]),
        draw: drawScreen,
        onPopped: (screen) => LibraryMessage.PoppedStack({ screen }),
      });
    return Tabs(h, {
      selected: tab,
      search: 'Search',
      onSelect: ({ tab: tapped, isRepeated }) =>
        Schema.is(TabName)(tapped) ? LibraryMessage.TappedTab({ tab: tapped, isRepeated }) : void 0,
    }).children(
      Tab(h, { name: 'Home', title: 'Home', symbol: symbols.home }).children(stack('Home')),
      Tab(h, { name: 'Books', title: 'Books', symbol: symbols.books }).children(stack('Books')),
      Tab(h, { name: 'Shows', title: 'Shows', symbol: symbols.shows }).children(stack('Shows')),
      Tab(h, { name: 'Movies', title: 'Movies', symbol: symbols.movies }).children(stack('Movies')),
      Tab(h, { name: 'Search', title: 'Search', symbol: symbols.search, role: 'search' }).children(
        stack('Search')
      )
    );
  },
});
