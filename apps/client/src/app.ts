import { Native } from '@effect/ui-native';
import { Array, Match, Schema } from 'effect';
import { Component } from 'effect/ui';

import { Library } from '#src/components/library.ts';
import { Navigator, NavigatorMessage } from '#src/components/navigator.ts';
import { Os } from '#src/kit/os.ts';
import { PageScroll } from '#src/kit/page-scroll.ts';
import { Sheet } from '#src/kit/sheet.ts';
import { Stack, StackScreen } from '#src/kit/stack.ts';
import { Text } from '#src/kit/text.ts';
import { AppRoute } from '#src/routes.ts';

const AppNoDeps = Native.component({
  name: 'App',
  props: Schema.Struct({ os: Os, initialRoute: AppRoute }),
  model: Schema.Null,
  message: NavigatorMessage,
  reads: { navigator: Navigator },
}).make({
  init: () => null,
  update: ($, message) => $.send(Navigator, message),
  view: (h) => {
    const { account } = h.reads.navigator;

    const accountLinks = Array.map(
      [AppRoute.Profile(), AppRoute.Servers(), AppRoute.Settings()],
      (route) =>
        Text(h, { text: route._tag })
          .key(route._tag)
          .style({ margin: 16 })
          .props({ accessible: true, accessibilityLabel: route._tag, accessibilityRole: 'button' })
          .on('press', NavigatorMessage.OpenedRoute({ route }))
    );

    const accountPageScreens = Array.map(account.screens, ({ id, route, isClosing }) =>
      StackScreen(h, {
        key: `${AppRoute.print(route)}#${id}`,
        header: { title: route._tag },
        isClosing,
        onDismiss: NavigatorMessage.ClosedScreen({ id }),
      }).children(PageScroll(h))
    );

    return h.view.style({ flex: 1 }).children(
      Match.value(h.props.os).pipe(
        Match.literalsExhaustive({
          android: () => [
            Stack(h).children(
              StackScreen(h, { key: 'Library' }).children(Library(h, {})),
              accountPageScreens
            ),
            Sheet(h, {
              size: 'content',
              isOpen: account.isOpen,
              onDismiss: NavigatorMessage.ClosedAccount(),
            }).children(accountLinks),
          ],
          ios: () => [
            Library(h, {}),
            Sheet(h, {
              size: 'full',
              isOpen: account.isOpen,
              onDismiss: NavigatorMessage.ClosedAccount(),
            }).children(
              Stack(h).children(
                StackScreen(h, {
                  key: 'Account',
                  header: { title: 'Account' },
                }).children(PageScroll(h).children(accountLinks)),
                accountPageScreens
              )
            ),
          ],
        })
      )
    );
  },
});

export const App = Component.provide(AppNoDeps, [
  { provider: Navigator, props: ({ os, initialRoute }) => ({ os, initialRoute }) },
]);
