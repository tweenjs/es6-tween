/**
 * Characterisation of the morph and draw plug-ins as they behave today, run
 * from their script-tag bundles against stubs that record every DOM write.
 *
 * Run `bun run build` first.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';

const packages = path.join(import.meta.dirname, '../packages');
const bundles = [
  'es6-tween/bundled/Tween.min.js',
  'es6tween-plugin-morph/morph.min.js',
  'es6tween-plugin-draw/draw.min.js'
].map((file) => path.join(packages, file));
const skip =
  !bundles.every((file) => existsSync(file)) &&
  'Bundles are missing: run `bun run build` first';

/** Every DOM write since the last {@link writes}. */
let log: string[] = [];

/** The part of an element the plug-ins use. */
class Element {
  tagName: string;
  nodeType = 1;
  parentNode: Element | null = null;
  children: Element[] = [];
  style: Record<string, unknown>;
  attrs: Map<string, string>;

  constructor(tagName: string, attrs: Record<string, string> = {}) {
    this.tagName = tagName;
    this.attrs = new Map(Object.entries(attrs));
    this.style = new Proxy<Record<string, unknown>>(
      { transform: '' },
      {
        set: (target, key, value) => {
          log.push(`style ${String(key)}=${String(value)}`);
          target[String(key)] = value;
          return true;
        }
      }
    );
  }
  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }
  setAttribute(name: string, value: string): void {
    log.push(`${this.tagName} ${name}=${value}`);
    this.attrs.set(name, value);
  }
  replaceChild(next: Element, previous: Element): void {
    log.push(`replace ${previous.tagName} with ${next.tagName}`);
    next.parentNode = this;
  }
  getTotalLength(): number {
    return 200;
  }
  getPointAtLength(length: number): { x: number; y: number } {
    return { x: length, y: length / 2 };
  }
}
class SVGElement extends Element {}
class SVGPathElement extends SVGElement {}
class SVGCircleElement extends SVGElement {}
class HTMLElement extends Element {}

/** The part of the library the tests use, loosely typed. */
interface Library {
  Plugins: Record<string, Plugin>;
  Tween: new (node: object, start: object) => {
    to(end: object, duration: number): { start(time: number): unknown };
  };
  autoPlay(state: boolean): void;
  update(time: number): void;
}

/** A plug-in, loosely typed: the bundles are plain scripts. */
interface Plugin {
  init(this: object, start: unknown, end: unknown): unknown;
  update(this: object, a: unknown, b: unknown, c: unknown, v: number): void;
}

/**
 * Loads the bundles in a realm with the stubs as its DOM.
 *
 * @returns The library with its plug-ins
 */
const load = (): Library => {
  const element = (tag: string): Element =>
    tag === 'path' ? new SVGPathElement(tag) : new HTMLElement(tag);
  const realm = vm.createContext({
    setTimeout,
    clearTimeout,
    performance,
    Element,
    SVGElement,
    SVGPathElement,
    SVGCircleElement,
    HTMLElement,
    document: {
      createElement: element,
      createElementNS: (_ns: string, tag: string) => element(tag)
    }
  });
  Object.assign(realm, { window: realm });
  for (const file of bundles) {
    vm.runInContext(readFileSync(file, 'utf8'), realm, { filename: file });
  }
  return vm.runInContext('TWEEN', realm) as Library;
};

const library = skip ? undefined : load();
const plugins: Record<string, Plugin> = library?.Plugins ?? {};

/**
 * Returns the writes made since the last call.
 *
 * @returns The writes, in order
 */
const writes = (): string[] => log.splice(0);

/**
 * Initialises a plug-in on a node.
 *
 * @param name - Plug-in name
 * @param node - Node of the tween
 * @param start - Start value
 * @param end - End value
 * @returns A function that draws a frame and returns its writes
 */
const tween = (
  name: string,
  node: Element,
  start: unknown,
  end: unknown
): ((v: number) => string[]) => {
  const state = { node };
  const plugin = plugins[name] as Plugin;
  plugin.init.call(state, start, end);
  return (v) => {
    writes();
    plugin.update.call(state, undefined, start, end, v);
    return writes();
  };
};

const square = 'M0,0L10,0L10,10L0,10L0,0';
const bigger = 'M0,0L30,0L30,30L0,30L0,0';

await test('morph writes the d of lines at each progress', { skip }, () => {
  const frame = tween('morph', new SVGPathElement('path'), square, bigger);
  assert.deepEqual(frame(0), ['path d=M0,0L10,0L10,10L0,10L0,0']);
  assert.deepEqual(frame(0.5), ['path d=M0,0L20,0L20,20L0,20L0,0']);
  assert.deepEqual(frame(1), ['path d=M0,0L30,0L30,30L0,30L0,0']);
});

await test('morph interpolates cubic and quadratic curves', { skip }, () => {
  const cubic = tween(
    'morph',
    new SVGPathElement('path'),
    'M0,0C0,10 10,10 10,0',
    'M0,0C0,30 30,30 30,0'
  );
  assert.deepEqual(cubic(0.5), ['path d=M0,0C0,20,20,20,20,0']);
  const quadratic = tween(
    'morph',
    new SVGPathElement('path'),
    'M0,0Q5,10 10,0',
    'M0,0Q15,30 30,0'
  );
  assert.deepEqual(quadratic(0.5), ['path d=M0,0Q10,20,20,0']);
});

await test('morph replaces other shapes with a path', { skip }, () => {
  const parent = new SVGElement('svg');
  const node = new SVGElement('rect', {
    id: 'a',
    x: '0',
    y: '0',
    width: '10',
    height: '10',
    fill: 'red'
  });
  node.parentNode = parent;
  writes();
  const frame = tween('morph', node, undefined, bigger);
  const created = writes();
  assert.equal(created[0], 'path id=a');
  assert.match(created[1] ?? '', /^path d=M/);
  assert.equal(created[2], 'replace rect with path');
  const drawn = frame(1);
  assert.match(drawn[0] ?? '', /^path d=M/);
  assert.deepEqual(drawn.slice(1), ['style fill=red']);
});

await test('morph draws arcs as curves', { skip }, () => {
  // A pair of arcs used to write nothing
  const arc = 'M0,0A5,5 0 0 1 10,0';
  const frame = tween('morph', new SVGPathElement('path'), arc, arc);
  const [d] = frame(0.5) as [string];
  assert.match(d, /^path d=M0,0C/);
  assert.match(d, /,10,0$/);
});

/**
 * Points of a path of `M`, `L` and `C` commands, control points left out.
 *
 * @param d - Path data
 * @returns End point of every command
 */
const ends = (d: string): string[] =>
  [...d.matchAll(/[MLC][^MLC]*/g)].map(([part]) =>
    part.slice(1).split(',').slice(-2).join()
  );

await test('morph draws outlines that autoFix leaves unequal', { skip }, () => {
  // `autoFix` adds a point when it turns an open outline; every frame used
  // to throw "Cannot destructure property 'x'"
  const frame = tween(
    'morph',
    new SVGPathElement('path'),
    'M0,0L90,90',
    'M0,0L50,90L90,10Z'
  );
  const [first] = frame(0) as [string];
  const [last] = frame(1) as [string];
  assert.doesNotMatch(first + last, /NaN|undefined/);
  // The start keeps its own direction, the end is the triangle
  assert.equal(ends(first)[0], '0,0');
  assert.equal(ends(first).at(-1), '90,90');
  assert.deepEqual(ends(last), ['0,0', '50,90', '90,10', '0,0']);
});

await test('morph matches circles and stars', { skip }, () => {
  const circle = new SVGElement('circle', { cx: '50', cy: '50', r: '40' });
  const star =
    'M50,5L61,38L95,38L67,58L78,92L50,72L22,92L33,58L5,38L39,38L50,5';
  const frame = tween('morph', new SVGPathElement('path'), circle, star);
  for (const v of [0, 0.5, 1]) {
    const [d] = frame(v) as [string];
    assert.doesNotMatch(d, /NaN|undefined/);
    assert.ok(ends(d).length >= 11);
  }
});

await test('morph returns for an arc that ends where it starts', { skip }, () => {
  // `cubify` of points.js never returns for such an arc; an outline that has
  // to be evened out gets a straight line instead
  const frame = tween(
    'morph',
    new SVGPathElement('path'),
    'M0,0A5,5 0 0 1 0,0L90,90',
    'M80,80L10,5L0,0'
  );
  assert.doesNotMatch((frame(0.5) as [string])[0], /NaN|undefined/);
});

await test('morph returns for shapes without a size', { skip }, () => {
  // Each of these used to hang: `cubify` never gets past such an arc
  const star = 'M50,5L61,38L95,38L67,58L78,92L50,5';
  const shapes = [
    new SVGElement('circle', { cx: '5', cy: '6', r: '0' }),
    new SVGElement('ellipse', { cx: '5', cy: '6', rx: '0', ry: '9' }),
    'M5,6A5,5 0 0 1 5,6',
    'M5,6A1e200,5 0 0 1 9,6'
  ];
  for (const shape of shapes) {
    for (const [from, to] of [
      [shape, star],
      [star, shape],
      [{ shape, reverse: true }, star]
    ]) {
      const frame = tween('morph', new SVGPathElement('path'), from, to);
      assert.doesNotMatch((frame(0.5) as [string])[0], /NaN|undefined/);
    }
  }
  // A curve with a part missing is drawn as a line, not as `NaN`
  const frame = tween('morph', new SVGPathElement('path'), 'M0,0Q x,5 9,9 1,1', square);
  assert.doesNotMatch((frame(0) as [string])[0].split('L')[0] ?? '', /NaN/);
});

await test('morph draws curves of different types', { skip }, () => {
  const circle = new SVGElement('circle', { cx: '50', cy: '50', r: '40' });
  const ellipse = new SVGElement('ellipse', { cx: '50', cy: '50', rx: '20', ry: '30' });
  const wave = 'M10,10Q20,40 30,10Q40,-20 50,10';
  const cubic = 'M0,0C0,10 10,10 10,0C20,30 40,30 50,0';
  const draw = (from: unknown, to: unknown): [string, string] => {
    const frame = tween('morph', new SVGPathElement('path'), from, to);
    return [(frame(0) as [string])[0], (frame(1) as [string])[0]];
  };
  // These used to draw nothing but the first point: 'M50,10'
  const [round, oval] = draw(circle, ellipse);
  const near = (d: string): string[] =>
    ends(d).map((point) => point.split(',').map((v) => Math.round(+v)).join());
  assert.deepEqual(near(round), ['50,10', '90,50', '50,90', '10,50', '50,10']);
  assert.deepEqual(near(oval), ['50,20', '70,50', '50,80', '30,50', '50,20']);
  for (const [from, to] of [[circle, wave], [wave, circle], [cubic, wave]]) {
    const [first, last] = draw(from, to);
    assert.equal(first.match(/C/g)?.length, last.match(/C/g)?.length);
    assert.ok((last.match(/C/g)?.length ?? 0) >= 2);
  }
  // The second control point of a cubic curve used to be left out
  assert.equal(draw(wave, cubic)[1], `path d=${'M0,0C0,10,10,10,10,0C20,30,40,30,50,0'}`);
  // Quadratic curves on both sides stay as they are
  assert.equal(draw(wave, wave)[1], 'path d=M10,10Q20,40,30,10Q40,-20,50,10');
});

await test('morph draws all of an end shape with more points', { skip }, () => {
  // The last quarter of the circle used to be missing
  const circle = new SVGElement('circle', { cx: '50', cy: '50', r: '40' });
  const frame = tween('morph', new SVGPathElement('path'), 'M0,0L10,0L10,10Z', circle);
  const points = ends((frame(1) as [string])[0]).map((point) =>
    point.split(',').map((v) => Math.round(+v)).join()
  );
  assert.equal(points.at(-1), points[0]);
  assert.deepEqual(new Set(points), new Set(['50,10', '90,50', '50,90', '10,50']));
});

await test('morph approximates shapes of any size', { skip }, () => {
  // `flubber` puts a point on every 10 units: this ran out of memory
  const shape = (size: string, middle: string): string =>
    `M0,0L${size},0L${size},${size}L0,0M0,0C0,${middle} ${middle},0 ${size},0L0,0`;
  const small = shape('100', '50');
  for (const [size, middle] of [['1e6', '5e5'], ['1e21', '5e20'], ['1e200', '5e199']] as const) {
    const frame = tween(
      'morph',
      new SVGPathElement('path'),
      { shape: small, approximate: true },
      shape(size, middle)
    );
    const [last] = frame(1) as [string];
    assert.doesNotMatch(last, /NaN|Infinity|undefined/);
    const numbers = last.match(/-?[0-9][-+.e0-9]*/g)?.map(Number) ?? [];
    const reach = numbers.reduce((max, v) => Math.max(max, v), 0);
    assert.ok(Math.abs(reach / Number(size) - 1) < 1e-9);
    assert.ok(numbers.length < 100_000);
  }
});

await test('morph reads numbers with very many digits', { skip }, () => {
  // `svg-points` needs a quarter of an hour for this
  const digits = '1'.repeat(1_000_000);
  const start = `M0,0L0.${digits},${'0'.repeat(5000)}7L5,5`;
  const frame = tween('morph', new SVGPathElement('path'), start, 'M0,0L1,1L5,5');
  assert.deepEqual(frame(0), ['path d=M0,0L0.1111111111111111,7L5,5']);
});

await test('morph reads missing coordinates as zero', { skip }, () => {
  // Valid SVG; every frame used to be 'MNaN,NaN...'
  const box = new SVGElement('rect', { width: '10', height: '10' });
  const frame = tween('morph', new SVGPathElement('path'), box, bigger);
  assert.deepEqual(frame(0), ['path d=M0,0L10,0L10,10L0,10L0,0']);
  const dot = new SVGElement('circle', { r: '10' });
  const round = tween('morph', new SVGPathElement('path'), square, dot);
  assert.doesNotMatch((round(1) as [string])[0], /NaN/);
});

/**
 * Draws the first and the last frame of a morph.
 *
 * @param from - Start value
 * @param to - End value
 * @returns Path data of both, numbers rounded to two digits
 */
const firstAndLast = (from: unknown, to: unknown): [string, string] => {
  const frame = tween('morph', new SVGPathElement('path'), from, to);
  const draw = (v: number): string =>
    (frame(v) as [string])[0]
      .slice('path d='.length)
      .replace(/-?[0-9][0-9.]*(e[-+]?[0-9]+)?/g, (n) => String(+(+n).toFixed(2)));
  return [draw(0), draw(1)];
};

/**
 * The lines and curves of path data that have a length, in both directions,
 * so that outlines can be compared that start elsewhere or are split.
 *
 * @param d - Path data of `M`, `L` and `C`
 * @returns `x,y x,y` for the ends of each
 */
const drawnLines = (d: string): Set<string> => {
  const lines = new Set<string>();
  let last = '';
  for (const [part] of d.matchAll(/[MLC][^MLC]*/g)) {
    const point = part.slice(1).split(',').slice(-2).join();
    if (!part.startsWith('M') && point !== last) {
      lines.add([last, point].sort().join(' '));
    }
    last = point;
  }
  return lines;
};

/**
 * Length of path data, with curves measured as straight lines.
 *
 * @param d - Path data of `M`, `L` and `C`
 * @returns The length, as a whole number
 */
const drawnLength = (d: string): number => {
  let length = 0;
  let last = [0, 0];
  for (const [part] of d.matchAll(/[MLC][^MLC]*/g)) {
    const point = part.slice(1).split(',').slice(-2).map(Number);
    if (!part.startsWith('M')) {
      const [x = 0, y = 0] = point;
      length += Math.hypot(x - (last[0] ?? 0), y - (last[1] ?? 0));
    }
    last = point;
  }
  return Math.round(length);
};

await test('morph draws open outlines that start elsewhere', { skip }, () => {
  // The end lost the piece where the start began its second sub-path
  const [first, last] = firstAndLast(
    'M10,90Q90,90,90,50Q90,10,50,10Q20,10,10,40',
    new SVGElement('circle', { cx: '50', cy: '50', r: '40' })
  );
  assert.equal(drawnLines(last).size, 4);
  assert.equal(drawnLength(last), drawnLength('M50,10L90,50L50,90L10,50L50,10'));
  assert.ok(first.startsWith('M10,40') && first.endsWith('10,90'));
});

await test('morph draws no line between two moves', { skip }, () => {
  const [first] = firstAndLast(
    { shape: 'M0,0L10,0L10,10M90,90M50,50L60,50', reverse: true },
    square
  );
  assert.deepEqual(
    drawnLines(first),
    new Set(['0,0 10,0', '10,0 10,10', '50,50 60,50'])
  );
});

await test('morph keeps lines drawn there and back', { skip }, () => {
  // With several sub-paths the far end was left out
  const [, last] = firstAndLast(square, 'M0,0L9,0ZM20,20L30,20L30,30Z');
  assert.equal(drawnLength(last), 9 + 9 + 10 + 10 + 14);
});

await test('morph reads groups', { skip }, () => {
  const rect = (x: string, fill: string): Element =>
    new SVGElement('rect', { x, width: '10', height: '10', fill });
  const group = new SVGElement('g', { id: 'a' });
  group.children = [rect('0', 'red'), new SVGElement('title'), rect('20', 'red')];
  const lines = [
    ...drawnLines(square),
    '20,0 30,0', '30,0 30,10', '20,10 30,10', '20,0 20,10'
  ];
  assert.deepEqual(firstAndLast(group, bigger).map(drawnLines)[0], new Set(lines));
  assert.deepEqual(firstAndLast(bigger, group).map(drawnLines)[1], new Set(lines));
  // A tweened group is replaced by one path, in the colour of its children
  const parent = new SVGElement('svg');
  group.parentNode = parent;
  writes();
  const frame = tween('morph', group, undefined, bigger);
  assert.deepEqual(
    writes().map((write) => write.slice(0, 9)),
    ['path id=a', 'path d=M0', 'replace g']
  );
  assert.deepEqual(frame(1).slice(1), ['style fill=red']);
});

await test('approximate shows open outlines at both ends', { skip }, () => {
  const two = 'M0,0L20,0L20,20M40,40L60,40L60,60';
  const frame = tween(
    'morph',
    new SVGPathElement('path'),
    { shape: two, approximate: true },
    'M0,0L30,0L30,30ZM50,50L70,50L70,70Z'
  );
  assert.deepEqual(frame(0), [`path d=${two}`]);
  // `flubber` draws closed rings
  assert.match((frame(0.5) as [string])[0], /Z$/);
  assert.match((frame(1) as [string])[0], /Z$/);
});

await test('approximate takes huge outlines with one line', { skip }, () => {
  // Scaling them down leaves out the move without a line
  const [first, last] = firstAndLast(
    { shape: 'M5,5M0,0L1e14,0L1e14,1e14', approximate: true },
    bigger
  );
  assert.equal(drawnLength(first), 2e14);
  assert.equal(drawnLength(last), 120);
});

await test('morph reads path data as SVG does', { skip }, () => {
  for (const [d, same] of [
    ['M0 0\n10 0\t10\r\n10', 'M0,0L10,0L10,10'],
    ['M0,0L1.5e1,0L15,2.5E-1', 'M0,0L15,0L15,0.25'],
    ['M0,0A5 5 0 0110 0A5 5 0 01.5.5', 'M0,0A5,5 0 0 1 10,0A5,5 0 0 1 0.5,0.5'],
    ['M.5.5-1-1', 'M0.5,0.5L-1,-1']
  ] as const) {
    assert.deepEqual(firstAndLast(d, d), firstAndLast(same, same), d);
  }
  const polygon = (points: string): Element => new SVGElement('polygon', { points });
  const [first] = firstAndLast(polygon('\n 0,0 10,0 10,10 0,10 \n'), bigger);
  assert.equal(first, square);
});

await test('morph takes outlines with very many points', { skip }, () => {
  // 10,000 points used to overflow the stack, 50,000 to take half a minute
  const count = 50_000;
  const round = (radius: number, turn: number): string =>
    'M' +
    Array.from({ length: count }, (_, i) => {
      const angle = ((i + turn) / count) * 2 * Math.PI;
      return `${radius * Math.cos(angle)},${radius * Math.sin(angle)}`;
    }).join('L') +
    'Z';
  const [first] = firstAndLast('M0,0L10,0L10,10Z', round(40, 0));
  assert.equal(ends(first).length, count + 1);
  // Both start on the right: the outline is turned back by a quarter
  const frame = tween('morph', new SVGPathElement('path'), round(50, count / 4), round(40, 0));
  const [x, y] = (ends((frame(0) as [string])[0].slice(7))[0] as string).split(',').map(Number);
  assert.ok(Math.abs((x as number) - 50) < 0.01 && Math.abs(y as number) < 0.01);
});

await test('plug-ins leave the nodes given to them alone', { skip }, () => {
  const { Tween, autoPlay, update } = library as Library;
  autoPlay(false);
  const path = (d: string, fill: string): Element => {
    const node = new SVGPathElement('path', { d });
    node.style.fill = fill;
    // As in a page, every node leads to its parent and back
    node.parentNode = new SVGElement('svg');
    node.parentNode.children = [node];
    return node;
  };
  for (const name of ['morph', 'alongPath', 'motionPath']) {
    for (const wrap of [(shape: Element) => shape, (shape: Element) => ({ shape })]) {
      const from = path(square, 'rgb(0,136,255)');
      const to = path(bigger, '#ff8800');
      new Tween(path(square, 'red'), { [name]: wrap(from) })
        .to({ [name]: wrap(to) }, 100)
        .start(0);
      // The end node got `rgb(,255,,, ,136,,, ,0,)`, the start node the colour
      // of each frame; with the parents the first frame threw a RangeError
      for (const time of [0, 50, 100]) {
        update(time);
      }
      assert.equal(from.style.fill, 'rgb(0,136,255)');
      assert.equal(to.style.fill, '#ff8800');
    }
  }
});

await test('draw writes the dash offset and array', { skip }, () => {
  const frame = tween(
    'draw',
    new SVGPathElement('path', { d: square }),
    '0% 0%',
    '10% 75.5%'
  );
  assert.deepEqual(frame(0), ['style strokeDashoffset=0', 'style strokeDasharray=0,200']);
  assert.deepEqual(frame(0.5), ['style strokeDashoffset=-10', 'style strokeDasharray=65.5,200']);
  assert.deepEqual(frame(0.333), ['style strokeDashoffset=-6.66', 'style strokeDasharray=43.62,200']);
});

await test('alongPath and motionPath move an element', { skip }, () => {
  const dot = new SVGCircleElement('circle', { cx: '5', cy: '7' });
  const along = tween('alongPath', dot, undefined, { shape: square, angle: true });
  assert.deepEqual(along(0.5), ['circle transform=translate(95 43)']);
  const box = new HTMLElement('div');
  const track = new SVGPathElement('path', { d: square });
  const motion = tween('motionPath', track, undefined, { shape: box });
  assert.deepEqual(motion(0.5), ['style transform=translate(100px, 50px) rotate(0deg)']);
});
