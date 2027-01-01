import { Native, NativeApp } from '@effect/ui-native';
import { Linking } from '@effect/ui-native/kit';
import { Effect, Option, Schema } from 'effect';

import { App } from '#src/app.ts';
import { Os } from '#src/kit/os.ts';
import { AppRoute, linkedRoute } from '#src/routes.ts';

NativeApp.register(
  NativeApp.mount(
    App,
    Effect.gen(function* () {
      const device = yield* Native.Device;
      const os = yield* Schema.decodeUnknownEffect(Os)(device.os).pipe(Effect.orDie);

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
