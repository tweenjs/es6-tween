import {
  requestAnimationFrame,
  cancelAnimationFrame,
  root,
  type FrameHandle
} from './shim.ts';
import type { TweenContainer } from './constants.ts';
import type { AnyTween } from './Tween.ts';

/** Anything the global update loop can drive. */
export interface Ticker {
  /**
   * Advances the ticker.
   *
   * @param time - Current time in milliseconds
   * @param preserve - Keep the ticker in the list after it finishes
   */
  update(time: number, preserve?: boolean): unknown;
}

/**
 * A tween as seen by a plugin: the tween plus the plugin's own state.
 *
 * @typeParam S - State the plugin keeps on the tween instance
 */
export type PluginTween<S extends object = object> = AnyTween & S;

/**
 * Per-property plugin, registered as `Plugins[propertyName]`.
 *
 * @typeParam S - State the plugin keeps on the tween instance
 * @typeParam V - Shape of the start/end values the plugin understands
 * @example
 * ```ts
 * ```ts
 * import { Plugins, type TweenPlugin } from 'es6-tween';
 *
 * const opacity: TweenPlugin<{ node: HTMLElement }, number> = {
 *   update(currentValue) {
 *     this.node.style.opacity = String(currentValue);
 *   }
 * };
 * Plugins.opacity = opacity;
 * ```
 * ```
 */
export interface TweenPlugin<S extends object = object, V = unknown> {
  /**
   * Called once per tween on first render.
   *
   * @param start - Start value of the property, if the object has one
   * @param end - End value of the property
   * @param property - Name of the property
   * @param object - Object being tweened
   */
  init?(
    this: PluginTween<S>,
    start: V | undefined,
    end: V,
    property: string,
    object: TweenContainer | null | undefined
  ): unknown;
  /**
   * Called on every frame after the core has interpolated the property.
   *
   * @param currentValue - Interpolated value of the property
   * @param start - Start value of the property
   * @param end - End value of the property
   * @param value - Eased progress
   * @param elapsed - Linear progress within `0..1`
   * @param property - Name of the property
   */
  update?(
    this: PluginTween<S>,
    currentValue: V,
    start: V | undefined,
    end: V,
    value: number,
    elapsed: number,
    property: string
  ): unknown;
  /** Skip the core's own processing of this property. */
  skipProcess?: boolean;
}

/**
 * Current time of the host's monotonic clock.
 *
 * Uses `process.hrtime` on Node.js, `performance.now` in browsers and falls
 * back to `Date.now`.
 *
 * @returns Timestamp in milliseconds
 * @example
 * ```ts
 * import { now } from 'es6-tween';
 *
 * const startedAt = now();
 * ```
 */
const now: () => number = (function (): () => number {
  const process = root.process;
  const performance = root.performance;
  if (
    typeof process !== 'undefined' &&
    process.hrtime !== undefined &&
    (!process.versions || process.versions.electron === undefined)
  ) {
    const hrtime = process.hrtime;
    return function (): number {
      const time = hrtime();

      // Convert [seconds, nanoseconds] to milliseconds.
      return time[0] * 1000 + time[1] / 1000000;
    };
    // In a browser, use window.performance.now if it is available.
  } else if (performance !== undefined && performance.now !== undefined) {
    // This must be bound, because directly assigning this function
    // leads to an invocation exception in Chrome.
    return performance.now.bind(performance);
    // Use Date.now if it is available.
  } else {
    const offset =
      performance && performance.timing && performance.timing.navigationStart
        ? performance.timing.navigationStart
        : Date.now();
    return function (): number {
      return Date.now() - offset;
    };
  }
})();

// ---------------------------------------------------------------------------
// Global update loop
//
// Lightweight, efficient and modular ES6 version of tween.js
// (c) 2019 @dalisoft and es6-tween contributors, MIT license
// ---------------------------------------------------------------------------

/** Every ticker driven by {@link update}, in insertion order. */
const _tweens: Ticker[] = [];
/**
 * Membership index of {@link _tweens}, so lookups do not scan the list. It is
 * trusted only while its size equals the list's length; otherwise (the list
 * was changed through {@link getAll}) it is rebuilt by {@link _isListed}.
 */
const _listed: Set<Ticker> = new Set();
/**
 * The list held the same ticker more than once at the last rebuild of
 * {@link _listed}: the index is then rebuilt on every lookup.
 */
let _listedStale = false;
/**
 * Below this many tickers a linear scan is cheaper than maintaining
 * {@link _listed}; the index is then kept empty and rebuilt when the list
 * grows past it again.
 */
const LISTED_MIN = 256;
/** The frame loop is scheduled. */
let isStarted = false;
/** Schedule the frame loop automatically, see {@link autoPlay}. */
let _autoPlay = false;
/** Callbacks invoked when a tick is needed but the loop is not automatic. */
const _onRequestTick: Array<() => unknown> = [];
const _ticker = requestAnimationFrame;
/** Consecutive frames without any ticker. */
let emptyFrame = 0;
/** Number of empty frames after which the loop stops itself. */
let powerModeThrottle = 120;
/** Handle of the scheduled frame. */
let _tick: FrameHandle | undefined;
/** Lag smoothing is enabled, see {@link ToggleLagSmoothing}. */
let handleLag = true;

/**
 * Registers a callback that is invoked on every {@link update} while the
 * loop is driven manually (`autoPlay` is off). Use it to schedule the next
 * frame yourself.
 *
 * @param fn - Callback to invoke
 * @example
 * ```ts
 * import { onRequestTick, update } from 'es6-tween';
 *
 * onRequestTick(() => requestAnimationFrame(update));
 * ```
 */
const onRequestTick = (fn: () => unknown): void => {
  _onRequestTick.push(fn);
};

/** Invokes every callback registered with {@link onRequestTick}. */
const _requestTick = (): void => {
  // Indexed rather than `for...of`: no iterator, and callbacks registered
  // meanwhile are still reached because the length is read on every step.
  const callbacks = _onRequestTick;
  for (let i = 0; i < callbacks.length; i++) {
    // `i < callbacks.length` guarantees the slot is filled
    callbacks[i]!();
  }
};

/**
 * Rebuilds {@link _listed} from {@link _tweens} if they disagree in size (the
 * list was changed through {@link getAll}) or the list held duplicates at the
 * last rebuild. Only meaningful for lists of {@link LISTED_MIN} tickers or more.
 */
const _syncListed = (): void => {
  if (_listedStale || _listed.size !== _tweens.length) {
    _listed.clear();
    for (let i = 0; i < _tweens.length; i++) {
      // `i < _tweens.length` guarantees the slot is filled
      _listed.add(_tweens[i]!);
    }
    _listedStale = _listed.size !== _tweens.length;
  }
};

/**
 * Tells whether a ticker is in {@link _tweens}. Short lists are scanned;
 * long ones are looked up in {@link _listed}.
 *
 * @param tween - Ticker to look for
 * @returns `true` when the ticker is in the list
 */
const _isListed = (tween: Ticker): boolean => {
  if (_tweens.length < LISTED_MIN) {
    return _tweens.indexOf(tween) !== -1;
  }
  _syncListed();
  return _listed.has(tween);
};

/**
 * Adds a tween to the update loop. A tween that is already in the list is
 * moved to its end. Starts the frame loop when `autoPlay` is on.
 *
 * @param tween - Tween instance, or anything with an `update` method
 * @example
 * ```ts
 * import { Tween, add } from 'es6-tween';
 *
 * const tween = new Tween({ x: 0 }).to({ x: 200 }, 1000);
 * add(tween);
 * ```
 */
const add = (tween: Ticker): void => {
  if (_tweens.length < LISTED_MIN) {
    const i = _tweens.indexOf(tween);
    if (i > -1) {
      _tweens.splice(i, 1);
    }
  } else if (_isListed(tween)) {
    _tweens.splice(_tweens.indexOf(tween), 1);
  } else {
    _listed.add(tween);
  }

  _tweens.push(tween);

  emptyFrame = 0;

  if (_autoPlay && !isStarted) {
    _tick = _ticker(update);
    isStarted = true;
  }
};

/**
 * Adds a callback that runs on every update, like a ticker event.
 *
 * @param fn - Callback receiving the current time in milliseconds
 * @returns New length of the tweens list
 * @example
 * ```ts
 * import { onTick } from 'es6-tween';
 *
 * onTick((time) => console.log(time));
 * ```
 */
const onTick = (fn: (time: number, preserve?: boolean) => unknown): number => {
  // Not indexed: the size check of `_isListed` rebuilds the index.
  return _tweens.push({ update: fn });
};

/**
 * Sets after how many empty frames the update loop stops itself.
 *
 * @param frameCount - Number of frames without tweens to keep running for
 * @defaultValue `120`
 * @example
 * ```ts
 * import { FrameThrottle } from 'es6-tween';
 *
 * FrameThrottle(60);
 * ```
 */
const FrameThrottle = (frameCount: number = 120): void => {
  powerModeThrottle = frameCount * 1.05;
};

/**
 * Toggles lag smoothing: when a frame takes too long, tweens continue from
 * where they were instead of jumping ahead. Useful when rendering Canvas or
 * DOM objects or using es6-tween plugins.
 *
 * @param _state - Enable lag smoothing
 * @defaultValue `true`
 * @example
 * ```ts
 * import { ToggleLagSmoothing } from 'es6-tween';
 *
 * ToggleLagSmoothing(false);
 * ```
 */
const ToggleLagSmoothing = (_state: boolean = true): void => {
  handleLag = _state;
};

/**
 * Returns the live list of tweens driven by the update loop.
 *
 * @returns Every ticker in the list; do not mutate it
 * @example
 * ```ts
 * import { getAll } from 'es6-tween';
 *
 * console.log(getAll().length);
 * ```
 */
const getAll = (): Ticker[] => _tweens;

/**
 * Runs the update loop automatically on every animation frame.
 *
 * @param state - Enable the automatic loop
 * @example
 * ```ts
 * import { autoPlay } from 'es6-tween';
 *
 * autoPlay(true);
 * ```
 */
const autoPlay = (state: boolean): void => {
  _autoPlay = state;
};

/**
 * Removes every tween from the update loop and stops the loop.
 *
 * @example
 * ```ts
 * import { removeAll } from 'es6-tween';
 *
 * removeAll();
 * ```
 */
const removeAll = (): void => {
  _tweens.length = 0;
  _listed.clear();
  cancelAnimationFrame(_tick);
  isStarted = false;
};

/**
 * Looks a tween up in the update loop.
 *
 * @typeParam T - Type of the tween
 * @param tween - Tween instance to look for
 * @returns The tween when it is in the list, `null` otherwise
 * @example
 * ```ts
 * import { get } from 'es6-tween';
 *
 * const running = get(tween);
 * ```
 */
const get = <T extends Ticker>(tween: T): T | null =>
  _isListed(tween) ? tween : null;

/**
 * Tells whether a tween is in the update loop.
 *
 * @param tween - Tween instance to look for
 * @returns `true` when the tween is in the list
 * @example
 * ```ts
 * import { has } from 'es6-tween';
 *
 * if (has(tween)) tween.pause();
 * ```
 */
const has = (tween: Ticker): boolean => {
  return get(tween) !== null;
};

/**
 * Removes a tween from the update loop. Stops the loop when the list becomes
 * empty.
 *
 * @param tween - Tween instance to remove
 * @example
 * ```ts
 * import { remove } from 'es6-tween';
 *
 * remove(tween);
 * ```
 */
const remove = (tween: Ticker): void => {
  if (_tweens.length < LISTED_MIN) {
    const i = _tweens.indexOf(tween);
    if (i !== -1) {
      _tweens.splice(i, 1);
    }
  } else {
    _syncListed();
    if (_listed.delete(tween)) {
      _tweens.splice(_tweens.indexOf(tween), 1);
    }
  }
  if (_tweens.length === 0) {
    cancelAnimationFrame(_tick);
    isStarted = false;
  }
};

/**
 * Advances every tween in the update loop to the given time.
 *
 * @param time - Current time in milliseconds
 * @defaultValue `now()`
 * @param preserve - Keep finished tweens in the list
 * @returns `false` when the loop stopped itself after too many empty frames,
 * `true` otherwise
 * @example
 * ```ts
 * import { update } from 'es6-tween';
 *
 * function animate(time: number) {
 *   requestAnimationFrame(animate);
 *   update(time);
 * }
 * requestAnimationFrame(animate);
 * ```
 */
const update = (time: number = now(), preserve?: boolean): boolean => {
  if (emptyFrame >= powerModeThrottle && handleLag) {
    isStarted = false;
    emptyFrame = 0;
    cancelAnimationFrame(_tick);
    return false;
  }

  if (_autoPlay && isStarted) {
    _tick = _ticker(update);
  } else {
    _requestTick();
  }

  if (!_tweens.length) {
    emptyFrame++;
  }

  let i = 0;
  let length = _tweens.length;
  while (i < length) {
    // `i < length` guarantees the slot is filled
    _tweens[i++]!.update(time, preserve);

    if (length > _tweens.length) {
      // The tween has been removed, keep same index
      i--;
    }

    length = _tweens.length;
  }

  return true;
};

/**
 * Tells whether the automatic update loop is scheduled.
 *
 * @returns `true` while updates are running on an animation frame loop
 * @example
 * ```ts
 * import { isRunning } from 'es6-tween';
 *
 * console.log(isRunning());
 * ```
 */
const isRunning = (): boolean => isStarted;

/**
 * Tells whether lag smoothing is enabled.
 *
 * @returns Current lag smoothing state
 * @internal
 */
const isLagSmoothing = (): boolean => handleLag;

/**
 * Registry of per-property plugins. A plugin registered under a name runs
 * for every tweened property with that name.
 *
 * @example
 * ```ts
 * import { Plugins, type TweenPlugin } from 'es6-tween';
 *
 * const logger: TweenPlugin<object, number> = {
 *   update(currentValue, start, end, value) {
 *     console.log(currentValue, value);
 *   }
 * };
 * Plugins.x = logger;
 * ```
 */
const Plugins: Record<string, TweenPlugin> = {};

export {
  Plugins,
  get,
  has,
  getAll,
  removeAll,
  remove,
  add,
  now,
  update,
  autoPlay,
  onTick,
  onRequestTick,
  isRunning,
  isLagSmoothing,
  FrameThrottle,
  ToggleLagSmoothing
};
