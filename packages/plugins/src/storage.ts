import { Array, Context, Schema } from 'effect';
import type { Effect, FileSystem, Layer, Option, Path } from 'effect';
import type { HttpClient } from 'effect/http';

import type { Library } from '#src/library.ts';
import { MediaType } from '#src/library.ts';

export class StoragePluginSettingsFieldName extends Schema.String.check(
  Schema.isPattern(/^[A-Za-z][A-Za-z0-9_]*$/u)
).pipe(Schema.brand('@govoel/plugins/storage/StoragePluginSettingsFieldName')) {}

const textInputPurpose = Schema.Literals(['text', 'name', 'username', 'email', 'url']);

/**
 * Ordered UI fields. An empty array means no settings. Must contain no secrets.
 * TextField submits a string; TextListField submits an array of strings.
 */
export class StoragePluginSettingsForm extends Schema.Array(
  Schema.Union([
    Schema.Struct({
      kind: Schema.Literal('TextField'),
      name: StoragePluginSettingsFieldName,
      label: Schema.NonEmptyString,
      placeholder: Schema.String,
      purpose: textInputPurpose,
      initialValue: Schema.String,
    }),
    Schema.Struct({
      kind: Schema.Literal('TextListField'),
      name: StoragePluginSettingsFieldName,
      label: Schema.NonEmptyString,
      placeholder: Schema.String,
      purpose: textInputPurpose,
      initialValue: Schema.Array(Schema.String),
    }),
  ]).pipe(Schema.toTaggedUnion('kind'))
).check(
  Schema.makeFilter(
    (fields) => Array.dedupe(Array.map(fields, ({ name }) => name)).length === fields.length,
    { message: 'Settings field names must be unique' }
  )
) {
  public static readonly decodeEffect = Schema.decodeEffect(this);
}

/**
 * A missing type means the plugin doesn't support it. Types the host doesn't know are dropped,
 * so a plugin built for a newer host keeps working for the types this host knows.
 */
export class StoragePluginSettingsForms extends Schema.Record(
  // Branded keys don't survive TypeScript's mapped types, so key by the plain literals.
  Schema.toEncoded(MediaType),
  Schema.optionalKey(StoragePluginSettingsForm)
).check(Schema.isMinProperties(1)) {
  public static readonly decodeEffect = Schema.decodeEffect(this);
}

/** The brand checks only that this is JSON; plugins validate it. */
export const StoragePluginSettingsInput = Schema.Json.pipe(
  Schema.brand('@govoel/plugins/storage/StoragePluginSettingsInput')
);

export type StoragePluginSettingsInput = typeof StoragePluginSettingsInput.Type;

/** Replicated to clients, so it must contain no secrets; the brand checks only that it is JSON. */
export class StoragePluginSettingsPersisted extends Schema.Json.pipe(
  Schema.brand('@govoel/plugins/storage/StoragePluginSettingsPersisted')
) {
  public static readonly decodeEffect = Schema.decodeEffect(this);

  public static readonly fromJsonString = Schema.fromJsonString(this);
}

/** Interpreted by the configured plugin. */
export class StorageMediaFileLocation extends Schema.NonEmptyString.pipe(
  Schema.brand('@govoel/plugins/storage/StorageMediaFileLocation')
) {
  public static readonly decodeEffect = Schema.decodeEffect(this);
}

/** Messages must be client-safe. */
export class StorageLocationValidationError extends Schema.TaggedError<
  StorageLocationValidationError,
  { readonly brand: unique symbol }
>('@govoel/plugins/storage/StorageLocationValidationError')('StorageLocationValidationError', {
  message: Schema.String,
}) {}

/** Messages must be client-safe. */
export class StoragePluginSettingsError extends Schema.TaggedError<
  StoragePluginSettingsError,
  { readonly brand: unique symbol }
>('@govoel/plugins/storage/StoragePluginSettingsError')('StoragePluginSettingsError', {
  message: Schema.String,
}) {}

/** Messages must be client-safe. */
export class StoragePluginInvalidSettingsError extends Schema.TaggedError<
  StoragePluginInvalidSettingsError,
  { readonly brand: unique symbol }
>('@govoel/plugins/storage/StoragePluginInvalidSettingsError')(
  'StoragePluginInvalidSettingsError',
  { message: Schema.NonEmptyString }
) {}

/** Messages must be client-safe. */
export class StoragePluginSettingsConstructionError extends Schema.TaggedError<
  StoragePluginSettingsConstructionError,
  { readonly brand: unique symbol }
>('@govoel/plugins/storage/StoragePluginSettingsConstructionError')(
  'StoragePluginSettingsConstructionError',
  { message: Schema.String }
) {}

/** Also covers invalid persisted settings. Messages must be client-safe. */
export class StoragePluginConstructionError extends Schema.TaggedError<
  StoragePluginConstructionError,
  { readonly brand: unique symbol }
>('@govoel/plugins/storage/StoragePluginConstructionError')('StoragePluginConstructionError', {
  message: Schema.String,
}) {}

export class StoragePlugin extends Context.Service<
  StoragePlugin,
  // oxlint-disable-next-line effect-conventions/no-context-service-second-type-argument -- plugins implement this contract
  {
    /** May transform the location, but must be idempotent. */
    readonly decodeMediaFileLocation: (request: {
      readonly location: string;
    }) => Effect.Effect<typeof StorageMediaFileLocation.Type, StorageLocationValidationError>;
  }
>()('@govoel/plugins/storage/StoragePlugin') {}

/**
 * One instance is shared across libraries and concurrent invocations, so keep no library state
 * on it. `current` is None during setup; otherwise it may come from another plugin or version.
 * Malformed successful outputs are reported as defects.
 */
export class StoragePluginSettings extends Context.Service<
  StoragePluginSettings,
  // oxlint-disable-next-line effect-conventions/no-context-service-second-type-argument -- plugins implement this contract
  {
    /**
     * Use defaults when `current` is incompatible, so users can still open the form to replace it.
     */
    readonly getForm: (request: {
      readonly current: Option.Option<typeof StoragePluginSettingsPersisted.Type>;
    }) => Effect.Effect<typeof StoragePluginSettingsForms.Encoded>;

    /**
     * Returns the complete settings to save, whose shape may differ from `input`. Only called for
     * a media type that `getForm` supports. Reject `input` with StoragePluginInvalidSettingsError;
     * invalid `current` settings and operational failures use StoragePluginSettingsError.
     */
    readonly decodeFormSubmission: (request: {
      readonly library: Pick<typeof Library.Type, 'name' | 'type'>;
      readonly current: Option.Option<typeof StoragePluginSettingsPersisted.Type>;
      readonly input: StoragePluginSettingsInput;
    }) => Effect.Effect<
      Schema.Json,
      StoragePluginInvalidSettingsError | StoragePluginSettingsError
    >;
  }
>()('@govoel/plugins/storage/StoragePluginSettings') {}

/**
 * Default export of a plugin's ./index module. Credentials are server-only ConfigProvider
 * values, never form fields or persisted settings.
 */
export interface StoragePluginModule {
  readonly storage: {
    readonly layer: (request: {
      readonly library: typeof Library.Type;
      readonly settings: typeof StoragePluginSettingsPersisted.Type;
    }) => Layer.Layer<
      StoragePlugin,
      StoragePluginConstructionError,
      FileSystem.FileSystem | Path.Path | HttpClient.HttpClient
    >;

    /** Must not require configured storage or valid credentials. */
    readonly layerSettings: Layer.Layer<
      StoragePluginSettings,
      StoragePluginSettingsConstructionError,
      FileSystem.FileSystem | Path.Path | HttpClient.HttpClient
    >;
  };
}
