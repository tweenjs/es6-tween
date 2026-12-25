/*!
 * @name Keyframe Plugin
 * @description Use CSS-keyframes in es6-tween to get more powerful control, better browser support and maybe faster performance (not always)
 * @license MIT-License
 * @requires: es6-tween core files for running this plugin
 */
import {
  Interpolator,
  Plugins,
  type EasingFunction,
  type InterpolatorFunction,
  type TweenPlugin
} from 'es6-tween';

/** Values of one keyframe: property name → value, plus an optional easing. */
export interface KeyframeValues {
  /** Easing of the segment that ends at this keyframe */
  easing?: EasingFunction;
  [property: string]: unknown;
}

/**
 * Keyframes by position. A position is a fraction (`0.5`), a percentage
 * (`50`, `'50%'`), milliseconds (`'500ms'`) or seconds (`'0.5sec'`).
 */
export interface Keyframes {
  [position: string]: KeyframeValues;
}

/** What the plugin needs from, and keeps on, the tween. */
export interface KeyframeState {
  /** Object being tweened */
  object: Record<string, unknown>;
  /** Normalised positions of the keyframes, `0..1`, ascending */
  keyframePositions: number[];
  /** One interpolator per segment between two keyframes */
  keyframeInterpolators: Array<InterpolatorFunction<KeyframeValues>>;
  /** Easing of each segment that has one */
  keyframeEasings: EasingFunction[];
}

/** Deepest level of nested objects and arrays that {@link copyValue} copies. */
const COPY_DEPTH = 8;

/**
 * Tells whether writing `key` could reach a prototype.
 *
 * @param key - Property name taken from user data
 * @returns `true` for `__proto__`, `constructor` and `prototype`
 */
const isUnsafeKey = (key: string): boolean =>
  key === '__proto__' || key === 'constructor' || key === 'prototype';

/**
 * @param value - Any value
 * @returns `true` for an object made by `{}` or without a prototype
 */
const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

/**
 * Copies plain objects and arrays, because `Interpolator` writes decomposed
 * values into what it is given. Other values are shared. Keys that could reach
 * a prototype are dropped.
 *
 * @param value - Value of a keyframe
 * @param depth - Current nesting level
 * @returns The copy
 */
const copyValue = (value: unknown, depth: number): unknown => {
  if (depth >= COPY_DEPTH || value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => copyValue(item, depth + 1));
  }
  const proto: unknown = Object.getPrototypeOf(value);
  // Class instances keep their identity; a keyframe itself is always copied
  if (depth && proto !== Object.prototype && proto !== null) {
    return value;
  }
  const source = value as Record<string, unknown>;
  const copy: Record<string, unknown> = {};
  for (const key in source) {
    if (!isUnsafeKey(key)) {
      copy[key] = copyValue(source[key], depth + 1);
    }
  }
  return copy;
};

/** What the core leaves of a position after its decimal point. */
const POSITION_TAIL = /^\d+(?:%|ms|sec)?$/;

/** What the core leaves of a position before its decimal point. */
const POSITION_HEAD = /^\d*$/;

/**
 * Puts back positions with a decimal point. Before `init` runs the core reads
 * `.` in a key as a path, so `'33.3%'` arrives as `{ 33: { '3%': … } }`.
 * Such a part is told apart from a property by its value, a plain object, at
 * a name under which the tweened object holds no object.
 *
 * @param keyFrame - Keyframes as the core left them; not changed
 * @param object - Object being tweened, if there is one
 * @returns `keyFrame` itself when nothing was split, else a repaired copy
 */
const joinPositions = (
  keyFrame: Keyframes,
  object: Record<string, unknown> | null | undefined
): Keyframes => {
  let joined: Keyframes | undefined;
  for (const head in keyFrame) {
    const values = keyFrame[head];
    if (!POSITION_HEAD.test(head) || !isPlainObject(values)) {
      continue;
    }
    let rest: KeyframeValues | undefined;
    for (const tail in values) {
      const value = values[tail];
      if (
        !POSITION_TAIL.test(tail) ||
        !isPlainObject(value) ||
        typeof object?.[tail] === 'object'
      ) {
        continue;
      }
      // A null prototype: nothing is inherited under a position
      joined ??= Object.assign(Object.create(null) as Keyframes, keyFrame);
      // The copy leaves out keys that could reach a prototype
      rest ??= copyValue(values, 0) as KeyframeValues;
      delete rest[tail];
      joined[head + '.' + tail] = value as KeyframeValues;
    }
    if (rest && joined) {
      // Keyframes at the position before the point keep their own values
      if (Object.keys(rest).length) {
        joined[head] = rest;
      } else {
        delete joined[head];
      }
    }
  }
  return joined || keyFrame;
};

/**
 * Tweens an object through CSS-like keyframes given under the `keyframe`
 * property.
 *
 * @example
 * ```ts
 * import { Tween, Easing } from 'es6-tween';
 * import 'es6tween-plugin-keyframe';
 *
 * new Tween({ x: 0, opacity: 1 })
 *   .to(
 *     {
 *       keyframe: {
 *         '50%': { x: 100, easing: Easing.Quadratic.Out },
 *         '100%': { x: 50, opacity: 0 }
 *       }
 *     },
 *     2000
 *   )
 *   .start();
 * ```
 */
export const keyframe: TweenPlugin<KeyframeState, Keyframes> = {
  /**
   * Normalises the keyframe positions and builds one interpolator per
   * segment.
   *
   * @param startKeyFrame - Keyframes given in the start values
   * @param endKeyFrame - Keyframes given in the target values
   */
  init(startKeyFrame: Keyframes | undefined, endKeyFrame: Keyframes): void {
    const TweenInstance = this;
    const keyFrame = joinPositions(
      endKeyFrame || startKeyFrame,
      TweenInstance.object
    );
    const keyframePositions: number[] = [];
    const keyframeValues: KeyframeValues[] = [];
    const keyframeEasings: EasingFunction[] = [];
    const keyframeInterpolators: Array<InterpolatorFunction<KeyframeValues>> =
      [];
    // Collected apart: the user's object is read, never rewritten
    const byPosition: Record<number, KeyframeValues> = Object.create(null);
    for (const position in keyFrame) {
      const floatedValue = parseFloat(position);
      const getPosition = isNaN(+position) ? position : +position;
      const newPosition =
        floatedValue === 0
          ? 0
          : position.indexOf('ms') > -1
            ? floatedValue / TweenInstance._duration
            : position.indexOf('sec') > -1
              ? (floatedValue * 1000) / TweenInstance._duration
              : floatedValue <= 1
                ? floatedValue
                : floatedValue / 100;
      // A converted key wins over a literal key of the same position
      if (newPosition !== getPosition || !(newPosition in byPosition)) {
        byPosition[newPosition] = copyValue(
          keyFrame[position],
          0
        ) as KeyframeValues;
      }
    }
    for (const position in byPosition) {
      keyframePositions.push(+position);
    }
    keyframePositions.sort((a, b) => a - b);
    for (let i = 0, len = keyframePositions.length; i < len; i++) {
      // Every position was collected from the keys of `byPosition`
      keyframeValues.push(
        byPosition[keyframePositions[i] as number] as KeyframeValues
      );
    }
    if (keyframePositions[0] !== 0) {
      const _o: KeyframeValues = {};
      for (const key in keyframeValues[0]) {
        if (!isUnsafeKey(key)) {
          _o[key] = copyValue(TweenInstance.object[key], 1);
        }
      }
      keyframePositions.unshift(0);
      keyframeValues.unshift(_o);
    }
    for (let i = 0, len = keyframeValues.length; i < len; i++) {
      const val = keyframeValues[i] as KeyframeValues;
      if (i) {
        const prev = keyframeValues[i - 1] as KeyframeValues;
        if (val && val.easing) {
          // Indexed by segment: not every segment has an easing
          keyframeEasings[i - 1] = val.easing;
          delete val.easing;
        }
        if (Array.isArray(prev.scaleX)) {
          prev.scaleX = prev.scaleX[prev.scaleX.length - 1];
        }
        keyframeInterpolators.push(Interpolator(prev, val));
      }
    }
    this.keyframePositions = keyframePositions;
    this.keyframeInterpolators = keyframeInterpolators;
    this.keyframeEasings = keyframeEasings;
  },
  /**
   * Finds the segment the progress falls into and applies its interpolated
   * values to the object.
   *
   * @param _c - Unused
   * @param _s - Unused
   * @param _e - Unused
   * @param t - Eased progress of the tween
   */
  update(
    _c: Keyframes,
    _s: Keyframes | undefined,
    _e: Keyframes,
    t: number
  ): void {
    let currentIndexOfKeyFrames = 0;
    const keyframePositions = this.keyframePositions;
    const keyframeInterpolators = this.keyframeInterpolators;
    const TweenObject = this.object;
    const keyframeEasings = this.keyframeEasings;
    let i = 0;
    let shouldStartInterpolation = false;
    const getEqualElapsed =
      t > 1 ? Math.abs(Math.round(t) - t) : t < 0 ? t : 0;
    t = t > 1 ? 1 : t < 0 ? 0 : t;
    while (i < keyframePositions.length) {
      if (t > (keyframePositions[i] as number)) {
        currentIndexOfKeyFrames = i;
        shouldStartInterpolation = true;
      }
      i++;
    }
    // Progress 0 applies the first keyframe, so a reversed tween returns to it
    // (negative progress keeps holding, as before)
    if (shouldStartInterpolation || (t === 0 && getEqualElapsed === 0)) {
      const currentPosition = keyframePositions[
        currentIndexOfKeyFrames
      ] as number;
      // `undefined` past the last keyframe; the arithmetic then yields NaN,
      // exactly as the untyped implementation did
      const nextPosition = keyframePositions[
        currentIndexOfKeyFrames + 1
      ] as number;
      if (t >= currentPosition) {
        const calculatedPosition = nextPosition - currentPosition;
        const closerPosition = 1 / calculatedPosition;
        const offset = t - currentPosition;
        const calculatedElapsed = closerPosition * offset;
        let currentElapsed = calculatedElapsed + getEqualElapsed;
        const ease = keyframeEasings[currentIndexOfKeyFrames];
        if (ease) {
          currentElapsed = ease(currentElapsed);
        }
        const interpolate = keyframeInterpolators[currentIndexOfKeyFrames];
        if (interpolate) {
          const interpolator = interpolate(currentElapsed);
          for (const p in interpolator) {
            TweenObject[p] = interpolator[p];
          }
        }
      }
    }
  }
};

Plugins.keyframe = keyframe;

export default keyframe;
