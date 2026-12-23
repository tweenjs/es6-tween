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

export default interpolatePath;
