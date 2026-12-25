import type { TweenList } from './constants.ts';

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
      to[last] =
        typeof prevTo === 'number' && typeof currTo === 'number'
          ? prevTo + currTo
          : '' + prevTo + currTo;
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
 * become `from[i - 1] + from[i]` and the two `to` tokens become their sum
 * (two numbers) or their concatenation.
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
        typeof prevTo === 'number' && typeof currTo === 'number'
          ? prevTo + currTo
          : '' + prevTo + currTo
      );
    } else {
      i++;
    }
  }
};
