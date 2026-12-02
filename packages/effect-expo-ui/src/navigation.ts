import { Schema } from 'effect';

export const EntryId = Schema.NonEmptyString.pipe(
  Schema.brand('@repo/effect-expo-ui/navigation/EntryId')
);
export class NavigationSnapshot extends Schema.Struct({
  path: Schema.NonEmptyArray(EntryId),
  removed: Schema.Array(EntryId),
  exited: Schema.Array(EntryId),
}) {}
