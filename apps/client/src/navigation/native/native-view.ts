import * as Native from '@effect/ui-native/Native';
import { View } from 'effect/ui';

export const defineNativeView =
  <Props extends Readonly<Record<string, unknown>>, Events extends object>() =>
  <const Tag extends string>({ tag, ...kind }: { readonly tag: Tag } & Native.ViewKind) => {
    const base = Native.defineView(
      () => new Native.ViewElement<never, never, Events, Tag, Props>(tag),
      kind
    );
    return <Msg>(
      _h: Native.H<Msg>,
      options: {
        readonly props: Props;
        readonly on: { readonly [K in keyof Events]: View.Handler<NoInfer<Msg>, Events[K]> };
      }
    ) => {
      const element: Native.ViewElement<Msg, never, Events, Tag, Props> = base;
      return View.withFields(element, { elementProps: options.props, handlers: options.on });
    };
  };
