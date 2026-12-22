import * as Linking from '@effect/ui-native/kit/Linking';
import * as Native from '@effect/ui-native/Native';
import * as NativeApp from '@effect/ui-native/NativeApp';
import { Effect, Option } from 'effect';

import { App } from './app.ts';
import { linked } from './navigation/links.ts';

const props = Effect.gen(function* () {
  const { os } = yield* Native.Device;
  const url = yield* Linking.initialURL.pipe(Effect.orElseSucceed(Option.none));
  return {
    initialLink: Option.getOrNull(Option.flatMap(url, linked)),
    accountPresentation:
      os === 'android' ? ('rootInBottomSheet' as const) : ('wholeAreaInSheet' as const),
  };
});

NativeApp.register(NativeApp.mount(App, props));
