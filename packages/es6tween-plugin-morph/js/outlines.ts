import { autoCurvePoint, cubify } from 'points.js';
import type { Point } from 'svg-points';
import { addPoints } from './addPoints.ts';
import { closestTurn } from './closestTurn.ts';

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
export const areaPoints = (polygon: Point[]): number => {
  let area = 0;
  let previous = polygon[polygon.length - 1];
  for (const point of polygon) {
    const { x, y } = previous as Point;
    area += ((x + point.x) * (y - point.y)) / 2;
    previous = point;
  }
  return area;
};

/**
 * Tells whether an outline ends where it starts.
 *
 * @param points - Points of the outline
 * @returns `true` when the first and last points are the same
 */
export const isClosed = (points: Point[]): boolean => {
  const first = points[0];
  const last = points[points.length - 1];
  return !!first && !!last && first.x === last.x && first.y === last.y;
};

/**
 * Counts the sub-paths of an outline.
 *
 * @param points - Points of the outline
 * @returns Number of `moveTo` points
 */
export const countSubPaths = (points: Point[]): number => {
  let count = 0;
  for (const point of points) {
    if (point.moveTo) {
      count++;
    }
  }
  return count;
};

/**
 * Splits an outline into its sub-paths, each starting at a `moveTo` point.
 *
 * @param points - Points of the outline
 * @returns The sub-paths; points before the first `moveTo` form their own
 */
export const splitSubPaths = (points: Point[]): Point[][] => {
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

/** A place in the drawing. */
interface Place {
  /** Horizontal position */
  x: number;
  /** Vertical position */
  y: number;
}

/**
 * Tells whether a place lies on the straight line between two others.
 *
 * @param place - Place to test
 * @param from - Start of the line
 * @param to - End of the line
 * @returns `true` when it does, up to rounding errors
 */
export const isOnLine = (place: Place, from: Place, to: Place): boolean => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const cx = place.x - from.x;
  const cy = place.y - from.y;
  const square = dx * dx + dy * dy;
  // Room for the rounding errors of splitting a curve
  const tolerance = square * 1e-9;
  const along = cx * dx + cy * dy;
  return (
    Math.abs(cx * dy - cy * dx) <= tolerance &&
    along >= -tolerance &&
    along <= square + tolerance &&
    (square > 0 || (cx === 0 && cy === 0))
  );
};

/**
 * Tells whether the way to a point is a straight line: a line, or a curve
 * whose control points lie on the line between its ends, such as the form
 * {@link alignOutlines} gives to a line that faces a curve.
 *
 * @param previous - Point before it
 * @param point - Point to test
 * @returns `true` when nothing but a straight line is drawn
 */
export const isStraight = (
  previous: Point | undefined,
  { x, y, curve }: Point
): boolean => {
  if (!curve) {
    return true;
  }
  if (!previous || curve.type === 'arc') {
    return false;
  }
  const end = { x, y };
  return (
    isOnLine({ x: curve.x1, y: curve.y1 }, previous, end) &&
    (curve.type === 'quadratic' ||
      isOnLine({ x: curve.x2, y: curve.y2 }, previous, end))
  );
};

/**
 * Tells whether a line between two `moveTo` points would not be seen: they
 * are at the same place, or the outline goes on with the same line, back to
 * the first one.
 *
 * @param previous - First point
 * @param point - Second point
 * @param next - Point behind them
 * @returns `true` when the line can be drawn
 */
const isHiddenLine = (
  previous: Point,
  point: Point,
  next: Point | undefined
): boolean =>
  (previous.x === point.x && previous.y === point.y) ||
  (!!next &&
    !next.moveTo &&
    next.x === previous.x &&
    next.y === previous.y &&
    isStraight(point, next));

/**
 * Converts the arcs and quadratic curves of an outline to cubic curves, as
 * `cubify` of `points.js` does, which moves the rest of the outline for every
 * arc. A `moveTo` straight behind another one loses its mark, but only where
 * the line this draws is not seen: there it always does.
 *
 * @param points - Points of the outline; its points may be changed
 * @returns The outline in lines and cubic curves: `points` itself when it has
 * no arcs
 */
export const toCubic = (points: Point[]): Point[] => {
  let result: Point[] | undefined;
  let previous: Point | undefined;
  for (let i = 0; i < points.length; i++) {
    const point = points[i] as Point;
    if (previous && point.curve && point.curve.type !== 'cubic') {
      if (point.curve.type === 'arc') {
        result ??= points.slice(0, i);
        const { x, y } = previous;
        if (x !== point.x || y !== point.y) {
          const segment = cubify([{ x, y }, point]);
          for (let j = 1; j < segment.length; j++) {
            result.push(segment[j] as Point);
          }
        }
        previous = result[result.length - 1];
        continue;
      }
      cubify([previous, point]);
    } else if (
      previous?.moveTo &&
      point.moveTo &&
      isHiddenLine(previous, point, points[i + 1])
    ) {
      delete point.moveTo;
    }
    result?.push(point);
    previous = point;
  }
  return result ?? points;
};

/**
 * Reverses the direction of an outline.
 *
 * @param points - Points of the outline; its points may be changed
 * @returns The reversed outline, in lines and cubic curves
 */
export const reverseOutline = (points: Point[]): Point[] => {
  const cubic = toCubic(points);
  const result: Point[] = [];
  // The point drawn before this one: its segment is the one to draw backwards
  let last: Point | undefined;
  for (let i = cubic.length - 1; i >= 0; i--) {
    const { x, y } = cubic[i] as Point;
    const point: Point = { x, y };
    if (last?.curve?.type === 'cubic') {
      const { x1, y1, x2, y2 } = last.curve;
      point.curve = { type: 'cubic', x1: x2, y1: y2, x2: x1, y2: y1 };
    }
    if (!last || last.moveTo) {
      point.moveTo = true;
    }
    result.push(point);
    last = cubic[i];
  }
  return result;
};

/**
 * Reverses the direction of an outline when it runs the other way round than
 * another one.
 *
 * @param from - Points of the outline to turn
 * @param to - Points of the outline to match
 * @returns `from`, or its reversed copy
 */
export const matchDirection = (from: Point[], to: Point[]): Point[] => {
  const a = areaPoints(from);
  const b = areaPoints(to);
  return (a > 0 && b < 0) || (b > 0 && a < 0) ? reverseOutline(from) : from;
};

/**
 * Makes an outline start at another of its points.
 *
 * A closed sub-path starts at the new point and ends there. An open one falls
 * into two, from the new point to its end and from its start to the new
 * point, so that nothing is drawn that is not part of it.
 *
 * @param points - Points of the outline
 * @param offset - Number of points to move the start by; the point a closed
 * sub-path starts and ends at counts once
 * @returns The outline from the new start on, sub-paths before it at the end
 */
export const turnOutline = (points: Point[], offset: number): Point[] => {
  const subPaths = splitSubPaths(points);
  const counts = subPaths.map((subPath) =>
    isClosed(subPath) ? subPath.length - 1 : subPath.length
  );
  const total = counts.reduce((sum, count) => sum + count, 0);
  let index = ((offset % total) + total) % total;
  if (!index) {
    return points;
  }
  let first = 0;
  while (index > (counts[first] as number) - 1) {
    index -= counts[first] as number;
    first++;
  }
  const turned = subPaths[first] as Point[];
  const result: Point[] = [];
  if (index) {
    const { x, y } = turned[index] as Point;
    result.push({ x, y, moveTo: true });
    for (let i = index + 1; i < turned.length; i++) {
      result.push(turned[i] as Point);
    }
    for (let i = isClosed(turned) ? 1 : 0; i <= index; i++) {
      result.push(turned[i] as Point);
    }
  }
  for (let i = index ? 1 : 0; i < subPaths.length; i++) {
    for (const point of subPaths[(first + i) % subPaths.length] as Point[]) {
      result.push(point);
    }
  }
  return result;
};

/**
 * Leaves out the points of straight lines that lie on the line between the
 * point before and the point behind them.
 *
 * Unlike `remove` of `points.js` this keeps the far end of a line that is
 * drawn there and back, such as `M0,0L9,0Z`.
 *
 * @param points - Points of a sub-path
 * @returns The other points
 */
const withoutMidpoints = (points: Point[]): Point[] => {
  const result: Point[] = [];
  let a: Point | undefined;
  for (let i = 0; i < points.length; i++) {
    const c = points[i] as Point;
    const b = points[i + 1];
    if (a && b && !b.curve && !c.curve) {
      const bx = b.x - a.x;
      const by = b.y - a.y;
      const cx = c.x - a.x;
      const cy = c.y - a.y;
      const along = cx * bx + cy * by;
      const square = bx * bx + by * by;
      if (
        !(Math.abs(cy * bx - cx * by) > Number.EPSILON) &&
        !(along < 0) &&
        !(along > square) &&
        (square !== 0 || (cx === 0 && cy === 0))
      ) {
        continue;
      }
    }
    result.push(c);
    a = c;
  }
  return result;
};

/**
 * Finds the middle of the box around an outline.
 *
 * @param points - Points of the outline
 * @returns The middle
 */
const centerOf = (points: Point[]): Place => {
  const first = points[0] as Point;
  let left = first.x;
  let right = first.x;
  let top = first.y;
  let bottom = first.y;
  for (const { x, y } of points) {
    if (x < left) {
      left = x;
    }
    if (x > right) {
      right = x;
    }
    if (y < top) {
      top = y;
    }
    if (y > bottom) {
      bottom = y;
    }
  }
  return { x: left + (right - left) / 2, y: top + (bottom - top) / 2 };
};

/**
 * Distance between two positions.
 *
 * @param a - First position
 * @param b - Second position
 * @returns The distance
 */
const distance = (a: Place, b: Place): number =>
  Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));

/**
 * Most distances that are compared to pair the sub-paths of two outlines, and
 * to find the places new ones grow from: about a tenth of a second. Enough
 * for 7,000 sub-paths on both sides. More are paired in their own order.
 */
const MAX_COMPARISONS = 50_000_000;

/**
 * Moves start sub-paths next to end sub-paths that are close to them.
 *
 * @param from - Sub-paths of the start shape; reordered in place
 * @param to - Sub-paths of the end shape
 */
const pairClosest = (from: Point[][], to: Point[][]): void => {
  const fromCenters = from.map(centerOf);
  const toCenters = to.map(centerOf);
  let min = Infinity;
  let steps = 0;
  for (let i = 0; i < from.length; i++) {
    steps += to.length;
    if (steps > MAX_COMPARISONS) {
      return;
    }
    for (let k = 0; k < to.length; k++) {
      const value = distance(fromCenters[i] as Place, toCenters[k] as Place);
      if (!(value < min)) {
        continue;
      }
      if (i !== k && k < from.length) {
        from.splice(i, 0, ...from.splice(k, 1));
        fromCenters.splice(i, 0, ...fromCenters.splice(k, 1));
        steps += from.length;
      }
      min = value;
    }
  }
};

/**
 * Creates the sub-path a sub-path without a partner grows from: as many
 * points, all at one place.
 *
 * @param place - The place
 * @param length - Number of points of the partner
 * @returns The sub-path, with at least two points
 */
const collapsed = ({ x, y }: Place, length: number): Point[] => {
  const points: Point[] = [{ x, y, moveTo: true }];
  do {
    points.push({ x, y });
  } while (points.length < length);
  return points;
};

/**
 * Finds the point of an outline that is the closest to a place.
 *
 * @param points - Points of the outline
 * @param place - The place
 * @returns The point, the first one when there are several
 */
const nearestPoint = (points: Point[], place: Place): Point => {
  let min = Infinity;
  let best = points[0] as Point;
  for (const point of points) {
    const away = distance(point, place);
    const square = away * away;
    if (square < min) {
      min = square;
      best = point;
    }
  }
  return best;
};

/** How {@link alignOutlines} pairs and turns sub-paths. */
export interface AlignOptions {
  /** Pair the sub-paths that are close to each other */
  closerBound: boolean;
  /**
   * Turn open sub-paths like closed ones. That splits them in two and adds a
   * point, so the outlines may not match afterwards
   */
  turnOpen: boolean;
}

/**
 * Turns a start sub-path to run in the direction of the end sub-path and to
 * start at the point that faces it the closest.
 *
 * @param from - Points of the start sub-path
 * @param to - Points of the end sub-path
 * @param turnOpen - See {@link AlignOptions}
 * @returns The points of the turned sub-path
 */
const face = (from: Point[], to: Point[], turnOpen: boolean): Point[] => {
  const points = matchDirection(from, to);
  if (!turnOpen && !isClosed(points)) {
    return points;
  }
  const offset = closestTurn(points, to);
  return offset ? turnOutline(points, offset) : points;
};

/**
 * Gives two outlines as many sub-paths, and each pair of sub-paths as many
 * points, facing each other as closely as possible.
 *
 * With `turnOpen` the result is that of `autoFix` of `points.js`, point by
 * point, but the time it takes grows with the number of points and not with
 * its square, and it does not call itself for every point.
 *
 * @param from - Points of the start shape; its points may be changed
 * @param to - Points of the end shape; its points may be changed
 * @param options - How sub-paths are paired and turned
 * @returns The `[from, to]` pair
 * @example
 * ```ts
 * const [a, b] = alignOutlines(square, circle, {
 *   closerBound: true,
 *   turnOpen: false
 * });
 * a.length === b.length; // true
 * ```
 */
export const alignOutlines = (
  from: Point[],
  to: Point[],
  { closerBound, turnOpen }: AlignOptions
): [Point[], Point[]] => {
  let a = matchDirection(from, to);
  let b = to;
  if (countSubPaths(a) === 1 && countSubPaths(b) === 1) {
    if (a.length < b.length) {
      a = addPoints(toCubic(a), b.length);
    } else if (a.length > b.length) {
      b = addPoints(toCubic(b), a.length);
    }
    a = face(a, b, turnOpen);
    autoCurvePoint(a, b);
    autoCurvePoint(b, a);
    return [a, b];
  }
  const fromSubPaths = splitSubPaths(a);
  const toSubPaths = splitSubPaths(b);
  if (closerBound && fromSubPaths.length > 1) {
    pairClosest(fromSubPaths, toSubPaths);
  }
  const fromResult: Point[] = [];
  const toResult: Point[] = [];
  const count = Math.max(fromSubPaths.length, toSubPaths.length);
  let steps = 0;
  /**
   * Creates the partner of a sub-path that has none.
   *
   * @param subPath - The sub-path
   * @param points - Points of the outline without a partner for it
   * @param result - What there is of that outline so far
   * @returns The partner
   */
  const partner = (
    subPath: Point[],
    points: Point[],
    result: Point[]
  ): Point[] => {
    steps += points.length;
    const place =
      steps > MAX_COMPARISONS
        ? (result[result.length - 1] as Point)
        : nearestPoint(points, centerOf(subPath));
    return collapsed(place, subPath.length);
  };
  for (let i = 0; i < count; i++) {
    let fromSubPath = fromSubPaths[i];
    let toSubPath = toSubPaths[i];
    fromSubPath &&= toCubic(withoutMidpoints(fromSubPath));
    toSubPath &&= toCubic(withoutMidpoints(toSubPath));
    if (!fromSubPath) {
      fromSubPath = partner(toSubPath as Point[], a, fromResult);
    } else if (!toSubPath) {
      toSubPath = partner(fromSubPath, b, toResult);
    } else if (fromSubPath.length < toSubPath.length) {
      fromSubPath = addPoints(fromSubPath, toSubPath.length);
    } else {
      toSubPath = addPoints(toSubPath, fromSubPath.length);
    }
    fromSubPath = face(fromSubPath, toSubPath as Point[], turnOpen);
    autoCurvePoint(fromSubPath, toSubPath as Point[]);
    autoCurvePoint(toSubPath as Point[], fromSubPath);
    // Not `push(...points)`: a long outline would overflow the stack
    for (const point of fromSubPath) {
      fromResult.push(point);
    }
    for (const point of toSubPath as Point[]) {
      toResult.push(point);
    }
  }
  return [fromResult, toResult];
};
