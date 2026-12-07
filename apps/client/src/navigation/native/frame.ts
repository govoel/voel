import { defineNativeView } from '#src/navigation/native/native-view.ts';

export const navigationFrame = defineNativeView<Record<string, never>, Record<string, never>>()({
  tag: 'navigation.frame',
  viewName: (_, host) => (host.os === 'android' ? 'ViewManagerAdapter_ExpoUI_HostView' : 'RCTView'),
});
