import { Schema } from 'effect';

export const Os = Schema.Literals(['android', 'ios']);

// oxlint-disable-next-line effecttsgo/schema-sync -- Native.defineView callbacks are synchronous.
export const decodeOs = Schema.decodeUnknownSync(Os);
