import { Context, Schema } from 'effect';
import type { Effect } from 'effect';
import type { SqlClient, SqlError } from 'effect/sql';

export class TursoSyncError extends Schema.TaggedError<
  TursoSyncError,
  { readonly brand: unique symbol }
>('@repo/effect-turso-sync/TursoSyncError')('TursoSyncError', {
  cause: Schema.Defect(),
  operation: Schema.Literal('pull'),
}) {}

export class TursoSyncClient extends Context.Service<
  TursoSyncClient,
  // oxlint-disable-next-line effect-conventions/no-context-service-second-type-argument -- The service shape is the platform-independent contract.
  SqlClient.SqlClient & {
    readonly pull: Effect.Effect<boolean, TursoSyncError>;
  }
>()('@repo/effect-turso-sync/TursoSyncClient') {}

export interface TursoSyncClientOptions<R = never> {
  readonly path: string;
  /** Omitting the URL creates a local-only database. */
  readonly url?: string | (() => string | null);
  /** Evaluated before each remote request. */
  readonly authToken?: Effect.Effect<string, never, R>;
  readonly longPollTimeoutMs?: number;
  readonly bootstrapIfEmpty?: boolean;
  readonly fetch?: typeof globalThis.fetch;
  readonly onConnect?:
    | ((client: SqlClient.SqlClient) => Effect.Effect<void, SqlError.SqlError, R>)
    | undefined;
}
