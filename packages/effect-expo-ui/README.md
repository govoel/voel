# @repo/effect-expo-ui

Private Effect/Expo UI integration for Voel, extracted from a local presentation
experiment. It is not wired into the existing client yet. No sample app or
general-purpose UI framework is shipped.

- The root entry exports the native view binding, field mounts/commands/layers,
  sheet hide command, and native stack view.
- /navigation owns the stack schema, push/pop/pop-to operations and native snapshot
  reconciliation. It is pure, so app models and tests do not initialize native modules.
- android/ and ios/ are one Expo module, autolinked through the workspace dependency.
  Android uses Navigation 3; iOS uses SwiftUI NavigationStack.

Routes, tab/account policy and screens belong to the app.
The stack renderer only needs entry IDs; it preserves the app's route metadata types.
There are no plugins, router configuration, compatibility APIs or publication build.

Android keeps hidden tab compositions but does not place them; background stacks
block input, focus, accessibility and Back. On iOS, TabView and the modal presentation
own visibility and accessibility. Inactive iOS stacks are background, never hidden:
only input ownership changes, not the NavigationStack identity or native scroll state.
Completed UIKit disappearance or actual observer teardown acknowledges a retired
entry. A cancelled swipe alone does not release it.

Use navigationState with the app's route schema and the package's state operations.
Entry IDs identify mounted navigation occurrences, not entity IDs such as show:123;
allocate a fresh ID per push. The model schema enforces unique IDs and rendered
coverage, rather than throwing validation errors during rendering. Malformed native
snapshots are logged with stack identity/revision.

Native also releases retained entries whose push/pop coalesced before delivery.
Ordered retainedPath props acknowledge exits even without another command revision;
native prunes retirement records once JS no longer retains those entries. Delayed
commands still cannot resurrect entries that JS has not yet acknowledged.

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

The package contains native controller tests. From the app's generated
Android project, run ./gradlew :repo-effect-expo-ui:testDebugUnitTest.

The bindings and native navigation were exercised using a local, uncommitted fixture
app in installed Release builds on Android 17 and m6 iOS 27, without Metro. The
fixture's screens and account flows are not part of this package.
