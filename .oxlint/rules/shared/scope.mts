import type { ESTree, Scope, SourceCode, Variable } from '@oxlint/plugins';
import { Array, Option } from 'effect';

type IdentifierNode = ESTree.Node & { readonly name: string };

export const resolveVariable = (sourceCode: SourceCode, identifier: IdentifierNode) => {
  let scope: Scope | null = sourceCode.getScope(identifier);

  while (scope !== null) {
    const variable = scope.set.get(identifier.name);

    if (variable !== void 0) {
      return variable;
    }

    scope = scope.upper;
  }

  return null;
};

export const soleDefinition = ({ defs }: Variable) =>
  defs.length === 1 ? Array.head(defs) : Option.none();

export const variableDeclarator = (variable: Variable) => {
  const definition = Option.getOrNull(soleDefinition(variable));

  return definition?.node.type === 'VariableDeclarator' ? definition.node : null;
};

export const constInitializer = (sourceCode: SourceCode, identifier: IdentifierNode) => {
  const variable = resolveVariable(sourceCode, identifier);
  const declarator = variable === null ? null : variableDeclarator(variable);

  return declarator?.id.type === 'Identifier' &&
    declarator.parent.type === 'VariableDeclaration' &&
    declarator.parent.kind === 'const'
    ? declarator.init
    : null;
};
