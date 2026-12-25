/**
 * Characterisation tests of the per-property plug-ins: they pin down what the
 * plug-ins do today, bugs included, against element stubs that record writes.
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

/** A plug-in, called the way the core calls it, with any state. */
interface Plugin {
  init(this: object, ...args: unknown[]): unknown;
  update(this: object, ...args: unknown[]): unknown;
}

/** Stand-in for `Element`; the plug-ins only test `instanceof`. */
class StubElement {
  nodeType = 1;
  writes: string[] = [];
  listeners: Array<[string, (e: { type: string }) => void]> = [];
  scrollTop = 40;
  scrollLeft = 3;
  style: Record<string, unknown> = {};
  setAttribute(name: string, value: string): void {
    this.writes.push(`${name}=${value}`);
  }
  getAttribute(name: string): string | null {
    return name === 'r' ? '10' : null;
  }
  getBoundingClientRect(): { left: number; top: number } {
    return { left: 5, top: 25 };
  }
  getBBox(): { x: number; y: number; width: number; height: number } {
    return { x: 3, y: 7, width: 10, height: 20 };
  }
  addEventListener(type: string, listener: (e: { type: string }) => void): void {
    this.listeners.push([type, listener]);
  }
  set innerHTML(value: string) {
    this.writes.push(`html=${value}`);
  }
  get innerHTML(): string {
    return 'old';
  }
  set textContent(value: string) {
    this.writes.push(`text=${value}`);
  }
}
class StubSvgElement extends StubElement {}

const target = new StubElement();
// The plug-ins look for the DOM when they are loaded
Object.assign(globalThis, {
  window: { SVGElement: StubSvgElement, document: true },
  document: {
    createElement: () => ({
      style: { transform: '', WebkitPerspective: '' }
    }),
    querySelector: () => target,
    querySelectorAll: () => [target]
  },
  Element: StubElement,
  SVGGraphicsElement: StubSvgElement
});

/**
 * Loads the default export of a built plug-in.
 *
 * @param name - Name of the plug-in
 * @returns The plug-in
 */
const load = async (name: string): Promise<Plugin> =>
  skip
    ? ({} as Plugin)
    : (
        (await import(
          path.join(packages, `es6tween-plugin-${name}/dist/${name}.js`)
        )) as { default: Plugin }
      ).default;

const attr = await load('attr');
const css = await load('css');
const transform = await load('transform');
const typer = await load('typer');
const keyframe = await load('keyframe');
const event = await load('event');
const scroll = await load('scroll');
const scrollFast = await load('scrollfast');
const three = await load('three');

await test('attr reads missing start values and writes strings', { skip }, () => {
  const node = new StubElement();
  const state = { node, _valuesStart: {} as Record<string, unknown> };
  attr.init.call(state, undefined, { r: 40, fill: 'red' }, 'attr');
  assert.deepEqual(state._valuesStart.attr, { r: '10', fill: null });
  attr.update.call(state, {
    r: 1.5,
    fill: null,
    x: 1,
    rotate: 2,
    attr: 3,
    constructor: 4,
    onclick: 'f()'
  });
  // Transform and plug-in names are skipped; event handlers are not
  assert.deepEqual(node.writes, ['r=1.5', 'fill=null', 'x=1', 'onclick=f()']);
});

await test('css copies values to the style', { skip }, () => {
  assert.equal(css.init.call({ node: null }), false);
  const style: Record<string, unknown> = {};
  const state = {
    node: { style },
    object: { opacity: 0.5, width: '2px', x: 1, scrollTop: 2, css: 1 }
  };
  css.init.call(state);
  css.update.call(state);
  assert.deepEqual(style, { opacity: 0.5, width: '2px' });
});

await test('transform builds HTML and SVG strings', { skip }, () => {
  const run = (
    node: StubElement,
    object: object,
    end: object = {}
  ): unknown[] => {
    const state = { node, object, _valuesEnd: end };
    transform.init.call(state);
    transform.update.call(state);
    return [node.style.transformOrigin, node.style.transform, ...node.writes];
  };
  const values = { x: -0.55, y: NaN, rotate: 12.345, scale: -0.0004, skewX: 2 };
  assert.deepEqual(run(new StubElement(), values), [
    '50% 50%',
    'translate(-0.5px,0px) rotate(12.34deg) scale(0) skewX(2) '
  ]);
  const node = new StubElement();
  node.style.perspective = '';
  // No space after `translate3d(…)`: present behaviour
  assert.deepEqual(run(node, { x: 1e300, z: '7', rotate: -0.009 }), [
    '50% 50%',
    'translate3d(0px,0px,7px)rotate(0deg) '
  ]);
  // A numeric `y` origin is added to the left edge: present behaviour
  assert.deepEqual(
    run(
      new StubSvgElement(),
      { x: 214748364.8, y: 1, rotate: 90 },
      { transformOrigin: [1, 2] }
    ),
    [
      undefined,
      undefined,
      'transform=translate(-214748364.8,1) rotate(90 4 5) '
    ]
  );
});

await test('typer writes markup, number writes text', { skip }, async () => {
  const random = Math.random;
  // Index 0 of the random characters is `0`
  Math.random = () => 0;
  try {
    const node = new StubElement();
    const state = { node };
    typer.init.call(state, undefined, '<b>a😀</b>');
    for (const v of [0, 0.35, 0.5, 1]) {
      typer.update.call(state, 0, 0, 0, v);
    }
    // Through `innerHTML`, cut between UTF-16 code units
    assert.deepEqual(node.writes, [
      'html=old',
      'html=<b>0_',
      'html=<b>a\ud83d0_',
      'html=<b>a😀</b>'
    ]);
    typer.init.call(state, '', { char: '*' });
    assert.throws(() => typer.update.call(state, 0, 0, 0, 0.5), TypeError);
  } finally {
    Math.random = random;
  }
  const { number } = (await import(
    path.join(packages, 'es6tween-plugin-typer/dist/typer.js')
  )) as { number: Plugin };
  const node = new StubElement();
  const state = { node };
  number.init.call(state, '1', 3);
  number.update.call(state, 0, 0, 0, 0.5);
  assert.deepEqual(node.writes, ['text=2']);
});

await test('keyframe applies the segment of the progress', { skip }, () => {
  const object: Record<string, unknown> = { x: 0 };
  const state = { object, _duration: 1000 };
  const frames: Record<string, object> = {
    '500ms': { x: 100, easing: (k: number) => k * k },
    '100%': { x: 200 }
  };
  keyframe.init.call(state, undefined, frames);
  // The user's object is rewritten
  assert.deepEqual(frames, { '0.5': { x: 100 }, '1': { x: 200 } });
  const at = (t: number): unknown => {
    keyframe.update.call(state, 0, 0, 0, t);
    return object.x;
  };
  assert.deepEqual([at(0.25), at(0.75), at(1)], [25, 150, 200]);
  // Progress 0 writes nothing
  assert.equal(at(0), 200);
});

await test('event listeners stay attached', { skip }, () => {
  const node = new StubElement();
  const seen: unknown[] = [];
  const tween = {
    node,
    object: {},
    isPlaying: () => false,
    _duration: 10,
    _delayTime: 0,
    _repeat: 0,
    _easingFunction: (k: number) => k
  };
  const actions = {
    click: { action: (e: { type: string }) => seen.push(e.type) }
  };
  assert.equal(event.init.call({ ...tween, node: null }, {}, {}), undefined);
  assert.equal(event.init.call(tween, undefined, actions), false);
  assert.equal(event.init.call(tween, undefined, actions), false);
  // Nothing removes them, and every `init` adds more
  assert.deepEqual(
    node.listeners.map(([type]) => type),
    ['click', 'click']
  );
  assert.deepEqual(seen, []);
});

await test('scroll writes the scroll position', { skip }, () => {
  const node = new StubElement();
  const state = { node };
  scroll.init.call(state, undefined, 100, 'scrollTop');
  scroll.update.call(state, 0, 0, 0, 0.5, 0.5, 'scrollTop');
  assert.equal(node.scrollTop, 70);
  scroll.init.call(state, 0, '#top', 'scrollLeft');
  scroll.update.call(state, 0, 0, 0, 1, 1, 'scrollLeft');
  assert.equal(node.scrollLeft, 5);
});

await test('scrollfast translates by the node offsets', { skip }, () => {
  const node = Object.assign(new StubElement(), { scrollY: 30 });
  const state = { node, efv: 0 };
  scrollFast.init.call(state, 0, 100, 'scrollY');
  scrollFast.update.call(state);
  // The tweened values are not used
  assert.equal(state.efv, -92);
  assert.equal(node.style.transform, 'translate3d(0px,-30px,0px)');
});

await test('three writes vectors but not numeric rotation', { skip }, () => {
  const mesh = { position: { x: 0, y: 0 }, rotation: 0 };
  const state = { node: mesh, object: {}, _valuesEnd: {} };
  three.init.call(
    state,
    undefined,
    { position: { x: 100, y: 50 }, rotation: 2 },
    'pixi'
  );
  three.update.call(state, {}, undefined, {}, 0.5);
  assert.deepEqual(mesh, { position: { x: 50, y: 25 }, rotation: 0 });
});
