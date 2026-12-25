/**
 * Morph plug-in for ES6 tween
 * (c) 2017, @dalisoft
 * Licensed under MIT-License
 */
import {
  Interpolator,
  Plugins,
  type InterpolatorFunction,
  type TweenPlugin
} from 'es6-tween';
import { interpolateAll, type Ring } from 'flubber';
import { autoFix } from 'points.js';
import {
  toPath as toD,
  type Point,
  type ShapeType
} from 'svg-points';
import {
  boundOutlines,
  curveOutlines,
  exactPath,
  fixOutlines,
  interpolateScaled,
  isDrawable,
  isNode,
  isSingle,
  nodeFetch,
  safePoints,
  type MainAttributes,
  type ShapeSource,
  type StyleValues
} from './js/helpers.ts';
import toPath, {
  compilePath,
  interpolateCompiled,
  type CompiledPath
} from './js/interpolatePath.ts';
import {
  alignOutlines,
  matchDirection,
  reverseOutline,
  turnOutline
} from './js/outlines.ts';

export type {
  AttributeSet,
  MainAttributes,
  ShapeProps,
  ShapeSource,
  ShapeSourceResult,
  StyleValues
} from './js/helpers.ts';

/** Options of a morph: the shape and how its points are prepared. */
export interface MorphOptions {
  /** Shape to morph from or to; the tweened node when omitted at the start */
  shape?: ShapeSource;
  /** Reverse the direction of the outline */
  reverse?: boolean;
  /** Shift the point the outline starts at */
  moveIndex?: number;
  /** Morph through `flubber` for smoother results on multi-path shapes */
  approximate?: boolean;
  /** `false` keeps the order of sub-paths instead of pairing the closest */
  closerBound?: boolean;
}

/** Value of the `morph` property: a shape, or options with a shape. */
export type MorphValue = ShapeSource | MorphOptions;

/** State the plug-in keeps on the tween. */
export interface MorphState {
  /** Node of the tween */
  node: SVGElement;
  /** Path the morph is drawn on: the node, or the path that replaced it */
  __node: SVGElement;
  /** `flubber` interpolator, when `approximate` applies */
  __flubber: ((t: number) => string) | undefined;
  /** Points of the start shape */
  __fromPoints: Point[];
  /** Points of the end shape */
  __toPoints: Point[];
  /** Both outlines prepared for drawing; `null` when they cannot be */
  __plan: CompiledPath | null;
  /** Interpolator of the presentation values */
  style: InterpolatorFunction<StyleValues>;
}

/* global SVGElement, SVGPathElement */
const isSVGSupport = typeof window !== 'undefined' && !!window.SVGElement;
if (!isSVGSupport) {
  throw new Error('SVG Support requires to work this plug-in');
}
const ns = 'http://www.w3.org/2000/svg';

/**
 * Tells whether a morph value is an options object rather than a shape.
 *
 * @param value - Value of the `morph` property
 * @returns `true` for options
 */
const isOptions = (value: MorphValue | undefined): value is MorphOptions =>
  typeof value === 'object' &&
  value !== null &&
  (value as Partial<Element>).nodeType === undefined &&
  (value as { type?: unknown }).type === undefined;

/**
 * Reads the points of a shape, with the options that change them applied.
 *
 * @param shape - Shape to read
 * @param options - Options of the shape
 * @returns The points
 */
const readPoints = (shape: ShapeType, options: MorphOptions): Point[] => {
  let points = safePoints(shape);
  if (options.moveIndex) {
    points = turnOutline(points, options.moveIndex);
  }
  if (options.reverse) {
    points = reverseOutline(points);
  }
  return points;
};

/**
 * Prepares a morph through `flubber`.
 *
 * `flubber` closes every sub-path. Where that changes a shape, the shape
 * itself is drawn at the very start or end of the morph.
 *
 * @param start - Points of the start shape; changed in place
 * @param end - Points of the end shape; changed in place
 * @param closerBound - Pair the sub-paths that are close to each other
 * @returns Interpolator of the path data, or `undefined` when only one
 * sub-path is left on both sides once those without a line are dropped
 */
const approximate = (
  start: Point[],
  end: Point[],
  closerBound: boolean
): ((t: number) => string) | undefined => {
  const first = exactPath(start);
  const last = exactPath(end);
  const { from, to, scale } = boundOutlines(matchDirection(start, end), end);
  if (isSingle(from, to)) {
    return undefined;
  }
  // With `useAsArray`: a ring per sub-path
  const [a, b] = autoFix(from, to, {
    closerBound,
    approximate: true,
    useAsArray: true
  }) as [Ring[], Ring[]];
  const draw =
    scale < 1
      ? interpolateScaled(a, b, scale)
      : interpolateAll(a, b, { single: true });
  if (first === undefined && last === undefined) {
    return draw;
  }
  return (t) => (t === 0 ? first : t === 1 ? last : undefined) ?? draw(t);
};

/**
 * Morphs the outline of an SVG shape into another one. Shapes other than
 * `<path>` are replaced by a path when the tween starts.
 *
 * Importing the module registers the plug-in as `morph`.
 *
 * @example
 * ```ts
 * import { Tween } from 'es6-tween';
 * import 'es6tween-plugin-morph';
 *
 * new Tween(document.querySelector('#shape'), {
 *   morph: { shape: document.querySelector('#circle') }
 * })
 *   .to({ morph: { shape: document.querySelector('#star'), reverse: true } }, 2000)
 *   .start();
 * ```
 */
export const morph: TweenPlugin<MorphState, MorphValue> = {
  /**
   * Reads both shapes and makes their outlines compatible.
   *
   * @param start - Start value: a shape or options; the node when omitted
   * @param end - End value: a shape or options
   * @returns The tween
   */
  init(start: MorphValue | undefined, end: MorphValue) {
    let node: SVGElement = this.node;
    const style1: StyleValues = {};
    const attr1: MainAttributes = {};
    const style2: StyleValues = {};
    const attr2: MainAttributes = {};
    const startOptions: MorphOptions = isOptions(start) ? start : {};
    const endOptions: MorphOptions = isOptions(end) ? end : {};
    const startShape: ShapeSource =
      startOptions.shape || (start as ShapeSource | undefined) || node;
    const endShape: ShapeSource = endOptions.shape || (end as ShapeSource);
    // The core would walk through the document from a node, and write into
    // the nodes: colours as `rgb(,255,,,…`. It looks at this after each `init`
    morph.skipProcess = isNode(startShape) || isNode(endShape);
    // `svg-points` reads the geometry and ignores the extra `elem`
    const shape1 = nodeFetch(startShape, style1, attr1) as ShapeType;
    const shape2 = nodeFetch(endShape, style2, attr2) as ShapeType;
    const from = readPoints(shape1, startOptions);
    const to = readPoints(shape2, endOptions);
    let a: Point[] = [];
    let b: Point[] = [];
    this.__flubber = undefined;
    if (
      (startOptions.approximate || endOptions.approximate) &&
      // It has no effect on single outlines
      !isSingle(from, to)
    ) {
      this.__flubber = approximate(
        from,
        to,
        startOptions.closerBound !== false && endOptions.closerBound !== false
      );
    }
    if (!this.__flubber) {
      [a, b] = alignOutlines(from, to, { closerBound: true, turnOpen: true });
      // That can leave outlines a frame cannot draw: a start outline longer
      // than the end one (every frame would throw), or a shorter one, curves
      // of different types or sub-paths that start at different points (parts
      // would be missing). It changed the points: read them again
      if (!isDrawable(a, b)) {
        const fix = a.length > b.length ? fixOutlines : curveOutlines;
        [a, b] = fix(
          readPoints(shape1, startOptions),
          readPoints(shape2, endOptions),
          { closerBound: true }
        );
      }
    }
    if (node instanceof SVGElement && !(node instanceof SVGPathElement)) {
      const path = document.createElementNS(ns, 'path');
      for (const p in attr1) {
        path.setAttribute(p, attr1[p] as string);
      }
      path.setAttribute(
        'd',
        this.__flubber ? this.__flubber(0) : toD(a)
      );
      if (node.parentNode) {
        node.parentNode.replaceChild(path, node);
        node = path;
      }
    }
    this.__node = node;
    this.style = Interpolator(style1, style2);
    this.__fromPoints = a;
    this.__toPoints = b;
    this.__plan = compilePath(this.__fromPoints, this.__toPoints);
    return this;
  },
  /**
   * Draws the outline at the current progress.
   *
   * @param _currentValue - Unused
   * @param _start - Unused
   * @param _end - Unused
   * @param v - Eased progress
   */
  update(
    _currentValue: MorphValue,
    _start: MorphValue | undefined,
    _end: MorphValue,
    v: number
  ): void {
    const plan = this.__plan;
    const d = this.__flubber
      ? this.__flubber(v)
      : plan
        ? interpolateCompiled(plan, v)
        : toPath(this.__fromPoints, this.__toPoints, v);
    const s = this.style(v);
    const node = this.__node;
    const nodeStyle = node.style as CSSStyleDeclaration &
      Record<string, unknown>;
    node.setAttribute('d', d);
    for (const p in s) {
      nodeStyle[p] = s[p];
    }
  }
};

Plugins.morph = morph;

export default morph;
