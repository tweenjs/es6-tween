import {
  add,
  now,
  Plugins,
  remove,
  isRunning,
  isLagSmoothing,
  type PluginTween
} from './core.ts';
import Easing, { type EasingFunction, type EasingInput } from './Easing.ts';
import Interpolation, {
  type InterpolationFunction,
  type InterpolationInput
} from './Interpolation.ts';
import NodeCache, { cacheEntry, safeCopy } from './NodeCache.ts';
import Selector, { type SelectorInput, type TweenNode } from './selector.ts';
import {
  decompose,
  decomposeString,
  recompose,
  deepCopy,
  isUnsafeKey,
  restore,
  SET_NESTED,
  EVENT_UPDATE,
  EVENT_COMPLETE,
  EVENT_START,
  EVENT_REPEAT,
  EVENT_REVERSE,
  EVENT_PAUSE,
  EVENT_PLAY,
  EVENT_RESTART,
  EVENT_STOP,
  EVENT_SEEK,
  FRAME_MS,
  TOO_LONG_FRAME_MS,
  type TweenContainer,
  type TweenList,
  type TweenRecord,
  type TweenValue
} from './constants.ts';
import { readProperty, relative } from './tokens.ts';

/** Event name → listener argument tuple. */
export interface EventMap {
  [event: string]: unknown[];
}

/**
 * Events fired by a `Tween`.
 *
 * @typeParam T - Type of the tweened object
 */
export interface TweenEventMap<T> extends EventMap {
  /** First update after `start()` */
  start: [object: T];
  /** Every frame; `elapsed` is linear progress `0..1`, `time` is in ms */
  update: [object: T, elapsed: number, time: number];
  /** The tween reached its end and has no repeats left */
  complete: [object: T];
  /** A repeat cycle begins */
  repeat: [object: T];
  /** A yoyo cycle turns around */
  reverse: [object: T];
  pause: [object: T];
  play: [object: T];
  restart: [object: T];
  stop: [object: T];
  seek: [time: number, object: T];
}

/** Type-erased listener as stored and invoked by the event system. */
export type AnyListener = (
  arg1?: unknown,
  arg2?: unknown,
  arg3?: unknown
) => unknown;

/**
 * Either a fixed amount or a function deriving it from the current one.
 *
 * @typeParam V - Type of the amount
 */
export type Updater<V> = V | ((current: V) => V);

/**
 * Options object accepted as the second argument of `Tween#to`.
 *
 * Every key names a `Tween` method; the value is its argument, or an array
 * of arguments (`yoyo: [true, Easing.Quadratic.In]`). Unknown keys are
 * ignored.
 */
export interface TweenOptions {
  /** Duration in milliseconds */
  duration?: Updater<number>;
  /** Delay before the first cycle in milliseconds */
  delay?: Updater<number>;
  /** Number of extra cycles, `Infinity` to loop forever */
  repeat?: Updater<number>;
  /** Delay before each reversed cycle in milliseconds */
  reverseDelay?: Updater<number>;
  /** Alternate direction on every repeat */
  yoyo?:
    | Updater<boolean>
    | null
    | [state: Updater<boolean> | null, easingReverse?: EasingInput];
  easing?: EasingInput;
  interpolation?: InterpolationInput;
  reverse?: boolean;
  setMaxListener?: number;
  /** Used by `Tween.fromTo`: render the first frame immediately. */
  quickRender?: boolean;
  [option: string]: unknown;
}

/** A tween of any object and any event map. */
export type AnyTween = Tween<object, EventMap>;

/**
 * Whole-tween renderer, registered as `Tween.Renderer`. Applied to every
 * tween that is bound to a node.
 *
 * @typeParam S - State the renderer keeps on the tween instance
 */
export interface TweenRenderer<S extends object = object> {
  /**
   * Called once per tween on first render.
   *
   * @param object - Object being tweened
   * @param valuesStart - Prepared start values
   * @param valuesEnd - Prepared end values
   */
  init?(
    this: PluginTween<S>,
    object: TweenContainer | null | undefined,
    valuesStart: TweenContainer,
    valuesEnd: TweenContainer | null
  ): unknown;
  /**
   * Called on every frame after all properties have been interpolated.
   *
   * @param object - Object being tweened
   * @param elapsed - Linear progress within `0..1`
   */
  update?(
    this: PluginTween<S>,
    object: TweenContainer,
    elapsed: number
  ): unknown;
}

let _id = 0; // Unique ID
const defaultEasing: EasingFunction = Easing.Linear.None;

/**
 * Tweened objects are user-defined shapes. The engine walks them as generic
 * value containers; this is the single place where that view is taken.
 *
 * @param object - Object handed in by the user
 * @returns The same object, viewed as a value container
 */
const asContainer = (object: object): TweenContainer =>
  object as TweenContainer;

/**
 * Listeners are stored type-erased. `on` and `once` check a listener against
 * the event map, and `emit` hands it the arguments that map promises.
 *
 * @param listener - Listener of any signature
 * @returns The same listener, viewed as a type-erased one
 */
const erase = (listener: (...args: never) => unknown): AnyListener =>
  listener as AnyListener;

/**
 * Plain objects and arrays are both keyed property bags in JavaScript; the
 * engine reads and writes them uniformly through this view.
 *
 * @param container - Object or array of values
 * @returns The same container, viewed as a record
 */
const bag = (container: TweenContainer): TweenRecord =>
  container as TweenRecord;

/**
 * Drops the keys refused by `isUnsafeKey` from end values.
 *
 * @param values - End values; not changed
 * @returns `values` itself, or a copy when it has such a key
 */
const withoutUnsafeKeys = (values: TweenContainer): TweenContainer => {
  for (const key in values) {
    if (isUnsafeKey(key)) {
      return safeCopy(values);
    }
  }
  return values;
};

/**
 * Reads one argument of an array-valued option, as the former destructuring
 * `[arg1 = null, ...] = option` did: missing or `undefined` entries become
 * `null`. Indexed reads replace the array iterator protocol, so no iterator
 * object and no wrapper array are allocated per option.
 *
 * @param list - Arguments given for the option
 * @param index - Position of the argument
 * @returns The argument, or `null` when it is missing
 */
const optionArg = (list: unknown[], index: number): unknown => {
  const value = index < list.length ? list[index] : undefined;
  return value === undefined ? null : value;
};

/**
 * What every object inherits, as a lookup table: a name found in here is
 * neither an option nor an entry of an easing map.
 */
const inherited = Object.prototype as unknown as Record<string, unknown>;

/**
 * Tells whether a name found in an options object may name a method to call.
 * `constructor`, `__defineGetter__`, `toString`, ... are functions on every
 * object, but no options.
 *
 * @param name - Key of the options object
 * @returns `false` for the names every object inherits
 */
export const isOption = (name: string): boolean => {
  // The documented options need no lookup, which is most of the cost
  switch (name) {
    case 'duration':
    case 'delay':
    case 'repeat':
    case 'reverseDelay':
    case 'yoyo':
    case 'easing':
    case 'interpolation':
    case 'reverse':
    case 'setMaxListener':
    case 'on':
    case 'once':
    case 'chainedTweens':
      return true;
    default:
      return inherited[name] === undefined;
  }
};

/**
 * Picks the easing of one property from a per-property map.
 *
 * @param map - Easing map; options parsed from JSON can hold anything here
 * @param property - Property being animated
 * @returns The function the map holds for the property, else the linear
 * easing; never a method every object inherits, such as `toString`
 */
const easingOf = (map: EasingInput | null, property: string): EasingFunction => {
  const easing = map
    ? (map as unknown as Record<string, unknown>)[property]
    : undefined;
  if (
    typeof easing !== 'function' ||
    // `valueOf` is the shortest name of a method every object inherits; the
    // length spares most properties a second lookup in every frame
    (property.length >= 7 && easing === inherited[property])
  ) {
    return defaultEasing;
  }
  return easing as EasingFunction;
};

/** A plugin has been found: {@link hasPlugins} need not look again. */
let pluginsSeen = false;

/**
 * Tells whether any plugin is registered. Asking once saves asking for every
 * property.
 *
 * @returns `false` when no property can have a plugin
 */
const hasPlugins = (): boolean => {
  for (const _name in Plugins) {
    pluginsSeen = true;
    return true;
  }
  return false;
};

/** A node that is certainly a node: it carries a `nodeType`. */
interface DomNode extends TweenNode {
  nodeType: number;
}

/**
 * Hook that reads the current values of a node, used when a tween is created
 * without a start or an end object. Assign it to the instance or to
 * `Tween.prototype`.
 *
 * @param node - Node the tween is bound to
 * @param values - The values the tween already has (start or end)
 * @returns The missing counterpart of `values`
 */
export type InitialValuesHook = (
  node: TweenNode,
  values: TweenContainer | null | undefined
) => TweenContainer;

/**
 * Animates the properties of an object from their current values to target
 * values over time.
 *
 * Every setter returns the tween itself, so calls can be chained.
 *
 * @typeParam T - Type of the tweened object; listeners receive it
 * @typeParam E - Map of event names to listener arguments
 * @example
 * ```ts
 * import { Tween, Easing, autoPlay } from 'es6-tween';
 *
 * autoPlay(true);
 *
 * const coords = { x: 0, y: 0 };
 * const tween = new Tween(coords)
 *   .to({ x: 100, y: 100 }, 1000)
 *   .easing(Easing.Quadratic.InOut)
 *   .on('update', ({ x, y }) => {
 *     console.log(x, y);
 *   })
 *   .start();
 * ```
 * @example
 * ```ts
 * // Bound to a DOM node (needs a renderer such as es6tween-plugin-render)
 * const tween = new Tween(node, { width: '100px' })
 *   .to({ width: '300px' }, 2000)
 *   .start();
 * ```
 */
class Tween<
  T extends object = TweenRecord,
  E extends EventMap = TweenEventMap<T>
> {
  /** Renderer applied to every tween that is bound to a node. */
  static Renderer: TweenRenderer | undefined;

  // `declare`: the constructor assigns every field once, instead of creating
  // it as `undefined` first. The order of the assignments there is the order
  // in memory, what every frame reads comes first.

  /** Unique ID */
  declare id: number;
  /** Node the tween is bound to, if any */
  declare node: TweenNode | null | undefined;
  /**
   * Object being tweened. `undefined` for timelines and for node-bound tweens
   * whose start values are read from the node on first render.
   */
  declare object: T | null | undefined;
  /** See {@link InitialValuesHook} */
  declare InitialValues: InitialValuesHook | undefined;

  declare _valuesEnd: TweenContainer | null;
  declare _valuesStart: TweenContainer;
  /** `_valuesStart` and `_valuesEnd` have been prepared for interpolation */
  declare _valuesProcessed: boolean;

  declare _duration: number;
  declare _easingFunction: EasingInput;
  declare _easingReverse: EasingInput | null;
  declare _interpolationFunction: InterpolationInput;

  declare _startTime: number;
  declare _initTime: number;
  declare _delayTime: number;
  declare _reverseDelayTime: number | undefined;
  /** Repeats left */
  declare _repeat: number;
  /** Repeats requested */
  declare _r: number;
  declare _isPlaying: boolean;
  declare _yoyo: boolean;
  declare _reversed: boolean;

  declare _onStartCallbackFired: boolean;
  declare _rendered: boolean | undefined;
  /** The static renderer has been initialised for this tween */
  declare __render: boolean | undefined;
  declare _pausedTime: number | null;
  declare _isFinite: boolean;
  declare _maxListener: number;
  declare _chainedTweens: AnyTween[];
  declare _chainedTweensCount: number;
  declare _prevTime: number | null;
  /** Listener slots per event; a slot is `null` once its listener is removed */
  declare _listeners: Map<string, Array<AnyListener | null>>;
  /** Kept by the update loop: slot of this tween in the list, `-1` if none */
  declare _listIndex: number;

  /**
   * Creates a tween from start values, target values and options in one call.
   *
   * When `to` is omitted the first frame is rendered immediately
   * (`quickRender`), which is useful for CSS animations.
   *
   * @typeParam T - Type of the tweened object
   * @param node - DOM element, selector or plain object to tween
   * @param object - Start values
   * @param to - Target values
   * @param params - Options of the tween, see {@link TweenOptions}
   * @returns The new tween, not started yet
   * @example
   * ```ts
   * Tween.fromTo(node, { x: 0 }, { x: 200 }, { duration: 1000 }).start();
   * ```
   */
  static fromTo<T extends object = TweenRecord>(
    node: SelectorInput,
    object: T | null | undefined,
    to: object | null,
    params: TweenOptions = {}
  ): Tween<T> {
    params.quickRender = params.quickRender ? params.quickRender : !to;
    const tween = new Tween<T>(node, object).to(to, params);
    if (params.quickRender) {
      tween.render().update(tween._startTime);
      tween._rendered = false;
      tween._onStartCallbackFired = false;
    }
    return tween;
  }
  /**
   * Creates a tween from target values only; start values are taken from the
   * node.
   *
   * @typeParam T - Type of the tweened object
   * @param node - DOM element, selector or plain object to tween
   * @param to - Target values
   * @param params - Options of the tween, see {@link TweenOptions}
   * @returns The new tween, not started yet
   * @example
   * ```ts
   * Tween.to(node, { x: 200 }, { duration: 1000 }).start();
   * ```
   */
  static to<T extends object = TweenRecord>(
    node: SelectorInput,
    to: object | null,
    params?: TweenOptions
  ): Tween<T> {
    return Tween.fromTo<T>(node, null, to, params);
  }
  /**
   * Creates a tween from start values only; target values are taken from the
   * node.
   *
   * @typeParam T - Type of the tweened object
   * @param node - DOM element, selector or plain object to tween
   * @param from - Start values
   * @param params - Options of the tween, see {@link TweenOptions}
   * @returns The new tween, not started yet
   * @example
   * ```ts
   * Tween.from(node, { x: 200 }, { duration: 1000 }).start();
   * ```
   */
  static from<T extends object = TweenRecord>(
    node: SelectorInput,
    from: T | null | undefined,
    params?: TweenOptions
  ): Tween<T> {
    return Tween.fromTo<T>(node, from, null, params);
  }
  /**
   * Creates a tween without an object. Used as a base by `Timeline`.
   */
  constructor();
  /**
   * Creates a tween bound to a node.
   *
   * @param node - DOM element or CSS selector
   * @param object - Start values
   */
  constructor(node: string | DomNode, object?: T | null);
  /**
   * Creates a tween of a plain object.
   *
   * @param object - Object to tween; its properties are updated in place
   */
  constructor(object: T);
  /**
   * Creates either of the above, decided at run time by the shape of `node`.
   *
   * @param node - DOM element, CSS selector, list of nodes or plain object
   * @param object - Start values, when `node` is a node
   */
  constructor(node: SelectorInput, object?: T | null);
  constructor(node?: SelectorInput, object?: T | null) {
    this.id = _id++;
    // The first argument is told apart by shape: nodes have a `nodeType`,
    // lists of nodes have a `length`.
    const probe = node as { nodeType?: unknown; length?: unknown } | null;
    const isObject =
      !!node && typeof node === 'object' && !object && !probe?.nodeType;
    const isBound =
      !isObject &&
      !!node &&
      !!(probe?.nodeType || probe?.length || typeof node === 'string');
    let resolved: TweenNode | null | undefined;
    if (isObject) {
      object = node as T;
    } else if (isBound) {
      resolved = Selector(node);
      // Before `_startTime` is set: a tween that was not started has none
      // in common with the tween that animates the node already
      object = NodeCache(
        resolved,
        object && asContainer(object),
        this
      ) as T | null | undefined;
    }
    // Tweens that wait for their start read these four, and nothing else
    this._startTime = 0;
    this._duration = 1000;
    this._prevTime = null;
    this._isPlaying = false;
    this._listIndex = -1;

    this._reversed = false;
    this._onStartCallbackFired = false;
    this._easingFunction = defaultEasing;
    this._interpolationFunction = Interpolation.Linear;
    this._easingReverse = defaultEasing;
    this._delayTime = 0;
    this._yoyo = false;
    this._valuesStart = Array.isArray(object) ? [] : {};
    this._valuesEnd = null;
    this._isFinite = true;
    this._chainedTweensCount = 0;
    this._repeat = 0;
    this._listeners = new Map();
    this._maxListener = 15;

    this._valuesProcessed = false;
    this._initTime = 0;
    this._r = 0;
    this._pausedTime = null;
    this._chainedTweens = [];
    // Last, so that all tweens have the fields above at the same place
    if (isBound) {
      this.node = resolved;
    }
    if (isObject || isBound) {
      this.object = object as T | null | undefined;
    }
  }

  /**
   * Sets the maximum number of listeners per event.
   *
   * @param count - Number of listener slots per event
   * @defaultValue `15`
   * @returns This tween
   * @example
   * ```ts
   * tween.setMaxListener(30);
   * ```
   */
  setMaxListener(count: number = 15): this {
    this._maxListener = count;
    return this;
  }

  /**
   * Adds a listener for `event`.
   *
   * @typeParam K - Name of the event
   * @param event - Event name: `start`, `update`, `complete`, `repeat`,
   * `reverse`, `pause`, `play`, `restart`, `stop` or `seek`
   * @param callback - Listener; its arguments depend on the event, see
   * {@link TweenEventMap}
   * @returns This tween
   * @example
   * ```ts
   * tween.on('update', (object, elapsed) => {
   *   console.log(object.x, elapsed);
   * });
   * ```
   */
  on<K extends keyof E & string>(
    event: K,
    callback: (...args: E[K]) => unknown
  ): this;
  on(event: string, callback: AnyListener): this;
  on(event: string, callback: (...args: never) => unknown): this {
    // Options parsed from JSON get here with any value, and one that cannot be
    // called would throw in every frame, before the tweens behind it are updated
    if (typeof callback !== 'function') {
      return this;
    }
    const { _maxListener } = this;
    const slots = this._slots(event);
    for (let i = 0; i < _maxListener; i++) {
      if (!slots[i]) {
        slots[i] = erase(callback);
        break;
      }
    }
    return this;
  }

  /**
   * Adds a listener for `event` that removes itself after it fired once.
   *
   * @typeParam K - Name of the event
   * @param event - Event name, see {@link Tween.on}
   * @param callback - Listener; its arguments depend on the event
   * @returns This tween
   * @example
   * ```ts
   * tween.once('complete', () => console.log('done'));
   * ```
   */
  once<K extends keyof E & string>(
    event: K,
    callback: (...args: E[K]) => unknown
  ): this;
  once(event: string, callback: AnyListener): this;
  once(event: string, callback: (...args: never) => unknown): this {
    // As in `on`: a listener that cannot be called would throw when it fires
    if (typeof callback !== 'function') {
      return this;
    }
    const { _maxListener } = this;
    const slots = this._slots(event);
    const listener = erase(callback);
    let fired = false;
    for (let i = 0; i < _maxListener; i++) {
      if (!slots[i]) {
        slots[i] = (arg1?: unknown, arg2?: unknown, arg3?: unknown): void => {
          // The listener may emit its own event
          if (fired) {
            return;
          }
          fired = true;
          // The slot stays taken during the call, so that a listener added
          // meanwhile goes behind this one and still fires in this round.
          try {
            listener.call(this, arg1, arg2, arg3);
          } finally {
            slots[i] = null;
          }
        };
        break;
      }
    }
    return this;
  }

  /**
   * Removes a listener of `event`.
   *
   * @typeParam K - Name of the event
   * @param event - Event name, see {@link Tween.on}
   * @param callback - The listener that was passed to {@link Tween.on}
   * @returns This tween
   * @example
   * ```ts
   * tween.off('update', onUpdate);
   * ```
   */
  off<K extends keyof E & string>(
    event: K,
    callback: (...args: E[K]) => unknown
  ): this;
  off(event: string, callback: AnyListener): this;
  off(event: string, callback: (...args: never) => unknown): this {
    const { _maxListener } = this;
    const slots = this._listeners.get(event);
    if (!slots) {
      return this;
    }
    // There is nothing to remove past the end of the list
    for (let i = 0; i < _maxListener && i < slots.length; i++) {
      if (slots[i] === callback) {
        slots[i] = null;
      }
    }
    return this;
  }

  /**
   * Fires `event`: every listener is called with the given arguments.
   *
   * @param event - Event name
   * @param arg1 - First listener argument
   * @param arg2 - Second listener argument
   * @param arg3 - Third listener argument
   * @returns This tween
   * @example
   * ```ts
   * tween.emit('custom', 42);
   * ```
   */
  emit(event: string, arg1?: unknown, arg2?: unknown, arg3?: unknown): this {
    const { _maxListener, _listeners } = this;
    // Most tweens have no listeners at all
    if (_listeners.size === 0) {
      return this;
    }
    const slots = _listeners.get(event);

    // Legacy behaviour: nothing fires once the first slot is empty
    if (!slots || !slots[0]) {
      return this;
    }
    // The slots past the end of the list are empty: stop there. The length is
    // read on every step, so listeners added while emitting still fire.
    for (let i = 0; i < _maxListener && i < slots.length; i++) {
      const listener = slots[i];
      if (listener) {
        listener.call(this, arg1, arg2, arg3);
      }
    }
    return this;
  }

  /**
   * Listener slots of `event`, created on demand.
   *
   * @param event - Event name
   * @returns The slots; a slot is `null` once its listener is removed
   * @internal
   */
  _slots(event: string): Array<AnyListener | null> {
    let slots = this._listeners.get(event);
    if (!slots) {
      slots = [];
      this._listeners.set(event, slots);
    }
    return slots;
  }

  /**
   * Tells whether the tween is in progress.
   *
   * @returns `true` while the tween is playing
   * @example
   * ```ts
   * if (tween.isPlaying()) tween.pause();
   * ```
   */
  isPlaying(): boolean {
    return this._isPlaying;
  }

  /**
   * Tells whether the tween has rendered its first frame.
   *
   * @returns `true` once the `start` event has fired
   * @example
   * ```ts
   * tween.isStarted();
   * ```
   */
  isStarted(): boolean {
    return this._onStartCallbackFired;
  }

  /**
   * Reverses the direction of the tween.
   *
   * @param state - Direction to set; toggles the current one when omitted
   * @returns This tween
   * @example
   * ```ts
   * tween.reverse();
   * ```
   */
  reverse(state?: boolean): this {
    const { _reversed } = this;

    this._reversed = state !== undefined ? state : !_reversed;

    return this;
  }

  /**
   * Tells whether the tween runs in reverse direction.
   *
   * @returns `true` when the tween is reversed
   * @example
   * ```ts
   * tween.reversed();
   * ```
   */
  reversed(): boolean {
    return this._reversed;
  }

  /**
   * Pauses the tween. Fires the `pause` event.
   *
   * @returns This tween
   * @example
   * ```ts
   * tween.pause();
   * ```
   */
  pause(): this {
    if (!this._isPlaying) {
      return this;
    }

    this._isPlaying = false;

    remove(this);
    this._pausedTime = now();

    return this.emit(EVENT_PAUSE, this.object);
  }

  /**
   * Resumes a paused tween. Fires the `play` event.
   *
   * @returns This tween
   * @example
   * ```ts
   * tween.play();
   * ```
   */
  play(): this {
    if (this._isPlaying) {
      return this;
    }

    this._isPlaying = true;

    this._startTime += now() - (this._pausedTime ?? 0);
    this._initTime = this._startTime;
    add(this);
    this._pausedTime = now();

    return this.emit(EVENT_PLAY, this.object);
  }

  /**
   * Restarts the tween from its start values. Fires the `restart` event.
   *
   * @param _noDelay - Reserved; has no effect
   * @returns This tween
   * @example
   * ```ts
   * tween.restart();
   * ```
   */
  restart(_noDelay?: boolean): this {
    this._repeat = this._r;
    this.reassignValues();

    add(this);

    return this.emit(EVENT_RESTART, this.object);
  }

  /**
   * Moves the tween to `time`. Fires the `seek` event.
   *
   * @param time - Time in milliseconds, relative to the start of the tween
   * @param keepPlaying - Keep playing after the seek; pauses when `false`
   * @returns This tween
   * @deprecated Does not work as expected
   * @example
   * ```ts
   * tween.seek(500);
   * ```
   */
  seek(time: number, keepPlaying?: boolean): this {
    const { _duration, _initTime, _startTime, _reversed } = this;

    const updateTime = _initTime + time;
    this._isPlaying = true;

    if (updateTime < _startTime && _startTime >= _initTime) {
      this._startTime -= _duration;
      this._reversed = !_reversed;
    }

    this.update(time, false);

    this.emit(EVENT_SEEK, time, this.object);

    return keepPlaying ? this : this.pause();
  }

  /**
   * Sets the duration of the tween.
   *
   * @param amount - Duration in milliseconds, or a function deriving it from
   * the current duration
   * @returns This tween
   * @deprecated Pass the duration to {@link Tween.to} instead
   * @example
   * ```ts
   * tween.duration(2000);
   * ```
   */
  duration(amount: Updater<number>): this {
    this._duration =
      typeof amount === 'function' ? amount(this._duration) : amount;

    return this;
  }

  /**
   * Sets the target values and the duration.
   *
   * Target values can be numbers, strings with numbers inside (`'100px'`),
   * relative values (`'+=100'`), arrays of values to interpolate through,
   * nested objects, or functions of the eased progress.
   *
   * @param properties - Target values
   * @param duration - Duration in milliseconds, a function deriving it from
   * the current duration, or an options object, see {@link TweenOptions}
   * @defaultValue `1000`
   * @returns This tween
   * @example
   * ```ts
   * const tween = new Tween({ x: 0 }).to({ x: 100 }, 2000);
   * ```
   * @example
   * ```ts
   * new Tween({ x: 0 }).to(
   *   { x: [50, 100, 0] },
   *   { duration: 2000, easing: Easing.Cubic.Out, repeat: 1, yoyo: true }
   * );
   * ```
   */
  to(
    properties: object | null,
    duration: Updater<number> | TweenOptions | null = 1000
  ): this {
    this._valuesEnd = properties && asContainer(properties);
    if (this._valuesProcessed && this._valuesEnd) {
      // The first render drops unsafe keys, but it is over already
      this._valuesEnd = withoutUnsafeKeys(this._valuesEnd);
    }

    if (typeof duration === 'number' || typeof duration === 'function') {
      this._duration =
        typeof duration === 'function' ? duration(this._duration) : duration;
    } else if (typeof duration === 'object' && duration !== null) {
      // Options are dispatched reflectively: each key names a method of the
      // tween and the value holds its argument(s).
      const methods = this as unknown as Record<string, unknown>;
      for (const prop in duration) {
        const method = methods[prop];
        if (typeof method === 'function' && isOption(prop)) {
          const option = duration[prop];
          if (Array.isArray(option)) {
            const list: unknown[] = option;
            method.call(
              this,
              optionArg(list, 0),
              optionArg(list, 1),
              optionArg(list, 2),
              optionArg(list, 3)
            );
          } else {
            // A single value is the first argument, the rest are `null`
            method.call(this, option === undefined ? null : option, null, null, null);
          }
        }
      }
    }

    return this;
  }

  /**
   * Prepares the start and end values on first render: expands dot notation,
   * runs plugin `init` hooks and decomposes strings.
   *
   * @returns This tween
   * @internal
   */
  render(): this {
    if (this._rendered) {
      return this;
    }
    const { _valuesStart, node, InitialValues } = this;
    let { _valuesEnd } = this;
    let object = this.object && asContainer(this.object);

    SET_NESTED(object);
    SET_NESTED(_valuesEnd);

    if (node) {
      const prevTweenByNode = cacheEntry(node);
      if (
        prevTweenByNode &&
        prevTweenByNode.propNormaliseRequired &&
        prevTweenByNode.tween !== this
      ) {
        prevTweenByNode.normalisedProp = true;
        prevTweenByNode.propNormaliseRequired = false;
      }
    }

    if (node && InitialValues) {
      if (!object || Object.keys(object).length === 0) {
        object = NodeCache(node, InitialValues(node, _valuesEnd), this);
        this.object = object as T;
      } else if (!_valuesEnd || Object.keys(_valuesEnd).length === 0) {
        _valuesEnd = this._valuesEnd = InitialValues(node, object);
      }
    }
    if (!this._valuesProcessed) {
      if (_valuesEnd) {
        const startBag = bag(_valuesStart);
        const given = bag(_valuesEnd);
        let endBag = given;
        for (const property in given) {
          if (isUnsafeKey(property)) {
            if (endBag === given) {
              _valuesEnd = this._valuesEnd = safeCopy(given);
              endBag = bag(_valuesEnd);
            }
            continue;
          }
          const current = object && readProperty(bag(object), property);
          let start: TweenValue = current && deepCopy(current);
          const end = readProperty(endBag, property);
          const plugin = readProperty(Plugins, property);
          if (plugin && plugin.init) {
            plugin.init.call(this.asPlugin(), start, end, property, object);
            if (start === undefined && startBag[property]) {
              start = startBag[property];
            }
            if (plugin.skipProcess) {
              continue;
            }
          }
          if (
            (typeof start === 'number' && isNaN(start)) ||
            start === null ||
            end === null ||
            start === false ||
            end === false ||
            start === undefined ||
            end === undefined ||
            start === end ||
            !object
          ) {
            continue;
          }
          startBag[property] = start;
          // The tokens of a string (another tween with the same end values has
          // split it) are a string still, not a list to go through
          if (Array.isArray(end) && !(end.isString && !Array.isArray(start))) {
            if (!Array.isArray(start)) {
              // A list of its own: the array belongs to the caller, who may
              // give it to several tweens
              const list: TweenList = [decomposeString(start)];
              for (let i = 0, len = end.length; i < len; i++) {
                list.push(decomposeString(end[i]));
              }
              if (endBag === given) {
                _valuesEnd = this._valuesEnd = safeCopy(given);
                endBag = bag(_valuesEnd);
              }
              endBag[property] = list;
            } else {
              const source = bag(object)[property];
              if (
                end.isString &&
                Array.isArray(source) &&
                source.isString &&
                !start.isString
              ) {
                start.isString = true;
              } else {
                decompose(property, object, _valuesStart, _valuesEnd);
              }
            }
          } else if (typeof start !== 'number' || typeof end !== 'number') {
            // Two numbers need no preparation
            decompose(property, object, _valuesStart, _valuesEnd);
          }
        }
      }
      this._valuesProcessed = true;
    }

    const renderer = Tween.Renderer;
    if (renderer && this.node && renderer.init) {
      renderer.init.call(this.asPlugin(), object, _valuesStart, _valuesEnd);
      this.__render = true;
    }

    this._rendered = true;

    return this;
  }

  /**
   * This tween as plugins and renderers see it: they are free to keep their
   * own state on the instance.
   *
   * @returns This tween, viewed as a plugin host
   * @internal
   */
  asPlugin(): PluginTween {
    return this as unknown as PluginTween;
  }

  /**
   * Starts the tween.
   *
   * @param time - Start time in milliseconds instead of the current time, or a
   * string like `'+1000'` to start relative to the current time
   * @returns This tween
   * @example
   * ```ts
   * tween.start();
   * ```
   */
  start(time?: number | string): this {
    this._startTime =
      time !== undefined
        ? typeof time === 'string'
          ? now() + parseFloat(time)
          : time
        : now();
    this._startTime += this._delayTime;
    this._initTime = this._prevTime = this._startTime;

    this._onStartCallbackFired = false;
    this._rendered = false;
    this._isPlaying = true;

    add(this);

    return this;
  }

  /**
   * Stops the tween and moves it to its end (or start, in a yoyo cycle).
   * Fires the `stop` event.
   *
   * @returns This tween
   * @example
   * ```ts
   * tween.stop();
   * ```
   */
  stop(): this {
    const {
      _isPlaying,
      _isFinite,
      object,
      _startTime,
      _duration,
      _r,
      _yoyo,
      _reversed
    } = this;

    if (!_isPlaying) {
      return this;
    }

    const atStart = _isFinite ? (_r + 1) % 2 === 1 : !_reversed;

    this._reversed = false;

    if (_yoyo && atStart) {
      this.update(_startTime);
    } else {
      this.update(_startTime + _duration);
    }
    remove(this);

    return this.emit(EVENT_STOP, object);
  }

  /**
   * Sets the delay before the tween starts.
   *
   * @param amount - Delay in milliseconds, or a function deriving it from the
   * current delay
   * @returns This tween
   * @example
   * ```ts
   * tween.delay(500);
   * ```
   */
  delay(amount: Updater<number>): this {
    this._delayTime =
      typeof amount === 'function' ? amount(this._delayTime) : amount;

    return this;
  }

  /**
   * Sets the tweens that start when this tween completes.
   *
   * @param tweens - Tweens to start afterwards
   * @returns This tween
   * @example
   * ```ts
   * tween.chainedTweens(tween1, tween2);
   * ```
   */
  chainedTweens(...tweens: AnyTween[]): this {
    this._chainedTweensCount = tweens.length;
    if (!this._chainedTweensCount) {
      return this;
    }
    this._chainedTweens = tweens;

    return this;
  }

  /**
   * Sets how many times the tween repeats after its first run.
   *
   * @param amount - Number of repeats, `Infinity` to loop forever, or a
   * function deriving it from the current amount
   * @returns This tween
   * @example
   * ```ts
   * tween.repeat(5);
   * ```
   */
  repeat(amount: Updater<number>): this {
    this._repeat = !this._duration
      ? 0
      : typeof amount === 'function'
        ? amount(this._repeat)
        : amount;
    this._r = this._repeat;
    this._isFinite = isFinite(
      typeof amount === 'function' ? this._repeat : amount
    );

    return this;
  }

  /**
   * Sets the delay before each reversed (yoyo) cycle.
   *
   * @param amount - Delay in milliseconds, or a function deriving it from the
   * current delay
   * @returns This tween
   * @example
   * ```ts
   * tween.reverseDelay(500);
   * ```
   */
  reverseDelay(
    amount: number | ((current: number | undefined) => number)
  ): this {
    this._reverseDelayTime =
      typeof amount === 'function' ? amount(this._reverseDelayTime) : amount;

    return this;
  }

  /**
   * Makes repeats alternate direction: forward, backward, forward, ...
   *
   * @param state - Enable yoyo, a function deriving it from the current state,
   * or `null` to keep the current state
   * @param _easingReverse - Easing used in the backward direction
   * @returns This tween
   * @example
   * ```ts
   * tween.repeat(1).yoyo(true);
   * ```
   */
  yoyo(
    state: Updater<boolean> | null,
    _easingReverse?: EasingInput | null
  ): this {
    this._yoyo =
      typeof state === 'function'
        ? state(this._yoyo)
        : state === null
          ? this._yoyo
          : state;
    if (!state) {
      this._reversed = false;
    }
    this._easingReverse = _easingReverse || null;

    return this;
  }

  /**
   * Sets the easing.
   *
   * @param _easingFunction - Easing function, or a map of easing functions per
   * property name. With a reverse easing set through {@link Tween.yoyo} it
   * applies in the forward direction only.
   * @returns This tween
   * @example
   * ```ts
   * tween.easing(Easing.Elastic.InOut);
   * ```
   */
  easing(_easingFunction: EasingInput): this {
    this._easingFunction = _easingFunction;

    return this;
  }

  /**
   * Sets the interpolation used for array target values.
   *
   * @param _interpolationFunction - Interpolation function; anything else is
   * ignored
   * @returns This tween
   * @example
   * ```ts
   * tween.interpolation(Interpolation.Bezier);
   * ```
   */
  interpolation(_interpolationFunction: InterpolationFunction): this {
    if (typeof _interpolationFunction === 'function') {
      this._interpolationFunction = _interpolationFunction;
    }

    return this;
  }

  /**
   * Resets the object to its start values and rewinds the clock. Used by
   * {@link Tween.restart} and by timelines.
   *
   * @param time - New start time in milliseconds
   * @defaultValue `now()`
   * @returns This tween
   * @internal
   */
  reassignValues(time?: number): this {
    const { _valuesStart, object, _delayTime } = this;

    this._isPlaying = true;
    this._startTime = time !== undefined ? time : now();
    this._startTime += _delayTime;
    this._reversed = false;
    add(this);

    if (object) {
      const startBag = bag(_valuesStart);
      const objectBag = bag(asContainer(object));
      for (const property in startBag) {
        const start = startBag[property];

        objectBag[property] =
          typeof start === 'object'
            ? restore(objectBag[property], start)
            : start;
      }
    }

    return this;
  }

  /**
   * Advances the tween to `time` and writes the interpolated values into the
   * object. Called by the global update loop; call it yourself only for
   * tweens you drive manually.
   *
   * @param time - Current time in milliseconds
   * @defaultValue `now()`
   * @param preserve - Keep the tween in the update loop after it finishes
   * @param forceTime - Render the frame even when `time` is before the start
   * time
   * @returns `true` while the tween has more frames to render, `false` once it
   * finished
   * @example
   * ```ts
   * tween.update(100);
   * ```
   */
  update(time?: number, preserve?: boolean, forceTime?: boolean): boolean {
    // Only the fields that decide whether this frame renders at all are read
    // up front: tweens waiting for their (stagger) delay, or paused ones, leave
    // after a handful of loads. The others are read right after that check,
    // still before any user code (render, listeners) can change them.
    const { _duration, _startTime, _isPlaying } = this;

    let elapsed: number;
    let propCount = 0;
    let repeatReset = false;

    time = time !== undefined ? time : now();

    if (!_duration) {
      elapsed = 1;
      repeatReset = true;
    } else {
      const delta = time - (this._prevTime ?? 0);
      this._prevTime = time;
      if (delta > TOO_LONG_FRAME_MS && isRunning() && isLagSmoothing()) {
        time -= delta - FRAME_MS;
      }

      if (!_isPlaying || (time < _startTime && !forceTime)) {
        return true;
      }

      elapsed = (time - _startTime) / _duration;
      if (!(elapsed <= 1) || _duration < 0) {
        // `NaN` is no time at all: skip the frame. A duration, start time or
        // delay that is negative or no number has no way to reach its end, so
        // such a tween ends now instead of staying in the list for ever.
        if (isNaN(time) && !isNaN(_startTime)) {
          return true;
        }
        elapsed = 1;
      }
      elapsed = this._reversed ? 1 - elapsed : elapsed;
    }

    const { _onStartCallbackFired } = this;
    // Before the fields below are read: preparing the values also decides
    // which object is tweened, its end values and whether a renderer draws it.
    if (!_onStartCallbackFired && !this._rendered) {
      this.render();
      this._rendered = true;
    }

    const {
      _easingFunction,
      _interpolationFunction,
      _easingReverse,
      _delayTime,
      _reverseDelayTime,
      _yoyo,
      _reversed,
      _valuesStart,
      _valuesEnd,
      object,
      _isFinite,
      __render,
      _chainedTweensCount
    } = this;
    const _repeat = repeatReset ? 0 : this._repeat;

    if (!_onStartCallbackFired) {
      this.emit(EVENT_START, object);

      this._onStartCallbackFired = true;
    }

    const currentEasing = _reversed
      ? _easingReverse || _easingFunction
      : _easingFunction;

    if (!object) {
      return true;
    }

    if (_valuesEnd) {
      const objectBag = bag(asContainer(object));
      const startBag = bag(_valuesStart);
      const endBag = bag(_valuesEnd);
      // Until the second property it costs less to look for its plugin only
      let mayHavePlugins = true;
      for (const property in endBag) {
        const start = startBag[property];
        if (propCount === 1 && !pluginsSeen) {
          mayHavePlugins = hasPlugins();
        }
        const plugin = mayHavePlugins ? Plugins[property] : undefined;
        if (
          (start === undefined || start === null) &&
          !(plugin && plugin.update)
        ) {
          continue;
        }
        const end = readProperty(endBag, property);
        const propertyEasing =
          typeof currentEasing === 'function'
            ? currentEasing
            : easingOf(currentEasing, property);
        const value = propertyEasing(elapsed);

        if (typeof end === 'number') {
          objectBag[property] =
            typeof start === 'number'
              ? start + (end - start) * value
              : // Legacy behaviour: the start value is coerced to a number
                Number(start) + (end - Number(start)) * value;
        } else if (
          Array.isArray(end) &&
          !end.isString &&
          !Array.isArray(start)
        ) {
          if (typeof start === 'function') {
            // An inherited method: `{toString: [1, 2]}` must not make it a
            // value of the object
            continue;
          }
          const interpolate =
            typeof _interpolationFunction === 'function'
              ? _interpolationFunction
              : _interpolationFunction[property] || Interpolation.Linear;
          objectBag[property] = interpolate(end, value, objectBag[property]);
        } else if (
          typeof end === 'object' &&
          end !== null &&
          !Array.isArray(end) &&
          typeof end.update === 'function'
        ) {
          end.update(value);
        } else if (typeof end === 'function') {
          objectBag[property] = end(value);
        } else if (typeof end === 'string' && typeof start === 'number') {
          objectBag[property] = start + relative(end) * value;
        } else if (
          !plugin?.ignoresValue ||
          !plugin.update ||
          // Someone else may look at the object
          __render ||
          this._listeners.size !== 0 ||
          // The first and the last value are always there. The last one also
          // commits relative values
          !_onStartCallbackFired ||
          elapsed === 0 ||
          elapsed === 1
        ) {
          recompose(
            property,
            objectBag,
            _valuesStart,
            _valuesEnd,
            value,
            elapsed
          );
        }
        if (plugin && plugin.update) {
          plugin.update.call(
            this.asPlugin(),
            objectBag[property],
            start,
            end,
            value,
            elapsed,
            property
          );
        }
        propCount++;
      }
    }

    if (!propCount) {
      remove(this);
      return false;
    }

    const renderer = Tween.Renderer;
    if (__render && renderer && renderer.update) {
      renderer.update.call(this.asPlugin(), asContainer(object), elapsed);
    }

    this.emit(EVENT_UPDATE, object, elapsed, time);

    if (elapsed === 1 || (_reversed && elapsed === 0)) {
      if (_repeat > 0 && _duration > 0) {
        if (_isFinite) {
          this._repeat--;
        }

        if (_yoyo) {
          this._reversed = !_reversed;
        } else if (_valuesEnd) {
          const startBag = bag(_valuesStart);
          const endBag = bag(_valuesEnd);
          for (const property in endBag) {
            const end = readProperty(endBag, property);
            const start = readProperty(startBag, property);
            if (typeof end === 'string' && typeof start === 'number') {
              startBag[property] = start + relative(end);
            }
          }
        }

        this.emit(_yoyo && !_reversed ? EVENT_REVERSE : EVENT_REPEAT, object);

        if (_reversed && _reverseDelayTime) {
          this._startTime = time - _reverseDelayTime;
        } else {
          this._startTime = time + _delayTime;
        }

        return true;
      } else {
        if (!preserve) {
          this._isPlaying = false;
          remove(this);
          _id--;
        }
        this.emit(EVENT_COMPLETE, object);
        this._repeat = this._r;

        if (_chainedTweensCount) {
          for (let i = 0; i < _chainedTweensCount; i++) {
            // `i < _chainedTweensCount` guarantees the slot is filled
            this._chainedTweens[i]!.start(
              _duration > 0 ? time + _duration : time
            );
          }
        }

        return false;
      }
    }

    return true;
  }
}

export default Tween;
