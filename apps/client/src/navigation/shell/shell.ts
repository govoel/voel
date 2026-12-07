import * as Native from '@effect/ui-native/Native';
import { Array, Option, Schema } from 'effect';
import { Command, UiSchema } from 'effect/ui';

import { navigationFrame } from '#src/navigation/native/frame.ts';
import { BarItem, navScreen } from '#src/navigation/native/screen/screen.ts';
import { navSheet } from '#src/navigation/native/sheet/sheet.ts';
import { navStack, navTabStack } from '#src/navigation/native/stack/stack.ts';
import type { TabItem } from '#src/navigation/native/tabs/tabs.ts';
import { navTabs } from '#src/navigation/native/tabs/tabs.ts';
import {
  Follow,
  NativeEvent,
  Navigate,
  Navigation,
  Operation,
  ScreenKey,
  focusedKey,
  preventsDismiss,
  subscription,
} from '#src/navigation/navigator.ts';
import type { AppRoute } from '#src/navigation/routes.ts';
import { Sheet, Tab, tabRoots } from '#src/navigation/routes.ts';
import {
  Presence,
  drawnSheets,
  drawnTabs,
  follow,
  presenceOf,
  screenLeft,
  sheetLeft,
} from '#src/navigation/shell/presence.ts';

const fill = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } as const;

export class HeaderItem extends Schema.Struct({ ...BarItem.fields, operation: Operation }) {}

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
const followEvent = (event: typeof NativeEvent.Type) => Follow.make({ event }).pipe(Command.asNoop);

export const makeNavigationShell = <R>({
  tabs,
  header,
  screen,
}: {
  readonly tabs: ReadonlyArray<typeof TabItem.Type>;
  readonly header: (route: AppRoute) => {
    readonly title: string;
    readonly trailingItems: ReadonlyArray<typeof HeaderItem.Type>;
  };
  readonly screen: <M>(
    h: Native.H<M>,
    screen: { readonly key: ScreenKey; readonly route: AppRoute; readonly focused: boolean }
  ) => Native.NoTextInput<M, R>;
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
      SelectedTab: ($, { tab }) => $.run(followEvent(NativeEvent.cases.TabSelected.make({ tab }))),
      ReselectedTab: ($, { tab }) =>
        $.run(navigate(Operation.cases.Push.make({ route: tabRoots[tab] }))),
      DismissedScreen: ($, { key }) =>
        $.run(followEvent(NativeEvent.cases.ScreenDismissed.make({ key }))),
      PreventedDismiss: ($) => $.run(navigate(Operation.cases.Pop.make({}))),
      ScreenLeft: ($, { key }) => $.set(screenLeft({ presence: $.model, key })),
      DismissedSheet: ($, { sheet }) =>
        $.run(followEvent(NativeEvent.cases.SheetDismissed.make({ sheet }))),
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
      const focused = focusedKey(presence.navigation);
      const stackEvents = {
        dismissed: ({ screenKey }: { readonly screenKey: number }) =>
          Message.DismissedScreen({ key: ScreenKey.make(screenKey) }),
        transitionEnd: ({ screenKey }: { readonly screenKey: number }) =>
          Message.ScreenLeft({ key: ScreenKey.make(screenKey) }),
      };
      const drawScreens = (screens: ReturnType<typeof drawnTabs>[number]['screens']) =>
        Array.map(screens, ({ key, route, leaving, preventDismiss }) => {
          const { title, trailingItems } = header(route);
          return navScreen(h, {
            props: {
              screenKey: key,
              title,
              leaving,
              preventDismiss,
              trailingItems: Array.map(
                trailingItems,
                ({ id, label, sfSymbol, materialSymbol }) => ({
                  id,
                  label,
                  sfSymbol,
                  materialSymbol,
                })
              ),
            },
            on: {
              itemPress: ({ id }) =>
                Option.getOrUndefined(
                  Option.map(
                    Array.findFirst(trailingItems, (item) => item.id === id),
                    ({ operation }) => Message.PressedHeaderItem({ operation })
                  )
                ),
              dismissPrevented: Message.PreventedDismiss(),
            },
          })
            .key(String(key))
            .style(fill)
            .children(screen(h, { key, route, focused: key === focused }));
        });
      return navigationFrame(h, { props: {}, on: {} })
        .style({ flex: 1 })
        .children(
          navTabs(h, {
            props: { tabs, selected: presence.navigation.tab },
            on: {
              tabSelected: ({ key }) => Message.SelectedTab({ tab: key }),
              tabReselected: ({ key }) => Message.ReselectedTab({ tab: key }),
            },
          })
            .style({ flex: 1 })
            .children(
              Array.map(drawnTabs(presence), ({ tab, screens }) =>
                navTabStack(h, { props: { tab }, on: stackEvents })
                  .key(tab)
                  .style(fill)
                  .children(drawScreens(screens))
              )
            ),
          ...Array.map(drawnSheets(presence), ({ key, sheet, presented, screens }) =>
            navSheet(h, {
              props: {
                presented,
                preventDismiss:
                  presented && preventsDismiss({ navigation: presence.navigation, sheet }),
              },
              on: {
                dismissed: Message.DismissedSheet({ sheet }),
                dismissAttempted: Message.AttemptedSheetDismiss({ sheet }),
                transitionEnd: Message.SheetLeft({ key }),
              },
            })
              .key(String(key))
              .style(fill)
              .children(
                navStack(h, { props: {}, on: stackEvents })
                  .style(fill)
                  .children(drawScreens(screens))
              )
          )
        );
    },
  });
