import { Native } from '@effect/ui-native';
import { expect, it } from '@effect/vitest';
import { Effect, Layer, Option } from 'effect';
import { Assert } from 'effect/testing';
import { onTestFinished, vi } from 'vitest';

import { SecureStore } from '#src/secure-store.ts';

const makeExpo = (constants: { readonly AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY?: number }) => {
  const entries = new Map<string, string>();
  const options = new Set<unknown>();

  return {
    options,
    modules: {
      ExpoSecureStore: {
        ...constants,
        getValueWithKeyAsync: async (key: string, option: unknown) => {
          options.add(option);

          if (key === 'unreadable') {
            // Android's native code builds its rejections this way.
            // SAFETY: SecureStore's layer installs this class before it reads the native module.
            // oxlint-disable-next-line typescript/no-unsafe-type-assertion
            const { ExpoModulesCore_CodedError: CodedError } = globalThis as typeof globalThis & {
              readonly ExpoModulesCore_CodedError: new (code: string, message: string) => Error;
            };

            throw new CodedError('ERR_DECRYPT', 'Could not decrypt the value');
          }

          return entries.get(key) ?? null;
        },
        setValueWithKeyAsync: async (value: string, key: string, option: unknown) => {
          options.add(option);
          entries.set(key, value);
        },
        deleteValueWithKeyAsync: async (key: string, option: unknown) => {
          options.add(option);
          entries.delete(key);
        },
      },
    },
  };
};

const stubGlobal = (name: string, value: unknown) => {
  vi.stubGlobal(name, value);
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
};

const layerOn = (device: Pick<Native.Device, 'os' | 'module'>) =>
  SecureStore.layer.pipe(
    Layer.provide(
      Layer.succeed(Native.Device, {
        ...device,
        on: () => () => void 0,
        blur: () => void 0,
        color: (color) => color,
      })
    )
  );

it.effect('starts Expo’s modules on Android and tells a failed read from a missing value', () => {
  const expo = makeExpo({});

  const startExpo = vi.fn(() => {
    stubGlobal('expo', expo);
  });

  return Effect.gen(function* () {
    const store = yield* SecureStore;
    expect(startExpo).toHaveBeenCalledOnce();
    const missing = yield* store.get('account');
    Assert.isNone(missing);

    const error = yield* Effect.flip(store.get('unreadable'));
    expect(error).toMatchObject({ operation: 'get', cause: { code: 'ERR_DECRYPT' } });
  }).pipe(
    Effect.provide(
      layerOn({
        os: 'android',
        module: (name) => (name === 'NativeUnimoduleProxy' ? { getConstants: startExpo } : void 0),
      })
    )
  );
});

it.effect('saves, replaces and removes values that stay on this iOS device', () => {
  const expo = makeExpo({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1 });
  stubGlobal('expo', expo);

  return Effect.gen(function* () {
    const store = yield* SecureStore;
    yield* store.set({ key: 'account', value: 'first' });
    yield* store.set({ key: 'account', value: 'second' });
    const replaced = yield* store.get('account');
    expect(replaced).toEqual(Option.some('second'));

    yield* store.remove('account');
    const removed = yield* store.get('account');
    Assert.isNone(removed);
    expect([...expo.options]).toEqual([{ keychainAccessible: 1 }]);
  }).pipe(Effect.provide(layerOn({ os: 'ios', module: () => void 0 })));
});
