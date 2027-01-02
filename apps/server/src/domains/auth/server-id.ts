import { Effect, FileSystem, Schema } from 'effect';
import { SecureRandom } from 'effect/crypto';

import { ServerInfo } from '@repo/spec-api/domains/auth/http.ts';

import { ApiConfig } from '#src/config.ts';

class ServerIdFile extends Schema.Struct({
  version: Schema.Literal(1),
  id: ServerInfo.fields.serverId,
}) {
  private static readonly fromJsonString = Schema.fromJsonString(this);
  public static readonly decodeEffect = Schema.decodeEffect(this.fromJsonString);
  public static readonly encodeEffect = Schema.encodeEffect(this.fromJsonString);
}

class InvalidServerIdFileError extends Schema.TaggedError<
  InvalidServerIdFileError,
  { readonly brand: unique symbol }
>('@repo/server/domains/auth/server-id/InvalidServerIdFileError')('InvalidServerIdFileError', {
  message: Schema.String,
  cause: Schema.Defect(),
}) {}

export const loadServerId = Effect.gen(function* () {
  const { server } = yield* ApiConfig;
  const fs = yield* FileSystem.FileSystem;

  if (!(yield* fs.exists(server.idFilename))) {
    const contents = yield* ServerIdFile.encodeEffect({
      version: 1,
      id: ServerIdFile.fields.id.make(SecureRandom.uuidV4Unsafe()),
    });

    const temporary = `${server.idFilename}.tmp`;
    yield* fs.writeFileString(temporary, contents);
    yield* fs.rename(temporary, server.idFilename);
  }

  const contents = yield* fs.readFileString(server.idFilename);

  const { id } = yield* ServerIdFile.decodeEffect(contents).pipe(
    Effect.catchTags({
      SchemaError: (cause) =>
        InvalidServerIdFileError.make({ message: `Could not read ${server.idFilename}`, cause }),
    })
  );

  return id;
});
