import { RuleTester } from 'oxlint/plugins-dev';

import { noRuntimeTypeofRule } from './no-runtime-typeof.mts';

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: 'ts' } } });

const error = { messageId: 'runtimeTypeof' };

tester.run('no-runtime-typeof', noRuntimeTypeofRule, {
  valid: [
    'const isServer = typeof document === "undefined";',
    'const hasStorage = typeof localStorage !== "undefined";',
    'if (typeof globalThis.crypto === "undefined") throw new Error("no crypto");',
    'const missing = "undefined" === typeof process;',
    'const value = input;',
  ],
  invalid: [
    { code: 'if (typeof input === "string") use(input);', errors: [error] },
    { code: 'if (typeof input === undefined) use(input);', errors: [error] },
    {
      code: 'function isString(value: unknown): value is string { return typeof value === "string"; }',
      errors: [error],
    },
  ],
});
