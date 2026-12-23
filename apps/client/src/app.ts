import { Native } from '@effect/ui-native';
import { Array, Match, Schema } from 'effect';
import { Component } from 'effect/ui';

import { AccountLinks } from '#src/account-links.ts';
import { colors } from '#src/kit/colors.ts';
import { PageScroll } from '#src/kit/page-scroll.ts';
import { BottomSheet, BottomSheetContent, Sheet } from '#src/kit/sheet.ts';
import { Header, Stack, StackScreen } from '#src/kit/stack.ts';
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
  view: (h) => {
    const { isAccountOpen, accountPages } = h.reads.navigator;
    const accountLinks = AccountLinks(h, {
      props: { os: h.props.os },
      fallback: () =>
        h.text
          .style({ marginHorizontal: 32, fontSize: 17, color: colors.text })
          .prop('accessibilityRole', 'alert')
          .children('Something went wrong.'),
    });
    const accountPageScreens = Array.map(accountPages, ({ page, isClosing }) =>
      StackScreen(h, { key: AppRoute.print(page), isClosing })
        .on('dismiss', NavigatorMessage.ClosedAccountPage({ page }))
        .children(PageScroll(h), Header(h, { title: page._tag }))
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
              .prop('isOpen', isAccountOpen)
              .on('nativeDismiss', NavigatorMessage.ClosedAccount())
              .children(BottomSheetContent(h).children(accountLinks)),
          ],
          ios: () => [
            Library(h, {}),
            Sheet(h)
              .prop('isOpen', isAccountOpen)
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
