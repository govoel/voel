import { BunHttpServer } from '@effect/platform-bun';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem, Layer } from 'effect';
import { HttpBody, HttpClient, HttpRouter, HttpServer } from 'effect/http';
import { HttpApiClient, HttpApiMiddleware } from 'effect/http-api';
import { Reactivity } from 'effect/reactivity';
import { Assert } from 'effect/testing';

import { AuthServerClient } from '@repo/auth-api/server.ts';
import { TursoSyncClient } from '@repo/effect-turso-sync-bun';
import { AuthApi, AuthMiddleware } from '@repo/spec-api/domains/auth/http.ts';

import { ApiConfig } from '#src/config.ts';
import { AuthDatabase } from '#src/domains/auth/database/index.ts';
import {
  AdminMiddlewareLayerNoDeps,
  AuthLayerNoDeps,
  AuthMiddlewareLayerNoDeps,
  AuthRoutesLayerNoDeps,
} from '#src/domains/auth/http.ts';
import { LibraryDatabase } from '#src/domains/library/database/index.ts';
import { LibrarySyncRoutesLayerNoDeps } from '#src/domains/library/database/sync.ts';
import { setupCode } from '#src/testing/http.ts';

const TestServerLayer = HttpRouter.serve(
  Layer.mergeAll(AuthRoutesLayerNoDeps, LibrarySyncRoutesLayerNoDeps),
  { disableLogger: true, disableListenLog: true }
).pipe(
  Layer.provide([AuthMiddlewareLayerNoDeps, AdminMiddlewareLayerNoDeps]),
  Layer.provideMerge(AuthLayerNoDeps),
  Layer.provideMerge(Layer.mergeAll(AuthDatabase.layerNoDeps, LibraryDatabase.layerNoDeps)),
  Layer.provide(ApiConfig.layerTest()),
  Layer.provideMerge(Reactivity.layer),
  Layer.provideMerge(BunHttpServer.layerTest)
);

it.effect(
  'serves read-only library sync requests authenticated with a bearer token',
  Effect.fnUntraced(
    function* () {
      const server = yield* HttpServer.HttpServer;
      const baseURL = HttpServer.formatAddress(server.address);
      const source = yield* LibraryDatabase;
      const fs = yield* FileSystem.FileSystem;
      const directory = yield* fs.makeTempDirectoryScoped();

      const unauthorized = yield* HttpClient.post('/api/sync/library/pull-updates');
      expect(unauthorized.status).toBe(401);

      const unauthorizedBody = yield* unauthorized.json;
      expect(unauthorizedBody).toEqual({ _tag: 'UnauthorizedError' });

      const invalid = yield* HttpClient.options('/api/sync/library/pull-updates', {
        headers: { authorization: 'Bearer rejected' },
      });

      expect(invalid.status).toBe(401);
      const invalidBody = yield* invalid.json;
      expect(invalidBody).toEqual({ _tag: 'UnauthorizedError' });

      const { auth } = yield* HttpApiClient.make(AuthApi).pipe(
        Effect.provide(
          HttpApiMiddleware.layerClient(AuthMiddleware, ({ next, request }) => next(request))
        )
      );

      const { token, user } = yield* auth.signUp({
        payload: {
          setupCode: yield* setupCode,
          name: 'Sync User',
          username: 'syncuser',
          email: 'sync@example.com',
          password: 'password',
        },
      });

      const { test } = yield* (yield* AuthServerClient).$context;
      const login = yield* Effect.promise(async () => test.login({ userId: user.id }));
      const cookie = login.headers.get('cookie');
      Assert.isString(cookie);

      const cookieOnly = yield* HttpClient.options('/api/sync/library/pull-updates', {
        headers: { cookie },
      });

      expect(cookieOnly.status).toBe(401);
      expect(cookieOnly.headers['set-cookie']).toBe(void 0);

      const headers = { authorization: `Bearer ${token}`, cookie };
      yield* source`
        insert into
          library (
            type,
            name,
            "storagePluginId",
            "storagePluginSettings"
          )
        values
          (
            'audiobook',
            'Audiobooks',
            'builtin:local',
            '{"roots":[]}'
          )
      `;

      const replica = yield* TursoSyncClient.make({
        path: `${directory}/replica.db`,
        url: `${baseURL}/api/sync/library`,
        authToken: Effect.succeed(token),
        longPollTimeoutMs: 10,
      });

      const rows = yield* replica`
        select
          name
        from
          library
      `;

      expect(rows).toEqual([{ name: 'Audiobooks' }]);

      yield* source`
        insert into
          library (
            type,
            name,
            "storagePluginId",
            "storagePluginSettings"
          )
        values
          (
            'movie',
            'Movies',
            'builtin:local',
            '{"roots":[]}'
          )
      `;
      const pull = yield* replica.pull;
      expect(pull).toBe(true);

      const rows2 = yield* replica`
        select
          name
        from
          library
        order by
          name
      `;

      expect(rows2).toEqual([{ name: 'Audiobooks' }, { name: 'Movies' }]);

      const options = yield* HttpClient.options('/api/sync/library/pull-updates', { headers });
      expect(options.status).toBe(204);

      const pipeline = yield* HttpClient.post('/api/sync/library/v2/pipeline', {
        headers,
        body: HttpBody.jsonUnsafe({
          requests: [{ type: 'execute', stmt: { sql: 'DELETE FROM library' } }],
        }),
      });

      expect(pipeline.status).toBe(404);

      const rows3 = yield* source`
        select
          name
        from
          library
        order by
          name
      `;

      expect(rows3).toEqual([{ name: 'Audiobooks' }, { name: 'Movies' }]);

      const unknownOptions = yield* HttpClient.options('/api/sync/library/future-sync-route', {
        headers,
      });

      expect(unknownOptions.status).toBe(404);

      yield* source`
        update library
        set
          "storagePluginSettings" = '{"roots":["/audiobooks"]}'
        where
          name = 'Audiobooks'
      `;
      yield* source`
        insert into
          "mediaFile" (location, "durationMs")
        values
          ('/shared-book', 100)
      `;
      yield* source`
        insert into "libraryFileMap" ("libraryId", "mediaFileId", "matchFailureReason", "customOrder")
        select l.id, f.id, 'unmatched', 0 from library l cross join "mediaFile" f
      `;
      const pull2 = yield* replica.pull;
      expect(pull2).toBe(true);

      const rows4 = yield* replica`
        select
          "storagePluginSettings"
        from
          library
        where name = 'Audiobooks'
      `;

      expect(rows4).toEqual([{ storagePluginSettings: '{"roots":["/audiobooks"]}' }]);

      const rows5 = yield* replica`
        select
          l.name, f.location, m."matchFailureReason", m."customOrder"
        from
          "libraryFileMap" m
          left join library l on l.id = m."libraryId"
          left join "mediaFile" f on f.id = m."mediaFileId"
        order by l.name
      `;

      expect(rows5).toEqual([
        {
          name: 'Audiobooks',
          location: '/shared-book',
          matchFailureReason: 'unmatched',
          customOrder: 0,
        },
        {
          name: 'Movies',
          location: '/shared-book',
          matchFailureReason: 'unmatched',
          customOrder: 0,
        },
      ]);

      yield* source`
        delete from library
        where
          name = 'Audiobooks'
      `;
      const pull3 = yield* replica.pull;
      expect(pull3).toBe(true);

      const rows6 = yield* replica`
        select
          name
        from
          library
      `;

      expect(rows6).toEqual([{ name: 'Movies' }]);

      const rows8 = yield* replica`
        select
          l.name, f.location, m."matchFailureReason", m."customOrder"
        from
          "libraryFileMap" m
          left join library l on l.id = m."libraryId"
          left join "mediaFile" f on f.id = m."mediaFileId"
        order by l.name
      `;

      expect(rows8).toEqual([
        {
          name: 'Movies',
          location: '/shared-book',
          matchFailureReason: 'unmatched',
          customOrder: 0,
        },
      ]);

      const rows9 = yield* replica`
        select
          location
        from
          "mediaFile"
      `;

      expect(rows9).toEqual([{ location: '/shared-book' }]);
    },
    (effect) => effect.pipe(Effect.provide(TestServerLayer))
  )
);
