/**
 * Characterisation tests of the HTML/JSON parser and of `createUi`: they pin
 * down the present behaviour of the built packages with a stub DOM, and guard
 * the fixes of hostile markup.
 *
 * Run `bun run build` first.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const packages = path.join(import.meta.dirname, '../packages');
const parserFile = path.join(packages, 'es6tween-parser-html/dist/exechtml.js');
const uiFile = path.join(packages, 'es6tween-tool-createui/dist/createui.js');
const skip =
  (!existsSync(parserFile) || !existsSync(uiFile)) &&
  'Builds are missing: run `bun run build` first';

/** Element of the stub DOM. */
class Stub {
  nodeType = 1;
  style: Record<string, string> = {};
  attributes: Record<string, string>;
  children: Stub[] = [];
  parentElement: Stub | null = null;
  textContent = '';
  value = '';
  checked = false;
  listeners: Record<string, Array<(event?: unknown) => unknown>> = {};
  tag: string;

  /**
   * Creates an element.
   *
   * @param tag - Tag name
   * @param attributes - Initial attributes
   */
  constructor(tag: string, attributes: Record<string, string> = {}) {
    this.tag = tag;
    this.attributes = { ...attributes };
  }

  /** Id of the element. */
  get id(): string {
    return this.attributes.id ?? '';
  }

  /** Reads an attribute. */
  getAttribute(name: string): string | null {
    return Object.hasOwn(this.attributes, name)
      ? (this.attributes[name] as string)
      : null;
  }

  /** Writes an attribute. */
  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }

  /** Removes an attribute. */
  removeAttribute(name: string): void {
    delete this.attributes[name];
  }

  /** Appends a child. */
  appendChild(child: Stub): void {
    child.parentElement = this;
    this.children.push(child);
  }

  /** Registers a listener. */
  addEventListener(event: string, listener: (e?: unknown) => unknown): void {
    (this.listeners[event] ??= []).push(listener);
  }

  /** Calls the listeners of an event. */
  fire(event: string): void {
    for (const listener of this.listeners[event] ?? []) {
      listener({ preventDefault() {} });
    }
  }

  /** Every descendant, in document order. */
  all(): Stub[] {
    return this.children.flatMap((child) => [child, ...child.all()]);
  }

  /** Supports `.class` and `#id`. */
  querySelectorAll(selector: string): Stub[] {
    return this.all().filter((el) =>
      selector.startsWith('#')
        ? el.id === selector.slice(1)
        : el.attributes.class === selector.slice(1)
    );
  }

  /** First match of {@link Stub.querySelectorAll}. */
  querySelector(selector: string): Stub | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

/** Elements matched by each selector; `*` is the page. */
const selectors = new Map<string, Stub[]>();
const globals = globalThis as unknown as Record<string, unknown>;
globals.requestAnimationFrame = (): number => 0;
globals.document = {
  querySelectorAll: (selector: string): Stub[] => selectors.get(selector) ?? [],
  querySelector: (): null => null,
  createElement: (tag: string): Stub => new Stub(tag),
  createTextNode: (text: string): Stub => {
    const node = new Stub('#text');
    node.textContent = text;
    return node;
  }
};

/** Node's own, restored after the clobbering test. */
const realEventTarget = globalThis.EventTarget;

/** `Tween.fromTo` before {@link load} replaces it. */
const realFromTo = (
  skip
    ? undefined
    : ((await import(
        path.join(packages, 'es6-tween/dist/index.js')
      )) as typeof import('../packages/es6-tween/src/index.ts')).Tween.fromTo
) as typeof import('../packages/es6-tween/src/index.ts').Tween.fromTo;

/** One call of `Tween.fromTo`. */
interface Call {
  elem: unknown;
  from: unknown;
  to: unknown;
  opts: Record<string, unknown>;
  starts: number;
}

/**
 * Loads the parser with `Tween.fromTo` replaced by a recorder.
 *
 * @returns The module, the recorded calls and `Easing` of the core
 */
const load = async () => {
  const core = (await import(
    path.join(packages, 'es6-tween/dist/index.js')
  )) as typeof import('../packages/es6-tween/src/index.ts');
  const parser = (await import(
    parserFile
  )) as typeof import('../packages/es6tween-parser-html/exechtml.ts');
  core.autoPlay(false);
  const calls: Call[] = [];
  const record = (
    elem: unknown,
    from: unknown,
    to: unknown,
    opts: Record<string, unknown>
  ): { start(): void } => {
    const call = { elem, from, to, opts, starts: 0 };
    calls.push(call);
    return {
      start: (): void => {
        call.starts++;
      }
    };
  };
  core.Tween.fromTo = record as unknown as typeof core.Tween.fromTo;
  return { parser, calls, Easing: core.Easing };
};

await test('parseAttributes creates and starts tweens', { skip }, async () => {
  const { parser, calls, Easing } = await load();
  const plain = new Stub('div');
  const now = new Stub('div', {
    'anim-from': '{"x":0}',
    'anim-to': '{"x":"5"}',
    'anim-opts':
      '{"duration":"100","repeat":"Infinity","yoyo":"true","easing":"Quadratic.InOut","a":"1,2,true","l":"1,2","b":"word","c":"toString","d":"Quadratic.InOut.x","e":"No.In","f":3}'
  });
  const onClick = new Stub('div', { 'anim-to': '{"x":1}', 'anim-on': 'click' });
  const two = [new Stub('p'), new Stub('p')];
  selectors.set('.two', two);
  const targeted = new Stub('div', {
    'anim-from': '{"x":1}',
    'anim-target': '.two'
  });
  selectors.set('*', [plain, now, onClick, targeted]);
  parser.parseAttributes();

  assert.deepEqual(
    calls.map((c) => c.elem),
    [now, onClick, ...two]
  );
  assert.deepEqual(calls[0]?.from, { x: 0 });
  assert.deepEqual(calls[0]?.to, { x: '5' }, 'values are not parsed');
  assert.deepEqual(calls[0]?.opts, {
    duration: 100,
    repeat: Infinity,
    yoyo: true,
    easing: Easing.Quadratic.InOut,
    a: [1, 2, true],
    l: 1, // no letters: parsed as one number
    b: 'word',
    c: 'toString', // a word, not the built-in
    d: Easing.Quadratic.InOut, // missing parts are skipped
    e: Easing,
    f: 3
  });
  assert.deepEqual(
    calls.map((c) => c.starts),
    [1, 0, 1, 1]
  );
  assert.equal(calls[1]?.from, null);
  assert.equal(calls[2]?.to, null);
  onClick.fire('click');
  assert.equal(calls[1]?.starts, 1);
});

/**
 * Runs a function with `console.warn` captured.
 *
 * @param run - Function to run
 * @returns The arguments of every warning
 */
const warnings = (run: () => void): unknown[][] => {
  const seen: unknown[][] = [];
  const real = console.warn;
  console.warn = (...args: unknown[]): void => {
    seen.push(args);
  };
  try {
    run();
  } finally {
    console.warn = real;
  }
  return seen;
};

await test('a bad element is warned about and skipped', { skip }, async () => {
  const { parser, calls } = await load();
  const bad = [
    new Stub('div', { 'anim-opts': '{bad' }),
    new Stub('div', { 'anim-to': '{' })
  ];
  const good = new Stub('div', { 'anim-to': '{"x":1}' });
  // Also the last element of the page: the scan must end after it
  const last = new Stub('div', { 'anim-from': 'x' });
  selectors.set('*', [...bad, good, last]);
  bad.push(last);
  const seen = warnings(() => parser.parseAttributes());
  assert.deepEqual(
    calls.map((c) => c.elem),
    [good]
  );
  assert.deepEqual(
    seen.map((w) => w[1]),
    bad,
    'one warning per bad element'
  );
  assert.ok(seen.every((w) => w[2] instanceof SyntaxError));
});

await test('option strings reach own members only', { skip }, async () => {
  const { parser, calls, Easing } = await load();
  const words = ['constructor', '__proto__', 'toString', '__defineGetter__'];
  const paths = [
    'constructor.constructor.In',
    'constructor.assign.In',
    '__proto__.In',
    'toString.call.In',
    'Quadratic.constructor.In',
    'Quadratic.In.constructor'
  ];
  selectors.set('*', [
    new Stub('div', {
      'anim-to': '{"x":1}',
      'anim-opts': JSON.stringify({ w: words.join(), p: paths.join() })
    })
  ]);
  parser.parseAttributes();
  assert.deepEqual(calls[0]?.opts.w, words);
  assert.deepEqual(calls[0]?.opts.p, [
    Easing,
    Easing,
    Easing,
    Easing,
    Easing.Quadratic.In,
    Easing.Quadratic.In
  ]);
});

await test('a `null` inside a path does not throw', { skip }, async () => {
  const { parser, calls, Easing } = await load();
  const table = Easing as unknown as Record<string, unknown>;
  table.Custom = { none: null };
  selectors.set('*', [
    new Stub('div', {
      'anim-to': '{"x":1}',
      'anim-opts': '{"value":"Custom.none.In"}'
    })
  ]);
  parser.parseAttributes();
  delete table.Custom;
  assert.equal(calls[0]?.opts.value, null);
});

await test('`on` and `emit` in markup cannot pollute', { skip }, async () => {
  const core = (await import(
    path.join(packages, 'es6-tween/dist/index.js')
  )) as typeof import('../packages/es6-tween/src/index.ts');
  const recorder = core.Tween.fromTo;
  core.Tween.fromTo = realFromTo;
  const { parser } = await load();
  core.Tween.fromTo = realFromTo;
  const before = Object.getOwnPropertyNames(Object.prototype);
  selectors.set('*', [
    new Stub('div', {
      'anim-to': '{"x":1}',
      'anim-opts':
        '{"on":"e,constructor.assign.In","emit":"e,__proto__,abc"}'
    })
  ]);
  try {
    warnings(() => parser.parseAttributes());
    assert.deepEqual(Object.getOwnPropertyNames(Object.prototype), before);
  } finally {
    core.Tween.fromTo = recorder;
    for (const key of ['0', '1', '2']) {
      delete (Object.prototype as Record<string, unknown>)[key];
    }
  }
});

await test('options that would stop the frame loop are dropped', { skip }, async () => {
  const { parser, calls } = await load();
  selectors.set('*', [
    new Stub('div', {
      'anim-to': '{"x":1}',
      'anim-opts': '{"on":"start,x","once":"update,zz.In","easing":null}'
    }),
    new Stub('div', {
      'anim-to': '{"x":1}',
      'anim-opts': '{"on":"start,Linear.None.In","easing":"word"}'
    })
  ]);
  assert.equal(warnings(() => parser.parseAttributes()).length, 3);
  assert.deepEqual(Object.keys(calls[0]?.opts as object), []);
  assert.deepEqual(Object.keys(calls[1]?.opts as object), ['on', 'easing']);
});

await test('`<form>` and `<select>` are animated as one', { skip }, async () => {
  const { parser, calls } = await load();
  const form = Object.assign(new Stub('form', { 'anim-to': '{"x":1}' }), {
    length: 2,
    0: new Stub('input'),
    1: new Stub('input')
  });
  selectors.set('*', [form]);
  parser.parseAttributes();
  assert.deepEqual(
    calls.map((c) => c.elem),
    [form]
  );
});

await test('clobbered DOM methods are bypassed', { skip }, async () => {
  const { parser, calls } = await load();
  // What `<input name="getAttribute">` does to its form
  const form = Object.assign(new Stub('form', { 'anim-to': '{"x":1}' }), {
    getAttribute: new Stub('input') as unknown,
    addEventListener: new Stub('input') as unknown,
    length: new Stub('input')
  });
  form.attributes['anim-on'] = 'click';
  const doc = globals.document as Record<string, unknown>;
  const query = doc.querySelectorAll;
  selectors.set('*', [form]);
  globals.Element = Stub;
  globals.EventTarget = Stub;
  globals.Document = { prototype: { querySelectorAll: query } };
  // What `<img name="querySelectorAll">` does to the document
  doc.querySelectorAll = new Stub('img');
  try {
    assert.deepEqual(
      warnings(() => parser.parseAttributes()),
      []
    );
  } finally {
    doc.querySelectorAll = query;
    delete globals.Element;
    delete globals.Document;
    // Node defines its own `EventTarget`
    globals.EventTarget = realEventTarget;
  }
  assert.deepEqual(
    calls.map((c) => c.elem),
    [form]
  );
  form.fire('click');
  assert.equal(calls[0]?.starts, 1);
});

await test('parseJSON animates the selected nodes', { skip }, async () => {
  const { parser, calls, Easing } = await load();
  const a = [new Stub('a'), new Stub('a')];
  const b = [new Stub('b')];
  selectors.set('.a', a);
  selectors.set('.b', b);
  parser.parseJSON(
    JSON.stringify({
      '.a': {
        to: { x: 1 },
        opts: { easing: 'Bounce.Out' },
        on: 'hover'
      },
      '.b': { from: { x: 0 }, target: '.a' },
      '.none': { to: { x: 1 } },
      '.skipped': {}
    })
  );
  assert.deepEqual(
    calls.map((c) => c.elem),
    [...a, ...a]
  );
  assert.equal(calls[0]?.opts, calls[1]?.opts, 'one options object per entry');
  assert.equal(calls[0]?.opts.easing, Easing.Bounce.Out);
  assert.deepEqual(
    calls.map((c) => c.starts),
    [0, 0, 1, 1]
  );
  a[1]?.fire('hover');
  assert.deepEqual(
    calls.map((c) => c.starts),
    [0, 1, 1, 1]
  );

  parser.parseJSON(5 as unknown as string);
  assert.throws(() => parser.parseJSON('{bad'), SyntaxError);
  assert.equal(calls.length, 4);
});

await test('createUi builds controls that drive the tween', { skip }, async () => {
  const { createUi } = (await import(
    uiFile
  )) as typeof import('../packages/es6tween-tool-createui/createui.ts');
  const log: unknown[][] = [];
  const method =
    (name: string) =>
    (...args: unknown[]): void => {
      log.push([name, ...args]);
    };
  const tween = {
    _duration: 100,
    _repeat: 2,
    _yoyo: true,
    _reversed: false,
    play: method('play'),
    restart: method('restart'),
    seek: method('seek'),
    yoyo: method('yoyo'),
    duration: method('duration'),
    repeat: method('repeat'),
    easing: method('easing')
  };
  const container = new Stub('body');
  createUi(tween, container as unknown as Element);
  const get = (id: string): Stub => {
    const found = container.querySelector('#' + id);
    assert.ok(found, id);
    return found;
  };

  assert.equal(get('seek').attributes.max, '300');
  assert.equal(get('duration').attributes.max, '200');
  assert.equal(get('yoyo').attributes.checked, 'true');
  assert.equal(get('reverse').attributes.checked, undefined);
  assert.equal(get('reverse').parentElement?.style.display, 'none');
  assert.equal(get('pause').style.display, 'none');
  assert.equal(get('stop').style.display, 'none');

  get('play').fire('click');
  get('restart').fire('click');
  get('seek').value = '12.9';
  get('seek').fire('input');
  get('duration').value = '50';
  get('duration').fire('change');
  get('yoyo').fire('change');
  get('repeat').value = 'Infinity';
  get('repeat').fire('change');
  assert.equal(get('seek').attributes.disabled, 'true');
  assert.equal(get('seek').attributes.max, '100');
  get('repeat').value = '3';
  get('repeat').fire('change');
  assert.equal(get('seek').attributes.max, '400');
  assert.equal(get('seek').attributes.disabled, undefined);
  // Text without a number is put back, and the tween is left alone
  get('repeat').value = 'twice';
  get('repeat').fire('change');
  assert.equal(get('repeat').value, '2');
  assert.equal(get('seek').attributes.max, '400');
  assert.deepEqual(log, [
    ['play'],
    ['restart'],
    ['seek', 12],
    ['duration', 50],
    ['yoyo', false],
    ['repeat', Infinity],
    ['repeat', 3]
  ]);

  const options = get('easing').children;
  assert.equal(options.length, 32);
  assert.equal(options[0]?.textContent, 'Linear.None');
  assert.equal(options.at(-1)?.textContent, 'Stepped.steps=10');
  get('easing').value = 'Linear.None';
  get('easing').fire('change');
  get('easing').value = 'missing';
  get('easing').fire('change');
  assert.equal(log.length, 8);
});

await test('the seek maximum follows the duration', { skip }, async () => {
  const { createUi } = (await import(
    uiFile
  )) as typeof import('../packages/es6tween-tool-createui/createui.ts');
  const tween = {
    _duration: 100,
    _repeat: 2,
    _yoyo: false,
    _reversed: false,
    duration(amount: number): void {
      this._duration = amount;
    },
    repeat(): void {},
    easing(): void {}
  };
  const container = new Stub('body');
  createUi(tween, container as unknown as Element);
  const duration = container.querySelector('#duration') as Stub;
  duration.value = '150';
  duration.fire('input');
  assert.equal(container.querySelector('#seek')?.attributes.max, '450');
});
