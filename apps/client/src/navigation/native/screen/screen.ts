import { Schema } from 'effect';

import { defineNativeView } from '#src/navigation/native/native-view.ts';
import { MaterialSymbol } from '#src/navigation/native/symbols/material-symbols.ts';
import { SfSymbol } from '#src/navigation/native/symbols/sf-symbols.ts';
import type { ScreenKey } from '#src/navigation/navigator.ts';

export class BarItem extends Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  sfSymbol: SfSymbol,
  materialSymbol: MaterialSymbol,
}) {}

export const navScreen = defineNativeView<
  {
    readonly screenKey: ScreenKey;
    readonly title: string;
    readonly leaving: boolean;
    readonly preventDismiss: boolean;
    readonly trailingItems: ReadonlyArray<typeof BarItem.Type>;
  },
  { readonly itemPress: { readonly id: string }; readonly dismissPrevented: object }
>()({ tag: 'navigation.screen', viewName: 'ViewManagerAdapter_NavScreen' });
