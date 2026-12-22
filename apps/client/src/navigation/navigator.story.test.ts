import { describe, expect, it } from '@effect/vitest';
import { Array, Effect } from 'effect';
import { Story } from 'effect/ui/testing';

import { MovieId } from '#domain/ids';
import { AppRoute } from '#routes';

import * as Navigation from './navigation.ts';
import { Move } from './navigation.ts';
import { Navigator, NavigatorMessage } from './navigator.ts';
import * as Stacks from './stacks.ts';

const start = Effect.fnUntraced(function* (
  areaRoot: 'staysUnderPushed' | 'closesWhenCovered' = 'staysUnderPushed'
) {
  const s = yield* Story.make(Navigator, { initialLink: null, areaRoot });
  return {
    follow: (url: string) => s.send(NavigatorMessage.ReceivedUrl({ url })),
    tap: (tab: Navigation.TabName) => s.send(NavigatorMessage.TappedTab({ tab })),
    back: () => s.send(NavigatorMessage.PressedBack()),
    request: (move: Move) => s.send(NavigatorMessage.RequestedMove({ move })),
    handlesBack: () => s.subscriptions.includes('@effect/ui-native/kit/BackHandler'),
    top: () => Stacks.top(Navigation.shown(s.model)).id,
    urlsBottomToTop: () =>
      Array.map(Stacks.screens(Navigation.shown(s.model)), ({ route }) => AppRoute.print(route)),
  };
});

describe('Navigator', () => {
  it.effect(
    'keeps a tab’s screens while another is shown, and tapping it again goes to its root',
    Effect.fnUntraced(function* () {
      const app = yield* start();
      app.follow('voel://books/dune');
      app.tap('Home');
      expect(app.urlsBottomToTop()).toEqual(['/']);
      app.tap('Books');
      expect(app.urlsBottomToTop()).toEqual(['/books', '/books/dune']);
      app.tap('Books');
      expect(app.urlsBottomToTop()).toEqual(['/books']);
    })
  );

  it.effect(
    'goes back down the stack, then Home, then leaves the app',
    Effect.fnUntraced(function* () {
      const app = yield* start();
      app.follow('voel://books/dune');
      app.back();
      expect(app.urlsBottomToTop()).toEqual(['/books']);
      app.back();
      expect(app.urlsBottomToTop()).toEqual(['/']);
      expect(app.handlesBack()).toBe(false);
    })
  );

  it.effect(
    'opens a title over the page it was opened from, and only once',
    Effect.fnUntraced(function* () {
      const app = yield* start();
      const route = AppRoute.Movie({ params: { movieId: MovieId.make('heat') } });
      const from = app.top();
      app.request(Move.Open({ from, route }));
      app.request(Move.Open({ from, route }));
      expect(app.urlsBottomToTop()).toEqual(['/', '/movies/heat']);
    })
  );

  it.effect(
    'closes the account area for a link outside it, and ignores a link it doesn’t know',
    Effect.fnUntraced(function* () {
      const app = yield* start();
      app.follow('voel://account/settings');
      expect(app.urlsBottomToTop()).toEqual(['/account', '/account/settings']);
      app.follow('voel://nowhere');
      expect(app.urlsBottomToTop()).toEqual(['/account', '/account/settings']);
      app.follow('voel://shows/lost');
      expect(app.urlsBottomToTop()).toEqual(['/shows', '/shows/lost']);
    })
  );

  it.effect(
    'goes back from an account screen to the account root, or past it where it gave way',
    Effect.fnUntraced(function* () {
      const sheet = yield* start();
      sheet.follow('voel://account/settings');
      sheet.back();
      expect(sheet.urlsBottomToTop()).toEqual(['/account']);

      const bottomSheet = yield* start('closesWhenCovered');
      bottomSheet.follow('voel://account/settings');
      bottomSheet.back();
      expect(bottomSheet.urlsBottomToTop()).toEqual(['/']);
    })
  );

  it.effect(
    'ignores native reporting a screen that is already gone',
    Effect.fnUntraced(function* () {
      const app = yield* start();
      app.follow('voel://books/dune');
      const dune = app.top();
      app.back();
      app.follow('voel://books/emma');
      app.request(Move.Close({ screen: dune }));
      expect(app.urlsBottomToTop()).toEqual(['/books', '/books/emma']);
    })
  );
});
