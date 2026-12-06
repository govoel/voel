import * as Native from '@effect/ui-native/Native';
import { Array, Option, Schema } from 'effect';
import { Command, UiSchema } from 'effect/ui';

import type { ExpoViewElement } from '#src/expo-ui/expo-view.ts';
import { defineExpoView } from '#src/expo-ui/expo-view.ts';
import {
  Native as FollowNative,
  NativeEvent,
  Navigate,
  Navigation,
  Operation,
  ScreenKey,
  preventsDismiss,
  subscription,
} from '#src/navigation/navigator.ts';
import {
  Presence,
  drawnSheets,
  drawnTab,
  follow,
  presenceOf,
  screenLeft,
  sheetLeft,
} from '#src/navigation/presence.ts';
import type { AppRoute } from '#src/navigation/routes.ts';
import { Sheet, Tab, tabRoots } from '#src/navigation/routes.ts';

const fill = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } as const;

const navigationFrame = Native.defineView(
  () => new Native.ViewElement<never, never, object, 'navigation.frame'>('navigation.frame'),
  {
    viewName: (_, host) =>
      host.os === 'android' ? 'ViewManagerAdapter_ExpoUI_HostView' : 'RCTView',
  }
);

const navStack = defineExpoView<
  {
    readonly dismissed: { readonly screenKey: number };
    readonly transitionEnd: { readonly screenKey: number };
  },
  'navigation.stack'
>({ tag: 'navigation.stack', module: 'NavStack' });

const navScreen = defineExpoView<
  { readonly itemPress: { readonly id: string }; readonly dismissPrevented: object },
  'navigation.screen'
>({ tag: 'navigation.screen', module: 'NavScreen' });

class NativeTabSelected extends Schema.Struct({ key: Tab, counter: Schema.Int }) {}

const navTabs = defineExpoView<
  { readonly tabSelected: { readonly key: Tab }; readonly tabReselected: { readonly key: Tab } },
  'navigation.tabs'
>({
  tag: 'navigation.tabs',
  module: 'NavTabs',
  props: {
    selected: (node, selected, host) => {
      host.set(node, 'selected', selected);
      host.set(node, 'counter', node.eventCount);
    },
  },
  events: {
    topTabSelected: (node, payload: unknown, host) => {
      if (Schema.is(NativeTabSelected)(payload)) {
        node.eventCount = payload.counter;
        host.fire(node, 'tabSelected', { key: payload.key });
      }
    },
  },
});

const navSheet = defineExpoView<
  {
    readonly dismissed: object;
    readonly dismissAttempted: object;
    readonly transitionEnd: object;
  },
  'navigation.sheet'
>({ tag: 'navigation.sheet', module: 'NavSheet' });

export class TabItem extends Schema.Struct({
  key: Tab,
  title: Schema.String,
  sfSymbol: Schema.String,
  selectedSfSymbol: Schema.String,
  search: Schema.Boolean,
}) {}

export class HeaderItem extends Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  sfSymbol: Schema.String,
  operation: Operation,
}) {}

const Message = UiSchema.TaggedEnum({
  Navigated: { navigation: Navigation },
  SelectedTab: { tab: Tab },
  ReselectedTab: { tab: Tab },
  DismissedScreen: { key: ScreenKey },
  PreventedDismiss: {},
  ScreenLeft: { key: ScreenKey },
  DismissedSheet: { sheet: Sheet },
  AttemptedSheetDismiss: { sheet: Sheet },
  SheetLeft: { key: ScreenKey },
  PressedHeaderItem: { operation: Operation },
});
type Message = typeof Message.Type;

const navigate = (operation: Operation) => Navigate.make({ operation }).pipe(Command.asNoop);
const followNative = (event: typeof NativeEvent.Type) =>
  FollowNative.make({ event }).pipe(Command.asNoop);

export const makeNavigationShell = <R>({
  tabs,
  header,
  screen,
  tabIcons,
}: {
  readonly tabs: ReadonlyArray<typeof TabItem.Type>;
  readonly header: (route: AppRoute) => {
    readonly title: string;
    readonly trailingItems: ReadonlyArray<typeof HeaderItem.Type>;
  };
  readonly screen: <M>(
    h: Native.H<M>,
    screen: { readonly key: ScreenKey; readonly route: AppRoute }
  ) => Native.NoTextInput<M, R>;
  readonly tabIcons: <M>(h: Native.H<M>) => Native.NoTextInput<M, R>;
}) =>
  Native.component({
    name: 'NavigationShell',
    props: Schema.Struct({ initial: Navigation }),
    model: Presence,
    message: Message,
  }).make({
    init: ($) => presenceOf($.props.initial),
    update: {
      Navigated: ($, { navigation }) => $.set(follow({ presence: $.model, navigation })),
      SelectedTab: ($, { tab }) => $.run(followNative(NativeEvent.cases.TabSelected.make({ tab }))),
      ReselectedTab: ($, { tab }) =>
        $.run(navigate(Operation.cases.Push.make({ route: tabRoots[tab] }))),
      DismissedScreen: ($, { key }) =>
        $.run(followNative(NativeEvent.cases.ScreenDismissed.make({ key }))),
      PreventedDismiss: ($) => $.run(navigate(Operation.cases.Pop.make({}))),
      ScreenLeft: ($, { key }) => $.set(screenLeft({ presence: $.model, key })),
      DismissedSheet: ($, { sheet }) =>
        $.run(followNative(NativeEvent.cases.SheetDismissed.make({ sheet }))),
      AttemptedSheetDismiss: ($, { sheet }) =>
        $.run(navigate(Operation.cases.Dismiss.make({ sheet }))),
      SheetLeft: ($, { key }) => $.set(sheetLeft({ presence: $.model, key })),
      PressedHeaderItem: ($, { operation }) => $.run(navigate(operation)),
    },
    subscriptions: ({ model }) => [
      subscription({
        held: model.navigation,
        f: (navigation) => Message.Navigated({ navigation }),
      }),
    ],
    view: (h, presence) => {
      const drawStack = (screens: ReturnType<typeof drawnTab>) => {
        const stack: ExpoViewElement<Message, typeof navStack> = navStack;
        return stack
          .style(fill)
          .on('dismissed', ({ screenKey }) =>
            Message.DismissedScreen({ key: ScreenKey.make(screenKey) })
          )
          .on('transitionEnd', ({ screenKey }) =>
            Message.ScreenLeft({ key: ScreenKey.make(screenKey) })
          )
          .children(
            Array.map(screens, ({ key, route, leaving, preventDismiss }) => {
              const { title, trailingItems } = header(route);
              const element: ExpoViewElement<Message, typeof navScreen> = navScreen;
              return element
                .key(String(key))
                .props({
                  screenKey: key,
                  title,
                  leaving,
                  preventDismiss,
                  trailingItems: Array.map(trailingItems, ({ id, label, sfSymbol }) => ({
                    id,
                    label,
                    sfSymbol,
                  })),
                })
                .style(fill)
                .on('itemPress', ({ id }) =>
                  Option.getOrUndefined(
                    Option.map(
                      Array.findFirst(trailingItems, (item) => item.id === id),
                      ({ operation }) => Message.PressedHeaderItem({ operation })
                    )
                  )
                )
                .on('dismissPrevented', Message.PreventedDismiss())
                .children(screen(h, { key, route }));
            })
          );
      };
      const tabBar: ExpoViewElement<Message, typeof navTabs> = navTabs;
      const frame: ExpoViewElement<Message, typeof navigationFrame> = navigationFrame;
      return frame.style({ flex: 1 }).children(
        tabBar
          .props({ tabs, selected: presence.navigation.tab })
          .style({ flex: 1 })
          .on('tabSelected', ({ key }) => Message.SelectedTab({ tab: key }))
          .on('tabReselected', ({ key }) => Message.ReselectedTab({ tab: key }))
          .children(
            Array.map(tabs, ({ key }) => drawStack(drawnTab({ presence, tab: key })).key(key)),
            tabIcons(h)
          ),
        ...Array.map(drawnSheets(presence), ({ key, sheet, presented, screens }) => {
          const element: ExpoViewElement<Message, typeof navSheet> = navSheet;
          return element
            .key(String(key))
            .props({
              presented,
              preventDismiss:
                presented && preventsDismiss({ navigation: presence.navigation, sheet }),
            })
            .style(fill)
            .on('dismissed', Message.DismissedSheet({ sheet }))
            .on('dismissAttempted', Message.AttemptedSheetDismiss({ sheet }))
            .on('transitionEnd', Message.SheetLeft({ key }))
            .children(drawStack(screens));
        })
      );
    },
  });
