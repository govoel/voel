import { Native } from '@effect/ui-native';

import { decodeOs } from '#src/kit/os.ts';
import type { Os } from '#src/kit/os.ts';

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
