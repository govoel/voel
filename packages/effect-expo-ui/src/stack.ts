import type { Native } from '@effect/ui-native';
import { Array, Option, Schema, pipe } from 'effect';

import { expoView } from './expo.ts';
import type { EntryId } from './navigation.ts';
import { NavigationSnapshot } from './navigation.ts';

const decodeSnapshot = Schema.decodeUnknownOption(NavigationSnapshot);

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
      activity,
    },
  })
    .key(navigation.path[0].id)
    .on('navigation', (event) =>
      pipe(decodeSnapshot(event), Option.map(onNavigation), Option.getOrUndefined)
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
