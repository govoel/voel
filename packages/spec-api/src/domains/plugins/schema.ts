import { Schema } from 'effect';

export class NpmPluginId extends Schema.TemplateLiteral(['npm:', Schema.NonEmptyString]) {
  public static readonly is = Schema.is(this);
}

export class PluginLoadError extends Schema.TaggedError<
  PluginLoadError,
  { readonly brand: unique symbol }
>('@repo/spec-api/domains/plugins/schema/PluginLoadError')('PluginLoadError', {
  message: Schema.String,
}) {}
