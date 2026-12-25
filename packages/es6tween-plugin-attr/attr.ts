/*!
 * @name Attributes Plugin
 * @package es6tween-plugin-attr
 * @license MIT-License
 * @requires: es6-tween core files for running this plugin
 */
import { Plugins, type TweenPlugin, type TweenRecord } from 'es6-tween';

/** Attribute name → value, as tweened under the `attr` property. */
export interface AttrValues {
  [attribute: string]: string | number | null;
}

/** What the plugin needs from, and keeps on, the tween. */
export interface AttrState {
  /** Element whose attributes are tweened */
  node: Element;
  _valuesStart: TweenRecord;
}

/**
 * Properties handled by the transform plugins; never written as attributes.
 * A `Set`, so that names such as `constructor` are not found by inheritance.
 */
const transform3dNames: ReadonlySet<string> = new Set([
  'skew',
  'scale',
  'scaleX',
  'scaleY',
  'scaleZ',
  'scale3d',
  'translate',
  'skewX',
  'skewY',
  'translate3d',
  'z',
  'rotate',
  'rotateX',
  'rotateY',
  'rotateZ',
  'scrollTop',
  'scrollLeft'
]);

/**
 * Tweens element attributes listed under the `attr` property. Start values
 * that are not given are read from the element.
 *
 * @example
 * ```ts
 * import { Tween } from 'es6-tween';
 * import 'es6tween-plugin-attr';
 *
 * new Tween(circle, { attr: { r: 10 } }).to({ attr: { r: 40 } }, 1000).start();
 * ```
 */
export const attr: TweenPlugin<AttrState, AttrValues> = {
  /**
   * Reads the start attributes from the element when none were given.
   *
   * @param start - Start attributes
   * @param end - Target attributes
   * @param property - Name of the tweened property (`attr`)
   */
  init(
    start: AttrValues | undefined,
    end: AttrValues,
    property: string
  ): void {
    if (!start && end) {
      const read: AttrValues = {};
      this._valuesStart[property] = read;
      for (const p in end) {
        // Writing `__proto__` would replace the prototype of `read`
        if (p === '__proto__') {
          continue;
        }
        read[p] = this.node.getAttribute(p);
      }
    }
  },
  /**
   * Writes the interpolated attributes to the element.
   *
   * @param attrs - Interpolated attributes
   */
  update(attrs: AttrValues): void {
    for (const p in attrs) {
      // `Plugins[p]` alone would also find members of `Object.prototype`
      if (
        (Plugins[p] && Object.hasOwn(Plugins, p)) ||
        transform3dNames.has(p)
      ) {
        continue;
      }
      this.node.setAttribute(p, String(attrs[p]));
    }
  }
};

Plugins.attr = attr;

export default attr;
