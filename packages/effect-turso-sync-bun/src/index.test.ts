import { BunFileSystem } from '@effect/platform-bun';
import { describe, expect, expectTypeOf, it } from '@effect/vitest';
import { Database } from '@tursodatabase/sync';
import {
  Array,
  Cause,
  Deferred,
  Effect,
  Exit,
  Fiber,
  FileSystem,
  Layer,
  Option,
  Schema,
} from 'effect';
import { HttpEffect, HttpServerRequest } from 'effect/http';
import { Reactivity } from 'effect/reactivity';
import { SqlClient, SqlError } from 'effect/sql';
import { TestClock } from 'effect/testing';
import { vi } from 'vitest';

import { TursoClient as SourceTursoClient } from '@repo/effect-turso';
import { TursoSyncError } from '@repo/effect-turso-sync';

import { TursoSyncClient } from '#src/index.ts';

class RunInfo extends Schema.Struct({ changes: Schema.Int, lastInsertRowid: Schema.Int }) {
  public static readonly decodeUnknownEffect = Schema.decodeUnknownEffect(this);
}

const TestLayer = Layer.mergeAll(BunFileSystem.layer, Reactivity.layer);

const makeTempDir = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.makeTempDirectoryScoped();
});

const makeSyncFetch = (
  source: SourceTursoClient['Service'],
  onRequest?: (request: Request) => void
) => {
  const handler = HttpEffect.toWebHandler(
    HttpServerRequest.HttpServerRequest.pipe(
      Effect.flatMap((request) => source.syncHandler(request))
    )
  );

  return Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const request = input instanceof Request ? input : new Request(String(input), init);
      onRequest?.(request);
      return handler(request);
    },
    { preconnect: fetch.preconnect }
  );
};

describe('TursoSyncClient', () => {
  it.effect(
    'initializes once with the SQL client before returning it',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      let calls = 0;
      const sql = yield* TursoSyncClient.make({
        path: `${dir}/local.db`,
        onConnect: Effect.fnUntraced(function* (client) {
          calls += 1;
          yield* client`PRAGMA foreign_keys = ON`;
          yield* client`PRAGMA busy_timeout = 10000`;
          yield* client`create table initialized (value text not null)`;
          yield* client.withTransaction(client`
              insert into
                initialized
              values
                (${'ready'})
            `);
        }),
      });

      const rows = yield* sql`
          pragma foreign_keys
        `;
      expect(rows).toEqual([{ foreign_keys: 1 }]);
      const rows2 = yield* sql`
          pragma busy_timeout
        `;
      expect(rows2).toEqual([{ busy_timeout: 10_000 }]);
      const rows3 = yield* sql`
          select
            *
          from
            initialized
        `;
      expect(rows3).toEqual([{ value: 'ready' }]);
      expect(calls).toBe(1);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'fails construction and closes the connection when initialization fails',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const close = yield* Effect.acquireRelease(
        Effect.sync(() => vi.spyOn(Database.prototype, 'close')),
        (spy) =>
          Effect.sync(() => {
            spy.mockRestore();
          })
      );
      const error = yield* TursoSyncClient.make({
        path: `${dir}/local.db`,
        // oxlint-disable-next-line sql/format -- malformed intentionally to exercise syntax errors
        onConnect: (sql) => sql`SELEC 1`.pipe(Effect.asVoid),
      }).pipe(Effect.scoped, Effect.flip);

      expect(SqlError.isSqlError(error)).toBe(true);
      expect(error.reason._tag).toBe('SqlSyntaxError');
      expect(close).toHaveBeenCalledTimes(1);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'executes queries and transactions',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoSyncClient.make({ path: `${dir}/local.db` });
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
      const sql = yield* TursoSyncClient.make({ path: `${dir}/local.db` });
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
      const sql = yield* TursoSyncClient.make({ path: `${dir}/local.db` });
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
      const sql = yield* TursoSyncClient.make({ path: `${dir}/local.db` });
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
    'rolls back failed transactions',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoSyncClient.make({ path: `${dir}/local.db` });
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
      const sql = yield* TursoSyncClient.make({ path: `${dir}/local.db` });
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
    'times out queued statements without waiting for the transaction to release its connection',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoSyncClient.make({ path: `${dir}/local.db` });
      yield* sql`
          create table test (name text)
        `;
      const entered = yield* Deferred.make<true>();
      const release = yield* Deferred.make<true>();
      const transaction = yield* sql
        .withTransaction(
          Deferred.succeed(entered, true).pipe(Effect.andThen(Deferred.await(release)))
        )
        .pipe(Effect.forkChild);
      yield* Deferred.await(entered);

      const queued = yield* sql`
          insert into
            test (name)
          values
            ('cancelled')
        `.pipe(
        Effect.timeout('1 second'),
        Effect.exit,
        Effect.forkChild({ startImmediately: true })
      );
      yield* Effect.gen(function* () {
        yield* TestClock.adjust('1 second');
        expect(queued.pollUnsafe()).toBeDefined();
        const exit = yield* Fiber.join(queued);
        expect(Exit.isFailure(exit)).toBe(true);
        if (Exit.isFailure(exit)) {
          expect(Option.getOrThrow(Cause.findErrorOption(exit.cause))._tag).toBe('TimeoutError');
        }
      }).pipe(Effect.ensuring(Deferred.succeed(release, true)));

      yield* Fiber.join(transaction);
      yield* sql`
          insert into
            test (name)
          values
            ('after timeout')
        `;
      const rows = yield* sql`
            select
              name
            from
              test
          `;
      expect(rows).toEqual([{ name: 'after timeout' }]);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'executes concurrent statements',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoSyncClient.make({ path: `${dir}/local.db` });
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
      const sql = yield* TursoSyncClient.make({ path: `${dir}/local.db` });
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
      const sql = yield* TursoSyncClient.make({ path: `${dir}/local.db` });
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
    'classifies unique violations with the constraint name',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoSyncClient.make({ path: `${dir}/local.db` });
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
      const sql = yield* TursoSyncClient.make({ path: `${dir}/local.db` });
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
      const sql = yield* TursoSyncClient.make({ path: `${dir}/local.db` });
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
      const client = yield* TursoSyncClient.make({ path: `${dir}/local.db` });
      const contender = yield* TursoSyncClient.make({ path: `${dir}/local.db` });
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
      const sql = yield* TursoSyncClient.make({ path: `${dir}/local.db` });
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
      const sql = yield* TursoSyncClient.make({ path: `${dir}/local.db` });
      const rows = yield* sql`
          pragma journal_mode
        `;
      expect(rows).toEqual([{ journal_mode: 'wal' }]);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'bootstraps and pulls changes through the Turso Sync protocol',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const source = yield* SourceTursoClient.make({
        disableWalAutoActions: true,
        filename: `${dir}/source.db`,
      });
      yield* source`
        create table synced (id integer primary key, value text not null)
      `;
      yield* source`
        insert into
          synced (id, value)
        values
          (1, 'bootstrapped')
      `;

      const authorizationHeaders: Array<string | null> = [];
      const replica = yield* TursoSyncClient.make({
        path: `${dir}/replica.db`,
        url: 'http://sync.test',
        authToken: Effect.succeed('test-token'),
        longPollTimeoutMs: 10,
        fetch: makeSyncFetch(source, (request) => {
          authorizationHeaders.push(request.headers.get('authorization'));
        }),
      });

      const rows = yield* replica`
          select
            *
          from
            synced
        `;
      expect(rows).toEqual([{ id: 1, value: 'bootstrapped' }]);

      yield* source`
        insert into
          synced (id, value)
        values
          (2, 'pulled')
      `;
      const pull = yield* replica.pull;
      expect(pull).toBe(true);
      const rows2 = yield* replica`
          select
            *
          from
            synced
          order by
            id
        `;
      expect(rows2).toEqual([
        { id: 1, value: 'bootstrapped' },
        { id: 2, value: 'pulled' },
      ]);
      const pull2 = yield* replica.pull;
      expect(pull2).toBe(false);
      expect(authorizationHeaders.length).toBeGreaterThan(0);
      expect(Array.every(authorizationHeaders, (header) => header === 'Bearer test-token')).toBe(
        true
      );
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'wraps pull failures without affecting local SQL',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const source = yield* SourceTursoClient.make({
        disableWalAutoActions: true,
        filename: `${dir}/source.db`,
      });
      yield* source`
        create table synced (id integer primary key)
      `;

      let rejectRequests = false;
      const syncFetch = makeSyncFetch(source);
      const rejectingFetch = Object.assign(
        async (input: string | URL | Request, init?: RequestInit) =>
          rejectRequests ? new Response('Unauthorized', { status: 401 }) : syncFetch(input, init),
        { preconnect: fetch.preconnect }
      );
      const replica = yield* TursoSyncClient.make({
        path: `${dir}/replica.db`,
        url: 'http://sync.test',
        longPollTimeoutMs: 10,
        fetch: rejectingFetch,
      });

      rejectRequests = true;
      const error = yield* Effect.flip(replica.pull);
      expect(error).toBeInstanceOf(TursoSyncError);
      expect(error.operation).toBe('pull');
      expect(SqlError.isSqlError(error)).toBe(false);
      const rows = yield* replica`
          select
            *
          from
            synced
        `;
      expect(rows).toEqual([]);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'waits for fresh credentials without blocking SQL and resumes the pull',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const source = yield* SourceTursoClient.make({
        disableWalAutoActions: true,
        filename: `${dir}/source.db`,
      });
      yield* source`create table synced (id integer primary key)`;
      const waiting = yield* Deferred.make<true>();
      const token = yield* Deferred.make<string>();
      let needsToken = false;
      const headers: Array<string | null> = [];
      const replica = yield* TursoSyncClient.make({
        path: `${dir}/replica.db`,
        url: 'http://sync.test',
        longPollTimeoutMs: 10,
        authToken: Effect.suspend(() =>
          needsToken
            ? Deferred.succeed(waiting, true).pipe(Effect.andThen(Deferred.await(token)))
            : Effect.succeed('initial-token')
        ),
        fetch: makeSyncFetch(source, (request) => {
          headers.push(request.headers.get('authorization'));
        }),
      });
      yield* source`
        insert into
          synced
        values
          (1)
      `;
      needsToken = true;
      const requestsBeforePull = headers.length;
      const pull = yield* replica.pull.pipe(Effect.forkChild);
      yield* Deferred.await(waiting);

      const rows = yield* replica`
        select
          *
        from
          synced
      `;
      expect(rows).toEqual([]);
      expect(headers).toHaveLength(requestsBeforePull);
      yield* Deferred.succeed(token, 'rotated-token');
      const pullValue = yield* Fiber.join(pull);
      expect(pullValue).toBe(true);
      const rows2 = yield* replica`
        select
          *
        from
          synced
      `;
      expect(rows2).toEqual([{ id: 1 }]);
      expect(headers.slice(requestsBeforePull)).not.toHaveLength(0);
      expect(
        Array.every(
          headers.slice(requestsBeforePull),
          (header) => header === 'Bearer rotated-token'
        )
      ).toBe(true);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'drains a cancelled credential wait before starting another pull',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const source = yield* SourceTursoClient.make({
        disableWalAutoActions: true,
        filename: `${dir}/source.db`,
      });
      yield* source`create table synced (id integer primary key)`;
      const waiting = yield* Deferred.make<true>();
      const cleaningUp = yield* Deferred.make<true>();
      const allowCleanup = yield* Deferred.make<true>();
      let suspendToken = false;
      let tokenCalls = 0;
      const replica = yield* TursoSyncClient.make({
        path: `${dir}/replica.db`,
        url: 'http://sync.test',
        longPollTimeoutMs: 10,
        authToken: Effect.suspend(() => {
          tokenCalls += 1;
          return suspendToken
            ? Deferred.succeed(waiting, true).pipe(
                Effect.andThen(Effect.never),
                Effect.ensuring(
                  Deferred.succeed(cleaningUp, true).pipe(
                    Effect.andThen(Deferred.await(allowCleanup))
                  )
                )
              )
            : Effect.succeed('token');
        }),
        fetch: makeSyncFetch(source),
      });

      suspendToken = true;
      const first = yield* replica.pull.pipe(Effect.forkChild);
      yield* Deferred.await(waiting);
      const interruption = yield* Fiber.interrupt(first).pipe(Effect.forkChild);
      yield* Deferred.await(cleaningUp);
      const callsBeforeSecondPull = tokenCalls;
      suspendToken = false;
      const second = yield* replica.pull.pipe(Effect.forkChild({ startImmediately: true }));

      const rows = yield* replica`
        select
          *
        from
          synced
      `;
      expect(rows).toEqual([]);
      expect(tokenCalls).toBe(callsBeforeSecondPull);
      expect(interruption.pollUnsafe()).toBe(void 0);
      yield* Deferred.succeed(allowCleanup, true);
      yield* Fiber.join(interruption);
      const firstExit = yield* Fiber.await(first);
      expect(Exit.hasInterrupts(firstExit)).toBe(true);
      const secondValue = yield* Fiber.join(second);
      expect(secondValue).toBe(false);
      expect(tokenCalls).toBeGreaterThan(callsBeforeSecondPull);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'cancels bootstrap authentication and can reopen the replica',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const source = yield* SourceTursoClient.make({
        disableWalAutoActions: true,
        filename: `${dir}/source.db`,
      });
      yield* source`create table synced (id integer primary key)`;
      const waiting = yield* Deferred.make<true>();
      const cleanedUp = yield* Deferred.make<true>();
      const options = {
        path: `${dir}/replica.db`,
        url: 'http://sync.test',
        fetch: makeSyncFetch(source),
      };
      const bootstrap = yield* TursoSyncClient.make({
        ...options,
        authToken: Deferred.succeed(waiting, true).pipe(
          Effect.andThen(Effect.never),
          Effect.ensuring(Deferred.succeed(cleanedUp, true))
        ),
      }).pipe(Effect.scoped, Effect.forkChild);
      yield* Deferred.await(waiting);
      yield* Fiber.interrupt(bootstrap);
      const isDoneResult = yield* Deferred.isDone(cleanedUp);
      expect(isDoneResult).toBe(true);
      const bootstrapExit = yield* Fiber.await(bootstrap);
      expect(Exit.hasInterrupts(bootstrapExit)).toBe(true);

      const replica = yield* TursoSyncClient.make({
        ...options,
        authToken: Effect.succeed('token'),
      });
      const rows = yield* replica`
        select
          *
        from
          synced
      `;
      expect(rows).toEqual([]);
    }, Effect.provide(TestLayer))
  );

  it.effect(
    'layer provides the concrete and generic client services',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      yield* Effect.gen(function* () {
        const concrete = yield* TursoSyncClient;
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
      }).pipe(Effect.provide(TursoSyncClient.layer({ path: `${dir}/local.db` })));
    }, Effect.provide(BunFileSystem.layer))
  );

  it.effect(
    'runs a batch and returns typed rows for each statement',
    Effect.fnUntraced(function* () {
      const dir = yield* makeTempDir;
      const sql = yield* TursoSyncClient.make({ path: `${dir}/local.db` });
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
      const sql = yield* TursoSyncClient.make({ path: `${dir}/local.db` });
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
      const sql = yield* TursoSyncClient.make({ path: `${dir}/local.db` });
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
      const sql = yield* TursoSyncClient.make({ path: `${dir}/local.db` });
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
});
