import { defineNativeView } from '#src/navigation/native/native-view.ts';
import type { Tab } from '#src/navigation/routes.ts';

interface StackEvents {
  readonly dismissed: { readonly screenKey: number };
  readonly transitionEnd: { readonly screenKey: number };
}

export const navStack = defineNativeView<Record<string, never>, StackEvents>()({
  tag: 'navigation.stack',
  viewName: 'ViewManagerAdapter_NavStack',
});

export const navTabStack = defineNativeView<{ readonly tab: Tab }, StackEvents>()({
  tag: 'navigation.tabStack',
  viewName: 'ViewManagerAdapter_NavStack',
});
