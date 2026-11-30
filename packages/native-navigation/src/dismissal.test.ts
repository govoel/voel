import { describe, expect, it } from '@effect/vitest';
import type { Array } from 'effect';

import { afterDismissal } from '#src/dismissal.ts';

const entries: Array.NonEmptyReadonlyArray<{ readonly id: string }> = [
  { id: 'root' },
  { id: 'a' },
  { id: 'b' },
  { id: 'c' },
];

describe('afterDismissal', () => {
  it('drops the dismissed top entry', () => {
    expect(afterDismissal(entries, { id: 'c', count: 1 })).toStrictEqual([
      { id: 'root' },
      { id: 'a' },
      { id: 'b' },
    ]);
  });

  it('drops the entries a multi-pop dismissed with it', () => {
    expect(afterDismissal(entries, { id: 'c', count: 2 })).toStrictEqual([
      { id: 'root' },
      { id: 'a' },
    ]);
  });

  it('drops the entries above a dismissed entry', () => {
    expect(afterDismissal(entries, { id: 'a', count: 1 })).toStrictEqual([{ id: 'root' }]);
  });

  it('keeps the root entry', () => {
    expect(afterDismissal(entries, { id: 'c', count: 10 })).toStrictEqual([{ id: 'root' }]);
  });

  it('ignores an entry state already removed', () => {
    expect(afterDismissal(entries, { id: 'gone', count: 1 })).toBe(entries);
  });
});
