import type { ESTree } from '@oxlint/plugins';
import { Array } from 'effect';

/** The binding a parameter declares, without its default value, rest, or accessibility modifier. */
const parameterBinding = (
  parameter: ESTree.ParamPattern
): Extract<
  ESTree.ParamPattern,
  { readonly type: 'ArrayPattern' | 'Identifier' | 'ObjectPattern' }
> => {
  if (parameter.type === 'TSParameterProperty') {
    return parameterBinding(parameter.parameter);
  }

  if (parameter.type === 'AssignmentPattern') {
    return parameterBinding(parameter.left);
  }

  return parameter.type === 'RestElement' ? parameterBinding(parameter.argument) : parameter;
};

export const parameterName = (parameter: ESTree.ParamPattern) => {
  const binding = parameterBinding(parameter);

  return binding.type === 'Identifier' ? binding.name : null;
};

export const parameterType = (parameter: ESTree.ParamPattern) => {
  const annotation =
    (parameter.type === 'RestElement' ? parameter.typeAnnotation : null) ??
    parameterBinding(parameter).typeAnnotation;

  return annotation?.typeAnnotation ?? null;
};

/** Whether a type is `unknown` or a union containing it. */
export const containsUnknownType = (type: ESTree.TSType): boolean => {
  if (type.type === 'TSParenthesizedType') {
    return containsUnknownType(type.typeAnnotation);
  }

  return (
    type.type === 'TSUnknownKeyword' ||
    (type.type === 'TSUnionType' && Array.some(type.types, containsUnknownType))
  );
};
