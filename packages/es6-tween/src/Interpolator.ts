import {
  decompose,
  recompose,
  decomposeString,
  RGB,
  RGBA,
  type TweenContainer,
  type TweenList,
  type TweenRecord,
  type TweenValue
} from './constants.ts';
import { relative } from './tokens.ts';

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
 * Same answer as `isRGBColor(v, i) || isRGBColor(v, i, RGBA)` for a number
 * token, but it only reads indices that exist. `isRGBColor` reads `v[i - 5]`
 * and friends even for the first tokens; an index below `0` is not an
 * element, so the engine leaves its fast element access and does a generic
 * property lookup that walks the prototype chain.
 *
 * @param v - Tokens of a decomposed string
 * @param i - Index of a number token
 * @returns `true` when the token is the red, green or blue channel
 */
function isColorChannel(v: TweenList, i: number): boolean {
  for (let back = 1; back <= 5 && back <= i; back += 2) {
    const token = v[i - back];
    if (token === RGB || token === RGBA) {
      return true;
    }
  }
  return false;
}

/**
 * Joins two decomposed strings at progress `t`: exactly what
 * `recompose(0, 0, from, to, t, t, true)` does for two token lists, with the
 * colour-channel test done by {@link isColorChannel}.
 *
 * @param from - Tokens of the start string; relative numbers are committed
 * into it when `t === 1`
 * @param to - Tokens of the end string
 * @param t - Progress
 * @returns The interpolated string
 */
function joinTokens(from: TweenList, to: TweenList, t: number): string {
  let result = '';
  for (let i = 0, len = from.length; i < len; i++) {
    const f = from[i];
    if (typeof f !== 'number') {
      result += f;
      continue;
    }
    const e = to[i];
    let value: number;
    if (typeof e === 'string' && e[1] === '=') {
      const amount = relative(e);
      value = f + amount * t;
      if (isColorChannel(from, i)) {
        value |= 0;
      }
      result += value;
      if (t === 1) {
        from[i] = f + amount;
      }
      continue;
    }
    value = typeof e === 'number' ? f + (e - f) * t : f + (Number(e) - f) * t;
    if (isColorChannel(from, i)) {
      value |= 0;
    }
    result += value;
  }
  return result;
}

/**
 * Merges every token that does not change into the literal before it, in
 * place and in one pass. It leaves both lists exactly as the former loop
 * did, which called `splice` once per merge and so moved the whole rest of
 * both lists every time (quadratic in the number of tokens):
 *
 * - while `from[i] === to[i]` and `from[i - 1]` is text, the two `from`
 *   tokens become `from[i - 1] + from[i]` and the two `to` tokens become
 *   their sum (two numbers) or their concatenation;
 * - `to` loses one token per merge; its tokens past the end of `from` stay.
 *
 * @param from - Tokens of the start string; updated in place
 * @param to - Tokens of the end string; updated in place
 */
function mergeTokens(from: TweenList, to: TweenList): void {
  const fromLength = from.length;
  const toLength = to.length;
  // `w` tokens are final; `r` is the next unread token of both lists
  let w = 1;
  for (let r = 1; r < fromLength; r++) {
    const f = from[r];
    const e = to[r];
    const prevFrom = from[w - 1];
    if (f === e && typeof prevFrom === 'string') {
      const prevTo = to[w - 1];
      from[w - 1] = prevFrom + f;
      to[w - 1] =
        typeof prevTo === 'number' && typeof e === 'number'
          ? prevTo + e
          : '' + prevTo + e;
    } else {
      if (w !== r) {
        from[w] = f;
        if (r < toLength) {
          to[w] = e;
        }
      }
      w++;
    }
  }
  if (w < fromLength) {
    const merged = fromLength - w;
    from.length = w;
    if (toLength > fromLength) {
      // The tokens past the end of `from` move down by the merge count
      for (let j = fromLength; j < toLength; j++) {
        to[j - merged] = to[j];
      }
    }
    to.length = toLength - merged;
  }
}

/**
 * Frame function of an array interpolator.
 *
 * Each kind of value has its own factory on purpose: a closure then captures
 * only the parameters of its factory. With all closures written inside
 * {@link Interpolator}, JavaScriptCore allocated several scopes on every
 * creation and Bun created small array and object interpolators far slower.
 *
 * @param from - Prepared start values
 * @param to - Prepared end values
 * @param output - Array that receives the values and is returned
 * @returns The frame function
 */
function listInterpolator(
  from: TweenList,
  to: TweenList,
  output: TweenList
): InterpolatorFunction<unknown> {
  return (t: number): unknown => {
    for (let i = 0, len = from.length; i < len; i++) {
      const f = from[i];
      const e = to[i];
      if (typeof f === 'number' && typeof e === 'number') {
        // What `recompose` does for two numbers: equal ones are not written
        if (f !== e) {
          output[i] = f + (e - f) * t;
        }
      } else {
        recompose(i, output, from, to, t);
      }
    }
    return output;
  };
}

/**
 * Frame function of an object interpolator. See {@link listInterpolator} for
 * why it is a factory of its own.
 *
 * @param from - Prepared start values
 * @param to - Prepared end values
 * @param output - Object that receives the values and is returned
 * @returns The frame function
 */
function recordInterpolator(
  from: TweenRecord,
  to: TweenRecord,
  output: TweenRecord
): InterpolatorFunction<unknown> {
  return (t: number): unknown => {
    for (const i in from) {
      const f = from[i];
      const e = to[i];
      if (typeof f === 'number' && typeof e === 'number') {
        // What `recompose` does for two numbers: equal ones are not written
        if (f !== e) {
          output[i] = f + (e - f) * t;
        }
      } else {
        recompose(i, output, from, to, t);
      }
    }
    return output;
  };
}

/**
 * Frame function of two strings that were both split into tokens here.
 *
 * @param from - Tokens of the start string
 * @param to - Tokens of the end string
 * @returns The frame function
 */
function tokenInterpolator(
  from: TweenList,
  to: TweenList
): InterpolatorFunction<string> {
  return (t: number): string => joinTokens(from, to, t);
}

/**
 * Frame function of everything else: strings that could not be joined
 * directly. `origin` can change its kind between frames here, so the kind is
 * tested on every frame.
 *
 * @param isArray - Whether the start value was a plain array
 * @param origin - First output value
 * @param from - Prepared start value
 * @param to - Prepared end value
 * @returns The frame function
 */
function genericInterpolator(
  isArray: boolean,
  origin: TweenValue,
  from: TweenValue,
  to: TweenValue
): InterpolatorFunction<unknown> {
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
    // `decompose` has nothing to do for two numbers, so they are skipped
    // (the former test here was always true and called it for every value)
    for (let i = 0, len = from.length; i < len; i++) {
      const f = from[i];
      const e = toList[i];
      if (typeof f !== 'number' || typeof e !== 'number') {
        decompose(i, origin as TweenContainer, from, toList);
      }
    }
  } else if (typeof from === 'object' && from !== null) {
    const fromRecord = from as TweenRecord;
    const toRecord = to as TweenRecord;
    for (const i in fromRecord) {
      const f = fromRecord[i];
      const e = toRecord[i];
      if (typeof f !== 'number' || typeof e !== 'number') {
        decompose(i, origin as TweenContainer, fromRecord, toRecord);
      }
    }
  } else if (typeof from === 'string') {
    const fresh = typeof to === 'string';
    from = decomposeString(from);
    to = decomposeString(to);

    if (Array.isArray(from) && Array.isArray(to)) {
      mergeTokens(from, to);
      // `to` was made here from a string, so `recompose` would always take
      // its token-joining path: join the tokens directly.
      if (fresh && from.isString && to.isString) {
        return tokenInterpolator(from, to);
      }
    }
  }
  // One closure per kind of value, so a frame does not test the kind again;
  // number pairs, the common case, are interpolated without a call.
  if (isArray) {
    return listInterpolator(
      from as TweenList,
      to as TweenList,
      origin as TweenList
    );
  } else if (typeof origin === 'object') {
    return recordInterpolator(
      from as TweenRecord,
      to as TweenRecord,
      origin as TweenRecord
    );
  }
  return genericInterpolator(isArray, origin, from, to);
}

export default Interpolator;
