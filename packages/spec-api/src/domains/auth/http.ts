import { Context, Schema } from 'effect';
import {
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSchema,
  HttpApiSecurity,
} from 'effect/http-api';

import {
  ChangePasswordInput,
  CreateUserInput,
  Device,
  ForbiddenError,
  InvalidCredentialsError,
  InvalidSetupCodeError,
  LastAdminError,
  ResetPasswordInput,
  Session,
  SignInInput,
  SignUpClosedError,
  SignUpInput,
  SignedIn,
  TooManyAttemptsError,
  UnauthorizedError,
  UpdateUserInput,
  User,
  UserNotFoundError,
  UsernameConflictError,
} from '#src/domains/auth/schema.ts';

export class CurrentSession extends Context.Service<
  CurrentSession,
  // oxlint-disable-next-line effect-conventions/no-context-service-second-type-argument -- auth middleware provides the session
  typeof Session.Type
>()('@repo/spec-api/domains/auth/http/CurrentSession') {}

export class AuthMiddleware extends HttpApiMiddleware.Service<
  AuthMiddleware,
  { provides: CurrentSession }
>()('@repo/spec-api/domains/auth/http/AuthMiddleware', {
  error: UnauthorizedError.pipe(HttpApiSchema.status(401)),
  security: { bearer: HttpApiSecurity.bearer },
  requiredForClient: true,
}) {}

export class AdminMiddleware extends HttpApiMiddleware.Service<
  AdminMiddleware,
  { requires: CurrentSession }
>()('@repo/spec-api/domains/auth/http/AdminMiddleware', {
  error: ForbiddenError.pipe(HttpApiSchema.status(403)),
}) {}

export class AttemptLimitMiddleware extends HttpApiMiddleware.Service<AttemptLimitMiddleware>()(
  '@repo/spec-api/domains/auth/http/AttemptLimitMiddleware',
  { error: TooManyAttemptsError.pipe(HttpApiSchema.status(429)) }
) {}

export const protocolVersion = 1;

export class ServerInfo extends Schema.Struct({
  server: Schema.Literal('voel'),
  serverId: Schema.String.check(Schema.isUUID()).pipe(
    Schema.brand('@repo/spec-api/domains/auth/http/ServerId')
  ),
  version: Schema.NonEmptyString,
  protocol: Schema.Int.check(Schema.isGreaterThan(0)),
  needsSetup: Schema.Boolean,
}) {}

export const ServerApi = HttpApiGroup.make('server').add(
  HttpApiEndpoint.get('info', '/api/server/info', { success: ServerInfo })
);

const PageLimit = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 }));

const devicesPage = {
  query: Schema.Struct({
    cursor: Schema.OptionFromOptionalKey(Device.fields.id),
    limit: PageLimit,
  }),
  success: Schema.Struct({
    items: Schema.Array(Device),
    nextCursor: Schema.Option(Device.fields.id),
  }),
};

export const AuthApi = HttpApiGroup.make('auth').add(
  HttpApiEndpoint.post('signUp', '/api/auth/sign-up', {
    payload: SignUpInput,
    success: SignedIn,
    error: [
      InvalidSetupCodeError.pipe(HttpApiSchema.status(403)),
      SignUpClosedError.pipe(HttpApiSchema.status(403)),
    ],
  }).middleware(AttemptLimitMiddleware),

  HttpApiEndpoint.post('signIn', '/api/auth/sign-in', {
    payload: SignInInput,
    success: SignedIn,
    error: InvalidCredentialsError.pipe(HttpApiSchema.status(401)),
  }).middleware(AttemptLimitMiddleware),

  HttpApiEndpoint.put('changePassword', '/api/auth/password', {
    payload: ChangePasswordInput,
    success: HttpApiSchema.NoContent,
    error: InvalidCredentialsError.pipe(HttpApiSchema.status(403)),
  })
    .middleware(AttemptLimitMiddleware)
    .middleware(AuthMiddleware),

  HttpApiEndpoint.get('listDevices', '/api/auth/devices', devicesPage).middleware(AuthMiddleware),

  HttpApiEndpoint.delete('revokeDevice', '/api/auth/devices/:id', {
    params: Schema.Struct({ id: Device.fields.id }),
    success: HttpApiSchema.NoContent,
  }).middleware(AuthMiddleware),

  HttpApiEndpoint.get('getSession', '/api/auth/session', {
    success: Session,
  }).middleware(AuthMiddleware),

  HttpApiEndpoint.post('signOut', '/api/auth/sign-out', {
    success: HttpApiSchema.NoContent,
  }).middleware(AuthMiddleware)
);

export const UsersApi = HttpApiGroup.make('users')
  .add(
    HttpApiEndpoint.get('list', '/api/users', {
      query: Schema.Struct({
        cursor: Schema.OptionFromOptionalKey(User.fields.id),
        limit: PageLimit,
      }),
      success: Schema.Struct({
        items: Schema.Array(User),
        nextCursor: Schema.Option(User.fields.id),
      }),
    }),

    HttpApiEndpoint.post('create', '/api/users', {
      payload: CreateUserInput,
      success: User,
      error: UsernameConflictError.pipe(HttpApiSchema.status(409)),
    }),

    HttpApiEndpoint.put('update', '/api/users/:id', {
      params: Schema.Struct({ id: User.fields.id }),
      payload: UpdateUserInput,
      success: User,
      error: [
        UserNotFoundError.pipe(HttpApiSchema.status(404)),
        UsernameConflictError.pipe(HttpApiSchema.status(409)),
        LastAdminError.pipe(HttpApiSchema.status(409)),
      ],
    }),

    HttpApiEndpoint.put('resetPassword', '/api/users/:id/password', {
      params: Schema.Struct({ id: User.fields.id }),
      payload: ResetPasswordInput,
      success: HttpApiSchema.NoContent,
      error: UserNotFoundError.pipe(HttpApiSchema.status(404)),
    }),

    HttpApiEndpoint.delete('delete', '/api/users/:id', {
      params: Schema.Struct({ id: User.fields.id }),
      success: HttpApiSchema.NoContent,
      error: LastAdminError.pipe(HttpApiSchema.status(409)),
    }),

    HttpApiEndpoint.get('listDevices', '/api/users/:id/devices', {
      ...devicesPage,
      params: Schema.Struct({ id: User.fields.id }),
    }),

    HttpApiEndpoint.delete('revokeDevice', '/api/users/:id/devices/:deviceId', {
      params: Schema.Struct({ id: User.fields.id, deviceId: Device.fields.id }),
      success: HttpApiSchema.NoContent,
    })
  )
  .middleware(AdminMiddleware)
  .middleware(AuthMiddleware);
