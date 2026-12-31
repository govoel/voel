import type { StatementPromise } from '@tursodatabase/database-common';
import { Database } from '@tursodatabase/sync';
import {
  Array,
  Context,
  Duration,
  Effect,
  Exit,
  Layer,
  Match,
  Number,
  Option,
  Predicate,
  ScopedCache,
  Semaphore,
  Stream,
  String,
  pipe,
} from 'effect';
import { Reactivity } from 'effect/reactivity';
import { SqlClient, SqlError, Statement } from 'effect/sql';
import type { SqlConnection } from 'effect/sql';

import { TursoSyncClient as CoreTursoSyncClient, TursoSyncError } from '@repo/effect-turso-sync';
import type { TursoSyncClientOptions } from '@repo/effect-turso-sync';
import { makeSyncOperations } from '@repo/effect-turso-sync/operations';

const ATTR_DB_SYSTEM_NAME = 'db.system.name';

const MAX_BUSY_TIMEOUT = 2_147_483_647;

const mapConnectionError = (cause: unknown) => {
  const reason = classifyTursoError(cause, {
    message: 'Failed to connect to database',
    operation: 'connect',
  });

  return SqlError.SqlError.make({
    reason: Match.value(reason).pipe(
      Match.tag('UnknownError', ({ cause: unknownCause, message, operation }) =>
        SqlError.ConnectionError.make({ cause: unknownCause, message, operation })
      ),
      Match.orElse((classified) => classified)
    ),
  });
};

// Turso stores other objects as text, and given only `undefined`, a cached statement keeps its last value.
const toBindParams = (params: ReadonlyArray<unknown>) =>
  Array.map(params, (param) => {
    if (param === void 0) {
      return null;
    }

    if (Predicate.isObjectKeyword(param) && !Predicate.isUint8Array(param)) {
      throw new TypeError(`Unsupported SQL parameter: ${Object.prototype.toString.call(param)}`);
    }

    return param;
  });

export class TursoSyncClient extends CoreTursoSyncClient {
  public static readonly make = Effect.fnUntraced(function* <R2 = never>({
    authToken,
    onConnect,
    ...options
  }: TursoSyncClientOptions<R2>) {
    const compiler = Statement.makeCompilerSqlite();

    const sync = yield* makeSyncOperations({ authToken });

    const db = yield* Effect.acquireRelease(
      Effect.try({
        try: () =>
          new Database({
            ...options,
            ...(sync.authToken !== void 0 ? { authToken: sync.authToken } : {}),
            // Remote writes would make `prepare` return a different kind of statement.
            remoteWritesExperimental: false,
          }),
        catch: mapConnectionError,
      }),
      (database) => Effect.promise(async () => database.close())
    );

    yield* sync.withSyncOperation(
      Effect.tryPromise({
        try: async () => db.connect(),
        catch: mapConnectionError,
      })
    );

    const busyTimeoutMillis = Number.clamp(Math.round(Duration.toMillis(Duration.seconds(5))), {
      minimum: 0,
      maximum: MAX_BUSY_TIMEOUT,
    });

    yield* Effect.tryPromise({
      try: async () => db.exec(`PRAGMA busy_timeout = ${busyTimeoutMillis}`),
      catch: (cause) =>
        SqlError.SqlError.make({
          reason: classifyTursoError(cause, {
            message: 'Failed to configure database',
            operation: 'configure',
          }),
        }),
    });

    const prepare = (sql: string) =>
      Effect.acquireRelease(
        Effect.tryPromise({
          // SAFETY: Turso declares this as `any`; turning off remote writes makes the
          // database-common promise statement its only implementation.
          // oxlint-disable-next-line @typescript-eslint/no-unsafe-type-assertion
          try: async () => db.prepare(sql) as Promise<StatementPromise>,
          catch: (cause) =>
            SqlError.SqlError.make({
              reason: classifyTursoError(cause, {
                message: 'Failed to prepare statement',
                operation: 'prepare',
              }),
            }),
        }),
        (statement) =>
          Effect.sync(() => {
            statement.close();
          })
      );

    const prepareCache = yield* ScopedCache.makeWith({
      capacity: 200,
      timeToLive: (exit) => (Exit.isSuccess(exit) ? Duration.minutes(10) : Duration.zero),
      lookup: prepare,
    });

    const withStatement = <A, E, R>({
      sql,
      unprepared,
      execute,
    }: {
      sql: string;
      unprepared: boolean;
      execute: (statement: Effect.Success<ReturnType<typeof prepare>>) => Effect.Effect<A, E, R>;
    }) =>
      unprepared
        ? prepare(sql).pipe(Effect.flatMap(execute), Effect.scoped)
        : prepareCache.pipe(ScopedCache.get(sql), Effect.flatMap(execute));

    const operationSemaphore = yield* Semaphore.make(1);

    const run = ({
      sql,
      params,
      unprepared = false,
    }: {
      sql: string;
      params: ReadonlyArray<unknown>;
      unprepared?: boolean;
    }) =>
      withStatement({
        sql,
        unprepared,
        execute: (statement) =>
          Effect.tryPromise({
            try: async () => {
              statement.raw(false);

              return statement.all(toBindParams(params));
            },
            catch: (cause) =>
              SqlError.SqlError.make({
                reason: classifyTursoError(cause, {
                  message: 'Failed to execute statement',
                  operation: 'execute',
                }),
              }),
          }),
      });

    const runRaw = (sql: string, params: ReadonlyArray<unknown>) =>
      prepareCache.pipe(
        ScopedCache.get(sql),
        Effect.flatMap((statement) =>
          Effect.tryPromise({
            try: async () => {
              if (statement.columns().length > 0) {
                statement.raw(false);

                return statement.all(toBindParams(params));
              }

              return statement.run(toBindParams(params));
            },
            catch: (cause) =>
              SqlError.SqlError.make({
                reason: classifyTursoError(cause, {
                  message: 'Failed to execute statement',
                  operation: 'execute',
                }),
              }),
          })
        ),
        Effect.uninterruptible,
        Semaphore.withPermit(operationSemaphore)
      );

    const runValues = ({
      sql,
      params,
      unprepared = false,
    }: {
      sql: string;
      params: ReadonlyArray<unknown>;
      unprepared?: boolean;
    }) =>
      withStatement({
        sql,
        unprepared,
        execute: (statement) =>
          Effect.tryPromise({
            try: async () => {
              statement.raw(true);

              return statement.all(toBindParams(params));
            },
            catch: (cause) =>
              SqlError.SqlError.make({
                reason: classifyTursoError(cause, {
                  message: 'Failed to execute statement',
                  operation: 'execute',
                }),
              }),
          }),
      }).pipe(Effect.uninterruptible, Semaphore.withPermit(operationSemaphore));

    const connection = {
      execute(sql, params, transformRows) {
        const rows = run({ sql, params }).pipe(
          Effect.uninterruptible,
          Semaphore.withPermit(operationSemaphore)
        );

        return transformRows !== void 0 ? Effect.map(rows, transformRows) : rows;
      },
      executeRaw(sql, params) {
        return runRaw(sql, params);
      },
      executeValues(sql, params) {
        return runValues({ sql, params });
      },
      executeValuesUnprepared(sql, params) {
        return runValues({ sql, params, unprepared: true });
      },
      executeUnprepared(sql, params, transformRows) {
        const rows = run({ sql, params, unprepared: true }).pipe(
          Effect.uninterruptible,
          Semaphore.withPermit(operationSemaphore)
        );

        return transformRows !== void 0 ? Effect.map(rows, transformRows) : rows;
      },
      executeStream(_sql, _params) {
        return Stream.die('executeStream not implemented');
      },
      executeBatch(statements) {
        return Effect.suspend(() => {
          const nested = db.inTransaction;
          const savepoint = 'effect_turso_batch';

          const rollback = Effect.suspend(() => {
            if (!db.inTransaction) {
              return Effect.void;
            }

            return nested
              ? run({
                  sql: `ROLLBACK TO SAVEPOINT ${savepoint}`,
                  params: [],
                  unprepared: true,
                }).pipe(
                  Effect.andThen(
                    run({ sql: `RELEASE SAVEPOINT ${savepoint}`, params: [], unprepared: true })
                  )
                )
              : run({ sql: 'ROLLBACK', params: [], unprepared: true });
          });

          return run({
            sql: nested ? `SAVEPOINT ${savepoint}` : 'BEGIN IMMEDIATE',
            params: [],
            unprepared: true,
          }).pipe(
            Effect.andThen(
              Effect.forEach(statements, ([sql, params]) => run({ sql, params }), {
                concurrency: 1,
              }).pipe(
                Effect.tap(
                  run({
                    sql: nested ? `RELEASE SAVEPOINT ${savepoint}` : 'COMMIT',
                    params: [],
                    unprepared: true,
                  })
                ),
                Effect.onError(() => Effect.orDie(rollback))
              )
            )
          );
        }).pipe(Effect.uninterruptible, Semaphore.withPermit(operationSemaphore));
      },
    } satisfies SqlConnection.Connection;

    const { acquirer, borrower, transactionAcquirer, onCommitFailure, isTransaction } =
      SqlClient.makeSqliteAcquirers({
        connection: Effect.succeed(connection),
        semaphore: yield* Semaphore.make(1),
        isTransaction: () => db.inTransaction,
      });

    const client = yield* SqlClient.make({
      driver: 'turso-sync-bun',
      acquirer,
      borrower,
      compiler,
      transactionAcquirer,
      onCommitFailure,
      isTransaction,
      beginTransaction: 'BEGIN IMMEDIATE',
      releaseSavepoint: (name) => `RELEASE SAVEPOINT ${name}`,
      spanAttributes: [[ATTR_DB_SYSTEM_NAME, 'turso']],
    });

    if (onConnect !== void 0) {
      yield* onConnect(client);
    }

    const pull = sync.withSyncOperation(
      Effect.tryPromise({
        try: async () => db.pull(),
        catch: (cause) => TursoSyncError.make({ cause, operation: 'pull' }),
      })
    );

    return Object.assign(client, { config: options, pull });
  });

  public static readonly layerNoDeps = <R = never>(config: TursoSyncClientOptions<R>) =>
    this.make(config).pipe(
      Effect.map((client) =>
        Context.make(TursoSyncClient, client).pipe(Context.add(SqlClient.SqlClient, client))
      ),
      Layer.effectContext
    );

  public static readonly layer = <R = never>(config: TursoSyncClientOptions<R>) =>
    this.layerNoDeps(config).pipe(Layer.provide(Reactivity.layer));
}

const classifyTursoError = (cause: unknown, options: { message?: string; operation?: string }) => {
  const props = {
    cause,
    message: options.message,
    operation: options.operation,
  };

  let text = '';

  if (Predicate.hasProperty(cause, 'message') && Predicate.isString(cause.message)) {
    text = cause.message;
  }

  if (pipe(text, String.includes('UNIQUE constraint failed'))) {
    return SqlError.UniqueViolation.make({
      ...props,
      constraint: uniqueConstraintFromMessage(text),
    });
  }

  if (pipe(text, String.includes('constraint failed'))) {
    return SqlError.ConstraintError.make(props);
  }

  if (pipe(text, String.includes('syntax error')) || pipe(text, String.includes('Parse error'))) {
    return SqlError.SqlSyntaxError.make(props);
  }

  if (pipe(text, String.includes('is locked')) || pipe(text, String.includes('database is busy'))) {
    return SqlError.LockTimeoutError.make(props);
  }

  if (
    pipe(text, String.includes('failed to open database')) ||
    pipe(text, String.includes('unable to open database'))
  ) {
    return SqlError.ConnectionError.make(props);
  }

  return SqlError.classifySqliteError(cause, options);
};

const uniqueConstraintFromMessage = (message: string) => {
  const prefix = 'UNIQUE constraint failed:';
  const index = pipe(message, String.indexOf(prefix));

  if (Option.isNone(index)) {
    return 'unknown';
  }

  const constraint = pipe(message, String.slice(index.value + prefix.length), String.trim);

  return constraint.length > 0 ? constraint : 'unknown';
};
