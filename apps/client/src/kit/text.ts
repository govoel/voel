import { Native } from '@effect/ui-native';

const label = Native.defineView(
  () => new Native.Element<never, never, Pick<Native.ViewEvents, 'press'>, 'label'>('label'),
  {
    viewName: 'ViewManagerAdapter_ExpoUI_HostView',
    defaults: { matchContentsVertical: true },
    content: {
      viewName: 'ViewManagerAdapter_ExpoUI_TextView',
      defaults: { typography: 'bodyLarge' },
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
