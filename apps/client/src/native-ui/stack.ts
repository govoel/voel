import { Array, Option, Schema } from 'effect';
import { useState } from 'react';

import type { Snapshot } from '#src/native-ui/host.ts';

class Pop extends Schema.Struct({ from: Schema.String, index: Schema.Int }) {}

// Retain the last native view of a popped screen until its exit animation disposes it.
// Effect has already unmounted it, so its old event callbacks cannot dispatch.
export const useStack = (tree: Extract<Snapshot, { tag: 'stack' }>) => {
  const screens = Array.filter(tree.children, (child) => child.tag === 'screen');
  const [state, setState] = useState({ current: tree.children, retained: screens });
  let { retained } = state;
  if (state.current !== tree.children) {
    const entries = new Map(
      Array.map(state.retained, (screen) => [screen.entryId, screen] as const)
    );
    for (const screen of screens) {
      entries.set(screen.entryId, screen);
    }
    retained = [...entries.values()];
    setState({ current: tree.children, retained });
  }

  return {
    screens,
    retained,
    disposed: (entryId: string) => {
      if (Array.some(screens, (screen) => String(screen.entryId) === entryId)) {
        return;
      }
      setState((previous) => ({
        ...previous,
        retained: Array.filter(previous.retained, (screen) => String(screen.entryId) !== entryId),
      }));
    },
    popIndex: (input: unknown) => {
      const decoded = Schema.decodeUnknownOption(Pop)(input);
      if (Option.isNone(decoded)) {
        return void 0;
      }
      const event = decoded.value;
      if (event.from !== String(screens.at(-1)?.entryId)) {
        return void 0;
      }
      if (event.index < 0 || event.index >= screens.length - 1) {
        return void 0;
      }
      return event.index;
    },
  };
};
