# Client

The iOS and Android app, built with [`effect/ui`](../../.repos/effect/ai-docs/src/90_ui/index.md) on `@effect/ui-native`. There is no React in the bundle. Expo generates and builds the native projects.

```sh
bun run ios       # or android: generates the native project, builds and installs the dev client
bun run dev       # Metro only
```

`ios/` and `android/` are generated and not committed. Run `bun run prebuild` after changing `app.config.ts`, `plugins/` or a native dependency.

- `src/navigation/` holds where the user is as one value, owned by the `Navigator` provider. There is no `Router`: it has one history, and the app has a stack for each tab and one for the account area.
- `src/kit/` binds native views by their Fabric name. The bars, stacks and sheets are `react-native-screens`. Don't import its JavaScript, which brings React.

## Patches

| `react-native-screens` 5.0.0-beta.2                            | Without it                                                                        |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| iOS: cancel touches when a back swipe starts                   | The row under the finger is pressed                                               |
| iOS: apply an update after a running transition, as one change | Popping during a swipe, or several screens at once, crashes or pops the wrong one |
| iOS: expand the large title on first appearance                | It starts collapsed about half the time                                           |
| Android: skip screens the user already popped                  | The same crashes                                                                  |
| Android: make the selected tab the primary fragment            | Back leaves the app from inside a tab                                             |
| Android: remove the fragments of replaced tabs                 | Starting the tabs over after a crash crashes the app                              |
| Android: hold on to the title bar's listener                   | In minified builds a bar can stop following its page                              |
| Android: Material 3 Expressive themes with dynamic colour      | Baseline Material 3 in purple                                                     |

`@effect/ui-native` 4.2.1: React Native 0.89 dropped the view it used for scroll content on Android.
