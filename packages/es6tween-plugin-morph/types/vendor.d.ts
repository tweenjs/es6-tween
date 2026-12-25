/**
 * Typings of the untyped dependencies of the morph plug-in. Only the parts
 * of their APIs the plug-in uses are declared.
 */

declare module 'points.js' {
  import type { Point } from 'svg-points';

  /** Outline of a shape: points, each sub-path starting with `moveTo`. */
  export type Points = Point[];

  /** Closed polygon as `[x, y]` pairs. */
  export type Ring = Array<[number, number]>;

  /** Options of {@link autoFix}. */
  export interface AutoFixParam {
    /** Pair the sub-paths whose bounding boxes are the closest */
    closerBound?: boolean;
    /** Replace curves by an approximating polyline */
    approximate?: boolean;
    /** With `approximate`: return one {@link Ring} per sub-path */
    useAsArray?: boolean;
    /** Grow missing sub-paths from the nearest point; default `true` */
    bboxCenter?: boolean;
    /** Set by `autoFix` itself: aligns each pair of sub-paths */
    map?: (from: Points, to: Points, index: number) => Points;
  }

  /**
   * Adds points to a shape, splitting its longest segments, until it has
   * the required number. Curves are split along the curve, so the drawn
   * outline does not change. Converts the shape with {@link cubify} first.
   *
   * @param shape - Points of the shape; changed in place
   * @param pointsRequired - Number of points the shape should have
   * @returns The shape, with at least `pointsRequired` points
   */
  export function add(shape: Points, pointsRequired: number): Points;

  /**
   * Converts the quadratic curves and arcs of a shape to cubic curves.
   *
   * @param shape - Points of the shape; changed in place
   * @returns The shape
   */
  export function cubify(shape: Points): Points;

  /**
   * Gives a straight segment the form of a cubic curve wherever the other
   * shape has a curve at the same point, so both use the same command.
   *
   * @param fromShape - Points to change in place
   * @param toShape - Points to match
   * @returns `fromShape`
   */
  export function autoCurvePoint(fromShape: Points, toShape: Points): Points;

  /**
   * Reverses the direction of a shape when it runs the other way round
   * than another one.
   *
   * @param fromShape - Points of the shape to turn
   * @param toShape - Points of the shape to match
   * @returns `fromShape`, or its reversed copy
   */
  export function autoReverse(fromShape: Points, toShape: Points): Points;

  /**
   * Changes the point a shape starts at to the one closest to the start of
   * another shape, with {@link moveIndex}.
   *
   * @param fromShape - Points of the shape to turn
   * @param toShape - Points of the shape to match
   * @returns `fromShape`, or its reordered copy
   */
  export function autoIndex(fromShape: Points, toShape: Points): Points;

  /**
   * The part of {@link autoFix} after the first {@link autoReverse}: gives
   * both shapes as many sub-paths and points, and aligns each pair of
   * sub-paths with `param.map`.
   *
   * @param fromShape - Points of the start shape; changed in place
   * @param toShape - Points of the end shape; changed in place
   * @param param - Options
   * @returns The `[from, to]` pair
   */
  export function autoNormalise(
    fromShape: Points,
    toShape: Points,
    param: AutoFixParam
  ): [Points, Points];

  /**
   * Changes the point a shape starts at.
   *
   * @param shape - Points of the shape
   * @param offset - Number of points to shift the start by
   * @returns The reordered points
   */
  export function moveIndex(shape: Points, offset: number): Points;

  /**
   * Reverses the direction of a shape.
   *
   * @param shape - Points of the shape
   * @returns The reversed points
   */
  export function reverse(shape: Points): Points;

  /**
   * Makes two shapes compatible for point-to-point interpolation: same
   * number of sub-paths and points, matching directions and start points.
   *
   * @param fromShape - Points of the start shape
   * @param toShape - Points of the end shape
   * @param param - Options; `map` and `bboxCenter` are written to it
   * @returns The fixed `[from, to]` pair: rings per sub-path when
   * `approximate` and `useAsArray` apply, points otherwise
   */
  export function autoFix(
    fromShape: Points,
    toShape: Points,
    param?: AutoFixParam
  ): [Points | Ring[], Points | Ring[]];
}

declare module 'flubber' {
  /** Closed polygon as `[x, y]` pairs. */
  export type Ring = Array<[number, number]>;

  /** Shape accepted by flubber: a ring or the `d` of a path. */
  export type Shape = Ring | string;

  /** Options of {@link interpolateAll}. */
  export interface InterpolateAllOptions {
    /** Longest segment before points are added; default `10` */
    maxSegmentLength?: number;
    /** Interpolate to path strings instead of rings; default `true` */
    string?: boolean;
    /** Return one interpolator of a combined path; default `false` */
    single?: boolean;
  }

  /**
   * Interpolates between two lists of shapes, pairwise.
   *
   * @param fromShapes - Start shapes
   * @param toShapes - End shapes, as many as the start shapes
   * @param options - Options; `single: true` combines every shape
   * @returns Interpolator of the rings of all shapes
   */
  export function interpolateAll(
    fromShapes: Shape[],
    toShapes: Shape[],
    options: InterpolateAllOptions & { single: true; string: false }
  ): (t: number) => Ring[];

  /**
   * Interpolates between two lists of shapes, pairwise.
   *
   * @param fromShapes - Start shapes
   * @param toShapes - End shapes, as many as the start shapes
   * @param options - Options; `single: true` combines every shape
   * @returns Interpolator of the `d` of the combined path
   */
  export function interpolateAll(
    fromShapes: Shape[],
    toShapes: Shape[],
    options: InterpolateAllOptions & { single: true; string?: true }
  ): (t: number) => string;
}
