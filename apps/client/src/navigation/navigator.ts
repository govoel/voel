import * as BackHandler from '@effect/ui-native/kit/BackHandler';
import * as Linking from '@effect/ui-native/kit/Linking';
import { Option, Schema } from 'effect';
import { Component, UiSchema } from 'effect/ui';

import { AppRoute } from '#routes';

import { linked } from './links.ts';
import * as Navigation from './navigation.ts';

export const NavigatorMessage = UiSchema.TaggedEnum({
  RequestedMove: { move: Navigation.Move },
  TappedTab: { tab: Navigation.TabName },
  PressedBack: {},
  ReceivedUrl: { url: Schema.String },
});

export const Navigator = Component.define({
  name: 'Navigator',
  props: Schema.Struct({
    initialLink: Schema.NullOr(AppRoute),
    // Whether the account area's root goes once a screen opens over it, as a bottom sheet does.
    areaRootGivesWay: Schema.Boolean,
  }),
  model: Navigation.Navigation,
  message: NavigatorMessage,
  shares: { value: ({ model }) => model, receives: ['RequestedMove', 'TappedTab'] },
  restore: false,
}).make({
  init: ({ props: { initialLink } }) =>
    initialLink === null
      ? Navigation.start
      : Navigation.move(Navigation.start, Navigation.Move.Follow({ route: initialLink })),
  update: ($, message) => {
    const move = (step: Navigation.Move) =>
      Navigation.move(
        $.model,
        $.props.areaRootGivesWay ? Navigation.pastAreaRoot($.model, step) : step
      );
    const moveSome = Option.match({ onNone: () => $.model, onSome: move });
    return NavigatorMessage.match(message, {
      RequestedMove: ({ move: step }) => move(step),
      TappedTab: ({ tab }) => move(Navigation.tap($.model, tab)),
      PressedBack: () => moveSome(Navigation.back($.model)),
      ReceivedUrl: ({ url }) =>
        moveSome(Option.map(linked(url), (route) => Navigation.Move.Follow({ route }))),
    });
  },
  subscriptions: ({ model }) => [
    Linking.onURL((url) => NavigatorMessage.ReceivedUrl({ url })),
    // Without a handler, Back leaves the app.
    Option.isSome(Navigation.back(model)) && BackHandler.onPress(NavigatorMessage.PressedBack()),
  ],
});
