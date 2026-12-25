/**
 * Regression tests of the fixes in the event, scroll, scrollfast, keyframe and
 * three plug-ins. They run the plug-ins through real tweens, from source:
 *
 * `node --conditions=source --test test/plugins-fixes.test.ts`
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const packages = path.join(import.meta.dirname, '../packages');
const skip =
  !existsSync(path.join(packages, 'es6-tween/dist/index.js')) &&
  'Packages are not built: run `bun run build` first';

/** Element stand-in with a rectangle that the tests choose. */
class StubElement {
  nodeType = 1;
  scrollTop = 0;
  scrollLeft = 0;
  clientTop = 0;
  clientLeft = 0;
  rect = { left: 0, top: 0 };
  style: Record<string, unknown> = {};
  listeners = new Map<string, Set<(e: { type: string }) => void>>();
  getBoundingClientRect(): { left: number; top: number } {
    return this.rect;
  }
  addEventListener(type: string, listener: (e: { type: string }) => void): void {
    const set = this.listeners.get(type) ?? new Set();
    // A real element ignores a second registration; count it instead
    assert.ok(!set.has(listener), 'listener added twice');
    this.listeners.set(type, set.add(listener));
  }
  removeEventListener(
    type: string,
    listener: (e: { type: string }) => void
  ): void {
    this.listeners.get(type)?.delete(listener);
  }
  count(): number {
    let total = 0;
    for (const set of this.listeners.values()) total += set.size;
    return total;
  }
  fire(type: string): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener.call(this, { type });
    }
  }
}

const targets: Record<string, StubElement> = {};
// The core takes its timers from `window` when there is one
Object.assign(globalThis, {
  window: globalThis,
  document: {
    createElement: () => ({
      style: { transform: '', WebkitPerspective: '' }
    }),
    querySelector: (selector: string) => targets[selector] ?? null,
    querySelectorAll: () => []
  },
  Element: StubElement
});

/** The parts of a tween the tests drive. */
interface AnyTween {
  to(to: object, params?: number | object): AnyTween;
  start(time?: number): AnyTween;
  stop(): AnyTween;
  pause(): AnyTween;
  restart(): AnyTween;
  update(time: number): boolean;
  once(event: string, callback: () => void): AnyTween;
  reassignValues(time: number): AnyTween;
}
type TweenClass = new (node: object, object?: object) => AnyTween;

/**
 * Loads the built core and the built plug-ins.
 *
 * @returns The `Tween` class
 */
const load = async (): Promise<TweenClass> => {
  if (skip) return undefined as unknown as TweenClass;
  for (const name of ['event', 'scroll', 'scrollfast', 'keyframe', 'three']) {
    await import(
      path.join(packages, `es6tween-plugin-${name}/dist/${name}.js`)
    );
  }
  const core = (await import(
    path.join(packages, 'es6-tween/dist/index.js')
  )) as { Tween: TweenClass };
  return core.Tween;
};
const Tween = await load();

/** A tween with an animated value and a `click` action. */
const interactive = (node: StubElement): AnyTween =>
  new Tween(node, { x: 0 }).to(
    { x: 10, event: { click: { x: 5 } } },
    { duration: 100 }
  );

await test('event keeps its listeners after the tween completes', { skip }, () => {
  const node = new StubElement();
  const tween = interactive(node).start(0);
  tween.update(50);
  assert.equal(node.count(), 1);
  tween.update(100);
  assert.equal(node.count(), 1);
  // Running again adds no second one
  tween.start(200);
  tween.update(250);
  tween.update(300);
  tween.restart();
  tween.restart();
  assert.equal(node.count(), 1);
  // It has completed since, so `stop` has nothing to end but the listeners
  tween.start(400);
  tween.update(500);
  tween.stop();
  assert.equal(node.count(), 0);
  tween.restart();
  assert.equal(node.count(), 1);
});

await test('event removes its listeners on stop', { skip }, () => {
  const node = new StubElement();
  const tween = new Tween(node, {})
    .to({ event: { click: { x: 5 }, focus: { x: 1 } } }, 100)
    .start(0);
  tween.update(1);
  assert.equal(node.count(), 2);
  tween.stop();
  assert.equal(node.count(), 0);
  tween.start(10);
  tween.update(11);
  assert.equal(node.count(), 2);
  // A handled event pauses the tween; `stop` still removes the listeners
  node.fire('click');
  assert.equal(node.count(), 2);
  tween.stop();
  assert.equal(node.count(), 0);
});

await test('event keeps working after a `once` listener', { skip }, () => {
  const node = new StubElement();
  const tween = interactive(node);
  tween.once('complete', () => {}).start(0);
  tween.update(100);
  tween.start(200);
  tween.update(250);
  tween.update(300);
  assert.equal(node.count(), 1);
  tween.stop();
  assert.equal(node.count(), 0);
  // What a timeline does on repeat
  tween.reassignValues(400);
  assert.equal(node.count(), 1);
});

await test('scroll to an element adds the scroll offset', { skip }, () => {
  const node = new StubElement();
  node.scrollTop = 200;
  node.scrollLeft = 30;
  node.rect = { left: 10, top: 40 };
  node.clientTop = 2;
  const target = new StubElement();
  target.rect = { left: 110, top: 342 };
  targets['#a'] = target;
  const tween = new Tween(node, { scrollTop: 200, scrollLeft: 30 })
    .to({ scrollTop: '#a', scrollLeft: target }, 100)
    .start(0);
  tween.update(100);
  // 342 - 40 - 2 + 200 and 110 - 10 + 30, each on its own axis
  assert.deepEqual([node.scrollTop, node.scrollLeft], [500, 130]);
});

await test('scroll of the root element uses its own offset', { skip }, () => {
  const root = new StubElement();
  root.scrollTop = 200;
  root.rect = { left: 0, top: -200 };
  Object.assign((globalThis as { document: object }).document, {
    scrollingElement: root
  });
  const target = new StubElement();
  target.rect = { left: 0, top: 100 };
  const tween = new Tween(root, { scrollTop: 200 })
    .to({ scrollTop: target }, 100)
    .start(0);
  tween.update(100);
  assert.equal(root.scrollTop, 300);
});

await test('scrollfast follows the tween on both axes', { skip }, () => {
  const node = new StubElement();
  node.rect = { left: 8, top: 8 };
  const target = new StubElement();
  target.rect = { left: 58, top: 208 };
  const tween = new Tween(node, { scrollX: 0, scrollY: 0 })
    .to({ scrollX: target, scrollY: 100 }, 100)
    .start(0);
  tween.update(50);
  assert.equal(node.style.transform, 'translate3d(-25px,-50px,0px)');
  tween.update(100);
  assert.equal(node.style.transform, 'translate3d(-50px,-100px,0px)');
});

await test('keyframe positions are sorted', { skip }, () => {
  const node = { x: 0 };
  const tween = new Tween(node)
    .to(
      { keyframe: { '75%': { x: 75 }, '50%': { x: 50 }, '25%': { x: 25 } } },
      100
    )
    .start(0);
  const seen = [10, 30, 60].map((time) => {
    tween.update(time);
    return node.x;
  });
  assert.deepEqual(seen, [10, 30, 60]);
});

await test('keyframe leaves the user object alone', { skip }, () => {
  const square = (k: number): number => k * k;
  const frames = {
    '50%': { x: 100, label: '10px', scaleX: [1, 2] },
    '100%': { x: 0, label: '20px', scaleX: 3, easing: square }
  };
  const before = structuredClone({ ...frames, '100%': undefined });
  for (let run = 0; run < 2; run++) {
    const node = { x: 0, label: '0px', scaleX: 1 };
    const tween = new Tween(node).to({ keyframe: frames }, 100).start(0);
    tween.update(75);
    // The easing belongs to the segment that ends at its keyframe
    assert.equal(node.x, 75, `run ${run}`);
    assert.equal(node.label, '12.5px');
  }
  assert.deepEqual(structuredClone({ ...frames, '100%': undefined }), before);
  assert.equal(frames['100%'].easing, square);
  assert.equal(frames['100%'].label, '20px');
});

await test('keyframe returns to the start when reversed', { skip }, () => {
  const node = { x: 0 };
  const tween = new Tween(node)
    .to(
      { keyframe: { '0%': { x: 5 }, '100%': { x: 100 } } },
      { duration: 100, repeat: 1, yoyo: true }
    )
    .start(0);
  tween.update(50);
  tween.update(100);
  assert.equal(node.x, 100);
  tween.update(200);
  assert.equal(node.x, 5);
});

await test('keyframe cannot replace the prototype', { skip }, () => {
  const node: Record<string, unknown> = { x: 0 };
  const frames = JSON.parse(
    '{"0%":{"x":0,"__proto__":{"a":1}},"100%":{"x":1,"__proto__":{"a":2}}}'
  ) as object;
  new Tween(node).to({ keyframe: frames }, 100).start(0).update(50);
  assert.equal(Object.getPrototypeOf(node), Object.prototype);
  assert.equal(node.x, 0.5);
});

await test('three writes numeric rotation', { skip }, () => {
  const mesh = { position: { x: 0, y: 0 }, rotation: 1 };
  new Tween(mesh).to({ pixi: { rotation: 3 } }, 100).start(0).update(50);
  assert.equal(mesh.rotation, 2);
  // The same with the object bound through a list
  new Tween([mesh], { pixi: {} })
    .to({ pixi: { rotation: 4 } }, 100)
    .start(0)
    .update(50);
  assert.equal(mesh.rotation, 3);
});

await test('three cannot replace a vector prototype', { skip }, () => {
  const mesh = { position: { x: 0, y: 0, z: 0 } };
  const values = JSON.parse(
    '{"position":{"x":1,"y":1,"z":1,"__proto__":{"a":1}}}'
  ) as object;
  const start = JSON.parse(
    '{"position":{"x":0,"y":0,"z":0,"__proto__":{"a":2}}}'
  ) as object;
  new Tween([mesh], { three: start })
    .to({ three: values }, 100)
    .start(0)
    .update(50);
  assert.equal(Object.getPrototypeOf(mesh.position), Object.prototype);
  assert.equal(mesh.position.x, 0.5);
});

await test('keyframe positions may have a decimal point', { skip }, () => {
  const run = (frames: object, times: number[]): unknown[] => {
    const node = { x: 0 };
    const tween = new Tween(node).to({ keyframe: frames }, 100).start(0);
    return times.map((time) => {
      tween.update(time);
      assert.deepEqual(Object.keys(node), ['x']);
      return node.x;
    });
  };
  const half = { '0.5': { x: 10 }, '1': { x: 40 } };
  assert.deepEqual(run(half, [25, 50, 75]), [5, 10, 25]);
  // The same keyframes a second time: the core has rewritten the object
  assert.deepEqual(run(half, [25, 50, 75]), [5, 10, 25]);
  const percent = { '.5': { x: 10 }, '99.5%': { x: 0 }, '100%': { x: 1 } };
  assert.deepEqual(run(percent, [50, 100]), [10, 1]);
  const times = { '0.05sec': { x: 10 }, '100%': { x: 0 } };
  assert.deepEqual(run(times, [25, 50, 75]), [5, 10, 5]);
  assert.deepEqual(run({ '50.0ms': { x: 10 }, '100%': { x: 0 } }, [25]), [5]);
});

await test('keyframe keeps nested objects under numeric names', { skip }, () => {
  const node = [{ a: 0 }, { a: 0 }];
  new Tween({ list: node, 0: { a: 0 } })
    .to({ keyframe: { '100%': { 0: { a: 10 } } } }, 100)
    .start(0)
    .update(50);
  const object = [{ a: 0 }];
  new Tween(object)
    .to({ keyframe: { '1': { 0: { a: 10 } } } }, 100)
    .start(0)
    .update(50);
  assert.equal(object[0]!.a, 5);
});

await test('an empty keyframe needs no object to tween', { skip }, () => {
  const tween = new Tween({}).to({ keyframe: { '0.5': {} } }, 100);
  Object.assign(tween, { object: undefined });
  assert.doesNotThrow(() => tween.start(0).update(50));
});

await test('scroll and scrollfast take relative values', { skip }, () => {
  const node = new StubElement();
  node.scrollTop = 40;
  node.scrollLeft = 30;
  const tween = new Tween(node, { scrollTop: 40, scrollLeft: 30 })
    .to({ scrollTop: '+=100', scrollLeft: '-=10' }, 100)
    .start(0);
  tween.update(50);
  assert.deepEqual([node.scrollTop, node.scrollLeft], [90, 25]);
  tween.update(100);
  assert.deepEqual([node.scrollTop, node.scrollLeft], [140, 20]);
  const moved = new StubElement();
  new Tween(moved, { scrollY: 10 })
    .to({ scrollY: '+=100' }, 100)
    .start(0)
    .update(50);
  assert.equal(moved.style.transform, 'translate3d(0px,-60px,0px)');
});

await test('scrollfast writes the style once per frame', { skip }, () => {
  const node = new StubElement();
  const written: unknown[] = [];
  node.style = {
    set transform(value: string) {
      written.push(value);
    }
  };
  const tween = new Tween(node, { scrollY: 0, scrollX: 0 })
    .to({ scrollY: 100, scrollX: 10 }, 100)
    .start(0);
  tween.update(50);
  assert.deepEqual(written, ['translate3d(-5px,-50px,0px)']);
  // New end values in another order: no axis is left a frame behind
  tween.to({ scrollX: 10, scrollY: 100 }, 100).update(100);
  assert.equal(written.at(-1), 'translate3d(-10px,-100px,0px)');
});

await test('three takes null vectors and missing values', { skip }, () => {
  const mesh = { position: null, rotation: { x: 0 } };
  new Tween(mesh)
    .to({ three: { position: { x: 1 }, rotation: { x: 2 } } }, 100)
    .start(0)
    .update(50);
  assert.equal(mesh.position, null);
  assert.equal(mesh.rotation.x, 1);
  const other = { position: { x: 1 } };
  new Tween(other)
    .to({ three: { position: null } }, 100)
    .start(0)
    .update(50);
  new Tween(other).to({ three: null }, 100).start(0).update(50);
  // Start values beside a plain object leave the core without an object
  new Tween(other, { three: {} })
    .to({ three: { position: { x: 5 } } }, 100)
    .start(0)
    .update(50);
  assert.equal(other.position.x, 1);
});
