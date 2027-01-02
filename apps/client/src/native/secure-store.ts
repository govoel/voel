import { Context, Effect, Layer, Option, Redacted, Schema, flow } from 'effect';

import { expoModules } from '#src/native/expo-modules.ts';

class SecureStoreError extends Schema.TaggedError<
  SecureStoreError,
  { readonly brand: unique symbol }
>('@repo/client/native/secure-store/SecureStoreError')('SecureStoreError', {
  cause: Schema.Defect(),
  operation: Schema.Literals(['get', 'set', 'remove']),
}) {}

interface ExpoSecureStore {
  readonly AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY?: number;
  readonly getValueWithKeyAsync: (key: string, options: object) => Promise<string | null>;
  readonly setValueWithKeyAsync: (value: string, key: string, options: object) => Promise<unknown>;
  readonly deleteValueWithKeyAsync: (key: string, options: object) => Promise<unknown>;
}

export class SecureStore extends Context.Service<SecureStore>()(
  '@repo/client/native/secure-store/SecureStore',
  {
    make: Effect.gen(function* () {
      const modules = yield* expoModules;

      // SAFETY: expo-secure-store 59 registers this module, and its JavaScript calls these methods.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const native = modules['ExpoSecureStore'] as ExpoSecureStore | undefined;

      if (native === void 0) {
        return yield* Effect.die(new Error('The app was built without expo-secure-store'));
      }

      const keychainAccessible = native.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY;
      const options = keychainAccessible === void 0 ? {} : { keychainAccessible };

      return {
        get: (key: string) =>
          Effect.tryPromise({
            try: async () => native.getValueWithKeyAsync(key, options),
            catch: (cause) => SecureStoreError.make({ cause, operation: 'get' }),
          }).pipe(Effect.map(flow(Option.fromNullOr, Option.map(Redacted.make)))),
        set: ({ key, value }: { readonly key: string; readonly value: Redacted.Redacted }) =>
          Effect.tryPromise({
            try: async () => native.setValueWithKeyAsync(Redacted.value(value), key, options),
            catch: (cause) => SecureStoreError.make({ cause, operation: 'set' }),
          }).pipe(Effect.asVoid),
        remove: (key: string) =>
          Effect.tryPromise({
            try: async () => native.deleteValueWithKeyAsync(key, options),
            catch: (cause) => SecureStoreError.make({ cause, operation: 'remove' }),
          }).pipe(Effect.asVoid),
      };
    }),
  }
) {
  public static readonly layer = Layer.effect(this, this.make);
}
