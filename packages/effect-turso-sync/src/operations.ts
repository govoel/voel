import { Effect, Exit, Fiber, Scope, Semaphore } from 'effect';

import type { TursoSyncClientOptions } from '#src/index.ts';

export const makeSyncOperations = Effect.fnUntraced(function* <R>({
  authToken,
}: {
  authToken: TursoSyncClientOptions<R>['authToken'];
}) {
  const services = yield* Effect.context<R>();
  const runPromise = Effect.runPromiseWith(services);
  const semaphore = yield* Semaphore.make(1);
  let signal = yield* Effect.scoped(Effect.abortSignal);

  const withSyncOperation = <A, E, Services>(operation: Effect.Effect<A, E, Services>) =>
    Effect.uninterruptibleMask((restore) =>
      Effect.scopedWith(
        Effect.fnUntraced(function* (parentScope) {
          const scope = yield* Scope.fork(parentScope);
          signal = yield* Effect.abortSignal.pipe(Scope.provide(scope));
          // Native promises cannot simply be abandoned. Keep the worker alive while
          // interruption aborts credential acquisition, then drain it before unlocking.
          const worker = yield* Effect.forkChild(operation, { uninterruptible: true });

          return yield* restore(Fiber.join(worker)).pipe(
            Effect.onInterrupt(() =>
              Scope.close(scope, Exit.void).pipe(Effect.andThen(Fiber.await(worker)), Effect.asVoid)
            )
          );
        })
      )
    ).pipe(Semaphore.withPermit(semaphore));

  return {
    ...(authToken !== void 0 ? { authToken: async () => runPromise(authToken, { signal }) } : {}),
    withSyncOperation,
  };
});
