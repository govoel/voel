import type { ESTree } from '@oxlint/plugins';
import { Array, Option, Predicate } from 'effect';

import { unwrapExpression } from './ast.mts';

/** Effect modules whose members the rules recognize. */
const effectModules = ['Effect', 'HttpClient', 'Schedule', 'Stream'] as const;

type EffectModule = (typeof effectModules)[number];

/** Local names bound to each Effect module by the file's imports. */
export type EffectModuleNames = ReadonlyMap<EffectModule, ReadonlySet<string>>;

const findModule = (name: string) => Array.findFirst(effectModules, (module) => module === name);

export const isEffectBarrel = (source: string) => source === 'effect' || source === 'effect/http';

/** The module a specifier binds, from a barrel such as `effect` or a subpath such as `effect/Schedule`. */
const boundModule = ({
  source,
  specifier,
}: {
  readonly source: string;
  readonly specifier: ESTree.ImportDeclaration['specifiers'][number];
}) => {
  if (isEffectBarrel(source)) {
    if (specifier.type !== 'ImportSpecifier') {
      return Option.none();
    }

    return findModule(
      specifier.imported.type === 'Identifier' ? specifier.imported.name : specifier.imported.value
    );
  }

  return specifier.type === 'ImportSpecifier'
    ? Option.none()
    : Array.findFirst(
        effectModules,
        (module) => source === `effect/${module}` || source === `effect/http/${module}`
      );
};

export const collectEffectModuleNames = (program: ESTree.Program): EffectModuleNames => {
  const names = new Map<EffectModule, Set<string>>();

  for (const statement of program.body) {
    if (statement.type === 'ImportDeclaration') {
      for (const specifier of statement.specifiers) {
        const module = boundModule({ source: statement.source.value, specifier });

        if (Option.isSome(module)) {
          const locals = names.get(module.value) ?? new Set();
          names.set(module.value, locals.add(specifier.local.name));
        }
      }
    }
  }

  return names;
};

/** The member name when `node` is `<module>.<member>` for one of the module's local names, else null. */
export const moduleMemberName = ({
  node,
  names,
  module,
}: {
  readonly node: ESTree.Node;
  readonly names: EffectModuleNames;
  readonly module: EffectModule;
}) => {
  const expression = node.type === 'TSInstantiationExpression' ? node.expression : node;

  return expression.type === 'MemberExpression' &&
    !expression.computed &&
    expression.object.type === 'Identifier' &&
    names.get(module)?.has(expression.object.name) === true &&
    expression.property.type === 'Identifier'
    ? expression.property.name
    : null;
};

/** The member name when `node` is a call of `<module>.<member>(...)`, else null. */
export const moduleCallName = ({
  node,
  names,
  module,
}: {
  readonly node: ESTree.Node;
  readonly names: EffectModuleNames;
  readonly module: EffectModule;
}) =>
  node.type === 'CallExpression'
    ? moduleMemberName({ node: unwrapExpression(node.callee), names, module })
    : null;

/** The name of a non-computed property key, or null. */
export const keyName = (key: ESTree.Node) => {
  if (key.type === 'Identifier' || key.type === 'PrivateIdentifier') {
    return key.name;
  }

  return key.type === 'Literal' && Predicate.isString(key.value) ? key.value : null;
};
