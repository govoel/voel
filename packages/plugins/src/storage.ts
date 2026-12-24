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
 * Ordered UI fields with unique, flat names. An empty array means no settings.
 * TextField submits a string; TextListField submits an array of strings.
 * Purpose is required and applies to each input.
 * Descriptors carry no semantic validation rules and must contain no secrets.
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
 * A settings form per supported media type. A missing type means the plugin doesn't support it,
 * so at least one is required. Types the host doesn't know are dropped, so a plugin built for a
 * newer host keeps working for the types this host knows.
 */
export class StoragePluginSettingsForms extends Schema.Record(
  // Branded keys don't survive TypeScript's mapped types, so key by the plain literals.
  Schema.toEncoded(MediaType),
  Schema.optionalKey(StoragePluginSettingsForm)
).check(Schema.isMinProperties(1)) {
  public static readonly decodeEffect = Schema.decodeEffect(this);
}

/**
 * Secret-free submitted JSON; plugins validate their input schema.
 * This brand checks JSON structure, not whether values contain secrets.
 */
export const StoragePluginSettingsInput = Schema.Json.pipe(
  Schema.brand('@govoel/plugins/storage/StoragePluginSettingsInput')
);

export type StoragePluginSettingsInput = typeof StoragePluginSettingsInput.Type;

/**
 * Replicated, secret-free JSON; the host validates and brands plugin output.
 * This brand checks JSON structure, not whether values contain secrets.
 */
export class StoragePluginSettingsPersisted extends Schema.Json.pipe(
  Schema.brand('@govoel/plugins/storage/StoragePluginSettingsPersisted')
) {
  public static readonly decodeEffect = Schema.decodeEffect(this);

  public static readonly fromJsonString = Schema.fromJsonString(this);
}

/**
 * Non-empty media file location, interpreted by the configured plugin.
 */
export class StorageMediaFileLocation extends Schema.NonEmptyString.pipe(
  Schema.brand('@govoel/plugins/storage/StorageMediaFileLocation')
) {
  public static readonly decodeEffect = Schema.decodeEffect(this);
}

/**
 * Invalid location input. Messages must be client-safe and explain the validation failure.
 */
export class StorageLocationValidationError extends Schema.TaggedError<
  StorageLocationValidationError,
  { readonly brand: unique symbol }
>('@govoel/plugins/storage/StorageLocationValidationError')('StorageLocationValidationError', {
  message: Schema.String,
}) {}

/**
 * Settings editor operational failure. Messages must be client-safe.
 */
export class StoragePluginSettingsError extends Schema.TaggedError<
  StoragePluginSettingsError,
  { readonly brand: unique symbol }
>('@govoel/plugins/storage/StoragePluginSettingsError')('StoragePluginSettingsError', {
  message: Schema.String,
}) {}

/**
 * Submitted settings failed plugin validation; messages must be client-safe.
 */
export class StoragePluginInvalidSettingsError extends Schema.TaggedError<
  StoragePluginInvalidSettingsError,
  { readonly brand: unique symbol }
>('@govoel/plugins/storage/StoragePluginInvalidSettingsError')(
  'StoragePluginInvalidSettingsError',
  { message: Schema.NonEmptyString }
) {}

/**
 * Operational failure constructing the settings editor. Messages must be client-safe.
 */
export class StoragePluginSettingsConstructionError extends Schema.TaggedError<
  StoragePluginSettingsConstructionError,
  { readonly brand: unique symbol }
>('@govoel/plugins/storage/StoragePluginSettingsConstructionError')(
  'StoragePluginSettingsConstructionError',
  { message: Schema.String }
) {}

/**
 * Failure constructing storage, including invalid persisted settings.
 * Messages must be client-safe.
 */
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
    /**
     * Complete, idempotent decoder: validate, optionally transform, then brand.
     */
    readonly decodeMediaFileLocation: (request: {
      readonly location: string;
    }) => Effect.Effect<typeof StorageMediaFileLocation.Type, StorageLocationValidationError>;
  }
>()('@govoel/plugins/storage/StoragePlugin') {}

/**
 * One instance is shared across libraries and concurrent invocations. Keep
 * library-specific state in method inputs rather than on the shared service.
 *
 * Neither method writes settings. `current` is server-loaded JSON for the library:
 * None means setup; Some means a persisted value, possibly from another plugin or version.
 * The selected plugin must decode, transform, reject, or ignore that value as appropriate.
 * Plugins translate schema failures into client-safe errors; malformed successful outputs
 * violate the contract and are reported as defects by the host.
 */
export class StoragePluginSettings extends Context.Service<
  StoragePluginSettings,
  // oxlint-disable-next-line effect-conventions/no-context-service-second-type-argument -- plugins implement this contract
  {
    /**
     * A form for every supported media type: unbranded UI descriptors and secret-free initial
     * values; no validation rules. The host validates the forms and brands their field names.
     * Infallible: populate compatible current values and use defaults otherwise.
     * Incompatible saved settings must not prevent users from opening the form to replace them.
     */
    readonly getForm: (request: {
      readonly current: Option.Option<typeof StoragePluginSettingsPersisted.Type>;
    }) => Effect.Effect<typeof StoragePluginSettingsForms.Encoded>;

    /**
     * Schema-validate input, using current as needed, into complete, secret-free JSON.
     * Input and persisted shapes may differ. The host validates and brands JSON before saving,
     * and only calls this for a media type that `getForm` supports.
     * Reject submitted input with StoragePluginInvalidSettingsError; invalid current
     * settings and operational failures use StoragePluginSettingsError.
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
 * values, never form fields or persisted settings. The host supplies platform services.
 */
export interface StoragePluginModule {
  readonly storage: {
    /**
     * Build storage using the library and any settings it needs.
     */
    readonly layer: (request: {
      readonly library: typeof Library.Type;
      readonly settings: typeof StoragePluginSettingsPersisted.Type;
    }) => Layer.Layer<
      StoragePlugin,
      StoragePluginConstructionError,
      FileSystem.FileSystem | Path.Path | HttpClient.HttpClient
    >;

    /**
     * Plugin-wide settings editor. Library metadata and settings are method inputs.
     * Must not require configured storage or valid credentials.
     */
    readonly layerSettings: Layer.Layer<
      StoragePluginSettings,
      StoragePluginSettingsConstructionError,
      FileSystem.FileSystem | Path.Path | HttpClient.HttpClient
    >;
  };
}
