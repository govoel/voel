import { Button, Host, Text, TextField, VStack, useNativeState } from '@expo/ui/swift-ui';
import { frame, padding } from '@expo/ui/swift-ui/modifiers';
import { Array, Match } from 'effect';
import { requireNativeView } from 'expo';
import { useIsFocused } from 'expo-router';
import { useEffect } from 'react';
import type { PropsWithChildren, ReactNode } from 'react';
import type { NativeSyntheticEvent } from 'react-native';

import type { Snapshot, makeHost } from '#src/native-ui/host.ts';
import { useStack } from '#src/native-ui/stack.ts';

interface TreeProps {
  tree: Snapshot;
  dispatch: ReturnType<typeof makeHost>['dispatch'];
  blocked: boolean;
}

const StackView = requireNativeView<{
  entryIds: Array<string>;
  titles: Array<string>;
  blocked: boolean;
  active: boolean;
  onPop: (event: NativeSyntheticEvent<{ from: string; index: number }>) => void;
  onDisposed: (event: NativeSyntheticEvent<{ entryId: string }>) => void;
  children: ReactNode;
}>('VoelStack', 'VoelStackView');

const Screen = requireNativeView<{ entryId: string; children: ReactNode }>(
  'VoelStack',
  'VoelScreenView'
);

export const ScreenHost = ({ children }: PropsWithChildren) => (
  <Host style={{ flex: 1 }}>{children}</Host>
);

const Input = ({
  tree,
  dispatch,
}: Omit<TreeProps, 'tree' | 'blocked'> & { tree: Extract<Snapshot, { tag: 'input' }> }) => {
  const text = useNativeState(tree.value);
  useEffect(() => {
    text.set(tree.value);
  }, [text, tree.value]);
  return (
    <TextField
      text={text}
      placeholder={tree.label}
      onTextChange={(value) => {
        dispatch(tree.node, 'change', { value });
      }}
    />
  );
};

const Stack = ({
  tree,
  dispatch,
  blocked,
}: Omit<TreeProps, 'tree'> & { tree: Extract<Snapshot, { tag: 'stack' }> }) => {
  const stack = useStack(tree);
  const active = useIsFocused();
  return (
    <StackView
      entryIds={Array.map(stack.screens, (screen) => String(screen.entryId))}
      titles={Array.map(stack.screens, (screen) => screen.title)}
      blocked={blocked}
      active={active}
      onPop={({ nativeEvent }) => {
        const index = stack.popIndex(nativeEvent);
        if (index !== void 0) {
          dispatch(tree.node, 'pop', { index });
        }
      }}
      onDisposed={({ nativeEvent }) => {
        stack.disposed(nativeEvent.entryId);
      }}>
      {Array.map(stack.retained, (screen) => (
        <Screen key={screen.entryId} entryId={String(screen.entryId)}>
          {Array.map(screen.children, (child) => (
            <NativeTree key={child.node.id} tree={child} dispatch={dispatch} blocked={blocked} />
          ))}
        </Screen>
      ))}
    </StackView>
  );
};

export const NativeTree = ({ tree, dispatch, blocked }: TreeProps) =>
  Match.value(tree).pipe(
    Match.when({ tag: 'stack' }, (node) => (
      <Stack tree={node} dispatch={dispatch} blocked={blocked} />
    )),
    Match.when({ tag: 'screen' }, (node) => (
      <VStack>
        {Array.map(node.children, (child) => (
          <NativeTree key={child.node.id} tree={child} dispatch={dispatch} blocked={blocked} />
        ))}
      </VStack>
    )),
    Match.when({ tag: 'column' }, (node) => (
      <VStack
        alignment="leading"
        spacing={16}
        modifiers={[
          padding({ all: 20 }),
          frame({ maxWidth: Infinity, maxHeight: Infinity, alignment: 'topLeading' }),
        ]}>
        {Array.map(node.children, (child) => (
          <NativeTree key={child.node.id} tree={child} dispatch={dispatch} blocked={blocked} />
        ))}
      </VStack>
    )),
    Match.when({ tag: 'text' }, (node) => <Text>{node.value}</Text>),
    Match.when({ tag: 'button' }, (node) => (
      <Button
        onPress={() => {
          dispatch(node.node, 'press', {});
        }}>
        <Text>{node.label}</Text>
      </Button>
    )),
    Match.when({ tag: 'input' }, (node) => <Input tree={node} dispatch={dispatch} />),
    Match.exhaustive
  );
