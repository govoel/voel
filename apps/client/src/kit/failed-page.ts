import type * as Native from '@effect/ui-native/Native';

import { colors } from './colors.ts';
import { Page } from './page.ts';
import { PageScroll } from './scroll.ts';
import { Section } from './section.ts';

export const FailedNotice = <Msg>(h: Native.H<Msg>) =>
  h.text
    .style({ marginHorizontal: 32, fontSize: 17, color: colors.secondaryText })
    .prop('accessibilityRole', 'alert')
    .children('This page stopped working.');

export const FailedPage = <Msg>(h: Native.H<Msg>, { onTryAgain }: { readonly onTryAgain: Msg }) =>
  Page(h, { title: 'Something went wrong' }).children(
    PageScroll(h).children(
      FailedNotice(h),
      Section(h, { rows: [{ title: 'Try again', onPress: onTryAgain }] })
    )
  );
