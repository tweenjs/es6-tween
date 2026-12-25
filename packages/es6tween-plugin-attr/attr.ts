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
 * Lowercased attributes whose value a browser may follow as a URL; `to`,
 * `from`, `by` and `values` feed SVG animations of `href`. Names ending in
 * `:href` (`xlink:href`) count as well.
 */
const URL_ATTRIBUTES: ReadonlySet<string> = new Set([
  'href',
  'src',
  'action',
  'formaction',
  'data',
  'codebase',
  'poster',
  'background',
  'cite',
  'manifest',
  'to',
  'from',
  'by',
  'values'
]);

/**
 * Elements that open a `data:` document and run the scripts inside it. `use`
 * did so in older browsers, with the rights of the page.
 */
const FRAMES: ReadonlySet<string> = new Set([
  'iframe',
  'frame',
  'object',
  'embed',
  'use'
]);

/**
 * Tells whether a URL begins with a scheme, read the way a browser reads it:
 * ignoring case, and whitespace and control characters wherever they are
 * (`java\tscript:`). One pass, without backtracking.
 *
 * @param url - URL as written
 * @param prefix - Lowercase text to look for
 * @param from - Position to start reading at
 * @returns `true` when the URL begins with `prefix`
 */
const startsUrl = function (url: string, prefix: string, from: number): boolean {
  let matched = 0;
  for (let i = from, len = url.length; i < len; i++) {
    let c = url.charCodeAt(i);
    if (c <= 32 || (c >= 127 && c <= 159)) {
      continue;
    }
    if (c >= 65 && c <= 90) {
      c += 32;
    }
    if (c !== prefix.charCodeAt(matched)) {
      return false;
    }
    if (++matched === prefix.length) {
      return true;
    }
  }
  return false;
};

/**
 * Tells whether a URL runs script when followed.
 *
 * @param url - Attribute value
 * @param from - Position the URL starts at
 * @param element - Local name of the element
 * @returns `true` for `javascript:` URLs and `data:` documents
 */
const isScriptUrl = function (
  url: string,
  from: number,
  element: string
): boolean {
  // Most URLs do not begin with `j` or `d`: they are read no further
  let i = from;
  let c = url.charCodeAt(i);
  while (c <= 32 || (c >= 127 && c <= 159)) {
    c = url.charCodeAt(++i);
  }
  c |= 32;
  if (c === 106) {
    return startsUrl(url, 'javascript:', i);
  }
  return (
    c === 100 &&
    startsUrl(url, 'data:', i) &&
    (startsUrl(url, 'data:text/html', i) ||
      startsUrl(url, 'data:application/xhtml+xml', i) ||
      (FRAMES.has(element) &&
        (startsUrl(url, 'data:image/svg+xml', i) ||
          startsUrl(url, 'data:text/xml', i) ||
          startsUrl(url, 'data:application/xml', i))))
  );
};

/** Name of an attribute that is written whatever its value. */
const PLAIN = 0;
/** Name of an attribute that is never written. */
const BLOCKED = 1;
/** Name of an attribute whose value has to be read before it is written. */
const URL_NAME = 2;
/** Most attribute names whose kind is kept by {@link kindOf}. */
const KIND_CACHE_LIMIT = 256;
/** Longest name kept: the names come from the user, so both are bounded. */
const KIND_CACHE_MAX_LENGTH = 64;
/** Kinds of the names seen so far: lowercasing on every frame is slow. */
const kinds = new Map<string, number>();

/**
 * Sorts an attribute name, in any case.
 *
 * @param name - Attribute name
 * @returns `PLAIN`, `BLOCKED` (`on*`, `srcdoc`) or `URL_NAME`
 */
const kindOf = function (name: string): number {
  let kind = kinds.get(name);
  if (kind === undefined) {
    const lower = name.toLowerCase();
    kind =
      lower.startsWith('on') || lower === 'srcdoc'
        ? BLOCKED
        : URL_ATTRIBUTES.has(lower) || lower.endsWith(':href')
          ? URL_NAME
          : PLAIN;
    if (
      kinds.size < KIND_CACHE_LIMIT &&
      name.length <= KIND_CACHE_MAX_LENGTH
    ) {
      kinds.set(name, kind);
    }
  }
  return kind;
};

/**
 * Tells whether writing a URL attribute could run script: any URL of a
 * `<script>`, and script URLs elsewhere. It is asked with the very string
 * about to be written, so values built during the tween cannot get past it.
 *
 * @param node - Element about to be written
 * @param name - Attribute name, in any case
 * @param value - Value about to be written
 * @returns `true` when the write must be skipped
 */
const isScriptSink = function (
  node: Element,
  name: string,
  value: string
): boolean {
  // Local names of elements that work as such are already lowercase
  const element = node.localName;
  // The address of `<base>` decides where relative script addresses lead to
  if (
    element === 'script' ||
    element === 'base' ||
    isScriptUrl(value, 0, element)
  ) {
    return true;
  }
  // `values` of an SVG animation is a list separated by semicolons
  if (name.length === 6 && name.toLowerCase() === 'values') {
    for (let i = value.indexOf(';'); i !== -1; i = value.indexOf(';', i + 1)) {
      if (isScriptUrl(value, i + 1, element)) {
        return true;
      }
    }
  }
  return false;
};

/**
 * Tweens element attributes listed under the `attr` property. Start values
 * that are not given are read from the element.
 *
 * Attributes that run script are never written: `on*`, `srcdoc`, the URL
 * attributes of `<script>`, and `javascript:` or `data:` document URLs.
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
      const kind = kindOf(p);
      if (kind === BLOCKED) {
        continue;
      }
      // Converted once: the string checked is the string written
      const value = String(attrs[p]);
      if (kind === PLAIN || !isScriptSink(this.node, p, value)) {
        this.node.setAttribute(p, value);
      }
    }
  }
};

Plugins.attr = attr;

export default attr;
