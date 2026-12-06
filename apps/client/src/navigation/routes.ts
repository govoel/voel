import { Array, Option, Schema, String } from 'effect';
import { Route } from 'effect/ui';

import { AuthDeviceSession, AuthUser } from '@repo/auth-api/shared.ts';
import { Library } from '@repo/spec-api/domains/library/schema.ts';

/** Every screen of the app shell. Each route lives in exactly one container: a tab or a sheet. */
export const AppRoute = Route.union({
  Home: Route.make('/'),
  Shows: Route.make('/shows'),
  Books: Route.make('/books'),
  Movies: Route.make('/movies'),
  Search: Route.make('/search'),
  Accounts: Route.make('/accounts'),
  Profile: Route.make('/accounts/profile'),
  Session: Route.make('/accounts/profile/sessions/:id', {
    params: { id: AuthDeviceSession.fields.id },
  }),
  Settings: Route.make('/accounts/settings'),
  ServerSettings: Route.make('/accounts/server/settings'),
  ServerUsers: Route.make('/accounts/server/users'),
  CreateServerUser: Route.make('/accounts/server/users/create'),
  ServerUser: Route.make('/accounts/server/users/:id', { params: { id: AuthUser.fields.id } }),
  ServerUserSession: Route.make('/accounts/server/users/:id/sessions/:sessionId', {
    params: { id: AuthUser.fields.id, sessionId: AuthDeviceSession.fields.id },
  }),
  ServerLibraries: Route.make('/accounts/server/libraries'),
  CreateServerLibrary: Route.make('/accounts/server/libraries/create'),
  ServerLibrary: Route.make('/accounts/server/libraries/:id', {
    params: { id: Library.fields.id },
  }),
  EditServerLibrary: Route.make('/accounts/server/libraries/:id/edit', {
    params: { id: Library.fields.id },
  }),
  SignIn: Route.make('/sign-in'),
  ServerSetup: Route.make('/server-setup'),
});
export type AppRoute = typeof AppRoute.Type;

/** A tab's name is the tag of its root route. */
export const Tab = Schema.Literals(['Home', 'Shows', 'Books', 'Movies', 'Search']);
export type Tab = typeof Tab.Type;

export const Sheet = Schema.Literals(['Accounts', 'AccountEntry']);
export type Sheet = typeof Sheet.Type;

export const Container = Schema.TaggedUnion({
  Tab: { tab: Tab },
  Sheet: { sheet: Sheet },
});
export type Container = typeof Container.Type;

const inTab = (tab: Tab) => () => Container.cases.Tab.make({ tab });
const inSheet = (sheet: Sheet) => () => Container.cases.Sheet.make({ sheet });

/** The container a route lives in. A tab's root is the route named after the tab. */
export const containerOf = AppRoute.match({
  Home: inTab('Home'),
  Shows: inTab('Shows'),
  Books: inTab('Books'),
  Movies: inTab('Movies'),
  Search: inTab('Search'),
  Accounts: inSheet('Accounts'),
  Profile: inSheet('Accounts'),
  Session: inSheet('Accounts'),
  Settings: inSheet('Accounts'),
  ServerSettings: inSheet('Accounts'),
  ServerUsers: inSheet('Accounts'),
  CreateServerUser: inSheet('Accounts'),
  ServerUser: inSheet('Accounts'),
  ServerUserSession: inSheet('Accounts'),
  ServerLibraries: inSheet('Accounts'),
  CreateServerLibrary: inSheet('Accounts'),
  ServerLibrary: inSheet('Accounts'),
  EditServerLibrary: inSheet('Accounts'),
  SignIn: inSheet('AccountEntry'),
  ServerSetup: inSheet('AccountEntry'),
});

export const tabRoots = {
  Home: AppRoute.Home(),
  Shows: AppRoute.Shows(),
  Books: AppRoute.Books(),
  Movies: AppRoute.Movies(),
  Search: AppRoute.Search(),
} satisfies Record<Tab, AppRoute>;

/** The screen a sheet shows when it is presented. */
export const sheetRoots = {
  Accounts: AppRoute.Accounts(),
  AccountEntry: AppRoute.SignIn(),
} satisfies Record<Sheet, AppRoute>;

/** Account entry has no anchor: sign-in and server setup are each a root of their own. */
const sheetAnchors = {
  Accounts: Option.some(sheetRoots.Accounts),
  AccountEntry: Option.none(),
} satisfies Record<Sheet, Option.Option<AppRoute>>;

/** The route placed under a deep-linked route of a container. */
export const anchorOf = Container.match({
  Tab: ({ tab }): Option.Option<AppRoute> => Option.some(tabRoots[tab]),
  Sheet: ({ sheet }): Option.Option<AppRoute> => sheetAnchors[sheet],
});

export const sameRoute = ({ left, right }: { left: AppRoute; right: AppRoute }) =>
  left._tag === right._tag && AppRoute.print(left) === AppRoute.print(right);

/**
 * The path of a deep link under one of `prefixes`, as `NativeRouter.pathOf` reads it: a prefix
 * such as `https://example.com` doesn't match `https://example.community`.
 */
const pathOf = ({ prefixes, url }: { prefixes: ReadonlyArray<string>; url: string }) =>
  Array.findFirst(prefixes, (prefix) => {
    if (!String.startsWith(prefix)(url)) {
      return Option.none();
    }
    const rest = String.slice(prefix.length)(url);
    const boundary = Option.match(String.charAt(0)(rest), {
      onNone: () => true,
      onSome: (first) => String.includes(first)('/?#'),
    });
    if (!boundary && !String.endsWith('/')(prefix)) {
      return Option.none();
    }
    return Option.some(String.startsWith('/')(rest) ? rest : `/${rest}`);
  });

/** The route a deep link opens, if it is under one of `prefixes` and the routes parse its path. */
export const routeOfUrl = (options: { prefixes: ReadonlyArray<string>; url: string }) =>
  Option.flatMap(pathOf(options), AppRoute.parse);
