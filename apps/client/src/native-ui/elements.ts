import { Component, View } from 'effect/ui';

interface Tags<Msg> {
  readonly stack: View.ContainerBuilder<Msg, never, { pop: { index: number } }>;
  readonly screen: View.ContainerBuilder<Msg>;
  readonly column: View.ContainerBuilder<Msg>;
  readonly text: View.ElementBuilder<Msg>;
  readonly button: View.ElementBuilder<Msg, never, { press: Record<string, never> }>;
  readonly input: View.ElementBuilder<Msg, never, { change: { value: string } }>;
}

interface Elements extends View.Elements {
  readonly Tags: Tags<this['Msg']>;
  readonly Host: never;
}

export const component = Component.withElements<Elements>({
  name: 'voel',
  tags: {
    stack: new View.ContainerBuilder('stack'),
    screen: new View.ContainerBuilder('screen'),
    column: new View.ContainerBuilder('column'),
    text: new View.ElementBuilder('text'),
    button: new View.ElementBuilder('button'),
    input: new View.ElementBuilder('input'),
  },
  textParents: [],
});
