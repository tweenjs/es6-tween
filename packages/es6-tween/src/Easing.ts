/**
 * Maps linear progress to eased progress.
 *
 * @param k - Linear progress within `0..1`
 * @returns Eased progress; may overshoot `0..1` (elastic, back)
 */
export type EasingFunction = (k: number) => number;

/** Easing per property name, e.g. `{ x: Easing.Cubic.In }`. */
export interface EasingMap {
  [property: string]: EasingFunction | undefined;
}

/** Anything accepted by `Tween#easing`. */
export type EasingInput = EasingFunction | EasingMap;

/** Easing family with the three classic variants. */
export interface EasingGroup {
  /** Starts slow and accelerates. */
  In: EasingFunction;
  /** Starts fast and decelerates. */
  Out: EasingFunction;
  /** Accelerates until halfway, then decelerates. */
  InOut: EasingFunction;
}

/** Every built-in easing, grouped by family. */
export interface EasingCollection {
  /** No easing: constant speed. */
  Linear: {
    /** Returns the progress unchanged. */
    None: EasingFunction;
  };
  /** Power of two. */
  Quadratic: EasingGroup;
  /** Power of three. */
  Cubic: EasingGroup;
  /** Power of four. */
  Quartic: EasingGroup;
  /** Power of five. */
  Quintic: EasingGroup;
  /** Sine wave. */
  Sinusoidal: EasingGroup;
  /** Exponential growth and decay. */
  Exponential: EasingGroup;
  /** Quarter of a circle. */
  Circular: EasingGroup;
  /** Spring that overshoots and oscillates. */
  Elastic: EasingGroup;
  /** Pulls back slightly before moving, or overshoots before settling. */
  Back: EasingGroup;
  /** Bouncing ball. */
  Bounce: EasingGroup;
  /** Discrete steps. */
  Stepped: {
    /**
     * Creates an easing that jumps in equal steps.
     *
     * @param steps - Number of steps
     * @returns The stepped easing function
     */
    steps: (steps: number) => EasingFunction;
  };
}

/**
 * Built-in easing functions, grouped by family.
 *
 * @example
 * ```ts
 * import { Tween, Easing } from 'es6-tween';
 *
 * new Tween({ x: 0 })
 *   .to({ x: 100 }, 1000)
 *   .easing(Easing.Quadratic.InOut)
 *   .start();
 * ```
 */
const Easing: EasingCollection = {
  Linear: {
    None(k: number): number {
      return k;
    }
  },

  Quadratic: {
    In(k: number): number {
      return Math.pow(k, 2);
    },

    Out(k: number): number {
      return k * (2 - k);
    },

    InOut(k: number): number {
      if ((k *= 2) < 1) {
        return 0.5 * Math.pow(k, 2);
      }

      return -0.5 * (--k * (k - 2) - 1);
    }
  },

  Cubic: {
    In(k: number): number {
      return Math.pow(k, 3);
    },

    Out(k: number): number {
      return --k * k * k + 1;
    },

    InOut(k: number): number {
      if ((k *= 2) < 1) {
        return 0.5 * Math.pow(k, 3);
      }

      return 0.5 * ((k -= 2) * k * k + 2);
    }
  },

  Quartic: {
    In(k: number): number {
      return Math.pow(k, 4);
    },

    Out(k: number): number {
      return 1 - --k * k * k * k;
    },

    InOut(k: number): number {
      if ((k *= 2) < 1) {
        return 0.5 * Math.pow(k, 4);
      }

      return -0.5 * ((k -= 2) * k * k * k - 2);
    }
  },

  Quintic: {
    In(k: number): number {
      return Math.pow(k, 5);
    },

    Out(k: number): number {
      return --k * k * k * k * k + 1;
    },

    InOut(k: number): number {
      if ((k *= 2) < 1) {
        return 0.5 * Math.pow(k, 5);
      }

      return 0.5 * ((k -= 2) * k * k * k * k + 2);
    }
  },

  Sinusoidal: {
    In(k: number): number {
      return 1 - Math.cos((k * Math.PI) / 2);
    },

    Out(k: number): number {
      return Math.sin((k * Math.PI) / 2);
    },

    InOut(k: number): number {
      return 0.5 * (1 - Math.cos(Math.PI * k));
    }
  },

  Exponential: {
    In(k: number): number {
      return k === 0 ? 0 : Math.pow(1024, k - 1);
    },

    Out(k: number): number {
      return k === 1 ? 1 : 1 - Math.pow(2, -10 * k);
    },

    InOut(k: number): number {
      if (k === 0) {
        return 0;
      }

      if (k === 1) {
        return 1;
      }

      if ((k *= 2) < 1) {
        return 0.5 * Math.pow(1024, k - 1);
      }

      return 0.5 * (-Math.pow(2, -10 * (k - 1)) + 2);
    }
  },

  Circular: {
    In(k: number): number {
      return 1 - Math.sqrt(1 - k * k);
    },

    Out(k: number): number {
      return Math.sqrt(1 - --k * k);
    },

    InOut(k: number): number {
      if ((k *= 2) < 1) {
        return -0.5 * (Math.sqrt(1 - k * k) - 1);
      }

      return 0.5 * (Math.sqrt(1 - (k -= 2) * k) + 1);
    }
  },

  Elastic: {
    In(k: number): number {
      if (k === 0) {
        return 0;
      }

      if (k === 1) {
        return 1;
      }

      return -Math.pow(2, 10 * (k - 1)) * Math.sin((k - 1.1) * 5 * Math.PI);
    },

    Out(k: number): number {
      if (k === 0) {
        return 0;
      }

      if (k === 1) {
        return 1;
      }

      return Math.pow(2, -10 * k) * Math.sin((k - 0.1) * 5 * Math.PI) + 1;
    },

    InOut(k: number): number {
      if (k === 0) {
        return 0;
      }

      if (k === 1) {
        return 1;
      }

      k *= 2;

      if (k < 1) {
        return (
          -0.5 * Math.pow(2, 10 * (k - 1)) * Math.sin((k - 1.1) * 5 * Math.PI)
        );
      }

      return (
        0.5 * Math.pow(2, -10 * (k - 1)) * Math.sin((k - 1.1) * 5 * Math.PI) + 1
      );
    }
  },

  Back: {
    In(k: number): number {
      const s = 1.70158;

      return k * k * ((s + 1) * k - s);
    },

    Out(k: number): number {
      const s = 1.70158;

      return --k * k * ((s + 1) * k + s) + 1;
    },

    InOut(k: number): number {
      const s = 1.70158 * 1.525;

      if ((k *= 2) < 1) {
        return 0.5 * (k * k * ((s + 1) * k - s));
      }

      return 0.5 * ((k -= 2) * k * ((s + 1) * k + s) + 2);
    }
  },

  Bounce: {
    In(k: number): number {
      return 1 - Easing.Bounce.Out(1 - k);
    },

    Out(k: number): number {
      const x = 2.75;
      const y = 7.5625;
      if (k < 1 / x) {
        return y * k * k;
      } else if (k < 2 / x) {
        return y * (k -= 1.5 / x) * k + 0.75;
      } else if (k < 2.5 / x) {
        return y * (k -= 2.25 / x) * k + 0.9375;
      } else {
        return y * (k -= 2.625 / x) * k + 0.984375;
      }
    },

    InOut(k: number): number {
      if (k < 0.5) {
        return Easing.Bounce.In(k * 2) * 0.5;
      }

      return Easing.Bounce.Out(k * 2 - 1) * 0.5 + 0.5;
    }
  },

  Stepped: {
    steps:
      (steps: number): EasingFunction =>
      (k: number): number =>
        ((k * steps) | 0) / steps
  }
};

export default Easing;
