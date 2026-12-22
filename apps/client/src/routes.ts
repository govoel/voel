import { Schema } from 'effect';
import { Route } from 'effect/ui';

import { BookId, MovieId, ShowId } from './domain/ids.ts';

export const AppRoute = Route.union({
  Home: Route.make('/'),
  Books: Route.make('/books'),
  Book: Route.make('/books/:bookId', { params: { bookId: BookId } }),
  Shows: Route.make('/shows'),
  Show: Route.make('/shows/:showId', { params: { showId: ShowId } }),
  Season: Route.make('/shows/:showId/seasons/:season', {
    params: { showId: ShowId, season: Schema.Int },
  }),
  Movies: Route.make('/movies'),
  Movie: Route.make('/movies/:movieId', { params: { movieId: MovieId } }),
  Search: Route.make('/search'),
  Account: Route.make('/account'),
  Profile: Route.make('/account/profile'),
  Servers: Route.make('/account/servers'),
  Settings: Route.make('/account/settings'),
});
export type AppRoute = typeof AppRoute.Type;
