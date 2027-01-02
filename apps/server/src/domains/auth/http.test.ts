import { BunHttpServer } from '@effect/platform-bun';
import { expect, it } from '@effect/vitest';
import { Effect, Layer, Redacted } from 'effect';
import { HttpApiMiddleware, HttpApiTest } from 'effect/http-api';
import { Reactivity } from 'effect/reactivity';
import { Assert, TestClock } from 'effect/testing';

import { Api } from '@repo/spec-api';
import { AuthMiddleware } from '@repo/spec-api/domains/auth/http.ts';
import { Device, User } from '@repo/spec-api/domains/auth/schema.ts';

import { ApiConfig } from '#src/config.ts';
import { AuthDatabase } from '#src/domains/auth/database/index.ts';
import {
  AdminMiddlewareLayer,
  AuthHandlersLayerNoDeps,
  AuthMiddlewareLayerNoDeps,
} from '#src/domains/auth/http.ts';
import { AuthRepository } from '#src/domains/auth/repository.ts';
import { AuthService } from '#src/domains/auth/service.ts';
import { TestCryptoLayer, setupCode } from '#src/testing/http.ts';

const serverLayer = AuthHandlersLayerNoDeps.pipe(
  Layer.provideMerge([AuthMiddlewareLayerNoDeps, AdminMiddlewareLayer]),
  Layer.provideMerge(AuthService.layerNoDeps),
  Layer.provide([AuthRepository.layerNoDeps, TestCryptoLayer]),
  Layer.provideMerge(AuthDatabase.layerNoDeps),
  Layer.provide(Reactivity.layer),
  Layer.provideMerge(BunHttpServer.layerHttpServices)
);

const testLayer = serverLayer.pipe(Layer.provide(ApiConfig.layerTest()));

const makeClient = (token = Redacted.make('')) =>
  HttpApiTest.groups(Api, ['server', 'auth']).pipe(
    Effect.provide(
      HttpApiMiddleware.layerClientSecurity(AuthMiddleware, 'bearer', Effect.succeed(token))
    )
  );

const adminInput = {
  username: User.fields.username.make('admin'),
  name: User.fields.name.make('Admin'),
  password: Redacted.make('admin-password'),
  deviceName: Device.fields.name.make('Admin phone'),
};

const readerInput = {
  username: User.fields.username.make('reader'),
  name: User.fields.name.make('Reader'),
  role: User.fields.role.make('under18'),
  password: Redacted.make('reader-password'),
  deviceName: Device.fields.name.make('Reader phone'),
};

const setupAdmin = Effect.gen(function* () {
  const guest = yield* makeClient();
  const code = yield* setupCode;
  const { token, user } = yield* guest.auth.signUp({ payload: { ...adminInput, setupCode: code } });
  const admin = yield* makeClient(token);

  return { guest, admin, user };
});

it.effect(
  'sets up the first admin with the current setup code and keeps the server ID across restarts',
  Effect.fnUntraced(function* () {
    const first = yield* Effect.gen(function* () {
      const guest = yield* makeClient();
      const info = yield* guest.server.info();

      return { info, code: yield* setupCode };
    }).pipe(Effect.provide(serverLayer, { local: true }));

    expect(first.info.needsSetup).toBe(true);

    yield* Effect.gen(function* () {
      const guest = yield* makeClient();

      const oldCode = yield* guest.auth
        .signUp({ payload: { ...adminInput, setupCode: first.code } })
        .pipe(Effect.flip);

      Assert.hasTag(oldCode, 'InvalidSetupCodeError');

      const { user } = yield* setupAdmin;
      expect(user.role).toBe('admin');
      const info = yield* guest.server.info();
      expect(info).toEqual({ ...first.info, needsSetup: false });
    }).pipe(Effect.provide(serverLayer, { local: true }));
  }, Effect.provide(ApiConfig.layerTest()))
);

it.effect(
  'only creates one admin from simultaneous sign-ups',
  Effect.fnUntraced(function* () {
    const guest = yield* makeClient();
    const code = yield* setupCode;

    const [created, rejected] = yield* Effect.partition(
      ['first', 'second', 'third'],
      (username) =>
        guest.auth.signUp({
          payload: {
            ...adminInput,
            username: User.fields.username.make(username),
            setupCode: code,
          },
        }),
      { concurrency: 'unbounded' }
    );

    expect(created).toHaveLength(1);
    expect(rejected).toHaveLength(2);
  }, Effect.provide(testLayer))
);

it.effect(
  'signs in with any username casing and rejects unknown users like wrong passwords',
  Effect.fnUntraced(function* () {
    const { guest, user } = yield* setupAdmin;
    const signedIn = yield* guest.auth.signIn({ payload: { ...adminInput, username: 'ADMIN' } });
    expect(signedIn.user).toEqual(user);

    for (const username of ['admin', 'nobody']) {
      const failure = yield* guest.auth
        .signIn({ payload: { ...adminInput, username, password: Redacted.make('wrong-password') } })
        .pipe(Effect.flip);

      Assert.hasTag(failure, 'InvalidCredentialsError');
    }
  }, Effect.provide(testLayer))
);

it.effect(
  'never stores a password or token that can be read back',
  Effect.fnUntraced(function* () {
    const guest = yield* makeClient();

    const { token } = yield* guest.auth.signUp({
      payload: { ...adminInput, setupCode: yield* setupCode },
    });

    const sql = yield* AuthDatabase;

    const [stored] = yield* sql`
      select
        *
      from
        "user"
        cross join "session"
    `.values;

    expect(stored).toContain('Admin phone');
    expect(stored).not.toContain(Redacted.value(token));
    expect(stored).not.toContain(Redacted.value(adminInput.password));
  }, Effect.provide(testLayer))
);

it.effect(
  'expires a device 90 days after its last use',
  Effect.fnUntraced(function* () {
    const auth = yield* AuthService;
    yield* auth.createUser(readerInput);
    const unused = yield* auth.signIn(readerInput);
    const used = yield* auth.signIn(readerInput);

    yield* TestClock.adjust('2 days');
    yield* auth.authenticate(used.token);
    yield* TestClock.adjust('88 days');

    const expired = yield* auth.authenticate(unused.token).pipe(Effect.flip);
    Assert.hasTag(expired, 'UnauthorizedError');
    yield* auth.authenticate(used.token);
  }, Effect.provide(testLayer))
);
