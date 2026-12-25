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
const isNode = (node: ShapeSource | null | undefined): node is Element =>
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
 * Reads the points of a shape. Every arc in them can be converted to curves.
 *
 * @param shape - Shape to read
 * @returns The points
 */
export const safePoints = (shape: ShapeType): Point[] => {
  const points = toPoints(shape);
  straightenBadCurves(points);
  return points;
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
