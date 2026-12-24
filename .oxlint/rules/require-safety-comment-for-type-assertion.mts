import { defineRule } from '@oxlint/plugins';
import type { ESTree, SourceCode } from '@oxlint/plugins';
import { Array } from 'effect';

type TypeAssertion = ESTree.TSAsExpression | ESTree.TSTypeAssertion;

const safetyComment = /(?:^|[^\p{L}\p{N}_])SAFETY\s*:\s*\S/u;

/** Statements and members that a justification can sit above. The search stops at the first one. */
const commentOwners = new Set([
  'ExpressionStatement',
  'PropertyDefinition',
  'ReturnStatement',
  'ThrowStatement',
  'VariableDeclaration',
]);

const isConstAssertion = ({ typeAnnotation }: TypeAssertion) =>
  typeAnnotation.type === 'TSTypeReference' &&
  typeAnnotation.typeName.type === 'Identifier' &&
  typeAnnotation.typeName.name === 'const';

const hasSafetyComment = (sourceCode: SourceCode, assertion: TypeAssertion) => {
  const isJustifiedAt = (node: ESTree.Node) =>
    Array.some(
      sourceCode.getCommentsBefore(node),
      (comment) => comment.end <= assertion.start && safetyComment.test(comment.value)
    );

  let current: ESTree.Node = assertion;

  while (!commentOwners.has(current.type)) {
    if (isJustifiedAt(current)) {
      return true;
    }

    if (current.parent.type === 'Program') {
      return false;
    }

    current = current.parent;
  }

  return (
    isJustifiedAt(current) ||
    (current.parent.type === 'ExportNamedDeclaration' && isJustifiedAt(current.parent))
  );
};

export const requireSafetyCommentForTypeAssertionRule = defineRule({
  meta: {
    type: 'problem',
    docs: {
      description:
        'Require a nearby SAFETY comment for every TypeScript type assertion except const assertions.',
    },
    messages: {
      missingSafetyComment:
        'This type assertion has no `SAFETY:` justification. State the checked invariant immediately before the assertion or its containing statement.',
    },
  },
  createOnce: (context) => {
    const checkAssertion = (node: TypeAssertion) => {
      if (!isConstAssertion(node) && !hasSafetyComment(context.sourceCode, node)) {
        context.report({ node, messageId: 'missingSafetyComment' });
      }
    };

    return { TSAsExpression: checkAssertion, TSTypeAssertion: checkAssertion };
  },
});
