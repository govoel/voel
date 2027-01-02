import { Schema } from 'effect';

export class User extends Schema.Struct({
  id: Schema.String.check(Schema.isUUID()).pipe(
    Schema.brand('@repo/spec-api/domains/auth/schema/User/id')
  ),
  username: Schema.String.check(
    Schema.isPattern(/^[\w.-]{1,32}$/u, {
      message: 'Use up to 32 letters, numbers, dots, dashes or underscores',
    })
  ).pipe(Schema.brand('@repo/spec-api/domains/auth/schema/User/username')),
  name: Schema.NonEmptyString.check(Schema.isMaxLength(64)).pipe(
    Schema.brand('@repo/spec-api/domains/auth/schema/User/name')
  ),
  role: Schema.Literals(['admin', 'user', 'under18']).pipe(
    Schema.brand('@repo/spec-api/domains/auth/schema/User/role')
  ),
}) {}

export class Session extends Schema.Struct({
  id: Schema.String.check(Schema.isUUID()).pipe(
    Schema.brand('@repo/spec-api/domains/auth/schema/Session/id')
  ),
  user: User,
}) {}

export class Device extends Schema.Struct({
  id: Session.fields.id,
  name: Schema.NonEmptyString.check(Schema.isMaxLength(64)).pipe(
    Schema.brand('@repo/spec-api/domains/auth/schema/Device/name')
  ),
  createdAt: Schema.DateTimeUtcFromMillis,
  lastUsedAt: Schema.DateTimeUtcFromMillis,
}) {}

const NewPassword = Schema.RedactedFromValue(
  Schema.String.check(
    Schema.isMinLength(8, { message: 'Use at least 8 characters' }),
    Schema.isMaxLength(128, { message: 'Use at most 128 characters' })
  )
);

export class SignUpInput extends Schema.Struct({
  setupCode: Schema.RedactedFromValue(Schema.String),
  username: User.fields.username,
  name: User.fields.name,
  password: NewPassword,
  deviceName: Device.fields.name,
}) {}

export class SignInInput extends Schema.Struct({
  username: Schema.String,
  password: Schema.RedactedFromValue(Schema.String),
  deviceName: Device.fields.name,
}) {}

export class ChangePasswordInput extends Schema.Struct({
  currentPassword: Schema.RedactedFromValue(Schema.String),
  newPassword: NewPassword,
}) {}

export class ResetPasswordInput extends Schema.Struct({ password: NewPassword }) {}

export class SignedIn extends Schema.Struct({
  token: Schema.RedactedFromValue(Schema.NonEmptyString),
  user: User,
}) {}

export class CreateUserInput extends Schema.Struct({
  username: User.fields.username,
  name: User.fields.name,
  role: User.fields.role,
  password: NewPassword,
}) {
  public static readonly decodeEffect = Schema.decodeEffect(this);
}

export class UpdateUserInput extends Schema.Struct({
  username: User.fields.username,
  name: User.fields.name,
  role: User.fields.role,
}) {}

export class UnauthorizedError extends Schema.TaggedError<
  UnauthorizedError,
  { readonly brand: unique symbol }
>('@repo/spec-api/domains/auth/schema/UnauthorizedError')('UnauthorizedError', {}) {}

export class ForbiddenError extends Schema.TaggedError<
  ForbiddenError,
  { readonly brand: unique symbol }
>('@repo/spec-api/domains/auth/schema/ForbiddenError')('ForbiddenError', {}) {}

export class SignUpClosedError extends Schema.TaggedError<
  SignUpClosedError,
  { readonly brand: unique symbol }
>('@repo/spec-api/domains/auth/schema/SignUpClosedError')('SignUpClosedError', {}) {}

export class InvalidSetupCodeError extends Schema.TaggedError<
  InvalidSetupCodeError,
  { readonly brand: unique symbol }
>('@repo/spec-api/domains/auth/schema/InvalidSetupCodeError')('InvalidSetupCodeError', {}) {}

export class InvalidCredentialsError extends Schema.TaggedError<
  InvalidCredentialsError,
  { readonly brand: unique symbol }
>('@repo/spec-api/domains/auth/schema/InvalidCredentialsError')('InvalidCredentialsError', {}) {}

export class TooManyAttemptsError extends Schema.TaggedError<
  TooManyAttemptsError,
  { readonly brand: unique symbol }
>('@repo/spec-api/domains/auth/schema/TooManyAttemptsError')('TooManyAttemptsError', {
  retryAfter: Schema.DurationFromMillis,
}) {}

export class UserNotFoundError extends Schema.TaggedError<
  UserNotFoundError,
  { readonly brand: unique symbol }
>('@repo/spec-api/domains/auth/schema/UserNotFoundError')('UserNotFoundError', {
  id: User.fields.id,
}) {}

export class UsernameConflictError extends Schema.TaggedError<
  UsernameConflictError,
  { readonly brand: unique symbol }
>('@repo/spec-api/domains/auth/schema/UsernameConflictError')('UsernameConflictError', {
  username: User.fields.username,
}) {}

export class LastAdminError extends Schema.TaggedError<
  LastAdminError,
  { readonly brand: unique symbol }
>('@repo/spec-api/domains/auth/schema/LastAdminError')('LastAdminError', {}) {}
