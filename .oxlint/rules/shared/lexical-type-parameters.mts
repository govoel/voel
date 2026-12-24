import type { ESTree, SourceCode } from '@oxlint/plugins';
import { Array } from 'effect';

import { childNodes } from './ast.mts';

const inferTypeParameterNames = (
  node: ESTree.Node,
  visitorKeys: SourceCode['visitorKeys']
): ReadonlyArray<string> => [
  ...(node.type === 'TSInferType' ? [node.typeParameter.name.name] : []),
  ...Array.flatMap(childNodes({ node, visitorKeys }), (child) =>
    inferTypeParameterNames(child, visitorKeys)
  ),
];

/** Collect type binders that are in scope at a node and can shadow module aliases. */
export const lexicalTypeParameterNames = (
  node: ESTree.Node,
  visitorKeys: SourceCode['visitorKeys']
): ReadonlySet<string> => {
  const names: Array<string> = [];
  let descendant = node;
  let current = node;

  while (current.type !== 'Program') {
    if ('typeParameters' in current) {
      for (const parameter of current.typeParameters?.params ?? []) {
        names.push(parameter.name.name);
      }
    }

    if (
      current.type === 'TSMappedType' &&
      (descendant === current.nameType || descendant === current.typeAnnotation)
    ) {
      names.push(current.key.name);
    }

    if (current.type === 'TSConditionalType' && descendant === current.trueType) {
      names.push(...inferTypeParameterNames(current.extendsType, visitorKeys));
    }

    descendant = current;
    current = current.parent;
  }

  return new Set(names);
};
