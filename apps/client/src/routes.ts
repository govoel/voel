import { NativeRouter } from '@effect/ui-native';
import { Option } from 'effect';
import { Route } from 'effect/ui';

export const AppRoute = Route.union({
  Home: Route.make('/'),
  Books: Route.make('/books'),
  Shows: Route.make('/shows'),
  Movies: Route.make('/movies'),
  Search: Route.make('/search'),
  Account: Route.make('/account'),
  Profile: Route.make('/account/profile'),
  Servers: Route.make('/account/servers'),
  Settings: Route.make('/account/settings'),
});

export const TabPageRoute = AppRoute.subset([]);

export const AccountPageRoute = AppRoute.subset(['Profile', 'Servers', 'Settings']);

export const linkedRoute = (url: string) =>
  Option.flatMap(NativeRouter.pathOf(['voel://'], url), AppRoute.parse);
