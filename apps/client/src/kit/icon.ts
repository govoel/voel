import { Image } from '@effect/ui-native/kit/Image';
import { SFSymbol } from '@effect/ui-native/kit/SFSymbol';
import type * as Native from '@effect/ui-native/Native';

import type { AppSymbol } from './symbols.ts';

export const Icon = <Msg>(
  h: Native.H<Msg>,
  {
    symbol,
    size,
    tint,
  }: { readonly symbol: AppSymbol; readonly size: number; readonly tint: Native.Color }
) =>
  SFSymbol(h, {
    props: { name: symbol.ios, size, tint },
    // React Native finds a drawable by its name.
    fallback: Image(h, { source: { uri: symbol.android } }).style({
      width: size,
      height: size,
      tintColor: tint,
    }),
  });
