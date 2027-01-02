import { BunCrypto } from '@effect/platform-bun';
import { Array, Context, DateTime, Effect, Layer, Option, Redacted, flow } from 'effect';
import { Digest, Kdf, Password, SecureRandom } from 'effect/crypto';
import { Base64Url } from 'effect/encoding';

import {
  Device,
  InvalidCredentialsError,
  InvalidSetupCodeError,
  LastAdminError,
  UnauthorizedError,
  User,
} from '@repo/spec-api/domains/auth/schema.ts';
import type {
  CreateUserInput,
  SignInInput,
  SignUpInput,
} from '@repo/spec-api/domains/auth/schema.ts';

import { AuthDatabase } from '#src/domains/auth/database/index.ts';
import { AuthRepository } from '#src/domains/auth/repository.ts';
import type { UserRow } from '#src/domains/auth/repository.ts';

const expiryCutoff = DateTime.subtract({ days: 90 });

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

      const hashPassword = flow(passwords.hash, Effect.map(Redacted.make), Effect.orDie);

      const checkPassword = Effect.fnUntraced(function* ({
        account,
        password,
      }: {
        readonly account: Option.Option<typeof UserRow.Type>;
        readonly password: Redacted.Redacted;
      }) {
        // Hashing for an unknown username takes as long as checking a wrong password.
        const isValid = yield* Option.match(account, {
          onNone: () => Effect.as(hashPassword(password), false),
          onSome: ({ passwordHash }) =>
            Effect.orDie(passwords.verify(password, Redacted.value(passwordHash))),
        });

        if (Option.isNone(account) || !isValid) {
          return yield* InvalidCredentialsError.make({});
        }

        return account.value;
      });

      const ensureAdminRemains = repository.hasAdmin.pipe(
        Effect.filterOrFail(
          (hasAdmin) => hasAdmin,
          () => LastAdminError.make({})
        )
      );

      const createUser = Effect.fnUntraced(function* ({
        password,
        ...user
      }: typeof CreateUserInput.Type) {
        const id = yield* random.uuidV7();
        const passwordHash = yield* hashPassword(password);

        return yield* repository.createUser({ ...user, id: User.fields.id.make(id), passwordHash });
      });

      const createSession = Effect.fnUntraced(function* ({
        user,
        deviceName,
      }: {
        readonly user: typeof User.Type;
        readonly deviceName: typeof Device.Type.name;
      }) {
        const id = yield* random.uuidV7();
        const secret = yield* random.randomBytes(32);
        const token = Redacted.make(Base64Url.encode(secret));
        const tokenHash = yield* hashToken(token);
        const now = yield* DateTime.now;

        yield* repository.createSession({
          id: Device.fields.id.make(id),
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

        signUp: Effect.fnUntraced(
          function* ({ setupCode: enteredCode, deviceName, ...input }: typeof SignUpInput.Type) {
            if (!Option.contains(setupCode, enteredCode) || (yield* repository.hasAdmin)) {
              return yield* InvalidSetupCodeError.make({});
            }

            const user = yield* createUser({ ...input, role: User.fields.role.make('admin') });

            return yield* createSession({ user, deviceName });
          },
          sql.withTransaction,
          Effect.catchTags({ UsernameConflictError: Effect.die, SqlError: Effect.die })
        ),

        signIn: Effect.fnUntraced(function* ({
          username,
          password,
          deviceName,
        }: typeof SignInInput.Type) {
          const account = yield* repository.getUserByUsername(username);
          const { passwordHash: _, ...user } = yield* checkPassword({ account, password });

          return yield* createSession({ user, deviceName });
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
            yield* repository.touchSession({ id, lastUsedAt: now });
          }

          return { id, user };
        }),

        revokeDevice: repository.deleteSession,

        listUsers: Effect.fnUntraced(function* ({
          cursor,
          limit,
        }: Parameters<typeof repository.listUsers>[0]) {
          const users = yield* repository.listUsers({ cursor, limit: limit + 1 });

          return {
            items: Array.take(users, limit),
            nextCursor: Option.map(Array.get(users, limit), ({ id }) => id),
          };
        }),

        createUser,

        updateUser: (user: typeof User.Type) =>
          repository
            .updateUser(user)
            .pipe(
              Effect.tap(ensureAdminRemains),
              sql.withTransaction,
              Effect.catchTags({ SqlError: Effect.die })
            ),

        deleteUser: (id: typeof User.Type.id) =>
          repository
            .deleteUser(id)
            .pipe(
              Effect.tap(ensureAdminRemains),
              sql.withTransaction,
              Effect.catchTags({ SqlError: Effect.die })
            ),
      };
    }),
  }
) {
  public static readonly layerNoDeps = Layer.effect(this, this.make);

  public static readonly layer = this.layerNoDeps.pipe(
    Layer.provide([
      AuthDatabase.layer,
      AuthRepository.layer,
      Password.layer({ algorithm: Kdf.argon2id() }).pipe(Layer.provideMerge(BunCrypto.layer)),
    ])
  );
}
