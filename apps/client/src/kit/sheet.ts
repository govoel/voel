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

const bottomSheet = Native.defineView(
  () => new Native.ViewElement<never, never, SheetEvents, 'bottomSheet'>('bottomSheet'),
  {
    viewName: 'RNSSheetHost',
    defaults: {
      position: 'absolute',
      top: 0,
      left: 0,
      detents: [fitToContents],
      prefersGrabberVisible: true,
    },
    content: {
      viewName: 'RNSSheetContentWrapper',
      defaults: { position: 'absolute', top: 0, left: 0, right: 0 },
    },
  }
);

export const BottomSheet = <Msg>(
  _h: Native.H<Msg>
): Native.ViewElement<Msg, never, SheetEvents, 'bottomSheet'> => bottomSheet;
