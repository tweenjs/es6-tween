/**
 * Characterisation of `Selector`, `NodeCache`, the host shim and the export
 * list of the package entry. Pins present behaviour, known bugs included.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { afterEach, test, type TestContext } from 'node:test';
import * as entry from '../packages/es6-tween/src/index.ts';
import NodeCache, { cacheEntry } from '../packages/es6-tween/src/NodeCache.ts';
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

test('NodeCache keeps nodes of one millisecond apart', (t: TestContext) => {
  t.mock.method(Date, 'now', () => 5000);
  const a: TweenNode = { nodeType: 1 };
  const b: TweenNode = { nodeType: 1 };
  const first = NodeCache(a, { x: 1, y: 2 }, tween(a));
  assert.notEqual(NodeCache(b, { x: 3 }, tween(b)), first);
  assert.deepEqual(first, { x: 1, y: 2 });
  assert.equal(new entry.Tween(b as object, { z: 1 }).object, NodeCache(b, null, tween(b)));
});

test('NodeCache gives all tweens of one node the same object', () => {
  const a: TweenNode = { nodeType: 1 };
  const object = { x: 1, y: 2 };
  assert.equal(cacheEntry(a), undefined);
  assert.equal(NodeCache(a, object, tween(a)), object);
  // Same start time: overlapping keys move to the end.
  assert.equal(NodeCache(a, { x: 3 }, tween(a)), object);
  assert.deepEqual(Object.entries(object), [['y', 2], ['x', 3]]);
  assert.equal(cacheEntry(a)?.propNormaliseRequired, false);
  NodeCache(a, { y: 9 }, tween(a, 10));
  assert.equal(cacheEntry(a)?.propNormaliseRequired, true);
  // Nothing is left on the node that a loop over its properties would see
  assert.deepEqual(Object.keys(a), ['nodeType']);
});

test('NodeCache cannot be aimed by ids, form fields or copied nodes', () => {
  const field = { toString: () => '[object HTMLInputElement]' };
  for (const queueID of ['toString', '__proto__', 'constructor', 'same', field]) {
    const nodes = [1, 2].map(() => ({ nodeType: 1, queueID }) as TweenNode);
    const [one, two] = nodes.map((node, x) => NodeCache(node, { x }, tween(node)));
    assert.deepEqual([one, two], [{ x: 0 }, { x: 1 }]);
  }
  const node: TweenNode = { nodeType: 1 };
  const object = NodeCache(node, { x: 0 }, tween(node));
  for (const copy of [{ ...node }, Object.create(node) as TweenNode]) {
    assert.equal(cacheEntry(copy), undefined);
    assert.notEqual(NodeCache(copy, { x: 5 }, tween(copy)), object);
    assert.equal(cacheEntry(node)?.object, object);
  }
});

test('NodeCache does not keep nodes alive', () => {
  // A child process, because the collector must be exposed by a flag
  const source = `
    import { Tween, update } from ${JSON.stringify(
      new URL('../packages/es6-tween/src/index.ts', import.meta.url).href
    )};
    let ms = 0;
    Date.now = () => ms++;
    const refs = [];
    (() => {
      for (let i = 0; i < 500; i++) {
        const node = { nodeType: 1 };
        refs.push(new WeakRef(node));
        new Tween(node, { x: 0 }).to({ x: 1 }, 1).start(0);
      }
      update(5);
    })();
    setTimeout(() => {
      gc();
      console.log(refs.filter((ref) => ref.deref()).length);
    }, 5);`;
  const alive = execFileSync(
    process.execPath,
    ['--expose-gc', '--input-type=module', '-e', source],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  );
  assert.ok(Number(alive) < 50, `${alive.trim()} of 500 nodes still alive`);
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
