import { Array, Match, Option, Schema } from 'effect';

import type { AccountsSheet } from '#src/domains/accounts/components/auto-presenter/model.ts';
import type { Navigation } from '#src/navigation/navigator.ts';

/** The accounts-sheet state the root last presented the accounts sheet for. */
export const AutoPresented = Schema.Option(Schema.Literals(['MustPickAccount', 'InvalidSession']));

/**
 * Decides whether the root presents the accounts sheet, as the auto-presenter did:
 *
 * - `MustPickAccount`: whenever it isn't shown, so navigating elsewhere can't escape it.
 * - `InvalidSession`: once per occurrence, so the user can dismiss it.
 * - Never while the account-entry sheet is on top: it is presented once that is dismissed.
 *
 * Call it from the root's `update` whenever the accounts-sheet state or the navigation changes,
 * keep `presented` in the Model, and navigate `Present({ sheet: 'Accounts' })` when `present`.
 */
export const autoPresentAccounts = ({
  sheet,
  navigation,
  presented,
}: {
  sheet: AccountsSheet;
  navigation: typeof Navigation.Type;
  presented: typeof AutoPresented.Type;
}) => {
  const shown = Array.some(navigation.sheets, (open) => open.sheet === 'Accounts');
  const entryOnTop = Option.exists(
    Array.last(navigation.sheets),
    (open) => open.sheet === 'AccountEntry'
  );
  return Match.value(sheet).pipe(
    Match.tag('Idle', 'Onboarding', () => ({ presented: Option.none(), present: false })),
    Match.tag('MustPickAccount', 'InvalidSession', ({ _tag }) => {
      if (entryOnTop) {
        return { presented, present: false };
      }
      if (shown) {
        return { presented: Option.some(_tag), present: false };
      }
      if (_tag === 'InvalidSession' && Option.contains(presented, _tag)) {
        return { presented, present: false };
      }
      return { presented: Option.some(_tag), present: true };
    }),
    Match.exhaustive
  ) satisfies { presented: typeof AutoPresented.Type; present: boolean };
};
