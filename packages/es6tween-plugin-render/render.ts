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

let HYPEN_PREFIX: string | null = null;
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
  if (Property in s) {
    HYPEN_PREFIX = ''; // Modern prefix-free browsers
  } else {
    for (let i = 0, len = Prefixes.length; i < len; i++) {
      const pref = Prefixes[i] as string;
      if (pref + Property in s) {
        HYPEN_PREFIX = pref;
        break;
      }
    }
  }
}

/**
 * Adds the vendor prefix to a style property when the browser needs it.
 *
 * @param property - camelCase style property
 * @returns The prefixed property if supported, the property itself otherwise
 */
const _prefix = function (property: string): string {
  const propPrefixed =
    String(HYPEN_PREFIX) + property.charAt(0).toUpperCase() + property.substr(1);
  return s && propPrefixed in s ? propPrefixed : property;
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
const GlobalRoundProps: Record<string, true> = {
  left: true,
  top: true,
  right: true,
  bottom: true
};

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

const StaticProperty: Record<string, true> = {
  display: true,
  visibility: true,
  cssFloat: true,
  backfaceVisibility: true,
  transformStyle: true
};

const defaultTransformOrder = [
  'transformPerspective',
  'x',
  'y',
  'z',
  'scaleX',
  'scaleY',
  'scaleY',
  'scale',
  'rotateX',
  'rotateY',
  'rotateZ',
  'rotate',
  'skewX',
  'skewY',
  'skew'
];

const transformProp = _prefix('transform');
const filterProp = _prefix('filter');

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

    this._style = node.style;
    let transformOrder = options.transformOrder || defaultTransformOrder;
    const clearProps = options.clearProps;
    this.roundProps = options.roundProps;
    const originOption = options.transformOrigin;
    let transformOrigin: number[] | string | undefined = originOption;
    const isSVGNode = isSVGElement(node);
    const is3DNode = IS3D && !isSVGNode;
    const obj = Tween.object;

    if (transformOrder.length < defaultTransformOrder.length) {
      transformOrder = defaultTransformOrder.reduce(function (p, c) {
        if (p.indexOf(c) === -1) {
          p.push(c);
        }
        return p;
      }, transformOrder);
    }
    this.transformOrder = transformOrder;

    let transformOriginFunc: OriginResolver | undefined;
    let originTweenX = 0;
    let originTweenY = 0;
    const setTransformDOM = false;

    const pxsfx: Suffix = isSVGNode ? 0 : 'px';
    const degsfx: Suffix = isSVGNode ? 0 : 'deg';
    let smoothOriginPrepend = '';
    let smoothOriginAppend = '';

    const origin = !originOption && isSVGNode ? '0% 0%' : originOption;
    transformOrigin = origin;
    if (origin) {
      if (isSVGNode && node instanceof SVGGraphicsElement) {
        const bbox = node.getBBox();
        transformOriginFunc = function (part: string, i: number): number {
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
        const resolved = origin.split(' ').map(transformOriginFunc);
        transformOrigin = resolved;
        originTweenX = resolved[0] as number;
        originTweenY = resolved[1] as number;
        smoothOriginPrepend =
          'translate(' + originTweenX + ',' + originTweenY + ') ';
        smoothOriginAppend =
          'translate(' + -originTweenX + ',' + -originTweenY + ') ';
      } else if (node instanceof HTMLElement) {
        transformOriginFunc = function (part: string, i: number): number {
          if (part.indexOf('%') !== -1) {
            return (
              node[i === 0 ? 'offsetWidth' : 'offsetHeight'] *
              (parseFloat(part) / 100)
            );
          }
          return parseFloat(part);
        };
        const orig = origin.split(' ').map(transformOriginFunc);
        node.style.transformOrigin = origin;
        originTweenX = orig[0] as number;
        originTweenY = orig[1] as number;
        if (is3DNode) {
          smoothOriginPrepend =
            'translate3d(' +
            originTweenX +
            pxsfx +
            ',' +
            originTweenY +
            pxsfx +
            ', 0px) ';
        } else {
          smoothOriginPrepend =
            'translate(' +
            originTweenX +
            pxsfx +
            ',' +
            originTweenY +
            pxsfx +
            ') ';
        }
      }
      this.transformOrigin = transformOrigin;
      this.transformOriginFunc = transformOriginFunc;
    }
    this.originTweenX = originTweenX;
    this.originTweenY = originTweenY;
    this.is3DNode = is3DNode;
    this.isSVGNode = isSVGNode;
    this.pxsfx = pxsfx;
    this.degsfx = degsfx;
    this.setTransformDOM = setTransformDOM;
    this.smoothOriginPrepend = smoothOriginPrepend;
    this.smoothOriginAppend = smoothOriginAppend;
    this.clearProps = clearProps;

    const style: StyleBag = node.style as CSSStyleDeclaration & StyleBag;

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
    for (const prop in StaticProperty) {
      if (!(prop in node.style)) {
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
      style[_prefix('transformOrigin')] = transformOrigin;
    }
    return this;
  },
  setOrigin(origin: string): PluginTween<RenderState> {
    const transformOriginFunc = this.transformOriginFunc;
    if (!transformOriginFunc) {
      return this;
    }
    const pxsfx = this.pxsfx;
    const orig = origin.split(' ').map(transformOriginFunc);
    const newX = orig[0] as number;
    const newY = orig[1] as number;
    if (this.isSVGNode) {
      const current = Array.isArray(this.transformOrigin)
        ? this.transformOrigin
        : [0, 0];
      const oldX = current[0] as number;
      const oldY = current[1] as number;
      const diffX = newX - oldX;
      const diffY = newY - oldY;
      const xOrig = oldX + diffX;
      const yOrig = oldY + diffY;
      this.transformOrigin = [xOrig, yOrig];
      this.originTweenX = newX + Math.abs(xOrig - oldX);
      this.originTweenY = newY + Math.abs(yOrig - oldY);
      this.smoothOriginPrepend =
        'translate(' + this.originTweenX + ',' + this.originTweenY + ')';
      this.smoothOriginAppend = 'translate(' + -xOrig + ',' + -yOrig + ')';
    } else {
      this.originTweenX += newX;
      this.originTweenY += newY;
      this.transformOrigin = origin;
      this.setTransformDOM = false;
      if (this.is3DNode) {
        this.smoothOriginPrepend =
          'translate3d( ' +
          this.originTweenX +
          pxsfx +
          ',' +
          this.originTweenY +
          pxsfx +
          ',0px)';
      } else {
        this.smoothOriginPrepend =
          'translate(' +
          this.originTweenX +
          pxsfx +
          ',' +
          this.originTweenY +
          pxsfx +
          ')';
      }
    }
    return this;
  },
  translateDecimal: 10,
  rotateDecimal: 100,
  scaleDecimal: 1000,
  defPx: '0px',
  def: function (v: unknown, u: Suffix, d: Suffix): unknown {
    return !v ? d : typeof v === 'number' ? v + String(u) : v;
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
    let transform: string | undefined;
    let cssFilter: string | undefined;
    let translateSet = false;
    const trd = 10;
    const rtd = 100;
    const std = 1000;
    const defpx: Suffix = pxsfx === 0 ? 0 : 0 + pxsfx;
    const def = CSSPlugin.def;

    for (const p in style) {
      let value: unknown = style[p];
      if (typeof value === 'number') {
        let n: number = value;
        if (
          (roundProps && roundProps.indexOf(p) !== -1) ||
          GlobalRoundProps[p]
        ) {
          n = n | 0;
        }
        if (p === 'x' || p === 'y' || p === 'z') {
          n = ((n * trd) | 0) / trd;
        } else if (
          p === 'scale' ||
          p === 'scaleX' ||
          p === 'scaleY' ||
          p === 'scaleZ'
        ) {
          n = ((n * std) | 0) / std;
        } else if (p === 'rotate' || p === 'rotateZ') {
          n = ((n * rtd) | 0) / rtd;
        }
        if (n !== value) {
          value = style[p] = n;
        }
      }
      if (Plugins[p] || TransformProps[p] || ExceptedProperty[p]) {
        continue;
      } else if (FilterProps[p]) {
        cssFilter = cssFilter || '';
        cssFilter += p + '(' + String(value) + ') ';
      } else if (ScrollProperty[p]) {
        node[p as 'scrollTop' | 'scrollLeft'] = Number(value);
      } else if (AttrProperty[p]) {
        node.setAttribute(p, String(value));
      } else if (p.indexOf('--') === 0 && _isSetPropertySupported) {
        _style.setProperty(p, String(value));
      } else {
        _style[p] = value;
      }
    }

    for (let i = 0; i < orderLen; i++) {
      const p = transformOrder[i] as string;
      if (style[p] !== undefined) {
        transform = transform || '';
        if (p === 'x' || p === 'y' || p === 'z') {
          if (!translateSet) {
            transform += is3DNode
              ? 'translate3d(' +
                String(def(style.x, pxsfx, defpx)) +
                ',' +
                String(def(style.y, pxsfx, defpx)) +
                ',' +
                String(def(style.z, pxsfx, defpx)) +
                ') '
              : 'translate(' +
                String(def(style.x, pxsfx, defpx)) +
                ',' +
                String(def(style.y, pxsfx, defpx)) +
                ') ';
            translateSet = true;
          }
        } else if (
          p === 'scale' ||
          p === 'scaleX' ||
          p === 'scaleY' ||
          p === 'scaleZ'
        ) {
          const scaleX = String(
            style.scaleX !== undefined
              ? style.scaleX
              : style.scale !== undefined
                ? style.scale
                : 1
          );
          const scaleY = String(
            style.scaleY !== undefined
              ? style.scaleY
              : style.scale !== undefined
                ? style.scale
                : 1
          );
          const scaleZ = String(
            style.scaleZ !== undefined
              ? style.scaleZ
              : style.scale !== undefined
                ? style.scale
                : 1
          );
          transform += is3DNode
            ? 'scale3d(' + scaleX + ',' + scaleY + ',' + scaleZ + ') '
            : 'scale(' + scaleX + ',' + scaleY + ') ';
        } else if (p === 'transformPerspective') {
          transform += 'perspective(' + String(style[p]) + ') ';
        } else if (p === 'rotate' || p === 'rotateZ') {
          const rotateValue = style[p];
          transform +=
            p +
            '(' +
            (typeof rotateValue === 'number'
              ? degsfx === 0
                ? String(rotateValue + degsfx)
                : rotateValue + degsfx
              : String(rotateValue)) +
            ') ';
        } else {
          transform += p + '(' + String(style[p]) + ') ';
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
