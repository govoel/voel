import { defineRule } from '@oxlint/plugins';
import type { ESTree } from '@oxlint/plugins';

const equalityOperators = new Set(['==', '===', '!=', '!==']);

/** Whether `typeof` only checks that a global exists: `typeof window === 'undefined'`. */
const isExistenceProbe = (node: ESTree.UnaryExpression) => {
  const { parent } = node;

  if (parent.type !== 'BinaryExpression' || !equalityOperators.has(parent.operator)) {
    return false;
  }

  const other = parent.left === node ? parent.right : parent.left;

  return other.type === 'Literal' && other.value === 'undefined';
};

export const noRuntimeTypeofRule = defineRule({
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow runtime `typeof` checks.',
    },
    messages: {
      runtimeTypeof:
        'Decode external values with Schema at their I/O boundary, or narrow with a Predicate helper such as Predicate.isString, instead of `typeof`.',
    },
  },
  createOnce: (context) => ({
    UnaryExpression: (node) => {
      if (node.operator === 'typeof' && !isExistenceProbe(node)) {
        context.report({ node, messageId: 'runtimeTypeof' });
      }
    },
  }),
});
