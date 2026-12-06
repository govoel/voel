import { describe, expect, it } from '@effect/vitest';
import {
  Array,
  Effect,
  Exit,
  Fiber,
  Layer,
  Option,
  Queue,
  Record,
  Schema,
  Scope,
  Stream,
} from 'effect';
import { Command, Component, UiSchema } from 'effect/ui';
import { TestHost } from 'effect/ui/testing';

import { AuthDeviceSession, AuthUser } from '@repo/auth-api/shared.ts';

import {
  Native,
  NativeEvent,
  Navigate,
  Navigation,
  Navigator,
  Operation,
  ScreenKey,
  blocked,
  current,
  preventsDismiss,
  subscription,
} from '#src/navigation/navigator.ts';
import { AppRoute } from '#src/navigation/routes.ts';

const { Dismiss, DismissAll, Pop, PopTo, Present, Push, Replace } = Operation.cases;
const { ScreenDismissed, SheetDismissed, TabSelected } = NativeEvent.cases;

const navigate = (operation: Operation) => Navigate.make({ operation }).effect;
const native = (event: typeof NativeEvent.Type) => Native.make({ event }).effect;

const serverUser = AppRoute.ServerUser({ params: { id: AuthUser.fields.id.make('user-1') } });

/** The state as route tags: the selected tab, every tab's stack and the sheets, the top one last. */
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

/** The stack of the bottom sheet. */
const firstStack = (navigation: typeof Navigation.Type) =>
  Option.getOrThrow(Array.head(navigation.sheets)).stack;

const sheetStack = Effect.map(current, firstStack);
const topScreen = Effect.map(sheetStack, Array.lastNonEmpty);
const rootScreen = Effect.map(sheetStack, Array.headNonEmpty);

const layerAt = (initialUrl?: string) =>
  Navigator.layerTest({ initialUrl: Option.fromUndefinedOr(initialUrl) });

/** Holds a block until the returned Scope closes, recording the attempts it hears as `name:tag`. */
const hold = Effect.fnUntraced(function* ({
  key,
  name,
  heard,
}: {
  key: ScreenKey;
  name: string;
  heard: Option.Option<Array<string>>;
}) {
  const navigator = yield* Navigator;
  const scope = yield* Scope.make();
  yield* navigator
    .block({
      key,
      onAttempt: Option.map(heard, (attempts) => (attempt: Operation) => {
        attempts.push(`${name}:${attempt._tag}`);
      }),
    })
    .pipe(Scope.provide(scope));
  return scope;
});

describe('Navigator', () => {
  it.effect(
    'pushes and pops in the selected tab, and keeps each tab stack across tab selection',
    Effect.fnUntraced(function* () {
      const pushed = yield* navigate(Push.make({ route: AppRoute.Shows() }));
      const opened = yield* state;
      expect(pushed).toBe('navigated');
      expect(opened).toEqual({ tab: 'Shows', tabs: tabsAtRoot, sheets: [] });

      const selected = yield* native(TabSelected.make({ tab: 'Home' }));
      const popped = yield* navigate(Pop.make({}));
      const same = yield* navigate(Push.make({ route: AppRoute.Home() }));
      const followed = yield* native(TabSelected.make({ tab: 'Books' }));
      const again = yield* native(TabSelected.make({ tab: 'Books' }));
      expect([selected, popped, same, followed, again]).toEqual([
        'navigated',
        'unchanged',
        'unchanged',
        'navigated',
        'unchanged',
      ]);
      const { tab } = yield* state;
      expect(tab).toBe('Books');

      // The root of a tab can't be dismissed.
      const { tabs } = yield* current;
      const [root] = tabs.Books;
      const dismissed = yield* native(ScreenDismissed.make({ key: root.key }));
      expect(dismissed).toBe('unchanged');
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
      // The tabs under the sheet are untouched.
      const { tabs } = yield* state;
      expect(tabs).toEqual(tabsAtRoot);
    }, Effect.provide(layerAt()))
  );

  it.effect(
    'pushes a route into its own container',
    Effect.fnUntraced(function* () {
      yield* navigate(Present.make({ sheet: 'Accounts' }));
      yield* navigate(Push.make({ route: AppRoute.Profile() }));
      yield* navigate(Present.make({ sheet: 'AccountEntry' }));
      // An accounts route from account entry goes back to the accounts sheet.
      yield* navigate(Push.make({ route: AppRoute.ServerUsers() }));
      const below = yield* sheets;
      expect(below).toEqual([['Accounts', 'Accounts', 'Profile', 'ServerUsers']]);

      // The root of the stack pops back to it.
      yield* navigate(Push.make({ route: AppRoute.Accounts() }));
      const root = yield* sheets;
      expect(root).toEqual([['Accounts', 'Accounts']]);

      // A tab route dismisses the sheets and selects its tab.
      yield* navigate(Push.make({ route: AppRoute.Movies() }));
      const tab = yield* state;
      expect(tab).toEqual({ tab: 'Movies', tabs: tabsAtRoot, sheets: [] });
    }, Effect.provide(layerAt()))
  );

  it.effect(
    'never reuses a screen key',
    Effect.fnUntraced(function* () {
      yield* navigate(Present.make({ sheet: 'Accounts' }));
      yield* navigate(Push.make({ route: AppRoute.Profile() }));
      const first = yield* topScreen;
      yield* navigate(Pop.make({}));
      yield* navigate(Push.make({ route: AppRoute.Profile() }));
      const second = yield* topScreen;
      expect(second.key).not.toBe(first.key);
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

        const dismissed = yield* native(ScreenDismissed.make({ key: top.key }));
        const popped = yield* sheets;
        const twice = yield* native(ScreenDismissed.make({ key: top.key }));
        expect([dismissed, twice]).toEqual(['navigated', 'unchanged']);
        expect(popped).toEqual([['Accounts', 'Accounts', 'ServerUsers']]);

        // Native popped back past ServerUsers in one go, as a long-press on the back button does.
        yield* navigate(Push.make({ route: serverUser }));
        const [, serverUsers] = yield* sheetStack;
        yield* native(
          ScreenDismissed.make({ key: Option.getOrThrow(Option.fromUndefinedOr(serverUsers)).key })
        );
        const belowTop = yield* sheets;
        expect(belowTop).toEqual([['Accounts', 'Accounts']]);

        // Dismissing a sheet's root dismisses the sheet.
        const root = yield* rootScreen;
        yield* native(ScreenDismissed.make({ key: root.key }));
        const withoutRoot = yield* sheets;
        expect(withoutRoot).toEqual([]);

        yield* navigate(Present.make({ sheet: 'Accounts' }));
        const swiped = yield* native(SheetDismissed.make({ sheet: 'Accounts' }));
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
        // `https://voel.example.community` isn't under `https://voel.example`.
        { tab: 'Shows', tabs: tabsAtRoot, sheets: [] },
      ]);
    })
  );
});

describe('Navigator blocks', () => {
  it.effect(
    'refuses a tab-route Push that would dismiss a blocked sheet screen, and Replace of it',
    Effect.fnUntraced(
      function* () {
        const heard: Array<string> = [];
        const profile = yield* topScreen;
        yield* hold({ key: profile.key, name: 'profile', heard: Option.some(heard) });
        const navigation = yield* current;
        expect(preventsDismiss({ navigation, sheet: 'Accounts' })).toBe(true);

        const pushed = yield* navigate(Push.make({ route: AppRoute.Shows() }));
        const replaced = yield* navigate(Replace.make({ route: AppRoute.Settings() }));
        // Covering the screen removes nothing.
        const covered = yield* navigate(Push.make({ route: AppRoute.Settings() }));
        expect([pushed, replaced, covered]).toEqual(['blocked', 'blocked', 'navigated']);
        expect(heard).toEqual(['profile:Push', 'profile:Replace']);
        const after = yield* sheets;
        expect(after).toEqual([['Accounts', 'Accounts', 'Profile', 'Settings']]);
      },
      Effect.provide(layerAt('/accounts/profile'))
    )
  );

  it.effect(
    'tells only the newest block that listens, and retries an attempt a second block stops again',
    Effect.fnUntraced(
      function* () {
        const heard: Array<string> = [];
        const root = yield* rootScreen;
        const profile = yield* topScreen;
        const below = yield* hold({ key: root.key, name: 'root', heard: Option.some(heard) });
        const above = yield* hold({ key: profile.key, name: 'profile', heard: Option.some(heard) });
        const silent = yield* hold({ key: profile.key, name: 'silent', heard: Option.none() });

        const first = yield* navigate(Dismiss.make({ sheet: 'Accounts' }));
        expect(first).toBe('blocked');
        expect(heard).toEqual(['profile:Dismiss']);

        // The user confirmed: release the profile's blocks and retry. The root's block stops it again.
        yield* Scope.close(above, Exit.void);
        yield* Scope.close(silent, Exit.void);
        const retried = yield* navigate(Dismiss.make({ sheet: 'Accounts' }));
        expect(retried).toBe('blocked');
        expect(heard).toEqual(['profile:Dismiss', 'root:Dismiss']);

        yield* Scope.close(below, Exit.void);
        const released = yield* navigate(Dismiss.make({ sheet: 'Accounts' }));
        expect(released).toBe('navigated');
      },
      Effect.provide(layerAt('/accounts/profile'))
    )
  );

  it.effect(
    'reports a warm deep link a block stops',
    Effect.fnUntraced(function* () {
      const urls = yield* Queue.unbounded<string>();
      const attempt = yield* Effect.gen(function* () {
        const navigator = yield* Navigator;
        const attempts = yield* Queue.unbounded<Operation>();
        const profile = yield* topScreen;
        const report = (tried: Operation) => {
          Queue.offerUnsafe(attempts, tried);
        };
        yield* navigator.block({ key: profile.key, onAttempt: Option.some(report) });
        yield* Queue.offer(urls, 'voel://shows');
        return yield* Queue.take(attempts);
      }).pipe(
        Effect.scoped,
        Effect.provide(
          Navigator.layer({
            prefixes: ['voel://'],
            initialUrl: Option.some('voel://accounts/profile'),
            urls: Stream.fromQueue(urls),
          })
        )
      );
      expect(attempt).toEqual(Push.make({ route: AppRoute.Shows() }));
    })
  );

  it.effect(
    'fails only the blocked Subscription when its message throws, not the navigation',
    Effect.fnUntraced(
      function* () {
        const profile = yield* topScreen;
        const fiber = yield* blocked({
          key: profile.key,
          f: () => {
            throw new Error('boom');
          },
        }).stream.pipe(Stream.runDrain, Effect.forkChild({ startImmediately: true }));
        const marked = yield* topScreen;
        expect(marked.preventDismiss).toBe(true);

        const outcome = yield* navigate(Pop.make({}));
        const exit = yield* Fiber.await(fiber);
        expect(outcome).toBe('blocked');
        expect(Exit.hasDies(exit)).toBe(true);
        // The block went with the Subscription.
        const released = yield* navigate(Pop.make({}));
        expect(released).toBe('navigated');
      },
      Effect.provide(layerAt('/accounts/profile'))
    )
  );
});

const Message = UiSchema.TaggedEnum({
  Navigated: { navigation: Navigation },
  Edited: {},
  ClickedBack: {},
  ClickedClose: {},
  Leaving: { attempt: Operation },
  Confirmed: {},
});

const Root = Component.define({
  name: 'Root',
  props: Schema.Struct({ navigation: Navigation }),
  model: Schema.Struct({
    navigation: Navigation,
    /** The screen whose form has unsaved changes. */
    editing: Schema.Option(ScreenKey),
    leaving: Schema.Option(Operation),
  }),
  message: Message,
}).make({
  init: ($) => ({
    navigation: $.props.navigation,
    editing: Option.none(),
    leaving: Option.none(),
  }),
  update: {
    Navigated: ($, { navigation }) => $.set({ ...$.model, navigation }),
    Edited: ($) =>
      $.set({
        ...$.model,
        editing: Option.some(Array.lastNonEmpty(firstStack($.model.navigation)).key),
      }),
    ClickedBack: ($) => $.run(Navigate.make({ operation: Pop.make({}) }).pipe(Command.asNoop)),
    ClickedClose: ($) =>
      $.run(Navigate.make({ operation: Dismiss.make({ sheet: 'Accounts' }) }).pipe(Command.asNoop)),
    Leaving: ($, { attempt }) => $.set({ ...$.model, leaving: Option.some(attempt) }),
    Confirmed: ($) =>
      Option.match($.model.leaving, {
        onNone: () => $.model,
        onSome: (attempt) =>
          $.set({ ...$.model, editing: Option.none(), leaving: Option.none() }).run(
            Navigate.make({ operation: attempt }).pipe(Command.asNoop)
          ),
      }),
  },
  subscriptions: ({ model }) => [
    subscription({
      held: model.navigation,
      f: (navigation) => Message.Navigated({ navigation }),
    }),
    // The form blocks its screen while it has unsaved changes.
    ...Option.toArray(
      Option.map(model.editing, (key) =>
        blocked({ key, f: (attempt) => Message.Leaving({ attempt }) })
      )
    ),
  ],
  view: (h, model) => h.text(Array.join(Array.flatten(tags(model.navigation).sheets), ' ')),
});

const mountRoot = Effect.gen(function* () {
  const root = yield* TestHost.mount(
    Root,
    Effect.map(current, (navigation) => ({ navigation }))
  );
  yield* TestHost.settle;
  root.send(Message.Edited());
  yield* TestHost.settle;
  return root;
});

const rootLayer = Layer.mergeAll(layerAt('/accounts/profile'), TestHost.layer());

const model = (root: Effect.Success<typeof mountRoot>) =>
  Option.getOrThrow(Option.fromUndefinedOr(root.model()));

describe('Navigator.subscription and blocked in a root', () => {
  it.effect(
    'mirrors the state and refuses to remove a blocked screen until the user confirms',
    Effect.fnUntraced(
      function* () {
        const root = yield* mountRoot;
        expect(root.text()).toBe('Accounts Accounts Profile');
        expect(Array.lastNonEmpty(firstStack(model(root).navigation)).preventDismiss).toBe(true);

        root.send(Message.ClickedBack());
        yield* TestHost.settle;
        expect(root.text()).toBe('Accounts Accounts Profile');
        expect(model(root).leaving).toEqual(Option.some(Pop.make({})));

        // Dismissing the sheet would remove the blocked screen too.
        root.send(Message.ClickedClose());
        yield* TestHost.settle;
        expect(root.text()).toBe('Accounts Accounts Profile');
        expect(model(root).leaving).toEqual(Option.some(Dismiss.make({ sheet: 'Accounts' })));

        // Releasing the block and navigating the attempt in one update runs it.
        root.send(Message.Confirmed());
        yield* TestHost.settle;
        expect(root.text()).toBe('');
        expect(model(root).navigation.sheets).toEqual([]);
      },
      Effect.scoped,
      Effect.provide(rootLayer)
    )
  );

  it.effect(
    'accepts native dismissal of a blocked screen, after which the block stops nothing',
    Effect.fnUntraced(
      function* () {
        const root = yield* mountRoot;
        const top = Array.lastNonEmpty(firstStack(model(root).navigation));
        const outcome = yield* native(ScreenDismissed.make({ key: top.key }));
        expect(outcome).toBe('navigated');
        yield* TestHost.settle;
        expect(root.text()).toBe('Accounts Accounts');

        root.send(Message.ClickedClose());
        yield* TestHost.settle;
        expect(root.text()).toBe('');
      },
      Effect.scoped,
      Effect.provide(rootLayer)
    )
  );
});
