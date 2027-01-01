import { Native, NativeHttpClient } from '@effect/ui-native';
import { expect, it } from '@effect/vitest';
import { Effect, Layer } from 'effect';
import { HttpClient } from 'effect/http';
import { vi } from 'vitest';

it.effect.each([{ os: 'android' }, { os: 'ios' }])(
  'sends requests without cookies on $os',
  Effect.fnUntraced(function* ({ os }) {
    const sendRequest = vi.fn<(...args: ReadonlyArray<unknown>) => void>(() => {
      throw new Error('Not sent');
    });

    yield* HttpClient.get('http://voel.home.lan').pipe(
      Effect.exit,
      Effect.provide([
        NativeHttpClient.layer,
        Layer.succeed(Native.Device, {
          os,
          module: () => ({ sendRequest }),
          on: () => () => void 0,
          blur: () => void 0,
          color: (color) => color,
        }),
      ])
    );

    const [args] = sendRequest.mock.calls;

    expect(os === 'ios' ? args?.[0] : { withCredentials: args?.at(-1) }).toMatchObject({
      withCredentials: false,
    });
  })
);
