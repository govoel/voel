import { Effect, Layer, Match, Option, Redacted } from 'effect';
import { SecureRandom } from 'effect/crypto';
import { Headers, HttpEffect, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { HttpApiBuilder } from 'effect/http-api';

import { AuthServerClient } from '@repo/auth-api/server.ts';
import {
  AdminMiddleware,
  AuthApi,
  AuthMiddleware,
  CurrentSession,
  ForbiddenError,
  UnauthorizedError,
  protocolVersion,
} from '@repo/spec-api/domains/auth/http.ts';

import { version } from '#package.json' with { type: 'json' };
import { ApiConfig } from '#src/config.ts';
import { AuthDatabase } from '#src/domains/auth/database/index.ts';
import { loadServerId } from '#src/domains/auth/server-id.ts';

export const AuthLayerNoDeps = Layer.effect(
  AuthServerClient,
  Effect.gen(function* () {
    const config = yield* ApiConfig;
    const database = yield* AuthDatabase;

    const services = yield* Effect.context();
    const runtime = Effect.runSyncWith(services);

    return yield* AuthServerClient.make({
      secret: Redacted.value(config.auth.secret),
      database,
      logger: {
        log: (level, message, ...args) => {
          Match.value(level).pipe(
            Match.literalsExhaustive({
              debug: () => {
                runtime(Effect.logDebug(message, args));

                return void 0;
              },
              info: () => {
                runtime(Effect.logInfo(message, args));

                return void 0;
              },
              warn: () => {
                runtime(Effect.logWarning(message, args));

                return void 0;
              },
              error: () => {
                runtime(Effect.logError(message, args));

                return void 0;
              },
            })
          );
        },
      },
    });
  })
).pipe(Layer.provide(SecureRandom.layerWebCrypto));

export const AuthLayer = AuthLayerNoDeps.pipe(Layer.provide([ApiConfig.layer, AuthDatabase.layer]));

export const AuthMiddlewareLayerNoDeps = Layer.effect(
  AuthMiddleware,
  Effect.gen(function* () {
    const auth = yield* AuthServerClient;

    return AuthMiddleware.of(
      Effect.fnUntraced(function* (httpEffect) {
        const { headers } = yield* HttpServerRequest.HttpServerRequest;

        const session = yield* Option.match(Headers.get(headers, 'authorization'), {
          onNone: () => Effect.succeedNone,
          onSome: auth.getSession,
        });

        if (Option.isNone(session)) {
          return yield* UnauthorizedError.make({});
        }

        return yield* Effect.provideService(httpEffect, CurrentSession, session.value);
      })
    );
  })
);

export const AuthMiddlewareLayer = AuthMiddlewareLayerNoDeps.pipe(Layer.provide(AuthLayer));

const ServerHandlersLayerNoDeps = HttpApiBuilder.group(
  AuthApi,
  'server',
  Effect.fnUntraced(function* (handlers) {
    const auth = yield* AuthServerClient;
    const serverId = yield* loadServerId;

    return handlers.handle('info', () =>
      Effect.map(auth.hasUsers, (hasUsers) => ({
        server: 'voel' as const,
        serverId,
        version,
        protocol: protocolVersion,
        needsSetup: !hasUsers,
      }))
    );
  })
);

export const AdminMiddlewareLayerNoDeps = Layer.succeed(
  AdminMiddleware,
  AdminMiddleware.of(
    Effect.fnUntraced(function* (effect) {
      const session = yield* CurrentSession;

      if (session.user.role !== 'admin') {
        return yield* ForbiddenError.make({});
      }

      return yield* effect;
    })
  )
);

export const AdminMiddlewareLayer = AdminMiddlewareLayerNoDeps;

const AuthHandlersLayerNoDeps = HttpApiBuilder.group(
  AuthApi,
  'auth',
  Effect.fnUntraced(function* (handlers) {
    const auth = yield* AuthServerClient;

    return handlers
      .handle('signUp', ({ payload, request }) =>
        auth.signUp({ input: payload, userAgent: Headers.get(request.headers, 'user-agent') })
      )
      .handle('signIn', ({ payload, request }) =>
        auth.signIn({ input: payload, userAgent: Headers.get(request.headers, 'user-agent') })
      )
      .handle('getSession', () =>
        CurrentSession.pipe(
          Effect.tap(
            HttpEffect.appendPreResponseHandler((_request, response) =>
              Effect.succeed(HttpServerResponse.setHeader(response, 'cache-control', 'no-store'))
            )
          )
        )
      )
      .handle('signOut', () => CurrentSession.use(({ session }) => auth.signOut(session.token)));
  })
);

const UserHandlersLayerNoDeps = HttpApiBuilder.group(
  AuthApi,
  'users',
  Effect.fnUntraced(function* (handlers) {
    const auth = yield* AuthServerClient;

    return handlers
      .handle('list', ({ query }) =>
        CurrentSession.use(({ session: { token } }) => auth.listUsers({ token, input: query }))
      )
      .handle('create', ({ payload }) =>
        CurrentSession.use(({ session: { token } }) => auth.createUser({ token, input: payload }))
      )
      .handle('update', ({ params, payload }) =>
        CurrentSession.use(({ session: { token } }) =>
          auth.updateUser({ token, userId: params.id, input: payload })
        )
      )
      .handle('setRole', ({ params, payload }) =>
        CurrentSession.use(({ session: { token } }) =>
          auth.setRole({ token, userId: params.id, input: payload })
        )
      );
  })
);

export const AuthRoutesLayerNoDeps = HttpApiBuilder.layer(AuthApi).pipe(
  Layer.provide([ServerHandlersLayerNoDeps, AuthHandlersLayerNoDeps, UserHandlersLayerNoDeps])
);

export const AuthRoutesLayer = AuthRoutesLayerNoDeps.pipe(
  Layer.provide([AuthMiddlewareLayer, AdminMiddlewareLayer, AuthLayer, ApiConfig.layer])
);
