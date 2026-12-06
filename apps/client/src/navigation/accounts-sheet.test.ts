import { describe, expect, it } from '@effect/vitest';
import { Array, Effect, Option } from 'effect';

import type { AccountsSheet } from '#src/domains/accounts/components/auto-presenter/model.ts';
import { autoPresentAccounts } from '#src/navigation/accounts-sheet.ts';
import { Navigate, Navigator, Operation, current } from '#src/navigation/navigator.ts';
import { AppRoute } from '#src/navigation/routes.ts';

// The model module builds the app runtime, so the test spells its states out.
const Idle = { _tag: 'Idle' } satisfies AccountsSheet;
const Onboarding = { _tag: 'Onboarding' } satisfies AccountsSheet;
const MustPickAccount = { _tag: 'MustPickAccount' } satisfies AccountsSheet;
const InvalidSession = { _tag: 'InvalidSession' } satisfies AccountsSheet;

const layer = Navigator.layerTest({ initialUrl: Option.none() });

const navigate = (operation: Operation) => Navigate.make({ operation }).effect;

/** Runs `autoPresentAccounts` against the Navigator and presents, as the root's `update` does. */
const step = Effect.fnUntraced(function* ({
  sheet,
  presented,
}: Omit<Parameters<typeof autoPresentAccounts>[0], 'navigation'>) {
  const navigation = yield* current;
  const decision = autoPresentAccounts({ sheet, navigation, presented });
  if (decision.present) {
    yield* navigate(Operation.cases.Present.make({ sheet: 'Accounts' }));
  }
  return decision;
});

const accountsShown = Effect.map(current, (navigation) =>
  Array.some(navigation.sheets, (shown) => shown.sheet === 'Accounts')
);

describe('autoPresentAccounts', () => {
  it.effect(
    'presents accounts whenever an account must be picked and it is not shown',
    Effect.fnUntraced(function* () {
      const first = yield* step({ sheet: MustPickAccount, presented: Option.none() });
      const shown = yield* accountsShown;
      expect(first).toEqual({ presented: Option.some('MustPickAccount'), present: true });
      expect(shown).toBe(true);

      const again = yield* step({ sheet: MustPickAccount, presented: first.presented });
      expect(again.present).toBe(false);

      // A deep link to a tab dismissed it: it comes back.
      yield* navigate(Operation.cases.Push.make({ route: AppRoute.Shows() }));
      const escaped = yield* step({ sheet: MustPickAccount, presented: again.presented });
      const back = yield* accountsShown;
      expect(escaped.present).toBe(true);
      expect(back).toBe(true);

      const idle = yield* step({ sheet: Idle, presented: escaped.presented });
      expect(idle).toEqual({ presented: Option.none(), present: false });
    }, Effect.provide(layer))
  );

  it.effect(
    'presents an invalid session once per occurrence',
    Effect.fnUntraced(function* () {
      const first = yield* step({ sheet: InvalidSession, presented: Option.none() });
      expect(first.present).toBe(true);

      // The user dismissed it: it stays dismissed while the session is still invalid.
      yield* navigate(Operation.cases.DismissAll.make({}));
      const dismissed = yield* step({ sheet: InvalidSession, presented: first.presented });
      expect(dismissed.present).toBe(false);

      // A new occurrence presents it again.
      const idle = yield* step({ sheet: Idle, presented: dismissed.presented });
      const next = yield* step({ sheet: InvalidSession, presented: idle.presented });
      expect(next.present).toBe(true);
    }, Effect.provide(layer))
  );

  it.effect(
    'waits while account entry is on top, and presents once it is dismissed',
    Effect.fnUntraced(function* () {
      const onboarding = yield* step({ sheet: Onboarding, presented: Option.none() });
      expect(onboarding.present).toBe(false);

      yield* navigate(Operation.cases.Present.make({ sheet: 'AccountEntry' }));
      const entry = yield* step({ sheet: MustPickAccount, presented: Option.none() });
      expect(entry).toEqual({ presented: Option.none(), present: false });

      yield* navigate(Operation.cases.Dismiss.make({ sheet: 'AccountEntry' }));
      const dismissed = yield* step({ sheet: MustPickAccount, presented: entry.presented });
      const shown = yield* accountsShown;
      expect(dismissed.present).toBe(true);
      expect(shown).toBe(true);
    }, Effect.provide(layer))
  );
});
