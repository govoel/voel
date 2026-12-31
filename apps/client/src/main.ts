import { Native, NativeApp } from '@effect/ui-native';
import { Linking } from '@effect/ui-native/kit';
import { Effect, Option, Schema } from 'effect';

import { App } from '#src/app.ts';
import { Os } from '#src/os.ts';
import { AppRoute, linkedRoute } from '#src/routes.ts';

declare global {
  var __nativeComponentRegistry__hasComponent: ((viewName: string) => boolean) | undefined;
}

NativeApp.register(
  NativeApp.mount(
    App,
    Effect.gen(function* () {
      const device = yield* Native.Device;
      const os = yield* Schema.decodeUnknownEffect(Os)(device.os).pipe(Effect.orDie);

      // Registers @expo/ui's views, which otherwise get no height. @effect/ui-native does this from 4.2.2.
      globalThis.__nativeComponentRegistry__hasComponent?.('ViewManagerAdapter_ExpoUI_HostView');

      const url = yield* Linking.initialURL.pipe(Effect.orElseSucceed(Option.none));

      return {
        os,
        initialRoute: url.pipe(
          Option.flatMap(linkedRoute),
          Option.getOrElse(() => AppRoute.Home())
        ),
      };
    })
  )
);
