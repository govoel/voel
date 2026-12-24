import { defineRule } from '@oxlint/plugins';
import type { ESTree } from '@oxlint/plugins';
import { Array } from 'effect';

import { isFunction, isWrappedExpression, unwrapNode } from './shared/ast.mts';
import { collectEffectModuleNames, moduleCallName } from './shared/effect-modules.mts';
import type { EffectModuleNames } from './shared/effect-modules.mts';

type FunctionNode = ESTree.ArrowFunctionExpression | ESTree.Function;

const outermostWrapper = (node: ESTree.Node) => {
  let current = node;

  while (current.parent !== null && isWrappedExpression(current.parent)) {
    current = current.parent;
  }

  return current;
};

const isImmediatelyInvoked = (fn: FunctionNode) => {
  if (fn.async || fn.generator || fn.type === 'FunctionDeclaration') {
    return false;
  }

  const call = outermostWrapper(fn).parent;

  return call?.type === 'CallExpression' && unwrapNode(call.callee) === fn;
};

const isEffectGenerator = (fn: FunctionNode, names: EffectModuleNames) => {
  if (fn.type !== 'FunctionExpression' || !fn.generator) {
    return false;
  }

  const argument = outermostWrapper(fn);
  const call = argument.parent;

  if (
    call?.type !== 'CallExpression' ||
    !Array.some(call.arguments, (candidate) => candidate === argument)
  ) {
    return false;
  }

  const constructor = moduleCallName({ node: call, names, module: 'Effect' });

  if (constructor !== null) {
    return constructor === 'gen' || constructor === 'fn' || constructor === 'fnUntraced';
  }

  const curriedConstructor = moduleCallName({
    node: unwrapNode(call.callee),
    names,
    module: 'Effect',
  });

  return curriedConstructor === 'fn' || curriedConstructor === 'fnUntraced';
};

const throwsIntoEffectGenerator = (node: ESTree.ThrowStatement, names: EffectModuleNames) => {
  let child: ESTree.Node = node;
  let current: ESTree.Node | null = node.parent;

  while (current !== null) {
    if (
      current.type === 'StaticBlock' ||
      current.type === 'PropertyDefinition' ||
      (current.type === 'TryStatement' && current.block === child && current.handler !== null)
    ) {
      return false;
    }

    if (isFunction(current) && !isImmediatelyInvoked(current)) {
      return isEffectGenerator(current, names);
    }

    child = current;
    current = current.parent;
  }

  return false;
};

export const throwInEffectGenRule = defineRule({
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow `throw` in the generator body of `Effect.gen`, `Effect.fn`, or `Effect.fnUntraced`.',
    },
    messages: {
      throwInEffectGen:
        'This `throw` becomes a defect, not a typed failure. Use `return yield* MyTaggedError.make({...})` so `Effect.catchTag` can handle it.',
    },
  },
  create: (context) => {
    const names = collectEffectModuleNames(context.sourceCode.ast);

    return {
      ThrowStatement: (node) => {
        if (throwsIntoEffectGenerator(node, names)) {
          context.report({ node, messageId: 'throwInEffectGen' });
        }
      },
    };
  },
});
