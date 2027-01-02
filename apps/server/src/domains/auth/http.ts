import { Effect, Layer, Option, Result, flow } from 'effect';
import { HttpMiddleware } from 'effect/http';
import type { HttpServerRequest } from 'effect/http';
import { HttpApiBuilder } from 'effect/http-api';
import { IpNetwork, NetAddress } from 'effect/net';
import { RateLimiter } from 'effect/persistence';

import { Api } from '@repo/spec-api';
import {
  AdminMiddleware,
  AttemptLimitMiddleware,
  AuthMiddleware,
  CurrentSession,
  protocolVersion,
} from '@repo/spec-api/domains/auth/http.ts';
import { ForbiddenError, TooManyAttemptsError } from '@repo/spec-api/domains/auth/schema.ts';

import { version } from '#package.json' with { type: 'json' };
import { ApiConfig } from '#src/config.ts';
import { loadServerId } from '#src/domains/auth/server-id.ts';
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

// One home or phone usually has a whole IPv6 /64 to pick addresses from.
const clientKey = ({ remoteAddress }: HttpServerRequest.HttpServerRequest) =>
  remoteAddress.pipe(
    Option.flatMap((address) => Result.getSuccess(NetAddress.ipFromString(address))),
    Option.map((address) => NetAddress.toCanonical(address)),
    Option.match({
      onNone: () => 'unknown',
      onSome: (address) =>
        NetAddress.isIpv6Address(address)
          ? IpNetwork.format(IpNetwork.fromAddressUnsafe(address, 64))
          : NetAddress.formatIp(address),
    })
  );

export const AttemptLimitMiddlewareLayerNoDeps = Layer.effect(
  AttemptLimitMiddleware,
  Effect.gen(function* () {
    const { server } = yield* ApiConfig;
    const limiter = yield* RateLimiter.RateLimiter;

    return AttemptLimitMiddleware.of(
      flow(
        HttpMiddleware.rateLimit({
          limiter,
          limit: 10,
          window: '1 minute',
          key: clientKey,
          exceededResponse: ({ retryAfter }) => TooManyAttemptsError.make({ retryAfter }),
        }),
        HttpMiddleware.xForwardedHeaders({ trustedProxies: server.trustedProxies }),
        Effect.catchTags({ RateLimiterError: Effect.die })
      )
    );
  })
).pipe(Layer.provide(RateLimiter.layer), Layer.provide(RateLimiter.layerStoreMemory));

export const AttemptLimitMiddlewareLayer = AttemptLimitMiddlewareLayerNoDeps.pipe(
  Layer.provide(ApiConfig.layer)
);

const ServerHandlersLayerNoDeps = HttpApiBuilder.group(
  Api,
  'server',
  Effect.fnUntraced(function* (handlers) {
    const auth = yield* AuthService;
    const serverId = yield* loadServerId;

    return handlers.handle('info', () =>
      Effect.map(auth.hasAdmin, (hasAdmin) => ({
        server: 'voel' as const,
        serverId,
        version,
        protocol: protocolVersion,
        needsSetup: !hasAdmin,
      }))
    );
  })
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
      .handle('signOut', () => CurrentSession.use(auth.signOut))
      .handle('changePassword', ({ payload }) =>
        CurrentSession.use((session) => auth.changePassword({ ...payload, session }))
      );
  })
);

const UserHandlersLayerNoDeps = HttpApiBuilder.group(
  Api,
  'users',
  Effect.fnUntraced(function* (handlers) {
    const auth = yield* AuthService;

    return handlers
      .handle('list', () => auth.listUsers)
      .handle('create', ({ payload }) => auth.createUser(payload))
      .handle('update', ({ params, payload }) => auth.updateUser({ ...params, ...payload }))
      .handle('resetPassword', ({ params, payload }) =>
        CurrentSession.use((currentSession) =>
          auth.resetPassword({ userId: params.id, password: payload.password, currentSession })
        )
      )
      .handle('delete', ({ params }) => auth.deleteUser(params));
  })
);

export const AuthHandlersLayerNoDeps = Layer.mergeAll(
  ServerHandlersLayerNoDeps,
  SessionHandlersLayerNoDeps,
  UserHandlersLayerNoDeps
);

export const AuthHandlersLayer = AuthHandlersLayerNoDeps.pipe(
  Layer.provide([
    AuthService.layer,
    AuthMiddlewareLayer,
    AdminMiddlewareLayer,
    AttemptLimitMiddlewareLayer,
    ApiConfig.layer,
  ])
);
