import { Array, Effect, Exit, Layer, Schema, Scope } from 'effect';
import { Command, Renderer, Route, Router, RouterStack, UiSchema } from 'effect/ui';
import { describe, expect, it } from 'vitest';

import { component } from '#src/native-ui/elements.ts';
import type { Snapshot } from '#src/native-ui/host.ts';
import { makeHost } from '#src/native-ui/host.ts';

const Routes = Route.union({
  List: Route.make('/'),
  Item: Route.make('/item'),
});

const PageMessage = UiSchema.TaggedEnum({ Changed: { value: Schema.String } });

const Page = component({
  name: 'TestPage',
  model: Schema.String,
  message: PageMessage,
}).make({
  init: () => '',
  update: { Changed: ($, { value }) => $.set(value) },
  view: (h, value) =>
    h.input.props({ label: 'Value', value }).on('change', (event) => PageMessage.Changed(event)),
});

const Message = UiSchema.TaggedEnum({
  Navigated: { navigation: RouterStack.Navigation(Routes) },
  Popped: { index: Schema.Int },
});

const Stack = component({
  name: 'TestStack',
  props: Schema.Struct({ stack: RouterStack.Stack(Routes) }),
  model: RouterStack.Stack(Routes),
  message: Message,
}).make({
  init: ($) => $.props.stack,
  update: {
    Navigated: ($, { navigation }) => $.set(RouterStack.follow(Routes, $.model, navigation)),
    Popped: ($, { index }) =>
      $.run(Router.Retry.make({ attempt: { _tag: 'Go', index } }).pipe(Command.asNoop)),
  },
  subscriptions: ({ model }) => [
    RouterStack.subscription(Routes, model, (navigation) => Message.Navigated({ navigation })),
  ],
  view: (h, entries) =>
    h.stack
      .on('pop', (event) => Message.Popped(event))
      .children(
        RouterStack.Screens(h, {
          entries,
          screen: (s, { id, route }) =>
            s
              .el('screen')
              .props({ entryId: id, title: route._tag })
              .children(Page(s, { key: 'page' })),
        })
      ),
});

const flatten = (trees: ReadonlyArray<Snapshot>): Array<Snapshot> =>
  Array.flatMap(trees, (tree) => [tree, ...flatten(tree.children)]);

const waitFor = ({
  host,
  predicate,
}: {
  host: ReturnType<typeof makeHost>;
  predicate: (trees: ReadonlyArray<Snapshot>) => boolean;
}) =>
  Effect.callback<undefined>((resume) => {
    const check = () => {
      if (predicate(host.getSnapshot().trees)) {
        resume(Effect.undefined);
      }
    };
    const off = host.subscribe(check);
    check();
    return Effect.sync(off);
  });

const setup = Effect.fnUntraced(function* () {
  const host = makeHost();
  const layer = Layer.mergeAll(
    host.layer,
    Router.make({
      routes: Routes,
      history: Router.memoryHistory('/'),
      restore: false,
      onBlocked: host.setBlocked,
    })
  );
  const context = yield* Layer.build(layer);
  const root = yield* Renderer.mount(Stack, RouterStack.props(Routes), host.root).pipe(
    Effect.provideContext(context)
  );
  const router = yield* Effect.service(Router.Router).pipe(Effect.provideContext(context));
  const nodes = () => flatten(host.getSnapshot().trees);
  const screenCount = (count: number) =>
    waitFor({
      host,
      predicate: (trees) =>
        Array.filter(flatten(trees), (node) => node.tag === 'screen').length === count,
    });
  return { host, root, router, nodes, screenCount };
});

describe('native Effect UI host', () => {
  it('preserves the covered screen and its model through push and native pop', async () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const app = yield* setup();
        const input = Array.findFirst(app.nodes(), (node) => node.tag === 'input');
        expect(input._tag).toBe('Some');
        if (input._tag !== 'Some') {
          return;
        }
        app.host.dispatch(input.value.node, 'change', { value: 'Retained value' });
        yield* waitFor({
          host: app.host,
          predicate: (trees) =>
            Array.some(
              flatten(trees),
              (node) => node.tag === 'input' && node.value === 'Retained value'
            ),
        });
        yield* app.router.push(Routes.Item());
        yield* app.screenCount(2);
        // A stale native callback from a covered screen is ignored.
        app.host.dispatch(input.value.node, 'change', { value: 'Wrong' });
        const [stack] = app.host.getSnapshot().trees;
        expect(stack?.tag).toBe('stack');
        if (stack === void 0) {
          return;
        }
        app.host.dispatch(stack.node, 'pop', { index: 0 });
        app.host.dispatch(stack.node, 'pop', { index: 0 });
        yield* app.screenCount(1);
        const restored = Array.findFirst(app.nodes(), (node) => node.tag === 'input');
        expect(restored).toMatchObject({
          value: { node: input.value.node, value: 'Retained value' },
        });
        expect(app.router.location().index).toBe(0);
      }).pipe(Effect.scoped)
    ));

  it('shares Router blocks with native presentation and allows back after release', async () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const app = yield* setup();
        yield* app.router.push(Routes.Item());
        yield* app.screenCount(2);
        const blockScope = yield* Scope.make();
        yield* app.router.block('test').pipe(Scope.provide(blockScope));
        expect(app.host.getSnapshot().blocked).toBe(true);
        const outcome = yield* app.router.retry({ _tag: 'Go', index: 0 });
        expect(outcome).toBe('blocked');
        expect(app.root.model()).toHaveLength(2);
        yield* Scope.close(blockScope, Exit.succeed(void 0));
        expect(app.host.getSnapshot().blocked).toBe(false);
        yield* app.router.back;
        yield* app.screenCount(1);
        expect(app.router.location().index).toBe(0);
      }).pipe(Effect.scoped)
    ));

  it('ignores controls belonging to a removed screen', async () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const app = yield* setup();
        yield* app.router.push(Routes.Item());
        yield* app.screenCount(2);
        const removed = Array.findLast(app.nodes(), (node) => node.tag === 'input');
        expect(removed._tag).toBe('Some');
        yield* app.router.back;
        yield* app.screenCount(1);
        if (removed._tag === 'Some') {
          app.host.dispatch(removed.value.node, 'change', { value: 'Removed' });
        }
        expect(Array.findFirst(app.nodes(), (node) => node.tag === 'input')).toMatchObject({
          value: { value: '' },
        });
        expect(app.router.location().index).toBe(0);
        expect(app.root.model()).toHaveLength(1);
      }).pipe(Effect.scoped)
    ));
});
