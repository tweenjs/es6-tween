/*!
 * @name Scroll Plugin
 * @license MIT-License
 * @requires: es6-tween core files for running this plugin
 */
import { Plugins, Selector, type TweenPlugin } from 'es6-tween';

/** Scroll axis handled by the plugin. */
export type ScrollProperty = 'scrollTop' | 'scrollLeft';

/**
 * Scroll position: pixels, an element to scroll to, a CSS selector of such an
 * element, or an amount relative to the start position (`'+=100'`).
 */
export type ScrollValue = number | string | Element | null | undefined;

/** What the plugin needs from, and keeps on, the tween. */
export interface ScrollState {
  /** Scrollable element */
  node: Element;
  /** Start position of `scrollTop` in pixels */
  sv: number;
  /** Distance of `scrollTop` in pixels */
  ev: number;
  /** Start position of `scrollLeft` in pixels */
  svLeft?: number;
  /** Distance of `scrollLeft` in pixels */
  evLeft?: number;
}

/**
 * @param v - Scroll value
 * @returns `true` for a relative amount such as `'+=100'` or `'-=10'`
 */
const isRelative = (v: ScrollValue): v is string => {
  if (typeof v !== 'string' || v.charCodeAt(1) !== 61) {
    return false;
  }
  const sign = v.charCodeAt(0);
  // 43 is `+`, 45 is `-`, 61 is `=`
  return sign === 43 || sign === 45;
};

/**
 * Resolves a scroll value to pixels.
 *
 * @param v - Pixels, relative amount, element or selector
 * @param p - Scroll axis
 * @param n - Scrollable element; its current position is the fallback
 * @param base - Position a relative amount is added to
 * @returns Position in pixels
 */
const getOffset = function (
  v: ScrollValue,
  p: ScrollProperty,
  n: Element,
  base: number
): number {
  if (isRelative(v)) {
    // The same reading as the core's: the sign, then what follows `=`
    const amount = parseFloat(v.charAt(0) + v.slice(2));
    // An amount that is no number moves nothing
    return Number.isNaN(amount) ? base : base + amount;
  }
  const target: unknown = typeof v === 'string' ? Selector(v) : v;
  if (target !== undefined && target !== null) {
    if (target instanceof Element) {
      const left = p === 'scrollLeft';
      const side = left ? 'left' : 'top';
      // The rectangle is relative to the viewport: add what is scrolled away.
      // The rectangle of the root element already moves with the scroll, any
      // other container has its own place (and border) to take off.
      let offset = target.getBoundingClientRect()[side] + (n[p] || 0);
      if (
        n !== document.documentElement &&
        n !== document.scrollingElement &&
        n.getBoundingClientRect
      ) {
        offset -=
          n.getBoundingClientRect()[side] +
          ((left ? n.clientLeft : n.clientTop) || 0);
      }
      return offset;
    }
    return Number(target);
  }
  return n[p];
};

/**
 * Tweens the scroll position of an element.
 *
 * @example
 * ```ts
 * import { Tween } from 'es6-tween';
 * import 'es6tween-plugin-scroll';
 *
 * new Tween(document.scrollingElement, { scrollTop: 0 })
 *   .to({ scrollTop: '#section-2' }, 800)
 *   .start();
 * ```
 */
export const scroll: TweenPlugin<ScrollState, ScrollValue> = {
  /**
   * Resolves the start position and the distance to scroll.
   *
   * @param start - Start position
   * @param end - Target position
   * @param prop - Scroll axis
   */
  init(start: ScrollValue, end: ScrollValue, prop: string): void {
    const node = this.node;
    const axis = prop as ScrollProperty;
    // A relative start counts from where the element is, a relative target
    // from the start
    const from = getOffset(start, axis, node, node[axis]);
    const distance = getOffset(end, axis, node, from) - from;
    // The two axes of one tween must not share their numbers
    if (axis === 'scrollLeft') {
      this.svLeft = from;
      this.evLeft = distance;
    } else {
      this.sv = from;
      this.ev = distance;
    }
  },
  /**
   * Writes the scroll position.
   *
   * @param _cv - Unused
   * @param _sv - Unused
   * @param _ev - Unused
   * @param value - Eased progress
   * @param _e - Unused
   * @param prop - Scroll axis
   */
  update(
    _cv: ScrollValue,
    _sv: ScrollValue,
    _ev: ScrollValue,
    value: number,
    _e: number,
    prop: string
  ): void {
    if (prop === 'scrollLeft') {
      this.node.scrollLeft =
        (this.svLeft as number) + (this.evLeft as number) * value;
    } else {
      this.node[prop as ScrollProperty] = this.sv + this.ev * value;
    }
  }
};

Plugins.scrollTop = Plugins.scrollLeft = scroll;

export default scroll;
