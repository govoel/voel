import { defineRule } from '@oxlint/plugins';
import type { ESTree, SourceCode } from '@oxlint/plugins';
import { Array, Option } from 'effect';

import { isFunction, unwrapNode } from './shared/ast.mts';

type Statement = ESTree.Directive | ESTree.Statement | ESTree.SwitchCase;

const declarations = new Set([
  'ClassDeclaration',
  'FunctionDeclaration',
  'TSInterfaceDeclaration',
  'TSTypeAliasDeclaration',
]);

const controlFlow = new Set([
  'DoWhileStatement',
  'ForInStatement',
  'ForOfStatement',
  'ForStatement',
  'IfStatement',
  'ReturnStatement',
  'SwitchStatement',
  'TryStatement',
  'WhileStatement',
]);

const unwrapLabel = (statement: Statement): Statement =>
  statement.type === 'LabeledStatement' ? unwrapLabel(statement.body) : statement;

const isMultiline = ({ loc }: Statement) => loc.start.line !== loc.end.line;

/** Declarations and multi-line bindings are set apart on both sides. */
const standsAlone = (statement: Statement) =>
  declarations.has(statement.type) ||
  (statement.type === 'VariableDeclaration' && isMultiline(statement));

const isImmediatelyInvokedFunction = (statement: Statement) => {
  if (statement.type !== 'ExpressionStatement') {
    return false;
  }

  const expression = unwrapNode(statement.expression);
  const call = expression.type === 'UnaryExpression' ? unwrapNode(expression.argument) : expression;

  return call.type === 'CallExpression' && isFunction(unwrapNode(call.callee));
};

/** Whether a statement ends with the closing brace of a block, such as `if (ok) {}` or `const f = () => {}`. */
const endsWithBlock = (statement: Statement, sourceCode: SourceCode) => {
  if (
    isImmediatelyInvokedFunction(statement) ||
    (statement.type === 'DoWhileStatement' && statement.body.type === 'BlockStatement')
  ) {
    return true;
  }

  const lastToken = sourceCode.getLastToken(statement, ({ value }) => value !== ';');

  if (lastToken?.value !== '}') {
    return false;
  }

  const owner = sourceCode.getNodeByRangeIndex(lastToken.start);

  return owner?.type === 'BlockStatement' || owner?.type === 'SwitchStatement';
};

const declarationOf = (statement: Statement) =>
  statement.type === 'ExportNamedDeclaration' && statement.declaration !== null
    ? statement.declaration
    : statement;

const isOverloadPair = (previous: Statement, next: Statement) => {
  const nextType = declarationOf(next).type;

  return (
    declarationOf(previous).type === 'TSDeclareFunction' &&
    (nextType === 'TSDeclareFunction' || nextType === 'FunctionDeclaration')
  );
};

const needsBlankLine = ({
  previous,
  next,
  sourceCode,
}: {
  readonly previous: Statement;
  readonly next: Statement;
  readonly sourceCode: SourceCode;
}) => {
  if (
    isOverloadPair(previous, next) ||
    (previous.type === 'ImportDeclaration' && next.type === 'ImportDeclaration')
  ) {
    return false;
  }

  const [before, after] = [unwrapLabel(previous), unwrapLabel(next)];

  return (
    next.parent.type === 'Program' ||
    standsAlone(before) ||
    standsAlone(after) ||
    controlFlow.has(after.type) ||
    endsWithBlock(before, sourceCode)
  );
};

export const requireReadableSpacingRule = defineRule({
  meta: {
    type: 'layout',
    docs: {
      description: 'Require blank lines between declarations and logical statement groups.',
    },
    fixable: 'whitespace',
    messages: {
      expectedBlankLine: 'Expected blank line before this statement.',
    },
  },
  createOnce: (context) => {
    const checkPair = (previous: Statement, next: Statement) => {
      const { sourceCode } = context;
      const between = sourceCode.getTokensBetween(previous, next, { includeComments: true });
      const pieces = [previous, ...between, next];

      if (
        Array.some(
          Array.zip(pieces, Array.drop(pieces, 1)),
          ([before, after]) => after.loc.start.line - before.loc.end.line >= 2
        ) ||
        !needsBlankLine({ previous, next, sourceCode })
      ) {
        return;
      }

      // Comments that trail the previous statement stay on its line.
      const { line } = previous.loc.end;
      const trailing = Array.takeWhile(between, ({ loc }) => loc.start.line === line);
      const last = Option.getOrElse(Array.last(trailing), () => previous);
      const following = pieces[trailing.length + 1] ?? next;

      context.report({
        node: next,
        messageId: 'expectedBlankLine',
        fix: (fixer) =>
          fixer.insertTextAfter(
            last,
            last.loc.end.line === following.loc.start.line ? '\n\n' : '\n'
          ),
      });
    };

    const checkStatements = (statements: ReadonlyArray<Statement>) => {
      for (const [previous, next] of Array.zip(statements, Array.drop(statements, 1))) {
        checkPair(previous, next);
      }
    };

    return {
      Program: ({ body }) => {
        checkStatements(body);
      },
      BlockStatement: ({ body }) => {
        checkStatements(body);
      },
      StaticBlock: ({ body }) => {
        checkStatements(body);
      },
      TSModuleBlock: ({ body }) => {
        checkStatements(body);
      },
      SwitchStatement: ({ cases }) => {
        checkStatements(cases);
      },
      SwitchCase: ({ consequent }) => {
        checkStatements(consequent);
      },
    };
  },
});
