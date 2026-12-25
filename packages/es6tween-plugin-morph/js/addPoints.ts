import type { Point } from 'svg-points';

/** A segment of an outline while points are added, see {@link addPoints}. */
interface Segment {
  /** Point the segment starts at; only its position counts */
  from: Point;
  /** Point the segment ends at */
  point: Point;
  /** Length of the straight line between its ends */
  length: number;
  /** Place in the outline: grows from segment to segment */
  place: number;
  /** Part of the original segment it covers: `1`, then a half, a quarter… */
  part: number;
  /** Segment behind it */
  next: Segment | null;
}

/**
 * The value halfway between two others, rounded as `points.js` does.
 *
 * @param a - First value
 * @param b - Second value
 * @returns The value in the middle
 */
const middle = (a: number, b: number): number =>
  a === b
    ? a
    : a < b
      ? a + Math.abs(b - a) * 0.5
      : a - Math.abs(b - a) * 0.5;

/**
 * Length of the straight line between the ends of a segment.
 *
 * @param a - Point the segment starts at
 * @param b - Point the segment ends at
 * @returns The length; `0` when it is not a number
 */
const lengthOf = (a: Point, b: Point): number =>
  Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y)) || 0;

/**
 * Creates a segment of an outline.
 *
 * @param from - Point the segment starts at
 * @param point - Point the segment ends at
 * @param place - Place in the outline
 * @param part - Part of the original segment
 * @param next - Segment behind it
 * @returns The segment
 */
const segmentOf = (
  from: Point,
  point: Point,
  place: number,
  part: number,
  next: Segment | null
): Segment => ({
  from,
  point,
  length: lengthOf(from, point),
  place,
  part,
  next
});

/**
 * Tells which of two segments is split first: the longer one, or the one
 * closer to the start.
 *
 * @param a - First segment
 * @param b - Second segment
 * @returns `true` when `a` comes before `b`
 */
const isBefore = (a: Segment, b: Segment): boolean =>
  a.length > b.length || (a.length === b.length && a.place < b.place);

/**
 * Puts a segment at a position of a binary heap whose children are heaps
 * already, and moves it down to where it belongs.
 *
 * @param heap - The heap; the segment to split first is at its top
 * @param segment - Segment to place
 * @param index - Position to start at
 */
const sink = (heap: Segment[], segment: Segment, index: number): void => {
  const size = heap.length;
  for (;;) {
    let child = 2 * index + 1;
    if (child >= size) {
      break;
    }
    if (
      child + 1 < size &&
      isBefore(heap[child + 1] as Segment, heap[child] as Segment)
    ) {
      child++;
    }
    const candidate = heap[child] as Segment;
    if (!isBefore(candidate, segment)) {
      break;
    }
    heap[index] = candidate;
    index = child;
  }
  heap[index] = segment;
};

/**
 * Appends a segment to a binary heap.
 *
 * @param heap - The heap
 * @param segment - Segment to add
 */
const rise = (heap: Segment[], segment: Segment): void => {
  let index = heap.length;
  heap.push(segment);
  while (index > 0) {
    const parent = (index - 1) >> 1;
    const above = heap[parent] as Segment;
    if (!isBefore(segment, above)) {
      break;
    }
    heap[index] = above;
    index = parent;
  }
  heap[index] = segment;
};

/**
 * Adds points to a sub-path until it has the required number, by halving its
 * longest segment again and again. Curves are split along the curve, so the
 * drawn outline stays the same.
 *
 * Gives the points of `add` of `points.js`, which looks through all segments
 * for every point it adds, and calls itself for every one: it overflows the
 * stack from a few thousand points on.
 *
 * @param points - Points of one sub-path, in lines and cubic curves
 * @param required - Number of points it should have
 * @returns The sub-path with at least that many points
 * @example
 * ```ts
 * addPoints([{ x: 0, y: 0, moveTo: true }, { x: 8, y: 0 }], 3);
 * // [{ x: 0, y: 0, moveTo: true }, { x: 4, y: 0 }, { x: 8, y: 0 }]
 * ```
 */
export const addPoints = (points: Point[], required: number): Point[] => {
  if (points.length >= required) {
    return points;
  }
  const first = points[0] as Point;
  const result: Point[] = [first];
  if (points.length === 1) {
    while (result.length < required) {
      result.push({ x: first.x, y: first.y });
    }
    return result;
  }
  const heap: Segment[] = [];
  let next: Segment | null = null;
  for (let i = points.length - 1; i > 0; i--) {
    next = segmentOf(points[i - 1] as Point, points[i] as Point, i, 1, next);
    heap.push(next);
  }
  for (let i = (heap.length >> 1) - 1; i >= 0; i--) {
    sink(heap, heap[i] as Segment, i);
  }
  for (let count = points.length; count < required; count++) {
    const longest = heap[0] as Segment;
    const { from: a, point: b } = longest;
    let half: Point;
    let rest: Point;
    if (b.curve?.type === 'cubic') {
      // De Casteljau: every control point is the middle of two others
      const { x1, y1, x2, y2 } = b.curve;
      const ex = middle(a.x, x1);
      const ey = middle(a.y, y1);
      const fx = middle(x1, x2);
      const fy = middle(y1, y2);
      const gx = middle(x2, b.x);
      const gy = middle(y2, b.y);
      const hx = middle(ex, fx);
      const hy = middle(ey, fy);
      const jx = middle(fx, gx);
      const jy = middle(fy, gy);
      half = {
        x: middle(hx, jx),
        y: middle(hy, jy),
        curve: { type: 'cubic', x1: ex, y1: ey, x2: hx, y2: hy }
      };
      rest = {
        x: b.x,
        y: b.y,
        curve: { type: 'cubic', x1: jx, y1: jy, x2: gx, y2: gy }
      };
    } else {
      half = { x: middle(a.x, b.x), y: middle(a.y, b.y) };
      rest = b;
    }
    const part = longest.part / 2;
    const { place } = longest;
    const second = segmentOf(half, rest, place + part, part, longest.next);
    longest.point = half;
    longest.length = lengthOf(a, half);
    longest.part = part;
    longest.next = second;
    sink(heap, longest, 0);
    rise(heap, second);
  }
  for (let segment = next; segment; segment = segment.next) {
    result.push(segment.point);
  }
  return result;
};
