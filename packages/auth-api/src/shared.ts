import { Schema } from 'effect';

export class InvalidSetupCodeError extends Schema.TaggedError<
  InvalidSetupCodeError,
  { readonly brand: unique symbol }
>('@repo/auth-api/shared/InvalidSetupCodeError')(
  'InvalidSetupCodeError',
  {},
  { httpApiStatus: 403 }
) {}

export class SignUpClosedError extends Schema.TaggedError<
  SignUpClosedError,
  { readonly brand: unique symbol }
>('@repo/auth-api/shared/SignUpClosedError')('SignUpClosedError', {}, { httpApiStatus: 403 }) {}

/** Better Auth refused the request, for the reason in `code`. */
export class AuthRequestError extends Schema.TaggedError<
  AuthRequestError,
  { readonly brand: unique symbol }
>('@repo/auth-api/shared/AuthRequestError')(
  'AuthRequestError',
  { code: Schema.NonEmptyString, message: Schema.String },
  { httpApiStatus: 400 }
) {}

const AuthUserId = Schema.NonEmptyString.pipe(Schema.brand('@repo/auth-api/shared/AuthUserId'));

const AuthSessionToken = Schema.NonEmptyString.pipe(
  Schema.brand('@repo/auth-api/shared/AuthSessionToken')
);

export class AuthUser extends Schema.Struct({
  id: AuthUserId,
  username: Schema.String.pipe(Schema.brand('@repo/auth-api/shared/AuthUser/username')),
  email: Schema.String.pipe(Schema.brand('@repo/auth-api/shared/AuthUser/email')),
  name: Schema.String.pipe(Schema.brand('@repo/auth-api/shared/AuthUser/name')),
  role: Schema.Literals(['admin', 'user', 'under18']).pipe(
    Schema.brand('@repo/auth-api/shared/AuthUser/role')
  ),
  image: Schema.NullishOr(Schema.String).pipe(Schema.brand('@repo/auth-api/shared/AuthUser/image')),
  createdAt: Schema.DateTimeUtcFromDate.pipe(
    Schema.brand('@repo/auth-api/shared/AuthUser/createdAt')
  ),
  updatedAt: Schema.DateTimeUtcFromDate.pipe(
    Schema.brand('@repo/auth-api/shared/AuthUser/updatedAt')
  ),
}) {}

export class AuthUserResponse extends Schema.Struct({
  token: AuthSessionToken,
  user: AuthUser,
}) {}

export class AuthSession extends Schema.Struct({
  user: AuthUser,
  session: Schema.Struct({
    id: Schema.String.pipe(Schema.brand('@repo/auth-api/shared/AuthSession/session/id')),
    userId: AuthUserId,
    token: AuthSessionToken,
    ipAddress: Schema.NullishOr(
      Schema.String.pipe(Schema.brand('@repo/auth-api/shared/AuthSession/session/ipAddress'))
    ),
    userAgent: Schema.NullishOr(
      Schema.String.pipe(Schema.brand('@repo/auth-api/shared/AuthSession/session/userAgent'))
    ),
    expiresAt: Schema.DateTimeUtcFromDate.pipe(
      Schema.brand('@repo/auth-api/shared/AuthSession/session/expiresAt')
    ),
    createdAt: Schema.DateTimeUtcFromDate.pipe(
      Schema.brand('@repo/auth-api/shared/AuthSession/session/createdAt')
    ),
    updatedAt: Schema.DateTimeUtcFromDate.pipe(
      Schema.brand('@repo/auth-api/shared/AuthSession/session/updatedAt')
    ),
  }),
}).check(
  Schema.makeFilter(({ session, user }) => session.userId === user.id, {
    message: 'Session must belong to the returned user',
  })
) {
  public static readonly decodeUnknownNullable = Schema.decodeUnknownEffect(
    Schema.OptionFromNullOr(this)
  );
}

export class AuthUsersPage extends Schema.Struct({
  users: Schema.Array(AuthUser),
  total: Schema.Natural,
  limit: Schema.optional(Schema.Int.check(Schema.isGreaterThan(0))),
  offset: Schema.optional(Schema.Natural),
}) {}

const UsernameInput = Schema.toEncoded(AuthUser.fields.username).check(
  Schema.isNonEmpty({ message: 'Username is required' })
);

const NameInput = Schema.toEncoded(AuthUser.fields.name).check(
  Schema.isNonEmpty({ message: 'Name is required' })
);

const EmailInput = Schema.toEncoded(AuthUser.fields.email).check(
  Schema.isNonEmpty({ message: 'Email is required' })
);

const PasswordInput = Schema.String.check(Schema.isNonEmpty({ message: 'Password is required' }));

export class AuthSignInInput extends Schema.Struct({
  username: UsernameInput,
  password: PasswordInput,
}) {}

class NewUserInput extends Schema.Struct({
  username: UsernameInput,
  name: NameInput,
  email: EmailInput,
  password: PasswordInput,
}) {}

export class AuthSignUpInput extends NewUserInput.pipe(
  Schema.fieldsAssign({ setupCode: Schema.String })
) {}

export class AuthCreateUserInput extends NewUserInput.pipe(
  Schema.fieldsAssign({ role: AuthUser.fields.role })
) {}

export class AuthSetRoleInput extends Schema.Struct({ role: AuthUser.fields.role }) {}

export class AuthListUsersInput extends Schema.Struct({
  limit: Schema.Int.check(Schema.isGreaterThan(0)),
  offset: Schema.Natural,
}) {}

export class AuthUpdateUserInput extends Schema.Struct({
  name: NameInput,
  username: UsernameInput,
  email: EmailInput,
}) {}
