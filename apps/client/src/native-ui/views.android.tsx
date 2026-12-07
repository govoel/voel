import { Button, Column, Host, Text, TextField, useNativeState } from '@expo/ui/jetpack-compose';
import { fillMaxSize, paddingAll } from '@expo/ui/jetpack-compose/modifiers';
import { Array, Match } from 'effect';
import { requireNativeView } from 'expo';
import { useIsFocused } from 'expo-router';
import { useEffect } from 'react';
import type { PropsWithChildren } from 'react';
import type { NativeSyntheticEvent } from 'react-native';

import { materialSeedColor } from '#src/constants/material.ts';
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
  children: React.ReactNode;
}>('VoelStack');

const Slot = requireNativeView<{ slotName: string; children: React.ReactNode }>(
  'ExpoUI',
  'SlotView'
);

export const ScreenHost = ({ children }: PropsWithChildren) => (
  <Host seedColor={materialSeedColor} style={{ flex: 1 }}>
    {children}
  </Host>
);

const Input = ({
  tree,
  dispatch,
}: Omit<TreeProps, 'tree' | 'blocked'> & { tree: Extract<Snapshot, { tag: 'input' }> }) => {
  const value = useNativeState(tree.value);
  useEffect(() => {
    value.set(tree.value);
  }, [value, tree.value]);
  return (
    <TextField
      value={value}
      onValueChange={(text) => {
        dispatch(tree.node, 'change', { value: text });
      }}>
      <TextField.Label>
        <Text>{tree.label}</Text>
      </TextField.Label>
    </TextField>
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
        <Slot key={screen.entryId} slotName={String(screen.entryId)}>
          {Array.map(screen.children, (child) => (
            <NativeTree key={child.node.id} tree={child} dispatch={dispatch} blocked={blocked} />
          ))}
        </Slot>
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
      <Column>
        {Array.map(node.children, (child) => (
          <NativeTree key={child.node.id} tree={child} dispatch={dispatch} blocked={blocked} />
        ))}
      </Column>
    )),
    Match.when({ tag: 'column' }, (node) => (
      <Column modifiers={[fillMaxSize(), paddingAll(20)]} verticalArrangement={{ spacedBy: 16 }}>
        {Array.map(node.children, (child) => (
          <NativeTree key={child.node.id} tree={child} dispatch={dispatch} blocked={blocked} />
        ))}
      </Column>
    )),
    Match.when({ tag: 'text' }, (node) => <Text>{node.value}</Text>),
    Match.when({ tag: 'button' }, (node) => (
      <Button
        onClick={() => {
          dispatch(node.node, 'press', {});
        }}>
        <Text>{node.label}</Text>
      </Button>
    )),
    Match.when({ tag: 'input' }, (node) => <Input tree={node} dispatch={dispatch} />),
    Match.exhaustive
  );
