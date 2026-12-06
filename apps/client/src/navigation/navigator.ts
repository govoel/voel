import {
  Array,
  Cause,
  Context,
  Effect,
  Layer,
  Option,
  Predicate,
  Queue,
  Record,
  Schema,
  Stream,
} from 'effect';
import { Command, Subscription } from 'effect/ui';

import {
  AppRoute,
  Container,
  Sheet,
  Tab,
  anchorOf,
  containerOf,
  routeOfUrl,
  sameRoute,
  sheetRoots,
  tabRoots,
} from '#src/navigation/routes.ts';

/** Identifies a screen while it is in a stack. A key is never given to another screen. */
export const ScreenKey = Schema.Int.pipe(Schema.brand('voel/navigation/navigator/ScreenKey'));
export type ScreenKey = typeof ScreenKey.Type;

/**
 * A screen of a native stack. `preventDismiss` is true while a `blocked` Subscription holds it.
 *
 * Native contract: on a screen with `preventDismiss`, the view disables the back button,
 * swipe-back and predictive back, and sends `Pop` instead, so the block hears the attempt.
 */
export class Screen extends Schema.Struct({
  key: ScreenKey,
  route: AppRoute,
  preventDismiss: Schema.Boolean,
}) {}

/** A container's screens, its root first and the visible one last. */
const Stack = Schema.NonEmptyArray(Screen);
export type Stack = typeof Stack.Type;

/**
 * A presented sheet. `key` identifies this presentation: a sheet presented again gets a new one,
 * so native can tell it from the presentation still animating out.
 */
export class PresentedSheet extends Schema.Struct({ key: ScreenKey, sheet: Sheet, stack: Stack }) {}

const keysOf = (navigation: {
  readonly tabs: Record<Tab, Stack>;
  readonly sheets: ReadonlyArray<{ readonly stack: Stack }>;
}) => [
  ...Array.flatMap(Record.values(navigation.tabs), (stack) =>
    Array.map(stack, (screen) => screen.key)
  ),
  ...Array.flatMap(navigation.sheets, (sheet) => Array.map(sheet.stack, (screen) => screen.key)),
];

/**
 * Where the app is: the selected tab, every tab's stack, and the sheets presented, the top one
 * last. Each tab and each sheet is a native stack of its own.
 *
 * Native contract: a sheet's swipe-down is disabled while `preventsDismiss` holds for it.
 */
export class Navigation extends Schema.Struct({
  tab: Tab,
  tabs: Schema.Record(Tab, Stack),
  sheets: Schema.Array(PresentedSheet),
}).check(
  Schema.makeFilter((navigation) => {
    const keys = keysOf(navigation);
    return new Set(keys).size === keys.length || 'screen keys must be unique';
  })
) {}

const Outcome = Schema.Literals(['navigated', 'blocked', 'unchanged']);

/**
 * A navigation the app asks for. One that would remove a screen a `blocked` Subscription holds is
 * refused and reported to the block as an attempt; navigating the attempt again retries it.
 */
export const Operation = Schema.TaggedUnion({
  /**
   * Shows the route in its container: selects its tab (dismissing the sheets) or presents its
   * sheet (dismissing the sheets above it). Then nothing if the route is on top, back to the root
   * if it's the root, else pushed. A route opened in a new sheet gets its anchor below it.
   */
  Push: { route: AppRoute },
  /** Pops the top container's top screen. A container's root stays. */
  Pop: {},
  /** Pops the top container down to the topmost screen with this route. */
  PopTo: { route: AppRoute },
  /** Replaces the top screen if the route belongs to the top container, otherwise acts as `Push`. */
  Replace: { route: AppRoute },
  /** Presents a sheet at its root on top. A presented sheet stays as it is. */
  Present: { sheet: Sheet },
  /** Dismisses a sheet and the sheets above it. */
  Dismiss: { sheet: Sheet },
  DismissAll: {},
});
export type Operation = typeof Operation.Type;

/** What native navigation already did. It is never refused. */
export const NativeEvent = Schema.TaggedUnion({
  /** Native popped this screen and the ones above it. A sheet's root dismisses the sheet. */
  ScreenDismissed: { key: ScreenKey },
  TabSelected: { tab: Tab },
  /** Native dismissed this sheet and the ones above it. */
  SheetDismissed: { sheet: Sheet },
});
type NativeEvent = typeof NativeEvent.Type;

type Fresh = () => ScreenKey;

const screenOf = ({ route, fresh }: { route: AppRoute; fresh: Fresh }) => ({
  key: fresh(),
  route,
  preventDismiss: false,
});

/** A new container's stack for a route: the anchor, then the route. */
const stackFor = ({ route, fresh }: { route: AppRoute; fresh: Fresh }) =>
  Option.match(
    Option.filter(
      anchorOf(containerOf(route)),
      (anchor) => !sameRoute({ left: anchor, right: route })
    ),
    {
      onNone: () => Array.of(screenOf({ route, fresh })),
      onSome: (anchor) => {
        const below = screenOf({ route: anchor, fresh });
        return Array.make(below, screenOf({ route, fresh }));
      },
    }
  );

/** The first `count` screens of a stack, at least its root. */
const keep = ({ stack, count }: { stack: Stack; count: number }) =>
  Array.prepend(Array.take(Array.tailNonEmpty(stack), count - 1), Array.headNonEmpty(stack));

const showIn = ({ stack, route, fresh }: { stack: Stack; route: AppRoute; fresh: Fresh }) => {
  if (sameRoute({ left: Array.lastNonEmpty(stack).route, right: route })) {
    return stack;
  }
  if (sameRoute({ left: Array.headNonEmpty(stack).route, right: route })) {
    return keep({ stack, count: 1 });
  }
  return Array.append(stack, screenOf({ route, fresh }));
};

const topOf = (navigation: typeof Navigation.Type) =>
  Option.match(Array.last(navigation.sheets), {
    onNone: () => Container.cases.Tab.make({ tab: navigation.tab }),
    onSome: ({ sheet }) => Container.cases.Sheet.make({ sheet }),
  });

const belongsToTop = ({
  navigation,
  route,
}: {
  navigation: typeof Navigation.Type;
  route: AppRoute;
}) => {
  const top = topOf(navigation);
  return Container.match(containerOf(route), {
    Tab: ({ tab }) => top._tag === 'Tab' && top.tab === tab,
    Sheet: ({ sheet }) => top._tag === 'Sheet' && top.sheet === sheet,
  });
};

const editTop = ({
  navigation,
  edit,
}: {
  navigation: typeof Navigation.Type;
  edit: (stack: Stack) => Stack;
}) =>
  Option.match(Array.last(navigation.sheets), {
    onNone: () => ({
      ...navigation,
      tabs: { ...navigation.tabs, [navigation.tab]: edit(navigation.tabs[navigation.tab]) },
    }),
    onSome: (top) => ({
      ...navigation,
      sheets: Array.append(navigation.sheets.slice(0, -1), { ...top, stack: edit(top.stack) }),
    }),
  });

const findSheet = ({ navigation, sheet }: { navigation: typeof Navigation.Type; sheet: Sheet }) =>
  Array.findFirst(navigation.sheets, (presented, index) =>
    presented.sheet === sheet ? Option.some({ presented, index }) : Option.none()
  );

const dismiss = ({ navigation, sheet }: { navigation: typeof Navigation.Type; sheet: Sheet }) =>
  Option.match(findSheet({ navigation, sheet }), {
    onNone: () => navigation,
    onSome: ({ index }) => ({ ...navigation, sheets: navigation.sheets.slice(0, index) }),
  });

const push = ({
  navigation,
  route,
  fresh,
}: {
  navigation: typeof Navigation.Type;
  route: AppRoute;
  fresh: Fresh;
}) =>
  Container.match(containerOf(route), {
    Tab: ({ tab }) => ({
      tab,
      tabs: { ...navigation.tabs, [tab]: showIn({ stack: navigation.tabs[tab], route, fresh }) },
      sheets: [],
    }),
    Sheet: ({ sheet }) =>
      Option.match(findSheet({ navigation, sheet }), {
        onNone: () => ({
          ...navigation,
          sheets: Array.append(navigation.sheets, {
            key: fresh(),
            sheet,
            stack: stackFor({ route, fresh }),
          }),
        }),
        onSome: ({ presented, index }) => ({
          ...navigation,
          sheets: Array.append(navigation.sheets.slice(0, index), {
            ...presented,
            stack: showIn({ stack: presented.stack, route, fresh }),
          }),
        }),
      }),
  });

const operate = ({
  navigation,
  operation,
  fresh,
}: {
  navigation: typeof Navigation.Type;
  operation: Operation;
  fresh: Fresh;
}) =>
  Operation.match(operation, {
    Push: ({ route }) => push({ navigation, route, fresh }),
    Pop: () => editTop({ navigation, edit: (stack) => keep({ stack, count: stack.length - 1 }) }),
    PopTo: ({ route }) =>
      editTop({
        navigation,
        edit: (stack) =>
          Option.match(
            Array.findLastIndex(stack, (screen) => sameRoute({ left: screen.route, right: route })),
            { onNone: () => stack, onSome: (index) => keep({ stack, count: index + 1 }) }
          ),
      }),
    Replace: ({ route }) =>
      belongsToTop({ navigation, route })
        ? editTop({
            navigation,
            edit: (stack) =>
              sameRoute({ left: Array.lastNonEmpty(stack).route, right: route })
                ? stack
                : Array.append(Array.initNonEmpty(stack), screenOf({ route, fresh })),
          })
        : push({ navigation, route, fresh }),
    Present: ({ sheet }) =>
      Option.match(findSheet({ navigation, sheet }), {
        onNone: () => ({
          ...navigation,
          sheets: Array.append(navigation.sheets, {
            key: fresh(),
            sheet,
            stack: stackFor({ route: sheetRoots[sheet], fresh }),
          }),
        }),
        onSome: () => navigation,
      }),
    Dismiss: ({ sheet }) => dismiss({ navigation, sheet }),
    DismissAll: () => ({ ...navigation, sheets: [] }),
  });

const screenDismissed = ({
  navigation,
  key,
}: {
  navigation: typeof Navigation.Type;
  key: ScreenKey;
}) => {
  const indexIn = (stack: Stack) => Array.findFirstIndex(stack, (screen) => screen.key === key);
  const inSheet = Array.findFirst(navigation.sheets, (presented, sheetIndex) =>
    Option.map(indexIn(presented.stack), (index) => ({ presented, sheetIndex, index }))
  );
  if (Option.isSome(inSheet)) {
    const { presented, sheetIndex, index } = inSheet.value;
    const below = navigation.sheets.slice(0, sheetIndex);
    return {
      ...navigation,
      sheets:
        index === 0
          ? below
          : Array.append(below, {
              ...presented,
              stack: keep({ stack: presented.stack, count: index }),
            }),
    };
  }
  return {
    ...navigation,
    // A tab's root can't be dismissed, so dismissing it keeps the stack as it is.
    tabs: Record.map(navigation.tabs, (stack) =>
      Option.match(
        Option.filter(indexIn(stack), (index) => index > 0),
        { onNone: () => stack, onSome: (index) => keep({ stack, count: index }) }
      )
    ),
  };
};

const follow = ({
  navigation,
  event,
}: {
  navigation: typeof Navigation.Type;
  event: NativeEvent;
}) =>
  NativeEvent.match(event, {
    ScreenDismissed: ({ key }) => screenDismissed({ navigation, key }),
    TabSelected: ({ tab }) => ({ ...navigation, tab }),
    SheetDismissed: ({ sheet }) => dismiss({ navigation, sheet }),
  });

const markBlocked = ({
  navigation,
  blocked,
}: {
  navigation: typeof Navigation.Type;
  blocked: ReadonlySet<ScreenKey>;
}) => {
  const mark = (stack: Stack) =>
    Array.map(stack, (screen) =>
      screen.preventDismiss === blocked.has(screen.key)
        ? screen
        : { ...screen, preventDismiss: blocked.has(screen.key) }
    );
  return {
    ...navigation,
    tabs: Record.map(navigation.tabs, mark),
    sheets: Array.map(navigation.sheets, (presented) => ({
      ...presented,
      stack: mark(presented.stack),
    })),
  } satisfies typeof Navigation.Type;
};

const initialNavigation = ({ route, fresh }: { route: Option.Option<AppRoute>; fresh: Fresh }) => {
  const start: typeof Navigation.Type = {
    tab: 'Home',
    tabs: Record.map(tabRoots, (root) => Array.of(screenOf({ route: root, fresh }))),
    sheets: [],
  };
  return Option.match(route, {
    onNone: () => start,
    onSome: (target) => push({ navigation: start, route: target, fresh }),
  });
};

const equivalent = Schema.toEquivalence(Navigation);

/**
 * Whether a sheet's swipe-down is disabled: a screen in it, or in a sheet above it, is blocked,
 * since dismissing it would dismiss those too.
 */
export const preventsDismiss = ({
  navigation,
  sheet,
}: {
  navigation: typeof Navigation.Type;
  sheet: Sheet;
}) =>
  Option.exists(findSheet({ navigation, sheet }), ({ index }) =>
    Array.some(navigation.sheets.slice(index), (presented) =>
      Array.some(presented.stack, (screen) => screen.preventDismiss)
    )
  );

/**
 * The app's navigation: the truth native views draw and the operations on it.
 *
 * Components use the `Navigate` and `Native` Commands, and the root mirrors the state with
 * `subscription`.
 */
export class Navigator extends Context.Service<Navigator>()('voel/navigation/navigator', {
  make: Effect.fnUntraced(function* (options: {
    /** URL prefixes deep links are read under, such as `voel://`. */
    readonly prefixes: ReadonlyArray<string>;
    /** The URL that launched the app: the initial state shows its route. */
    readonly initialUrl: Option.Option<string>;
    /** Deep links received while the app runs. Each pushes its route. */
    readonly urls: Stream.Stream<string>;
  }) {
    let next = 0;
    const fresh: Fresh = () => {
      const key = ScreenKey.make(next);
      next += 1;
      return key;
    };
    let current = initialNavigation({
      route: Option.flatMap(options.initialUrl, (url) =>
        routeOfUrl({ prefixes: options.prefixes, url })
      ),
      fresh,
    });
    const listeners = new Set<(navigation: typeof Navigation.Type) => void>();
    const blocks = new Set<{
      readonly key: ScreenKey;
      readonly onAttempt: Option.Option<(attempt: Operation) => void>;
    }>();

    const publish = (candidate: typeof Navigation.Type) => {
      const marked = markBlocked({
        navigation: candidate,
        blocked: new Set(Array.map([...blocks], (block) => block.key)),
      });
      if (equivalent(marked, current)) {
        return 'unchanged' as const;
      }
      current = marked;
      for (const listener of listeners) {
        listener(current);
      }
      return 'navigated' as const;
    };

    const navigate = (operation: Operation) =>
      Effect.sync(() => {
        const candidate = operate({ navigation: current, operation, fresh });
        const shown = new Set(keysOf(current));
        const kept = new Set(keysOf(candidate));
        // A block on a screen native navigation already removed stops nothing.
        const stopping = Array.filter(
          [...blocks],
          (block) => shown.has(block.key) && !kept.has(block.key)
        );
        if (Array.isReadonlyArrayNonEmpty(stopping)) {
          // The newest block that listens hears the attempt.
          const onAttempt = Array.findLast(stopping, (block) => block.onAttempt);
          if (Option.isSome(onAttempt)) {
            onAttempt.value(operation);
          }
          return 'blocked' as const;
        }
        return publish(candidate);
      });

    yield* Effect.forkScoped(
      Stream.runForEach(options.urls, (url) =>
        Option.match(routeOfUrl({ prefixes: options.prefixes, url }), {
          onNone: () => Effect.void,
          onSome: (route) => navigate(Operation.cases.Push.make({ route })),
        })
      )
    );

    return {
      state: () => current,
      /** Calls `listener` with each new state, until the returned function is called. */
      listen: (listener: (navigation: typeof Navigation.Type) => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      navigate,
      /** Applies what native navigation already did. */
      follow: (event: NativeEvent) =>
        Effect.sync(() => publish(follow({ navigation: current, event }))),
      /** Holds a block on a screen until the Scope closes. */
      block: (block: {
        readonly key: ScreenKey;
        readonly onAttempt: Option.Option<(attempt: Operation) => void>;
      }) =>
        Effect.acquireRelease(
          Effect.sync(() => {
            blocks.add(block);
            publish(current);
          }),
          () =>
            Effect.sync(() => {
              blocks.delete(block);
              publish(current);
            })
        ),
    };
  }),
}) {
  public static readonly layer = (options: Parameters<typeof Navigator.make>[0]) =>
    Layer.provideMerge(
      Layer.mergeAll(Navigate.layer, Native.layer),
      Layer.effect(Navigator, Navigator.make(options))
    );

  /** Starts at `initialUrl`, a path such as `/accounts/profile`, with no deep links after it. */
  public static readonly layerTest = ({ initialUrl }: { initialUrl: Option.Option<string> }) =>
    Navigator.layer({ prefixes: ['/'], initialUrl, urls: Stream.never });
}

/** Runs an `Operation`. Navigating an attempt a block reported retries it. */
export class Navigate extends Command.Service<Navigate>()('voel/navigation/navigator/Navigate', {
  args: { operation: Operation },
  success: Outcome,
}) {
  public static readonly layer = this.toLayer(
    Effect.map(
      Navigator,
      (navigator) =>
        ({ operation }) =>
          navigator.navigate(operation)
    )
  );
}

/** Applies a `NativeEvent`: what native navigation already did. */
export class Native extends Command.Service<Native>()('voel/navigation/navigator/Native', {
  args: { event: NativeEvent },
  success: Outcome,
}) {
  public static readonly layer = this.toLayer(
    Effect.map(
      Navigator,
      (navigator) =>
        ({ event }) =>
          navigator.follow(event)
    )
  );
}

/** The Navigator's current state: the initial Model of the root that mirrors it. */
export const current = Effect.map(Navigator, (navigator) => navigator.state());

/**
 * Feeds each new state into the `update` of the root that mirrors it. `held` is the state the
 * Model holds: a state equal to it isn't delivered. Delivery is synchronous, inside the flush of
 * the Command that changed the state. A throwing `f` fails the subscriber, not the navigation.
 */
export const subscription = <Msg>({
  held,
  f,
}: {
  held: typeof Navigation.Type;
  f: (navigation: typeof Navigation.Type) => Msg;
}) =>
  Subscription.direct<typeof Navigation.Type, Msg, Navigator>(
    'voel/navigation/navigator/subscription',
    void 0,
    held,
    (context, { emit, enter, fail }) => {
      const navigator = Context.get(context, Navigator);
      const deliver = (navigation: typeof Navigation.Type) => {
        enter((latest) => {
          if (equivalent(latest, navigation)) {
            return;
          }
          try {
            emit(f(navigation));
          } catch (error) {
            fail(Cause.die(error));
          }
        });
      };
      return {
        start: () => {
          deliver(navigator.state());
        },
        close: navigator.listen(deliver),
      };
    }
  );

/**
 * Holds a block on a screen while the Subscription runs, such as while its form has unsaved
 * changes. The screen is marked `preventDismiss`, and an operation that would remove it returns
 * `"blocked"`. With `f`, each such operation is sent as `f(attempt)`: release the block and
 * `Navigate` the attempt in one update to run it. Only the newest block with `f` hears an attempt,
 * and a throwing `f` fails the Subscription, not the navigation.
 */
export const blocked = <Msg = never>({
  key,
  f,
}: {
  key: ScreenKey;
  f?: (attempt: Operation) => Msg;
}) =>
  Subscription.make('voel/navigation/navigator/blocked', key, (screen) => {
    const hold = (reports: boolean) =>
      Stream.callback<Operation, never, Navigator>((queue) => {
        const report = (attempt: Operation) => {
          Queue.offerUnsafe(queue, attempt);
        };
        return Navigator.use((navigator) =>
          navigator.block({ key: screen, onAttempt: reports ? Option.some(report) : Option.none() })
        );
      });
    return Predicate.isUndefined(f) ? Stream.drain(hold(false)) : Stream.map(hold(true), f);
  });
