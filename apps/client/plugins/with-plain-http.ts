import { NodeFileSystem, NodePath } from '@effect/platform-node-shared';
import { Effect, FileSystem, Path } from 'effect';
import {
  AndroidConfig,
  withAndroidManifest,
  withDangerousMod,
  withInfoPlist,
} from 'expo/config-plugins';
import type { ConfigPlugin } from 'expo/config-plugins';

const networkSecurityConfig = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="true">
    <trust-anchors>
      <certificates src="system" />
      <certificates src="user" />
    </trust-anchors>
  </base-config>
</network-security-config>
`;

const writeNetworkSecurityConfig = Effect.fnUntraced(function* (platformProjectRoot: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const resources = path.join(platformProjectRoot, 'app/src/main/res/xml');

  yield* fs.makeDirectory(resources, { recursive: true });
  yield* fs.writeFileString(
    path.join(resources, 'network_security_config.xml'),
    networkSecurityConfig
  );
});

const withNetworkSecurityConfig = ((config) =>
  withDangerousMod(
    withAndroidManifest(config, (mod) => {
      AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults).$[
        'android:networkSecurityConfig'
      ] = '@xml/network_security_config';

      return mod;
    }),
    [
      'android',
      async (mod) => {
        await writeNetworkSecurityConfig(mod.modRequest.platformProjectRoot).pipe(
          Effect.provide([NodeFileSystem.layer, NodePath.layer]),
          Effect.runPromise
        );

        return mod;
      },
    ]
  )) satisfies ConfigPlugin;

const withAppTransportSecurity = ((config) =>
  withInfoPlist(config, (mod) => {
    // iOS ignores NSAllowsArbitraryLoads beside the template's NSAllowsLocalNetworking.
    mod.modResults['NSAppTransportSecurity'] = { NSAllowsArbitraryLoads: true };

    return mod;
  })) satisfies ConfigPlugin;

const withPlainHttp = ((config) =>
  withAppTransportSecurity(withNetworkSecurityConfig(config))) satisfies ConfigPlugin;

export default withPlainHttp;
