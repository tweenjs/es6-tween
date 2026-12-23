import { isRGBColor, RGBA, STRING_PROP } from './constants.ts';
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
    let b = Interpolation.Utils.Reset(value);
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
        let STRING_BUFFER = '';
        const idx = Math.round(n * k);
        const vCurr = v[idx] as string | TweenList;
        for (let ks = 1, len = vCurr.length; ks < len; ks++) {
          STRING_BUFFER += vCurr[ks];
        }
        return STRING_BUFFER;
      }
    }

    return b;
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

      return fn(
        v[(i - 1 + m) % m],
        v[i],
        v[(i + 1) % m],
        v[(i + 2) % m],
        f - i,
        value
      );
    } else {
      if (k < 0) {
        return fn(v[1], v[1], v[0], v[0], -k, value);
      }

      if (k > 1) {
        return fn(v[m - 1], v[m - 1], v[m], v[m], (k | 0) - k, value);
      }

      return fn(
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
        const from = bag(p0);
        const to = bag(p1);
        if (from.length !== undefined) {
          const p0List = p0 as TweenList;
          const isForceStringProp =
            typeof p0List[0] === 'string' || p0List.isString;
          if (isForceStringProp || p0List[0] === STRING_PROP) {
            let STRING_BUFFER = '';
            for (
              let i = isForceStringProp ? 0 : 1, len = p0List.length;
              i < len;
              i++
            ) {
              const a = p0List[i];
              const b = to[i];
              let currentValue: TweenValue =
                t === 0
                  ? a
                  : t === 1
                    ? b
                    : typeof a === 'number'
                      ? a + (Number(b) - a) * t
                      : b;
              if (
                (t > 0 && t < 1 && isRGBColor(p0List, i)) ||
                isRGBColor(p0List, i, RGBA)
              ) {
                currentValue = Number(currentValue) | 0;
              }
              STRING_BUFFER += currentValue;
            }
            return STRING_BUFFER;
          } else if (Array.isArray(v) && v.length) {
            for (let p = 0, len = v.length; p < len; p++) {
              v[p] = Interpolation.Utils.Linear(from[p], to[p], t, v[p]);
            }
          }
        } else {
          const out = bag(v);
          for (const p in out) {
            out[p] = Interpolation.Utils.Linear(from[p], to[p], t, out[p]);
          }
        }
        return v;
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
        let s = 1;

        const cached = a[n];
        if (cached) {
          return cached;
        }

        for (let i = n; i > 1; i--) {
          s *= i;
        }

        a[n] = s;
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
        const n1 = Number(p1);
        const n2 = Number(p2);
        const v0 = (n2 - p0) * 0.5;
        const v1 = (Number(p3) - n1) * 0.5;
        const t2 = t * t;
        const t3 = t * t2;

        return (
          (2 * n1 - 2 * n2 + v0 + v1) * t3 +
          (-3 * n1 + 3 * n2 - 2 * v0 - v1) * t2 +
          v0 * t +
          n1
        );
      } else if (typeof p0 === 'object' && p0 !== null) {
        const b0 = bag(p0);
        const b1 = bag(p1);
        const b2 = bag(p2);
        const b3 = bag(p3);
        if (b0.length !== undefined) {
          const p0List = p0 as TweenList;
          if (p0List[0] === STRING_PROP) {
            let STRING_BUFFER = '';
            for (let i = 1, len = p0List.length; i < len; i++) {
              let currentValue: TweenValue =
                typeof p0List[i] === 'number'
                  ? Interpolation.Utils.CatmullRom(
                      p0List[i],
                      b1[i],
                      b2[i],
                      b3[i],
                      t
                    )
                  : b3[i];
              if (isRGBColor(p0List, i) || isRGBColor(p0List, i, RGBA)) {
                currentValue = Number(currentValue) | 0;
              }
              STRING_BUFFER += currentValue;
            }
            return STRING_BUFFER;
          }
          const out = v as TweenContainer;
          const outBag = bag(out);
          for (let p = 0, len = Number(outBag.length); p < len; p++) {
            outBag[p] = Interpolation.Utils.CatmullRom(
              b0[p],
              b1[p],
              b2[p],
              b3[p],
              t,
              outBag[p]
            );
          }
        } else {
          const outBag = bag(v);
          for (const p in outBag) {
            outBag[p] = Interpolation.Utils.CatmullRom(
              b0[p],
              b1[p],
              b2[p],
              b3[p],
              t,
              outBag[p]
            );
          }
        }
        return v;
      }
      return undefined;
    }
  }
};

export default Interpolation;
