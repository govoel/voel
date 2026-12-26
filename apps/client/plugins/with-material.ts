import { NodeFileSystem, NodePath } from '@effect/platform-node-shared';
import { Array, Effect, FileSystem, Path, String } from 'effect';
import { AndroidConfig, withAndroidStyles, withDangerousMod } from 'expo/config-plugins';
import type { ConfigPlugin, ExportedConfigWithProps } from 'expo/config-plugins';

const withTheme = ((config) =>
  withAndroidStyles(config, (mod) => {
    const theme = AndroidConfig.Styles.getStyleParent(mod.modResults, { name: 'AppTheme' });

    if (theme === null) {
      throw new Error('The Android template has no AppTheme');
    }

    theme.$.parent = 'Theme.Material3Expressive.DynamicColors.DayNight.NoActionBar';
    theme.item = [
      ...Array.filter(theme.item, ({ $ }) => $.name !== 'colorPrimary'),
      { $: { name: 'android:windowLightStatusBar' }, _: '?attr/isLightTheme' },
    ];

    return mod;
  })) satisfies ConfigPlugin;

const copySymbols = Effect.fnUntraced(function* ({
  projectRoot,
  platformProjectRoot,
}: Pick<ExportedConfigWithProps['modRequest'], 'projectRoot' | 'platformProjectRoot'>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const symbols = path.join(projectRoot, 'assets/android-symbols');
  const drawables = path.join(platformProjectRoot, 'app/src/main/res/drawable');

  yield* fs.makeDirectory(drawables, { recursive: true });

  const files = yield* fs.readDirectory(symbols);

  yield* Effect.forEach(
    Array.filter(files, String.endsWith('.xml')),
    (file) => fs.copyFile(path.join(symbols, file), path.join(drawables, `symbol_${file}`)),
    { concurrency: 'unbounded', discard: true }
  );
});

const withSymbols = ((config) =>
  withDangerousMod(config, [
    'android',
    async (mod) => {
      await copySymbols(mod.modRequest).pipe(
        Effect.provide([NodeFileSystem.layer, NodePath.layer]),
        Effect.runPromise
      );

      return mod;
    },
  ])) satisfies ConfigPlugin;

const withMaterial = ((config) => withSymbols(withTheme(config))) satisfies ConfigPlugin;

export default withMaterial;
