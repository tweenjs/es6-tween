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

/** Last tween per node, keyed by the node's `queueID`. */
export const Store: Record<string, NodeCacheEntry> = {};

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
  const ID = node.queueID || 'q_' + Date.now();
  if (!node.queueID) {
    node.queueID = ID;
  }
  const storeID = Store[ID];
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
    const entry: NodeCacheEntry = {
      tween,
      object,
      propNormaliseRequired: false
    };
    Store[ID] = entry;
    return entry.object;
  }

  return object;
}
