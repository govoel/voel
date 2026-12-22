import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { AndroidConfig, withAndroidStyles, withDangerousMod } from 'expo/config-plugins';
import type { ConfigPlugin } from 'expo/config-plugins';

const withTheme: ConfigPlugin = (config) =>
  withAndroidStyles(config, (mod) => {
    const theme = AndroidConfig.Styles.getStyleParent(mod.modResults, { name: 'AppTheme' });
    if (theme === null) {
      throw new Error('The Android template has no AppTheme');
    }
    theme.$.parent = 'Theme.Material3Expressive.DynamicColors.DayNight.NoActionBar';
    theme.item = [
      ...theme.item.filter(({ $ }) => $.name !== 'colorPrimary'),
      { $: { name: 'android:windowLightStatusBar' }, _: '?attr/isLightTheme' },
    ];
    return mod;
  });

const withSymbols: ConfigPlugin = (config) =>
  withDangerousMod(config, [
    'android',
    (mod) => {
      const symbols = path.join(mod.modRequest.projectRoot, 'assets/android-symbols');
      const drawables = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/res/drawable');
      mkdirSync(drawables, { recursive: true });
      for (const file of readdirSync(symbols)) {
        // Its own translucent tint would dim the one the app gives it.
        const symbol = readFileSync(path.join(symbols, file), 'utf8').replace(
          /\s+android:tint="[^"]*"/u,
          ''
        );
        writeFileSync(path.join(drawables, `symbol_${file}`), symbol);
      }
      return mod;
    },
  ]);

const withMaterial: ConfigPlugin = (config) => withSymbols(withTheme(config));

export default withMaterial;
