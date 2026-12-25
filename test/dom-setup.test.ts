/**
 * Regression tests of the transform plug-in: origins written as text.
 *
 * Run `bun run build` first.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const packages = path.join(import.meta.dirname, '../packages');
const skip =
  !existsSync(path.join(packages, 'es6-tween/dist/index.js')) &&
  'Packages are not built: run `bun run build` first';

/** An HTML element with just the members the plug-in touches. */
class StubElement {
  nodeType = 1;
  style: Record<string, unknown> = {};
  writes: string[] = [];
  setAttribute(name: string, value: string): void {
    this.writes.push(`${name}=${value}`);
  }
}
/** An SVG element with a fixed box. */
class StubSVG extends StubElement {
  getBBox(): { x: number; y: number; width: number; height: number } {
    return { x: 3, y: 7, width: 10, height: 20 };
  }
}

// The plug-in looks for the DOM when it is loaded
Object.assign(globalThis, {
  window: { SVGElement: StubSVG },
  SVGGraphicsElement: StubSVG
});

/** The hook under test. */
interface Plugin {
  init(this: object): void;
}

const transform = skip
  ? ({} as Plugin)
  : (
      (await import(
        path.join(packages, 'es6tween-plugin-transform/dist/transform.js')
      )) as { default: Plugin }
    ).default;

/**
 * Initialises the plug-in with an origin.
 *
 * @param node - Element
 * @param transformOrigin - Origin as the user gave it
 * @returns The written style and the centre of rotation
 */
const init = (node: StubElement, transformOrigin: unknown): unknown[] => {
  const state = {
    node,
    object: {},
    _valuesEnd: { transformOrigin },
    cx: 0,
    cy: 0
  };
  transform.init.call(state);
  return [node.style.transformOrigin, state.cx, state.cy];
};

await test('transform takes an origin as text', { skip }, () => {
  assert.deepEqual(init(new StubElement(), 'left top'), ['left top', 0, 0]);
  const cases: [string, number, number][] = [
    ['left top', 3, 7],
    ['top right', 13, 7],
    ['0% 0%', 3, 7],
    ['2px 4px', 5, 11],
    ['bottom', 8, 27],
    ['inherit', 8, 17]
  ];
  for (const [origin, cx, cy] of cases) {
    assert.deepEqual(
      init(new StubSVG(), origin),
      [undefined, cx, cy],
      origin
    );
  }
});

await test('transform reads parts such as 10px in a list', { skip }, () => {
  const cases: [unknown[], number, number][] = [
    [['2px', '4px'], 5, 11],
    [['2', 4], 5, 11],
    [['0%', '100%'], 3, 27],
    [['left', 'bottom'], 3, 27],
    [['nonsense'], 8, 17]
  ];
  for (const [origin, cx, cy] of cases) {
    assert.deepEqual(init(new StubSVG(), origin), [undefined, cx, cy]);
  }
  assert.deepEqual(init(new StubElement(), ['2px', 4]), ['2px 4', 0, 0]);
  // From JSON it can be anything
  for (const bad of [{}, { length: 1e13 }, true, null]) {
    assert.deepEqual(init(new StubElement(), bad), ['50% 50%', 0, 0]);
  }
});

await test('several tweens can share an end value transformOrigin', { skip }, async () => {
  const { autoPlay, Tween } = (await import(
    path.join(packages, 'es6-tween/dist/index.js')
  )) as typeof import('../packages/es6-tween/src/index.ts');
  autoPlay(false);
  for (const [origin, from, expected] of [
    ['10px 20px', '0px 0px', '10px 20px'],
    [['10px', '20px'], ['0px', '0px'], '10px 20px'],
    [[10, 20], [0, 0], '10 20']
  ] as const) {
    // With an origin of its own to start from, the core prepares both
    for (const start of [{ x: 0 }, { x: 0, transformOrigin: from }]) {
      const end = { transformOrigin: origin, x: 10, transform: 1 };
      for (let i = 0; i < 2; i++) {
        const node = new StubElement();
        const values = { ...start, transform: 0 };
        new Tween(node as unknown as Element, values)
          .to(end, 10)
          .start(0)
          .update(5);
        assert.equal(node.style.transformOrigin, expected);
        assert.equal(node.style.transform, 'translate(5px,0px) ');
      }
      assert.ok('transformOrigin' in end);
    }
  }
});
