import { betterAuth } from 'better-auth';
import type { BetterAuthOptions } from 'better-auth';
import { isAPIError } from 'better-auth/api';
import { testUtils } from 'better-auth/plugins';
import { admin } from 'better-auth/plugins/admin';
import { bearer } from 'better-auth/plugins/bearer';
import { username } from 'better-auth/plugins/username';
import { Context, Duration, Effect, Option, Redacted, Schema } from 'effect';
import { SecureRandom } from 'effect/crypto';

import { authRoles } from '#src/roles.ts';
import {
  AuthRequestError,
  AuthSession,
  AuthUser,
  AuthUserResponse,
  AuthUsersPage,
  InvalidSetupCodeError,
  SignUpClosedError,
} from '#src/shared.ts';
import type {
  AuthCreateUserInput,
  AuthListUsersInput,
  AuthSetRoleInput,
  AuthSignInInput,
  AuthSignUpInput,
  AuthUpdateUserInput,
} from '#src/shared.ts';

const signUpClosed = {
  error: 'SIGN_UP_CLOSED',
  errorDescription: 'Only the first user can sign up',
};

const createServerAuthClient = (config: {
  secret: NonNullable<BetterAuthOptions['secret']>;
  database: {
    readonly close: () => void;
    readonly prepare: (sql: unknown) => {
      readonly reader: boolean;
      readonly all: (parameters: ReadonlyArray<unknown>) => Array<unknown>;
      readonly run: (parameters: ReadonlyArray<unknown>) => {
        readonly changes: number | bigint;
        readonly lastInsertRowid: number | bigint;
      };
      readonly iterate: (parameters: ReadonlyArray<unknown>) => IterableIterator<unknown>;
    };
    readonly aggregate: (name: unknown, options: unknown) => void;
  };
  logger: BetterAuthOptions['logger'];
}) =>
  betterAuth({
    appName: 'Voel',
    secret: config.secret,
    advanced: { database: { joins: true } },
    emailAndPassword: { enabled: true, autoSignIn: true },
    user: {
      validateUserInfo: async ({ source }, { context }) => {
        if (
          source.method === 'email-password' &&
          (await context.internalAdapter.countTotalUsers()) > 0
        ) {
          return signUpClosed;
        }

        return void 0;
      },
    },
    telemetry: { enabled: false },
    logger: config.logger,
    session: {
      expiresIn: Duration.toSeconds(Duration.days(90)),
      updateAge: Duration.toSeconds(Duration.days(1)),
    },
    database: config.database,
    plugins: [
      bearer(),
      username({ displayUsername: false }),
      admin({ roles: authRoles, defaultRole: 'under18' as const, adminRoles: ['admin' as const] }),
      {
        id: 'voel-init',
        init: (ctx) => ({
          options: {
            databaseHooks: {
              user: {
                create: {
                  before: async (user) => {
                    const userCount = await ctx.internalAdapter.countTotalUsers();

                    if (userCount === 0) {
                      return { data: { ...user, role: 'admin' } };
                    }

                    return { data: user };
                  },
                },
              },
            },
          },
        }),
      },
      testUtils(),
    ],
  });

class BetterAuthServerClientInitializationError extends Schema.TaggedError<
  BetterAuthServerClientInitializationError,
  { readonly brand: unique symbol }
>('@repo/auth-api/server/BetterAuthServerClientInitializationError')(
  'BetterAuthServerClientInitializationError',
  { error: Schema.Unknown }
) {}

const generateSetupCode = Effect.gen(function* () {
  const random = yield* SecureRandom.SecureRandom;
  const value = yield* random.intBetween(1_000_000_000, 9_999_999_999);
  const code = String(value);

  yield* Effect.logInfo(`Setup code for creating the first Voel admin: ${code}`);

  return Redacted.make(code);
});

type SessionToken = (typeof AuthSession.Type)['session']['token'];

const bearerHeaders = (token: SessionToken) => ({ authorization: `Bearer ${token}` });

const userAgentHeaders = Option.match({
  onNone: () => ({}),
  onSome: (userAgent: string) => ({ 'user-agent': userAgent }),
});

class BetterAuthRefusal extends Schema.Struct({
  code: AuthRequestError.fields.code,
  message: AuthRequestError.fields.message,
}) {
  public static readonly decodeUnknownEffect = Schema.decodeUnknownEffect(this);
}

class BetterAuthCallError extends Schema.TaggedError<
  BetterAuthCallError,
  { readonly brand: unique symbol }
>('@repo/auth-api/server/BetterAuthCallError')('BetterAuthCallError', {
  cause: Schema.Defect(),
}) {}

const request = <Result extends Schema.Constraint>({
  Result,
  execute,
}: {
  readonly Result: Result;
  readonly execute: () => Promise<unknown>;
}) =>
  Effect.tryPromise({
    try: execute,
    catch: (cause) => BetterAuthCallError.make({ cause }),
  }).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Result)),
    Effect.catchTags({
      SchemaError: Effect.die,
      BetterAuthCallError: ({ cause }) =>
        isAPIError(cause) && cause.statusCode < 500
          ? Effect.flatMap(
              Effect.orDie(BetterAuthRefusal.decodeUnknownEffect(cause.body)),
              (refusal) => AuthRequestError.make(refusal)
            )
          : Effect.die(cause),
    })
  );

export class AuthServerClient extends Context.Service<AuthServerClient>()(
  '@repo/auth-api/server/AuthServerClient',
  {
    make: Effect.fnUntraced(function* (config: Parameters<typeof createServerAuthClient>[0]) {
      const client = yield* Effect.try({
        try: () => createServerAuthClient(config),
        catch: (error) => BetterAuthServerClientInitializationError.make({ error }),
      });

      const context = Effect.promise(async () => client.$context);

      const hasUsers = context.pipe(
        Effect.flatMap(({ internalAdapter }) =>
          Effect.promise(async () => internalAdapter.countTotalUsers())
        ),
        Effect.map((count) => count > 0)
      );

      const setupCode = yield* Effect.when(
        generateSetupCode,
        Effect.map(hasUsers, (isSetUp) => !isSetUp)
      );

      return {
        $context: context,
        hasUsers,

        signUp: Effect.fnUntraced(function* ({
          input: { setupCode: enteredCode, ...body },
          userAgent,
        }: {
          readonly input: typeof AuthSignUpInput.Type;
          readonly userAgent: Option.Option<string>;
        }) {
          const isSetUp = yield* hasUsers;

          if (Option.isNone(setupCode) || isSetUp) {
            return yield* SignUpClosedError.make({});
          }

          if (enteredCode !== Redacted.value(setupCode.value)) {
            return yield* InvalidSetupCodeError.make({});
          }

          return yield* request({
            Result: AuthUserResponse,
            execute: async () =>
              client.api.signUpEmail({ body, headers: userAgentHeaders(userAgent) }),
          }).pipe(
            Effect.catchIf(
              ({ code }) => code === signUpClosed.error,
              () => SignUpClosedError.make({})
            )
          );
        }),

        signIn: ({
          input,
          userAgent,
        }: {
          readonly input: typeof AuthSignInInput.Type;
          readonly userAgent: Option.Option<string>;
        }) =>
          request({
            Result: AuthUserResponse,
            execute: async () =>
              client.api.signInUsername({ body: input, headers: userAgentHeaders(userAgent) }),
          }),

        getSession: (authorization: string) =>
          Effect.tryPromise({
            try: async () => client.api.getSession({ headers: { authorization } }),
            catch: (cause) => BetterAuthCallError.make({ cause }),
          }).pipe(
            Effect.flatMap(AuthSession.decodeUnknownNullable),
            Effect.catchTags({
              SchemaError: Effect.die,
              // Better Auth throws this when the session is deleted while it's being renewed.
              BetterAuthCallError: ({ cause }) =>
                isAPIError(cause) && cause.statusCode === 401
                  ? Effect.succeedNone
                  : Effect.die(cause),
            })
          ),

        // Better Auth's own sign-out reports success even when deleting the session fails.
        signOut: (token: SessionToken) =>
          request({
            Result: Schema.Struct({ status: Schema.Literal(true) }),
            execute: async () =>
              client.api.revokeSession({ body: { token }, headers: bearerHeaders(token) }),
          }).pipe(Effect.orDie, Effect.asVoid),

        createUser: ({
          token,
          input: { username: newUsername, ...user },
        }: {
          readonly token: SessionToken;
          readonly input: typeof AuthCreateUserInput.Type;
        }) =>
          request({
            Result: Schema.Struct({ user: AuthUser }),
            execute: async () =>
              client.api.createUser({
                body: { ...user, data: { username: newUsername } },
                headers: bearerHeaders(token),
              }),
          }).pipe(Effect.map(({ user: created }) => created)),

        updateUser: ({
          token,
          userId,
          input,
        }: {
          readonly token: SessionToken;
          readonly userId: typeof AuthUser.fields.id.Type;
          readonly input: typeof AuthUpdateUserInput.Type;
        }) =>
          request({
            Result: AuthUser,
            execute: async () =>
              client.api.adminUpdateUser({
                body: { userId, data: input },
                headers: bearerHeaders(token),
              }),
          }),

        setRole: ({
          token,
          userId,
          input,
        }: {
          readonly token: SessionToken;
          readonly userId: typeof AuthUser.fields.id.Type;
          readonly input: typeof AuthSetRoleInput.Type;
        }) =>
          request({
            Result: Schema.Struct({ user: AuthUser }),
            execute: async () =>
              client.api.setRole({ body: { userId, ...input }, headers: bearerHeaders(token) }),
          }).pipe(Effect.map(({ user }) => user)),

        listUsers: ({
          token,
          input,
        }: {
          readonly token: SessionToken;
          readonly input: typeof AuthListUsersInput.Type;
        }) =>
          request({
            Result: AuthUsersPage,
            execute: async () =>
              client.api.listUsers({ query: input, headers: bearerHeaders(token) }),
          }),
      };
    }),
  }
) {}
