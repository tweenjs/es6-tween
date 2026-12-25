/*!
 * @name Physics easings
 * @description Physics-based easing factories (spring, bounce, gravity, bezier)
 * @license MIT-License
 */

/**
 * Easing produced by the factories of this module.
 *
 * @param t - Linear progress within `0..1`
 * @returns The eased progress
 */
export interface PhysicsEasing {
  (t: number): number;
  /** The curve ends where it started (`f(1) === 0`) instead of at `1` */
  returnsToSelf?: boolean;
}

/**
 * Factory of easings configured by options, with mutable defaults.
 *
 * @typeParam O - Options of the factory
 * @typeParam D - Options that have a default value
 * @param options - Options; missing ones fall back to `defaults`
 * @returns The easing
 */
export interface EasingFactory<O extends object, D extends object = O> {
  (options?: O): PhysicsEasing;
  /** Values used for options that are not given; may be changed */
  defaults: D;
}

/** Options of {@link spring}. */
export interface SpringOptions {
  /** Oscillation frequency; default `300` */
  frequency?: number;
  /** How fast the oscillation fades; default `200` */
  friction?: number;
  /** Part of the duration spent on anticipation, in thousandths; default `0` */
  anticipationSize?: number;
  /** Strength of the anticipation; default `0` */
  anticipationStrength?: number;
}

/** Options of {@link bounce}. */
export interface BounceOptions {
  /** Oscillation frequency; default `300` */
  frequency?: number;
  /** How fast the oscillation fades; default `200` */
  friction?: number;
}

/** Options of {@link gravity} and {@link forceWithGravity}. */
export interface GravityOptions {
  /** How much of the length each rebound keeps; default `400` */
  bounciness?: number;
  /** How much of the height each rebound keeps; default `200` */
  elasticity?: number;
  /** Start and end at `0`, as an object thrown up and falling back */
  returnsToSelf?: boolean;
}

/** Options of {@link easeInOut}, {@link easeIn} and {@link easeOut}. */
export interface FrictionOptions {
  /** Steepness of the curve; default `500` */
  friction?: number;
}

/** Point in the unit square of an easing curve. */
export interface CurvePoint {
  /** Progress */
  x: number;
  /** Value */
  y: number;
}

/** Anchor of a {@link bezier} curve with its control points. */
export interface BezierPoint extends CurvePoint {
  /**
   * Control points: the last one shapes the segment leaving the anchor, the
   * first one the segment arriving at it.
   */
  cp: CurvePoint[];
}

/** Options of {@link bezier}. */
export interface BezierOptions {
  /** Anchors of the curve, ordered by `x` */
  points: BezierPoint[];
}

/** Parabola of one rebound of {@link gravity}. */
interface GravityCurve {
  /** Progress at which the rebound starts */
  a: number;
  /** Progress at which the rebound ends */
  b: number;
  /** Height of the rebound */
  H: number;
}

/**
 * A {@link GravityCurve} with the terms of its parabola that do not depend
 * on the progress computed once.
 */
interface GravityRebound extends GravityCurve {
  /** `2 / (b - a)` */
  scale: number;
  /** `(a * 2) / (b - a)` */
  offset: number;
}

/**
 * One cubic bezier segment. The points are kept by reference and read on
 * every evaluation, so later changes to them are seen.
 */
interface BezierSegment {
  /** Start anchor */
  p0: CurvePoint;
  /** First control point */
  p1: CurvePoint;
  /** Second control point */
  p2: CurvePoint;
  /** End anchor */
  p3: CurvePoint;
}

/**
 * Merges options over defaults. Options that are missing, `null` or
 * `undefined` keep their default. Visits the own enumerable string keys in
 * the order, and with the steps, of `Object.entries`, without allocating a
 * `[key, value]` array per option.
 *
 * @typeParam D - Shape of the defaults
 * @typeParam O - Shape of the options
 * @param options - Options given by the caller
 * @param defaults - Default values
 * @returns A new object; neither argument is modified
 */
function withDefaults<D extends object, O extends object>(
  options: O | undefined,
  defaults: D
): D & O {
  const merged: Record<string, unknown> = {
    ...(defaults as Record<string, unknown>)
  };
  if (options) {
    const given = options as Record<string, unknown>;
    const keys = Object.getOwnPropertyNames(given);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i] as string;
      // Asked just before the read: a getter of an earlier option may have
      // removed, hidden or revealed this one
      if (Object.prototype.propertyIsEnumerable.call(given, key)) {
        const value = given[key];
        if (value !== undefined && value !== null) {
          merged[key] = value;
        }
      }
    }
  }
  return merged as D & O;
}

/**
 * Attaches defaults to a factory function.
 *
 * @typeParam O - Options of the factory
 * @typeParam D - Options that have a default value
 * @param create - The factory function
 * @param defaults - Its defaults
 * @returns The factory
 */
function factory<O extends object, D extends object>(
  create: (options?: O) => PhysicsEasing,
  defaults: D
): EasingFactory<O, D> {
  return Object.assign(create, { defaults });
}

const springDefaults: Required<SpringOptions> = {
  frequency: 300,
  friction: 200,
  anticipationSize: 0,
  anticipationStrength: 0
};

const bounceDefaults: Required<BounceOptions> = {
  frequency: 300,
  friction: 200
};

/** Shared by {@link gravity} and {@link forceWithGravity}. */
const gravityDefaults: Required<Omit<GravityOptions, 'returnsToSelf'>> = {
  bounciness: 400,
  elasticity: 200
};

/** Shared by {@link easeInOut}, {@link easeIn} and {@link easeOut}. */
const frictionDefaults: Required<FrictionOptions> = { friction: 500 };

/**
 * Phase of the anticipation of a {@link spring}. A function of the module, so
 * that creating a spring allocates no closure for it.
 *
 * @param amplitude - Amplitude at a shifted progress
 * @param sShift - `s / (1 - s)`
 * @param oneMinusS - `1 - s`
 * @param frequency - Frequency of the spring
 * @param s - Part of the duration spent on anticipation
 * @returns The angle `b` at its start and the factor `a` of the progress
 */
const anticipationPhase = (
  amplitude: (t: number) => number,
  sShift: number,
  oneMinusS: number,
  frequency: number,
  s: number
): { a: number; b: number } => {
  const yS = sShift - sShift;
  const y0 = 0 / oneMinusS - sShift;
  const b = Math.acos(1 / amplitude(yS));
  return { a: (Math.acos(1 / amplitude(y0)) - b) / (frequency * -s), b };
};

/**
 * Spring: overshoots the end value and oscillates around it.
 *
 * @param options - Options of the spring
 * @returns The easing
 * @example
 * ```ts
 * import { Tween } from 'es6-tween';
 * import { spring } from 'es6tween-physics';
 *
 * new Tween({ x: 0 }).to({ x: 100 }, 1000).easing(spring({ friction: 300 }));
 * ```
 */
export const spring: EasingFactory<SpringOptions, Required<SpringOptions>> =
  factory((options?: SpringOptions): PhysicsEasing => {
    const o = withDefaults(options, spring.defaults);

    const frequency = Math.max(1, o.frequency / 20);
    const friction = Math.pow(20, o.friction / 100);
    const s = o.anticipationSize / 1000;
    const anticipationStrength = o.anticipationStrength;

    // Everything below that does not depend on `t` is computed once, with
    // the same operations in the same order as per frame before.
    const oneMinusS = 1 - s;
    const sShift = s / oneMinusS;
    const decayBase = friction / 10;

    // In case of anticipation: the line `A1(t) = (a1 * t * strength) / 100 + b1`
    const M = 0.8;
    const x0 = sShift;
    const x1 = 0;
    const b1 = (x0 - M * x1) / (x0 - x1);
    const a1 = (M - b1) / x0;

    /**
     * Amplitude while anticipating.
     *
     * @param t - Shifted progress
     * @returns The amplitude
     */
    const A1 = (t: number): number => (a1 * t * anticipationStrength) / 100 + b1;

    // Computed once, and only for a spring that anticipates: the default one
    // never needs it. A strength that is not a number is converted (or throws)
    // at every use, so its phase is computed by each frame that anticipates.
    const keptPhase =
      s > 0 && typeof anticipationStrength === 'number'
        ? anticipationPhase(A1, sShift, oneMinusS, frequency, s)
        : null;

    return (t: number): number => {
      const frictionT = t / oneMinusS - sShift;

      // Without anticipation there is no such phase (its line would divide by
      // zero): progress before the start stays on the normal curve
      if (t < s && s !== 0) {
        const { a, b } = keptPhase ?? anticipationPhase(A1, sShift, oneMinusS, frequency, s);
        const At = A1(frictionT);
        return 1 - At * Math.cos(frequency * (t - s) * a + b);
      }

      // Normal curve. The phase is `frequency * (t - s) * 1 + 0`: `* 1` is
      // exact and `+ 0` only turns `-0` into `+0`, which `Math.cos` ignores.
      const At = Math.pow(decayBase, -frictionT) * (1 - frictionT);
      return 1 - At * Math.cos(frequency * (t - s));
    };
  }, springDefaults);

/**
 * Bounce: oscillates around the start value and returns to it.
 *
 * @param options - Options of the bounce
 * @returns The easing; its `returnsToSelf` is `true`
 * @example
 * ```ts
 * import { bounce } from 'es6tween-physics';
 *
 * tween.easing(bounce({ frequency: 200 }));
 * ```
 */
export const bounce: EasingFactory<BounceOptions, Required<BounceOptions>> =
  factory((options?: BounceOptions): PhysicsEasing => {
    const o = withDefaults(options, bounce.defaults);

    const frequency = Math.max(1, o.frequency / 20);
    const friction = Math.pow(20, o.friction / 100);
    const decayBase = friction / 10;
    const phase = -3.14 / 2;

    const fn: PhysicsEasing = (t: number): number => {
      const At = Math.pow(decayBase, -t) * (1 - t);

      // `frequency * t * 1 + phase`: the `* 1` is exact
      return At * Math.cos(frequency * t + phase);
    };
    fn.returnsToSelf = true;
    return fn;
  }, bounceDefaults);

/**
 * Gravity: falls to the end value and rebounds on it.
 *
 * @param options - Options of the fall
 * @returns The easing
 * @example
 * ```ts
 * import { gravity } from 'es6tween-physics';
 *
 * tween.easing(gravity({ bounciness: 600 }));
 * ```
 */
export const gravity: EasingFactory<
  GravityOptions,
  Required<Omit<GravityOptions, 'returnsToSelf'>>
> = factory((options?: GravityOptions): PhysicsEasing => {
  const o = withDefaults(options, gravity.defaults);
  const returnsToSelf = !!o.returnsToSelf;

  // A factor of -1 or less would make the rebounds grow instead of fade, and
  // the first loop below would never end: there is no rebound then
  const ratio = Math.min(o.bounciness / 1250, 0.8);
  const bounciness = ratio <= -0.99999 ? 0 : ratio;
  const elasticity = o.elasticity / 1000;
  const gravityForce = 100;

  const curves: GravityCurve[] = [];

  // Total length of the rebounds, to scale them into 0..1
  let L: number;
  {
    const b = Math.sqrt(2 / gravityForce);
    let curve: GravityCurve = { a: -b, b, H: 1 };
    if (returnsToSelf) {
      curve.a = 0;
      curve.b = curve.b * 2;
    }
    while (curve.H > 0.001) {
      const length = curve.b - curve.a;
      curve = {
        a: curve.b,
        b: curve.b + length * bounciness,
        H: curve.H * bounciness * bounciness
      };
    }
    L = curve.b;
  }

  // Create curves
  {
    const b = Math.sqrt(2 / (gravityForce * L * L));
    let curve: GravityCurve = { a: -b, b, H: 1 };
    if (returnsToSelf) {
      curve.a = 0;
      curve.b = curve.b * 2;
    }
    curves.push(curve);
    while (curve.b < 1 && curve.H > 0.001) {
      const length = curve.b - curve.a;
      const b = curve.b + length * bounciness;
      // A rebound that does not reach further than this one is never looked
      // up (earlier curves cover it), and with `elasticity >= 1` its height
      // never drops, so no other condition would end the loop
      if (!(b > curve.b)) {
        break;
      }
      curve = { a: curve.b, b, H: curve.H * elasticity };
      curves.push(curve);
    }
  }

  // Terms of each parabola that do not depend on `t`, computed once with the
  // same operations as per frame before: `length = b - a`,
  // `t2 = (2 / length) * t - 1 - (a * 2) / length`.
  const rebounds: GravityRebound[] = curves.map(
    ({ a, b, H }): GravityRebound => {
      const length = b - a;
      return { a, b, H, scale: 2 / length, offset: (a * 2) / length };
    }
  );

  const fn: PhysicsEasing = (t: number): number => {
    for (let i = 0; i < rebounds.length; i++) {
      const curve = rebounds[i] as GravityRebound;
      if (t >= curve.a && t <= curve.b) {
        const t2 = curve.scale * t - 1 - curve.offset;
        const c = t2 * t2 * curve.H - curve.H + 1;
        return returnsToSelf ? 1 - c : c;
      }
    }
    return returnsToSelf ? 0 : 1;
  };
  fn.returnsToSelf = returnsToSelf;
  return fn;
}, gravityDefaults);

/**
 * Force with gravity: thrown away from the start value and falling back to
 * it; {@link gravity} with `returnsToSelf` forced on.
 *
 * @param options - Options of the fall
 * @returns The easing; its `returnsToSelf` is `true`
 * @example
 * ```ts
 * import { forceWithGravity } from 'es6tween-physics';
 *
 * tween.easing(forceWithGravity({ elasticity: 300 }));
 * ```
 */
export const forceWithGravity: EasingFactory<
  GravityOptions,
  Required<Omit<GravityOptions, 'returnsToSelf'>>
> = factory(
  (options?: GravityOptions): PhysicsEasing =>
    gravity({
      ...withDefaults(options, forceWithGravity.defaults),
      returnsToSelf: true
    }),
  gravityDefaults
);

/**
 * Evaluates one coordinate of a cubic bezier.
 *
 * @param t - Position on the segment within `0..1`
 * @param p0 - Start anchor
 * @param p1 - First control point
 * @param p2 - Second control point
 * @param p3 - End anchor
 * @returns The coordinate at that position
 */
const bezierCoordinate = (
  t: number,
  p0: number,
  p1: number,
  p2: number,
  p3: number
): number =>
  Math.pow(1 - t, 3) * p0 +
  3 * Math.pow(1 - t, 2) * t * p1 +
  3 * (1 - t) * Math.pow(t, 2) * p2 +
  Math.pow(t, 3) * p3;

/**
 * Number of dichotomy steps for which {@link bezierCoordinateDyadic} may
 * replace {@link bezierCoordinate}. After `i` steps the position is
 * `m / 2^(i + 1)` with `0 <= m <= 2^(i + 1)`, so its cube needs at most
 * `3 * (i + 1)` significant bits: up to `i = 16` (51 bits) every power below
 * is exactly representable, and both `Math.pow` and the products return that
 * exact value (checked exhaustively for every `m / 2^17` on Node.js and Bun).
 */
const DYADIC_EXACT_STEPS = 16;

/**
 * {@link bezierCoordinate} with the powers written as products. Only for the
 * dichotomy positions of {@link DYADIC_EXACT_STEPS}, where each power is
 * exact and so identical to `Math.pow`; `Math.pow(x, 3)` is a slow library
 * call on V8.
 *
 * @param t - Position `m / 2^(i + 1)` after `i <= DYADIC_EXACT_STEPS` steps
 * @param p0 - Start anchor
 * @param p1 - First control point
 * @param p2 - Second control point
 * @param p3 - End anchor
 * @returns The coordinate at that position, bit-identical to
 * {@link bezierCoordinate}
 */
const bezierCoordinateDyadic = (
  t: number,
  p0: number,
  p1: number,
  p2: number,
  p3: number
): number => {
  const u = 1 - t;
  const u2 = u * u;
  const t2 = t * t;
  return u2 * u * p0 + 3 * u2 * t * p1 + 3 * u * t2 * p2 + t2 * t * p3;
};

/**
 * Value of {@link bezierCoordinate} at `t = 0`, without the powers.
 * `Math.pow(1, n)` is exactly `1` and `Math.pow(0, n)` exactly `0`, so the
 * terms reduce to `1 * p0`, `0 * p1`, `0 * p2` and `0 * p3`, added in the
 * same order: the result has the same bits for every input (NaN and
 * infinities included). The `1 *` must stay: it converts a coordinate that
 * came as a string (from JSON or an attribute) to a number, without which
 * `+` would concatenate.
 *
 * @param p0 - Start anchor
 * @param p1 - First control point
 * @param p2 - Second control point
 * @param p3 - End anchor
 * @returns The coordinate at the start of the segment
 */
const bezierStart = (p0: number, p1: number, p2: number, p3: number): number =>
  1 * p0 + 0 * p1 + 0 * p2 + 0 * p3;

/**
 * Value of {@link bezierCoordinate} at `t = 1`, without the powers; see
 * {@link bezierStart}.
 *
 * @param p0 - Start anchor
 * @param p1 - First control point
 * @param p2 - Second control point
 * @param p3 - End anchor
 * @returns The coordinate at the end of the segment
 */
const bezierEnd = (p0: number, p1: number, p2: number, p3: number): number =>
  0 * p0 + 0 * p1 + 0 * p2 + 1 * p3;

/**
 * Finds the value of a multi-segment bezier curve at a given progress.
 * Only the `x` coordinate is computed while searching, and `y` once at the
 * end, without allocating points.
 *
 * @param xTarget - Progress to look up
 * @param segments - Segments of the curve
 * @param returnsToSelf - The curve ends at `0`
 * @returns The value at that progress
 */
const yForX = (
  xTarget: number,
  segments: BezierSegment[],
  returnsToSelf: boolean
): number => {
  // Find the right Bezier curve first
  let B: BezierSegment | null = null;
  for (let k = 0; k < segments.length; k++) {
    const { p0, p1, p2, p3 } = segments[k] as BezierSegment;
    if (
      xTarget >= bezierStart(p0.x, p1.x, p2.x, p3.x) &&
      xTarget <= bezierEnd(p0.x, p1.x, p2.x, p3.x)
    ) {
      B = segments[k] as BezierSegment;
      break;
    }
  }

  if (!B) {
    return returnsToSelf ? 0 : 1;
  }

  const { p0, p1, p2, p3 } = B;
  const x0 = p0.x;
  const x1 = p1.x;
  const x2 = p2.x;
  const x3 = p3.x;

  // Find the percent with dichotomy
  const xTolerance = 0.0001;
  let lower = 0;
  let upper = 1;
  let percent = (upper + lower) / 2;

  // `percent` is `m / 2^(i + 1)` throughout
  let x = bezierCoordinateDyadic(percent, x0, x1, x2, x3);
  let i = 0;

  while (Math.abs(xTarget - x) > xTolerance && i < 100) {
    if (xTarget > x) {
      lower = percent;
    } else {
      upper = percent;
    }

    percent = (upper + lower) / 2;
    i += 1;
    x =
      i <= DYADIC_EXACT_STEPS
        ? bezierCoordinateDyadic(percent, x0, x1, x2, x3)
        : bezierCoordinate(percent, x0, x1, x2, x3);
  }

  // Returns y at this specific percent
  return i <= DYADIC_EXACT_STEPS
    ? bezierCoordinateDyadic(percent, p0.y, p1.y, p2.y, p3.y)
    : bezierCoordinate(percent, p0.y, p1.y, p2.y, p3.y);
};

/**
 * Bezier: a curve through anchors, shaped by their control points.
 *
 * @param options - Anchors of the curve
 * @returns The easing; its `returnsToSelf` is `true` when the last anchor
 * is at `y: 0`
 * @example
 * ```ts
 * import { bezier } from 'es6tween-physics';
 *
 * tween.easing(
 *   bezier({
 *     points: [
 *       { x: 0, y: 0, cp: [{ x: 0.4, y: 0 }] },
 *       { x: 1, y: 1, cp: [{ x: 0.6, y: 1 }] }
 *     ]
 *   })
 * );
 * ```
 */
export function bezier(options: BezierOptions): PhysicsEasing {
  const { points } = options;

  // Init different curves
  const segments: BezierSegment[] = [];
  for (let k = 0; k < points.length - 1; k++) {
    const pointA = points[k] as BezierPoint;
    const pointB = points[k + 1] as BezierPoint;
    // An anchor with an empty `cp` is its own control point
    const controlA = pointA.cp[pointA.cp.length - 1] ?? pointA;
    const controlB = pointB.cp[0] ?? pointB;
    segments.push({ p0: pointA, p1: controlA, p2: controlB, p3: pointB });
  }

  const last = points[points.length - 1] as BezierPoint;
  const returnsToSelf = last.y === 0;

  const fn: PhysicsEasing = (t: number): number => {
    if (t === 0) {
      return 0;
    } else if (t === 1) {
      return returnsToSelf ? 0 : 1;
    }
    return yForX(t, segments, returnsToSelf);
  };
  fn.returnsToSelf = returnsToSelf;
  return fn;
}

/**
 * Ease in and out: slow start, slow end.
 *
 * @param options - Steepness of the curve
 * @returns The easing
 * @example
 * ```ts
 * import { easeInOut } from 'es6tween-physics';
 *
 * tween.easing(easeInOut({ friction: 300 }));
 * ```
 */
export const easeInOut: EasingFactory<
  FrictionOptions,
  Required<FrictionOptions>
> = factory((options?: FrictionOptions): PhysicsEasing => {
  const { friction } = withDefaults(options, easeInOut.defaults);
  return bezier({
    points: [
      { x: 0, y: 0, cp: [{ x: 0.92 - friction / 1000, y: 0 }] },
      { x: 1, y: 1, cp: [{ x: 0.08 + friction / 1000, y: 1 }] }
    ]
  });
}, frictionDefaults);

/**
 * Ease in: slow start.
 *
 * @param options - Steepness of the curve
 * @returns The easing
 * @example
 * ```ts
 * import { easeIn } from 'es6tween-physics';
 *
 * tween.easing(easeIn());
 * ```
 */
export const easeIn: EasingFactory<FrictionOptions, Required<FrictionOptions>> =
  factory((options?: FrictionOptions): PhysicsEasing => {
    const { friction } = withDefaults(options, easeIn.defaults);
    return bezier({
      points: [
        { x: 0, y: 0, cp: [{ x: 0.92 - friction / 1000, y: 0 }] },
        { x: 1, y: 1, cp: [{ x: 1, y: 1 }] }
      ]
    });
  }, frictionDefaults);

/**
 * Ease out: slow end.
 *
 * @param options - Steepness of the curve
 * @returns The easing
 * @example
 * ```ts
 * import { easeOut } from 'es6tween-physics';
 *
 * tween.easing(easeOut());
 * ```
 */
export const easeOut: EasingFactory<
  FrictionOptions,
  Required<FrictionOptions>
> = factory((options?: FrictionOptions): PhysicsEasing => {
  const { friction } = withDefaults(options, easeOut.defaults);
  return bezier({
    points: [
      { x: 0, y: 0, cp: [{ x: 0, y: 0 }] },
      { x: 1, y: 1, cp: [{ x: 0.08 + friction / 1000, y: 1 }] }
    ]
  });
}, frictionDefaults);

/** All the easing factories of this module, by name. */
export interface PhysicsEasings {
  /** {@inheritDoc spring} */
  spring: typeof spring;
  /** {@inheritDoc bounce} */
  bounce: typeof bounce;
  /** {@inheritDoc gravity} */
  gravity: typeof gravity;
  /** {@inheritDoc forceWithGravity} */
  forceWithGravity: typeof forceWithGravity;
  /** {@inheritDoc bezier} */
  bezier: typeof bezier;
  /** {@inheritDoc easeInOut} */
  easeInOut: typeof easeInOut;
  /** {@inheritDoc easeIn} */
  easeIn: typeof easeIn;
  /** {@inheritDoc easeOut} */
  easeOut: typeof easeOut;
}

/** All the easing factories of this module, by name. */
const Physics: PhysicsEasings = {
  spring,
  bounce,
  gravity,
  forceWithGravity,
  bezier,
  easeInOut,
  easeIn,
  easeOut
};

export default Physics;
