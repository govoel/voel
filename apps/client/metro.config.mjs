/// <reference types="bun-types" />

import { withRozenite } from '@rozenite/metro';
import { Effect } from 'effect';
import { getDefaultConfig } from 'expo/metro-config';

import { Env } from './env.mts';

// oxlint-disable-next-line effecttsgo/strict-effect-provide -- this config module is an application entry point
const env = Env.pipe(Effect.service, Effect.provide(Env.layer), Effect.runSync);

const config = withRozenite(getDefaultConfig(import.meta.dirname), {
  enabled: env.rozeniteEnabled,
  include: ['@repo/effect-atom-devtools-rozenite'],
});

export default config;
