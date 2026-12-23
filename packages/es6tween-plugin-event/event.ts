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
   * Attaches one listener per configured event.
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
    for (const p in events) {
      elem.addEventListener(p, function (e: Event): void {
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
      });
    }

    return false;
  },
  skipProcess: true
};

Plugins.event = event;

export default event;
