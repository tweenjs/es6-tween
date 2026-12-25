import {
  decompose,
  recompose,
  decomposeString,
  type TweenContainer,
  type TweenKey,
  type TweenList,
  type TweenRecord,
  type TweenValue
} from './constants.ts';
import {
  alignTokens,
  copyValue,
  isColorChannel,
  isRelativeText,
  keepSpelling,
  mergeTokens,
  paddedNumbers,
  relative,
  shallowCopy,
  tokenize
} from './tokens.ts';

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
 * Interpolator of a start string.
 *
 * @param start - Start string
 * @param b - End value: a string, the tokens of one, or a number. Anything
 * else is no end value, so the string stays as it is
 * @returns The frame function
 */
function stringInterpolator(
  start: string,
  b: TweenValue
): InterpolatorFunction<unknown> {
  const padded = paddedNumbers;
  const from = decomposeString(start);
  const end = typeof b === 'number' ? String(b) : b;
  if (typeof from === 'string') {
    // Text with `=` in second place is never split; the end value replaces it
    return (): unknown => end ?? start;
  }
  if (typeof end === 'string') {
    const split = isRelativeText(end) ? tokenize(end) : decomposeString(end);
    if (typeof split === 'string') {
      return (): string => start;
    }
    const to = alignTokens(from, split);
    if (paddedNumbers !== padded) {
      keepSpelling(start, end, from, to, to !== split);
    }
    mergeTokens(from, to, true);
    return tokenInterpolator(from, to);
  }
  if (Array.isArray(end) && end.isString) {
    const to = alignTokens(from, end);
    mergeTokens(from, to, to !== end);
    return tokenInterpolator(from, to);
  }
  return (): string => start;
}

/**
 * Prepares one start value that is not a number facing a number. Strings are
 * replaced by their tokens, and nested objects are start value and output in
 * one, so each frame would begin with the result of the last one. Hence the
 * work is done on copies, which are made only when a value needs one.
 *
 * @param key - Key of the value
 * @param start - Start values of the caller; never changed
 * @param from - Start values prepared so far: `start` itself, or its copy
 * @param to - End values; strings are replaced by their tokens
 * @param output - Object that will receive the values
 * @returns `from`, or a new copy of `start` in its place
 */
function prepareStart<C extends TweenContainer>(
  key: TweenKey,
  start: C,
  from: C,
  to: TweenContainer,
  output: C
): C {
  const value = (start as TweenRecord)[key];
  let own = from;
  if (
    typeof value === 'string' ||
    (typeof value === 'object' && value !== null)
  ) {
    if (own === start) {
      own = shallowCopy(start);
    }
    if (typeof value === 'object') {
      (own as TweenRecord)[key] = copyValue(value);
    }
  }
  decompose(key, output, own, to);
  return own;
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
  const start = a as TweenValue;
  const to = b as TweenContainer;
  if (typeof start === 'string') {
    return stringInterpolator(start, b as TweenValue);
  }
  if (Array.isArray(start) && !start.isString) {
    const origin: TweenList = start.slice();
    const toList = to as TweenList;
    let from: TweenList = start;
    // `decompose` has nothing to do for two numbers, so they are skipped
    for (let i = 0, len = start.length; i < len; i++) {
      if (typeof start[i] !== 'number' || typeof toList[i] !== 'number') {
        from = prepareStart(i, start, from, toList, origin);
      }
    }
    return listInterpolator(from, toList, origin);
  }
  const origin: TweenRecord = { ...(start as TweenRecord) };
  const given = start as TweenRecord;
  let from = given;
  if (typeof start === 'object' && start !== null) {
    const toRecord = to as TweenRecord;
    for (const i in given) {
      if (i === '__proto__') {
        // `JSON.parse` can create such a key; whoever copies the output with a
        // plain loop would replace a prototype with it
        delete origin[i];
        from = from === given ? shallowCopy(given) : from;
      } else if (
        typeof given[i] !== 'number' ||
        typeof toRecord[i] !== 'number'
      ) {
        from = prepareStart(i, given, from, toRecord, origin);
      }
    }
  }
  // One closure per kind of value, so a frame does not test the kind again;
  // number pairs, the common case, are interpolated without a call.
  return recordInterpolator(from, to as TweenRecord, origin);
}

export default Interpolator;
