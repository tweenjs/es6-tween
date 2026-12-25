/*!
 * ScrollFast Plugin
 * Scrolling using CSS3 transform
 * MIT-License
 * Requires: es6-tween core files for running this plugin
 */
import { Plugins, Selector, type TweenPlugin } from 'es6-tween';

/** Scroll axis handled by the plugin. */
export type ScrollFastProperty = 'scrollX' | 'scrollY';

/**
 * Scroll position: pixels, an element to scroll to, or a CSS selector of
 * such an element.
 */
export type ScrollFastValue = number | string | Element | null | undefined;

/** What the plugin needs from, and keeps on, the tween. */
export interface ScrollFastState {
  /** Element that is translated */
  node: HTMLElement;
  /** Start position of `scrollY` in pixels */
  sfv: number;
  /** Distance of `scrollY` in pixels */
  efv: number;
  /** Start position of `scrollX` in pixels */
  sfvX?: number;
  /** Distance of `scrollX` in pixels */
  efvX?: number;
  /** Current `scrollX` position */
  atX?: number;
  /** Current `scrollY` position */
  atY?: number;
}

/**
 * `CSSStyleDeclaration` accepts any camelCase property by name; this is the
 * view used to write the (possibly vendor-prefixed) transform.
 */
type StyleBag = Record<string, string>;

/** Name of the transform style property, vendor-prefixed if needed. */
let transformProp = 'transform';
/** 3D transforms are supported. */
let is3D = false;

// It should work only in Browser (client-side)
const isBrowser = typeof window !== 'undefined' && 'document' in window;

if (isBrowser) {
  const tmp = document.createElement('div');
  const _prefix = ['Webkit', 'Moz', 'Ms', 'ms', 'O', 'Khtml', 'Pie'];
  for (let i = 0, len = _prefix.length; i < len; i++) {
    const prop = String(_prefix[i] + 'Transform');
    if (transformProp in tmp.style) {
      // it supports
    } else if (prop in tmp.style) {
      transformProp = prop;
    }
    if (!is3D) {
      is3D = String(_prefix[i] + 'Perspective') in tmp.style;
    }
  }
}

/**
 * Resolves a scroll value to pixels.
 *
 * @param v - Pixels, element or selector
 * @param p - Scroll axis
 * @param n - Translated element; positions of elements are relative to it
 * @returns Position in pixels
 */
const getOffset = function (
  v: ScrollFastValue,
  p: ScrollFastProperty,
  n: Element
): number {
  const side = p === 'scrollX' ? 'left' : 'top';
  const target: unknown = typeof v === 'string' ? Selector(v) : v;
  if (target !== undefined && target !== null) {
    if (target instanceof Element) {
      // Both rectangles move with the translation, their difference does not
      return (
        target.getBoundingClientRect()[side] - n.getBoundingClientRect()[side]
      );
    }
    return Number(target);
  }
  // Nothing given: not scrolled
  return 0;
};

/**
 * Scrolls by translating the node with a CSS transform.
 *
 * @example
 * ```ts
 * import { Tween } from 'es6-tween';
 * import 'es6tween-plugin-scrollfast';
 *
 * new Tween(content, { scrollY: 0 }).to({ scrollY: '#footer' }, 800).start();
 * ```
 */
export const scrollFast: TweenPlugin<ScrollFastState, ScrollFastValue> = {
  /**
   * Resolves the start offset and the distance.
   *
   * @param start - Start position
   * @param end - Target position
   * @param prop - Scroll axis
   */
  init(start: ScrollFastValue, end: ScrollFastValue, prop: string): void {
    const node = this.node;
    const axis = prop as ScrollFastProperty;
    const from = getOffset(start, axis, node);
    const distance = getOffset(end, axis, node) - from;
    if (axis === 'scrollX') {
      this.sfvX = from;
      this.efvX = distance;
      this.atX = from;
    } else {
      this.sfv = from;
      this.efv = distance;
      this.atY = from;
    }
  },
  /**
   * Translates the node by the current position of both axes.
   *
   * @param _cv - Unused
   * @param _sv - Unused
   * @param _ev - Unused
   * @param value - Eased progress
   * @param _e - Unused
   * @param prop - Scroll axis
   */
  update(
    _cv: ScrollFastValue,
    _sv: ScrollFastValue,
    _ev: ScrollFastValue,
    value: number,
    _e: number,
    prop: string
  ): void {
    if (prop === 'scrollX') {
      this.atX = (this.sfvX as number) + (this.efvX as number) * value;
    } else {
      this.atY = this.sfv + this.efv * value;
    }
    // An axis that is not tweened stays at 0
    const x = -(this.atX || 0);
    const y = -(this.atY || 0);
    const style = this.node.style as CSSStyleDeclaration & StyleBag;
    style[transformProp] = is3D
      ? 'translate3d(' + x + 'px,' + y + 'px,0px)'
      : 'translate(' + x + 'px,' + y + 'px)';
  }
};

if (isBrowser) {
  Plugins.scrollY = Plugins.scrollX = scrollFast;
}

export default scrollFast;
