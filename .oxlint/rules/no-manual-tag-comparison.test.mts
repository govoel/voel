import { RuleTester } from 'oxlint/plugins-dev';

import { noManualTagComparisonRule } from './no-manual-tag-comparison.mts';

new RuleTester().run('no-manual-tag-comparison', noManualTagComparisonRule, {
  valid: [
    'Predicate.isTagged("Ready")(value);',
    'Match.value(value).pipe(Match.tag("Ready", handleReady));',
    'if (value.status === "Ready") handleReady(value);',
    'Effect.catch((error) => error._tag === "NotFound" ? recover : fail);',
  ],
  invalid: [
    {
      code: 'event?._tag === "Loaded";',
      errors: [{ messageId: 'manualComparison' }],
    },
    {
      code: 'switch (event?._tag) { case "Loaded": load(event); }',
      errors: [{ messageId: 'manualSwitch' }],
    },
    {
      code: 'value._tag === "Ready";',
      errors: [{ messageId: 'manualComparison' }],
    },
    {
      code: '"Ready" !== value["_tag"];',
      errors: [{ messageId: 'manualComparison' }],
    },
    {
      code: 'switch (value._tag) { case "Ready": handleReady(value); }',
      errors: [{ messageId: 'manualSwitch' }],
    },
  ],
});
