import { BunCrypto } from '@effect/platform-bun';
import { Array, Context, DateTime, Effect, Equal, Layer, Option, Redacted } from 'effect';
import { Digest, Kdf, Password, SecureRandom } from 'effect/crypto';
import { Base64Url } from 'effect/encoding';

import {
  InvalidCredentialsError,
  InvalidSetupCodeError,
  LastAdminError,
  Session,
  SignUpClosedError,
  UnauthorizedError,
  User,
} from '@repo/spec-api/domains/auth/schema.ts';
import type {
  ChangePasswordInput,
  CreateUserInput,
  Device,
  ResetPasswordInput,
  SignInInput,
  SignUpInput,
} from '@repo/spec-api/domains/auth/schema.ts';

import { AuthDatabase } from '#src/domains/auth/database/index.ts';
import { AuthRepository } from '#src/domains/auth/repository.ts';

const expiryCutoff = DateTime.subtract({ days: 90 });

const toPage = <Row extends { readonly id: unknown }>({
  rows,
  limit,
}: {
  readonly rows: ReadonlyArray<Row>;
  readonly limit: number;
}) => {
  const items = Array.take(rows, limit);

  return {
    items,
    nextCursor:
      rows.length > limit
        ? Option.map(Array.last(items), ({ id }): Row['id'] => id)
        : Option.none<Row['id']>(),
  };
};

export class AuthService extends Context.Service<AuthService>()(
  '@repo/server/domains/auth/service/AuthService',
  {
    make: Effect.gen(function* () {
      const sql = yield* AuthDatabase;
      const repository = yield* AuthRepository;
      const passwords = yield* Password.Password;
      const random = yield* SecureRandom.SecureRandom;
      const digest = yield* Digest.Digest;

      const setupCode = yield* Effect.when(
        random.intBetween(1_000_000_000, 9_999_999_999).pipe(
          Effect.tap((code) =>
            Effect.logInfo(`Setup code for creating the first Voel admin: ${code}`)
          ),
          Effect.map((code) => Redacted.make(`${code}`))
        ),
        Effect.map(repository.hasAdmin, (hasAdmin) => !hasAdmin)
      );

      const hashToken = (token: Redacted.Redacted) =>
        digest.digestHex(Digest.sha256, new TextEncoder().encode(Redacted.value(token)));

      const hashPassword = (password: Redacted.Redacted) =>
        passwords.hash(password).pipe(Effect.map(Redacted.make), Effect.orDie);

      const verifyPassword = (password: Redacted.Redacted, hash: Redacted.Redacted) =>
        Effect.orDie(passwords.verify(password, Redacted.value(hash)));

      const createUser = Effect.fnUntraced(function* ({
        password,
        ...user
      }: typeof CreateUserInput.Type) {
        const id = yield* Effect.map(random.uuidV7(), (uuid) => User.fields.id.make(uuid));
        const passwordHash = yield* hashPassword(password);

        return yield* repository.createUser({ ...user, id, passwordHash });
      });

      const createSession = Effect.fnUntraced(function* ({
        user,
        deviceName,
      }: {
        readonly user: typeof User.Type;
        readonly deviceName: typeof Device.Type.name;
      }) {
        const id = yield* Effect.map(random.uuidV7(), (uuid) => Session.fields.id.make(uuid));
        const secret = yield* random.randomBytes(32);
        const token = Redacted.make(Base64Url.encode(secret));
        const tokenHash = yield* hashToken(token);
        const now = yield* DateTime.now;

        yield* repository.createSession({
          id,
          userId: user.id,
          tokenHash,
          deviceName,
          createdAt: now,
          lastUsedAt: now,
        });

        return { token, user };
      });

      return {
        hasAdmin: repository.hasAdmin,
        listUsers: ({ cursor, limit }: Parameters<typeof repository.listUsers>[0]) =>
          repository
            .listUsers({ cursor, limit: limit + 1 })
            .pipe(Effect.map((rows) => toPage({ rows, limit }))),
        createUser,

        signUp: Effect.fnUntraced(
          function* ({ setupCode: enteredCode, deviceName, ...input }: typeof SignUpInput.Type) {
            if (Option.isNone(setupCode) || (yield* repository.hasAdmin)) {
              return yield* SignUpClosedError.make({});
            }

            if (!Equal.equals(enteredCode, setupCode.value)) {
              return yield* InvalidSetupCodeError.make({});
            }

            const admin = yield* createUser({
              ...input,
              role: User.fields.role.make('admin'),
            }).pipe(Effect.catchTags({ UsernameConflictError: Effect.die }));

            return yield* createSession({ user: admin, deviceName });
          },
          sql.withTransaction,
          Effect.catchTags({ SqlError: Effect.die })
        ),

        signIn: Effect.fnUntraced(function* ({
          username,
          password,
          deviceName,
        }: typeof SignInInput.Type) {
          const account = yield* repository.getUserByUsername({ username });

          // Hashing for an unknown username takes as long as checking a wrong password.
          const isValid = yield* Option.match(account, {
            onNone: () => Effect.as(hashPassword(password), false),
            onSome: ({ passwordHash }) => verifyPassword(password, passwordHash),
          });

          if (Option.isNone(account) || !isValid) {
            return yield* InvalidCredentialsError.make({});
          }

          // The password can change while the old one is being checked.
          return yield* repository.getUserById({ id: account.value.user.id }).pipe(
            Effect.flatMap(Effect.fromOption),
            Effect.filterOrFail(
              ({ passwordHash }) => Equal.equals(passwordHash, account.value.passwordHash),
              () => InvalidCredentialsError.make({})
            ),
            Effect.flatMap(({ user }) => createSession({ user, deviceName })),
            sql.withTransaction,
            Effect.catchTags({
              NoSuchElementError: () => InvalidCredentialsError.make({}),
              SqlError: Effect.die,
            })
          );
        }),

        authenticate: Effect.fnUntraced(function* (token: Redacted.Redacted) {
          const now = yield* DateTime.now;
          const tokenHash = yield* hashToken(token);

          const session = yield* repository.getSession({
            tokenHash,
            usedAfter: expiryCutoff(now),
          });

          if (Option.isNone(session)) {
            return yield* UnauthorizedError.make({});
          }

          const { sessionId: id, lastUsedAt, ...user } = session.value;

          if (DateTime.isLessThan(lastUsedAt, DateTime.subtract(now, { hours: 1 }))) {
            yield* repository.touchSession({
              id,
              lastUsedAt: now,
            });
          }

          return { id, user };
        }),

        listDevices: Effect.fnUntraced(function* ({
          userId,
          cursor,
          limit,
        }: Omit<Parameters<typeof repository.listSessions>[0], 'usedAfter'>) {
          const now = yield* DateTime.now;

          const rows = yield* repository.listSessions({
            userId,
            usedAfter: expiryCutoff(now),
            cursor,
            limit: limit + 1,
          });

          return toPage({ rows, limit });
        }),

        revokeDevice: repository.deleteSession,

        changePassword: Effect.fnUntraced(
          function* ({
            session,
            currentPassword,
            newPassword,
          }: typeof ChangePasswordInput.Type & { readonly session: typeof Session.Type }) {
            const account = yield* repository.getUserById({ id: session.user.id });

            const isValid =
              Option.isSome(account) &&
              (yield* verifyPassword(currentPassword, account.value.passwordHash));

            if (!isValid) {
              return yield* InvalidCredentialsError.make({});
            }

            const passwordHash = yield* hashPassword(newPassword);
            yield* repository.updatePassword({ id: session.user.id, passwordHash });

            return yield* repository.deleteOtherSessions({
              id: session.id,
              userId: session.user.id,
            });
          },
          sql.withTransaction,
          Effect.catchTags({ UserNotFoundError: Effect.die, SqlError: Effect.die })
        ),

        resetPassword: Effect.fnUntraced(function* ({
          id,
          password,
        }: typeof ResetPasswordInput.Type & Pick<typeof User.Type, 'id'>) {
          const passwordHash = yield* hashPassword(password);

          return yield* repository
            .updatePassword({ id, passwordHash })
            .pipe(
              Effect.andThen(repository.deleteSessions({ userId: id })),
              sql.withTransaction,
              Effect.catchTags({ SqlError: Effect.die })
            );
        }),

        deleteUser: Effect.fnUntraced(
          function* (request: Parameters<typeof repository.deleteUser>[0]) {
            yield* repository.deleteUser(request);

            if (!(yield* repository.hasAdmin)) {
              return yield* LastAdminError.make({});
            }

            return void 0;
          },
          sql.withTransaction,
          Effect.catchTags({ SqlError: Effect.die })
        ),

        updateUser: Effect.fnUntraced(
          function* (user: typeof User.Type) {
            const updated = yield* repository.updateUser(user);

            if (!(yield* repository.hasAdmin)) {
              return yield* LastAdminError.make({});
            }

            return updated;
          },
          sql.withTransaction,
          Effect.catchTags({ SqlError: Effect.die })
        ),
      };
    }),
  }
) {
  public static readonly layerNoDeps = Layer.effect(this, this.make).pipe(
    Layer.provide(BunCrypto.layer)
  );

  public static readonly layer = this.layerNoDeps.pipe(
    Layer.provide([
      AuthDatabase.layer,
      AuthRepository.layer,
      Password.layer({ algorithm: Kdf.argon2id() }).pipe(Layer.provide(BunCrypto.layer)),
    ])
  );
}
