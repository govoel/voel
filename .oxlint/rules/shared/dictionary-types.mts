import type { ESTree, SourceCode } from '@oxlint/plugins';
import { Array, Option } from 'effect';

import {
  createTypeAliasEnvironment,
  hasVisibleTypeBinding,
  visibleTypeAlias,
} from './type-alias-resolution.mts';
import type { TypeAliasEnvironment } from './type-alias-resolution.mts';

type NamedTypeReference = ESTree.TSTypeReference & {
  readonly typeName: ESTree.IdentifierReference;
};

export interface TypeEnvironment {
  readonly interfaces: ReadonlyArray<ESTree.TSInterfaceDeclaration>;
  readonly typeAliases: TypeAliasEnvironment;
}

interface Substitution {
  readonly type: ESTree.TSType;
  /** Where the argument was written, since its own type parameters resolve there. */
  readonly scope: ResolutionScope;
}

/** A type environment plus the type arguments and aliases on the path to the current type. */
interface ResolutionScope {
  readonly environment: TypeEnvironment;
  readonly resolving: ReadonlySet<ESTree.TSTypeAliasDeclaration>;
  readonly substitutions: ReadonlyMap<string, Substitution>;
}

const transparentWrappers = new Set(['NonNullable', 'Partial', 'Readonly', 'Required']);

export const createTypeEnvironment = (sourceCode: SourceCode): TypeEnvironment => ({
  interfaces: Array.flatMap(sourceCode.ast.body, (statement) => {
    const declaration =
      statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration'
        ? statement.declaration
        : statement;

    return declaration?.type === 'TSInterfaceDeclaration' ? [declaration] : [];
  }),
  typeAliases: createTypeAliasEnvironment(sourceCode),
});

const rootScope = (environment: TypeEnvironment): ResolutionScope => ({
  environment,
  resolving: new Set(),
  substitutions: new Map(),
});

export const isNamedTypeReference = (type: ESTree.Node): type is NamedTypeReference =>
  type.type === 'TSTypeReference' && type.typeName.type === 'Identifier';

const unwrapTransparentType = (type: ESTree.TSType) => {
  let current = type;

  while (
    current.type === 'TSParenthesizedType' ||
    (current.type === 'TSTypeOperator' && current.operator === 'readonly')
  ) {
    current = current.typeAnnotation;
  }

  return current;
};

const typeArgument = (type: ESTree.TSTypeReference, index: number) =>
  Array.get(type.typeArguments?.params ?? [], index);

const isBuiltIn = (type: NamedTypeReference, { typeAliases }: TypeEnvironment) =>
  !hasVisibleTypeBinding(type, typeAliases);

/** The scope of an alias body, unless the reference is missing a required type argument. */
const aliasScope = ({
  alias,
  reference,
  scope,
}: {
  readonly alias: ESTree.TSTypeAliasDeclaration;
  readonly reference: ESTree.TSTypeReference;
  readonly scope: ResolutionScope;
}) => {
  const resolving = new Set([...scope.resolving, alias]);
  const substitutions = new Map<string, Substitution>();

  for (const [index, parameter] of (alias.typeParameters?.params ?? []).entries()) {
    const argument = Option.getOrNull(typeArgument(reference, index));
    const type = argument ?? parameter.default;

    if (type === null) {
      return Option.none();
    }

    substitutions.set(parameter.name.name, {
      type,
      // A default can only refer to the parameters before it.
      scope:
        argument === null ? { ...scope, resolving, substitutions: new Map(substitutions) } : scope,
    });
  }

  return Option.some({ ...scope, resolving, substitutions });
};

/** Follow a type parameter, a wrapper such as `Readonly`, or an alias one step. */
const expandReference = (type: NamedTypeReference, scope: ResolutionScope) =>
  Option.gen(function* () {
    const { name } = type.typeName;
    const substitution = scope.substitutions.get(name);

    if (substitution !== void 0) {
      return substitution;
    }

    if (transparentWrappers.has(name) && isBuiltIn(type, scope.environment)) {
      return { type: yield* typeArgument(type, 0), scope };
    }

    const alias = visibleTypeAlias(type, scope.environment.typeAliases);

    if (alias === null || scope.resolving.has(alias)) {
      return yield* Option.none();
    }

    return {
      type: alias.typeAnnotation,
      scope: yield* aliasScope({ alias, reference: type, scope }),
    };
  });

/** Whether a member adds nothing to a type: `key?: never`. */
const isEmptyMember = (member: ESTree.TSSignature) =>
  member.type === 'TSPropertySignature' &&
  member.optional &&
  member.typeAnnotation !== null &&
  unwrapTransparentType(member.typeAnnotation.typeAnnotation).type === 'TSNeverKeyword';

const isEmptyInterface = (name: string, { interfaces }: TypeEnvironment) => {
  const declarations = Array.filter(interfaces, ({ id }) => id.name === name);

  return (
    declarations.length === 1 &&
    Array.every(
      declarations,
      ({ body, extends: parents }) => parents.length === 0 && Array.every(body.body, isEmptyMember)
    )
  );
};

/** Name the escape hatch a dictionary's value type amounts to, or null when it is a real contract. */
const unsafeValue = (
  type: ESTree.TSType,
  scope: ResolutionScope
): 'any' | 'empty-object' | 'object' | 'union' | 'unknown' | null => {
  const unwrapped = unwrapTransparentType(type);

  if (unwrapped.type === 'TSUnknownKeyword') {
    return 'unknown';
  }

  if (unwrapped.type === 'TSAnyKeyword') {
    return 'any';
  }

  if (unwrapped.type === 'TSObjectKeyword') {
    return 'object';
  }

  if (unwrapped.type === 'TSTypeLiteral') {
    return Array.every(unwrapped.members, isEmptyMember) ? 'empty-object' : null;
  }

  if (unwrapped.type === 'TSUnionType') {
    return Array.some(unwrapped.types, (member) => unsafeValue(member, scope) !== null)
      ? 'union'
      : null;
  }

  if (unwrapped.type === 'TSIntersectionType') {
    const members = Array.map(unwrapped.types, (member) => unsafeValue(member, scope));

    if (Array.contains(members, 'any')) {
      return 'any';
    }

    return Array.contains(members, null) ? null : (members[0] ?? null);
  }

  if (!isNamedTypeReference(unwrapped)) {
    return null;
  }

  if (isEmptyInterface(unwrapped.typeName.name, scope.environment)) {
    return 'empty-object';
  }

  return Option.match(expandReference(unwrapped, scope), {
    onNone: () => null,
    onSome: (expanded) => unsafeValue(expanded.type, expanded.scope),
  });
};

export const unsafeDictionaryValue = (type: ESTree.TSType, environment: TypeEnvironment) =>
  unsafeValue(type, rootScope(environment));

const unsafeDictionaryIn = (
  type: ESTree.TSType,
  scope: ResolutionScope
): ReturnType<typeof unsafeValue> => {
  const unwrapped = unwrapTransparentType(type);

  if (unwrapped.type === 'TSTypeLiteral') {
    for (const member of unwrapped.members) {
      const value =
        member.type === 'TSIndexSignature'
          ? unsafeValue(member.typeAnnotation.typeAnnotation, scope)
          : null;

      if (value !== null) {
        return value;
      }
    }

    return null;
  }

  if (unwrapped.type === 'TSMappedType') {
    return unwrapped.typeAnnotation === null ? null : unsafeValue(unwrapped.typeAnnotation, scope);
  }

  if (!isNamedTypeReference(unwrapped)) {
    return null;
  }

  const { name } = unwrapped.typeName;

  if (name === 'Record' && isBuiltIn(unwrapped, scope.environment)) {
    return Option.match(typeArgument(unwrapped, 1), {
      onNone: () => null,
      onSome: (value) => unsafeValue(value, scope),
    });
  }

  if ((name === 'Pick' || name === 'Omit') && isBuiltIn(unwrapped, scope.environment)) {
    return Option.match(typeArgument(unwrapped, 0), {
      onNone: () => null,
      onSome: (source) => unsafeDictionaryIn(source, scope),
    });
  }

  return Option.match(expandReference(unwrapped, scope), {
    onNone: () => null,
    onSome: (expanded) => unsafeDictionaryIn(expanded.type, expanded.scope),
  });
};

/** Name the escape hatch behind a dictionary type's values, or null for any other type. */
export const unsafeDictionary = (type: ESTree.TSType, environment: TypeEnvironment) =>
  unsafeDictionaryIn(type, rootScope(environment));

/** Whether a dictionary key type accepts any string, number, or symbol. */
const isBroadKey = (type: ESTree.TSType, scope: ResolutionScope): boolean => {
  const unwrapped = unwrapTransparentType(type);

  if (unwrapped.type === 'TSUnionType') {
    return Array.some(unwrapped.types, (member) => isBroadKey(member, scope));
  }

  if (!isNamedTypeReference(unwrapped)) {
    return (
      unwrapped.type === 'TSStringKeyword' ||
      unwrapped.type === 'TSNumberKeyword' ||
      unwrapped.type === 'TSSymbolKeyword'
    );
  }

  if (unwrapped.typeName.name === 'PropertyKey' && isBuiltIn(unwrapped, scope.environment)) {
    return true;
  }

  return Option.exists(expandReference(unwrapped, scope), (expanded) =>
    isBroadKey(expanded.type, expanded.scope)
  );
};

const broadTarget = (
  type: ESTree.TSType,
  scope: ResolutionScope
): 'object' | 'open dictionary' | 'unknown' | null => {
  const unwrapped = unwrapTransparentType(type);

  if (unwrapped.type === 'TSUnknownKeyword') {
    return 'unknown';
  }

  if (unwrapped.type === 'TSObjectKeyword') {
    return 'object';
  }

  if (unwrapped.type === 'TSTypeLiteral') {
    return Array.some(unwrapped.members, (member) => member.type === 'TSIndexSignature')
      ? 'open dictionary'
      : null;
  }

  if (unwrapped.type === 'TSMappedType') {
    return isBroadKey(unwrapped.constraint, scope) ? 'open dictionary' : null;
  }

  if (!isNamedTypeReference(unwrapped)) {
    return null;
  }

  if (unwrapped.typeName.name === 'Record' && isBuiltIn(unwrapped, scope.environment)) {
    return Option.exists(typeArgument(unwrapped, 0), (key) => isBroadKey(key, scope))
      ? 'open dictionary'
      : null;
  }

  return Option.match(expandReference(unwrapped, scope), {
    onNone: () => null,
    onSome: (expanded) => broadTarget(expanded.type, expanded.scope),
  });
};

/** Name the kind of broad type that would discard what is known about a value, or null. */
export const wideningTarget = (
  type: ESTree.TSType,
  environment: TypeEnvironment
): 'anonymous object' | 'generic container' | ReturnType<typeof broadTarget> => {
  const unwrapped = unwrapTransparentType(type);
  const target = broadTarget(unwrapped, rootScope(environment));

  if (unwrapped.type === 'TSTypeLiteral' && unwrapped.members.length > 0) {
    return target ?? 'anonymous object';
  }

  if (!isNamedTypeReference(unwrapped)) {
    return target;
  }

  const { name } = unwrapped.typeName;

  if (transparentWrappers.has(name) && isBuiltIn(unwrapped, environment)) {
    return Option.match(typeArgument(unwrapped, 0), {
      onNone: () => null,
      onSome: (wrapped) => wideningTarget(wrapped, environment),
    });
  }

  const alias = visibleTypeAlias(unwrapped, environment.typeAliases);

  if ((alias?.typeParameters?.params ?? []).length > 0) {
    return target === 'open dictionary' ? 'generic container' : null;
  }

  return target;
};
