import { useMaterialColors as useExpoMaterialColors } from '@expo/ui/jetpack-compose';
import type { TextFieldProps } from '@expo/ui/jetpack-compose';
import type { Theme } from 'expo-router';

export const materialSeedColor = '#00AAFF';

export const useMaterialColors = () => useExpoMaterialColors({ seedColor: materialSeedColor });

// Registered as one family with every weight and italic face by the `expo-font` plugin in `app.config.ts`.
export const materialFontFamily = 'Google Sans';

export const materialFonts = {
  regular: { fontFamily: materialFontFamily, fontWeight: '400' },
  medium: { fontFamily: materialFontFamily, fontWeight: '500' },
  bold: { fontFamily: materialFontFamily, fontWeight: '600' },
  heavy: { fontFamily: materialFontFamily, fontWeight: '700' },
} as const satisfies Theme['fonts'];

export const materialInputTextStyle = {
  fontFamily: materialFontFamily,
  fontSize: 16,
  lineHeight: 24,
  letterSpacing: 0.5,
} satisfies NonNullable<TextFieldProps['textStyle']>;
