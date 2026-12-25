/**
 * Host object a tween can be bound to. Usually a DOM element, but any object
 * works (three.js meshes, pixi sprites, ...).
 */
export interface TweenNode {
  /** Present on DOM nodes; tells nodes apart from plain objects. */
  nodeType?: number;
  /**
   * Former id of the node cache.
   *
   * @deprecated No longer read or written: the cache keeps its entry on the
   * node under a private symbol.
   */
  queueID?: string;
}

/** Anything that can be turned into a node or a list of nodes. */
export type SelectorInput = string | object | null | undefined;

/** List of resolved nodes. */
export type SelectorList = ArrayLike<TweenNode>;

/**
 * Resolves a CSS selector, a node, or a list of nodes to a list of nodes.
 *
 * @param selector - CSS selector, node, array of nodes, `window` or
 * `document`
 * @param collection - Return every match as a list
 * @param allowRaw - Pass unknown objects through instead of dropping them
 * @returns The matching nodes; `null` when `selector` is empty
 * @example
 * ```ts
 * import { Selector } from 'es6-tween';
 *
 * const boxes = Selector('.box', true);
 * ```
 */
function Selector(
  selector: SelectorInput,
  collection: true,
  allowRaw?: boolean
): SelectorList | null;
/**
 * Resolves a CSS selector, a node, or a list of nodes to a single node.
 *
 * @param selector - CSS selector, node, array of nodes, `window` or
 * `document`
 * @param collection - Omit or pass `false` to get the first match only
 * @param allowRaw - Pass unknown objects through instead of dropping them
 * @returns The first matching node; `null` when nothing matches
 * @example
 * ```ts
 * import { Selector } from 'es6-tween';
 *
 * const box = Selector('#box');
 * ```
 */
function Selector(
  selector: SelectorInput,
  collection?: false,
  allowRaw?: boolean
): TweenNode | null | undefined;
function Selector(
  selector: SelectorInput,
  collection?: boolean,
  allowRaw?: boolean
): SelectorList | TweenNode | null | undefined {
  if (!selector) {
    return null;
  }

  if (typeof selector === 'string') {
    if (collection) {
      return document.querySelectorAll
        ? document.querySelectorAll(selector)
        : null;
    }
    return document.querySelector ? document.querySelector(selector) : null;
  }

  // From here on the input is trusted to be a node or a list of nodes: the
  // library never inspects more than `nodeType`.
  const node: TweenNode = selector;
  const list: TweenNode[] | null = Array.isArray(selector) ? selector : null;
  const nodeType = list ? undefined : node.nodeType;

  // A single node resolves to itself whether or not it is the global scope, so
  // return before asking: `typeof window` where no `window` exists (Bun, server
  // side) costs far more than the rest of this function.
  if (nodeType) {
    return collection ? [node] : node;
  }

  // Asked on every call, not once at load: a DOM may be installed later.
  const isGlobalScope =
    (typeof window !== 'undefined' && selector === window) ||
    (typeof document !== 'undefined' && selector === document);

  if (collection) {
    return isGlobalScope
      ? [node]
      : list
        ? list
        : allowRaw
          ? (selector as SelectorList)
          : [];
  }
  return isGlobalScope ? node : list ? list[0] : allowRaw ? node : null;
}

export default Selector;
