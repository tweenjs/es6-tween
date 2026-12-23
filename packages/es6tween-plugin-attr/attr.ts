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

/** Properties handled by the transform plugins; never written as attributes. */
const transform3dMap: Record<string, true> = {
  skew: true,
  scale: true,
  scaleX: true,
  scaleY: true,
  scaleZ: true,
  scale3d: true,
  translate: true,
  skewX: true,
  skewY: true,
  translate3d: true,
  z: true,
  rotate: true,
  rotateX: true,
  rotateY: true,
  rotateZ: true,
  scrollTop: true,
  scrollLeft: true
};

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
      if (Plugins[p] || transform3dMap[p]) {
        continue;
      }
      this.node.setAttribute(p, String(attrs[p]));
    }
  }
};

Plugins.attr = attr;

export default attr;
