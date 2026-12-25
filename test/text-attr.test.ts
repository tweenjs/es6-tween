/** Regression tests of the typer, attr, css and transform plug-ins. */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const packages = path.join(import.meta.dirname, '../packages');
const core = path.join(packages, 'es6-tween/dist/index.js');
const skip =
  !existsSync(core) && 'Packages are not built: run `bun run build` first';

/** Stand-in for SVG elements. */
class Svg {
  style: Record<string, unknown> = {};
  getBBox(): object {
    return { x: 3, y: 7, width: 10, height: 20 };
  }
}
// The transform plug-in looks for SVG when it is loaded
const globals = globalThis as Record<string, unknown>;
globals.window = { SVGElement: Svg };
globals.SVGGraphicsElement = Svg;

/** A plug-in, as far as these tests call it. */
interface Plugin {
  init?: unknown;
  update?: unknown;
}

/** Loads the default export of a built plug-in. */
const load = async (name: string): Promise<Plugin> =>
  skip
    ? {}
    : (
        (await import(
          path.join(packages, `es6tween-plugin-${name}/dist/${name}.js`)
        )) as { default: Plugin }
      ).default;

const attr = await load('attr');
const css = await load('css');
const transform = await load('transform');
const typer = await load('typer');
delete globals.window;
const Plugins: Record<string, unknown> = skip
  ? {}
  : ((await import(core)) as { Plugins: Record<string, unknown> }).Plugins;

/** A plug-in hook called with any state and arguments. */
type Hook = (this: object, ...args: unknown[]) => unknown;

/** Calls a hook the way the core does. */
const call = (hook: unknown, state: object, ...args: unknown[]): unknown =>
  (hook as Hook).apply(state, args);

/** Writes `attrs` to an element of the given name; returns the names written. */
const written = (attrs: object, localName = 'a'): string[] => {
  const names: string[] = [];
  const node = { localName, setAttribute: (n: string) => names.push(n) };
  call(attr.update, { node }, attrs);
  return names;
};

await test('css and attr skip only registered plug-in names', { skip }, () => {
  Plugins.marker = {};
  try {
    const style: Record<string, unknown> = {};
    const obj = JSON.parse(
      '{"marker":1,"toString":2,"x":3,"__proto__":{"a":1},"constructor":4,"prototype":5}'
    ) as object;
    call(css.update, { obj, style });
    assert.deepEqual(Object.keys(style), ['toString']);
    assert.equal(Object.getPrototypeOf(style), Object.prototype);
    assert.deepEqual(written({ marker: 1, toString: 2 }), ['toString']);
  } finally {
    delete Plugins.marker;
  }
});

await test('transform ignores inherited names and separates functions', { skip }, () => {
  const style: Record<string, unknown> = {};
  const vals = { constructor: 1, toString: 2, z: 3, rotate: 4 };
  call(transform.update, {
    node: { style },
    vals,
    is3D: true,
    isSVG: false,
    pxSuffix: 'px',
    degSuffix: 'deg'
  });
  assert.equal(style.transform, 'translate3d(0px,0px,3px) rotate(4deg) ');
});

await test('transform measures a numeric y origin from the top', { skip }, () => {
  const state: Record<string, unknown> = {
    node: new Svg(),
    object: {},
    _valuesEnd: { transformOrigin: [1, 2] }
  };
  call(transform.init, state);
  assert.deepEqual([state.cx, state.cy], [4, 9]);
});

await test('typer options without text keep the text', { skip }, () => {
  const cases: [unknown, unknown, string][] = [
    ['ab', { char: '*' }, 'ab'],
    [undefined, { randomChars: false }, 'old'],
    ['ab', { text: '' }, ''],
    ['ab', { text: 0 }, '0'],
    ['ab', { text: null }, 'ab'],
    ['ab', null, 'ab'],
    ['ab', 12, '12'],
    [{ text: null }, 'cd', 'cd']
  ];
  for (const [start, end, last] of cases) {
    const node = { innerHTML: 'old' };
    const state = { node };
    call(typer.init, state, start, end);
    for (const v of [0, 0.5, 1]) {
      call(typer.update, state, 0, 0, 0, v);
    }
    assert.equal(node.innerHTML, last, JSON.stringify([start, end]));
  }
});
