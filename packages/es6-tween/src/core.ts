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
  /**
   * `update` works from `start`, `end`, `value` and `elapsed` alone and never
   * looks at `currentValue`.
   *
   * The core then leaves out the interpolation of strings, lists and nested
   * objects where nobody needs the result: `object[property]`, and with it
   * `currentValue`, keeps its last value until the last frame. Every frame is
   * still interpolated while the tween has a listener for any event, or is
   * drawn by a renderer.
   *
   * @defaultValue `false`
   */
  ignoresValue?: boolean;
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
  const hrtime = process?.hrtime;
  if (
    // In a page `process` may be an element with that id, and `hrtime` a field
    // in it. Some elements are callable in old browsers, hence `nodeType`.
    typeof hrtime === 'function' &&
    !('nodeType' in hrtime) &&
    (!process?.versions || process.versions.electron === undefined)
  ) {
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

/**
 * Every ticker driven by {@link update}, in insertion order. Until
 * {@link _shared} is set, a removed ticker leaves a {@link HOLE} behind, so
 * that removing does not move everything after it.
 */
const _tweens: Ticker[] = [];
/** Stands in {@link _tweens} for a removed ticker. Never visible outside. */
const HOLE: Ticker = { update: () => undefined };
/** Number of {@link HOLE}s in {@link _tweens}. */
let _holes = 0;
/**
 * {@link getAll} has handed the live list out. Its holder may change it at any
 * time without the scheduler noticing, so from then on the list itself is the
 * only truth: it has no {@link HOLE}s and no index.
 */
let _shared = false;
/**
 * Number of slots from which {@link _slots} is kept. Scanning a shorter list
 * costs no more than maintaining the index.
 */
const INDEX_MIN = 1024;
/** {@link _slots} is in use. */
let _indexed = false;
/**
 * While {@link _indexed}: slot of every listed ticker that does not keep it
 * itself, see {@link Listed}. Empty otherwise.
 */
const _slots: Map<Ticker, number> = new Map();

/**
 * A ticker that remembers its slot in {@link _tweens}, as every tween does.
 * It is found without a search, however long the list is.
 */
interface Listed extends Ticker {
  /** Slot, {@link UNLISTED} or {@link AMBIGUOUS}; wrong once `_shared` is set */
  _listIndex?: number;
}

/** {@link Listed._listIndex} of a ticker that is in no list. */
const UNLISTED = -1;
/**
 * {@link Listed._listIndex} of a ticker that was given to a second copy of
 * this library while the first one still had it. Both have to search from then
 * on, as one number cannot be the slot in two lists.
 */
const AMBIGUOUS = -2;

/**
 * Tells whether a ticker keeps its slot itself.
 *
 * @param ticker - Ticker; anything, if the caller of `add` was careless
 * @returns `true` when {@link Listed._listIndex} is in use
 */
const _keepsIndex = (ticker: Listed | undefined): ticker is Listed =>
  typeof ticker?._listIndex === 'number';

/**
 * Notes the slot of a ticker, in the ticker or in {@link _slots}.
 *
 * @param ticker - Ticker in {@link _tweens}
 * @param slot - Its slot
 */
const _note = (ticker: Listed, slot: number): void => {
  if (_keepsIndex(ticker)) {
    if (ticker._listIndex !== AMBIGUOUS) {
      ticker._listIndex = slot;
    }
  } else if (_indexed) {
    _slots.set(ticker, slot);
  }
};
/**
 * The list may hold something without an `update` method. Such an entry is
 * passed over, so that it cannot stop the tweens behind it. Looking at every
 * entry costs time in every frame, hence only from the first one on. Always
 * set together with {@link _shared}: a holder of the list can put in anything.
 */
let _unchecked = false;
/** Changes whenever the scheduler adds or removes a ticker. */
let _changes = 0;

/** Where a running {@link update} is in the list. */
interface Frame {
  /** Slot to look at next */
  next: number;
  /** Slot after the last ticker that was listed when the frame began */
  end: number;
  /** Number of tickers before `end` */
  count: number;
  /** Tickers removed before `next` since the running ticker was called */
  gone: number;
  /** Tickers added minus tickers removed since the running ticker was called */
  net: number;
  /** Number of tickers of the first group, as of the last change */
  first: number;
  /** Number of listed tickers, as of the last change */
  live: number;
  /** Length of the list, as of the last change */
  length: number;
  /** Number of tickers at the end of the list that wait for the next frame */
  waiting: number;
  /** Number of holes before `next`, as of the last change */
  holes: number;
  /** The update that called the ticker that called this update */
  outer: Frame | undefined;
}

/** The innermost running {@link update}. */
let _frame: Frame | undefined;

/**
 * Creates the state of an {@link update}.
 *
 * @param outer - The update that called the ticker that called this update
 * @returns The state, to be filled in
 */
const _newFrame = (outer: Frame | undefined): Frame => ({
  next: 0,
  end: 0,
  count: 0,
  gone: 0,
  net: 0,
  first: 0,
  live: 0,
  length: 0,
  waiting: 0,
  holes: 0,
  outer
});

/** Reused for every {@link update} that is not called by a ticker. */
const _outermost: Frame = _newFrame(undefined);
/** The frame loop is scheduled. */
let isStarted = false;
/** Schedule the frame loop automatically, see {@link autoPlay}. */
let _autoPlay = false;
/** Callbacks invoked when a tick is needed but the loop is not automatic. */
const _onRequestTick: Array<() => unknown> = [];
/** {@link _requestTick} is running the callbacks. */
let _requesting = false;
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
 * Register a callback once: it stays registered. Callbacks registered by
 * another callback already run in the same update; registering one that is in
 * the list has no effect there.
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
  // A callback that asks for the next tick every time, as is usual with
  // `requestAnimationFrame`, would otherwise make this update endless.
  if (!_requesting || !_onRequestTick.includes(fn)) {
    _onRequestTick.push(fn);
  }
};

/** Invokes every callback registered with {@link onRequestTick}. */
const _requestTick = (): void => {
  // Indexed rather than `for...of`: no iterator, and callbacks registered
  // meanwhile are still reached because the length is read on every step.
  const callbacks = _onRequestTick;
  // A callback may call `update` itself
  const outer = _requesting;
  _requesting = true;
  try {
    for (let i = 0; i < callbacks.length; i++) {
      // `i < callbacks.length` guarantees the slot is filled
      const fn = callbacks[i]!;
      fn();
    }
  } finally {
    _requesting = outer;
  }
};

/**
 * Counts the tickers before a slot.
 *
 * @param slot - Slot to stop at
 * @returns Number of slots before it that are not a {@link HOLE}
 */
const _countBefore = (slot: number): number => {
  let count = 0;
  for (let i = 0; i < slot; i++) {
    if (_tweens[i] !== HOLE) {
      count++;
    }
  }
  return count;
};

/** Moves the tickers over the {@link HOLE}s, keeping their order. */
const _compact = (): void => {
  for (let frame = _frame; frame; frame = frame.outer) {
    frame.next = _countBefore(frame.next);
    frame.end = _countBefore(frame.end);
  }
  let to = 0;
  for (let from = 0; from < _tweens.length; from++) {
    // `from < _tweens.length` guarantees the slot is filled
    const tween = _tweens[from]!;
    if (tween !== HOLE) {
      if (from !== to) {
        _tweens[to] = tween;
        _note(tween, to);
      }
      to++;
    }
  }
  _tweens.length = to;
  _holes = 0;
  // Well below INDEX_MIN, so a list around that length does not flip-flop
  if (_indexed && to < INDEX_MIN / 2) {
    _slots.clear();
    _indexed = false;
  }
};

/**
 * Finds a ticker in the list.
 *
 * @param tween - Ticker to look for
 * @returns Its slot in {@link _tweens}, `-1` when it is not listed
 */
const _slotOf = (tween: Listed): number => {
  if (!_shared && _keepsIndex(tween)) {
    const index = tween._listIndex;
    if (index === UNLISTED) {
      return -1;
    }
    // Otherwise the slot is one in the list of another copy of this library
    return index !== undefined && _tweens[index] === tween
      ? index
      : _tweens.indexOf(tween);
  }
  if (!_indexed) {
    return _tweens.indexOf(tween);
  }
  const slot = _slots.get(tween);
  // The comparison matters for NaN only: a Map finds it, `indexOf` never does
  return slot !== undefined && _tweens[slot] === tween ? slot : -1;
};

/**
 * Takes a ticker out of the list, if it is there, and tells every running
 * update.
 *
 * @param tween - Ticker to take out
 */
const _drop = (tween: Listed): void => {
  const slot = _slotOf(tween);
  if (slot === -1) {
    return;
  }
  // Number of places by which the tickers after it move
  let shift = 0;
  if (_shared) {
    _tweens.splice(slot, 1);
    shift = 1;
  } else {
    _tweens[slot] = HOLE;
    _holes++;
    if (_keepsIndex(tween)) {
      if (tween._listIndex !== AMBIGUOUS) {
        tween._listIndex = UNLISTED;
      }
    } else if (_indexed) {
      _slots.delete(tween);
    }
  }
  _changes++;
  for (let frame = _frame; frame; frame = frame.outer) {
    frame.net--;
    if (slot < frame.next) {
      frame.gone++;
      frame.next -= shift;
    }
    if (slot < frame.end) {
      frame.count--;
      frame.end -= shift;
    }
  }
  // As many removals paid for this as there are tickers to move
  if (_holes > _tweens.length - _holes) {
    _compact();
  }
};

/**
 * Appends a ticker that is not in the list.
 *
 * @param tween - Ticker to append
 * @returns New number of listed tickers
 */
const _append = (tween: Listed): number => {
  if (typeof (tween as Ticker | undefined)?.update !== 'function') {
    _unchecked = true;
  }
  const length = _tweens.push(tween);
  if (_shared) {
    // Slots are of no use
  } else if (_keepsIndex(tween)) {
    // It is not in this list, so a slot can only be one in another list
    tween._listIndex =
      tween._listIndex === UNLISTED ? length - 1 : AMBIGUOUS;
  } else if (_indexed) {
    _slots.set(tween, length - 1);
  } else if (length >= INDEX_MIN) {
    _indexed = true;
    for (let i = 0; i < length; i++) {
      // `i < length` guarantees the slot is filled
      const listed = _tweens[i]!;
      if (listed !== HOLE && !_keepsIndex(listed)) {
        _slots.set(listed, i);
      }
    }
  }
  _changes++;
  for (let frame = _frame; frame; frame = frame.outer) {
    frame.net++;
  }
  return length - _holes;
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
  _drop(tween);
  _append(tween);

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
const onTick = (fn: (time: number, preserve?: boolean) => unknown): number =>
  _append({ update: fn });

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
 * From the first call on the scheduler has to expect changes to the list from
 * outside and stops using its index: starting and stopping thousands of tweens
 * is slower then. Prefer {@link has} to look a tween up.
 *
 * @returns Every ticker in the list; do not mutate it
 * @example
 * ```ts
 * import { getAll } from 'es6-tween';
 *
 * console.log(getAll().length);
 * ```
 */
const getAll = (): Ticker[] => {
  if (!_shared) {
    _shared = _unchecked = true;
    _slots.clear();
    _indexed = false;
    _compact();
    _changes++;
  }
  return _tweens;
};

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
  for (let frame = _frame; frame; frame = frame.outer) {
    frame.gone += _countBefore(frame.next);
    frame.net -= _tweens.length - _holes;
    frame.next = frame.end = frame.count = 0;
  }
  if (!_shared) {
    for (let i = 0; i < _tweens.length; i++) {
      const tween: Listed | undefined = _tweens[i];
      if (_keepsIndex(tween) && tween._listIndex !== AMBIGUOUS) {
        tween._listIndex = UNLISTED;
      }
    }
  }
  _tweens.length = 0;
  _holes = 0;
  if (_indexed) {
    _slots.clear();
    _indexed = false;
  }
  _changes++;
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
const get = <T extends Ticker>(tween: T): T | null => {
  if (!_shared) {
    return _slotOf(tween) === -1 ? null : tween;
  }
  // Not `indexOf`: the holder of the list may have left gaps in it
  for (let i = 0; i < _tweens.length; i++) {
    if (tween === _tweens[i]) {
      return tween;
    }
  }
  return null;
};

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
  _drop(tween);
  if (_tweens.length === 0) {
    cancelAnimationFrame(_tick);
    isStarted = false;
  }
};

/**
 * Works out where a running {@link update} goes on after its ticker changed
 * the list.
 *
 * @param frame - Position in the list; `next` is moved if need be
 * @param slot - Slot after the running ticker, when it was called
 * @param holes - Number of holes before `slot`, at the same time
 * @returns Slot to stop at, if there are no more holes before it
 */
const _settle = (frame: Frame, slot: number, holes: number): number => {
  const before = frame.live;
  // Place of the running ticker, counted like the loop always did: a place
  // given up by one ticker and taken by another is used up.
  let place = slot - holes - 1 + frame.waiting;
  const isFirst = slot - holes <= frame.first;
  const live = _tweens.length - _holes;
  if (live >= before) {
    place++;
  }

  // Tickers left before `frame.next`
  let done = slot - holes - frame.gone;
  const unseen = live - before - frame.net;
  if (unseen < 0 && done > 0) {
    // Someone shortened the list from `getAll`. Where is unknown; most
    // likely the running ticker took itself out: keep the same index.
    done--;
    frame.next--;
    frame.count += unseen;
    frame.end += unseen;
  }
  frame.gone = frame.net = 0;

  frame.first = frame.count;
  frame.live = live;
  frame.length = _tweens.length;
  frame.waiting =
    done < frame.first || (isFirst && place < live)
      ? 0
      : Math.max(0, place - done);
  frame.holes = frame.next - done;
  return live - frame.waiting + frame.holes;
};

/**
 * The loop of {@link update}.
 *
 * Every ticker that is listed when the frame begins is updated once, in order,
 * unless it is removed before its turn. Tickers added meanwhile follow in the
 * same frame. There has to be a limit to that, or two finished tweens that
 * start each other would never let the frame end: when a ticker of the second
 * group makes room for another one, the last one in the list waits for the next
 * frame. So does the only one left when the first group ends.
 *
 * This is one loop for short and long lists on purpose. With a loop of its own
 * for long lists, that loop was never optimised well by Bun. What is needed
 * only after a change is in {@link _settle}, to keep this short.
 *
 * @param frame - Position in the list, kept up to date by {@link _drop}
 * @param time - Current time in milliseconds
 * @param preserve - Keep finished tweens in the list
 */
const _run = (
  frame: Frame,
  time: number,
  preserve: boolean | undefined
): void => {
  const tweens = _tweens;
  let changes = _changes;
  // Changes only together with `_changes`
  let unchecked = _unchecked;
  // Same as `frame.next` while the loop itself is running
  let slot = 0;
  // Slot to stop at, if there are no more holes before it
  let stop = frame.live;
  // Number of holes before `slot`
  let holes = 0;
  while (slot < stop) {
    // As many tickers as there are slots up to `stop` are left, so this is filled
    const tween = tweens[slot++]!;
    if (tween === HOLE) {
      holes++;
      stop++;
      continue;
    }
    frame.next = slot;
    if (
      unchecked &&
      typeof (tween as Ticker | undefined)?.update !== 'function'
    ) {
      continue;
    }
    tween.update(time, preserve);

    if (
      changes !== _changes ||
      // Only the holder of the list can change it without the scheduler's help
      (unchecked && frame.length !== tweens.length)
    ) {
      stop = _settle(frame, slot, holes);
      slot = frame.next;
      holes = frame.holes;
      changes = _changes;
      unchecked = _unchecked;
    }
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
  } else if (_onRequestTick.length !== 0) {
    _requestTick();
  }

  const count = _tweens.length - _holes;
  if (count === 0) {
    emptyFrame++;
    return true;
  }

  const frame = _frame ? _newFrame(_frame) : _outermost;
  // Passing over a hole costs little, but in every frame. The frame visits
  // every ticker anyway, so moving them all now and then adds little to it.
  if (_holes > count >> 3 && !_frame) {
    _compact();
  }
  frame.next = frame.gone = frame.net = frame.waiting = 0;
  frame.end = frame.length = _tweens.length;
  frame.count = frame.first = frame.live = count;
  _frame = frame;
  try {
    _run(frame, time, preserve);
  } finally {
    _frame = frame.outer;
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
