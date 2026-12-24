import { RuleTester } from 'oxlint/plugins-dev';

import { noManualTaggedConstructionRule } from './no-manual-tagged-construction.mts';

new RuleTester({ languageOptions: { parserOptions: { lang: 'ts' } } }).run(
  'no-manual-tagged-construction',
  noManualTaggedConstructionRule,
  {
    valid: [
      'Match.when({ payload: { _tag: "Loaded" } }, handle);',
      'Match.whenOr({ _tag: "Loaded" }, { _tag: "Lost" }, handle);',
      'Match.when({ _tag: "Ready" }, handleReady);',
      'Match.not({ "_tag": "Pending" });',
      'Ready.make({ value });',
      'new NotFound({ id });',
      '({ _tag: tag, value });',
    ],
    invalid: [
      {
        code: 'Match.when({ _tag: "Loaded" }, () => ({ _tag: "Ready" }));',
        errors: [{ messageId: 'manualConstruction' }],
      },
      {
        code: 'const value = { _tag: "Ready" as const };',
        errors: [{ messageId: 'manualConstruction' }],
      },
      {
        code: 'const value = { _tag: "Ready", payload };',
        errors: [{ messageId: 'manualConstruction' }],
      },
      {
        code: 'const value = { ["_tag"]: "Ready" };',
        errors: [{ messageId: 'manualConstruction' }],
      },
    ],
  }
);
