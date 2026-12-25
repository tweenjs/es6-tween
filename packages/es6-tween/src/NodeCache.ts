import { remove } from './core.ts';
import type { TweenContainer } from './constants.ts';
import type { TweenNode } from './selector.ts';
import type { AnyTween } from './Tween.ts';

/** Entry of the node cache: the last tween that claimed a node. */
export interface NodeCacheEntry {
  /** Tween that created the entry */
  tween: AnyTween;
  /** Object shared by every tween of the node */
  object: TweenContainer;
  /** A later tween overlaps properties of this one */
  propNormaliseRequired: boolean;
  /** The overlap has been acknowledged by the later tween */
  normalisedProp?: boolean;
}

/**
 * Property of a node that holds its cache entry.
 *
 * A symbol of this module: neither markup (`<form><input name="...">`) nor a
 * key from JSON can create or replace it, and the entry is freed together with
 * its node because nothing else refers to it. Writing it to a new node is also
 * two to five times cheaper than an entry in a `WeakMap`.
 */
const ENTRY: unique symbol = Symbol('es6-tween.node');

/** Cache entry together with the node it was made for. */
interface OwnedEntry extends NodeCacheEntry {
  /** Tells the entry of a node from one copied over by `Object.assign` */
  owner: TweenNode;
}

/** A node as this module sees it. */
type CachedNode = TweenNode & { [ENTRY]?: OwnedEntry };

/**
 * Looks up the cache entry of a node.
 *
 * @param node - Node a tween is bound to
 * @returns The entry; `undefined` when no tween has claimed the node
 */
export function cacheEntry(node: TweenNode): NodeCacheEntry | undefined {
  const entry = (node as CachedNode)[ENTRY];
  // An entry found on a clone or through the prototype chain is another node's
  return entry !== undefined && entry.owner === node ? entry : undefined;
}

/**
 * Merges the object of a new tween into the object of the tween that already
 * animates the same node, so both keep writing to a single object.
 *
 * @typeParam O - Type of the object handed in
 * @param node - Node the tween is bound to
 * @param object - Start values of the new tween
 * @param tween - The new tween
 * @returns The object the tween must animate: the shared object of the node,
 * or `object` itself when there is no node
 */
export default function NodeCache<O extends TweenContainer | null | undefined>(
  node: TweenNode | null | undefined,
  object: O,
  tween: AnyTween
): O | TweenContainer {
  if (!node || !node.nodeType) {
    return object;
  }
  const storeID = cacheEntry(node);
  if (storeID) {
    if (
      storeID.object === object &&
      node === storeID.tween.node &&
      tween._startTime === storeID.tween._startTime
    ) {
      remove(storeID.tween);
    } else if (typeof object === 'object' && !!object && !!storeID.object) {
      const stored = storeID.object as Record<string, unknown>;
      for (const prop in object) {
        if (prop in stored) {
          if (tween._startTime === storeID.tween._startTime) {
            delete stored[prop];
          } else {
            storeID.propNormaliseRequired = true;
          }
        }
      }
      Object.assign(storeID.object, object);
    }
    return storeID.object;
  }

  if (typeof object === 'object' && !!object) {
    (node as CachedNode)[ENTRY] = {
      owner: node,
      tween,
      object,
      propNormaliseRequired: false
    };
    return object;
  }

  return object;
}
