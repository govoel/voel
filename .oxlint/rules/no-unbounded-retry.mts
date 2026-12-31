import { defineRule } from '@oxlint/plugins';
import type { ESTree, SourceCode } from '@oxlint/plugins';
import { Array, Option } from 'effect';

import { isWrappedExpression, unwrapExpression, unwrapNode } from './shared/ast.mts';
import {
  collectEffectModuleNames,
  keyName,
  moduleCallName,
  moduleMemberName,
} from './shared/effect-modules.mts';
import type { EffectModuleNames } from './shared/effect-modules.mts';
import { constInitializer } from './shared/scope.mts';

type Bound = 'bounded' | 'unbounded' | 'unknown';

const constantBounds: ReadonlyMap<string, Bound> = new Map([
  ['forever', 'unbounded'],
  ['once', 'bounded'],
]);

const constructorBounds: ReadonlyMap<string, Bound> = new Map([
  ['cron', 'unbounded'],
  ['duration', 'bounded'],
  ['during', 'bounded'],
  ['exponential', 'unbounded'],
  ['fibonacci', 'unbounded'],
  ['fixed', 'unbounded'],
  ['recurs', 'bounded'],
  ['spaced', 'unbounded'],
  ['windowed', 'unbounded'],
]);

const timeouts = new Set(['timeout', 'timeoutOption', 'timeoutOrElse']);

const maxResolutionDepth = 16;

const resolveConst = (sourceCode: SourceCode, expression: ESTree.Expression) => {
  let current = unwrapExpression(expression);

  for (let depth = 0; depth < maxResolutionDepth && current.type === 'Identifier'; depth += 1) {
    const initializer = constInitializer(sourceCode, current);

    if (initializer === null) {
      return current;
    }

    current = unwrapExpression(initializer);
  }

  return current;
};

const expressionArguments = (call: ESTree.CallExpression) => {
  const expressions = Array.filter(
    call.arguments,
    (argument): argument is ESTree.Expression => argument.type !== 'SpreadElement'
  );

  return expressions.length === call.arguments.length ? Option.some(expressions) : Option.none();
};

const propertyValue = (object: ESTree.ObjectExpression, name: string) => {
  for (const property of object.properties) {
    if (property.type === 'Property' && !property.computed && keyName(property.key) === name) {
      return Option.some(property.value);
    }
  }

  return Option.none();
};

const boundWhileAnyRecurs = (bounds: ReadonlyArray<Bound>): Bound => {
  if (Array.contains(bounds, 'unbounded')) {
    return 'unbounded';
  }

  return Array.contains(bounds, 'unknown') ? 'unknown' : 'bounded';
};

const boundWhileAllRecur = (bounds: ReadonlyArray<Bound>): Bound => {
  if (Array.contains(bounds, 'bounded')) {
    return 'bounded';
  }

  return Array.contains(bounds, 'unknown') ? 'unknown' : 'unbounded';
};

const isPipeMember = (node: ESTree.Node): node is ESTree.MemberExpression =>
  node.type === 'MemberExpression' &&
  !node.computed &&
  node.property.type === 'Identifier' &&
  node.property.name === 'pipe';

const isPipeCallee = (node: ESTree.Node) =>
  isPipeMember(node) || (node.type === 'Identifier' && node.name === 'pipe');

const makeScheduleReader = (sourceCode: SourceCode, names: EffectModuleNames) => {
  const mayLimitSchedule = (options: ESTree.Expression) => {
    const value = resolveConst(sourceCode, options);

    return (
      value.type !== 'ObjectExpression' ||
      Option.isSome(propertyValue(value, 'times')) ||
      Option.isSome(propertyValue(value, 'duration'))
    );
  };

  const elementBounds = (schedules: ESTree.Expression): ReadonlyArray<Bound> => {
    const value = resolveConst(sourceCode, schedules);

    return value.type === 'ArrayExpression'
      ? Array.map(value.elements, (element) =>
          element === null || element.type === 'SpreadElement' ? 'unknown' : scheduleBound(element)
        )
      : ['unknown'];
  };

  const applyCombinator = ({
    current,
    member,
    args,
  }: {
    readonly current: Bound;
    readonly member: string;
    readonly args: ReadonlyArray<ESTree.Expression>;
  }) => {
    if (member === 'upTo') {
      return Array.some(args, mayLimitSchedule) ? 'bounded' : current;
    }

    if (member === 'concat' || member === 'concatResult') {
      return boundWhileAnyRecurs([current, ...Array.map(args, scheduleBound)]);
    }

    return member === 'while' && current === 'unbounded' ? 'unknown' : current;
  };

  const applyStep = (current: Bound, step: ESTree.Expression): Bound => {
    const node = resolveConst(sourceCode, step);

    const isPointFreeCombinator = moduleMemberName({ node, names, module: 'Schedule' }) !== null;

    if (isPointFreeCombinator) {
      return current;
    }

    const member = moduleCallName({ node, names, module: 'Schedule' });

    if (member === null || node.type !== 'CallExpression') {
      return 'unknown';
    }

    return Option.match(expressionArguments(node), {
      onNone: () => 'unknown',
      onSome: (args) => applyCombinator({ current, member, args }),
    });
  };

  const readBound = (node: ESTree.Expression): Bound => {
    if (node.type !== 'CallExpression') {
      const constant = moduleMemberName({ node, names, module: 'Schedule' });

      return (constant === null ? void 0 : constantBounds.get(constant)) ?? 'unknown';
    }

    const callee = unwrapExpression(node.callee);
    const args = Option.getOrElse(expressionArguments(node), () => []);

    if (args.length === 0) {
      return 'unknown';
    }

    if (isPipeMember(callee)) {
      return callee.object.type === 'Super'
        ? 'unknown'
        : Array.reduce(args, scheduleBound(callee.object), applyStep);
    }

    const member = moduleCallName({ node, names, module: 'Schedule' });

    if (member === null) {
      return 'unknown';
    }

    const [self, ...rest] = args;

    if (self === void 0) {
      return 'unknown';
    }

    if (member === 'max') {
      return boundWhileAllRecur(elementBounds(self));
    }

    if (member === 'min') {
      return boundWhileAnyRecurs(elementBounds(self));
    }

    return (
      constructorBounds.get(member) ??
      applyCombinator({ current: scheduleBound(self), member, args: rest })
    );
  };

  const knownBounds = new Map<ESTree.Expression, Bound>();
  const resolving = new Set<ESTree.Expression>();

  const scheduleBound = (expression: ESTree.Expression): Bound => {
    const node = resolveConst(sourceCode, expression);
    const known = knownBounds.get(node);

    if (known !== void 0) {
      return known;
    }

    const isSelfReference = resolving.has(node);

    if (isSelfReference) {
      return 'unknown';
    }

    resolving.add(node);
    const bound = readBound(node);
    resolving.delete(node);
    knownBounds.set(node, bound);

    return bound;
  };

  const policyBound = (policy: ESTree.Expression): Bound => {
    const value = resolveConst(sourceCode, policy);

    if (value.type !== 'ObjectExpression') {
      return scheduleBound(value);
    }

    if (Array.some(value.properties, (property) => property.type === 'SpreadElement')) {
      return 'unknown';
    }

    if (Option.isSome(propertyValue(value, 'times'))) {
      return 'bounded';
    }

    // Without a schedule, the options default to `Schedule.forever`.
    return Option.match(propertyValue(value, 'schedule'), {
      onNone: () => 'unbounded',
      onSome: scheduleBound,
    });
  };

  return { policyBound };
};

const retryCall = (node: ESTree.CallExpression, names: EffectModuleNames) =>
  Option.gen(function* () {
    const effectMember = moduleCallName({ node, names, module: 'Effect' });

    const clientMember = moduleCallName({ node, names, module: 'HttpClient' });

    const isRetry =
      effectMember === 'retry' ||
      moduleCallName({ node, names, module: 'Stream' }) === 'retry' ||
      clientMember === 'retry' ||
      clientMember === 'retryTransient';

    if (!isRetry && effectMember !== 'retryOrElse') {
      return yield* Option.none();
    }

    const args = yield* expressionArguments(node);
    const dataLastArity = isRetry ? 1 : 2;
    const isDataFirst = args.length > dataLastArity;
    const policy = yield* Array.get(args, isDataFirst ? 1 : 0);

    return { policy, timeoutApplies: effectMember !== null };
  });

const isEffectFnPipeline = (call: ESTree.CallExpression, names: EffectModuleNames) => {
  const callee = unwrapExpression(call.callee);

  const member = moduleMemberName({
    node: callee.type === 'CallExpression' ? unwrapExpression(callee.callee) : callee,
    names,
    module: 'Effect',
  });

  return member === 'fn' || member === 'fnUntraced';
};

const isTimeoutCall = (node: ESTree.Node, names: EffectModuleNames) => {
  const member = moduleCallName({ node: unwrapNode(node), names, module: 'Effect' });

  return member !== null && timeouts.has(member);
};

const isDataFirstTimeoutSubject = (node: ESTree.Node, names: EffectModuleNames) => {
  const { parent } = node;

  return (
    parent?.type === 'CallExpression' &&
    parent.arguments.length > 1 &&
    parent.arguments[0] === node &&
    isTimeoutCall(parent, names)
  );
};

const pipeMethodSteps = ({ parent }: ESTree.Node) => {
  const call = parent?.parent;

  return parent !== null &&
    isPipeMember(parent) &&
    call?.type === 'CallExpression' &&
    call.callee === parent
    ? Option.some({ call, steps: call.arguments })
    : Option.none();
};

const laterPipelineArguments = (node: ESTree.Node, names: EffectModuleNames) => {
  const call = node.parent;

  if (
    call?.type !== 'CallExpression' ||
    !(isPipeCallee(unwrapExpression(call.callee)) || isEffectFnPipeline(call, names))
  ) {
    return Option.none();
  }

  return Array.findFirstIndex(call.arguments, (argument) => argument === node).pipe(
    Option.map((index) => ({ call, steps: Array.drop(call.arguments, index + 1) }))
  );
};

const hasLaterTimeout = (node: ESTree.Node, names: EffectModuleNames): boolean => {
  if (node.parent !== null && isWrappedExpression(node.parent)) {
    return hasLaterTimeout(node.parent, names);
  }

  return (
    isDataFirstTimeoutSubject(node, names) ||
    pipeMethodSteps(node).pipe(
      Option.orElse(() => laterPipelineArguments(node, names)),
      Option.exists(
        ({ call, steps }) =>
          Array.some(steps, (step) => isTimeoutCall(step, names)) || hasLaterTimeout(call, names)
      )
    )
  );
};

export const noUnboundedRetryRule = defineRule({
  meta: {
    type: 'problem',
    docs: {
      description: 'Require Effect retry policies to have an attempt or duration bound.',
    },
    messages: {
      unboundedRetry:
        'This retry never gives up. Bound it with `times`, `Schedule.upTo({ times })` or `Schedule.upTo({ duration })`, `Schedule.max([schedule, Schedule.recurs(n)])`, or a later `Effect.timeout`.',
    },
  },
  create: (context) => {
    const names = collectEffectModuleNames(context.sourceCode.ast);
    const { policyBound } = makeScheduleReader(context.sourceCode, names);

    return {
      CallExpression: (node) => {
        const retry = retryCall(node, names);

        if (Option.isNone(retry)) {
          return;
        }

        const { policy, timeoutApplies } = retry.value;

        if (
          policyBound(policy) === 'unbounded' &&
          !(timeoutApplies && hasLaterTimeout(node, names))
        ) {
          context.report({ node, messageId: 'unboundedRetry' });
        }
      },
    };
  },
});
