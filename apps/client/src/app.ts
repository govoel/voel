import { Native } from '@effect/ui-native';
import { Appearance, StatusBar } from '@effect/ui-native/kit';
import { Array, Match, Schema, Stream } from 'effect';
import { Component, Subscription } from 'effect/ui';

import { PageScroll } from '#src/kit/page-scroll.ts';
import { BottomSheet, Sheet } from '#src/kit/sheet.ts';
import { Header, Stack, StackScreen } from '#src/kit/stack.ts';
import { Text } from '#src/kit/text.ts';
import { Library } from '#src/library.ts';
import { Navigator, NavigatorMessage } from '#src/navigator.ts';
import { AppRoute } from '#src/routes.ts';

const AppNoDeps = Native.component({
  name: 'App',
  props: Schema.Struct({ os: Schema.Literals(['android', 'ios']), initialRoute: AppRoute }),
  model: Schema.Null,
  message: NavigatorMessage,
  reads: { navigator: Navigator },
}).make({
  init: () => null,
  update: ($, message) => $.send(Navigator, message),
  subscriptions: ({ props }) => [
    props.os === 'android' &&
      Subscription.make(
        'statusBar',
        Appearance.changes.pipe(
          Stream.tap((scheme) =>
            StatusBar.setStyle(scheme === 'dark' ? 'light-content' : 'dark-content')
          ),
          Stream.drain
        )
      ),
  ],
  view: (h) => {
    const { account } = h.reads.navigator;

    const accountLinks = Array.map(
      [AppRoute.Profile(), AppRoute.Servers(), AppRoute.Settings()],
      (route) =>
        h.view
          .key(route._tag)
          .style({ padding: 16 })
          .props({ accessible: true, accessibilityRole: 'button', accessibilityLabel: route._tag })
          .on('press', NavigatorMessage.OpenedRoute({ route }))
          .children(Text(h, { os: h.props.os, text: route._tag }))
    );

    const accountPageScreens = Array.map(account.screens, ({ id, route, isClosing }) =>
      StackScreen(h, { key: `${AppRoute.print(route)}#${id}`, isClosing })
        .on('dismiss', NavigatorMessage.ClosedScreen({ id }))
        .children(PageScroll(h), Header(h, { title: route._tag }))
    );

    return h.view.style({ flex: 1 }).children(
      Match.value(h.props.os).pipe(
        Match.literalsExhaustive({
          android: () => [
            Stack(h).children(
              StackScreen(h, { key: 'Library' }).children(Library(h, {})),
              accountPageScreens
            ),
            BottomSheet(h)
              .prop('isOpen', account.isOpen)
              .on('nativeDismiss', NavigatorMessage.ClosedAccount())
              .children(accountLinks),
          ],
          ios: () => [
            Library(h, {}),
            Sheet(h)
              .prop('isOpen', account.isOpen)
              .on('nativeDismiss', NavigatorMessage.ClosedAccount())
              .children(
                Stack(h).children(
                  StackScreen(h, { key: 'Account' }).children(
                    PageScroll(h).children(accountLinks),
                    Header(h, {
                      title: 'Account',
                      action: {
                        title: 'Close',
                        sfSymbol: 'xmark',
                        onPress: NavigatorMessage.ClosedAccount(),
                      },
                    })
                  ),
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
