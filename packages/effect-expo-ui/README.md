# @repo/effect-expo-ui

Private Effect/Expo UI integration for Voel, extracted from a local presentation
experiment. It is not wired into the existing client yet. No sample app or
general-purpose UI framework is shipped.

- The root entry exports the native view binding, field mounts/commands/layers,
  sheet hide command, and native stack view.
- /navigation exports just entry identity and the native snapshot schema. App models
  can use the protocol without initializing native modules in their pure tests.
- android/ and ios/ are one Expo module, autolinked through the workspace dependency.
  Android uses Navigation 3; iOS uses SwiftUI NavigationStack.

Routes, tab/account policy, navigation mutations and screens belong to the app.
The stack renderer only needs entry IDs; it preserves the app's route metadata types.
There are no plugins, router configuration, compatibility APIs or publication build.

Versions are pinned to the tested Expo SDK and Effect preview. The app and package
must resolve the same Effect and @effect/ui-native instances: the renderer has a
shared view registry. Matching Node tooling pins also keep Bun's optional-peer
contexts identical. Do not upgrade one side independently.

## Native host requirements

Use an Expo development or Release build, not Expo Go. The workspace dependency
autolinks the native module. iOS requires 16.4 or later; its podspec lives under ios/
so Expo registers the module as well as its binary.

For Android, the host project must make SDK 58's Compose compiler plugin available
in its buildscript dependencies:

    classpath("org.jetbrains.kotlin.plugin.compose:org.jetbrains.kotlin.plugin.compose.gradle.plugin:2.2.21")

The package contains five native controller tests. From a consuming app's generated
Android project, run ./gradlew :repo-effect-expo-ui:testDebugUnitTest.

The bindings and native navigation were exercised using a local, uncommitted fixture
app in installed Release builds on Android 17 and m6 iOS 27, without Metro. The
fixture's screens and account flows are not part of this package.
