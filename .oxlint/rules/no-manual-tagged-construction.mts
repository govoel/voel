import { defineRule } from '@oxlint/plugins';

import { unwrapNode } from './shared/ast.mts';
import { keyName } from './shared/effect-modules.mts';
import { isMatchPatternObject, isStringLiteral } from './shared/tagged-values.mts';

export const noManualTaggedConstructionRule = defineRule({
  meta: {
    type: 'problem',
    docs: {
      description:
        'Construct tagged values with their existing Effect constructor instead of writing `_tag` manually.',
    },
    messages: {
      manualConstruction:
        'Use the existing Schema tagged `.make`, tagged class/error constructor, or Data.taggedEnum variant constructor instead of writing a literal `_tag` object.',
    },
  },
  createOnce: (context) => ({
    ObjectExpression: (node) => {
      if (isMatchPatternObject(node)) {
        return;
      }

      for (const property of node.properties) {
        if (
          property.type === 'Property' &&
          (!property.computed || property.key.type === 'Literal') &&
          keyName(property.key) === '_tag' &&
          isStringLiteral(unwrapNode(property.value))
        ) {
          context.report({ node: property, messageId: 'manualConstruction' });
        }
      }
    },
  }),
});
