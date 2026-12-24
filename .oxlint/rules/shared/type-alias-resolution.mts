import type { ESTree, SourceCode } from '@oxlint/plugins';
import { Array } from 'effect';

import { childNodes } from './ast.mts';
import { isEffectBarrel } from './effect-modules.mts';
import { lexicalTypeParameterNames } from './lexical-type-parameters.mts';

interface TypeBinding {
  /** Null for a class, enum, import, or interface, which hides an alias but cannot be expanded. */
  readonly alias: ESTree.TSTypeAliasDeclaration | null;
  readonly name: string;
  readonly scope: ESTree.Node;
}

export interface TypeAliasEnvironment {
  readonly bindings: ReadonlyArray<TypeBinding>;
  readonly visitorKeys: SourceCode['visitorKeys'];
}

const environmentsByProgram = new WeakMap<ESTree.Program, TypeAliasEnvironment>();

const typeScopes = new Set([
  'BlockStatement',
  'Program',
  'StaticBlock',
  'SwitchStatement',
  'TSModuleBlock',
]);

const enclosingTypeScope = (node: ESTree.Node) => {
  let current = node.parent;

  while (current !== null && !typeScopes.has(current.type)) {
    current = current.parent;
  }

  return current ?? node;
};

const declaredTypeName = (node: ESTree.Node) => {
  if (
    node.type === 'ClassDeclaration' ||
    node.type === 'ClassExpression' ||
    node.type === 'TSEnumDeclaration' ||
    node.type === 'TSInterfaceDeclaration' ||
    node.type === 'TSTypeAliasDeclaration'
  ) {
    return node.id?.name ?? null;
  }

  // Effect's barrels export modules, so importing its `Record` does not hide the built-in type.
  if (
    node.type === 'ImportSpecifier' &&
    node.parent.type === 'ImportDeclaration' &&
    isEffectBarrel(node.parent.source.value)
  ) {
    return null;
  }

  return node.type === 'ImportDefaultSpecifier' ||
    node.type === 'ImportNamespaceSpecifier' ||
    node.type === 'ImportSpecifier'
    ? node.local.name
    : null;
};

const collectTypeBindings = (
  node: ESTree.Node,
  visitorKeys: SourceCode['visitorKeys']
): ReadonlyArray<TypeBinding> => {
  const name = declaredTypeName(node);

  const nested = Array.flatMap(childNodes({ node, visitorKeys }), (child) =>
    collectTypeBindings(child, visitorKeys)
  );

  return name === null
    ? nested
    : [
        {
          alias: node.type === 'TSTypeAliasDeclaration' ? node : null,
          name,
          scope: enclosingTypeScope(node),
        },
        ...nested,
      ];
};

/** Collect every type alias in a program, and the other type names that can hide one. */
export const createTypeAliasEnvironment = ({
  ast,
  visitorKeys,
}: Pick<SourceCode, 'ast' | 'visitorKeys'>) => {
  const environment = environmentsByProgram.get(ast) ?? {
    bindings: collectTypeBindings(ast, visitorKeys),
    visitorKeys,
  };

  environmentsByProgram.set(ast, environment);

  return environment;
};

const nearestTypeBindings = ({
  name,
  use,
  environment,
}: {
  readonly name: string;
  readonly use: ESTree.Node;
  readonly environment: TypeAliasEnvironment;
}) => {
  const candidates = Array.filter(environment.bindings, (binding) => binding.name === name);
  let current: ESTree.Node | null = candidates.length === 0 ? null : use;

  while (current !== null) {
    const scope = current;
    const declared = Array.filter(candidates, (binding) => binding.scope === scope);

    if (declared.length > 0) {
      return declared;
    }

    current = current.parent;
  }

  return [];
};

/** Resolve the nearest visible alias with this name, or null when another type hides it. */
export const visibleTypeAlias = (
  use: ESTree.TSTypeReference & { readonly typeName: { readonly name: string } },
  environment: TypeAliasEnvironment
) => {
  const { name } = use.typeName;
  const bindings = nearestTypeBindings({ name, use, environment });

  return bindings.length === 1 && !lexicalTypeParameterNames(use, environment.visitorKeys).has(name)
    ? bindings[0].alias
    : null;
};

/** Whether a local declaration hides a built-in type at this use. */
export const hasVisibleTypeBinding = (
  use: ESTree.TSTypeReference & { readonly typeName: { readonly name: string } },
  environment: TypeAliasEnvironment
) => {
  const { name } = use.typeName;

  return (
    nearestTypeBindings({ name, use, environment }).length > 0 ||
    lexicalTypeParameterNames(use, environment.visitorKeys).has(name)
  );
};
