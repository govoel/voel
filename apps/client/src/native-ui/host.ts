// The Renderer.Host callbacks are synchronous; invalid vocabulary is a programming error.
/* oxlint-disable effecttsgo/schema-sync */
import { Array, Record, Schema } from 'effect';
import { Renderer } from 'effect/ui';

const Tag = Schema.Literals(['root', 'stack', 'screen', 'column', 'text', 'button', 'input']);

// Only the properties our client currently renders cross this boundary.
const Properties = Schema.Union([
  Schema.Struct({ tag: Schema.Literal('stack') }),
  Schema.Struct({ tag: Schema.Literal('screen'), entryId: Schema.Int, title: Schema.String }),
  Schema.Struct({ tag: Schema.Literal('column') }),
  Schema.Struct({ tag: Schema.Literal('text'), value: Schema.String }),
  Schema.Struct({ tag: Schema.Literal('button'), label: Schema.String }),
  Schema.Struct({ tag: Schema.Literal('input'), value: Schema.String, label: Schema.String }),
]);

class Node {
  public parent: Node | undefined = void 0;
  public children: Array<Node> = [];
  public props = new Map<string, unknown>();
  public events: Renderer.Events | undefined = void 0;
  public readonly tag: typeof Tag.Type;
  public readonly id: number;

  public constructor({ tag, id }: { tag: typeof Tag.Type; id: number }) {
    this.tag = tag;
    this.id = id;
  }
}

export type Snapshot = typeof Properties.Type & {
  readonly node: Node;
  readonly children: ReadonlyArray<Snapshot>;
};

export const makeHost = () => {
  let nextId = 0;
  const makeNode = (tag: typeof Tag.Type) => {
    nextId += 1;
    return new Node({ tag, id: nextId });
  };
  const root = makeNode('root');
  const listeners = new Set<() => void>();
  let snapshot: { readonly trees: ReadonlyArray<Snapshot>; readonly blocked: boolean } = {
    trees: [],
    blocked: false,
  };

  const detach = (node: Node) => {
    if (node.parent !== void 0) {
      node.parent.children.splice(node.parent.children.indexOf(node), 1);
      node.parent = void 0;
    }
  };

  const capture = (node: Node): Snapshot => ({
    ...Schema.decodeUnknownSync(Properties)({ ...Record.fromEntries(node.props), tag: node.tag }),
    node,
    children: Array.map(node.children, capture),
  });

  const host = {
    createElement: (tag) => makeNode(Schema.decodeUnknownSync(Tag)(tag)),
    createText: (value) => {
      const text = makeNode('text');
      text.props.set('value', value);
      return text;
    },
    setText: (node, value) => {
      node.props.set('value', value);
    },
    setAttr: () => {
      throw new Error('Native UI uses properties, not attributes');
    },
    setProp: (node, name, value) => {
      if (value === void 0) {
        node.props.delete(name);
      } else {
        node.props.set(name, value);
      }
    },
    insertBefore: (parent, node, ref) => {
      if (node === ref) {
        return;
      }
      detach(node);
      const index = ref !== void 0 ? parent.children.indexOf(ref) : parent.children.length;
      if (index < 0) {
        throw new Error('Native UI reference is not a child');
      }
      parent.children.splice(index, 0, node);
      node.parent = parent;
    },
    remove: detach,
    parentOf: (node) => node.parent,
    nextOf: (node) => {
      const siblings = node.parent?.children;
      return siblings?.[siblings.indexOf(node) + 1];
    },
    // oxlint-disable-next-line eslint/max-params -- Renderer.Host protocol
    setEvents: (node, handlers, dispatch, options) => {
      node.events = { handlers, dispatch, options };
    },
    elements: ['voel'],
    controlled: new Set(['value']),
    runsMounts: false,
    commit: () => {
      snapshot = { ...snapshot, trees: Array.map(root.children, capture) };
      listeners.forEach((listener) => {
        listener();
      });
    },
  } satisfies Renderer.Host<Node>;

  return {
    root,
    layer: Renderer.layer(host),
    getSnapshot: () => snapshot,
    setBlocked: (blocked: boolean) => {
      snapshot = { ...snapshot, blocked };
      listeners.forEach((listener) => {
        listener();
      });
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispatch: (node: Node, event: string, payload: unknown) => {
      // Ignore callbacks from removed screens, and controls on covered screens.
      let at = node;
      while (at.parent !== void 0) {
        if (at.parent.tag === 'stack' && at !== at.parent.children.at(-1)) {
          return;
        }
        at = at.parent;
      }
      if (at !== root) {
        return;
      }
      const handler = node.events?.handlers[event];
      if (handler !== void 0) {
        node.events?.dispatch(event, handler, payload);
      }
    },
  };
};
