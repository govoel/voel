import { BunFileSystem } from '@effect/platform-bun';
import { describe, expect, expectTypeOf, it } from '@effect/vitest';
import {
  Array,
  Cause,
  Deferred,
  Duration,
  Effect,
  Exit,
  Fiber,
  FileSystem,
  Layer,
  Option,
  Schema,
  Stream,
} from 'effect';
import { HttpServerRequest, HttpServerResponse } from 'effect/http';
import { Reactivity } from 'effect/reactivity';
import { SqlClient, SqlError } from 'effect/sql';

import { TursoClient, TursoConfigError } from '#src/index.ts';

class RunInfo extends Schema.Struct({ changes: Schema.Int, lastInsertRowid: Schema.Int }) {
  public static readonly decodeUnknownEffect = Schema.decodeUnknownEffect(this);
}

const TestLayer = Layer.mergeAll(BunFileSystem.layer, Reactivity.layer);

const makeTempDir = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.makeTempDirectoryScoped();
});

describe('TursoClient', () => {
  it.effect(
    'uses one connection for in-memory databases by default',
    Effect.fnUntraced(function* () {
      const sql = yield* TursoClient.make({ filename: ':memory:' });
      yield* sql`
        create table test (id integer primary key)
      `;
      yield* sql`
        insert into
          test (id)
        values
          (1)
      `;
      const rows = yield* sql`
          select
            *
          from
            test
        `;
      expect(rows).toEqual([{ id: 1 }]);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'rejects multiple connections for in-memory databases',
    Effect.fnUntraced(function* () {
      const errors = yield* Effect.all(
        [
          Effect.flip(TursoClient.make<never>({ filename: ':memory:', minConnections: 2 })),
          Effect.flip(TursoClient.make<never>({ filename: ':memory:', maxConnections: 2 })),
        ],
        { concurrency: 1 }
      );

      for (const error of errors) {
        expect(error).toBeInstanceOf(TursoConfigError);
      }
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'executes queries and transactions',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({ filename: `${dir}/test.db` });
      const created = yield* sql`
        create table test (id integer primary key, name text)
      `;
      expect(created).toEqual([]);
      const inserted = yield* sql`
        insert into
          test (name)
        values
          ('hello')
      `;
      expect(inserted).toEqual([]);
      const selected = yield* sql`
        select
          *
        from
          test
      `;
      expect(selected).toEqual([{ id: 1, name: 'hello' }]);
      const values = yield* sql`
        select
          *
        from
          test
      `.valuesUnprepared;
      expect(values).toEqual([[1, 'hello']]);
      const insertedInTxn = yield* sql`
        insert into
          test (name)
        values
          ('world')
      `.pipe(sql.withTransaction);
      expect(insertedInTxn).toEqual([]);
      const allRows = yield* sql`
        select
          *
        from
          test
      `;
      expect(allRows).toEqual([
        { id: 1, name: 'hello' },
        { id: 2, name: 'world' },
      ]);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'returns raw run info',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({ filename: `${dir}/test.db` });
      yield* sql`
        create table test (id integer primary key autoincrement, name text)
      `;
      const raw = yield* sql`
          insert into
            test (name)
          values
            ('hello')
        `.raw;
      const first = yield* RunInfo.decodeUnknownEffect(raw);
      expect(first.changes).toBe(1);
      const raw2 = yield* sql`
          insert into
            test (name)
          values
            ('world')
        `.raw.pipe(sql.withTransaction);
      const second = yield* RunInfo.decodeUnknownEffect(raw2);
      expect(second.changes).toBe(1);
      expect(second.lastInsertRowid).toBe(first.lastInsertRowid + 1);
      const rows = yield* sql`
        select
          *
        from
          test
      `;
      expect(rows).toEqual([
        { id: 1, name: 'hello' },
        { id: 2, name: 'world' },
      ]);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'returns rows from raw queries',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({ filename: `${dir}/test.db` });
      yield* sql`
        create table test (id integer primary key, name text)
      `;
      yield* sql`
        insert into
          test (name)
        values
          ('hello')
      `;

      const rows = yield* sql`
        select
          *
        from
          test
      `.raw;
      expect(rows).toEqual([{ id: 1, name: 'hello' }]);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'returns positional values',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({ filename: `${dir}/test.db` });
      yield* sql`
        create table test (id integer primary key autoincrement, name text)
      `;
      yield* sql`
        insert into
          test (name)
        values
          ('hello')
      `;
      const rows = yield* sql`
        select
          *
        from
          test
      `.values;
      expect(rows).toEqual([[1, 'hello']]);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'streams query results',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({
        filename: `${dir}/test.db`,
        transformResultNames: (name) => (name === 'row_name' ? 'rowName' : name),
      });
      yield* sql`
        create table test (id integer primary key, row_name text)
      `;
      yield* sql`
        insert into
          test (id, row_name)
        values
          (1, 'first'),
          (2, 'second')
      `;

      const rows = yield* sql`
          select
            id,
            row_name
          from
            test
          where
            id > ${0}
          order by
            id
        `.stream.pipe(Stream.runCollect);
      expect(rows).toEqual([
        { id: 1, rowName: 'first' },
        { id: 2, rowName: 'second' },
      ]);

      const first = yield* sql`
        select
          id,
          row_name
        from
          test
        order by
          id
      `.stream.pipe(Stream.take(1), Stream.runCollect);
      expect(first).toEqual([{ id: 1, rowName: 'first' }]);
      const rows2 = yield* sql`
          select
            count(*) as count
          from
            test
        `;
      expect(rows2).toEqual([{ count: 2 }]);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'rolls back failed transactions',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({ filename: `${dir}/test.db` });
      yield* sql`
        create table test (id integer primary key, name text)
      `;
      const error = yield* sql`
        insert into
          test (name)
        values
          ('hello')
      `.pipe(Effect.andThen(Effect.fail('boom')), sql.withTransaction, Effect.flip);
      expect(error).toBe('boom');
      const rows = yield* sql`
        select
          *
        from
          test
      `;
      expect(rows).toEqual([]);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'nested transactions use savepoints',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({ filename: `${dir}/test.db` });
      yield* sql`
        create table test (id integer primary key, name text)
      `;
      yield* sql.withTransaction(
        Effect.gen(function* () {
          yield* sql`
            insert into
              test (name)
            values
              ('kept')
          `;
          const error = yield* sql
            .withTransaction(
              Effect.gen(function* () {
                yield* sql`
                  insert into
                    test (name)
                  values
                    ('discarded')
                `;
                return yield* Effect.fail('boom');
              })
            )
            .pipe(Effect.flip);
          expect(error).toBe('boom');
        })
      );
      const rows = yield* sql`
        select
          *
        from
          test
      `;
      expect(rows).toEqual([{ id: 1, name: 'kept' }]);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'executes concurrent statements',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({ filename: `${dir}/test.db` });
      yield* sql`
        create table test (id integer primary key autoincrement, name text)
      `;
      yield* Effect.forEach(
        [1, 2, 3, 4, 5, 6, 7, 8],
        (n) => sql`
          insert into
            test (name)
          values
            (${`row-${n}`})
        `,
        { concurrency: 'unbounded', discard: true }
      );
      const rows = yield* sql`
        select
          *
        from
          test
        order by
          name
      `;
      expect(Array.map(rows, (row) => row['name'])).toEqual([
        'row-1',
        'row-2',
        'row-3',
        'row-4',
        'row-5',
        'row-6',
        'row-7',
        'row-8',
      ]);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'serializes concurrent statements inside a transaction',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({ filename: `${dir}/test.db` });
      yield* sql`
        create table test (id integer primary key, name text)
      `;

      yield* sql.withTransaction(
        Effect.forEach(
          [1, 2, 3, 4, 5, 6, 7, 8],
          (n) => sql`
            insert into
              test (id, name)
            values
              (
                ${n},
                ${`row-${n}`}
              )
          `,
          { concurrency: 'unbounded', discard: true }
        )
      );

      const rows = yield* sql`
        select
          *
        from
          test
        order by
          id
      `;
      expect(rows).toEqual(
        Array.map([1, 2, 3, 4, 5, 6, 7, 8], (id) => ({ id, name: `row-${id}` }))
      );
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'preserves result modes for concurrent statements inside a transaction',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({ filename: `${dir}/test.db` });
      yield* sql`
        create table test (id integer primary key)
      `;
      yield* sql`
        insert into
          test (id)
        values
          (1),
          (2)
      `;

      yield* sql.withTransaction(
        Effect.gen(function* () {
          const query = sql`
            select
              id
            from
              test
            order by
              id
          `;
          const [objects, values] = yield* Effect.all([query, query.values], {
            concurrency: 'unbounded',
          });

          expect(objects).toEqual([{ id: 1 }, { id: 2 }]);
          expect(values).toEqual([[1], [2]]);
        })
      );
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'uses another pooled connection while a transaction reserves one',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({
        filename: `${dir}/test.db`,
        minConnections: 1,
        maxConnections: 2,
      });
      yield* sql`
        create table test (id integer primary key)
      `;

      const transactionStarted = yield* Deferred.make<boolean>();
      const releaseTransaction = yield* Deferred.make<boolean>();
      const transaction = yield* sql
        .withTransaction(
          Effect.gen(function* () {
            yield* Deferred.succeed(transactionStarted, true);
            yield* Deferred.await(releaseTransaction);
          })
        )
        .pipe(Effect.forkChild);

      yield* Deferred.await(transactionStarted);
      const rows = yield* sql`
          select
            count(*) as count
          from
            test
        `.pipe(Effect.timeout(Duration.seconds(1)));
      expect(rows).toEqual([{ count: 0 }]);

      yield* Deferred.succeed(releaseTransaction, true);
      yield* Fiber.join(transaction);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'runs onConnect for every pooled connection',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      let connections = 0;
      const sql = yield* TursoClient.make({
        filename: `${dir}/test.db`,
        minConnections: 1,
        maxConnections: 2,
        onConnect: Effect.fnUntraced(function* ({ exec }) {
          connections += 1;
          yield* exec('PRAGMA foreign_keys = ON');
        }),
      });

      const transactionStarted = yield* Deferred.make<boolean>();
      const releaseTransaction = yield* Deferred.make<boolean>();
      const transaction = yield* sql
        .withTransaction(
          Effect.gen(function* () {
            yield* Deferred.succeed(transactionStarted, true);
            yield* Deferred.await(releaseTransaction);
          })
        )
        .pipe(Effect.forkChild);

      yield* Deferred.await(transactionStarted);
      const rows = yield* sql`
          pragma foreign_keys
        `;
      expect(rows).toEqual([{ foreign_keys: 1 }]);
      expect(connections).toBe(2);

      yield* Deferred.succeed(releaseTransaction, true);
      yield* Fiber.join(transaction);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'applies query and result name transforms',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({
        filename: `${dir}/test.db`,
        transformQueryNames: (name) => (name === 'firstName' ? 'first_name' : name),
        transformResultNames: (name) => (name === 'first_name' ? 'firstName' : name),
      });
      yield* sql`
        create table test (first_name text)
      `;
      yield* sql`
        insert into
          test (first_name)
        values
          ('John')
      `;
      const rows = yield* sql`
        select
          ${sql('firstName')}
        from
          test
      `;
      expect(rows).toEqual([{ firstName: 'John' }]);

      const withoutTransforms = sql.withoutTransforms();
      const rawRows = yield* withoutTransforms`
        select
          ${withoutTransforms('first_name')}
        from
          test
      `;
      expect(rawRows).toEqual([{ first_name: 'John' }]);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'classifies unique violations with the constraint name',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({ filename: `${dir}/test.db` });
      yield* sql`
        create table test (id integer primary key, name text unique not null)
      `;
      yield* sql`
        insert into
          test (name)
        values
          ('a')
      `;
      const error = yield* Effect.flip(sql`
        insert into
          test (name)
        values
          ('a')
      `);
      expect(SqlError.isSqlError(error)).toBe(true);
      expect(error.reason._tag).toBe('UniqueViolation');
      if (error.reason._tag !== 'UniqueViolation') {
        return;
      }
      expect(error.reason.constraint).toBe('test.name');
      expect(error.reason.isRetryable).toBe(false);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'classifies constraint violations',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({ filename: `${dir}/test.db` });
      yield* sql`
        create table test (id integer primary key, name text not null)
      `;
      const error = yield* Effect.flip(sql`
        insert into
          test (id, name)
        values
          (1, null)
      `);
      expect(SqlError.isSqlError(error)).toBe(true);
      expect(error.reason._tag).toBe('ConstraintError');
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'classifies syntax errors',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({ filename: `${dir}/test.db` });
      // oxlint-disable-next-line sql/format -- malformed intentionally to exercise syntax errors
      const error = yield* Effect.flip(sql`SELEC 1`);
      expect(SqlError.isSqlError(error)).toBe(true);
      expect(error.reason._tag).toBe('SqlSyntaxError');
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'fails a contended transaction with a typed retryable error',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const client = yield* TursoClient.make({ filename: `${dir}/test.db` });
      const contender = yield* TursoClient.make({ filename: `${dir}/test.db` });
      yield* contender`
        pragma busy_timeout = 1
      `;

      const exit = yield* client.withTransaction(
        Effect.exit(contender.withTransaction(Effect.void))
      );

      expect(Exit.isFailure(exit)).toBe(true);
      if (!Exit.isFailure(exit)) {
        return;
      }
      expect(
        Cause.hasDies(exit.cause),
        `expected a typed failure but the cause contains a defect:\n${Cause.pretty(exit.cause)}`
      ).toBe(false);
      const errorOption = Cause.findErrorOption(exit.cause);
      expect(Option.isSome(errorOption)).toBe(true);
      const error = Option.getOrThrow(errorOption);
      expect(SqlError.isSqlError(error)).toBe(true);
      expect(error.reason._tag).toBe('LockTimeoutError');
      if (error.reason._tag !== 'LockTimeoutError') {
        return;
      }
      expect(error.reason.isRetryable).toBe(true);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'uses a 5 second busy timeout by default',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({ filename: `${dir}/test.db` });
      const rows = yield* sql`
          pragma busy_timeout
        `;
      expect(rows).toEqual([{ busy_timeout: 5000 }]);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'defaults to WAL journal mode',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({ filename: `${dir}/test.db` });
      const rows = yield* sql`
          pragma journal_mode
        `;
      expect(rows).toEqual([{ journal_mode: 'wal' }]);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'handles Turso Sync protocol requests through the Effect client',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({
        disableWalAutoActions: true,
        filename: `${dir}/test.db`,
      });
      yield* sql`
        create table synced (value text not null)
      `;

      const options = yield* sql.syncHandler(
        HttpServerRequest.fromWeb(
          new Request('http://localhost/pull-updates', { method: 'OPTIONS' })
        )
      );
      const optionsResponse = HttpServerResponse.toWeb(options);
      expect(optionsResponse.status).toBe(204);
      expect(optionsResponse.headers.get('content-type')).toBe('text/plain');
      const result = yield* Effect.promise(async () => optionsResponse.text());
      expect(result).toBe('');

      const missing = yield* sql.syncHandler(
        HttpServerRequest.fromWeb(new Request('http://localhost/missing', { method: 'POST' }))
      );
      const missingResponse = HttpServerResponse.toWeb(missing);
      expect(missingResponse.status).toBe(404);
      expect(missingResponse.headers.get('content-type')).toBe('text/plain');
      const result2 = yield* Effect.promise(async () => missingResponse.text());
      expect(result2).toBe('Not Found');

      const pipeline = yield* sql.syncHandler(
        HttpServerRequest.fromWeb(
          new Request('http://localhost/v2/pipeline', {
            method: 'POST',
            body: `{"requests":[{"type":"execute","stmt":{"sql":"INSERT INTO synced VALUES ('yes')"}}]}`,
          })
        )
      );
      expect(pipeline.status).toBe(200);
      const rows = yield* sql`
          select
            value
          from
            synced
        `;
      expect(rows).toEqual([{ value: 'yes' }]);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'requires automatic WAL actions to be disabled for sync requests',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({ filename: `${dir}/test.db` });
      const error = yield* Effect.flip(
        sql.syncHandler(
          HttpServerRequest.fromWeb(
            new Request('http://localhost/pull-updates', { method: 'OPTIONS' })
          )
        )
      );

      expect(error).toBeInstanceOf(TursoConfigError);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'supports safe integers',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({ filename: `${dir}/test.db` });
      yield* sql`
        create table test (id integer primary key)
      `;
      yield* sql`
        insert into
          test (id)
        values
          (${9_007_199_254_740_993n})
      `;

      const normal = yield* Effect.provideService(
        sql`
          select
            id
          from
            test
        `,
        SqlClient.SafeIntegers,
        false
      );
      expect(normal).toEqual([{ id: 9_007_199_254_740_992 }]);

      const safe = yield* Effect.provideService(
        sql`
          select
            id
          from
            test
        `,
        SqlClient.SafeIntegers,
        true
      );
      expect(safe).toEqual([{ id: 9_007_199_254_740_993n }]);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'supports readonly clients',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const filename = `${dir}/test.db`;

      yield* Effect.scoped(
        Effect.gen(function* () {
          const writable = yield* TursoClient.make({ filename });
          yield* writable`
            create table test (id integer primary key, name text)
          `;
          yield* writable`
            insert into
              test (name)
            values
              ('hello')
          `;
        })
      );

      yield* Effect.scoped(
        Effect.gen(function* () {
          const readonlyClient = yield* TursoClient.make({ filename, readonly: true });
          const rows = yield* readonlyClient`
            select
              *
            from
              test
          `;
          expect(rows).toEqual([{ id: 1, name: 'hello' }]);
          const withTransactionResult = yield* readonlyClient.withTransaction(readonlyClient`
            select
              *
            from
              test
          `);
          expect(withTransactionResult).toEqual([{ id: 1, name: 'hello' }]);
          const error = yield* Effect.flip(readonlyClient`
            insert into
              test (name)
            values
              ('nope')
          `);
          expect(SqlError.isSqlError(error)).toBe(true);
        })
      );
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'layer provides the concrete and generic client services',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      yield* Effect.gen(function* () {
        const concrete = yield* TursoClient;
        const generic = yield* SqlClient.SqlClient;
        yield* concrete`
          create table test (id integer primary key)
        `;
        yield* concrete`
          insert into
            test (id)
          values
            (1)
        `;
        const rows = yield* generic`
          select
            *
          from
            test
        `;
        expect(rows).toEqual([{ id: 1 }]);
      }).pipe(
        Effect.provide(
          TursoClient.layer({
            filename: `${dir}/test.db`,
          })
        )
      );
    }, Effect.provide(BunFileSystem.layer))
  );

  it.effect(
    'runs a batch and returns typed rows for each statement',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({ filename: `${dir}/test.db` });
      yield* sql`
        create table test (id integer primary key, name text not null)
      `;

      const [inserted, selected] = yield* sql.batch([
        // oxlint-disable-next-line effecttsgo/sql-tagged-row-type-to-sql-schema -- asserts the row types batch infers
        sql<{ readonly id: number }>`
          insert into
            test (name)
          values
            ('a'),
            ('b')
          returning
            id
        `,
        // oxlint-disable-next-line effecttsgo/sql-tagged-row-type-to-sql-schema -- asserts the row types batch infers
        sql<{ readonly id: number; readonly name: string }>`
          select
            id,
            name
          from
            test
          order by
            id
        `,
      ]);

      expectTypeOf(inserted).toEqualTypeOf<ReadonlyArray<{ readonly id: number }>>();
      expectTypeOf(selected).toEqualTypeOf<
        ReadonlyArray<{ readonly id: number; readonly name: string }>
      >();
      expect(inserted).toEqual([{ id: 1 }, { id: 2 }]);
      expect(selected).toEqual([
        { id: 1, name: 'a' },
        { id: 2, name: 'b' },
      ]);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'rolls back earlier batch statements when a later one fails',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({ filename: `${dir}/test.db` });
      yield* sql`
        create table test (id integer primary key)
      `;

      const error = yield* Effect.flip(
        sql.batch([
          sql`
            insert into
              test (id)
            values
              (1)
          `,
          sql`
            insert into
              test (id)
            values
              (1)
          `,
        ])
      );

      expect(error.reason._tag).toBe('UniqueViolation');
      const rows = yield* sql`
        select
          id
        from
          test
      `;
      expect(rows).toEqual([]);
      // A transaction left open by the batch would make this BEGIN fail.
      yield* sql`
        insert into
          test (id)
        values
          (2)
      `.pipe(sql.withTransaction);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'runs batches inside a transaction and undoes only a failed batch',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({ filename: `${dir}/test.db` });
      yield* sql`
        create table test (id integer primary key)
      `;

      yield* Effect.gen(function* () {
        yield* sql.batch([
          sql`
            insert into
              test (id)
            values
              (1)
          `,
          sql`
            insert into
              test (id)
            values
              (2)
          `,
        ]);
        const error = yield* Effect.flip(
          sql.batch([
            sql`
              insert into
                test (id)
              values
                (3)
            `,
            sql`
              insert into
                test (id)
              values
                (1)
            `,
          ])
        );
        expect(error.reason._tag).toBe('UniqueViolation');
      }).pipe(sql.withTransaction);

      const rows = yield* sql`
        select
          id
        from
          test
        order by
          id
      `;
      expect(rows).toEqual([{ id: 1 }, { id: 2 }]);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'rolls back a batch with its enclosing transaction',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({ filename: `${dir}/test.db` });
      yield* sql`
        create table test (id integer primary key)
      `;

      const exit = yield* sql
        .batch([
          sql`
            insert into
              test (id)
            values
              (1)
          `,
        ])
        .pipe(Effect.andThen(Effect.fail('abort')), sql.withTransaction, Effect.exit);

      expect(Exit.isFailure(exit)).toBe(true);
      const rows = yield* sql`
        select
          id
        from
          test
      `;
      expect(rows).toEqual([]);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'rolls back a batch whose commit fails',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({
        filename: `${dir}/test.db`,
        onConnect: (connection) => connection.exec('PRAGMA foreign_keys = ON'),
      });
      yield* sql`
        create table parent (id integer primary key)
      `;
      yield* sql`
        create table child (
          id integer primary key,
          parent_id integer references parent (id) deferrable initially deferred
        )
      `;

      const error = yield* Effect.flip(
        sql.batch([
          sql`
            insert into
              child (id, parent_id)
            values
              (1, 1)
          `,
        ])
      );

      expect(error.reason._tag).toBe('ConstraintError');
      const rows = yield* sql`
        select
          id
        from
          child
      `;
      expect(rows).toEqual([]);
      yield* sql`
        insert into
          parent (id)
        values
          (1)
      `.pipe(sql.withTransaction);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'respects safe integers in batches',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoClient.make({ filename: `${dir}/test.db` });

      const [rows] = yield* Effect.provideService(
        sql.batch([
          sql`
            select
              ${9_007_199_254_740_993n} as id
          `,
        ]),
        SqlClient.SafeIntegers,
        true
      );
      expect(rows).toEqual([{ id: 9_007_199_254_740_993n }]);
    }, Effect.provide(TestLayer))
  );
});
