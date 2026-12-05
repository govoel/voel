import { Array, Effect } from 'effect';
import type { Scope } from 'effect';
import type { Renderer } from 'effect/ui';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { makeHost } from '#src/native-ui/host.ts';
import { NativeTree, ScreenHost } from '#src/native-ui/views';

export const NativeUi = ({
  mount,
}: {
  readonly mount: (options: {
    readonly container: ReturnType<typeof makeHost>['root'];
    readonly onBlocked: ReturnType<typeof makeHost>['setBlocked'];
  }) => Effect.Effect<unknown, never, Renderer.Renderer | Scope.Scope>;
}) => {
  // oxlint-disable-next-line react/hook-use-state -- lazy, per-mount host identity; it is never replaced
  const [host] = useState(makeHost);
  const { trees, blocked } = useSyncExternalStore(host.subscribe, host.getSnapshot);

  useEffect(() => {
    const fiber = Effect.runFork(
      mount({ container: host.root, onBlocked: host.setBlocked }).pipe(
        Effect.andThen(Effect.never),
        // oxlint-disable-next-line effecttsgo/strict-effect-provide -- React mount is the native UI application boundary
        Effect.provide(host.layer),
        Effect.scoped
      )
    );
    return () => {
      fiber.interruptUnsafe();
    };
  }, [host, mount]);

  return (
    <ScreenHost>
      {Array.map(trees, (tree) => (
        <NativeTree key={tree.node.id} tree={tree} dispatch={host.dispatch} blocked={blocked} />
      ))}
    </ScreenHost>
  );
};
