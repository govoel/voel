import { Effect, FileSystem, Schema } from 'effect';
import { SecureRandom } from 'effect/crypto';

import { ServerInfo } from '@repo/spec-api/domains/auth/http.ts';

import { ApiConfig } from '#src/config.ts';

const ServerIdFile = Schema.fromJsonString(
  Schema.Struct({ version: Schema.Literal(1), id: ServerInfo.fields.serverId })
);

const encodeServerIdFile = Schema.encodeEffect(ServerIdFile);

const decodeServerIdFile = Schema.decodeEffect(ServerIdFile);

export const loadServerId = Effect.gen(function* () {
  const { server } = yield* ApiConfig;
  const fs = yield* FileSystem.FileSystem;

  if (!(yield* fs.exists(server.idFilename))) {
    const contents = yield* encodeServerIdFile({
      version: 1,
      id: ServerInfo.fields.serverId.make(SecureRandom.uuidV4Unsafe()),
    });

    yield* fs.writeFileString(server.idFilename, contents, { flag: 'wx' });
  }

  const contents = yield* fs.readFileString(server.idFilename);
  const { id } = yield* decodeServerIdFile(contents);

  return id;
});
