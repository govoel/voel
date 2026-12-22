import { TestDevice } from '@effect/ui-native/testing';
import { expect, it } from '@effect/vitest';
import { Effect, Layer } from 'effect';
import { Locator, Play, TestHost } from 'effect/ui/testing';

import { App } from './app.ts';

it.layer(Layer.merge(TestHost.layer(), TestDevice.layer('android')))((iit) => {
  iit.effect(
    'goes back down the stack, then Home, then leaves the app',
    Effect.fnUntraced(function* () {
      const device = yield* TestDevice.TestDevice;
      const app = yield* Play.make(App, {
        initialLink: null,
        accountPresentation: 'rootInBottomSheet',
      });
      const selectedTab = () => app.root.get(Locator.tag('tabs')).props?.['value'];
      const pressBack = Effect.suspend(() => {
        device.pressBack();
        return TestHost.settle;
      });
      device.receiveURL('voel://books/dune');
      yield* TestHost.settle;
      yield* pressBack;
      expect(selectedTab()).toBe('Books');
      yield* pressBack;
      expect(selectedTab()).toBe('Home');
      expect(device.log()).toEqual([]);
      yield* pressBack;
      expect(device.log()).toEqual([{ _tag: 'Exit' }]);
    })
  );
});
