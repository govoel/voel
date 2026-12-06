import { describe, expect, it } from '@effect/vitest';
import { Array, Effect, Option } from 'effect';

import { Navigate, Navigator, Operation, current } from '#src/navigation/navigator.ts';
import {
  drawnSheets,
  drawnTab,
  follow,
  presenceOf,
  screenLeft,
  sheetLeft,
} from '#src/navigation/presence.ts';
import { AppRoute } from '#src/navigation/routes.ts';

const { Dismiss, Pop, Push, Replace } = Operation.cases;

const navigate = (operation: Operation) => Navigate.make({ operation }).effect;

const layer = Navigator.layerTest({ initialUrl: Option.none() });

/** A drawn stack as `Tag` for a shown screen and `Tag (leaving)` for a leaving one. */
const tags = (screens: ReadonlyArray<{ readonly route: AppRoute; readonly leaving: boolean }>) =>
  Array.map(screens, ({ route, leaving }) => (leaving ? `${route._tag} (leaving)` : route._tag));

/** Follows the Navigator through `operations`, from the state before them. */
const through = Effect.fnUntraced(function* (operations: ReadonlyArray<Operation>) {
  const start = yield* current;
  let presence = presenceOf(start);
  for (const operation of operations) {
    yield* navigate(operation);
    presence = follow({ presence, navigation: yield* current });
  }
  return presence;
});

describe('presence', () => {
  it.effect(
    'keeps a popped screen in its place, leaving, until it has left',
    Effect.fnUntraced(function* () {
      const presence = yield* through([
        Push.make({ route: AppRoute.Shows() }),
        Push.make({ route: AppRoute.Profile() }),
        Dismiss.make({ sheet: 'Accounts' }),
      ]);
      expect(tags(drawnTab({ presence, tab: 'Shows' }))).toEqual(['Shows']);
      expect(tags(drawnSheets(presence)[0]?.screens ?? [])).toEqual(['Accounts', 'Profile']);
      expect(drawnSheets(presence)[0]?.presented).toBe(false);

      const leaving = Option.getOrThrow(Array.head(presence.leavingSheets));
      const left = sheetLeft({ presence, key: leaving.key });
      expect(drawnSheets(left)).toEqual([]);
    }, Effect.provide(layer))
  );

  it.effect(
    'draws a replaced top screen below the new one until it has left',
    Effect.fnUntraced(function* () {
      const presence = yield* through([
        Push.make({ route: AppRoute.Profile() }),
        Push.make({ route: AppRoute.Settings() }),
        Replace.make({ route: AppRoute.ServerUsers() }),
        Pop.make({}),
      ]);
      const [sheet] = drawnSheets(presence);
      expect(sheet?.presented).toBe(true);
      expect(tags(sheet?.screens ?? [])).toEqual([
        'Accounts',
        'Profile',
        'Settings (leaving)',
        'ServerUsers (leaving)',
      ]);

      const settings = Option.getOrThrow(
        Array.findFirst(presence.leavingScreens, ({ screen }) => screen.route._tag === 'Settings')
      ).screen.key;
      const left = screenLeft({ presence, key: settings });
      expect(tags(drawnSheets(left)[0]?.screens ?? [])).toEqual([
        'Accounts',
        'Profile',
        'ServerUsers (leaving)',
      ]);
    }, Effect.provide(layer))
  );

  it.effect(
    'tells a sheet presented again from the one still leaving',
    Effect.fnUntraced(function* () {
      const presence = yield* through([
        Push.make({ route: AppRoute.SignIn() }),
        Dismiss.make({ sheet: 'AccountEntry' }),
        Push.make({ route: AppRoute.SignIn() }),
      ]);
      expect(
        Array.map(drawnSheets(presence), ({ sheet, presented }) => [sheet, presented])
      ).toEqual([
        ['AccountEntry', false],
        ['AccountEntry', true],
      ]);
    }, Effect.provide(layer))
  );
});
