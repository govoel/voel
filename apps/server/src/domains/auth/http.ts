import { Effect, Layer, Match, Option, Redacted } from 'effect';
import { HttpEffect, HttpRouter, HttpServerRequest } from 'effect/http';

import { AuthServerClient } from '@repo/auth-api/server.ts';
import {
  AdminMiddleware,
  AuthMiddleware,
  CurrentSession,
  ForbiddenError,
  UnauthorizedError,
} from '@repo/spec-api/domains/auth/http.ts';

import { ApiConfig } from '#src/config.ts';
import { AuthDatabase } from '#src/domains/auth/database/index.ts';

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
);

export const AuthLayer = AuthLayerNoDeps.pipe(
  Layer.provide(Layer.mergeAll(ApiConfig.layer, AuthDatabase.layer))
);

export const AuthRouterLayerNoDeps = HttpRouter.use(
  Effect.fnUntraced(function* (router) {
    const auth = yield* AuthServerClient;

    yield* router
      .prefixed('/api/auth')
      .add('*', '*', Effect.orDie(HttpEffect.fromWebHandler(auth.handler)));
  })
);

export const AuthRouterLayer = AuthRouterLayerNoDeps.pipe(Layer.provide(AuthLayer));

export const AuthMiddlewareLayerNoDeps = Layer.effect(
  AuthMiddleware,
  Effect.gen(function* () {
    const auth = yield* AuthServerClient;

    return AuthMiddleware.of(
      Effect.fnUntraced(function* (httpEffect) {
        const { headers } = yield* HttpServerRequest.HttpServerRequest;

        const session = yield* auth.api.getSession({ headers }).pipe(
          Effect.catchReasons(
            'AuthError',
            {
              BetterAuthApiError: Effect.die,
              AuthTransportError: Effect.die,
              InvalidAuthResponseError: Effect.die,
            },
            Effect.die
          )
        );

        if (Option.isNone(session)) {
          return yield* UnauthorizedError.make({});
        }

        return yield* Effect.provideService(httpEffect, CurrentSession, session.value);
      })
    );
  })
);

export const AuthMiddlewareLayer = AuthMiddlewareLayerNoDeps.pipe(Layer.provide(AuthLayer));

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
