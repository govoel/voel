import { BunCrypto } from '@effect/platform-bun';
import { Array, Effect, Layer, Option, Predicate, Redacted, String, pipe } from 'effect';
import { Kdf, Password } from 'effect/crypto';
import { Headers } from 'effect/http';
import { HttpApiMiddleware } from 'effect/http-api';
import { TestConsole } from 'effect/testing';

import { AuthMiddleware } from '@repo/spec-api/domains/auth/http.ts';
import { Device, User } from '@repo/spec-api/domains/auth/schema.ts';

import { AuthDatabase } from '#src/domains/auth/database/index.ts';
import { AuthService } from '#src/domains/auth/service.ts';

export const TestCryptoLayer = Password.layer({
  algorithm: Kdf.argon2id({ memory: 8, passes: 1, parallelism: 1 }),
}).pipe(Layer.provideMerge(BunCrypto.layer));

export const makeAuthedClient = Effect.fnUntraced(function* (input: {
  readonly username: string;
  readonly role: typeof User.fields.role.Encoded;
}) {
  const auth = yield* AuthService;
  const sql = yield* AuthDatabase;
  const password = Redacted.make('test-password');

  const user = yield* auth.createUser({
    username: User.fields.username.make(input.username),
    name: User.fields.name.make(input.username),
    role: User.fields.role.make(input.role),
    password,
  });

  yield* Effect.addFinalizer(() =>
    sql`
      delete from "user"
      where
        id = ${user.id}
    `.pipe(Effect.orDie)
  );

  const { token } = yield* auth.signIn({
    username: user.username,
    password,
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

export const setupCode = Effect.map(TestConsole.logLines, (lines) =>
  pipe(
    Array.filter(lines, Predicate.isString),
    Array.findLast(String.match(/(?<=Setup code for creating the first Voel admin: )\d+/u)),
    Option.flatMap(Array.head),
    Option.getOrThrow,
    Redacted.make
  )
);
