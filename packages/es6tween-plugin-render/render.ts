/*!
 * @name CSS Renderer Plugin
 * @description CSS Rendering with full-power of JavaScript, no fail...
 * @license MIT-License
 * @requires: es6-tween core files for running this plugin
 */
import {
  Plugins,
  Tween,
  type PluginTween,
  type TweenContainer,
  type TweenRenderer
} from 'es6-tween';

/** Bag of tweened properties, by name. */
type Props = Record<string, unknown>;

/**
 * `CSSStyleDeclaration` accepts any camelCase property by name; this is the
 * view used to write them dynamically.
 */
type StyleBag = Record<string, unknown>;

/** Unit suffix: `0` means "no unit" (SVG). */
type Suffix = string | 0;

/**
 * Resolves one part of a transform origin (`"50%"`, `"10px"`) to user units.
 *
 * @param origin - Part of the origin
 * @param i - `0` for the horizontal part, `1` for the vertical one
 * @returns The resolved part
 */
type OriginResolver = (origin: string, i: number) => number;

/** Options the renderer reads from the target values of a tween. */
export interface RenderOptions {
  /** Order in which transform functions are written */
  transformOrder?: string[];
  /** Styles or attributes to remove when the tween completes */
  clearProps?: string[];
  /** Properties whose values are rounded to integers */
  roundProps?: string[];
  /** Transform origin as `"x y"`: pixels or percentages */
  transformOrigin?: string;
}

/** What the renderer needs from, and keeps on, the tween. */
export interface RenderState {
  /** Element being rendered */
  node: HTMLElement | SVGElement;
  /** Object holding the tweened values */
  object: Props;
  /** Style of the element */
  _style: CSSStyleDeclaration;
  /** Properties whose values are rounded to integers */
  roundProps: string[] | undefined;
  /** Order in which transform functions are written */
  transformOrder: string[];
  /** Transform origin: resolved `[x, y]` for SVG, the raw string for HTML */
  transformOrigin: number[] | string | undefined;
  /** Resolver of origin parts for this node */
  transformOriginFunc: OriginResolver | undefined;
  /** Resolved horizontal origin */
  originTweenX: number;
  /** Resolved vertical origin */
  originTweenY: number;
  /** 3D transforms are supported and applicable */
  is3DNode: boolean;
  /** The node is an SVG element */
  isSVGNode: boolean;
  /** Unit of translations */
  pxsfx: Suffix;
  /** Unit of rotations */
  degsfx: Suffix;
  /** Reserved */
  setTransformDOM: boolean;
  /** Translation that moves the origin in place, written before the transform */
  smoothOriginPrepend: string;
  /** Translation that moves the origin back, written after the transform */
  smoothOriginAppend: string;
  /** Styles or attributes to remove when the tween completes */
  clearProps: string[] | undefined;
}

/** The renderer: `Tween.Renderer` hooks plus its own helpers. */
export interface CSSRenderer extends TweenRenderer<RenderState> {
  /**
   * Changes the transform origin of a running tween.
   *
   * @param origin - New origin as `"x y"`
   * @returns The tween
   */
  setOrigin(
    this: PluginTween<RenderState>,
    origin: string
  ): PluginTween<RenderState>;
  /** Rounding factor of translations */
  translateDecimal: number;
  /** Rounding factor of rotations */
  rotateDecimal: number;
  /** Rounding factor of scales */
  scaleDecimal: number;
  /** Default length */
  defPx: string;
  /**
   * Formats a transform value.
   *
   * @param v - Value to format
   * @param u - Unit appended to numbers
   * @param d - Fallback used when the value is missing or zero
   * @returns The formatted value
   */
  def(v: unknown, u: Suffix, d: Suffix): unknown;
}

// Some variables to be working correctly

// Get prefix
const doc: Document | undefined =
  typeof document !== 'undefined' ? document : undefined;

let HYPEN_PREFIX = '';
const Prefixes = ['Webkit', 'Moz', 'Ms', 'ms', 'O'];
const Property = 'Transform';
let _isSetPropertySupported = false;
let s: CSSStyleDeclaration | undefined;
if (!doc || !doc.createElement) {
  HYPEN_PREFIX = 'Webkit'; // It should be Webkit/V8 as it's Node.js
} else {
  const el = doc.createElement('div');
  s = el.style;
  _isSetPropertySupported =
    'setProperty' in s && typeof s.setProperty === 'function';
  for (let i = 0, len = Prefixes.length; i < len; i++) {
    const pref = Prefixes[i] as string;
    if (pref + Property in s) {
      HYPEN_PREFIX = pref;
      break;
    }
  }
}

/**
 * Adds the vendor prefix to a style property when the browser needs it.
 *
 * The plain name wins: browsers keep `Webkit` aliases of standard properties,
 * and the tweened values are renamed to the name returned here.
 *
 * @param property - camelCase style property
 * @returns The prefixed property if only that one is supported, the property
 * itself otherwise
 */
const computePrefix = function (property: string): string {
  if (!s || property in s) {
    return property;
  }
  const propPrefixed =
    HYPEN_PREFIX + property.charAt(0).toUpperCase() + property.substr(1);
  return propPrefixed in s ? propPrefixed : property;
};

/** `prefixCache` is emptied when it reaches this many entries. */
const PREFIX_CACHE_LIMIT = 512;
/** Longer names are not cached, so the cache cannot retain large strings. */
const PREFIX_CACHE_MAX_NAME = 64;

/**
 * Results of `computePrefix`, by property. They depend only on the prefix
 * and the probe style, both fixed once this module is evaluated. The names
 * come from the user, hence the limits above.
 */
const prefixCache: Map<string, string> = new Map();

/**
 * Adds the vendor prefix to a style property when the browser needs it,
 * computing it once per property name.
 *
 * @param property - camelCase style property
 * @returns The prefixed property if only that one is supported, the property
 * itself otherwise
 */
const _prefix = function (property: string): string {
  let prefixed = prefixCache.get(property);
  if (prefixed === undefined) {
    prefixed = computePrefix(property);
    if (property.length <= PREFIX_CACHE_MAX_NAME) {
      if (prefixCache.size >= PREFIX_CACHE_LIMIT) {
        prefixCache.clear();
      }
      prefixCache.set(property, prefixed);
    }
  }
  return prefixed;
};

// Check SVG Elem
const hasSVGSupport = typeof window !== 'undefined' && !!window.SVGElement;

/**
 * Tells whether a node is an SVG element.
 *
 * @param node - Node to test
 * @returns `true` for SVG elements
 */
const isSVGElement = function (node: Element): node is SVGElement {
  return hasSVGSupport && node instanceof SVGElement;
};

// Check 3D support for CSS3 Transform
const IS3D = !!s && _prefix('perspective') in s;

// Performance Optimization
const GlobalRoundProps = ['left', 'top', 'right', 'bottom'];

const TransformProps: Record<string, true> = {
  x: true,
  y: true,
  z: true,
  translate: true,
  translate3d: true,
  scale: true,
  scaleX: true,
  scaleY: true,
  scaleZ: true,
  scale3d: true,
  rotateX: true,
  rotateY: true,
  rotateZ: true,
  rotate: true,
  skew: true,
  skewX: true,
  skewY: true,
  transformPerspective: true
};

const FilterProps: Record<string, 1> = {
  grayscale: 1,
  brightness: 1,
  sepia: 1,
  invert: 1,
  saturate: 1,
  contrast: 1,
  blur: 1,
  'hue-rotate': 1,
  'drop-shadow': 1
};

const ExceptedProperty: Record<string, true> = {
  transformOrder: true,
  clearProps: true,
  roundProps: true,
  decimalProps: true,
  transformOrigin: true
};

const AttrProperty: Record<string, true> = {
  d: true,
  points: true,
  x1: true,
  y1: true,
  x2: true,
  y2: true,
  r: true,
  rx: true,
  ry: true,
  cx: true,
  cy: true,
  stopColor: true
};

const ScrollProperty: Record<string, true> = {
  scrollTop: true,
  scrollLeft: true
};

const StaticProperty = [
  'display',
  'visibility',
  'cssFloat',
  'backfaceVisibility',
  'transformStyle'
];

/**
 * Names every object inherits. None is a style, an attribute or a transform
 * function, and writing one could replace the prototype of a style.
 */
const ObjectMembers: ReadonlySet<string> = new Set(
  Object.getOwnPropertyNames(Object.prototype)
);

/**
 * Tells whether a plug-in of its own takes care of a property.
 *
 * @param p - Property name
 * @returns `true` for registered plug-ins, `false` for inherited members
 */
const hasPlugin = function (p: string): boolean {
  // The plain lookup first: most properties have no plug-in
  return !!Plugins[p] && Object.prototype.hasOwnProperty.call(Plugins, p);
};

/** What `update()` does with a property that is not a plugin. */
type PropKind = 1 | 2 | 3 | 4 | 5;
/** `PropKind`: skipped (transform functions and renderer options). */
const KIND_SKIP = 1;
/** `PropKind`: CSS filter function. */
const KIND_FILTER = 2;
/** `PropKind`: scroll position of the node. */
const KIND_SCROLL = 3;
/** `PropKind`: SVG attribute. */
const KIND_ATTR = 4;
/**
 * `PropKind`: the `perspective` style. Only its `Webkit` alias takes a number
 * without a unit, so numbers get one.
 */
const KIND_PERSPECTIVE = 5;

/**
 * Builds a prototype-less lookup table.
 *
 * @param entries - Pairs of property name and value
 * @returns The table: only the listed names are present
 */
const table = function <V>(entries: [string, V][]): Record<string, V> {
  const out: Record<string, V> = Object.create(null) as Record<string, V>;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i] as [string, V];
    out[entry[0]] = entry[1];
  }
  return out;
};

/**
 * Kind of every property `update()` does not write as a plain style, so one
 * lookup replaces the chain `TransformProps`, `ExceptedProperty`,
 * `FilterProps`, `ScrollProperty`, `AttrProperty`. Members of
 * `Object.prototype` are listed as skipped, so they are never written.
 */
const PropKinds: Record<string, PropKind> = table<PropKind>(
  ([] as [string, PropKind][]).concat(
    Array.from(ObjectMembers, (k): [string, PropKind] => [k, KIND_SKIP]),
    Object.keys(TransformProps).map((k): [string, PropKind] => [k, KIND_SKIP]),
    Object.keys(ExceptedProperty).map((k): [string, PropKind] => [
      k,
      KIND_SKIP
    ]),
    Object.keys(FilterProps).map((k): [string, PropKind] => [k, KIND_FILTER]),
    Object.keys(ScrollProperty).map((k): [string, PropKind] => [
      k,
      KIND_SCROLL
    ]),
    Object.keys(AttrProperty).map((k): [string, PropKind] => [k, KIND_ATTR]),
    [['perspective', KIND_PERSPECTIVE]]
  )
);

/**
 * Rounding factor of the transform values `update()` rounds:
 * translations to 1/10, rotations to 1/100, scales to 1/1000.
 */
const RoundFactors: Record<string, number> = table<number>([
  ['x', 10],
  ['y', 10],
  ['z', 10],
  ['scale', 1000],
  ['scaleX', 1000],
  ['scaleY', 1000],
  ['scaleZ', 1000],
  ['rotate', 100],
  ['rotateZ', 100]
]);

/** Integers from here on have no fraction left to cut. */
const NO_FRACTION = 2 ** 53;

/**
 * Cuts a number to a fixed number of decimals, towards zero.
 *
 * @param n - Number to cut; `NaN` and infinities become `0`
 * @param factor - `1` for integers, `10` for one decimal, ...
 * @returns The number without its further decimals
 */
const truncate = function (n: number, factor: number): number {
  const scaled = n * factor;
  if (scaled < 2147483648 && scaled > -2147483649) {
    return (scaled | 0) / factor;
  }
  // `| 0` would wrap around
  if (Math.abs(scaled) < NO_FRACTION) {
    return Math.trunc(scaled) / factor;
  }
  return Number.isFinite(n) ? n : 0;
};

/** Mask of the rounding-factor code in a property descriptor. */
const DESC_FACTOR = 3;
/** Shift of the `PropKind` (0: plain style) in a property descriptor. */
const DESC_KIND_SHIFT = 2;
/** Mask of the `PropKind` once shifted. */
const DESC_KIND = 7;
/** Descriptor bit: the name starts with `--` (custom property). */
const DESC_CUSTOM = 32;
/** Descriptor bit: rounded to an integer. */
const DESC_INTEGER = 64;
/**
 * Descriptor bit: a transform function written from its own value, which the
 * unrolled default-order path does not know.
 */
const DESC_WHOLE = 128;
/** Rounding factor by factor code (`0`: not rounded). */
const DESC_FACTORS: readonly number[] = [0, 10, 100, 1000];

/**
 * Packs what the tables above say about a property name.
 *
 * @param p - Property name listed in one of the tables
 * @returns The descriptor bits
 */
const describeKnownProp = function (p: string): number {
  const factor = RoundFactors[p];
  const kind = PropKinds[p];
  return (
    (factor === undefined ? 0 : DESC_FACTORS.indexOf(factor)) |
    ((kind === undefined ? 0 : kind) << DESC_KIND_SHIFT) |
    (GlobalRoundProps.includes(p) ? DESC_INTEGER : 0) |
    (p === 'translate' || p === 'translate3d' || p === 'scale3d'
      ? DESC_WHOLE
      : 0)
  );
};

/**
 * Descriptors of the property names listed in the tables above. Filled once,
 * here: names given by the user are looked up but never added, so it cannot
 * grow. A `Map` has no inherited entries (`constructor`, `toString`, ...).
 */
const knownProps: ReadonlyMap<string, number> = new Map(
  Object.keys(PropKinds)
    .concat(Object.keys(RoundFactors), GlobalRoundProps)
    .map((p): [string, number] => [p, describeKnownProp(p)])
);

/**
 * Descriptor of a property name: what `update()` does with it.
 *
 * @param p - Property name
 * @returns The descriptor bits (`DESC_*`); `0` is a plain style
 */
const propDescriptor = function (p: string): number {
  const desc = knownProps.get(p);
  return desc !== undefined ? desc : p.startsWith('--') ? DESC_CUSTOM : 0;
};

/**
 * Makes a default transform order. Each tween gets one of its own, as it is
 * exposed as `tween.transformOrder`; a literal is much cheaper than `slice()`.
 *
 * @returns The names of the transform functions, in the order they are written
 */
const newDefaultOrder = function (): string[] {
  return [
  'transformPerspective',
  'x',
  'y',
  'z',
  'translate',
  'translate3d',
  'scaleX',
  'scaleY',
  'scaleZ',
  'scale',
  'scale3d',
  'rotateX',
  'rotateY',
  'rotateZ',
  'rotate',
  'skewX',
  'skewY',
  'skew'
];
};

/** The default order, to complete and recognise others with; never written. */
const defaultTransformOrder: readonly string[] = newDefaultOrder();

/**
 * An order shorter than this is completed with the default functions it does
 * not name; a longer one is taken as the whole list.
 */
const COMPLETE_ORDER_BELOW = 15;

/**
 * Most entries read from an order given by the user. Every frame goes through
 * all of them, and `{"transformOrder[99999]": "x"}` is a very long list.
 */
const MAX_ORDER = 64;

/**
 * Tells whether an order is the default order. Each tween has a copy of its
 * own, exposed as `tween.transformOrder`, so it may have been edited.
 *
 * @param order - Transform order of the tween
 * @returns `true` when `update()` may use its unrolled default-order path
 */
const isDefaultOrder = function (order: string[]): boolean {
  const len = defaultTransformOrder.length;
  if (order.length !== len) {
    return false;
  }
  for (let i = 0; i < len; i++) {
    if (order[i] !== defaultTransformOrder[i]) {
      return false;
    }
  }
  return true;
};

/**
 * Builds the perspective function of a transform. The standard `transform`
 * needs a unit here; only `WebkitTransform` does without.
 *
 * @param value - Tweened `transformPerspective`
 * @param pxsfx - Unit of lengths
 * @returns The perspective, followed by a space
 */
const perspectivePart = function (value: unknown, pxsfx: Suffix): string {
  return (
    'perspective(' +
    (typeof value === 'number' && pxsfx !== 0 ? value + pxsfx : String(value)) +
    ') '
  );
};

/**
 * Builds the translation function of a transform.
 *
 * @param x - Tweened `x`
 * @param y - Tweened `y`
 * @param z - Tweened `z`
 * @param is3DNode - Write `translate3d()` instead of `translate()`
 * @param pxsfx - Unit of translations
 * @returns The translation, followed by a space
 */
const translatePart = function (
  x: unknown,
  y: unknown,
  z: unknown,
  is3DNode: boolean,
  pxsfx: Suffix
): string {
  const def = CSSPlugin.def;
  const defpx: Suffix = pxsfx === 0 ? 0 : 0 + pxsfx;
  const xy =
    String(def(x, pxsfx, defpx)) + ',' + String(def(y, pxsfx, defpx));
  return is3DNode
    ? 'translate3d(' + xy + ',' + String(def(z, pxsfx, defpx)) + ') '
    : 'translate(' + xy + ') ';
};

/**
 * Builds the scale function of a transform. `scale` stands in for every axis
 * without a value of its own and is formatted once for all of them.
 *
 * @param scale - Tweened `scale`
 * @param scaleX - Tweened `scaleX`
 * @param scaleY - Tweened `scaleY`
 * @param scaleZ - Tweened `scaleZ`
 * @param is3DNode - Write `scale3d()` instead of `scale()`
 * @returns The scale, followed by a space
 */
const scalePart = function (
  scale: unknown,
  scaleX: unknown,
  scaleY: unknown,
  scaleZ: unknown,
  is3DNode: boolean
): string {
  const shared =
    scaleX === undefined || scaleY === undefined || scaleZ === undefined
      ? String(scale !== undefined ? scale : 1)
      : '';
  const x = scaleX !== undefined ? String(scaleX) : shared;
  const y = scaleY !== undefined ? String(scaleY) : shared;
  const z = scaleZ !== undefined ? String(scaleZ) : shared;
  return is3DNode
    ? 'scale3d(' + x + ',' + y + ',' + z + ') '
    : 'scale(' + x + ',' + y + ') ';
};

/**
 * Builds a `translate()`, `translate3d()` or `scale3d()` function from a value
 * holding all of its arguments.
 *
 * @param p - Name of the function
 * @param value - Its tweened value
 * @param pxsfx - Unit of lengths, `0` for SVG
 * @returns The function followed by a space; nothing when it would be invalid
 * and so make the browser drop the whole transform
 */
const wholePart = function (p: string, value: unknown, pxsfx: Suffix): string {
  // SVG knows neither 3D function
  if (pxsfx === 0 && p !== 'translate') {
    return '';
  }
  if (typeof value !== 'number') {
    return p + '(' + String(value) + ') ';
  }
  // One number is a whole `translate()` only
  return p === 'translate'
    ? 'translate(' + (pxsfx === 0 ? String(value) : value + pxsfx) + ') '
    : '';
};

/**
 * Builds a `rotate()` or `rotateZ()` function of a transform.
 *
 * @param p - `"rotate"` or `"rotateZ"`
 * @param rotateValue - Its tweened value
 * @param degsfx - Unit of rotations
 * @returns The rotation, followed by a space
 */
const rotatePart = function (
  p: string,
  rotateValue: unknown,
  degsfx: Suffix
): string {
  return (
    p +
    '(' +
    (typeof rotateValue === 'number'
      ? degsfx === 0
        ? String(rotateValue + degsfx)
        : rotateValue + degsfx
      : String(rotateValue)) +
    ') '
  );
};

const transformProp = _prefix('transform');
const filterProp = _prefix('filter');
const transformOriginProp = _prefix('transformOrigin');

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
 * Writes the `transform-origin` style of a node.
 *
 * @param node - Element being rendered
 * @param origin - Origin as the user gave it
 */
const writeOriginStyle = function (
  node: HTMLElement | SVGElement,
  origin: string
): void {
  const style: StyleBag = styleOf(node) as CSSStyleDeclaration & StyleBag;
  style[transformOriginProp] = origin;
};

/** Origin keywords, as the percentages they stand for. */
const ORIGIN_KEYWORDS: ReadonlyMap<string, string> = new Map([
  ['left', '0%'],
  ['top', '0%'],
  ['center', '50%'],
  ['right', '100%'],
  ['bottom', '100%']
]);

/**
 * Splits an origin into its horizontal and vertical parts, reading it as CSS
 * does: keywords, `top left` in either order, and `50%` for a missing part.
 *
 * @param origin - Origin as the user gave it
 * @returns The two parts, keywords replaced by percentages
 */
const splitOrigin = function (origin: string): [x: string, y: string] {
  const words = origin.trim().split(/\s+/, 2);
  let x = (words[0] as string).toLowerCase();
  let y = words[1] === undefined ? 'center' : words[1].toLowerCase();
  // `top` and `bottom` name the vertical part wherever they stand
  if (x === 'top' || x === 'bottom' || y === 'left' || y === 'right') {
    const first = x;
    x = y;
    y = first;
  }
  return [ORIGIN_KEYWORDS.get(x) ?? x, ORIGIN_KEYWORDS.get(y) ?? y];
};

/** Origin of SVG elements that were given none. */
const SVG_ORIGIN = '0% 0%';

/**
 * Builds the resolver of origin parts for a node.
 *
 * @param node - Element being rendered
 * @param isSVGNode - The node is an SVG element
 * @returns The resolver; `undefined` for nodes without a box of their own
 */
const originResolver = function (
  node: HTMLElement | SVGElement,
  isSVGNode: boolean
): OriginResolver | undefined {
  if (isSVGNode && node instanceof SVGGraphicsElement) {
    const bbox = node.getBBox();
    return function (part: string, i: number): number {
      if (part.indexOf('px') !== -1) {
        return bbox[i === 0 ? 'x' : 'y'] + parseFloat(part);
      } else if (part.indexOf('%') !== -1) {
        return (
          bbox[i === 0 ? 'x' : 'y'] +
          bbox[i === 0 ? 'width' : 'height'] * (parseFloat(part) / 100)
        );
      }
      return parseFloat(part);
    };
  }
  if (node instanceof HTMLElement) {
    return function (part: string, i: number): number {
      if (part.indexOf('%') !== -1) {
        return (
          node[i === 0 ? 'offsetWidth' : 'offsetHeight'] *
          (parseFloat(part) / 100)
        );
      }
      return parseFloat(part);
    };
  }
  return undefined;
};

/**
 * Makes `origin` the transform origin of a tween, whatever it was before:
 * starting with an origin and changing to it later give the same frames.
 *
 * @param state - Renderer state of the tween
 * @param origin - Origin as `"x y"`
 * @param resolve - Resolver of origin parts for the node
 */
const applyOrigin = function (
  state: RenderState,
  origin: string,
  resolve: OriginResolver
): void {
  // Nearly every SVG tween has the default: not worth splitting each time
  const parts = origin === SVG_ORIGIN ? null : splitOrigin(origin);
  // A part that is no length (`inherit`, a typo) moves nothing: `NaN` would
  // make the browser drop the whole transform
  const x = resolve(parts ? parts[0] : '0%', 0) || 0;
  const y = resolve(parts ? parts[1] : '0%', 1) || 0;
  const pxsfx = state.pxsfx;
  state.originTweenX = x;
  state.originTweenY = y;
  if (state.isSVGNode) {
    state.transformOrigin = [x, y];
    state.smoothOriginPrepend = 'translate(' + x + ',' + y + ') ';
    state.smoothOriginAppend = 'translate(' + -x + ',' + -y + ') ';
    return;
  }
  state.transformOrigin = origin;
  state.smoothOriginPrepend = state.is3DNode
    ? 'translate3d(' + x + pxsfx + ',' + y + pxsfx + ', 0px) '
    : 'translate(' + x + pxsfx + ',' + y + pxsfx + ') ';
  writeOriginStyle(state.node, origin);
};

/**
 * Containers handed over by the core are viewed as plain property bags.
 *
 * @param container - Start values, end values or the tweened object
 * @returns The same container, viewed as a property bag
 */
const props = (container: TweenContainer): Props => container as Props;

/**
 * Renders the tweened values of node-bound tweens as CSS styles, transforms,
 * filters, SVG attributes and scroll positions.
 *
 * Importing the module registers it as `Tween.Renderer`.
 *
 * @example
 * ```ts
 * import { Tween } from 'es6-tween';
 * import 'es6tween-plugin-render';
 *
 * new Tween(node, { x: 0, opacity: 1 })
 *   .to({ x: 200, opacity: 0.5, transformOrigin: '50% 50%' }, 1000)
 *   .start();
 * ```
 */
const CSSPlugin: CSSRenderer = {
  /**
   * Prepares the node: resolves the transform origin, prefixes properties
   * and applies static styles.
   *
   * @param _currentObject - Object being tweened (read from the tween)
   * @param startValues - Prepared start values
   * @param endValues - Prepared end values
   * @returns `false` when there is nothing to render, the tween otherwise
   */
  init(
    _currentObject: TweenContainer | null | undefined,
    startValues: TweenContainer,
    endValues: TweenContainer | null
  ): false | PluginTween<RenderState> {
    const Tween = this;
    const node = Tween.node;

    if (!node || !endValues) {
      return false;
    }

    const Start = props(startValues);
    const End = props(endValues);
    const options: RenderOptions = End;

    this._style = styleOf(node);
    // Options from JSON can be anything: `{"length": 1e13}` in place of a list
    // would keep a frame busy for ever, other values throw in every frame
    const { transformOrder: order, clearProps: cleared, roundProps } = options;
    const givenOrder = Array.isArray(order)
      ? order.slice(0, MAX_ORDER)
      : undefined;
    const clearProps = Array.isArray(cleared) ? cleared : undefined;
    this.roundProps =
      Array.isArray(roundProps) || typeof roundProps === 'string'
        ? roundProps
        : undefined;
    // `0` and `null` are written to the style as they are
    const { transformOrigin: givenOrigin } = options;
    const originOption =
      typeof givenOrigin === 'string' || !givenOrigin ? givenOrigin : undefined;
    const isSVGNode = isSVGElement(node);
    const is3DNode = IS3D && !isSVGNode;
    const obj = Tween.object;

    // Always a list of this tween's own: it is exposed, and the given array
    // belongs to the caller
    let transformOrder: string[];
    if (!givenOrder) {
      transformOrder = newDefaultOrder();
    } else if (givenOrder.length < COMPLETE_ORDER_BELOW) {
      transformOrder = defaultTransformOrder.reduce<string[]>(function (p, c) {
        if (p.indexOf(c) === -1) {
          p.push(c);
        }
        return p;
      }, givenOrder);
    } else {
      transformOrder = givenOrder;
    }
    this.transformOrder = transformOrder;

    let transformOriginFunc: OriginResolver | undefined;
    const setTransformDOM = false;

    const pxsfx: Suffix = isSVGNode ? 0 : 'px';
    const degsfx: Suffix = isSVGNode ? 0 : 'deg';

    const origin = !originOption && isSVGNode ? SVG_ORIGIN : originOption;
    if (origin) {
      transformOriginFunc = originResolver(node, isSVGNode);
      this.transformOrigin = origin;
      this.transformOriginFunc = transformOriginFunc;
    }
    this.originTweenX = 0;
    this.originTweenY = 0;
    this.is3DNode = is3DNode;
    this.isSVGNode = isSVGNode;
    this.pxsfx = pxsfx;
    this.degsfx = degsfx;
    this.setTransformDOM = setTransformDOM;
    this.smoothOriginPrepend = '';
    this.smoothOriginAppend = '';
    this.clearProps = clearProps;
    if (origin && transformOriginFunc) {
      applyOrigin(this, origin, transformOriginFunc);
    } else if (origin !== undefined) {
      // SVG elements without a box of their own are left to the browser, and
      // an empty origin clears the style
      writeOriginStyle(node, origin);
    }

    const style: StyleBag = styleOf(node) as CSSStyleDeclaration & StyleBag;

    for (const prop in obj) {
      const prefProp = _prefix(prop);
      if (prop !== prefProp) {
        const vs = Start[prop];
        const ve = End[prop];
        const vb = obj[prop];
        Start[prop] = null;
        obj[prop] = null;
        Start[prefProp] = vs;
        obj[prefProp] = vb;
        delete Start[prop];
        delete obj[prop];
        if (prop in End) {
          End[prefProp] = ve;
          End[prop] = null;
          delete End[prop];
        }
      }
    }
    for (const prop of StaticProperty) {
      if (!(prop in style)) {
        continue;
      }
      if (Start[prop] !== undefined) {
        style[_prefix(prop)] = Start[prop];
        Start[prop] = null;
        delete Start[prop];
      }
      if (End[prop] !== undefined) {
        style[_prefix(prop)] = End[prop];
        End[prop] = null;
        delete End[prop];
      }
    }
    return this;
  },
  setOrigin(origin: string): PluginTween<RenderState> {
    let transformOriginFunc = this.transformOriginFunc;
    if (!transformOriginFunc) {
      // A tween started without an origin has no resolver yet. One that has
      // not started does not know its node's units
      if (this.pxsfx === undefined) {
        return this;
      }
      transformOriginFunc = originResolver(this.node, this.isSVGNode);
      if (!transformOriginFunc) {
        return this;
      }
      this.transformOriginFunc = transformOriginFunc;
    }
    applyOrigin(this, origin, transformOriginFunc);
    return this;
  },
  translateDecimal: 10,
  rotateDecimal: 100,
  scaleDecimal: 1000,
  defPx: '0px',
  def: function (v: unknown, u: Suffix, d: Suffix): unknown {
    if (!v || typeof v !== 'number') {
      return v || d;
    }
    // Without a unit the number stands alone: appending `0` turned 5 into 50.
    // `String(u)`, although `u` is a string: 10% faster frames on Bun
    return u === 0 ? String(v) : v + String(u);
  },
  /**
   * Writes the current values to the node.
   *
   * @param object - Object holding the interpolated values
   * @param t - Linear progress within `0..1`
   */
  update(object: TweenContainer, t: number): void {
    const style = props(object);
    const roundProps = this.roundProps;
    const clearProps = this.clearProps;
    const node = this.node;
    const _style = this._style as CSSStyleDeclaration & StyleBag;
    const transformOrder = this.transformOrder;
    const is3DNode = this.is3DNode;
    const isSVGNode = this.isSVGNode;
    const pxsfx = this.pxsfx;
    const degsfx = this.degsfx;
    const smoothOriginPrepend = this.smoothOriginPrepend;
    const smoothOriginAppend = this.smoothOriginAppend;
    const orderLen = transformOrder.length;
    let transform = '';
    let cssFilter = '';
    let translateSet = false;
    let scaleSet = false;
    let hasWhole = false;

    for (const p in style) {
      let value: unknown = style[p];
      const desc = propDescriptor(p);
      if (typeof value === 'number') {
        let n: number = value;
        if (
          (desc & DESC_INTEGER) !== 0 ||
          (roundProps && roundProps.indexOf(p) !== -1)
        ) {
          n = truncate(n, 1);
        }
        const code = desc & DESC_FACTOR;
        if (code !== 0) {
          n = truncate(n, DESC_FACTORS[code] as number);
        }
        if (n !== value) {
          value = style[p] = n;
        }
      }
      if (hasPlugin(p)) {
        continue;
      }
      const kind = (desc >> DESC_KIND_SHIFT) & DESC_KIND;
      if (kind === KIND_SKIP) {
        if ((desc & DESC_WHOLE) !== 0) {
          hasWhole = true;
        }
        continue;
      } else if (kind === KIND_FILTER) {
        cssFilter += p + '(' + String(value) + ') ';
      } else if (kind === KIND_SCROLL) {
        node[p as 'scrollTop' | 'scrollLeft'] = Number(value);
      } else if (kind === KIND_ATTR) {
        node.setAttribute(p, String(value));
      } else if (kind === KIND_PERSPECTIVE) {
        _style[p] = typeof value === 'number' ? value + 'px' : value;
      } else if ((desc & DESC_CUSTOM) !== 0 && _isSetPropertySupported) {
        _style.setProperty(p, String(value));
      } else {
        _style[p] = value;
      }
    }

    if (!hasWhole && isDefaultOrder(transformOrder)) {
      // Writes what the generic loop below writes for the default order, but
      // with named loads (cheaper than keyed loads of mostly-missing names).
      const { transformPerspective, x, y, z } = style;
      if (transformPerspective !== undefined) {
        transform += perspectivePart(transformPerspective, pxsfx);
      }
      if (x !== undefined || y !== undefined || z !== undefined) {
        transform += translatePart(x, y, z, is3DNode, pxsfx);
      }
      const { scaleX, scaleY, scaleZ, scale } = style;
      if (
        scaleX !== undefined ||
        scaleY !== undefined ||
        scaleZ !== undefined ||
        scale !== undefined
      ) {
        transform += scalePart(scale, scaleX, scaleY, scaleZ, is3DNode);
      }
      const { rotateX, rotateY, rotateZ, rotate, skewX, skewY, skew } = style;
      if (rotateX !== undefined) {
        transform += 'rotateX(' + String(rotateX) + ') ';
      }
      if (rotateY !== undefined) {
        transform += 'rotateY(' + String(rotateY) + ') ';
      }
      if (rotateZ !== undefined) {
        transform += rotatePart('rotateZ', rotateZ, degsfx);
      }
      if (rotate !== undefined) {
        transform += rotatePart('rotate', rotate, degsfx);
      }
      if (skewX !== undefined) {
        transform += 'skewX(' + String(skewX) + ') ';
      }
      if (skewY !== undefined) {
        transform += 'skewY(' + String(skewY) + ') ';
      }
      if (skew !== undefined) {
        transform += 'skew(' + String(skew) + ') ';
      }
    } else {
      for (let i = 0; i < orderLen; i++) {
        const p = transformOrder[i] as string;
        if (style[p] !== undefined && !ObjectMembers.has(p)) {
          if (p === 'x' || p === 'y' || p === 'z') {
            if (!translateSet) {
              transform += translatePart(
                style.x,
                style.y,
                style.z,
                is3DNode,
                pxsfx
              );
              translateSet = true;
            }
          } else if (
            p === 'scale' ||
            p === 'scaleX' ||
            p === 'scaleY' ||
            p === 'scaleZ'
          ) {
            // One function holds every axis: a second one would scale again
            if (!scaleSet) {
              transform += scalePart(
                style.scale,
                style.scaleX,
                style.scaleY,
                style.scaleZ,
                is3DNode
              );
              scaleSet = true;
            }
          } else if (p === 'transformPerspective' || p === 'perspective') {
            transform += perspectivePart(style[p], pxsfx);
          } else if (p === 'translate' || p === 'translate3d' || p === 'scale3d') {
            transform += wholePart(p, style[p], pxsfx);
          } else if (p === 'rotate' || p === 'rotateZ') {
            transform += rotatePart(p, style[p], degsfx);
          } else {
            transform += p + '(' + String(style[p]) + ') ';
          }
        }
      }
    }

    if (transform) {
      if (isSVGNode) {
        node.setAttribute(
          'transform',
          smoothOriginPrepend + transform + smoothOriginAppend
        );
      } else {
        _style[transformProp] = smoothOriginPrepend + transform;
      }
    }
    if (cssFilter) {
      _style[filterProp] = cssFilter;
    }

    if (t === 1 && clearProps) {
      for (let i = 0, len = clearProps.length; i < len; i++) {
        const p = clearProps[i] as string;
        if (isSVGNode && node.getAttribute(p)) {
          node.removeAttribute(p);
        } else {
          _style[p] = '';
        }
      }
    }
  }
};

if (doc) {
  Tween.Renderer = CSSPlugin;
}

export default CSSPlugin;
