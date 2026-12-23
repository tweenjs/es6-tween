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
  _valuesEnd: { transformOrigin?: TransformOrigin; [property: string]: unknown };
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
      ? left + y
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

/** Properties this plugin turns into transform functions. */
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
  rotateZ: true
};

/**
 * Rounds a value and appends its unit.
 *
 * @param v - Value to format
 * @param _d - Unused default
 * @param u - Unit suffix, `0` for none
 * @param dc - Rounding factor, e.g. `100` keeps two decimals
 * @returns The rounded value, with its unit if any
 */
const vp = function (
  v: TransformValue,
  _d: number,
  u: Suffix,
  dc: number
): string | number {
  const rounded = ((Number(v) * dc) | 0) / dc;
  return u ? rounded + u : rounded;
};

const defOrig: TransformOrigin = ['50%', '50%'];
const transformProperty = 'transform';

/** Rounding factor of translations. */
const td = 10;
/** Rounding factor of rotations. */
const rd = 100;
/** Rounding factor of scales and skews. */
const sd = 1000;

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
    const origin = this._valuesEnd.transformOrigin || defOrig;
    this.cx = 0;
    this.cy = 0;
    if (node instanceof SVGGraphicsElement && isSVG) {
      this._bbox = {};
      this.bbox = getBBox(node, this._bbox, origin[0], origin[1]);
      this.cx = this._bbox.x ?? 0;
      this.cy = this._bbox.y ?? 0;
    } else {
      node.style.transformOrigin = origin.join(' ');
    }
    delete this._valuesEnd.transformOrigin;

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
      if (!transform3dMap[p]) continue;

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
              ')'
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
