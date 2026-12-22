import * as Native from '@effect/ui-native/Native';
import { Schema } from 'effect';
import { UiSchema } from 'effect/ui';

import { Page } from '#kit/page';
import { PageScroll } from '#kit/scroll';
import { Section } from '#kit/section';
import { symbols } from '#kit/symbols';
import { Move } from '#navigation/navigation';
import { Navigator, NavigatorMessage } from '#navigation/navigator';
import { ScreenId } from '#navigation/stacks';
import { AppRoute } from '#routes';

const AccountPageMessage = UiSchema.TaggedEnum({
  PressedCloseButton: {},
  PressedLink: { route: AppRoute },
});

export const AccountPage = Native.component({
  name: 'AccountPage',
  props: Schema.Struct({
    screen: ScreenId,
    frame: Schema.Literals(['screen', 'sheet']),
  }),
  model: Schema.Null,
  message: AccountPageMessage,
}).make({
  init: () => null,
  update: ($, message) =>
    $.send(
      Navigator,
      NavigatorMessage.RequestedMove({
        move: AccountPageMessage.match(message, {
          PressedCloseButton: () => Move.Close({ screen: $.props.screen }),
          PressedLink: ({ route }) => Move.Open({ from: $.props.screen, route }),
        }),
      })
    ),
  view: (h) => {
    const links = Section(h, {
      rows: [
        {
          title: 'Profile',
          symbol: symbols.account,
          onPress: AccountPageMessage.PressedLink({ route: AppRoute.Profile() }),
        },
        {
          title: 'Servers',
          symbol: symbols.servers,
          onPress: AccountPageMessage.PressedLink({ route: AppRoute.Servers() }),
        },
        {
          title: 'Settings',
          symbol: symbols.settings,
          onPress: AccountPageMessage.PressedLink({ route: AppRoute.Settings() }),
        },
      ],
    });
    return h.props.frame === 'screen'
      ? Page(h, { title: 'Account', onClose: AccountPageMessage.PressedCloseButton() }).children(
          PageScroll(h).children(links)
        )
      : links;
  },
});
