import { Array, Effect, Exit, Layer, Scope } from 'effect';
import { Renderer, Router, RouterStack } from 'effect/ui';
import { describe, expect, it } from 'vitest';

import { HomeRoute, HomeStack } from '#src/native-ui/home.ts';
import type { Snapshot } from '#src/native-ui/host.ts';
import { makeHost } from '#src/native-ui/host.ts';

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
      routes: HomeRoute,
      history: Router.memoryHistory('/'),
      restore: false,
      onBlocked: host.setBlocked,
    })
  );
  const context = yield* Layer.build(layer);
  const root = yield* Renderer.mount(HomeStack, RouterStack.props(HomeRoute), host.root).pipe(
    Effect.provideContext(context)
  );
  const router = yield* Effect.service(Router.Router).pipe(Effect.provideContext(context));
  const nodes = () => flatten(host.getSnapshot().trees);
  const press = (label: string) => {
    const button = Array.findFirst(
      nodes(),
      (node) => node.tag === 'button' && node.label === label
    );
    expect(button._tag).toBe('Some');
    if (button._tag === 'Some') {
      host.dispatch(button.value.node, 'press', {});
    }
  };
  const screenCount = (count: number) =>
    waitFor({
      host,
      predicate: (trees) =>
        Array.filter(flatten(trees), (node) => node.tag === 'screen').length === count,
    });
  return { host, root, router, nodes, press, screenCount };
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
        app.host.dispatch(input.value.node, 'change', { value: 'Keep this note' });
        yield* waitFor({
          host: app.host,
          predicate: (trees) =>
            Array.some(
              flatten(trees),
              (node) => node.tag === 'input' && node.value === 'Keep this note'
            ),
        });
        app.press('Details');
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
          value: { node: input.value.node, value: 'Keep this note' },
        });
        expect(app.router.location().index).toBe(0);
      }).pipe(Effect.scoped)
    ));

  it('shares Router blocks with native presentation and allows back after release', async () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const app = yield* setup();
        yield* app.router.push(HomeRoute.Details());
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
        yield* app.router.push(HomeRoute.Details());
        yield* app.screenCount(2);
        const back = Array.findFirst(
          app.nodes(),
          (node) => node.tag === 'button' && node.label === 'Back'
        );
        expect(back._tag).toBe('Some');
        yield* app.router.back;
        yield* app.screenCount(1);
        if (back._tag === 'Some') {
          app.host.dispatch(back.value.node, 'press', {});
        }
        expect(app.router.location().index).toBe(0);
        expect(app.root.model()).toHaveLength(1);
      }).pipe(Effect.scoped)
    ));
});
