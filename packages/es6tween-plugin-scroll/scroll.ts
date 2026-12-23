/*!
 * @name Scroll Plugin
 * @license MIT-License
 * @requires: es6-tween core files for running this plugin
 */
import { Plugins, Selector, type TweenPlugin } from 'es6-tween';

/** Scroll axis handled by the plugin. */
export type ScrollProperty = 'scrollTop' | 'scrollLeft';

/**
 * Scroll position: pixels, an element to scroll to, or a CSS selector of
 * such an element.
 */
export type ScrollValue = number | string | Element | null | undefined;

/** What the plugin needs from, and keeps on, the tween. */
export interface ScrollState {
  /** Scrollable element */
  node: Element;
  /** Start position in pixels */
  sv: number;
  /** Distance to scroll in pixels */
  ev: number;
}

/**
 * Resolves a scroll value to pixels.
 *
 * @param v - Pixels, element or selector
 * @param p - Scroll axis
 * @param n - Scrollable element; its current position is the fallback
 * @returns Position in pixels
 */
const getOffset = function (
  v: ScrollValue,
  p: ScrollProperty,
  n: Element
): number {
  const target: unknown = typeof v === 'string' ? Selector(v) : v;
  if (target !== undefined && target !== null) {
    if (target instanceof Element) {
      return target.getBoundingClientRect()[
        p === 'scrollLeft' ? 'left' : 'top'
      ];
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
    this.sv = getOffset(start, axis, node);
    this.ev = getOffset(end, axis, node) - this.sv;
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
    this.node[prop as ScrollProperty] = this.sv + this.ev * value;
  }
};

Plugins.scrollTop = Plugins.scrollLeft = scroll;

export default scroll;
