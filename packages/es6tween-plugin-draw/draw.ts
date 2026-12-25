/*!
 * @name SVG Shape Stroke-Line Drawing, Motion Path and Along Path (same thing in 2-way) Plugin
 * @credits: Basic Shapes to Path convert code (https://codepen.io/niorad/pen/xmfza) and optimized by @dalisoft
 * @requires: es6-tween core files for running this plugin
 */
import { Plugins, type TweenPlugin } from 'es6-tween';

/** Attribute value as read from the DOM, or a number. */
type Attr = string | number | null;

/** A shape to follow or draw: an SVG element or path data (`d`). */
export type ShapeInput = string | Element;

/** Options of `alongPath` and `motionPath`. */
export interface PathOptions {
  /** Shape whose outline is followed */
  shape?: ShapeInput;
  /** Rotate the element along the direction of travel */
  angle?: boolean;
}

/** A shape, or options carrying one. */
export type PathValue = ShapeInput | PathOptions | null | undefined;

/**
 * Stroke range to draw as `"start end"`, each a length or a percentage of
 * the path length, e.g. `"0% 100%"`.
 */
export type DrawValue = string;

/** Stroke range resolved against the length of a path. */
export interface DrawRange {
  /** Dash offset */
  start: number;
  /** Length of the visible dash */
  end: number;
  /** Total length of the path */
  length: number;
}

/** What the draw plugin needs from, and keeps on, the tween. */
export interface DrawState {
  /** SVG shape being drawn */
  node: SVGElement;
  /** Range at the start of the tween */
  drawStart: DrawRange;
  /** Difference between the end range and the start range */
  drawEnd: DrawRange;
}

/** What the path plugins need from, and keep on, the tween. */
export interface PathState {
  /** Element bound to the tween */
  node: HTMLElement | SVGElement;
  /** Horizontal position of the element before it moves */
  x: number;
  /** Vertical position of the element before it moves */
  y: number;
  /** Path being followed */
  motion: MotionPath;
  /** Element that is moved */
  elem: Element | null | undefined;
  /** The moved element is an SVG element */
  isSVGElem: boolean;
  /** Rotate the element along the direction of travel */
  useAngle: boolean;
}

/**
 * `CSSStyleDeclaration` accepts any camelCase property by name; this is the
 * view used to write the (possibly vendor-prefixed) transform.
 */
type StyleBag = Record<string, string>;

const md = 100;
const comma = ',';

/**
 * Path data of a rectangle.
 *
 * @param rectX - Left
 * @param rectY - Top
 * @param rectX2 - Right
 * @param rectY2 - Bottom
 * @returns Path data
 */
const rect = function (
  rectX: Attr,
  rectY: Attr,
  rectX2: Attr,
  rectY2: Attr
): string {
  return (
    'M' +
    rectX +
    comma +
    rectY +
    ' L' +
    rectX2 +
    comma +
    rectY +
    ' L' +
    rectX2 +
    comma +
    rectY2 +
    ' L' +
    rectX +
    comma +
    rectY2 +
    ' L' +
    rectX +
    comma +
    rectY
  );
};

/**
 * Path data of a line.
 *
 * @param x1 - Start x
 * @param y1 - Start y
 * @param x2 - End x
 * @param y2 - End y
 * @returns Path data
 */
const line = function (x1: Attr, y1: Attr, x2: Attr, y2: Attr): string {
  return 'M' + x1 + comma + y1 + 'L' + x2 + comma + y2;
};

/**
 * Path data of a circle, as two arcs.
 *
 * @param r - Radius
 * @param cX - Centre x
 * @param cY - Centre y
 * @returns Path data
 */
const circle = function (r: Attr, cX: Attr, cY: Attr): string {
  const cxr = Number(cX) - Number(r);
  const r2 = Number(r) * 2;
  const cxr2 = cxr + r2;
  return (
    'M' +
    cxr +
    comma +
    cY +
    ' A ' +
    r +
    comma +
    r +
    ' 0 1,0 ' +
    cxr2 +
    comma +
    cY +
    ' A ' +
    r +
    comma +
    r +
    ' 0 1,0 ' +
    (cxr2 - r2) +
    comma +
    cY
  );
};

/**
 * Path data of an ellipse, as two arcs.
 *
 * @param rX - Horizontal radius
 * @param rY - Vertical radius
 * @param cX - Centre x
 * @param cY - Centre y
 * @returns Path data
 */
const ellipse = function (rX: Attr, rY: Attr, cX: Attr, cY: Attr): string {
  const rX2 = Number(rX) * 2;
  const cXR = Number(cX) - Number(rX);
  const cXR2 = cXR + rX2;
  return (
    'M' +
    cXR +
    comma +
    cY +
    ' A ' +
    rX +
    comma +
    rY +
    ' 0 1,0 ' +
    cXR2 +
    comma +
    cY +
    ' A ' +
    rX +
    comma +
    rY +
    ' 0 1,0 ' +
    (cXR2 - rX2) +
    comma +
    cY
  );
};

const ns = 'http://www.w3.org/2000/svg';
const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';

/**
 * Reads several attributes of an element.
 *
 * @param node - Element to read from
 * @param props - Attribute names
 * @returns The attribute values, in the order of `props`
 */
const getProps = function (
  node: Element,
  props: readonly [string, string, string, string?]
): [Attr, Attr, Attr, Attr] {
  return [
    node.getAttribute(props[0]),
    node.getAttribute(props[1]),
    node.getAttribute(props[2]),
    props[3] === undefined ? null : node.getAttribute(props[3])
  ];
};

const rectProps = ['x', 'y', 'width', 'height'] as const;
const lineProps = ['x1', 'y1', 'x2', 'y2'] as const;
const circleProps = ['r', 'cx', 'cy'] as const;
const ellipseProps = ['rx', 'ry', 'cx', 'cy'] as const;

/**
 * Converts a basic SVG shape to path data.
 *
 * @param shape - SVG element, or path data that is returned as it is
 * @returns Path data (`d`)
 */
function getPathString(shape: ShapeInput): string {
  if (typeof shape === 'string') {
    return shape;
  }
  const tagName = shape.tagName.toLowerCase();
  let pathString = 'M0,0L0,0';
  if (tagName === 'rect') {
    const props = getProps(shape, rectProps);
    pathString = rect(props[0], props[1], props[2], props[3]);
  } else if (tagName === 'line') {
    const props = getProps(shape, lineProps);
    pathString = line(props[0], props[1], props[2], props[3]);
  } else if (tagName === 'circle') {
    const props = getProps(shape, circleProps);
    pathString = circle(props[0], props[1], props[2]);
  } else if (tagName === 'ellipse') {
    const props = getProps(shape, ellipseProps);
    pathString = ellipse(props[0], props[1], props[2], props[3]);
  } else if (tagName === 'path') {
    // Legacy behaviour: a missing `d` yields the string "null"
    pathString = String(shape.getAttribute('d'));
  } else if (tagName === 'polyline' || tagName === 'polygon') {
    const closePath = tagName === 'polygon' ? 'z' : '';
    pathString = 'M' + shape.getAttribute('points') + closePath;
  } else if (tagName === 'g') {
    const childs = shape.children;
    for (let i = 0, len = childs.length; i < len; i++) {
      // `i < len` guarantees the child exists
      pathString += getPathString(childs[i]!);
    }
  }
  return pathString;
}

/**
 * Resolves a length or a percentage against a total length.
 *
 * @param v - Length such as `"20"` or percentage such as `"50%"`
 * @param c - Total length the percentage refers to
 * @returns The resolved length
 */
const val = function (v: string | undefined, c: number): number {
  return typeof v === 'string' && v.indexOf('%') > -1
    ? (parseFloat(v) / 100) * c
    : parseFloat(v || '0');
};

/**
 * Creates a detached `<path>` with the outline of a shape.
 *
 * @param d - SVG element or path data
 * @returns The path element
 */
const getAsPath = function (d: ShapeInput): SVGPathElement {
  const path = document.createElementNS(ns, 'path') as SVGPathElement;
  path.setAttribute('d', getPathString(d));
  return path;
};

const d2r = 180 / Math.PI;

/** Samples positions and directions along the outline of a shape. */
export class MotionPath {
  /** Detached path with the outline of the shape */
  path: SVGPathElement;
  /** Total length of the path */
  length: number;
  /** Direction of travel at the last sampled point, in degrees */
  angle: number;
  /** Horizontal position of the last sampled point */
  x: number;
  /** Vertical position of the last sampled point */
  y: number;

  /**
   * Creates a sampler for a shape.
   *
   * @param d - SVG element or path data
   */
  constructor(d: ShapeInput) {
    const path = getAsPath(d);
    this.path = path;
    this.length = path.getTotalLength();
    this.angle = 90;
    this.x = 0;
    this.y = 0;
  }

  /**
   * Moves the sampler to a progress along the path.
   *
   * @param t - Progress along the path, `0..1`
   * @returns This sampler, holding the new position and angle
   */
  getPointAtTime(t: number): this {
    const path = this.path;
    const length = this.length;
    const position = path.getPointAtLength(t * length);
    this.angle = Math.atan2(position.y - this.y, position.x - this.x) * d2r;
    this.x = position.x;
    this.y = position.y;
    return this;
  }
}

/**
 * Resolves a stroke range against the length of a shape.
 *
 * @param shape - SVG shape
 * @param v - Range as `"start end"`
 * @returns Dash offset, dash length and total length
 */
const simulatePath = function (shape: Element, v: DrawValue): DrawRange {
  const path = getAsPath(shape);
  const vv = v.split(' ');
  let start = vv[0];
  let end = vv[1];
  const strokeWidth = parseFloat(shape.getAttribute('stroke-width') || '1');
  let length = path.getTotalLength();
  if (ua.indexOf('Firefox') !== -1) {
    length /= strokeWidth;
  }
  // Legacy behaviour: the two tokens are compared as strings
  if (end !== undefined && start !== undefined && end < start) {
    const tmp = start;
    start = end;
    end = tmp;
  }
  const from = -val(start, length);
  const to = val(end, length) + from;
  return {
    start: from,
    end: to,
    length: length
  };
};

/**
 * Formats `k / 100` exactly as `String(k / 100)` does, for an int32 `k`.
 *
 * `k / 100` has at most 10 significant digits and 2 decimals, so its
 * shortest round-trip form (what `String` prints) is the plain decimal
 * written from the integer parts. Printing those integers hits the engines'
 * fast small-integer path instead of the general double-to-string algorithm.
 *
 * @param k - Value in hundredths, an int32 (the result of `| 0`)
 * @returns The same text as `String(k / 100)`
 */
const hundredths = function (k: number): string {
  const a = k < 0 ? -k : k;
  const whole = (a / md) | 0;
  const frac = a - whole * md;
  const text =
    frac === 0
      ? '' + whole
      : frac % 10 === 0
        ? whole + '.' + frac / 10
        : whole + (frac < 10 ? '.0' : '.') + frac;
  return k < 0 ? '-' + text : text;
};

/**
 * Animates the stroke of an SVG shape as if it were being drawn.
 *
 * @example
 * ```ts
 * import { Tween } from 'es6-tween';
 * import 'es6tween-plugin-draw';
 *
 * new Tween(path, { draw: '0% 0%' }).to({ draw: '0% 100%' }, 2000).start();
 * ```
 */
export const draw: TweenPlugin<DrawState, DrawValue> = {
  /**
   * Resolves both stroke ranges against the length of the shape.
   *
   * @param start - Range at the start, as `"start end"`
   * @param end - Range at the end, as `"start end"`
   */
  init(start: DrawValue | undefined, end: DrawValue): void {
    // Legacy behaviour: a missing start range is not supported
    const vs = simulatePath(this.node, start as DrawValue);
    const ve = simulatePath(this.node, end);
    ve.start -= vs.start;
    ve.end -= vs.end;
    ve.length -= vs.length;
    this.drawStart = vs;
    this.drawEnd = ve;
  },
  /**
   * Writes the stroke dash offset and dash array.
   *
   * @param _currentValue - Unused
   * @param _start - Unused
   * @param _end - Unused
   * @param value - Eased progress
   */
  update(
    _currentValue: DrawValue,
    _start: DrawValue | undefined,
    _end: DrawValue,
    value: number
  ): void {
    const vs = this.drawStart;
    const ve = this.drawEnd;
    this.node.style.strokeDashoffset = hundredths(
      ((vs.start + ve.start * value) * md) | 0
    );
    this.node.style.strokeDasharray =
      hundredths(((vs.end + ve.end * value) * md) | 0) +
      comma +
      hundredths(((vs.length + ve.length * value) * md) | 0);
  }
};

/** Name of the transform style property, vendor-prefixed if needed. */
const transformProp = (function (): string {
  const doc =
    typeof document !== 'undefined'
      ? document.createElement('div').style
      : null;
  const _prefix =
    doc === null || 'WebkitTransform' in doc
      ? 'WebkitTransform'
      : 'MozTransform' in doc
        ? 'MozTransform'
        : 'OTransform' in doc
          ? 'OTransform'
          : 'MsTransform' in doc
            ? 'MsTransform'
            : 'msTransform' in doc
              ? 'msTransform'
              : 'transform' in doc
                ? 'transform'
                : '';
  return _prefix;
})();

/**
 * Reads the shape out of a path value.
 *
 * @param value - Shape, or options carrying one
 * @returns The shape, if any
 */
const shapeOf = (value: PathValue): ShapeInput | null | undefined =>
  typeof value === 'object' && value !== null && !(value instanceof Element)
    ? value.shape
    : value;

/**
 * Reads the `angle` option out of a path value.
 *
 * @param value - Shape, or options carrying the flag
 * @returns The flag, if any
 */
const angleOf = (value: PathValue): boolean | undefined =>
  typeof value === 'object' && value !== null && !(value instanceof Element)
    ? value.angle
    : undefined;

/**
 * Tells whether the core must leave the values of a tween alone: from a node
 * it would walk through the whole document, which overflows the stack, and
 * write into the nodes.
 *
 * @param start - Shape or options given in the start values
 * @param end - Shape or options given in the target values
 * @returns `true` when one of them has a node
 */
const hasNode = (start: PathValue, end: PathValue): boolean =>
  shapeOf(start) instanceof Element || shapeOf(end) instanceof Element;

/**
 * Moves `elem` to the current point of the motion path.
 *
 * @param state - State of the path plugin
 * @param elem - Element to move
 * @param progress - Progress along the path, `0..1`
 */
const moveAlong = function (
  state: PathState,
  elem: Element,
  progress: number
): void {
  const motion = state.motion.getPointAtTime(progress);
  const isSVGElem = state.isSVGElem;
  const x = motion.x;
  const y = motion.y;
  const dx = state.x;
  const dy = state.y;
  const cx = x - dx;
  const cy = y - dy;
  const useAngle = state.useAngle;
  const angle = motion.angle;
  if (isSVGElem) {
    let transform = 'translate(' + cx;
    transform += ' ' + cy + ')';
    if (useAngle) {
      transform += ' rotate( ' + angle + ' ' + dx + ' ' + dy + ')';
    }
    elem.setAttribute('transform', transform);
  } else if (elem instanceof HTMLElement) {
    const transformStyle =
      'translate(' +
      cx +
      'px, ' +
      cy +
      'px) rotate(' +
      (useAngle ? angle : 0) +
      'deg)';
    const style = elem.style as CSSStyleDeclaration & StyleBag;
    style[transformProp] = transformStyle;
  }
};

/**
 * Prepares the state shared by the path plugins.
 *
 * @param state - State of the path plugin
 * @param shape - Shape whose outline is followed
 * @param elem - Element that is moved
 * @param useAngle - Value of the `angle` option
 */
const setupPath = function (
  state: PathState,
  shape: ShapeInput | null | undefined,
  elem: ShapeInput | null | undefined,
  useAngle: boolean | undefined
): void {
  state.x = 0;
  state.y = 0;
  if (typeof shape === 'string' || shape instanceof SVGElement) {
    state.motion = new MotionPath(shape);
    state.elem = typeof elem === 'string' ? null : elem;
  }
  if (elem instanceof SVGElement) {
    state.x = +(elem.getAttribute('cx') || elem.getAttribute('x') || 0);
    state.y = +(elem.getAttribute('cy') || elem.getAttribute('y') || 0);
  }
  state.isSVGElem = elem instanceof SVGElement;
  state.useAngle = !(elem instanceof SVGCircleElement) && useAngle === true;
};

/**
 * Moves the tweened element along the outline of another shape.
 *
 * @example
 * ```ts
 * import { Tween } from 'es6-tween';
 * import 'es6tween-plugin-draw';
 *
 * new Tween(dot, {})
 *   .to({ alongPath: { shape: track, angle: true } }, 3000)
 *   .start();
 * ```
 */
export const alongPath: TweenPlugin<PathState, PathValue> = {
  /**
   * Resolves the shape to follow; the tweened node is the element that
   * moves.
   *
   * @param start - Shape or options given in the start values
   * @param end - Shape or options given in the target values
   * @returns `false` when the tween has no node
   */
  init(start: PathValue, end: PathValue): false | undefined {
    // The core looks at this after each `init`
    alongPath.skipProcess = hasNode(start, end);
    if (!this.node) {
      return false;
    }
    const shape = shapeOf(end) || shapeOf(start) || this.node;
    const useAngle = angleOf(end) || angleOf(start);
    setupPath(this, shape, this.node, useAngle);
    return undefined;
  },
  /**
   * Moves the node to the point at the eased progress.
   *
   * @param _currentValue - Unused
   * @param _start - Unused
   * @param _end - Unused
   * @param value - Eased progress
   */
  update(
    _currentValue: PathValue,
    _start: PathValue,
    _end: PathValue,
    value: number
  ): void {
    const elem = this.node;
    if (elem) {
      moveAlong(this, elem, value);
    }
  }
};

/**
 * Moves another element along the outline of the tweened shape.
 *
 * @example
 * ```ts
 * import { Tween } from 'es6-tween';
 * import 'es6tween-plugin-draw';
 *
 * new Tween(track, {})
 *   .to({ motionPath: { shape: dot, angle: true } }, 3000)
 *   .start();
 * ```
 */
export const motionPath: TweenPlugin<PathState, PathValue> = {
  /**
   * Resolves the element to move; the tweened node is the shape that is
   * followed.
   *
   * @param start - Element or options given in the start values
   * @param end - Element or options given in the target values
   * @returns `false` when the tween has no node
   */
  init(start: PathValue, end: PathValue): false | undefined {
    // The core looks at this after each `init`
    motionPath.skipProcess = hasNode(start, end);
    if (!this.node) {
      return false;
    }
    const shape = this.node;
    const elem = shapeOf(end) || shapeOf(start) || shape;
    const useAngle = angleOf(end) || angleOf(start);
    setupPath(this, shape, elem, useAngle);
    return undefined;
  },
  /**
   * Moves the element to the point at the eased progress.
   *
   * @param _currentValue - Unused
   * @param _start - Unused
   * @param _end - Unused
   * @param value - Eased progress
   */
  update(
    _currentValue: PathValue,
    _start: PathValue,
    _end: PathValue,
    value: number
  ): void {
    const elem = this.elem;
    if (elem) {
      moveAlong(this, elem, value);
    }
  }
};

Plugins.draw = draw;
Plugins.alongPath = alongPath;
Plugins.motionPath = motionPath;

export default draw;
