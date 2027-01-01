import { Context, Schema } from 'effect';
import {
  HttpApi,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSchema,
} from 'effect/http-api';

import {
  AuthCreateUserInput,
  AuthListUsersInput,
  AuthRequestError,
  AuthSession,
  AuthSetRoleInput,
  AuthSignInInput,
  AuthSignUpInput,
  AuthUpdateUserInput,
  AuthUser,
  AuthUserResponse,
  AuthUsersPage,
  InvalidSetupCodeError,
  SignUpClosedError,
} from '@repo/auth-api/shared.ts';

export class CurrentSession extends Context.Service<
  CurrentSession,
  // oxlint-disable-next-line effect-conventions/no-context-service-second-type-argument -- auth middleware provides the session
  typeof AuthSession.Type
>()('@repo/spec-api/domains/auth/http/CurrentSession') {}

export class UnauthorizedError extends Schema.TaggedError<
  UnauthorizedError,
  { readonly brand: unique symbol }
>('@repo/spec-api/domains/auth/http/UnauthorizedError')(
  'UnauthorizedError',
  {},
  { httpApiStatus: 401 }
) {}

export class ForbiddenError extends Schema.TaggedError<
  ForbiddenError,
  { readonly brand: unique symbol }
>('@repo/spec-api/domains/auth/http/ForbiddenError')(
  'ForbiddenError',
  {},
  { httpApiStatus: 403 }
) {}

export class AuthMiddleware extends HttpApiMiddleware.Service<
  AuthMiddleware,
  { provides: CurrentSession; clientError: UnauthorizedError }
>()('@repo/spec-api/domains/auth/http/AuthMiddleware', {
  error: UnauthorizedError,
  requiredForClient: true,
}) {}

export class AdminMiddleware extends HttpApiMiddleware.Service<
  AdminMiddleware,
  { requires: CurrentSession }
>()('@repo/spec-api/domains/auth/http/AdminMiddleware', { error: ForbiddenError }) {}

export class ServerInfo extends Schema.Struct({
  server: Schema.Literal('voel'),
  serverId: Schema.String.check(Schema.isUUID()).pipe(
    Schema.brand('@repo/spec-api/domains/auth/http/ServerId')
  ),
  version: Schema.NonEmptyString,
  protocol: Schema.Int.check(Schema.isGreaterThan(0)),
  needsSetup: Schema.Boolean,
}) {}

const userPath = { params: Schema.Struct({ id: AuthUser.fields.id }) };

export const AuthApi = HttpApi.make('AuthApi')
  .add(
    HttpApiGroup.make('server').add(
      HttpApiEndpoint.get('info', '/api/server', { success: ServerInfo })
    ),

    HttpApiGroup.make('auth').add(
      HttpApiEndpoint.post('signUp', '/api/auth/sign-up', {
        payload: AuthSignUpInput,
        success: AuthUserResponse,
        error: [InvalidSetupCodeError, SignUpClosedError, AuthRequestError],
      }),

      HttpApiEndpoint.post('signIn', '/api/auth/sign-in', {
        payload: AuthSignInInput,
        success: AuthUserResponse,
        error: AuthRequestError,
      }),

      HttpApiEndpoint.get('getSession', '/api/auth/session', {
        success: AuthSession,
      }).middleware(AuthMiddleware),

      HttpApiEndpoint.post('signOut', '/api/auth/sign-out', {
        success: HttpApiSchema.NoContent,
      }).middleware(AuthMiddleware)
    ),

    HttpApiGroup.make('users')
      .add(
        HttpApiEndpoint.get('list', '/api/users', {
          query: AuthListUsersInput,
          success: AuthUsersPage,
          error: AuthRequestError,
        }),

        HttpApiEndpoint.post('create', '/api/users', {
          payload: AuthCreateUserInput,
          success: AuthUser,
          error: AuthRequestError,
        }),

        HttpApiEndpoint.put('update', '/api/users/:id', {
          ...userPath,
          payload: AuthUpdateUserInput,
          success: AuthUser,
          error: AuthRequestError,
        }),

        HttpApiEndpoint.put('setRole', '/api/users/:id/role', {
          ...userPath,
          payload: AuthSetRoleInput,
          success: AuthUser,
          error: AuthRequestError,
        })
      )
      .middleware(AdminMiddleware)
      .middleware(AuthMiddleware)
  )
  .annotate(HttpApi.PayloadParseOptions, { onExcessProperty: 'error' });
