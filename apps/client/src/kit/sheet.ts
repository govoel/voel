import * as Dimensions from '@effect/ui-native/kit/Dimensions';
import * as Native from '@effect/ui-native/Native';
import { Array, Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import type { View } from 'effect/ui';

import { FailedNotice } from './failed-page.ts';
import { DrawSchema, EntriesSchema, StackView } from './stack.ts';
import type { Entry, StackOptions } from './stack.ts';

interface SheetHostEvents {
  readonly dismiss: Readonly<Record<string, never>>;
  readonly nativeDismiss: Readonly<Record<string, never>>;
}

const sheetHost = Native.defineView(
  () => new Native.ViewElement<never, never, SheetHostEvents, 'sheet'>('sheet'),
  {
    viewName: 'RNSSheetHost',
    defaults: { position: 'absolute', top: 0, left: 0, presentationStyle: 'pageSheet' },
  }
);

const SheetHost = <Msg>(
  _h: Native.H<Msg>
): Native.ViewElement<Msg, never, SheetHostEvents, 'sheet'> => sheetHost;

const fitted = Native.defineView(
  () => new Native.ViewElement<never, never, Native.ViewEvents, 'sheetContent'>('sheetContent'),
  {
    viewName: 'RNSSheetContentWrapper',
    defaults: { position: 'absolute', top: 0, left: 0, right: 0 },
  }
);

const Fitted = <Msg>(
  _h: Native.H<Msg>
): Native.ViewElement<Msg, never, Native.ViewEvents, 'sheetContent'> => fitted;

const gapAboveSheet = 72;
const dragHandle = 48;
const systemBars = 48;
const heightAroundContent = gapAboveSheet + dragHandle + systemBars;

const fitToContents = -1;

const SheetMessage = UiSchema.TaggedEnum({
  ClearedEntries: { previous: EntriesSchema },
  DismissedSheet: {},
  ClosedSheet: {},
  PoppedStack: { screen: Schema.Int },
  ResizedWindow: { height: Schema.Finite },
  ResizedContent: { height: Schema.Finite },
});

const SheetEvents = UiSchema.TaggedEnum({ Popped: { screen: Schema.Int }, Dismissed: {} });

const SheetView = Native.component({
  name: 'Sheet',
  props: Schema.Struct({
    content: Schema.Literals(['stack', 'fitted']),
    entries: EntriesSchema,
    draw: DrawSchema,
  }),
  model: Schema.Struct({
    mountedUntilClosed: EntriesSchema,
    isDismissedByUser: Schema.Boolean,
    windowHeight: Schema.Finite,
    contentHeight: Schema.Finite,
  }),
  message: SheetMessage,
  events: SheetEvents,
}).make({
  init: () => ({
    mountedUntilClosed: [],
    isDismissedByUser: false,
    windowHeight: 0,
    contentHeight: 0,
  }),
  onPropsChange: ({ entries }, previous) =>
    entries.length === 0 && previous.entries.length > 0
      ? SheetMessage.ClearedEntries({ previous: previous.entries })
      : void 0,
  update: {
    ClearedEntries: ($, { previous }) =>
      $.evolve({
        mountedUntilClosed: $.model.isDismissedByUser ? [] : previous,
        isDismissedByUser: false,
      }),
    DismissedSheet: ($) =>
      $.props.entries.length > 0
        ? $.evolve({ isDismissedByUser: true }).emit(SheetEvents.Dismissed())
        : $.evolve({ mountedUntilClosed: [] }),
    ClosedSheet: ($) => $.evolve({ mountedUntilClosed: [] }),
    PoppedStack: ($, { screen }) => $.emit(SheetEvents.Popped({ screen })),
    ResizedWindow: ($, { height }) => $.evolve({ windowHeight: height }),
    ResizedContent: ($, { height }) => $.evolve({ contentHeight: height }),
  },
  subscriptions: ({ props }) => [
    props.content === 'fitted' &&
      Dimensions.onChange(({ window }) => SheetMessage.ResizedWindow({ height: window.height })),
  ],
  view: (h, { mountedUntilClosed, windowHeight, contentHeight }) => {
    const { content, entries, draw } = h.props;
    const shown = entries.length > 0 ? entries : mountedUntilClosed;
    const host = SheetHost(h)
      .prop('isOpen', entries.length > 0)
      .on('nativeDismiss', SheetMessage.DismissedSheet())
      .on('dismiss', SheetMessage.ClosedSheet());
    if (!Array.isReadonlyArrayNonEmpty(shown)) {
      return host;
    }
    const root = Array.headNonEmpty(shown);
    const maxHeight = Math.max(windowHeight - heightAroundContent, 0);
    const key = String(root.id);
    return content === 'stack'
      ? host.children(
          StackView(h, {
            key,
            props: { entries: shown, draw },
            onEmit: { Popped: ({ screen }) => SheetMessage.PoppedStack({ screen }) },
          })
        )
      : host.props({ detents: [fitToContents], prefersGrabberVisible: true }).children(
          Fitted(h).children(
            h.scroll
              .style({ maxHeight })
              .prop('nestedScrollEnabled', contentHeight > maxHeight)
              .on('contentSizeChange', ({ height }) => SheetMessage.ResizedContent({ height }))
              .contentContainerStyle({ paddingBottom: 16 })
              .children(
                draw(h as Native.H<never>, root, {
                  key,
                  fallback: () => FailedNotice(h as Native.H<never>),
                })
              )
          )
        );
  },
});

type SheetDraw = Parameters<typeof SheetView>[1]['props']['draw'];

export const Sheet = <Msg, E extends Entry, R>(
  h: Native.H<Msg>,
  {
    entries,
    draw,
    onPopped,
    onDismissed,
  }: StackOptions<E, R> & {
    readonly onPopped: (screen: E['id']) => Msg;
    readonly onDismissed: Msg;
  }
) =>
  SheetView(h, {
    props: { content: 'stack', entries, draw: draw as SheetDraw },
    onEmit: { Popped: ({ screen }) => onPopped(screen), Dismissed: () => onDismissed },
  }) as View.Child<Msg, R>;

export const BottomSheet = <Msg, E extends Entry, R>(
  h: Native.H<Msg>,
  {
    entry,
    draw,
    onDismissed,
  }: Pick<StackOptions<E, R>, 'draw'> & {
    readonly entry: E | null;
    readonly onDismissed: Msg;
  }
) =>
  SheetView(h, {
    props: { content: 'fitted', entries: Array.fromNullishOr(entry), draw: draw as SheetDraw },
    onEmit: { Popped: () => void 0, Dismissed: () => onDismissed },
  }) as View.Child<Msg, R>;
