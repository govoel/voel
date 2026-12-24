import { defineRule } from '@oxlint/plugins';
import type { ESTree, SourceCode, Variable } from '@oxlint/plugins';
import { Array, Option } from 'effect';

import { isFunction, unwrapExpression } from './shared/ast.mts';
import {
  createTypeEnvironment,
  unsafeDictionaryValue,
  wideningTarget,
} from './shared/dictionary-types.mts';
import type { TypeEnvironment } from './shared/dictionary-types.mts';
import { keyName } from './shared/effect-modules.mts';
import {
  containsUnknownType,
  parameterName,
  parameterType,
} from './shared/function-parameters.mts';
import {
  constInitializer,
  resolveVariable,
  soleDefinition,
  variableDeclarator,
} from './shared/scope.mts';

type FunctionNode = ESTree.ArrowFunctionExpression | ESTree.Function;

/** Expressions whose own syntax says what the value is. */
const knownExpressions = new Set([
  'ArrayExpression',
  'ArrowFunctionExpression',
  'ClassExpression',
  'FunctionExpression',
  'Literal',
  'NewExpression',
  'ObjectExpression',
  'TemplateLiteral',
  'UnaryExpression',
]);

const isKnownExpression = (
  sourceCode: SourceCode,
  expression: ESTree.Expression,
  visited: ReadonlySet<ESTree.Expression> = new Set()
): boolean => {
  const unwrapped = unwrapExpression(expression);

  if (unwrapped.type !== 'Identifier') {
    return knownExpressions.has(unwrapped.type);
  }

  const initializer = constInitializer(sourceCode, unwrapped);

  return (
    initializer !== null &&
    !visited.has(initializer) &&
    isKnownExpression(sourceCode, initializer, new Set([...visited, initializer]))
  );
};

/** The function a call runs, when it is declared in this file. */
const localFunction = (sourceCode: SourceCode, callee: ESTree.Expression) => {
  const unwrapped = unwrapExpression(callee);

  if (isFunction(unwrapped)) {
    return unwrapped;
  }

  const variable = unwrapped.type === 'Identifier' ? resolveVariable(sourceCode, unwrapped) : null;
  const definition = variable === null ? null : Option.getOrNull(soleDefinition(variable));

  if (definition === null || definition.type === 'Parameter') {
    return null;
  }

  const { node } = definition;

  const value =
    node.type === 'VariableDeclarator' && node.init !== null ? unwrapExpression(node.init) : node;

  return isFunction(value) ? value : null;
};

/** The type written on a variable or parameter, or null. */
const annotatedType = (variable: Variable) => {
  const definition = Option.getOrNull(soleDefinition(variable));

  if (definition?.type === 'Parameter' && isFunction(definition.node)) {
    return Option.match(
      Array.findFirst(
        definition.node.params,
        (parameter) => parameterName(parameter) === variable.name
      ),
      { onNone: () => null, onSome: parameterType }
    );
  }

  const id = variableDeclarator(variable)?.id;

  return id?.type === 'Identifier' ? (id.typeAnnotation?.typeAnnotation ?? null) : null;
};

/** Whether an argument already has a type that a `value is T` check would throw away. */
const isKnownArgument = ({
  argument,
  environment,
  sourceCode,
  visited = new Set(),
}: {
  readonly argument: ESTree.Expression;
  readonly environment: TypeEnvironment;
  readonly sourceCode: SourceCode;
  readonly visited?: ReadonlySet<ESTree.Expression>;
}): boolean => {
  const isInformative = (type: ESTree.TSType) => unsafeDictionaryValue(type, environment) === null;

  if (
    argument.type === 'ParenthesizedExpression' ||
    argument.type === 'TSNonNullExpression' ||
    argument.type === 'TSSatisfiesExpression'
  ) {
    return isKnownArgument({ argument: argument.expression, environment, sourceCode, visited });
  }

  if (argument.type === 'TSAsExpression' || argument.type === 'TSTypeAssertion') {
    return isInformative(argument.typeAnnotation);
  }

  if (argument.type === 'CallExpression') {
    const returnType = localFunction(sourceCode, argument.callee)?.returnType ?? null;

    return returnType !== null && isInformative(returnType.typeAnnotation);
  }

  if (argument.type !== 'Identifier') {
    return knownExpressions.has(argument.type);
  }

  const variable = resolveVariable(sourceCode, argument);
  const type = variable === null ? null : annotatedType(variable);

  if (type !== null) {
    return isInformative(type);
  }

  const initializer = constInitializer(sourceCode, argument);

  return (
    initializer !== null &&
    !visited.has(initializer) &&
    isKnownArgument({
      argument: initializer,
      environment,
      sourceCode,
      visited: new Set([...visited, initializer]),
    })
  );
};

const enclosingFunction = (node: ESTree.Node) => {
  let current = node.parent;

  while (current !== null && !isFunction(current)) {
    current = current.parent;
  }

  return current;
};

const functionName = (sourceCode: SourceCode, owner: FunctionNode) => {
  const { id, parent } = owner;

  if (id !== null) {
    return id.name;
  }

  if (parent.type === 'VariableDeclarator' && parent.id.type === 'Identifier') {
    return parent.id.name;
  }

  return parent.type === 'MethodDefinition'
    ? (keyName(parent.key) ?? sourceCode.getText(parent.key))
    : 'anonymous function';
};

const isEmptyObject = (expression: ESTree.Expression) => {
  const unwrapped = unwrapExpression(expression);

  return unwrapped.type === 'ObjectExpression' && unwrapped.properties.length === 0;
};

export const noKnownValueWideningRule = defineRule({
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow giving a known value a broad or anonymous type that discards what is known about it.',
    },
    messages: {
      widening:
        'The explicit {{target}} type on {{subject}} discards known type evidence. Keep inference, validate with `satisfies`, or use a named owner contract.',
    },
  },
  create: (context) => {
    const { sourceCode } = context;
    const environment = createTypeEnvironment(sourceCode);

    const checkFlow = ({
      value,
      type,
      subject,
    }: {
      readonly value: ESTree.Expression | null;
      readonly type: ESTree.TSType | null | undefined;
      readonly subject: string;
    }) => {
      if (value === null || type === null || type === void 0) {
        return;
      }

      const target = wideningTarget(type, environment);

      // An empty dictionary is usually filled in later.
      const isAccumulator =
        (target === 'open dictionary' || target === 'generic container') && isEmptyObject(value);

      if (target !== null && !isAccumulator && isKnownExpression(sourceCode, value)) {
        context.report({ node: value, messageId: 'widening', data: { subject, target } });
      }
    };

    const checkProperty = (node: ESTree.AccessorProperty | ESTree.PropertyDefinition) => {
      checkFlow({
        value: node.value,
        type: node.typeAnnotation?.typeAnnotation,
        subject: `property \`${keyName(node.key) ?? sourceCode.getText(node.key)}\``,
      });
    };

    const checkAssertion = (node: ESTree.TSAsExpression | ESTree.TSTypeAssertion) => {
      // The outer assertion of a chain decides the final type.
      if (node.parent.type !== 'TSAsExpression' && node.parent.type !== 'TSTypeAssertion') {
        checkFlow({ value: node.expression, type: node.typeAnnotation, subject: 'assertion' });
      }
    };

    return {
      AccessorProperty: checkProperty,
      PropertyDefinition: checkProperty,
      TSAsExpression: checkAssertion,
      TSTypeAssertion: checkAssertion,
      VariableDeclarator: ({ id, init }) => {
        if (id.type === 'Identifier') {
          checkFlow({
            value: init,
            type: id.typeAnnotation?.typeAnnotation,
            subject: `binding \`${id.name}\``,
          });
        }
      },
      AssignmentExpression: ({ left, operator, right }) => {
        const variable =
          operator === '=' && left.type === 'Identifier' ? resolveVariable(sourceCode, left) : null;

        const id = variable === null ? null : variableDeclarator(variable)?.id;

        if (id?.type === 'Identifier') {
          checkFlow({
            value: right,
            type: id.typeAnnotation?.typeAnnotation,
            subject: `binding \`${id.name}\``,
          });
        }
      },
      ReturnStatement: (node) => {
        const owner = enclosingFunction(node);

        if (owner !== null) {
          checkFlow({
            value: node.argument,
            type: owner.returnType?.typeAnnotation,
            subject: `return value of \`${functionName(sourceCode, owner)}\``,
          });
        }
      },
      ArrowFunctionExpression: (node) => {
        if (node.body.type !== 'BlockStatement') {
          checkFlow({
            value: node.body,
            type: node.returnType?.typeAnnotation,
            subject: `return value of \`${functionName(sourceCode, node)}\``,
          });
        }
      },
      // Passing a known value to a local `(value: unknown) => value is T` check also widens it.
      CallExpression: (node) => {
        const owner = localFunction(sourceCode, node.callee);
        const predicate = owner?.returnType?.typeAnnotation;

        if (
          owner === null ||
          predicate?.type !== 'TSTypePredicate' ||
          predicate.parameterName.type !== 'Identifier'
        ) {
          return;
        }

        const { name } = predicate.parameterName;

        for (const [parameter, argument] of Array.zip(owner.params, node.arguments)) {
          const type = parameterName(parameter) === name ? parameterType(parameter) : null;

          if (
            type !== null &&
            containsUnknownType(type) &&
            argument.type !== 'SpreadElement' &&
            isKnownArgument({ argument, environment, sourceCode })
          ) {
            context.report({
              node: argument,
              messageId: 'widening',
              data: {
                subject: `argument for parameter \`${name}\` of \`${functionName(sourceCode, owner)}\``,
                target: 'unknown',
              },
            });
          }
        }
      },
    };
  },
});
