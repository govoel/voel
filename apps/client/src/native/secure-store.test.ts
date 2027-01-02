import { Native } from '@effect/ui-native';
import { TestDevice } from '@effect/ui-native/testing';
import { expect, it } from '@effect/vitest';
import { Effect, Layer, Option, Redacted } from 'effect';
import { Assert } from 'effect/testing';
import { afterEach, vi } from 'vitest';

import { SecureStore } from '#src/native/secure-store.ts';

const native = {
  getValueWithKeyAsync: vi.fn<(...args: ReadonlyArray<unknown>) => Promise<string | null>>(),
  setValueWithKeyAsync: vi.fn<(...args: ReadonlyArray<unknown>) => Promise<void>>(),
  deleteValueWithKeyAsync: vi.fn<(...args: ReadonlyArray<unknown>) => Promise<void>>(),
};

const secureStoreLayer = (device: Native.Device) =>
  SecureStore.layer.pipe(Layer.provide(Layer.succeed(Native.Device, device)));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it.effect('installs Expo’s error class before starting its modules on Android', () => {
  vi.stubGlobal('ExpoModulesCore_CodedError', void 0);

  const getConstants = vi.fn(() => {
    expect(globalThis).toHaveProperty('ExpoModulesCore_CodedError', expect.any(Function));
    vi.stubGlobal('expo', { modules: { ExpoSecureStore: native } });
  });

  const device = Object.assign(TestDevice.make('android'), {
    module: (name: string) => (name === 'NativeUnimoduleProxy' ? { getConstants } : void 0),
  });

  return Effect.gen(function* () {
    yield* SecureStore;
    expect(getConstants).toHaveBeenCalledOnce();
  }).pipe(Effect.provide(secureStoreLayer(device)));
});

it.effect('tells a missing value from a failed read', () => {
  vi.stubGlobal('expo', { modules: { ExpoSecureStore: native } });
  native.getValueWithKeyAsync.mockResolvedValueOnce(null);
  native.getValueWithKeyAsync.mockResolvedValueOnce('token');
  native.getValueWithKeyAsync.mockRejectedValueOnce(new Error('Could not decrypt the value'));

  return Effect.gen(function* () {
    const store = yield* SecureStore;
    const missing = yield* store.get('account');
    Assert.isNone(missing);

    const saved = yield* store.get('account');
    expect(saved).toEqual(Option.some(Redacted.make('token')));

    const error = yield* Effect.flip(store.get('account'));
    expect(error).toMatchObject({ _tag: 'SecureStoreError', operation: 'get' });
  }).pipe(Effect.provide(secureStoreLayer(TestDevice.make('ios'))));
});

it.effect('keeps values on this iOS device, readable after the first unlock', () => {
  const options = { keychainAccessible: 1 };
  vi.stubGlobal('expo', {
    modules: { ExpoSecureStore: { ...native, AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1 } },
  });

  return Effect.gen(function* () {
    const store = yield* SecureStore;
    yield* store.set({ key: 'account', value: Redacted.make('token') });
    yield* store.remove('account');
    expect(native.setValueWithKeyAsync).toHaveBeenCalledWith('token', 'account', options);
    expect(native.deleteValueWithKeyAsync).toHaveBeenCalledWith('account', options);
  }).pipe(Effect.provide(secureStoreLayer(TestDevice.make('ios'))));
});
