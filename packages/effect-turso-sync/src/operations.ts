import { Effect, Exit, Fiber, Redacted, Scope, Semaphore } from 'effect';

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
          // Turso's native sync promises cannot be cancelled, so an interrupted operation
          // must settle before the permit is released.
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
    ...(authToken !== void 0
      ? {
          authToken: async () => runPromise(Effect.map(authToken, Redacted.value), { signal }),
        }
      : {}),
    withSyncOperation,
  };
});
