import { BunFileSystem } from '@effect/platform-bun';
import { Config, ConfigProvider, Context, Effect, FileSystem, Layer, Schema } from 'effect';

class ApiConfigSchema extends Schema.Struct({
  AUTH_SECRET: Schema.RedactedFromValue(Schema.String),
  PORT: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65_535 })).pipe(
    Schema.withDecodingDefaultType(Effect.succeed(8080))
  ),
  DATA_DIRECTORY: Schema.NonEmptyString.pipe(Schema.withDecodingDefaultType(Effect.succeed('.'))),
}) {}

export class ApiConfig extends Context.Service<ApiConfig>()('@repo/server/config/ApiConfig', {
  make: Effect.gen(function* () {
    const config = yield* Config.schema(ApiConfigSchema);

    return {
      auth: { secret: config.AUTH_SECRET },
      server: { port: config.PORT, idFilename: `${config.DATA_DIRECTORY}/server-id` },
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
                AUTH_SECRET: 'test',
                ...config,
                DATA_DIRECTORY: directory,
              } satisfies (typeof ApiConfigSchema)['Encoded'])
            )
          )
        );
      })
    ).pipe(Layer.provide(BunFileSystem.layer));
}
