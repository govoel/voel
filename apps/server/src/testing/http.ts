import { Array, Effect, Option, Predicate, String, pipe } from 'effect';
import { Headers as EffectHeaders } from 'effect/http';
import { HttpApiMiddleware } from 'effect/http-api';
import { TestConsole } from 'effect/testing';

import { AuthServerClient } from '@repo/auth-api/server.ts';
import { AuthMiddleware } from '@repo/spec-api/domains/auth/http.ts';

export const makeAuthedClient = Effect.fnUntraced(function* (user: {
  readonly username: string;
  readonly role: 'admin' | 'user' | 'under18';
  readonly email?: string;
  readonly name?: string;
}) {
  const auth = yield* AuthServerClient;
  const { adapter, test } = yield* auth.$context;

  const savedUser = test.createUser({
    role: user.role,
    username: user.username,
    email: user.email ?? `${user.username}@test.localhost`,
    name: user.name ?? `Test User: ${user.username}`,
  });

  yield* Effect.promise(async () =>
    adapter.create({ model: 'user', data: savedUser, forceAllowId: true })
  );

  yield* Effect.addFinalizer(() => Effect.promise(async () => test.deleteUser(savedUser.id)));

  const { token } = yield* Effect.promise(async () => test.login({ userId: savedUser.id }));
  const headers = EffectHeaders.fromInput({ authorization: `Bearer ${token}` });

  return {
    headers,
    layer: HttpApiMiddleware.layerClient(AuthMiddleware, ({ next, request }) =>
      next({ ...request, headers: EffectHeaders.merge(request.headers, headers) })
    ),
  };
});

const matchSetupCode = String.match(/Setup code for creating the first Voel admin: (?<code>\d+)/u);

export const setupCodes = Effect.map(TestConsole.logLines, (lines) =>
  pipe(
    Array.filter(lines, Predicate.isString),
    Array.map((line) => Option.flatMap(matchSetupCode(line), Array.get(1))),
    Array.getSomes
  )
);

export const setupCode = Effect.map(setupCodes, (codes) => Option.getOrThrow(Array.last(codes)));
