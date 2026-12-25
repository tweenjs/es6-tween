import type { Point } from 'svg-points';

/**
 * Interpolates between two outlines, point by point, and serialises the
 * result as the `d` of a path.
 *
 * Both outlines must have the same number of points and matching curve
 * types, as produced by `autoFix` of `points.js`.
 *
 * @param ap - Points of the start shape
 * @param bp - Points of the end shape
 * @param t - Progress within `0..1`
 * @returns The path data
 * @example
 * ```ts
 * interpolatePath(
 *   [{ x: 0, y: 0, moveTo: true }, { x: 10, y: 0 }],
 *   [{ x: 0, y: 10, moveTo: true }, { x: 10, y: 10 }],
 *   0.5
 * ); // 'M0,5L10,5'
 * ```
 */
const interpolatePath = (ap: Point[], bp: Point[], t: number): string => {
  let bufferString = '';
  for (let i = 0, len = ap.length; i < len; i++) {
    const { x: xf, y: yf, curve, moveTo } = ap[i] as Point;
    const { x: xt, y: yt, curve: curve2 } = bp[i] as Point;
    const x = xf + (xt - xf) * t;
    const y = yf + (yt - yf) * t;
    if (moveTo) {
      bufferString += 'M' + x + ',' + y;
    } else if (curve && curve2) {
      if (curve.type === 'cubic' && curve2.type === 'cubic') {
        const { x1, y1, x2, y2 } = curve;
        const { x1: x3, y1: y3, x2: x4, y2: y4 } = curve2;
        bufferString +=
          'C' +
          (x1 + (x3 - x1) * t) +
          ',' +
          (y1 + (y3 - y1) * t) +
          ',' +
          (x2 + (x4 - x2) * t) +
          ',' +
          (y2 + (y4 - y2) * t) +
          ',' +
          x +
          ',' +
          y;
      } else if (curve.type === 'quadratic' && curve2.type !== 'arc') {
        const { x1, y1 } = curve;
        const { x1: x3, y1: y3 } = curve2;
        bufferString +=
          'Q' +
          (x1 + (x3 - x1) * t) +
          ',' +
          (y1 + (y3 - y1) * t) +
          ',' +
          x +
          ',' +
          y;
      }
    } else {
      bufferString += 'L' + x + ',' + y;
    }
  }
  return bufferString;
};

/**
 * Outline pair prepared by {@link compilePath}. For every segment that
 * {@link interpolatePath} writes: a command code, then `start, end - start`
 * pairs for `x` and `y` of the end point and for the control points.
 */
export type CompiledPath = number[];

/** Command code of an `M` segment of a {@link CompiledPath}. */
const MOVE = 0;
/** Command code of an `L` segment of a {@link CompiledPath}. */
const LINE = 1;
/** Command code of a `C` segment of a {@link CompiledPath}. */
const CUBIC = 2;
/** Command code of a `Q` segment of a {@link CompiledPath}. */
const QUADRATIC = 3;

/**
 * Appends the start value of a coordinate and its change to a plan.
 *
 * @param plan - Plan being built
 * @param from - Start value
 * @param to - End value
 * @returns `false`, and nothing appended, when either value is not a number
 */
const pushPair = (plan: CompiledPath, from: unknown, to: unknown): boolean => {
  if (typeof from !== 'number' || typeof to !== 'number') {
    return false;
  }
  plan.push(from, to - from);
  return true;
};

/**
 * Appends a command code and the end point of its segment to a plan.
 *
 * @param plan - Plan being built
 * @param code - Command code of the segment
 * @param a - Point of the start shape
 * @param b - Point of the end shape
 * @returns `false` when a coordinate is not a number
 */
const pushSegment = (
  plan: CompiledPath,
  code: number,
  a: Point,
  b: Point
): boolean => {
  plan.push(code);
  return pushPair(plan, a.x, b.x) && pushPair(plan, a.y, b.y);
};

/**
 * Prepares two outlines for repeated interpolation by
 * {@link interpolateCompiled}: the segment types and the change of every
 * coordinate are worked out once instead of on every frame.
 *
 * For any progress, {@link interpolateCompiled} returns the same string as
 * {@link interpolatePath}. Outlines it could not reproduce exactly (an end
 * point missing, a coordinate that is not a number) are not compiled.
 *
 * @param ap - Points of the start shape
 * @param bp - Points of the end shape
 * @returns The plan, or `null` when the outlines must go through
 * {@link interpolatePath}
 * @example
 * ```ts
 * const plan = compilePath(from, to);
 * const d = plan
 *   ? interpolateCompiled(plan, 0.5)
 *   : interpolatePath(from, to, 0.5);
 * ```
 */
export const compilePath = (ap: Point[], bp: Point[]): CompiledPath | null => {
  const plan: CompiledPath = [];
  for (let i = 0, len = ap.length; i < len; i++) {
    const a = ap[i];
    const b = bp[i];
    if (!a || !b) {
      return null;
    }
    const curve = a.curve;
    const curve2 = b.curve;
    let numeric: boolean;
    if (a.moveTo) {
      numeric = pushSegment(plan, MOVE, a, b);
    } else if (curve && curve2) {
      if (curve.type === 'cubic' && curve2.type === 'cubic') {
        numeric =
          pushSegment(plan, CUBIC, a, b) &&
          pushPair(plan, curve.x1, curve2.x1) &&
          pushPair(plan, curve.y1, curve2.y1) &&
          pushPair(plan, curve.x2, curve2.x2) &&
          pushPair(plan, curve.y2, curve2.y2);
      } else if (curve.type === 'quadratic' && curve2.type !== 'arc') {
        numeric =
          pushSegment(plan, QUADRATIC, a, b) &&
          pushPair(plan, curve.x1, curve2.x1) &&
          pushPair(plan, curve.y1, curve2.y1);
      } else {
        // `interpolatePath` writes nothing for this point
        continue;
      }
    } else {
      numeric = pushSegment(plan, LINE, a, b);
    }
    if (!numeric) {
      return null;
    }
  }
  return plan;
};

/**
 * Serialises the outline of a plan made by {@link compilePath} at a
 * progress, as the `d` of a path.
 *
 * @param plan - Plan of the two outlines
 * @param t - Progress within `0..1`
 * @returns The path data: the string {@link interpolatePath} returns for
 * the outlines the plan was made from
 */
export const interpolateCompiled = (plan: CompiledPath, t: number): string => {
  let d = '';
  for (let o = 0, len = plan.length; o < len; ) {
    const code = plan[o] as number;
    const x = (plan[o + 1] as number) + (plan[o + 2] as number) * t;
    const y = (plan[o + 3] as number) + (plan[o + 4] as number) * t;
    if (code === LINE) {
      d += 'L' + x + ',' + y;
      o += 5;
    } else if (code === CUBIC) {
      d +=
        'C' +
        ((plan[o + 5] as number) + (plan[o + 6] as number) * t) +
        ',' +
        ((plan[o + 7] as number) + (plan[o + 8] as number) * t) +
        ',' +
        ((plan[o + 9] as number) + (plan[o + 10] as number) * t) +
        ',' +
        ((plan[o + 11] as number) + (plan[o + 12] as number) * t) +
        ',' +
        x +
        ',' +
        y;
      o += 13;
    } else if (code === MOVE) {
      d += 'M' + x + ',' + y;
      o += 5;
    } else {
      d +=
        'Q' +
        ((plan[o + 5] as number) + (plan[o + 6] as number) * t) +
        ',' +
        ((plan[o + 7] as number) + (plan[o + 8] as number) * t) +
        ',' +
        x +
        ',' +
        y;
      o += 9;
    }
  }
  return d;
};

export default interpolatePath;
