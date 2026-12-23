import type { Point, ShapeType } from 'svg-points';

/** Presentation values read from a node: numbers where numeric. */
export type StyleValues = Record<string, string | number>;

/** Identifying attributes read from a node (`id`, `class`). */
export type MainAttributes = Record<string, string>;

/** Set of attribute names. */
export type AttributeSet = Record<string, true>;

/**
 * Shape description read from a node: the geometry attributes of its tag,
 * as understood by `svg-points`, plus the node itself.
 */
export interface ShapeProps {
  /** Geometry attribute, by name */
  [attribute: string]: unknown;
  /** Node the description was read from */
  elem: Element;
  /** Tag name of the node */
  type: string;
  /** Groups only: style of each child */
  styles?: StyleValues[];
  /** Groups only: identifying attributes of each child */
  attrs?: MainAttributes[];
  /** Groups only: description of each child */
  shapes?: Array<ShapeSourceResult>;
}

/** Anything a shape can be read from: a node, path data, or a description. */
export type ShapeSource = Element | string | ShapeType | ShapeProps;

/** Result of {@link nodeFetch}: `null` when the source is not usable. */
export type ShapeSourceResult = ShapeProps | ShapeType | null;

/** Presentation properties copied along with the shape, and their defaults. */
export const style: Record<string, string> = {
  fill: 'none',
  fillOpacity: '1',
  fillRule: 'nonzero',
  stroke: 'none',
  strokeWidth: 'none',
  strokeDasharray: 'none',
  strokeDashoffset: '0px',
  strokeLinecap: 'butt',
  strokeLinejoin: 'miter',
  strokeOpacity: '1',
  opacity: '1',
  vectorEffect: 'none'
};

/** Identifying attributes carried over when a node is replaced by a path. */
export const mainAttr: AttributeSet = {
  id: true,
  class: true
};

/** Geometry attributes of each supported tag. */
export const _propTypes: Record<string, AttributeSet> = {
  g: { shapes: true },
  path: { d: true },
  polygon: { points: true },
  polyline: { points: true },
  rect: {
    width: true,
    height: true,
    x: true,
    y: true,
    rx: true,
    ry: true
  },
  circle: {
    cx: true,
    cy: true,
    r: true
  },
  ellipse: {
    cx: true,
    cy: true,
    rx: true,
    ry: true
  },
  line: {
    x1: true,
    y1: true,
    x2: true,
    y2: true
  }
};

/**
 * Reads an attribute or style value, as a number where numeric.
 *
 * @param value - Raw value
 * @returns The number if the value is numeric, the value otherwise
 */
const numeric = (value: string): string | number =>
  isNaN(+value) ? value : +value;

/**
 * Reads the shape description of a node.
 *
 * @param node - Node to read
 * @param attrs - Geometry attributes of its tag
 * @param type - Tag name of the node
 * @param _style - Receives the presentation values of the node
 * @param a - Receives the identifying attributes of the node
 * @returns The shape description
 */
export const getProps = (
  node: Element,
  attrs: AttributeSet | undefined,
  type: string,
  _style?: StyleValues,
  a?: MainAttributes
): ShapeProps => {
  const _attr: ShapeProps = { elem: node, type };
  if (type === 'g') {
    const children = Array.from(node.children);
    const styles: StyleValues[] = children.map(() => ({}));
    const childAttrs: MainAttributes[] = children.map(() => ({}));
    _attr.styles = styles;
    _attr.attrs = childAttrs;
    _attr.shapes = children.map((p, i) =>
      nodeFetch(p, styles[i], childAttrs[i])
    );
  } else {
    for (const p in attrs) {
      const attr = node.getAttribute(p);
      if (attr) {
        _attr[p] = numeric(attr);
      }
    }
    if (_style) {
      const nodeStyle = (node as Element & ElementCSSInlineStyle)
        .style as CSSStyleDeclaration & Record<string, unknown>;
      for (const p in style) {
        const attr = nodeStyle[p] || node.getAttribute(p);
        if (attr) {
          _style[p] = numeric(String(attr));
        }
      }
    }
    if (a) {
      for (const p in mainAttr) {
        const attr = node.getAttribute(p);
        if (attr) {
          a[p] = attr;
        }
      }
    }
  }
  return _attr;
};

/**
 * Tells whether a shape source is a DOM node.
 *
 * @param node - Source to test
 * @returns `true` for nodes
 */
const isNode = (node: ShapeSource | null | undefined): node is Element =>
  typeof node === 'object' &&
  node !== null &&
  (node as Partial<Element>).nodeType !== undefined;

/**
 * Resolves a shape source to a shape description.
 *
 * @param node - A node to read, path data, or a ready description
 * @param style - Receives the presentation values when reading a node
 * @param attr - Receives the identifying attributes when reading a node
 * @returns The description, or `null` when the source is not usable
 * @example
 * ```ts
 * nodeFetch('M0,0L10,10'); // { type: 'path', d: 'M0,0L10,10' }
 * nodeFetch(document.querySelector('circle')); // { type: 'circle', cx, cy, r, elem }
 * ```
 */
export function nodeFetch(
  node: ShapeSource | null | undefined,
  style?: StyleValues,
  attr?: MainAttributes
): ShapeSourceResult {
  if (isNode(node)) {
    const type = node.tagName.toLowerCase();
    return getProps(node, _propTypes[type], type, style, attr);
  }
  return typeof node === 'string'
    ? { type: 'path', d: node }
    : typeof node === 'object'
      ? node
      : null;
}

/**
 * Computes the signed area of a polygon (shoelace formula).
 *
 * @param polygon - Vertices of the polygon
 * @returns The area: its sign tells the winding direction
 * @example
 * ```ts
 * areaPoints([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }]);
 * ```
 */
export const areaPoints = (polygon: Point[]): number =>
  polygon.reduce((area, { x, y }, i) => {
    const { x: x1, y: y1 } = (
      i === 0 ? polygon[polygon.length - 1] : polygon[i - 1]
    ) as Point;
    area += ((x1 + x) * (y1 - y)) / 2;
    return area;
  }, 0);
