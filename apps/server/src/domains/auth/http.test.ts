import { BunHttpServer } from '@effect/platform-bun';
import { expect, it } from '@effect/vitest';
import { Array, DateTime, Duration, Effect, Fiber, Layer, Option, Redacted } from 'effect';
import { Digest } from 'effect/crypto';
import { Headers, HttpRouter, HttpServerRequest } from 'effect/http';
import {
  HttpApi,
  HttpApiBuilder,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSchema,
  HttpApiTest,
} from 'effect/http-api';
import { Reactivity } from 'effect/reactivity';
import { Assert, TestClock } from 'effect/testing';

import { Api } from '@repo/spec-api';
import { AttemptLimitMiddleware, AuthMiddleware } from '@repo/spec-api/domains/auth/http.ts';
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
import { setupCode, setupCodes } from '#src/testing/http.ts';

const serverLayer = AuthHandlersLayerNoDeps.pipe(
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

const testLayer = serverLayer.pipe(Layer.provide(ApiConfig.layerTest()));

const makeClient = (authorization = '') =>
  HttpApiTest.groups(Api, ['server', 'auth', 'users']).pipe(
    Effect.provide(
      HttpApiMiddleware.layerClient(AuthMiddleware, ({ next, request }) =>
        next({ ...request, headers: Headers.set(request.headers, 'authorization', authorization) })
      )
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
  const admin = yield* makeClient(`Bearer ${Redacted.value(token)}`);

  return { guest, admin, user, token };
});

it.effect(
  'identifies the server and closes setup after creating the admin',
  Effect.fnUntraced(function* () {
    const guest = yield* makeClient();
    const info = yield* guest.server.info();
    expect(info).toMatchObject({ server: 'voel', protocol: 1, needsSetup: true });

    const { admin, user } = yield* setupAdmin;
    expect(user).toMatchObject({ username: 'admin', name: 'Admin', role: 'admin' });
    const session = yield* admin.auth.getSession();
    expect(session.user).toEqual(user);

    const updated = yield* guest.server.info();
    expect(updated).toEqual({ ...info, needsSetup: false });

    const closed = yield* guest.auth
      .signUp({
        payload: {
          ...adminInput,
          username: User.fields.username.make('other'),
          setupCode: yield* setupCode,
        },
      })
      .pipe(Effect.flip);

    Assert.hasTag(closed, 'SignUpClosedError');
  }, Effect.provide(testLayer))
);

it.effect(
  'rejects a wrong setup code without creating a user',
  Effect.fnUntraced(function* () {
    const guest = yield* makeClient();

    const failure = yield* guest.auth
      .signUp({ payload: { ...adminInput, setupCode: '0000000000' } })
      .pipe(Effect.flip);

    Assert.hasTag(failure, 'InvalidSetupCodeError');
    const { needsSetup } = yield* guest.server.info();
    expect(needsSetup).toBe(true);
  }, Effect.provide(testLayer))
);

it.effect(
  'keeps the server ID across restarts, rotates the setup code and stops printing it after setup',
  Effect.fnUntraced(function* () {
    const first = yield* Effect.gen(function* () {
      const guest = yield* makeClient();
      const info = yield* guest.server.info();
      const code = yield* setupCode;

      return { info, code };
    }).pipe(Effect.provide(serverLayer, { local: true }));

    yield* Effect.gen(function* () {
      const guest = yield* makeClient();

      const expired = yield* guest.auth
        .signUp({ payload: { ...adminInput, setupCode: first.code } })
        .pipe(Effect.flip);

      Assert.hasTag(expired, 'InvalidSetupCodeError');
      yield* setupAdmin;
    }).pipe(Effect.provide(serverLayer, { local: true }));

    yield* Effect.gen(function* () {
      const guest = yield* makeClient();
      const info = yield* guest.server.info();
      expect(info).toEqual({ ...first.info, needsSetup: false });

      const printed = yield* setupCodes;
      expect(printed).toHaveLength(2);
    }).pipe(Effect.provide(serverLayer, { local: true }));
  }, Effect.provide(ApiConfig.layerTest()))
);

it.effect(
  'only lets one of several simultaneous first sign-ups through',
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

    expect(created).toMatchObject([{ user: { role: 'admin' } }]);
    expect(rejected).toMatchObject([{ _tag: 'SignUpClosedError' }, { _tag: 'SignUpClosedError' }]);
  }, Effect.provide(testLayer))
);

it.effect(
  'signs in with any username casing and rejects unknown users like wrong passwords',
  Effect.fnUntraced(function* () {
    const { guest, user } = yield* setupAdmin;

    const signedIn = yield* guest.auth.signIn({
      payload: { ...adminInput, username: 'ADMIN' },
    });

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
  'stores neither passwords nor session tokens',
  Effect.fnUntraced(
    function* () {
      const { token } = yield* setupAdmin;
      const sql = yield* AuthDatabase;

      const [row] = yield* sql`
        select
          u."passwordHash",
          s."tokenHash"
        from
          "user" as u
          inner join "session" as s on s."userId" = u.id
      `.values;

      expect(Redacted.value(token)).toMatch(/^[\w-]{43}$/u);
      expect(row?.[0]).toMatch(/^\$argon2id\$/u);

      const digest = yield* Digest.Digest;

      const tokenHash = yield* digest.digestHex(
        Digest.sha256,
        new TextEncoder().encode(Redacted.value(token))
      );

      expect(row?.[1]).toBe(tokenHash);
    },
    Effect.provide([testLayer, Digest.layerWebCrypto])
  )
);

it.effect(
  'keeps sessions apart and rejects a signed out one at once',
  Effect.fnUntraced(function* () {
    const { admin, guest } = yield* setupAdmin;
    const reader = yield* admin.users.create({ payload: readerInput });
    const { token } = yield* guest.auth.signIn({ payload: readerInput });
    const readerClient = yield* makeClient(`Bearer ${Redacted.value(token)}`);
    const { token: otherToken } = yield* guest.auth.signIn({ payload: readerInput });
    const otherDevice = yield* makeClient(`Bearer ${Redacted.value(otherToken)}`);
    const session = yield* readerClient.auth.getSession();
    expect(session.user).toEqual(reader);

    yield* readerClient.auth.signOut();

    for (const client of [readerClient, guest]) {
      const failure = yield* client.auth.getSession().pipe(Effect.flip);
      Assert.hasTag(failure, 'UnauthorizedError');
    }

    const other = yield* otherDevice.auth.getSession();
    expect(other.user).toEqual(reader);
  }, Effect.provide(testLayer))
);

it.effect(
  'keeps a used session alive and expires unused ones after 90 days',
  Effect.fnUntraced(function* () {
    const { admin, guest } = yield* setupAdmin;
    const { token } = yield* guest.auth.signIn({ payload: adminInput });
    const unused = yield* makeClient(`Bearer ${Redacted.value(token)}`);

    for (const gap of ['2 days', '89 days', '89 days'] as const) {
      yield* TestClock.adjust(gap);
      yield* admin.auth.getSession();
    }

    const expiredUnused = yield* unused.auth.getSession().pipe(Effect.flip);
    Assert.hasTag(expiredUnused, 'UnauthorizedError');

    yield* TestClock.adjust('90 days');
    const expired = yield* admin.auth.getSession().pipe(Effect.flip);
    Assert.hasTag(expired, 'UnauthorizedError');
  }, Effect.provide(testLayer))
);

it.effect(
  'doesn’t extend a session again within an hour',
  Effect.fnUntraced(function* () {
    const { admin } = yield* setupAdmin;

    yield* TestClock.adjust('30 minutes');
    yield* admin.auth.getSession();

    yield* TestClock.adjust('129570 minutes');
    const expired = yield* admin.auth.getSession().pipe(Effect.flip);
    Assert.hasTag(expired, 'UnauthorizedError');
  }, Effect.provide(testLayer))
);

it.effect(
  'lets admins manage users and applies a role change to existing sessions',
  Effect.fnUntraced(function* () {
    const { admin, guest, user } = yield* setupAdmin;
    const reader = yield* admin.users.create({ payload: readerInput });
    const { token } = yield* guest.auth.signIn({ payload: readerInput });
    const readerClient = yield* makeClient(`Bearer ${Redacted.value(token)}`);

    const forbidden = yield* Effect.all(
      [
        Effect.flip(readerClient.users.list({ query: firstPage })),
        Effect.flip(readerClient.users.create({ payload: readerInput })),
        Effect.flip(
          readerClient.users.update({
            params: reader,
            payload: { ...reader, role: User.fields.role.make('admin') },
          })
        ),
      ],
      { concurrency: 1 }
    );

    for (const failure of forbidden) {
      Assert.hasTag(failure, 'ForbiddenError');
    }

    const promoted = {
      username: User.fields.username.make('librarian'),
      name: User.fields.name.make('Librarian'),
      role: User.fields.role.make('admin'),
    };

    const updated = yield* admin.users.update({ params: reader, payload: promoted });
    expect(updated).toEqual({ ...promoted, id: reader.id });

    const users = yield* readerClient.users.list({ query: firstPage });
    expect(users.items).toEqual([user, updated]);
  }, Effect.provide(testLayer))
);

it.effect(
  'rejects taken usernames and unknown users',
  Effect.fnUntraced(function* () {
    const { admin, user } = yield* setupAdmin;
    const reader = yield* admin.users.create({ payload: readerInput });
    const username = User.fields.username.make('Admin');

    const created = yield* admin.users
      .create({ payload: { ...readerInput, username } })
      .pipe(Effect.flip);

    Assert.hasTag(created, 'UsernameConflictError');

    const renamed = yield* admin.users
      .update({ params: reader, payload: { ...reader, username } })
      .pipe(Effect.flip);

    Assert.hasTag(renamed, 'UsernameConflictError');

    const id = User.fields.id.make('00000000-0000-4000-8000-000000000000');
    const missing = yield* admin.users.update({ params: { id }, payload: user }).pipe(Effect.flip);
    Assert.hasTag(missing, 'UserNotFoundError');

    const users = yield* admin.users.list({ query: firstPage });
    expect(Array.map(users.items, (saved) => saved.username)).toEqual(['admin', 'reader']);
  }, Effect.provide(testLayer))
);

it.effect(
  'keeps at least one admin',
  Effect.fnUntraced(function* () {
    const { admin, user } = yield* setupAdmin;

    const failure = yield* admin.users
      .update({ params: user, payload: { ...user, role: User.fields.role.make('user') } })
      .pipe(Effect.flip);

    Assert.hasTag(failure, 'LastAdminError');
    const session = yield* admin.auth.getSession();
    expect(session.user).toEqual(user);
  }, Effect.provide(testLayer))
);

it.effect(
  'changes a password and signs out the user’s other devices',
  Effect.fnUntraced(function* () {
    const { admin, guest } = yield* setupAdmin;
    const { token } = yield* guest.auth.signIn({ payload: adminInput });
    const otherDevice = yield* makeClient(`Bearer ${Redacted.value(token)}`);
    const newPassword = Redacted.make('changed-password');

    const wrong = yield* admin.auth
      .changePassword({ payload: { currentPassword: newPassword, newPassword } })
      .pipe(Effect.flip);

    Assert.hasTag(wrong, 'InvalidCredentialsError');
    yield* otherDevice.auth.getSession();

    yield* admin.auth.changePassword({
      payload: { currentPassword: adminInput.password, newPassword },
    });

    yield* admin.auth.getSession();
    const signedOut = yield* otherDevice.auth.getSession().pipe(Effect.flip);
    Assert.hasTag(signedOut, 'UnauthorizedError');

    const old = yield* guest.auth.signIn({ payload: adminInput }).pipe(Effect.flip);
    Assert.hasTag(old, 'InvalidCredentialsError');
    yield* guest.auth.signIn({ payload: { ...adminInput, password: newPassword } });
  }, Effect.provide(testLayer))
);

it.effect(
  'checks the signed-in user’s own password after their old username is reused',
  Effect.fnUntraced(function* () {
    const { admin, guest } = yield* setupAdmin;
    const auth = yield* AuthService;
    const reader = yield* admin.users.create({ payload: readerInput });
    const { token } = yield* guest.auth.signIn({ payload: readerInput });
    const session = yield* auth.authenticate(token);
    const username = User.fields.username.make('renamed');
    yield* admin.users.update({ params: reader, payload: { ...reader, username } });

    const currentPassword = Redacted.make('other-password');
    yield* admin.users.create({ payload: { ...readerInput, password: currentPassword } });

    const failure = yield* auth
      .changePassword({ session, currentPassword, newPassword: currentPassword })
      .pipe(Effect.flip);

    Assert.hasTag(failure, 'InvalidCredentialsError');
  }, Effect.provide(testLayer))
);

it.effect(
  'lets admins reset a password, which signs out that user only',
  Effect.fnUntraced(function* () {
    const { admin, guest, user } = yield* setupAdmin;
    const reader = yield* admin.users.create({ payload: readerInput });
    const { token } = yield* guest.auth.signIn({ payload: readerInput });
    const readerClient = yield* makeClient(`Bearer ${Redacted.value(token)}`);
    const payload = { password: Redacted.make('reset-password') };

    const forbidden = yield* readerClient.users
      .resetPassword({ params: reader, payload })
      .pipe(Effect.flip);

    Assert.hasTag(forbidden, 'ForbiddenError');

    yield* admin.users.resetPassword({ params: reader, payload });
    const signedOut = yield* readerClient.auth.getSession().pipe(Effect.flip);
    Assert.hasTag(signedOut, 'UnauthorizedError');
    yield* admin.auth.getSession();
    yield* guest.auth.signIn({ payload: { ...readerInput, ...payload } });

    const id = User.fields.id.make('00000000-0000-4000-8000-000000000000');
    const missing = yield* admin.users.resetPassword({ params: { id }, payload }).pipe(Effect.flip);

    Assert.hasTag(missing, 'UserNotFoundError');

    yield* admin.users.resetPassword({ params: user, payload });
    const self = yield* admin.auth.getSession().pipe(Effect.flip);
    Assert.hasTag(self, 'UnauthorizedError');
  }, Effect.provide(testLayer))
);

it.effect(
  'rejects a sign-in when the password changes while it is being checked',
  Effect.fnUntraced(function* () {
    const { guest } = yield* setupAdmin;
    const sql = yield* AuthDatabase;

    const signIn = yield* guest.auth
      .signIn({ payload: adminInput })
      .pipe(Effect.flip, Effect.forkChild({ startImmediately: true }));

    yield* sql`
      update "user"
      set
        "passwordHash" = 'changed'
    `;

    const failure = yield* Fiber.join(signIn);
    Assert.hasTag(failure, 'InvalidCredentialsError');
  }, Effect.provide(testLayer))
);

it.effect(
  'deletes a user with their sessions, but never the last admin',
  Effect.fnUntraced(function* () {
    const { admin, guest, user } = yield* setupAdmin;
    const reader = yield* admin.users.create({ payload: readerInput });
    const { token } = yield* guest.auth.signIn({ payload: readerInput });
    const readerClient = yield* makeClient(`Bearer ${Redacted.value(token)}`);
    const forbidden = yield* readerClient.users.delete({ params: user }).pipe(Effect.flip);
    Assert.hasTag(forbidden, 'ForbiddenError');

    yield* admin.users.delete({ params: reader });
    const signedOut = yield* readerClient.auth.getSession().pipe(Effect.flip);
    Assert.hasTag(signedOut, 'UnauthorizedError');
    const gone = yield* guest.auth.signIn({ payload: readerInput }).pipe(Effect.flip);
    Assert.hasTag(gone, 'InvalidCredentialsError');

    const lastAdmin = yield* admin.users.delete({ params: user }).pipe(Effect.flip);
    Assert.hasTag(lastAdmin, 'LastAdminError');
    const users = yield* admin.users.list({ query: firstPage });
    expect(users.items).toEqual([user]);

    const sql = yield* AuthDatabase;

    const sessions = yield* sql`
      select
        "userId"
      from
        "session"
    `;

    expect(sessions).toEqual([{ userId: user.id }]);
  }, Effect.provide(testLayer))
);

it.effect(
  'limits attempts on every endpoint that checks a password or setup code',
  Effect.fnUntraced(function* () {
    const { admin, guest } = yield* setupAdmin;
    const wrong = { ...adminInput, password: Redacted.make('wrong-password') };

    yield* Effect.replicateEffect(Effect.flip(guest.auth.signIn({ payload: wrong })), 9, {
      discard: true,
    });

    const [signIn, signUp, changePassword] = yield* Effect.all(
      [
        Effect.flip(guest.auth.signIn({ payload: adminInput })),
        Effect.flip(guest.auth.signUp({ payload: { ...adminInput, setupCode: '' } })),
        Effect.flip(
          admin.auth.changePassword({
            payload: { currentPassword: adminInput.password, newPassword: adminInput.password },
          })
        ),
      ],
      { concurrency: 1 }
    );

    Assert.hasTag(signIn, 'TooManyAttemptsError');
    expect(Duration.toSeconds(signIn.retryAfter)).toBe(60);
    Assert.hasTag(signUp, 'TooManyAttemptsError');
    Assert.hasTag(changePassword, 'TooManyAttemptsError');
    yield* admin.auth.getSession();

    yield* TestClock.adjust('1 minute');
    yield* guest.auth.signIn({ payload: adminInput });
  }, Effect.provide(testLayer))
);

it.effect(
  'lists and revokes your own devices, newest first',
  Effect.fnUntraced(function* () {
    const { admin, guest, user } = yield* setupAdmin;
    const reader = yield* admin.users.create({ payload: readerInput });
    const { token } = yield* guest.auth.signIn({ payload: readerInput });
    const phone = yield* makeClient(`Bearer ${Redacted.value(token)}`);
    yield* TestClock.adjust('2 hours');

    const { token: tabletToken } = yield* guest.auth.signIn({
      payload: { ...readerInput, deviceName: Device.fields.name.make('Reader tablet') },
    });

    const tablet = yield* makeClient(`Bearer ${Redacted.value(tabletToken)}`);

    const first = yield* tablet.auth.listDevices({ query: { ...firstPage, limit: 1 } });
    expect(Array.map(first.items, ({ name }) => name)).toEqual(['Reader tablet']);

    const last = yield* tablet.auth.listDevices({
      query: { cursor: first.nextCursor, limit: 1 },
    });

    Assert.isNone(last.nextCursor);
    const session = yield* phone.auth.getSession();
    const all = yield* phone.auth.listDevices({ query: firstPage });

    expect(
      Array.map(last.items, ({ id, name, createdAt, lastUsedAt }) => ({
        id,
        name,
        usedFor: DateTime.distance(createdAt, lastUsedAt),
      }))
    ).toEqual([{ id: session.id, name: 'Reader phone', usedFor: Duration.zero }]);

    expect(
      Array.map(all.items, ({ name, createdAt, lastUsedAt }) => ({
        name,
        usedFor: DateTime.distance(createdAt, lastUsedAt),
      }))
    ).toEqual([
      { name: 'Reader tablet', usedFor: Duration.zero },
      { name: 'Reader phone', usedFor: Duration.hours(2) },
    ]);

    const own = yield* admin.auth.getSession();
    yield* tablet.auth.revokeDevice({ params: own });
    yield* admin.auth.getSession();

    yield* tablet.auth.revokeDevice({ params: session });
    const revoked = yield* phone.auth.getSession().pipe(Effect.flip);
    Assert.hasTag(revoked, 'UnauthorizedError');

    const forbidden = yield* Effect.all(
      [
        Effect.flip(tablet.users.listDevices({ params: user, query: firstPage })),
        Effect.flip(tablet.users.revokeDevice({ params: { id: reader.id, deviceId: session.id } })),
      ],
      { concurrency: 1 }
    );

    for (const failure of forbidden) {
      Assert.hasTag(failure, 'ForbiddenError');
    }
  }, Effect.provide(testLayer))
);

it.effect(
  'lets admins list and revoke any user’s devices',
  Effect.fnUntraced(function* () {
    const { admin, guest } = yield* setupAdmin;
    const reader = yield* admin.users.create({ payload: readerInput });
    const { token } = yield* guest.auth.signIn({ payload: readerInput });
    const readerClient = yield* makeClient(`Bearer ${Redacted.value(token)}`);

    const { items } = yield* admin.users.listDevices({ params: reader, query: firstPage });
    expect(Array.map(items, ({ name }) => name)).toEqual(['Reader phone']);

    yield* Effect.forEach(
      items,
      ({ id }) => admin.users.revokeDevice({ params: { id: reader.id, deviceId: id } }),
      { concurrency: 1 }
    );

    const revoked = yield* readerClient.auth.getSession().pipe(Effect.flip);
    Assert.hasTag(revoked, 'UnauthorizedError');
    const remaining = yield* admin.users.listDevices({ params: reader, query: firstPage });
    expect(remaining.items).toEqual([]);
  }, Effect.provide(testLayer))
);

it.effect(
  'leaves expired devices out of the list',
  Effect.fnUntraced(function* () {
    const { admin, guest } = yield* setupAdmin;
    yield* guest.auth.signIn({ payload: adminInput });
    yield* TestClock.adjust('89 days');
    yield* admin.auth.getSession();
    yield* TestClock.adjust('1 day');

    const { items } = yield* admin.auth.listDevices({ query: firstPage });
    const session = yield* admin.auth.getSession();
    expect(Array.map(items, ({ id }) => id)).toEqual([session.id]);
  }, Effect.provide(testLayer))
);

it.effect(
  'pages through users',
  Effect.fnUntraced(function* () {
    const { admin, user } = yield* setupAdmin;
    const reader = yield* admin.users.create({ payload: readerInput });
    const first = yield* admin.users.list({ query: { ...firstPage, limit: 1 } });
    expect(first.items).toEqual([user]);

    const last = yield* admin.users.list({ query: { cursor: first.nextCursor, limit: 1 } });
    expect(last.items).toEqual([reader]);
    Assert.isNone(last.nextCursor);
  }, Effect.provide(testLayer))
);

const LimitedApi = HttpApi.make('LimitedApi').add(
  HttpApiGroup.make('limited').add(
    HttpApiEndpoint.get('attempt', '/', { success: HttpApiSchema.NoContent }).middleware(
      AttemptLimitMiddleware
    )
  )
);

const limitedRoutesLayer = HttpApiBuilder.layer(LimitedApi).pipe(
  Layer.provide(
    HttpApiBuilder.group(LimitedApi, 'limited', (handlers) =>
      handlers.handle('attempt', () => Effect.void)
    )
  ),
  Layer.provide(AttemptLimitMiddlewareLayerNoDeps),
  Layer.provide(ApiConfig.layerTest({ TRUSTED_PROXIES: '::1/128, 172.18.0.0/16' }))
);

const sendAttempts = Effect.fnUntraced(function* (
  clients: ReadonlyArray<{ readonly peer: string; readonly forwardedFor?: string }>
) {
  const app = yield* HttpRouter.toHttpEffect(limitedRoutesLayer);

  return yield* Effect.forEach(
    Array.flatMap(clients, (client) => Array.replicate(client, 6)),
    ({ peer, forwardedFor = '' }) =>
      app.pipe(
        Effect.map(({ status }) => status),
        Effect.provideService(
          HttpServerRequest.HttpServerRequest,
          HttpServerRequest.fromWeb(
            new Request('http://localhost/', { headers: { 'x-forwarded-for': forwardedFor } })
          ).modify({ remoteAddress: Option.some(peer) })
        )
      ),
    { concurrency: 1 }
  );
});

it.effect.each([
  ['separate clients', [{ peer: '10.0.0.1' }, { peer: '10.0.0.2' }], 12],
  [
    'separate clients behind a trusted proxy',
    [
      { peer: '172.18.0.2', forwardedFor: '198.51.100.1' },
      { peer: '172.18.0.2', forwardedFor: '198.51.100.2' },
    ],
    12,
  ],
  [
    'one client sending made-up addresses through a trusted proxy',
    [
      { peer: '172.18.0.2', forwardedFor: '1.1.1.1, 198.51.100.1' },
      { peer: '172.18.0.2', forwardedFor: '2.2.2.2, 198.51.100.1' },
    ],
    10,
  ],
  [
    'one client sending made-up addresses directly',
    [
      { peer: '198.51.100.1', forwardedFor: '1.1.1.1' },
      { peer: '198.51.100.1', forwardedFor: '2.2.2.2' },
    ],
    10,
  ],
] as const)(
  'limits attempts per client: %s',
  Effect.fnUntraced(function* ([, clients, expected]) {
    const statuses = yield* sendAttempts(clients);
    expect(Array.filter(statuses, (status) => status === 204)).toHaveLength(expected);
    expect(Array.filter(statuses, (status) => status === 429)).toHaveLength(12 - expected);
  }, Effect.provide(BunHttpServer.layerHttpServices))
);
