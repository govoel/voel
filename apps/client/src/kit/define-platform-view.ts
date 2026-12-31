import { Native } from '@effect/ui-native';
import { Schema } from 'effect';

import { Os } from '#src/os.ts';

// oxlint-disable-next-line effecttsgo/schema-sync -- defineView's callbacks are synchronous
const decodeOs = Schema.decodeUnknownSync(Os);

export const definePlatformView = <
  Element extends ReturnType<Parameters<typeof Native.defineView>[0]>,
>(
  make: () => Element,
  viewFor: (os: typeof Os.Type) => {
    readonly viewName: string;
    readonly defaults: Exclude<
      Native.ViewKind['defaults'],
      ((host: Native.ViewHost) => unknown) | undefined
    >;
    readonly children?: boolean;
  }
) =>
  Native.defineView(make, {
    viewName: (_node, { os }) => viewFor(decodeOs(os)).viewName,
    defaults: ({ os }) => viewFor(decodeOs(os)).defaults,
    children: ({ os }) => viewFor(decodeOs(os)).children ?? true,
  });
