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
 * Tokenizer of string values: splits whitespace, literal text and numbers
 * (with optional sign, relative prefix and exponent).
 */
export const NUM_REGEX: RegExp =
  /\s+|([A-Za-z?().,{}:""[\]#%]+)|([-+]=+)?([-+]+)?(?:\d+\.?\d*|\.?\d+)(?:[eE][-+]=?\d+)?/g;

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
 * Parses a relative number as written by the user.
 *
 * Runs on every frame of a relative tween. For the usual form, a `+` or `-`
 * sign, `=`, then a digit or `.`, it parses the text after `=` directly and
 * applies the sign by negation, which is exact, instead of building the
 * string `sign + rest` first: one string allocation less per call. Every
 * other form takes the original path, so results are identical.
 *
 * @param value - Relative value such as `"+=10"` or `"-=2.5"`
 * @returns The signed amount, e.g. `10` or `-2.5`
 */
const relative = (value: string): number => {
  const first = value.charCodeAt(2);
  if ((first >= 48 && first <= 57) || first === 46) {
    const sign = value.charCodeAt(0);
    if (sign === 43) {
      return parseFloat(value.slice(2));
    }
    if (sign === 45) {
      return -parseFloat(value.slice(2));
    }
  }
  return parseFloat(value[0] + value.substr(2));
};

/**
 * Tells whether a value is a decomposed string.
 *
 * @param value - Value to test
 * @returns `true` for a list carrying the `isString` marker
 */
const isStringList = (value: TweenValue): value is TweenList =>
  Array.isArray(value) && !!value.isString;

/**
 * Copies a value: objects are copied recursively, arrays are copied one level
 * deep, primitives, functions and DOM nodes are returned as they are.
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
  } else if (Array.isArray(source)) {
    return ([] as TweenValue[]).concat(source);
  } else if (source.nodeType) {
    return source;
  }
  const target: TweenRecord = {};
  for (const prop in source) {
    target[prop] = deepCopy(source[prop]);
  }
  return target;
}

/**
 * Tells whether a token of a string is literal text rather than a number.
 *
 * @param v - Token produced by {@link NUM_REGEX}
 * @returns `true` for text, whitespace and relative values such as `"+=5"`
 */
const isNaNForST = (v: string): boolean =>
  isNaN(+v) ||
  ((v[0] === '+' || v[0] === '-') && v[1] === '=') ||
  v === '' ||
  v === ' ';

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

/** Character class of a code unit: whitespace (`\s`). */
const CLASS_SPACE = 1;
/** Character class of a code unit: literal text. */
const CLASS_WORD = 2;

/**
 * Builds the ASCII character-class table of {@link NUM_REGEX}: whitespace
 * and the literal-text class `[A-Za-z?().,{}:"[\]#%]`.
 *
 * @returns Class per code unit `0..127` (`0` for every other character)
 */
const buildAsciiClasses = (): Uint8Array => {
  const table = new Uint8Array(128);
  for (const c of [9, 10, 11, 12, 13, 32]) {
    table[c] = CLASS_SPACE;
  }
  const word =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz?().,{}:"[]#%';
  for (let i = 0; i < word.length; i++) {
    table[word.charCodeAt(i)] = CLASS_WORD;
  }
  return table;
};

/**
 * Class of every ASCII code unit, so the hot predicates below cost one
 * bounds check and one byte load instead of a chain of comparisons.
 */
const ASCII_CLASS: Uint8Array = buildAsciiClasses();

/**
 * Tells whether a UTF-16 code unit is matched by `\s` in {@link NUM_REGEX}
 * (ECMAScript WhiteSpace and LineTerminator).
 *
 * @param c - Code unit
 * @returns `true` for whitespace
 */
const isSpaceCode = (c: number): boolean =>
  c < 128
    ? ASCII_CLASS[c] === CLASS_SPACE
    : c === 0xa0 ||
      c === 0x1680 ||
      (c >= 0x2000 && c <= 0x200a) ||
      c === 0x2028 ||
      c === 0x2029 ||
      c === 0x202f ||
      c === 0x205f ||
      c === 0x3000 ||
      c === 0xfeff;

/**
 * Tells whether a code unit belongs to the literal-text class
 * `[A-Za-z?().,{}:"[\]#%]` of {@link NUM_REGEX}.
 *
 * @param c - Code unit
 * @returns `true` for literal-text characters
 */
const isWordCode = (c: number): boolean =>
  c < 128 && ASCII_CLASS[c] === CLASS_WORD;

/**
 * Tells whether a code unit is an ASCII digit (`\d` without the `u` flag).
 *
 * @param c - Code unit, `NaN` past the end of the string
 * @returns `true` for `0`-`9`
 */
const isDigitCode = (c: number): boolean => c >= 48 && c <= 57;

/**
 * Tells whether a code unit is `+` or `-`.
 *
 * @param c - Code unit, `NaN` past the end of the string
 * @returns `true` for a sign
 */
const isSignCode = (c: number): boolean => c === 43 || c === 45;

/**
 * Longest mantissa text (digits plus an optional `.`) whose integer value is
 * always below `2 ** 53` (at most 15 digits, `< 1e15`), so it is accumulated
 * without rounding.
 */
const MAX_EXACT_DIGITS = 15;

/**
 * Exactly representable powers of ten, `1e0` to `1e22`.
 */
const POW10: readonly number[] = [
  1e0, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13,
  1e14, 1e15, 1e16, 1e17, 1e18, 1e19, 1e20, 1e21, 1e22,
];

/**
 * Builds the double nearest to `mant / 10 ** fracDigits`, bit-identical to
 * converting the decimal text with `+text`: both operands are exact doubles
 * and IEEE-754 division rounds correctly once, so the result is the
 * correctly rounded decimal value (Clinger's fast path).
 *
 * @param mant - Integer mantissa, below `2 ** 53`
 * @param fracDigits - Digits after the decimal point, at most 15
 * @param negative - Whether the number had a `-` sign (`-0` stays `-0`)
 * @returns The number
 */
const exactDecimal = (
  mant: number,
  fracDigits: number,
  negative: boolean
): number => {
  const value = fracDigits === 0 ? mant : mant / (POW10[fracDigits] as number);
  return negative ? -value : value;
};

/**
 * Splits a string exactly like `str.match(NUM_REGEX)` followed by the
 * text/number classification of {@link isNaNForST}, in one left-to-right
 * pass without regular expressions or intermediate token arrays.
 *
 * Mirrors the alternation order of {@link NUM_REGEX} at every position:
 * whitespace run, literal-text run, then a number with optional relative
 * prefix (`[-+]=+`), sign run and signed exponent. Characters that start
 * none of them are skipped, as `match` does.
 *
 * @param str - String to split; not a hex colour
 * @returns The tokens; the caller sets the `isString` marker
 */
const tokenize = (str: string): DecomposedString => {
  const parts: StringPart[] = [];
  const len = str.length;
  let p = 0;
  while (p < len) {
    const c = str.charCodeAt(p);
    let q = p + 1;
    if (isSpaceCode(c)) {
      while (q < len && isSpaceCode(str.charCodeAt(q))) {
        q++;
      }
      // A lone space stays text; other whitespace runs are numeric (`+'\t'`
      // is `0`), exactly as the legacy classification decides.
      parts.push(c === 32 && q === p + 1 ? ' ' : classify(str.slice(p, q)));
      p = q;
      continue;
    }
    if (isWordCode(c)) {
      while (q < len && isWordCode(str.charCodeAt(q))) {
        q++;
      }
      const word = str.slice(p, q);
      // The only literal-text run that converts to a number is `Infinity`.
      parts.push(word === 'Infinity' ? Infinity : word);
      p = q;
      continue;
    }
    // Number: ([-+]=+)?([-+]+)?(?:\d+\.?\d*|\.?\d+)(?:[eE][-+]=?\d+)?
    q = p;
    let numeric = true;
    if (isSignCode(c) && str.charCodeAt(p + 1) === 61) {
      q = p + 2;
      while (str.charCodeAt(q) === 61) {
        q++;
      }
      numeric = false;
    }
    const signStart = q;
    while (isSignCode(str.charCodeAt(q))) {
      q++;
    }
    if (q - signStart > 1) {
      numeric = false;
    }
    // Digits are accumulated into an integer mantissa on the way, so short
    // numbers need neither a substring nor a string-to-number conversion.
    const mantStart = q;
    let mant = 0;
    let fracStart = -1;
    let d = str.charCodeAt(q);
    if (isDigitCode(d)) {
      do {
        mant = mant * 10 + (d - 48);
        d = str.charCodeAt(++q);
      } while (isDigitCode(d));
      if (d === 46) {
        fracStart = q + 1;
        d = str.charCodeAt(++q);
        while (isDigitCode(d)) {
          mant = mant * 10 + (d - 48);
          d = str.charCodeAt(++q);
        }
      }
    } else if (d === 46 && isDigitCode(str.charCodeAt(q + 1))) {
      fracStart = ++q;
      d = str.charCodeAt(q);
      do {
        mant = mant * 10 + (d - 48);
        d = str.charCodeAt(++q);
      } while (isDigitCode(d));
    } else {
      // No number starts here. None starts at the earlier signs of the run
      // either, as each would reach this same character, so go on at the last
      // sign (which may open a relative prefix). Moving on by one character,
      // as `match` does, takes quadratic time on a long run of signs.
      p = q - signStart > 1 ? q - 1 : p + 1;
      continue;
    }
    const mantEnd = q;
    let exact = true;
    if (d === 69 || d === 101) {
      const s = str.charCodeAt(q + 1);
      if (isSignCode(s)) {
        let e = q + 2;
        const eq = str.charCodeAt(e) === 61;
        if (eq) {
          e++;
        }
        if (isDigitCode(str.charCodeAt(e))) {
          do {
            e++;
          } while (isDigitCode(str.charCodeAt(e)));
          q = e;
          exact = false;
          if (eq) {
            numeric = false;
          }
        }
      }
    }
    if (!numeric) {
      parts.push(str.slice(p, q));
    } else if (exact && mantEnd - mantStart <= MAX_EXACT_DIGITS) {
      parts.push(
        exactDecimal(
          mant,
          fracStart < 0 ? 0 : mantEnd - fracStart,
          str.charCodeAt(signStart) === 45
        )
      );
    } else {
      parts.push(+str.slice(p, q));
    }
    p = q;
  }
  return parts as DecomposedString;
};

/**
 * Converts a token like the legacy tokenizer did: text stays a string,
 * anything that reads as a number becomes one.
 *
 * @param v - Token
 * @returns The token or its numeric value
 */
const classify = (v: string): StringPart => (isNaNForST(v) ? v : +v);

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
 * utils.decomposeString('#fff'); // ['rgb(', 255, ', ', 255, ', ', 255, ')']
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
  const value = isHexColor(fromValue)
    ? hexTokens(fromValue)
    : tokenize(fromValue);
  value.isString = true;
  return value;
}

/**
 * Merges neighbouring tokens that do not change into one literal, in place.
 *
 * Gives the same lists as the `splice` loop in {@link decompose}, which moves
 * both tails for every merged token and so needs quadratic time on long
 * strings. Here every token moves at most once: `last` is the last finished
 * token, and each next token is either joined to it or stored after it.
 *
 * Only for two lists fresh from {@link decomposeString}: those are dense and
 * hold only strings and numbers, so no user code can observe the difference.
 *
 * @param from - Tokens of the start string; updated in place
 * @param to - Tokens of the end string; updated in place
 */
const mergeUnchangedTokens = (from: TweenList, to: TweenList): void => {
  const fromLen = from.length;
  const toLen = to.length;
  // Tokens past the end of the shorter list have no counterpart to equal
  const paired = fromLen < toLen ? fromLen : toLen;
  let last = 0;
  for (let i = 1; i < paired; i++) {
    const currFrom = from[i];
    const currTo = to[i];
    const prevFrom = from[last];
    if (currFrom === currTo && typeof prevFrom === 'string') {
      const prevTo = to[last];
      from[last] = prevFrom + currFrom;
      to[last] =
        typeof prevTo === 'number' && typeof currTo === 'number'
          ? prevTo + currTo
          : '' + prevTo + currTo;
    } else {
      last++;
      from[last] = currFrom;
      to[last] = currTo;
    }
  }
  const removed = paired - last - 1;
  if (removed > 0) {
    for (let i = paired; i < fromLen; i++) {
      from[i - removed] = from[i];
    }
    for (let i = paired; i < toLen; i++) {
      to[i - removed] = to[i];
    }
    from.length = fromLen - removed;
    to.length = toLen - removed;
  }
};

/**
 * Prepares `from[prop]` and `to[prop]` for interpolation: strings are split
 * into tokens in place, nested containers are walked recursively.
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
  const fromBag = bag(from);
  const toBag = bag(to);
  const fromValue = fromBag[prop];
  const toValue = toBag[prop];

  if (fromValue === toValue) {
    return true;
  } else if (
    Array.isArray(fromValue) &&
    Array.isArray(toValue) &&
    fromValue.length === toValue.length
  ) {
    for (let i = 0, len = toValue.length; i < len; i++) {
      const a = fromValue[i];
      const b = toValue[i];

      if (a === b || (typeof a === 'number' && typeof b === 'number')) {
        continue;
      } else {
        decompose(i, bag(obj)[prop] as TweenContainer, fromValue, toValue);
      }
    }
  }
  if (typeof fromValue === 'number' && typeof toValue === 'number') {
    //
  } else if (isStringList(fromValue) && isStringList(toValue)) {
    //
  } else if (typeof fromValue === 'string' && Array.isArray(toValue)) {
    const fromValue1 = decomposeString(fromValue);
    const toValues = toValue.map((v) => decomposeString(v));

    fromBag[prop] = fromValue1;
    toBag[prop] = toValues;
    return true;
  } else if (typeof fromValue === 'string' || typeof toValue === 'string') {
    const fromValue1: TweenValue =
      Array.isArray(fromValue) && fromValue[0] === STRING_PROP
        ? fromValue
        : decomposeString(fromValue);
    const toValue1: TweenValue =
      Array.isArray(toValue) && toValue[0] === STRING_PROP
        ? toValue
        : decomposeString(toValue);

    if (fromValue1 === undefined) {
      return;
    }
    if (Array.isArray(fromValue1) && Array.isArray(toValue1)) {
      if (typeof fromValue === 'string' && typeof toValue === 'string') {
        mergeUnchangedTokens(fromValue1, toValue1);
        fromBag[prop] = fromValue1;
        toBag[prop] = toValue1;
        return true;
      }
      // Same merge for lists supplied by the user, which may be sparse or
      // hold any value: `splice` keeps its exact semantics for them
      let i = 1;
      while (i < fromValue1.length) {
        const prevFrom = fromValue1[i - 1];
        const prevTo = toValue1[i - 1];
        const currTo = toValue1[i];
        if (fromValue1[i] === currTo && typeof prevFrom === 'string') {
          fromValue1.splice(i - 1, 2, prevFrom + fromValue1[i]);
          toValue1.splice(
            i - 1,
            2,
            typeof prevTo === 'number' && typeof currTo === 'number'
              ? prevTo + currTo
              : '' + prevTo + currTo
          );
        } else {
          i++;
        }
      }
    }

    if (Array.isArray(fromValue1) && fromValue1[0] === STRING_PROP) {
      fromValue1.shift();
    }
    if (Array.isArray(toValue1) && toValue1[0] === STRING_PROP) {
      toValue1.shift();
    }

    fromBag[prop] = fromValue1;
    toBag[prop] = toValue1;
    return true;
  } else if (typeof fromValue === 'object' && typeof toValue === 'object') {
    if (toValue === null) {
      return true;
    } else if (fromValue === null) {
      return false;
    }
    const nested = bag(obj)[prop] as TweenContainer;
    if (Array.isArray(fromValue) && !fromValue.isString) {
      return fromValue.map((_v, i) => decompose(i, nested, fromValue, toValue));
    } else {
      for (const prop2 in toValue) {
        decompose(prop2, nested, fromValue, toValue);
      }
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
 * Tells whether the number token at index `i` of a decomposed string is a
 * colour channel of an `rgb()` or `rgba()` colour, which must stay an integer.
 *
 * Same answer as `isRGBColor(v, i) || isRGBColor(v, i, RGBA)` for a number
 * token, but it never reads before index `0`: a negative index is not an
 * array element for the engine, it is looked up as a named property along the
 * prototype chain, which is far slower than an element read.
 *
 * @param v - Tokens of a decomposed string
 * @param i - Index of a number token
 * @returns `true` when one of the tokens 1, 3 or 5 places before is `'rgb('`
 * or `'rgba('`
 */
const isColorChannel = (v: TweenList, i: number): boolean => {
  if (i < 1) {
    return false;
  }
  let opening = v[i - 1];
  if (opening === RGB || opening === RGBA) {
    return true;
  }
  if (i < 3) {
    return false;
  }
  opening = v[i - 3];
  if (opening === RGB || opening === RGBA) {
    return true;
  }
  if (i < 5) {
    return false;
  }
  opening = v[i - 5];
  return opening === RGB || opening === RGBA;
};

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
  // In string mode there is no output container and `from`/`to` are values.
  const objBag = obj as TweenRecord;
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
      const STRING_BUFFER = recomposeString(fromValue, toValue, t, originalT);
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
        if (typeof f === 'number' && typeof e === 'number') {
          lerpInto(bag(target), i, f, e, t);
        } else {
          recompose(i, target, fromValue, toValue, t, originalT);
        }
      }
    } else if (!Array.isArray(fromValue) || !fromValue.isString) {
      const fromRecord = bag(fromValue);
      const toRecord = bag(toValue);
      for (const i in fromRecord) {
        const f = fromRecord[i];
        const e = toRecord[i];
        if (f === e) {
          continue;
        }
        const target = objBag[prop] as TweenContainer;
        if (typeof f === 'number' && typeof e === 'number') {
          lerpInto(bag(target), i, f, e, t);
        } else {
          recompose(i, target, fromValue, toValue, t, originalT);
        }
      }
    }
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
      objBag[prop] = fromValue + (Number(toValue) - fromValue) * t;
    }
  } else if (typeof toValue === 'function') {
    objBag[prop] = toValue(t);
  }
  return objBag[prop];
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
 * Moves the value stored under a dot/bracket notation key to its nested
 * location: `{'a.b': 1}` becomes `{a: {b: 1}}`.
 *
 * @param obj - Container holding the key; updated in place
 * @param property - Key in dot/bracket notation, e.g. `"scale.x"` or `"a[0]"`
 * @returns The innermost value or container that was reached
 */
const propExtract = function (
  obj: TweenContainer,
  property: string
): TweenValue {
  const root = bag(obj);
  const value = root[property];
  const props = splitPath(property);
  const propsLastIndex = props.length - 1;
  let lastArr = Array.isArray(obj);
  let lastObj = typeof obj === 'object' && !lastArr;
  if (lastObj) {
    root[property] = null;
    delete root[property];
  } else if (Array.isArray(obj)) {
    // Legacy behaviour: the index is coerced from the property name
    obj.splice(Number(property), 1);
  }
  return props.reduce<TweenValue>((nested, token, index) => {
    const target = nested as TweenRecord;
    let prop: TweenKey = token;
    if (lastArr) {
      if (prop !== '.' && prop !== '[') {
        prop = Number(prop);
      }
    }
    const nextProp = props[index + 1];
    const nextIsArray = nextProp === '[';
    if (prop === '.' || prop === '[') {
      if (prop === '.') {
        lastObj = true;
        lastArr = false;
      } else if (prop === '[') {
        lastObj = false;
        lastArr = true;
      }
      return nested;
    } else if (target[prop] === undefined) {
      if (lastArr || lastObj) {
        target[prop] =
          index === propsLastIndex
            ? value
            : lastArr || nextIsArray
              ? []
              : lastObj
                ? {}
                : null;
        lastObj = lastArr = false;
        return target[prop];
      }
    } else if (target[prop] !== undefined) {
      if (index === propsLastIndex) {
        target[prop] = value;
      }
      return target[prop];
    }
    return nested;
  }, obj);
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
      const level2 = bag1[prop];
      if (isContainer(level2)) {
        const bag2 = bag(level2);
        for (const prop2 in bag2) {
          if (isNestedKey(prop2)) {
            propExtract(level2, prop2);
            continue;
          }
          const level3 = bag2[prop2];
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
