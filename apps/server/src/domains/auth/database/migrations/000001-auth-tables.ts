import { Effect } from 'effect';
import { SqlClient } from 'effect/sql';

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    create table "user" (
      "id" text not null primary key,
      "username" text not null unique collate nocase,
      "name" text not null,
      "role" text not null,
      "passwordHash" text not null
    ) strict
  `;

  yield* sql`
    create table "session" (
      "id" text not null primary key,
      "userId" text not null references "user" ("id") on delete cascade,
      "tokenHash" text not null unique,
      "deviceName" text not null,
      "createdAt" integer not null,
      "lastUsedAt" integer not null
    ) strict
  `;

  yield* sql`
    create index "session_userId_idx" on "session" ("userId")
  `;
});
