import { TestDevice } from '@effect/ui-native/testing';
import { expect, it } from '@effect/vitest';
import { Array, Effect, Layer } from 'effect';
import { Locator, Play, TestHost } from 'effect/ui/testing';

import { App } from '#src/app.ts';
import { AppRoute } from '#src/routes.ts';

const tabs = Locator.tag('tabs');

const sheet = Locator.tag('sheet');

const bottomSheet = Locator.tag('bottomSheet');

const settingsLink = Locator.make('the Settings link', (root) =>
  Array.filter(
    Locator.tag('view').all(root),
    ({ props }) => props?.['accessibilityLabel'] === 'Settings'
  )
);

const settingsPage = (id: number) =>
  Locator.make(`the Settings page opened with id ${id}`, (root) =>
    Array.filter(
      Locator.tag('stackScreen').all(root),
      ({ props }) => props?.['screenKey'] === `/account/settings#${id}`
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
        expect(play.root.get(bottomSheet).props?.['isOpen']).toBe(true);
        yield* play.fire(settingsLink, 'press');
        expect(play.root.get(bottomSheet).props?.['isOpen']).toBe(false);
        yield* play.expect(header('Settings')).toExist();
        yield* play.expect(header('Settings').pipe(Locator.inside(bottomSheet))).toBeAbsent();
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
        expect(play.root.get(settingsPage(0)).props?.['activityMode']).toBe('detached');
        yield* play.fire(settingsPage(0), 'dismiss', { isNativeDismiss: false });
        yield* play.expect(settingsPage(0)).toBeAbsent();
        expect(play.root.get(tabs).props?.['navStateRequest']).toMatchObject({
          selectedScreenKey: 'Books',
        });
      })
    );

    iit.effect(
      'keeps Settings when it is reopened before its earlier close is reported',
      Effect.fnUntraced(function* () {
        const device = yield* TestDevice.TestDevice;
        const play = yield* Play.make(App, { os: 'android', initialRoute: AppRoute.Settings() });
        device.receiveURL('voel://books');
        yield* TestHost.settle;
        device.receiveURL('voel://account/settings');
        yield* TestHost.settle;
        yield* play.fire(settingsPage(0), 'dismiss', { isNativeDismiss: false });
        yield* play.expect(settingsPage(0)).toBeAbsent();
        expect(play.root.get(settingsPage(1)).props?.['activityMode']).toBe('attached');
      })
    );

    iit.effect(
      'opens Settings once when its row is tapped twice',
      Effect.fnUntraced(function* () {
        const play = yield* Play.make(App, { os: 'android', initialRoute: AppRoute.Home() });
        yield* play.fire(settingsLink, 'press');
        yield* play.fire(settingsLink, 'press');
        expect(play.root.get(settingsPage(0)).props?.['activityMode']).toBe('attached');
        yield* play.expect(settingsPage(1)).toBeAbsent();
      })
    );

    iit.effect(
      'recolours the status bar icons when the theme changes',
      Effect.fnUntraced(function* () {
        const device = yield* TestDevice.TestDevice;
        yield* Play.make(App, { os: 'android', initialRoute: AppRoute.Home() });
        device.setColorScheme('dark');
        yield* TestHost.settle;
        device.setColorScheme('light');
        yield* TestHost.settle;
        expect(device.log()).toEqual([
          { _tag: 'StatusBarStyle', style: 'light-content' },
          { _tag: 'StatusBarStyle', style: 'dark-content' },
        ]);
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
