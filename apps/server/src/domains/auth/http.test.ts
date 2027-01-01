import { BunHttpServer } from '@effect/platform-bun';
import { expect, it } from '@effect/vitest';
import { Array, DateTime, Duration, Effect, Layer, Option } from 'effect';
import { HttpBody, HttpClient, HttpClientRequest, HttpRouter } from 'effect/http';
import { HttpApiClient, HttpApiMiddleware } from 'effect/http-api';
import { Reactivity } from 'effect/reactivity';
import { Assert } from 'effect/testing';

import { AuthServerClient } from '@repo/auth-api/server.ts';
import { AuthUser } from '@repo/auth-api/shared.ts';
import { AuthApi, AuthMiddleware } from '@repo/spec-api/domains/auth/http.ts';

import { ApiConfig } from '#src/config.ts';
import { AuthDatabase } from '#src/domains/auth/database/index.ts';
import {
  AdminMiddlewareLayerNoDeps,
  AuthLayerNoDeps,
  AuthMiddlewareLayerNoDeps,
  AuthRoutesLayerNoDeps,
} from '#src/domains/auth/http.ts';
import { setupCode, setupCodes } from '#src/testing/http.ts';

const serverLayer = HttpRouter.serve(AuthRoutesLayerNoDeps, {
  disableLogger: true,
  disableListenLog: true,
}).pipe(
  Layer.provide([AuthMiddlewareLayerNoDeps, AdminMiddlewareLayerNoDeps]),
  Layer.provideMerge(AuthLayerNoDeps),
  Layer.provideMerge(AuthDatabase.layerNoDeps),
  Layer.provide(Reactivity.layer),
  Layer.provideMerge(BunHttpServer.layerTest)
);

const testLayer = serverLayer.pipe(Layer.provide(ApiConfig.layerTest()));

const makeClient = (headers: HttpClientRequest.Options['headers'] = {}) =>
  HttpApiClient.make(AuthApi, {
    transformClient: HttpClient.mapRequest(HttpClientRequest.setHeaders(headers)),
  }).pipe(
    Effect.provide(
      HttpApiMiddleware.layerClient(AuthMiddleware, ({ next, request }) => next(request))
    )
  );

const adminInput = {
  name: 'Admin',
  username: 'admin',
  email: 'admin@example.com',
  password: 'password',
};

const readerInput = {
  name: 'Reader',
  username: 'reader',
  email: 'reader@example.com',
  password: 'reader-password',
  role: AuthUser.fields.role.make('under18'),
};

const setupAdmin = Effect.gen(function* () {
  const guest = yield* makeClient();
  const code = yield* setupCode;
  const { token, user } = yield* guest.auth.signUp({ payload: { ...adminInput, setupCode: code } });
  const headers = { authorization: `Bearer ${token}` };
  const admin = yield* makeClient(headers);

  return { guest, admin, user, token, headers };
});

it.effect(
  'identifies the server and closes setup after creating the admin',
  Effect.fnUntraced(function* () {
    const guest = yield* makeClient();
    const info = yield* guest.server.info();
    expect(info).toMatchObject({ server: 'voel', protocol: 1, needsSetup: true });

    const { user } = yield* setupAdmin;
    expect(user).toMatchObject({ name: 'Admin', email: 'admin@example.com', role: 'admin' });

    const updated = yield* guest.server.info();
    expect(updated).toEqual({ ...info, needsSetup: false });

    const { username, password } = adminInput;
    const signedIn = yield* guest.auth.signIn({ payload: { username, password } });
    expect(signedIn.user).toEqual(user);

    const code = yield* setupCode;

    const closed = yield* guest.auth
      .signUp({
        payload: { ...adminInput, setupCode: code, username: 'other', email: 'other@example.com' },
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
    const auth = yield* AuthServerClient;
    const code = yield* setupCode;

    const [created, rejected] = yield* Effect.partition(
      ['first', 'second', 'third'],
      (username) =>
        auth.signUp({
          input: { ...adminInput, setupCode: code, username, email: `${username}@example.com` },
          userAgent: Option.none(),
        }),
      { concurrency: 'unbounded' }
    );

    expect(created).toMatchObject([{ user: { role: 'admin' } }]);
    expect(rejected).toMatchObject([{ _tag: 'SignUpClosedError' }, { _tag: 'SignUpClosedError' }]);
  }, Effect.provide(testLayer))
);

it.effect(
  'gives the reason when Better Auth refuses a request',
  Effect.fnUntraced(function* () {
    const { admin, guest } = yield* setupAdmin;

    const wrongPassword = yield* guest.auth
      .signIn({ payload: { username: 'admin', password: 'wrong-password' } })
      .pipe(Effect.flip);

    expect(wrongPassword).toMatchObject({
      _tag: 'AuthRequestError',
      code: 'INVALID_USERNAME_OR_PASSWORD',
    });

    yield* admin.users.create({ payload: readerInput });
    const duplicate = yield* admin.users.create({ payload: readerInput }).pipe(Effect.flip);
    expect(duplicate).toMatchObject({
      _tag: 'AuthRequestError',
      code: 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL',
    });
  }, Effect.provide(testLayer))
);

it.effect(
  'lets admins manage other users',
  Effect.fnUntraced(function* () {
    const { admin, guest, user } = yield* setupAdmin;
    const reader = yield* admin.users.create({ payload: readerInput });

    const payload = {
      name: 'Updated Reader',
      username: 'updatedreader',
      email: 'updated@example.com',
    };

    const params = { id: reader.id };
    const updated = yield* admin.users.update({ params, payload });
    expect(updated).toMatchObject({ ...payload, id: reader.id, role: 'under18' });

    const renamed = yield* admin.users.update({ params, payload: { ...payload, name: 'Renamed' } });
    expect(renamed).toMatchObject({ name: 'Renamed', username: payload.username });

    const changed = yield* admin.users.setRole({
      params,
      payload: { role: AuthUser.fields.role.make('user') },
    });

    expect(changed.role).toBe('user');
    const page = yield* admin.users.list({ query: { limit: 10, offset: 0 } });
    expect(page.total).toBe(2);
    expect(Array.map(page.users, ({ id }) => id)).toEqual([user.id, reader.id]);

    const { token } = yield* guest.auth.signIn({
      payload: { username: payload.username, password: readerInput.password },
    });

    const readerClient = yield* makeClient({ authorization: `Bearer ${token}` });
    const forbidden = yield* readerClient.users.update({ params, payload }).pipe(Effect.flip);
    Assert.hasTag(forbidden, 'ForbiddenError');
  }, Effect.provide(testLayer))
);

it.effect(
  'ignores a role or ban sent with a profile edit',
  Effect.fnUntraced(function* () {
    const { admin, headers } = yield* setupAdmin;
    const reader = yield* admin.users.create({ payload: readerInput });

    const response = yield* HttpClient.put(`/api/users/${reader.id}`, {
      headers,
      body: HttpBody.jsonUnsafe({
        name: 'Renamed',
        username: 'reader',
        email: 'reader@example.com',
        role: 'admin',
        banned: true,
      }),
    });

    expect(response.status).toBe(200);
    const database = yield* AuthDatabase;
    const row: unknown = database.prepare('select * from "user" where id = ?').get(reader.id);
    expect(row).toMatchObject({ name: 'Renamed', role: 'under18', banned: 0 });
  }, Effect.provide(testLayer))
);

it.effect(
  'ignores cookies, keeps sessions apart and rejects a signed out one at once',
  Effect.fnUntraced(function* () {
    const { admin, user } = yield* setupAdmin;
    const { test } = yield* (yield* AuthServerClient).$context;
    const login = yield* Effect.promise(async () => test.login({ userId: user.id }));
    const cookie = login.headers.get('cookie');
    Assert.isString(cookie);

    const browser = yield* makeClient({ cookie });
    const cookieOnly = yield* browser.auth.getSession().pipe(Effect.flip);
    Assert.hasTag(cookieOnly, 'UnauthorizedError');

    const reader = yield* admin.users.create({ payload: readerInput });

    const [{ token }, response] = yield* browser.auth.signIn({
      payload: { username: readerInput.username, password: readerInput.password },
      responseMode: 'decoded-and-response',
    });

    expect(response.headers['set-cookie']).toBe(void 0);
    const readerClient = yield* makeClient({ cookie, authorization: `Bearer ${token}` });

    const [session, sessionResponse] = yield* readerClient.auth.getSession({
      responseMode: 'decoded-and-response',
    });

    expect(session.user.id).toBe(reader.id);
    expect(sessionResponse.headers['cache-control']).toBe('no-store');

    yield* readerClient.auth.signOut();
    const revoked = yield* readerClient.auth.getSession().pipe(Effect.flip);
    Assert.hasTag(revoked, 'UnauthorizedError');

    const other = yield* admin.auth.getSession();
    expect(other.user.id).toBe(user.id);
  }, Effect.provide(testLayer))
);

it.effect(
  'renews a 90 day session at most once a day and keeps its token',
  Effect.fnUntraced(function* () {
    const { admin, token } = yield* setupAdmin;
    const { internalAdapter } = yield* (yield* AuthServerClient).$context;
    const { session: initial } = yield* admin.auth.getSession();
    const lifetime = DateTime.distance(initial.createdAt, initial.expiresAt);
    expect(Math.round(Duration.toDays(lifetime))).toBe(90);

    const expireEarlier = (age: Duration.Input) =>
      Effect.promise(async () =>
        internalAdapter.updateSession(token, {
          expiresAt: DateTime.toDateUtc(DateTime.subtractDuration(initial.expiresAt, age)),
        })
      );

    yield* expireEarlier('12 hours');
    const { session: recent } = yield* admin.auth.getSession();
    expect(recent.expiresAt).toEqual(DateTime.subtractDuration(initial.expiresAt, '12 hours'));

    yield* expireEarlier('2 days');
    const { session: renewed } = yield* admin.auth.getSession();
    expect(DateTime.isGreaterThanOrEqualTo(renewed.expiresAt, initial.expiresAt)).toBe(true);
    expect(renewed.token).toBe(token);
  }, Effect.provide(testLayer))
);

it.effect(
  'doesn’t report a sign-out that failed as a success',
  Effect.fnUntraced(function* () {
    const { admin } = yield* setupAdmin;
    const database = yield* AuthDatabase;
    database
      .prepare(
        `create trigger keep_sessions before delete on "session" begin select raise (abort, 'Sessions can not be deleted'); end`
      )
      .run();

    const failure = yield* admin.auth.signOut().pipe(Effect.flip);
    Assert.hasTag(failure, 'HttpClientError');
    expect(failure.response?.status).toBe(500);
  }, Effect.provide(testLayer))
);

it.effect(
  'reports a broken session store as a server error, not a rejected session',
  Effect.fnUntraced(function* () {
    const { admin } = yield* setupAdmin;
    const database = yield* AuthDatabase;
    database.prepare(`drop table "session"`).run();

    const failure = yield* admin.auth.getSession().pipe(Effect.flip);
    Assert.hasTag(failure, 'HttpClientError');
    expect(failure.response?.status).toBe(500);
  }, Effect.provide(testLayer))
);
