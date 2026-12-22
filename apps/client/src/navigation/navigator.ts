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
    areaRoot: Schema.Literals(['staysUnderPushed', 'closesWhenCovered']),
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
        $.props.areaRoot === 'closesWhenCovered'
          ? Navigation.closeAreaWithFirstPushed($.model, step)
          : step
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
  subscriptions: ({ model }) => {
    const canGoBack = Option.isSome(Navigation.back(model));
    return [
      Linking.onURL((url) => NavigatorMessage.ReceivedUrl({ url })),
      canGoBack && BackHandler.onPress(NavigatorMessage.PressedBack()),
    ];
  },
});
