import { Native } from '@effect/ui-native';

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

export const StackScreen = <Msg>(
  _h: Native.H<Msg>,
  { key, isClosing = false }: { readonly key: string; readonly isClosing?: boolean }
): Native.ViewElement<Msg, never, StackScreenEvents, 'stackScreen'> =>
  stackScreen.key(key).props({ screenKey: key, activityMode: isClosing ? 'detached' : 'attached' });

interface HeaderEvents {
  readonly toolbarMenuItemPress: { readonly id: string };
}

const header = Native.defineView(
  () => new Native.ViewElement<never, never, HeaderEvents, 'header'>('header'),
  {
    viewName: (_node, { os }) =>
      os === 'android' ? 'RNSStackHeaderConfigAndroid' : 'RNSStackHeaderConfigIOS',
    defaults: ({ os }) =>
      os === 'android'
        ? { ...fill, collapsable: false }
        : { position: 'absolute', top: 0, left: 0, collapsable: false },
    children: ({ os }) => os !== 'android',
  }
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
      collapsable: false,
      respondsToOnPress: true,
      placement: 'trailing',
    },
  }
);

export const Header = <Msg>(
  _h: Native.H<Msg>,
  {
    title,
    action,
  }: {
    readonly title: string;
    readonly action?: {
      readonly title: string;
      readonly sfSymbol: string;
      readonly drawable?: string;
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
          drawableIconResourceName: action.drawable,
        },
      ],
    })
    .on('toolbarMenuItemPress', action.onPress)
    .children(
      item
        .props({
          itemId: 'action',
          title: action.title,
          icon: { type: 'sfSymbol', name: action.sfSymbol },
        })
        .on('headerItemPress', action.onPress)
    );
};
