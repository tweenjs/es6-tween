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

await test('attr never writes event handlers or srcdoc', { skip }, () => {
  assert.deepEqual(
    written({ onclick: 'a()', OnError: 'a()', ONLOAD: 1, SrcDoc: 'x', r: 1 }),
    ['r']
  );
});

await test('attr never writes script URLs', { skip }, () => {
  const urls = [
    'javascript:a()',
    ' \u0000JavaScript:a()',
    'java\tscr\nip\rt:a()',
    'j\u007fava\u0085script :a()',
    'data:text/html,<script>a()</script>',
    'DATA: Text/HTML;base64,PHA+',
    'data:application/xhtml+xml,x'
  ];
  const names = [
    'href',
    'HREF',
    'xlink:href',
    'xl:href',
    'src',
    'action',
    'formAction',
    'data',
    'to',
    'from',
    'by',
    'values'
  ];
  for (const url of urls) {
    for (const name of names) {
      assert.deepEqual(written({ [name]: url }), [], `${name} ${url}`);
    }
  }
  assert.deepEqual(written({ values: '#a; javascript:a()' }), []);
});

await test('attr blocks every URL of a script element', { skip }, () => {
  for (const name of ['src', 'href', 'xlink:href']) {
    assert.deepEqual(written({ [name]: '/a.js' }, 'script'), []);
    assert.deepEqual(written({ [name]: 'data:,a()' }, 'script'), []);
  }
});

await test('attr blocks SVG and XML documents only where they run', { skip }, () => {
  const src = { src: 'data:image/svg+xml,<svg/>' };
  assert.deepEqual(written(src, 'img'), ['src']);
  for (const element of ['iframe', 'frame', 'object', 'embed']) {
    assert.deepEqual(written(src, element), []);
  }
});

await test('attr keeps writing ordinary values', { skip }, () => {
  const attrs = {
    href: 'https://example.com/?q=javascript:',
    src: 'data:image/png;base64,AA==',
    action: '/javascript',
    data: 'javascript',
    title: 'javascript:a()',
    'data-on': 'x',
    values: '1;2;3',
    d: 'M0 0',
    constructor: 'c',
    toString: 't'
  };
  assert.deepEqual(written(attrs), Object.keys(attrs));
});

await test('attr checks the string it writes', { skip }, () => {
  let calls = 0;
  const values: string[] = [];
  const node = {
    localName: 'a',
    setAttribute: (_: string, v: string) => values.push(v)
  };
  const href = { toString: () => (calls++ ? 'javascript:a()' : '/ok') };
  call(attr.update, { node }, { href });
  assert.deepEqual(values, ['/ok']);
});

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

await test('css does not write to a form field named style', { skip }, () => {
  // `<form><fieldset name="style">`: the field hides the style of the form
  const field = { nodeType: 1 };
  const style = {};
  const before = globals.HTMLElement;
  globals.HTMLElement = class {
    get style(): object {
      return style;
    }
  };
  try {
    const state = { node: { style: field }, object: { innerHTML: '<img>' } };
    call(css.init, state);
    call(css.update, state);
  } finally {
    globals.HTMLElement = before;
  }
  assert.deepEqual(field, { nodeType: 1 });
  assert.deepEqual(style, { innerHTML: '<img>' });
});

await test('attr leaves base alone and blocks documents in use', { skip }, () => {
  assert.deepEqual(written({ href: 'https://example.com/' }, 'base'), []);
  assert.deepEqual(written({ target: '_top' }, 'base'), ['target']);
  for (const name of ['href', 'xlink:href']) {
    const url = 'data:image/svg+xml,<svg id="a"/>#a';
    assert.deepEqual(written({ [name]: url }, 'use'), []);
    assert.deepEqual(written({ [name]: '#a' }, 'use'), [name]);
  }
});
