import {
  decompose,
  recompose,
  decomposeString,
  type TweenContainer,
  type TweenList,
  type TweenRecord,
  type TweenValue
} from './constants.ts';

/**
 * Interpolator created by {@link Interpolator}.
 *
 * @typeParam V - Type of the interpolated value
 * @param t - Progress, usually within `0..1`
 * @returns The interpolated value; objects and arrays are reused between
 * calls
 */
export type InterpolatorFunction<V> = (t: number) => V;

/**
 * Creates a function that interpolates between two values of the same shape:
 * strings with numbers inside, objects or arrays. Meant for plugins.
 *
 * @param a - Start value
 * @param b - End value
 * @returns Function that accepts a progress within `0..1` and returns the
 * value at that progress
 * @example
 * ```ts
 * import { Interpolator } from 'es6-tween';
 *
 * const size = Interpolator('10px', '20px');
 * size(0.5); // '15px'
 *
 * const point = Interpolator({ x: 0, y: 0 }, { x: 10, y: 20 });
 * point(0.5); // { x: 5, y: 10 }
 * ```
 */
function Interpolator(a: string, b: string): InterpolatorFunction<string>;
function Interpolator<V extends object>(
  a: V,
  b: object
): InterpolatorFunction<V>;
function Interpolator(
  a: string | object,
  b: string | object
): InterpolatorFunction<unknown> {
  // User objects are viewed as value containers from here on
  let from = a as TweenValue;
  let to = b as TweenValue;
  const isArray = Array.isArray(from) && !from.isString;
  let origin: TweenValue =
    typeof from === 'string'
      ? from
      : Array.isArray(from) && isArray
        ? from.slice()
        : { ...(from as TweenRecord) };
  if (Array.isArray(from) && isArray) {
    const toList = to as TweenList;
    for (let i = 0, len = from.length; i < len; i++) {
      if (
        from[i] !== toList[i] ||
        typeof from[i] !== 'number' ||
        typeof toList[i] === 'number'
      ) {
        decompose(i, origin as TweenContainer, from, toList);
      }
    }
  } else if (typeof from === 'object' && from !== null) {
    const fromRecord = from as TweenRecord;
    const toRecord = to as TweenRecord;
    for (const i in fromRecord) {
      if (
        fromRecord[i] !== toRecord[i] ||
        typeof fromRecord[i] !== 'number' ||
        typeof toRecord[i] === 'number'
      ) {
        decompose(i, origin as TweenContainer, fromRecord, toRecord);
      }
    }
  } else if (typeof from === 'string') {
    from = decomposeString(from);
    to = decomposeString(to);

    if (Array.isArray(from) && Array.isArray(to)) {
      let i = 1;
      while (i < from.length) {
        const prevFrom = from[i - 1];
        const prevTo = to[i - 1];
        const currTo = to[i];
        if (from[i] === currTo && typeof prevFrom === 'string') {
          from.splice(i - 1, 2, prevFrom + from[i]);
          to.splice(
            i - 1,
            2,
            typeof prevTo === 'number' && typeof currTo === 'number'
              ? prevTo + currTo
              : '' + prevTo + currTo
          );
        } else {
          i++;
        }
      }
    }
  }
  return (t: number): unknown => {
    if (isArray) {
      const fromList = from as TweenList;
      for (let i = 0, len = fromList.length; i < len; i++) {
        recompose(i, origin as TweenContainer, fromList, to as TweenList, t);
      }
    } else if (typeof origin === 'object') {
      const fromRecord = from as TweenRecord;
      for (const i in fromRecord) {
        recompose(i, origin as TweenContainer, fromRecord, to as TweenRecord, t);
      }
    } else if (typeof origin === 'string') {
      origin = recompose(0, 0, from, to, t, t, true);
    }
    return origin;
  };
}

export default Interpolator;
