import { Native } from '@effect/ui-native';
import type { TextProps } from '@expo/ui/jetpack-compose';
import type { font } from '@expo/ui/swift-ui/modifiers';
import { Match, Schema } from 'effect';

import { decodeOs } from '#src/os.ts';

const Variant = Schema.Literals(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'body', 'caption']);

const isVariant = Schema.is(Variant);

const label = Native.defineView(
  () => new Native.Element<never, never, Pick<Native.ViewEvents, 'press'>, 'label'>('label'),
  {
    viewName: 'ViewManagerAdapter_ExpoUI_HostView',
    defaults: { matchContentsVertical: true },
    content: { viewName: 'ViewManagerAdapter_ExpoUI_TextView' },
    props: {
      text: ({ inner }, value, host) => {
        if (inner !== void 0) {
          host.set(inner, 'text', value);
        }
      },
      variant: ({ inner }, value, host) => {
        if (inner === void 0) {
          return;
        }

        const { android, ios } = Match.value(isVariant(value) ? value : 'body').pipe(
          Match.withReturnType<{
            readonly android: Required<
              Pick<NonNullable<TextProps['style']>, 'typography' | 'fontWeight'>
            >;
            readonly ios: Required<Pick<Parameters<typeof font>[0], 'textStyle' | 'weight'>>;
          }>(),
          Match.when(Match.is('h1'), () => ({
            android: { typography: 'headlineLarge', fontWeight: '700' },
            ios: { textStyle: 'largeTitle', weight: 'bold' },
          })),
          Match.when(Match.is('h2'), () => ({
            android: { typography: 'headlineMedium', fontWeight: '700' },
            ios: { textStyle: 'title', weight: 'bold' },
          })),
          Match.when(Match.is('h3'), () => ({
            android: { typography: 'headlineSmall', fontWeight: '600' },
            ios: { textStyle: 'title2', weight: 'semibold' },
          })),
          Match.when(Match.is('h4'), () => ({
            android: { typography: 'titleLarge', fontWeight: '600' },
            ios: { textStyle: 'title3', weight: 'semibold' },
          })),
          Match.when(Match.is('h5'), () => ({
            android: { typography: 'titleMedium', fontWeight: '500' },
            ios: { textStyle: 'headline', weight: 'medium' },
          })),
          Match.when(Match.is('h6'), () => ({
            android: { typography: 'titleSmall', fontWeight: '500' },
            ios: { textStyle: 'subheadline', weight: 'medium' },
          })),
          Match.when(Match.is('body'), () => ({
            android: { typography: 'bodyLarge', fontWeight: '400' },
            ios: { textStyle: 'body', weight: 'regular' },
          })),
          Match.when(Match.is('caption'), () => ({
            android: { typography: 'bodySmall', fontWeight: '400' },
            ios: { textStyle: 'caption', weight: 'regular' },
          })),
          Match.exhaustive
        );

        Match.exhaustive(
          Match.value(decodeOs(host.os)).pipe(
            Match.when(Match.is('android'), () => {
              host.set(inner, 'typography', android.typography);
              host.set(inner, 'fontWeight', android.fontWeight);
            }),
            Match.when(Match.is('ios'), () => {
              host.set(inner, 'modifiers', [{ $type: 'font', ...ios }]);
            })
          )
        );
      },
    },
  }
);

export const Text = <Msg>(
  _h: Native.H<Msg>,
  { text, variant }: { readonly text: string; readonly variant?: typeof Variant.Type }
): Native.Element<Msg, never, Pick<Native.ViewEvents, 'press'>, 'label'> =>
  label.props({ text, variant });
