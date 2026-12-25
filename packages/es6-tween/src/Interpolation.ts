import { RGB, RGBA, STRING_PROP } from './constants.ts';
import type {
  TweenContainer,
  TweenList,
  TweenRecord,
  TweenValue
} from './constants.ts';

/**
 * Interpolates through a list of values.
 *
 * @param v - Values to pass through, the first one being the start value
 * @param k - Eased progress, usually within `0..1`
 * @param value - Current value of the property; object and array results are
 * written into it instead of allocating
 * @returns The interpolated value
 */
export type InterpolationFunction = (
  v: TweenList,
  k: number,
  value?: TweenValue
) => TweenValue;

/** Interpolation per property name. */
export interface InterpolationMap {
  [property: string]: InterpolationFunction | undefined;
}

/** Anything a tween can hold as its interpolation. */
export type InterpolationInput = InterpolationFunction | InterpolationMap;

/** Building blocks shared by the interpolation functions. */
export interface InterpolationUtils {
  /**
   * Linear interpolation between two values of the same shape.
   *
   * @param p0 - Start value
   * @param p1 - End value
   * @param t - Progress between the two values, `0..1`
   * @param v - Output buffer for object and array results
   * @returns The interpolated value
   */
  Linear(p0: TweenValue, p1: TweenValue, t: number, v?: TweenValue): TweenValue;
  /**
   * Zeroes every number of `value` in place.
   *
   * @param value - Value to reset
   * @returns The same value, or `0` for a number
   */
  Reset(value: TweenValue): TweenValue;
  /**
   * Binomial coefficient `n! / i! / (n - i)!`.
   *
   * @param n - Degree of the curve
   * @param i - Index of the control point
   * @returns The coefficient
   */
  Bernstein(n: number, i: number): number;
  /**
   * Memoised factorial.
   *
   * @param n - Non-negative integer
   * @returns `n!`
   */
  Factorial(n: number): number;
  /**
   * Catmull-Rom spline segment between `p1` and `p2`.
   *
   * @param p0 - Point before the segment
   * @param p1 - Start of the segment
   * @param p2 - End of the segment
   * @param p3 - Point after the segment
   * @param t - Progress within the segment, `0..1`
   * @param v - Output buffer for object and array results
   * @returns The interpolated value
   */
  CatmullRom(
    p0: TweenValue,
    p1: TweenValue,
    p2: TweenValue,
    p3: TweenValue,
    t: number,
    v?: TweenValue
  ): TweenValue;
}

/** Every built-in interpolation. */
export interface InterpolationCollection {
  /** Straight segments between consecutive values. */
  Linear: InterpolationFunction;
  /** Bezier curve using the values as control points. */
  Bezier: InterpolationFunction;
  /** Smooth Catmull-Rom spline through every value. */
  CatmullRom: InterpolationFunction;
  /** Building blocks of the interpolations above. */
  Utils: InterpolationUtils;
}

/**
 * Tells whether token `i` of a decomposed string is a colour channel, which
 * must stay an integer: `isRGBColor(list, i, RGBA)`, or also
 * `isRGBColor(list, i)` when `rgb` is set. The opening token is looked up at
 * `i - 1`, `i - 3` and `i - 5` only where that index exists, instead of
 * reading negative indices (out-of-bounds keyed loads that miss the array's
 * elements and walk the prototype chain).
 *
 * @param list - Tokens of a decomposed string
 * @param i - Index of the token
 * @param rgb - Whether `rgb(` channels count as well as `rgba(` channels
 * @returns `true` when the token is a red, green or blue channel
 */
function isColourChannel(list: TweenList, i: number, rgb: boolean): boolean {
  if (typeof list[i] !== 'number') {
    return false;
  }
  const a = i >= 1 ? list[i - 1] : undefined;
  const c = i >= 3 ? list[i - 3] : undefined;
  const e = i >= 5 ? list[i - 5] : undefined;
  return (
    (rgb && (a === RGB || c === RGB || e === RGB)) ||
    a === RGBA ||
    c === RGBA ||
    e === RGBA ||
    // A spaced channel follows a space or a comma: most text stops here
    (typeof a === 'string' &&
      (a.charCodeAt(0) <= 32 || a.charCodeAt(0) === 44) &&
      isSpacedChannel(list, i, rgb))
  );
}

/**
 * Finds the channel of a colour written with spaces, which has more tokens
 * between the numbers: walks back over separators and at most two numbers to
 * the opening token. It looks at a fixed number of tokens at most.
 *
 * @param list - Tokens of a decomposed string
 * @param i - Index of a number token
 * @param rgb - Whether `rgb(` channels count as well as `rgba(` channels
 * @returns `true` when the token is one of the first three numbers
 */
function isSpacedChannel(list: TweenList, i: number, rgb: boolean): boolean {
  let numbers = 0;
  for (let j = i - 1; j >= 0 && j >= i - 16; j--) {
    const token = list[j];
    if (typeof token === 'number') {
      if (++numbers > 2) {
        return false;
      }
      continue;
    }
    if (token === RGBA || (rgb && token === RGB)) {
      return true;
    }
    // The first character rules out most text without trimming it
    const code = typeof token === 'string' ? token.charCodeAt(0) : NaN;
    const text =
      code <= 32 || code === 44 ? (token as string).trim() : undefined;
    if (text !== '' && text !== ',') {
      return false;
    }
  }
  return false;
}

/**
 * Plain objects and arrays are both keyed property bags in JavaScript; the
 * interpolations walk them uniformly through this view.
 *
 * @param container - Object or array of values
 * @returns The same container, viewed as a record
 */
const bag = (container: TweenValue): TweenRecord => container as TweenRecord;

/**
 * Built-in interpolations for array target values: the tween passes through
 * every value of the array.
 *
 * @example
 * ```ts
 * import { Interpolation, Tween } from 'es6-tween';
 *
 * new Tween({ x: 0 })
 *   .to({ x: [0, 4, 8, 12, 15, 20, 30, 40, 20, 40, 10, 50] }, 1000)
 *   .interpolation(Interpolation.Bezier)
 *   .start();
 * ```
 */
const Interpolation: InterpolationCollection = {
  Linear(v: TweenList, k: number, value?: TweenValue): TweenValue {
    const m = v.length - 1;
    const f = m * k;
    const i = Math.floor(f);
    const fn = Interpolation.Utils.Linear;

    if (k < 0) {
      return fn(v[0], v[1], f, value);
    }
    if (k > 1) {
      return fn(v[m], v[m - 1], m - f, value);
    }
    return fn(v[i], v[i + 1 > m ? m : i + 1], f - i, value);
  },

  Bezier(v: TweenList, k: number, value?: TweenValue): TweenValue {
    // Objects and arrays are handled apart, which keeps this function, run for
    // every number, small
    if (typeof value === 'object' && value !== null && v.length > 0) {
      return bezierContainer(v, k, value);
    }
    const utils = Interpolation.Utils;
    let b = utils.Reset(value);
    if (
      utils.Bernstein !== BERNSTEIN ||
      utils.Factorial !== FACTORIAL ||
      Math.pow !== POW
    ) {
      return bezierGeneric(v, k, b);
    }
    const n = v.length - 1;
    if (typeof b === 'string') {
      return n >= 0 ? bezierString(v, n, k) : b;
    }
    if (typeof b !== 'number') {
      // Only a replaced `Utils.Reset` or an empty list gives a container here
      return typeof b === 'object' && b !== null ? bezierGeneric(v, k, b) : b;
    }
    const row = ROWS[n] ?? bernsteinRow(n);
    if (row === undefined) {
      return isLongDegree(n)
        ? bezierByKey(v, k, b)
        : bezierGeneric(v, k, b);
    }
    const q = 1 - k;

    // A plain `number` accumulator stays an unboxed double in the
    // optimizing compilers; `b` is a `TweenValue` and would be re-tagged
    // (boxed) on every addition.
    let sum = b as number;
    for (let i = 0; i <= n; i++) {
      // Same operands, same order as `pw(1 - k, n - i) * pw(k, i) * x * fn(n, i)`
      sum += POW(q, n - i) * POW(k, i) * toNumber(v[i]) * (row[i] as number);
    }
    return sum;
  },

  CatmullRom(v: TweenList, k: number, value?: TweenValue): TweenValue {
    const m = v.length - 1;
    let f = m * k;
    let i = Math.floor(f);
    const fn = Interpolation.Utils.CatmullRom;

    if (v[0] === v[m]) {
      if (k < 0) {
        i = Math.floor((f = m * (1 + k)));
      }

      return catmullRomSegment(
        fn,
        v[(i - 1 + m) % m],
        v[i],
        v[(i + 1) % m],
        v[(i + 2) % m],
        f - i,
        value
      );
    } else {
      if (k < 0) {
        return catmullRomSegment(fn, v[1], v[1], v[0], v[0], -k, value);
      }

      if (k > 1) {
        return catmullRomSegment(
          fn,
          v[m - 1],
          v[m - 1],
          v[m],
          v[m],
          (k | 0) - k,
          value
        );
      }

      return catmullRomSegment(
        fn,
        v[i ? i - 1 : 0],
        v[i],
        v[m < i + 1 ? m : i + 1],
        v[m < i + 2 ? m : i + 2],
        f - i,
        value
      );
    }
  },

  Utils: {
    Linear(
      p0: TweenValue,
      p1: TweenValue,
      t: number,
      v?: TweenValue
    ): TweenValue {
      if (p0 === p1 || typeof p0 === 'string') {
        // Quick return for performance reason
        if (Array.isArray(p1) && p1.length && p1.isString) {
          const source = p0 as string | TweenList;
          let joined = '';
          for (let i = 0, len = source.length; i < len; i++) {
            joined += source[i];
          }
          return joined;
        }
        return p1;
      } else if (typeof p0 === 'number') {
        return typeof p1 === 'number'
          ? p0 + (p1 - p0) * t
          : p0 + (Number(p1) - p0) * t;
      } else if (typeof p0 === 'object' && p0 !== null) {
        return linearContainer(p0, p1, t, v);
      }
      return undefined;
    },

    Reset(value: TweenValue): TweenValue {
      if (Array.isArray(value)) {
        for (let i = 0, len = value.length; i < len; i++) {
          value[i] = Interpolation.Utils.Reset(value[i]);
        }
        return value;
      } else if (typeof value === 'object' && value !== null) {
        for (const i in value) {
          value[i] = Interpolation.Utils.Reset(value[i]);
        }
        return value;
      } else if (typeof value === 'number') {
        return 0;
      }
      return value;
    },

    Bernstein(n: number, i: number): number {
      const fc = Interpolation.Utils.Factorial;

      return fc(n) / fc(i) / fc(n - i);
    },

    Factorial: (function (): (n: number) => number {
      const a: number[] = [1];

      return (n: number): number => {
        // 171! and above overflow: no need for up to `n` multiplications to
        // find out, nor for a loop that never ends (`n === Infinity`).
        if (typeof n === 'number' && n >= MAX_FACTORIAL + 1) {
          return Infinity;
        }
        const cached = a[n];
        if (cached) {
          return cached;
        }

        let s = 1;
        for (let i = n; i > 1; i--) {
          s *= i;
        }

        // Only `0!` to `170!` are kept, so the memo cannot grow with the input.
        if (n >= 0 && n <= MAX_FACTORIAL && Number.isInteger(n)) {
          a[n] = s;
        }
        return s;
      };
    })(),

    CatmullRom(
      p0: TweenValue,
      p1: TweenValue,
      p2: TweenValue,
      p3: TweenValue,
      t: number,
      v?: TweenValue
    ): TweenValue {
      if (typeof p0 === 'string') {
        return p1;
      } else if (typeof p0 === 'number') {
        return catmullRomNumber(p0, p1, p2, p3, t);
      } else if (typeof p0 === 'object' && p0 !== null) {
        const b0 = bag(p0);
        const b1 = bag(p1);
        const b2 = bag(p2);
        const b3 = bag(p3);
        if (b0.length !== undefined) {
          const p0List = p0 as TweenList;
          if (p0List[0] === STRING_PROP) {
            let STRING_BUFFER = '';
            const catmullRom = Interpolation.Utils.CatmullRom;
            const direct = catmullRom === CATMULL_ROM;
            for (let i = 1, len = p0List.length; i < len; i++) {
              const a = p0List[i];
              let currentValue: TweenValue =
                typeof a === 'number'
                  ? direct
                    ? catmullRomNumber(a, b1[i], b2[i], b3[i], t)
                    : catmullRom(a, b1[i], b2[i], b3[i], t)
                  : b3[i];
              if (isColourChannel(p0List, i, true)) {
                currentValue = Number(currentValue) | 0;
              }
              STRING_BUFFER += currentValue;
            }
            return STRING_BUFFER;
          }
          // Split strings without that marker, with no buffer to write into
          if (!Array.isArray(v) && p0List.isString) {
            return catmullRomString(p0List, b1, b2, b3, t);
          }
          const out = v as TweenContainer;
          const outBag = bag(out);
          const catmullRom = Interpolation.Utils.CatmullRom;
          const direct = catmullRom === CATMULL_ROM;
          for (let p = 0, len = Number(outBag.length); p < len; p++) {
            const a = b0[p];
            const c1 = b1[p];
            const c2 = b2[p];
            const c3 = b3[p];
            const current = outBag[p];
            outBag[p] =
              direct && typeof a === 'number'
                ? catmullRomNumber(a, c1, c2, c3, t)
                : catmullRom(a, c1, c2, c3, t, current);
          }
        } else {
          const outBag = bag(v);
          const catmullRom = Interpolation.Utils.CatmullRom;
          const direct = catmullRom === CATMULL_ROM;
          for (const p in outBag) {
            const a = b0[p];
            const c1 = b1[p];
            const c2 = b2[p];
            const c3 = b3[p];
            const current = outBag[p];
            outBag[p] =
              direct && typeof a === 'number'
                ? catmullRomNumber(a, c1, c2, c3, t)
                : catmullRom(a, c1, c2, c3, t, current);
          }
        }
        return v;
      }
      return undefined;
    }
  }
};

/**
 * Object and array branch of `Bezier`, for at least one point.
 *
 * @param v - Control points
 * @param k - Eased progress
 * @param value - Buffer the result is written into
 * @returns The buffer
 */
function bezierContainer(
  v: TweenList,
  k: number,
  value: TweenContainer
): TweenValue {
  const utils = Interpolation.Utils;
  // `Reset` must not reach nested containers: they can be the points' own.
  // For a flat buffer the built-in one is replaced by `zeroFlat`, which finds
  // that out in the same pass
  let b: TweenValue;
  if (utils.Reset === RESET) {
    if (!zeroFlat(value)) {
      return bezierByKey(v, k, value);
    }
    b = value;
  } else if (hasNested(value)) {
    return bezierByKey(v, k, value);
  } else {
    b = utils.Reset(value);
  }
  const n = v.length - 1;
  const row =
    utils.Bernstein === BERNSTEIN &&
    utils.Factorial === FACTORIAL &&
    Math.pow === POW &&
    typeof b === 'object' &&
    b !== null
      ? (ROWS[n] ?? bernsteinRow(n))
      : undefined;
  if (row === undefined) {
    return isLongDegree(n) && typeof b === 'object' && b !== null
      ? bezierByKey(v, k, b)
      : bezierGeneric(v, k, b);
  }
  const isArray = Array.isArray(b);
  const q = 1 - k;

  for (let i = 0; i <= n; i++) {
    // Same operands, same order as `pw(1 - k, n - i) * pw(k, i) * x * fn(n, i)`
    const w = POW(q, n - i) * POW(k, i);
    const c = row[i] as number;
    if (isArray) {
      const list = b as TweenList;
      const point = bag(v[i]);
      for (let p = 0, len = list.length; p < len; p++) {
        const current = list[p];
        if (typeof current === 'number') {
          list[p] = current + w * toNumber(point[p]) * c;
        } else {
          list[p] = point[p];
        }
      }
    } else {
      const record = b as TweenRecord;
      const point = bag(v[i]);
      for (const p in record) {
        const current = record[p];
        if (typeof current === 'number') {
          record[p] = current + w * toNumber(point[p]) * c;
        } else {
          record[p] = point[p];
        }
      }
    }
  }

  return b;
}

/**
 * Object, array and split-string branch of `Utils.Linear`. It is a function of
 * its own so that `Utils.Linear`, which runs for every plain number, stays
 * small enough to be inlined into its callers.
 *
 * @param p0 - Start value
 * @param p1 - End value of the same shape
 * @param t - Progress between the two values
 * @param v - Output buffer
 * @returns The joined string, or `v`
 */
function linearContainer(
  p0: TweenContainer,
  p1: TweenValue,
  t: number,
  v?: TweenValue
): TweenValue {
  const from = bag(p0);
  const to = bag(p1);
  if (from.length !== undefined) {
    const p0List = p0 as TweenList;
    const isForceStringProp = typeof p0List[0] === 'string' || p0List.isString;
    if (isForceStringProp || p0List[0] === STRING_PROP) {
      return linearString(p0List, to, t, isForceStringProp ? 0 : 1);
    } else if (Array.isArray(v) && v.length) {
      const linear = Interpolation.Utils.Linear;
      const direct = linear === LINEAR;
      for (let p = 0, len = v.length; p < len; p++) {
        const a = from[p];
        const b = to[p];
        const current = v[p];
        v[p] =
          direct && typeof a === 'number'
            ? linearNumber(a, b, t)
            : linear(a, b, t, current);
      }
    }
  } else {
    const out = bag(v);
    const linear = Interpolation.Utils.Linear;
    const direct = linear === LINEAR;
    for (const p in out) {
      const a = from[p];
      const b = to[p];
      const current = out[p];
      if (direct && typeof a === 'number' && typeof b === 'number') {
        out[p] = a === b ? b : a + (b - a) * t;
      } else {
        out[p] = linear(a, b, t, current);
      }
    }
  }
  return v;
}

/**
 * Split-string branch of `Utils.Linear`: interpolates the numeric tokens and
 * joins everything. Text tokens take the end value (the start value at
 * `t === 0`).
 *
 * @param from - Tokens of the start value
 * @param to - Tokens of the end value
 * @param t - Progress between the two values
 * @param start - Index of the first token to print
 * @returns The joined string
 */
function linearString(
  from: TweenList,
  to: TweenRecord,
  t: number,
  start: number
): string {
  let STRING_BUFFER = '';
  for (let i = start, len = from.length; i < len; i++) {
    const a = from[i];
    const b = to[i];
    let currentValue: TweenValue =
      t === 0
        ? a
        : t === 1
          ? b
          : typeof a === 'number'
            ? a + (Number(b) - a) * t
            : b;
    if (isColourChannel(from, i, t > 0 && t < 1)) {
      currentValue = Number(currentValue) | 0;
    }
    STRING_BUFFER += currentValue;
  }
  return STRING_BUFFER;
}

/**
 * Split-string branch of `Utils.CatmullRom`: interpolates the numeric tokens
 * and joins everything. Text tokens come from the segment's start at `t === 0`
 * and from its end otherwise, as in `Linear`.
 *
 * @param p0 - Tokens before the segment
 * @param p1 - Tokens at the start of the segment
 * @param p2 - Tokens at the end of the segment
 * @param p3 - Tokens after the segment
 * @param t - Progress within the segment
 * @returns The joined string
 */
function catmullRomString(
  p0: TweenList,
  p1: TweenRecord,
  p2: TweenRecord,
  p3: TweenRecord,
  t: number
): string {
  let STRING_BUFFER = '';
  const catmullRom = Interpolation.Utils.CatmullRom;
  const start = p1 as unknown as TweenList;
  for (let i = 0, len = start.length; i < len; i++) {
    const a = start[i];
    let currentValue: TweenValue =
      typeof a === 'number'
        ? catmullRom(p0[i], a, p2[i], p3[i], t)
        : t === 0
          ? a
          : p2[i];
    if (isColourChannel(start, i, true)) {
      currentValue = Number(currentValue) | 0;
    }
    STRING_BUFFER += currentValue;
  }
  return STRING_BUFFER;
}

/**
 * `Bezier` without the cached coefficients. Used when `Utils.Bernstein`,
 * `Utils.Factorial` or `Math.pow` has been replaced (every replacement is
 * called once per point and property) and for degrees `bernsteinRow` does not
 * cache.
 *
 * @param v - Control points
 * @param k - Eased progress
 * @param b - Accumulator: the current value after `Utils.Reset`
 * @returns The interpolated value
 */
function bezierGeneric(v: TweenList, k: number, b: TweenValue): TweenValue {
  const n = v.length - 1;
  const pw = Math.pow;
  const fn = Interpolation.Utils.Bernstein;

  for (let i = 0; i <= n; i++) {
    if (typeof b === 'number') {
      b += pw(1 - k, n - i) * pw(k, i) * Number(v[i]) * fn(n, i);
    } else if (Array.isArray(b)) {
      const point = bag(v[i]);
      for (let p = 0, len = b.length; p < len; p++) {
        const current = b[p];
        if (typeof current === 'number') {
          b[p] =
            current +
            pw(1 - k, n - i) * pw(k, i) * Number(point[p]) * fn(n, i);
        } else {
          b[p] = point[p];
        }
      }
    } else if (typeof b === 'object' && b !== null) {
      const point = bag(v[i]);
      for (const p in b) {
        const current = b[p];
        if (typeof current === 'number') {
          b[p] =
            current +
            pw(1 - k, n - i) * pw(k, i) * Number(point[p]) * fn(n, i);
        } else {
          b[p] = point[p];
        }
      }
    } else if (typeof b === 'string') {
      return bezierString(v, n, k);
    }
  }

  return b;
}

/**
 * Tells whether a curve has too many points for factorials: from degree 171
 * on every `Bernstein` coefficient is `NaN` or `Infinity`.
 *
 * @param n - Degree of the curve
 * @returns `true` for an integer above `MAX_FACTORIAL`
 */
function isLongDegree(n: number): boolean {
  return n > MAX_FACTORIAL && Number.isInteger(n);
}

/**
 * Bernstein weights `C(n, i) * t^i * (1 - t)^(n - i)` of a long curve, without
 * factorials or large powers: they are built outwards from the largest one by
 * the ratio of neighbours, then scaled to add up to `1`, in linear time.
 *
 * Progress outside `0..1` is held at the nearer end. Extrapolating a curve of
 * such a degree adds huge terms of alternating sign, and no digit of the
 * result would be right.
 *
 * @param n - Degree of the curve
 * @param k - Eased progress
 * @returns `n + 1` weights
 */
function longWeights(n: number, k: number): number[] {
  const t = k < 0 ? 0 : k > 1 ? 1 : k;
  const q = 1 - t;
  const weights = new Array<number>(n + 1).fill(NaN);
  if (t !== t) {
    return weights;
  }
  const mode = Math.min(n, Math.floor((n + 1) * t));
  weights[mode] = 1;
  let total = 1;
  for (let i = mode; i < n; i++) {
    const w = (weights[i] as number) * ((n - i) / (i + 1)) * (t / q);
    weights[i + 1] = w;
    total += w;
  }
  for (let i = mode; i > 0; i--) {
    const w = (weights[i] as number) * (i / (n - i + 1)) * (q / t);
    weights[i - 1] = w;
    total += w;
  }
  for (let i = 0; i <= n; i++) {
    weights[i] = (weights[i] as number) / total;
  }
  return weights;
}

/**
 * `Bezier` with the weights computed once per call and the buffer walked key
 * by key. Used for long curves, and for buffers holding containers: those are
 * interpolated too, and never written into while they belong to a point.
 *
 * @param v - Control points
 * @param k - Eased progress
 * @param buffer - A number (after `Utils.Reset`) or a container
 * @returns The interpolated value
 */
function bezierByKey(v: TweenList, k: number, buffer: TweenValue): TweenValue {
  const n = v.length - 1;
  const utils = Interpolation.Utils;
  const long =
    isLongDegree(n) &&
    utils.Bernstein === BERNSTEIN &&
    utils.Factorial === FACTORIAL &&
    Math.pow === POW;
  const weights = long ? longWeights(n, k) : [];
  const coefficients: number[] = [];
  for (let i = 0; i <= n; i++) {
    if (long) {
      coefficients.push(1);
    } else {
      weights.push(Math.pow(1 - k, n - i) * Math.pow(k, i));
      coefficients.push(utils.Bernstein(n, i));
    }
  }

  if (typeof buffer === 'number') {
    let sum: number = buffer;
    for (let i = 0; i <= n; i++) {
      sum +=
        (weights[i] as number) *
        toNumber(v[i]) *
        (coefficients[i] as number);
    }
    return sum;
  }

  const target = bag(buffer);
  const keys = Array.isArray(buffer)
    ? Array.from(buffer.keys())
    : forInKeys(target);
  for (const key of keys) {
    const current = target[key];
    if (typeof current === 'number') {
      let sum = 0;
      for (let i = 0; i <= n; i++) {
        sum +=
          (weights[i] as number) *
          toNumber(bag(v[i])[key]) *
          (coefficients[i] as number);
      }
      target[key] = sum;
      continue;
    }
    const points = isNestable(current) ? v.map((point) => bag(point)[key]) : [];
    if (points.length && points.every(isNestable)) {
      // A shallow copy is enough: the call below checks the next level
      const own = !points.includes(current)
        ? current
        : Array.isArray(current)
          ? current.slice()
          : { ...(current as TweenRecord) };
      target[key] = Interpolation.Bezier(points, k, own as TweenValue);
    } else {
      // Read every point, as the loop over short curves does
      for (let i = 0; i <= n; i++) {
        target[key] = bag(v[i])[key];
      }
    }
  }
  return buffer;
}

/**
 * `Utils.Reset` for a buffer without containers, in one pass.
 *
 * @param value - Buffer of `Bezier`
 * @returns `false` as soon as a container is met; numbers before it are zeroed
 * already, which `bezierByKey` does not mind
 */
function zeroFlat(value: TweenContainer): boolean {
  if (Array.isArray(value)) {
    for (let i = 0, len = value.length; i < len; i++) {
      const item = value[i];
      if (typeof item === 'number') {
        value[i] = 0;
      } else if (typeof item === 'object' && item !== null) {
        return false;
      }
    }
    return true;
  }
  const record = bag(value);
  for (const key in record) {
    const item = record[key];
    if (typeof item === 'number') {
      record[key] = 0;
    } else if (typeof item === 'object' && item !== null) {
      return false;
    }
  }
  return true;
}

/**
 * Tells whether a buffer holds an object or array.
 *
 * @param value - Buffer of `Bezier`
 * @returns `true` when any of its values is a container
 */
function hasNested(value: TweenContainer): boolean {
  if (Array.isArray(value)) {
    for (let i = 0, len = value.length; i < len; i++) {
      const item = value[i];
      if (typeof item === 'object' && item !== null) {
        return true;
      }
    }
    return false;
  }
  const record = bag(value);
  for (const key in record) {
    const item = record[key];
    if (typeof item === 'object' && item !== null) {
      return true;
    }
  }
  return false;
}

/**
 * Tells whether `Bezier` can interpolate inside a value: an array, or an
 * object with keys. Split strings, DOM nodes and objects without keys (a
 * `Date`) are taken over from the last point as they are.
 *
 * @param value - Value of a buffer or of a point
 * @returns `true` for a container to walk into
 */
function isNestable(value: TweenValue): boolean {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  if (Array.isArray(value)) {
    return !(value as TweenList).isString;
  }
  if ((value as TweenRecord)['nodeType']) {
    return false;
  }
  for (const _key in value) {
    return true;
  }
  return false;
}

/**
 * Keys a `for...in` loop visits, inherited enumerable ones included.
 *
 * @param record - Object to list
 * @returns Its keys
 */
function forInKeys(record: TweenRecord): string[] {
  const keys: string[] = [];
  for (const key in record) {
    keys.push(key);
  }
  return keys;
}

/**
 * String branch of `Bezier`: joins the tokens of the nearest control point,
 * skipping a leading `STRING_PROP` marker.
 *
 * @param v - Control points
 * @param n - Degree of the curve, `v.length - 1`
 * @param k - Eased progress
 * @returns The joined tokens
 */
function bezierString(v: TweenList, n: number, k: number): string {
  let STRING_BUFFER = '';
  const idx = Math.round(n * k);
  const vCurr = v[idx] as string | TweenList;
  const first = vCurr[0] === STRING_PROP ? 1 : 0;
  for (let ks = first, len = vCurr.length; ks < len; ks++) {
    STRING_BUFFER += vCurr[ks];
  }
  return STRING_BUFFER;
}

/**
 * Largest integer whose factorial fits in a double: from 171 on, `n!` is
 * `Infinity`. It bounds the factorial memo and `ROWS`.
 */
const MAX_FACTORIAL = 170;

/**
 * Bernstein coefficients per curve degree: `ROWS[n][i] === Bernstein(n, i)`.
 * Holds at most `MAX_FACTORIAL + 1` rows, about 15,000 numbers in total.
 */
const ROWS: number[][] = [];

/**
 * Computes and caches the coefficients `Bernstein(n, 0..n)` with the built-in
 * `Bernstein`, so every value is bit-identical to a direct call. Called once
 * per degree: `Bezier` looks in `ROWS` first.
 *
 * @param n - Degree of the curve
 * @returns The row, or `undefined` when `n` is not an integer in
 * `0..MAX_FACTORIAL`
 */
function bernsteinRow(n: number): number[] | undefined {
  if (!(n >= 0 && n <= MAX_FACTORIAL && Number.isInteger(n))) {
    return undefined;
  }
  const row: number[] = [];
  for (let i = 0; i <= n; i++) {
    row.push(BERNSTEIN(n, i));
  }
  ROWS[n] = row;
  return row;
}

/**
 * Same result as `Number(value)`, which is the identity for a number: the
 * call is made only for other values. JavaScriptCore does not reduce
 * `Number(x)` to a no-op when `x` is already a number, a `typeof` check does.
 *
 * @param value - Value to coerce
 * @returns The value as a number
 */
function toNumber(value: TweenValue): number {
  return typeof value === 'number' ? value : Number(value);
}

/**
 * Number branch of `Utils.Linear`: the result of `Utils.Linear(a, b, t)` for
 * a number `a`, without the type dispatch of the generic function.
 *
 * @param a - Start value
 * @param b - End value, coerced with `Number` when it is not a number
 * @param t - Progress between the two values
 * @returns The interpolated number, or `b` itself when `a === b`
 */
function linearNumber(a: number, b: TweenValue, t: number): TweenValue {
  if (a === b) {
    return b;
  }
  return typeof b === 'number' ? a + (b - a) * t : a + (Number(b) - a) * t;
}

/**
 * Calls `Utils.CatmullRom` for one segment. Plain numbers, the common case,
 * go straight to the number branch while the built-in function is in place.
 *
 * @param fn - `Utils.CatmullRom`, possibly a replacement
 * @param p0 - Point before the segment
 * @param p1 - Start of the segment
 * @param p2 - End of the segment
 * @param p3 - Point after the segment
 * @param t - Progress within the segment
 * @param v - Output buffer for object and array results
 * @returns The interpolated value
 */
function catmullRomSegment(
  fn: InterpolationUtils['CatmullRom'],
  p0: TweenValue,
  p1: TweenValue,
  p2: TweenValue,
  p3: TweenValue,
  t: number,
  v?: TweenValue
): TweenValue {
  return fn === CATMULL_ROM && typeof p0 === 'number'
    ? catmullRomNumber(p0, p1, p2, p3, t)
    : fn(p0, p1, p2, p3, t, v);
}

/**
 * Number branch of `Utils.CatmullRom`: one Catmull-Rom spline segment.
 * `Number(x)` is the identity for a number, so it is only called for other
 * values (JavaScriptCore does not reduce the call when the argument is
 * already a number).
 *
 * @param p0 - Point before the segment
 * @param p1 - Start of the segment, coerced with `Number`
 * @param p2 - End of the segment, coerced with `Number`
 * @param p3 - Point after the segment, coerced with `Number`
 * @param t - Progress within the segment
 * @returns The interpolated number
 */
function catmullRomNumber(
  p0: number,
  p1: TweenValue,
  p2: TweenValue,
  p3: TweenValue,
  t: number
): number {
  const n1 = typeof p1 === 'number' ? p1 : Number(p1);
  const n2 = typeof p2 === 'number' ? p2 : Number(p2);
  const v0 = (n2 - p0) * 0.5;
  const v1 = ((typeof p3 === 'number' ? p3 : Number(p3)) - n1) * 0.5;
  const t2 = t * t;
  const t3 = t * t2;

  return (
    (2 * n1 - 2 * n2 + v0 + v1) * t3 +
    (-3 * n1 + 3 * n2 - 2 * v0 - v1) * t2 +
    v0 * t +
    n1
  );
}

/**
 * Built-in `Utils.Linear` and `Utils.CatmullRom`: nested values recurse into
 * the number branch directly only while these have not been replaced.
 */
const LINEAR = Interpolation.Utils.Linear;
const CATMULL_ROM = Interpolation.Utils.CatmullRom;

/** Built-in `Utils.Reset`, `Bernstein`, `Factorial` and `Math.pow`. */
const BERNSTEIN = Interpolation.Utils.Bernstein;
const RESET = Interpolation.Utils.Reset;
const FACTORIAL = Interpolation.Utils.Factorial;
const POW = Math.pow;

export default Interpolation;
