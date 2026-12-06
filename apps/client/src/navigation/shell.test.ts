import { describe, expect, it } from '@effect/vitest';
import { Array, Effect, Layer, Option, Predicate } from 'effect';
import { Locator, TestHost } from 'effect/ui/testing';

import { AuthUser } from '@repo/auth-api/shared.ts';

import { TabItem } from '#src/navigation/native-views.ts';
import { Navigate, Navigator, Operation, ScreenKey, current } from '#src/navigation/navigator.ts';
import { AppRoute } from '#src/navigation/routes.ts';
import { HeaderItem, makeNavigationShell } from '#src/navigation/shell.ts';

const { Dismiss, Pop, Present, Push, Replace } = Operation.cases;

const Shell = makeNavigationShell({
  tabs: Array.map(['Home', 'Shows', 'Books', 'Movies', 'Search'] as const, (key) =>
    TabItem.make({ key, title: key, sfSymbol: '', selectedSfSymbol: '', search: false })
  ),
  header: (route) => ({
    title: route._tag,
    trailingItems:
      route._tag === 'Home'
        ? [
            HeaderItem.make({
              id: 'accounts',
              label: 'Accounts',
              sfSymbol: '',
              operation: Present.make({ sheet: 'Accounts' }),
            }),
          ]
        : [],
  }),
  screen: (h, { route, focused }) => h.text(focused ? `${route._tag} (focused)` : route._tag),
  tabIcons: () => [],
});

const layerAt = (initialPath?: string) =>
  Layer.mergeAll(
    Navigator.layerTest({ initialPath: Option.fromUndefinedOr(initialPath) }),
    TestHost.layer()
  );

const mount = Effect.gen(function* () {
  const root = yield* TestHost.mount(
    Shell,
    Effect.map(current, (initial) => ({ initial }))
  );
  yield* TestHost.settle;
  return root;
});

type Root = Effect.Success<typeof mount>;
type Element = TestHost.TestElement;

const isElement = (node: TestHost.TestNode): node is Element => node._tag === 'Element';

const elements = (root: Root, tag: string) => Array.filter(root.all(Locator.tag(tag)), isElement);

const childrenTagged = (node: Element, tag: string) =>
  Array.filter(node.children, (child): child is Element => isElement(child) && child.tag === tag);

const stackOf = (node: Element) =>
  Option.getOrThrow(Array.head(childrenTagged(node, 'navigation.stack')));

/** A stack's screens by title, `Title (leaving)` for one native still animates out. */
const titles = (stack: Element) =>
  Array.map(childrenTagged(stack, 'navigation.screen'), ({ props }) =>
    props['leaving'] === true ? `${String(props['title'])} (leaving)` : String(props['title'])
  );

const tabStacks = (root: Root) =>
  Array.map(elements(root, 'navigation.tabStack'), (stack) => ({
    tab: stack.props['tab'],
    screens: titles(stack),
  }));

const focused = (root: Root) => Array.map(root.all(Locator.text('(focused)')), Locator.textOf);

const sheets = (root: Root) =>
  Array.map(elements(root, 'navigation.sheet'), (sheet) => ({
    presented: sheet.props['presented'],
    screens: titles(stackOf(sheet)),
  }));

const bottomSheet = (root: Root) =>
  Option.getOrThrow(Array.head(elements(root, 'navigation.sheet')));

const topScreen = (root: Root, title: string) =>
  Option.getOrThrow(
    Array.findLast(elements(root, 'navigation.screen'), ({ props }) => props['title'] === title)
  );

const keyOf = (screen: Element) =>
  ScreenKey.make(
    Option.getOrThrow(Option.liftPredicate(screen.props['screenKey'], Predicate.isNumber))
  );

const fire = Effect.fnUntraced(function* ({
  node,
  event,
  payload = {},
}: {
  node: Element;
  event: string;
  payload?: unknown;
}) {
  node.fire(event, payload);
  yield* TestHost.settle;
});

const navigate = Effect.fnUntraced(function* (operation: Operation) {
  yield* Navigate.make({ operation }).effect;
  yield* TestHost.settle;
});

/** Blocks the screen, recording the attempts it hears by tag. */
const block = Effect.fnUntraced(function* (screen: Element) {
  const navigator = yield* Navigator;
  const heard: Array<string> = [];
  const onAttempt = (attempt: Operation) => {
    heard.push(attempt._tag);
  };
  yield* navigator.block({ key: keyOf(screen), onAttempt: Option.some(onAttempt) });
  yield* TestHost.settle;
  return heard;
});

const serverUser = AppRoute.ServerUser({ params: { id: AuthUser.fields.id.make('user-1') } });

describe('NavigationShell', () => {
  it.effect(
    'keeps screens native popped until their exit ends, without popping again',
    Effect.fnUntraced(
      function* () {
        const root = yield* mount;
        yield* navigate(Push.make({ route: serverUser }));
        const stack = stackOf(bottomSheet(root));
        const serverUsers = keyOf(topScreen(root, 'ServerUsers'));

        yield* fire({ node: stack, event: 'dismissed', payload: { screenKey: serverUsers } });
        const popped = sheets(root);
        expect(popped).toEqual([
          {
            presented: true,
            screens: ['Accounts', 'ServerUsers (leaving)', 'ServerUser (leaving)'],
          },
        ]);

        yield* fire({ node: stack, event: 'transitionEnd', payload: { screenKey: serverUsers } });
        const ended = sheets(root);
        expect(ended).toEqual([{ presented: true, screens: ['Accounts', 'ServerUser (leaving)'] }]);
      },
      Effect.scoped,
      Effect.provide(layerAt('/accounts/server/users'))
    )
  );

  it.effect(
    'draws a replaced screen under the new one, and a screen pushed again over the one leaving',
    Effect.fnUntraced(
      function* () {
        const root = yield* mount;
        yield* navigate(Push.make({ route: AppRoute.Settings() }));
        yield* navigate(Replace.make({ route: AppRoute.ServerUsers() }));
        yield* navigate(Pop.make({}));
        yield* navigate(Push.make({ route: AppRoute.ServerUsers() }));
        const drawn = sheets(root);
        expect(drawn).toEqual([
          {
            presented: true,
            screens: [
              'Accounts',
              'Profile',
              'Settings (leaving)',
              'ServerUsers (leaving)',
              'ServerUsers',
            ],
          },
        ]);
      },
      Effect.scoped,
      Effect.provide(layerAt('/accounts/profile'))
    )
  );

  it.effect(
    'keeps a sheet native dismissed until its dismissal ends, apart from one presented again',
    Effect.fnUntraced(
      function* () {
        const root = yield* mount;
        const swiped = bottomSheet(root);
        yield* fire({ node: swiped, event: 'dismissed' });
        yield* navigate(Push.make({ route: AppRoute.SignIn() }));
        const both = sheets(root);
        expect(both).toEqual([
          { presented: false, screens: ['SignIn'] },
          { presented: true, screens: ['SignIn'] },
        ]);

        yield* fire({ node: swiped, event: 'transitionEnd' });
        const gone = sheets(root);
        expect(gone).toEqual([{ presented: true, screens: ['SignIn'] }]);
      },
      Effect.scoped,
      Effect.provide(layerAt('/sign-in'))
    )
  );

  it.effect(
    'reports going back from a blocked screen, and swiping its sheet down, to the block',
    Effect.fnUntraced(
      function* () {
        const root = yield* mount;
        const profile = topScreen(root, 'Profile');
        const heard = yield* block(profile);
        const sheet = bottomSheet(root);
        expect([profile.props['preventDismiss'], sheet.props['preventDismiss']]).toEqual([
          true,
          true,
        ]);

        yield* fire({ node: profile, event: 'dismissPrevented' });
        yield* fire({ node: sheet, event: 'dismissAttempted' });
        expect(heard).toEqual([Pop.make({})._tag, Dismiss.make({ sheet: 'Accounts' })._tag]);
        const kept = sheets(root);
        expect(kept).toEqual([{ presented: true, screens: ['Accounts', 'Profile'] }]);
      },
      Effect.scoped,
      Effect.provide(layerAt('/accounts/profile'))
    )
  );

  it.effect(
    'selects the tab native reports and runs the header item pressed',
    Effect.fnUntraced(
      function* () {
        const root = yield* mount;
        const tabBar = Option.getOrThrow(Array.head(elements(root, 'navigation.tabs')));
        yield* fire({ node: tabBar, event: 'tabSelected', payload: { key: 'Books' } });
        const { tab } = yield* current;
        expect([tab, tabBar.props['selected']]).toEqual(['Books', 'Books']);

        yield* fire({ node: tabBar, event: 'tabSelected', payload: { key: 'Home' } });
        yield* fire({
          node: topScreen(root, 'Home'),
          event: 'itemPress',
          payload: { id: 'accounts' },
        });
        const presented = sheets(root);
        expect(presented).toEqual([{ presented: true, screens: ['Accounts'] }]);
      },
      Effect.scoped,
      Effect.provide(layerAt())
    )
  );

  it.effect(
    'mounts a tab stack once its tab is first selected, and keeps it mounted',
    Effect.fnUntraced(
      function* () {
        const root = yield* mount;
        const initial = tabStacks(root);
        expect(initial).toEqual([{ tab: 'Home', screens: ['Home'] }]);

        const tabBar = Option.getOrThrow(Array.head(elements(root, 'navigation.tabs')));
        yield* fire({ node: tabBar, event: 'tabSelected', payload: { key: 'Books' } });
        yield* fire({ node: tabBar, event: 'tabSelected', payload: { key: 'Home' } });
        yield* navigate(Push.make({ route: AppRoute.Movies() }));
        const visited = tabStacks(root);
        expect(visited).toEqual([
          { tab: 'Home', screens: ['Home'] },
          { tab: 'Books', screens: ['Books'] },
          { tab: 'Movies', screens: ['Movies'] },
        ]);
      },
      Effect.scoped,
      Effect.provide(layerAt())
    )
  );

  it.effect(
    'focuses the top screen of the top sheet, or of the selected tab',
    Effect.fnUntraced(
      function* () {
        const root = yield* mount;
        const home = focused(root);
        expect(home).toEqual(['Home (focused)']);

        yield* navigate(Push.make({ route: AppRoute.Profile() }));
        const profile = focused(root);
        expect(profile).toEqual(['Profile (focused)']);

        yield* navigate(Dismiss.make({ sheet: 'Accounts' }));
        const back = focused(root);
        expect(back).toEqual(['Home (focused)']);
      },
      Effect.scoped,
      Effect.provide(layerAt())
    )
  );
});
