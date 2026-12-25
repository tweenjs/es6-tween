import type { Point } from 'svg-points';

/**
 * Longest outline that is compared at every offset directly. Longer ones go
 * through {@link likelyOffsets} first.
 */
const DIRECT_LIMIT = 256;

/** Most offsets of a long outline that are compared exactly. */
const MAX_CANDIDATES = 64;

/**
 * Discrete Fourier transform, in place (iterative radix-2).
 *
 * @param re - Real parts; the length is a power of two
 * @param im - Imaginary parts, as many
 */
const transform = (re: Float64Array, im: Float64Array): void => {
  const size = re.length;
  for (let i = 1, j = 0; i < size; i++) {
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const r = re[i] as number;
      const m = im[i] as number;
      re[i] = re[j] as number;
      im[i] = im[j] as number;
      re[j] = r;
      im[j] = m;
    }
  }
  const half = size >> 1;
  const cos = new Float64Array(half);
  const sin = new Float64Array(half);
  for (let i = 0; i < half; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / size);
    sin[i] = -Math.sin((2 * Math.PI * i) / size);
  }
  for (let length = 2; length <= size; length *= 2) {
    const middle = length >> 1;
    const step = size / length;
    for (let block = 0; block < size; block += length) {
      for (let k = 0; k < middle; k++) {
        const c = cos[k * step] as number;
        const s = sin[k * step] as number;
        const a = block + k;
        const b = a + middle;
        const r = (re[b] as number) * c - (im[b] as number) * s;
        const m = (re[b] as number) * s + (im[b] as number) * c;
        re[b] = (re[a] as number) - r;
        im[b] = (im[a] as number) - m;
        re[a] = (re[a] as number) + r;
        im[a] = (im[a] as number) + m;
      }
    }
  }
};

/**
 * Finds the offsets at which a ring may be the closest to an outline, in
 * `n log n` steps instead of `n * n`.
 *
 * The sum of the squared distances at an offset is made of the squares of all
 * coordinates, which do not depend on the offset, less twice the products of
 * facing coordinates, which are a correlation: a product of Fourier
 * transforms.
 *
 * @param ring - Points of the ring
 * @param target - Points of the outline
 * @returns The offsets whose sum is the smallest, up to rounding errors, in
 * ascending order and at most {@link MAX_CANDIDATES}; none when a coordinate
 * is not finite or too large
 */
const likelyOffsets = (ring: Point[], target: Point[]): number[] => {
  const count = target.length;
  const last = ring.length - 1;
  // Coordinates are taken from the middle of the target: smaller numbers, so
  // smaller rounding errors
  let cx = 0;
  let cy = 0;
  for (const { x, y } of target) {
    cx += x / count;
    cy += y / count;
  }
  let size = 1;
  while (size < 2 * count) {
    size *= 2;
  }
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const targetRe = new Float64Array(size);
  const targetIm = new Float64Array(size);
  // Sum of all squares: the same at every offset
  let squares = 0;
  for (let i = 0; i < count; i++) {
    const a = ring[Math.min(i, last)] as Point;
    const b = target[i] as Point;
    // The ring twice in a row, so that it goes round at every offset
    re[i] = re[i + count] = a.x - cx;
    im[i] = im[i + count] = a.y - cy;
    targetRe[i] = b.x - cx;
    targetIm[i] = b.y - cy;
    squares +=
      (a.x - cx) ** 2 + (a.y - cy) ** 2 + (b.x - cx) ** 2 + (b.y - cy) ** 2;
  }
  if (!(squares < 1e300)) {
    return [];
  }
  transform(re, im);
  transform(targetRe, targetIm);
  for (let i = 0; i < size; i++) {
    // Product with the conjugate, conjugated once more: the transform of
    // that is the inverse transform
    const a = re[i] as number;
    const b = im[i] as number;
    const c = targetRe[i] as number;
    const d = targetIm[i] as number;
    re[i] = a * c + b * d;
    im[i] = a * d - b * c;
  }
  transform(re, im);
  const tries = Math.min(count, ring.length);
  let largest = -Infinity;
  for (let i = 0; i < tries; i++) {
    largest = Math.max(largest, re[i] as number);
  }
  const offsets: number[] = [];
  const limit = largest - size * squares * 1e-11;
  for (let i = 0; i < tries && offsets.length < MAX_CANDIDATES; i++) {
    if ((re[i] as number) >= limit) {
      offsets.push(i);
    }
  }
  return offsets;
};

/**
 * Finds the point a ring should start at to face another outline as closely
 * as possible: the offset with the smallest sum of squared distances, the
 * first one when there are several.
 *
 * When the outline has another number of points, the ring counts as having as
 * many: the rest is left out, or its last point repeated. `autoIndex` of
 * `points.js` chooses this way.
 *
 * @param ring - Points of the ring
 * @param target - Points of the outline it has to face
 * @returns The offset; `0` when no distance is a number
 * @example
 * ```ts
 * closestTurn(square, turnedSquare); // 1
 * ```
 */
export const closestTurn = (ring: Point[], target: Point[]): number => {
  const count = target.length;
  const last = ring.length - 1;
  const offsets = count > DIRECT_LIMIT ? likelyOffsets(ring, target) : null;
  const tries = offsets ? offsets.length : Math.min(count, ring.length);
  let min = Infinity;
  let best = 0;
  for (let i = 0; i < tries; i++) {
    const offset = offsets ? (offsets[i] as number) : i;
    let sum = 0;
    for (let j = 0, at = offset; j < count; j++) {
      const a = ring[at < last ? at : last] as Point;
      const b = target[j] as Point;
      const distance = Math.sqrt(
        (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y)
      );
      sum += distance * distance;
      if (!(sum < min)) {
        // It can only grow
        break;
      }
      if (++at === count) {
        at = 0;
      }
    }
    if (sum < min) {
      min = sum;
      best = offset;
    }
  }
  return best;
};
