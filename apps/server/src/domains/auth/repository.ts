import { Context, Effect, Layer, Option, Schema } from 'effect';
import { SqlSchema } from 'effect/sql';

import {
  Device,
  Session,
  User,
  UserNotFoundError,
  UsernameConflictError,
} from '@repo/spec-api/domains/auth/schema.ts';

import { AuthDatabase } from '#src/domains/auth/database/index.ts';

class SessionRow extends Schema.Struct({
  id: Session.fields.id,
  userId: User.fields.id,
  tokenHash: Schema.NonEmptyString,
  deviceName: Device.fields.name,
  createdAt: Device.fields.createdAt,
  lastUsedAt: Device.fields.lastUsedAt,
}) {}

const PasswordHash = Schema.RedactedFromValue(Schema.NonEmptyString);

export class AuthRepository extends Context.Service<AuthRepository>()(
  '@repo/server/domains/auth/repository/AuthRepository',
  {
    make: Effect.gen(function* () {
      const sql = yield* AuthDatabase;

      const queries = {
        hasAdmin: SqlSchema.findOne({
          Request: Schema.Void,
          Result: Schema.Struct({ exists: Schema.BooleanFromBit }),
          execute: () => sql`
            select
              exists (
                select
                  1
                from
                  "user"
                where
                  role = 'admin'
              ) as "exists"
          `,
        }),

        listUsers: SqlSchema.findAll({
          Request: Schema.Struct({
            cursor: Schema.Option(User.fields.id),
            limit: Schema.Natural,
          }),
          Result: User,
          execute: ({ cursor, limit }) => sql`
            select
              id,
              username,
              name,
              role
            from
              "user" ${Option.match(cursor, {
                onNone: () => sql.literal(''),
                onSome: (id) => sql`
                  where
                    id > ${id}
                `,
              })}
            order by
              id
            limit
              ${limit}
          `,
        }),

        getUserByUsername: SqlSchema.findOneOption({
          Request: Schema.Struct({ username: Schema.String }),
          Result: Schema.Struct({ ...User.fields, passwordHash: PasswordHash }),
          execute: ({ username }) => sql`
            select
              id,
              username,
              name,
              role,
              "passwordHash"
            from
              "user"
            where
              username = ${username}
          `,
        }),

        getUserById: SqlSchema.findOneOption({
          Request: Schema.Struct({ id: User.fields.id }),
          Result: Schema.Struct({ ...User.fields, passwordHash: PasswordHash }),
          execute: ({ id }) => sql`
            select
              id,
              username,
              name,
              role,
              "passwordHash"
            from
              "user"
            where
              id = ${id}
          `,
        }),

        createUser: SqlSchema.findOne({
          Request: Schema.Struct({ ...User.fields, passwordHash: PasswordHash }),
          Result: User,
          execute: (user) => sql`
            insert into
              "user" ${sql.insert(user)}
            returning
              id,
              username,
              name,
              role
          `,
        }),

        updateUser: SqlSchema.findOne({
          Request: User,
          Result: User,
          execute: ({ id, ...user }) => sql`
            update "user"
            set
              ${sql.update(user)}
            where
              id = ${id}
            returning
              id,
              username,
              name,
              role
          `,
        }),

        updatePassword: SqlSchema.findOne({
          Request: Schema.Struct({ id: User.fields.id, passwordHash: PasswordHash }),
          Result: Schema.Struct({ id: User.fields.id }),
          execute: ({ id, passwordHash }) => sql`
            update "user"
            set
              "passwordHash" = ${passwordHash}
            where
              id = ${id}
            returning
              id
          `,
        }),

        deleteUser: SqlSchema.void({
          Request: Schema.Struct({ id: User.fields.id }),
          execute: ({ id }) => sql`
            delete from "user"
            where
              id = ${id}
          `,
        }),

        getSession: SqlSchema.findOneOption({
          Request: Schema.Struct({
            tokenHash: SessionRow.fields.tokenHash,
            usedAfter: SessionRow.fields.lastUsedAt,
          }),
          Result: Schema.Struct({
            ...User.fields,
            sessionId: SessionRow.fields.id,
            lastUsedAt: SessionRow.fields.lastUsedAt,
          }),
          execute: ({ tokenHash, usedAfter }) => sql`
            select
              s.id as "sessionId",
              s."lastUsedAt",
              u.id,
              u.username,
              u.name,
              u.role
            from
              "session" as s
              inner join "user" as u on u.id = s."userId"
            where
              s."tokenHash" = ${tokenHash}
              and s."lastUsedAt" > ${usedAfter}
          `,
        }),

        listSessions: SqlSchema.findAll({
          Request: Schema.Struct({
            userId: SessionRow.fields.userId,
            usedAfter: SessionRow.fields.lastUsedAt,
            cursor: Schema.Option(SessionRow.fields.id),
            limit: Schema.Natural,
          }),
          Result: Device,
          execute: ({ userId, usedAfter, cursor, limit }) => sql`
            select
              id,
              "deviceName" as name,
              "createdAt",
              "lastUsedAt"
            from
              "session"
            where
              "userId" = ${userId}
              and "lastUsedAt" > ${usedAfter} ${Option.match(cursor, {
                onNone: () => sql.literal(''),
                onSome: (id) => sql`
                  and id < ${id}
                `,
              })}
            order by
              id desc
            limit
              ${limit}
          `,
        }),

        createSession: SqlSchema.void({
          Request: SessionRow,
          execute: (session) => sql`
            insert into
              "session" ${sql.insert(session)}
          `,
        }),

        touchSession: SqlSchema.void({
          Request: Schema.Struct({
            id: SessionRow.fields.id,
            lastUsedAt: SessionRow.fields.lastUsedAt,
          }),
          execute: ({ id, lastUsedAt }) => sql`
            update "session"
            set
              "lastUsedAt" = ${lastUsedAt}
            where
              id = ${id}
          `,
        }),

        deleteSession: SqlSchema.void({
          Request: Schema.Struct({
            id: SessionRow.fields.id,
            userId: SessionRow.fields.userId,
          }),
          execute: ({ id, userId }) => sql`
            delete from "session"
            where
              id = ${id}
              and "userId" = ${userId}
          `,
        }),

        deleteSessions: SqlSchema.void({
          Request: Schema.Struct({ userId: SessionRow.fields.userId }),
          execute: ({ userId }) => sql`
            delete from "session"
            where
              "userId" = ${userId}
          `,
        }),

        deleteOtherSessions: SqlSchema.void({
          Request: Schema.Struct({
            id: SessionRow.fields.id,
            userId: SessionRow.fields.userId,
          }),
          execute: ({ id, userId }) => sql`
            delete from "session"
            where
              "userId" = ${userId}
              and id <> ${id}
          `,
        }),
      };

      return {
        hasAdmin: queries.hasAdmin().pipe(
          Effect.map(({ exists }) => exists),
          Effect.orDie
        ),
        listUsers: (request: Parameters<typeof queries.listUsers>[0]) =>
          queries.listUsers(request).pipe(Effect.orDie),
        getUserByUsername: (request: Parameters<typeof queries.getUserByUsername>[0]) =>
          queries
            .getUserByUsername(request)
            .pipe(
              Effect.map(Option.map(({ passwordHash, ...user }) => ({ passwordHash, user }))),
              Effect.orDie
            ),
        getUserById: (request: Parameters<typeof queries.getUserById>[0]) =>
          queries
            .getUserById(request)
            .pipe(
              Effect.map(Option.map(({ passwordHash, ...user }) => ({ passwordHash, user }))),
              Effect.orDie
            ),
        createUser: (request: Parameters<typeof queries.createUser>[0]) =>
          queries.createUser(request).pipe(
            Effect.catchReason('SqlError', 'UniqueViolation', () =>
              UsernameConflictError.make({ username: request.username })
            ),
            Effect.catchTags({
              NoSuchElementError: Effect.die,
              SchemaError: Effect.die,
              SqlError: Effect.die,
            })
          ),
        updateUser: (request: Parameters<typeof queries.updateUser>[0]) =>
          queries.updateUser(request).pipe(
            Effect.catchReason('SqlError', 'UniqueViolation', () =>
              UsernameConflictError.make({ username: request.username })
            ),
            Effect.catchTags({
              NoSuchElementError: () => UserNotFoundError.make({ id: request.id }),
              SchemaError: Effect.die,
              SqlError: Effect.die,
            })
          ),
        updatePassword: (request: Parameters<typeof queries.updatePassword>[0]) =>
          queries.updatePassword(request).pipe(
            Effect.catchTags({
              NoSuchElementError: () => UserNotFoundError.make({ id: request.id }),
              SchemaError: Effect.die,
              SqlError: Effect.die,
            })
          ),
        deleteUser: (request: Parameters<typeof queries.deleteUser>[0]) =>
          queries.deleteUser(request).pipe(Effect.orDie),
        getSession: (request: Parameters<typeof queries.getSession>[0]) =>
          queries.getSession(request).pipe(Effect.orDie),
        listSessions: (request: Parameters<typeof queries.listSessions>[0]) =>
          queries.listSessions(request).pipe(Effect.orDie),
        createSession: (request: Parameters<typeof queries.createSession>[0]) =>
          queries.createSession(request).pipe(Effect.orDie),
        touchSession: (request: Parameters<typeof queries.touchSession>[0]) =>
          queries.touchSession(request).pipe(Effect.orDie),
        deleteSession: (request: Parameters<typeof queries.deleteSession>[0]) =>
          queries.deleteSession(request).pipe(Effect.orDie),
        deleteSessions: (request: Parameters<typeof queries.deleteSessions>[0]) =>
          queries.deleteSessions(request).pipe(Effect.orDie),
        deleteOtherSessions: (request: Parameters<typeof queries.deleteOtherSessions>[0]) =>
          queries.deleteOtherSessions(request).pipe(Effect.orDie),
      };
    }),
  }
) {
  public static readonly layerNoDeps = Layer.effect(this, this.make);

  public static readonly layer = this.layerNoDeps.pipe(Layer.provide(AuthDatabase.layer));
}
