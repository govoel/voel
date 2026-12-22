import * as Native from '@effect/ui-native/Native';
import { Schema } from 'effect';

import { Page } from '#kit/page';
import { PageScroll } from '#kit/scroll';

export const EmptyPage = Native.component({
  name: 'EmptyPage',
  props: Schema.Struct({ title: Schema.String }),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => Page(h, { title: h.props.title }).children(PageScroll(h)),
});
