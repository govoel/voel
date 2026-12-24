import { MediaType } from '@govoel/plugins/library';
import { Schema } from 'effect';

import { NpmPluginId } from '#src/domains/plugins/schema.ts';

export const StoragePluginId = Schema.Union([Schema.Literal('builtin:local'), NpmPluginId]).pipe(
  Schema.encodeTo(Schema.String),
  Schema.brand('@repo/spec-api/domains/plugins/storage/StoragePluginId')
);

export class StoragePluginLoadError extends Schema.TaggedError<
  StoragePluginLoadError,
  { readonly brand: unique symbol }
>('@repo/spec-api/domains/plugins/storage/StoragePluginLoadError')('StoragePluginLoadError', {
  message: Schema.String,
}) {}

export class StoragePluginUnsupportedMediaTypeError extends Schema.TaggedError<
  StoragePluginUnsupportedMediaTypeError,
  { readonly brand: unique symbol }
>('@repo/spec-api/domains/plugins/storage/StoragePluginUnsupportedMediaTypeError')(
  'StoragePluginUnsupportedMediaTypeError',
  { storagePluginId: StoragePluginId, type: MediaType }
) {}
