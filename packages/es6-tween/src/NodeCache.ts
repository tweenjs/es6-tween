import { remove } from './core.ts';
import type { TweenContainer, TweenRecord } from './constants.ts';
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
 * Tells whether a key leads from an object to its prototype or class, which it
 * shares with other objects. `JSON.parse` creates such keys as ordinary own
 * ones; nothing may be read from or written to a tweened object under them
 * (CWE-1321).
 *
 * @param key - Property name
 * @returns `true` for `__proto__`, `constructor` and `prototype`
 */
export const isUnsafeKey = (key: string): boolean =>
  key === '__proto__' || key === 'constructor' || key === 'prototype';

/**
 * Copies values one level deep, without the keys refused by
 * {@link isUnsafeKey}. Inherited values are copied too, because tweens
 * animate everything a `for...in` loop finds.
 *
 * @param values - Values to copy; not changed
 * @returns The copy
 */
export function safeCopy(values: TweenContainer): TweenContainer {
  const from = values as TweenRecord;
  if (Object.getPrototypeOf(values) === Object.prototype) {
    // The usual case, and several times faster on V8 than the loop below.
    // Spread copies an own `__proto__` as a key, it does not run the setter.
    const plain: TweenRecord = { ...from };
    for (const key in plain) {
      if (isUnsafeKey(key)) {
        delete plain[key];
      }
    }
    return plain;
  }
  const copy = (Array.isArray(values) ? [] : {}) as TweenRecord;
  for (const key in from) {
    if (!isUnsafeKey(key)) {
      copy[key] = from[key];
    }
  }
  return copy;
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
      let unsafe = false;
      for (const prop in object) {
        if (isUnsafeKey(prop)) {
          unsafe = true;
          continue;
        }
        if (prop in stored) {
          if (tween._startTime === storeID.tween._startTime) {
            delete stored[prop];
          } else {
            storeID.propNormaliseRequired = true;
          }
        }
      }
      // `Object.assign` would run the setter behind an own `__proto__` key
      Object.assign(storeID.object, unsafe ? safeCopy(object) : object);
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
