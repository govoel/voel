import { describe, expect, it } from '@effect/vitest';
import { Array, Effect, Option, Queue, Record, Schema, Stream } from 'effect';
import { Component, UiSchema } from 'effect/ui';
import { TestHost } from 'effect/ui/testing';

import { AuthDeviceSession, AuthUser } from '@repo/auth-api/shared.ts';

import {
  Follow,
  NativeEvent,
  Navigate,
  Navigation,
  Navigator,
  Operation,
  current,
  subscription,
} from '#src/navigation/navigator.ts';
import { AppRoute } from '#src/navigation/routes.ts';

const { Dismiss, DismissAll, Pop, PopTo, Present, Push, Replace } = Operation.cases;
const { ScreenDismissed, SheetDismissed, TabSelected } = NativeEvent.cases;

const navigate = (operation: Operation) => Navigate.make({ operation }).effect;
const follow = (event: typeof NativeEvent.Type) => Follow.make({ event }).effect;

const serverUser = AppRoute.ServerUser({ params: { id: AuthUser.fields.id.make('user-1') } });

const tags = (navigation: typeof Navigation.Type) => ({
  tab: navigation.tab,
  tabs: Record.map(navigation.tabs, (stack) => Array.map(stack, (screen) => screen.route._tag)),
  sheets: Array.map(navigation.sheets, ({ sheet, stack }) => [
    sheet,
    ...Array.map(stack, (screen) => screen.route._tag),
  ]),
});

const tabsAtRoot = {
  Home: ['Home'],
  Shows: ['Shows'],
  Books: ['Books'],
  Movies: ['Movies'],
  Search: ['Search'],
};

const state = Effect.map(current, tags);
const sheets = Effect.map(state, (tagged) => tagged.sheets);

const sheetStack = Effect.map(
  current,
  (navigation) => Option.getOrThrow(Array.head(navigation.sheets)).stack
);
const topScreen = Effect.map(sheetStack, Array.lastNonEmpty);
const rootScreen = Effect.map(sheetStack, Array.headNonEmpty);

const layerAt = (initialPath?: string) =>
  Navigator.layerTest({ initialPath: Option.fromUndefinedOr(initialPath) });

describe('Navigator', () => {
  it.effect(
    'selects the tab of a tab route, and keeps a tab at its root',
    Effect.fnUntraced(function* () {
      const pushed = yield* navigate(Push.make({ route: AppRoute.Shows() }));
      const opened = yield* state;
      expect(pushed).toBe('navigated');
      expect(opened).toEqual({ tab: 'Shows', tabs: tabsAtRoot, sheets: [] });

      const selected = yield* follow(TabSelected.make({ tab: 'Home' }));
      const { tabs } = yield* current;
      const popped = yield* navigate(Pop.make({}));
      const same = yield* navigate(Push.make({ route: AppRoute.Home() }));
      const dismissed = yield* follow(ScreenDismissed.make({ key: tabs.Home[0].key }));
      expect([selected, popped, same, dismissed]).toEqual([
        'navigated',
        'unchanged',
        'unchanged',
        'unchanged',
      ]);
    }, Effect.provide(layerAt()))
  );

  it.effect(
    'pushes, replaces and pops within the accounts sheet',
    Effect.fnUntraced(function* () {
      yield* navigate(Present.make({ sheet: 'Accounts' }));
      yield* navigate(Push.make({ route: AppRoute.ServerUsers() }));
      const same = yield* navigate(Push.make({ route: AppRoute.ServerUsers() }));
      expect(same).toBe('unchanged');
      yield* navigate(Push.make({ route: serverUser }));
      const pushed = yield* sheets;
      expect(pushed).toEqual([['Accounts', 'Accounts', 'ServerUsers', 'ServerUser']]);

      yield* navigate(Replace.make({ route: AppRoute.Profile() }));
      const replaced = yield* sheets;
      expect(replaced).toEqual([['Accounts', 'Accounts', 'ServerUsers', 'Profile']]);

      yield* navigate(Pop.make({}));
      const popped = yield* sheets;
      expect(popped).toEqual([['Accounts', 'Accounts', 'ServerUsers']]);

      yield* navigate(Push.make({ route: serverUser }));
      const toRoot = yield* navigate(PopTo.make({ route: AppRoute.Accounts() }));
      const atRoot = yield* sheets;
      const pastRoot = yield* navigate(Pop.make({}));
      expect([toRoot, pastRoot]).toEqual(['navigated', 'unchanged']);
      expect(atRoot).toEqual([['Accounts', 'Accounts']]);
    }, Effect.provide(layerAt()))
  );

  it.effect(
    'pushes a route into its own container',
    Effect.fnUntraced(function* () {
      yield* navigate(Present.make({ sheet: 'Accounts' }));
      yield* navigate(Push.make({ route: AppRoute.Profile() }));
      yield* navigate(Present.make({ sheet: 'AccountEntry' }));
      yield* navigate(Push.make({ route: AppRoute.ServerUsers() }));
      const below = yield* sheets;
      expect(below).toEqual([['Accounts', 'Accounts', 'Profile', 'ServerUsers']]);

      yield* navigate(Push.make({ route: AppRoute.Accounts() }));
      const root = yield* sheets;
      expect(root).toEqual([['Accounts', 'Accounts']]);

      yield* navigate(Push.make({ route: AppRoute.Movies() }));
      const tab = yield* state;
      expect(tab).toEqual({ tab: 'Movies', tabs: tabsAtRoot, sheets: [] });
    }, Effect.provide(layerAt()))
  );

  it.effect(
    'stacks account entry on top of accounts, and dismisses a sheet with those above it',
    Effect.fnUntraced(function* () {
      yield* navigate(Present.make({ sheet: 'Accounts' }));
      yield* navigate(Present.make({ sheet: 'AccountEntry' }));
      const again = yield* navigate(Present.make({ sheet: 'Accounts' }));
      yield* navigate(Push.make({ route: AppRoute.ServerSetup() }));
      const stacked = yield* sheets;
      expect(again).toBe('unchanged');
      expect(stacked).toEqual([
        ['Accounts', 'Accounts'],
        ['AccountEntry', 'SignIn', 'ServerSetup'],
      ]);

      const finished = yield* navigate(Dismiss.make({ sheet: 'AccountEntry' }));
      const afterEntry = yield* sheets;
      expect(finished).toBe('navigated');
      expect(afterEntry).toEqual([['Accounts', 'Accounts']]);

      yield* navigate(Present.make({ sheet: 'AccountEntry' }));
      const dismissed = yield* navigate(Dismiss.make({ sheet: 'Accounts' }));
      const none = yield* sheets;
      const twice = yield* navigate(Dismiss.make({ sheet: 'Accounts' }));
      expect([dismissed, twice]).toEqual(['navigated', 'unchanged']);
      expect(none).toEqual([]);

      yield* navigate(Present.make({ sheet: 'Accounts' }));
      yield* navigate(Present.make({ sheet: 'AccountEntry' }));
      yield* navigate(DismissAll.make({}));
      const all = yield* sheets;
      expect(all).toEqual([]);
    }, Effect.provide(layerAt()))
  );

  it.effect(
    'follows native dismissal of the top screen, a screen below it, and a sheet',
    Effect.fnUntraced(
      function* () {
        yield* navigate(Push.make({ route: serverUser }));
        const top = yield* topScreen;

        const dismissed = yield* follow(ScreenDismissed.make({ key: top.key }));
        const popped = yield* sheets;
        const twice = yield* follow(ScreenDismissed.make({ key: top.key }));
        expect([dismissed, twice]).toEqual(['navigated', 'unchanged']);
        expect(popped).toEqual([['Accounts', 'Accounts', 'ServerUsers']]);

        yield* navigate(Push.make({ route: serverUser }));
        const pushed = yield* sheetStack;
        const serverUsers = Option.getOrThrow(Array.get(pushed, 1));
        yield* follow(ScreenDismissed.make({ key: serverUsers.key }));
        const belowTop = yield* sheets;
        expect(belowTop).toEqual([['Accounts', 'Accounts']]);

        const root = yield* rootScreen;
        yield* follow(ScreenDismissed.make({ key: root.key }));
        const withoutRoot = yield* sheets;
        expect(withoutRoot).toEqual([]);

        yield* navigate(Present.make({ sheet: 'Accounts' }));
        const swiped = yield* follow(SheetDismissed.make({ sheet: 'Accounts' }));
        const withoutSheet = yield* sheets;
        expect(swiped).toBe('navigated');
        expect(withoutSheet).toEqual([]);
      },
      Effect.provide(layerAt('/accounts/server/users'))
    )
  );

  it.effect(
    'starts at a cold deep link into a deep accounts route with the anchor beneath it',
    Effect.fnUntraced(
      function* () {
        const started = yield* state;
        expect(started).toEqual({
          tab: 'Home',
          tabs: tabsAtRoot,
          sheets: [['Accounts', 'Accounts', 'ServerUserSession']],
        });
        const top = yield* topScreen;
        expect(top.route).toEqual(
          AppRoute.ServerUserSession({
            params: {
              id: AuthUser.fields.id.make('user-1'),
              sessionId: AuthDeviceSession.fields.id.make('session-1'),
            },
          })
        );
      },
      Effect.provide(layerAt('/accounts/server/users/user-1/sessions/session-1'))
    )
  );

  it.effect(
    'starts at the root for a cold deep link it can not read',
    Effect.fnUntraced(
      function* () {
        const started = yield* state;
        expect(started).toEqual({ tab: 'Home', tabs: tabsAtRoot, sheets: [] });
      },
      Effect.provide(layerAt('/nope'))
    )
  );

  it.effect(
    'pushes warm deep links under its prefixes',
    Effect.fnUntraced(function* () {
      const urls = yield* Queue.unbounded<string>();
      const changes = yield* Effect.gen(function* () {
        const navigator = yield* Navigator;
        const seen = yield* Queue.unbounded<typeof Navigation.Type>();
        navigator.listen((navigation) => {
          Queue.offerUnsafe(seen, navigation);
        });
        yield* Queue.offerAll(urls, [
          'voel://sign-in',
          'https://voel.example.community/shows',
          'https://voel.example/shows?x=1',
        ]);
        return yield* Queue.takeN(seen, 2);
      }).pipe(
        Effect.provide(
          Navigator.layer({
            prefixes: ['voel://', 'https://voel.example'],
            initialUrl: Option.some('voel://search'),
            urls: Stream.fromQueue(urls),
          })
        )
      );
      expect(Array.map(changes, tags)).toEqual([
        { tab: 'Search', tabs: tabsAtRoot, sheets: [['AccountEntry', 'SignIn']] },
        { tab: 'Shows', tabs: tabsAtRoot, sheets: [] },
      ]);
    })
  );
});

const Message = UiSchema.TaggedEnum({ Navigated: { navigation: Navigation } });

const Mirror = Component.define({
  name: 'Mirror',
  props: Schema.Struct({ navigation: Navigation }),
  model: Navigation,
  message: Message,
}).make({
  init: ($) => $.props.navigation,
  update: { Navigated: ($, { navigation }) => $.set(navigation) },
  subscriptions: ({ model }) => [
    subscription({ held: model, f: (navigation) => Message.Navigated({ navigation }) }),
  ],
  view: (h, model) => h.text(Array.join(Array.flatten(tags(model).sheets), ' ')),
});

describe('Navigator.subscription in a component', () => {
  it.effect(
    'mirrors the state',
    Effect.fnUntraced(
      function* () {
        const mirror = yield* TestHost.mount(
          Mirror,
          Effect.map(current, (navigation) => ({ navigation }))
        );
        yield* TestHost.settle;
        expect(mirror.text()).toBe('Accounts Accounts Profile');

        yield* navigate(Dismiss.make({ sheet: 'Accounts' }));
        yield* TestHost.settle;
        expect(mirror.text()).toBe('');
      },
      Effect.scoped,
      Effect.provide([layerAt('/accounts/profile'), TestHost.layer()])
    )
  );
});
