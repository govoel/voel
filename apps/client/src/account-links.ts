import { Native } from '@effect/ui-native';
import { Image, Pressable, SFSymbol } from '@effect/ui-native/kit';
import { Array, Match, Schema } from 'effect';
import { UiSchema } from 'effect/ui';

import { colors } from '#src/kit/colors.ts';
import { AccountPage, Navigator, NavigatorMessage } from '#src/navigator.ts';

const links = [
  { page: 'Profile', sfSymbol: 'person.crop.circle', drawable: 'symbol_account_circle' },
  { page: 'Servers', sfSymbol: 'server.rack', drawable: 'symbol_dns' },
  { page: 'Settings', sfSymbol: 'gearshape', drawable: 'symbol_settings' },
] as const;

const styles = {
  android: {
    group: { borderRadius: 20, gap: 2 },
    row: { borderRadius: 4 },
    label: {},
  },
  ios: {
    group: { borderRadius: 26 },
    row: {},
    label: { borderTopWidth: 0.33, borderTopColor: colors.separator },
  },
} as const;

const AccountLinksMessage = UiSchema.TaggedEnum({ PressedLink: { page: AccountPage } });

export const AccountLinks = Native.component({
  name: 'AccountLinks',
  props: Schema.Struct({ os: Schema.Literals(['android', 'ios']) }),
  model: Schema.Null,
  message: AccountLinksMessage,
}).make({
  init: () => null,
  update: {
    PressedLink: ($, { page }) =>
      Match.value($.props.os).pipe(
        Match.literalsExhaustive({
          android: () =>
            $.send(Navigator, NavigatorMessage.ClosedAccount()).send(
              Navigator,
              NavigatorMessage.OpenedAccountPage({ page })
            ),
          ios: () => $.send(Navigator, NavigatorMessage.OpenedAccountPage({ page })),
        })
      ),
  },
  view: (h) => {
    const { group, row, label } = styles[h.props.os];
    return h.view
      .style({ marginHorizontal: 16, marginBottom: 16, overflow: 'hidden', ...group })
      .children(
        Array.map(links, ({ page, sfSymbol, drawable }, index) =>
          Pressable(h, {
            onPress: AccountLinksMessage.PressedLink({ page }),
            props: { android_ripple: {}, pressedStyle: { opacity: 0.5 } },
          })
            .key(page)
            .style({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 16,
              paddingHorizontal: 16,
              overflow: 'hidden',
              backgroundColor: colors.container,
              ...row,
            })
            .props({ accessible: true, accessibilityRole: 'button', accessibilityLabel: page })
            .children(
              h.view.style({ width: 28, alignItems: 'center' }).children(
                SFSymbol(h, {
                  props: { name: sfSymbol, size: 22, tint: colors.accent },
                  fallback: Image(h, { source: { uri: drawable } }).style({
                    width: 24,
                    height: 24,
                    tintColor: colors.accent,
                  }),
                })
              ),
              h.view
                .style({
                  flex: 1,
                  minHeight: 56,
                  justifyContent: 'center',
                  ...(index > 0 && label),
                })
                .children(h.text.style({ fontSize: 17, color: colors.text }).children(page))
            )
        )
      );
  },
});
