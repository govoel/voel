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

export const ScreenKey = Schema.Int.pipe(Schema.brand('voel/navigation/navigator/ScreenKey'));
export type ScreenKey = typeof ScreenKey.Type;

export class Screen extends Schema.Struct({
  key: ScreenKey,
  route: AppRoute,
  preventDismiss: Schema.Boolean,
}) {}

const Stack = Schema.NonEmptyArray(Screen);
export type Stack = typeof Stack.Type;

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

export const Operation = Schema.TaggedUnion({
  Push: { route: AppRoute },
  Pop: {},
  PopTo: { route: AppRoute },
  Replace: { route: AppRoute },
  Present: { sheet: Sheet },
  Dismiss: { sheet: Sheet },
  DismissAll: {},
});
export type Operation = typeof Operation.Type;

export const NativeEvent = Schema.TaggedUnion({
  ScreenDismissed: { key: ScreenKey },
  TabSelected: { tab: Tab },
  SheetDismissed: { sheet: Sheet },
});
type NativeEvent = typeof NativeEvent.Type;

type Fresh = () => ScreenKey;

const screenOf = ({ route, fresh }: { route: AppRoute; fresh: Fresh }) => ({
  key: fresh(),
  route,
  preventDismiss: false,
});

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

const takeAtLeastRoot = ({ stack, count }: { stack: Stack; count: number }) =>
  Array.prepend(Array.take(Array.tailNonEmpty(stack), count - 1), Array.headNonEmpty(stack));

const showIn = ({ stack, route, fresh }: { stack: Stack; route: AppRoute; fresh: Fresh }) => {
  if (sameRoute({ left: Array.lastNonEmpty(stack).route, right: route })) {
    return stack;
  }
  if (sameRoute({ left: Array.headNonEmpty(stack).route, right: route })) {
    return takeAtLeastRoot({ stack, count: 1 });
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
    Pop: () =>
      editTop({ navigation, edit: (stack) => takeAtLeastRoot({ stack, count: stack.length - 1 }) }),
    PopTo: ({ route }) =>
      editTop({
        navigation,
        edit: (stack) =>
          Option.match(
            Array.findLastIndex(stack, (screen) => sameRoute({ left: screen.route, right: route })),
            { onNone: () => stack, onSome: (index) => takeAtLeastRoot({ stack, count: index + 1 }) }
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
              stack: takeAtLeastRoot({ stack: presented.stack, count: index }),
            }),
    };
  }
  return {
    ...navigation,
    tabs: Record.map(navigation.tabs, (stack) =>
      Option.match(
        Option.filter(indexIn(stack), (index) => index > 0),
        { onNone: () => stack, onSome: (index) => takeAtLeastRoot({ stack, count: index }) }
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

/** The screen the user sees: the top of the top sheet's stack, or of the selected tab's. */
export const focusedKey = (navigation: typeof Navigation.Type) =>
  Array.lastNonEmpty(
    Option.match(Array.last(navigation.sheets), {
      onNone: () => navigation.tabs[navigation.tab],
      onSome: ({ stack }) => stack,
    })
  ).key;

export class Navigator extends Context.Service<Navigator>()('voel/navigation/navigator', {
  make: Effect.fnUntraced(function* (options: {
    readonly prefixes: ReadonlyArray<string>;
    readonly initialUrl: Option.Option<string>;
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
        const stopping = Array.filter(
          [...blocks],
          (block) => shown.has(block.key) && !kept.has(block.key)
        );
        if (Array.isReadonlyArrayNonEmpty(stopping)) {
          const newestListener = Array.findLast(stopping, (block) => block.onAttempt);
          if (Option.isSome(newestListener)) {
            newestListener.value(operation);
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
      listen: (listener: (navigation: typeof Navigation.Type) => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      navigate,
      follow: (event: NativeEvent) =>
        Effect.sync(() => publish(follow({ navigation: current, event }))),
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
      Layer.mergeAll(Navigate.layer, Follow.layer),
      Layer.effect(Navigator, Navigator.make(options))
    );

  public static readonly layerTest = ({ initialPath }: { initialPath: Option.Option<string> }) =>
    Navigator.layer({ prefixes: ['/'], initialUrl: initialPath, urls: Stream.never });
}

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

export class Follow extends Command.Service<Follow>()('voel/navigation/navigator/Follow', {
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

export const current = Effect.map(Navigator, (navigator) => navigator.state());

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
