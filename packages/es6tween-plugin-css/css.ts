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

/**
 * Never written as styles: the properties of the transform plugins, and the
 * names through which a keyed write would reach the prototype of the style.
 * A `Set`, so that nothing is found by inheritance.
 */
const skippedNames: ReadonlySet<string> = new Set([
  'x',
  'y',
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
  'scrollLeft',
  '__proto__',
  'constructor',
  'prototype'
]);

/**
 * Reads the inline style of an element.
 *
 * In a form the fields hide its own members: `<form><fieldset name="style">`
 * makes `form.style` that field, and a tween of `innerHTML` would then write
 * markup into the page. The style is read from the class of the element there.
 *
 * @param node - Element to read from
 * @returns Its style, never another element
 */
const styleOf = function (node: HTMLElement | SVGElement): CSSStyleDeclaration {
  const { style } = node;
  return (style as { nodeType?: unknown } | undefined)?.nodeType === undefined
    ? style
    : (Reflect.get(HTMLElement.prototype, 'style', node) as CSSStyleDeclaration);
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
    this.style = styleOf(this.node);
    this.obj = this.object;
    return undefined;
  },
  /** Writes the current values of the object to the style. */
  update(): void {
    const render = this.obj;
    const style: StyleBag = this.style as CSSStyleDeclaration & StyleBag;
    for (const prop in render) {
      // `Plugins[prop]` alone would also find members of `Object.prototype`
      if (
        (Plugins[prop] && Object.hasOwn(Plugins, prop)) ||
        skippedNames.has(prop)
      ) {
        continue;
      }
      style[prop] = render[prop];
    }
  }
};

Plugins.css = css;

export default css;
