import { Native } from '@effect/ui-native';
import { PlatformColor } from '@effect/ui-native/kit';

const labelColor = PlatformColor.make({ ios: 'label' });

const label = Native.defineView(
  () => new Native.Element<never, never, Pick<Native.ViewEvents, 'press'>, 'label'>('label'),
  {
    viewName: (_node, { os }) =>
      os === 'android' ? 'ViewManagerAdapter_ExpoUI_HostView' : 'RCTText',
    defaults: ({ os, color }) =>
      os === 'android'
        ? { matchContentsVertical: true }
        : { fontSize: 17, color: color(labelColor), accessible: true, ellipsizeMode: 'tail' },
    content: {
      viewName: (_node, { os }) =>
        os === 'android' ? 'ViewManagerAdapter_ExpoUI_TextView' : 'RCTRawText',
      defaults: ({ os }) => (os === 'android' ? { typography: 'bodyLarge' } : {}),
    },
    props: {
      text: ({ inner }, value, host) => {
        if (inner !== void 0) {
          host.set(inner, 'text', value);
        }
      },
    },
  }
);

export const Text = <Msg>(
  _h: Native.H<Msg>,
  { text }: { readonly text: string }
): Native.Element<Msg, never, Pick<Native.ViewEvents, 'press'>, 'label'> =>
  label.prop('text', text);
