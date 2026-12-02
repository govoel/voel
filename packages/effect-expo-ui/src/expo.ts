import { Native } from '@effect/ui-native';
import type { NativeNode } from '@effect/ui-native/NativeHost';
import { Context, Effect, Layer, Schema, Stream, String } from 'effect';
import { Command, Mount, View } from 'effect/ui';
import { requireNativeModule } from 'expo-modules-core';

export const ViewId = Schema.NonEmptyString.pipe(Schema.brand('@repo/effect-expo-ui/expo/ViewId'));

const expoUI = () =>
  requireNativeModule<{
    ObservableState: new (args: { value: string }) => {
      readonly __expo_shared_object_id__: number;
      release: () => void;
    };
    ViewPrototypes: Readonly<
      Record<
        string,
        Readonly<
          Record<
            string,
            (this: { nativeTag: number }, ...args: ReadonlyArray<unknown>) => Promise<unknown>
          >
        >
      >
    >;
  }>('ExpoUI');

const invoke = ({
  node,
  method,
  args = [],
}: {
  node: NativeNode;
  method: 'setText' | 'blur' | 'hide';
  args?: ReadonlyArray<unknown>;
}) =>
  Effect.promise(async () => {
    const name = String.replace(node.viewName, 'ViewManagerAdapter_', '');
    const nativeMethod = expoUI().ViewPrototypes[name]?.[method];
    if (nativeMethod === void 0) {
      throw new Error(`Missing Expo native view method: ${name}.${method}`);
    }
    return nativeMethod.call({ nativeTag: node.tag }, ...args);
  }).pipe(Effect.asVoid);

class ExpoViews extends Context.Service<ExpoViews>()('@repo/effect-expo-ui/expo/ExpoViews', {
  make: Effect.sync(() => {
    const views = new Map<typeof ViewId.Type, NativeNode>();
    return {
      attach: ({ id, node }: { id: typeof ViewId.Type; node: NativeNode }) => {
        if (views.has(id)) {
          throw new Error(`Duplicate native view id: ${id}`);
        }
        views.set(id, node);
        return () => {
          if (views.get(id) === node) {
            views.delete(id);
          }
        };
      },
      call: ({
        id,
        method,
        args,
      }: {
        id: typeof ViewId.Type;
        method: 'setText' | 'blur' | 'hide';
        args?: ReadonlyArray<unknown>;
      }) =>
        Effect.suspend(() => {
          const node = views.get(id);
          return node === void 0
            ? Effect.void
            : invoke({ node, method, ...(args === void 0 ? {} : { args }) });
        }),
    };
  }),
}) {
  public static readonly layer = Layer.effect(this, this.make);
}

export class SetText extends Command.Service<SetText>()('@repo/effect-expo-ui/expo/SetText', {
  args: { id: ViewId, value: Schema.String },
}) {
  public static readonly layer = this.toLayer(
    ExpoViews.use((views) =>
      Effect.succeed(({ id, value }) => views.call({ id, method: 'setText', args: [value] }))
    )
  );
}

export class BlurText extends Command.Service<BlurText>()('@repo/effect-expo-ui/expo/BlurText', {
  args: { id: ViewId },
  success: Schema.Void,
}) {
  public static readonly layer = this.toLayer(
    ExpoViews.use((views) => Effect.succeed(({ id }) => views.call({ id, method: 'blur' })))
  );
}

export class HideSheet extends Command.Service<HideSheet>()('@repo/effect-expo-ui/expo/HideSheet', {
  args: { id: ViewId },
  success: Schema.Void,
}) {
  public static readonly layer = this.toLayer(
    ExpoViews.use((views) => Effect.succeed(({ id }) => views.call({ id, method: 'hide' })))
  );
}

export const nativeViewLayers = Layer.mergeAll(SetText.layer, BlurText.layer, HideSheet.layer).pipe(
  Layer.provideMerge(ExpoViews.layer)
);

export const viewRef = Mount.makeStream(
  'voel/effect-expo-ui/ViewRef',
  { args: { id: ViewId } },
  (node: NativeNode, { id }) =>
    Stream.callback<never, never, ExpoViews>(
      Effect.fnUntraced(function* () {
        const views = yield* ExpoViews;
        yield* Effect.acquireRelease(
          Effect.sync(() => views.attach({ id, node })),
          (detach) => Effect.sync(detach)
        );
      })
    )
);

interface NativeEvents {
  buttonPress: unknown;
  buttonPressed: unknown;
  valueChange: unknown;
  textChange: unknown;
  navigation: unknown;
  dismissRequest: unknown;
  isPresentedChange: unknown;
  dismiss: unknown;
  selectionChange: unknown;
}
// Keep the returned builder: defineView is annotated pure and a discarded call is
// erased by release bundling, including its native-view registration.
const registered = new Map<string, Native.ViewElement<never, never, NativeEvents>>();

export const expoView = <Msg>(
  _h: Native.H<Msg>,
  {
    moduleName = 'ExpoUI',
    viewName,
    props = {},
  }: {
    moduleName?: string;
    viewName: string;
    props?: Readonly<Record<string, unknown>>;
  }
) => {
  const tag = `expo:${moduleName}:${viewName}`;
  let builder = registered.get(tag);
  if (builder === void 0) {
    builder = Native.defineView(() => new Native.ViewElement<never, never, NativeEvents>(tag), {
      viewName: `ViewManagerAdapter_${moduleName}_${viewName}`,
    });
    registered.set(tag, builder);
  }
  return View.withFields(new Native.ViewElement<Msg, never, NativeEvents>(builder.tag), {
    elementProps: props,
  });
};

// Initial value only. User edits stay native-authoritative; delayed model observations
// NEVER write back. Programmatic changes are explicit SetText commands.
export const textState = Mount.makeStream(
  'voel/effect-expo-ui/TextState',
  { args: { id: ViewId, initialValue: Schema.String } },
  (node: NativeNode, args) =>
    Stream.callback<never, never, ExpoViews>(
      Effect.fnUntraced(function* () {
        const views = yield* ExpoViews;
        const state = yield* Effect.acquireRelease(
          Effect.sync(() => new (expoUI().ObservableState)({ value: args.initialValue })),
          (resource) =>
            Effect.sync(() => {
              resource.release();
            })
        );
        yield* Effect.acquireRelease(
          Effect.sync(() => views.attach({ id: args.id, node })),
          (detach) =>
            invoke({ node, method: 'blur' }).pipe(
              // Native may already have removed the physical view during teardown.
              Effect.catchCause((cause) =>
                Effect.logDebug('Native text cleanup after removal', cause)
              ),
              Effect.ensuring(Effect.sync(detach))
            )
        );
        node.host.set(
          node,
          node.host.os === 'android' ? 'value' : 'text',
          state.__expo_shared_object_id__
        );
        node.host.commit();
      })
    )
);
