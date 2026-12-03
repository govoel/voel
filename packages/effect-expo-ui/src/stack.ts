import type { Native } from '@effect/ui-native';
import { Array, Effect, Result, Schema } from 'effect';

import { expoView } from './expo.ts';
import type { EntryId } from './navigation.ts';
import { NavigationSnapshot } from './navigation.ts';

const decodeSnapshot = Schema.decodeUnknownResult(NavigationSnapshot);

export const nativeStack = <Msg, R, Entry extends { readonly id: typeof EntryId.Type }>(
  h: Native.H<Msg>,
  {
    os,
    navigation,
    activity,
    onNavigation,
    screen,
  }: {
    os: 'android' | 'ios';
    navigation: {
      path: readonly [Entry, ...ReadonlyArray<Entry>];
      rendered: readonly [Entry, ...ReadonlyArray<Entry>];
      revision: number;
    };
    activity: 'active' | 'background' | 'hidden';
    onNavigation: (snapshot: typeof NavigationSnapshot.Type) => Msg;
    screen: (entry: Entry) => Native.NoTextInput<Msg, R>;
  }
) =>
  expoView(h, {
    moduleName: 'VoelNavigation',
    viewName: 'Stack',
    props: {
      commandPath: Array.map(navigation.path, ({ id }) => id),
      commandRevision: navigation.revision,
      retainedPath: Array.map(navigation.rendered, ({ id }) => id),
      ...(os === 'android' ? { activity } : { interactive: activity === 'active' }),
    },
  })
    .key(navigation.path[0].id)
    .on('navigation', (event) =>
      Result.match(decodeSnapshot(event), {
        onSuccess: onNavigation,
        onFailure: (error) => {
          Effect.runSync(
            Effect.logError('VoelNavigation rejected native snapshot', {
              root: navigation.path[0].id,
              revision: navigation.revision,
              error: error.message,
              event,
            })
          );
          return void 0;
        },
      })
    )
    .children(
      Array.map(navigation.rendered, (entry) =>
        expoView(h, {
          moduleName: os === 'android' ? 'ExpoUI' : 'VoelNavigation',
          viewName: os === 'android' ? 'SlotView' : 'Destination',
          props: os === 'android' ? { slotName: `screen:${entry.id}` } : { entryId: entry.id },
        })
          .key(entry.id)
          .children(screen(entry))
      )
    );
