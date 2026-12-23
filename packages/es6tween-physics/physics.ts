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
 * Evaluates one cubic bezier segment.
 *
 * @param t - Position on the segment within `0..1`
 * @returns The point at that position
 */
type BezierSegment = (t: number) => CurvePoint;

/**
 * Merges options over defaults. Options that are missing, `null` or
 * `undefined` keep their default.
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
    for (const [key, value] of Object.entries(options)) {
      if (value !== undefined && value !== null) {
        merged[key] = value;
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

    // In case of anticipation
    const A1 = (t: number): number => {
      const M = 0.8;

      const x0 = s / (1 - s);
      const x1 = 0;

      const b = (x0 - M * x1) / (x0 - x1);
      const a = (M - b) / x0;

      return (a * t * o.anticipationStrength) / 100 + b;
    };

    // Normal curve
    const A2 = (t: number): number => Math.pow(friction / 10, -t) * (1 - t);

    return (t: number): number => {
      let a: number;
      let A: (t: number) => number;
      let b: number;
      const frictionT = t / (1 - s) - s / (1 - s);

      if (t < s) {
        const yS = s / (1 - s) - s / (1 - s);
        const y0 = 0 / (1 - s) - s / (1 - s);
        b = Math.acos(1 / A1(yS));
        a = (Math.acos(1 / A1(y0)) - b) / (frequency * -s);
        A = A1;
      } else {
        A = A2;

        b = 0;
        a = 1;
      }

      const At = A(frictionT);

      const angle = frequency * (t - s) * a + b;
      return 1 - At * Math.cos(angle);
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
    const A = (t: number): number => Math.pow(friction / 10, -t) * (1 - t);

    const fn: PhysicsEasing = (t: number): number => {
      const b = -3.14 / 2;
      const a = 1;

      const At = A(t);

      const angle = frequency * t * a + b;
      return At * Math.cos(angle);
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

  const bounciness = Math.min(o.bounciness / 1250, 0.8);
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

  const getPointInCurve = (a: number, b: number, H: number, t: number) => {
    const length = b - a;
    const t2 = (2 / length) * t - 1 - (a * 2) / length;
    let c = t2 * t2 * H - H + 1;
    if (returnsToSelf) {
      c = 1 - c;
    }
    return c;
  };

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
      curve = {
        a: curve.b,
        b: curve.b + length * bounciness,
        H: curve.H * elasticity
      };
      curves.push(curve);
    }
  }

  const fn: PhysicsEasing = (t: number): number => {
    let curve: GravityCurve | undefined;
    for (let i = 0; i < curves.length; i++) {
      const candidate = curves[i] as GravityCurve;
      if (t >= candidate.a && t <= candidate.b) {
        curve = candidate;
        break;
      }
    }

    if (!curve) {
      return returnsToSelf ? 0 : 1;
    }
    return getPointInCurve(curve.a, curve.b, curve.H, t);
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
 * Evaluates a cubic bezier.
 *
 * @param t - Position on the segment within `0..1`
 * @param p0 - Start anchor
 * @param p1 - First control point
 * @param p2 - Second control point
 * @param p3 - End anchor
 * @returns The point at that position
 */
const bezierPoint = (
  t: number,
  p0: CurvePoint,
  p1: CurvePoint,
  p2: CurvePoint,
  p3: CurvePoint
): CurvePoint => ({
  x: bezierCoordinate(t, p0.x, p1.x, p2.x, p3.x),
  y: bezierCoordinate(t, p0.y, p1.y, p2.y, p3.y)
});

/**
 * Finds the value of a multi-segment bezier curve at a given progress.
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
  for (const segment of segments) {
    if (xTarget >= segment(0).x && xTarget <= segment(1).x) {
      B = segment;
      break;
    }
  }

  if (!B) {
    return returnsToSelf ? 0 : 1;
  }

  // Find the percent with dichotomy
  const xTolerance = 0.0001;
  let lower = 0;
  let upper = 1;
  let percent = (upper + lower) / 2;

  let x = B(percent).x;
  let i = 0;

  while (Math.abs(xTarget - x) > xTolerance && i < 100) {
    if (xTarget > x) {
      lower = percent;
    } else {
      upper = percent;
    }

    percent = (upper + lower) / 2;
    x = B(percent).x;
    i += 1;
  }

  // Returns y at this specific percent
  return B(percent).y;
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
    const controlA = pointA.cp[pointA.cp.length - 1] as CurvePoint;
    const controlB = pointB.cp[0] as CurvePoint;
    segments.push((t) => bezierPoint(t, pointA, controlA, controlB, pointB));
  }

  const last = points[points.length - 1] as BezierPoint;
  const returnsToSelf = last.y === 0;

  const fn: PhysicsEasing = (t: number): number => {
    if (t === 0) {
      return 0;
    } else if (t === 1) {
      return 1;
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
