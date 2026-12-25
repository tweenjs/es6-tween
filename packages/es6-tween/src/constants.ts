import {
  alignTokens,
  copyContainer,
  isColorChannel,
  isRelativeText,
  joinText,
  keepSpelling,
  mergeTokens,
  paddedNumbers,
  readProperty,
  relative,
  tokenize
} from './tokens.ts';

// ---------------------------------------------------------------------------
// Value model
//
// The library is dynamic by nature: it walks arbitrary user objects and
// interpolates whatever it finds. These types pin that dynamism down to a
// closed set of shapes, so every module (and a future native port) agrees on
// what a "value" is. Numbers are IEEE-754 doubles.
// ---------------------------------------------------------------------------

/** Property key of a tweened container: object key or array index. */
export type TweenKey = string | number;

/**
 * Function end-value: receives eased progress and returns the new value.
 *
 * @param t - Eased progress, usually within `0..1`
 * @returns The value to write into the tweened property
 */
export type TweenFunction = (t: number) => TweenValue;

/**
 * Ordered list of values.
 *
 * When `isString` is set the list is a *decomposed string* (see
 * {@link DecomposedString}); otherwise it is a plain array that is tweened
 * element by element.
 */
export interface TweenList extends Array<TweenValue> {
  /** Marks the list as the tokens of a string. */
  isString?: boolean;
  /**
   * End tokens that belong to these start tokens. Set by {@link decompose}
   * when the end value itself cannot hold them: other tweens use the same end
   * value, or the two strings have their numbers in different places.
   */
  end?: TweenList;
}

/** Keyed map of values (a plain object). */
export interface TweenRecord {
  [key: string]: TweenValue;
}

/**
 * Closed union of everything the interpolation engine understands.
 *
 * | variant         | meaning                                               |
 * | --------------- | ----------------------------------------------------- |
 * | `number`        | linearly interpolated scalar                          |
 * | `string`        | raw string (decomposed on first render) or `"+=10"`   |
 * | `boolean`       | carried over untouched                                |
 * | `null`          | "no value", the property is skipped                   |
 * | `undefined`     | missing property                                      |
 * | `TweenFunction` | computed end-value                                    |
 * | `TweenList`     | array or decomposed string                            |
 * | `TweenRecord`   | nested object                                         |
 */
export type TweenValue =
  | number
  | string
  | boolean
  | null
  | undefined
  | TweenFunction
  | TweenList
  | TweenRecord;

/** A value that holds other values. */
export type TweenContainer = TweenRecord | TweenList;

/** One token of a decomposed string: literal text or a tweenable number. */
export type StringPart = string | number;

/**
 * A string split into literal and numeric tokens, e.g. `"10px 5%"` becomes
 * `[10, 'px', ' ', 5, '%']`. The `isString` marker tells the engine to join
 * the tokens back together after interpolating the numbers.
 */
export interface DecomposedString extends Array<StringPart> {
  isString: true;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

// Frame lag-fix constants
/**
 * Duration of one frame at 60 fps in milliseconds. Used by lag smoothing.
 */
export const FRAME_MS: number = 50 / 3;
/**
 * Frames longer than this many milliseconds are treated as lag.
 */
export const TOO_LONG_FRAME_MS = 250;

/**
 * Legacy prefix of chained tween properties.
 *
 * @deprecated Chained tweens are kept in a list now
 */
export const CHAINED_TWEENS = '_chainedTweens';

// Event System
/**
 * Legacy suffix of listener properties.
 *
 * @deprecated Listeners are kept in a map now
 */
export const EVENT_CALLBACK = 'Callback';
export const EVENT_UPDATE = 'update';
export const EVENT_COMPLETE = 'complete';
export const EVENT_START = 'start';
export const EVENT_REPEAT = 'repeat';
export const EVENT_REVERSE = 'reverse';
export const EVENT_PAUSE = 'pause';
export const EVENT_PLAY = 'play';
export const EVENT_RESTART = 'restart';
export const EVENT_STOP = 'stop';
export const EVENT_SEEK = 'seek';

// For String tweening stuffs
/**
 * Legacy marker at index `0` of a decomposed string list.
 */
export const STRING_PROP = 'STRING_PROP';
// Also RegExp's for string tweening
/**
 * Pattern of the tokens of a string: whitespace, literal text and numbers
 * (with optional sign, relative prefix and exponent).
 *
 * Kept for callers that use it. {@link decomposeString} reads numbers the same
 * way, but also keeps the characters this pattern does not match.
 *
 * Inside a run of signs a number is only looked for where `=` follows: the
 * first sign of the run finds every other one, and a search from each sign
 * takes quadratic time.
 */
export const NUM_REGEX: RegExp =
  /\s+|([A-Za-z?().,{}:""[\]#%]+)|(?:(?<![-+])|(?=[-+]=))([-+]=+)?([-+]+)?(?:\d+\.?\d*|\.?\d+)(?:[eE][-+]=?\d+)?/g;

/**
 * Plain objects and arrays are both keyed property bags in JavaScript. The
 * (de)composition helpers below walk them uniformly, so they view every
 * container through this one type.
 *
 * @param container - Object or array of values
 * @returns The same container, viewed as a record
 */
const bag = (container: TweenContainer): TweenRecord =>
  container as TweenRecord;

/**
 * Tells whether a value is a decomposed string.
 *
 * @param value - Value to test
 * @returns `true` for a list carrying the `isString` marker
 */
const isStringList = (value: TweenValue): value is TweenList =>
  Array.isArray(value) && !!value.isString;

/**
 * Tells whether a single key leads from an object to a prototype or a class
 * that the whole program shares: `__proto__`, `constructor` and `prototype`.
 * Keys that come from data must not be followed through these names
 * (prototype pollution, CWE-1321).
 *
 * It judges one step, not a path: `"a.__proto__.b"` has to be split first.
 *
 * @param key - One property name. Anything else, such as the list
 * `['__proto__']`, is judged by the name it turns into as a key
 * @returns `true` for the three unsafe names
 * @example
 * ```ts
 * import { utils } from 'es6-tween';
 *
 * utils.isUnsafeKey('__proto__'); // true
 * utils.isUnsafeKey('x'); // false
 * ```
 */
export const isUnsafeKey = (key: string): boolean => {
  if (typeof key !== 'string') {
    return typeof key === 'object' && key !== null && isUnsafeKey(String(key));
  }
  // Runs for every nested key on every frame: most keys leave at the length
  const { length } = key;
  return length === 9
    ? key === '__proto__' || key === 'prototype'
    : length === 11 && key === 'constructor';
};

/**
 * Tells whether the tween must leave `key` of `target` alone, for a key that
 * {@link isUnsafeKey} reports. The rule: `__proto__` is never followed;
 * `constructor` and `prototype` are ordinary names only where the animated
 * object has a property of its own with that name that is not a function.
 *
 * @param target - Container that would be read and written
 * @param key - Unsafe key
 * @returns `true` when the key leads out of the user's own values
 */
const leadsOutside = (target: TweenContainer, key: string): boolean =>
  key === '__proto__' ||
  typeof target !== 'object' ||
  target === null ||
  !Object.hasOwn(target, key) ||
  typeof bag(target)[key] === 'function';

/**
 * Tells whether a value was not found in the user's data but is a method that
 * every object or array inherits, such as `toString`.
 *
 * @param value - Value that was read
 * @param key - Key it was read from
 * @returns `true` for a method of `Object.prototype` or `Array.prototype`
 */
const isBuiltInMethod = (value: TweenValue, key: TweenKey): boolean =>
  typeof value === 'function' &&
  (value === (Object.prototype as unknown as TweenRecord)[key] ||
    value === (Array.prototype as unknown as TweenRecord)[key]);

/**
 * Copies a value with everything in it. Primitives, functions and DOM nodes
 * are returned as they are, and so are class instances inside a list. An
 * object that contains itself gives a copy that contains itself. A key named
 * `__proto__` is left out.
 *
 * @param source - Value to copy
 * @returns The copy
 * @example
 * ```ts
 * import { utils } from 'es6-tween';
 *
 * const copy = utils.deepCopy({ position: { x: 1, y: 2 } });
 * ```
 */
export function deepCopy(source: TweenValue): TweenValue {
  if (source === undefined || typeof source !== 'object') {
    return source;
  } else if (source === null) {
    // Legacy behaviour: `null` is copied as an empty object.
    return {};
  } else if (!Array.isArray(source) && source.nodeType) {
    return source;
  }
  const copy = copyContainer(source, undefined, true);
  if (Array.isArray(copy) && copy.isString) {
    // Legacy behaviour: the copy of a decomposed string is a plain list
    delete copy.isString;
  }
  return copy;
}

/**
 * Tells whether a code unit is an ASCII hex digit, in either case.
 *
 * @param c - Code unit
 * @returns `true` for `0`-`9`, `a`-`f` and `A`-`F`
 */
const isHexDigitCode = (c: number): boolean =>
  (c >= 48 && c <= 57) || ((c | 32) >= 97 && (c | 32) <= 102);

/**
 * Tells whether a whole string is a hex colour, exactly as the legacy
 * pattern `/^#([0-9a-f]{6}|[0-9a-f]{3})$/i` decides, without running a
 * regular expression: the length check and the first character reject almost
 * every input in two comparisons.
 *
 * @param str - String to test
 * @returns `true` for `#abc` or `#aabbcc` (any case)
 */
const isHexColor = (str: string): boolean => {
  const len = str.length;
  if ((len !== 4 && len !== 7) || str.charCodeAt(0) !== 35) {
    return false;
  }
  for (let i = 1; i < len; i++) {
    if (!isHexDigitCode(str.charCodeAt(i))) {
      return false;
    }
  }
  return true;
};

/**
 * Value of an ASCII hex digit.
 *
 * @param c - Code unit accepted by {@link isHexDigitCode}
 * @returns `0` to `15`
 */
const hexDigitValue = (c: number): number =>
  c <= 57 ? c - 48 : (c | 32) - 87;

/**
 * Builds the tokens of a hex colour in `rgb(r, g, b)` notation directly,
 * without writing that text and splitting it again.
 *
 * @param str - Colour accepted by {@link isHexColor}
 * @returns The tokens of `rgb(r, g, b)`; the caller sets the `isString` marker
 */
const hexTokens = (str: string): DecomposedString => {
  // `#abc` is short for `#aabbcc`: each digit is both halves of its channel
  const step = str.length === 4 ? 1 : 2;
  const channel = (index: number): number => {
    const at = 1 + index * step;
    return (
      hexDigitValue(str.charCodeAt(at)) * 16 +
      hexDigitValue(str.charCodeAt(at + step - 1))
    );
  };
  const parts: StringPart[] = [
    'rgb(',
    channel(0),
    ',',
    ' ',
    channel(1),
    ',',
    ' ',
    channel(2),
    ')',
  ];
  return parts as DecomposedString;
};

/**
 * Splits a string into literal and numeric tokens so the numbers can be
 * interpolated. Hex colours are converted to `rgb()` first.
 *
 * Relative values (`"+=10"`), already decomposed strings and non-strings are
 * returned untouched.
 *
 * @param fromValue - Value to decompose
 * @returns The tokens, or the value itself when there is nothing to split
 * @example
 * ```ts
 * import { utils } from 'es6-tween';
 *
 * utils.decomposeString('10px 5%'); // [10, 'px', ' ', 5, '%']
 * utils.decomposeString('#fff'); // ['rgb(', 255, ',', ' ', 255, ',', ' ', 255, ')']
 * ```
 */
export function decomposeString(fromValue: string): DecomposedString | string;
export function decomposeString<V extends TweenValue>(fromValue: V): V;
export function decomposeString(fromValue: TweenValue): TweenValue {
  if (isStringList(fromValue)) {
    return fromValue;
  }
  if (typeof fromValue !== 'string') {
    return fromValue;
  }
  if (fromValue.charAt(1) === '=') {
    return fromValue;
  }
  if (!isHexColor(fromValue)) {
    return tokenize(fromValue);
  }
  const value = hexTokens(fromValue);
  value.isString = true;
  return value;
}

/**
 * Prepares one property whose two values are strings, or strings that were
 * split before.
 *
 * Lists that were split before are split again from their text. Their tokens
 * were merged to fit another partner (two tweens may share one end object),
 * and that partner may still be in use, so they are left as they are.
 *
 * @param prop - Property to prepare
 * @param fromBag - Container of start values; updated in place
 * @param toBag - Container of end values; updated in place
 * @param fromValue - Start string or its tokens
 * @param toValue - End string or its tokens
 */
const prepareStrings = (
  prop: TweenKey,
  fromBag: TweenRecord,
  toBag: TweenRecord,
  fromValue: string | TweenList,
  toValue: string | TweenList
): void => {
  const isText = typeof toValue === 'string';
  const padded = paddedNumbers;
  const start =
    typeof fromValue === 'string'
      ? decomposeString(fromValue)
      : tokenize(joinText(fromValue));
  const end = !isText
    ? tokenize(joinText(toValue))
    : isRelativeText(toValue) && typeof start !== 'string'
      ? // `'10px'` to `'+=5'`: the amount belongs to the number in the text
        tokenize(toValue)
      : decomposeString(toValue);
  fromBag[prop] = start;
  if (typeof start === 'string' || typeof end === 'string') {
    // Text with `=` in second place is never split
    if (isText) {
      toBag[prop] = end;
    }
    return;
  }
  const aligned = alignTokens(start, end);
  if (paddedNumbers !== padded) {
    keepSpelling(
      typeof fromValue === 'string' ? fromValue : joinText(fromValue),
      isText ? toValue : joinText(toValue),
      start as TweenList,
      aligned,
      aligned !== end
    );
  }
  mergeTokens(start, aligned, true);
  if (isText) {
    toBag[prop] = end;
  }
  if (!isText || aligned !== end) {
    (start as TweenList).end = aligned;
  }
};

/**
 * Nesting level at which {@link prepare} looks for values that contain
 * themselves. Real values are far flatter, so they never pay for the search.
 */
const CYCLE_CHECK_DEPTH = 100;

/** {@link cutCycles} has run for the current call of {@link decompose} */
let cyclesCut = false;

/**
 * Removes the start values that lead back to a pair of containers around
 * them, so that preparing and rendering the values comes to an end. Nothing is
 * lost: the pair they lead to is animated already.
 *
 * @param from - Container of start values; updated in place
 * @param to - Container of end values
 * @param seen - Pairs found so far; `true` while the pair is being walked
 */
const cutCycles = (
  from: TweenContainer,
  to: TweenContainer,
  seen: Map<TweenContainer, Map<TweenContainer, boolean>>
): void => {
  let partners = seen.get(from);
  if (!partners) {
    partners = new Map();
    seen.set(from, partners);
  }
  partners.set(to, true);
  const fromBag = bag(from);
  const toBag = bag(to);
  for (const prop in fromBag) {
    if (prop === '__proto__') {
      continue;
    }
    const a = fromBag[prop];
    const b = toBag[prop];
    if (a === b || !isContainer(a) || !isContainer(b)) {
      continue;
    }
    const state = seen.get(a)?.get(b);
    if (state) {
      fromBag[prop] = undefined;
    } else if (state === undefined) {
      cutCycles(a, b, seen);
    }
  }
  partners.set(to, false);
};

/**
 * Tells whether a value is a DOM node. Nodes are values as a whole, as in
 * {@link deepCopy}: walking into one would visit the entire document and write
 * tokens into its attributes.
 *
 * @param value - Object or array
 * @returns `true` when it has a `nodeType`
 */
const isNode = (value: TweenContainer): boolean =>
  !Array.isArray(value) && !!value.nodeType;

/**
 * Prepares `from[prop]` and `to[prop]` for interpolation: strings are split
 * into tokens in place, nested containers are walked recursively. Strings of
 * end values that were prepared before, for another tween, stay as they are.
 *
 * @param prop - Property to prepare
 * @param obj - Container that receives the interpolated values
 * @param from - Container of start values; updated in place
 * @param to - Container of end values; updated in place
 * @returns `true` when the value is tweenable, `false` when there is nothing
 * to interpolate; a list of results for arrays
 */
export function decompose(
  prop: TweenKey,
  obj: TweenContainer,
  from: TweenContainer,
  to: TweenContainer
): unknown {
  cyclesCut = false;
  if (typeof prop === 'object') {
    // `['__proto__']` is that name as soon as it is used as a key
    prop = String(prop);
  }
  return prepare(prop, obj, from, to, from, to, 0);
}

/**
 * Replaces a start value by a copy of itself.
 *
 * @param from - Container of start values; updated in place
 * @param prop - Property to replace
 * @param value - Value of that property
 * @returns `from`
 */
const withCopyOf = (
  from: TweenRecord,
  prop: TweenKey,
  value: TweenContainer
): TweenRecord => {
  from[prop] = copyContainer(value, undefined, false);
  return from;
};

/**
 * Does the work of {@link decompose} on one nesting level.
 *
 * @param prop - Property to prepare
 * @param obj - Container that receives the interpolated values
 * @param from - Container of start values; updated in place
 * @param to - Container of end values; updated in place
 * @param rootFrom - Outermost container of start values
 * @param rootTo - Outermost container of end values
 * @param depth - Nesting level, `0` for the outermost containers
 * @returns See {@link decompose}
 */
function prepare(
  prop: TweenKey,
  obj: TweenContainer,
  from: TweenContainer,
  to: TweenContainer,
  rootFrom: TweenContainer,
  rootTo: TweenContainer,
  depth: number
): unknown {
  if (typeof prop === 'string' && isUnsafeKey(prop) && leadsOutside(obj, prop)) {
    return false;
  }
  const fromBag = bag(from);
  const toBag = bag(to);
  const fromValue = fromBag[prop];
  const toValue = toBag[prop];

  if (fromValue === toValue) {
    return true;
  }
  if (
    (typeof fromValue === 'string' || isStringList(fromValue)) &&
    (typeof toValue === 'string' || isStringList(toValue))
  ) {
    prepareStrings(prop, fromBag, toBag, fromValue, toValue);
    return true;
  } else if (typeof fromValue === 'string' && Array.isArray(toValue)) {
    const fromValue1 = decomposeString(fromValue);
    const toValues = toValue.map((v) => decomposeString(v));

    fromBag[prop] = fromValue1;
    toBag[prop] = toValues;
    return true;
  } else if (typeof fromValue === 'string' || typeof toValue === 'string') {
    if (fromValue === undefined) {
      return;
    }
    const fromValue1 = decomposeString(fromValue);
    const toValue1 = decomposeString(toValue);
    if (
      Array.isArray(fromValue1) &&
      Array.isArray(toValue1) &&
      fromValue1[0] !== STRING_PROP
    ) {
      mergeTokens(fromValue1, toValue1, false);
    }

    // Lists with the legacy marker in front
    if (Array.isArray(fromValue1) && fromValue1[0] === STRING_PROP) {
      fromValue1.shift();
    }

    fromBag[prop] = fromValue1;
    toBag[prop] = toValue1;
    return true;
  } else if (typeof fromValue === 'object' && typeof toValue === 'object') {
    if (toValue === null) {
      return true;
    } else if (fromValue === null || isNode(fromValue) || isNode(toValue)) {
      return false;
    }
    if (depth === CYCLE_CHECK_DEPTH && !cyclesCut) {
      cyclesCut = true;
      cutCycles(rootFrom, rootTo, new Map());
    }
    const nested = bag(obj)[prop] as TweenContainer;
    if (fromValue === nested && from !== obj) {
      // A class instance in a list. As start value and output in one it would
      // begin every frame where the last one ended: keep a copy of the start
      return prepare(
        prop,
        obj,
        withCopyOf(fromBag, prop, fromValue),
        to,
        rootFrom,
        rootTo,
        depth
      );
    }
    if (Array.isArray(fromValue) && !fromValue.isString) {
      const toList = bag(toValue);
      return fromValue.map((a, i) => {
        const b = toList[i];
        return typeof a === 'number' && typeof b === 'number'
          ? a === b
          : prepare(i, nested, fromValue, toValue, rootFrom, rootTo, depth + 1);
      });
    }
    for (const prop2 in toValue) {
      prepare(prop2, nested, fromValue, toValue, rootFrom, rootTo, depth + 1);
    }
    return true;
  }
  return false;
}

/**
 * Opening token of an `rgb()` colour inside a decomposed string.
 */
export const RGB = 'rgb(';
/**
 * Opening token of an `rgba()` colour inside a decomposed string.
 */
export const RGBA = 'rgba(';

/**
 * Tells whether the token at index `i` is a colour channel, which must stay
 * an integer.
 *
 * Never reads before index `0`: engines look up a negative index as a named
 * property along the prototype chain, far slower than an element read.
 *
 * @param v - Tokens of a decomposed string
 * @param i - Index of the token
 * @param r - Opening token of the colour notation
 * @defaultValue `'rgb('`
 * @returns `true` when the token is the red, green or blue channel
 */
export const isRGBColor = (
  v: ArrayLike<TweenValue>,
  i: number,
  r: string = RGB
): boolean =>
  typeof v[i] === 'number' &&
  ((i >= 1 && v[i - 1] === r) ||
    (i >= 3 && v[i - 3] === r) ||
    (i >= 5 && v[i - 5] === r));

/**
 * Joins the tokens of two decomposed strings at progress `t`.
 * Relative tokens (`"+=10"`) are committed into `fromValue` when the tween
 * reaches its end (`originalT === 1`).
 *
 * @param fromValue - Tokens of the start string
 * @param toValue - Tokens of the end string
 * @param t - Eased progress
 * @param originalT - Linear progress
 * @returns The interpolated string
 */
function recomposeString(
  fromValue: TweenList,
  toValue: TweenList,
  t: number,
  originalT: number | undefined
): string {
  let STRING_BUFFER = '';
  for (let i = 0, len = fromValue.length; i < len; i++) {
    const f = fromValue[i];
    // Literal text (and anything else that is not a number) is copied as is.
    if (typeof f !== 'number') {
      STRING_BUFFER += f;
      continue;
    }
    const e = toValue[i];
    let currentValue: number;
    if (typeof e === 'number') {
      currentValue = f + (e - f) * t;
    } else if (typeof e === 'string' && e[1] === '=') {
      currentValue = f + relative(e) * t;
      if (isColorChannel(fromValue, i)) {
        currentValue |= 0;
      }
      STRING_BUFFER += currentValue;
      if (originalT === 1) {
        fromValue[i] = f + relative(e);
      }
      continue;
    } else {
      currentValue = f + (Number(e) - f) * t;
    }
    if (isColorChannel(fromValue, i)) {
      currentValue |= 0;
    }
    STRING_BUFFER += currentValue;
  }
  return STRING_BUFFER;
}

/**
 * Number that a number is tweened to when its end value is a string.
 *
 * @param list - Tokens of the end string, e.g. of `"20px"`
 * @param fallback - Result for text without a number
 * @returns The first number in the text
 */
const firstNumber = (list: TweenList, fallback: number): number => {
  for (let i = 0, len = list.length; i < len; i++) {
    const token = list[i];
    if (typeof token === 'number') {
      return token;
    }
  }
  return fallback;
};

/**
 * Number-to-number step of {@link recompose}, done without the full call:
 * writes `from + (to - from) * t` into `target[key]` and reads it back, as the
 * full call does for its return value (the read is kept because the target
 * is the user's object and may have accessors).
 *
 * The parameter names and the assignment are spelled exactly as in
 * {@link recompose}: JavaScriptCore quotes the source text of a failing
 * expression in its `TypeError` message, so this keeps thrown errors
 * identical on Bun.
 *
 * @param objBag - Container that receives the interpolated value
 * @param prop - Property to write
 * @param fromValue - Start number
 * @param toValue - End number, different from `fromValue`
 * @param t - Eased progress
 */
const lerpInto = (
  objBag: TweenRecord,
  prop: TweenKey,
  fromValue: number,
  toValue: number,
  t: number
): void => {
  objBag[prop] = fromValue + (toValue - fromValue) * t;
  // biome-ignore lint/complexity/noUselessStatement: read kept for accessors
  objBag[prop];
};

/**
 * Writes the interpolated value of `prop` at progress `t` into `obj[prop]`.
 *
 * @param prop - Property to interpolate
 * @param obj - Container that receives the interpolated value
 * @param from - Container of start values
 * @param to - Container of end values
 * @param t - Eased progress
 * @param originalT - Linear progress; relative values are committed at `1`
 * @returns The interpolated value
 */
export function recompose(
  prop: TweenKey,
  obj: TweenContainer,
  from: TweenContainer,
  to: TweenContainer,
  t: number,
  originalT?: number
): TweenValue;
/**
 * String mode: `from` and `to` are the decomposed strings themselves and the
 * joined string is returned instead of being written anywhere.
 *
 * @param prop - Unused, pass `0`
 * @param obj - Unused, pass `0`
 * @param from - Tokens of the start string
 * @param to - Tokens of the end string
 * @param t - Eased progress
 * @param originalT - Linear progress; relative values are committed at `1`
 * @param stringBuffer - Selects string mode
 * @returns The interpolated string
 */
export function recompose(
  prop: 0,
  obj: 0,
  from: TweenValue,
  to: TweenValue,
  t: number,
  originalT: number,
  stringBuffer: true
): TweenValue;
export function recompose(
  prop: TweenKey,
  obj: TweenContainer | 0,
  from: TweenValue,
  to: TweenValue,
  t: number,
  originalT?: number,
  stringBuffer?: boolean
): TweenValue {
  if (typeof prop === 'object') {
    // See `decompose`
    prop = String(prop);
  }
  // In string mode there is no output container and `from`/`to` are values.
  const objBag = obj as TweenRecord;
  if (typeof prop === 'string' && isUnsafeKey(prop) && leadsOutside(objBag, prop)) {
    return undefined;
  }
  const fromBag = from as TweenRecord;
  const fromValue = stringBuffer ? from : fromBag[prop];
  const toValue = stringBuffer ? to : (to as TweenRecord)[prop];
  if (toValue === undefined) {
    return fromValue;
  }
  if (
    fromValue === undefined ||
    typeof fromValue === 'string' ||
    fromValue === toValue
  ) {
    return toValue;
  } else if (typeof fromValue === 'object' && typeof toValue === 'object') {
    if (!fromValue || !toValue) {
      return objBag[prop];
    }
    if (isStringList(fromValue) && isStringList(toValue)) {
      const STRING_BUFFER = recomposeString(
        fromValue,
        fromValue.end || toValue,
        t,
        originalT
      );
      if (!stringBuffer) {
        objBag[prop] = STRING_BUFFER;
      }
      return STRING_BUFFER;
    } else if (Array.isArray(fromValue) && fromValue[0] !== STRING_PROP) {
      const toList = bag(toValue);
      for (let i = 0, len = fromValue.length; i < len; i++) {
        const f = fromValue[i];
        const e = toList[i];
        if (f === e || typeof objBag[prop] === 'string') {
          continue;
        }
        const target = objBag[prop] as TweenContainer;
        if (isBuiltInMethod(target as TweenValue, prop)) {
          break;
        }
        if (typeof f === 'number' && typeof e === 'number') {
          lerpInto(bag(target), i, f, e, t);
        } else {
          recompose(i, target, fromValue, toValue, t, originalT);
        }
      }
    } else if (!Array.isArray(fromValue) || !fromValue.isString) {
      if (isNode(fromValue) || isNode(toValue)) {
        return objBag[prop];
      }
      const fromRecord = bag(fromValue);
      const toRecord = bag(toValue);
      for (const i in fromRecord) {
        const f = fromRecord[i];
        const e = toRecord[i];
        if (f === e) {
          continue;
        }
        const target = objBag[prop] as TweenContainer;
        if (isBuiltInMethod(target as TweenValue, prop)) {
          break;
        }
        if (typeof f === 'number' && typeof e === 'number') {
          if (isUnsafeKey(i) && leadsOutside(target, i)) {
            continue;
          }
          lerpInto(bag(target), i, f, e, t);
        } else {
          recompose(i, target, fromValue, toValue, t, originalT);
        }
      }
    }
  } else if (isBuiltInMethod(toValue, prop)) {
    // The end values have no such key: `toString` and the like are inherited
    return fromValue;
  } else if (typeof fromValue === 'number') {
    if (typeof toValue === 'string') {
      const value = fromValue + relative(toValue) * t;
      objBag[prop] = value;
      if (originalT === 1) {
        fromBag[prop] = value;
      }
    } else if (typeof toValue === 'number') {
      objBag[prop] = fromValue + (toValue - fromValue) * t;
    } else {
      // Legacy behaviour: anything else is coerced to a number
      const end = isStringList(toValue)
        ? firstNumber(toValue, fromValue)
        : Number(toValue);
      objBag[prop] = fromValue + (end - fromValue) * t;
    }
  } else if (typeof toValue === 'function') {
    objBag[prop] = toValue(t);
  }
  return objBag[prop];
}

/**
 * Puts a start value back, for a tween that begins again.
 *
 * Values inside `current` are written one by one, so that `current` stays the
 * object the user knows and never becomes the start value itself: the next
 * frame would change it. Strings are joined from their tokens.
 *
 * @param current - Value the tweened object has now
 * @param start - Prepared start value
 * @param done - Containers written so far, and new ones by their start value
 * @returns The value to store in the tweened object
 * @internal
 */
export function restore(
  current: TweenValue,
  start: TweenValue,
  done: Map<TweenContainer, TweenContainer> = new Map()
): TweenValue {
  if (!isContainer(start) || (!Array.isArray(start) && start.nodeType)) {
    return start;
  }
  if (isStringList(start)) {
    return joinText(start);
  }
  const isList = Array.isArray(start);
  let target = done.get(start);
  if (
    isContainer(current) &&
    current !== start &&
    Array.isArray(current) === isList &&
    !bag(current).nodeType
  ) {
    target = current;
  } else if (!target) {
    target = isList ? [] : {};
    done.set(start, target);
  }
  if (done.has(target)) {
    // Values that contain themselves
    return target;
  }
  done.set(target, target);
  const targetBag = bag(target);
  const startBag = bag(start);
  for (const key in startBag) {
    const value = startBag[key];
    if (
      value === undefined ||
      (isUnsafeKey(key) && leadsOutside(target, key))
    ) {
      continue;
    }
    const before = targetBag[key];
    const after = restore(before, value, done);
    if (after !== before) {
      targetBag[key] = after;
    }
  }
  return target;
}

// Dot notation => Object structure converter
// example
// {'scale.x.y.z':'VALUE'} => {scale:{x:{y:{z:'VALUE'}}}}
// Only works for 3-level parsing, after 3-level, parsing dot-notation not works as it's not affects
/**
 * Splits a property path at `.` and `[`, keeping the separators, after
 * dropping every `]`: `"a.b[0]"` becomes `["a", ".", "b", "[", "0"]`.
 *
 * Gives exactly what `path.replace(/\]/g, '').split(/([.[])/g)` gives, empty
 * pieces included, but in one scan of the code units: no intermediate string
 * without the brackets and no regular-expression split.
 *
 * @param path - Key in dot/bracket notation
 * @returns The names and separators of the path, in order
 */
const splitPath = (path: string): string[] => {
  const tokens: string[] = [];
  let piece = '';
  // Start of the run of plain code units not yet appended to `piece`
  let from = 0;
  for (let i = 0, len = path.length; i < len; i++) {
    const code = path.charCodeAt(i);
    // 46 is `.`, 91 is `[`, 93 is `]`
    if (code === 46 || code === 91) {
      // One element per `push`, and no concatenation when no `]` was
      // dropped: both keep JavaScriptCore on its fast paths
      tokens.push(piece === '' ? path.slice(from, i) : piece + path.slice(from, i));
      tokens.push(code === 46 ? '.' : '[');
      piece = '';
      from = i + 1;
    } else if (code === 93) {
      piece += path.slice(from, i);
      from = i + 1;
    }
  }
  tokens.push(piece === '' ? path.slice(from) : piece + path.slice(from));
  return tokens;
};
/**
 * Tells whether a path may go on into the value found at one of its steps.
 *
 * @param target - Container the step was looked up in
 * @param key - Step
 * @param value - Value found there
 * @returns `true` for objects, and for functions the container itself holds;
 * an inherited method such as `toString` is shared by the whole program
 */
const canEnter = (
  target: TweenRecord,
  key: TweenKey,
  value: TweenValue
): value is TweenContainer =>
  isContainer(value) ||
  (typeof value === 'function' &&
    Object.hasOwn(target, key) &&
    // A copy of an inherited function is that function, not one of its own
    value !== (Object.getPrototypeOf(target) as TweenRecord | null)?.[key]);

/**
 * Highest list index a path may reach past the end of a list. Copying and
 * tweening a list visits every slot, so `{"x[4294967294]": 1}` would otherwise
 * use up the memory or block the page for minutes.
 */
const MAX_INDEX = 100_000;

/**
 * Tells whether a step of a path would make a list longer than is sensible.
 *
 * @param target - Container the step is looked up in
 * @param key - Step
 * @returns `true` for the length of a list and for an index far past its end
 */
const isOutOfReach = (target: TweenRecord, key: TweenKey): boolean =>
  Array.isArray(target) &&
  (key === 'length' ||
    (Number(key) >= MAX_INDEX && Number(key) >= target.length));

/**
 * Moves the value stored under a dot/bracket notation key to its nested
 * location: `{'a.b': 1}` becomes `{a: {b: 1}}`. Missing containers on the way
 * are created, and so are those hidden by a value that can hold nothing.
 *
 * A key with `__proto__`, `constructor` or `prototype` among its steps is
 * removed together with its value (CWE-1321). So is one that makes a list
 * longer than {@link MAX_INDEX}, see {@link isOutOfReach}.
 *
 * @param obj - Container holding the key; updated in place
 * @param property - Key in dot/bracket notation, e.g. `"scale.x"` or `"a[0]"`
 */
const propExtract = (obj: TweenContainer, property: string): void => {
  let target = bag(obj);
  const value = target[property];
  target[property] = null;
  delete target[property];
  // Names at even positions, separators at odd ones
  const props = splitPath(property);
  const last = props.length - 1;
  // Checked on the steps, not on the key: splitting drops every `]`, so
  // `__pro]to__.x` only becomes `__proto__` here
  for (let i = 0; i <= last; i += 2) {
    if (isUnsafeKey(props[i]!)) {
      return;
    }
  }
  let isIndex = Array.isArray(obj);
  for (let i = 0; i < last; i += 2) {
    const key: TweenKey = isIndex ? Number(props[i]) : props[i]!;
    if (isOutOfReach(target, key)) {
      return;
    }
    isIndex = props[i + 1] === '[';
    let next = target[key];
    if (!canEnter(target, key, next)) {
      next = isIndex ? [] : {};
      target[key] = next;
    }
    target = bag(next);
  }
  const key: TweenKey = isIndex ? Number(props[last]) : props[last]!;
  if (!isOutOfReach(target, key)) {
    target[key] = value;
  }
};

/**
 * Tells whether a key uses dot or bracket notation.
 *
 * @param prop - Property key
 * @returns `true` for keys such as `"scale.x"` or `"points[0]"`
 */
const isNestedKey = (prop: string): boolean => {
  // Keys are a few characters long, so one scan costs less than two calls
  // of `indexOf`
  for (let i = 0, len = prop.length; i < len; i++) {
    const code = prop.charCodeAt(i);
    // 46 is `.`, 91 is `[`
    if (code === 46 || code === 91) {
      return true;
    }
  }
  return false;
};

/**
 * Tells whether a value holds other values.
 *
 * @param value - Value to test
 * @returns `true` for objects and arrays
 */
const isContainer = (value: TweenValue): value is TweenContainer =>
  typeof value === 'object' && !!value;

/**
 * Expands dot/bracket notation keys in place: `{'scale.x': 1}` becomes
 * `{scale: {x: 1}}`. Works up to three levels deep.
 *
 * @typeParam V - Type of the value
 * @param nested - Value to expand; anything but objects and arrays is left
 * alone
 * @returns The same value
 * @example
 * ```ts
 * import { utils } from 'es6-tween';
 *
 * utils.SET_NESTED({ 'position.x': 10 }); // { position: { x: 10 } }
 * ```
 */
export const SET_NESTED = function <V>(nested: V): V {
  // `V` is whatever the caller holds; only containers are walked.
  const level1 = nested as TweenValue;
  if (isContainer(level1)) {
    const bag1 = bag(level1);
    for (const prop in bag1) {
      if (isNestedKey(prop)) {
        propExtract(level1, prop);
        continue;
      }
      const level2 = readProperty(bag1, prop);
      if (isContainer(level2)) {
        const bag2 = bag(level2);
        for (const prop2 in bag2) {
          if (isNestedKey(prop2)) {
            propExtract(level2, prop2);
            continue;
          }
          const level3 = readProperty(bag2, prop2);
          if (isContainer(level3)) {
            for (const prop3 in bag(level3)) {
              if (isNestedKey(prop3)) {
                propExtract(level3, prop3);
              }
            }
          }
        }
      }
    }
  }
  return nested;
};
