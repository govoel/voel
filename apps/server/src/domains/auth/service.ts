import { BunCrypto } from '@effect/platform-bun';
import { Context, DateTime, Effect, Layer, Option, Redacted } from 'effect';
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
  CreateUserInput,
  SignInInput,
  SignUpInput,
} from '@repo/spec-api/domains/auth/schema.ts';

import { AuthDatabase } from '#src/domains/auth/database/index.ts';
import { AuthRepository } from '#src/domains/auth/repository.ts';

const PasswordLayer = Password.layer({ algorithm: Kdf.argon2id() });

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
          Effect.map((code) => `${code}`),
          Effect.tap((code) =>
            Effect.logInfo(`Setup code for creating the first Voel admin: ${code}`)
          )
        ),
        Effect.map(repository.hasAdmin, (hasAdmin) => !hasAdmin)
      );

      const hashToken = (token: Redacted.Redacted) =>
        digest.digestHex(Digest.sha256, new TextEncoder().encode(Redacted.value(token)));

      const createUser = Effect.fnUntraced(function* ({
        password,
        ...user
      }: typeof CreateUserInput.Type) {
        const id = yield* Effect.map(random.uuidV7(), (uuid) => User.fields.id.make(uuid));
        const passwordHash = yield* Effect.orDie(passwords.hash(password));

        return yield* repository.createUser({ ...user, id, passwordHash });
      });

      const createSession = Effect.fnUntraced(function* (user: typeof User.Type) {
        const id = yield* Effect.map(random.uuidV7(), (uuid) => Session.fields.id.make(uuid));
        const secret = yield* random.randomBytes(32);
        const token = Redacted.make(Base64Url.encode(secret));
        const tokenHash = yield* hashToken(token);
        const now = yield* DateTime.now;

        yield* repository.createSession({
          id,
          userId: user.id,
          tokenHash,
          expiresAt: DateTime.add(now, { days: 90 }),
        });

        return { token, user };
      });

      return {
        hasAdmin: repository.hasAdmin,
        listUsers: repository.listUsers,
        createUser,

        signUp: Effect.fnUntraced(
          function* ({ setupCode: enteredCode, ...input }: typeof SignUpInput.Type) {
            if (Option.isNone(setupCode) || (yield* repository.hasAdmin)) {
              return yield* SignUpClosedError.make({});
            }

            if (enteredCode !== setupCode.value) {
              return yield* InvalidSetupCodeError.make({});
            }

            const admin = yield* createUser({
              ...input,
              role: User.fields.role.make('admin'),
            }).pipe(Effect.catchTags({ UsernameConflictError: Effect.die }));

            return yield* createSession(admin);
          },
          sql.withTransaction,
          Effect.catchTags({ SqlError: Effect.die })
        ),

        signIn: Effect.fnUntraced(function* ({ username, password }: typeof SignInInput.Type) {
          const account = yield* repository.getUserByUsername({ username });

          // Hashing for an unknown username takes as long as checking a wrong password.
          const isValid = yield* Option.match(account, {
            onNone: () => Effect.as(passwords.hash(password), false),
            onSome: ({ passwordHash }) => passwords.verify(password, passwordHash),
          }).pipe(Effect.orDie);

          if (Option.isNone(account) || !isValid) {
            return yield* InvalidCredentialsError.make({});
          }

          const { passwordHash: _, ...user } = account.value;

          return yield* createSession(user);
        }),

        authenticate: Effect.fnUntraced(function* (token: Redacted.Redacted) {
          const now = yield* DateTime.now;
          const tokenHash = yield* hashToken(token);
          const session = yield* repository.getSession({ tokenHash, now });

          if (Option.isNone(session)) {
            return yield* UnauthorizedError.make({});
          }

          const { sessionId: id, expiresAt, ...user } = session.value;

          if (DateTime.isLessThan(expiresAt, DateTime.add(now, { days: 89 }))) {
            yield* repository.renewSession({ id, expiresAt: DateTime.add(now, { days: 90 }) });
          }

          return { id, user };
        }),

        signOut: ({ id }: typeof Session.Type) => repository.deleteSession({ id }),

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
    Layer.provide(PasswordLayer),
    Layer.provide(BunCrypto.layer)
  );

  public static readonly layer = this.layerNoDeps.pipe(
    Layer.provide([AuthDatabase.layer, AuthRepository.layer])
  );
}
