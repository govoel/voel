import { Effect, Predicate } from 'effect';
import { Headers as EffectHeaders } from 'effect/http';
import { HttpApiMiddleware } from 'effect/http-api';

import { AuthServerClient } from '@repo/auth-api/server.ts';
import type { TestHelpers } from '@repo/auth-api/server.ts';
import { AuthMiddleware } from '@repo/spec-api/domains/auth/http.ts';

import { AuthDatabase } from '#src/domains/auth/database/index.ts';

const isTestHelpers = (value: unknown): value is TestHelpers =>
  Predicate.hasProperty(value, 'createUser') &&
  Predicate.hasProperty(value, 'saveUser') &&
  Predicate.hasProperty(value, 'deleteUser') &&
  Predicate.hasProperty(value, 'getAuthHeaders');

export const makeAuthedClient = Effect.fnUntraced(function* (user: {
  readonly username: string;
  readonly role: 'admin' | 'user' | 'under18';
  readonly email?: string;
  readonly name?: string;
}) {
  const auth = yield* AuthServerClient;
  const database = yield* AuthDatabase;
  const context = yield* auth.$context;

  if (!('test' in context) || !isTestHelpers(context.test)) {
    return yield* Effect.die(new Error('Auth test helpers are unavailable'));
  }

  const { test } = context;

  const savedUser = yield* Effect.promise(async () =>
    test.saveUser(
      test.createUser({
        role: user.role,
        username: user.username,
        email: user.email ?? `${user.username}@test.localhost`,
        name: user.name ?? `Test User: ${user.username}`,
      })
    )
  );

  yield* Effect.sync(() => {
    database.prepare('update "user" set "role" = ? where "id" = ?').run([user.role, savedUser.id]);
  });

  yield* Effect.addFinalizer(() => Effect.promise(async () => test.deleteUser(savedUser.id)));

  const headers = yield* Effect.promise(async () =>
    test.getAuthHeaders({ userId: savedUser.id })
  ).pipe(Effect.map(EffectHeaders.fromInput));

  return {
    headers,
    layer: HttpApiMiddleware.layerClient(AuthMiddleware, ({ next, request }) =>
      next({ ...request, headers: EffectHeaders.merge(request.headers, headers) })
    ),
  };
});
