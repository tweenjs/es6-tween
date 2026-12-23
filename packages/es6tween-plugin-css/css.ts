/*!
 * @name CSS Plugin
 * @license MIT-License
 * @requires: es6-tween core files for running this plugin
 */
import { Plugins, type TweenPlugin } from 'es6-tween';

/**
 * `CSSStyleDeclaration` accepts any camelCase property by name; this is the
 * view used to write them dynamically.
 */
type StyleBag = Record<string, unknown>;

/** What the plugin needs from, and keeps on, the tween. */
export interface CssState {
  /** Element being styled */
  node: HTMLElement | SVGElement;
  /** Object holding the tweened values */
  object: Record<string, unknown>;
  /** Style of the element */
  style: CSSStyleDeclaration;
  /** Object the styles are read from */
  obj: Record<string, unknown>;
}

/** Properties handled by the transform plugins; never written as styles. */
const transform3dMap: Record<string, true> = {
  x: true,
  y: true,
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
 * Writes every tweened property of the object to the element's style.
 * Activated by a `css` key in the target values.
 *
 * @deprecated Use `es6tween-plugin-render` instead
 * @example
 * ```ts
 * import { Tween } from 'es6-tween';
 * import 'es6tween-plugin-css';
 *
 * new Tween(node, { opacity: 0, css: 0 }).to({ opacity: 1, css: 1 }, 500).start();
 * ```
 */
export const css: TweenPlugin<CssState> = {
  /**
   * Captures the style of the element.
   *
   * @returns `false` when the tween has no node
   */
  init(): false | undefined {
    if (!this.node) {
      return false;
    }
    this.style = this.node.style;
    this.obj = this.object;
    return undefined;
  },
  /** Writes the current values of the object to the style. */
  update(): void {
    const render = this.obj;
    const style: StyleBag = this.style as CSSStyleDeclaration & StyleBag;
    for (const prop in render) {
      if (Plugins[prop] || transform3dMap[prop]) continue;
      style[prop] = render[prop];
    }
  }
};

Plugins.css = css;

export default css;
