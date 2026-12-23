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
  /** Element that is translated; may carry its own `scrollX`/`scrollY` */
  node: HTMLElement & { scrollX?: number; scrollY?: number };
  /** Start offset in pixels */
  sfv: number;
  /** Distance in pixels */
  efv: number;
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
 * @param n - Element whose own offset is the fallback
 * @returns Offset in pixels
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
      return target.getBoundingClientRect()[side];
    }
    return Number(target);
  }
  return n.getBoundingClientRect()[side];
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
    this.sfv = getOffset(start, axis, node);
    this.efv = getOffset(end, axis, node) - 8; // getBoundingClientRect `padding` on each side is 10px as default, but `1px` on each side tries to keep for smooth, so `(10 - 1) - 1`, the last `1px` means of outline pixel, this maybe inaccurate as it's not documented anywhere (FYI, as i'm not see), just finding of my research
    this.efv = this.sfv - this.efv;
    this.efv -= this.sfv;
  },
  /** Applies the node's scroll offsets as a translation. */
  update(): void {
    const scrollX = this.node.scrollX;
    const scrollY = this.node.scrollY;
    const x = scrollX === undefined ? 0 : scrollX < 0 ? scrollX : -scrollX;
    const y = scrollY === undefined ? 0 : scrollY < 0 ? scrollY : -scrollY;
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
