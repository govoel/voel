import * as Native from '@effect/ui-native/Native';
import { Array, Predicate, Schema } from 'effect';
import { UiSchema, View } from 'effect/ui';

import { FailedPage } from './failed-page.ts';

export interface Entry {
  readonly id: number;
}

type Drawn<R> = Exclude<
  Native.NoTextInput<never, R>,
  ReadonlyArray<unknown> | View.Outlet | false | null | undefined
>;

export interface DrawnOptions {
  readonly key: string;
  readonly fallback: () => Drawn<never>;
}

type Draw = (h: Native.H<never>, entry: Entry, options: DrawnOptions) => Drawn<never>;

export interface StackOptions<E extends Entry, R> {
  readonly entries: ReadonlyArray<E>;
  readonly draw: (h: Native.H<never>, entry: E, options: DrawnOptions) => Drawn<R>;
}

const EntrySchema = Schema.declare(
  (u: unknown): u is Entry => Predicate.hasProperty(u, 'id') && Number.isInteger(u.id)
);
export const EntriesSchema = Schema.Array(EntrySchema);
export const DrawSchema = Schema.declare((u: unknown): u is Draw => typeof u === 'function');

const stackHost = Native.defineView(
  () => new Native.ViewElement<never, never, Native.ViewEvents, 'stack'>('stack'),
  { viewName: 'RNSStackHost', defaults: { flex: 1 } }
);

const StackHost = <Msg>(
  _h: Native.H<Msg>
): Native.ViewElement<Msg, never, Native.ViewEvents, 'stack'> => stackHost;

interface ScreenEvents {
  readonly dismiss: { readonly isNativeDismiss: boolean };
}

const stackScreen = Native.defineView(
  () => new Native.ViewElement<never, never, ScreenEvents, 'screen'>('screen'),
  {
    viewName: 'RNSStackScreen',
    defaults: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  }
);

const StackScreen = <Msg>(
  _h: Native.H<Msg>,
  {
    id,
    isLeaving,
    onDismiss,
  }: { readonly id: number; readonly isLeaving: boolean; readonly onDismiss: Msg }
): Native.ViewElement<Msg, never, ScreenEvents, 'screen'> =>
  View.withFields(stackScreen, {
    elementKey: String(id),
    elementProps: { screenKey: String(id), activityMode: isLeaving ? 'detached' : 'attached' },
    handlers: { dismiss: onDismiss },
  });

const StackMessage = UiSchema.TaggedEnum({
  RemovedEntries: { entries: EntriesSchema },
  DismissedScreen: { screen: Schema.Int },
  PressedTryAgain: { screen: Schema.Int },
});

const StackEvents = UiSchema.TaggedEnum({ Popped: { screen: Schema.Int } });

const has = (entries: ReadonlyArray<Entry>, screen: number) =>
  Array.some(entries, ({ id }) => id === screen);

export const StackView = Native.component({
  name: 'Stack',
  props: Schema.Struct({ entries: EntriesSchema, draw: DrawSchema }),
  model: Schema.Struct({
    // Native needs a screen mounted until it has animated it away.
    leaving: EntriesSchema,
    // The user popped these, so native has nothing left to report about them.
    dismissed: Schema.Array(Schema.Int),
    retried: Schema.Array(Schema.Int),
  }),
  message: StackMessage,
  events: StackEvents,
}).make({
  init: () => ({ leaving: [], dismissed: [], retried: [] }),
  onPropsChange: ({ entries }, previous) => {
    const removed = Array.filter(previous.entries, ({ id }) => !has(entries, id));
    return Array.isReadonlyArrayNonEmpty(removed)
      ? StackMessage.RemovedEntries({ entries: removed })
      : void 0;
  },
  update: {
    RemovedEntries: ($, { entries }) =>
      $.evolve({
        leaving: (leaving) => [
          ...Array.filter(entries, ({ id }) => !$.model.dismissed.includes(id)),
          ...leaving,
        ],
        dismissed: Array.filter((id) => !has(entries, id)),
      }),
    DismissedScreen: ($, { screen }) =>
      has($.props.entries, screen)
        ? $.evolve({ dismissed: Array.append(screen) }).emit(StackEvents.Popped({ screen }))
        : $.evolve({ leaving: Array.filter(({ id }) => id !== screen) }),
    PressedTryAgain: ($, { screen }) => $.evolve({ retried: Array.append(screen) }),
  },
  view: (h, { leaving, retried }) => {
    const { entries, draw } = h.props;
    const screen = (entry: Entry, isLeaving: boolean) => {
      const { id } = entry;
      return StackScreen(h, {
        id,
        isLeaving,
        onDismiss: StackMessage.DismissedScreen({ screen: id }),
      }).children(
        draw(h as Native.H<never>, entry, {
          key: `${id}:${Array.countBy(retried, (retry) => retry === id)}`,
          fallback: () =>
            FailedPage(h as Native.H<never>, {
              onTryAgain: StackMessage.PressedTryAgain({ screen: id }) as never,
            }),
        })
      );
    };
    return StackHost(h).children(
      Array.map(entries, (entry) => screen(entry, false)),
      Array.map(leaving, (entry) => screen(entry, true))
    );
  },
});

export const Stack = <Msg, E extends Entry, R>(
  h: Native.H<Msg>,
  {
    key,
    entries,
    draw,
    onPopped,
  }: StackOptions<E, R> & {
    readonly key: string;
    readonly onPopped: (screen: E['id']) => Msg;
  }
) =>
  StackView(h, {
    key,
    props: { entries, draw: draw as Draw },
    onEmit: { Popped: ({ screen }) => onPopped(screen) },
  }) as View.Child<Msg, R>;
