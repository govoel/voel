import { Array, Schema } from 'effect';

import { AppRoute } from '#routes';

export const ScreenId = Schema.Int.pipe(Schema.brand('@repo/client/navigation/stacks/ScreenId'));
export type ScreenId = typeof ScreenId.Type;

const make = <Root extends AppRoute, Pushed extends AppRoute>({
  root,
  pushed,
}: {
  readonly root: Schema.Codec<Root, unknown>;
  readonly pushed: Schema.Codec<Pushed, unknown>;
}) => {
  // oxlint-disable-next-line effect-conventions/no-schema-struct-assignment -- its fields depend on the type parameters
  const schema = Schema.Struct({
    root: Schema.Struct({ id: ScreenId, route: root }),
    pushed: Schema.Array(Schema.Struct({ id: ScreenId, route: pushed })),
  });
  type Stack = typeof schema.Type;
  const isPushed = Schema.is(pushed);

  const push = ({
    stack,
    route,
    id,
  }: {
    readonly stack: Stack;
    readonly route: Pushed;
    readonly id: ScreenId;
  }): Stack =>
    AppRoute.print(top(stack).route) === AppRoute.print(route)
      ? stack
      : { ...stack, pushed: Array.append(stack.pushed, { id, route }) };

  return {
    schema,
    start: ({ id, route }: { readonly id: ScreenId; readonly route: Root }): Stack => ({
      root: { id, route },
      pushed: [],
    }),
    push,
    pushFrom: ({
      stack,
      from,
      route,
      id,
    }: {
      readonly stack: Stack;
      readonly from: ScreenId;
      readonly route: AppRoute;
      readonly id: ScreenId;
    }) => (top(stack).id === from && isPushed(route) ? push({ stack, route, id }) : stack),
  };
};

interface AnyStack {
  readonly root: { readonly id: ScreenId; readonly route: AppRoute };
  readonly pushed: ReadonlyArray<{ readonly id: ScreenId; readonly route: AppRoute }>;
}

export const screens = <S extends AnyStack>(
  stack: S
): Array.NonEmptyReadonlyArray<S['root'] | S['pushed'][number]> => [stack.root, ...stack.pushed];

export const top = (stack: AnyStack) => Array.lastNonEmpty(screens(stack));

export const toRoot = <S extends AnyStack>(stack: S): S => ({ ...stack, pushed: [] });

export const close = <S extends AnyStack>(stack: S, screen: ScreenId): S => ({
  ...stack,
  pushed: Array.takeWhile(stack.pushed, ({ id }) => id !== screen),
});

const titles = AppRoute.subset(['Book', 'Show', 'Season', 'Movie']);

export const Home = make({ root: AppRoute.subset(['Home']), pushed: titles });
export const Books = make({ root: AppRoute.subset(['Books']), pushed: AppRoute.subset(['Book']) });
export const Shows = make({
  root: AppRoute.subset(['Shows']),
  pushed: AppRoute.subset(['Show', 'Season']),
});
export const Movies = make({
  root: AppRoute.subset(['Movies']),
  pushed: AppRoute.subset(['Movie']),
});
export const Search = make({ root: AppRoute.subset(['Search']), pushed: titles });
export const Account = make({
  root: AppRoute.subset(['Account']),
  pushed: AppRoute.subset(['Profile', 'Servers', 'Settings']),
});
