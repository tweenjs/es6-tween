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
