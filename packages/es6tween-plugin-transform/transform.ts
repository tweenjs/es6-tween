/*!
 * @name CSS and SVG Transform Plugin with CSS Transform Origin support
 * @license MIT-License
 * @requires: es6-tween core files for running this plugin
 * DEPRECATED: Use `es6tween-plugin-render` plug-in for more compatibility and performance...
 */
import { Plugins, type TweenPlugin } from 'es6-tween';

/** Unit suffix: `0` means "no unit" (SVG). */
type Suffix = string | 0;

/** Transform value: a number, or a string that already carries its unit. */
type TransformValue = number | string | undefined;

/** Transform origin as `[x, y]`: pixels or percentages. */
export type TransformOrigin = [x: number | string, y: number | string];

/** Centre of an SVG element's bounding box, shifted by the origin. */
interface OriginBox {
  x?: number;
  y?: number;
}

/** What the plugin needs from, and keeps on, the tween. */
export interface TransformState {
  /** Element being transformed */
  node: HTMLElement | SVGGraphicsElement;
  /** Object holding the tweened values */
  object: Record<string, TransformValue>;
  /** Target values of the tween */
  _valuesEnd: {
    transformOrigin?: TransformOrigin | string;
    [property: string]: unknown;
  };
  /** The node is an SVG element */
  isSVG: boolean;
  /** 3D transforms are supported and applicable */
  is3D: boolean;
  /** Unit of translations */
  pxSuffix: Suffix;
  /** Unit of rotations */
  degSuffix: Suffix;
  /** Horizontal centre of rotation (SVG) */
  cx: number;
  /** Vertical centre of rotation (SVG) */
  cy: number;
  /** Scratch box reused between calls (SVG) */
  _bbox: OriginBox;
  /** Resolved origin box (SVG) */
  bbox: OriginBox;
  /** Object the transform values are read from */
  vals: Record<string, TransformValue>;
}

const _SVGElem = typeof window !== 'undefined' && window.SVGElement;

/**
 * Resolves the transform origin of an SVG element in user units.
 *
 * @param node - SVG element
 * @param bbox - Box to write the origin into
 * @param x - Horizontal origin: pixels or a percentage of the width
 * @param y - Vertical origin: pixels or a percentage of the height
 * @returns `bbox`, holding the origin
 */
const getBBox = function (
  node: SVGGraphicsElement,
  bbox: OriginBox,
  x: number | string | undefined,
  y: number | string | undefined
): OriginBox {
  const bounds = node.getBBox();
  const left = bounds.x;
  const top = bounds.y;
  const width = bounds.width;
  const height = bounds.height;

  let ox =
    typeof x === 'number'
      ? left + x
      : typeof x === 'string' && x.indexOf('%') > -1
        ? left + width * (parseFloat(x) / 100)
        : left + width / 2;
  let oy =
    typeof y === 'number'
      ? top + y
      : typeof y === 'string' && y.indexOf('%') > -1
        ? top + height * (parseFloat(y) / 100)
        : top + height / 2;

  if (bbox.x !== undefined && bbox.y !== undefined) {
    const diffX = bbox.x - ox;
    const diffY = bbox.y - oy;

    ox += ox - diffX;
    oy += oy - diffY;
  }

  bbox.x = ox;
  bbox.y = oy;

  return bbox;
};

/**
 * Tells whether a property becomes a transform function of this plugin. A
 * `switch` finds no inherited names, and on every frame costs less than a
 * table or a `Set`.
 *
 * @param p - Property name
 * @returns `true` for the transform functions
 */
const isTransformName = function (p: string): boolean {
  switch (p) {
    case 'x':
    case 'y':
    case 'skew':
    case 'scale':
    case 'scaleX':
    case 'scaleY':
    case 'scaleZ':
    case 'scale3d':
    case 'translate':
    case 'skewX':
    case 'skewY':
    case 'translate3d':
    case 'z':
    case 'rotate':
    case 'rotateX':
    case 'rotateY':
    case 'rotateZ':
      return true;
    default:
      return false;
  }
};

/** Rounding factor of translations. */
const td = 10;
/** Rounding factor of rotations. */
const rd = 100;
/** Rounding factor of scales and skews. */
const sd = 1000;

/**
 * Builds the decimal tails of the multiples of `1 / dc`: entry `r` is the
 * text that `String((q * dc + r) / dc)` puts after the integer part `q`,
 * e.g. `'.05'` for `r = 5, dc = 100`, and `''` for `r = 0`.
 *
 * @param dc - Rounding factor, a power of ten
 * @returns One tail per remainder `0..dc - 1`
 */
const fractionTails = function (dc: number): string[] {
  const digits = String(dc).length - 1;
  const tails: string[] = [];
  for (let r = 0; r < dc; r++) {
    let text = String(r).padStart(digits, '0');
    while (text.charCodeAt(text.length - 1) === 48) {
      text = text.slice(0, -1);
    }
    tails.push(text ? '.' + text : '');
  }
  return tails;
};

/** Decimal tails of translations. */
const tdTails = fractionTails(td);
/** Decimal tails of rotations. */
const rdTails = fractionTails(rd);
/** Decimal tails of scales and skews. */
const sdTails = fractionTails(sd);

/**
 * Rounds a value and appends its unit.
 *
 * The rounded value is `n / dc` with `n` a 32-bit integer, so its shortest
 * decimal text is always the integer part `q` followed by the decimal tail of
 * the remainder `r`: both are read from integers instead of converting the
 * double, which gives the same text faster.
 *
 * @param v - Value to format
 * @param _d - Unused default
 * @param u - Unit suffix, `0` for none
 * @param dc - Rounding factor: `td`, `rd` or `sd`
 * @returns The rounded value as text, with its unit if any
 */
const vp = function (
  v: TransformValue,
  _d: number,
  u: Suffix,
  dc: number
): string {
  const tails = dc === td ? tdTails : dc === rd ? rdTails : sdTails;
  const n = (Number(v) * dc) | 0;
  let text: string;
  if (n < 0) {
    // `-n` is at most 2^31; it stays exact as a double
    const abs = -n;
    const q = (abs / dc) | 0;
    text = '-' + q + tails[abs - q * dc];
  } else {
    const q = (n / dc) | 0;
    text = '' + q + tails[n - q * dc];
  }
  return u ? text + u : text;
};

/** Origin keywords, as the percentages they stand for. */
const originKeywords: ReadonlyMap<string, string> = new Map([
  ['left', '0%'],
  ['top', '0%'],
  ['center', '50%'],
  ['right', '100%'],
  ['bottom', '100%']
]);

/**
 * Reads one part of an origin.
 *
 * @param part - Number, or text such as `'10px'`, `'50%'` or `'left'`
 * @returns Pixels as a number, percentages as text. Text that is no length is
 * left to `getBBox`, which takes the centre
 */
const readPart = function (part: number | string): number | string {
  if (typeof part !== 'string') {
    return part;
  }
  const word = originKeywords.get(part) ?? part;
  const pixels = parseFloat(word);
  return word.indexOf('%') > -1 || pixels !== pixels ? word : pixels;
};

/**
 * Reads an origin written as text (`'left top'`, `'10px 50%'`) the way CSS
 * does: `top left` in either order, the centre for a missing part.
 *
 * @param origin - Origin as text
 * @returns Pixels as numbers, percentages as text
 */
const parseOrigin = function (origin: string): TransformOrigin {
  const words = origin.trim().split(/\s+/, 2);
  let x = (words[0] as string).toLowerCase();
  let y = words[1] === undefined ? 'center' : words[1].toLowerCase();
  // `top` and `bottom` name the vertical part wherever they stand
  if (x === 'top' || x === 'bottom' || y === 'left' || y === 'right') {
    const first = x;
    x = y;
    y = first;
  }
  return [readPart(x), readPart(y)];
};

/**
 * Joins the tokens a string was split into: when the tweened object has an
 * origin as well, the core prepares both for interpolation.
 *
 * @param value - Origin, or a part of one
 * @returns The text for tokens, other values as they are
 */
const joined = function <V>(value: V): V | string {
  return Array.isArray(value) && (value as { isString?: boolean }).isString
    ? value.join('')
    : value;
};

const defOrig: TransformOrigin = ['50%', '50%'];
const transformProperty = 'transform';

/**
 * Builds a CSS/SVG transform from the tweened `x`, `y`, `z`, `rotate`,
 * `scale*` and `skew*` values. Activated by a `transform` key in the target
 * values.
 *
 * @deprecated Use `es6tween-plugin-render` instead
 * @example
 * ```ts
 * import { Tween } from 'es6-tween';
 * import 'es6tween-plugin-transform';
 *
 * new Tween(node, { x: 0, rotate: 0, transform: 0 })
 *   .to({ x: 200, rotate: 90, transform: 1 }, 1000)
 *   .start();
 * ```
 */
export const transform: TweenPlugin<TransformState> = {
  /** Detects the kind of node and resolves the transform origin. */
  init(): void {
    const node = this.node;
    const isSVG = (this.isSVG = !!_SVGElem && node instanceof _SVGElem);
    this.is3D =
      !isSVG &&
      ('perspective' in node.style || 'webkitPerspective' in node.style);
    this.pxSuffix = isSVG ? 0 : 'px';
    this.degSuffix = isSVG ? 0 : 'deg';
    // The end values belong to the caller, who may give them to more tweens:
    // they are read and left as they are
    const given: unknown = joined(this._valuesEnd.transformOrigin);
    const isText = typeof given === 'string' || typeof given === 'number';
    const origin = Array.isArray(given)
      ? (given.map(joined) as TransformOrigin)
      : given && isText
        ? String(given)
        : defOrig;
    this.cx = 0;
    this.cy = 0;
    if (node instanceof SVGGraphicsElement && isSVG) {
      this._bbox = {};
      const parts =
        typeof origin === 'object' ? origin.map(readPart) : parseOrigin(origin);
      this.bbox = getBBox(node, this._bbox, parts[0], parts[1]);
      this.cx = this._bbox.x ?? 0;
      this.cy = this._bbox.y ?? 0;
    } else {
      // Text is CSS already
      node.style.transformOrigin =
        typeof origin === 'object' ? origin.join(' ') : origin;
    }

    this.vals = this.object;
  },
  /** Writes the transform of the current values to the node. */
  update(): void {
    let transformString = '';
    const node = this.node;
    const vals = this.vals;
    const is3D = this.is3D;
    const isSVG = this.isSVG;
    const pxSuffix = this.pxSuffix;
    const degSuffix = this.degSuffix;
    const cx = this.cx;
    const cy = this.cy;
    let ts = 0;

    for (const p in vals) {
      if (!isTransformName(p)) continue;

      if (p === 'rotate') {
        transformString += isSVG
          ? 'rotate(' +
            vp(vals[p], 0, degSuffix, rd) +
            ' ' +
            cx +
            ' ' +
            cy +
            ') '
          : 'rotate(' + vp(vals[p], 0, degSuffix, rd) + ') ';
      } else if (p === 'x' || p === 'y' || p === 'z') {
        if (!ts) {
          transformString += is3D
            ? 'translate3d(' +
              vp(vals.x, 0, pxSuffix, td) +
              ',' +
              vp(vals.y, 0, pxSuffix, td) +
              ',' +
              vp(vals.z, 0, pxSuffix, td) +
              ') '
            : 'translate(' +
              vp(vals.x, 0, pxSuffix, td) +
              ',' +
              vp(vals.y, 0, pxSuffix, td) +
              ') ';
          ts = 1;
        }
      } else {
        transformString += p + '(' + vp(vals[p], 0, 0, sd) + ') ';
      }
    }

    if (transformString) {
      if (isSVG) {
        node.setAttribute('transform', transformString);
      } else {
        node.style[transformProperty] = transformString;
      }
    }
  }
};

Plugins.transform = transform;

export default transform;
