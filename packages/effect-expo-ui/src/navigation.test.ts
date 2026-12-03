import { Schema } from 'effect';
import { describe, expect, it } from 'vitest';

import {
  EntryId,
  NavigationSnapshot,
  followNativeSnapshot,
  makeNavigation,
  navigationState,
  popScreen,
  popTo,
  pushScreen,
} from './navigation.ts';

const Route = { Page: (entry: { id: typeof EntryId.Type; title: string }) => entry };

describe('native-first navigation', () => {
  const root = Route.Page({ id: EntryId.make('home'), title: 'Home' });
  const first = Route.Page({ id: EntryId.make('first'), title: 'First' });
  const second = Route.Page({ id: EntryId.make('second'), title: 'Second' });
  const fresh = Route.Page({ id: EntryId.make('fresh'), title: 'Fresh' });
  const initial = makeNavigation({ root });
  const twoDeep = pushScreen({
    navigation: pushScreen({ navigation: initial, screen: first }),
    screen: second,
  });

  it('retains a programmatically popped screen until native finishes its exit', () => {
    const popped = popScreen({ navigation: twoDeep });
    expect(popped.path).toEqual([root, first]);
    expect(popped.rendered).toEqual([root, first, second]);
    expect(
      followNativeSnapshot({
        navigation: popped,
        snapshot: { path: [root.id, first.id], removed: [second.id], exited: [second.id] },
      }).rendered
    ).toEqual([root, first]);
  });

  it('observes a native pop without issuing another command', () => {
    const observed = followNativeSnapshot({
      navigation: twoDeep,
      snapshot: { path: [root.id, first.id], removed: [second.id], exited: [] },
    });
    expect(observed.path).toEqual([root, first]);
    expect(observed.rendered).toEqual([root, first, second]);
    expect(observed.revision).toBe(twoDeep.revision);
  });

  it('preserves coalesced consecutive Back and ignores older snapshots', () => {
    const snapshot = {
      path: [root.id],
      removed: [second.id, first.id],
      exited: [first.id, second.id],
    } as const;
    const result = followNativeSnapshot({ navigation: twoDeep, snapshot });
    expect(result.path).toEqual([root]);
    expect(result.rendered).toEqual([root]);
    expect(followNativeSnapshot({ navigation: result, snapshot })).toEqual(result);
    const newer = pushScreen({ navigation: popScreen({ navigation: twoDeep }), screen: fresh });
    const reconciled = followNativeSnapshot({ navigation: newer, snapshot });
    expect(reconciled.path).toEqual([root, fresh]);
    expect(reconciled.rendered).toEqual([root, fresh]);
    expect(reconciled.revision).toBe(newer.revision);
  });

  it('keeps active entries on a stale exit report', () => {
    expect(
      followNativeSnapshot({
        navigation: twoDeep,
        snapshot: { path: [root.id], removed: [root.id], exited: [root.id, first.id, second.id] },
      }).rendered
    ).toEqual(twoDeep.rendered);
  });

  it('dismisses to an ancestor without releasing its departing descendants early', () => {
    const result = popTo({ navigation: twoDeep, id: root.id });
    expect(result.path).toEqual([root]);
    expect(result.rendered).toEqual(twoDeep.rendered);
    expect(result.revision).toBe(twoDeep.revision + 1);
    expect(popTo({ navigation: result, id: root.id })).toBe(result);
  });

  it('a reset root identifies a new stack and rejects the old instance snapshots', () => {
    const replacement = makeNavigation({ root: fresh });
    expect(
      followNativeSnapshot({
        navigation: replacement,
        snapshot: { path: [root.id], removed: [fresh.id], exited: [fresh.id] },
      })
    ).toBe(replacement);
  });
});

describe('stack construction', () => {
  class Entry extends Schema.Struct({ id: EntryId, title: Schema.String }) {}
  const State = navigationState(Entry);
  it('keeps duplicate pushes idempotent while the entry is retained', () => {
    const root = { id: EntryId.make('root'), title: 'Root' };
    const navigation = makeNavigation({ root });
    expect(pushScreen({ navigation, screen: root })).toBe(navigation);
    expect(Schema.is(State)(navigation)).toBe(true);
  });
  it('validates the state at the model boundary, not in a view render', () => {
    const root = { id: EntryId.make('root'), title: 'Root' };
    const other = { id: EntryId.make('other'), title: 'Other' };
    const valid = Schema.is(State);
    expect(valid({ path: [root, other], rendered: [root], revision: 0 })).toBe(false);
    expect(valid({ path: [root, root], rendered: [root], revision: 0 })).toBe(false);
    expect(valid({ path: [root], rendered: [other, root], revision: 0 })).toBe(false);
  });
  it('rejects malformed native retirement relationships', () => {
    const valid = Schema.is(NavigationSnapshot);
    expect(valid({ path: ['root'], removed: [], exited: ['never-removed'] })).toBe(false);
    expect(valid({ path: ['root'], removed: ['root'], exited: [] })).toBe(false);
    expect(valid({ path: ['root', 'root'], removed: [], exited: [] })).toBe(false);
  });
});
