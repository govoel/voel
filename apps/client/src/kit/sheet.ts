import { Native } from '@effect/ui-native';
import { Match } from 'effect';

interface SheetEvents {
  readonly nativeDismiss: Readonly<Record<string, never>>;
}

const fullSheet = Native.defineView(
  () => new Native.ViewElement<never, never, SheetEvents, 'sheet'>('sheet'),
  { viewName: 'RNSSheetHost', defaults: { position: 'absolute', top: 0, left: 0 } }
);

const fitToContents = -1;

const contentSheet = Native.defineView(
  () => new Native.ViewElement<never, never, SheetEvents, 'contentSheet'>('contentSheet'),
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

export const Sheet = <Msg>(
  _h: Native.H<Msg>,
  {
    size,
    isOpen,
    onDismiss,
  }: {
    readonly size: 'full' | 'content';
    readonly isOpen: boolean;
    readonly onDismiss: NoInfer<Msg>;
  }
) => {
  const sheet: Native.ViewElement<Msg, never, SheetEvents, 'sheet' | 'contentSheet'> = Match.value(
    size
  ).pipe(Match.literalsExhaustive({ full: () => fullSheet, content: () => contentSheet }));

  return sheet.prop('isOpen', isOpen).on('nativeDismiss', onDismiss);
};
