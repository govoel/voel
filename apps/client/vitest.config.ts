import { NativeVitest } from '@effect/ui-native/node';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [NativeVitest.plugin()],
  test: { include: ['src/**/*.test.ts'] },
});
