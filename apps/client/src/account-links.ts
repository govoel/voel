import { Native } from '@effect/ui-native';
import { Image, PlatformColor, Pressable, SFSymbol } from '@effect/ui-native/kit';
import { Array, Schema } from 'effect';

import { Text } from '#src/kit/text.ts';
import { Navigator, NavigatorMessage } from '#src/navigator.ts';
import { AppRoute } from '#src/routes.ts';

const links = [
  { route: AppRoute.Profile(), sfSymbol: 'person.crop.circle', drawable: 'symbol_account_circle' },
  { route: AppRoute.Servers(), sfSymbol: 'server.rack', drawable: 'symbol_dns' },
  { route: AppRoute.Settings(), sfSymbol: 'gearshape', drawable: 'symbol_settings' },
] as const;

const styles = {
  android: {
    group: { borderRadius: 20, gap: 2 },
    row: {
      borderRadius: 4,
      backgroundColor: PlatformColor.make({ android: '?attr/colorSurfaceContainerHigh' }),
    },
    label: {},
    press: {
      android_ripple: {
        color: PlatformColor.make({ android: '?attr/colorOnSurface' }),
        alpha: 0.1,
      },
    },
  },
  ios: {
    group: { borderRadius: 26 },
    row: { backgroundColor: PlatformColor.make({ ios: 'secondarySystemGroupedBackground' }) },
    label: { borderTopWidth: 0.33, borderTopColor: PlatformColor.make({ ios: 'separator' }) },
    press: { pressedStyle: { opacity: 0.5 } },
  },
} as const;

export const AccountLinks = Native.component({
  name: 'AccountLinks',
  props: Schema.Struct({ os: Schema.Literals(['android', 'ios']) }),
  model: Schema.Null,
  message: NavigatorMessage,
}).make({
  init: () => null,
  update: ($, message) => $.send(Navigator, message),
  view: (h) => {
    const { group, row, label, press } = styles[h.props.os];

    return h.view
      .style({ marginHorizontal: 16, marginBottom: 16, overflow: 'hidden', ...group })
      .children(
        Array.map(links, ({ route, sfSymbol, drawable }, index) =>
          Pressable(h, {
            onPress: NavigatorMessage.OpenedRoute({ route }),
            props: press,
          })
            .key(route._tag)
            .style({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 16,
              paddingHorizontal: 16,
              overflow: 'hidden',
              ...row,
            })
            .props({
              accessible: true,
              accessibilityRole: 'button',
              accessibilityLabel: route._tag,
            })
            .children(
              h.view.style({ width: 28, alignItems: 'center' }).children(
                SFSymbol(h, {
                  props: {
                    name: sfSymbol,
                    size: 22,
                    tint: PlatformColor.make({ ios: 'systemBlue' }),
                  },
                  fallback: Image(h, { source: { uri: drawable } }).style({
                    width: 24,
                    height: 24,
                    tintColor: PlatformColor.make({ android: '?attr/colorPrimary' }),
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
                .children(Text(h).children(route._tag))
            )
        )
      );
  },
});
