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
 * @param value - Relative value such as `"+=10"` or `"-=2.5"`
 * @returns The signed amount, e.g. `10` or `-2.5`
 */
const relative = (value: string): number =>
  parseFloat(value[0] + value.substr(2));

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
 * Matches a hex colour: `#abc` or `#aabbcc`.
 */
const hexColor = /^#([0-9a-f]{6}|[0-9a-f]{3})$/gi;
/**
 * Replacer converting a hex colour into `rgb(r, g, b)` notation.
 *
 * @param _all - The whole match (unused)
 * @param hex - Hex digits without the leading `#`
 * @returns The colour as `rgb(r, g, b)`
 */
const hex2rgb = (_all: string, hex: string): string => {
  if (hex.length === 3) {
    const r = hex[0] as string;
    const g = hex[1] as string;
    const b = hex[2] as string;
    hex = r + r + g + g + b + b;
  }
  const color = parseInt(hex, 16);
  const r = (color >> 16) & 255;
  const g = (color >> 8) & 255;
  const b = color & 255;
  return 'rgb(' + r + ', ' + g + ', ' + b + ')';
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
  const tokens: string[] =
    fromValue.replace(hexColor, hex2rgb).match(NUM_REGEX) || [];
  const value = tokens.map(
    (v): StringPart => (isNaNForST(v) ? v : +v)
  ) as DecomposedString;
  value.isString = true;
  return value;
}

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
      // Merge neighbouring tokens that do not change into one literal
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
  (v[i - 1] === r || v[i - 3] === r || v[i - 5] === r);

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
    const e = toValue[i];
    if (f !== e || typeof f !== 'number' || typeof e === 'number') {
      const isRelative =
        typeof f === 'number' && typeof e === 'string' && e[1] === '=';
      let currentValue: TweenValue =
        typeof f !== 'number'
          ? f
          : typeof e === 'string' && e[1] === '='
            ? f + relative(e) * t
            : typeof e === 'number'
              ? f + (e - f) * t
              : f + (Number(e) - f) * t;
      if (
        typeof currentValue === 'number' &&
        (isRGBColor(fromValue, i) || isRGBColor(fromValue, i, RGBA))
      ) {
        currentValue |= 0;
      }
      STRING_BUFFER += currentValue;
      if (
        isRelative &&
        originalT === 1 &&
        typeof f === 'number' &&
        typeof e === 'string'
      ) {
        fromValue[i] = f + relative(e);
      }
    } else {
      STRING_BUFFER += f;
    }
  }
  return STRING_BUFFER;
}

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
        if (fromValue[i] === toList[i] || typeof objBag[prop] === 'string') {
          continue;
        }
        recompose(
          i,
          objBag[prop] as TweenContainer,
          fromValue,
          toValue,
          t,
          originalT
        );
      }
    } else if (!Array.isArray(fromValue) || !fromValue.isString) {
      const fromRecord = bag(fromValue);
      const toRecord = bag(toValue);
      for (const i in fromRecord) {
        if (fromRecord[i] === toRecord[i]) {
          continue;
        }
        recompose(
          i,
          objBag[prop] as TweenContainer,
          fromValue,
          toValue,
          t,
          originalT
        );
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
 * Splits a property path at `.` and `[`, keeping the separators.
 */
const propRegExp = /([.[])/g;
/**
 * Matches the closing bracket of an index in a property path.
 */
const replaceBrace = /\]/g;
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
  const props = property.replace(replaceBrace, '').split(propRegExp);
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
const isNestedKey = (prop: string): boolean =>
  prop.indexOf('.') !== -1 || prop.indexOf('[') !== -1;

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
