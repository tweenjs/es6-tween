/**
 * Characterisation of `Selector`, `NodeCache`, the host shim and the export
 * list of the package entry. Pins present behaviour, known bugs included.
 */
import assert from 'node:assert/strict';
import { afterEach, test, type TestContext } from 'node:test';
import * as entry from '../packages/es6-tween/src/index.ts';
import NodeCache, { Store } from '../packages/es6-tween/src/NodeCache.ts';
import Selector, {
  type TweenNode
} from '../packages/es6-tween/src/selector.ts';
import {
  cancelAnimationFrame,
  requestAnimationFrame,
  root
} from '../packages/es6-tween/src/shim.ts';

const host = globalThis as Record<string, unknown>;

afterEach(() => {
  delete host.window;
  delete host.document;
});

/**
 * Builds a tween stand-in for the node cache.
 *
 * @param node - Node the tween is bound to
 * @param startTime - Start time of the tween
 * @returns The stand-in
 */
const tween = (node: TweenNode, startTime = 0): entry.AnyTween =>
  ({ node, _startTime: startTime }) as unknown as entry.AnyTween;

test('Selector returns null for empty input', () => {
  for (const input of [null, undefined, '']) {
    assert.equal(Selector(input), null);
    assert.equal(Selector(input, true), null);
  }
});

test('Selector resolves nodes, lists and unknown objects', () => {
  const node = { nodeType: 1 };
  const list = [node, { nodeType: 1 }];
  const plain = {};
  const tagged = Object.assign([node], { nodeType: 1 });
  assert.equal(Selector(node), node);
  assert.deepEqual(Selector(node, true), [node]);
  assert.equal(Selector(list), node);
  assert.equal(Selector(list, true), list);
  assert.equal(Selector(tagged), node);
  assert.equal(Selector(tagged, true), tagged);
  assert.equal(Selector(plain), null);
  assert.deepEqual(Selector(plain, true), []);
  assert.equal(Selector(plain, false, true), plain);
  assert.equal(Selector(plain, true, true), plain);
});

test('Selector notices a window or document installed after load', () => {
  const scope = {};
  assert.equal(Selector(scope), null);
  for (const name of ['window', 'document']) {
    host[name] = scope;
    assert.equal(Selector(scope), scope, name);
    assert.deepEqual(Selector(scope, true), [scope], name);
    delete host[name];
    assert.equal(Selector(scope), null, name);
  }
});

test('Selector hands strings to the document and lets its errors through', () => {
  assert.throws(() => Selector('.a'), ReferenceError);
  const match = { nodeType: 1 };
  const matches = [match];
  host.document = {};
  assert.equal(Selector('.a'), null);
  assert.equal(Selector('.a', true), null);
  host.document = {
    querySelector: (query: string) => (query === '.a' ? match : null),
    querySelectorAll: (query: string) => {
      if (query === '[') {
        throw new SyntaxError(query);
      }
      return matches;
    }
  };
  assert.equal(Selector('.a'), match);
  assert.equal(Selector('.b'), null);
  assert.equal(Selector('.a', true), matches);
  assert.throws(() => Selector('[', true), SyntaxError);
});

test('NodeCache passes the object through without a node', () => {
  const object = { x: 0 };
  assert.equal(NodeCache(null, object, tween({})), object);
  assert.equal(NodeCache({ nodeType: 0 }, object, tween({})), object);
});

test('NodeCache shares one id and object within a millisecond', (t: TestContext) => {
  let clock = 5000;
  t.mock.method(Date, 'now', () => clock);
  const a: TweenNode = { nodeType: 1 };
  const b: TweenNode = { nodeType: 1 };
  const c: TweenNode = { nodeType: 1 };
  const first = NodeCache(a, { x: 1, y: 2 }, tween(a));
  // Known bug: `b` is another node, but its values are merged into `a`'s.
  assert.equal(NodeCache(b, { x: 3 }, tween(b)), first);
  clock = 5001;
  assert.notEqual(NodeCache(c, { x: 4 }, tween(c)), first);
  assert.deepEqual([a.queueID, b.queueID, c.queueID], [
    'q_5000',
    'q_5000',
    'q_5001'
  ]);
  // Same start time: overlapping keys move to the end.
  assert.deepEqual(Object.keys(first), ['y', 'x']);
  assert.equal(Store.q_5000?.propNormaliseRequired, false);
  NodeCache(a, { y: 9 }, tween(a, 10));
  assert.equal(Store.q_5000?.propNormaliseRequired, true);
});

test('shim schedules a frame on a timer without requestAnimationFrame', async () => {
  assert.equal(root, globalThis);
  cancelAnimationFrame(undefined);
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
  });
});

test('the entry exports the same names and kinds', () => {
  const kinds = Object.entries(entry).map(([k, v]) => `${k}:${typeof v}`);
  assert.deepEqual(kinds.sort(), [
    'Easing:object',
    'FrameThrottle:function',
    'Interpolation:object',
    'Interpolator:function',
    'Plugins:object',
    'Selector:function',
    'Timeline:function',
    'ToggleLagSmoothing:function',
    'Tween:function',
    'add:function',
    'autoPlay:function',
    'get:function',
    'getAll:function',
    'has:function',
    'isRunning:function',
    'now:function',
    'onRequestTick:function',
    'onTick:function',
    'remove:function',
    'removeAll:function',
    'update:function',
    'utils:object'
  ]);
});
