import type {
  DecomposedString,
  StringPart,
  TweenContainer,
  TweenList,
  TweenRecord,
  TweenValue
} from './constants.ts';

// Internal helpers of the string engine shared by `constants.ts`,
// `Interpolator.ts` and `Tween.ts`. They live in their own module because
// everything that `constants.ts` exports is public as `utils`.

/** Most digits whose integer value is always an exact double (below `1e15`). */
const MAX_EXACT_DIGITS = 15;

/** Powers of ten by exponent, all exact doubles. */
const POW10: readonly number[] = [
  1e0, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13,
  1e14, 1e15
];

/**
 * Parses a relative number as written by the user, the reference for
 * {@link relative}.
 *
 * @param value - Relative value such as `"+=10"` or `"-=2.5"`
 * @returns The signed amount, e.g. `10` or `-2.5`
 */
const parseRelative = (value: string): number =>
  parseFloat(value[0] + value.substr(2));

/**
 * Same result as {@link parseRelative}, without building a string: a relative
 * tween parses the same value on every frame. The digits are gathered into an
 * integer, and one division of two exact doubles rounds to the nearest double,
 * which is what `parseFloat` returns. Long numbers, exponents and anything
 * that does not start with a number are left to {@link parseRelative}.
 *
 * @param value - Relative value such as `"+=10"` or `"-=2.5"`
 * @returns The signed amount, e.g. `10` or `-2.5`
 */
export const relative = (value: string): number => {
  const sign = value.charCodeAt(0);
  let digits = 0;
  let mantissa = 0;
  // 43 is `+`, 45 is `-`, 48 to 57 are the digits, 46 is `.`
  if (sign >= 48 && sign <= 57) {
    // Legacy behaviour: only the second character is dropped, so `"100px"`
    // reads as `"10px"`
    mantissa = sign - 48;
    digits = 1;
  } else if (sign !== 43 && sign !== 45) {
    return parseRelative(value);
  }
  let fraction = -1;
  let i = 2;
  for (const { length } = value; i < length; i++) {
    const code = value.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      if (++digits > MAX_EXACT_DIGITS) {
        return parseRelative(value);
      }
      mantissa = mantissa * 10 + (code - 48);
      if (fraction >= 0) {
        fraction++;
      }
    } else if (code === 46 && fraction < 0) {
      fraction = 0;
    } else {
      if ((code === 69 || code === 101) && !(value.charCodeAt(i + 1) > 57)) {
        // `e` or `E` that may start an exponent (`"+=10em"` has none)
        return parseRelative(value);
      }
      break;
    }
  }
  if (digits === 0) {
    return parseRelative(value);
  }
  const amount = fraction > 0 ? mantissa / POW10[fraction]! : mantissa;
  return sign === 45 ? -amount : amount;
};

/** Character class of a code unit: whitespace (`\s`). */
const CLASS_SPACE = 1;
/** Character class of a code unit: digit. */
const CLASS_DIGIT = 2;
/** Character class of a code unit: `+` or `-`. */
const CLASS_SIGN = 3;

/**
 * Builds the table behind {@link ASCII_CLASS}.
 *
 * @returns Class per code unit `0..127` (`0` for literal text)
 */
const buildAsciiClasses = (): Uint8Array => {
  const table = new Uint8Array(128);
  for (const c of [9, 10, 11, 12, 13, 32]) {
    table[c] = CLASS_SPACE;
  }
  table.fill(CLASS_DIGIT, 48, 58);
  table[43] = table[45] = CLASS_SIGN;
  return table;
};

/**
 * Class of every ASCII code unit, so that classifying a character costs one
 * bounds check and one byte load instead of a chain of comparisons.
 */
const ASCII_CLASS: Uint8Array = buildAsciiClasses();

/**
 * Tells whether a UTF-16 code unit is matched by `\s`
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
  const value = fracDigits === 0 ? mant : mant / POW10[fracDigits]!;
  return negative ? -value : value;
};

/**
 * Tells whether the digits of a number start at `p`.
 *
 * @param str - String
 * @param p - Position
 * @returns `true` for a digit, or a `.` followed by one
 */
const startsDigits = (str: string, p: number): boolean => {
  const c = str.charCodeAt(p);
  return isDigitCode(c) || (c === 46 && isDigitCode(str.charCodeAt(p + 1)));
};

/**
 * Tells whether a `.` behind this character starts a number, as in `,.5` or
 * `(.5`. Behind anything else it is text: `img.5`, `v1.2.3`.
 *
 * @param c - Code unit before the `.`, `NaN` at the start of the string
 * @returns `true` at the start and behind whitespace, `(`, `[`, `,`, `:`, `/`
 * and `*`
 */
const opensFraction = (c: number): boolean =>
  !(c > 32) ||
  c === 40 ||
  c === 42 ||
  c === 44 ||
  c === 47 ||
  c === 58 ||
  c === 91;

/**
 * Finds the end of the literal text at `p`: the next whitespace, digit, or
 * sign that belongs to a number. Other signs (`ease-in`, `100% - 5px`) are text.
 *
 * Runs of signs and `=` are looked at a fixed number of times, so the time
 * stays linear on any input.
 *
 * @param str - String
 * @param p - Position to start at
 * @returns The end of the text; `p` itself when a number starts there
 */
const literalEnd = (str: string, p: number): number => {
  const len = str.length;
  let q = p;
  while (q < len) {
    const c = str.charCodeAt(q);
    if (c > 127) {
      if (isSpaceCode(c)) {
        return q;
      }
      q++;
      continue;
    }
    const kind = ASCII_CLASS[c];
    if (kind === 0) {
      // 46 is `.`
      if (
        c === 46 &&
        isDigitCode(str.charCodeAt(q + 1)) &&
        opensFraction(str.charCodeAt(q - 1))
      ) {
        return q;
      }
      q++;
      continue;
    }
    if (kind !== CLASS_SIGN) {
      return q;
    }
    let end = q + 1;
    while (isSignCode(str.charCodeAt(end))) {
      end++;
    }
    if (startsDigits(str, end)) {
      return q;
    }
    if (str.charCodeAt(end) === 61) {
      // The last sign may open a relative number: `+=5`, `-=-5`
      let after = end + 1;
      while (str.charCodeAt(after) === 61) {
        after++;
      }
      let digits = after;
      while (isSignCode(str.charCodeAt(digits))) {
        digits++;
      }
      if (startsDigits(str, digits)) {
        return end - 1;
      }
      q = after;
    } else {
      q = end;
    }
  }
  return q;
};

/** The only literal text that is a number. */
const INFINITY = /^[-+]?Infinity$/;

/**
 * How many zero-padded numbers, such as `007`, {@link tokenize} has read. A
 * number token cannot hold its spelling, so callers that see this grow hand
 * their tokens to {@link keepSpelling}.
 */
export let paddedNumbers = 0;

/**
 * Splits a string into whitespace, literal text and numbers in one
 * left-to-right pass. No character is lost: joining the tokens gives the
 * string back, apart from the way its numbers are written.
 *
 * A number may have signs, a relative prefix (`+=`, `-=`) and an exponent with
 * a sign. With more than one sign, or with a prefix, it stays text.
 *
 * @param str - String to split
 * @param spelled - Keep zero-padded numbers as text
 * @returns The tokens
 */
export const tokenize = (
  str: string,
  spelled = false
): DecomposedString => {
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
      parts.push(c === 32 && q === p + 1 ? ' ' : str.slice(p, q));
      p = q;
      continue;
    }
    if (!isDigitCode(c)) {
      q = literalEnd(str, p);
      if (q > p) {
        const text = str.slice(p, q);
        parts.push(
          (text.length === 8 || text.length === 9) && INFINITY.test(text)
            ? +text
            : text
        );
        p = q;
        continue;
      }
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
      // 48 is `0`: a zero in front of another digit
      if (d === 48 && isDigitCode(str.charCodeAt(q + 1))) {
        paddedNumbers++;
        numeric &&= !spelled;
      }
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
    } else {
      // A `.` with a digit behind it, or no number would start here
      fracStart = ++q;
      d = str.charCodeAt(q);
      do {
        mant = mant * 10 + (d - 48);
        d = str.charCodeAt(++q);
      } while (isDigitCode(d));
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
  const tokens = parts as DecomposedString;
  tokens.isString = true;
  return tokens;
};

/**
 * Keeps zero-padded numbers that do not change as they were written, so that
 * `img007` and `#00ff00` in a longer text survive. Numbers that change are
 * left as numbers.
 *
 * @param startText - Text of the start value
 * @param endText - Text of the end value
 * @param from - Unmerged tokens of the start value; updated in place
 * @param to - Tokens of the end value that face them; updated in place
 * @param aligned - `to` was rebuilt by {@link alignTokens}
 */
export const keepSpelling = (
  startText: string,
  endText: string,
  from: TweenList,
  to: TweenList,
  aligned: boolean
): void => {
  const starts = tokenize(startText, true);
  const ends = tokenize(endText, true);
  for (let i = 0, len = from.length; i < len; i++) {
    const text = starts[i];
    if (
      typeof text === 'string' &&
      typeof from[i] === 'number' &&
      from[i] === to[i] &&
      (aligned || ends[i] === text)
    ) {
      from[i] = to[i] = text;
    }
  }
};

/**
 * Tells whether a token opens an `rgb()` or `rgba()` colour. Spaces after the
 * bracket, as in `rgb( 0 , 0 , 0 )`, have been merged into the token.
 *
 * @param token - Token of a decomposed string
 * @returns `true` for `'rgb('` and `'rgba('`, with or without spaces behind
 */
const opensColor = (token: TweenValue): boolean => {
  if (token === 'rgb(' || token === 'rgba(') {
    return true;
  }
  // 114 is `r`: rules out most text before the slower test
  if (
    typeof token !== 'string' ||
    token.length < 5 ||
    token.charCodeAt(0) !== 114
  ) {
    return false;
  }
  const text = token.trimEnd();
  return text === 'rgb(' || text === 'rgba(';
};

/**
 * Tells whether the number token at index `i` of a decomposed string is a
 * colour channel of an `rgb()` or `rgba()` colour, which must stay an integer.
 *
 * It never reads before index `0`: a negative index is not an array element
 * for the engine, it is looked up as a named property along the prototype
 * chain, which is far slower than an element read.
 *
 * @param list - Tokens of a decomposed string, merged by {@link mergeTokens}
 * @param i - Index of a number token
 * @returns `true` when the colour opens 1, 3 or 5 tokens before
 */
export const isColorChannel = (list: TweenList, i: number): boolean =>
  i >= 1 &&
  (opensColor(list[i - 1]) ||
    (i >= 3 &&
      (opensColor(list[i - 3]) || (i >= 5 && opensColor(list[i - 5])))));

/**
 * Reads `from[key]` for a loop that enumerates `from`.
 *
 * Written inside the `for...in` loop, V8 compiles the read to one that expects
 * the first name it saw. It fails at the second name, and the function around
 * it is thrown out of optimised code again and again. The read has to be in a
 * function of its own.
 *
 * @typeParam V - Type of the values
 * @param from - Container that is enumerated
 * @param key - Current name
 * @returns The value
 */
export const readProperty = <V>(from: Record<string, V>, key: string): V =>
  from[key] as V;

/**
 * Text of a decomposed string.
 *
 * @param list - Tokens
 * @returns The tokens joined, without the legacy marker in front
 */
export const joinText = (list: TweenList): string =>
  (list[0] === 'STRING_PROP' ? list.slice(1) : list).join('');

/**
 * Tells whether a whole end value is written as a relative amount.
 *
 * @param text - End value, e.g. `"+=5"`
 * @returns `true` when it starts with `+=` or `-=`
 */
export const isRelativeText = (text: string): boolean =>
  isSignCode(text.charCodeAt(0)) && text.charCodeAt(1) === 61;

/**
 * Tells whether a start number can be interpolated towards a token.
 *
 * @param token - Token of the end string
 * @returns `true` for a number or a relative amount
 */
const isTarget = (token: TweenValue): boolean =>
  typeof token === 'number' ||
  (typeof token === 'string' && token[1] === '=' && !isNaN(relative(token)));

/**
 * Makes sure that every start number faces an end number. Strings with the
 * same layout are used as they are. Otherwise the numbers are paired in the
 * order they appear in: the text comes from the start string anyway, and a
 * start number without a partner keeps its value.
 *
 * @param from - Tokens of the start string
 * @param to - Tokens of the end string
 * @returns `to`, or a new list that fits `from`
 */
export const alignTokens = (from: TweenList, to: TweenList): TweenList => {
  let i = 0;
  const len = from.length;
  while (i < len && (typeof from[i] !== 'number' || isTarget(to[i]))) {
    i++;
  }
  if (i === len) {
    return to;
  }
  const targets = to.filter(isTarget);
  let next = 0;
  const aligned: TweenList = from.map((token) =>
    typeof token === 'number' && next < targets.length ? targets[next++] : token
  );
  aligned.isString = true;
  return aligned;
};

/**
 * Tells whether a container is a DOM node, which is never copied.
 *
 * @param value - Object or array
 * @returns `true` when it has a `nodeType`
 */
const isNode = (value: TweenContainer): boolean =>
  !Array.isArray(value) && !!value.nodeType;

/**
 * Tells whether a container was made by a class, so that a copy as a plain
 * object would lose its methods.
 *
 * @param value - Object or array
 * @returns `false` for arrays and plain objects
 */
const isInstance = (value: TweenContainer): boolean => {
  if (Array.isArray(value)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto !== Object.prototype && proto !== null;
};

/**
 * Copies one level of a container. A key named `__proto__` is left out.
 *
 * @typeParam C - Type of the container
 * @param source - Object or array to copy
 * @returns The copy; inherited values become its own
 */
export const shallowCopy = <C extends TweenContainer>(source: C): C => {
  if (Array.isArray(source)) {
    return source.slice() as unknown as C;
  }
  const from: TweenRecord = source as TweenRecord;
  if (Object.getPrototypeOf(from) === Object.prototype) {
    // The usual case, and faster than the loop below. Spread copies an own
    // `__proto__` as a key, it does not run the setter
    const plain: TweenRecord = { ...from };
    for (const key in plain) {
      if (key === '__proto__') {
        delete plain[key];
      }
    }
    return plain as C;
  }
  const copy: TweenRecord = {};
  for (const key in from) {
    if (key !== '__proto__') {
      copy[key] = readProperty(from, key);
    }
  }
  return copy as C;
};

/** Copies of {@link copyContainer} by the container they were made from. */
type Copies = Map<TweenContainer, TweenContainer>;

/**
 * Records that `source` is being copied. The outermost container is only
 * passed on as `parent`; the map is made one level below it, so the usual
 * value with a single nesting level does without one.
 *
 * @param known - Copies made so far
 * @param source - Container that holds other containers
 * @param target - Copy of `source`
 * @param parent - Container around `source`, if any
 * @param parentCopy - Copy of `parent`
 * @returns The copies to look containers up in, if there are any yet
 */
const register = (
  known: Copies | undefined,
  source: TweenContainer,
  target: TweenContainer,
  parent: TweenContainer | undefined,
  parentCopy: TweenContainer | undefined
): Copies | undefined => {
  if (known) {
    return known.set(source, target);
  }
  return parent && parentCopy
    ? new Map([[parent, parentCopy]]).set(source, target)
    : undefined;
};

/**
 * Copies an object or array with everything in it. Functions and DOM nodes are
 * shared with the copy, the marker of a decomposed string is kept.
 *
 * A key named `__proto__` is left out: `JSON.parse` creates it as an ordinary
 * key, but assigning it would replace the prototype of the copy.
 *
 * @param source - Object or array to copy
 * @param known - Copies made so far. Only containers that hold other
 * containers are entered: that ends cycles, and flat values cost nothing
 * @param legacy - Copy as `deepCopy` always did: `null` in an object becomes
 * `{}`, and a list shares the class instances it holds
 * @param parent - Container around `source` while `known` is not needed yet
 * @param parentCopy - Copy of `parent`
 * @returns The copy
 */
export const copyContainer = (
  source: TweenContainer,
  known: Copies | undefined,
  legacy: boolean,
  parent?: TweenContainer,
  parentCopy?: TweenContainer
): TweenContainer => {
  // `source` is registered when its first container is found
  let copies = known;
  let isKnown = false;
  if (Array.isArray(source)) {
    const list: TweenList = ([] as TweenValue[]).concat(source);
    if (source.isString) {
      list.isString = true;
    }
    for (let i = 0, len = list.length; i < len; i++) {
      const value = list[i];
      if (
        typeof value !== 'object' ||
        value === null ||
        isNode(value) ||
        (legacy && isInstance(value))
      ) {
        continue;
      }
      if (!isKnown) {
        isKnown = true;
        copies = register(known, source, list, parent, parentCopy);
      }
      list[i] =
        value === source
          ? list
          : (copies?.get(value) ??
            copyContainer(value, copies, legacy, source, list));
    }
    return list;
  }
  const isPlain = Object.getPrototypeOf(source) === Object.prototype;
  const record: TweenRecord = isPlain ? { ...source } : {};
  for (const prop in source) {
    if (prop === '__proto__') {
      if (isPlain) {
        delete record[prop];
      }
      continue;
    }
    const value = readProperty(source, prop);
    if (typeof value !== 'object' || (value !== null && isNode(value))) {
      if (!isPlain) {
        record[prop] = value;
      }
    } else if (value === null) {
      record[prop] = legacy ? {} : null;
    } else {
      if (!isKnown) {
        isKnown = true;
        copies = register(known, source, record, parent, parentCopy);
      }
      record[prop] =
        value === source
          ? record
          : (copies?.get(value) ??
            copyContainer(value, copies, legacy, source, record));
    }
  }
  return record;
};

/**
 * Copies a value with everything in it; DOM nodes are returned as they are.
 *
 * @param value - Object, array or node
 * @returns The copy
 */
export const copyValue = (value: TweenContainer): TweenContainer =>
  isNode(value) ? value : copyContainer(value, undefined, false);

/**
 * Tells whether {@link mergeInOnePass} leaves a list exactly as the `splice`
 * loop of {@link mergeTokens} would. It does for extensible lists without
 * holes or `undefined`, which includes every list made by `decomposeString`.
 * On frozen and sealed lists `splice` throws part-way, and holes can compare
 * equal to tokens past the end of the other list; those keep the `splice`
 * loop, so they end in the same state and with the same error as ever.
 *
 * @param list - Tokens to check
 * @returns `true` when the single pass may update the list
 */
const isPlainTokenList = (list: TweenList): boolean => {
  if (!Object.isExtensible(list)) {
    return false;
  }
  for (let i = 0, len = list.length; i < len; i++) {
    if (list[i] === undefined) {
      return false;
    }
  }
  return true;
};

/**
 * Merges neighbouring tokens that do not change into one literal, in place.
 *
 * Gives the same lists as the `splice` loop in {@link mergeTokens}, which
 * moves both tails for every merged token and so needs quadratic time on long
 * strings. Here every token moves at most once: `last` is the last finished
 * token, and each next token is either joined to it or stored after it.
 *
 * Only for lists that pass {@link isPlainTokenList}.
 *
 * @param from - Tokens of the start string; updated in place
 * @param to - Tokens of the end string; updated in place
 */
const mergeInOnePass = (from: TweenList, to: TweenList): void => {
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
      to[last] = '' + prevTo + currTo;
    } else {
      last++;
      if (last !== i) {
        from[last] = currFrom;
        to[last] = currTo;
      }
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
 * Merges neighbouring tokens that do not change into one literal, in place:
 * while `from[i] === to[i]` and `from[i - 1]` is text, the two `from` tokens
 * become `from[i - 1] + from[i]` and so do the two `to` tokens, as text.
 *
 * @param from - Tokens of the start string; updated in place
 * @param to - Tokens of the end string; updated in place
 * @param fresh - Both lists were just made by `decomposeString` from
 * strings, so they need no check
 */
export const mergeTokens = (
  from: TweenList,
  to: TweenList,
  fresh: boolean
): void => {
  if (fresh || (isPlainTokenList(from) && isPlainTokenList(to))) {
    mergeInOnePass(from, to);
    return;
  }
  let i = 1;
  while (i < from.length) {
    const prevFrom = from[i - 1];
    const prevTo = to[i - 1];
    const currTo = to[i];
    if (from[i] === currTo && typeof prevFrom === 'string') {
      from.splice(i - 1, 2, prevFrom + from[i]);
      to.splice(
        i - 1,
        2,
        '' + prevTo + currTo
      );
    } else {
      i++;
    }
  }
};
