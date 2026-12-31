import { Native } from '@effect/ui-native';
import { Match } from 'effect';
import type { SFSymbol } from 'sf-symbols-typescript';

import { definePlatformView } from '#src/kit/define-platform-view.ts';
import type { AndroidSymbol } from '#src/kit/icon.ts';

const fill = { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 } as const;

const stack = Native.defineView(
  () => new Native.ViewElement<never, never, Native.ViewEvents, 'stack'>('stack'),
  { viewName: 'RNSStackHost', defaults: { flex: 1 } }
);

export const Stack = <Msg>(
  _h: Native.H<Msg>
): Native.ViewElement<Msg, never, Native.ViewEvents, 'stack'> => stack;

interface StackScreenEvents {
  readonly dismiss: { readonly isNativeDismiss: boolean };
}

const stackScreen = Native.defineView(
  () => new Native.ViewElement<never, never, StackScreenEvents, 'stackScreen'>('stackScreen'),
  { viewName: 'RNSStackScreen', defaults: fill }
);

interface HeaderEvents {
  readonly toolbarMenuItemPress: { readonly id: string };
}

const header = definePlatformView(
  () => new Native.ViewElement<never, never, HeaderEvents, 'header'>('header'),
  (os) =>
    Match.value(os).pipe(
      Match.literalsExhaustive({
        android: () => ({
          viewName: 'RNSStackHeaderConfigAndroid',
          defaults: fill,
          children: false,
        }),
        ios: () => ({
          viewName: 'RNSStackHeaderConfigIOS',
          defaults: { position: 'absolute', top: 0, left: 0 },
        }),
      })
    )
);

interface HeaderItemEvents {
  readonly headerItemPress: Readonly<Record<string, never>>;
}

const headerItem = Native.defineView(
  () => new Native.ViewElement<never, never, HeaderItemEvents, 'headerItem'>('headerItem'),
  {
    viewName: 'RNSStackHeaderItemIOS',
    defaults: {
      position: 'absolute',
      top: 0,
      left: 0,
      respondsToOnPress: true,
    },
  }
);

const Header = <Msg>(
  _h: Native.H<Msg>,
  {
    title,
    action,
  }: {
    readonly title: string;
    readonly action?: {
      readonly title: string;
      readonly icon: { readonly ios: SFSymbol; readonly android: AndroidSymbol };
      readonly onPress: Msg;
    };
  }
): Native.ViewElement<Msg, never, HeaderEvents, 'header'> => {
  const bar: Native.ViewElement<Msg, never, HeaderEvents, 'header'> = header.prop('title', title);
  const item: Native.ViewElement<Msg, never, HeaderItemEvents, 'headerItem'> = headerItem;

  if (action === void 0) {
    return bar;
  }

  return bar
    .prop('toolbarMenu', {
      children: [
        {
          type: 'menuItem',
          id: 'action',
          title: action.title,
          showAsAction: 'always',
          drawableIconResourceName: action.icon.android,
        },
      ],
    })
    .on('toolbarMenuItemPress', action.onPress)
    .children(
      item
        .props({
          itemId: 'action',
          title: action.title,
          icon: { type: 'sfSymbol', name: action.icon.ios },
        })
        .on('headerItemPress', action.onPress)
    );
};

export const StackScreen = <Msg>(
  h: Native.H<Msg>,
  {
    key,
    isClosing = false,
    onDismiss,
    header: bar,
  }: {
    readonly key: string;
    readonly isClosing?: boolean;
    readonly onDismiss?: NoInfer<Msg>;
    readonly header?: Parameters<typeof Header<Msg>>[1];
  }
) => {
  const screen: Native.ViewElement<Msg, never, StackScreenEvents, 'stackScreen'> = stackScreen
    .key(key)
    .props({ screenKey: key, activityMode: isClosing ? 'detached' : 'attached' });

  // Android needs the header to be the last child, and iOS the scroll view to be the first.
  const withHeader =
    bar === void 0 ? screen : screen.forward((built) => built.children(Header(h, bar)));

  return onDismiss === void 0 ? withHeader : withHeader.on('dismiss', onDismiss);
};
