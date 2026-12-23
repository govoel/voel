import { Native, NativeApp } from '@effect/ui-native';

import { App } from '#src/app.ts';

NativeApp.register(
  NativeApp.mount(
    App,
    Native.Device.useSync(({ os }) => ({ os: os === 'android' ? 'android' : 'ios' }) as const)
  )
);
