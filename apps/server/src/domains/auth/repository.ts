import { Context, Effect, Layer, Option, Schema, flow } from 'effect';
import { SqlSchema } from 'effect/sql';

import {
  Device,
  User,
  UserNotFoundError,
  UsernameConflictError,
} from '@repo/spec-api/domains/auth/schema.ts';

import { AuthDatabase } from '#src/domains/auth/database/index.ts';

class UserRow extends Schema.Struct({
  ...User.fields,
  passwordHash: Schema.RedactedFromValue(Schema.NonEmptyString),
}) {}

class SessionRow extends Schema.Struct({
  id: Device.fields.id,
  userId: User.fields.id,
  tokenHash: Schema.NonEmptyString,
  deviceName: Device.fields.name,
  createdAt: Device.fields.createdAt,
  lastUsedAt: Device.fields.lastUsedAt,
}) {}

export class AuthRepository extends Context.Service<AuthRepository>()(
  '@repo/server/domains/auth/repository/AuthRepository',
  {
    make: Effect.gen(function* () {
      const sql = yield* AuthDatabase;

      const userSelection = sql`
        id,
        username,
        name,
        role
      `;

      return {
        hasAdmin: SqlSchema.findOne({
          Request: Schema.Void,
          Result: Schema.Struct({ hasAdmin: Schema.BooleanFromBit }),
          execute: () => sql`
            select
              exists (
                select
                  1
                from
                  "user"
                where
                  role = 'admin'
              ) as "hasAdmin"
          `,
        })().pipe(
          Effect.map(({ hasAdmin }) => hasAdmin),
          Effect.orDie
        ),

        listUsers: flow(
          SqlSchema.findAll({
            Request: Schema.Struct({
              cursor: Schema.Option(User.fields.id),
              limit: Schema.Natural,
            }),
            Result: User,
            execute: ({ cursor, limit }) => sql`
              select
                ${userSelection}
              from
                "user" ${Option.match(cursor, {
                  onNone: () => sql.literal(''),
                  onSome: (id) => sql`
                    where
                      id >= ${id}
                  `,
                })}
              order by
                id
              limit
                ${limit}
            `,
          }),
          Effect.orDie
        ),

        getUserById: flow(
          SqlSchema.findOneOption({
            Request: User.fields.id,
            Result: UserRow,
            execute: (id) => sql`
              select
                ${userSelection},
                "passwordHash"
              from
                "user"
              where
                id = ${id}
            `,
          }),
          Effect.orDie
        ),

        getUserByUsername: flow(
          SqlSchema.findOneOption({
            Request: Schema.String,
            Result: UserRow,
            execute: (username) => sql`
              select
                ${userSelection},
                "passwordHash"
              from
                "user"
              where
                username = ${username}
            `,
          }),
          Effect.orDie
        ),

        createUser: flow(
          SqlSchema.findOne({
            Request: UserRow,
            Result: User,
            execute: (user) => sql`
              insert into
                "user" ${sql.insert(user)}
              returning
                ${userSelection}
            `,
          }),
          Effect.catchReason('SqlError', 'UniqueViolation', () => UsernameConflictError.make({})),
          Effect.catchTags({
            NoSuchElementError: Effect.die,
            SchemaError: Effect.die,
            SqlError: Effect.die,
          })
        ),

        updateUser: flow(
          SqlSchema.findOne({
            Request: User,
            Result: User,
            execute: ({ id, ...user }) => sql`
              update "user"
              set
                ${sql.update(user)}
              where
                id = ${id}
              returning
                ${userSelection}
            `,
          }),
          Effect.catchReason('SqlError', 'UniqueViolation', () => UsernameConflictError.make({})),
          Effect.catchTags({
            NoSuchElementError: () => UserNotFoundError.make({}),
            SchemaError: Effect.die,
            SqlError: Effect.die,
          })
        ),

        updatePassword: flow(
          SqlSchema.findOne({
            Request: Schema.Struct({
              id: UserRow.fields.id,
              passwordHash: UserRow.fields.passwordHash,
            }),
            Result: Schema.Struct({ id: UserRow.fields.id }),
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
          Effect.catchTags({
            NoSuchElementError: () => UserNotFoundError.make({}),
            SchemaError: Effect.die,
            SqlError: Effect.die,
          })
        ),

        deleteUser: flow(
          SqlSchema.void({
            Request: User.fields.id,
            execute: (id) => sql`
              delete from "user"
              where
                id = ${id}
            `,
          }),
          Effect.orDie
        ),

        getSession: flow(
          SqlSchema.findOneOption({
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
          Effect.orDie
        ),

        listSessions: flow(
          SqlSchema.findAll({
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
                    and id <= ${id}
                  `,
                })}
              order by
                id desc
              limit
                ${limit}
            `,
          }),
          Effect.orDie
        ),

        createSession: flow(
          SqlSchema.void({
            Request: SessionRow,
            execute: (session) => sql`
              insert into
                "session" ${sql.insert(session)}
            `,
          }),
          Effect.orDie
        ),

        touchSession: flow(
          SqlSchema.void({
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
          Effect.orDie
        ),

        deleteSession: flow(
          SqlSchema.void({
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
          Effect.orDie
        ),

        deleteSessions: flow(
          SqlSchema.void({
            Request: Schema.Struct({
              userId: SessionRow.fields.userId,
              except: Schema.Option(SessionRow.fields.id),
            }),
            execute: ({ userId, except }) => sql`
              delete from "session"
              where
                "userId" = ${userId} ${Option.match(except, {
                  onNone: () => sql.literal(''),
                  onSome: (id) => sql`
                    and id <> ${id}
                  `,
                })}
            `,
          }),
          Effect.orDie
        ),
      };
    }),
  }
) {
  public static readonly layerNoDeps = Layer.effect(this, this.make);

  public static readonly layer = this.layerNoDeps.pipe(Layer.provide(AuthDatabase.layer));
}
