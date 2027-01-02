import { BunFileSystem } from '@effect/platform-bun';
import {
  Array,
  Config,
  ConfigProvider,
  Context,
  Effect,
  FileSystem,
  Layer,
  Schema,
  SchemaGetter,
} from 'effect';

class ApiConfigSchema extends Schema.Struct({
  PORT: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65_535 })).pipe(
    Schema.withDecodingDefaultType(Effect.succeed(8080))
  ),
  TRUSTED_PROXIES: Schema.String.pipe(
    Schema.decodeTo(Schema.Array(Schema.Trim.pipe(Schema.decodeTo(Schema.IpNetworkFromString))), {
      decode: SchemaGetter.split(),
      encode: SchemaGetter.transform(Array.join(',')),
    }),
    Schema.withDecodingDefaultType(Effect.succeed([]))
  ),
  DATA_DIRECTORY: Schema.NonEmptyString.pipe(Schema.withDecodingDefaultType(Effect.succeed('.'))),
}) {}

export class ApiConfig extends Context.Service<ApiConfig>()('@repo/server/config/ApiConfig', {
  make: Effect.gen(function* () {
    const config = yield* Config.schema(ApiConfigSchema);

    return {
      server: {
        port: config.PORT,
        idFilename: `${config.DATA_DIRECTORY}/server-id`,
        trustedProxies: config.TRUSTED_PROXIES,
      },
      db: {
        authFilename: `${config.DATA_DIRECTORY}/auth.db`,
        libraryFilename: `${config.DATA_DIRECTORY}/library.db`,
      },
    };
  }),
}) {
  public static readonly layerNoDeps = Layer.effect(this, this.make);

  public static readonly layer = this.layerNoDeps.pipe(
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromEnv()))
  );

  public static readonly layerTest = (
    config?: Partial<Omit<(typeof ApiConfigSchema)['Encoded'], 'DATA_DIRECTORY'>>
  ) =>
    Layer.unwrap(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const directory = yield* fs.makeTempDirectoryScoped({ prefix: 'voel-server-test-' });

        return ApiConfig.layerNoDeps.pipe(
          Layer.provide(
            ConfigProvider.layer(
              ConfigProvider.fromUnknown({
                ...config,
                DATA_DIRECTORY: directory,
              } satisfies (typeof ApiConfigSchema)['Encoded'])
            )
          )
        );
      })
    ).pipe(Layer.provide(BunFileSystem.layer));
}
