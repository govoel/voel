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

/** What the rule can tell about whether a schedule stops on its own. */
type Bound = 'bounded' | 'unbounded' | 'unknown';

/** Bounds of the `Schedule` constants and constructors that do not depend on their arguments. */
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

/** Effect operators that bound the elapsed time of everything before them in a pipeline. */
const timeouts = new Set(['timeout', 'timeoutOption', 'timeoutOrElse']);

const maxResolutionDepth = 16;

/** Follow `const` bindings and strip wrappers until the expression is not an identifier. */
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

/** The arguments of a call, unless one is a spread. */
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

/** The bound of schedules combined so that they recur while any of them does. */
const boundOfAny = (bounds: ReadonlyArray<Bound>): Bound => {
  if (Array.contains(bounds, 'unbounded')) {
    return 'unbounded';
  }

  return Array.contains(bounds, 'unknown') ? 'unknown' : 'bounded';
};

/** The bound of schedules combined so that they recur only while all of them do. */
const boundOfAll = (bounds: ReadonlyArray<Bound>): Bound => {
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
  /** Whether `Schedule.upTo` options name a limit. Options the rule cannot read count as one. */
  const limitsSchedule = (options: ESTree.Expression) => {
    const value = resolveConst(sourceCode, options);

    return (
      value.type !== 'ObjectExpression' ||
      Option.isSome(propertyValue(value, 'times')) ||
      Option.isSome(propertyValue(value, 'duration'))
    );
  };

  /** The bounds of the schedules in `Schedule.max([...])` or `Schedule.min([...])`. */
  const elementBounds = (schedules: ESTree.Expression): ReadonlyArray<Bound> => {
    const value = resolveConst(sourceCode, schedules);

    return value.type === 'ArrayExpression'
      ? Array.map(value.elements, (element) =>
          element === null || element.type === 'SpreadElement' ? 'unknown' : scheduleBound(element)
        )
      : ['unknown'];
  };

  /** Apply `Schedule.<member>(...args)` to a schedule with bound `current`. */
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
      return Array.some(args, limitsSchedule) ? 'bounded' : current;
    }

    if (member === 'concat' || member === 'concatResult') {
      return boundOfAny([current, ...Array.map(args, scheduleBound)]);
    }

    // The predicate may stop the schedule, but there is no telling when.
    return member === 'while' && current === 'unbounded' ? 'unknown' : current;
  };

  /** Apply one `.pipe` step to the bound of the schedule before it. */
  const applyStep = (current: Bound, step: ESTree.Expression): Bound => {
    const node = resolveConst(sourceCode, step);

    // A point-free combinator such as `Schedule.jittered` keeps the bound.
    if (moduleMemberName({ node, names, module: 'Schedule' }) !== null) {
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

    // Data-first combinators take the schedule first: `Schedule.upTo(schedule, { times: 3 })`.
    const [self, ...rest] = args;

    if (member === 'max') {
      return boundOfAll(elementBounds(self));
    }

    if (member === 'min') {
      return boundOfAny(elementBounds(self));
    }

    return (
      constructorBounds.get(member) ??
      applyCombinator({ current: scheduleBound(self), member, args: rest })
    );
  };

  const knownBounds = new Map<ESTree.Expression, Bound>();

  const scheduleBound = (expression: ESTree.Expression): Bound => {
    const node = resolveConst(sourceCode, expression);
    const known = knownBounds.get(node);

    if (known !== void 0) {
      return known;
    }

    // A schedule that refers back to itself finds this entry instead of recursing.
    knownBounds.set(node, 'unknown');
    const bound = readBound(node);
    knownBounds.set(node, bound);

    return bound;
  };

  /** Whether a retry policy, either a schedule or an options object, stops on its own. */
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

/** The policy argument of a retry call, and whether an `Effect` timeout can bound it. */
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
    // The data-first form takes the effect, stream, or client first.
    const policy = yield* Array.get(args, args.length > (isRetry ? 1 : 2) ? 1 : 0);

    return { policy, timeoutApplies: effectMember !== null };
  });

/** Whether a call runs its later arguments as a pipeline: `Effect.fn(body, ...steps)` or `Effect.fn('name')(body, ...steps)`. */
const isEffectFnPipeline = (call: ESTree.CallExpression, names: EffectModuleNames) => {
  const callee = unwrapExpression(call.callee);

  const member = moduleMemberName({
    node: callee.type === 'CallExpression' ? unwrapExpression(callee.callee) : callee,
    names,
    module: 'Effect',
  });

  return member === 'fn' || member === 'fnUntraced';
};

/** Whether a later step of the pipeline that `node` runs in is an Effect timeout. */
const hasLaterTimeout = (node: ESTree.Node, names: EffectModuleNames): boolean => {
  const isTimeoutCall = (step: ESTree.Node) => {
    const member = moduleCallName({ node: unwrapNode(step), names, module: 'Effect' });

    return member !== null && timeouts.has(member);
  };

  const { parent } = node;

  if (parent === null) {
    return false;
  }

  if (isWrappedExpression(parent)) {
    return hasLaterTimeout(parent, names);
  }

  // `node.pipe(...steps)`
  if (isPipeMember(parent) && parent.object === node) {
    const call = parent.parent;

    return (
      call.type === 'CallExpression' &&
      call.callee === parent &&
      (Array.some(call.arguments, isTimeoutCall) || hasLaterTimeout(call, names))
    );
  }

  if (parent.type !== 'CallExpression') {
    return false;
  }

  const index = Array.findFirstIndex(parent.arguments, (argument) => argument === node);

  if (Option.isNone(index)) {
    return false;
  }

  // `Effect.timeout(node, '5 seconds')`
  if (index.value === 0 && parent.arguments.length > 1 && isTimeoutCall(parent)) {
    return true;
  }

  return (
    (isPipeCallee(unwrapExpression(parent.callee)) || isEffectFnPipeline(parent, names)) &&
    (Array.some(Array.drop(parent.arguments, index.value + 1), isTimeoutCall) ||
      hasLaterTimeout(parent, names))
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
