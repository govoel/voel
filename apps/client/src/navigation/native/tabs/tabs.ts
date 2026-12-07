import { Schema } from 'effect';

import { defineNativeView } from '#src/navigation/native/native-view.ts';
import { MaterialSymbol } from '#src/navigation/native/symbols/material-symbols.ts';
import { SfSymbol } from '#src/navigation/native/symbols/sf-symbols.ts';
import { Tab } from '#src/navigation/routes.ts';

const selectable = <S extends Schema.Top>(symbol: S) =>
  Schema.Struct({ default: symbol, selected: symbol });

const tabItemFields = {
  key: Tab,
  title: Schema.String,
  materialSymbol: selectable(MaterialSymbol),
};

export const TabItem = Schema.Union([
  Schema.Struct({ ...tabItemFields, role: Schema.tag('standard'), sfSymbol: selectable(SfSymbol) }),
  Schema.Struct({ ...tabItemFields, role: Schema.tag('search') }),
]).pipe(Schema.toTaggedUnion('role'));

class NativeTabSelected extends Schema.Struct({ key: Tab, counter: Schema.Int }) {}

export const navTabs = defineNativeView<
  { readonly tabs: ReadonlyArray<typeof TabItem.Type>; readonly selected: Tab },
  { readonly tabSelected: { readonly key: Tab }; readonly tabReselected: { readonly key: Tab } }
>()({
  tag: 'navigation.tabs',
  viewName: 'ViewManagerAdapter_NavTabs',
  props: {
    selected: (node, selected, host) => {
      host.set(node, 'selected', selected);
      host.set(node, 'counter', node.eventCount);
    },
  },
  events: {
    topTabSelected: (node, payload: unknown, host) => {
      if (Schema.is(NativeTabSelected)(payload)) {
        node.eventCount = payload.counter;
        host.fire(node, 'tabSelected', { key: payload.key });
      }
    },
  },
});
