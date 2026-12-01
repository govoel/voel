import { Mount } from '@effect/ui';
import type { Native } from '@effect/ui-native';
import { Context, Effect, Layer, Option, Schema, Stream } from 'effect';

interface Screen {
  covered: boolean;
  readonly parent: Screen | undefined;
}

/**
 * The kit's per-screen service. Context lookup goes by key, so screens drawn by
 * react-native-screens provide the same service as the kit's `Stack`, and the
 * kit's `BackHandler.onPress` only fires on uncovered screens.
 *
 * Mirrors `@effect/ui-native/kit/internal/screen.ts`; re-check on every bump.
 */
// oxlint-disable-next-line effect-conventions/no-context-service-second-type-argument -- Provided per screen by a layer, there is no make.
class ScreenState extends Context.Service<ScreenState, Screen>()(
  // oxlint-disable-next-line effect-conventions/deterministic-identifiers, effecttsgo/deterministic-keys -- Must match the kit's key.
  '@effect/ui-native/kit/Stack/ScreenState'
) {}

// Requirements of drawn screens are erased at this props boundary (as the kit's
// `Stack` does); the app's mount still has to provide them.
export type Draw = (s: Native.H<never>) => Native.NoTextInput<never, unknown>;

export const screenStateLayer = Layer.fresh(
  Layer.effect(
    ScreenState,
    Effect.map(Effect.serviceOption(ScreenState), (parent) => ({
      covered: true,
      parent: Option.getOrUndefined(parent),
    }))
  )
);

export const TrackCovered = Mount.makeStream(
  'TrackCovered',
  { args: { covered: Schema.Boolean } },
  (_node, { covered }, changes) =>
    Stream.callback<never, never, ScreenState>(
      Effect.fnUntraced(function* () {
        const screen = yield* ScreenState;
        screen.covered = covered;
        yield* Effect.forkScoped(
          Stream.runForEach(changes, (args) =>
            Effect.sync(() => {
              screen.covered = args.covered;
            })
          )
        );
      })
    )
);
