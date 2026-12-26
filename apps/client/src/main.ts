import { Native, NativeApp } from '@effect/ui-native';
import { Linking } from '@effect/ui-native/kit';
import { Effect, Option } from 'effect';

import { App } from '#src/app.ts';
import { AppRoute, linkedRoute } from '#src/routes.ts';

NativeApp.register(
  NativeApp.mount(
    App,
    Effect.gen(function* () {
      const { os } = yield* Native.Device;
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
