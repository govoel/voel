import { BunCrypto } from '@effect/platform-bun';
import { Array, Effect, Layer, Option, Predicate, Redacted, String, pipe } from 'effect';
import { Kdf, Password } from 'effect/crypto';
import { Headers } from 'effect/http';
import { HttpApiMiddleware } from 'effect/http-api';
import { TestConsole } from 'effect/testing';

import { AuthMiddleware } from '@repo/spec-api/domains/auth/http.ts';
import { CreateUserInput, Device } from '@repo/spec-api/domains/auth/schema.ts';

import { AuthDatabase } from '#src/domains/auth/database/index.ts';
import { AuthService } from '#src/domains/auth/service.ts';

export const FastPasswordLayer = Password.layer({
  algorithm: Kdf.argon2id({ memory: 8, passes: 1, parallelism: 1 }),
}).pipe(Layer.provide(BunCrypto.layer));

export const makeAuthedClient = Effect.fnUntraced(function* (
  input: Pick<typeof CreateUserInput.Encoded, 'username' | 'role'>
) {
  const auth = yield* AuthService;
  const sql = yield* AuthDatabase;

  const user = yield* CreateUserInput.decodeEffect({
    ...input,
    name: `Test User: ${input.username}`,
    password: 'test-password',
  });

  const { id } = yield* auth.createUser(user);

  yield* Effect.addFinalizer(() =>
    sql`
      delete from "user"
      where
        id = ${id}
    `.pipe(Effect.orDie)
  );

  const { token } = yield* auth.signIn({
    ...user,
    deviceName: Device.fields.name.make('Test device'),
  });

  const headers = Headers.fromInput({ authorization: `Bearer ${Redacted.value(token)}` });

  return {
    token,
    headers,
    layer: HttpApiMiddleware.layerClient(AuthMiddleware, ({ next, request }) =>
      next({ ...request, headers: Headers.merge(request.headers, headers) })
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

export const setupCode = Effect.map(setupCodes, (codes) =>
  Redacted.make(Option.getOrThrow(Array.last(codes)))
);
