import type { BindParams } from '@tursodatabase/sync-react-native';
import {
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

export class TursoSyncClient extends CoreTursoSyncClient {
  /** Creates a scoped Effect SQL client backed by one serialized React Native Turso connection. */
  public static readonly make = Effect.fnUntraced(function* <R2 = never>({
    authToken,
    onConnect,
    ...options
  }: TursoSyncClientOptions<R2>) {
    const { Database } = yield* Effect.promise(
      async () => import('@tursodatabase/sync-react-native')
    );

    const compiler = Statement.makeCompilerSqlite();
    const sync = yield* makeSyncOperations({ authToken });

    const makeConnection = Effect.gen(function* () {
      const db = yield* Effect.acquireRelease(
        Effect.try({
          try: () =>
            new Database({
              ...options,
              ...(sync.authToken !== void 0 ? { authToken: sync.authToken } : {}),
            }),
          catch: mapConnectionError,
        }),
        (database) =>
          Effect.sync(() => {
            database.close();
          })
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
          Effect.try({
            try: () => db.prepare(sql),
            catch: (cause) =>
              SqlError.SqlError.make({
                reason: classifyTursoError(cause, {
                  message: 'Failed to prepare statement',
                  operation: 'prepare',
                }),
              }),
          }),
          (statement) => Effect.promise(async () => statement.finalize())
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
            // SqlSchema and SqlModel encode domain values into driver values before execution.
            // Raw queries are intentionally validated by Turso instead of normalized here.
            // Pass one array because Turso treats a single object argument as named parameters;
            // spreading could therefore misclassify one positional ArrayBuffer.
            Effect.tryPromise({
              try: async () =>
                // SAFETY: Turso checks each bound value at runtime and throws on unsupported types.
                // oxlint-disable-next-line typescript/no-unsafe-type-assertion
                statement.all([...params] as BindParams),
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
                // SAFETY: Turso checks each bound value at runtime and throws on unsupported types.
                // oxlint-disable-next-line typescript/no-unsafe-type-assertion
                const bindParams = [...params] as BindParams;

                return statement.columnCount() > 0
                  ? statement.all(bindParams)
                  : statement.run(bindParams);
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
              try: async () =>
                // SAFETY: Turso checks each bound value at runtime and throws on unsupported types.
                // oxlint-disable-next-line typescript/no-unsafe-type-assertion
                statement.allValues([...params] as BindParams),
              catch: (cause) =>
                SqlError.SqlError.make({
                  reason: classifyTursoError(cause, {
                    message: 'Failed to execute statement',
                    operation: 'execute',
                  }),
                }),
            }),
        }).pipe(Effect.uninterruptible, Semaphore.withPermit(operationSemaphore));

      return {
        db,
        connection: {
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
        } satisfies SqlConnection.Connection,
      };
    });

    const { connection, db } = yield* makeConnection;

    const { acquirer, borrower, transactionAcquirer, onCommitFailure, isTransaction } =
      SqlClient.makeSqliteAcquirers({
        connection: Effect.succeed(connection),
        semaphore: yield* Semaphore.make(1),
        isTransaction: () => db.inTransaction,
      });

    const client = yield* SqlClient.make({
      driver: 'turso-sync-rn',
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

/**
 * The React Native binding currently reports SQLite details in error messages
 * rather than exposing structured SQLite result codes. Structured causes are
 * still delegated to Effect's classifier for forward compatibility.
 */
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
    pipe(text, String.includes('unable to open database')) ||
    pipe(text, String.includes('Native module not found'))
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
