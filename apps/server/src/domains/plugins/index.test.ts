import { BunFileSystem } from '@effect/platform-bun';
import { expect, it } from '@effect/vitest';
import { Context, Effect, Exit, FileSystem, Layer, Option, Predicate } from 'effect';
import { ChildProcessSpawner } from 'effect/process';

import { NpmPluginId, PluginLoadError } from '@repo/spec-api/domains/plugins/schema.ts';

import { PluginModuleMap } from '#src/domains/plugins/index.ts';
import { BunModuleResolverLayer } from '#src/domains/plugins/module-resolver/bun.ts';
import {
  ModuleResolutionError,
  ModuleResolver,
} from '#src/domains/plugins/module-resolver/index.ts';

class PrivateService extends Context.Service<PrivateService>()(
  '@repo/server/domains/plugins/index.test/PrivateService',
  { make: Effect.succeed('private') }
) {}

it.effect(
  'shares npm installs and retains their files until the module map closes',
  Effect.fnUntraced(
    function* () {
      const fs = yield* FileSystem.FileSystem;
      const directories: Array<string> = [];

      const spawnerLayer = Layer.mock(ChildProcessSpawner.ChildProcessSpawner, {
        exitCode: Effect.fnUntraced(function* (
          command: Parameters<ChildProcessSpawner.ChildProcessSpawner['Service']['exitCode']>[0]
        ) {
          if (!Predicate.isTagged(command, 'StandardCommand') || command.options.cwd === void 0) {
            return yield* Effect.die('Expected an installation directory');
          }

          expect(command.command).toBe(process.execPath);
          expect(command.args).toEqual([
            'add',
            '--ignore-scripts',
            '--',
            'plugin@npm:@fixture/plugin@^1',
          ]);
          expect(command.options.env).toEqual({ BUN_BE_BUN: '1' });
          expect(command.options.extendEnv).toBe(true);
          const directory = command.options.cwd;
          directories.push(directory);
          yield* fs.makeDirectory(`${directory}/node_modules/plugin`, { recursive: true });
          yield* fs.makeDirectory(`${directory}/node_modules/helper`, { recursive: true });
          yield* fs.writeFileString(
            `${directory}/node_modules/plugin/package.json`,
            '{"name":"@fixture/plugin","exports":{"./index":"./entry.mjs"}}'
          );
          yield* fs.writeFileString(
            `${directory}/node_modules/plugin/entry.mjs`,
            'export { default } from "helper"; export const marker = "preserved";'
          );
          yield* fs.writeFileString(
            `${directory}/node_modules/helper/index.js`,
            'module.exports = { name: "not a storage plugin" };'
          );

          return ChildProcessSpawner.ExitCode(0);
        }),
      });

      yield* Effect.gen(function* () {
        const modules = yield* PluginModuleMap;
        const pluginId = NpmPluginId.make('npm:@fixture/plugin@^1');

        const [first, second] = yield* Effect.all([modules.get(pluginId), modules.get(pluginId)], {
          concurrency: 'unbounded',
        });

        for (const module of [first, second, yield* modules.get(pluginId).pipe(Effect.scoped)]) {
          expect(module).toMatchObject({
            default: { name: 'not a storage plugin' },
            marker: 'preserved',
          });
        }

        expect(directories).toHaveLength(1);

        for (const directory of directories) {
          const existsResult = yield* fs.exists(directory);
          expect(existsResult).toBe(true);
        }
      }).pipe(Effect.provide(PluginModuleMap.layerNoDeps.pipe(Layer.provide(spawnerLayer))));

      for (const directory of directories) {
        const existsResult2 = yield* fs.exists(directory);
        expect(existsResult2).toBe(false);
      }
    },
    Effect.provide([BunFileSystem.layer, BunModuleResolverLayer])
  )
);

it.effect(
  'does not restore captured host services during an isolated module lookup',
  Effect.fnUntraced(
    function* () {
      const modules = yield* PluginModuleMap.make.pipe(
        Effect.provideService(PrivateService, 'host-private'),
        Effect.provide(
          Layer.mock(ChildProcessSpawner.ChildProcessSpawner, {
            exitCode: Effect.fnUntraced(function* () {
              const serviceOptionResult = yield* Effect.serviceOption(PrivateService);
              expect(serviceOptionResult).toEqual(Option.none());

              return ChildProcessSpawner.ExitCode(1);
            }),
          })
        )
      );

      const exit = yield* modules
        .get(NpmPluginId.make('npm:fixture'))
        .pipe(Effect.setContext(Context.empty()), Effect.exit);

      expect(exit).toEqual(
        Exit.fail(PluginLoadError.make({ message: 'Failed to install or load plugin' }))
      );
    },
    Effect.scoped,
    Effect.provide([BunFileSystem.layer, BunModuleResolverLayer])
  )
);

it.effect(
  'cleans up failed npm installs before retrying with client-safe errors',
  Effect.fnUntraced(
    function* () {
      const fs = yield* FileSystem.FileSystem;
      const directories: Array<string> = [];
      let attempts = 0;

      const modules = yield* PluginModuleMap.make.pipe(
        Effect.provide(
          Layer.mock(ChildProcessSpawner.ChildProcessSpawner, {
            exitCode: Effect.fnUntraced(function* (
              command: Parameters<ChildProcessSpawner.ChildProcessSpawner['Service']['exitCode']>[0]
            ) {
              if (
                !Predicate.isTagged(command, 'StandardCommand') ||
                command.options.cwd === void 0
              ) {
                return yield* Effect.die('Expected an installation directory');
              }

              directories.push(command.options.cwd);
              yield* fs.writeFileString(`${command.options.cwd}/partial-install`, 'incomplete');
              attempts += 1;

              if (attempts <= 2) {
                return ChildProcessSpawner.ExitCode(1);
              }

              const directory = command.options.cwd;
              yield* fs.makeDirectory(`${directory}/node_modules/plugin`, { recursive: true });
              yield* fs.writeFileString(
                `${directory}/node_modules/plugin/package.json`,
                '{"name":"fixture","exports":{"./index":"./entry.mjs"}}'
              );
              yield* fs.writeFileString(
                `${directory}/node_modules/plugin/entry.mjs`,
                'export const ready = true;'
              );

              return ChildProcessSpawner.ExitCode(0);
            }),
          })
        )
      );

      for (let attempt = 0; attempt < 2; attempt += 1) {
        const exit = yield* modules.get(NpmPluginId.make('npm:fixture')).pipe(Effect.exit);
        expect(exit).toEqual(
          Exit.fail(PluginLoadError.make({ message: 'Failed to install or load plugin' }))
        );

        for (const directory of directories) {
          const existsResult = yield* fs.exists(directory);
          expect(existsResult).toBe(false);
        }
      }

      const makeResultValue = yield* modules.get(NpmPluginId.make('npm:fixture'));
      expect(makeResultValue).toMatchObject({ ready: true });
      const existsResult2 = yield* fs.exists(directories.at(-1) ?? '');
      expect(existsResult2).toBe(true);
    },
    Effect.scoped,
    Effect.provide([BunFileSystem.layer, BunModuleResolverLayer])
  )
);

it.effect(
  'uses the injected resolver in isolation and retries its failures without exposing details',
  Effect.fnUntraced(
    function* () {
      const fs = yield* FileSystem.FileSystem;
      const directories: Array<string> = [];
      let resolutions = 0;

      const modules = yield* PluginModuleMap.make.pipe(
        Effect.provideService(PrivateService, 'host-private'),
        Effect.provideService(ModuleResolver, {
          resolve: Effect.fnUntraced(function* (
            request: Parameters<ModuleResolver['Service']['resolve']>[0]
          ) {
            resolutions += 1;
            expect(request).toEqual({
              specifier: 'plugin/index',
              directory: directories.at(-1),
            });
            const serviceOptionResult = yield* Effect.serviceOption(PrivateService);
            expect(serviceOptionResult).toEqual(Option.none());

            if (resolutions === 1) {
              return yield* ModuleResolutionError.make({
                ...request,
                cause: new Error('Private resolver details'),
              });
            }

            return `${request.directory}/custom-entry.mjs`;
          }),
        }),
        Effect.provide(
          Layer.mock(ChildProcessSpawner.ChildProcessSpawner, {
            exitCode: Effect.fnUntraced(function* (
              command: Parameters<ChildProcessSpawner.ChildProcessSpawner['Service']['exitCode']>[0]
            ) {
              if (
                !Predicate.isTagged(command, 'StandardCommand') ||
                command.options.cwd === void 0
              ) {
                return yield* Effect.die('Expected an installation directory');
              }

              const directory = command.options.cwd;
              directories.push(directory);
              yield* fs.writeFileString(
                `${directory}/custom-entry.mjs`,
                'export const ready = true;'
              );

              return ChildProcessSpawner.ExitCode(0);
            }),
          })
        )
      );

      const pluginId = NpmPluginId.make('npm:fixture');
      const pluginValueExit = yield* modules.get(pluginId).pipe(Effect.exit);
      expect(pluginValueExit).toEqual(
        Exit.fail(PluginLoadError.make({ message: 'Failed to install or load plugin' }))
      );

      for (const directory of directories) {
        const existsResult = yield* fs.exists(directory);
        expect(existsResult).toBe(false);
      }

      const module = yield* modules.get(pluginId);
      expect(module).toMatchObject({ ready: true });
      const pluginValue = yield* modules.get(pluginId);
      expect(pluginValue).toMatchObject({ ready: true });
      expect(directories).toHaveLength(2);
    },
    Effect.scoped,
    Effect.provide(BunFileSystem.layer)
  )
);

it.effect.each(['resolution', 'import'] as const)(
  'cleans up repeated %s failures before retrying with client-safe errors',
  Effect.fnUntraced(
    function* (failure) {
      const fs = yield* FileSystem.FileSystem;
      const directories: Array<string> = [];
      let attempts = 0;

      const modules = yield* PluginModuleMap.make.pipe(
        Effect.provide(
          Layer.mock(ChildProcessSpawner.ChildProcessSpawner, {
            exitCode: Effect.fnUntraced(function* (
              command: Parameters<ChildProcessSpawner.ChildProcessSpawner['Service']['exitCode']>[0]
            ) {
              if (
                !Predicate.isTagged(command, 'StandardCommand') ||
                command.options.cwd === void 0
              ) {
                return yield* Effect.die('Expected an installation directory');
              }

              directories.push(command.options.cwd);
              attempts += 1;

              if (failure === 'import' || attempts > 2) {
                const directory = `${command.options.cwd}/node_modules/plugin`;
                yield* fs.makeDirectory(directory, { recursive: true });
                yield* fs.writeFileString(
                  `${directory}/package.json`,
                  '{"name":"fixture","exports":{"./index":"./entry.mjs"}}'
                );
                yield* fs.writeFileString(
                  `${directory}/entry.mjs`,
                  attempts <= 2
                    ? 'throw new Error("private import details");'
                    : 'export const ready = true;'
                );
              }

              return ChildProcessSpawner.ExitCode(0);
            }),
          })
        )
      );

      const pluginId = NpmPluginId.make('npm:fixture');

      for (let attempt = 0; attempt < 2; attempt += 1) {
        const exit = yield* modules.get(pluginId).pipe(Effect.exit);
        expect(exit).toEqual(
          Exit.fail(PluginLoadError.make({ message: 'Failed to install or load plugin' }))
        );

        for (const directory of directories) {
          const existsResult = yield* fs.exists(directory);
          expect(existsResult).toBe(false);
        }
      }

      const module = yield* modules.get(pluginId);
      expect(module).toMatchObject({ ready: true });
      const pluginValue = yield* modules.get(pluginId);
      expect(pluginValue).toMatchObject({ ready: true });
      expect(directories).toHaveLength(3);

      for (const [index, directory] of directories.entries()) {
        const existsResult2 = yield* fs.exists(directory);
        expect(existsResult2).toBe(index === 2);
      }
    },
    Effect.scoped,
    Effect.provide([BunFileSystem.layer, BunModuleResolverLayer])
  )
);
