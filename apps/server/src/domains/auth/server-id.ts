import { Effect, FileSystem, Schema, String } from 'effect';
import { SecureRandom } from 'effect/crypto';

import { ServerInfo } from '@repo/spec-api/domains/auth/http.ts';

import { ApiConfig } from '#src/config.ts';

const decodeServerId = Schema.decodeEffect(ServerInfo.fields.serverId);

export const loadServerId = Effect.gen(function* () {
  const { server } = yield* ApiConfig;
  const fs = yield* FileSystem.FileSystem;

  if (!(yield* fs.exists(server.idFilename))) {
    yield* fs.writeFileString(server.idFilename, SecureRandom.uuidV4Unsafe(), { flag: 'wx' });
  }

  const contents = yield* fs.readFileString(server.idFilename);

  return yield* decodeServerId(String.trim(contents));
});
