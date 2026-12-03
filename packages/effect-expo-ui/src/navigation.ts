import { Array, Option, Schema } from 'effect';

export const EntryId = Schema.NonEmptyString.pipe(
  Schema.brand('@repo/effect-expo-ui/navigation/EntryId')
);
export class NavigationSnapshot extends Schema.Struct({
  path: Schema.NonEmptyArray(EntryId).check(Schema.isUnique()),
  removed: Schema.Array(EntryId).check(Schema.isUnique()),
  exited: Schema.Array(EntryId).check(Schema.isUnique()),
}).check(
  Schema.makeFilter(({ path, removed, exited }) => {
    const retired = new Set(removed);
    if (Array.some(path, (id) => retired.has(id))) {
      return 'Current path contains a removed entry';
    }
    if (Array.some(exited, (id) => !retired.has(id))) {
      return 'Exited entries must be removed first';
    }
    return true;
  })
) {}

// The app supplies its route schema; this package owns the linear stack protocol.
export const navigationState = <Entry extends Schema.Schema<{ readonly id: typeof EntryId.Type }>>(
  entry: Entry
) =>
  class extends Schema.Struct({
    path: Schema.NonEmptyArray(entry),
    rendered: Schema.NonEmptyArray(entry),
    revision: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  }).check(
    Schema.makeFilter(({ path, rendered }) => {
      const requested = new Set(Array.map(path, ({ id }) => id));
      const retained = new Set(Array.map(rendered, ({ id }) => id));
      return (
        (requested.size === path.length &&
          retained.size === rendered.length &&
          path[0].id === rendered[0].id &&
          Array.every(path, ({ id }) => retained.has(id))) ||
        'Expected unique entries, a shared root, and rendered coverage of the path'
      );
    })
  ) {};

interface Navigation<Entry extends { readonly id: typeof EntryId.Type }> {
  readonly path: Array.NonEmptyReadonlyArray<Entry>;
  readonly rendered: Array.NonEmptyReadonlyArray<Entry>;
  readonly revision: number;
}

export const makeNavigation = <Entry extends { readonly id: typeof EntryId.Type }>({
  root,
}: {
  root: Entry;
}) => ({
  path: [root] satisfies Array.NonEmptyReadonlyArray<Entry>,
  rendered: [root] satisfies Array.NonEmptyReadonlyArray<Entry>,
  revision: 0,
});

export const pushScreen = <Entry extends { readonly id: typeof EntryId.Type }>({
  navigation,
  screen,
}: {
  navigation: Navigation<Entry>;
  screen: Entry;
}) => {
  // Entry IDs identify mounted occurrences, not reusable entities such as show:123.
  if (Array.some(navigation.rendered, ({ id }) => id === screen.id)) {
    return navigation;
  }
  const path = [...navigation.path, screen] satisfies Array.NonEmptyReadonlyArray<Entry>;
  return {
    path,
    rendered: [...navigation.rendered, screen] satisfies Array.NonEmptyReadonlyArray<Entry>,
    revision: navigation.revision + 1,
  };
};

export const popTo = <Entry extends { readonly id: typeof EntryId.Type }>({
  navigation,
  id,
}: {
  navigation: Navigation<Entry>;
  id: typeof EntryId.Type;
}) => {
  const index = Option.getOrElse(
    Array.findFirstIndex(navigation.path, (entry) => entry.id === id),
    () => -1
  );
  if (index === -1 || index === navigation.path.length - 1) {
    return navigation;
  }
  return {
    ...navigation,
    path: [
      navigation.path[0],
      ...navigation.path.slice(1, index + 1),
    ] satisfies Array.NonEmptyReadonlyArray<Entry>,
    revision: navigation.revision + 1,
  };
};

export const popScreen = <Entry extends { readonly id: typeof EntryId.Type }>({
  navigation,
}: {
  navigation: Navigation<Entry>;
}) => {
  if (navigation.path.length === 1) {
    return navigation;
  }
  return {
    ...navigation,
    path: [
      navigation.path[0],
      ...navigation.path.slice(1, -1),
    ] satisfies Array.NonEmptyReadonlyArray<Entry>,
    revision: navigation.revision + 1,
  };
};

export const followNativeSnapshot = <Entry extends { readonly id: typeof EntryId.Type }>({
  navigation,
  snapshot,
}: {
  navigation: Navigation<Entry>;
  snapshot: typeof NavigationSnapshot.Type;
}) => {
  const [root] = navigation.path;
  if (snapshot.path[0] !== root.id) {
    return navigation;
  }
  const removed = new Set(snapshot.removed);
  const exited = new Set(snapshot.exited);
  const path = [
    root,
    ...Array.filter(navigation.path.slice(1), ({ id }) => !removed.has(id)),
  ] satisfies Array.NonEmptyReadonlyArray<Entry>;
  const current = new Set(Array.map(path, ({ id }) => id));
  return {
    ...navigation,
    path,
    rendered: [
      root,
      ...Array.filter(navigation.rendered.slice(1), ({ id }) => current.has(id) || !exited.has(id)),
    ] satisfies Array.NonEmptyReadonlyArray<Entry>,
  };
};
