import { Native } from '@effect/ui-native';

// oxlint-disable-next-line effecttsgo/extends-native-error -- Expo's native code constructs it with these arguments and rejects with it.
class CodedError extends Error {
  public override readonly name = 'CodedError';
  public readonly code: string;

  public constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** Expo's native modules, without Expo's JavaScript, which loads React. */
export const expoModules = Native.Device.useSync((device) => {
  if (device.os === 'android') {
    // Expo's JavaScript normally does both of these. Without the class, a native call that fails
    // crashes the app. Reading the constants is what installs `globalThis.expo` and sends Expo's
    // modules their create and lifecycle events.
    Object.assign(globalThis, { ExpoModulesCore_CodedError: CodedError });

    // SAFETY: expo-modules-core registers this module, which overrides `getConstants`, on Android.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const proxy = device.module('NativeUnimoduleProxy') as { readonly getConstants: () => unknown };
    proxy.getConstants();
  }

  return globalThis.expo.modules;
});
