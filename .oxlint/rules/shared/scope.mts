import type { ESTree, Scope, SourceCode, Variable } from '@oxlint/plugins';
import { Array, Option } from 'effect';

type IdentifierNode = ESTree.Node & { readonly name: string };

/** Resolve an identifier to its binding by walking lexical scopes upward. */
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

/** The only definition of a variable, unless it is declared more than once. */
export const soleDefinition = ({ defs }: Variable) =>
  defs.length === 1 ? Array.head(defs) : Option.none();

export const variableDeclarator = (variable: Variable) => {
  const definition = Option.getOrNull(soleDefinition(variable));

  return definition?.node.type === 'VariableDeclarator' ? definition.node : null;
};

/** The initializer of the single `const` binding an identifier resolves to, or null. */
export const constInitializer = (sourceCode: SourceCode, identifier: IdentifierNode) => {
  const variable = resolveVariable(sourceCode, identifier);
  const declarator = variable === null ? null : variableDeclarator(variable);

  // A destructured name holds one part of the initializer, not all of it.
  return declarator?.id.type === 'Identifier' &&
    declarator.parent.type === 'VariableDeclaration' &&
    declarator.parent.kind === 'const'
    ? declarator.init
    : null;
};
