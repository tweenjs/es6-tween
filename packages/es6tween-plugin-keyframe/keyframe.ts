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
    const keyFrame: Keyframes = endKeyFrame || startKeyFrame;
    const keyframePositions: number[] = [];
    const keyframeValues: KeyframeValues[] = [];
    const keyframeEasings: EasingFunction[] = [];
    const keyframeInterpolators: Array<InterpolatorFunction<KeyframeValues>> =
      [];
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
      if (newPosition !== getPosition) {
        // The key was present a moment ago: it comes from the loop itself
        const value = keyFrame[getPosition] as KeyframeValues;
        keyFrame[newPosition] = value;
        delete keyFrame[getPosition];
      }
    }
    for (const position in keyFrame) {
      keyframePositions.push(+position);
    }
    for (let i = 1, len = keyframePositions.length; i < len; i++) {
      const prev = keyframePositions[i - 1] as number;
      const curr = keyframePositions[i] as number;

      if (curr < prev) {
        keyframePositions.splice(i - 1, 0, curr);
        keyframePositions.splice(i + 1, 1);
      }
    }
    for (let i = 0, len = keyframePositions.length; i < len; i++) {
      // Every position was collected from the keys of `keyFrame`
      keyframeValues.push(
        keyFrame[keyframePositions[i] as number] as KeyframeValues
      );
    }
    if (keyframePositions[0] !== 0) {
      const _o: KeyframeValues = {};
      for (const key in keyframeValues[0]) {
        _o[key] = TweenInstance.object[key];
      }
      keyframePositions.unshift(0);
      keyframeValues.unshift(_o);
    }
    for (let i = 0, len = keyframeValues.length; i < len; i++) {
      const val = keyframeValues[i] as KeyframeValues;
      if (i) {
        const prev = keyframeValues[i - 1] as KeyframeValues;
        if (val && val.easing) {
          keyframeEasings.push(val.easing);
          delete val.easing;
        }
        if (Array.isArray(prev.scaleX)) {
          prev.scaleX = prev.scaleX.pop();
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
    if (shouldStartInterpolation) {
      const currentPosition = keyframePositions[
        currentIndexOfKeyFrames
      ] as number;
      // `undefined` past the last keyframe; the arithmetic then yields NaN,
      // exactly as the untyped implementation did
      const nextPosition = keyframePositions[
        currentIndexOfKeyFrames + 1
      ] as number;
      if (t > currentPosition) {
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
