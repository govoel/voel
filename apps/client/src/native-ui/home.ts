import { Schema } from 'effect';
import { Command, Route, Router, RouterStack, UiSchema } from 'effect/ui';

import { component } from '#src/native-ui/elements.ts';

export const HomeRoute = Route.union({
  Home: Route.make('/'),
  Details: Route.make('/details'),
});

const HomeMessage = UiSchema.TaggedEnum({
  Edited: { value: Schema.String },
  OpenDetails: {},
});

const Home = component({
  name: 'Home',
  model: Schema.Struct({ note: Schema.String }),
  message: HomeMessage,
}).make({
  init: () => ({ note: '' }),
  update: {
    Edited: ($, { value }) => $.set({ note: value }),
    OpenDetails: ($) => $.run(Router.push(HomeRoute, HomeRoute.Details()).pipe(Command.asNoop)),
  },
  view: (h, model) =>
    h.column.children(
      h.text.prop('value', 'Home'),
      h.input
        .props({ label: 'Note', value: model.note })
        .on('change', ({ value }) => HomeMessage.Edited({ value })),
      h.button.prop('label', 'Details').on('press', HomeMessage.OpenDetails())
    ),
});

const DetailsMessage = UiSchema.TaggedEnum({ Back: {}, ToggleBlocked: {} });

const Details = component({
  name: 'HomeDetails',
  model: Schema.Boolean,
  message: DetailsMessage,
}).make({
  init: () => false,
  update: {
    Back: ($) => $.run(Router.Back.make().pipe(Command.asNoop)),
    ToggleBlocked: ($) => $.set(!$.model),
  },
  subscriptions: ({ model }) => (model ? [Router.blocked('home-details')] : []),
  view: (h, blocked) =>
    h.column.children(
      h.text.prop('value', 'Native navigation, Effect state.'),
      h.button
        .prop('label', blocked ? 'Allow navigation' : 'Block navigation')
        .on('press', DetailsMessage.ToggleBlocked()),
      h.button.prop('label', 'Back').on('press', DetailsMessage.Back())
    ),
});

const Message = UiSchema.TaggedEnum({
  Navigated: { navigation: RouterStack.Navigation(HomeRoute) },
  Popped: { index: Schema.Int },
});

export const HomeStack = component({
  name: 'HomeStack',
  props: Schema.Struct({ stack: RouterStack.Stack(HomeRoute) }),
  model: RouterStack.Stack(HomeRoute),
  message: Message,
}).make({
  init: ($) => $.props.stack,
  update: {
    Navigated: ($, { navigation }) => $.set(RouterStack.follow(HomeRoute, $.model, navigation)),
    Popped: ($, { index }) =>
      $.run(Router.Retry.make({ attempt: { _tag: 'Go', index } }).pipe(Command.asNoop)),
  },
  subscriptions: ({ model }) => [
    RouterStack.subscription(HomeRoute, model, (navigation) => Message.Navigated({ navigation })),
  ],
  view: (h, stack) =>
    h.stack
      .on('pop', ({ index }) => Message.Popped({ index }))
      .children(
        RouterStack.Screens(h, {
          entries: stack,
          screen: (s, { id, route }) =>
            s
              .el('screen')
              .props({ entryId: id, title: route._tag })
              .children(
                HomeRoute.match(route, {
                  Home: () => Home(s, { key: 'home' }),
                  Details: () => Details(s, { key: 'details' }),
                })
              ),
        })
      ),
});
