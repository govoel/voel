import * as Native from '@effect/ui-native/Native';
import * as Component from '@effect/ui/Component';
import * as UiSchema from '@effect/ui/UiSchema';
import { Array, Option, Schema } from 'effect';

import {
  fill,
  headerConfig,
  headerSubview,
  isIOS26OrHigher,
  modalScreen,
  os,
  safeArea,
  screen,
  screenContentWrapper,
  screenStack,
  searchBar,
  topAppBar,
} from './native.ts';
import { TrackCovered, screenStateLayer } from './screen-state.ts';

// A button in the header: an SF Symbol on iOS, an app drawable on Android.
class HeaderAction extends Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  sfSymbol: Schema.String,
  drawable: Schema.String,
}) {}

class HeaderSearch extends Schema.Struct({ placeholder: Schema.String, text: Schema.String }) {}

const Header = Schema.Union([
  Schema.TaggedStruct('Hidden', {}),
  Schema.TaggedStruct('Shown', {
    title: Schema.String,
    largeTitle: Schema.Boolean,
    actions: Schema.Array(HeaderAction),
    search: Schema.Option(HeaderSearch),
  }),
]);

/** What the header reports: a pressed action, or the search field's text. */
export const HeaderEvent = UiSchema.TaggedEnum({
  PressedAction: { id: Schema.String },
  ChangedSearch: { text: Schema.String },
  SubmittedSearch: { text: Schema.String },
});
export type HeaderEvent = typeof HeaderEvent.Type;

const Presentation = Schema.Literals([
  'push',
  'modal',
  'pageSheet',
  'formSheet',
  'fullScreenModal',
]);

// Requirements of drawn screens are erased at this props boundary (as the kit's
// `Stack` does); the app's mount still has to provide them.
type Draw = (s: Native.H<never>) => Native.NoTextInput<never, unknown>;

class StackScreenProps extends Schema.Struct({
  covered: Schema.Boolean,
  presentation: Presentation,
  header: Header,
  gestureEnabled: Schema.Boolean,
  canGoBack: Schema.Boolean,
  draw: Schema.declare((u): u is Draw => typeof u === 'function'),
}) {}

const StackScreenMessage = UiSchema.TaggedEnum({
  DismissedNatively: { count: Schema.Int },
  ClickedHeaderBack: {},
  ReportedHeader: { event: HeaderEvent },
});

const StackScreenEvents = UiSchema.TaggedEnum({
  Dismissed: { count: Schema.Int },
  RequestedBack: {},
  Header: { event: HeaderEvent },
});

const headerSubviewStyle = {
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'center',
} as const;

// The props `Screen.tsx` computes for a native-stack screen, where the codegen default differs.
// Android only runs a setter for a prop it's sent, so a view's own field default wins over the
// spec's: `nativeBackButtonDismissalEnabled` is `true` on `Screen.kt` and must be sent.
const screenDefaults = {
  activityState: 2,
  nativeBackButtonDismissalEnabled: false,
  sheetAllowedDetents: [1],
  sheetLargestUndimmedDetent: -1,
  sheetExpandsWhenScrolledToEdge: true,
  gestureResponseDistance: { start: -1, end: -1, top: -1, bottom: -1 },
} as const;

const StackScreen = Component.provide(
  Native.component({
    name: 'StackScreen',
    props: StackScreenProps,
    model: Schema.Null,
    message: StackScreenMessage,
    events: StackScreenEvents,
  }).make({
    init: () => null,
    update: {
      DismissedNatively: ($, { count }) => $.emit(StackScreenEvents.Dismissed({ count })),
      // Android's toolbar back arrow only asks: native keeps the screen until state pops it.
      ClickedHeaderBack: ($) => $.emit(StackScreenEvents.RequestedBack()),
      ReportedHeader: ($, { event }) => $.emit(StackScreenEvents.Header({ event })),
    },
    view: (s) => {
      const { covered, presentation, header, gestureEnabled, canGoBack, draw } = s.props;
      const headerShown = header._tag === 'Shown';
      // Drawn screens send this screen no messages, and their requirements come from the mount.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- As the kit's `Stack` draws its screens.
      const drawn = draw(s as unknown as Native.H<never>) as Native.NoTextInput<never>;
      // Android draws a Material 3 Expressive bar of our own on the screen, under the status bar,
      // in place of RNS's AppCompat toolbar.
      const ownBar = os === 'android' && header._tag === 'Shown';
      const reported = (event: HeaderEvent) => StackScreenMessage.ReportedHeader({ event });
      const content =
        header._tag === 'Shown' && ownBar
          ? s.view.style({ flex: 1 }).children(
              safeArea(s)
                .prop('edges', { top: true, right: false, bottom: false, left: false })
                .children(
                  topAppBar(s)
                    // A docked search field sits under the bar.
                    .style({ height: Option.isSome(header.search) ? 136 : 64 })
                    .props({
                      title: header.title,
                      backVisible: canGoBack,
                      actions: Array.map(header.actions, ({ id, label, drawable }) => ({
                        id,
                        label,
                        drawable,
                      })),
                      searchPlaceholder: Option.getOrNull(
                        Option.map(header.search, ({ placeholder }) => placeholder)
                      ),
                      searchText: Option.getOrNull(Option.map(header.search, ({ text }) => text)),
                    })
                    .on('back', StackScreenMessage.ClickedHeaderBack())
                    .on('action', ({ id }) => reported(HeaderEvent.PressedAction({ id })))
                    .on('changeText', ({ text }) => reported(HeaderEvent.ChangedSearch({ text })))
                    .on('searchButtonPress', ({ text }) =>
                      reported(HeaderEvent.SubmittedSearch({ text }))
                    )
                ),
              s.view.style({ flex: 1 }).children(drawn)
            )
          : drawn;
      const body = [
        screenContentWrapper(s)
          .prop('collapsable', false)
          .style({ flex: 1 })
          .children(
            // iOS 26 lays screens out under the navigation bar even when it's opaque.
            isIOS26OrHigher
              ? safeArea(s)
                  .style({ flex: 1 })
                  .prop('edges', { top: headerShown, right: false, bottom: false, left: false })
                  .children(content)
              : content
          ),
        // Must not be the screen's first child.
        headerConfig(s)
          .style({
            position: 'absolute',
            width: '100%',
            flexDirection: 'row',
            justifyContent: 'space-between',
            ...(os === 'ios' ? { alignItems: 'center' } : {}),
          })
          .prop('pointerEvents', 'box-none')
          .props(
            header._tag === 'Shown' && !ownBar
              ? {
                  hidden: false,
                  title: header.title,
                  largeTitle: header.largeTitle,
                  consumeTopInset: true,
                  headerRightBarButtonItems: Array.map(
                    header.actions,
                    ({ id, label, sfSymbol }) => ({
                      type: 'button',
                      buttonId: id,
                      title: label,
                      accessibilityLabel: label,
                      sfSymbolName: sfSymbol,
                    })
                  ),
                }
              : { hidden: true, consumeTopInset: false }
          )
          .on('pressHeaderBarButtonItem', ({ buttonId }) =>
            reported(HeaderEvent.PressedAction({ id: buttonId }))
          )
          .children(
            ...(header._tag === 'Shown' && !ownBar
              ? Option.toArray(
                  Option.map(header.search, ({ placeholder, text }) =>
                    headerSubview(s)
                      .style(headerSubviewStyle)
                      .prop('type', 'searchBar')
                      .children(
                        searchBar(s)
                          .props({
                            placeholder,
                            text,
                            placement: 'integrated',
                            hideWhenScrolling: false,
                          })
                          .on('changeText', ({ text: typed }) =>
                            reported(HeaderEvent.ChangedSearch({ text: typed ?? '' }))
                          )
                          .on('searchButtonPress', ({ text: typed }) =>
                            reported(HeaderEvent.SubmittedSearch({ text: typed ?? '' }))
                          )
                      )
                  )
                )
              : [])
          ),
      ];
      const modal = presentation !== 'push';
      // iOS draws a modal's header with a stack of its own inside it.
      const headerInModal = os === 'ios' && modal && headerShown;
      return (modal ? modalScreen(s) : screen(s))
        .style(fill)
        .props({ ...screenDefaults, stackPresentation: presentation, gestureEnabled })
        .on('dismissed', ({ dismissCount }) =>
          StackScreenMessage.DismissedNatively({ count: dismissCount })
        )
        .on('headerBackButtonClicked', StackScreenMessage.ClickedHeaderBack())
        .onMount(TrackCovered({ covered }))
        .children(
          ...(headerInModal
            ? [
                screenStack(s)
                  .style({ flex: 1 })
                  .children(
                    screen(s)
                      .style(fill)
                      .props({ ...screenDefaults, stackPresentation: 'push' })
                      .children(...body)
                  ),
              ]
            : body)
        );
    },
  }),
  () => screenStateLayer
);

export interface StackScreenOptions {
  readonly presentation: typeof Presentation.Type;
  readonly header: typeof Header.Type;
  readonly gestureEnabled: boolean;
  readonly draw: Draw;
}

/**
 * A native stack: UINavigationController on iOS, fragments on Android. Native
 * pops first (swipe back, iOS back button, sheet drag) and `onDismissed` tells
 * the owner to drop the entry and the `count - 1` below it. Android's toolbar
 * back arrow only asks, with `onRequestedBack`.
 */
export const ScreenStack = <Msg, E extends { readonly id: string }>(
  h: Native.H<Msg>,
  options: {
    readonly entries: Array.NonEmptyReadonlyArray<E>;
    readonly screen: (entry: E) => StackScreenOptions;
    readonly onDismissed: (dismissal: { readonly id: string; readonly count: number }) => Msg;
    readonly onRequestedBack: (request: { readonly id: string }) => Msg;
    // Needed once a header has actions or a search field.
    readonly onHeader?: (report: { readonly id: string; readonly event: HeaderEvent }) => Msg;
  }
) => {
  const top = options.entries.length - 1;
  return screenStack(h)
    .style({ flex: 1 })
    .children(
      ...Array.map(options.entries, (entry, index) => {
        const screenOptions = options.screen(entry);
        return StackScreen(h, {
          key: entry.id,
          props: {
            covered: index < top,
            ...screenOptions,
            canGoBack: index > 0 || screenOptions.presentation !== 'push',
          },
          onEmit: {
            Dismissed: ({ count }) => options.onDismissed({ id: entry.id, count }),
            RequestedBack: () => options.onRequestedBack({ id: entry.id }),
            Header: ({ event }) => options.onHeader?.({ id: entry.id, event }),
          },
        });
      })
    );
};

export { afterDismissal } from './dismissal.ts';

export const Hidden = Header.members[0].make({});
export const shown = (options: {
  readonly title: string;
  readonly largeTitle?: boolean;
  readonly actions?: ReadonlyArray<typeof HeaderAction.Type>;
  readonly search?: typeof HeaderSearch.Type;
}) =>
  Header.members[1].make({
    title: options.title,
    largeTitle: options.largeTitle ?? false,
    actions: options.actions ?? [],
    search: Option.fromNullishOr(options.search),
  });
