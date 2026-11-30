import { Array, Option } from 'effect';

/**
 * The entries left once native dismissed `id` and the `count - 1` entries below
 * it, as react-navigation's `pop` with a source. iOS's back-button menu pops
 * several at once and reports them as one dismissal of the top screen. The root
 * entry always stays.
 */
export const afterDismissal = <E extends { readonly id: string }>(
  entries: Array.NonEmptyReadonlyArray<E>,
  dismissal: { readonly id: string; readonly count: number }
): Array.NonEmptyReadonlyArray<E> =>
  Option.match(
    Array.findFirstIndex(entries, (entry) => entry.id === dismissal.id),
    {
      // Already gone: state got there first.
      onNone: () => entries,
      onSome: (index) => [
        Array.headNonEmpty(entries),
        ...entries.slice(1, Math.max(index - dismissal.count + 1, 1)),
      ],
    }
  );
