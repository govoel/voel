import { eslintCompatPlugin } from '@oxlint/plugins';

import { deterministicIdentifiersRule } from './rules/deterministic-identifiers.mts';
import { noContextServiceClassMakeRule } from './rules/no-context-service-class-make.mts';
import { noContextServiceSecondTypeArgumentRule } from './rules/no-context-service-second-type-argument.mts';
import { noEffectNamespaceImportRule } from './rules/no-effect-namespace-import.mts';
import { noKnownValueWideningRule } from './rules/no-known-value-widening.mts';
import { noManualEffectErrorTagRule } from './rules/no-manual-effect-error-tag.mts';
import { noManualTagComparisonRule } from './rules/no-manual-tag-comparison.mts';
import { noManualTaggedConstructionRule } from './rules/no-manual-tagged-construction.mts';
import { noRuntimeTypeofRule } from './rules/no-runtime-typeof.mts';
import { noSchemaStructAssignmentRule } from './rules/no-schema-struct-assignment.mts';
import { noUnboundedRetryRule } from './rules/no-unbounded-retry.mts';
import { noUnsafeDictionaryTypeRule } from './rules/no-unsafe-dictionary-type.mts';
import { preferFnUntracedRule } from './rules/prefer-fn-untraced.mts';
import { requireExplicitModelFieldsRule } from './rules/require-explicit-model-fields.mts';
import { requireReadableSpacingRule } from './rules/require-readable-spacing.mts';
import { requireSafetyCommentForTypeAssertionRule } from './rules/require-safety-comment-for-type-assertion.mts';
import { schemaClassBrandRule } from './rules/schema-class-brand.mts';
import { throwInEffectGenRule } from './rules/throw-in-effect-gen.mts';

const plugin = eslintCompatPlugin({
  meta: { name: 'effect-conventions' },
  rules: {
    'deterministic-identifiers': deterministicIdentifiersRule,
    'no-context-service-class-make': noContextServiceClassMakeRule,
    'no-context-service-second-type-argument': noContextServiceSecondTypeArgumentRule,
    'no-effect-namespace-import': noEffectNamespaceImportRule,
    'no-known-value-widening': noKnownValueWideningRule,
    'no-manual-effect-error-tag': noManualEffectErrorTagRule,
    'no-manual-tag-comparison': noManualTagComparisonRule,
    'no-manual-tagged-construction': noManualTaggedConstructionRule,
    'no-runtime-typeof': noRuntimeTypeofRule,
    'no-schema-struct-assignment': noSchemaStructAssignmentRule,
    'no-unbounded-retry': noUnboundedRetryRule,
    'no-unsafe-dictionary-type': noUnsafeDictionaryTypeRule,
    'prefer-fn-untraced': preferFnUntracedRule,
    'require-explicit-model-fields': requireExplicitModelFieldsRule,
    'require-readable-spacing': requireReadableSpacingRule,
    'require-safety-comment-for-type-assertion': requireSafetyCommentForTypeAssertionRule,
    'schema-class-brand': schemaClassBrandRule,
    'throw-in-effect-gen': throwInEffectGenRule,
  },
});

export default plugin;
