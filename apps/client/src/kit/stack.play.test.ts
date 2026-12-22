import * as Native from '@effect/ui-native/Native';
import { TestDevice } from '@effect/ui-native/testing';
import { expect, it } from '@effect/vitest';
import { Array, Effect, Layer, Schema } from 'effect';
import { UiSchema } from 'effect/ui';
import { Locator, Play, TestHost } from 'effect/ui/testing';

import { Page } from './page.ts';
import { StackView } from './stack.ts';

const FragilePageMessage = UiSchema.TaggedEnum({ PressedCrash: {} });

const FragilePage = Native.component({
  name: 'FragilePage',
  model: Schema.Null,
  message: FragilePageMessage,
}).make({
  init: () => null,
  update: () => {
    throw new Error('Crash');
  },
  view: (h) =>
    Page(h, { title: 'Fragile' }).children(
      h.text.on('press', FragilePageMessage.PressedCrash()).children('Crash')
    ),
});

const screens = Locator.tag('screen');
const crash = Locator.text('Crash');
const tryAgain = Locator.text('Try again');

const draw: Parameters<typeof StackView>[1]['props']['draw'] = (h, _entry, options) =>
  FragilePage(h, options);

it.layer(Layer.merge(TestHost.layer(), TestDevice.layer('android')), { buildPerTest: true })(
  (iit) => {
    iit.effect(
      'keeps the screen of a page that crashes, and starts the page over on Try again',
      Effect.fnUntraced(function* () {
        const stack = yield* Play.make(StackView, { entries: [{ id: 1 }], draw });
        const screen = stack.root.get(screens);
        yield* stack.fire(crash, 'press');
        yield* stack.expect(crash).toBeAbsent();
        expect(stack.root.get(screens)).toBe(screen);
        yield* stack.fire(tryAgain, 'press');
        yield* stack.expect(crash).toExist();
      })
    );

    iit.effect(
      'keeps a removed screen mounted until native has dismissed it',
      Effect.fnUntraced(function* () {
        const stack = yield* Play.make(StackView, { entries: [{ id: 1 }, { id: 2 }], draw });
        stack.root.setProps({ entries: [{ id: 1 }], draw });
        yield* TestHost.settle;
        const mounted = stack.root.all(screens);
        expect(Array.map(mounted, ({ props }) => props?.['activityMode'])).toEqual([
          'attached',
          'detached',
        ]);
        Array.forEach(Array.drop(mounted, 1), (removed) => {
          Locator.fire(removed, 'dismiss');
        });
        yield* TestHost.settle;
        expect(stack.root.all(screens)).toEqual(Array.take(mounted, 1));
      })
    );
  }
);
