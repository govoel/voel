import { defineNativeView } from '#src/navigation/native/native-view.ts';

export const navSheet = defineNativeView<
  { readonly presented: boolean; readonly dismissible: boolean },
  {
    readonly dismissed: object;
    readonly transitionEnd: object;
  }
>()({ tag: 'navigation.sheet', viewName: 'ViewManagerAdapter_NavSheet' });
