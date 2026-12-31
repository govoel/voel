import { BunFileSystem } from '@effect/platform-bun';
import { expect, it } from '@effect/vitest';
import { Effect, FileSystem, Schema } from 'effect';
import { Assert } from 'effect/testing';

import { BunModuleResolverLayer } from '#src/domains/plugins/module-resolver/bun.ts';
import { ModuleResolver } from '#src/domains/plugins/module-resolver/index.ts';

it.effect(
  'resolves package exports from the requested directory without evaluating modules',
  Effect.fnUntraced(
    function* () {
      const fs = yield* FileSystem.FileSystem;
      const resolver = yield* ModuleResolver;

      for (const entry of ['first.mjs', 'second.mjs']) {
        const directory = yield* fs.makeTempDirectoryScoped();
        const packageDirectory = `${directory}/node_modules/fixture`;
        yield* fs.makeDirectory(packageDirectory, { recursive: true });

        const manifest = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Json))({
          name: 'fixture',
          exports: { './entry': `./${entry}` },
        });

        yield* fs.writeFileString(`${packageDirectory}/package.json`, manifest);
        yield* fs.writeFileString(
          `${packageDirectory}/${entry}`,
          'throw new Error("Resolution must not evaluate this module");'
        );

        const resolved = yield* resolver.resolve({ specifier: 'fixture/entry', directory });
        const realPathResult = yield* fs.realPath(resolved);
        const expectedPath = yield* fs.realPath(`${packageDirectory}/${entry}`);
        expect(realPathResult).toBe(expectedPath);
      }
    },
    Effect.scoped,
    Effect.provide([BunFileSystem.layer, BunModuleResolverLayer])
  )
);

it.effect(
  'returns typed resolution failures with their request and original cause',
  Effect.fnUntraced(
    function* () {
      const fs = yield* FileSystem.FileSystem;
      const resolver = yield* ModuleResolver;
      const directory = yield* fs.makeTempDirectoryScoped();
      const request = { specifier: './missing.mjs', directory };
      const error = yield* resolver.resolve(request).pipe(Effect.flip);

      expect(error).toMatchObject({ _tag: 'ModuleResolutionError', ...request });
      Assert.instanceOf(error.cause, Error);
    },
    Effect.scoped,
    Effect.provide([BunFileSystem.layer, BunModuleResolverLayer])
  )
);
