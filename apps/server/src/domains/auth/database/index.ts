import { Context, Effect, Layer, Schema } from 'effect';
import { Reactivity } from 'effect/reactivity';
import { SqlClient } from 'effect/sql';

import { TursoClient } from '@repo/effect-turso';

import { ApiConfig } from '#src/config.ts';
import { AuthMigrations } from '#src/domains/auth/database/migrations.ts';

class DatabaseInitializationError extends Schema.TaggedError<
  DatabaseInitializationError,
  { readonly brand: unique symbol }
>('@repo/server/domains/auth/database/DatabaseInitializationError')('DatabaseInitializationError', {
  cause: Schema.Defect(),
  database: Schema.Literal('auth'),
}) {}

export class AuthDatabase extends Context.Service<AuthDatabase>()(
  '@repo/server/domains/auth/database/AuthDatabase',
  {
    make: Effect.fnUntraced(function* ({ filename }: { filename: string }) {
      if (filename === ':memory:') {
        return yield* DatabaseInitializationError.make({
          cause: new Error('AuthDatabase requires a file-backed database'),
          database: 'auth',
        });
      }

      return yield* TursoClient.make({
        filename,
        onConnect: ({ exec }) => exec('PRAGMA foreign_keys = ON'),
      }).pipe(
        Effect.catchTags({
          SqlError: (cause) => DatabaseInitializationError.make({ cause, database: 'auth' }),
          TursoConfigError: (cause) =>
            DatabaseInitializationError.make({ cause, database: 'auth' }),
        })
      );
    }),
  }
) {
  public static readonly layerNoDeps = AuthMigrations.layer.pipe(
    Layer.provide(Layer.effect(SqlClient.SqlClient, this)),
    Layer.provideMerge(
      Effect.service(ApiConfig).pipe(
        Effect.flatMap((config) => this.make({ filename: config.db.authFilename })),
        Layer.effect(this)
      )
    )
  );

  public static readonly layer = AuthDatabase.layerNoDeps.pipe(
    Layer.provide([ApiConfig.layer, Reactivity.layer])
  );
}
