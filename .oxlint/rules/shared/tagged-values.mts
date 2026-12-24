import type { ESTree } from '@oxlint/plugins';
import { Array, Predicate } from 'effect';

import { unwrapNode } from './ast.mts';

const equalityOperators = new Set(['==', '===', '!=', '!==']);

const broadEffectCatchMethods = new Set(['catch', 'catchAll', 'catchIf']);

export const isStringLiteral = (node: ESTree.Node): node is ESTree.StringLiteral =>
  node.type === 'Literal' && Predicate.isString(node.value);

const isMemberNamed = (node: ESTree.Node, name: string): node is ESTree.MemberExpression => {
  if (node.type !== 'MemberExpression') {
    return false;
  }

  return node.computed
    ? isStringLiteral(node.property) && node.property.value === name
    : node.property.type === 'Identifier' && node.property.name === name;
};

export const isTagMember = (node: ESTree.Node): node is ESTree.MemberExpression =>
  isMemberNamed(node, '_tag');

export const isReasonTagMember = (node: ESTree.MemberExpression) =>
  isMemberNamed(node.object, 'reason');

export const tagMemberFromComparison = (node: ESTree.BinaryExpression) => {
  if (!equalityOperators.has(node.operator)) {
    return null;
  }

  const [left, right] = [unwrapNode(node.left), unwrapNode(node.right)];

  if (isTagMember(left) && isStringLiteral(right)) {
    return left;
  }

  return isTagMember(right) && isStringLiteral(left) ? right : null;
};

/** Whether `node` is an argument of a call to one of the module's methods, such as `Match.when(node)`. */
const isArgumentOf = ({
  node,
  module,
  methods,
}: {
  readonly node: ESTree.Node;
  readonly module: string;
  readonly methods: ReadonlySet<string>;
}) => {
  const call = node.parent;

  return (
    call?.type === 'CallExpression' &&
    Array.some(call.arguments, (argument) => argument === node) &&
    call.callee.type === 'MemberExpression' &&
    call.callee.object.type === 'Identifier' &&
    call.callee.object.name === module &&
    !call.callee.computed &&
    call.callee.property.type === 'Identifier' &&
    methods.has(call.callee.property.name)
  );
};

export const isInsideBroadEffectHandler = (node: ESTree.Node) => {
  let current = node.parent;

  while (current !== null) {
    if (current.type === 'ArrowFunctionExpression' || current.type === 'FunctionExpression') {
      return isArgumentOf({ node: current, module: 'Effect', methods: broadEffectCatchMethods });
    }

    current = current.parent;
  }

  return false;
};

const matchPatternMethods = new Set(['not', 'when', 'whenAnd', 'whenOr']);

/** Whether an object is a `Match` pattern or nested inside one. */
export const isMatchPatternObject = (node: ESTree.ObjectExpression) => {
  let pattern: Exclude<ESTree.Node, ESTree.Program> = node;

  while (pattern.parent.type === 'Property' || pattern.parent.type === 'ObjectExpression') {
    pattern = pattern.parent;
  }

  return isArgumentOf({ node: pattern, module: 'Match', methods: matchPatternMethods });
};
