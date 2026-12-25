/*!
 * @name Event Plugin
 * @description Write less code, but do animations effecient, clean and easier
 * @package es6tween-plugin-event
 * @license MIT-License
 * @requires: es6-tween core files for running this plugin
 */
import {
  Plugins,
  Tween,
  type AnyTween,
  type TweenOptions,
  type TweenPlugin
} from 'es6-tween';

/**
 * What happens when a DOM event fires: the remaining keys are the target
 * values of the tween that is started.
 */
export interface EventAction {
  /** Options of the started tween; the original tween's are reused if omitted */
  options?: TweenOptions | number;
  /** Callback invoked with the event before the tween starts */
  action?: (this: Element, event: Event) => unknown;
  [property: string]: unknown;
}

/** DOM event name → action, as given under the `event` property. */
export interface EventValues {
  [eventName: string]: EventAction;
}

/** What the plugin needs from the tween. */
export interface EventState {
  /** Element the listeners are attached to */
  node: Element;
}

/**
 * Creates the tween started by an event, inheriting the timing of the tween
 * the plugin was configured on.
 *
 * @param elem - Element to tween
 * @param oldTween - Tween the plugin was configured on
 * @param from - Object being tweened
 * @param to - Target values
 * @param options - Options of the new tween
 * @returns The new tween, not started yet
 */
const cloneTweenInstance = function (
  elem: Element,
  oldTween: AnyTween,
  from: object | null | undefined,
  to: object,
  options: TweenOptions | number | undefined
): AnyTween {
  const tweenInstance: AnyTween = new Tween<object>(elem, from);
  if (options) {
    tweenInstance.to(to, options);
  } else {
    tweenInstance.to(to, oldTween._duration);
    tweenInstance._easingFunction = oldTween._easingFunction;
    tweenInstance._repeat = oldTween._repeat;
    tweenInstance._delayTime = oldTween._delayTime;
    if (oldTween._reverseDelayTime !== undefined) {
      tweenInstance._reverseDelayTime = oldTween._reverseDelayTime;
    }
  }
  return tweenInstance;
};

/**
 * Attaches the listeners and ties them to the life of the tween: they stay when
 * it completes, so an entrance animation can set up lasting hover actions. Only
 * `stop` removes them; running the tween again attaches them again, never twice.
 * A listener holds its tween, so without `stop` the tween lives as long as the
 * node.
 *
 * @param tween - Tween the plugin was configured on
 * @param elem - Element that fires the events
 * @param listeners - Event name and listener pairs
 */
const bindListeners = function (
  tween: AnyTween,
  elem: Element,
  listeners: ReadonlyArray<[string, (e: Event) => void]>
): void {
  let attached = false;
  const attach = (on: boolean): void => {
    if (attached === on) {
      return;
    }
    attached = on;
    for (const [type, listener] of listeners) {
      if (on) {
        elem.addEventListener(type, listener);
      } else {
        // Stand-ins of elements may only know how to add
        elem.removeEventListener?.(type, listener);
      }
    }
  };
  attach(true);

  // The instance methods are wrapped instead of using `tween.on`: that has a
  // limited number of slots, and `once` or `off` of the user can mute them
  const { emit, stop, reassignValues } = tween;
  tween.emit = function (this: AnyTween, name, arg1, arg2, arg3) {
    if (name === 'stop') {
      attach(false);
    } else if (name === 'start' || name === 'play') {
      attach(true);
    }
    return emit.call(this, name, arg1, arg2, arg3);
  };
  tween.stop = function (this: AnyTween) {
    // A tween that has completed or is paused (every handled event pauses it)
    // emits no `stop`
    if (!this._isPlaying) {
      attach(false);
    }
    return stop.call(this);
  };
  // Restarts and timeline repeats
  tween.reassignValues = function (this: AnyTween, time) {
    attach(true);
    return reassignValues.call(this, time);
  };
};

/**
 * Starts tweens in response to DOM events of the node.
 *
 * @example
 * ```ts
 * import { Tween } from 'es6-tween';
 * import 'es6tween-plugin-event';
 *
 * new Tween(button, { scale: 1 })
 *   .to(
 *     {
 *       event: {
 *         mouseenter: { scale: 1.2 },
 *         mouseleave: { scale: 1, options: { duration: 200 } }
 *       }
 *     },
 *     400
 *   )
 *   .start();
 * ```
 */
export const event: TweenPlugin<EventState, EventValues> = {
  /**
   * Attaches one listener per configured event, until the tween is stopped.
   *
   * @param startEvent - Actions given in the start values
   * @param endEvent - Actions given in the target values
   * @returns `false`: there is nothing to interpolate
   */
  init(
    startEvent: EventValues | undefined,
    endEvent: EventValues | undefined
  ): false | undefined {
    const TweenInstance = this;
    const elem: Element & { nodeType?: number } = TweenInstance.node;
    const host: unknown = elem;
    if (
      !(elem && elem.nodeType) ||
      host === window ||
      host === document ||
      !(startEvent !== undefined || endEvent !== undefined)
    ) {
      return undefined;
    }
    const events: EventValues = Object.assign(startEvent || {}, endEvent || {});
    const _obj_ = TweenInstance.object;
    let _self_: AnyTween | undefined;
    const listeners: Array<[string, (e: Event) => void]> = [];
    for (const p in events) {
      listeners.push([p, function (e: Event): void {
        if (TweenInstance.isPlaying()) {
          TweenInstance.pause();
        }
        if (_self_ && _self_.isPlaying()) {
          _self_.pause();
        }
        const t = e.type;
        const configured = events[t];
        if (configured) {
          const copy: EventAction = Object.assign({}, configured);
          const opt = copy.options;
          delete copy.options;
          const act = copy.action;
          delete copy.action;
          if (act) {
            act.call(elem, e);
          }
          _self_ = cloneTweenInstance(
            elem,
            TweenInstance,
            _obj_,
            copy,
            opt
          ).start();
        }
      }]);
    }
    bindListeners(TweenInstance, elem, listeners);

    return false;
  },
  skipProcess: true
};

Plugins.event = event;

export default event;
