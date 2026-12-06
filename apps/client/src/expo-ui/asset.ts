import type { Native } from '@effect/ui-native';
import { Option, Predicate, Schema, String, pipe } from 'effect';
import { getAssetByID } from 'react-native/asset-registry';

class SourceCode extends Schema.Struct({
  getConstants: Schema.declare((input): input is () => unknown => Predicate.isFunction(input)),
}) {}

class SourceCodeConstants extends Schema.Struct({ scriptURL: Schema.String }) {}

/** The dev server's origin, from the URL the bundle loaded from. `None` for a bundle in the app. */
const serverURLOf = ({ device }: { readonly device: Native.Device }) =>
  pipe(
    Schema.decodeUnknownOption(SourceCode)(device.module('SourceCode')),
    Option.flatMap(({ getConstants }) =>
      Schema.decodeUnknownOption(SourceCodeConstants)(getConstants())
    ),
    Option.flatMap(({ scriptURL }) =>
      Option.fromNullishOr(/^https?:\/\/.*?\//u.exec(scriptURL)?.[0])
    )
  );

/**
 * Resolves a static asset import for @expo/ui's `IconView`. Unlike effect/ui-native's image resolver, `.xml`
 * assets (Material Symbols) load from the dev server, as @expo/ui's `MaterialSymbolsAssetsTransformer` does for
 * React Native. Release builds use the Android drawable resource name, which @expo/ui resolves natively.
 */
export const resolveIconSource = ({
  asset,
  device,
}: {
  readonly asset: number;
  readonly device: Native.Device;
}) => {
  const registered = getAssetByID(asset);
  if (registered === void 0) {
    return void 0;
  }

  const path = pipe(registered.httpServerLocation, String.replace(/^\//u, ''));
  const uri = Option.match(serverURLOf({ device }), {
    onNone: () =>
      pipe(
        `${path}/${registered.name}`,
        String.toLowerCase,
        String.replaceAll('/', '_'),
        String.replaceAll(/[^a-z0-9_]/gu, ''),
        String.replace(/^(?:assets|assetsunstable_path)_/u, '')
      ),
    onSome: (serverURL) =>
      `${serverURL}${path}/${registered.name}.${registered.type}?platform=${device.os}&hash=${registered.hash}`,
  });

  return { uri, width: registered.width, height: registered.height, scale: 1 };
};
