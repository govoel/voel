import { Native } from '@effect/ui-native';
import { PlatformColor } from '@effect/ui-native/kit';

const color = PlatformColor.make({ ios: 'label' });

const composeHost = Native.defineView(
  () => new Native.ViewElement<never, never, Native.ViewEvents, 'composeHost'>('composeHost'),
  { viewName: 'ViewManagerAdapter_ExpoUI_HostView', defaults: { matchContentsVertical: true } }
);

const composeText = Native.defineView(
  () => new Native.ViewElement<never, never, Native.ViewEvents, 'composeText'>('composeText'),
  { viewName: 'ViewManagerAdapter_ExpoUI_TextView', defaults: { typography: 'bodyLarge' } }
);

export const Text = <Msg>(
  h: Native.H<Msg>,
  { os, text }: { readonly os: 'android' | 'ios'; readonly text: string }
): Native.Element<Msg, never, Pick<Native.ViewEvents, 'press'>> =>
  os === 'android'
    ? composeHost.children(composeText.prop('text', text))
    : h.text.style({ fontSize: 17, color }).children(text);
