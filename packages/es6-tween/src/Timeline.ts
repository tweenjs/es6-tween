import { add, now, remove, isRunning, isLagSmoothing } from './core.ts';
import PlaybackPosition, { type LabelOffset } from './PlaybackPosition.ts';
import Tween, {
  type AnyTween,
  type EventMap,
  type TweenOptions
} from './Tween.ts';
import {
  EVENT_START,
  EVENT_COMPLETE,
  EVENT_REPEAT,
  EVENT_REVERSE,
  EVENT_RESTART,
  EVENT_UPDATE,
  FRAME_MS,
  TOO_LONG_FRAME_MS,
  type TweenRecord
} from './constants.ts';
import type { EasingInput } from './Easing.ts';
import type { InterpolationFunction } from './Interpolation.ts';
import Selector, { type SelectorInput } from './selector.ts';

/** Events fired by a `Timeline`. It has no object of its own. */
export interface TimelineEventMap extends EventMap {
  /** First update after `start()` */
  start: [];
  /** Every frame; `elapsed` is linear progress `0..1`, `timing` is in ms */
  update: [elapsed: number, timing: number];
  /** The timeline reached its end and has no repeats left */
  complete: [];
  /** A repeat cycle begins */
  repeat: [];
  /** A reversed cycle ends */
  reverse: [];
  restart: [];
  pause: [object: undefined];
  play: [object: undefined];
  stop: [object: undefined];
  seek: [time: number, object: undefined];
}

/** How a `Timeline` distributes its tweens in time. */
export type TimelineMode =
  | 'reverse'
  | 'async'
  | 'sequence'
  | 'delayed'
  | 'oneByOne'
  | 'shuffle';

/** Options for a `Timeline` and for the tweens it creates. */
export interface TimelineParams extends TweenOptions {
  /** Absolute start time of the timeline in milliseconds. */
  startTime?: number;
  /** Time shift between two consecutive tweens in milliseconds. */
  stagger?: number;
  /** Label name, relative label (`"label+=200"`) or absolute offset. */
  label?: string | number;
  /** How the tweens are distributed in time. */
  mode?: TimelineMode;
}

/**
 * Computes per-item params.
 *
 * @param index - Index of the item
 * @param total - Number of items
 * @returns Params for the tween of that item
 */
export type TimelineParamsFactory = (
  index: number,
  total: number
) => TimelineParams;

/**
 * Computes per-item values.
 *
 * @param index - Index of the item
 * @param total - Number of items
 * @returns Start or end values for the tween of that item
 */
export type TimelineValuesFactory = (index: number, total: number) => object;

/** Plain-object form of a tween accepted by `Timeline#add`. */
export interface TimelineTweenConfig extends TweenOptions {
  /** Object to tween */
  from: object;
  /** Target values */
  to: object;
}

/**
 * Shuffles a list in place (Fisher-Yates).
 *
 * @typeParam V - Type of the items
 * @param a - List to shuffle
 * @returns The same list
 */
export const shuffle = <V>(a: V[]): V[] => {
  let j: number;
  let x: V;
  let i: number;
  for (i = a.length; i; i -= 1) {
    j = Math.floor(Math.random() * i);
    // Both indices are below `a.length`
    x = a[i - 1] as V;
    a[i - 1] = a[j] as V;
    a[j] = x;
  }
  return a;
};

/**
 * Number of items of a list, converted the way `Array.from({ length })`
 * converts it.
 *
 * @param length - The `length` of the list
 * @returns A whole number of items, `0` for a missing or negative length
 * @throws RangeError for a length `Array.from` cannot allocate, like it does
 */
const itemCount = (length: number): number => {
  const count = length > 0 ? Math.floor(length) : 0;
  if (count > 0xffffffff) {
    // Throws the same error as before
    Array.from({ length: count });
  }
  return count;
};

/**
 * `Math.max` that leaves out a `NaN` end: one broken tween would otherwise
 * make the duration `NaN`, and the timeline would never finish.
 *
 * @param duration - Duration so far
 * @param end - End of a tween
 * @returns The longer of the two
 */
const longest = (duration: number, end: number): number =>
  end > duration ? end : duration;

let _id = 0;
/**
 * Sequences several tweens on a shared clock.
 *
 * A timeline is controlled like a tween (`start`, `pause`, `repeat`, `yoyo`,
 * ...), but instead of animating an object it drives the tweens added to it.
 *
 * @example
 * ```ts
 * import { Timeline, Tween } from 'es6-tween';
 *
 * const tl = new Timeline({ duration: 1000, stagger: 200 });
 * tl.to('.box', { x: 200 }).start();
 * ```
 * @example
 * ```ts
 * const tl = new Timeline();
 * tl.add(new Tween({ x: 0 }).to({ x: 200 }, 500));
 * tl.addLabel('half', 250);
 * tl.add(new Tween({ y: 0 }).to({ y: 100 }, 500), 'half+=100');
 * tl.start();
 * ```
 */
class Timeline extends Tween<TweenRecord, TimelineEventMap> {
  _tweens: AnyTween[];
  /** Progress of the last update, `0..1` */
  elapsed: number;
  _id: number;
  _defaultParams: TimelineParams | undefined;
  position: PlaybackPosition;
  /** A repeat has rewound the tweens: from then on they run forward */
  declare _rewound: boolean | undefined;

  /**
   * Creates an empty timeline.
   *
   * @param params - Default params applied to every tween of the timeline
   */
  constructor(params?: TimelineParams) {
    super();
    this._duration = 0;
    this._startTime =
      params && params.startTime !== undefined ? params.startTime : now();
    this._tweens = [];
    this.elapsed = 0;
    this._id = _id++;
    this._defaultParams = params;
    this.position = new PlaybackPosition();
    this.position.addLabel('afterLast', this._duration);
    this.position.addLabel('afterInit', this._floor());
    this._onStartCallbackFired = false;
  }
  /**
   * Earliest start of a tween, on the clock of the timeline, which begins at 0.
   * The `startTime` option has always been applied here too; without it
   * `_startTime` is `now()`, a time of the outer clock that would delay every
   * tween by the age of the process or page.
   *
   * @returns The `_startTime` set through the option, otherwise `0`
   */
  private _floor(): number {
    return this._defaultParams?.startTime !== undefined ? this._startTime : 0;
  }
  /**
   * Calls `fn` once with the list of tweens.
   *
   * @param fn - Callback; `this` is the timeline
   * @returns This timeline
   */
  mapTotal(fn: (this: this, tweens: AnyTween[]) => unknown): this {
    fn.call(this, this._tweens);
    return this;
  }
  /**
   * Reassigns the start time of every tween.
   *
   * @param fn - Receives the start times in tween order and returns the new
   * ones
   * @returns This timeline
   */
  timingOrder(fn: (timing: number[]) => number[]): this {
    const timing = fn(this._tweens.map((t) => t._startTime));
    this._tweens.map((tween, i) => {
      // Legacy behaviour: a shorter list leaves the start time undefined
      tween._startTime = timing[i] as number;
    });
    return this;
  }
  /**
   * Computes the time offset of every node for the given mode.
   *
   * @param mode - Distribution mode; staggered in order when omitted
   * @param nodes - Nodes the tweens are created for
   * @param params - Params holding `stagger` and `duration`
   * @param offset - Offset added to every item in milliseconds
   * @defaultValue `0`
   * @returns One offset per node; `undefined` places the tween after the last
   * one
   */
  getTiming(
    mode: TimelineMode | undefined,
    nodes: ArrayLike<unknown>,
    params: TimelineParams,
    offset: number = 0
  ): Array<number | undefined> {
    // One pass straight into the result: no list of indexes to map over
    const count = itemCount(nodes.length);
    const timing: Array<number | undefined> = [];
    if (mode === 'reverse') {
      const { stagger } = params;
      const totalStagger = (stagger || 0) * (nodes.length - 1);
      for (let i = 0; i < count; i++) {
        timing.push(totalStagger - (stagger || 0) * i + offset);
      }
    } else if (mode === 'async') {
      for (let i = 0; i < count; i++) {
        timing.push(offset);
      }
    } else if (mode === 'sequence' || mode === 'delayed') {
      let { stagger } = params;
      if (!stagger) {
        const duration = params.duration;
        stagger =
          ((typeof duration === 'number' && duration) || 1000) /
          // A single node has no gaps: 0 would give `Infinity * 0`, `NaN`
          (nodes.length - 1 || 1);
      }
      for (let i = 0; i < count; i++) {
        timing.push(stagger * i + offset);
      }
    } else if (mode === 'oneByOne') {
      const duration = params.duration;
      const value = typeof duration === 'number' ? duration : undefined;
      for (let i = 0; i < count; i++) {
        timing.push(value);
      }
    } else {
      const { stagger } = params;
      for (let i = 0; i < count; i++) {
        timing.push((stagger || 0) * i + offset);
      }
      if (mode === 'shuffle') {
        shuffle(timing);
      }
    }
    return timing;
  }

  /**
   * Creates one tween per node, from start values to target values.
   *
   * @param nodes - CSS selector, list of DOM elements or list of plain objects
   * @param from - Start values, or a factory `(index, total) => values`
   * @param to - Target values, or a factory `(index, total) => values`
   * @param params - Options of the tweens, or a factory
   * `(index, total) => params`
   * @returns This timeline, started at time `0`
   * @example
   * ```ts
   * tl.fromTo(nodes, { x: 0 }, { x: 200 }, { duration: 1000, stagger: 200 });
   * ```
   */
  fromTo(
    nodes: SelectorInput,
    from: object | TimelineValuesFactory | null,
    to: object | TimelineValuesFactory | null,
    params?: TimelineParams | TimelineParamsFactory
  ): this {
    const list = Selector(nodes, true, true);
    if (list && list.length) {
      if (this._defaultParams) {
        params = params
          ? { ...this._defaultParams, ...params }
          : this._defaultParams;
      }
      // A params factory carries no shared options of its own
      const shared: TimelineParams =
        typeof params === 'function' || !params ? {} : params;
      const position = shared.label;
      const offset =
        typeof position === 'number'
          ? position
          : this.position.parseLabel(
              typeof position !== 'undefined' ? position : 'afterLast',
              null
            );
      const mode = this.getTiming(shared.mode, list, shared, offset);
      for (let i = 0, len = list.length; i < len; i++) {
        const node = list[i];
        this.add(
          Tween.fromTo(
            node,
            typeof from === 'function'
              ? from(i, list.length)
              : typeof from === 'object' && !!from
                ? { ...from }
                : null,
            typeof to === 'function' ? to(i, list.length) : to,
            typeof params === 'function' ? params(i, list.length) : shared
          ),
          mode[i]
        );
      }
    }
    return this.start(0);
  }

  /**
   * Creates one tween per node from start values only.
   *
   * @param nodes - CSS selector, list of DOM elements or list of plain objects
   * @param from - Start values, or a factory `(index, total) => values`
   * @param params - Options of the tweens, or a factory
   * `(index, total) => params`
   * @returns This timeline, started at time `0`
   * @example
   * ```ts
   * tl.from(nodes, { x: 200 }, { duration: 1000, stagger: 200 });
   * ```
   */
  from(
    nodes: SelectorInput,
    from: object | TimelineValuesFactory | null,
    params?: TimelineParams | TimelineParamsFactory
  ): this {
    return this.fromTo(nodes, from, null, params);
  }

  /**
   * Creates one tween per node from target values only.
   *
   * @remarks
   * Unlike {@link Tween.to} this does not set values of the timeline itself:
   * `Timeline` extends `Tween` for historical reasons and reuses the name
   * with a different contract. The parameter types are widened only as far
   * as that inheritance requires; a number (the duration of `Tween.to`) is
   * treated as "no target values". A native port should model the two as
   * separate operations.
   *
   * @param nodes - CSS selector, list of DOM elements or list of plain objects
   * @param to - Target values, or a factory `(index, total) => values`
   * @param params - Options of the tweens, or a factory
   * `(index, total) => params`
   * @returns This timeline, started at time `0`
   * @example
   * ```ts
   * tl.to(nodes, { x: 200 }, { duration: 1000, stagger: 200 });
   * ```
   */
  override to(
    nodes: SelectorInput,
    to?: object | TimelineValuesFactory | number | null,
    params?: TimelineParams | TimelineParamsFactory
  ): this {
    return this.fromTo(
      nodes,
      null,
      typeof to === 'number' || to === undefined ? null : to,
      params
    );
  }

  /**
   * Adds a label: a named position tweens can be placed at.
   *
   * @param name - Label name
   * @param offset - Position in milliseconds, or relative to an existing
   * label, e.g. `"+=200"`
   * @returns This timeline
   * @example
   * ```ts
   * tl.addLabel('label1', 200);
   * ```
   */
  addLabel(name: string, offset?: LabelOffset): this {
    this.position.addLabel(name, offset);
    return this;
  }

  /**
   * Calls `fn` for every tween and refreshes the duration of the timeline.
   *
   * @param fn - Callback receiving the tween and its index
   * @returns This timeline
   */
  map(fn: (tween: AnyTween, index: number) => unknown): this {
    for (let i = 0, len = this._tweens.length; i < len; i++) {
      // `i < len` guarantees the slot is filled
      const _tween = this._tweens[i]!;
      fn(_tween, i);
      this._duration = longest(
        this._duration,
        _tween._duration + _tween._startTime
      );
    }
    return this;
  }

  /**
   * Adds a tween to the timeline.
   *
   * @param tween - Tween instance, a plain `{ from, to, ...options }` config,
   * or a list of those
   * @param position - Label name, relative label (`"label+=200"`) or absolute
   * time in milliseconds; after the last tween when omitted
   * @returns This timeline
   * @example
   * ```ts
   * tl.add(new Tween(node, { x: 0 }).to({ x: 200 }, 200));
   * ```
   */
  add(
    tween: AnyTween | TimelineTweenConfig | Array<AnyTween | TimelineTweenConfig>,
    position?: string | number
  ): this {
    if (Array.isArray(tween)) {
      tween.map((_tween) => {
        this.add(_tween, position);
      });
      return this;
    }
    const item: AnyTween =
      tween instanceof Tween ? tween : new Tween(tween.from).to(tween.to, tween);

    const { _defaultParams, _duration } = this;

    if (_defaultParams) {
      // Default params are dispatched reflectively: each key names a method
      // of the tween and the value is its argument.
      const methods = item as unknown as Record<string, unknown>;
      for (const method in _defaultParams) {
        const fn = methods[method];
        // Keys such as `constructor` or `__defineGetter__` (from JSON) name no
        // option, and calling what `Object.prototype` or a class has there throws
        if (
          typeof fn === 'function' &&
          method !== 'constructor' &&
          fn !== (Object.prototype as unknown as Record<string, unknown>)[method]
        ) {
          fn.call(item, _defaultParams[method]);
        }
      }
    }

    const offset =
      typeof position === 'number'
        ? position
        : this.position.parseLabel(
            typeof position !== 'undefined' ? position : 'afterLast',
            null
          );
    item._startTime = Math.max(this._floor(), item._delayTime, offset);
    item._delayTime = offset;
    item._isPlaying = true;
    this._duration = longest(
      _duration,
      Math.max(item._startTime + item._delayTime, item._duration)
    );
    this._tweens.push(item);
    this.position.setLabel('afterLast', this._duration);
    return this;
  }

  /**
   * Restarts the timeline. Fires the `restart` event.
   *
   * @returns This timeline
   */
  override restart(): this {
    this._startTime += now();

    add(this);

    return this.emit(EVENT_RESTART);
  }

  /**
   * Sets the easing of every tween in the timeline.
   *
   * @param easing - Easing function, or a map of easing functions per property
   * @returns This timeline
   */
  override easing(easing: EasingInput): this {
    return this.map((tween) => tween.easing(easing));
  }

  /**
   * Sets the interpolation of every tween in the timeline.
   *
   * @param interpolation - Interpolation function
   * @returns This timeline
   */
  override interpolation(interpolation: InterpolationFunction): this {
    return this.map((tween) => tween.interpolation(interpolation));
  }

  /**
   * Advances the timeline and every tween in it to `time`.
   *
   * @param time - Current time in milliseconds
   * @defaultValue `now()`
   * @returns `true` while the timeline has more frames to render, `false` once
   * it finished
   */
  override update(time?: number): boolean {
    const {
      _tweens,
      _duration,
      _reverseDelayTime,
      _startTime,
      _reversed,
      _yoyo,
      _repeat,
      _isFinite,
      _isPlaying,
      _prevTime,
      _onStartCallbackFired
    } = this;

    let elapsed: number;

    time = time !== undefined ? time : now();

    const delta = time - (_prevTime ?? 0);
    this._prevTime = time;
    if (delta > TOO_LONG_FRAME_MS && isRunning() && isLagSmoothing()) {
      time -= delta - FRAME_MS;
    }

    if (!_isPlaying || time < _startTime) {
      return true;
    }

    elapsed = (time - _startTime) / _duration;
    elapsed = elapsed > 1 ? 1 : elapsed;
    elapsed = _reversed ? 1 - elapsed : elapsed;

    this.elapsed = elapsed;

    if (!_onStartCallbackFired) {
      this.emit(EVENT_START);
      this._onStartCallbackFired = true;
    }

    const timing = time - _startTime;
    const _timing =
      _reversed && !this._rewound ? _duration - timing : timing;

    let i = 0;
    while (i < _tweens.length) {
      // `i < _tweens.length` guarantees the slot is filled
      const tween = _tweens[i]!;
      if (
        (!tween._isPlaying || _timing < tween._startTime) &&
        isIdleUpdate(tween.update, tween)
      ) {
        // Exactly what the skipped `update(_timing)` would have done: it
        // records the time and returns before reading anything else. Lag
        // smoothing only lowers the time, so it cannot make the tween due.
        tween._prevTime = _timing;
      } else {
        tween.update(_timing);
      }
      i++;
    }

    this.emit(EVENT_UPDATE, elapsed, timing);

    if (elapsed === 1 || (_reversed && elapsed === 0)) {
      if (_repeat) {
        if (_isFinite) {
          this._repeat--;
        }

        this.emit(_reversed ? EVENT_REVERSE : EVENT_REPEAT);

        if (_yoyo) {
          this._reversed = !_reversed;
          this.timingOrder((timing) => timing.reverse());
        }

        if (_reversed && _reverseDelayTime) {
          this._startTime = time + _reverseDelayTime;
        } else {
          this._startTime = time;
        }

        this._rewound = true;
        i = 0;
        while (i < _tweens.length) {
          const tween = _tweens[i]!;
          // Time 0 of this cycle, not `time`: tweens are fed the time of the
          // timeline, not the global one. The rewind also lists the tween in
          // the global loop, which must not drive it a second time.
          tween.reassignValues(0);
          remove(tween);
          i++;
        }
        // The first frame of the cycle, as the global loop used to draw it
        // right after the rewind: matters for tweens due at time 0
        for (let k = 0; k < _tweens.length; k++) {
          _tweens[k]!.update(0);
        }

        return true;
      } else {
        this.emit(EVENT_COMPLETE);
        this._repeat = this._r;

        remove(this);
        this._isPlaying = false;

        // After a repeat, tweens that outlast the timeline (see `add` for how
        // its duration is computed) still finish, on the global clock
        if (this._rewound) {
          for (let k = 0; k < _tweens.length; k++) {
            const tween = _tweens[k]!;
            if (tween._isPlaying) {
              tween._startTime += this._startTime;
              tween._prevTime = time;
              add(tween);
            }
          }
        }

        return false;
      }
    }

    return true;
  }

  /**
   * Jumps to a progress.
   *
   * @param value - Progress within `0..1`
   * @returns `true` while the timeline has more frames to render
   */
  progress(value: number): boolean;
  /**
   * Reads the progress of the last update.
   *
   * @returns Progress within `0..1`
   */
  progress(): number;
  progress(value?: number): boolean | number {
    return value !== undefined
      ? this.update(value * this._duration)
      : this.elapsed;
  }
}
/** Signature of `Tween#update` and `Timeline#update`. */
type UpdateMethod = (
  time?: number,
  preserve?: boolean,
  forceTime?: boolean
) => boolean;

/** `Tween#update` as the library defines it, before any patching. */
const tweenUpdate: UpdateMethod = Tween.prototype.update;
/** `Timeline#update` as the library defines it, before any patching. */
const timelineUpdate: UpdateMethod = Timeline.prototype.update;

/**
 * Tells whether `update` is one of the library's own update methods, for
 * which a tween that is not playing, or not due yet, only records the time.
 *
 * `Tween#update` takes that early exit only for a non-zero duration (a zero
 * duration renders the final frame at once); `Timeline#update` always does.
 *
 * @param update - The `update` method found on `tween`
 * @param tween - Tween of the timeline
 * @returns `true` when the early exit of `update` can be reproduced inline
 */
function isIdleUpdate(update: UpdateMethod, tween: AnyTween): boolean {
  return update === tweenUpdate
    ? !!tween._duration
    : update === timelineUpdate;
}

export default Timeline;
