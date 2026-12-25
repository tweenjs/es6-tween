/**
 * Pins down what the DOM/SVG renderer writes, using stub elements that record
 * every write. Some expectations describe known oddities (marked "quirk"):
 * they are here to make a change of behaviour visible, not to bless it.
 *
 * Run `bun run build` first: the package is loaded from its `dist`.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

/** Values of a tween, by property. */
type Values = Record<string, unknown>;

/** A tween as the renderer sees it. */
interface Host extends Values {
  /** Element being rendered */
  node: unknown;
  /** Object holding the tweened values */
  object: Values;
}

/** The renderer hooks, called with a {@link Host} as `this`. */
interface Renderer {
  /** Prepares the node */
  init(this: Host, object: Values, start: Values, end: Values | null): unknown;
  /** Writes one frame */
  update(this: Host, object: Values, t: number): void;
  /** Changes the transform origin */
  setOrigin(this: Host, origin: string): unknown;
}

/** What the tests use of the core. */
interface Core {
  /** Plug-ins by property */
  Plugins: Record<string, unknown>;
  /** Tween class */
  Tween: {
    /** Registered renderer */
    Renderer: unknown;
    new (
      node: unknown,
      values: Values
    ): {
      to(values: Values, duration: number): { start(time: number): unknown };
    };
  };
  /** Advances every tween */
  update(time: number): unknown;
}

const packages = path.join(import.meta.dirname, '../packages');
const entry = path.join(packages, 'es6tween-plugin-render/dist/render.js');
const skip = !existsSync(entry) && 'dist is missing: run `bun run build` first';

/** Writes recorded since the last {@link render} call. */
const writes: string[] = [];

/**
 * Creates a style that records what is written to it. Like the style of
 * today's browsers it has both the plain and the `Webkit` names.
 *
 * @returns The style
 */
const createStyle = (): Values => {
  const style: Values = {};
  Object.defineProperty(style, 'setProperty', {
    value: (name: string, value: unknown): void => {
      writes.push(`setProperty ${name}=${String(value)}`);
    }
  });
  for (const name of [
    'transform',
    'WebkitTransform',
    'transformOrigin',
    'WebkitTransformOrigin',
    'perspective',
    'WebkitPerspective',
    'filter',
    'WebkitFilter',
    'display',
    'visibility',
    'WebkitTextStrokeWidth'
  ]) {
    style[name] = '';
  }
  return new Proxy(style, {
    set(target, name, value): boolean {
      writes.push(`${String(name)}=${String(value)}`);
      target[String(name)] = value;
      return true;
    }
  });
};

/** Element that records attribute, scroll and style writes. */
class StubElement {
  /** Marks the stub as a DOM element for the core */
  nodeType = 1;
  /** Recording style */
  style: Values = createStyle();
  /** Layout width */
  offsetWidth = 200;
  /** Layout height */
  offsetHeight = 100;
  /** Attributes set so far */
  attributes: Map<string, string> = new Map();

  /** @param value - Scroll offset to record */
  set scrollTop(value: number) {
    writes.push(`scrollTop=${value}`);
  }

  /**
   * Records an attribute.
   *
   * @param name - Attribute name
   * @param value - Attribute value
   */
  setAttribute(name: string, value: string): void {
    writes.push(`@${name}=${value}`);
    this.attributes.set(name, value);
  }

  /**
   * Reads an attribute.
   *
   * @param name - Attribute name
   * @returns Its value, or `null`
   */
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  /**
   * Records the removal of an attribute.
   *
   * @param name - Attribute name
   */
  removeAttribute(name: string): void {
    writes.push(`-@${name}`);
    this.attributes.delete(name);
  }
}

/** Stub of an HTML element. */
class StubHTML extends StubElement {}
/** Stub of an SVG graphics element. */
class StubSVG extends StubElement {
  /**
   * Bounding box of the element.
   *
   * @returns A fixed box
   */
  getBBox(): Values {
    return { x: 10, y: 20, width: 300, height: 150 };
  }
}

/**
 * Loads the renderer with the DOM stubs in place: it probes them on load.
 *
 * @returns The renderer and the core it registered itself on
 */
const load = async (): Promise<{ renderer: Renderer; core: Core }> => {
  Object.assign(globalThis, {
    HTMLElement: StubHTML,
    SVGElement: StubSVG,
    SVGGraphicsElement: StubSVG,
    window: { SVGElement: StubSVG },
    document: { createElement: (): StubHTML => new StubHTML() }
  });
  const core = (await import(
    path.join(packages, 'es6-tween/dist/index.js')
  )) as unknown as Core;
  const plugin = (await import(entry)) as { default: Renderer };
  return { renderer: plugin.default, core };
};

const loaded = skip ? undefined : await load();

/**
 * Prepares a tween of `values` and hands it to the renderer.
 *
 * @param values - Values, own properties even when named `__proto__`
 * @param options - Renderer options
 * @param node - Element to render
 * @returns The host, after `init()`
 */
const prepare = (
  values: Array<[string, unknown]>,
  options: Values = {},
  node: StubElement = new StubHTML()
): Host => {
  writes.length = 0;
  // `Object.fromEntries` defines own properties, whatever their name
  const object: Values = Object.fromEntries(values);
  const host: Host = { node, object };
  const end = { ...options, ...Object.fromEntries(values) };
  loaded!.renderer.init.call(host, object, Object.fromEntries(values), end);
  return host;
};

/**
 * Renders one frame and returns the writes it made.
 *
 * @param values - Values to render
 * @param options - Renderer options
 * @param node - Element to render
 * @param t - Progress of the frame
 * @returns The writes, in order
 */
const render = (
  values: Array<[string, unknown]>,
  options: Values = {},
  node: StubElement = new StubHTML(),
  t = 0.5
): string[] => {
  const host = prepare(values, options, node);
  writes.length = 0;
  loaded!.renderer.update.call(host, host.object, t);
  return writes.slice();
};

await test('Render: each kind of property has its own write', { skip }, () => {
  assert.deepEqual(
    render([
      ['opacity', 0.123456],
      ['--hue', 12.5],
      ['a--b', 1],
      ['cx', 4.25],
      ['scrollTop', '7'],
      ['blur', '2px'],
      ['color', 'rgb(1,2,3)'],
      ['sepia', 0.5],
      ['x', 1]
    ]),
    [
      'opacity=0.123456',
      'setProperty --hue=12.5',
      'a--b=1',
      '@cx=4.25',
      'scrollTop=7',
      'color=rgb(1,2,3)',
      'transform=translate3d(1px,0px,0px) ',
      'filter=blur(2px) sepia(0.5) '
    ]
  );
});

await test('Render: values are truncated, and written back', { skip }, () => {
  const host = prepare(
    [
      ['left', 10.9],
      ['bottom', -10.9],
      ['width', 5.7],
      ['height', 5.7],
      ['x', 1.29],
      ['y', -0.05],
      ['rotateZ', 1.239],
      ['rotateX', 1.23456],
      ['scale', 1.23456],
      ['skewX', NaN]
    ],
    { roundProps: ['width'] }
  );
  writes.length = 0;
  loaded!.renderer.update.call(host, host.object, 0.5);
  assert.deepEqual(writes, [
    'left=10',
    'bottom=-10',
    'width=5',
    'height=5.7',
    'transform=translate3d(1.2px,0px,0px) scale3d(1.234,1.234,1.234) ' +
      'rotateX(1.23456) rotateZ(1.23deg) skewX(NaN) '
  ]);
  assert.equal(host.object.x, 1.2);
  assert.equal(host.object.scale, 1.234);
});

await test('Render: large values do not wrap around', { skip }, () => {
  for (const [value, text] of [
    [2 ** 31 - 0.5, '2147483647'],
    [2 ** 31, '2147483648'],
    [-(2 ** 31) - 1.5, '-2147483649'],
    [1e21, '1e+21'],
    [-1e308, '-1e+308'],
    [NaN, '0'],
    [Infinity, '0']
  ]) {
    assert.deepEqual(render([['left', value]]), [`left=${text}`]);
  }
  for (const [value, text] of [
    [214748364.8, '214748364.8px'],
    [-300000000.19, '-300000000.1px'],
    [1e300, '1e+300px'],
    [1.7e308, '1.7e+308px']
  ]) {
    assert.deepEqual(render([['x', value]]), [
      `transform=translate3d(${text},0px,0px) `
    ]);
  }
});

await test('Render: transform families and default order', { skip }, () => {
  // One function for every axis: repeating it would scale more than once
  assert.deepEqual(
    render([
      ['scaleY', 3],
      ['scaleX', 2]
    ]),
    ['transform=scale3d(2,3,1) ']
  );
  assert.deepEqual(
    render([
      ['scaleX', 2],
      ['scale', 4]
    ]),
    ['transform=scale3d(2,4,4) ']
  );
  assert.deepEqual(render([['scaleY', 3]]), [
    'transform=scale3d(1,3,1) '
  ]);
  assert.deepEqual(render([['scaleZ', 2]]), [
    'transform=scale3d(1,1,2) '
  ]);
  assert.deepEqual(
    render([
      ['skew', '1deg'],
      ['skewY', 2],
      ['rotate', '1turn'],
      ['rotateY', 5],
      ['z', 3],
      ['transformPerspective', 400]
    ]),
    [
      'transform=perspective(400px) translate3d(0px,0px,3px) rotateY(5) ' +
        'rotate(1turn) skewY(2) skew(1deg) '
    ]
  );
  assert.deepEqual(render([['x', undefined]]), []);
  assert.deepEqual(render([['y', null]]), [
    'transform=translate3d(0px,0px,0px) '
  ]);
});

await test('Render: custom transform order', { skip }, () => {
  const order = Object.freeze(['rotate', 'translate', 'y', 'scaleZ', 'x']);
  assert.deepEqual(
    render(
      [
        ['x', 1],
        ['y', 2],
        ['rotate', 3],
        ['translate', '4px'],
        ['scaleZ', 5]
      ],
      { transformOrder: order }
    ),
    [
      'transform=rotate(3deg) translate(4px) translate3d(1px,2px,0px) ' +
        'scale3d(1,1,5) '
    ]
  );
  // Completed on a copy: the array of the caller, frozen here, stays as it is
  const host = prepare([['x', 1]], { transformOrder: order });
  assert.equal((host.transformOrder as string[]).length, 18);
  assert.equal(order.length, 5);
});

await test('Render: custom order writes one scale, at its first name', { skip }, () => {
  assert.deepEqual(
    render(
      [
        ['scaleX', 2],
        ['scaleY', 3],
        ['rotate', 4],
        ['scaleZ', 5]
      ],
      { transformOrder: ['scaleY', 'rotate', 'scaleX'] }
    ),
    ['transform=scale3d(2,3,5) rotate(4deg) ']
  );
});

await test('Render: the default order names every axis once', { skip }, () => {
  const order = prepare([['x', 1]]).transformOrder as string[];
  assert.equal(new Set(order).size, order.length);
  assert.deepEqual(order.slice(6, 10), ['scaleX', 'scaleY', 'scaleZ', 'scale']);
});

await test('Render: a mutated default order is honoured', { skip }, () => {
  const host = prepare([
    ['x', 1],
    ['rotate', 2]
  ]);
  const order = host.transformOrder as string[];
  order.reverse();
  writes.length = 0;
  loaded!.renderer.update.call(host, host.object, 0.5);
  assert.deepEqual(writes, ['transform=rotate(2deg) translate3d(1px,0px,0px) ']);
});

await test('Render: editing transformOrder changes that tween only', { skip }, () => {
  const first = prepare([['x', 1]]).transformOrder as string[];
  first.reverse();
  const second = prepare([['x', 1]]).transformOrder as string[];
  assert.notEqual(first, second);
  assert.equal(second[0], 'transformPerspective');
});

await test('Render: translate, translate3d and scale3d are written', { skip }, () => {
  assert.deepEqual(
    render([
      ['translate', '1px,2px'],
      ['translate3d', '1px,2px,3px'],
      ['scale3d', '1,2,3']
    ]),
    [
      'transform=translate(1px,2px) translate3d(1px,2px,3px) scale3d(1,2,3) '
    ]
  );
  // A number is a whole translate() only: the others would spoil the transform
  assert.deepEqual(
    render([
      ['translate', 5],
      ['translate3d', 5],
      ['scale3d', 2],
      ['rotate', 1]
    ]),
    ['transform=translate(5px) rotate(1deg) ']
  );
  // SVG has no 3D functions
  assert.deepEqual(
    render(
      [
        ['translate', 5],
        ['translate3d', '1px,2px,3px']
      ],
      {},
      new StubSVG()
    ),
    ['@transform=translate(10,20) translate(5) translate(-10,-20) ']
  );
});

await test('Render: an origin in words or with one part', { skip }, () => {
  const shift = (transformOrigin: string): unknown =>
    prepare([['x', 1]], { transformOrigin }).smoothOriginPrepend;
  const same: [string, string][] = [
    ['left top', '0% 0%'],
    ['Top  Left', '0% 0%'],
    ['right bottom', '100% 100%'],
    ['bottom', '50% 100%'],
    ['left', '0% 50%'],
    ['10px', '10px 50%'],
    [' 20% center ', '20% 50%']
  ];
  for (const [given, meant] of same) {
    assert.equal(shift(given), shift(meant), given);
  }
  for (const given of ['inherit', '   ', 'calc(1px + 2px)']) {
    assert.doesNotMatch(String(shift(given)), /NaN|undefined/, given);
  }
});

await test('Render: setOrigin works without a starting origin', { skip }, () => {
  const started = prepare([['x', 5]], { transformOrigin: '30px 40%' });
  const changed = prepare([['x', 5]]);
  loaded!.renderer.setOrigin.call(changed, '30px 40%');
  assert.equal(changed.smoothOriginPrepend, started.smoothOriginPrepend);
});

await test('Render: SVG nodes get attributes without units', { skip }, () => {
  const node = new StubSVG();
  assert.deepEqual(
    render(
      [
        ['x', 2.5],
        ['y', 5],
        ['rotate', 45],
        ['r', 3]
      ],
      { transformOrigin: '50% 10px' },
      node
    ),
    [
      '@r=3',
      '@transform=translate(160,30) translate(2.5,5) rotate(45) translate(-160,-30) '
    ]
  );
});

await test('Render: SVG translations keep their size', { skip }, () => {
  for (const [x, text] of [
    [5, '5'],
    [-300, '-300'],
    [0, '0'],
    [0.5, '0.5'],
    ['7', '7']
  ]) {
    assert.deepEqual(
      render([['x', x]], { transformOrigin: '0% 0%' }, new StubSVG()),
      [`@transform=translate(10,20) translate(${text},0) translate(-10,-20) `]
    );
  }
});

await test('Render: clearProps applies to the last frame', { skip }, () => {
  const options = { clearProps: ['r', 'opacity'] };
  assert.deepEqual(render([['r', 3]], options, new StubSVG(), 0.9), ['@r=3']);
  assert.deepEqual(render([['r', 3]], options, new StubSVG(), 1), [
    '@r=3',
    '-@r',
    'opacity='
  ]);
});

await test('Render: init and setOrigin', { skip }, () => {
  const host = prepare([['display', 'block']], { transformOrigin: '50% 10px' });
  assert.deepEqual(writes, [
    'transformOrigin=50% 10px',
    'display=block',
    'display=block'
  ]);
  assert.equal(host.smoothOriginPrepend, 'translate3d(100px,10px, 0px) ');
  assert.equal(host.transformOrigin, '50% 10px');
  const object: Values = {};
  const noEnd: Host = { node: new StubHTML(), object };
  assert.equal(loaded!.renderer.init.call(noEnd, object, {}, null), false);
});

await test('Render: no origin, no origin write', { skip }, () => {
  prepare([['x', 1]]);
  assert.deepEqual(writes, []);
  prepare([['x', 1]], {}, new StubSVG());
  assert.deepEqual(writes, []);
  prepare([['x', 1]], { transformOrigin: '' });
  assert.deepEqual(writes, ['transformOrigin=']);
});

await test('Render: setOrigin gives what starting with it gives', { skip }, () => {
  for (const create of [() => new StubHTML(), () => new StubSVG()]) {
    const changed = prepare([['x', 5]], { transformOrigin: '50% 10px' }, create());
    // Twice: the origins must not add up
    for (const origin of ['30px 40%', '10px 0%', '10px 0%']) {
      const started = prepare([['x', 5]], { transformOrigin: origin }, create());
      const wanted = writes.slice();
      loaded!.renderer.update.call(started, started.object, 0.5);
      const frame = writes.slice(wanted.length);
      writes.length = 0;
      loaded!.renderer.setOrigin.call(changed, origin);
      assert.deepEqual(writes, wanted);
      writes.length = 0;
      loaded!.renderer.update.call(changed, changed.object, 0.5);
      assert.deepEqual(writes, frame);
      assert.deepEqual(changed.transformOrigin, started.transformOrigin);
    }
  }
});

await test('Render: plain names win over prefixed ones', { skip }, () => {
  // The stub style knows both, as browsers do: nothing is renamed
  const host = prepare([
    ['filter', 'none'],
    ['opacity', 1]
  ]);
  assert.deepEqual(Object.keys(host.object), ['filter', 'opacity']);
  loaded!.renderer.update.call(host, host.object, 0.5);
  assert.deepEqual(writes.slice(-2), ['filter=none', 'opacity=1']);
  // Only the prefixed name exists: it is used
  assert.deepEqual(render([['textStrokeWidth', '2px']]), [
    'WebkitTextStrokeWidth=2px'
  ]);
});

await test('Render: numeric perspectives get a unit', { skip }, () => {
  // Without one, only the `Webkit` aliases accept them
  assert.deepEqual(
    render([
      ['perspective', 400],
      ['transformPerspective', 300.5]
    ]),
    ['perspective=400px', 'transform=perspective(300.5px) ']
  );
  assert.deepEqual(
    render([
      ['perspective', '40em'],
      ['transformPerspective', '30em']
    ]),
    ['perspective=40em', 'transform=perspective(30em) ']
  );
  assert.deepEqual(
    render([['perspective', 400]], { transformOrder: ['perspective'] }),
    ['perspective=400px', 'transform=perspective(400px) ']
  );
});

await test('Render: names of Object.prototype members', { skip }, () => {
  const names = ['toString', 'constructor', '__proto__', 'hasOwnProperty'];
  for (const name of names) {
    // Not styles: writing them could only damage the style object
    assert.deepEqual(render([[name, 1.5]]), [], name);
    assert.deepEqual(render([[name, { polluted: true }]]), [], name);
    // Inherited by every object, so found when a custom order lists them
    assert.deepEqual(
      render([['x', 1]], { transformOrder: [name] }),
      ['transform=translate3d(1px,0px,0px) '],
      name
    );
  }
  // Not rounded like `left` either
  const host = prepare([['valueOf', 1.5]]);
  loaded!.renderer.update.call(host, host.object, 0.5);
  assert.equal(Object.getOwnPropertyDescriptor(host.object, 'valueOf')?.value, 1.5);
  assert.deepEqual(render([['prototype', 1.5]]), ['prototype=1.5']);
});

await test('Render: inherited plug-ins do not count', { skip }, () => {
  const { Plugins } = loaded!.core;
  const proto: unknown = Object.getPrototypeOf(Plugins);
  try {
    // With and without a prototype, whatever the core gives the table
    for (const next of [{ opacity: {} }, null]) {
      Object.setPrototypeOf(Plugins, next);
      assert.deepEqual(render([['opacity', 1]]), ['opacity=1']);
      assert.deepEqual(render([['__proto__', { polluted: true }]]), []);
      assert.deepEqual(render([['toString', 'x']]), []);
    }
  } finally {
    Object.setPrototypeOf(Plugins, proto as object | null);
  }
});

await test('Render: names beyond any cache limit', { skip }, () => {
  for (let i = 0; i < 3000; i++) {
    render([[`--v${i}`, i]]);
  }
  const long = `--${'x'.repeat(5000)}`;
  assert.deepEqual(
    render([
      ['--v0', 1],
      ['--v2999', 2],
      [long, 3],
      ['opacity', 4]
    ]),
    [
      'setProperty --v0=1',
      'setProperty --v2999=2',
      `setProperty ${long}=3`,
      'opacity=4'
    ]
  );
});

await test('Render: plug-ins take over their property', { skip }, () => {
  const { Plugins } = loaded!.core;
  Plugins.opacity = {};
  try {
    assert.deepEqual(
      render([
        ['opacity', 1],
        ['width', 2]
      ]),
      ['width=2']
    );
  } finally {
    delete Plugins.opacity;
  }
  assert.deepEqual(render([['opacity', 1]]), ['opacity=1']);
});

await test('Render: registered renderer draws a tween', { skip }, () => {
  const { Tween, update } = loaded!.core;
  assert.equal(Tween.Renderer, loaded!.renderer);
  const node = new StubHTML();
  new Tween(node, { x: 0, opacity: 0 })
    .to({ x: 100, opacity: 1 }, 1000)
    .start(0);
  update(0); // the first frame only prepares the node
  writes.length = 0;
  update(250);
  assert.deepEqual(writes, [
    'opacity=0.25',
    'transform=translate3d(25px,0px,0px) '
  ]);
});

await test('a form field named style does not receive the values', { skip }, () => {
  // `<form><fieldset name="style">`: the field hides the style of the form
  const style = createStyle();
  class Form extends StubElement {}
  const form = new Form();
  const field = { nodeType: 1 } as Values;
  form.style = field;
  const globals = globalThis as Record<string, unknown>;
  const before = globals.HTMLElement;
  globals.HTMLElement = class {
    get style(): Values {
      return style;
    }
  };
  try {
    writes.length = 0;
    const host: Host = { node: form, object: { innerHTML: '<img>', x: 1 } };
    loaded!.renderer.init.call(host, host.object, {}, {});
    loaded!.renderer.update.call(host, host.object, 1);
  } finally {
    globals.HTMLElement = before;
  }
  assert.deepEqual(field, { nodeType: 1 });
  assert.ok(writes.includes('innerHTML=<img>'), 'written to the real style');
});

await test('options that are no lists are ignored', { skip }, () => {
  const expected = render([['x', 5]], {}, new StubHTML(), 1);
  for (const bad of [{ length: 1e13 }, {}, 5, true]) {
    for (const name of ['transformOrder', 'clearProps', 'roundProps']) {
      assert.deepEqual(
        render([['x', 5]], { [name]: bad }, new StubHTML(), 1),
        expected,
        name
      );
    }
    assert.doesNotThrow(() => prepare([['x', 5]], { transformOrigin: bad }));
  }
  // `0` is a length, and `null` clears the style
  for (const origin of [0, null]) {
    prepare([['x', 5]], { transformOrigin: origin });
    assert.deepEqual(writes, [`transformOrigin=${origin}`]);
  }
});

await test('a very long transformOrder is cut and stays the callers', { skip }, () => {
  const order: string[] = [];
  order[99_999] = 'x';
  const host = prepare([['x', 5]], { transformOrder: order });
  assert.ok((host.transformOrder as string[]).length <= 64);
  assert.equal(order.length, 100_000);
  // A complete list is copied too: editing the tween leaves it alone
  const full = Array.from({ length: 16 }, () => 'rotate');
  const second = prepare([['x', 5]], { transformOrder: full });
  (second.transformOrder as string[]).push('x');
  assert.equal(full.length, 16);
});
