import { TestDevice } from '@effect/ui-native/testing';
import { expect, it } from '@effect/vitest';
import { Array, Effect, Layer } from 'effect';
import { Locator, Play, TestHost } from 'effect/ui/testing';

import { App } from './app.ts';

const openBook = Effect.gen(function* () {
  const device = yield* TestDevice.TestDevice;
  const { root } = yield* Play.make(App, {
    initialLink: null,
    accountPresentation: 'rootInBottomSheet',
  });
  const screens = () => root.all(Locator.tag('screen'));
  const before = screens();
  device.receiveURL('voel://books/dune');
  yield* TestHost.settle;
  return {
    device,
    screens,
    book: Array.difference(screens(), before),
    selectedTab: () => root.get(Locator.tag('tabs')).props?.['value'],
    pressBack: Effect.suspend(() => {
      device.pressBack();
      return TestHost.settle;
    }),
  };
});

it.layer(Layer.merge(TestHost.layer(), TestDevice.layer('android')), { buildPerTest: true })(
  (iit) => {
    iit.effect(
      'goes back down the stack, then Home, then leaves the app',
      Effect.fnUntraced(function* () {
        const { device, selectedTab, pressBack } = yield* openBook;
        yield* pressBack;
        expect(selectedTab()).toBe('Books');
        yield* pressBack;
        expect(selectedTab()).toBe('Home');
        expect(device.log()).toEqual([]);
        yield* pressBack;
        expect(device.log()).toEqual([{ _tag: 'Exit' }]);
      })
    );

    iit.effect(
      'has left a page the user popped while the page is still sliding away',
      Effect.fnUntraced(function* () {
        const { screens, book, selectedTab, pressBack } = yield* openBook;
        Array.forEach(book, (screen) => {
          Locator.fire(screen, 'pop');
        });
        yield* TestHost.settle;
        expect(screens()).toEqual(expect.arrayContaining(book));
        yield* pressBack;
        expect(selectedTab()).toBe('Home');
      })
    );
  }
);
