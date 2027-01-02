import { BunHttpServer } from '@effect/platform-bun';
import { expect, it } from '@effect/vitest';
import { Array, Effect, Fiber, Latch, Layer, Option, Redacted } from 'effect';
import { Password } from 'effect/crypto';
import { HttpRouter, HttpServerRequest } from 'effect/http';
import { HttpApi, HttpApiBuilder, HttpApiMiddleware, HttpApiTest } from 'effect/http-api';
import { Reactivity } from 'effect/reactivity';
import { Assert, TestClock } from 'effect/testing';

import { Api } from '@repo/spec-api';
import { AuthApi, AuthMiddleware } from '@repo/spec-api/domains/auth/http.ts';
import { Device, User } from '@repo/spec-api/domains/auth/schema.ts';

import { ApiConfig } from '#src/config.ts';
import { AuthDatabase } from '#src/domains/auth/database/index.ts';
import {
  AdminMiddlewareLayer,
  AttemptLimitMiddlewareLayerNoDeps,
  AuthHandlersLayerNoDeps,
  AuthMiddlewareLayerNoDeps,
} from '#src/domains/auth/http.ts';
import { AuthRepository } from '#src/domains/auth/repository.ts';
import { AuthService } from '#src/domains/auth/service.ts';
import { TestCryptoLayer, setupCode } from '#src/testing/http.ts';

const handlersLayer = AuthHandlersLayerNoDeps.pipe(
  Layer.provideMerge([
    AuthMiddlewareLayerNoDeps,
    AdminMiddlewareLayer,
    AttemptLimitMiddlewareLayerNoDeps,
  ]),
  Layer.provideMerge(AuthService.layerNoDeps),
  Layer.provide(AuthRepository.layerNoDeps),
  Layer.provideMerge(AuthDatabase.layerNoDeps),
  Layer.provide(Reactivity.layer),
  Layer.provideMerge(BunHttpServer.layerHttpServices)
);

const serverLayer = handlersLayer.pipe(Layer.provide(TestCryptoLayer));

const testLayer = serverLayer.pipe(Layer.provide(ApiConfig.layerTest()));

const makeClient = (token = Redacted.make('')) =>
  HttpApiTest.groups(Api, ['server', 'auth', 'users']).pipe(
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

const firstPage = { cursor: Option.none(), limit: 10 };

const setupAdmin = Effect.gen(function* () {
  const guest = yield* makeClient();
  const code = yield* setupCode;
  const { token, user } = yield* guest.auth.signUp({ payload: { ...adminInput, setupCode: code } });
  const admin = yield* makeClient(token);

  return { guest, admin, user };
});

const setupReader = Effect.gen(function* () {
  const { admin, guest, user } = yield* setupAdmin;
  const reader = yield* admin.users.create({ payload: readerInput });
  const { token } = yield* guest.auth.signIn({ payload: readerInput });
  const readerClient = yield* makeClient(token);

  return { guest, admin, adminUser: user, reader, readerClient };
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
    const { id: userId } = yield* auth.createUser(readerInput);
    const unused = yield* auth.signIn(readerInput);
    const used = yield* auth.signIn(readerInput);

    yield* TestClock.adjust('2 days');
    const { id } = yield* auth.authenticate(used.token);
    yield* TestClock.adjust('88 days');

    const expired = yield* auth.authenticate(unused.token).pipe(Effect.flip);
    Assert.hasTag(expired, 'UnauthorizedError');
    yield* auth.authenticate(used.token);

    const { items } = yield* auth.listDevices({ ...firstPage, userId });
    expect(Array.map(items, (device) => device.id)).toEqual([id]);
  }, Effect.provide(testLayer))
);

it.effect(
  'signs out only the device that asked',
  Effect.fnUntraced(function* () {
    const { guest, reader, readerClient } = yield* setupReader;
    const { token } = yield* guest.auth.signIn({ payload: readerInput });
    const tablet = yield* makeClient(token);

    yield* readerClient.auth.signOut();
    const signedOut = yield* readerClient.auth.getSession().pipe(Effect.flip);
    Assert.hasTag(signedOut, 'UnauthorizedError');
    const { user } = yield* tablet.auth.getSession();
    expect(user).toEqual(reader);
  }, Effect.provide(testLayer))
);

it.effect(
  'lists your own devices, newest first, and revokes only those',
  Effect.fnUntraced(function* () {
    const { admin, guest, readerClient } = yield* setupReader;
    yield* TestClock.adjust('2 hours');

    const { token } = yield* guest.auth.signIn({
      payload: { ...readerInput, deviceName: Device.fields.name.make('Reader tablet') },
    });

    const tablet = yield* makeClient(token);
    const first = yield* tablet.auth.listDevices({ query: { ...firstPage, limit: 1 } });
    expect(Array.map(first.items, ({ name }) => name)).toEqual(['Reader tablet']);

    const phone = yield* readerClient.auth.getSession();
    const last = yield* tablet.auth.listDevices({ query: { cursor: first.nextCursor, limit: 1 } });
    expect(last).toMatchObject({ items: [{ id: phone.id, name: 'Reader phone' }] });
    Assert.isNone(last.nextCursor);

    const adminSession = yield* admin.auth.getSession();
    yield* tablet.auth.revokeDevice({ params: adminSession });
    yield* admin.auth.getSession();

    yield* tablet.auth.revokeDevice({ params: phone });
    const revoked = yield* readerClient.auth.getSession().pipe(Effect.flip);
    Assert.hasTag(revoked, 'UnauthorizedError');
  }, Effect.provide(testLayer))
);

it.effect(
  'lets admins list and revoke another user’s devices',
  Effect.fnUntraced(function* () {
    const { admin, reader, readerClient } = yield* setupReader;
    const { id: deviceId } = yield* readerClient.auth.getSession();
    const { items } = yield* admin.users.listDevices({ params: reader, query: firstPage });
    expect(Array.map(items, ({ id }) => id)).toEqual([deviceId]);

    yield* admin.users.revokeDevice({ params: { id: reader.id, deviceId } });
    const revoked = yield* readerClient.auth.getSession().pipe(Effect.flip);
    Assert.hasTag(revoked, 'UnauthorizedError');
  }, Effect.provide(testLayer))
);

it.effect(
  'changes a password and signs out the user’s other devices',
  Effect.fnUntraced(function* () {
    const { admin, guest } = yield* setupAdmin;
    const { token } = yield* guest.auth.signIn({ payload: adminInput });
    const otherDevice = yield* makeClient(token);
    const newPassword = Redacted.make('changed-password');

    const wrong = yield* admin.auth
      .changePassword({ payload: { currentPassword: newPassword, newPassword } })
      .pipe(Effect.flip);

    Assert.hasTag(wrong, 'InvalidCredentialsError');

    yield* admin.auth.changePassword({
      payload: { currentPassword: adminInput.password, newPassword },
    });

    yield* admin.auth.getSession();
    const signedOut = yield* otherDevice.auth.getSession().pipe(Effect.flip);
    Assert.hasTag(signedOut, 'UnauthorizedError');
    const oldPassword = yield* guest.auth.signIn({ payload: adminInput }).pipe(Effect.flip);
    Assert.hasTag(oldPassword, 'InvalidCredentialsError');
    yield* guest.auth.signIn({ payload: { ...adminInput, password: newPassword } });
  }, Effect.provide(testLayer))
);

it.effect(
  'rejects a sign-in that was being checked when the password was reset',
  Effect.fnUntraced(function* () {
    const checked = yield* Latch.make();
    const resume = yield* Latch.make();

    const pausedLayer = handlersLayer.pipe(
      Layer.updateService(Password.Password, (passwords) => ({
        ...passwords,
        verify: (...args) =>
          passwords.verify(...args).pipe(Effect.tap(checked.open), Effect.tap(resume.await)),
      })),
      Layer.provide([TestCryptoLayer, ApiConfig.layerTest()])
    );

    yield* Effect.gen(function* () {
      const { admin, guest, user } = yield* setupAdmin;

      const signIn = yield* guest.auth
        .signIn({ payload: adminInput })
        .pipe(Effect.flip, Effect.forkChild);

      yield* checked.await;

      yield* admin.users.resetPassword({
        params: user,
        payload: { password: Redacted.make('reset-password') },
      });

      yield* resume.open;
      const failure = yield* Fiber.join(signIn);
      Assert.hasTag(failure, 'InvalidCredentialsError');
    }).pipe(Effect.provide(pausedLayer));
  })
);

it.effect(
  'lets admins reset a password, which signs that user out',
  Effect.fnUntraced(function* () {
    const { admin, guest, reader, readerClient } = yield* setupReader;
    const payload = { password: Redacted.make('reset-password') };

    yield* admin.users.resetPassword({ params: reader, payload });
    const signedOut = yield* readerClient.auth.getSession().pipe(Effect.flip);
    Assert.hasTag(signedOut, 'UnauthorizedError');
    yield* guest.auth.signIn({ payload: { ...readerInput, ...payload } });
    yield* admin.auth.getSession();
  }, Effect.provide(testLayer))
);

it.effect(
  'only lets admins manage users, and applies a role change at once',
  Effect.fnUntraced(function* () {
    const { admin, adminUser, reader, readerClient } = yield* setupReader;
    const forbidden = yield* readerClient.users.list({ query: firstPage }).pipe(Effect.flip);
    Assert.hasTag(forbidden, 'ForbiddenError');

    const librarian = {
      username: User.fields.username.make('librarian'),
      name: User.fields.name.make('Librarian'),
      role: User.fields.role.make('admin'),
    };

    yield* admin.users.update({ params: reader, payload: librarian });
    const first = yield* readerClient.users.list({ query: { ...firstPage, limit: 1 } });
    expect(first.items).toEqual([adminUser]);

    const last = yield* readerClient.users.list({ query: { cursor: first.nextCursor, limit: 1 } });
    expect(last.items).toEqual([{ ...librarian, id: reader.id }]);
    Assert.isNone(last.nextCursor);
  }, Effect.provide(testLayer))
);

it.effect(
  'rejects a taken username, whatever its casing',
  Effect.fnUntraced(function* () {
    const { admin, reader } = yield* setupReader;
    const username = User.fields.username.make('Admin');

    const failures = yield* Effect.all(
      [
        Effect.flip(admin.users.create({ payload: { ...readerInput, username } })),
        Effect.flip(admin.users.update({ params: reader, payload: { ...reader, username } })),
      ],
      { concurrency: 1 }
    );

    for (const failure of failures) {
      Assert.hasTag(failure, 'UsernameConflictError');
    }
  }, Effect.provide(testLayer))
);

it.effect(
  'deletes a user and ends their sessions',
  Effect.fnUntraced(function* () {
    const { admin, adminUser, guest, reader, readerClient } = yield* setupReader;
    yield* admin.users.delete({ params: reader });
    const signedOut = yield* readerClient.auth.getSession().pipe(Effect.flip);
    Assert.hasTag(signedOut, 'UnauthorizedError');
    const signIn = yield* guest.auth.signIn({ payload: readerInput }).pipe(Effect.flip);
    Assert.hasTag(signIn, 'InvalidCredentialsError');
    const { items } = yield* admin.users.list({ query: firstPage });
    expect(items).toEqual([adminUser]);
  }, Effect.provide(testLayer))
);

it.effect(
  'never demotes or deletes the last admin',
  Effect.fnUntraced(function* () {
    const { admin, user } = yield* setupAdmin;

    const failures = yield* Effect.all(
      [
        Effect.flip(
          admin.users.update({
            params: user,
            payload: { ...user, role: User.fields.role.make('user') },
          })
        ),
        Effect.flip(admin.users.delete({ params: user })),
      ],
      { concurrency: 1 }
    );

    for (const failure of failures) {
      Assert.hasTag(failure, 'LastAdminError');
    }

    const session = yield* admin.auth.getSession();
    expect(session.user).toEqual(user);
  }, Effect.provide(testLayer))
);

it.effect(
  'limits every endpoint that checks a password or setup code for a minute',
  Effect.fnUntraced(function* () {
    const { admin, guest } = yield* setupAdmin;

    yield* Effect.replicateEffect(guest.auth.signIn({ payload: adminInput }), 9, { discard: true });

    const failures = yield* Effect.all(
      [
        Effect.flip(guest.auth.signIn({ payload: adminInput })),
        Effect.flip(
          guest.auth.signUp({ payload: { ...adminInput, setupCode: Redacted.make('') } })
        ),
        Effect.flip(
          admin.auth.changePassword({
            payload: { currentPassword: adminInput.password, newPassword: adminInput.password },
          })
        ),
      ],
      { concurrency: 1 }
    );

    for (const failure of failures) {
      Assert.hasTag(failure, 'TooManyAttemptsError');
    }

    yield* TestClock.adjust('1 minute');
    yield* guest.auth.signIn({ payload: adminInput });
  }, Effect.provide(testLayer))
);

const limitedRoutesLayer = HttpApiBuilder.layer(HttpApi.make(Api.identifier).add(AuthApi)).pipe(
  Layer.provide(serverLayer),
  Layer.provide(ApiConfig.layerTest({ TRUSTED_PROXIES: '::1/128, 172.18.0.0/16' }))
);

it.effect.each([
  ['limits clients behind a trusted proxy separately', '172.18.0.2', 12],
  ['ignores addresses made up by an untrusted client', '198.51.100.1', 10],
] as const)(
  '%s',
  Effect.fnUntraced(function* ([, peer, expected]) {
    const app = yield* HttpRouter.toHttpEffect(limitedRoutesLayer);

    const statuses = yield* Effect.forEach(
      Array.flatMap(['203.0.113.1', '203.0.113.2'], Array.replicate(6)),
      (forwardedFor) =>
        app.pipe(
          Effect.map(({ status }) => status),
          Effect.provideService(
            HttpServerRequest.HttpServerRequest,
            HttpServerRequest.fromWeb(
              new Request('http://localhost/api/auth/sign-in', {
                method: 'POST',
                headers: { 'content-type': 'application/json', 'x-forwarded-for': forwardedFor },
                body: '{"username":"nobody","password":"wrong","deviceName":"Phone"}',
              })
            ).modify({ remoteAddress: Option.some(peer) })
          )
        ),
      { concurrency: 1 }
    );

    expect(Array.filter(statuses, (status) => status === 401)).toHaveLength(expected);
  }, Effect.provide(BunHttpServer.layerHttpServices))
);
