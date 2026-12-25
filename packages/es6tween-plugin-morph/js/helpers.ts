import { interpolateAll, type Ring } from 'flubber';
import {
  add,
  autoCurvePoint,
  autoIndex,
  autoNormalise,
  autoReverse,
  cubify,
  type AutoFixParam
} from 'points.js';
import { toPoints, type Point, type ShapeType } from 'svg-points';

/** Presentation values read from a node: numbers where numeric. */
export type StyleValues = Record<string, string | number>;

/** Identifying attributes read from a node (`id`, `class`). */
export type MainAttributes = Record<string, string>;

/** Set of attribute names. */
export type AttributeSet = Record<string, true>;

/**
 * Shape description read from a node: the geometry attributes of its tag,
 * as understood by `svg-points`, plus the node itself.
 */
export interface ShapeProps {
  /** Geometry attribute, by name */
  [attribute: string]: unknown;
  /** Node the description was read from */
  elem: Element;
  /** Tag name of the node */
  type: string;
  /** Groups only: style of each child */
  styles?: StyleValues[];
  /** Groups only: identifying attributes of each child */
  attrs?: MainAttributes[];
  /** Groups only: description of each child */
  shapes?: Array<ShapeSourceResult>;
}

/** Anything a shape can be read from: a node, path data, or a description. */
export type ShapeSource = Element | string | ShapeType | ShapeProps;

/** Result of {@link nodeFetch}: `null` when the source is not usable. */
export type ShapeSourceResult = ShapeProps | ShapeType | null;

/** Presentation properties copied along with the shape, and their defaults. */
export const style: Record<string, string> = {
  fill: 'none',
  fillOpacity: '1',
  fillRule: 'nonzero',
  stroke: 'none',
  strokeWidth: 'none',
  strokeDasharray: 'none',
  strokeDashoffset: '0px',
  strokeLinecap: 'butt',
  strokeLinejoin: 'miter',
  strokeOpacity: '1',
  opacity: '1',
  vectorEffect: 'none'
};

/** Identifying attributes carried over when a node is replaced by a path. */
export const mainAttr: AttributeSet = {
  id: true,
  class: true
};

/** Geometry attributes of each supported tag. */
export const _propTypes: Record<string, AttributeSet> = {
  g: { shapes: true },
  path: { d: true },
  polygon: { points: true },
  polyline: { points: true },
  rect: {
    width: true,
    height: true,
    x: true,
    y: true,
    rx: true,
    ry: true
  },
  circle: {
    cx: true,
    cy: true,
    r: true
  },
  ellipse: {
    cx: true,
    cy: true,
    rx: true,
    ry: true
  },
  line: {
    x1: true,
    y1: true,
    x2: true,
    y2: true
  }
};

/** Geometry attributes that are `0` when a node does not have them. */
const zeroByDefault: ReadonlySet<string> = new Set([
  'x',
  'y',
  'width',
  'height',
  'cx',
  'cy',
  'r',
  'x1',
  'y1',
  'x2',
  'y2'
]);

/**
 * Reads an attribute or style value, as a number where numeric.
 *
 * @param value - Raw value
 * @returns The number if the value is numeric, the value otherwise
 */
const numeric = (value: string): string | number =>
  isNaN(+value) ? value : +value;

/**
 * Reads the shape description of a node.
 *
 * @param node - Node to read
 * @param attrs - Geometry attributes of its tag
 * @param type - Tag name of the node
 * @param _style - Receives the presentation values of the node
 * @param a - Receives the identifying attributes of the node
 * @returns The shape description
 */
export const getProps = (
  node: Element,
  attrs: AttributeSet | undefined,
  type: string,
  _style?: StyleValues,
  a?: MainAttributes
): ShapeProps => {
  const _attr: ShapeProps = { elem: node, type };
  if (type === 'g') {
    const children = Array.from(node.children);
    const styles: StyleValues[] = children.map(() => ({}));
    const childAttrs: MainAttributes[] = children.map(() => ({}));
    _attr.styles = styles;
    _attr.attrs = childAttrs;
    _attr.shapes = children.map((p, i) =>
      nodeFetch(p, styles[i], childAttrs[i])
    );
  } else {
    for (const p in attrs) {
      const attr = node.getAttribute(p);
      if (attr) {
        _attr[p] = numeric(attr);
      } else if (zeroByDefault.has(p)) {
        _attr[p] = 0;
      }
    }
    if (_style) {
      const nodeStyle = (node as Element & ElementCSSInlineStyle)
        .style as CSSStyleDeclaration & Record<string, unknown>;
      for (const p in style) {
        const attr = nodeStyle[p] || node.getAttribute(p);
        if (attr) {
          _style[p] = numeric(String(attr));
        }
      }
    }
    if (a) {
      for (const p in mainAttr) {
        const attr = node.getAttribute(p);
        if (attr) {
          a[p] = attr;
        }
      }
    }
  }
  return _attr;
};

/**
 * Tells whether a shape source is a DOM node.
 *
 * @param node - Source to test
 * @returns `true` for nodes
 */
export const isNode = (node: ShapeSource | null | undefined): node is Element =>
  typeof node === 'object' &&
  node !== null &&
  (node as Partial<Element>).nodeType !== undefined;

/**
 * Resolves a shape source to a shape description.
 *
 * @param node - A node to read, path data, or a ready description
 * @param style - Receives the presentation values when reading a node
 * @param attr - Receives the identifying attributes when reading a node
 * @returns The description, or `null` when the source is not usable
 * @example
 * ```ts
 * nodeFetch('M0,0L10,10'); // { type: 'path', d: 'M0,0L10,10' }
 * nodeFetch(document.querySelector('circle')); // { type: 'circle', cx, cy, r, elem }
 * ```
 */
export function nodeFetch(
  node: ShapeSource | null | undefined,
  style?: StyleValues,
  attr?: MainAttributes
): ShapeSourceResult {
  if (isNode(node)) {
    const type = node.tagName.toLowerCase();
    return getProps(node, _propTypes[type], type, style, attr);
  }
  return typeof node === 'string'
    ? { type: 'path', d: node }
    : typeof node === 'object'
      ? node
      : null;
}

/**
 * Computes the signed area of a polygon (shoelace formula).
 *
 * @param polygon - Vertices of the polygon
 * @returns The area: its sign tells the winding direction
 * @example
 * ```ts
 * areaPoints([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]);
 * ```
 */
export const areaPoints = (polygon: Point[]): number =>
  polygon.reduce((area, { x, y }, i) => {
    const { x: x1, y: y1 } = (
      i === 0 ? polygon[polygon.length - 1] : polygon[i - 1]
    ) as Point;
    area += ((x1 + x) * (y1 - y)) / 2;
    return area;
  }, 0);

/**
 * Tells whether an outline ends where it starts.
 *
 * @param points - Points of the outline
 * @returns `true` when the first and last points are the same
 */
const isClosed = (points: Point[]): boolean => {
  const first = points[0];
  const last = points[points.length - 1];
  return !!first && !!last && first.x === last.x && first.y === last.y;
};

/**
 * Splits an outline into its sub-paths, each starting at a `moveTo` point.
 *
 * @param points - Points of the outline
 * @returns The sub-paths; points before the first `moveTo` form their own
 */
const splitSubPaths = (points: Point[]): Point[][] => {
  const subPaths: Point[][] = [];
  let current: Point[] | undefined;
  for (const point of points) {
    if (point.moveTo || !current) {
      current = [];
      subPaths.push(current);
    }
    current.push(point);
  }
  return subPaths;
};

/**
 * Largest size of an arc that is converted to curves, and the inverse of the
 * smallest one. The conversion multiplies and divides up to twelve such
 * lengths, so within these bounds nothing overflows or becomes `NaN`.
 */
const ARC_SIZE_LIMIT = 1e24;

/**
 * Tells whether the arc formulas can work with a length.
 *
 * @param length - Length to check
 * @returns `false` for zero, `NaN`, and lengths beyond {@link ARC_SIZE_LIMIT}
 */
const isUsableLength = (length: number): boolean => {
  const size = Math.abs(length);
  return size > 1 / ARC_SIZE_LIMIT && size < ARC_SIZE_LIMIT;
};

/**
 * Tells whether the libraries can work with a curve.
 *
 * @param curve - Curve to check
 * @param previous - Point the curve starts at
 * @param point - Point the curve ends at
 * @returns `false` when it has no curve form or a part is not a number
 */
const isUsableCurve = (
  curve: NonNullable<Point['curve']>,
  previous: Point | undefined,
  point: Point
): boolean => {
  if (curve.type === 'arc') {
    return (
      !!previous &&
      isUsableLength(curve.rx) &&
      isUsableLength(curve.ry) &&
      isUsableLength(Math.hypot(point.x - previous.x, point.y - previous.y)) &&
      Number.isFinite((curve.xAxisRotation ?? 0) * 360)
    );
  }
  return (
    Number.isFinite(curve.x1) &&
    Number.isFinite(curve.y1) &&
    (curve.type === 'quadratic' ||
      (Number.isFinite(curve.x2) && Number.isFinite(curve.y2)))
  );
};

/**
 * Writes curves the libraries cannot work with as straight lines, which is
 * also how SVG draws such arcs. `cubify` of `points.js` never returns when an
 * arc has a radius of zero, ends where it starts, or has coordinates its
 * formulas cannot handle, so this has to run before anything else of
 * `points.js`.
 *
 * @param points - Points of the outline, or one list per child of a group;
 * changed in place
 */
const straightenBadCurves = (points: Array<Point | Point[]>): void => {
  let previous: Point | undefined;
  for (const point of points) {
    if (Array.isArray(point)) {
      straightenBadCurves(point);
      continue;
    }
    if (point.curve && !isUsableCurve(point.curve, previous, point)) {
      delete point.curve;
    }
    previous = point;
  }
};

/**
 * Digits of a number that can matter: no more are needed to round the
 * smallest number correctly, and a whole number this long is `Infinity`.
 */
const MAX_DIGITS = 1100;

/** A run of digits longer than {@link MAX_DIGITS}, and what is before it. */
const LONG_DIGITS = new RegExp(`(\\.?)([0-9]{${MAX_DIGITS + 1},})`, 'g');

/**
 * Shortens the numbers of path data that have thousands of digits, without
 * changing their value. `svg-points` looks for a minus sign behind every
 * digit of a run, so its time grows with the square of the length of the run:
 * 80,000 digits took eight seconds.
 *
 * @param d - Path data
 * @returns Path data with at most {@link MAX_DIGITS} digits in a row
 */
const shortenNumbers = (d: string): string =>
  d.length <= MAX_DIGITS
    ? d
    : d.replace(LONG_DIGITS, (_run, dot: string, digits: string) => {
        if (dot) {
          return dot + digits.slice(0, MAX_DIGITS);
        }
        // Zeros in front do not count
        let start = 0;
        while (start < digits.length - 1 && digits[start] === '0') {
          start++;
        }
        return digits.slice(start, start + MAX_DIGITS);
      });

/**
 * Reads the points of a shape. Every arc in them can be converted to curves.
 *
 * @param shape - Shape to read
 * @returns The points
 */
export const safePoints = (shape: ShapeType): Point[] => {
  if (shape?.type === 'g' && Array.isArray(shape.shapes)) {
    // As `toPoints`: a list per child, which its declaration does not tell
    return shape.shapes.map(safePoints) as unknown as Point[];
  }
  const points = toPoints(
    shape?.type === 'path' && typeof shape.d === 'string'
      ? { ...shape, d: shortenNumbers(shape.d) }
      : shape
  );
  straightenBadCurves(points);
  return points;
};

/**
 * Converts the arcs and quadratic curves of an outline to cubic curves. Each
 * converted segment ends exactly where it did before: `cubify` alone leaves a
 * rounding error that makes a closed outline look open. A `moveTo` nothing is
 * drawn from is left out, because `cubify` would turn it into a line.
 *
 * @param points - Points of the outline
 * @returns The outline in lines and cubic curves
 */
const toCurves = (points: Point[]): Point[] => {
  const result: Point[] = [];
  let previous: Point | undefined;
  for (let i = 0; i < points.length; i++) {
    const point = points[i] as Point;
    const next = points[i + 1];
    if (point.moveTo && (next ? next.moveTo : result.length > 0)) {
      continue;
    }
    if (previous && point.curve && point.curve.type !== 'cubic') {
      const { x, y } = point;
      const segment = cubify([
        { x: previous.x, y: previous.y },
        { x, y, curve: { ...point.curve } }
      ]);
      for (let j = 1; j < segment.length; j++) {
        result.push(segment[j] as Point);
      }
      Object.assign(result[result.length - 1] as Point, { x, y });
    } else {
      result.push(point);
    }
    previous = point;
  }
  return result;
};

/**
 * Tells whether a point ends a cubic curve that is a straight line, such as
 * the form `autoFix` gives to a line that faces a curve: both control points
 * lie on the line between its ends.
 *
 * @param previous - Point before it
 * @param point - Point to test
 * @returns `true` when dropping a control point does not change the drawing
 */
const isStraightCubic = (
  previous: Point | undefined,
  { x, y, curve }: Point
): boolean => {
  if (!previous || curve?.type !== 'cubic') {
    return false;
  }
  const dx = x - previous.x;
  const dy = y - previous.y;
  const square = dx * dx + dy * dy;
  // Room for the rounding errors of splitting a curve
  const tolerance = square * 1e-9;
  const isBetween = (cx: number, cy: number): boolean => {
    const along = cx * dx + cy * dy;
    return (
      Math.abs(cx * dy - cy * dx) <= tolerance &&
      along >= -tolerance &&
      along <= square + tolerance &&
      (square > 0 || (cx === 0 && cy === 0))
    );
  };
  return (
    isBetween(curve.x1 - previous.x, curve.y1 - previous.y) &&
    isBetween(curve.x2 - previous.x, curve.y2 - previous.y)
  );
};

/**
 * Tells whether the points from an index on draw nothing: each is a
 * `moveTo` or lies on the point before it.
 *
 * @param points - Points of the outline
 * @param start - Index of the first point to look at
 * @returns `true` when the outline looks the same without these points
 */
const isRestInvisible = (points: Point[], start: number): boolean => {
  for (let i = start; i < points.length; i++) {
    const previous = points[i - 1];
    const point = points[i] as Point;
    if (point.moveTo) {
      continue;
    }
    if (
      !previous ||
      point.x !== previous.x ||
      point.y !== previous.y ||
      (point.curve && !isStraightCubic(previous, point))
    ) {
      return false;
    }
  }
  return true;
};

/**
 * Tells whether `interpolatePath` can draw both outlines completely. It
 * stops at the end of the start outline, writes nothing for an arc or for a
 * cubic curve that becomes a quadratic one, and keeps only one control point
 * of a cubic curve that faces a quadratic one.
 *
 * @param from - Points of the start shape
 * @param to - Points of the end shape
 * @returns `false` when a part of either shape would be missing
 */
export const isDrawable = (from: Point[], to: Point[]): boolean => {
  if (from.length > to.length || !isRestInvisible(to, from.length)) {
    return false;
  }
  for (let i = 0; i < from.length; i++) {
    const a = from[i] as Point;
    const b = to[i] as Point;
    if (a.moveTo || !a.curve || !b.curve) {
      continue;
    }
    if (
      a.curve.type === 'arc' ||
      (a.curve.type !== b.curve.type &&
        !(a.curve.type === 'quadratic' && isStraightCubic(to[i - 1], b)))
    ) {
      return false;
    }
  }
  return true;
};

/**
 * Gives two outlines the same number of points, sub-path by sub-path, by
 * splitting the longest segments of the shorter one along the segment.
 * Both are converted to cubic curves first, and straight segments facing a
 * curve are written as curves, so the drawn outlines do not change.
 *
 * @param from - Points of the start shape; changed in place
 * @param to - Points of the end shape; changed in place
 * @returns The matching `[from, to]` pair
 */
const matchOutlines = (from: Point[], to: Point[]): [Point[], Point[]] => {
  let fromSubPaths = splitSubPaths(cubify(from));
  let toSubPaths = splitSubPaths(cubify(to));
  if (fromSubPaths.length !== toSubPaths.length) {
    fromSubPaths = [fromSubPaths.flat()];
    toSubPaths = [toSubPaths.flat()];
  }
  const fromResult: Point[] = [];
  const toResult: Point[] = [];
  for (let i = 0; i < fromSubPaths.length; i++) {
    let fromSubPath = fromSubPaths[i] as Point[];
    let toSubPath = toSubPaths[i] as Point[];
    if (fromSubPath.length < toSubPath.length) {
      fromSubPath = add(fromSubPath, toSubPath.length);
    } else if (toSubPath.length < fromSubPath.length) {
      toSubPath = add(toSubPath, fromSubPath.length);
    }
    autoCurvePoint(fromSubPath, toSubPath);
    autoCurvePoint(toSubPath, fromSubPath);
    // Not `push(...points)`: a long outline would overflow the stack
    for (const point of fromSubPath) {
      fromResult.push(point);
    }
    for (const point of toSubPath) {
      toResult.push(point);
    }
  }
  return [fromResult, toResult];
};

/**
 * Makes two outlines compatible for point-to-point interpolation, like
 * `autoFix` of `points.js`, for the shapes `autoFix` leaves with outlines
 * of different lengths.
 *
 * `autoFix` turns each start sub-path to start at the point closest to the
 * start of the end sub-path. Turning an open sub-path (a line, a polyline)
 * adds a point and a closing segment to it, so the start outline gets one
 * point more than the end outline, and a segment the shape does not have.
 * Here open sub-paths are not turned. Converting arcs to curves can also
 * leave one outline longer: the other one is then split to match.
 *
 * @param from - Points of the start shape; changed in place
 * @param to - Points of the end shape; changed in place
 * @param param - Options of `autoFix`; `map` and `bboxCenter` are set
 * @returns The `[from, to]` pair, with as many points on both sides
 * @example
 * ```ts
 * const [a, b] = fixOutlines(line, star, { closerBound: true });
 * a.length === b.length; // true
 * ```
 */
export const fixOutlines = (
  from: Point[],
  to: Point[],
  param: AutoFixParam
): [Point[], Point[]] => {
  param.map = (fromSubPath, toSubPath) => {
    fromSubPath = autoReverse(fromSubPath, toSubPath);
    return isClosed(fromSubPath)
      ? autoIndex(fromSubPath, toSubPath)
      : fromSubPath;
  };
  if (param.bboxCenter === undefined) {
    param.bboxCenter = true;
  }
  const [a, b] = autoNormalise(autoReverse(from, to), to, param);
  return matchOutlines(a, b);
};

/**
 * Like {@link fixOutlines}, for outlines that `autoFix` leaves in a form
 * `interpolatePath` cannot draw (see {@link isDrawable}). `autoFix` only
 * converts the outline it adds points to; here both are converted to curves
 * before they are compared and aligned.
 *
 * @param from - Points of the start shape; changed in place
 * @param to - Points of the end shape; changed in place
 * @param param - Options of `autoFix`; `map` and `bboxCenter` are set
 * @returns The `[from, to]` pair, with as many points on both sides
 */
export const curveOutlines = (
  from: Point[],
  to: Point[],
  param: AutoFixParam
): [Point[], Point[]] => fixOutlines(toCurves(from), toCurves(to), param);

/**
 * Largest size (see {@link MeasuredOutline}) `approximate` handles at full
 * detail. `flubber` puts a point on every 5 to 10 units of a ring and
 * compares all of them with each other: this size takes seconds.
 */
const APPROXIMATE_LIMIT = 100_000;

/** Size a larger outline is scaled down to: a fraction of a second. */
const APPROXIMATE_SIZE = 10_000;

/**
 * Largest distance from the origin `flubber` can split segments at: farther
 * away the points of a segment are the same number, and it never returns.
 */
const APPROXIMATE_REACH = 1e12;

/** An outline measured by {@link measureOutline}. */
interface MeasuredOutline {
  /** The outline without unusable points */
  usable: Point[];
  /** The same in lines and cubic curves */
  curves: Point[];
  /**
   * Root of the sum of the squared lengths of its closed sub-paths, control
   * points included: its square grows like the time `flubber` needs
   */
  size: number;
  /** Largest coordinate, without its sign */
  reach: number;
}

/**
 * Converts an outline to curves and measures it. Points without a finite
 * position are left out, as `autoFix` mostly does too, but only after two
 * million steps for each curve next to one.
 *
 * @param points - Points of the outline
 * @returns The outline and its measures
 */
const measureOutline = (points: Point[]): MeasuredOutline => {
  const usable = points.filter(
    ({ x, y, moveTo }) => moveTo || (Number.isFinite(x) && Number.isFinite(y))
  );
  const curves = toCurves(usable);
  let size = 0;
  let reach = 0;
  for (const subPath of splitSubPaths(curves)) {
    let last = subPath[subPath.length - 1] as Point;
    let length = 0;
    for (const point of subPath) {
      const { x, y, curve } = point;
      if (curve?.type === 'cubic') {
        const { x1, y1, x2, y2 } = curve;
        length +=
          Math.hypot(x1 - last.x, y1 - last.y) +
          Math.hypot(x2 - x1, y2 - y1) +
          Math.hypot(x - x2, y - y2);
      } else {
        // The first point: from the last one, because rings are closed
        length += Math.hypot(x - last.x, y - last.y);
      }
      reach = Math.max(reach, Math.abs(x), Math.abs(y));
      last = point;
    }
    size = Math.hypot(size, length);
  }
  return { usable, curves, size, reach };
};

/**
 * Multiplies every coordinate of an outline.
 *
 * @param points - Points of the outline, in lines and cubic curves
 * @param scale - Factor
 * @returns The scaled copy
 */
const scalePoints = (points: Point[], scale: number): Point[] =>
  points.map((point) => {
    const scaled: Point = { ...point, x: point.x * scale, y: point.y * scale };
    if (point.curve?.type === 'cubic') {
      const { type, x1, y1, x2, y2 } = point.curve;
      scaled.curve = {
        type,
        x1: x1 * scale,
        y1: y1 * scale,
        x2: x2 * scale,
        y2: y2 * scale
      };
    }
    return scaled;
  });

/**
 * Tells whether both outlines have only one sub-path.
 *
 * @param outlines - Points of the start and the end shape
 * @returns `true` when neither has a second `moveTo`
 */
const isSingle = (...outlines: Point[][]): boolean =>
  outlines.every(
    (points) =>
      points.reduce((count, { moveTo }) => (moveTo ? count + 1 : count), 0) === 1
  );

/** Two outlines ready for `approximate`, from {@link boundOutlines}. */
export interface BoundOutlines {
  /** Points of the start shape */
  from: Point[];
  /** Points of the end shape */
  to: Point[];
  /** Factor the points were multiplied by; `1` when they are unchanged */
  scale: number;
}

/**
 * Scales outlines down that are too large for `approximate`: the time and
 * memory it takes grow with the size of the drawing, without a limit. The
 * result is scaled back by {@link interpolateScaled}. Other outlines are
 * returned as they are.
 *
 * @param from - Points of the start shape
 * @param to - Points of the end shape
 * @returns The outlines and the factor they were scaled by
 */
export const boundOutlines = (from: Point[], to: Point[]): BoundOutlines => {
  // `approximate` has no effect on single outlines, nor on groups
  if (isSingle(from, to) || Array.isArray(from[0]) || Array.isArray(to[0])) {
    return { from, to, scale: 1 };
  }
  const a = measureOutline(from);
  const b = measureOutline(to);
  const size = Math.min(Math.max(a.size, b.size), Number.MAX_VALUE);
  const scale = Math.min(
    size > APPROXIMATE_LIMIT ? APPROXIMATE_SIZE / size : 1,
    APPROXIMATE_REACH / Math.max(a.reach, b.reach, APPROXIMATE_REACH)
  );
  if (!(scale < 1)) {
    return { from: a.usable, to: b.usable, scale: 1 };
  }
  return isSingle(a.curves, b.curves)
    ? { from: a.curves, to: b.curves, scale: 1 }
    : {
        from: scalePoints(a.curves, scale),
        to: scalePoints(b.curves, scale),
        scale
      };
};

/**
 * Interpolates between rings that were scaled by {@link boundOutlines}.
 *
 * @param from - Rings of the start shape
 * @param to - Rings of the end shape
 * @param scale - Factor the rings were scaled by
 * @returns Interpolator of the path data, at the original size
 */
export const interpolateScaled = (
  from: Ring[],
  to: Ring[],
  scale: number
): ((t: number) => string) => {
  const rings = interpolateAll(from, to, { single: true, string: false });
  return (t) =>
    rings(t)
      .map(
        (ring) =>
          'M' + ring.map(([x, y]) => x / scale + ',' + y / scale).join('L') + 'Z'
      )
      .join(' ');
};
