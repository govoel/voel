import { Effect, Layer } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';

import { Api } from '@repo/spec-api';
import {
  AdminMiddleware,
  AuthMiddleware,
  CurrentSession,
} from '@repo/spec-api/domains/auth/http.ts';
import { ForbiddenError } from '@repo/spec-api/domains/auth/schema.ts';

import { AuthService } from '#src/domains/auth/service.ts';

export const AuthMiddlewareLayerNoDeps = Layer.effect(
  AuthMiddleware,
  Effect.gen(function* () {
    const auth = yield* AuthService;

    return AuthMiddleware.of({
      bearer: (httpEffect, { credential }) =>
        Effect.provideServiceEffect(httpEffect, CurrentSession, auth.authenticate(credential)),
    });
  })
);

export const AuthMiddlewareLayer = AuthMiddlewareLayerNoDeps.pipe(Layer.provide(AuthService.layer));

export const AdminMiddlewareLayer = Layer.succeed(
  AdminMiddleware,
  AdminMiddleware.of(
    Effect.fnUntraced(function* (httpEffect) {
      const { user } = yield* CurrentSession;

      if (user.role !== 'admin') {
        return yield* ForbiddenError.make({});
      }

      return yield* httpEffect;
    })
  )
);

const SessionHandlersLayerNoDeps = HttpApiBuilder.group(
  Api,
  'auth',
  Effect.fnUntraced(function* (handlers) {
    const auth = yield* AuthService;

    return handlers
      .handle('signUp', ({ payload }) => auth.signUp(payload))
      .handle('signIn', ({ payload }) => auth.signIn(payload))
      .handle('getSession', () => CurrentSession)
      .handle('signOut', () =>
        CurrentSession.use(({ id, user }) => auth.revokeDevice({ id, userId: user.id }))
      );
  })
);

export const AuthHandlersLayerNoDeps = Layer.mergeAll(SessionHandlersLayerNoDeps);

export const AuthHandlersLayer = AuthHandlersLayerNoDeps.pipe(
  Layer.provide([AuthService.layer, AuthMiddlewareLayer])
);
