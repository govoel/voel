// oxlint-disable-next-line import/no-nodejs-modules, effecttsgo/node-builtin-import
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
// oxlint-disable-next-line import/no-nodejs-modules, effecttsgo/node-builtin-import
import path from 'node:path';

import { Array, Effect, Match, Number, Option, String, pipe } from 'effect';
import expoBuildProperties from 'expo-build-properties/plugin';
import expoFont from 'expo-font/plugin';
import expoImage from 'expo-image/plugin';
import expoRouter from 'expo-router/plugin';
import expoSecureStore from 'expo-secure-store/plugin/build';
import expoSplashScreen from 'expo-splash-screen/plugin';
import expoStatusBar from 'expo-status-bar/plugin';
import expoWebBrowser from 'expo-web-browser/plugin';
import type { ConfigContext, ExpoConfig } from 'expo/config';
import { withDangerousMod, withProjectBuildGradle } from 'expo/config-plugins';
import type { ConfigPlugin } from 'expo/config-plugins';

import { Env } from './env.mts';
import pkg from './package.json';
import {
  packagedMaterialSymbols,
  vendoredMaterialSymbols,
} from './src/navigation/native/material-symbols/material-symbols.ts';

// oxlint-disable-next-line unicorn/prefer-module
const expoUiPackageJsonPath = require.resolve('@expo/ui/package.json');
const expoUiAndroidBuildGradlePath = pipe(
  expoUiPackageJsonPath,
  String.replace(/package\.json$/u, 'android/build.gradle')
);
const expoUiAndroidBuildGradle = readFileSync(expoUiAndroidBuildGradlePath, 'utf8');

// oxlint-disable-next-line unicorn/prefer-module
const reactNativePackageJsonPath = require.resolve('react-native/package.json');
const reactNativeGradleVersionsPath = pipe(
  reactNativePackageJsonPath,
  String.replace(/package\.json$/u, 'gradle/libs.versions.toml')
);
const reactNativeGradleVersions = readFileSync(reactNativeGradleVersionsPath, 'utf8');

const getReactNativeKotlinVersion = () => {
  const kotlinVersion = /^kotlin\s*=\s*"(?<version>[^"]+)"$/mu.exec(reactNativeGradleVersions)
    ?.groups?.['version'];

  if (typeof kotlinVersion !== 'string') {
    throw new TypeError(`Could not find Kotlin version in ${reactNativeGradleVersionsPath}`);
  }

  return kotlinVersion;
};

const getExpoUiAndroidDependencyVersion = (coordinate: `${string}:${string}`) => {
  const dependencyStart = Option.getOrThrowWith(
    pipe(expoUiAndroidBuildGradle, String.indexOf(`${coordinate}:`)),
    () => new Error(`Could not find ${coordinate} in @expo/ui android/build.gradle`)
  );
  const dependency = pipe(expoUiAndroidBuildGradle, String.slice(dependencyStart));
  const dependencyEnd = pipe(
    ["'", '"'],
    Array.map((quote) => pipe(dependency, String.indexOf(quote))),
    Array.getSomes,
    Array.match({
      onEmpty: () => {
        throw new Error(`Could not find the end of ${coordinate} in @expo/ui android/build.gradle`);
      },
      onNonEmpty: Array.min(Number.Order),
    })
  );

  return pipe(dependency, String.slice(0, dependencyEnd));
};

const navigation3Version = '1.2.2';

const withExpoInlineComposeModules = ((expoConfig) =>
  withProjectBuildGradle(expoConfig, (config) => {
    const composePluginClasspath = `    classpath("org.jetbrains.kotlin.plugin.compose:org.jetbrains.kotlin.plugin.compose.gradle.plugin:${getReactNativeKotlinVersion()}")`;
    const expoComposeProject = `
project(':expo') {
  apply plugin: 'org.jetbrains.kotlin.plugin.compose'

  plugins.withId('com.android.library') {
    android {
      buildFeatures {
        compose true
      }
    }

    dependencies.add('implementation', '${getExpoUiAndroidDependencyVersion('androidx.compose.foundation:foundation-android')}')
    dependencies.add('implementation', '${getExpoUiAndroidDependencyVersion('androidx.compose.ui:ui-android')}')
    dependencies.add('implementation', '${getExpoUiAndroidDependencyVersion('androidx.compose.material3:material3')}')
    dependencies.add('implementation', '${getExpoUiAndroidDependencyVersion('androidx.compose.material3:material3-android')}')
    dependencies.add('implementation', 'androidx.navigation3:navigation3-ui:${navigation3Version}')
  }
}
`;

    if (!pipe(config.modResults.contents, String.includes(composePluginClasspath))) {
      config.modResults.contents = pipe(
        config.modResults.contents,
        String.replace(
          `    classpath(kotlinVersion ? "org.jetbrains.kotlin:kotlin-gradle-plugin:$kotlinVersion" : 'org.jetbrains.kotlin:kotlin-gradle-plugin')`,
          `    classpath(kotlinVersion ? "org.jetbrains.kotlin:kotlin-gradle-plugin:$kotlinVersion" : 'org.jetbrains.kotlin:kotlin-gradle-plugin')\n${composePluginClasspath}`
        )
      );
    }

    if (!pipe(config.modResults.contents, String.includes("project(':expo')"))) {
      config.modResults.contents = `${String.trimEnd(config.modResults.contents)}\n${expoComposeProject}`;
    }

    return config;
  })) satisfies ConfigPlugin;

// oxlint-disable-next-line unicorn/prefer-module
const materialSymbolsIconsPath = path.dirname(require.resolve('@expo/material-symbols/home.xml'));

const withMaterialSymbolDrawables = ((expoConfig) =>
  withDangerousMod(expoConfig, [
    'android',
    async (config) => {
      const drawablePath = path.join(
        config.modRequest.platformProjectRoot,
        'app/src/main/res/drawable'
      );
      const vendoredPath = path.join(config.modRequest.projectRoot, 'assets/material-symbols');
      const sources = [
        ...Array.map(packagedMaterialSymbols, (name) => ({
          name,
          source: path.join(materialSymbolsIconsPath, `${name}.xml`),
        })),
        ...Array.map(vendoredMaterialSymbols, (name) => ({
          name,
          source: path.join(vendoredPath, `${name}.xml`),
        })),
      ];

      mkdirSync(drawablePath, { recursive: true });
      for (const { name, source } of sources) {
        if (!existsSync(source)) {
          throw new Error(`Material symbol \`${name}\` has no drawable at ${source}`);
        }
        copyFileSync(source, path.join(drawablePath, `material_symbol_${name}.xml`));
      }

      return config;
    },
  ])) satisfies ConfigPlugin;

export default function app({ config }: ConfigContext): ExpoConfig {
  // oxlint-disable-next-line effecttsgo/strict-effect-provide -- this config function is an application entry point
  const env = Effect.runSync(Effect.service(Env).pipe(Effect.provide(Env.layer)));

  const expoConfig = {
    ...config,
    name: Match.value(env.releaseChannel).pipe(
      Match.literalsExhaustive({
        prod: () => 'Voel',
        preview: () => 'Voel (Preview)',
        dev: () => 'Voel (Dev)',
      })
    ),
    slug: Match.value(env.releaseChannel).pipe(
      Match.literalsExhaustive({
        prod: () => 'voel',
        preview: () => 'voel-preview',
        dev: () => 'voel-dev',
      })
    ),
    scheme: Match.value(env.releaseChannel).pipe(
      Match.literalsExhaustive({
        prod: () => 'voel',
        preview: () => 'voel-preview',
        dev: () => 'voel-dev',
      })
    ),
    version: pkg.version,
    platforms: ['ios', 'android'],
    orientation: 'portrait',
    userInterfaceStyle: 'automatic',

    ios: {
      supportsTablet: false,
      bundleIdentifier: Match.value(env.releaseChannel).pipe(
        Match.literalsExhaustive({
          prod: () => 'app.voel.rn',
          preview: () => 'app.voel.rn.preview',
          dev: () => 'app.voel.rn.dev',
        })
      ),
      icon: './assets/icons/ios-icon.icon',
      infoPlist: {
        UIBackgroundModes: ['audio'],
      },
    },
    android: {
      package: Match.value(env.releaseChannel).pipe(
        Match.literalsExhaustive({
          prod: () => 'app.voel.rn',
          preview: () => 'app.voel.rn.preview',
          dev: () => 'app.voel.rn.dev',
        })
      ),
      adaptiveIcon: {
        foregroundImage: './assets/icons/adaptive-icon.png',
        monochromeImage: './assets/icons/adaptive-icon.png',
        backgroundColor: '#000000',
      },
      predictiveBackGestureEnabled: true,
    },

    plugins: [
      expoRouter({ adaptiveColors: true }),
      expoSplashScreen({
        backgroundColor: '#ffffff',
        image: './assets/icons/splash-icon-dark.png',
        dark: {
          backgroundColor: '#000000',
          image: './assets/icons/splash-icon-light.png',
        },
        imageWidth: 200,
      }),
      expoSecureStore(),
      expoStatusBar(),
      expoBuildProperties({
        android: { usesCleartextTraffic: true },
      }),
      expoFont({
        android: {
          fonts: [
            {
              fontFamily: 'Google Sans',
              fontDefinitions: [
                {
                  path: 'node_modules/@expo-google-fonts/google-sans/400Regular/GoogleSans_400Regular.ttf',
                  weight: 400,
                  style: 'normal',
                },
                {
                  path: 'node_modules/@expo-google-fonts/google-sans/400Regular_Italic/GoogleSans_400Regular_Italic.ttf',
                  weight: 400,
                  style: 'italic',
                },
                {
                  path: 'node_modules/@expo-google-fonts/google-sans/500Medium/GoogleSans_500Medium.ttf',
                  weight: 500,
                  style: 'normal',
                },
                {
                  path: 'node_modules/@expo-google-fonts/google-sans/500Medium_Italic/GoogleSans_500Medium_Italic.ttf',
                  weight: 500,
                  style: 'italic',
                },
                {
                  path: 'node_modules/@expo-google-fonts/google-sans/600SemiBold/GoogleSans_600SemiBold.ttf',
                  weight: 600,
                  style: 'normal',
                },
                {
                  path: 'node_modules/@expo-google-fonts/google-sans/600SemiBold_Italic/GoogleSans_600SemiBold_Italic.ttf',
                  weight: 600,
                  style: 'italic',
                },
                {
                  path: 'node_modules/@expo-google-fonts/google-sans/700Bold/GoogleSans_700Bold.ttf',
                  weight: 700,
                  style: 'normal',
                },
                {
                  path: 'node_modules/@expo-google-fonts/google-sans/700Bold_Italic/GoogleSans_700Bold_Italic.ttf',
                  weight: 700,
                  style: 'italic',
                },
              ],
            },
          ],
        },
      }),
      expoImage(),
      expoWebBrowser(),
    ],

    experiments: {
      typedRoutes: true,
      reactCompiler: true,
      inlineModules: {
        watchedDirectories: ['src'],
      },
    },
  } satisfies ExpoConfig;

  return withMaterialSymbolDrawables(withExpoInlineComposeModules(expoConfig));
}
