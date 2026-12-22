import { Array, Option, Schema } from 'effect';
import { UiSchema } from 'effect/ui';

import { AppRoute } from '#routes';

import * as Stacks from './stacks.ts';
import { ScreenId } from './stacks.ts';

export const TabName = Schema.Literals(['Home', 'Books', 'Shows', 'Movies', 'Search']);
export type TabName = typeof TabName.Type;

export class Navigation extends Schema.Struct({
  tab: TabName,
  tabs: Schema.Struct({
    Home: Stacks.Home.schema,
    Books: Stacks.Books.schema,
    Shows: Stacks.Shows.schema,
    Movies: Stacks.Movies.schema,
    Search: Stacks.Search.schema,
  }),
  area: Schema.NullOr(Stacks.Account.schema),
  nextId: ScreenId,
}) {}
export type NavigationState = typeof Navigation.Type;

export const Move = UiSchema.TaggedEnum({
  SelectTab: { tab: TabName },
  PopToRoot: { tab: TabName },
  Close: { screen: ScreenId },
  Open: { from: ScreenId, route: AppRoute },
  Follow: { route: AppRoute },
});
export type Move = typeof Move.Type;

const allocateIds = ({ nextId }: NavigationState) => ({
  screen: nextId,
  areaRoot: ScreenId.make(nextId + 1),
  nextId: ScreenId.make(nextId + 2),
});

export const start: NavigationState = {
  tab: 'Home',
  tabs: {
    Home: Stacks.Home.start({ id: ScreenId.make(0), route: AppRoute.Home() }),
    Books: Stacks.Books.start({ id: ScreenId.make(1), route: AppRoute.Books() }),
    Shows: Stacks.Shows.start({ id: ScreenId.make(2), route: AppRoute.Shows() }),
    Movies: Stacks.Movies.start({ id: ScreenId.make(3), route: AppRoute.Movies() }),
    Search: Stacks.Search.start({ id: ScreenId.make(4), route: AppRoute.Search() }),
  },
  area: null,
  nextId: ScreenId.make(5),
};

const stacks = ({ tabs, area }: NavigationState) => [
  tabs.Home,
  tabs.Books,
  tabs.Shows,
  tabs.Movies,
  tabs.Search,
  ...(area === null ? [] : [area]),
];

export const shown = ({ area, tabs, tab }: NavigationState) => area ?? tabs[tab];

const follow = (navigation: NavigationState, target: AppRoute): NavigationState => {
  const { tabs } = navigation;
  const { screen: id, areaRoot, nextId } = allocateIds(navigation);
  const inTab = <Tab extends TabName>(
    tab: Tab,
    stack: NavigationState['tabs'][Tab]
  ): NavigationState => ({
    ...navigation,
    tab,
    tabs: { ...tabs, [tab]: stack },
    area: null,
    nextId,
  });
  const area = navigation.area ?? Stacks.Account.start({ id: areaRoot, route: AppRoute.Account() });
  const inArea = (stack: typeof area): NavigationState => ({ ...navigation, area: stack, nextId });

  return AppRoute.match(target, {
    Home: () => inTab('Home', Stacks.toRoot(tabs.Home)),
    Books: () => inTab('Books', Stacks.toRoot(tabs.Books)),
    Book: (route) => inTab('Books', Stacks.Books.push({ stack: tabs.Books, route, id })),
    Shows: () => inTab('Shows', Stacks.toRoot(tabs.Shows)),
    Show: (route) => inTab('Shows', Stacks.Shows.push({ stack: tabs.Shows, route, id })),
    Season: (route) => inTab('Shows', Stacks.Shows.push({ stack: tabs.Shows, route, id })),
    Movies: () => inTab('Movies', Stacks.toRoot(tabs.Movies)),
    Movie: (route) => inTab('Movies', Stacks.Movies.push({ stack: tabs.Movies, route, id })),
    Search: () => inTab('Search', Stacks.toRoot(tabs.Search)),
    Account: () => inArea(Stacks.toRoot(area)),
    Profile: (route) => inArea(Stacks.Account.push({ stack: area, route, id })),
    Servers: (route) => inArea(Stacks.Account.push({ stack: area, route, id })),
    Settings: (route) => inArea(Stacks.Account.push({ stack: area, route, id })),
  });
};

const isOnTop = (navigation: NavigationState, screen: ScreenId) =>
  Array.some(stacks(navigation), (stack) => Stacks.top(stack).id === screen);

const open = (
  navigation: NavigationState,
  { from, route }: { readonly from: ScreenId; readonly route: AppRoute }
): NavigationState => {
  if (!isOnTop(navigation, from)) {
    return navigation;
  }
  const { tabs, area } = navigation;
  const { screen: id, nextId } = allocateIds(navigation);
  const opened = {
    ...navigation,
    tabs: {
      Home: Stacks.Home.pushFrom({ stack: tabs.Home, from, route, id }),
      Books: Stacks.Books.pushFrom({ stack: tabs.Books, from, route, id }),
      Shows: Stacks.Shows.pushFrom({ stack: tabs.Shows, from, route, id }),
      Movies: Stacks.Movies.pushFrom({ stack: tabs.Movies, from, route, id }),
      Search: Stacks.Search.pushFrom({ stack: tabs.Search, from, route, id }),
    },
    area: area === null ? null : Stacks.Account.pushFrom({ stack: area, from, route, id }),
    nextId,
  };
  return Array.some(stacks(opened), (stack) => Stacks.top(stack).id === id)
    ? opened
    : follow(navigation, route);
};

const close = (navigation: NavigationState, screen: ScreenId): NavigationState => {
  const { tabs, area } = navigation;
  return {
    ...navigation,
    tabs: {
      Home: Stacks.close(tabs.Home, screen),
      Books: Stacks.close(tabs.Books, screen),
      Shows: Stacks.close(tabs.Shows, screen),
      Movies: Stacks.close(tabs.Movies, screen),
      Search: Stacks.close(tabs.Search, screen),
    },
    area: area === null || area.root.id === screen ? null : Stacks.close(area, screen),
  };
};

export const move = (navigation: NavigationState, step: Move): NavigationState =>
  Move.match(step, {
    SelectTab: ({ tab }) => ({ ...navigation, tab }),
    PopToRoot: ({ tab }) => ({
      ...navigation,
      tabs: { ...navigation.tabs, [tab]: Stacks.toRoot(navigation.tabs[tab]) },
    }),
    Close: ({ screen }) => close(navigation, screen),
    Open: (opening) => open(navigation, opening),
    Follow: ({ route }) => follow(navigation, route),
  });

export const closeAreaWithFirstPushed = ({ area }: NavigationState, step: Move): Move =>
  area !== null && Move.is('Close')(step) && area.pushed[0]?.id === step.screen
    ? Move.Close({ screen: area.root.id })
    : step;

export const back = (navigation: NavigationState): Option.Option<Move> => {
  const stack = shown(navigation);
  if (stack.pushed.length > 0 || stack === navigation.area) {
    return Option.some(Move.Close({ screen: Stacks.top(stack).id }));
  }
  return navigation.tab === 'Home' ? Option.none() : Option.some(Move.SelectTab({ tab: 'Home' }));
};

export const tap = (navigation: NavigationState, tab: TabName) =>
  tab === navigation.tab ? Move.PopToRoot({ tab }) : Move.SelectTab({ tab });
