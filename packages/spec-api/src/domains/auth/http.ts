import { Context } from 'effect';
import {
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiMiddleware,
  HttpApiSchema,
  HttpApiSecurity,
} from 'effect/http-api';

import {
  ForbiddenError,
  InvalidCredentialsError,
  InvalidSetupCodeError,
  Session,
  SignInInput,
  SignUpInput,
  SignedIn,
  UnauthorizedError,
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

export const AuthApi = HttpApiGroup.make('auth').add(
  HttpApiEndpoint.post('signUp', '/api/auth/sign-up', {
    payload: SignUpInput,
    success: SignedIn,
    error: InvalidSetupCodeError.pipe(HttpApiSchema.status(403)),
  }),

  HttpApiEndpoint.post('signIn', '/api/auth/sign-in', {
    payload: SignInInput,
    success: SignedIn,
    error: InvalidCredentialsError.pipe(HttpApiSchema.status(401)),
  }),

  HttpApiEndpoint.get('getSession', '/api/auth/session', {
    success: Session,
  }).middleware(AuthMiddleware),

  HttpApiEndpoint.post('signOut', '/api/auth/sign-out', {
    success: HttpApiSchema.NoContent,
  }).middleware(AuthMiddleware)
);
