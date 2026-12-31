import { NativeMetro } from '@effect/ui-native/node';
import ExpoMetro from 'expo/metro-config';

export default NativeMetro.withEffectUi(ExpoMetro.getDefaultConfig(import.meta.dirname));
