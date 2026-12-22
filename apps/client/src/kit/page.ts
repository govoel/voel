import * as Native from '@effect/ui-native/Native';
import { View } from 'effect/ui';

import { colors } from './colors.ts';
import type { AppSymbol } from './symbols.ts';

const fill = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 } as const;

interface HeaderAction<Msg> {
  readonly title: string;
  readonly symbol: AppSymbol;
  readonly onPress: Msg;
}

type Empty = Readonly<Record<string, never>>;

const header = Native.defineView(
  () =>
    new Native.ViewElement<never, never, { readonly toolbarMenuItemPress: Empty }, 'header'>(
      'header'
    ),
  {
    viewName: (_node, { os }) =>
      os === 'android' ? 'RNSStackHeaderConfigAndroid' : 'RNSStackHeaderConfigIOS',
    defaults: ({ os }) =>
      os === 'android'
        ? { ...fill, collapsable: false }
        : { position: 'absolute', top: 0, left: 0, collapsable: false },
    // Buttons are child views on iOS, and one menu prop on Android.
    children: ({ os }) => os !== 'android',
    props: {
      action: (node, value, { os, set, color }) => {
        if (os === 'android') {
          const action = value as Omit<HeaderAction<unknown>, 'onPress'> | null;
          set(node, 'toolbarMenu', {
            children:
              action === null
                ? []
                : [
                    {
                      type: 'menuItem',
                      id: 'action',
                      title: action.title,
                      showAsAction: 'always',
                      drawableIconResourceName: action.symbol.android,
                      iconTintColorNormal: color(colors.text),
                    },
                  ],
          });
        }
      },
      large: (node, value, { os, set }) => {
        if (os === 'android') {
          set(node, 'type', value === true ? 'large' : 'small');
          set(node, 'scrollFlagScroll', value);
          set(node, 'scrollFlagExitUntilCollapsed', value);
          set(node, 'scrollFlagSnap', value);
        } else {
          set(node, 'largeTitleEnabled', value);
        }
      },
    },
  }
);

const headerItem = Native.defineView(
  () =>
    new Native.ViewElement<never, never, { readonly headerItemPress: Empty }, 'headerItem'>(
      'headerItem'
    ),
  {
    viewName: 'RNSStackHeaderItemIOS',
    defaults: {
      position: 'absolute',
      top: 0,
      left: 0,
      collapsable: false,
      respondsToOnPress: true,
      placement: 'trailing',
    },
  }
);

const barButton = <Msg>(
  _h: Native.H<Msg>,
  {
    id,
    title,
    symbol,
    onPress,
  }: {
    readonly id: string;
    readonly title: string;
    readonly symbol: string;
    readonly onPress: Msg;
  }
): Native.ViewElement<Msg, never, { readonly headerItemPress: Empty }, 'headerItem'> =>
  View.withFields(headerItem, {
    elementKey: id,
    elementProps: { itemId: id, title, icon: { type: 'sfSymbol', name: symbol } },
    handlers: { headerItemPress: onPress },
  });

// The title bar has to be mounted right inside its screen. React Native leaves this view out of the
// native tree, and so puts the bar there, as long as nothing but its layout is set.
const page = Native.defineView(
  () => new Native.ViewElement<never, never, Native.ViewEvents, 'page'>('page'),
  { viewName: 'RCTView', defaults: fill }
);

export const Page = <Msg>(
  h: Native.H<Msg>,
  {
    title,
    large = false,
    action,
    onClose,
  }: {
    readonly title: string;
    readonly large?: boolean;
    readonly action?: HeaderAction<Msg>;
    readonly onClose?: Msg;
  }
): Native.ViewElement<Msg, never, Native.ViewEvents, 'page'> => {
  const bar: Native.ViewElement<Msg, never, { readonly toolbarMenuItemPress: Empty }, 'header'> =
    View.withFields(header, {
      elementProps: {
        title,
        large,
        action: action === void 0 ? null : { title: action.title, symbol: action.symbol },
      },
      handlers: action === void 0 ? {} : { toolbarMenuItemPress: action.onPress },
    });
  const element: Native.ViewElement<Msg, never, Native.ViewEvents, 'page'> = page;
  // Android takes its bar from the last child.
  return element.forward((built) =>
    built.children(
      bar.children(
        action !== void 0 &&
          barButton(h, {
            id: 'action',
            title: action.title,
            symbol: action.symbol.ios,
            onPress: action.onPress,
          }),
        onClose !== void 0 &&
          barButton(h, { id: 'close', title: 'Close', symbol: 'xmark', onPress: onClose })
      )
    )
  );
};
