// Bindings for the @expo/ui views the navigation containers use, through Fabric (no React).
import type { Native } from '@effect/ui-native';

import { resolveIconSource } from './asset.ts';
import type { ExpoViewElement } from './expo-view.ts';
import { defineExpoView } from './expo-view.ts';

const hostBase = defineExpoView<object, 'expo-ui.host'>({
  tag: 'expo-ui.host',
  module: 'ExpoUI',
  view: 'HostView',
});

/** The SwiftUI or Jetpack Compose root that @expo/ui views render in. */
export const Host = <Msg>(
  _h: Native.H<Msg>,
  { seedColor }: { readonly seedColor?: Native.Color } = {}
) => {
  const base: ExpoViewElement<Msg, typeof hostBase> = hostBase;
  return base.props({ seedColor }).style({ flex: 1 });
};

const slotBase = defineExpoView<object, 'expo-ui.slot'>({
  tag: 'expo-ui.slot',
  module: 'ExpoUI',
  view: 'SlotView',
  props: {
    name: (node, value, host) => {
      host.set(node, host.os === 'android' ? 'slotName' : 'name', value);
    },
  },
});

/** Marks its children as the named slot of the parent view. */
export const Slot = <Msg>(_h: Native.H<Msg>, { name }: { readonly name: string }) => {
  const base: ExpoViewElement<Msg, typeof slotBase> = slotBase;
  return base.props({ name });
};

const iconBase = defineExpoView<object, 'expo-ui.icon'>({
  tag: 'expo-ui.icon',
  module: 'ExpoUI',
  view: 'IconView',
  props: {
    source: (node, value, host) => {
      host.set(
        node,
        'source',
        typeof value === 'number' ? resolveIconSource({ asset: value, device: host.device }) : value
      );
    },
  },
});

/**
 * Compose `Icon`, from a static `.xml` import of `@expo/material-symbols`, tinted with the content
 * colour around it. Android only.
 */
export const Icon = <Msg>(_h: Native.H<Msg>, { source }: { readonly source: number }) => {
  const base: ExpoViewElement<Msg, typeof iconBase> = iconBase;
  return base.props({ source, inheritTint: true });
};
