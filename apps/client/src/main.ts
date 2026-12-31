import { Native, NativeApp } from '@effect/ui-native';
import { Linking } from '@effect/ui-native/kit';
import { Effect, Option } from 'effect';

import { App } from '#src/app.ts';
import { AppRoute, linkedRoute } from '#src/routes.ts';

declare global {
  var __nativeComponentRegistry__hasComponent: ((viewName: string) => boolean) | undefined;
}

NativeApp.register(
  NativeApp.mount(
    App,
    Effect.gen(function* () {
      const { os } = yield* Native.Device;

      if (os === 'android') {
        // Registers @expo/ui's views, which otherwise get no height. @effect/ui-native does this from 4.2.2.
        globalThis.__nativeComponentRegistry__hasComponent?.('ViewManagerAdapter_ExpoUI_HostView');
      }

      const url = yield* Linking.initialURL.pipe(Effect.orElseSucceed(Option.none));

      return {
        os: os === 'android' ? ('android' as const) : ('ios' as const),
        initialRoute: url.pipe(
          Option.flatMap(linkedRoute),
          Option.getOrElse(() => AppRoute.Home())
        ),
      };
    })
  )
);
