import { Effect, Layer, Schema } from 'effect';
import type { HttpServerRequest } from 'effect/http';
import {
  HttpApi,
  HttpApiBuilder,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiSchema,
} from 'effect/http-api';

import { AuthMiddleware } from '@repo/spec-api/domains/auth/http.ts';

import { AuthMiddlewareLayer } from '#src/domains/auth/http.ts';
import { LibraryDatabase } from '#src/domains/library/database/index.ts';

const response = { success: Schema.Uint8Array.pipe(HttpApiSchema.asUint8Array()) };

// Turso's sync client calls these endpoints, so they aren't part of the app's own contract.
const LibrarySyncApi = HttpApi.make('LibrarySyncApi').add(
  HttpApiGroup.make('librarySync')
    .add(
      HttpApiEndpoint.options('probe', '/api/sync/library/pull-updates', response),
      HttpApiEndpoint.post('pull', '/api/sync/library/pull-updates', response)
    )
    .middleware(AuthMiddleware)
);

const LibrarySyncHandlersLayerNoDeps = HttpApiBuilder.group(
  LibrarySyncApi,
  'librarySync',
  Effect.fnUntraced(function* (handlers) {
    const { syncHandler } = yield* LibraryDatabase;

    const sync = ({ request }: { readonly request: HttpServerRequest.HttpServerRequest }) =>
      // Turso matches the path its client adds to the sync URL.
      Effect.orDie(syncHandler(request.modify({ url: '/pull-updates' })));

    return handlers.handleRaw('probe', sync).handleRaw('pull', sync);
  })
);

export const LibrarySyncRoutesLayerNoDeps = HttpApiBuilder.layer(LibrarySyncApi).pipe(
  Layer.provide(LibrarySyncHandlersLayerNoDeps)
);

export const LibrarySyncRoutesLayer = LibrarySyncRoutesLayerNoDeps.pipe(
  Layer.provide([AuthMiddlewareLayer, LibraryDatabase.layer])
);
