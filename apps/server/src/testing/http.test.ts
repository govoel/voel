import { BunHttpServer } from '@effect/platform-bun';
import { expect, it } from '@effect/vitest';
import { StoragePluginSettingsInput } from '@govoel/plugins/storage';
import { Effect, Layer, Schema } from 'effect';
import { HttpApiTest } from 'effect/http-api';
import { Reactivity } from 'effect/reactivity';
import { Assert } from 'effect/testing';

import { Api } from '@repo/spec-api';
import { Library } from '@repo/spec-api/domains/library/schema.ts';

import { ApiConfig } from '#src/config.ts';
import { AuthDatabase } from '#src/domains/auth/database/index.ts';
import {
  AdminMiddlewareLayerNoDeps,
  AuthLayerNoDeps,
  AuthMiddlewareLayerNoDeps,
} from '#src/domains/auth/http.ts';
import { LibraryDatabase } from '#src/domains/library/database/index.ts';
import { LibraryHandlersLayerNoDeps } from '#src/domains/library/http.ts';
import { LibraryRepository } from '#src/domains/library/repository.ts';
import { LibraryService } from '#src/domains/library/service.ts';
import {
  StoragePluginBuilder,
  StoragePluginMap,
  StoragePluginModuleMap,
  StoragePluginSettingsMap,
} from '#src/domains/plugins/storage/index.ts';
import { makeAuthedClient } from '#src/testing/http.ts';

class AuthUserRow extends Schema.Class<AuthUserRow, { readonly brand: unique symbol }>(
  '@repo/server/testing/http.test/AuthUserRow'
)({
  id: Schema.String,
  name: Schema.String,
  email: Schema.String,
  username: Schema.String,
  role: Schema.Literals(['admin', 'user', 'under18']),
}) {
  public static readonly decodeUnknownArray = Schema.decodeUnknownEffect(Schema.Array(this));
}

class AuthSessionRow extends Schema.Class<AuthSessionRow, { readonly brand: unique symbol }>(
  '@repo/server/testing/http.test/AuthSessionRow'
)({
  id: Schema.String,
  token: Schema.String,
  userId: Schema.String,
}) {
  public static readonly decodeUnknownArray = Schema.decodeUnknownEffect(Schema.Array(this));
}

class AuthUserIdRow extends Schema.Class<AuthUserIdRow, { readonly brand: unique symbol }>(
  '@repo/server/testing/http.test/AuthUserIdRow'
)({
  id: AuthUserRow.fields.id,
}) {
  public static readonly decodeUnknownArray = Schema.decodeUnknownEffect(Schema.Array(this));
}

class AuthSessionIdRow extends Schema.Class<AuthSessionIdRow, { readonly brand: unique symbol }>(
  '@repo/server/testing/http.test/AuthSessionIdRow'
)({
  id: AuthSessionRow.fields.id,
}) {
  public static readonly decodeUnknownArray = Schema.decodeUnknownEffect(Schema.Array(this));
}

class UserRoleRow extends Schema.Class<UserRoleRow, { readonly brand: unique symbol }>(
  '@repo/server/testing/http.test/UserRoleRow'
)({
  username: AuthUserRow.fields.username,
  role: AuthUserRow.fields.role,
}) {
  public static readonly decodeUnknownArray = Schema.decodeUnknownEffect(Schema.Array(this));
}

const testLayer = LibraryHandlersLayerNoDeps.pipe(
  Layer.provideMerge([
    AuthMiddlewareLayerNoDeps,
    AdminMiddlewareLayerNoDeps,
    LibraryService.layerNoDeps,
  ]),
  Layer.provideMerge(AuthLayerNoDeps),
  Layer.provideMerge([
    LibraryRepository.layerNoDeps,
    StoragePluginModuleMap.layer,
    StoragePluginBuilder.layer,
    StoragePluginSettingsMap.layer,
    StoragePluginMap.layer,
  ]),
  Layer.provideMerge(Layer.mergeAll(AuthDatabase.layerNoDeps, LibraryDatabase.layerNoDeps)),
  Layer.provide([ApiConfig.layerTest(), Reactivity.layer]),
  Layer.provideMerge(BunHttpServer.layerHttpServices)
);

it.layer(testLayer)('HTTP test helpers', (iit) => {
  iit.effect(
    'makeAuthedClient creates the expected auth rows',
    Effect.fnUntraced(function* () {
      const database = yield* AuthDatabase;

      yield* makeAuthedClient({
        username: 'utils_library_admin',
        role: 'admin',
        email: 'utils_library_admin@example.test',
        name: 'Utils Library Admin',
      });

      const users = yield* Effect.suspend(() =>
        AuthUserRow.decodeUnknownArray(
          database
            .prepare(
              'select "id", "name", "email", "username", "role" from "user" where "username" = ?'
            )
            .all(['utils_library_admin'])
        )
      );

      expect(users).toHaveLength(1);
      const [user] = users;
      Assert.isString(user?.id);
      expect(user.name).toBe('Utils Library Admin');
      expect(user.email).toBe('utils_library_admin@example.test');
      expect(user.username).toBe('utils_library_admin');
      expect(user.role).toBe('admin');

      const sessions = yield* Effect.suspend(() =>
        AuthSessionRow.decodeUnknownArray(
          database
            .prepare('select "id", "token", "userId" from "session" where "userId" = ?')
            .all([user.id])
        )
      );

      expect(sessions).toHaveLength(1);
      const [session] = sessions;
      Assert.isString(session?.id);
      Assert.isString(session.token);
      expect(session.userId).toBe(user.id);
    })
  );

  iit.effect(
    'makeAuthedClient cleans up the auth rows when its scope closes',
    Effect.fnUntraced(function* () {
      const database = yield* AuthDatabase;
      let userId = '';

      yield* Effect.scoped(
        Effect.gen(function* () {
          yield* makeAuthedClient({ username: 'utils_library_cleanup', role: 'admin' });

          const users = yield* Effect.suspend(() =>
            AuthUserIdRow.decodeUnknownArray(
              database
                .prepare('select "id" from "user" where "username" = ?')
                .all(['utils_library_cleanup'])
            )
          );

          expect(users).toHaveLength(1);
          userId = users[0]?.id ?? '';

          const sessions = yield* Effect.suspend(() =>
            AuthSessionIdRow.decodeUnknownArray(
              database.prepare('select "id" from "session" where "userId" = ?').all([userId])
            )
          );

          expect(sessions).toHaveLength(1);
        })
      );

      const users = yield* Effect.suspend(() =>
        AuthUserIdRow.decodeUnknownArray(
          database.prepare('select "id" from "user" where "id" = ?').all([userId])
        )
      );

      const sessions = yield* Effect.suspend(() =>
        AuthSessionIdRow.decodeUnknownArray(
          database.prepare('select "id" from "session" where "userId" = ?').all([userId])
        )
      );

      expect(users).toEqual([]);
      expect(sessions).toEqual([]);
    })
  );

  iit.effect(
    'makeAuthedClient does not preserve first-user-is-admin behavior',
    Effect.fnUntraced(function* () {
      const database = yield* AuthDatabase;

      const existingUsers = yield* Effect.suspend(() =>
        AuthUserIdRow.decodeUnknownArray(database.prepare('select "id" from "user"').all())
      );

      expect(existingUsers).toEqual([]);

      yield* makeAuthedClient({ username: 'utils_library_first_user', role: 'user' });

      const users = yield* Effect.suspend(() =>
        UserRoleRow.decodeUnknownArray(
          database
            .prepare('select "username", "role" from "user" where "username" = ?')
            .all(['utils_library_first_user'])
        )
      );

      expect(users).toEqual([{ username: 'utils_library_first_user', role: 'user' }]);
    })
  );
});

it.layer(testLayer)('groups utils headers', (iit) => {
  iit.effect(
    'makeAuthedClient authenticates admin library requests',
    Effect.fnUntraced(function* () {
      const auth = yield* makeAuthedClient({ username: 'utils_library_headers', role: 'admin' });
      const client = yield* HttpApiTest.groups(Api, ['library']).pipe(Effect.provide(auth.layer));

      const library = yield* client.library.create({
        payload: {
          name: Library.fields.name.make('Authenticated library'),
          type: Library.fields.type.make('movie'),
          storagePluginId: Library.fields.storagePluginId.make('builtin:local'),
          storagePluginSettings: StoragePluginSettingsInput.make({ roots: [] }),
        },
      });

      const resultValue = yield* client.library.get({ params: library });
      expect(resultValue).toMatchObject({
        name: 'Authenticated library',
        type: 'movie',
        storagePluginId: 'builtin:local',
        storagePluginHealth: { status: 'healthy' },
      });
    })
  );
});
