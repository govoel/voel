import type { Native } from '@effect/ui-native';
import { Array } from 'effect';

import { PageScroll } from '#src/kit/page-scroll.ts';
import { Header, StackScreen } from '#src/kit/stack.ts';
import { NavigatorMessage } from '#src/navigator.ts';
import { AppRoute } from '#src/routes.ts';

export const PageScreens = (
  h: Native.H<typeof NavigatorMessage.Type>,
  screens: ReadonlyArray<{
    readonly id: number;
    readonly route: typeof AppRoute.Type;
    readonly isClosing: boolean;
  }>
) =>
  Array.map(screens, ({ id, route, isClosing }) =>
    StackScreen(h, { key: `${AppRoute.print(route)}#${id}`, isClosing })
      .on('dismiss', NavigatorMessage.ClosedScreen({ id }))
      .children(PageScroll(h), Header(h, { title: route._tag }))
  );
