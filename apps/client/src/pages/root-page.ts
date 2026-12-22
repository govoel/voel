import * as Native from '@effect/ui-native/Native';
import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';

import { Page } from '#kit/page';
import { PageScroll } from '#kit/scroll';
import { symbols } from '#kit/symbols';
import { Move } from '#navigation/navigation';
import { Navigator, NavigatorMessage } from '#navigation/navigator';
import { ScreenId } from '#navigation/stacks';
import { AppRoute } from '#routes';

const RootPageMessage = UiSchema.TaggedEnum({ PressedAccountButton: {} });

export const RootPage = Native.component({
  name: 'RootPage',
  props: Schema.Struct({ screen: ScreenId, title: Schema.String }),
  model: Schema.Null,
  message: RootPageMessage,
}).make({
  init: () => null,
  update: ($) =>
    $.send(
      Navigator,
      NavigatorMessage.RequestedMove({
        move: Move.Open({ from: $.props.screen, route: AppRoute.Account() }),
      })
    ),
  view: (h) =>
    Page(h, {
      title: h.props.title,
      large: true,
      action: {
        title: 'Account',
        symbol: symbols.account,
        onPress: RootPageMessage.PressedAccountButton(),
      },
    }).children(PageScroll(h)),
});
