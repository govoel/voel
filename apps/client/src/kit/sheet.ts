import { Native } from '@effect/ui-native';

interface SheetEvents {
  readonly nativeDismiss: Readonly<Record<string, never>>;
}

const sheet = Native.defineView(
  () => new Native.ViewElement<never, never, SheetEvents, 'sheet'>('sheet'),
  { viewName: 'RNSSheetHost', defaults: { position: 'absolute', top: 0, left: 0 } }
);

export const Sheet = <Msg>(
  _h: Native.H<Msg>
): Native.ViewElement<Msg, never, SheetEvents, 'sheet'> => sheet;

const fitToContents = -1;

export const BottomSheet = <Msg>(h: Native.H<Msg>) =>
  Sheet(h).props({ detents: [fitToContents], prefersGrabberVisible: true });

const bottomSheetContent = Native.defineView(
  () =>
    new Native.ViewElement<never, never, Native.ViewEvents, 'bottomSheetContent'>(
      'bottomSheetContent'
    ),
  {
    viewName: 'RNSSheetContentWrapper',
    defaults: { position: 'absolute', top: 0, left: 0, right: 0 },
  }
);

export const BottomSheetContent = <Msg>(
  _h: Native.H<Msg>
): Native.ViewElement<Msg, never, Native.ViewEvents, 'bottomSheetContent'> => bottomSheetContent;
