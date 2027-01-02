import { BunFileSystem } from '@effect/platform-bun';
import { Config, ConfigProvider, Context, Effect, FileSystem, Layer, Schema } from 'effect';

export class ApiConfig extends Context.Service<ApiConfig>()('@repo/server/config/ApiConfig', {
  make: Effect.gen(function* () {
    const directory = yield* Config.NonEmptyString('DATA_DIRECTORY').pipe(Config.withDefault('.'));
    const port = yield* Config.Port('PORT').pipe(Config.withDefault(8080));

    const trustedProxies = yield* Config.Array(
      Schema.Trim.pipe(Schema.decodeTo(Schema.IpNetworkFromString)),
      'TRUSTED_PROXIES'
    ).pipe(Config.withDefault([]));

    return {
      server: { port, idFilename: `${directory}/server-id`, trustedProxies },
      db: {
        authFilename: `${directory}/auth.db`,
        libraryFilename: `${directory}/library.db`,
      },
    };
  }),
}) {
  public static readonly layer = Layer.effect(this, this.make);

  public static readonly layerTest = (config?: { readonly TRUSTED_PROXIES: string }) =>
    Layer.unwrap(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const directory = yield* fs.makeTempDirectoryScoped({ prefix: 'voel-server-test-' });

        return ApiConfig.layer.pipe(
          Layer.provide(
            ConfigProvider.layer(
              ConfigProvider.fromUnknown({ ...config, DATA_DIRECTORY: directory })
            )
          )
        );
      })
    ).pipe(Layer.provide(BunFileSystem.layer));
}
