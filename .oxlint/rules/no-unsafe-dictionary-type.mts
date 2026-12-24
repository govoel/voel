import { defineRule } from '@oxlint/plugins';
import type { ESTree } from '@oxlint/plugins';

import {
  createTypeEnvironment,
  isNamedTypeReference,
  unsafeDictionary,
  unsafeDictionaryValue,
} from './shared/dictionary-types.mts';
import type { TypeEnvironment } from './shared/dictionary-types.mts';
import { visibleTypeAlias } from './shared/type-alias-resolution.mts';

type DictionaryNode = ESTree.TSMappedType | ESTree.TSTypeLiteral | ESTree.TSTypeReference;

const isDictionaryNode = (node: ESTree.Node): node is DictionaryNode =>
  node.type === 'TSMappedType' || node.type === 'TSTypeLiteral' || node.type === 'TSTypeReference';

const isInsideTypeAlias = (node: ESTree.Node) => {
  let current = node.parent;

  while (current !== null && current.type !== 'TSTypeAliasDeclaration') {
    current = current.parent;
  }

  return current !== null;
};

/** Whether a node only names an alias whose own declaration is reported instead. */
const isPlainAliasUse = (node: DictionaryNode, { typeAliases }: TypeEnvironment) => {
  const alias = isNamedTypeReference(node) ? visibleTypeAlias(node, typeAliases) : null;

  // A generic alias may only become unsafe through its arguments or their defaults.
  return alias?.typeParameters === null && !isInsideTypeAlias(node);
};

/** Whether a node is already covered by an enclosing report, or only constrains a type parameter. */
const isCoveredByAncestor = (node: DictionaryNode, environment: TypeEnvironment) => {
  let child: ESTree.Node = node;
  let current: ESTree.Node | null = node.parent;

  while (current !== null) {
    if (
      (current.type === 'TSTypeParameter' && current.constraint === child) ||
      (isDictionaryNode(current) && unsafeDictionary(current, environment) !== null)
    ) {
      return true;
    }

    child = current;
    current = current.parent;
  }

  return false;
};

export const noUnsafeDictionaryTypeRule = defineRule({
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow dictionary types whose values are unknown, any, object, {}, or a union or alias containing one of them.',
    },
    messages: {
      unsafeDictionary:
        "This dictionary's {{value}} value type gives callers no concrete value contract. Use an owner/schema-derived value type; parse external payloads before insertion.",
    },
  },
  create: (context) => {
    const environment = createTypeEnvironment(context.sourceCode);

    const checkDictionary = (node: DictionaryNode) => {
      const value = unsafeDictionary(node, environment);

      if (
        value !== null &&
        !isPlainAliasUse(node, environment) &&
        !isCoveredByAncestor(node, environment)
      ) {
        context.report({ node, messageId: 'unsafeDictionary', data: { value } });
      }
    };

    return {
      TSMappedType: checkDictionary,
      TSTypeLiteral: checkDictionary,
      TSTypeReference: checkDictionary,
      TSIndexSignature: (node) => {
        const value =
          node.parent.type === 'TSTypeLiteral'
            ? null
            : unsafeDictionaryValue(node.typeAnnotation.typeAnnotation, environment);

        if (value !== null) {
          context.report({ node, messageId: 'unsafeDictionary', data: { value } });
        }
      },
    };
  },
});
