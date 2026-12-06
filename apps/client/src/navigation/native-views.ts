import * as Native from '@effect/ui-native/Native';
import { Schema } from 'effect';
import { View } from 'effect/ui';

import type { ScreenKey } from '#src/navigation/navigator.ts';
import { Tab } from '#src/navigation/routes.ts';

// `Native.ViewElement` can't type its props, and `Native.Element` has no `children`.
class NativeViewElement<
  out Msg,
  out R,
  in out Events,
  out Tag extends string,
  in out Props extends object,
> extends Native.Element<Msg, R, Events, Tag, Native.ViewStyle, Props> {
  declare public readonly '~With'?: NativeViewElement<Msg, R | this['~Add'], Events, Tag, Props>;

  public children<This, const C extends ReadonlyArray<Native.NoTextInput<Msg, unknown>>>(
    this: This,
    ...inputs: C
  ): View.WithRequirements<This, View.Requirements<C[number]>>;
  public children(...inputs: ReadonlyArray<View.Input<Msg, unknown>>): unknown {
    return View.withNoTextContent(this, inputs, Native.vocabulary);
  }
}

const defineNativeView = <
  Props extends Readonly<Record<string, unknown>>,
  Events extends object,
  const Tag extends string,
>({
  tag,
  ...kind
}: { readonly tag: Tag } & Native.ViewKind) => {
  const base = Native.defineView(
    () => new NativeViewElement<never, never, Events, Tag, Props>(tag),
    kind
  );
  return <Msg>(
    _h: Native.H<Msg>,
    options: {
      readonly props: Props;
      readonly on: { readonly [K in keyof Events]: View.Handler<NoInfer<Msg>, Events[K]> };
    }
  ) => {
    const element: NativeViewElement<Msg, never, Events, Tag, Props> = base;
    return View.withFields(element, { elementProps: options.props, handlers: options.on });
  };
};

export class TabItem extends Schema.Struct({
  key: Tab,
  title: Schema.String,
  sfSymbol: Schema.String,
  selectedSfSymbol: Schema.String,
  search: Schema.Boolean,
}) {}

export class BarItem extends Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  sfSymbol: Schema.String,
}) {}

export const navigationFrame = defineNativeView<
  Record<string, never>,
  Record<string, never>,
  'navigation.frame'
>({
  tag: 'navigation.frame',
  viewName: (_, host) => (host.os === 'android' ? 'ViewManagerAdapter_ExpoUI_HostView' : 'RCTView'),
});

interface StackEvents {
  readonly dismissed: { readonly screenKey: number };
  readonly transitionEnd: { readonly screenKey: number };
}

export const navStack = defineNativeView<Record<string, never>, StackEvents, 'navigation.stack'>({
  tag: 'navigation.stack',
  viewName: 'ViewManagerAdapter_NavStack',
});

/** A tab's stack, which the tab bar finds by its tab rather than its position, as tabs mount lazily. */
export const navTabStack = defineNativeView<
  { readonly tab: Tab },
  StackEvents,
  'navigation.tabStack'
>({ tag: 'navigation.tabStack', viewName: 'ViewManagerAdapter_NavStack' });

export const navScreen = defineNativeView<
  {
    readonly screenKey: ScreenKey;
    readonly title: string;
    readonly leaving: boolean;
    readonly preventDismiss: boolean;
    readonly trailingItems: ReadonlyArray<typeof BarItem.Type>;
  },
  { readonly itemPress: { readonly id: string }; readonly dismissPrevented: object },
  'navigation.screen'
>({ tag: 'navigation.screen', viewName: 'ViewManagerAdapter_NavScreen' });

class NativeTabSelected extends Schema.Struct({ key: Tab, counter: Schema.Int }) {}

export const navTabs = defineNativeView<
  { readonly tabs: ReadonlyArray<typeof TabItem.Type>; readonly selected: Tab },
  { readonly tabSelected: { readonly key: Tab }; readonly tabReselected: { readonly key: Tab } },
  'navigation.tabs'
>({
  tag: 'navigation.tabs',
  viewName: 'ViewManagerAdapter_NavTabs',
  props: {
    selected: (node, selected, host) => {
      host.set(node, 'selected', selected);
      host.set(node, 'counter', node.eventCount);
    },
  },
  events: {
    topTabSelected: (node, payload: unknown, host) => {
      if (Schema.is(NativeTabSelected)(payload)) {
        node.eventCount = payload.counter;
        host.fire(node, 'tabSelected', { key: payload.key });
      }
    },
  },
});

export const navSheet = defineNativeView<
  { readonly presented: boolean; readonly preventDismiss: boolean },
  {
    readonly dismissed: object;
    readonly dismissAttempted: object;
    readonly transitionEnd: object;
  },
  'navigation.sheet'
>({ tag: 'navigation.sheet', viewName: 'ViewManagerAdapter_NavSheet' });
