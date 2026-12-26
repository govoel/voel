import type { Native } from '@effect/ui-native';
import { PlatformColor } from '@effect/ui-native/kit';

const color = PlatformColor.make({ ios: 'label', android: '?attr/colorOnSurface' });

export const Text = <Msg>(h: Native.H<Msg>) => h.text.style({ fontSize: 17, color });
