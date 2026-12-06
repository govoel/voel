import { Array, Order, Result, Schema } from 'effect';

import { Navigation, PresentedSheet, Screen, ScreenKey } from '#src/navigation/navigator.ts';
import type { Stack } from '#src/navigation/navigator.ts';
import { Tab } from '#src/navigation/routes.ts';

/** The stack a leaving screen was in: a tab's, or the stack of the sheet presented with `key`. */
const Owner = Schema.TaggedUnion({ Tab: { tab: Tab }, Sheet: { key: ScreenKey } });
type Owner = typeof Owner.Type;

class LeavingScreen extends Schema.Struct({ owner: Owner, screen: Screen }) {}

/**
 * What the native containers draw: the navigation, and the screens and sheets it removed that native
 * still animates out. Fabric unmounts a removed view's children at once, so a screen or sheet stays
 * mounted, marked leaving, until native reports its exit transition ended.
 */
export class Presence extends Schema.Struct({
  navigation: Navigation,
  leavingScreens: Schema.Array(LeavingScreen),
  leavingSheets: Schema.Array(PresentedSheet),
}) {}

export const presenceOf = (navigation: typeof Navigation.Type): typeof Presence.Type => ({
  navigation,
  leavingScreens: [],
  leavingSheets: [],
});

const removed = ({ owner, before, after }: { owner: Owner; before: Stack; after: Stack }) => {
  const kept = new Set(Array.map(after, (screen) => screen.key));
  return Array.filterMap(before, (screen) =>
    kept.has(screen.key) ? Result.failVoid : Result.succeed({ owner, screen })
  );
};

/** Moves to `navigation`, keeping the screens and sheets it removed as leaving. */
export const follow = ({
  presence,
  navigation,
}: {
  presence: typeof Presence.Type;
  navigation: typeof Navigation.Type;
}): typeof Presence.Type => {
  const before = presence.navigation;
  const sheets = new Map(Array.map(navigation.sheets, (sheet) => [sheet.key, sheet] as const));
  const fromTabs = Array.flatMap(Tab.literals, (tab) =>
    removed({
      owner: Owner.cases.Tab.make({ tab }),
      before: before.tabs[tab],
      after: navigation.tabs[tab],
    })
  );
  const fromSheets = Array.flatMap(before.sheets, (sheet) => {
    const after = sheets.get(sheet.key);
    return after === void 0
      ? []
      : removed({
          owner: Owner.cases.Sheet.make({ key: sheet.key }),
          before: sheet.stack,
          after: after.stack,
        });
  });
  return {
    navigation,
    leavingScreens: [...presence.leavingScreens, ...fromTabs, ...fromSheets],
    leavingSheets: [
      ...presence.leavingSheets,
      ...Array.filter(before.sheets, (sheet) => !sheets.has(sheet.key)),
    ],
  };
};

/** Drops a screen whose exit transition ended. */
export const screenLeft = ({
  presence,
  key,
}: {
  presence: typeof Presence.Type;
  key: ScreenKey;
}): typeof Presence.Type => ({
  ...presence,
  leavingScreens: Array.filter(presence.leavingScreens, ({ screen }) => screen.key !== key),
});

/** Drops a sheet whose dismissal ended, with the screens leaving it. */
export const sheetLeft = ({
  presence,
  key,
}: {
  presence: typeof Presence.Type;
  key: ScreenKey;
}): typeof Presence.Type => ({
  ...presence,
  leavingSheets: Array.filter(presence.leavingSheets, (sheet) => sheet.key !== key),
  leavingScreens: Array.filter(
    presence.leavingScreens,
    ({ owner }) => owner._tag !== 'Sheet' || owner.key !== key
  ),
});

const byKey = Order.mapInput(Order.Number, (entry: { readonly key: ScreenKey }) => entry.key);

/**
 * A stack's screens as native draws them, bottom first: its screens and the ones leaving it. A
 * screen is pushed with a key above every key in its stack, so key order is stack order and a
 * leaving screen keeps its place.
 */
const drawn = ({
  stack,
  owner,
  presence,
}: {
  stack: Stack;
  owner: Owner;
  presence: typeof Presence.Type;
}) =>
  Array.sort(
    [
      ...Array.map(stack, (screen) => ({ ...screen, leaving: false })),
      ...Array.filterMap(presence.leavingScreens, (leaving) =>
        Owner.match(leaving.owner, {
          Tab: ({ tab }) => owner._tag === 'Tab' && owner.tab === tab,
          Sheet: ({ key }) => owner._tag === 'Sheet' && owner.key === key,
        })
          ? Result.succeed({ ...leaving.screen, leaving: true })
          : Result.failVoid
      ),
    ],
    byKey
  );

export const drawnTab = ({ presence, tab }: { presence: typeof Presence.Type; tab: Tab }) =>
  drawn({ stack: presence.navigation.tabs[tab], owner: Owner.cases.Tab.make({ tab }), presence });

/** The sheets as native draws them, in the order they were presented, each with its stack. */
export const drawnSheets = (presence: typeof Presence.Type) =>
  Array.map(
    Array.sort(
      [
        ...Array.map(presence.navigation.sheets, (sheet) => ({ ...sheet, presented: true })),
        ...Array.map(presence.leavingSheets, (sheet) => ({ ...sheet, presented: false })),
      ],
      byKey
    ),
    (sheet) => ({
      ...sheet,
      screens: drawn({
        stack: sheet.stack,
        owner: Owner.cases.Sheet.make({ key: sheet.key }),
        presence,
      }),
    })
  );
