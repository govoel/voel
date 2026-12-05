import { Array, Effect, Layer } from 'effect';
import { Renderer, Router, RouterStack } from 'effect/ui';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { HomeRoute, HomeStack } from '#src/native-ui/home.ts';
import { makeHost } from '#src/native-ui/host.ts';
import { NativeTree, ScreenHost } from '#src/native-ui/views';

const mountedHome = (host: ReturnType<typeof makeHost>) =>
  Effect.andThen(Renderer.mount(HomeStack, RouterStack.props(HomeRoute), host.root), Effect.never);

export const NativeHome = () => {
  // oxlint-disable-next-line react/hook-use-state -- lazy, per-mount host identity; it is never replaced
  const [host] = useState(makeHost);
  const { trees, blocked } = useSyncExternalStore(host.subscribe, host.getSnapshot);

  useEffect(() => {
    // These services belong to this mounted Home tab, not a global navigator.
    const layer = Layer.mergeAll(
      host.layer,
      Router.make({
        routes: HomeRoute,
        history: Router.memoryHistory('/'),
        restore: false,
        onBlocked: host.setBlocked,
      })
    );
    const fiber = Effect.runFork(
      mountedHome(host).pipe(
        // oxlint-disable-next-line effecttsgo/strict-effect-provide -- React mount is the native UI application boundary
        Effect.provide(layer),
        Effect.scoped
      )
    );
    return () => {
      fiber.interruptUnsafe();
    };
  }, [host]);

  return (
    <ScreenHost>
      {Array.map(trees, (tree) => (
        <NativeTree key={tree.node.id} tree={tree} dispatch={host.dispatch} blocked={blocked} />
      ))}
    </ScreenHost>
  );
};
