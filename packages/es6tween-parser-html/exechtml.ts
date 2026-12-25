/**
 * @name Executing Tweening via HTML Attribute and JSON Plugin
 * @license MIT-License
 * @requires: es6-tween core files for running this plugin
 */

import {
  autoPlay,
  Easing,
  isRunning,
  Selector,
  Tween,
  type SelectorList,
  type TweenNode,
  type TweenOptions
} from 'es6-tween';

/** Values of a tween, as written in JSON. */
export type TweenValues = Record<string, unknown>;

/** Options of a tween, as written in JSON, before their values are parsed. */
export type RawOptions = Record<string, unknown>;

/** Animation of one selector in the JSON given to {@link parseJSON}. */
export interface AnimationDescription {
  /** Start values */
  from?: TweenValues | null;
  /** End values */
  to?: TweenValues | null;
  /** Options of the tween; strings are parsed as with `anim-opts` */
  opts?: RawOptions;
  /** Event of the selected elements that starts the tween */
  on?: string | null;
  /** Selector of the elements to animate instead of the selected ones */
  target?: string | null;
}

/** JSON given to {@link parseJSON}: animations by CSS selector. */
export type AnimationSheet = Record<string, AnimationDescription>;

/** Target of a tween: one node or a list of nodes. */
type Target = TweenNode | SelectorList;

/** Node that can start a tween on an event. */
type EventSource = TweenNode & Partial<Pick<EventTarget, 'addEventListener'>>;

if (!isRunning()) {
  autoPlay(true);
}

const AttrInfo = {
  from: 'anim-from',
  to: 'anim-to',
  opts: 'anim-opts',
  onEv: 'anim-on',
  targ: 'anim-target'
} as const;

/** Most dotted paths whose split parts are kept by {@link splitPath}. */
const PATH_CACHE_LIMIT = 512;

/**
 * Longest path kept by {@link splitPath}. The paths come from markup and JSON,
 * so the entry limit alone would not bound the memory the cache retains; the
 * longest easing name is far below this.
 */
const PATH_CACHE_MAX_LENGTH = 64;

/**
 * Split parts of the dotted paths seen so far. Reusing the same part strings
 * lets the engine skip hashing fresh key strings on every lookup; only the
 * split is cached, the lookups themselves still run every time.
 */
const pathCache = new Map<string, string[]>();

/**
 * Splits a dotted path into its parts, reusing the parts of an earlier call.
 *
 * @param value - Dotted path
 * @returns The parts, as `value.split('.')`; the array must not be modified
 */
const splitPath = function (value: string): string[] {
  let parts = pathCache.get(value);
  if (parts === undefined) {
    parts = value.split('.');
    if (
      pathCache.size < PATH_CACHE_LIMIT &&
      value.length <= PATH_CACHE_MAX_LENGTH
    ) {
      pathCache.set(value, parts);
    }
  }
  return parts;
};

/**
 * Resolves a dotted path (`"Quadratic.InOut"`) in an object.
 *
 * @param value - Dotted path
 * @param targ - Object to resolve the path in
 * @returns The value at the path; parts that do not exist are skipped, and
 * the object itself is returned when the first part does not exist. Only own
 * members count: the path comes from markup, and `constructor` or
 * `__proto__` would otherwise lead to built-ins
 */
const _parseDot = function (
  value: string,
  targ: Record<string, unknown>
): unknown {
  // One part means no dot: the cached split replaces a second scan
  const values = splitPath(value);
  if (values.length !== 1) {
    const t = values[0] as string;
    // `targ[t]` is read twice, as before, in case it is a getter
    if (Object.hasOwn(targ, t) && targ[t] !== undefined) {
      let prev: unknown = targ[t];
      for (let i = 1, len = values.length; i < len; i++) {
        // named `prev[curr]` as before: Bun quotes the expression in errors
        const curr = values[i] as string;
        const next =
          prev !== null && Object.hasOwn(prev as object, curr)
            ? (prev as Record<string, unknown>)[curr]
            : undefined;
        if (next !== undefined) {
          prev = next;
        }
      }
      return prev;
    }
    return targ;
  }
  return targ;
};

/**
 * Keywords of option strings. Without a prototype, so that `"__proto__"` or
 * `"toString"` in markup is an ordinary word and not a built-in.
 */
const JSONTypes: Record<string, number | boolean> = Object.assign(
  Object.create(null) as Record<string, number | boolean>,
  { Infinity: Infinity, true: true, false: false, NaN: NaN }
);

/** {@link scanString} flag: an ASCII letter, like `/[A-Za-z]/`. */
const HAS_ALPHA = 1;
/** {@link scanString} flag: a `.`. */
const HAS_DOT = 2;
/** {@link scanString} flag: a `,`. */
const HAS_COMMA = 4;
/** {@link scanString} flag: the substring `In` or `Out`. */
const HAS_IN_OUT = 8;

/**
 * Finds, in one pass over the characters, what {@link getTypeFromString}
 * used to find with a regular expression and four `indexOf` calls.
 *
 * @param v - String to scan
 * @returns The `HAS_*` flags of the string
 */
const scanString = function (v: string): number {
  let flags = 0;
  for (let i = 0, len = v.length; i < len; i++) {
    const c = v.charCodeAt(i);
    if (c === 46) {
      flags |= HAS_DOT;
    } else if (c === 44) {
      flags |= HAS_COMMA;
    } else if ((c | 32) >= 97 && (c | 32) <= 122) {
      // `c | 32` lowercases A-Z and is above 122 for any code unit above 127
      flags |= HAS_ALPHA;
      if (
        (c === 73 && v.charCodeAt(i + 1) === 110) ||
        (c === 79 &&
          v.charCodeAt(i + 1) === 117 &&
          v.charCodeAt(i + 2) === 116)
      ) {
        flags |= HAS_IN_OUT;
      }
    }
  }
  return flags;
};

/**
 * Parses an option written as a string: numbers, `Infinity`, booleans,
 * easing names (`"Quadratic.InOut"`) and comma separated lists of those.
 *
 * @param v - Raw value; anything but a string is returned unchanged
 * @returns The parsed value
 */
const getTypeFromString = function (v: unknown): unknown {
  if (typeof v !== 'string') {
    return v;
  }
  const known = JSONTypes[v];
  if (known !== undefined) {
    return known;
  }
  const flags = scanString(v);
  return (flags & HAS_ALPHA) === 0
    ? parseFloat(v)
    : (flags & (HAS_DOT | HAS_COMMA)) === HAS_DOT
      ? (flags & HAS_IN_OUT) !== 0
        ? _parseDot(v, Easing as unknown as Record<string, unknown>)
        : v
      : (flags & HAS_COMMA) !== 0
        ? v.split(',').map(getTypeFromString)
        : v;
};

/**
 * Removes the options that would throw on every frame, which stops the tweens
 * of all later elements too: a listener that is not a function, and a `null`
 * easing. Neither can do anything useful.
 *
 * @param opts - Parsed options
 */
const dropBrokenOptions = function (opts: RawOptions): void {
  for (const name of ['on', 'once']) {
    const value = opts[name];
    // `[event, listener]`; a missing or `null` listener registers nothing
    if (
      Array.isArray(value) &&
      value[1] != null &&
      typeof value[1] !== 'function'
    ) {
      delete opts[name];
      console.warn(
        `es6tween-parser-html: dropped \`${name}\`, its listener is not a function`
      );
    }
  }
  const { easing } = opts;
  if ((Array.isArray(easing) ? easing[0] : easing) === null) {
    delete opts.easing;
    console.warn('es6tween-parser-html: dropped `easing`, it is `null`');
  }
};

/**
 * Parses every option in place.
 *
 * @param opts - Raw options
 * @returns The same object, as tween options
 */
const parseOptions = function (opts: RawOptions): TweenOptions {
  for (const p in opts) {
    opts[p] = getTypeFromString(opts[p]);
  }
  dropBrokenOptions(opts);
  return opts as TweenOptions;
};

/**
 * Tells whether a target is a list of nodes. `<form>` and `<select>` have a
 * `length` too, but they are nodes and are animated themselves.
 *
 * @param target - Node or list of nodes
 * @returns `true` for lists
 */
const isList = (target: Target): target is SelectorList =>
  (target as Partial<SelectorList>).length !== undefined &&
  (target as { nodeType?: unknown }).nodeType === undefined;

/**
 * A method of a DOM object, safe from clobbering: markup such as
 * `<input name="getAttribute">` in a form, or `<img name="querySelectorAll">`
 * in the document, replaces the member with an element.
 *
 * @typeParam T - Type of the object
 * @typeParam K - Name of the method
 * @param target - Object to read the method of
 * @param name - Name of the method
 * @param owner - Global interface that defines the method; looked up only
 * when needed, so pages without it (tests, server side) keep working
 * @returns The object's own method, or the interface's when it was replaced
 */
const domMethod = function <T extends object, K extends keyof T>(
  target: T,
  name: K,
  owner: 'Element' | 'Document' | 'EventTarget'
): NonNullable<T[K]> {
  // Every caller has checked that the object has the method
  const method = target[name] as NonNullable<T[K]>;
  if (typeof method === 'function') {
    return method;
  }
  const globals = globalThis as unknown as Record<
    string,
    { prototype: Record<K, NonNullable<T[K]>> }
  >;
  // Without the interface there is nothing better: the call throws as before
  return globals[owner]?.prototype[name] ?? method;
};

/**
 * The object to read an element's attributes from, also when its
 * `getAttribute` is clobbered. Checked once per element, not once per read:
 * the scan visits every element of the page.
 *
 * @param element - Element to read
 * @returns The element itself, unless its `getAttribute` was replaced
 */
const attributesOf = function (
  element: Element
): Pick<Element, 'getAttribute'> {
  return typeof element.getAttribute === 'function'
    ? element
    : {
        getAttribute: (name: string): string | null =>
          domMethod(element, 'getAttribute', 'Element').call(element, name)
      };
};

/**
 * Creates the tween of every target and starts it: at once, or when the
 * event fires on its source.
 *
 * @param elem - Node or nodes to animate
 * @param _from - Start values
 * @param _to - End values
 * @param _opts - Options of the tweens
 * @param originalTarget - Node or nodes listened to for the event; a list
 * is matched with the animated nodes by index
 * @param attrOn - Event that starts the tweens; they start at once when omitted
 */
const runTween = function (
  elem: Target | null | undefined,
  _from: TweenValues | null | undefined,
  _to: TweenValues | null | undefined,
  _opts: TweenOptions,
  originalTarget: Target | null | undefined,
  attrOn: string | null | undefined
): void {
  if (elem && isList(elem)) {
    for (let i = 0, len = elem.length; i < len; i++) {
      runTween(
        elem[i],
        _from,
        _to,
        _opts,
        originalTarget && isList(originalTarget)
          ? originalTarget[i]
          : originalTarget,
        attrOn
      );
    }
  } else {
    const tween = Tween.fromTo(elem, _from, _to || null, _opts);
    const source: EventSource | null | undefined =
      originalTarget && !isList(originalTarget) ? originalTarget : null;
    if (attrOn && source && source.addEventListener) {
      domMethod(source, 'addEventListener', 'EventTarget').call(
        source,
        attrOn,
        function () {
          tween.start();
        }
      );
    } else if (!attrOn) {
      tween.start();
    }
  }
};

/**
 * Parses the JSON of an attribute.
 *
 * @typeParam V - Shape of the parsed value
 * @param json - Content of the attribute
 * @returns The parsed value, or `null` when the attribute is missing
 */
const parseAttribute = function <V>(json: string | null): V | null {
  return json ? (JSON.parse(json) as V) : null;
};

/**
 * Creates the tweens of one animated element.
 *
 * @param originalTarget - Element that declares the animation
 * @param attributes - Where its attributes are read from
 * @param _from - Parsed `anim-from`
 * @param _to - Parsed `anim-to`
 * @param rawOpts - Parsed `anim-opts`
 */
const animate = function (
  originalTarget: Element,
  attributes: Pick<Element, 'getAttribute'>,
  _from: TweenValues | null,
  _to: TweenValues | null,
  rawOpts: RawOptions | null
): void {
  // Only read for animated elements
  const attrOn = attributes.getAttribute(AttrInfo.onEv);
  const attrTarget = attributes.getAttribute(AttrInfo.targ);
  const elem: Target | null = attrTarget
    ? Selector(attrTarget, true)
    : originalTarget;
  runTween(
    elem,
    _from,
    _to,
    parseOptions(rawOpts || {}),
    originalTarget,
    attrOn
  );
};

/**
 * Runs the animations declared on the elements of the page with the
 * attributes `anim-from`, `anim-to`, `anim-opts`, `anim-on` and
 * `anim-target`. Called once when the module is imported. An element whose
 * animation cannot be read or started is reported with `console.warn` and
 * skipped.
 *
 * @example
 * ```html
 * <div anim-from='{"x": 0}' anim-to='{"x": 200}'
 *      anim-opts='{"duration": 1000, "easing": "Quadratic.InOut"}'
 *      anim-on="click"></div>
 * ```
 */
export function parseAttributes(): void {
  if (typeof document === 'undefined' || !document.querySelectorAll) {
    return;
  }
  const allElem = domMethod(document, 'querySelectorAll', 'Document').call(
    document,
    '*'
  );
  // The attributes may be user content: one bad element must not stop the
  // others, or fail the import that runs this scan. The `try` is around the
  // whole loop, which is entered again after a failure: most elements have no
  // animation, and this keeps their cost to three attribute reads
  let i = 0;
  const len = allElem.length;
  while (i < len) {
    try {
      for (; i < len; i++) {
        const originalTarget = allElem[i] as Element;
        const attributes =
          typeof originalTarget.getAttribute === 'function'
            ? originalTarget
            : attributesOf(originalTarget);
        // Parsed in the same order as always, so the same attribute throws
        // first
        const _from = parseAttribute<TweenValues>(
          attributes.getAttribute(AttrInfo.from)
        );
        const _to = parseAttribute<TweenValues>(
          attributes.getAttribute(AttrInfo.to)
        );
        const rawOpts = parseAttribute<RawOptions>(
          attributes.getAttribute(AttrInfo.opts)
        );
        if (_from || _to) {
          animate(originalTarget, attributes, _from, _to, rawOpts);
        }
      }
    } catch (error) {
      console.warn(
        'es6tween-parser-html: skipped an element whose animation failed',
        allElem[i],
        error
      );
      i++;
    }
  }
}

parseAttributes();

/**
 * Runs the animations described by a JSON document: an object of
 * {@link AnimationDescription} by CSS selector.
 *
 * @param inputJSON - The JSON document
 * @example
 * ```ts
 * import { parseJSON } from 'es6tween-parser-html';
 *
 * parseJSON(`{
 *   "#box": {
 *     "from": { "x": 0 },
 *     "to": { "x": 200 },
 *     "opts": { "duration": 1000, "easing": "Quadratic.InOut" }
 *   }
 * }`);
 * ```
 */
export function parseJSON(inputJSON: string): void {
  if (typeof inputJSON !== 'string') {
    return;
  }
  const parsedJSON = JSON.parse(inputJSON) as AnimationSheet;
  for (const el in parsedJSON) {
    const item = parsedJSON[el] as AnimationDescription;
    const _from = item.from;
    const _to = item.to;
    const originalTarget = Selector(el, true);

    if (!_from && !_to) {
      continue;
    }

    const elem = item.target ? Selector(item.target, true) : originalTarget;

    runTween(
      elem,
      _from,
      _to,
      parseOptions(item.opts || {}),
      originalTarget,
      item.on
    );
  }
}
