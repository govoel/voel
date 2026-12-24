import { TestDevice } from '@effect/ui-native/testing';
import { expect, it } from '@effect/vitest';
import { Array, Effect, Layer } from 'effect';
import { Locator, Play, TestHost } from 'effect/ui/testing';

import { App } from '#src/app.ts';
import { AppRoute } from '#src/routes.ts';

const tabs = Locator.tag('tabs');

const sheet = Locator.tag('sheet');

const settingsLink = Locator.text('Settings');

const settingsPage = Locator.make('the Settings page', (root) =>
  Array.filter(
    Locator.tag('stackScreen').all(root),
    ({ props }) => props?.['screenKey'] === '/account/settings'
  )
);

const header = (title: string) =>
  Locator.make(`the ${title} title bar`, (root) =>
    Array.filter(Locator.tag('header').all(root), ({ props }) => props?.['title'] === title)
  );

it.layer(Layer.merge(TestHost.layer(), TestDevice.layer('android')), { buildPerTest: true })(
  'on Android',
  (iit) => {
    iit.effect(
      'goes back to Home from another tab, then leaves the app',
      Effect.fnUntraced(function* () {
        const device = yield* TestDevice.TestDevice;
        const play = yield* Play.make(App, { os: 'android', initialRoute: AppRoute.Home() });
        yield* play.fire(tabs, 'tabSelected', { selectedScreenKey: 'Books', provenance: 1 });
        device.pressBack();
        yield* TestHost.settle;
        expect(play.root.get(tabs).props?.['navStateRequest']).toEqual({
          selectedScreenKey: 'Home',
          baseProvenance: 1,
        });
        expect(device.log()).toEqual([]);
        device.pressBack();
        expect(device.log()).toEqual([{ _tag: 'Exit' }]);
      })
    );

    iit.effect(
      'keeps the tab under Settings when Back closes Settings',
      Effect.fnUntraced(function* () {
        const device = yield* TestDevice.TestDevice;
        const play = yield* Play.make(App, { os: 'android', initialRoute: AppRoute.Home() });
        yield* play.fire(tabs, 'tabSelected', { selectedScreenKey: 'Books', provenance: 1 });
        yield* play.fire(settingsLink, 'press');
        device.pressBack();
        yield* TestHost.settle;
        expect(play.root.get(tabs).props?.['navStateRequest']).toEqual({
          selectedScreenKey: 'Books',
          baseProvenance: 1,
        });
      })
    );

    iit.effect(
      'opens Settings over the library in place of the account sheet',
      Effect.fnUntraced(function* () {
        const play = yield* Play.make(App, { os: 'android', initialRoute: AppRoute.Home() });
        yield* play.fire(header('Home'), 'toolbarMenuItemPress', { id: 'action' });
        expect(play.root.get(sheet).props?.['isOpen']).toBe(true);
        yield* play.fire(settingsLink, 'press');
        expect(play.root.get(sheet).props?.['isOpen']).toBe(false);
        yield* play.expect(header('Settings')).toExist();
        yield* play.expect(header('Settings').pipe(Locator.inside(sheet))).toBeAbsent();
      })
    );

    iit.effect(
      'follows a link to Settings, ignores one it doesn’t know, then shows the tab the next one names',
      Effect.fnUntraced(function* () {
        const device = yield* TestDevice.TestDevice;
        const play = yield* Play.make(App, { os: 'android', initialRoute: AppRoute.Home() });
        device.receiveURL('voel://account/settings');
        yield* TestHost.settle;
        device.receiveURL('voel://nowhere');
        yield* TestHost.settle;
        yield* play.expect(header('Settings')).toExist();
        device.receiveURL('voel://books');
        yield* TestHost.settle;
        expect(play.root.get(settingsPage).props?.['activityMode']).toBe('detached');
        yield* play.fire(settingsPage, 'dismiss', { isNativeDismiss: false });
        yield* play.expect(settingsPage).toBeAbsent();
        expect(play.root.get(tabs).props?.['navStateRequest']).toMatchObject({
          selectedScreenKey: 'Books',
        });
      })
    );
  }
);

it.layer(Layer.merge(TestHost.layer(), TestDevice.layer('ios')), { buildPerTest: true })(
  'on iOS',
  (iit) => {
    iit.effect(
      'opens Settings inside the account sheet, which starts over once dismissed',
      Effect.fnUntraced(function* () {
        const play = yield* Play.make(App, { os: 'ios', initialRoute: AppRoute.Home() });
        yield* play.fire(
          Locator.tag('headerItem').pipe(Locator.inside(header('Home'))),
          'headerItemPress',
          {}
        );
        yield* play.fire(settingsLink, 'press');
        expect(play.root.get(sheet).props?.['isOpen']).toBe(true);
        yield* play.expect(header('Settings').pipe(Locator.inside(sheet))).toExist();
        yield* play.fire(sheet, 'nativeDismiss', {});
        expect(play.root.get(sheet).props?.['isOpen']).toBe(false);
        yield* play.expect(header('Settings')).toBeAbsent();
      })
    );

    iit.effect(
      'launches from a link to Settings with the account sheet open on it',
      Effect.fnUntraced(function* () {
        const play = yield* Play.make(App, { os: 'ios', initialRoute: AppRoute.Settings() });
        expect(play.root.get(sheet).props?.['isOpen']).toBe(true);
        yield* play.expect(header('Settings').pipe(Locator.inside(sheet))).toExist();
      })
    );
  }
);
