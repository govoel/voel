import * as NativeRouter from '@effect/ui-native/NativeRouter';
import { Option } from 'effect';

import { AppRoute } from '#routes';

export const linked = (url: string) =>
  Option.flatMap(NativeRouter.pathOf(['voel://'], url), AppRoute.parse);
