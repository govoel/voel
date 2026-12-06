import { Native } from '@effect/ui-native';

/**
 * Registers an Expo Modules view, the Fabric component `ViewManagerAdapter_<module>[_<view>]`. Inline modules
 * define one view each and use the module's default view, so they leave out `view`.
 */
export const defineExpoView = <Events extends object, const Tag extends string>({
  tag,
  module,
  view,
  props,
  events,
}: {
  readonly tag: Tag;
  readonly module: string;
  readonly view?: string;
  readonly props?: Native.ViewKind['props'];
  readonly events?: Native.ViewKind['events'];
}) =>
  Native.defineView(() => new Native.ViewElement<never, never, Events, Tag>(tag), {
    viewName:
      view === void 0 ? `ViewManagerAdapter_${module}` : `ViewManagerAdapter_${module}_${view}`,
    props,
    events,
  });

/** The builder `defineExpoView` registered, for the message type of the caller. */
export type ExpoViewElement<Msg, Base> =
  Base extends Native.ViewElement<never, never, infer Events, infer Tag>
    ? Native.ViewElement<Msg, never, Events, Tag>
    : never;
